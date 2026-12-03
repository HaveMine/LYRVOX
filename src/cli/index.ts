#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import chalk from 'chalk';
import { Command } from 'commander';
import ora from 'ora';
import type { LyricSourceStrategy } from '../core/lyrics.js';
import {
  PROJECT_ROOT,
  prepareVideoProject,
  renderLyricVideo,
} from '../core/pipeline.js';
import { ASPECT_DIMENSIONS, LANGUAGE_META, THEME_PALETTES } from '../core/themes.js';
import type {
  AnimationMode,
  AspectRatio,
  CodeLanguage,
  ThemeName,
  VisualStyle,
} from '../core/types.js';
import type { WhisperModelChoice } from '../core/whisper.js';
import { runInteractiveWizard } from './interactive.js';

const execFileAsync = promisify(execFile);

const VALID_MODES: AnimationMode[] = ['pure', 'metaphor', 'hybrid'];
const VALID_STYLES: VisualStyle[] = ['vscode', 'terminal'];
const VALID_LANGS = Object.keys(LANGUAGE_META) as CodeLanguage[];
const VALID_THEMES = Object.keys(THEME_PALETTES) as ThemeName[];
const VALID_RATIOS = Object.keys(ASPECT_DIMENSIONS) as AspectRatio[];
const SUBCOMMANDS = new Set(['render', 'preview', 'demo', 'options', 'help', '-h', '--help', '-V', '--version']);

function validateChoice<T extends string>(
  value: string,
  valid: readonly T[],
  flagName: string,
): T {
  if ((valid as readonly string[]).includes(value)) {
    return value as T;
  }
  console.error(
    chalk.red(`Nilai ${flagName} tidak valid: "${value}". Pilihan: ${valid.join(', ')}`),
  );
  process.exit(1);
}

interface CommonCliOptions {
  lyrics?: string;
  mode: string;
  style: string;
  theme: string;
  lang: string;
  ratio: string;
  fps: string;
  title?: string;
  artist?: string;
  duration?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  ai: boolean;
  transcribe?: boolean;
  whisperModel?: string;
  whisperLang?: string;
}

function addCommonOptions(cmd: Command): Command {
  return cmd
    .option('-l, --lyrics <path>', 'File lirik opsional (.lrc atau .txt). Jika kosong, otomatis cari di LRCLIB lalu fallback Whisper')
    .option('-m, --mode <mode>', `Mode animasi (${VALID_MODES.join(' | ')})`, 'hybrid')
    .option('-s, --style <style>', `Gaya tampilan (${VALID_STYLES.join(' | ')})`, 'vscode')
    .option('-t, --theme <theme>', `Tema warna Shiki/VS Code (${VALID_THEMES.join(' | ')})`, 'tokyo-night')
    .option('--lang <lang>', `Bahasa syntax (${VALID_LANGS.join(' | ')})`, 'ts')
    .option('-r, --ratio <ratio>', `Rasio video (${VALID_RATIOS.join(' | ')})`, '9:16')
    .option('--fps <number>', 'Frame rate video', '60')
    .option('--title <title>', 'Override judul lagu untuk pencarian lirik & header')
    .option('--artist <artist>', 'Override nama artis untuk pencarian lirik & header')
    .option('--duration <seconds>', 'Batasi durasi maksimal render (detik), cocok untuk tes cepat')
    .option('--transcribe', 'Langsung transcribe lirik dari audio via Whisper lokal (cocok buat lagu DJ/Remix)')
    .option('--whisper-model <model>', 'Model Whisper lokal (base | small | medium)', 'small')
    .option('--whisper-lang <lang>', 'Bahasa vokal untuk Whisper (auto | id | en)', 'auto')
    .option('--ollama-url <url>', 'URL Ollama lokal', 'http://127.0.0.1:11434')
    .option('--ollama-model <model>', 'Model Ollama pilihan (misal qwen2.5:3b)')
    .option('--no-ai', 'Lewati Ollama dan langsung gunakan Smart Rule-Based Engine');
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
    '[00:00.50]Aku masih menunggumu di sini',
    '[00:03.20]Tapi kamu sudah pergi terlalu jauh',
    '[00:06.10]Kenangan kita masih tersimpan selamanya',
    '[00:08.30]Malam ini ku bermimpi tentangmu lagi',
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
    lyricSource?: LyricSourceStrategy;
    whisperModel?: WhisperModelChoice;
    whisperLanguage?: string;
  },
): Promise<void> {
  const audioPath = resolve(audioArg);
  if (!existsSync(audioPath)) {
    console.error(chalk.red(`File audio tidak ditemukan: ${audioPath}`));
    process.exit(1);
  }

  const defaultOut = join(
    process.cwd(),
    'output',
    `${basename(audioPath, extname(audioPath))}_${opts.mode}_${opts.theme}.mp4`,
  );
  const outputPath = resolve(opts.output ?? defaultOut);

  console.log(chalk.cyan.bold('\n♫ LYRVOX 60FPS Code-Video Generator\n'));
  const spinner = ora('Menyiapkan project...').start();

  let prepared: Awaited<ReturnType<typeof prepareVideoProject>> | null = null;
  try {
    prepared = await prepareVideoProject({
      audioPath,
      lyricsPath: opts.lyrics,
      title: opts.title,
      artist: opts.artist,
      mode: opts.mode,
      visualStyle: opts.visualStyle,
      theme: opts.theme,
      language: opts.language,
      ratio: opts.ratio,
      fps: opts.fps,
      maxDurationSec: opts.maxDurationSec,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      disableAi: opts.disableAi,
      lyricSource: opts.lyricSource,
      whisperModel: opts.whisperModel,
      whisperLanguage: opts.whisperLanguage,
      onStatus: (msg) => {
        spinner.text = msg;
      },
    });

    spinner.succeed(
      `Siap! ${chalk.bold(`${prepared.props.artist} - ${prepared.props.title}`)} (${prepared.props.cues.length} baris lirik)`,
    );
    console.log(
      chalk.dim(
        `  Sumber lirik : ${prepared.lyricsSource}${prepared.matchedTrack ? ` (${prepared.matchedTrack})` : ''}`,
      ),
    );
    if (prepared.savedLrcPath) {
      console.log(
        chalk.yellow(
          `  LRC disimpan : ${prepared.savedLrcPath} (bisa diedit kalau ada typo!)`,
        ),
      );
    }
    console.log(
      chalk.dim(
        `  Code Engine  : ${prepared.props.engineLabel}${prepared.fallbackReason ? ` — fallback: ${prepared.fallbackReason}` : ''}`,
      ),
    );
    console.log(
      chalk.dim(
        `  Format Video : ${prepared.props.width}x${prepared.props.height} @ ${opts.fps}fps | ${opts.visualStyle} | ${opts.theme} | ${opts.language}\n`,
      ),
    );

    const renderSpinner = ora('Memulai proses render...').start();
    const outFile = await renderLyricVideo({
      prepared,
      outputPath,
      onStatus: (msg) => {
        renderSpinner.text = msg;
      },
      onProgress: (pct) => {
        renderSpinner.text = `Merender video 60fps... ${pct}%`;
      },
    });

    renderSpinner.succeed(chalk.green.bold(`Video berhasil dirender: ${outFile}`));
  } catch (err) {
    spinner.fail(chalk.red('Gagal memproses video'));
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
    lyricSource?: LyricSourceStrategy;
    whisperModel?: WhisperModelChoice;
    whisperLanguage?: string;
  },
): Promise<void> {
  const audioPath = resolve(audioArg);
  if (!existsSync(audioPath)) {
    console.error(chalk.red(`File audio tidak ditemukan: ${audioPath}`));
    process.exit(1);
  }

  const spinner = ora('Menyiapkan preview...').start();
  let prepared: Awaited<ReturnType<typeof prepareVideoProject>> | null = null;

  try {
    prepared = await prepareVideoProject({
      audioPath,
      lyricsPath: opts.lyrics,
      title: opts.title,
      artist: opts.artist,
      mode: opts.mode,
      visualStyle: opts.visualStyle,
      theme: opts.theme,
      language: opts.language,
      ratio: opts.ratio,
      fps: opts.fps,
      maxDurationSec: opts.maxDurationSec,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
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

    spinner.succeed('Preview siap! Membuka Remotion Studio...');
    if (prepared.savedLrcPath) {
      console.log(
        chalk.yellow(
          `  LRC disimpan : ${prepared.savedLrcPath} (bisa diedit kalau ada typo!)`,
        ),
      );
    }

    const remotionBin = join(PROJECT_ROOT, 'node_modules', '.bin', 'remotion');
    const entryPoint = join(PROJECT_ROOT, 'src', 'remotion', 'index.ts');

    const child = spawn(
      remotionBin,
      ['studio', entryPoint, '--public-dir', prepared.tmpPublicDir],
      { stdio: 'inherit', cwd: PROJECT_ROOT },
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
    spinner.fail(chalk.red('Gagal membuka preview'));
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
  const spinner = ora('Membuat audio synth demo (10 detik)...').start();

  const demoDir = join(PROJECT_ROOT, '.lyricmaker-tmp', 'demo-assets');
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
      `Demo siap (${prepared.props.engineLabel}${prepared.fallbackReason ? ` — ${prepared.fallbackReason}` : ''})`,
    );

    const renderSpinner = ora('Merender video demo 60fps...').start();
    const outFile = await renderLyricVideo({
      prepared,
      outputPath: resolve(opts.output),
      onStatus: (msg) => {
        renderSpinner.text = msg;
      },
      onProgress: (pct) => {
        renderSpinner.text = `Merender demo 60fps... ${pct}%`;
      },
    });

    renderSpinner.succeed(chalk.green.bold(`Video demo selesai: ${outFile}`));
  } catch (err) {
    spinner.fail(chalk.red('Gagal merender demo'));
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

  // Interactive shortcut: `lyrvox` or `lyrvox lagu.mp3`
  if (userArgs.length === 0 || (userArgs.length === 1 && !SUBCOMMANDS.has(userArgs[0]))) {
    const selection = await runInteractiveWizard(userArgs[0]);
    if (!selection.audioPath) {
      await executeDemo({
        output: './output/demo_60fps.mp4',
        mode: selection.mode,
        visualStyle: selection.visualStyle,
        theme: selection.theme,
        language: selection.language,
        ratio: selection.ratio,
        fps: 60,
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
    .description('Bikin video lirik gaya kode / syntax 60fps dari file lagu (ketik "lyrvox" untuk menu interaktif)')
    .version('0.1.0');

  addCommonOptions(
    program
      .command('render <audio>')
      .description('Render video lirik 60fps MP4 dari file audio (.mp3 / .wav / .flac)')
      .option('-o, --output <path>', 'Path file output .mp4'),
  ).action(async (audioArg: string, opts: CommonCliOptions & { output?: string }) => {
    await executeRender(audioArg, {
      output: opts.output,
      lyrics: opts.lyrics,
      mode: validateChoice(opts.mode, VALID_MODES, '--mode'),
      visualStyle: validateChoice(opts.style, VALID_STYLES, '--style'),
      theme: validateChoice(opts.theme, VALID_THEMES, '--theme'),
      language: validateChoice(opts.lang, VALID_LANGS, '--lang'),
      ratio: validateChoice(opts.ratio, VALID_RATIOS, '--ratio'),
      fps: Math.max(24, Math.min(60, Number.parseInt(opts.fps, 10) || 60)),
      title: opts.title,
      artist: opts.artist,
      maxDurationSec: opts.duration ? Number.parseFloat(opts.duration) : undefined,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      disableAi: !opts.ai,
      lyricSource: opts.transcribe ? 'whisper' : 'auto',
      whisperModel: (opts.whisperModel as WhisperModelChoice) ?? 'small',
      whisperLanguage: opts.whisperLang ?? 'auto',
    });
  });

  addCommonOptions(
    program
      .command('preview <audio>')
      .description('Buka live preview interaktif di browser sebelum render MP4'),
  ).action(async (audioArg: string, opts: CommonCliOptions) => {
    await executePreview(audioArg, {
      lyrics: opts.lyrics,
      mode: validateChoice(opts.mode, VALID_MODES, '--mode'),
      visualStyle: validateChoice(opts.style, VALID_STYLES, '--style'),
      theme: validateChoice(opts.theme, VALID_THEMES, '--theme'),
      language: validateChoice(opts.lang, VALID_LANGS, '--lang'),
      ratio: validateChoice(opts.ratio, VALID_RATIOS, '--ratio'),
      fps: Math.max(24, Math.min(60, Number.parseInt(opts.fps, 10) || 60)),
      title: opts.title,
      artist: opts.artist,
      maxDurationSec: opts.duration ? Number.parseFloat(opts.duration) : undefined,
      ollamaUrl: opts.ollamaUrl,
      ollamaModel: opts.ollamaModel,
      disableAi: !opts.ai,
      lyricSource: opts.transcribe ? 'whisper' : 'auto',
      whisperModel: (opts.whisperModel as WhisperModelChoice) ?? 'small',
      whisperLanguage: opts.whisperLang ?? 'auto',
    });
  });

  addCommonOptions(
    program
      .command('demo')
      .description('Generate audio synth 10 detik + lirik demo dan langsung render MP4 60fps'),
  )
    .option('-o, --output <path>', 'Path output demo .mp4', './output/demo_60fps.mp4')
    .action(async (opts: CommonCliOptions & { output: string }) => {
      await executeDemo({
        output: opts.output,
        lyrics: opts.lyrics,
        mode: validateChoice(opts.mode, VALID_MODES, '--mode'),
        visualStyle: validateChoice(opts.style, VALID_STYLES, '--style'),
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
    .command('options')
    .description('Lihat daftar mode, tema warna, bahasa kode, dan rasio yang tersedia')
    .action(() => {
      console.log(chalk.cyan.bold('\n♫ LYRVOX Options\n'));
      console.log(chalk.bold('Modes (--mode):'), VALID_MODES.join(', '));
      console.log(chalk.bold('Styles (--style):'), VALID_STYLES.join(', '));
      console.log(chalk.bold('Themes (--theme):'), VALID_THEMES.join(', '));
      console.log(chalk.bold('Languages (--lang):'), VALID_LANGS.join(', '));
      console.log(chalk.bold('Ratios (--ratio):'), VALID_RATIOS.join(', '));
      console.log('');
    });

  await program.parseAsync();
}

main();
