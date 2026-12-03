import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importProjectTs } from './_load-ts.mjs';

const {
  getSpeechProviderStatus,
  mapSpeechLanguageToIso,
  normalizeVoiceTranscript,
  isDuplicateTranscript,
  transcribeAudioBuffer,
} = importProjectTs('src/lib/companion/speech-adapter.ts');
const {
  parseLrcTimestampedLyrics,
  buildLyricsResultFromText,
} = importProjectTs('src/lib/companion/lyrics-lookup.ts');
const {
  createPairingSession,
  getPairingSession,
  subscribeToPairing,
  updatePairingState,
  disconnectPairingSession,
  detectLocalLanCandidates,
  verifySessionAccess,
} = importProjectTs('src/lib/sonicpod/pairing-store.ts');
const {
  summarizeMediaDevices,
  shouldAcceptPttMediaKey,
} = importProjectTs('src/lib/sonicpod/device-utils.ts');

describe('Voice STT Adapter, Lyrics Verification & SonicPod Pairing', () => {
  it('normalizes voice transcripts and guards duplicate submissions within 2.5s window', () => {
    assert.equal(
      normalizeVoiceTranscript('  Recommend   Bengali songs   by Arijit Singh  ? '),
      'Recommend Bengali songs by Arijit Singh?'
    );
    assert.equal(isDuplicateTranscript('Play Mon Majhi Re', 'play mon majhi re', 900), true);
    assert.equal(isDuplicateTranscript('Play Mon Majhi Re', 'play mon majhi re', 3200), false);
    assert.equal(mapSpeechLanguageToIso('bn-IN'), 'bn');
    assert.equal(mapSpeechLanguageToIso('hi-IN'), 'hi');
    assert.equal(mapSpeechLanguageToIso('en-IN'), 'en');
    assert.equal(mapSpeechLanguageToIso('auto'), undefined);
  });

  it('reports 503 STT_NOT_CONFIGURED honestly when optional STT keys are absent', async () => {
    const prevGroq = process.env.GROQ_API_KEY;
    const prevOpenai = process.env.OPENAI_API_KEY;
    const prevDeepgram = process.env.DEEPGRAM_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.DEEPGRAM_API_KEY;

    try {
      const status = getSpeechProviderStatus();
      assert.equal(status.configured, false);
      assert.equal(status.activeProvider, null);

      const res = await transcribeAudioBuffer({
        buffer: Buffer.from('fake-webm-bytes'),
        mimeType: 'audio/webm',
        fileName: 'sample.webm',
        languageHint: 'bn-IN',
      });
      assert.equal(res.ok, false);
      assert.equal(res.status, 503);
      assert.equal(res.errorCode, 'STT_NOT_CONFIGURED');
    } finally {
      if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
      if (prevOpenai !== undefined) process.env.OPENAI_API_KEY = prevOpenai;
      if (prevDeepgram !== undefined) process.env.DEEPGRAM_API_KEY = prevDeepgram;
    }
  });

  it('parses LRC timestamps accurately and refuses false sync claims on 30s preview clips', () => {
    const lrc = '[00:05.20] Mon majhi re\n[00:12.50] Tumi kothay';
    const lines = parseLrcTimestampedLyrics(lrc);
    assert.equal(lines.length, 2);
    assert.equal(lines[0].timeMs, 5200);
    assert.equal(lines[1].timeMs, 12500);

    const previewResult = buildLyricsResultFromText({
      trackName: 'Mon Majhi Re',
      artistName: 'Arijit Singh',
      syncedLyrics: lrc,
      source: 'lrclib',
      isPreview: true,
    });
    assert.equal(previewResult.found, true);
    assert.equal(previewResult.hasTimestamps, true);
    assert.equal(previewResult.synchronized, false);
    assert.ok(previewResult.syncNotice.includes('30s preview'));

    const fullTrackResult = buildLyricsResultFromText({
      trackName: 'Original Peace',
      artistName: 'SonicForge User',
      syncedLyrics: lrc,
      source: 'user_generated',
      isPreview: false,
    });
    assert.equal(fullTrackResult.synchronized, true);
  });

  it('manages Phone Companion pairing lifecycle, pairSecret access control, and dynamic port LAN detection', () => {
    const session = createPairingSession({ outputDeviceLabel: 'MZ WS-857 USB Speaker' });
    assert.equal(session.code.length, 6);
    assert.ok(session.pairSecret.length >= 10);
    assert.equal(verifySessionAccess(session, 'wrong-secret', null), false);
    assert.equal(verifySessionAccess(session, session.pairSecret, null), true);
    assert.equal(verifySessionAccess(session, null, session.hostToken), true);
    assert.equal(getPairingSession(session.code)?.displayConnected, false);

    let notifiedCount = 0;
    const unsubscribe = subscribeToPairing(session.code, () => {
      notifiedCount += 1;
    });
    assert.equal(getPairingSession(session.code)?.displayConnected, true);

    const wrongToken = updatePairingState(session.code, 'bad-token', { status: 'playing' });
    assert.equal(wrongToken.ok, false);
    assert.equal(wrongToken.status, 403);

    const okUpdate = updatePairingState(session.code, session.hostToken, {
      status: 'playing',
      track: {
        title: 'Mon Majhi Re',
        artist: 'Arijit Singh',
        isPreview: true,
      },
    });
    assert.equal(okUpdate.ok, true);
    assert.ok(notifiedCount >= 2);

    unsubscribe();
    assert.equal(getPairingSession(session.code)?.displayConnected, false);

    const closed = disconnectPairingSession(session.code, session.hostToken);
    assert.equal(closed.ok, true);
    assert.equal(getPairingSession(session.code)?.disconnected, true);

    const afterClose = updatePairingState(session.code, session.hostToken, { status: 'playing' });
    assert.equal(afterClose.ok, false);
    assert.equal(afterClose.status, 410);

    const lan3002 = detectLocalLanCandidates('localhost:3002');
    assert.equal(lan3002.port, '3002');
    assert.equal(lan3002.isLocalEnvironment, true);
    assert.ok(Array.isArray(lan3002.lanAddresses));
  });

  it('prioritizes WS-858 Bluetooth mic and MZ WS-857 speaker output and debounces media-key PTT', () => {
    const summary = summarizeMediaDevices([
      { deviceId: 'default-mic', kind: 'audioinput', label: 'Internal Microphone Array' },
      { deviceId: 'bt-ws858', kind: 'audioinput', label: 'Headset (WS-858 Hands-Free AG Audio)' },
      { deviceId: 'default-spk', kind: 'audiooutput', label: 'Realtek Laptop Speakers' },
      { deviceId: 'usb-ws857', kind: 'audiooutput', label: 'Speakers (MZ WS-857 USB Audio)' },
    ]);

    assert.equal(summary.suggestedInputId, 'bt-ws858');
    assert.equal(summary.suggestedOutputId, 'usb-ws857');

    assert.equal(shouldAcceptPttMediaKey('MediaPlayPause', 1000, 2000), true);
    assert.equal(shouldAcceptPttMediaKey('MediaPlayPause', 1900, 2000), false);
    assert.equal(shouldAcceptPttMediaKey('F8', 1000, 2000), true);
    assert.equal(shouldAcceptPttMediaKey('KeyA', 1000, 2000), false);
  });
});
