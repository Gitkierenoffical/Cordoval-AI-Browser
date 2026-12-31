import {
  KOKORO_AMERICAN_VOICES,
  KOKORO_BRITISH_VOICES,
  KOKORO_DEFAULT_VOICE,
  KOKORO_VOICES,
  VadTracker,
  type KokoroVoice,
} from '../shared/logic/speech';

interface CordovalApi {
  invoke: (channel: string, payload?: unknown) => Promise<any>;
  onState: (handler: (state: any) => void) => void;
  onAudio: (handler: (payload: { mime: string; data: string; sessionId?: string }) => void) => void;
  onAudioStop: (handler: (payload?: { reason?: 'interrupt' | 'stop' }) => void) => void;
  onReplyFinished: (handler: () => void) => void;
  onShortcut: (handler: (payload: { key: string; shift: boolean }) => void) => void;
  stopSpeaking: () => Promise<any>;
}

const api = (window as unknown as { cordoval: CordovalApi }).cordoval;
const $ = (id: string) => document.getElementById(id) as HTMLElement;

let state: any = null;
let media: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let audioContext: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let levelTimer = 0;
let panelMode: 'settings' | 'history' | 'bookmarks' | 'downloads' | 'jobs' | null = null;
let settingsBuilt = false;
let playing: HTMLAudioElement | null = null;
let audioSession: string | null = null;
let audioQueue: { mime: string; data: string }[] = [];
let audioBusy = false;
let ttsChoices: any[] = [];
let talkToken = 0;
let awaitingReply = false;
let replyAudioPending = false;
let handsFreePaused = false;
let lastHandsFreeSetting: boolean | null = null;
let hfStream: MediaStream | null = null;
let hfContext: AudioContext | null = null;
let hfAnalyser: AnalyserNode | null = null;
let hfTimer = 0;
let hfVad: VadTracker | null = null;
let hfRecorder: MediaRecorder | null = null;
let hfChunks: Blob[] = [];
let hfRecording = false;
let hfProcessing = false;
let hfStarting = false;
let hfToken = 0;

function applyTheme(appearance: string): void {
  const dark =
    appearance === 'dark' ||
    (appearance === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function keyStatusText(snapshot: any = state): string {
  if (!snapshot?.hasKey) return 'No key set.';
  if (snapshot.keyStorage === 'encrypted') return 'Saved and encrypted on this computer.';
  if (snapshot.keyStorage === 'memory') return 'Kept for this session only.';
  return 'No key set.';
}

function inlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function renderMarkdown(raw: string): string {
  const lines = escapeHtml(raw).split(/\n/);
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const close = () => {
    if (!list) return;
    out.push(`</${list}>`);
    list = null;
  };
  for (const line of lines) {
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+\.\s+(.*)$/);
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      if (list !== kind) {
        close();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inlineMarkdown((bullet || numbered)?.[1] || '')}</li>`);
      continue;
    }
    close();
    if (!line.trim()) continue;
    out.push(`<p>${inlineMarkdown(line)}</p>`);
  }
  close();
  return out.join('') || `<p>${inlineMarkdown(escapeHtml(raw))}</p>`;
}

function clearAssistantError(): void {
  const err = $('assistant-error');
  err.hidden = true;
  err.textContent = '';
}

function setOrb(el: HTMLElement, next: string, label: string): void {
  const level = el.style.getPropertyValue('--level') || '0';
  el.className = `orb ${next}`;
  el.style.setProperty('--level', level);
  el.setAttribute('aria-label', label);
}

function render(next: any): void {
  state = next;
  applyTheme(next.settings.appearance);
  const nowHandsFree = Boolean(next.settings.handsFree);
  if (lastHandsFreeSetting === null) {
    lastHandsFreeSetting = nowHandsFree;
    if (nowHandsFree && next.settings.firstUseAccepted && !jobActive()) {
      handsFreePaused = false;
      void startHandsFreeSession();
    }
  } else if (nowHandsFree !== lastHandsFreeSetting) {
    applyHandsFreeLocal(nowHandsFree);
  }
  if (awaitingReply && next.assistantState === 'error' && !next.pendingApproval) {
    awaitingReply = false;
    maybeResumeHandsFree();
  }
  renderTabs();
  const active = next.tabs.find((tab: any) => tab.id === next.activeTabId);
  const shownUrl = !active?.url || active.url === 'cordoval://newtab/' || String(active.url).includes('newtab.html') ? '' : active.url;
  const address = $('address') as HTMLInputElement;
  if (document.activeElement !== address) address.value = shownUrl;
  ($('btn-back') as HTMLButtonElement).disabled = !active?.canGoBack;
  ($('btn-forward') as HTMLButtonElement).disabled = !active?.canGoForward;
  ($('btn-reload') as HTMLButtonElement).hidden = Boolean(active?.loading);
  ($('btn-stopnav') as HTMLButtonElement).hidden = !active?.loading;
  const newtab = $('newtab');
  const isNewTab = !active?.url || active.url === 'cordoval://newtab/' || String(active.url).includes('newtab.html');
  newtab.hidden = !isNewTab;
  $('assistant').hidden = !next.assistantOpen;
  renderAssistant();
  renderFind();
  renderShelves();
  ($('first-use') as HTMLElement).hidden = Boolean(next.settings.firstUseAccepted);
  ($('first-use-backdrop') as HTMLElement).hidden = Boolean(next.settings.firstUseAccepted);
  ($('zoom-label') as HTMLElement).textContent = `${Math.round((next.zoom || 1) * 100)}%`;
  if (panelMode && panelMode !== 'settings') renderPanel();
  else if (panelMode === 'settings' && !settingsBuilt) renderPanel();
}

function renderTabs(): void {
  const strip = $('tabstrip');
  strip.innerHTML = '';
  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === state.activeTabId ? ' active' : '') + (tab.loading ? ' loading' : '');
    el.setAttribute('role', 'tab');
    el.tabIndex = 0;
    if (tab.favicon) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = tab.favicon;
      el.appendChild(img);
    } else {
      const mark = document.createElement('span');
      mark.className = 'tab-fallback';
      el.appendChild(mark);
    }
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = tab.title || 'New tab';
    el.title = tab.title || 'New tab';
    el.appendChild(title);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.setAttribute('aria-label', 'Close tab');
    close.title = 'Close tab';
    close.textContent = '×';
    el.appendChild(close);
    el.addEventListener('click', () => api.invoke('tab:switch', { id: tab.id }));
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      void api.invoke('tab:close', { id: tab.id });
    });
    strip.appendChild(el);
  }
  const add = document.createElement('button');
  add.className = 'tab-add';
  add.type = 'button';
  add.textContent = '+';
  add.setAttribute('aria-label', 'New tab');
  add.title = 'New tab';
  add.addEventListener('click', () => api.invoke('tab:new', {}));
  strip.appendChild(add);
}

function audioIsActive(): boolean {
  return audioBusy || Boolean(playing) || audioQueue.length > 0;
}

function jobActive(): boolean {
  if (!state) return false;
  const status = state.currentJob?.status;
  return (
    status === 'running' ||
    ['thinking', 'working', 'waiting'].includes(state.assistantState) ||
    Boolean(state.pendingApproval)
  );
}

function setAssistantError(message: string): void {
  const err = $('assistant-error');
  err.hidden = false;
  err.textContent = message;
}

function applyHandsFreeLocal(enabled: boolean): void {
  lastHandsFreeSetting = enabled;
  if (state) state.settings.handsFree = enabled;
  if (enabled) {
    handsFreePaused = false;
    if (!jobActive() && !state?.voiceBusy) {
      if (hfStream) {
        hfVad?.reset();
        void api.invoke('mic:set', { active: true });
      } else {
        void startHandsFreeSession();
      }
    }
  } else {
    handsFreePaused = false;
    stopHandsFreeSession();
  }
  if (state) renderAssistant();
}

async function setHandsFree(enabled: boolean): Promise<void> {
  lastHandsFreeSetting = enabled;
  await api.invoke('settings:update', { handsFree: enabled });
  applyHandsFreeLocal(enabled);
}

function teardownHandsFreeMedia(): void {
  if (hfTimer) {
    clearInterval(hfTimer);
    hfTimer = 0;
  }
  if (hfRecorder) {
    try {
      hfRecorder.onstop = null;
      if (hfRecorder.state !== 'inactive') hfRecorder.stop();
    } catch {
      // The recorder may already have stopped.
    }
    hfRecorder = null;
  }
  hfRecording = false;
  hfChunks = [];
  if (hfStream) {
    hfStream.getTracks().forEach((track) => track.stop());
    hfStream = null;
  }
  if (hfContext) {
    void hfContext.close();
    hfContext = null;
  }
  hfAnalyser = null;
  hfVad = null;
  setLevel(0);
}

function stopHandsFreeSession(): void {
  hfToken += 1;
  hfStarting = false;
  hfProcessing = false;
  const hadMedia = Boolean(hfStream || hfTimer || hfRecorder);
  teardownHandsFreeMedia();
  if (hadMedia && !recorder && !media) void api.invoke('mic:set', { active: false });
}

async function startHandsFreeSession(): Promise<void> {
  if (!state?.settings?.handsFree || handsFreePaused) return;
  if (hfStream || hfStarting) return;
  if (recorder || media) return;
  if (!state.settings.firstUseAccepted) return;
  if (state.pendingApproval) return;
  const token = ++hfToken;
  hfStarting = true;
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (token !== hfToken || !state?.settings?.handsFree || handsFreePaused) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    hfStream = stream;
    if (hfContext) void hfContext.close();
    hfContext = new AudioContext();
    const source = hfContext.createMediaStreamSource(stream);
    hfAnalyser = hfContext.createAnalyser();
    hfAnalyser.fftSize = 1024;
    source.connect(hfAnalyser);
    hfVad = new VadTracker();
    await api.invoke('mic:set', { active: true });
    if (token !== hfToken || !state?.settings?.handsFree || handsFreePaused) {
      teardownHandsFreeMedia();
      return;
    }
    hfTimer = window.setInterval(hfTick, 50);
  } catch (error) {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    if (token === hfToken) {
      teardownHandsFreeMedia();
      const name = (error as { name?: string }).name;
      setAssistantError(name === 'NotFoundError' ? 'No microphone was found.' : 'Microphone access was denied.');
    }
  } finally {
    if (token === hfToken) hfStarting = false;
  }
}

function beginHandsFreeRecording(): void {
  if (hfRecording || hfProcessing || !hfStream) return;
  try {
    hfChunks = [];
    const rec = new MediaRecorder(hfStream);
    hfRecorder = rec;
    hfRecording = true;
    rec.ondataavailable = (event) => {
      if (event.data.size) hfChunks.push(event.data);
    };
    rec.start();
  } catch {
    hfRecording = false;
    hfRecorder = null;
  }
}

function beginBargeIn(): void {
  clearAssistantError();
  stopAudioPlayback();
  void api.stopSpeaking();
  if (!hfVad) return;
  const now = performance.now();
  hfVad.reset();
  hfVad.startUtterance(now);
  beginHandsFreeRecording();
}

function hfTick(): void {
  if (!hfAnalyser || !hfVad || !state) return;
  const data = new Float32Array(hfAnalyser.fftSize);
  hfAnalyser.getFloatTimeDomainData(data);
  let sum = 0;
  for (const value of data) sum += value * value;
  const rms = Math.sqrt(sum / data.length);
  if (!audioIsActive() || hfRecording) setLevel(Math.min(1, rms * 4));
  const now = performance.now();

  if (hfRecording) {
    const event = hfVad.step(rms, now);
    if (event === 'speech-end') void finishHandsFreeUtterance();
    return;
  }
  if (audioIsActive()) {
    const event = hfVad.step(rms, now);
    if (event === 'barge-in') beginBargeIn();
    return;
  }
  if (hfProcessing || awaitingReply || jobActive() || !state.settings.handsFree || handsFreePaused) {
    hfVad.reset();
    setLevel(0);
    return;
  }
  const event = hfVad.step(rms, now);
  if (event === 'speech-start') beginHandsFreeRecording();
}

function stopRecorderToBlob(rec: MediaRecorder | null, chunks: Blob[]): Promise<Blob | null> {
  if (!rec) return Promise.resolve(null);
  const type = rec.mimeType || 'audio/webm';
  if (rec.state === 'inactive') return Promise.resolve(new Blob(chunks, { type }));
  return new Promise((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type }));
    try {
      rec.stop();
    } catch {
      resolve(new Blob(chunks, { type }));
    }
  });
}

function wavIsSilent(wav: ArrayBuffer): boolean {
  if (wav.byteLength <= 44) return true;
  const view = new DataView(wav);
  let sum = 0;
  let count = 0;
  for (let i = 44; i + 1 < wav.byteLength; i += 2) {
    const value = view.getInt16(i, true) / 32768;
    sum += value * value;
    count += 1;
  }
  return count === 0 || Math.sqrt(sum / count) < 0.008;
}

function isSilentTranscriptionError(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('nothing was heard') || lower.includes('too short');
}

async function transcribeWav(wav: ArrayBuffer, token: number): Promise<any> {
  const bytes = new Uint8Array(wav);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  const result = await api.invoke('voice:transcribe', { data: btoa(binary), format: 'wav' });
  if (token !== hfToken) return { ok: false, stopped: true };
  return result;
}

async function finishHandsFreeUtterance(): Promise<void> {
  if (!hfRecording) return;
  const token = hfToken;
  hfRecording = false;
  const rec = hfRecorder;
  hfRecorder = null;
  const chunks = hfChunks;
  hfChunks = [];
  const blob = await stopRecorderToBlob(rec, chunks);
  if (token !== hfToken) return;
  hfProcessing = true;
  try {
    setLevel(0);
    if (!blob || !blob.size) return;
    const wav = await blobToWav(blob);
    if (token !== hfToken) return;
    if (!wav || wavIsSilent(wav)) return;
    const result = await transcribeWav(wav, token);
    if (token !== hfToken || result?.stopped) return;
    if (!result.ok) {
      const message = String(result.message || 'Speech could not be transcribed.');
      if (!isSilentTranscriptionError(message)) setAssistantError(message);
      return;
    }
    const text = String(result.text || '').trim();
    if (!text) return;
    clearAssistantError();
    ($('prompt') as HTMLTextAreaElement).value = text;
    ($('hero-prompt') as HTMLInputElement).value = text;
    await sendPrompt(text);
  } catch {
    // A failed hands-free pass should not stop the listening loop.
  } finally {
    if (token === hfToken) {
      hfProcessing = false;
      hfVad?.reset();
    }
  }
}

function maybeResumeHandsFree(): void {
  if (!state?.settings?.handsFree || handsFreePaused) return;
  if (state.pendingApproval) return;
  if (hfRecording || hfProcessing || recorder || media) return;
  if (jobActive() || awaitingReply) return;
  if (audioIsActive()) {
    replyAudioPending = true;
    return;
  }
  replyAudioPending = false;
  if (!hfStream) {
    void startHandsFreeSession();
  } else {
    hfVad?.reset();
    void api.invoke('mic:set', { active: true });
  }
}

function renderAssistant(): void {
  const labels: Record<string, string> = {
    idle: 'Idle',
    listening: 'Listening',
    thinking: 'Thinking',
    working: 'Working',
    waiting: 'Waiting for approval',
    error: 'Something went wrong',
  };
  const label = state.voiceBusy ? 'Getting your voice ready' : labels[state.assistantState] || 'Idle';
  setOrb($('orb'), state.assistantState, `Assistant ${label.toLowerCase()}`);
  setOrb($('hero-orb'), state.assistantState, `Assistant ${label.toLowerCase()}`);
  $('orb-label').textContent = label;
  const handsFree = Boolean(state.settings?.handsFree);
  const micFlag = $('mic-flag');
  micFlag.hidden = !state.micActive;
  micFlag.textContent = handsFree ? 'Listening (hands-free)' : 'Microphone on';
  const banner = $('handsfree-banner');
  banner.hidden = !handsFree;
  if (handsFree) {
    const listening = Boolean(state.micActive) || state.assistantState === 'listening';
    $('handsfree-status').textContent = handsFreePaused
      ? 'Hands-free paused'
      : listening
        ? 'Listening (hands-free)'
        : 'Hands-free ready';
  }
  const hfButton = $('btn-hands-free');
  hfButton.setAttribute('aria-pressed', handsFree ? 'true' : 'false');
  hfButton.textContent = handsFree ? 'Hands-free on' : 'Hands-free';
  ($('assistant-hint') as HTMLElement).hidden = Boolean(state.currentJob);
  ($('assistant-idle-note') as HTMLElement).hidden = Boolean(state.currentJob);
  const working = ['thinking', 'working', 'waiting', 'listening'].includes(state.assistantState);
  ($('btn-stop') as HTMLElement).hidden = !working && !state.voiceBusy && !state.micActive;
  const steps = $('steps');
  steps.innerHTML = '';
  const items = state.currentJob?.steps || [];
  items.forEach((step: any, index: number) => {
    const li = document.createElement('li');
    li.innerHTML = renderMarkdown(String(step.text || ''));
    if (index === items.length - 1) li.className = 'current';
    steps.appendChild(li);
  });
  const cost = state.currentJob?.cost;
  if (!state.currentJob) $('cost').textContent = 'No cost yet';
  else if (cost?.known) $('cost').textContent = `Cost: ${cost.usd === 0 ? '$0.00' : `$${Number(cost.usd).toFixed(cost.usd > 0 && cost.usd < 0.01 ? 6 : 4)}`}`;
  else $('cost').textContent = cost?.note || 'Cost not available';
  const limit = state.settings?.stepLimit || 0;
  $('progress').textContent = state.currentJob ? `${items.length} of ${limit} steps` : '';
}

function renderShelves(): void {
  const recent = (state.history || []).slice(0, 6);
  const bookmarks = (state.bookmarks || []).slice(0, 6);
  fillShelf('recent-shelf', 'recent-list', recent);
  fillShelf('bookmark-shelf', 'bookmark-shelf-list', bookmarks);
}

function fillShelf(sectionId: string, listId: string, items: { title: string; url: string }[]): void {
  const section = $(sectionId);
  const list = $(listId);
  list.innerHTML = '';
  section.hidden = items.length === 0;
  const empty = document.getElementById('shelf-empty');
  if (empty) {
    const any = (state.history || []).length > 0 || (state.bookmarks || []).length > 0;
    empty.hidden = true;
    void any;
  }
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.title || item.url;
    button.title = item.url;
    button.addEventListener('click', () => api.invoke('history:open', { url: item.url }));
    list.appendChild(button);
  }
}

function renderPanel(): void {
  const panel = $('panel');
  panel.hidden = false;
  void api.invoke('ui:panel', { open: true });
  if (panelMode === 'settings') {
    settingsBuilt = true;
    const speed = Math.min(1.5, Math.max(0.7, Number(state.settings.ttsSpeed) || 1.0));
    panel.innerHTML = `
      <div class="settings-shell">
        <h2>Settings</h2>
        <section class="settings-section">
          <h3>AI connection</h3>
          <label class="field" for="key">OpenRouter key
            <input id="key" type="password" autocomplete="off" placeholder="${state.hasKey ? 'A key is saved' : 'Paste your key'}" />
          </label>
          <div class="row">
            <button type="button" id="save-key">Save key</button>
            <button type="button" id="test-key">Test key</button>
            <button type="button" id="clear-key">Remove key</button>
          </div>
          <div class="switch-row key-remember-row">
            <label id="remember-key-label" for="remember-key">Remember my key</label>
            <label class="switch">
              <input id="remember-key" type="checkbox" aria-labelledby="remember-key-label" ${state.settings.rememberKey ? 'checked' : ''}/>
              <span></span>
            </label>
          </div>
          ${
            state.encryptionAvailable
              ? ''
              : '<p id="encryption-note" class="note">Secure OS encryption is not available on this computer, so the key is kept for this session only.</p>'
          }
          <p id="key-status">${escapeHtml(keyStatusText(state))}</p>
          <label class="field" for="model-search">Search models
            <input id="model-search" placeholder="Search models" />
          </label>
          <label class="field" for="chat-model">Model
            <select id="chat-model"></select>
          </label>
        </section>
        <section class="settings-section">
          <h3>Voice</h3>
          <label class="field" for="stt-model">Speech to text
            <select id="stt-model"></select>
          </label>
          <p class="note">Built-in speech stays on this computer. OpenRouter speech is paid and needs credit.</p>
          <label class="field" for="tts-model">Spoken replies
            <select id="tts-model"></select>
          </label>
          <label class="field" for="tts-voice">Voice
            <select id="tts-voice"></select>
          </label>
          <label class="field" for="tts-speed">Voice speed
            <span class="speed-row">
              <input id="tts-speed" type="range" min="0.7" max="1.5" step="0.05" value="${speed}" aria-describedby="tts-speed-label" />
              <span id="tts-speed-label" class="speed-label">${speed.toFixed(2)}x</span>
            </span>
          </label>
          <div class="row preview-row">
            <button type="button" id="preview-voice">Preview voice</button>
            <span id="preview-status" class="note" aria-live="polite"></span>
          </div>
          <div class="switch-row">
            <span id="spoken-label">Spoken replies</span>
            <label class="switch">
              <input id="spoken" type="checkbox" aria-labelledby="spoken-label" ${state.settings.spokenReplies ? 'checked' : ''}/>
              <span></span>
            </label>
          </div>
          <div class="switch-row">
            <span id="hands-free-label">Hands-free mode</span>
            <label class="switch">
              <input id="hands-free" type="checkbox" aria-labelledby="hands-free-label" ${state.settings.handsFree ? 'checked' : ''}/>
              <span></span>
            </label>
          </div>
          <p class="note">Listen again automatically after each reply, and let you interrupt by talking.</p>
        </section>
        <section class="settings-section">
          <h3>Limits</h3>
          <label class="field" for="spend">Spending limit per job (US dollars)
            <input id="spend" type="number" min="0.01" step="0.01" value="${state.settings.spendingLimitUsd}" />
          </label>
          <label class="field" for="steps-limit">Step limit
            <input id="steps-limit" type="number" min="1" step="1" value="${state.settings.stepLimit}" />
          </label>
        </section>
        <section class="settings-section">
          <h3>Appearance</h3>
          <label class="field" for="appearance">Appearance
            <select id="appearance">
              <option value="system">Match the system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </section>
        <section class="settings-section">
          <h3>Data and privacy</h3>
          <p>Backup does not include your OpenRouter key. With built-in voice, recordings stay on this computer. The words, as text, and page content still go to OpenRouter and the chosen AI provider.</p>
          <button type="button" id="show-notices">Third-party notices</button>
          <pre id="notices" hidden></pre>
          <div class="row">
            <button type="button" id="save-settings">Save settings</button>
            <button type="button" id="backup">Backup</button>
            <button type="button" id="load-backup">Load backup</button>
            <button type="button" id="close-panel">Close</button>
          </div>
        </section>
      </div>
    `;
    (document.getElementById('appearance') as HTMLSelectElement).value = state.settings.appearance;
    fillVoices();
    void fillModels();
    document.getElementById('save-key')?.addEventListener('click', async () => {
      const key = (document.getElementById('key') as HTMLInputElement).value;
      const remember = (document.getElementById('remember-key') as HTMLInputElement).checked;
      const result = await api.invoke('key:save', { key, remember });
      (document.getElementById('key-status') as HTMLElement).textContent = result.message;
      (document.getElementById('key') as HTMLInputElement).value = '';
      void fillModels();
    });
    document.getElementById('test-key')?.addEventListener('click', async () => {
      const result = await api.invoke('key:test');
      (document.getElementById('key-status') as HTMLElement).textContent = result.message;
    });
    document.getElementById('clear-key')?.addEventListener('click', async () => {
      await api.invoke('key:clear');
      const status = document.getElementById('key-status');
      if (status) status.textContent = 'No key set.';
    });
    document.getElementById('remember-key')?.addEventListener('change', async (event) => {
      const remember = (event.currentTarget as HTMLInputElement).checked;
      await api.invoke('settings:update', { rememberKey: remember });
      const latest = await api.invoke('state:get');
      if (state && latest) {
        state.settings = latest.settings;
        state.keyStorage = latest.keyStorage;
        state.hasKey = latest.hasKey;
        state.encryptionAvailable = latest.encryptionAvailable;
      }
      const status = document.getElementById('key-status');
      if (status) status.textContent = keyStatusText(latest);
    });
    document.getElementById('save-settings')?.addEventListener('click', async () => {
      const handsFree = (document.getElementById('hands-free') as HTMLInputElement).checked;
      lastHandsFreeSetting = handsFree;
      await api.invoke('settings:update', {
        chatModel: (document.getElementById('chat-model') as HTMLSelectElement).value,
        sttModel: (document.getElementById('stt-model') as HTMLSelectElement).value,
        ttsModel: (document.getElementById('tts-model') as HTMLSelectElement).value,
        ttsVoice: (document.getElementById('tts-voice') as HTMLSelectElement).value,
        ttsSpeed: Number((document.getElementById('tts-speed') as HTMLInputElement).value),
        spendingLimitUsd: Number((document.getElementById('spend') as HTMLInputElement).value),
        stepLimit: Number((document.getElementById('steps-limit') as HTMLInputElement).value),
        appearance: (document.getElementById('appearance') as HTMLSelectElement).value,
        spokenReplies: (document.getElementById('spoken') as HTMLInputElement).checked,
        rememberKey: (document.getElementById('remember-key') as HTMLInputElement).checked,
        handsFree,
      });
      applyHandsFreeLocal(handsFree);
    });
    document.getElementById('hands-free')?.addEventListener('change', (event) => {
      void setHandsFree((event.currentTarget as HTMLInputElement).checked);
    });
    document.getElementById('backup')?.addEventListener('click', () => api.invoke('backup:save'));
    document.getElementById('load-backup')?.addEventListener('click', async () => {
      const message = await api.invoke('backup:load');
      const status = document.getElementById('key-status');
      if (status) status.textContent = String(message || '');
    });
    document.getElementById('tts-model')?.addEventListener('change', () => fillVoices());
    document.getElementById('tts-speed')?.addEventListener('input', () => {
      const slider = document.getElementById('tts-speed') as HTMLInputElement;
      const label = document.getElementById('tts-speed-label');
      if (label) label.textContent = `${Number(slider.value).toFixed(2)}x`;
    });
    document.getElementById('preview-voice')?.addEventListener('click', async () => {
      const status = document.getElementById('preview-status');
      const model = (document.getElementById('tts-model') as HTMLSelectElement | null)?.value || 'builtin';
      const voice = (document.getElementById('tts-voice') as HTMLSelectElement | null)?.value || KOKORO_DEFAULT_VOICE;
      const speed = Number((document.getElementById('tts-speed') as HTMLInputElement | null)?.value || 1);
      if (status) status.textContent = 'Playing preview...';
      const result = await api.invoke('voice:preview', { model, voice, speed });
      if (!status) return;
      status.textContent = result?.ok ? '' : result?.message || 'The preview could not be made.';
    });
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
    document.getElementById('model-search')?.addEventListener('input', () => fillModels());
    document.getElementById('show-notices')?.addEventListener('click', async () => {
      const box = document.getElementById('notices');
      if (!box) return;
      box.hidden = false;
      box.textContent = String(await api.invoke('voice:notices'));
    });
  } else if (panelMode === 'history') {
    panel.innerHTML = `<div class="settings-shell"><h2>History</h2><div class="row"><button type="button" id="clear-history">Clear history</button><button type="button" id="close-panel">Close</button></div><ol id="history-list"></ol></div>`;
    fillPlainList('history-list', state.history);
    document.getElementById('clear-history')?.addEventListener('click', () => api.invoke('history:clear'));
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  } else if (panelMode === 'bookmarks') {
    panel.innerHTML = `<div class="settings-shell"><h2>Bookmarks</h2><button type="button" id="close-panel">Close</button><ol id="bookmark-list"></ol></div>`;
    fillPlainList('bookmark-list', state.bookmarks);
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  } else if (panelMode === 'downloads') {
    panel.innerHTML = `<div class="settings-shell"><h2>Downloads</h2><button type="button" id="close-panel">Close</button><ol id="download-list"></ol></div>`;
    const list = document.getElementById('download-list') as HTMLOListElement;
    for (const item of state.downloads) {
      const li = document.createElement('li');
      const pct = item.total ? Math.round((item.received / item.total) * 100) : 0;
      li.textContent = `${item.filename} ${item.state} ${pct}%`;
      list.appendChild(li);
    }
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  } else if (panelMode === 'jobs') {
    panel.innerHTML = `<div class="settings-shell"><h2>Job history</h2><button type="button" id="close-panel">Close</button><ol id="job-list"></ol></div>`;
    const list = document.getElementById('job-list') as HTMLOListElement;
    for (const job of state.jobs) {
      const li = document.createElement('li');
      const cost = job.cost?.known ? `$${Number(job.cost.usd).toFixed(4)}` : 'Cost not available';
      li.textContent = `${job.prompt} (${job.status}, ${cost})`;
      list.appendChild(li);
    }
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  }
}

function fillPlainList(id: string, items: { title: string; url: string }[]): void {
  const list = document.getElementById(id) as HTMLOListElement;
  for (const item of items) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${item.title} ${item.url}`;
    btn.addEventListener('click', () => {
      void api.invoke('history:open', { url: item.url });
      closePanel();
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
}

async function fillModels(): Promise<void> {
  const query = (document.getElementById('model-search') as HTMLInputElement | null)?.value || '';
  try {
    const chat = await api.invoke('models:chat', { query });
    const stt = await api.invoke('models:stt', { query: '' });
    const tts = await api.invoke('models:tts', { query: '' });
    const latest = await api.invoke('state:get');
    fillSelect('chat-model', chat, latest.settings.chatModel || state.settings.chatModel);
    fillSelect('stt-model', [{ id: 'builtin', name: 'Built-in, on this computer' }, ...stt.map((item: any) => ({ ...item, name: `${item.name} (OpenRouter, paid)` }))], latest.settings.sttModel || state.settings.sttModel);
    fillSelect('tts-model', [{ id: 'builtin', name: 'Built-in British voice, on this computer' }, ...tts.map((item: any) => ({ ...item, name: `${item.name} (OpenRouter, paid)` }))], latest.settings.ttsModel || state.settings.ttsModel);
    ttsChoices = tts;
    fillVoices();
  } catch (error) {
    const status = document.getElementById('key-status');
    if (status) status.textContent = error instanceof Error ? error.message : 'Models could not be loaded.';
  }
}

function fillVoices(): void {
  const modelId = (document.getElementById('tts-model') as HTMLSelectElement | null)?.value || '';
  const select = document.getElementById('tts-voice') as HTMLSelectElement | null;
  if (!select) return;
  const previous = select.value;
  const builtIn = !modelId || modelId === 'builtin';
  if (builtIn) {
    select.innerHTML = '';
    const addGroup = (label: string, voices: KokoroVoice[]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const voice of voices) {
        const option = document.createElement('option');
        option.value = voice.id;
        option.textContent = voice.name;
        group.appendChild(option);
      }
      select.appendChild(group);
    };
    addGroup('British English', KOKORO_BRITISH_VOICES);
    addGroup('American English', KOKORO_AMERICAN_VOICES);
    const preferred = KOKORO_VOICES.some((voice) => voice.id === previous)
      ? previous
      : KOKORO_VOICES.some((voice) => voice.id === state.settings.ttsVoice)
        ? state.settings.ttsVoice
        : KOKORO_DEFAULT_VOICE;
    select.value = preferred;
    return;
  }
  const chosen = ttsChoices.find((item: any) => item.id === modelId) || ttsChoices[0];
  const voices: string[] = chosen?.voices || [];
  const preferred = voices.includes(previous)
    ? previous
    : voices.includes(state.settings.ttsVoice)
      ? state.settings.ttsVoice
      : voices[0] || '';
  fillSelect(
    'tts-voice',
    voices.map((voice: string) => ({ id: voice, name: voice })),
    preferred,
  );
}

function fillSelect(id: string, items: { id: string; name: string; free?: boolean }[], value: string): void {
  const select = document.getElementById(id) as HTMLSelectElement | null;
  if (!select) return;
  select.innerHTML = '';
  for (const item of items) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.free ? `${item.name} (Free)` : item.name;
    select.appendChild(option);
  }
  if (value) select.value = value;
}

function closePanel(): void {
  panelMode = null;
  settingsBuilt = false;
  $('panel').hidden = true;
  ($('app-menu') as HTMLElement).hidden = true;
  void api.invoke('ui:panel', { open: false });
}

function openPanel(mode: 'settings' | 'history' | 'bookmarks' | 'downloads' | 'jobs'): void {
  panelMode = mode;
  settingsBuilt = false;
  ($('app-menu') as HTMLElement).hidden = true;
  renderPanel();
}

function renderFind(): void {
  const count = $('find-count');
  if (!count) return;
  const matches = Number(state?.findMatches || 0);
  const active = Number(state?.findActive || 0);
  count.textContent = matches > 0 ? `${active || 1} of ${matches}` : '0 of 0';
}

function runFind(forward: boolean): void {
  void api.invoke('find:query', { query: ($('find-input') as HTMLInputElement).value, forward });
}

function setFindOpen(open: boolean): void {
  ($('find-bar') as HTMLElement).hidden = !open;
  void api.invoke('ui:find', { open });
  if (open) ($('find-input') as HTMLInputElement).focus();
  else void api.invoke('find:query', { query: '' });
}

function setLevel(level: number): void {
  for (const id of ['orb', 'hero-orb']) {
    ($(id) as HTMLElement).style.setProperty('--level', String(level));
  }
}

function discardRecording(): void {
  talkToken += 1;
  if (recorder && recorder.state !== 'inactive') {
    try {
      recorder.stop();
    } catch {
      // The recorder may already have stopped.
    }
  }
  recorder = null;
  chunks = [];
  media?.getTracks().forEach((track) => track.stop());
  media = null;
  cancelAnimationFrame(levelTimer);
  setLevel(0);
  if (audioContext) {
    void audioContext.close();
    audioContext = null;
  }
  analyser = null;
  void api.invoke('mic:set', { active: false });
}

async function startTalk(): Promise<void> {
  const token = talkToken;
  clearAssistantError();
  stopHandsFreeSession();
  stopAudioPlayback();
  void api.stopSpeaking();
  try {
    media = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const err = $('assistant-error');
    err.hidden = false;
    const name = (error as { name?: string }).name;
    err.textContent = name === 'NotFoundError' ? 'No microphone was found.' : 'Microphone access was denied.';
    return;
  }
  if (token !== talkToken) {
    media.getTracks().forEach((track) => track.stop());
    media = null;
    return;
  }
  await api.invoke('mic:set', { active: true });
  void api.invoke('voice:prepare');
  chunks = [];
  recorder = new MediaRecorder(media);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.start();
  if (audioContext) void audioContext.close();
  audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(media);
  analyser = audioContext.createAnalyser();
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  const tick = () => {
    if (!analyser) return;
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const value of data) {
      const v = (value - 128) / 128;
      sum += v * v;
    }
    const level = Math.min(1, Math.sqrt(sum / data.length) * 4);
    setLevel(level);
    levelTimer = window.requestAnimationFrame(tick);
  };
  tick();
}

async function stopTalk(): Promise<void> {
  if (!recorder) return;
  const token = talkToken;
  const active = recorder;
  const done = new Promise<Blob>((resolve) => {
    active.onstop = () => resolve(new Blob(chunks, { type: active.mimeType || 'audio/webm' }));
  });
  active.stop();
  media?.getTracks().forEach((track) => track.stop());
  media = null;
  cancelAnimationFrame(levelTimer);
  setLevel(0);
  if (audioContext) {
    void audioContext.close();
    audioContext = null;
  }
  analyser = null;
  await api.invoke('mic:set', { active: false });
  const blob = await done;
  recorder = null;
  if (token !== talkToken) return;
  const wav = await blobToWav(blob);
  if (token !== talkToken) return;
  if (!wav) {
    const err = $('assistant-error');
    err.hidden = false;
    err.textContent = 'The recording could not be read.';
    return;
  }
  const bytes = new Uint8Array(wav);
  let binary = '';
  for (const value of bytes) binary += String.fromCharCode(value);
  const result = await api.invoke('voice:transcribe', { data: btoa(binary), format: 'wav' });
  if (token !== talkToken) return;
  if (!result.ok) {
    const err = $('assistant-error');
    err.hidden = false;
    err.textContent = result.message;
    return;
  }
  clearAssistantError();
  ($('prompt') as HTMLTextAreaElement).value = result.text;
  ($('hero-prompt') as HTMLInputElement).value = result.text;
  await sendPrompt(result.text);
}

async function blobToWav(blob: Blob): Promise<ArrayBuffer | null> {
  try {
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    await context.close();
    const frames = Math.max(1, Math.round(decoded.duration * 16000));
    const offline = new OfflineAudioContext(1, frames, 16000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const write = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
    };
    write(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
    }
    return buffer;
  } catch {
    return null;
  }
}

async function sendPrompt(text: string): Promise<void> {
  const prompt = text.trim();
  if (!prompt) return;
  clearAssistantError();
  replyAudioPending = false;
  const result = await api.invoke('job:start', { prompt });
  if (!result.ok) {
    awaitingReply = false;
    const err = $('assistant-error');
    err.hidden = false;
    err.textContent = result.message;
    return;
  }
  awaitingReply = true;
}

function bindTalk(button: HTMLElement): void {
  const press = () => {
    button.setAttribute('aria-pressed', 'true');
    void startTalk();
  };
  const release = () => {
    button.setAttribute('aria-pressed', 'false');
    if (recorder) void stopTalk();
  };
  button.addEventListener('mousedown', press);
  button.addEventListener('mouseup', release);
  button.addEventListener('mouseleave', () => {
    if (recorder) release();
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!recorder) press();
    }
  });
  button.addEventListener('keyup', (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      release();
    }
  });
}

function stopAll(): void {
  handsFreePaused = true;
  awaitingReply = false;
  replyAudioPending = false;
  stopAudioPlayback();
  stopHandsFreeSession();
  discardRecording();
  void api.invoke('job:stop');
}

function bind(): void {
  $('btn-min').addEventListener('click', () => api.invoke('window:min'));
  $('btn-max').addEventListener('click', () => api.invoke('window:max'));
  $('btn-close').addEventListener('click', () => api.invoke('window:close'));
  $('btn-back').addEventListener('click', () => api.invoke('nav:back'));
  $('btn-forward').addEventListener('click', () => api.invoke('nav:forward'));
  $('btn-reload').addEventListener('click', () => api.invoke('nav:reload'));
  $('btn-stopnav').addEventListener('click', () => api.invoke('nav:stop'));
  $('btn-bookmark').addEventListener('click', () => api.invoke('bookmark:toggle'));
  $('btn-find').addEventListener('click', () => setFindOpen(true));
  $('find-close').addEventListener('click', () => setFindOpen(false));
  $('find-bar').addEventListener('submit', (event) => {
    event.preventDefault();
    runFind(true);
  });
  $('find-prev').addEventListener('click', () => runFind(false));
  ($('find-input') as HTMLInputElement).addEventListener('input', () => {
    void api.invoke('find:query', { query: ($('find-input') as HTMLInputElement).value, forward: true });
  });
  $('btn-zoom-in').addEventListener('click', () => api.invoke('zoom:set', { zoom: (state?.zoom || 1) + 0.1 }));
  $('btn-zoom-out').addEventListener('click', () => api.invoke('zoom:set', { zoom: (state?.zoom || 1) - 0.1 }));
  $('zoom-label').addEventListener('click', () => api.invoke('zoom:set', { zoom: 1 }));
  $('btn-menu').addEventListener('click', () => {
    const menu = $('app-menu') as HTMLElement;
    menu.hidden = !menu.hidden;
    void api.invoke('ui:panel', { open: !menu.hidden });
  });
  document.querySelectorAll('#app-menu [data-panel]').forEach((button) => {
    button.addEventListener('click', () => {
      openPanel(((button as HTMLElement).dataset.panel || 'settings') as 'settings');
    });
  });
  $('address-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void api.invoke('nav:go', { value: ($('address') as HTMLInputElement).value });
  });
  $('prompt-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void sendPrompt(($('prompt') as HTMLTextAreaElement).value);
  });
  $('hero-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = ($('hero-prompt') as HTMLInputElement).value;
    ($('prompt') as HTMLTextAreaElement).value = text;
    void sendPrompt(text);
  });
  $('btn-stop').addEventListener('click', stopAll);
  $('btn-hands-free').addEventListener('click', () => {
    void setHandsFree(!state?.settings?.handsFree);
  });
  $('btn-handsfree-off').addEventListener('click', () => {
    void setHandsFree(false);
  });
  $('btn-accept').addEventListener('click', async () => {
    await api.invoke('first-use:accept');
    if (state?.settings?.handsFree) {
      handsFreePaused = false;
      void startHandsFreeSession();
    }
  });
  bindTalk($('btn-talk'));
  bindTalk($('hero-talk'));
  document.querySelectorAll('[data-job]').forEach((button) => {
    button.addEventListener('click', () => {
      const kind = (button as HTMLElement).dataset.job || 'research';
      const prompts: Record<string, string> = {
        suppliers: 'Compare suppliers for [item]. Read prices and delivery details, then save a CSV.',
        form: 'Fill in the form on this page with [details]. Do not submit until I approve. Never type passwords, codes or card numbers.',
        research: 'Collect research from [page addresses] into a CSV spreadsheet.',
      };
      const prompt = prompts[kind] || prompts.research;
      const hero = $('hero-prompt') as HTMLInputElement;
      ($('prompt') as HTMLTextAreaElement).value = prompt;
      hero.value = prompt;
      hero.focus();
      const start = prompt.indexOf('[');
      const end = prompt.indexOf(']');
      if (start >= 0 && end > start) hero.setSelectionRange(start, end + 1);
    });
  });

  window.addEventListener('keydown', (event) => {
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      ($('address') as HTMLInputElement).focus();
    }
    if (ctrl && event.key.toLowerCase() === 't') {
      event.preventDefault();
      void api.invoke('tab:new', {});
    }
    if (ctrl && event.key.toLowerCase() === 'w') {
      event.preventDefault();
      void api.invoke('tab:close', {});
    }
    if (ctrl && event.key.toLowerCase() === 'r') {
      event.preventDefault();
      void api.invoke('nav:reload');
    }
    if (ctrl && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      setFindOpen(true);
    }
    if (ctrl && (event.key === '=' || event.key === '+')) {
      event.preventDefault();
      void api.invoke('zoom:set', { zoom: (state?.zoom || 1) + 0.1 });
    }
    if (ctrl && event.key === '-') {
      event.preventDefault();
      void api.invoke('zoom:set', { zoom: (state?.zoom || 1) - 0.1 });
    }
    if (ctrl && event.key === '0') {
      event.preventDefault();
      void api.invoke('zoom:set', { zoom: 1 });
    }
    if (event.key === 'Escape' && state && (['thinking', 'working', 'waiting', 'listening'].includes(state.assistantState) || state.voiceBusy || state.micActive || recorder)) {
      stopAll();
    }
    if (ctrl && event.shiftKey && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      if (recorder) void stopTalk();
      else void startTalk();
    }
    if (ctrl && event.key.toLowerCase() === 'h') {
      event.preventDefault();
      openPanel('history');
    }
    if (ctrl && event.key.toLowerCase() === 'j') {
      event.preventDefault();
      openPanel('downloads');
    }
    if (ctrl && event.shiftKey && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      openPanel('bookmarks');
    }
  });
  api.onShortcut((payload) => {
    if (payload.key === 'l') ($('address') as HTMLInputElement).focus();
    if (payload.key === 't') void api.invoke('tab:new', {});
    if (payload.key === 'w') void api.invoke('tab:close', {});
    if (payload.key === 'r') void api.invoke('nav:reload');
    if (payload.key === 'f') setFindOpen(true);
    if (payload.key === 'h') openPanel('history');
    if (payload.key === 'j') openPanel('downloads');
    if (payload.key === 'm' && payload.shift) {
      if (recorder) void stopTalk();
      else void startTalk();
    }
    if (payload.key === 'o' && payload.shift) openPanel('bookmarks');
    if (payload.key === '=' || payload.key === '+') void api.invoke('zoom:set', { zoom: (state?.zoom || 1) + 0.1 });
    if (payload.key === '-') void api.invoke('zoom:set', { zoom: (state?.zoom || 1) - 0.1 });
    if (payload.key === '0') void api.invoke('zoom:set', { zoom: 1 });
  });
}

function stopAudioPlayback(): void {
  if (playing) {
    playing.onended = null;
    playing.onerror = null;
    playing.pause();
    playing = null;
  }
  audioQueue = [];
  audioBusy = false;
  audioSession = null;
  replyAudioPending = false;
}

function playNextAudio(): void {
  const next = audioQueue.shift();
  if (!next) {
    audioBusy = false;
    playing = null;
    if (replyAudioPending) {
      replyAudioPending = false;
      maybeResumeHandsFree();
    }
    return;
  }
  audioBusy = true;
  const audio = new Audio(`data:${next.mime};base64,${next.data}`);
  playing = audio;
  const advance = () => {
    if (playing !== audio) return;
    playing = null;
    playNextAudio();
  };
  audio.onended = advance;
  audio.onerror = advance;
  void audio.play().catch(advance);
}

function enqueueAudio(payload: { mime: string; data: string; sessionId?: string }): void {
  const session = payload.sessionId || '';
  if (session !== audioSession) {
    if (playing) {
      playing.pause();
      playing = null;
    }
    audioQueue = [];
    audioBusy = false;
    audioSession = session;
  }
  audioQueue.push({ mime: payload.mime, data: payload.data });
  if (!audioBusy) playNextAudio();
}

api.onState(render);
api.onAudio(enqueueAudio);
api.onAudioStop((payload) => {
  const reason = payload?.reason || 'stop';
  stopAudioPlayback();
  if (reason === 'stop') {
    handsFreePaused = true;
    awaitingReply = false;
    replyAudioPending = false;
    stopHandsFreeSession();
    if (recorder || media) discardRecording();
  }
});
api.onReplyFinished(() => {
  awaitingReply = false;
  if (!state?.settings?.handsFree) return;
  if (audioIsActive()) {
    replyAudioPending = true;
    return;
  }
  maybeResumeHandsFree();
});
bind();
void api.invoke('state:get').then(render);

window.addEventListener('cordoval-open-settings', () => {
  openPanel('settings');
});
