import * as THREE from 'three';
import { WORLD_MAX_XZ, WORLD_MAX_Y, WORLD_MIN_XZ, type BotRole } from '../types/game';
import type { VoxelWorld } from './voxelWorld';

function lerpAngle(current: number, target: number, t: number): number {
  let diff = target - current;
  while (diff < -Math.PI) diff += Math.PI * 2;
  while (diff > Math.PI) diff -= Math.PI * 2;
  return current + diff * Math.min(1, t);
}

const ROLE_COLORS: Record<BotRole, string> = {
  guard: '#dc2626',
  builder: '#d97706',
  miner: '#0ea5e9',
  farmer: '#16a34a',
  villager: '#7c3aed',
};

export interface WorldBot {
  id: string;
  name: string;
  role: BotRole;
  color: string;
  task: string;
  group: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  homeX: number;
  homeZ: number;
  target: { x: number; z: number } | null;
  waitTimer: number;
  stuckTimer: number;
  walkPhase: number;
  patrolAngle: number;
  mode: 'patrol' | 'work' | 'follow' | 'gather';
  actionTimer: number;
}

export class BotManager {
  public readonly root = new THREE.Group();
  public readonly bots: WorldBot[] = [];
  public extraCollidesAt?: (
    px: number,
    py: number,
    pz: number,
    radius: number,
    height: number
  ) => boolean;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  public spawnBot(
    params: {
      name: string;
      role: BotRole;
      x: number;
      z: number;
      color?: string;
      task?: string;
    },
    world: VoxelWorld
  ): WorldBot {
    const x = THREE.MathUtils.clamp(Math.round(params.x), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    const z = THREE.MathUtils.clamp(Math.round(params.z), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    const surfY = world.getSurfaceY(x, z);

    const tunicHex = params.color || ROLE_COLORS[params.role] || '#3b82f6';
    const skinMat = new THREE.MeshStandardMaterial({ color: '#e5bc9c', roughness: 0.78 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.9 });
    const tunicMat = new THREE.MeshStandardMaterial({ color: tunicHex, roughness: 0.68 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4, metalness: 0.35 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.88 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 });

    const group = new THREE.Group();
    group.position.set(x, surfY + 0.5, z);

    const makeLeg = (lx: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(lx, 0.68, 0);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.54, 0.22), pantsMat);
      leg.position.y = -0.27;
      leg.castShadow = true;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.26), hairMat);
      boot.position.set(0, -0.6, 0.01);
      pivot.add(leg, boot);
      group.add(pivot);
      return pivot;
    };
    const leftLeg = makeLeg(-0.12);
    const rightLeg = makeLeg(0.12);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.66, 0.26), tunicMat);
    torso.position.set(0, 1.01, 0);
    torso.castShadow = true;
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.04), trimMat);
    badge.position.set(0, 1.1, 0.14);
    group.add(torso, badge);

    const makeArm = (ax: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(ax, 1.32, 0);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.18), tunicMat);
      sleeve.position.y = -0.17;
      sleeve.castShadow = true;
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.16), skinMat);
      hand.position.y = -0.45;
      pivot.add(sleeve, hand);
      group.add(pivot);
      return pivot;
    };
    const leftArm = makeArm(-0.34);
    const rightArm = makeArm(0.34);

    // Role accessory on head or right hand
    if (params.role === 'guard') {
      const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.25, 8), trimMat);
      spear.position.set(0, -0.2, 0.12);
      rightArm.add(spear);
    } else if (params.role === 'builder' || params.role === 'miner') {
      const toolHead = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.1), trimMat);
      toolHead.position.set(0, -0.58, 0.18);
      rightArm.add(toolHead);
    }

    const head = new THREE.Group();
    head.position.set(0, 1.36, 0);
    const cranium = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skinMat);
    cranium.position.y = 0.21;
    cranium.castShadow = true;
    const hat = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.14, 0.46),
      params.role === 'guard' ? trimMat : tunicMat
    );
    hat.position.y = 0.41;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.03), eyeMat);
    eyeL.position.set(-0.09, 0.22, 0.21);
    const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.03), eyeMat);
    eyeR.position.set(0.09, 0.22, 0.21);
    head.add(cranium, hat, eyeL, eyeR);
    group.add(head);

    this.root.add(group);
    const bot: WorldBot = {
      id: `bot-${Date.now()}-${this.bots.length}`,
      name: params.name,
      role: params.role,
      color: tunicHex,
      task: params.task || params.role,
      group,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      homeX: x,
      homeZ: z,
      target: null,
      waitTimer: 0.8 + Math.random() * 1.4,
      stuckTimer: 0,
      walkPhase: Math.random() * Math.PI * 2,
      patrolAngle: Math.random() * Math.PI * 2,
      mode: params.role === 'guard' ? 'patrol' : 'work',
      actionTimer: 0,
    };
    this.bots.push(bot);
    if (this.bots.length > 16) {
      const oldest = this.bots.shift();
      if (oldest) this.disposeBot(oldest);
    }
    return bot;
  }

  public commandBots(params: {
    command: 'follow' | 'patrol' | 'work' | 'gather' | 'remove_all';
    targetName?: string;
    x?: number;
    z?: number;
  }): number {
    if (params.command === 'remove_all') {
      const count = this.bots.length;
      this.clearAll();
      return count;
    }
    let affected = 0;
    for (const bot of this.bots) {
      if (
        params.targetName &&
        bot.name.toLowerCase() !== params.targetName.toLowerCase()
      ) {
        continue;
      }
      bot.mode = params.command;
      if (params.x !== undefined && params.z !== undefined) {
        bot.homeX = THREE.MathUtils.clamp(Math.round(params.x), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        bot.homeZ = THREE.MathUtils.clamp(Math.round(params.z), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        bot.target = { x: bot.homeX, z: bot.homeZ };
      }
      affected++;
    }
    return affected;
  }

  private collidesAt(px: number, py: number, pz: number, world: VoxelWorld): boolean {
    const r = 0.24;
    const h = 1.7;
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minY = Math.round(py + 0.12);
    const maxY = Math.round(py + h - 0.08);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (world.isSolidAt(x, y, z)) return true;
        }
      }
    }
    if (this.extraCollidesAt?.(px, py, pz, r, h)) {
      return true;
    }
    return false;
  }

  private findFloorBelow(px: number, py: number, pz: number, world: VoxelWorld): number {
    const startY = Math.min(WORLD_MAX_Y, Math.round(py - 0.15));
    const ix = Math.round(px);
    const iz = Math.round(pz);
    for (let y = startY; y >= 0; y--) {
      if (world.isSolidAt(ix, y, iz)) {
        return y + 0.5;
      }
    }
    return 0.5;
  }

  private tryMove(
    bot: WorldBot,
    stepX: number,
    stepZ: number,
    world: VoxelWorld,
    avoidPos?: THREE.Vector3
  ): boolean {
    let moved = false;
    const curY = bot.group.position.y;
    const minPlayerSep = 0.72;
    const overlapsAvoid = (cx: number, cy: number, cz: number): boolean => {
      if (!avoidPos) return false;
      if (Math.abs(cy - avoidPos.y) >= 1.68) return false;
      const d = Math.hypot(cx - avoidPos.x, cz - avoidPos.z);
      const curD = Math.hypot(bot.group.position.x - avoidPos.x, bot.group.position.z - avoidPos.z);
      return d < minPlayerSep && d < curD;
    };

    const nx = THREE.MathUtils.clamp(bot.group.position.x + stepX, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
    if (!this.collidesAt(nx, curY, bot.group.position.z, world) && !overlapsAvoid(nx, curY, bot.group.position.z)) {
      if (Math.abs(nx - bot.group.position.x) > 0.0005) moved = true;
      bot.group.position.x = nx;
    } else if (
      !this.collidesAt(nx, curY + 1.0, bot.group.position.z, world) &&
      !overlapsAvoid(nx, curY + 1.0, bot.group.position.z)
    ) {
      bot.group.position.x = nx;
      bot.group.position.y = curY + 1.0;
      moved = true;
    }

    const updatedY = bot.group.position.y;
    const nz = THREE.MathUtils.clamp(bot.group.position.z + stepZ, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
    if (!this.collidesAt(bot.group.position.x, updatedY, nz, world) && !overlapsAvoid(bot.group.position.x, updatedY, nz)) {
      if (Math.abs(nz - bot.group.position.z) > 0.0005) moved = true;
      bot.group.position.z = nz;
    } else if (
      !this.collidesAt(bot.group.position.x, updatedY + 1.0, nz, world) &&
      !overlapsAvoid(bot.group.position.x, updatedY + 1.0, nz)
    ) {
      bot.group.position.z = nz;
      bot.group.position.y = updatedY + 1.0;
      moved = true;
    }
    return moved;
  }

  public pushBot(bot: WorldBot, pushX: number, pushZ: number, world: VoxelWorld): boolean {
    const startX = bot.group.position.x;
    const startZ = bot.group.position.z;
    const mag = Math.hypot(pushX, pushZ);
    if (mag < 0.0001) return false;

    let moved = this.tryMove(bot, pushX, pushZ, world);
    const actualMoved = Math.hypot(bot.group.position.x - startX, bot.group.position.z - startZ);
    if (!moved || actualMoved < mag * 0.45) {
      const sideX = (-pushZ / mag) * Math.max(mag, 0.06);
      const sideZ = (pushX / mag) * Math.max(mag, 0.06);
      if (this.tryMove(bot, sideX + pushX * 0.25, sideZ + pushZ * 0.25, world)) {
        moved = true;
      } else if (this.tryMove(bot, -sideX + pushX * 0.25, -sideZ + pushZ * 0.25, world)) {
        moved = true;
      }
    }
    if (moved) {
      bot.waitTimer = Math.max(bot.waitTimer, 0.7);
      bot.walkPhase += 0.22;
    }
    return moved;
  }

  public update(
    delta: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    elapsed: number,
    companionPos?: THREE.Vector3
  ) {
    const dt = Math.min(delta, 0.05);
    for (let i = 0; i < this.bots.length; i++) {
      const bot = this.bots[i];
      let walking = false;

      if (bot.mode === 'follow') {
        const pdx = playerPos.x - bot.group.position.x + Math.cos(i * 2.1) * 2.4;
        const pdz = playerPos.z - bot.group.position.z + Math.sin(i * 2.1) * 2.4;
        const dist = Math.hypot(pdx, pdz);
        if (dist > 3.2) {
          const step = Math.min(dist - 2.0, 4.2 * dt);
          walking = this.tryMove(bot, (pdx / dist) * step, (pdz / dist) * step, world, playerPos);
          if (!walking) {
            walking = this.tryMove(bot, (-pdz / dist) * step * 0.7, (pdx / dist) * step * 0.7, world, playerPos);
          }
          bot.group.rotation.y = lerpAngle(bot.group.rotation.y, Math.atan2(pdx, pdz), dt * 8);
        }
      } else {
        if (!bot.target) {
          bot.waitTimer -= dt;
          if (bot.waitTimer <= 0) {
            if (bot.mode === 'patrol') {
              bot.patrolAngle += Math.PI / 2;
              const rad = 5.5;
              bot.target = {
                x: Math.round(bot.homeX + Math.cos(bot.patrolAngle) * rad),
                z: Math.round(bot.homeZ + Math.sin(bot.patrolAngle) * rad),
              };
            } else {
              const ang = Math.random() * Math.PI * 2;
              const rad = bot.mode === 'gather' ? 2 + Math.random() * 3 : 3 + Math.random() * 7;
              bot.target = {
                x: THREE.MathUtils.clamp(
                  Math.round(bot.homeX + Math.cos(ang) * rad),
                  WORLD_MIN_XZ + 2,
                  WORLD_MAX_XZ - 2
                ),
                z: THREE.MathUtils.clamp(
                  Math.round(bot.homeZ + Math.sin(ang) * rad),
                  WORLD_MIN_XZ + 2,
                  WORLD_MAX_XZ - 2
                ),
              };
            }
            bot.stuckTimer = 0;
          }
        } else {
          const dx = bot.target.x - bot.group.position.x;
          const dz = bot.target.z - bot.group.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.45 || bot.stuckTimer > 2.2) {
            bot.target = null;
            bot.waitTimer = 1.6 + Math.random() * 2.4;
            bot.actionTimer = 1.4;
          } else {
            const speed = bot.role === 'guard' ? 3.5 : 2.9;
            const step = Math.min(dist, speed * dt);
            walking = this.tryMove(bot, (dx / dist) * step, (dz / dist) * step, world, playerPos);
            if (!walking) {
              walking = this.tryMove(bot, (-dz / dist) * step * 0.7, (dx / dist) * step * 0.7, world, playerPos);
            }
            if (!walking) {
              bot.stuckTimer += dt;
            } else {
              bot.stuckTimer = 0;
            }
            bot.group.rotation.y = lerpAngle(bot.group.rotation.y, Math.atan2(dx, dz), dt * 9);
          }
        }
      }

      // Separate from companion
      if (companionPos && Math.abs(bot.group.position.y - companionPos.y) < 1.68) {
        const cdx = bot.group.position.x - companionPos.x;
        const cdz = bot.group.position.z - companionPos.z;
        const cDist = Math.hypot(cdx, cdz);
        const minCompSep = 0.72;
        if (cDist < minCompSep) {
          const nx = cDist > 0.001 ? cdx / cDist : Math.cos(i + 0.5);
          const nz = cDist > 0.001 ? cdz / cDist : Math.sin(i + 0.5);
          const push = (minCompSep - cDist) * 0.75;
          this.tryMove(bot, nx * push, nz * push, world);
        }
      }

      // Separate from other bots
      for (let j = i + 1; j < this.bots.length; j++) {
        const other = this.bots[j];
        if (Math.abs(bot.group.position.y - other.group.position.y) >= 1.65) continue;
        const bdx = other.group.position.x - bot.group.position.x;
        const bdz = other.group.position.z - bot.group.position.z;
        const bDist = Math.hypot(bdx, bdz);
        const minBotSep = 0.62;
        if (bDist < minBotSep) {
          const nx = bDist > 0.001 ? bdx / bDist : 1;
          const nz = bDist > 0.001 ? bdz / bDist : 0;
          const halfPush = (minBotSep - bDist) * 0.52;
          this.tryMove(bot, -nx * halfPush, -nz * halfPush, world);
          this.tryMove(other, nx * halfPush, nz * halfPush, world);
        }
      }

      const targetFloor = this.findFloorBelow(
        bot.group.position.x,
        bot.group.position.y,
        bot.group.position.z,
        world
      );
      bot.group.position.y = THREE.MathUtils.damp(bot.group.position.y, targetFloor, 14, dt);

      if (bot.actionTimer > 0) bot.actionTimer = Math.max(0, bot.actionTimer - dt);

      let legTarget = 0;
      let rightArmTarget = Math.sin(elapsed * 2 + i) * 0.05;
      if (walking) {
        bot.walkPhase += dt * 9.5;
        legTarget = Math.sin(bot.walkPhase) * 0.58;
        rightArmTarget = legTarget * 0.7;
      } else if (bot.actionTimer > 0 && (bot.role === 'builder' || bot.role === 'miner' || bot.role === 'farmer')) {
        rightArmTarget = -0.8 + Math.sin(elapsed * 10) * 0.55;
      }

      bot.leftLeg.rotation.x = THREE.MathUtils.damp(bot.leftLeg.rotation.x, legTarget, 14, dt);
      bot.rightLeg.rotation.x = THREE.MathUtils.damp(bot.rightLeg.rotation.x, -legTarget, 14, dt);
      bot.leftArm.rotation.x = THREE.MathUtils.damp(bot.leftArm.rotation.x, -legTarget * 0.7, 14, dt);
      bot.rightArm.rotation.x = THREE.MathUtils.damp(bot.rightArm.rotation.x, rightArmTarget, 14, dt);
    }
  }

  public getSummary(): string {
    if (this.bots.length === 0) return '';
    return this.bots
      .slice(0, 10)
      .map(
        (b) =>
          `${b.name}(${b.role})@(${Math.round(b.group.position.x)},${Math.round(b.group.position.z)})`
      )
      .join(', ');
  }

  public exportAll(): Array<{
    name: string;
    role: BotRole;
    x: number;
    z: number;
    color?: string;
    task?: string;
  }> {
    return this.bots.map((b) => ({
      name: b.name,
      role: b.role,
      x: Math.round(b.group.position.x),
      z: Math.round(b.group.position.z),
      color: b.color,
      task: b.task,
    }));
  }

  public importAll(
    list: Array<{ name: string; role: BotRole; x: number; z: number; color?: string; task?: string }>,
    world: VoxelWorld
  ) {
    this.clearAll();
    for (const item of list) {
      this.spawnBot(item, world);
    }
  }

  private disposeBot(bot: WorldBot) {
    this.root.remove(bot.group);
    bot.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
  }

  public clearAll() {
    while (this.bots.length > 0) {
      const bot = this.bots.pop();
      if (bot) this.disposeBot(bot);
    }
  }

  public dispose() {
    this.clearAll();
  }
}
