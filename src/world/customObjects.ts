import * as THREE from 'three';
import type { InventionPart, InventionPartShape } from '../types/game';
import type { VoxelWorld } from './voxelWorld';

export interface InventionColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface ActiveInvention {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  group: THREE.Group;
  colliders: InventionColliderBox[];
  animatedParts: Array<{
    mesh: THREE.Mesh;
    baseY: number;
    spinY: number;
    bobY: number;
  }>;
}

function makeVoxelGrainTexture(): THREE.CanvasTexture {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        const shade = edge ? 218 : 232 + (hash % 24);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeInventionGeometry(shape: InventionPartShape): THREE.BufferGeometry {
  switch (shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 16);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 16, 12);
    case 'torus':
      return new THREE.TorusGeometry(0.4, 0.12, 10, 22);
    case 'wedge': {
      const s = new THREE.Shape();
      s.moveTo(-0.5, -0.5);
      s.lineTo(0.5, -0.5);
      s.lineTo(0.5, 0.5);
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, steps: 1 });
      geo.translate(0, 0, -0.5);
      geo.rotateY(-Math.PI / 2);
      geo.computeVertexNormals();
      return geo;
    }
    case 'box':
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export class InventionManager {
  public readonly root = new THREE.Group();
  public readonly items: ActiveInvention[] = [];
  private readonly sharedGeos = new Map<InventionPartShape, THREE.BufferGeometry>();
  private grainTexture: THREE.CanvasTexture | null = null;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    if (typeof document !== 'undefined') {
      this.grainTexture = makeVoxelGrainTexture();
    }
  }

  private getGeo(shape: InventionPartShape): THREE.BufferGeometry {
    let g = this.sharedGeos.get(shape);
    if (!g) {
      g = makeInventionGeometry(shape);
      this.sharedGeos.set(shape, g);
    }
    return g;
  }

  public spawnInvention(
    params: {
      name: string;
      x: number;
      z: number;
      yawDeg?: number;
      parts: InventionPart[];
    },
    world: VoxelWorld
  ): ActiveInvention {
    const surfaceY = world.getSurfaceY(params.x, params.z);
    const groundY = surfaceY + 0.5;
    const invId = `inv-${Date.now()}-${this.items.length}`;

    const group = new THREE.Group();
    group.position.set(params.x, groundY, params.z);
    const yawRad = params.yawDeg ? THREE.MathUtils.degToRad(params.yawDeg) : 0;
    if (yawRad) {
      group.rotation.y = yawRad;
    }

    const animatedParts: ActiveInvention['animatedParts'] = [];
    let minLocalY = Infinity;

    const builtMeshes: Array<{
      mesh: THREE.Mesh;
      part: InventionPart;
      sx: number;
      sy: number;
      sz: number;
    }> = [];

    for (const part of params.parts.slice(0, 48)) {
      const mat = new THREE.MeshStandardMaterial({
        color: part.color || '#cbd5e1',
        ...(this.grainTexture ? { map: this.grainTexture } : {}),
        roughness: part.roughness ?? 0.68,
        metalness: part.metalness ?? 0.12,
        ...(part.emissive
          ? {
              emissive: new THREE.Color(part.emissive),
              emissiveIntensity: 0.72,
            }
          : {}),
      });
      const mesh = new THREE.Mesh(this.getGeo(part.shape), mat);
      const sx = Math.max(0.08, Math.min(12, part.sx));
      const sy = Math.max(0.08, Math.min(12, part.sy));
      const sz = Math.max(0.08, Math.min(12, part.sz));

      mesh.position.set(part.x, part.y, part.z);
      mesh.scale.set(sx, sy, sz);
      if (part.rx || part.ry || part.rz) {
        mesh.rotation.set(
          THREE.MathUtils.degToRad(part.rx ?? 0),
          THREE.MathUtils.degToRad(part.ry ?? 0),
          THREE.MathUtils.degToRad(part.rz ?? 0)
        );
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.inventionId = invId;
      group.add(mesh);

      const bottomApprox = part.y - sy * 0.5;
      if (bottomApprox < minLocalY) minLocalY = bottomApprox;
      builtMeshes.push({ mesh, part, sx, sy, sz });
    }

    // Shift parts vertically so the lowest component sits flush on groundY (no floating!)
    const yShift = Number.isFinite(minLocalY) && minLocalY < 0 ? -minLocalY : 0;
    const colliders: InventionColliderBox[] = [];
    const cosYaw = Math.cos(yawRad);
    const sinYaw = Math.sin(yawRad);

    for (const { mesh, part, sx, sy, sz } of builtMeshes) {
      mesh.position.y += yShift;
      if ((part.spinY && Math.abs(part.spinY) > 0.001) || (part.bobY && Math.abs(part.bobY) > 0.001)) {
        animatedParts.push({
          mesh,
          baseY: mesh.position.y,
          spinY: part.spinY ?? 0,
          bobY: part.bobY ?? 0,
        });
      }

      // World-space conservative AABB collider for solid physical body collision
      const partYawRad = yawRad + THREE.MathUtils.degToRad(part.ry ?? 0);
      const pCos = Math.abs(Math.cos(partYawRad));
      const pSin = Math.abs(Math.sin(partYawRad));
      // Account for potential horizontal tilt (rx/rz) by inflating slightly if tilted
      const tilted = Math.abs(part.rx ?? 0) > 10 || Math.abs(part.rz ?? 0) > 10;
      const hx = tilted ? Math.max(sx, sy, sz) * 0.45 : (sx * pCos + sz * pSin) * 0.5;
      const hz = tilted ? Math.max(sx, sy, sz) * 0.45 : (sx * pSin + sz * pCos) * 0.5;
      const hy = tilted ? Math.max(sx, sy, sz) * 0.45 : sy * 0.5;

      const worldCenterX = params.x + part.x * cosYaw + part.z * sinYaw;
      const worldCenterZ = params.z - part.x * sinYaw + part.z * cosYaw;
      const worldCenterY = groundY + mesh.position.y;

      colliders.push({
        minX: worldCenterX - hx,
        maxX: worldCenterX + hx,
        minY: worldCenterY - hy,
        maxY: worldCenterY + hy,
        minZ: worldCenterZ - hz,
        maxZ: worldCenterZ + hz,
      });
    }

    this.root.add(group);
    const inv: ActiveInvention = {
      id: invId,
      name: params.name,
      x: params.x,
      y: Math.round(groundY),
      z: params.z,
      group,
      colliders,
      animatedParts,
    };
    this.items.push(inv);
    if (this.items.length > 24) {
      const oldest = this.items.shift();
      if (oldest) this.disposeInvention(oldest);
    }
    world.registerLandmark(params.name, params.x, Math.round(groundY), params.z, 'invention');
    return inv;
  }

  public collidesWithCapsule(
    px: number,
    py: number,
    pz: number,
    radius = 0.28,
    height = 1.75
  ): boolean {
    if (this.items.length === 0) return false;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinY = py + 0.04;
    const pMaxY = py + height - 0.05;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const inv of this.items) {
      for (const box of inv.colliders) {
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
    radius = 0.28
  ): number | null {
    if (this.items.length === 0) return null;
    let best: number | null = null;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const inv of this.items) {
      for (const box of inv.colliders) {
        if (
          pMaxX > box.minX &&
          pMinX < box.maxX &&
          pMaxZ > box.minZ &&
          pMinZ < box.maxZ &&
          box.maxY >= minY &&
          box.maxY <= maxY + 0.5
        ) {
          if (best === null || box.maxY > best) {
            best = box.maxY;
          }
        }
      }
    }
    return best;
  }

  public getRaycastTargets(): THREE.Object3D[] {
    return this.root.children;
  }

  public removeById(id: string): ActiveInvention | null {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return null;
    const [removed] = this.items.splice(idx, 1);
    this.disposeInvention(removed);
    return removed;
  }

  public update(dt: number, elapsed: number) {
    for (const inv of this.items) {
      for (const anim of inv.animatedParts) {
        if (anim.spinY) {
          anim.mesh.rotation.y += anim.spinY * dt;
        }
        if (anim.bobY) {
          anim.mesh.position.y = anim.baseY + Math.sin(elapsed * 2.4) * anim.bobY;
        }
      }
    }
  }

  public getSummary(): string {
    if (this.items.length === 0) return '';
    return this.items
      .slice(-8)
      .map((i) => `${i.name}@(${i.x},${i.y},${i.z})`)
      .join(', ');
  }

  private disposeInvention(inv: ActiveInvention) {
    this.root.remove(inv.group);
    inv.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
  }

  public clearAll() {
    while (this.items.length > 0) {
      const inv = this.items.pop();
      if (inv) this.disposeInvention(inv);
    }
  }

  public dispose() {
    this.clearAll();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedGeos.clear();
    this.grainTexture?.dispose();
    this.grainTexture = null;
  }
}
