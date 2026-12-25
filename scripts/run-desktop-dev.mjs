/**
 * Launches Next.js dev server (if port 3000 is not already serving) and Electron in dev mode.
 */

import { spawn } from 'node:child_process';

const DEV_PORT = Number(process.env.PORT || 3000);
const DEV_URL = `http://localhost:${DEV_PORT}`;

async function isServerUp(url) {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.status > 0;
  } catch {
    return false;
  }
}

async function main() {
  let nextProc = null;
  const alreadyUp = await isServerUp(DEV_URL);

  if (!alreadyUp) {
    console.log(`[desktop:dev] Starting Next.js dev server on ${DEV_URL}...`);
    nextProc = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['next', 'dev', '-p', String(DEV_PORT)], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    for (let i = 0; i < 60; i++) {
      if (await isServerUp(DEV_URL)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  } else {
    console.log(`[desktop:dev] Reusing active Next.js server on ${DEV_URL}.`);
  }

  console.log('[desktop:dev] Launching Electron...');
  const cleanEnv = {
    ...process.env,
    SONICFORGE_DESKTOP_DEV: '1',
    SONICFORGE_DESKTOP_DEV_URL: DEV_URL,
  };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const electronProc = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['electron', '.'],
    {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: cleanEnv,
    }
  );

  electronProc.on('exit', (code) => {
    if (nextProc) {
      try {
        nextProc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[desktop:dev] Error:', err);
  process.exit(1);
});
