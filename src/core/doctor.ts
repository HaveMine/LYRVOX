import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { listOllamaModels } from './codeify.js';
import { findBundledBrowserExecutable, PROJECT_ROOT } from './pipeline.js';

const execFileAsync = promisify(execFile);

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface DoctorCheckItem {
  name: string;
  required: boolean;
  status: CheckStatus;
  detail: string;
  hint?: string;
}

async function probeCommandVersion(
  cmd: string,
  args: string[],
): Promise<{ ok: true; firstLine: string } | { ok: false }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 4000 });
    const text = (stdout || stderr || '').trim();
    const firstLine = text.split(/\r?\n/)[0]?.trim() || 'installed';
    return { ok: true, firstLine };
  } catch {
    return { ok: false };
  }
}

export async function runDoctorChecks(ollamaUrl = 'http://127.0.0.1:11434'): Promise<DoctorCheckItem[]> {
  const checks: DoctorCheckItem[] = [];
  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';

  // 1. Node.js >= 20
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  checks.push({
    name: 'Node.js',
    required: true,
    status: nodeMajor >= 20 ? 'ok' : 'fail',
    detail: `v${process.versions.node}`,
    hint: nodeMajor >= 20 ? undefined : 'Install Node.js >= 20 (https://nodejs.org)',
  });

  // 2. FFmpeg
  const ffmpeg = await probeCommandVersion('ffmpeg', ['-version']);
  checks.push({
    name: 'FFmpeg',
    required: true,
    status: ffmpeg.ok ? 'ok' : 'fail',
    detail: ffmpeg.ok ? ffmpeg.firstLine : 'Not found in PATH',
    hint: ffmpeg.ok
      ? undefined
      : isWin
        ? 'Install via: winget install Gyan.FFmpeg (then reopen terminal)'
        : isMac
          ? 'Install via: brew install ffmpeg'
          : 'Install via: sudo apt install ffmpeg (or sudo pacman -S ffmpeg)',
  });

  // 3. FFprobe
  const ffprobe = await probeCommandVersion('ffprobe', ['-version']);
  checks.push({
    name: 'FFprobe',
    required: true,
    status: ffprobe.ok ? 'ok' : 'fail',
    detail: ffprobe.ok ? ffprobe.firstLine : 'Not found in PATH',
    hint: ffprobe.ok ? undefined : 'Bundled with FFmpeg — make sure FFmpeg bin folder is in PATH',
  });

  // 4. Bundled local JetBrains Mono fonts
  const fontsDir = join(PROJECT_ROOT, 'assets', 'fonts');
  const expectedFonts = [
    'JetBrainsMono-Regular.woff2',
    'JetBrainsMono-Bold.woff2',
    'JetBrainsMono-Italic.woff2',
  ];
  const presentFonts = expectedFonts.filter((f) => existsSync(join(fontsDir, f)));
  checks.push({
    name: 'Bundled Monospace Fonts',
    required: false,
    status: presentFonts.length === expectedFonts.length ? 'ok' : 'warn',
    detail:
      presentFonts.length === expectedFonts.length
        ? `${presentFonts.length}/${expectedFonts.length} JetBrains Mono .woff2 files ready`
        : `${presentFonts.length}/${expectedFonts.length} .woff2 files found in assets/fonts/`,
    hint:
      presentFonts.length === expectedFonts.length
        ? undefined
        : 'Missing bundled fonts will fall back to system monospace fonts.',
  });

  // 5. Remotion Chromium Shell
  const remotionChrome = findBundledBrowserExecutable();
  checks.push({
    name: 'Remotion Chromium Shell',
    required: false,
    status: remotionChrome ? 'ok' : 'warn',
    detail: remotionChrome ? remotionChrome : 'Not downloaded yet (auto-downloads ~100MB on first render)',
    hint: remotionChrome
      ? undefined
      : 'Run "lyrvox demo" once with internet access to download & cache it.',
  });

  // 6. C++ Build Tools (make & g++) for Whisper Local
  if (isWin) {
    checks.push({
      name: 'Whisper Local Toolchain',
      required: false,
      status: 'ok',
      detail: 'Windows uses prebuilt whisper.cpp main.exe (auto-downloaded on first use)',
    });
  } else {
    const [makeRes, gppRes] = await Promise.all([
      probeCommandVersion('make', ['--version']),
      probeCommandVersion('g++', ['--version']),
    ]);
    const bothOk = makeRes.ok && gppRes.ok;
    checks.push({
      name: 'C++ Build Tools (make & g++)',
      required: false,
      status: bothOk ? 'ok' : 'warn',
      detail: bothOk
        ? `${makeRes.firstLine} | ${gppRes.firstLine}`
        : `Missing: ${[!makeRes.ok && 'make', !gppRes.ok && 'g++'].filter(Boolean).join(', ')} (only needed for Whisper Local)`,
      hint: bothOk
        ? undefined
        : isMac
          ? 'Install via: xcode-select --install'
          : 'Install via: sudo apt install build-essential (or sudo pacman -S base-devel)',
    });
  }

  // 7. Whisper Local cached models (informational)
  const whisperDir = join(PROJECT_ROOT, '.whisper-cpp');
  if (existsSync(whisperDir)) {
    const models = readdirSync(whisperDir).filter((f) => f.startsWith('ggml-') && f.endsWith('.bin'));
    const hasBin = existsSync(join(whisperDir, 'main')) || existsSync(join(whisperDir, 'main.exe'));
    checks.push({
      name: 'Whisper Local Cache',
      required: false,
      status: hasBin && models.length > 0 ? 'ok' : 'warn',
      detail: hasBin
        ? `Binary ready | Models: ${models.length > 0 ? models.join(', ') : 'none downloaded yet'}`
        : 'Directory exists but binary not built yet',
    });
  }

  // 8. Ollama CLI & Server
  const [ollamaCli, ollamaServer] = await Promise.all([
    probeCommandVersion('ollama', ['--version']),
    listOllamaModels(ollamaUrl),
  ]);
  if (ollamaServer.ok) {
    checks.push({
      name: 'Ollama (Local AI)',
      required: false,
      status: 'ok',
      detail: `Running at ${ollamaUrl} | Models: ${ollamaServer.models.join(', ')}`,
    });
  } else if (ollamaCli.ok) {
    checks.push({
      name: 'Ollama (Local AI)',
      required: false,
      status: 'warn',
      detail: `${ollamaCli.firstLine} installed, but ${ollamaServer.reason ?? 'server not running'}`,
      hint: 'Start server with "ollama serve" and pull a model: "ollama pull qwen2.5:3b"',
    });
  } else {
    checks.push({
      name: 'Ollama (Local AI)',
      required: false,
      status: 'warn',
      detail: 'Not installed (optional — Rule-Based fallback works offline)',
      hint: isWin
        ? 'Install via: winget install Ollama.Ollama && ollama pull qwen2.5:3b'
        : 'Install from https://ollama.com then run: ollama pull qwen2.5:3b',
    });
  }

  return checks;
}
