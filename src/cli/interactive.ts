import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import chalk from 'chalk';
import type { LyricSourceStrategy } from '../core/lyrics.js';
import type {
  AnimationMode,
  AspectRatio,
  CameraMode,
  CodeLanguage,
  ThemeName,
  VisualStyle,
} from '../core/types.js';
import type { WhisperModelChoice } from '../core/whisper.js';

export interface InteractiveSelection {
  audioPath: string | null;
  lyricsPath?: string;
  lyricSource: LyricSourceStrategy;
  whisperModel: WhisperModelChoice;
  whisperLanguage: string;
  mode: AnimationMode;
  visualStyle: VisualStyle;
  cameraMode: CameraMode;
  theme: ThemeName;
  language: CodeLanguage;
  ratio: AspectRatio;
  action: 'render' | 'preview' | 'ui';
}

interface Choice<T> {
  label: string;
  hint?: string;
  value: T;
}

async function selectMenu<T>(title: string, choices: Choice<T>[]): Promise<T> {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    const rl = createInterface({ input, output });
    console.log(chalk.cyan.bold(`\n? ${title}`));
    choices.forEach((c, i) => {
      console.log(`  ${i + 1}) ${c.label}${c.hint ? chalk.dim(` — ${c.hint}`) : ''}`);
    });
    const ans = await rl.question(chalk.dim('Select number [1]: '));
    rl.close();
    const idx = Math.max(0, Math.min(choices.length - 1, (Number.parseInt(ans, 10) || 1) - 1));
    return choices[idx].value;
  }

  let selected = 0;
  let renderedRows = 0;

  const stripAnsi = (str: string) => str.replace(/\x1b\[[0-9;]*m/g, '');
  const fitText = (str: string, maxChars: number) => {
    if (maxChars <= 1) return '';
    if (str.length <= maxChars) return str;
    return `${str.slice(0, Math.max(1, maxChars - 1))}…`;
  };

  const render = (first: boolean) => {
    const cols = Math.max(30, (output.columns || 80) - 1);
    if (!first && renderedRows > 0) {
      output.write(`\x1b[${renderedRows}A\r\x1b[J`);
    }

    const lines: string[] = [];
    const headerSuffix = cols >= 54 ? ` ${chalk.dim('(↑↓ to select, Enter to confirm)')}` : '';
    lines.push(`${chalk.cyan.bold(`? ${fitText(title, cols - 4)}`)}${headerSuffix}`);

    for (let i = 0; i < choices.length; i++) {
      const c = choices[i];
      const active = i === selected;
      const pointer = active ? chalk.cyan.bold('❯') : ' ';
      const prefixLen = 4;
      const maxContent = Math.max(10, cols - prefixLen);
      const labelText = fitText(c.label, maxContent);
      const remaining = maxContent - labelText.length;
      const hintText =
        c.hint && remaining > 5 ? ` — ${fitText(c.hint, remaining - 3)}` : '';
      const styledLabel = active ? chalk.white.bold(labelText) : chalk.dim(labelText);
      const styledHint = hintText ? chalk.dim(hintText) : '';
      lines.push(`  ${pointer} ${styledLabel}${styledHint}`);
    }

    let totalRows = 0;
    const termWidth = Math.max(30, output.columns || 80);
    for (const line of lines) {
      const visibleLen = stripAnsi(line).length;
      totalRows += Math.max(1, Math.ceil(visibleLen / termWidth));
      output.write(`\x1b[2K${line}\n`);
    }
    renderedRows = totalRows;
  };

  output.write('\x1b[?25l');
  render(true);

  return new Promise<T>((resolvePromise) => {
    input.setRawMode(true);
    input.resume();

    const cleanupCursor = () => {
      output.write('\x1b[?25h');
    };

    const onData = (buf: Buffer) => {
      const key = buf.toString('utf8');
      if (key === '\u0003') {
        input.setRawMode(false);
        input.off('data', onData);
        cleanupCursor();
        output.write('\n');
        process.exit(0);
      } else if (key === '\u001b[A' || key === 'k') {
        selected = (selected - 1 + choices.length) % choices.length;
        render(false);
      } else if (key === '\u001b[B' || key === 'j') {
        selected = (selected + 1) % choices.length;
        render(false);
      } else if (key === '\r' || key === '\n') {
        input.setRawMode(false);
        input.pause();
        input.off('data', onData);
        if (renderedRows > 0) {
          output.write(`\x1b[${renderedRows}A\r\x1b[J`);
        }
        cleanupCursor();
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
        `${chalk.cyan.bold('?')} Audio file (.mp3/.wav) ${chalk.dim('[drag file here, or press Enter for Demo]')}: `,
      );
      const cleaned = cleanPathInput(rawAudio);
      audioPath = cleaned.length > 0 ? cleaned : null;
    } else {
      console.log(`${chalk.green('✔')} ${chalk.bold('Audio file')}: ${chalk.cyan(audioPath)}`);
    }
  } finally {
    rl.close();
  }

  console.log('');

  if (audioPath) {
    const pickedSource = await selectMenu<'auto' | 'whisper' | 'manual'>('Lyrics Source', [
      { label: 'Auto (LRCLIB → local Whisper fallback)', hint: 'best for original tracks', value: 'auto' },
      { label: 'Whisper Local (Auto-Transcribe Audio)', hint: 'transcribe vocals directly from audio', value: 'whisper' },
      { label: 'Manual Lyrics File (.lrc / .txt)', hint: 'use your own lyrics file', value: 'manual' },
    ]);

    if (pickedSource === 'manual') {
      const rl2 = createInterface({ input, output });
      try {
        const rawLyrics = await rl2.question(
          `${chalk.cyan.bold('?')} Lyrics file path (.lrc/.txt): `,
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
      whisperLanguage = await selectMenu<string>('Vocal Language (Whisper)', [
        { label: 'Auto-detect', hint: 'mixed / automatic', value: 'auto' },
        { label: 'Indonesian (id)', value: 'id' },
        { label: 'English (en)', value: 'en' },
        { label: 'Japanese (ja)', value: 'ja' },
        { label: 'Korean (ko)', value: 'ko' },
        { label: 'Spanish (es)', value: 'es' },
        { label: 'French (fr)', value: 'fr' },
        { label: 'Chinese (zh)', value: 'zh' },
        { label: 'Malay (ms)', value: 'ms' },
      ]);
      whisperModel = await selectMenu<WhisperModelChoice>('Local Whisper Model', [
        { label: 'small (~460MB)', hint: 'recommended — balanced speed & accuracy', value: 'small' },
        { label: 'medium (~1.5GB)', hint: 'highest accuracy for complex vocals & Japanese/Korean', value: 'medium' },
        { label: 'base (~150MB)', hint: 'fastest & lightest', value: 'base' },
      ]);
    } else {
      lyricSource = 'auto';
    }
  }

  const mode = await selectMenu<AnimationMode>('Animation Mode', [
    { label: 'Hybrid', hint: 'mostly direct lyric syntax + occasional // comment metaphors', value: 'hybrid' },
    { label: 'Pure Syntax', hint: 'original lyrics styled as real code/terminal (instant)', value: 'pure' },
    { label: 'Code Metaphor', hint: 'full code logic (Ollama / Rule-Based fallback)', value: 'metaphor' },
  ]);

  const visualStyle = await selectMenu<VisualStyle>('Window Style', [
    { label: 'VS Code IDE', hint: 'editor tabs, line numbers, status bar', value: 'vscode' },
    { label: 'Terminal / CLI', hint: 'hacker prompt + subtle CRT scanlines', value: 'terminal' },
  ]);

  const cameraMode = await selectMenu<CameraMode>('Camera Movement', [
    { label: '3D Follow (Cinematic)', hint: 'tilted 3D perspective tracking cursor + zoom-out reveal', value: 'cinematic-3d' },
    { label: 'Static (Classic)', hint: 'flat full-window view', value: 'static' },
  ]);

  const theme = await selectMenu<ThemeName>('Color Theme', [
    { label: 'Tokyo Night', value: 'tokyo-night' },
    { label: 'Dracula', value: 'dracula' },
    { label: 'Catppuccin Mocha', value: 'catppuccin-mocha' },
    { label: 'One Dark Pro', value: 'one-dark-pro' },
    { label: 'GitHub Dark', value: 'github-dark' },
    { label: 'Monokai', value: 'monokai' },
  ]);

  const language = await selectMenu<CodeLanguage>('Code Language', [
    { label: 'TypeScript (.ts)', value: 'ts' },
    { label: 'Python (.py)', value: 'py' },
    { label: 'C++ (.cpp)', value: 'cpp' },
    { label: 'Rust (.rs)', value: 'rust' },
    { label: 'Go (.go)', value: 'go' },
    { label: 'Bash (.sh)', value: 'bash' },
  ]);

  const ratio = await selectMenu<AspectRatio>('Aspect Ratio', [
    { label: '9:16 (TikTok / Reels / Shorts)', value: '9:16' },
    { label: '16:9 (YouTube / Landscape)', value: '16:9' },
    { label: '1:1 (Square)', value: '1:1' },
  ]);

  const action = audioPath
    ? await selectMenu<'render' | 'preview' | 'ui'>('Action', [
        { label: 'Render MP4 directly (60fps)', value: 'render' },
        { label: 'Open LYRVOX Web Studio (edit lyrics & sync)', value: 'ui' },
        { label: 'Open Remotion Studio Preview', value: 'preview' },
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
    cameraMode,
    theme,
    language,
    ratio,
    action,
  };
}
