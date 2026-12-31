import { describe, expect, it } from 'vitest';
import {
  cleanMarkdownForSpeech,
  KOKORO_AMERICAN_VOICES,
  KOKORO_BRITISH_VOICES,
  KOKORO_DEFAULT_VOICE,
  KOKORO_VOICES,
  kokoroSpeakerId,
  splitIntoSentences,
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
