export type Appearance = 'light' | 'dark' | 'system';

export type AssistantState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'working'
  | 'waiting'
  | 'error';

export interface TabInfo {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  audible?: boolean;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  received: number;
  total: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  path?: string;
}

export interface CostRecord {
  known: boolean;
  usd: number | null;
  note: string;
}

export interface JobStep {
  id: string;
  text: string;
  at: number;
}

export interface JobRecord {
  id: string;
  prompt: string;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'done' | 'stopped' | 'error' | 'limit';
  steps: JobStep[];
  cost: CostRecord;
  error?: string;
}

export interface ModelChoice {
  id: string;
  name: string;
  free?: boolean;
}

export interface VoiceModelChoice extends ModelChoice {
  voices: string[];
  formats?: string[];
}

export interface Settings {
  appearance: Appearance;
  spokenReplies: boolean;
  handsFree: boolean;
  chatModel: string;
  sttModel: string;
  ttsModel: string;
  ttsVoice: string;
  ttsSpeed: number;
  spendingLimitUsd: number;
  stepLimit: number;
  searchEngine: 'duckduckgo' | 'bing';
  assistantOpen: boolean;
  firstUseAccepted: boolean;
  pushToTalkToggle: boolean;
  rememberKey: boolean;
}

export interface PublicState {
  tabs: TabInfo[];
  activeTabId: string | null;
  bookmarks: Bookmark[];
  history: HistoryEntry[];
  downloads: DownloadItem[];
  settings: Settings;
  hasKey: boolean;
  keyStorage: 'encrypted' | 'memory' | 'none';
  encryptionAvailable: boolean;
  assistantState: AssistantState;
  assistantOpen: boolean;
  micActive: boolean;
  speaking: boolean;
  currentJob: JobRecord | null;
  pendingApproval: ApprovalRequest | null;
  jobs: JobRecord[];
  findOpen: boolean;
  findMatches: number;
  findActive: number;
  zoom: number;
  platform: string;
  material: 'acrylic' | 'mica' | 'fallback';
  voiceBusy: boolean;
}

export interface ApprovalRequest {
  id: string;
  site: string;
  action: string;
  data: string;
  reason: string;
}

export interface OverlayPayload {
  kind:
    | 'approval'
    | 'permission'
    | 'certificate'
    | 'signin-block'
    | 'menu'
    | 'find'
    | 'notice'
    | 'confirm'
    | 'prompt';
  title: string;
  body: string;
  detail?: string;
  still?: string;
  theme?: 'light' | 'dark';
  confirmLabel?: string;
  cancelLabel?: string;
  defaultAction?: 'confirm' | 'block';
  extraLabel?: string;
  approval?: ApprovalRequest;
  permission?: { id: string; origin: string; permission: string };
  certificate?: { id: string; url: string; error: string };
  signin?: { url: string };
  menuItems?: { id: string; label: string }[];
  find?: { query: string; matches: number; active: number };
}

export const DEFAULT_SETTINGS: Settings = {
  appearance: 'system',
  spokenReplies: true,
  handsFree: false,
  chatModel: '',
  sttModel: 'builtin',
  ttsModel: 'builtin',
  ttsVoice: 'bf_emma',
  ttsSpeed: 1.0,
  spendingLimitUsd: 1,
  stepLimit: 25,
  searchEngine: 'duckduckgo',
  assistantOpen: true,
  firstUseAccepted: false,
  pushToTalkToggle: false,
  rememberKey: true,
};

export const APP_NAME = 'Cordoval AI Browser';
export const APP_VERSION = '1.0.0-beta.2';
