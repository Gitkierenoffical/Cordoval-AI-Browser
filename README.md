# Cordoval AI Browser

A free, open source desktop browser you control by talking or typing.

Connect your own OpenRouter key, say what you want done, and watch each step happen. You can stop it at any time, and it asks before it sends, buys, deletes, submits or signs in.

**Status:** version 1.0.0-beta.5, a beta pre-release for Windows and Linux. It has not yet been run on a real Windows PC. There is no installer for Windows: the Windows build is a zip. The build is not code-signed. On Linux, when the system key store is not available, the key is kept only for the session. The code is kept portable so Mac can follow.

Website: https://browser.cordoval.co.uk

## Build on it

Cordoval AI Browser is a free, open source building block for developers. You can use it, change it, rebrand it and ship your own product built on it, for free, under the MIT licence, as long as you keep the licence and copyright notice.

- [Building guide](docs/BUILDING.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Contributing](CONTRIBUTING.md)
- [Disclaimer](DISCLAIMER.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Releases](https://github.com/Gitkierenoffical/Cordoval-AI-Browser/releases)
- [Source zip](https://github.com/Gitkierenoffical/Cordoval-AI-Browser/archive/refs/heads/main.zip)

## What you need

- Windows 10 or later, 64-bit, or Linux x64
- An OpenRouter key from [openrouter.ai](https://openrouter.ai)

## Install on Windows

Download the zip from the [releases page](https://github.com/Gitkierenoffical/Cordoval-AI-Browser/releases), unpack it, and open `Cordoval AI Browser.exe`. There is no installer for this beta. The build is unsigned. Windows SmartScreen may say that it protected your PC. Choose **More info**, then **Run anyway**, only if you trust the file you downloaded. Check the SHA-256 checksum in the release notes before you run it.

## Install on Linux

Download the AppImage or tar.gz for x64 from the [releases page](https://github.com/Gitkierenoffical/Cordoval-AI-Browser/releases). Make the AppImage executable, then run it. If the AppImage does not start, install `libfuse2` from your distribution. Some Linux setups may need you to run the AppImage with `--no-sandbox`. The tar.gz contains the unpacked app and can be run from its folder.

## First use

1. Open Cordoval AI Browser.
2. Read the notice. With built-in voice, recordings stay on this computer. What you said, as text, and the content of pages the assistant works on are sent to OpenRouter and the AI provider you choose.
3. Open Settings, paste your OpenRouter key, test it, and choose a model.
4. Hold **Hold to talk**, or type a request, then send it.

The microphone is only on while you hold or toggle talk. There is no always-on listening.

## Privacy

- No account, no Cordoval server and no telemetry.
- Your key and your data stay on your computer.
- The key is encrypted with the operating system store when that is available. If it is not, the key is kept in memory for the session only.
- Backup and Load never include the key.
- Built-in speech recognition and the British spoken voice run on this computer. Recordings are not sent away. The recognised text and page content still go to OpenRouter and the chosen AI provider.
- OpenRouter speech is optional, paid, and needs credit. Free OpenRouter speech needs at least $0.50 of balance.
- Third-party notices are in Settings, in `THIRD_PARTY_NOTICES.txt` and in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Beta and disclaimer

This is a development project in beta. It may contain bugs and change without notice, and it is provided as is. See [DISCLAIMER.md](DISCLAIMER.md).

## Develop

```
npm install
npm start
npm test
```

Live smoke test, off by default, needs a real OpenRouter key:

```
CORDOVAL_LIVE_SMOKE=1 OPENROUTER_API_KEY=your-key npm run smoke:live
```

See [docs/BUILDING.md](docs/BUILDING.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SIGN_IN_TESTS.md](docs/SIGN_IN_TESTS.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/LIVE_SMOKE.md](docs/LIVE_SMOKE.md) and [docs/VOICE.md](docs/VOICE.md).

## Contact

management@cordoval.co.uk

## Licence

MIT. Copyright (c) 2026 Kieren Day (Cordoval). See [LICENSE](LICENSE).
