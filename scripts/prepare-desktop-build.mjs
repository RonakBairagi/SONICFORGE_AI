/**
 * Prepares the clean, secret-free desktop distribution payload in `desktop-dist/`:
 *  1. Builds Next.js in standalone mode (`SONICFORGE_DESKTOP_BUILD=1`).
 *  2. Copies `.next/standalone` + `.next/static` into `desktop-dist/standalone/`.
 *  3. Copies clean `local-stem-server/` runtime scripts (excluding venv, storage, caches).
 *  4. Strips and verifies ZERO `.env*` secret files exist anywhere inside `desktop-dist/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'desktop-dist');
const STANDALONE_SRC = path.join(ROOT, '.next', 'standalone');
const STATIC_SRC = path.join(ROOT, '.next', 'static');
const STANDALONE_DEST = path.join(DIST_DIR, 'standalone');
const STEM_SRC = path.join(ROOT, 'local-stem-server');
const STEM_DEST = path.join(DIST_DIR, 'local-stem-server');

function copyDirClean(src, dest, skipNames = new Set()) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (skipNames.has(entry.name)) continue;
    if (entry.name.startsWith('.env')) continue;
    const sPath = path.join(src, entry.name);
    const dPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirClean(sPath, dPath, skipNames);
    } else if (entry.isFile()) {
      fs.copyFileSync(sPath, dPath);
    }
  }
}

console.log('[desktop:prepare] Building Next.js standalone runtime...');
execSync('npx next build', {
  stdio: 'inherit',
  env: {
    ...process.env,
    SONICFORGE_DESKTOP_BUILD: '1',
  },
});

if (!fs.existsSync(path.join(STANDALONE_SRC, 'server.js'))) {
  throw new Error('Expected .next/standalone/server.js was not generated.');
}

console.log('[desktop:prepare] Staging standalone + static assets into desktop-dist/ ...');
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

// Skip repo developer directories if traced unnecessarily; keep node_modules and .next cleanly
const skipTop = new Set([
  'desktop-dist',
  'release-builds',
  'local-stem-server',
  'desktop',
  'tests',
  'docs',
  '.git',
]);
copyDirClean(STANDALONE_SRC, STANDALONE_DEST, skipTop);

// Next.js standalone requires .next/static copied into standalone/.next/static
copyDirClean(STATIC_SRC, path.join(STANDALONE_DEST, '.next', 'static'));

if (fs.existsSync(path.join(ROOT, 'public'))) {
  copyDirClean(path.join(ROOT, 'public'), path.join(STANDALONE_DEST, 'public'));
}

// Copy clean local-stem-server files (never bundle user venv, storage, __pycache__, or model weights)
console.log('[desktop:prepare] Staging local-stem-server scripts...');
fs.mkdirSync(STEM_DEST, { recursive: true });
for (const file of ['server.py', 'requirements.txt', 'README.md', 'start.bat', 'start.ps1', 'Dockerfile']) {
  const srcFile = path.join(STEM_SRC, file);
  if (fs.existsSync(srcFile)) {
    fs.copyFileSync(srcFile, path.join(STEM_DEST, file));
  }
}

// Verify zero .env* files leaked into staged payload
function assertNoEnvFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('.env')) {
      throw new Error(`Security check failed: .env file found in staged payload (${full})`);
    }
    if (entry.isDirectory()) assertNoEnvFiles(full);
  }
}
assertNoEnvFiles(DIST_DIR);

console.log('[desktop:prepare] Staging complete and verified secret-free.');
