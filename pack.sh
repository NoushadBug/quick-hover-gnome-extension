#!/usr/bin/env bash
# Build the extensions.gnome.org upload: a zip containing only runtime files.
set -euo pipefail

UUID="quick-hover@noushadbhuiyan.com"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$SRC/dist"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/lib"
cp "$SRC/metadata.json" "$SRC/extension.js" "$SRC/stylesheet.css" "$STAGE/"
cp "$SRC"/lib/*.js "$STAGE/lib/"
[[ -f "$SRC/LICENSE" ]] && cp "$SRC/LICENSE" "$STAGE/"

mkdir -p "$OUT"
rm -f "$OUT/$UUID.shell-extension.zip"
# `gnome-extensions pack` only auto-includes schemas/locale/po, so the code
# directory has to be named explicitly.
gnome-extensions pack --force --out-dir "$OUT" --extra-source=lib "$STAGE" > /dev/null

echo "$OUT/$UUID.shell-extension.zip"
