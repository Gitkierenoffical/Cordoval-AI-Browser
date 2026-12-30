# Cordoval AI Browser

A free, open source desktop browser you control by talking or typing.

Connect your own OpenRouter key, say what you want done, and watch each step happen. You can stop it at any time, and it asks before it sends, buys, deletes, submits or signs in.

**Status:** version 1 beta for Windows. The code is kept portable so Mac can follow.

## What you need

- Windows 10 or later, 64-bit
- An OpenRouter key from [openrouter.ai](https://openrouter.ai)

## Install on Windows

Download the zip from the pre-release, unpack it, and open `Cordoval AI Browser.exe`. An installer was not produced for this beta. The build is unsigned. Windows SmartScreen may say that it protected your PC. Choose **More info**, then **Run anyway**, only if you trust the file you downloaded. Check the SHA-256 checksum in the release notes before you run it.

## First use

1. Open Cordoval AI Browser.
2. Read the notice. Voice recordings and the content of pages the assistant works on are sent to OpenRouter and the AI provider you choose.
3. Open Settings, paste your OpenRouter key, test it, and choose a model.
4. Hold **Hold to talk**, or type a request, then send it.

The microphone is only on while you hold or toggle talk. There is no always-on listening.

## Privacy

- No account, no Cordoval server and no telemetry.
- Your key and your data stay on your computer.
- The key is encrypted with the operating system store when that is available. If it is not, the key is kept in memory for the session only.
- Backup and Load never include the key.

## Develop

```
npm install
npm start
npm test
```

Live smoke test, off by default:

```
CORDOVAL_LIVE_SMOKE=1 OPENROUTER_API_KEY=your-key npm run smoke:live
```

See [docs/SIGN_IN_TESTS.md](docs/SIGN_IN_TESTS.md), [docs/SECURITY.md](docs/SECURITY.md) and [docs/LIVE_SMOKE.md](docs/LIVE_SMOKE.md).

## Contact

management@cordoval.co.uk

## Licence

MIT. See [LICENSE](LICENSE).
