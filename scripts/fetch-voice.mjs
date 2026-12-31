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
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_0.tar.bz2',
    sha256: '554078e536e7f426be00f3bda601307dbc26b3baa3607af962abe61fe167c25c',
    file: 'kokoro-multi-lang-v1_0.tar.bz2',
  },
  englishTn: {
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/english-tn.tar.bz2',
    sha256: 'd8155f6f4ce83840b740061691594beff9d2d6513e254c727022152457b8d3d0',
    file: 'english-tn.tar.bz2',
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
const kokoroSrc = join(unpack, 'kokoro-multi-lang-v1_0');
for (const name of ['model.onnx', 'voices.bin', 'tokens.txt', 'LICENSE', 'lexicon-gb-en.txt', 'lexicon-us-en.txt']) {
  cpSync(join(kokoroSrc, name), join(sharedModels, 'kokoro', name));
}

const customLexicon = {
  'lexicon-gb-en.txt': [
    'cordoval k ˈ ɔ ː d Q v ᵊ l',
    'openrouter ˈ Q p ə n ɹ ˈ u ː t ə',
    'github ɡ ˈ ɪ t h ʌ b',
    'opencode ˈ Q p ə n k ˈ Q d',
    'appimage ˈ æ p ˈ ɪ m ɪ ʤ',
    'kokoro k ˈ Q k ə ɹ Q',
    'parakeet p ˈ æ ɹ ə k i ː t',
  ],
  'lexicon-us-en.txt': [
    'cordoval k ˈ ɔ ɹ d O v ᵊ l',
    'openrouter ˈ O p ə n ɹ ˈ W t ə ɹ',
    'github ɡ ˈ ɪ t h ʌ b',
    'opencode ˈ O p ə n k ˈ O d',
    'appimage ˈ æ p ˈ ɪ m ɪ ʤ',
    'kokoro k ˈ O k ə ɹ O',
    'parakeet p ˈ ɛ ɹ ə k i ː t',
  ],
};

function addCustomLexiconEntries(file, entries) {
  const path = join(sharedModels, 'kokoro', file);
  const overrides = new Map(entries.map((line) => [line.split(/\s+/, 1)[0].toLowerCase(), line]));
  const kept = readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => {
      const word = line.trim().split(/\s+/, 1)[0].toLowerCase();
      return word && !overrides.has(word);
    });
  kept.push(...overrides.values());
  writeFileSync(path, `${kept.join('\n')}\n`);
}

for (const [file, entries] of Object.entries(customLexicon)) {
  addCustomLexiconEntries(file, entries);
}
cpSync(join(unpack, 'english-tn', 'english_tn.fst'), join(sharedModels, 'english_tn.fst'));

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
