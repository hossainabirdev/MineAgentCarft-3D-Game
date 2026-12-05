export interface DigestSourceMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
  actionSummary?: string[];
}

export type MemoryCategory = 'preference' | 'style' | 'correction' | 'location';

export interface LearnedMemoryFact {
  id: string;
  fact: string;
  category: MemoryCategory;
  updatedAt: number;
}

export interface CompanionLearningState {
  learnedFacts: LearnedMemoryFact[];
  conversationDigest: string;
}

const STORAGE_KEY = 'mineai_companion_memory_v1';
const MAX_LEARNED_FACTS = 32;

const EMPTY_STATE: CompanionLearningState = {
  learnedFacts: [],
  conversationDigest: '',
};

let memoryCache: CompanionLearningState | null = null;

export function loadCompanionMemory(): CompanionLearningState {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      memoryCache = { learnedFacts: [], conversationDigest: '' };
      return memoryCache;
    }
    const parsed = JSON.parse(raw) as Partial<CompanionLearningState>;
    const facts = Array.isArray(parsed.learnedFacts)
      ? parsed.learnedFacts
          .filter(
            (f): f is LearnedMemoryFact =>
              Boolean(f) &&
              typeof f.fact === 'string' &&
              f.fact.trim().length > 0
          )
          .slice(-MAX_LEARNED_FACTS)
      : [];
    const digest =
      typeof parsed.conversationDigest === 'string'
        ? parsed.conversationDigest.slice(0, 2600)
        : '';
    memoryCache = { learnedFacts: facts, conversationDigest: digest };
    return memoryCache;
  } catch {
    memoryCache = { learnedFacts: [], conversationDigest: '' };
    return memoryCache;
  }
}

function saveCompanionMemory(state: CompanionLearningState) {
  memoryCache = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota failures
  }
}

function normalizeForMatch(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function addLearnedFact(
  rawFact: string,
  category: MemoryCategory = 'preference'
): CompanionLearningState {
  const fact = rawFact.replace(/\s+/g, ' ').trim().slice(0, 180);
  if (fact.length < 4) return loadCompanionMemory();

  const state = loadCompanionMemory();
  const normNew = normalizeForMatch(fact);
  const deduped = state.learnedFacts.filter((item) => {
    const normOld = normalizeForMatch(item.fact);
    if (normOld === normNew) return false;
    if (normNew.length > 18 && normOld.includes(normNew)) return false;
    if (normOld.length > 18 && normNew.includes(normOld)) return false;
    return true;
  });

  const nextFacts = [
    ...deduped,
    {
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fact,
      category,
      updatedAt: Date.now(),
    },
  ].slice(-MAX_LEARNED_FACTS);

  const next: CompanionLearningState = {
    learnedFacts: nextFacts,
    conversationDigest: state.conversationDigest,
  };
  saveCompanionMemory(next);
  return next;
}

export function extractAutoLearnedFacts(userText: string): void {
  const trimmed = userText.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 10) return;

  // Detect explicit preference, style rule, correction, or named place in English or Banglish
  const triggers: Array<{ re: RegExp; category: MemoryCategory }> = [
    {
      re: /\b(always|never|from now on|sob somoy|alwaysa|every time|prefer|favorite|favourite|amar pochondo|mone rakh|remember that|note that)\b/i,
      category: 'preference',
    },
    {
      re: /\b(don't make it small|boro kore banabe|3x|grand scale|modern style|cyberpunk|minimalist|color theme|colour theme)\b/i,
      category: 'style',
    },
    {
      re: /\b(wrong|vul korso|thik koro|actually|not there|oi jaygay na|ei jaygar nam|call this|name this place)\b/i,
      category: 'correction',
    },
  ];

  for (const t of triggers) {
    if (t.re.test(trimmed)) {
      addLearnedFact(`User rule: "${trimmed.slice(0, 145)}"`, t.category);
      break;
    }
  }
}

/**
 * Compresses older chat turns that fall outside the live recent-turn window into a dense,
 * persistent digest so long chats (50-200+ turns) never forget earlier buildings, rules, or plans.
 */
export function updateDigestFromMessages(
  messages: DigestSourceMessage[],
  liveWindowSize = 14
): string {
  const state = loadCompanionMemory();
  if (messages.length <= liveWindowSize) {
    return state.conversationDigest;
  }

  const older = messages.slice(0, messages.length - liveWindowSize);
  const digestLines: string[] = [];

  for (const m of older) {
    if (m.role === 'user') {
      const clean = m.text.replace(/\s+/g, ' ').trim().slice(0, 110);
      if (clean) digestLines.push(`U: ${clean}`);
    } else if (m.role === 'assistant') {
      const summaryActions =
        m.actionSummary && m.actionSummary.length > 0
          ? ` [${m.actionSummary.slice(0, 3).join('; ').slice(0, 95)}]`
          : '';
      const clean = m.text.replace(/\s+/g, ' ').trim().slice(0, 85);
      if (clean || summaryActions) {
        digestLines.push(`AI: ${clean}${summaryActions}`);
      }
    }
  }

  // Keep highest-signal condensed lines capped cleanly under ~2000 chars
  const condensed = digestLines.slice(-22).join(' | ').slice(-2200);
  const next: CompanionLearningState = {
    learnedFacts: state.learnedFacts,
    conversationDigest: condensed,
  };
  saveCompanionMemory(next);
  return condensed;
}

export function resetConversationDigestOnly(): void {
  const state = loadCompanionMemory();
  saveCompanionMemory({
    learnedFacts: state.learnedFacts,
    conversationDigest: '',
  });
}

export function clearLearnedMemory(): void {
  saveCompanionMemory({ ...EMPTY_STATE, learnedFacts: [], conversationDigest: '' });
}

export function getMemoryPromptSnapshot(): {
  learnedMemorySummary: string;
  conversationDigest: string;
  factCount: number;
} {
  const state = loadCompanionMemory();
  const learnedMemorySummary =
    state.learnedFacts.length > 0
      ? state.learnedFacts
          .slice(-18)
          .map((f) => `[${f.category}] ${f.fact}`)
          .join(' | ')
      : '';
  return {
    learnedMemorySummary,
    conversationDigest: state.conversationDigest,
    factCount: state.learnedFacts.length,
  };
}
