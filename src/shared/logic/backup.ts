export interface BackupFile {
  format: 'cordoval-ai-browser-backup';
  version: 1;
  exportedAt: string;
  note: string;
  bookmarks: unknown[];
  history: unknown[];
  settings: Record<string, unknown>;
  jobs: unknown[];
}

const NOTE =
  'This backup does not include your OpenRouter key. The key stays on this computer and is never written into a backup.';

export function buildBackup(input: {
  bookmarks: unknown[];
  history: unknown[];
  settings: Record<string, unknown>;
  jobs: unknown[];
}): BackupFile {
  const settings = { ...input.settings };
  delete settings.apiKey;
  delete settings.key;
  delete settings.openRouterKey;
  return {
    format: 'cordoval-ai-browser-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    note: NOTE,
    bookmarks: input.bookmarks,
    history: input.history,
    settings,
    jobs: input.jobs,
  };
}

export function validateBackup(raw: unknown): { ok: true; backup: BackupFile } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'That file is not a Cordoval AI Browser backup.' };
  }
  const data = raw as Record<string, unknown>;
  if (data.format !== 'cordoval-ai-browser-backup' || data.version !== 1) {
    return { ok: false, error: 'That file is not a Cordoval AI Browser backup.' };
  }
  if (!Array.isArray(data.bookmarks) || !Array.isArray(data.history) || !Array.isArray(data.jobs)) {
    return { ok: false, error: 'The backup is missing bookmarks, history or jobs.' };
  }
  if (!data.settings || typeof data.settings !== 'object') {
    return { ok: false, error: 'The backup is missing settings.' };
  }
  const settings = data.settings as Record<string, unknown>;
  if ('apiKey' in settings || 'key' in settings || 'openRouterKey' in settings) {
    return { ok: false, error: 'The backup contains a key field, so it was refused.' };
  }
  for (const key of ['chatModel', 'sttModel', 'ttsModel']) {
    const value = settings[key];
    if (typeof value === 'string' && value.toLowerCase().includes('llama')) {
      return { ok: false, error: 'The backup names a Llama model, so it was refused.' };
    }
  }
  return {
    ok: true,
    backup: {
      format: 'cordoval-ai-browser-backup',
      version: 1,
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
      note: typeof data.note === 'string' ? data.note : NOTE,
      bookmarks: data.bookmarks,
      history: data.history,
      settings,
      jobs: data.jobs,
    },
  };
}

export const BACKUP_NOTE = NOTE;
