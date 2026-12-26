import { getActiveLyricAtTime, getCompositeScenesAtTime } from './timeline-helpers';
import type {
  CaptionStyleConfig,
  KenBurnsMotion,
  LyricSegment,
  TitleCardConfig,
  VisualEffectId,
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
  estimatedBpm?: number;
  titleCard?: TitleCardConfig;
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
  kenBurns: KenBurnsMotion,
  sceneProgress: number,
  motionIntensity: number,
  beatKick: number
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

  const p = Math.max(0, Math.min(1, sceneProgress));
  const amp = Math.max(0.15, Math.min(1.0, motionIntensity));
  let scale = 1.0 + beatKick;
  let shiftX = 0;
  let shiftY = 0;

  if (kenBurns === 'zoom-in') {
    scale += p * 0.13 * amp;
  } else if (kenBurns === 'zoom-out') {
    scale += (1 - p) * 0.13 * amp;
  } else if (kenBurns === 'pan-left') {
    scale += 0.09 * amp;
    shiftX = (0.5 - p) * canvasWidth * 0.075 * amp;
  } else if (kenBurns === 'pan-right') {
    scale += 0.09 * amp;
    shiftX = (p - 0.5) * canvasWidth * 0.075 * amp;
  } else if (kenBurns === 'pan-up') {
    scale += 0.09 * amp;
    shiftY = (0.5 - p) * canvasHeight * 0.075 * amp;
  } else if (kenBurns === 'pan-down') {
    scale += 0.09 * amp;
    shiftY = (p - 0.5) * canvasHeight * 0.075 * amp;
  } else if (kenBurns === 'beat-pulse') {
    scale += 0.03 + p * 0.06 * amp + beatKick * 1.35;
  } else if (kenBurns === 'ken-burns-drift') {
    scale += 0.04 + p * 0.1 * amp;
    shiftX = (p - 0.5) * canvasWidth * 0.05 * amp;
    shiftY = (0.5 - p) * canvasHeight * 0.035 * amp;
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

  const pulse = 1 + energy * 0.28;
  const cx1 = width * (0.3 + 0.14 * Math.sin(timeSec * 0.48));
  const cy1 = height * (0.38 + 0.1 * Math.cos(timeSec * 0.37));
  const orb1 = ctx.createRadialGradient(
    cx1,
    cy1,
    10,
    cx1,
    cy1,
    Math.max(width, height) * 0.44 * pulse
  );
  orb1.addColorStop(0, 'rgba(255,255,255,0.18)');
  orb1.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, width, height);
}

function buildCanvasFilterForTreatment(
  treatment: VisualEffectId,
  intensity: number,
  blurPx = 0
): string {
  const k = Math.max(0.15, Math.min(1.0, intensity));
  const parts: string[] = [];

  if (blurPx > 0.1) {
    parts.push(`blur(${blurPx.toFixed(1)}px)`);
  }

  switch (treatment) {
    case 'monochrome-noir':
      parts.push(`grayscale(${(0.75 + 0.25 * k).toFixed(2)})`);
      parts.push(`contrast(${(1.08 + 0.22 * k).toFixed(2)})`);
      parts.push('brightness(0.95)');
      break;
    case 'vibrant-pop':
      parts.push(`saturate(${(1.1 + 0.32 * k).toFixed(2)})`);
      parts.push(`contrast(${(1.04 + 0.14 * k).toFixed(2)})`);
      break;
    case 'cinematic-teal-amber':
      parts.push(`contrast(${(1.04 + 0.12 * k).toFixed(2)})`);
      parts.push(`saturate(${(0.96 + 0.14 * k).toFixed(2)})`);
      break;
    case 'warm-golden':
      parts.push(`sepia(${(0.18 * k).toFixed(2)})`);
      parts.push(`saturate(${(1.06 + 0.18 * k).toFixed(2)})`);
      parts.push('brightness(1.03)');
      break;
    case 'cool-nocturne':
      parts.push(`saturate(${(0.85 - 0.1 * k).toFixed(2)})`);
      parts.push(`contrast(${(1.05 + 0.1 * k).toFixed(2)})`);
      parts.push('brightness(0.93)');
      break;
    case 'film-grain':
      parts.push(`contrast(${(1.04 + 0.1 * k).toFixed(2)})`);
      parts.push(`sepia(${(0.12 * k).toFixed(2)})`);
      break;
    case 'soft-glow':
      parts.push(`brightness(${(1.02 + 0.06 * k).toFixed(2)})`);
      parts.push(`saturate(${(1.04 + 0.1 * k).toFixed(2)})`);
      break;
    case 'soft-focus-dream':
      parts.push(`blur(${(1.2 * k).toFixed(1)}px)`);
      parts.push(`brightness(${(1.02 + 0.04 * k).toFixed(2)})`);
      break;
    default:
      break;
  }

  return parts.length > 0 ? parts.join(' ') : 'none';
}

function applyPostColorGradeOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  treatment: VisualEffectId,
  intensity: number,
  timeSec: number,
  energy: number,
  beatReactive: boolean
) {
  const k = Math.max(0.15, Math.min(1.0, intensity));
  const beatBoost = beatReactive ? energy * 0.14 : 0;

  if (treatment === 'cinematic-teal-amber') {
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, `rgba(14, 116, 144, ${(0.22 * k).toFixed(3)})`);
    g.addColorStop(1, `rgba(217, 119, 6, ${(0.18 * k + beatBoost * 0.5).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (treatment === 'warm-golden') {
    const g = ctx.createRadialGradient(width * 0.25, height * 0.2, 20, width * 0.5, height * 0.5, width * 0.85);
    g.addColorStop(0, `rgba(251, 191, 36, ${(0.22 * k + beatBoost * 0.4).toFixed(3)})`);
    g.addColorStop(1, `rgba(120, 53, 15, ${(0.12 * k).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (treatment === 'cool-nocturne') {
    ctx.fillStyle = `rgba(30, 58, 138, ${(0.22 * k).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (treatment === 'duotone-plum-gold') {
    const g = ctx.createLinearGradient(0, height, width, 0);
    g.addColorStop(0, `rgba(88, 28, 135, ${(0.34 * k).toFixed(3)})`);
    g.addColorStop(1, `rgba(245, 158, 11, ${(0.24 * k + beatBoost * 0.5).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (treatment === 'duotone-cyan-violet') {
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, `rgba(6, 182, 212, ${(0.28 * k + beatBoost * 0.5).toFixed(3)})`);
    g.addColorStop(1, `rgba(139, 92, 246, ${(0.3 * k).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (treatment === 'soft-glow' || treatment === 'soft-focus-dream') {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.42, 16, width * 0.5, height * 0.42, Math.max(width, height) * 0.65);
    g.addColorStop(0, `rgba(255, 244, 229, ${(0.18 * k + beatBoost).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  // Deterministic organic 35mm grain flecks keyed to frame index (no random flicker variance on pause)
  if (treatment === 'film-grain') {
    const frameSeed = Math.floor(timeSec * 24) + 1;
    ctx.save();
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.045 * k).toFixed(3)})`;
    const count = 90;
    for (let i = 0; i < count; i++) {
      const hx = ((frameSeed * 9301 + i * 49297 + 233) % 233280) / 233280;
      const hy = ((frameSeed * 4391 + i * 19417 + 719) % 233280) / 233280;
      ctx.fillRect(Math.floor(hx * width), Math.floor(hy * height), 2, 2);
    }
    ctx.restore();
  }
}

function renderSingleSceneLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: VisualScene,
  timeSec: number,
  mediaMap: Map<string, LoadedSceneMedia>,
  energy: number,
  estimatedBpm: number,
  extraBlurPx = 0
) {
  const span = Math.max(0.25, scene.endSec - scene.startSec);
  const sceneProgress = Math.max(0, Math.min(1, (timeSec - scene.startSec) / span));
  const loaded = mediaMap.get(scene.id);
  const treatment: VisualEffectId = scene.visualEffect || 'none';
  const effectIntensity = scene.effectIntensity ?? 0.65;
  const motionIntensity = scene.motionIntensity ?? 0.7;
  const beatReactive = Boolean(scene.beatReactive || scene.kenBurns === 'beat-pulse');

  const beatFreqHz = Math.max(0.8, estimatedBpm / 60);
  const beatWave = Math.max(0, Math.sin(timeSec * Math.PI * beatFreqHz));
  const beatKick = beatReactive ? beatWave * energy * 0.045 : 0;

  ctx.save();
  const filterStr = buildCanvasFilterForTreatment(treatment, effectIntensity, extraBlurPx);
  if (filterStr !== 'none' && 'filter' in ctx) {
    ctx.filter = filterStr;
  }

  if (loaded?.kind === 'video' && loaded.videoEl && loaded.videoEl.readyState >= 2) {
    drawCoverSource(
      ctx,
      loaded.videoEl,
      loaded.videoEl.videoWidth || width,
      loaded.videoEl.videoHeight || height,
      width,
      height,
      scene.kenBurns === 'beat-pulse' ? 'beat-pulse' : 'static',
      sceneProgress,
      motionIntensity,
      beatKick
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
      sceneProgress,
      motionIntensity,
      beatKick
    );
  } else {
    drawAmbientGradientScene(ctx, width, height, scene, timeSec, energy);
  }
  ctx.restore();

  applyPostColorGradeOverlays(
    ctx,
    width,
    height,
    treatment,
    effectIntensity,
    timeSec,
    energy,
    beatReactive
  );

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

function drawTitleCardOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  titleCard: TitleCardConfig
) {
  if (!titleCard.enabled || !titleCard.title.trim()) return;
  const start = 0.25;
  const end = Math.max(2.0, titleCard.durationSec || 4.0);
  if (timeSec < start || timeSec > end) return;

  const fadeIn = Math.min(1, (timeSec - start) / 0.55);
  const fadeOut = Math.min(1, (end - timeSec) / 0.65);
  const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
  const slideOffset = (1 - fadeIn) * 14;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titlePx = Math.round(Math.min(width, height) * 0.056);
  const subPx = Math.round(titlePx * 0.5);
  const yCenter = height * 0.24 + slideOffset;

  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 18;
  ctx.font = `700 ${titlePx}px "Georgia", serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(titleCard.title.trim(), width / 2, yCenter);

  if (titleCard.artist.trim()) {
    ctx.font = `500 ${subPx}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#FCD34D';
    ctx.fillText(titleCard.artist.trim(), width / 2, yCenter + titlePx * 0.85);
  }
  ctx.restore();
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

  const baseFontPx = Math.round(
    Math.min(width, height) * 0.048 * Math.max(0.7, Math.min(1.6, style.fontSizeScale))
  );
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
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, r);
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
    estimatedBpm = 100,
    titleCard,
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
    renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
  } else {
    const p = Math.max(0, Math.min(1, transitionProgress));
    const tType = activeScene.transitionIn;

    if (tType === 'fade-black' || tType === 'fade-white') {
      const flashRgb = tType === 'fade-white' ? '255,248,238' : '0,0,0';
      if (p < 0.5) {
        renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
        ctx.fillStyle = `rgba(${flashRgb},${(p * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
        ctx.fillStyle = `rgba(${flashRgb},${((1 - p) * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
    } else if (tType === 'slide-left' || tType === 'slide-right' || tType === 'slide-up') {
      const dirX = tType === 'slide-left' ? -1 : tType === 'slide-right' ? 1 : 0;
      const dirY = tType === 'slide-up' ? -1 : 0;

      ctx.save();
      ctx.translate(dirX * width * p, dirY * height * p);
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.restore();

      ctx.save();
      ctx.translate(dirX * width * (p - 1), dirY * height * (p - 1));
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.restore();
    } else if (tType === 'wipe-horizontal' || tType === 'wipe-vertical') {
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.save();
      ctx.beginPath();
      if (tType === 'wipe-horizontal') {
        ctx.rect(0, 0, width * p, height);
      } else {
        ctx.rect(0, 0, width, height * p);
      }
      ctx.clip();
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.restore();
    } else if (tType === 'light-leak') {
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.save();
      ctx.globalAlpha = p;
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.restore();

      const leakStrength = Math.sin(p * Math.PI) * 0.72;
      const leakX = width * (0.2 + p * 0.65);
      const leak = ctx.createRadialGradient(leakX, height * 0.45, 10, leakX, height * 0.45, width * 0.7);
      leak.addColorStop(0, `rgba(253, 186, 116, ${leakStrength.toFixed(3)})`);
      leak.addColorStop(0.45, `rgba(244, 114, 182, ${(leakStrength * 0.45).toFixed(3)})`);
      leak.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = leak;
      ctx.fillRect(0, 0, width, height);
    } else if (tType === 'soft-blur') {
      const blurAmt = Math.sin(p * Math.PI) * 9;
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime, estimatedBpm, blurAmt);
      ctx.save();
      ctx.globalAlpha = p;
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm, blurAmt);
      ctx.restore();
    } else {
      // Crossfade or zoom-dissolve
      renderSingleSceneLayer(ctx, width, height, outgoingScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.save();
      ctx.globalAlpha = p;
      if (tType === 'zoom-dissolve') {
        const s = 1.12 - 0.12 * p;
        ctx.translate((width * (1 - s)) / 2, (height * (1 - s)) / 2);
        ctx.scale(s, s);
      }
      renderSingleSceneLayer(ctx, width, height, activeScene, timeSec, mediaMap, energyAtTime, estimatedBpm);
      ctx.restore();
    }
  }

  // Soft edge vignette (adjustable per scene, subtle beat amplification when active)
  const baseVig = activeScene?.vignetteStrength ?? 0.42;
  const vigAlpha = Math.max(0.1, Math.min(0.85, baseVig + (activeScene?.beatReactive ? energyAtTime * 0.12 : 0)));
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.25,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, `rgba(0,0,0,${vigAlpha.toFixed(3)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Optional Animated Title Card during track intro
  if (titleCard) {
    drawTitleCardOverlay(ctx, width, height, timeSec, titleCard);
  }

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
