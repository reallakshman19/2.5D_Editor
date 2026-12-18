#!/usr/bin/env bash
# Build locally: do not deploy/distribute the GPL codec without a license review.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="${DWG_LIBREDWG_SOURCE:?Specify local LibreDWG source checkout}"
PIN="$(git -C "$SRC" rev-parse HEAD)"
case "$PIN" in
  d613631303af6599e1c36ef3a45c581c95fcc96c) API=() ;;
  97c7225596c17430b82fd0161e7eff6beb5b1034)
    API=(-DDWG_LEGACY_API -I"$SRC/src")
    patch="$ROOT/tools/dwg/patches/libredwg-legacy-dxf-block-projection.patch"
    if ! git -C "$SRC" apply --reverse --check "$patch" 2>/dev/null; then
      git -C "$SRC" apply "$patch"
    fi
    ;;
  *) echo "Unsupported codec source revision: $PIN" >&2; exit 1 ;;
esac
DEST="$ROOT/runtime/dwg/generated"
mkdir -p "$DEST"
FLAGS=(-DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DCMAKE_BUILD_TYPE=Release "-DCMAKE_C_FLAGS_RELEASE=-O0 -DNDEBUG" -DBUILD_SHARED_LIBS=OFF -DENABLE_LTO=OFF -DLIBREDWG_LIBONLY=ON -DLIBREDWG_DISABLE_PLUGINS=ON -DLIBREDWG_DISABLE_JSON=ON -DDISABLE_WERROR=ON)
if [[ "${1:-}" == native ]]; then
  cmake -S "$SRC" -B "$SRC/build-native" "${FLAGS[@]}"
  cmake --build "$SRC/build-native" --target redwg -j "${DWG_BUILD_JOBS:-1}"
  cc "${API[@]}" -I"$SRC/include" -I"$SRC/build-native/src" "$ROOT"/formats/dwg/bridge/{reader,writer,create,native-graph}.c "$ROOT/tools/dwg/native-probe.c" "$SRC/build-native/libredwg.a" -lm -o "$DEST/native-probe"
else
  emcc --version | grep -q '4.0.23'
  emcmake cmake -S "$SRC" -B "$SRC/build-wasm" "${FLAGS[@]}"
  cmake --build "$SRC/build-wasm" --target redwg -j "${DWG_BUILD_JOBS:-1}"
  emcc "${API[@]}" -I"$SRC/include" -I"$SRC/build-wasm/src" "$ROOT"/formats/dwg/bridge/{reader,writer,create,native-graph}.c "$SRC/build-wasm/libredwg.a" -O0 --no-entry \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 \
    -sEXPORTED_FUNCTIONS='["_bridge_open","_bridge_close","_bridge_inventory","_bridge_inventory_graph","_bridge_project","_bridge_patch","_bridge_write","_bridge_new","_bridge_add_simple","_malloc","_free"]' \
    -sEXPORTED_RUNTIME_METHODS='["ccall","FS","HEAPF64"]' -o "$DEST/codec.mjs"
fi
