import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { importProjectTs } from './_load-ts.mjs';

const require = createRequire(import.meta.url);
const { shouldRelayToCloud } = require('../desktop/server-runner.cjs');
const { LocalStemServerManager, REQUIRED_PYTHON_PACKAGES } = require('../desktop/stem-manager.cjs');
const { isProductionEnvironment } = importProjectTs('src/lib/local-stem-config.ts');

describe('SonicForge Desktop Architecture & Security', () => {
  it('relays only secret-backed cloud API routes while keeping local Demucs & open discovery local', () => {
    assert.equal(shouldRelayToCloud('/api/music/generate'), true);
    assert.equal(shouldRelayToCloud('/api/sound-effects/generate'), true);
    assert.equal(shouldRelayToCloud('/api/lyrics/generate'), true);
    assert.equal(shouldRelayToCloud('/api/assistant/chat'), true);
    assert.equal(shouldRelayToCloud('/api/learning/courses'), true);
    assert.equal(shouldRelayToCloud('/api/health/ask'), true);
    assert.equal(shouldRelayToCloud('/api/maps/config'), true);

    // Must ALWAYS stay local in desktop runtime:
    assert.equal(shouldRelayToCloud('/api/stems/local/health'), false);
    assert.equal(shouldRelayToCloud('/api/stems/local/separate'), false);
    assert.equal(shouldRelayToCloud('/api/stems/local/status'), false);
    assert.equal(shouldRelayToCloud('/api/stems/local/cancel'), false);
    assert.equal(shouldRelayToCloud('/api/companion/recommend'), false);
    assert.equal(shouldRelayToCloud('/api/places/vocal-classes'), false);
    assert.equal(shouldRelayToCloud('/dashboard'), false);
  });

  it('allows loopback Demucs in desktop runtime while preserving strict Vercel production guard', () => {
    const prevVercel = process.env.VERCEL;
    const prevDesktop = process.env.SONICFORGE_DESKTOP;
    try {
      process.env.VERCEL = '1';
      delete process.env.SONICFORGE_DESKTOP;
      assert.equal(isProductionEnvironment(), true);

      process.env.SONICFORGE_DESKTOP = '1';
      assert.equal(isProductionEnvironment(), false);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevDesktop === undefined) delete process.env.SONICFORGE_DESKTOP;
      else process.env.SONICFORGE_DESKTOP = prevDesktop;
    }
  });

  it('configures LocalStemServerManager with user-writable storage paths and safe defaults', () => {
    const tmpUserData = path.join(os.tmpdir(), 'sonicforge-test-userdata');
    const mgr = new LocalStemServerManager({
      stemDir: path.resolve('local-stem-server'),
      userDataDir: tmpUserData,
      preferredPort: 8765,
    });
    const st = mgr.getState();
    assert.equal(st.status, 'stopped');
    assert.equal(st.port, 8765);
    assert.ok(mgr.storageDir.startsWith(tmpUserData));
    assert.ok(REQUIRED_PYTHON_PACKAGES.includes('demucs'));
    assert.ok(REQUIRED_PYTHON_PACKAGES.includes('fastapi'));
  });

  it('has generated SonicForge AI desktop icons in assets/', () => {
    assert.equal(fs.existsSync(path.resolve('assets/icon.png')), true);
    assert.equal(fs.existsSync(path.resolve('assets/icon.ico')), true);
    assert.equal(fs.existsSync(path.resolve('assets/tray-icon.png')), true);
  });
});
