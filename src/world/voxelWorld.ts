import * as THREE from 'three';
import {
  BLOCK_CATALOG,
  BLOCK_TYPES,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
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

const MAX_FLORA = 2400;

function getMaxInstances(type: BlockType, shape: BlockShape): number {
  if (shape !== 'cube') return 5500;
  if (type === 'stone') return 60000;
  if (type === 'grass' || type === 'dirt') return 40000;
  if (type === 'sand' || type === 'leaves') return 26000;
  if (
    type === 'cobblestone' ||
    type === 'brick' ||
    type === 'oak_planks' ||
    type === 'marble' ||
    type === 'slate' ||
    type === 'quartz_tile' ||
    type === 'birch_planks' ||
    type === 'dark_oak' ||
    type === 'glass' ||
    type === 'terracotta' ||
    type === 'mossy_stone' ||
    type === 'water' ||
    type === 'wool_white'
  ) {
    return 24000;
  }
  return 9000;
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

export class VoxelWorld {
  public readonly group = new THREE.Group();
  public readonly meshes = new Map<string, THREE.InstancedMesh>();
  public readonly meshArray: THREE.InstancedMesh[] = [];
  private readonly instanceToKey = new Map<string, string[]>();
  private readonly blocks = new Map<string, VoxelEntry>();
  private readonly redstoneKeys = new Set<string>();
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
  private readonly modifiedKeys = new Set<string>();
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

  public getBlock(x: number, y: number, z: number): VoxelEntry | undefined {
    return this.blocks.get(coordKey(x, y, z));
  }

  public getRedstoneEntries(): VoxelEntry[] {
    const out: VoxelEntry[] = [];
    for (const k of this.redstoneKeys) {
      const e = this.blocks.get(k);
      if (e) out.push(e);
    }
    return out;
  }

  public setBlockPowered(x: number, y: number, z: number, powered: boolean): boolean {
    const key = coordKey(x, y, z);
    const entry = this.blocks.get(key);
    if (!entry) return false;
    const prev = Boolean(entry.powered);
    if (prev === powered) return false;
    this.dirtyBuckets.add(this.bucketKey(entry.type, entry.shape, prev));
    entry.powered = powered;
    this.ensureMesh(entry.type, entry.shape, powered);
    this.dirtyBuckets.add(this.bucketKey(entry.type, entry.shape, powered));
    return true;
  }

  public isSolidAt(x: number, y: number, z: number): boolean {
    const b = this.blocks.get(coordKey(x, y, z));
    if (!b) return false;
    if (b.type === 'iron_door' && b.powered) return false;
    return BLOCK_CATALOG[b.type].solid;
  }

  public getSurfaceY(x: number, z: number): number {
    for (let y = WORLD_MAX_Y; y >= 0; y--) {
      const b = this.blocks.get(coordKey(x, y, z));
      if (b && BLOCK_CATALOG[b.type].solid && !(b.type === 'iron_door' && b.powered)) {
        return y;
      }
    }
    return 0;
  }

  private markNeighborBucketsDirty(x: number, y: number, z: number) {
    const offsets: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const [dx, dy, dz] of offsets) {
      const nb = this.blocks.get(coordKey(x + dx, y + dy, z + dz));
      if (nb) {
        this.dirtyBuckets.add(this.bucketKey(nb.type, nb.shape, nb.powered));
      }
    }
  }

  private isOpaqueCubeAt(x: number, y: number, z: number): boolean {
    const b = this.blocks.get(coordKey(x, y, z));
    if (!b) return false;
    return b.shape === 'cube' && !BLOCK_CATALOG[b.type].transparent;
  }

  private isCompletelyHidden(entry: VoxelEntry): boolean {
    if (entry.shape !== 'cube' || BLOCK_CATALOG[entry.type].transparent) {
      return false;
    }
    if (
      entry.x <= WORLD_MIN_XZ ||
      entry.x >= WORLD_MAX_XZ ||
      entry.z <= WORLD_MIN_XZ ||
      entry.z >= WORLD_MAX_XZ ||
      entry.y <= 0 ||
      entry.y >= WORLD_MAX_Y
    ) {
      return false;
    }
    return (
      this.isOpaqueCubeAt(entry.x + 1, entry.y, entry.z) &&
      this.isOpaqueCubeAt(entry.x - 1, entry.y, entry.z) &&
      this.isOpaqueCubeAt(entry.x, entry.y + 1, entry.z) &&
      this.isOpaqueCubeAt(entry.x, entry.y - 1, entry.z) &&
      this.isOpaqueCubeAt(entry.x, entry.y, entry.z + 1) &&
      this.isOpaqueCubeAt(entry.x, entry.y, entry.z - 1)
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
    if (
      x < WORLD_MIN_XZ ||
      x > WORLD_MAX_XZ ||
      z < WORLD_MIN_XZ ||
      z > WORLD_MAX_XZ ||
      y < 0 ||
      y > WORLD_MAX_Y
    ) {
      return false;
    }
    const key = coordKey(x, y, z);
    const existing = this.blocks.get(key);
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
        prevType: existing ? existing.type : null,
        prevShape: existing?.shape,
        prevFacing: existing?.facing,
      });
    }
    if (existing) {
      this.dirtyBuckets.add(this.bucketKey(existing.type, existing.shape, existing.powered));
    }
    const defaultPowered = type === 'redstone_torch';
    this.blocks.set(key, { x, y, z, type, shape, facing, byAI, powered: defaultPowered });
    if (!this.isGenerating) {
      this.modifiedKeys.add(key);
    }
    if (BLOCK_CATALOG[type].redstone) {
      this.redstoneKeys.add(key);
    } else {
      this.redstoneKeys.delete(key);
    }
    this.ensureMesh(type, shape, defaultPowered);
    this.dirtyBuckets.add(this.bucketKey(type, shape, defaultPowered));
    if (markNeighbors) {
      this.markNeighborBucketsDirty(x, y, z);
    }
    this.pruneFloraAt(x, y, z);
    return true;
  }

  public removeBlock(
    x: number,
    y: number,
    z: number,
    undoLog?: UndoRecord[]
  ): boolean {
    if (y <= 0) return false;
    const key = coordKey(x, y, z);
    const existing = this.blocks.get(key);
    if (!existing) return false;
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
    this.blocks.delete(key);
    if (!this.isGenerating) {
      this.modifiedKeys.add(key);
    }
    this.redstoneKeys.delete(key);
    this.dirtyBuckets.add(this.bucketKey(existing.type, existing.shape, existing.powered));
    this.markNeighborBucketsDirty(x, y, z);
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
    return this.blocks.get(key);
  }

  public syncMeshes() {
    if (this.dirtyBuckets.size === 0) return;

    const grouped = new Map<string, VoxelEntry[]>();
    for (const bKey of this.dirtyBuckets) {
      grouped.set(bKey, []);
    }

    for (const entry of this.blocks.values()) {
      const bKey = this.bucketKey(entry.type, entry.shape, entry.powered);
      const bucket = grouped.get(bKey);
      if (bucket && !this.isCompletelyHidden(entry)) {
        bucket.push(entry);
      }
    }

    for (const bKey of this.dirtyBuckets) {
      const [type, shape, pFlag] = bKey.split(':') as [BlockType, BlockShape, string];
      const powered = pFlag === '1';
      const mesh = this.ensureMesh(type, shape, powered);
      const entries = grouped.get(bKey) ?? [];
      const keys: string[] = [];
      const maxCap = getMaxInstances(type, shape);
      const count = Math.min(entries.length, maxCap);

      for (let i = 0; i < count; i++) {
        const e = entries[i];
        let offY = 0;
        this.dummyScale.set(1, 1, 1);
        if (e.shape === 'cube') {
          if (e.type === 'redstone_wire') {
            this.dummyScale.set(1, 0.08, 1);
            offY = -0.46;
          } else if (e.type === 'redstone_plate') {
            this.dummyScale.set(0.76, e.powered ? 0.07 : 0.14, 0.76);
            offY = e.powered ? -0.465 : -0.43;
          } else if (e.type === 'redstone_repeater') {
            this.dummyScale.set(0.92, 0.24, 0.92);
            offY = -0.38;
          } else if (e.type === 'redstone_torch') {
            this.dummyScale.set(0.24, 0.72, 0.24);
            offY = -0.14;
          } else if (e.type === 'iron_door') {
            this.dummyScale.set(0.98, 1, 0.24);
          }
        }
        this.dummyPos.set(e.x, e.y + offY, e.z);
        this.dummyEuler.set(0, facingToYaw(e.facing), 0);
        this.dummyQuat.setFromEuler(this.dummyEuler);
        this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        mesh.setMatrixAt(i, this.dummyMatrix);
        keys.push(coordKey(e.x, e.y, e.z));
      }
      this.dummyScale.set(1, 1, 1);
      mesh.count = count;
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
    } else {
      this.structureMemory.push(entry);
      if (this.structureMemory.length > 24) {
        this.structureMemory.shift();
      }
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

    const customBlocks: VoxelEntry[] = [];
    for (const b of this.blocks.values()) {
      if (b.byAI) {
        customBlocks.push(b);
      }
    }
    if (customBlocks.length > 0) {
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      const typeCounts = new Map<BlockType, number>();
      for (const b of customBlocks) {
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
        `${customBlocks.length} placed blocks spanning (${minX},${minY},${minZ})..(${maxX},${maxY},${maxZ}) [${topTypes}]`
      );
    }

    return parts.join(' | ');
  }

  public exportDiffs(): SerializedVoxelDiff[] {
    const diffs: SerializedVoxelDiff[] = [];
    for (const key of this.modifiedKeys) {
      const [sx, sy, sz] = key.split(',').map(Number);
      const b = this.blocks.get(key);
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
    this.redstoneKeys.clear();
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

  private generateInitialWorld(preset: WorldPreset = 'classic') {
    this.isGenerating = true;
    const treePositions: Array<[number, number, number, boolean]> = [];
    const flowerPalette = ['#ef4444', '#facc15', '#38bdf8', '#f472b6', '#ffffff'];

    if (preset === 'flat') {
      for (let x = WORLD_MIN_XZ; x <= WORLD_MAX_XZ; x++) {
        for (let z = WORLD_MIN_XZ; z <= WORLD_MAX_XZ; z++) {
          this.setBlock(x, 0, z, 'stone', false, undefined, 'cube', 'n', false);
          this.setBlock(x, 1, z, 'dirt', false, undefined, 'cube', 'n', false);
          this.setBlock(x, 2, z, 'dirt', false, undefined, 'cube', 'n', false);
          this.setBlock(x, 3, z, 'grass', false, undefined, 'cube', 'n', false);
          const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
          if (Math.hypot(x, z) > 8 && hash > 0.94 && this.floraEntries.length < MAX_FLORA) {
            this.floraEntries.push({
              x,
              y: 4,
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

        const isAlpine = preset === 'alpine' ? distCenter > 10 : preset === 'classic' && x < -26 && z < -24;
        const isDesert = preset === 'desert' ? distCenter > 6 : preset === 'classic' && x > 24 && z > 18;
        const isWoodland = preset === 'classic' && x > 22 && z < -20;
        const isHarborCove = preset === 'classic' && x < -26 && z > 28;

        // Winding river through western side into SW harbor cove
        const riverCenterX = -24 + Math.sin(z * 0.065) * 6.0;
        const riverDist = Math.abs(x - riverCenterX);
        const isRiver = !isAlpine && riverDist < 2.6 && z > -56 && z < 84;
        const isRiverBank = !isAlpine && !isRiver && riverDist < 4.2 && z > -58 && z < 86;

        // Oasis pond in desert + meadow pond + SW harbor bay
        const oasisDist = Math.hypot(x - 54, z - 48);
        const meadowPondDist = Math.hypot(x - 22, z - 30);
        const bayDist = Math.hypot(x - -58, z - 60);
        const isOasisWater = oasisDist < 5.2;
        const isOasisShore = !isOasisWater && oasisDist < 7.4;
        const isMeadowPond = meadowPondDist < 4.2;
        const isPondShore = !isMeadowPond && meadowPondDist < 5.8;
        const isBayWater = isHarborCove && bayDist < 18;
        const isBayShore = isHarborCove && !isBayWater && bayDist < 22;

        const isWater = isRiver || isOasisWater || isMeadowPond || isBayWater;
        const isShore = isRiverBank || isPondShore || isBayShore;

        if (isWater) {
          this.setBlock(x, 0, z, 'stone', false, undefined, 'cube', 'n', false);
          this.setBlock(x, 1, z, 'sand', false, undefined, 'cube', 'n', false);
          this.setBlock(x, 2, z, 'water', false, undefined, 'cube', 'n', false);
          if (hash > 0.9 && !isOasisWater && !isBayWater && this.floraEntries.length < MAX_FLORA) {
            this.floraEntries.push({
              x,
              y: 3,
              z,
              kind: 'lily',
              petalColor: '#3c8c38',
              rot: hash * Math.PI * 2,
              scale: 0.85 + (hash % 0.25),
            });
          }
          continue;
        }

        // Base terrain elevation across 193x193 world
        const wave =
          Math.sin(x * 0.08) * Math.cos(z * 0.08) * 2.1 +
          Math.sin((x + z) * 0.045) * 1.5;
        const clearingBlend = THREE.MathUtils.smoothstep(distCenter, 12, 28);
        const ridge = edgeDist > 85 ? (edgeDist - 85) * 0.85 : 0;

        let height = Math.round(3 + wave * clearingBlend + ridge);

        if (isAlpine) {
          const mountainFactor =
            THREE.MathUtils.smoothstep(-x, 26, 72) *
            THREE.MathUtils.smoothstep(-z, 24, 70);
          const crag = Math.sin(x * 0.19) * Math.cos(z * 0.19) * 2.8;
          height = Math.round(height + mountainFactor * 12.0 + crag * mountainFactor);
        } else if (isDesert) {
          const dune =
            Math.sin(x * 0.11 + z * 0.07) * 2.1 + Math.cos(z * 0.15) * 1.0;
          const mesaDist = Math.hypot(x - 68, z - 26);
          const mesaLift = mesaDist < 8.5 ? 6 : mesaDist < 12 ? 3 : 0;
          height = Math.round(3 + dune * 0.9 + mesaLift + ridge * 0.55);
        }

        if (isShore || isOasisShore) {
          height = 2;
        }
        height = Math.max(2, Math.min(20, height));

        // Fill exposed vertical column (floor y=0 + rock crust y=height-3..height)
        // Keeping deep bedrock solid from y=0..height makes mining always reveal real stone!
        for (let y = 0; y <= height; y++) {
          if (y === 0) {
            this.setBlock(x, y, z, 'stone', false, undefined, 'cube', 'n', false);
          } else if (y < height - 1) {
            if (isDesert && y >= 3 && Math.hypot(x - 68, z - 26) < 12.5) {
              this.setBlock(
                x,
                y,
                z,
                y % 2 === 0 ? 'terracotta' : 'sand',
                false,
                undefined,
                'cube',
                'n',
                false
              );
            } else if (isAlpine && y > 7 && hash > 0.93 && y === height - 2) {
              const ore: BlockType =
                hash > 0.975 ? 'diamond' : hash > 0.955 ? 'emerald' : 'gold';
              this.setBlock(x, y, z, ore, false, undefined, 'cube', 'n', false);
            } else {
              this.setBlock(x, y, z, 'stone', false, undefined, 'cube', 'n', false);
            }
          } else if (y < height) {
            if (isAlpine && height >= 9) {
              this.setBlock(x, y, z, 'stone', false, undefined, 'cube', 'n', false);
            } else if (isDesert && !isOasisShore) {
              this.setBlock(
                x,
                y,
                z,
                Math.hypot(x - 68, z - 26) < 12.5 ? 'terracotta' : 'sand',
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
            if (isAlpine) {
              topType =
                height >= 12
                  ? 'wool_white'
                  : height >= 9
                  ? 'stone'
                  : ridge > 2.4
                  ? 'cobblestone'
                  : 'grass';
            } else if (isDesert) {
              if (isOasisShore) {
                topType = 'grass';
              } else if (Math.hypot(x - 68, z - 26) < 11.5) {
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

        if (isDesert) {
          if (isOasisShore && hash > 0.9) {
            treePositions.push([x, height + 1, z, true]);
          } else if (!isOasisShore && height <= 5 && hash > 0.993) {
            this.setBlock(x, height + 1, z, 'leaves', false, undefined, 'pillar', 'n', false);
            this.setBlock(x, height + 2, z, 'leaves', false, undefined, 'pillar', 'n', false);
          }
          continue;
        }

        if (isAlpine && height >= 10) continue;

        const treeThreshold = isWoodland ? 0.95 : 0.976;
        if (distCenter > 11 && hash > treeThreshold) {
          treePositions.push([x, height + 1, z, isWoodland && hash > 0.982]);
        } else if (
          distCenter > 4 &&
          hash > 0.88 &&
          hash <= treeThreshold &&
          this.floraEntries.length < MAX_FLORA
        ) {
          const isFlower = hash > 0.935;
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
      const trunkH = isTall ? 6 : 4 + Math.abs((tx + tz) % 2);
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
      // Two arched wooden bridges across the western river (z = -1..1 and z = -39..-37)
      for (const zCenter of [0, -38]) {
        const midX = Math.round(-24 + Math.sin(zCenter * 0.065) * 6.0);
        for (let bx = midX - 6; bx <= midX + 6; bx++) {
          const distFromMid = Math.abs(bx - midX);
          const bridgeY = distFromMid <= 2 ? 4 : 3;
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

      // Wooden pier at SW Harbor Bay (-42, 60)
      for (let px = -50; px <= -38; px++) {
        for (let pz = 59; pz <= 61; pz++) {
          this.setBlock(px, 3, pz, 'birch_planks', false, undefined, 'slab', 'n', false);
          if (px % 4 === 0 && Math.abs(pz - 60) === 1) {
            this.setBlock(px, 2, pz, 'dark_oak', false, undefined, 'pillar', 'n', false);
            this.setBlock(px, 3, pz, 'dark_oak', false, undefined, 'pillar', 'n', false);
            if (px === -50) {
              this.setBlock(px, 4, pz, 'lantern', false, undefined, 'cube', 'n', false);
            }
          }
        }
      }

      // Ancient mossy watchtower ruin in NE woodland (44, -40)
      const rx = 44;
      const rz = -40;
      const baseRuinY = this.getSurfaceY(rx, rz);
      for (let dx = -3; dx <= 3; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          this.setBlock(rx + dx, baseRuinY, rz + dz, 'mossy_stone', false, undefined, 'cube', 'n', false);
          const isEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
          const isCorner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
          if (isEdge && !(dx === 0 && dz === 3)) {
            const wallH = isCorner ? 5 : (dx + dz) % 2 === 0 ? 4 : 2;
            for (let h = 1; h <= wallH; h++) {
              this.setBlock(
                rx + dx,
                baseRuinY + h,
                rz + dz,
                isCorner && h === 5 ? 'slate' : 'mossy_stone',
                false,
                undefined,
                isCorner && h === 5 ? 'cone' : 'cube',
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

    // Welcoming town plaza path & lantern hearths near spawn
    const postY = this.getSurfaceY(4, -3);
    this.setBlock(4, postY, -3, preset === 'desert' ? 'terracotta' : 'cobblestone', false, undefined, 'cube', 'n', false);
    this.setBlock(4, postY + 1, -3, 'dark_oak', false, undefined, 'pillar', 'n', false);
    this.setBlock(4, postY + 2, -3, 'dark_oak', false, undefined, 'pillar', 'n', false);
    this.setBlock(4, postY + 3, -3, 'lantern', false, undefined, 'cube', 'n', false);

    if (preset === 'classic') {
      for (let px = -18; px <= 8; px++) {
        if (px >= -2 && px <= 2) continue;
        const py = this.getSurfaceY(px, 0);
        if (py >= 2 && this.getBlock(px, py, 0)?.type === 'grass') {
          this.setBlock(px, py, 0, 'cobblestone', false, undefined, 'cube', 'n', false);
        }
      }
    }

    for (const key of this.meshes.keys()) {
      this.dirtyBuckets.add(key);
    }
    this.isGenerating = false;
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
