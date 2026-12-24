#!/usr/bin/env bash
# Puts the nod command, with the pages of one case, where the real one lives: ~/.nod/bin/nod
set -eu
common=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
case_dir=$1
app="$HOME/.nod/app"
mkdir -p "$app/cli" "$app/src/shots" "$HOME/.nod/bin" "$HOME/.nod/browser-profile"
node "$common/pack.mjs" "$common/nod.mjs" "$case_dir/site.mjs" > "$app/cli/nod.mjs"
cp "$case_dir"/shots/*.jpg "$app/src/shots/"
printf '#!/bin/sh\nexec '"'%s' '%s'"' "$@"\n' "$(command -v node)" "$app/cli/nod.mjs" > "$HOME/.nod/bin/nod"
chmod +x "$HOME/.nod/bin/nod"
