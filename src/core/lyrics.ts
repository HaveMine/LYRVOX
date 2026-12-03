import { readFile } from 'node:fs/promises';
import type { LyricLine, SongMetadata } from './types.js';

const LRC_TIMESTAMP_REGEX = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

export function parseLrc(content: string, totalDurationSec: number): LyricLine[] {
  const rawEntries: Array<{ startSec: number; text: string }> = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    LRC_TIMESTAMP_REGEX.lastIndex = 0;

    while ((match = LRC_TIMESTAMP_REGEX.exec(rawLine)) !== null) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fracStr = match[3] ?? '0';
      const frac =
        fracStr.length === 3
          ? Number.parseInt(fracStr, 10) / 1000
          : fracStr.length === 2
            ? Number.parseInt(fracStr, 10) / 100
            : Number.parseInt(fracStr, 10) / 10;
      timestamps.push(minutes * 60 + seconds + frac);
    }

    if (timestamps.length === 0) continue;

    const text = rawLine.replace(LRC_TIMESTAMP_REGEX, '').trim();
    if (!text) continue;

    for (const startSec of timestamps) {
      rawEntries.push({ startSec, text });
    }
  }

  rawEntries.sort((a, b) => a.startSec - b.startSec);

  return rawEntries.map((entry, idx) => {
    const nextStart = rawEntries[idx + 1]?.startSec;
    const defaultEnd = Math.min(entry.startSec + 4.5, totalDurationSec);
    const endSec =
      nextStart !== undefined
        ? Math.max(entry.startSec + 0.6, Math.min(nextStart, entry.startSec + 8))
        : Math.max(entry.startSec + 1.5, defaultEnd);

    return {
      startSec: entry.startSec,
      endSec: Math.min(endSec, totalDurationSec),
      text: entry.text,
    };
  });
}

export function parsePlainTextLyrics(content: string, totalDurationSec: number): LyricLine[] {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^\[.*\]$/.test(line));

  if (lines.length === 0) return [];

  const introPad = Math.min(2.0, totalDurationSec * 0.06);
  const outroPad = Math.min(2.0, totalDurationSec * 0.06);
  const usableDuration = Math.max(4, totalDurationSec - introPad - outroPad);
  const step = usableDuration / lines.length;

  return lines.map((text, idx) => {
    const startSec = introPad + idx * step;
    const endSec = Math.min(totalDurationSec, startSec + Math.max(1.2, step * 0.96));
    return { startSec, endSec, text };
  });
}

interface LrclibTrack {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface LyricsResult {
  lines: LyricLine[];
  source: 'file-lrc' | 'file-txt' | 'lrclib-synced' | 'lrclib-plain';
  matchedTrack?: string;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'lyricmaker/0.1.0 (https://github.com/local/lyricmaker)',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLyricsFromLrclib(meta: SongMetadata): Promise<LyricsResult | null> {
  const hasRealArtist =
    meta.artist && meta.artist.toLowerCase() !== 'unknown artist';

  // 1. Try exact endpoint when artist + title are known
  if (hasRealArtist) {
    const params = new URLSearchParams({
      track_name: meta.title,
      artist_name: meta.artist,
      duration: String(Math.round(meta.durationSec)),
    });
    if (meta.album) params.set('album_name', meta.album);

    const exact = await fetchJsonWithTimeout<LrclibTrack>(
      `https://lrclib.net/api/get?${params.toString()}`,
    );

    if (exact?.syncedLyrics) {
      const lines = parseLrc(exact.syncedLyrics, meta.durationSec);
      if (lines.length > 0) {
        return {
          lines,
          source: 'lrclib-synced',
          matchedTrack: `${exact.artistName} - ${exact.trackName}`,
        };
      }
    }
    if (exact?.plainLyrics) {
      const lines = parsePlainTextLyrics(exact.plainLyrics, meta.durationSec);
      if (lines.length > 0) {
        return {
          lines,
          source: 'lrclib-plain',
          matchedTrack: `${exact.artistName} - ${exact.trackName}`,
        };
      }
    }
  }

  // 2. Fallback to fuzzy search on LRCLIB
  const query = hasRealArtist ? `${meta.artist} ${meta.title}` : meta.title;
  const searchParams = new URLSearchParams({ q: query });
  const results = await fetchJsonWithTimeout<LrclibTrack[]>(
    `https://lrclib.net/api/search?${searchParams.toString()}`,
  );

  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }

  // Prefer synced lyrics with closest duration
  const syncedCandidates = results.filter((r) => Boolean(r.syncedLyrics));
  if (syncedCandidates.length > 0) {
    syncedCandidates.sort((a, b) => {
      const diffA = Math.abs((a.duration ?? meta.durationSec) - meta.durationSec);
      const diffB = Math.abs((b.duration ?? meta.durationSec) - meta.durationSec);
      return diffA - diffB;
    });
    const best = syncedCandidates[0];
    const lines = parseLrc(best.syncedLyrics!, meta.durationSec);
    if (lines.length > 0) {
      return {
        lines,
        source: 'lrclib-synced',
        matchedTrack: `${best.artistName} - ${best.trackName}`,
      };
    }
  }

  const plainCandidate = results.find((r) => Boolean(r.plainLyrics));
  if (plainCandidate?.plainLyrics) {
    const lines = parsePlainTextLyrics(plainCandidate.plainLyrics, meta.durationSec);
    if (lines.length > 0) {
      return {
        lines,
        source: 'lrclib-plain',
        matchedTrack: `${plainCandidate.artistName} - ${plainCandidate.trackName}`,
      };
    }
  }

  return null;
}

export async function loadLyrics(options: {
  meta: SongMetadata;
  lyricsPath?: string;
}): Promise<LyricsResult> {
  if (options.lyricsPath) {
    const raw = await readFile(options.lyricsPath, 'utf-8');
    const hasTimestamps = /\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(raw);
    if (hasTimestamps) {
      const lines = parseLrc(raw, options.meta.durationSec);
      if (lines.length === 0) {
        throw new Error(`No valid lyric lines found in ${options.lyricsPath}`);
      }
      return { lines, source: 'file-lrc' };
    }
    const lines = parsePlainTextLyrics(raw, options.meta.durationSec);
    if (lines.length === 0) {
      throw new Error(`No lyric lines found in ${options.lyricsPath}`);
    }
    return { lines, source: 'file-txt' };
  }

  const auto = await fetchLyricsFromLrclib(options.meta);
  if (auto) {
    return auto;
  }

  throw new Error(
    `Lirik tidak ditemukan otomatis di LRCLIB untuk "${options.meta.artist} - ${options.meta.title}".\n` +
      `Tips: coba pakai --title "Judul" --artist "Artis" atau masukkan lirik manual lewat --lyrics file.lrc / file.txt`,
  );
}
