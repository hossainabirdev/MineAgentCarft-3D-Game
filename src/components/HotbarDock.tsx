import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Grid,
  GripVertical,
  Hammer,
  Hand,
  Layers,
  PackageOpen,
  Pickaxe,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import {
  BLOCK_CATALOG,
  BLOCK_SHAPES,
  BLOCK_TYPES,
  HOTBAR_BLOCKS,
  type BlockCategory,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type ToolMode,
} from '../types/game';

interface HotbarDockProps {
  selectedBlock: BlockType;
  onSelectBlock: (block: BlockType) => void;
  selectedShape: BlockShape;
  selectedFacing: BlockFacing;
  onSelectShape: (shape: BlockShape) => void;
  onRotateFacing: () => void;
  toolMode: ToolMode;
  onChangeToolMode: (mode: ToolMode) => void;
  carryingLabel?: string | null;
  previews: Partial<Record<BlockType, string>>;
  resetSignal?: number;
}

const SHAPE_LABEL: Record<BlockShape, string> = {
  cube: 'Cube',
  slab: 'Slab',
  pillar: 'Pillar',
  cylinder: 'Cylinder',
  wedge: 'Wedge',
  cone: 'Cone',
  sphere: 'Sphere',
};

const HOTBAR_LAYOUT_KEY = 'mineai_hotbar_layout_v1';
const MARGIN = 10;
const MIN_DOCK_WIDTH = 340;
const MAX_DOCK_WIDTH = 1080;

interface HotbarLayoutState {
  x: number;
  y: number;
  width: number | null;
  scale: number;
}

function getDefaultHotbarLayout(): HotbarLayoutState {
  if (typeof window === 'undefined') {
    return { x: 240, y: 640, width: null, scale: 1 };
  }
  const estW = Math.min(820, window.innerWidth - MARGIN * 2);
  return {
    x: Math.max(MARGIN, Math.round((window.innerWidth - estW) / 2)),
    y: Math.max(MARGIN, window.innerHeight - 78),
    width: null,
    scale: 1,
  };
}

function loadHotbarLayout(): HotbarLayoutState {
  try {
    const raw = localStorage.getItem(HOTBAR_LAYOUT_KEY);
    if (!raw) return getDefaultHotbarLayout();
    const parsed = JSON.parse(raw) as Partial<HotbarLayoutState>;
    const def = getDefaultHotbarLayout();
    return {
      x: typeof parsed.x === 'number' && Number.isFinite(parsed.x) ? parsed.x : def.x,
      y: typeof parsed.y === 'number' && Number.isFinite(parsed.y) ? parsed.y : def.y,
      width:
        typeof parsed.width === 'number' && Number.isFinite(parsed.width)
          ? Math.max(MIN_DOCK_WIDTH, Math.min(MAX_DOCK_WIDTH, parsed.width))
          : null,
      scale:
        typeof parsed.scale === 'number' && Number.isFinite(parsed.scale)
          ? Math.max(0.76, Math.min(1.38, parsed.scale))
          : 1,
    };
  } catch {
    return getDefaultHotbarLayout();
  }
}

export const HotbarDock: React.FC<HotbarDockProps> = ({
  selectedBlock,
  onSelectBlock,
  selectedShape,
  selectedFacing,
  onSelectShape,
  onRotateFacing,
  toolMode,
  onChangeToolMode,
  carryingLabel,
  previews,
  resetSignal,
}) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shapeOpen, setShapeOpen] = useState(false);

  const barRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<HotbarLayoutState>(() => loadHotbarLayout());
  const hasUserPositionedRef = useRef<boolean>(
    typeof window !== 'undefined' && Boolean(localStorage.getItem(HOTBAR_LAYOUT_KEY))
  );
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState<'e' | 'w' | 'n' | 's' | 'ne' | 'se' | 'nw' | 'sw' | null>(null);

  const dragOffsetRef = useRef({ dx: 0, dy: 0 });
  const resizeStartRef = useRef<{
    dir: 'e' | 'w' | 'n' | 's' | 'ne' | 'se' | 'nw' | 'sw';
    startX: number;
    startY: number;
    startPosX: number;
    startPosY: number;
    startW: number;
    startScale: number;
  } | null>(null);

  const clampPos = useCallback((x: number, y: number, w: number, h: number) => {
    if (typeof window === 'undefined') return { x, y };
    const maxX = Math.max(MARGIN, window.innerWidth - w - MARGIN);
    const maxY = Math.max(MARGIN, window.innerHeight - h - MARGIN);
    return {
      x: Math.max(MARGIN, Math.min(maxX, x)),
      y: Math.max(MARGIN, Math.min(maxY, y)),
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HOTBAR_LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // ignore storage errors
    }
  }, [layout]);

  // Center precisely once measured on first mount (unless user already saved a custom position)
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setLayout((prev) => {
      if (!hasUserPositionedRef.current) {
        return {
          ...prev,
          x: Math.max(MARGIN, Math.round((window.innerWidth - rect.width) / 2)),
          y: Math.max(MARGIN, Math.round(window.innerHeight - rect.height - 16)),
        };
      }
      const clamped = clampPos(prev.x, prev.y, rect.width, rect.height);
      if (clamped.x === prev.x && clamped.y === prev.y) return prev;
      return { ...prev, ...clamped };
    });
  }, [clampPos]);

  useEffect(() => {
    const onWinResize = () => {
      const rect = barRef.current?.getBoundingClientRect();
      const w = rect?.width ?? 720;
      const h = rect?.height ?? 60;
      setLayout((prev) => ({
        ...prev,
        ...clampPos(prev.x, prev.y, w, h),
      }));
    };
    window.addEventListener('resize', onWinResize);
    return () => window.removeEventListener('resize', onWinResize);
  }, [clampPos]);

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select')) return;
    e.preventDefault();
    hasUserPositionedRef.current = true;
    dragOffsetRef.current = {
      dx: e.clientX - layout.x,
      dy: e.clientY - layout.y,
    };
    setDragging(true);
  };

  const startResize =
    (dir: 'e' | 'w' | 'n' | 's' | 'ne' | 'se' | 'nw' | 'sw') => (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      hasUserPositionedRef.current = true;
      const rect = barRef.current?.getBoundingClientRect();
      resizeStartRef.current = {
        dir,
        startX: e.clientX,
        startY: e.clientY,
        startPosX: layout.x,
        startPosY: layout.y,
        startW: layout.width ?? Math.round(rect?.width ?? 760),
        startScale: layout.scale,
      };
      setResizing(dir);
    };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const rect = barRef.current?.getBoundingClientRect();
      const w = rect?.width ?? 720;
      const h = rect?.height ?? 60;
      const clamped = clampPos(
        e.clientX - dragOffsetRef.current.dx,
        e.clientY - dragOffsetRef.current.dy,
        w,
        h
      );
      setLayout((prev) => ({ ...prev, ...clamped }));
    };
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging, clampPos]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: PointerEvent) => {
      const st = resizeStartRef.current;
      if (!st) return;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      const maxWinW = Math.min(MAX_DOCK_WIDTH, window.innerWidth - MARGIN * 2);
      const rightEdge = st.startPosX + st.startW;

      let nextW = st.startW;
      let nextX = st.startPosX;
      let nextScale = st.startScale;

      if (st.dir.includes('e')) {
        nextW = Math.max(MIN_DOCK_WIDTH, Math.min(maxWinW, st.startW + dx));
      } else if (st.dir.includes('w')) {
        nextW = Math.max(MIN_DOCK_WIDTH, Math.min(rightEdge - MARGIN, st.startW - dx));
        nextX = rightEdge - nextW;
      }

      if (st.dir.includes('s')) {
        nextScale = Math.max(0.76, Math.min(1.38, st.startScale + dy * 0.0045));
      } else if (st.dir.includes('n')) {
        nextScale = Math.max(0.76, Math.min(1.38, st.startScale - dy * 0.0045));
      }

      const rect = barRef.current?.getBoundingClientRect();
      const h = rect?.height ?? 60;
      const clamped = clampPos(nextX, st.startPosY, nextW, h);
      setLayout((prev) => ({
        ...prev,
        width: Math.round(nextW),
        scale: Number(nextScale.toFixed(2)),
        x: clamped.x,
        y: clamped.y,
      }));
    };
    const onUp = () => {
      resizeStartRef.current = null;
      setResizing(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [resizing, clampPos]);

  const resetHotbarLayout = useCallback(() => {
    hasUserPositionedRef.current = false;
    localStorage.removeItem(HOTBAR_LAYOUT_KEY);
    const rect = barRef.current?.getBoundingClientRect();
    const w = Math.min(820, rect?.width ?? 760, window.innerWidth - MARGIN * 2);
    const h = rect?.height ?? 60;
    setLayout({
      x: Math.max(MARGIN, Math.round((window.innerWidth - w) / 2)),
      y: Math.max(MARGIN, Math.round(window.innerHeight - h - 12)),
      width: null,
      scale: 1,
    });
  }, []);

  useEffect(() => {
    if (!resetSignal) return;
    resetHotbarLayout();
  }, [resetSignal, resetHotbarLayout]);

  const openBelow =
    typeof window !== 'undefined' ? layout.y < window.innerHeight * 0.45 : false;
  const isCompactViewport =
    typeof window !== 'undefined' && (window.innerWidth < 640 || window.innerHeight < 520);
  const slotPx = Math.round((isCompactViewport ? 36 : 42) * layout.scale);
  const iconPx = Math.round((isCompactViewport ? 20 : 24) * layout.scale);
  const compactMode = (layout.width !== null && layout.width < 680) || isCompactViewport;

  return (
    <div
      style={{ transform: `translate3d(${layout.x}px, ${layout.y}px, 0)` }}
      className="pointer-events-auto fixed left-0 top-0 z-20 flex flex-col items-center gap-2 max-w-[calc(100vw-20px)]"
    >
      {openBelow === false && shapeOpen && (
        <ShapePopover
          selectedShape={selectedShape}
          selectedFacing={selectedFacing}
          onSelectShape={onSelectShape}
          onRotateFacing={onRotateFacing}
          onClose={() => setShapeOpen(false)}
        />
      )}

      {openBelow === false && paletteOpen && (
        <PalettePopover
          selectedBlock={selectedBlock}
          onSelectBlock={onSelectBlock}
          previews={previews}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      <div
        ref={barRef}
        onPointerDown={startDrag}
        style={{
          width: layout.width ? `${layout.width}px` : undefined,
        }}
        className={`relative flex flex-nowrap items-center gap-1.5 rounded-xl border bg-slate-950/92 backdrop-blur-md px-2 sm:px-2.5 py-1.5 sm:py-2 shadow-2xl select-none max-w-[calc(100vw-16px)] overflow-visible ${
          dragging || resizing ? 'border-emerald-400/70' : 'border-white/10'
        }`}
      >
        {/* Edge & corner resize handles */}
        <div
          onPointerDown={startResize('e')}
          title="Drag edge to resize bar width"
          className="hidden sm:block absolute bottom-2 right-0 top-2 w-1.5 cursor-ew-resize hover:bg-emerald-400/35 rounded-r touch-none"
        />
        <div
          onPointerDown={startResize('w')}
          title="Drag edge to resize bar width"
          className="hidden sm:block absolute bottom-2 left-0 top-2 w-1.5 cursor-ew-resize hover:bg-emerald-400/35 rounded-l touch-none"
        />
        <div
          onPointerDown={startResize('n')}
          title="Drag top edge to scale bar size"
          className="hidden sm:block absolute left-2 right-2 top-0 h-1.5 cursor-ns-resize hover:bg-emerald-400/35 rounded-t touch-none"
        />
        <div
          onPointerDown={startResize('s')}
          title="Drag bottom edge to scale bar size"
          className="hidden sm:block absolute bottom-0 left-2 right-2 h-1.5 cursor-ns-resize hover:bg-emerald-400/35 rounded-b touch-none"
        />
        <div
          onPointerDown={startResize('ne')}
          title="Drag corner to resize width & size"
          className="hidden sm:block absolute right-0 top-0 h-3 w-3 cursor-nesw-resize touch-none"
        />
        <div
          onPointerDown={startResize('se')}
          title="Drag corner to resize width & size"
          className="hidden sm:block absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize touch-none"
        />
        <div
          onPointerDown={startResize('nw')}
          title="Drag corner to resize width & size"
          className="hidden sm:block absolute left-0 top-0 h-3 w-3 cursor-nwse-resize touch-none"
        />
        <div
          onPointerDown={startResize('sw')}
          title="Drag corner to resize width & size"
          className="hidden sm:block absolute bottom-0 left-0 h-3 w-3 cursor-nesw-resize touch-none"
        />

        {/* Drag grip */}
        <div
          onDoubleClick={resetHotbarLayout}
          title="Drag anywhere on bar to move · Drag edges/corners to resize · Double-click grip to reset"
          className="flex items-center justify-center rounded-md px-0.5 py-1 text-slate-500 hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0 touch-none"
        >
          <GripVertical className="h-4 w-4" />
        </div>

        {/* Click mode selector including Use (E) and Pick/Drop (G) */}
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeToolMode('auto')}
            title="Auto (Q to cycle): Left-click Mine · Right-click Place or Use Switch/Device"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              toolMode === 'auto'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            {!compactMode && <span className="hidden lg:inline">Auto</span>}
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode('mine')}
            title="Mine (Q to cycle): Click to break blocks"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              toolMode === 'mine'
                ? 'bg-rose-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Pickaxe className="h-3.5 w-3.5 shrink-0" />
            {!compactMode && <span className="hidden lg:inline">Mine</span>}
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode('place')}
            title="Place (Q to cycle): Click to place selected block"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              toolMode === 'place'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Hammer className="h-3.5 w-3.5 shrink-0" />
            {!compactMode && <span className="hidden lg:inline">Place</span>}
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode('use')}
            title="Use (E / Q to cycle): Interact with switches, doors, computers, calculators, cars & planes"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              toolMode === 'use'
                ? 'bg-amber-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Hand className="h-3.5 w-3.5 shrink-0" />
            {!compactMode && <span className="hidden lg:inline">Use</span>}
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode('pick')}
            title={
              carryingLabel
                ? `Holding ${carryingLabel} · Click or press G to drop/place`
                : 'Pick / Carry (G): Pick up blocks or 3D inventions into your hand'
            }
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              toolMode === 'pick' || Boolean(carryingLabel)
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <PackageOpen className="h-3.5 w-3.5 shrink-0" />
            {!compactMode && (
              <span className="hidden lg:inline">{carryingLabel ? 'Drop' : 'Pick'}</span>
            )}
          </button>
        </div>

        {/* 9 Hotbar Slots - strictly single horizontal row, scrolls inside when narrow */}
        <div className="flex flex-1 min-w-0 flex-nowrap items-center justify-start md:justify-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {HOTBAR_BLOCKS.map((type, idx) => {
            const meta = BLOCK_CATALOG[type];
            const active = selectedBlock === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => onSelectBlock(type)}
                title={`${idx + 1}: ${meta.label}`}
                style={{ width: `${slotPx}px`, height: `${slotPx}px` }}
                className={`relative flex shrink-0 items-center justify-center rounded-lg border transition-transform cursor-pointer ${
                  active
                    ? 'border-emerald-400 bg-slate-800 -translate-y-0.5 shadow-md'
                    : 'border-slate-800 bg-slate-900 hover:border-slate-600'
                }`}
              >
                <span className="font-mono-tabular absolute left-1 top-0.5 text-[10px] text-slate-400">
                  {idx + 1}
                </span>
                {previews[type] ? (
                  <img
                    src={previews[type]}
                    alt={meta.label}
                    style={{
                      width: `${iconPx}px`,
                      height: `${iconPx}px`,
                    }}
                    className="rounded-xs object-cover"
                  />
                ) : (
                  <span
                    style={{
                      width: `${iconPx}px`,
                      height: `${iconPx}px`,
                      backgroundColor: meta.color,
                    }}
                    className="rounded-xs"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Shape picker */}
        <button
          type="button"
          onClick={() => {
            setShapeOpen((p) => !p);
            setPaletteOpen(false);
          }}
          title={`Block shape: ${SHAPE_LABEL[selectedShape]} (${selectedFacing.toUpperCase()})`}
          style={{ height: `${slotPx}px` }}
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
            shapeOpen || selectedShape !== 'cube'
              ? 'border-emerald-400 bg-slate-800 text-emerald-300'
              : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
          }`}
        >
          <Box className="h-3.5 w-3.5 shrink-0" />
          {!compactMode && <span className="hidden md:inline">{SHAPE_LABEL[selectedShape]}</span>}
        </button>

        {/* Expand all blocks */}
        <button
          type="button"
          onClick={() => {
            setPaletteOpen((p) => !p);
            setShapeOpen(false);
          }}
          title={`All ${BLOCK_TYPES.length} block materials`}
          style={{ width: `${Math.max(36, slotPx - 4)}px`, height: `${slotPx}px` }}
          className={`flex shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
            paletteOpen
              ? 'border-emerald-400 bg-slate-800 text-emerald-300'
              : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
          }`}
        >
          <Grid className="h-4 w-4" />
        </button>
      </div>

      {openBelow === true && shapeOpen && (
        <ShapePopover
          selectedShape={selectedShape}
          selectedFacing={selectedFacing}
          onSelectShape={onSelectShape}
          onRotateFacing={onRotateFacing}
          onClose={() => setShapeOpen(false)}
        />
      )}

      {openBelow === true && paletteOpen && (
        <PalettePopover
          selectedBlock={selectedBlock}
          onSelectBlock={onSelectBlock}
          previews={previews}
          onClose={() => setPaletteOpen(false)}
        />
      )}
    </div>
  );
};

const ShapePopover: React.FC<{
  selectedShape: BlockShape;
  selectedFacing: BlockFacing;
  onSelectShape: (shape: BlockShape) => void;
  onRotateFacing: () => void;
  onClose: () => void;
}> = ({ selectedShape, selectedFacing, onSelectShape, onRotateFacing, onClose }) => (
  <div className="rounded-xl border border-slate-700 bg-slate-950/95 p-2.5 shadow-2xl w-[min(420px,92vw)]">
    <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
      <span className="font-display font-semibold">Block Shape</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onRotateFacing}
          className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:border-emerald-500/60 cursor-pointer whitespace-nowrap"
          title="Rotate facing direction (R)"
        >
          <RotateCw className="h-3 w-3" />
          <span className="uppercase">{selectedFacing}</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-slate-100 cursor-pointer whitespace-nowrap"
        >
          Close
        </button>
      </div>
    </div>
    <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
      {BLOCK_SHAPES.map((shape) => {
        const active = selectedShape === shape;
        return (
          <button
            key={shape}
            type="button"
            onClick={() => {
              onSelectShape(shape);
              onClose();
            }}
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'border-emerald-400 bg-emerald-950/60 text-white'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
            }`}
          >
            {SHAPE_LABEL[shape]}
          </button>
        );
      })}
    </div>
  </div>
);

const PALETTE_TABS: Array<{ id: 'all' | BlockCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'color', label: 'Colors' },
  { id: 'architecture', label: 'Build' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'glow', label: 'Glow & Glass' },
  { id: 'redstone', label: 'Redstone' },
];

const PalettePopover: React.FC<{
  selectedBlock: BlockType;
  onSelectBlock: (block: BlockType) => void;
  previews: Partial<Record<BlockType, string>>;
  onClose: () => void;
}> = ({ selectedBlock, onSelectBlock, previews, onClose }) => {
  const [activeTab, setActiveTab] = useState<'all' | BlockCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const q = searchQuery.trim().toLowerCase();
  const visibleBlocks = BLOCK_TYPES.filter((t) => {
    if (activeTab !== 'all' && BLOCK_CATALOG[t].category !== activeTab) return false;
    if (!q) return true;
    const label = BLOCK_CATALOG[t].label.toLowerCase();
    return label.includes(q) || t.toLowerCase().includes(q);
  });

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950/95 p-3 shadow-2xl w-[min(640px,92vw)] max-h-[56vh] flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-300 shrink-0">
        <span className="font-display font-semibold">
          All Materials ({visibleBlocks.length}/{BLOCK_TYPES.length})
        </span>
        <div className="relative flex-1 max-w-[220px]">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search blocks..."
            aria-label="Search block materials"
            className="w-full rounded-md border border-slate-700 bg-slate-900 py-1 pl-6 pr-6 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-slate-100 cursor-pointer shrink-0"
        >
          Close
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-1 shrink-0">
        {PALETTE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {visibleBlocks.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">
          No blocks match &ldquo;{searchQuery}&rdquo;.
        </div>
      ) : (
        <div className="overflow-y-auto pr-0.5 grid grid-cols-5 sm:grid-cols-7 gap-1.5">
          {visibleBlocks.map((type) => {
            const meta = BLOCK_CATALOG[type];
            const active = selectedBlock === type;
            const isRed = Boolean(meta.redstone);
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  onSelectBlock(type);
                  onClose();
                }}
                title={meta.label}
                className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors cursor-pointer ${
                  active
                    ? isRed
                      ? 'border-rose-400 bg-rose-950/60 text-white'
                      : 'border-emerald-400 bg-emerald-950/60 text-white'
                    : isRed
                    ? 'border-slate-800 bg-slate-900 text-slate-300 hover:border-rose-500/50'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                }`}
              >
                {previews[type] ? (
                  <img
                    src={previews[type]}
                    alt={meta.label}
                    className="h-7 w-7 rounded-sm border border-black/40 object-cover"
                  />
                ) : (
                  <span
                    className="h-7 w-7 rounded-sm border border-black/40"
                    style={{ backgroundColor: meta.color }}
                  />
                )}
                <span className="w-full truncate text-center">{meta.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
