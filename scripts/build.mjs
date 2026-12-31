import { spawnSync } from 'node:child_process';
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const voice = spawnSync(process.execPath, [join(root, 'scripts', 'fetch-voice.mjs')], { stdio: 'inherit', cwd: root });
if (voice.status !== 0) process.exit(voice.status ?? 1);
const dist = join(root, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'main'), { recursive: true });
mkdirSync(join(dist, 'preload'), { recursive: true });
mkdirSync(join(dist, 'renderer'), { recursive: true });

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info',
};

await esbuild.build({
  ...shared,
  entryPoints: [join(root, 'src/main/index.ts')],
  outfile: join(dist, 'main/index.js'),
  external: ['electron'],
  format: 'cjs',
});

await esbuild.build({
  ...shared,
  entryPoints: [join(root, 'src/preload/chrome.ts'), join(root, 'src/preload/overlay.ts')],
  outdir: join(dist, 'preload'),
  external: ['electron'],
  format: 'cjs',
});

await esbuild.build({
  bundle: true,
  platform: 'browser',
  target: 'chrome120',
  sourcemap: true,
  logLevel: 'info',
  entryPoints: [
    join(root, 'src/renderer/app.ts'),
    join(root, 'src/renderer/overlay.ts'),
    join(root, 'src/renderer/newtab.ts'),
  ],
  outdir: join(dist, 'renderer'),
  format: 'iife',
});

for (const file of ['index.html', 'overlay.html', 'newtab.html', 'styles.css']) {
  cpSync(join(root, 'src/renderer', file), join(dist, 'renderer', file));
}

cpSync(join(root, 'assets'), join(dist, 'assets'), { recursive: true });
console.log('Build complete');
