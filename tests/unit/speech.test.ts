import { describe, expect, it } from 'vitest';
import {
  cleanMarkdownForSpeech,
  KOKORO_AMERICAN_VOICES,
  KOKORO_BRITISH_VOICES,
  KOKORO_DEFAULT_VOICE,
  KOKORO_VOICES,
  kokoroSpeakerId,
  prepareKokoroText,
  splitIntoSentences,
  VadTracker,
  VAD_BARGE_IN_MS,
  VAD_END_SILENCE_MS,
  VAD_MAX_UTTERANCE_MS,
  VAD_SPEECH_FRAMES,
} from '../../src/shared/logic/speech';

describe('Markdown cleaning for speech', () => {
  it('strips headings, emphasis, links, code and list markers', () => {
    const input = '## Title\n\n**Bold** and *italic* with [a link](https://example.com) and `code`.\n\n- One\n- Two';
    expect(cleanMarkdownForSpeech(input)).toBe('Title Bold and italic with a link and code. One Two');
  });

  it('keeps decimals and ordinary punctuation intact', () => {
    expect(cleanMarkdownForSpeech('It costs 3.14 pounds, e.g. for one item.')).toBe(
      'It costs 3.14 pounds, e.g. for one item.',
    );
  });
});

describe('sentence splitting', () => {
  it('splits sentences while keeping decimals and common abbreviations together', () => {
    const input =
      'Dr. Smith paid 3.14 pounds. Mr. Jones arrived! Is Mrs. Brown here? She works at St. Mary.';
    expect(splitIntoSentences(input)).toEqual([
      'Dr. Smith paid 3.14 pounds.',
      'Mr. Jones arrived!',
      'Is Mrs. Brown here?',
      'She works at St. Mary.',
    ]);
  });

  it('cleans Markdown before splitting and keeps closing quotes', () => {
    const input = '**Hello** world. She said "Ready." Then [left](https://example.com).';
    expect(splitIntoSentences(input)).toEqual([
      'Hello world.',
      'She said "Ready."',
      'Then left.',
    ]);
  });

  it('returns an empty list for empty text', () => {
    expect(splitIntoSentences('   ')).toEqual([]);
  });
});

describe('Kokoro out-of-vocabulary fallback', () => {
  const lexicon = new Set([
    'hello',
    'world',
    'items',
    'cordoval',
    'open',
    'router',
    'git',
    'hub',
    'self',
    'hosted',
    'play',
    'ing',
    'super',
    'cat',
    'a',
    'p',
    'i',
  ]);

  it('leaves known words, punctuation and numbers unchanged', () => {
    expect(prepareKokoroText('Hello, Cordoval! 42 items.', lexicon)).toBe(
      'Hello, Cordoval! 42 items.',
    );
  });

  it('splits CamelCase, hyphenated and underscored words into known parts', () => {
    expect(prepareKokoroText('OpenRouter GitHub self_hosted self-hosted', lexicon)).toBe(
      'Open Router Git Hub self hosted self hosted',
    );
  });

  it('spells out acronyms and words with no vowels', () => {
    expect(prepareKokoroText('API HTTP rhythm', lexicon)).toBe('A P I H T T P r h y t h m');
  });

  it('uses the stem when a common suffix is not known', () => {
    expect(prepareKokoroText('playful', lexicon)).toBe('play');
    expect(prepareKokoroText('playing', lexicon)).toBe('play ing');
  });

  it('segments unknown words into known chunks and single letters without dropping text', () => {
    expect(prepareKokoroText('supercat', lexicon)).toBe('super cat');
    const result = prepareKokoroText('supercatz', lexicon);
    expect(result).toBe('super cat z');
    expect(result.replace(/ /g, '')).toBe('supercatz');
  });
});

describe('Voice activity detection', () => {
  it('detects speech start after consecutive frames above the speech threshold', () => {
    const vad = new VadTracker();
    expect(vad.step(0.03, 0)).toBe('none');
    expect(vad.step(0.03, 50)).toBe('speech-start');
    expect(vad.isSpeaking).toBe(true);
    expect(VAD_SPEECH_FRAMES).toBe(2);
  });

  it('does not start on silence or one short burst', () => {
    const vad = new VadTracker();
    expect(vad.step(0.005, 0)).toBe('none');
    expect(vad.step(0.005, 50)).toBe('none');
    expect(vad.step(0.05, 100)).toBe('none');
    expect(vad.step(0.005, 150)).toBe('none');
    expect(vad.isSpeaking).toBe(false);
  });

  it('ends an utterance after sustained silence', () => {
    const vad = new VadTracker();
    vad.step(0.03, 0);
    expect(vad.step(0.03, 50)).toBe('speech-start');
    expect(vad.step(0.01, 100)).toBe('none');
    expect(vad.step(0.01, 50 + VAD_END_SILENCE_MS - 1)).toBe('none');
    expect(vad.step(0.01, 50 + VAD_END_SILENCE_MS)).toBe('speech-end');
    expect(vad.lastEndReason).toBe('silence');
    expect(vad.isSpeaking).toBe(false);
  });

  it('keeps listening while low level speech continues above the silence threshold', () => {
    const vad = new VadTracker();
    vad.step(0.03, 0);
    expect(vad.step(0.03, 50)).toBe('speech-start');
    expect(vad.step(0.02, 1000)).toBe('none');
    expect(vad.step(0.02, 2000)).toBe('none');
    expect(vad.step(0.005, 2600)).toBe('none');
    expect(vad.step(0.005, 2000 + VAD_END_SILENCE_MS)).toBe('speech-end');
  });

  it('ends an utterance when the maximum duration is reached', () => {
    const vad = new VadTracker();
    vad.step(0.03, 0);
    expect(vad.step(0.03, 50)).toBe('speech-start');
    expect(vad.step(0.03, 50 + VAD_MAX_UTTERANCE_MS - 1)).toBe('none');
    expect(vad.step(0.03, 50 + VAD_MAX_UTTERANCE_MS)).toBe('speech-end');
    expect(vad.lastEndReason).toBe('max-duration');
  });

  it('detects barge-in with a higher sustained threshold', () => {
    const quiet = new VadTracker();
    quiet.startUtterance(0);
    expect(quiet.step(0.05, 0)).toBe('none');
    expect(quiet.step(0.05, 50)).toBe('none');
    expect(quiet.step(0.05, 100)).toBe('none');
    expect(quiet.step(0.05, 150)).toBe('none');

    const loud = new VadTracker();
    loud.startUtterance(0);
    expect(loud.step(0.08, 0)).toBe('none');
    expect(loud.step(0.08, 50)).toBe('none');
    expect(loud.step(0.08, 100)).toBe('none');
    expect(loud.step(0.08, VAD_BARGE_IN_MS)).toBe('barge-in');
  });

  it('does not fire barge-in for a brief loud click', () => {
    const vad = new VadTracker();
    vad.startUtterance(0);
    expect(vad.step(0.09, 0)).toBe('none');
    expect(vad.step(0.09, 50)).toBe('none');
    expect(vad.step(0.01, 100)).toBe('none');
    expect(vad.step(0.09, 150)).toBe('none');
  });
});

describe('Kokoro v1.0 voices', () => {
  it('provides the curated British and American voices with speaker ids', () => {
    expect(KOKORO_DEFAULT_VOICE).toBe('bf_emma');
    expect(KOKORO_VOICES).toHaveLength(17);
    expect(KOKORO_BRITISH_VOICES.map((voice) => voice.id)).toEqual([
      'bf_emma',
      'bf_alice',
      'bf_isabella',
      'bf_lily',
      'bm_daniel',
      'bm_fable',
      'bm_george',
      'bm_lewis',
    ]);
    expect(KOKORO_AMERICAN_VOICES.map((voice) => voice.id)).toEqual([
      'af_heart',
      'af_bella',
      'af_nova',
      'af_sarah',
      'af_sky',
      'am_adam',
      'am_eric',
      'am_liam',
      'am_michael',
    ]);
    expect(KOKORO_VOICES.find((voice) => voice.id === 'bf_emma')).toMatchObject({
      name: 'Emma (British, female)',
      speakerId: 21,
    });
    expect(KOKORO_VOICES.find((voice) => voice.id === 'bm_george')?.speakerId).toBe(26);
    expect(KOKORO_VOICES.find((voice) => voice.id === 'af_heart')?.speakerId).toBe(3);
    expect(KOKORO_VOICES.find((voice) => voice.id === 'am_michael')?.speakerId).toBe(16);
  });

  it('maps voice ids to speaker ids and falls back to bf_emma', () => {
    expect(kokoroSpeakerId('bf_alice')).toBe(20);
    expect(kokoroSpeakerId('af_bella')).toBe(2);
    expect(kokoroSpeakerId('am_liam')).toBe(15);
    expect(kokoroSpeakerId()).toBe(21);
    expect(kokoroSpeakerId('missing')).toBe(21);
  });
});
