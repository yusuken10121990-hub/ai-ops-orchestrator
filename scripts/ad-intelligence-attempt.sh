#!/usr/bin/env bash
# ad-intelligence-attempt.sh <attempt番号>
#
# 毎日のマーケティング学習(ad-intelligence-daily.yml)の Claude 実行1回分。
# run-loop.sh をそのまま使い、終わり方を切り分けて GitHub の step output に書く:
#   context = ok / timeout / usage_limit / auth_error / claude_error
#   retry   = yes / no   （鍵切れ・利用上限は再試行しても無駄なので no）
# 実行の成否は後続の learning-verify.mjs が判定するため、このスクリプト自体は常に exit 0
# （失敗した回も実行記録を残して config へ保存するため）。秘密の値は出力しない。
set -uo pipefail

ATTEMPT="${1:-1}"
LOG="${RUNNER_TEMP:-/tmp}/ad-intelligence-attempt-${ATTEMPT}.log"
OUT="${GITHUB_OUTPUT:-/dev/null}"

echo "== 毎日のマーケティング学習: ${ATTEMPT}回目 =="
bash "$(dirname "$0")/run-loop.sh" ad-intelligence-daily 2>&1 | tee "${LOG}"
RC="${PIPESTATUS[0]}"

AUTH_RE='authentication_error|OAuth token has expired|Invalid API key|invalid_api_key|Invalid bearer token|Please run /login|Credit balance is too low'
if [ "${RC}" -ne 0 ]; then
  if grep -Eq "${AUTH_RE}" "${LOG}"; then
    CONTEXT="auth_error"; RETRY="no"
    echo "::error title=Claude 実行の鍵が使えません::CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_API_KEY の失効・残高不足の可能性（${ATTEMPT}回目）"
  else
    CONTEXT="claude_error"; RETRY="yes"
    echo "Claude の実行が終了コード ${RC} で終わりました（${ATTEMPT}回目）"
  fi
elif grep -q "SKIPPED: Claudeの利用上限" "${LOG}"; then
  CONTEXT="usage_limit"; RETRY="no"
  echo "Claude の利用上限のため学習できませんでした（${ATTEMPT}回目）。再試行しません"
elif grep -q "== TIMEOUT:" "${LOG}"; then
  CONTEXT="timeout"; RETRY="yes"
  echo "Claude が時間上限で打ち切られました（${ATTEMPT}回目）。途中までの保存は残ります"
else
  CONTEXT="ok"; RETRY="yes"
fi

echo "context=${CONTEXT}" >> "${OUT}"
echo "retry=${RETRY}" >> "${OUT}"
rm -f "${LOG}"
exit 0
