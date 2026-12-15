# PyInstaller: Python, Anki's library and the helper in one program.
# Build from helper/:  pyinstaller --noconfirm wordfinch-helper.spec
#   Linux, macOS: dist/wordfinch-helper            (one file; `install` copies it to its place)
#   Windows:      dist/wordfinch-helper/…exe       (a folder, installed by windows/installer.iss)
# Windows gets a folder because a one-file program unpacks itself to a temp folder on every
# start (the browser starts the helper often), which antivirus scanners are slow on and suspicious of,
# and which is left behind when the browser kills the helper.
import sys

from PyInstaller.utils.hooks import collect_all

datas, binaries, hiddenimports = [], [], []
for package in ("anki", "wordfinch_helper"):
    d, b, h = collect_all(package)
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(
    ["scripts/entry.py"],
    pathex=["."],
    datas=datas,
    binaries=binaries,
    hiddenimports=hiddenimports,
    excludes=["tkinter", "pytest", "aqt", "PyQt6"],
)
pyz = PYZ(a.pure)
options = dict(name="wordfinch-helper", console=True, upx=False, strip=False)   # console: stdin/stdout to the browser

if sys.platform == "win32":
    exe = EXE(pyz, a.scripts, [], exclude_binaries=True, **options)
    coll = COLLECT(exe, a.binaries, a.datas, name="wordfinch-helper", upx=False, strip=False)
else:
    exe = EXE(pyz, a.scripts, a.binaries, a.datas, [], **options)
