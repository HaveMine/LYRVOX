# ♫ LYRVOX

Create **60fps code-syntax music lyric videos** (VS Code IDE & Terminal styles) directly from local audio files — completely offline-first with zero API limits.

## Showcase

### 9:16 Cinematic 3D Camera — VS Code vs Terminal
| VS Code IDE (`tokyo-night` · TypeScript) | Terminal / CLI (`dracula` · Bash) |
| :---: | :---: |
| <img src="assets/showcase/demo-vscode.gif" alt="VS Code 3D Cam Demo" width="240" height="426" /> | <img src="assets/showcase/demo-terminal.gif" alt="Terminal 3D Cam Demo" width="240" height="426" /> |

### LYRVOX Web Studio (`lyrvox ui`)
![LYRVOX Web Studio UI](assets/showcase/web-studio.png)

## Features
- **LYRVOX Web Studio (`lyrvox ui`):** All-in-one browser editor with drag-and-drop audio upload, interactive **Waveform Timeline**, **Tap-to-Sync** mode (`T`), Clip/Trim range (`In`/`Out`), per-cue regeneration (`↻`), auto-save (`localStorage`), `.lyrvox.json` save/load, Undo/Redo (`Ctrl+Z`), real-time 60fps live preview, `.lrc` export, FPS selector (`30fps`/`60fps`), and cancellable MP4 rendering.
- **Interactive CLI (`lyrvox`):** Arrow-key wizard with zero flags to memorize.
- **Smart Lyrics Pipeline:**
  - Auto-detects song metadata & embedded album art (with downloader filename cleanup) and fetches synced `.lrc` from **LRCLIB** (free, no API key).
  - **Whisper Local (`whisper.cpp`)** auto-transcription (`base`, `small`, `medium` models; `auto`, `id`, `en`, `ja`, `ko`, `es`, `fr`, `zh`, `ms`) with FFmpeg vocal isolation & phrase merging.
  - Manual `.lrc` or `.txt` import.
- **3 Animation Modes:** `hybrid` (direct lyric syntax + sparse `// comment` metaphors), `pure`, and `metaphor` — powered by local **Ollama**, any **OpenAI-compatible API**, or the built-in **Smart Rule-Based Fallback**.
- **60fps Remotion + Shiki Renderer:** Bundled local **JetBrains Mono** `.woff2` fonts, authentic VS Code themes (`tokyo-night`, `dracula`, `catppuccin-mocha`, `one-dark-pro`, `github-dark`, `monokai`), 6 code languages (`ts`, `py`, `cpp`, `rust`, `go`, `bash`), cinematic 3D camera, optional blurred album art & thumbnail, custom status bar watermark, beat-reactive glow/equalizer, and `9:16`, `16:9`, `1:1` aspect ratios.

## Prerequisites

### Required
- **Git** (to clone the repository)
  - Windows: `winget install Git.Git` (or download from [git-scm.com](https://git-scm.com))
- **Node.js** `>= 20`
  - Windows: `winget install OpenJS.NodeJS.LTS` (or download from [nodejs.org](https://nodejs.org))
- **pnpm** (`npm install -g pnpm` or `corepack enable`)
- **FFmpeg & FFprobe** installed and available in your `PATH` (used for audio analysis, clipping, demo generation, Whisper preprocessing, and video rendering)
  - Windows (PowerShell): `winget install Gyan.FFmpeg` *(or `choco install ffmpeg` / `scoop install ffmpeg` — reopen terminal afterward)*
  - Ubuntu / Debian: `sudo apt install ffmpeg`
  - Arch Linux: `sudo pacman -S ffmpeg`
  - macOS: `brew install ffmpeg`

### Optional
- **Whisper Local (`whisper.cpp`)** — auto-transcription directly from audio (binary & model downloaded automatically on first use):
  - Windows: Prebuilt `main.exe` is downloaded automatically (no compiler needed).
  - Ubuntu / Debian: `sudo apt install build-essential` (`make` & `g++` required to compile `whisper.cpp`)
  - Arch Linux: `sudo pacman -S base-devel`
  - macOS: `xcode-select --install`
- **[Ollama](https://ollama.com)** — optional local LLM for richer AI code metaphors (e.g., `ollama pull qwen2.5:3b`). If Ollama isn't running, LYRVOX automatically falls back to its built-in Smart Rule-Based Engine.

> **Note:** On the first video render, Remotion automatically downloads its headless Chromium shell (~100MB). After that, rendering works offline.

## Setup

### 1. Clone the repository
```bash
git clone https://github.com/HaveMine/LYRVOX.git
cd LYRVOX
```

### 2. Install dependencies & build
```bash
pnpm install
pnpm run build
```

### 3. (Optional) Link `lyrvox` globally
```bash
# Windows (PowerShell / CMD — no sudo needed)
npm link

# Linux / macOS (if global npm prefix requires root, use sudo)
npm link
# or: sudo npm link
```

> **Windows PowerShell note:** If running `lyrvox` gives a script execution policy error (`running scripts is disabled on this system`), run once in PowerShell:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

If you prefer not to link globally, replace `lyrvox` in the commands below with `node dist/cli/index.js` (or `pnpm dev --`).

## AI Setup (Optional — Ollama or OpenAI-Compatible API)

AI is used in **`hybrid`** (for commented metaphor lines) and **`metaphor`** (all lines) modes. In `pure` mode, lyrics are formatted directly into code syntax without calling an LLM. If no AI provider is running, LYRVOX automatically falls back to its built-in **Rule-Based Engine**.

### Option A: Local Free AI with Ollama
1. **Install Ollama:**
   - Windows (PowerShell): `winget install Ollama.Ollama` (or download installer from [ollama.com](https://ollama.com))
   - Linux (general): `curl -fsSL https://ollama.com/install.sh | sh`
   - Arch Linux (CPU / NVIDIA): `sudo pacman -S ollama` (or `ollama-cuda`)
   - Arch Linux (AMD ROCm): `sudo pacman -S ollama-rocm`
   - macOS: Download from [ollama.com](https://ollama.com) or `brew install ollama`
2. **Start the Ollama server:**
   - **Windows / macOS:** Ollama runs automatically in the system tray / menu bar after installation (or run `ollama serve` in a terminal).
   - **Linux:**
     ```bash
     ollama serve
     # Or enable as a background service:
     sudo systemctl enable --now ollama
     ```
3. **Pull a model** (one-time download):
   ```bash
   # Fast & lightweight (~1.9GB, recommended):
   ollama pull qwen2.5:3b

   # Richer code metaphors (~4.7GB):
   ollama pull qwen2.5-coder:7b
   ```
4. **Use it in LYRVOX:**
   - **Web Studio (`lyrvox ui`):** Click **`AI: Ollama`** in the top bar → click **`↻ Refresh`** to pick a local model (or keep *Auto-detect*) → Save. Then click **Regen All** or the **`↻`** button on any individual cue.
   - **CLI:** LYRVOX automatically detects Ollama at `http://127.0.0.1:11434`. You can also pick a model explicitly with `--ollama-model qwen2.5:3b`.

### Option B: OpenAI-Compatible API (No Local Model Needed)
You can also point LYRVOX to any OpenAI-compatible endpoint (OpenAI, Groq, OpenRouter, LM Studio, vLLM, etc.):
- **Web Studio:** Click **`AI: Ollama`** in the top bar → switch Provider to **OpenAI-Compatible API** → enter Base URL, API Key, and Model name.
- **CLI:**
  ```bash
  lyrvox render song.mp3 --mode metaphor \
    --ai-provider openai \
    --openai-url https://api.openai.com/v1 \
    --openai-key "$OPENAI_API_KEY" \
    --openai-model gpt-4o-mini
  ```

## Usage
```bash
# Check dependencies (FFmpeg, Whisper toolchain, Ollama, Remotion Chromium, fonts)
lyrvox doctor

# Quick 10s test render to verify everything works
lyrvox demo

# Launch the interactive Web Studio Editor (recommended!)
lyrvox ui
lyrvox ui song.mp3

# Launch the interactive terminal wizard
lyrvox
lyrvox song.mp3

# Direct CLI render (60fps MP4)
lyrvox render song.mp3 --mode hybrid --theme tokyo-night --ratio 9:16

# Render a 25-second Shorts/Reels clip from the chorus with album art & custom watermark
lyrvox render song.mp3 --start 0:45 --end 1:10 --album-art --watermark "@yourhandle" --fps 60

# Use a specific Ollama model for code metaphors
lyrvox render song.mp3 --mode metaphor --ollama-model qwen2.5:3b

# Auto-transcribe lyrics directly from audio with Whisper Local
lyrvox render song.mp3 --transcribe --whisper-lang id --whisper-model medium --mode hybrid

# List all supported modes, styles, themes, languages, and aspect ratios
lyrvox options
```

## Development & Tests
```bash
# Typecheck
pnpm run typecheck

# Build & run zero-dependency unit tests (node:test)
pnpm test
```
