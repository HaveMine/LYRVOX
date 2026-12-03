import type { AspectRatio, CodeLanguage, ThemeName, ThemePalette } from './types.js';

export const THEME_PALETTES: Record<ThemeName, ThemePalette> = {
  'tokyo-night': {
    name: 'tokyo-night',
    shikiTheme: 'tokyo-night',
    label: 'Tokyo Night',
    bg: '#0f1018',
    bgAccent: '#1a1b26',
    editorBg: '#1a1b26',
    chromeBg: '#16161e',
    sidebarBg: '#13141c',
    border: '#292e42',
    fg: '#c0caf5',
    muted: '#565f89',
    accent: '#7aa2f7',
    glow: 'rgba(122, 162, 247, 0.35)',
    error: '#f7768e',
    success: '#9ece6a',
    warning: '#e0af68',
    lineNumber: '#3b4261',
    activeLineBg: 'rgba(122, 162, 247, 0.08)',
  },
  dracula: {
    name: 'dracula',
    shikiTheme: 'dracula',
    label: 'Dracula',
    bg: '#191a21',
    bgAccent: '#282a36',
    editorBg: '#282a36',
    chromeBg: '#21222c',
    sidebarBg: '#1e1f29',
    border: '#44475a',
    fg: '#f8f8f2',
    muted: '#6272a4',
    accent: '#bd93f9',
    glow: 'rgba(189, 147, 249, 0.35)',
    error: '#ff5555',
    success: '#50fa7b',
    warning: '#f1fa8c',
    lineNumber: '#6272a4',
    activeLineBg: 'rgba(189, 147, 249, 0.1)',
  },
  'one-dark-pro': {
    name: 'one-dark-pro',
    shikiTheme: 'one-dark-pro',
    label: 'One Dark Pro',
    bg: '#181a1f',
    bgAccent: '#282c34',
    editorBg: '#282c34',
    chromeBg: '#21252b',
    sidebarBg: '#1d2026',
    border: '#353b45',
    fg: '#abb2bf',
    muted: '#5c6370',
    accent: '#61afef',
    glow: 'rgba(97, 175, 239, 0.32)',
    error: '#e06c75',
    success: '#98c379',
    warning: '#e5c07b',
    lineNumber: '#4b5263',
    activeLineBg: 'rgba(97, 175, 239, 0.08)',
  },
  'catppuccin-mocha': {
    name: 'catppuccin-mocha',
    shikiTheme: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    bg: '#11111b',
    bgAccent: '#1e1e2e',
    editorBg: '#1e1e2e',
    chromeBg: '#181825',
    sidebarBg: '#151521',
    border: '#313244',
    fg: '#cdd6f4',
    muted: '#6c7086',
    accent: '#cba6f7',
    glow: 'rgba(203, 166, 247, 0.34)',
    error: '#f38ba8',
    success: '#a6e3a1',
    warning: '#f9e2af',
    lineNumber: '#585b70',
    activeLineBg: 'rgba(203, 166, 247, 0.09)',
  },
  'github-dark': {
    name: 'github-dark',
    shikiTheme: 'github-dark',
    label: 'GitHub Dark',
    bg: '#090c10',
    bgAccent: '#0d1117',
    editorBg: '#0d1117',
    chromeBg: '#161b22',
    sidebarBg: '#0a0e14',
    border: '#30363d',
    fg: '#c9d1d9',
    muted: '#8b949e',
    accent: '#58a6ff',
    glow: 'rgba(88, 166, 255, 0.32)',
    error: '#f85149',
    success: '#3fb950',
    warning: '#d29922',
    lineNumber: '#484f58',
    activeLineBg: 'rgba(88, 166, 255, 0.08)',
  },
  monokai: {
    name: 'monokai',
    shikiTheme: 'monokai',
    label: 'Monokai',
    bg: '#1b1c17',
    bgAccent: '#272822',
    editorBg: '#272822',
    chromeBg: '#1e1f1c',
    sidebarBg: '#191a17',
    border: '#3e3d32',
    fg: '#f8f8f2',
    muted: '#75715e',
    accent: '#a6e22e',
    glow: 'rgba(166, 226, 46, 0.3)',
    error: '#f92672',
    success: '#a6e22e',
    warning: '#e6db74',
    lineNumber: '#646254',
    activeLineBg: 'rgba(166, 226, 46, 0.08)',
  },
};

export const ASPECT_DIMENSIONS: Record<AspectRatio, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
};

export const LANGUAGE_META: Record<
  CodeLanguage,
  { ext: string; shikiLang: string; commentPrefix: string; displayName: string }
> = {
  ts: { ext: 'ts', shikiLang: 'typescript', commentPrefix: '//', displayName: 'TypeScript' },
  py: { ext: 'py', shikiLang: 'python', commentPrefix: '#', displayName: 'Python' },
  cpp: { ext: 'cpp', shikiLang: 'cpp', commentPrefix: '//', displayName: 'C++' },
  rust: { ext: 'rs', shikiLang: 'rust', commentPrefix: '//', displayName: 'Rust' },
  go: { ext: 'go', shikiLang: 'go', commentPrefix: '//', displayName: 'Go' },
  bash: { ext: 'sh', shikiLang: 'bash', commentPrefix: '#', displayName: 'Bash' },
};

export function getThemePalette(name: string): ThemePalette {
  const key = name as ThemeName;
  if (key in THEME_PALETTES) {
    return THEME_PALETTES[key];
  }
  return THEME_PALETTES['tokyo-night'];
}

export function slugifyFileName(title: string, lang: CodeLanguage): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const base = slug || 'song_lyrics';
  return `${base}.${LANGUAGE_META[lang].ext}`;
}
