#!/usr/bin/env bash
# Optional GPL-2.0-or-later geometry writer; local compilation, no deployment.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="${DWG_LIBDXFRW_SOURCE:?Specify pinned local libdxfrw source checkout}"
PIN="$(git -C "$SRC" rev-parse HEAD)"
test "$PIN" = d68fb1ed937ad2a74a54f6208277ec10a1b031b0 || { echo "Unsupported libdxfrw source revision: $PIN" >&2; exit 1; }
source "$ROOT/tools/dwg/prepare-libdxfrw-patch.sh"
emcc --version | grep -q '4.0.23'
DEST="$ROOT/runtime/dwg/generated";mkdir -p "$DEST"
# 32-bit WASM size_t makes a 64-bit overflow comparison tautological. Retain
# diagnostics; demote this exact compiler warning only, not other warnings.
emcmake cmake -S "$SRC" -B "$SRC/build-wasm" -DLIBDXFRW_BUILD_DOC=OFF -DLIBDXFRW_BUILD_TESTS=OFF -DLIBDXFRW_BUILD_DWG2DXF=OFF -DCMAKE_BUILD_TYPE=Release '-DCMAKE_CXX_FLAGS_RELEASE=-O0 -DNDEBUG -Wno-error=tautological-constant-out-of-range-compare'
cmake --build "$SRC/build-wasm" --target dxfrw -j "${DWG_BUILD_JOBS:-1}"
em++ -std=c++17 -I"$SRC/src" "$ROOT/formats/dwg/bridge/geometry-copy.cpp" "$SRC/build-wasm/libdxfrw.a" "${DWG_WASM_LINK_OPT:--O2}" --no-entry -sSTACK_SIZE=2097152 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 \
 -sEXPORTED_FUNCTIONS='["_bridge_geometry_copy"]' -sEXPORTED_RUNTIME_METHODS='["ccall","FS"]' -o "$DEST/geometry-copy.mjs"
sha256sum "$DEST/geometry-copy.mjs" "$DEST/geometry-copy.wasm"
