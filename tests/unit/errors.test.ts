import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { formatFreeLimitMessage } from '../../src/main/openrouter';

describe('free model limit wording', () => {
  it('keeps a clear daily free limit message in the OpenRouter client', () => {
    const source = readFileSync(new URL('../../src/main/openrouter.ts', import.meta.url), 'utf8');
    expect(source).toContain('This free model has reached its daily limit');
  });

  it('explains missing audio credit and upstream free-model limits', () => {
    const source = readFileSync(new URL('../../src/main/openrouter.ts', import.meta.url), 'utf8');
    expect(source).toContain('at least $0.50 of credit');
    expect(source).toContain('upstream_provider_shared_pool');
    expect(source).toContain('not your daily free limit');
  });

  it('explains the account-wide daily limit and suggests another non-Llama free model', () => {
    const message = formatFreeLimitMessage('example/helper:free', [
      { id: 'example/helper:free', name: 'Example helper (free)', free: true },
      { id: 'meta/llama-3:free', name: 'Llama free', free: true },
      { id: 'google/gemma-4-31b-it:free', name: 'Gemma free', free: true },
    ]);
    expect(message).toContain('This free model has reached its daily limit.');
    expect(message).toContain('account');
    expect(message).toContain('Gemma free');
    expect(message).not.toContain('Llama free');
  });

  it('works cleanly when no other free model is available', () => {
    const message = formatFreeLimitMessage('example/helper:free', [
      { id: 'example/helper:free', name: 'Example helper (free)', free: true },
      { id: 'meta/llama-3:free', name: 'Llama free', free: true },
      { id: 'anthropic/claude-sonnet-5.6', name: 'Claude Sonnet 5.6', free: false },
    ]);
    expect(message).toContain('This free model has reached its daily limit.');
    expect(message).toContain('account');
    expect(message).not.toContain('Another free model listed in Settings');
  });
});
