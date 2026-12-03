import React from 'react';
import type { ThemePalette } from '../../core/types.js';

interface AudioBarsProps {
  levels: number[];
  theme: ThemePalette;
  height: number;
  isError: boolean;
}

export const AudioBars: React.FC<AudioBarsProps> = ({
  levels,
  theme,
  height,
  isError,
}) => {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        gap: 4,
        height,
      }}
    >
      {levels.map((val, idx) => {
        const clamped = Math.max(0.08, Math.min(1, val));
        const barH = Math.round(clamped * height);
        const color = isError
          ? theme.error
          : idx % 3 === 0
            ? theme.accent
            : idx % 3 === 1
              ? theme.success
              : theme.warning;
        return (
          <div
            key={idx}
            style={{
              width: 5,
              height: barH,
              borderRadius: 99,
              backgroundColor: color,
              opacity: 0.45 + clamped * 0.55,
              boxShadow: clamped > 0.55 ? `0 0 10px ${color}` : 'none',
            }}
          />
        );
      })}
    </div>
  );
};
