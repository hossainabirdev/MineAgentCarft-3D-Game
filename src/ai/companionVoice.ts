import { soundEngine } from '../world/sound';

export type VoiceLanguageMode = 'auto' | 'en' | 'bn';

export interface CompanionVoiceInfo {
  name: string;
  lang: string;
  localService: boolean;
}

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/;
const BANGLISH_WORD_RE =
  /\b(?:ami|tumi|apni|amar|tomar|ekhane|okhane|korbo|koro|korchi|korechi|banabo|banacchi|banaichi|hoyeche|sesh|shesh|bhalo|valo|thik|ache|cholo|dekho|ektu|aro|ki|kemon|eta|ota|khub|sundor|shuru|thamo|bondho)\b/i;

const EN_TASK_DONE_LINES = [
  'All done! Come take a look.',
  'Finished building that for you.',
  'It is ready! Let me know if you want any changes.',
  'All set over here.',
];

const BN_TASK_DONE_LINES = [
  'কাজ শেষ! এসে দেখে নাও কেমন হয়েছে।',
  'সব তৈরি হয়ে গেছে। কিছু বদলাতে হলে বলো।',
  'হয়ে গেছে! একটু দেখে নাও।',
];

const EN_TASK_STOPPED_LINES = [
  'Stopped right there.',
  'Paused the build.',
];

const BN_TASK_STOPPED_LINES = [
  'ঠিক আছে, এখানেই থামালাম।',
];

function scoreVoice(v: SpeechSynthesisVoice): number {
  const n = `${v.name} ${v.lang}`.toLowerCase();
  let score = 0;
  if (n.includes('natural')) score += 50;
  if (n.includes('neural') || n.includes('online')) score += 35;
  if (n.includes('google')) score += 25;
  if (n.includes('microsoft')) score += 20;
  if (n.includes('samantha') || n.includes('aria') || n.includes('jenny') || n.includes('nabanita') || n.includes('tanmoy')) {
    score += 15;
  }
  if (v.default) score += 5;
  return score;
}

class CompanionVoiceEngine {
  public enabled = true;
  public volume = 0.9;
  public language: VoiceLanguageMode = 'auto';
  public preferredVoiceName = '';

  private voices: SpeechSynthesisVoice[] = [];
  private listenersHooked = false;
  private lastTaskVoiceAt = 0;
  private lastUtteranceAt = 0;
  private lastSpokenText = '';
  private completionCounter = 0;
  private recentUserLang: 'en' | 'bn' = 'en';

  constructor() {
    this.initVoices();
  }

  private get synth(): SpeechSynthesis | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    return window.speechSynthesis;
  }

  private initVoices() {
    const s = this.synth;
    if (!s || this.listenersHooked) return;
    this.listenersHooked = true;
    const refresh = () => {
      try {
        this.voices = s.getVoices();
      } catch {
        this.voices = [];
      }
    };
    refresh();
    s.addEventListener?.('voiceschanged', refresh);
  }

  public isSupported(): boolean {
    return this.synth !== null;
  }

  public getAvailableVoices(): CompanionVoiceInfo[] {
    const s = this.synth;
    if (s && this.voices.length === 0) {
      this.voices = s.getVoices();
    }
    return this.voices
      .filter((v) => /^(en|bn)\b/i.test(v.lang))
      .slice()
      .sort((a, b) => scoreVoice(b) - scoreVoice(a))
      .map((v) => ({
        name: v.name,
        lang: v.lang,
        localService: v.localService,
      }));
  }

  public hasBanglaVoice(): boolean {
    const s = this.synth;
    if (s && this.voices.length === 0) {
      this.voices = s.getVoices();
    }
    return this.voices.some((v) => /^bn\b/i.test(v.lang));
  }

  public noteUserMessage(text: string) {
    if (BENGALI_CHAR_RE.test(text) || BANGLISH_WORD_RE.test(text)) {
      this.recentUserLang = 'bn';
    } else if (/[a-zA-Z]{3,}/.test(text)) {
      this.recentUserLang = 'en';
    }
  }

  public syncSettings(opts: {
    enabled: boolean;
    volume: number;
    language: VoiceLanguageMode;
    voiceName: string;
    soundEnabled: boolean;
  }) {
    const nextEnabled = opts.enabled && opts.soundEnabled;
    this.enabled = nextEnabled;
    this.volume = Math.max(0, Math.min(1, opts.volume));
    this.language = opts.language;
    this.preferredVoiceName = opts.voiceName;
    if (!nextEnabled) {
      this.stop();
    }
  }

  public stop() {
    const s = this.synth;
    if (s) {
      try {
        s.cancel();
      } catch {
        // ignore
      }
    }
    soundEngine.setVoiceDucking(false);
  }

  public testVoice() {
    if (!this.synth) return;
    const prevEnabled = this.enabled;
    this.enabled = true;
    const useBn = this.language === 'bn' && this.hasBanglaVoice();
    const sample = useBn
      ? 'হ্যালো! আমি তোমার সাথেই আছি। চলো কিছু বানানো যাক।'
      : 'Hey! I am right here with you. Tell me what you want to build.';
    this.speakRaw(sample, { force: true, targetLang: useBn ? 'bn' : 'en' });
    this.enabled = prevEnabled;
  }

  public speakReply(rawReply: string) {
    if (!this.enabled || this.volume <= 0.01) return;
    const clean = this.sanitizeSpeechText(rawReply);
    if (!clean) return;

    const hasBengali = BENGALI_CHAR_RE.test(clean);
    if (hasBengali) {
      this.recentUserLang = 'bn';
      if (this.language === 'en' || !this.hasBanglaVoice()) {
        // Browser lacks a Bangla voice or user prefers English-only voice: stay quiet instead of mangling script
        return;
      }
      this.speakRaw(clean, { targetLang: 'bn' });
      return;
    }

    // Avoid reading Romanized Banglish with an English voice—it sounds unnatural
    if (BANGLISH_WORD_RE.test(clean) && !/\b(?:the|and|with|your|this|here|done|ready|built|starting|building)\b/i.test(clean)) {
      return;
    }

    if (this.language === 'bn' && this.hasBanglaVoice()) {
      // Still allow crisp English if AI replied in English
      this.speakRaw(clean, { targetLang: 'en' });
      return;
    }

    this.speakRaw(clean, { targetLang: 'en' });
  }

  public speakTaskFinished(status: 'completed' | 'interrupted', label?: string) {
    if (!this.enabled || this.volume <= 0.01) return;
    const now = Date.now();
    // Anti-spam cooldown: never speak consecutive build notifications closer than 5.5s
    if (now - this.lastTaskVoiceAt < 5500) return;
    this.lastTaskVoiceAt = now;

    const canBn = this.hasBanglaVoice();
    const useBn =
      canBn && (this.language === 'bn' || (this.language === 'auto' && this.recentUserLang === 'bn'));

    if (status === 'interrupted') {
      const lines = useBn ? BN_TASK_STOPPED_LINES : EN_TASK_STOPPED_LINES;
      const line = lines[this.completionCounter++ % lines.length];
      this.speakRaw(line, { targetLang: useBn ? 'bn' : 'en' });
      return;
    }

    const lines = useBn ? BN_TASK_DONE_LINES : EN_TASK_DONE_LINES;
    let line = lines[this.completionCounter++ % lines.length];

    if (!useBn && label) {
      const cleanLabel = label
        .replace(/[_-]+/g, ' ')
        .replace(/\(.*?\)|\[.*?\]/g, '')
        .replace(/\b(?:x?\d+\s*blocks?|queue|batch)\b/gi, '')
        .trim();
      if (cleanLabel.length >= 3 && cleanLabel.length <= 26 && /^[a-zA-Z\s]+$/.test(cleanLabel)) {
        if (/^(?:build|create|make)\s+/i.test(cleanLabel)) {
          line = `All done! Finished ${cleanLabel.toLowerCase()}.`;
        } else if (/^(?:clear|remove|flatten)\s+/i.test(cleanLabel)) {
          line = 'Cleared that spot for you.';
        }
      }
    }

    this.speakRaw(line, { targetLang: useBn ? 'bn' : 'en' });
  }

  public sanitizeSpeechText(raw: string): string {
    let text = raw
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\[(?:Executed|Performed gesture|Queued walk)[^\]]*\]/gi, ' ')
      .replace(/\bVerified\s+"[^"]+"[\s\S]*/i, '')
      .replace(/\bSTATUS:\s*OK\b/gi, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\(\s*-?\d+\s*,\s*-?\d+(?:\s*,\s*-?\d+)?\s*\)/g, '')
      .replace(/\b[xyz]\s*[:=]\s*-?\d+(?:\.\d+)?/gi, '')
      .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (m) => m.replace(/_/g, ' '))
      .replace(/[*_`#>~|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) return '';

    // Keep speech natural and concise (max 2 short sentences / 165 chars)
    const sentences = text.split(/(?<=[.!?।])\s+/);
    if (sentences.length > 2) {
      text = `${sentences[0]} ${sentences[1]}`.trim();
    }
    if (text.length > 170) {
      const cut = text.slice(0, 165);
      const lastSpace = cut.lastIndexOf(' ');
      text = (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-]+$/, '') + '.';
    }
    return text;
  }

  private pickVoice(targetLang: 'en' | 'bn'): SpeechSynthesisVoice | null {
    const s = this.synth;
    if (s && this.voices.length === 0) {
      this.voices = s.getVoices();
    }
    if (this.voices.length === 0) return null;

    if (this.preferredVoiceName) {
      const exact = this.voices.find((v) => v.name === this.preferredVoiceName);
      if (exact) {
        const matchesLang =
          (targetLang === 'bn' && /^bn\b/i.test(exact.lang)) ||
          (targetLang === 'en' && /^en\b/i.test(exact.lang));
        if (matchesLang) return exact;
      }
    }

    const prefixRe = targetLang === 'bn' ? /^bn\b/i : /^en\b/i;
    const candidates = this.voices
      .filter((v) => prefixRe.test(v.lang))
      .slice()
      .sort((a, b) => scoreVoice(b) - scoreVoice(a));

    return candidates[0] ?? null;
  }

  private speakRaw(text: string, opts: { force?: boolean; targetLang: 'en' | 'bn' }) {
    const s = this.synth;
    if (!s || (!this.enabled && !opts.force)) return;

    const now = Date.now();
    if (!opts.force && text === this.lastSpokenText && now - this.lastUtteranceAt < 4000) {
      return;
    }
    this.lastSpokenText = text;
    this.lastUtteranceAt = now;

    try {
      s.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const chosen = this.pickVoice(opts.targetLang);
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      } else {
        utter.lang = opts.targetLang === 'bn' ? 'bn-BD' : 'en-US';
      }
      utter.volume = Math.max(0, Math.min(1, this.volume));
      utter.rate = opts.targetLang === 'bn' ? 0.98 : 1.02;
      utter.pitch = 1.02;

      utter.onstart = () => {
        soundEngine.setVoiceDucking(true);
      };
      const done = () => {
        soundEngine.setVoiceDucking(false);
      };
      utter.onend = done;
      utter.onerror = done;

      s.speak(utter);
    } catch {
      soundEngine.setVoiceDucking(false);
    }
  }
}

export const companionVoice = new CompanionVoiceEngine();
