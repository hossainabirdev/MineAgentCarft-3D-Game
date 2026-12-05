import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  Feather,
  HelpCircle,
  Lock,
  Moon,
  Orbit,
  RotateCcw,
  Sun,
  Sunset,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CompanionChatDrawer,
  type ChatMessage,
} from './components/CompanionChatDrawer';
import { HotbarDock } from './components/HotbarDock';
import {
  HOTBAR_BLOCKS,
  MODEL_OPTIONS,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type CompanionBehaviorMode,
  type CompanionChatResponse,
  type ModelOption,
  type ModelPreference,
  type ModelsApiResponse,
} from './types/game';
import {
  VoxelGameEngine,
  type CameraMode,
  type TimeOfDay,
} from './world/VoxelGameEngine';
import { soundEngine } from './world/sound';
import { runLocalHfCompanionTurn } from './ai/localHfClient';

function formatNow(): string {
  const d = new Date();
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const CAMERA_MODE_LABEL: Record<CameraMode, string> = {
  first: '1st Person',
  third: '3rd Person',
  orbit: 'Orbit View',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VoxelGameEngine | null>(null);
  const companionLabelRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [previews, setPreviews] = useState<Partial<Record<BlockType, string>>>({});
  const [selectedBlock, setSelectedBlock] = useState<BlockType>('oak_planks');
  const [selectedShape, setSelectedShape] = useState<BlockShape>('cube');
  const [selectedFacing, setSelectedFacing] = useState<BlockFacing>('n');
  const [toolMode, setToolMode] = useState<'auto' | 'place' | 'mine'>('auto');
  const [coords, setCoords] = useState({ x: 0, y: 4, z: 6, facing: 'North (-Z)' });
  const [pointerLocked, setPointerLocked] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('first');
  const [flyMode, setFlyMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('day');
  const [showControls, setShowControls] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [companionStatus, setCompanionStatus] = useState({
    busy: false,
    label: 'Free Will',
    progress: 1,
  });
  const [behaviorMode, setBehaviorMode] = useState<CompanionBehaviorMode>('roam');
  const [availableModels, setAvailableModels] = useState<ModelOption[]>(MODEL_OPTIONS);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);
  const [modelsNote, setModelsNote] = useState<string | null>(null);
  const [modelPreference, setModelPreference] = useState<ModelPreference>(
    'hf:onnx-community/gemma-3-1b-it-ONNX-GQA'
  );
  const userChangedModelRef = useRef(false);

  const [chatMinimized, setChatMinimized] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendingLabel, setSendingLabel] = useState('Planning blocks in world...');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'Hello! I am right here in the world with you. Tell me anything you want to talk about or build with blocks—houses, towers, bridges, pixel art, or clearing terrain—and I will walk over and build it in real time.',
      timestamp: formatNow(),
    },
  ]);

  const chatMinimizedRef = useRef(chatMinimized);
  chatMinimizedRef.current = chatMinimized;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const activeAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = new VoxelGameEngine(container, {
      onCoordsChange: (next) => setCoords(next),
      onCompanionStatus: (status) => setCompanionStatus(status),
      onBehaviorModeChange: (mode) => setBehaviorMode(mode),
      onPointerLockChange: (locked) => setPointerLocked(locked),
      onFlyModeChange: (flying) => setFlyMode(flying),
      onCameraModeChange: (mode) => setCameraMode(mode),
      onShapeChange: (shape, facing) => {
        setSelectedShape(shape);
        setSelectedFacing(facing);
      },
      onWebglError: (msg) => setWebglError(msg),
    });

    engineRef.current = engine;
    engine.setCompanionLabelElement(companionLabelRef.current);
    setPreviews(engine.getBlockPreviews());

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const loadFilteredModels = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setIsRefreshingModels(true);
    try {
      const res = await fetch(`/api/models${forceRefresh ? '?refresh=1' : ''}`);
      const data = (await res.json()) as ModelsApiResponse;
      if (Array.isArray(data?.models) && data.models.length > 0) {
        setAvailableModels(data.models);
        const hasWorkingCloud = data.models.some(
          (m) => m.group !== 'auto' && m.group !== 'local_hf'
        );
        if (hasWorkingCloud && !userChangedModelRef.current) {
          setModelPreference('auto');
        } else {
          setModelPreference((prev) =>
            data.models.some((m) => m.id === prev) ? prev : hasWorkingCloud ? 'auto' : prev
          );
        }
        const notes = [
          data.providers?.groq?.note ? `Groq: ${data.providers.groq.note}` : '',
          data.providers?.google?.note ? `Google: ${data.providers.google.note}` : '',
          data.providers?.openrouter?.note ? `OpenRouter: ${data.providers.openrouter.note}` : '',
        ].filter(Boolean);
        setModelsNote(notes.length > 0 ? notes.join(' · ') : null);
      }
    } catch {
      // keep existing fallback models if offline
    } finally {
      setIsRefreshingModels(false);
    }
  }, []);

  useEffect(() => {
    void loadFilteredModels(false);
  }, [loadFilteredModels]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        const block = HOTBAR_BLOCKS[idx];
        if (block) {
          setSelectedBlock(block);
          engineRef.current?.setSelectedBlock(block);
        }
      } else if (e.code === 'KeyT') {
        e.preventDefault();
        engineRef.current?.unlockPointer();
        setChatMinimized(false);
        setUnreadCount(0);
        setTimeout(() => chatInputRef.current?.focus(), 20);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setChatMinimized((prev) => {
          if (prev) setUnreadCount(0);
          return !prev;
        });
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        setShowControls((prev) => {
          const next = !prev;
          if (next) engineRef.current?.unlockPointer();
          return next;
        });
      } else if (e.key === 'Escape') {
        setShowControls(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectBlock = useCallback((block: BlockType) => {
    setSelectedBlock(block);
    engineRef.current?.setSelectedBlock(block);
  }, []);

  const handleCycleTimeOfDay = () => {
    const order: TimeOfDay[] = ['day', 'sunset', 'night'];
    const next = order[(order.indexOf(timeOfDay) + 1) % order.length];
    setTimeOfDay(next);
    engineRef.current?.setTimeOfDay(next);
  };

  const handleCycleCameraMode = () => {
    engineRef.current?.cycleCameraMode();
  };

  const handleToggleCursorLock = () => {
    if (pointerLocked) {
      engineRef.current?.unlockPointer();
    } else {
      setShowControls(false);
      engineRef.current?.lockPointer();
    }
  };

  const handleChangeToolMode = useCallback((mode: 'auto' | 'place' | 'mine') => {
    setToolMode(mode);
    if (engineRef.current) {
      engineRef.current.toolMode = mode;
    }
  }, []);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    soundEngine.enabled = next;
  };

  const handleUndoAI = () => {
    engineRef.current?.world.undoLastBatch();
  };

  const handleSelectShape = useCallback((shape: BlockShape) => {
    setSelectedShape(shape);
    engineRef.current?.setSelectedShape(shape);
  }, []);

  const handleRotateFacing = useCallback(() => {
    engineRef.current?.rotateFacing();
  }, []);

  const handleResetWorld = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.companion.cancelQueue(engine.world);
    engine.resetWorldEntities();
    engine.world.resetWorld();
    engine.resetPlayerPosition();
    engine.companion.spawnAt(0, 0, engine.world);
  };

  const sendPromptToCompanion = useCallback(
    async (trimmed: string, retryErrorId?: string, overrideModel?: ModelPreference) => {
      if (!trimmed) return;
      const activeModel = overrideModel ?? modelPreference;

      // Supersede any in-flight AI request so new instructions never queue up or get ignored
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
      const mySeq = ++requestSeqRef.current;

      // Instant local preemption if user explicitly commands stop/halt mid-build
      const isPureStop = /^(?:stop|cancel|halt|abort|thamo|tham|bondho koro|off koro|bad dao)[!.\s]*$/i.test(
        trimmed
      );
      if (isPureStop && engineRef.current) {
        engineRef.current.companion.cancelQueue(engineRef.current.world);
      }

      const historySnapshot = messagesRef.current
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-40)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          text:
            m.role === 'assistant'
              ? m.text
                  .replace(/\[(?:Executed|Performed gesture|Queued walk)[^\]]*\]/gi, '')
                  .trim()
              : m.text,
        }))
        .filter((m) => m.text.length > 0);

      if (retryErrorId) {
        setMessages((prev) => prev.filter((m) => m.id !== retryErrorId));
      } else {
        const userMsg: ChatMessage = {
          id: `user-${Date.now()}-${mySeq}`,
          role: 'user',
          text: trimmed,
          timestamp: formatNow(),
        };
        setMessages((prev) => [...prev, userMsg]);
        setInputValue('');
      }

      if (isPureStop) {
        setIsSending(false);
        engineRef.current?.companion.setThinking(false);
        engineRef.current?.companion.triggerGesture('nod');
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}-${mySeq}`,
            role: 'assistant',
            text: 'Stopped right away. Tell me what you want me to do next!',
            timestamp: formatNow(),
          },
        ]);
        return;
      }

      setIsSending(true);
      setSendingLabel('Thinking & planning...');
      engineRef.current?.companion.setThinking(true);

      try {
        const worldContext = engineRef.current?.getWorldContextSnapshot() ?? {
          playerPos: { x: 0, y: 4, z: 6 },
          playerFacing: { dx: 0, dz: -1, cardinal: 'North (-Z)' },
          inFrontPos: { x: 0, y: 3, z: 0 },
          companionPos: { x: 0, y: 4, z: 0 },
          groundHeightGrid: [],
          placedStructuresSummary: '',
        };

        let data: CompanionChatResponse | null = null;

        if (activeModel.startsWith('hf:')) {
          setSendingLabel('Starting local HuggingFace AI...');
          data = await runLocalHfCompanionTurn({
            modelId: activeModel,
            message: trimmed,
            history: historySnapshot,
            worldContext,
            onStatus: (lbl) => {
              if (mySeq === requestSeqRef.current) setSendingLabel(lbl);
            },
          });
        } else {
          const payload = JSON.stringify({
            message: trimmed,
            history: historySnapshot,
            worldContext,
            modelPreference: activeModel,
          });

          const maxClientRetries = activeModel === 'auto' ? 2 : 0;

          for (let attempt = 0; attempt <= maxClientRetries; attempt++) {
            if (mySeq !== requestSeqRef.current) return;
            if (attempt > 0) {
              setSendingLabel(`Auto-retrying across working models (${attempt}/${maxClientRetries})...`);
              await new Promise((r) => setTimeout(r, 650));
            }
            if (mySeq !== requestSeqRef.current) return;

            const controller = new AbortController();
            activeAbortRef.current = controller;
            const timeoutId = window.setTimeout(() => controller.abort(), 90000);
            let res: Response;
            try {
              res = await fetch('/api/companion/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload,
                signal: controller.signal,
              });
            } catch (fetchErr: unknown) {
              if (mySeq !== requestSeqRef.current) return;
              if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
                if (attempt < maxClientRetries) continue;
                throw new Error('Request timed out while waiting for AI response. Please click Retry.');
              }
              if (attempt < maxClientRetries) continue;
              throw fetchErr;
            } finally {
              window.clearTimeout(timeoutId);
              if (activeAbortRef.current === controller) {
                activeAbortRef.current = null;
              }
            }

            if (mySeq !== requestSeqRef.current) return;

            const rawText = await res.text();
            let parsed: CompanionChatResponse | null = null;
            try {
              parsed = JSON.parse(rawText) as CompanionChatResponse;
            } catch {
              const isHtml = rawText.trimStart().startsWith('<');
              if (attempt < maxClientRetries) continue;
              throw new Error(
                isHtml
                  ? 'Server is briefly busy or restarting. Please wait a second and click Retry.'
                  : `Server returned an unexpected response (${res.status}). Please click Retry.`
              );
            }

            if (!res.ok || parsed.ok === false) {
              const isPermanent = /not configured|invalid key/i.test(parsed.error || '');
              if (activeModel === 'auto' && !isPermanent && parsed.transient !== false && attempt < maxClientRetries) {
                continue;
              }
              throw new Error(parsed.error || `Server error (${res.status})`);
            }

            data = parsed;
            break;
          }
        }

        if (mySeq !== requestSeqRef.current) return;

        if (!data) {
          throw new Error('Unable to reach companion right now. Please click Retry.');
        }

        const assistantMsg: ChatMessage = {
          id: `ai-${Date.now()}-${mySeq}`,
          role: 'assistant',
          text: data.reply,
          model: data.model,
          actionSummary: data.actionSummary,
          timestamp: formatNow(),
        };

        setMessages((prev) => [...prev, assistantMsg]);
        if (chatMinimizedRef.current) {
          setUnreadCount((c) => c + 1);
        }

        if (data.actions && data.actions.length > 0 && engineRef.current) {
          const isAdditive = /^(?:also|and\s+add|aro|r\s+ekta|finish|continue)\b/i.test(trimmed);
          const shouldInterrupt =
            Boolean(data.interrupt) ||
            data.actions.some(
              (a) =>
                a.kind === 'interrupt_task' ||
                a.kind === 'prepare_site' ||
                a.kind === 'move' ||
                a.kind === 'set_behavior_mode' ||
                a.kind === 'spawn_invention'
            ) ||
            !isAdditive;
          engineRef.current.enqueueCompanionActions(data.actions, { interrupt: shouldInterrupt });
        }
        soundEngine.playChime();
      } catch (err: unknown) {
        if (mySeq !== requestSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to reach companion.';
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}-${mySeq}`,
            role: 'error',
            text: msg,
            retryPrompt: trimmed,
            timestamp: formatNow(),
          },
        ]);
      } finally {
        if (mySeq === requestSeqRef.current) {
          setIsSending(false);
          setSendingLabel('Thinking & planning...');
          engineRef.current?.companion.setThinking(false);
        }
      }
    },
    [modelPreference]
  );

  const handleSendMessage = useCallback(() => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    void sendPromptToCompanion(trimmed);
  }, [inputValue, sendPromptToCompanion]);

  const handleRetryMessage = useCallback(
    (prompt: string, errorId: string) => {
      void sendPromptToCompanion(prompt, errorId);
    },
    [sendPromptToCompanion]
  );

  const handleSwitchToLocalAi = useCallback(
    (retryPrompt?: string, errorId?: string) => {
      const localModel: ModelPreference = 'hf:onnx-community/Qwen2.5-1.5B-Instruct';
      userChangedModelRef.current = true;
      setModelPreference(localModel);
      if (retryPrompt) {
        void sendPromptToCompanion(retryPrompt, errorId, localModel);
      }
    },
    [sendPromptToCompanion]
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      {/* Isolated WebGL Viewport Container */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="3D Voxel World"
      />

      {/* Fallback if WebGL context drops */}
      {webglError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6">
          <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 text-center">
            <h2 className="font-display text-lg font-bold text-slate-100">
              Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {/* Projected 3D Nametag above Companion Body */}
      <div
        ref={companionLabelRef}
        className="pointer-events-none absolute left-0 top-0 z-10 opacity-0 transition-opacity duration-150"
      >
        <div className="rounded-md border border-slate-700/90 bg-slate-950/90 px-2.5 py-1 text-center shadow-lg">
          <div className="font-display text-xs font-bold tracking-wide text-emerald-300 whitespace-nowrap">
            Companion
          </div>
          {(isSending || companionStatus.busy) && (
            <div className="text-[10px] text-slate-200 whitespace-nowrap">
              {isSending ? 'Thinking...' : companionStatus.label}
            </div>
          )}
        </div>
      </div>

      {/* Center Crosshair (active when cursor locked or 1st-person center aim) */}
      {(pointerLocked || cameraMode === 'first') && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative h-5 w-5 opacity-75">
            <span className="absolute left-1/2 top-0 h-full w-[2px] -translate-x-1/2 bg-white/90 shadow-sm" />
            <span className="absolute left-0 top-1/2 h-[2px] w-full -translate-y-1/2 bg-white/90 shadow-sm" />
          </div>
        </div>
      )}

      {/* Top-Left Compact HUD */}
      <header className="pointer-events-auto fixed left-4 top-4 z-20 flex flex-col gap-2 max-w-[calc(100vw-2rem)]">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/95 px-3.5 py-2 shadow-xl w-fit">
          <span className="font-display text-sm font-bold tracking-wide text-slate-100 whitespace-nowrap shrink-0">
            MineAI World
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="font-mono-tabular text-xs text-slate-300 whitespace-nowrap shrink-0">
            {coords.x}, {coords.y}, {coords.z} · {coords.facing}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleCursorLock}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              pointerLocked
                ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200'
                : 'border-slate-800 bg-slate-950/95 text-slate-200 hover:border-slate-600'
            }`}
            title="Lock or unlock mouse cursor (Shortcut: L or Esc)"
          >
            {pointerLocked ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{pointerLocked ? 'Unlock Cursor (L)' : 'Lock Cursor (L)'}</span>
          </button>

          <button
            type="button"
            onClick={handleCycleCameraMode}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              cameraMode !== 'first'
                ? 'border-indigo-500/60 bg-indigo-950/95 text-indigo-200'
                : 'border-slate-800 bg-slate-950/95 text-slate-200 hover:border-slate-600'
            }`}
            title="Switch Camera Mode: 1st Person / 3rd Person / Orbit (Shortcut: V)"
          >
            {cameraMode === 'first' ? (
              <Eye className="h-3.5 w-3.5" />
            ) : cameraMode === 'third' ? (
              <Camera className="h-3.5 w-3.5" />
            ) : (
              <Orbit className="h-3.5 w-3.5" />
            )}
            <span>{CAMERA_MODE_LABEL[cameraMode]} (V)</span>
          </button>

          <button
            type="button"
            onClick={() => engineRef.current?.toggleFlyMode()}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              flyMode
                ? 'border-sky-500/60 bg-sky-950/95 text-sky-200'
                : 'border-slate-800 bg-slate-950/95 text-slate-200 hover:border-slate-600'
            }`}
            title="Toggle Fly mode (F)"
          >
            <Feather className="h-3.5 w-3.5" />
            <span>{flyMode ? 'Fly: On' : 'Fly'}</span>
          </button>

          <button
            type="button"
            onClick={handleCycleTimeOfDay}
            className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/95 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap transition-colors cursor-pointer"
            title="Switch sky atmosphere (Day / Sunset / Night)"
          >
            {timeOfDay === 'day' ? (
              <Sun className="h-3.5 w-3.5 text-amber-300" />
            ) : timeOfDay === 'sunset' ? (
              <Sunset className="h-3.5 w-3.5 text-orange-400" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-sky-300" />
            )}
            <span className="capitalize">{timeOfDay}</span>
          </button>

          <button
            type="button"
            onClick={handleUndoAI}
            className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/95 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap transition-colors cursor-pointer"
            title="Undo last companion build"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Undo Build</span>
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            className="flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950/95 p-1.5 text-slate-200 hover:border-slate-600 transition-colors cursor-pointer"
            title={soundEnabled ? 'Mute sound' : 'Enable sound'}
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={handleResetWorld}
            className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/95 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-rose-500/50 hover:text-rose-200 whitespace-nowrap transition-colors cursor-pointer"
            title="Reset terrain to initial world"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => setShowControls((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              showControls
                ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200'
                : 'border-slate-800 bg-slate-950/95 text-slate-200 hover:border-slate-600'
            }`}
            title="View all game & camera controls (Shortcut: H)"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>Controls (H)</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-100/90 drop-shadow-sm hidden sm:block">
          WASD Move · V Camera · R Rotate Shape · L Mouse Lock · H Controls · L-Click Mine · R-Click Place · T Chat
        </p>
        {behaviorMode === 'pilot' && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-950/90 px-3 py-1.5 text-xs text-amber-200 shadow-lg w-fit">
            <span>Controlling Companion Body (WASD Move · Space Jump)</span>
            <button
              type="button"
              onClick={() => engineRef.current?.setCompanionBehaviorMode('roam')}
              className="rounded border border-amber-400/50 bg-amber-900/70 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-800 cursor-pointer"
            >
              Return to Player
            </button>
          </div>
        )}
      </header>

      {/* Interactive Controls Guide Panel */}
      {showControls && (
        <div
          className="pointer-events-auto fixed left-4 top-28 z-30 w-[440px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-700 bg-slate-950/95 p-4 text-slate-100 shadow-2xl"
          role="dialog"
          aria-label="Game Controls"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="font-display text-sm font-bold tracking-wide text-slate-100">
              Controls & Camera Guide
            </h3>
            <button
              type="button"
              onClick={() => setShowControls(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
              aria-label="Close controls guide"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Movement
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Walk / Strafe</span>
                <kbd className="font-mono-tabular text-slate-100">W A S D</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Sprint / Fly Down</span>
                <kbd className="font-mono-tabular text-slate-100">Shift</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Jump / Swim / Fly Up</span>
                <kbd className="font-mono-tabular text-slate-100">Space</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Toggle Fly</span>
                <kbd className="font-mono-tabular text-slate-100">F</kbd>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                Camera & Cursor
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Camera Mode</span>
                <kbd className="font-mono-tabular text-slate-100">V</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Zoom (3rd / Orbit)</span>
                <kbd className="font-mono-tabular text-slate-100">Scroll</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Lock / Unlock Mouse</span>
                <kbd className="font-mono-tabular text-slate-100">L / Esc</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Look (Unlocked)</span>
                <kbd className="font-mono-tabular text-slate-100">Drag</kbd>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Blocks & Tools
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Mine Block</span>
                <kbd className="font-mono-tabular text-slate-100">L-Click</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Place Block</span>
                <kbd className="font-mono-tabular text-slate-100">R-Click</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Select Hotbar</span>
                <kbd className="font-mono-tabular text-slate-100">1 - 9</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Toggle Redstone Switch</span>
                <kbd className="font-mono-tabular text-slate-100">E / R-Click</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Rotate Shape</span>
                <kbd className="font-mono-tabular text-slate-100">R</kbd>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-sky-400">
                AI Companion
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Focus Chat</span>
                <kbd className="font-mono-tabular text-slate-100">T</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Minimize Chat</span>
                <kbd className="font-mono-tabular text-slate-100">M</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Controls Guide</span>
                <kbd className="font-mono-tabular text-slate-100">H</kbd>
              </div>
            </div>
          </div>

          <p className="mt-2.5 text-[11px] text-slate-400">
            Tip: Press <span className="text-slate-200 font-medium">L</span> anytime to lock the cursor for FPS mouse-look, or press <span className="text-slate-200 font-medium">L / Esc</span> to unlock the cursor so you can click UI buttons, chat, or point-and-build freely.
          </p>
        </div>
      )}

      {/* Collapsible Side Chat Drawer */}
      <CompanionChatDrawer
        messages={messages}
        inputValue={inputValue}
        onInputChange={setInputValue}
        onSend={handleSendMessage}
        onRetry={handleRetryMessage}
        onSwitchToLocalAi={handleSwitchToLocalAi}
        isSending={isSending}
        sendingLabel={sendingLabel}
        companionStatus={companionStatus}
        behaviorMode={behaviorMode}
        onSelectBehaviorMode={(mode) => {
          engineRef.current?.setCompanionBehaviorMode(mode);
        }}
        onTriggerGesture={(gesture) => {
          engineRef.current?.companion.triggerGesture(gesture);
        }}
        modelPreference={modelPreference}
        availableModels={availableModels}
        isRefreshingModels={isRefreshingModels}
        modelsNote={modelsNote}
        onRefreshModels={() => {
          void loadFilteredModels(true);
        }}
        onSelectModelPreference={(nextModel) => {
          userChangedModelRef.current = true;
          setModelPreference(nextModel);
        }}
        minimized={chatMinimized}
        onToggleMinimize={() => {
          setChatMinimized((prev) => {
            if (prev) setUnreadCount(0);
            return !prev;
          });
        }}
        unreadCount={unreadCount}
        onStopBuild={() => {
          if (engineRef.current) {
            engineRef.current.companion.cancelQueue(engineRef.current.world);
          }
        }}
        onCallCompanion={() => {
          engineRef.current?.callCompanionToPlayer();
        }}
        inputRef={chatInputRef}
      />

      {/* Bottom Hotbar */}
      <HotbarDock
        selectedBlock={selectedBlock}
        onSelectBlock={handleSelectBlock}
        selectedShape={selectedShape}
        selectedFacing={selectedFacing}
        onSelectShape={handleSelectShape}
        onRotateFacing={handleRotateFacing}
        toolMode={toolMode}
        onChangeToolMode={handleChangeToolMode}
        previews={previews}
      />
    </div>
  );
}

