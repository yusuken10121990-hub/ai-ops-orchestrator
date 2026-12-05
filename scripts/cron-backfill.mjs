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
function loadTargets() {
  const out = [];
  for (const f of fs.readdirSync(WF_DIR)) {
    if (!/\.ya?ml$/.test(f) || f === SELF) continue;
    const yml = fs.readFileSync(path.join(WF_DIR, f), 'utf8');
    const crons = [...yml.matchAll(/cron:\s*["']([^"']+)["']/g)].map((m) => m[1]);
    if (crons.length && eligible(yml)) out.push({ file: f, crons });
  }
  return out;
}

function tick(targets, log) {
  const now = new Date();
  const runs = JSON.parse(gh(['api', `repos/${REPO}/actions/runs?per_page=100`, '--jq', '[.workflow_runs[] | {path, status, created_at}]']));
  for (const t of targets) {
    const due = lastDue(t.crons, now);
    if (!due || (now - due) / 60000 < GRACE_MIN) continue;
    const mine = runs.filter((r) => r.path && r.path.endsWith('/' + t.file));
    if (mine.some((r) => r.status !== 'completed')) continue; // 実行中・待機中
    if (mine.some((r) => new Date(r.created_at) >= due)) continue; // 予定以降に起動済み
    log.push(`${now.toISOString()} ${t.file}: 予定 ${due.toISOString()} の起動が無い → 起動`);
    if (!DRY) gh(['api', '-X', 'POST', `repos/${REPO}/actions/workflows/${t.file}/dispatches`, '-f', `ref=${REF}`]);
  }
}

const targets = loadTargets();
console.log(`[cron-backfill] 対象（無料で済む定期処理）${targets.length} 件: ${targets.map((t) => t.file).join(', ')}`);
const end = Date.now() + LOOP_MIN * 60000;
let fails = 0;
do {
  const log = [];
  try { tick(targets, log); fails = 0; } catch (e) { fails++; console.log(`[cron-backfill] 確認に失敗: ${String(e.message).slice(0, 160)}`); }
  for (const l of log) console.log(l);
  if (fails >= 5) { console.log('::error::cron-backfill が5回続けて確認できませんでした'); process.exit(1); }
  if (Date.now() < end) await new Promise((r) => setTimeout(r, 60000));
} while (Date.now() < end);
