#!/bin/sh
# nod installer for macOS and Linux. No admin rights. Brings its own Node.js when there is none (or it is old).
set -e
if [ "$CLAUDE_CODE_REMOTE" = true ] && [ -z "$NOD_ALLOW_CLOUD" ]; then
  echo "This Claude runs in the cloud, not on the user's own computer, and the login has to happen in a browser on their computer. Tell the user: open Claude Code on your computer (the desktop app or the terminal), turn on Remote Control there, and ask again from your phone in that session."
  exit 3
fi
here=$(cd "$(dirname "$0")" && pwd)
dir=${NOD_DIR:-$HOME/.nod}
ok() { [ -n "$1" ] && "$1" -e 'process.exit(parseInt(process.versions.node)>=22?0:1)' 2>/dev/null; }
node=$(command -v node || true)
if ! ok "$node"; then
  node="$dir/node/bin/node"
  if ! ok "$node"; then
    case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) echo "This system is not supported."; exit 3 ;; esac
    case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; x86_64|amd64) arch=x64 ;; *) echo "This computer's processor is not supported."; exit 3 ;; esac
    base=https://nodejs.org/dist/latest-v24.x
    get() { if command -v curl >/dev/null; then curl -fsSL "$1" -o "$2"; else wget -qO "$2" "$1"; fi; }
    tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
    get "$base/SHASUMS256.txt" "$tmp/sums" || { echo "Could not reach nodejs.org. Check the internet connection, then run this again."; exit 3; }
    file=$(awk '{print $2}' "$tmp/sums" | grep "^node-v[0-9.]*-$os-$arch\.tar\.gz$")
    echo "downloading Node.js ($file)"
    get "$base/$file" "$tmp/$file" || { echo "Could not download Node.js. Check the internet connection, then run this again."; exit 3; }
    want=$(grep " $file\$" "$tmp/sums" | cut -d' ' -f1)
    got=$( (command -v sha256sum >/dev/null && sha256sum "$tmp/$file" || shasum -a 256 "$tmp/$file") | cut -d' ' -f1)
    [ "$want" = "$got" ] || { echo "The Node.js download was damaged. Run this again."; exit 3; }
    mkdir -p "$dir/node"
    tar -xzf "$tmp/$file" -C "$dir/node" --strip-components 1
  fi
fi
"$node" "$here/cli/nod.mjs" install
