import { execFile } from 'node:child_process';
import { basename, extname } from 'node:path';
import { promisify } from 'node:util';
import { parseFile } from 'music-metadata';
import type { SongMetadata } from './types.js';

const execFileAsync = promisify(execFile);

function parseFilenameFallback(filePath: string): { artist: string; title: string } {
  const stem = basename(filePath, extname(filePath))
    .replace(/\[.*?\]|\(.*?official.*?\)|\(.*?lyric.*?\)/gi, '')
    .replace(/_/g, ' ')
    .trim();

  const separatorMatch = stem.match(/^(.+?)\s*[-–—]\s*(.+)$/);
  if (separatorMatch) {
    return {
      artist: separatorMatch[1].trim(),
      title: separatorMatch[2].trim(),
    };
  }

  return {
    artist: 'Unknown Artist',
    title: stem || 'Untitled Track',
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
    // Fallback gracefully to filename & ffprobe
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
