#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd -P)"
SITE="$(cd "${1:?Specify the staged Pages directory}" && pwd -P)"
UPSTREAM="${DWG_LIBREDWG_SOURCE:?Specify the pinned LibreDWG checkout}"
EMSCRIPTEN="${EMSDK:?Activate Emscripten 4.0.23 first}/upstream/emscripten"
PIN="$(git -C "$UPSTREAM" rev-parse HEAD)"
TEMP_PARENT="$(cd "${TMPDIR:-/tmp}" && pwd -P)"
WORK="$(mktemp -d "$TEMP_PARENT/dwg-pages.XXXXXXXX")"
[[ "$WORK" == "$TEMP_PARENT"/dwg-pages.* ]]
trap 'rm -rf -- "$WORK"' EXIT

SOURCE="$WORK/dwg-codec-source"
LIB="$SOURCE/libredwg"
BUNDLE="$WORK/bundle"
mkdir -p "$SOURCE/formats/dwg/bridge" "$SOURCE/tools/dwg/patches" "$BUNDLE"

# Build from the same exported source tree offered alongside the binaries.
# The LibreDWG test drawings, including the smoke input, stay in the checkout.
git -C "$UPSTREAM" archive --prefix=libredwg/ "$PIN" -- . ':(exclude)test/test-data' \
  | tar -xf - -C "$SOURCE"
printf '%s\n' "$PIN" > "$LIB/.dwg-source-revision"
printf '%s\n' "$PIN" > "$LIB/.version"
cp "$ROOT/formats/dwg/bridge/"{bridge.h,reader.c,writer.c,create.c,native-graph.c} "$SOURCE/formats/dwg/bridge/"
cp "$ROOT/tools/dwg/"{build-codec.sh,native-probe.c} "$SOURCE/tools/dwg/"
PATCH="$SOURCE/tools/dwg/patches/libredwg-legacy-dxf-block-projection.patch"
cp "$ROOT/tools/dwg/patches/$(basename "$PATCH")" "$PATCH"
patch --batch --forward -d "$LIB" -p1 -i "$PATCH"

cp "$ROOT/tools/dwg/pages-codec-source.md" "$SOURCE/README.md"
cp "$LIB/COPYING" "$BUNDLE/GPL-3.0.txt"
cp "$EMSCRIPTEN/LICENSE" "$BUNDLE/Emscripten-LICENSE.txt"
cp "$EMSCRIPTEN/system/lib/libc/musl/COPYRIGHT" "$BUNDLE/musl-COPYRIGHT.txt"
cp "$BUNDLE/"*.txt "$SOURCE/"
cp "$ROOT/tools/dwg/pages-codec-notice.html" "$BUNDLE/index.html"
tar -czf "$BUNDLE/codec-source.tar.gz" -C "$WORK" dwg-codec-source

DWG_LIBREDWG_SOURCE="$LIB" DWG_CODEC_OUTPUT="$BUNDLE" bash "$SOURCE/tools/dwg/build-codec.sh"
(
  cd "$BUNDLE"
  sha256sum codec.mjs codec.wasm codec-source.tar.gz > SHA256SUMS
)

DEST="$SITE/runtime/dwg/generated"
mkdir -p "$DEST"
cp "$BUNDLE/"* "$DEST/"
sed 's|<!-- Pages DWG codec notice -->|<a class="hifi-dwg-license" href="runtime/dwg/generated/index.html">DWG license and source</a>|' \
  "$SITE/index.html" > "$WORK/index.html"
cp "$WORK/index.html" "$SITE/index.html"
