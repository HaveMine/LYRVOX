# ♫ LYRVOX

Create **60fps code-syntax music lyric videos** (VS Code IDE & Terminal styles) directly from local audio files — completely offline-first with zero API limits.

## Features
- **LYRVOX Web Studio (`lyrvox ui`):** All-in-one browser editor with drag-and-drop audio upload, full cue list editing, 1-click timing sync (`⏱ Start` / `⏱ End`), real-time 60fps live preview with audio visualizer, `.lrc` export, and direct 60fps MP4 rendering.
- **Interactive CLI (`lyrvox`):** Arrow-key wizard with zero flags to memorize.
- **Smart Lyrics Pipeline:**
  - Auto-detects song metadata (with downloader filename cleanup) & fetches synced `.lrc` from **LRCLIB** (free, no API key).
  - **Local Whisper (`whisper.cpp`)** auto-transcription with FFmpeg vocal isolation & phrase merging — ideal for DJ / Remix / Cover tracks.
  - Manual `.lrc` or `.txt` import.
- **3 Animation Modes:** `hybrid`, `pure`, and `metaphor` (uses local **Ollama** if running, with seamless **Smart Rule-Based Fallback**).
- **60fps Remotion + Shiki Renderer:** Authentic VS Code themes (`tokyo-night`, `dracula`, `catppuccin-mocha`, `one-dark-pro`, `github-dark`, `monokai`), 6 code languages (`ts`, `py`, `cpp`, `rust`, `go`, `bash`), beat-reactive glow/equalizer, and `9:16`, `16:9`, `1:1` aspect ratios.

## Setup
```bash
pnpm install
pnpm run build
sudo npm link   # makes `lyrvox` available globally
```

## Usage
```bash
# Launch the interactive Web Studio Editor (recommended!)
lyrvox ui
lyrvox ui song.mp3

# Launch the interactive terminal wizard
lyrvox
lyrvox song.mp3

# Direct CLI render (60fps MP4)
lyrvox render song.mp3 --mode hybrid --theme tokyo-night --ratio 9:16

# Direct DJ / Remix auto-transcribe with local Whisper
lyrvox render dj_remix.mp3 --transcribe --whisper-lang id --mode hybrid

# Render a quick 10s built-in demo
lyrvox demo
```
