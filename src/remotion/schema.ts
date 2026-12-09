import { z } from 'zod';

export const EditableCueSchema = z.object({
  id: z.number(),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  originalLyric: z.string(),
  codeText: z.string(),
  emphasis: z.enum(['normal', 'intense', 'error']),
});

export const LyricVideoSchema = z.object({
  title: z.string(),
  artist: z.string(),
  fileName: z.string(),
  themeName: z.enum([
    'tokyo-night',
    'dracula',
    'one-dark-pro',
    'catppuccin-mocha',
    'github-dark',
    'monokai',
  ]),
  visualStyle: z.enum(['vscode', 'terminal']),
  cameraMode: z.enum(['cinematic-3d', 'static']).optional(),
  mode: z.enum(['hybrid', 'pure', 'metaphor']),
  language: z.enum(['ts', 'py', 'cpp', 'rust', 'go', 'bash']),
  cues: z.array(EditableCueSchema),
  audioFileName: z.string(),
  fps: z.number().min(24).max(60),
  width: z.number(),
  height: z.number(),
  durationInFrames: z.number().min(30),
  engineLabel: z.string(),
  albumArtFileName: z.string().optional(),
  showAlbumArt: z.boolean().optional(),
  watermark: z.string().optional(),
});
