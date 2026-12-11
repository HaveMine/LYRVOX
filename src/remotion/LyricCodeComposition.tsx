import React, { useEffect, useMemo, useState } from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { AudioData } from '@remotion/media-utils';
import { useAudioData, visualizeAudio } from '@remotion/media-utils';
import { getThemePalette, LANGUAGE_META } from '../core/themes.js';
import { computeVisibleChars, resolveCueEndSec, scheduleCueLines } from '../core/timing.js';
import type { LyricVideoProps, TokenizedLine } from '../core/types.js';
import { AudioBars } from './components/AudioBars.js';
import { CodeLine } from './components/CodeLine.js';
import { liveTokenizeCode } from './liveHighlight.js';

interface FlattenedLine {
  lineNumber: number;
  cueId: number;
  line: TokenizedLine;
  cueStartFrame: number;
  cueEndFrame: number;
  lineStartFrame: number;
  lineEndFrame: number;
  lineStartSec: number;
  lyricStartSec: number;
  lineEndSec: number;
  prefixLen: number;
  emphasis: 'normal' | 'intense' | 'error';
  isHeader?: boolean;
}

function formatClock(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.floor(Math.max(0, sec) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const LOCAL_FONT_FAMILY = 'JetBrainsMonoLocal';
let localFontsPromise: Promise<void> | null = null;

function ensureLocalFontsLoaded(): Promise<void> {
  if (localFontsPromise) return localFontsPromise;
  if (typeof window === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) {
    localFontsPromise = Promise.resolve();
    return localFontsPromise;
  }

  const specs: Array<{ file: string; weight: string; style: string }> = [
    { file: 'fonts/JetBrainsMono-Regular.woff2', weight: '400', style: 'normal' },
    { file: 'fonts/JetBrainsMono-Regular.woff2', weight: '500', style: 'normal' },
    { file: 'fonts/JetBrainsMono-Bold.woff2', weight: '600', style: 'normal' },
    { file: 'fonts/JetBrainsMono-Bold.woff2', weight: '700', style: 'normal' },
    { file: 'fonts/JetBrainsMono-Italic.woff2', weight: '400', style: 'italic' },
  ];

  localFontsPromise = Promise.all(
    specs.map(async (spec) => {
      try {
        const face = new FontFace(LOCAL_FONT_FAMILY, `url(${staticFile(spec.file)}) format('woff2')`, {
          weight: spec.weight,
          style: spec.style,
        });
        const loaded = await face.load();
        document.fonts.add(loaded);
      } catch {
      }
    }),
  ).then(() => undefined);

  return localFontsPromise;
}

const LyricCodeScene: React.FC<
  LyricVideoProps & { audioSrc: string | null; audioData: AudioData | null }
> = (props) => {
  const [fontHandle] = useState(() => delayRender('Loading local JetBrains Mono fonts'));
  useEffect(() => {
    let active = true;
    ensureLocalFontsLoaded().finally(() => {
      if (active) continueRender(fontHandle);
    });
    return () => {
      active = false;
    };
  }, [fontHandle]);

  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const { visualStyle, mode, language, cues, audioSrc, audioData } = props;
  const cameraMode = props.cameraMode ?? 'cinematic-3d';
  const isCinematic3d = cameraMode === 'cinematic-3d';
  const theme = getThemePalette(props.themeName ?? props.theme?.name ?? 'tokyo-night');

  const currentSec = frame / fps;
  const totalSec = durationInFrames / fps;
  const progressRatio = Math.min(1, frame / Math.max(1, durationInFrames - 1));

  const { spectrum, bassEnergy } = useMemo(() => {
    const barCount = 24;
    if (audioData && audioSrc) {
      const raw = visualizeAudio({
        fps,
        frame,
        audioData,
        numberOfSamples: 32,
        smoothing: true,
      });
      const sliced = raw.slice(0, barCount).map((v) => Math.min(1, Math.pow(v, 0.72) * 1.45));
      const bass =
        (raw[0] + raw[1] + raw[2] + raw[3]) / 4;
      return {
        spectrum: sliced,
        bassEnergy: Math.min(1, Math.pow(bass, 0.75) * 1.6),
      };
    }
    const fallbackBars = Array.from({ length: barCount }, (_, i) => {
      const wave = 0.25 + 0.35 * Math.abs(Math.sin(frame * 0.08 + i * 0.45));
      return wave;
    });
    const fallbackBass = 0.25 + 0.25 * Math.sin(frame * 0.12);
    return { spectrum: fallbackBars, bassEnergy: fallbackBass };
  }, [audioData, audioSrc, fps, frame]);

  const isPortrait = height > width;
  const isSquare = Math.abs(width - height) < 40;
  const fontSize = isPortrait ? 27 : isSquare ? 24 : 26;
  const lineHeight = Math.round(fontSize * 1.62);

  const flattened = useMemo<FlattenedLine[]>(() => {
    const items: FlattenedLine[] = [];
    const prefix = LANGUAGE_META[language].commentPrefix;
    let lineNo = 1;

    const headerStrings =
      visualStyle === 'terminal'
        ? [
          `$ lyrvox play "${props.title}" --artist "${props.artist}"`,
          `${prefix} mode=${mode} | lang=${language} | ${fps}fps`,
        ]
        : [
          `${prefix} ♫ ${props.title} — ${props.artist}`,
          `${prefix} mode: ${mode} | theme: ${theme.label} | ${fps}fps`,
        ];

    for (const h of headerStrings) {
      items.push({
        lineNumber: lineNo++,
        cueId: -1,
        line: {
          raw: h,
          isComment: true,
          kind: 'comment',
          tokens: [{ content: h, color: theme.muted }],
        },
        cueStartFrame: 0,
        cueEndFrame: durationInFrames,
        lineStartFrame: 0,
        lineEndFrame: Math.round(fps * 0.35),
        lineStartSec: 0,
        lyricStartSec: 0,
        lineEndSec: 0.35,
        prefixLen: 0,
        emphasis: 'normal',
        isHeader: true,
      });
    }

    items.push({
      lineNumber: lineNo++,
      cueId: -1,
      line: { raw: '', tokens: [{ content: ' ', color: theme.fg }] },
      cueStartFrame: 0,
      cueEndFrame: durationInFrames,
      lineStartFrame: 0,
      lineEndFrame: 1,
      lineStartSec: 0,
      lyricStartSec: 0,
      lineEndSec: 0.05,
      prefixLen: 0,
      emphasis: 'normal',
      isHeader: true,
    });

    let prevTypingEndSec = 0;

    for (let cueIdx = 0; cueIdx < cues.length; cueIdx++) {
      const cue = cues[cueIdx];
      const nextCue = cues[cueIdx + 1];
      const preTokenizedMatches =
        Array.isArray(cue.lines) &&
        cue.lines.length > 0 &&
        props.theme?.name === theme.name &&
        cue.lines.map((l) => l.raw).join('\n') === cue.codeText;

      const resolvedLines: TokenizedLine[] = preTokenizedMatches
        ? cue.lines!
        : liveTokenizeCode(cue.codeText ?? cue.originalLyric ?? '', language, theme, cue.emphasis);

      const safeEndSec = resolveCueEndSec(cue.startSec, cue.endSec, nextCue?.startSec);
      const scheduled = scheduleCueLines(
        resolvedLines.map((l) => l.raw),
        cue.startSec,
        safeEndSec,
        cue.originalLyric ?? '',
        prevTypingEndSec,
      );
      prevTypingEndSec = scheduled.typingEndSec;

      const cueStartFrame = Math.max(1, Math.round(scheduled.effectiveStartSec * fps));
      const cueEndFrame = Math.max(
        cueStartFrame + 18,
        Math.round(scheduled.typingEndSec * fps),
        Math.round(safeEndSec * fps),
      );

      for (let idxLine = 0; idxLine < resolvedLines.length; idxLine++) {
        const line = resolvedLines[idxLine];
        const st = scheduled.lines[idxLine];
        const lineStartFrame = Math.max(1, Math.round(st.startSec * fps));
        const lineEndFrame = Math.max(lineStartFrame + 2, Math.round(st.endSec * fps));
        items.push({
          lineNumber: lineNo++,
          cueId: cue.id,
          line,
          cueStartFrame,
          cueEndFrame,
          lineStartFrame,
          lineEndFrame,
          lineStartSec: st.startSec,
          lyricStartSec: st.lyricStartSec,
          lineEndSec: st.endSec,
          prefixLen: st.prefixLen,
          emphasis: cue.emphasis,
        });
      }

      items.push({
        lineNumber: lineNo++,
        cueId: cue.id,
        line: { raw: '', tokens: [{ content: ' ', color: theme.fg }] },
        cueStartFrame,
        cueEndFrame,
        lineStartFrame: cueStartFrame,
        lineEndFrame: cueStartFrame + 1,
        lineStartSec: scheduled.effectiveStartSec,
        lyricStartSec: scheduled.effectiveStartSec,
        lineEndSec: scheduled.effectiveStartSec + 0.05,
        prefixLen: 0,
        emphasis: cue.emphasis,
      });
    }

    return items;
  }, [cues, durationInFrames, fps, language, mode, props.artist, props.theme?.name, props.title, theme, visualStyle]);

  let activeCueId = -1;
  let activeEmphasis: 'normal' | 'intense' | 'error' = 'normal';
  let activeLineIdx = 0;

  for (let i = 0; i < flattened.length; i++) {
    const item = flattened[i];
    if (item.isHeader) continue;
    if (frame >= item.cueStartFrame) {
      activeCueId = item.cueId;
      activeEmphasis = item.emphasis;
    }
    if (frame >= item.lineStartFrame && item.line.raw.length > 0) {
      activeLineIdx = i;
    }
  }

  const outerPadX = isPortrait ? 44 : 88;
  const outerPadY = isPortrait ? 110 : 56;
  const windowHeight = height - outerPadY * 2;
  const chromeHeight = visualStyle === 'vscode' ? 114 : 74;
  const footerHeight = 78;
  const codeViewportHeight = windowHeight - chromeHeight - footerHeight;
  const targetY = Math.round(codeViewportHeight * 0.52);

  const computeScrollAt = (f: number): number => {
    let idxAtF = 0;
    for (let i = 0; i < flattened.length; i++) {
      const item = flattened[i];
      if (item.isHeader) continue;
      if (f >= item.lineStartFrame && item.line.raw.length > 0) {
        idxAtF = i;
      }
    }
    const rawTarget = Math.max(0, idxAtF * lineHeight - targetY);
    const activeAtF = flattened[idxAtF];
    const sp = spring({
      frame: Math.max(0, f - (activeAtF?.lineStartFrame ?? 0)),
      fps,
      config: { damping: 20, stiffness: 190, mass: 0.7 },
    });
    const prevTarget = Math.max(0, (idxAtF - 1) * lineHeight - targetY);
    return idxAtF > 0 ? interpolate(sp, [0, 1], [prevTarget, rawTarget]) : 0;
  };

  const scrollOffset = computeScrollAt(frame);

  const activeItem = flattened[activeLineIdx];
  const isErrorActive = activeEmphasis === 'error';
  const framesSinceCueStart = activeItem ? frame - activeItem.cueStartFrame : 999;
  const shakeX =
    isErrorActive && framesSinceCueStart >= 0 && framesSinceCueStart < 14
      ? Math.sin(framesSinceCueStart * 2.7) * (1 - framesSinceCueStart / 14) * 7
      : 0;

  const cameraRig = useMemo(() => {
    if (!isCinematic3d) {
      return {
        scale: 1,
        shiftX: 0,
        shiftY: 0,
        scrollX: 0,
        rotateX: 0,
        rotateY: 0,
        rotateZ: 0,
        engagement: 0,
      };
    }

    const charWidth = fontSize * 0.602;
    const linePadLeft = visualStyle === 'vscode' ? 19 : 24;
    const gutterWidth =
      visualStyle === 'vscode'
        ? Math.round(fontSize * 2.2)
        : Math.round(fontSize * 1.15);

    const nonHeaderLines = flattened.filter((item) => !item.isHeader && item.line.raw.length > 0);
    const firstCueStart = nonHeaderLines.length > 0 ? nonHeaderLines[0].lineStartFrame : Math.round(fps * 0.5);
    const lastLineEnd =
      nonHeaderLines.length > 0
        ? nonHeaderLines[nonHeaderLines.length - 1].lineEndFrame
        : durationInFrames;
    const outroStart = Math.max(
      firstCueStart + Math.round(fps * 1.2),
      Math.min(durationInFrames - Math.round(fps * 1.95), lastLineEnd + Math.round(fps * 0.4)),
    );

    const targetZoom = isPortrait ? 1.85 : isSquare ? 1.95 : 2.15;
    const windowWidth = width - outerPadX * 2;
    const safeHalfW = width / (2 * targetZoom) + width * 0.04;
    const minTrackedX = outerPadX + safeHalfW;
    const maxTrackedX = Math.max(minTrackedX, width - outerPadX - safeHalfW);
    const scrollXThreshold = Math.min(windowWidth - 140, Math.max(180, maxTrackedX - outerPadX));

    const rawCameraSample = (f: number) => {
      const clampedF = Math.max(0, Math.min(durationInFrames - 1, f));
      let idxAtF = 0;
      let nextStartF = durationInFrames;
      for (let i = 0; i < flattened.length; i++) {
        const item = flattened[i];
        if (item.isHeader || item.line.raw.length === 0) continue;
        if (clampedF >= item.lineStartFrame) {
          idxAtF = i;
        } else if (nextStartF === durationInFrames) {
          nextStartF = item.lineStartFrame;
        }
      }

      const item = flattened[idxAtF];
      const totalLen = item ? item.line.raw.length : 0;
      const charsAtF =
        item && !item.isHeader
          ? computeVisibleChars(clampedF / fps, totalLen, {
              startSec: item.lineStartSec,
              lyricStartSec: item.lyricStartSec,
              endSec: item.lineEndSec,
              prefixLen: item.prefixLen,
            })
          : 0;
      const scr = computeScrollAt(clampedF);

      const rawXInWindow = linePadLeft + gutterWidth + charsAtF * charWidth;
      const rawScrollX = Math.max(0, rawXInWindow - scrollXThreshold);
      const visibleCursorX = outerPadX + rawXInWindow - rawScrollX;
      const cursorX = Math.max(minTrackedX, Math.min(maxTrackedX, visibleCursorX));
      const cursorY = outerPadY + chromeHeight + 28 + idxAtF * lineHeight + lineHeight * 0.5 - scr;

      let eng = 1;
      const introRamp = Math.max(Math.round(fps * 0.45), Math.min(Math.round(fps * 0.8), firstCueStart));
      if (clampedF < firstCueStart) {
        eng = interpolate(
          clampedF,
          [Math.max(0, firstCueStart - introRamp), firstCueStart],
          [0, 1],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
        );
      } else if (clampedF >= outroStart && durationInFrames - outroStart >= Math.round(fps * 0.9)) {
        eng = interpolate(
          clampedF,
          [outroStart, Math.min(durationInFrames - Math.round(fps * 0.65), outroStart + Math.round(fps * 0.85))],
          [1, 0],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
        );
      } else if (
        item &&
        !item.isHeader &&
        nextStartF - item.cueEndFrame > fps * 3.5 &&
        nextStartF - item.lineEndFrame > fps * 4.5
      ) {
        const breakStart = item.lineEndFrame + Math.round(fps * 0.7);
        const breakEnd = nextStartF - Math.round(fps * 0.55);
        if (clampedF > breakStart && clampedF < breakEnd) {
          const outP = interpolate(clampedF, [breakStart, breakStart + Math.round(fps * 0.75)], [1, 0.3], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          const inP = interpolate(clampedF, [breakEnd - Math.round(fps * 0.65), breakEnd], [0.3, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          eng = Math.max(outP, inP);
          if (clampedF > breakStart + Math.round(fps * 0.75) && clampedF < breakEnd - Math.round(fps * 0.65)) {
            eng = 0.3;
          }
        }
      }

      const focusX = width * 0.52;
      const focusY = height * 0.5;
      return {
        shiftX: focusX - cursorX,
        shiftY: focusY - cursorY,
        scrollX: rawScrollX,
        charRatio: Math.min(1, charsAtF / 34),
        engagement: eng,
      };
    };

    const windowLen = 18;
    const tau = 5.0;
    let wSum = 0;
    let accShiftX = 0;
    let accShiftY = 0;
    let accScrollX = 0;
    let accCharRatio = 0;
    let accEng = 0;

    for (let k = 0; k < windowLen; k++) {
      const w = Math.exp(-k / tau);
      const sample = rawCameraSample(frame - k);
      accShiftX += sample.shiftX * w;
      accShiftY += sample.shiftY * w;
      accScrollX += sample.scrollX * w;
      accCharRatio += sample.charRatio * w;
      accEng += sample.engagement * w;
      wSum += w;
    }

    const smoothShiftX = accShiftX / wSum;
    const smoothShiftY = accShiftY / wSum;
    const smoothScrollX = accScrollX / wSum;
    const smoothCharRatio = accCharRatio / wSum;
    const smoothEng = accEng / wSum;

    const tSec = frame / fps;
    const floatX = Math.sin(tSec * 1.15) * 1.6;
    const floatY = Math.cos(tSec * 0.85) * 2.1;
    const floatZ = Math.sin(tSec * 0.7 + 0.8) * 1.05;

    const yawFollow = (smoothCharRatio - 0.5) * -7.5;
    const scale = 1 + (targetZoom - 1) * smoothEng + bassEnergy * 0.055 * smoothEng;

    return {
      scale,
      shiftX: smoothShiftX * smoothEng,
      shiftY: smoothShiftY * smoothEng,
      scrollX: smoothScrollX * smoothEng,
      rotateX: (11.5 + floatX) * smoothEng,
      rotateY: (-10.5 + yawFollow + floatY) * smoothEng,
      rotateZ: (-5.5 + floatZ) * smoothEng,
      engagement: smoothEng,
    };
  }, [
    bassEnergy,
    chromeHeight,
    durationInFrames,
    flattened,
    fontSize,
    fps,
    frame,
    height,
    isCinematic3d,
    isPortrait,
    isSquare,
    lineHeight,
    outerPadX,
    outerPadY,
    visualStyle,
    width,
  ]);

  const cursorBlink = Math.floor(frame / (fps * 0.42)) % 2 === 0;
  const glowSpread = 28 + Math.round(bassEnergy * 48);
  const activeGlowColor = isErrorActive ? 'rgba(247, 118, 142, 0.42)' : theme.glow;

  const currentLyricText =
    cues.find((c) => c.id === activeCueId)?.originalLyric ?? '';
  const albumArtSrc =
    props.showAlbumArt && props.albumArtFileName ? staticFile(props.albumArtFileName) : null;
  const watermarkText = props.watermark?.trim() || '⎇ main';
  const secondaryTabText = props.watermark?.trim()
    ? `${props.watermark.trim().replace(/^[@#⎇\s]+/, '').slice(0, 20) || 'studio'}.log`
    : 'beat_sync.log';

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bg,
        fontFamily:
          `"${LOCAL_FONT_FAMILY}", "JetBrains Mono", "Fira Code", "Cascadia Code", "DejaVu Sans Mono", ui-monospace, SFMono-Regular, Menlo, monospace`,
        color: theme.fg,
        overflow: 'hidden',
      }}
    >
      {audioSrc && <Audio src={audioSrc} />}

      {albumArtSrc && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
            pointerEvents: 'none',
          }}
        >
          <Img
            src={albumArtSrc}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              filter: 'blur(46px) saturate(1.35) brightness(0.55)',
              transform: `scale(${(1.16 + bassEnergy * 0.04).toFixed(3)})`,
              opacity: 0.34 + bassEnergy * 0.16,
            }}
          />
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at 20% 18%, ${activeGlowColor} 0%, transparent 52%), radial-gradient(circle at 82% 84%, ${theme.glow} 0%, transparent 55%)`,
          opacity: 0.45 + bassEnergy * 0.45,
        }}
      />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `radial-gradient(${theme.border} 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
          opacity: 0.28,
        }}
      />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          perspective: isCinematic3d ? `${isPortrait ? 950 : 1150}px` : 'none',
          perspectiveOrigin: '50% 50%',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transformOrigin: '50% 50%',
            transformStyle: isCinematic3d ? 'preserve-3d' : 'flat',
            transform: isCinematic3d
              ? `rotateX(${cameraRig.rotateX.toFixed(3)}deg) rotateY(${cameraRig.rotateY.toFixed(3)}deg) rotateZ(${cameraRig.rotateZ.toFixed(3)}deg) scale(${cameraRig.scale.toFixed(4)}) translate3d(${(cameraRig.shiftX + shakeX).toFixed(2)}px, ${cameraRig.shiftY.toFixed(2)}px, 0px)`
              : `translateX(${shakeX}px)`,
            willChange: 'transform',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: outerPadX,
              right: outerPadX,
              top: outerPadY,
              bottom: outerPadY,
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: theme.editorBg,
              borderRadius: 22,
              border: `1.5px solid ${isErrorActive ? theme.error : theme.border}`,
              boxShadow: `0 28px 90px rgba(0, 0, 0, 0.65), 0 0 ${glowSpread}px ${activeGlowColor}`,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                backgroundColor: theme.chromeBg,
                borderBottom: `1px solid ${theme.border}`,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  height: 58,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingLeft: 22,
                  paddingRight: 22,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 14, height: 14, borderRadius: 99, backgroundColor: '#ff5f56' }} />
                  <div style={{ width: 14, height: 14, borderRadius: 99, backgroundColor: '#ffbd2e' }} />
                  <div style={{ width: 14, height: 14, borderRadius: 99, backgroundColor: '#27c93f' }} />
                  {albumArtSrc && (
                    <Img
                      src={albumArtSrc}
                      style={{
                        width: 28,
                        height: 28,
                        marginLeft: 10,
                        borderRadius: 6,
                        objectFit: 'cover',
                        border: `1px solid ${theme.border}`,
                        boxShadow: `0 2px 10px rgba(0, 0, 0, 0.45)`,
                      }}
                    />
                  )}
                  <span
                    style={{
                      marginLeft: albumArtSrc ? 4 : 14,
                      fontSize: 17,
                      color: theme.muted,
                      fontWeight: 500,
                    }}
                  >
                    {visualStyle === 'terminal'
                      ? `lyrvox@linux:~/tracks — ${props.fileName}`
                      : `${props.artist} — ${props.title}`}
                  </span>
                </div>

                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    padding: '5px 12px',
                    borderRadius: 99,
                    backgroundColor: isErrorActive
                      ? 'rgba(247, 118, 142, 0.16)'
                      : 'rgba(122, 162, 247, 0.14)',
                    color: isErrorActive ? theme.error : theme.accent,
                    border: `1px solid ${isErrorActive ? theme.error : theme.border}`,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                  }}
                >
                  {isErrorActive ? 'ERR • PULSE' : `${mode} • ${LANGUAGE_META[language].displayName}`}
                </div>
              </div>

              {visualStyle === 'vscode' && (
                <div
                  style={{
                    height: 54,
                    display: 'flex',
                    alignItems: 'flex-end',
                    paddingLeft: 18,
                    paddingRight: 18,
                    gap: 8,
                    backgroundColor: theme.sidebarBg,
                    borderTop: `1px solid ${theme.border}`,
                  }}
                >
                  <div
                    style={{
                      height: 46,
                      paddingLeft: 18,
                      paddingRight: 20,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      backgroundColor: theme.editorBg,
                      borderTop: `2.5px solid ${isErrorActive ? theme.error : theme.accent}`,
                      borderLeft: `1px solid ${theme.border}`,
                      borderRight: `1px solid ${theme.border}`,
                      borderTopLeftRadius: 8,
                      borderTopRightRadius: 8,
                      fontSize: 17,
                      color: theme.fg,
                      fontWeight: 600,
                    }}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 99,
                        backgroundColor: theme.accent,
                        boxShadow: `0 0 10px ${theme.accent}`,
                      }}
                    />
                    {props.fileName}
                  </div>

                  <div
                    style={{
                      height: 44,
                      paddingLeft: 16,
                      paddingRight: 16,
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: 15,
                      color: theme.muted,
                    }}
                  >
                    {secondaryTabText}
                  </div>

                  <div style={{ flex: 1 }} />

                  <div
                    style={{
                      height: 44,
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: 14,
                      color: theme.muted,
                    }}
                  >
                    src › tracks › {props.fileName}
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                position: 'relative',
                flex: 1,
                overflow: 'hidden',
                paddingTop: 28,
                paddingBottom: 28,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 44,
                  background: `linear-gradient(to bottom, ${theme.editorBg}, transparent)`,
                  zIndex: 4,
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: 70,
                  background: `linear-gradient(to top, ${theme.editorBg}, transparent)`,
                  zIndex: 4,
                  pointerEvents: 'none',
                }}
              />

              <div
                style={{
                  transform: `translate3d(${(-cameraRig.scrollX).toFixed(2)}px, ${(-scrollOffset).toFixed(2)}px, 0px)`,
                  minWidth: isCinematic3d ? 'max-content' : undefined,
                  willChange: 'transform',
                }}
              >
                {(() => {
                  let nonEmptyCounter = 0;
                  const contentIndex = flattened.map((fItem) => {
                    if (fItem.line.raw.length > 0) nonEmptyCounter++;
                    return nonEmptyCounter;
                  });
                  const activeContentIdx = contentIndex[activeLineIdx] ?? 0;

                  return flattened.map((item, idx) => {
                  const isFuture = frame < item.lineStartFrame;
                  const isActiveCue =
                    item.isHeader || item.cueId === activeCueId;
                  const isActiveLine = idx === activeLineIdx && !item.isHeader;

                  const totalLen = item.line.raw.length;
                  const isCompletedPastLine = idx < activeLineIdx;
                  const visibleChars =
                    item.isHeader || isCompletedPastLine
                      ? totalLen
                      : computeVisibleChars(currentSec, totalLen, {
                          startSec: item.lineStartSec,
                          lyricStartSec: item.lyricStartSec,
                          endSec: item.lineEndSec,
                          prefixLen: item.prefixLen,
                        });

                  const nonEmptyDist = Math.abs((contentIndex[idx] ?? 0) - activeContentIdx);
                  const dofBlur = isCinematic3d
                    ? nonEmptyDist === 0 || isActiveCue
                      ? 0
                      : nonEmptyDist === 1
                        ? 0.35 * cameraRig.engagement
                        : nonEmptyDist === 2
                          ? 0.8 * cameraRig.engagement
                          : 1.3 * cameraRig.engagement
                    : 0;
                  const lineOpacity = isCinematic3d
                    ? nonEmptyDist === 0
                      ? 1
                      : isActiveCue
                        ? 0.9
                        : nonEmptyDist === 1
                          ? 1 - 0.18 * cameraRig.engagement
                          : nonEmptyDist === 2
                            ? 1 - 0.36 * cameraRig.engagement
                            : Math.max(0.42, 1 - 0.54 * cameraRig.engagement)
                    : isActiveCue
                      ? 1
                      : 0.58;

                  return (
                    <CodeLine
                      key={`${item.cueId}-${item.lineNumber}`}
                      lineNumber={item.lineNumber}
                      line={item.line}
                      visibleChars={visibleChars}
                      isActiveLine={isActiveLine}
                      isActiveCue={isActiveCue}
                      isFuture={isFuture}
                      showCursor={isActiveLine}
                      cursorVisible={cursorBlink}
                      fontSize={fontSize}
                      lineHeight={lineHeight}
                      theme={theme}
                      visualStyle={visualStyle}
                      cinematic3d={isCinematic3d}
                      blurPx={dofBlur}
                      dimOpacity={lineOpacity}
                    />
                  );
                });
                })()}
              </div>

              {visualStyle === 'terminal' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backgroundImage:
                      'repeating-linear-gradient(0deg, rgba(0,0,0,0.12) 0px, rgba(0,0,0,0.12) 1px, transparent 1px, transparent 4px)',
                    pointerEvents: 'none',
                    zIndex: 5,
                  }}
                />
              )}
            </div>

            <div
              style={{
                height: footerHeight,
                backgroundColor: theme.chromeBg,
                borderTop: `1px solid ${theme.border}`,
                paddingLeft: 24,
                paddingRight: 24,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: 10,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: 4,
                  borderRadius: 99,
                  backgroundColor: theme.border,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${(progressRatio * 100).toFixed(2)}%`,
                    height: '100%',
                    backgroundColor: isErrorActive ? theme.error : theme.accent,
                    boxShadow: `0 0 12px ${isErrorActive ? theme.error : theme.accent}`,
                  }}
                />
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 15,
                  color: theme.muted,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <span style={{ color: theme.accent, fontWeight: 700 }}>{watermarkText}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums', color: theme.fg }}>
                    {formatClock(currentSec)} / {formatClock(totalSec)}
                  </span>
                  {mode === 'metaphor' && currentLyricText && (
                    <span
                      style={{
                        maxWidth: isPortrait ? 310 : 540,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        color: theme.muted,
                        fontStyle: 'italic',
                      }}
                    >
                      “{currentLyricText}”
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                  <AudioBars
                    levels={spectrum}
                    theme={theme}
                    height={28}
                    isError={isErrorActive}
                  />
                  <span style={{ color: theme.success, fontWeight: 600 }}>
                    {fps} FPS
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {isCinematic3d && (
        <>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(0,0,0,0.09) 0px, rgba(0,0,0,0.09) 1px, transparent 1px, transparent 3px)',
              opacity: 0.45 * cameraRig.engagement,
              pointerEvents: 'none',
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'radial-gradient(ellipse at 50% 50%, transparent 38%, rgba(0,0,0,0.68) 100%)',
              opacity: 0.3 + 0.7 * cameraRig.engagement,
              pointerEvents: 'none',
            }}
          />
        </>
      )}
    </AbsoluteFill>
  );
};

const WithAudioTrack: React.FC<LyricVideoProps & { audioSrc: string }> = ({
  audioSrc,
  ...props
}) => {
  const audioData = useAudioData(audioSrc);
  return <LyricCodeScene {...props} audioSrc={audioSrc} audioData={audioData} />;
};

export const LyricCodeComposition: React.FC<LyricVideoProps> = (props) => {
  if (props.audioFileName) {
    return <WithAudioTrack {...props} audioSrc={staticFile(props.audioFileName)} />;
  }
  return <LyricCodeScene {...props} audioSrc={null} audioData={null} />;
};
