export type SurfaceSoundType = 'grass' | 'stone' | 'wood' | 'sand' | 'water';
export type AmbientTimeOfDay = 'day' | 'sunset' | 'night';
export type AmbientWeatherMode = 'clear' | 'rain' | 'storm';

interface AmbientEnvironment {
  timeOfDay: AmbientTimeOfDay;
  weather: AmbientWeatherMode;
  underwater: boolean;
  underground: boolean;
}

const DAY_SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
const DAY_BASS = [130.81, 174.61, 196.0, 220.0];
const SUNSET_SCALE = [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
const SUNSET_BASS = [110.0, 146.83, 174.61, 196.0];
const NIGHT_SCALE = [293.66, 349.23, 392.0, 440.0, 523.25, 659.25];
const NIGHT_BASS = [110.0, 146.83, 164.81];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ambientBus: GainNode | null = null;

  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private musicTimer: number | null = null;
  private gestureHooked = false;
  private lastNoteIdx = 2;
  private stepCount = 0;

  private env: AmbientEnvironment = {
    timeOfDay: 'day',
    weather: 'clear',
    underwater: false,
    underground: false,
  };

  private voiceDucking = false;

  public enabled = true;
  public volume = 0.85;
  public musicEnabled = true;
  public musicVolume = 0.45;
  public ambientEnabled = true;

  constructor() {
    this.installGestureUnlock();
  }

  private installGestureUnlock() {
    if (this.gestureHooked || typeof window === 'undefined') return;
    this.gestureHooked = true;
    const onUnlock = () => {
      const ctx = this.ensureContext(true);
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', onUnlock);
        window.removeEventListener('keydown', onUnlock);
      }
    };
    window.addEventListener('pointerdown', onUnlock, { passive: true });
    window.addEventListener('keydown', onUnlock, { passive: true });
  }

  private ensureContext(allowForMusic = false): AudioContext | null {
    if (!this.enabled || this.volume <= 0.01) return null;
    if (!allowForMusic && !this.ctx && typeof window === 'undefined') return null;

    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.setupBuses(this.ctx);
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => {
        this.syncAudioGraphState();
      }).catch(() => {});
    }

    return this.ctx;
  }

  private setupBuses(ctx: AudioContext) {
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 1;
    this.sfxBus.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;
    this.musicBus.connect(ctx.destination);

    this.ambientBus = ctx.createGain();
    this.ambientBus.gain.value = 0;
    this.ambientBus.connect(ctx.destination);

    this.startAmbientLoop(ctx);
    this.startMusicLoop();
    this.syncAudioGraphState();
  }

  private startAmbientLoop(ctx: AudioContext) {
    if (this.ambientSource) return;
    // Generate a single seamless 2.5s brown/pink-filtered noise buffer once (zero per-frame GC)
    const length = Math.floor(ctx.sampleRate * 2.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 2.4;
    }
    // Crossfade start & end samples for seamless looping
    const fadeSamples = Math.min(2048, Math.floor(length * 0.08));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      const blended = data[i] * t + data[tailIdx] * (1 - t);
      data[i] = blended;
      data[tailIdx] = blended;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 580;
    filter.Q.value = 0.65;

    src.connect(filter);
    if (this.ambientBus) {
      filter.connect(this.ambientBus);
    }
    src.start();
    this.ambientSource = src;
    this.ambientFilter = filter;
  }

  private startMusicLoop() {
    if (this.musicTimer !== null || typeof window === 'undefined') return;
    this.musicTimer = window.setInterval(() => {
      this.scheduleAmbientPhrase();
    }, 2900);
  }

  private scheduleAmbientPhrase() {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (
      !ctx ||
      !bus ||
      ctx.state !== 'running' ||
      !this.enabled ||
      !this.musicEnabled ||
      this.volume <= 0.01 ||
      this.musicVolume <= 0.01 ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      return;
    }

    // Leave natural breathing space between phrases so music feels calm, not busy
    const skipChance = this.env.timeOfDay === 'night' ? 0.36 : 0.22;
    if (Math.random() < skipChance) return;

    const scale =
      this.env.timeOfDay === 'night'
        ? NIGHT_SCALE
        : this.env.timeOfDay === 'sunset'
        ? SUNSET_SCALE
        : DAY_SCALE;
    const bass =
      this.env.timeOfDay === 'night'
        ? NIGHT_BASS
        : this.env.timeOfDay === 'sunset'
        ? SUNSET_BASS
        : DAY_BASS;

    this.stepCount++;
    const now = ctx.currentTime + 0.04;

    // Gentle melodic voice (1-2 soft notes)
    const stepDelta = Math.random() < 0.5 ? 1 : -1;
    this.lastNoteIdx = Math.max(
      0,
      Math.min(scale.length - 1, this.lastNoteIdx + stepDelta * (Math.random() < 0.7 ? 1 : 2))
    );
    const noteFreq = scale[this.lastNoteIdx];
    const dur = this.env.timeOfDay === 'night' ? 3.2 : 2.5;
    this.playSoftSynthNote(ctx, bus, noteFreq, now, dur, 0.042, 'sine');

    // Subtle fifth/octave echo on some phrases
    if (Math.random() < 0.55) {
      const harmonyIdx = (this.lastNoteIdx + 2) % scale.length;
      this.playSoftSynthNote(
        ctx,
        bus,
        scale[harmonyIdx],
        now + 0.65 + Math.random() * 0.35,
        2.4,
        0.026,
        'triangle'
      );
    }

    // Warm low ambient pad every ~3 phrases
    if (this.stepCount % 3 === 1) {
      const bassFreq = bass[Math.floor(Math.random() * bass.length)];
      this.playSoftSynthNote(ctx, bus, bassFreq, now, 4.4, 0.032, 'sine');
    }
  }

  private playSoftSynthNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    type: OscillatorType
  ) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.env.underwater ? 300 : 1280, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.45, duration * 0.22));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(filter);
    filter.connect(dest);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.06);

    // Subtle warm felt-piano octave shimmer on primary melodic notes (zero FPS impact)
    if (peakGain >= 0.036 && !this.env.underwater) {
      const overtone = ctx.createOscillator();
      const overGain = ctx.createGain();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, startTime);
      overGain.gain.setValueAtTime(0.0001, startTime);
      overGain.gain.linearRampToValueAtTime(peakGain * 0.16, startTime + 0.14);
      overGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.65);
      overtone.connect(overGain);
      overGain.connect(filter);
      overtone.start(startTime);
      overtone.stop(startTime + duration * 0.7);
    }
  }

  public syncSettings(opts: {
    enabled: boolean;
    volume: number;
    musicEnabled: boolean;
    musicVolume: number;
    ambientEnabled: boolean;
  }) {
    this.enabled = opts.enabled;
    this.volume = opts.volume;
    this.musicEnabled = opts.musicEnabled;
    this.musicVolume = opts.musicVolume;
    this.ambientEnabled = opts.ambientEnabled;
    this.syncAudioGraphState();
  }

  public setVoiceDucking(ducking: boolean) {
    if (this.voiceDucking === ducking) return;
    this.voiceDucking = ducking;
    this.syncAudioGraphState();
  }

  public setEnvironment(next: AmbientEnvironment) {
    if (
      this.env.timeOfDay === next.timeOfDay &&
      this.env.weather === next.weather &&
      this.env.underwater === next.underwater &&
      this.env.underground === next.underground
    ) {
      return;
    }
    this.env = { ...next };
    this.syncAudioGraphState();
  }

  private syncAudioGraphState() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const active = this.enabled && this.volume > 0.01;

    if (this.sfxBus) {
      this.sfxBus.gain.setTargetAtTime(active ? 1 : 0, now, 0.05);
    }

    if (this.musicBus) {
      const duckScale = this.voiceDucking ? 0.28 : 1;
      const targetMusic =
        active && this.musicEnabled ? this.volume * this.musicVolume * duckScale : 0;
      this.musicBus.gain.setTargetAtTime(targetMusic, now, 0.22);
    }

    if (this.ambientBus && this.ambientFilter) {
      let baseAmb = 0.014;
      let cutoff = 560;
      if (this.env.weather === 'storm') {
        baseAmb = 0.095;
        cutoff = 720;
      } else if (this.env.weather === 'rain') {
        baseAmb = 0.06;
        cutoff = 1080;
      } else if (this.env.timeOfDay === 'night') {
        baseAmb = 0.018;
        cutoff = 450;
      }

      if (this.env.underwater) {
        baseAmb = Math.max(baseAmb, 0.055);
        cutoff = 240;
      } else if (this.env.underground) {
        baseAmb = Math.min(baseAmb, 0.025);
        cutoff = 310;
      }

      const duckScale = this.voiceDucking ? 0.45 : 1;
      const targetAmb = active && this.ambientEnabled ? baseAmb * this.volume * duckScale : 0;
      this.ambientBus.gain.setTargetAtTime(targetAmb, now, 0.28);
      this.ambientFilter.frequency.setTargetAtTime(cutoff, now, 0.28);
    }
  }

  private getSfxDest(ctx: AudioContext): AudioNode {
    return this.sfxBus ?? ctx.destination;
  }

  public playFootstep(surface: SurfaceSoundType, sprinting = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest(ctx);
    const pitchJitter = 0.92 + Math.random() * 0.16;
    const sprintBoost = sprinting ? 1.25 : 1;

    if (surface === 'water') {
      const dur = 0.075;
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520 * pitchJitter, now);
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.036 * sprintBoost * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + dur);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (surface === 'stone') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.042);
      gain.gain.setValueAtTime(0.032 * sprintBoost * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.048);
    } else if (surface === 'wood') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(82, now + 0.055);
      gain.gain.setValueAtTime(0.042 * sprintBoost * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.062);
    } else if (surface === 'sand') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(125 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.055);
      gain.gain.setValueAtTime(0.025 * sprintBoost * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.062);
    } else {
      // grass / dirt
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.048);
      gain.gain.setValueAtTime(0.028 * sprintBoost * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.054);
    }
  }

  public playPlace(pitchJitter = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = 240 + pitchJitter * 40 + (Math.random() - 0.5) * 30;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.055);
    gain.gain.setValueAtTime(0.08 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playBreak() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(175 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.08);
    gain.gain.setValueAtTime(0.07 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest(ctx);
    const notes = [523.25, 659.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      const start = now + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.055 * this.volume, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.24);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + 0.25);
    }
  }

  public playSplash() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.16);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.15);
    filter.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    noise.start(now);
    noise.stop(now + 0.16);
  }

  public playThud(intensity = 0.6) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.03, Math.min(0.14, intensity * 0.12)) * this.volume;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.125);
  }

  public playClick(high = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(high ? 820 : 560, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 460 : 320, now + 0.045);
    gain.gain.setValueAtTime(0.055 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playPiston(extending = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(extending ? 110 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(extending ? 185 : 95, now + 0.09);
    gain.gain.setValueAtTime(0.075 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.105);
  }

  public playIgnite() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.28);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize) * 0.7;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1600, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    noise.start(now);
    noise.stop(now + 0.28);
  }

  public playExplosion(intensity = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = Math.max(0.6, Math.min(1.6, intensity));
    const dur = 0.72 * Math.min(1.3, scale);
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.35);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(760, now);
    filter.frequency.exponentialRampToValueAtTime(70, now + dur * 0.9);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.32 * scale * this.volume, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.getSfxDest(ctx));
    noise.start(now);
    noise.stop(now + dur);

    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.48);
    oGain.gain.setValueAtTime(0.28 * scale * this.volume, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    osc.connect(oGain);
    oGain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.53);
  }

  public playCollapse() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.95;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      const crackle = Math.random() > 0.96 ? 1.0 : 0.45;
      data[i] = (Math.random() * 2 - 1) * env * crackle;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    noise.start(now);
    noise.stop(now + dur);
  }

  public playRocketLaunch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.85);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env =
        i < bufferSize * 0.15
          ? i / (bufferSize * 0.15)
          : 1 - (i - bufferSize * 0.15) / (bufferSize * 0.85);
      data[i] = (Math.random() * 2 - 1) * Math.max(0, env);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + 0.55);
    filter.Q.value = 0.85;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.84);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    noise.start(now);
    noise.stop(now + 0.85);
  }

  public playThunder() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 1.15);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      const rumble = Math.sin(t * Math.PI * 6) * 0.25 + 0.75;
      data[i] = (Math.random() * 2 - 1) * (1 - t) * rumble;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + 1.1);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.14);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    noise.start(now);
    noise.stop(now + 1.15);
  }

  public playCannonFire() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420 + Math.random() * 50, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
    gain.gain.setValueAtTime(0.12 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playMissileLaunch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.18);
    gain.gain.setValueAtTime(0.12 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.25);

    const bufferSize = Math.floor(ctx.sampleRate * 0.32);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.11 * this.volume, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.31);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    noise.start(now);
    noise.stop(now + 0.32);
  }

  public playFlareLaunch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.getSfxDest(ctx);
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(980 + i * 160, t);
      osc.frequency.exponentialRampToValueAtTime(340, t + 0.08);
      gain.gain.setValueAtTime(0.08 * this.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.095);
    }
  }

  public playLockOnChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.setValueAtTime(1480, now + 0.055);
    gain.gain.setValueAtTime(0.04 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playContraptionChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(330, now);
    osc.frequency.exponentialRampToValueAtTime(495, now + 0.12);
    gain.gain.setValueAtTime(0.075 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public dispose() {
    if (this.musicTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      this.ambientSource?.stop();
    } catch {
      // ignore already stopped
    }
    this.ambientSource = null;
    this.ambientFilter = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.sfxBus = null;
    this.musicBus = null;
    this.ambientBus = null;
  }
}

export const soundEngine = new SoundEngine();
