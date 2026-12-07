import * as THREE from 'three';
import {
  BLOCK_CATALOG,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  WORLD_WATER_Y,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type ContraptionControlAction,
  type ContraptionKind,
  type SerializedContraption,
  type SerializedContraptionBlock,
} from '../types/game';
import type { BlockMaterialSet } from './textures';
import type { VoxelWorld } from './voxelWorld';

export interface ContraptionCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface VoxelContraption {
  id: string;
  name: string;
  kind: ContraptionKind;
  group: THREE.Group;
  blocks: SerializedContraptionBlock[];
  colliders: ContraptionCollider[];
  homeX: number;
  homeY: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  deltaX: number;
  deltaY: number;
  deltaZ: number;
  heading: number;
  facing: BlockFacing;
  speed: number;
  progress: number;
  targetProgress: number;
  currentFloor: number;
  floorHeights: number[];
  span: number;
  active: boolean;
  autopilotTarget: { x: number; z: number } | null;
  topLocalY: number;
  deckLocalX: number;
  deckLocalZ: number;
  wheelMeshes: THREE.Mesh[];
}

const EXCLUDED_CAPTURE_TYPES = new Set<BlockType>([
  'grass',
  'dirt',
  'stone',
  'sand',
  'water',
  'lava',
  'acid',
  'fire',
]);

const FACING_YAW: Record<BlockFacing, number> = {
  n: 0,
  e: -Math.PI / 2,
  s: Math.PI,
  w: Math.PI / 2,
};

const FACING_DIR: Record<BlockFacing, { dx: number; dz: number }> = {
  n: { dx: 0, dz: -1 },
  s: { dx: 0, dz: 1 },
  e: { dx: 1, dz: 0 },
  w: { dx: -1, dz: 0 },
};

function createPartGeometry(shape: BlockShape): THREE.BufferGeometry {
  if (shape === 'slab') {
    const g = new THREE.BoxGeometry(1, 0.5, 1);
    g.translate(0, -0.25, 0);
    return g;
  }
  if (shape === 'pillar') return new THREE.BoxGeometry(0.46, 1, 0.46);
  if (shape === 'cylinder') return new THREE.CylinderGeometry(0.46, 0.46, 1, 14);
  if (shape === 'cone') return new THREE.ConeGeometry(0.5, 1, 14);
  if (shape === 'sphere') return new THREE.SphereGeometry(0.48, 12, 10);
  if (shape === 'wedge') {
    const s = new THREE.Shape();
    s.moveTo(-0.5, -0.5);
    s.lineTo(0.5, -0.5);
    s.lineTo(0.5, 0.5);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, steps: 1 });
    g.translate(0, 0, -0.5);
    g.rotateY(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
  }
  return new THREE.BoxGeometry(1, 1, 1);
}

function buildPresetShipBlocks(length = 9): SerializedContraptionBlock[] {
  const blocks: SerializedContraptionBlock[] = [];
  const halfLen = Math.max(3, Math.min(7, Math.floor(length / 2)));
  const add = (
    lx: number,
    ly: number,
    lz: number,
    type: BlockType,
    shape: BlockShape = 'cube',
    facing: BlockFacing = 'n'
  ) => {
    blocks.push({ lx, ly, lz, type, shape, facing });
  };

  // Hull keel & deck (facing -Z = bow/front)
  for (let z = -halfLen; z <= halfLen; z++) {
    const isBow = z === -halfLen;
    const isStern = z === halfLen;
    const width = isBow ? 0 : isStern ? 1 : 2;
    for (let x = -width; x <= width; x++) {
      add(x, 0, z, isBow ? 'dark_oak' : 'oak_log', isBow ? 'wedge' : 'cube', 'n');
      add(x, 1, z, 'oak_planks', 'slab', 'n');
      // Perimeter bulwark rails
      if (Math.abs(x) === width && z > -halfLen && z < halfLen) {
        add(x, 1, z, 'dark_oak', 'slab', 'n');
      }
    }
  }
  // Stern wheelhouse / helm & lantern
  add(0, 2, halfLen - 1, 'oak_log', 'pillar', 'n');
  add(0, 3, halfLen - 1, 'gold', 'slab', 'n');
  add(-1, 2, halfLen, 'lantern', 'cube', 'n');
  add(1, 2, halfLen, 'lantern', 'cube', 'n');

  // Mast + white sail
  for (let y = 2; y <= 6; y++) {
    add(0, y, 0, 'oak_log', 'pillar', 'n');
  }
  for (let sx = -2; sx <= 2; sx++) {
    for (let sy = 4; sy <= 5; sy++) {
      if (sx === 0) continue;
      add(sx, sy, 0, 'wool_white', 'cube', 'n');
    }
  }
  add(0, 7, 0, 'wool_red', 'cone', 'n');
  return blocks;
}

function buildPresetTrainBlocks(length = 11): SerializedContraptionBlock[] {
  const blocks: SerializedContraptionBlock[] = [];
  const halfLen = Math.max(4, Math.min(8, Math.floor(length / 2)));
  const add = (
    lx: number,
    ly: number,
    lz: number,
    type: BlockType,
    shape: BlockShape = 'cube',
    facing: BlockFacing = 'n'
  ) => {
    blocks.push({ lx, ly, lz, type, shape, facing });
  };

  // Undercarriage & wheels along Z (-Z is front cowcatcher)
  for (let z = -halfLen; z <= halfLen; z++) {
    add(0, 0, z, 'black_concrete', 'slab', 'n');
    if (z === -halfLen + 1 || z === -1 || z === 2 || z === halfLen - 1) {
      add(-1, 0, z, 'iron', 'cylinder', 'e');
      add(1, 0, z, 'iron', 'cylinder', 'e');
    }
    // Passenger/walkable deck behind cab
    if (z >= 1) {
      for (let x = -1; x <= 1; x++) {
        add(x, 1, z, 'oak_planks', 'cube', 'n');
      }
      if (z < halfLen) {
        add(-1, 2, z, 'carpet_crimson', 'slab', 'n');
        add(1, 2, z, 'carpet_crimson', 'slab', 'n');
      }
    }
  }

  // Locomotive cowcatcher, boiler & cab (-halfLen..0)
  add(0, 1, -halfLen, 'iron', 'wedge', 'n');
  for (let z = -halfLen + 1; z <= -2; z++) {
    add(0, 1, z, 'slate', 'cylinder', 'n');
    add(0, 2, z, 'black_concrete', 'cylinder', 'n');
  }
  add(0, 2, -halfLen + 1, 'glowstone', 'sphere', 'n'); // Headlamp
  add(0, 3, -halfLen + 2, 'iron', 'cylinder', 'n'); // Smokestack
  // Cab
  for (let x = -1; x <= 1; x++) {
    add(x, 1, -1, 'brick', 'cube', 'n');
    add(x, 1, 0, 'brick', 'cube', 'n');
    add(x, 3, -1, 'slate', 'slab', 'n');
    add(x, 3, 0, 'slate', 'slab', 'n');
  }
  add(-1, 2, -1, 'glass', 'cube', 'n');
  add(1, 2, -1, 'glass', 'cube', 'n');
  add(0, 2, -1, 'lantern', 'cube', 'n');
  return blocks;
}

function buildPresetBridgeBlocks(length = 9): SerializedContraptionBlock[] {
  const blocks: SerializedContraptionBlock[] = [];
  const len = Math.max(4, Math.min(18, length));
  for (let z = 0; z < len; z++) {
    for (let x = -1; x <= 1; x++) {
      blocks.push({
        lx: x,
        ly: 0,
        lz: -z,
        type: Math.abs(x) === 1 ? 'dark_oak' : 'oak_planks',
        shape: 'cube',
        facing: 'n',
      });
    }
    if (z % 3 === 0) {
      blocks.push({ lx: -1, ly: 1, lz: -z, type: 'lantern', shape: 'pillar', facing: 'n' });
      blocks.push({ lx: 1, ly: 1, lz: -z, type: 'lantern', shape: 'pillar', facing: 'n' });
    }
  }
  return blocks;
}

function buildPresetElevatorBlocks(): SerializedContraptionBlock[] {
  const blocks: SerializedContraptionBlock[] = [];
  const add = (
    lx: number,
    ly: number,
    lz: number,
    type: BlockType,
    shape: BlockShape = 'cube',
    facing: BlockFacing = 'n'
  ) => {
    blocks.push({ lx, ly, lz, type, shape, facing });
  };
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) {
      add(x, 0, z, x === 0 && z === 0 ? 'quartz_tile' : 'iron', 'slab', 'n');
      if (Math.abs(x) === 1 && Math.abs(z) === 1) {
        add(x, 1, z, 'slate', 'pillar', 'n');
        add(x, 2, z, 'slate', 'pillar', 'n');
        add(x, 3, z, 'iron', 'pillar', 'n');
      }
    }
  }
  // Translucent neon overhead canopy
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) {
      add(x, 3, z, x === 0 && z === 0 ? 'led_panel' : 'glass', 'slab', 'n');
    }
  }
  return blocks;
}

export class ContraptionManager {
  public readonly root = new THREE.Group();
  public readonly items: VoxelContraption[] = [];
  private readonly sharedGeos = new Map<BlockShape, THREE.BufferGeometry>();

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  private getGeo(shape: BlockShape): THREE.BufferGeometry {
    let g = this.sharedGeos.get(shape);
    if (!g) {
      g = createPartGeometry(shape);
      this.sharedGeos.set(shape, g);
    }
    return g;
  }

  public createContraption(
    params: {
      id?: string;
      name?: string;
      kind: ContraptionKind;
      x: number;
      y?: number;
      z: number;
      facing?: BlockFacing;
      floors?: number;
      length?: number;
      captureExisting?: boolean;
      blocks?: SerializedContraptionBlock[];
      heading?: number;
      progress?: number;
      targetProgress?: number;
      currentFloor?: number;
      floorHeights?: number[];
      active?: boolean;
      homeX?: number;
      homeY?: number;
      homeZ?: number;
    },
    world: VoxelWorld
  ): VoxelContraption {
    const facing: BlockFacing = params.facing ?? 'n';
    let heading = params.heading ?? FACING_YAW[facing];
    let originX = params.x;
    let originY = params.y;
    let originZ = params.z;
    let blocks: SerializedContraptionBlock[] = [];

    if (Array.isArray(params.blocks) && params.blocks.length > 0) {
      blocks = params.blocks.map((b) => ({ ...b }));
    } else if (params.captureExisting) {
      const captured = this.captureBlocksFromWorld(world, params.x, params.y, params.z);
      if (captured) {
        blocks = captured.blocks;
        originX = captured.cx;
        originY = captured.baseY;
        originZ = captured.cz;
        heading = params.heading ?? 0;
      }
    }

    if (blocks.length === 0) {
      if (params.kind === 'ship') {
        blocks = buildPresetShipBlocks(params.length ?? 9);
      } else if (params.kind === 'train') {
        blocks = buildPresetTrainBlocks(params.length ?? 11);
      } else if (params.kind === 'bridge') {
        blocks = buildPresetBridgeBlocks(params.length ?? 9);
      } else {
        blocks = buildPresetElevatorBlocks();
      }
    }

    const surfY = world.getSurfaceY(Math.round(originX), Math.round(originZ));
    if (originY === undefined) {
      if (params.kind === 'ship') {
        originY = Math.max(WORLD_WATER_Y + 0.2, surfY + 0.6);
      } else {
        originY = surfY + 1;
      }
    }

    const id = params.id ?? `contraption-${Date.now()}-${this.items.length}`;
    const defaultName =
      params.kind === 'ship'
        ? 'Voxel Cruiser'
        : params.kind === 'train'
        ? 'Steam Express'
        : params.kind === 'bridge'
        ? 'Drawbridge'
        : 'Sky Elevator';
    const name = (params.name?.trim() || defaultName).slice(0, 40);

    const floorCount = Math.max(2, Math.min(8, params.floors ?? 4));
    const floorHeights =
      Array.isArray(params.floorHeights) && params.floorHeights.length >= 2
        ? [...params.floorHeights]
        : params.kind === 'elevator'
        ? Array.from({ length: floorCount }, (_, i) => originY! + i * 4)
        : [originY];

    const span =
      params.length ??
      Math.max(
        4,
        blocks.reduce((acc, b) => Math.max(acc, Math.abs(b.lz) + 1), 4)
      );

    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    group.position.set(originX, originY, originZ);
    group.rotation.y = heading;

    const colliders: ContraptionCollider[] = [];
    const wheelMeshes: THREE.Mesh[] = [];

    // Placeholder; materials are attached via attachMaterials() right after creation or lazy lookup
    const placeholderMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.65 });
    for (const blk of blocks) {
      const geo = this.getGeo(blk.shape);
      const mesh = new THREE.Mesh(geo, placeholderMat);
      mesh.position.set(blk.lx, blk.ly, blk.lz);
      mesh.rotation.y = FACING_YAW[blk.facing ?? 'n'];
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.contraptionId = id;
      mesh.userData.blockType = blk.type;
      if (blk.shape === 'cylinder' && blk.ly === 0 && (blk.type === 'iron' || blk.type === 'black_concrete')) {
        wheelMeshes.push(mesh);
      }
      group.add(mesh);
    }
    placeholderMat.dispose();

    // Compute local walkable deck top
    let maxWalkY = 1.5;
    let sumX = 0;
    let sumZ = 0;
    let deckCount = 0;
    for (const blk of blocks) {
      const top = blk.ly + (blk.shape === 'slab' ? 0.0 : 0.5);
      if (blk.ly <= 1 && BLOCK_CATALOG[blk.type]?.solid) {
        if (top > maxWalkY || deckCount === 0) maxWalkY = top;
        sumX += blk.lx;
        sumZ += blk.lz;
        deckCount++;
      }
    }

    this.root.add(group);
    const contraption: VoxelContraption = {
      id,
      name,
      kind: params.kind,
      group,
      blocks,
      colliders,
      homeX: params.homeX ?? originX,
      homeY: params.homeY ?? originY,
      homeZ: params.homeZ ?? originZ,
      x: originX,
      y: originY,
      z: originZ,
      prevX: originX,
      prevY: originY,
      prevZ: originZ,
      deltaX: 0,
      deltaY: 0,
      deltaZ: 0,
      heading,
      facing,
      speed: 0,
      progress: params.progress ?? (params.kind === 'bridge' ? 1 : 0),
      targetProgress: params.targetProgress ?? (params.kind === 'bridge' ? 1 : 0),
      currentFloor: params.currentFloor ?? 0,
      floorHeights,
      span,
      active: params.active ?? false,
      autopilotTarget: null,
      topLocalY: maxWalkY,
      deckLocalX: deckCount > 0 ? sumX / deckCount : 0,
      deckLocalZ: deckCount > 0 ? sumZ / deckCount : 0,
      wheelMeshes,
    };

    if (params.kind === 'bridge') {
      this.applyBridgePose(contraption);
    }
    this.rebuildColliders(contraption);
    this.items.push(contraption);
    if (this.items.length > 20) {
      const oldest = this.items.shift();
      if (oldest) this.disposeContraption(oldest);
    }

    world.registerLandmark(name, Math.round(originX), Math.round(originY), Math.round(originZ), params.kind);
    return contraption;
  }

  public bindMaterials(materialSet: BlockMaterialSet) {
    for (const c of this.items) {
      for (const child of c.group.children) {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          const bt = m.userData.blockType as BlockType | undefined;
          if (bt && materialSet.materials[bt]) {
            m.material = materialSet.materials[bt];
          }
        }
      }
    }
  }

  private captureBlocksFromWorld(
    world: VoxelWorld,
    sx: number,
    sy: number | undefined,
    sz: number
  ): { blocks: SerializedContraptionBlock[]; cx: number; baseY: number; cz: number } | null {
    let seedY = sy ?? world.getSurfaceY(Math.round(sx), Math.round(sz));
    const rx = Math.round(sx);
    const rz = Math.round(sz);
    if (!world.getBlock(rx, seedY, rz) || EXCLUDED_CAPTURE_TYPES.has(world.getBlock(rx, seedY, rz)!.type)) {
      let found: number | null = null;
      for (let y = Math.min(WORLD_MAX_Y, seedY + 4); y >= Math.max(2, seedY - 4); y--) {
        const b = world.getBlock(rx, y, rz);
        if (b && !EXCLUDED_CAPTURE_TYPES.has(b.type)) {
          found = y;
          break;
        }
      }
      if (found === null) return null;
      seedY = found;
    }

    const dirs6: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const visited = new Set<string>([`${rx},${seedY},${rz}`]);
    const queue: Array<[number, number, number]> = [[rx, seedY, rz]];
    const raw: Array<{ x: number; y: number; z: number; type: BlockType; shape: BlockShape; facing: BlockFacing }> = [];

    while (queue.length > 0 && raw.length < 180) {
      const [bx, by, bz] = queue.shift()!;
      const b = world.getBlock(bx, by, bz);
      if (!b || by <= 0 || EXCLUDED_CAPTURE_TYPES.has(b.type)) continue;
      raw.push({
        x: b.x,
        y: b.y,
        z: b.z,
        type: b.type,
        shape: b.shape,
        facing: b.facing ?? 'n',
      });
      for (const [dx, dy, dz] of dirs6) {
        const nx = bx + dx;
        const ny = by + dy;
        const nz = bz + dz;
        const k = `${nx},${ny},${nz}`;
        if (visited.has(k) || ny <= 0 || ny > WORLD_MAX_Y) continue;
        visited.add(k);
        if (Math.abs(nx - rx) > 12 || Math.abs(nz - rz) > 12 || Math.abs(ny - seedY) > 12) continue;
        const nb = world.getBlock(nx, ny, nz);
        if (nb && !EXCLUDED_CAPTURE_TYPES.has(nb.type)) {
          queue.push([nx, ny, nz]);
        }
      }
    }

    if (raw.length < 2) return null;

    let sumX = 0;
    let sumZ = 0;
    let minY = Infinity;
    for (const b of raw) {
      sumX += b.x;
      sumZ += b.z;
      if (b.y < minY) minY = b.y;
      world.removeBlock(b.x, b.y, b.z);
    }
    world.syncMeshes();

    const cx = Math.round(sumX / raw.length);
    const cz = Math.round(sumZ / raw.length);
    const blocks: SerializedContraptionBlock[] = raw.map((b) => ({
      lx: b.x - cx,
      ly: b.y - minY,
      lz: b.z - cz,
      type: b.type,
      shape: b.shape,
      facing: b.facing,
    }));
    return { blocks, cx, baseY: minY, cz };
  }

  private applyBridgePose(c: VoxelContraption) {
    const dir = FACING_DIR[c.facing];
    const retractDist = Math.max(3, c.span - 1);
    const offset = (1 - c.progress) * -retractDist;
    c.group.position.set(c.homeX + dir.dx * offset, c.homeY, c.homeZ + dir.dz * offset);
  }

  public rebuildColliders(c: VoxelContraption) {
    c.colliders.length = 0;
    const cosY = Math.cos(c.heading);
    const sinY = Math.sin(c.heading);
    const gx = c.group.position.x;
    const gy = c.group.position.y;
    const gz = c.group.position.z;

    for (const blk of c.blocks) {
      if (!BLOCK_CATALOG[blk.type]?.solid) continue;
      const wx = gx + blk.lx * cosY + blk.lz * sinY;
      const wz = gz - blk.lx * sinY + blk.lz * cosY;
      const wy = gy + blk.ly;
      const topH = blk.shape === 'slab' ? 0.0 : 0.5;
      const halfXZ = 0.49;
      c.colliders.push({
        minX: wx - halfXZ,
        maxX: wx + halfXZ,
        minY: wy - 0.5,
        maxY: wy + topH,
        minZ: wz - halfXZ,
        maxZ: wz + halfXZ,
      });
    }
  }

  public control(
    targetName: string | undefined,
    action: ContraptionControlAction,
    opts?: { floor?: number; x?: number; z?: number; nearX?: number; nearZ?: number }
  ): string | null {
    const c = this.findContraption(targetName, opts?.nearX, opts?.nearZ);
    if (!c) return null;

    if (c.kind === 'elevator') {
      const maxIdx = c.floorHeights.length - 1;
      if (action === 'next_floor') {
        c.currentFloor = c.currentFloor >= maxIdx ? 0 : c.currentFloor + 1;
      } else if (action === 'prev_floor') {
        c.currentFloor = c.currentFloor <= 0 ? maxIdx : c.currentFloor - 1;
      } else if (action === 'set_floor' && opts?.floor !== undefined) {
        c.currentFloor = Math.max(0, Math.min(maxIdx, Math.round(opts.floor) - 1));
      } else if (action === 'extend') {
        c.currentFloor = maxIdx;
      } else if (action === 'retract' || action === 'dock') {
        c.currentFloor = 0;
      } else {
        c.currentFloor = c.currentFloor >= maxIdx ? 0 : c.currentFloor + 1;
      }
      c.active = true;
      return `${c.name}: Moving to Floor ${c.currentFloor + 1}/${c.floorHeights.length}`;
    }

    if (c.kind === 'bridge') {
      if (action === 'extend') c.targetProgress = 1;
      else if (action === 'retract') c.targetProgress = 0;
      else c.targetProgress = c.targetProgress > 0.5 ? 0 : 1;
      c.active = true;
      return `${c.name}: ${c.targetProgress > 0.5 ? 'Extending' : 'Retracting'}`;
    }

    // Ship or Train
    if (action === 'stop') {
      c.autopilotTarget = null;
      c.speed = 0;
      c.active = false;
      return `${c.name}: Stopped`;
    }
    if (action === 'dock') {
      c.autopilotTarget = { x: c.homeX, z: c.homeZ };
      c.active = true;
      return `${c.name}: Returning to dock (${Math.round(c.homeX)}, ${Math.round(c.homeZ)})`;
    }
    if (action === 'move_to' && opts?.x !== undefined && opts?.z !== undefined) {
      c.autopilotTarget = {
        x: THREE.MathUtils.clamp(opts.x, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4),
        z: THREE.MathUtils.clamp(opts.z, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4),
      };
      c.active = true;
      return `${c.name}: Navigating to (${Math.round(c.autopilotTarget.x)}, ${Math.round(c.autopilotTarget.z)})`;
    }
    if (action === 'toggle' || action === 'extend') {
      c.active = !c.active;
      if (!c.active) {
        c.autopilotTarget = null;
        c.speed = 0;
      }
      return `${c.name}: ${c.active ? 'Cruising' : 'Anchored'}`;
    }
    return `${c.name}: Updated`;
  }

  public stepPilotInput(
    c: VoxelContraption,
    throttle: number,
    steerInput: number,
    dt: number,
    world: VoxelWorld
  ) {
    if (c.kind !== 'ship' && c.kind !== 'train') return;
    c.autopilotTarget = null;
    const maxSpeed = c.kind === 'train' ? 15 : 13;
    if (Math.abs(throttle) > 0.05) {
      c.speed = THREE.MathUtils.clamp(c.speed + throttle * 16 * dt, -6, maxSpeed);
      c.active = true;
    } else {
      c.speed = THREE.MathUtils.damp(c.speed, 0, 3.6, dt);
    }
    const turnScale = c.kind === 'train' ? 1.15 : 1.45;
    const speedRatio = Math.min(1, Math.abs(c.speed) / 3.5);
    const dirSign = c.speed >= -0.2 ? 1 : -1;
    c.heading += steerInput * dirSign * turnScale * (0.3 + 0.7 * speedRatio) * dt;
    this.advanceCraftKinematics(c, dt, world);
  }

  private advanceCraftKinematics(c: VoxelContraption, dt: number, world: VoxelWorld) {
    const fwdX = -Math.sin(c.heading);
    const fwdZ = -Math.cos(c.heading);
    const nextX = THREE.MathUtils.clamp(
      c.group.position.x + fwdX * c.speed * dt,
      WORLD_MIN_XZ + 4,
      WORLD_MAX_XZ - 4
    );
    const nextZ = THREE.MathUtils.clamp(
      c.group.position.z + fwdZ * c.speed * dt,
      WORLD_MIN_XZ + 4,
      WORLD_MAX_XZ - 4
    );

    if (c.kind === 'ship') {
      const surfY = world.getSurfaceY(Math.round(nextX), Math.round(nextZ));
      const hasWater =
        world.getBlock(Math.round(nextX), WORLD_WATER_Y, Math.round(nextZ))?.type === 'water' ||
        surfY <= WORLD_WATER_Y;
      if (hasWater) {
        c.group.position.x = nextX;
        c.group.position.z = nextZ;
        c.group.position.y = THREE.MathUtils.damp(c.group.position.y, WORLD_WATER_Y + 0.25, 6, dt);
      } else {
        c.speed *= -0.25;
      }
    } else {
      const surfY = world.getSurfaceY(Math.round(nextX), Math.round(nextZ));
      const dy = surfY + 1 - c.group.position.y;
      if (dy <= 1.65) {
        c.group.position.x = nextX;
        c.group.position.z = nextZ;
        c.group.position.y = THREE.MathUtils.damp(c.group.position.y, surfY + 1, 10, dt);
      } else {
        c.speed *= 0.2;
      }
    }
    c.group.rotation.y = c.heading;
    for (const w of c.wheelMeshes) {
      w.rotation.x -= c.speed * dt * 2.0;
    }
  }

  public update(dt: number, elapsed: number, world: VoxelWorld, pilotedId?: string | null) {
    for (const c of this.items) {
      c.prevX = c.group.position.x;
      c.prevY = c.group.position.y;
      c.prevZ = c.group.position.z;

      if (c.kind === 'elevator') {
        const targetY = c.floorHeights[c.currentFloor] ?? c.homeY;
        const diff = targetY - c.group.position.y;
        if (Math.abs(diff) > 0.02) {
          const step = Math.sign(diff) * Math.min(Math.abs(diff), 4.6 * dt);
          c.group.position.y += step;
        } else {
          c.group.position.y = targetY;
          c.active = false;
        }
      } else if (c.kind === 'bridge') {
        const diff = c.targetProgress - c.progress;
        if (Math.abs(diff) > 0.004) {
          c.progress += Math.sign(diff) * Math.min(Math.abs(diff), 0.45 * dt);
          this.applyBridgePose(c);
        } else {
          c.progress = c.targetProgress;
          this.applyBridgePose(c);
          c.active = false;
        }
      } else if (c.id !== pilotedId) {
        if (c.autopilotTarget) {
          const dx = c.autopilotTarget.x - c.group.position.x;
          const dz = c.autopilotTarget.z - c.group.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 2.2) {
            c.autopilotTarget = null;
            c.speed = 0;
            c.active = false;
          } else {
            const desiredHeading = Math.atan2(-dx, -dz);
            let angleDiff = ((desiredHeading - c.heading + Math.PI) % (Math.PI * 2)) - Math.PI;
            if (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
            c.heading += Math.sign(angleDiff) * Math.min(Math.abs(angleDiff), 1.6 * dt);
            c.speed = THREE.MathUtils.damp(c.speed, c.kind === 'train' ? 9.5 : 8.5, 4, dt);
          }
        } else if (c.active) {
          c.speed = THREE.MathUtils.damp(c.speed, c.kind === 'train' ? 7.5 : 6.5, 3, dt);
        } else {
          c.speed = THREE.MathUtils.damp(c.speed, 0, 4, dt);
        }

        if (Math.abs(c.speed) > 0.04) {
          this.advanceCraftKinematics(c, dt, world);
        } else if (c.kind === 'ship') {
          // Gentle ocean bob on moored ships
          c.group.rotation.z = Math.sin(elapsed * 1.4) * 0.025;
        }
      }

      c.deltaX = c.group.position.x - c.prevX;
      c.deltaY = c.group.position.y - c.prevY;
      c.deltaZ = c.group.position.z - c.prevZ;
      c.x = c.group.position.x;
      c.y = c.group.position.y;
      c.z = c.group.position.z;

      if (Math.abs(c.deltaX) > 1e-5 || Math.abs(c.deltaY) > 1e-5 || Math.abs(c.deltaZ) > 1e-5) {
        this.rebuildColliders(c);
      }
    }
  }

  public getPassengerDelta(
    px: number,
    py: number,
    pz: number,
    radius = 0.3
  ): { contraption: VoxelContraption; dx: number; dy: number; dz: number } | null {
    for (const c of this.items) {
      if (Math.abs(c.deltaX) < 1e-5 && Math.abs(c.deltaY) < 1e-5 && Math.abs(c.deltaZ) < 1e-5) {
        continue;
      }
      for (const box of c.colliders) {
        if (
          px + radius > box.minX - 0.15 &&
          px - radius < box.maxX + 0.15 &&
          pz + radius > box.minZ - 0.15 &&
          pz - radius < box.maxZ + 0.15 &&
          Math.abs(py - box.maxY) <= 0.65
        ) {
          return { contraption: c, dx: c.deltaX, dy: c.deltaY, dz: c.deltaZ };
        }
      }
    }
    return null;
  }

  public collidesWithCapsule(
    px: number,
    py: number,
    pz: number,
    radius = 0.28,
    height = 1.75,
    ignoreId?: string
  ): boolean {
    if (this.items.length === 0) return false;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinY = py + 0.05;
    const pMaxY = py + height - 0.05;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const c of this.items) {
      if (ignoreId && c.id === ignoreId) continue;
      for (const box of c.colliders) {
        if (
          pMaxX > box.minX &&
          pMinX < box.maxX &&
          pMaxY > box.minY &&
          pMinY < box.maxY &&
          pMaxZ > box.minZ &&
          pMinZ < box.maxZ
        ) {
          return true;
        }
      }
    }
    return false;
  }

  public getHighestSurfaceY(
    px: number,
    minY: number,
    maxY: number,
    pz: number,
    radius = 0.28,
    ignoreId?: string
  ): number | null {
    if (this.items.length === 0) return null;
    let best: number | null = null;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const c of this.items) {
      if (ignoreId && c.id === ignoreId) continue;
      for (const box of c.colliders) {
        if (
          pMaxX > box.minX &&
          pMinX < box.maxX &&
          pMaxZ > box.minZ &&
          pMinZ < box.maxZ &&
          box.maxY >= minY - 0.1 &&
          box.maxY <= maxY + 0.55
        ) {
          if (best === null || box.maxY > best) {
            best = box.maxY;
          }
        }
      }
    }
    return best;
  }

  public findContraption(
    targetName?: string,
    nearX?: number,
    nearZ?: number
  ): VoxelContraption | null {
    if (this.items.length === 0) return null;
    if (targetName && targetName.trim()) {
      const q = targetName.trim().toLowerCase();
      const exact = this.items.find((c) => c.name.toLowerCase() === q);
      if (exact) return exact;
      const partial = this.items.find(
        (c) => c.name.toLowerCase().includes(q) || c.kind.toLowerCase().includes(q)
      );
      if (partial) return partial;
    }
    if (nearX !== undefined && nearZ !== undefined) {
      let best: VoxelContraption | null = null;
      let bestDist = Infinity;
      for (const c of this.items) {
        const d = Math.hypot(c.x - nearX, c.z - nearZ);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      return best;
    }
    return this.items[this.items.length - 1];
  }

  public findNearestWithin(
    px: number,
    py: number,
    pz: number,
    maxDist = 5.5
  ): VoxelContraption | null {
    let best: VoxelContraption | null = null;
    let bestD = Infinity;
    for (const c of this.items) {
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d <= maxDist && Math.abs(c.y - py) <= 4.5 && d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  public getRaycastTargets(): THREE.Object3D[] {
    return this.root.children;
  }

  public getSummary(): string {
    if (this.items.length === 0) return '';
    return this.items
      .slice(-8)
      .map((c) => {
        const stateTag =
          c.kind === 'elevator'
            ? `F${c.currentFloor + 1}/${c.floorHeights.length}`
            : c.kind === 'bridge'
            ? c.targetProgress > 0.5
              ? 'EXT'
              : 'RET'
            : c.active
            ? 'MOVING'
            : 'DOCKED';
        return `${c.name}[${c.kind}:${stateTag}]@(${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.z)})`;
      })
      .join(', ');
  }

  public exportAll(): SerializedContraption[] {
    return this.items.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      x: c.x,
      y: c.y,
      z: c.z,
      homeX: c.homeX,
      homeY: c.homeY,
      homeZ: c.homeZ,
      heading: c.heading,
      facing: c.facing,
      progress: c.progress,
      targetProgress: c.targetProgress,
      currentFloor: c.currentFloor,
      floorHeights: [...c.floorHeights],
      span: c.span,
      active: c.active,
      blocks: c.blocks.map((b) => ({ ...b })),
    }));
  }

  public importAll(
    list: SerializedContraption[] | undefined,
    world: VoxelWorld,
    materialSet: BlockMaterialSet
  ) {
    this.clearAll();
    if (!Array.isArray(list)) return;
    for (const item of list) {
      this.createContraption(item, world);
    }
    this.bindMaterials(materialSet);
  }

  private disposeContraption(c: VoxelContraption) {
    this.root.remove(c.group);
  }

  public clearAll() {
    while (this.items.length > 0) {
      const c = this.items.pop();
      if (c) this.disposeContraption(c);
    }
  }

  public dispose() {
    this.clearAll();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedGeos.clear();
  }
}
