import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { importProjectTs } from './_load-ts.mjs';

const { CAPTION_PRESET_LIST, VIDEO_ASPECT_DIMENSIONS, getCaptionPreset } = importProjectTs(
  'src/lib/video-creator/caption-styles.ts'
);
const {
  validateAudioFileInput,
  validateImageFileInput,
  validateVideoClipInput,
  parseTimedLyricsImport,
  splitLyricSegment,
  mergeLyricSegmentWithNext,
  updateLyricSegmentTiming,
  getActiveLyricAtTime,
  buildAutoArrangedScenes,
  normalizeVisualScenes,
  getCompositeScenesAtTime,
} = importProjectTs('src/lib/video-creator/timeline-helpers.ts');
const { buildLyricSegmentsFromWhisperChunks } = importProjectTs(
  'src/lib/video-creator/whisper-client.ts'
);
const {
  appendUnsplashUtm,
  isTrustedUnsplashDownloadLocation,
} = importProjectTs('src/lib/video-creator/unsplash-client.ts');
const {
  generateGroundedVideoPlan,
  enforceSceneEffectVariety,
} = importProjectTs('src/lib/video-creator/planner.ts');
const {
  SCENE_TRANSITION_CATALOG,
  CAMERA_MOTION_CATALOG,
  VISUAL_TREATMENT_CATALOG,
  EDITING_STYLE_LIST,
} = importProjectTs('src/lib/video-creator/effects-library.ts');

describe('SonicForge AI Video Creator — Validation, Sync, Planning & Unsplash Security', () => {
  it('exposes 6 curated caption presets and 16:9 + 9:16 video aspect ratios', () => {
    assert.equal(CAPTION_PRESET_LIST.length, 6);
    assert.equal(VIDEO_ASPECT_DIMENSIONS['16:9'].width, 1280);
    assert.equal(VIDEO_ASPECT_DIMENSIONS['16:9'].height, 720);
    assert.equal(VIDEO_ASPECT_DIMENSIONS['9:16'].width, 720);
    assert.equal(VIDEO_ASPECT_DIMENSIONS['9:16'].height, 1280);
    assert.equal(getCaptionPreset('unknown-preset').presetId, 'minimal-cinematic');
  });

  it('validates supported audio, image, and video uploads cleanly', () => {
    assert.equal(validateAudioFileInput({ name: 'vocals.mp3', size: 1024, type: 'audio/mpeg' }).ok, true);
    assert.equal(validateAudioFileInput({ name: 'mix.wav', size: 2048, type: 'audio/wav' }).ok, true);
    assert.equal(validateAudioFileInput({ name: 'empty.mp3', size: 0, type: 'audio/mpeg' }).ok, false);
    assert.equal(validateAudioFileInput({ name: 'malware.exe', size: 1024, type: 'application/octet-stream' }).ok, false);

    assert.equal(validateImageFileInput({ name: 'cover.jpg', size: 4096, type: 'image/jpeg' }).ok, true);
    assert.equal(validateImageFileInput({ name: 'bad.svg', size: 1024, type: 'image/svg+xml' }).ok, false);

    assert.equal(validateVideoClipInput({ name: 'clip.mp4', size: 10240, type: 'video/mp4' }).ok, true);
    assert.equal(validateVideoClipInput({ name: 'audio.mp3', size: 10240, type: 'audio/mpeg' }).ok, false);
  });

  it('preserves genuine SRT/LRC timestamps and keeps untimed text explicitly marked as draft', () => {
    const srt = `1
00:00:02,000 --> 00:00:05,500
Beneath the quiet amber streetlamp

2
00:00:06,200 --> 00:00:10,000
Every chord echoes home
`;
    const srtParsed = parseTimedLyricsImport(srt, 30);
    assert.equal(srtParsed.format, 'srt');
    assert.equal(srtParsed.hasExplicitTimestamps, true);
    assert.equal(srtParsed.segments.length, 2);
    assert.equal(srtParsed.segments[0].startSec, 2);
    assert.equal(srtParsed.segments[0].endSec, 5.5);

    const lrcParsed = parseTimedLyricsImport('[00:01.50] Morning light\n[00:06.00] Guitar hums', 25);
    assert.equal(lrcParsed.format, 'lrc');
    assert.equal(lrcParsed.hasExplicitTimestamps, true);
    assert.equal(lrcParsed.segments.length, 2);
    assert.equal(lrcParsed.segments[0].startSec, 1.5);

    const plainParsed = parseTimedLyricsImport('First line\nSecond line', 120);
    assert.equal(plainParsed.hasExplicitTimestamps, false);
    assert.equal(plainParsed.segments[0].timingSource, 'manual-untimed');
  });

  it('supports splitting, merging, shifting timestamps, and exact active playback lookup', () => {
    const base = [
      {
        id: 's1',
        startSec: 2,
        endSec: 8,
        text: 'Sing softly through the twilight haze',
        timingSource: 'whisper-browser',
      },
    ];
    const split = splitLyricSegment(base, 's1', 30);
    assert.equal(split.length, 2);
    assert.equal(split[0].startSec, 2);
    assert.equal(split[0].endSec, 5);
    assert.equal(split[1].startSec, 5);
    assert.equal(split[1].endSec, 8);

    assert.equal(getActiveLyricAtTime(split, 3.5)?.id, split[0].id);
    assert.equal(getActiveLyricAtTime(split, 6.2)?.id, split[1].id);
    assert.equal(getActiveLyricAtTime(split, 12), null);

    const merged = mergeLyricSegmentWithNext(split, split[0].id, 30);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].startSec, 2);
    assert.equal(merged[0].endSec, 8);

    const shifted = updateLyricSegmentTiming(merged, merged[0].id, { startSec: 4, endSec: 9 }, 30);
    assert.equal(shifted[0].startSec, 4);
    assert.equal(shifted[0].endSec, 9);
  });

  it('builds chronological Whisper word lines while filtering instrumental silence artifacts', () => {
    const segments = buildLyricSegmentsFromWhisperChunks({
      chunks: [
        { text: '[Music]', timestamp: [0.0, 1.5] },
        { text: 'Hold', timestamp: [2.0, 2.4] },
        { text: 'the', timestamp: [2.4, 2.6] },
        { text: 'night', timestamp: [2.6, 3.2] },
        { text: 'Soft', timestamp: [5.0, 5.4] },
        { text: 'lights', timestamp: [5.4, 6.1] },
      ],
      maxDurationSec: 20,
      language: 'en',
      timingSource: 'whisper-browser',
    });

    assert.equal(segments.length, 2);
    assert.equal(segments[0].text, 'Hold the night');
    assert.equal(segments[0].startSec, 2);
    assert.equal(segments[0].endSec, 3.2);
    assert.equal(segments[0].words?.length, 3);
    assert.equal(segments[1].text, 'Soft lights');
    assert.equal(segments[1].startSec, 5);
  });

  it('normalizes storyboard scenes without timeline gaps and computes transition progress', () => {
    const arranged = buildAutoArrangedScenes({
      durationSec: 20,
      analysis: {
        durationSec: 20,
        sampleRate: 44100,
        channels: 2,
        rmsDb: -18,
        peakDb: -2,
        dynamicRangeDb: 16,
        estimatedBpm: 92,
        energyCurve: [0.2, 0.5, 0.8, 0.3],
        sections: [
          { id: '1', label: 'Intro', startSec: 0, endSec: 6, energyLevel: 'low', meanEnergy: 0.2 },
          { id: '2', label: 'Peak', startSec: 6, endSec: 20, energyLevel: 'high', meanEnergy: 0.8 },
        ],
        hasLikelyVocals: true,
        silenceRatio: 0.1,
        waveformPeaks: [0.2, 0.8],
      },
    });
    const norm = normalizeVisualScenes(arranged, 20);
    assert.equal(norm[0].startSec, 0);
    assert.equal(norm[norm.length - 1].endSec, 20);

    const comp = getCompositeScenesAtTime(norm, norm[1].startSec + 0.2);
    assert.ok(comp.activeScene);
    assert.ok(comp.outgoingScene);
    assert.ok(comp.transitionProgress > 0 && comp.transitionProgress < 1);
  });

  it('enforces Unsplash referral UTM params and blocks untrusted download_location URLs', () => {
    const attributed = appendUnsplashUtm('https://unsplash.com/@photographer');
    assert.ok(attributed.includes('utm_source=sonicforge_ai'));
    assert.ok(attributed.includes('utm_medium=referral'));

    assert.equal(
      isTrustedUnsplashDownloadLocation('https://api.unsplash.com/photos/abc123/download?ixid=test'),
      true
    );
    assert.equal(isTrustedUnsplashDownloadLocation('http://127.0.0.1:8765/steal'), false);
    assert.equal(isTrustedUnsplashDownloadLocation('https://evil.example.com/photos/download'), false);
  });

  it('generates a grounded heuristic video plan cleanly when offline without GEMINI_API_KEY', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const plan = await generateGroundedVideoPlan({
        fileName: 'monsoon_ballad.wav',
        preferredMood: 'Calm monsoon night',
        analysis: {
          durationSec: 24,
          sampleRate: 44100,
          channels: 2,
          rmsDb: -21,
          peakDb: -3,
          dynamicRangeDb: 18,
          estimatedBpm: 84,
          energyCurve: [0.25, 0.45, 0.65, 0.3],
          sections: [
            { id: '1', label: 'Intro', startSec: 0, endSec: 8, energyLevel: 'low', meanEnergy: 0.25 },
            { id: '2', label: 'Chorus', startSec: 8, endSec: 24, energyLevel: 'medium', meanEnergy: 0.55 },
          ],
          hasLikelyVocals: true,
          silenceRatio: 0.12,
          waveformPeaks: [0.3, 0.6],
        },
        segments: [
          {
            id: 'l1',
            startSec: 2,
            endSec: 6,
            text: 'Rain falls softly on glass',
            timingSource: 'whisper-browser',
          },
        ],
      });

      assert.equal(plan.provider, 'heuristic');
      assert.ok(plan.searchQueries.length >= 3);
      assert.ok(plan.scenePlan.length >= 2);
      assert.equal(plan.scenePlan[0].startSec, 0);
      assert.equal(plan.scenePlan[plan.scenePlan.length - 1].endSec, 24);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('never exposes secret API keys inside client components or routes', () => {
    const clientPage = fs.readFileSync(path.resolve('src/app/video-creator/page.tsx'), 'utf8');
    assert.equal(clientPage.includes('UNSPLASH_ACCESS_KEY'), false);
    assert.equal(clientPage.includes('UNSPLASH_SECRET_KEY'), false);
    assert.equal(clientPage.includes('GEMINI_API_KEY'), false);
  });

  it('wires Whisper ONNX via Next.js bundler aliases instead of bare unbundled module specifiers', () => {
    const whisperSrc = fs.readFileSync(path.resolve('src/lib/video-creator/whisper-client.ts'), 'utf8');
    const nextCfg = fs.readFileSync(path.resolve('next.config.mjs'), 'utf8');
    assert.ok(whisperSrc.includes("import('@huggingface/transformers')"));
    assert.equal(whisperSrc.includes('new Function('), false);
    assert.ok(nextCfg.includes('onnxruntime-web/webgpu$'));
    assert.ok(nextCfg.includes('transformers.web.js'));
  });

  it('provides rich non-repetitive effects across transitions, motions, and visual treatments', async () => {
    assert.ok(SCENE_TRANSITION_CATALOG.length >= 10);
    assert.ok(CAMERA_MOTION_CATALOG.length >= 8);
    assert.ok(VISUAL_TREATMENT_CATALOG.length >= 10);
    assert.equal(EDITING_STYLE_LIST.length, 6);

    const repeated = [
      {
        sectionLabel: 'Verse 1',
        startSec: 0,
        endSec: 6,
        visualConcept: 'Scene 1',
        searchQuery: 'night street',
        transitionIn: 'crossfade',
        transitionDurationSec: 0.6,
        kenBurns: 'zoom-in',
        motionIntensity: 0.7,
        visualEffect: 'cinematic-teal-amber',
        effectIntensity: 0.6,
        vignetteStrength: 0.4,
        beatReactive: false,
        overlayDim: 0.35,
        reason: 'r1',
      },
      {
        sectionLabel: 'Chorus',
        startSec: 6,
        endSec: 12,
        visualConcept: 'Scene 2',
        searchQuery: 'concert stage',
        transitionIn: 'crossfade',
        transitionDurationSec: 0.6,
        kenBurns: 'zoom-in',
        motionIntensity: 0.8,
        visualEffect: 'cinematic-teal-amber',
        effectIntensity: 0.7,
        vignetteStrength: 0.35,
        beatReactive: true,
        overlayDim: 0.3,
        reason: 'r2',
      },
    ];

    const varied = enforceSceneEffectVariety(repeated, 'energetic');
    assert.notEqual(varied[1].kenBurns, varied[0].kenBurns);
    assert.notEqual(varied[1].visualEffect, varied[0].visualEffect);

    // Verify stride duplicate word dedup works cleanly
    const deduped = buildLyricSegmentsFromWhisperChunks({
      chunks: [
        { text: 'Echoes', timestamp: [1.0, 1.3] },
        { text: 'Echoes', timestamp: [1.1, 1.35] },
        { text: 'remain', timestamp: [1.4, 1.9] },
      ],
      maxDurationSec: 10,
      language: 'en',
      timingSource: 'whisper-browser',
    });
    assert.equal(deduped[0].text, 'Echoes remain');
  });
});
