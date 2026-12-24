#!/usr/bin/env bash
set -eu
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/../common/install.sh" "$here"
bash "$here/../common/own-browser.sh" "$here/site.mjs"
