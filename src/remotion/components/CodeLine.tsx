import React from 'react';
import type { ThemePalette, TokenizedLine, VisualStyle } from '../../core/types.js';

interface CodeLineProps {
  lineNumber: number;
  line: TokenizedLine;
  visibleChars: number;
  isActiveLine: boolean;
  isActiveCue: boolean;
  isFuture: boolean;
  showCursor: boolean;
  cursorVisible: boolean;
  fontSize: number;
  lineHeight: number;
  theme: ThemePalette;
  visualStyle: VisualStyle;
  cinematic3d?: boolean;
  blurPx?: number;
  dimOpacity?: number;
}

export const CodeLine: React.FC<CodeLineProps> = ({
  lineNumber,
  line,
  visibleChars,
  isActiveLine,
  isActiveCue,
  isFuture,
  showCursor,
  cursorVisible,
  fontSize,
  lineHeight,
  theme,
  visualStyle,
  cinematic3d = false,
  blurPx = 0,
  dimOpacity,
}) => {
  if (isFuture) {
    return null;
  }

  let remaining = visibleChars;
  const renderedSpans: React.ReactNode[] = [];

  for (let i = 0; i < line.tokens.length; i++) {
    if (remaining <= 0) break;
    const token = line.tokens[i];
    const slice = token.content.slice(0, remaining);
    remaining -= slice.length;

    const isItalic = Boolean(token.fontStyle && (token.fontStyle & 1));
    const isBold = Boolean(token.fontStyle && (token.fontStyle & 2));

    renderedSpans.push(
      <span
        key={i}
        style={{
          color: line.kind === 'error' && !isActiveCue ? theme.error : token.color,
          fontStyle: isItalic || line.isComment ? 'italic' : 'normal',
          fontWeight: isBold ? 700 : line.isComment ? 400 : 500,
        }}
      >
        {slice}
      </span>,
    );
  }

  const isErrorLine = line.kind === 'error';
  const rowBg = isActiveLine
    ? isErrorLine
      ? 'rgba(247, 118, 142, 0.14)'
      : theme.activeLineBg
    : 'transparent';

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        minHeight: lineHeight,
        lineHeight: `${lineHeight}px`,
        fontSize,
        paddingLeft: visualStyle === 'vscode' ? 16 : 24,
        paddingRight: 24,
        backgroundColor: rowBg,
        borderLeft:
          visualStyle === 'vscode'
            ? `3px solid ${
                isActiveLine
                  ? isErrorLine
                    ? theme.error
                    : theme.accent
                  : 'transparent'
              }`
            : 'none',
        opacity: dimOpacity ?? (isActiveCue ? 1 : 0.46),
        filter: blurPx > 0.08 ? `blur(${blurPx.toFixed(2)}px)` : 'none',
        transition: 'opacity 120ms linear',
        whiteSpace: cinematic3d ? 'pre' : 'pre-wrap',
        wordBreak: cinematic3d ? 'normal' : 'break-word',
      }}
    >
      {visualStyle === 'vscode' ? (
        <span
          style={{
            width: Math.round(fontSize * 2.2),
            flexShrink: 0,
            textAlign: 'right',
            paddingRight: Math.round(fontSize * 0.8),
            color: isActiveLine ? theme.accent : theme.lineNumber,
            userSelect: 'none',
            fontVariantNumeric: 'tabular-nums',
            fontSize: Math.round(fontSize * 0.82),
          }}
        >
          {String(lineNumber).padStart(2, '0')}
        </span>
      ) : (
        <span
          style={{
            width: Math.round(fontSize * 1.15),
            flexShrink: 0,
            color: isErrorLine ? theme.error : theme.success,
            opacity: isActiveCue ? 0.95 : 0.45,
            userSelect: 'none',
          }}
        >
          {line.isComment ? '#' : isErrorLine ? '!' : '›'}
        </span>
      )}

      <span
        style={{
          flex: 1,
          textShadow:
            isActiveLine && isErrorLine
              ? `0 0 18px ${theme.error}`
              : isActiveLine
                ? `0 0 14px ${theme.glow}`
                : 'none',
        }}
      >
        {renderedSpans}
        {showCursor && (
          <span
            style={{
              display: 'inline-block',
              width: cinematic3d
                ? Math.max(4, Math.round(fontSize * 0.16))
                : Math.max(3, Math.round(fontSize * 0.48)),
              height: cinematic3d
                ? Math.round(fontSize * 1.18)
                : Math.round(fontSize * 1.05),
              marginLeft: cinematic3d ? 3 : 2,
              verticalAlign: 'middle',
              backgroundColor: cinematic3d
                ? isErrorLine
                  ? theme.error
                  : '#ffffff'
                : isErrorLine
                  ? theme.error
                  : theme.accent,
              opacity: cursorVisible ? 0.98 : 0.16,
              boxShadow: cinematic3d
                ? `0 0 10px #ffffff, 0 0 22px ${isErrorLine ? theme.error : theme.accent}`
                : `0 0 12px ${isErrorLine ? theme.error : theme.accent}`,
              borderRadius: 2,
            }}
          />
        )}
      </span>
    </div>
  );
};
