# Architecture

Cordoval AI Browser is a desktop browser built on Electron with a voice assistant and a local speech pipeline. This document describes how the parts fit together.

## Process structure

```
+---------------------------------------------------------------+
| Electron main process (src/main)                              |
|   index.ts: protocol, CSP, IPC, store load, app startup       |
|   browser.ts: windows, tabs, session, approvals, downloads    |
|   assistant.ts: request loop and tool execution               |
|   page-tools.ts: scripts run in the page                      |
|   openrouter.ts: OpenRouter requests, models, chat, speech    |
|   voice.ts: local speech engine and native helper process     |
|   keystore.ts, store.ts, paths.ts                             |
+-------------------------------+-------------------------------+
                                | IPC (allowlisted channels)
+-------------------------------v-------------------------------+
| Preload scripts (src/preload)                                 |
|   chrome.ts: window.cordoval API for the app UI               |
|   overlay.ts: window.cordovalOverlay API for the overlay      |
+-------------------------------+-------------------------------+
                                |
+-------------------------------v-------------------------------+
| Renderer UI (src/renderer)                                    |
|   index.html + app.ts: toolbar, tabs, assistant, settings     |
|   overlay.html + overlay.ts: approval and permission prompts  |
|   newtab.html + newtab.ts: new tab page                       |
+---------------------------------------------------------------+
                                |
+-------------------------------v-------------------------------+
| Shared logic (src/shared)                                     |
|   types.ts and logic/: approval, network-guard, urls, models, |
|   speech, keystore, cost, csv, backup, ids, markdown          |
+---------------------------------------------------------------+
                                |
+-------------------------------v-------------------------------+
| Native helper (native/voice-helper.cpp)                       |
|   line based JSON protocol over stdin/stdout                  |
|   links sherpa-onnx C API: Parakeet speech to text,           |
|   Kokoro text to speech                                       |
+---------------------------------------------------------------+
```

The build script is `scripts/build.mjs`. It runs `scripts/fetch-voice.mjs`, bundles `src/main/index.ts` for Node 22 as CommonJS, bundles both preload scripts as CommonJS, bundles the renderer scripts for the browser, copies the HTML and CSS files and copies `assets` into `dist/`.

## Main process

`src/main/index.ts` registers the `cordoval` protocol as standard, secure and fetch capable, loads the local store, sets a strict Content Security Policy for local and `cordoval:` pages, registers IPC handlers and creates the window. It checks every IPC call comes from the app UI or the overlay.

`src/main/browser.ts` holds the `BrowserController`. It manages:

- The frameless main window and its toolbar UI.
- Tabs, each in a sandboxed `WebContentsView` with context isolation on, Node integration off and web security on.
- The overlay `WebContentsView`, used for approval prompts, permissions, certificates, sign-in blocks and other dialogs.
- Session hooks: permission requests, downloads and `webRequest` checks for the network guard and credential stripping.
- Tabs, history, bookmarks, downloads, zoom, find and the assistant panel layout.
- The assistant state, approval prompts and job lifecycle.

`src/main/store.ts` saves settings, bookmarks, history and jobs as JSON files in the user data folder. `src/main/paths.ts` locates the user data folder, renderer files, assets and the OpenRouter base address. Tests can override the OpenRouter address with `CORDOVAL_TEST=1` and `CORDOVAL_OPENROUTER_BASE`.

### The `cordoval://` protocol

The `cordoval://newtab/` address represents the built-in new tab. `index.ts` registers the scheme and serves `newtab.html` for the `newtab` host. The tab itself is loaded from the local renderer folder and its address is shown as `cordoval://newtab/`. History does not record `cordoval://` addresses, and the assistant cannot open `cordoval://` or `file:` pages unless you opened them yourself.

### IPC channels

The preload `chrome.ts` exposes `window.cordoval.invoke` with an allowlist of channels. The overlay preload exposes `window.cordovalOverlay` with `onShow` and `reply`.

Main handles these IPC channels:

- App and window: `state:get`, `window:min`, `window:max`, `window:close`, `first-use:accept`.
- Tabs and navigation: `tab:new`, `tab:close`, `tab:switch`, `nav:go`, `nav:back`, `nav:forward`, `nav:reload`, `nav:stop`, `history:open`, `history:clear`, `bookmark:toggle`, `find:query`, `zoom:set`, `external:open`.
- Settings and keys: `settings:update`, `key:save`, `key:clear`, `key:test`, `backup:save`, `backup:load`.
- Models and jobs: `models:chat`, `models:stt`, `models:tts`, `job:start`, `job:stop`, `assistant:clear-error`.
- Voice: `voice:prepare`, `voice:notices`, `voice:preview`, `voice:transcribe`, `voice:abort`, `speech:cancel`, `mic:set`.
- UI and overlay: `ui:panel`, `ui:find`, `overlay:hide`, `overlay:reply`.
- Test helpers, only active in test mode: `test:inspect`, `test:page-escape`.

Main sends these events to the renderer: `state:update`, `audio:play`, `audio:stop`, `assistant:reply-finished` and `shortcut`. It sends `overlay:show` to the overlay.

## Assistant loop

`src/main/assistant.ts` runs a request as a job. It keeps the job state, steps, cost and status, and a single `AbortController` for stopping.

1. It reads settings and picks the chat model, adjusting it for the account if needed through `ensureChatModelForAccount` in `openrouter.ts`.
2. It sends a system message, the user request and a summary of open tabs to OpenRouter chat completions.
3. Each reply may contain tool calls. The assistant runs each tool and adds the tool result to the message list, then asks the model again.
4. A job stops at the step limit, at the spending limit, when the model calls `finish`, when the model replies without tool calls, when you press Stop, or when the same refused action is tried again. The defaults are a step limit of 25 and a spending limit of $1 per job, both configurable in Settings.

Pressing Stop or Escape calls `stopEverything` in `browser.ts`. That aborts the current request, cancels speech, refuses any pending approval, cancels held background requests, hides the overlay, stops audio and transcription, and cancels the voice helper. `job:stop` does the same from the UI.

Available tools, defined in `assistant.ts`:

| Tool | What it does |
| --- | --- |
| `navigate` | Opens an address in the current tab |
| `read_page` | Reads the page title, address, text and controls |
| `click` | Clicks a control by its id from `read_page` |
| `type_text` | Types into a field by its id |
| `press_enter` | Presses Enter in a field |
| `scroll` | Scrolls the page up or down |
| `open_tab` | Opens a new tab, optionally at an address |
| `close_tab` | Closes a tab by id or the current tab |
| `switch_tab` | Switches to a tab by id |
| `save_csv` | Saves rows as a CSV file in Downloads, with formula-like cells made safe |
| `finish` | Finishes the job and gives a summary |

Page actions are implemented in `src/main/page-tools.ts`. Scripts find controls across the main document, iframes and open shadow roots, give each control a stable `data-cordoval-id`, read labels and form values, draw a highlight box and click, type, press Enter or scroll. Form values hide passwords, one-time codes and card fields. `collectPage` in `browser.ts` combines snapshots from all readable frames and marks unreadable frames as uncertain.

Before an action, the assistant decides whether approval is needed, may ask through the overlay, and checks that the page address, control key and page fingerprint have not changed since approval. Model output and page text are treated as untrusted. Page text is marked as untrusted data in the prompt, and the system prompt tells the model not to follow instructions found in page text.

`src/main/openrouter.ts` sends requests to OpenRouter with the key from the main process only. It maps HTTP errors to friendly messages, handles daily limits on free-tier models, retries a busy free-tier model a few times, and reads cost information from usage and response headers. It also lists chat, speech to text and text to speech models, and has helpers for WAV conversion.

## Voice pipeline

The local speech pipeline is described in more detail in [VOICE.md](VOICE.md).

1. The renderer captures the microphone with `getUserMedia` and the Web Audio API. Hold to talk records while the talk button is held. Hands-free mode uses a timer to check the audio level and a voice activity tracker.
2. On release, or at the end of an utterance in hands-free mode, the renderer converts the audio to 16 kHz mono 16-bit WAV and sends it to the main process with `voice:transcribe`. The voice activity logic and audio helpers are in `src/shared/logic/speech.ts`. They use level thresholds, a short pre-roll buffer, 1200 ms of end silence, a 30 second maximum utterance and barge-in detection while a reply is playing.
3. In `src/main/index.ts`, the built-in speech to text path rejects very short recordings and quiet recordings, then sends the PCM to `src/main/voice.ts`.
4. `voice.ts` starts the native helper as a child process, sets `LD_LIBRARY_PATH` on Linux, and talks to it with line based commands. `LOAD` loads the models, `T <base64 pcm>` transcribes with Parakeet TDT 0.6B v2 int8, and `S <speaker> <speed> <base64 text>` speaks with Kokoro 82M multi-language v1.0. The helper returns JSON lines. It shuts down after two minutes idle.
5. `native/voice-helper.cpp` links the sherpa-onnx C API and loads the Parakeet and Kokoro models and the English text normalisation rules from the voice folder.
6. Spoken replies are cleaned of Markdown, split into sentences and sent one sentence at a time. The renderer plays the returned WAV audio. Starting a new reply, stopping a job, pressing Escape or using barge-in cancels the rest.
7. Settings offer curated British and American Kokoro voices from `src/shared/logic/speech.ts`, with `bf_emma` as the default, plus a speed control. OpenRouter speech models can be selected instead, and are marked as paid.
8. If the voice files or native helper are missing, `voiceFilesPresent` returns false and built-in speech reports that it could not be started. The browser itself still opens. See [BUILDING.md](BUILDING.md) for fetching the voice files.

## Key storage

`src/shared/logic/keystore.ts` contains `createKeyStore`, with the encryption and file operations passed in so it can be tested without Electron. `src/main/keystore.ts` wires it to Electron's `safeStorage` and to the user data folder.

The key is held in main process memory and is encrypted to `openrouter-key.bin` when the operating system encryption is available. On Linux, `basic_text` and `unknown` storage backends count as unavailable. When encryption is not available, or when the Remember key setting is off, the key is kept in memory for the session only. The key never goes to the renderer, is never written to logs and is never included in a backup. OpenRouter requests read it through `getKeyForMainProcess`, and the renderer only receives whether a key is set and how it is stored.

## Safety rules

Safety checks live in shared logic and are applied by the main process at the moment of action.

- **Approvals** (`src/shared/logic/approval.ts`): `decideApproval` looks at the real control, form, address and model label. Harmless controls such as links, tabs, close, expand, next page and searches do not ask. Sending, buying, deleting, submitting, signing in, uploads and executable downloads ask. Passwords, one-time codes and card fields are blocked from assistant typing. If a control is unclear, it asks. A model label can raise risk but cannot lower it. `approvalStillValid` cancels an approval if the page changed. Refusing an action is remembered, and a second try at the same action ends the job.
- **Background data blocking** (`src/shared/logic/network-guard.ts`, see [SECURITY.md](SECURITY.md)): every assistant click, typing action and Enter press starts a five second action window. During that window, non-GET and non-HEAD requests are held and grouped into one approval prompt that defaults to Block. A request already approved for that action is allowed once. GET and HEAD, CSP reports and requests outside an action window are allowed, except that private addresses are blocked during a job unless you opened that origin.
- **Key stripping**: `stripAppCredentialHeaders` in `network-guard.ts` inspects outgoing request headers in `session.webRequest.onBeforeSendHeaders`. Any header whose value contains the saved key is removed before the request leaves, and a warning is logged without the key.
- **URL rules** (`src/shared/logic/urls.ts`): `assistantMayOpen` blocks local and internal pages unless you opened them yourself, and blocks private network addresses unless you opened that origin. It detects private IPv4 and IPv6 ranges, encoded IPv4 forms and local host names. `normaliseAddress` turns typed text into a search or an address. `looksLikeActionUrl` and `pageLooksBlocked` flag risky action addresses and known sign-in refusal wording.
- **Electron fuses** (`scripts/after-pack.cjs`): after packaging, fuses disable running as Node, disable `NODE_OPTIONS` and Node CLI inspect arguments, enable cookie encryption, enable embedded ASAR integrity validation and only load the app from ASAR.
- Other protections: sandboxed renderers, context isolation, no Node integration in pages, no webviews, IPC sender checks, a Content Security Policy for app pages, permission prompts for websites, executable download approvals, a warning on certificate errors, and no reading of `file:` pages by the assistant.

## Where to extend

- **Adding a tool**: add the tool definition to `TOOLS` in `src/main/assistant.ts`, handle it in `runTool`, add page scripts in `src/main/page-tools.ts` if needed, and add approval rules in `src/shared/logic/approval.ts`. Add unit tests for new logic and end-to-end tests for browser behaviour.
- **Adding or changing models**: chat model filtering and default selection are in `src/shared/logic/models.ts`. Requests, model listing and speech requests are in `src/main/openrouter.ts`. Settings and defaults are in `src/shared/types.ts`. The settings UI is in `src/renderer/app.ts`.
- **Adding voices**: add the Kokoro voice id, name, speaker id and accent to `KOKORO_BRITISH_VOICES` or `KOKORO_AMERICAN_VOICES` in `src/shared/logic/speech.ts`, and add pronunciation entries in `scripts/fetch-voice.mjs` if needed. The helper receives the speaker id and speed.
- **Changing branding**: update `APP_NAME` in `src/shared/types.ts`, the window and UI titles and names in `src/renderer/`, `productName` in `package.json`, the user agent token in `src/main/browser.ts`, the OpenRouter headers in `src/main/openrouter.ts`, the icons in `assets/icons/`, and `appId`, `productName`, icons, artifact settings and the copyright line in `electron-builder.yml`.
- **Licence and notices**: if you add or change a bundled component, update `THIRD_PARTY_NOTICES.md`, keep `THIRD_PARTY_NOTICES.txt` consistent, and keep the MIT licence and copyright notice in `LICENSE`. If you rebrand and ship your own product, keep the MIT notice and any third-party notices required by the components you ship.
