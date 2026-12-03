import { createHighlighter } from 'shiki';
import type { RawCodeCue } from './codeify.js';
import { LANGUAGE_META } from './themes.js';
import type { CodeCue, CodeLanguage, ThemePalette, TokenizedLine } from './types.js';

export async function highlightCues(
  rawCues: RawCodeCue[],
  language: CodeLanguage,
  theme: ThemePalette,
): Promise<CodeCue[]> {
  const shikiLang = LANGUAGE_META[language].shikiLang;
  const commentPrefix = LANGUAGE_META[language].commentPrefix;

  const highlighter = await createHighlighter({
    themes: [theme.shikiTheme],
    langs: [shikiLang],
  });

  try {
    return rawCues.map((cue) => {
      const joined = cue.codeLines.join('\n');
      const result = highlighter.codeToTokens(joined, {
        lang: shikiLang as never,
        theme: theme.shikiTheme as never,
      });

      const lines: TokenizedLine[] = result.tokens.map((lineTokens, lineIdx) => {
        const raw = cue.codeLines[lineIdx] ?? '';
        const trimmed = raw.trim();
        const isComment = trimmed.startsWith(commentPrefix);
        const isErr =
          cue.emphasis === 'error' &&
          /(ERR!|Error|throw|cerr|eprintln|raise|Err\()/.test(raw);

        return {
          raw,
          isComment,
          kind: isComment ? 'comment' : isErr ? 'error' : 'code',
          tokens: lineTokens.map((t) => ({
            content: t.content,
            color: t.color ?? theme.fg,
            fontStyle: t.fontStyle,
          })),
        };
      });

      return {
        id: cue.id,
        startSec: cue.startSec,
        endSec: cue.endSec,
        originalLyric: cue.originalLyric,
        codeText: joined,
        lines,
        emphasis: cue.emphasis,
      };
    });
  } finally {
    highlighter.dispose();
  }
}
