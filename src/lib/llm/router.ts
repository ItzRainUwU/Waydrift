export type LlmProviderName = 'gemini' | 'groq' | 'openrouter';
export type LlmTier = 'fast' | 'quality';

interface KeySlot {
  slotId: string;
  provider: LlmProviderName;
  key: string;
  keyLabel: string; // Safe redacted identifier, e.g. "gemini#1:gemini-3.5-flash-lite"
  model: string;
  cooldownUntil: number;
}

export interface LlmResult<T> {
  data: T | null;
  providerUsed: string;
  attempts: number;
  error?: string;
}

const DEFAULT_FAST_GEMINI_MODELS = [
  'gemini-3.5-flash-lite', // 500 RPD/key (~1s latency)
  'gemini-3.1-flash-lite', // 500 RPD/key (~1s latency)
  'gemini-3.8-flash', // 20 RPD/key
  'gemini-3.6-flash', // 20 RPD/key
  'gemini-4-hydrogen', // 20 RPD/key
  'gemini-helium', // 20 RPD/key
];

const DEFAULT_QUALITY_GEMINI_MODELS = [
  'gemini-3.5-flash-lite', // 500 RPD/key (~1s latency, reliable for live demos)
  'gemini-3.1-flash-lite', // 500 RPD/key (~1s latency)
  'gemini-3.8-flash', // 20 RPD/key fallback
  'gemini-3.6-flash', // 20 RPD/key fallback
  'gemini-4-hydrogen', // 20 RPD/key fallback
  'gemini-helium', // 20 RPD/key fallback
];

const cooldownMap = new Map<string, number>();
const keyCursorByModel = new Map<string, number>();

function parseEnvList(val?: string): string[] {
  if (!val) return [];
  return val
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getGeminiKeys(): string[] {
  return Array.from(
    new Set([
      ...parseEnvList(process.env.GEMINI_API_KEYS),
      ...parseEnvList(process.env.GEMINI_API_KEY),
    ])
  );
}

function getGeminiModelsForTier(tier: LlmTier): string[] {
  if (tier === 'fast') {
    const env = parseEnvList(process.env.GEMINI_FAST_MODELS || process.env.GEMINI_MODELS);
    return env.length > 0 ? env : DEFAULT_FAST_GEMINI_MODELS;
  }
  const env = parseEnvList(process.env.GEMINI_QUALITY_MODELS || process.env.GEMINI_MODELS);
  return env.length > 0 ? env : DEFAULT_QUALITY_GEMINI_MODELS;
}

/**
 * Builds an ordered failover chain that respects model priority tier FIRST,
 * while round-robin rotating across all configured keys WITHIN each model.
 * This ensures high-RPD Flash Lite models absorb volume cleanly without burning 20-RPD models,
 * and distributes load evenly across all 3 keys.
 */
function buildOrderedSlots(tier: LlmTier): KeySlot[] {
  const slots: KeySlot[] = [];

  const appendProviderSlots = (
    provider: LlmProviderName,
    keys: string[],
    models: string[]
  ) => {
    if (keys.length === 0) return;
    for (const model of models) {
      const cursorKey = `${provider}:${model}`;
      const startOffset = (keyCursorByModel.get(cursorKey) ?? 0) % keys.length;
      keyCursorByModel.set(cursorKey, startOffset + 1);

      for (let i = 0; i < keys.length; i++) {
        const keyIdx = (startOffset + i) % keys.length;
        const key = keys[keyIdx];
        const slotId = `${provider}:${keyIdx}:${model}`;
        slots.push({
          slotId,
          provider,
          key,
          keyLabel: `${provider}#${keyIdx + 1}:${model}`,
          model,
          cooldownUntil: cooldownMap.get(slotId) ?? 0,
        });
      }
    }
  };

  // 1. Primary: Google Gemini (RPD-tiered)
  appendProviderSlots('gemini', getGeminiKeys(), getGeminiModelsForTier(tier));

  // 2. Optional Groq failover
  const groqKeys = parseEnvList(process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY);
  const groqModels = parseEnvList(process.env.GROQ_MODELS);
  appendProviderSlots(
    'groq',
    groqKeys,
    groqModels.length > 0 ? groqModels : ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
  );

  // 3. Optional OpenRouter failover
  const orKeys = parseEnvList(process.env.OPENROUTER_API_KEYS || process.env.OPENROUTER_API_KEY);
  const orModels = parseEnvList(process.env.OPENROUTER_MODELS);
  appendProviderSlots(
    'openrouter',
    orKeys,
    orModels.length > 0
      ? orModels
      : ['google/gemini-2.0-flash-exp:free', 'meta-llama/llama-3.3-70b-instruct:free']
  );

  return slots;
}

export function getRouterHealthSummary() {
  const geminiKeys = getGeminiKeys();
  const fastModels = getGeminiModelsForTier('fast');
  const qualityModels = getGeminiModelsForTier('quality');
  const allGeminiModels = Array.from(new Set([...fastModels, ...qualityModels]));
  const now = Date.now();

  let readyGeminiSlots = 0;
  const totalGeminiSlots = geminiKeys.length * allGeminiModels.length;
  for (const model of allGeminiModels) {
    for (let i = 0; i < geminiKeys.length; i++) {
      if ((cooldownMap.get(`gemini:${i}:${model}`) ?? 0) <= now) {
        readyGeminiSlots += 1;
      }
    }
  }

  return {
    configured: totalGeminiSlots > 0,
    geminiKeyCount: geminiKeys.length,
    totalSlots: totalGeminiSlots,
    readySlots: readyGeminiSlots,
    fastTierModels: fastModels,
    qualityTierModels: qualityModels,
    deterministicFallbackAvailable: true,
  };
}

function extractJsonBlock(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function callGemini(
  slot: KeySlot,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model)}:generateContent?key=${encodeURIComponent(slot.key)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err: Error & { status?: number } = new Error(`Gemini HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini returned empty response');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiCompatible(
  endpoint: string,
  slot: KeySlot,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number,
  extraHeaders: Record<string, string> = {}
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${slot.key}`,
        ...extraHeaders,
      },
      body: JSON.stringify({
        model: slot.model,
        temperature: 0.35,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err: Error & { status?: number } = new Error(`${slot.provider} HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content;
    if (!text) throw new Error(`${slot.provider} returned empty response`);
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Multi-provider, multi-key, RPD-tiered JSON generation with per-model round-robin
 * and automatic 429/503 cooldown failover.
 */
export async function generateStructuredJson<T>(
  systemPrompt: string,
  userPrompt: string,
  options: { tier?: LlmTier; timeoutMs?: number; maxAttempts?: number } = {}
): Promise<LlmResult<T>> {
  const tier = options.tier ?? 'fast';
  const allSlots = buildOrderedSlots(tier);
  if (allSlots.length === 0) {
    return {
      data: null,
      providerUsed: 'deterministic',
      attempts: 0,
      error: 'No LLM API keys configured; using live deterministic planner.',
    };
  }

  const now = Date.now();
  const ready = allSlots.filter((s) => s.cooldownUntil <= now);
  const ordered = ready.length > 0 ? ready : allSlots;

  const maxAttempts = Math.min(options.maxAttempts ?? 6, ordered.length);
  const timeoutMs = options.timeoutMs ?? 9000;
  let lastError = '';

  const skippedModels = new Set<string>();
  let attempts = 0;

  for (let i = 0; i < ordered.length && attempts < maxAttempts; i++) {
    const slot = ordered[i];
    if (skippedModels.has(`${slot.provider}:${slot.model}`)) continue;
    attempts += 1;

    try {
      let rawText = '';
      if (slot.provider === 'gemini') {
        rawText = await callGemini(slot, systemPrompt, userPrompt, timeoutMs);
      } else if (slot.provider === 'groq') {
        rawText = await callOpenAiCompatible(
          'https://api.groq.com/openai/v1/chat/completions',
          slot,
          systemPrompt,
          userPrompt,
          timeoutMs
        );
      } else {
        rawText = await callOpenAiCompatible(
          'https://openrouter.ai/api/v1/chat/completions',
          slot,
          systemPrompt,
          userPrompt,
          timeoutMs,
          { 'HTTP-Referer': 'https://waydrift.app', 'X-Title': 'Waydrift' }
        );
      }

      const parsed = JSON.parse(extractJsonBlock(rawText)) as T;
      return {
        data: parsed,
        providerUsed: slot.keyLabel,
        attempts,
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const isAbort = (err as Error)?.name === 'AbortError';
      lastError = err instanceof Error ? err.message : 'Unknown LLM error';
      if (status === 429) {
        // Per-key+model RPD/RPM cooldown (5 min) — immediately tries next key on same model!
        cooldownMap.set(slot.slotId, Date.now() + 5 * 60_000);
      } else if (status === 404 || status === 400) {
        cooldownMap.set(slot.slotId, Date.now() + 30 * 60_000);
        skippedModels.add(`${slot.provider}:${slot.model}`);
      } else if (isAbort || (status && status >= 500)) {
        // Model-wide overload/timeout — skip remaining keys on this model for this request
        cooldownMap.set(slot.slotId, Date.now() + 45_000);
        skippedModels.add(`${slot.provider}:${slot.model}`);
      }
    }
  }

  return {
    data: null,
    providerUsed: 'deterministic-fallback',
    attempts,
    error: lastError,
  };
}
