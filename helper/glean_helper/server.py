"""Requests from the extension: {id, cmd, args} → {id, ok, result | error}."""

import os
import sys
import time

from . import auth, notes, paths, words
from .sync import Syncer


def _log(msg: str) -> None:
    print(f"glean-helper: {msg}", file=sys.stderr, flush=True)


class InUse(Exception):
    pass


class Server:
    def __init__(self, open_wait: float | None = None):
        self.col = None
        self.syncer = Syncer()
        self.note_types: list[dict] = []
        self.known_interval = 21
        self.open_wait = float(os.environ.get("GLEAN_OPEN_WAIT", "10")) if open_wait is None else open_wait

    # ----- collection -----

    def collection(self):
        """The collection, opened on first need; waits while another helper has it."""
        if self.col is not None:
            return self.col
        from anki.collection import Collection
        from anki.errors import DBError
        deadline = time.monotonic() + self.open_wait
        while True:
            try:
                self.col = Collection(str(paths.collection_path()))
                return self.col
            except DBError:
                if time.monotonic() >= deadline:
                    raise InUse("collection in use by another glean helper")
                time.sleep(0.25)

    def close(self) -> None:
        if self.col is not None and self.col.db:
            self.col.close()
        self.col = None

    # ----- requests -----

    def handle(self, req: dict) -> dict:
        rid = req.get("id") if isinstance(req, dict) else None
        cmd = req.get("cmd") if isinstance(req, dict) else None
        args = (req.get("args") or {}) if isinstance(req, dict) else {}
        fn = getattr(self, f"cmd_{cmd}", None) if isinstance(cmd, str) else None
        if fn is None:
            return {"id": rid, "ok": False, "error": f"unknown command {cmd!r}"}
        try:
            return {"id": rid, "ok": True, "result": fn(**args)}
        except InUse as e:
            return {"id": rid, "ok": False, "error": str(e)}
        except (ValueError, KeyError, TypeError) as e:
            return {"id": rid, "ok": False, "error": str(e)}
        except Exception as e:  # noqa: BLE001 - one bad request never ends the helper
            _log(f"{cmd} failed: {e!r}")
            return {"id": rid, "ok": False, "error": _friendly(e)}

    def cmd_status(self):
        a = auth.load()
        return {"loggedIn": a is not None, "endpoint": a.endpoint if a else None, "dataDir": str(paths.data_dir())}

    def cmd_openCollection(self):
        self.collection()
        return None

    def cmd_login(self, username: str, password: str, endpoint: str | None = None):
        auth.login(username, password, endpoint or None)
        return None

    def cmd_logout(self):
        auth.forget()
        return None

    def cmd_configure(self, noteTypes: list | None = None, knownInterval: int | None = None):
        if noteTypes is not None:
            if not all(isinstance(m, dict) and isinstance(m.get("noteType"), str) and isinstance(m.get("field"), str) for m in noteTypes):
                raise ValueError("noteTypes: expected [{noteType, field, lang}]")
            self.note_types = noteTypes
        if knownInterval is not None:
            if not isinstance(knownInterval, int) or knownInterval < 1:
                raise ValueError("knownInterval: expected a whole number of days ≥ 1")
            self.known_interval = knownInterval
        return None

    def cmd_sync(self):
        return self.syncer.sync(self.collection())

    def cmd_resolveFullSync(self, direction: str):
        return self.syncer.resolve(self.collection(), direction)

    def cmd_wordStatuses(self):
        return words.word_statuses(self.collection(), self.note_types, self.known_interval)

    def cmd_getManual(self):
        return words.get_manual(self.collection())

    def cmd_putManual(self, records: dict):
        return words.put_manual(self.collection(), records)

    def cmd_addNote(self, fields: dict, deck: str = "glean", media: list | None = None):
        return notes.add_note(self.collection(), fields, deck, media)


def _friendly(e: Exception) -> str:
    from anki.errors import NetworkError, SyncError, SyncErrorKind
    if isinstance(e, SyncError) and e.kind == SyncErrorKind.AUTH:
        return "AnkiWeb didn't accept that username or password"
    if isinstance(e, NetworkError):
        return "couldn't reach AnkiWeb"
    return f"{type(e).__name__}: {e}"
