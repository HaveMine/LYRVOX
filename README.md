# ♫ LyricMaker

Generator video lirik musik bergaya **kode / syntax 60fps** (ala VS Code & Terminal) dari file audio lokal.

## Fitur Utama
- **Auto-detect lagu & lirik ber-timestamp** lewat metadata audio + **LRCLIB** (gratis, tanpa API key), atau pakai file lirik sendiri (`--lyrics file.lrc` / `.txt`).
- **3 Mode Animasi:**
  - `pure` — Lirik asli dibungkus gaya syntax / terminal (instan, tanpa AI).
  - `metaphor` — Lirik diubah menjadi potongan logika kode (JS/TS, Python, C++, Rust, Go, Bash).
  - `hybrid` — Lirik asli sebagai `// comment` + kode metafora di bawahnya.
- **Offline-First & Zero Limit:** Otomatis pakai **Ollama lokal** jika aktif, dan otomatis **fallback ke Smart Rule-Based Engine** (support lirik Indonesia & Inggris) jika Ollama tidak aktif/belum terinstall.
- **60fps Video Rendering (Remotion + Shiki):**
  - *Syntax highlighting* asli VS Code (`tokyo-night`, `dracula`, `one-dark-pro`, `catppuccin-mocha`, `github-dark`, `monokai`).
  - 2 gaya jendela: `vscode` dan `terminal`.
  - Efek ketikan (*typewriter*), kursor kedip, *auto-scroll*, dan **beat-reactive visualizer**.
  - Support rasio `9:16` (TikTok/Reels/Shorts), `16:9` (YouTube), dan `1:1`.

## Cara Pakai

### 1. Build Project
```bash
pnpm install
pnpm run build
```

*(Opsional: agar perintah `lyricmaker` bisa dipanggil langsung dari mana saja di terminal Linux)*:
```bash
npm link
```

### 2. Tes Cepat dengan Demo Bawaan
```bash
node dist/cli/index.js demo --mode hybrid --theme tokyo-night --ratio 9:16
```

### 3. Render dari Lagu MP3 / WAV
Auto-detect judul & lirik otomatis dari LRCLIB:
```bash
lyricmaker render lagu.mp3 --mode hybrid --theme dracula --lang ts --ratio 9:16
```

Atau pakai file lirik manual (`.lrc` / `.txt`) & gaya terminal:
```bash
lyricmaker render lagu.mp3 --lyrics lirik.lrc --mode pure --style terminal --theme catppuccin-mocha
```

### 4. Live Preview di Browser (Remotion Studio)
```bash
lyricmaker preview lagu.mp3 --mode hybrid --theme tokyo-night
```

### 5. Pakai Ollama Lokal (Opsional)
```bash
sudo systemctl start ollama
ollama pull qwen2.5:3b
lyricmaker render lagu.mp3 --mode hybrid --ollama-model qwen2.5:3b
```
Jika Ollama tidak jalan, `lyricmaker` tetap bekerja normal menggunakan **Smart Rule-Based Fallback**.

## Opsi Lengkap
Jalankan:
```bash
lyricmaker options
lyricmaker render --help
```
