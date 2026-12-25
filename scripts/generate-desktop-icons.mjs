/**
 * Generates deterministic high-resolution SonicForge AI desktop icons in pure Node.js
 * (no native C++ canvas/sharp dependency needed):
 *  - assets/icon.png (512x512 RGBA PNG for macOS, Linux, tray/about UI)
 *  - assets/icon.ico (multi-size PNG-compressed ICO: 256, 64, 48, 32, 16 for Windows NSIS & EXE)
 *  - assets/tray-icon.png (32x32 PNG)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ASSETS_DIR = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// Precompute CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function drawSonicForgeIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const cornerR = size * 0.22;
  const half = size * 0.455;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x + 0.5 - cx) - (half - cornerR);
      const dy = Math.abs(y + 0.5 - cy) - (half - cornerR);
      const outerDist =
        Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - cornerR;

      const alphaMask = 1 - smoothstep(-1.2, 1.2, outerDist);
      if (alphaMask <= 0) continue;

      const nx = (x + 0.5 - cx) / (size * 0.5);
      const ny = (y + 0.5 - cy) / (size * 0.5);
      const rDist = Math.hypot(nx, ny);

      // Rich midnight plum + radial studio glow backdrop
      const gradT = Math.max(0, Math.min(1, (nx * 0.5 + ny * 0.5 + 1) * 0.5));
      let r = mix(24, 13, gradT);
      let g = mix(14, 10, gradT);
      let b = mix(46, 26, gradT);

      const radialGlow = Math.exp(-rDist * rDist * 3.0);
      r += radialGlow * 48;
      g += radialGlow * 18;
      b += radialGlow * 74;

      // Crisp champagne-plum outer ring
      const ringDist = Math.abs(rDist - 0.68);
      const ringMask = 1 - smoothstep(0.025, 0.048, ringDist);
      if (ringMask > 0) {
        const ringMix = (nx + 1) * 0.5;
        const rr = mix(168, 245, ringMix);
        const rg = mix(85, 196, ringMix);
        const rb = mix(247, 107, ringMix);
        r = mix(r, rr, ringMask * 0.92);
        g = mix(g, rg, ringMask * 0.92);
        b = mix(b, rb, ringMask * 0.92);
      }

      // Stylized equalizer wave bars in center (champagne gold -> amber -> lavender)
      const bars = [-0.34, -0.17, 0.0, 0.17, 0.34];
      const barHeights = [0.19, 0.34, 0.44, 0.29, 0.17];
      const barHalfW = 0.052;
      for (let i = 0; i < bars.length; i++) {
        const bx = Math.abs(nx - bars[i]) - (barHalfW - 0.02);
        const by = Math.abs(ny) - (barHeights[i] - 0.02);
        const bd = Math.hypot(Math.max(bx, 0), Math.max(by, 0)) + Math.min(Math.max(bx, by), 0) - 0.02;
        const bMask = 1 - smoothstep(-0.015, 0.015, bd);
        if (bMask > 0) {
          const barGrad = Math.max(0, Math.min(1, (ny + 0.45) / 0.9));
          const br = mix(253, 217, barGrad);
          const bg = mix(224, 119, barGrad);
          const bb = mix(132, 246, barGrad);
          r = mix(r, br, bMask);
          g = mix(g, bg, bMask);
          b = mix(b, bb, bMask);
        }
      }

      // Subtle glossy top bevel border inside squircle
      if (outerDist > -size * 0.018) {
        r = mix(r, 232, 0.22);
        g = mix(g, 194, 0.22);
        b = mix(b, 255, 0.22);
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.max(0, Math.min(255, Math.round(r)));
      buf[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      buf[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      buf[idx + 3] = Math.max(0, Math.min(255, Math.round(alphaMask * 255)));
    }
  }
  return encodePng(size, size, buf);
}

function encodeIcoFromPngs(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + dir.length;

  for (let i = 0; i < count; i++) {
    const { size, png } = entries[i];
    const p = i * 16;
    dir[p] = size >= 256 ? 0 : size;
    dir[p + 1] = size >= 256 ? 0 : size;
    dir[p + 2] = 0;
    dir[p + 3] = 0;
    dir.writeUInt16LE(1, p + 4); // color planes
    dir.writeUInt16LE(32, p + 6); // bpp
    dir.writeUInt32LE(png.length, p + 8);
    dir.writeUInt32LE(offset, p + 12);
    offset += png.length;
  }

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

const icon512 = drawSonicForgeIcon(512);
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.png'), icon512);

const tray32 = drawSonicForgeIcon(32);
fs.writeFileSync(path.join(ASSETS_DIR, 'tray-icon.png'), tray32);

const icoSizes = [256, 64, 48, 32, 16];
const icoEntries = icoSizes.map((s) => ({ size: s, png: drawSonicForgeIcon(s) }));
fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), encodeIcoFromPngs(icoEntries));

console.log('Generated SonicForge AI desktop icons in assets/: icon.png (512x512), tray-icon.png (32x32), icon.ico');
