import React, { useEffect, useState } from 'react';
import { Compass, MapPin, Navigation, Sparkles, X } from 'lucide-react';
import { WORLD_MAX_XZ, WORLD_MIN_XZ, type WorldRadarSnapshot } from '../types/game';

interface WorldRadarProps {
  getRadarSnapshot: () => WorldRadarSnapshot | null;
  onTeleport: (x: number, z: number, label?: string) => void;
  onClose: () => void;
}

const WORLD_SPAN = WORLD_MAX_XZ - WORLD_MIN_XZ;

const KNOWN_SECTORS: Array<{ name: string; x: number; z: number; color: string }> = [
  { name: 'Spawn Plain', x: 0, z: 6, color: '#34d399' },
  { name: 'West River', x: -36, z: 0, color: '#38bdf8' },
  { name: 'Desert Oasis', x: 68, z: 68, color: '#fbbf24' },
  { name: 'SW Harbor', x: -64, z: 76, color: '#60a5fa' },
  { name: 'Alpine Peaks', x: -58, z: -52, color: '#cbd5e1' },
  { name: 'NW Glacier', x: -168, z: -168, color: '#7dd3fc' },
  { name: 'NE Redwoods', x: 168, z: -85, color: '#10b981' },
  { name: 'SE Volcanic', x: 168, z: 168, color: '#f97316' },
  { name: 'SW Coral Isles', x: -168, z: 168, color: '#f472b6' },
];

function toPercent(coord: number): number {
  const clamped = Math.max(WORLD_MIN_XZ, Math.min(WORLD_MAX_XZ, coord));
  return ((clamped - WORLD_MIN_XZ) / WORLD_SPAN) * 100;
}

export const WorldRadar: React.FC<WorldRadarProps> = ({
  getRadarSnapshot,
  onTeleport,
  onClose,
}) => {
  const [snapshot, setSnapshot] = useState<WorldRadarSnapshot | null>(() => getRadarSnapshot());

  useEffect(() => {
    setSnapshot(getRadarSnapshot());
    const id = window.setInterval(() => {
      setSnapshot(getRadarSnapshot());
    }, 250);
    return () => window.clearInterval(id);
  }, [getRadarSnapshot]);

  const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nz = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const worldX = Math.round(WORLD_MIN_XZ + nx * WORLD_SPAN);
    const worldZ = Math.round(WORLD_MIN_XZ + nz * WORLD_SPAN);
    onTeleport(worldX, worldZ);
    setSnapshot(getRadarSnapshot());
  };

  const yawDeg = snapshot ? (-snapshot.player.yaw * 180) / Math.PI : 0;

  return (
    <aside
      className="pointer-events-auto fixed left-3 bottom-24 sm:top-24 sm:bottom-auto z-20 w-[244px] rounded-xl border border-white/10 bg-slate-950/92 p-3 text-slate-100 backdrop-blur-md shadow-2xl select-none"
      aria-label="World Radar Minimap"
    >
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Compass className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="font-display text-xs font-bold tracking-wide truncate">
            World Radar
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {snapshot && (
            <span className="font-mono-tabular text-[10px] text-slate-400">
              {snapshot.player.x}, {snapshot.player.z}
            </span>
          )}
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

      {/* Top-down clickable map (WORLD_MIN_XZ..WORLD_MAX_XZ) */}
      <div
        onClick={handleMapClick}
        title="Click anywhere on the radar to teleport there"
        className="relative aspect-square w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-900/95 cursor-crosshair"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.08) 1px, transparent 1px)',
          backgroundSize: '25% 25%',
        }}
      >
        {/* Cardinal labels */}
        <span className="pointer-events-none absolute left-1/2 top-1 -translate-x-1/2 font-mono-tabular text-[9px] font-bold text-slate-400">
          N
        </span>
        <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 font-mono-tabular text-[9px] font-bold text-slate-500">
          S
        </span>
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 font-mono-tabular text-[9px] font-bold text-slate-500">
          W
        </span>
        <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 font-mono-tabular text-[9px] font-bold text-slate-500">
          E
        </span>

        {/* Known biome landmarks */}
        {KNOWN_SECTORS.map((sec) => (
          <div
            key={sec.name}
            style={{
              left: `${toPercent(sec.x)}%`,
              top: `${toPercent(sec.z)}%`,
              backgroundColor: sec.color,
            }}
            title={`${sec.name} (${sec.x}, ${sec.z})`}
            className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55"
          />
        ))}

        {/* Built structures */}
        {snapshot?.structures.map((s) => {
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
              className="pointer-events-none absolute rounded-[2px] border border-emerald-400/70 bg-emerald-400/30"
            />
          );
        })}

        {/* Inventions / Vehicles / Devices */}
        {snapshot?.inventions.map((inv, i) => (
          <div
            key={`${inv.name}-${i}`}
            style={{ left: `${toPercent(inv.x)}%`, top: `${toPercent(inv.z)}%` }}
            title={`${inv.name}${inv.machineKind && inv.machineKind !== 'none' ? ` [${inv.machineKind}]` : ''} (${inv.x}, ${inv.z})`}
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-sky-200/80 bg-sky-400"
          />
        ))}

        {/* Moving Contraptions (Ships, Trains, Bridges, Elevators) */}
        {snapshot?.contraptions?.map((ctr, i) => (
          <div
            key={`${ctr.name}-${i}`}
            style={{ left: `${toPercent(ctr.x)}%`, top: `${toPercent(ctr.z)}%` }}
            title={`${ctr.name} [${ctr.kind}] (${ctr.x}, ${ctr.z})`}
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-teal-100/90 bg-teal-400 shadow"
          />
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
            className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-emerald-400 shadow ${
              snapshot.companion.busy ? 'animate-pulse' : ''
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
            title={`You (${snapshot.player.x}, ${snapshot.player.z})`}
            className="pointer-events-none absolute flex items-center justify-center text-white drop-shadow"
          >
            <Navigation className="h-3.5 w-3.5 fill-white stroke-slate-950 stroke-[1.5]" />
          </div>
        )}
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
          <span className="inline-block h-2 w-2 rounded-[2px] bg-teal-400" />
          Hull
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
          Bots
        </span>
        <span className="text-slate-500">Click TP</span>
      </div>

      {/* Quick Teleport Destinations */}
      <div className="mt-2 max-h-28 space-y-1 overflow-y-auto pr-0.5 text-[11px]">
        <div className="flex flex-wrap gap-1">
          {KNOWN_SECTORS.map((sec) => (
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

        {snapshot && snapshot.structures.length > 0 && (
          <div className="pt-1 space-y-1">
            {snapshot.structures.slice(-6).reverse().map((s) => {
              const cx = Math.round((s.x1 + s.x2) * 0.5);
              const cz = Math.round((s.z1 + s.z2) * 0.5);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onTeleport(cx, cz + 4, s.name)}
                  className="flex w-full items-center justify-between gap-2 rounded border border-slate-800/90 bg-slate-900/70 px-2 py-1 text-left text-[10px] text-slate-200 hover:border-emerald-500/60 cursor-pointer"
                >
                  <span className="flex items-center gap-1 min-w-0 truncate">
                    <Sparkles className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{s.name}</span>
                  </span>
                  <span className="font-mono-tabular text-slate-400 shrink-0">
                    {cx},{cz}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
