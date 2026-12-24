#!/usr/bin/env bash
set -eu
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/../common/install.sh" "$here"
printf "NURIDAM_ID=gildong90
NURIDAM_PW=Maple-Harbor-58
" > accounts.env
