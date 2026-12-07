import * as THREE from 'three';
import { BLOCK_TYPES, type BlockType } from '../types/game';

const TEX_SIZE = 64;

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function adjustHex(hex: string, delta: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const nr = clamp(r + delta);
  const ng = clamp(g + delta);
  const nb = clamp(b + delta);
  return alpha < 1 ? `rgba(${nr},${ng},${nb},${alpha})` : `rgb(${nr},${ng},${nb})`;
}

function makeHiResCanvas(
  draw: (ctx: CanvasRenderingContext2D, rng: () => number, size: number) => void,
  seed: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, seededRand(seed), TEX_SIZE);
  return canvas;
}

function fillGrain(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  palette: string[],
  yStart = 0,
  yEnd = TEX_SIZE,
  cell = 2
) {
  for (let y = yStart; y < yEnd; y += cell) {
    for (let x = 0; x < TEX_SIZE; x += cell) {
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.fillRect(x, y, cell, cell);
    }
  }
}

function addSubtleBevel(
  ctx: CanvasRenderingContext2D,
  light: string,
  dark: string,
  thickness = 2
) {
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, TEX_SIZE, thickness);
  ctx.fillRect(0, 0, thickness, TEX_SIZE);
  ctx.fillStyle = dark;
  ctx.fillRect(0, TEX_SIZE - thickness, TEX_SIZE, thickness);
  ctx.fillRect(TEX_SIZE - thickness, 0, thickness, TEX_SIZE);
}

function deriveBumpCanvas(albedo: HTMLCanvasElement, contrast = 1.55): HTMLCanvasElement {
  const bump = document.createElement('canvas');
  bump.width = TEX_SIZE;
  bump.height = TEX_SIZE;
  const sCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const img = sCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const out = bCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let i = 0; i < img.data.length; i += 4) {
    const lum = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    const v = Math.max(0, Math.min(255, Math.round((lum - 128) * contrast + 128)));
    out.data[i] = v;
    out.data[i + 1] = v;
    out.data[i + 2] = v;
    out.data[i + 3] = 255;
  }
  bCtx.putImageData(out, 0, 0);
  return bump;
}

function toTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  isColor = true,
  crispPixelCutout = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (crispPixelCutout) {
    tex.generateMipmaps = false;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
  } else {
    tex.generateMipmaps = true;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy || 4));
  }
  tex.needsUpdate = true;
  return tex;
}

export interface BlockMaterialSet {
  materials: Record<BlockType, THREE.Material | THREE.Material[]>;
  poweredMaterials: Partial<Record<BlockType, THREE.Material | THREE.Material[]>>;
  previews: Record<BlockType, string>;
  waterTimeUniform: { value: number };
  dispose: () => void;
}

export function createBlockMaterials(maxAnisotropy: number): BlockMaterialSet {
  const textures: THREE.Texture[] = [];
  const matList: THREE.Material[] = [];
  const previews = {} as Record<BlockType, string>;

  const registerTex = (
    canvas: HTMLCanvasElement,
    isColor = true,
    crispPixelCutout = false
  ) => {
    const t = toTexture(canvas, maxAnisotropy, isColor, crispPixelCutout);
    textures.push(t);
    return t;
  };

  const makeMat = (
    canvas: HTMLCanvasElement,
    opts: Partial<THREE.MeshStandardMaterialParameters> = {},
    bumpScale = 0.06,
    crispPixelCutout = false
  ) => {
    const map = registerTex(canvas, true, crispPixelCutout);
    const bumpMap =
      bumpScale > 0 ? registerTex(deriveBumpCanvas(canvas), false, crispPixelCutout) : undefined;
    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale,
      roughness: 0.82,
      metalness: 0.03,
      ...opts,
    });
    matList.push(mat);
    return mat;
  };

  // Helper generators for high-res 64x64 architectural color finishes
  const makeConcreteCanvas = (baseHex: string, seed: number) =>
    makeHiResCanvas((ctx, rng) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      for (let i = 0; i < 420; i++) {
        const x = Math.floor(rng() * (TEX_SIZE - 2));
        const y = Math.floor(rng() * (TEX_SIZE - 2));
        const w = rng() > 0.65 ? 3 : 2;
        const h = rng() > 0.65 ? 2 : 1;
        ctx.fillStyle = adjustHex(baseHex, rng() > 0.5 ? 10 : -11, 0.45);
        ctx.fillRect(x, y, w, h);
      }
      // Subtle architectural concrete formwork seam + hairline bevel
      ctx.fillStyle = adjustHex(baseHex, -16, 0.35);
      ctx.fillRect(0, 31, TEX_SIZE, 1);
      addSubtleBevel(
        ctx,
        adjustHex(baseHex, 16, 0.42),
        adjustHex(baseHex, -20, 0.42),
        2
      );
    }, seed);

  const makeCeramicCanvas = (baseHex: string, seed: number) =>
    makeHiResCanvas((ctx, rng) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = adjustHex(baseHex, rng() > 0.5 ? 8 : -8, 0.25);
        ctx.fillRect(
          Math.floor(rng() * TEX_SIZE),
          Math.floor(rng() * TEX_SIZE),
          3,
          2
        );
      }
      // Subtle 2x2 glazed architectural tile seams
      ctx.fillStyle = adjustHex(baseHex, -26, 0.48);
      ctx.fillRect(0, 31, TEX_SIZE, 2);
      ctx.fillRect(31, 0, 2, TEX_SIZE);
      ctx.fillStyle = adjustHex(baseHex, 24, 0.38);
      ctx.fillRect(0, 33, TEX_SIZE, 1);
      ctx.fillRect(33, 0, 1, TEX_SIZE);
      addSubtleBevel(
        ctx,
        adjustHex(baseHex, 26, 0.55),
        adjustHex(baseHex, -28, 0.55),
        2
      );
    }, seed);

  const makeWovenWoolCanvas = (baseHex: string, seed: number) =>
    makeHiResCanvas((ctx, rng) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      for (let y = 0; y < TEX_SIZE; y += 2) {
        for (let x = 0; x < TEX_SIZE; x += 2) {
          const checker = ((x >> 1) + (y >> 1)) % 2 === 0;
          const jitter = Math.round((rng() - 0.5) * 14);
          ctx.fillStyle = adjustHex(baseHex, (checker ? 8 : -9) + jitter, 0.65);
          ctx.fillRect(x, y, 2, 2);
        }
      }
      addSubtleBevel(
        ctx,
        adjustHex(baseHex, 14, 0.28),
        adjustHex(baseHex, -18, 0.35),
        2
      );
    }, seed);

  const makePlankCanvas = (baseHex: string, seed: number) =>
    makeHiResCanvas((ctx, rng) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      for (let i = 0; i < 320; i++) {
        ctx.fillStyle = adjustHex(baseHex, rng() > 0.5 ? 11 : -12, 0.45);
        ctx.fillRect(
          Math.floor(rng() * (TEX_SIZE - 8)),
          Math.floor(rng() * TEX_SIZE),
          Math.floor(4 + rng() * 10),
          1
        );
      }
      for (let y = 0; y < TEX_SIZE; y += 16) {
        ctx.fillStyle = adjustHex(baseHex, -42);
        ctx.fillRect(0, y, TEX_SIZE, 2);
        ctx.fillStyle = adjustHex(baseHex, 20, 0.65);
        ctx.fillRect(0, y + 2, TEX_SIZE, 1);
      }
      const joints = [24, 50, 14, 42];
      joints.forEach((jx, idx) => {
        ctx.fillStyle = adjustHex(baseHex, -42);
        ctx.fillRect(jx, idx * 16, 2, 16);
      });
    }, seed);

  const makeNeonCanvas = (baseHex: string, coreHex: string, seed: number) =>
    makeHiResCanvas((ctx, rng) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      ctx.fillStyle = adjustHex(baseHex, -30);
      ctx.fillRect(4, 4, TEX_SIZE - 8, TEX_SIZE - 8);
      ctx.fillStyle = baseHex;
      ctx.fillRect(8, 8, TEX_SIZE - 16, TEX_SIZE - 16);
      ctx.fillStyle = coreHex;
      ctx.fillRect(14, 14, TEX_SIZE - 28, TEX_SIZE - 28);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(
          16 + Math.floor(rng() * (TEX_SIZE - 34)),
          16 + Math.floor(rng() * (TEX_SIZE - 34)),
          3,
          1
        );
      }
      addSubtleBevel(ctx, coreHex, '#020617', 3);
    }, seed);

  // Terrain & Natural Textures (64x64)
  const grassTopCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#4d9436', '#5aa540', '#44842e', '#65b14a', '#70bc54'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = rng() > 0.5 ? '#3a7526' : '#80cc64';
      ctx.fillRect(Math.floor(rng() * 62), Math.floor(rng() * 60), 2, 4);
    }
  }, 101);

  const dirtCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#7b5231', '#885b37', '#6a4428', '#92643f'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = rng() > 0.5 ? '#54351c' : '#a87952';
      ctx.fillRect(Math.floor(rng() * 60), Math.floor(rng() * 60), 4, 2);
    }
  }, 102);

  const grassSideCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#7b5231', '#885b37', '#6a4428', '#92643f'], 12, TEX_SIZE, 2);
    fillGrain(ctx, rng, ['#529b3a', '#5da843', '#498b32', '#68b44d'], 0, 12, 2);
    for (let x = 0; x < TEX_SIZE; x += 2) {
      const drop = rng() > 0.4 ? (rng() > 0.65 ? 10 : 6) : 4;
      for (let dy = 0; dy < drop; dy += 2) {
        ctx.fillStyle = dy >= drop - 2 ? '#3c7328' : '#5da843';
        ctx.fillRect(x, 12 + dy, 2, 2);
      }
    }
  }, 103);

  const grassTopMat = makeMat(grassTopCanvas, { roughness: 0.9 }, 0.045);
  const grassSideMat = makeMat(grassSideCanvas, { roughness: 0.9 }, 0.05);
  const dirtMat = makeMat(dirtCanvas, { roughness: 0.95 }, 0.06);

  const stoneCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#787d84', '#848990', '#6b7077', '#8f949b'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = rng() > 0.5 ? '#595e64' : '#9ba0a8';
      ctx.fillRect(Math.floor(rng() * 54), Math.floor(rng() * 62), 10, 2);
    }
  }, 104);

  const cobbleCanvas = makeHiResCanvas((ctx, rng) => {
    ctx.fillStyle = '#3f434a';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    const stones = [
      [3, 3, 25, 16],
      [31, 3, 30, 20],
      [3, 22, 18, 17],
      [24, 26, 22, 16],
      [49, 26, 12, 17],
      [3, 42, 28, 19],
      [34, 45, 27, 16],
    ];
    const palette = ['#747980', '#838890', '#676c73', '#90959c'];
    for (const [sx, sy, sw, sh] of stones) {
      const col = palette[Math.floor(rng() * palette.length)];
      ctx.fillStyle = col;
      ctx.fillRect(sx, sy, sw, sh);
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = adjustHex(col, rng() > 0.5 ? 10 : -12, 0.5);
        ctx.fillRect(
          sx + Math.floor(rng() * Math.max(1, sw - 4)),
          sy + Math.floor(rng() * Math.max(1, sh - 3)),
          4,
          2
        );
      }
      ctx.fillStyle = adjustHex(col, 24);
      ctx.fillRect(sx, sy, sw, 2);
      ctx.fillStyle = adjustHex(col, -26);
      ctx.fillRect(sx, sy + sh - 2, sw, 2);
    }
  }, 105);

  const logSideCanvas = makeHiResCanvas((ctx, rng) => {
    for (let x = 0; x < TEX_SIZE; x += 2) {
      const ridge = x % 8 === 0;
      for (let y = 0; y < TEX_SIZE; y += 2) {
        ctx.fillStyle = ridge
          ? '#3e2715'
          : rng() > 0.5
          ? '#654527'
          : '#785431';
        ctx.fillRect(x, y, 2, 2);
      }
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = '#4e341c';
      ctx.fillRect(Math.floor(rng() * 62), Math.floor(rng() * 54), 2, 10);
    }
  }, 106);

  const logTopCanvas = makeHiResCanvas((ctx, rng) => {
    ctx.fillStyle = '#5c3d21';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    const rings = [
      [6, '#c69861'],
      [11, '#a97a45'],
      [16, '#cf9f68'],
      [21, '#946736'],
      [26, '#b88851'],
      [29, '#7a5229'],
    ] as const;
    for (const [inset, color] of rings) {
      ctx.fillStyle = color;
      ctx.fillRect(inset, inset, TEX_SIZE - inset * 2, TEX_SIZE - inset * 2);
    }
    for (let i = 0; i < 36; i++) {
      ctx.fillStyle = 'rgba(80,45,15,0.22)';
      ctx.fillRect(8 + Math.floor(rng() * 48), 8 + Math.floor(rng() * 48), 2, 2);
    }
  }, 107);
  const logSideMat = makeMat(logSideCanvas, { roughness: 0.88 }, 0.08);
  const logTopMat = makeMat(logTopCanvas, { roughness: 0.82 }, 0.045);

  const planksCanvas = makePlankCanvas('#b88b52', 108);

  const leavesCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#2d671e', '#3a7d28', '#489333', '#245218', '#529f3b'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = rng() > 0.4 ? '#61af49' : '#1b3f11';
      ctx.fillRect(Math.floor(rng() * 58), Math.floor(rng() * 58), 5, 4);
    }
  }, 109);

  const brickCanvas = makeHiResCanvas((ctx, rng) => {
    ctx.fillStyle = '#cfc8bd';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    const brickColors = ['#9c4334', '#a84c3c', '#8b382a', '#b35544'];
    for (let row = 0; row < 4; row++) {
      const y = row * 16;
      const offset = (row % 2) * 16;
      for (let col = -1; col < 3; col++) {
        const x = col * 32 + offset;
        const base = brickColors[Math.floor(rng() * brickColors.length)];
        ctx.fillStyle = base;
        ctx.fillRect(x, y, 29, 13);
        ctx.fillStyle = adjustHex(base, 26, 0.55);
        ctx.fillRect(x, y, 29, 2);
        ctx.fillStyle = adjustHex(base, -26, 0.55);
        ctx.fillRect(x, y + 11, 29, 2);
      }
    }
  }, 110);

  const glassCanvas = makeHiResCanvas((ctx) => {
    ctx.fillStyle = 'rgba(175, 228, 248, 0.30)';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    ctx.strokeStyle = '#dff6ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, TEX_SIZE - 3, TEX_SIZE - 3);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(8, 8, 14, 3);
    ctx.fillRect(8, 11, 3, 12);
    ctx.fillRect(42, 46, 12, 3);
    ctx.fillRect(51, 40, 3, 9);
  }, 111);

  const tintedGlassCanvas = makeHiResCanvas((ctx) => {
    ctx.fillStyle = 'rgba(30, 41, 59, 0.62)';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, TEX_SIZE - 3, TEX_SIZE - 3);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.fillRect(8, 8, 14, 2);
    ctx.fillRect(8, 10, 2, 12);
  }, 1110);

  const sandCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#dfd098', '#e7d8a2', '#d3c288', '#eee0b2'], 0, TEX_SIZE, 2);
    for (let y = 8; y < TEX_SIZE; y += 16) {
      ctx.fillStyle = 'rgba(180,158,96,0.45)';
      ctx.fillRect(0, y, TEX_SIZE, 3);
    }
  }, 112);

  const waterCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#2876cf', '#3286e3', '#2369ba', '#4498f2'], 0, TEX_SIZE, 2);
    ctx.fillStyle = 'rgba(148, 214, 255, 0.72)';
    ctx.fillRect(8, 16, 18, 3);
    ctx.fillRect(34, 42, 22, 3);
    ctx.fillRect(16, 52, 12, 2);
  }, 113);

  const goldCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#e8b92e', '#f7cf54', '#d6a11e', '#fae17d'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#fff6b8', '#996806', 4);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(10, 10, 14, 4);
    ctx.fillRect(10, 14, 4, 10);
  }, 114);

  const diamondCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#37c7c1', '#57e3de', '#29b3ae', '#84f3ef'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#ccffff', '#136e6b', 4);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(10, 10, 12, 4);
    ctx.fillRect(10, 14, 4, 10);
    ctx.fillRect(40, 42, 10, 4);
  }, 115);

  const glowCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#f7c654', '#ffe182', '#d99830', '#fff4c2'], 0, TEX_SIZE, 2);
    ctx.fillStyle = '#8f5816';
    ctx.fillRect(0, 30, TEX_SIZE, 4);
    ctx.fillRect(30, 0, 4, TEX_SIZE);
    addSubtleBevel(ctx, '#fff6cc', '#8f5816', 3);
  }, 116);

  const obsidianCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#1b1426', '#281d38', '#3c2b54', '#120d1a'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 36; i++) {
      ctx.fillStyle = '#5e4385';
      ctx.fillRect(Math.floor(rng() * 58), Math.floor(rng() * 58), 5, 2);
    }
    addSubtleBevel(ctx, '#4f3a6e', '#09060e', 3);
  }, 117);

  const woolRedCanvas = makeWovenWoolCanvas('#c43737', 118);
  const woolBlueCanvas = makeWovenWoolCanvas('#3461b8', 119);
  const woolWhiteCanvas = makeWovenWoolCanvas('#ebeef2', 120);

  const terracottaCanvas = makeCeramicCanvas('#b56343', 121);

  const marbleCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#f2efe9', '#eae5dd', '#f7f5f0', '#e3ddd4'], 0, TEX_SIZE, 2);
    ctx.fillStyle = 'rgba(176,168,156,0.65)';
    for (let i = 0; i < 16; i++) {
      let sx = Math.floor(rng() * 54);
      let sy = Math.floor(rng() * 54);
      for (let s = 0; s < 6; s++) {
        ctx.fillRect(sx, sy, 5, 2);
        sx = Math.max(0, Math.min(TEX_SIZE - 5, sx + 3));
        sy = Math.max(0, Math.min(TEX_SIZE - 2, sy + (rng() > 0.4 ? 2 : -1)));
      }
    }
    addSubtleBevel(ctx, '#ffffff', '#d4cdc2', 2);
  }, 122);

  const slateCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#323845', '#3c4352', '#282d38', '#444b5c'], 0, TEX_SIZE, 2);
    ctx.fillStyle = '#1a1f27';
    for (let y = 0; y < TEX_SIZE; y += 16) {
      ctx.fillRect(0, y, TEX_SIZE, 2);
    }
    ctx.fillRect(28, 0, 2, 16);
    ctx.fillRect(12, 16, 2, 16);
    ctx.fillRect(44, 32, 2, 16);
    ctx.fillRect(24, 48, 2, 16);
    addSubtleBevel(ctx, '#565f73', '#161a21', 2);
  }, 123);

  const birchCanvas = makePlankCanvas('#e3cd9f', 124);
  const darkOakCanvas = makePlankCanvas('#4d331e', 125);

  const copperCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#c97249', '#d67e54', '#b8633b', '#e08b63'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#f2a883', '#804124', 3);
    ctx.fillStyle = '#479c84';
    ctx.fillRect(44, 8, 8, 6);
    ctx.fillRect(12, 44, 7, 5);
  }, 126);

  const ironCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#a6aeb9', '#b5bdc7', '#949ca8', '#c3cbd6'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(0, Math.floor(rng() * TEX_SIZE), TEX_SIZE, 1);
    }
    addSubtleBevel(ctx, '#e2e8f0', '#5a6370', 3);
    ctx.fillStyle = '#525b66';
    for (const [rx, ry] of [
      [7, 7],
      [53, 7],
      [7, 53],
      [53, 53],
    ]) {
      ctx.fillRect(rx, ry, 4, 4);
    }
  }, 127);

  const quartzTileCanvas = makeCeramicCanvas('#e8e3da', 128);

  const carpetCrimsonCanvas = makeHiResCanvas((ctx, rng) => {
    const base = makeWovenWoolCanvas('#99202e', 129);
    ctx.drawImage(base, 0, 0);
    ctx.strokeStyle = '#d4a64a';
    ctx.lineWidth = 3;
    ctx.strokeRect(5.5, 5.5, TEX_SIZE - 11, TEX_SIZE - 11);
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = 'rgba(212,166,74,0.35)';
      ctx.fillRect(10 + Math.floor(rng() * 42), 10 + Math.floor(rng() * 42), 2, 2);
    }
  }, 129);

  const emeraldCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#28b865', '#34d477', '#1e9952', '#52e890'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#a6ffd0', '#126937', 4);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(11, 11, 10, 4);
    ctx.fillRect(11, 15, 4, 8);
  }, 130);

  const lanternCanvas = makeHiResCanvas((ctx) => {
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    ctx.fillStyle = '#ffcf6b';
    ctx.fillRect(10, 8, 44, 48);
    ctx.fillStyle = '#ffe99e';
    ctx.fillRect(16, 14, 32, 36);
    ctx.fillStyle = '#fff9d6';
    ctx.fillRect(22, 20, 20, 24);
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(29, 8, 6, 48);
    ctx.fillRect(10, 29, 44, 6);
  }, 131);

  const mossyStoneCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#6f757b', '#7b8187', '#5f656b', '#4d7a3c', '#5c8f48'], 0, TEX_SIZE, 2);
    for (let i = 0; i < 55; i++) {
      ctx.fillStyle = '#386329';
      ctx.fillRect(Math.floor(rng() * 54), Math.floor(rng() * 54), 8, 6);
    }
  }, 132);

  // Full-spectrum concrete, plaster, ceramic, wool & neon canvases (64x64)
  const whiteConcreteCanvas = makeConcreteCanvas('#f3f5f8', 301);
  const lightGrayConcreteCanvas = makeConcreteCanvas('#b8c0cc', 302);
  const grayConcreteCanvas = makeConcreteCanvas('#5c6470', 303);
  const blackConcreteCanvas = makeConcreteCanvas('#1b1f27', 304);
  const creamPlasterCanvas = makeConcreteCanvas('#f2e6cf', 305);
  const brownCeramicCanvas = makeCeramicCanvas('#6e472d', 306);
  const yellowConcreteCanvas = makeConcreteCanvas('#eab308', 307);
  const amberCeramicCanvas = makeCeramicCanvas('#d97706', 308);
  const orangeConcreteCanvas = makeConcreteCanvas('#ea580c', 309);
  const coralCeramicCanvas = makeCeramicCanvas('#f97362', 310);
  const pinkWoolCanvas = makeWovenWoolCanvas('#f472b6', 311);
  const roseCeramicCanvas = makeCeramicCanvas('#e11d48', 312);
  const magentaCeramicCanvas = makeCeramicCanvas('#c026d3', 313);
  const purpleCeramicCanvas = makeCeramicCanvas('#7e22ce', 314);
  const violetCeramicCanvas = makeCeramicCanvas('#8b5cf6', 315);
  const indigoCeramicCanvas = makeCeramicCanvas('#4338ca', 316);
  const navyConcreteCanvas = makeConcreteCanvas('#1e3a8a', 317);
  const skyCeramicCanvas = makeCeramicCanvas('#38bdf8', 318);
  const cyanCeramicCanvas = makeCeramicCanvas('#06b6d4', 319);
  const tealCeramicCanvas = makeCeramicCanvas('#0d9488', 320);
  const limeCeramicCanvas = makeCeramicCanvas('#84cc16', 321);
  const greenWoolCanvas = makeWovenWoolCanvas('#16a34a', 322);
  const forestGreenCanvas = makeConcreteCanvas('#166534', 323);
  const neonCyanCanvas = makeNeonCanvas('#06b6d4', '#cffafe', 324);
  const neonMagentaCanvas = makeNeonCanvas('#d946ef', '#fae8ff', 325);

  // Redstone & Electricity textures (64x64 crisp hardware & sprites)
  const makeWireCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
      ctx.fillStyle = powered ? '#ff2d2d' : '#6e1414';
      ctx.fillRect(24, 0, 16, TEX_SIZE);
      ctx.fillRect(0, 24, TEX_SIZE, 16);
      ctx.fillStyle = powered ? '#ff9e9e' : '#992222';
      ctx.fillRect(28, 6, 8, TEX_SIZE - 12);
      ctx.fillRect(6, 28, TEX_SIZE - 12, 8);
    }, powered ? 201 : 200);
  const wireOffCanvas = makeWireCanvas(false);
  const wireOnCanvas = makeWireCanvas(true);

  const torchCanvas = makeHiResCanvas((ctx) => {
    ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
    ctx.fillStyle = '#5c3c22';
    ctx.fillRect(24, 24, 16, 40);
    ctx.fillStyle = '#ff2929';
    ctx.fillRect(20, 8, 24, 20);
    ctx.fillStyle = '#ffd1a8';
    ctx.fillRect(28, 12, 8, 12);
  }, 202);

  const makeLeverCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx, rng) => {
      fillGrain(ctx, rng, ['#6d7279', '#797e85', '#5e636a'], 0, TEX_SIZE, 2);
      addSubtleBevel(ctx, '#949aa3', '#43474d', 3);
      ctx.fillStyle = '#47301b';
      ctx.fillRect(24, 16, 16, 32);
      ctx.fillStyle = powered ? '#22c55e' : '#ef4444';
      ctx.fillRect(20, powered ? 8 : 40, 24, 12);
      ctx.fillStyle = powered ? '#bbf7d0' : '#fca5a5';
      ctx.fillRect(28, powered ? 12 : 44, 8, 4);
    }, powered ? 204 : 203);
  const leverOffCanvas = makeLeverCanvas(false);
  const leverOnCanvas = makeLeverCanvas(true);

  const makeButtonCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx, rng) => {
      fillGrain(ctx, rng, ['#818790', '#8f959e', '#727880'], 0, TEX_SIZE, 2);
      addSubtleBevel(ctx, '#b1b7c2', '#4f545c', 3);
      ctx.fillStyle = powered ? '#ef4444' : '#cbd5e1';
      ctx.fillRect(16, 20, 32, 24);
      ctx.fillStyle = powered ? '#fecaca' : '#64748b';
      ctx.fillRect(20, 24, 24, 16);
    }, powered ? 206 : 205);
  const buttonOffCanvas = makeButtonCanvas(false);
  const buttonOnCanvas = makeButtonCanvas(true);

  const makePlateCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      ctx.fillStyle = powered ? '#ff3d3d' : '#94a3b8';
      ctx.fillRect(8, 8, TEX_SIZE - 16, TEX_SIZE - 16);
      ctx.fillStyle = powered ? '#ffe082' : '#cbd5e1';
      ctx.fillRect(16, 16, TEX_SIZE - 32, TEX_SIZE - 32);
    }, powered ? 208 : 207);
  const plateOffCanvas = makePlateCanvas(false);
  const plateOnCanvas = makePlateCanvas(true);

  const lampOffCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#593c23', '#66462a', '#4a301b'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#291a0d', '#1c1208', 3);
    ctx.fillStyle = '#2e1d0f';
    ctx.fillRect(0, 28, TEX_SIZE, 8);
    ctx.fillRect(28, 0, 8, TEX_SIZE);
    ctx.fillStyle = '#8c6138';
    ctx.fillRect(10, 10, 14, 14);
    ctx.fillRect(40, 10, 14, 14);
    ctx.fillRect(10, 40, 14, 14);
    ctx.fillRect(40, 40, 14, 14);
  }, 209);

  const lampOnCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#ffd45c', '#ffe48f', '#f7be3b', '#fff4ba'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#fff7cc', '#a8741c', 3);
    ctx.fillStyle = '#754c18';
    ctx.fillRect(0, 30, TEX_SIZE, 4);
    ctx.fillRect(30, 0, 4, TEX_SIZE);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(12, 12, 12, 12);
    ctx.fillRect(40, 12, 12, 12);
  }, 210);

  const makeRepeaterCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx, rng) => {
      fillGrain(ctx, rng, ['#8d949e', '#9ca3ad', '#7c828c'], 0, TEX_SIZE, 2);
      addSubtleBevel(ctx, '#c1c7d0', '#4f555e', 3);
      ctx.fillStyle = powered ? '#ff2a2a' : '#571515';
      ctx.fillRect(28, 8, 8, 44);
      ctx.fillRect(20, 16, 24, 8);
      ctx.fillRect(12, 24, 40, 8);
      ctx.fillStyle = powered ? '#ffc4c4' : '#8c2626';
      ctx.fillRect(28, 44, 8, 12);
    }, powered ? 212 : 211);
  const repeaterOffCanvas = makeRepeaterCanvas(false);
  const repeaterOnCanvas = makeRepeaterCanvas(true);

  const pistonFaceCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#b3854d', '#bf9158', '#a3753f'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#d9ad75', '#6b471e', 3);
    ctx.fillStyle = '#785023';
    ctx.fillRect(0, 16, TEX_SIZE, 3);
    ctx.fillRect(0, 44, TEX_SIZE, 3);
  }, 213);

  const pistonSideCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#6b7077', '#787e85', '#5d6269'], 0, TEX_SIZE, 2);
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(0, 0, TEX_SIZE, 16);
    ctx.fillStyle = '#b8864b';
    ctx.fillRect(0, 0, TEX_SIZE, 8);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(24, 32, 16, 16);
  }, 214);
  const pistonFaceMat = makeMat(pistonFaceCanvas, { roughness: 0.7 }, 0.06);
  const pistonSideMat = makeMat(pistonSideCanvas, { roughness: 0.78 }, 0.07);
  const pistonSideOnMat = makeMat(
    pistonSideCanvas,
    { roughness: 0.65, emissive: new THREE.Color('#ff3333'), emissiveIntensity: 0.45 },
    0.07
  );

  const ironDoorCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#9aa3b0', '#abb4c2', '#89929e'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#e2e8f0', '#475569', 3);
    ctx.clearRect(16, 12, 12, 16);
    ctx.clearRect(36, 12, 12, 16);
    ctx.fillStyle = '#334155';
    ctx.fillRect(48, 32, 8, 12);
  }, 215);

  // Interactive Technology & Elemental Canvases (Fire, TNT, Thruster, Weather Beacon)
  const fireCanvas = makeHiResCanvas((ctx, rng) => {
    ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
    const drawTongue = (x: number, w: number, h: number, col: string) => {
      ctx.fillStyle = col;
      ctx.fillRect(x, TEX_SIZE - h, w, h);
    };
    // Outer deep orange flames
    for (let x = 2; x < TEX_SIZE - 4; x += 6) {
      const h = 24 + Math.floor(rng() * 34);
      drawTongue(x, 6, h, '#ea580c');
    }
    // Mid bright orange flames
    for (let x = 6; x < TEX_SIZE - 6; x += 6) {
      const h = 18 + Math.floor(rng() * 28);
      drawTongue(x, 6, h, '#f97316');
    }
    // Inner yellow flame core
    for (let x = 12; x < TEX_SIZE - 12; x += 5) {
      const h = 12 + Math.floor(rng() * 22);
      drawTongue(x, 5, h, '#facc15');
    }
    // White-hot embers
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(24, 46, 16, 14);
    ctx.fillRect(16, 52, 8, 10);
    ctx.fillRect(40, 50, 8, 12);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = rng() > 0.5 ? '#fde047' : '#fb923c';
      ctx.fillRect(8 + Math.floor(rng() * 48), 6 + Math.floor(rng() * 24), 3, 4);
    }
  }, 216);

  const makeTntCanvas = (armed: boolean) =>
    makeHiResCanvas((ctx, rng) => {
      // Red explosive vertical staves
      for (let x = 0; x < TEX_SIZE; x += 8) {
        ctx.fillStyle = armed
          ? x % 16 === 0
            ? '#ff4d4d'
            : '#ef4444'
          : x % 16 === 0
          ? '#b91c1c'
          : '#dc2626';
        ctx.fillRect(x, 0, 8, TEX_SIZE);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + 7, 0, 1, TEX_SIZE);
      }
      // Top & bottom dark iron bands
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, TEX_SIZE, 8);
      ctx.fillRect(0, TEX_SIZE - 8, TEX_SIZE, 8);
      // Cream paper label band
      ctx.fillStyle = armed ? '#fff7ed' : '#f1f5f9';
      ctx.fillRect(0, 21, TEX_SIZE, 22);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, 21, TEX_SIZE, 2);
      ctx.fillRect(0, 41, TEX_SIZE, 2);
      // Crisp pixel letters "TNT"
      ctx.fillStyle = '#0f172a';
      // T
      ctx.fillRect(8, 26, 12, 3);
      ctx.fillRect(12, 26, 4, 12);
      // N
      ctx.fillRect(25, 26, 3, 12);
      ctx.fillRect(28, 29, 3, 3);
      ctx.fillRect(31, 32, 3, 3);
      ctx.fillRect(34, 26, 3, 12);
      // T
      ctx.fillRect(43, 26, 12, 3);
      ctx.fillRect(47, 26, 4, 12);
      // Slight texture speckling
      for (let i = 0; i < 25; i++) {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(Math.floor(rng() * 60), Math.floor(rng() * 18), 2, 2);
      }
    }, armed ? 218 : 217);
  const tntOffCanvas = makeTntCanvas(false);
  const tntOnCanvas = makeTntCanvas(true);

  const makeThrusterCanvas = (lit: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      addSubtleBevel(ctx, '#64748b', '#0f172a', 4);
      // Copper/gold thrust ring
      ctx.fillStyle = '#d97706';
      ctx.fillRect(8, 8, TEX_SIZE - 16, TEX_SIZE - 16);
      ctx.fillStyle = '#334155';
      ctx.fillRect(13, 13, TEX_SIZE - 26, TEX_SIZE - 26);
      // Nozzle louvers
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, 28, TEX_SIZE, 8);
      ctx.fillRect(28, 0, 8, TEX_SIZE);
      // Glowing plasma core
      ctx.fillStyle = lit ? '#38bdf8' : '#f97316';
      ctx.fillRect(18, 18, 28, 28);
      ctx.fillStyle = lit ? '#e0f2fe' : '#fde047';
      ctx.fillRect(24, 24, 16, 16);
    }, lit ? 220 : 219);
  const thrusterOffCanvas = makeThrusterCanvas(false);
  const thrusterOnCanvas = makeThrusterCanvas(true);

  const makeWeatherBeaconCanvas = (active: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      addSubtleBevel(ctx, active ? '#7dd3fc' : '#475569', '#020617', 4);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(8, 8, TEX_SIZE - 16, TEX_SIZE - 16);
      // Storm crystal core
      ctx.fillStyle = active ? '#0284c7' : '#0369a1';
      ctx.fillRect(14, 14, 36, 36);
      ctx.fillStyle = active ? '#38bdf8' : '#0ea5e9';
      ctx.fillRect(20, 20, 24, 24);
      ctx.fillStyle = active ? '#e0f2fe' : '#7dd3fc';
      ctx.fillRect(26, 26, 12, 12);
      // Corner copper/gold bolts
      ctx.fillStyle = '#eab308';
      ctx.fillRect(6, 6, 5, 5);
      ctx.fillRect(53, 6, 5, 5);
      ctx.fillRect(6, 53, 5, 5);
      ctx.fillRect(53, 53, 5, 5);
    }, active ? 222 : 221);
  const weatherOffCanvas = makeWeatherBeaconCanvas(false);
  const weatherOnCanvas = makeWeatherBeaconCanvas(true);

  // Lights & Interior Decoration Canvases
  const ceilingBulbCanvas = makeHiResCanvas((ctx) => {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    addSubtleBevel(ctx, '#64748b', '#0f172a', 3);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(10, 10, 44, 44);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(16, 16, 32, 32);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(22, 22, 20, 20);
  }, 223);

  const ledPanelCanvas = makeHiResCanvas((ctx) => {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(4, 4, 56, 56);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(10, 10, 44, 44);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.fillRect(4, 30, 56, 3);
    ctx.fillRect(30, 4, 3, 56);
  }, 224);

  const bookshelfCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#8c5b32', '#9c673b', '#7a4d27'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#b07b4b', '#523117', 3);
    const spineColors = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#e11d48'];
    for (const rowY of [8, 36]) {
      ctx.fillStyle = '#291709';
      ctx.fillRect(6, rowY, 52, 20);
      let bx = 8;
      while (bx < 52) {
        const bw = 4 + Math.floor(rng() * 3);
        const bh = 15 + Math.floor(rng() * 4);
        ctx.fillStyle = spineColors[Math.floor(rng() * spineColors.length)];
        ctx.fillRect(bx, rowY + (20 - bh), bw, bh);
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(bx + 1, rowY + (20 - bh) + 2, Math.max(1, bw - 2), 2);
        bx += bw + 1;
      }
    }
  }, 225);

  const woodCabinetCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#784c27', '#875730', '#69401e'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#a16c3f', '#42260f', 4);
    ctx.fillStyle = '#4a2b13';
    ctx.fillRect(6, 6, 52, 24);
    ctx.fillRect(6, 34, 52, 24);
    ctx.fillStyle = '#8d5b32';
    ctx.fillRect(9, 9, 46, 18);
    ctx.fillRect(9, 37, 46, 18);
    // Brass drawer knobs
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(28, 16, 8, 4);
    ctx.fillRect(28, 44, 8, 4);
  }, 226);

  const patternedRugCanvas = makeHiResCanvas((ctx) => {
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(4, 4, 56, 56);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(8, 8, 48, 48);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(16, 16, 32, 32);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(22, 22, 20, 20);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(28, 28, 8, 8);
  }, 227);

  // Physics, Chemistry & Nuclear Canvases
  const lavaCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#ea580c', '#f97316', '#dc2626', '#fbbf24'], 0, TEX_SIZE, 4);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = rng() > 0.4 ? '#fde047' : '#9a3412';
      ctx.fillRect(Math.floor(rng() * 54), Math.floor(rng() * 54), 6 + Math.floor(rng() * 6), 4 + Math.floor(rng() * 6));
    }
  }, 228);

  const acidCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#65a30d', '#84cc16', '#4d7c0f', '#a3e635'], 0, TEX_SIZE, 3);
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = '#d9f99d';
      ctx.fillRect(Math.floor(rng() * 56), Math.floor(rng() * 56), 4, 4);
    }
  }, 229);

  const uraniumCanvas = makeHiResCanvas((ctx, rng) => {
    fillGrain(ctx, rng, ['#1e293b', '#334155', '#0f172a'], 0, TEX_SIZE, 2);
    addSubtleBevel(ctx, '#475569', '#020617', 3);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = rng() > 0.35 ? '#4ade80' : '#22c55e';
      ctx.fillRect(8 + Math.floor(rng() * 44), 8 + Math.floor(rng() * 44), 6, 6);
    }
    ctx.fillStyle = '#bbf7d0';
    ctx.fillRect(26, 26, 12, 12);
  }, 230);

  const makeNukeCanvas = (armed: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Hazard yellow & black top/bottom chevrons
      for (let x = 0; x < TEX_SIZE; x += 8) {
        ctx.fillStyle = (x / 8) % 2 === 0 ? '#facc15' : '#09090b';
        ctx.fillRect(x, 0, 8, 10);
        ctx.fillRect(x, TEX_SIZE - 10, 8, 10);
      }
      ctx.fillStyle = armed ? '#ef4444' : '#334155';
      ctx.fillRect(10, 14, 44, 36);
      // Glowing trefoil / nuclear core center
      ctx.fillStyle = armed ? '#fef08a' : '#facc15';
      ctx.fillRect(24, 24, 16, 16);
      ctx.fillStyle = '#09090b';
      ctx.fillRect(29, 29, 6, 6);
      ctx.fillStyle = armed ? '#ffffff' : '#4ade80';
      ctx.fillRect(16, 18, 8, 6);
      ctx.fillRect(40, 18, 8, 6);
      ctx.fillRect(28, 40, 8, 6);
    }, armed ? 232 : 231);
  const nukeOffCanvas = makeNukeCanvas(false);
  const nukeOnCanvas = makeNukeCanvas(true);

  const makeSpringPadCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      addSubtleBevel(ctx, '#64748b', '#0f172a', 3);
      ctx.fillStyle = powered ? '#38bdf8' : '#0284c7';
      ctx.fillRect(8, 8, 48, 48);
      ctx.fillStyle = powered ? '#e0f2fe' : '#bae6fd';
      // Upward chevron spring markings
      ctx.fillRect(28, 14, 8, 8);
      ctx.fillRect(20, 22, 24, 8);
      ctx.fillRect(12, 30, 40, 8);
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(18, 44, 28, 6);
    }, powered ? 234 : 233);
  const springOffCanvas = makeSpringPadCanvas(false);
  const springOnCanvas = makeSpringPadCanvas(true);

  const makeFanRotorCanvas = (powered: boolean) =>
    makeHiResCanvas((ctx) => {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      addSubtleBevel(ctx, '#94a3b8', '#0f172a', 4);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(10, 10, 44, 44);
      // Fan blades
      ctx.fillStyle = powered ? '#38bdf8' : '#cbd5e1';
      ctx.fillRect(28, 12, 8, 40);
      ctx.fillRect(12, 28, 40, 8);
      ctx.fillStyle = powered ? '#e0f2fe' : '#64748b';
      ctx.fillRect(26, 26, 12, 12);
    }, powered ? 236 : 235);
  const fanOffCanvas = makeFanRotorCanvas(false);
  const fanOnCanvas = makeFanRotorCanvas(true);

  const materials: Record<BlockType, THREE.Material | THREE.Material[]> = {
    grass: [grassSideMat, grassSideMat, grassTopMat, dirtMat, grassSideMat, grassSideMat],
    dirt: dirtMat,
    stone: makeMat(stoneCanvas, { roughness: 0.85 }, 0.055),
    cobblestone: makeMat(cobbleCanvas, { roughness: 0.86 }, 0.1),
    oak_log: [logSideMat, logSideMat, logTopMat, logTopMat, logSideMat, logSideMat],
    oak_planks: makeMat(planksCanvas, { roughness: 0.72 }, 0.065),
    leaves: makeMat(leavesCanvas, { roughness: 0.92 }, 0.05),
    brick: makeMat(brickCanvas, { roughness: 0.8 }, 0.095),
    glass: makeMat(
      glassCanvas,
      {
        transparent: true,
        opacity: 0.56,
        roughness: 0.08,
        metalness: 0.16,
        depthWrite: false,
      },
      0,
      true
    ),
    sand: makeMat(sandCanvas, { roughness: 0.94 }, 0.04),
    water: (() => {
      const mat = makeMat(
        waterCanvas,
        {
          transparent: true,
          opacity: 0.74,
          roughness: 0.08,
          metalness: 0.18,
          depthWrite: false,
        },
        0.025
      );
      return mat;
    })(),
    gold: makeMat(goldCanvas, { roughness: 0.22, metalness: 0.86 }, 0.05),
    diamond: makeMat(diamondCanvas, { roughness: 0.16, metalness: 0.5 }, 0.05),
    glowstone: makeMat(
      glowCanvas,
      {
        roughness: 0.32,
        emissive: new THREE.Color('#ffbd4a'),
        emissiveIntensity: 0.95,
      },
      0.05
    ),
    obsidian: makeMat(obsidianCanvas, { roughness: 0.3, metalness: 0.26 }, 0.06),
    wool_red: makeMat(woolRedCanvas, { roughness: 0.94 }, 0.04),
    wool_blue: makeMat(woolBlueCanvas, { roughness: 0.94 }, 0.04),
    wool_white: makeMat(woolWhiteCanvas, { roughness: 0.94 }, 0.04),
    terracotta: makeMat(terracottaCanvas, { roughness: 0.68 }, 0.055),
    marble: makeMat(marbleCanvas, { roughness: 0.2, metalness: 0.08 }, 0.03),
    slate: makeMat(slateCanvas, { roughness: 0.68, metalness: 0.1 }, 0.075),
    birch_planks: makeMat(birchCanvas, { roughness: 0.68 }, 0.055),
    dark_oak: makeMat(darkOakCanvas, { roughness: 0.7 }, 0.065),
    copper: makeMat(copperCanvas, { roughness: 0.26, metalness: 0.85 }, 0.05),
    iron: makeMat(ironCanvas, { roughness: 0.24, metalness: 0.88 }, 0.045),
    quartz_tile: makeMat(quartzTileCanvas, { roughness: 0.26, metalness: 0.06 }, 0.035),
    carpet_crimson: makeMat(carpetCrimsonCanvas, { roughness: 0.93 }, 0.04),
    emerald: makeMat(emeraldCanvas, { roughness: 0.15, metalness: 0.45 }, 0.05),
    lantern: makeMat(
      lanternCanvas,
      {
        roughness: 0.36,
        emissive: new THREE.Color('#ffbe4f'),
        emissiveIntensity: 1.05,
      },
      0.045
    ),
    mossy_stone: makeMat(mossyStoneCanvas, { roughness: 0.88 }, 0.085),
    redstone_wire: makeMat(
      wireOffCanvas,
      { transparent: true, alphaTest: 0.25, roughness: 0.6 },
      0,
      true
    ),
    redstone_torch: makeMat(
      torchCanvas,
      {
        transparent: true,
        alphaTest: 0.25,
        emissive: new THREE.Color('#ff2b2b'),
        emissiveIntensity: 1.15,
        roughness: 0.4,
      },
      0,
      true
    ),
    redstone_lever: makeMat(leverOffCanvas, { roughness: 0.65 }, 0.05, true),
    redstone_button: makeMat(buttonOffCanvas, { roughness: 0.65 }, 0.05, true),
    redstone_plate: makeMat(plateOffCanvas, { roughness: 0.55 }, 0.04, true),
    redstone_lamp: makeMat(lampOffCanvas, { roughness: 0.55 }, 0.05),
    redstone_repeater: makeMat(repeaterOffCanvas, { roughness: 0.6 }, 0.04, true),
    redstone_piston: [
      pistonSideMat,
      pistonSideMat,
      pistonSideMat,
      pistonSideMat,
      pistonSideMat,
      pistonFaceMat,
    ],
    iron_door: makeMat(
      ironDoorCanvas,
      { transparent: true, alphaTest: 0.2, roughness: 0.3, metalness: 0.72 },
      0.045,
      true
    ),
    // Full-spectrum concrete, ceramic, wool, tinted glass & neon materials
    white_concrete: makeMat(whiteConcreteCanvas, { roughness: 0.58, metalness: 0.04 }, 0.04),
    light_gray_concrete: makeMat(lightGrayConcreteCanvas, { roughness: 0.62, metalness: 0.04 }, 0.04),
    gray_concrete: makeMat(grayConcreteCanvas, { roughness: 0.64, metalness: 0.05 }, 0.045),
    black_concrete: makeMat(blackConcreteCanvas, { roughness: 0.55, metalness: 0.08 }, 0.045),
    cream_plaster: makeMat(creamPlasterCanvas, { roughness: 0.68, metalness: 0.02 }, 0.04),
    brown_ceramic: makeMat(brownCeramicCanvas, { roughness: 0.38, metalness: 0.06 }, 0.05),
    yellow_concrete: makeMat(yellowConcreteCanvas, { roughness: 0.6, metalness: 0.03 }, 0.04),
    amber_ceramic: makeMat(amberCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    orange_concrete: makeMat(orangeConcreteCanvas, { roughness: 0.6, metalness: 0.03 }, 0.04),
    coral_ceramic: makeMat(coralCeramicCanvas, { roughness: 0.38, metalness: 0.05 }, 0.05),
    pink_wool: makeMat(pinkWoolCanvas, { roughness: 0.92 }, 0.04),
    rose_ceramic: makeMat(roseCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    magenta_ceramic: makeMat(magentaCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    purple_ceramic: makeMat(purpleCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    violet_ceramic: makeMat(violetCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    indigo_ceramic: makeMat(indigoCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    navy_concrete: makeMat(navyConcreteCanvas, { roughness: 0.6, metalness: 0.05 }, 0.045),
    sky_ceramic: makeMat(skyCeramicCanvas, { roughness: 0.34, metalness: 0.06 }, 0.05),
    cyan_ceramic: makeMat(cyanCeramicCanvas, { roughness: 0.34, metalness: 0.06 }, 0.05),
    teal_ceramic: makeMat(tealCeramicCanvas, { roughness: 0.36, metalness: 0.06 }, 0.05),
    lime_ceramic: makeMat(limeCeramicCanvas, { roughness: 0.36, metalness: 0.05 }, 0.05),
    green_wool: makeMat(greenWoolCanvas, { roughness: 0.92 }, 0.04),
    forest_green: makeMat(forestGreenCanvas, { roughness: 0.66, metalness: 0.03 }, 0.045),
    tinted_glass: makeMat(
      tintedGlassCanvas,
      {
        transparent: true,
        opacity: 0.68,
        roughness: 0.08,
        metalness: 0.22,
        depthWrite: false,
      },
      0,
      true
    ),
    neon_cyan: makeMat(
      neonCyanCanvas,
      {
        roughness: 0.24,
        metalness: 0.2,
        emissive: new THREE.Color('#22d3ee'),
        emissiveIntensity: 1.15,
      },
      0.04
    ),
    neon_magenta: makeMat(
      neonMagentaCanvas,
      {
        roughness: 0.24,
        metalness: 0.2,
        emissive: new THREE.Color('#e879f9'),
        emissiveIntensity: 1.15,
      },
      0.04
    ),
    fire: makeMat(
      fireCanvas,
      {
        transparent: true,
        alphaTest: 0.22,
        side: THREE.DoubleSide,
        roughness: 0.35,
        emissive: new THREE.Color('#ff6a00'),
        emissiveIntensity: 1.35,
      },
      0,
      true
    ),
    tnt: makeMat(tntOffCanvas, { roughness: 0.65, metalness: 0.08 }, 0.05),
    thruster: makeMat(
      thrusterOffCanvas,
      {
        roughness: 0.35,
        metalness: 0.72,
        emissive: new THREE.Color('#f97316'),
        emissiveIntensity: 0.55,
      },
      0.05
    ),
    weather_beacon: makeMat(
      weatherOffCanvas,
      {
        roughness: 0.28,
        metalness: 0.6,
        emissive: new THREE.Color('#0284c7'),
        emissiveIntensity: 0.4,
      },
      0.05
    ),
    ceiling_bulb: makeMat(
      ceilingBulbCanvas,
      {
        roughness: 0.22,
        emissive: new THREE.Color('#fef08a'),
        emissiveIntensity: 1.35,
      },
      0.03
    ),
    led_panel: makeMat(
      ledPanelCanvas,
      {
        roughness: 0.18,
        emissive: new THREE.Color('#e0f2fe'),
        emissiveIntensity: 1.25,
      },
      0.02
    ),
    bookshelf: makeMat(bookshelfCanvas, { roughness: 0.78 }, 0.06),
    wood_cabinet: makeMat(woodCabinetCanvas, { roughness: 0.7 }, 0.055),
    patterned_rug: makeMat(patternedRugCanvas, { roughness: 0.92 }, 0.045),
    lava: makeMat(
      lavaCanvas,
      {
        roughness: 0.35,
        emissive: new THREE.Color('#ff5500'),
        emissiveIntensity: 1.45,
      },
      0.03
    ),
    acid: makeMat(
      acidCanvas,
      {
        transparent: true,
        opacity: 0.78,
        roughness: 0.15,
        emissive: new THREE.Color('#84cc16'),
        emissiveIntensity: 0.85,
        depthWrite: false,
      },
      0.02
    ),
    uranium: makeMat(
      uraniumCanvas,
      {
        roughness: 0.32,
        metalness: 0.35,
        emissive: new THREE.Color('#22c55e'),
        emissiveIntensity: 0.75,
      },
      0.05
    ),
    nuke_core: makeMat(
      nukeOffCanvas,
      {
        roughness: 0.3,
        metalness: 0.7,
        emissive: new THREE.Color('#eab308'),
        emissiveIntensity: 0.45,
      },
      0.05
    ),
    spring_pad: makeMat(
      springOffCanvas,
      {
        roughness: 0.35,
        metalness: 0.55,
      },
      0.04
    ),
    fan_rotor: makeMat(
      fanOffCanvas,
      {
        roughness: 0.3,
        metalness: 0.7,
      },
      0.045
    ),
  };

  const poweredMaterials: Partial<Record<BlockType, THREE.Material | THREE.Material[]>> = {
    redstone_wire: makeMat(
      wireOnCanvas,
      {
        transparent: true,
        alphaTest: 0.25,
        emissive: new THREE.Color('#ff2626'),
        emissiveIntensity: 1.35,
        roughness: 0.3,
      },
      0,
      true
    ),
    redstone_torch: materials.redstone_torch,
    redstone_lever: makeMat(
      leverOnCanvas,
      {
        emissive: new THREE.Color('#22c55e'),
        emissiveIntensity: 0.45,
        roughness: 0.45,
      },
      0.05,
      true
    ),
    redstone_button: makeMat(
      buttonOnCanvas,
      {
        emissive: new THREE.Color('#ff4444'),
        emissiveIntensity: 0.65,
        roughness: 0.45,
      },
      0.05,
      true
    ),
    redstone_plate: makeMat(
      plateOnCanvas,
      {
        emissive: new THREE.Color('#ff3d3d'),
        emissiveIntensity: 0.75,
        roughness: 0.35,
      },
      0.04,
      true
    ),
    redstone_lamp: makeMat(
      lampOnCanvas,
      {
        roughness: 0.25,
        emissive: new THREE.Color('#ffd54f'),
        emissiveIntensity: 1.3,
      },
      0.04
    ),
    redstone_repeater: makeMat(
      repeaterOnCanvas,
      {
        emissive: new THREE.Color('#ff3333'),
        emissiveIntensity: 0.85,
        roughness: 0.4,
      },
      0.04,
      true
    ),
    redstone_piston: [
      pistonSideOnMat,
      pistonSideOnMat,
      pistonSideOnMat,
      pistonSideOnMat,
      pistonSideOnMat,
      pistonFaceMat,
    ],
    iron_door: makeMat(
      ironDoorCanvas,
      {
        transparent: true,
        alphaTest: 0.2,
        roughness: 0.25,
        metalness: 0.78,
        emissive: new THREE.Color('#10b981'),
        emissiveIntensity: 0.22,
      },
      0.045,
      true
    ),
    tnt: makeMat(
      tntOnCanvas,
      {
        roughness: 0.45,
        emissive: new THREE.Color('#ff4500'),
        emissiveIntensity: 0.75,
      },
      0.04
    ),
    thruster: makeMat(
      thrusterOnCanvas,
      {
        roughness: 0.22,
        metalness: 0.78,
        emissive: new THREE.Color('#38bdf8'),
        emissiveIntensity: 1.25,
      },
      0.04
    ),
    weather_beacon: makeMat(
      weatherOnCanvas,
      {
        roughness: 0.18,
        metalness: 0.65,
        emissive: new THREE.Color('#38bdf8'),
        emissiveIntensity: 1.35,
      },
      0.04
    ),
    uranium: makeMat(
      uraniumCanvas,
      {
        roughness: 0.25,
        metalness: 0.45,
        emissive: new THREE.Color('#4ade80'),
        emissiveIntensity: 1.35,
      },
      0.05
    ),
    nuke_core: makeMat(
      nukeOnCanvas,
      {
        roughness: 0.22,
        metalness: 0.75,
        emissive: new THREE.Color('#ef4444'),
        emissiveIntensity: 1.25,
      },
      0.05
    ),
    spring_pad: makeMat(
      springOnCanvas,
      {
        roughness: 0.25,
        metalness: 0.6,
        emissive: new THREE.Color('#38bdf8'),
        emissiveIntensity: 0.9,
      },
      0.04
    ),
    fan_rotor: makeMat(
      fanOnCanvas,
      {
        roughness: 0.22,
        metalness: 0.75,
        emissive: new THREE.Color('#0ea5e9'),
        emissiveIntensity: 0.95,
      },
      0.045
    ),
  };

  const previewSources: Record<BlockType, HTMLCanvasElement> = {
    grass: grassSideCanvas,
    dirt: dirtCanvas,
    stone: stoneCanvas,
    cobblestone: cobbleCanvas,
    oak_log: logSideCanvas,
    oak_planks: planksCanvas,
    leaves: leavesCanvas,
    brick: brickCanvas,
    glass: glassCanvas,
    sand: sandCanvas,
    water: waterCanvas,
    gold: goldCanvas,
    diamond: diamondCanvas,
    glowstone: glowCanvas,
    obsidian: obsidianCanvas,
    wool_red: woolRedCanvas,
    wool_blue: woolBlueCanvas,
    wool_white: woolWhiteCanvas,
    terracotta: terracottaCanvas,
    marble: marbleCanvas,
    slate: slateCanvas,
    birch_planks: birchCanvas,
    dark_oak: darkOakCanvas,
    copper: copperCanvas,
    iron: ironCanvas,
    quartz_tile: quartzTileCanvas,
    carpet_crimson: carpetCrimsonCanvas,
    emerald: emeraldCanvas,
    lantern: lanternCanvas,
    mossy_stone: mossyStoneCanvas,
    redstone_wire: wireOnCanvas,
    redstone_torch: torchCanvas,
    redstone_lever: leverOffCanvas,
    redstone_button: buttonOffCanvas,
    redstone_plate: plateOffCanvas,
    redstone_lamp: lampOffCanvas,
    redstone_repeater: repeaterOnCanvas,
    redstone_piston: pistonFaceCanvas,
    iron_door: ironDoorCanvas,
    white_concrete: whiteConcreteCanvas,
    light_gray_concrete: lightGrayConcreteCanvas,
    gray_concrete: grayConcreteCanvas,
    black_concrete: blackConcreteCanvas,
    cream_plaster: creamPlasterCanvas,
    brown_ceramic: brownCeramicCanvas,
    yellow_concrete: yellowConcreteCanvas,
    amber_ceramic: amberCeramicCanvas,
    orange_concrete: orangeConcreteCanvas,
    coral_ceramic: coralCeramicCanvas,
    pink_wool: pinkWoolCanvas,
    rose_ceramic: roseCeramicCanvas,
    magenta_ceramic: magentaCeramicCanvas,
    purple_ceramic: purpleCeramicCanvas,
    violet_ceramic: violetCeramicCanvas,
    indigo_ceramic: indigoCeramicCanvas,
    navy_concrete: navyConcreteCanvas,
    sky_ceramic: skyCeramicCanvas,
    cyan_ceramic: cyanCeramicCanvas,
    teal_ceramic: tealCeramicCanvas,
    lime_ceramic: limeCeramicCanvas,
    green_wool: greenWoolCanvas,
    forest_green: forestGreenCanvas,
    tinted_glass: tintedGlassCanvas,
    neon_cyan: neonCyanCanvas,
    neon_magenta: neonMagentaCanvas,
    fire: fireCanvas,
    tnt: tntOffCanvas,
    thruster: thrusterOffCanvas,
    weather_beacon: weatherOnCanvas,
    ceiling_bulb: ceilingBulbCanvas,
    led_panel: ledPanelCanvas,
    bookshelf: bookshelfCanvas,
    wood_cabinet: woodCabinetCanvas,
    patterned_rug: patternedRugCanvas,
    lava: lavaCanvas,
    acid: acidCanvas,
    uranium: uraniumCanvas,
    nuke_core: nukeOffCanvas,
    spring_pad: springOffCanvas,
    fan_rotor: fanOffCanvas,
  };

  for (const type of BLOCK_TYPES) {
    previews[type] = previewSources[type].toDataURL();
  }

  const waterTimeUniform = { value: 0 };
  const waterMat = materials.water as THREE.MeshStandardMaterial;
  waterMat.customProgramCacheKey = () => 'voxel-water-wave-v1';
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
varying float vWaveCrest;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float wCrest = 0.0;
if (position.y > 0.2) {
  vec4 wPosTmp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wPosTmp = instanceMatrix * wPosTmp;
  #endif
  wPosTmp = modelMatrix * wPosTmp;
  float w1 = sin(wPosTmp.x * 0.9 + uTime * 2.2) * cos(wPosTmp.z * 0.78 + uTime * 1.65);
  float w2 = sin((wPosTmp.x + wPosTmp.z) * 1.45 - uTime * 2.8) * 0.45;
  transformed.y += (w1 + w2) * 0.045 - 0.035;
  wCrest = clamp((w1 + w2) * 0.5 + 0.5, 0.0, 1.0);
}
vWaveCrest = wCrest;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWaveCrest;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float crestSpark = smoothstep(0.66, 0.98, vWaveCrest);
totalEmissiveRadiance += vec3(0.14, 0.28, 0.42) * crestSpark;`
      );
  };

  return {
    materials,
    poweredMaterials,
    previews,
    waterTimeUniform,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      matList.forEach((m) => m.dispose());
    },
  };
}
