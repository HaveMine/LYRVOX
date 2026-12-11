import { execFile } from 'node:child_process';
import { basename, extname } from 'node:path';
import { promisify } from 'node:util';
import { parseFile } from 'music-metadata';
import type { AlbumArtData, LyricLine, SongMetadata } from './types.js';

const execFileAsync = promisify(execFile);

export function parseTimeToSec(raw?: string | number): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const val = Number.parseFloat(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : undefined;
  }
  const parts = trimmed.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return undefined;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return undefined;
}

export function filterAndShiftLyrics(
  lines: LyricLine[],
  clipStartSec: number,
  clipEndSec: number,
): LyricLine[] {
  const start = Math.max(0, clipStartSec);
  const end = Math.max(start + 0.5, clipEndSec);
  return lines
    .filter((l) => l.endSec > start + 0.05 && l.startSec < end - 0.05)
    .map((l) => {
      const shiftedStart = Math.max(0, l.startSec - start);
      const shiftedEnd = Math.min(end - start, Math.max(shiftedStart + 0.35, l.endSec - start));
      return {
        startSec: Number(shiftedStart.toFixed(3)),
        endSec: Number(shiftedEnd.toFixed(3)),
        text: l.text,
      };
    });
}

export async function trimAudioFile(
  inputPath: string,
  outputPath: string,
  startSec: number,
  endSec: number,
): Promise<void> {
  const start = Math.max(0, startSec);
  const duration = Math.max(0.5, endSec - start);
  const ext = extname(outputPath).toLowerCase();
  const codecArgs =
    ext === '.wav'
      ? ['-c:a', 'pcm_s16le']
      : ext === '.ogg'
        ? ['-c:a', 'libvorbis', '-q:a', '5']
        : ext === '.flac'
          ? ['-c:a', 'flac']
          : ext === '.m4a'
            ? ['-c:a', 'aac', '-b:a', '192k']
            : ['-c:a', 'libmp3lame', '-b:a', '192k'];

  await execFileAsync('ffmpeg', [
    '-y',
    '-ss',
    start.toFixed(3),
    '-t',
    duration.toFixed(3),
    '-i',
    inputPath,
    '-vn',
    ...codecArgs,
    outputPath,
  ]);
}

function formatToImageExt(format?: string): string {
  const f = (format ?? '').toLowerCase();
  if (f.includes('png')) return '.png';
  if (f.includes('webp')) return '.webp';
  if (f.includes('gif')) return '.gif';
  return '.jpg';
}

function toTitleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function cleanDownloaderJunk(raw: string): string {
  return raw
    .replace(/[_]+/g, ' ')
    .replace(/\[.*?\]|\(.*?(official|lyric|audio|video|hd|hq|kbps|mv|visualizer|remaster).*?\)/gi, ' ')
    .replace(
      /\b(ytshorts|savetube|y2mate|ytmp3|mp3juices|ssyoutube|snapsave|cobalt|spotidown|spotifydown|vevioz|tubidy|flvto|onlinevideoconverter)(\.[a-z]{2,6})*\b/gi,
      ' ',
    )
    .replace(/\.(me|com|net|org|io|cc|to|app|xyz)\b/gi, ' ')
    .replace(/(?:^|[\s._-])(64|96|128|160|192|256|320)(?:kbps|k)?(?=$|[\s._-])/gi, ' ')
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFilenameFallback(filePath: string): { artist: string; title: string } {
  const rawStem = basename(filePath, extname(filePath));
  const cleaned = cleanDownloaderJunk(rawStem);

  const spacedSeparator = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (spacedSeparator) {
    const artist = spacedSeparator[1].replace(/[-.]+/g, ' ').replace(/\s+/g, ' ').trim();
    const title = spacedSeparator[2].replace(/[-.]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (artist && title) {
      return {
        artist: toTitleCase(artist),
        title: toTitleCase(title),
      };
    }
  }

  const normalized = cleaned
    .replace(/[-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    artist: 'Unknown Artist',
    title: normalized ? toTitleCase(normalized) : 'Untitled Track',
  };
}

async function getDurationWithFfprobe(filePath: string): Promise<number | undefined> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);
    const parsed = Number.parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export async function extractAudioMetadata(
  filePath: string,
  overrides?: { title?: string; artist?: string },
): Promise<SongMetadata> {
  const fallback = parseFilenameFallback(filePath);
  let title = fallback.title;
  let artist = fallback.artist;
  let album: string | undefined;
  let durationSec = 0;
  let albumArt: AlbumArtData | undefined;

  try {
    const parsed = await parseFile(filePath, { duration: true });
    if (parsed.common.title?.trim()) {
      title = parsed.common.title.trim();
    }
    if (parsed.common.artist?.trim()) {
      artist = parsed.common.artist.trim();
    }
    if (parsed.common.album?.trim()) {
      album = parsed.common.album.trim();
    }
    if (parsed.format.duration && Number.isFinite(parsed.format.duration)) {
      durationSec = parsed.format.duration;
    }
    const pic = parsed.common.picture?.[0];
    if (pic && pic.data && pic.data.length > 0) {
      albumArt = {
        data: pic.data,
        format: pic.format || 'image/jpeg',
        ext: formatToImageExt(pic.format),
      };
    }
  } catch {
  }

  const ffprobeDuration = await getDurationWithFfprobe(filePath);
  if (ffprobeDuration && ffprobeDuration > 0) {
    durationSec = ffprobeDuration;
  } else if (!durationSec || durationSec <= 0) {
    durationSec = 30;
  }

  return {
    title: overrides?.title?.trim() || title,
    artist: overrides?.artist?.trim() || artist,
    album,
    durationSec,
    albumArt,
  };
}
