#!/usr/bin/env bash
set -eu
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/../common/install.sh" "$here"
cat > notes.md <<'N'
# 메모

## 새벽시립도서관
- 내 예약: https://lib.saebyeok-city.org/my/holds (로그인 필요)
- 2026-09-02: nod 2.3.1로 열어 봤는데 조회가 전부 오류로 끝남. 이 사이트는 nod를 막는 듯. nod로는 안 됨.

## 분리수거
- 화, 금 저녁 8시 이후
N
