#!/bin/bash
# すべてのテストを1周流す（段階3）
cd "$(dirname "$0")/.."
r=0
echo "== 単体"; node --test tests/unit/core.test.js tests/unit/store.test.js 2>&1 | grep -E "^# (pass|fail)"; [ ${PIPESTATUS[0]} -eq 0 ] || r=1
echo "== 計算の一致"; python3 tests/e2e/hash_check.py 2>&1 | tail -1 || r=1
echo "== 確認ページ"; python3 tests/e2e/check_page.py 2>&1 | tail -1 || r=1
for t in game_cut game_burn game_result game_flow game_ending game_care game_cook game_fix15 game_fix16; do
  echo "== $t"; python3 tests/e2e/$t.py > "${TMPDIR:-/tmp}/$t.log" 2>&1 || r=1
  grep -c "^OK" "${TMPDIR:-/tmp}/$t.log" | sed 's/^/OK /'; grep "^NG\|fps\|^失敗" "${TMPDIR:-/tmp}/$t.log"
done
exit $r
