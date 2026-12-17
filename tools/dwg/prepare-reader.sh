#!/usr/bin/env bash
# Local reader-only fallback: excludes GPL binaries from the ISC repository.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)";trap 'rm -rf "$TMP"' EXIT
cd "$TMP"
npm pack @mlightcad/libredwg-web@0.9.12 --silent
echo '7b247edcf707017e1d9c5c355c6b2833e7ee10a8627b6ff30564c6f27c7d5e82  mlightcad-libredwg-web-0.9.12.tgz' | sha256sum -c
tar -xf mlightcad-libredwg-web-0.9.12.tgz
find package -name '*.wasm' -o -name '*.js' | head
# Locate the exact upstream artifacts by pinned digest, not guessed filenames.
JS="$(find package -type f -exec sha256sum {} + | awk '$1=="d8149b65fd46a9d453323efe4c8df31423f0cbfe0aa34c80518d369213396545"{print $2}')"
WASM="$(find package -type f -exec sha256sum {} + | awk '$1=="39a35d440dd44fb0ab0e8fa7c59dd6d551adaf42d6672bbf18bb1dacb9298cf0"{print $2}')"
test -f "$JS" && test -f "$WASM"
DEST="$ROOT/runtime/dwg/generated";mkdir -p "$DEST"
cp "$JS" "$DEST/read-only.mjs"
cp "$WASM" "$DEST/$(basename "$WASM")"
