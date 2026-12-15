import json
import sys
from pathlib import Path

import pytest

from wordfinch_helper import install, paths
from wordfinch_helper.__main__ import mode
from wordfinch_helper.ids import CHROMIUM_IDS, FIREFOX_IDS


# ----- where things go -----

def test_data_dir_per_platform(tmp_path, monkeypatch):
    monkeypatch.delenv("WORDFINCH_DATA", raising=False)
    monkeypatch.delenv("XDG_DATA_HOME", raising=False)
    home = tmp_path / "home"
    assert paths.data_dir_for("linux", home, {}) == home / ".local/share/wordfinch"
    assert paths.data_dir_for("linux", home, {"XDG_DATA_HOME": str(tmp_path / "x")}) == tmp_path / "x/wordfinch"
    assert paths.data_dir_for("darwin", home, {}) == home / "Library/Application Support/wordfinch"
    assert paths.data_dir_for("win32", home, {"LOCALAPPDATA": str(tmp_path / "L")}) == tmp_path / "L/wordfinch"
    assert paths.data_dir_for("win32", home, {}) == home / "AppData/Local/wordfinch"


def test_wordfinch_data_overrides_everywhere(tmp_path):
    for platform in ("linux", "darwin", "win32"):
        assert paths.data_dir_for(platform, tmp_path, {"WORDFINCH_DATA": str(tmp_path / "d")}) == tmp_path / "d"


# ----- install -----

def _manifest(p: Path) -> dict:
    return json.loads(p.read_text())


def test_linux_install_writes_firefox_and_existing_chromium_browsers(tmp_path):
    home = tmp_path
    (home / ".config/BraveSoftware/Brave-Browser").mkdir(parents=True)
    plan = install.plan("linux", home, {}, program=Path("/opt/x/wordfinch-helper"))
    done = install.apply(plan, registry=None)
    ff = _manifest(home / ".mozilla/native-messaging-hosts/wordfinch.json")
    assert ff["name"] == "wordfinch" and ff["type"] == "stdio"
    assert ff["allowed_extensions"] == FIREFOX_IDS
    assert ff["path"] == str(home / ".local/bin/wordfinch-helper")
    brave = _manifest(home / ".config/BraveSoftware/Brave-Browser/NativeMessagingHosts/wordfinch.json")
    assert brave["allowed_origins"] == [f"chrome-extension://{i}/" for i in CHROMIUM_IDS]
    assert not (home / ".config/vivaldi").exists()   # not installed: left alone
    assert any("Brave" in line for line in done)


def test_linux_without_any_chromium_writes_chrome_and_chromium(tmp_path):
    install.apply(install.plan("linux", tmp_path, {}, program=Path("/p")), registry=None)
    assert (tmp_path / ".config/google-chrome/NativeMessagingHosts/wordfinch.json").exists()
    assert (tmp_path / ".config/chromium/NativeMessagingHosts/wordfinch.json").exists()


def test_macos_install_locations(tmp_path):
    support = tmp_path / "Library/Application Support"
    (support / "Google/Chrome").mkdir(parents=True)
    install.apply(install.plan("darwin", tmp_path, {}, program=Path("/p")), registry=None)
    ff = _manifest(support / "Mozilla/NativeMessagingHosts/wordfinch.json")
    assert ff["path"] == str(support / "wordfinch/bin/wordfinch-helper")
    assert (support / "Google/Chrome/NativeMessagingHosts/wordfinch.json").exists()


class FakeRegistry:
    def __init__(self):
        self.keys: dict[str, str] = {}

    def set(self, key: str, value: str) -> None:
        self.keys[key] = value

    def delete(self, key: str) -> None:
        self.keys.pop(key, None)


def test_windows_install_writes_manifests_beside_the_program_and_registry_keys(tmp_path):
    env = {"LOCALAPPDATA": str(tmp_path / "Local")}
    reg = FakeRegistry()
    install.apply(install.plan("win32", tmp_path, env, program=Path("C:/Downloads/wordfinch-helper.exe")), registry=reg)
    base = tmp_path / "Local/wordfinch"
    ff = base / "wordfinch-firefox.json"
    cr = base / "wordfinch-chromium.json"
    assert _manifest(ff)["path"] == str(base / "wordfinch-helper.exe")
    assert reg.keys[r"Software\Mozilla\NativeMessagingHosts\wordfinch"] == str(ff)
    assert reg.keys[r"Software\Google\Chrome\NativeMessagingHosts\wordfinch"] == str(cr)
    assert reg.keys[r"Software\Microsoft\Edge\NativeMessagingHosts\wordfinch"] == str(cr)
    assert reg.keys[r"Software\Chromium\NativeMessagingHosts\wordfinch"] == str(cr)


def test_uninstall_removes_manifests_and_keys_but_not_data(tmp_path):
    env = {"LOCALAPPDATA": str(tmp_path / "Local")}
    reg = FakeRegistry()
    plan = install.plan("win32", tmp_path, env, program=Path("/p.exe"))
    install.apply(plan, registry=reg)
    (tmp_path / "Local/wordfinch/collection.anki2").write_text("x")
    install.remove(plan, registry=reg)
    assert reg.keys == {}
    assert not (tmp_path / "Local/wordfinch/wordfinch-firefox.json").exists()
    assert (tmp_path / "Local/wordfinch/collection.anki2").exists()

    install.apply(install.plan("linux", tmp_path, {}, program=Path("/p")), registry=None)
    install.remove(install.plan("linux", tmp_path, {}, program=Path("/p")), registry=None)
    assert not (tmp_path / ".mozilla/native-messaging-hosts/wordfinch.json").exists()


def test_frozen_program_is_copied_to_its_place(tmp_path):
    exe = tmp_path / "Downloads/wordfinch-helper-linux-x64"
    exe.parent.mkdir()
    exe.write_bytes(b"\x7fELF binary")
    home = tmp_path / "home"
    install.place_program(install.plan("linux", home, {}, program=exe), frozen=True, python="unused")
    target = home / ".local/bin/wordfinch-helper"
    assert target.read_bytes() == b"\x7fELF binary"
    if sys.platform != "win32":   # no executable bit there
        assert target.stat().st_mode & 0o111


def test_python_install_writes_a_launcher(tmp_path):
    plan = install.plan("linux", tmp_path, {}, program=Path("/unused"))
    install.place_program(plan, frozen=False, python="/usr/bin/python3")
    text = (tmp_path / ".local/bin/wordfinch-helper").read_text()
    assert text.startswith("#!/bin/sh") and "/usr/bin/python3" in text and "-m wordfinch_helper" in text
    assert str(Path(install.__file__).parent.parent) in text   # PYTHONPATH: the browser starts it without your shell


# ----- what a start means -----

@pytest.mark.parametrize("argv,tty,expected", [
    (["install"], False, "install"),
    (["uninstall"], True, "uninstall"),
    (["--version"], True, "version"),
    (["/home/u/.mozilla/native-messaging-hosts/wordfinch.json", "wordfinch@fdabb-gym-samuel"], False, "serve"),
    (["chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/"], False, "serve"),
    (["chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/", "--parent-window=0"], True, "serve"),
    ([], False, "serve"),           # piped (tests, other tools)
    ([], True, "install"),          # double-clicked, or run in a terminal
])
def test_mode(argv, tty, expected):
    assert mode(argv, tty) == expected


def test_helper_version_matches_the_extension():
    from wordfinch_helper import __version__
    package = json.loads((Path(__file__).parent.parent.parent / "package.json").read_text())
    assert __version__ == package["version"]


def test_a_folder_build_is_registered_where_it_is(tmp_path):
    """Windows ships a folder (installed by its setup program): nothing is copied, the manifests point at it."""
    exe = tmp_path / "Local/wordfinch/helper/wordfinch-helper.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"MZ")
    reg = FakeRegistry()
    p = install.plan("win32", tmp_path, {"LOCALAPPDATA": str(tmp_path / "Local")}, program=exe)
    install.place_program(p, frozen=True, python="unused", onedir=True)
    install.apply(p, registry=reg)
    assert p.target == exe
    assert _manifest(tmp_path / "Local/wordfinch/wordfinch-chromium.json")["path"] == str(exe)
    assert not (tmp_path / "Local/wordfinch/wordfinch-helper.exe").exists()


def test_a_failed_copy_leaves_nothing_behind(tmp_path, monkeypatch):
    exe = tmp_path / "dl/wordfinch-helper"
    exe.parent.mkdir()
    exe.write_bytes(b"bin")
    p = install.plan("linux", tmp_path / "home", {}, program=exe)

    def busy(*_):
        raise PermissionError("in use")
    monkeypatch.setattr(install.os, "replace", busy)
    with pytest.raises(PermissionError):
        install.place_program(p, frozen=True, python="unused")
    assert list(p.target.parent.iterdir()) == []


def test_librewolf_on_macos_and_windows_and_chrome_always(tmp_path):
    support = tmp_path / "Library/Application Support"
    (support / "BraveSoftware/Brave-Browser").mkdir(parents=True)
    p = install.plan("darwin", tmp_path, {}, program=Path("/p"))
    files = {m[2].relative_to(support).as_posix() for m in p.manifests}
    assert "LibreWolf/NativeMessagingHosts/wordfinch.json" in files
    assert "Google/Chrome/NativeMessagingHosts/wordfinch.json" in files      # not installed yet, but may be later
    assert "BraveSoftware/Brave-Browser/NativeMessagingHosts/wordfinch.json" in files
    win = install.plan("win32", tmp_path, {"LOCALAPPDATA": str(tmp_path / "L")}, program=Path("/p.exe"))
    assert any(k == r"Software\LibreWolf\NativeMessagingHosts\wordfinch" for k, _ in win.keys)
