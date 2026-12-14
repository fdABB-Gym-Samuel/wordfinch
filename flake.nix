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
          ./src ./scripts ./data ./tests/unit ./public/managed-schema.json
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
      });

      checks = forAll (pkgs: {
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
