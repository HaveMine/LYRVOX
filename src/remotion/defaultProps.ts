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
  theme: THEME_PALETTES['tokyo-night'],
  visualStyle: 'vscode',
  mode: 'hybrid',
  language: 'ts',
  engineLabel: 'Rule-Based Fallback',
  cues: [
    {
      id: 0,
      startSec: 0.8,
      endSec: 3.6,
      originalLyric: 'Aku masih menunggumu di sini',
      emphasis: 'intense',
      lines: [
        {
          raw: '// Aku masih menunggumu di sini',
          isComment: true,
          kind: 'comment',
          tokens: [{ content: '// Aku masih menunggumu di sini', color: '#565f89' }],
        },
        {
          raw: 'while (stillHere) {',
          kind: 'code',
          tokens: [
            { content: 'while', color: '#bb9af7' },
            { content: ' (', color: '#c0caf5' },
            { content: 'stillHere', color: '#e0af68' },
            { content: ') {', color: '#c0caf5' },
          ],
        },
        {
          raw: '  await waitFor(you);',
          kind: 'code',
          tokens: [
            { content: '  ', color: '#c0caf5' },
            { content: 'await', color: '#bb9af7' },
            { content: ' ', color: '#c0caf5' },
            { content: 'waitFor', color: '#7aa2f7' },
            { content: '(', color: '#c0caf5' },
            { content: 'you', color: '#f7768e' },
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
      id: 1,
      startSec: 3.9,
      endSec: 7.4,
      originalLyric: 'Tapi kamu sudah pergi terlalu jauh',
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
      emphasis: 'intense',
      lines: [
        {
          raw: '// Kenangan kita masih tersimpan selamanya',
          isComment: true,
          kind: 'comment',
          tokens: [{ content: '// Kenangan kita masih tersimpan selamanya', color: '#565f89' }],
        },
        {
          raw: 'while (true) { memory.recall(us); }',
          kind: 'code',
          tokens: [
            { content: 'while', color: '#bb9af7' },
            { content: ' (', color: '#c0caf5' },
            { content: 'true', color: '#ff9e64' },
            { content: ') { ', color: '#c0caf5' },
            { content: 'memory', color: '#7dcfff' },
            { content: '.', color: '#c0caf5' },
            { content: 'recall', color: '#7aa2f7' },
            { content: '(', color: '#c0caf5' },
            { content: 'us', color: '#f7768e' },
            { content: '); }', color: '#c0caf5' },
          ],
        },
      ],
    },
  ],
};
