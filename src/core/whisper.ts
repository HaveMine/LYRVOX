import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import {
  downloadWhisperModel,
  installWhisperCpp,
  transcribe,
} from '@remotion/install-whisper-cpp';
import type { Language, WhisperModel } from '@remotion/install-whisper-cpp';
import type { LyricLine } from './types.js';

const execFileAsync = promisify(execFile);

export const WHISPER_CPP_VERSION = '1.5.5';

export type WhisperModelChoice = 'base' | 'small' | 'medium';

export interface WhisperTranscribeOptions {
  audioPath: string;
  projectRoot: string;
  model?: WhisperModelChoice;
  language?: string;
  vocalFilter?: boolean;
  maxDurationSec?: number;
  saveLrcDir?: string;
  onStatus?: (message: string) => void;
}

export interface WhisperTranscribeResult {
  lines: LyricLine[];
  savedLrcPath?: string;
  model: WhisperModelChoice;
}

function formatLrcTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.floor((clamped - Math.floor(clamped)) * 100);
  return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

export function serializeToLrc(lines: LyricLine[], title?: string): string {
  const header = title ? [`[ti:${title}]`, `[by:LYRVOX Whisper Local]`, ''] : [];
  const body = lines.map((l) => `${formatLrcTime(l.startSec)}${l.text}`);
  return [...header, ...body].join('\n') + '\n';
}

function isHallucinationOrNoise(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (/^[\[\(\*♪♫.\-_\s]+.*[\]\)\*♪♫.\-_\s]*$/.test(trimmed)) {
    if (/^[\[\(\*]/.test(trimmed) || /^[♪♫.\s]+$/.test(trimmed)) return true;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower === 'music' ||
    lower === 'musik' ||
    lower === 'blank_audio' ||
    lower === 'thank you.' ||
    lower === 'thank you for watching.' ||
    lower === 'terima kasih.' ||
    lower === 'subtitles by' ||
    lower.startsWith('subscribe')
  ) {
    return true;
  }
  return false;
}

async function prepareAudioForWhisper(options: {
  audioPath: string;
  outWavPath: string;
  vocalFilter: boolean;
  maxDurationSec?: number;
}): Promise<void> {
  const args = ['-y', '-i', options.audioPath];

  if (options.maxDurationSec && options.maxDurationSec > 0) {
    args.push('-t', String(options.maxDurationSec));
  }

  if (options.vocalFilter) {
    args.push('-af', 'highpass=f=180,lowpass=f=3800,dynaudnorm=f=150:g=15');
  }

  args.push('-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', options.outWavPath);
  await execFileAsync('ffmpeg', args);
}

export async function transcribeWithLocalWhisper(
  options: WhisperTranscribeOptions,
): Promise<WhisperTranscribeResult> {
  const notify = options.onStatus ?? (() => {});
  const model: WhisperModelChoice = options.model ?? 'small';
  const whisperDir = join(options.projectRoot, '.whisper-cpp');
  const vocalFilter = options.vocalFilter !== false;

  const mainBin = join(whisperDir, 'main');
  const mainExe = join(whisperDir, 'main.exe');
  if (!existsSync(mainBin) && !existsSync(mainExe)) {
    const backupModelsDir = join(options.projectRoot, '.lyricmaker-tmp', 'whisper-models-backup');
    const backedUpModels: string[] = [];

    if (existsSync(whisperDir)) {
      const entries = await readdir(whisperDir);
      const modelFiles = entries.filter((f) => f.startsWith('ggml-') && f.endsWith('.bin'));
      if (modelFiles.length > 0) {
        await mkdir(backupModelsDir, { recursive: true });
        for (const f of modelFiles) {
          await rename(join(whisperDir, f), join(backupModelsDir, f));
          backedUpModels.push(f);
        }
      }
      await rm(whisperDir, { recursive: true, force: true });
    }

    notify('Installing & compiling local whisper.cpp (one-time setup)...');
    await installWhisperCpp({
      to: whisperDir,
      version: WHISPER_CPP_VERSION,
      printOutput: false,
    });

    for (const f of backedUpModels) {
      await rename(join(backupModelsDir, f), join(whisperDir, f));
    }
    if (backedUpModels.length > 0) {
      await rm(backupModelsDir, { recursive: true, force: true });
    }

    if (!existsSync(mainBin) && !existsSync(mainExe)) {
      throw new Error(
        `Failed to compile whisper.cpp binary in ${whisperDir}. Make sure make & g++ are installed.`,
      );
    }
  }

  const modelFile = join(whisperDir, `ggml-${model}.bin`);
  if (!existsSync(modelFile)) {
    notify(`Downloading local Whisper model "${model}" (one-time setup)...`);
    await downloadWhisperModel({
      model: model as WhisperModel,
      folder: whisperDir,
      printOutput: false,
    });
  }

  const tmpDir = join(
    options.projectRoot,
    '.lyricmaker-tmp',
    `whisper-${Date.now()}`,
  );
  await mkdir(tmpDir, { recursive: true });
  const wavPath = join(tmpDir, 'input_16k.wav');

  try {
    notify(
      vocalFilter
        ? 'Filtering heavy bass & isolating vocals (FFmpeg)...'
        : 'Converting audio to 16kHz WAV...',
    );
    await prepareAudioForWhisper({
      audioPath: options.audioPath,
      outWavPath: wavPath,
      vocalFilter,
      maxDurationSec: options.maxDurationSec,
    });

    notify(`Transcribing lyrics locally with Whisper (${model})...`);
    const langParam =
      options.language && options.language !== 'auto'
        ? (options.language as Language)
        : ('auto' as Language);

    const result = await transcribe({
      inputPath: wavPath,
      whisperPath: whisperDir,
      whisperCppVersion: WHISPER_CPP_VERSION,
      model: model as WhisperModel,
      language: langParam,
      splitOnWord: true,
      tokenLevelTimestamps: false,
      printOutput: false,
    });

    const mergedLines: LyricLine[] = [];
    let currentText = '';
    let currentStartSec = 0;
    let currentEndSec = 0;

    const flushPhrase = () => {
      const cleaned = currentText
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\([^)]*music[^)]*\)/gi, '')
        .replace(/[♪♫]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!isHallucinationOrNoise(cleaned)) {
        mergedLines.push({
          startSec: currentStartSec,
          endSec: Math.max(currentStartSec + 1.0, currentEndSec),
          text: cleaned,
        });
      }
      currentText = '';
    };

    for (const seg of result.transcription) {
      const rawSeg = seg.text;
      const trimmedSeg = rawSeg.trim();
      if (!trimmedSeg) continue;
      if (/^\[.*\]$/.test(trimmedSeg) || /^\(.*\)$/.test(trimmedSeg)) continue;

      const segStart = seg.offsets.from / 1000;
      const segEnd = Math.max(segStart + 0.12, seg.offsets.to / 1000);

      if (!currentText) {
        currentText = trimmedSeg;
        currentStartSec = segStart;
        currentEndSec = segEnd;
        continue;
      }

      const gapSec = segStart - currentEndSec;
      const currentDur = segEnd - currentStartSec;
      const startsNewWord = rawSeg.startsWith(' ') || /[^\p{L}\p{N}']/u.test(trimmedSeg[0]);
      const endsWithPunct = /[.!?,;:]$/.test(currentText);

      const shouldBreak =
        (startsNewWord && gapSec > 0.45) ||
        (startsNewWord && endsWithPunct && currentText.length >= 16) ||
        (startsNewWord && currentText.length >= 36) ||
        (startsNewWord && currentDur >= 3.2 && currentText.length >= 18);

      if (shouldBreak) {
        flushPhrase();
        currentText = trimmedSeg;
        currentStartSec = segStart;
        currentEndSec = segEnd;
      } else {
        currentText = startsNewWord ? `${currentText} ${trimmedSeg}` : `${currentText}${trimmedSeg}`;
        currentEndSec = segEnd;
      }
    }
    flushPhrase();

    const rawLines: LyricLine[] = mergedLines.map((line, idx) => {
      const next = mergedLines[idx + 1];
      const maxEnd = next ? Math.max(line.startSec + 0.6, next.startSec - 0.05) : line.endSec;
      return {
        startSec: line.startSec,
        endSec: Math.min(line.endSec, maxEnd),
        text: line.text,
      };
    });

    if (rawLines.length === 0) {
      throw new Error(
        'Whisper could not detect clear vocals/lyrics in this audio (it may be instrumental or heavily bass-dominated).',
      );
    }

    let savedLrcPath: string | undefined;
    if (options.saveLrcDir) {
      await mkdir(options.saveLrcDir, { recursive: true });
      const stem = basename(options.audioPath, extname(options.audioPath));
      savedLrcPath = join(options.saveLrcDir, `${stem}.whisper.lrc`);
      await writeFile(savedLrcPath, serializeToLrc(rawLines, stem), 'utf-8');
    }

    return {
      lines: rawLines,
      savedLrcPath,
      model,
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}
