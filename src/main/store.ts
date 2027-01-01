import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  DEFAULT_SETTINGS,
  type Bookmark,
  type HistoryEntry,
  type JobRecord,
  type Settings,
} from '../shared/types';
import { dedupeHistory, isBareUrlTitle, prependHistory } from '../shared/logic/history';
import { dataFile, userDataDir } from './paths';

interface DiskState {
  settings: Settings;
  bookmarks: Bookmark[];
  history: HistoryEntry[];
  jobs: JobRecord[];
}

const state: DiskState = {
  settings: { ...DEFAULT_SETTINGS },
  bookmarks: [],
  history: [],
  jobs: [],
};

function readJson<T>(name: string, fallback: T): T {
  const path = dataFile(name);
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown): void {
  const path = dataFile(name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}

export function loadStore(): void {
  mkdirSync(userDataDir(), { recursive: true });
  state.settings = { ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>('settings.json', {}) };
  for (const key of ['chatModel', 'sttModel', 'ttsModel'] as const) {
    if (state.settings[key].toLowerCase().includes('llama')) state.settings[key] = '';
  }
  if (!state.settings.sttModel || state.settings.sttModel === 'openai/whisper-1') state.settings.sttModel = 'builtin';
  if (!state.settings.ttsModel) state.settings.ttsModel = 'builtin';
  if (!state.settings.ttsVoice) state.settings.ttsVoice = DEFAULT_SETTINGS.ttsVoice;
  state.settings.handsFree = Boolean(state.settings.handsFree);
  state.settings.rememberKey = state.settings.rememberKey !== false;
  if (!Number.isFinite(state.settings.ttsSpeed)) state.settings.ttsSpeed = DEFAULT_SETTINGS.ttsSpeed;
  state.settings.ttsSpeed = Math.min(1.5, Math.max(0.7, state.settings.ttsSpeed));
  state.bookmarks = readJson<Bookmark[]>('bookmarks.json', []);
  state.history = dedupeHistory(readJson<HistoryEntry[]>('history.json', []));
  state.jobs = readJson<JobRecord[]>('jobs.json', []);
}

export function getSettings(): Settings {
  return state.settings;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...patch };
  for (const key of ['chatModel', 'sttModel', 'ttsModel'] as const) {
    const value = next[key];
    if (typeof value === 'string' && value.toLowerCase().includes('llama')) delete next[key];
  }
  if ('handsFree' in next) next.handsFree = Boolean(next.handsFree);
  if ('rememberKey' in next) next.rememberKey = next.rememberKey !== false;
  state.settings = { ...state.settings, ...next };
  writeJson('settings.json', state.settings);
  return state.settings;
}

export function getBookmarks(): Bookmark[] {
  return state.bookmarks;
}

export function setBookmarks(bookmarks: Bookmark[]): void {
  state.bookmarks = bookmarks;
  writeJson('bookmarks.json', bookmarks);
}

export function getHistory(): HistoryEntry[] {
  return state.history;
}

export function addHistory(entry: HistoryEntry): void {
  if (!entry.url || entry.url.startsWith('cordoval://')) return;
  state.history = prependHistory(state.history, entry, 2000);
  writeJson('history.json', state.history);
}

export function updateHistoryTitle(url: string, title: string): void {
  if (!url || !title || title === url || isBareUrlTitle(title, url)) return;
  let changed = false;
  state.history = state.history.map((item) => {
    if (item.url !== url || item.title === title) return item;
    changed = true;
    return { ...item, title };
  });
  if (changed) writeJson('history.json', state.history);
}

export function clearHistory(): void {
  state.history = [];
  writeJson('history.json', state.history);
}

export function setHistory(history: HistoryEntry[]): void {
  state.history = dedupeHistory(history);
  writeJson('history.json', state.history);
}

export function getJobs(): JobRecord[] {
  return state.jobs;
}

export function saveJob(job: JobRecord): void {
  state.jobs = [job, ...state.jobs.filter((item) => item.id !== job.id)].slice(0, 200);
  writeJson('jobs.json', state.jobs);
}

export function setJobs(jobs: JobRecord[]): void {
  state.jobs = jobs;
  writeJson('jobs.json', jobs);
}
