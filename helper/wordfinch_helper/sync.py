"""Sync policy (as in anki-bar): sync normally, download automatically only onto an
empty collection, and never overwrite either side without the user choosing."""

import sys
import time
from datetime import datetime, timezone

from anki.collection import Collection, SyncAuth
from anki.errors import NetworkError, SyncError, SyncErrorKind
from anki.sync_pb2 import SyncCollectionResponse

from . import auth as authmod

R = SyncCollectionResponse
LOGIN_HINT = "not logged in to AnkiWeb"
FULL_KIND = {R.FULL_UPLOAD: "upload", R.FULL_SYNC: "both"}
# Wordfinch added a field to its own note type (notes.py): a change Anki can't merge, made by Wordfinch itself
FIELDS_ADDED = "wordfinch.fieldsAdded"
# that soon after AnkiWeb and this copy matched, uploading loses nothing: done without asking
FRESH_SECONDS = 120


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _result(status: str, message: str = "", full_sync: str | None = None) -> dict:
    return {"status": status, "message": message, "fullSync": full_sync,
            "lastSync": _now() if status in ("ready", "fullSyncRequired") else None}


def _errors(fn):
    """Map Anki's sync errors to statuses."""
    def wrapped(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except SyncError as e:
            if e.kind == SyncErrorKind.AUTH:
                return _result("loggedOut", LOGIN_HINT)
            print(f"wordfinch-helper: sync failed: {e}", file=sys.stderr)
            return _result("offline", str(e))
        except NetworkError as e:
            return _result("offline", str(e) or "AnkiWeb is unreachable")
    return wrapped


def _remember_endpoint(auth: SyncAuth, out) -> SyncAuth:
    if out.HasField("new_endpoint") and out.new_endpoint:
        auth = SyncAuth(hkey=auth.hkey, endpoint=out.new_endpoint)
        authmod.save(auth)
    return auth


def _kind(col: Collection, out) -> str | None:
    """The full sync needed: "upload" (AnkiWeb empty), "both" (either side may win), or None. After Wordfinch
    added a field itself, Anki says upload, but other devices may have synced since: either side may win."""
    kind = FULL_KIND.get(out.required)
    return "both" if kind and col.get_config(FIELDS_ADDED, False) else kind


def _full(col: Collection, auth: SyncAuth, server_usn: int | None, upload: bool) -> None:
    col.close_for_full_sync()
    try:
        col.full_upload_or_download(auth=auth, server_usn=server_usn, upload=upload)
    finally:
        col.reopen(after_full_sync=True)


class Syncer:
    """Remembers which full-sync choice is pending, so a choice is only applied to the same situation."""

    def __init__(self):
        self.pending: str | None = None
        # media goes both ways in Anki: on, cards' screenshots and audio reach AnkiWeb, and the decks' media comes down
        self.sync_media = False
        # when this copy last matched AnkiWeb (time.monotonic())
        self.matched_at: float | None = None

    @_errors
    def sync(self, col: Collection) -> dict:
        auth = authmod.load()
        if auth is None:
            return _result("loggedOut", LOGIN_HINT)
        out = col.sync_collection(auth, sync_media=self.sync_media)
        auth = _remember_endpoint(auth, out)
        if out.required == R.FULL_DOWNLOAD:
            _full(col, auth, out.server_media_usn, upload=False)
            self.pending = None
            return self._matched()
        fresh = self.matched_at is not None and time.monotonic() - self.matched_at < FRESH_SECONDS
        if FULL_KIND.get(out.required) and col.get_config(FIELDS_ADDED, False) and fresh:
            # only Wordfinch's own new field differs from what AnkiWeb had moments ago: send this copy
            _full(col, auth, out.server_media_usn, upload=True)
            self.pending = None
            return self._matched(col)
        return self._classify(col, out)

    def _matched(self, col: Collection | None = None) -> dict:
        self.matched_at = time.monotonic()
        if col is not None and col.get_config(FIELDS_ADDED, False):
            col.remove_config(FIELDS_ADDED)
        return _result("ready")

    def _classify(self, col: Collection, out) -> dict:
        kind = _kind(col, out)
        self.pending = kind
        if kind is None:
            return self._matched()
        if kind == "both" and col.get_config(FIELDS_ADDED, False):
            r = _result("fullSyncRequired",
                        "Wordfinch added a field to its note type (each example sentence's reading), which Anki can't "
                        "merge with what your other devices synced since. Keeping AnkiWeb's collection is safe: "
                        "Wordfinch then adds the field and its unsent cards again and sends them straight away.", "both")
            r["reason"] = "fieldsAdded"
            r["localCards"] = col.card_count()
            return r
        if kind == "upload":
            r = _result("fullSyncRequired", "AnkiWeb is empty; upload wordfinch's copy?", "upload")
        elif kind == "both":
            r = _result("fullSyncRequired",
                        "wordfinch's copy and AnkiWeb changed in ways that can't be merged; choose which to keep.", "both")
        r["localCards"] = col.card_count()
        return r

    @_errors
    def resolve(self, col: Collection, direction: str, expected: str | None = None) -> dict:
        """Apply the user's choice. `expected` is the situation the user saw (the helper may have been
        restarted since); the choice is only applied if AnkiWeb still reports that situation."""
        if direction not in ("download", "upload"):
            raise ValueError("direction must be 'download' or 'upload'")
        if self.pending is None and expected in ("upload", "both"):
            self.pending = expected
        if self.pending is None:
            raise ValueError("no full sync is pending")
        auth = authmod.load()
        if auth is None:
            return _result("loggedOut", LOGIN_HINT)
        # Ask again first: the choice was made against what AnkiWeb looked like then.
        seen = self.pending
        out = col.sync_collection(auth, sync_media=False)
        auth = _remember_endpoint(auth, out)
        if out.required == R.FULL_DOWNLOAD:
            _full(col, auth, out.server_media_usn, upload=False)
            self.pending = None
            return _result("ready")
        now = _kind(col, out)
        if now is None or now != seen:
            return self._classify(col, out)
        if direction == "download" and now == "upload":
            raise ValueError("AnkiWeb is empty; only upload is possible")
        _full(col, auth, out.server_media_usn, upload=direction == "upload")
        self.pending = None
        return self._matched(col)
