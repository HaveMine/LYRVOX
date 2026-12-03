import { LANGUAGE_META } from '../core/themes.js';
import type {
  CodeLanguage,
  CodeToken,
  ThemePalette,
  TokenizedLine,
} from '../core/types.js';

const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'while', 'for',
  'await', 'async', 'try', 'catch', 'throw', 'new', 'yield', 'export', 'import',
  'from', 'class', 'true', 'false', 'null', 'undefined', 'break', 'continue',
  'def', 'pass', 'except', 'raise', 'in', 'not', 'and', 'or', 'None', 'True', 'False',
  'fn', 'pub', 'match', 'loop', 'mut', 'impl', 'struct', 'Some', 'Ok', 'Err',
  'go', 'func', 'range', 'defer', 'package', 'std', 'auto', 'void', 'int', 'echo', 'do', 'done', 'then', 'fi',
]);

const TOKEN_REGEX =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*(?=\s*\()|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm;

export function liveTokenizeCode(
  codeText: string,
  language: CodeLanguage,
  theme: ThemePalette,
  emphasis: 'normal' | 'intense' | 'error' = 'normal',
): TokenizedLine[] {
  const commentPrefix = LANGUAGE_META[language].commentPrefix;
  const rawLines = codeText.split('\n');

  return rawLines.map((raw) => {
    const trimmed = raw.trim();
    const isComment = trimmed.startsWith(commentPrefix) || trimmed.startsWith('//') || trimmed.startsWith('#');
    const isErr =
      emphasis === 'error' &&
      /(ERR!|Error|throw|cerr|eprintln|raise|Err\()/.test(raw);

    if (isComment) {
      return {
        raw,
        isComment: true,
        kind: 'comment',
        tokens: [{ content: raw, color: theme.muted, fontStyle: 1 }],
      };
    }

    const tokens: CodeToken[] = [];
    let lastIdx = 0;
    TOKEN_REGEX.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = TOKEN_REGEX.exec(raw)) !== null) {
      if (match.index > lastIdx) {
        tokens.push({ content: raw.slice(lastIdx, match.index), color: theme.fg });
      }
      const text = match[0];
      let color = theme.fg;

      if (text.startsWith('//') || text.startsWith('#')) {
        color = theme.muted;
      } else if (text.startsWith('"') || text.startsWith("'") || text.startsWith('`')) {
        color = theme.success;
      } else if (/^(0x[0-9a-fA-F]+|\d+(\.\d+)?)$/.test(text)) {
        color = theme.warning;
      } else if (KEYWORDS.has(text)) {
        color = isErr && (text === 'throw' || text === 'raise' || text === 'Err') ? theme.error : theme.accent;
      } else if (raw[match.index + text.length] === '(') {
        color = theme.warning;
      } else if (/^[A-Z]/.test(text)) {
        color = theme.error;
      }

      tokens.push({ content: text, color });
      lastIdx = match.index + text.length;
    }

    if (lastIdx < raw.length) {
      tokens.push({ content: raw.slice(lastIdx), color: theme.fg });
    }

    if (tokens.length === 0) {
      tokens.push({ content: ' ', color: theme.fg });
    }

    return {
      raw,
      isComment: false,
      kind: isErr ? 'error' : 'code',
      tokens,
    };
  });
}
