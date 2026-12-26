import { getActiveLyricAtTime, getCompositeScenesAtTime } from './timeline-helpers';
import type {
  CaptionStyleConfig,
  LyricSegment,
  VisualScene,
  WordTiming,
} from './types';

export interface LoadedSceneMedia {
  sceneId: string;
  kind: 'image' | 'video';
  imageEl?: HTMLImageElement;
  videoEl?: HTMLVideoElement;
}

export interface CompositorFrameInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeSec: number;
  durationSec: number;
  scenes: VisualScene[];
  segments: LyricSegment[];
  captionStyle: CaptionStyleConfig;
  mediaMap: Map<string, LoadedSceneMedia>;
  energyAtTime?: number; // 0..1 optional visual reactivity
  showAttributionWatermark?: boolean;
  projectTitle?: string;
}

function drawCoverSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  kenBurns: VisualScene['kenBurns'],
  sceneProgress: number
) {
  if (!srcWidth || !srcHeight) return;
  const imgAspect = srcWidth / srcHeight;
  const canvasAspect = canvasWidth / canvasHeight;

  let baseW = canvasWidth;
  let baseH = canvasHeight;
  if (imgAspect > canvasAspect) {
    baseH = canvasHeight;
    baseW = canvasHeight * imgAspect;
  } else {
    baseW = canvasWidth;
    baseH = canvasWidth / imgAspect;
  }

  let scale = 1.0;
  let shiftX = 0;
  let shiftY = 0;
  const p = Math.max(0, Math.min(1, sceneProgress));

  if (kenBurns === 'zoom-in') {
    scale = 1.0 + p * 0.1;
  } else if (kenBurns === 'zoom-out') {
    scale = 1.1 - p * 0.1;
  } else if (kenBurns === 'pan-left') {
    scale = 1.08;
    shiftX = (0.5 - p) * canvasWidth * 0.06;
  } else if (kenBurns === 'pan-right') {
    scale = 1.08;
    shiftX = (p - 0.5) * canvasWidth * 0.06;
  }

  const drawW = baseW * scale;
  const drawH = baseH * scale;
  const drawX = (canvasWidth - drawW) / 2 + shiftX;
  const drawY = (canvasHeight - drawH) / 2 + shiftY;

  ctx.drawImage(source, drawX, drawY, drawW, drawH);
}

function drawAmbientGradientScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: VisualScene,
  timeSec: number,
  energy: number
) {
  const palette = scene.gradientColors || ['#1e1b4b', '#4c1d95', '#0f172a'];
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette[0]);
  grad.addColorStop(0.55, palette[1]);
  grad.addColorStop(1, palette[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient glowing orbs responsive to audio energy
  const pulse = 1 + energy * 0.25;
  const cx1 = width * (0.3 + 0.12 * Math.sin(timeSec * 0.45));
  const cy1 = height * (0.38 + 0.08 * Math.cos(timeSec * 0.35));
  const orb1 = ctx.createRadialGradient(cx1, cy1, 10, cx1, cy1, Math.max(width, height) * 0.42 * pulse);
  orb1.addColorStop(0, 'rgba(255,255,255,0.16)');
  orb1.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, width, height);
}

function renderSingleSceneLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: VisualScene,
  timeSec: number,
  mediaMap: Map<string, LoadedSceneMedia>,
  energy: number
) {
  const span = Math.max(0.25, scene.endSec - scene.startSec);
  const sceneProgress = Math.max(0, Math.min(1, (timeSec - scene.startSec) / span));
  const loaded = mediaMap.get(scene.id);

  if (loaded?.kind === 'video' && loaded.videoEl && loaded.videoEl.readyState >= 2) {
    drawCoverSource(
      ctx,
      loaded.videoEl,
      loaded.videoEl.videoWidth || width,
      loaded.videoEl.videoHeight || height,
      width,
      height,
      'static',
      sceneProgress
    );
  } else if (loaded?.kind === 'image' && loaded.imageEl && loaded.imageEl.complete && loaded.imageEl.naturalWidth > 0) {
    drawCoverSource(
      ctx,
      loaded.imageEl,
      loaded.imageEl.naturalWidth,
      loaded.imageEl.naturalHeight,
      width,
      height,
      scene.kenBurns,
      sceneProgress
    );
  } else {
    drawAmbientGradientScene(ctx, width, height, scene, timeSec, energy);
  }

  // Contrast dim veil for crisp subtitle readability
  const dim = Math.max(0, Math.min(0.75, scene.overlayDim ?? 0.35));
  if (dim > 0) {
    ctx.fillStyle = `rgba(6, 8, 16, ${dim.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 9, g: 9, b: 11 };
  return {
    r: Number.parseInt(clean.slice(0, 2), 16) || 9,
    g: Number.parseInt(clean.slice(2, 4), 16) || 9,
    b: Number.parseInt(clean.slice(4, 6), 16) || 11,
  };
}

function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  words: Array<{ word: string; timing?: WordTiming }>,
  maxWidth: number
): Array<Array<{ word: string; timing?: WordTiming }>> {
  const lines: Array<Array<{ word: string; timing?: WordTiming }>> = [];
  let currentLine: Array<{ word: string; timing?: WordTiming }> = [];

  for (const token of words) {
    const candidate = [...currentLine, token].map((t) => t.word).join(' ');
    if (currentLine.length > 0 && ctx.measureText(candidate).width > maxWidth) {
      lines.push(currentLine);
      currentLine = [token];
    } else {
      currentLine.push(token);
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);
  return lines;
}

function drawLyricOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  segment: LyricSegment,
  timeSec: number,
  style: CaptionStyleConfig
) {
  const segDur = Math.max(0.2, segment.endSec - segment.startSec);
  const elapsed = Math.max(0, timeSec - segment.startSec);
  const remaining = Math.max(0, segment.endSec - timeSec);
  const fadeWindow = Math.min(0.25, segDur * 0.25);

  let alpha = 1;
  if (elapsed < fadeWindow) {
    alpha = elapsed / fadeWindow;
  } else if (remaining < fadeWindow) {
    alpha = remaining / fadeWindow;
  }
  alpha = Math.max(0, Math.min(1, alpha));

  let offsetY = 0;
  let scale = 1;
  if (style.animation === 'slide-up') {
    const enterP = Math.min(1, elapsed / 0.28);
    offsetY = (1 - enterP) * 20;
  } else if (style.animation === 'zoom-pop') {
    const popP = Math.min(1, elapsed / 0.2);
    scale = 0.92 + popP * 0.08;
  }

  const baseFontPx = Math.round(Math.min(width, height) * 0.048 * Math.max(0.7, Math.min(1.6, style.fontSizeScale)));
  ctx.save();
  ctx.font = `${style.fontWeight} ${baseFontPx}px ${style.fontFamily}`;
  ctx.textBaseline = 'middle';

  const rawDisplay = style.uppercase ? segment.text.toUpperCase() : segment.text;
  let tokenList: Array<{ word: string; timing?: WordTiming }>;

  if (segment.words && segment.words.length > 0) {
    tokenList = segment.words.map((w) => ({
      word: style.uppercase ? w.word.toUpperCase() : w.word,
      timing: w,
    }));
  } else {
    tokenList = rawDisplay
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => ({ word: w }));
  }

  // Typewriter reveals characters progressively across segment span
  if (style.animation === 'typewriter') {
    const segP = Math.min(1, elapsed / Math.min(segDur * 0.72, Math.max(0.6, rawDisplay.length * 0.045)));
    const visibleWordsCount = Math.max(1, Math.ceil(segP * tokenList.length));
    tokenList = tokenList.slice(0, visibleWordsCount);
  }

  const maxBoxWidth = width * 0.84;
  const wrappedLines = wrapTextToLines(ctx, tokenList, maxBoxWidth - 48);
  const lineHeight = baseFontPx * 1.32;
  const totalTextHeight = wrappedLines.length * lineHeight;

  const widestLine = wrappedLines.reduce((maxW, line) => {
    const w = ctx.measureText(line.map((t) => t.word).join(' ')).width;
    return Math.max(maxW, w);
  }, 0);

  const padX = 28;
  const padY = 16;
  const boxW = Math.min(maxBoxWidth, widestLine + padX * 2);
  const boxH = totalTextHeight + padY * 2;

  let centerY = height * 0.82;
  if (style.position === 'center') centerY = height * 0.5;
  else if (style.position === 'top') centerY = height * 0.17;

  ctx.globalAlpha = alpha;
  ctx.translate(width / 2, centerY + offsetY);
  ctx.scale(scale, scale);

  if (style.backgroundOpacity > 0.02) {
    const rgb = hexToRgb(style.backgroundBoxColor);
    ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${style.backgroundOpacity.toFixed(2)})`;
    const r = Math.min(18, boxH * 0.28);
    const x = -boxW / 2;
    const y = -boxH / 2;
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, r);
    ctx.fill();
  }

  ctx.shadowColor = style.animation === 'glow' ? style.accentColor : 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = style.shadowStrength;
  ctx.shadowOffsetY = style.animation === 'glow' ? 0 : 2;

  const segProgress = Math.max(0, Math.min(1, elapsed / segDur));
  let flatWordIndex = 0;
  const totalTokens = tokenList.length;

  wrappedLines.forEach((line, lineIdx) => {
    const lineY = -totalTextHeight / 2 + lineHeight * (lineIdx + 0.5);
    const fullStr = line.map((t) => t.word).join(' ');
    const lineWidth = ctx.measureText(fullStr).width;
    let cursorX = -lineWidth / 2;

    line.forEach((token, wordPosInLine) => {
      const piece = wordPosInLine < line.length - 1 ? `${token.word} ` : token.word;
      const pieceWidth = ctx.measureText(piece).width;

      let isHighlighted = false;
      if (style.animation === 'karaoke-highlight' || style.animation === 'glow') {
        if (token.timing) {
          isHighlighted = timeSec >= token.timing.startSec && timeSec <= token.timing.endSec + 0.08;
        } else {
          const approxWordPos = Math.floor(segProgress * totalTokens);
          isHighlighted = flatWordIndex <= approxWordPos;
        }
      }

      ctx.fillStyle = isHighlighted ? style.accentColor : style.textColor;
      ctx.fillText(piece, cursorX, lineY);
      cursorX += pieceWidth;
      flatWordIndex += 1;
    });
  });

  ctx.restore();
}

/**
 * Shared deterministic frame compositor used identically by both Interactive Preview and MP4 Export.
 */
export function renderVideoFrame(input: CompositorFrameInput): void {
  const {
    ctx,
    width,
    height,
    timeSec,
    scenes,
    segments,
    captionStyle,
    mediaMap,
    energyAtTime = 0.4,
    showAttributionWatermark = true,
  } = input;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#070912';
  ctx.fillRect(0, 0, width, height);

  const composite = getCompositeScenesAtTime(scenes, timeSec);
  const { activeScene, outgoingScene, transitionProgress } = composite;

  if (!activeScene) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#1e1b4b');
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (!outgoingScene || transitionProgress >= 0.999) {
    renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime);
  } else {
    const tType = activeScene.transitionIn;
    if (tType === 'fade-black') {
      if (transitionProgress < 0.5) {
        renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime);
        ctx.fillStyle = `rgba(0,0,0,${(transitionProgress * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime);
        ctx.fillStyle = `rgba(0,0,0,${((1 - transitionProgress) * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
    } else if (tType === 'slide-left') {
      const offset = width * transitionProgress;
      ctx.save();
      ctx.translate(-offset, 0);
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime);
      ctx.restore();

      ctx.save();
      ctx.translate(width - offset, 0);
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime);
      ctx.restore();
    } else {
      // Crossfade or zoom-dissolve
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime);
      ctx.save();
      ctx.globalAlpha = transitionProgress;
      if (tType === 'zoom-dissolve') {
        const s = 1.08 - 0.08 * transitionProgress;
        ctx.translate((width * (1 - s)) / 2, (height * (1 - s)) / 2);
        ctx.scale(s, s);
      }
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime);
      ctx.restore();
    }
  }

  // Soft edge vignette for polished cinema look
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.25,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Active lyric caption overlay strictly synced to timeSec
  const activeSegment = getActiveLyricAtTime(segments, timeSec);
  if (activeSegment && !activeSegment.isInstrumental) {
    drawLyricOverlay(ctx, width, height, activeSegment, timeSec, captionStyle);
  }

  // Unsplash attribution pill when active scene is Unsplash stock photography
  if (showAttributionWatermark && activeScene?.sourceType === 'unsplash' && activeScene.unsplashMeta) {
    ctx.save();
    const label = `Photo: ${activeScene.unsplashMeta.photographerName} / Unsplash`;
    ctx.font = '500 12px "Inter", system-ui, sans-serif';
    const textW = ctx.measureText(label).width;
    const x = width - textW - 24;
    const y = 16;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.roundRect(x - 10, y - 4, textW + 20, 22, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.fillText(label, x, y + 11);
    ctx.restore();
  }
}
