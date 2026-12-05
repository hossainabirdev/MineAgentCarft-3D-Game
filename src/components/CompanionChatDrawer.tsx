import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Cpu,
  Footprints,
  Gamepad2,
  GripHorizontal,
  Hand,
  ImagePlus,
  KeyRound,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Minimize2,
  PauseCircle,
  RotateCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MODEL_OPTIONS,
  type CompanionBehaviorMode,
  type GestureType,
  type ImageAttachment,
  type ModelOption,
  type ModelPreference,
} from '../types/game';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  model?: string;
  actionSummary?: string[];
  retryPrompt?: string;
  screenshotInspected?: boolean;
  timestamp: string;
}

export interface PendingScreenshot {
  previewUrl: string;
  attachment: ImageAttachment;
}

interface CompanionChatDrawerProps {
  messages: ChatMessage[];
  inputValue: string;
  onInputChange: (val: string) => void;
  onSend: () => void;
  onRetry?: (prompt: string, errorId: string) => void;
  onSwitchToLocalAi?: (retryPrompt?: string, errorId?: string) => void;
  pendingScreenshot: PendingScreenshot | null;
  onAttachScreenshot: (shot: PendingScreenshot) => void;
  onClearScreenshot: () => void;
  isSending: boolean;
  sendingLabel?: string;
  companionStatus: { busy: boolean; label: string; progress: number };
  behaviorMode: CompanionBehaviorMode;
  onSelectBehaviorMode: (mode: CompanionBehaviorMode) => void;
  onTriggerGesture: (gesture: GestureType) => void;
  modelPreference: ModelPreference;
  availableModels?: ModelOption[];
  isRefreshingModels?: boolean;
  modelsNote?: string | null;
  onRefreshModels?: () => void;
  onSelectModelPreference: (model: ModelPreference) => void;
  minimized: boolean;
  onToggleMinimize: () => void;
  unreadCount: number;
  onStopBuild: () => void;
  onCallCompanion: () => void;
  onClearChat?: () => void;
  onOpenApiKeysSettings?: () => void;
  voiceEnabled?: boolean;
  onToggleVoice?: () => void;
  resetSignal?: number;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

const BEHAVIOR_MODES: Array<{
  id: CompanionBehaviorMode;
  label: string;
  title: string;
}> = [
  {
    id: 'roam',
    label: 'Free Will',
    title: 'Free Will: Companion explores biome and reacts naturally',
  },
  {
    id: 'follow',
    label: 'Follow',
    title: 'Follow: Companion walks with you wherever you go',
  },
  {
    id: 'stay',
    label: 'Stay',
    title: 'Stay: Companion holds position in one spot',
  },
  {
    id: 'pilot',
    label: 'Manual',
    title: 'Manual Body Control: Pilot companion directly with WASD & Space',
  },
];

const PANEL_WIDTH = 372;
const DEFAULT_PANEL_HEIGHT = 500;
const MIN_PANEL_WIDTH = 272;
const MIN_PANEL_HEIGHT = 250;
const MARGIN = 12;
const TOP_RIGHT_OFFSET_Y = 62;

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

function getDefaultPanelSize(): { w: number; h: number } {
  if (typeof window === 'undefined') {
    return { w: PANEL_WIDTH, h: DEFAULT_PANEL_HEIGHT };
  }
  const mobileCapH = window.innerWidth < 640 ? 410 : DEFAULT_PANEL_HEIGHT;
  return clampPanelSize(
    Math.min(PANEL_WIDTH, window.innerWidth - MARGIN * 2),
    Math.min(mobileCapH, window.innerHeight - 154)
  );
}

function clampFloatPos(
  x: number,
  y: number,
  elWidth: number,
  elHeight: number
): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(MARGIN, window.innerWidth - elWidth - MARGIN);
  const maxY = Math.max(MARGIN, window.innerHeight - elHeight - MARGIN);
  return {
    x: Math.max(MARGIN, Math.min(maxX, x)),
    y: Math.max(MARGIN, Math.min(maxY, y)),
  };
}

function clampPanelSize(w: number, h: number): { w: number; h: number } {
  if (typeof window === 'undefined') return { w, h };
  const maxW = Math.max(MIN_PANEL_WIDTH, Math.min(760, window.innerWidth - MARGIN * 2));
  const maxH = Math.max(MIN_PANEL_HEIGHT, window.innerHeight - MARGIN * 2);
  return {
    w: Math.max(MIN_PANEL_WIDTH, Math.min(maxW, w)),
    h: Math.max(MIN_PANEL_HEIGHT, Math.min(maxH, h)),
  };
}

async function compressScreenshotBlob(blob: Blob): Promise<PendingScreenshot> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image'));
      el.src = objectUrl;
    });
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const commaIdx = dataUrl.indexOf(',');
    const data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    return {
      previewUrl: objectUrl,
      attachment: { mimeType: 'image/jpeg', data },
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export const CompanionChatDrawer: React.FC<CompanionChatDrawerProps> = ({
  messages,
  inputValue,
  onInputChange,
  onSend,
  onRetry,
  onSwitchToLocalAi,
  pendingScreenshot,
  onAttachScreenshot,
  onClearScreenshot,
  isSending,
  sendingLabel,
  companionStatus,
  behaviorMode,
  onSelectBehaviorMode,
  onTriggerGesture,
  modelPreference,
  availableModels,
  isRefreshingModels,
  modelsNote,
  onRefreshModels,
  onSelectModelPreference,
  minimized,
  onToggleMinimize,
  unreadCount,
  onStopBuild,
  onCallCompanion,
  onClearChat,
  onOpenApiKeysSettings,
  voiceEnabled = true,
  onToggleVoice,
  resetSignal,
  inputRef,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [bodyPanelOpen, setBodyPanelOpen] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragOverImage, setDragOverImage] = useState(false);

  const [panelSize, setPanelSize] = useState<{ w: number; h: number }>(() => getDefaultPanelSize());

  const [floatPos, setFloatPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 12, y: TOP_RIGHT_OFFSET_Y };
    const initW = minimized
      ? 196
      : Math.min(PANEL_WIDTH, window.innerWidth - MARGIN * 2);
    return {
      x: Math.max(MARGIN, window.innerWidth - initW - MARGIN),
      y: TOP_RIGHT_OFFSET_Y,
    };
  });
  const [isDragging, setIsDragging] = useState(false);
  const [resizeDir, setResizeDir] = useState<ResizeDir | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const resizeStartRef = useRef<{
    dir: ResizeDir;
    startX: number;
    startY: number;
    startPosX: number;
    startPosY: number;
    startW: number;
    startH: number;
  } | null>(null);
  const dragMovedRef = useRef(false);

  const getPanelDimensions = useCallback(() => {
    const rect = panelRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { w: rect.width, h: rect.height };
    }
    if (minimized) return { w: 196, h: 46 };
    return panelSize;
  }, [minimized, panelSize]);

  useEffect(() => {
    const handleResize = () => {
      setPanelSize((prev) => {
        const clamped = clampPanelSize(prev.w, prev.h);
        setFloatPos((pos) =>
          clampFloatPos(pos.x, pos.y, minimized ? 196 : clamped.w, minimized ? 46 : clamped.h)
        );
        return clamped;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [minimized]);

  useEffect(() => {
    const { w, h } = getPanelDimensions();
    setFloatPos((prev) => clampFloatPos(prev.x, prev.y, w, h));
  }, [minimized, getPanelDimensions]);

  useEffect(() => {
    if (!minimized && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, minimized, isSending, panelSize]);

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, select, input, textarea, a')) return;
    e.preventDefault();
    dragMovedRef.current = false;
    dragOffsetRef.current = {
      dx: e.clientX - floatPos.x,
      dy: e.clientY - floatPos.y,
    };
    setIsDragging(true);
  };

  const startResize = (dir: ResizeDir) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    resizeStartRef.current = {
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startPosX: floatPos.x,
      startPosY: floatPos.y,
      startW: panelSize.w,
      startH: panelSize.h,
    };
    setResizeDir(dir);
  };

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      dragMovedRef.current = true;
      const { w, h } = getPanelDimensions();
      setFloatPos(
        clampFloatPos(
          e.clientX - dragOffsetRef.current.dx,
          e.clientY - dragOffsetRef.current.dy,
          w,
          h
        )
      );
    };
    const onUp = () => {
      setIsDragging(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging, getPanelDimensions]);

  useEffect(() => {
    if (!resizeDir) return;
    const onMove = (e: PointerEvent) => {
      const st = resizeStartRef.current;
      if (!st) return;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      const maxWinW = window.innerWidth - MARGIN * 2;
      const maxWinH = window.innerHeight - MARGIN * 2;
      const rightEdge = st.startPosX + st.startW;
      const bottomEdge = st.startPosY + st.startH;

      let nextW = st.startW;
      let nextH = st.startH;
      let nextX = st.startPosX;
      let nextY = st.startPosY;

      if (st.dir.includes('e')) {
        const maxE = Math.min(760, window.innerWidth - MARGIN - st.startPosX);
        nextW = Math.max(MIN_PANEL_WIDTH, Math.min(maxE, st.startW + dx));
      }
      if (st.dir.includes('w')) {
        const maxWFromRight = Math.min(760, rightEdge - MARGIN);
        nextW = Math.max(MIN_PANEL_WIDTH, Math.min(maxWFromRight, st.startW - dx));
        nextX = rightEdge - nextW;
      }
      if (st.dir.includes('s')) {
        const maxS = window.innerHeight - MARGIN - st.startPosY;
        nextH = Math.max(MIN_PANEL_HEIGHT, Math.min(maxS, st.startH + dy));
      }
      if (st.dir.includes('n')) {
        const maxHFromBottom = bottomEdge - MARGIN;
        nextH = Math.max(MIN_PANEL_HEIGHT, Math.min(maxHFromBottom, st.startH - dy));
        nextY = bottomEdge - nextH;
      }

      const clampedSize = {
        w: Math.min(maxWinW, nextW),
        h: Math.min(maxWinH, nextH),
      };
      setPanelSize(clampedSize);
      setFloatPos(clampFloatPos(nextX, nextY, clampedSize.w, clampedSize.h));
    };
    const onUp = () => {
      resizeStartRef.current = null;
      setResizeDir(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [resizeDir]);

  const resetPosition = useCallback(() => {
    const def = getDefaultPanelSize();
    const targetW = minimized ? 196 : def.w;
    setPanelSize(def);
    setFloatPos({
      x: Math.max(MARGIN, window.innerWidth - targetW - MARGIN),
      y: TOP_RIGHT_OFFSET_Y,
    });
  }, [minimized]);

  useEffect(() => {
    if (!resetSignal) return;
    resetPosition();
  }, [resetSignal, resetPosition]);

  const attachBlob = useCallback(
    async (blob: Blob) => {
      try {
        const shot = await compressScreenshotBlob(blob);
        onAttachScreenshot(shot);
      } catch {
        // ignore invalid image blobs
      }
    },
    [onAttachScreenshot]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void attachBlob(blob);
            return;
          }
        }
      }
    },
    [attachBlob]
  );

  const handleDropImage = useCallback(
    (e: React.DragEvent) => {
      setDragOverImage(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
      if (imgFile) {
        e.preventDefault();
        void attachBlob(imgFile);
      }
    },
    [attachBlob]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (inputValue.trim() || pendingScreenshot) {
        onSend();
      }
    }
  };

  if (minimized) {
    return (
      <div
        ref={(el) => {
          panelRef.current = el;
        }}
        style={{ transform: `translate3d(${floatPos.x}px, ${floatPos.y}px, 0)` }}
        className="pointer-events-auto fixed left-0 top-0 z-30 flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/90 p-1 backdrop-blur-md shadow-2xl"
      >
        <div
          onPointerDown={startDrag}
          onDoubleClick={resetPosition}
          title="Drag to move floating chat (double-click to reset)"
          className={`flex min-h-[38px] items-center px-1.5 py-2 text-slate-400 hover:text-slate-200 touch-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <GripHorizontal className="h-4 w-4" />
        </div>
        {companionStatus.busy && (
          <button
            type="button"
            onClick={onStopBuild}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/70 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-900/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Stop current build"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            <span>Stop</span>
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMinimize}
          className="flex min-h-[38px] items-center gap-2 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-800/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Open companion chat (T)"
        >
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          <span>Companion Chat</span>
          {unreadCount > 0 && (
            <span className="font-mono-tabular text-xs font-semibold text-emerald-400">
              · {unreadCount} new
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <aside
      ref={(el) => {
        panelRef.current = el;
      }}
      style={{
        transform: `translate3d(${floatPos.x}px, ${floatPos.y}px, 0)`,
        width: `${panelSize.w}px`,
        height: `${panelSize.h}px`,
      }}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
          e.preventDefault();
          if (!dragOverImage) setDragOverImage(true);
        }
      }}
      onDragLeave={() => {
        if (dragOverImage) setDragOverImage(false);
      }}
      onDrop={handleDropImage}
      className={`pointer-events-auto fixed left-0 top-0 z-30 flex flex-col rounded-xl border bg-slate-950/90 backdrop-blur-md shadow-2xl overflow-hidden ${
        dragOverImage ? 'border-emerald-400' : 'border-white/10'
      }`}
      aria-label="Floating Companion Chat"
    >
      {/* Multi-edge & corner drag-to-resize handles */}
      <div
        onPointerDown={startResize('n')}
        className="absolute inset-x-3 top-0 z-20 h-1.5 cursor-ns-resize"
        title="Drag edge to resize"
      />
      <div
        onPointerDown={startResize('s')}
        className="absolute inset-x-3 bottom-0 z-20 h-1.5 cursor-ns-resize"
        title="Drag edge to resize"
      />
      <div
        onPointerDown={startResize('w')}
        className="absolute inset-y-3 left-0 z-20 w-1.5 cursor-ew-resize"
        title="Drag edge to resize"
      />
      <div
        onPointerDown={startResize('e')}
        className="absolute inset-y-3 right-0 z-20 w-1.5 cursor-ew-resize"
        title="Drag edge to resize"
      />
      <div
        onPointerDown={startResize('nw')}
        className="absolute left-0 top-0 z-30 h-3 w-3 cursor-nwse-resize"
        title="Drag corner to resize"
      />
      <div
        onPointerDown={startResize('ne')}
        className="absolute right-0 top-0 z-30 h-3 w-3 cursor-nesw-resize"
        title="Drag corner to resize"
      />
      <div
        onPointerDown={startResize('sw')}
        className="absolute bottom-0 left-0 z-30 h-3 w-3 cursor-nesw-resize"
        title="Drag corner to resize"
      />
      <div
        onPointerDown={startResize('se')}
        className="group absolute bottom-0 right-0 z-30 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5"
        title="Drag corner to resize chat window"
      >
        <span className="block h-2 w-2 border-b-2 border-r-2 border-slate-500/80 group-hover:border-emerald-400 transition-colors" />
      </div>

      {/* Draggable Floating Header */}
      <div
        onPointerDown={startDrag}
        onDoubleClick={resetPosition}
        title="Drag header to move · Drag edges/corners to resize · Double-click to reset"
        className={`flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5 bg-slate-900/85 select-none touch-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold tracking-wide text-slate-100 truncate">
                Companion
              </h2>
              <span className="text-xs text-slate-400 truncate">
                · {isSending ? 'Thinking' : companionStatus.label}
              </span>
            </div>
            {companionStatus.busy && companionStatus.progress > 0 && companionStatus.progress < 1 && (
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-transform duration-150 origin-left"
                  style={{ transform: `scaleX(${companionStatus.progress})` }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setBodyPanelOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              bodyPanelOpen || behaviorMode === 'pilot'
                ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-600'
            }`}
            title="Toggle Companion Body Control panel"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>Body</span>
          </button>
          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                voiceEnabled
                  ? 'text-emerald-300 hover:bg-slate-800 hover:text-emerald-200'
                  : 'text-slate-500 hover:bg-slate-800 hover:text-slate-300'
              }`}
              title={voiceEnabled ? 'Companion Voice ON (click to mute)' : 'Companion Voice OFF (click to enable)'}
              aria-label={voiceEnabled ? 'Mute Companion Voice' : 'Enable Companion Voice'}
            >
              {voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onCallCompanion}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-300 transition-colors cursor-pointer"
            title="Walk companion to you"
          >
            <UserCheck className="h-4 w-4" />
          </button>
          {onClearChat && (
            <button
              type="button"
              onClick={() => {
                if (messages.length <= 2 || confirmClear) {
                  setConfirmClear(false);
                  onClearChat();
                } else {
                  setConfirmClear(true);
                  window.setTimeout(() => setConfirmClear(false), 3200);
                }
              }}
              className={`rounded-md p-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                confirmClear
                  ? 'bg-rose-600/85 px-2 text-white hover:bg-rose-500'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-sky-300'
              }`}
              title="Delete chat history & start new conversation (keeps world & learned memory)"
            >
              {confirmClear ? <span>Confirm?</span> : <MessageSquarePlus className="h-4 w-4" />}
            </button>
          )}
          {companionStatus.busy && (
            <button
              type="button"
              onClick={onStopBuild}
              className="rounded-md p-1.5 text-amber-400 hover:bg-slate-800 hover:text-amber-300 transition-colors cursor-pointer"
              title="Stop current build"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMinimize}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer"
            title="Minimize chat"
          >
            <Minimize2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body Control Switcher */}
      {bodyPanelOpen && (
        <div className="border-b border-white/10 bg-slate-900/55 px-3 py-2 space-y-1.5">
          <div className="grid grid-cols-4 gap-1">
            {BEHAVIOR_MODES.map((m) => {
              const active = behaviorMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectBehaviorMode(m.id)}
                  title={m.title}
                  className={`flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? m.id === 'pilot'
                        ? 'border-amber-400/60 bg-amber-950/70 text-amber-200'
                        : m.id === 'follow'
                        ? 'border-sky-500/60 bg-sky-950/70 text-sky-200'
                        : m.id === 'roam'
                        ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-200'
                        : 'border-slate-500 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {m.id === 'roam' ? (
                    <Compass className="h-3 w-3 shrink-0" />
                  ) : m.id === 'follow' ? (
                    <Footprints className="h-3 w-3 shrink-0" />
                  ) : m.id === 'pilot' ? (
                    <Gamepad2 className="h-3 w-3 shrink-0" />
                  ) : (
                    <PauseCircle className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">{m.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-1 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onCallCompanion}
                className="rounded border border-slate-800 bg-slate-950/90 px-2 py-0.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                title="Walk companion to you"
              >
                Come
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('wave')}
                className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950/90 px-2 py-0.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                title="Make companion wave"
              >
                <Hand className="h-2.5 w-2.5" />
                <span>Wave</span>
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('jump')}
                className="rounded border border-slate-800 bg-slate-950/90 px-2 py-0.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                title="Make companion jump"
              >
                Jump
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('celebrate')}
                className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950/90 px-2 py-0.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                title="Make companion celebrate"
              >
                <Sparkles className="h-2.5 w-2.5" />
                <span>Cheer</span>
              </button>
            </div>
            {behaviorMode === 'pilot' && (
              <span className="text-[10px] font-medium text-amber-300 whitespace-nowrap">
                WASD + Space
              </span>
            )}
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm leading-relaxed select-text"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.role === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span>
                {msg.role === 'user'
                  ? 'You'
                  : msg.role === 'error'
                  ? 'System'
                  : 'Companion'}
              </span>
              {msg.model && msg.role === 'assistant' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[10px] text-emerald-400/90">
                    {msg.model}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{msg.timestamp}</span>
            </div>

            <div
              className={`max-w-[90%] rounded-lg px-3.5 py-2.5 whitespace-pre-wrap break-words ${
                msg.role === 'user'
                  ? 'bg-emerald-600 text-white'
                  : msg.role === 'error'
                  ? 'border border-rose-500/40 bg-rose-950/75 text-rose-200'
                  : 'border border-slate-800 bg-slate-900/95 text-slate-100'
              }`}
            >
              <div>{msg.text}</div>
              {msg.screenshotInspected && (
                <div className="mt-1 text-[10px] text-emerald-100/80">
                  Screenshot inspected &amp; auto-removed
                </div>
              )}
              {msg.role === 'error' &&
                (msg.retryPrompt || onSwitchToLocalAi || onOpenApiKeysSettings) && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {msg.retryPrompt && onRetry && (
                    <button
                      type="button"
                      onClick={() => onRetry(msg.retryPrompt!, msg.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-rose-400/50 bg-rose-900/60 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-800/80 transition-colors cursor-pointer"
                    >
                      <RotateCw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                  )}
                  {onOpenApiKeysSettings &&
                    /key|not configured|connected|quota|limit|429|401|403|exhausted|unavailable/i.test(
                      msg.text
                    ) && (
                      <button
                        type="button"
                        onClick={onOpenApiKeysSettings}
                        className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/50 bg-sky-900/70 px-2.5 py-1 text-xs font-medium text-sky-100 hover:bg-sky-800/80 transition-colors cursor-pointer"
                      >
                        <KeyRound className="h-3 w-3" />
                        <span>Connect API Key</span>
                      </button>
                    )}
                  {onSwitchToLocalAi &&
                    !modelPreference.startsWith('hf:') &&
                    /limit|quota|429|free-models-per-day|key|not configured|connected|exhausted|unavailable/i.test(
                      msg.text
                    ) && (
                      <button
                        type="button"
                        onClick={() => onSwitchToLocalAi(msg.retryPrompt, msg.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/50 bg-emerald-900/70 px-2.5 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-800/80 transition-colors cursor-pointer"
                      >
                        <Cpu className="h-3 w-3" />
                        <span>Use Unlimited Local AI</span>
                      </button>
                    )}
                </div>
              )}
            </div>

            {msg.actionSummary && msg.actionSummary.length > 0 && (
              <div className="mt-1.5 max-w-[90%] text-[11px] text-emerald-400/90 font-mono-tabular">
                {msg.actionSummary.length <= 2
                  ? msg.actionSummary.join(' · ')
                  : `${msg.actionSummary.length} world actions queued (${msg.actionSummary.slice(0, 2).join(' · ')}, +${msg.actionSummary.length - 2} more)`}
              </div>
            )}
          </div>
        ))}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-slate-300 py-1">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
            <span>{sendingLabel || 'Planning blocks in world...'}</span>
          </div>
        )}
      </div>

      {/* Input & Model Selector (always active so user can add plans or paste screenshots anytime) */}
      <div className="border-t border-white/10 bg-slate-900/85 p-3">
        {pendingScreenshot && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-slate-950/95 px-2.5 py-1.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={pendingScreenshot.previewUrl}
                alt="Pending screenshot"
                className="h-10 w-16 shrink-0 rounded border border-slate-700 object-cover"
              />
              <div className="min-w-0">
                <div className="text-xs font-medium text-emerald-300 truncate">
                  Screenshot attached
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  AI inspects it on send, then auto-removes it
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearScreenshot}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer shrink-0"
              title="Remove screenshot"
              aria-label="Remove screenshot"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void attachBlob(file);
          }}
        />

        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={inputValue}
            onChange={(e) => onInputChange(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder={
              companionStatus.busy
                ? 'Add to active build, guide AI, or paste screenshot (Ctrl+V)...'
                : 'Talk, command, or paste screenshot (Ctrl+V) to debug...'
            }
            className="min-h-[44px] max-h-28 flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              pendingScreenshot
                ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-300'
                : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500 hover:text-white'
            }`}
            title="Attach screenshot (or paste Ctrl+V in chat box)"
            aria-label="Attach screenshot"
          >
            <ImagePlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onSend}
            disabled={!inputValue.trim() && !pendingScreenshot}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title={isSending ? 'Send now (supersedes pending request)' : 'Send message'}
          >
            <Send className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          {panelSize.w >= 340 && (
            <span className="shrink-0 truncate">Enter send · Drag edge resize</span>
          )}
          <div className="flex flex-1 items-center justify-end gap-1 min-w-0">
            <label className="relative flex flex-1 items-center justify-end gap-1 min-w-0">
              <Cpu className="h-3 w-3 shrink-0 text-emerald-400/80" />
              {(() => {
                const list = availableModels && availableModels.length > 0 ? availableModels : MODEL_OPTIONS;
                const autoGroup = list.filter((m) => m.group === 'auto');
                const groqGroup = list.filter((m) => m.group === 'groq');
                const googleGroup = list.filter((m) => m.group === 'api_cloud');
                const orGroup = list.filter((m) => m.group === 'openrouter_free');
                const localGroup = list.filter((m) => m.group === 'local_hf');
                const activeMeta = list.find((m) => m.id === modelPreference);
                return (
                  <select
                    value={modelPreference}
                    onChange={(e) => onSelectModelPreference(e.target.value as ModelPreference)}
                    aria-label="Select AI Model"
                    title={
                      [activeMeta?.description, modelsNote].filter(Boolean).join(' | ') ||
                      'Select working AI model'
                    }
                    className="w-full max-w-[220px] appearance-none rounded border border-slate-700/90 bg-slate-950 py-0.5 pl-2 pr-6 text-[11px] font-medium text-slate-200 hover:border-emerald-500/60 focus:border-emerald-500 focus:outline-none cursor-pointer truncate"
                  >
                    {autoGroup.length > 0 && (
                      <optgroup label="Smart Auto-Retry Routing">
                        {autoGroup.map((m) => (
                          <option key={m.id} value={m.id}>
                            [{m.tier}] {m.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groqGroup.length > 0 && (
                      <optgroup label="Groq Working Models · GROQ_API_KEY">
                        {groqGroup.map((m) => (
                          <option key={m.id} value={m.id}>
                            [{m.tier}] {m.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {googleGroup.length > 0 && (
                      <optgroup label="Google Cloud Working · GEMINI_API_KEY">
                        {googleGroup.map((m) => (
                          <option key={m.id} value={m.id}>
                            [{m.tier}] {m.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {orGroup.length > 0 && (
                      <optgroup label="OpenRouter Free Working · OPENROUTER_API_KEY">
                        {orGroup.map((m) => (
                          <option key={m.id} value={m.id}>
                            [{m.tier}] {m.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {localGroup.length > 0 && (
                      <optgroup label="Free Browser Local AI (No Key Needed)">
                        {localGroup.map((m) => (
                          <option key={m.id} value={m.id}>
                            [{m.tier}] {m.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                );
              })()}
              <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-slate-400" />
            </label>
            {onOpenApiKeysSettings && (
              <button
                type="button"
                onClick={onOpenApiKeysSettings}
                title="Connect your own Gemini / Groq / OpenRouter API Keys (saved in browser)"
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-slate-950 text-slate-300 hover:border-sky-500/60 hover:text-sky-300 transition-colors cursor-pointer"
                aria-label="Connect API Keys"
              >
                <KeyRound className="h-3 w-3" />
              </button>
            )}
            {onRefreshModels && (
              <button
                type="button"
                onClick={onRefreshModels}
                disabled={Boolean(isRefreshingModels)}
                title={modelsNote || 'Re-test & filter working models for your API keys'}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-slate-950 text-slate-300 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50 transition-colors cursor-pointer"
                aria-label="Refresh working models"
              >
                <RotateCw className={`h-3 w-3 ${isRefreshingModels ? 'animate-spin text-emerald-400' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
