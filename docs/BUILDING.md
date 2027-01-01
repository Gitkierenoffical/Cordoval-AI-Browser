# Building Cordoval AI Browser

This guide covers running the app from source, running the tests and making builds on Windows and Linux.

## Prerequisites

- Node.js 22.12 or later. Check what you have with `node --version`. Electron 45.8.3 declares `engines.node` as `>= 22.12.0`. The workspace used for this guide has Node v24.24.0.
- git
- curl and tar, for fetching the voice files
- g++, for the Linux voice helper
- x86_64-w64-mingw32-g++, for the Windows voice helper when you build it on Linux

Running an AppImage may also need `libfuse2` from your distribution.

## Clone and install

```
git clone https://github.com/Gitkierenoffical/Cordoval-AI-Browser.git
cd Cordoval-AI-Browser
npm install
```

## Voice files

The built-in speech recognition and spoken voice need the local models and the native helper. `scripts/fetch-voice.mjs` does this work:

- It downloads pinned archives to `vendor/cache` and checks their SHA-256 hashes.
- It unpacks the archives in `vendor/cache/unpack` and copies Parakeet, Kokoro and the English text normalisation rules into `vendor/voice/models`.
- It downloads the sherpa-onnx runtime for the chosen platform into `vendor/voice/<platform>`.
- It copies the models and lexicons, adds a few custom lexicon entries, and compiles `native/voice-helper.cpp`.
- It writes `vendor/voice/READY` when the files are ready.

Run it on its own with:

```
node scripts/fetch-voice.mjs
```

By default it fetches only the current platform: Linux on Linux, Windows on Windows. Use `--linux-only` for Linux only, or `--win` to fetch Linux and Windows. On Linux, the Windows helper is compiled with `x86_64-w64-mingw32-g++`.

The Windows runtime step reads the sherpa-onnx headers from `vendor/include`, which come from the Linux runtime archive. If they are missing on a fresh Windows checkout, the script stops with a message saying the headers are missing. The `--win` option fetches both platforms, which is why `npm run pack:win` on Linux prepares the Windows helper with the MinGW cross compiler.

`npm run build` always runs `scripts/fetch-voice.mjs` first, and `npm start` runs `npm run build` first. On a fresh checkout, `npm start` downloads and compiles the voice files before the app opens. This needs internet access, curl, tar and a C++ compiler. If that step fails, the build stops.

Without the voice files, built-in speech does not work: the app reports that the built-in voice could not be started. The app can still use the optional OpenRouter speech models, which are paid.

## Build and run from source

```
npm run build
npm start
```

`npm run build` runs the voice fetch step, then bundles the main process, preload scripts and renderer files with esbuild into `dist/`, and copies the HTML, CSS and assets there. `npm start` runs the build and then launches `electron .`.

## Tests

```
npm run test:unit
npm run test:e2e
npm test
```

- `npm run test:unit` runs the Vitest unit tests in `tests/unit`.
- `npm run test:e2e` builds the app and runs the Playwright Electron tests in `tests/e2e`. These use local fixture pages and a mock OpenRouter server, so they do not need a real key.
- On Linux without a display, run the end-to-end tests with `xvfb-run -a npm run test:e2e`.
- `npm test` runs the unit tests and then the end-to-end tests.

The live smoke test is off by default and needs a real OpenRouter key. The key is read from the environment and is not printed:

```
CORDOVAL_LIVE_SMOKE=1 OPENROUTER_API_KEY=your-key npm run smoke:live
```

## Packaging

Build outputs go to `release/`. The packaging scripts stage the platform voice files into `vendor/voice-pack`, which `electron-builder.yml` includes as the `voice` resource folder. The `afterPack` script, `scripts/after-pack.cjs`, flips Electron fuses on the packaged executable.

### Windows

```
npm run pack:win
```

This builds the app, fetches Linux and Windows voice files (so the MinGW cross compiler is needed on Linux), stages the Windows voice files, and runs `electron-builder --win --x64`. `electron-builder.yml` configures two Windows targets: a zip and an NSIS installer. Output goes to `release/` as a zip and `Cordoval-AI-Browser-Setup-<version>.exe`.

The current beta release ships a zip only. There is no installer in the release.

### Linux

```
npm run pack:linux
```

This builds the app, stages the Linux voice files, and runs `electron-builder --linux --x64 --dir`. It produces an unpacked application folder under `release/`.

```
npm run pack:linux:dist
npm run pack:linux:appimage
```

Both scripts run the same command: `electron-builder --linux --x64` with the Linux voice files staged. `electron-builder.yml` configures an AppImage and a `tar.gz` for x64, so both are produced in `release/`.

### SHA-256 checksums

You can make a checksum file for a build with `sha256sum`:

```
sha256sum release/Cordoval-AI-Browser-1.0.0-beta.5-linux-x86_64.AppImage
sha256sum release/Cordoval-AI-Browser-1.0.0-beta.5-linux-x86_64.AppImage > release/Cordoval-AI-Browser-1.0.0-beta.5-linux-x86_64.AppImage.sha256
```

Use the actual output file names in `release/`. On Windows you can use `Get-FileHash <file> -Algorithm SHA256` in PowerShell.

## Project layout

```
assets/          icons and the Outfit font
docs/            guides for voice, security, sign-in tests, live smoke and architecture
native/          C++ voice helper that links to the sherpa-onnx C API
scripts/         build, voice fetch, voice staging, after-pack fuses and live smoke
src/main/        Electron main process: window, tabs, assistant, voice, store, OpenRouter
src/preload/     preload scripts for the app UI and the overlay
src/renderer/    browser UI, assistant panel, settings, overlay and new tab
src/shared/      shared types and pure logic used by main, renderer and tests
tests/           unit tests, Electron end-to-end tests, fixtures and a mock server
vendor/          downloaded voice files and runtime (created by the voice script, ignored by git)
dist/            build output (ignored by git)
release/         packaged output (ignored by git)
```
