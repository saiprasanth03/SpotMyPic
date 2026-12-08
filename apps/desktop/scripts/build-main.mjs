import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopRoot = path.resolve(__dirname, '..');

await build({
  entryPoints: [path.join(desktopRoot, 'src/main/index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(desktopRoot, 'dist/main/index.cjs'),
  external: ['electron', 'sharp', 'ffmpeg-static', 'ffprobe-static'],
  sourcemap: true,
});

console.log('Bundled apps/desktop/dist/main/index.cjs cleanly');
