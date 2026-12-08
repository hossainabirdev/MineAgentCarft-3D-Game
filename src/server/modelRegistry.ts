import { ThinkingLevel, type GoogleGenAI } from '@google/genai';
import {
  MODEL_OPTIONS,
  type ModelOption,
  type ModelPreference,
  type ModelsApiResponse,
} from '../types/game.ts';

export const MODEL_NAME = 'gemini-4-hydrogen';
export const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const OPEN_WEIGHT_FAST = 'gemma-4-26b-a4b-it';
export const OPEN_WEIGHT_SMART = 'gemma-4-31b-it';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';

export const DEFAULT_GROQ_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
] as const;

export const OPENROUTER_FREE_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
] as const;

export interface ApiKeyOverrides {
  geminiKey?: string;
  groqKey?: string;
  openRouterKey?: string;
}

export interface ModelHealthEntry {
  status: 'working' | 'rate_limited' | 'failed';
  reason?: string;
  checkedAt: number;
  maxSafeOutputTokens?: number;
}

const modelCooldownUntil = new Map<string, number>();
const modelHealthMap = new Map<string, ModelHealthEntry>();
const permanentlyUnsupportedModels = new Set<string>();
let openRouterDailyExhaustedUntil = 0;
let discoveredGroqModels: string[] = [];
let cachedModelsSnapshot: ModelsApiResponse | null = null;
let inFlightDiscoveryPromise: Promise<ModelsApiResponse> | null = null;
let lastKeyFingerprint = '';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeGetEnv(name: string): string {
  try {
    if (typeof process !== 'undefined' && process.env) {
      return (process.env[name] || '').trim();
    }
  } catch {
    // ignore in strict browser sandboxes
  }
  return '';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function computeKeyFingerprint(g: string, q: string, o: string): string {
  const tag = (v: string) => (v ? `${v.length}:${v.slice(0, 4)}:${v.slice(-4)}` : '0');
  return `${tag(g)}|${tag(q)}|${tag(o)}`;
}

export function resetModelRegistryCache(): void {
  modelCooldownUntil.clear();
  modelHealthMap.clear();
  permanentlyUnsupportedModels.clear();
  openRouterDailyExhaustedUntil = 0;
  discoveredGroqModels = [];
  cachedModelsSnapshot = null;
  inFlightDiscoveryPromise = null;
}

export function getDiscoveredGroqModels(): string[] {
  return discoveredGroqModels.length > 0 ? discoveredGroqModels : [...DEFAULT_GROQ_MODELS];
}

export function getModelMaxSafeOutputTokens(keyId: string): number | undefined {
  return modelHealthMap.get(keyId)?.maxSafeOutputTokens;
}

export function setModelMaxSafeOutputTokens(keyId: string, cap: number): void {
  const prev = modelHealthMap.get(keyId);
  modelHealthMap.set(keyId, {
    status: prev?.status ?? 'working',
    reason: prev?.reason,
    checkedAt: Date.now(),
    maxSafeOutputTokens: cap,
  });
}

export function isModelWorking(keyId: string): boolean {
  return modelHealthMap.get(keyId)?.status === 'working';
}

export function isModelPermanentlyUnsupported(keyId: string): boolean {
  return permanentlyUnsupportedModels.has(keyId);
}

export function canonicalModelKey(id: string): string {
  const withoutPrefix = id.replace(/^(?:groq:|or:|hf:)/i, '');
  const withoutFree = withoutPrefix.replace(/:free$/i, '');
  const baseSlug = withoutFree.includes('/') ? withoutFree.split('/').pop()! : withoutFree;
  return baseSlug.toLowerCase().trim();
}

export function recordModelSuccess(keyId: string): void {
  const prev = modelHealthMap.get(keyId);
  modelHealthMap.set(keyId, {
    status: 'working',
    checkedAt: Date.now(),
    maxSafeOutputTokens: prev?.maxSafeOutputTokens,
  });
  modelCooldownUntil.delete(keyId);
  permanentlyUnsupportedModels.delete(keyId);
  if (prev && prev.status !== 'working') {
    cachedModelsSnapshot = null;
  }
}

export function recordModelFailure(keyId: string, errMsg: string, status?: number): void {
  const permanent =
    status === 404 ||
    status === 401 ||
    status === 403 ||
    /does not exist|not found|model_not_found|decommissioned|not enabled|not supported/i.test(
      errMsg
    );

  const otpmMatch = errMsg.match(/(?:\(OTPM\)|OTPM)[^0-9]{0,24}Limit\s*(\d+)/i);
  if (otpmMatch) {
    const otpmLimit = Number(otpmMatch[1]);
    if (Number.isFinite(otpmLimit) && otpmLimit >= 300) {
      const prev = modelHealthMap.get(keyId);
      modelHealthMap.set(keyId, {
        status: prev?.status ?? 'rate_limited',
        reason: errMsg.slice(0, 140),
        checkedAt: Date.now(),
        maxSafeOutputTokens: Math.max(300, Math.min(820, otpmLimit - 180)),
      });
    }
  }

  if (permanent) {
    permanentlyUnsupportedModels.add(keyId);
    modelHealthMap.set(keyId, {
      status: 'failed',
      reason: errMsg.slice(0, 140),
      checkedAt: Date.now(),
    });
    cachedModelsSnapshot = null;
    return;
  }

  if (/free-models-per-day|PerDay|per-day|daily/i.test(errMsg)) {
    const until = Date.now() + 10 * 60 * 1000;
    if (keyId.startsWith('openrouter:') && /free-models-per-day/i.test(errMsg)) {
      openRouterDailyExhaustedUntil = until;
      for (const m of OPENROUTER_FREE_MODELS) {
        modelHealthMap.set(`openrouter:${m}`, {
          status: 'rate_limited',
          reason: 'OpenRouter daily free cap reached',
          checkedAt: Date.now(),
        });
      }
      cachedModelsSnapshot = null;
    }
    return;
  }

  modelHealthMap.set(keyId, {
    status: status === 429 || status === 503 ? 'rate_limited' : 'failed',
    reason: errMsg.slice(0, 140),
    checkedAt: Date.now(),
    maxSafeOutputTokens: modelHealthMap.get(keyId)?.maxSafeOutputTokens,
  });
}

export function isModelCooledDown(model: string): boolean {
  if (permanentlyUnsupportedModels.has(model)) return true;
  if (model.startsWith('openrouter:') && Date.now() < openRouterDailyExhaustedUntil) return true;
  const until = modelCooldownUntil.get(model) ?? 0;
  return Date.now() < until;
}

export function isHardDisabledModel(model: string): boolean {
  if (permanentlyUnsupportedModels.has(model)) return true;
  if (model.startsWith('openrouter:') && Date.now() < openRouterDailyExhaustedUntil) return true;
  return false;
}

export function getCooldownRemainingSec(model: string): number {
  const until = modelCooldownUntil.get(model) ?? 0;
  return Math.max(1, Math.ceil((until - Date.now()) / 1000));
}

export function markModelCooldown(model: string, errMsg: string, status?: number): void {
  recordModelFailure(model, errMsg, status);
  if (permanentlyUnsupportedModels.has(model)) return;
  if (/PerDay|per-day|daily/i.test(errMsg)) {
    const until = Date.now() + 10 * 60 * 1000;
    modelCooldownUntil.set(model, until);
    if (model.startsWith('openrouter:') && /free-models-per-day/i.test(errMsg)) {
      openRouterDailyExhaustedUntil = until;
      for (const m of OPENROUTER_FREE_MODELS) {
        modelCooldownUntil.set(`openrouter:${m}`, until);
      }
    }
    return;
  }
  if (status === 503 || /503|UNAVAILABLE|high demand/i.test(errMsg)) {
    modelCooldownUntil.set(model, Date.now() + 15 * 1000);
    return;
  }
  const match = errMsg.match(
    /retry(?:\s+in|\s*Delay"?:\s*")\s*(\d+(?:\.\d+)?)\s*s|try again in\s*(\d+(?:\.\d+)?)\s*(ms|s)\b/i
  );
  let secs = 16;
  if (match) {
    if (match[1]) {
      secs = Math.ceil(Number(match[1])) + 2;
    } else if (match[2]) {
      secs =
        match[3]?.toLowerCase() === 'ms'
          ? Math.ceil(Number(match[2]) / 1000) + 1
          : Math.ceil(Number(match[2])) + 2;
    }
  }
  modelCooldownUntil.set(model, Date.now() + Math.min(60, Math.max(3, secs)) * 1000);
}

export function toCompactOpenAiSchema(node: unknown, depth = 0): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => toCompactOpenAiSchema(item, depth + 1));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }
  const obj = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const isLargeEnum = Array.isArray(obj.enum) && obj.enum.length > 10;
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'enum' && isLargeEnum) {
      continue;
    }
    if (k === 'description' && depth >= 1) {
      continue;
    }
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else {
      out[k] = toCompactOpenAiSchema(v, depth + 1);
    }
  }
  return out;
}

const GROQ_RANK_PATTERNS: Array<{ re: RegExp; rank: number; tier: string; desc: string }> = [
  {
    re: /^openai\/gpt-oss-120b$/i,
    rank: 100,
    tier: 'Tier S+',
    desc: '120B flagship reasoning & builder on Groq LPU',
  },
  {
    re: /llama-4-maverick/i,
    rank: 95,
    tier: 'Tier S+',
    desc: 'Llama 4 Maverick high-speed builder on Groq',
  },
  {
    re: /llama-4-scout/i,
    rank: 90,
    tier: 'Tier S',
    desc: 'Llama 4 Scout fast spatial model on Groq',
  },
  {
    re: /^qwen\/qwen3\.8-27b$/i,
    rank: 86,
    tier: 'Tier S',
    desc: 'Qwen 3.8 27B spatial & creative model on Groq',
  },
  {
    re: /qwen3-32b|qwen-qwq/i,
    rank: 84,
    tier: 'Tier S',
    desc: 'Qwen reasoning & tool model on Groq',
  },
  {
    re: /kimi-k2/i,
    rank: 82,
    tier: 'Tier S',
    desc: 'Kimi K2 fast tool-calling model on Groq',
  },
  {
    re: /^openai\/gpt-oss-20b$/i,
    rank: 80,
    tier: 'Tier A+',
    desc: 'Instant 20B reasoning & tool execution on Groq',
  },
  {
    re: /llama-3\.3-70b/i,
    rank: 75,
    tier: 'Tier A+',
    desc: 'Llama 3.3 70B multilingual model on Groq',
  },
  {
    re: /llama-3\.1-8b/i,
    rank: 65,
    tier: 'Tier A',
    desc: 'Ultra-low-latency Llama 3.1 8B model on Groq',
  },
];

function isNonChatGroqModel(id: string): boolean {
  return /whisper|orpheus|prompt-guard|safeguard|tts|audio|embed|moderation|playai|allam-2/i.test(
    id
  );
}

function formatGroqDisplayName(slug: string): {
  label: string;
  shortLabel: string;
  tier: string;
  description: string;
} {
  const match = GROQ_RANK_PATTERNS.find((p) => p.re.test(slug));
  const rawName = slug.split('/').pop() ?? slug;
  const cleanName = rawName
    .replace(/^gpt-oss-/i, 'GPT-OSS ')
    .replace(/^qwen3\.8-27b$/i, 'Qwen 3.8 27B')
    .replace(/^qwen3-32b$/i, 'Qwen 3 32B')
    .replace(/^llama-4-/i, 'Llama 4 ')
    .replace(/^llama-3\.3-/i, 'Llama 3.3 ')
    .replace(/^llama-3\.1-/i, 'Llama 3.1 ')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b120b\b/gi, '120B')
    .replace(/\b70b\b/gi, '70B')
    .replace(/\b32b\b/gi, '32B')
    .replace(/\b27b\b/gi, '27B')
    .replace(/\b20b\b/gi, '20B')
    .replace(/\b8b\b/gi, '8B');
  return {
    label: `${cleanName} (Groq)`,
    shortLabel: `${cleanName} (Groq)`,
    tier: match?.tier ?? 'Tier A',
    description: match?.desc ?? `Live Groq LPU chat & tool model (${slug})`,
  };
}

async function probeOpenAiSingleModel(params: {
  url: string;
  apiKey: string;
  modelId: string;
  provider: 'groq' | 'openrouter';
}): Promise<{ ok: boolean; status: number; errMsg: string }> {
  try {
    const isBrowser = typeof window !== 'undefined';
    const headers: Record<string, string> = {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    };
    if (params.provider === 'openrouter') {
      if (!isBrowser) {
        headers['HTTP-Referer'] = 'https://mineai.world';
      }
      headers['X-Title'] = 'MineAI World';
    }
    const tokenPayload =
      params.provider === 'groq' ? { max_completion_tokens: 12 } : { max_tokens: 12 };
    const res = await fetchWithTimeout(
      params.url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: params.modelId,
          messages: [{ role: 'user', content: 'ok' }],
          ...tokenPayload,
        }),
      },
      4800
    );
    const raw = await res.text();
    let msg = raw.slice(0, 220);
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // non-json
    }
    if (res.ok) {
      return { ok: true, status: res.status, errMsg: '' };
    }
    return { ok: false, status: res.status, errMsg: msg };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 504,
      errMsg: err instanceof Error ? err.message : 'Network error',
    };
  }
}

async function probeGoogleSingleModel(
  ai: GoogleGenAI,
  modelId: string
): Promise<{ ok: boolean; status: number; errMsg: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const isGemini4 = modelId.startsWith('gemini-4');
    const isGemini31 = modelId.startsWith('gemini-3');
    const probeCall = ai.models.generateContent({
      model: modelId,
      contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
      config: {
        maxOutputTokens: isGemini4 ? 96 : 16,
        ...(isGemini4
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : isGemini31
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
          : {}),
      },
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error('Google AI probe timed out') as Error & { status?: number };
        err.status = 504;
        reject(err);
      }, 6500);
    });
    await Promise.race([probeCall, timeoutPromise]);
    return { ok: true, status: 200, errMsg: '' };
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    const status = typeof e?.status === 'number' && e.status >= 400 ? e.status : 500;
    let msg = e?.message ?? 'Google AI probe error';
    try {
      const parsed = JSON.parse(msg);
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // plain string
    }
    return { ok: false, status, errMsg: msg };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function discoverAndFilterModels(
  forceRefresh: boolean,
  getAiClient: (overrideKey?: string) => GoogleGenAI,
  keyOverrides?: ApiKeyOverrides
): Promise<ModelsApiResponse> {
  const groqKey = keyOverrides !== undefined ? (keyOverrides.groqKey || '').trim() : safeGetEnv('GROQ_API_KEY');
  const geminiKey =
    keyOverrides !== undefined ? (keyOverrides.geminiKey || '').trim() : safeGetEnv('GEMINI_API_KEY');
  const openRouterKey =
    keyOverrides !== undefined
      ? (keyOverrides.openRouterKey || '').trim()
      : safeGetEnv('OPENROUTER_API_KEY');

  const keyFp = computeKeyFingerprint(geminiKey, groqKey, openRouterKey);
  const keysChanged = keyFp !== lastKeyFingerprint;
  if (keysChanged) {
    resetModelRegistryCache();
    lastKeyFingerprint = keyFp;
  }

  const CACHE_TTL_MS = 3 * 60 * 1000;
  if (
    !forceRefresh &&
    !keysChanged &&
    cachedModelsSnapshot &&
    Date.now() - cachedModelsSnapshot.checkedAt < CACHE_TTL_MS
  ) {
    return cachedModelsSnapshot;
  }
  if (inFlightDiscoveryPromise && !forceRefresh && !keysChanged) {
    return inFlightDiscoveryPromise;
  }

  const runDiscovery = async (): Promise<ModelsApiResponse> => {
    const hasGroq = Boolean(groqKey);
    const hasGemini = Boolean(geminiKey);
    const hasOpenRouter = Boolean(openRouterKey);

    const seenCanonical = new Set<string>();
    const seenShortLabels = new Set<string>();
    const cloudModels: ModelOption[] = [];

    const addUniqueModel = (opt: ModelOption): boolean => {
      const cKey = canonicalModelKey(opt.id);
      const sKey = opt.shortLabel
        .toLowerCase()
        .replace(/\s*\((?:groq|or)\)\s*$/i, '')
        .trim();
      if (seenCanonical.has(cKey) || seenShortLabels.has(sKey)) {
        return false;
      }
      seenCanonical.add(cKey);
      seenShortLabels.add(sKey);
      cloudModels.push(opt);
      return true;
    };

    // 1. Google Cloud (GEMINI_API_KEY)
    let googleWorking = 0;
    let googleNote: string | undefined;
    if (hasGemini) {
      const ai = getAiClient(geminiKey);
      const googleSpecs: Array<{
        id: ModelPreference;
        label: string;
        shortLabel: string;
        tier: string;
        description: string;
      }> = [
        {
          id: 'gemini-2.5-flash',
          label: 'Gemini 2.5 Flash (Google · Fast & Vision)',
          shortLabel: 'Gemini 2.5 Flash',
          tier: 'Tier S',
          description: 'Fast public Google Gemini model with multimodal vision & multi-step builds',
        },
        {
          id: 'gemini-3.1-flash-lite',
          label: 'Gemini 3.1 Flash Lite (Google · Default Fast)',
          shortLabel: 'Gemini 3.1 Flash',
          tier: 'Tier S',
          description: 'Default fast Google Gemini 3.1 Flash model with reliable vision & multi-step world builds',
        },
        {
          id: 'gemini-4-hydrogen',
          label: 'Gemini 4 Hydrogen (Google · Flagship)',
          shortLabel: 'Gemini 4 Hydrogen',
          tier: 'Tier S+',
          description: 'Flagship Google Gemini reasoning & multi-step builder',
        },
        {
          id: 'gemini-2.5-pro',
          label: 'Gemini 2.5 Pro (Google · Deep Architect)',
          shortLabel: 'Gemini 2.5 Pro',
          tier: 'Tier S+',
          description: 'High-precision Google Gemini Pro model for massive architecture & spatial logic',
        },
        {
          id: 'gemma-4-31b-it',
          label: 'Gemma 4 31B (Google · Open-Weight)',
          shortLabel: 'Gemma 4 31B',
          tier: 'Tier S',
          description: 'Smartest Gemma 4 31B model for rich chat & complex builds',
        },
        {
          id: 'gemma-4-26b-a4b-it',
          label: 'Gemma 4 26B A4B (Google · Fast MoE)',
          shortLabel: 'Gemma 4 26B',
          tier: 'Tier A',
          description: 'Fast Google Cloud MoE model with native world actions',
        },
      ];

      const results = await Promise.all(
        googleSpecs.map(async (spec) => {
          const keyId = `google:${spec.id}`;
          const existing = modelHealthMap.get(keyId);
          if (
            !forceRefresh &&
            existing &&
            existing.status === 'working' &&
            Date.now() - existing.checkedAt < CACHE_TTL_MS
          ) {
            return { spec, ok: true, status: 200, errMsg: '' };
          }
          if (!forceRefresh && permanentlyUnsupportedModels.has(keyId)) {
            return { spec, ok: false, status: 404, errMsg: 'Unsupported' };
          }
          const res = await probeGoogleSingleModel(ai, spec.id);
          if (res.ok) {
            recordModelSuccess(keyId);
          } else {
            recordModelFailure(keyId, res.errMsg, res.status);
          }
          return { spec, ...res };
        })
      );

      for (const r of results) {
        if (r.ok) {
          googleWorking++;
          addUniqueModel({
            id: r.spec.id,
            label: r.spec.label,
            shortLabel: r.spec.shortLabel,
            tier: r.spec.tier,
            group: 'api_cloud',
            description: r.spec.description,
            status: 'working',
          });
        }
      }
      if (googleWorking < googleSpecs.length) {
        const failedNames = results
          .filter((r) => !r.ok)
          .map((r) => `${r.spec.shortLabel} (${r.status})`)
          .join(', ');
        googleNote = `${googleWorking}/${googleSpecs.length} working · filtered out: ${failedNames}`;
      }
    }

    // 2. Groq (GROQ_API_KEY) — discover active chat models + probe reachability
    let groqDiscovered = 0;
    let groqWorking = 0;
    let groqNote: string | undefined;
    if (hasGroq) {
      let rawGroqSlugs: string[] = [];
      try {
        const listRes = await fetchWithTimeout(
          GROQ_MODELS_URL,
          { headers: { Authorization: `Bearer ${groqKey}` } },
          9000
        );
        if (listRes.ok) {
          const listJson = (await listRes.json()) as {
            data?: Array<{ id?: string; active?: boolean }>;
          };
          rawGroqSlugs = (listJson.data ?? [])
            .filter((m) => m.id && m.active !== false && !isNonChatGroqModel(m.id))
            .map((m) => m.id as string);
        } else {
          groqNote = `Groq model list HTTP ${listRes.status}`;
        }
      } catch (err: unknown) {
        groqNote = err instanceof Error ? err.message : 'Groq discovery failed';
      }

      if (rawGroqSlugs.length === 0) {
        rawGroqSlugs = [...DEFAULT_GROQ_MODELS];
      }

      rawGroqSlugs.sort((a, b) => {
        const ra = GROQ_RANK_PATTERNS.find((p) => p.re.test(a))?.rank ?? 40;
        const rb = GROQ_RANK_PATTERNS.find((p) => p.re.test(b))?.rank ?? 40;
        return rb - ra || a.localeCompare(b);
      });

      discoveredGroqModels = rawGroqSlugs;
      groqDiscovered = rawGroqSlugs.length;

      const toProbe = rawGroqSlugs.slice(0, 6);
      const groqFilteredNotes: string[] = [];

      const groqResults = await Promise.all(
        toProbe.map(async (slug) => {
          const keyId = `groq:${slug}`;
          if (!forceRefresh && permanentlyUnsupportedModels.has(keyId)) {
            return { slug, ok: false, status: 404, errMsg: 'Unsupported' };
          }
          const cached = modelHealthMap.get(keyId);
          if (
            !forceRefresh &&
            cached &&
            cached.status === 'working' &&
            Date.now() - cached.checkedAt < CACHE_TTL_MS
          ) {
            return { slug, ok: true, status: 200, errMsg: '' };
          }
          const probe = await probeOpenAiSingleModel({
            url: GROQ_URL,
            apiKey: groqKey,
            modelId: slug,
            provider: 'groq',
          });
          if (probe.ok) {
            recordModelSuccess(keyId);
          } else {
            recordModelFailure(keyId, probe.errMsg, probe.status);
          }
          return { slug, ...probe };
        })
      );

      for (const res of groqResults) {
        if (res.ok) {
          groqWorking++;
          const meta = formatGroqDisplayName(res.slug);
          addUniqueModel({
            id: `groq:${res.slug}` as ModelPreference,
            label: meta.label,
            shortLabel: meta.shortLabel,
            tier: meta.tier,
            group: 'groq',
            description: meta.description,
            status: 'working',
          });
        } else {
          groqFilteredNotes.push(`${res.slug.split('/').pop()} (${res.status})`);
          if (res.status === 401 || res.status === 403) {
            groqNote = 'GROQ_API_KEY rejected (401/403)';
          }
        }
      }

      if (!groqNote && groqFilteredNotes.length > 0) {
        groqNote = `${groqWorking}/${toProbe.length} working · filtered out: ${groqFilteredNotes.join(', ')}`;
      }
    }

    // 3. OpenRouter Free (OPENROUTER_API_KEY)
    let orWorking = 0;
    let orNote: string | undefined;
    if (hasOpenRouter) {
      let liveCatalogSlugs = new Set<string>(OPENROUTER_FREE_MODELS);
      try {
        const orListRes = await fetchWithTimeout(OPENROUTER_MODELS_URL, {}, 8000);
        if (orListRes.ok) {
          const orJson = (await orListRes.json()) as { data?: Array<{ id?: string }> };
          const ids = new Set((orJson.data ?? []).map((m) => m.id).filter(Boolean) as string[]);
          if (ids.size > 0) {
            liveCatalogSlugs = ids;
          }
        }
      } catch {
        // use fallback curated list
      }

      const uniqueOrCandidates = OPENROUTER_FREE_MODELS.filter((slug) => {
        if (!liveCatalogSlugs.has(slug)) return false;
        const cKey = canonicalModelKey(slug);
        return !seenCanonical.has(cKey);
      });

      if (Date.now() < openRouterDailyExhaustedUntil && !forceRefresh) {
        orNote = 'Daily 50/day :free limit exhausted on OpenRouter key';
      } else if (uniqueOrCandidates.length > 0) {
        const canarySlug = uniqueOrCandidates[0];
        const canaryKey = `openrouter:${canarySlug}`;
        const existingCanary = modelHealthMap.get(canaryKey);
        let canaryOk = false;
        let canaryStatus = 200;
        let canaryMsg = '';

        if (
          !forceRefresh &&
          existingCanary &&
          existingCanary.status === 'working' &&
          Date.now() - existingCanary.checkedAt < CACHE_TTL_MS * 2
        ) {
          canaryOk = true;
        } else {
          const probe = await probeOpenAiSingleModel({
            url: OPENROUTER_URL,
            apiKey: openRouterKey,
            modelId: canarySlug,
            provider: 'openrouter',
          });
          canaryOk = probe.ok;
          canaryStatus = probe.status;
          canaryMsg = probe.errMsg;
          if (canaryOk) {
            recordModelSuccess(canaryKey);
          } else {
            recordModelFailure(canaryKey, canaryMsg, canaryStatus);
          }
        }

        if (canaryOk) {
          for (const slug of uniqueOrCandidates) {
            if (permanentlyUnsupportedModels.has(`openrouter:${slug}`)) continue;
            const staticMeta = MODEL_OPTIONS.find((m) => m.id === `or:${slug}`);
            const added = addUniqueModel({
              id: `or:${slug}` as ModelPreference,
              label:
                staticMeta?.label ??
                `${slug.split('/').pop()?.replace(':free', '')} (OpenRouter Free)`,
              shortLabel:
                staticMeta?.shortLabel ?? slug.split('/').pop()?.replace(':free', '') ?? slug,
              tier: staticMeta?.tier ?? 'Tier S',
              group: 'openrouter_free',
              description:
                staticMeta?.description ?? 'Free OpenRouter model with native tool support',
              status: 'working',
            });
            if (added) orWorking++;
          }
        } else {
          orNote = /free-models-per-day/i.test(canaryMsg)
            ? 'Daily 50/day :free cap exhausted on OpenRouter key'
            : `Filtered out (${canaryStatus}: ${canaryMsg.slice(0, 90)})`;
        }
      } else {
        orNote = 'All OpenRouter free models already covered directly or unavailable';
      }
    }

    const autoOpt = MODEL_OPTIONS.find((m) => m.id === 'auto')!;
    const defaultGeminiOpt = MODEL_OPTIONS.find((m) => m.id === 'gemini-3.1-flash-lite');
    if (!hasGemini && defaultGeminiOpt && !cloudModels.some((m) => m.id === 'gemini-3.1-flash-lite')) {
      cloudModels.unshift(defaultGeminiOpt);
    }
    const localOpts = MODEL_OPTIONS.filter((m) => m.group === 'local_hf');

    const snapshot: ModelsApiResponse = {
      ok: true,
      models: [autoOpt, ...cloudModels, ...localOpts],
      providers: {
        groq: {
          configured: hasGroq,
          workingCount: groqWorking,
          totalDiscovered: groqDiscovered,
          note: groqNote,
        },
        google: { configured: hasGemini, workingCount: googleWorking, note: googleNote },
        openrouter: { configured: hasOpenRouter, workingCount: orWorking, note: orNote },
      },
      checkedAt: Date.now(),
    };
    cachedModelsSnapshot = snapshot;
    return snapshot;
  };

  inFlightDiscoveryPromise = runDiscovery().finally(() => {
    inFlightDiscoveryPromise = null;
  });
  return inFlightDiscoveryPromise;
}
