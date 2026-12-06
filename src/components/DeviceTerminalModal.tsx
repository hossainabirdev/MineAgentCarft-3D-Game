import React, { useCallback, useEffect, useState } from 'react';
import {
  Calculator,
  Delete,
  Gamepad2,
  Monitor,
  Play,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { InventionDeviceKind } from '../types/game';
import { RetroPhoneArcade } from './RetroPhoneArcade';

export interface ActiveDeviceInfo {
  id: string;
  name: string;
  kind: Exclude<InventionDeviceKind, 'none'>;
  screenText?: string;
}

interface DeviceTerminalModalProps {
  device: ActiveDeviceInfo;
  onUpdateScreen: (id: string, title: string, lines: string[], rawText?: string) => void;
  onExecuteCommand: (cmd: string) => string[];
  onSendAiPrompt: (prompt: string) => void;
  onClose: () => void;
}

function safeEvalMath(rawExpr: string): string {
  const cleaned = rawExpr
    .trim()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\^/g, '**');
  if (!cleaned) return '0';

  const stripped = cleaned
    .replace(/\b(sin|cos|tan|sqrt|abs|round|floor|ceil|log|min|max|pi|e)\b/gi, '')
    .replace(/[0-9+\-*/().,%\s*]/g, '');
  if (stripped.length > 0) {
    return 'ERR: Syntax';
  }

  try {
    const fn = new Function(
      'sin',
      'cos',
      'tan',
      'sqrt',
      'abs',
      'round',
      'floor',
      'ceil',
      'log',
      'min',
      'max',
      'pi',
      'e',
      `"use strict"; return (${cleaned});`
    );
    const val = fn(
      Math.sin,
      Math.cos,
      Math.tan,
      Math.sqrt,
      Math.abs,
      Math.round,
      Math.floor,
      Math.ceil,
      Math.log10,
      Math.min,
      Math.max,
      Math.PI,
      Math.E
    );
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return 'ERR: Undefined';
    }
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(6)));
  } catch {
    return 'ERR: Syntax';
  }
}

export const DeviceTerminalModal: React.FC<DeviceTerminalModalProps> = ({
  device,
  onUpdateScreen,
  onExecuteCommand,
  onSendAiPrompt,
  onClose,
}) => {
  const initialLines = (device.screenText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Calculator state
  const [calcExpr, setCalcExpr] = useState(() => initialLines[0] || '0');
  const [calcResult, setCalcResult] = useState(() => initialLines[1] || '0');
  const [calcHistory, setCalcHistory] = useState<string[]>(() => initialLines.slice(2, 4));

  // Computer terminal & phone-games tab state
  const [pcTab, setPcTab] = useState<'terminal' | 'games'>(() =>
    /arcade|game|phone/i.test(device.name) ? 'games' : 'terminal'
  );
  const [terminalLines, setTerminalLines] = useState<string[]>(() =>
    initialLines.length > 0
      ? initialLines
      : ['MINEOS v3.0 READY', 'Type "help" or switch to Phone Games']
  );
  const [cmdInput, setCmdInput] = useState('');

  // Display editor state
  const [displayTitle, setDisplayTitle] = useState(device.name);
  const [displayLines, setDisplayLines] = useState<string[]>(() => [
    initialLines[0] ?? 'SYSTEM ACTIVE',
    initialLines[1] ?? 'POWER: 100%',
    initialLines[2] ?? 'STATUS: ONLINE',
    initialLines[3] ?? '',
  ]);

  const syncCalcScreen = useCallback(
    (expr: string, res: string, hist: string[]) => {
      const lines = [expr || '0', `= ${res}`, ...hist.slice(-2)];
      onUpdateScreen(device.id, device.name, lines, `${expr}\n= ${res}`);
    },
    [device.id, device.name, onUpdateScreen]
  );

  const handleCalcPress = useCallback(
    (token: string) => {
      if (token === 'C') {
        setCalcExpr('0');
        setCalcResult('0');
        syncCalcScreen('0', '0', calcHistory);
        return;
      }
      if (token === 'DEL') {
        const next = calcExpr.length > 1 ? calcExpr.slice(0, -1) : '0';
        setCalcExpr(next);
        syncCalcScreen(next, calcResult, calcHistory);
        return;
      }
      if (token === '=') {
        const res = safeEvalMath(calcExpr);
        const entry = `${calcExpr} = ${res}`;
        const nextHist = [...calcHistory.slice(-3), entry];
        setCalcResult(res);
        setCalcHistory(nextHist);
        syncCalcScreen(calcExpr, res, nextHist);
        return;
      }
      const nextExpr = calcExpr === '0' && !/^[.+\-*/^)]$/.test(token) ? token : `${calcExpr}${token}`;
      setCalcExpr(nextExpr);
      syncCalcScreen(nextExpr, calcResult, calcHistory);
    },
    [calcExpr, calcHistory, calcResult, syncCalcScreen]
  );

  useEffect(() => {
    if (device.kind !== 'calculator') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (/^[0-9+\-*/().%]$/.test(e.key)) {
        e.preventDefault();
        handleCalcPress(e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleCalcPress('=');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleCalcPress('DEL');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [device.kind, handleCalcPress, onClose]);

  const runComputerCommand = (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;
    setCmdInput('');

    if (trimmed.toLowerCase() === 'clear') {
      const reset = ['MINEOS v2.4 CLEARED', 'Type "help" for commands'];
      setTerminalLines(reset);
      onUpdateScreen(device.id, device.name, reset, reset.join('\n'));
      return;
    }

    let outLines: string[] = [];
    if (/^calc\s+/i.test(trimmed)) {
      const expr = trimmed.replace(/^calc\s+/i, '');
      const val = safeEvalMath(expr);
      outLines = [`> ${trimmed}`, `= ${val}`];
    } else if (/^say\s+/i.test(trimmed)) {
      const prompt = trimmed.replace(/^say\s+/i, '').trim();
      outLines = [`> ${trimmed}`, `SENT TO COMPANION: "${prompt.slice(0, 26)}"`];
      if (prompt) onSendAiPrompt(prompt);
    } else {
      outLines = [`> ${trimmed}`, ...onExecuteCommand(trimmed)];
    }

    const nextLines = [...terminalLines, ...outLines].slice(-8);
    setTerminalLines(nextLines);
    onUpdateScreen(device.id, device.name, nextLines.slice(-4), nextLines.join('\n'));
  };

  const updateDisplayLine = (idx: number, value: string) => {
    const next = [...displayLines];
    next[idx] = value;
    setDisplayLines(next);
    onUpdateScreen(device.id, displayTitle, next, next.filter(Boolean).join('\n'));
  };

  const applyDisplayTitle = (title: string) => {
    setDisplayTitle(title);
    onUpdateScreen(device.id, title, displayLines, displayLines.filter(Boolean).join('\n'));
  };

  const calcButtons = [
    ['C', 'DEL', '(', ')'],
    ['sin(', 'cos(', 'sqrt(', '/'],
    ['7', '8', '9', '*'],
    ['4', '5', '6', '-'],
    ['1', '2', '3', '+'],
    ['0', '.', '^', '='],
  ];

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-label={device.name}
    >
      <div className="w-[460px] max-w-full rounded-xl border border-slate-700 bg-slate-950/95 p-4 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            {device.kind === 'calculator' ? (
              <Calculator className="h-4 w-4 text-sky-400 shrink-0" />
            ) : device.kind === 'computer' ? (
              <Terminal className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <Monitor className="h-4 w-4 text-amber-400 shrink-0" />
            )}
            <h3 className="font-display text-sm font-bold tracking-wide truncate">
              {device.name}
            </h3>
            <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-300 shrink-0">
              {device.kind}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            aria-label="Close device"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {device.kind === 'calculator' && (
          <div className="mt-3 space-y-3">
            <div className="rounded-lg border border-sky-500/40 bg-slate-900 px-3.5 py-3 text-right shadow-inner">
              {calcHistory.length > 0 && (
                <div className="font-mono-tabular text-[11px] text-slate-400 truncate">
                  {calcHistory[calcHistory.length - 1]}
                </div>
              )}
              <div className="font-mono-tabular mt-0.5 text-sm text-sky-200 truncate">
                {calcExpr}
              </div>
              <div className="font-mono-tabular mt-1 text-2xl font-bold text-emerald-300 truncate">
                {calcResult}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {calcButtons.flat().map((btn) => {
                const isEq = btn === '=';
                const isClear = btn === 'C' || btn === 'DEL';
                const isOp = ['/', '*', '-', '+', '^', '(', ')', 'sin(', 'cos(', 'sqrt('].includes(btn);
                return (
                  <button
                    key={btn}
                    type="button"
                    onClick={() => handleCalcPress(btn)}
                    className={`font-mono-tabular flex h-10 items-center justify-center rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      isEq
                        ? 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-500'
                        : isClear
                        ? 'border-rose-500/40 bg-rose-950/60 text-rose-200 hover:bg-rose-900/70'
                        : isOp
                        ? 'border-sky-500/30 bg-slate-800 text-sky-200 hover:bg-slate-700'
                        : 'border-slate-800 bg-slate-900 text-slate-100 hover:bg-slate-800'
                    }`}
                  >
                    {btn === 'DEL' ? <Delete className="h-3.5 w-3.5" /> : btn}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400">
              Live synced to the 3D calculator display in the world. Keyboard input supported.
            </p>
          </div>
        )}

        {device.kind === 'computer' && (
          <div className="mt-3">
            <div className="mb-2.5 flex gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-1">
              <button
                type="button"
                onClick={() => setPcTab('terminal')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  pcTab === 'terminal'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>Terminal OS</span>
              </button>
              <button
                type="button"
                onClick={() => setPcTab('games')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  pcTab === 'games'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                <span>Phone Games</span>
              </button>
            </div>

            {pcTab === 'games' ? (
              <RetroPhoneArcade
                deviceName={device.name}
                onSyncScreen={(lines, rawText) =>
                  onUpdateScreen(device.id, device.name, lines, rawText)
                }
              />
            ) : (
              <div className="space-y-2.5">
                <div className="h-48 overflow-y-auto rounded-lg border border-emerald-500/30 bg-slate-950 p-3 font-mono-tabular text-xs text-emerald-300 space-y-1">
                  {terminalLines.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-words">
                      {line}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {['status', 'switches on', 'switches off', 'weather', 'time night', 'time day', 'help'].map(
                    (presetCmd) => (
                      <button
                        key={presetCmd}
                        type="button"
                        onClick={() => runComputerCommand(presetCmd)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono-tabular text-[11px] text-slate-200 hover:border-emerald-500/60 whitespace-nowrap cursor-pointer"
                      >
                        {presetCmd}
                      </button>
                    )
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runComputerCommand(cmdInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={cmdInput}
                    onChange={(e) => setCmdInput(e.target.value)}
                    placeholder="status | calc 12*8 | switches on | time sunset | say build lamp..."
                    autoFocus
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono-tabular text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Run</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {device.kind === 'display' && (
          <div className="mt-3 space-y-2.5 text-xs">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Screen Header
              </label>
              <input
                type="text"
                value={displayTitle}
                onChange={(e) => applyDisplayTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Live Display Lines (synced to 3D mesh)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const empty = ['', '', '', ''];
                    setDisplayLines(empty);
                    onUpdateScreen(device.id, displayTitle, empty, '');
                  }}
                  className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              </div>
              {displayLines.map((line, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={line}
                  onChange={(e) => updateDisplayLine(idx, e.target.value)}
                  placeholder={`Line ${idx + 1}...`}
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono-tabular text-xs text-amber-200 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  const next = onExecuteCommand('status');
                  const padded = [next[0] ?? '', next[1] ?? '', next[2] ?? '', next[3] ?? ''];
                  setDisplayLines(padded);
                  onUpdateScreen(device.id, displayTitle, padded, padded.join('\n'));
                }}
                className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-amber-400 cursor-pointer"
              >
                Load World Telemetry
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
