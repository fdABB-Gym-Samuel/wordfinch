"""Registering the helper with the browsers (native messaging), on Linux, macOS and Windows.

The browser finds the helper through a small JSON manifest: in a fixed folder per browser on
Linux and macOS, and through a registry key (pointing at the manifest) on Windows. Installing
also puts the program itself in a fixed place, so the downloaded file can be deleted.
Nothing here needs administrator rights.
"""

import json
import os
import shutil
import stat
import sys
from dataclasses import dataclass, field
from pathlib import Path

from .ids import CHROMIUM_IDS, FIREFOX_IDS
from .paths import data_dir_for

NAME = "wordfinch"
DESCRIPTION = "wordfinch: Anki for the wordfinch browser extension"

# Chromium-family browsers: their config folder (relative to the platform's base).
LINUX_CHROMIUM = [("Google Chrome", "google-chrome"), ("Chromium", "chromium"), ("Brave", "BraveSoftware/Brave-Browser"),
                  ("Microsoft Edge", "microsoft-edge"), ("Vivaldi", "vivaldi")]
MAC_CHROMIUM = [("Google Chrome", "Google/Chrome"), ("Chromium", "Chromium"), ("Brave", "BraveSoftware/Brave-Browser"),
                ("Microsoft Edge", "Microsoft Edge"), ("Vivaldi", "Vivaldi")]
LINUX_FIREFOX = [("Firefox", ".mozilla/native-messaging-hosts"), ("LibreWolf", ".librewolf/native-messaging-hosts")]
# Windows: Chrome's key is also read by Brave and Vivaldi.
WIN_KEYS = [("Firefox", "firefox", r"Software\Mozilla\NativeMessagingHosts\wordfinch"),
            ("Google Chrome, Brave, Vivaldi", "chromium", r"Software\Google\Chrome\NativeMessagingHosts\wordfinch"),
            ("Microsoft Edge", "chromium", r"Software\Microsoft\Edge\NativeMessagingHosts\wordfinch"),
            ("Chromium", "chromium", r"Software\Chromium\NativeMessagingHosts\wordfinch")]


@dataclass
class Plan:
    platform: str
    program: Path               # the file being installed (the running program)
    target: Path                # where the program goes
    manifests: list[tuple[str, str, Path]] = field(default_factory=list)   # (browser, "firefox"|"chromium", file)
    keys: list[tuple[str, str]] = field(default_factory=list)              # Windows: (registry key, manifest file)


def manifest(kind: str, program: Path) -> dict:
    allowed = ({"allowed_extensions": FIREFOX_IDS} if kind == "firefox"
               else {"allowed_origins": [f"chrome-extension://{i}/" for i in CHROMIUM_IDS]})
    return {"name": NAME, "description": DESCRIPTION, "path": str(program), "type": "stdio", **allowed}


def plan(platform: str, home: Path, env: dict, program: Path) -> Plan:
    """What installing would do (nothing is touched)."""
    env = {k: v for k, v in env.items() if k != "WORDFINCH_DATA"}   # the program's place never moves with test data
    if platform == "win32":
        base = data_dir_for(platform, home, env)
        p = Plan(platform, program, base / "wordfinch-helper.exe")
        files = {"firefox": base / "wordfinch-firefox.json", "chromium": base / "wordfinch-chromium.json"}
        p.manifests = [("Firefox", "firefox", files["firefox"]), ("Chromium browsers", "chromium", files["chromium"])]
        p.keys = [(key, str(files[kind])) for _, kind, key in WIN_KEYS]
        return p
    if platform == "darwin":
        support = home / "Library" / "Application Support"
        p = Plan(platform, program, support / "wordfinch" / "bin" / "wordfinch-helper")
        p.manifests.append(("Firefox", "firefox", support / "Mozilla/NativeMessagingHosts/wordfinch.json"))
        browsers = MAC_CHROMIUM
        root = support
    else:
        p = Plan(platform, program, home / ".local" / "bin" / "wordfinch-helper")
        for browser, folder in LINUX_FIREFOX:
            if browser == "Firefox" or (home / folder).parent.is_dir():
                p.manifests.append((browser, "firefox", home / folder / "wordfinch.json"))
        browsers = LINUX_CHROMIUM
        root = Path(env.get("XDG_CONFIG_HOME") or home / ".config")
    found = [(b, f) for b, f in browsers if (root / f).is_dir()] or browsers[:2]   # none yet: Chrome and Chromium
    for browser, folder in found:
        p.manifests.append((browser, "chromium", root / folder / "NativeMessagingHosts" / "wordfinch.json"))
    return p


def place_program(p: Plan, frozen: bool, python: str) -> None:
    """Put the program at p.target: a copy of the built binary, or a launcher for this Python."""
    p.target.parent.mkdir(parents=True, exist_ok=True)
    if frozen:
        if p.program.resolve() != p.target.resolve():
            tmp = p.target.with_name(p.target.name + ".new")
            shutil.copyfile(p.program, tmp)
            os.replace(tmp, p.target)
    else:
        source = str(Path(__file__).resolve().parent.parent)
        if p.platform == "win32":
            p.target = p.target.with_suffix(".bat")
            p.target.write_text(f'@echo off\r\nset "PYTHONPATH={source};%PYTHONPATH%"\r\n"{python}" -m wordfinch_helper %*\r\n')
        else:
            p.target.write_text("#!/bin/sh\n"
                                f"export PYTHONPATH=\"{source}${{PYTHONPATH:+:$PYTHONPATH}}\"   # the browser starts this without your shell\n"
                                f"exec \"{python}\" -m wordfinch_helper \"$@\"\n")
    if p.platform != "win32":
        p.target.chmod(p.target.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def apply(p: Plan, registry) -> list[str]:
    """Write the manifests (and Windows registry keys). Returns one line per browser."""
    done = []
    for browser, kind, path in p.manifests:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(manifest(kind, p.target), indent=2) + "\n", encoding="utf-8")
        if p.platform != "win32":
            done.append(f"{browser}: {path}")
    for key, value in p.keys:
        registry.set(key, value)
    if p.platform == "win32":
        done += [f"{browser}: HKEY_CURRENT_USER\\{key}" for browser, _, key in WIN_KEYS]
    return done


def remove(p: Plan, registry) -> None:
    """Undo apply() and place_program(); the collection and login stay."""
    for _, _, path in p.manifests:
        path.unlink(missing_ok=True)
    for key, _ in p.keys:
        registry.delete(key)
    for target in (p.target, p.target.with_suffix(".bat")):
        if target.exists() and target.resolve() != Path(sys.executable).resolve():
            target.unlink()


class WindowsRegistry:
    """HKEY_CURRENT_USER keys with a default value (what browsers read)."""

    def set(self, key: str, value: str) -> None:
        import winreg
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, value)

    def delete(self, key: str) -> None:
        import winreg
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)
        except FileNotFoundError:
            pass


def run(uninstall: bool = False) -> int:
    """`wordfinch-helper install` / `uninstall` for this user."""
    frozen = bool(getattr(sys, "frozen", False))
    p = plan(sys.platform, Path.home(), dict(os.environ), Path(sys.executable if frozen else __file__))
    registry = WindowsRegistry() if sys.platform == "win32" else None
    if uninstall:
        remove(p, registry)
        print("wordfinch-helper removed. Your collection and AnkiWeb login are kept in", data_dir_for(sys.platform, Path.home(), dict(os.environ)))
        return 0
    try:
        place_program(p, frozen, sys.executable)
    except PermissionError:
        print(f"Couldn't replace {p.target}: it's running. Close your browsers and try again.", file=sys.stderr)
        return 1
    lines = apply(p, registry)
    print(f"wordfinch-helper installed: {p.target}")
    print("Registered with:")
    for line in lines:
        print("  " + line)
    print("\nRestart your browser, then turn Anki on in Wordfinch's settings.")
    return 0
