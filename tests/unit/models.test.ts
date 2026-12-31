import { describe, expect, it } from 'vitest';
import { chooseDefaultModel, filterChatModels, filterVoiceModels, isFreeModel, mentionsLlama } from '../../src/shared/logic/models';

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

  it('marks free models and chooses a current undated default', () => {
    expect(isFreeModel({ id: 'google/gemma-4-31b-it:free', name: 'Gemma', pricing: { prompt: '0', completion: '0' } })).toBe(true);
    expect(isFreeModel({ id: 'openai/gpt-4o-mini', name: 'GPT', pricing: { prompt: '0.1', completion: '0.2' } })).toBe(false);
    const chosen = chooseDefaultModel([
      { id: 'deepseek/deepseek-v4.1-flash-1214', name: 'Dated', created: 99, supported_parameters: ['tools'] },
      { id: 'anthropic/claude-sonnet-5.6:batch', name: 'Batch', created: 98, supported_parameters: ['tools'] },
      { id: 'meta/llama-4', name: 'Llama', created: 97, supported_parameters: ['tools'] },
      { id: 'anthropic/claude-sonnet-5.6', name: 'Claude Sonnet 5.6', created: 50, supported_parameters: ['tools'] },
      { id: 'other/newer', name: 'Newer', created: 80, supported_parameters: ['tools'] },
    ]);
    expect(chosen).toBe('anthropic/claude-sonnet-5.6');
  });

  it('chooses a free tool model when the account has no credit', () => {
    const chosen = chooseDefaultModel(
      [
        { id: 'openai/gpt-4o-mini', name: 'GPT-4o mini', supported_parameters: ['tools'], created: 99 },
        { id: 'google/gemma-4-31b-it:free', name: 'Gemma free', supported_parameters: ['tools'], created: 10 },
      ],
      true,
    );
    expect(chosen).toBe('google/gemma-4-31b-it:free');
  });
});
