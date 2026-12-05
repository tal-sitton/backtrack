#!/bin/sh
# Backtrack's ExifTool sidecar on macOS and Linux: runs the bundled Perl ExifTool
# (resources/exiftool_files) with the system perl. Installed next to the app binary.
DIR=$(cd "$(dirname "$0")" && pwd -P)
for d in \
  "$DIR/../Resources/exiftool_files" \
  "$DIR/exiftool_files" \
  "$DIR"/../lib/*/exiftool_files; do
  if [ -f "$d/exiftool" ]; then
    exec perl "$d/exiftool" "$@"
  fi
done
echo "Backtrack: bundled ExifTool not found (looked next to $DIR)" >&2
exit 127
