import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import chalk from 'chalk';
import type { LyricSourceStrategy } from '../core/lyrics.js';
import type {
  AnimationMode,
  AspectRatio,
  CodeLanguage,
  ThemeName,
  VisualStyle,
} from '../core/types.js';
import type { WhisperModelChoice } from '../core/whisper.js';

export interface InteractiveSelection {
  audioPath: string | null; // null = run demo
  lyricsPath?: string;
  lyricSource: LyricSourceStrategy;
  whisperModel: WhisperModelChoice;
  whisperLanguage: string;
  mode: AnimationMode;
  visualStyle: VisualStyle;
  theme: ThemeName;
  language: CodeLanguage;
  ratio: AspectRatio;
  action: 'render' | 'preview';
}

interface Choice<T> {
  label: string;
  hint?: string;
  value: T;
}

async function selectMenu<T>(title: string, choices: Choice<T>[]): Promise<T> {
  // Fallback to simple numbered prompt if TTY raw mode isn't available
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    const rl = createInterface({ input, output });
    console.log(chalk.cyan.bold(`\n? ${title}`));
    choices.forEach((c, i) => {
      console.log(`  ${i + 1}) ${c.label}${c.hint ? chalk.dim(` — ${c.hint}`) : ''}`);
    });
    const ans = await rl.question(chalk.dim('Pilih nomor [1]: '));
    rl.close();
    const idx = Math.max(0, Math.min(choices.length - 1, (Number.parseInt(ans, 10) || 1) - 1));
    return choices[idx].value;
  }

  let selected = 0;

  const render = (first: boolean) => {
    if (!first) {
      // Move cursor up to redraw menu cleanly
      output.write(`\x1b[${choices.length + 1}A`);
    }
    output.write(`\x1b[2K${chalk.cyan.bold(`? ${title}`)} ${chalk.dim('(↑↓ pilih, Enter konfirmasi)')}\n`);
    for (let i = 0; i < choices.length; i++) {
      const c = choices[i];
      const active = i === selected;
      const pointer = active ? chalk.cyan.bold('❯') : ' ';
      const text = active ? chalk.white.bold(c.label) : chalk.dim(c.label);
      const hint = c.hint ? chalk.dim(` — ${c.hint}`) : '';
      output.write(`\x1b[2K  ${pointer} ${text}${hint}\n`);
    }
  };

  render(true);

  return new Promise<T>((resolvePromise) => {
    input.setRawMode(true);
    input.resume();

    const onData = (buf: Buffer) => {
      const key = buf.toString('utf8');
      if (key === '\u0003') {
        // Ctrl+C
        input.setRawMode(false);
        input.off('data', onData);
        output.write('\n');
        process.exit(0);
      } else if (key === '\u001b[A' || key === 'k') {
        // Up
        selected = (selected - 1 + choices.length) % choices.length;
        render(false);
      } else if (key === '\u001b[B' || key === 'j') {
        // Down
        selected = (selected + 1) % choices.length;
        render(false);
      } else if (key === '\r' || key === '\n') {
        input.setRawMode(false);
        input.pause();
        input.off('data', onData);
        // Collapse menu into a single summary line
        output.write(`\x1b[${choices.length + 1}A`);
        for (let i = 0; i < choices.length + 1; i++) {
          output.write('\x1b[2K\n');
        }
        output.write(`\x1b[${choices.length + 1}A`);
        output.write(
          `${chalk.green('✔')} ${chalk.bold(title)}: ${chalk.cyan(choices[selected].label)}\n`,
        );
        resolvePromise(choices[selected].value);
      }
    };

    input.on('data', onData);
  });
}

function cleanPathInput(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed.replace(/\\ /g, ' ');
}

export async function runInteractiveWizard(
  initialAudio?: string,
): Promise<InteractiveSelection> {
  console.log(chalk.cyan.bold('\n♫ LYRVOX — 60FPS Code-Syntax Lyric Video Maker\n'));

  let audioPath: string | null = initialAudio ? cleanPathInput(initialAudio) : null;
  let lyricsPath: string | undefined;
  let lyricSource: LyricSourceStrategy = 'auto';
  let whisperModel: WhisperModelChoice = 'small';
  let whisperLanguage = 'auto';

  const rl = createInterface({ input, output });
  try {
    if (!audioPath) {
      const rawAudio = await rl.question(
        `${chalk.cyan.bold('?')} File lagu (.mp3/.wav) ${chalk.dim('[drag file ke sini, atau Enter untuk Demo]')}: `,
      );
      const cleaned = cleanPathInput(rawAudio);
      audioPath = cleaned.length > 0 ? cleaned : null;
    } else {
      console.log(`${chalk.green('✔')} ${chalk.bold('File lagu')}: ${chalk.cyan(audioPath)}`);
    }
  } finally {
    rl.close();
  }

  console.log('');

  if (audioPath) {
    const pickedSource = await selectMenu<'auto' | 'whisper' | 'manual'>('Sumber Lirik', [
      { label: 'Auto (LRCLIB → fallback Whisper Lokal)', hint: 'terbaik untuk lagu original', value: 'auto' },
      { label: 'Whisper Lokal (Auto-Transcribe Audio)', hint: 'khusus lagu DJ / Remix / Cover', value: 'whisper' },
      { label: 'File Lirik Manual (.lrc / .txt)', hint: 'pakai file lirik sendiri', value: 'manual' },
    ]);

    if (pickedSource === 'manual') {
      const rl2 = createInterface({ input, output });
      try {
        const rawLyrics = await rl2.question(
          `${chalk.cyan.bold('?')} Path file lirik (.lrc/.txt): `,
        );
        const cleanedLyrics = cleanPathInput(rawLyrics);
        if (cleanedLyrics.length > 0) {
          lyricsPath = cleanedLyrics;
        }
      } finally {
        rl2.close();
      }
    } else if (pickedSource === 'whisper') {
      lyricSource = 'whisper';
      whisperLanguage = await selectMenu<string>('Bahasa Vokal (Whisper)', [
        { label: 'Auto-detect', hint: 'campur / otomatis', value: 'auto' },
        { label: 'Bahasa Indonesia (id)', value: 'id' },
        { label: 'English (en)', value: 'en' },
      ]);
      whisperModel = await selectMenu<WhisperModelChoice>('Model Whisper Lokal', [
        { label: 'small (~460MB)', hint: 'rekomendasi — lebih akurat buat DJ & Indonesia', value: 'small' },
        { label: 'base (~150MB)', hint: 'lebih cepat & ringan', value: 'base' },
      ]);
    } else {
      lyricSource = 'auto';
    }
  }

  const mode = await selectMenu<AnimationMode>('Mode Animasi', [
    { label: 'Hybrid', hint: 'Lirik asli (// comment) + kode di bawahnya', value: 'hybrid' },
    { label: 'Pure Syntax', hint: 'Lirik asli dibungkus gaya kode/terminal (instan)', value: 'pure' },
    { label: 'Code Metaphor', hint: 'Full logika kode (Ollama / Rule-Based)', value: 'metaphor' },
  ]);

  const visualStyle = await selectMenu<VisualStyle>('Tampilan Window', [
    { label: 'VS Code IDE', hint: 'Tab file, line numbers, status bar', value: 'vscode' },
    { label: 'Terminal / CLI', hint: 'Prompt hacker + efek CRT tipis', value: 'terminal' },
  ]);

  const theme = await selectMenu<ThemeName>('Tema Warna', [
    { label: 'Tokyo Night', value: 'tokyo-night' },
    { label: 'Dracula', value: 'dracula' },
    { label: 'Catppuccin Mocha', value: 'catppuccin-mocha' },
    { label: 'One Dark Pro', value: 'one-dark-pro' },
    { label: 'GitHub Dark', value: 'github-dark' },
    { label: 'Monokai', value: 'monokai' },
  ]);

  const language = await selectMenu<CodeLanguage>('Bahasa Syntax', [
    { label: 'TypeScript (.ts)', value: 'ts' },
    { label: 'Python (.py)', value: 'py' },
    { label: 'C++ (.cpp)', value: 'cpp' },
    { label: 'Rust (.rs)', value: 'rust' },
    { label: 'Go (.go)', value: 'go' },
    { label: 'Bash (.sh)', value: 'bash' },
  ]);

  const ratio = await selectMenu<AspectRatio>('Rasio Video', [
    { label: '9:16 (TikTok / Reels / Shorts)', value: '9:16' },
    { label: '16:9 (YouTube / Landscape)', value: '16:9' },
    { label: '1:1 (Square)', value: '1:1' },
  ]);

  const action = audioPath
    ? await selectMenu<'render' | 'preview'>('Mau ngapain?', [
        { label: 'Langsung Render MP4 (60fps)', value: 'render' },
        { label: 'Live Preview di Browser dulu', value: 'preview' },
      ])
    : 'render';

  return {
    audioPath,
    lyricsPath,
    lyricSource,
    whisperModel,
    whisperLanguage,
    mode,
    visualStyle,
    theme,
    language,
    ratio,
    action,
  };
}
