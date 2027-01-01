# Third-party notices

This file is the Markdown version of [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt), which the app shows in Settings. It lists the software, models and fonts bundled with Cordoval AI Browser, plus the main development tools used to build it.

Cordoval AI Browser itself is released under the MIT licence. See [LICENSE](LICENSE).

## Bundled components

### Electron 45.8.3

- Licence: MIT
- Source: https://github.com/electron/electron
- Notice: Copyright (c) Electron contributors. Copyright (c) 2013-2020 GitHub Inc.
- Electron bundles Chromium and Node.js. Their licences are listed in `LICENSES.chromium.html`, which is shipped with Electron.

### sherpa-onnx 2.0.4

- Licence: Apache License 2.0
- Source: https://github.com/k2-fsa/sherpa-onnx
- Used as the speech runtime. Version 2.0.4 does not include espeak-ng.

### ONNX Runtime

- Licence: MIT
- Source: https://github.com/microsoft/onnxruntime
- Shipped as the library used by sherpa-onnx. It is `libonnxruntime.so` on Linux and `onnxruntime.dll` on Windows.

### NVIDIA Parakeet TDT 0.6B v2, int8 ONNX export

- Licence: Creative Commons Attribution 4.0
- Source model: https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2
- ONNX export: https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models
- Attribution: NVIDIA. The export is redistributed under Creative Commons Attribution 4.0.
- NVIDIA does not endorse this project.

### Kokoro 82M multi-language v1.0, full precision

- Licence: Apache License 2.0
- Source: https://huggingface.co/hexgrad/Kokoro-82M
- Packaged export: https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
- Model file: `model.onnx` at full precision.
- The `LICENSE` file inside the packaged model is Apache 2.0, and the Hugging Face model card lists `apache-2.0`.
- Curated British and American English voices are included, with `bf_emma` as the default.
- Lexicons shipped from the archive: `lexicon-gb-en.txt` and `lexicon-us-en.txt`.
- The `espeak-ng-data` folder, dictionary folders and Chinese language files from that archive are not included.

### English text normalisation rules

- Licence: Apache License 2.0
- Source: https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
- File: `english-tn/english_tn.fst`
- The `LICENSE` in the `english-tn` archive is Apache 2.0.

### Outfit font

- Licence: SIL Open Font License 1.1
- Copyright 2021 The Outfit Project Authors
- Licence file: [assets/fonts/OFL.txt](assets/fonts/OFL.txt)

### Native voice helper

- Licence: MIT, as part of this project
- File: `native/voice-helper.cpp`
- It links to the sherpa-onnx C API.

## Development and build tools

These tools are used to develop and build the app. They are not bundled in the app. Versions below are the ones installed from the repository's `package.json` when this file was written.

| Tool | Version | Licence | Source |
| --- | --- | --- | --- |
| electron-builder | 26.18.0 | MIT | https://github.com/electron-userland/electron-builder |
| esbuild | 0.27.7 | MIT | https://github.com/evanw/esbuild |
| typescript | 5.9.3 | Apache License 2.0 | https://github.com/microsoft/TypeScript |
| vitest | 3.2.7 | MIT | https://github.com/vitest-dev/vitest |
| @playwright/test | 1.66.1 | Apache License 2.0 | https://github.com/microsoft/playwright |
| @electron/fuses | 1.8.0 | MIT | https://github.com/electron/fuses |
| @types/node | 26.6.12 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |

Electron 45.8.3 is also a development dependency, and it is bundled in the app as described above.

## GPL and other components

No GPL components are included. espeak-ng is not included. Piper phonemizer is not included.
