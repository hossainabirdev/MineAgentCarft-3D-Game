import * as THREE from 'three';
import {
  BLOCK_CATALOG,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type BlockType,
  type BotRole,
} from '../types/game';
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

export type BotSkill =
  | 'water_shower'
  | 'waterfall'
  | 'chop_trees'
  | 'dig_mine'
  | 'plant_garden'
  | 'build_work'
  | 'fire_beacon'
  | 'guard_patrol'
  | 'wander';

const DIGGABLE_NATURAL_BLOCKS = new Set<BlockType>([
  'grass',
  'dirt',
  'sand',
  'stone',
  'cobblestone',
  'mossy_stone',
]);

const REPLACEABLE_SOFT_BLOCKS = new Set<BlockType>(['grass', 'dirt', 'sand']);

const FLOWER_BLOOM_PALETTE: BlockType[] = [
  'rose_ceramic',
  'yellow_concrete',
  'coral_ceramic',
  'violet_ceramic',
  'pink_wool',
];

const WATER_DROPLET_COLORS = ['#38bdf8', '#7dd3fc', '#bae6fd'];

export function resolveBotSkill(role: BotRole, task?: string, blockType?: BlockType): BotSkill {
  const lower = (task || '').toLowerCase();

  if (/\b(waterfall|water\s*fall|cascade|jhorna|jharn[aā]?)\b/i.test(lower)) {
    return 'waterfall';
  }
  if (
    blockType === 'water' ||
    /\b(water|shower|sprinkler|spray|mist|fountain|pond|pool|stream|canal|irrigation|pani|jol|brishti)\b/i.test(
      lower
    )
  ) {
    return 'water_shower';
  }
  if (
    /\b(chop|cut\s*tree|tree\s*cut|trees|lumber|woodcut|timber|clear\s*tree|deforest|fell|gach|kath|kat[ao]?)\b/i.test(
      lower
    )
  ) {
    return 'chop_trees';
  }
  if (
    /\b(dig|mine|mining|excavat|quarry|trench|tunnel|pit|hole|ore|khud|khudo|gorto|mati)\b/i.test(
      lower
    )
  ) {
    return 'dig_mine';
  }
  if (
    /\b(plant|farm|garden|flower|orchard|replant|afforest|seed|crop|bagan|ful|lagao|ropon)\b/i.test(
      lower
    )
  ) {
    return 'plant_garden';
  }
  if (
    blockType === 'fire' ||
    /\b(fire|flame|campfire|bonfire|torch|hearth|agun|jalao)\b/i.test(lower)
  ) {
    return 'fire_beacon';
  }
  if (
    Boolean(blockType) ||
    /\b(build|wall|fence|path|road|pave|bridge|lamp|lantern|light|pillar|floor|platform|repair|bana|rasta|alo|deyal)\b/i.test(
      lower
    )
  ) {
    return 'build_work';
  }
  if (/\b(guard|patrol|defend|watch|sentry|protect|pahara|rakkhok)\b/i.test(lower)) {
    return 'guard_patrol';
  }

  if (role === 'miner') return 'dig_mine';
  if (role === 'farmer') return 'plant_garden';
  if (role === 'builder') return 'build_work';
  if (role === 'guard') return 'guard_patrol';
  return 'wander';
}

export interface WorldBot {
  id: string;
  name: string;
  role: BotRole;
  skill: BotSkill;
  color: string;
  task: string;
  blockType?: BlockType;
  group: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  homeX: number;
  homeY?: number;
  homeZ: number;
  radius: number;
  target: { x: number; z: number } | null;
  workTarget: { x: number; y: number; z: number } | null;
  waitTimer: number;
  stuckTimer: number;
  workCooldown: number;
  effectCooldown: number;
  workStepIndex: number;
  waterStage: number;
  walkPhase: number;
  patrolAngle: number;
  mode: 'patrol' | 'work' | 'follow' | 'gather';
  actionTimer: number;
  blastVel: THREE.Vector3;
  panicTimer: number;
  panicYaw: number;
}

export interface SavedBotEntry {
  name: string;
  role: BotRole;
  x: number;
  y?: number;
  z: number;
  color?: string;
  task?: string;
  radius?: number;
  blockType?: BlockType;
  mode?: 'patrol' | 'work' | 'follow' | 'gather';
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
  public onBlockEffect?: (
    x: number,
    y: number,
    z: number,
    color: string,
    count?: number
  ) => void;
  public onPlaySound?: (
    kind: 'place' | 'break' | 'splash' | 'ignite',
    x: number,
    y: number,
    z: number
  ) => void;
  public onUseBlock?: (x: number, y: number, z: number) => void;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  private getSpawnSurfaceY(x: number, z: number, world: VoxelWorld, requestedY?: number): number {
    if (requestedY !== undefined && Number.isFinite(requestedY)) {
      const clampedY = THREE.MathUtils.clamp(Math.round(requestedY), 1, WORLD_MAX_Y - 2);
      // Snap down up to 6 blocks if requestedY is slightly above an elevated floor/platform
      for (let y = clampedY; y >= Math.max(0, clampedY - 6); y--) {
        if (world.isSolidAt(x, y, z) && !world.isSolidAt(x, y + 1, z)) {
          return y;
        }
      }
      return clampedY;
    }
    return world.getSurfaceY(x, z);
  }

  public spawnBot(
    params: {
      name: string;
      role: BotRole;
      x: number;
      y?: number;
      z: number;
      color?: string;
      task?: string;
      radius?: number;
      blockType?: BlockType;
      mode?: 'patrol' | 'work' | 'follow' | 'gather';
    },
    world: VoxelWorld
  ): WorldBot {
    const x = THREE.MathUtils.clamp(Math.round(params.x), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    const z = THREE.MathUtils.clamp(Math.round(params.z), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    const surfY = this.getSpawnSurfaceY(x, z, world, params.y);
    const radius = THREE.MathUtils.clamp(Math.round(params.radius ?? 8), 2, 24);
    const taskLabel = (params.task || params.role).trim();
    const skill = resolveBotSkill(params.role, taskLabel, params.blockType);

    let defaultColor = ROLE_COLORS[params.role] || '#3b82f6';
    if (!params.color) {
      if (skill === 'water_shower' || skill === 'waterfall') defaultColor = '#0284c7';
      else if (skill === 'chop_trees') defaultColor = '#b45309';
      else if (skill === 'fire_beacon') defaultColor = '#ea580c';
      else if (skill === 'plant_garden') defaultColor = '#16a34a';
    }
    const tunicHex = params.color || defaultColor;

    const skinMat = new THREE.MeshStandardMaterial({ color: '#e5bc9c', roughness: 0.78 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.9 });
    const tunicMat = new THREE.MeshStandardMaterial({ color: tunicHex, roughness: 0.68 });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.4,
      metalness: 0.35,
    });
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

    // Role / skill accessory
    if (skill === 'water_shower' || skill === 'waterfall') {
      const nozzleMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        roughness: 0.35,
        metalness: 0.4,
      });
      const tank = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.16), nozzleMat);
      tank.position.set(0, 1.05, -0.2);
      group.add(tank);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.38, 8), nozzleMat);
      spout.rotation.x = Math.PI / 2;
      spout.position.set(0, -0.45, 0.2);
      rightArm.add(spout);
    } else if (skill === 'guard_patrol') {
      const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.25, 8), trimMat);
      spear.position.set(0, -0.2, 0.12);
      rightArm.add(spear);
    } else if (
      skill === 'chop_trees' ||
      skill === 'dig_mine' ||
      skill === 'build_work' ||
      params.role === 'builder' ||
      params.role === 'miner'
    ) {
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
    const initialMode =
      params.mode ??
      (skill === 'guard_patrol' ? 'patrol' : 'work');
    const bot: WorldBot = {
      id: `bot-${Date.now()}-${this.bots.length}`,
      name: params.name,
      role: params.role,
      skill,
      color: tunicHex,
      task: taskLabel,
      blockType: params.blockType,
      group,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      homeX: x,
      homeY: params.y !== undefined ? surfY : undefined,
      homeZ: z,
      radius,
      target: null,
      workTarget: null,
      waitTimer: 0.25 + Math.random() * 0.45,
      stuckTimer: 0,
      workCooldown: 0.2 + Math.random() * 0.4,
      effectCooldown: Math.random() * 0.15,
      workStepIndex: 0,
      waterStage: 0,
      walkPhase: Math.random() * Math.PI * 2,
      patrolAngle: Math.random() * Math.PI * 2,
      mode: initialMode,
      actionTimer: 0,
      blastVel: new THREE.Vector3(),
      panicTimer: 0,
      panicYaw: 0,
    };
    this.bots.push(bot);
    if (this.bots.length > 16) {
      const oldest = this.bots.shift();
      if (oldest) this.disposeBot(oldest);
    }
    return bot;
  }

  public commandBots(
    params: {
      command: 'follow' | 'patrol' | 'work' | 'gather' | 'remove_all';
      targetName?: string;
      x?: number;
      y?: number;
      z?: number;
      task?: string;
      radius?: number;
      role?: BotRole;
      blockType?: BlockType;
    },
    world?: VoxelWorld
  ): number {
    if (params.command === 'remove_all') {
      const count = this.bots.length;
      this.clearAll();
      return count;
    }

    const rawTarget = params.targetName?.trim().toLowerCase() ?? '';
    const matchAll =
      !rawTarget ||
      /^(all|everyone|everybody|all\s*bots|bots|shob|shobai|sobai)$/i.test(rawTarget);

    let affected = 0;
    for (const bot of this.bots) {
      if (!matchAll) {
        const nameLower = bot.name.toLowerCase();
        const roleLower = bot.role.toLowerCase();
        const skillLower = bot.skill.replace(/_/g, ' ');
        const matched =
          nameLower === rawTarget ||
          nameLower.includes(rawTarget) ||
          rawTarget.includes(nameLower) ||
          roleLower === rawTarget ||
          skillLower.includes(rawTarget);
        if (!matched) continue;
      }

      bot.mode = params.command;
      if (params.role) {
        bot.role = params.role;
      }
      if (params.task) {
        bot.task = params.task.trim();
      }
      if (params.blockType) {
        bot.blockType = params.blockType;
      }
      if (params.radius !== undefined && Number.isFinite(params.radius)) {
        bot.radius = THREE.MathUtils.clamp(Math.round(params.radius), 2, 24);
      }

      if (params.x !== undefined && params.z !== undefined) {
        const nx = THREE.MathUtils.clamp(Math.round(params.x), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        const nz = THREE.MathUtils.clamp(Math.round(params.z), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        bot.homeX = nx;
        bot.homeZ = nz;
        if (params.y !== undefined && Number.isFinite(params.y)) {
          bot.homeY = world
            ? this.getSpawnSurfaceY(nx, nz, world, params.y)
            : THREE.MathUtils.clamp(Math.round(params.y), 1, WORLD_MAX_Y - 2);
          // If moved directly to a high sky deck (> 8 blocks diff), teleport smoothly onto deck edge
          if (Math.abs(bot.group.position.y - (bot.homeY + 0.5)) > 7 && world) {
            bot.group.position.set(nx, bot.homeY + 0.5, nz);
          }
        } else {
          bot.homeY = undefined;
        }
        bot.target = { x: bot.homeX, z: bot.homeZ };
      } else if (params.y !== undefined && Number.isFinite(params.y)) {
        bot.homeY = world
          ? this.getSpawnSurfaceY(bot.homeX, bot.homeZ, world, params.y)
          : THREE.MathUtils.clamp(Math.round(params.y), 1, WORLD_MAX_Y - 2);
      }

      bot.skill = resolveBotSkill(bot.role, bot.task, bot.blockType);
      bot.workTarget = null;
      bot.workCooldown = 0.08;
      bot.waitTimer = 0.05;
      bot.waterStage = 0;
      bot.workStepIndex = 0;
      bot.stuckTimer = 0;
      affected++;
    }

    // Fallback: if a specific name missed completely and there is only 1 bot, command it
    if (affected === 0 && !matchAll && this.bots.length === 1) {
      return this.commandBots({ ...params, targetName: undefined }, world);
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

  private tryOpenBlockingDoor(nx: number, curY: number, nz: number, world: VoxelWorld) {
    if (!this.onUseBlock) return;
    const ix = Math.round(nx);
    const iz = Math.round(nz);
    const iy = Math.round(curY + 0.8);
    for (let dy = 0; dy <= 1; dy++) {
      const blk = world.getBlock(ix, iy + dy, iz);
      if (blk && blk.type === 'iron_door' && !blk.powered) {
        this.onUseBlock(ix, iy + dy, iz);
      }
    }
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

    const wouldDropOffDeck = (cx: number, cy: number, cz: number): boolean => {
      if (bot.homeY === undefined || bot.mode === 'follow') return false;
      const floor = this.findFloorBelow(cx, cy + 1.0, cz, world);
      return floor < bot.homeY - 3.5;
    };

    const nx = THREE.MathUtils.clamp(
      bot.group.position.x + stepX,
      WORLD_MIN_XZ + 1,
      WORLD_MAX_XZ - 1
    );
    if (
      !wouldDropOffDeck(nx, curY, bot.group.position.z) &&
      !this.collidesAt(nx, curY, bot.group.position.z, world) &&
      !overlapsAvoid(nx, curY, bot.group.position.z)
    ) {
      if (Math.abs(nx - bot.group.position.x) > 0.0005) moved = true;
      bot.group.position.x = nx;
    } else {
      this.tryOpenBlockingDoor(nx, curY, bot.group.position.z, world);
      if (
        !wouldDropOffDeck(nx, curY + 1.0, bot.group.position.z) &&
        !this.collidesAt(nx, curY + 1.0, bot.group.position.z, world) &&
        !overlapsAvoid(nx, curY + 1.0, bot.group.position.z)
      ) {
        bot.group.position.x = nx;
        bot.group.position.y = curY + 1.0;
        moved = true;
      }
    }

    const updatedY = bot.group.position.y;
    const nz = THREE.MathUtils.clamp(
      bot.group.position.z + stepZ,
      WORLD_MIN_XZ + 1,
      WORLD_MAX_XZ - 1
    );
    if (
      !wouldDropOffDeck(bot.group.position.x, updatedY, nz) &&
      !this.collidesAt(bot.group.position.x, updatedY, nz, world) &&
      !overlapsAvoid(bot.group.position.x, updatedY, nz)
    ) {
      if (Math.abs(nz - bot.group.position.z) > 0.0005) moved = true;
      bot.group.position.z = nz;
    } else {
      this.tryOpenBlockingDoor(bot.group.position.x, updatedY, nz, world);
      if (
        !wouldDropOffDeck(bot.group.position.x, updatedY + 1.0, nz) &&
        !this.collidesAt(bot.group.position.x, updatedY + 1.0, nz, world) &&
        !overlapsAvoid(bot.group.position.x, updatedY + 1.0, nz)
      ) {
        bot.group.position.z = nz;
        bot.group.position.y = updatedY + 1.0;
        moved = true;
      }
    }
    return moved;
  }

  private moveWithSteering(
    bot: WorldBot,
    dx: number,
    dz: number,
    step: number,
    world: VoxelWorld,
    avoidPos?: THREE.Vector3
  ): { moved: boolean; aimX: number; aimZ: number } {
    const dist = Math.hypot(dx, dz);
    if (dist < 0.001) return { moved: false, aimX: dx, aimZ: dz };
    const baseAngle = Math.atan2(dx, dz);
    const offsets = [0, 0.6, -0.6, 1.15, -1.15, 1.7, -1.7];
    for (const off of offsets) {
      const ang = baseAngle + off;
      const sx = Math.sin(ang) * step;
      const sz = Math.cos(ang) * step;
      if (this.tryMove(bot, sx, sz, world, avoidPos)) {
        return { moved: true, aimX: sx, aimZ: sz };
      }
    }
    return { moved: false, aimX: dx, aimZ: dz };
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
      bot.waitTimer = Math.max(bot.waitTimer, 0.5);
      bot.walkPhase += 0.22;
    }
    return moved;
  }

  public launchBotByBlast(
    bot: WorldBot,
    vx: number,
    vy: number,
    vz: number,
    panicSec = 5.0
  ) {
    bot.blastVel.set(vx, vy, vz);
    bot.panicTimer = Math.max(bot.panicTimer, panicSec);
    bot.panicYaw = Math.atan2(vx, vz);
    bot.workTarget = null;
    bot.target = null;
    bot.stuckTimer = 0;
  }

  private getZoneBaseY(bot: WorldBot, world: VoxelWorld): number {
    if (bot.homeY !== undefined) return bot.homeY;
    return world.getSurfaceY(bot.homeX, bot.homeZ);
  }

  private isSafeZoneModifyTarget(
    x: number,
    y: number,
    z: number,
    world: VoxelWorld,
    allowSoftOnly = false
  ): boolean {
    if (x < WORLD_MIN_XZ + 1 || x > WORLD_MAX_XZ - 1) return false;
    if (z < WORLD_MIN_XZ + 1 || z > WORLD_MAX_XZ - 1) return false;
    if (y <= 1 || y >= WORLD_MAX_Y - 1) return false;
    const existing = world.getBlock(x, y, z);
    if (!existing) return true;
    if (BLOCK_CATALOG[existing.type]?.redstone) return false;
    if (existing.type === 'iron_door' || existing.type === 'glass' || existing.type === 'tinted_glass') {
      return false;
    }
    if (allowSoftOnly) {
      return REPLACEABLE_SOFT_BLOCKS.has(existing.type) || existing.type === 'fire';
    }
    return true;
  }

  private scanChopTarget(bot: WorldBot, world: VoxelWorld): { x: number; y: number; z: number } | null {
    const r = bot.radius;
    const bx = Math.round(bot.group.position.x);
    const bz = Math.round(bot.group.position.z);
    const baseY = this.getZoneBaseY(bot, world);
    const minY = Math.max(1, baseY - 3);
    const maxY = Math.min(WORLD_MAX_Y - 1, baseY + 18);

    let bestLog: { x: number; y: number; z: number; score: number } | null = null;
    let bestLeaf: { x: number; y: number; z: number; score: number } | null = null;

    for (let x = Math.max(WORLD_MIN_XZ + 1, bot.homeX - r); x <= Math.min(WORLD_MAX_XZ - 1, bot.homeX + r); x++) {
      for (let z = Math.max(WORLD_MIN_XZ + 1, bot.homeZ - r); z <= Math.min(WORLD_MAX_XZ - 1, bot.homeZ + r); z++) {
        for (let y = minY; y <= maxY; y++) {
          const blk = world.getBlock(x, y, z);
          if (!blk) continue;
          if (blk.type === 'oak_log') {
            const score = Math.hypot(x - bx, z - bz) + (y - minY) * 0.35;
            if (!bestLog || score < bestLog.score) {
              bestLog = { x, y, z, score };
            }
          } else if (blk.type === 'leaves') {
            const score = Math.hypot(x - bx, z - bz) + (y - minY) * 0.25;
            if (!bestLeaf || score < bestLeaf.score) {
              bestLeaf = { x, y, z, score };
            }
          }
        }
      }
    }

    const chosen = bestLog ?? bestLeaf;
    return chosen ? { x: chosen.x, y: chosen.y, z: chosen.z } : null;
  }

  private scanDigTarget(bot: WorldBot, world: VoxelWorld): { x: number; y: number; z: number } | null {
    const r = bot.radius;
    const bx = Math.round(bot.group.position.x);
    const bz = Math.round(bot.group.position.z);
    const homeBaseY = this.getZoneBaseY(bot, world);
    const minDigY = Math.max(2, homeBaseY - 4);
    let best: { x: number; y: number; z: number; score: number } | null = null;

    for (let x = Math.max(WORLD_MIN_XZ + 2, bot.homeX - r); x <= Math.min(WORLD_MAX_XZ - 2, bot.homeX + r); x++) {
      for (let z = Math.max(WORLD_MIN_XZ + 2, bot.homeZ - r); z <= Math.min(WORLD_MAX_XZ - 2, bot.homeZ + r); z++) {
        // Never dig directly under the bot's current standing column
        if (x === bx && z === bz) continue;
        const surfY = world.getSurfaceY(x, z);
        if (surfY < minDigY) continue;
        const blk = world.getBlock(x, surfY, z);
        if (!blk || blk.byAI) continue;
        if (!DIGGABLE_NATURAL_BLOCKS.has(blk.type)) continue;
        // Prefer mining outer/higher columns first so bot has clear footing
        const dist = Math.hypot(x - bx, z - bz);
        const score = dist - (surfY - minDigY) * 0.65;
        if (!best || score < best.score) {
          best = { x, y: surfY, z, score };
        }
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z } : null;
  }

  private scanGardenSpot(bot: WorldBot, world: VoxelWorld): { x: number; y: number; z: number } | null {
    const r = Math.min(bot.radius, 12);
    for (let attempt = 0; attempt < 28; attempt++) {
      const rx = THREE.MathUtils.clamp(
        bot.homeX + Math.round((Math.random() * 2 - 1) * r),
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );
      const rz = THREE.MathUtils.clamp(
        bot.homeZ + Math.round((Math.random() * 2 - 1) * r),
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );
      const sy = world.getSurfaceY(rx, rz);
      if (bot.homeY !== undefined && Math.abs(sy - bot.homeY) > 3) continue;
      const ground = world.getBlock(rx, sy, rz);
      if (!ground || !REPLACEABLE_SOFT_BLOCKS.has(ground.type)) continue;
      if (world.getBlock(rx, sy + 1, rz) || world.getBlock(rx, sy + 2, rz)) continue;
      // Keep spacing from adjacent flowers/logs so garden looks natural
      let crowded = false;
      for (let dx = -1; dx <= 1 && !crowded; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dz === 0) continue;
          const nb = world.getBlock(rx + dx, sy + 1, rz + dz);
          if (nb && (nb.type === 'oak_log' || nb.type === 'leaves' || FLOWER_BLOOM_PALETTE.includes(nb.type))) {
            crowded = true;
            break;
          }
        }
      }
      if (!crowded) {
        return { x: rx, y: sy + 1, z: rz };
      }
    }
    return null;
  }

  private getNextBuildPoint(bot: WorldBot, world: VoxelWorld): { x: number; y: number; z: number; type: BlockType } | null {
    const lower = bot.task.toLowerCase();
    const r = THREE.MathUtils.clamp(bot.radius, 3, 12);
    const wantsLights = /\b(lamp|light|lantern|glow|alo)\b/i.test(lower);
    const wantsWall = /\b(wall|fence|border|deyal)\b/i.test(lower);

    let mat: BlockType = bot.blockType || 'cobblestone';
    if (!bot.blockType) {
      if (wantsLights) mat = 'lantern';
      else if (wantsWall) mat = 'stone';
      else if (/\b(wood|oak|plank|bridge|deck)\b/i.test(lower)) mat = 'oak_planks';
      else if (/\b(brick)\b/i.test(lower)) mat = 'brick';
    }

    if (wantsLights) {
      const spots = [
        [bot.homeX - r, bot.homeZ - r],
        [bot.homeX, bot.homeZ - r],
        [bot.homeX + r, bot.homeZ - r],
        [bot.homeX + r, bot.homeZ],
        [bot.homeX + r, bot.homeZ + r],
        [bot.homeX, bot.homeZ + r],
        [bot.homeX - r, bot.homeZ + r],
        [bot.homeX - r, bot.homeZ],
      ];
      for (let s = 0; s < spots.length; s++) {
        const idx = (bot.workStepIndex + s) % spots.length;
        const px = THREE.MathUtils.clamp(spots[idx][0], WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        const pz = THREE.MathUtils.clamp(spots[idx][1], WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        const sy = this.getSpawnSurfaceY(px, pz, world, bot.homeY);
        const top = world.getBlock(px, sy + 1, pz);
        if (!top) {
          bot.workStepIndex = idx + 1;
          return { x: px, y: sy + 1, z: pz, type: mat };
        }
      }
      return null;
    }

    if (wantsWall) {
      const ring: Array<[number, number]> = [];
      for (let x = bot.homeX - r; x <= bot.homeX + r; x++) {
        ring.push([x, bot.homeZ - r]);
        if (Math.abs(x - bot.homeX) > 1) ring.push([x, bot.homeZ + r]); // leave gate on +Z
      }
      for (let z = bot.homeZ - r + 1; z <= bot.homeZ + r - 1; z++) {
        ring.push([bot.homeX - r, z]);
        ring.push([bot.homeX + r, z]);
      }
      for (let s = 0; s < ring.length; s++) {
        const idx = (bot.workStepIndex + s) % ring.length;
        const px = THREE.MathUtils.clamp(ring[idx][0], WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        const pz = THREE.MathUtils.clamp(ring[idx][1], WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
        const sy = this.getSpawnSurfaceY(px, pz, world, bot.homeY);
        if (!world.getBlock(px, sy + 1, pz)) {
          bot.workStepIndex = idx + 1;
          return { x: px, y: sy + 1, z: pz, type: mat };
        }
      }
      return null;
    }

    // Default builder work: crisp courtyard cross-path / paving tiles around (homeX, homeZ)
    const pathTiles: Array<[number, number]> = [];
    for (let d = -r; d <= r; d++) {
      pathTiles.push([bot.homeX + d, bot.homeZ]);
      if (d !== 0) pathTiles.push([bot.homeX, bot.homeZ + d]);
    }
    for (let s = 0; s < pathTiles.length; s++) {
      const idx = (bot.workStepIndex + s) % pathTiles.length;
      const px = THREE.MathUtils.clamp(pathTiles[idx][0], WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
      const pz = THREE.MathUtils.clamp(pathTiles[idx][1], WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
      const sy = this.getSpawnSurfaceY(px, pz, world, bot.homeY);
      const blk = world.getBlock(px, sy, pz);
      if (blk && blk.type !== mat && REPLACEABLE_SOFT_BLOCKS.has(blk.type)) {
        bot.workStepIndex = idx + 1;
        return { x: px, y: sy, z: pz, type: mat };
      }
    }
    return null;
  }

  private buildWaterfallStep(bot: WorldBot, world: VoxelWorld): boolean {
    const cx = bot.homeX;
    const cz = bot.homeZ;
    const baseY = this.getZoneBaseY(bot, world);
    const spoutZ = THREE.MathUtils.clamp(cz - 1, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    let changed = false;

    // Step 0..4: build mossy stone cascade spine behind spout & 3x3 stone-rimmed basin
    if (bot.waterStage === 0) {
      for (let h = 1; h <= 4; h++) {
        if (this.isSafeZoneModifyTarget(cx, baseY + h, spoutZ - 1, world)) {
          if (world.setBlock(cx, baseY + h, spoutZ - 1, h % 2 === 0 ? 'mossy_stone' : 'stone', true)) {
            changed = true;
          }
        }
      }
      // Stone lip on top so water drops forward cleanly
      if (this.isSafeZoneModifyTarget(cx, baseY + 4, spoutZ, world, true)) {
        if (world.setBlock(cx, baseY + 4, spoutZ, 'mossy_stone', true)) changed = true;
      }
      // Bounded 3x3 stone rim at baseY around (cx, cz + 1)
      const poolCenterZ = THREE.MathUtils.clamp(cz + 1, WORLD_MIN_XZ + 3, WORLD_MAX_XZ - 3);
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          const isRim = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          const px = cx + dx;
          const pz = poolCenterZ + dz;
          if (isRim && this.isSafeZoneModifyTarget(px, baseY, pz, world, true)) {
            if (world.setBlock(px, baseY, pz, (dx + dz) % 2 === 0 ? 'cobblestone' : 'mossy_stone', true)) {
              changed = true;
            }
          } else if (!isRim && this.isSafeZoneModifyTarget(px, baseY, pz, world, true)) {
            if (world.setBlock(px, baseY, pz, 'water', true)) {
              changed = true;
            }
          }
        }
      }
      bot.waterStage = 1;
      bot.actionTimer = 0.8;
      if (changed) {
        this.onPlaySound?.('splash', cx, baseY + 1, cz);
      }
      return changed;
    }

    // Step 1: place vertical water stream blocks from baseY + 3 down to baseY + 1 at (cx, spoutZ)
    for (let h = 4; h >= 1; h--) {
      const targetZ = h === 4 ? cz : spoutZ + 1;
      const clampedZ = THREE.MathUtils.clamp(targetZ, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
      const existing = world.getBlock(cx, baseY + h, clampedZ);
      if (!existing || existing.type === 'water') {
        if (world.setBlock(cx, baseY + h, clampedZ, 'water', true)) {
          changed = true;
        }
      }
    }
    bot.waterStage = 2;
    bot.actionTimer = 0.6;
    if (changed) {
      this.onPlaySound?.('splash', cx, baseY + 2, cz);
    }
    return changed;
  }

  private executeBotSkill(bot: WorldBot, dt: number, world: VoxelWorld): boolean {
    if (bot.mode === 'remove_all' as string) return false;
    let worldChanged = false;

    bot.effectCooldown -= dt;
    bot.workCooldown -= dt;

    // Continuous water shower / waterfall mist particle aura (works even while patrolling or following!)
    if (bot.skill === 'water_shower' || bot.skill === 'waterfall') {
      if (bot.effectCooldown <= 0) {
        bot.effectCooldown = bot.skill === 'waterfall' ? 0.14 : 0.16;
        const dropColor = WATER_DROPLET_COLORS[Math.floor(Math.random() * WATER_DROPLET_COLORS.length)];
        if (bot.skill === 'waterfall') {
          const baseY = this.getZoneBaseY(bot, world);
          const offX = (Math.random() - 0.5) * 0.9;
          const offY = 1.0 + Math.random() * 3.4;
          const offZ = (Math.random() - 0.5) * 0.9;
          this.onBlockEffect?.(bot.homeX + offX, baseY + offY, bot.homeZ + offZ, dropColor, 4);
        } else {
          // Shower nozzle spray descending over bot's current zone position
          const bx = bot.group.position.x + (Math.random() - 0.5) * 1.4;
          const bz = bot.group.position.z + (Math.random() - 0.5) * 1.4;
          const topY = bot.group.position.y + 2.4 + Math.random() * 1.4;
          this.onBlockEffect?.(bx, topY, bz, dropColor, 3);
          this.onBlockEffect?.(
            bx + (Math.random() - 0.5) * 0.6,
            topY - 1.2,
            bz + (Math.random() - 0.5) * 0.6,
            '#bae6fd',
            2
          );
        }
      }
    } else if (bot.skill === 'fire_beacon' && bot.effectCooldown <= 0) {
      bot.effectCooldown = 0.28;
      this.onBlockEffect?.(
        bot.homeX + (Math.random() - 0.5) * 0.6,
        this.getZoneBaseY(bot, world) + 1.4,
        bot.homeZ + (Math.random() - 0.5) * 0.6,
        '#fb923c',
        2
      );
    }

    if (bot.mode === 'follow' || bot.workCooldown > 0) {
      return false;
    }

    const bx = Math.round(bot.group.position.x);
    const bz = Math.round(bot.group.position.z);

    switch (bot.skill) {
      case 'waterfall': {
        bot.workCooldown = bot.waterStage < 2 ? 0.55 : 2.2;
        if (Math.hypot(bot.homeX - bot.group.position.x, bot.homeZ - bot.group.position.z) <= 5.5) {
          if (this.buildWaterfallStep(bot, world)) {
            worldChanged = true;
          }
        } else {
          bot.target = { x: bot.homeX, z: bot.homeZ };
        }
        break;
      }

      case 'water_shower': {
        bot.workCooldown = 0.85;
        const baseY = this.getZoneBaseY(bot, world);
        // Extinguish any nearby open fire within 3 blocks & vertical flames
        for (let dx = -3; dx <= 3; dx++) {
          for (let dz = -3; dz <= 3; dz++) {
            for (let dy = 0; dy <= 4; dy++) {
              const fy = baseY + dy;
              if (fy < 1 || fy > WORLD_MAX_Y) continue;
              const top = world.getBlock(bx + dx, fy, bz + dz);
              if (top && top.type === 'fire') {
                if (world.removeBlock(bx + dx, fy, bz + dz)) {
                  worldChanged = true;
                  this.onBlockEffect?.(bx + dx, fy + 0.3, bz + dz, '#bae6fd', 4);
                  this.onPlaySound?.('splash', bx + dx, fy, bz + dz);
                }
              }
            }
          }
        }
        // Build a neat central sprinkler basin on stage 0, then irrigate soft grass pockets cleanly
        if (bot.waterStage === 0) {
          const sy = this.getSpawnSurfaceY(bot.homeX, bot.homeZ, world, bot.homeY);
          if (this.isSafeZoneModifyTarget(bot.homeX, sy, bot.homeZ, world, true)) {
            if (world.setBlock(bot.homeX, sy, bot.homeZ, 'water', true)) {
              worldChanged = true;
              this.onPlaySound?.('splash', bot.homeX, sy + 0.5, bot.homeZ);
            }
          }
          bot.waterStage = 1;
          bot.actionTimer = 0.65;
        } else {
          const sy = world.getSurfaceY(bx, bz);
          const ground = world.getBlock(bx, sy, bz);
          // Only create shallow recessed water pockets on flat natural ground surrounded by solid edges (won't flood walls or sky edges)
          if (
            ground &&
            !ground.byAI &&
            REPLACEABLE_SOFT_BLOCKS.has(ground.type) &&
            (bot.homeY === undefined || Math.abs(sy - bot.homeY) <= 2)
          ) {
            const hasWallNeighbors =
              world.isSolidAt(bx + 1, sy, bz) &&
              world.isSolidAt(bx - 1, sy, bz) &&
              world.isSolidAt(bx, sy, bz + 1) &&
              world.isSolidAt(bx, sy, bz - 1);
            if (hasWallNeighbors && Math.random() < 0.35) {
              if (world.setBlock(bx, sy, bz, 'water', true)) {
                worldChanged = true;
                bot.actionTimer = 0.5;
                this.onPlaySound?.('splash', bx, sy + 0.5, bz);
              }
            }
          }
        }
        break;
      }

      case 'chop_trees': {
        bot.workCooldown = 0.38;
        if (
          !bot.workTarget ||
          !['oak_log', 'leaves'].includes(
            world.getBlock(bot.workTarget.x, bot.workTarget.y, bot.workTarget.z)?.type ?? ''
          )
        ) {
          bot.workTarget = this.scanChopTarget(bot, world);
          if (!bot.workTarget) {
            bot.workCooldown = 1.8;
            break;
          }
          bot.target = { x: bot.workTarget.x, z: bot.workTarget.z };
        }
        const wt = bot.workTarget;
        const dist = Math.hypot(wt.x - bot.group.position.x, wt.z - bot.group.position.z);
        if (dist <= 2.9) {
          const blk = world.getBlock(wt.x, wt.y, wt.z);
          if (blk && (blk.type === 'oak_log' || blk.type === 'leaves')) {
            const fxColor = blk.type === 'oak_log' ? '#92400e' : '#4ade80';
            if (world.removeBlock(wt.x, wt.y, wt.z)) {
              worldChanged = true;
              bot.actionTimer = 0.65;
              this.onBlockEffect?.(wt.x, wt.y, wt.z, fxColor, 6);
              this.onPlaySound?.('break', wt.x, wt.y, wt.z);
            }
          }
          bot.workTarget = null;
        } else {
          bot.target = { x: wt.x, z: wt.z };
        }
        break;
      }

      case 'dig_mine': {
        bot.workCooldown = 0.42;
        if (
          !bot.workTarget ||
          !DIGGABLE_NATURAL_BLOCKS.has(
            world.getBlock(bot.workTarget.x, bot.workTarget.y, bot.workTarget.z)?.type ?? 'water'
          )
        ) {
          bot.workTarget = this.scanDigTarget(bot, world);
          if (!bot.workTarget) {
            bot.workCooldown = 2.0;
            break;
          }
          bot.target = { x: bot.workTarget.x, z: bot.workTarget.z };
        }
        const wt = bot.workTarget;
        const dist = Math.hypot(wt.x - bot.group.position.x, wt.z - bot.group.position.z);
        if (dist <= 2.9 && (wt.x !== bx || wt.z !== bz)) {
          const blk = world.getBlock(wt.x, wt.y, wt.z);
          if (blk && !blk.byAI && DIGGABLE_NATURAL_BLOCKS.has(blk.type)) {
            const fxColor =
              blk.type === 'grass' ? '#4ade80' : blk.type === 'dirt' ? '#92400e' : '#94a3b8';
            if (world.removeBlock(wt.x, wt.y, wt.z)) {
              worldChanged = true;
              bot.actionTimer = 0.65;
              this.onBlockEffect?.(wt.x, wt.y, wt.z, fxColor, 6);
              this.onPlaySound?.('break', wt.x, wt.y, wt.z);
            }
          }
          bot.workTarget = null;
        } else if (dist > 2.9) {
          bot.target = { x: wt.x, z: wt.z };
        } else {
          bot.workTarget = null;
        }
        break;
      }

      case 'plant_garden': {
        bot.workCooldown = 0.9;
        if (!bot.workTarget || world.getBlock(bot.workTarget.x, bot.workTarget.y, bot.workTarget.z)) {
          bot.workTarget = this.scanGardenSpot(bot, world);
          if (!bot.workTarget) {
            bot.workCooldown = 2.2;
            break;
          }
          bot.target = { x: bot.workTarget.x, z: bot.workTarget.z };
        }
        const wt = bot.workTarget;
        if (Math.hypot(wt.x - bot.group.position.x, wt.z - bot.group.position.z) <= 2.7) {
          const plantSapling = Math.random() < 0.25 && !bot.blockType;
          if (plantSapling) {
            world.setBlock(wt.x, wt.y, wt.z, 'oak_log', true);
            world.setBlock(wt.x, wt.y + 1, wt.z, 'oak_log', true);
            for (let dx = -1; dx <= 1; dx++) {
              for (let dz = -1; dz <= 1; dz++) {
                if (!world.getBlock(wt.x + dx, wt.y + 2, wt.z + dz)) {
                  world.setBlock(wt.x + dx, wt.y + 2, wt.z + dz, 'leaves', true);
                }
              }
            }
            worldChanged = true;
            this.onBlockEffect?.(wt.x, wt.y + 1, wt.z, '#4ade80', 7);
          } else {
            const bloom =
              bot.blockType ||
              FLOWER_BLOOM_PALETTE[Math.floor(Math.random() * FLOWER_BLOOM_PALETTE.length)];
            if (world.setBlock(wt.x, wt.y, wt.z, bloom, true, undefined, 'pillar')) {
              worldChanged = true;
              this.onBlockEffect?.(wt.x, wt.y, wt.z, '#f472b6', 6);
            }
          }
          bot.actionTimer = 0.65;
          this.onPlaySound?.('place', wt.x, wt.y, wt.z);
          bot.workTarget = null;
        } else {
          bot.target = { x: wt.x, z: wt.z };
        }
        break;
      }

      case 'build_work': {
        bot.workCooldown = 0.45;
        if (!bot.workTarget) {
          const next = this.getNextBuildPoint(bot, world);
          if (!next) {
            bot.workCooldown = 2.2;
            break;
          }
          bot.workTarget = { x: next.x, y: next.y, z: next.z };
          bot.target = { x: next.x, z: next.z };
          if (Math.hypot(next.x - bot.group.position.x, next.z - bot.group.position.z) <= 2.9) {
            if (world.setBlock(next.x, next.y, next.z, next.type, true)) {
              worldChanged = true;
              bot.actionTimer = 0.6;
              this.onBlockEffect?.(next.x, next.y, next.z, '#f59e0b', 5);
              this.onPlaySound?.('place', next.x, next.y, next.z);
            }
            bot.workTarget = null;
          }
        } else {
          const wt = bot.workTarget;
          if (Math.hypot(wt.x - bot.group.position.x, wt.z - bot.group.position.z) <= 2.9) {
            const mat = bot.blockType || (/\b(lamp|light|lantern)\b/i.test(bot.task) ? 'lantern' : 'cobblestone');
            if (world.setBlock(wt.x, wt.y, wt.z, mat, true)) {
              worldChanged = true;
              bot.actionTimer = 0.6;
              this.onBlockEffect?.(wt.x, wt.y, wt.z, '#f59e0b', 5);
              this.onPlaySound?.('place', wt.x, wt.y, wt.z);
            }
            bot.workTarget = null;
          } else {
            bot.target = { x: wt.x, z: wt.z };
          }
        }
        break;
      }

      case 'fire_beacon': {
        bot.workCooldown = 1.2;
        const baseY = this.getZoneBaseY(bot, world);
        if (Math.hypot(bot.homeX - bot.group.position.x, bot.homeZ - bot.group.position.z) <= 3.5) {
          const plinth = world.getBlock(bot.homeX, baseY, bot.homeZ);
          if (!plinth || REPLACEABLE_SOFT_BLOCKS.has(plinth.type)) {
            if (world.setBlock(bot.homeX, baseY, bot.homeZ, 'cobblestone', true)) worldChanged = true;
          }
          const top = world.getBlock(bot.homeX, baseY + 1, bot.homeZ);
          if (!top) {
            if (world.setBlock(bot.homeX, baseY + 1, bot.homeZ, 'fire', true)) {
              worldChanged = true;
              bot.actionTimer = 0.7;
              this.onPlaySound?.('ignite', bot.homeX, baseY + 1, bot.homeZ);
            }
          }
        } else {
          bot.target = { x: bot.homeX, z: bot.homeZ };
        }
        break;
      }

      case 'guard_patrol':
      case 'wander':
      default:
        bot.workCooldown = 1.5;
        break;
    }

    return worldChanged;
  }

  public update(
    delta: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    elapsed: number,
    companionPos?: THREE.Vector3
  ) {
    const dt = Math.min(delta, 0.05);
    let anyWorldChanged = false;

    for (let i = 0; i < this.bots.length; i++) {
      const bot = this.bots[i];
      let walking = false;
      if (bot.panicTimer > 0) {
        bot.panicTimer = Math.max(0, bot.panicTimer - dt);
      }

      const inBlastFlight = bot.blastVel.lengthSq() > 0.05;
      if (inBlastFlight) {
        const nextX = THREE.MathUtils.clamp(
          bot.group.position.x + bot.blastVel.x * dt,
          WORLD_MIN_XZ + 1.5,
          WORLD_MAX_XZ - 1.5
        );
        const nextZ = THREE.MathUtils.clamp(
          bot.group.position.z + bot.blastVel.z * dt,
          WORLD_MIN_XZ + 1.5,
          WORLD_MAX_XZ - 1.5
        );
        if (!this.collidesAt(nextX, bot.group.position.y, bot.group.position.z, world)) {
          bot.group.position.x = nextX;
        } else {
          bot.blastVel.x *= -0.35;
        }
        if (!this.collidesAt(bot.group.position.x, bot.group.position.y, nextZ, world)) {
          bot.group.position.z = nextZ;
        } else {
          bot.blastVel.z *= -0.35;
        }

        bot.blastVel.y -= 23.0 * dt;
        const candY = bot.group.position.y + bot.blastVel.y * dt;
        const floorY = this.findFloorBelow(
          bot.group.position.x,
          Math.max(bot.group.position.y + 0.5, candY + 0.5),
          bot.group.position.z,
          world
        );
        if (candY <= floorY && bot.blastVel.y <= 0) {
          bot.group.position.y = floorY;
          if (bot.blastVel.y < -6.5) {
            bot.blastVel.y = Math.abs(bot.blastVel.y) * 0.25;
            bot.blastVel.x *= 0.5;
            bot.blastVel.z *= 0.5;
          } else {
            bot.blastVel.y = 0;
            bot.blastVel.x *= 0.45;
            bot.blastVel.z *= 0.45;
          }
        } else {
          bot.group.position.y = Math.min(WORLD_MAX_Y - 1, Math.max(0.5, candY));
        }

        const drag = Math.pow(0.84, dt * 10);
        bot.blastVel.x *= drag;
        bot.blastVel.z *= drag;
        if (bot.blastVel.lengthSq() < 0.2) {
          bot.blastVel.set(0, 0, 0);
        }
        bot.group.rotation.y = lerpAngle(bot.group.rotation.y, bot.panicYaw, dt * 10);
        walking = true;
      } else if (bot.panicTimer > 0) {
        // Sprint away from blast zone temporarily
        const fx = Math.sin(bot.panicYaw);
        const fz = Math.cos(bot.panicYaw);
        const fleeStep = 6.8 * dt;
        const steered = this.moveWithSteering(bot, fx, fz, fleeStep, world, playerPos);
        walking = steered.moved;
        if (!steered.moved) {
          bot.panicYaw += (Math.random() > 0.5 ? 1 : -1) * 0.9;
        }
        bot.group.rotation.y = lerpAngle(
          bot.group.rotation.y,
          Math.atan2(steered.aimX, steered.aimZ),
          dt * 12
        );
      } else {
        if (this.executeBotSkill(bot, dt, world)) {
          anyWorldChanged = true;
        }

        if (bot.mode === 'follow') {
          const pdx = playerPos.x - bot.group.position.x + Math.cos(i * 2.1) * 2.4;
          const pdz = playerPos.z - bot.group.position.z + Math.sin(i * 2.1) * 2.4;
          const dist = Math.hypot(pdx, pdz);
          if (dist > 3.0) {
            const step = Math.min(dist - 2.0, 4.4 * dt);
            const steered = this.moveWithSteering(bot, pdx, pdz, step, world, playerPos);
            walking = steered.moved;
            bot.group.rotation.y = lerpAngle(
              bot.group.rotation.y,
              Math.atan2(steered.aimX, steered.aimZ),
              dt * 8
            );
          }
        } else {
          if (!bot.target) {
            bot.waitTimer -= dt;
            if (bot.waitTimer <= 0) {
              if (bot.workTarget) {
                bot.target = { x: bot.workTarget.x, z: bot.workTarget.z };
              } else if (bot.mode === 'patrol' || bot.skill === 'guard_patrol') {
                bot.patrolAngle += Math.PI / 2;
                const rad = Math.min(Math.max(4, bot.radius), 10);
                bot.target = {
                  x: THREE.MathUtils.clamp(
                    Math.round(bot.homeX + Math.cos(bot.patrolAngle) * rad),
                    WORLD_MIN_XZ + 2,
                    WORLD_MAX_XZ - 2
                  ),
                  z: THREE.MathUtils.clamp(
                    Math.round(bot.homeZ + Math.sin(bot.patrolAngle) * rad),
                    WORLD_MIN_XZ + 2,
                    WORLD_MAX_XZ - 2
                  ),
                };
              } else {
                const ang = Math.random() * Math.PI * 2;
                const maxR =
                  bot.mode === 'gather'
                    ? 3
                    : bot.skill === 'waterfall' || bot.skill === 'fire_beacon'
                    ? 3.5
                    : Math.max(3, Math.min(bot.radius, 10));
                const rad = 1.5 + Math.random() * maxR;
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
            const stopDist = bot.workTarget ? 2.2 : 0.65;
            if (dist < stopDist || bot.stuckTimer > 2.2) {
              if (bot.stuckTimer > 2.2 && bot.workTarget) {
                bot.workTarget = null;
              }
              bot.target = null;
              bot.waitTimer = bot.skill === 'wander' || bot.skill === 'guard_patrol' ? 1.4 + Math.random() * 1.8 : 0.35 + Math.random() * 0.5;
              bot.actionTimer = Math.max(bot.actionTimer, 0.7);
            } else {
              const speed =
                bot.role === 'guard' || bot.workTarget ? 3.8 : 3.0;
              const step = Math.min(dist, speed * dt);
              const steered = this.moveWithSteering(bot, dx, dz, step, world, playerPos);
              walking = steered.moved;
              if (!walking) {
                bot.stuckTimer += dt;
              } else {
                bot.stuckTimer = 0;
              }
              bot.group.rotation.y = lerpAngle(
                bot.group.rotation.y,
                Math.atan2(steered.aimX, steered.aimZ),
                dt * 9
              );
            }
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

      if (!inBlastFlight) {
        const targetFloor = this.findFloorBelow(
          bot.group.position.x,
          bot.group.position.y,
          bot.group.position.z,
          world
        );
        bot.group.position.y = THREE.MathUtils.damp(bot.group.position.y, targetFloor, 14, dt);
      }

      if (bot.actionTimer > 0) bot.actionTimer = Math.max(0, bot.actionTimer - dt);

      let legTarget = 0;
      let rightArmTarget = Math.sin(elapsed * 2 + i) * 0.05;
      if (inBlastFlight) {
        bot.walkPhase += dt * 16;
        legTarget = Math.sin(bot.walkPhase) * 0.78;
        rightArmTarget = -1.1 + Math.sin(bot.walkPhase) * 0.65;
      } else if (walking) {
        bot.walkPhase += dt * (bot.panicTimer > 0 ? 15.5 : 9.5);
        legTarget = Math.sin(bot.walkPhase) * (bot.panicTimer > 0 ? 0.78 : 0.58);
        rightArmTarget = legTarget * (bot.panicTimer > 0 ? 1.15 : 0.7);
      } else if (bot.actionTimer > 0 && bot.skill !== 'wander') {
        rightArmTarget = -0.85 + Math.sin(elapsed * 11) * 0.58;
      } else if (bot.skill === 'guard_patrol') {
        bot.head.rotation.y = Math.sin(elapsed * 1.4 + i) * 0.45;
      }

      bot.leftLeg.rotation.x = THREE.MathUtils.damp(bot.leftLeg.rotation.x, legTarget, 14, dt);
      bot.rightLeg.rotation.x = THREE.MathUtils.damp(bot.rightLeg.rotation.x, -legTarget, 14, dt);
      bot.leftArm.rotation.x = THREE.MathUtils.damp(
        bot.leftArm.rotation.x,
        -legTarget * 0.7,
        14,
        dt
      );
      bot.rightArm.rotation.x = THREE.MathUtils.damp(
        bot.rightArm.rotation.x,
        rightArmTarget,
        14,
        dt
      );
    }

    if (anyWorldChanged) {
      world.syncMeshes();
    }
  }

  public getSummary(): string {
    if (this.bots.length === 0) return '';
    return this.bots
      .slice(0, 12)
      .map((b) => {
        const curX = Math.round(b.group.position.x);
        const curY = Math.round(b.group.position.y);
        const curZ = Math.round(b.group.position.z);
        const homeStr =
          b.homeY !== undefined
            ? `(${b.homeX},${b.homeY},${b.homeZ})`
            : `(${b.homeX},${b.homeZ})`;
        return `${b.name}[${b.role}|skill=${b.skill}|mode=${b.mode}|at=(${curX},${curY},${curZ})|zone=${homeStr} r=${b.radius}|task="${b.task}"]`;
      })
      .join('; ');
  }

  public exportAll(): SavedBotEntry[] {
    return this.bots.map((b) => ({
      name: b.name,
      role: b.role,
      x: b.homeX,
      ...(b.homeY !== undefined ? { y: b.homeY } : {}),
      z: b.homeZ,
      color: b.color,
      task: b.task,
      radius: b.radius,
      ...(b.blockType ? { blockType: b.blockType } : {}),
      mode: b.mode,
    }));
  }

  public importAll(list: SavedBotEntry[], world: VoxelWorld) {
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
