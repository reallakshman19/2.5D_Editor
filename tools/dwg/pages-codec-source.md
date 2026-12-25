# DWG codec source

This archive contains the source used to build the 3D Solid Plan editor's `codec.mjs` and `codec.wasm`. LibreDWG and the C bridge that links it are distributed under GPL-3.0-or-later. See `GPL-3.0.txt` and the upstream notices under `libredwg/`.

The LibreDWG revision is recorded in `libredwg/.dwg-source-revision`. The editor project modified LibreDWG on 18 December 2026 to keep projecting the drawing when a block lacks its opening entity. The change is applied in `libredwg/src/out_dxf.c` and recorded under `tools/dwg/patches/`. The upstream test drawings are outside this build.

To rebuild, install Git, CMake and Emscripten SDK 4.0.23. Activate that SDK and run the following from this directory.

```sh
source /path/to/emsdk/emsdk_env.sh
DWG_LIBREDWG_SOURCE="$PWD/libredwg" bash tools/dwg/build-codec.sh
```

The build writes the two codec files to `runtime/dwg/generated/`. Serve them together at that path to use the rebuilt codec in the editor.

The Emscripten runtime and musl notices included here are from SDK 4.0.23. The SDK build selects the [Emscripten and LLVM toolchain sources](https://github.com/emscripten-core/emscripten-releases/tree/aaa43392544d695232b70eda706d751f18980c2a) for that release.
