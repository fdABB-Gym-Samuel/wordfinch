{
  description = "wordfinch: learn languages from the web you read";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      # Python with Anki's own library (nixpkgs' `anki`, lib output), for the helper.
      pythonFor = pkgs: extra: pkgs.python3.withPackages (ps: pkgs.anki.dependencies ++ extra ps);
      ankiPath = pkgs: "${pkgs.anki.lib}/${pkgs.python3.sitePackages}";

      src = nixpkgs.lib.fileset.toSource {
        root = ./.;
        fileset = nixpkgs.lib.fileset.unions [
          ./package.json ./pnpm-lock.yaml ./wxt.config.ts ./tsconfig.json ./vitest.config.ts
          ./src ./scripts ./data ./tests/unit ./tests/fixtures/mt ./public/managed-schema.json ./public/translator ./public/icon ./public/fonts
          ./tests/fake-ankiconnect.ts ./helper/wordfinch_helper/notes.py   # for the AnkiConnect unit tests
          ./tests/fixtures/pages/catalogue/www.edrdg.org   # a JMdict extract, for the Japanese unit tests
        ];
      };

      # node_modules for the build and the checks (dependencies pinned by pnpm-lock.yaml).
      withDeps = pkgs: attrs: pkgs.stdenv.mkDerivation (finalAttrs: {
        pname = "wordfinch";
        version = "0.1.0";
        inherit src;
        nativeBuildInputs = [ pkgs.nodejs_22 pkgs.pnpm pkgs.pnpmConfigHook pkgs.zip ];
        pnpmDeps = pkgs.fetchPnpmDeps {
          inherit (finalAttrs) pname version src;
          fetcherVersion = 5;
          hash = "sha256-8JtsTa4a6KXW2moEP0q6zEJXmHkWW7w4gFEPCKdxu5w=";
        };
        preBuild = "export HOME=$TMPDIR";
      } // attrs);
    in
    {
      packages = forAll (pkgs: rec {
        # Both browsers' builds: firefox/ and chromium/ (unpacked) plus wordfinch-firefox.zip and wordfinch-chromium.zip.
        wordfinch = withDeps pkgs {
          buildPhase = ''
            runHook preBuild
            pnpm build
            runHook postBuild
          '';
          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp -r .output/firefox-mv3 $out/firefox
            cp -r .output/chrome-mv3 $out/chromium
            (cd .output/firefox-mv3 && zip -qr $out/wordfinch-firefox.zip .)
            (cd .output/chrome-mv3 && zip -qr $out/wordfinch-chromium.zip .)
            runHook postInstall
          '';
        };
        default = wordfinch;

        # `wordfinch-helper`: the native messaging host (reads/writes native messages on stdin/stdout).
        helper = pkgs.writeShellScriptBin "wordfinch-helper" ''
          export PYTHONPATH=${ankiPath pkgs}:${./helper}''${PYTHONPATH:+:$PYTHONPATH}
          exec ${pythonFor pkgs (_: [ ])}/bin/python3 -m wordfinch_helper "$@"
        '';

        # Native messaging manifests pointing at the helper:
        #   lib/mozilla/native-messaging-hosts/wordfinch.json  (Firefox; programs.firefox.nativeMessagingHosts)
        #   etc/chromium/native-messaging-hosts/wordfinch.json (Chromium)
        native-host = let
          ids = builtins.fromJSON (builtins.readFile ./helper/wordfinch_helper/ids.json);
          manifest = allowed: builtins.toJSON ({
            name = "wordfinch";
            description = "wordfinch: Anki for the wordfinch browser extension";
            path = "${helper}/bin/wordfinch-helper";
            type = "stdio";
          } // allowed);
        in pkgs.runCommand "wordfinch-native-host" { } ''
          mkdir -p $out/lib/mozilla/native-messaging-hosts $out/etc/chromium/native-messaging-hosts
          cat > $out/lib/mozilla/native-messaging-hosts/wordfinch.json <<'EOF'
          ${manifest { allowed_extensions = ids.firefox; }}
          EOF
          cat > $out/etc/chromium/native-messaging-hosts/wordfinch.json <<'EOF'
          ${manifest { allowed_origins = map (i: "chrome-extension://${i}/") ids.chromium; }}
          EOF
        '';
      });

      checks = forAll (pkgs: {
        # The manifests are valid, allow the extension, and point at a helper that answers.
        native-host = let host = self.packages.${pkgs.stdenv.hostPlatform.system}.native-host; in
          pkgs.runCommand "wordfinch-native-host-check" { nativeBuildInputs = [ pkgs.jq pkgs.python3 ]; } ''
            export HOME=$TMPDIR WORDFINCH_DATA=$TMPDIR/data
            for m in ${host}/lib/mozilla/native-messaging-hosts/wordfinch.json ${host}/etc/chromium/native-messaging-hosts/wordfinch.json; do
              jq -e '.name == "wordfinch" and .type == "stdio"' $m >/dev/null
              [ -x "$(jq -r .path $m)" ]
            done
            jq -e '.allowed_extensions | index("wordfinch@fdabb-gym-samuel")' ${host}/lib/mozilla/native-messaging-hosts/wordfinch.json >/dev/null
            jq -e '.allowed_origins | index("chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/")' ${host}/etc/chromium/native-messaging-hosts/wordfinch.json >/dev/null
            exe=$(jq -r .path ${host}/lib/mozilla/native-messaging-hosts/wordfinch.json)
            python3 -c '
import json, struct, subprocess, sys
p = subprocess.Popen([sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
body = json.dumps({"id": 1, "cmd": "status", "args": {}}).encode()
out, _ = p.communicate(struct.pack("=I", len(body)) + body, timeout=60)
n = struct.unpack("=I", out[:4])[0]
r = json.loads(out[4:4 + n])
assert r["ok"] and r["result"]["loggedIn"] is False, r
' "$exe"
            touch $out
          '';
        pytest = pkgs.runCommand "wordfinch-helper-pytest" {
          nativeBuildInputs = [ (pythonFor pkgs (ps: [ ps.pytest ])) ];
        } ''
          export HOME=$TMPDIR
          # a copy with package.json beside it (a test checks the helper's version against it)
          cp -r ${./helper} $TMPDIR/helper && cp ${./package.json} $TMPDIR/package.json && chmod -R u+w $TMPDIR/helper
          export PYTHONPATH=${ankiPath pkgs}:$TMPDIR/helper
          cd $TMPDIR/helper
          python3 -m pytest -q -p no:cacheprovider tests
          touch $out
        '';
        unit = withDeps pkgs {
          pname = "wordfinch-unit-tests";
          buildPhase = ''
            runHook preBuild
            pnpm data
            pnpm wxt prepare
            pnpm test
            runHook postBuild
          '';
          installPhase = "touch $out";
        };
      });

      devShells = forAll (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs_22 pkgs.pnpm pkgs.firefox pkgs.chromium pkgs.web-ext (pythonFor pkgs (ps: [ ps.pytest ])) ];
          shellHook = ''
            export PYTHONPATH=${ankiPath pkgs}:$PWD/helper''${PYTHONPATH:+:$PYTHONPATH}
          '';
          WORDFINCH_FIREFOX_BIN = "${pkgs.firefox}/bin/firefox";
          WORDFINCH_CHROMIUM_BIN = "${pkgs.chromium}/bin/chromium";
          # Python with Anki, for running the helper as a native host in the end-to-end tests.
          WORDFINCH_PYTHON = "${pythonFor pkgs (_: [ ])}/bin/python3";
        };
      });
    };
}
