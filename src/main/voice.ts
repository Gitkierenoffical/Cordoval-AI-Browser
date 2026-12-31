import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

const IDLE_MS = 2 * 60 * 1000;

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
  return existsSync(helperPath(root)) && existsSync(join(root, 'parakeet', 'encoder.int8.onnx')) && existsSync(join(root, 'kokoro', 'model.int8.onnx'));
}

class VoiceEngine {
  private child: ChildProcessWithoutNullStreams | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | null = null;
  private loading = false;
  private loaded = false;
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

  speak(text: string): Promise<LocalSpeech> {
    return this.enqueue(async () => {
      const loaded = await this.ensure();
      if (!loaded) return { ok: false, message: 'The built-in voice could not be started.' };
      const reply = await this.send(`S ${Buffer.from(text, 'utf8').toString('base64')}`);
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
    this.child.stderr.on('data', () => undefined);
    this.child.on('exit', () => {
      this.child = null;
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
    if (!child) return Promise.resolve(null);
    return new Promise((resolve) => {
      const onData = (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const newline = buffer.indexOf('\n');
        if (newline < 0) return;
        const text = buffer.slice(0, newline).trim();
        child.stdout.off('data', onData);
        try {
          resolve(JSON.parse(text));
        } catch {
          resolve(null);
        }
      };
      let buffer = '';
      child.stdout.on('data', onData);
      child.once('exit', () => resolve(null));
      child.stdin.write(`${line}\n`);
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
    this.child.kill();
    this.child = null;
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
