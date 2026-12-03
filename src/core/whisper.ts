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
  language?: string; // 'auto' | 'id' | 'en' | etc.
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
    // Pure bracketed annotations like [Music], (Musik), [BLANK_AUDIO], ♪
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
    // Vocal-focused bandpass + gentle compression to cut heavy DJ sub-bass & hi-hat noise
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

  // 1. Ensure whisper.cpp is compiled locally (runs once).
  // Note: installWhisperCpp skips installation if `to` directory already exists,
  // so we must NOT pre-create whisperDir before calling it.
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

    notify('Menginstall & compile whisper.cpp lokal (sekali saja, ~20 detik)...');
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
        `Gagal meng-compile binary whisper.cpp di ${whisperDir}. Pastikan make & g++ tersedia.`,
      );
    }
  }

  // 2. Ensure Whisper model is downloaded locally (runs once per model)
  const modelFile = join(whisperDir, `ggml-${model}.bin`);
  if (!existsSync(modelFile)) {
    notify(`Mengunduh model Whisper "${model}" lokal (sekali saja)...`);
    await downloadWhisperModel({
      model: model as WhisperModel,
      folder: whisperDir,
      printOutput: false,
    });
  }

  // 3. Preprocess audio (16kHz mono WAV + optional DJ vocal filter)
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
        ? 'Menyaring bass DJ & memfokuskan vokal (FFmpeg)...'
        : 'Mengonversi audio ke WAV 16kHz...',
    );
    await prepareAudioForWhisper({
      audioPath: options.audioPath,
      outWavPath: wavPath,
      vocalFilter,
      maxDurationSec: options.maxDurationSec,
    });

    notify(`Mentranskrip lirik lokal dengan Whisper (${model})...`);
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

    // Merge Whisper tokens/words into natural lyric phrases so words never get
    // chopped into syllables ("ber", "bed", "a") or single-word lines.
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

      // Flush into a new lyric line on natural pauses, punctuation, or comfortable line length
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
        // Rejoin sub-word syllables without space, or join new words with a space
        currentText = startsNewWord ? `${currentText} ${trimmedSeg}` : `${currentText}${trimmedSeg}`;
        currentEndSec = segEnd;
      }
    }
    flushPhrase();

    // Ensure no overlapping timestamps between consecutive cues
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
        'Whisper tidak mendeteksi vokal/lirik yang jelas di audio ini (mungkin full instrumental atau bass terlalu dominan).',
      );
    }

    // Save generated .lrc so user can easily inspect or fix any typos later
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
