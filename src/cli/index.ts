#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import chalk from 'chalk';
import { Command } from 'commander';
import ora from 'ora';
import { parseTimeToSec } from '../core/audio.js';
import { runDoctorChecks } from '../core/doctor.js';
import type { LyricSourceStrategy } from '../core/lyrics.js';
import {
  PROJECT_ROOT,
  prepareVideoProject,
  renderLyricVideo,
} from '../core/pipeline.js';
import { ASPECT_DIMENSIONS, LANGUAGE_META, THEME_PALETTES } from '../core/themes.js';
import type {
  AiProvider,
  AnimationMode,
  AspectRatio,
  CameraMode,
  CodeLanguage,
  ThemeName,
  VisualStyle,
} from '../core/types.js';
import type { WhisperModelChoice } from '../core/whisper.js';
import { startWebStudioServer } from '../ui/server.js';
import { runInteractiveWizard } from './interactive.js';

const execFileAsync = promisify(execFile);

const VALID_MODES: AnimationMode[] = ['pure', 'metaphor', 'hybrid'];
const VALID_STYLES: VisualStyle[] = ['vscode', 'terminal'];
const VALID_CAMERAS: CameraMode[] = ['cinematic-3d', 'static'];
const VALID_LANGS = Object.keys(LANGUAGE_META) as CodeLanguage[];
const VALID_THEMES = Object.keys(THEME_PALETTES) as ThemeName[];
const VALID_RATIOS = Object.keys(ASPECT_DIMENSIONS) as AspectRatio[];
const SUBCOMMANDS = new Set([
  'ui',
  'render',
  'preview',
  'demo',
  'doctor',
  'options',
  'help',
  '-h',
  '--help',
  '-V',
  '--version',
]);

function validateChoice<T extends string>(
  value: string,
  valid: readonly T[],
  flagName: string,
): T {
  if ((valid as readonly string[]).includes(value)) {
    return value as T;
  }
  console.error(
    chalk.red(`Invalid ${flagName}: "${value}". Valid options: ${valid.join(', ')}`),
  );
  process.exit(1);
}

interface CommonCliOptions {
  lyrics?: string;
  mode: string;
  style: string;
  camera: string;
  theme: string;
  lang: string;
  ratio: string;
  fps: string;
  title?: string;
  artist?: string;
  start?: string;
  end?: string;
  duration?: string;
  watermark?: string;
  albumArt?: boolean;
  aiProvider?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  openaiUrl?: string;
  openaiKey?: string;
  openaiModel?: string;
  ai: boolean;
  transcribe?: boolean;
  whisperModel?: string;
  whisperLang?: string;
}

function addCommonOptions(cmd: Command): Command {
  return cmd
    .option('-l, --lyrics <path>', 'Optional lyrics file (.lrc or .txt). If omitted, auto-fetches from LRCLIB then falls back to local Whisper')
    .option('-m, --mode <mode>', `Animation mode (${VALID_MODES.join(' | ')})`, 'hybrid')
    .option('-s, --style <style>', `Window style (${VALID_STYLES.join(' | ')})`, 'vscode')
    .option('-c, --camera <camera>', `Camera movement (${VALID_CAMERAS.join(' | ')})`, 'cinematic-3d')
    .option('-t, --theme <theme>', `VS Code / Shiki color theme (${VALID_THEMES.join(' | ')})`, 'tokyo-night')
    .option('--lang <lang>', `Code language (${VALID_LANGS.join(' | ')})`, 'ts')
    .option('-r, --ratio <ratio>', `Video aspect ratio (${VALID_RATIOS.join(' | ')})`, '9:16')
    .option('--fps <number>', 'Video frame rate (30 or 60)', '60')
    .option('--title <title>', 'Override song title for lyrics search & window header')
    .option('--artist <artist>', 'Override artist name for lyrics search & window header')
    .option('--start <time>', 'Clip start time in seconds or mm:ss (e.g. 30 or 0:45)')
    .option('--end <time>', 'Clip end time in seconds or mm:ss (e.g. 60 or 1:15)')
    .option('--duration <seconds>', 'Limit max render duration in seconds (great for quick tests)')
    .option('--watermark <text>', 'Custom status bar watermark/handle (replaces "⎇ main")')
    .option('--album-art', 'Enable blurred album art backdrop & mini thumbnail from audio cover art')
    .option('--transcribe', 'Transcribe lyrics directly from audio using Whisper Local')
    .option('--whisper-model <model>', 'Local Whisper model (base | small | medium)', 'small')
    .option('--whisper-lang <lang>', 'Vocal language for Whisper (auto | id | en | ja | ko | es | fr | zh | ms)', 'auto')
    .option('--ai-provider <provider>', 'AI metaphor provider (ollama | openai | none)', 'ollama')
    .option('--ollama-url <url>', 'Local Ollama server URL', 'http://127.0.0.1:11434')
    .option('--ollama-model <model>', 'Preferred Ollama model (e.g. qwen2.5:3b)')
    .option('--openai-url <url>', 'OpenAI-compatible API base URL (e.g. https://api.openai.com/v1)')
    .option('--openai-key <key>', 'API key for OpenAI-compatible endpoint (or set OPENAI_API_KEY)')
    .option('--openai-model <model>', 'Model name for OpenAI-compatible endpoint (e.g. gpt-4o-mini)')
    .option('--no-ai', 'Skip AI and use the Smart Rule-Based Engine directly');
}

async function generateDemoAssets(demoDir: string): Promise<{ audioPath: string; lrcPath: string }> {
  await mkdir(demoDir, { recursive: true });
  const audioPath = join(demoDir, 'demo_midnight_syntax.mp3');
  const lrcPath = join(demoDir, 'demo_midnight_syntax.lrc');

  await execFileAsync('ffmpeg', [
    '-y',
    '-f',
    'lavfi',
    '-i',
    "aevalsrc='0.24*sin(2*PI*220*t)+0.18*sin(2*PI*277.18*t)+0.16*sin(2*PI*329.63*t)+0.35*sin(2*PI*65*t)*exp(-6*mod(t,0.5))':s=44100:d=10",
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    audioPath,
  ]);

  const lrc = [
    '[ti:Midnight Syntax]',
    '[ar:LYRVOX Demo]',
    '[00:00.50]I am still waiting for you here',
    '[00:03.20]But you have already gone too far',
    '[00:06.10]Our memories stay cached forever',
    '[00:08.30]Tonight I dream of you again',
  ].join('\n');

  await writeFile(lrcPath, lrc, 'utf-8');
  return { audioPath, lrcPath };
}

async function executeRender(
  audioArg: string,
  opts: {
    output?: string;
    lyrics?: string;
    mode: AnimationMode;
    visualStyle: VisualStyle;
    cameraMode: CameraMode;
    theme: ThemeName;
    language: CodeLanguage;
    ratio: AspectRatio;
    fps: number;
    title?: string;
    artist?: string;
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
  },
): Promise<void> {
  const audioPath = resolve(audioArg);
  if (!existsSync(audioPath)) {
    console.error(chalk.red(`Audio file not found: ${audioPath}`));
    process.exit(1);
  }

  const defaultOut = join(
    process.cwd(),
    'output',
    `${basename(audioPath, extname(audioPath))}_${opts.mode}_${opts.theme}.mp4`,
  );
  const outputPath = resolve(opts.output ?? defaultOut);

  console.log(chalk.cyan.bold('\n♫ LYRVOX 60FPS Code-Video Generator\n'));
  const spinner = ora('Preparing project...').start();

  let prepared: Awaited<ReturnType<typeof prepareVideoProject>> | null = null;
  try {
    prepared = await prepareVideoProject({
      audioPath,
      lyricsPath: opts.lyrics,
      title: opts.title,
      artist: opts.artist,
      mode: opts.mode,
      visualStyle: opts.visualStyle,
      cameraMode: opts.cameraMode,
      theme: opts.theme,
      language: opts.language,
      ratio: opts.ratio,
      fps: opts.fps,
      clipStartSec: opts.clipStartSec,
      clipEndSec: opts.clipEndSec,
      maxDurationSec: opts.maxDurationSec,
      watermark: opts.watermark,
      showAlbumArt: opts.showAlbumArt,
      aiProvider: opts.aiProvider,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      openaiBaseUrl: opts.openaiBaseUrl,
      openaiApiKey: opts.openaiApiKey,
      openaiModel: opts.openaiModel,
      disableAi: opts.disableAi,
      lyricSource: opts.lyricSource,
      whisperModel: opts.whisperModel,
      whisperLanguage: opts.whisperLanguage,
      onStatus: (msg) => {
        spinner.text = msg;
      },
    });

    spinner.succeed(
      `Ready! ${chalk.bold(`${prepared.props.artist} - ${prepared.props.title}`)} (${prepared.props.cues.length} lyric cues)`,
    );
    console.log(
      chalk.dim(
        `  Lyrics source : ${prepared.lyricsSource}${prepared.matchedTrack ? ` (${prepared.matchedTrack})` : ''}`,
      ),
    );
    if (prepared.savedLrcPath) {
      console.log(
        chalk.yellow(
          `  Saved LRC     : ${prepared.savedLrcPath} (edit anytime if needed)`,
        ),
      );
    }
    console.log(
      chalk.dim(
        `  Code engine   : ${prepared.props.engineLabel}${prepared.fallbackReason ? ` — fallback: ${prepared.fallbackReason}` : ''}`,
      ),
    );
    console.log(
      chalk.dim(
        `  Video format  : ${prepared.props.width}x${prepared.props.height} @ ${opts.fps}fps | ${opts.visualStyle} | ${opts.cameraMode} | ${opts.theme} | ${opts.language}\n`,
      ),
    );

    const renderSpinner = ora('Starting render...').start();
    const outFile = await renderLyricVideo({
      prepared,
      outputPath,
      onStatus: (msg) => {
        renderSpinner.text = msg;
      },
      onProgress: (pct) => {
        renderSpinner.text = `Rendering 60fps video... ${pct}%`;
      },
    });

    renderSpinner.succeed(chalk.green.bold(`Video rendered successfully: ${outFile}`));
  } catch (err) {
    spinner.fail(chalk.red('Failed to process video'));
    console.error(chalk.red(err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  } finally {
    if (prepared) {
      await prepared.cleanup();
    }
  }
}

async function executePreview(
  audioArg: string,
  opts: {
    lyrics?: string;
    mode: AnimationMode;
    visualStyle: VisualStyle;
    cameraMode: CameraMode;
    theme: ThemeName;
    language: CodeLanguage;
    ratio: AspectRatio;
    fps: number;
    title?: string;
    artist?: string;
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
  },
): Promise<void> {
  const audioPath = resolve(audioArg);
  if (!existsSync(audioPath)) {
    console.error(chalk.red(`Audio file not found: ${audioPath}`));
    process.exit(1);
  }

  const spinner = ora('Preparing preview...').start();
  let prepared: Awaited<ReturnType<typeof prepareVideoProject>> | null = null;

  try {
    prepared = await prepareVideoProject({
      audioPath,
      lyricsPath: opts.lyrics,
      title: opts.title,
      artist: opts.artist,
      mode: opts.mode,
      visualStyle: opts.visualStyle,
      cameraMode: opts.cameraMode,
      theme: opts.theme,
      language: opts.language,
      ratio: opts.ratio,
      fps: opts.fps,
      clipStartSec: opts.clipStartSec,
      clipEndSec: opts.clipEndSec,
      maxDurationSec: opts.maxDurationSec,
      watermark: opts.watermark,
      showAlbumArt: opts.showAlbumArt,
      aiProvider: opts.aiProvider,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      openaiBaseUrl: opts.openaiBaseUrl,
      openaiApiKey: opts.openaiApiKey,
      openaiModel: opts.openaiModel,
      disableAi: opts.disableAi,
      lyricSource: opts.lyricSource,
      whisperModel: opts.whisperModel,
      whisperLanguage: opts.whisperLanguage,
      onStatus: (msg) => {
        spinner.text = msg;
      },
    });

    const activePreviewFile = join(PROJECT_ROOT, 'src', 'remotion', 'activePreviewProps.json');
    await writeFile(activePreviewFile, JSON.stringify(prepared.props, null, 2), 'utf-8');

    spinner.succeed('Preview ready! Launching Remotion Studio...');
    if (prepared.savedLrcPath) {
      console.log(
        chalk.yellow(
          `  Saved LRC     : ${prepared.savedLrcPath} (edit anytime if needed)`,
        ),
      );
    }

    const remotionBin = join(
      PROJECT_ROOT,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'remotion.cmd' : 'remotion',
    );
    const entryPoint = join(PROJECT_ROOT, 'src', 'remotion', 'index.ts');

    const child = spawn(
      remotionBin,
      ['studio', entryPoint, '--public-dir', prepared.tmpPublicDir],
      { stdio: 'inherit', cwd: PROJECT_ROOT, shell: process.platform === 'win32' },
    );

    const cleanup = async () => {
      await writeFile(activePreviewFile, '{}\n', 'utf-8').catch(() => {});
      if (prepared) {
        await prepared.cleanup();
        prepared = null;
      }
    };

    process.on('SIGINT', () => {
      child.kill('SIGINT');
    });

    await new Promise<void>((resolvePromise) => {
      child.on('exit', () => resolvePromise());
    });
    await cleanup();
  } catch (err) {
    spinner.fail(chalk.red('Failed to launch preview'));
    console.error(chalk.red(err instanceof Error ? err.message : String(err)));
    if (prepared) await prepared.cleanup();
    process.exitCode = 1;
  }
}

async function executeDemo(opts: {
  output: string;
  lyrics?: string;
  mode: AnimationMode;
  visualStyle: VisualStyle;
  cameraMode: CameraMode;
  theme: ThemeName;
  language: CodeLanguage;
  ratio: AspectRatio;
  fps: number;
  title?: string;
  artist?: string;
  maxDurationSec?: number;
  ollamaUrl?: string;
  ollamaModel?: string;
  disableAi?: boolean;
}): Promise<void> {
  console.log(chalk.cyan.bold('\n♫ LYRVOX Demo Render\n'));
  const spinner = ora('Generating 10s synth demo audio...').start();

  const demoDir = join(PROJECT_ROOT, '.lyrvox-tmp', 'demo-assets');
  let prepared: Awaited<ReturnType<typeof prepareVideoProject>> | null = null;
  try {
    const { audioPath, lrcPath } = await generateDemoAssets(demoDir);

    prepared = await prepareVideoProject({
      audioPath,
      lyricsPath: opts.lyrics ?? lrcPath,
      title: opts.title ?? 'Midnight Syntax',
      artist: opts.artist ?? 'LYRVOX Demo',
      mode: opts.mode,
      visualStyle: opts.visualStyle,
      cameraMode: opts.cameraMode,
      theme: opts.theme,
      language: opts.language,
      ratio: opts.ratio,
      fps: opts.fps,
      maxDurationSec: opts.maxDurationSec ?? 10,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      disableAi: opts.disableAi,
      onStatus: (msg) => {
        spinner.text = msg;
      },
    });

    spinner.succeed(
      `Demo ready (${prepared.props.engineLabel}${prepared.fallbackReason ? ` — ${prepared.fallbackReason}` : ''})`,
    );

    const renderSpinner = ora('Rendering 60fps demo video...').start();
    const outFile = await renderLyricVideo({
      prepared,
      outputPath: resolve(opts.output),
      onStatus: (msg) => {
        renderSpinner.text = msg;
      },
      onProgress: (pct) => {
        renderSpinner.text = `Rendering demo... ${pct}%`;
      },
    });

    renderSpinner.succeed(chalk.green.bold(`Demo video complete: ${outFile}`));
  } catch (err) {
    spinner.fail(chalk.red('Failed to render demo'));
    console.error(chalk.red(err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  } finally {
    if (prepared) {
      await prepared.cleanup();
    }
  }
}

async function main(): Promise<void> {
  const userArgs = process.argv.slice(2);

  if (userArgs.length === 0 || (userArgs.length === 1 && !SUBCOMMANDS.has(userArgs[0]))) {
    const selection = await runInteractiveWizard(userArgs[0]);
    if (!selection.audioPath) {
      await executeDemo({
        output: './output/demo_60fps.mp4',
        mode: selection.mode,
        visualStyle: selection.visualStyle,
        cameraMode: selection.cameraMode,
        theme: selection.theme,
        language: selection.language,
        ratio: selection.ratio,
        fps: 60,
      });
      return;
    }

    if (selection.action === 'ui') {
      await startWebStudioServer({
        initialAudioPath: selection.audioPath,
        openBrowser: true,
        initialSettings: {
          mode: selection.mode,
          visualStyle: selection.visualStyle,
          cameraMode: selection.cameraMode,
          themeName: selection.theme,
          language: selection.language,
          ratio: selection.ratio,
          lyricsPath: selection.lyricsPath,
          whisperModel: selection.whisperModel,
          whisperLanguage: selection.whisperLanguage,
        },
      });
      return;
    }

    if (selection.action === 'preview') {
      await executePreview(selection.audioPath, {
        lyrics: selection.lyricsPath,
        lyricSource: selection.lyricSource,
        whisperModel: selection.whisperModel,
        whisperLanguage: selection.whisperLanguage,
        mode: selection.mode,
        visualStyle: selection.visualStyle,
        cameraMode: selection.cameraMode,
        theme: selection.theme,
        language: selection.language,
        ratio: selection.ratio,
        fps: 60,
      });
    } else {
      await executeRender(selection.audioPath, {
        lyrics: selection.lyricsPath,
        lyricSource: selection.lyricSource,
        whisperModel: selection.whisperModel,
        whisperLanguage: selection.whisperLanguage,
        mode: selection.mode,
        visualStyle: selection.visualStyle,
        cameraMode: selection.cameraMode,
        theme: selection.theme,
        language: selection.language,
        ratio: selection.ratio,
        fps: 60,
      });
    }
    return;
  }

  const program = new Command();

  program
    .name('lyrvox')
    .description('Create 60fps code-syntax music lyric videos from audio files (run "lyrvox" for interactive menu or "lyrvox ui" for Web Studio)')
    .version('0.1.0');

  program
    .command('ui [audio]')
    .description('Launch the LYRVOX Web Studio editor in your browser (all-in-one cue editor, live sync & 60fps MP4 export)')
    .option('-p, --port <number>', 'Local port for Web Studio', '4173')
    .option('--no-open', 'Do not automatically open the browser')
    .action(async (audioArg: string | undefined, opts: { port: string; open: boolean }) => {
      await startWebStudioServer({
        port: Number.parseInt(opts.port, 10) || 4173,
        openBrowser: opts.open,
        initialAudioPath: audioArg,
      });
    });

  addCommonOptions(
    program
      .command('render <audio>')
      .description('Render a 60fps MP4 lyric video from an audio file (.mp3 / .wav / .flac)')
      .option('-o, --output <path>', 'Output .mp4 file path'),
  ).action(async (audioArg: string, opts: CommonCliOptions & { output?: string }) => {
    await executeRender(audioArg, {
      output: opts.output,
      lyrics: opts.lyrics,
      mode: validateChoice(opts.mode, VALID_MODES, '--mode'),
      visualStyle: validateChoice(opts.style, VALID_STYLES, '--style'),
      cameraMode: validateChoice(opts.camera, VALID_CAMERAS, '--camera'),
      theme: validateChoice(opts.theme, VALID_THEMES, '--theme'),
      language: validateChoice(opts.lang, VALID_LANGS, '--lang'),
      ratio: validateChoice(opts.ratio, VALID_RATIOS, '--ratio'),
      fps: Math.max(24, Math.min(60, Number.parseInt(opts.fps, 10) || 60)),
      title: opts.title,
      artist: opts.artist,
      clipStartSec: parseTimeToSec(opts.start),
      clipEndSec: parseTimeToSec(opts.end),
      maxDurationSec: opts.duration ? Number.parseFloat(opts.duration) : undefined,
      watermark: opts.watermark,
      showAlbumArt: Boolean(opts.albumArt),
      aiProvider: (opts.aiProvider as AiProvider) ?? (opts.openaiUrl ? 'openai' : 'ollama'),
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      openaiBaseUrl: opts.openaiUrl,
      openaiApiKey: opts.openaiKey ?? process.env.OPENAI_API_KEY,
      openaiModel: opts.openaiModel,
      disableAi: !opts.ai,
      lyricSource: opts.transcribe ? 'whisper' : 'auto',
      whisperModel: (opts.whisperModel as WhisperModelChoice) ?? 'small',
      whisperLanguage: opts.whisperLang ?? 'auto',
    });
  });

  addCommonOptions(
    program
      .command('preview <audio>')
      .description('Open interactive Remotion Studio preview in your browser'),
  ).action(async (audioArg: string, opts: CommonCliOptions) => {
    await executePreview(audioArg, {
      lyrics: opts.lyrics,
      mode: validateChoice(opts.mode, VALID_MODES, '--mode'),
      visualStyle: validateChoice(opts.style, VALID_STYLES, '--style'),
      cameraMode: validateChoice(opts.camera, VALID_CAMERAS, '--camera'),
      theme: validateChoice(opts.theme, VALID_THEMES, '--theme'),
      language: validateChoice(opts.lang, VALID_LANGS, '--lang'),
      ratio: validateChoice(opts.ratio, VALID_RATIOS, '--ratio'),
      fps: Math.max(24, Math.min(60, Number.parseInt(opts.fps, 10) || 60)),
      title: opts.title,
      artist: opts.artist,
      clipStartSec: parseTimeToSec(opts.start),
      clipEndSec: parseTimeToSec(opts.end),
      maxDurationSec: opts.duration ? Number.parseFloat(opts.duration) : undefined,
      watermark: opts.watermark,
      showAlbumArt: Boolean(opts.albumArt),
      aiProvider: (opts.aiProvider as AiProvider) ?? (opts.openaiUrl ? 'openai' : 'ollama'),
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      openaiBaseUrl: opts.openaiUrl,
      openaiApiKey: opts.openaiKey ?? process.env.OPENAI_API_KEY,
      openaiModel: opts.openaiModel,
      disableAi: !opts.ai,
      lyricSource: opts.transcribe ? 'whisper' : 'auto',
      whisperModel: (opts.whisperModel as WhisperModelChoice) ?? 'small',
      whisperLanguage: opts.whisperLang ?? 'auto',
    });
  });

  addCommonOptions(
    program
      .command('demo')
      .description('Generate a 10s synth track + sample lyrics and render a 60fps MP4 demo'),
  )
    .option('-o, --output <path>', 'Demo .mp4 output path', './output/demo_60fps.mp4')
    .action(async (opts: CommonCliOptions & { output: string }) => {
      await executeDemo({
        output: opts.output,
        lyrics: opts.lyrics,
        mode: validateChoice(opts.mode, VALID_MODES, '--mode'),
        visualStyle: validateChoice(opts.style, VALID_STYLES, '--style'),
        cameraMode: validateChoice(opts.camera, VALID_CAMERAS, '--camera'),
        theme: validateChoice(opts.theme, VALID_THEMES, '--theme'),
        language: validateChoice(opts.lang, VALID_LANGS, '--lang'),
        ratio: validateChoice(opts.ratio, VALID_RATIOS, '--ratio'),
        fps: Math.max(24, Math.min(60, Number.parseInt(opts.fps, 10) || 60)),
        title: opts.title,
        artist: opts.artist,
        maxDurationSec: opts.duration ? Number.parseFloat(opts.duration) : 10,
        ollamaUrl: opts.ollamaUrl,
        ollamaModel: opts.ollamaModel,
        disableAi: !opts.ai,
      });
    });

  program
    .command('doctor')
    .description('Check system dependencies (FFmpeg, FFprobe, Whisper toolchain, Ollama, Remotion Chromium, fonts)')
    .option('--ollama-url <url>', 'Local Ollama server URL', 'http://127.0.0.1:11434')
    .action(async (opts: { ollamaUrl: string }) => {
      console.log(chalk.cyan.bold('\n♫ LYRVOX Doctor — Environment Diagnostics\n'));
      const checks = await runDoctorChecks(opts.ollamaUrl);
      let hasFailures = false;
      for (const c of checks) {
        const icon =
          c.status === 'ok'
            ? chalk.green('✔')
            : c.status === 'warn'
              ? chalk.yellow('⚠')
              : chalk.red('✖');
        const badge = c.required ? chalk.dim('[required]') : chalk.dim('[optional]');
        console.log(`  ${icon} ${chalk.bold(c.name)} ${badge}`);
        console.log(`    ${c.status === 'fail' ? chalk.red(c.detail) : chalk.dim(c.detail)}`);
        if (c.hint) {
          console.log(`    ${chalk.cyan(`→ ${c.hint}`)}`);
        }
        if (c.status === 'fail') hasFailures = true;
      }
      console.log('');
      if (hasFailures) {
        console.log(chalk.red.bold('Some required dependencies are missing. Please install them before rendering.\n'));
        process.exitCode = 1;
      } else {
        console.log(chalk.green.bold('All required dependencies are ready!\n'));
      }
    });

  program
    .command('options')
    .description('List available animation modes, themes, code languages, and aspect ratios')
    .action(() => {
      console.log(chalk.cyan.bold('\n♫ LYRVOX Options\n'));
      console.log(chalk.bold('Modes (--mode):'), VALID_MODES.join(', '));
      console.log(chalk.bold('Styles (--style):'), VALID_STYLES.join(', '));
      console.log(chalk.bold('Cameras (--camera):'), VALID_CAMERAS.join(', '));
      console.log(chalk.bold('Themes (--theme):'), VALID_THEMES.join(', '));
      console.log(chalk.bold('Languages (--lang):'), VALID_LANGS.join(', '));
      console.log(chalk.bold('Ratios (--ratio):'), VALID_RATIOS.join(', '));
      console.log('');
    });

  await program.parseAsync();
}

main();
