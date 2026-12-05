export interface UserApiKeys {
  geminiKey: string;
  groqKey: string;
  openRouterKey: string;
}

export const EMPTY_USER_API_KEYS: UserApiKeys = {
  geminiKey: '',
  groqKey: '',
  openRouterKey: '',
};

const USER_API_KEYS_STORAGE_KEY = 'mineai_user_api_keys_v1';

function sanitizeKey(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

export function loadUserApiKeys(): UserApiKeys {
  if (typeof window === 'undefined') {
    return { ...EMPTY_USER_API_KEYS };
  }
  try {
    const raw = window.localStorage.getItem(USER_API_KEYS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_USER_API_KEYS };
    const parsed = JSON.parse(raw) as Partial<UserApiKeys>;
    return {
      geminiKey: sanitizeKey(parsed.geminiKey),
      groqKey: sanitizeKey(parsed.groqKey),
      openRouterKey: sanitizeKey(parsed.openRouterKey),
    };
  } catch {
    return { ...EMPTY_USER_API_KEYS };
  }
}

export function saveUserApiKeys(keys: UserApiKeys): UserApiKeys {
  const normalized: UserApiKeys = {
    geminiKey: sanitizeKey(keys.geminiKey),
    groqKey: sanitizeKey(keys.groqKey),
    openRouterKey: sanitizeKey(keys.openRouterKey),
  };
  if (typeof window !== 'undefined') {
    try {
      if (hasAnyUserApiKey(normalized)) {
        window.localStorage.setItem(USER_API_KEYS_STORAGE_KEY, JSON.stringify(normalized));
      } else {
        window.localStorage.removeItem(USER_API_KEYS_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized;
}

export function clearUserApiKeys(): UserApiKeys {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(USER_API_KEYS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return { ...EMPTY_USER_API_KEYS };
}

export function hasAnyUserApiKey(keys: UserApiKeys): boolean {
  return Boolean(keys.geminiKey || keys.groqKey || keys.openRouterKey);
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'Not connected';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}
