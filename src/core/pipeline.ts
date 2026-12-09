import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition, type CancelSignal } from '@remotion/renderer';
import { extractAudioMetadata, filterAndShiftLyrics, trimAudioFile } from './audio.js';
import { codeifyLyrics } from './codeify.js';
import { highlightCues } from './highlight.js';
import { loadLyrics, type LyricSourceStrategy } from './lyrics.js';
import type { WhisperModelChoice } from './whisper.js';
import { ASPECT_DIMENSIONS, getThemePalette, slugifyFileName } from './themes.js';
import type {
  AiProvider,
  AnimationMode,
  AspectRatio,
  CameraMode,
  CodeLanguage,
  LyricVideoProps,
  ThemeName,
  VisualStyle,
} from './types.js';

export interface BuildProjectOptions {
  audioPath: string;
  lyricsPath?: string;
  title?: string;
  artist?: string;
  mode: AnimationMode;
  visualStyle: VisualStyle;
  cameraMode?: CameraMode;
  theme: ThemeName;
  language: CodeLanguage;
  ratio: AspectRatio;
  fps: number;
  clipStartSec?: number;
  clipEndSec?: number;
  maxDurationSec?: number;
  watermark?: string;
  showAlbumArt?: boolean;
  aiProvider?: AiProvider;
  ollamaUrl?: string;
  ollamaModel?: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  disableAi?: boolean;
  lyricSource?: LyricSourceStrategy;
  whisperModel?: WhisperModelChoice;
  whisperLanguage?: string;
  onStatus?: (message: string) => void;
}

export interface PreparedProject {
  props: LyricVideoProps;
  lyricsSource: string;
  matchedTrack?: string;
  savedLrcPath?: string;
  engineUsed: string;
  fallbackReason?: string;
  tmpPublicDir: string;
  cleanup: () => Promise<void>;
}

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(THIS_DIR, '..', '..');

export async function copyBundledFontsToPublic(publicDir: string): Promise<void> {
  const srcFontsDir = join(PROJECT_ROOT, 'assets', 'fonts');
  if (!existsSync(srcFontsDir)) return;
  const destFontsDir = join(publicDir, 'fonts');
  await mkdir(destFontsDir, { recursive: true });
  for (const file of readdirSync(srcFontsDir)) {
    if (file.endsWith('.woff2') || file.endsWith('.ttf')) {
      await copyFile(join(srcFontsDir, file), join(destFontsDir, file));
    }
  }
}

export function findBundledBrowserExecutable(): string | undefined {
  const baseDir = join(PROJECT_ROOT, 'node_modules', '.remotion', 'chrome-headless-shell');
  if (!existsSync(baseDir)) return undefined;
  try {
    for (const versionDir of readdirSync(baseDir)) {
      const candidateDirs = [
        join(baseDir, versionDir, 'linux64', 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        join(baseDir, versionDir, 'win64', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
        join(baseDir, versionDir, 'mac-arm64', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
        join(baseDir, versionDir, 'mac-x64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
      ];
      for (const bin of candidateDirs) {
        if (existsSync(bin)) return bin;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function prepareVideoProject(
  options: BuildProjectOptions,
): Promise<PreparedProject> {
  const notify = options.onStatus ?? (() => {});
  const absAudio = resolve(options.audioPath);

  notify('Reading audio metadata & duration...');
  const meta = await extractAudioMetadata(absAudio, {
    title: options.title,
    artist: options.artist,
  });

  const clipStart = Math.max(0, Math.min(meta.durationSec - 1, options.clipStartSec ?? 0));
  const rawClipEnd =
    options.clipEndSec !== undefined && options.clipEndSec > clipStart
      ? Math.min(meta.durationSec, options.clipEndSec)
      : options.maxDurationSec && options.maxDurationSec > 0
        ? Math.min(meta.durationSec, clipStart + options.maxDurationSec)
        : meta.durationSec;
  const clipEnd = Math.max(clipStart + 0.5, rawClipEnd);
  const effectiveDuration = Math.max(0.5, clipEnd - clipStart);
  const isTrimmed = clipStart > 0.05 || clipEnd < meta.durationSec - 0.15;

  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tmpRoot = join(PROJECT_ROOT, '.lyrvox-tmp', runId);
  const tmpPublicDir = join(tmpRoot, 'public');
  await mkdir(tmpPublicDir, { recursive: true });
  await copyBundledFontsToPublic(tmpPublicDir);

  const audioExt = extname(absAudio) || '.mp3';
  const audioFileName = `track${audioExt}`;
  const stagedAudioPath = join(tmpPublicDir, audioFileName);

  if (isTrimmed) {
    notify(`Trimming audio clip (${clipStart.toFixed(1)}s → ${clipEnd.toFixed(1)}s)...`);
    await trimAudioFile(absAudio, stagedAudioPath, clipStart, clipEnd);
  } else {
    await copyFile(absAudio, stagedAudioPath);
  }

  notify(
    options.lyricSource === 'whisper'
      ? `Preparing local Whisper for "${meta.title}"...`
      : `Fetching lyrics for "${meta.artist} - ${meta.title}"...`,
  );
  const lyricsResult = await loadLyrics({
    meta: { ...meta, durationSec: meta.durationSec },
    audioPath: isTrimmed ? stagedAudioPath : absAudio,
    projectRoot: PROJECT_ROOT,
    lyricsPath: options.lyricsPath ? resolve(options.lyricsPath) : undefined,
    strategy: options.lyricSource ?? 'auto',
    whisperModel: options.whisperModel ?? 'small',
    whisperLanguage: options.whisperLanguage ?? 'auto',
    saveLrcDir: join(process.cwd(), 'output'),
    maxDurationSec: isTrimmed ? undefined : options.maxDurationSec,
    onStatus: notify,
  });

  const filteredLyrics =
    isTrimmed && lyricsResult.source !== 'whisper-local'
      ? filterAndShiftLyrics(lyricsResult.lines, clipStart, clipEnd)
      : lyricsResult.lines
          .filter((l) => l.startSec < effectiveDuration)
          .map((l) => ({
            ...l,
            endSec: Math.min(l.endSec, effectiveDuration),
          }));

  notify(`Generating code syntax (${options.mode} / ${options.language})...`);
  const codeified = await codeifyLyrics(filteredLyrics, {
    mode: options.mode,
    language: options.language,
    visualStyle: options.visualStyle,
    aiProvider: options.aiProvider,
    ollamaUrl: options.ollamaUrl,
    ollamaModel: options.ollamaModel,
    openaiBaseUrl: options.openaiBaseUrl,
    openaiApiKey: options.openaiApiKey,
    openaiModel: options.openaiModel,
    disableAi: options.disableAi,
  });

  const theme = getThemePalette(options.theme);
  notify(`Highlighting syntax with Shiki (${theme.label})...`);
  const highlightedCues = await highlightCues(
    codeified.cues,
    options.language,
    theme,
  );

  const dims = ASPECT_DIMENSIONS[options.ratio];
  const durationInFrames = Math.max(
    options.fps * 2,
    Math.ceil(effectiveDuration * options.fps),
  );

  let albumArtFileName: string | undefined;
  if (options.showAlbumArt && meta.albumArt) {
    albumArtFileName = `cover${meta.albumArt.ext}`;
    await writeFile(join(tmpPublicDir, albumArtFileName), meta.albumArt.data);
  }

  const resolvedTitle = options.title?.trim() || lyricsResult.matchedTitle || meta.title;
  const resolvedArtist = options.artist?.trim() || lyricsResult.matchedArtist || meta.artist;

  const props: LyricVideoProps = {
    title: resolvedTitle,
    artist: resolvedArtist,
    fileName: slugifyFileName(resolvedTitle, options.language),
    audioFileName,
    fps: options.fps,
    width: dims.width,
    height: dims.height,
    durationInFrames,
    themeName: options.theme,
    theme,
    visualStyle: options.visualStyle,
    cameraMode: options.cameraMode ?? 'cinematic-3d',
    mode: options.mode,
    language: options.language,
    engineLabel: codeified.engineLabel,
    albumArtFileName,
    showAlbumArt: Boolean(options.showAlbumArt && albumArtFileName),
    watermark: options.watermark?.trim() || undefined,
    cues: highlightedCues,
  };

  await writeFile(
    join(tmpPublicDir, 'props.json'),
    JSON.stringify(props, null, 2),
    'utf-8',
  );

  return {
    props,
    lyricsSource: lyricsResult.source,
    matchedTrack: lyricsResult.matchedTrack,
    savedLrcPath: lyricsResult.savedLrcPath,
    engineUsed: codeified.engineUsed,
    fallbackReason: codeified.fallbackReason,
    tmpPublicDir,
    cleanup: async () => {
      await rm(tmpRoot, { recursive: true, force: true });
    },
  };
}

export async function renderLyricVideo(options: {
  prepared: PreparedProject;
  outputPath: string;
  cancelSignal?: CancelSignal;
  onProgress?: (percent: number) => void;
  onStatus?: (message: string) => void;
}): Promise<string> {
  const notify = options.onStatus ?? (() => {});
  const absOut = resolve(options.outputPath);
  await mkdir(dirname(absOut), { recursive: true });

  const entryPoint = join(PROJECT_ROOT, 'src', 'remotion', 'index.ts');

  notify('Bundling Remotion composition...');
  const serveUrl = await bundle({
    entryPoint,
    publicDir: options.prepared.tmpPublicDir,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensionAlias: {
          '.js': ['.ts', '.tsx', '.js'],
          '.jsx': ['.tsx', '.jsx'],
        },
      },
    }),
  });

  const inputProps = options.prepared.props as unknown as Record<string, unknown>;
  const browserExecutable = findBundledBrowserExecutable();

  notify('Selecting video composition...');
  const composition = await selectComposition({
    serveUrl,
    id: 'LyricCodeVideo',
    inputProps,
    browserExecutable,
  });

  notify(
    `Rendering ${composition.width}x${composition.height} @ ${composition.fps}fps (${composition.durationInFrames} frames)...`,
  );

  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    audioCodec: 'aac',
    crf: 18,
    outputLocation: absOut,
    inputProps,
    browserExecutable,
    cancelSignal: options.cancelSignal,
    onProgress: ({ progress }) => {
      options.onProgress?.(Math.round(progress * 100));
    },
  });

  return absOut;
}
