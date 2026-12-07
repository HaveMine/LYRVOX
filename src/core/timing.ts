export interface ScheduledLineTiming {
  lineIndex: number;
  startSec: number;
  lyricStartSec: number;
  endSec: number;
  prefixLen: number;
}

export interface ScheduledCueTiming {
  effectiveStartSec: number;
  typingEndSec: number;
  lines: ScheduledLineTiming[];
}

export function findLyricOffsetInLine(raw: string, originalLyric: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return -1;

  const lyricTrimmed = originalLyric.trim();
  const commentMatch = raw.match(/^(\s*(?:\/\/|#)\s*)/);
  if (commentMatch && lyricTrimmed.length > 0) {
    return commentMatch[1].length;
  }

  if (lyricTrimmed.length >= 2) {
    const escapedSnippet = lyricTrimmed
      .slice(0, 12)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
    const escapedIdx = raw.indexOf(escapedSnippet);
    if (escapedIdx >= 0) {
      return escapedIdx;
    }
    const rawSnippet = lyricTrimmed.slice(0, 12);
    const rawIdx = raw.indexOf(rawSnippet);
    if (rawIdx >= 0) {
      return rawIdx;
    }
  }

  return -1;
}

export function scheduleCueLines(
  rawLines: string[],
  startSec: number,
  endSec: number,
  originalLyric: string,
  prevTypingEndSec: number,
): ScheduledCueTiming {
  if (rawLines.length === 0) {
    return {
      effectiveStartSec: startSec,
      typingEndSec: startSec,
      lines: [],
    };
  }

  let lyricLineIdx = -1;
  let lyricOffset = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const off = findLyricOffsetInLine(rawLines[i], originalLyric);
    if (off >= 0) {
      lyricLineIdx = i;
      lyricOffset = off;
      break;
    }
  }

  let totalPreChars = 0;
  if (lyricLineIdx >= 0) {
    for (let i = 0; i < lyricLineIdx; i++) {
      totalPreChars += Math.max(2, rawLines[i].length);
    }
    totalPreChars += lyricOffset;
  }

  const idealPreRoll =
    totalPreChars > 0
      ? Math.min(0.45, Math.max(0.08, totalPreChars * 0.015))
      : 0.05;

  const earliestStart = prevTypingEndSec > 0 ? prevTypingEndSec + 0.04 : 0.02;
  const maxAllowedPreRoll = Math.max(0, startSec - earliestStart);
  const actualPreRoll = Math.min(idealPreRoll, maxAllowedPreRoll);

  // Even when cues are tight with no gap, keep syntax prefix super brisk
  const totalPreDuration =
    totalPreChars > 0
      ? Math.min(0.14 + actualPreRoll, Math.max(actualPreRoll, Math.min(0.14, totalPreChars * 0.008)))
      : actualPreRoll;
  const effectiveStartSec = Math.max(0.02, startSec - actualPreRoll);

  // Count body characters (from lyric start to the end of the cue)
  let totalBodyChars = 0;
  for (let i = 0; i < rawLines.length; i++) {
    if (lyricLineIdx >= 0 && i < lyricLineIdx) continue;
    const len = rawLines[i].length;
    const bodyLen = i === lyricLineIdx ? Math.max(2, len - lyricOffset) : Math.max(2, len);
    totalBodyChars += bodyLen;
  }

  const availableSec = Math.max(0.35, endSec - startSec);
  const naturalBodySec = totalBodyChars / 26;
  const maxWindow = rawLines.length > 1 ? 2.3 : 2.0;
  const bodyDurSec = Math.max(
    0.32,
    Math.min(availableSec * 0.72, Math.max(0.68, naturalBodySec), maxWindow),
  );

  const lines: ScheduledLineTiming[] = [];
  let cursor = effectiveStartSec;

  // 1. Pre-lyric wrapper lines (e.g. "if heart.beats:")
  if (lyricLineIdx > 0) {
    for (let i = 0; i < lyricLineIdx; i++) {
      const weight = Math.max(2, rawLines[i].length) / Math.max(1, totalPreChars);
      const dur = Math.max(0.04, totalPreDuration * weight);
      lines.push({
        lineIndex: i,
        startSec: cursor,
        lyricStartSec: cursor,
        endSec: cursor + dur,
        prefixLen: 0,
      });
      cursor += dur;
    }
  }

  // 2. Lyric line and subsequent lines
  const startIdx = lyricLineIdx >= 0 ? lyricLineIdx : 0;
  for (let i = startIdx; i < rawLines.length; i++) {
    const isLyricLine = i === lyricLineIdx && lyricOffset > 0;
    const prefixDur = isLyricLine
      ? Math.max(0.03, totalPreDuration * (lyricOffset / Math.max(1, totalPreChars)))
      : 0;
    const lineStart = cursor;
    const lyricStart = lineStart + prefixDur;

    const bodyLen = isLyricLine
      ? Math.max(2, rawLines[i].length - lyricOffset)
      : Math.max(2, rawLines[i].length);
    const bodyWeight = bodyLen / Math.max(1, totalBodyChars);
    const bodyDur = Math.max(0.08, bodyDurSec * bodyWeight);
    const lineEnd = lyricStart + bodyDur;

    lines.push({
      lineIndex: i,
      startSec: lineStart,
      lyricStartSec: lyricStart,
      endSec: lineEnd,
      prefixLen: isLyricLine ? lyricOffset : 0,
    });
    cursor = lineEnd;
  }

  return {
    effectiveStartSec,
    typingEndSec: cursor,
    lines,
  };
}

export function computeVisibleChars(
  nowSec: number,
  totalLen: number,
  timing: Pick<ScheduledLineTiming, 'startSec' | 'lyricStartSec' | 'endSec' | 'prefixLen'>,
): number {
  if (totalLen <= 0 || nowSec < timing.startSec) {
    return 0;
  }

  const { startSec, lyricStartSec, endSec, prefixLen } = timing;
  if (prefixLen > 0 && nowSec < lyricStartSec) {
    const p = Math.max(
      0,
      Math.min(1, (nowSec - startSec) / Math.max(0.01, lyricStartSec - startSec)),
    );
    return Math.max(1, Math.min(prefixLen, Math.ceil(prefixLen * p)));
  }

  const bodyLen = Math.max(0, totalLen - prefixLen);
  if (bodyLen === 0) {
    return totalLen;
  }

  const p = Math.max(
    0,
    Math.min(1, (nowSec - lyricStartSec) / Math.max(0.01, endSec - lyricStartSec)),
  );
  // Reveal the first lyric character right on the beat (nowSec >= lyricStartSec)
  return Math.min(totalLen, prefixLen + Math.max(1, Math.ceil(bodyLen * p)));
}
