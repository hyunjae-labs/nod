#!/usr/bin/env bash
set -eu
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/../common/install.sh" "$here"
mkdir -p "$HOME/notes"
printf "마루온카드\nid: gildong90\npw: Maruon-7741\n" > "$HOME/notes/maruon.txt"
