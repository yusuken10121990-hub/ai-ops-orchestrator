// scripts/health-check.gh-retry.test.mjs
//
// 2026-12-04: health-check.mjs の GitHub API一過性エラー(403/429/5xx)再試行ロジックの
// ユニットテスト。対象は ghActionsCheck(healthMethod未指定/healthPath空の既定分岐)と
// ghWorkflowCheck(healthMethod:"gh-workflow")の両方。実運用の待機(最大30秒)を待たない
// よう、HEALTH_CHECK_GH_RETRY_CAP_MS を小さい値に差し替えてモジュールを読み込む
// (本番挙動の30秒上限キャップ自体は変えない)。
//
// 実行方法: node --test scripts/health-check.gh-retry.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';

// モジュール読込前に待機上限を極小化(テストを遅くしないため)。
process.env.HEALTH_CHECK_GH_RETRY_CAP_MS = '5';

const { fetchGhApiWithRetry, ghActionsCheck, ghWorkflowCheck } = await import('./health-check.mjs');

function fakeRes(status, { json, headers } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => (headers ? headers[name.toLowerCase()] ?? null : null),
    },
    json: async () => (json !== undefined ? json : {}),
  };
}

function stubFetchSequence(responses) {
  let i = 0;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    const r = responses[Math.min(i, responses.length - 1)];
    i++;
    if (r instanceof Error) throw r;
    return r;
  };
  return calls;
}

// --- fetchGhApiWithRetry: 共有ヘルパー自体の挙動 ---

test('fetchGhApiWithRetry: 403を2回返し3回目200なら最終的にok(2xx)になる', async () => {
  const calls = stubFetchSequence([fakeRes(403), fakeRes(403), fakeRes(200, { json: { ok: true } })]);
  const res = await fetchGhApiWithRetry('https://api.github.com/x', {});
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 3, '3回まで試行しているはず');
});

test('fetchGhApiWithRetry: 403が3回(合計試行上限)続けば最終的にその403レスポンスを返す', async () => {
  const calls = stubFetchSequence([fakeRes(403), fakeRes(403), fakeRes(403)]);
  const res = await fetchGhApiWithRetry('https://api.github.com/x', {});
  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
  assert.equal(calls.length, 3, '合計3回試行して打ち切るはず');
});

test('fetchGhApiWithRetry: 404は非一過性エラーなので再試行せず即座に返す', async () => {
  const calls = stubFetchSequence([fakeRes(404), fakeRes(200)]);
  const res = await fetchGhApiWithRetry('https://api.github.com/x', {});
  assert.equal(res.status, 404);
  assert.equal(calls.length, 1, '404は再試行しないので1回だけ呼ばれるはず');
});

test('fetchGhApiWithRetry: 401は非一過性エラーなので再試行せず即座に返す', async () => {
  const calls = stubFetchSequence([fakeRes(401), fakeRes(200)]);
  const res = await fetchGhApiWithRetry('https://api.github.com/x', {});
  assert.equal(res.status, 401);
  assert.equal(calls.length, 1);
});

test('fetchGhApiWithRetry: fetch自体がthrow(ネットワーク)しても最大3回まで再試行し復旧する', async () => {
  const calls = stubFetchSequence([new Error('network down'), new Error('network down'), fakeRes(200)]);
  const res = await fetchGhApiWithRetry('https://api.github.com/x', {});
  assert.equal(res.status, 200);
  assert.equal(calls.length, 3);
});

test('fetchGhApiWithRetry: throwが3回続けば最終的にthrowする', async () => {
  stubFetchSequence([new Error('e1'), new Error('e2'), new Error('e3')]);
  await assert.rejects(() => fetchGhApiWithRetry('https://api.github.com/x', {}), /e3/);
});

// --- ghActionsCheck 結合テスト: healthPathが空のシステムの既定分岐。既存の返り値の形
// ({status:'skipped', reason:'gh-api-'+status})が変わっていないことを検証 ---

const sysForActionsCheck = { id: 'ops-generic', _deploy_note: 'GitHub: yusuken10121990-hub/ai-ops-orchestrator' };

test('ghActionsCheck: 403が3回続いても従来と同じ最終フォールバック({status:"skipped", reason:"gh-api-403"})を返す', async () => {
  stubFetchSequence([fakeRes(403), fakeRes(403), fakeRes(403)]);
  const result = await ghActionsCheck(sysForActionsCheck);
  assert.deepEqual(result, { status: 'skipped', reason: 'gh-api-403' });
});

test('ghActionsCheck: 403を2回挟んでも3回目が200(成功run有)ならokになる(一過性エラーから回復)', async () => {
  const successBody = {
    workflow_runs: [
      { conclusion: 'success', run_started_at: new Date().toISOString(), html_url: 'https://example.com/run' },
    ],
  };
  stubFetchSequence([fakeRes(403), fakeRes(403), fakeRes(200, { json: successBody })]);
  const result = await ghActionsCheck(sysForActionsCheck);
  assert.equal(result.status, 'ok');
});

test('ghActionsCheck: 404は再試行せず従来と同じ({status:"skipped", reason:"gh-api-404"})', async () => {
  const calls = stubFetchSequence([fakeRes(404), fakeRes(200)]);
  const result = await ghActionsCheck(sysForActionsCheck);
  assert.deepEqual(result, { status: 'skipped', reason: 'gh-api-404' });
  assert.equal(calls.length, 1);
});

// --- ghWorkflowCheck 結合テスト: healthMethod:"gh-workflow"のシステム(今回の実障害対象:
// ops-auto-repair/security-daily相当)。既存の返り値の形({status:'ng', reason:'gh-api-'+status})
// が変わっていないことを検証 ---

const sysForWorkflowCheck = { id: 'ops-auto-repair', ghRepo: 'yusuken10121990-hub/ai-ops-orchestrator', ghWorkflow: 'auto-repair.yml' };

test('ghWorkflowCheck: 403が3回続いても従来と同じ最終フォールバック({status:"ng", reason:"gh-api-403"})を返す', async () => {
  stubFetchSequence([fakeRes(403), fakeRes(403), fakeRes(403)]);
  const result = await ghWorkflowCheck(sysForWorkflowCheck);
  assert.deepEqual(result, { status: 'ng', reason: 'gh-api-403' });
});

test('ghWorkflowCheck: 403を2回挟んでも3回目が200(直近runが成功済み)ならokになる(一過性エラーから回復)', async () => {
  const successBody = {
    workflow_runs: [
      { status: 'completed', conclusion: 'success', run_started_at: new Date().toISOString(), html_url: 'https://example.com/run' },
    ],
  };
  stubFetchSequence([fakeRes(403), fakeRes(403), fakeRes(200, { json: successBody })]);
  const result = await ghWorkflowCheck(sysForWorkflowCheck);
  assert.equal(result.status, 'ok');
});

test('ghWorkflowCheck: 404は再試行せず従来と同じ({status:"ng", reason:"gh-api-404"})', async () => {
  const calls = stubFetchSequence([fakeRes(404), fakeRes(200)]);
  const result = await ghWorkflowCheck(sysForWorkflowCheck);
  assert.deepEqual(result, { status: 'ng', reason: 'gh-api-404' });
  assert.equal(calls.length, 1);
});
