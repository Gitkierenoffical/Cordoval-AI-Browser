import { describe, expect, it } from 'vitest';
import { filterChatModels, filterVoiceModels, mentionsLlama } from '../../src/shared/logic/models';

describe('model filter', () => {
  const models = [
    { id: 'openai/gpt-4o-mini', name: 'GPT-4o mini', supported_parameters: ['tools'], architecture: { input_modalities: ['text'] } },
    { id: 'meta/llama-3', name: 'Llama 3', supported_parameters: ['tools'], architecture: { input_modalities: ['text'] } },
    { id: 'someone/coder', name: 'Friendly Llama helper', supported_parameters: ['tools'] },
    { id: 'plain/model', name: 'Plain', supported_parameters: ['temperature'] },
    { id: 'vision/tool', name: 'Vision', supported_parameters: ['tools'], architecture: { input_modalities: ['text', 'image'] } },
  ];

  it('keeps tool models and drops models without tools', () => {
    const ids = filterChatModels(models, false).map((model) => model.id);
    expect(ids).toContain('openai/gpt-4o-mini');
    expect(ids).not.toContain('plain/model');
  });

  it('drops Llama models from id or name, including search', () => {
    expect(mentionsLlama('meta/llama-3', 'Llama 3')).toBe(true);
    const ids = filterChatModels(models, false).map((model) => model.id);
    expect(ids).not.toContain('meta/llama-3');
    expect(ids).not.toContain('someone/coder');
    expect(filterChatModels(models, false, 'llama')).toEqual([]);
    expect(filterVoiceModels([{ id: 'x/llama-tts', name: 'Voice' }])).toEqual([]);
  });

  it('requires image input when screenshots are used', () => {
    const ids = filterChatModels(models, true).map((model) => model.id);
    expect(ids).toEqual(['vision/tool']);
  });
});
