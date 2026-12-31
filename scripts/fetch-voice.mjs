import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'vendor', 'voice');
const cache = join(root, 'vendor', 'cache');

const pins = {
  parakeet: {
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2',
    sha256: '32138e576b4f074155bb3c51f3a7c242c741948b5fce2c6e670cfbf43ccd4775',
    file: 'parakeet.tar.bz2',
  },
  kokoro: {
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-en-v0_19.tar.bz2',
    sha256: 'c9f0dd393615805b0bab050c340834d5e684e732aec91c0e860cd30e982c08bd',
    file: 'kokoro-int8.tar.bz2',
  },
  englishTn: {
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/english-tn.tar.bz2',
    sha256: 'd8155f6f4ce83840b740061691594beff9d2d6513e254c727022152457b8d3d0',
    file: 'english-tn.tar.bz2',
  },
  gbGold: {
    url: 'https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/gb_gold.json',
    sha256: '29e62f4b60261c88f7f3c2c7811ca3825978948090b72d2b27d565b729282f71',
    file: 'gb_gold.json',
  },
  gbSilver: {
    url: 'https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/gb_silver.json',
    sha256: '48131e2d92ccc41655f4543e87e0f938e71463eb5a54be7f0693bb712ebb6bce',
    file: 'gb_silver.json',
  },
  linux: {
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-linux-x64-shared.tar.bz2',
    sha256: '941e4d2617bd6cc7a57c0b5db13d1066cecaf1972c500e885bbfd754d441f4d0',
    file: 'sherpa-linux.tar.bz2',
  },
  win: {
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-win-x64-shared-MD-Release-lib.tar.bz2',
    sha256: '02b6a651f12fbddab0264a5cacc91a99507e591e0407de3c3a136495797bb838',
    file: 'sherpa-win-lib.tar.bz2',
  },
};

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

async function download(pin) {
  mkdirSync(cache, { recursive: true });
  const dest = join(cache, pin.file);
  if (existsSync(dest) && sha256(dest) === pin.sha256) return dest;
  const result = spawnSync('curl', ['-fL', '--retry', '4', '--retry-delay', '2', '-o', dest, pin.url], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Download failed for ${pin.file}`);
  const hash = sha256(dest);
  if (hash !== pin.sha256) {
    rmSync(dest, { force: true });
    throw new Error(`SHA-256 mismatch for ${pin.file}: ${hash}`);
  }
  return dest;
}

function extract(archive, dest) {
  mkdirSync(dest, { recursive: true });
  const result = spawnSync('tar', ['-xf', archive, '-C', dest], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Could not extract ${archive}`);
}

function phones(value, tokens) {
  const mapped = String(value).replaceAll('ᵊ', 'ə');
  const out = [];
  for (const ch of mapped) {
    if (ch === 'ˈ' || ch === 'ˌ' || tokens.has(ch)) out.push(ch);
    else return '';
  }
  return out.join(' ');
}

function buildLexicon(tokensPath, goldPath, silverPath, dest) {
  const tokens = new Set(
    readFileSync(tokensPath, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.split(/\s+/)[0]),
  );
  const lex = new Map();
  for (const path of [silverPath, goldPath]) {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    for (const [word, raw] of Object.entries(data)) {
      let value = raw;
      if (value && typeof value === 'object') value = value.DEFAULT || Object.values(value).find((item) => typeof item === 'string');
      if (typeof value !== 'string') continue;
      const key = word.toLowerCase();
      if (!/^[a-z]+(?:'[a-z]+)?$/.test(key)) continue;
      const phonemes = phones(value, tokens);
      if (phonemes) lex.set(key, phonemes);
    }
  }
  const lines = [...lex.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([word, phonemes]) => `${word} || ${phonemes}`);
  writeFileSync(dest, `${lines.join('\n')}\n`);
}

function copyRuntime(platform, unpacked) {
  const dest = join(vendor, platform);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(join(dest, 'lib'), { recursive: true });
  if (platform === 'linux') {
    const base = join(unpacked, 'sherpa-onnx-v2.0.4-linux-x64-shared');
    cpSync(join(base, 'lib', 'libsherpa-onnx-c-api.so'), join(dest, 'lib', 'libsherpa-onnx-c-api.so'));
    cpSync(join(base, 'lib', 'libonnxruntime.so'), join(dest, 'lib', 'libonnxruntime.so'));
    cpSync(join(base, 'include'), join(vendor, 'include'), { recursive: true });
  } else {
    const base = join(unpacked, 'sherpa-onnx-v2.0.4-win-x64-shared-MD-Release-lib');
    const libDir = existsSync(join(base, 'lib')) ? join(base, 'lib') : base;
    for (const name of ['sherpa-onnx-c-api.dll', 'onnxruntime.dll', 'onnxruntime_providers_shared.dll']) {
      const from = join(libDir, name);
      if (!existsSync(from)) throw new Error(`Windows voice runtime is missing ${name}`);
      cpSync(from, join(dest, name));
    }
    const importLib = join(libDir, 'sherpa-onnx-c-api.lib');
    if (!existsSync(importLib)) throw new Error('Windows voice runtime is missing sherpa-onnx-c-api.lib');
    cpSync(importLib, join(dest, 'lib', 'sherpa-onnx-c-api.lib'));
    if (!existsSync(join(vendor, 'include', 'sherpa-onnx', 'c-api', 'c-api.h'))) {
      throw new Error('Sherpa headers are missing. Fetch the Linux runtime first.');
    }
  }
}

function compile(platform) {
  const include = join(vendor, 'include');
  const source = join(root, 'native', 'voice-helper.cpp');
  if (platform === 'linux') {
    const out = join(vendor, 'linux', 'cordoval-voice');
    const result = spawnSync(
      'g++',
      ['-O2', '-std=c++17', source, '-I', include, '-L', join(vendor, 'linux', 'lib'), '-lsherpa-onnx-c-api', '-Wl,-rpath,$ORIGIN/lib', '-o', out],
      { stdio: 'inherit' },
    );
    if (result.status !== 0) throw new Error('Linux voice helper did not compile');
  } else {
    const out = join(vendor, 'win', 'cordoval-voice.exe');
    const result = spawnSync(
      'x86_64-w64-mingw32-g++',
      ['-O2', '-std=c++17', source, '-I', include, '-L', join(vendor, 'win', 'lib'), '-lsherpa-onnx-c-api', '-o', out],
      { stdio: 'inherit' },
    );
    if (result.status !== 0) throw new Error('Windows voice helper did not compile');
  }
}

const platforms = process.argv.includes('--win')
  ? ['linux', 'win']
  : process.argv.includes('--linux-only')
    ? ['linux']
    : [process.platform === 'win32' ? 'win' : 'linux'];

mkdirSync(vendor, { recursive: true });
const parakeetArchive = await download(pins.parakeet);
const kokoroArchive = await download(pins.kokoro);
const tnArchive = await download(pins.englishTn);
const gold = await download(pins.gbGold);
const silver = await download(pins.gbSilver);

const unpack = join(cache, 'unpack');
rmSync(unpack, { recursive: true, force: true });
extract(parakeetArchive, unpack);
extract(kokoroArchive, unpack);
extract(tnArchive, unpack);

const sharedModels = join(vendor, 'models');
rmSync(sharedModels, { recursive: true, force: true });
mkdirSync(join(sharedModels, 'parakeet'), { recursive: true });
mkdirSync(join(sharedModels, 'kokoro'), { recursive: true });
const parakeetSrc = join(unpack, 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8');
for (const name of ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'encoder.int8.weights', 'tokens.txt', 'ort.config']) {
  cpSync(join(parakeetSrc, name), join(sharedModels, 'parakeet', name));
}
const kokoroSrc = join(unpack, 'kokoro-int8-en-v0_19');
for (const name of ['model.int8.onnx', 'voices.bin', 'tokens.txt', 'LICENSE']) {
  cpSync(join(kokoroSrc, name), join(sharedModels, 'kokoro', name));
}
cpSync(join(unpack, 'english-tn', 'english_tn.fst'), join(sharedModels, 'english_tn.fst'));
buildLexicon(join(sharedModels, 'kokoro', 'tokens.txt'), gold, silver, join(sharedModels, 'lexicon-en-gb.txt'));

for (const platform of platforms) {
  const pin = platform === 'win' ? pins.win : pins.linux;
  const archive = await download(pin);
  const platformUnpack = join(cache, `unpack-${platform}`);
  rmSync(platformUnpack, { recursive: true, force: true });
  extract(archive, platformUnpack);
  copyRuntime(platform, platformUnpack);
  cpSync(sharedModels, join(vendor, platform), { recursive: true });
  compile(platform);
}

writeFileSync(join(vendor, 'READY'), `${platforms.join(',')}\n`);
console.log(`Voice files ready for ${platforms.join(', ')}`);
