import React from 'react';
import { Composition } from 'remotion';
import type { LyricVideoProps } from '../core/types.js';
import { DEFAULT_VIDEO_PROPS } from './defaultProps.js';
import { LyricCodeComposition } from './LyricCodeComposition.js';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="LyricCodeVideo"
      component={LyricCodeComposition as unknown as React.FC<Record<string, unknown>>}
      width={DEFAULT_VIDEO_PROPS.width}
      height={DEFAULT_VIDEO_PROPS.height}
      fps={DEFAULT_VIDEO_PROPS.fps}
      durationInFrames={DEFAULT_VIDEO_PROPS.durationInFrames}
      defaultProps={DEFAULT_VIDEO_PROPS as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const p = props as unknown as LyricVideoProps;
        return {
          width: p.width || DEFAULT_VIDEO_PROPS.width,
          height: p.height || DEFAULT_VIDEO_PROPS.height,
          fps: p.fps || DEFAULT_VIDEO_PROPS.fps,
          durationInFrames: p.durationInFrames || DEFAULT_VIDEO_PROPS.durationInFrames,
        };
      }}
    />
  );
};
