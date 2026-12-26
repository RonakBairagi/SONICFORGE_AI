import { VIDEO_ASPECT_DIMENSIONS } from './caption-styles';
import { renderVideoFrame, type LoadedSceneMedia } from './canvas-compositor';
import type {
  AudioAnalysisSummary,
  CaptionStyleConfig,
  ExportProgressState,
  LyricSegment,
  TitleCardConfig,
  VideoAspectRatio,
  VisualScene,
} from './types';

interface FFmpegInstance {
  load(config?: { coreURL?: string; wasmURL?: string; classWorkerURL?: string }): Promise<unknown>;
  exec(args: string[]): Promise<number>;
  writeFile(path: string, data: Uint8Array): Promise<unknown>;
  readFile(path: string): Promise<Uint8Array | string>;
  deleteFile(path: string): Promise<unknown>;
}

let sharedFfmpeg: FFmpegInstance | null = null;
let ffmpegLoaded = false;

async function fetchAsBlobUrl(url: string, mimeType: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = await res.arrayBuffer();
  return URL.createObjectURL(new Blob([buf], { type: mimeType }));
}

function loadFfmpegUmdScript(): Promise<{ FFmpeg: new () => FFmpegInstance }> {
  const win = window as unknown as {
    FFmpegWASM?: { FFmpeg: new () => FFmpegInstance };
  };
  if (win.FFmpegWASM?.FFmpeg) {
    return Promise.resolve(win.FFmpegWASM);
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/ffmpeg/ffmpeg.js';
    script.async = true;
    script.onload = () => {
      if (win.FFmpegWASM?.FFmpeg) {
        resolve(win.FFmpegWASM);
      } else {
        reject(new Error('FFmpegWASM global missing after script load.'));
      }
    };
    script.onerror = () => reject(new Error('Failed to load /ffmpeg/ffmpeg.js runtime script.'));
    document.head.appendChild(script);
  });
}

async function ensureFfmpegLoaded(
  onProgress: (state: ExportProgressState) => void
): Promise<FFmpegInstance> {
  if (sharedFfmpeg && ffmpegLoaded) {
    return sharedFfmpeg;
  }

  onProgress({
    stage: 'loading-ffmpeg',
    percent: 4,
    message: 'Initializing browser H.264 + AAC FFmpeg engine...',
  });

  const { FFmpeg } = await loadFfmpegUmdScript();
  const ffmpeg = new FFmpeg();
  const sources = [
    '/ffmpeg',
    'https://unpkg.com/@ffmpeg/core@0.13.0/dist/umd',
  ];

  let lastErr: unknown = null;
  for (const base of sources) {
    try {
      const coreURL = await fetchAsBlobUrl(`${base}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await fetchAsBlobUrl(`${base}/ffmpeg-core.wasm`, 'application/wasm');
      await ffmpeg.load({ coreURL, wasmURL });
      sharedFfmpeg = ffmpeg;
      ffmpegLoaded = true;
      return ffmpeg;
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `Unable to load FFmpeg WASM core (${lastErr instanceof Error ? lastErr.message : 'network/runtime error'}).`
  );
}

function loadImageWithCors(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to decode image asset: ${url.slice(0, 80)}`));
    img.src = url;
  });
}

function loadVideoForCompositing(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const vid = document.createElement('video');
    vid.crossOrigin = 'anonymous';
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    const onReady = () => {
      cleanup();
      resolve(vid);
    };
    const onErr = () => {
      cleanup();
      reject(new Error(`Failed to load uploaded video clip: ${url.slice(0, 80)}`));
    };
    const cleanup = () => {
      vid.removeEventListener('loadeddata', onReady);
      vid.removeEventListener('error', onErr);
    };
    vid.addEventListener('loadeddata', onReady);
    vid.addEventListener('error', onErr);
    vid.src = url;
  });
}

function seekVideoFrame(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const wrapped = targetSec % dur;
    if (Math.abs(video.currentTime - wrapped) < 0.025) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    setTimeout(done, 180);
    video.currentTime = wrapped;
  });
}

async function preloadAllSceneMedia(scenes: VisualScene[]): Promise<Map<string, LoadedSceneMedia>> {
  const map = new Map<string, LoadedSceneMedia>();
  await Promise.all(
    scenes.map(async (scene) => {
      if (!scene.mediaUrl) return;
      if (scene.sourceType === 'uploaded-video') {
        try {
          const videoEl = await loadVideoForCompositing(scene.mediaUrl);
          map.set(scene.id, { sceneId: scene.id, kind: 'video', videoEl });
        } catch (err) {
          console.warn('[VideoExporter] Video clip skipped cleanly:', err);
        }
      } else if (scene.sourceType === 'unsplash' || scene.sourceType === 'uploaded-image') {
        try {
          const imageEl = await loadImageWithCors(scene.mediaUrl);
          map.set(scene.id, { sceneId: scene.id, kind: 'image', imageEl });
        } catch (err) {
          console.warn('[VideoExporter] Image asset fallback to gradient:', err);
        }
      }
    })
  );
  return map;
}

function getFileExtension(name: string): string {
  const m = /\.([a-zA-Z0-9]{2,5})$/.exec(name);
  return m ? `.${m[1].toLowerCase()}` : '.mp3';
}

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.88): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode compositor frame to JPEG.'));
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      'image/jpeg',
      quality
    );
  });
}

export function isValidMp4ByteBuffer(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 16) return false;
  // ISO Base Media File Format signature: bytes 4..7 == 'ftyp'
  return (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  );
}

export interface ExportMusicVideoInput {
  audioFile: File;
  analysis: AudioAnalysisSummary;
  aspectRatio: VideoAspectRatio;
  scenes: VisualScene[];
  segments: LyricSegment[];
  captionStyle: CaptionStyleConfig;
  titleCard?: TitleCardConfig;
  fps?: number;
  signal?: AbortSignal;
  onProgress: (state: ExportProgressState) => void;
}

export interface ExportMusicVideoResult {
  blob: Blob;
  byteSize: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
}

/**
 * Renders genuine H.264 + AAC .mp4 video with original uploaded audio synced frame-accurately.
 * Uses chunked segment encoding inside FFmpeg WASM to keep browser RAM flat on longer songs.
 */
export async function exportMusicVideoMp4(
  input: ExportMusicVideoInput
): Promise<ExportMusicVideoResult> {
  const {
    audioFile,
    analysis,
    aspectRatio,
    scenes,
    segments,
    captionStyle,
    titleCard,
    fps = 24,
    signal,
    onProgress,
  } = input;

  const { width, height } = VIDEO_ASPECT_DIMENSIONS[aspectRatio];
  const durationSec = Math.max(1, analysis.durationSec);
  const safeFps = Math.max(15, Math.min(30, fps));
  const chunkSeconds = 20; // keep peak MemFS frames modest (~480 JPEG frames per chunk)
  const totalChunks = Math.max(1, Math.ceil(durationSec / chunkSeconds));

  const ffmpeg = await ensureFfmpegLoaded(onProgress);
  const memFilesToCleanup = new Set<string>();

  const throwIfAborted = () => {
    if (signal?.aborted) {
      throw new DOMException('Video export cancelled by user.', 'AbortError');
    }
  };

  try {
    throwIfAborted();
    onProgress({
      stage: 'rendering-frames',
      percent: 8,
      message: 'Preloading visual scenes and preparing offscreen compositor...',
    });

    const mediaMap = await preloadAllSceneMedia(scenes);

    // Track Unsplash download events right when exporting user video containing selected assets
    const downloadLocations = Array.from(
      new Set(
        scenes
          .filter((s) => s.sourceType === 'unsplash' && s.unsplashMeta?.downloadLocation)
          .map((s) => s.unsplashMeta!.downloadLocation)
      )
    );
    if (downloadLocations.length > 0) {
      fetch('/api/video-creator/unsplash/track-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ downloadLocations }),
      }).catch(() => undefined);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D Canvas context for video rendering.');
    }

    const chunkFiles: string[] = [];

    for (let c = 0; c < totalChunks; c++) {
      throwIfAborted();
      const chunkStart = c * chunkSeconds;
      const chunkEnd = Math.min(durationSec, (c + 1) * chunkSeconds);
      const chunkDur = Math.max(0.1, chunkEnd - chunkStart);
      const frameCount = Math.max(1, Math.ceil(chunkDur * safeFps));

      const frameNames: string[] = [];

      for (let f = 0; f < frameCount; f++) {
        throwIfAborted();
        const t = Math.min(durationSec, chunkStart + f / safeFps);

        // Seek any video scenes active at timestamp t
        const energyIdx = Math.min(
          Math.max(0, analysis.energyCurve.length - 1),
          Math.floor((t / durationSec) * analysis.energyCurve.length)
        );
        const energyVal = analysis.energyCurve[energyIdx] ?? 0.4;

        for (const scene of scenes) {
          if (scene.sourceType === 'uploaded-video' && t >= scene.startSec - 0.1 && t <= scene.endSec + 0.1) {
            const loaded = mediaMap.get(scene.id);
            if (loaded?.videoEl) {
              await seekVideoFrame(loaded.videoEl, Math.max(0, (scene.trimStartSec || 0) + (t - scene.startSec)));
            }
          }
        }

        renderVideoFrame({
          ctx,
          width,
          height,
          timeSec: t,
          durationSec,
          scenes,
          segments,
          captionStyle,
          mediaMap,
          energyAtTime: energyVal,
          estimatedBpm: analysis.estimatedBpm,
          titleCard,
          showAttributionWatermark: true,
        });

        const frameName = `c${c}_f${String(f).padStart(5, '0')}.jpg`;
        const jpgBytes = await canvasToJpegBytes(canvas, 0.88);
        await ffmpeg.writeFile(frameName, jpgBytes);
        frameNames.push(frameName);
        memFilesToCleanup.add(frameName);

        if (f % 8 === 0 || f === frameCount - 1) {
          const chunkFrac = (c + (f + 1) / frameCount) / totalChunks;
          onProgress({
            stage: 'rendering-frames',
            percent: Math.round(10 + chunkFrac * 55),
            currentChunk: c + 1,
            totalChunks,
            message: `Rendering frames (segment ${c + 1}/${totalChunks}, ${Math.round(((f + 1) / frameCount) * 100)}%)...`,
          });
        }
      }

      throwIfAborted();
      const chunkOut = `chunk_${c}.mp4`;
      chunkFiles.push(chunkOut);
      memFilesToCleanup.add(chunkOut);

      onProgress({
        stage: 'encoding-video',
        percent: Math.round(10 + ((c + 0.9) / totalChunks) * 58),
        currentChunk: c + 1,
        totalChunks,
        message: `Encoding H.264 video segment ${c + 1}/${totalChunks}...`,
      });

      const segCode = await ffmpeg.exec([
        '-y',
        '-framerate',
        String(safeFps),
        '-i',
        `c${c}_f%05d.jpg`,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(safeFps),
        chunkOut,
      ]);
      if (segCode !== 0) {
        throw new Error(`FFmpeg segment encode failed (exit code ${segCode}).`);
      }

      // Delete chunk frames immediately to reclaim WASM MemFS memory
      for (const fname of frameNames) {
        await ffmpeg.deleteFile(fname).catch(() => undefined);
        memFilesToCleanup.delete(fname);
      }
    }

    throwIfAborted();
    onProgress({
      stage: 'muxing-audio',
      percent: 82,
      message: 'Muxing untouched original audio track cleanly into MP4...',
    });

    const audioInputName = `source_audio${getFileExtension(audioFile.name)}`;
    const audioBytes = new Uint8Array(await audioFile.arrayBuffer());
    await ffmpeg.writeFile(audioInputName, audioBytes);
    memFilesToCleanup.add(audioInputName);

    const outputName = 'sonicforge_music_video.mp4';
    memFilesToCleanup.add(outputName);

    if (chunkFiles.length === 1) {
      const muxCode = await ffmpeg.exec([
        '-y',
        '-i',
        chunkFiles[0],
        '-i',
        audioInputName,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        outputName,
      ]);
      if (muxCode !== 0) {
        throw new Error(`FFmpeg audio/video mux failed (exit code ${muxCode}).`);
      }
    } else {
      const concatTxt = chunkFiles.map((cf) => `file '${cf}'`).join('\n');
      await ffmpeg.writeFile('concat_list.txt', new TextEncoder().encode(concatTxt));
      memFilesToCleanup.add('concat_list.txt');

      const concatCode = await ffmpeg.exec([
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat_list.txt',
        '-i',
        audioInputName,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        outputName,
      ]);
      if (concatCode !== 0) {
        throw new Error(`FFmpeg concat/mux failed (exit code ${concatCode}).`);
      }
    }

    const outData = await ffmpeg.readFile(outputName);
    const outBytes = outData instanceof Uint8Array ? outData : new TextEncoder().encode(String(outData));

    if (!isValidMp4ByteBuffer(outBytes) || outBytes.length < 4096) {
      throw new Error('FFmpeg produced an invalid or empty MP4 stream.');
    }

    const copyBuffer = new Uint8Array(outBytes.byteLength);
    copyBuffer.set(outBytes);
    const blob = new Blob([copyBuffer.buffer], { type: 'video/mp4' });

    onProgress({
      stage: 'done',
      percent: 100,
      message: `Exported ${(blob.size / (1024 * 1024)).toFixed(2)} MB MP4 successfully!`,
    });

    return {
      blob,
      byteSize: blob.size,
      durationSec,
      width,
      height,
      fps: safeFps,
    };
  } finally {
    for (const fileName of Array.from(memFilesToCleanup)) {
      await ffmpeg.deleteFile(fileName).catch(() => undefined);
    }
  }
}
