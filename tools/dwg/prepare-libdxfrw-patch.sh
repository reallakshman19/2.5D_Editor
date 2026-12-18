#!/usr/bin/env bash
# Source after setting ROOT and SRC at the pinned revision.
PATCH="$ROOT/tools/dwg/patches/libdxfrw-native-pages-inheritance.patch"
# Idempotent: accept the pinned clean checkout or precisely our applied patch.
# Do not silently override unrelated local source changes.
if git -C "$SRC" apply --check "$PATCH"; then
  git -C "$SRC" diff --quiet HEAD -- src
  git -C "$SRC" apply "$PATCH"
elif ! git -C "$SRC" apply --reverse --check "$PATCH"; then
  echo "Pinned libdxfrw page/linetype patch is neither applicable nor applied" >&2; exit 1
fi
# Compare the tracked diff to the committed patch byte-for-byte.
git -C "$SRC" -c core.abbrev=7 diff HEAD -- src | cmp -s - "$PATCH" || { echo "Unexpected libdxfrw source changes" >&2; exit 1; }

