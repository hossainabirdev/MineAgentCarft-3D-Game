import * as THREE from 'three';
import { BLOCK_CATALOG, WORLD_MAX_XZ, WORLD_MAX_Y, WORLD_MIN_XZ, type BlockFacing } from '../types/game';
import { soundEngine } from './sound';
import { coordKey, type VoxelEntry, type VoxelWorld } from './voxelWorld';

export type TechTriggerKind = 'ignite_tnt' | 'ignite_nuke' | 'launch_thruster' | 'toggle_weather';

function facingToVec(facing?: BlockFacing): { dx: number; dz: number } {
  switch (facing) {
    case 'e':
      return { dx: 1, dz: 0 };
    case 's':
      return { dx: 0, dz: 1 };
    case 'w':
      return { dx: -1, dz: 0 };
    case 'n':
    default:
      return { dx: 0, dz: -1 };
  }
}

const CARDINAL_4: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NEIGHBORS_6: Array<[number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function vecToFacing(dx: number, dz: number): BlockFacing {
  if (Math.abs(dx) >= Math.abs(dz)) {
    return dx >= 0 ? 'e' : 'w';
  }
  return dz >= 0 ? 's' : 'n';
}

function isRedstoneCarrierType(type: string): boolean {
  return (
    type === 'redstone_wire' ||
    type === 'redstone_repeater' ||
    type === 'redstone_lever' ||
    type === 'redstone_button' ||
    type === 'redstone_plate' ||
    type === 'redstone_torch'
  );
}

const WIRE_MAX_SIGNAL = 128;

const CASING_CONDUCTOR_TYPES = new Set<string>([
  'iron',
  'gold',
  'copper',
  'slate',
  'obsidian',
  'black_concrete',
  'gray_concrete',
  'light_gray_concrete',
  'white_concrete',
  'yellow_concrete',
  'orange_concrete',
  'marble',
  'uranium',
  'tnt',
  'nuke_core',
]);

export class RedstoneSystem {
  private readonly activeLevers = new Set<string>();
  private readonly buttonTimers = new Map<string, number>();
  private readonly manualPlateTimers = new Map<string, number>();
  private readonly manualOpenDoors = new Set<string>();
  private repeaterPrevPowered = new Set<string>();
  private repeaterInputFrom = new Map<string, 'horiz_back' | 'below' | 'above'>();
  private readonly extendedPistons = new Map<
    string,
    { armX: number; armY: number; armZ: number; fx: number; fz: number }
  >();
  private readonly pistonArms = new Set<string>();
  private tickAccum = 0;
  private dirty = true;

  public markDirty() {
    this.dirty = true;
  }

  public reset() {
    this.activeLevers.clear();
    this.buttonTimers.clear();
    this.manualPlateTimers.clear();
    this.manualOpenDoors.clear();
    this.repeaterPrevPowered.clear();
    this.repeaterInputFrom.clear();
    this.extendedPistons.clear();
    this.pistonArms.clear();
    this.tickAccum = 0;
    this.dirty = true;
  }

  public exportState(): { levers: string[]; manualDoors: string[] } {
    return {
      levers: [...this.activeLevers],
      manualDoors: [...this.manualOpenDoors],
    };
  }

  public importState(state?: { levers?: string[]; manualDoors?: string[] }) {
    this.reset();
    if (state?.levers) {
      for (const k of state.levers) this.activeLevers.add(k);
    }
    if (state?.manualDoors) {
      for (const k of state.manualDoors) this.manualOpenDoors.add(k);
    }
    this.dirty = true;
  }

  public getInteractHint(entry: VoxelEntry | undefined): string | null {
    if (!entry) return null;
    const key = coordKey(entry.x, entry.y, entry.z);
    switch (entry.type) {
      case 'redstone_lever':
        return this.activeLevers.has(key) ? 'Switch Lever OFF' : 'Switch Lever ON';
      case 'redstone_button':
        return 'Press Push Button';
      case 'redstone_repeater':
        return `Rotate Repeater (${(entry.facing ?? 'n').toUpperCase()})`;
      case 'redstone_plate':
        return 'Step / Press Plate';
      case 'iron_door':
        return entry.powered || this.manualOpenDoors.has(key) ? 'Close Door' : 'Open Door';
      case 'tnt':
        return 'Ignite Bomb / TNT';
      case 'nuke_core':
        return 'Arm Nuclear Atom Bomb';
      case 'thruster':
        return 'Launch Rocket / Missile';
      case 'weather_beacon':
        return 'Toggle Rain / Storm';
      case 'spring_pad':
        return 'Spring Launch Pad (Step or Power)';
      case 'fan_rotor':
        return 'Wind Updraft Fan (Power to Boost)';
      case 'uranium':
        return 'Fissile Uranium Core';
      default:
        return null;
    }
  }

  public interactAt(
    x: number,
    y: number,
    z: number,
    world: VoxelWorld
  ):
    | 'lever'
    | 'button'
    | 'repeater'
    | 'plate'
    | 'door'
    | TechTriggerKind
    | null {
    const entry = world.getBlock(x, y, z);
    if (!entry) return null;
    const key = coordKey(x, y, z);

    if (entry.type === 'redstone_lever') {
      const next = !this.activeLevers.has(key);
      if (next) {
        this.activeLevers.add(key);
      } else {
        this.activeLevers.delete(key);
      }
      soundEngine.playClick(next);
      this.dirty = true;
      return 'lever';
    }

    if (entry.type === 'redstone_button') {
      this.buttonTimers.set(key, 1.8);
      soundEngine.playClick(true);
      this.dirty = true;
      return 'button';
    }

    if (entry.type === 'redstone_plate') {
      this.manualPlateTimers.set(key, 1.4);
      soundEngine.playClick(true);
      this.dirty = true;
      return 'plate';
    }

    if (entry.type === 'redstone_repeater') {
      const order: BlockFacing[] = ['n', 'e', 's', 'w'];
      const cur = entry.facing ?? 'n';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      world.setBlock(x, y, z, 'redstone_repeater', false, undefined, entry.shape, next);
      soundEngine.playClick(true);
      this.dirty = true;
      return 'repeater';
    }

    if (entry.type === 'iron_door') {
      const keysToToggle = [key];
      const below = world.getBlock(x, y - 1, z);
      const above = world.getBlock(x, y + 1, z);
      if (below?.type === 'iron_door') keysToToggle.push(coordKey(x, y - 1, z));
      if (above?.type === 'iron_door') keysToToggle.push(coordKey(x, y + 1, z));
      const nextOpen = !this.manualOpenDoors.has(key);
      for (const dk of keysToToggle) {
        if (nextOpen) {
          this.manualOpenDoors.add(dk);
        } else {
          this.manualOpenDoors.delete(dk);
        }
      }
      soundEngine.playClick(nextOpen);
      this.dirty = true;
      return 'door';
    }

    if (entry.type === 'tnt') {
      return 'ignite_tnt';
    }

    if (entry.type === 'nuke_core') {
      return 'ignite_nuke';
    }

    if (entry.type === 'thruster') {
      return 'launch_thruster';
    }

    if (entry.type === 'weather_beacon') {
      return 'toggle_weather';
    }

    return null;
  }

  public update(
    dt: number,
    world: VoxelWorld,
    actorPositions: THREE.Vector3[],
    onSpark?: (x: number, y: number, z: number, color: string) => void,
    onTechTrigger?: (kind: TechTriggerKind, x: number, y: number, z: number) => void,
    weatherActive = false,
    externalPowerCoords?: Array<{ x: number; y: number; z: number }>
  ) {
    // Decrement active push buttons and manual plate pulses
    if (this.buttonTimers.size > 0) {
      for (const [k, rem] of this.buttonTimers.entries()) {
        const next = rem - dt;
        if (next <= 0) {
          this.buttonTimers.delete(k);
          soundEngine.playClick(false);
          this.dirty = true;
        } else {
          this.buttonTimers.set(k, next);
        }
      }
    }
    if (this.manualPlateTimers.size > 0) {
      for (const [k, rem] of this.manualPlateTimers.entries()) {
        const next = rem - dt;
        if (next <= 0) {
          this.manualPlateTimers.delete(k);
          soundEngine.playClick(false);
          this.dirty = true;
        } else {
          this.manualPlateTimers.set(k, next);
        }
      }
    }

    this.tickAccum += dt;
    if (!this.dirty && this.tickAccum < 0.06) {
      return;
    }
    this.tickAccum = 0;
    this.dirty = false;

    const redstoneBlocks = world.getRedstoneEntries();
    if (redstoneBlocks.length === 0 && this.extendedPistons.size === 0) {
      return;
    }

    // Prune deleted levers/repeaters/buttons
    const existingKeys = new Set<string>();
    for (const b of redstoneBlocks) {
      existingKeys.add(coordKey(b.x, b.y, b.z));
    }
    for (const k of this.activeLevers) {
      if (!existingKeys.has(k)) this.activeLevers.delete(k);
    }
    for (const k of this.buttonTimers.keys()) {
      if (!existingKeys.has(k)) this.buttonTimers.delete(k);
    }
    for (const k of this.manualPlateTimers.keys()) {
      if (!existingKeys.has(k)) this.manualPlateTimers.delete(k);
    }
    for (const k of this.manualOpenDoors) {
      if (!existingKeys.has(k)) this.manualOpenDoors.delete(k);
    }

    // Map power levels across the circuit
    const wirePower = new Map<string, number>();
    const strongPower = new Set<string>();
    const weakPower = new Set<string>();
    const bfsQueue: Array<{ x: number; y: number; z: number; power: number }> = [];

    const addWirePower = (wx: number, wy: number, wz: number, p: number) => {
      if (p <= 0) return;
      const k = coordKey(wx, wy, wz);
      const prev = wirePower.get(k) ?? 0;
      if (p > prev) {
        wirePower.set(k, p);
        bfsQueue.push({ x: wx, y: wy, z: wz, power: p });
      }
    };

    const conductCasingAndPayloads = (ox: number, oy: number, oz: number) => {
      const seen = new Set<string>([coordKey(ox, oy, oz)]);
      const cq: Array<{ x: number; y: number; z: number; depth: number }> = [];
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const ax = ox + dx;
        const ay = oy + dy;
        const az = oz + dz;
        if (ay < 1 || ay > WORLD_MAX_Y) continue;
        const ak = coordKey(ax, ay, az);
        weakPower.add(ak);
        const ab = world.getBlock(ax, ay, az);
        if (!ab) continue;
        if (CASING_CONDUCTOR_TYPES.has(ab.type)) {
          seen.add(ak);
          cq.push({ x: ax, y: ay, z: az, depth: 1 });
        } else if (
          BLOCK_CATALOG[ab.type].solid &&
          ab.type !== 'glass' &&
          ab.type !== 'tinted_glass' &&
          ab.type !== 'redstone_lamp' &&
          ab.type !== 'redstone_piston'
        ) {
          // Standard 1-hop solid block conduction into adjacent warheads/devices
          for (const [cx, cy, cz] of NEIGHBORS_6) {
            const tx = ax + cx;
            const ty = ay + cy;
            const tz = az + cz;
            const inner = world.getBlock(tx, ty, tz);
            if (
              inner &&
              (inner.type === 'tnt' ||
                inner.type === 'nuke_core' ||
                inner.type === 'uranium' ||
                inner.type === 'thruster')
            ) {
              weakPower.add(coordKey(tx, ty, tz));
              if (inner.type === 'uranium') {
                seen.add(coordKey(tx, ty, tz));
                cq.push({ x: tx, y: ty, z: tz, depth: 1 });
              }
            }
          }
        }
      }

      // Penetrate up to 3 layers of bomb casing / uranium so outer-shell wires always reach enclosed warheads
      while (cq.length > 0 && seen.size < 48) {
        const curC = cq.shift()!;
        if (curC.depth >= 3) continue;
        for (const [cx, cy, cz] of NEIGHBORS_6) {
          const nx = curC.x + cx;
          const ny = curC.y + cy;
          const nz = curC.z + cz;
          if (ny < 1 || ny > WORLD_MAX_Y) continue;
          const nk = coordKey(nx, ny, nz);
          if (seen.has(nk)) continue;
          const nb = world.getBlock(nx, ny, nz);
          if (!nb) continue;
          if (
            nb.type === 'tnt' ||
            nb.type === 'nuke_core' ||
            nb.type === 'uranium' ||
            nb.type === 'thruster' ||
            CASING_CONDUCTOR_TYPES.has(nb.type)
          ) {
            seen.add(nk);
            weakPower.add(nk);
            cq.push({ x: nx, y: ny, z: nz, depth: curC.depth + 1 });
          }
        }
      }
    };

    const energizeFromSource = (sx: number, sy: number, sz: number) => {
      const sKey = coordKey(sx, sy, sz);
      strongPower.add(sKey);
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const nx = sx + dx;
        const ny = sy + dy;
        const nz = sz + dz;
        const nk = coordKey(nx, ny, nz);
        strongPower.add(nk);
        const nb = world.getBlock(nx, ny, nz);
        if (nb?.type === 'redstone_wire') {
          addWirePower(nx, ny, nz, WIRE_MAX_SIGNAL);
        }
      }
    };

    const plateActiveKeys = new Set<string>();
    let visualChanged = false;

    // 0. Auto-orient any unaligned repeaters whose back input has no wire/switch so AI/sky circuits always route
    for (const b of redstoneBlocks) {
      if (b.type !== 'redstone_repeater') continue;
      const { dx, dz } = facingToVec(b.facing);
      let hasExplicitBack = false;
      for (const dy of [0, -1, 1]) {
        const by = b.y + dy;
        if (by < 1 || by > WORLD_MAX_Y) continue;
        const backBlk = world.getBlock(b.x - dx, by, b.z - dz);
        if (backBlk && isRedstoneCarrierType(backBlk.type)) {
          hasExplicitBack = true;
          break;
        }
      }
      if (hasExplicitBack) continue;

      let bestScore = 0;
      let bestDx = 0;
      let bestDz = 0;
      for (const [cdx, cdz] of CARDINAL_4) {
        let sideCarrier = false;
        let sidePowered = false;
        for (const dy of [0, -1, 1]) {
          const sy = b.y + dy;
          if (sy < 1 || sy > WORLD_MAX_Y) continue;
          const nb = world.getBlock(b.x + cdx, sy, b.z + cdz);
          if (nb && isRedstoneCarrierType(nb.type)) {
            sideCarrier = true;
            const nk = coordKey(b.x + cdx, sy, b.z + cdz);
            if (
              nb.powered ||
              this.activeLevers.has(nk) ||
              this.buttonTimers.has(nk) ||
              nb.type === 'redstone_torch' ||
              this.repeaterPrevPowered.has(nk)
            ) {
              sidePowered = true;
            }
          }
        }
        if (!sideCarrier) continue;
        let score = 10 + (sidePowered ? 20 : 0);
        // Prefer aligning away from this side if opposite horizontal or vertical sky column has wire/payload
        for (const dy of [0, -1, 1]) {
          const oy = b.y + dy;
          if (oy < 1 || oy > WORLD_MAX_Y) continue;
          const opp = world.getBlock(b.x - cdx, oy, b.z - cdz);
          if (
            opp &&
            (isRedstoneCarrierType(opp.type) ||
              opp.type === 'tnt' ||
              opp.type === 'nuke_core' ||
              opp.type === 'uranium' ||
              opp.type === 'redstone_lamp')
          ) {
            score += 30;
            break;
          }
        }
        const above = b.y < WORLD_MAX_Y ? world.getBlock(b.x, b.y + 1, b.z) : undefined;
        if (
          above &&
          (isRedstoneCarrierType(above.type) ||
            above.type === 'tnt' ||
            above.type === 'nuke_core' ||
            above.type === 'uranium')
        ) {
          score += 18;
        }
        if (score > bestScore) {
          bestScore = score;
          bestDx = cdx;
          bestDz = cdz;
        }
      }
      if (bestScore > 0) {
        const autoFacing = vecToFacing(-bestDx, -bestDz);
        if (world.setBlockFacing(b.x, b.y, b.z, autoFacing)) {
          b.facing = autoFacing;
          visualChanged = true;
        }
      }
    }

    // 1. Gather active emitters (torch, toggled lever, pressed button, stepped plate, repeater output)
    for (const b of redstoneBlocks) {
      const k = coordKey(b.x, b.y, b.z);
      if (b.type === 'redstone_torch') {
        energizeFromSource(b.x, b.y, b.z);
      } else if (b.type === 'redstone_lever' && this.activeLevers.has(k)) {
        energizeFromSource(b.x, b.y, b.z);
      } else if (b.type === 'redstone_button' && this.buttonTimers.has(k)) {
        energizeFromSource(b.x, b.y, b.z);
      } else if (b.type === 'redstone_plate') {
        let pressed = this.manualPlateTimers.has(k);
        if (!pressed) {
          for (const pos of actorPositions) {
            if (
              Math.abs(pos.x - b.x) < 0.72 &&
              Math.abs(pos.z - b.z) < 0.72 &&
              Math.abs(pos.y - b.y) < 1.1
            ) {
              pressed = true;
              break;
            }
          }
        }
        if (pressed) {
          plateActiveKeys.add(k);
          energizeFromSource(b.x, b.y, b.z);
        }
      } else if (b.type === 'redstone_repeater' && this.repeaterPrevPowered.has(k)) {
        const { dx, dz } = facingToVec(b.facing);
        const inFrom = this.repeaterInputFrom.get(k) ?? 'horiz_back';
        const fx = b.x + dx;
        const fz = b.z + dz;
        for (const dy of [0, 1, -1]) {
          const fy = b.y + dy;
          if (fy < 1 || fy > WORLD_MAX_Y) continue;
          const fk = coordKey(fx, fy, fz);
          if (dy === 0) {
            strongPower.add(fk);
          }
          const target = world.getBlock(fx, fy, fz);
          if (target?.type === 'redstone_wire') {
            addWirePower(fx, fy, fz, WIRE_MAX_SIGNAL);
          } else if (dy !== 0 && target) {
            strongPower.add(fk);
          }
        }
        // Vertical sky-column output (climb UP or drop DOWN without feeding back into input side)
        if (inFrom !== 'above' && b.y < WORLD_MAX_Y) {
          const above = world.getBlock(b.x, b.y + 1, b.z);
          if (above) {
            strongPower.add(coordKey(b.x, b.y + 1, b.z));
            if (above.type === 'redstone_wire') {
              addWirePower(b.x, b.y + 1, b.z, WIRE_MAX_SIGNAL);
            }
          }
        }
        if (inFrom !== 'below' && b.y > 1) {
          const below = world.getBlock(b.x, b.y - 1, b.z);
          if (below) {
            strongPower.add(coordKey(b.x, b.y - 1, b.z));
            if (below.type === 'redstone_wire') {
              addWirePower(b.x, b.y - 1, b.z, WIRE_MAX_SIGNAL);
            }
          }
        }
        conductCasingAndPayloads(b.x, b.y, b.z);
      }
    }

    // 1a. Active generator/turbine machine coils energize nearby Redstone utilities
    if (externalPowerCoords && externalPowerCoords.length > 0) {
      for (const ep of externalPowerCoords) {
        const px = Math.round(ep.x);
        const py = Math.round(ep.y);
        const pz = Math.round(ep.z);
        for (let dx = -2; dx <= 2; dx++) {
          for (let dy = -1; dy <= 2; dy++) {
            for (let dz = -2; dz <= 2; dz++) {
              if (dx * dx + dy * dy + dz * dz > 6) continue;
              const nx = px + dx;
              const ny = py + dy;
              const nz = pz + dz;
              const nb = world.getBlock(nx, ny, nz);
              if (!nb) continue;
              if (
                nb.type === 'tnt' ||
                nb.type === 'nuke_core' ||
                nb.type === 'thruster' ||
                nb.type === 'weather_beacon'
              ) {
                continue;
              }
              weakPower.add(coordKey(nx, ny, nz));
              if (nb.type === 'redstone_wire') {
                addWirePower(nx, ny, nz, WIRE_MAX_SIGNAL);
              }
            }
          }
        }
      }
    }

    // 1b. Minecraft solid-block conduction: any solid non-lamp block touching a strong emitter powers its 6 neighbors weakly
    for (const sk of [...strongPower]) {
      const [sx, sy, sz] = sk.split(',').map(Number);
      const sb = world.getBlock(sx, sy, sz);
      if (!sb || !BLOCK_CATALOG[sb.type].solid || sb.type === 'glass') continue;
      if (sb.type === 'iron_door' || sb.type === 'redstone_piston') continue;
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const nx = sx + dx;
        const ny = sy + dy;
        const nz = sz + dz;
        const nk = coordKey(nx, ny, nz);
        weakPower.add(nk);
        const nb = world.getBlock(nx, ny, nz);
        if (nb?.type === 'redstone_wire') {
          addWirePower(nx, ny, nz, WIRE_MAX_SIGNAL);
        }
      }
      conductCasingAndPayloads(sx, sy, sz);
    }

    // 2. Propagate Redstone Wire signal (strength 1..128, steps +-1 Y onto stairs/hills & vertical wire risers)
    let head = 0;
    while (head < bfsQueue.length) {
      const cur = bfsQueue[head++];
      weakPower.add(coordKey(cur.x, cur.y, cur.z));
      conductCasingAndPayloads(cur.x, cur.y, cur.z);

      if (cur.power <= 1) continue;
      const nextP = cur.power - 1;

      for (const [dx, dz] of CARDINAL_4) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          const nz = cur.z + dz;
          if (ny < 1 || ny > WORLD_MAX_Y) continue;
          const nb = world.getBlock(nx, ny, nz);
          if (nb?.type === 'redstone_wire') {
            addWirePower(nx, ny, nz, nextP);
          }
        }
      }

      // Vertical wire-to-wire continuity for shafts & steep pedestals
      for (const vdy of [-1, 1]) {
        const vy = cur.y + vdy;
        if (vy < 1 || vy > WORLD_MAX_Y) continue;
        const vb = world.getBlock(cur.x, vy, cur.z);
        if (vb?.type === 'redstone_wire') {
          addWirePower(cur.x, vy, cur.z, nextP);
        }
      }
    }

    // 3. Apply power to lamps, doors, repeaters, pistons, and technology blocks
    const nextRepeaterPowered = new Set<string>();
    const nextRepeaterInputFrom = new Map<string, 'horiz_back' | 'below' | 'above'>();
    const poweredPistons: VoxelEntry[] = [];
    const activePistonKeys = new Set<string>();
    const techTriggers: Array<{ kind: TechTriggerKind; x: number; y: number; z: number }> = [];

    for (const b of redstoneBlocks) {
      const k = coordKey(b.x, b.y, b.z);
      let isPowered = false;

      if (b.type === 'redstone_wire') {
        isPowered = (wirePower.get(k) ?? 0) > 0;
      } else if (b.type === 'redstone_torch') {
        isPowered = true;
      } else if (b.type === 'redstone_lever') {
        isPowered = this.activeLevers.has(k);
      } else if (b.type === 'redstone_button') {
        isPowered = this.buttonTimers.has(k);
      } else if (b.type === 'redstone_plate') {
        isPowered = plateActiveKeys.has(k);
      } else if (b.type === 'redstone_repeater') {
        const { dx, dz } = facingToVec(b.facing);
        let receivingBack = false;
        let inFrom: 'horiz_back' | 'below' | 'above' = 'horiz_back';
        for (const dy of [0, -1, 1]) {
          const by = b.y + dy;
          if (by < 1 || by > WORLD_MAX_Y) continue;
          const backK = coordKey(b.x - dx, by, b.z - dz);
          if (
            strongPower.has(backK) ||
            (wirePower.get(backK) ?? 0) > 0 ||
            this.repeaterPrevPowered.has(backK)
          ) {
            receivingBack = true;
            inFrom = 'horiz_back';
            break;
          }
        }
        // Vertical sky-column input (below -> up OR above -> down, never self-latching)
        if (!receivingBack && b.y > 1) {
          const belowK = coordKey(b.x, b.y - 1, b.z);
          const belowBlk = world.getBlock(b.x, b.y - 1, b.z);
          if (
            belowBlk &&
            isRedstoneCarrierType(belowBlk.type) &&
            (strongPower.has(belowK) ||
              (wirePower.get(belowK) ?? 0) > 0 ||
              (this.repeaterPrevPowered.has(belowK) && this.repeaterInputFrom.get(belowK) !== 'above'))
          ) {
            receivingBack = true;
            inFrom = 'below';
          }
        }
        if (!receivingBack && b.y < WORLD_MAX_Y) {
          const aboveK = coordKey(b.x, b.y + 1, b.z);
          const aboveBlk = world.getBlock(b.x, b.y + 1, b.z);
          if (
            aboveBlk &&
            isRedstoneCarrierType(aboveBlk.type) &&
            (strongPower.has(aboveK) ||
              (wirePower.get(aboveK) ?? 0) > 0 ||
              (this.repeaterPrevPowered.has(aboveK) && this.repeaterInputFrom.get(aboveK) !== 'below'))
          ) {
            receivingBack = true;
            inFrom = 'above';
          }
        }
        isPowered = receivingBack;
        if (isPowered) {
          nextRepeaterPowered.add(k);
          nextRepeaterInputFrom.set(k, inFrom);
        }
      } else if (
        b.type === 'redstone_lamp' ||
        b.type === 'iron_door' ||
        b.type === 'redstone_piston' ||
        b.type === 'tnt' ||
        b.type === 'nuke_core' ||
        b.type === 'uranium' ||
        b.type === 'spring_pad' ||
        b.type === 'fan_rotor' ||
        b.type === 'thruster' ||
        b.type === 'weather_beacon'
      ) {
        isPowered = strongPower.has(k) || weakPower.has(k);
        // Check block right below/above for doors (2-block tall doors share power + manual toggle!)
        if (b.type === 'iron_door') {
          if (this.manualOpenDoors.has(k)) {
            isPowered = true;
          }
          if (!isPowered) {
            const below = world.getBlock(b.x, b.y - 1, b.z);
            const above = world.getBlock(b.x, b.y + 1, b.z);
            if (
              (below?.type === 'iron_door' &&
                (this.manualOpenDoors.has(coordKey(b.x, b.y - 1, b.z)) ||
                  strongPower.has(coordKey(b.x, b.y - 1, b.z)) ||
                  weakPower.has(coordKey(b.x, b.y - 1, b.z)))) ||
              (above?.type === 'iron_door' &&
                (this.manualOpenDoors.has(coordKey(b.x, b.y + 1, b.z)) ||
                  strongPower.has(coordKey(b.x, b.y + 1, b.z)) ||
                  weakPower.has(coordKey(b.x, b.y + 1, b.z))))
            ) {
              isPowered = true;
            }
          }
        }
        if (b.type === 'redstone_piston') {
          activePistonKeys.add(k);
          if (isPowered) poweredPistons.push(b);
        }
      }

      const prevPowered = Boolean(b.powered);
      if (b.type === 'tnt' && isPowered && !prevPowered) {
        techTriggers.push({ kind: 'ignite_tnt', x: b.x, y: b.y, z: b.z });
      } else if (b.type === 'nuke_core' && isPowered && !prevPowered) {
        techTriggers.push({ kind: 'ignite_nuke', x: b.x, y: b.y, z: b.z });
      } else if (b.type === 'thruster' && isPowered && !prevPowered) {
        techTriggers.push({ kind: 'launch_thruster', x: b.x, y: b.y, z: b.z });
      } else if (b.type === 'weather_beacon' && isPowered && !prevPowered) {
        techTriggers.push({ kind: 'toggle_weather', x: b.x, y: b.y, z: b.z });
      }

      const visualPowered = b.type === 'weather_beacon' ? isPowered || weatherActive : isPowered;
      if (world.setBlockPowered(b.x, b.y, b.z, visualPowered)) {
        visualChanged = true;
        if (b.type === 'iron_door') {
          soundEngine.playClick(isPowered);
        } else if (b.type === 'redstone_lamp' && isPowered && !prevPowered) {
          onSpark?.(b.x, b.y + 0.5, b.z, '#fde047');
        } else if (b.type === 'nuke_core' && isPowered && !prevPowered) {
          onSpark?.(b.x, b.y + 0.5, b.z, '#bef264');
        }
      }
    }

    // Track repeater state transitions so clock circuits keep ticking smoothly
    let repeaterChanged = nextRepeaterPowered.size !== this.repeaterPrevPowered.size;
    if (!repeaterChanged) {
      for (const rk of nextRepeaterPowered) {
        if (!this.repeaterPrevPowered.has(rk)) {
          repeaterChanged = true;
          break;
        }
      }
    }
    this.repeaterPrevPowered = nextRepeaterPowered;
    this.repeaterInputFrom = nextRepeaterInputFrom;
    if (repeaterChanged) {
      this.dirty = true;
    }

    // 4. Retract pistons that lost power or were destroyed
    for (const [pKey, ext] of [...this.extendedPistons.entries()]) {
      const stillPowered = poweredPistons.some((p) => coordKey(p.x, p.y, p.z) === pKey);
      if (!activePistonKeys.has(pKey) || !stillPowered) {
        const armKey = coordKey(ext.armX, ext.armY, ext.armZ);
        const armBlock = world.getBlock(ext.armX, ext.armY, ext.armZ);
        if (armBlock && armBlock.type === 'iron' && armBlock.shape === 'pillar') {
          world.removeBlock(ext.armX, ext.armY, ext.armZ);
          visualChanged = true;
        }
        this.pistonArms.delete(armKey);
        this.extendedPistons.delete(pKey);
        soundEngine.playPiston(false);
        onSpark?.(ext.armX, ext.armY, ext.armZ, '#cbd5e1');
      }
    }

    // 5. Extend newly powered pistons (pushes up to 4 movable blocks 1 step forward!)
    for (const p of poweredPistons) {
      const pKey = coordKey(p.x, p.y, p.z);
      if (this.extendedPistons.has(pKey)) continue;
      const { dx, dz } = facingToVec(p.facing);
      const armX = p.x + dx;
      const armY = p.y;
      const armZ = p.z + dz;
      if (armX < WORLD_MIN_XZ || armX > WORLD_MAX_XZ || armZ < WORLD_MIN_XZ || armZ > WORLD_MAX_XZ) {
        continue;
      }

      const chain: VoxelEntry[] = [];
      let canPush = false;
      for (let step = 1; step <= 5; step++) {
        const cx = p.x + dx * step;
        const cz = p.z + dz * step;
        if (cx < WORLD_MIN_XZ || cx > WORLD_MAX_XZ || cz < WORLD_MIN_XZ || cz > WORLD_MAX_XZ) {
          break;
        }
        const blk = world.getBlock(cx, armY, cz);
        if (!blk) {
          canPush = true;
          break;
        }
        if (
          step === 5 ||
          blk.type === 'obsidian' ||
          blk.type === 'redstone_piston' ||
          this.pistonArms.has(coordKey(cx, armY, cz))
        ) {
          break;
        }
        chain.push(blk);
      }

      if (!canPush) continue;

      for (let i = chain.length - 1; i >= 0; i--) {
        const blk = chain[i];
        world.removeBlock(blk.x, blk.y, blk.z);
        world.setBlock(
          blk.x + dx,
          blk.y,
          blk.z + dz,
          blk.type,
          blk.byAI,
          undefined,
          blk.shape,
          blk.facing
        );
      }

      world.setBlock(armX, armY, armZ, 'iron', true, undefined, 'pillar', p.facing ?? 'n');
      const armKey = coordKey(armX, armY, armZ);
      this.pistonArms.add(armKey);
      this.extendedPistons.set(pKey, { armX, armY, armZ, fx: dx, fz: dz });
      soundEngine.playPiston(true);
      onSpark?.(armX, armY, armZ, '#f59e0b');
      visualChanged = true;
    }

    if (visualChanged) {
      world.syncMeshes();
    }

    if (onTechTrigger && techTriggers.length > 0) {
      for (const trig of techTriggers) {
        onTechTrigger(trig.kind, trig.x, trig.y, trig.z);
      }
    }
  }
}
