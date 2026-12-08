import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, extname, join, resolve } from 'node:path';
import chalk from 'chalk';
import { extractAudioMetadata } from '../core/audio.js';
import { codeifyLyrics, type RawCodeCue } from '../core/codeify.js';
import { highlightCues } from '../core/highlight.js';
import {
  fetchLyricsFromLrclib,
  parseLrc,
  parsePlainTextLyrics,
} from '../core/lyrics.js';
import { PROJECT_ROOT, renderLyricVideo } from '../core/pipeline.js';
import {
  ASPECT_DIMENSIONS,
  getThemePalette,
  LANGUAGE_META,
  slugifyFileName,
  THEME_PALETTES,
} from '../core/themes.js';
import type {
  AnimationMode,
  AspectRatio,
  CameraMode,
  CodeLanguage,
  LyricLine,
  LyricVideoProps,
  ThemeName,
  VisualStyle,
} from '../core/types.js';
import {
  serializeToLrc,
  transcribeWithLocalWhisper,
  type WhisperModelChoice,
} from '../core/whisper.js';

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
  initialMeta: { title: string; artist: string; durationSec: number } | null;
  initialSettings: WebStudioInitialSettings | null;
  initialCues: InitialStudioCue[] | null;
  lastRenderedPath: string | null;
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
  const sessionDir = join(PROJECT_ROOT, '.lyricmaker-tmp', 'ui-session');
  await mkdir(sessionDir, { recursive: true });

  const state: UiSessionState = {
    audioPath: null,
    audioExt: '.mp3',
    originalAudioName: '',
    durationSec: 0,
    initialMeta: null,
    initialSettings: options?.initialSettings ?? null,
    initialCues: null,
    lastRenderedPath: null,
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
        sendJson(res, 200, {
          themes: THEME_PALETTES,
          languages: LANGUAGE_META,
          ratios: ASPECT_DIMENSIONS,
          hasAudio: Boolean(state.audioPath && existsSync(state.audioPath)),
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

        sendJson(res, 200, {
          ok: true,
          title: meta.title,
          artist: meta.artist,
          durationSec: meta.durationSec,
          audioUrl: `/api/audio?t=${Date.now()}`,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/lyrics/lrclib') {
        const body = await readJsonBody<{
          title: string;
          artist: string;
          mode: AnimationMode;
          language: CodeLanguage;
          visualStyle: VisualStyle;
          disableAi?: boolean;
        }>(req);

        const found = await fetchLyricsFromLrclib({
          title: body.title,
          artist: body.artist,
          durationSec: state.durationSec || 180,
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
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          source: found.source,
          matchedTrack: found.matchedTrack,
          title: found.matchedTitle ?? body.title,
          artist: found.matchedArtist ?? body.artist,
          engineLabel: codeified.engineLabel,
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
        const body = await readJsonBody<{
          model?: WhisperModelChoice;
          whisperLanguage?: string;
          mode: AnimationMode;
          language: CodeLanguage;
          visualStyle: VisualStyle;
          disableAi?: boolean;
        }>(req);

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
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          source: 'whisper-local',
          savedLrcPath: whisperRes.savedLrcPath,
          engineLabel: codeified.engineLabel,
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
        const body = await readJsonBody<{
          text: string;
          mode: AnimationMode;
          language: CodeLanguage;
          visualStyle: VisualStyle;
          disableAi?: boolean;
        }>(req);

        const dur = state.durationSec || 120;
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
          disableAi: body.disableAi,
        });

        sendJson(res, 200, {
          source: hasTimestamps ? 'import-lrc' : 'import-txt',
          engineLabel: codeified.engineLabel,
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
        const body = await readJsonBody<{
          cues: Array<{ startSec: number; endSec: number; originalLyric: string }>;
          mode: AnimationMode;
          language: CodeLanguage;
          visualStyle: VisualStyle;
          disableAi?: boolean;
        }>(req);

        const lyricLines: LyricLine[] = body.cues.map((c) => ({
          startSec: Number(c.startSec) || 0,
          endSec: Number(c.endSec) || 1,
          text: c.originalLyric || '',
        }));

        const codeified = await codeifyLyrics(lyricLines, {
          mode: body.mode,
          language: body.language,
          visualStyle: body.visualStyle,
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

        const sendEvent = (obj: Record<string, unknown>) => {
          res.write(`${JSON.stringify(obj)}\n`);
        };

        const runId = `ui-render-${Date.now()}`;
        const tmpRoot = join(PROJECT_ROOT, '.lyricmaker-tmp', runId);
        const tmpPublicDir = join(tmpRoot, 'public');

        try {
          await mkdir(tmpPublicDir, { recursive: true });
          const audioFileName = `track${state.audioExt}`;
          await copyFile(state.audioPath, join(tmpPublicDir, audioFileName));

          const theme = getThemePalette(body.themeName);
          const dims = ASPECT_DIMENSIONS[body.ratio] ?? ASPECT_DIMENSIONS['9:16'];
          const fps = body.fps ?? 60;
          const durationSec = Math.max(
            3,
            state.durationSec ||
              Math.max(...body.cues.map((c) => c.endSec), 10),
          );
          const durationInFrames = Math.ceil(durationSec * fps);

          sendEvent({ type: 'status', message: `Highlighting syntax with Shiki (${theme.label})...` });
          const rawCues: RawCodeCue[] = body.cues.map((c, idx) => ({
            id: idx,
            startSec: Number(c.startSec) || 0,
            endSec: Math.max((Number(c.startSec) || 0) + 0.5, Number(c.endSec) || 1),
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
            cues: highlightedCues,
          };

          const slug = slugifyFileName(props.title, body.language).replace(/\.[^.]+$/, '');
          const outPath = resolve(
            process.cwd(),
            'output',
            `${slug}_${body.mode}_${body.themeName}.mp4`,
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
            onStatus: (message) => sendEvent({ type: 'status', message }),
            onProgress: (percent) => sendEvent({ type: 'progress', percent }),
          });

          state.lastRenderedPath = outPath;
          sendEvent({
            type: 'done',
            outputPath: outPath,
            downloadUrl: `/api/download?t=${Date.now()}`,
          });
        } catch (err) {
          sendEvent({
            type: 'error',
            message: err instanceof Error ? err.message : String(err),
          });
        } finally {
          await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
          res.end();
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
