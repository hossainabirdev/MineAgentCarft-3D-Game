import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Flame,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { WORLD_MAX_XZ, WORLD_MIN_XZ, type WorldRadarSnapshot } from '../types/game';

export interface WorldMapRasterData {
  width: number;
  height: number;
  step: number;
  rgba: Uint8ClampedArray;
  heights: Uint8Array;
}

export interface MapWaypoint {
  id: string;
  name: string;
  x: number;
  z: number;
  color: string;
}

interface WorldRadarProps {
  expanded: boolean;
  onToggleExpanded: (next: boolean) => void;
  getRadarSnapshot: () => WorldRadarSnapshot | null;
  getMapRaster: (force?: boolean) => WorldMapRasterData | null;
  getTerrainAt?: (x: number, z: number) => { x: number; y: number; z: number; biome: string } | null;
  onTeleport: (x: number, z: number, label?: string) => void;
  onSendAiToCoords?: (x: number, y: number, z: number, label?: string) => void;
  onClose: () => void;
}

const WORLD_SPAN = WORLD_MAX_XZ - WORLD_MIN_XZ;
const WAYPOINTS_STORAGE_KEY = 'mineai_map_waypoints_v1';

const KNOWN_SECTORS: Array<{
  name: string;
  x: number;
  z: number;
  color: string;
  kind: 'biome' | 'cavern';
}> = [
  { name: 'Spawn Plain', x: 0, z: 6, color: '#34d399', kind: 'biome' },
  { name: 'West River', x: -36, z: 0, color: '#38bdf8', kind: 'biome' },
  { name: 'Desert Oasis', x: 68, z: 68, color: '#fbbf24', kind: 'biome' },
  { name: 'SW Harbor', x: -64, z: 76, color: '#60a5fa', kind: 'biome' },
  { name: 'Alpine Peaks', x: -58, z: -52, color: '#cbd5e1', kind: 'biome' },
  { name: 'NW Glacier', x: -168, z: -168, color: '#7dd3fc', kind: 'biome' },
  { name: 'NE Redwoods', x: 168, z: -85, color: '#10b981', kind: 'biome' },
  { name: 'SE Volcanic', x: 168, z: 168, color: '#f97316', kind: 'biome' },
  { name: 'SW Coral Isles', x: -168, z: 168, color: '#f472b6', kind: 'biome' },
  { name: 'Alpine Cavern', x: -66, z: -60, color: '#a78bfa', kind: 'cavern' },
  { name: 'Woodland Grotto', x: 68, z: -64, color: '#34d399', kind: 'cavern' },
  { name: 'Magma Chamber', x: 148, z: 148, color: '#fb7185', kind: 'cavern' },
  { name: 'Diamond Vault', x: -148, z: -148, color: '#22d3ee', kind: 'cavern' },
];

function toPercent(coord: number): number {
  const clamped = Math.max(WORLD_MIN_XZ, Math.min(WORLD_MAX_XZ, coord));
  return ((clamped - WORLD_MIN_XZ) / WORLD_SPAN) * 100;
}

function yawToCardinal(yaw: number): string {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const deg = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function loadWaypoints(): MapWaypoint[] {
  try {
    const raw = localStorage.getItem(WAYPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const WorldRadar: React.FC<WorldRadarProps> = ({
  expanded,
  onToggleExpanded,
  getRadarSnapshot,
  getMapRaster,
  getTerrainAt,
  onTeleport,
  onSendAiToCoords,
  onClose,
}) => {
  const [snapshot, setSnapshot] = useState<WorldRadarSnapshot | null>(() => getRadarSnapshot());
  const [waypoints, setWaypoints] = useState<MapWaypoint[]>(() => loadWaypoints());
  const [pinMode, setPinMode] = useState(false);
  const [newPinName, setNewPinName] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    z: number;
    biome: string;
  } | null>(null);
  const [gotoX, setGotoX] = useState('');
  const [gotoZ, setGotoZ] = useState('');
  const [layers, setLayers] = useState({
    structures: true,
    vehicles: true,
    hazards: true,
    wildlife: true,
    sectors: true,
  });

  const terrainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragPanRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(WAYPOINTS_STORAGE_KEY, JSON.stringify(waypoints));
    } catch {
      // ignore quota
    }
  }, [waypoints]);

  const paintTerrainCanvas = useCallback(
    (force = false) => {
      const canvas = terrainCanvasRef.current;
      const raster = getMapRaster(force);
      if (!canvas || !raster) return;
      if (canvas.width !== raster.width || canvas.height !== raster.height) {
        canvas.width = raster.width;
        canvas.height = raster.height;
      }
      if (!offscreenCanvasRef.current) {
        offscreenCanvasRef.current = document.createElement('canvas');
      }
      const off = offscreenCanvasRef.current;
      if (off.width !== raster.width || off.height !== raster.height) {
        off.width = raster.width;
        off.height = raster.height;
      }
      const offCtx = off.getContext('2d');
      const dstCtx = canvas.getContext('2d');
      if (!offCtx || !dstCtx) return;

      const img = offCtx.createImageData(raster.width, raster.height);
      img.data.set(raster.rgba);
      offCtx.putImageData(img, 0, 0);

      dstCtx.imageSmoothingEnabled = false;
      dstCtx.clearRect(0, 0, canvas.width, canvas.height);
      dstCtx.drawImage(off, 0, 0, canvas.width, canvas.height);
    },
    [getMapRaster]
  );

  useEffect(() => {
    setSnapshot(getRadarSnapshot());
    paintTerrainCanvas(true);
    let tick = 0;
    const id = window.setInterval(() => {
      setSnapshot(getRadarSnapshot());
      tick++;
      if (tick % 6 === 0) {
        paintTerrainCanvas(false);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [getRadarSnapshot, paintTerrainCanvas, expanded]);

  const yawDeg = snapshot ? (-snapshot.player.yaw * 180) / Math.PI : 0;
  const headingCardinal = useMemo(
    () => (snapshot ? yawToCardinal(snapshot.player.yaw) : 'N'),
    [snapshot]
  );

  const clientToWorldCoords = useCallback(
    (clientX: number, clientY: number, el: HTMLElement): { x: number; z: number } => {
      const rect = el.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const nz = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      return {
        x: Math.round(WORLD_MIN_XZ + nx * WORLD_SPAN),
        z: Math.round(WORLD_MIN_XZ + nz * WORLD_SPAN),
      };
    },
    []
  );

  const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragPanRef.current?.moved) return;
    const { x, z } = clientToWorldCoords(e.clientX, e.clientY, e.currentTarget);
    if (expanded && pinMode) {
      const label =
        newPinName.trim() ||
        getTerrainAt?.(x, z)?.biome ||
        `Pin (${x}, ${z})`;
      const colors = ['#f43f5e', '#f59e0b', '#38bdf8', '#a855f7', '#10b981'];
      setWaypoints((prev) => [
        ...prev,
        {
          id: `wp-${Date.now()}`,
          name: label,
          x,
          z,
          color: colors[prev.length % colors.length],
        },
      ]);
      setNewPinName('');
      setPinMode(false);
      return;
    }
    onTeleport(x, z);
    setSnapshot(getRadarSnapshot());
  };

  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPanRef.current?.active) {
      const dx = e.clientX - dragPanRef.current.startX;
      const dy = e.clientY - dragPanRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragPanRef.current.moved = true;
      }
      const maxPan = (zoom - 1) * 260;
      setPan({
        x: Math.max(-maxPan, Math.min(maxPan, dragPanRef.current.origPanX + dx)),
        y: Math.max(-maxPan, Math.min(maxPan, dragPanRef.current.origPanY + dy)),
      });
    }
    if (expanded && getTerrainAt) {
      const { x, z } = clientToWorldCoords(e.clientX, e.clientY, e.currentTarget);
      const col = getTerrainAt(x, z);
      if (col) setHoverInfo(col);
    }
  };

  const clampZoom = (next: number) => {
    const z = Math.max(1, Math.min(4, Number(next.toFixed(2))));
    setZoom(z);
    if (z <= 1) setPan({ x: 0, y: 0 });
  };

  const renderMapOverlays = (showFullDetail: boolean) => (
    <>
      {/* Radiation Fallout Zones */}
      {layers.hazards &&
        snapshot?.radiationZones?.map((rz, i) => {
          const diamPct = Math.max(2.5, ((rz.radius * 2) / WORLD_SPAN) * 100);
          return (
            <div
              key={`rad-${i}`}
              style={{
                left: `${toPercent(rz.x)}%`,
                top: `${toPercent(rz.z)}%`,
                width: `${diamPct}%`,
                height: `${diamPct}%`,
              }}
              title={`Radiation Zone (${rz.x}, ${rz.z}) r=${rz.radius}m`}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-lime-400/70 bg-lime-400/15"
            />
          );
        })}

      {/* Known biome landmarks & caverns */}
      {layers.sectors &&
        KNOWN_SECTORS.filter((s) => showFullDetail || s.kind === 'biome').map((sec) => (
          <div
            key={sec.name}
            style={{
              left: `${toPercent(sec.x)}%`,
              top: `${toPercent(sec.z)}%`,
              backgroundColor: sec.color,
            }}
            title={`${sec.name} (${sec.x}, ${sec.z})`}
            className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 border border-slate-950/70 ${
              sec.kind === 'cavern'
                ? 'h-2 w-2 rotate-45 opacity-80'
                : showFullDetail
                ? 'h-2 w-2 rounded-full opacity-75'
                : 'h-1.5 w-1.5 rounded-full opacity-65'
            }`}
          />
        ))}

      {/* Built structures */}
      {layers.structures &&
        snapshot?.structures.map((s) => {
          const left = toPercent(s.x1);
          const top = toPercent(s.z1);
          const width = Math.max(2, toPercent(s.x2) - left);
          const height = Math.max(2, toPercent(s.z2) - top);
          return (
            <div
              key={s.id}
              style={{
                left: `${left}%`,
                top: `${top}%`,
                width: `${width}%`,
                height: `${height}%`,
              }}
              title={s.name}
              className="pointer-events-none absolute rounded-[2px] border border-emerald-300/80 bg-emerald-400/30"
            />
          );
        })}

      {/* Wildlife dots */}
      {layers.wildlife &&
        snapshot?.creatures?.slice(0, showFullDetail ? 80 : 28).map((cr, i) => (
          <div
            key={`cr-${i}`}
            style={{ left: `${toPercent(cr.x)}%`, top: `${toPercent(cr.z)}%` }}
            className={`pointer-events-none absolute h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-75 ${
              cr.habitat === 'water'
                ? 'bg-cyan-300'
                : cr.habitat === 'sky'
                ? 'bg-sky-100'
                : 'bg-lime-200'
            }`}
          />
        ))}

      {/* Inventions / Vehicles / Devices */}
      {layers.vehicles &&
        snapshot?.inventions.map((inv, i) => (
          <div
            key={`${inv.name}-${i}`}
            style={{ left: `${toPercent(inv.x)}%`, top: `${toPercent(inv.z)}%` }}
            title={`${inv.name}${inv.machineKind && inv.machineKind !== 'none' ? ` [${inv.machineKind}]` : ''} (${inv.x}, ${inv.z})`}
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-sky-100/90 bg-sky-400"
          />
        ))}

      {/* Moving Contraptions */}
      {layers.vehicles &&
        snapshot?.contraptions?.map((ctr, i) => (
          <div
            key={`${ctr.name}-${i}`}
            style={{ left: `${toPercent(ctr.x)}%`, top: `${toPercent(ctr.z)}%` }}
            title={`${ctr.name} [${ctr.kind}] (${ctr.x}, ${ctr.z})`}
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-teal-100/90 bg-teal-400 shadow"
          />
        ))}

      {/* Placed & Armed Explosives */}
      {layers.hazards &&
        snapshot?.explosives?.map((ex, i) => (
          <div
            key={`ex-${i}`}
            style={{ left: `${toPercent(ex.x)}%`, top: `${toPercent(ex.z)}%` }}
            title={`${ex.kind.toUpperCase()}${ex.armed ? ' [ARMED]' : ''} (${ex.x}, ${ex.z})`}
            className={`pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border ${
              ex.kind === 'nuke'
                ? 'border-yellow-200 bg-lime-400'
                : 'border-amber-200 bg-rose-500'
            }`}
          />
        ))}

      {/* Custom Saved Waypoints */}
      {waypoints.map((wp) => (
        <div
          key={wp.id}
          style={{
            left: `${toPercent(wp.x)}%`,
            top: `${toPercent(wp.z)}%`,
            borderColor: wp.color,
          }}
          title={`${wp.name} (${wp.x}, ${wp.z})`}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-0.5"
        >
          <span
            style={{ backgroundColor: wp.color }}
            className="h-2.5 w-2.5 rounded-full border border-white shadow"
          />
          {showFullDetail && (
            <span className="rounded bg-slate-950/90 px-1 py-0.2 font-mono-tabular text-[9px] font-semibold text-white whitespace-nowrap border border-white/15">
              {wp.name}
            </span>
          )}
        </div>
      ))}

      {/* Autonomous Bots */}
      {snapshot?.bots.map((bot, i) => (
        <div
          key={`${bot.name}-${i}`}
          style={{ left: `${toPercent(bot.x)}%`, top: `${toPercent(bot.z)}%` }}
          title={`${bot.name} (${bot.role})`}
          className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400"
        />
      ))}

      {/* Companion */}
      {snapshot && (
        <div
          style={{
            left: `${toPercent(snapshot.companion.x)}%`,
            top: `${toPercent(snapshot.companion.z)}%`,
          }}
          title={`Companion (${snapshot.companion.x}, ${snapshot.companion.z})`}
          className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/90 shadow ${
            snapshot.companion.busy ? 'bg-sky-400 ring-2 ring-sky-300/60' : 'bg-emerald-400'
          }`}
        />
      )}

      {/* Player heading arrow */}
      {snapshot && (
        <div
          style={{
            left: `${toPercent(snapshot.player.x)}%`,
            top: `${toPercent(snapshot.player.z)}%`,
            transform: `translate(-50%, -50%) rotate(${yawDeg.toFixed(1)}deg)`,
          }}
          title={`You (${snapshot.player.x}, ${snapshot.player.y}, ${snapshot.player.z})`}
          className="pointer-events-none absolute flex items-center justify-center text-white drop-shadow"
        >
          <Navigation className="h-3.5 w-3.5 fill-white stroke-slate-950 stroke-[1.5]" />
        </div>
      )}
    </>
  );

  // Expanded Interactive Full World Atlas
  if (expanded) {
    return (
      <div
        className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/82 p-3 sm:p-5 select-none"
        role="dialog"
        aria-label="Full Interactive World Atlas"
      >
        <div className="flex w-full max-w-[920px] max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/96 text-slate-100 shadow-2xl">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="font-display text-sm font-bold tracking-wide">
                World Atlas &amp; Tactical Radar
              </span>
              {snapshot?.playerBiome && (
                <span className="rounded-md border border-emerald-500/40 bg-emerald-950/70 px-2 py-0.5 text-[11px] font-medium text-emerald-200 truncate">
                  {snapshot.playerBiome}
                </span>
              )}
              {snapshot && (
                <span className="hidden sm:inline font-mono-tabular text-[11px] text-slate-400">
                  {snapshot.player.x}, {snapshot.player.y}, {snapshot.player.z} · {headingCardinal}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleExpanded(false)}
                className="flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-200 hover:border-slate-500 cursor-pointer"
                title="Collapse to Corner Radar"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mini Radar</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 cursor-pointer"
                title="Close World Atlas (Shift+M)"
                aria-label="Close World Atlas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Main Body: Map Viewport + Right Sidebar */}
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1fr_270px]">
            {/* Interactive Terrain Canvas Container */}
            <div className="relative flex flex-col items-center justify-center overflow-hidden bg-slate-900/90 p-3">
              {/* Map Toolbar */}
              <div className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => clampZoom(zoom - 0.5)}
                    className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-200 hover:border-slate-500 cursor-pointer"
                    title="Zoom Out"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono-tabular w-10 text-center text-[11px] text-slate-300">
                    {zoom.toFixed(1)}x
                  </span>
                  <button
                    type="button"
                    onClick={() => clampZoom(zoom + 0.5)}
                    className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-200 hover:border-slate-500 cursor-pointer"
                    title="Zoom In"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-500 cursor-pointer"
                    title="Reset Zoom & Center"
                  >
                    <RotateCcw className="inline h-3 w-3 mr-1" />
                    Reset
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPinMode((p) => !p)}
                    className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      pinMode
                        ? 'border-rose-400 bg-rose-950/80 text-rose-100'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500/60'
                    }`}
                    title="Click map to drop a saved waypoint pin"
                  >
                    <Plus className="h-3 w-3" />
                    {pinMode ? 'Click Map to Pin' : 'Add Waypoint'}
                  </button>
                  <button
                    type="button"
                    onClick={() => paintTerrainCanvas(true)}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-500 cursor-pointer"
                    title="Re-scan live terrain blocks"
                  >
                    Rescan
                  </button>
                </div>
              </div>

              {pinMode && (
                <div className="mb-2 flex w-full items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs">
                  <MapPin className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                  <input
                    type="text"
                    value={newPinName}
                    onChange={(e) => setNewPinName(e.target.value)}
                    placeholder="Optional waypoint name (then click map)..."
                    className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder-slate-400 outline-none"
                  />
                </div>
              )}

              {/* Map Square */}
              <div className="relative aspect-square w-full max-w-[520px] overflow-hidden rounded-xl border border-slate-700 bg-slate-950 shadow-inner">
                <div
                  onClick={handleMapClick}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    dragPanRef.current = {
                      active: true,
                      moved: false,
                      startX: e.clientX,
                      startY: e.clientY,
                      origPanX: pan.x,
                      origPanY: pan.y,
                    };
                  }}
                  onPointerMove={handleMapPointerMove}
                  onPointerUp={() => {
                    if (dragPanRef.current) {
                      dragPanRef.current.active = false;
                      window.setTimeout(() => {
                        if (dragPanRef.current) dragPanRef.current.moved = false;
                      }, 40);
                    }
                  }}
                  onWheel={(e) => {
                    e.preventDefault();
                    clampZoom(zoom + (e.deltaY < 0 ? 0.35 : -0.35));
                  }}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: 'center center',
                  }}
                  className={`relative h-full w-full ${
                    pinMode ? 'cursor-crosshair' : zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
                  }`}
                >
                  <canvas
                    ref={terrainCanvasRef}
                    className="h-full w-full object-cover [image-rendering:pixelated]"
                  />
                  {/* Subtle coordinate grid overlay */}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
                      backgroundSize: '25% 25%',
                    }}
                  />
                  {renderMapOverlays(true)}
                </div>

                {/* Cardinal labels */}
                <span className="pointer-events-none absolute left-1/2 top-1.5 -translate-x-1/2 rounded bg-slate-950/75 px-1.5 font-mono-tabular text-[10px] font-bold text-slate-200">
                  N (-Z)
                </span>
                <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-slate-950/75 px-1.5 font-mono-tabular text-[10px] font-bold text-slate-300">
                  S (+Z)
                </span>
                <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 rounded bg-slate-950/75 px-1 font-mono-tabular text-[10px] font-bold text-slate-300">
                  W
                </span>
                <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 rounded bg-slate-950/75 px-1 font-mono-tabular text-[10px] font-bold text-slate-300">
                  E
                </span>
              </div>

              {/* Hover Inspector Bar */}
              <div className="mt-2 flex w-full max-w-[520px] items-center justify-between gap-2 text-[11px] text-slate-300">
                {hoverInfo ? (
                  <span className="font-mono-tabular">
                    Cursor: X {hoverInfo.x}, Y {hoverInfo.y}, Z {hoverInfo.z} ·{' '}
                    <span className="text-emerald-300 font-sans">{hoverInfo.biome}</span>
                  </span>
                ) : (
                  <span className="text-slate-400">
                    Click map to teleport · Scroll to zoom · Drag to pan
                  </span>
                )}
                {hoverInfo && onSendAiToCoords && (
                  <button
                    type="button"
                    onClick={() => {
                      onSendAiToCoords(hoverInfo.x, hoverInfo.y + 1, hoverInfo.z, hoverInfo.biome);
                      onClose();
                    }}
                    className="flex items-center gap-1 rounded border border-sky-500/50 bg-sky-950/80 px-2 py-0.5 text-[10px] font-medium text-sky-200 hover:bg-sky-900 cursor-pointer shrink-0"
                  >
                    <Send className="h-2.5 w-2.5" />
                    Send AI
                  </button>
                )}
              </div>
            </div>

            {/* Right Sidebar: Go-To Coords, Layers, Waypoints, Landmarks */}
            <div className="flex flex-col gap-3 overflow-y-auto border-t md:border-t-0 md:border-l border-slate-800 bg-slate-950/90 p-3 text-xs">
              {/* Go-to coordinates */}
              <div>
                <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Crosshair className="h-3 w-3 text-emerald-400" />
                  Coordinate Jump
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const x = Number(gotoX);
                    const z = Number(gotoZ);
                    if (Number.isFinite(x) && Number.isFinite(z)) {
                      onTeleport(x, z, `(${Math.round(x)}, ${Math.round(z)})`);
                    }
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="number"
                    value={gotoX}
                    onChange={(e) => setGotoX(e.target.value)}
                    placeholder="X"
                    min={WORLD_MIN_XZ}
                    max={WORLD_MAX_XZ}
                    className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono-tabular text-xs text-white outline-none focus:border-emerald-500"
                  />
                  <input
                    type="number"
                    value={gotoZ}
                    onChange={(e) => setGotoZ(e.target.value)}
                    placeholder="Z"
                    min={WORLD_MIN_XZ}
                    max={WORLD_MAX_XZ}
                    className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono-tabular text-xs text-white outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    className="rounded border border-emerald-500/60 bg-emerald-900/70 px-2.5 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-800 cursor-pointer"
                  >
                    Go
                  </button>
                </form>
              </div>

              {/* Layer Filters */}
              <div>
                <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Layers className="h-3 w-3 text-sky-400" />
                  Map Layers
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['structures', 'Buildings'],
                      ['vehicles', 'Vehicles'],
                      ['hazards', 'Bombs/Rad'],
                      ['wildlife', 'Wildlife'],
                      ['sectors', 'Biomes/Caves'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                        layers[key]
                          ? 'border-emerald-500/60 bg-emerald-950/75 text-emerald-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Waypoints */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>Saved Waypoints ({waypoints.length})</span>
                </div>
                {waypoints.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    Click &ldquo;Add Waypoint&rdquo; to pin custom bases or craters.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                    {waypoints.map((wp) => (
                      <div
                        key={wp.id}
                        className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-900/80 px-2 py-1"
                      >
                        <button
                          type="button"
                          onClick={() => onTeleport(wp.x, wp.z, wp.name)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] text-slate-200 hover:text-white cursor-pointer"
                        >
                          <span
                            style={{ backgroundColor: wp.color }}
                            className="h-2 w-2 rounded-full shrink-0"
                          />
                          <span className="truncate">{wp.name}</span>
                          <span className="font-mono-tabular text-[10px] text-slate-500 shrink-0">
                            {wp.x},{wp.z}
                          </span>
                        </button>
                        {onSendAiToCoords && (
                          <button
                            type="button"
                            onClick={() => {
                              const col = getTerrainAt?.(wp.x, wp.z);
                              onSendAiToCoords(wp.x, (col?.y ?? 20) + 1, wp.z, wp.name);
                              onClose();
                            }}
                            title="Send AI companion to this waypoint"
                            className="rounded p-1 text-sky-400 hover:bg-slate-800 cursor-pointer"
                          >
                            <Send className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setWaypoints((prev) => prev.filter((item) => item.id !== wp.id))
                          }
                          title="Delete waypoint"
                          className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Biomes & Underground Caverns */}
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Biomes &amp; Underground Caverns
                </div>
                <div className="flex flex-wrap gap-1">
                  {KNOWN_SECTORS.map((sec) => (
                    <button
                      key={sec.name}
                      type="button"
                      onClick={() => onTeleport(sec.x, sec.z, sec.name)}
                      className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900/90 px-1.5 py-1 text-[10px] text-slate-300 hover:border-emerald-500/60 hover:text-white cursor-pointer"
                      title={`Teleport to ${sec.name} (${sec.x}, ${sec.z})`}
                    >
                      {sec.kind === 'cavern' ? (
                        <Flame className="h-2.5 w-2.5 text-amber-400 shrink-0" />
                      ) : (
                        <MapPin className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                      )}
                      <span className="truncate">{sec.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Built Structures */}
              {snapshot && snapshot.structures.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Structures ({snapshot.structures.length})
                  </div>
                  <div className="space-y-1">
                    {snapshot.structures.slice(-8).reverse().map((s) => {
                      const cx = Math.round((s.x1 + s.x2) * 0.5);
                      const cz = Math.round((s.z1 + s.z2) * 0.5);
                      return (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-1 rounded border border-slate-800/90 bg-slate-900/75 px-2 py-1"
                        >
                          <button
                            type="button"
                            onClick={() => onTeleport(cx, cz + 4, s.name)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] text-slate-200 hover:text-white cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3 text-emerald-400 shrink-0" />
                            <span className="truncate">{s.name}</span>
                          </button>
                          <span className="font-mono-tabular text-[10px] text-slate-400 shrink-0">
                            {cx},{cz}
                          </span>
                          {onSendAiToCoords && (
                            <button
                              type="button"
                              onClick={() => {
                                const col = getTerrainAt?.(cx, cz + 4);
                                onSendAiToCoords(cx, (col?.y ?? 20) + 1, cz + 4, s.name);
                                onClose();
                              }}
                              title="Send AI here"
                              className="rounded p-1 text-sky-400 hover:bg-slate-800 cursor-pointer"
                            >
                              <Send className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Compact Corner Minimap Radar
  return (
    <aside
      className="pointer-events-auto fixed left-3 bottom-24 sm:top-24 sm:bottom-auto z-20 w-[248px] rounded-xl border border-white/10 bg-slate-950/94 p-3 text-slate-100 shadow-2xl select-none"
      aria-label="World Radar Minimap"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Compass className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="font-display text-xs font-bold tracking-wide truncate">
            {snapshot?.playerBiome ?? 'World Radar'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {snapshot && (
            <span className="font-mono-tabular text-[10px] text-slate-400">
              {snapshot.player.x},{snapshot.player.z} · {headingCardinal}
            </span>
          )}
          <button
            type="button"
            onClick={() => onToggleExpanded(true)}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-300 cursor-pointer"
            title="Expand Full World Atlas (Shift+M)"
            aria-label="Expand Full World Atlas"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            title="Close World Radar (U)"
            aria-label="Close World Radar"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Top-down clickable terrain & structure map */}
      <div
        onClick={handleMapClick}
        title="Click anywhere on the radar to teleport there"
        className="relative aspect-square w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-900 cursor-crosshair"
      >
        <canvas
          ref={terrainCanvasRef}
          className="h-full w-full object-cover [image-rendering:pixelated]"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '25% 25%',
          }}
        />
        {/* Cardinal labels */}
        <span className="pointer-events-none absolute left-1/2 top-1 -translate-x-1/2 font-mono-tabular text-[9px] font-bold text-white/80 drop-shadow">
          N
        </span>
        <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 font-mono-tabular text-[9px] font-bold text-white/70 drop-shadow">
          S
        </span>
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 font-mono-tabular text-[9px] font-bold text-white/70 drop-shadow">
          W
        </span>
        <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 font-mono-tabular text-[9px] font-bold text-white/70 drop-shadow">
          E
        </span>

        {renderMapOverlays(false)}
      </div>

      {/* Legend */}
      <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
          AI
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rotate-45 bg-sky-400" />
          Craft
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
          Bomb
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
          Bots
        </span>
        <button
          type="button"
          onClick={() => onToggleExpanded(true)}
          className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
        >
          Full Map
        </button>
      </div>

      {/* Quick Teleport Destinations */}
      <div className="mt-2 max-h-24 space-y-1 overflow-y-auto pr-0.5 text-[11px]">
        <div className="flex flex-wrap gap-1">
          {KNOWN_SECTORS.filter((s) => s.kind === 'biome').map((sec) => (
            <button
              key={sec.name}
              type="button"
              onClick={() => onTeleport(sec.x, sec.z, sec.name)}
              className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900/90 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-emerald-500/60 hover:text-white cursor-pointer"
            >
              <MapPin className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
              <span className="truncate">{sec.name}</span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
};
