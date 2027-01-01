export const VAD_SPEECH_THRESHOLD = 0.025;
export const VAD_SILENCE_THRESHOLD = 0.015;
export const VAD_BARGE_IN_THRESHOLD = 0.06;
export const VAD_SPEECH_FRAMES = 2;
export const VAD_END_SILENCE_MS = 1200;
export const VAD_MAX_UTTERANCE_MS = 30000;
export const VAD_BARGE_IN_MS = 150;

export type VadEvent = 'none' | 'speech-start' | 'speech-end' | 'barge-in';

export interface VadOptions {
  speechThreshold: number;
  silenceThreshold: number;
  bargeInThreshold: number;
  speechFrames: number;
  endSilenceMs: number;
  maxUtteranceMs: number;
  bargeInMs: number;
}

export const DEFAULT_VAD_OPTIONS: VadOptions = {
  speechThreshold: VAD_SPEECH_THRESHOLD,
  silenceThreshold: VAD_SILENCE_THRESHOLD,
  bargeInThreshold: VAD_BARGE_IN_THRESHOLD,
  speechFrames: VAD_SPEECH_FRAMES,
  endSilenceMs: VAD_END_SILENCE_MS,
  maxUtteranceMs: VAD_MAX_UTTERANCE_MS,
  bargeInMs: VAD_BARGE_IN_MS,
};

export class VadTracker {
  private readonly options: VadOptions;
  private speaking = false;
  private speechFrames = 0;
  private speechStartedAt: number | null = null;
  private lastVoiceAt = 0;
  private bargeInStartedAt: number | null = null;
  private bargeInFired = false;
  lastEndReason: 'silence' | 'max-duration' | null = null;

  constructor(options: Partial<VadOptions> = {}) {
    this.options = { ...DEFAULT_VAD_OPTIONS, ...options };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  reset(): void {
    this.speaking = false;
    this.speechFrames = 0;
    this.speechStartedAt = null;
    this.lastVoiceAt = 0;
    this.bargeInStartedAt = null;
    this.bargeInFired = false;
    this.lastEndReason = null;
  }

  startUtterance(nowMs: number): void {
    this.speaking = true;
    this.speechFrames = 0;
    this.speechStartedAt = nowMs;
    this.lastVoiceAt = nowMs;
    this.bargeInStartedAt = null;
    this.bargeInFired = false;
    this.lastEndReason = null;
  }

  step(rms: number, nowMs: number): VadEvent {
    const value = Number.isFinite(rms) ? Math.max(0, rms) : 0;
    let bargeIn = false;

    if (value > this.options.bargeInThreshold) {
      if (this.bargeInStartedAt === null) this.bargeInStartedAt = nowMs;
      if (!this.bargeInFired && nowMs - this.bargeInStartedAt >= this.options.bargeInMs) {
        this.bargeInFired = true;
        bargeIn = true;
      }
    } else {
      this.bargeInStartedAt = null;
      this.bargeInFired = false;
    }

    if (this.speaking) {
      if (value > this.options.silenceThreshold) this.lastVoiceAt = nowMs;
      const startedAt = this.speechStartedAt ?? nowMs;
      if (nowMs - startedAt >= this.options.maxUtteranceMs) {
        this.endUtterance('max-duration');
        return 'speech-end';
      }
      if (nowMs - this.lastVoiceAt >= this.options.endSilenceMs) {
        this.endUtterance('silence');
        return 'speech-end';
      }
      return bargeIn ? 'barge-in' : 'none';
    }

    if (value > this.options.speechThreshold) {
      this.speechFrames += 1;
      if (this.speechFrames >= this.options.speechFrames) {
        this.speaking = true;
        this.speechStartedAt = nowMs;
        this.lastVoiceAt = nowMs;
        this.speechFrames = 0;
        this.lastEndReason = null;
        return bargeIn ? 'barge-in' : 'speech-start';
      }
    } else {
      this.speechFrames = 0;
    }

    return bargeIn ? 'barge-in' : 'none';
  }

  private endUtterance(reason: 'silence' | 'max-duration'): void {
    this.speaking = false;
    this.speechFrames = 0;
    this.speechStartedAt = null;
    this.lastVoiceAt = 0;
    this.bargeInStartedAt = null;
    this.bargeInFired = false;
    this.lastEndReason = reason;
  }
}

export function chooseSpeechFormat(formats: string[] | undefined): string {
  const list = formats && formats.length ? formats : ['mp3'];
  if (list.includes('mp3')) return 'mp3';
  if (list.includes('wav')) return 'wav';
  if (list.includes('pcm')) return 'pcm';
  return list[0];
}

export function speechMime(format: string): string {
  if (format === 'wav' || format === 'pcm') return 'audio/wav';
  if (format === 'opus') return 'audio/ogg';
  if (format === 'flac') return 'audio/flac';
  if (format === 'aac') return 'audio/aac';
  return 'audio/mpeg';
}

export type KokoroAccent = 'British' | 'American';

export interface KokoroVoice {
  id: string;
  name: string;
  speakerId: number;
  accent: KokoroAccent;
}

export const KOKORO_BRITISH_VOICES: KokoroVoice[] = [
  { id: 'bf_emma', name: 'Emma (British, female)', speakerId: 21, accent: 'British' },
  { id: 'bf_alice', name: 'Alice (British, female)', speakerId: 20, accent: 'British' },
  { id: 'bf_isabella', name: 'Isabella (British, female)', speakerId: 22, accent: 'British' },
  { id: 'bf_lily', name: 'Lily (British, female)', speakerId: 23, accent: 'British' },
  { id: 'bm_daniel', name: 'Daniel (British, male)', speakerId: 24, accent: 'British' },
  { id: 'bm_fable', name: 'Fable (British, male)', speakerId: 25, accent: 'British' },
  { id: 'bm_george', name: 'George (British, male)', speakerId: 26, accent: 'British' },
  { id: 'bm_lewis', name: 'Lewis (British, male)', speakerId: 27, accent: 'British' },
];

export const KOKORO_AMERICAN_VOICES: KokoroVoice[] = [
  { id: 'af_heart', name: 'Heart (American, female)', speakerId: 3, accent: 'American' },
  { id: 'af_bella', name: 'Bella (American, female)', speakerId: 2, accent: 'American' },
  { id: 'af_nova', name: 'Nova (American, female)', speakerId: 7, accent: 'American' },
  { id: 'af_sarah', name: 'Sarah (American, female)', speakerId: 9, accent: 'American' },
  { id: 'af_sky', name: 'Sky (American, female)', speakerId: 10, accent: 'American' },
  { id: 'am_adam', name: 'Adam (American, male)', speakerId: 11, accent: 'American' },
  { id: 'am_eric', name: 'Eric (American, male)', speakerId: 13, accent: 'American' },
  { id: 'am_liam', name: 'Liam (American, male)', speakerId: 15, accent: 'American' },
  { id: 'am_michael', name: 'Michael (American, male)', speakerId: 16, accent: 'American' },
];

export const KOKORO_VOICES: KokoroVoice[] = [...KOKORO_BRITISH_VOICES, ...KOKORO_AMERICAN_VOICES];

export const KOKORO_DEFAULT_VOICE = 'bf_emma';
export const DEFAULT_KOKORO_VOICE = KOKORO_DEFAULT_VOICE;

export function kokoroVoice(voiceId?: string): KokoroVoice {
  const found = voiceId ? KOKORO_VOICES.find((voice) => voice.id === voiceId) : undefined;
  return found ?? KOKORO_VOICES.find((voice) => voice.id === KOKORO_DEFAULT_VOICE) ?? KOKORO_VOICES[0];
}

export function kokoroSpeakerId(voiceId?: string): number {
  return kokoroVoice(voiceId).speakerId;
}

const ABBREVIATIONS = new Set([
  'dr',
  'mr',
  'mrs',
  'ms',
  'st',
  'etc',
  'e.g',
  'i.e',
  'prof',
  'sr',
  'jr',
  'vs',
  'no',
  'fig',
  'mt',
  'ft',
  'inc',
  'ltd',
  'co',
  'corp',
  'dept',
  'est',
  'approx',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'a.m',
  'p.m',
  'u.k',
  'u.s',
  'u.s.a',
]);

export function cleanMarkdownForSpeech(text: string): string {
  let value = String(text ?? '').replace(/\r\n?/g, '\n');
  value = value.replace(/```[\s\S]*?```/g, ' ');
  value = value.replace(/~~~[\s\S]*?~~~/g, ' ');
  value = value.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  value = value.replace(/!\[[^\]]*\]\[[^\]]*\]/g, ' ');
  value = value.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  value = value.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');
  value = value.replace(/<https?:\/\/[^>]+>/gi, ' ');
  value = value.replace(/<\/?[a-z][^>]*>/gi, ' ');
  value = value.replace(/`([^`\n]*)`/g, '$1');
  value = value.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  value = value.replace(/^\s{0,3}>\s?/gm, '');
  value = value.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '');
  value = value.replace(/^\s*([-*_]\s*){3,}$/gm, ' ');
  value = value.replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/gm, ' ');
  value = value.replace(/\|/g, ' ');
  value = value.replace(/(\*\*|__)(.*?)\1/g, '$2');
  value = value.replace(/~~(.*?)~~/g, '$1');
  value = value.replace(/(?<!\w)(\*|_)([^\n]+?)\1(?!\w)/g, '$2');
  value = value.replace(/\\([\\`*_{}\[\]()#+\-.!|>])/g, '$1');
  value = value.replace(/[ \t\f\v]+/g, ' ');
  value = value.replace(/\s*\n\s*/g, ' ');
  return value.trim();
}

function isDecimalPoint(text: string, index: number): boolean {
  const before = text[index - 1];
  const after = text[index + 1];
  return Boolean(before && after && /\d/.test(before) && /\d/.test(after));
}

function isAbbreviation(text: string, index: number): boolean {
  let start = index - 1;
  while (start >= 0 && /[A-Za-z.]/.test(text[start])) start -= 1;
  const token = text.slice(start + 1, index);
  if (!token) return false;
  if (token.length === 1 && /[A-Za-z]/.test(token)) return true;
  const lower = token.toLowerCase();
  if (ABBREVIATIONS.has(lower)) return true;
  if (token.includes('.')) {
    const parts = token.split('.').filter(Boolean);
    if (parts.length > 1 && parts.every((part) => part.length === 1)) return true;
  }
  return false;
}

export type LexiconLike = ReadonlySet<string> | Iterable<string>;

const OOV_SUFFIXES = [
  'ization',
  'isation',
  'ation',
  'tion',
  'sion',
  'ment',
  'ness',
  'able',
  'ible',
  'ship',
  'hood',
  'ward',
  'wise',
  'like',
  'ing',
  'est',
  'less',
  'ful',
  'ous',
  'ive',
  'ity',
  'ist',
  'ism',
  'ize',
  'ise',
  'ly',
  'er',
  'ed',
  'es',
  's',
];

function asLexiconSet(lexicon: LexiconLike): ReadonlySet<string> {
  if (typeof (lexicon as ReadonlySet<string>).has === 'function') {
    return lexicon as ReadonlySet<string>;
  }
  return new Set(Array.from(lexicon, (word) => String(word).toLowerCase()));
}

function splitWordParts(word: string): string[] {
  const spaced = word
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.split(/[\s_-]+/).filter(Boolean);
}

function spellLetters(word: string): string {
  return word.split('').join(' ');
}

function segmentUnknownWord(word: string, isKnown: (word: string) => boolean): string {
  const lower = word.toLowerCase();
  const chunks: string[] = [];
  let index = 0;
  while (index < lower.length) {
    let matched = '';
    for (let length = lower.length - index; length >= 2; length -= 1) {
      const candidate = lower.slice(index, index + length);
      if (isKnown(candidate)) {
        matched = candidate;
        break;
      }
    }
    if (matched) {
      chunks.push(matched);
      index += matched.length;
    } else {
      chunks.push(lower[index]);
      index += 1;
    }
  }
  return chunks.join(' ');
}

export function prepareKokoroText(text: string, lexicon: LexiconLike): string;
export function prepareKokoroText(lexicon: LexiconLike, text: string): string;
export function prepareKokoroText(first: string | LexiconLike, second: string | LexiconLike): string {
  const text = typeof first === 'string' ? first : String(second);
  const rawLexicon = typeof first === 'string' ? second : first;
  const lexicon = asLexiconSet(rawLexicon);
  const isKnown = (word: string): boolean => {
    const lower = word.toLowerCase();
    return lexicon.has(lower) || lexicon.has(word);
  };

  return String(text ?? '').replace(/[A-Za-z]+(?:['’\-_][A-Za-z]+)*/g, (token) => {
    if (isKnown(token)) return token;

    const parts = splitWordParts(token);
    if (parts.length > 1 && parts.every(isKnown)) return parts.join(' ');

    if (/^[A-Z]{2,6}$/.test(token) || (/^[A-Za-z]+$/.test(token) && !/[aeiou]/i.test(token))) {
      return spellLetters(token);
    }

    const lower = token.toLowerCase();
    for (const suffix of OOV_SUFFIXES) {
      if (lower.length <= suffix.length || !lower.endsWith(suffix)) continue;
      const stem = lower.slice(0, -suffix.length);
      if (!isKnown(stem)) continue;
      return isKnown(suffix) ? `${stem} ${suffix}` : stem;
    }

    return segmentUnknownWord(token, isKnown);
  });
}

export const prepareTextForKokoro = prepareKokoroText;
export const sanitizeKokoroText = prepareKokoroText;
export const sanitizeForKokoro = prepareKokoroText;
export const normaliseKokoroText = prepareKokoroText;
export const normalizeKokoroText = prepareKokoroText;
export const preprocessKokoroText = prepareKokoroText;
export const preprocessTextForKokoro = prepareKokoroText;
export const makeKokoroSpeakable = prepareKokoroText;
export const kokoroSpeakableText = prepareKokoroText;
export const fixOovWords = prepareKokoroText;
export const fixOOVWords = prepareKokoroText;
export const replaceOovWords = prepareKokoroText;
export const handleOovWords = prepareKokoroText;
export const resolveOovWords = prepareKokoroText;
export const fixUnknownWords = prepareKokoroText;
export const replaceUnknownWordsForKokoro = prepareKokoroText;
export const spellOutOovWords = prepareKokoroText;
export const makeSpeakableText = prepareKokoroText;
export const prepareSpeakableText = prepareKokoroText;
export const speakableText = prepareKokoroText;
export const sanitizeSpeechText = prepareKokoroText;
export const prepareSpeechText = prepareKokoroText;
export const applyLexiconFallback = prepareKokoroText;
export const oovFallback = prepareKokoroText;

export function splitIntoSentences(text: string): string[] {
  const clean = cleanMarkdownForSpeech(text);
  if (!clean) return [];
  const out: string[] = [];
  let start = 0;
  let i = 0;
  while (i < clean.length) {
    const ch = clean[i];
    if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
      let end = i + 1;
      while (end < clean.length && /[.!?…]/.test(clean[end])) end += 1;
      while (end < clean.length && /["'”’)\]]/.test(clean[end])) end += 1;
      if (ch === '.' && end === i + 1) {
        if (isDecimalPoint(clean, i) || isAbbreviation(clean, i)) {
          i = end;
          continue;
        }
      }
      if (end >= clean.length || /\s/.test(clean[end])) {
        const sentence = clean.slice(start, end).trim();
        if (sentence) out.push(sentence);
        while (end < clean.length && /\s/.test(clean[end])) end += 1;
        start = end;
        i = end;
        continue;
      }
    }
    i += 1;
  }
  const tail = clean.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

export class AudioPreRollBuffer {
  private readonly maxSamples: number;
  private chunks: Float32Array[] = [];
  private total = 0;

  constructor(sampleRate: number, durationMs = 500) {
    const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
    const duration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 500;
    this.maxSamples = Math.max(1, Math.round((rate * duration) / 1000));
  }

  get sampleCount(): number {
    return this.total;
  }

  push(chunk: Float32Array): void {
    if (!chunk || chunk.length === 0) return;
    if (chunk.length >= this.maxSamples) {
      this.chunks = [chunk.slice(chunk.length - this.maxSamples)];
      this.total = this.maxSamples;
      return;
    }
    this.chunks.push(chunk.slice());
    this.total += chunk.length;
    let excess = this.total - this.maxSamples;
    while (excess > 0 && this.chunks.length > 0) {
      const first = this.chunks[0];
      if (first.length <= excess) {
        this.chunks.shift();
        this.total -= first.length;
        excess -= first.length;
      } else {
        this.chunks[0] = first.slice(excess);
        this.total -= excess;
        excess = 0;
      }
    }
  }

  drain(): Float32Array[] {
    const output = this.chunks;
    this.chunks = [];
    this.total = 0;
    return output;
  }

  clear(): void {
    this.chunks = [];
    this.total = 0;
  }
}

export function encodePcmToWav(
  chunks: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate = 16000,
): ArrayBuffer {
  const sourceRate = Number.isFinite(sourceSampleRate) && sourceSampleRate > 0 ? sourceSampleRate : 48000;
  const targetRate = Number.isFinite(targetSampleRate) && targetSampleRate > 0 ? targetSampleRate : 16000;
  let sourceLength = 0;
  for (const chunk of chunks) {
    if (chunk) sourceLength += chunk.length;
  }
  const source = new Float32Array(sourceLength);
  let offset = 0;
  for (const chunk of chunks) {
    if (!chunk || chunk.length === 0) continue;
    source.set(chunk, offset);
    offset += chunk.length;
  }

  const outputLength = sourceLength === 0 ? 0 : Math.max(1, Math.round((sourceLength * targetRate) / sourceRate));
  const buffer = new ArrayBuffer(44 + outputLength * 2);
  const view = new DataView(buffer);
  const write = (at: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(at + i, text.charCodeAt(i));
  };
  const dataBytes = outputLength * 2;
  write(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, dataBytes, true);
  if (sourceLength === 0) return buffer;

  const ratio = sourceRate / targetRate;
  const working = sourceRate > targetRate ? lowPassForDecimation(source, targetRate / sourceRate) : source;
  const workingLength = working.length;
  for (let i = 0; i < outputLength; i += 1) {
    let sample = 0;
    if (sourceRate === targetRate) {
      sample = working[Math.min(i, workingLength - 1)];
    } else {
      const position = Math.min(workingLength - 1, i * ratio);
      const index = Math.floor(position);
      const fraction = position - index;
      const first = working[Math.min(index, workingLength - 1)];
      const second = working[Math.min(index + 1, workingLength - 1)];
      sample = first + (second - first) * fraction;
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767), true);
  }
  return buffer;
}

function lowPassForDecimation(source: Float32Array, relativeCutoff: number): Float32Array {
  const cutoff = Math.min(0.5, Math.max(0.01, relativeCutoff / 2));
  if (cutoff >= 0.49) return source;
  const half = Math.max(16, Math.ceil(8 / Math.max(0.05, relativeCutoff)));
  const length = half * 2 + 1;
  const kernel = new Float64Array(length);
  let total = 0;
  for (let k = -half; k <= half; k += 1) {
    const angle = 2 * Math.PI * cutoff * k;
    const sinc = k === 0 ? 2 * cutoff : Math.sin(angle) / (Math.PI * k);
    const window = 0.54 + 0.46 * Math.cos((Math.PI * k) / half);
    const value = sinc * window;
    kernel[k + half] = value;
    total += value;
  }
  if (total !== 0) {
    for (let i = 0; i < length; i += 1) kernel[i] /= total;
  }
  const output = new Float32Array(source.length);
  for (let i = 0; i < source.length; i += 1) {
    let sum = 0;
    for (let k = -half; k <= half; k += 1) {
      const index = i + k;
      const sample = index < 0 ? source[0] : index >= source.length ? source[source.length - 1] : source[index];
      sum += sample * kernel[k + half];
    }
    output[i] = sum;
  }
  return output;
}
