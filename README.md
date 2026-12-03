# ♫ LYRVOX

Create **60fps code-syntax music lyric videos** (VS Code IDE & Terminal styles) directly from local audio files — completely offline-first with zero API limits.

## Features
- **LYRVOX Web Studio (`lyrvox ui`):** All-in-one browser editor with drag-and-drop audio upload, full cue list editing, 1-click timing sync (`⏱ Start` / `⏱ End`), real-time 60fps live preview with audio visualizer, `.lrc` export, and direct 60fps MP4 rendering.
- **Interactive CLI (`lyrvox`):** Arrow-key wizard with zero flags to memorize.
- **Smart Lyrics Pipeline:**
  - Auto-detects song metadata (with downloader filename cleanup) & fetches synced `.lrc` from **LRCLIB** (free, no API key).
  - **Whisper Local (`whisper.cpp`)** auto-transcription with FFmpeg vocal isolation & phrase merging — transcribes lyrics directly from any audio file.
  - Manual `.lrc` or `.txt` import.
- **3 Animation Modes:** `hybrid`, `pure`, and `metaphor` (uses local **Ollama** if running, with seamless **Smart Rule-Based Fallback**).
- **60fps Remotion + Shiki Renderer:** Authentic VS Code themes (`tokyo-night`, `dracula`, `catppuccin-mocha`, `one-dark-pro`, `github-dark`, `monokai`), 6 code languages (`ts`, `py`, `cpp`, `rust`, `go`, `bash`), beat-reactive glow/equalizer, and `9:16`, `16:9`, `1:1` aspect ratios.

## Prerequisites

### Required
- **Git** (to clone the repository)
- **Node.js** `>= 20`
- **pnpm** (`npm install -g pnpm` or `corepack enable`)
- **FFmpeg & FFprobe** installed and available in your `PATH` (used for audio analysis, demo generation, Whisper preprocessing, and video rendering)
  - Ubuntu / Debian: `sudo apt install ffmpeg`
  - Arch Linux: `sudo pacman -S ffmpeg`
  - macOS: `brew install ffmpeg`

### Optional
- **C++ build tools (`make` & `g++`)** — only needed if you want **Whisper Local (`whisper.cpp`)** auto-transcription directly from audio (compiled & model downloaded automatically on first use):
  - Ubuntu / Debian: `sudo apt install build-essential`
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
# Linux (if global npm prefix requires root, use sudo)
npm link
# or: sudo npm link
```

If you prefer not to link globally, replace `lyrvox` in the commands below with `node dist/cli/index.js` (or `pnpm dev --`).

## Usage
```bash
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

# Auto-transcribe lyrics directly from audio with Whisper Local
lyrvox render song.mp3 --transcribe --whisper-lang id --mode hybrid

# List all supported modes, styles, themes, languages, and aspect ratios
lyrvox options
```
