import { THEME_PALETTES } from '../core/themes.js';
import type { LyricVideoProps } from '../core/types.js';

export const DEFAULT_VIDEO_PROPS: LyricVideoProps = {
  title: 'Midnight Syntax',
  artist: 'LyricMaker Demo',
  fileName: 'midnight_syntax.ts',
  audioFileName: '',
  fps: 60,
  width: 1080,
  height: 1920,
  durationInFrames: 60 * 12,
  themeName: 'tokyo-night',
  theme: THEME_PALETTES['tokyo-night'],
  visualStyle: 'vscode',
  cameraMode: 'cinematic-3d',
  mode: 'hybrid',
  language: 'ts',
  engineLabel: 'Rule-Based Fallback',
  cues: [
    {
      id: 0,
      startSec: 0.8,
      endSec: 3.6,
      originalLyric: 'Aku masih menunggumu di sini',
      codeText: 'await sing("Aku masih menunggumu di sini");',
      emphasis: 'intense',
      lines: [
        {
          raw: 'await sing("Aku masih menunggumu di sini");',
          kind: 'code',
          tokens: [
            { content: 'await', color: '#bb9af7' },
            { content: ' ', color: '#c0caf5' },
            { content: 'sing', color: '#7aa2f7' },
            { content: '(', color: '#c0caf5' },
            { content: '"Aku masih menunggumu di sini"', color: '#9ece6a' },
            { content: ');', color: '#c0caf5' },
          ],
        },
      ],
    },
    {
      id: 1,
      startSec: 3.9,
      endSec: 7.4,
      originalLyric: 'Tapi kamu sudah pergi terlalu jauh',
      codeText: '// Tapi kamu sudah pergi terlalu jauh\nif (you.status === "gone") {\n  throw new PainError("too_far");\n}',
      emphasis: 'error',
      lines: [
        {
          raw: '// Tapi kamu sudah pergi terlalu jauh',
          isComment: true,
          kind: 'comment',
          tokens: [{ content: '// Tapi kamu sudah pergi terlalu jauh', color: '#565f89' }],
        },
        {
          raw: 'if (you.status === "gone") {',
          kind: 'code',
          tokens: [
            { content: 'if', color: '#bb9af7' },
            { content: ' (', color: '#c0caf5' },
            { content: 'you', color: '#f7768e' },
            { content: '.status === ', color: '#c0caf5' },
            { content: '"gone"', color: '#9ece6a' },
            { content: ') {', color: '#c0caf5' },
          ],
        },
        {
          raw: '  throw new PainError("too_far");',
          kind: 'error',
          tokens: [
            { content: '  ', color: '#c0caf5' },
            { content: 'throw new', color: '#f7768e' },
            { content: ' ', color: '#c0caf5' },
            { content: 'PainError', color: '#e0af68' },
            { content: '(', color: '#c0caf5' },
            { content: '"too_far"', color: '#9ece6a' },
            { content: ');', color: '#c0caf5' },
          ],
        },
        {
          raw: '}',
          kind: 'code',
          tokens: [{ content: '}', color: '#c0caf5' }],
        },
      ],
    },
    {
      id: 2,
      startSec: 7.8,
      endSec: 11.4,
      originalLyric: 'Kenangan kita masih tersimpan selamanya',
      codeText: 'memory.push("Kenangan kita masih tersimpan selamanya");',
      emphasis: 'intense',
      lines: [
        {
          raw: 'memory.push("Kenangan kita masih tersimpan selamanya");',
          kind: 'code',
          tokens: [
            { content: 'memory', color: '#7dcfff' },
            { content: '.', color: '#c0caf5' },
            { content: 'push', color: '#7aa2f7' },
            { content: '(', color: '#c0caf5' },
            { content: '"Kenangan kita masih tersimpan selamanya"', color: '#9ece6a' },
            { content: ');', color: '#c0caf5' },
          ],
        },
      ],
    },
  ],
};
