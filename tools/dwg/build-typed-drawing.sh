#!/usr/bin/env bash
# Optional local GPL codec; native and WASM share the same typed bridge.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="${DWG_LIBDXFRW_SOURCE:?Specify pinned local libdxfrw checkout}"
test "$(git -C "$SRC" rev-parse HEAD)" = d68fb1ed937ad2a74a54f6208277ec10a1b031b0
source "$ROOT/tools/dwg/prepare-libdxfrw-patch.sh"
DEST="$ROOT/runtime/dwg/generated";mkdir -p "$DEST"
FILES=("$ROOT/formats/dwg/bridge/typed-drawing.cpp" "$ROOT/formats/dwg/bridge/typed-patch.cpp" "$ROOT/formats/dwg/bridge/typed-objects.cpp")
CMAKE_FLAGS=(-DLIBDXFRW_BUILD_DOC=OFF -DLIBDXFRW_BUILD_TESTS=OFF -DLIBDXFRW_BUILD_DWG2DXF=OFF -DCMAKE_BUILD_TYPE=Release)
if [[ "${1:-}" == native ]]; then
  cmake -S "$SRC" -B "$SRC/build-native" "${CMAKE_FLAGS[@]}" '-DCMAKE_CXX_FLAGS_RELEASE=-O0 -DNDEBUG'
  cmake --build "$SRC/build-native" --target dxfrw -j "${DWG_BUILD_JOBS:-1}"
  c++ -std=c++17 -I"$SRC/src" "${FILES[@]}" "$SRC/build-native/libdxfrw.a" -O0 -o "$DEST/typed-drawing-native"
else
  emcc --version | grep -q '4.0.23'
  emcmake cmake -S "$SRC" -B "$SRC/build-wasm" "${CMAKE_FLAGS[@]}" '-DCMAKE_CXX_FLAGS_RELEASE=-O0 -DNDEBUG -Wno-error=tautological-constant-out-of-range-compare'
  cmake --build "$SRC/build-wasm" --target dxfrw -j "${DWG_BUILD_JOBS:-1}"
  em++ -std=c++17 -I"$SRC/src" "${FILES[@]}" "$SRC/build-wasm/libdxfrw.a" "${DWG_WASM_LINK_OPT:--O2}" --no-entry -sSTACK_SIZE=2097152 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 \
   -sEXPORTED_FUNCTIONS='["_bridge_typed_drawing"]' -sEXPORTED_RUNTIME_METHODS='["ccall","FS"]' -o "$DEST/typed-drawing.mjs"
  sha256sum "$DEST/typed-drawing.mjs" "$DEST/typed-drawing.wasm"
fi
