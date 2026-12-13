/**
 * MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
 * Proprietary software. No copying, modification, porting (including with AI),
 * rebranding, hosting or commercial use without prior written permission of
 * Md. Abir Hossain. See LICENSE in the repository root.
 * Ownership fingerprint: MAC-AH-2026-0FE938B72DACA833
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Anchor,
  ArrowDown,
  ArrowUp,
  Camera,
  Compass,
  Crosshair,
  Eye,
  Feather,
  Flame,
  Gauge,
  Globe,
  GripVertical,
  HelpCircle,
  Lock,
  Map as MapIcon,
  Moon,
  Orbit,
  Plane,
  Settings,
  Square,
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
  type PendingScreenshot,
} from './components/CompanionChatDrawer';
import {
  DeviceTerminalModal,
  type ActiveDeviceInfo,
} from './components/DeviceTerminalModal';
import {
  SettingsModal,
  WorldsModal,
  deleteWorldFromStorage,
  loadWorldFromStorage,
  loadWorldSlots,
  saveWorldToStorage,
  type SettingsTab,
} from './components/GameModals';
import { HotbarDock } from './components/HotbarDock';
import { MobileTouchControls } from './components/MobileTouchControls';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { WorldRadar } from './components/WorldRadar';
import {
  BLOCK_CATALOG,
  DEFAULT_GAME_SETTINGS,
  HOTBAR_BLOCKS,
  MODEL_OPTIONS,
  WORLD_BASE_SURFACE_Y,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type CarriedItem,
  type CompanionBehaviorMode,
  type CompanionChatRequest,
  type CompanionChatResponse,
  type ContraptionKind,
  type GameSettings,
  type ImageAttachment,
  type InventionVehicleType,
  type ModelOption,
  type ModelPreference,
  type ModelsApiResponse,
  type SerializedWorldState,
  type TaskExecutionReport,
  type ToolMode,
  type WeatherMode,
  type WorldPreset,
  type WorldSaveSlotMeta,
} from './types/game';
import {
  VoxelGameEngine,
  type CameraMode,
  type TimeOfDay,
} from './world/VoxelGameEngine';
import { soundEngine } from './world/sound';
import { companionVoice } from './ai/companionVoice';
import { runLocalHfCompanionTurn } from './ai/localHfClient';
import {
  clearUserApiKeys,
  hasAnyUserApiKey,
  loadUserApiKeys,
  saveUserApiKeys,
  type UserApiKeys,
} from './ai/userApiKeys';
import { discoverAndFilterModels, resetModelRegistryCache } from './server/modelRegistry';
import {
  createGoogleAiClient,
  runCompanionChatOrchestration,
} from './ai/companionOrchestrator';
import {
  addLearnedFact,
  clearLearnedMemory,
  extractAutoLearnedFacts,
  getMemoryPromptSnapshot,
  loadCompanionMemory,
  updateDigestFromMessages,
} from './ai/companionMemory';

const SETTINGS_STORAGE_KEY = 'mineai_settings_v1';
const HUD_LAYOUT_KEY = 'mineai_hud_layout_v1';

interface HudLayoutState {
  x: number;
  y: number;
  width: number | null;
}

function loadHudLayout(): HudLayoutState {
  try {
    const raw = localStorage.getItem(HUD_LAYOUT_KEY);
    if (!raw) return { x: 12, y: 12, width: null };
    const parsed = JSON.parse(raw) as Partial<HudLayoutState>;
    return {
      x: typeof parsed.x === 'number' && Number.isFinite(parsed.x) ? parsed.x : 12,
      y: typeof parsed.y === 'number' && Number.isFinite(parsed.y) ? parsed.y : 12,
      width:
        typeof parsed.width === 'number' && Number.isFinite(parsed.width)
          ? Math.max(140, Math.min(980, parsed.width))
          : null,
    };
  } catch {
    return { x: 12, y: 12, width: null };
  }
}

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAME_SETTINGS };
    return { ...DEFAULT_GAME_SETTINGS, ...(JSON.parse(raw) as Partial<GameSettings>) };
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

function formatCarriedLabel(item: CarriedItem | null): string | null {
  if (!item) return null;
  if (item.kind === 'block') {
    return BLOCK_CATALOG[item.type]?.label ?? item.type;
  }
  return item.name;
}

function formatTaskReportText(report: TaskExecutionReport): string {
  const matList = Object.entries(report.materials)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([type, count]) => `${BLOCK_CATALOG[type as BlockType]?.label ?? type}×${count}`)
    .join(', ');
  const parts: string[] = [];
  if (report.blocksPlaced > 0) parts.push(`placed ${report.blocksPlaced} blocks`);
  if (report.blocksRemoved > 0) parts.push(`removed ${report.blocksRemoved}`);
  if (report.blocksReplaced > 0) parts.push(`replaced ${report.blocksReplaced}`);
  if (report.spawned.length > 0) parts.push(`spawned ${report.spawned.join(', ')}`);
  if (report.interactions.length > 0) parts.push(report.interactions.join(', '));
  const boundsText = report.bounds
    ? ` at (${report.bounds.x1},${report.bounds.y1},${report.bounds.z1})..(${report.bounds.x2},${report.bounds.y2},${report.bounds.z2})`
    : '';
  const matText = matList ? ` [${matList}]` : '';
  if (report.status === 'interrupted') {
    return `Stopped "${report.label}": ${parts.join(', ') || '0 blocks placed'}${boundsText}${matText} (${report.remainingSkipped} remaining steps cancelled).`;
  }
  return `Verified "${report.label}": ${parts.join(', ') || 'finished'}${boundsText}${matText}.`;
}

function formatNow(): string {
  const d = new Date();
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function buildUserKeyHeaders(keys: UserApiKeys): Record<string, string> {
  const headers: Record<string, string> = {};
  if (keys.geminiKey?.trim()) headers['x-gemini-key'] = keys.geminiKey.trim();
  if (keys.groqKey?.trim()) headers['x-groq-key'] = keys.groqKey.trim();
  if (keys.openRouterKey?.trim()) headers['x-openrouter-key'] = keys.openRouterKey.trim();
  return headers;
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
  const [toolMode, setToolMode] = useState<ToolMode>('auto');
  const [coords, setCoords] = useState({
    x: 0,
    y: WORLD_BASE_SURFACE_Y + 1,
    z: 6,
    facing: 'North (-Z)',
  });
  const [pointerLocked, setPointerLocked] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('first');
  const [flyMode, setFlyMode] = useState(false);
  const [settings, setSettings] = useState<GameSettings>(() => loadSavedSettings());
  const [soundEnabled, setSoundEnabled] = useState(() => loadSavedSettings().soundEnabled);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('day');
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('clear');
  const [showControls, setShowControls] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('quick');
  const [showWorlds, setShowWorlds] = useState(false);
  const [showRadar, setShowRadar] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [worldSlots, setWorldSlots] = useState<WorldSaveSlotMeta[]>(() => loadWorldSlots());
  const [activeWorldId, setActiveWorldId] = useState<string>(() => `world-${Date.now()}`);
  const [activeWorldName, setActiveWorldName] = useState<string>('Classic World');
  const [worldPreset, setWorldPreset] = useState<WorldPreset>('classic');
  const [targetHint, setTargetHint] = useState<string | null>(null);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [playerCarrying, setPlayerCarrying] = useState<CarriedItem | null>(null);
  const [companionCarrying, setCompanionCarrying] = useState<CarriedItem | null>(null);
  const [activeDevice, setActiveDevice] = useState<ActiveDeviceInfo | null>(null);
  const [activeVehicle, setActiveVehicle] = useState<{
    id: string;
    name: string;
    type: Exclude<InventionVehicleType, 'none'>;
    speedKmh: number;
    altitude: number;
    lockedTarget?: string | null;
    flaresReady?: boolean;
  } | null>(null);
  const [activeContraption, setActiveContraption] = useState<{
    id: string;
    name: string;
    kind: ContraptionKind;
    floor?: number;
    totalFloors?: number;
    extended?: boolean;
    speedKmh?: number;
    piloting?: boolean;
  } | null>(null);
  const [hudLayout, setHudLayout] = useState<HudLayoutState>(() => loadHudLayout());
  const [hudDragging, setHudDragging] = useState(false);
  const [hudResizing, setHudResizing] = useState<'e' | 'w' | null>(null);
  const hudRef = useRef<HTMLElement | null>(null);
  const hudDragOffsetRef = useRef({ dx: 0, dy: 0 });
  const hudResizeStartRef = useRef<{
    dir: 'e' | 'w';
    startX: number;
    startPosX: number;
    startW: number;
  } | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [layoutResetSeq, setLayoutResetSeq] = useState(0);
  const [isTouchViewport, setIsTouchViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  });

  const [companionStatus, setCompanionStatus] = useState({
    busy: false,
    label: 'Free Will',
    progress: 1,
  });
  const [behaviorMode, setBehaviorMode] = useState<CompanionBehaviorMode>('roam');
  const [userApiKeys, setUserApiKeys] = useState<UserApiKeys>(() => loadUserApiKeys());
  const userApiKeysRef = useRef(userApiKeys);
  userApiKeysRef.current = userApiKeys;
  const backendAvailableRef = useRef<boolean | null>(null);
  const [availableModels, setAvailableModels] = useState<ModelOption[]>(MODEL_OPTIONS);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);
  const [modelsNote, setModelsNote] = useState<string | null>(null);
  const [modelPreference, setModelPreference] = useState<ModelPreference>(
    'gemini-3.1-flash-lite'
  );
  const userChangedModelRef = useRef(false);

  const [chatMinimized, setChatMinimized] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 640;
  });
  const [unreadCount, setUnreadCount] = useState(0);
  const [inputValue, setInputValue] = useState('');
  const [pendingScreenshot, setPendingScreenshot] = useState<PendingScreenshot | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [sendingLabel, setSendingLabel] = useState('Planning blocks in world...');
  const [learnedMemoryCount, setLearnedMemoryCount] = useState<number>(
    () => loadCompanionMemory().learnedFacts.length
  );
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'Hello! I am right here in the world with you. Tell me anything you want to talk about or build with blocks—houses, towers, bridges, pixel art, Redstone circuits, or carrying objects—and I will walk over and build it in real time.',
      timestamp: formatNow(),
    },
  ]);

  const chatMinimizedRef = useRef(chatMinimized);
  chatMinimizedRef.current = chatMinimized;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const availableModelsRef = useRef(availableModels);
  availableModelsRef.current = availableModels;
  const toastTimerRef = useRef<number | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const selfCheckAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const isSendingRef = useRef(isSending);
  isSendingRef.current = isSending;
  const modelPreferenceRef = useRef(modelPreference);
  modelPreferenceRef.current = modelPreference;
  const activeGoalRef = useRef<{
    id: number;
    goal: string;
    midChecked: boolean;
    finalChecked: boolean;
  } | null>(null);
  const suppressNextFinalSelfCheckRef = useRef(false);

  const handleAttachScreenshot = useCallback((shot: PendingScreenshot) => {
    setPendingScreenshot((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return shot;
    });
  }, []);

  const handleClearScreenshot = useCallback(() => {
    setPendingScreenshot((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const handleClearChat = useCallback(() => {
    companionVoice.stop();
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    if (selfCheckAbortRef.current) {
      selfCheckAbortRef.current.abort();
      selfCheckAbortRef.current = null;
    }
    activeGoalRef.current = null;
    suppressNextFinalSelfCheckRef.current = false;
    requestSeqRef.current++;
    setIsSending(false);
    setSendingLabel('Thinking & planning...');
    engineRef.current?.companion.setThinking(false);
    clearLearnedMemory();
    setLearnedMemoryCount(0);
    setPendingScreenshot((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setUnreadCount(0);
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'assistant',
        text: 'Started a fresh conversation with clean memory! Your 3D world is intact—tell me what to build or explore next.',
        timestamp: formatNow(),
      },
    ]);
  }, []);

  const handleStopCompanionTask = useCallback(() => {
    companionVoice.stop();
    // Cancel any in-flight AI request or self-check so late actions never arrive after clicking Stop
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    if (selfCheckAbortRef.current) {
      selfCheckAbortRef.current.abort();
      selfCheckAbortRef.current = null;
    }
    activeGoalRef.current = null;
    suppressNextFinalSelfCheckRef.current = false;
    requestSeqRef.current++;
    setIsSending(false);
    setSendingLabel('Thinking & planning...');
    if (engineRef.current) {
      engineRef.current.companion.setThinking(false);
      engineRef.current.companion.cancelQueue(engineRef.current.world);
    }
  }, []);

  const pushToast = useCallback((msg: string) => {
    setFeedbackToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setFeedbackToast(null);
    }, 2600);
  }, []);

  const detectBackendAvailable = useCallback(async (): Promise<boolean> => {
    if (backendAvailableRef.current !== null) return backendAvailableRef.current;
    try {
      const res = await fetch('/api/health', { method: 'GET' });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = (await res.json()) as { ok?: boolean };
        if (json?.ok === true) {
          backendAvailableRef.current = true;
          return true;
        }
      }
    } catch {
      // Static web hosting (Cloudflare Pages, GitHub Pages, Vite preview)
    }
    backendAvailableRef.current = false;
    return false;
  }, []);

  const executeCloudTurnHybrid = useCallback(
    async (req: CompanionChatRequest, signal?: AbortSignal): Promise<CompanionChatResponse> => {
      const keys = userApiKeysRef.current;
      const backendUp = await detectBackendAvailable();

      if (!backendUp) {
        return runCompanionChatOrchestration(req, keys, { isBrowser: true, signal });
      }

      const res = await fetch('/api/companion/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildUserKeyHeaders(keys),
        },
        body: JSON.stringify(req),
        signal,
      });
      const rawText = await res.text();
      let parsed: CompanionChatResponse | null = null;
      try {
        parsed = JSON.parse(rawText) as CompanionChatResponse;
      } catch {
        const isHtml = rawText.trimStart().startsWith('<');
        if (isHtml || res.status === 404 || res.status === 405) {
          backendAvailableRef.current = false;
          return runCompanionChatOrchestration(req, keys, { isBrowser: true, signal });
        }
        throw new Error(
          `Server returned an unexpected response (${res.status}). Please click Retry.`
        );
      }

      if (!res.ok) {
        return {
          ok: false,
          transient: parsed?.transient ?? true,
          error: parsed?.error || `Server error (${res.status})`,
          reply: '',
          actions: [],
          actionSummary: [],
        };
      }
      return parsed;
    },
    [detectBackendAvailable]
  );

  const runCompanionSelfCheck = useCallback(
    async (
      phase: 'mid_build' | 'final',
      info: {
        label: string;
        bounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
      }
    ) => {
      const engine = engineRef.current;
      const goalState = activeGoalRef.current;
      if (!engine || !goalState || !settingsRef.current.autoSelfCheck || isSendingRef.current) {
        return;
      }

      const pref = modelPreferenceRef.current;
      const hasCloud = availableModelsRef.current.some(
        (m) => m.group !== 'auto' && m.group !== 'local_hf'
      );
      if (pref.startsWith('hf:') && !hasCloud) return;
      const resolvedPref: ModelPreference = pref.startsWith('hf:') ? 'auto' : pref;

      if (selfCheckAbortRef.current) {
        selfCheckAbortRef.current.abort();
      }
      const controller = new AbortController();
      selfCheckAbortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 32000);

      try {
        const b = info.bounds;
        const eyeAttachment = b
          ? engine.captureEyeLookingAt(
              (b.x1 + b.x2) * 0.5,
              b.y1 + Math.max(1.5, (b.y2 - b.y1) * 0.45),
              (b.z1 + b.z2) * 0.5
            ) ?? undefined
          : engine.captureCompanionEyeImage() ?? undefined;

        const selfCheckAudit = b ? engine.auditZone(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2) : undefined;
        const memSnapshot = getMemoryPromptSnapshot();
        const baseContext = engine.getWorldContextSnapshot();
        const worldContext = {
          ...baseContext,
          ...(selfCheckAudit ? { selfCheckAudit } : {}),
          ...(memSnapshot.learnedMemorySummary
            ? { learnedMemorySummary: memSnapshot.learnedMemorySummary }
            : {}),
          ...(memSnapshot.conversationDigest
            ? { conversationDigest: memSnapshot.conversationDigest }
            : {}),
        };

        const shortHistory = messagesRef.current
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .slice(-6)
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            text: m.text.replace(/\[(?:Executed|Performed gesture|Queued walk)[^\]]*\]/gi, '').trim(),
          }))
          .filter((m) => m.text.length > 0);

        const parsed = await executeCloudTurnHybrid(
          {
            message:
              phase === 'mid_build'
                ? `Mid-build eye check for "${goalState.goal}". Inspect CompanionSight, SelfCheckAudit, StructureBlueprints & eye view.`
                : `Final build eye check for "${goalState.goal}". Verify completeness, doors/windows, roof, lighting & requested dimensions.`,
            history: shortHistory,
            worldContext,
            modelPreference: resolvedPref,
            ...(eyeAttachment ? { companionEyeAttachment: eyeAttachment } : {}),
            selfCheck: {
              userGoal: goalState.goal,
              phase,
              ...(b ? { bounds: b } : {}),
            },
          },
          controller.signal
        );

        if (!parsed?.ok || activeGoalRef.current?.id !== goalState.id || isSendingRef.current) {
          return;
        }

        if (Array.isArray(parsed.actions) && parsed.actions.length > 0 && engineRef.current) {
          if (phase === 'final') {
            suppressNextFinalSelfCheckRef.current = true;
          }
          engineRef.current.enqueueCompanionActions(parsed.actions, {
            interrupt: false,
            priority: phase === 'mid_build' ? 'front' : 'append',
          });
          setMessages((prev) => [
            ...prev,
            {
              id: `selfcheck-${Date.now()}`,
              role: 'assistant',
              text: parsed.reply,
              model: `Self-Check · ${parsed.model ?? 'Eye'}`,
              actionSummary: parsed.actionSummary,
              timestamp: formatNow(),
            },
          ]);
          if (chatMinimizedRef.current) {
            setUnreadCount((c) => c + 1);
          }
          soundEngine.playChime();
        } else if (phase === 'final') {
          pushToast('Visual self-check passed: structure looks solid');
        }
      } catch {
        // Silent fallback on abort/timeout/rate limit so self-check never disrupts gameplay
      } finally {
        window.clearTimeout(timeoutId);
        if (selfCheckAbortRef.current === controller) {
          selfCheckAbortRef.current = null;
        }
      }
    },
    [executeCloudTurnHybrid, pushToast]
  );

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    let engine: VoxelGameEngine | null = null;
    try {
      engine = new VoxelGameEngine(container, {
        onCoordsChange: (next) => setCoords(next),
        onCompanionStatus: (status) => setCompanionStatus(status),
        onBehaviorModeChange: (mode) => setBehaviorMode(mode),
        onPointerLockChange: (locked) => setPointerLocked(locked),
        onFlyModeChange: (flying) => setFlyMode(flying),
        onCameraModeChange: (mode) => setCameraMode(mode),
        onBlockSelectChange: (block, shape) => {
          setSelectedBlock(block);
          if (shape) setSelectedShape(shape);
        },
        onShapeChange: (shape, facing) => {
          setSelectedShape(shape);
          setSelectedFacing(facing);
        },
        onToolModeChange: (mode) => setToolMode(mode),
        onTimeOfDayChange: (tod) => setTimeOfDay(tod),
        onWeatherChange: (wx) => setWeatherMode(wx),
        onTargetHintChange: (hint) => setTargetHint(hint),
        onPlayerCarryingChange: (item) => setPlayerCarrying(item),
        onCompanionCarryingChange: (item) => setCompanionCarrying(item),
        onOpenDevice: (dev) => setActiveDevice(dev),
        onVehicleStateChange: (veh) => setActiveVehicle(veh),
        onContraptionStateChange: (ctr) => setActiveContraption(ctr),
        onFeedbackToast: (msg) => pushToast(msg),
        onMidBuildCheckpoint: (info) => {
          const goalState = activeGoalRef.current;
          if (!settingsRef.current.autoSelfCheck || !goalState || goalState.midChecked) return;
          goalState.midChecked = true;
          void runCompanionSelfCheck('mid_build', info);
        },
        onTaskReport: (report) => {
          if (settingsRef.current.autoReportTasks) {
            const hasVisibleAction =
              report.blocksPlaced > 0 ||
              report.blocksRemoved > 0 ||
              report.blocksReplaced > 0 ||
              report.spawned.length > 0 ||
              report.interactions.length > 0 ||
              report.status === 'interrupted';
            if (hasVisibleAction) {
              const reportMsg: ChatMessage = {
                id: `report-${report.id}`,
                role: 'assistant',
                text: formatTaskReportText(report),
                model: 'World Report',
                timestamp: formatNow(),
              };
              setMessages((prev) => [...prev, reportMsg]);
              if (chatMinimizedRef.current) {
                setUnreadCount((c) => c + 1);
              }
            }
          }

          const significantWorkDone =
            report.blocksPlaced >= 6 ||
            report.blocksRemoved >= 6 ||
            report.blocksReplaced >= 6 ||
            report.spawned.length > 0;
          if (report.status === 'completed' && significantWorkDone && !suppressNextFinalSelfCheckRef.current) {
            companionVoice.speakTaskFinished('completed', report.label);
          }

          if (
            report.status === 'completed' &&
            settingsRef.current.autoSelfCheck &&
            (report.blocksPlaced >= 120 || report.blocksRemoved + report.blocksReplaced >= 25)
          ) {
            if (suppressNextFinalSelfCheckRef.current) {
              suppressNextFinalSelfCheckRef.current = false;
              return;
            }
            const goalState = activeGoalRef.current;
            if (goalState && !goalState.finalChecked) {
              goalState.finalChecked = true;
              void runCompanionSelfCheck('final', {
                label: report.label,
                bounds: report.bounds,
              });
            }
          }
        },
        onLearnMemory: (fact, category) => {
          const nextMem = addLearnedFact(fact, category ?? 'preference');
          setLearnedMemoryCount(nextMem.learnedFacts.length);
          pushToast(`Learned: ${fact.slice(0, 64)}`);
        },
        onWebglError: (msg) => setWebglError(msg),
      });

      engineRef.current = engine;
      engine.setCompanionLabelElement(companionLabelRef.current);
      engine.applySettings(settingsRef.current);
      companionVoice.syncSettings({
        enabled: settingsRef.current.voiceEnabled ?? true,
        volume: settingsRef.current.voiceVolume ?? 0.9,
        language: settingsRef.current.voiceLanguage ?? 'auto',
        voiceName: settingsRef.current.voiceName ?? '',
        soundEnabled: settingsRef.current.soundEnabled,
      });
      setPreviews(engine.getBlockPreviews());
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not start 3D WebGL graphics. Please enable hardware acceleration or reload.';
      setWebglError(msg);
    }

    return () => {
      companionVoice.stop();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (selfCheckAbortRef.current) selfCheckAbortRef.current.abort();
      engine?.dispose();
      engineRef.current = null;
    };
  }, [pushToast, runCompanionSelfCheck]);

  const loadFilteredModels = useCallback(
    async (forceRefresh = false, keysOverride?: UserApiKeys) => {
      const keys = keysOverride ?? userApiKeysRef.current;
      const hasUserKeys = hasAnyUserApiKey(keys);
      if (forceRefresh || hasUserKeys) setIsRefreshingModels(true);
      try {
        let data: ModelsApiResponse | null = null;
        if (await detectBackendAvailable()) {
          try {
            const res = await fetch(`/api/models${forceRefresh ? '?refresh=1' : ''}`, {
              headers: buildUserKeyHeaders(keys),
            });
            const ct = res.headers.get('content-type') || '';
            if (res.ok && ct.includes('application/json')) {
              data = (await res.json()) as ModelsApiResponse;
            }
          } catch {
            backendAvailableRef.current = false;
          }
        }

        if (!data) {
          data = await discoverAndFilterModels(
            forceRefresh,
            (overrideKey) => createGoogleAiClient(overrideKey || keys.geminiKey || '', true),
            keys
          );
        }

        if (Array.isArray(data?.models) && data.models.length > 0) {
          setAvailableModels(data.models);
          const hasWorkingCloud = data.models.some(
            (m) => m.group !== 'auto' && m.group !== 'local_hf'
          );
          const hasDefaultGemini31 = data.models.some(
            (m) => m.id === 'gemini-3.1-flash-lite'
          );
          if (!userChangedModelRef.current && !keysOverride && hasDefaultGemini31) {
            setModelPreference('gemini-3.1-flash-lite');
          } else if (keysOverride && hasWorkingCloud) {
            setModelPreference(
              hasDefaultGemini31 ? 'gemini-3.1-flash-lite' : 'auto'
            );
          } else {
            setModelPreference((prev) => {
              if (data!.models.some((m) => m.id === prev)) return prev;
              if (hasDefaultGemini31) return 'gemini-3.1-flash-lite';
              if (hasWorkingCloud) return 'auto';
              return prev.startsWith('hf:') ? prev : 'hf:onnx-community/gemma-3-1b-it-ONNX-GQA';
            });
          }
          const notes = [
            data.providers?.groq?.note ? `Groq: ${data.providers.groq.note}` : '',
            data.providers?.google?.note ? `Google: ${data.providers.google.note}` : '',
            data.providers?.openrouter?.note ? `OpenRouter: ${data.providers.openrouter.note}` : '',
          ].filter(Boolean);
          if (notes.length > 0) {
            setModelsNote(notes.join(' · '));
          } else if (!hasWorkingCloud && !hasUserKeys && backendAvailableRef.current === false) {
            setModelsNote(
              'No browser API key saved yet — open Settings → API Keys to add your key, or use Free Local AI.'
            );
          } else {
            setModelsNote(null);
          }
        }
      } catch {
        // keep existing fallback models if offline
      } finally {
        setIsRefreshingModels(false);
      }
    },
    [detectBackendAvailable]
  );

  useEffect(() => {
    void loadFilteredModels(false);
  }, [loadFilteredModels]);

  const handleSaveUserApiKeys = useCallback(
    async (next: UserApiKeys) => {
      const saved = saveUserApiKeys(next);
      userApiKeysRef.current = saved;
      setUserApiKeys(saved);
      resetModelRegistryCache();
      await loadFilteredModels(true, saved);
      pushToast(
        hasAnyUserApiKey(saved)
          ? 'API keys saved in this browser'
          : 'Updated browser API keys'
      );
    },
    [loadFilteredModels, pushToast]
  );

  const handleClearUserApiKeys = useCallback(async () => {
    const cleared = clearUserApiKeys();
    userApiKeysRef.current = cleared;
    setUserApiKeys(cleared);
    resetModelRegistryCache();
    await loadFilteredModels(true, cleared);
    pushToast('Cleared browser-saved API keys');
  }, [loadFilteredModels, pushToast]);

  const openApiKeysSettings = useCallback(() => {
    engineRef.current?.unlockPointer();
    setShowControls(false);
    setShowWorlds(false);
    setSettingsInitialTab('api_keys');
    setShowSettings(true);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HUD_LAYOUT_KEY, JSON.stringify(hudLayout));
    } catch {
      // ignore quota
    }
  }, [hudLayout]);

  useEffect(() => {
    const checkViewport = () => {
      setIsTouchViewport(
        window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768
      );
    };
    const clampHud = () => {
      checkViewport();
      const rect = hudRef.current?.getBoundingClientRect();
      const w = rect?.width ?? 360;
      const h = rect?.height ?? 80;
      const maxX = Math.max(10, window.innerWidth - w - 10);
      const maxY = Math.max(10, window.innerHeight - h - 10);
      setHudLayout((prev) => {
        const nx = Math.max(10, Math.min(maxX, prev.x));
        const ny = Math.max(10, Math.min(maxY, prev.y));
        return nx === prev.x && ny === prev.y ? prev : { ...prev, x: nx, y: ny };
      });
    };
    window.addEventListener('resize', clampHud);
    return () => window.removeEventListener('resize', clampHud);
  }, []);

  useEffect(() => {
    if (!hudDragging) return;
    const onMove = (e: PointerEvent) => {
      const rect = hudRef.current?.getBoundingClientRect();
      const w = rect?.width ?? 560;
      const h = rect?.height ?? 110;
      const maxX = Math.max(10, window.innerWidth - w - 10);
      const maxY = Math.max(10, window.innerHeight - h - 10);
      setHudLayout((prev) => ({
        ...prev,
        x: Math.max(10, Math.min(maxX, e.clientX - hudDragOffsetRef.current.dx)),
        y: Math.max(10, Math.min(maxY, e.clientY - hudDragOffsetRef.current.dy)),
      }));
    };
    const onUp = () => setHudDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [hudDragging]);

  useEffect(() => {
    if (!hudResizing) return;
    const onMove = (e: PointerEvent) => {
      const st = hudResizeStartRef.current;
      if (!st) return;
      const dx = e.clientX - st.startX;
      const maxW = Math.min(980, window.innerWidth - 20);
      const rightEdge = st.startPosX + st.startW;
      let nextW = st.startW;
      let nextX = st.startPosX;
      if (st.dir === 'e') {
        nextW = Math.max(140, Math.min(maxW, st.startW + dx));
      } else {
        nextW = Math.max(140, Math.min(rightEdge - 10, st.startW - dx));
        nextX = rightEdge - nextW;
      }
      setHudLayout((prev) => ({ ...prev, x: nextX, width: Math.round(nextW) }));
    };
    const onUp = () => {
      hudResizeStartRef.current = null;
      setHudResizing(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [hudResizing]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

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
        if (e.shiftKey) {
          if (!showRadar || !mapExpanded) {
            engineRef.current?.unlockPointer();
            setShowControls(false);
            setShowSettings(false);
            setShowWorlds(false);
            setActiveDevice(null);
            setShowRadar(true);
            setMapExpanded(true);
          } else {
            setShowRadar(false);
            setMapExpanded(false);
          }
        } else {
          setChatMinimized((prev) => {
            if (prev) setUnreadCount(0);
            return !prev;
          });
        }
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        setShowSettings(false);
        setShowWorlds(false);
        setActiveDevice(null);
        setShowControls((prev) => {
          const next = !prev;
          if (next) engineRef.current?.unlockPointer();
          return next;
        });
      } else if (e.code === 'KeyK') {
        e.preventDefault();
        setShowControls(false);
        setShowWorlds(false);
        setActiveDevice(null);
        setSettingsInitialTab('quick');
        setShowSettings((prev) => {
          const next = !prev;
          if (next) engineRef.current?.unlockPointer();
          return next;
        });
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        setShowControls(false);
        setShowSettings(false);
        setActiveDevice(null);
        setShowWorlds((prev) => {
          const next = !prev;
          if (next) engineRef.current?.unlockPointer();
          return next;
        });
      } else if (e.code === 'KeyZ') {
        e.preventDefault();
        const undone = engineRef.current?.world.undoLastBatch();
        pushToast(undone ? 'Undid last companion build' : 'Nothing to undo');
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        engineRef.current?.callCompanionToPlayer();
        pushToast('Called companion to your position');
      } else if (e.code === 'KeyX') {
        e.preventDefault();
        handleStopCompanionTask();
        pushToast('Stopped active companion build');
      } else if (e.code === 'KeyB') {
        e.preventDefault();
        const modes: CompanionBehaviorMode[] = ['roam', 'follow', 'stay'];
        const curIdx = modes.indexOf(behaviorMode);
        const nextMode = modes[(curIdx + 1) % modes.length];
        engineRef.current?.setCompanionBehaviorMode(nextMode);
        pushToast(
          `Companion Mode: ${
            nextMode === 'roam' ? 'Free Will' : nextMode === 'follow' ? 'Follow' : 'Stay'
          }`
        );
      } else if (e.code === 'KeyN') {
        e.preventDefault();
        const order: TimeOfDay[] = ['day', 'sunset', 'night'];
        const nextTod = order[(order.indexOf(timeOfDay) + 1) % order.length];
        setTimeOfDay(nextTod);
        engineRef.current?.setTimeOfDay(nextTod);
        pushToast(`Time of day: ${nextTod}`);
      } else if (e.code === 'KeyU') {
        e.preventDefault();
        if (e.shiftKey) {
          if (!showRadar || !mapExpanded) {
            engineRef.current?.unlockPointer();
            setShowControls(false);
            setShowSettings(false);
            setShowWorlds(false);
            setActiveDevice(null);
            setShowRadar(true);
            setMapExpanded(true);
          } else {
            setShowRadar(false);
            setMapExpanded(false);
          }
        } else if (showRadar && mapExpanded) {
          setMapExpanded(false);
        } else {
          setShowRadar((prev) => !prev);
        }
      } else if (e.key === 'Escape') {
        setShowControls(false);
        setShowSettings(false);
        setShowWorlds(false);
        setShowRadar(false);
        setMapExpanded(false);
        setActiveDevice(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [behaviorMode, handleStopCompanionTask, mapExpanded, pushToast, showRadar, timeOfDay]);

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
      setShowSettings(false);
      setShowWorlds(false);
      engineRef.current?.lockPointer();
    }
  };

  const handleChangeToolMode = useCallback((mode: ToolMode) => {
    setToolMode(mode);
    if (engineRef.current) {
      engineRef.current.toolMode = mode;
    }
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    setSoundEnabled(next.soundEnabled);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
    engineRef.current?.applySettings(next);
    companionVoice.syncSettings({
      enabled: next.voiceEnabled ?? true,
      volume: next.voiceVolume ?? 0.9,
      language: next.voiceLanguage ?? 'auto',
      voiceName: next.voiceName ?? '',
      soundEnabled: next.soundEnabled,
    });
  }, []);

  const handleToggleSound = () => {
    const nextEnabled = !soundEnabled;
    handleUpdateSettings({ ...settings, soundEnabled: nextEnabled });
  };

  const handleUndoAI = () => {
    const undone = engineRef.current?.world.undoLastBatch();
    pushToast(undone ? 'Undid last companion build' : 'Nothing to undo');
  };

  const handleResetAllLayouts = useCallback(() => {
    try {
      localStorage.removeItem(HUD_LAYOUT_KEY);
    } catch {
      // ignore
    }
    setHudLayout({ x: 12, y: 12, width: null });
    setLayoutResetSeq((s) => s + 1);
    pushToast('Reset HUD, Chat, and Hotbar to default positions');
  }, [pushToast]);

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
    engine.companion.cancelQueue(engine.world, true);
    engine.resetWorldEntities();
    engine.world.resetWorld(worldPreset);
    engine.resetPlayerPosition();
    engine.companion.spawnAt(0, 0, engine.world);
    pushToast(`Reset ${worldPreset} terrain`);
  };

  const handleSaveWorldSlot = useCallback(
    (name: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      const state = engine.exportWorldState(activeWorldId, name);
      const nextSlots = saveWorldToStorage(state);
      setActiveWorldName(name);
      setWorldSlots(nextSlots);
      pushToast(`Saved "${name}"`);
    },
    [activeWorldId, pushToast]
  );

  const handleLoadWorldSlot = useCallback(
    (id: string) => {
      const engine = engineRef.current;
      const state = loadWorldFromStorage(id);
      if (!engine || !state) return;
      engine.importWorldState(state);
      setActiveWorldId(state.id);
      setActiveWorldName(state.name);
      setWorldPreset(state.preset || 'classic');
      setTimeOfDay(engine.timeOfDay);
    },
    []
  );

  const handleDeleteWorldSlot = useCallback((id: string) => {
    setWorldSlots(deleteWorldFromStorage(id));
  }, []);

  const handleCreateNewWorld = useCallback((preset: WorldPreset) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.createNewWorld(preset);
    const nextId = `world-${Date.now()}`;
    setActiveWorldId(nextId);
    setWorldPreset(preset);
    setActiveWorldName(`${preset[0].toUpperCase()}${preset.slice(1)} World`);
  }, []);

  const handleExportWorldJson = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const state = engine.exportWorldState(activeWorldId, activeWorldName);
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeWorldName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'mineai-world'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Exported world JSON');
  }, [activeWorldId, activeWorldName, pushToast]);

  const handleImportWorldJson = useCallback((state: SerializedWorldState) => {
    const engine = engineRef.current;
    if (!engine) return;
    const importId = state.id || `world-${Date.now()}`;
    const normalized: SerializedWorldState = { ...state, id: importId };
    engine.importWorldState(normalized);
    setActiveWorldId(importId);
    setActiveWorldName(normalized.name || 'Imported World');
    setWorldPreset(normalized.preset || 'classic');
    setTimeOfDay(engine.timeOfDay);
    setWorldSlots(saveWorldToStorage(normalized));
  }, []);

  const sendPromptToCompanion = useCallback(
    async (
      rawText: string,
      retryErrorId?: string,
      overrideModel?: ModelPreference,
      imageAttachment?: ImageAttachment
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed && !imageAttachment) return;
      const effectivePrompt =
        trimmed ||
        'Inspect this screenshot of MineAI World. Explain what you see and fix or build whatever is needed.';
      const activeModel = overrideModel ?? modelPreference;

      // Supersede any in-flight AI request or self-check so new instructions never collide
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
      if (selfCheckAbortRef.current) {
        selfCheckAbortRef.current.abort();
        selfCheckAbortRef.current = null;
      }
      const mySeq = ++requestSeqRef.current;

      // Instant local preemption only when user explicitly commands stop/halt mid-build
      const isPureStop = /^(?:stop|cancel|halt|abort|thamo|tham|bondho koro|off koro|bad dao)[!.\s]*$/i.test(
        effectivePrompt
      );
      if (isPureStop && engineRef.current) {
        activeGoalRef.current = null;
        suppressNextFinalSelfCheckRef.current = false;
        engineRef.current.companion.cancelQueue(engineRef.current.world);
      }

      const allValidTurns = messagesRef.current.filter(
        (m) => m.role === 'user' || m.role === 'assistant'
      );
      extractAutoLearnedFacts(effectivePrompt);
      updateDigestFromMessages(allValidTurns, 14);
      const memSnapshot = getMemoryPromptSnapshot();
      setLearnedMemoryCount(memSnapshot.factCount);

      const historySnapshot = allValidTurns
        .slice(-16)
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

      companionVoice.noteUserMessage(effectivePrompt);

      if (retryErrorId) {
        setMessages((prev) => prev.filter((m) => m.id !== retryErrorId));
      } else {
        const userMsg: ChatMessage = {
          id: `user-${Date.now()}-${mySeq}`,
          role: 'user',
          text: trimmed || 'Inspect attached screenshot',
          screenshotInspected: Boolean(imageAttachment),
          timestamp: formatNow(),
        };
        setMessages((prev) => [...prev, userMsg]);
        setInputValue('');
      }

      if (isPureStop) {
        setIsSending(false);
        engineRef.current?.companion.setThinking(false);
        engineRef.current?.companion.triggerGesture('nod');
        companionVoice.speakTaskFinished('interrupted');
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
        const baseContext = engineRef.current?.getWorldContextSnapshot() ?? {
          playerPos: { x: 0, y: WORLD_BASE_SURFACE_Y + 1, z: 6 },
          playerFacing: { dx: 0, dz: -1, cardinal: 'North (-Z)' },
          inFrontPos: { x: 0, y: WORLD_BASE_SURFACE_Y, z: 0 },
          companionPos: { x: 0, y: WORLD_BASE_SURFACE_Y + 1, z: 0 },
          groundHeightGrid: [],
          placedStructuresSummary: '',
        };
        const worldContext = {
          ...baseContext,
          ...(memSnapshot.learnedMemorySummary
            ? { learnedMemorySummary: memSnapshot.learnedMemorySummary }
            : {}),
          ...(memSnapshot.conversationDigest
            ? { conversationDigest: memSnapshot.conversationDigest }
            : {}),
        };

        let data: CompanionChatResponse | null = null;
        const hasCloudVision = availableModelsRef.current.some(
          (m) => m.group !== 'auto' && m.group !== 'local_hf'
        );

        if (activeModel.startsWith('hf:') && !imageAttachment) {
          setSendingLabel('Starting local HuggingFace AI...');
          data = await runLocalHfCompanionTurn({
            modelId: activeModel,
            message: effectivePrompt,
            history: historySnapshot,
            worldContext,
            onStatus: (lbl) => {
              if (mySeq === requestSeqRef.current) setSendingLabel(lbl);
            },
          });
        } else {
          if (activeModel.startsWith('hf:') && imageAttachment && !hasCloudVision) {
            throw new Error(
              'Local browser models are text-only. Open Settings → API Keys to connect a Gemini, Groq, or OpenRouter key to inspect screenshots.'
            );
          }
          const resolvedCloudPref: ModelPreference =
            activeModel.startsWith('hf:') && imageAttachment ? 'auto' : activeModel;
          const companionEyeAttachment =
            !imageAttachment && engineRef.current
              ? engineRef.current.captureCompanionEyeImage() ?? undefined
              : undefined;
          if (imageAttachment) {
            setSendingLabel('Inspecting screenshot...');
          }
          const chatReq: CompanionChatRequest = {
            message: effectivePrompt,
            history: historySnapshot,
            worldContext,
            modelPreference: resolvedCloudPref,
            ...(imageAttachment ? { imageAttachment } : {}),
            ...(companionEyeAttachment ? { companionEyeAttachment } : {}),
          };

          const maxClientRetries = resolvedCloudPref === 'auto' ? 2 : 0;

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
            let parsed: CompanionChatResponse;
            try {
              parsed = await executeCloudTurnHybrid(chatReq, controller.signal);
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

            if (parsed.ok === false) {
              const isPermanent = /not configured|not connected|invalid key|API_KEY_INVALID/i.test(
                parsed.error || ''
              );
              if (
                resolvedCloudPref === 'auto' &&
                !isPermanent &&
                parsed.transient !== false &&
                attempt < maxClientRetries
              ) {
                continue;
              }
              throw new Error(parsed.error || 'Unable to reach AI companion.');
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
        companionVoice.speakReply(data.reply);

        if (data.actions && data.actions.length > 0 && engineRef.current) {
          const hasWorldBuildOrEdit = data.actions.some(
            (a) =>
              a.kind === 'fill_box' ||
              a.kind === 'fill_shape' ||
              a.kind === 'place_blocks' ||
              a.kind === 'remove_blocks' ||
              a.kind === 'replace_blocks' ||
              a.kind === 'prepare_site'
          );
          if (hasWorldBuildOrEdit) {
            suppressNextFinalSelfCheckRef.current = false;
            activeGoalRef.current = {
              id: mySeq,
              goal: effectivePrompt,
              midChecked: false,
              finalChecked: false,
            };
          }
          // Never pause/cancel an active build unless AI/user explicitly issued interrupt_task
          const shouldInterrupt =
            Boolean(data.interrupt) ||
            data.actions.some((a) => a.kind === 'interrupt_task');
          engineRef.current.enqueueCompanionActions(data.actions, {
            interrupt: shouldInterrupt,
            priority: data.priority,
          });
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
            retryPrompt: effectivePrompt,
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
    [executeCloudTurnHybrid, modelPreference]
  );

  const handleSendMessage = useCallback(() => {
    const trimmed = inputValue.trim();
    const img = pendingScreenshot?.attachment;
    if (!trimmed && !img) return;
    if (pendingScreenshot) {
      URL.revokeObjectURL(pendingScreenshot.previewUrl);
      setPendingScreenshot(null);
    }
    void sendPromptToCompanion(trimmed, undefined, undefined, img);
  }, [inputValue, pendingScreenshot, sendPromptToCompanion]);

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

      {/* Fallback if WebGL context drops or fails on startup */}
      {webglError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-6">
          <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl">
            <h2 className="font-display text-lg font-bold text-slate-100">
              3D Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              Reload 3D Display
            </button>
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

      {/* Top-Left Compact Organized HUD */}
      <header
        ref={hudRef}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const t = e.target as HTMLElement | null;
          if (t?.closest('button, input, select')) return;
          if (e.pointerType === 'touch' && !t?.closest('[data-hud-grip="true"]')) return;
          e.preventDefault();
          hudDragOffsetRef.current = { dx: e.clientX - hudLayout.x, dy: e.clientY - hudLayout.y };
          setHudDragging(true);
        }}
        style={{
          transform: `translate3d(${hudLayout.x}px, ${hudLayout.y}px, 0)`,
          width: hudLayout.width ? `${hudLayout.width}px` : undefined,
        }}
        className={`pointer-events-auto fixed left-0 top-0 z-20 flex flex-col gap-1.5 select-none ${
          hudLayout.width
            ? 'max-w-[calc(100vw-24px)]'
            : 'max-w-[calc(100vw-165px)] sm:max-w-[calc(100vw-320px)]'
        }`}
      >
        <div
          className={`relative flex flex-nowrap items-center gap-1 rounded-xl border bg-slate-950/94 px-2 py-1 shadow-xl max-w-full overflow-hidden ${
            hudLayout.width ? 'w-full pr-3' : 'w-fit pr-2.5'
          } ${hudDragging || hudResizing ? 'border-emerald-400/70' : 'border-white/10'}`}
        >
          <div
            data-hud-grip="true"
            onDoubleClick={() => {
              localStorage.removeItem(HUD_LAYOUT_KEY);
              setHudLayout({ x: 12, y: 12, width: null });
            }}
            title="Drag HUD anywhere · Drag right edge to resize · Double-click grip to reset"
            className="flex items-center px-0.5 text-slate-500 hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0 touch-none"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </div>

          <div className="flex flex-1 min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex items-center gap-1.5 pr-1 shrink-0">
              <span className="hidden md:inline font-display text-xs font-bold tracking-wide text-slate-100 whitespace-nowrap shrink-0">
                MineAI World
              </span>
              <span className="hidden md:inline text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-mono-tabular text-[11px] sm:text-xs text-slate-200 whitespace-nowrap shrink-0">
                {coords.x}, {coords.y}, {coords.z}
                <span className="hidden sm:inline text-slate-400"> · {coords.facing}</span>
              </span>
            </div>

            <span className="hidden sm:inline-block h-4 w-px bg-white/10 shrink-0" aria-hidden="true" />

            <div className="flex flex-nowrap items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleToggleCursorLock}
                className={`hidden sm:flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  pointerLocked
                    ? 'border-emerald-500/60 bg-emerald-950/90 text-emerald-200'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
                }`}
                title="Lock or unlock mouse cursor (L / Esc)"
              >
                {pointerLocked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Unlock className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span className="hidden xl:inline">
                  {pointerLocked ? 'Unlock (L)' : 'Lock (L)'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleCycleCameraMode}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  cameraMode !== 'first'
                    ? 'border-indigo-500/60 bg-indigo-950/90 text-indigo-200'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
                }`}
                title="Switch Camera Mode: 1st Person / 3rd Person / Orbit (V)"
              >
                {cameraMode === 'first' ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : cameraMode === 'third' ? (
                  <Camera className="h-3.5 w-3.5" />
                ) : (
                  <Orbit className="h-3.5 w-3.5" />
                )}
                <span className="hidden lg:inline">{CAMERA_MODE_LABEL[cameraMode]}</span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleFlyMode()}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  flyMode
                    ? 'border-sky-500/60 bg-sky-950/90 text-sky-200'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
                }`}
                title="Toggle Fly mode (F)"
              >
                <Feather className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{flyMode ? 'Fly On' : 'Fly'}</span>
              </button>

              <button
                type="button"
                onClick={handleCycleTimeOfDay}
                className="hidden sm:flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                title="Switch sky time: Day / Sunset / Night (N)"
              >
                {timeOfDay === 'day' ? (
                  <Sun className="h-3.5 w-3.5 text-amber-300" />
                ) : timeOfDay === 'sunset' ? (
                  <Sunset className="h-3.5 w-3.5 text-orange-400" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-sky-300" />
                )}
                <span className="hidden lg:inline capitalize">{timeOfDay}</span>
              </button>

              <button
                type="button"
                onClick={handleUndoAI}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2 sm:px-2.5 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                title="Undo last companion build (Z)"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Undo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (showRadar && mapExpanded) {
                    setMapExpanded(false);
                  } else {
                    setShowRadar((prev) => !prev);
                  }
                }}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  showRadar && !mapExpanded
                    ? 'border-emerald-500/60 bg-emerald-950/90 text-emerald-200'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
                }`}
                title="Toggle Mini Radar (U)"
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Radar</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (showRadar && mapExpanded) {
                    setShowRadar(false);
                    setMapExpanded(false);
                  } else {
                    engineRef.current?.unlockPointer();
                    setShowControls(false);
                    setShowSettings(false);
                    setShowWorlds(false);
                    setActiveDevice(null);
                    setShowRadar(true);
                    setMapExpanded(true);
                  }
                }}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  showRadar && mapExpanded
                    ? 'border-sky-500/60 bg-sky-950/90 text-sky-200'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
                }`}
                title="Open Full World Atlas Map (Shift+M)"
              >
                <Compass className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Atlas</span>
              </button>

              {(companionStatus.busy || isSending) && (
                <button
                  type="button"
                  onClick={() => {
                    handleStopCompanionTask();
                    pushToast('Stopped active companion build');
                  }}
                  className="flex h-8 items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-950/85 px-2 text-xs font-medium text-amber-200 hover:bg-amber-900/90 whitespace-nowrap shrink-0 cursor-pointer"
                  title="Stop active companion build (X)"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span className="font-mono-tabular text-[11px]">
                    {isSending && !companionStatus.busy
                      ? 'Stop'
                      : `${Math.round(companionStatus.progress * 100)}%`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {companionStatus.busy && companionStatus.progress > 0 && companionStatus.progress < 1 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-transform duration-150 origin-left"
                style={{ transform: `scaleX(${companionStatus.progress})` }}
              />
            </div>
          )}

          <div
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              const rect = hudRef.current?.getBoundingClientRect();
              hudResizeStartRef.current = {
                dir: 'e',
                startX: e.clientX,
                startPosX: hudLayout.x,
                startW: hudLayout.width ?? Math.round(rect?.width ?? 420),
              };
              setHudResizing('e');
            }}
            title="Drag right edge to resize HUD bar width"
            className="block absolute bottom-1 right-0 top-1 w-2 cursor-ew-resize hover:bg-emerald-400/40 rounded-r touch-none"
          />
        </div>

        {activeVehicle && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/60 bg-slate-950/95 px-2.5 py-1.5 text-xs text-sky-100 shadow-lg w-fit">
            {activeVehicle.type === 'plane' ||
            activeVehicle.type === 'helicopter' ||
            activeVehicle.type === 'jet' ? (
              <Plane className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            ) : (
              <Gauge className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            )}
            <span className="font-semibold text-white whitespace-nowrap">{activeVehicle.name}</span>
            <span className="font-mono-tabular text-emerald-300 whitespace-nowrap">
              {activeVehicle.speedKmh} km/h
            </span>
            {(activeVehicle.type === 'plane' ||
              activeVehicle.type === 'helicopter' ||
              activeVehicle.type === 'jet') && (
              <span className="font-mono-tabular text-amber-300 whitespace-nowrap">
                ALT {activeVehicle.altitude}m
              </span>
            )}
            {activeVehicle.lockedTarget && (
              <span className="flex items-center gap-1 rounded border border-rose-500/60 bg-rose-950/80 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-rose-200 whitespace-nowrap">
                <Crosshair className="h-3 w-3 text-rose-400" />
                LOCK: {activeVehicle.lockedTarget}
              </span>
            )}
            <button
              type="button"
              onClick={() => engineRef.current?.triggerVehicleCannon()}
              className="rounded border border-amber-400/50 bg-amber-900/60 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-800 cursor-pointer whitespace-nowrap"
              title="Fire Cannon (Left-Click)"
            >
              Cannon
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.triggerVehicleMissile()}
              className="rounded border border-rose-400/50 bg-rose-900/70 px-2 py-0.5 text-[11px] font-medium text-rose-100 hover:bg-rose-800 cursor-pointer whitespace-nowrap"
              title="Launch Guided Missile (Right-Click)"
            >
              Missile
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.triggerVehicleFlares()}
              className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                activeVehicle.flaresReady !== false
                  ? 'border-yellow-400/60 bg-yellow-900/60 text-yellow-100 hover:bg-yellow-800'
                  : 'border-slate-700 bg-slate-900/70 text-slate-400'
              }`}
              title="Deploy Decoy Flares (G)"
            >
              <Flame className="h-3 w-3" />
              Flares [G]
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.performUseAction()}
              className="rounded border border-sky-400/50 bg-sky-900/70 px-2 py-0.5 text-[11px] font-medium text-sky-100 hover:bg-sky-800 cursor-pointer whitespace-nowrap"
            >
              Exit [E]
            </button>
          </div>
        )}
        {activeContraption && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-teal-500/60 bg-slate-950/95 px-2.5 py-1.5 text-xs text-teal-100 shadow-lg w-fit">
            <Anchor className="h-3.5 w-3.5 text-teal-400 shrink-0" />
            <span className="rounded bg-teal-900/70 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase text-teal-200">
              {activeContraption.kind}
            </span>
            <span className="font-semibold text-white whitespace-nowrap">
              {activeContraption.name}
            </span>
            {(activeContraption.kind === 'ship' || activeContraption.kind === 'train') && (
              <>
                <span className="font-mono-tabular text-emerald-300 whitespace-nowrap">
                  {activeContraption.speedKmh ?? 0} km/h
                </span>
                <button
                  type="button"
                  onClick={() =>
                    activeContraption.piloting
                      ? engineRef.current?.exitContraption()
                      : engineRef.current?.performUseAction()
                  }
                  className="rounded border border-teal-400/50 bg-teal-900/70 px-2 py-0.5 text-[11px] font-medium text-teal-100 hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  {activeContraption.piloting ? 'Dock / Exit [E]' : 'Board [E]'}
                </button>
              </>
            )}
            {activeContraption.kind === 'elevator' && (
              <>
                <span className="font-mono-tabular text-amber-300 whitespace-nowrap">
                  F{activeContraption.floor ?? 1}/{activeContraption.totalFloors ?? 3}
                </span>
                <button
                  type="button"
                  onClick={() => engineRef.current?.controlActiveContraption('next_floor')}
                  className="flex items-center gap-0.5 rounded border border-teal-400/50 bg-teal-900/70 px-2 py-0.5 text-[11px] font-medium text-teal-100 hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <ArrowUp className="h-3 w-3" />
                  Up
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.controlActiveContraption('prev_floor')}
                  className="flex items-center gap-0.5 rounded border border-teal-400/50 bg-teal-900/70 px-2 py-0.5 text-[11px] font-medium text-teal-100 hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <ArrowDown className="h-3 w-3" />
                  Down
                </button>
              </>
            )}
            {activeContraption.kind === 'bridge' && (
              <>
                <span className="font-mono-tabular text-amber-300 whitespace-nowrap">
                  {activeContraption.extended ? 'EXTENDED' : 'RETRACTED'}
                </span>
                <button
                  type="button"
                  onClick={() => engineRef.current?.controlActiveContraption('toggle')}
                  className="rounded border border-teal-400/50 bg-teal-900/70 px-2 py-0.5 text-[11px] font-medium text-teal-100 hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  {activeContraption.extended ? 'Retract [E]' : 'Extend [E]'}
                </button>
              </>
            )}
          </div>
        )}
        {behaviorMode === 'pilot' && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-950/95 px-2.5 py-1 text-xs text-amber-200 shadow-lg w-fit">
            <span className="truncate max-w-[220px] sm:max-w-none">
              Piloting Companion
              {companionCarrying ? ` · Holding ${formatCarriedLabel(companionCarrying)}` : ''}
            </span>
            <button
              type="button"
              onClick={() => engineRef.current?.setCompanionBehaviorMode('roam')}
              className="rounded border border-amber-400/50 bg-amber-900/70 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-800 cursor-pointer whitespace-nowrap"
            >
              Return
            </button>
          </div>
        )}
      </header>

      {/* Top-Right Corner Bar (Pinned Directly Above Companion Chat) */}
      <div className="pointer-events-auto fixed right-3 top-3 z-30 flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/94 p-1 shadow-xl">
        <PWAInstallButton />
        <button
          type="button"
          onClick={handleToggleSound}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600 transition-colors cursor-pointer shrink-0"
          title={soundEnabled ? 'Mute sound' : 'Enable sound'}
          aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
        >
          {soundEnabled ? (
            <Volume2 className="h-3.5 w-3.5" />
          ) : (
            <VolumeX className="h-3.5 w-3.5 text-slate-500" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            engineRef.current?.unlockPointer();
            setShowSettings(false);
            setShowWorlds(false);
            setShowControls((prev) => !prev);
          }}
          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            showControls
              ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200'
              : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
          }`}
          title="Controls Guide (H)"
          aria-label="Controls Guide"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Controls</span>
        </button>

        <button
          type="button"
          onClick={() => {
            engineRef.current?.unlockPointer();
            setShowControls(false);
            setShowSettings(false);
            setShowWorlds((p) => !p);
          }}
          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            showWorlds
              ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200'
              : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
          }`}
          title="Save, load, export, or create new worlds (O)"
          aria-label="Worlds & Saves"
        >
          <Globe className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Worlds</span>
        </button>

        <button
          type="button"
          onClick={() => {
            engineRef.current?.unlockPointer();
            setShowControls(false);
            setShowWorlds(false);
            setSettingsInitialTab('quick');
            setShowSettings((p) => !p);
          }}
          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            showSettings
              ? 'border-emerald-400 bg-emerald-600 text-white'
              : 'border-emerald-500/40 bg-emerald-950/75 text-emerald-200 hover:border-emerald-400/70 hover:bg-emerald-900/80'
          }`}
          title="Game Settings, Quick World Actions, Reset & Layout (K)"
          aria-label="Game Settings"
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Settings</span>
        </button>
      </div>

      {/* Interactive Controls Guide Panel */}
      {showControls && (
        <div
          className="pointer-events-auto fixed left-1/2 top-16 -translate-x-1/2 z-50 w-[min(540px,calc(100vw-24px))] max-h-[82vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-950/95 p-4 text-slate-100 shadow-2xl"
          role="dialog"
          aria-label="Game Controls"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="font-display text-sm font-bold tracking-wide text-slate-100">
              Controls, Vehicles &amp; Keyboard Shortcuts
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
                Movement &amp; Vehicles
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Walk / Drive / Throttle</span>
                <kbd className="font-mono-tabular text-slate-100">W A S D</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Sprint / Aircraft Down</span>
                <kbd className="font-mono-tabular text-slate-100">Shift</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Jump / Swim / Fly Up</span>
                <kbd className="font-mono-tabular text-slate-100">Space</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Toggle Fly / Vehicle Boost</span>
                <kbd className="font-mono-tabular text-slate-100">F</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Board / Use Contraption</span>
                <kbd className="font-mono-tabular text-slate-100">E</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Vehicle Cannon / Missile</span>
                <kbd className="font-mono-tabular text-slate-100">L / R-Click</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Vehicle Decoy Flares</span>
                <kbd className="font-mono-tabular text-slate-100">G</kbd>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                Camera, UI &amp; Hotkeys
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Camera Mode</span>
                <kbd className="font-mono-tabular text-slate-100">V</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Lock / Unlock Mouse</span>
                <kbd className="font-mono-tabular text-slate-100">L / Esc</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Cycle Day / Sunset / Night</span>
                <kbd className="font-mono-tabular text-slate-100">N</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Game Settings / Worlds</span>
                <kbd className="font-mono-tabular text-slate-100">K / O</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Zoom (3rd / Orbit)</span>
                <kbd className="font-mono-tabular text-slate-100">Scroll</kbd>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Blocks, Switches &amp; Devices
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Mine / Place Block</span>
                <kbd className="font-mono-tabular text-slate-100">L / R-Click</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Eyedropper Pick Block</span>
                <kbd className="font-mono-tabular text-slate-100">Mid-Click</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Cycle Tool Mode</span>
                <kbd className="font-mono-tabular text-slate-100">Q</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Use Switch / Computer / Calc</span>
                <kbd className="font-mono-tabular text-slate-100">E</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Pick Up / Drop</span>
                <kbd className="font-mono-tabular text-slate-100">G</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Rotate Shape / Hotbar</span>
                <kbd className="font-mono-tabular text-slate-100">R / 1-9</kbd>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider text-sky-400">
                AI Companion Hotkeys
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Focus Chat / Minimize</span>
                <kbd className="font-mono-tabular text-slate-100">T / M</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Call Companion</span>
                <kbd className="font-mono-tabular text-slate-100">C</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Cycle Mode (Free/Follow/Stay)</span>
                <kbd className="font-mono-tabular text-slate-100">B</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Undo Last Build / Stop Build</span>
                <kbd className="font-mono-tabular text-slate-100">Z / X</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Radar / Full World Atlas</span>
                <kbd className="font-mono-tabular text-slate-100">U / Shift+M</kbd>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Controls Help</span>
                <kbd className="font-mono-tabular text-slate-100">H</kbd>
              </div>
            </div>
          </div>

          <p className="mt-2.5 text-[11px] text-slate-400">
            Tip: Walk close to any Redstone lever, button, door, computer (Terminal + Phone Games!), machine, car, bike, plane, or jet for an automatic <span className="text-emerald-300 font-medium">[E]</span> prompt. Drag the top HUD or bottom dock to move them anywhere, and drag their edges/corners to resize.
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
        pendingScreenshot={pendingScreenshot}
        onAttachScreenshot={handleAttachScreenshot}
        onClearScreenshot={handleClearScreenshot}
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
        onClearChat={handleClearChat}
        onOpenApiKeysSettings={openApiKeysSettings}
        voiceEnabled={settings.voiceEnabled && settings.soundEnabled}
        onToggleVoice={() =>
          handleUpdateSettings({ ...settings, voiceEnabled: !settings.voiceEnabled })
        }
        resetSignal={layoutResetSeq}
        inputRef={chatInputRef}
      />

      {showRadar && (
        <WorldRadar
          expanded={mapExpanded}
          onToggleExpanded={(next) => {
            if (next) engineRef.current?.unlockPointer();
            setMapExpanded(next);
          }}
          getRadarSnapshot={() => engineRef.current?.getRadarSnapshot() ?? null}
          getMapRaster={(force) => engineRef.current?.getWorldMapRaster(force) ?? null}
          getTerrainAt={(x, z) => engineRef.current?.getTerrainColumnSummary(x, z) ?? null}
          onTeleport={(x, z, label) => engineRef.current?.teleportTo(x, z, label)}
          onSendAiToCoords={(x, y, z, label) => {
            setShowRadar(false);
            setMapExpanded(false);
            setChatMinimized(false);
            setUnreadCount(0);
            const locLabel = label ? ` near ${label}` : '';
            void sendPromptToCompanion(
              `Go to world coordinates (${x}, ${y}, ${z})${locLabel} and stand ready for my next build or task.`
            );
          }}
          onClose={() => {
            setShowRadar(false);
            setMapExpanded(false);
          }}
        />
      )}

      {(feedbackToast || targetHint) && (
        <div
          className={`pointer-events-auto fixed left-1/2 z-20 -translate-x-1/2 flex items-center gap-2 rounded-lg border border-white/15 bg-slate-950/95 px-3 py-1.5 text-xs font-medium text-slate-100 shadow-lg whitespace-nowrap max-w-[calc(100vw-24px)] truncate ${
            settings.touchControls === 'on' || (settings.touchControls === 'auto' && isTouchViewport)
              ? 'top-[62px] sm:top-auto sm:bottom-24'
              : 'bottom-24'
          }`}
        >
          <span className="truncate">{feedbackToast || targetHint}</span>
          {!feedbackToast && targetHint?.includes('[E]') && (
            <button
              type="button"
              onClick={() => engineRef.current?.performUseAction()}
              className="rounded border border-emerald-400/50 bg-emerald-600/80 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer shrink-0"
            >
              Use [E]
            </button>
          )}
        </div>
      )}

      {activeDevice && (
        <DeviceTerminalModal
          device={activeDevice}
          onUpdateScreen={(id, title, lines, rawText) => {
            engineRef.current?.updateDeviceScreen(id, title, lines, rawText);
          }}
          onExecuteCommand={(cmd) => {
            const engine = engineRef.current;
            if (!engine) return ['Engine offline'];
            return engine.executeWorldDeviceCommand(cmd);
          }}
          onSendAiPrompt={(prompt) => {
            void sendPromptToCompanion(prompt);
          }}
          onClose={() => setActiveDevice(null)}
        />
      )}

      {showSettings && (
        <SettingsModal
          initialTab={settingsInitialTab}
          settings={settings}
          onChange={handleUpdateSettings}
          timeOfDay={timeOfDay}
          onSetTimeOfDay={(tod) => {
            setTimeOfDay(tod);
            engineRef.current?.setTimeOfDay(tod);
          }}
          weatherMode={weatherMode}
          onSetWeatherMode={(wx) => {
            setWeatherMode(wx);
            engineRef.current?.setWeatherMode(wx);
          }}
          cameraMode={cameraMode}
          onSetCameraMode={(mode) => {
            engineRef.current?.setCameraMode(mode);
          }}
          flyMode={flyMode}
          onToggleFlyMode={() => engineRef.current?.toggleFlyMode()}
          pointerLocked={pointerLocked}
          onTogglePointerLock={handleToggleCursorLock}
          toolMode={toolMode}
          onSetToolMode={handleChangeToolMode}
          behaviorMode={behaviorMode}
          onSetBehaviorMode={(mode) => engineRef.current?.setCompanionBehaviorMode(mode)}
          onCallCompanion={() => engineRef.current?.callCompanionToPlayer()}
          onStopBuild={() => {
            if (engineRef.current) {
              engineRef.current.companion.cancelQueue(engineRef.current.world);
              pushToast('Stopped active companion build');
            }
          }}
          onUndoBuild={handleUndoAI}
          onTeleportSpawn={() => engineRef.current?.teleportToSpawn()}
          onResetLayout={handleResetAllLayouts}
          learnedMemoryCount={learnedMemoryCount}
          onClearLearnedMemory={() => {
            clearLearnedMemory();
            setLearnedMemoryCount(0);
            pushToast('Cleared companion learned memory');
          }}
          userApiKeys={userApiKeys}
          onSaveUserApiKeys={handleSaveUserApiKeys}
          onClearUserApiKeys={handleClearUserApiKeys}
          connectedCloudCount={
            availableModels.filter((m) => m.group !== 'auto' && m.group !== 'local_hf').length
          }
          modelsNote={modelsNote}
          isRefreshingModels={isRefreshingModels}
          onOpenWorlds={() => {
            setShowSettings(false);
            setShowWorlds(true);
          }}
          onOpenControls={() => {
            setShowSettings(false);
            setShowControls(true);
          }}
          onResetWorld={handleResetWorld}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showWorlds && (
        <WorldsModal
          currentPreset={worldPreset}
          activeWorldName={activeWorldName}
          slots={worldSlots}
          onSaveWorld={handleSaveWorldSlot}
          onLoadWorld={handleLoadWorldSlot}
          onDeleteWorld={handleDeleteWorldSlot}
          onCreateNewWorld={handleCreateNewWorld}
          onExportJson={handleExportWorldJson}
          onImportJson={handleImportWorldJson}
          onClose={() => setShowWorlds(false)}
        />
      )}

      {/* Mobile & Touch Controls Overlay */}
      <MobileTouchControls
        visible={
          settings.touchControls === 'on' ||
          (settings.touchControls === 'auto' && isTouchViewport)
        }
        flyMode={flyMode}
        hasVehicle={Boolean(activeVehicle)}
        hasUseTarget={Boolean(targetHint?.includes('[E]'))}
        carryingItem={Boolean(
          behaviorMode === 'pilot' ? companionCarrying : playerCarrying
        )}
        onMove={(f, r) => engineRef.current?.setVirtualMove(f, r)}
        onVirtualKey={(code, down) => engineRef.current?.setVirtualKey(code, down)}
        onMine={() => engineRef.current?.triggerPrimaryAction()}
        onPlace={() => engineRef.current?.triggerSecondaryAction()}
        onUse={() => engineRef.current?.performUseAction()}
        onPickDrop={() => engineRef.current?.performPickDropAction()}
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
        carryingLabel={formatCarriedLabel(
          behaviorMode === 'pilot' ? companionCarrying : playerCarrying
        )}
        previews={previews}
        resetSignal={layoutResetSeq}
      />

      <OfflineIndicator />
    </div>
  );
}

