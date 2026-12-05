import * as THREE from 'three';
import { BLOCK_TYPES, type BlockType } from '../types/game';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makePixelCanvas(
  draw: (ctx: CanvasRenderingContext2D, rng: () => number) => void,
  seed: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, seededRand(seed));
  return canvas;
}

function fillNoise(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  palette: string[],
  yStart = 0,
  yEnd = 16
) {
  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function deriveBumpCanvas(albedo: HTMLCanvasElement, contrast = 1.4): HTMLCanvasElement {
  const bump = document.createElement('canvas');
  bump.width = 16;
  bump.height = 16;
  const sCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const img = sCtx.getImageData(0, 0, 16, 16);
  const out = bCtx.createImageData(16, 16);

  for (let i = 0; i < img.data.length; i += 4) {
    const lum =
      0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    const v = Math.max(0, Math.min(255, Math.round((lum - 128) * contrast + 128)));
    out.data[i] = v;
    out.data[i + 1] = v;
    out.data[i + 2] = v;
    out.data[i + 3] = 255;
  }
  bCtx.putImageData(out, 0, 0);
  return bump;
}

function addBevelBorder(ctx: CanvasRenderingContext2D, light: string, dark: string) {
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 16, 1);
  ctx.fillRect(0, 0, 1, 16);
  ctx.fillStyle = dark;
  ctx.fillRect(0, 15, 16, 1);
  ctx.fillRect(15, 0, 1, 16);
}

function toTexture(
  canvas: HTMLCanvasElement,
  _maxAnisotropy: number,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = false;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface BlockMaterialSet {
  materials: Record<BlockType, THREE.Material | THREE.Material[]>;
  poweredMaterials: Partial<Record<BlockType, THREE.Material | THREE.Material[]>>;
  previews: Record<BlockType, string>;
  dispose: () => void;
}

export function createBlockMaterials(maxAnisotropy: number): BlockMaterialSet {
  const textures: THREE.Texture[] = [];
  const matList: THREE.Material[] = [];
  const previews = {} as Record<BlockType, string>;

  const registerTex = (canvas: HTMLCanvasElement, isColor = true) => {
    const t = toTexture(canvas, maxAnisotropy, isColor);
    textures.push(t);
    return t;
  };

  const makeMat = (
    canvas: HTMLCanvasElement,
    opts: Partial<THREE.MeshStandardMaterialParameters> = {},
    bumpScale = 0.045
  ) => {
    const map = registerTex(canvas, true);
    const bumpMap =
      bumpScale > 0 ? registerTex(deriveBumpCanvas(canvas), false) : undefined;
    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale,
      roughness: 0.85,
      metalness: 0.02,
      ...opts,
    });
    matList.push(mat);
    return mat;
  };

  // Grass top, dirt, grass side
  const grassTopCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#529b3a', '#5da843', '#498b32', '#68b44d', '#74bf57']);
  }, 101);

  const dirtCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#7b5231', '#885b37', '#6a4428', '#92643f']);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = rng() > 0.5 ? '#5c3b22' : '#a1734d';
      ctx.fillRect(Math.floor(rng() * 15), Math.floor(rng() * 15), 2, 1);
    }
  }, 102);

  const grassSideCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#7b5231', '#885b37', '#6a4428', '#92643f'], 3, 16);
    fillNoise(ctx, rng, ['#529b3a', '#5da843', '#498b32', '#68b44d'], 0, 3);
    for (let x = 0; x < 16; x++) {
      const drop = rng() > 0.4 ? (rng() > 0.65 ? 3 : 2) : 1;
      for (let dy = 0; dy < drop; dy++) {
        ctx.fillStyle = dy === drop - 1 ? '#458030' : '#5da843';
        ctx.fillRect(x, 3 + dy, 1, 1);
      }
    }
  }, 103);

  const grassTopMat = makeMat(grassTopCanvas, { roughness: 0.9 }, 0.035);
  const grassSideMat = makeMat(grassSideCanvas, { roughness: 0.9 }, 0.04);
  const dirtMat = makeMat(dirtCanvas, { roughness: 0.95 }, 0.05);

  const stoneCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#787d84', '#848990', '#6b7077', '#8f949b']);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = '#5e6369';
      ctx.fillRect(Math.floor(rng() * 13), Math.floor(rng() * 15), 3, 1);
    }
  }, 104);

  const cobbleCanvas = makePixelCanvas((ctx, rng) => {
    ctx.fillStyle = '#474b52';
    ctx.fillRect(0, 0, 16, 16);
    const stones = [
      [1, 1, 6, 4],
      [8, 1, 7, 5],
      [1, 6, 4, 4],
      [6, 7, 5, 4],
      [12, 7, 3, 4],
      [1, 11, 7, 4],
      [9, 12, 6, 3],
    ];
    const palette = ['#747980', '#838890', '#676c73', '#90959c'];
    for (const [sx, sy, sw, sh] of stones) {
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#9aa0a8';
      ctx.fillRect(sx, sy, sw, 1);
    }
  }, 105);

  const logSideCanvas = makePixelCanvas((ctx, rng) => {
    for (let x = 0; x < 16; x++) {
      const ridge = x % 4 === 0;
      for (let y = 0; y < 16; y++) {
        ctx.fillStyle = ridge
          ? '#462e19'
          : rng() > 0.5
          ? '#654527'
          : '#73502e';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }, 106);

  const logTopCanvas = makePixelCanvas((ctx) => {
    ctx.fillStyle = '#5c3d21';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#be915a';
    ctx.fillRect(2, 2, 12, 12);
    ctx.fillStyle = '#9c703e';
    ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = '#c99c65';
    ctx.fillRect(6, 6, 4, 4);
    ctx.fillStyle = '#855c30';
    ctx.fillRect(7, 7, 2, 2);
  }, 107);
  const logSideMat = makeMat(logSideCanvas, { roughness: 0.9 }, 0.06);
  const logTopMat = makeMat(logTopCanvas, { roughness: 0.84 }, 0.03);

  const planksCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#b88b52', '#c3975e', '#aa7d46', '#b1844d']);
    ctx.fillStyle = '#7d562d';
    for (let y = 0; y < 16; y += 4) {
      ctx.fillRect(0, y, 16, 1);
      ctx.fillStyle = '#cfa46b';
      if (y + 1 < 16) ctx.fillRect(0, y + 1, 16, 1);
      ctx.fillStyle = '#7d562d';
    }
    ctx.fillRect(6, 0, 1, 4);
    ctx.fillRect(13, 4, 1, 4);
    ctx.fillRect(4, 8, 1, 4);
    ctx.fillRect(11, 12, 1, 4);
  }, 108);

  const leavesCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#2d671e', '#3a7d28', '#489333', '#245218', '#529f3b']);
  }, 109);

  const brickCanvas = makePixelCanvas((ctx, rng) => {
    ctx.fillStyle = '#cfc8bd';
    ctx.fillRect(0, 0, 16, 16);
    const brickColors = ['#9c4334', '#a84c3c', '#8b382a', '#b35544'];
    for (let row = 0; row < 4; row++) {
      const y = row * 4;
      const offset = (row % 2) * 4;
      for (let col = -1; col < 3; col++) {
        const x = col * 8 + offset;
        ctx.fillStyle = brickColors[Math.floor(rng() * brickColors.length)];
        ctx.fillRect(x, y, 7, 3);
        ctx.fillStyle = 'rgba(255,220,200,0.22)';
        ctx.fillRect(x, y, 7, 1);
      }
    }
  }, 110);

  const glassCanvas = makePixelCanvas((ctx) => {
    ctx.fillStyle = 'rgba(175, 228, 248, 0.34)';
    ctx.fillRect(0, 0, 16, 16);
    ctx.strokeStyle = '#dff6ff';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, 15, 15);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2, 2, 3, 1);
    ctx.fillRect(2, 3, 1, 3);
    ctx.fillRect(11, 11, 3, 1);
    ctx.fillRect(13, 10, 1, 2);
  }, 111);

  const sandCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#dfd098', '#e7d8a2', '#d3c288', '#eee0b2']);
    for (let y = 2; y < 16; y += 4) {
      ctx.fillStyle = '#cbb97c';
      ctx.fillRect(0, y, 16, 1);
    }
  }, 112);

  const waterCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#2876cf', '#3286e3', '#2369ba', '#4498f2']);
    ctx.fillStyle = '#7ec4ff';
    ctx.fillRect(2, 4, 4, 1);
    ctx.fillRect(9, 11, 5, 1);
  }, 113);

  const goldCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#f0c137', '#f7cf54', '#dba724', '#fae17d']);
    addBevelBorder(ctx, '#fff3a8', '#9e6d08');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(3, 3, 3, 1);
    ctx.fillRect(3, 4, 1, 2);
  }, 114);

  const diamondCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#3ecfc9', '#57e3de', '#29b3ae', '#84f3ef']);
    addBevelBorder(ctx, '#ccffff', '#167572');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(3, 3, 3, 1);
    ctx.fillRect(3, 4, 1, 2);
  }, 115);

  const glowCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#f7c654', '#ffe182', '#d99830', '#fff4c2']);
    ctx.fillStyle = '#8f5816';
    ctx.fillRect(0, 7, 16, 1);
    ctx.fillRect(7, 0, 1, 16);
    addBevelBorder(ctx, '#fff6cc', '#8f5816');
  }, 116);

  const obsidianCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#1b1426', '#281d38', '#3c2b54', '#120d1a']);
    addBevelBorder(ctx, '#4f3a6e', '#0d0914');
  }, 117);

  const woolRedCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#bf3434', '#cf3e3e', '#ab2b2b', '#da4b4b']);
  }, 118);
  const woolBlueCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#325cb3', '#3e6bc7', '#294d99', '#4f7ed9']);
  }, 119);
  const woolWhiteCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#e6eaef', '#f2f5f8', '#d7dce3', '#ffffff']);
  }, 120);
  const terracottaCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#b36243', '#bf6c4d', '#a15437', '#c77556']);
    addBevelBorder(ctx, '#d4876a', '#7d3d25');
  }, 121);

  // New exterior & interior architectural materials
  const marbleCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#f2efe9', '#eae5dd', '#f7f5f0', '#e3ddd4']);
    ctx.fillStyle = '#c9c1b6';
    for (let i = 0; i < 6; i++) {
      const sx = Math.floor(rng() * 14);
      const sy = Math.floor(rng() * 14);
      ctx.fillRect(sx, sy, 3, 1);
      ctx.fillRect(sx + 2, sy + 1, 2, 1);
    }
    addBevelBorder(ctx, '#ffffff', '#d4cdc2');
  }, 122);

  const slateCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#323845', '#3c4352', '#282d38', '#444b5c']);
    ctx.fillStyle = '#1f242d';
    for (let y = 0; y < 16; y += 4) {
      ctx.fillRect(0, y, 16, 1);
    }
    ctx.fillRect(7, 0, 1, 4);
    ctx.fillRect(3, 4, 1, 4);
    ctx.fillRect(11, 8, 1, 4);
    ctx.fillRect(6, 12, 1, 4);
  }, 123);

  const birchCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#e3cd9f', '#ebd7ad', '#d7bf8f', '#f0dec0']);
    ctx.fillStyle = '#b99f6f';
    for (let y = 0; y < 16; y += 4) {
      ctx.fillRect(0, y, 16, 1);
    }
    ctx.fillRect(5, 0, 1, 4);
    ctx.fillRect(12, 4, 1, 4);
    ctx.fillRect(2, 8, 1, 4);
    ctx.fillRect(9, 12, 1, 4);
  }, 124);

  const darkOakCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#4d331e', '#593b23', '#412a18', '#614127']);
    ctx.fillStyle = '#2d1c0e';
    for (let y = 0; y < 16; y += 4) {
      ctx.fillRect(0, y, 16, 1);
    }
    addBevelBorder(ctx, '#6e4b2e', '#26170b');
  }, 125);

  const copperCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#c97249', '#d67e54', '#b8633b', '#e08b63']);
    addBevelBorder(ctx, '#f2a883', '#804124');
    ctx.fillStyle = '#479c84';
    ctx.fillRect(11, 2, 2, 2);
    ctx.fillRect(3, 11, 2, 1);
  }, 126);

  const ironCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#a6aeb9', '#b5bdc7', '#949ca8', '#c3cbd6']);
    addBevelBorder(ctx, '#e2e8f0', '#5a6370');
    ctx.fillStyle = '#646e7a';
    ctx.fillRect(2, 2, 1, 1);
    ctx.fillRect(13, 2, 1, 1);
    ctx.fillRect(2, 13, 1, 1);
    ctx.fillRect(13, 13, 1, 1);
  }, 127);

  const quartzTileCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#e8e3da', '#efeae2', '#ddd7cd']);
    ctx.fillStyle = '#bdb6aa';
    ctx.fillRect(0, 7, 16, 1);
    ctx.fillRect(7, 0, 1, 16);
    addBevelBorder(ctx, '#ffffff', '#c7c0b4');
  }, 128);

  const carpetCrimsonCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#99202e', '#ad2837', '#871a27', '#bd3343']);
    ctx.fillStyle = '#d4a64a';
    ctx.fillRect(1, 1, 14, 1);
    ctx.fillRect(1, 14, 14, 1);
    ctx.fillRect(1, 1, 1, 14);
    ctx.fillRect(14, 1, 1, 14);
  }, 129);

  const emeraldCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#28b865', '#34d477', '#1e9952', '#52e890']);
    addBevelBorder(ctx, '#a6ffd0', '#126937');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(3, 3, 2, 2);
  }, 130);

  const lanternCanvas = makePixelCanvas((ctx) => {
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#ffcf6b';
    ctx.fillRect(3, 2, 10, 12);
    ctx.fillStyle = '#ffe99e';
    ctx.fillRect(5, 4, 6, 8);
    ctx.fillStyle = '#fff9d6';
    ctx.fillRect(6, 5, 4, 6);
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(7, 2, 2, 12);
    ctx.fillRect(3, 7, 10, 2);
  }, 131);

  const mossyStoneCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#6f757b', '#7b8187', '#5f656b', '#4d7a3c', '#5c8f48']);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = '#3d692e';
      ctx.fillRect(Math.floor(rng() * 14), Math.floor(rng() * 14), 2, 2);
    }
  }, 132);

  // Redstone & Electricity textures (off + powered variants)
  const makeWireCanvas = (powered: boolean) =>
    makePixelCanvas((ctx) => {
      ctx.clearRect(0, 0, 16, 16);
      ctx.fillStyle = powered ? '#ff2d2d' : '#6e1414';
      ctx.fillRect(6, 0, 4, 16);
      ctx.fillRect(0, 6, 16, 4);
      ctx.fillStyle = powered ? '#ff9e9e' : '#992222';
      ctx.fillRect(7, 2, 2, 12);
      ctx.fillRect(2, 7, 12, 2);
    }, powered ? 201 : 200);
  const wireOffCanvas = makeWireCanvas(false);
  const wireOnCanvas = makeWireCanvas(true);

  const torchCanvas = makePixelCanvas((ctx) => {
    ctx.clearRect(0, 0, 16, 16);
    ctx.fillStyle = '#5c3c22';
    ctx.fillRect(6, 6, 4, 10);
    ctx.fillStyle = '#ff2929';
    ctx.fillRect(5, 2, 6, 5);
    ctx.fillStyle = '#ffd1a8';
    ctx.fillRect(7, 3, 2, 3);
  }, 202);

  const makeLeverCanvas = (powered: boolean) =>
    makePixelCanvas((ctx, rng) => {
      fillNoise(ctx, rng, ['#6d7279', '#797e85', '#5e636a']);
      addBevelBorder(ctx, '#949aa3', '#43474d');
      ctx.fillStyle = '#47301b';
      ctx.fillRect(6, 4, 4, 8);
      ctx.fillStyle = powered ? '#22c55e' : '#ef4444';
      ctx.fillRect(5, powered ? 2 : 10, 6, 3);
      ctx.fillStyle = powered ? '#bbf7d0' : '#fca5a5';
      ctx.fillRect(7, powered ? 3 : 11, 2, 1);
    }, powered ? 204 : 203);
  const leverOffCanvas = makeLeverCanvas(false);
  const leverOnCanvas = makeLeverCanvas(true);

  const makeButtonCanvas = (powered: boolean) =>
    makePixelCanvas((ctx, rng) => {
      fillNoise(ctx, rng, ['#818790', '#8f959e', '#727880']);
      addBevelBorder(ctx, '#b1b7c2', '#4f545c');
      ctx.fillStyle = powered ? '#ef4444' : '#cbd5e1';
      ctx.fillRect(4, 5, 8, 6);
      ctx.fillStyle = powered ? '#fecaca' : '#64748b';
      ctx.fillRect(5, 6, 6, 4);
    }, powered ? 206 : 205);
  const buttonOffCanvas = makeButtonCanvas(false);
  const buttonOnCanvas = makeButtonCanvas(true);

  const makePlateCanvas = (powered: boolean) =>
    makePixelCanvas((ctx) => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = powered ? '#ff3d3d' : '#94a3b8';
      ctx.fillRect(2, 2, 12, 12);
      ctx.fillStyle = powered ? '#ffe082' : '#cbd5e1';
      ctx.fillRect(4, 4, 8, 8);
    }, powered ? 208 : 207);
  const plateOffCanvas = makePlateCanvas(false);
  const plateOnCanvas = makePlateCanvas(true);

  const lampOffCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#593c23', '#66462a', '#4a301b']);
    addBevelBorder(ctx, '#291a0d', '#1c1208');
    ctx.fillStyle = '#2e1d0f';
    ctx.fillRect(0, 7, 16, 2);
    ctx.fillRect(7, 0, 2, 16);
    ctx.fillStyle = '#8c6138';
    ctx.fillRect(3, 3, 3, 3);
    ctx.fillRect(10, 3, 3, 3);
    ctx.fillRect(3, 10, 3, 3);
    ctx.fillRect(10, 10, 3, 3);
  }, 209);

  const lampOnCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#ffd45c', '#ffe48f', '#f7be3b', '#fff4ba']);
    addBevelBorder(ctx, '#fff7cc', '#a8741c');
    ctx.fillStyle = '#754c18';
    ctx.fillRect(0, 7, 16, 1);
    ctx.fillRect(7, 0, 1, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(3, 3, 3, 3);
    ctx.fillRect(10, 3, 3, 3);
  }, 210);

  const makeRepeaterCanvas = (powered: boolean) =>
    makePixelCanvas((ctx, rng) => {
      fillNoise(ctx, rng, ['#8d949e', '#9ca3ad', '#7c828c']);
      addBevelBorder(ctx, '#c1c7d0', '#4f555e');
      // Arrow pointing -Z (north)
      ctx.fillStyle = powered ? '#ff2a2a' : '#571515';
      ctx.fillRect(7, 2, 2, 11);
      ctx.fillRect(5, 4, 6, 2);
      ctx.fillRect(3, 6, 10, 2);
      ctx.fillStyle = powered ? '#ffc4c4' : '#8c2626';
      ctx.fillRect(7, 11, 2, 3);
    }, powered ? 212 : 211);
  const repeaterOffCanvas = makeRepeaterCanvas(false);
  const repeaterOnCanvas = makeRepeaterCanvas(true);

  const pistonFaceCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#b3854d', '#bf9158', '#a3753f']);
    addBevelBorder(ctx, '#d9ad75', '#6b471e');
    ctx.fillStyle = '#785023';
    ctx.fillRect(0, 4, 16, 1);
    ctx.fillRect(0, 11, 16, 1);
  }, 213);

  const pistonSideCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#6b7077', '#787e85', '#5d6269']);
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(0, 0, 16, 4);
    ctx.fillStyle = '#b8864b';
    ctx.fillRect(0, 0, 16, 2);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(6, 8, 4, 4);
  }, 214);
  const pistonFaceMat = makeMat(pistonFaceCanvas, { roughness: 0.72 }, 0.05);
  const pistonSideMat = makeMat(pistonSideCanvas, { roughness: 0.8 }, 0.06);
  const pistonSideOnMat = makeMat(
    pistonSideCanvas,
    { roughness: 0.65, emissive: new THREE.Color('#ff3333'), emissiveIntensity: 0.4 },
    0.06
  );

  const ironDoorCanvas = makePixelCanvas((ctx, rng) => {
    fillNoise(ctx, rng, ['#9aa3b0', '#abb4c2', '#89929e']);
    addBevelBorder(ctx, '#e2e8f0', '#475569');
    ctx.clearRect(4, 3, 3, 4);
    ctx.clearRect(9, 3, 3, 4);
    ctx.fillStyle = '#334155';
    ctx.fillRect(12, 8, 2, 3);
  }, 215);

  const materials: Record<BlockType, THREE.Material | THREE.Material[]> = {
    grass: [grassSideMat, grassSideMat, grassTopMat, dirtMat, grassSideMat, grassSideMat],
    dirt: dirtMat,
    stone: makeMat(stoneCanvas, { roughness: 0.86 }, 0.045),
    cobblestone: makeMat(cobbleCanvas, { roughness: 0.88 }, 0.085),
    oak_log: [logSideMat, logSideMat, logTopMat, logTopMat, logSideMat, logSideMat],
    oak_planks: makeMat(planksCanvas, { roughness: 0.76 }, 0.055),
    leaves: makeMat(leavesCanvas, { roughness: 0.92 }, 0.04),
    brick: makeMat(brickCanvas, { roughness: 0.82 }, 0.08),
    glass: makeMat(
      glassCanvas,
      {
        transparent: true,
        opacity: 0.56,
        roughness: 0.1,
        metalness: 0.15,
        depthWrite: false,
      },
      0
    ),
    sand: makeMat(sandCanvas, { roughness: 0.94 }, 0.03),
    water: makeMat(
      waterCanvas,
      {
        transparent: true,
        opacity: 0.72,
        roughness: 0.12,
        metalness: 0.12,
        depthWrite: false,
      },
      0.02
    ),
    gold: makeMat(goldCanvas, { roughness: 0.24, metalness: 0.85 }, 0.04),
    diamond: makeMat(diamondCanvas, { roughness: 0.18, metalness: 0.5 }, 0.04),
    glowstone: makeMat(
      glowCanvas,
      {
        roughness: 0.35,
        emissive: new THREE.Color('#ffbd4a'),
        emissiveIntensity: 0.95,
      },
      0.04
    ),
    obsidian: makeMat(obsidianCanvas, { roughness: 0.32, metalness: 0.24 }, 0.05),
    wool_red: makeMat(woolRedCanvas, { roughness: 0.96 }, 0.03),
    wool_blue: makeMat(woolBlueCanvas, { roughness: 0.96 }, 0.03),
    wool_white: makeMat(woolWhiteCanvas, { roughness: 0.96 }, 0.03),
    terracotta: makeMat(terracottaCanvas, { roughness: 0.78 }, 0.055),
    marble: makeMat(marbleCanvas, { roughness: 0.22, metalness: 0.06 }, 0.025),
    slate: makeMat(slateCanvas, { roughness: 0.72, metalness: 0.08 }, 0.065),
    birch_planks: makeMat(birchCanvas, { roughness: 0.7 }, 0.045),
    dark_oak: makeMat(darkOakCanvas, { roughness: 0.74 }, 0.055),
    copper: makeMat(copperCanvas, { roughness: 0.28, metalness: 0.84 }, 0.04),
    iron: makeMat(ironCanvas, { roughness: 0.26, metalness: 0.88 }, 0.035),
    quartz_tile: makeMat(quartzTileCanvas, { roughness: 0.3, metalness: 0.04 }, 0.03),
    carpet_crimson: makeMat(carpetCrimsonCanvas, { roughness: 0.95 }, 0.03),
    emerald: makeMat(emeraldCanvas, { roughness: 0.16, metalness: 0.45 }, 0.04),
    lantern: makeMat(
      lanternCanvas,
      {
        roughness: 0.38,
        emissive: new THREE.Color('#ffbe4f'),
        emissiveIntensity: 1.05,
      },
      0.035
    ),
    mossy_stone: makeMat(mossyStoneCanvas, { roughness: 0.9 }, 0.075),
    redstone_wire: makeMat(
      wireOffCanvas,
      { transparent: true, alphaTest: 0.25, roughness: 0.6 },
      0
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
      0
    ),
    redstone_lever: makeMat(leverOffCanvas, { roughness: 0.65 }, 0.04),
    redstone_button: makeMat(buttonOffCanvas, { roughness: 0.65 }, 0.04),
    redstone_plate: makeMat(plateOffCanvas, { roughness: 0.55 }, 0.03),
    redstone_lamp: makeMat(lampOffCanvas, { roughness: 0.55 }, 0.04),
    redstone_repeater: makeMat(repeaterOffCanvas, { roughness: 0.6 }, 0.03),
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
      0.04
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
      0
    ),
    redstone_torch: materials.redstone_torch,
    redstone_lever: makeMat(
      leverOnCanvas,
      {
        emissive: new THREE.Color('#22c55e'),
        emissiveIntensity: 0.45,
        roughness: 0.45,
      },
      0.04
    ),
    redstone_button: makeMat(
      buttonOnCanvas,
      {
        emissive: new THREE.Color('#ff4444'),
        emissiveIntensity: 0.65,
        roughness: 0.45,
      },
      0.04
    ),
    redstone_plate: makeMat(
      plateOnCanvas,
      {
        emissive: new THREE.Color('#ff3d3d'),
        emissiveIntensity: 0.75,
        roughness: 0.35,
      },
      0.03
    ),
    redstone_lamp: makeMat(
      lampOnCanvas,
      {
        roughness: 0.25,
        emissive: new THREE.Color('#ffd54f'),
        emissiveIntensity: 1.3,
      },
      0.03
    ),
    redstone_repeater: makeMat(
      repeaterOnCanvas,
      {
        emissive: new THREE.Color('#ff3333'),
        emissiveIntensity: 0.85,
        roughness: 0.4,
      },
      0.03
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
      0.04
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
  };

  for (const type of BLOCK_TYPES) {
    previews[type] = previewSources[type].toDataURL();
  }

  return {
    materials,
    poweredMaterials,
    previews,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      matList.forEach((m) => m.dispose());
    },
  };
}
