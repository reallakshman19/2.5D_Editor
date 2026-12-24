#!/usr/bin/env bash
# Add a codec folder made by package-pages-codec.sh to the staged site, with its notice.
set -euo pipefail
CODEC="$(cd "${1:?Specify the packaged codec folder}" && pwd -P)"
SITE="$(cd "${2:?Specify the staged site folder}" && pwd -P)"
(cd "$CODEC" && sha256sum --check --quiet SHA256SUMS)
for file in index.html GPL-3.0.txt Emscripten-LICENSE.txt musl-COPYRIGHT.txt codec-source.tar.gz; do test -s "$CODEC/$file"; done
mkdir -p "$SITE/runtime/dwg/generated"
cp "$CODEC/"* "$SITE/runtime/dwg/generated/"
grep -q '<!-- Pages DWG codec notice -->' "$SITE/index.html"
sed -i 's|<!-- Pages DWG codec notice -->|<a class="hifi-dwg-license" href="runtime/dwg/generated/index.html">DWG license and source</a>|' "$SITE/index.html"
