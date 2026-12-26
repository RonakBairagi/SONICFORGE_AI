'use client';

import React, { useState } from 'react';
import {
  Mic,
  Plus,
  Scissors,
  GitMerge,
  Trash2,
  Play,
  Download,
  Upload,
  Clock,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  createClientId,
  formatTimestampPrecise,
  mergeLyricSegmentWithNext,
  parseTimedLyricsImport,
  roundTime,
  splitLyricSegment,
  updateLyricSegmentTiming,
} from '@/lib/video-creator/timeline-helpers';
import type { WhisperEngineChoice, WhisperProgressUpdate } from '@/lib/video-creator/whisper-client';
import type { LyricSegment } from '@/lib/video-creator/types';

interface LyricSyncEditorProps {
  hasAudio: boolean;
  durationSec: number;
  currentTimeSec: number;
  segments: LyricSegment[];
  onSegmentsChange: (next: LyricSegment[]) => void;
  onJumpToTime: (sec: number) => void;
  onRunWhisper: (language: string, engineChoice: WhisperEngineChoice) => Promise<void>;
  onCancelWhisper: () => void;
  isTranscribing: boolean;
  whisperProgress: WhisperProgressUpdate | null;
  whisperEngineLabel: string | null;
  whisperError: string | null;
}

function toSrtClock(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function LyricSyncEditor({
  hasAudio,
  durationSec,
  currentTimeSec,
  segments,
  onSegmentsChange,
  onJumpToTime,
  onRunWhisper,
  onCancelWhisper,
  isTranscribing,
  whisperProgress,
  whisperEngineLabel,
  whisperError,
}: LyricSyncEditorProps) {
  const [languageHint, setLanguageHint] = useState('auto');
  const [engineChoice, setEngineChoice] = useState<WhisperEngineChoice>('auto');
  const [showImportBox, setShowImportBox] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const handleAddLineAtPlayhead = () => {
    const startSec = roundTime(Math.min(Math.max(0, currentTimeSec), Math.max(0.2, durationSec - 0.5)));
    const endSec = roundTime(Math.min(durationSec || startSec + 3, startSec + 2.8));
    const next: LyricSegment = {
      id: createClientId('man'),
      startSec,
      endSec,
      text: 'New lyric line',
      timingSource: 'manual-edited',
    };
    onSegmentsChange([...segments, next].sort((a, b) => a.startSec - b.startSec));
  };

  const handleImportText = (raw: string) => {
    const parsed = parseTimedLyricsImport(raw, Math.max(10, durationSec));
    if (parsed.segments.length === 0) {
      setImportNotice('No lyric lines found in pasted text or subtitle file.');
      return;
    }
    onSegmentsChange(parsed.segments);
    setShowImportBox(false);
    setImportDraft('');
    setImportNotice(
      parsed.hasExplicitTimestamps
        ? `Imported ${parsed.segments.length} timed ${parsed.format.toUpperCase()} lines.`
        : `Added ${parsed.segments.length} draft lines. Click "Set In" while playing audio to lock exact timing.`
    );
  };

  const handleSrtFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleImportText(text);
    e.target.value = '';
  };

  const handleDownloadSrt = () => {
    if (segments.length === 0) return;
    const srtContent = segments
      .map(
        (seg, idx) =>
          `${idx + 1}\n${toSrtClock(seg.startSec)} --> ${toSrtClock(seg.endSec)}\n${seg.text}\n`
      )
      .join('\n');
    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sonicforge-lyrics.srt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const hasUntimedDrafts = segments.some((s) => s.timingSource === 'manual-untimed');

  return (
    <div className="space-y-4">
      {/* Whisper Auto-Transcription Bar */}
      <div className="rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Mic className="w-4 h-4 text-amber-400" />
              Whisper Web Vocal Transcription & Alignment
            </h3>
            <p className="text-xs text-slate-400">
              Uses WebGPU acceleration with automatic CPU WebAssembly fallback; manual SRT/LRC always ready.
            </p>
          </div>

          {whisperEngineLabel ? (
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              {whisperEngineLabel}
            </span>
          ) : (
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 text-slate-300 border border-white/10">
              {hasAudio ? 'Ready to transcribe' : 'Upload audio first'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={languageHint}
            onChange={(e) => setLanguageHint(e.target.value)}
            disabled={isTranscribing}
            aria-label="Vocal language hint"
            className="px-3 py-2 rounded-lg bg-slate-900/90 border border-white/15 text-xs text-slate-200 disabled:opacity-50"
          >
            <option value="auto">Auto-detect language</option>
            <option value="en">English</option>
            <option value="hi">Hindi (हिंदी)</option>
            <option value="bn">Bengali (বাংলা)</option>
            <option value="es">Spanish</option>
          </select>

          <select
            value={engineChoice}
            onChange={(e) => setEngineChoice(e.target.value as WhisperEngineChoice)}
            disabled={isTranscribing}
            aria-label="Whisper model preset"
            className="px-3 py-2 rounded-lg bg-slate-900/90 border border-white/15 text-xs text-slate-200 disabled:opacity-50"
          >
            <option value="auto">Whisper Auto (Fastest)</option>
            <option value="browser-tiny">Browser Whisper Tiny (Fast)</option>
            <option value="browser-base">Browser Whisper Base (Multilingual)</option>
          </select>

          <button
            type="button"
            disabled={!hasAudio || isTranscribing}
            onClick={() => onRunWhisper(languageHint, engineChoice)}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-plum-600 to-amber-500 text-white text-xs font-semibold flex items-center gap-2 hover:brightness-110 disabled:opacity-45 transition"
          >
            {isTranscribing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Transcribing...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Transcribe Vocals (Whisper Web)
              </>
            )}
          </button>

          {isTranscribing && (
            <button
              type="button"
              onClick={onCancelWhisper}
              className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs font-semibold hover:bg-rose-500/25 flex items-center gap-1.5"
            >
              <XCircle className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}

          <button
            type="button"
            disabled={!hasAudio}
            onClick={handleAddLineAtPlayhead}
            className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200 hover:bg-white/10 flex items-center gap-1.5 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Line @ {formatTimestampPrecise(currentTimeSec)}
          </button>

          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => setShowImportBox((v) => !v)}
            className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200 hover:bg-white/10 flex items-center gap-1.5 disabled:opacity-40"
          >
            <Upload className="w-3.5 h-3.5" />
            Import SRT / LRC / Text
          </button>

          {segments.length > 0 && (
            <button
              type="button"
              onClick={handleDownloadSrt}
              className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200 hover:bg-white/10 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export .SRT
            </button>
          )}
        </div>

        {isTranscribing && whisperProgress && (
          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between text-[11px] text-amber-300">
              <span>
                {whisperProgress.message}
                {whisperProgress.backendLabel ? ` [${whisperProgress.backendLabel}]` : ''}
              </span>
              <span className="font-mono">{whisperProgress.progressPercent}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-plum-500 to-amber-400 transition-all duration-200"
                style={{ width: `${Math.max(4, whisperProgress.progressPercent)}%` }}
              />
            </div>
          </div>
        )}

        {whisperError && !isTranscribing && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 p-2.5 text-xs text-rose-200 flex items-start justify-between gap-2">
            <span className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{whisperError}</span>
            </span>
            <button
              type="button"
              onClick={() => setShowImportBox(true)}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white shrink-0"
            >
              Import SRT/LRC
            </button>
          </div>
        )}

        {showImportBox && (
          <div className="rounded-xl bg-slate-950/70 border border-white/15 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200">
                Paste `.SRT` / `.LRC` timestamps or draft lines, or upload subtitle file:
              </span>
              <label className="text-xs px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 cursor-pointer text-amber-300">
                Browse .SRT / .LRC
                <input type="file" accept=".srt,.lrc,.txt" onChange={handleSrtFileUpload} className="hidden" />
              </label>
            </div>
            <textarea
              rows={4}
              value={importDraft}
              onChange={(e) => setImportDraft(e.target.value)}
              placeholder="[00:04.50] First sung line here&#10;[00:09.20] Second line follows..."
              className="w-full rounded-lg bg-black/50 border border-white/10 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/50"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleImportText(importDraft)}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:brightness-110"
              >
                Apply Lyrics
              </button>
            </div>
          </div>
        )}

        {importNotice && (
          <p className="text-xs text-amber-300 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {importNotice}
          </p>
        )}

        {hasUntimedDrafts && (
          <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5 flex items-start gap-2">
            <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Some pasted lines are marked as manual drafts. Press Play on the preview and click{' '}
              <strong>Set In</strong> / <strong>Set Out</strong> on each line to stamp exact vocal timing.
            </span>
          </div>
        )}
      </div>

      {/* Lyric Timeline List */}
      {segments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 p-6 text-center space-y-1.5">
          <p className="text-sm text-slate-300 font-medium">No vocal captions on timeline yet</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Click <strong>Transcribe Vocals (Whisper Web)</strong> to extract timestamps from your audio, import a
            `.SRT` / `.LRC` file, or keep no captions for pure instrumental visuals.
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
          {segments.map((seg, idx) => {
            const isActive = currentTimeSec >= seg.startSec && currentTimeSec <= seg.endSec;
            return (
              <div
                key={seg.id}
                className={`rounded-xl p-2.5 border transition space-y-2 ${
                  isActive
                    ? 'bg-plum-900/40 border-amber-400/50 shadow-sm'
                    : 'bg-black/25 border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onJumpToTime(seg.startSec)}
                    className="w-6 h-6 rounded bg-white/5 hover:bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0"
                    title="Jump preview to this line"
                  >
                    <Play className="w-3 h-3" />
                  </button>

                  <div className="flex items-center gap-1 text-[11px] font-mono">
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={Math.max(0.2, durationSec)}
                      value={seg.startSec}
                      onChange={(e) =>
                        onSegmentsChange(
                          updateLyricSegmentTiming(
                            segments,
                            seg.id,
                            { startSec: Number.parseFloat(e.target.value) || 0 },
                            durationSec
                          )
                        )
                      }
                      aria-label={`Line ${idx + 1} start seconds`}
                      className="w-16 px-1.5 py-1 rounded bg-slate-900 border border-white/15 text-slate-200"
                    />
                    <span className="text-slate-500">→</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={Math.max(0.5, durationSec)}
                      value={seg.endSec}
                      onChange={(e) =>
                        onSegmentsChange(
                          updateLyricSegmentTiming(
                            segments,
                            seg.id,
                            { endSec: Number.parseFloat(e.target.value) || seg.startSec + 1 },
                            durationSec
                          )
                        )
                      }
                      aria-label={`Line ${idx + 1} end seconds`}
                      className="w-16 px-1.5 py-1 rounded bg-slate-900 border border-white/15 text-slate-200"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onSegmentsChange(
                        updateLyricSegmentTiming(
                          segments,
                          seg.id,
                          { startSec: roundTime(currentTimeSec) },
                          durationSec
                        )
                      )
                    }
                    className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-sky-300 border border-white/10"
                    title="Stamp start time to current playhead"
                  >
                    Set In
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onSegmentsChange(
                        updateLyricSegmentTiming(
                          segments,
                          seg.id,
                          { endSec: roundTime(Math.max(seg.startSec + 0.3, currentTimeSec)) },
                          durationSec
                        )
                      )
                    }
                    className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-emerald-300 border border-white/10"
                    title="Stamp end time to current playhead"
                  >
                    Set Out
                  </button>

                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400">
                    {seg.timingSource === 'manual-untimed'
                      ? 'draft'
                      : seg.words && seg.words.length > 0
                      ? `${(seg.endSec - seg.startSec).toFixed(1)}s • word-sync`
                      : `${(seg.endSec - seg.startSec).toFixed(1)}s • line-sync`}
                  </span>

                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSegmentsChange(splitLyricSegment(segments, seg.id, durationSec))}
                      className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-white/10"
                      title="Split line into two"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    {idx < segments.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onSegmentsChange(mergeLyricSegmentWithNext(segments, seg.id, durationSec))}
                        className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-white/10"
                        title="Merge with next line"
                      >
                        <GitMerge className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSegmentsChange(segments.filter((item) => item.id !== seg.id))}
                      className="p-1 rounded text-rose-400/80 hover:text-rose-300 hover:bg-rose-500/10"
                      title="Remove line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={seg.text}
                  onChange={(e) =>
                    onSegmentsChange(
                      updateLyricSegmentTiming(segments, seg.id, { text: e.target.value }, durationSec)
                    )
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950/75 border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-amber-400/50"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
