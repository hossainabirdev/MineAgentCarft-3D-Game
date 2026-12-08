import {
  BLOCK_SHAPES,
  BLOCK_TYPES,
  WORLD_BASE_SURFACE_Y,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type BlockFacing,
  type BlockPlacement,
  type BlockShape,
  type BlockType,
  type BotRole,
  type CompanionAction,
  type CompanionBehaviorMode,
  type ContraptionControlAction,
  type ContraptionKind,
  type CreatureBehavior,
  type CreatureSpecies,
  type GeometricShape,
  type GestureType,
  type InventionDeviceKind,
  type InventionMachineKind,
  type InventionPart,
  type InventionPartShape,
  type InventionVehicleType,
  type WeatherMode,
} from '../types/game.ts';

export function clampInt(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function clampFloat(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeBlockType(val: unknown): BlockType {
  if (typeof val === 'string' && (BLOCK_TYPES as readonly string[]).includes(val)) {
    return val as BlockType;
  }
  return 'cobblestone';
}

export function sanitizeBlockShape(val: unknown): BlockShape {
  if (typeof val === 'string' && (BLOCK_SHAPES as readonly string[]).includes(val)) {
    return val as BlockShape;
  }
  return 'cube';
}

export function sanitizeBlockFacing(val: unknown): BlockFacing {
  if (val === 'n' || val === 's' || val === 'e' || val === 'w') {
    return val;
  }
  return 'n';
}

function sanitizeColorHex(val: unknown, fallback = '#cbd5e1'): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return fallback;
}

function inferVehicleType(name: string, explicit?: unknown): InventionVehicleType {
  const valid: InventionVehicleType[] = ['none', 'car', 'bike', 'plane', 'jet', 'helicopter', 'boat'];
  if (typeof explicit === 'string' && valid.includes(explicit as InventionVehicleType)) {
    return explicit as InventionVehicleType;
  }
  const lower = name.toLowerCase();
  if (/\b(motorcycle|motorbike|bike|scooter|superbike)\b/.test(lower)) return 'bike';
  if (/\b(helicopter|chopper|heli|drone|quadcopter)\b/.test(lower)) return 'helicopter';
  if (/\b(jet|fighter|supersonic|stealth)\b/.test(lower)) return 'jet';
  if (/\b(plane|airplane|aircraft|glider|shuttle|spaceship)\b/.test(lower)) return 'plane';
  if (/\b(car|truck|suv|sedan|racecar|buggy|rover|jeep|van|vehicle|cart)\b/.test(lower)) return 'car';
  if (/\b(boat|ship|yacht|speedboat|kayak)\b/.test(lower)) return 'boat';
  return 'none';
}

function inferDeviceKind(name: string, explicit?: unknown): InventionDeviceKind {
  const valid: InventionDeviceKind[] = ['none', 'display', 'calculator', 'computer'];
  if (typeof explicit === 'string' && valid.includes(explicit as InventionDeviceKind)) {
    return explicit as InventionDeviceKind;
  }
  const lower = name.toLowerCase();
  if (/\b(calculator|calc)\b/.test(lower)) return 'calculator';
  if (/\b(computer|pc|workstation|laptop|terminal|desktop|arcade|phone|nokia|console)\b/.test(lower)) {
    return 'computer';
  }
  if (/\b(display|monitor|screen|tv|billboard|scoreboard|dashboard|panel)\b/.test(lower)) {
    return 'display';
  }
  return 'none';
}

function inferMachineKind(name: string, explicit?: unknown): InventionMachineKind {
  const valid: InventionMachineKind[] = [
    'none',
    'generator',
    'turbine',
    'crane',
    'drill',
    'radar',
    'turret',
    'pump',
    'arcade',
    'elevator',
  ];
  if (typeof explicit === 'string' && valid.includes(explicit as InventionMachineKind)) {
    return explicit as InventionMachineKind;
  }
  const s = name.toLowerCase();
  if (/\b(arcade|game\s*machine|console)\b/.test(s)) return 'arcade';
  if (/\b(turbine|windmill)\b/.test(s)) return 'turbine';
  if (/\b(generator|reactor|power\s*plant|engine)\b/.test(s)) return 'generator';
  if (/\b(crane)\b/.test(s)) return 'crane';
  if (/\b(drill|excavator|borer)\b/.test(s)) return 'drill';
  if (/\b(radar|satellite|dish|scanner)\b/.test(s)) return 'radar';
  if (/\b(turret|cannon|laser)\b/.test(s)) return 'turret';
  if (/\b(pump|fountain\s*pump|sprinkler)\b/.test(s)) return 'pump';
  if (/\b(elevator|lift)\b/.test(s)) return 'elevator';
  return 'none';
}

const VALID_CREATURE_SPECIES: CreatureSpecies[] = [
  'eagle', 'parrot', 'pigeon', 'owl', 'seagull', 'duck',
  'deer', 'fox', 'wolf', 'dog', 'cat', 'rabbit', 'horse', 'cow', 'sheep', 'lion', 'elephant', 'frog',
  'fish', 'clownfish', 'shark', 'dolphin', 'turtle',
];

function sanitizeCreatureSpecies(raw: unknown): CreatureSpecies {
  const s = typeof raw === 'string' ? raw.toLowerCase().trim() : '';
  if (VALID_CREATURE_SPECIES.includes(s as CreatureSpecies)) return s as CreatureSpecies;
  if (s.includes('eagle') || s.includes('hawk') || s.includes('falcon')) return 'eagle';
  if (s.includes('parrot') || s.includes('macaw')) return 'parrot';
  if (s.includes('pigeon') || s.includes('dove') || s.includes('sparrow') || s.includes('bird') || s.includes('crow')) return 'pigeon';
  if (s.includes('owl')) return 'owl';
  if (s.includes('seagull') || s.includes('gull')) return 'seagull';
  if (s.includes('duck') || s.includes('swan')) return 'duck';
  if (s.includes('deer') || s.includes('stag')) return 'deer';
  if (s.includes('fox')) return 'fox';
  if (s.includes('wolf')) return 'wolf';
  if (s.includes('dog') || s.includes('puppy')) return 'dog';
  if (s.includes('cat') || s.includes('kitten') || s.includes('tiger')) return 'cat';
  if (s.includes('rabbit') || s.includes('bunny')) return 'rabbit';
  if (s.includes('horse') || s.includes('pony')) return 'horse';
  if (s.includes('cow') || s.includes('bull')) return 'cow';
  if (s.includes('sheep') || s.includes('lamb') || s.includes('goat')) return 'sheep';
  if (s.includes('lion')) return 'lion';
  if (s.includes('elephant')) return 'elephant';
  if (s.includes('frog') || s.includes('toad')) return 'frog';
  if (s.includes('clown')) return 'clownfish';
  if (s.includes('shark')) return 'shark';
  if (s.includes('dolphin') || s.includes('whale')) return 'dolphin';
  if (s.includes('turtle') || s.includes('tortoise')) return 'turtle';
  if (s.includes('fish') || s.includes('salmon') || s.includes('koi')) return 'fish';
  return 'deer';
}

function looksLikeOrganicCreature(name: string): boolean {
  const s = name.toLowerCase();
  if (/\b(robot|mech|bot|statue|drone|plane|jet|car|bike|boat|machine|turret)\b/.test(s)) {
    return false;
  }
  return /\b(eagle|hawk|parrot|pigeon|dove|bird|owl|seagull|duck|swan|deer|fox|wolf|dog|puppy|cat|kitten|rabbit|bunny|horse|cow|sheep|lion|elephant|frog|fish|clownfish|shark|dolphin|whale|turtle)\b/.test(
    s
  );
}

export function parseFunctionCallToActions(
  name: string | undefined,
  args: Record<string, unknown> | undefined
): { actions: CompanionAction[]; summary: string } {
  if (!name || !args) {
    return { actions: [], summary: 'Ignored empty tool call.' };
  }

  switch (name) {
    case 'move_companion':
    case 'move': {
      const x = clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const y =
        args.y !== undefined ? clampInt(args.y, 1, WORLD_MAX_Y - 1, WORLD_BASE_SURFACE_Y + 1) : undefined;
      const z = clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const reason = typeof args.reason === 'string' ? args.reason : undefined;
      return {
        actions: [{ kind: 'move', x, ...(y !== undefined ? { y } : {}), z, reason }],
        summary: y !== undefined ? `Queued move to (${x}, ${y}, ${z})` : `Queued walk to (${x}, ${z})`,
      };
    }

    case 'fill_box': {
      const rx1 = clampInt(args.x1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const ry1 = clampInt(args.y1, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const rz1 = clampInt(args.z1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const rx2 = clampInt(args.x2, WORLD_MIN_XZ, WORLD_MAX_XZ, rx1);
      const ry2 = clampInt(args.y2, 1, WORLD_MAX_Y, ry1);
      const rz2 = clampInt(args.z2, WORLD_MIN_XZ, WORLD_MAX_XZ, rz1);

      const x1 = Math.min(rx1, rx2);
      const x2 = Math.max(rx1, rx2);
      const y1 = Math.min(ry1, ry2);
      const y2 = Math.max(ry1, ry2);
      const z1 = Math.min(rz1, rz2);
      const z2 = Math.max(rz1, rz2);

      const volume = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1);
      if (volume > 120000) {
        return {
          actions: [],
          summary: `Box (${x1},${y1},${z1})-(${x2},${y2},${z2}) too large (${volume} blocks, max 120000).`,
        };
      }

      const type = sanitizeBlockType(args.type);
      const hollow = Boolean(args.hollow);
      const shape = args.shape !== undefined ? sanitizeBlockShape(args.shape) : undefined;
      const facing = args.facing !== undefined ? sanitizeBlockFacing(args.facing) : undefined;
      const instant = Boolean(args.instant);
      const description =
        typeof args.description === 'string' ? args.description : undefined;

      return {
        actions: [
          {
            kind: 'fill_box',
            x1,
            y1,
            z1,
            x2,
            y2,
            z2,
            type,
            hollow,
            shape,
            facing,
            ...(instant ? { instant: true } : {}),
            description,
          },
        ],
        summary: `Filled ${hollow ? 'hollow ' : ''}box (${x1},${y1},${z1}) to (${x2},${y2},${z2}) with ${type}${shape && shape !== 'cube' ? ` (${shape})` : ''}`,
      };
    }

    case 'place_blocks': {
      const rawBlocks = Array.isArray(args.blocks) ? args.blocks : [];
      const blocks: BlockPlacement[] = [];
      for (const item of rawBlocks.slice(0, 15000)) {
        if (!item || typeof item !== 'object') continue;
        const b = item as Record<string, unknown>;
        blocks.push({
          x: clampInt(b.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0),
          y: clampInt(b.y, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1),
          z: clampInt(b.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0),
          type: sanitizeBlockType(b.type),
          ...(b.shape !== undefined ? { shape: sanitizeBlockShape(b.shape) } : {}),
          ...(b.facing !== undefined ? { facing: sanitizeBlockFacing(b.facing) } : {}),
        });
      }
      if (blocks.length === 0) {
        return { actions: [], summary: 'No valid blocks provided.' };
      }
      const instant = Boolean(args.instant);
      const description =
        typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [{ kind: 'place_blocks', blocks, ...(instant ? { instant: true } : {}), description }],
        summary: `Placed ${blocks.length} blocks${description ? ` (${description})` : ''}`,
      };
    }

    case 'prepare_site': {
      const rx1 = clampInt(args.x1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const rz1 = clampInt(args.z1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const rx2 = clampInt(args.x2, WORLD_MIN_XZ, WORLD_MAX_XZ, rx1);
      const rz2 = clampInt(args.z2, WORLD_MIN_XZ, WORLD_MAX_XZ, rz1);
      const x1 = Math.min(rx1, rx2);
      const x2 = Math.max(rx1, rx2);
      const z1 = Math.min(rz1, rz2);
      const z2 = Math.max(rz1, rz2);
      const span = (x2 - x1 + 1) * (z2 - z1 + 1);
      if (span > 40000) {
        return {
          actions: [],
          summary: `Site area too large (${span} tiles, max 40000).`,
        };
      }
      const margin = clampInt(args.margin, 1, 10, 2);
      const baseY =
        args.baseY !== undefined
          ? clampInt(args.baseY, 1, WORLD_MAX_Y - 12, WORLD_BASE_SURFACE_Y)
          : undefined;
      const surfaceType =
        args.surfaceType !== undefined ? sanitizeBlockType(args.surfaceType) : undefined;
      const instant = Boolean(args.instant);
      const description =
        typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [
          {
            kind: 'prepare_site',
            x1,
            z1,
            x2,
            z2,
            margin,
            baseY,
            surfaceType,
            ...(instant ? { instant: true } : {}),
            description,
          },
        ],
        summary: `Cleared & leveled site (${x1},${z1})..(${x2},${z2}) +${margin} margin`,
      };
    }

    case 'interrupt_task':
    case 'stop_task':
    case 'cancel_build': {
      const reason = typeof args.reason === 'string' ? args.reason : undefined;
      return {
        actions: [{ kind: 'interrupt_task', reason }],
        summary: reason ? `Interrupted previous task (${reason})` : 'Interrupted previous task',
      };
    }

    case 'remove_blocks': {
      const rx1 = clampInt(args.x1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const ry1 = clampInt(args.y1, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const rz1 = clampInt(args.z1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const rx2 = clampInt(args.x2, WORLD_MIN_XZ, WORLD_MAX_XZ, rx1);
      const ry2 = clampInt(args.y2, 1, WORLD_MAX_Y, ry1);
      const rz2 = clampInt(args.z2, WORLD_MIN_XZ, WORLD_MAX_XZ, rz1);

      const x1 = Math.min(rx1, rx2);
      const x2 = Math.max(rx1, rx2);
      const y1 = Math.min(ry1, ry2);
      const y2 = Math.max(ry1, ry2);
      const z1 = Math.min(rz1, rz2);
      const z2 = Math.max(rz1, rz2);

      const volume = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1);
      if (volume > 120000) {
        return {
          actions: [],
          summary: `Removal box too large (${volume} blocks, max 120000).`,
        };
      }

      const instant = Boolean(args.instant);
      const onlyTypesRaw = Array.isArray(args.onlyTypes) ? args.onlyTypes : undefined;
      const onlyTypes = onlyTypesRaw
        ? onlyTypesRaw.filter(
            (t): t is BlockType => typeof t === 'string' && (BLOCK_TYPES as readonly string[]).includes(t)
          )
        : undefined;
      const description =
        typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [
          {
            kind: 'remove_blocks',
            x1,
            y1,
            z1,
            x2,
            y2,
            z2,
            ...(onlyTypes && onlyTypes.length > 0 ? { onlyTypes } : {}),
            ...(instant ? { instant: true } : {}),
            description,
          },
        ],
        summary: `Cleared ${onlyTypes && onlyTypes.length > 0 ? onlyTypes.join(',') : 'blocks'} in (${x1},${y1},${z1}) to (${x2},${y2},${z2})`,
      };
    }

    case 'replace_blocks': {
      const rx1 = clampInt(args.x1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const ry1 = clampInt(args.y1, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const rz1 = clampInt(args.z1, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const rx2 = clampInt(args.x2, WORLD_MIN_XZ, WORLD_MAX_XZ, rx1);
      const ry2 = clampInt(args.y2, 1, WORLD_MAX_Y, ry1);
      const rz2 = clampInt(args.z2, WORLD_MIN_XZ, WORLD_MAX_XZ, rz1);

      const x1 = Math.min(rx1, rx2);
      const x2 = Math.max(rx1, rx2);
      const y1 = Math.min(ry1, ry2);
      const y2 = Math.max(ry1, ry2);
      const z1 = Math.min(rz1, rz2);
      const z2 = Math.max(rz1, rz2);

      const volume = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1);
      if (volume > 120000) {
        return {
          actions: [],
          summary: `Replace box too large (${volume} blocks, max 120000).`,
        };
      }

      const toType = sanitizeBlockType(args.toType);
      const fromType =
        typeof args.fromType === 'string' &&
        (BLOCK_TYPES as readonly string[]).includes(args.fromType)
          ? (args.fromType as BlockType)
          : undefined;
      const shape = args.shape !== undefined ? sanitizeBlockShape(args.shape) : undefined;
      const instant = Boolean(args.instant);
      const description =
        typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [
          {
            kind: 'replace_blocks',
            x1,
            y1,
            z1,
            x2,
            y2,
            z2,
            toType,
            fromType,
            shape,
            ...(instant ? { instant: true } : {}),
            description,
          },
        ],
        summary: `Replaced ${fromType ?? 'blocks'} with ${toType}`,
      };
    }

    case 'fill_shape': {
      const cx = clampInt(args.cx, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const cy = clampInt(args.cy, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const cz = clampInt(args.cz, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const radius = clampInt(args.radius, 1, 64, 6);
      const height = clampInt(args.height, 1, 56, 8);
      const type = sanitizeBlockType(args.type);
      const validShapes: GeometricShape[] = [
        'cylinder',
        'hollow_cylinder',
        'dome',
        'hollow_dome',
        'cone',
        'sphere',
        'hollow_sphere',
        'pyramid',
        'hollow_pyramid',
        'torus',
        'arch',
        'ellipsoid',
        'prism',
        'spiral_stair',
      ];
      const rawShape = typeof args.shape === 'string' ? args.shape : 'cylinder';
      const shape: GeometricShape = validShapes.includes(rawShape as GeometricShape)
        ? (rawShape as GeometricShape)
        : 'cylinder';
      const hollow = args.hollow !== undefined ? Boolean(args.hollow) : undefined;
      const axis =
        args.axis === 'x' || args.axis === 'y' || args.axis === 'z'
          ? (args.axis as 'x' | 'y' | 'z')
          : undefined;
      const facing = args.facing !== undefined ? sanitizeBlockFacing(args.facing) : undefined;
      const instant = Boolean(args.instant);
      const description =
        typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [
          {
            kind: 'fill_shape',
            cx,
            cy,
            cz,
            radius,
            height,
            type,
            shape,
            ...(hollow !== undefined ? { hollow } : {}),
            ...(axis !== undefined ? { axis } : {}),
            ...(facing !== undefined ? { facing } : {}),
            ...(instant ? { instant: true } : {}),
            description,
          },
        ],
        summary: `Built ${hollow ? 'hollow ' : ''}${shape} (${type}, r=${radius}, h=${height}) at (${cx},${cy},${cz})`,
      };
    }

    case 'spawn_invention': {
      const nameStr =
        typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().slice(0, 40)
          : 'Custom Invention';
      const x = clampInt(args.x, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2, 0);
      const z = clampInt(args.z, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2, 0);

      // Prevent AI from accidentally turning living animals/birds/fish into blocky inventions!
      if (looksLikeOrganicCreature(nameStr) && !args.vehicleType && !args.deviceKind && !args.machineKind) {
        const species = sanitizeCreatureSpecies(nameStr);
        const isBird = ['eagle', 'parrot', 'pigeon', 'owl', 'seagull', 'duck'].includes(species);
        const isFish = ['fish', 'clownfish', 'shark', 'dolphin', 'turtle'].includes(species);
        const y = isBird ? WORLD_BASE_SURFACE_Y + 14 : WORLD_BASE_SURFACE_Y + 1;
        return {
          actions: [
            {
              kind: 'spawn_creature',
              species,
              name: nameStr,
              x,
              y,
              z,
              behavior: isBird ? 'soar' : isFish ? 'swim' : 'wander',
            },
          ],
          summary: `Spawned living ${species} ("${nameStr}") at (${x}, ${z})`,
        };
      }

      const yawDeg =
        args.yawDeg !== undefined ? clampFloat(args.yawDeg, -360, 360, 0) : undefined;
      const vehicleType = inferVehicleType(nameStr, args.vehicleType);
      const deviceKind = inferDeviceKind(nameStr, args.deviceKind);
      const machineKind = inferMachineKind(nameStr, args.machineKind);
      const primaryColor =
        typeof args.primaryColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.primaryColor.trim())
          ? args.primaryColor.trim()
          : undefined;
      const screenText =
        typeof args.screenText === 'string' && args.screenText.trim()
          ? args.screenText.trim().slice(0, 240)
          : undefined;
      const rawParts = Array.isArray(args.parts) ? args.parts : [];
      const validPartShapes: InventionPartShape[] = [
        'box',
        'cylinder',
        'cone',
        'sphere',
        'wedge',
        'torus',
      ];
      const parts: InventionPart[] = [];
      for (const item of rawParts.slice(0, 48)) {
        if (!item || typeof item !== 'object') continue;
        const p = item as Record<string, unknown>;
        const rawS = typeof p.shape === 'string' ? p.shape : 'box';
        const pShape: InventionPartShape = validPartShapes.includes(rawS as InventionPartShape)
          ? (rawS as InventionPartShape)
          : 'box';
        parts.push({
          shape: pShape,
          x: clampFloat(p.x, -10, 10, 0),
          y: clampFloat(p.y, -2, 18, 0.5),
          z: clampFloat(p.z, -10, 10, 0),
          sx: clampFloat(p.sx, 0.05, 12, 1),
          sy: clampFloat(p.sy, 0.05, 12, 1),
          sz: clampFloat(p.sz, 0.05, 12, 1),
          ...(p.rx !== undefined ? { rx: clampFloat(p.rx, -360, 360, 0) } : {}),
          ...(p.ry !== undefined ? { ry: clampFloat(p.ry, -360, 360, 0) } : {}),
          ...(p.rz !== undefined ? { rz: clampFloat(p.rz, -360, 360, 0) } : {}),
          color: sanitizeColorHex(p.color, '#cbd5e1'),
          ...(p.metalness !== undefined ? { metalness: clampFloat(p.metalness, 0, 1, 0.2) } : {}),
          ...(p.roughness !== undefined ? { roughness: clampFloat(p.roughness, 0, 1, 0.45) } : {}),
          ...(typeof p.emissive === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(p.emissive.trim())
            ? { emissive: p.emissive.trim() }
            : {}),
          ...(p.spinX !== undefined ? { spinX: clampFloat(p.spinX, -20, 20, 0) } : {}),
          ...(p.spinY !== undefined ? { spinY: clampFloat(p.spinY, -20, 20, 0) } : {}),
          ...(p.spinZ !== undefined ? { spinZ: clampFloat(p.spinZ, -20, 20, 0) } : {}),
          ...(p.bobY !== undefined ? { bobY: clampFloat(p.bobY, -2, 2, 0) } : {}),
          ...(p.wheel ? { wheel: true } : {}),
          ...(p.steerable ? { steerable: true } : {}),
          ...(p.propeller ? { propeller: true } : {}),
          ...(p.screenFace ? { screenFace: true } : {}),
        });
      }
      if (parts.length === 0 && vehicleType === 'none' && deviceKind === 'none' && machineKind === 'none') {
        return { actions: [], summary: 'No valid parts for spawn_invention.' };
      }
      const description =
        typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [
          {
            kind: 'spawn_invention',
            name: nameStr,
            x,
            z,
            yawDeg,
            ...(vehicleType !== 'none' ? { vehicleType } : {}),
            ...(deviceKind !== 'none' ? { deviceKind } : {}),
            ...(machineKind !== 'none' ? { machineKind } : {}),
            ...(primaryColor ? { primaryColor } : {}),
            ...(screenText ? { screenText } : {}),
            parts,
            description,
          },
        ],
        summary: `Invented ${nameStr}${machineKind !== 'none' ? ` [${machineKind}]` : vehicleType !== 'none' ? ` [${vehicleType}]` : ''} at (${x}, ${z})`,
      };
    }

    case 'create_contraption':
    case 'build_contraption':
    case 'assemble_contraption':
    case 'make_ship':
    case 'make_train':
    case 'make_elevator':
    case 'make_bridge': {
      const rawKind =
        typeof args.contraptionKind === 'string'
          ? args.contraptionKind.toLowerCase()
          : typeof args.type === 'string'
          ? args.type.toLowerCase()
          : name.replace('make_', '');
      let contraptionKind: ContraptionKind = 'ship';
      if (/train|locomotive|rail|relgari/.test(rawKind)) contraptionKind = 'train';
      else if (/bridge|drawbridge|shetu|gate/.test(rawKind)) contraptionKind = 'bridge';
      else if (/elev|lift/.test(rawKind)) contraptionKind = 'elevator';
      else contraptionKind = 'ship';
      const defaultNames: Record<ContraptionKind, string> = {
        ship: 'Galleon',
        train: 'Express Train',
        bridge: 'Drawbridge',
        elevator: 'Sky Lift',
      };
      const cName =
        typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().slice(0, 32)
          : defaultNames[contraptionKind];
      const x = clampInt(args.x, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4, 0);
      const y =
        args.y !== undefined ? clampInt(args.y, 1, WORLD_MAX_Y - 2, WORLD_BASE_SURFACE_Y) : undefined;
      const z = clampInt(args.z, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4, 0);
      const captureExisting = args.captureExisting !== undefined ? Boolean(args.captureExisting) : undefined;
      const floors = args.floors !== undefined ? clampInt(args.floors, 2, 8, 4) : undefined;
      const rawLength = args.length ?? args.spanLength;
      const length = rawLength !== undefined ? clampInt(rawLength, 4, 18, 9) : undefined;
      return {
        actions: [
          {
            kind: 'create_contraption',
            contraptionKind,
            name: cName,
            x,
            y,
            z,
            captureExisting,
            floors,
            length,
          },
        ],
        summary: `Assembled ${contraptionKind} contraption "${cName}" at (${x}, ${z})`,
      };
    }

    case 'control_contraption':
    case 'use_contraption':
    case 'operate_contraption':
    case 'move_elevator':
    case 'move_bridge':
    case 'sail_ship':
    case 'drive_train': {
      const targetName =
        typeof args.targetName === 'string' && args.targetName.trim()
          ? args.targetName.trim().slice(0, 36)
          : undefined;
      const rawAct =
        typeof args.action === 'string'
          ? args.action.toLowerCase().trim()
          : name === 'move_elevator'
          ? 'next_floor'
          : name === 'sail_ship' || name === 'drive_train'
          ? 'move_to'
          : 'toggle';
      const validActs: ContraptionControlAction[] = [
        'toggle',
        'extend',
        'retract',
        'next_floor',
        'prev_floor',
        'set_floor',
        'move_to',
        'stop',
        'dock',
      ];
      let action: ContraptionControlAction = validActs.includes(rawAct as ContraptionControlAction)
        ? (rawAct as ContraptionControlAction)
        : 'toggle';
      if (rawAct === 'open' || rawAct === 'lower') action = 'extend';
      else if (rawAct === 'close' || rawAct === 'raise') action = 'retract';
      else if (rawAct === 'up') action = 'next_floor';
      else if (rawAct === 'down') action = 'prev_floor';
      else if (args.floor !== undefined && action === 'toggle') action = 'set_floor';
      else if (args.x !== undefined && args.z !== undefined && action === 'toggle') action = 'move_to';
      const floor = args.floor !== undefined ? clampInt(args.floor, 1, 12, 1) : undefined;
      const x =
        args.x !== undefined ? clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const z =
        args.z !== undefined ? clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      return {
        actions: [{ kind: 'control_contraption', targetName, action, floor, x, z }],
        summary: `Controlled contraption${targetName ? ` "${targetName}"` : ''}: ${action}${floor ? ` F${floor}` : ''}`,
      };
    }

    case 'spawn_creature': {
      const species = sanitizeCreatureSpecies(args.species ?? args.name);
      const nameStr =
        typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().slice(0, 32)
          : `${species.charAt(0).toUpperCase()}${species.slice(1)}`;
      const x = clampInt(args.x, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4, 0);
      const z = clampInt(args.z, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4, 0);
      const y =
        args.y !== undefined ? clampInt(args.y, 2, WORLD_MAX_Y - 2, WORLD_BASE_SURFACE_Y + 2) : undefined;
      const color =
        typeof args.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.color.trim())
          ? args.color.trim()
          : undefined;
      const validBehaviors: CreatureBehavior[] = ['wander', 'follow', 'circle', 'stay', 'soar', 'swim'];
      const behavior =
        typeof args.behavior === 'string' && validBehaviors.includes(args.behavior as CreatureBehavior)
          ? (args.behavior as CreatureBehavior)
          : undefined;
      const scale = args.scale !== undefined ? clampFloat(args.scale, 0.55, 2.2, 1) : undefined;
      return {
        actions: [{ kind: 'spawn_creature', species, name: nameStr, x, y, z, color, behavior, scale }],
        summary: `Spawned ${species} "${nameStr}" at (${x}, ${z})`,
      };
    }

    case 'command_creatures': {
      const validCmds = ['wander', 'follow', 'circle', 'stay', 'soar', 'swim', 'remove'] as const;
      const rawCmd = typeof args.command === 'string' ? args.command.toLowerCase() : 'follow';
      const command = (validCmds as readonly string[]).includes(rawCmd)
        ? (rawCmd as (typeof validCmds)[number])
        : 'follow';
      const species = args.species !== undefined ? sanitizeCreatureSpecies(args.species) : undefined;
      const targetName =
        typeof args.targetName === 'string' && args.targetName.trim()
          ? args.targetName.trim().slice(0, 32)
          : undefined;
      const x =
        args.x !== undefined ? clampInt(args.x, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4, 0) : undefined;
      const y =
        args.y !== undefined ? clampInt(args.y, 2, WORLD_MAX_Y - 2, WORLD_BASE_SURFACE_Y + 2) : undefined;
      const z =
        args.z !== undefined ? clampInt(args.z, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4, 0) : undefined;
      return {
        actions: [{ kind: 'command_creatures', command, species, targetName, x, y, z }],
        summary: `Commanded creatures: ${command}${species ? ` (${species})` : ''}${targetName ? ` "${targetName}"` : ''}`,
      };
    }

    case 'spawn_bot': {
      const nameStr =
        typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().slice(0, 28)
          : 'Helper Bot';
      const validRoles: BotRole[] = ['guard', 'builder', 'miner', 'farmer', 'villager'];
      const rawRole = typeof args.role === 'string' ? args.role : 'villager';
      const role: BotRole = validRoles.includes(rawRole as BotRole)
        ? (rawRole as BotRole)
        : 'villager';
      const x = clampInt(args.x, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2, 0);
      const y =
        args.y !== undefined ? clampInt(args.y, 1, WORLD_MAX_Y - 2, WORLD_BASE_SURFACE_Y) : undefined;
      const z = clampInt(args.z, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2, 0);
      const color =
        typeof args.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.color.trim())
          ? args.color.trim()
          : undefined;
      const task = typeof args.task === 'string' && args.task.trim() ? args.task.trim().slice(0, 120) : undefined;
      const radius =
        args.radius !== undefined ? clampInt(args.radius, 2, 24, 8) : undefined;
      const blockType =
        typeof args.blockType === 'string' && (BLOCK_TYPES as readonly string[]).includes(args.blockType)
          ? (args.blockType as BlockType)
          : undefined;
      return {
        actions: [{ kind: 'spawn_bot', name: nameStr, role, x, y, z, color, task, radius, blockType }],
        summary: `Spawned ${role} bot "${nameStr}" at (${x}, ${z})${task ? ` [${task}]` : ''}`,
      };
    }

    case 'command_bots': {
      const validCmds = ['follow', 'patrol', 'work', 'gather', 'remove_all'] as const;
      const rawCmd = typeof args.command === 'string' ? args.command : 'work';
      const command = (validCmds as readonly string[]).includes(rawCmd)
        ? (rawCmd as (typeof validCmds)[number])
        : 'work';
      const targetName =
        typeof args.targetName === 'string' && args.targetName.trim()
          ? args.targetName.trim().slice(0, 28)
          : undefined;
      const x =
        args.x !== undefined ? clampInt(args.x, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2, 0) : undefined;
      const y =
        args.y !== undefined ? clampInt(args.y, 1, WORLD_MAX_Y - 2, WORLD_BASE_SURFACE_Y) : undefined;
      const z =
        args.z !== undefined ? clampInt(args.z, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2, 0) : undefined;
      const task = typeof args.task === 'string' && args.task.trim() ? args.task.trim().slice(0, 120) : undefined;
      const radius =
        args.radius !== undefined ? clampInt(args.radius, 2, 24, 8) : undefined;
      const validRoles: BotRole[] = ['guard', 'builder', 'miner', 'farmer', 'villager'];
      const role =
        typeof args.role === 'string' && validRoles.includes(args.role as BotRole)
          ? (args.role as BotRole)
          : undefined;
      const blockType =
        typeof args.blockType === 'string' && (BLOCK_TYPES as readonly string[]).includes(args.blockType)
          ? (args.blockType as BlockType)
          : undefined;
      return {
        actions: [{ kind: 'command_bots', command, targetName, x, y, z, task, radius, role, blockType }],
        summary: `Ordered bots: ${command}${targetName ? ` (${targetName})` : ''}${task ? ` -> "${task}"` : ''}${x !== undefined && z !== undefined ? ` @ (${x},${z})` : ''}`,
      };
    }

    case 'use_switch':
    case 'interact':
    case 'press_button':
    case 'flip_lever':
    case 'toggle_switch': {
      const x = clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const y = clampInt(args.y, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const z = clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const description = typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [{ kind: 'use_switch', x, y, z, description }],
        summary: `Interacted with block at (${x}, ${y}, ${z})`,
      };
    }

    case 'use_device':
    case 'operate_device':
    case 'update_display':
    case 'run_computer': {
      const targetName =
        typeof args.targetName === 'string' && args.targetName.trim()
          ? args.targetName.trim().slice(0, 40)
          : undefined;
      const x =
        args.x !== undefined ? clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const z =
        args.z !== undefined ? clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const command =
        typeof args.command === 'string' && args.command.trim()
          ? args.command.trim().slice(0, 120)
          : undefined;
      const screenText =
        typeof args.screenText === 'string' && args.screenText.trim()
          ? args.screenText.trim().slice(0, 240)
          : undefined;
      const description = typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [{ kind: 'use_device', targetName, x, z, command, screenText, description }],
        summary: `Operated device${targetName ? ` "${targetName}"` : ''}${command ? ` (${command})` : ''}`,
      };
    }

    case 'pick_up':
    case 'pick':
    case 'grab': {
      const x = clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const y = clampInt(args.y, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const z = clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const description = typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [{ kind: 'pick_up', x, y, z, description }],
        summary: `Picked up item at (${x}, ${y}, ${z})`,
      };
    }

    case 'drop_item':
    case 'drop':
    case 'place_carried': {
      const x = clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const y = clampInt(args.y, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1);
      const z = clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0);
      const facing = args.facing !== undefined ? sanitizeBlockFacing(args.facing) : undefined;
      const description = typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [{ kind: 'drop_item', x, y, z, facing, description }],
        summary: `Dropped carried item at (${x}, ${y}, ${z})`,
      };
    }

    case 'set_weather':
    case 'change_weather':
    case 'weather':
    case 'make_rain':
    case 'extinguish_fire': {
      const rawWx =
        typeof args.weather === 'string'
          ? args.weather.toLowerCase().trim()
          : typeof args.mode === 'string'
          ? args.mode.toLowerCase().trim()
          : name === 'make_rain' || name === 'extinguish_fire'
          ? 'rain'
          : 'rain';
      let weather: WeatherMode = 'rain';
      if (/storm|thunder|jhor|heavy/.test(rawWx)) weather = 'storm';
      else if (/clear|sun|stop|dry|bondho/.test(rawWx)) weather = 'clear';
      else weather = 'rain';
      const extinguishFires =
        args.extinguishFires !== undefined ? Boolean(args.extinguishFires) : weather !== 'clear';
      const reason = typeof args.reason === 'string' ? args.reason.trim().slice(0, 140) : undefined;
      return {
        actions: [{ kind: 'set_weather', weather, extinguishFires, ...(reason ? { reason } : {}) }],
        summary: `Set weather to ${weather}${extinguishFires && weather !== 'clear' ? ' (extinguishing fires)' : ''}`,
      };
    }

    case 'clear_elements':
    case 'drain_water':
    case 'remove_water':
    case 'clear_water':
    case 'clear_fire':
    case 'extinguish': {
      const rawEl =
        typeof args.element === 'string'
          ? args.element.toLowerCase().trim()
          : name === 'clear_fire' || name === 'extinguish'
            ? 'fire'
            : 'water';
      let element: 'water' | 'fire' | 'lava' | 'acid' | 'all_hazards' = 'water';
      if (/all|hazard|both/.test(rawEl)) element = 'all_hazards';
      else if (/fire|flame|agun/.test(rawEl)) element = 'fire';
      else if (/lava|magma/.test(rawEl)) element = 'lava';
      else if (/acid/.test(rawEl)) element = 'acid';
      const x =
        args.x !== undefined ? clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const y =
        args.y !== undefined ? clampInt(args.y, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1) : undefined;
      const z =
        args.z !== undefined ? clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const radius =
        args.radius !== undefined ? clampInt(args.radius, 4, 64, 24) : undefined;
      const connected = args.connected !== undefined ? Boolean(args.connected) : true;
      const description = typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [
          {
            kind: 'clear_elements',
            element,
            ...(x !== undefined ? { x } : {}),
            ...(y !== undefined ? { y } : {}),
            ...(z !== undefined ? { z } : {}),
            ...(radius !== undefined ? { radius } : {}),
            connected,
            ...(description ? { description } : {}),
          },
        ],
        summary: `Cleared ${element}${radius ? ` (radius ${radius})` : ''}`,
      };
    }

    case 'detonate':
    case 'detonate_bomb':
    case 'blast':
    case 'blast_bomb':
    case 'trigger_bomb':
    case 'trigger_explosive':
    case 'explode':
    case 'ignite':
    case 'ignite_bomb':
    case 'launch_rocket':
    case 'fire_missile': {
      const rawTarget =
        typeof args.target === 'string'
          ? args.target.toLowerCase().trim()
          : name === 'launch_rocket' || name === 'fire_missile'
          ? 'missile'
          : 'nearest';
      let target: 'nearest' | 'all' | 'nuke' | 'tnt' | 'missile' = 'nearest';
      if (rawTarget === 'all' || rawTarget === 'everything') target = 'all';
      else if (/nuke|atom|nuclear/.test(rawTarget)) target = 'nuke';
      else if (/tnt|bomb/.test(rawTarget)) target = 'tnt';
      else if (/missile|rocket|thruster/.test(rawTarget)) target = 'missile';
      const x =
        args.x !== undefined ? clampInt(args.x, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const y = args.y !== undefined ? clampInt(args.y, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1) : undefined;
      const z =
        args.z !== undefined ? clampInt(args.z, WORLD_MIN_XZ, WORLD_MAX_XZ, 0) : undefined;
      const targetX =
        args.targetX !== undefined
          ? clampInt(args.targetX, WORLD_MIN_XZ, WORLD_MAX_XZ, 0)
          : undefined;
      const targetY =
        args.targetY !== undefined
          ? clampInt(args.targetY, 1, WORLD_MAX_Y, WORLD_BASE_SURFACE_Y + 1)
          : undefined;
      const targetZ =
        args.targetZ !== undefined
          ? clampInt(args.targetZ, WORLD_MIN_XZ, WORLD_MAX_XZ, 0)
          : undefined;
      const description = typeof args.description === 'string' ? args.description : undefined;
      return {
        actions: [{ kind: 'detonate', target, x, y, z, targetX, targetY, targetZ, description }],
        summary: `Triggered detonation (${target}${x !== undefined && z !== undefined ? ` @ ${x},${z}` : ''}${targetX !== undefined && targetZ !== undefined ? ` -> ${targetX},${targetZ}` : ''})`,
      };
    }

    case 'set_behavior_mode': {
      const raw = typeof args.mode === 'string' ? args.mode : 'roam';
      const validModes: CompanionBehaviorMode[] = ['roam', 'follow', 'stay', 'pilot'];
      const mode: CompanionBehaviorMode = validModes.includes(raw as CompanionBehaviorMode)
        ? (raw as CompanionBehaviorMode)
        : 'roam';
      return {
        actions: [{ kind: 'set_behavior_mode', mode }],
        summary: `Switched mode to ${mode}`,
      };
    }

    case 'perform_gesture':
    case 'gesture': {
      const raw = typeof args.gesture === 'string' ? args.gesture : 'wave';
      const validGestures: GestureType[] = ['wave', 'nod', 'celebrate', 'point', 'jump'];
      const gesture: GestureType = validGestures.includes(raw as GestureType)
        ? (raw as GestureType)
        : 'wave';
      const targetX =
        args.targetX !== undefined
          ? clampInt(args.targetX, WORLD_MIN_XZ, WORLD_MAX_XZ, 0)
          : undefined;
      const targetZ =
        args.targetZ !== undefined
          ? clampInt(args.targetZ, WORLD_MIN_XZ, WORLD_MAX_XZ, 0)
          : undefined;
      return {
        actions: [{ kind: 'gesture', gesture, targetX, targetZ }],
        summary: `Performed gesture: ${gesture}`,
      };
    }

    case 'wave_at_player': {
      return {
        actions: [{ kind: 'look_at_player' }, { kind: 'gesture', gesture: 'wave' }],
        summary: 'Waved at player',
      };
    }

    case 'learn_memory': {
      const fact = typeof args.fact === 'string' ? args.fact.trim().slice(0, 180) : '';
      if (!fact) {
        return { actions: [], summary: 'Empty memory fact ignored.' };
      }
      const validCats = ['preference', 'style', 'correction', 'location'] as const;
      const category =
        typeof args.category === 'string' && (validCats as readonly string[]).includes(args.category)
          ? (args.category as (typeof validCats)[number])
          : 'preference';
      return {
        actions: [{ kind: 'learn_memory', fact, category }],
        summary: `Learned (${category}): ${fact}`,
      };
    }

    default:
      return { actions: [], summary: `Unknown tool ${name}` };
  }
}

export function parseJsonActionReply(rawText: string): {
  reply: string;
  actions: CompanionAction[];
  actionSummary: string[];
} | null {
  const cleaned = rawText
    .replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '')
    .trim();

  // Handle <tool_call>...</tool_call> tags emitted by some open-weight / Nemotron models
  const toolCallMatches = [...cleaned.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi)];
  if (toolCallMatches.length > 0) {
    const parsedActions: CompanionAction[] = [];
    const parsedSummary: string[] = [];
    for (const m of toolCallMatches) {
      try {
        const obj = JSON.parse(m[1]) as {
          name?: string;
          tool?: string;
          arguments?: Record<string, unknown>;
          args?: Record<string, unknown>;
        };
        const tName = obj.name || obj.tool;
        const tArgs = obj.arguments || obj.args || {};
        const res = parseFunctionCallToActions(tName, tArgs);
        parsedActions.push(...res.actions);
        if (res.actions.length > 0) parsedSummary.push(res.summary);
      } catch {
        // ignore malformed block
      }
    }
    const textOnly = cleaned.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '').trim();
    if (parsedActions.length > 0) {
      return { reply: textOnly, actions: parsedActions, actionSummary: parsedSummary };
    }
  }

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : cleaned).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    const obj = JSON.parse(candidate.slice(start, end + 1)) as {
      reply?: unknown;
      tool?: unknown;
      name?: unknown;
      args?: Record<string, unknown>;
      arguments?: Record<string, unknown>;
      actions?: Array<{
        tool?: string;
        name?: string;
        kind?: string;
        args?: Record<string, unknown>;
        arguments?: Record<string, unknown>;
      }>;
    };

    // Single tool object fallback
    if (
      (typeof obj.tool === 'string' || typeof obj.name === 'string') &&
      !Array.isArray(obj.actions)
    ) {
      const tName = (typeof obj.tool === 'string' ? obj.tool : obj.name) as string;
      const tArgs =
        (obj.args && typeof obj.args === 'object' ? obj.args : undefined) ||
        (obj.arguments && typeof obj.arguments === 'object' ? obj.arguments : undefined) ||
        (obj as unknown as Record<string, unknown>);
      const res = parseFunctionCallToActions(tName, tArgs);
      if (res.actions.length > 0) {
        return {
          reply: typeof obj.reply === 'string' ? obj.reply.trim() : '',
          actions: res.actions,
          actionSummary: [res.summary],
        };
      }
    }

    if (typeof obj.reply !== 'string' && !Array.isArray(obj.actions)) return null;

    const parsedActions: CompanionAction[] = [];
    const parsedSummary: string[] = [];
    if (Array.isArray(obj.actions)) {
      for (const item of obj.actions) {
        if (!item || typeof item !== 'object') continue;
        const toolName =
          typeof item.tool === 'string'
            ? item.tool
            : typeof item.name === 'string'
            ? item.name
            : item.kind;
        const args =
          item.args && typeof item.args === 'object'
            ? item.args
            : item.arguments && typeof item.arguments === 'object'
            ? item.arguments
            : (item as Record<string, unknown>);
        const res = parseFunctionCallToActions(toolName, args);
        parsedActions.push(...res.actions);
        if (res.actions.length > 0) {
          parsedSummary.push(res.summary);
        }
      }
    }

    return {
      reply: typeof obj.reply === 'string' ? obj.reply.trim() : '',
      actions: parsedActions,
      actionSummary: parsedSummary,
    };
  } catch {
    return null;
  }
}
