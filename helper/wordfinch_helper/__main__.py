"""`wordfinch-helper`: serve native messages on stdin/stdout until the browser disconnects."""

import signal
import sys

from .protocol import read_message, write_message
from .server import Server


def main() -> int:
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


if __name__ == "__main__":
    sys.exit(main())
