import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2] === 'win' ? 'win' : 'linux';
const dest = join(root, 'vendor', 'voice-pack');
rmSync(dest, { recursive: true, force: true });
cpSync(join(root, 'vendor', 'voice', platform), join(dest, platform), { recursive: true });
console.log(`Staged ${platform} voice files`);
