# PyInstaller: one self-contained program (Python, Anki's library and the helper).
# Build from helper/:  pyinstaller --noconfirm wordfinch-helper.spec   → dist/wordfinch-helper[.exe]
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
exe = EXE(
    pyz, a.scripts, a.binaries, a.datas, [],
    name="wordfinch-helper",
    console=True,        # browsers talk to it over stdin/stdout
    upx=False,
    strip=False,
)
