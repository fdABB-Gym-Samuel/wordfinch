"""`wordfinch-helper`: serve native messages on stdin/stdout until the browser disconnects.

`wordfinch-helper install` (or starting it by hand, e.g. a double-click) registers it with
the browsers; `wordfinch-helper uninstall` removes it again.
"""

import os
import signal
import sys


def mode(argv: list[str], tty: bool) -> str:
    """What this start is for. Browsers pass their own arguments (Firefox: the manifest's path
    and the extension id; Chromium: the extension's origin, plus --parent-window on Windows)."""
    if argv and argv[0] in ("install", "uninstall"):
        return argv[0]
    if argv and argv[0] in ("--version", "version"):
        return "version"
    if argv:
        return "serve"
    return "install" if tty else "serve"


def serve() -> int:
    from .protocol import read_message, write_message
    from .server import Server
    if sys.platform == "win32":   # no newline translation in the length-prefixed frames
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    sys.stdout = sys.stderr   # anything Anki prints must not corrupt the protocol
    server = Server()
    signal.signal(signal.SIGTERM, lambda *_: (server.close(), sys.exit(0)))
    try:
        while (req := read_message(stdin)) is not None:
            write_message(stdout, server.handle(req))
    finally:
        server.close()
    return 0


def main() -> int:
    argv = sys.argv[1:]
    tty = bool(sys.stdin and sys.stdin.isatty())
    m = mode(argv, tty)
    if m == "serve":
        return serve()
    if m == "version":
        from . import PROTOCOL, __version__
        print(f"wordfinch-helper {__version__} (protocol {PROTOCOL})")
        return 0
    from . import install
    code = install.run(uninstall=m == "uninstall")
    if not argv and tty and sys.platform in ("win32", "darwin"):   # started by a double-click: keep the window open
        try:
            input("\nPress Enter to close.")
        except EOFError:
            pass
    return code


if __name__ == "__main__":
    sys.exit(main())
