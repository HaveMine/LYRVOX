import { execFile } from 'node:child_process';
import { basename, extname } from 'node:path';
import { promisify } from 'node:util';
import { parseFile } from 'music-metadata';
import type { SongMetadata } from './types.js';

const execFileAsync = promisify(execFile);

function toTitleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function cleanDownloaderJunk(raw: string): string {
  return raw
    .replace(/\[.*?\]|\(.*?(official|lyric|audio|video|hd|hq|kbps|mv|visualizer|remaster).*?\)/gi, ' ')
    .replace(
      /\b(ytshorts|savetube|y2mate|ytmp3|mp3juices|ssyoutube|snapsave|cobalt|spotidown|spotifydown|vevioz|tubidy|flvto|onlinevideoconverter)(\.[a-z]{2,6})*\b/gi,
      ' ',
    )
    .replace(/\.(me|com|net|org|io|cc|to|app|xyz)\b/gi, ' ')
    .replace(/(?:^|[\s._-])(64|96|128|160|192|256|320)(?:kbps|k)?(?=$|[\s._-])/gi, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFilenameFallback(filePath: string): { artist: string; title: string } {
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

async function getDurationWithFfprobe(filePath: string): Promise<number> {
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
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
  } catch {
    return 30;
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
  } catch {
  }

  if (!durationSec || durationSec <= 0) {
    durationSec = await getDurationWithFfprobe(filePath);
  }

  return {
    title: overrides?.title?.trim() || title,
    artist: overrides?.artist?.trim() || artist,
    album,
    durationSec,
  };
}
