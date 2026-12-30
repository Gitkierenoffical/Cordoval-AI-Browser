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

function headers(withAuth: boolean): Record<string, string> {
  const result: Record<string, string> = {
    'Content-Type': 'application/json',
    'HTTP-Referer': 'https://cordoval.co.uk',
    'X-OpenRouter-Title': 'Cordoval AI Browser',
    'X-OpenRouter-App-Visibility': 'hidden',
  };
  if (withAuth) {
    const key = getKeyForMainProcess();
    if (!key) throw new OpenRouterError('no-key', 'Add an OpenRouter key in Settings before using the assistant.');
    result.Authorization = `Bearer ${key}`;
  }
  return result;
}

function mapStatus(status: number, body: string): OpenRouterError {
  if (status === 401 || status === 403) {
    return new OpenRouterError('bad-key', 'The OpenRouter key was refused. Check the key in Settings.');
  }
  if (status === 402) {
    return new OpenRouterError('no-credit', 'This OpenRouter account has no credit left.');
  }
  if (status === 429) {
    const lower = body.toLowerCase();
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

async function request(path: string, init: RequestInit, withAuth: boolean, signal?: AbortSignal): Promise<Response> {
  try {
    const response = await fetch(`${openRouterBase()}${path}`, {
      ...init,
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

export async function pickDefaultChatModel(): Promise<string> {
  const response = await request('/api/v1/models', { method: 'GET' }, false);
  if (!response.ok) throw mapStatus(response.status, await response.text());
  const json = (await response.json()) as { data?: RawModel[] };
  return chooseDefaultModel(filterChatModels(json.data ?? [], false));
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
  const response = await request(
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
  const text = await response.text();
  if (!response.ok) throw mapStatus(response.status, text);
  const json = JSON.parse(text) as {
    choices?: { message?: ChatMessage }[];
    usage?: Record<string, unknown>;
  };
  const message = json.choices?.[0]?.message;
  if (!message) throw new OpenRouterError('provider', 'The model returned an empty reply.');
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
  if (!response.ok) throw mapStatus(response.status, text);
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
  if (!response.ok) throw mapStatus(response.status, await response.text());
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
