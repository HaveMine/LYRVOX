import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, extname, join, resolve } from 'node:path';
import { makeCancelSignal } from '@remotion/renderer';
import chalk from 'chalk';
import { extractAudioMetadata, trimAudioFile } from '../core/audio.js';
import {
  codeifyLyrics,
  codeifySingleCue,
  listOllamaModels,
  type RawCodeCue,
} from '../core/codeify.js';
import { highlightCues } from '../core/highlight.js';
import {
  fetchLyricsFromLrclib,
  parseLrc,
  parsePlainTextLyrics,
} from '../core/lyrics.js';
import {
  copyBundledFontsToPublic,
  PROJECT_ROOT,
  renderLyricVideo,
} from '../core/pipeline.js';
import {
  ASPECT_DIMENSIONS,
  getThemePalette,
  LANGUAGE_META,
  slugifyFileName,
  THEME_PALETTES,
} from '../core/themes.js';
import { resolveCueEndSec } from '../core/timing.js';
import type {
  AiProvider,
  AnimationMode,
  AspectRatio,
  CameraMode,
  CodeLanguage,
  LyricLine,
  LyricVideoProps,
  SongMetadata,
  ThemeName,
  VisualStyle,
} from '../core/types.js';
import {
  serializeToLrc,
  transcribeWithLocalWhisper,
  type WhisperModelChoice,
} from '../core/whisper.js';

interface AiRequestOptions {
  aiProvider?: AiProvider;
  ollamaUrl?: string;
  ollamaModel?: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  disableAi?: boolean;
}

export interface WebStudioInitialSettings {
  mode?: AnimationMode;
  visualStyle?: VisualStyle;
  cameraMode?: CameraMode;
  themeName?: ThemeName;
  language?: CodeLanguage;
  ratio?: AspectRatio;
  lyricsPath?: string;
  whisperModel?: WhisperModelChoice;
  whisperLanguage?: string;
}

interface InitialStudioCue {
  id: number;
  startSec: number;
  endSec: number;
  originalLyric: string;
  codeText: string;
  emphasis: 'normal' | 'intense' | 'error';
}

interface UiSessionState {
  audioPath: string | null;
  audioExt: string;
  originalAudioName: string;
  durationSec: number;
  coverPath: string | null;
  coverMime: string;
  coverExt: string;
  initialMeta: { title: string; artist: string; durationSec: number } | null;
  initialSettings: WebStudioInitialSettings | null;
  initialCues: InitialStudioCue[] | null;
  lastRenderedPath: string | null;
  activeRenderCancel: (() => void) | null;
}

async function persistAlbumArt(
  meta: SongMetadata,
  sessionDir: string,
  state: UiSessionState,
): Promise<void> {
  if (state.coverPath && existsSync(state.coverPath)) {
    await rm(state.coverPath, { force: true }).catch(() => {});
  }
  state.coverPath = null;
  state.coverMime = 'image/jpeg';
  state.coverExt = '.jpg';

  if (meta.albumArt && meta.albumArt.data.length > 0) {
    const coverPath = join(sessionDir, `cover${meta.albumArt.ext}`);
    await writeFile(coverPath, meta.albumArt.data);
    state.coverPath = coverPath;
    state.coverMime = meta.albumArt.format || 'image/jpeg';
    state.coverExt = meta.albumArt.ext;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBodyBuffer(req: IncomingMessage, maxBytes = 120 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const buf = await readBodyBuffer(req, 10 * 1024 * 1024);
  return JSON.parse(buf.toString('utf-8')) as T;
}

function getAudioMime(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.wav':
      return 'audio/wav';
    case '.flac':
      return 'audio/flac';
    case '.ogg':
      return 'audio/ogg';
    case '.m4a':
      return 'audio/mp4';
    default:
      return 'audio/mpeg';
  }
}

function openBrowserUrl(url: string): void {
  const platform = process.platform;
  const cmd =
    platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.unref();
  } catch {
  }
}

export async function startWebStudioServer(options?: {
  port?: number;
  openBrowser?: boolean;
  initialAudioPath?: string;
  initialSettings?: WebStudioInitialSettings;
}): Promise<void> {
  const port = options?.port ?? 4173;
  const sessionDir = join(PROJECT_ROOT, '.lyrvox-tmp', 'ui-session');
  await mkdir(sessionDir, { recursive: true });

  const state: UiSessionState = {
    audioPath: null,
    audioExt: '.mp3',
    originalAudioName: '',
    durationSec: 0,
    coverPath: null,
    coverMime: 'image/jpeg',
    coverExt: '.jpg',
    initialMeta: null,
    initialSettings: options?.initialSettings ?? null,
    initialCues: null,
    lastRenderedPath: null,
    activeRenderCancel: null,
  };

  if (options?.initialAudioPath && existsSync(resolve(options.initialAudioPath))) {
    const abs = resolve(options.initialAudioPath);
    const ext = extname(abs) || '.mp3';
    const target = join(sessionDir, `track${ext}`);
    await copyFile(abs, target);
    const meta = await extractAudioMetadata(abs);
    state.audioPath = target;
    state.audioExt = ext;
    state.originalAudioName = basename(abs);
    state.durationSec = meta.durationSec;
    state.initialMeta = {
      title: meta.title,
      artist: meta.artist,
      durationSec: meta.durationSec,
    };
    await persistAlbumArt(meta, sessionDir, state);
  }

  if (options?.initialSettings?.lyricsPath && existsSync(resolve(options.initialSettings.lyricsPath))) {
    try {
      const rawLyrics = await readFile(resolve(options.initialSettings.lyricsPath), 'utf-8');
      const dur = state.durationSec || 120;
      const hasTimestamps = /\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(rawLyrics);
      const parsedLines = hasTimestamps
        ? parseLrc(rawLyrics, dur)
        : parsePlainTextLyrics(rawLyrics, dur);
      if (parsedLines.length > 0) {
        const codeified = await codeifyLyrics(parsedLines, {
          mode: options.initialSettings.mode ?? 'hybrid',
          language: options.initialSettings.language ?? 'ts',
          visualStyle: options.initialSettings.visualStyle ?? 'vscode',
        });
        state.initialCues = codeified.cues.map((c) => ({
          id: c.id,
          startSec: Number(c.startSec.toFixed(2)),
          endSec: Number(c.endSec.toFixed(2)),
          originalLyric: c.originalLyric,
          codeText: c.codeLines.join('\n'),
          emphasis: c.emphasis,
        }));
      }
    } catch {
    }
  }

  const htmlPath = join(PROJECT_ROOT, 'src', 'ui', 'editor.html');

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/') {
        const html = await readFile(htmlPath, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/shared/')) {
        const allowedShared: Record<string, string> = {
          '/shared/core/timing.js': join(PROJECT_ROOT, 'dist', 'core', 'timing.js'),
          '/shared/core/themes.js': join(PROJECT_ROOT, 'dist', 'core', 'themes.js'),
          '/shared/remotion/liveHighlight.js': join(PROJECT_ROOT, 'dist', 'remotion', 'liveHighlight.js'),
        };
        const targetFile = allowedShared[pathname];
        if (!targetFile || !existsSync(targetFile)) {
          sendJson(res, 404, { error: 'Shared module not found (run npm run build first)' });
          return;
        }
        const js = await readFile(targetFile, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(js);
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/fonts/')) {
        const fontFile = basename(pathname);
        if (!fontFile.endsWith('.woff2') && !fontFile.endsWith('.ttf')) {
          sendJson(res, 404, { error: 'Font not found' });
          return;
        }
        const fullFontPath = join(PROJECT_ROOT, 'assets', 'fonts', fontFile);
        if (!existsSync(fullFontPath)) {
          sendJson(res, 404, { error: 'Font file missing' });
          return;
        }
        const stat = statSync(fullFontPath);
        res.writeHead(200, {
          'Content-Type': fontFile.endsWith('.woff2') ? 'font/woff2' : 'font/ttf',
          'Content-Length': String(stat.size),
          'Cache-Control': 'public, max-age=86400',
        });
        createReadStream(fullFontPath).pipe(res);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/cover') {
        if (!state.coverPath || !existsSync(state.coverPath)) {
          sendJson(res, 404, { error: 'No album art embedded in this audio' });
          return;
        }
        const stat = statSync(state.coverPath);
        res.writeHead(200, {
          'Content-Type': state.coverMime,
          'Content-Length': String(stat.size),
          'Cache-Control': 'no-store',
        });
        createReadStream(state.coverPath).pipe(res);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/ai/models') {
        const ollamaUrl = url.searchParams.get('ollamaUrl') || 'http://127.0.0.1:11434';
        const listed = await listOllamaModels(ollamaUrl);
        sendJson(res, 200, listed);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/config') {
        let initialMeta = state.initialMeta;
        if (!initialMeta && state.audioPath && existsSync(state.audioPath)) {
          const parsed = await extractAudioMetadata(state.audioPath);
          initialMeta = {
            title: parsed.title,
            artist: parsed.artist,
            durationSec: parsed.durationSec,
          };
        }
        const hasAlbumArt = Boolean(state.coverPath && existsSync(state.coverPath));
        sendJson(res, 200, {
          themes: THEME_PALETTES,
          languages: LANGUAGE_META,
          ratios: ASPECT_DIMENSIONS,
          hasAudio: Boolean(state.audioPath && existsSync(state.audioPath)),
          hasAlbumArt,
          coverUrl: hasAlbumArt ? `/api/cover?t=${Date.now()}` : null,
          audioFileName: state.originalAudioName,
          initialMeta,
          initialSettings: state.initialSettings,
          initialCues: state.initialCues,
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/audio') {
        if (!state.audioPath || !existsSync(state.audioPath)) {
          sendJson(res, 404, { error: 'No audio uploaded yet' });
          return;
        }
        const stat = statSync(state.audioPath);
        const total = stat.size;
        const mime = getAudioMime(state.audioExt);
        const range = req.headers.range;

        if (range) {
          const match = range.match(/bytes=(\d+)-(\d*)/);
          const start = match ? Number.parseInt(match[1], 10) : 0;
          const end = match && match[2] ? Number.parseInt(match[2], 10) : total - 1;
          const clampedEnd = Math.min(end, total - 1);
          const chunkSize = clampedEnd - start + 1;

          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${clampedEnd}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': mime,
          });
          createReadStream(state.audioPath, { start, end: clampedEnd }).pipe(res);
        } else {
          res.writeHead(200, {
            'Content-Length': String(total),
            'Content-Type': mime,
            'Accept-Ranges': 'bytes',
          });
          createReadStream(state.audioPath).pipe(res);
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/upload') {
        const rawName = decodeURIComponent(
          String(req.headers['x-filename'] ?? 'track.mp3'),
        );
        const ext = extname(rawName) || '.mp3';
        const data = await readBodyBuffer(req);
        const target = join(sessionDir, `track${ext}`);
        await writeFile(target, data);

        const namedCopy = join(sessionDir, basename(rawName));
        if (namedCopy !== target) {
          await copyFile(target, namedCopy);
        }
        const meta = await extractAudioMetadata(namedCopy);
        if (namedCopy !== target) {
          await rm(namedCopy, { force: true });
        }

        state.audioPath = target;
        state.audioExt = ext;
        state.originalAudioName = rawName;
        state.durationSec = meta.durationSec;
        state.initialMeta = {
          title: meta.title,
          artist: meta.artist,
          durationSec: meta.durationSec,
        };
        state.initialCues = null;
        await persistAlbumArt(meta, sessionDir, state);
        const hasAlbumArt = Boolean(state.coverPath && existsSync(state.coverPath));

        sendJson(res, 200, {
          ok: true,
          title: meta.title,
          artist: meta.artist,
          durationSec: meta.durationSec,
          audioUrl: `/api/audio?t=${Date.now()}`,
          hasAlbumArt,
          coverUrl: hasAlbumArt ? `/api/cover?t=${Date.now()}` : null,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/lyrics/lrclib') {
        const body = await readJsonBody<
          {
            title: string;
            artist: string;
            durationSec?: number;
            mode: AnimationMode;
            language: CodeLanguage;
            visualStyle: VisualStyle;
          } & AiRequestOptions
        >(req);

        const resolvedDuration = Math.max(state.durationSec || 0, Number(body.durationSec) || 0) || 180;
        if (resolvedDuration > state.durationSec) {
          state.durationSec = resolvedDuration;
        }

        const found = await fetchLyricsFromLrclib({
          title: body.title,
          artist: body.artist,
          durationSec: resolvedDuration,
        });

        if (!found) {
          sendJson(res, 404, {
            error: `No lyrics found on LRCLIB for "${body.artist} - ${body.title}". Try Whisper Local to auto-transcribe from audio or paste lyrics manually.`,
          });
          return;
        }

        const codeified = await codeifyLyrics(found.lines, {
          mode: body.mode,
          language: body.language,
          visualStyle: body.visualStyle,
          aiProvider: body.aiProvider,
          ollamaUrl: body.ollamaUrl,
          ollamaModel: body.ollamaModel,
          openaiBaseUrl: body.openaiBaseUrl,
          openaiApiKey: body.openaiApiKey,
          openaiModel: body.openaiModel,
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          source: found.source,
          matchedTrack: found.matchedTrack,
          title: found.matchedTitle ?? body.title,
          artist: found.matchedArtist ?? body.artist,
          engineLabel: codeified.engineLabel,
          fallbackReason: codeified.fallbackReason,
          cues: codeified.cues.map((c) => ({
            id: c.id,
            startSec: Number(c.startSec.toFixed(2)),
            endSec: Number(c.endSec.toFixed(2)),
            originalLyric: c.originalLyric,
            codeText: c.codeLines.join('\n'),
            emphasis: c.emphasis,
          })),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/lyrics/whisper') {
        if (!state.audioPath || !existsSync(state.audioPath)) {
          sendJson(res, 400, { error: 'Please upload an audio file first.' });
          return;
        }
        const body = await readJsonBody<
          {
            model?: WhisperModelChoice;
            whisperLanguage?: string;
            mode: AnimationMode;
            language: CodeLanguage;
            visualStyle: VisualStyle;
          } & AiRequestOptions
        >(req);

        const whisperRes = await transcribeWithLocalWhisper({
          audioPath: state.audioPath,
          projectRoot: PROJECT_ROOT,
          model: body.model ?? 'small',
          language: body.whisperLanguage ?? 'auto',
          vocalFilter: true,
          saveLrcDir: join(process.cwd(), 'output'),
        });

        const codeified = await codeifyLyrics(whisperRes.lines, {
          mode: body.mode,
          language: body.language,
          visualStyle: body.visualStyle,
          aiProvider: body.aiProvider,
          ollamaUrl: body.ollamaUrl,
          ollamaModel: body.ollamaModel,
          openaiBaseUrl: body.openaiBaseUrl,
          openaiApiKey: body.openaiApiKey,
          openaiModel: body.openaiModel,
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          source: 'whisper-local',
          savedLrcPath: whisperRes.savedLrcPath,
          engineLabel: codeified.engineLabel,
          fallbackReason: codeified.fallbackReason,
          cues: codeified.cues.map((c) => ({
            id: c.id,
            startSec: Number(c.startSec.toFixed(2)),
            endSec: Number(c.endSec.toFixed(2)),
            originalLyric: c.originalLyric,
            codeText: c.codeLines.join('\n'),
            emphasis: c.emphasis,
          })),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/lyrics/import') {
        const body = await readJsonBody<
          {
            text: string;
            durationSec?: number;
            mode: AnimationMode;
            language: CodeLanguage;
            visualStyle: VisualStyle;
          } & AiRequestOptions
        >(req);

        const dur = Math.max(state.durationSec || 0, Number(body.durationSec) || 0) || 120;
        const hasTimestamps = /\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(body.text);
        const lines: LyricLine[] = hasTimestamps
          ? parseLrc(body.text, dur)
          : parsePlainTextLyrics(body.text, dur);

        if (lines.length === 0) {
          sendJson(res, 400, { error: 'No valid lyric lines found in text.' });
          return;
        }

        const codeified = await codeifyLyrics(lines, {
          mode: body.mode,
          language: body.language,
          visualStyle: body.visualStyle,
          aiProvider: body.aiProvider,
          ollamaUrl: body.ollamaUrl,
          ollamaModel: body.ollamaModel,
          openaiBaseUrl: body.openaiBaseUrl,
          openaiApiKey: body.openaiApiKey,
          openaiModel: body.openaiModel,
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          source: hasTimestamps ? 'import-lrc' : 'import-txt',
          engineLabel: codeified.engineLabel,
          fallbackReason: codeified.fallbackReason,
          cues: codeified.cues.map((c) => ({
            id: c.id,
            startSec: Number(c.startSec.toFixed(2)),
            endSec: Number(c.endSec.toFixed(2)),
            originalLyric: c.originalLyric,
            codeText: c.codeLines.join('\n'),
            emphasis: c.emphasis,
          })),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/codeify') {
        const body = await readJsonBody<
          {
            cues: Array<{ startSec: number; endSec: number; originalLyric: string }>;
            mode: AnimationMode;
            language: CodeLanguage;
            visualStyle: VisualStyle;
          } & AiRequestOptions
        >(req);

        const lyricLines: LyricLine[] = body.cues.map((c) => ({
          startSec: Number(c.startSec) || 0,
          endSec: Number(c.endSec) || 1,
          text: c.originalLyric || '',
        }));

        const codeified = await codeifyLyrics(lyricLines, {
          mode: body.mode,
          language: body.language,
          visualStyle: body.visualStyle,
          aiProvider: body.aiProvider,
          ollamaUrl: body.ollamaUrl,
          ollamaModel: body.ollamaModel,
          openaiBaseUrl: body.openaiBaseUrl,
          openaiApiKey: body.openaiApiKey,
          openaiModel: body.openaiModel,
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          engineLabel: codeified.engineLabel,
          fallbackReason: codeified.fallbackReason,
          cues: codeified.cues.map((c) => ({
            id: c.id,
            startSec: Number(c.startSec.toFixed(2)),
            endSec: Number(c.endSec.toFixed(2)),
            originalLyric: c.originalLyric,
            codeText: c.codeLines.join('\n'),
            emphasis: c.emphasis,
          })),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/codeify/single') {
        const body = await readJsonBody<
          {
            cue: { startSec: number; endSec: number; originalLyric: string };
            index?: number;
            includeComment?: boolean;
            variantOffset?: number;
            mode: AnimationMode;
            language: CodeLanguage;
            visualStyle: VisualStyle;
          } & AiRequestOptions
        >(req);

        const lyric: LyricLine = {
          startSec: Number(body.cue.startSec) || 0,
          endSec: Number(body.cue.endSec) || 1,
          text: body.cue.originalLyric || '',
        };

        const result = await codeifySingleCue(lyric, body.index ?? 0, {
          mode: body.mode,
          language: body.language,
          visualStyle: body.visualStyle,
          includeComment: body.includeComment,
          variantOffset: body.variantOffset,
          aiProvider: body.aiProvider,
          ollamaUrl: body.ollamaUrl,
          ollamaModel: body.ollamaModel,
          openaiBaseUrl: body.openaiBaseUrl,
          openaiApiKey: body.openaiApiKey,
          openaiModel: body.openaiModel,
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          engineLabel: result.engineLabel,
          fallbackReason: result.fallbackReason,
          cue: {
            id: result.cue.id,
            startSec: Number(result.cue.startSec.toFixed(2)),
            endSec: Number(result.cue.endSec.toFixed(2)),
            originalLyric: result.cue.originalLyric,
            codeText: result.cue.codeLines.join('\n'),
            emphasis: result.cue.emphasis,
          },
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/export-lrc') {
        const body = await readJsonBody<{
          title?: string;
          cues: Array<{ startSec: number; endSec: number; originalLyric: string }>;
        }>(req);
        const lrc = serializeToLrc(
          body.cues.map((c) => ({
            startSec: c.startSec,
            endSec: c.endSec,
            text: c.originalLyric,
          })),
          body.title,
        );
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${slugifyFileName(body.title || 'lyrics', 'ts').replace(/\.ts$/, '.lrc')}"`,
        });
        res.end(lrc);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/render/cancel') {
        if (state.activeRenderCancel) {
          state.activeRenderCancel();
          state.activeRenderCancel = null;
          sendJson(res, 200, { ok: true, cancelled: true });
        } else {
          sendJson(res, 200, { ok: true, cancelled: false });
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/render') {
        if (!state.audioPath || !existsSync(state.audioPath)) {
          sendJson(res, 400, { error: 'Please upload an audio file before rendering.' });
          return;
        }

        const body = await readJsonBody<{
          title: string;
          artist: string;
          fileName: string;
          themeName: ThemeName;
          visualStyle: VisualStyle;
          cameraMode?: CameraMode;
          mode: AnimationMode;
          language: CodeLanguage;
          ratio: AspectRatio;
          fps?: number;
          clipStartSec?: number;
          clipEndSec?: number;
          watermark?: string;
          showAlbumArt?: boolean;
          cues: Array<{
            id: number;
            startSec: number;
            endSec: number;
            originalLyric: string;
            codeText: string;
            emphasis: 'normal' | 'intense' | 'error';
          }>;
        }>(req);

        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });

        let streamClosed = false;
        const sendEvent = (obj: Record<string, unknown>) => {
          if (!streamClosed && !res.writableEnded) {
            res.write(`${JSON.stringify(obj)}\n`);
          }
        };

        const { cancelSignal, cancel } = makeCancelSignal();
        let wasCancelled = false;
        const triggerCancel = () => {
          if (!wasCancelled) {
            wasCancelled = true;
            cancel();
          }
        };
        state.activeRenderCancel = triggerCancel;
        res.on('close', () => {
          streamClosed = true;
          if (!res.writableEnded) {
            triggerCancel();
          }
        });

        const runId = `ui-render-${Date.now()}`;
        const tmpRoot = join(PROJECT_ROOT, '.lyrvox-tmp', runId);
        const tmpPublicDir = join(tmpRoot, 'public');
        let outPath = '';

        try {
          await mkdir(tmpPublicDir, { recursive: true });
          await copyBundledFontsToPublic(tmpPublicDir);

          if (state.durationSec < 1 && state.audioPath && existsSync(state.audioPath)) {
            const reprobed = await extractAudioMetadata(state.audioPath);
            if (reprobed.durationSec > state.durationSec) {
              state.durationSec = reprobed.durationSec;
            }
          }

          const sanitizedCues = body.cues.map((c, idx) => {
            const start = Math.max(0, Number(c.startSec) || 0);
            const nextStart = body.cues[idx + 1] ? Number(body.cues[idx + 1].startSec) : undefined;
            const end = resolveCueEndSec(start, Number(c.endSec) || 0, nextStart);
            return { ...c, startSec: start, endSec: end };
          });

          const fullDuration = Math.max(
            3,
            state.durationSec || Math.max(...sanitizedCues.map((c) => c.endSec), 10),
          );
          const clipStart = Math.max(0, Math.min(fullDuration - 0.5, Number(body.clipStartSec) || 0));
          const rawEnd =
            body.clipEndSec !== undefined && Number(body.clipEndSec) > clipStart + 0.4
              ? Math.min(fullDuration, Number(body.clipEndSec))
              : fullDuration;
          const clipEnd = Math.max(clipStart + 0.5, rawEnd);
          const isTrimmed = clipStart > 0.05 || clipEnd < fullDuration - 0.15;
          const durationSec = Math.max(1, clipEnd - clipStart);

          const audioFileName = `track${state.audioExt}`;
          const stagedAudioPath = join(tmpPublicDir, audioFileName);
          if (isTrimmed) {
            sendEvent({
              type: 'status',
              message: `Trimming audio clip (${clipStart.toFixed(1)}s → ${clipEnd.toFixed(1)}s)...`,
            });
            await trimAudioFile(state.audioPath, stagedAudioPath, clipStart, clipEnd);
          } else {
            await copyFile(state.audioPath, stagedAudioPath);
          }

          let albumArtFileName: string | undefined;
          if (body.showAlbumArt && state.coverPath && existsSync(state.coverPath)) {
            albumArtFileName = `cover${state.coverExt}`;
            await copyFile(state.coverPath, join(tmpPublicDir, albumArtFileName));
          }

          const theme = getThemePalette(body.themeName);
          const dims = ASPECT_DIMENSIONS[body.ratio] ?? ASPECT_DIMENSIONS['9:16'];
          const fps = Math.max(24, Math.min(60, Number(body.fps) || 60));
          const durationInFrames = Math.ceil(durationSec * fps);

          const filteredInputCues = isTrimmed
            ? sanitizedCues
                .filter((c) => c.endSec > clipStart + 0.05 && c.startSec < clipEnd - 0.05)
                .map((c) => {
                  const s = Math.max(0, c.startSec - clipStart);
                  const e = Math.min(durationSec, Math.max(s + 0.35, c.endSec - clipStart));
                  return { ...c, startSec: s, endSec: e };
                })
            : sanitizedCues;

          sendEvent({ type: 'status', message: `Highlighting syntax with Shiki (${theme.label})...` });
          const rawCues: RawCodeCue[] = filteredInputCues.map((c, idx) => ({
            id: idx,
            startSec: c.startSec,
            endSec: Math.max(c.startSec + 0.5, c.endSec),
            originalLyric: c.originalLyric || '',
            codeLines: (c.codeText || '').split('\n'),
            emphasis: c.emphasis ?? 'normal',
          }));

          const highlightedCues = await highlightCues(rawCues, body.language, theme);

          const props: LyricVideoProps = {
            title: body.title || 'Untitled',
            artist: body.artist || 'Unknown Artist',
            fileName: body.fileName || slugifyFileName(body.title || 'track', body.language),
            audioFileName,
            fps,
            width: dims.width,
            height: dims.height,
            durationInFrames,
            themeName: body.themeName,
            theme,
            visualStyle: body.visualStyle,
            cameraMode: body.cameraMode ?? 'cinematic-3d',
            mode: body.mode,
            language: body.language,
            engineLabel: 'LYRVOX Web Studio',
            albumArtFileName,
            showAlbumArt: Boolean(body.showAlbumArt && albumArtFileName),
            watermark: body.watermark?.trim() || undefined,
            cues: highlightedCues,
          };

          const slug = slugifyFileName(props.title, body.language).replace(/\.[^.]+$/, '');
          const clipSuffix = isTrimmed ? `_clip_${Math.round(clipStart)}-${Math.round(clipEnd)}s` : '';
          outPath = resolve(
            process.cwd(),
            'output',
            `${slug}_${body.mode}_${body.themeName}_${fps}fps${clipSuffix}.mp4`,
          );

          await renderLyricVideo({
            prepared: {
              props,
              lyricsSource: 'web-studio',
              engineUsed: 'web-studio',
              tmpPublicDir,
              cleanup: async () => {},
            },
            outputPath: outPath,
            cancelSignal,
            onStatus: (message) => sendEvent({ type: 'status', message }),
            onProgress: (percent) => sendEvent({ type: 'progress', percent }),
          });

          if (wasCancelled) {
            if (outPath && existsSync(outPath)) {
              await rm(outPath, { force: true }).catch(() => {});
            }
            sendEvent({ type: 'cancelled', message: 'Render cancelled by user.' });
          } else {
            state.lastRenderedPath = outPath;
            sendEvent({
              type: 'done',
              outputPath: outPath,
              downloadUrl: `/api/download?t=${Date.now()}`,
            });
          }
        } catch (err) {
          if (wasCancelled) {
            if (outPath && existsSync(outPath)) {
              await rm(outPath, { force: true }).catch(() => {});
            }
            sendEvent({ type: 'cancelled', message: 'Render cancelled by user.' });
          } else {
            sendEvent({
              type: 'error',
              message: err instanceof Error ? err.message : String(err),
            });
          }
        } finally {
          if (state.activeRenderCancel === triggerCancel) {
            state.activeRenderCancel = null;
          }
          await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
          if (!res.writableEnded) {
            res.end();
          }
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/download') {
        if (!state.lastRenderedPath || !existsSync(state.lastRenderedPath)) {
          sendJson(res, 404, { error: 'No rendered video available yet.' });
          return;
        }
        const stat = statSync(state.lastRenderedPath);
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(stat.size),
          'Content-Disposition': `attachment; filename="${basename(state.lastRenderedPath)}"`,
        });
        createReadStream(state.lastRenderedPath).pipe(res);
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', () => resolveListen());
  });

  const url = `http://127.0.0.1:${port}`;
  console.log(chalk.cyan.bold('\n♫ LYRVOX Web Studio is running!\n'));
  console.log(`  Local URL : ${chalk.green.underline(url)}`);
  console.log(chalk.dim('  Press Ctrl+C to stop the studio server.\n'));

  if (options?.openBrowser !== false) {
    openBrowserUrl(url);
  }

  await new Promise<void>((resolveStop) => {
    process.on('SIGINT', () => {
      console.log(chalk.dim('\nStopping LYRVOX Web Studio...'));
      server.close(() => resolveStop());
    });
  });
}
