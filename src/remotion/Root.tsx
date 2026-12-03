import React from 'react';
import { Composition } from 'remotion';
import type { z } from 'zod';
import type { LyricVideoProps } from '../core/types.js';
import activePreviewProps from './activePreviewProps.json' with { type: 'json' };
import { DEFAULT_VIDEO_PROPS } from './defaultProps.js';
import { LyricCodeComposition } from './LyricCodeComposition.js';
import { LyricVideoSchema } from './schema.js';

const loadedProps =
  activePreviewProps &&
  typeof activePreviewProps === 'object' &&
  'cues' in activePreviewProps &&
  Array.isArray((activePreviewProps as unknown as LyricVideoProps).cues)
    ? (activePreviewProps as unknown as LyricVideoProps)
    : DEFAULT_VIDEO_PROPS;

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="LyricCodeVideo"
      component={LyricCodeComposition as unknown as React.FC<z.infer<typeof LyricVideoSchema>>}
      schema={LyricVideoSchema}
      width={loadedProps.width}
      height={loadedProps.height}
      fps={loadedProps.fps}
      durationInFrames={loadedProps.durationInFrames}
      defaultProps={loadedProps}
      calculateMetadata={({ props }) => {
        return {
          width: props.width || loadedProps.width,
          height: props.height || loadedProps.height,
          fps: props.fps || loadedProps.fps,
          durationInFrames: props.durationInFrames || loadedProps.durationInFrames,
        };
      }}
    />
  );
};
