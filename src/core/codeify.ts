import { LANGUAGE_META } from './themes.js';
import type {
  AiProvider,
  AnimationMode,
  CodeLanguage,
  LyricLine,
  VisualStyle,
} from './types.js';

export interface RawCodeCue {
  id: number;
  startSec: number;
  endSec: number;
  originalLyric: string;
  codeLines: string[];
  emphasis: 'normal' | 'intense' | 'error';
}

export interface CodeifyOptions {
  mode: AnimationMode;
  language: CodeLanguage;
  visualStyle: VisualStyle;
  aiProvider?: AiProvider;
  ollamaUrl?: string;
  ollamaModel?: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  disableAi?: boolean;
}

export interface CodeifyResult {
  cues: RawCodeCue[];
  engineUsed: 'pure-syntax' | 'ollama' | 'openai' | 'rule-based';
  engineLabel: string;
  fallbackReason?: string;
}

function escapeStr(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function detectEmphasis(text: string): 'normal' | 'intense' | 'error' {
  const lower = text.toLowerCase();
  if (
    /(error|broken|hurt|pain|cry|tears|dead|die|sorry|fail|lost|alone|hancur|luka|sakit|nangis|tangis|patah|maaf|hilang|pergi|salah|gagal)/.test(
      lower,
    )
  ) {
    return 'error';
  }
  if (
    /(love|forever|always|never|burn|fire|dream|tonight|heart|cinta|selamanya|selalu|rindu|kangen|hati|api|malam|mimpi|!)/.test(
      lower,
    )
  ) {
    return 'intense';
  }
  return 'normal';
}

const RESERVED_IDENTIFIERS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'delete',
  'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from',
  'function', 'if', 'import', 'in', 'let', 'match', 'mut', 'new', 'null', 'pub',
  'return', 'self', 'struct', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'type', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'def', 'pass',
  'lambda', 'none', 'and', 'or', 'not', 'is', 'as', 'async', 'await', 'go',
  'func', 'chan', 'defer', 'package', 'range', 'select', 'auto', 'int', 'fn',
  'loop', 'mod', 'ref', 'use', 'where', 'move', 'impl', 'trait', 'static',
]);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'just', 'like',
  'what', 'when', 'your', 'you', 'are', 'was', 'were', 'not', 'but', 'all',
  'aku', 'kamu', 'yang', 'dan', 'ini', 'itu', 'ada', 'tak', 'tidak', 'dari',
  'untuk', 'pada', 'dengan', 'kita', 'akan', 'sudah', 'bisa', 'jadi', 'saja',
]);

function safeIdent(raw: string, fallback = 'moment'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '').replace(/^[0-9]+/, '');
  if (!cleaned) return fallback;
  if (RESERVED_IDENTIFIERS.has(cleaned.toLowerCase())) {
    return `${cleaned}_`;
  }
  return cleaned;
}

function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function toCamel(words: string[], fallback = 'moment'): string {
  const filtered = words.filter(Boolean);
  if (filtered.length === 0) return fallback;
  const joined = filtered
    .map((w, i) => (i === 0 ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join('');
  return safeIdent(joined, fallback);
}

function toSnake(words: string[], fallback = 'moment'): string {
  const filtered = words.filter(Boolean);
  if (filtered.length === 0) return fallback;
  return safeIdent(filtered.join('_'), fallback);
}

function toPascal(words: string[], fallback = 'Moment'): string {
  const filtered = words.filter(Boolean).slice(0, 3);
  if (filtered.length === 0) return fallback;
  const joined = filtered
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  return safeIdent(joined, fallback);
}

function toKebab(words: string[], fallback = 'moment'): string {
  const filtered = words.filter(Boolean);
  return filtered.length > 0 ? filtered.join('-') : fallback;
}

function extractKeywordIdentifier(text: string): string {
  const words = tokenizeWords(text).filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return safeIdent(words[0] ?? 'moment', 'moment');
}

interface FormattedCall {
  fnCamel: string;
  fnSnake: string;
  argsCamel: string;
  argsSnake: string;
  kebabCmd: string;
  kebabArg: string;
}

interface ParsedPhrase {
  kw: string;
  headCamel: string;
  headSnake: string;
  main: FormattedCall;
  fullCamel: string;
  fullSnake: string;
  pascal: string;
  isNegated: boolean;
  isDesire: boolean;
  clauses: [FormattedCall, FormattedCall] | null;
}

/**
 * Splits ALL lyric words into a function name + 1..3 argument identifiers
 * without dropping or truncating a single word.
 */
function partitionWordsIntoCall(words: string[], fallbackFn = 'sing'): FormattedCall {
  if (words.length === 0) {
    return {
      fnCamel: fallbackFn,
      fnSnake: fallbackFn,
      argsCamel: 'moment',
      argsSnake: 'moment',
      kebabCmd: fallbackFn,
      kebabArg: 'moment',
    };
  }
  if (words.length === 1) {
    return {
      fnCamel: fallbackFn,
      fnSnake: fallbackFn,
      argsCamel: toCamel(words),
      argsSnake: toSnake(words),
      kebabCmd: fallbackFn,
      kebabArg: toKebab(words),
    };
  }
  if (words.length === 2) {
    return {
      fnCamel: toCamel([words[0]]),
      fnSnake: toSnake([words[0]]),
      argsCamel: toCamel([words[1]]),
      argsSnake: toSnake([words[1]]),
      kebabCmd: toKebab([words[0]]),
      kebabArg: toKebab([words[1]]),
    };
  }
  if (words.length === 3) {
    return {
      fnCamel: toCamel([words[0]]),
      fnSnake: toSnake([words[0]]),
      argsCamel: toCamel(words.slice(1)),
      argsSnake: toSnake(words.slice(1)),
      kebabCmd: toKebab([words[0]]),
      kebabArg: toKebab(words.slice(1)),
    };
  }

  // 4+ words: choose clean 2-3 word function name, then group all remaining words into 1-3 readable args
  const fnLen = words.length <= 5 ? 2 : 3;
  const fnWords = words.slice(0, fnLen);
  const rest = words.slice(fnLen);

  const argGroups: string[][] = [];
  if (rest.length <= 4) {
    argGroups.push(rest);
  } else if (rest.length <= 8) {
    const mid = Math.ceil(rest.length / 2);
    argGroups.push(rest.slice(0, mid), rest.slice(mid));
  } else {
    const step = Math.ceil(rest.length / 3);
    argGroups.push(rest.slice(0, step), rest.slice(step, step * 2), rest.slice(step * 2));
  }

  return {
    fnCamel: toCamel(fnWords),
    fnSnake: toSnake(fnWords),
    argsCamel: argGroups.map((g) => toCamel(g)).join(', '),
    argsSnake: argGroups.map((g) => toSnake(g)).join(', '),
    kebabCmd: toKebab(fnWords),
    kebabArg: argGroups.map((g) => toKebab(g)).join(' '),
  };
}

function parseLyricPhrase(text: string): ParsedPhrase {
  const lower = text.toLowerCase();
  const kw = extractKeywordIdentifier(text);
  const allWords = tokenizeWords(text);

  const isNegated = /\b(don'?t|doesn'?t|didn'?t|not|never|can'?t|won'?t|nothing|nobody|tak|tidak|bukan|jangan|gak|nggak|enggak|belum|tanpa)\b/i.test(
    lower,
  );
  const isDesire = /\b(wanna|want|gonna|going to|will|need|wish|ingin|mau|akan|pengen|harap)\b/i.test(
    lower,
  );

  // Split 2-clause lyrics cleanly on comma or "then" while keeping ALL words intact
  let clauses: [FormattedCall, FormattedCall] | null = null;
  const commaParts = text
    .split(/,\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (commaParts.length === 2) {
    const w1 = tokenizeWords(commaParts[0]);
    const w2 = tokenizeWords(commaParts[1]);
    if (w1.length >= 2 && w2.length >= 2) {
      clauses = [partitionWordsIntoCall(w1, 'run'), partitionWordsIntoCall(w2, 'emit')];
    }
  } else {
    const thenMatch = text.match(/^(.+?)\s+(then|lalu)\s+(.+)$/i);
    if (thenMatch) {
      const w1 = tokenizeWords(thenMatch[1]);
      const w2 = tokenizeWords(`${thenMatch[2]} ${thenMatch[3]}`);
      if (w1.length >= 2 && w2.length >= 2) {
        clauses = [partitionWordsIntoCall(w1, 'run'), partitionWordsIntoCall(w2, 'then')];
      }
    }
  }

  const main = partitionWordsIntoCall(allWords, 'feel');
  const headWord = kw;

  return {
    kw,
    headCamel: toCamel([headWord], kw),
    headSnake: toSnake([headWord], kw),
    main,
    fullCamel: toCamel(allWords, kw),
    fullSnake: toSnake(allWords, kw),
    pascal: toPascal(allWords.slice(0, 2), 'Moment'),
    isNegated,
    isDesire,
    clauses,
  };
}

function buildPureSyntaxLines(
  lyric: LyricLine,
  index: number,
  language: CodeLanguage,
  visualStyle: VisualStyle,
): string[] {
  const escaped = escapeStr(lyric.text);
  const emphasis = detectEmphasis(lyric.text);
  const p = parseLyricPhrase(lyric.text);
  const m = p.main;

  if (visualStyle === 'terminal' || language === 'bash') {
    if (emphasis === 'error') {
      return index % 2 === 0
        ? [`ERR! ${m.kebabCmd} ${m.kebabArg}`]
        : [`ERR! "${escaped}"`];
    }
    if (p.clauses) {
      const [a, b] = p.clauses;
      return [`$ ${a.kebabCmd} ${a.kebabArg} && ${b.kebabCmd} ${b.kebabArg}`];
    }
    const termPatterns: string[][] = [
      [`$ ${m.kebabCmd} ${m.kebabArg}`],
      [`$ run ${m.kebabCmd} -- ${m.kebabArg}`],
      [`$ ${m.kebabCmd} ${m.kebabArg} | tee mood.log`],
      [`$ echo "${escaped}"`],
    ];
    return termPatterns[index % termPatterns.length];
  }

  switch (language) {
    case 'ts': {
      if (emphasis === 'error') {
        const errPatterns: string[][] = [
          [`throw new Error(${m.fnCamel}(${m.argsCamel}));`],
          [`try { ${m.fnCamel}(${m.argsCamel}); } catch (err) {`, `  fail(err);`, `}`],
          [`throw new Error("${escaped}");`],
        ];
        return errPatterns[index % errPatterns.length];
      }
      if (p.clauses && index % 5 !== 4) {
        const [a, b] = p.clauses;
        return index % 2 === 0
          ? [`${a.fnCamel}(${a.argsCamel}).then(() => ${b.fnCamel}(${b.argsCamel}));`]
          : [`${a.fnCamel}(${a.argsCamel});`, `${b.fnCamel}(${b.argsCamel});`];
      }
      if (p.isNegated && index % 5 !== 4) {
        const negPatterns: string[][] = [
          [`if (${m.fnCamel}(${m.argsCamel})) return;`],
          [`const ${p.headCamel} = ${m.fnCamel}(${m.argsCamel});`],
          [`assert(${m.fnCamel}(${m.argsCamel}));`],
        ];
        return negPatterns[index % negPatterns.length];
      }
      if (p.isDesire && index % 5 !== 4) {
        return index % 2 === 0
          ? [`await ${m.fnCamel}(${m.argsCamel});`]
          : [`schedule(() => ${m.fnCamel}(${m.argsCamel}));`];
      }
      const tsPatterns: string[][] = [
        [`await ${m.fnCamel}(${m.argsCamel});`],
        [`const ${p.headCamel} = ${m.fnCamel}(${m.argsCamel});`],
        [`if (playing) {`, `  ${m.fnCamel}(${m.argsCamel});`, `}`],
        [`return ${m.fnCamel}(${m.argsCamel});`],
        [`emit("${escaped}");`],
        [`state.next(() => ${m.fnCamel}(${m.argsCamel}));`],
      ];
      return tsPatterns[index % tsPatterns.length];
    }
    case 'py': {
      if (emphasis === 'error') {
        return index % 2 === 0
          ? [`raise HeartError(${m.fnSnake}(${m.argsSnake}))`]
          : [`raise HeartError("${escaped}")`];
      }
      if (p.clauses && index % 5 !== 4) {
        const [a, b] = p.clauses;
        return [`${a.fnSnake}(${a.argsSnake})`, `${b.fnSnake}(${b.argsSnake})`];
      }
      if (p.isNegated && index % 5 !== 4) {
        return index % 2 === 0
          ? [`if ${m.fnSnake}(${m.argsSnake}):`, `    pass`]
          : [`assert ${m.fnSnake}(${m.argsSnake})`];
      }
      if (p.isDesire && index % 5 !== 4) {
        return [`await ${m.fnSnake}(${m.argsSnake})`];
      }
      const pyPatterns: string[][] = [
        [`await ${m.fnSnake}(${m.argsSnake})`],
        [`${p.headSnake} = ${m.fnSnake}(${m.argsSnake})`],
        [`if playing:`, `    ${m.fnSnake}(${m.argsSnake})`],
        [`yield ${m.fnSnake}(${m.argsSnake})`],
        [`print("${escaped}")`],
        [`return ${m.fnSnake}(${m.argsSnake})`],
      ];
      return pyPatterns[index % pyPatterns.length];
    }
    case 'cpp': {
      if (emphasis === 'error') {
        return index % 2 === 0
          ? [`throw ${p.pascal}Error(${m.fnSnake}(${m.argsSnake}));`]
          : [`throw std::runtime_error("${escaped}");`];
      }
      if (p.clauses && index % 5 !== 4) {
        const [a, b] = p.clauses;
        return [`${a.fnSnake}(${a.argsSnake});`, `${b.fnSnake}(${b.argsSnake});`];
      }
      if (p.isNegated && index % 5 !== 4) {
        return [`if (${m.fnSnake}(${m.argsSnake})) return;`];
      }
      const cppPatterns: string[][] = [
        [`co_await ${m.fnSnake}(${m.argsSnake});`],
        [`auto ${p.headSnake} = ${m.fnSnake}(${m.argsSnake});`],
        [`if (alive) { ${m.fnSnake}(${m.argsSnake}); }`],
        [`co_yield ${m.fnSnake}(${m.argsSnake});`],
        [`std::cout << "${escaped}" << "\\n";`],
      ];
      return cppPatterns[index % cppPatterns.length];
    }
    case 'rust': {
      if (emphasis === 'error') {
        return index % 2 === 0
          ? [`Err(${m.fnSnake}(${m.argsSnake}))?;`]
          : [`Err("${escaped}")?;`];
      }
      if (p.clauses && index % 5 !== 4) {
        const [a, b] = p.clauses;
        return [`${a.fnSnake}(${a.argsSnake}).and_then(|_| ${b.fnSnake}(${b.argsSnake}));`];
      }
      if (p.isNegated && index % 5 !== 4) {
        return [`if ${m.fnSnake}(${m.argsSnake}) { return; }`];
      }
      const rustPatterns: string[][] = [
        [`${m.fnSnake}(${m.argsSnake}).await?;`],
        [`let ${p.headSnake} = ${m.fnSnake}(${m.argsSnake});`],
        [`if playing { ${m.fnSnake}(${m.argsSnake}); }`],
        [`Some(${m.fnSnake}(${m.argsSnake}))`],
        [`println!("${escaped}");`],
      ];
      return rustPatterns[index % rustPatterns.length];
    }
    case 'go': {
      if (emphasis === 'error') {
        return index % 2 === 0
          ? [`return fmt.Errorf("%v", ${m.fnCamel}(${m.argsCamel}))`]
          : [`return errors.New("${escaped}")`];
      }
      if (p.clauses && index % 5 !== 4) {
        const [a, b] = p.clauses;
        return [`${a.fnCamel}(${a.argsCamel})`, `${b.fnCamel}(${b.argsCamel})`];
      }
      if (p.isNegated && index % 5 !== 4) {
        return [`if ${m.fnCamel}(${m.argsCamel}) { return }`];
      }
      const goPatterns: string[][] = [
        [`go ${m.fnCamel}(${m.argsCamel})`],
        [`${p.headCamel} := ${m.fnCamel}(${m.argsCamel})`],
        [`heart <- ${m.fnCamel}(${m.argsCamel})`],
        [`if active { ${m.fnCamel}(${m.argsCamel}) }`],
        [`fmt.Println("${escaped}")`],
      ];
      return goPatterns[index % goPatterns.length];
    }
  }
}

function buildRuleBasedMetaphor(
  lyric: LyricLine,
  index: number,
  language: CodeLanguage,
): string[] {
  const lower = lyric.text.toLowerCase();
  const p = parseLyricPhrase(lyric.text);
  const m = p.main;
  const kw = p.kw;

  const isWaiting = /(wait|stay|here|still|tunggu|menunggu|bertahan|sini|masih)/.test(lower);
  const isGone = /(gone|leave|left|away|bye|goodbye|fade|pergi|jauh|tinggal|hilang|usai|selesai)/.test(lower);
  const isMemory = /(miss|remember|memory|forget|past|kangen|rindu|ingat|kenangan|lupa|dulu)/.test(lower);
  const isHurt = /(hurt|pain|broken|cry|tears|sorry|fail|sakit|luka|patah|hancur|tangis|nangis|maaf|salah)/.test(lower);
  const isForever = /(forever|always|never|eternal|selamanya|selalu|takkan|jangan|abadi)/.test(lower);
  const isLove = /(love|heart|soul|hold|cinta|sayang|hati|rasa|peluk|genggam)/.test(lower);
  const isNight = /(night|dream|sleep|bed|dark|star|moon|time|malam|mimpi|tidur|gelap|bintang|waktu)/.test(lower);
  const isComm = /(phone|call|message|text|tone|ring|speak|talk|tell|pesan|telepon|bicara|bilang)/.test(lower);

  if (language === 'py') {
    if (isComm) return [`on_tone(lambda: ${m.fnSnake}(${m.argsSnake}))`];
    if (isHurt) return [`try:`, `    heal(${m.argsSnake})`, `except HeartError: pass`];
    if (isGone) return [`if you.status == "gone":`, `    connection.close()`];
    if (isWaiting) return [`while still_here:`, `    await wait_for(you)`];
    if (isMemory) return [`memory.recall(${p.headSnake})  # readonly`];
    if (isForever) return [`while True:`, `    keep(${p.headSnake})`];
    if (isLove) return [`heart.emit(${p.headSnake}, target=you)`];
    if (isNight) return [`await ${m.fnSnake}(${m.argsSnake})`];
    if (p.isNegated) return [`assert ${m.fnSnake}(${m.argsSnake})`];
    if (p.clauses) return [`${p.clauses[0].fnSnake}(${p.clauses[0].argsSnake})`, `${p.clauses[1].fnSnake}(${p.clauses[1].argsSnake})`];
    const pyFallbacks = [
      [`state[${p.headSnake}] = ${m.fnSnake}(${m.argsSnake})`],
      [`yield ${m.fnSnake}(${m.argsSnake})`],
      [`assert ${m.fnSnake}(${m.argsSnake})`],
    ];
    return pyFallbacks[index % pyFallbacks.length];
  }

  if (language === 'cpp') {
    if (isComm) return [`phone.on_ring([&] { ${m.fnSnake}(${m.argsSnake}); });`];
    if (isHurt) return [`throw HeartbreakError(${m.argsSnake});`];
    if (isGone) return [`if (you == nullptr) return;`];
    if (isWaiting) return [`while (waiting) { std::this_thread::yield(); }`];
    if (isMemory) return [`auto mem = cache.find(${p.headSnake});`];
    if (isForever) return [`for (;;) { hold_on(${p.headSnake}); }`];
    if (isLove) return [`heart.push_back(${p.headSnake});`];
    if (isNight) return [`night::${m.fnSnake}(${m.argsSnake});`];
    if (p.isNegated) return [`if (${m.fnSnake}(${m.argsSnake})) return;`];
    return [`auto ${p.headSnake} = ${m.fnSnake}(${m.argsSnake});`];
  }

  if (language === 'rust') {
    if (isComm) return [`tone.on_beep(|| ${m.fnSnake}(${m.argsSnake}));`];
    if (isHurt) return [`Err(${p.pascal}Error(${m.argsSnake}))?;`];
    if (isGone) return [`drop(us); // moved away`];
    if (isWaiting) return [`loop { if let Some(u) = wait().await { break; } }`];
    if (isMemory) return [`let _ = memory.borrow(${p.headSnake});`];
    if (isForever) return [`const PROMISE: State = State::${p.pascal};`];
    if (isLove) return [`heart.send(Signal::${p.pascal}).ok();`];
    if (isNight) return [`sleep_until(midnight(${p.headSnake})).await;`];
    if (p.isNegated) return [`assert!(${m.fnSnake}(${m.argsSnake}));`];
    return [`let ${p.headSnake} = Some(${m.fnSnake}(${m.argsSnake}));`];
  }

  if (language === 'go') {
    if (isComm) return [`tone.OnReady(func() { ${m.fnCamel}(${m.argsCamel}) })`];
    if (isHurt) return [`return fmt.Errorf("%v", ${m.fnCamel}(${m.argsCamel}))`];
    if (isGone) return [`close(usCh) // disconnected`];
    if (isWaiting) return [`for range waiting { <-youCh }`];
    if (isMemory) return [`mem := recall(${p.headCamel})`];
    if (isForever) return [`for { keepAlive(${p.headCamel}) }`];
    if (isLove) return [`heart <- ${p.headCamel}`];
    if (isNight) return [`go ${m.fnCamel}(${m.argsCamel})`];
    if (p.isNegated) return [`if ${m.fnCamel}(${m.argsCamel}) { return nil }`];
    return [`${p.headCamel} := ${m.fnCamel}(${m.argsCamel})`];
  }

  if (language === 'bash') {
    if (isComm) return [`$ ${m.kebabCmd} ${m.kebabArg} --at tone`];
    if (isHurt) return [`git revert --hard ${p.headSnake}`];
    if (isGone) return [`ping -c 1 you.local || echo unreachable`];
    if (isWaiting) return [`until [ -f ./you ]; do sleep 1; done`];
    if (isMemory) return [`grep -rn ${kw} ~/.memories/`];
    if (isForever) return [`while true; do keep ${p.headSnake}; done`];
    if (isLove) return [`export HEART=${p.headSnake}`];
    if (isNight) return [`at 03:00 <<< "${m.kebabCmd} ${m.kebabArg}"`];
    return [`$ ${m.kebabCmd} ${m.kebabArg}`];
  }

  if (isComm) {
    return [`onTone(() => ${m.fnCamel}(${m.argsCamel}));`];
  }
  if (isHurt) {
    return [`try { moveOn(); }`, `catch (err) { throw new PainError(${p.headCamel}); }`];
  }
  if (isGone) {
    return [`if (you.status === "gone") {`, `  return null;`, `}`];
  }
  if (isWaiting) {
    return [`while (stillHere) {`, `  await waitFor(you);`, `}`];
  }
  if (isMemory) {
    return [`const ${kw} = memory.recall(you);`];
  }
  if (isForever) {
    return [`while (true) {`, `  holdOn(${p.headCamel});`, `}`];
  }
  if (isLove) {
    return [`heart.emit(Signal.Love, { target: ${p.headCamel} });`];
  }
  if (isNight) {
    return [`await ${m.fnCamel}(${m.argsCamel});`];
  }
  if (p.isNegated) {
    return [`if (${m.fnCamel}(${m.argsCamel})) {`, `  return false;`, `}`];
  }
  if (p.clauses) {
    const [a, b] = p.clauses;
    return [`${a.fnCamel}(${a.argsCamel}).then(() => ${b.fnCamel}(${b.argsCamel}));`];
  }

  const tsFallbacks = [
    [`const ${p.headCamel} = await ${m.fnCamel}(${m.argsCamel});`],
    [`if (ready) ${m.fnCamel}(${m.argsCamel});`],
    [`yield ${m.fnCamel}(${m.argsCamel});`],
    [`state.commit(${m.fnCamel}(${m.argsCamel}));`],
  ];
  return tsFallbacks[index % tsFallbacks.length];
}

interface OllamaTagsResponse {
  models?: Array<{ name: string }>;
}

interface OllamaChatResponse {
  message?: { content?: string };
}

interface OpenAiChatResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

export async function listOllamaModels(
  baseUrl = 'http://127.0.0.1:11434',
): Promise<{ ok: boolean; models: string[]; reason?: string }> {
  const cleanUrl = baseUrl.replace(/\/$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(`${cleanUrl}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      return { ok: false, models: [], reason: `Ollama HTTP ${res.status}` };
    }
    const data = (await res.json()) as OllamaTagsResponse;
    const models = (data.models ?? []).map((m) => m.name);
    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        reason: 'Ollama is running but no models are pulled (e.g. ollama pull qwen2.5:3b)',
      };
    }
    return { ok: true, models };
  } catch {
    return { ok: false, models: [], reason: 'Ollama server is not running' };
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonItemsPayload(content: string, expectedLen: number): string[][] | null {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const slice = jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;

  const parsed = JSON.parse(slice) as { items?: unknown };
  if (!Array.isArray(parsed.items) || parsed.items.length !== expectedLen) {
    return null;
  }

  const out: string[][] = [];
  for (const item of parsed.items) {
    if (typeof item === 'string') {
      out.push(item.split('\n').map((s) => s.trimEnd()).filter(Boolean).slice(0, 3));
    } else if (Array.isArray(item)) {
      const lines = item
        .map((s) => String(s).trimEnd())
        .filter(Boolean)
        .slice(0, 3);
      out.push(lines.length > 0 ? lines : ['// ...']);
    } else {
      return null;
    }
  }
  return out;
}

async function detectOllamaModel(
  baseUrl: string,
  preferredModel?: string,
): Promise<{ ok: true; model: string } | { ok: false; reason: string }> {
  const listed = await listOllamaModels(baseUrl);
  if (!listed.ok) {
    return { ok: false, reason: listed.reason ?? 'Ollama server is not running' };
  }
  const models = listed.models;
  if (preferredModel) {
    const exact = models.find(
      (m) => m === preferredModel || m.startsWith(`${preferredModel}:`),
    );
    if (exact) return { ok: true, model: exact };
  }
  const priorities = ['qwen2.5', 'qwen', 'llama3.2', 'llama3', 'mistral', 'codellama', 'deepseek'];
  for (const p of priorities) {
    const found = models.find((m) => m.toLowerCase().includes(p));
    if (found) return { ok: true, model: found };
  }
  return { ok: true, model: models[0] };
}

function buildMetaphorPrompt(batch: LyricLine[], langName: string): string {
  const numbered = batch.map((l, idx) => `${idx}: ${l.text}`).join('\n');
  return [
    `Convert each song lyric line into 1 to 2 short, poetic, syntactically valid ${langName} code lines that express the emotional meaning as a coding metaphor.`,
    `Rules:`,
    `- Output ONLY valid JSON: {"items": [["line1"], ["line1", "line2"], ...]} with EXACTLY ${batch.length} items matching input order.`,
    `- Keep each code line concise (max 48 characters) so it looks crisp on a 9:16 mobile screen.`,
    `- No markdown fences, no explanations, no comments (comments are added separately).`,
    ``,
    `Lyrics:`,
    numbered,
  ].join('\n');
}

async function generateMetaphorsWithOllama(
  lyrics: LyricLine[],
  language: CodeLanguage,
  baseUrl: string,
  model: string,
): Promise<string[][] | null> {
  const langName = LANGUAGE_META[language].displayName;
  const batchSize = 12;
  const allCodeLines: string[][] = [];

  for (let i = 0; i < lyrics.length; i += batchSize) {
    const batch = lyrics.slice(i, i + batchSize);
    const prompt = buildMetaphorPrompt(batch, langName);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          stream: false,
          format: 'json',
          options: { temperature: 0.7 },
          messages: [
            {
              role: 'system',
              content:
                'You are a creative coder who turns music lyrics into aesthetic, concise, valid code metaphors. Always return strict JSON.',
            },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as OllamaChatResponse;
      const content = data.message?.content?.trim();
      if (!content) return null;

      const parsedBatch = parseJsonItemsPayload(content, batch.length);
      if (!parsedBatch) return null;
      allCodeLines.push(...parsedBatch);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return allCodeLines;
}

async function generateMetaphorsWithOpenAi(
  lyrics: LyricLine[],
  language: CodeLanguage,
  baseUrl: string,
  apiKey: string | undefined,
  model: string,
): Promise<{ items: string[][] | null; reason?: string }> {
  const langName = LANGUAGE_META[language].displayName;
  const cleanBase = baseUrl.trim().replace(/\/$/, '');
  const endpoint = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : cleanBase.endsWith('/v1')
      ? `${cleanBase}/chat/completions`
      : `${cleanBase}/v1/chat/completions`;

  const batchSize = 12;
  const allCodeLines: string[][] = [];

  for (let i = 0; i < lyrics.length; i += batchSize) {
    const batch = lyrics.slice(i, i + batchSize);
    const prompt = buildMetaphorPrompt(batch, langName);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey?.trim()) {
        headers.Authorization = `Bearer ${apiKey.trim()}`;
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.75,
          messages: [
            {
              role: 'system',
              content:
                'You are a creative coder who turns music lyrics into aesthetic, concise, valid code metaphors. Always return strict JSON.',
            },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (!res.ok) {
        return { items: null, reason: `OpenAI-compatible API HTTP ${res.status}` };
      }
      const data = (await res.json()) as OpenAiChatResponse;
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        return { items: null, reason: 'OpenAI-compatible API returned empty response' };
      }

      const parsedBatch = parseJsonItemsPayload(content, batch.length);
      if (!parsedBatch) {
        return { items: null, reason: `API (${model}) did not return valid JSON` };
      }
      allCodeLines.push(...parsedBatch);
    } catch (err) {
      return {
        items: null,
        reason: err instanceof Error ? `API error: ${err.message}` : 'OpenAI-compatible API unreachable',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { items: allCodeLines };
}

function selectHybridCommentIndices(lyrics: LyricLine[]): Set<number> {
  const selected = new Set<number>();
  if (lyrics.length < 2) {
    return selected;
  }

  let lastCommentIdx = -99;

  for (let i = 1; i < lyrics.length; i++) {
    const lyric = lyrics[i];
    const prev = lyrics[i - 1];
    const gapBefore = lyric.startSec - prev.endSec;
    const emphasis = detectEmphasis(lyric.text);
    const sinceLast = i - lastCommentIdx;

    if (sinceLast < 3) {
      continue;
    }

    const isSectionBreak = gapBefore >= 2.8;
    const canStartEarly = lyrics.length <= 3 || isSectionBreak;
    if (i < 2 && !canStartEarly) {
      continue;
    }

    if (isSectionBreak) {
      selected.add(i);
      lastCommentIdx = i;
      continue;
    }

    if ((emphasis === 'error' || emphasis === 'intense') && sinceLast >= 4) {
      selected.add(i);
      lastCommentIdx = i;
      continue;
    }

    if ((lastCommentIdx < 0 && i >= 4) || (lastCommentIdx >= 0 && sinceLast >= 5)) {
      selected.add(i);
      lastCommentIdx = i;
    }
  }

  if (selected.size === 0 && lyrics.length >= 3) {
    selected.add(Math.floor(lyrics.length / 2));
  }

  return selected;
}

async function runAiMetaphors(
  metaphorLyrics: LyricLine[],
  options: CodeifyOptions,
): Promise<{
  items: string[][] | null;
  engineUsed: 'ollama' | 'openai' | 'rule-based';
  engineLabel: string;
  fallbackReason?: string;
}> {
  const provider: AiProvider =
    options.disableAi || options.aiProvider === 'none'
      ? 'none'
      : options.aiProvider ?? (options.openaiBaseUrl ? 'openai' : 'ollama');

  if (provider === 'none') {
    return {
      items: null,
      engineUsed: 'rule-based',
      engineLabel: 'Rule-Based Engine',
      fallbackReason: 'AI disabled',
    };
  }

  if (provider === 'openai') {
    const endpoint = options.openaiBaseUrl?.trim() || 'https://api.openai.com/v1';
    const model = options.openaiModel?.trim() || 'gpt-4o-mini';
    const res = await generateMetaphorsWithOpenAi(
      metaphorLyrics,
      options.language,
      endpoint,
      options.openaiApiKey,
      model,
    );
    if (res.items) {
      return {
        items: res.items,
        engineUsed: 'openai',
        engineLabel: `API (${model})`,
      };
    }
    return {
      items: null,
      engineUsed: 'rule-based',
      engineLabel: 'Rule-Based Fallback',
      fallbackReason: res.reason ?? 'OpenAI-compatible API failed',
    };
  }

  const baseUrl = (options.ollamaUrl ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const check = await detectOllamaModel(baseUrl, options.ollamaModel);
  if (!check.ok) {
    return {
      items: null,
      engineUsed: 'rule-based',
      engineLabel: 'Rule-Based Fallback',
      fallbackReason: check.reason,
    };
  }

  const aiBatches = await generateMetaphorsWithOllama(
    metaphorLyrics,
    options.language,
    baseUrl,
    check.model,
  );
  if (aiBatches) {
    return {
      items: aiBatches,
      engineUsed: 'ollama',
      engineLabel: `Ollama (${check.model})`,
    };
  }
  return {
    items: null,
    engineUsed: 'rule-based',
    engineLabel: 'Rule-Based Fallback',
    fallbackReason: `Ollama (${check.model}) did not return valid JSON`,
  };
}

export async function codeifySingleCue(
  lyric: LyricLine,
  index: number,
  options: CodeifyOptions & { includeComment?: boolean; variantOffset?: number },
): Promise<{
  cue: RawCodeCue;
  engineUsed: CodeifyResult['engineUsed'];
  engineLabel: string;
  fallbackReason?: string;
}> {
  const { mode, language, visualStyle } = options;
  const commentPrefix = LANGUAGE_META[language].commentPrefix;
  const variantIdx = Math.max(0, index + (options.variantOffset ?? 0));

  if (mode === 'pure' || (mode === 'hybrid' && options.includeComment === false)) {
    return {
      cue: {
        id: index,
        startSec: lyric.startSec,
        endSec: lyric.endSec,
        originalLyric: lyric.text,
        codeLines: buildPureSyntaxLines(lyric, variantIdx, language, visualStyle),
        emphasis: detectEmphasis(lyric.text),
      },
      engineUsed: 'pure-syntax',
      engineLabel: 'Pure Syntax',
    };
  }

  const aiRes = await runAiMetaphors([lyric], options);
  const codeBody = aiRes.items?.[0] ?? buildRuleBasedMetaphor(lyric, variantIdx, language);
  const codeLines =
    mode === 'hybrid' ? [`${commentPrefix} ${lyric.text}`, ...codeBody] : codeBody;

  return {
    cue: {
      id: index,
      startSec: lyric.startSec,
      endSec: lyric.endSec,
      originalLyric: lyric.text,
      codeLines,
      emphasis: detectEmphasis(lyric.text),
    },
    engineUsed: aiRes.engineUsed,
    engineLabel: aiRes.engineLabel,
    fallbackReason: aiRes.fallbackReason,
  };
}

export async function codeifyLyrics(
  lyrics: LyricLine[],
  options: CodeifyOptions,
): Promise<CodeifyResult> {
  const { mode, language, visualStyle } = options;
  const commentPrefix = LANGUAGE_META[language].commentPrefix;

  if (mode === 'pure') {
    const cues: RawCodeCue[] = lyrics.map((lyric, idx) => ({
      id: idx,
      startSec: lyric.startSec,
      endSec: lyric.endSec,
      originalLyric: lyric.text,
      codeLines: buildPureSyntaxLines(lyric, idx, language, visualStyle),
      emphasis: detectEmphasis(lyric.text),
    }));
    return {
      cues,
      engineUsed: 'pure-syntax',
      engineLabel: 'Pure Syntax',
    };
  }

  const commentIndices =
    mode === 'hybrid' ? selectHybridCommentIndices(lyrics) : null;
  const metaphorIndices =
    mode === 'hybrid'
      ? Array.from(commentIndices!).sort((a, b) => a - b)
      : lyrics.map((_, idx) => idx);
  const metaphorLyrics = metaphorIndices.map((idx) => lyrics[idx]);

  const aiByIndex = new Map<number, string[]>();
  let aiOutcome: Awaited<ReturnType<typeof runAiMetaphors>> | null = null;

  if (metaphorLyrics.length > 0) {
    aiOutcome = await runAiMetaphors(metaphorLyrics, options);
    if (aiOutcome.items) {
      metaphorIndices.forEach((origIdx, batchPos) => {
        aiByIndex.set(origIdx, aiOutcome!.items![batchPos]);
      });
    }
  }

  const cues: RawCodeCue[] = lyrics.map((lyric, idx) => {
    let codeLines: string[];
    if (mode === 'hybrid' && !commentIndices!.has(idx)) {
      codeLines = buildPureSyntaxLines(lyric, idx, language, visualStyle);
    } else {
      const codeBody =
        aiByIndex.get(idx) ?? buildRuleBasedMetaphor(lyric, idx, language);
      codeLines =
        mode === 'hybrid'
          ? [`${commentPrefix} ${lyric.text}`, ...codeBody]
          : codeBody;
    }

    return {
      id: idx,
      startSec: lyric.startSec,
      endSec: lyric.endSec,
      originalLyric: lyric.text,
      codeLines,
      emphasis: detectEmphasis(lyric.text),
    };
  });

  if (metaphorLyrics.length === 0 || !aiOutcome) {
    return {
      cues,
      engineUsed: 'pure-syntax',
      engineLabel: 'Pure Syntax',
    };
  }

  return {
    cues,
    engineUsed: aiOutcome.engineUsed,
    engineLabel: aiOutcome.engineLabel,
    fallbackReason: aiOutcome.fallbackReason,
  };
}
