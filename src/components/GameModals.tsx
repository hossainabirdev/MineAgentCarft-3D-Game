import React, { useRef, useState } from 'react';
import {
  Bot,
  Camera,
  CheckCircle2,
  CloudLightning,
  CloudRain,
  Compass,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Feather,
  Gamepad2,
  Globe,
  HelpCircle,
  Info,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  MapPin,
  Moon,
  Music,
  Orbit,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Sunset,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import {
  BLOCK_TYPES,
  DEFAULT_GAME_SETTINGS,
  type CompanionBehaviorMode,
  type GameSettings,
  type SerializedWorldState,
  type ToolMode,
  type WeatherMode,
  type WorldPreset,
  type WorldSaveSlotMeta,
} from '../types/game';
import type { CameraMode, TimeOfDay } from '../world/VoxelGameEngine';
import { soundEngine } from '../world/sound';
import { companionVoice } from '../ai/companionVoice';
import {
  EMPTY_USER_API_KEYS,
  hasAnyUserApiKey,
  maskApiKey,
  type UserApiKeys,
} from '../ai/userApiKeys';

const SLOTS_KEY = 'mineai_world_slots_v1';
const DATA_PREFIX = 'mineai_world_data_v1_';

export function loadWorldSlots(): WorldSaveSlotMeta[] {
  try {
    const raw = localStorage.getItem(SLOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWorldToStorage(state: SerializedWorldState): WorldSaveSlotMeta[] {
  const slots = loadWorldSlots().filter((s) => s.id !== state.id);
  const meta: WorldSaveSlotMeta = {
    id: state.id,
    name: state.name,
    preset: state.preset,
    updatedAt: state.updatedAt,
    blockCount: state.diffs.length,
    structureCount: state.structuresMemory.length,
  };
  const next = [meta, ...slots].slice(0, 16);
  localStorage.setItem(`${DATA_PREFIX}${state.id}`, JSON.stringify(state));
  localStorage.setItem(SLOTS_KEY, JSON.stringify(next));
  return next;
}

export function loadWorldFromStorage(id: string): SerializedWorldState | null {
  try {
    const raw = localStorage.getItem(`${DATA_PREFIX}${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as SerializedWorldState;
  } catch {
    return null;
  }
}

export function deleteWorldFromStorage(id: string): WorldSaveSlotMeta[] {
  localStorage.removeItem(`${DATA_PREFIX}${id}`);
  const next = loadWorldSlots().filter((s) => s.id !== id);
  localStorage.setItem(SLOTS_KEY, JSON.stringify(next));
  return next;
}

interface SettingsModalProps {
  initialTab?: SettingsTab;
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  timeOfDay: TimeOfDay;
  onSetTimeOfDay: (tod: TimeOfDay) => void;
  weatherMode: WeatherMode;
  onSetWeatherMode: (mode: WeatherMode) => void;
  cameraMode: CameraMode;
  onSetCameraMode: (mode: CameraMode) => void;
  flyMode: boolean;
  onToggleFlyMode: () => void;
  pointerLocked: boolean;
  onTogglePointerLock: () => void;
  toolMode: ToolMode;
  onSetToolMode: (mode: ToolMode) => void;
  behaviorMode: CompanionBehaviorMode;
  onSetBehaviorMode: (mode: CompanionBehaviorMode) => void;
  onCallCompanion: () => void;
  onStopBuild: () => void;
  onUndoBuild: () => void;
  onTeleportSpawn: () => void;
  onResetLayout: () => void;
  learnedMemoryCount?: number;
  onClearLearnedMemory?: () => void;
  userApiKeys: UserApiKeys;
  onSaveUserApiKeys: (next: UserApiKeys) => Promise<void> | void;
  onClearUserApiKeys: () => Promise<void> | void;
  connectedCloudCount?: number;
  modelsNote?: string | null;
  isRefreshingModels?: boolean;
  onOpenWorlds: () => void;
  onOpenControls: () => void;
  onResetWorld: () => void;
  onClose: () => void;
}

export type SettingsTab = 'quick' | 'graphics' | 'controls' | 'ai_audio' | 'api_keys' | 'about';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialTab = 'quick',
  settings,
  onChange,
  timeOfDay,
  onSetTimeOfDay,
  weatherMode,
  onSetWeatherMode,
  cameraMode,
  onSetCameraMode,
  flyMode,
  onToggleFlyMode,
  pointerLocked,
  onTogglePointerLock,
  toolMode,
  onSetToolMode,
  behaviorMode,
  onSetBehaviorMode,
  onCallCompanion,
  onStopBuild,
  onUndoBuild,
  onTeleportSpawn,
  onResetLayout,
  learnedMemoryCount = 0,
  onClearLearnedMemory,
  userApiKeys,
  onSaveUserApiKeys,
  onClearUserApiKeys,
  connectedCloudCount = 0,
  modelsNote,
  isRefreshingModels = false,
  onOpenWorlds,
  onOpenControls,
  onResetWorld,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [confirmResetTerrain, setConfirmResetTerrain] = useState(false);
  const [draftKeys, setDraftKeys] = useState<UserApiKeys>(() => ({ ...userApiKeys }));
  const [revealKeys, setRevealKeys] = useState<{
    gemini: boolean;
    groq: boolean;
    openrouter: boolean;
  }>({ gemini: false, groq: false, openrouter: false });
  const [keyStatusMsg, setKeyStatusMsg] = useState<string | null>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  React.useEffect(() => {
    setDraftKeys({ ...userApiKeys });
  }, [userApiKeys]);

  const update = <K extends keyof GameSettings>(key: K, val: GameSettings[K]) => {
    onChange({ ...settings, [key]: val });
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-label="Game Settings"
    >
      <div className="flex w-[min(600px,calc(100vw-24px))] max-h-[88vh] flex-col rounded-xl border border-white/10 bg-slate-950/95 p-4 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-emerald-400" />
            <h3 className="font-display text-sm font-bold tracking-wide">
              Game Settings &amp; Actions
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-1 shrink-0">
          <button
            type="button"
            onClick={() => setTab('quick')}
            className={`flex min-h-[38px] items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'quick'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Compass className="h-3.5 w-3.5 shrink-0" />
            <span>Quick</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('graphics')}
            className={`flex min-h-[38px] items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'graphics'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5 shrink-0" />
            <span>Graphics</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('controls')}
            className={`flex min-h-[38px] items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'controls'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
            <span>Controls</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ai_audio')}
            className={`flex min-h-[38px] items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'ai_audio'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span>AI &amp; Audio</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('api_keys')}
            className={`flex min-h-[38px] items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'api_keys'
                ? 'bg-emerald-600 text-white'
                : hasAnyUserApiKey(userApiKeys)
                ? 'text-emerald-300 hover:text-white'
                : 'text-amber-300 hover:text-white'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span>API Keys</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('about')}
            className={`flex min-h-[38px] items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'about'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>About</span>
          </button>
        </div>

        <div className="mt-3 flex-1 space-y-3.5 overflow-y-auto pr-1 text-xs">
          {tab === 'quick' && (
            <>
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Time of Day
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'day', label: 'Day', icon: <Sun className="h-3.5 w-3.5 text-amber-300" /> },
                      { id: 'sunset', label: 'Sunset', icon: <Sunset className="h-3.5 w-3.5 text-orange-400" /> },
                      { id: 'night', label: 'Night', icon: <Moon className="h-3.5 w-3.5 text-sky-300" /> },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSetTimeOfDay(item.id)}
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        timeOfDay === item.id
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Weather
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'clear', label: 'Clear', icon: <Sun className="h-3.5 w-3.5 text-amber-300" /> },
                      { id: 'rain', label: 'Rain', icon: <CloudRain className="h-3.5 w-3.5 text-sky-300" /> },
                      { id: 'storm', label: 'Storm', icon: <CloudLightning className="h-3.5 w-3.5 text-indigo-300" /> },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSetWeatherMode(item.id)}
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        weatherMode === item.id
                          ? 'border-sky-400 bg-sky-950/70 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Camera View (V)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'first', label: '1st Person', icon: <Eye className="h-3.5 w-3.5" /> },
                      { id: 'third', label: '3rd Person', icon: <Camera className="h-3.5 w-3.5" /> },
                      { id: 'orbit', label: 'Orbit', icon: <Orbit className="h-3.5 w-3.5" /> },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSetCameraMode(item.id)}
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        cameraMode === item.id
                          ? 'border-indigo-400 bg-indigo-950/70 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Active Tool (Q)
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {(['auto', 'mine', 'place', 'use', 'pick'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onSetToolMode(m)}
                      className={`flex min-h-[38px] items-center justify-center rounded-lg border px-2 py-1.5 font-medium capitalize whitespace-nowrap transition-colors cursor-pointer ${
                        toolMode === m
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Player &amp; Companion Quick Actions
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleFlyMode}
                    className={`flex min-h-[40px] items-center justify-between gap-2 rounded-lg border px-3 py-1.5 font-medium cursor-pointer ${
                      flyMode
                        ? 'border-sky-400/70 bg-sky-950/60 text-sky-200'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Feather className="h-3.5 w-3.5" />
                      <span>Fly Mode (F)</span>
                    </span>
                    <span className="font-mono-tabular text-[11px]">
                      {flyMode ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onTogglePointerLock();
                      onClose();
                    }}
                    className="flex min-h-[40px] items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-slate-600 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      {pointerLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                      <span>Cursor Lock</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      {pointerLocked ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onCallCompanion();
                      onClose();
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-emerald-500/60 cursor-pointer"
                  >
                    <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Call Companion (C)</span>
                  </button>

                  <button
                    type="button"
                    onClick={onStopBuild}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-amber-500/60 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 text-amber-400" />
                    <span>Stop AI Build (X)</span>
                  </button>

                  <button
                    type="button"
                    onClick={onUndoBuild}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-slate-600 cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5 text-sky-400" />
                    <span>Undo Last Build (Z)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onTeleportSpawn();
                      onClose();
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-slate-600 cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Return to Spawn</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  World, Layout &amp; Guides
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onOpenWorlds}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-emerald-500/60 cursor-pointer"
                  >
                    <Globe className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Worlds &amp; Saves (O)</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenControls}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-indigo-500/60 cursor-pointer"
                  >
                    <HelpCircle className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Controls Guide (H)</span>
                  </button>

                  <button
                    type="button"
                    onClick={onResetLayout}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:border-slate-600 cursor-pointer"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 text-sky-400" />
                    <span>Reset UI Positions</span>
                  </button>

                  {!confirmResetTerrain ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResetTerrain(true)}
                      className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-950/35 px-3 py-1.5 font-medium text-rose-200 hover:border-rose-500/60 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-rose-400" />
                      <span>Reset Terrain</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onResetWorld();
                        setConfirmResetTerrain(false);
                        onClose();
                      }}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-rose-400 bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Confirm Reset?</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'graphics' && (
            <>
              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Field of View (FOV)</span>
                  <span className="font-mono-tabular text-emerald-300">{settings.fov}°</span>
                </div>
                <input
                  type="range"
                  min={55}
                  max={100}
                  step={1}
                  value={settings.fov}
                  onChange={(e) => update('fov', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Render &amp; Fog Distance</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {settings.renderDistance}m
                  </span>
                </div>
                <input
                  type="range"
                  min={70}
                  max={260}
                  step={5}
                  value={settings.renderDistance}
                  onChange={(e) => update('renderDistance', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <ToggleRow
                  label="Dynamic Shadows"
                  checked={settings.shadows}
                  onToggle={() => update('shadows', !settings.shadows)}
                />
                <ToggleRow
                  label="Sky Clouds"
                  checked={settings.clouds}
                  onToggle={() => update('clouds', !settings.clouds)}
                />
                <ToggleRow
                  label="Block Particles"
                  checked={settings.particles}
                  onToggle={() => update('particles', !settings.particles)}
                />
                <ToggleRow
                  label="Walk Head Bob"
                  checked={settings.headBob}
                  onToggle={() => update('headBob', !settings.headBob)}
                />
                <ToggleRow
                  label="Companion 3D Nametag"
                  checked={settings.showNametag}
                  onToggle={() => update('showNametag', !settings.showNametag)}
                />
              </div>
            </>
          )}

          {tab === 'controls' && (
            <>
              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Mouse &amp; Touch Look Sensitivity</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {settings.mouseSensitivity.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.05}
                  value={settings.mouseSensitivity}
                  onChange={(e) => update('mouseSensitivity', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Movement Speed Multiplier</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {settings.speedMultiplier.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={2.0}
                  step={0.05}
                  value={settings.speedMultiplier}
                  onChange={(e) => update('speedMultiplier', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <ToggleRow
                label="Invert Look Y-Axis"
                checked={settings.invertY}
                onToggle={() => update('invertY', !settings.invertY)}
              />

              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Mobile On-Screen Touch Controls</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['auto', 'on', 'off'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => update('touchControls', mode)}
                      className={`flex min-h-[38px] items-center justify-center rounded-lg border px-2 py-1.5 font-medium capitalize cursor-pointer ${
                        settings.touchControls === mode
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {mode === 'auto' ? 'Auto Detect' : mode === 'on' ? 'Always On' : 'Off'}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'ai_audio' && (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <ToggleRow
                    label="Sound Effects"
                    checked={settings.soundEnabled}
                    onToggle={() => update('soundEnabled', !settings.soundEnabled)}
                    icon={<Volume2 className="h-3.5 w-3.5 text-slate-400" />}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => soundEngine.playChime()}
                  className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Test Sound
                </button>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Master Volume</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {Math.round(settings.volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.volume}
                  onChange={(e) => update('volume', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <ToggleRow
                  label="Ambient Soundtrack"
                  checked={settings.musicEnabled}
                  onToggle={() => update('musicEnabled', !settings.musicEnabled)}
                  icon={<Music className="h-3.5 w-3.5 text-sky-400" />}
                />
                <ToggleRow
                  label="Weather & World Ambience"
                  checked={settings.ambientEnabled}
                  onToggle={() => update('ambientEnabled', !settings.ambientEnabled)}
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Soundtrack Music Volume</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {Math.round(settings.musicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.musicVolume}
                  onChange={(e) => update('musicVolume', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <ToggleRow
                      label="Companion Voice (Young Boy)"
                      checked={settings.voiceEnabled}
                      onToggle={() => update('voiceEnabled', !settings.voiceEnabled)}
                      icon={<Bot className="h-3.5 w-3.5 text-emerald-400" />}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => companionVoice.testVoice()}
                    disabled={!companionVoice.isSupported()}
                    className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Test Voice
                  </button>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-slate-300">
                    <span>Voice Volume</span>
                    <span className="font-mono-tabular text-emerald-300">
                      {Math.round(settings.voiceVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.voiceVolume}
                    onChange={(e) => update('voiceVolume', Number(e.target.value))}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Voice Language
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto (EN / BN)' },
                        { id: 'en', label: 'English' },
                        { id: 'bn', label: 'Bangla' },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => update('voiceLanguage', lang.id)}
                        className={`flex min-h-[36px] items-center justify-center rounded-lg border px-2 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                          settings.voiceLanguage === lang.id
                            ? 'border-emerald-400 bg-emerald-950/70 text-white'
                            : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                  {settings.voiceLanguage === 'bn' && !companionVoice.hasBanglaVoice() && (
                    <div className="mt-1.5 text-[11px] text-amber-300/90">
                      No Bangla voice found in this browser; task updates will fall back cleanly to English.
                    </div>
                  )}
                </div>

                {companionVoice.getAvailableVoices().length > 0 && (
                  <div>
                    <label
                      htmlFor="companion-voice-select"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                    >
                      Voice Profile
                    </label>
                    <select
                      id="companion-voice-select"
                      value={settings.voiceName}
                      onChange={(e) => update('voiceName', e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none cursor-pointer"
                    >
                      <option value="">Auto Best Young Boy Voice</option>
                      {companionVoice.getAvailableVoices().map((v) => (
                        <option key={`${v.name}-${v.lang}`} value={v.name}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Companion Build Speed</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {settings.companionBuildSpeed.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={settings.companionBuildSpeed}
                  onChange={(e) => update('companionBuildSpeed', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Companion Behavior Mode (B)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'roam', label: 'Free Will' },
                      { id: 'follow', label: 'Follow' },
                      { id: 'stay', label: 'Stay' },
                      { id: 'pilot', label: 'Manual' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSetBehaviorMode(m.id)}
                      className={`flex min-h-[38px] items-center justify-center rounded-lg border px-2 py-1.5 font-medium whitespace-nowrap cursor-pointer ${
                        behaviorMode === m.id
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <ToggleRow
                  label="Auto-Report Task Results"
                  checked={settings.autoReportTasks}
                  onToggle={() => update('autoReportTasks', !settings.autoReportTasks)}
                />
                <ToggleRow
                  label="Auto Visual Self-Check"
                  checked={settings.autoSelfCheck}
                  onToggle={() => update('autoSelfCheck', !settings.autoSelfCheck)}
                />
                <ToggleRow
                  label="Companion 3D Nametag"
                  checked={settings.showNametag}
                  onToggle={() => update('showNametag', !settings.showNametag)}
                />
              </div>

              {onClearLearnedMemory && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/75 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200">
                      Companion Learned Memory ({learnedMemoryCount} rules)
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Long-term rules, style preferences &amp; place names kept across chats
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClearLearnedMemory}
                    disabled={learnedMemoryCount === 0}
                    className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-rose-500/50 hover:text-rose-200 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Clear Memory
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'api_keys' && (
            <>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs font-bold text-emerald-300">
                    Connect Your Own API Keys (Browser-Only)
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-300">
                    {connectedCloudCount > 0
                      ? `${connectedCloudCount} cloud models ready`
                      : 'Local AI ready'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-300">
                  Keys you paste here are saved strictly inside{' '}
                  <span className="font-semibold text-white">this PC / browser only</span>{' '}
                  (<code className="text-emerald-300">localStorage</code>) and connect straight
                  from your browser—ideal for playing on public Cloudflare/GitHub hosting with your
                  own key.
                </p>
                {modelsNote && (
                  <div className="text-[11px] text-slate-400 break-words">{modelsNote}</div>
                )}
              </div>

              {(
                [
                  {
                    field: 'geminiKey' as const,
                    revealKey: 'gemini' as const,
                    label: 'Google Gemini API Key',
                    placeholder: 'AIzaSy...',
                    hint: 'Free key at aistudio.google.com/apikey (supports vision screenshots & Gemini 2.5 / Gemma 4)',
                  },
                  {
                    field: 'groqKey' as const,
                    revealKey: 'groq' as const,
                    label: 'Groq API Key',
                    placeholder: 'gsk_...',
                    hint: 'Free key at console.groq.com/keys (ultra-fast GPT-OSS 120B, Qwen & Llama)',
                  },
                  {
                    field: 'openRouterKey' as const,
                    revealKey: 'openrouter' as const,
                    label: 'OpenRouter API Key',
                    placeholder: 'sk-or-v1-...',
                    hint: 'Free key at openrouter.ai/keys (Nemotron Ultra 550B & :free models)',
                  },
                ] as const
              ).map((item) => {
                const savedVal = userApiKeys[item.field];
                const draftVal = draftKeys[item.field];
                const revealed = revealKeys[item.revealKey];
                return (
                  <div
                    key={item.field}
                    className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`api-key-${item.field}`}
                        className="font-medium text-slate-100"
                      >
                        {item.label}
                      </label>
                      <span
                        className={`font-mono-tabular text-[11px] ${
                          savedVal ? 'text-emerald-300' : 'text-slate-500'
                        }`}
                      >
                        {savedVal ? `Saved: ${maskApiKey(savedVal)}` : 'Not set'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id={`api-key-${item.field}`}
                        type={revealed ? 'text' : 'password'}
                        autoComplete="off"
                        spellCheck={false}
                        value={draftVal}
                        onChange={(e) =>
                          setDraftKeys((prev) => ({ ...prev, [item.field]: e.target.value }))
                        }
                        placeholder={item.placeholder}
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealKeys((prev) => ({
                            ...prev,
                            [item.revealKey]: !prev[item.revealKey],
                          }))
                        }
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500 cursor-pointer"
                        title={revealed ? 'Hide key' : 'Show key'}
                        aria-label={revealed ? `Hide ${item.label}` : `Show ${item.label}`}
                      >
                        {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      {draftVal && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftKeys((prev) => ({ ...prev, [item.field]: '' }))
                          }
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-400 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                          title="Clear field"
                          aria-label={`Clear ${item.label}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">{item.hint}</div>
                  </div>
                );
              })}

              {keyStatusMsg && (
                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/60 px-3 py-2 text-xs text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{keyStatusMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={isRefreshingModels}
                  onClick={async () => {
                    setDraftKeys({ ...EMPTY_USER_API_KEYS });
                    setKeyStatusMsg(null);
                    await onClearUserApiKeys();
                    setKeyStatusMsg('Cleared browser-saved API keys.');
                  }}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-1.5 text-xs font-medium text-rose-200 hover:border-rose-400 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Saved Keys</span>
                </button>

                <button
                  type="button"
                  disabled={isRefreshingModels}
                  onClick={async () => {
                    setKeyStatusMsg(null);
                    await onSaveUserApiKeys(draftKeys);
                    setKeyStatusMsg(
                      hasAnyUserApiKey(draftKeys)
                        ? 'Keys saved in this browser and models refreshed!'
                        : 'Saved empty browser keys (using server keys if available, or Local AI).'
                    );
                  }}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {isRefreshingModels ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isRefreshingModels ? 'Connecting & Testing...' : 'Save Keys & Connect'}
                  </span>
                </button>
              </div>
            </>
          )}

          {tab === 'about' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/60 via-slate-900/95 to-slate-950 p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-display text-base font-bold tracking-wide text-white">
                      MineAI World
                    </div>
                    <div className="text-[11px] text-emerald-300 font-medium">
                      3D Voxel Sandbox &amp; Embodied AI Companion
                    </div>
                  </div>
                  <span className="rounded-md border border-emerald-500/40 bg-emerald-950/80 px-2 py-0.5 font-mono-tabular text-[10px] text-emerald-300 shrink-0">
                    Three.js + WebGL
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  MineAI World is an interactive 3D voxel sandbox where an autonomous, embodied AI
                  companion explores alongside you, perceives the terrain in 360°, inspects your
                  crosshair target and screenshots, and constructs houses, domes, Redstone
                  circuits, drivable vehicles, working MineOS computers, and helper bots in real
                  time.
                </p>
              </div>

              <div className="rounded-xl border border-sky-500/30 bg-slate-900/85 p-3.5 space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                  Creator &amp; Developer
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-display text-sm font-bold text-white">
                      Md Abir Hossain
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Game Architecture · 3D Voxel Engine · Embodied AI Orchestration
                    </div>
                  </div>
                  <Sparkles className="h-5 w-5 text-sky-400 shrink-0" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 font-display text-[11px] font-bold text-emerald-300">
                    <Layers className="h-3.5 w-3.5" />
                    <span>World &amp; Physics</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {BLOCK_TYPES.length} materials, 7 block shapes, 14 procedural geometric builders,
                    Redstone power networks, fire/rain/TNT/rocket physics, World Radar teleport,
                    and 4 biome presets.
                  </p>
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 font-display text-[11px] font-bold text-indigo-300">
                    <Cpu className="h-3.5 w-3.5" />
                    <span>Hybrid AI Engine</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    Multi-provider orchestration supporting Google Gemini &amp; Gemma 4, Groq LPU,
                    OpenRouter free models, and unlimited WebGPU/WASM local browser AI.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-[11px] text-slate-400">
                Built &amp; Copyright © 2026{' '}
                <span className="font-semibold text-slate-200">Md Abir Hossain</span> · Non-Commercial
                (<span className="font-semibold text-emerald-300">PolyForm Noncommercial 1.0.0</span>{' '}
                &amp; <span className="font-semibold text-emerald-300">CC BY-NC-SA 4.0</span>). Save
                worlds locally or export JSON anytime, and connect your own API keys in the{' '}
                <button
                  type="button"
                  onClick={() => setTab('api_keys')}
                  className="text-emerald-300 underline hover:text-emerald-200 cursor-pointer"
                >
                  API Keys
                </button>{' '}
                tab.
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800 pt-3 shrink-0">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_GAME_SETTINGS })}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-lg bg-emerald-600 px-5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

const ToggleRow: React.FC<{
  label: string;
  checked: boolean;
  onToggle: () => void;
  icon?: React.ReactNode;
}> = ({ label, checked, onToggle, icon }) => (
  <button
    type="button"
    onClick={onToggle}
    className={`flex min-h-[40px] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
      checked
        ? 'border-emerald-500/50 bg-emerald-950/50 text-slate-100'
        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
    }`}
  >
    <span className="flex items-center gap-1.5 truncate">
      {icon}
      <span className="truncate">{label}</span>
    </span>
    <span
      className={`font-mono-tabular text-[11px] font-semibold shrink-0 ${
        checked ? 'text-emerald-300' : 'text-slate-500'
      }`}
    >
      {checked ? 'ON' : 'OFF'}
    </span>
  </button>
);

interface WorldsModalProps {
  currentPreset: WorldPreset;
  activeWorldName: string;
  slots: WorldSaveSlotMeta[];
  onSaveWorld: (name: string) => void;
  onLoadWorld: (id: string) => void;
  onDeleteWorld: (id: string) => void;
  onCreateNewWorld: (preset: WorldPreset) => void;
  onExportJson: () => void;
  onImportJson: (state: SerializedWorldState) => void;
  onClose: () => void;
}

const PRESETS: Array<{ id: WorldPreset; label: string; desc: string }> = [
  { id: 'classic', label: 'Classic Biomes', desc: 'Rolling hills, river & oak groves' },
  { id: 'flat', label: 'Flat Creative', desc: 'Level green plains for mega builds' },
  { id: 'alpine', label: 'Alpine Peaks', desc: 'High ridges, stone cliffs & lakes' },
  { id: 'desert', label: 'Desert Oasis', desc: 'Dunes, sandstone ridges & oasis pond' },
];

export const WorldsModal: React.FC<WorldsModalProps> = ({
  currentPreset,
  activeWorldName,
  slots,
  onSaveWorld,
  onLoadWorld,
  onDeleteWorld,
  onCreateNewWorld,
  onExportJson,
  onImportJson,
  onClose,
}) => {
  const [worldName, setWorldName] = useState(activeWorldName || 'My MineAI World');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SerializedWorldState;
      if (!parsed || !Array.isArray(parsed.diffs)) {
        throw new Error('Invalid world save file format.');
      }
      onImportJson(parsed);
      onClose();
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : 'Failed to read world JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-label="Worlds and Saves"
    >
      <div className="w-[520px] max-w-full max-h-[85vh] flex flex-col rounded-xl border border-white/10 bg-slate-950/95 p-4 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-400" />
            <h3 className="font-display text-sm font-bold tracking-wide">
              World Saves &amp; New World
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            aria-label="Close worlds manager"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex-1 space-y-4 overflow-y-auto pr-1 text-xs">
          {/* Save Current Progress */}
          <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-2">
            <div className="font-display text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Save Current World Progress
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={worldName}
                onChange={(e) => setWorldName(e.target.value)}
                placeholder="World save name..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onSaveWorld(worldName.trim() || 'Untitled World')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save Slot</span>
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onExportJson}
                className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>Export .JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="h-3 w-3" />
                <span>Import .JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
            {importError && <p className="text-[11px] text-rose-400">{importError}</p>}
          </div>

          {/* Saved Slots */}
          <div className="space-y-2">
            <div className="font-display text-[11px] font-bold uppercase tracking-wider text-sky-400">
              Saved Worlds ({slots.length})
            </div>
            {slots.length === 0 ? (
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-3 text-slate-400">
                No saved worlds yet. Click Save Slot above to preserve your builds, Redstone, bots, and companion memory.
              </div>
            ) : (
              <div className="space-y-1.5">
                {slots.map((slot) => (
                  <div
                    key={slot.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">{slot.name}</div>
                      <div className="font-mono-tabular text-[11px] text-slate-400 truncate">
                        {slot.preset} · {slot.blockCount} edits · {slot.structureCount} builds ·{' '}
                        {new Date(slot.updatedAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadWorld(slot.id);
                          onClose();
                        }}
                        className="rounded-md border border-emerald-500/40 bg-emerald-950/70 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-900 whitespace-nowrap cursor-pointer"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWorld(slot.id)}
                        className="rounded-md border border-slate-700 bg-slate-950 p-1 text-slate-400 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                        title="Delete saved world"
                        aria-label={`Delete ${slot.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Create New World */}
          <div className="space-y-2">
            <div className="font-display text-[11px] font-bold uppercase tracking-wider text-amber-400">
              Create New World
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onCreateNewWorld(p.id);
                    onClose();
                  }}
                  className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                    currentPreset === p.id
                      ? 'border-emerald-500/50 bg-slate-900 text-slate-100'
                      : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:border-slate-600'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-xs">{p.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{p.desc}</div>
                  </div>
                  <Plus className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
