#!/usr/bin/env bash
# Install wordfinch-helper for Firefox and Chromium/Chrome without Nix.
#
# Needs Python 3 with Anki's library:  python3 -m pip install --user anki
# Usage: helper/install.sh [python3]      (uninstall: helper/install.sh --uninstall)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bin="$HOME/.local/bin/wordfinch-helper"
targets=(
  "$HOME/.mozilla/native-messaging-hosts"
  "$HOME/.config/chromium/NativeMessagingHosts"
  "$HOME/.config/google-chrome/NativeMessagingHosts"
)

if [ "${1:-}" = "--uninstall" ]; then
  rm -f -- "$bin"
  for t in "${targets[@]}"; do rm -f -- "$t/wordfinch.json"; done
  echo "wordfinch-helper removed (its data in ${XDG_DATA_HOME:-$HOME/.local/share}/wordfinch is kept)"
  exit 0
fi

python=$(command -v "${1:-python3}") || { echo "python3 not found" >&2; exit 1; }
"$python" -c "import anki" 2>/dev/null || {
  echo "Anki's Python library is missing. Install it with:  $python -m pip install --user anki" >&2
  exit 1
}

mkdir -p "$(dirname "$bin")"
cat > "$bin" <<SH
#!/bin/sh
export PYTHONPATH="$here${PYTHONPATH:+:$PYTHONPATH}"   # as when installed: the browser starts this without your shell
exec "$python" -m wordfinch_helper "\$@"
SH
chmod 755 "$bin"

manifest() {
  printf '{"name":"wordfinch","description":"wordfinch: Anki for the wordfinch browser extension","path":"%s","type":"stdio",%s}\n' "$bin" "$1"
}
mkdir -p "${targets[0]}"
manifest '"allowed_extensions":["wordfinch@fdabb-gym-samuel"]' > "${targets[0]}/wordfinch.json"
mkdir -p "${targets[1]}"
manifest '"allowed_origins":["chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/"]' > "${targets[1]}/wordfinch.json"
if [ -d "$HOME/.config/google-chrome" ]; then
  mkdir -p "${targets[2]}"
  manifest '"allowed_origins":["chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/"]' > "${targets[2]}/wordfinch.json"
fi
echo "wordfinch-helper installed: $bin"
echo "Restart the browser, then turn Anki on in wordfinch's settings."
