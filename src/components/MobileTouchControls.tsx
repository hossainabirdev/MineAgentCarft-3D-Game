import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Hammer,
  Hand,
  PackageOpen,
  Pickaxe,
} from 'lucide-react';

interface MobileTouchControlsProps {
  visible: boolean;
  flyMode: boolean;
  hasVehicle: boolean;
  hasUseTarget: boolean;
  carryingItem: boolean;
  onMove: (forward: number, right: number) => void;
  onVirtualKey: (code: string, pressed: boolean) => void;
  onMine: () => void;
  onPlace: () => void;
  onUse: () => void;
  onPickDrop: () => void;
}

export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({
  visible,
  flyMode,
  hasVehicle,
  hasUseTarget,
  carryingItem,
  onMove,
  onVirtualKey,
  onMine,
  onPlace,
  onUse,
  onPickDrop,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });

  if (!visible) return null;

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy, active: true });
    onMove(-dy / maxR, dx / maxR);
  };

  const releaseStick = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onMove(0, 0);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[76px] sm:bottom-[86px] z-20 flex items-end justify-between px-3 sm:px-5 select-none">
      {/* Left Thumb Virtual Joystick */}
      <div
        ref={padRef}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          pointerIdRef.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.preventDefault();
          updateStick(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          releaseStick();
        }}
        onPointerCancel={releaseStick}
        className="pointer-events-auto relative flex h-28 w-28 items-center justify-center rounded-full border border-white/15 bg-slate-950/65 backdrop-blur-md shadow-xl touch-none"
        aria-label="Touch movement pad"
      >
        <div className="pointer-events-none absolute inset-3 rounded-full border border-white/10" />
        <div
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
          className={`pointer-events-none h-11 w-11 rounded-full border transition-colors ${
            knob.active
              ? 'border-emerald-300 bg-emerald-500/75'
              : 'border-white/25 bg-slate-800/85'
          }`}
        />
      </div>

      {/* Right Thumb Touch Actions */}
      <div className="pointer-events-auto grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-slate-950/75 p-1.5 backdrop-blur-md shadow-xl touch-none">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onMine();
          }}
          className="flex h-11 w-12 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-700 bg-slate-900/90 text-[10px] font-medium text-rose-200 active:bg-rose-600 active:text-white cursor-pointer"
          aria-label="Mine block"
        >
          <Pickaxe className="h-4 w-4" />
          <span>Mine</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onPlace();
          }}
          className="flex h-11 w-12 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-700 bg-slate-900/90 text-[10px] font-medium text-emerald-200 active:bg-emerald-600 active:text-white cursor-pointer"
          aria-label="Place block"
        >
          <Hammer className="h-4 w-4" />
          <span>Place</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onUse();
          }}
          className={`flex h-11 w-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[10px] font-medium cursor-pointer ${
            hasUseTarget
              ? 'border-amber-400 bg-amber-600/85 text-white'
              : 'border-slate-700 bg-slate-900/90 text-amber-200 active:bg-amber-600 active:text-white'
          }`}
          aria-label="Use switch or vehicle"
        >
          <Hand className="h-4 w-4" />
          <span>Use</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onPickDrop();
          }}
          className={`flex h-11 w-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[10px] font-medium cursor-pointer ${
            carryingItem
              ? 'border-sky-400 bg-sky-600/85 text-white'
              : 'border-slate-700 bg-slate-900/90 text-sky-200 active:bg-sky-600 active:text-white'
          }`}
          aria-label="Pick or drop"
        >
          <PackageOpen className="h-4 w-4" />
          <span>{carryingItem ? 'Drop' : 'Pick'}</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onVirtualKey('Space', true);
          }}
          onPointerUp={() => onVirtualKey('Space', false)}
          onPointerLeave={() => onVirtualKey('Space', false)}
          onPointerCancel={() => onVirtualKey('Space', false)}
          className={`flex h-11 items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-900/90 text-[11px] font-semibold text-slate-100 active:bg-emerald-600 cursor-pointer ${
            flyMode || hasVehicle ? 'w-12' : 'col-span-2'
          }`}
          aria-label="Jump or fly up"
        >
          <ArrowUp className="h-4 w-4" />
          <span>{flyMode || hasVehicle ? 'Up' : 'Jump'}</span>
        </button>

        {(flyMode || hasVehicle) && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onVirtualKey('ShiftLeft', true);
            }}
            onPointerUp={() => onVirtualKey('ShiftLeft', false)}
            onPointerLeave={() => onVirtualKey('ShiftLeft', false)}
            onPointerCancel={() => onVirtualKey('ShiftLeft', false)}
            className="flex h-11 w-12 items-center justify-center gap-0.5 rounded-xl border border-slate-700 bg-slate-900/90 text-[11px] font-semibold text-slate-100 active:bg-sky-600 cursor-pointer"
            aria-label="Descend"
          >
            <ArrowDown className="h-4 w-4" />
            <span>Dn</span>
          </button>
        )}
      </div>
    </div>
  );
};
