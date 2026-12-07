import { LANGUAGE_META } from './themes.js';
import type {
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
  ollamaUrl?: string;
  ollamaModel?: string;
  disableAi?: boolean;
}

export interface CodeifyResult {
  cues: RawCodeCue[];
  engineUsed: 'pure-syntax' | 'ollama' | 'rule-based';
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

function extractKeywordIdentifier(text: string): string {
  const stopWords = new Set([
    'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'just', 'like',
    'what', 'when', 'your', 'you', 'are', 'was', 'were', 'not', 'but', 'all',
    'aku', 'kamu', 'yang', 'dan', 'ini', 'itu', 'ada', 'tak', 'tidak', 'dari',
    'untuk', 'pada', 'dengan', 'kita', 'akan', 'sudah', 'bisa', 'jadi', 'saja',
  ]);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const picked = words[0] ?? 'moment';
  return picked.replace(/^[0-9]+/, '') || 'moment';
}

function buildPureSyntaxLines(
  lyric: LyricLine,
  index: number,
  language: CodeLanguage,
  visualStyle: VisualStyle,
): string[] {
  const escaped = escapeStr(lyric.text);
  const emphasis = detectEmphasis(lyric.text);
  const kw = extractKeywordIdentifier(lyric.text);

  if (visualStyle === 'terminal' || language === 'bash') {
    if (emphasis === 'error') {
      return [`ERR! "${escaped}"`];
    }
    const termPatterns: string[][] = [
      [`$ echo "${escaped}"`],
      [`> "${escaped}"`],
      [`$ printf "%s\\n" "${escaped}"`],
      [`$ log "${escaped}"`],
      [`$ git commit -m "${escaped}"`],
      [`$ ${kw}="${escaped}"`],
    ];
    return termPatterns[index % termPatterns.length];
  }

  switch (language) {
    case 'ts': {
      if (emphasis === 'error') {
        const errPatterns: string[][] = [
          [`throw new Error("${escaped}");`],
          [`console.error("${escaped}");`],
          [`try { moveOn(); } catch {`, `  log("${escaped}");`, `}`],
        ];
        return errPatterns[index % errPatterns.length];
      }
      const tsPatterns: string[][] = [
        [`const ${kw} = "${escaped}";`],
        [`await sing("${escaped}");`],
        [`if (heart.active) {`, `  emit("${escaped}");`, `}`],
        [`return "${escaped}";`],
        [`memory.push("${escaped}");`],
        [`while (playing) {`, `  yield "${escaped}";`, `}`],
        [`export const line_${index + 1} = "${escaped}";`],
        [`console.info("${escaped}");`],
      ];
      return tsPatterns[index % tsPatterns.length];
    }
    case 'py': {
      if (emphasis === 'error') {
        return [`raise HeartError("${escaped}")`];
      }
      const pyPatterns: string[][] = [
        [`${kw} = "${escaped}"`],
        [`await sing("${escaped}")`],
        [`if heart.beats:`, `    echo("${escaped}")`],
        [`yield "${escaped}"`],
        [`memory.append("${escaped}")`],
        [`return "${escaped}"`],
        [`print("${escaped}")`],
      ];
      return pyPatterns[index % pyPatterns.length];
    }
    case 'cpp': {
      if (emphasis === 'error') return [`throw std::runtime_error("${escaped}");`];
      const cppPatterns: string[][] = [
        [`std::string ${kw} = "${escaped}";`],
        [`std::cout << "${escaped}" << "\\n";`],
        [`if (alive) { emit("${escaped}"); }`],
        [`memory.push_back("${escaped}");`],
        [`co_yield "${escaped}";`],
      ];
      return cppPatterns[index % cppPatterns.length];
    }
    case 'rust': {
      if (emphasis === 'error') return [`Err("${escaped}")?;`];
      const rustPatterns: string[][] = [
        [`let ${kw} = "${escaped}";`],
        [`println!("${escaped}");`],
        [`heart.send("${escaped}").ok();`],
        [`if playing { emit("${escaped}"); }`],
        [`Some("${escaped}")`],
      ];
      return rustPatterns[index % rustPatterns.length];
    }
    case 'go': {
      if (emphasis === 'error') return [`return errors.New("${escaped}")`];
      const goPatterns: string[][] = [
        [`${kw} := "${escaped}"`],
        [`fmt.Println("${escaped}")`],
        [`heart <- "${escaped}"`],
        [`go emit("${escaped}")`],
        [`log.Printf("${escaped}")`],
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
  const escaped = escapeStr(lyric.text);
  const shortText =
    escaped.length > 36 ? `${escaped.slice(0, 33)}...` : escaped;
  const kw = extractKeywordIdentifier(lyric.text);

  const isWaiting = /(wait|stay|here|still|tunggu|menunggu|bertahan|sini|masih)/.test(lower);
  const isGone = /(gone|leave|left|away|bye|goodbye|fade|pergi|jauh|tinggal|hilang|usai|selesai)/.test(lower);
  const isMemory = /(miss|remember|memory|forget|past|kangen|rindu|ingat|kenangan|lupa|dulu)/.test(lower);
  const isHurt = /(hurt|pain|broken|cry|tears|sorry|fail|sakit|luka|patah|hancur|tangis|nangis|maaf|salah)/.test(lower);
  const isForever = /(forever|always|never|eternal|selamanya|selalu|takkan|jangan|abadi)/.test(lower);
  const isLove = /(love|heart|soul|feel|hold|cinta|sayang|hati|rasa|peluk|genggam)/.test(lower);
  const isNight = /(night|dream|sleep|dark|star|moon|time|malam|mimpi|tidur|gelap|bintang|waktu)/.test(lower);

  if (language === 'py') {
    if (isHurt) return [`try:`, `    heal("${shortText}")`, `except HeartError: pass`];
    if (isGone) return [`if you.status == "gone":`, `    connection.close()`];
    if (isWaiting) return [`while still_here:`, `    await wait_for(you)`];
    if (isMemory) return [`memory.recall("${kw}")  # readonly`];
    if (isForever) return [`while True:`, `    keep("${kw}")`];
    if (isLove) return [`heart.emit("${kw}", target=you)`];
    if (isNight) return [`await dream_about("${kw}", hour=3)`];
    const pyFallbacks = [
      [`state["${kw}"] = True`],
      [`yield feel("${shortText}")`],
      [`assert "${kw}" in heart`],
    ];
    return pyFallbacks[index % pyFallbacks.length];
  }

  if (language === 'cpp') {
    if (isHurt) return [`throw HeartbreakError("${shortText}");`];
    if (isGone) return [`if (you == nullptr) return;`];
    if (isWaiting) return [`while (waiting) { std::this_thread::yield(); }`];
    if (isMemory) return [`auto mem = cache.find("${kw}");`];
    if (isForever) return [`for (;;) { hold_on("${kw}"); }`];
    if (isLove) return [`heart.push_back("${kw}");`];
    if (isNight) return [`night::dream("${kw}");`];
    return [`std::optional<Feeling> ${kw} = true;`];
  }

  if (language === 'rust') {
    if (isHurt) return [`Err("${shortText}")?;`];
    if (isGone) return [`drop(us); // moved away`];
    if (isWaiting) return [`loop { if let Some(u) = wait().await { break; } }`];
    if (isMemory) return [`let _ = memory.borrow("${kw}");`];
    if (isForever) return [`const PROMISE: &str = "${kw}";`];
    if (isLove) return [`heart.send(Signal::Love("${kw}")).ok();`];
    if (isNight) return [`sleep_until(midnight("${kw}")).await;`];
    return [`let ${kw} = Some("${shortText}");`];
  }

  if (language === 'go') {
    if (isHurt) return [`return errors.New("${shortText}")`];
    if (isGone) return [`close(usCh) // disconnected`];
    if (isWaiting) return [`for range waiting { <-youCh }`];
    if (isMemory) return [`mem := recall("${kw}")`];
    if (isForever) return [`for { keepAlive("${kw}") }`];
    if (isLove) return [`heart <- "${kw}"`];
    if (isNight) return [`go dream("${kw}")`];
    return [`log.Printf("${kw}: %s", "${shortText}")`];
  }

  if (language === 'bash') {
    if (isHurt) return [`git revert --hard us # ${shortText}`];
    if (isGone) return [`ping -c 1 you.local || echo "unreachable"`];
    if (isWaiting) return [`until [ -f ./you ]; do sleep 1; done`];
    if (isMemory) return [`grep -rn "${kw}" ~/.memories/`];
    if (isForever) return [`while true; do echo "${kw}"; done`];
    if (isLove) return [`export HEART="${kw}"`];
    if (isNight) return [`at 03:00 <<< "dream ${kw}"`];
    return [`echo "${shortText}" >> ~/journal.log`];
  }

  if (isHurt) {
    return [`try { moveOn(); }`, `catch (err) { throw new PainError("${kw}"); }`];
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
    return [`while (true) {`, `  holdOn("${kw}");`, `}`];
  }
  if (isLove) {
    return [`heart.emit("love", { target: "${kw}" });`];
  }
  if (isNight) {
    return [`setTimeout(() => dreamOf("${kw}"), 0x0300);`];
  }

  const tsFallbacks = [
    [`const ${kw} = await feel("${shortText}");`],
    [`if (heart.has("${kw}")) pulse();`],
    [`yield { mood: "${kw}", echo: true };`],
    [`state.commit("${kw}");`],
  ];
  return tsFallbacks[index % tsFallbacks.length];
}

interface OllamaTagsResponse {
  models?: Array<{ name: string }>;
}

interface OllamaChatResponse {
  message?: { content?: string };
}

async function detectOllamaModel(
  baseUrl: string,
  preferredModel?: string,
): Promise<{ ok: true; model: string } | { ok: false; reason: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      return { ok: false, reason: `Ollama HTTP ${res.status}` };
    }
    const data = (await res.json()) as OllamaTagsResponse;
    const models = (data.models ?? []).map((m) => m.name);
    if (models.length === 0) {
      return {
        ok: false,
        reason: 'Ollama is running but no models are pulled (e.g. ollama pull qwen2.5:3b)',
      };
    }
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
  } catch {
    return { ok: false, reason: 'Ollama server is not running' };
  } finally {
    clearTimeout(timer);
  }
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
    const numbered = batch.map((l, idx) => `${idx}: ${l.text}`).join('\n');

    const prompt = [
      `Convert each song lyric line into 1 to 2 short, poetic, syntactically valid ${langName} code lines that express the emotional meaning as a coding metaphor.`,
      `Rules:`,
      `- Output ONLY valid JSON: {"items": [["line1"], ["line1", "line2"], ...]} with EXACTLY ${batch.length} items matching input order.`,
      `- Keep each code line concise (max 48 characters) so it looks crisp on a 9:16 mobile screen.`,
      `- No markdown fences, no explanations, no comments (comments are added separately).`,
      ``,
      `Lyrics:`,
      numbered,
    ].join('\n');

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

      const parsed = JSON.parse(content) as { items?: unknown };
      if (!Array.isArray(parsed.items) || parsed.items.length !== batch.length) {
        return null;
      }

      for (const item of parsed.items) {
        if (typeof item === 'string') {
          allCodeLines.push(item.split('\n').map((s) => s.trimEnd()).filter(Boolean).slice(0, 3));
        } else if (Array.isArray(item)) {
          const lines = item
            .map((s) => String(s).trimEnd())
            .filter(Boolean)
            .slice(0, 3);
          allCodeLines.push(lines.length > 0 ? lines : ['// ...']);
        } else {
          return null;
        }
      }
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return allCodeLines;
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

  const baseUrl = (options.ollamaUrl ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const aiByIndex = new Map<number, string[]>();
  let usedModel: string | undefined;
  let fallbackReason: string | undefined;

  if (metaphorLyrics.length > 0) {
    if (!options.disableAi) {
      const check = await detectOllamaModel(baseUrl, options.ollamaModel);
      if (check.ok) {
        usedModel = check.model;
        const aiBatches = await generateMetaphorsWithOllama(
          metaphorLyrics,
          language,
          baseUrl,
          check.model,
        );
        if (aiBatches) {
          metaphorIndices.forEach((origIdx, batchPos) => {
            aiByIndex.set(origIdx, aiBatches[batchPos]);
          });
        } else {
          fallbackReason = `Ollama (${check.model}) did not return valid JSON`;
        }
      } else {
        fallbackReason = check.reason;
      }
    } else {
      fallbackReason = 'AI disabled (--no-ai)';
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

  if (metaphorLyrics.length === 0) {
    return {
      cues,
      engineUsed: 'pure-syntax',
      engineLabel: 'Pure Syntax',
    };
  }

  if (aiByIndex.size > 0 && usedModel) {
    return {
      cues,
      engineUsed: 'ollama',
      engineLabel: `Ollama (${usedModel})`,
    };
  }

  return {
    cues,
    engineUsed: 'rule-based',
    engineLabel: 'Rule-Based Fallback',
    fallbackReason,
  };
}
