{
  description = "glean: learn languages from the web you read";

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
          ./src ./scripts ./data ./tests/unit ./tests/fixtures/mt ./public/managed-schema.json ./public/translator
        ];
      };

      # node_modules for the build and the checks (dependencies pinned by pnpm-lock.yaml).
      withDeps = pkgs: attrs: pkgs.stdenv.mkDerivation (finalAttrs: {
        pname = "glean";
        version = "0.1.0";
        inherit src;
        nativeBuildInputs = [ pkgs.nodejs_22 pkgs.pnpm pkgs.pnpmConfigHook pkgs.zip ];
        pnpmDeps = pkgs.fetchPnpmDeps {
          inherit (finalAttrs) pname version src;
          fetcherVersion = 5;
          hash = "sha256-XiBpJ1k9iux/Yf5JupW9467OQn2pe1j9dxs2T0O3WNI=";
        };
        preBuild = "export HOME=$TMPDIR";
      } // attrs);
    in
    {
      packages = forAll (pkgs: rec {
        # Both browsers' builds: firefox/ and chromium/ (unpacked) plus glean-firefox.zip and glean-chromium.zip.
        glean = withDeps pkgs {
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
            (cd .output/firefox-mv3 && zip -qr $out/glean-firefox.zip .)
            (cd .output/chrome-mv3 && zip -qr $out/glean-chromium.zip .)
            runHook postInstall
          '';
        };
        default = glean;

        # `glean-helper`: the native messaging host (reads/writes native messages on stdin/stdout).
        helper = pkgs.writeShellScriptBin "glean-helper" ''
          export PYTHONPATH=${ankiPath pkgs}:${./helper}''${PYTHONPATH:+:$PYTHONPATH}
          exec ${pythonFor pkgs (_: [ ])}/bin/python3 -m glean_helper "$@"
        '';

        # Native messaging manifests pointing at the helper:
        #   lib/mozilla/native-messaging-hosts/glean.json  (Firefox; programs.firefox.nativeMessagingHosts)
        #   etc/chromium/native-messaging-hosts/glean.json (Chromium)
        native-host = let
          manifest = allowed: builtins.toJSON ({
            name = "glean";
            description = "glean: Anki for the glean browser extension";
            path = "${helper}/bin/glean-helper";
            type = "stdio";
          } // allowed);
        in pkgs.runCommand "glean-native-host" { } ''
          mkdir -p $out/lib/mozilla/native-messaging-hosts $out/etc/chromium/native-messaging-hosts
          cat > $out/lib/mozilla/native-messaging-hosts/glean.json <<'EOF'
          ${manifest { allowed_extensions = [ "glean@fdabb-gym-samuel" ]; }}
          EOF
          cat > $out/etc/chromium/native-messaging-hosts/glean.json <<'EOF'
          ${manifest { allowed_origins = [ "chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/" ]; }}
          EOF
        '';
      });

      checks = forAll (pkgs: {
        # The manifests are valid, allow the extension, and point at a helper that answers.
        native-host = let host = self.packages.${pkgs.stdenv.hostPlatform.system}.native-host; in
          pkgs.runCommand "glean-native-host-check" { nativeBuildInputs = [ pkgs.jq pkgs.python3 ]; } ''
            export HOME=$TMPDIR GLEAN_DATA=$TMPDIR/data
            for m in ${host}/lib/mozilla/native-messaging-hosts/glean.json ${host}/etc/chromium/native-messaging-hosts/glean.json; do
              jq -e '.name == "glean" and .type == "stdio"' $m >/dev/null
              [ -x "$(jq -r .path $m)" ]
            done
            jq -e '.allowed_extensions | index("glean@fdabb-gym-samuel")' ${host}/lib/mozilla/native-messaging-hosts/glean.json >/dev/null
            jq -e '.allowed_origins | index("chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/")' ${host}/etc/chromium/native-messaging-hosts/glean.json >/dev/null
            exe=$(jq -r .path ${host}/lib/mozilla/native-messaging-hosts/glean.json)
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
        pytest = pkgs.runCommand "glean-helper-pytest" {
          nativeBuildInputs = [ (pythonFor pkgs (ps: [ ps.pytest ])) ];
        } ''
          export HOME=$TMPDIR
          export PYTHONPATH=${ankiPath pkgs}:${./helper}
          cd ${./helper}
          python3 -m pytest -q -p no:cacheprovider tests
          touch $out
        '';
        unit = withDeps pkgs {
          pname = "glean-unit-tests";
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
          GLEAN_FIREFOX_BIN = "${pkgs.firefox}/bin/firefox";
          GLEAN_CHROMIUM_BIN = "${pkgs.chromium}/bin/chromium";
          # Python with Anki, for running the helper as a native host in the end-to-end tests.
          GLEAN_PYTHON = "${pythonFor pkgs (_: [ ])}/bin/python3";
        };
      });
    };
}
