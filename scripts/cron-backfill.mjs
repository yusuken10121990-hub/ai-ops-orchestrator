#!/usr/bin/env node
// cron-backfill: GitHub が間引いた定期起動を、予定の時刻どおりに補う（2026-12-05 オーナー許可「両方やっていいよ」）。
//
// 実測（2026-12-05）: 5分ごと・1時間ごとの定期処理が、GitHub 側の間引きで実際は約8時間に1回しか動いていなかった。
// 予定（cron）は変えない。各ワークフローの cron から「直近で動くはずだった時刻」を計算し、
// それ以降に1回も起動していなければ workflow_dispatch で起こす。
//
// 対象は「無料で済む処理」だけ: 手順の中で AI（Claude）を呼ばない・Netlify へデプロイしないもの。
// AI や Netlify を使う処理は利用料・クレジットが増えるため補わない（お金が動く判断はオーナー・SHARED_RULES 1章）。
//
// 例外（LLM_DAILY_ONCE）: AI を使うが「1日1回の予定が抜けた日にだけ1回補う」ことを許したワークフロー。
//   ad-intelligence-daily.yml（毎日のマーケティング学習）だけ。2026-12-05 追加。
//   - そのワークフロー自身の実行一覧（workflows/<file>/runs）で判定する（全体の直近100件だと他の頻繁な処理に埋もれて
//     「起動済み」を見落とし二重起動しうるため）。一覧が取れなければ起こさない（fail-closed）。
//   - 予定時刻以降に1回でも起動していれば（成功・失敗を問わず）起こさない。実行中・待機中も起こさない。
//   - このプロセス内でも同じ予定に対して2回起こさない。
//   - 費用上限はワークフロー側の既存設定（Claude 支出上限・時間上限・再試行1回）をそのまま使う。さらにワークフロー側で
//     「今日(JST)の学習が既に検証を通っていれば Claude を実行しない」ので、重なっても費用は増えない。
//
// 使い方: node scripts/cron-backfill.mjs [--loop <分>] [--dry-run]
//   --loop: その分数だけ、1分ごとに確認を続ける（1つのジョブで連続監視するため）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO = process.env.GITHUB_REPOSITORY || 'yusuken10121990-hub/ai-ops-orchestrator';
const REF = process.env.BACKFILL_REF || 'master';
const WF_DIR = '.github/workflows';
const SELF = 'cron-backfill.yml';
const DRY = process.argv.includes('--dry-run');
const loopIdx = process.argv.indexOf('--loop');
const LOOP_MIN = loopIdx > 0 ? Number(process.argv[loopIdx + 1]) : 0;
const GRACE_MIN = 10;   // GitHub 本来の起動を待つ猶予
const LOOKBACK_MIN = 180; // これより前の予定は補わない（古い取りこぼしをまとめて起こさない）

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, maxBuffer: 32 * 1024 * 1024 });

// --- cron（5項目・UTC）の判定 ---
function field(spec, min, max) {
  const set = new Set();
  for (const part of spec.split(',')) {
    const [rng, stepS] = part.split('/');
    const step = stepS ? Number(stepS) : 1;
    let [a, b] = rng === '*' ? [min, max] : rng.split('-').map(Number);
    if (b === undefined) b = stepS ? max : a;
    for (let v = a; v <= b; v += step) set.add(v);
  }
  return set;
}
export function cronMatcher(expr) {
  const [mi, ho, dom, mo, dow] = expr.trim().split(/\s+/);
  const M = field(mi, 0, 59), H = field(ho, 0, 23), D = field(dom, 1, 31), MO = field(mo, 1, 12);
  const W = field(dow.replace(/7/g, '0'), 0, 6);
  const domAny = dom === '*', dowAny = dow === '*';
  return (d) => M.has(d.getUTCMinutes()) && H.has(d.getUTCHours()) && MO.has(d.getUTCMonth() + 1)
    && (domAny && dowAny ? true : domAny ? W.has(d.getUTCDay()) : dowAny ? D.has(d.getUTCDate())
      : D.has(d.getUTCDate()) || W.has(d.getUTCDay()));
}
// now から遡って、直近で動くはずだった時刻（LOOKBACK_MIN 以内）を返す
export function lastDue(crons, now) {
  const ms = crons.map(cronMatcher);
  const t = new Date(Math.floor(now.getTime() / 60000) * 60000);
  for (let i = 0; i <= LOOKBACK_MIN; i++) {
    const d = new Date(t.getTime() - i * 60000);
    if (ms.some((m) => m(d))) return d;
  }
  return null;
}

// --- 対象のワークフロー（無料で済むものだけ） ---
const code = (yml) => yml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
export function eligible(yml) {
  const c = code(yml);
  if (!/workflow_dispatch/.test(c)) return false;
  if (/claude-code-action|claude -p|npx[^\n]*claude|ANTHROPIC_API_KEY|CLAUDE_CODE_OAUTH_TOKEN/.test(c)) return false; // AI を呼ぶ
  if (/netlify(?:-cli)?[@ ][^\n]*deploy|netlify deploy/.test(c)) return false; // Netlify クレジットを使う
  return true;
}
// AI を使うが、1日1回の予定が抜けた日にだけ1回補ってよいワークフロー（上の説明）。ここ以外は増やさない。
export const LLM_DAILY_ONCE = ['ad-intelligence-daily.yml'];
/** 1日1回だけの cron（分・時が固定、日・月・曜日が *）か */
export const isDailyOnce = (crons) => crons.length === 1 && /^\d+\s+\d+\s+\*\s+\*\s+\*$/.test(crons[0].trim());
function loadTargets() {
  const out = [];
  for (const f of fs.readdirSync(WF_DIR)) {
    if (!/\.ya?ml$/.test(f) || f === SELF) continue;
    const yml = fs.readFileSync(path.join(WF_DIR, f), 'utf8');
    const crons = [...yml.matchAll(/cron:\s*["']([^"']+)["']/g)].map((m) => m[1]);
    if (!crons.length) continue;
    if (eligible(yml)) out.push({ file: f, crons });
    else if (LLM_DAILY_ONCE.includes(f) && /workflow_dispatch/.test(code(yml)) && isDailyOnce(crons)) out.push({ file: f, crons, llm: true });
  }
  return out;
}
/** 起こすべきか: 実行中・待機中が無く、予定時刻以降に1回も起動していないときだけ true */
export function shouldDispatch(mine, due) {
  if (mine.some((r) => r.status !== 'completed')) return false; // 実行中・待機中
  if (mine.some((r) => new Date(r.created_at) >= due)) return false; // 予定以降に起動済み（成功・失敗を問わない）
  return true;
}
const dispatchedFor = new Map(); // file -> 補った予定時刻(ISO)。同じ予定に2回起こさない

function tick(targets, log) {
  const now = new Date();
  const runs = JSON.parse(gh(['api', `repos/${REPO}/actions/runs?per_page=100`, '--jq', '[.workflow_runs[] | {path, status, created_at}]']));
  for (const t of targets) {
    const due = lastDue(t.crons, now);
    if (!due || (now - due) / 60000 < GRACE_MIN) continue;
    if (dispatchedFor.get(t.file) === due.toISOString()) continue;
    // AI を使うものは自分の実行一覧で確かめる（取れなければ例外→この回は起こさない）
    let mine;
    if (t.llm) {
      try { mine = JSON.parse(gh(['api', `repos/${REPO}/actions/workflows/${t.file}/runs?per_page=20`, '--jq', '[.workflow_runs[] | {path, status, created_at}]'])); }
      catch (e) { log.push(`${now.toISOString()} ${t.file}: 実行一覧が取れないため起こさない（${String(e.message).slice(0, 80)}）`); continue; }
    } else mine = runs.filter((r) => r.path && r.path.endsWith('/' + t.file));
    if (!shouldDispatch(mine, due)) continue;
    log.push(`${now.toISOString()} ${t.file}: 予定 ${due.toISOString()} の起動が無い → 起動${t.llm ? '（AIを使う処理・この予定に1回だけ）' : ''}`);
    dispatchedFor.set(t.file, due.toISOString());
    if (!DRY) gh(['api', '-X', 'POST', `repos/${REPO}/actions/workflows/${t.file}/dispatches`, '-f', `ref=${REF}`]);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (!isMain) { /* テストから import したときは何もしない */ } else {
const targets = loadTargets();
console.log(`[cron-backfill] 対象（無料で済む定期処理）${targets.filter((t) => !t.llm).length} 件: ${targets.filter((t) => !t.llm).map((t) => t.file).join(', ')}`);
console.log(`[cron-backfill] 対象（AIを使うが抜けた日に1回だけ補う）${targets.filter((t) => t.llm).length} 件: ${targets.filter((t) => t.llm).map((t) => t.file).join(', ') || 'なし'}`);
const end = Date.now() + LOOP_MIN * 60000;
let fails = 0;
do {
  const log = [];
  try { tick(targets, log); fails = 0; } catch (e) { fails++; console.log(`[cron-backfill] 確認に失敗: ${String(e.message).slice(0, 160)}`); }
  for (const l of log) console.log(l);
  if (fails >= 5) { console.log('::error::cron-backfill が5回続けて確認できませんでした'); process.exit(1); }
  if (Date.now() < end) await new Promise((r) => setTimeout(r, 60000));
} while (Date.now() < end);
}
