import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { kokoroSpeakerId, prepareKokoroText } from '../shared/logic/speech';

const IDLE_MS = 2 * 60 * 1000;

export interface SpeakOptions {
  voice?: string;
  speed?: number;
}

function clampSpeed(speed: number | undefined): number {
  if (typeof speed !== 'number' || !Number.isFinite(speed)) return 1.0;
  return Math.min(2.0, Math.max(0.5, speed));
}

export interface LocalSpeech {
  ok: boolean;
  text?: string;
  wav?: Buffer;
  message?: string;
}

function voiceRoot(): string {
  const platform = process.platform === 'win32' ? 'win' : 'linux';
  if (app.isPackaged) return join(process.resourcesPath, 'voice', platform);
  return join(process.cwd(), 'vendor', 'voice', platform);
}

function helperPath(root: string): string {
  return join(root, process.platform === 'win32' ? 'cordoval-voice.exe' : 'cordoval-voice');
}

export function voiceFilesPresent(): boolean {
  const root = voiceRoot();
  return existsSync(helperPath(root)) && existsSync(join(root, 'parakeet', 'encoder.int8.onnx')) && existsSync(join(root, 'kokoro', 'model.onnx'));
}

let lexiconCache: Set<string> | null = null;
let lexiconCacheRoot: string | null = null;

function loadLexicon(root: string): Set<string> | null {
  if (lexiconCache && lexiconCacheRoot === root) return lexiconCache;
  const words = new Set<string>();
  for (const name of ['lexicon-gb-en.txt', 'lexicon-us-en.txt']) {
    const path = join(root, 'kokoro', name);
    if (!existsSync(path)) continue;
    const content = readFileSync(path, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const word = line.trim().split(/\s+/, 1)[0];
      if (word) words.add(word.toLowerCase());
    }
  }
  if (!words.size) return null;
  lexiconCache = words;
  lexiconCacheRoot = root;
  return words;
}

class VoiceEngine {
  private child: ChildProcessWithoutNullStreams | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | null = null;
  private loading = false;
  private loaded = false;
  private lexicon: Set<string> | null = null;
  onStatus: ((message: string) => void) | null = null;

  prepare(): Promise<LocalSpeech> {
    return this.enqueue(async () => {
      const loaded = await this.ensure();
      return loaded ? { ok: true } : { ok: false, message: 'The built-in voice could not be started.' };
    });
  }

  transcribe(pcm: Buffer): Promise<LocalSpeech> {
    return this.enqueue(async () => {
      const loaded = await this.ensure();
      if (!loaded) return { ok: false, message: 'The built-in voice could not be started.' };
      const reply = await this.send(`T ${pcm.toString('base64')}`);
      if (!reply?.ok) return { ok: false, message: 'Speech could not be transcribed.' };
      return { ok: true, text: String(reply.text || '').trim() };
    });
  }

  speak(text: string, opts: SpeakOptions = {}): Promise<LocalSpeech> {
    return this.enqueue(async () => {
      const loaded = await this.ensure();
      if (!loaded) return { ok: false, message: 'The built-in voice could not be started.' };
      const speakerId = kokoroSpeakerId(opts.voice);
      const speed = clampSpeed(opts.speed);
      const spokenText = this.lexicon ? prepareKokoroText(text, this.lexicon) : text;
      const reply = await this.send(
        `S ${speakerId} ${speed} ${Buffer.from(spokenText, 'utf8').toString('base64')}`,
      );
      if (!reply?.ok || !reply.wav) return { ok: false, message: 'The spoken reply could not be made.' };
      return { ok: true, wav: Buffer.from(String(reply.wav), 'base64') };
    });
  }

  cancel(): void {
    this.stopChild();
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async ensure(): Promise<boolean> {
    this.touch();
    if (this.child && !this.child.killed && this.loaded) return true;
    if (this.child) this.stopChild();
    if (!voiceFilesPresent()) return false;
    const root = voiceRoot();
    this.lexicon = loadLexicon(root);
    const env = { ...process.env };
    if (process.platform !== 'win32') {
      env.LD_LIBRARY_PATH = [join(root, 'lib'), env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');
    }
    this.loading = true;
    this.onStatus?.('Getting your voice ready');
    this.child = spawn(helperPath(root), [root], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const child = this.child;
    child.stdin.on('error', () => undefined);
    child.stdout.on('error', () => undefined);
    child.stderr.on('error', () => undefined);
    child.stderr.on('data', () => undefined);
    child.on('exit', () => {
      if (this.child === child) this.child = null;
    });
    const reply = await this.send('LOAD');
    this.loading = false;
    this.loaded = Boolean(reply?.ok);
    this.onStatus?.('');
    if (!this.loaded) this.stopChild();
    return this.loaded;
  }

  private send(line: string): Promise<any> {
    const child = this.child;
    if (!child || child.killed || !child.stdin.writable) return Promise.resolve(null);
    return new Promise((resolve) => {
      let settled = false;
      const done = (value: any) => {
        if (settled) return;
        settled = true;
        child.stdout.off('data', onData);
        resolve(value);
      };
      const onData = (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const newline = buffer.indexOf('\n');
        if (newline < 0) return;
        const text = buffer.slice(0, newline).trim();
        try {
          done(JSON.parse(text));
        } catch {
          done(null);
        }
      };
      let buffer = '';
      child.stdout.on('data', onData);
      child.once('exit', () => done(null));
      child.stdin.write(`${line}\n`, (error) => {
        if (error) done(null);
      });
    });
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stopChild(), IDLE_MS);
  }

  private stopChild(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (!this.child) return;
    const child = this.child;
    this.child = null;
    child.stdin.on('error', () => undefined);
    child.stdout.on('error', () => undefined);
    try {
      child.stdin.end();
    } catch {
      // The helper may already have closed its input.
    }
    child.kill();
    this.loading = false;
    this.loaded = false;
  }
}

export const voiceEngine = new VoiceEngine();

export function pcmFromWav(wav: Buffer): Buffer | null {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') return null;
  let offset = 12;
  let channels = 1;
  let rate = 16000;
  let bits = 16;
  let data: Buffer | null = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(start + 2);
      rate = wav.readUInt32LE(start + 4);
      bits = wav.readUInt16LE(start + 14);
    } else if (id === 'data') {
      data = wav.subarray(start, start + size);
      break;
    }
    offset = start + size + (size % 2);
  }
  if (!data || channels !== 1 || bits !== 16 || rate !== 16000) return null;
  return data;
}

export function speechStats(pcm: Buffer): { seconds: number; rms: number } {
  const samples = pcm.length / 2;
  let sum = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const value = pcm.readInt16LE(i) / 32768;
    sum += value * value;
  }
  return { seconds: samples / 16000, rms: samples ? Math.sqrt(sum / samples) : 0 };
}

export function builtinVoice(model: string): boolean {
  return !model || model === 'builtin';
}
