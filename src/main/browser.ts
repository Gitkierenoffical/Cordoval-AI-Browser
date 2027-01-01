import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  BrowserWindow,
  Menu,
  WebContentsView,
  app,
  dialog,
  nativeTheme,
  session,
  shell,
  type DownloadItem as ElectronDownload,
  type Session,
  type WebContents,
} from 'electron';
import { pathToFileURL } from 'node:url';
import { assistantMayOpen, isPrivateHost, pageLooksBlocked, normaliseAddress } from '../shared/logic/urls';
import { decideApproval, isExecutableName } from '../shared/logic/approval';
import {
  formatBackgroundDetail,
  NetworkGuard,
  shouldHoldBackgroundRequest,
  stripAppCredentialHeaders,
  type BackgroundRequestBatch,
} from '../shared/logic/network-guard';
import { lookup } from 'node:dns/promises';
import type {
  ApprovalRequest,
  DownloadItem,
  OverlayPayload,
  PublicState,
  TabInfo,
} from '../shared/types';
import { APP_NAME } from '../shared/types';
import { AssistantController } from './assistant';
import { assetsDir, isTestMode, rendererDir } from './paths';
import {
  addHistory,
  clearHistory,
  getBookmarks,
  getHistory,
  getJobs,
  getSettings,
  setBookmarks,
  updateHistoryTitle,
  updateSettings,
} from './store';
import { encryptionAvailable, getKeyForMainProcess, hasStoredKey, keyStorageMode, loadKey } from './keystore';

const TITLE = 46;
const TABS = 50;
const TOOLBAR = 62;
const FIND = 52;
const INSET = 12;
const ASSISTANT = 404;

function overlayPayloadKey(payload: OverlayPayload): string {
  return payload.approval?.id || payload.permission?.id || payload.certificate?.id || '';
}

interface Tab {
  id: string;
  view: WebContentsView;
  title: string;
  url: string;
  favicon?: string;
  loading: boolean;
  zoom: number;
  securityBlocked?: boolean;
  requestedUrl?: string;
}

function isAbortedNavigation(error: unknown): boolean {
  if (!error) return false;
  const candidate = error as { code?: string; errno?: number; message?: string };
  if (candidate.errno === -3 || candidate.code === 'ERR_ABORTED') return true;
  return /ERR_ABORTED|\(-3\)/i.test(String(candidate.message || ''));
}

export class BrowserController {
  window: BrowserWindow | null = null;
  overlay: WebContentsView | null = null;
  tabs: Tab[] = [];
  activeTabId: string | null = null;
  downloads: DownloadItem[] = [];
  userOpenedUrls = new Set<string>();
  assistant: AssistantController;
  micActive = false;
  speaking = false;
  findOpen = false;
  findMatches = 0;
  findActive = 0;
  findQuery = '';
  chromePanelOpen = false;
  zoom = 1;
  approvedNetwork: { url: string; method: string; bind: 'exact' | 'next'; until: number } | null = null;
  assistantActionUntil = 0;
  assistantActionId: string | null = null;
  overlayQueue: OverlayPayload[] = [];
  overlayBusy = false;
  private overlayCurrentKey = '';
  private overlayCurrentPayload: OverlayPayload | null = null;
  private overlayRefresh = new Map<string, OverlayPayload>();
  private networkGuard: NetworkGuard;
  speechStop = 0;
  transcribeAbort: AbortController | null = null;
  voiceBusy = false;
  overlayEpoch = 0;
  material: 'acrylic' | 'mica' | 'fallback' = 'fallback';
  overlayWaiters = new Map<string, (value: string) => void>();
  jobRunning = false;
  private downloadMap = new Map<string, ElectronDownload>();
  private approvedDownloads = new Set<string>();

  constructor() {
    this.assistant = new AssistantController(this);
    this.networkGuard = new NetworkGuard(
      {
        onChange: (batch, created) => this.onNetworkBatchChange(batch, created),
        onSettled: (batch) => this.onNetworkBatchSettled(batch),
      },
      () => randomUUID(),
    );
  }

  async createWindow(): Promise<void> {
    const settings = getSettings();
    nativeTheme.themeSource = settings.appearance;
    const win = new BrowserWindow({
      width: 1440,
      height: 920,
      minWidth: 980,
      minHeight: 680,
      frame: false,
      title: APP_NAME,
      icon: join(assetsDir(), 'icons', 'icon.png'),
      backgroundColor: '#00000000',
      transparent: process.platform !== 'win32',
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '..', 'preload', 'chrome.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
      },
    });
    this.window = win;
    this.applyMaterial();
    this.hardenUi(win.webContents);
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });
    await win.loadFile(join(rendererDir(), 'index.html'));
    if (!win.isDestroyed() && !win.isVisible()) win.show();
    win.on('resize', () => this.layout());
    win.on('closed', () => {
      this.networkGuard.cancelAll();
      for (const tab of this.tabs) tab.view.webContents.close();
      this.overlay?.webContents.close();
      this.window = null;
    });
    this.installSession(session.defaultSession);
    await this.createTab('cordoval://newtab/', true);
    this.layout();
    this.publish();
  }

  applyMaterial(): void {
    if (!this.window) return;
    if (process.platform === 'win32') {
      try {
        this.window.setBackgroundMaterial('acrylic');
        this.material = 'acrylic';
        return;
      } catch {
        this.material = 'fallback';
      }
    }
    this.material = 'fallback';
  }

  hardenUi(contents: WebContents): void {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, url) => {
      const allowed = ['index.html', 'overlay.html', 'newtab.html'].map((name) => pathToFileURL(join(rendererDir(), name)).href);
      const appPage = allowed.includes(url.split('#')[0]);
      if (!appPage && !url.startsWith('cordoval:')) event.preventDefault();
    });
  }

  async resolvesPrivate(raw: string): Promise<boolean> {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
      if (isPrivateHost(url.hostname)) return true;
      const found = await lookup(url.hostname.replace(/\.$/, ''), { all: true });
      return found.some((item) => isPrivateHost(item.address));
    } catch {
      return this.jobRunning;
    }
  }

  userOpenedOrigin(raw: string): boolean {
    try {
      const origin = new URL(raw).origin;
      return [...this.userOpenedUrls].some((item) => {
        try {
          return new URL(item).origin === origin;
        } catch {
          return false;
        }
      });
    } catch {
      return false;
    }
  }

  watchScriptedClick = false;
  agentPageUrl = '';

  noteAssistantAction(watchFetch = false): void {
    this.assistantActionId = randomUUID();
    this.assistantActionUntil = Date.now() + 5000;
    this.agentPageUrl = this.activeUrl();
    this.watchScriptedClick = watchFetch;
  }

  private networkBatchPayload(batch: BackgroundRequestBatch): OverlayPayload {
    const detail = formatBackgroundDetail(batch.requests);
    const rawSite = batch.requests[0]?.url || '';
    let site = rawSite;
    try {
      site = new URL(rawSite).host;
    } catch {
      site = rawSite;
    }
    const count = batch.requests.length;
    return {
      kind: 'approval',
      title: 'Approval needed',
      body:
        count === 1
          ? 'A page is trying to send a background request after an assistant action.'
          : 'A page is trying to send background requests after an assistant action.',
      detail,
      confirmLabel: 'Allow once',
      cancelLabel: 'Block',
      defaultAction: 'block',
      approval: {
        id: batch.id,
        site,
        action: count === 1 ? 'Background request' : 'Background requests',
        data: detail,
        reason: 'A page tried to send data after an assistant action that was not approved for that request.',
      },
    };
  }

  private onNetworkBatchChange(batch: BackgroundRequestBatch, created: boolean): void {
    const payload = this.networkBatchPayload(batch);
    if (created) {
      this.overlayWaiters.set(batch.id, (value) => {
        this.networkGuard.resolve(batch.actionId, value === 'allow');
      });
      this.assistant.setState('waiting');
      void this.showOverlay(payload);
      return;
    }
    this.updateOverlay(payload);
  }

  private onNetworkBatchSettled(batch: BackgroundRequestBatch): void {
    this.overlayWaiters.delete(batch.id);
    this.resumeAfterApproval();
    this.publish();
  }

  private cancelNetworkBatches(hidePrompt = false): void {
    if (!this.networkGuard.hasPending()) return;
    const ids = new Set(this.networkGuard.pendingIds());
    const showing = ids.has(this.overlayCurrentKey);
    this.networkGuard.cancelAll();
    for (const id of ids) this.overlayRefresh.delete(id);
    if (!hidePrompt) return;
    this.overlayQueue = this.overlayQueue.filter((item) => !(item.approval && ids.has(item.approval.id)));
    if (showing) this.hideOverlay();
  }

  noteApprovedNetwork(url: string, method: string, bind: 'exact' | 'next' = 'exact'): void {
    this.approvedNetwork = { url, method: method.toUpperCase(), bind, until: Date.now() + 15000 };
  }

  consumeApprovedNetwork(url: string, method: string): boolean {
    if (!this.approvedNetwork || Date.now() > this.approvedNetwork.until) return false;
    const approved = this.approvedNetwork;
    if (approved.method !== method.toUpperCase()) return false;
    if (approved.bind === 'next') {
      this.approvedNetwork = null;
      return true;
    }
    try {
      const left = new URL(url);
      const right = new URL(approved.url);
      if (left.origin === right.origin && left.pathname === right.pathname && left.search === right.search) {
        this.approvedNetwork = null;
        return true;
      }
    } catch {
      if (url === approved.url) {
        this.approvedNetwork = null;
        return true;
      }
    }
    return false;
  }

  resumeAfterApproval(): void {
    if (!this.jobRunning) {
      if (this.assistant.state === 'waiting') this.assistant.setState('idle');
      return;
    }
    if (this.assistant.state === 'waiting') this.assistant.setState('working');
  }

  stopEverything(reason: 'interrupt' | 'stop' = 'stop'): void {
    this.assistant.stop(reason);
    this.jobRunning = false;
    this.approvedNetwork = null;
    this.assistantActionId = null;
    this.assistantActionUntil = 0;
    this.watchScriptedClick = false;
    this.agentPageUrl = '';
    this.networkGuard.cancelAll();
    for (const [id, waiter] of this.overlayWaiters) {
      waiter('deny');
      this.overlayWaiters.delete(id);
    }
    this.overlayQueue = [];
    this.overlayBusy = false;
    this.overlayEpoch += 1;
    this.overlayRefresh.clear();
    this.overlayCurrentKey = '';
    this.overlayCurrentPayload = null;
    this.currentApproval = null;
    this.hideOverlay();
    this.stopAudio(reason);
    this.transcribeAbort?.abort();
    this.voiceBusy = false;
    this.activeTab()?.view.webContents.stop();
    this.publish();
  }

  recordSavedFile(filename: string, path: string): void {
    this.downloads.unshift({
      id: randomUUID(),
      filename,
      url: path,
      received: 1,
      total: 1,
      state: 'completed',
      path,
    });
    this.publish();
  }

  installSession(ses: Session): void {
    const ua = ses.getUserAgent();
    if (!ua.includes('CordovalAIBrowser')) {
      ses.setUserAgent(`${ua} CordovalAIBrowser/1.0.0`);
    }

    ses.setPermissionRequestHandler((contents, permission, callback, details) => {
      const origin = details.requestingUrl || contents.getURL();
      if (contents === this.window?.webContents || contents === this.overlay?.webContents) {
        callback(permission === 'media' || permission === 'fullscreen');
        return;
      }
      const id = randomUUID();
      this.showOverlay({
        kind: 'permission',
        title: 'Permission request',
        body: `${origin} wants to use ${permission}.`,
        confirmLabel: 'Allow',
        cancelLabel: 'Block',
        permission: { id, origin, permission },
      });
      this.overlayWaiters.set(id, (value) => callback(value === 'allow'));
    });

    ses.on('will-download', (event, item) => {
      const id = randomUUID();
      const filename = item.getFilename();
      const record: DownloadItem = {
        id,
        filename,
        url: item.getURL(),
        received: 0,
        total: item.getTotalBytes(),
        state: 'progressing',
      };
      this.downloads.unshift(record);
      this.downloadMap.set(id, item);
      const needsAsk = isExecutableName(filename) || this.jobRunning;
      const safeName = filename.replace(/[/\\]/g, '_') || 'download';
      const downloadUrl = item.getURL();
      if (this.approvedDownloads.has(downloadUrl)) {
        this.approvedDownloads.delete(downloadUrl);
        item.setSavePath(join(app.getPath('downloads'), safeName));
      } else if (needsAsk) {
        event.preventDefault();
        record.state = 'cancelled';
        const decision = decideApproval({
          kind: 'download',
          url: downloadUrl,
          pageTitle: '',
          downloadName: filename,
          uncertain: !filename,
        });
        if (decision.needsApproval || isExecutableName(filename) || this.jobRunning) {
          const approvalId = randomUUID();
          this.assistant.setState('waiting');
          void this.showOverlay({
            kind: 'approval',
            title: 'Approval needed',
            body: 'This download needs your approval.',
            detail: `${filename}\n${downloadUrl}`,
            confirmLabel: 'Download once',
            cancelLabel: 'Cancel',
            approval: { id: approvalId, site: downloadUrl, action: 'Download a file', data: filename, reason: 'Download' },
          });
          this.overlayWaiters.set(approvalId, (value) => {
            if (value === 'allow') {
              record.state = 'progressing';
              this.approvedDownloads.add(downloadUrl);
              ses.downloadURL(downloadUrl);
            }
            this.resumeAfterApproval();
            this.publish();
          });
        }
      }
      if (isTestMode() && !needsAsk) {
        item.setSavePath(join(app.getPath('downloads'), safeName));
      }
      item.on('updated', () => {
        record.received = item.getReceivedBytes();
        record.total = item.getTotalBytes();
        this.publish();
      });
      item.once('done', (_e, state) => {
        record.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
        record.path = item.getSavePath();
        this.publish();
      });
      this.publish();
    });

    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      const { headers: cleaned, stripped } = stripAppCredentialHeaders(details.requestHeaders, getKeyForMainProcess());
      if (stripped.length > 0) {
        let host = details.url;
        try {
          host = new URL(details.url).host;
        } catch {
          host = details.url;
        }
        console.warn(`Blocked credential header(s) ${stripped.join(', ')} on request to ${host}`);
        callback({ requestHeaders: cleaned });
        return;
      }
      callback({ requestHeaders: details.requestHeaders });
    });

    ses.webRequest.onBeforeRequest((details, callback) => {
      const method = (details.method || 'GET').toUpperCase();
      const finish = (allow: boolean) => callback(allow ? {} : { cancel: true });
      void (async () => {
        if (this.jobRunning && (await this.resolvesPrivate(details.url)) && !this.userOpenedOrigin(details.url)) {
          finish(false);
          return;
        }
        const resourceType = details.resourceType || 'other';
        if (
          !shouldHoldBackgroundRequest(method, resourceType, {
            actionId: this.assistantActionId,
            actionUntil: this.assistantActionUntil,
            now: Date.now(),
          })
        ) {
          finish(true);
          return;
        }
        if (this.consumeApprovedNetwork(details.url, method)) {
          finish(true);
          return;
        }
        const actionId = this.assistantActionId;
        if (!actionId) {
          finish(true);
          return;
        }
        this.networkGuard.request(actionId, { method, resourceType, url: details.url }, (allow) => finish(allow));
      })();
    });
  }

  layout(): void {
    if (!this.window) return;
    const [width, height] = this.window.getContentSize();
    const settings = getSettings();
    const assistantWidth = settings.assistantOpen ? ASSISTANT : 0;
    const x = INSET;
    const y = TITLE + TABS + TOOLBAR + (this.findOpen ? FIND : 0);
    const w = Math.max(200, width - assistantWidth - INSET * 2);
    const h = Math.max(160, height - y - INSET);
    for (const tab of this.tabs) {
      const active = tab.id === this.activeTabId;
      const isNewTab = tab.url.startsWith('cordoval://newtab') || tab.url.includes('newtab.html');
      const firstUse = !getSettings().firstUseAccepted;
      tab.view.setVisible(active && !isNewTab && !this.chromePanelOpen && !this.overlayVisible() && !firstUse);
      if (active) tab.view.setBounds({ x, y, width: w, height: h });
    }
    if (this.overlay && this.overlayVisible()) {
      this.overlay.setBounds({ x, y, width: w, height: h });
    }
  }

  overlayVisible(): boolean {
    return Boolean(this.overlay && this.window?.contentView.children.includes(this.overlay));
  }

  async ensureOverlay(): Promise<WebContentsView> {
    if (this.overlay) return this.overlay;
    const view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '..', 'preload', 'overlay.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    });
    view.setBackgroundColor('#00000000');
    this.hardenUi(view.webContents);
    await view.webContents.loadFile(join(rendererDir(), 'overlay.html'));
    this.overlay = view;
    return view;
  }

  async showOverlay(payload: OverlayPayload): Promise<void> {
    if (!this.window) return;
    if (this.overlayBusy) {
      this.overlayQueue.push(payload);
      return;
    }
    this.overlayBusy = true;
    const epoch = this.overlayEpoch;
    if (!payload.still) {
      const tab = this.activeTab();
      if (tab && !tab.url.startsWith('cordoval://') && !tab.url.includes('newtab.html')) {
        try {
          let image = await tab.view.webContents.capturePage();
          if (image.isEmpty() && this.window) image = await this.window.webContents.capturePage();
          if (!image.isEmpty()) payload = { ...payload, still: image.toDataURL() };
        } catch {
          // The page may already have gone.
        }
      }
    }
    if (epoch !== this.overlayEpoch) {
      this.overlayBusy = false;
      return;
    }
    const view = await this.ensureOverlay();
    if (epoch !== this.overlayEpoch) {
      this.overlayBusy = false;
      return;
    }
    const key = overlayPayloadKey(payload);
    const refreshed = key ? this.overlayRefresh.get(key) : undefined;
    if (refreshed) {
      this.overlayRefresh.delete(key);
      payload = { ...refreshed, still: payload.still };
    }
    if (key) {
      this.overlayCurrentKey = key;
      this.overlayCurrentPayload = payload;
    }
    if (!this.window.contentView.children.includes(view)) {
      this.window.contentView.addChildView(view);
    }
    this.layout();
    const appearance = getSettings().appearance;
    const dark = appearance === 'dark' || (appearance === 'system' && nativeTheme.shouldUseDarkColors);
    view.webContents.send('overlay:show', { ...payload, theme: dark ? 'dark' : 'light' });
  }

  private updateOverlay(payload: OverlayPayload): void {
    const key = overlayPayloadKey(payload);
    if (!key) return;
    this.overlayRefresh.set(key, payload);
    if (!this.overlay || !this.window || !this.overlayVisible()) return;
    if (this.overlayCurrentKey !== key) return;
    const appearance = getSettings().appearance;
    const dark = appearance === 'dark' || (appearance === 'system' && nativeTheme.shouldUseDarkColors);
    const next: OverlayPayload = {
      ...payload,
      still: this.overlayCurrentPayload?.still,
      theme: dark ? 'dark' : 'light',
    };
    this.overlayCurrentPayload = next;
    this.overlayRefresh.delete(key);
    this.overlay.webContents.send('overlay:show', next);
  }

  hideOverlay(): void {
    if (!this.window || !this.overlay) return;
    if (this.window.contentView.children.includes(this.overlay)) {
      this.window.contentView.removeChildView(this.overlay);
    }
    const key = this.overlayCurrentKey;
    if (key) this.overlayRefresh.delete(key);
    this.overlayCurrentKey = '';
    this.overlayCurrentPayload = null;
    this.overlayBusy = false;
    const next = this.overlayQueue.shift();
    this.layout();
    if (next) void this.showOverlay(next);
  }

  currentApproval: ApprovalRequest | null = null;

  showApproval(approval: ApprovalRequest): void {
    this.currentApproval = approval;
    this.publish();
    void this.showOverlay({
      kind: 'approval',
      title: 'Approval needed',
      body: approval.reason,
      detail: [`Site: ${approval.site}`, `Action: ${approval.action}`, approval.data.trim() ? approval.data.trim() : ''].filter(Boolean).join('\n'),
      confirmLabel: 'Yes, do this once',
      cancelLabel: 'No',
      approval,
    });
  }

  activeTab(): Tab | undefined {
    return this.tabs.find((tab) => tab.id === this.activeTabId);
  }

  activeUrl(): string {
    return this.activeTab()?.url || '';
  }

  tabSummaries(): { id: string; title: string; url: string }[] {
    return this.tabs.map((tab) => ({ id: tab.id, title: tab.title, url: tab.url }));
  }

  async createTab(url: string, userOpened: boolean): Promise<string> {
    if (!this.window) throw new Error('No window');
    if (!this.jobRunning && this.assistant.state === 'error') this.assistant.clearError();
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
      },
    });
    const id = randomUUID();
    const tab: Tab = {
      id,
      view,
      title: 'New tab',
      url: url.startsWith('cordoval://newtab') ? 'cordoval://newtab/' : '',
      loading: true,
      zoom: 1,
    };
    this.tabs.push(tab);
    this.window.contentView.addChildView(view);
    this.bindTab(tab);
    this.activeTabId = id;
    await this.loadInTab(tab, url, userOpened);
    this.layout();
    this.publish();
    return id;
  }

  bindTab(tab: Tab): void {
    const contents = tab.view.webContents;
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http:') || url.startsWith('https:')) {
        void this.createTab(url, false);
      }
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (url.startsWith('file:') && !this.userOpenedUrls.has(url)) {
        event.preventDefault();
        tab.securityBlocked = true;
        return;
      }
      if (this.jobRunning) {
        try {
          const parsed = new URL(url);
          if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isPrivateHost(parsed.hostname) && !this.userOpenedOrigin(url)) {
            event.preventDefault();
            tab.securityBlocked = true;
          }
        } catch {
          // An unreadable address is left to the normal loader.
        }
      }
    });
    contents.on('will-redirect', (event, url) => {
      if (!this.jobRunning) return;
      try {
        const parsed = new URL(url);
        if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isPrivateHost(parsed.hostname) && !this.userOpenedOrigin(url)) {
          event.preventDefault();
          tab.securityBlocked = true;
        }
      } catch {
        event.preventDefault();
        tab.securityBlocked = true;
      }
    });
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const ctrl = input.control || input.meta;
      if (input.key === 'Escape' && (this.jobRunning || this.micActive || this.voiceBusy || this.speaking)) {
        event.preventDefault();
        this.stopEverything();
        void import('./voice').then(({ voiceEngine }) => {
          voiceEngine.cancel();
        });
        return;
      }
      if (!ctrl) return;
      const key = input.key.toLowerCase();
      if (key === 'l' || key === 't' || key === 'w' || key === 'r' || key === 'f' || key === 'h' || key === 'j' || key === 'm' || key === 'o' || key === '=' || key === '+' || key === '-' || key === '0') {
        event.preventDefault();
        this.window?.webContents.send('shortcut', { key, shift: input.shift });
      }
    });
    contents.on('page-title-updated', (_e, title) => {
      tab.title = title || tab.title;
      if (title && tab.url && !tab.url.startsWith('cordoval://')) updateHistoryTitle(tab.url, title);
      this.publish();
    });
    contents.on('page-favicon-updated', (_e, favicons) => {
      const source = favicons[0];
      if (!source || !(source.startsWith('https:') || source.startsWith('http:'))) return;
      void this.resolvesPrivate(source).then((blocked) => {
        if (blocked) return;
        return session.defaultSession
          .fetch(source)
          .then(async (response) => {
            const mime = response.headers.get('content-type') || 'image/png';
            const buffer = Buffer.from(await response.arrayBuffer());
            tab.favicon = `data:${mime};base64,${buffer.toString('base64')}`;
            this.publish();
          })
          .catch(() => {
            // A missing icon is fine.
          });
      });
    });
    contents.on('did-start-navigation', (_e, _url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace) return;
      tab.loading = true;
      this.publish();
    });
    contents.on('did-start-loading', () => {
      tab.loading = true;
      this.publish();
    });
    contents.on('did-stop-loading', () => {
      tab.loading = false;
      const loaded = contents.getURL();
      if (loaded && !loaded.startsWith('chrome-error:')) {
        tab.url = loaded.includes('newtab.html') ? 'cordoval://newtab/' : loaded;
      }
      tab.title = contents.getTitle() || tab.title;
      this.publish();
      void this.checkSignInBlock(tab);
    });
    contents.on('did-navigate', (_e, url) => {
      this.watchScriptedClick = false;
      tab.url = url.includes('newtab.html') ? 'cordoval://newtab/' : url;
      tab.loading = false;
      if (!tab.url.startsWith('cordoval://')) {
        addHistory({ id: randomUUID(), title: contents.getTitle() || url, url: tab.url, visitedAt: Date.now() });
      }
      this.publish();
    });
    contents.on('did-navigate-in-page', (_e, url) => {
      tab.url = url;
      tab.loading = false;
      this.publish();
    });
    contents.on('certificate-error', (event, url, error, _cert, callback) => {
      event.preventDefault();
      const id = randomUUID();
      this.showOverlay({
        kind: 'certificate',
        title: 'Certificate problem',
        body: 'This site has a certificate error. Cordoval AI Browser will not accept it silently.',
        detail: `${url}\n${error}`,
        confirmLabel: 'Go back',
        cancelLabel: 'Stay on the warning',
        certificate: { id, url, error },
      });
      callback(false);
    });
    contents.setZoomFactor(tab.zoom);
    contents.on('found-in-page', (_event, result) => {
      this.findMatches = result.matches;
      this.findActive = result.activeMatchOrdinal;
      this.publish();
    });
  }

  async loadInTab(tab: Tab, url: string, userOpened: boolean): Promise<void> {
    if (userOpened) this.userOpenedUrls.add(url);
    tab.requestedUrl = url;
    tab.securityBlocked = false;
    if (url.startsWith('cordoval://newtab')) {
      tab.loading = true;
      this.publish();
      await tab.view.webContents.loadFile(join(rendererDir(), 'newtab.html'));
      tab.url = 'cordoval://newtab/';
      tab.title = 'New tab';
      tab.loading = false;
      this.publish();
      return;
    }
    const contents = tab.view.webContents;
    const before = contents.getURL();
    let committed = false;
    let redirected = false;
    const markCommitted = () => {
      committed = true;
    };
    const markRedirected = () => {
      redirected = true;
    };
    contents.on('did-navigate', markCommitted);
    contents.on('did-navigate-in-page', markCommitted);
    contents.on('did-redirect-navigation', markRedirected);
    tab.loading = true;
    this.publish();
    try {
      await contents.loadURL(url);
    } catch (error) {
      if (tab.securityBlocked) {
        tab.loading = false;
        this.publish();
        throw new Error('The navigation was blocked because it leads to a private or local address.');
      }
      const current = contents.getURL();
      const landed = Boolean(current && current !== 'about:blank' && !current.startsWith('chrome-error:') && current !== before);
      if (!(isAbortedNavigation(error) && (committed || redirected || landed))) {
        tab.loading = false;
        this.publish();
        throw error;
      }
      tab.loading = false;
      this.publish();
    } finally {
      contents.off('did-navigate', markCommitted);
      contents.off('did-navigate-in-page', markCommitted);
      contents.off('did-redirect-navigation', markRedirected);
    }
  }

  findTabByUrl(url: string): Tab | undefined {
    const normalize = (raw: string): string => {
      let value = raw.trim();
      try {
        const parsed = new URL(value);
        parsed.hash = '';
        if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, '');
        value = parsed.href;
      } catch {
        // Keep the raw address for comparisons.
      }
      return value;
    };
    const target = normalize(url);
    return this.tabs.find((tab) => normalize(tab.url) === target || normalize(tab.requestedUrl || '') === target);
  }

  async navigateActive(input: string, userOpened: boolean): Promise<void> {
    const tab = this.activeTab();
    if (!tab) return;
    const url = userOpened ? normaliseAddress(input, getSettings().searchEngine) : input;
    await this.loadInTab(tab, url, userOpened);
    this.layout();
    this.publish();
  }

  switchTab(id: string): void {
    if (!this.tabs.some((tab) => tab.id === id)) return;
    this.activeTabId = id;
    const tab = this.activeTab();
    this.zoom = tab?.zoom || 1;
    this.layout();
    this.publish();
  }

  closeTab(id?: string): void {
    const target = id || this.activeTabId;
    const index = this.tabs.findIndex((tab) => tab.id === target);
    if (index < 0 || !this.window) return;
    this.cancelNetworkBatches(true);
    const [tab] = this.tabs.splice(index, 1);
    this.window.contentView.removeChildView(tab.view);
    tab.view.webContents.close();
    if (!this.tabs.length) {
      void this.createTab('cordoval://newtab/', true);
      return;
    }
    if (this.activeTabId === target) {
      this.activeTabId = this.tabs[Math.max(0, index - 1)].id;
    }
    this.layout();
    this.publish();
  }

  go(delta: 'back' | 'forward' | 'reload' | 'stop'): void {
    const contents = this.activeTab()?.view.webContents;
    if (!contents) return;
    if (delta === 'back' && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
    if (delta === 'forward' && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
    if (delta === 'reload') contents.reload();
    if (delta === 'stop') contents.stop();
  }

  async exec(script: string): Promise<unknown> {
    const contents = this.activeTab()?.view.webContents;
    if (!contents) return null;
    const frames = contents.mainFrame.framesInSubtree;
    for (const frame of frames) {
      try {
        const result = await frame.executeJavaScript(script, true);
        if (result !== null && result !== false && !(result && typeof result === 'object' && (result as { reason?: string }).reason === 'missing')) {
          return result;
        }
      } catch {
        // A cross-origin frame cannot be scripted.
      }
    }
    return contents.executeJavaScript(script, true);
  }

  async collectPage(): Promise<{ title: string; url: string; text: string; fingerprint: string; elements: Record<string, unknown>[] }> {
    const contents = this.activeTab()?.view.webContents;
    if (!contents) return { title: '', url: '', text: '', fingerprint: '', elements: [] };
    const { snapshotScript, fingerprintScript } = await import('./page-tools');
    const elements: Record<string, unknown>[] = [];
    const texts: string[] = [];
    const prints: string[] = [];
    let title = '';
    let url = contents.getURL();
    for (const [index, frame] of contents.mainFrame.framesInSubtree.entries()) {
      try {
        const part = (await frame.executeJavaScript(snapshotScript(index), true)) as {
          title: string;
          url: string;
          text: string;
          fingerprint: string;
          elements: Record<string, unknown>[];
          next: number;
        };
        if (index === 0) {
          title = part.title;
          url = part.url;
        }
        for (const element of part.elements || []) elements.push({ ...element, frame: index });
        texts.push(part.text || '');
        prints.push(part.fingerprint || '');
      } catch {
        elements.push({
          id: `c${Math.min(9999, index * 1000 + 999)}`,
          tag: 'iframe',
          type: '',
          name: '',
          htmlId: '',
          role: '',
          text: 'A frame that could not be read',
          label: '',
          href: '',
          formAction: '',
          formMethod: '',
          autocomplete: '',
          inForm: false,
          isSubmit: false,
          inputMode: '',
          frame: index,
          uncertain: true,
        });
      }
    }
    const fingerprint = prints.join('||') || String(await this.exec(fingerprintScript()));
    return { title, url, text: texts.join('\n'), fingerprint, elements };
  }

  async pageFingerprint(): Promise<{ url: string; fingerprint: string }> {
    const contents = this.activeTab()?.view.webContents;
    if (!contents) return { url: '', fingerprint: '' };
    const { fingerprintScript } = await import('./page-tools');
    const prints: string[] = [];
    for (const frame of contents.mainFrame.framesInSubtree) {
      try {
        prints.push(String(await frame.executeJavaScript(fingerprintScript(), true)));
      } catch {
        prints.push('unreadable-frame');
      }
    }
    return { url: contents.getURL(), fingerprint: prints.join('||') };
  }

  clearHighlight(): void {
    void this.exec(`(() => { const old = document.getElementById('cordoval-highlight'); if (old) old.remove(); return true; })()`);
  }

  async checkSignInBlock(tab: Tab): Promise<void> {
    try {
      const text = String(await tab.view.webContents.executeJavaScript(
        `(document.body && document.body.innerText || '').slice(0, 4000)`,
        true,
      ));
      if (pageLooksBlocked(text)) {
        this.showOverlay({
          kind: 'signin-block',
          title: 'This site refused the browser',
          body: 'The site would not accept Cordoval AI Browser for sign-in. You can open the page in your usual browser instead.',
          confirmLabel: 'Open in default browser',
          cancelLabel: 'Close',
          signin: { url: tab.url },
        });
      }
    } catch {
      // Page may have gone away.
    }
  }

  find(query: string, forward = true): void {
    const contents = this.activeTab()?.view.webContents;
    if (!contents) return;
    if (!query) {
      contents.stopFindInPage('clearSelection');
      this.findQuery = '';
      this.findMatches = 0;
      this.findActive = 0;
      this.publish();
      return;
    }
    const findNext = query === this.findQuery && this.findMatches > 0;
    this.findQuery = query;
    contents.findInPage(query, { forward, findNext });
  }

  noteFindResult(matches: number): void {
    this.findMatches = matches;
  }

  setZoom(next: number): void {
    const tab = this.activeTab();
    const zoom = Math.min(3, Math.max(0.5, next));
    this.zoom = zoom;
    if (tab) {
      tab.zoom = zoom;
      tab.view.webContents.setZoomFactor(zoom);
    }
    this.publish();
  }

  lastSpokenBytes = 0;
  private audioEpoch = 0;

  newAudioSession(): string {
    this.audioEpoch += 1;
    return `speech-${this.audioEpoch}`;
  }

  playAudio(audio: Buffer, mime: string, sessionId = ''): void {
    this.lastSpokenBytes = audio.length;
    this.speaking = true;
    this.window?.webContents.send('audio:play', { mime, data: audio.toString('base64'), sessionId });
    this.publish();
  }

  stopAudio(reason: 'interrupt' | 'stop' = 'interrupt'): void {
    this.speaking = false;
    this.window?.webContents.send('audio:stop', { reason });
    this.publish();
  }

  audioFinished(): void {
    if (!this.speaking) return;
    this.speaking = false;
    this.publish();
  }

  notifyReplyFinished(): void {
    this.window?.webContents.send('assistant:reply-finished');
  }

  publish(): void {
    if (!this.window) return;
    this.window.webContents.send('state:update', this.publicState());
  }

  publicState(): PublicState {
    loadKey();
    const tabs: TabInfo[] = this.tabs.map((tab) => {
      const contents = tab.view.webContents;
      return {
        id: tab.id,
        title: tab.title,
        url: tab.url,
        favicon: tab.favicon,
        loading: tab.loading,
        canGoBack: contents.navigationHistory.canGoBack(),
        canGoForward: contents.navigationHistory.canGoForward(),
      };
    });
    return {
      tabs,
      activeTabId: this.activeTabId,
      bookmarks: getBookmarks(),
      history: getHistory(),
      downloads: this.downloads,
      settings: getSettings(),
      hasKey: hasStoredKey() || Boolean(loadKey()),
      keyStorage: keyStorageMode(),
      encryptionAvailable: encryptionAvailable(),
      assistantState: this.assistant.state,
      assistantOpen: getSettings().assistantOpen,
      micActive: this.micActive,
      speaking: this.speaking,
      currentJob: this.assistant.currentJob,
      pendingApproval: this.currentApproval,
      jobs: getJobs(),
      findOpen: this.findOpen,
      findMatches: this.findMatches,
      findActive: this.findActive,
      zoom: this.activeTab()?.zoom || this.zoom,
      platform: process.platform,
      material: this.material,
      voiceBusy: this.voiceBusy,
    };
  }

  toggleBookmark(): void {
    const tab = this.activeTab();
    if (!tab || tab.url.startsWith('cordoval://')) return;
    const bookmarks = getBookmarks();
    const existing = bookmarks.find((item) => item.url === tab.url);
    if (existing) {
      setBookmarks(bookmarks.filter((item) => item.id !== existing.id));
    } else {
      setBookmarks([{ id: randomUUID(), title: tab.title, url: tab.url, createdAt: Date.now() }, ...bookmarks]);
    }
    this.publish();
  }

  async backup(): Promise<void> {
    if (!this.window) return;
    const { buildBackup } = await import('../shared/logic/backup');
    const result = await dialog.showSaveDialog(this.window, {
      title: 'Save backup',
      defaultPath: 'cordoval-ai-browser-backup.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return;
    const { writeFileSync } = await import('node:fs');
    const backup = buildBackup({
      bookmarks: getBookmarks(),
      history: getHistory(),
      settings: { ...getSettings() },
      jobs: getJobs(),
    });
    writeFileSync(result.filePath, JSON.stringify(backup, null, 2));
  }

  async loadBackup(): Promise<string> {
    if (!this.window) return 'No window';
    const result = await dialog.showOpenDialog(this.window, {
      title: 'Load backup',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return 'Cancelled.';
    const { readFileSync } = await import('node:fs');
    const { validateBackup } = await import('../shared/logic/backup');
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(result.filePaths[0], 'utf8'));
    } catch {
      return 'That backup file could not be read.';
    }
    const checked = validateBackup(parsed);
    if (!checked.ok) return checked.error;
    const id = randomUUID();
    this.showOverlay({
      kind: 'confirm',
      title: 'Replace local data?',
      body: 'Loading this backup will replace bookmarks, history, settings and job history. The OpenRouter key is not in the backup and will stay as it is.',
      confirmLabel: 'Replace',
      cancelLabel: 'Cancel',
      permission: { id, origin: '', permission: 'backup' },
    });
    const answer = await new Promise<string>((resolve) => this.overlayWaiters.set(id, resolve));
    if (answer !== 'allow') return 'Cancelled.';
    const { setHistory, setJobs } = await import('./store');
    setBookmarks(checked.backup.bookmarks as never);
    setHistory(checked.backup.history as never);
    updateSettings(checked.backup.settings as never);
    setJobs(checked.backup.jobs as never);
    this.publish();
    return 'Backup loaded.';
  }

  openExternal(url: string): void {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      void shell.openExternal(parsed.href);
    } catch {
      // Ignore addresses that are not ordinary web links.
    }
  }

  clearHistory(): void {
    clearHistory();
    this.publish();
  }
}

export function installAppMenu(): void {
  Menu.setApplicationMenu(null);
}

export { isTestMode };
