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

export function resolveCueEndSec(
  startSec: number,
  endSec: number,
  nextStartSec?: number,
): number {
  const safeStart = Number.isFinite(startSec) ? Math.max(0, startSec) : 0;
  if (Number.isFinite(endSec) && endSec > safeStart + 0.25) {
    return endSec;
  }
  if (
    nextStartSec !== undefined &&
    Number.isFinite(nextStartSec) &&
    nextStartSec > safeStart + 0.35
  ) {
    return Math.min(nextStartSec, safeStart + 8);
  }
  return safeStart + 2.5;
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
      ? Math.min(0.18, Math.max(0.05, totalPreChars * 0.008))
      : 0;

  const earliestStart = prevTypingEndSec > 0 ? prevTypingEndSec + 0.04 : 0.02;
  const maxAllowedPreRoll = Math.max(0, startSec - earliestStart);
  const actualPreRoll = Math.min(idealPreRoll, maxAllowedPreRoll);

  const totalPreDuration =
    totalPreChars > 0
      ? Math.max(actualPreRoll, Math.min(0.12, totalPreChars * 0.008))
      : 0;
  const effectiveStartSec = Math.max(0.02, startSec - actualPreRoll);

  let totalBodyChars = 0;
  for (let i = 0; i < rawLines.length; i++) {
    if (lyricLineIdx >= 0 && i < lyricLineIdx) continue;
    const len = rawLines[i].length;
    const bodyLen = i === lyricLineIdx ? Math.max(2, len - lyricOffset) : Math.max(2, len);
    totalBodyChars += bodyLen;
  }

  const safeEndSec = resolveCueEndSec(startSec, endSec);
  const availableSec = Math.max(0.45, safeEndSec - startSec);
  const rhythmicBodySec = totalBodyChars / 14;
  const maxWindow = rawLines.length > 1 ? 3.6 : 3.2;
  const bodyDurSec = Math.max(
    0.45,
    Math.min(availableSec * 0.78, Math.max(availableSec * 0.55, rhythmicBodySec), maxWindow),
  );

  const lines: ScheduledLineTiming[] = [];
  let cursor = effectiveStartSec;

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
  return Math.min(totalLen, prefixLen + Math.max(1, Math.ceil(bodyLen * p)));
}
