import { chooseDefaultModel, filterChatModels, filterVoiceModels, isFreeModel, mentionsLlama, type RawModel } from '../shared/logic/models';
import { chooseSpeechFormat, speechMime } from '../shared/logic/speech';
import { readCost } from '../shared/logic/cost';
import type { CostRecord, ModelChoice, VoiceModelChoice } from '../shared/types';
import { getKeyForMainProcess } from './keystore';
import { openRouterBase } from './paths';

export class OpenRouterError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function buildOpenRouterHeaders(withAuth: boolean, key: string | null): Record<string, string> {
  const result: Record<string, string> = {
    'Content-Type': 'application/json',
    'HTTP-Referer': 'https://cordoval.co.uk',
    'X-OpenRouter-Title': 'Cordoval AI Browser',
    'X-OpenRouter-App-Visibility': 'hidden',
  };
  if (withAuth) {
    if (!key) throw new OpenRouterError('no-key', 'Add an OpenRouter key in Settings before using the assistant.');
    result.Authorization = `Bearer ${key}`;
  }
  return result;
}

function headers(withAuth: boolean): Record<string, string> {
  return buildOpenRouterHeaders(withAuth, withAuth ? getKeyForMainProcess() : null);
}

export function mapStatus(status: number, body: string, audio = false): OpenRouterError {
  if (status === 401 || status === 403) {
    return new OpenRouterError('bad-key', 'The OpenRouter key was refused. Check the key in Settings.');
  }
  if (status === 402) {
    const lower = body.toLowerCase();
    if (audio || lower.includes('audio') || lower.includes('0.50') || lower.includes('$0.50')) {
      return new OpenRouterError(
        'audio-credit',
        'OpenRouter speech needs at least $0.50 of credit on the account. Built-in voice works without that credit.',
      );
    }
    return new OpenRouterError('no-credit', 'This OpenRouter account has no credit left.');
  }
  if (status === 429) {
    const lower = body.toLowerCase();
    if (lower.includes('upstream_provider_shared_pool') || lower.includes('temporarily rate-limited upstream') || lower.includes('rate-limited upstream')) {
      return new OpenRouterError(
        'upstream-limit',
        'This free model is temporarily busy at the provider. It is not your daily free limit.',
      );
    }
    if (lower.includes('free') && (lower.includes('limit') || lower.includes('daily') || lower.includes('quota'))) {
      return new OpenRouterError(
        'free-limit',
        'This free model has reached its daily limit. Choose another model, or try again tomorrow.',
      );
    }
    return new OpenRouterError('rate-limit', 'OpenRouter asked the browser to slow down. Try again in a moment.');
  }
  return new OpenRouterError('provider', `OpenRouter returned an error (${status}). ${body.slice(0, 180)}`);
}

export function formatFreeLimitMessage(
  currentModel: string,
  models: { id: string; name: string; free?: boolean }[],
): string {
  const base =
    "This free model has reached its daily limit. OpenRouter's free daily request limit is shared across your whole account, so you can try again tomorrow or switch to a paid model.";
  const alternative = models.find(
    (model) =>
      model.id !== currentModel &&
      model.free === true &&
      !mentionsLlama(model.id, model.name || model.id),
  );
  if (!alternative) return base;
  return `${base} Another free model listed in Settings is ${alternative.name || alternative.id}.`;
}

function retryAfterMs(response: Response): number {
  const raw = response.headers.get('retry-after');
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, 20) * 1000;
  return 5000;
}

async function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => resolve(), ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new OpenRouterError('stopped', 'Stopped.'));
      },
      { once: true },
    );
  });
}

async function request(path: string, init: RequestInit, withAuth: boolean, signal?: AbortSignal): Promise<Response> {
  try {
    const response = await fetch(`${openRouterBase()}${path}`, {
      ...init,
      redirect: withAuth ? 'error' : init.redirect,
      headers: { ...headers(withAuth), ...(init.headers as Record<string, string> | undefined) },
      signal,
    });
    return response;
  } catch (error) {
    if (error instanceof OpenRouterError) throw error;
    if (signal?.aborted) throw new OpenRouterError('stopped', 'Stopped.');
    throw new OpenRouterError('offline', 'The browser could not reach OpenRouter. Check the internet connection.');
  }
}

export async function testKey(signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
  const response = await request('/api/v1/key', { method: 'GET' }, true, signal);
  if (!response.ok) {
    const err = mapStatus(response.status, await response.text());
    return { ok: false, message: err.message };
  }
  return { ok: true, message: 'The key works.' };
}

export async function keyCredit(signal?: AbortSignal): Promise<'none' | 'ok' | 'unknown'> {
  try {
    const response = await request('/api/v1/key', { method: 'GET' }, true, signal);
    if (!response.ok) return 'unknown';
    const json = (await response.json()) as { data?: { is_free_tier?: boolean; limit_remaining?: number | null } };
    if (json.data?.is_free_tier) return 'none';
    if (json.data?.limit_remaining === 0) return 'none';
    return 'ok';
  } catch {
    return 'unknown';
  }
}

function refuseLlama(model: string): void {
  if (mentionsLlama(model, model)) {
    throw new OpenRouterError('llama', 'Llama models are not used in Cordoval AI Browser.');
  }
}

export async function listChatModels(query = '', signal?: AbortSignal): Promise<ModelChoice[]> {
  const response = await request('/api/v1/models', { method: 'GET' }, false, signal);
  if (!response.ok) throw mapStatus(response.status, await response.text());
  const json = (await response.json()) as { data?: RawModel[] };
  return filterChatModels(json.data ?? [], false, query).map((model) => ({
    id: model.id as string,
    name: model.name || (model.id as string),
    free: isFreeModel(model),
  }));
}

export async function pickDefaultChatModel(preferFree = false, signal?: AbortSignal): Promise<string> {
  const response = await request('/api/v1/models', { method: 'GET' }, false, signal);
  if (!response.ok) throw mapStatus(response.status, await response.text());
  const json = (await response.json()) as { data?: RawModel[] };
  return chooseDefaultModel(filterChatModels(json.data ?? [], false), preferFree);
}

export async function ensureChatModelForAccount(signal?: AbortSignal): Promise<string> {
  const { getSettings, updateSettings } = await import('./store');
  const credit = await keyCredit(signal);
  let current = getSettings().chatModel;
  if (current.toLowerCase().includes('llama')) {
    updateSettings({ chatModel: '' });
    current = '';
  }
  const currentIsFree = current.endsWith(':free');
  if (current && (credit !== 'none' || currentIsFree)) return current;
  const chosen = await pickDefaultChatModel(credit === 'none', signal);
  if (chosen) updateSettings({ chatModel: chosen });
  return chosen || current;
}

export async function listSttModels(query = '', signal?: AbortSignal): Promise<ModelChoice[]> {
  const response = await request('/api/v1/audio/transcriptions/models', { method: 'GET' }, false, signal);
  if (!response.ok) throw mapStatus(response.status, await response.text());
  const json = (await response.json()) as { data?: { id?: string; name?: string }[] };
  return filterVoiceModels(json.data ?? [], query);
}

export async function listTtsModels(query = '', signal?: AbortSignal): Promise<VoiceModelChoice[]> {
  const response = await request('/api/v1/audio/speech/models', { method: 'GET' }, false, signal);
  if (!response.ok) throw mapStatus(response.status, await response.text());
  const json = (await response.json()) as {
    data?: {
      id?: string;
      name?: string;
      output_modalities?: { type?: string; supported_parameters?: { voice?: { values?: string[] }; response_format?: { values?: string[] } } }[];
    }[];
  };
  return filterVoiceModels(json.data ?? [], query).map((model) => {
    const raw = (json.data ?? []).find((item) => item.id === model.id);
    const speech = raw?.output_modalities?.find((item) => item.type === 'speech');
    const voices = speech?.supported_parameters?.voice?.values ?? [];
    const formats = speech?.supported_parameters?.response_format?.values ?? [];
    return { ...model, voices, formats };
  });
}

export { chooseSpeechFormat, speechMime };

export function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.from(Buffer.concat([header, pcm]));
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
  reasoning?: unknown;
  reasoning_details?: unknown;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatResult {
  message: ChatMessage;
  cost: CostRecord;
}

export async function chat(
  model: string,
  messages: ChatMessage[],
  tools: unknown[],
  signal: AbortSignal,
): Promise<ChatResult> {
  refuseLlama(model);
  let response: Response | null = null;
  let text = '';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    response = await request(
      '/api/v1/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({
          model,
          messages,
          tools,
          tool_choice: 'auto',
        }),
      },
      true,
      signal,
    );
    text = await response.text();
    if (response.ok) break;
    const mapped = mapStatus(response.status, text);
    if (mapped.code !== 'upstream-limit' || attempt === 3) {
      if (mapped.code === 'upstream-limit') {
        throw new OpenRouterError(
          'upstream-limit',
          'This free model is still busy at the provider. It is not your daily free limit. Choose another free model and try again.',
        );
      }
      throw mapped;
    }
    await waitForRetry(retryAfterMs(response), signal);
  }
  if (!response?.ok) throw mapStatus(response?.status || 500, text);
  const json = JSON.parse(text) as {
    choices?: { message?: ChatMessage }[];
    usage?: Record<string, unknown>;
  };
  const raw = json.choices?.[0]?.message;
  if (!raw) throw new OpenRouterError('provider', 'The model returned an empty reply.');
  const message: ChatMessage = {
    role: 'assistant',
    content: typeof raw.content === 'string' ? raw.content : null,
    tool_calls: raw.tool_calls,
  };
  return { message, cost: readCost(json.usage) };
}

export async function transcribe(
  model: string,
  audioBase64: string,
  format: string,
  signal: AbortSignal,
): Promise<{ text: string; cost: CostRecord }> {
  refuseLlama(model);
  const response = await request(
    '/api/v1/audio/transcriptions',
    {
      method: 'POST',
      body: JSON.stringify({
        model,
        input_audio: { data: audioBase64, format },
      }),
    },
    true,
    signal,
  );
  const text = await response.text();
  if (!response.ok) throw mapStatus(response.status, text, true);
  const json = JSON.parse(text) as { text?: string; usage?: Record<string, unknown> };
  return { text: json.text || '', cost: readCost(json.usage) };
}

export async function speak(
  model: string,
  input: string,
  voice: string,
  signal: AbortSignal,
  format = 'mp3',
): Promise<{ audio: Buffer; mime: string; cost: CostRecord }> {
  refuseLlama(model);
  const body: Record<string, string> = {
    model,
    input,
    response_format: format,
  };
  if (voice) body.voice = voice;
  const response = await request(
    '/api/v1/audio/speech',
    { method: 'POST', body: JSON.stringify(body) },
    true,
    signal,
  );
  if (!response.ok) throw mapStatus(response.status, await response.text(), true);
  let audio = Buffer.from(await response.arrayBuffer());
  if (format === 'pcm') audio = pcmToWav(audio);
  const headerCost = response.headers.get('x-usage-cost') || response.headers.get('x-openrouter-cost');
  const cost = headerCost && Number.isFinite(Number(headerCost))
    ? { known: true, usd: Number(headerCost), note: '' }
    : { known: false, usd: null, note: 'Speech cost was not available in the audio reply.' };
  return {
    audio,
    mime: speechMime(format),
    cost,
  };
}
