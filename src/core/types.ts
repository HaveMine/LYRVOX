export type AnimationMode = 'pure' | 'metaphor' | 'hybrid';

export type AiProvider = 'ollama' | 'openai' | 'none';

export type VisualStyle = 'vscode' | 'terminal';

export type CameraMode = 'cinematic-3d' | 'static';

export type CodeLanguage = 'ts' | 'py' | 'cpp' | 'rust' | 'go' | 'bash';

export type ThemeName =
  | 'tokyo-night'
  | 'dracula'
  | 'one-dark-pro'
  | 'catppuccin-mocha'
  | 'github-dark'
  | 'monokai';

export type AspectRatio = '9:16' | '16:9' | '1:1';

export interface LyricLine {
  startSec: number;
  endSec: number;
  text: string;
}

export interface AlbumArtData {
  data: Uint8Array;
  format: string;
  ext: string;
}

export interface SongMetadata {
  title: string;
  artist: string;
  album?: string;
  durationSec: number;
  albumArt?: AlbumArtData;
}

export interface CodeToken {
  content: string;
  color: string;
  fontStyle?: number;
}

export interface TokenizedLine {
  tokens: CodeToken[];
  raw: string;
  isComment?: boolean;
  kind?: 'comment' | 'code' | 'log' | 'error';
}

export interface CodeCue {
  id: number;
  startSec: number;
  endSec: number;
  originalLyric: string;
  codeText: string;
  lines?: TokenizedLine[];
  emphasis: 'normal' | 'intense' | 'error';
}

export interface ThemePalette {
  name: ThemeName;
  shikiTheme: string;
  label: string;
  bg: string;
  bgAccent: string;
  editorBg: string;
  chromeBg: string;
  sidebarBg: string;
  border: string;
  fg: string;
  muted: string;
  accent: string;
  glow: string;
  error: string;
  success: string;
  warning: string;
  lineNumber: string;
  activeLineBg: string;
}

export interface LyricVideoProps {
  title: string;
  artist: string;
  fileName: string;
  audioFileName: string;
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
  themeName: ThemeName;
  theme?: ThemePalette;
  visualStyle: VisualStyle;
  cameraMode?: CameraMode;
  mode: AnimationMode;
  language: CodeLanguage;
  engineLabel: string;
  albumArtFileName?: string;
  showAlbumArt?: boolean;
  watermark?: string;
  cues: CodeCue[];
}
