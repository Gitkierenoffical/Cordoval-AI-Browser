import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('free model limit wording', () => {
  it('keeps a clear daily free limit message in the OpenRouter client', () => {
    const source = readFileSync(new URL('../../src/main/openrouter.ts', import.meta.url), 'utf8');
    expect(source).toContain('This free model has reached its daily limit');
  });
});
