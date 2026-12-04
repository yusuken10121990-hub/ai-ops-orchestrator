#!/usr/bin/env node
// health-check.mjs
//
// P0-1 (2026-07-18, CTO設計「保守運用組織の24/7/365拡張」): 死活監視のクラウド化。
// LLM(Claude)を一切使わない決定論スクリプト。理由: 30分毎の単純なHTTP監視に
// トークンを使うのはコスト/信頼性(モデルのブレ)の両面で無駄。health-summary.mjs
// と同じ「Claude不使用でNode/shellのみ」の方針を踏襲する。
//
// P1-② (2026-07-20, 監視チーム再設計「誤検知対策」design-monitoring-team-20260720.md):
//   1. リトライ間隔を2秒→20-30秒(ランダム)に拡大。ok判定は初回成功で確定、ng判定は
//      「初回失敗→20-30秒後の2回目も失敗」の場合のみ(瞬断を拾わない)。
//   2. プロバイダ一斉失敗ヒューリスティック: systems.jsonのdeploy値(railway-up/
//      railway-gitは"railway"に集約)でグルーピングし、同一プロバイダで2件以上ng
//      かつ他の全プロバイダが全okの場合、そのプロバイダ側の一時的な問題(プローブ
//      からの経路障害等)を疑い、30秒待って3回目の確認を行う。3回目も失敗した
//      システムのみ status:"ng" のまま suspect:"provider-wide" を付与する
//      (誤検知ではなく「個別障害ではなさそう」という注記。アラート抑制は§4の
//      ポリシー側で行う想定でここでは判定のみ)。
//
// やること:
//   1. ai-ops-config(private, checkout済み)の memory/systems.json から
//      status:"live" を全件読み、localhost系(kind:gate含む)は監視対象外として除外。
//   2. healthPath があるものは HTTP(S) fetch(15s timeout, 失敗/非2xx/marker不一致は
//      1回だけリトライ)。healthPath が空("")のものはHTTPでなく GitHub Actions の
//      実行履歴で「死活」を代替判定する(例: ai-ops-orchestrator自体はHTTPで
//      叩けるエンドポイントを持たないため。_deploy_note の "GitHub: owner/repo"
//      から репо slugを抽出して直近runの有無で判定。抽出できなければ skipped)。
//   3. 結果を memory/health-status.json(ai-ops-config)に書く。既存ファイルを
//      読み込み、システムごとの last_remediate_at(P0-2が使う夜間一次対応の
//      1時間クールダウン用タイムスタンプ)は保持したままマージする
//      (このスクリプトは remediate 実行主体ではないので、その欄は上書きしない)。
//   4. P1判定(ホワイトリスト対象のみ・fuu/jobqueue-gate/ads-ops-backend)に
//      該当したら safe-remediate.sh を1システムにつき1時間1回まで呼び出す
//      (呼び出し自体は system-health-cloud.yml のワークフロー側が行う。この
//      スクリプトは判定結果を SHOULD_REMEDIATE=<id> 行としてstdoutに出し、
//      呼び出し可否(1時間クールダウン)もこのスクリプトが判定してから知らせる)。
//
// 使い方:
//   SYSTEMS_JSON=config/memory/systems.json \
//   HEALTH_STATUS_JSON=config/memory/health-status.json \
//   node scripts/health-check.mjs
//
// 終了コードは常に0(監視スクリプトが落ちてワークフロー全体を失敗させると
// health-status.jsonへの書き込み自体が飛ぶため。個々の失敗はstatus:"ng"で表現)。

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { readJson } from './read-json.mjs';

const SYSTEMS_JSON = process.env.SYSTEMS_JSON || 'config/memory/systems.json';
const HEALTH_STATUS_JSON = process.env.HEALTH_STATUS_JSON || 'config/memory/health-status.json';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN; // optional, raises GH API rate limit
const REMEDIATE_COOLDOWN_MS = 60 * 60 * 1000; // 1時間1回まで(P0-2要件)
const FETCH_TIMEOUT_MS = 15000;
const PROVIDER_WIDE_RECHECK_WAIT_MS = 30000; // 3回目確認前の待機(30秒)

// 20-30秒のランダム間隔(2連続失敗のみngにするための再確認待ち)
function retryWaitMs() {
  return 20000 + Math.floor(Math.random() * 10000);
}

// systems.jsonのdeploy値からプロバイダを抽出(railway-up/railway-gitは同一プロバイダとして集約)
function mapProvider(deploy) {
  if (!deploy) return 'unknown';
  if (deploy.startsWith('railway')) return 'railway';
  return deploy;
}

// P0-2: 夜間自動一次対応の対象(Railway系のみ・safe-remediate.shのwhitelistと一致させること)
const REMEDIATE_WHITELIST = new Set(['fuu', 'jobqueue-gate', 'ads-ops-backend']);

function jstNow() {
  return new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + ' JST';
}

function isLocalhost(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function targetUrl(sys) {
  if (!sys.healthPath) return sys.url;
  try {
    // healthPath は同一オリジンの絶対パスとして解決する(相対URL解決を利用)
    return new URL(sys.healthPath, sys.url).href;
  } catch {
    return sys.url;
  }
}

async function httpCheckOnce(url, marker) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    const http = res.status;
    let markerOk = true;
    if (marker) {
      const body = await res.text().catch(() => '');
      markerOk = body.includes(marker);
    }
    const ok = http >= 200 && http < 300 && markerOk;
    return { ok, http, markerOk };
  } catch (e) {
    return { ok: false, http: null, error: e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function httpCheckWithRetry(url, marker) {
  let result = await httpCheckOnce(url, marker);
  if (!result.ok) {
    // 誤検知対策①: 瞬断を拾わないよう20-30秒空けてから2回目を確認。
    // 2回目も失敗した場合のみ最終的にngとなる(初回成功はここに来ない=即ok確定)。
    await new Promise((r) => setTimeout(r, retryWaitMs()));
    result = await httpCheckOnce(url, marker);
  }
  return result;
}

// 2026-08-05 追加(ポストモーテム対応): APIレベルの無害プローブ。
// 背景: research.zerosys.jpのトップページは静的200のまま、認証必須API群だけが
// 5xx(Supabase SDK初期化クラッシュ)で全滅する障害が発生し、トップページの
// 死活+markerしか見ない本チェックでは検知できなかった。さらに検知するはずの
// qa-daily(Claude駆動)がAPI週上限で2日連続失敗しており、オーナーが最初の
// 発見者になった。恒久対策として、LLM不要のこのスクリプトに「期待ステータス
// コードを返すか」だけを見る軽量プローブを追加する(課金・書き込み・実行系の
// 副作用は一切なし。ダミー認証ヘッダで認証コードパスを通し、401/400が返れば
// 正常、5xx/timeoutならng)。
// systems.jsonのエントリに任意フィールド apiProbes:[{path,method,headers,
// contentType,body,expect:[...]}] を書くと自動で実行される(台帳駆動)。
async function apiProbeOnce(sys, probe) {
  let url;
  try {
    url = new URL(probe.path, sys.url).href;
  } catch {
    return { ok: false, http: null, error: 'bad-probe-path' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers = { ...(probe.headers || {}) };
    if (probe.contentType) headers['content-type'] = probe.contentType;
    const res = await fetch(url, {
      method: probe.method || 'GET',
      headers,
      body: probe.body ?? undefined,
      signal: controller.signal,
      redirect: 'follow',
    });
    const expect = Array.isArray(probe.expect) && probe.expect.length ? probe.expect : [200];
    return { ok: expect.includes(res.status), http: res.status };
  } catch (e) {
    return { ok: false, http: null, error: e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function runApiProbes(sys) {
  const results = [];
  for (const probe of sys.apiProbes) {
    let r = await apiProbeOnce(sys, probe);
    if (!r.ok) {
      // 本体チェックと同じ誤検知対策: 20-30秒空けて2回目も失敗した場合のみng
      await new Promise((res) => setTimeout(res, retryWaitMs()));
      r = await apiProbeOnce(sys, probe);
    }
    results.push({ path: probe.path, method: probe.method || 'GET', http: r.http, ok: r.ok, ...(r.error ? { error: r.error } : {}) });
  }
  return results;
}

function extractGhRepoSlug(sys) {
  const note = sys._deploy_note || '';
  const m = note.match(/GitHub:\s*([\w.-]+\/[\w.-]+)/);
  return m ? m[1] : null;
}

// 2026-07-21 fix: 哨戒B(sentinel-b)誤検知対策。
// 従来は「healthPathが空」を一律ghActionsCheckに流していたため、healthPathが空だが
// HTTPで叩ける哨戒Bのsentinel-status(JSON)まで誤ってGitHub Actions実行履歴判定に
// 回してしまい、対象repoがsales-research-tool(private/gh-actionsを使っていない)のため
// gh-api-404 -> status:"skipped" になりダッシュボードで異常表示される誤検知が発生した。
// 恒久対策: systems.jsonにhealthMethodフィールドを明示させ、"sentinel-json"の場合は
// そのURLをGETしてJSON本文のwired/age_minutesで生死判定する専用チェックに分岐する。
async function sentinelJsonCheckOnce(sys) {
  const staleMinutes = typeof sys.healthStaleMinutes === 'number' ? sys.healthStaleMinutes : 20;
  try {
    const res = await fetch(sys.url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) {
      return { status: 'ng', reason: `http-${res.status}` };
    }
    const body = await res.json();
    if (body.wired !== true) {
      return { status: 'ng', reason: 'wired-false-or-missing' };
    }
    if (typeof body.age_minutes !== 'number') {
      return { status: 'ng', reason: 'age_minutes-missing' };
    }
    if (body.age_minutes > staleMinutes) {
      return { status: 'ng', reason: `age_minutes=${body.age_minutes}(しきい値${staleMinutes}分超)` };
    }
    return { status: 'ok', age_minutes: body.age_minutes, checked_count: body.checked_count };
  } catch (e) {
    return { status: 'ng', reason: `error:${e.message}` };
  }
}

// 2026-07-26 fix: sentinel-jsonチェックにhttpCheckWithRetryと同じ瞬断リトライを適用。
// 従来はリトライ無しのため、ランナーからの一時的な接続失敗(error:fetch failed等)が即ngとなり、
// 哨戒Bが1日1〜3回フラップ(次回チェックで自然復旧)してoverall=degradedを誘発していた。
// wired-false / age_minutes超過は決定的な実状態なのでリトライしない。
async function sentinelJsonCheck(sys) {
  let result = await sentinelJsonCheckOnce(sys);
  const transient = result.status === 'ng' && /^(error:|http-5)/.test(result.reason || '');
  if (transient) {
    await new Promise((r) => setTimeout(r, retryWaitMs()));
    result = await sentinelJsonCheckOnce(sys);
  }
  return result;
}

// 2026-12-04 fix: GitHub APIの一過性エラー(403レート制限/429/5xx)でghActionsCheck/
// ghWorkflowCheckが即skipped/ngにしてしまう問題。実測(2026-12-04 07:01 JSTのチェックで
// healthMethod:"gh-workflow"のops-auto-repair/security-dailyがgh-api-403)では、同一run内の
// 同一トークン・同一リポジトリへの別のgh-actionsチェック(research-quality-learning)は成功
// していたため、恒久的な権限障害ではなくレート制限/API揺らぎと判明。既存のhttpCheckWithRetry
// と同様に、一過性エラーのみ最大2回まで再試行してから(合計3回試行)最終判定する。404/401等の
// 非一過性エラーは従来どおり即座に返す(再試行しない)。
const GH_RETRY_MAX_ATTEMPTS = 3;
// テストで待機を短縮できるよう上限をenv変数で差し替え可能にする(本番は30秒上限)。
const GH_RETRY_WAIT_CAP_MS = Number(process.env.HEALTH_CHECK_GH_RETRY_CAP_MS) || 30000;

function isTransientGhStatus(status) {
  return status === 403 || status === 429 || status >= 500;
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 再試行の待機時間: Retry-After(秒)やx-ratelimit-reset(epoch秒)ヘッダがあれば尊重し、
// 無ければ既存のretryWaitMs()(20-30秒)を流用する。いずれも30秒(テスト時はenv変数の値)で
// キャップし、ワークフロー全体の実行時間が膨らみすぎないようにする。
function ghRetryWaitMs(res) {
  if (res) {
    const retryAfter = Number(res.headers?.get?.('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      return Math.min(retryAfter * 1000, GH_RETRY_WAIT_CAP_MS);
    }
    const reset = Number(res.headers?.get?.('x-ratelimit-reset'));
    if (Number.isFinite(reset) && reset > 0) {
      const waitMs = reset * 1000 - Date.now();
      if (waitMs > 0) return Math.min(waitMs, GH_RETRY_WAIT_CAP_MS);
    }
  }
  return Math.min(retryWaitMs(), GH_RETRY_WAIT_CAP_MS);
}

// GitHub APIを一過性エラー(403/429/5xx)またはfetch自体の例外(ネットワーク/タイムアウト)に対し
// 最大2回まで再試行する(合計3回試行)。404/401等の非一過性エラーおよび2xxは即座に返す。
export async function fetchGhApiWithRetry(url, headers) {
  let lastError;
  for (let attempt = 1; attempt <= GH_RETRY_MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (res.ok || !isTransientGhStatus(res.status) || attempt === GH_RETRY_MAX_ATTEMPTS) {
        return res;
      }
      await sleepMs(ghRetryWaitMs(res));
    } catch (e) {
      lastError = e;
      if (attempt === GH_RETRY_MAX_ATTEMPTS) throw e;
      await sleepMs(ghRetryWaitMs(null));
    }
  }
  throw lastError;
}

export async function ghActionsCheck(sys) {
  const slug = extractGhRepoSlug(sys);
  if (!slug) {
    return { status: 'skipped', reason: 'no-gh-repo-slug-in-_deploy_note' };
  }
  try {
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
    const res = await fetchGhApiWithRetry(`https://api.github.com/repos/${slug}/actions/runs?per_page=5`, headers);
    if (!res.ok) return { status: 'skipped', reason: `gh-api-${res.status}` };
    const data = await res.json();
    const runs = data.workflow_runs || [];
    if (runs.length === 0) return { status: 'skipped', reason: 'no-run-history' };
    const anyRecentSuccess = runs.some((r) => r.conclusion === 'success');
    const latest = runs[0];
    const ranAgoH = (Date.now() - new Date(latest.run_started_at).getTime()) / 3600000;
    if (ranAgoH > 48) {
      return { status: 'ng', reason: `latest run ${ranAgoH.toFixed(1)}h ago(48h超)`, url: latest.html_url };
    }
    return { status: anyRecentSuccess ? 'ok' : 'ng', url: latest.html_url };
  } catch (e) {
    return { status: 'skipped', reason: `error:${e.message}` };
  }
}

// 2026-10-19: 6 live systems stayed "skipped(no-gh-repo-slug-in-_deploy_note)" forever because
// they have no HTTP endpoint and no "GitHub: owner/repo" note. Ledger-driven methods instead:
//   healthMethod:"gh-workflow"  + ghRepo, ghWorkflow(file name), maxAgeHours
//     -> latest run of that one workflow must be recent and the latest completed run success.
//   healthMethod:"local-task"   + taskName, maxAgeHours
//     -> reads automation-heartbeat.json (pushed from the owner's PC): heartbeat fresh,
//        task enabled, last run recent, last result 0. PC off = ng (the task really is not running).
//   healthMethod:"login-redirect" + expectRedirectHost
//     -> owner-only web apps (Apps Script "only me"): anonymous GET must 3xx to the login host.
//        A deleted deployment answers 404, a page opened to the public answers 200: both ng.
export async function ghWorkflowCheck(sys) {
  const maxH = typeof sys.maxAgeHours === 'number' ? sys.maxAgeHours : 36;
  try {
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
    // 2026-12-04 fix: ghActionsCheckと同じ理由で一過性のgh-apiエラーを再試行する
    // (fetchGhApiWithRetryの定義・コメントはghActionsCheckの直前を参照)。
    const res = await fetchGhApiWithRetry(
      `https://api.github.com/repos/${sys.ghRepo}/actions/workflows/${sys.ghWorkflow}/runs?per_page=10`,
      headers
    );
    if (!res.ok) return { status: 'ng', reason: `gh-api-${res.status}` };
    const runs = (await res.json()).workflow_runs || [];
    if (runs.length === 0) return { status: 'ng', reason: 'no-run-history' };
    const ageH = (Date.now() - new Date(runs[0].run_started_at || runs[0].created_at).getTime()) / 3600000;
    const done = runs.find((r) => r.status === 'completed');
    if (ageH > maxH) return { status: 'ng', reason: `latest run ${ageH.toFixed(1)}h ago(>${maxH}h)`, url: runs[0].html_url };
    if (!done) return { status: 'ok', note: 'running', url: runs[0].html_url };
    if (done.conclusion !== 'success') return { status: 'ng', reason: `latest completed run ${done.conclusion}`, url: done.html_url };
    return { status: 'ok', url: done.html_url, last_run_at: done.run_started_at };
  } catch (e) {
    return { status: 'ng', reason: `gh-api-unreachable:${e.message}` };
  }
}

// automation-heartbeat.json writes Windows local time (JST) like "2026/10/19 14:36:25"
function parseJstLocal(s) {
  const m = String(s || '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +m[6]));
}

function localTaskCheck(sys) {
  const maxH = typeof sys.maxAgeHours === 'number' ? sys.maxAgeHours : 26;
  const hbPath = dirname(SYSTEMS_JSON) + '/automation-heartbeat.json';
  if (!existsSync(hbPath)) return { status: 'ng', reason: 'automation-heartbeat.json missing' };
  let hb;
  try { hb = readJson(hbPath); } catch (e) { return { status: 'ng', reason: `heartbeat-unreadable:${e.message}` }; }
  const hbAgeH = (Date.now() - new Date(hb.generatedAt).getTime()) / 3600000;
  if (!(hbAgeH < 6)) return { status: 'ng', reason: `pc-heartbeat-stale(${Number.isFinite(hbAgeH) ? hbAgeH.toFixed(1) : '?'}h, PC off or reporter stopped)` };
  const t = (hb.tasks || []).find((x) => x.taskName === sys.taskName || x.name === sys.taskName);
  if (!t) return { status: 'ng', reason: `task ${sys.taskName} not registered on PC` };
  if (!t.enabled) return { status: 'ng', reason: `task ${sys.taskName} disabled` };
  const last = parseJstLocal(t.lastRunTime);
  const ageH = last ? (Date.now() - last.getTime()) / 3600000 : Infinity;
  if (!(ageH <= maxH)) return { status: 'ng', reason: `last run ${t.lastRunTime || 'never'}(>${maxH}h)` };
  if (String(t.lastResult) !== '0' && String(t.lastResult) !== '267009') {
    // 267009 = SCHED_S_TASK_RUNNING (still running is not a failure)
    return { status: 'ng', reason: `last result ${t.lastResult}`, last_run_at: t.lastRunTime };
  }
  return { status: 'ok', last_run_at: t.lastRunTime, heartbeat_at: hb.generatedAtJst || hb.generatedAt };
}

async function loginRedirectCheckOnce(sys) {
  try {
    const res = await fetch(sys.url, { redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const loc = res.headers.get('location') || '';
    let host = '';
    try { host = new URL(loc, sys.url).hostname; } catch {}
    if (res.status >= 300 && res.status < 400 && host === sys.expectRedirectHost) return { status: 'ok', http: res.status };
    if (res.status >= 200 && res.status < 300) return { status: 'ng', http: res.status, reason: 'served-without-login(公開されている)' };
    return { status: 'ng', http: res.status, reason: res.status === 404 ? 'deployment-not-found' : `unexpected-${res.status}${host ? '->' + host : ''}` };
  } catch (e) {
    return { status: 'ng', http: null, reason: `error:${e.message}` };
  }
}

async function loginRedirectCheck(sys) {
  let r = await loginRedirectCheckOnce(sys);
  if (r.status === 'ng' && (r.http == null || r.http >= 500)) {
    await new Promise((res) => setTimeout(res, retryWaitMs()));
    r = await loginRedirectCheckOnce(sys);
  }
  return r;
}

async function main() {
  if (!existsSync(SYSTEMS_JSON)) {
    console.error(`ERROR: SYSTEMS_JSON not found at ${SYSTEMS_JSON}`);
    return;
  }
  const catalog = readJson(SYSTEMS_JSON); // BOM耐性(2026-08-23 automation-heartbeat事故の一般化)
  const all = catalog.systems || [];

  let prev = {};
  if (existsSync(HEALTH_STATUS_JSON)) {
    try {
      prev = readJson(HEALTH_STATUS_JSON).systems || {};
    } catch {
      prev = {};
    }
  }

  const targets = all.filter((s) => s.status === 'live' && !isLocalhost(s.url));

  const out = {};
  const remediateCandidates = [];

  for (const sys of targets) {
    const prevEntry = prev[sys.id] || {};
    let entry;

    if (sys.healthMethod === 'sentinel-json') {
      // 2026-07-21 fix: 哨戒B等、healthPathは空だがHTTPでJSON取得しage_minutes/wiredで
      // 判定すべきシステム専用の分岐(誤ってgh-actions判定に落ちないよう明示的に先に処理する)
      const r = await sentinelJsonCheck(sys);
      entry = {
        status: r.status,
        method: 'sentinel-json',
        reason: r.reason,
        age_minutes: r.age_minutes,
        checked_count: r.checked_count,
        url: sys.url,
        checked_at: jstNow(),
      };
    } else if (sys.healthMethod === 'gh-workflow' || sys.healthMethod === 'local-task' || sys.healthMethod === 'login-redirect') {
      const r =
        sys.healthMethod === 'gh-workflow' ? await ghWorkflowCheck(sys)
        : sys.healthMethod === 'local-task' ? localTaskCheck(sys)
        : await loginRedirectCheck(sys);
      entry = { method: sys.healthMethod, ...r, url: r.url || sys.url, checked_at: jstNow() };
    } else if (!sys.healthPath) {
      // HTTPで叩けないシステム(gh-actions駆動のバックエンド等)はGH Actions実行履歴で代替判定
      const r = await ghActionsCheck(sys);
      entry = {
        status: r.status,
        method: 'gh-actions',
        reason: r.reason,
        url: r.url || sys.url,
        checked_at: jstNow(),
      };
    } else {
      const url = targetUrl(sys);
      const result = await httpCheckWithRetry(url, sys.marker);
      entry = {
        status: result.ok ? 'ok' : 'ng',
        method: 'http',
        http: result.http ?? null,
        url,
        checked_at: jstNow(),
      };
      if (sys.marker) entry.marker = sys.marker;
      if (result.error) entry.error = result.error;
      if (sys.marker && result.http != null && result.http >= 200 && result.http < 300 && !result.markerOk) {
        entry.reason = 'marker-missing';
      }
    }

    // 2026-08-05: APIレベル無害プローブ(台帳のapiProbes駆動)。トップ200でも
    // API層だけ5xxで死んでいる障害を検知する(Supabase初期化クラッシュ事故対応)。
    if (Array.isArray(sys.apiProbes) && sys.apiProbes.length > 0) {
      const probeResults = await runApiProbes(sys);
      entry.api_probes = probeResults;
      const failed = probeResults.filter((p) => !p.ok);
      if (failed.length > 0 && entry.status !== 'ng') {
        entry.status = 'ng';
        entry.reason = `api-probe-failed(${failed.map((p) => `${p.method} ${p.path}→${p.http ?? p.error}`).join(', ')})`;
      }
    }

    // last_remediate_at は safe-remediate側だけが更新する欄。健全性チェック側では保持のみ。
    if (prevEntry.last_remediate_at) entry.last_remediate_at = prevEntry.last_remediate_at;

    out[sys.id] = entry;

    // P0-2: P1判定(ホワイトリスト対象のみ) = ng かつ (http>=500 または marker欠落)
    if (
      REMEDIATE_WHITELIST.has(sys.id) &&
      entry.status === 'ng' &&
      ((entry.http != null && entry.http >= 500) || entry.reason === 'marker-missing')
    ) {
      const lastAt = entry.last_remediate_at ? new Date(entry.last_remediate_at).getTime() : 0;
      const cooldownOk = Date.now() - lastAt > REMEDIATE_COOLDOWN_MS;
      if (cooldownOk) {
        remediateCandidates.push(sys.id);
      } else {
        console.log(`[health-check] ${sys.id}: P1条件に該当だがクールダウン中のためskip`);
      }
    }
  }

  // 誤検知対策②: プロバイダ一斉失敗ヒューリスティック
  // (method:'http'のシステムのみ対象。gh-actions判定のものは除く)
  const providerGroups = {};
  for (const sys of targets) {
    if (!sys.healthPath) continue;
    const provider = mapProvider(sys.deploy);
    providerGroups[provider] = providerGroups[provider] || { ids: [] };
    providerGroups[provider].ids.push(sys.id);
  }
  const providerNames = Object.keys(providerGroups);
  const suspectIds = [];
  if (providerNames.length > 1) {
    for (const provider of providerNames) {
      const ngIdsInProvider = providerGroups[provider].ids.filter((id) => out[id].status === 'ng');
      if (ngIdsInProvider.length < 2) continue;
      const othersAllOk = providerNames
        .filter((p) => p !== provider)
        .every((p) => providerGroups[p].ids.every((id) => out[id].status !== 'ng'));
      if (othersAllOk) suspectIds.push(...ngIdsInProvider);
    }
  }
  if (suspectIds.length > 0) {
    console.log(
      `[health-check] provider-wide suspect検知(${suspectIds.join(',')}): ${PROVIDER_WIDE_RECHECK_WAIT_MS / 1000}秒後に3回目確認`
    );
    await new Promise((r) => setTimeout(r, PROVIDER_WIDE_RECHECK_WAIT_MS));
    for (const id of suspectIds) {
      const sys = targets.find((s) => s.id === id);
      if (!sys) continue;
      const url = targetUrl(sys);
      const recheck = await httpCheckOnce(url, sys.marker);
      if (recheck.ok) {
        out[id].status = 'ok';
        out[id].note = 'recovered-on-3rd-check(provider-wide-suspect)';
        delete out[id].reason;
      } else {
        out[id].suspect = 'provider-wide';
      }
    }
  }

  const anyNg = Object.values(out).some((e) => e.status === 'ng');
  const result = {
    checked_at: jstNow(),
    overall: anyNg ? 'degraded' : 'ok',
    systems: out,
  };

  mkdirSync(dirname(HEALTH_STATUS_JSON), { recursive: true });
  writeFileSync(HEALTH_STATUS_JSON, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(`[health-check] wrote ${HEALTH_STATUS_JSON} (${targets.length} systems checked, overall=${result.overall})`);

  // ワークフロー側がP0-2のremediateステップで拾えるよう、機械可読な行を出力する
  for (const id of remediateCandidates) {
    console.log(`SHOULD_REMEDIATE=${id}`);
  }

  // P1オーナー通知（2026-09-18オーナー指示「P1障害だけのプッシュ通知」）:
  // 前回チェック時点でもngだった稼働中システムが、今回もhttp>=500/timeout/marker欠落でngのままなら
  // 2連続確定障害としてP1_ALERT行を出力する。ワークフロー側がGitHub Issueを作成し、
  // GitHubの通知メール/モバイルpushでオーナーへ届く（新規secretsなしで24/365動作）。
  // provider-wide suspect（誤検知疑い）と復旧済みは除外。
  for (const [id, entry] of Object.entries(out)) {
    if (entry.status !== 'ng' || entry.suspect === 'provider-wide') continue;
    const hardFail =
      (entry.http != null && entry.http >= 500) ||
      entry.reason === 'marker-missing' ||
      String(entry.reason || '').startsWith('error:');
    const prevNg = prev[id] && prev[id].status === 'ng';
    if (hardFail && prevNg) {
      console.log(`P1_ALERT=${id}:${String(entry.reason || entry.http || 'down').replace(/[\r\n]/g, ' ').slice(0, 120)}`);
    }
  }

  // 外部APIキー/トークンの期限監視（2026-09-18オーナー指示「キー期限棚卸しの自動化」）:
  // config/memory/key-expiry.json の expiresAt が14日以内に迫った項目を警告する。
  // 期限が book of record にある項目のみ対象（日付不明の項目は監視対象外＝UNKNOWNのまま保持）。
  try {
    const keyLedgerPath = dirname(SYSTEMS_JSON) + '/key-expiry.json';
    if (existsSync(keyLedgerPath)) {
      const ledger = readJson(keyLedgerPath);
      const soonMs = 14 * 24 * 3600 * 1000;
      for (const k of ledger.keys || []) {
        if (!k.expiresAt) continue;
        const remain = new Date(k.expiresAt).getTime() - Date.now();
        if (remain < soonMs) {
          const days = Math.floor(remain / 86400000);
          console.log(`KEY_EXPIRY_WARN=${k.id}:残り${days}日(期限${k.expiresAt}) ${String(k.note || '').slice(0, 80)}`);
        }
      }
    }
  } catch (e) {
    console.log(`[health-check] key-expiry check skipped: ${e.message}`);
  }

  // PC側Railwayバックアップ(AIOps-BackupDaily-Headless → backup-status-railway.json)の監視（2026-10-04追加）:
  // conhost --headless経由のWindowsタスクは子プロセスが失敗しても結果0を返すため、
  // terramatchのバックアップが10日間失敗しても誰も気づかなかった。ここで台帳を読み、
  // 台帳自体の更新停止(36h超=PC停止/タスク停止)と、対象ごとの2回以上連続失敗を警告する。
  try {
    const bkPath = dirname(SYSTEMS_JSON) + '/backup-status-railway.json';
    if (!existsSync(bkPath)) {
      console.log(`BACKUP_ALERT=railway-ledger:台帳 backup-status-railway.json が存在しない(未作成=監視不能)`);
    } else {
      const bk = readJson(bkPath);
      const ageH = (Date.now() - new Date(bk.runAt).getTime()) / 3600000;
      if (!(ageH < 36)) {
        console.log(`BACKUP_ALERT=railway-ledger:最終実行から${Math.floor(ageH)}時間更新なし(runAt=${bk.runAt})。PC停止またはタスク停止の疑い`);
      }
      for (const r of bk.results || []) {
        if ((r.failStreak || 0) >= 2) {
          console.log(`BACKUP_ALERT=${r.name}:${r.failStreak}回連続失敗 最終成功=${r.lastOkAt || 'UNKNOWN'} 理由=${String(r.error || '').replace(/[\r\n]/g, ' ').slice(0, 120)}`);
        }
      }
    }
  } catch (e) {
    console.log(`BACKUP_ALERT=railway-ledger:台帳の読込に失敗(${e.message})`);
  }
}

main().catch((e) => {
  console.error('[health-check] unexpected error (non-fatal, no write):', e);
});
