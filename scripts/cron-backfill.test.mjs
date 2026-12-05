// cron-backfill の判定の回帰テスト（GitHub へは何も送らない）。実行: node --test scripts/cron-backfill.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eligible, isDailyOnce, LLM_DAILY_ONCE, shouldDispatch, lastDue } from './cron-backfill.mjs';

const yml = fs.readFileSync(new URL('../.github/workflows/ad-intelligence-daily.yml', import.meta.url), 'utf8');

test('AIを使う学習は通常の対象外だが、1日1回だけ補う許可リストに入っている', () => {
  assert.equal(eligible(yml), false);
  assert.deepEqual(LLM_DAILY_ONCE, ['ad-intelligence-daily.yml']);
  const crons = [...yml.matchAll(/cron:\s*["']([^"']+)["']/g)].map((m) => m[1]);
  assert.equal(isDailyOnce(crons), true);
  assert.equal(isDailyOnce(['*/30 * * * *']), false);
  assert.equal(isDailyOnce(['15 22 * * *', '15 10 * * *']), false);
});

test('予定が抜けた日だけ起こす・予定以降に1回でも起動していれば起こさない・実行中は起こさない', () => {
  const due = lastDue(['15 22 * * *'], new Date('2026-12-06T22:40:00Z'));
  assert.equal(due.toISOString(), '2026-12-06T22:15:00.000Z');
  assert.equal(shouldDispatch([{ status: 'completed', created_at: '2026-12-05T22:20:00Z' }], due), true, '前日の実行しか無い=抜けた');
  assert.equal(shouldDispatch([{ status: 'completed', created_at: '2026-12-06T22:31:00Z' }], due), false, '失敗でも起動済みなら補わない');
  assert.equal(shouldDispatch([{ status: 'in_progress', created_at: '2026-12-05T22:20:00Z' }], due), false);
  assert.equal(lastDue(['15 22 * * *'], new Date('2026-12-07T02:00:00Z')), null, '3時間を過ぎた予定は補わない');
});
