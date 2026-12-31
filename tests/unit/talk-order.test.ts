import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('hold-to-talk start order', () => {
  it('starts audio capture before microphone state and voice preparation calls', () => {
    const source = readFileSync(new URL('../../src/renderer/app.ts', import.meta.url), 'utf8');
    const start = source.indexOf('async function startTalk');
    const end = source.indexOf('async function stopTalk');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    const capture = body.indexOf('createScriptProcessor');
    const mic = body.indexOf("api.invoke('mic:set'");
    const prepare = body.indexOf("api.invoke('voice:prepare'");
    expect(capture).toBeGreaterThanOrEqual(0);
    expect(mic).toBeGreaterThan(capture);
    expect(prepare).toBeGreaterThan(capture);
  });
});
