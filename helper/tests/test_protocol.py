import io

from wordfinch_helper.protocol import read_message, write_message


def test_round_trip_with_non_ascii_and_two_messages():
    buf = io.BytesIO()
    write_message(buf, {"a": "学习"})
    write_message(buf, {"b": 2})
    buf.seek(0)
    assert read_message(buf) == {"a": "学习"}
    assert read_message(buf) == {"b": 2}
    assert read_message(buf) is None


def test_truncated_message_is_eof():
    buf = io.BytesIO(b"\x10\x00\x00\x00{}")
    assert read_message(buf) is None
