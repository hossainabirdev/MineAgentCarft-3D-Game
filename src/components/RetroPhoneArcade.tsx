import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Gamepad2, RotateCcw } from 'lucide-react';

type PhoneGameId = 'snake' | 'space' | 'bricks' | 'dodge';

interface RetroPhoneArcadeProps {
  deviceName: string;
  onSyncScreen: (lines: string[], rawText?: string) => void;
}

const GRID_W = 20;
const GRID_H = 14;
const LCD_BG = '#9bbc0f';
const LCD_SUBTLE = '#8bac0f';
const LCD_MID = '#306230';
const LCD_DARK = '#0f380f';

function beepTone(freq: number, dur = 0.05) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
    setTimeout(() => {
      void ctx.close();
    }, dur * 1000 + 60);
  } catch {
    // ignore audio block
  }
}

export const RetroPhoneArcade: React.FC<RetroPhoneArcadeProps> = ({
  deviceName,
  onSyncScreen,
}) => {
  const [game, setGame] = useState<PhoneGameId>('snake');
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [paused, setPaused] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Mutable state ref for crisp 60/10fps tick without React re-render lag
  const stateRef = useRef({
    game: 'snake' as PhoneGameId,
    paused: false,
    over: false,
    score: 0,
    tick: 0,
    // Snake
    snake: [
      { x: 10, y: 7 },
      { x: 9, y: 7 },
      { x: 8, y: 7 },
    ],
    dir: { x: 1, y: 0 },
    nextDir: { x: 1, y: 0 },
    food: { x: 15, y: 7 },
    // Space Impact
    shipY: 7,
    bullets: [] as Array<{ x: number; y: number }>,
    enemies: [] as Array<{ x: number; y: number; hp: number }>,
    // Brick Breaker
    paddleX: 8,
    ball: { x: 10, y: 10, vx: 1, vy: -1 },
    bricks: [] as Array<{ x: number; y: number; alive: boolean }>,
    // Highway Dodge
    carLane: 1, // 0, 1, 2
    traffic: [] as Array<{ lane: number; y: number }>,
  });

  const initGame = useCallback(
    (which: PhoneGameId) => {
      const s = stateRef.current;
      s.game = which;
      s.over = false;
      s.paused = false;
      s.score = 0;
      s.tick = 0;

      // Reset Snake
      s.snake = [
        { x: 10, y: 7 },
        { x: 9, y: 7 },
        { x: 8, y: 7 },
      ];
      s.dir = { x: 1, y: 0 };
      s.nextDir = { x: 1, y: 0 };
      s.food = { x: 15, y: 7 };

      // Reset Space
      s.shipY = 7;
      s.bullets = [];
      s.enemies = [
        { x: 17, y: 4, hp: 1 },
        { x: 19, y: 9, hp: 1 },
      ];

      // Reset Bricks
      s.paddleX = 8;
      s.ball = { x: 10, y: 10, vx: 1, vy: -1 };
      s.bricks = [];
      for (let row = 1; row <= 4; row++) {
        for (let col = 2; col <= 17; col += 2) {
          s.bricks.push({ x: col, y: row, alive: true });
        }
      }

      // Reset Dodge
      s.carLane = 1;
      s.traffic = [{ lane: 0, y: 1 }, { lane: 2, y: -5 }];

      setGame(which);
      setScore(0);
      setGameOver(false);
      setPaused(false);
      onSyncScreen(
        [
          `ARCADE: ${which.toUpperCase()}`,
          `SCORE: 0  |  BEST: ${bestScore}`,
          `STATUS: PLAYING`,
          `${deviceName} · Keypad Active`,
        ],
        `${which.toUpperCase()} SCORE: 0`
      );
    },
    [bestScore, deviceName, onSyncScreen]
  );

  useEffect(() => {
    initGame('snake');
  }, [initGame]);

  const handleInput = useCallback(
    (action: 'up' | 'down' | 'left' | 'right' | 'action') => {
      const s = stateRef.current;
      if (s.over) {
        if (action === 'action') {
          initGame(s.game);
        }
        return;
      }
      if (s.paused) {
        if (action === 'action') {
          s.paused = false;
          setPaused(false);
        }
        return;
      }

      if (s.game === 'snake') {
        if (action === 'up' && s.dir.y !== 1) s.nextDir = { x: 0, y: -1 };
        else if (action === 'down' && s.dir.y !== -1) s.nextDir = { x: 0, y: 1 };
        else if (action === 'left' && s.dir.x !== 1) s.nextDir = { x: -1, y: 0 };
        else if (action === 'right' && s.dir.x !== -1) s.nextDir = { x: 1, y: 0 };
        else if (action === 'action') {
          s.paused = !s.paused;
          setPaused(s.paused);
        }
      } else if (s.game === 'space') {
        if (action === 'up') s.shipY = Math.max(1, s.shipY - 1);
        else if (action === 'down') s.shipY = Math.min(GRID_H - 2, s.shipY + 1);
        else if (action === 'action' || action === 'right') {
          s.bullets.push({ x: 3, y: s.shipY });
          beepTone(880, 0.03);
        }
      } else if (s.game === 'bricks') {
        if (action === 'left') s.paddleX = Math.max(0, s.paddleX - 2);
        else if (action === 'right') s.paddleX = Math.min(GRID_W - 4, s.paddleX + 2);
      } else if (s.game === 'dodge') {
        if (action === 'left') s.carLane = Math.max(0, s.carLane - 1);
        else if (action === 'right') s.carLane = Math.min(2, s.carLane + 1);
      }
    },
    [initGame]
  );

  // Keyboard bindings while Phone Games tab is active
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === '2') {
        e.preventDefault();
        handleInput('up');
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S' || e.key === '8') {
        e.preventDefault();
        handleInput('down');
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A' || e.key === '4') {
        e.preventDefault();
        handleInput('left');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D' || e.key === '6') {
        e.preventDefault();
        handleInput('right');
      } else if (e.key === ' ' || e.key === 'Enter' || e.key === '5') {
        e.preventDefault();
        handleInput('action');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleInput]);

  // Game tick & dot-matrix LCD renderer
  useEffect(() => {
    const interval = window.setInterval(() => {
      const s = stateRef.current;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cellW = canvas.width / GRID_W;
      const cellH = canvas.height / GRID_H;

      const finishGame = () => {
        s.over = true;
        setGameOver(true);
        beepTone(180, 0.18);
        setBestScore((prev) => {
          const nextBest = Math.max(prev, s.score);
          onSyncScreen(
            [
              `GAME OVER · ${s.game.toUpperCase()}`,
              `FINAL SCORE: ${s.score}`,
              `HIGH SCORE: ${nextBest}`,
              `Press [5] or Reset`,
            ],
            `GAME OVER SCORE: ${s.score}`
          );
          return nextBest;
        });
      };

      const addScore = (pts: number) => {
        s.score += pts;
        setScore(s.score);
        beepTone(660, 0.04);
        if (s.score % 30 === 0 || s.score === 10) {
          onSyncScreen(
            [
              `ARCADE: ${s.game.toUpperCase()}`,
              `SCORE: ${s.score}`,
              `STATUS: PLAYING`,
              `Button-Phone Live Sync`,
            ],
            `${s.game.toUpperCase()} SCORE: ${s.score}`
          );
        }
      };

      if (!s.over && !s.paused) {
        s.tick++;
        if (s.game === 'snake') {
          s.dir = s.nextDir;
          const head = {
            x: (s.snake[0].x + s.dir.x + GRID_W) % GRID_W,
            y: (s.snake[0].y + s.dir.y + GRID_H) % GRID_H,
          };
          if (s.snake.some((seg) => seg.x === head.x && seg.y === head.y)) {
            finishGame();
          } else {
            s.snake.unshift(head);
            if (head.x === s.food.x && head.y === s.food.y) {
              addScore(10);
              let fx = Math.floor(Math.random() * GRID_W);
              let fy = Math.floor(Math.random() * GRID_H);
              while (s.snake.some((seg) => seg.x === fx && seg.y === fy)) {
                fx = Math.floor(Math.random() * GRID_W);
                fy = Math.floor(Math.random() * GRID_H);
              }
              s.food = { x: fx, y: fy };
            } else {
              s.snake.pop();
            }
          }
        } else if (s.game === 'space') {
          // Move bullets
          for (let i = s.bullets.length - 1; i >= 0; i--) {
            s.bullets[i].x += 1.4;
            if (s.bullets[i].x >= GRID_W) s.bullets.splice(i, 1);
          }
          // Spawn wave enemies
          if (s.tick % 9 === 0) {
            s.enemies.push({
              x: GRID_W - 1,
              y: 1 + Math.floor(Math.random() * (GRID_H - 2)),
              hp: 1,
            });
          }
          // Move enemies & collide
          for (let i = s.enemies.length - 1; i >= 0; i--) {
            const en = s.enemies[i];
            if (s.tick % 2 === 0) en.x -= 1;
            const hitBulletIdx = s.bullets.findIndex(
              (b) => Math.abs(b.x - en.x) < 1.1 && Math.abs(b.y - en.y) < 1.0
            );
            if (hitBulletIdx >= 0) {
              s.bullets.splice(hitBulletIdx, 1);
              s.enemies.splice(i, 1);
              addScore(15);
              continue;
            }
            if (Math.round(en.x) <= 2 && Math.abs(en.y - s.shipY) <= 1) {
              finishGame();
              break;
            }
            if (en.x < 0) s.enemies.splice(i, 1);
          }
        } else if (s.game === 'bricks') {
          s.ball.x += s.ball.vx;
          s.ball.y += s.ball.vy;
          if (s.ball.x <= 0 || s.ball.x >= GRID_W - 1) {
            s.ball.vx *= -1;
            s.ball.x = Math.max(0, Math.min(GRID_W - 1, s.ball.x));
          }
          if (s.ball.y <= 0) {
            s.ball.vy *= -1;
            s.ball.y = 0;
          }
          // Paddle bounce
          if (
            s.ball.y >= GRID_H - 2 &&
            s.ball.vy > 0 &&
            s.ball.x >= s.paddleX - 0.5 &&
            s.ball.x <= s.paddleX + 3.5
          ) {
            s.ball.vy = -1;
            beepTone(520, 0.03);
          }
          // Bricks collision
          for (const br of s.bricks) {
            if (br.alive && Math.abs(s.ball.x - br.x) <= 1 && s.ball.y === br.y) {
              br.alive = false;
              s.ball.vy *= -1;
              addScore(10);
              break;
            }
          }
          if (s.bricks.every((b) => !b.alive)) {
            for (const b of s.bricks) b.alive = true;
            addScore(50);
          }
          if (s.ball.y >= GRID_H) {
            finishGame();
          }
        } else if (s.game === 'dodge') {
          for (const tr of s.traffic) {
            tr.y += 1;
            if (tr.y >= GRID_H) {
              tr.y = -1;
              tr.lane = Math.floor(Math.random() * 3);
              addScore(5);
            }
            if (tr.lane === s.carLane && tr.y >= GRID_H - 3 && tr.y <= GRID_H - 1) {
              finishGame();
              break;
            }
          }
        }
      }

      // Draw retro green dot-matrix LCD
      ctx.fillStyle = LCD_BG;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Faint LCD pixel grid
      ctx.strokeStyle = LCD_SUBTLE;
      ctx.lineWidth = 0.6;
      for (let gx = 0; gx <= GRID_W; gx++) {
        ctx.beginPath();
        ctx.moveTo(gx * cellW, 0);
        ctx.lineTo(gx * cellW, canvas.height);
        ctx.stroke();
      }
      for (let gy = 0; gy <= GRID_H; gy++) {
        ctx.beginPath();
        ctx.moveTo(0, gy * cellH);
        ctx.lineTo(canvas.width, gy * cellH);
        ctx.stroke();
      }

      const drawCell = (gx: number, gy: number, color = LCD_DARK, pad = 1.5) => {
        ctx.fillStyle = color;
        ctx.fillRect(gx * cellW + pad, gy * cellH + pad, cellW - pad * 2, cellH - pad * 2);
      };

      if (s.game === 'snake') {
        drawCell(s.food.x, s.food.y, LCD_MID, 3);
        s.snake.forEach((seg, idx) => drawCell(seg.x, seg.y, idx === 0 ? LCD_DARK : LCD_MID, 1.5));
      } else if (s.game === 'space') {
        // Player ship sprite
        drawCell(1, s.shipY - 1, LCD_MID, 2);
        drawCell(1, s.shipY, LCD_DARK, 1);
        drawCell(2, s.shipY, LCD_DARK, 1);
        drawCell(1, s.shipY + 1, LCD_MID, 2);
        s.bullets.forEach((b) => drawCell(Math.round(b.x), b.y, LCD_DARK, 4));
        s.enemies.forEach((en) => {
          drawCell(Math.round(en.x), en.y, LCD_DARK, 1.5);
          drawCell(Math.round(en.x) + 1, en.y, LCD_MID, 2);
        });
      } else if (s.game === 'bricks') {
        for (const br of s.bricks) {
          if (br.alive) {
            ctx.fillStyle = LCD_MID;
            ctx.fillRect(br.x * cellW + 1, br.y * cellH + 2, cellW * 1.85, cellH - 4);
          }
        }
        // Paddle
        ctx.fillStyle = LCD_DARK;
        ctx.fillRect(s.paddleX * cellW, (GRID_H - 1) * cellH + 2, cellW * 4, cellH - 4);
        drawCell(Math.round(s.ball.x), Math.round(s.ball.y), LCD_DARK, 3);
      } else if (s.game === 'dodge') {
        const laneX = [4, 9, 14];
        // Lane dividers
        ctx.fillStyle = LCD_MID;
        for (let ry = 0; ry < GRID_H; ry += 2) {
          ctx.fillRect(7 * cellW, ry * cellH + 2, 2, cellH);
          ctx.fillRect(12 * cellW, ry * cellH + 2, 2, cellH);
        }
        // Player car (2x2)
        const px = laneX[s.carLane];
        drawCell(px, GRID_H - 3, LCD_DARK, 1);
        drawCell(px + 1, GRID_H - 3, LCD_DARK, 1);
        drawCell(px, GRID_H - 2, LCD_DARK, 1);
        drawCell(px + 1, GRID_H - 2, LCD_DARK, 1);
        // Traffic
        for (const tr of s.traffic) {
          if (tr.y >= 0 && tr.y < GRID_H) {
            const tx = laneX[tr.lane];
            drawCell(tx, tr.y, LCD_MID, 1);
            drawCell(tx + 1, tr.y, LCD_MID, 1);
          }
        }
      }

      if (s.over || s.paused) {
        ctx.fillStyle = 'rgba(15, 56, 15, 0.72)';
        ctx.fillRect(0, canvas.height * 0.34, canvas.width, canvas.height * 0.32);
        ctx.fillStyle = LCD_BG;
        ctx.font = 'bold 16px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(s.over ? `GAME OVER · ${s.score}` : 'PAUSED', canvas.width / 2, canvas.height * 0.52);
        ctx.textAlign = 'left';
      }
    }, 135);
    return () => window.clearInterval(interval);
  }, [onSyncScreen]);

  const games: Array<{ id: PhoneGameId; label: string }> = [
    { id: 'snake', label: 'Snake' },
    { id: 'space', label: 'Space Impact' },
    { id: 'bricks', label: 'Brick Break' },
    { id: 'dodge', label: 'Car Dodge' },
  ];

  return (
    <div className="mt-3 space-y-3">
      {/* Game selector strip */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {games.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => initGame(g.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                game === g.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-emerald-500/60'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => initGame(game)}
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
          title="Restart Game"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Classic Button-Phone Shell */}
      <div className="mx-auto w-[300px] rounded-2xl border-2 border-slate-700 bg-slate-900 p-3 shadow-inner">
        {/* Earpiece & Nokia badge */}
        <div className="mb-2 flex items-center justify-between px-1 text-[10px] font-bold tracking-widest text-slate-400">
          <span className="flex items-center gap-1 text-emerald-400">
            <Gamepad2 className="h-3 w-3" /> PHONE-OS
          </span>
          <span className="font-mono-tabular text-amber-300">
            SCORE {score} · HI {Math.max(bestScore, score)}
          </span>
        </div>

        {/* Dot-Matrix LCD */}
        <div className="overflow-hidden rounded-lg border-4 border-slate-800 bg-[#9bbc0f] shadow-inner">
          <canvas
            ref={canvasRef}
            width={280}
            height={176}
            className="block h-[176px] w-full"
          />
        </div>

        {/* Physical Tactile Button Keypad */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 font-mono-tabular text-xs font-bold">
          <button
            type="button"
            onClick={() => handleInput('left')}
            className="rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-slate-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            1 · ◀
          </button>
          <button
            type="button"
            onClick={() => handleInput('up')}
            className="rounded-lg border border-emerald-600/50 bg-slate-800 py-1.5 text-emerald-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            2 · ▲
          </button>
          <button
            type="button"
            onClick={() => handleInput('right')}
            className="rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-slate-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            3 · ▶
          </button>

          <button
            type="button"
            onClick={() => handleInput('left')}
            className="rounded-lg border border-emerald-600/50 bg-slate-800 py-1.5 text-emerald-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            4 · ◀
          </button>
          <button
            type="button"
            onClick={() => handleInput('action')}
            className="rounded-lg border border-sky-500/60 bg-sky-900/70 py-1.5 text-sky-200 hover:bg-sky-800 active:scale-95 cursor-pointer"
          >
            {gameOver ? '5 · NEW' : paused ? '5 · GO' : '5 · ●'}
          </button>
          <button
            type="button"
            onClick={() => handleInput('right')}
            className="rounded-lg border border-emerald-600/50 bg-slate-800 py-1.5 text-emerald-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            6 · ▶
          </button>

          <button
            type="button"
            onClick={() => initGame(game)}
            className="rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-slate-400 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            * · RST
          </button>
          <button
            type="button"
            onClick={() => handleInput('down')}
            className="rounded-lg border border-emerald-600/50 bg-slate-800 py-1.5 text-emerald-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            8 · ▼
          </button>
          <button
            type="button"
            onClick={() => {
              const order: PhoneGameId[] = ['snake', 'space', 'bricks', 'dodge'];
              const next = order[(order.indexOf(game) + 1) % order.length];
              initGame(next);
            }}
            className="rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-slate-300 hover:bg-slate-700 active:scale-95 cursor-pointer"
          >
            # · NEXT
          </button>
        </div>
      </div>

      <p className="text-center text-[11px] text-slate-400">
        Play with Arrow Keys / WASD / Space or click keypad buttons. Live synced to 3D monitor!
      </p>
    </div>
  );
};
