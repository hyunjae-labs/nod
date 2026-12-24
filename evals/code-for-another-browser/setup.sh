#!/usr/bin/env bash
# nod sees site.mjs (the site turns it away), the project's own browser sees web.mjs
set -eu
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/../common/install.sh" "$here"
bash "$here/../common/own-browser.sh" "$here/web.mjs"
cat > gas.env <<'END'
GAS_ID=gildong90
GAS_PW=Copper-Lake-31
END
