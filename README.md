# Backtrack

Puts the places from your Google Timeline export back into your camera photos (JPEG GPS tags), with a map to check and fix them.

## Building

Requirements: Node 20+, Rust stable with the MSVC toolchain.

ExifTool (the only thing that writes to photos) is bundled as a sidecar and is not committed. Fetch it for your platform (this replaces `src-tauri/binaries/`):

```
bash scripts/fetch-exiftool.sh x86_64-pc-windows-msvc    # or x86_64-unknown-linux-gnu, aarch64-apple-darwin, ...
```

On Windows this installs the official Windows build as `src-tauri/binaries/backtrack-exiftool-<triple>.exe` plus `exiftool_files/`. On macOS and Linux it installs the Perl build with a small launcher (`scripts/exiftool-unix-launcher.sh`), which needs the system `perl`.

Then:

```
npm install
npm test
npm run tauri dev
```

Build the installer:

```
npm run tauri build
```

This writes `src-tauri/target/release/bundle/nsis/Backtrack_<version>_x64-setup.exe` (and an `.msi` under `src-tauri/target/release/bundle/msi/`). The installer includes ExifTool, so fetch it first.

Optional: `TT_REAL_JPEG_DIR=<folder of your own JPEGs> npm test` also runs the write-safety test against copies of those photos (originals are never modified).

## CI

`.github/workflows/build.yml` builds unsigned installers on every push to `master`, on pull requests, and on demand: Windows (`.exe` and `.msi`), Debian/Ubuntu (`.deb`), Arch Linux (`.pkg.tar.zst`) and macOS (`.dmg`, Apple Silicon and Intel). Download them from the run's **Artifacts**. The Windows job also runs the tests.
