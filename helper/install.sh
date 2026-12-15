#!/usr/bin/env bash
# Install wordfinch-helper from source (Linux, macOS), for Python with Anki's library:
#   python3 -m pip install --user anki
# Usage: helper/install.sh [python3]      (uninstall: helper/install.sh --uninstall [python3])
# Most people download the ready-built helper from the GitHub releases instead.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cmd=install
if [ "${1:-}" = "--uninstall" ]; then cmd=uninstall; shift; fi
python=$(command -v "${1:-python3}") || { echo "python3 not found" >&2; exit 1; }
if [ "$cmd" = install ]; then
  "$python" -c "import anki" 2>/dev/null || {
    echo "Anki's Python library is missing. Install it with:  $python -m pip install --user anki" >&2
    exit 1
  }
fi
cd "$here" && exec "$python" -m wordfinch_helper "$cmd"
