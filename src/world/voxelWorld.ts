import * as THREE from 'three';
import {
  BLOCK_CATALOG,
  BLOCK_TYPES,
  WORLD_BASE_SURFACE_Y,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  WORLD_WATER_Y,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type SerializedVoxelDiff,
  type StructureMemoryEntry,
  type WorldPreset,
} from '../types/game';
import type { BlockMaterialSet } from './textures';

export interface VoxelEntry {
  x: number;
  y: number;
  z: number;
  type: BlockType;
  shape: BlockShape;
  facing?: BlockFacing;
  byAI?: boolean;
  powered?: boolean;
}

export interface UndoRecord {
  x: number;
  y: number;
  z: number;
  prevType: BlockType | null;
  prevShape?: BlockShape;
  prevFacing?: BlockFacing;
}

export interface WorldLandmark {
  name: string;
  x: number;
  y: number;
  z: number;
  summary: string;
}

const MAX_FLORA = 5800;

function getMaxInstances(type: BlockType, shape: BlockShape): number {
  if (shape !== 'cube') return 32000;
  if (type === 'stone') return 240000;
  if (type === 'grass') return 185000;
  if (type === 'dirt') return 145000;
  if (type === 'sand' || type === 'leaves') return 95000;
  if (type === 'water') return 90000;
  if (type === 'slate' || type === 'obsidian' || type === 'terracotta' || type === 'wool_white') return 70000;
  if (BLOCK_CATALOG[type]?.redstone) return 28000;
  return 80000;
}

export function coordKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function createWedgeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.5);
  s.lineTo(0.5, -0.5);
  s.lineTo(0.5, 0.5);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -0.5);
  geo.rotateY(-Math.PI / 2); // High side at +Z, sloping down toward -Z (facing 'n')
  geo.computeVertexNormals();
  return geo;
}

function facingToYaw(facing?: BlockFacing): number {
  switch (facing) {
    case 'e':
      return -Math.PI / 2;
    case 's':
      return Math.PI;
    case 'w':
      return Math.PI / 2;
    case 'n':
    default:
      return 0;
  }
}

const GRID_SPAN_XZ = WORLD_MAX_XZ - WORLD_MIN_XZ + 1;
const GRID_SPAN_Y = WORLD_MAX_Y + 1;
const GRID_TOTAL = GRID_SPAN_XZ * GRID_SPAN_Y * GRID_SPAN_XZ;

function inWorldBounds(x: number, y: number, z: number): boolean {
  return (
    x >= WORLD_MIN_XZ &&
    x <= WORLD_MAX_XZ &&
    z >= WORLD_MIN_XZ &&
    z <= WORLD_MAX_XZ &&
    y >= 0 &&
    y <= WORLD_MAX_Y
  );
}

function gridIndex(x: number, y: number, z: number): number {
  return ((x - WORLD_MIN_XZ) * GRID_SPAN_XZ + (z - WORLD_MIN_XZ)) * GRID_SPAN_Y + y;
}

function colIndex(x: number, z: number): number {
  return (x - WORLD_MIN_XZ) * GRID_SPAN_XZ + (z - WORLD_MIN_XZ);
}

function hash3D(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function idxToCoords(idx: number): [number, number, number] {
  const y = idx % GRID_SPAN_Y;
  const xz = (idx - y) / GRID_SPAN_Y;
  const zOff = xz % GRID_SPAN_XZ;
  const xOff = (xz - zOff) / GRID_SPAN_XZ;
  return [xOff + WORLD_MIN_XZ, y, zOff + WORLD_MIN_XZ];
}

function intersectRayAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): { t: number; nx: number; ny: number; nz: number } | null {
  let tMin = 0;
  let tMax = Infinity;
  let hitNx = 0;
  let hitNy = 0;
  let hitNz = 0;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = n;
      hitNy = 0;
      hitNz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = 0;
      hitNy = n;
      hitNz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = 0;
      hitNy = 0;
      hitNz = n;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  return { t: tMin, nx: hitNx, ny: hitNy, nz: hitNz };
}

function getEntryAABB(e: VoxelEntry): [number, number, number, number, number, number] {
  const { x, y, z } = e;
  if (e.shape === 'slab') {
    return [x - 0.5, y - 0.5, z - 0.5, x + 0.5, y, z + 0.5];
  }
  if (e.shape === 'pillar') {
    return [x - 0.23, y - 0.5, z - 0.23, x + 0.23, y + 0.5, z + 0.23];
  }
  if (e.shape === 'cube') {
    if (e.type === 'redstone_wire') {
      return [x - 0.5, y - 0.5, z - 0.5, x + 0.5, y - 0.4, z + 0.5];
    }
    if (e.type === 'redstone_plate') {
      return [x - 0.38, y - 0.5, z - 0.38, x + 0.38, y - 0.34, z + 0.38];
    }
    if (e.type === 'redstone_repeater') {
      return [x - 0.46, y - 0.5, z - 0.46, x + 0.46, y - 0.24, z + 0.46];
    }
    if (e.type === 'redstone_torch') {
      return [x - 0.14, y - 0.5, z - 0.14, x + 0.14, y + 0.24, z + 0.14];
    }
    if (e.type === 'redstone_button') {
      return [x - 0.24, y - 0.5, z - 0.24, x + 0.24, y - 0.2, z + 0.24];
    }
    if (e.type === 'redstone_lever') {
      return [x - 0.28, y - 0.5, z - 0.28, x + 0.28, y - 0.12, z + 0.28];
    }
    if (e.type === 'fire') {
      return [x - 0.36, y - 0.5, z - 0.36, x + 0.36, y + 0.28, z + 0.36];
    }
    if (e.type === 'iron_door') {
      const f = e.facing ?? 'n';
      const isEW = f === 'e' || f === 'w';
      if (!e.powered) {
        return isEW
          ? [x - 0.14, y - 0.5, z - 0.49, x + 0.14, y + 0.5, z + 0.49]
          : [x - 0.49, y - 0.5, z - 0.14, x + 0.49, y + 0.5, z + 0.14];
      }
      // Open door swung 90 deg against hinge jamb
      const baseYaw = facingToYaw(f);
      const cosY = Math.cos(baseYaw);
      const sinY = Math.sin(baseYaw);
      const offX = -0.38 * cosY + -0.38 * sinY;
      const offZ = 0.38 * sinY + -0.38 * cosY;
      return isEW
        ? [x + offX - 0.49, y - 0.5, z + offZ - 0.14, x + offX + 0.49, y + 0.5, z + offZ + 0.14]
        : [x + offX - 0.14, y - 0.5, z + offZ - 0.49, x + offX + 0.14, y + 0.5, z + offZ + 0.49];
    }
  }
  return [x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + 0.5, z + 0.5];
}

export class VoxelWorld {
  public readonly group = new THREE.Group();
  public readonly meshes = new Map<string, THREE.InstancedMesh>();
  public readonly meshArray: THREE.InstancedMesh[] = [];
  private readonly instanceToKey = new Map<string, string[]>();
  private readonly blocks = new Map<number, VoxelEntry>();
  private readonly bucketEntries = new Map<string, Map<number, VoxelEntry>>();
  private readonly aiEntries = new Map<number, VoxelEntry>();
  private readonly solidGrid = new Uint8Array(GRID_TOTAL);
  private readonly opaqueGrid = new Uint8Array(GRID_TOTAL);
  private readonly undergroundTopY = new Uint8Array(GRID_SPAN_XZ * GRID_SPAN_XZ);
  private readonly carvedUnderground = new Set<number>();
  private readonly redstoneKeys = new Set<number>();
  private readonly lightSourceKeys = new Set<number>();
  private readonly dirtyBuckets = new Set<string>();
  private readonly materialSet: BlockMaterialSet;

  private readonly shapeGeos: Record<BlockShape, THREE.BufferGeometry>;
  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyEuler = new THREE.Euler();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3(1, 1, 1);
  private readonly dummyColor = new THREE.Color();

  public readonly undoStack: UndoRecord[][] = [];
  public readonly landmarks: WorldLandmark[] = [];
  public readonly structureMemory: StructureMemoryEntry[] = [];
  public currentPreset: WorldPreset = 'classic';
  private readonly modifiedKeys = new Set<number>();
  private isGenerating = false;

  // Lush environmental flora (wildflowers, grass tufts, lily pads)
  private readonly floraStalkGeo = new THREE.BoxGeometry(0.14, 0.34, 0.14);
  private readonly floraPetalsGeo = new THREE.BoxGeometry(0.24, 0.14, 0.24);
  private readonly lilyGeo = new THREE.BoxGeometry(0.62, 0.05, 0.62);
  private readonly floraStalkMat = new THREE.MeshStandardMaterial({
    color: '#488d31',
    roughness: 0.9,
  });
  private readonly floraPetalsMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.75,
  });
  private readonly lilyMat = new THREE.MeshStandardMaterial({
    color: '#3c8c38',
    roughness: 0.85,
  });
  private readonly floraStalkMesh: THREE.InstancedMesh;
  private readonly floraPetalsMesh: THREE.InstancedMesh;
  private readonly lilyMesh: THREE.InstancedMesh;
  private readonly floraEntries: Array<{
    x: number;
    y: number;
    z: number;
    kind: 'flower' | 'tuft' | 'lily';
    petalColor: string;
    rot: number;
    scale: number;
  }> = [];

  constructor(materialSet: BlockMaterialSet) {
    this.materialSet = materialSet;

    const slabGeo = new THREE.BoxGeometry(1, 0.5, 1);
    slabGeo.translate(0, -0.25, 0);

    this.shapeGeos = {
      cube: new THREE.BoxGeometry(1, 1, 1),
      slab: slabGeo,
      pillar: new THREE.BoxGeometry(0.46, 1, 0.46),
      cylinder: new THREE.CylinderGeometry(0.48, 0.48, 1, 14),
      wedge: createWedgeGeometry(),
      cone: new THREE.ConeGeometry(0.5, 1, 12),
      sphere: new THREE.SphereGeometry(0.48, 14, 10),
    };

    for (const type of BLOCK_TYPES) {
      this.ensureMesh(type, 'cube');
    }

    this.floraStalkMesh = new THREE.InstancedMesh(
      this.floraStalkGeo,
      this.floraStalkMat,
      MAX_FLORA
    );
    this.floraStalkMesh.frustumCulled = false;
    this.floraStalkMesh.receiveShadow = true;

    this.floraPetalsMesh = new THREE.InstancedMesh(
      this.floraPetalsGeo,
      this.floraPetalsMat,
      MAX_FLORA
    );
    this.floraPetalsMesh.frustumCulled = false;
    this.floraPetalsMesh.castShadow = true;

    this.lilyMesh = new THREE.InstancedMesh(this.lilyGeo, this.lilyMat, 180);
    this.lilyMesh.frustumCulled = false;
    this.lilyMesh.receiveShadow = true;

    this.group.add(this.floraStalkMesh, this.floraPetalsMesh, this.lilyMesh);

    this.generateInitialWorld('classic');
    this.syncMeshes();
    this.syncFlora();
  }

  private bucketKey(type: BlockType, shape: BlockShape, powered = false): string {
    const isPoweredBucket = Boolean(powered && this.materialSet.poweredMaterials[type]);
    return `${type}:${shape}:${isPoweredBucket ? '1' : '0'}`;
  }

  private getBucketMap(bKey: string): Map<number, VoxelEntry> {
    let map = this.bucketEntries.get(bKey);
    if (!map) {
      map = new Map<number, VoxelEntry>();
      this.bucketEntries.set(bKey, map);
    }
    return map;
  }

  private ensureMesh(type: BlockType, shape: BlockShape, powered = false): THREE.InstancedMesh {
    const usePowered = Boolean(powered && this.materialSet.poweredMaterials[type]);
    const key = this.bucketKey(type, shape, usePowered);
    const existing = this.meshes.get(key);
    if (existing) return existing;

    const mat = usePowered
      ? this.materialSet.poweredMaterials[type]!
      : this.materialSet.materials[type];
    const mesh = new THREE.InstancedMesh(
      this.shapeGeos[shape],
      mat,
      getMaxInstances(type, shape)
    );
    mesh.count = 0;
    mesh.visible = false;
    const meta = BLOCK_CATALOG[type];
    mesh.castShadow = !meta.transparent;
    mesh.receiveShadow = true;
    mesh.userData.blockType = type;
    mesh.userData.blockShape = shape;
    mesh.userData.blockPowered = usePowered;
    mesh.frustumCulled = false;
    this.meshes.set(key, mesh);
    this.meshArray.push(mesh);
    this.instanceToKey.set(key, []);
    this.group.add(mesh);
    return mesh;
  }

  private ensureMeshCapacity(
    type: BlockType,
    shape: BlockShape,
    powered: boolean,
    requiredCount: number
  ): THREE.InstancedMesh {
    let mesh = this.ensureMesh(type, shape, powered);
    const currentCapacity = mesh.instanceMatrix.count;
    if (requiredCount <= currentCapacity) {
      return mesh;
    }
    const usePowered =
      powered && Boolean(this.materialSet.poweredMaterials[type]);
    const key = this.bucketKey(type, shape, usePowered);
    const nextCapacity = Math.max(currentCapacity * 2, Math.ceil(requiredCount * 1.25));
    const mat = usePowered
      ? this.materialSet.poweredMaterials[type]!
      : this.materialSet.materials[type];
    const grown = new THREE.InstancedMesh(this.shapeGeos[shape], mat, nextCapacity);
    grown.count = 0;
    grown.visible = false;
    const meta = BLOCK_CATALOG[type];
    grown.castShadow = !meta.transparent;
    grown.receiveShadow = true;
    grown.userData.blockType = type;
    grown.userData.blockShape = shape;
    grown.userData.blockPowered = usePowered;
    grown.frustumCulled = false;

    this.group.remove(mesh);
    const oldIdx = this.meshArray.indexOf(mesh);
    if (oldIdx !== -1) {
      this.meshArray[oldIdx] = grown;
    } else {
      this.meshArray.push(grown);
    }
    this.meshes.set(key, grown);
    this.group.add(grown);
    mesh.dispose();
    mesh = grown;
    return mesh;
  }

  public getUndergroundTopY(x: number, z: number): number {
    if (x < WORLD_MIN_XZ || x > WORLD_MAX_XZ || z < WORLD_MIN_XZ || z > WORLD_MAX_XZ) {
      return 0;
    }
    return this.undergroundTopY[colIndex(x, z)];
  }

  private computeUndergroundType(x: number, y: number, z: number): BlockType {
    if (y <= 0) return 'obsidian';
    const colTop = this.undergroundTopY[colIndex(x, z)] || WORLD_BASE_SURFACE_Y - 2;
    const isDesert = this.currentPreset === 'desert' || (this.currentPreset === 'classic' && x > 40 && z > 30);

    // Clean upper subsoil directly beneath grass/sand surface (zero messy scattered ores)
    if (y >= colTop - 5) {
      return isDesert ? 'sand' : 'dirt';
    }

    // Clean uniform mid-depth rock strata (stone upper -> deep slate lower)
    if (y >= 11) {
      if (y <= 16) return 'slate';
      return 'stone';
    }

    // Deepest bottom mineral & ore strata (strictly y = 1..10)
    const h = hash3D(x, y, z);
    const veinA = Math.sin(x * 0.36 + y * 0.52) * Math.cos(z * 0.36 - y * 0.34);
    const veinB = Math.cos(x * 0.27 - z * 0.31) * Math.sin(y * 0.45 + x * 0.18);

    if (y <= 3 && (h > 0.86 || veinA < -0.78)) return 'obsidian';
    if (y <= 6 && veinA > 0.8 && h > 0.58) return 'diamond';
    if (y <= 7 && veinB > 0.78 && h > 0.56) return 'emerald';
    if (y <= 6 && veinA < -0.76 && h > 0.64) return 'glowstone';
    if (y <= 8 && veinB < -0.72 && h > 0.52) return 'gold';
    if (veinA > 0.68 && h > 0.54) return 'iron';
    if (veinB < -0.66 && h > 0.52) return 'copper';
    return 'slate';
  }

  private isVirtualUndergroundAt(x: number, y: number, z: number): boolean {
    if (!inWorldBounds(x, y, z)) return false;
    const idx = gridIndex(x, y, z);
    if (this.blocks.has(idx) || this.carvedUnderground.has(idx)) return false;
    const topY = this.undergroundTopY[colIndex(x, z)];
    return y < topY && this.solidGrid[idx] === 1;
  }

  private revealUndergroundBlock(x: number, y: number, z: number) {
    if (!this.isVirtualUndergroundAt(x, y, z)) return;
    const idx = gridIndex(x, y, z);
    const type = this.computeUndergroundType(x, y, z);
    const entry: VoxelEntry = {
      x,
      y,
      z,
      type,
      shape: 'cube',
      facing: 'n',
      byAI: false,
      powered: false,
    };
    this.blocks.set(idx, entry);
    this.solidGrid[idx] = 1;
    this.opaqueGrid[idx] = 1;
    this.ensureMesh(type, 'cube', false);
    const bKey = this.bucketKey(type, 'cube', false);
    this.getBucketMap(bKey).set(idx, entry);
    this.dirtyBuckets.add(bKey);
  }

  private revealUndergroundNeighbors(x: number, y: number, z: number) {
    this.revealUndergroundBlock(x + 1, y, z);
    this.revealUndergroundBlock(x - 1, y, z);
    this.revealUndergroundBlock(x, y + 1, z);
    this.revealUndergroundBlock(x, y - 1, z);
    this.revealUndergroundBlock(x, y, z + 1);
    this.revealUndergroundBlock(x, y, z - 1);
  }

  public getBlock(x: number, y: number, z: number): VoxelEntry | undefined {
    if (!inWorldBounds(x, y, z)) return undefined;
    const idx = gridIndex(x, y, z);
    const existing = this.blocks.get(idx);
    if (existing) return existing;
    if (this.isVirtualUndergroundAt(x, y, z)) {
      return {
        x,
        y,
        z,
        type: this.computeUndergroundType(x, y, z),
        shape: 'cube',
        facing: 'n',
      };
    }
    return undefined;
  }

  public getRedstoneEntries(): VoxelEntry[] {
    const out: VoxelEntry[] = [];
    for (const idx of this.redstoneKeys) {
      const e = this.blocks.get(idx);
      if (e) out.push(e);
    }
    return out;
  }

  private static readonly LIGHT_SOURCE_TYPES = new Set<BlockType>([
    'ceiling_bulb',
    'led_panel',
    'redstone_lamp',
    'lantern',
    'glowstone',
    'neon_cyan',
    'neon_magenta',
    'fire',
    'lava',
    'uranium',
    'nuke_core',
  ]);

  public getLightSourceEntries(): VoxelEntry[] {
    const out: VoxelEntry[] = [];
    for (const idx of this.lightSourceKeys) {
      const e = this.blocks.get(idx);
      if (e) out.push(e);
    }
    return out;
  }

  public setBlockPowered(x: number, y: number, z: number, powered: boolean): boolean {
    if (!inWorldBounds(x, y, z)) return false;
    const idx = gridIndex(x, y, z);
    const entry = this.blocks.get(idx);
    if (!entry) return false;
    const prev = Boolean(entry.powered);
    if (prev === powered) return false;

    const oldBucket = this.bucketKey(entry.type, entry.shape, prev);
    this.bucketEntries.get(oldBucket)?.delete(idx);
    this.dirtyBuckets.add(oldBucket);

    entry.powered = powered;
    if (entry.type === 'iron_door') {
      this.solidGrid[idx] = powered ? 0 : 1;
    }

    this.ensureMesh(entry.type, entry.shape, powered);
    const newBucket = this.bucketKey(entry.type, entry.shape, powered);
    this.getBucketMap(newBucket).set(idx, entry);
    this.dirtyBuckets.add(newBucket);
    return true;
  }

  public setBlockFacing(x: number, y: number, z: number, facing: BlockFacing): boolean {
    if (!inWorldBounds(x, y, z)) return false;
    const idx = gridIndex(x, y, z);
    const entry = this.blocks.get(idx);
    if (!entry || (entry.facing ?? 'n') === facing) return false;
    entry.facing = facing;
    this.dirtyBuckets.add(this.bucketKey(entry.type, entry.shape, entry.powered));
    return true;
  }

  private hasRedstoneLinkAt(x: number, y: number, z: number): boolean {
    const b = this.getBlock(x, y, z);
    if (!b) return false;
    return (
      b.type === 'redstone_wire' ||
      b.type === 'redstone_repeater' ||
      b.type === 'redstone_lever' ||
      b.type === 'redstone_button' ||
      b.type === 'redstone_plate' ||
      b.type === 'redstone_torch' ||
      b.type === 'tnt' ||
      b.type === 'nuke_core' ||
      b.type === 'uranium'
    );
  }

  public isSolidAt(x: number, y: number, z: number): boolean {
    if (!inWorldBounds(x, y, z)) return false;
    return this.solidGrid[gridIndex(x, y, z)] === 1;
  }

  public getSurfaceY(x: number, z: number): number {
    if (x < WORLD_MIN_XZ || x > WORLD_MAX_XZ || z < WORLD_MIN_XZ || z > WORLD_MAX_XZ) {
      return 0;
    }
    const base = ((x - WORLD_MIN_XZ) * GRID_SPAN_XZ + (z - WORLD_MIN_XZ)) * GRID_SPAN_Y;
    for (let y = WORLD_MAX_Y; y >= 0; y--) {
      if (this.solidGrid[base + y] === 1) {
        return y;
      }
    }
    return 0;
  }

  public getBiomeLabelAt(x: number, z: number): string {
    if (this.currentPreset === 'flat') return 'Flat Builder Plain';
    const distCenter = Math.hypot(x, z);
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    if (edgeDist > 128) {
      if (x <= 0 && z <= 0) return 'NW Glacier Peaks';
      if (x > 0 && z <= 0) return 'NE Redwood Canyon';
      if (x > 0 && z > 0) return 'SE Volcanic Caldera';
      return 'SW Coral Archipelago';
    }
    const riverCenterX = -42 + Math.sin(z * 0.055) * 6.5;
    if (Math.abs(x - riverCenterX) < 5 && z > -76 && z < 110 && !(x < -42 && z < -36)) {
      return 'West River Valley';
    }
    if (this.currentPreset === 'alpine' && distCenter > 26) return 'Alpine Peaks';
    if (this.currentPreset === 'desert' && distCenter > 22) return 'Desert Oasis';
    if (x < -42 && z < -36) return 'NW Alpine Foothills';
    if (x > 40 && z > 30) return 'Desert Oasis';
    if (x > 36 && z < -32) return 'East Woodland';
    if (x < -42 && z > 38) return 'SW Harbor Cove';
    if (distCenter <= 34) return 'Central Spawn Plain';
    if (z < -30) return 'North Meadow';
    if (z > 30) return 'South Valley';
    return 'Central Grasslands';
  }

  public sampleTopDownMapRaster(step = 2): {
    width: number;
    height: number;
    step: number;
    rgba: Uint8ClampedArray;
    heights: Uint8Array;
  } {
    const dim = Math.floor((WORLD_MAX_XZ - WORLD_MIN_XZ) / step) + 1;
    const rgba = new Uint8ClampedArray(dim * dim * 4);
    const heights = new Uint8Array(dim * dim);

    // Pre-cache RGB lookup per BlockType for instant rasterization
    const colorCache = new Map<BlockType, [number, number, number]>();
    for (const t of BLOCK_TYPES) {
      const hex = BLOCK_CATALOG[t]?.color ?? '#64748b';
      const clean = hex.startsWith('#') ? hex.slice(1) : hex;
      const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
      colorCache.set(t, [(num >> 16) & 255, (num >> 8) & 255, num & 255]);
    }

    for (let pz = 0; pz < dim; pz++) {
      const wz = Math.min(WORLD_MAX_XZ, WORLD_MIN_XZ + pz * step);
      for (let px = 0; px < dim; px++) {
        const wx = Math.min(WORLD_MAX_XZ, WORLD_MIN_XZ + px * step);
        const base = ((wx - WORLD_MIN_XZ) * GRID_SPAN_XZ + (wz - WORLD_MIN_XZ)) * GRID_SPAN_Y;

        let solidY = 0;
        for (let y = WORLD_MAX_Y; y >= 0; y--) {
          if (this.solidGrid[base + y] === 1) {
            solidY = y;
            break;
          }
        }

        let topType: BlockType | null = null;
        let topY = solidY;
        let isAi = false;

        // Check non-solid surface fluid (water / lava / acid) above solid floor
        if (solidY < WORLD_WATER_Y) {
          const wEntry = this.blocks.get(base + WORLD_WATER_Y);
          if (wEntry && (wEntry.type === 'water' || wEntry.type === 'lava' || wEntry.type === 'acid')) {
            topType = wEntry.type;
            topY = WORLD_WATER_Y;
            isAi = Boolean(wEntry.byAI);
          }
        }
        if (!topType) {
          // Check just above solidY for flowing fluid or lava crater
          const aboveEntry = solidY + 1 <= WORLD_MAX_Y ? this.blocks.get(base + solidY + 1) : undefined;
          if (
            aboveEntry &&
            (aboveEntry.type === 'lava' || aboveEntry.type === 'water' || aboveEntry.type === 'acid' || aboveEntry.type === 'fire')
          ) {
            topType = aboveEntry.type;
            topY = solidY + 1;
            isAi = Boolean(aboveEntry.byAI);
          } else {
            const sEntry = this.blocks.get(base + solidY);
            if (sEntry) {
              topType = sEntry.type;
              isAi = Boolean(sEntry.byAI);
            } else if (this.isVirtualUndergroundAt(wx, solidY, wz)) {
              topType = this.computeUndergroundType(wx, solidY, wz);
            }
          }
        }

        const outIdx = pz * dim + px;
        heights[outIdx] = topY;

        const rgb = topType ? colorCache.get(topType) ?? [100, 116, 139] : [15, 23, 42];
        let r = rgb[0];
        let g = rgb[1];
        let b = rgb[2];

        // Water depth tinting & glowing hazard boost
        if (topType === 'water') {
          const depth = Math.max(0, WORLD_WATER_Y - solidY);
          const shade = Math.max(0.68, 1.0 - depth * 0.08);
          r = Math.round(r * shade);
          g = Math.round(g * shade);
          b = Math.round(Math.min(255, b * (0.95 + (1 - shade) * 0.25)));
        } else {
          // NW directional relief hillshading from cached height neighbors
          const hLeft = px > 0 ? heights[outIdx - 1] : topY;
          const hUp = pz > 0 ? heights[outIdx - dim] : topY;
          const slope = (topY - hLeft) * 0.5 + (topY - hUp) * 0.5;
          const shade = Math.max(0.72, Math.min(1.24, 1.0 + slope * 0.095));
          r = Math.min(255, Math.round(r * shade));
          g = Math.min(255, Math.round(g * shade));
          b = Math.min(255, Math.round(b * shade));
        }

        // Player / AI placed architecture tint so built bases pop cleanly
        if (isAi && topType !== 'water') {
          r = Math.min(255, Math.round(r * 1.06 + 10));
          g = Math.min(255, Math.round(g * 1.08 + 12));
          b = Math.min(255, Math.round(b * 1.04 + 6));
        }

        const rgbaOff = outIdx * 4;
        rgba[rgbaOff] = r;
        rgba[rgbaOff + 1] = g;
        rgba[rgbaOff + 2] = b;
        rgba[rgbaOff + 3] = 255;
      }
    }

    return { width: dim, height: dim, step, rgba, heights };
  }

  private markNeighborBucketsDirty(x: number, y: number, z: number) {
    if (x < WORLD_MAX_XZ) {
      const nb = this.blocks.get(gridIndex(x + 1, y, z));
      if (nb) this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
    }
    if (x > WORLD_MIN_XZ) {
      const nb = this.blocks.get(gridIndex(x - 1, y, z));
      if (nb) this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
    }
    if (y < WORLD_MAX_Y) {
      const nb = this.blocks.get(gridIndex(x, y + 1, z));
      if (nb) this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
    }
    if (y > 0) {
      const nb = this.blocks.get(gridIndex(x, y - 1, z));
      if (nb) this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
    }
    if (z < WORLD_MAX_XZ) {
      const nb = this.blocks.get(gridIndex(x, y, z + 1));
      if (nb) this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
    }
    if (z > WORLD_MIN_XZ) {
      const nb = this.blocks.get(gridIndex(x, y, z - 1));
      if (nb) this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
    }
  }

  private isCompletelyHidden(entry: VoxelEntry): boolean {
    if (entry.shape !== 'cube' || BLOCK_CATALOG[entry.type].transparent) {
      return false;
    }
    const { x, y, z } = entry;
    if (
      x <= WORLD_MIN_XZ ||
      x >= WORLD_MAX_XZ ||
      z <= WORLD_MIN_XZ ||
      z >= WORLD_MAX_XZ ||
      y <= 0 ||
      y >= WORLD_MAX_Y
    ) {
      return false;
    }
    const base = ((x - WORLD_MIN_XZ) * GRID_SPAN_XZ + (z - WORLD_MIN_XZ)) * GRID_SPAN_Y + y;
    const strideX = GRID_SPAN_XZ * GRID_SPAN_Y;
    const strideZ = GRID_SPAN_Y;
    return (
      this.opaqueGrid[base + strideX] === 1 &&
      this.opaqueGrid[base - strideX] === 1 &&
      this.opaqueGrid[base + 1] === 1 &&
      this.opaqueGrid[base - 1] === 1 &&
      this.opaqueGrid[base + strideZ] === 1 &&
      this.opaqueGrid[base - strideZ] === 1
    );
  }

  public setBlock(
    x: number,
    y: number,
    z: number,
    type: BlockType,
    byAI = false,
    undoLog?: UndoRecord[],
    shape: BlockShape = 'cube',
    facing: BlockFacing = 'n',
    markNeighbors = true
  ): boolean {
    if (!inWorldBounds(x, y, z)) {
      return false;
    }
    const idx = gridIndex(x, y, z);
    const existing = this.blocks.get(idx);
    const virtualPrev =
      !existing && !this.isGenerating && this.isVirtualUndergroundAt(x, y, z)
        ? this.computeUndergroundType(x, y, z)
        : null;
    if (
      existing &&
      existing.type === type &&
      existing.shape === shape &&
      (existing.facing ?? 'n') === facing
    ) {
      return false;
    }
    if (undoLog) {
      undoLog.push({
        x,
        y,
        z,
        prevType: existing ? existing.type : virtualPrev,
        prevShape: existing?.shape ?? (virtualPrev ? 'cube' : undefined),
        prevFacing: existing?.facing ?? (virtualPrev ? 'n' : undefined),
      });
    }
    if (!this.isGenerating && y < this.undergroundTopY[colIndex(x, z)]) {
      this.carvedUnderground.add(idx);
    }
    const prevOpaque = this.opaqueGrid[idx];
    if (existing) {
      const oldBucket = this.bucketKey(existing.type, existing.shape, existing.powered);
      this.bucketEntries.get(oldBucket)?.delete(idx);
      this.dirtyBuckets.add(oldBucket);
    }

    const defaultPowered = type === 'redstone_torch';
    const entry: VoxelEntry = {
      x,
      y,
      z,
      type,
      shape,
      facing,
      byAI,
      powered: defaultPowered,
    };
    this.blocks.set(idx, entry);
    if (byAI) {
      this.aiEntries.set(idx, entry);
    } else {
      this.aiEntries.delete(idx);
    }

    const meta = BLOCK_CATALOG[type];
    const nextOpaque = shape === 'cube' && !meta.transparent ? 1 : 0;
    this.opaqueGrid[idx] = nextOpaque;
    this.solidGrid[idx] = meta.solid && !(type === 'iron_door' && defaultPowered) ? 1 : 0;

    if (!this.isGenerating) {
      this.modifiedKeys.add(idx);
    }
    if (meta.redstone) {
      this.redstoneKeys.add(idx);
    } else {
      this.redstoneKeys.delete(idx);
    }
    if (VoxelWorld.LIGHT_SOURCE_TYPES.has(type)) {
      this.lightSourceKeys.add(idx);
    } else {
      this.lightSourceKeys.delete(idx);
    }
    this.ensureMesh(type, shape, defaultPowered);
    const newBucket = this.bucketKey(type, shape, defaultPowered);
    this.getBucketMap(newBucket).set(idx, entry);
    this.dirtyBuckets.add(newBucket);
    if (markNeighbors && (prevOpaque !== nextOpaque || meta.redstone)) {
      this.markNeighborBucketsDirty(x, y, z);
    }
    if (!this.isGenerating && nextOpaque === 0 && y <= this.undergroundTopY[colIndex(x, z)]) {
      this.revealUndergroundNeighbors(x, y, z);
    }
    if (!this.isGenerating) {
      this.pruneFloraAt(x, y, z);
    }
    return true;
  }

  public removeBlock(
    x: number,
    y: number,
    z: number,
    undoLog?: UndoRecord[]
  ): boolean {
    if (y <= 0 || !inWorldBounds(x, y, z)) return false;
    const idx = gridIndex(x, y, z);
    const existing = this.blocks.get(idx);
    if (!existing) {
      if (!this.isVirtualUndergroundAt(x, y, z)) return false;
      const vType = this.computeUndergroundType(x, y, z);
      if (undoLog) {
        undoLog.push({
          x,
          y,
          z,
          prevType: vType,
          prevShape: 'cube',
          prevFacing: 'n',
        });
      }
      this.carvedUnderground.add(idx);
      this.solidGrid[idx] = 0;
      this.opaqueGrid[idx] = 0;
      if (!this.isGenerating) {
        this.modifiedKeys.add(idx);
      }
      this.markNeighborBucketsDirty(x, y, z);
      this.revealUndergroundNeighbors(x, y, z);
      this.pruneFloraAt(x, y + 1, z);
      return true;
    }
    if (undoLog) {
      undoLog.push({
        x,
        y,
        z,
        prevType: existing.type,
        prevShape: existing.shape,
        prevFacing: existing.facing,
      });
    }
    const prevOpaque = this.opaqueGrid[idx];
    this.blocks.delete(idx);
    this.aiEntries.delete(idx);
    this.solidGrid[idx] = 0;
    this.opaqueGrid[idx] = 0;
    if (y < this.undergroundTopY[colIndex(x, z)]) {
      this.carvedUnderground.add(idx);
    }

    const oldBucket = this.bucketKey(existing.type, existing.shape, existing.powered);
    this.bucketEntries.get(oldBucket)?.delete(idx);
    this.dirtyBuckets.add(oldBucket);

    if (!this.isGenerating) {
      this.modifiedKeys.add(idx);
    }
    this.redstoneKeys.delete(idx);
    this.lightSourceKeys.delete(idx);
    if (prevOpaque === 1 || BLOCK_CATALOG[existing.type].redstone) {
      this.markNeighborBucketsDirty(x, y, z);
    }
    this.revealUndergroundNeighbors(x, y, z);
    this.pruneFloraAt(x, y + 1, z);
    return true;
  }

  private pruneFloraAt(x: number, y: number, z: number) {
    let pruned = false;
    for (let i = this.floraEntries.length - 1; i >= 0; i--) {
      const f = this.floraEntries[i];
      if (f.x === x && f.y === y && f.z === z) {
        this.floraEntries.splice(i, 1);
        pruned = true;
      }
    }
    if (pruned) {
      this.syncFlora();
    }
  }

  public getBlockFromRaycastHit(hit: THREE.Intersection): VoxelEntry | undefined {
    const mesh = hit.object as THREE.InstancedMesh;
    const type = mesh.userData?.blockType as BlockType | undefined;
    const shape = (mesh.userData?.blockShape as BlockShape | undefined) ?? 'cube';
    const powered = Boolean(mesh.userData?.blockPowered);
    if (!type || hit.instanceId === undefined) return undefined;
    const key = this.instanceToKey.get(this.bucketKey(type, shape, powered))?.[hit.instanceId];
    if (!key) return undefined;
    const [kx, ky, kz] = key.split(',').map(Number);
    return this.getBlock(kx, ky, kz);
  }

  public raycastVoxel(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDist: number
  ): { block: VoxelEntry; normal: THREE.Vector3; distance: number } | null {
    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq < 1e-10) return null;

    // Advance ray quickly into world bounds if starting above WORLD_MAX_Y (e.g. orbit/high fly)
    let tCur = 0;
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;

    let ix = Math.floor(ox + 0.5);
    let iy = Math.floor(oy + 0.5);
    let iz = Math.floor(oz + 0.5);

    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;

    const tDeltaX = Math.abs(dx) > 1e-8 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = Math.abs(dy) > 1e-8 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = Math.abs(dz) > 1e-8 ? Math.abs(1 / dz) : Infinity;

    let tMaxX =
      Math.abs(dx) > 1e-8
        ? ((dx > 0 ? ix + 0.5 - ox : ox - (ix - 0.5)) * tDeltaX)
        : Infinity;
    let tMaxY =
      Math.abs(dy) > 1e-8
        ? ((dy > 0 ? iy + 0.5 - oy : oy - (iy - 0.5)) * tDeltaY)
        : Infinity;
    let tMaxZ =
      Math.abs(dz) > 1e-8
        ? ((dz > 0 ? iz + 0.5 - oz : oz - (iz - 0.5)) * tDeltaZ)
        : Infinity;

    let lastNx = 0;
    let lastNy = 0;
    let lastNz = 0;

    const maxSteps = Math.ceil(maxDist * 3.5) + 6;
    for (let step = 0; step < maxSteps && tCur <= maxDist; step++) {
      if (inWorldBounds(ix, iy, iz)) {
        const idx = gridIndex(ix, iy, iz);
        const entry =
          this.blocks.get(idx) ??
          (this.isVirtualUndergroundAt(ix, iy, iz) ? this.getBlock(ix, iy, iz) : undefined);
        if (entry) {
          if (
            entry.shape === 'cube' &&
            !BLOCK_CATALOG[entry.type].redstone &&
            entry.type !== 'fire'
          ) {
            if (tCur > 0.0001 || (lastNx === 0 && lastNy === 0 && lastNz === 0)) {
              const nx = lastNx || (dx > 0 ? -1 : 1);
              const ny = lastNx === 0 && lastNz === 0 ? lastNy || (dy > 0 ? -1 : 1) : lastNy;
              const nz = lastNz;
              return {
                block: entry,
                normal: new THREE.Vector3(nx, ny, nz),
                distance: tCur,
              };
            }
          } else {
            const [minX, minY, minZ, maxX, maxY, maxZ] = getEntryAABB(entry);
            const hit = intersectRayAABB(
              ox,
              oy,
              oz,
              dx,
              dy,
              dz,
              minX,
              minY,
              minZ,
              maxX,
              maxY,
              maxZ
            );
            if (hit && hit.t <= maxDist) {
              let nx = hit.nx;
              let ny = hit.ny;
              let nz = hit.nz;
              if (nx === 0 && ny === 0 && nz === 0) {
                if (lastNx !== 0 || lastNy !== 0 || lastNz !== 0) {
                  nx = lastNx;
                  ny = lastNy;
                  nz = lastNz;
                } else {
                  const ax = Math.abs(dx);
                  const ay = Math.abs(dy);
                  const az = Math.abs(dz);
                  if (ax >= ay && ax >= az) nx = dx > 0 ? -1 : 1;
                  else if (ay >= ax && ay >= az) ny = dy > 0 ? -1 : 1;
                  else nz = dz > 0 ? -1 : 1;
                }
              }
              return {
                block: entry,
                normal: new THREE.Vector3(nx, ny, nz),
                distance: hit.t,
              };
            }
          }
        }
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          tCur = tMaxX;
          tMaxX += tDeltaX;
          ix += stepX;
          lastNx = -stepX;
          lastNy = 0;
          lastNz = 0;
        } else {
          tCur = tMaxZ;
          tMaxZ += tDeltaZ;
          iz += stepZ;
          lastNx = 0;
          lastNy = 0;
          lastNz = -stepZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          tCur = tMaxY;
          tMaxY += tDeltaY;
          iy += stepY;
          lastNx = 0;
          lastNy = -stepY;
          lastNz = 0;
        } else {
          tCur = tMaxZ;
          tMaxZ += tDeltaZ;
          iz += stepZ;
          lastNx = 0;
          lastNy = 0;
          lastNz = -stepZ;
        }
      }
    }
    return null;
  }

  public syncMeshes() {
    if (this.dirtyBuckets.size === 0) return;

    for (const bKey of this.dirtyBuckets) {
      const [type, shape, pFlag] = bKey.split(':') as [BlockType, BlockShape, string];
      const powered = pFlag === '1';
      const bucketMap = this.bucketEntries.get(bKey);
      const needed = bucketMap ? bucketMap.size : 0;
      const mesh =
        needed > 0
          ? this.ensureMeshCapacity(type, shape, powered, needed)
          : this.ensureMesh(type, shape, powered);
      const keys: string[] = [];
      let count = 0;

      if (bucketMap && bucketMap.size > 0) {
        for (const e of bucketMap.values()) {
          if (this.isCompletelyHidden(e)) continue;

          let offX = 0;
          let offY = 0;
          let offZ = 0;
          let tiltX = 0;
          let yaw = facingToYaw(e.facing);
          this.dummyScale.set(1, 1, 1);

          if (e.shape === 'cube') {
            if (e.type === 'redstone_wire') {
              const above = e.y < WORLD_MAX_Y ? this.getBlock(e.x, e.y + 1, e.z) : undefined;
              const below = e.y > 0 ? this.getBlock(e.x, e.y - 1, e.z) : undefined;
              const upVert =
                above?.type === 'redstone_wire' ||
                above?.type === 'redstone_repeater' ||
                above?.type === 'tnt' ||
                above?.type === 'nuke_core' ||
                above?.type === 'uranium';
              const downVert =
                below?.type === 'redstone_wire' || below?.type === 'redstone_repeater';
              const solidBelow = this.isSolidAt(e.x, e.y - 1, e.z);
              const isVerticalRiser = upVert || downVert;

              if (isVerticalRiser) {
                const hasEW =
                  this.hasRedstoneLinkAt(e.x + 1, e.y, e.z) ||
                  this.hasRedstoneLinkAt(e.x - 1, e.y, e.z) ||
                  this.hasRedstoneLinkAt(e.x + 1, e.y - 1, e.z) ||
                  this.hasRedstoneLinkAt(e.x - 1, e.y - 1, e.z);
                const hasNS =
                  this.hasRedstoneLinkAt(e.x, e.y, e.z + 1) ||
                  this.hasRedstoneLinkAt(e.x, e.y, e.z - 1) ||
                  this.hasRedstoneLinkAt(e.x, e.y - 1, e.z + 1) ||
                  this.hasRedstoneLinkAt(e.x, e.y - 1, e.z - 1);
                if (hasEW && !hasNS) {
                  this.dummyScale.set(1.0, 1.0, 0.34);
                } else if (hasNS && !hasEW) {
                  this.dummyScale.set(0.34, 1.0, 1.0);
                } else if (hasEW && hasNS) {
                  this.dummyScale.set(0.92, 1.0, 0.92);
                } else {
                  this.dummyScale.set(0.32, 1.0, 0.32);
                }
                offY = 0;
              } else if (!solidBelow) {
                // Suspended horizontal wire bridge in sky (connects nicely with zero float illusion)
                this.dummyScale.set(1.0, 0.16, 1.0);
                offY = -0.42;
              } else {
                this.dummyScale.set(1, 0.08, 1);
                offY = -0.46;
              }
            } else if (e.type === 'redstone_plate') {
              this.dummyScale.set(0.76, e.powered ? 0.07 : 0.14, 0.76);
              offY = e.powered ? -0.465 : -0.43;
            } else if (e.type === 'redstone_repeater') {
              const above = e.y < WORLD_MAX_Y ? this.getBlock(e.x, e.y + 1, e.z) : undefined;
              const below = e.y > 0 ? this.getBlock(e.x, e.y - 1, e.z) : undefined;
              const solidBelow = this.isSolidAt(e.x, e.y - 1, e.z);
              const upVert = Boolean(
                above &&
                  (above.type === 'redstone_wire' ||
                    above.type === 'redstone_repeater' ||
                    above.type === 'tnt' ||
                    above.type === 'nuke_core' ||
                    above.type === 'uranium')
              );
              const downVert = Boolean(
                below && (below.type === 'redstone_wire' || below.type === 'redstone_repeater')
              );
              if (!solidBelow && (upVert || downVert)) {
                // Rotate sky repeater upright along the vertical wire shaft
                this.dummyScale.set(0.84, 0.26, 1.0);
                offY = 0;
                tiltX = upVert ? Math.PI / 2 : -Math.PI / 2;
              } else {
                this.dummyScale.set(0.92, 0.24, 0.92);
                offY = -0.38;
              }
            } else if (e.type === 'redstone_torch') {
              this.dummyScale.set(0.24, 0.72, 0.24);
              offY = -0.14;
            } else if (e.type === 'redstone_button') {
              this.dummyScale.set(0.46, 0.24, 0.46);
              offY = e.powered ? -0.40 : -0.36;
            } else if (e.type === 'redstone_lever') {
              this.dummyScale.set(0.56, 0.36, 0.56);
              offY = -0.32;
            } else if (e.type === 'fire') {
              this.dummyScale.set(0.84, 0.88, 0.84);
              offY = -0.06;
            } else if (e.type === 'iron_door') {
              this.dummyScale.set(0.98, 1, 0.24);
              if (e.powered) {
                const cosY = Math.cos(yaw);
                const sinY = Math.sin(yaw);
                offX = -0.38 * cosY + -0.38 * sinY;
                offZ = 0.38 * sinY + -0.38 * cosY;
                yaw += Math.PI / 2;
              }
            }
          }

          this.dummyPos.set(e.x + offX, e.y + offY, e.z + offZ);
          this.dummyEuler.set(tiltX, yaw, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          mesh.setMatrixAt(count, this.dummyMatrix);
          keys.push(coordKey(e.x, e.y, e.z));
          count++;
        }
      }

      this.dummyScale.set(1, 1, 1);
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      this.instanceToKey.set(bKey, keys);
      if (count > 0) {
        mesh.computeBoundingSphere();
      }
    }

    this.dirtyBuckets.clear();
  }

  private syncFlora() {
    let stalkIdx = 0;
    let petalIdx = 0;
    let lilyIdx = 0;
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();

    for (const f of this.floraEntries) {
      if (f.kind === 'lily') {
        if (lilyIdx >= 180) continue;
        euler.set(0, f.rot, 0);
        quat.setFromEuler(euler);
        pos.set(f.x, f.y - 0.45, f.z);
        scl.set(f.scale, 1, f.scale);
        this.dummyMatrix.compose(pos, quat, scl);
        this.lilyMesh.setMatrixAt(lilyIdx++, this.dummyMatrix);
        continue;
      }

      if (stalkIdx < MAX_FLORA) {
        euler.set(0, f.rot, 0);
        quat.setFromEuler(euler);
        pos.set(f.x, f.y - 0.33, f.z);
        scl.set(f.scale, f.scale, f.scale);
        this.dummyMatrix.compose(pos, quat, scl);
        this.floraStalkMesh.setMatrixAt(stalkIdx++, this.dummyMatrix);
      }

      if (f.kind === 'flower' && petalIdx < MAX_FLORA) {
        euler.set(0, f.rot + 0.4, 0);
        quat.setFromEuler(euler);
        pos.set(f.x, f.y - 0.14, f.z);
        scl.set(f.scale, f.scale, f.scale);
        this.dummyMatrix.compose(pos, quat, scl);
        this.floraPetalsMesh.setMatrixAt(petalIdx, this.dummyMatrix);
        this.dummyColor.set(f.petalColor);
        this.floraPetalsMesh.setColorAt(petalIdx, this.dummyColor);
        petalIdx++;
      }
    }

    this.floraStalkMesh.count = stalkIdx;
    this.floraStalkMesh.instanceMatrix.needsUpdate = true;
    this.floraPetalsMesh.count = petalIdx;
    this.floraPetalsMesh.instanceMatrix.needsUpdate = true;
    if (this.floraPetalsMesh.instanceColor) {
      this.floraPetalsMesh.instanceColor.needsUpdate = true;
    }
    this.lilyMesh.count = lilyIdx;
    this.lilyMesh.instanceMatrix.needsUpdate = true;
  }

  public pushUndoBatch(records: UndoRecord[]) {
    if (records.length > 0) {
      this.undoStack.push(records);
      if (this.undoStack.length > 25) {
        this.undoStack.shift();
      }
    }
  }

  public undoLastBatch(): number {
    const batch = this.undoStack.pop();
    if (!batch) return 0;
    for (let i = batch.length - 1; i >= 0; i--) {
      const r = batch[i];
      if (r.prevType === null) {
        this.removeBlock(r.x, r.y, r.z);
      } else {
        this.setBlock(
          r.x,
          r.y,
          r.z,
          r.prevType,
          false,
          undefined,
          r.prevShape ?? 'cube',
          r.prevFacing ?? 'n'
        );
      }
    }
    this.syncMeshes();
    return batch.length;
  }

  public registerLandmark(name: string, x: number, y: number, z: number, summary: string) {
    const clean = name.trim();
    if (!clean) return;
    const existingIdx = this.landmarks.findIndex(
      (l) => l.name.toLowerCase() === clean.toLowerCase() && Math.hypot(l.x - x, l.z - z) < 10
    );
    const entry: WorldLandmark = { name: clean, x, y, z, summary };
    if (existingIdx >= 0) {
      this.landmarks[existingIdx] = entry;
    } else {
      this.landmarks.push(entry);
      if (this.landmarks.length > 14) {
        this.landmarks.shift();
      }
    }
  }

  public getGroundHeightGrid(cx: number, cz: number, radius = 9) {
    const grid: Array<{ x: number; z: number; y: number }> = [];
    const minX = Math.max(WORLD_MIN_XZ, cx - radius);
    const maxX = Math.min(WORLD_MAX_XZ, cx + radius);
    const minZ = Math.max(WORLD_MIN_XZ, cz - radius);
    const maxZ = Math.min(WORLD_MAX_XZ, cz + radius);

    for (let z = minZ; z <= maxZ; z += 2) {
      for (let x = minX; x <= maxX; x += 2) {
        grid.push({ x, z, y: this.getSurfaceY(x, z) });
      }
    }
    return grid;
  }

  public recordStructureMemory(entry: StructureMemoryEntry) {
    const idx = this.structureMemory.findIndex((s) => s.id === entry.id);
    if (idx >= 0) {
      this.structureMemory[idx] = entry;
      return;
    }

    // If this task modifies/extends an existing structure (high XZ overlap or mostly inside parent),
    // merge bounds & materials into the existing building so surgical edits preserve its original identity & full blueprint!
    const eArea = Math.max(1, (entry.x2 - entry.x1 + 1) * (entry.z2 - entry.z1 + 1));
    let overlapParent: StructureMemoryEntry | null = null;
    for (let i = this.structureMemory.length - 1; i >= 0; i--) {
      const s = this.structureMemory[i];
      const ox1 = Math.max(s.x1 - 1, entry.x1);
      const ox2 = Math.min(s.x2 + 1, entry.x2);
      const oz1 = Math.max(s.z1 - 1, entry.z1);
      const oz2 = Math.min(s.z2 + 1, entry.z2);
      const oy1 = Math.max(s.y1 - 1, entry.y1);
      const oy2 = Math.min(s.y2 + 2, entry.y2);
      if (ox2 >= ox1 && oz2 >= oz1 && oy2 >= oy1) {
        const overlapArea = (ox2 - ox1 + 1) * (oz2 - oz1 + 1);
        const sArea = Math.max(1, (s.x2 - s.x1 + 1) * (s.z2 - s.z1 + 1));
        if (overlapArea / eArea >= 0.55 || overlapArea / sArea >= 0.65) {
          overlapParent = s;
          break;
        }
      }
    }

    if (overlapParent && entry.blocksPlaced <= Math.max(450, overlapParent.blocksPlaced * 0.65)) {
      overlapParent.x1 = Math.min(overlapParent.x1, entry.x1);
      overlapParent.y1 = Math.min(overlapParent.y1, entry.y1);
      overlapParent.z1 = Math.min(overlapParent.z1, entry.z1);
      overlapParent.x2 = Math.max(overlapParent.x2, entry.x2);
      overlapParent.y2 = Math.max(overlapParent.y2, entry.y2);
      overlapParent.z2 = Math.max(overlapParent.z2, entry.z2);
      overlapParent.blocksPlaced += entry.blocksPlaced;
      overlapParent.totalPlanned = Math.max(overlapParent.totalPlanned, overlapParent.blocksPlaced);
      for (const [m, c] of Object.entries(entry.materials)) {
        overlapParent.materials[m] = (overlapParent.materials[m] ?? 0) + c;
      }
      if (entry.status === 'completed') overlapParent.status = 'completed';
      overlapParent.updatedAt = entry.updatedAt;
      return;
    }

    this.structureMemory.push(entry);
    if (this.structureMemory.length > 24) {
      this.structureMemory.shift();
    }
  }

  public getStructuresMemorySummary(): string {
    if (this.structureMemory.length === 0) return 'None yet';
    return this.structureMemory
      .slice(-12)
      .map((s) => {
        const mats = Object.entries(s.materials)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([t, c]) => `${t}:${c}`)
          .join(',');
        return `- "${s.name}" [${s.status}, ${s.blocksPlaced}/${s.totalPlanned} blocks] bounds=(${s.x1},${s.y1},${s.z1})..(${s.x2},${s.y2},${s.z2}) mats=[${mats}]`;
      })
      .join('\n');
  }

  public inspectStructureBlueprint(s: StructureMemoryEntry): string {
    const x1 = Math.max(WORLD_MIN_XZ, Math.min(s.x1, s.x2));
    const x2 = Math.min(WORLD_MAX_XZ, Math.max(s.x1, s.x2));
    const y1 = Math.max(1, Math.min(s.y1, s.y2));
    const y2 = Math.min(WORLD_MAX_Y, Math.max(s.y1, s.y2));
    const z1 = Math.max(WORLD_MIN_XZ, Math.min(s.z1, s.z2));
    const z2 = Math.min(WORLD_MAX_XZ, Math.max(s.z1, s.z2));

    const w = x2 - x1 + 1;
    const h = y2 - y1 + 1;
    const d = z2 - z1 + 1;
    const footprint = Math.max(1, w * d);
    // Stride sampling for ultra-massive structures (>45k cells) so inspection stays instant (<2ms)
    const stepXZ = footprint > 2500 ? 2 : 1;

    const floorYs: number[] = [];
    const stairLocs: string[] = [];
    const interiorTech: string[] = [];
    const layerTopTypes = new Map<number, string>();

    for (let y = y1; y <= y2; y++) {
      let solidCount = 0;
      let sampleCount = 0;
      const matCounts = new Map<string, number>();

      for (let x = x1; x <= x2; x += stepXZ) {
        for (let z = z1; z <= z2; z += stepXZ) {
          sampleCount++;
          const blk = this.getBlock(x, y, z);
          if (!blk) continue;
          solidCount++;
          matCounts.set(blk.type, (matCounts.get(blk.type) ?? 0) + 1);

          const isInterior = x > x1 && x < x2 && z > z1 && z < z2;
          if (isInterior) {
            if (blk.shape === 'wedge' && stairLocs.length < 4) {
              stairLocs.push(`(${x},${y},${z})`);
            }
            if (
              (blk.type === 'redstone_lever' ||
                blk.type === 'redstone_button' ||
                blk.type === 'redstone_plate' ||
                blk.type === 'redstone_lamp' ||
                blk.type === 'iron_door' ||
                blk.type === 'glowstone' ||
                blk.type === 'lantern') &&
              interiorTech.length < 8
            ) {
              interiorTech.push(`${blk.type}@(${x},${y},${z})`);
            }
          }
        }
      }

      if (sampleCount > 0 && solidCount / sampleCount >= 0.34) {
        floorYs.push(y);
      }
      if (matCounts.size > 0) {
        const dominant = [...matCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        layerTopTypes.set(y, dominant);
      }
    }

    const inspectWall = (label: string, fixedIsZ: boolean, fixedCoord: number, start: number, end: number) => {
      const mats = new Map<string, number>();
      const doors: string[] = [];
      const windows: string[] = [];
      let doorRunStart: number | null = null;
      let winRunStart: number | null = null;
      const wallLowY = Math.min(y2, y1 + 1);
      const wallMidY = Math.min(y2, y1 + 2);

      for (let c = start; c <= end; c++) {
        const bx = fixedIsZ ? c : fixedCoord;
        const bz = fixedIsZ ? fixedCoord : c;
        let colDoor = false;
        let colWin = false;

        for (let y = y1; y <= y2; y++) {
          const b = this.getBlock(bx, y, bz);
          if (b) {
            mats.set(b.type, (mats.get(b.type) ?? 0) + 1);
            if (b.type === 'iron_door' && y >= wallLowY && y <= wallLowY + 3) {
              colDoor = true;
            }
            if ((b.type === 'glass' || b.type === 'tinted_glass') && y >= wallLowY && y <= wallLowY + 4) {
              colWin = true;
            }
          }
        }

        if (!colDoor && wallLowY + 1 <= y2) {
          const b1 = this.getBlock(bx, wallLowY, bz);
          const b2 = this.getBlock(bx, wallMidY, bz);
          const b0 = this.getBlock(bx, y1, bz);
          if (!b1 && !b2 && b0) {
            colDoor = true;
          }
        }

        if (colDoor) {
          if (doorRunStart === null) doorRunStart = c;
        } else if (doorRunStart !== null) {
          const span =
            doorRunStart === c - 1
              ? fixedIsZ
                ? `(${doorRunStart},${wallLowY},${fixedCoord})`
                : `(${fixedCoord},${wallLowY},${doorRunStart})`
              : fixedIsZ
              ? `x=${doorRunStart}..${c - 1}@z=${fixedCoord},y=${wallLowY}`
              : `z=${doorRunStart}..${c - 1}@x=${fixedCoord},y=${wallLowY}`;
          doors.push(span);
          doorRunStart = null;
        }

        if (colWin) {
          if (winRunStart === null) winRunStart = c;
        } else if (winRunStart !== null) {
          const span = fixedIsZ
            ? `x=${winRunStart}..${c - 1}@z=${fixedCoord}`
            : `z=${winRunStart}..${c - 1}@x=${fixedCoord}`;
          windows.push(span);
          winRunStart = null;
        }
      }
      if (doorRunStart !== null) {
        doors.push(
          fixedIsZ
            ? `x=${doorRunStart}..${end}@z=${fixedCoord},y=${wallLowY}`
            : `z=${doorRunStart}..${end}@x=${fixedCoord},y=${wallLowY}`
        );
      }
      if (winRunStart !== null) {
        windows.push(
          fixedIsZ
            ? `x=${winRunStart}..${end}@z=${fixedCoord}`
            : `z=${winRunStart}..${end}@x=${fixedCoord}`
        );
      }

      const topMat = [...mats.entries()]
        .filter(([m]) => m !== 'glass' && m !== 'tinted_glass' && m !== 'iron_door')
        .sort((a, b) => b[1] - a[1])[0]?.[0];
      const parts: string[] = [];
      if (topMat) parts.push(topMat);
      if (doors.length > 0) parts.push(`doors[${doors.slice(0, 2).join(',')}]`);
      if (windows.length > 0) parts.push(`win[${windows.slice(0, 2).join(',')}]`);
      return `${label}:${parts.join(' ') || 'open'}`;
    };

    const walls = [
      inspectWall(`N(z=${z1})`, true, z1, x1, x2),
      inspectWall(`S(z=${z2})`, true, z2, x1, x2),
      inspectWall(`W(x=${x1})`, false, x1, z1, z2),
      inspectWall(`E(x=${x2})`, false, x2, z1, z2),
    ];

    const roofMat = layerTopTypes.get(y2) ?? layerTopTypes.get(Math.max(y1, y2 - 1)) ?? 'mixed';
    return `"${s.name}" ${w}x${h}x${d} (${x1},${y1},${z1})..(${x2},${y2},${z2}) | FloorsY=[${floorYs.join(',') || y1}] Roof=y${y2}(${roofMat}) | ${walls.join(' ; ')}${stairLocs.length ? ` | Stairs=[${stairLocs.join(',')}]` : ''}${interiorTech.length ? ` | InteriorFixtures=[${interiorTech.join(', ')}]` : ''}`;
  }

  public getStructureBlueprintsSummary(): string {
    if (this.structureMemory.length === 0) return '';
    const recent = this.structureMemory.slice(-6);
    const lines = recent.map((s) => `- ${this.inspectStructureBlueprint(s)}`);
    let joined = lines.join('\n');
    if (joined.length > 2600) {
      joined = joined.slice(0, 2580) + '…';
    }
    return joined;
  }

  public auditStructureArea(
    rx1: number,
    ry1: number,
    rz1: number,
    rx2: number,
    ry2: number,
    rz2: number
  ): string {
    const x1 = Math.max(WORLD_MIN_XZ, Math.min(rx1, rx2));
    const x2 = Math.min(WORLD_MAX_XZ, Math.max(rx1, rx2));
    const y1 = Math.max(1, Math.min(ry1, ry2));
    const y2 = Math.min(WORLD_MAX_Y, Math.max(ry1, ry2));
    const z1 = Math.max(WORLD_MIN_XZ, Math.min(rz1, rz2));
    const z2 = Math.min(WORLD_MAX_XZ, Math.max(rz1, rz2));

    const w = x2 - x1 + 1;
    const h = y2 - y1 + 1;
    const d = z2 - z1 + 1;
    const area = Math.max(1, w * d);
    const stepXZ = area > 2500 ? 2 : 1;

    let solidBlocks = 0;
    let glassBlocks = 0;
    let lightsCount = 0;
    let switchesCount = 0;
    let ironDoorCount = 0;
    let groundDoorAirCols = 0;

    let interiorSampleCols = 0;
    let interiorAirCols = 0;
    let roofCoveredCols = 0;
    let totalClearHeights = 0;
    let floatingCorners = 0;

    const corners: Array<[number, number]> = [
      [x1, z1],
      [x2, z1],
      [x1, z2],
      [x2, z2],
    ];
    for (const [cx, cz] of corners) {
      const below = y1 > 1 ? this.getBlock(cx, y1 - 1, cz) : null;
      const base = this.getBlock(cx, y1, cz);
      if (base && !below && y1 > 2) {
        floatingCorners++;
      }
    }

    for (let x = x1; x <= x2; x += stepXZ) {
      for (let z = z1; z <= z2; z += stepXZ) {
        const isEdge = x === x1 || x === x2 || z === z1 || z === z2;
        let colTopSolid = -1;
        let maxAirSpan = 0;
        let curAirSpan = 0;

        for (let y = y1; y <= y2; y++) {
          const blk = this.getBlock(x, y, z);
          if (blk) {
            solidBlocks++;
            colTopSolid = y;
            if (curAirSpan > maxAirSpan) maxAirSpan = curAirSpan;
            curAirSpan = 0;
            if (blk.type === 'glass' || blk.type === 'tinted_glass') glassBlocks++;
            if (
              blk.type === 'redstone_lamp' ||
              blk.type === 'lantern' ||
              blk.type === 'glowstone' ||
              blk.type === 'ceiling_bulb' ||
              blk.type === 'led_panel' ||
              blk.type === 'neon_cyan' ||
              blk.type === 'neon_magenta'
            ) {
              lightsCount++;
            }
            if (
              blk.type === 'redstone_lever' ||
              blk.type === 'redstone_button' ||
              blk.type === 'redstone_plate'
            ) {
              switchesCount++;
            }
            if (blk.type === 'iron_door') ironDoorCount++;
          } else {
            curAirSpan++;
          }
        }
        if (curAirSpan > maxAirSpan) maxAirSpan = curAirSpan;

        if (!isEdge) {
          interiorSampleCols++;
          if (maxAirSpan >= 2) interiorAirCols++;
          if (colTopSolid >= Math.max(y1 + 2, y2 - 2)) {
            roofCoveredCols++;
          }
          totalClearHeights += maxAirSpan;
        } else if (y1 + 2 <= y2) {
          const inDx = x === x1 ? 1 : x === x2 ? -1 : 0;
          const inDz = z === z1 ? 1 : z === z2 ? -1 : 0;
          const hasPassableAtBase = (fy: number): boolean => {
            if (fy + 2 > y2) return false;
            const b1 = this.isSolidAt(x, fy + 1, z);
            const b2 = this.isSolidAt(x, fy + 2, z);
            const b0 = this.isSolidAt(x, fy, z);
            if (b1 || b2 || !b0) return false;
            // Verify at least 1 block inward is also clear at head height
            if (inDx !== 0 || inDz !== 0) {
              const nx = x + inDx;
              const nz = z + inDz;
              if (this.isSolidAt(nx, fy + 1, nz) && this.isSolidAt(nx, fy + 2, nz)) {
                return false;
              }
            }
            return true;
          };
          if (hasPassableAtBase(y1) || hasPassableAtBase(y1 + 1)) {
            groundDoorAirCols++;
          }
        }
      }
    }

    const roofCoveragePct =
      interiorSampleCols > 0 ? Math.round((roofCoveredCols / interiorSampleCols) * 100) : 100;
    const avgClearH =
      interiorSampleCols > 0 ? (totalClearHeights / interiorSampleCols).toFixed(1) : '0';

    const warnings: string[] = [];
    if (solidBlocks < 12) warnings.push('almost_empty_area');
    if (
      w >= 6 &&
      d >= 6 &&
      h >= 4 &&
      interiorSampleCols >= 4 &&
      interiorAirCols / interiorSampleCols < 0.18
    ) {
      warnings.push('solid_interior_no_room');
    }
    if (w >= 6 && d >= 6 && ironDoorCount === 0 && groundDoorAirCols === 0) {
      warnings.push('no_passable_ground_doorway_detected');
    }
    if (h >= 5 && w >= 6 && d >= 6 && roofCoveragePct < 35) {
      warnings.push(`low_roof_coverage(${roofCoveragePct}%)`);
    }
    if (h >= 6 && w >= 7 && d >= 7 && lightsCount === 0) {
      warnings.push('no_interior_or_exterior_lighting');
    }
    if (floatingCorners > 0) {
      warnings.push(`floating_corners(${floatingCorners})`);
    }

    return `Zone=(${x1},${y1},${z1})..(${x2},${y2},${z2}) [${w}x${h}x${d}] | SolidSample=${solidBlocks} Glass=${glassBlocks} Lights=${lightsCount} Switches=${switchesCount} DoorOpenings=${ironDoorCount > 0 ? `${ironDoorCount}ironDoors` : `${groundDoorAirCols}airCols`} | RoofCover=${roofCoveragePct}% AvgClearHeight=${avgClearH} | Flags=[${warnings.join(', ') || 'clean'}]`;
  }

  public ensureBuildingEntrance(
    rx1: number,
    ry1: number,
    rz1: number,
    rx2: number,
    ry2: number,
    rz2: number,
    playerX: number,
    playerZ: number,
    undoLog?: UndoRecord[]
  ): {
    fixed: boolean;
    hollowed: boolean;
    doorX?: number;
    doorY?: number;
    doorZ?: number;
  } {
    const x1 = Math.max(WORLD_MIN_XZ, Math.min(rx1, rx2));
    const x2 = Math.min(WORLD_MAX_XZ, Math.max(rx1, rx2));
    const y1 = Math.max(1, Math.min(ry1, ry2));
    const y2 = Math.min(WORLD_MAX_Y, Math.max(ry1, ry2));
    const z1 = Math.max(WORLD_MIN_XZ, Math.min(rz1, rz2));
    const z2 = Math.min(WORLD_MAX_XZ, Math.max(rz1, rz2));

    const w = x2 - x1 + 1;
    const h = y2 - y1 + 1;
    const d = z2 - z1 + 1;
    if (w < 5 || d < 5 || h < 4) {
      return { fixed: false, hollowed: false };
    }

    // Check interior hollowness & perimeter wall density
    let interiorCols = 0;
    let colsWithRoomAir = 0;
    for (let x = x1 + 1; x <= x2 - 1; x++) {
      for (let z = z1 + 1; z <= z2 - 1; z++) {
        interiorCols++;
        let run = 0;
        let maxRun = 0;
        for (let y = y1 + 1; y <= y2 - 1; y++) {
          if (!this.isSolidAt(x, y, z)) {
            run++;
            if (run > maxRun) maxRun = run;
          } else {
            run = 0;
          }
        }
        if (maxRun >= 2) colsWithRoomAir++;
      }
    }

    let perimeterCols = 0;
    let perimeterWallCols = 0;
    for (let x = x1; x <= x2; x++) {
      for (let z = z1; z <= z2; z++) {
        if (x !== x1 && x !== x2 && z !== z1 && z !== z2) continue;
        perimeterCols++;
        if (this.isSolidAt(x, y1 + 1, z) || this.isSolidAt(x, y1 + 2, z)) {
          perimeterWallCols++;
        }
      }
    }

    let hollowed = false;
    // If AI built an enclosed box without hollow:true, carve clean interior room preserving floor (y1) & roof (y2)
    if (
      interiorCols >= 9 &&
      colsWithRoomAir === 0 &&
      perimeterWallCols >= Math.ceil(perimeterCols * 0.55)
    ) {
      const keepSet = new Set<BlockType>([
        'iron_door',
        'redstone_lever',
        'redstone_button',
        'redstone_plate',
        'redstone_torch',
        'redstone_wire',
        'redstone_repeater',
        'redstone_lamp',
        'ceiling_bulb',
        'led_panel',
        'lantern',
        'glowstone',
      ]);
      let carvedInterior = 0;
      const roofKeepY = y2 >= y1 + 3 ? y2 - 1 : y2;
      for (let x = x1 + 1; x <= x2 - 1; x++) {
        for (let z = z1 + 1; z <= z2 - 1; z++) {
          for (let y = y1 + 1; y <= roofKeepY; y++) {
            const blk = this.getBlock(x, y, z);
            if (!blk || keepSet.has(blk.type)) continue;
            if (this.removeBlock(x, y, z, undoLog)) {
              carvedInterior++;
            }
          }
        }
      }
      hollowed = carvedInterior > 0;
    }

    // Find dominant walkable interior floor Y
    let walkFloorY = y1;
    let bestFloorScore = -1;
    const maxCandidateFloor = Math.min(y2 - 2, y1 + 3);
    for (let fy = y1; fy <= maxCandidateFloor; fy++) {
      let score = 0;
      for (let x = x1 + 1; x <= x2 - 1; x++) {
        for (let z = z1 + 1; z <= z2 - 1; z++) {
          if (
            this.isSolidAt(x, fy, z) &&
            !this.isSolidAt(x, fy + 1, z) &&
            !this.isSolidAt(x, fy + 2, z)
          ) {
            score++;
          }
        }
      }
      if (score > bestFloorScore) {
        bestFloorScore = score;
        walkFloorY = fy;
      }
    }

    // No open interior room space exists at all -> do not randomly punch into solid sculptures
    if (bestFloorScore <= 0) {
      if (hollowed) this.syncMeshes();
      return { fixed: hollowed, hollowed };
    }

    const isPassBlocked = (x: number, y: number, z: number): boolean => {
      if (!inWorldBounds(x, y, z)) return true;
      if (!this.isSolidAt(x, y, z)) return false;
      const blk = this.getBlock(x, y, z);
      return blk?.type !== 'iron_door';
    };

    const isWalkableAtFloor = (x: number, fy: number, z: number): boolean => {
      if (!inWorldBounds(x, fy, z)) return false;
      return (
        this.isSolidAt(x, fy, z) &&
        !isPassBlocked(x, fy + 1, z) &&
        !isPassBlocked(x, fy + 2, z)
      );
    };

    // Identify deep interior floor cells we want player to be able to walk into
    const isInteriorRoomCell = (x: number, z: number): boolean =>
      x >= x1 + 1 && x <= x2 - 1 && z >= z1 + 1 && z <= z2 - 1;

    // Run 2D BFS from 2-block outer ring around structure to check if ANY interior room cell is reachable
    const ox1 = Math.max(WORLD_MIN_XZ, x1 - 2);
    const ox2 = Math.min(WORLD_MAX_XZ, x2 + 2);
    const oz1 = Math.max(WORLD_MIN_XZ, z1 - 2);
    const oz2 = Math.min(WORLD_MAX_XZ, z2 + 2);
    const spanX = ox2 - ox1 + 1;
    const spanZ = oz2 - oz1 + 1;

    const visitedFloor = new Int16Array(spanX * spanZ).fill(-999);
    const queueX: number[] = [];
    const queueZ: number[] = [];
    const queueFy: number[] = [];
    let hasExteriorOpenApproach = false;

    const trySeed = (x: number, z: number) => {
      const idx = (x - ox1) * spanZ + (z - oz1);
      if (visitedFloor[idx] !== -999) return;
      for (const fy of [
        walkFloorY,
        walkFloorY - 1,
        walkFloorY + 1,
        walkFloorY - 2,
        walkFloorY + 2,
      ]) {
        if (fy >= 1 && fy + 2 <= WORLD_MAX_Y && isWalkableAtFloor(x, fy, z)) {
          visitedFloor[idx] = fy;
          queueX.push(x);
          queueZ.push(z);
          queueFy.push(fy);
          hasExteriorOpenApproach = true;
          return;
        }
      }
    };

    for (let x = ox1; x <= ox2; x++) {
      trySeed(x, oz1);
      trySeed(x, oz2);
    }
    for (let z = oz1; z <= oz2; z++) {
      trySeed(ox1, z);
      trySeed(ox2, z);
    }

    // If completely sealed inside underground stone on the outer ring, don't carve bogus side doors
    if (!hasExteriorOpenApproach) {
      if (hollowed) this.syncMeshes();
      return { fixed: hollowed, hollowed };
    }

    let head = 0;
    let reachableInterior = false;
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    while (head < queueX.length) {
      const cx = queueX[head];
      const cz = queueZ[head];
      const curFy = queueFy[head];
      head++;

      if (isInteriorRoomCell(cx, cz) && Math.abs(curFy - walkFloorY) <= 1) {
        reachableInterior = true;
        break;
      }

      for (const [dx, dz] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < ox1 || nx > ox2 || nz < oz1 || nz > oz2) continue;
        const nIdx = (nx - ox1) * spanZ + (nz - oz1);
        if (visitedFloor[nIdx] !== -999) continue;

        for (const df of [0, -1, 1]) {
          const nFy = curFy + df;
          if (nFy < 1 || nFy + 2 > WORLD_MAX_Y) continue;
          if (isWalkableAtFloor(nx, nFy, nz)) {
            visitedFloor[nIdx] = nFy;
            queueX.push(nx);
            queueZ.push(nz);
            queueFy.push(nFy);
            break;
          }
        }
      }
    }

    if (reachableInterior) {
      if (hollowed) this.syncMeshes();
      return { fixed: hollowed, hollowed };
    }

    // Player cannot enter! Pick the perimeter wall facing closest to the player
    const midX = Math.floor((x1 + x2) / 2);
    const midZ = Math.floor((z1 + z2) / 2);
    const candidates: Array<{
      axis: 'x' | 'z';
      wallCoord: number;
      inDir: number;
      dist: number;
    }> = [
      { axis: 'z', wallCoord: z2, inDir: -1, dist: Math.hypot(playerX - midX, playerZ - z2) },
      { axis: 'z', wallCoord: z1, inDir: 1, dist: Math.hypot(playerX - midX, playerZ - z1) },
      { axis: 'x', wallCoord: x2, inDir: -1, dist: Math.hypot(playerX - x2, playerZ - midZ) },
      { axis: 'x', wallCoord: x1, inDir: 1, dist: Math.hypot(playerX - x1, playerZ - midZ) },
    ];
    candidates.sort((a, b) => a.dist - b.dist);

    const doorH = Math.min(3, Math.max(2, y2 - walkFloorY));
    let carvedDoor = false;
    let outDoorX = midX;
    let outDoorZ = midZ;

    for (const wall of candidates) {
      // Pick best 2-block-wide center offset along this wall that has exterior open air & leads into interior air
      const spanMin = wall.axis === 'z' ? x1 + 1 : z1 + 1;
      const spanMax = wall.axis === 'z' ? x2 - 2 : z2 - 2;
      const centerPos = Math.max(spanMin, Math.min(spanMax, wall.axis === 'z' ? midX : midZ));
      const offsets = [0, -1, 1, -2, 2, -3, 3];
      let chosenStart = -999999;

      for (const off of offsets) {
        const p = centerPos + off;
        if (p < spanMin || p > spanMax) continue;

        // Check if exterior -1 or -2 in front of wall has open air approach
        let extClear = false;
        for (const extStep of [-1, -2]) {
          const ex = wall.axis === 'z' ? p : wall.wallCoord + wall.inDir * extStep;
          const ez = wall.axis === 'z' ? wall.wallCoord + wall.inDir * extStep : p;
          if (!this.isSolidAt(ex, walkFloorY + 1, ez) && !this.isSolidAt(ex, walkFloorY + 2, ez)) {
            extClear = true;
            break;
          }
        }
        if (!extClear) continue;

        // Check if stepping 1..4 blocks inward reaches open room air
        let intClear = false;
        for (let inStep = 1; inStep <= 4; inStep++) {
          const ix = wall.axis === 'z' ? p : wall.wallCoord + wall.inDir * inStep;
          const iz = wall.axis === 'z' ? wall.wallCoord + wall.inDir * inStep : p;
          if (!isInteriorRoomCell(ix, iz)) break;
          if (
            !this.isSolidAt(ix, walkFloorY + 1, iz) &&
            !this.isSolidAt(ix, walkFloorY + 2, iz)
          ) {
            intClear = true;
            break;
          }
        }
        if (intClear) {
          chosenStart = p;
          break;
        }
      }

      if (chosenStart === -999999) continue;

      // Determine how deep inward we must clear before reaching open interior air
      let maxInStep = 1;
      for (let inStep = 1; inStep <= 5; inStep++) {
        const ix0 = wall.axis === 'z' ? chosenStart : wall.wallCoord + wall.inDir * inStep;
        const iz0 = wall.axis === 'z' ? wall.wallCoord + wall.inDir * inStep : chosenStart;
        const ix1 = wall.axis === 'z' ? chosenStart + 1 : ix0;
        const iz1 = wall.axis === 'z' ? iz0 : chosenStart + 1;
        if (!isInteriorRoomCell(ix0, iz0)) break;
        const clear0 =
          !this.isSolidAt(ix0, walkFloorY + 1, iz0) && !this.isSolidAt(ix0, walkFloorY + 2, iz0);
        const clear1 =
          !this.isSolidAt(ix1, walkFloorY + 1, iz1) && !this.isSolidAt(ix1, walkFloorY + 2, iz1);
        maxInStep = inStep;
        if (clear0 && clear1) break;
      }

      // Carve a clean 2-wide x 3-tall doorway + threshold floor + entry step if needed
      const sampleFloor =
        this.getBlock(
          wall.axis === 'z' ? chosenStart : wall.wallCoord + wall.inDir,
          walkFloorY,
          wall.axis === 'z' ? wall.wallCoord + wall.inDir : chosenStart
        )?.type ?? 'cobblestone';

      for (let step = -2; step <= maxInStep; step++) {
        for (let lane = 0; lane <= 1; lane++) {
          const cx =
            wall.axis === 'z' ? chosenStart + lane : wall.wallCoord + wall.inDir * step;
          const cz =
            wall.axis === 'z' ? wall.wallCoord + wall.inDir * step : chosenStart + lane;
          if (!inWorldBounds(cx, walkFloorY, cz)) continue;

          // Carve wall & porch obstacles from step -2..maxInStep
          const clearTop = step >= 0 ? walkFloorY + doorH : walkFloorY + Math.min(2, doorH);
          for (let cy = walkFloorY + 1; cy <= clearTop; cy++) {
            const blk = this.getBlock(cx, cy, cz);
            if (blk && blk.type !== 'redstone_lamp' && blk.type !== 'lantern') {
              if (this.removeBlock(cx, cy, cz, undoLog)) {
                carvedDoor = true;
              }
            }
          }

          // Ensure walkable floor at threshold (step 0..maxInStep) and smooth step outside (step -1)
          if (step >= 0 && !this.isSolidAt(cx, walkFloorY, cz)) {
            this.setBlock(cx, walkFloorY, cz, sampleFloor, true, undoLog);
          } else if (step === -1 && !this.isSolidAt(cx, walkFloorY, cz)) {
            const extSurf = this.getSurfaceY(cx, cz);
            if (walkFloorY - extSurf >= 1 && walkFloorY - extSurf <= 3) {
              this.setBlock(cx, walkFloorY - 1, cz, 'cobblestone', true, undoLog);
            }
          }
        }
      }

      outDoorX = wall.axis === 'z' ? chosenStart : wall.wallCoord;
      outDoorZ = wall.axis === 'z' ? wall.wallCoord : chosenStart;
      break;
    }

    if (carvedDoor || hollowed) {
      this.syncMeshes();
    }
    return {
      fixed: carvedDoor || hollowed,
      hollowed,
      doorX: carvedDoor ? outDoorX : undefined,
      doorY: carvedDoor ? walkFloorY + 1 : undefined,
      doorZ: carvedDoor ? outDoorZ : undefined,
    };
  }

  public getWorldAtlasSummary(playerX: number, playerZ: number): string {
    const sectors: Array<{ name: string; x: number; z: number; note: string }> = [
      { name: 'Central Plain', x: 0, z: 0, note: '~60x60 flat grass clearing' },
      { name: 'North Meadow', x: 0, z: -72, note: 'rolling hills & flower meadow' },
      { name: 'South Valley', x: 0, z: 72, note: 'open grass valley' },
      { name: 'East Woodland', x: 64, z: -56, note: 'forest + ancient ruin tower' },
      { name: 'West River', x: -34, z: 0, note: 'bridge crossing river@x=-42' },
      { name: 'SW Harbor Cove', x: -64, z: 76, note: 'wooden pier & harbor bay' },
      { name: 'Desert Oasis', x: 68, z: 68, note: 'sand dunes, oasis@(78,68), mesa@(92,38)' },
      { name: 'NW Alpine Foothills', x: -58, z: -52, note: 'highland slopes toward snow peaks@(-85,-85)' },
      { name: 'NW Glacier Peaks', x: -168, z: -168, note: 'outer frozen ice peaks & diamond spires' },
      { name: 'NE Redwood Canyon', x: 168, z: -168, note: 'tall ancient redwoods & emerald cliffs' },
      { name: 'SE Volcanic Caldera', x: 168, z: 168, note: 'basalt badlands & active lava volcano' },
      { name: 'SW Coral Archipelago', x: -168, z: 168, note: 'turquoise coral sea, islands & lighthouse' },
    ];
    const parts = sectors.map((s) => {
      const sy = this.getSurfaceY(s.x, s.z);
      const topType = this.getBlock(s.x, sy, s.z)?.type ?? 'grass';
      const dist = Math.round(Math.hypot(s.x - playerX, s.z - playerZ));
      return `${s.name}@(${s.x},${sy},${s.z})[${topType},${dist}m]: ${s.note}`;
    });
    return `Bounds XZ [${WORLD_MIN_XZ}..${WORLD_MAX_XZ}], Y [1..${WORLD_MAX_Y}]. Sectors: ${parts.join(' | ')}`;
  }

  public getPlacedStructuresSummary(): string {
    const parts: string[] = [];
    if (this.landmarks.length > 0) {
      parts.push(
        this.landmarks
          .slice(-20)
          .map((l) => `${l.name}@(${l.x},${l.y},${l.z})`)
          .join(', ')
      );
    }

    if (this.aiEntries.size > 0) {
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      const typeCounts = new Map<BlockType, number>();
      for (const b of this.aiEntries.values()) {
        if (b.x < minX) minX = b.x;
        if (b.x > maxX) maxX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.y > maxY) maxY = b.y;
        if (b.z < minZ) minZ = b.z;
        if (b.z > maxZ) maxZ = b.z;
        typeCounts.set(b.type, (typeCounts.get(b.type) ?? 0) + 1);
      }
      const topTypes = [...typeCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([t, c]) => `${t}:${c}`)
        .join(', ');
      parts.push(
        `${this.aiEntries.size} placed blocks spanning (${minX},${minY},${minZ})..(${maxX},${maxY},${maxZ}) [${topTypes}]`
      );
    }

    return parts.join(' | ');
  }

  public getExplosivesAndSwitchesSummary(refX: number, refZ: number): string {
    const entries = this.getRedstoneEntries();
    if (entries.length === 0) return '';

    const explosives = entries.filter(
      (e) => e.type === 'nuke_core' || e.type === 'tnt' || e.type === 'thruster'
    );
    const switches = entries.filter(
      (e) =>
        e.type === 'redstone_lever' ||
        e.type === 'redstone_button' ||
        e.type === 'redstone_plate' ||
        e.type === 'weather_beacon'
    );
    const wires = entries.filter((e) => e.type === 'redstone_wire');

    if (explosives.length === 0 && switches.length === 0) return '';

    // Cluster nearby explosives (within 5m Manhattan/Euclidean) so big bombs read cleanly
    const visited = new Set<number>();
    const clusters: Array<{
      kind: 'nuke' | 'tnt' | 'missile';
      cx: number;
      cy: number;
      cz: number;
      count: number;
      dist: number;
    }> = [];

    for (let i = 0; i < explosives.length; i++) {
      if (visited.has(i)) continue;
      const seed = explosives[i];
      visited.add(i);
      const q = [seed];
      const members = [seed];
      let hasNuke = seed.type === 'nuke_core';
      let hasThruster = seed.type === 'thruster';
      while (q.length > 0 && members.length < 180) {
        const cur = q.shift()!;
        for (let j = 0; j < explosives.length; j++) {
          if (visited.has(j)) continue;
          const other = explosives[j];
          if (
            Math.abs(other.x - cur.x) <= 4 &&
            Math.abs(other.y - cur.y) <= 4 &&
            Math.abs(other.z - cur.z) <= 4
          ) {
            visited.add(j);
            q.push(other);
            members.push(other);
            if (other.type === 'nuke_core') hasNuke = true;
            if (other.type === 'thruster') hasThruster = true;
          }
        }
      }
      let sx = 0,
        sy = 0,
        sz = 0;
      for (const m of members) {
        sx += m.x;
        sy += m.y;
        sz += m.z;
      }
      const cx = Math.round(sx / members.length);
      const cy = Math.round(sy / members.length);
      const cz = Math.round(sz / members.length);
      clusters.push({
        kind: hasThruster ? 'missile' : hasNuke ? 'nuke' : 'tnt',
        cx,
        cy,
        cz,
        count: members.length,
        dist: Math.round(Math.hypot(cx - refX, cz - refZ)),
      });
    }

    clusters.sort((a, b) => a.dist - b.dist);
    const switchList = [...switches]
      .sort(
        (a, b) =>
          Math.hypot(a.x - refX, a.z - refZ) - Math.hypot(b.x - refX, b.z - refZ)
      )
      .slice(0, 14);

    const out: string[] = [];
    if (clusters.length > 0) {
      const cTexts = clusters.slice(0, 8).map((c) => {
        // Find nearest switch or wire connection
        const nearSw = switchList.find(
          (s) => Math.hypot(s.x - c.cx, s.z - c.cz) <= 22 && Math.abs(s.y - c.cy) <= 10
        );
        const hasWireNear = wires.some(
          (w) => Math.hypot(w.x - c.cx, w.z - c.cz) <= 5 && Math.abs(w.y - c.cy) <= 4
        );
        const tag = nearSw
          ? `switch@${nearSw.type}(${nearSw.x},${nearSw.y},${nearSw.z})${nearSw.powered ? '[ON]' : '[OFF]'}`
          : hasWireNear
          ? 'wired(no switch!)'
          : 'UNWIRED(no switch)';
        const label =
          c.kind === 'missile'
            ? 'Rocket/Missile'
            : c.kind === 'nuke'
            ? 'AtomBomb/Nuke'
            : 'Bomb/TNT';
        return `${label}(${c.count}blk)@(${c.cx},${c.cy},${c.cz})[${c.dist}m, ${tag}]`;
      });
      out.push(`Bombs/Rockets: ${cTexts.join('; ')}`);
    }

    if (switchList.length > 0) {
      const sTexts = switchList.map(
        (s) => `${s.type}@(${s.x},${s.y},${s.z})[${s.powered ? 'ON' : 'OFF'}]`
      );
      out.push(`Switches: ${sTexts.join(', ')}`);
    }

    return out.join(' | ');
  }

  public exportDiffs(): SerializedVoxelDiff[] {
    const diffs: SerializedVoxelDiff[] = [];
    for (const idx of this.modifiedKeys) {
      const [sx, sy, sz] = idxToCoords(idx);
      const b = this.blocks.get(idx);
      if (b) {
        diffs.push({
          x: b.x,
          y: b.y,
          z: b.z,
          type: b.type,
          shape: b.shape !== 'cube' ? b.shape : undefined,
          facing: b.facing && b.facing !== 'n' ? b.facing : undefined,
          byAI: b.byAI || undefined,
        });
      } else {
        diffs.push({ x: sx, y: sy, z: sz, type: null });
      }
    }
    return diffs;
  }

  public applyDiffs(diffs: SerializedVoxelDiff[]) {
    for (const d of diffs) {
      if (d.type === null) {
        this.removeBlock(d.x, d.y, d.z);
      } else {
        this.setBlock(
          d.x,
          d.y,
          d.z,
          d.type,
          Boolean(d.byAI),
          undefined,
          d.shape ?? 'cube',
          d.facing ?? 'n',
          false
        );
      }
    }
    for (const key of this.meshes.keys()) {
      this.dirtyBuckets.add(key);
    }
    this.syncMeshes();
    this.syncFlora();
  }

  public getModifiedBlockCount(): number {
    return this.modifiedKeys.size;
  }

  public resetWorld(preset: WorldPreset = this.currentPreset) {
    this.currentPreset = preset;
    this.blocks.clear();
    this.bucketEntries.clear();
    this.aiEntries.clear();
    this.solidGrid.fill(0);
    this.opaqueGrid.fill(0);
    this.undergroundTopY.fill(0);
    this.carvedUnderground.clear();
    this.redstoneKeys.clear();
    this.lightSourceKeys.clear();
    this.modifiedKeys.clear();
    this.floraEntries.length = 0;
    this.undoStack.length = 0;
    this.landmarks.length = 0;
    this.structureMemory.length = 0;
    for (const key of this.meshes.keys()) {
      this.dirtyBuckets.add(key);
    }
    this.generateInitialWorld(preset);
    this.syncMeshes();
    this.syncFlora();
  }

  private fillVirtualUndergroundColumn(x: number, z: number, topExclusive: number) {
    const clampedTop = Math.max(1, Math.min(WORLD_MAX_Y, topExclusive));
    this.undergroundTopY[colIndex(x, z)] = clampedTop;
    const base = ((x - WORLD_MIN_XZ) * GRID_SPAN_XZ + (z - WORLD_MIN_XZ)) * GRID_SPAN_Y;
    for (let y = 0; y < clampedTop; y++) {
      this.solidGrid[base + y] = 1;
      this.opaqueGrid[base + y] = 1;
    }
  }

  private generateInitialWorld(preset: WorldPreset = 'classic') {
    this.isGenerating = true;
    const treePositions: Array<[number, number, number, boolean]> = [];
    const flowerPalette = ['#ef4444', '#facc15', '#38bdf8', '#f472b6', '#ffffff'];

    if (preset === 'flat') {
      const topY = WORLD_BASE_SURFACE_Y;
      for (let x = WORLD_MIN_XZ; x <= WORLD_MAX_XZ; x++) {
        for (let z = WORLD_MIN_XZ; z <= WORLD_MAX_XZ; z++) {
          this.fillVirtualUndergroundColumn(x, z, topY - 1);
          this.setBlock(x, topY - 1, z, 'dirt', false, undefined, 'cube', 'n', false);
          this.setBlock(x, topY, z, 'grass', false, undefined, 'cube', 'n', false);
          const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
          if (Math.hypot(x, z) > 8 && hash > 0.94 && this.floraEntries.length < MAX_FLORA) {
            this.floraEntries.push({
              x,
              y: topY + 1,
              z,
              kind: hash > 0.97 ? 'flower' : 'tuft',
              petalColor: flowerPalette[Math.floor((hash * 100) % flowerPalette.length)],
              rot: hash * Math.PI * 2,
              scale: 0.9,
            });
          }
        }
      }
      for (const key of this.meshes.keys()) {
        this.dirtyBuckets.add(key);
      }
      this.isGenerating = false;
      return;
    }

    for (let x = WORLD_MIN_XZ; x <= WORLD_MAX_XZ; x++) {
      for (let z = WORLD_MIN_XZ; z <= WORLD_MAX_XZ; z++) {
        const distCenter = Math.hypot(x, z);
        const edgeDist = Math.max(Math.abs(x), Math.abs(z));
        const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;

        const isOuterFrontier = edgeDist > 128;
        const isOuterNW = isOuterFrontier && x <= 0 && z <= 0;
        const isOuterNE = isOuterFrontier && x > 0 && z <= 0;
        const isOuterSE = isOuterFrontier && x > 0 && z > 0;
        const isOuterSW = isOuterFrontier && x <= 0 && z > 0;

        const isAlpine = preset === 'alpine' ? distCenter > 26 : preset === 'classic' && x < -42 && z < -36;
        const isDesert = preset === 'desert' ? distCenter > 22 : preset === 'classic' && x > 40 && z > 30;
        const isWoodland = preset === 'classic' && x > 36 && z < -32;
        const isHarborCove = preset === 'classic' && x < -42 && z > 38;

        // Winding river through western side into SW harbor cove
        const riverCenterX = -42 + Math.sin(z * 0.055) * 6.5;
        const riverDist = Math.abs(x - riverCenterX);
        const isRiver = !isOuterFrontier && !isAlpine && riverDist < 2.8 && z > -76 && z < 110;
        const isRiverBank = !isOuterFrontier && !isAlpine && !isRiver && riverDist < 4.4 && z > -78 && z < 112;

        // Oasis pond in desert + meadow pond + SW harbor bay + outer volcanic crater / coral sea
        const oasisDist = Math.hypot(x - 78, z - 68);
        const meadowPondDist = Math.hypot(x - 36, z - 44);
        const bayDist = Math.hypot(x - -82, z - 82);
        const volcanoDist = Math.hypot(x - 168, z - 168);
        const lighthouseIsleDist = Math.hypot(x - -168, z - 168);
        const coralAtollDist = Math.hypot(x - -152, z - 138);

        const isOasisWater = oasisDist < 5.6;
        const isOasisShore = !isOasisWater && oasisDist < 7.8;
        const isMeadowPond = meadowPondDist < 4.5;
        const isPondShore = !isMeadowPond && meadowPondDist < 6.2;
        const isBayWater = isHarborCove && bayDist < 21;
        const isBayShore = isHarborCove && !isBayWater && bayDist < 25;

        const isVolcanoCraterLava = isOuterSE && volcanoDist < 8.5;
        const isCoralSeaWater =
          isOuterSW &&
          edgeDist > 134 &&
          lighthouseIsleDist > 11.5 &&
          coralAtollDist > 7.5 &&
          Math.sin(x * 0.09) * Math.cos(z * 0.09) < 0.45;

        const isWater = isRiver || isOasisWater || isMeadowPond || isBayWater || isCoralSeaWater;
        const isShore = isRiverBank || isPondShore || isBayShore;

        if (isVolcanoCraterLava) {
          this.fillVirtualUndergroundColumn(x, z, WORLD_BASE_SURFACE_Y + 3);
          this.setBlock(x, WORLD_BASE_SURFACE_Y + 3, z, 'obsidian', false, undefined, 'cube', 'n', false);
          this.setBlock(x, WORLD_BASE_SURFACE_Y + 4, z, 'lava', false, undefined, 'cube', 'n', false);
          continue;
        }

        if (isWater) {
          this.fillVirtualUndergroundColumn(x, z, WORLD_WATER_Y - 1);
          if (isCoralSeaWater && hash > 0.92) {
            this.setBlock(
              x,
              WORLD_WATER_Y - 1,
              z,
              hash > 0.96 ? 'coral_ceramic' : 'cyan_ceramic',
              false,
              undefined,
              'cube',
              'n',
              false
            );
          } else {
            this.setBlock(x, WORLD_WATER_Y - 1, z, 'sand', false, undefined, 'cube', 'n', false);
          }
          this.setBlock(x, WORLD_WATER_Y, z, 'water', false, undefined, 'cube', 'n', false);
          if (hash > 0.9 && !isOasisWater && !isBayWater && !isCoralSeaWater && this.floraEntries.length < MAX_FLORA) {
            this.floraEntries.push({
              x,
              y: WORLD_WATER_Y + 1,
              z,
              kind: 'lily',
              petalColor: '#3c8c38',
              rot: hash * Math.PI * 2,
              scale: 0.85 + (hash % 0.25),
            });
          }
          continue;
        }

        // Base terrain elevation across 417x417 world with original -128..128 terrain untouched/unstretched
        const wave =
          Math.sin(x * 0.075) * Math.cos(z * 0.075) * 2.2 +
          Math.sin((x + z) * 0.04) * 1.6;
        const clearingBlend = THREE.MathUtils.smoothstep(distCenter, 30, 48);
        const ridge = edgeDist > 192 ? (edgeDist - 192) * 0.85 : 0;

        let height = Math.round(WORLD_BASE_SURFACE_Y + wave * clearingBlend + ridge);

        if (isOuterNW) {
          const glacierBlend = THREE.MathUtils.smoothstep(edgeDist, 128, 152);
          const spire = Math.abs(Math.sin(x * 0.14) * Math.cos(z * 0.14)) * 11;
          height = Math.round(height + glacierBlend * (9 + spire));
        } else if (isOuterNE) {
          const canyonBlend = THREE.MathUtils.smoothstep(edgeDist, 128, 150);
          const canyonWave = Math.sin(x * 0.065) * 4.5 + Math.cos(z * 0.085) * 3.5;
          height = Math.round(WORLD_BASE_SURFACE_Y + 3 + canyonWave * canyonBlend + ridge * 0.6);
        } else if (isOuterSE) {
          const rimLift = volcanoDist < 22 ? (22 - volcanoDist) * 0.9 : 0;
          const basaltBump = Math.sin(x * 0.12) * Math.cos(z * 0.11) * 2.4;
          height = Math.round(WORLD_BASE_SURFACE_Y + 2 + basaltBump + rimLift + ridge * 0.5);
        } else if (isOuterSW) {
          height = lighthouseIsleDist < 11.5 ? WORLD_BASE_SURFACE_Y + 2 : WORLD_BASE_SURFACE_Y;
        } else if (isAlpine) {
          const mountainFactor =
            THREE.MathUtils.smoothstep(-x, 42, 98) *
            THREE.MathUtils.smoothstep(-z, 36, 94);
          const crag = Math.sin(x * 0.19) * Math.cos(z * 0.19) * 2.8;
          height = Math.round(height + mountainFactor * 13.0 + crag * mountainFactor);
        } else if (isDesert) {
          const dune =
            Math.sin(x * 0.1 + z * 0.065) * 2.1 + Math.cos(z * 0.14) * 1.0;
          const mesaDist = Math.hypot(x - 92, z - 38);
          const mesaLift = mesaDist < 9.5 ? 6 : mesaDist < 13.5 ? 3 : 0;
          height = Math.round(WORLD_BASE_SURFACE_Y + dune * 0.9 + mesaLift + ridge * 0.55);
        }

        if (isShore || isOasisShore) {
          height = WORLD_WATER_Y;
        }
        height = Math.max(WORLD_WATER_Y, Math.min(WORLD_BASE_SURFACE_Y + 30, height));

        // 30+ layers deep underground virtualized with zero lag; top 2 visible crust layers materialized upfront
        const crustBottom = Math.max(1, height - 1);
        this.fillVirtualUndergroundColumn(x, z, crustBottom);

        for (let y = crustBottom; y <= height; y++) {
          if (y < height) {
            if (isOuterNW) {
              this.setBlock(x, y, z, 'stone', false, undefined, 'cube', 'n', false);
            } else if (isOuterSE) {
              this.setBlock(x, y, z, volcanoDist < 20 ? 'obsidian' : 'slate', false, undefined, 'cube', 'n', false);
            } else if (isOuterSW) {
              this.setBlock(x, y, z, 'sand', false, undefined, 'cube', 'n', false);
            } else if (isAlpine && height >= WORLD_BASE_SURFACE_Y + 6) {
              this.setBlock(x, y, z, 'stone', false, undefined, 'cube', 'n', false);
            } else if (isDesert && !isOasisShore) {
              this.setBlock(
                x,
                y,
                z,
                Math.hypot(x - 92, z - 38) < 14 ? 'terracotta' : 'sand',
                false,
                undefined,
                'cube',
                'n',
                false
              );
            } else {
              this.setBlock(
                x,
                y,
                z,
                isShore ? 'sand' : 'dirt',
                false,
                undefined,
                'cube',
                'n',
                false
              );
            }
          } else {
            let topType: BlockType = 'grass';
            if (isOuterNW) {
              topType =
                height >= WORLD_BASE_SURFACE_Y + 13 && hash > 0.94
                  ? 'diamond'
                  : height >= WORLD_BASE_SURFACE_Y + 9
                  ? 'sky_ceramic'
                  : 'wool_white';
            } else if (isOuterNE) {
              topType =
                height >= WORLD_BASE_SURFACE_Y + 7 && hash > 0.95
                  ? 'emerald'
                  : height >= WORLD_BASE_SURFACE_Y + 5
                  ? 'mossy_stone'
                  : 'grass';
            } else if (isOuterSE) {
              topType =
                volcanoDist < 13
                  ? 'obsidian'
                  : volcanoDist < 22
                  ? 'slate'
                  : hash > 0.85
                  ? 'terracotta'
                  : 'slate';
            } else if (isOuterSW) {
              topType = lighthouseIsleDist < 8 ? 'grass' : 'sand';
            } else if (isAlpine) {
              topType =
                height >= WORLD_BASE_SURFACE_Y + 9
                  ? 'wool_white'
                  : height >= WORLD_BASE_SURFACE_Y + 6
                  ? 'stone'
                  : ridge > 2.4
                  ? 'cobblestone'
                  : 'grass';
            } else if (isDesert) {
              if (isOasisShore) {
                topType = 'grass';
              } else if (Math.hypot(x - 92, z - 38) < 13) {
                topType = 'terracotta';
              } else {
                topType = 'sand';
              }
            } else if (isShore) {
              topType = 'sand';
            } else if (ridge > 2.8) {
              topType = 'mossy_stone';
            }
            this.setBlock(x, y, z, topType, false, undefined, 'cube', 'n', false);
          }
        }

        const insideMargin =
          x > WORLD_MIN_XZ + 4 &&
          x < WORLD_MAX_XZ - 4 &&
          z > WORLD_MIN_XZ + 4 &&
          z < WORLD_MAX_XZ - 4;

        if (!insideMargin || isShore || ridge > 2.4) continue;

        if (isOuterSE) {
          if (volcanoDist >= 10 && volcanoDist < 14 && hash > 0.92) {
            this.setBlock(x, height + 1, z, 'fire', false, undefined, 'cube', 'n', false);
          }
          continue;
        }

        if (isOuterNW) {
          if (hash > 0.992 && height >= WORLD_BASE_SURFACE_Y + 10) {
            this.setBlock(x, height + 1, z, 'sky_ceramic', false, undefined, 'pillar', 'n', false);
            this.setBlock(x, height + 2, z, 'diamond', false, undefined, 'cone', 'n', false);
          }
          continue;
        }

        if (isOuterSW) {
          if (lighthouseIsleDist >= 4 && hash > 0.96) {
            treePositions.push([x, height + 1, z, true]);
          }
          continue;
        }

        if (isDesert && !isOuterNE) {
          if (isOasisShore && hash > 0.9) {
            treePositions.push([x, height + 1, z, true]);
          } else if (!isOasisShore && height <= WORLD_BASE_SURFACE_Y + 2 && hash > 0.993) {
            this.setBlock(x, height + 1, z, 'leaves', false, undefined, 'pillar', 'n', false);
            this.setBlock(x, height + 2, z, 'leaves', false, undefined, 'pillar', 'n', false);
          }
          continue;
        }

        if (isAlpine && height >= WORLD_BASE_SURFACE_Y + 7 && !isOuterNE) continue;

        const treeThreshold = isOuterNE ? 0.955 : isWoodland ? 0.95 : 0.976;
        if (distCenter > 29 && hash > treeThreshold) {
          treePositions.push([x, height + 1, z, (isWoodland || isOuterNE) && hash > 0.978]);
        } else if (
          distCenter > 10 &&
          hash > 0.91 &&
          hash <= treeThreshold &&
          this.floraEntries.length < MAX_FLORA
        ) {
          const isFlower = hash > 0.955;
          this.floraEntries.push({
            x,
            y: height + 1,
            z,
            kind: isFlower ? 'flower' : 'tuft',
            petalColor: flowerPalette[Math.floor((hash * 100) % flowerPalette.length)],
            rot: hash * Math.PI * 2,
            scale: 0.85 + ((hash * 10) % 0.3),
          });
        }
      }
    }

    // Oak & tall canopy trees
    for (const [tx, ty, tz, isTall] of treePositions) {
      const isOuterRedwood = tx > 128 && tz <= 0;
      const trunkH = isOuterRedwood ? (isTall ? 9 : 7) : isTall ? 6 : 4 + Math.abs((tx + tz) % 2);
      for (let i = 0; i < trunkH; i++) {
        this.setBlock(tx, ty + i, tz, 'oak_log', false, undefined, 'cube', 'n', false);
      }
      for (let dy = trunkH - 1; dy <= trunkH + 1; dy++) {
        const rad = dy === trunkH + 1 ? 1 : 2;
        for (let dx = -rad; dx <= rad; dx++) {
          for (let dz = -rad; dz <= rad; dz++) {
            if (Math.abs(dx) === 2 && Math.abs(dz) === 2 && dy === trunkH) continue;
            if (dx === 0 && dz === 0 && dy < trunkH) continue;
            if (!this.getBlock(tx + dx, ty + dy, tz + dz)) {
              this.setBlock(
                tx + dx,
                ty + dy,
                tz + dz,
                'leaves',
                false,
                undefined,
                'cube',
                'n',
                false
              );
            }
          }
        }
      }
    }

    if (preset === 'classic') {
      // Two arched wooden bridges across the western river (z = -1..1 and z = -53..-51)
      for (const zCenter of [0, -52]) {
        const midX = Math.round(-42 + Math.sin(zCenter * 0.055) * 6.5);
        for (let bx = midX - 6; bx <= midX + 6; bx++) {
          const distFromMid = Math.abs(bx - midX);
          const bridgeY = distFromMid <= 2 ? WORLD_BASE_SURFACE_Y + 1 : WORLD_BASE_SURFACE_Y;
          for (let bz = zCenter - 1; bz <= zCenter + 1; bz++) {
            this.setBlock(bx, bridgeY, bz, 'oak_planks', false, undefined, 'cube', 'n', false);
            if (Math.abs(bz - zCenter) === 1 && distFromMid % 3 === 0) {
              this.setBlock(bx, bridgeY + 1, bz, 'oak_log', false, undefined, 'pillar', 'n', false);
              if (distFromMid === 3) {
                this.setBlock(bx, bridgeY + 2, bz, 'lantern', false, undefined, 'cube', 'n', false);
              }
            }
          }
        }
      }

      // Wooden pier at SW Harbor Bay (-72..-60, 82)
      for (let px = -72; px <= -60; px++) {
        for (let pz = 81; pz <= 83; pz++) {
          this.setBlock(px, WORLD_BASE_SURFACE_Y, pz, 'birch_planks', false, undefined, 'slab', 'n', false);
          if (px % 4 === 0 && Math.abs(pz - 82) === 1) {
            this.setBlock(px, WORLD_WATER_Y, pz, 'dark_oak', false, undefined, 'pillar', 'n', false);
            this.setBlock(px, WORLD_BASE_SURFACE_Y, pz, 'dark_oak', false, undefined, 'pillar', 'n', false);
            if (px === -72) {
              this.setBlock(px, WORLD_BASE_SURFACE_Y + 1, pz, 'lantern', false, undefined, 'cube', 'n', false);
            }
          }
        }
      }

      // Outer SW Coral Isle Lighthouse (-168, 168)
      const lhx = -168;
      const lhz = 168;
      const lhy = this.getSurfaceY(lhx, lhz);
      for (let h = 1; h <= 9; h++) {
        this.setBlock(
          lhx,
          lhy + h,
          lhz,
          h >= 8 ? 'lantern' : h % 2 === 0 ? 'wool_red' : 'wool_white',
          false,
          undefined,
          h === 9 ? 'cone' : 'cylinder',
          'n',
          false
        );
      }

      // Ancient mossy watchtower ruin in NE woodland (64, -56)
      const rx = 64;
      const rz = -56;
      const baseRuinY = this.getSurfaceY(rx, rz);
      for (let dx = -3; dx <= 3; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          this.setBlock(rx + dx, baseRuinY, rz + dz, 'mossy_stone', false, undefined, 'cube', 'n', false);
          const isEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
          const isCorner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
          if (isEdge && !(dx === 0 && dz === 3)) {
            const wallH = isCorner ? 6 : (dx + dz) % 2 === 0 ? 5 : 3;
            for (let h = 1; h <= wallH; h++) {
              this.setBlock(
                rx + dx,
                baseRuinY + h,
                rz + dz,
                isCorner && h === 6 ? 'slate' : 'mossy_stone',
                false,
                undefined,
                isCorner && h === 6 ? 'cone' : 'cube',
                'n',
                false
              );
            }
          }
        }
      }
      this.setBlock(rx, baseRuinY + 1, rz, 'dark_oak', false, undefined, 'pillar', 'n', false);
      this.setBlock(rx, baseRuinY + 2, rz, 'lantern', false, undefined, 'cube', 'n', false);
    }

    // Welcoming town lantern hearth & subtle cobblestone approach path on the flat central plain
    const postY = this.getSurfaceY(8, -6);
    this.setBlock(8, postY, -6, preset === 'desert' ? 'terracotta' : 'cobblestone', false, undefined, 'cube', 'n', false);
    this.setBlock(8, postY + 1, -6, 'dark_oak', false, undefined, 'pillar', 'n', false);
    this.setBlock(8, postY + 2, -6, 'dark_oak', false, undefined, 'pillar', 'n', false);
    this.setBlock(8, postY + 3, -6, 'lantern', false, undefined, 'cube', 'n', false);

    if (preset === 'classic') {
      for (let px = -34; px <= 14; px++) {
        if (px >= -2 && px <= 2) continue;
        const py = this.getSurfaceY(px, 0);
        if (py >= WORLD_WATER_Y && this.getBlock(px, py, 0)?.type === 'grass') {
          this.setBlock(px, py, 0, 'cobblestone', false, undefined, 'cube', 'n', false);
        }
      }
    }

    this.carveNaturalCaverns(preset);

    for (const key of this.meshes.keys()) {
      this.dirtyBuckets.add(key);
    }
    this.isGenerating = false;
  }

  private carveNaturalCaverns(preset: WorldPreset) {
    // 5 curated subterranean grottoes safely beneath thick rock roofs (y=3..11)
    const pockets: Array<{
      name: string;
      cx: number;
      cy: number;
      cz: number;
      rx: number;
      ry: number;
      rz: number;
      floorFluid: 'water' | 'lava' | null;
      crystalType: BlockType;
    }> = [
      {
        name: 'Alpine Crystal Cavern',
        cx: -66,
        cy: 7,
        cz: -60,
        rx: 10,
        ry: 4,
        rz: 9,
        floorFluid: 'water',
        crystalType: 'glowstone',
      },
      {
        name: 'Woodland Moss Grotto',
        cx: 68,
        cy: 6,
        cz: -64,
        rx: 9,
        ry: 4,
        rz: 9,
        floorFluid: 'water',
        crystalType: 'emerald',
      },
      {
        name: 'Oasis Sinkhole Cavern',
        cx: 74,
        cy: 6,
        cz: 74,
        rx: 9,
        ry: 4,
        rz: 8,
        floorFluid: 'water',
        crystalType: 'gold',
      },
      {
        name: 'Volcanic Magma Chamber',
        cx: preset === 'classic' ? 148 : 88,
        cy: 5,
        cz: preset === 'classic' ? 148 : 88,
        rx: 11,
        ry: 4,
        rz: 11,
        floorFluid: 'lava',
        crystalType: 'glowstone',
      },
      {
        name: 'Glacier Diamond Vault',
        cx: preset === 'classic' ? -148 : -84,
        cy: 6,
        cz: preset === 'classic' ? -148 : -84,
        rx: 10,
        ry: 4,
        rz: 10,
        floorFluid: null,
        crystalType: 'diamond',
      },
    ];

    const boundaryCoords: Array<[number, number, number]> = [];
    for (const p of pockets) {
      let carvedCount = 0;
      for (let x = p.cx - p.rx; x <= p.cx + p.rx; x++) {
        for (let z = p.cz - p.rz; z <= p.cz + p.rz; z++) {
          if (x <= WORLD_MIN_XZ + 4 || x >= WORLD_MAX_XZ - 4 || z <= WORLD_MIN_XZ + 4 || z >= WORLD_MAX_XZ - 4) {
            continue;
          }
          const roofTop = this.undergroundTopY[colIndex(x, z)] || WORLD_BASE_SURFACE_Y - 2;
          const maxSafeY = Math.min(11, roofTop - 6);
          for (let y = 3; y <= maxSafeY; y++) {
            const nx = (x - p.cx) / p.rx;
            const ny = (y - p.cy) / p.ry;
            const nz = (z - p.cz) / p.rz;
            const warp = Math.sin(x * 0.42 + z * 0.31) * 0.16 + Math.cos(y * 0.65 - x * 0.25) * 0.12;
            if (nx * nx + ny * ny + nz * nz + warp <= 0.85) {
              const idx = gridIndex(x, y, z);
              if (y === 3 && p.floorFluid) {
                this.setBlock(x, y, z, p.floorFluid, false, undefined, 'cube', 'n', false);
              } else {
                this.carvedUnderground.add(idx);
                this.solidGrid[idx] = 0;
                this.opaqueGrid[idx] = 0;
                boundaryCoords.push([x, y, z]);
              }
              carvedCount++;
            }
          }
        }
      }
      if (carvedCount > 0) {
        // Place crystal / glowstone accent cluster in cavern ceiling
        const ceilY = Math.min(11, p.cy + p.ry - 1);
        this.setBlock(p.cx, ceilY, p.cz, 'glowstone', false, undefined, 'cube', 'n', false);
        this.setBlock(p.cx + 2, ceilY - 1, p.cz - 1, p.crystalType, false, undefined, 'cube', 'n', false);
        this.landmarks.push({
          name: p.name,
          x: p.cx,
          y: p.cy,
          z: p.cz,
          summary: `Subterranean cavern at y=${p.cy}`,
        });
      }
    }

    for (const [bx, by, bz] of boundaryCoords) {
      this.revealUndergroundNeighbors(bx, by, bz);
    }
  }

  public dispose() {
    Object.values(this.shapeGeos).forEach((g) => g.dispose());
    this.floraStalkGeo.dispose();
    this.floraPetalsGeo.dispose();
    this.lilyGeo.dispose();
    this.floraStalkMat.dispose();
    this.floraPetalsMat.dispose();
    this.lilyMat.dispose();
  }
}
