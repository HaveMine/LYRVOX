import React, { useMemo } from 'react';
import {
  AbsoluteFill,
  Audio,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { AudioData } from '@remotion/media-utils';
import { useAudioData, visualizeAudio } from '@remotion/media-utils';
import { getThemePalette, LANGUAGE_META } from '../core/themes.js';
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
  emphasis: 'normal' | 'intense' | 'error';
  isHeader?: boolean;
}

function formatClock(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.floor(Math.max(0, sec) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const LyricCodeScene: React.FC<
  LyricVideoProps & { audioSrc: string | null; audioData: AudioData | null }
> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const { visualStyle, mode, language, cues, audioSrc, audioData } = props;
  const theme = getThemePalette(props.themeName ?? props.theme?.name ?? 'tokyo-night');

  const currentSec = frame / fps;
  const totalSec = durationInFrames / fps;
  const progressRatio = Math.min(1, frame / Math.max(1, durationInFrames - 1));

  // Beat / frequency spectrum calculation with graceful fallback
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
    // Gentle procedural pulse if no audio file (e.g. studio preview)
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

  // Build flattened line schedule (header + all cues)
  const flattened = useMemo<FlattenedLine[]>(() => {
    const items: FlattenedLine[] = [];
    const prefix = LANGUAGE_META[language].commentPrefix;
    let lineNo = 1;

    const headerStrings =
      visualStyle === 'terminal'
        ? [
            `$ lyricmaker play "${props.title}" --artist "${props.artist}"`,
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
        emphasis: 'normal',
        isHeader: true,
      });
    }

    // Blank spacer line
    items.push({
      lineNumber: lineNo++,
      cueId: -1,
      line: { raw: '', tokens: [{ content: ' ', color: theme.fg }] },
      cueStartFrame: 0,
      cueEndFrame: durationInFrames,
      lineStartFrame: 0,
      lineEndFrame: 1,
      emphasis: 'normal',
      isHeader: true,
    });

    for (const cue of cues) {
      const preTokenizedMatches =
        Array.isArray(cue.lines) &&
        cue.lines.length > 0 &&
        props.theme?.name === theme.name &&
        cue.lines.map((l) => l.raw).join('\n') === cue.codeText;

      const resolvedLines: TokenizedLine[] = preTokenizedMatches
        ? cue.lines!
        : liveTokenizeCode(cue.codeText ?? cue.originalLyric ?? '', language, theme, cue.emphasis);

      const cueStartFrame = Math.max(1, Math.round(cue.startSec * fps));
      const cueEndFrame = Math.max(cueStartFrame + 18, Math.round(cue.endSec * fps));
      const totalChars = resolvedLines.reduce((sum, l) => sum + Math.max(4, l.raw.length), 0);
      // Finish typing within 68% of the cue duration so the full line lingers clearly
      const typingWindowFrames = Math.max(
        14,
        Math.min(Math.round((cueEndFrame - cueStartFrame) * 0.68), Math.round(fps * 2.4)),
      );

      let cursorFrame = cueStartFrame;
      for (const line of resolvedLines) {
        const weight = Math.max(4, line.raw.length) / Math.max(1, totalChars);
        const lineDur = Math.max(6, Math.round(typingWindowFrames * weight));
        items.push({
          lineNumber: lineNo++,
          cueId: cue.id,
          line,
          cueStartFrame,
          cueEndFrame,
          lineStartFrame: cursorFrame,
          lineEndFrame: cursorFrame + lineDur,
          emphasis: cue.emphasis,
        });
        cursorFrame += lineDur;
      }

      // Subtle spacing line between cues (appears when cue starts)
      items.push({
        lineNumber: lineNo++,
        cueId: cue.id,
        line: { raw: '', tokens: [{ content: ' ', color: theme.fg }] },
        cueStartFrame,
        cueEndFrame,
        lineStartFrame: cueStartFrame,
        lineEndFrame: cueStartFrame + 1,
        emphasis: cue.emphasis,
      });
    }

    return items;
  }, [cues, durationInFrames, fps, language, mode, props.artist, props.theme?.name, props.title, theme, visualStyle]);

  // Determine current active cue & active line index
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

  // Smooth camera scroll so the active typing line sits comfortably in the golden zone
  const outerPadX = isPortrait ? 44 : 88;
  const outerPadY = isPortrait ? 110 : 56;
  const windowHeight = height - outerPadY * 2;
  const chromeHeight = visualStyle === 'vscode' ? 114 : 74;
  const footerHeight = 78;
  const codeViewportHeight = windowHeight - chromeHeight - footerHeight;
  const targetY = Math.round(codeViewportHeight * 0.56);

  const rawScrollTarget = Math.max(0, activeLineIdx * lineHeight - targetY);
  // Smooth spring-like damping across frames by interpolating around activeLineIdx transitions
  const activeItem = flattened[activeLineIdx];
  const scrollSpring = spring({
    frame: Math.max(0, frame - (activeItem?.lineStartFrame ?? 0)),
    fps,
    config: { damping: 24, stiffness: 110, mass: 0.9 },
  });
  const prevScrollTarget = Math.max(0, (activeLineIdx - 1) * lineHeight - targetY);
  const scrollOffset =
    activeLineIdx > 0
      ? interpolate(scrollSpring, [0, 1], [prevScrollTarget, rawScrollTarget])
      : 0;

  // Error micro-shake on the first 10 frames of an error cue
  const isErrorActive = activeEmphasis === 'error';
  const framesSinceCueStart = activeItem ? frame - activeItem.cueStartFrame : 999;
  const shakeX =
    isErrorActive && framesSinceCueStart >= 0 && framesSinceCueStart < 14
      ? Math.sin(framesSinceCueStart * 2.7) * (1 - framesSinceCueStart / 14) * 7
      : 0;

  const cursorBlink = Math.floor(frame / (fps * 0.42)) % 2 === 0;
  const glowSpread = 28 + Math.round(bassEnergy * 48);
  const activeGlowColor = isErrorActive ? 'rgba(247, 118, 142, 0.42)' : theme.glow;

  const currentLyricText =
    cues.find((c) => c.id === activeCueId)?.originalLyric ?? '';

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bg,
        fontFamily:
          '"JetBrains Mono", "Fira Code", "Cascadia Code", "DejaVu Sans Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
        color: theme.fg,
        overflow: 'hidden',
      }}
    >
      {audioSrc && <Audio src={audioSrc} />}

      {/* Ambient beat-reactive background orbs */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at 20% 18%, ${activeGlowColor} 0%, transparent 52%), radial-gradient(circle at 82% 84%, ${theme.glow} 0%, transparent 55%)`,
          opacity: 0.45 + bassEnergy * 0.45,
        }}
      />

      {/* Subtle dot grid texture */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `radial-gradient(${theme.border} 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
          opacity: 0.28,
        }}
      />

      {/* Main Window Container */}
      <div
        style={{
          position: 'absolute',
          left: outerPadX,
          right: outerPadX,
          top: outerPadY,
          bottom: outerPadY,
          transform: `translateX(${shakeX}px)`,
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: theme.editorBg,
          borderRadius: 22,
          border: `1.5px solid ${isErrorActive ? theme.error : theme.border}`,
          boxShadow: `0 28px 90px rgba(0, 0, 0, 0.65), 0 0 ${glowSpread}px ${activeGlowColor}`,
          overflow: 'hidden',
        }}
      >
        {/* Top Window Chrome */}
        <div
          style={{
            backgroundColor: theme.chromeBg,
            borderBottom: `1px solid ${theme.border}`,
            flexShrink: 0,
          }}
        >
          {/* Titlebar */}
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
              <span
                style={{
                  marginLeft: 14,
                  fontSize: 17,
                  color: theme.muted,
                  fontWeight: 500,
                }}
              >
                {visualStyle === 'terminal'
                  ? `lyricmaker@linux:~/tracks — ${props.fileName}`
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

          {/* VS Code Tab Bar */}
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
                beat_sync.log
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

        {/* Code Viewport */}
        <div
          style={{
            position: 'relative',
            flex: 1,
            overflow: 'hidden',
            paddingTop: 28,
            paddingBottom: 28,
          }}
        >
          {/* Subtle top & bottom fade masks */}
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

          {/* Scrolling lines container */}
          <div
            style={{
              transform: `translateY(${-scrollOffset}px)`,
              willChange: 'transform',
            }}
          >
            {flattened.map((item, idx) => {
              const isFuture = frame < item.lineStartFrame;
              const isActiveCue =
                item.isHeader || item.cueId === activeCueId;
              const isActiveLine = idx === activeLineIdx && !item.isHeader;

              const totalLen = item.line.raw.length;
              const typedProgress = interpolate(
                frame,
                [item.lineStartFrame, item.lineEndFrame],
                [0, 1],
                { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
              );
              const isCompletedPastLine = idx < activeLineIdx || frame >= item.cueEndFrame;
              const visibleChars =
                item.isHeader || isCompletedPastLine
                  ? totalLen
                  : Math.ceil(totalLen * typedProgress);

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
                />
              );
            })}
          </div>

          {/* Subtle CRT scanlines in terminal mode */}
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

        {/* Bottom Status Bar + Beat Visualizer */}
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
          {/* Progress Bar */}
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

          {/* Status metadata row */}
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
              <span style={{ color: theme.accent, fontWeight: 700 }}>⎇ main</span>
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
