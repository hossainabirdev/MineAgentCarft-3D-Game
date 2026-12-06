import * as THREE from 'three';
import {
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type InventionDeviceKind,
  type InventionPart,
  type InventionPartShape,
  type InventionVehicleType,
} from '../types/game';
import type { VoxelWorld } from './voxelWorld';

export interface InventionColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface DeviceScreenHandle {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
}

export interface ActiveInvention {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yawDeg?: number;
  vehicleType: InventionVehicleType;
  deviceKind: InventionDeviceKind;
  screenText: string;
  parts: InventionPart[];
  group: THREE.Group;
  colliders: InventionColliderBox[];
  partBounds: Array<{
    cx: number;
    cy: number;
    cz: number;
    hx: number;
    hy: number;
    hz: number;
  }>;
  animatedParts: Array<{
    mesh: THREE.Mesh;
    baseY: number;
    spinX: number;
    spinY: number;
    spinZ: number;
    bobY: number;
  }>;
  wheelMeshes: THREE.Mesh[];
  steerWheelMeshes: THREE.Mesh[];
  propellerMeshes: Array<{ mesh: THREE.Mesh; axis: 'x' | 'y' | 'z'; rate: number }>;
  screenHandle?: DeviceScreenHandle;
  // Live vehicle kinematics
  heading: number;
  speed: number;
  velY: number;
  pitchAngle: number;
  rollAngle: number;
  steerAngle: number;
  grounded: boolean;
  footprintRadius: number;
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

function renderDeviceScreenCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: InventionDeviceKind,
  title: string,
  lines: string[]
) {
  const isCalc = kind === 'calculator';
  const isPc = kind === 'computer';

  ctx.fillStyle = isCalc ? '#071712' : isPc ? '#060e1a' : '#0b1222';
  ctx.fillRect(0, 0, w, h);

  // Subtle grid lines
  ctx.strokeStyle = isCalc
    ? 'rgba(52, 211, 153, 0.09)'
    : isPc
    ? 'rgba(56, 189, 248, 0.09)'
    : 'rgba(245, 158, 11, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 32; gx < w; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 32; gy < h; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Soft CRT scanline stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  for (let sy = 48; sy < h; sy += 6) {
    ctx.fillRect(0, sy, w, 2);
  }

  // Header bar
  const accent = isCalc ? '#34d399' : isPc ? '#38bdf8' : '#f59e0b';
  ctx.fillStyle = isCalc ? '#0f2c22' : isPc ? '#0f2036' : '#1b2436';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 44, w, 2);

  ctx.font = 'bold 19px "JetBrains Mono", monospace';
  ctx.fillStyle = accent;
  ctx.fillText(title.slice(0, 24), 16, 30);

  // Live online badge on header right
  ctx.fillStyle = isCalc ? '#065f46' : isPc ? '#0c4a6e' : '#78350f';
  ctx.fillRect(w - 92, 12, 74, 22);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(w - 92, 12, 74, 22);
  ctx.beginPath();
  ctx.arc(w - 78, 23, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#4ade80';
  ctx.fill();
  ctx.font = 'bold 12px "JetBrains Mono", monospace';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('ONLINE', w - 68, 27);

  ctx.font = isCalc
    ? 'bold 26px "JetBrains Mono", monospace'
    : '18px "JetBrains Mono", monospace';
  const safeLines = lines.length > 0 ? lines.slice(-7) : ['READY'];
  let y = 80;
  safeLines.forEach((rawLine, idx) => {
    const line = String(rawLine).slice(0, 38);
    const isLast = idx === safeLines.length - 1;
    ctx.fillStyle = isLast
      ? isCalc
        ? '#a7f3d0'
        : '#f8fafc'
      : isCalc
      ? '#6ee7b7'
      : '#cbd5e1';
    ctx.fillText(line, 18, y);
    y += isCalc ? 38 : 32;
  });

  // Outer bezel frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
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
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      screenText?: string;
      parts: InventionPart[];
    },
    world: VoxelWorld
  ): ActiveInvention {
    const surfaceY = world.getSurfaceY(params.x, params.z);
    const groundY = surfaceY + 0.5;
    const invId = `inv-${Date.now()}-${this.items.length}`;

    const vehicleType: InventionVehicleType = params.vehicleType ?? 'none';
    const deviceKind: InventionDeviceKind = params.deviceKind ?? 'none';
    const initialScreenText =
      params.screenText ||
      (deviceKind === 'calculator'
        ? '0\nPress [E] to calculate'
        : deviceKind === 'computer'
        ? 'MineOS v2.4 Ready\nType "help" · Press [E]'
        : deviceKind === 'display'
        ? `${params.name}\nPress [E] to edit`
        : '');

    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    group.position.set(params.x, groundY, params.z);
    const yawRad = params.yawDeg ? THREE.MathUtils.degToRad(params.yawDeg) : 0;
    if (yawRad) {
      group.rotation.y = yawRad;
    }

    const animatedParts: ActiveInvention['animatedParts'] = [];
    const wheelMeshes: THREE.Mesh[] = [];
    const steerWheelMeshes: THREE.Mesh[] = [];
    const propellerMeshes: ActiveInvention['propellerMeshes'] = [];
    let screenPartMesh: THREE.Mesh | null = null;
    let largestBoxForScreen: { mesh: THREE.Mesh; part: InventionPart; sx: number; sy: number; sz: number } | null = null;
    let minLocalY = Infinity;
    let maxRadius = 1.1;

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
        ...(this.grainTexture && !part.screenFace ? { map: this.grainTexture } : {}),
        roughness: part.roughness ?? 0.62,
        metalness: part.metalness ?? 0.16,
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
      maxRadius = Math.max(maxRadius, Math.hypot(Math.abs(part.x) + sx * 0.5, Math.abs(part.z) + sz * 0.5));
      builtMeshes.push({ mesh, part, sx, sy, sz });

      if (part.screenFace) {
        screenPartMesh = mesh;
      }
      if (part.shape === 'box') {
        const area = sx * sy;
        if (!largestBoxForScreen || area > largestBoxForScreen.sx * largestBoxForScreen.sy) {
          largestBoxForScreen = { mesh, part, sx, sy, sz };
        }
      }
    }

    // Shift parts vertically so the lowest component sits flush on groundY (no floating!)
    const yShift = Number.isFinite(minLocalY) && minLocalY < 0 ? -minLocalY : 0;
    const partBounds: ActiveInvention['partBounds'] = [];

    for (const { mesh, part, sx, sy, sz } of builtMeshes) {
      mesh.position.y += yShift;

      const spinX = part.spinX ?? 0;
      const spinY = part.spinY ?? 0;
      const spinZ = part.spinZ ?? 0;
      const bobY = part.bobY ?? 0;
      if (spinX || spinY || spinZ || bobY) {
        animatedParts.push({
          mesh,
          baseY: mesh.position.y,
          spinX,
          spinY,
          spinZ,
          bobY,
        });
      }

      // Auto-register mechanical wheels and propellers for vehicles
      if (vehicleType === 'car') {
        const looksLikeWheel =
          Boolean(part.wheel) ||
          ((part.shape === 'cylinder' || part.shape === 'torus') && mesh.position.y <= 0.85 && Math.abs(part.x) >= 0.45);
        if (looksLikeWheel) {
          wheelMeshes.push(mesh);
          if (part.steerable || part.z < -0.15) {
            steerWheelMeshes.push(mesh);
          }
        }
      } else if (vehicleType === 'plane' || vehicleType === 'helicopter') {
        const isProp =
          Boolean(part.propeller) ||
          (Math.abs(spinZ) > 0.5 || Math.abs(spinY) > 0.5) ||
          (vehicleType === 'helicopter' && mesh.position.y > 1.2 && (sx > 1.6 || sz > 1.6) && sy < 0.28);
        if (isProp) {
          const axis: 'x' | 'y' | 'z' =
            Math.abs(spinY) > Math.abs(spinZ) || vehicleType === 'helicopter' ? 'y' : 'z';
          propellerMeshes.push({ mesh, axis, rate: axis === 'y' ? 16 : 22 });
        }
      }

      const localYawRad = THREE.MathUtils.degToRad(part.ry ?? 0);
      const pCos = Math.abs(Math.cos(localYawRad));
      const pSin = Math.abs(Math.sin(localYawRad));
      const tilted = Math.abs(part.rx ?? 0) > 10 || Math.abs(part.rz ?? 0) > 10;
      const hx = tilted ? Math.max(sx, sy, sz) * 0.45 : (sx * pCos + sz * pSin) * 0.5;
      const hz = tilted ? Math.max(sx, sy, sz) * 0.45 : (sx * pSin + sz * pCos) * 0.5;
      const hy = tilted ? Math.max(sx, sy, sz) * 0.45 : sy * 0.5;

      partBounds.push({
        cx: part.x,
        cy: mesh.position.y,
        cz: part.z,
        hx,
        hy,
        hz,
      });
    }

    // Attach crisp interactive CanvasTexture screen for display / calculator / computer
    let screenHandle: DeviceScreenHandle | undefined;
    if (deviceKind !== 'none' && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 320;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        renderDeviceScreenCanvas(
          ctx,
          canvas.width,
          canvas.height,
          deviceKind,
          params.name,
          initialScreenText.split('\n')
        );
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;

        let targetMesh: THREE.Mesh;
        if (screenPartMesh) {
          const oldMat = screenPartMesh.material;
          if (Array.isArray(oldMat)) oldMat.forEach((m) => m.dispose());
          else oldMat?.dispose();
          screenPartMesh.material = new THREE.MeshStandardMaterial({
            map: texture,
            emissive: new THREE.Color('#ffffff'),
            emissiveMap: texture,
            emissiveIntensity: 0.72,
            roughness: 0.25,
            metalness: 0.08,
          });
          targetMesh = screenPartMesh;
        } else {
          const host = largestBoxForScreen ?? builtMeshes[0];
          const w = host ? Math.max(0.65, host.sx * 0.88) : 1.4;
          const h = host ? Math.max(0.45, host.sy * 0.82) : 0.9;
          const screenGeo = new THREE.PlaneGeometry(w, h);
          const screenMat = new THREE.MeshStandardMaterial({
            map: texture,
            emissive: new THREE.Color('#ffffff'),
            emissiveMap: texture,
            emissiveIntensity: 0.75,
            roughness: 0.22,
            metalness: 0.08,
          });
          targetMesh = new THREE.Mesh(screenGeo, screenMat);
          targetMesh.userData.inventionId = invId;
          targetMesh.userData.ownsGeometry = true;
          const hy = host ? host.mesh.position.y : 1.0;
          const hz = host ? host.part.z + host.sz * 0.5 + 0.02 : 0.3;
          const hx = host ? host.part.x : 0;
          targetMesh.position.set(hx, hy, hz);
          group.add(targetMesh);
        }
        screenHandle = { canvas, ctx, texture, mesh: targetMesh };
      }
    }

    this.root.add(group);
    const inv: ActiveInvention = {
      id: invId,
      name: params.name,
      x: params.x,
      y: Math.round(groundY),
      z: params.z,
      yawDeg: params.yawDeg,
      vehicleType,
      deviceKind,
      screenText: initialScreenText,
      parts: params.parts.slice(0, 48).map((p) => ({ ...p })),
      group,
      colliders: [],
      partBounds,
      animatedParts,
      wheelMeshes,
      steerWheelMeshes,
      propellerMeshes,
      screenHandle,
      heading: yawRad,
      speed: 0,
      velY: 0,
      pitchAngle: 0,
      rollAngle: 0,
      steerAngle: 0,
      grounded: true,
      footprintRadius: Math.max(0.75, Math.min(2.6, maxRadius * 0.65)),
    };
    this.rebuildColliders(inv);

    this.items.push(inv);
    if (this.items.length > 24) {
      const oldest = this.items.shift();
      if (oldest) this.disposeInvention(oldest);
    }
    world.registerLandmark(params.name, params.x, Math.round(groundY), params.z, 'invention');
    return inv;
  }

  public rebuildColliders(inv: ActiveInvention) {
    inv.colliders.length = 0;
    const cosYaw = Math.cos(inv.heading);
    const sinYaw = Math.sin(inv.heading);
    const gx = inv.group.position.x;
    const gy = inv.group.position.y;
    const gz = inv.group.position.z;

    for (const pb of inv.partBounds) {
      const hx = pb.hx * Math.abs(cosYaw) + pb.hz * Math.abs(sinYaw);
      const hz = pb.hx * Math.abs(sinYaw) + pb.hz * Math.abs(cosYaw);
      const worldCenterX = gx + pb.cx * cosYaw + pb.cz * sinYaw;
      const worldCenterZ = gz - pb.cx * sinYaw + pb.cz * cosYaw;
      const worldCenterY = gy + pb.cy;

      inv.colliders.push({
        minX: worldCenterX - hx,
        maxX: worldCenterX + hx,
        minY: worldCenterY - pb.hy,
        maxY: worldCenterY + pb.hy,
        minZ: worldCenterZ - hz,
        maxZ: worldCenterZ + hz,
      });
    }
  }

  public updateDeviceScreen(id: string, title: string, lines: string[], rawScreenText?: string) {
    const inv = this.items.find((i) => i.id === id);
    if (!inv || !inv.screenHandle) return;
    inv.screenText = rawScreenText ?? lines.join('\n');
    const { canvas, ctx, texture } = inv.screenHandle;
    renderDeviceScreenCanvas(
      ctx,
      canvas.width,
      canvas.height,
      inv.deviceKind === 'none' ? 'display' : inv.deviceKind,
      title || inv.name,
      lines
    );
    texture.needsUpdate = true;
  }

  public findDevice(targetName?: string, nearX?: number, nearZ?: number): ActiveInvention | null {
    const devices = this.items.filter((i) => i.deviceKind !== 'none' || Boolean(i.screenHandle));
    if (devices.length === 0) return null;
    if (targetName && targetName.trim().length > 0) {
      const q = targetName.trim().toLowerCase();
      const exact = devices.find((d) => d.name.toLowerCase() === q);
      if (exact) return exact;
      const partial = devices.find(
        (d) => d.name.toLowerCase().includes(q) || d.deviceKind.toLowerCase().includes(q)
      );
      if (partial) return partial;
    }
    if (typeof nearX === 'number' && typeof nearZ === 'number') {
      let best = devices[0];
      let bestDist = Infinity;
      for (const d of devices) {
        const dist = Math.hypot(d.x - nearX, d.z - nearZ);
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
      return best;
    }
    return devices[devices.length - 1];
  }

  private findVehicleFloorY(
    inv: ActiveInvention,
    px: number,
    curY: number,
    pz: number,
    world: VoxelWorld
  ): number {
    const r = Math.min(1.4, inv.footprintRadius * 0.65);
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);
    const topScan = Math.min(WORLD_MAX_Y, Math.round(curY + 0.95));
    for (let y = topScan; y >= 0; y--) {
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (inv.vehicleType === 'boat' && world.getBlock(x, y, z)?.type === 'water') {
            return y + 0.55;
          }
          if (world.isSolidAt(x, y, z)) {
            return y + 0.5;
          }
        }
      }
    }
    return 0.5;
  }

  private vehicleHitsWall(
    inv: ActiveInvention,
    px: number,
    py: number,
    pz: number,
    world: VoxelWorld
  ): boolean {
    const r = Math.min(1.4, inv.footprintRadius * 0.65);
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minY = Math.round(py + 0.35);
    const maxY = Math.round(py + 1.9);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (world.isSolidAt(x, y, z)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  public stepVehiclePhysics(
    inv: ActiveInvention,
    throttle: number,
    steerInput: number,
    climbInput: number,
    boost: boolean,
    dt: number,
    world: VoxelWorld
  ) {
    const isAircraft = inv.vehicleType === 'plane' || inv.vehicleType === 'helicopter';

    if (isAircraft) {
      const maxSpeed = inv.vehicleType === 'plane' ? (boost ? 40 : 28) : (boost ? 22 : 16);
      const minCruise = inv.vehicleType === 'plane' ? 0 : -10;
      const accel = throttle > 0 ? 18 : throttle < 0 ? 15 : 0;

      if (throttle !== 0) {
        inv.speed = THREE.MathUtils.clamp(inv.speed + throttle * accel * dt, minCruise, maxSpeed);
      } else {
        inv.speed = THREE.MathUtils.damp(inv.speed, 0, inv.grounded ? 3.2 : 0.7, dt);
      }

      const turnRate = (inv.vehicleType === 'helicopter' ? 1.9 : 1.55) * (0.45 + Math.min(1, Math.abs(inv.speed) / 10) * 0.55);
      inv.heading += steerInput * turnRate * dt;

      const fwdX = -Math.sin(inv.heading);
      const fwdZ = -Math.cos(inv.heading);

      let nextX = THREE.MathUtils.clamp(
        inv.group.position.x + fwdX * inv.speed * dt,
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );
      let nextZ = THREE.MathUtils.clamp(
        inv.group.position.z + fwdZ * inv.speed * dt,
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );

      // Vertical flight physics
      const planeLift =
        inv.vehicleType === 'plane' && inv.speed > 9.5 && climbInput >= 0
          ? Math.min(4.5, (inv.speed - 9.5) * 0.25)
          : 0;
      const targetVy =
        climbInput !== 0
          ? climbInput * (boost ? 13 : 9.5)
          : inv.vehicleType === 'helicopter'
          ? 0
          : inv.grounded
          ? planeLift
          : planeLift - (inv.speed < 8 ? 5.5 : 0.6);

      inv.velY = THREE.MathUtils.damp(inv.velY, targetVy, 6.5, dt);
      let nextY = inv.group.position.y + inv.velY * dt;
      const floorY = this.findVehicleFloorY(inv, nextX, inv.group.position.y, nextZ, world);

      if (nextY <= floorY) {
        nextY = floorY;
        inv.velY = Math.max(0, inv.velY);
        inv.grounded = true;
      } else {
        inv.grounded = false;
      }
      nextY = Math.min(WORLD_MAX_Y + 26, nextY);

      if (this.vehicleHitsWall(inv, nextX, nextY, nextZ, world)) {
        if (!inv.grounded && !this.vehicleHitsWall(inv, nextX, nextY + 1.2, nextZ, world)) {
          nextY += 1.2;
        } else {
          nextX = inv.group.position.x;
          nextZ = inv.group.position.z;
          inv.speed *= 0.25;
        }
      }

      inv.group.position.set(nextX, nextY, nextZ);

      const targetPitch =
        inv.grounded && inv.velY <= 0.1
          ? 0
          : inv.vehicleType === 'plane'
          ? THREE.MathUtils.clamp(inv.velY * 0.04, -0.38, 0.42)
          : THREE.MathUtils.clamp(-inv.speed * 0.015, -0.25, 0.22);
      const targetRoll = inv.grounded ? 0 : THREE.MathUtils.clamp(steerInput * 0.42, -0.5, 0.5);

      inv.pitchAngle = THREE.MathUtils.damp(inv.pitchAngle, targetPitch, 8, dt);
      inv.rollAngle = THREE.MathUtils.damp(inv.rollAngle, targetRoll, 8, dt);
      inv.group.rotation.set(inv.pitchAngle, inv.heading, inv.rollAngle);

      for (const prop of inv.propellerMeshes) {
        const spinFactor = inv.grounded && Math.abs(inv.speed) < 0.5 && climbInput <= 0 ? 0.25 : 1.0;
        prop.mesh.rotation[prop.axis] += prop.rate * spinFactor * dt;
      }
    } else {
      // Ground / Boat vehicle physics
      const maxSpeed = boost ? 27 : 18.5;
      const maxReverse = -9;
      if (throttle > 0) {
        inv.speed = Math.min(maxSpeed, inv.speed + throttle * (boost ? 24 : 16) * dt);
      } else if (throttle < 0) {
        inv.speed = Math.max(maxReverse, inv.speed + throttle * 20 * dt);
      } else {
        inv.speed = THREE.MathUtils.damp(inv.speed, 0, 4.2, dt);
      }

      const speedRatio = Math.min(1, Math.abs(inv.speed) / 4.5);
      const dirSign = inv.speed >= -0.2 ? 1 : -1;
      inv.heading += steerInput * dirSign * 2.1 * (0.25 + 0.75 * speedRatio) * dt;
      inv.steerAngle = THREE.MathUtils.damp(inv.steerAngle, steerInput * 0.42, 14, dt);

      const fwdX = -Math.sin(inv.heading);
      const fwdZ = -Math.cos(inv.heading);
      const stepX = fwdX * inv.speed * dt;
      const stepZ = fwdZ * inv.speed * dt;

      let curX = inv.group.position.x;
      let curY = inv.group.position.y;
      let curZ = inv.group.position.z;

      const candX = THREE.MathUtils.clamp(curX + stepX, WORLD_MIN_XZ + 1.5, WORLD_MAX_XZ - 1.5);
      if (!this.vehicleHitsWall(inv, candX, curY, curZ, world)) {
        curX = candX;
      } else if (!this.vehicleHitsWall(inv, candX, curY + 1.05, curZ, world)) {
        curX = candX;
        curY += 1.0;
      } else {
        inv.speed *= 0.3;
      }

      const candZ = THREE.MathUtils.clamp(curZ + stepZ, WORLD_MIN_XZ + 1.5, WORLD_MAX_XZ - 1.5);
      if (!this.vehicleHitsWall(inv, curX, curY, candZ, world)) {
        curZ = candZ;
      } else if (!this.vehicleHitsWall(inv, curX, curY + 1.05, candZ, world)) {
        curZ = candZ;
        curY += 1.0;
      } else {
        inv.speed *= 0.3;
      }

      // Gravity + smooth floor follow
      inv.velY -= 22 * dt;
      let nextY = curY + inv.velY * dt;
      const floorY = this.findVehicleFloorY(inv, curX, curY, curZ, world);
      if (nextY <= floorY) {
        nextY = floorY;
        inv.velY = 0;
        inv.grounded = true;
      } else {
        inv.grounded = false;
      }

      inv.group.position.set(curX, nextY, curZ);

      const bodyTiltPitch = THREE.MathUtils.clamp(-throttle * 0.04, -0.06, 0.06);
      const bodyTiltRoll = THREE.MathUtils.clamp(steerInput * (inv.speed / 22) * 0.07, -0.1, 0.1);
      inv.pitchAngle = THREE.MathUtils.damp(inv.pitchAngle, bodyTiltPitch, 10, dt);
      inv.rollAngle = THREE.MathUtils.damp(inv.rollAngle, bodyTiltRoll, 10, dt);
      inv.group.rotation.set(inv.pitchAngle, inv.heading, inv.rollAngle);

      // Roll tires & steer front wheels
      const wheelRotDelta = -inv.speed * dt * 2.1;
      for (const w of inv.wheelMeshes) {
        w.rotation.x += wheelRotDelta;
      }
      for (const sw of inv.steerWheelMeshes) {
        sw.rotation.y = inv.steerAngle;
      }
    }

    inv.x = Math.round(inv.group.position.x);
    inv.y = Math.round(inv.group.position.y);
    inv.z = Math.round(inv.group.position.z);
    inv.yawDeg = Math.round(THREE.MathUtils.radToDeg(inv.heading));
  }

  public collidesWithCapsule(
    px: number,
    py: number,
    pz: number,
    radius = 0.28,
    height = 1.75,
    ignoreInventionId?: string
  ): boolean {
    if (this.items.length === 0) return false;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinY = py + 0.04;
    const pMaxY = py + height - 0.05;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const inv of this.items) {
      if (ignoreInventionId && inv.id === ignoreInventionId) continue;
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
    radius = 0.28,
    ignoreInventionId?: string
  ): number | null {
    if (this.items.length === 0) return null;
    let best: number | null = null;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const inv of this.items) {
      if (ignoreInventionId && inv.id === ignoreInventionId) continue;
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

  public update(dt: number, elapsed: number, ridingInventionId?: string | null) {
    for (const inv of this.items) {
      const beingRidden = ridingInventionId === inv.id;
      for (const anim of inv.animatedParts) {
        if (anim.spinX && !beingRidden) {
          anim.mesh.rotation.x += anim.spinX * dt;
        }
        if (anim.spinY && (!beingRidden || inv.vehicleType === 'helicopter')) {
          anim.mesh.rotation.y += anim.spinY * dt;
        }
        if (anim.spinZ && (!beingRidden || inv.vehicleType === 'plane')) {
          anim.mesh.rotation.z += anim.spinZ * dt;
        }
        if (anim.bobY && !beingRidden) {
          anim.mesh.position.y = anim.baseY + Math.sin(elapsed * 2.4) * anim.bobY;
        }
      }
    }
  }

  public getSummary(): string {
    if (this.items.length === 0) return '';
    return this.items
      .slice(-8)
      .map((i) => {
        const tag =
          i.vehicleType !== 'none'
            ? `[${i.vehicleType}]`
            : i.deviceKind !== 'none'
            ? `[${i.deviceKind}]`
            : '';
        return `${i.name}${tag}@(${i.x},${i.y},${i.z})`;
      })
      .join(', ');
  }

  public exportAll(): Array<{
    name: string;
    x: number;
    z: number;
    yawDeg?: number;
    vehicleType?: InventionVehicleType;
    deviceKind?: InventionDeviceKind;
    screenText?: string;
    parts: InventionPart[];
  }> {
    return this.items.map((item) => ({
      name: item.name,
      x: item.x,
      z: item.z,
      yawDeg: item.yawDeg,
      ...(item.vehicleType !== 'none' ? { vehicleType: item.vehicleType } : {}),
      ...(item.deviceKind !== 'none' ? { deviceKind: item.deviceKind } : {}),
      ...(item.screenText ? { screenText: item.screenText } : {}),
      parts: item.parts.map((p) => ({ ...p })),
    }));
  }

  public importAll(
    list: Array<{
      name: string;
      x: number;
      z: number;
      yawDeg?: number;
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      screenText?: string;
      parts: InventionPart[];
    }>,
    world: VoxelWorld
  ) {
    this.clearAll();
    for (const item of list) {
      if (!item || !Array.isArray(item.parts) || item.parts.length === 0) continue;
      this.spawnInvention(item, world);
    }
  }

  private disposeInvention(inv: ActiveInvention) {
    this.root.remove(inv.group);
    if (inv.screenHandle) {
      inv.screenHandle.texture.dispose();
    }
    inv.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (m.userData.ownsGeometry) {
          m.geometry?.dispose();
        }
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
