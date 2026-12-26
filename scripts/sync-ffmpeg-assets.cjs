'use strict';

const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');

function copyIfDifferent(src, dst, label) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const srcStat = fs.statSync(src);
  const dstStat = fs.existsSync(dst) ? fs.statSync(dst) : null;
  if (!dstStat || dstStat.size !== srcStat.size) {
    fs.copyFileSync(src, dst);
    console.log(`[sync-assets] Copied ${label}`);
  }
}

try {
  // 1. FFmpeg core + UMD worker wrapper -> public/ffmpeg/
  const ffmpegCoreDir = path.join(projectRoot, 'node_modules', '@ffmpeg', 'core', 'dist', 'umd');
  const ffmpegUmdDir = path.join(projectRoot, 'node_modules', '@ffmpeg', 'ffmpeg', 'dist', 'umd');
  const ffmpegOutDir = path.join(projectRoot, 'public', 'ffmpeg');

  for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
    copyIfDifferent(path.join(ffmpegCoreDir, f), path.join(ffmpegOutDir, f), `ffmpeg/${f}`);
  }
  for (const f of ['ffmpeg.js', '43.ffmpeg.js']) {
    copyIfDifferent(path.join(ffmpegUmdDir, f), path.join(ffmpegOutDir, f), `ffmpeg/${f}`);
  }

  // 2. ONNX Runtime Web WASM/JSEP workers -> public/transformers/
  const tfDistDir = path.join(projectRoot, 'node_modules', '@huggingface', 'transformers', 'dist');
  const ortDistDir = path.join(projectRoot, 'node_modules', 'onnxruntime-web', 'dist');
  const tfOutDir = path.join(projectRoot, 'public', 'transformers');

  const ortRuntimeFiles = [
    'ort-wasm-simd-threaded.jsep.mjs',
    'ort-wasm-simd-threaded.jsep.wasm',
    'ort-wasm-simd-threaded.asyncify.mjs',
    'ort-wasm-simd-threaded.asyncify.wasm',
    'ort-wasm-simd-threaded.mjs',
    'ort-wasm-simd-threaded.wasm',
  ];

  for (const f of ortRuntimeFiles) {
    const inOrt = path.join(ortDistDir, f);
    const inTf = path.join(tfDistDir, f);
    const src = fs.existsSync(inOrt) ? inOrt : inTf;
    copyIfDifferent(src, path.join(tfOutDir, f), `transformers/${f}`);
  }
} catch (err) {
  console.warn('[sync-assets] Notice:', err instanceof Error ? err.message : err);
}
