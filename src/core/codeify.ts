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
