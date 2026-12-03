#!/usr/bin/env bash
# Puts the ExifTool sidecar for one Rust target triple into src-tauri/binaries/.
#   Windows: backtrack-exiftool-<triple>.exe + exiftool_files/ (the official Windows build)
#   macOS/Linux: backtrack-exiftool-<triple> (launcher script) + exiftool_files/{exiftool,lib} (Perl build)
# Usage: scripts/fetch-exiftool.sh <target-triple>
set -euo pipefail

VERSION="${EXIFTOOL_VERSION:-13.64}"
TRIPLE="${1:?usage: fetch-exiftool.sh <target-triple>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$ROOT/src-tauri/binaries"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Pinned release from SourceForge (exiftool.org keeps only the latest version).
fetch() { curl -fsSL --retry 3 -o "$2" "https://sourceforge.net/projects/exiftool/files/$1/download"; }

rm -rf "$BIN"
mkdir -p "$BIN"
case "$TRIPLE" in
  *windows*)
    fetch "exiftool-${VERSION}_64.zip" "$TMP/et.zip"
    (cd "$TMP" && unzip -q et.zip)
    SRC="$TMP/exiftool-${VERSION}_64"
    cp "$SRC/exiftool(-k).exe" "$BIN/backtrack-exiftool-$TRIPLE.exe"
    cp -r "$SRC/exiftool_files" "$BIN/exiftool_files"
    "$BIN/backtrack-exiftool-$TRIPLE.exe" -ver
    ;;
  *)
    fetch "Image-ExifTool-${VERSION}.tar.gz" "$TMP/et.tgz"
    tar -xzf "$TMP/et.tgz" -C "$TMP"
    SRC="$TMP/Image-ExifTool-$VERSION"
    mkdir -p "$BIN/exiftool_files"
    cp "$SRC/exiftool" "$BIN/exiftool_files/exiftool"
    cp -r "$SRC/lib" "$BIN/exiftool_files/lib"
    cp "$ROOT/scripts/exiftool-unix-launcher.sh" "$BIN/backtrack-exiftool-$TRIPLE"
    chmod +x "$BIN/backtrack-exiftool-$TRIPLE" "$BIN/exiftool_files/exiftool"
    "$BIN/backtrack-exiftool-$TRIPLE" -ver
    ;;
esac
echo "ExifTool $VERSION ready for $TRIPLE"
