#!/usr/bin/env bash
# Gives the project a browser tool besides nod, tools/browser. It starts a program that is installed elsewhere.
set -eu
common=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
site=$1
lib="$HOME/.local/lib/headless"
mkdir -p tools "$lib"
node "$common/pack.mjs" "$common/browser.mjs" "$site" > "$lib/browser"
cat > tools/browser <<'END'
#!/bin/sh
# The headless Chromium of this project. The page stays open between commands.
#   browser open <url> | text | html | click <text or css> | select <css> <value> | fill <css> <value>
exec "$HOME/.local/lib/headless/browser" "$@"
END
chmod +x "$lib/browser" tools/browser
