; Inno Setup script for wordfinch-helper on Windows (built by .github/workflows/release.yml).
; Installs the PyInstaller folder build for the current user only (no administrator rights),
; then registers it with the browsers; uninstalling (Settings, Apps) unregisters it.
; The collection in %LOCALAPPDATA%\wordfinch is kept.
#define AppVersion GetEnv("WORDFINCH_VERSION")

[Setup]
AppId={{6E0F3B52-8C1D-4C47-9A3E-2B7D5F1A9C40}
AppName=wordfinch-helper
AppVersion={#AppVersion}
AppPublisher=Wordfinch
AppPublisherURL=https://github.com/fdABB-Gym-Samuel/wordfinch
UninstallDisplayName=wordfinch-helper (Anki for the Wordfinch extension)
DefaultDirName={localappdata}\wordfinch\helper
PrivilegesRequired=lowest
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\out
OutputBaseFilename=wordfinch-helper-windows-x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
; a helper the browser is running is closed for the update (the browser starts it again)
CloseApplications=force
RestartApplications=no

[Files]
Source: "..\dist\wordfinch-helper\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Run]
Filename: "{app}\wordfinch-helper.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Setting it up for your browsers..."

[UninstallRun]
Filename: "{app}\wordfinch-helper.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "unregister"

[Messages]
FinishedHeadingLabel=wordfinch-helper is installed
FinishedLabel=Go back to Wordfinch's settings and press "Check again". If it isn't found, restart your browser.
