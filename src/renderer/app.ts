interface CordovalApi {
  invoke: (channel: string, payload?: unknown) => Promise<any>;
  onState: (handler: (state: any) => void) => void;
  onAudio: (handler: (payload: { mime: string; data: string }) => void) => void;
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

function applyTheme(appearance: string): void {
  const dark =
    appearance === 'dark' ||
    (appearance === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function render(next: any): void {
  state = next;
  applyTheme(next.settings.appearance);
  renderTabs();
  const active = next.tabs.find((tab: any) => tab.id === next.activeTabId);
  const shownUrl = !active?.url || active.url === 'cordoval://newtab/' || String(active.url).includes('newtab.html') ? '' : active.url;
  ($('address') as HTMLInputElement).value = shownUrl;
  ($('btn-back') as HTMLButtonElement).disabled = !active?.canGoBack;
  ($('btn-forward') as HTMLButtonElement).disabled = !active?.canGoForward;
  ($('btn-reload') as HTMLButtonElement).hidden = Boolean(active?.loading);
  ($('btn-stopnav') as HTMLButtonElement).hidden = !active?.loading;
  const newtab = $('newtab');
  const isNewTab = !active?.url || active.url === 'cordoval://newtab/' || String(active.url).includes('newtab.html');
  newtab.hidden = !isNewTab;
  $('assistant').hidden = !next.assistantOpen;
  renderAssistant();
  ($('first-use') as HTMLElement).hidden = Boolean(next.settings.firstUseAccepted);
  if (panelMode) renderPanel();
}

function renderTabs(): void {
  const strip = $('tabstrip');
  strip.innerHTML = '';
  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === state.activeTabId ? ' active' : '');
    el.setAttribute('role', 'tab');
    el.tabIndex = 0;
    el.innerHTML = `<span></span><button type="button" aria-label="Close tab">×</button>`;
    (el.querySelector('span') as HTMLElement).textContent = tab.title || 'New tab';
    el.addEventListener('click', () => api.invoke('tab:switch', { id: tab.id }));
    el.querySelector('button')?.addEventListener('click', (event) => {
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
  add.addEventListener('click', () => api.invoke('tab:new', {}));
  strip.appendChild(add);
}

function renderAssistant(): void {
  const orb = $('orb');
  const labels: Record<string, string> = {
    idle: 'Idle',
    listening: 'Listening',
    thinking: 'Thinking',
    working: 'Working',
    waiting: 'Waiting for approval',
    error: 'Something went wrong',
  };
  orb.className = `orb ${state.assistantState}`;
  orb.setAttribute('aria-label', labels[state.assistantState] || 'Idle');
  $('orb-label').textContent = labels[state.assistantState] || 'Idle';
  ($('mic-flag') as HTMLElement).hidden = !state.micActive;
  const working = ['thinking', 'working', 'waiting'].includes(state.assistantState);
  ($('btn-stop') as HTMLElement).hidden = !working;
  const steps = $('steps');
  steps.innerHTML = '';
  for (const step of state.currentJob?.steps || []) {
    const li = document.createElement('li');
    li.textContent = step.text;
    steps.appendChild(li);
  }
  const cost = state.currentJob?.cost;
  const card = $('approval-card');
  if (state.pendingApproval) {
    card.hidden = false;
    $('approval-reason').textContent = state.pendingApproval.reason;
    $('approval-detail').textContent = `Site: ${state.pendingApproval.site}\nAction: ${state.pendingApproval.action}\nData:\n${state.pendingApproval.data}`;
  } else {
    card.hidden = true;
  }
  $('cost').textContent = cost
    ? cost.known
      ? `Cost: $${Number(cost.usd).toFixed(4)}`
      : `Cost: ${cost.note || 'not available'}`
    : 'Cost: $0.00';
}

function renderPanel(): void {
  const panel = $('panel');
  panel.hidden = false;
  void api.invoke('ui:panel', { open: true });
  if (panelMode === 'settings') {
    panel.innerHTML = `
      <h2>Settings</h2>
      <label for="key">OpenRouter key</label>
      <input id="key" type="password" autocomplete="off" placeholder="${state.hasKey ? 'A key is saved' : 'Paste your key'}" />
      <div class="row">
        <button type="button" id="save-key">Save key</button>
        <button type="button" id="test-key">Test key</button>
        <button type="button" id="clear-key">Remove key</button>
      </div>
      <p id="key-status">${state.keyStorage === 'memory' ? 'Secure encryption is not available, so the key is kept in memory for this session only.' : ''}</p>
      <label for="chat-model">Model</label>
      <input id="model-search" placeholder="Search models" />
      <select id="chat-model"></select>
      <label for="stt-model">Speech to text model</label>
      <select id="stt-model"></select>
      <label for="tts-model">Spoken reply model</label>
      <select id="tts-model"></select>
      <label for="tts-voice">Voice</label>
      <select id="tts-voice"></select>
      <label for="spend">Spending limit per job (US dollars)</label>
      <input id="spend" type="number" min="0.01" step="0.01" value="${state.settings.spendingLimitUsd}" />
      <label for="steps-limit">Step limit</label>
      <input id="steps-limit" type="number" min="1" step="1" value="${state.settings.stepLimit}" />
      <label for="appearance">Appearance</label>
      <select id="appearance">
        <option value="system">Match the system</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <label><input id="spoken" type="checkbox" ${state.settings.spokenReplies ? 'checked' : ''}/> Spoken replies</label>
      <div class="row">
        <button type="button" id="save-settings">Save settings</button>
        <button type="button" id="backup">Backup</button>
        <button type="button" id="load-backup">Load backup</button>
        <button type="button" id="close-panel">Close</button>
      </div>
      <p>Backup does not include your OpenRouter key.</p>
    `;
    (document.getElementById('appearance') as HTMLSelectElement).value = state.settings.appearance;
    void fillModels();
    document.getElementById('save-key')?.addEventListener('click', async () => {
      const key = (document.getElementById('key') as HTMLInputElement).value;
      const result = await api.invoke('key:save', { key });
      (document.getElementById('key-status') as HTMLElement).textContent = result.message;
      (document.getElementById('key') as HTMLInputElement).value = '';
    });
    document.getElementById('test-key')?.addEventListener('click', async () => {
      const result = await api.invoke('key:test');
      (document.getElementById('key-status') as HTMLElement).textContent = result.message;
    });
    document.getElementById('clear-key')?.addEventListener('click', () => api.invoke('key:clear'));
    document.getElementById('save-settings')?.addEventListener('click', async () => {
      await api.invoke('settings:update', {
        chatModel: (document.getElementById('chat-model') as HTMLSelectElement).value,
        sttModel: (document.getElementById('stt-model') as HTMLSelectElement).value,
        ttsModel: (document.getElementById('tts-model') as HTMLSelectElement).value,
        ttsVoice: (document.getElementById('tts-voice') as HTMLSelectElement).value,
        spendingLimitUsd: Number((document.getElementById('spend') as HTMLInputElement).value),
        stepLimit: Number((document.getElementById('steps-limit') as HTMLInputElement).value),
        appearance: (document.getElementById('appearance') as HTMLSelectElement).value,
        spokenReplies: (document.getElementById('spoken') as HTMLInputElement).checked,
      });
    });
    document.getElementById('backup')?.addEventListener('click', () => api.invoke('backup:save'));
    document.getElementById('load-backup')?.addEventListener('click', () => api.invoke('backup:load'));
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
    document.getElementById('model-search')?.addEventListener('input', () => fillModels());
  } else if (panelMode === 'history') {
    panel.innerHTML = `<h2>History</h2><div class="row"><button type="button" id="clear-history">Clear history</button><button type="button" id="close-panel">Close</button></div><ol id="history-list"></ol>`;
    const list = document.getElementById('history-list') as HTMLOListElement;
    for (const item of state.history) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${item.title} ${item.url}`;
      btn.addEventListener('click', () => api.invoke('history:open', { url: item.url }));
      li.appendChild(btn);
      list.appendChild(li);
    }
    document.getElementById('clear-history')?.addEventListener('click', () => api.invoke('history:clear'));
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  } else if (panelMode === 'bookmarks') {
    panel.innerHTML = `<h2>Bookmarks</h2><button type="button" id="close-panel">Close</button><ol id="bookmark-list"></ol>`;
    const list = document.getElementById('bookmark-list') as HTMLOListElement;
    for (const item of state.bookmarks) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${item.title} ${item.url}`;
      btn.addEventListener('click', () => api.invoke('history:open', { url: item.url }));
      li.appendChild(btn);
      list.appendChild(li);
    }
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  } else if (panelMode === 'downloads') {
    panel.innerHTML = `<h2>Downloads</h2><button type="button" id="close-panel">Close</button><ol id="download-list"></ol>`;
    const list = document.getElementById('download-list') as HTMLOListElement;
    for (const item of state.downloads) {
      const li = document.createElement('li');
      const pct = item.total ? Math.round((item.received / item.total) * 100) : 0;
      li.textContent = `${item.filename} ${item.state} ${pct}%`;
      list.appendChild(li);
    }
    document.getElementById('close-panel')?.addEventListener('click', closePanel);
  } else if (panelMode === 'jobs') {
    panel.innerHTML = `<h2>Job history</h2><button type="button" id="close-panel">Close</button><ol id="job-list"></ol>`;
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

async function fillModels(): Promise<void> {
  const query = (document.getElementById('model-search') as HTMLInputElement | null)?.value || '';
  try {
    const chat = await api.invoke('models:chat', { query });
    const stt = await api.invoke('models:stt', { query: '' });
    const tts = await api.invoke('models:tts', { query: '' });
    fillSelect('chat-model', chat, state.settings.chatModel);
    fillSelect('stt-model', stt, state.settings.sttModel);
    fillSelect('tts-model', tts, state.settings.ttsModel);
    const chosen = tts.find((item: any) => item.id === (document.getElementById('tts-model') as HTMLSelectElement).value) || tts[0];
    fillSelect(
      'tts-voice',
      (chosen?.voices || []).map((voice: string) => ({ id: voice, name: voice })),
      state.settings.ttsVoice,
    );
  } catch (error) {
    const status = document.getElementById('key-status');
    if (status) status.textContent = error instanceof Error ? error.message : 'Models could not be loaded.';
  }
}

function fillSelect(id: string, items: { id: string; name: string }[], value: string): void {
  const select = document.getElementById(id) as HTMLSelectElement | null;
  if (!select) return;
  select.innerHTML = '';
  for (const item of items) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.name;
    select.appendChild(option);
  }
  if (value) select.value = value;
}

function closePanel(): void {
  panelMode = null;
  $('panel').hidden = true;
  void api.invoke('ui:panel', { open: false });
}

async function startTalk(): Promise<void> {
  try {
    media = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const err = $('assistant-error');
    err.hidden = false;
    const name = (error as { name?: string }).name;
    err.textContent = name === 'NotFoundError' ? 'No microphone was found.' : 'Microphone access was denied.';
    return;
  }
  await api.invoke('mic:set', { active: true });
  chunks = [];
  recorder = new MediaRecorder(media);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.start();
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
    ($('orb') as HTMLElement).style.transform = `scale(${1 + level * 0.18})`;
    levelTimer = window.requestAnimationFrame(tick);
  };
  tick();
}

async function stopTalk(): Promise<void> {
  if (!recorder) return;
  const done = new Promise<Blob>((resolve) => {
    recorder!.onstop = () => resolve(new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }));
  });
  recorder.stop();
  media?.getTracks().forEach((track) => track.stop());
  media = null;
  cancelAnimationFrame(levelTimer);
  ($('orb') as HTMLElement).style.transform = '';
  await api.invoke('mic:set', { active: false });
  const blob = await done;
  recorder = null;
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const value of bytes) binary += String.fromCharCode(value);
  const result = await api.invoke('voice:transcribe', { data: btoa(binary), format: 'webm' });
  if (!result.ok) {
    const err = $('assistant-error');
    err.hidden = false;
    err.textContent = result.message;
    return;
  }
  ($('prompt') as HTMLTextAreaElement).value = result.text;
  await sendPrompt(result.text);
}

async function sendPrompt(text: string): Promise<void> {
  const prompt = text.trim();
  if (!prompt) return;
  const result = await api.invoke('job:start', { prompt });
  if (!result.ok) {
    const err = $('assistant-error');
    err.hidden = false;
    err.textContent = result.message;
  }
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
  $('btn-find').addEventListener('click', () => {
    const query = window.prompt('Find in page');
    if (query) void api.invoke('find:query', { query });
  });
  $('btn-menu').addEventListener('click', () => {
    panelMode = panelMode ? null : 'settings';
    if (panelMode) renderPanel();
    else closePanel();
  });
  $('address-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void api.invoke('nav:go', { value: ($('address') as HTMLInputElement).value });
  });
  $('prompt-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void sendPrompt(($('prompt') as HTMLTextAreaElement).value);
  });
  $('btn-stop').addEventListener('click', () => api.invoke('job:stop'));
  $('approval-yes').addEventListener('click', () => {
    if (!state?.pendingApproval) return;
    void api.invoke('overlay:reply', { kind: 'approval', id: state.pendingApproval.id, value: 'allow' });
  });
  $('approval-no').addEventListener('click', () => {
    if (!state?.pendingApproval) return;
    void api.invoke('overlay:reply', { kind: 'approval', id: state.pendingApproval.id, value: 'deny' });
  });
  $('btn-accept').addEventListener('click', () => api.invoke('first-use:accept'));
  const talk = $('btn-talk');
  talk.addEventListener('mousedown', () => void startTalk());
  talk.addEventListener('mouseup', () => void stopTalk());
  talk.addEventListener('mouseleave', () => {
    if (recorder) void stopTalk();
  });
  document.querySelectorAll('[data-job]').forEach((button) => {
    button.addEventListener('click', () => {
      const kind = (button as HTMLElement).dataset.job || 'research';
      const prompts: Record<string, string> = {
        suppliers: 'Compare suppliers for the item I name. Read prices and delivery details, then save a CSV.',
        form: 'Fill in the form on this page. Do not submit until I approve. Never type passwords, codes or card numbers.',
        research: 'Collect research from the pages I name into a CSV spreadsheet.',
      };
      ($('prompt') as HTMLTextAreaElement).value = prompts[kind] || prompts.research;
      ($('prompt') as HTMLTextAreaElement).focus();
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
      $('btn-find').click();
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
    if (event.key === 'Escape' && state && ['thinking', 'working', 'waiting'].includes(state.assistantState)) {
      void api.invoke('job:stop');
    }
    if (ctrl && event.shiftKey && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      if (recorder) void stopTalk();
      else void startTalk();
    }
    if (ctrl && event.key.toLowerCase() === 'h') {
      event.preventDefault();
      panelMode = 'history';
      renderPanel();
    }
    if (ctrl && event.key.toLowerCase() === 'j') {
      event.preventDefault();
      panelMode = 'downloads';
      renderPanel();
    }
    if (ctrl && event.shiftKey && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      panelMode = 'bookmarks';
      renderPanel();
    }
  });
}

api.onState(render);
api.onAudio((payload) => {
  const audio = new Audio(`data:${payload.mime};base64,${payload.data}`);
  void audio.play();
});
bind();
void api.invoke('state:get').then(render);

window.addEventListener('cordoval-open-settings', () => {
  panelMode = 'settings';
  renderPanel();
});
