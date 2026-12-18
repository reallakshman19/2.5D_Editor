#!/usr/bin/env bash
set -euo pipefail

checkout() {
  git init -q "$1"
  git -C "$1" remote add origin "$2"
  git -C "$1" fetch --depth 1 origin "$3"
  git -C "$1" checkout -q --detach FETCH_HEAD
  test "$(git -C "$1" rev-parse HEAD)" = "$3"
}

ROOT="$PWD"
BUILD="$RUNNER_TEMP/dwg"
mkdir -p "$BUILD" "$ROOT/deps" artifacts/dwg-w5 runtime/dwg/generated
DXFRW="$BUILD/libdxfrw"
REDWG="$BUILD/libredwg"
checkout "$DXFRW" https://github.com/LibreCAD/libdxfrw.git d68fb1ed937ad2a74a54f6208277ec10a1b031b0
checkout "$REDWG" https://github.com/LibreDWG/libredwg.git 97c7225596c17430b82fd0161e7eff6beb5b1034
if [[ "${GITHUB_REF_NAME:-}" != ci/dwg-w5-benchmarks ]]; then
  checkout "$ROOT/deps/libredwg" https://github.com/LibreDWG/libredwg.git d613631303af6599e1c36ef3a45c581c95fcc96c
fi
SRC="$DXFRW"
source "$ROOT/tools/dwg/prepare-libdxfrw-patch.sh"
git clone -q --depth 1 --branch 4.0.23 https://github.com/emscripten-core/emsdk.git "$BUILD/emsdk"
"$BUILD/emsdk/emsdk" install 4.0.23
"$BUILD/emsdk/emsdk" activate 4.0.23
source "$BUILD/emsdk/emsdk_env.sh"

NODE_OPTIONS=--max-old-space-size=4096 npm ci --ignore-scripts --no-audit --no-fund
DX_FLAGS=(-DLIBDXFRW_BUILD_DOC=OFF -DLIBDXFRW_BUILD_TESTS=OFF -DLIBDXFRW_BUILD_DWG2DXF=OFF -DBUILD_SHARED_LIBS=OFF)
RED_FLAGS=(-DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DBUILD_SHARED_LIBS=OFF -DENABLE_LTO=OFF -DLIBREDWG_LIBONLY=ON
  -DLIBREDWG_DISABLE_PLUGINS=ON -DLIBREDWG_DISABLE_JSON=ON -DDISABLE_WERROR=ON)
BRIDGE="$ROOT/formats/dwg/bridge"
DEST="$ROOT/runtime/dwg/generated"
DX=("$BRIDGE/typed-drawing.cpp" "$BRIDGE/typed-patch.cpp" "$BRIDGE/typed-objects.cpp")
RED=("$BRIDGE/reader.c" "$BRIDGE/writer.c" "$BRIDGE/create.c" "$BRIDGE/native-graph.c")

if [[ "${GITHUB_REF_NAME:-}" != ci/dwg-w5-benchmarks ]]; then
  cmake -S "$DXFRW" -B "$DXFRW/native" -G Ninja -DCMAKE_BUILD_TYPE=Release "${DX_FLAGS[@]}" \
    '-DCMAKE_CXX_FLAGS_RELEASE=-O2 -DNDEBUG'
  cmake --build "$DXFRW/native" --target dxfrw -j 2
  c++ -std=c++17 -O2 -D__EMSCRIPTEN__ -I"$DXFRW/src" tools/dwg/receiver-probe.cpp \
    "${DX[@]}" "$DXFRW/native/libdxfrw.a" -o "$BUILD/receiver-probe"

  cmake -S "$REDWG" -B "$REDWG/native" -G Ninja -DCMAKE_BUILD_TYPE=Release "${RED_FLAGS[@]}" \
    '-DCMAKE_C_FLAGS_RELEASE=-O2 -DNDEBUG'
  cmake --build "$REDWG/native" --target redwg -j 2
  cc -O2 -DDWG_LEGACY_API -I"$REDWG/include" -I"$REDWG/src" -I"$REDWG/native/src" \
    "${RED[@]}" tools/dwg/native-probe.c "$REDWG/native/libredwg.a" -lm -o "$BUILD/native-probe"
fi

emcmake cmake -S "$DXFRW" -B "$DXFRW/wasm" -G Ninja -DCMAKE_BUILD_TYPE=Release "${DX_FLAGS[@]}" \
  '-DCMAKE_CXX_FLAGS_RELEASE=-O2 -DNDEBUG -Wno-error=tautological-constant-out-of-range-compare'
cmake --build "$DXFRW/wasm" --target dxfrw -j 2
em++ -std=c++17 -I"$DXFRW/src" "${DX[@]}" "$DXFRW/wasm/libdxfrw.a" -O2 --no-entry \
  -sSTACK_SIZE=2097152 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 -sEXPORTED_FUNCTIONS='["_bridge_typed_drawing"]' \
  -sEXPORTED_RUNTIME_METHODS='["ccall","FS"]' -o "$DEST/typed-drawing.mjs"

emcmake cmake -S "$REDWG" -B "$REDWG/wasm" -G Ninja -DCMAKE_BUILD_TYPE=Release "${RED_FLAGS[@]}" \
  '-DCMAKE_C_FLAGS_RELEASE=-O2 -DNDEBUG'
cmake --build "$REDWG/wasm" --target redwg -j 2
emcc -DDWG_LEGACY_API -I"$REDWG/include" -I"$REDWG/src" -I"$REDWG/wasm/src" \
  "${RED[@]}" "$REDWG/wasm/libredwg.a" -O2 --no-entry \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sFORCE_FILESYSTEM=1 \
  -sEXPORTED_FUNCTIONS='["_bridge_open","_bridge_close","_bridge_inventory","_bridge_inventory_graph","_bridge_project","_bridge_patch","_bridge_write","_bridge_new","_bridge_add_simple","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["ccall","FS","HEAPF64"]' -o "$DEST/codec.mjs"

python3 - "$BUILD" <<'PY' > artifacts/dwg-w5/builds.json
import hashlib, json, platform, subprocess, sys
from pathlib import Path
build = Path(sys.argv[1])
paths = [build / "receiver-probe", build / "native-probe",
         Path("runtime/dwg/generated/typed-drawing.wasm"), Path("runtime/dwg/generated/codec.wasm")]
print(json.dumps({
    "runner": platform.platform(),
    "node": subprocess.check_output(["node", "--version"], text=True).strip(),
    "emcc": subprocess.check_output(["emcc", "--version"], text=True).splitlines()[0],
    "cxx": subprocess.check_output(["c++", "--version"], text=True).splitlines()[0],
    "opt": "-O2 -DNDEBUG",
    "sha256": {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in paths if path.is_file()},
}, indent=2))
PY
