import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  findBundledBrowserExecutable,
  prepareVideoProject,
  renderLyricVideo,
} from '../dist/core/pipeline.js';

const execFileAsync = promisify(execFile);
const ROOT = resolve(process.cwd());
const SHOWCASE_DIR = join(ROOT, 'assets', 'showcase');
const TMP_DIR = join(ROOT, '.lyrvox-tmp', 'showcase-gen');

async function generateDemoAssets() {
  await mkdir(TMP_DIR, { recursive: true });
  const audioPath = join(TMP_DIR, 'midnight_syntax.mp3');
  const lrcPath = join(TMP_DIR, 'midnight_syntax.lrc');

  await execFileAsync('ffmpeg', [
    '-y',
    '-f',
    'lavfi',
    '-i',
    "aevalsrc='0.24*sin(2*PI*220*t)+0.18*sin(2*PI*277.18*t)+0.16*sin(2*PI*329.63*t)+0.35*sin(2*PI*65*t)*exp(-6*mod(t,0.5))':s=44100:d=7",
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    audioPath,
  ]);

  const lrc = [
    '[ti:Midnight Syntax]',
    '[ar:LYRVOX Demo]',
    '[00:00.40]I am still waiting for you here',
    '[00:02.20]But you have already gone too far',
    '[00:04.20]Our memories stay cached forever',
  ].join('\n');

  await writeFile(lrcPath, lrc, 'utf-8');
  return { audioPath, lrcPath };
}

async function mp4ToGif(mp4Path, gifPath) {
  const palettePath = `${mp4Path}.palette.png`;
  const vfBase = 'fps=14,scale=270:-1:flags=lanczos';
  await execFileAsync('ffmpeg', [
    '-y',
    '-ss',
    '0.5',
    '-t',
    '4.5',
    '-i',
    mp4Path,
    '-vf',
    `${vfBase},palettegen=max_colors=64:stats_mode=diff`,
    palettePath,
  ]);
  await execFileAsync('ffmpeg', [
    '-y',
    '-ss',
    '0.5',
    '-t',
    '4.5',
    '-i',
    mp4Path,
    '-i',
    palettePath,
    '-lavfi',
    `${vfBase} [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=3`,
    gifPath,
  ]);
}

async function renderClipGif({ audioPath, lrcPath, visualStyle, theme, language, outGifName }) {
  console.log(`Rendering 9:16 3D-cam ${visualStyle} (${theme})...`);
  const prepared = await prepareVideoProject({
    audioPath,
    lyricsPath: lrcPath,
    title: 'Midnight Syntax',
    artist: 'LYRVOX Demo',
    mode: 'hybrid',
    visualStyle,
    cameraMode: 'cinematic-3d',
    theme,
    language,
    ratio: '9:16',
    fps: 30,
    maxDurationSec: 6.5,
    watermark: '@lyrvox',
    disableAi: true,
  });

  const mp4Path = join(TMP_DIR, `${outGifName}.mp4`);
  try {
    await renderLyricVideo({
      prepared,
      outputPath: mp4Path,
      onProgress: (p) => {
        if (p % 25 === 0) process.stdout.write(` ${p}%`);
      },
    });
    process.stdout.write('\n');
    const gifPath = join(SHOWCASE_DIR, `${outGifName}.gif`);
    await mp4ToGif(mp4Path, gifPath);
    console.log(`Saved ${gifPath}`);
  } finally {
    await prepared.cleanup();
  }
}

async function captureViaCdp(chromeBin, targetUrl, outPng) {
  const debugPort = 9333;
  const chrome = spawn(
    chromeBin,
    [
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${debugPort}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    let wsUrl = null;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json`);
        if (res.ok) {
          const targets = await res.json();
          const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) {
            wsUrl = page.webSocketDebuggerUrl;
            break;
          }
        }
      } catch {
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!wsUrl) throw new Error('Chrome CDP target did not open');

    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    let msgId = 1;
    const send = (method, params = {}) =>
      new Promise((resolveMsg, rejectMsg) => {
        const id = msgId++;
        const onMsg = (ev) => {
          const data = JSON.parse(String(ev.data));
          if (data.id === id) {
            ws.removeEventListener('message', onMsg);
            if (data.error) rejectMsg(new Error(data.error.message));
            else resolveMsg(data.result);
          }
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send('Page.navigate', { url: targetUrl });
    // Wait for audio decode, waveform draw, fonts, and live preview
    await new Promise((r) => setTimeout(r, 2200));
    // Seek preview to t=2.85s so active typing + 3D camera + waveform playhead look great
    await send('Runtime.evaluate', {
      expression: `(() => { const a = document.getElementById('audioEl'); if (a) a.currentTime = 2.85; })()`,
    });
    await new Promise((r) => setTimeout(r, 800));

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(outPng, Buffer.from(shot.data, 'base64'));
    ws.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

async function captureWebStudioScreenshot(audioPath, lrcPath) {
  const port = 4399;
  console.log('Launching Web Studio temporarily to capture UI screenshot...');

  const serverProc2 = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { startWebStudioServer } from './dist/ui/server.js'; await startWebStudioServer({ port: ${port}, openBrowser: false, initialAudioPath: ${JSON.stringify(audioPath)}, initialSettings: { lyricsPath: ${JSON.stringify(lrcPath)}, mode: 'hybrid', themeName: 'tokyo-night', language: 'ts', cameraMode: 'cinematic-3d' } });`,
    ],
    { cwd: ROOT, stdio: 'pipe' },
  );

  let ready2 = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/config`);
      if (res.ok) {
        ready2 = true;
        break;
      }
    } catch {
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  const outPng = join(SHOWCASE_DIR, 'web-studio.png');
  try {
    if (!ready2) throw new Error('Preloaded Web Studio failed to start');
    const chromeBin = findBundledBrowserExecutable();
    if (chromeBin && existsSync(chromeBin)) {
      await captureViaCdp(chromeBin, `http://127.0.0.1:${port}/`, outPng);
      console.log(`Saved ${outPng} (via Chromium CDP)`);
    } else {
      await execFileAsync('firefox', [
        '--headless',
        '--window-size=1440,900',
        '--screenshot',
        outPng,
        `http://127.0.0.1:${port}/`,
      ]);
      console.log(`Saved ${outPng} (via Firefox headless)`);
    }
  } finally {
    serverProc2.kill('SIGINT');
  }
}

async function main() {
  const screenshotOnly = process.argv.includes('--screenshot-only');
  await mkdir(SHOWCASE_DIR, { recursive: true });
  const { audioPath, lrcPath } = await generateDemoAssets();

  if (!screenshotOnly) {
    await renderClipGif({
      audioPath,
      lrcPath,
      visualStyle: 'vscode',
      theme: 'tokyo-night',
      language: 'ts',
      outGifName: 'demo-vscode',
    });

    await renderClipGif({
      audioPath,
      lrcPath,
      visualStyle: 'terminal',
      theme: 'dracula',
      language: 'bash',
      outGifName: 'demo-terminal',
    });
  }

  await captureWebStudioScreenshot(audioPath, lrcPath);
  await rm(TMP_DIR, { recursive: true, force: true });
  console.log('Showcase generation complete!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
