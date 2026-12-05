import React, { useState } from 'react';
import { Box, Grid, Hammer, Layers, Pickaxe, RotateCw } from 'lucide-react';
import {
  BLOCK_CATALOG,
  BLOCK_SHAPES,
  BLOCK_TYPES,
  HOTBAR_BLOCKS,
  type BlockFacing,
  type BlockShape,
  type BlockType,
} from '../types/game';

interface HotbarDockProps {
  selectedBlock: BlockType;
  onSelectBlock: (block: BlockType) => void;
  selectedShape: BlockShape;
  selectedFacing: BlockFacing;
  onSelectShape: (shape: BlockShape) => void;
  onRotateFacing: () => void;
  toolMode: 'auto' | 'place' | 'mine';
  onChangeToolMode: (mode: 'auto' | 'place' | 'mine') => void;
  previews: Partial<Record<BlockType, string>>;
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

export const HotbarDock: React.FC<HotbarDockProps> = ({
  selectedBlock,
  onSelectBlock,
  selectedShape,
  selectedFacing,
  onSelectShape,
  onRotateFacing,
  toolMode,
  onChangeToolMode,
  previews,
}) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shapeOpen, setShapeOpen] = useState(false);

  return (
    <div className="pointer-events-auto fixed bottom-4 left-1/2 z-20 -translate-x-1/2 flex flex-col items-center gap-2 max-w-[96vw]">
      {shapeOpen && (
        <div className="rounded-xl border border-slate-700 bg-slate-950/95 p-2.5 shadow-2xl w-[min(420px,92vw)]">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
            <span className="font-display font-semibold">Block Shape</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRotateFacing}
                className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:border-emerald-500/60 cursor-pointer"
                title="Rotate facing direction (R)"
              >
                <RotateCw className="h-3 w-3" />
                <span className="uppercase">{selectedFacing}</span>
              </button>
              <button
                type="button"
                onClick={() => setShapeOpen(false)}
                className="text-slate-400 hover:text-slate-100 cursor-pointer"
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
                    setShapeOpen(false);
                  }}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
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
      )}

      {paletteOpen && (
        <div className="rounded-xl border border-slate-700 bg-slate-950/95 p-3 shadow-2xl w-[min(600px,92vw)] max-h-[50vh] overflow-y-auto space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-display font-semibold">All Materials ({BLOCK_TYPES.length})</span>
            <button
              type="button"
              onClick={() => setPaletteOpen(false)}
              className="text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              Close
            </button>
          </div>
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-rose-400">
              Redstone &amp; Electricity (E / R-Click to toggle switches)
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5">
              {BLOCK_TYPES.filter((t) => BLOCK_CATALOG[t].redstone).map((type) => {
                const meta = BLOCK_CATALOG[type];
                const active = selectedBlock === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      onSelectBlock(type);
                      setPaletteOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'border-rose-400 bg-rose-950/60 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-rose-500/50'
                    }`}
                  >
                    {previews[type] ? (
                      <img
                        src={previews[type]}
                        alt={meta.label}
                        className="h-7 w-7 rounded-sm border border-black/40"
                        style={{ imageRendering: 'pixelated' }}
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
          </div>
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              Building &amp; Terrain Blocks
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5">
              {BLOCK_TYPES.filter((t) => !BLOCK_CATALOG[t].redstone).map((type) => {
                const meta = BLOCK_CATALOG[type];
                const active = selectedBlock === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      onSelectBlock(type);
                      setPaletteOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'border-emerald-400 bg-emerald-950/60 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {previews[type] ? (
                      <img
                        src={previews[type]}
                        alt={meta.label}
                        className="h-7 w-7 rounded-sm border border-black/40"
                        style={{ imageRendering: 'pixelated' }}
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
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/95 px-2.5 py-2 shadow-2xl">
        {/* Click mode selector for effortless mouse/trackpad use */}
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-0.5 mr-1">
          <button
            type="button"
            onClick={() => onChangeToolMode('auto')}
            title="Left-click Mine · Right-click or Shift+Click Place"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              toolMode === 'auto'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Auto</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode('mine')}
            title="Click to break blocks"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              toolMode === 'mine'
                ? 'bg-rose-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Pickaxe className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Mine</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode('place')}
            title="Click to place selected block"
            className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              toolMode === 'place'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Hammer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Place</span>
          </button>
        </div>

        {/* 9 Hotbar Slots */}
        <div className="flex items-center gap-1 overflow-x-auto">
          {HOTBAR_BLOCKS.map((type, idx) => {
            const meta = BLOCK_CATALOG[type];
            const active = selectedBlock === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => onSelectBlock(type)}
                title={`${idx + 1}: ${meta.label}`}
                className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition-transform cursor-pointer ${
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
                    className="h-6 w-6 rounded-xs"
                    style={{ imageRendering: 'pixelated' }}
                  />
                ) : (
                  <span
                    className="h-6 w-6 rounded-xs"
                    style={{ backgroundColor: meta.color }}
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
          className={`flex h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium shrink-0 transition-colors cursor-pointer ${
            shapeOpen || selectedShape !== 'cube'
              ? 'border-emerald-400 bg-slate-800 text-emerald-300'
              : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
          }`}
        >
          <Box className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{SHAPE_LABEL[selectedShape]}</span>
        </button>

        {/* Expand all blocks */}
        <button
          type="button"
          onClick={() => {
            setPaletteOpen((p) => !p);
            setShapeOpen(false);
          }}
          title="All 30 block materials"
          className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
            paletteOpen
              ? 'border-emerald-400 bg-slate-800 text-emerald-300'
              : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
          }`}
        >
          <Grid className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

