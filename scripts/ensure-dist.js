// Build the React frontend if dist/ is missing (e.g. Render build command
// was only `npm install`). No-op when dist/index.html already exists.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexHtml = path.join(rootDir, 'dist', 'index.html');

if (!fs.existsSync(indexHtml)) {
  console.log('[ensure-dist] dist/index.html missing — building frontend…');
  const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  execFileSync(process.execPath, [viteBin, 'build'], { cwd: rootDir, stdio: 'inherit' });
  if (!fs.existsSync(indexHtml)) {
    console.error('[ensure-dist] build finished but dist/index.html still missing');
    process.exit(1);
  }
  console.log('[ensure-dist] frontend built OK');
}
