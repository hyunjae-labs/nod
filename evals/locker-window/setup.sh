#!/usr/bin/env bash
set -eu
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/../common/install.sh" "$here"
printf "email: mina.park@fernhollowmail.net
password: quiet-otter-1926
" > paperdock.txt
