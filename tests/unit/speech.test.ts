import { describe, expect, it } from 'vitest';
import {
  AudioPreRollBuffer,
  cleanMarkdownForSpeech,
  encodePcmToWav,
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

  it('keeps words such as Wikipedia, BBC and tomorrow\'s in a speakable form', () => {
    const spokenLexicon = new Set(['wiki', 'pedi', 'tomorrow', "'s", 'b', 'c']);
    expect(prepareKokoroText("Wikipedia BBC tomorrow's", spokenLexicon)).toBe(
      "wiki pedi a B B C tomorrow 's",
    );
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


function readWavInfo(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const text = (offset: number, length: number) => {
    let value = '';
    for (let i = 0; i < length; i += 1) value += String.fromCharCode(view.getUint8(offset + i));
    return value;
  };
  return {
    riff: text(0, 4),
    wave: text(8, 4),
    fmt: text(12, 4),
    channels: view.getUint16(22, true),
    sampleRate: view.getUint32(24, true),
    byteRate: view.getUint32(28, true),
    blockAlign: view.getUint16(32, true),
    bits: view.getUint16(34, true),
    dataId: text(36, 4),
    dataBytes: view.getUint32(40, true),
    riffSize: view.getUint32(4, true),
  };
}

function wavRms(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  let sum = 0;
  let count = 0;
  for (let i = 44; i + 1 < buffer.byteLength; i += 2) {
    const value = view.getInt16(i, true) / 32768;
    sum += value * value;
    count += 1;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

function sineWave(sampleRate: number, seconds: number, frequency = 440): Float32Array {
  const length = Math.round(sampleRate * seconds);
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 0.5;
  }
  return samples;
}

describe('Audio pre-roll buffer', () => {
  it('keeps only the configured duration and drains samples in order', () => {
    const buffer = new AudioPreRollBuffer(100, 100);
    buffer.push(new Float32Array([0, 1, 2, 3, 4]));
    buffer.push(new Float32Array([5, 6, 7, 8, 9]));
    expect(buffer.sampleCount).toBe(10);
    buffer.push(new Float32Array([10, 11, 12, 13, 14]));
    expect(buffer.sampleCount).toBe(10);
    const drained = buffer.drain();
    expect(drained).toHaveLength(2);
    expect(Array.from(drained[0])).toEqual([5, 6, 7, 8, 9]);
    expect(Array.from(drained[1])).toEqual([10, 11, 12, 13, 14]);
    expect(buffer.sampleCount).toBe(0);
    expect(buffer.drain()).toEqual([]);
  });

  it('trims oversized chunks to their newest samples and clears on demand', () => {
    const buffer = new AudioPreRollBuffer(100, 100);
    const oversized = new Float32Array(25);
    for (let i = 0; i < oversized.length; i += 1) oversized[i] = i;
    buffer.push(oversized);
    expect(buffer.sampleCount).toBe(10);
    expect(Array.from(buffer.drain()[0])).toEqual([15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
    buffer.push(new Float32Array([1, 2, 3]));
    buffer.clear();
    expect(buffer.sampleCount).toBe(0);
    expect(buffer.drain()).toEqual([]);
  });
});

describe('PCM to WAV encoding', () => {
  it('encodes 48kHz PCM into 16kHz 16-bit mono WAV with accurate duration', () => {
    const wav = encodePcmToWav([sineWave(48000, 1)], 48000);
    const info = readWavInfo(wav);
    expect(info.riff).toBe('RIFF');
    expect(info.wave).toBe('WAVE');
    expect(info.fmt).toBe('fmt ');
    expect(info.dataId).toBe('data');
    expect(info.channels).toBe(1);
    expect(info.sampleRate).toBe(16000);
    expect(info.bits).toBe(16);
    expect(info.blockAlign).toBe(2);
    expect(info.byteRate).toBe(32000);
    expect(info.dataBytes).toBe(16000 * 2);
    expect(info.riffSize).toBe(36 + info.dataBytes);
    expect(wav.byteLength).toBe(44 + info.dataBytes);
    expect(info.dataBytes / info.byteRate).toBeCloseTo(1, 3);
    expect(wavRms(wav)).toBeGreaterThan(0.1);
  });

  it('encodes 16kHz PCM without changing the duration and keeps a non-silent signal', () => {
    const wav = encodePcmToWav([sineWave(16000, 0.5)], 16000);
    const info = readWavInfo(wav);
    expect(info.sampleRate).toBe(16000);
    expect(info.dataBytes).toBe(8000 * 2);
    expect(wav.byteLength).toBe(44 + 16000);
    expect(info.dataBytes / info.byteRate).toBeCloseTo(0.5, 3);
    expect(wavRms(wav)).toBeGreaterThan(0.1);
  });

  it('filters high frequencies before downsampling so speech is not distorted by aliasing', () => {
    const wav = encodePcmToWav([sineWave(48000, 0.5, 20000)], 48000, 16000);
    expect(readWavInfo(wav).sampleRate).toBe(16000);
    expect(wavRms(wav)).toBeLessThan(0.05);
    const speech = encodePcmToWav([sineWave(48000, 0.5, 1000)], 48000, 16000);
    expect(wavRms(speech)).toBeGreaterThan(0.25);
  });
});
