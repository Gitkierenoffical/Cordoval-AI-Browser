import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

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
});
