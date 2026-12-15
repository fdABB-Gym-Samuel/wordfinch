#!/usr/bin/env bash
# Sign the Firefox build with Mozilla (unlisted: self-distributed, not on the
# add-on store). Release Firefox only installs signed add-ons.
#
# Needs AMO API credentials (https://addons.mozilla.org/developers/addon/api/key/)
# in AMO_JWT_ISSUER and AMO_JWT_SECRET. Run inside `nix develop`.
# Prints the path of the signed .xpi.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${AMO_JWT_ISSUER:?set AMO_JWT_ISSUER (AMO API key)}"
: "${AMO_JWT_SECRET:?set AMO_JWT_SECRET (AMO API secret)}"

out=$(nix build .#wordfinch --no-link --print-out-paths)
mkdir -p dist
# The build bundles and minifies, so Mozilla's reviewers get the source too.
git archive --format=zip -o dist/source.zip HEAD
web-ext sign --channel unlisted --source-dir "$out/firefox" --artifacts-dir dist \
  --upload-source-code dist/source.zip \
  --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET" >&2
ls -t dist/*.xpi | head -1
