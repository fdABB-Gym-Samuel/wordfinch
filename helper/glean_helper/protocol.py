"""Native messaging framing: a 4-byte native-endian length, then UTF-8 JSON."""

import json
import struct


def read_message(stream) -> dict | None:
    """The next message, or None at end of input (or a truncated message)."""
    head = stream.read(4)
    if len(head) < 4:
        return None
    (length,) = struct.unpack("=I", head)
    body = stream.read(length)
    if len(body) < length:
        return None
    return json.loads(body.decode("utf-8"))


def write_message(stream, obj: dict) -> None:
    body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    stream.write(struct.pack("=I", len(body)) + body)
    stream.flush()
