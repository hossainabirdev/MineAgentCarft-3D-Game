import React, { useRef, useState } from 'react';
import {
  Bot,
  Download,
  Gamepad2,
  Globe,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Sliders,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  DEFAULT_GAME_SETTINGS,
  type GameSettings,
  type SerializedWorldState,
  type WorldPreset,
  type WorldSaveSlotMeta,
} from '../types/game';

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
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

type SettingsTab = 'graphics' | 'controls' | 'ai_audio';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('graphics');

  const update = <K extends keyof GameSettings>(key: K, val: GameSettings[K]) => {
    onChange({ ...settings, [key]: val });
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-label="Game Settings"
    >
      <div className="w-[460px] max-w-full rounded-xl border border-white/10 bg-slate-950/95 p-4 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-emerald-400" />
            <h3 className="font-display text-sm font-bold tracking-wide">Game Settings</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-1">
          <button
            type="button"
            onClick={() => setTab('graphics')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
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
            className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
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
            className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'ai_audio'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span>Audio &amp; AI</span>
          </button>
        </div>

        <div className="mt-3 space-y-3 text-xs">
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
                  max={220}
                  step={5}
                  value={settings.renderDistance}
                  onChange={(e) => update('renderDistance', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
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
              </div>
            </>
          )}

          {tab === 'controls' && (
            <>
              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Mouse Sensitivity</span>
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
            </>
          )}

          {tab === 'ai_audio' && (
            <>
              <ToggleRow
                label="Sound Effects"
                checked={settings.soundEnabled}
                onToggle={() => update('soundEnabled', !settings.soundEnabled)}
                icon={<Volume2 className="h-3.5 w-3.5 text-slate-400" />}
              />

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
                  max={2.5}
                  step={0.1}
                  value={settings.companionBuildSpeed}
                  onChange={(e) => update('companionBuildSpeed', Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <ToggleRow
                  label="Auto-Report Task Results"
                  checked={settings.autoReportTasks}
                  onToggle={() => update('autoReportTasks', !settings.autoReportTasks)}
                />
                <ToggleRow
                  label="Companion 3D Nametag"
                  checked={settings.showNametag}
                  onToggle={() => update('showNametag', !settings.showNametag)}
                />
              </div>
            </>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_GAME_SETTINGS })}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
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
    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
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
