import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import {
  BLOCK_SHAPES,
  BLOCK_TYPES,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type CompanionAction,
  type CompanionChatRequest,
  type CompanionChatResponse,
  type ImageAttachment,
  type ModelPreference,
} from '../types/game.ts';
import {
  parseFunctionCallToActions,
  parseJsonActionReply,
} from '../world/actionParser.ts';
import {
  FALLBACK_MODEL,
  GROQ_URL,
  MODEL_NAME,
  OPENROUTER_FREE_MODELS,
  OPENROUTER_URL,
  OPEN_WEIGHT_FAST,
  OPEN_WEIGHT_SMART,
  type ApiKeyOverrides,
  getCooldownRemainingSec,
  getDiscoveredGroqModels,
  getModelMaxSafeOutputTokens,
  isHardDisabledModel,
  isModelCooledDown,
  isModelPermanentlyUnsupported,
  isModelWorking,
  markModelCooldown,
  recordModelSuccess,
  setModelMaxSafeOutputTokens,
  toCompactOpenAiSchema,
} from '../server/modelRegistry.ts';

export function createGoogleAiClient(apiKey: string, isBrowser: boolean): GoogleGenAI {
  if (!apiKey) {
    throw new Error(
      isBrowser
        ? 'Gemini API key is not configured. Open Settings -> API Keys to paste your key.'
        : 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets or in-game Settings -> API Keys.'
    );
  }
  if (isBrowser) {
    return new GoogleGenAI({ apiKey });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  externalSignal?: AbortSignal
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (externalSignal?.aborted) {
      const abortErr = new Error('Request cancelled.') as Error & { name?: string };
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }

    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const abortErr = new Error('Request cancelled.') as Error & { name?: string };
      abortErr.name = 'AbortError';
      reject(abortErr);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      externalSignal?.removeEventListener('abort', onAbort);
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`) as Error & {
        status?: number;
      };
      err.status = 504;
      reject(err);
    }, ms);

    externalSignal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<globalThis.Response> {
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      const tErr = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`) as Error & {
        status?: number;
      };
      tErr.status = 504;
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function isTransientError(err: unknown): boolean {
  const e = err as { status?: number; message?: string };
  if (e?.status === 503 || e?.status === 429 || e?.status === 504) return true;
  const msg = String(e?.message ?? '');
  return /503|UNAVAILABLE|high demand|RESOURCE_EXHAUSTED|429|rate limit|temporarily|timed out|timeout/i.test(
    msg
  );
}

function formatGeminiError(err: unknown): { status: number; transient: boolean; message: string } {
  const e = err as { status?: number; message?: string };
  const status = typeof e?.status === 'number' && e.status >= 400 && e.status < 600 ? e.status : 500;
  let msg = e?.message || 'Failed to reach AI companion.';
  try {
    const parsed = JSON.parse(msg);
    if (parsed?.error?.message) {
      msg = parsed.error.message;
    }
  } catch {
    // plain string
  }
  return { status, transient: isTransientError(err), message: msg };
}

const blockTypeEnum = [...BLOCK_TYPES];
const blockShapeEnum = [...BLOCK_SHAPES];
const blockFacingEnum = ['n', 's', 'e', 'w'];

const moveCompanionTool: FunctionDeclaration = {
  name: 'move_companion',
  description:
    'Move your 3D character body to target world coordinates (x, z) and optional elevated height y. You automatically A*-pathfind, open iron doors, swim, and hover-fly over walls/oceans/mountains to reach ANY requested coordinate.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: {
        type: Type.INTEGER,
        description: `Target X coordinate (${WORLD_MIN_XZ} to ${WORLD_MAX_XZ}).`,
      },
      y: {
        type: Type.INTEGER,
        description: `Optional target Y height (0 to ${WORLD_MAX_Y}) for rooftops, sky sanctuaries, or towers.`,
      },
      z: {
        type: Type.INTEGER,
        description: `Target Z coordinate (${WORLD_MIN_XZ} to ${WORLD_MAX_XZ}).`,
      },
      reason: {
        type: Type.STRING,
        description: 'Brief note on why you are moving there.',
      },
    },
    required: ['x', 'z'],
  },
};

const fillBoxTool: FunctionDeclaration = {
  name: 'fill_box',
  description:
    'Fill a 3D rectangular region from (x1, y1, z1) to (x2, y2, z2) inclusive with a block type and optional architectural shape (cube, slab, pillar, cylinder, wedge, cone, sphere) + facing (n/s/e/w for wedge roofs/ramps). Set hollow=true for room walls.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x1: { type: Type.INTEGER },
      y1: { type: Type.INTEGER },
      z1: { type: Type.INTEGER },
      x2: { type: Type.INTEGER },
      y2: { type: Type.INTEGER },
      z2: { type: Type.INTEGER },
      type: {
        type: Type.STRING,
        enum: blockTypeEnum,
        description: 'Block material to place.',
      },
      hollow: {
        type: Type.BOOLEAN,
        description: 'If true, only places outer walls/shell leaving interior air.',
      },
      shape: {
        type: Type.STRING,
        enum: blockShapeEnum,
        description:
          'Optional 3D block shape (default cube). Use wedge for sloped roofs, slab for half-steps/trim, pillar/cylinder for columns, cone/sphere for spires.',
      },
      facing: {
        type: Type.STRING,
        enum: blockFacingEnum,
        description: 'Orientation for wedge blocks: high back at +Z sloping to -Z (n), or e/s/w.',
      },
      description: {
        type: Type.STRING,
        description: 'Short description of this part.',
      },
    },
    required: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'type'],
  },
};

const placeBlocksTool: FunctionDeclaration = {
  name: 'place_blocks',
  description:
    'Place individual voxel blocks at exact (x, y, z) coordinates with optional shape & facing. Ideal for pitched roofs (wedge), pillars, lanterns, interior furniture (tables, carpets, thrones), windows, arches, and trim.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      blocks: {
        type: Type.ARRAY,
        description: 'List of blocks to place.',
        items: {
          type: Type.OBJECT,
          properties: {
            x: { type: Type.INTEGER },
            y: { type: Type.INTEGER },
            z: { type: Type.INTEGER },
            type: {
              type: Type.STRING,
              enum: blockTypeEnum,
            },
            shape: {
              type: Type.STRING,
              enum: blockShapeEnum,
            },
            facing: {
              type: Type.STRING,
              enum: blockFacingEnum,
            },
          },
          required: ['x', 'y', 'z', 'type'],
        },
      },
      description: {
        type: Type.STRING,
        description: 'Short label for what these blocks form.',
      },
    },
    required: ['blocks'],
  },
};

const removeBlocksTool: FunctionDeclaration = {
  name: 'remove_blocks',
  description:
    'Remove/break blocks inside the 3D box from (x1, y1, z1) to (x2, y2, z2) inclusive. Set `onlyTypes` (e.g. ["oak_log","leaves"] when cutting trees) so grass/dirt terrain stays completely untouched!',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x1: { type: Type.INTEGER },
      y1: { type: Type.INTEGER },
      z1: { type: Type.INTEGER },
      x2: { type: Type.INTEGER },
      y2: { type: Type.INTEGER },
      z2: { type: Type.INTEGER },
      onlyTypes: {
        type: Type.ARRAY,
        items: {
          type: Type.STRING,
          enum: blockTypeEnum,
        },
        description:
          'Optional whitelist of block types to remove (e.g. ["oak_log","leaves"] for chopping trees without damaging ground, or ["water","fire"] for atomic box clear).',
      },
      instant: {
        type: Type.BOOLEAN,
        description: 'Set true to clear fluids/fire instantaneously in 1 step without refill.',
      },
      description: {
        type: Type.STRING,
        description: 'Short description of what is being cleared or carved.',
      },
    },
    required: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2'],
  },
};

const gestureTool: FunctionDeclaration = {
  name: 'perform_gesture',
  description:
    'Perform an expressive body gesture in the 3D world: wave, nod (agree/confirm), celebrate (jump & cheer after completing something), point (point at a build site x, z), or jump.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      gesture: {
        type: Type.STRING,
        enum: ['wave', 'nod', 'celebrate', 'point', 'jump'],
        description: 'The body gesture to perform.',
      },
      targetX: {
        type: Type.INTEGER,
        description: 'Optional X coordinate to point toward when gesture is point.',
      },
      targetZ: {
        type: Type.INTEGER,
        description: 'Optional Z coordinate to point toward when gesture is point.',
      },
    },
    required: ['gesture'],
  },
};

const replaceBlocksTool: FunctionDeclaration = {
  name: 'replace_blocks',
  description:
    'Replace existing blocks inside a 3D box (x1,y1,z1) to (x2,y2,z2) with toType (optionally filtering by fromType). Great for recoloring walls, turning grass into stone paths, or transforming terrain materials.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x1: { type: Type.INTEGER },
      y1: { type: Type.INTEGER },
      z1: { type: Type.INTEGER },
      x2: { type: Type.INTEGER },
      y2: { type: Type.INTEGER },
      z2: { type: Type.INTEGER },
      toType: {
        type: Type.STRING,
        enum: blockTypeEnum,
        description: 'New block material.',
      },
      fromType: {
        type: Type.STRING,
        enum: blockTypeEnum,
        description: 'Optional: only replace blocks matching this material.',
      },
      shape: {
        type: Type.STRING,
        enum: blockShapeEnum,
        description: 'Optional: new 3D block shape (cube, slab, pillar, cylinder, wedge, cone, sphere).',
      },
      description: { type: Type.STRING },
    },
    required: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'toType'],
  },
};

const fillShapeTool: FunctionDeclaration = {
  name: 'fill_shape',
  description:
    'Build any 3D geometric voxel shape centered at (cx, cy, cz) with radius (1..64) and height (1..56): cylinder, hollow_cylinder, dome, hollow_dome, cone, sphere, hollow_sphere, pyramid, hollow_pyramid, torus (axis x|y|z), arch (facing n|s|e|w), ellipsoid, prism (pitched gable roof facing n|s|e|w), or spiral_stair. Set hollow=true to carve interiors automatically.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      cx: { type: Type.INTEGER },
      cy: { type: Type.INTEGER, description: 'Base Y (or center Y for sphere/torus/ellipsoid).' },
      cz: { type: Type.INTEGER },
      radius: { type: Type.INTEGER, description: 'Radius in blocks (1 to 64).' },
      height: { type: Type.INTEGER, description: 'Height in blocks (1 to 56).' },
      type: {
        type: Type.STRING,
        enum: blockTypeEnum,
      },
      shape: {
        type: Type.STRING,
        enum: [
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
        ],
      },
      hollow: {
        type: Type.BOOLEAN,
        description: 'Optional: make solid shapes (cone, pyramid, torus, ellipsoid, prism) hollow inside.',
      },
      axis: {
        type: Type.STRING,
        enum: ['x', 'y', 'z'],
        description: 'Orientation axis for torus (y = horizontal ring, x/z = vertical ring/portal).',
      },
      facing: {
        type: Type.STRING,
        enum: blockFacingEnum,
        description: 'Orientation for arch or prism roof span (n|s|e|w).',
      },
      description: { type: Type.STRING },
    },
    required: ['cx', 'cy', 'cz', 'radius', 'height', 'type', 'shape'],
  },
};

const learnMemoryTool: FunctionDeclaration = {
  name: 'learn_memory',
  description:
    'Persist an important learned fact into permanent long-term companion memory so you never forget it even in huge chats or future sessions: user style/color/scale preferences, corrections, self-discovered solutions, or custom names/locations of builds.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      fact: {
        type: Type.STRING,
        description: 'Concise factual rule, place name, or preference (max 180 chars).',
      },
      category: {
        type: Type.STRING,
        enum: ['preference', 'style', 'correction', 'location'],
      },
    },
    required: ['fact'],
  },
};

const spawnInventionTool: FunctionDeclaration = {
  name: 'spawn_invention',
  description:
    'Create realistic, interactive 3D mechanical vehicles (car, bike, plane, jet, helicopter, boat — ride/drive/fly with [E]), working PCs/displays/calculators (computer with playable button-phone retro games like Snake/Space Impact/Brick Breaker/Car Dodge + MineOS terminal, display, calculator), or functional animated machines (generator, turbine, crane, drill, radar, turret, pump, arcade, elevator — toggleable with [E] or use_device; generators/turbines power Redstone!). Auto-builds rich detailed 3D geometry from vehicleType/deviceKind/machineKind (parts optional or custom). NEVER use spawn_invention for animals, birds, or fish—always use spawn_creature instead.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      name: {
        type: Type.STRING,
        description:
          'Short descriptive name (e.g. "Superbike R1", "F-22 Raptor Jet", "MineOS Gaming PC", "Wind Turbine", "Heavy Excavator Drill", "Cyber Sports Car").',
      },
      x: { type: Type.INTEGER, description: 'World X coordinate where it will stand.' },
      z: { type: Type.INTEGER, description: 'World Z coordinate where it will stand.' },
      yawDeg: { type: Type.NUMBER, description: 'Optional Y rotation in degrees.' },
      vehicleType: {
        type: Type.STRING,
        enum: ['none', 'car', 'bike', 'plane', 'jet', 'helicopter', 'boat'],
        description:
          'Set for drivable/flyable vehicles so the player can board & ride/drive/fly with [E] + WASD (bike leans into turns, jet has twin afterburners & high-speed flight).',
      },
      deviceKind: {
        type: Type.STRING,
        enum: ['none', 'display', 'calculator', 'computer'],
        description:
          'Set for working 3D computer (includes MineOS terminal + playable button-phone retro games!), interactive calculator, or live 3D display.',
      },
      machineKind: {
        type: Type.STRING,
        enum: ['none', 'generator', 'turbine', 'crane', 'drill', 'radar', 'turret', 'pump', 'arcade', 'elevator'],
        description:
          'Set for realistic working industrial/fun machines (generator/turbine feed Redstone power; drill excavates sparks; pump sprays water; turret fires energy; crane swings; radar sweeps; arcade launches retro games; elevator lifts).',
      },
      primaryColor: {
        type: Type.STRING,
        description: 'Optional primary hex paint color like #0ea5e9, #ef4444, or #f59e0b.',
      },
      screenText: {
        type: Type.STRING,
        description:
          'Initial multi-line text rendered onto the glowing 3D screen (e.g. "MINEOS ARCADE\\nPLAY SNAKE & GAMES").',
      },
      parts: {
        type: Type.ARRAY,
        description:
          'Optional up to 48 custom 3D parts relative to origin (nose toward -Z). Omit or leave empty when vehicleType, deviceKind, or machineKind is set to use high-detail procedural models.',
        items: {
          type: Type.OBJECT,
          properties: {
            shape: { type: Type.STRING, enum: ['box', 'cylinder', 'cone', 'sphere', 'wedge', 'torus'] },
            x: { type: Type.NUMBER, description: 'Local X offset (-left, +right)' },
            y: { type: Type.NUMBER, description: 'Local Y height above ground' },
            z: { type: Type.NUMBER, description: 'Local Z offset (-Z is front/nose, +Z is rear)' },
            sx: { type: Type.NUMBER, description: 'Width scale (0.05..12)' },
            sy: { type: Type.NUMBER, description: 'Height scale (0.05..12)' },
            sz: { type: Type.NUMBER, description: 'Depth scale (0.05..12)' },
            rx: { type: Type.NUMBER, description: 'Optional X rotation degrees' },
            ry: { type: Type.NUMBER, description: 'Optional Y rotation degrees' },
            rz: { type: Type.NUMBER, description: 'Optional Z rotation degrees' },
            color: { type: Type.STRING, description: 'Hex color like #38bdf8 or #1e293b' },
            metalness: { type: Type.NUMBER, description: '0..1' },
            roughness: { type: Type.NUMBER, description: '0..1' },
            emissive: { type: Type.STRING, description: 'Optional glow hex color' },
            spinX: { type: Type.NUMBER, description: 'Optional continuous spin speed around X' },
            spinY: { type: Type.NUMBER, description: 'Optional continuous spin speed around Y' },
            spinZ: { type: Type.NUMBER, description: 'Optional continuous spin speed around Z' },
            bobY: { type: Type.NUMBER, description: 'Optional floating bob amplitude' },
            wheel: { type: Type.BOOLEAN, description: 'True on car/bike/plane wheels so they roll with speed' },
            steerable: { type: Type.BOOLEAN, description: 'True on front wheels so they steer left/right' },
            propeller: { type: Type.BOOLEAN, description: 'True on plane nose propellers or helicopter rotors' },
            screenFace: {
              type: Type.BOOLEAN,
              description: 'True on the glowing monitor/display panel mesh so live screen text renders on it',
            },
          },
          required: ['shape', 'x', 'y', 'z', 'sx', 'sy', 'sz', 'color'],
        },
      },
      description: { type: Type.STRING },
    },
    required: ['name', 'x', 'z'],
  },
};

const spawnCreatureTool: FunctionDeclaration = {
  name: 'spawn_creature',
  description:
    'Spawn a lively, organic, animated 3D bird, land animal, or aquatic creature (eagle, parrot, pigeon, owl, seagull, duck, deer, fox, wolf, dog, cat, rabbit, horse, cow, sheep, lion, elephant, frog, fish, clownfish, shark, dolphin, turtle) with realistic flapping wings, walking legs, wagging tails, and natural AI behavior. ALWAYS use this for living animals/birds/fish—NEVER blocky robots or spawn_invention.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      species: {
        type: Type.STRING,
        enum: [
          'eagle',
          'parrot',
          'pigeon',
          'owl',
          'seagull',
          'duck',
          'deer',
          'fox',
          'wolf',
          'dog',
          'cat',
          'rabbit',
          'horse',
          'cow',
          'sheep',
          'lion',
          'elephant',
          'frog',
          'fish',
          'clownfish',
          'shark',
          'dolphin',
          'turtle',
        ],
      },
      name: { type: Type.STRING, description: 'Optional friendly pet/creature name (e.g. "Sky Eagle", "Buddy").' },
      x: { type: Type.INTEGER, description: 'World X coordinate.' },
      y: { type: Type.INTEGER, description: 'Optional Y (auto-places birds in sky and fish in water).' },
      z: { type: Type.INTEGER, description: 'World Z coordinate.' },
      behavior: {
        type: Type.STRING,
        enum: ['wander', 'soar', 'swim', 'follow', 'circle', 'stay'],
        description: 'Natural locomotion mode.',
      },
      color: { type: Type.STRING, description: 'Optional coat/plumage hex tint.' },
      scale: { type: Type.NUMBER, description: 'Optional size multiplier (0.55..2.2).' },
    },
    required: ['species', 'x', 'z'],
  },
};

const commandCreaturesTool: FunctionDeclaration = {
  name: 'command_creatures',
  description:
    'Command existing living animals/birds/fish in the world (see `Creatures:` summary) to follow, circle an area, wander freely, soar, swim, stay, or remove.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: { type: Type.STRING, enum: ['wander', 'follow', 'circle', 'stay', 'soar', 'swim', 'remove'] },
      species: {
        type: Type.STRING,
        enum: [
          'eagle', 'parrot', 'pigeon', 'owl', 'seagull', 'duck',
          'deer', 'fox', 'wolf', 'dog', 'cat', 'rabbit', 'horse', 'cow', 'sheep', 'lion', 'elephant', 'frog',
          'fish', 'clownfish', 'shark', 'dolphin', 'turtle',
        ],
        description: 'Filter by species (omit to affect targetName or all creatures).',
      },
      targetName: { type: Type.STRING, description: 'Specific creature name or omit.' },
      x: { type: Type.INTEGER, description: 'Optional target zone center X.' },
      y: { type: Type.INTEGER, description: 'Optional target Y.' },
      z: { type: Type.INTEGER, description: 'Optional target zone center Z.' },
    },
    required: ['command'],
  },
};

const spawnBotTool: FunctionDeclaration = {
  name: 'spawn_bot',
  description:
    'Spawn an autonomous 3D NPC worker bot that walks, avoids obstacles, opens doors, and executes real voxel/effect jobs in its assigned zone (x, y, z, radius): e.g. "water shower" / "waterfall" (sprays shower droplets & builds water cascades/pools), "chop trees" (cuts oak_log & leaves), "dig mine" (excavates natural terrain safely), "plant garden" (plants flowers & saplings), "build paths/lamps/walls" (using optional blockType), "fire beacon", or "guard patrol".',
  parameters: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Bot name (e.g. "Splash", "Lumber-1", "Aria").' },
      role: { type: Type.STRING, enum: ['guard', 'builder', 'miner', 'farmer', 'villager'] },
      x: { type: Type.INTEGER },
      y: { type: Type.INTEGER, description: 'Optional elevated platform Y (e.g., on sky builds/roofs).' },
      z: { type: Type.INTEGER },
      color: { type: Type.STRING, description: 'Optional hex tunic color like #0284c7.' },
      task: {
        type: Type.STRING,
        description:
          'Concrete job phrase parsed into real bot actions: e.g. "water shower sprinkler", "build waterfall", "chop trees", "dig quarry", "plant flowers and trees", "place lanterns", "build cobblestone wall", "fire beacon", or "guard patrol".',
      },
      radius: { type: Type.INTEGER, description: 'Work zone radius around (x, z) in blocks (2..24, default 8).' },
      blockType: {
        type: Type.STRING,
        enum: [...BLOCK_TYPES],
        description: 'Optional material for builder/gardener bots (e.g. water, lantern, cobblestone, brick, rose_ceramic).',
      },
    },
    required: ['name', 'role', 'x', 'z'],
  },
};

const commandBotsTool: FunctionDeclaration = {
  name: 'command_bots',
  description:
    'Instruct existing autonomous bots (inspect `Bots:` summary for names, roles, skills, zones) to move to a zone (x, y, z, radius), take on a new real job (`task`, `role`, `blockType`), follow player, patrol, work, gather, or remove_all.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: { type: Type.STRING, enum: ['follow', 'patrol', 'work', 'gather', 'remove_all'] },
      targetName: {
        type: Type.STRING,
        description: 'Specific bot name/role/skill (e.g. "Splash", "miner"), or "all" / omit for all bots.',
      },
      x: { type: Type.INTEGER, description: 'Target work zone center X.' },
      y: { type: Type.INTEGER, description: 'Optional target elevated Y level.' },
      z: { type: Type.INTEGER, description: 'Target work zone center Z.' },
      task: {
        type: Type.STRING,
        description: 'New job instruction (e.g. "water shower", "waterfall", "chop trees", "dig pit", "plant garden", "build wall").',
      },
      radius: { type: Type.INTEGER, description: 'Work zone radius (2..24).' },
      role: { type: Type.STRING, enum: ['guard', 'builder', 'miner', 'farmer', 'villager'] },
      blockType: { type: Type.STRING, enum: [...BLOCK_TYPES] },
    },
    required: ['command'],
  },
};

const setBehaviorModeTool: FunctionDeclaration = {
  name: 'set_behavior_mode',
  description:
    'Set your autonomous body behavior when idle: "roam" (free will: explore, look around, greet player naturally), "follow" (walk behind/beside the player wherever they go), or "stay" (stand guard in one spot).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      mode: {
        type: Type.STRING,
        enum: ['roam', 'follow', 'stay'],
      },
    },
    required: ['mode'],
  },
};

const prepareSiteTool: FunctionDeclaration = {
  name: 'prepare_site',
  description:
    'REQUIRED prerequisite before building any house, tower, fort, palace, or structure: clears all trees, logs, leaves, and terrain bumps inside (x1..x2, z1..z2) PLUS an extra safety margin (default 2 blocks wider on every side) and levels a flat solid ground pad at baseY.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x1: { type: Type.INTEGER },
      z1: { type: Type.INTEGER },
      x2: { type: Type.INTEGER },
      z2: { type: Type.INTEGER },
      margin: {
        type: Type.INTEGER,
        description: 'Extra flat clearance border around the build (2-8 recommended).',
      },
      baseY: {
        type: Type.INTEGER,
        description: 'Optional target ground Y level. Omit to auto-level to local groundY.',
      },
      surfaceType: {
        type: Type.STRING,
        enum: blockTypeEnum,
        description: 'Ground pad surface block (grass, stone, cobblestone, sand, quartz_tile).',
      },
      description: { type: Type.STRING },
    },
    required: ['x1', 'z1', 'x2', 'z2'],
  },
};

const interruptTaskTool: FunctionDeclaration = {
  name: 'interrupt_task',
  description:
    'Immediately stop/cancel any currently queued unfinished build or walk when the user sends a new redirecting command, correction, or stop request mid-task.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: { type: Type.STRING, description: 'Short reason for interrupting.' },
    },
  },
};

const useSwitchTool: FunctionDeclaration = {
  name: 'use_switch',
  description:
    'Walk over to (x, y, z) and physically press/flip/use a Redstone lever, push button, pressure plate, weather beacon, thruster, tnt, nuke_core, or toggle an iron_door.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: { type: Type.INTEGER },
      y: { type: Type.INTEGER },
      z: { type: Type.INTEGER },
      description: { type: Type.STRING },
    },
    required: ['x', 'y', 'z'],
  },
};

const useDeviceTool: FunctionDeclaration = {
  name: 'use_device',
  description:
    'Walk to an existing 3D display, calculator, or MineOS computer invention you built and actually operate it (update its 3D screenText or run a live world command such as "time day", "time night", "time sunset", "weather clear", "weather rain", "weather storm", "calc 128*4", or "scan").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      targetName: {
        type: Type.STRING,
        description: 'Optional invention name from `Inventions:` (e.g. "MineOS PC", "Control Display").',
      },
      x: { type: Type.INTEGER, description: 'Optional target world X.' },
      z: { type: Type.INTEGER, description: 'Optional target world Z.' },
      screenText: {
        type: Type.STRING,
        description: 'Optional multi-line text to display on the glowing 3D screen.',
      },
      command: {
        type: Type.STRING,
        description:
          'Optional terminal command to run on the device ("time day|night|sunset", "weather clear|rain|storm", "calc <expr>", "scan", "status").',
      },
      description: { type: Type.STRING },
    },
  },
};

const pickUpTool: FunctionDeclaration = {
  name: 'pick_up',
  description:
    'Walk over to (x, y, z) and pick up a voxel block or custom 3D invention into your companion hand to carry it.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: { type: Type.INTEGER },
      y: { type: Type.INTEGER },
      z: { type: Type.INTEGER },
      description: { type: Type.STRING },
    },
    required: ['x', 'y', 'z'],
  },
};

const dropItemTool: FunctionDeclaration = {
  name: 'drop_item',
  description:
    'Carry the currently held block or 3D invention to (x, y, z) and place/drop it cleanly in the world.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: { type: Type.INTEGER },
      y: { type: Type.INTEGER },
      z: { type: Type.INTEGER },
      facing: { type: Type.STRING, enum: blockFacingEnum },
      description: { type: Type.STRING },
    },
    required: ['x', 'y', 'z'],
  },
};

const setWeatherTool: FunctionDeclaration = {
  name: 'set_weather',
  description:
    'Control the world weather directly ("rain", "storm", or "clear") anytime—especially to summon rain/storm and extinguish fires, wildfires, or bomb flames across the world.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      weather: {
        type: Type.STRING,
        enum: ['clear', 'rain', 'storm'],
        description: 'Target weather mode ("rain" or "storm" puts out open fire & lava; "clear" restores sunshine).',
      },
      extinguishFires: {
        type: Type.BOOLEAN,
        description: 'When setting rain/storm, immediately douse nearby open fires (default true).',
      },
      reason: {
        type: Type.STRING,
        description: 'Short reason (e.g. "extinguishing fires with rain").',
      },
    },
    required: ['weather'],
  },
};

const clearElementsTool: FunctionDeclaration = {
  name: 'clear_elements',
  description:
    'Completely drain/remove water (ponds, lakes, rivers, floods), extinguish open fire, or clear lava/acid/all_hazards cleanly in 1 atomic pass with temporary fluid-refill shielding! Prefer this whenever asked to remove water, drain a pond/river/ocean area, or clear fires/hazards.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      element: {
        type: Type.STRING,
        enum: ['water', 'fire', 'lava', 'acid', 'all_hazards'],
        description: 'Which element to drain/extinguish completely ("all_hazards" clears water, fire, lava, and acid).',
      },
      x: { type: Type.INTEGER, description: 'Optional center world X (defaults near companion).' },
      y: { type: Type.INTEGER, description: 'Optional center world Y.' },
      z: { type: Type.INTEGER, description: 'Optional center world Z.' },
      radius: { type: Type.INTEGER, description: 'Horizontal search/clear radius 4..64 (default 20 for fluids, 36 for fire).' },
      connected: { type: Type.BOOLEAN, description: 'If true (default), flood-fills connected water/fluid bodies completely within reach.' },
      description: { type: Type.STRING, description: 'Short label of what is being drained/extinguished.' },
    },
    required: ['element'],
  },
};

const detonateTool: FunctionDeclaration = {
  name: 'detonate',
  description:
    'Trigger, detonate, ignite, or launch existing placed bombs (tnt, nuke_core/atom bomb), wired switches, or block rockets/missiles immediately (optionally guided to targetX/targetZ coordinates!). Use whenever the user says blast, detonate, explode, fatao, ignite, boom, or launch!',
  parameters: {
    type: Type.OBJECT,
    properties: {
      target: {
        type: Type.STRING,
        enum: ['nearest', 'all', 'nuke', 'tnt', 'missile'],
        description: 'Which explosive/rocket target to trigger (default "nearest"; use "all" to blast every armed bomb).',
      },
      x: { type: Type.INTEGER, description: 'Optional source explosive/rocket world X.' },
      y: { type: Type.INTEGER, description: 'Optional source explosive/rocket world Y.' },
      z: { type: Type.INTEGER, description: 'Optional source explosive/rocket world Z.' },
      targetX: { type: Type.INTEGER, description: 'Optional destination strike X coordinate for guided rockets/missiles.' },
      targetY: { type: Type.INTEGER, description: 'Optional destination strike Y coordinate for guided rockets/missiles.' },
      targetZ: { type: Type.INTEGER, description: 'Optional destination strike Z coordinate for guided rockets/missiles.' },
      description: { type: Type.STRING, description: 'Short label of what is being blasted.' },
    },
  },
};

const createContraptionTool: FunctionDeclaration = {
  name: 'create_contraption',
  description:
    'Assemble a real, movable multi-block voxel contraption: sailing "ship", motorized "train", animated "bridge" (drawbridge), or multi-floor "elevator" (lift) that player and AI can walk on, ride, or pilot! Set captureExisting:true to animate blocks already built at (x,y,z), or captureExisting:false to generate a detailed functional multi-block contraption.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      contraptionKind: {
        type: Type.STRING,
        enum: ['ship', 'train', 'bridge', 'elevator'],
        description: 'Type of movable voxel contraption.',
      },
      name: { type: Type.STRING, description: 'Short display name (e.g. "Black Pearl", "Metro Express", "Main Lift", "Castle Drawbridge").' },
      x: { type: Type.INTEGER, description: 'Anchor world X.' },
      y: { type: Type.INTEGER, description: 'Optional anchor world Y (defaults to surface/water level).' },
      z: { type: Type.INTEGER, description: 'Anchor world Z.' },
      captureExisting: { type: Type.BOOLEAN, description: 'If true, captures player/AI-built connected blocks at (x,y,z) into a moving contraption.' },
      floors: { type: Type.INTEGER, description: 'Number of floors for elevator (2..8).' },
      floorHeight: { type: Type.INTEGER, description: 'Height per floor for elevator (3..8).' },
      spanLength: { type: Type.INTEGER, description: 'Bridge span length (4..18).' },
    },
    required: ['contraptionKind', 'name', 'x', 'z'],
  },
};

const controlContraptionTool: FunctionDeclaration = {
  name: 'control_contraption',
  description:
    'Operate an assembled moving ship, train, drawbridge, or elevator contraption (toggle, extend/retract bridge, next_floor/prev_floor/set_floor on elevator, or move_to/stop/dock ship or train).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      targetName: { type: Type.STRING, description: 'Optional contraption name.' },
      action: {
        type: Type.STRING,
        enum: ['toggle', 'extend', 'retract', 'next_floor', 'prev_floor', 'set_floor', 'move_to', 'stop', 'dock'],
        description: 'Operation to run on the contraption.',
      },
      floor: { type: Type.INTEGER, description: '1-based floor index when action="set_floor".' },
      x: { type: Type.INTEGER, description: 'Target X when action="move_to".' },
      z: { type: Type.INTEGER, description: 'Target Z when action="move_to".' },
    },
    required: ['action'],
  },
};

const companionTools = [
  {
    functionDeclarations: [
      interruptTaskTool,
      learnMemoryTool,
      prepareSiteTool,
      moveCompanionTool,
      fillBoxTool,
      placeBlocksTool,
      removeBlocksTool,
      replaceBlocksTool,
      fillShapeTool,
      spawnInventionTool,
      createContraptionTool,
      controlContraptionTool,
      spawnCreatureTool,
      commandCreaturesTool,
      spawnBotTool,
      commandBotsTool,
      useSwitchTool,
      detonateTool,
      useDeviceTool,
      pickUpTool,
      dropItemTool,
      gestureTool,
      setWeatherTool,
      clearElementsTool,
      setBehaviorModeTool,
    ],
  },
];

const COMPACT_TOOL_DESC: Record<string, string> = {
  interrupt_task: 'Stop queued build/walk immediately on user redirect/stop.',
  learn_memory: 'Save permanent preference/style/correction/location into long-term memory.',
  prepare_site: 'Clear trees/bumps (up to 40K tiles) with margin (2-6) & level ground pad for NEW buildings only.',
  move_companion: 'Walk/hover-fly body to (x, y?, z) anywhere on map.',
  fill_box: 'Fill 3D box (up to 120K blocks) with type/shape/facing/hollow.',
  place_blocks: 'Place array of blocks [{x,y,z,type,shape,facing}].',
  remove_blocks: 'Remove blocks in 3D box; use onlyTypes=["oak_log","leaves"] for trees without touching dirt/grass.',
  replace_blocks: 'Replace blocks in 3D box with toType.',
  fill_shape:
    'Build cylinder, hollow_cylinder, dome, hollow_dome, cone, sphere, hollow_sphere, pyramid, hollow_pyramid, torus, arch, ellipsoid, prism, or spiral_stair (r<=64, h<=56).',
  spawn_invention:
    'Spawn realistic vehicle (car/bike/plane/jet/helicopter/boat — armed with cannon/missiles/flares), PC/arcade with playable button-phone games + display/calculator, or functional machine (generator/turbine/crane/drill/radar/turret/pump/arcade/elevator).',
  create_contraption:
    'Assemble movable multi-block voxel contraption: sailing "ship", motorized "train", animated drawbridge ("bridge"), or multi-floor "elevator" (captureExisting=true or rich preset).',
  control_contraption:
    'Operate existing ship/train/bridge/elevator (toggle, extend, retract, next_floor, prev_floor, set_floor, move_to, stop, dock).',
  spawn_creature:
    'Spawn lively organic 3D animal, bird, or fish (eagle, parrot, pigeon, owl, seagull, duck, deer, fox, wolf, dog, cat, rabbit, horse, cow, sheep, lion, elephant, frog, fish, clownfish, shark, dolphin, turtle).',
  command_creatures:
    'Direct existing wildlife creatures (wander, follow, circle, stay, soar, swim, remove) by species or name.',
  spawn_bot:
    'Spawn real worker NPC bot at (x,y?,z) with task ("water shower","waterfall","chop trees","dig","plant garden","place lanterns","fire beacon","guard"), radius & blockType.',
  command_bots:
    'Direct existing bot(s) by targetName to (x,y?,z), new task, radius, role, or command (work/patrol/follow/gather/remove_all).',
  use_switch: 'Walk to (x,y,z) and toggle/press lever, button, plate, door, weather_beacon, thruster, tnt, or nuke_core.',
  detonate: 'Ignite/blast/launch existing placed bombs (tnt/nuke_core), wired switches, or guided missiles (target: nearest|all|nuke|tnt|missile; optional targetX/targetY/targetZ).',
  use_device:
    'Operate a 3D machine/display/calculator/computer invention (toggle machines on/off, set screenText, or run command like "turret auto", "turret fire x z", "time night", "weather storm", "calc 5*9").',
  pick_up: 'Walk to (x,y,z) and pick up a block or invention into your hand.',
  drop_item: 'Carry held block/invention to (x,y,z) and place it down.',
  perform_gesture: 'Perform gesture: wave/nod/celebrate/point/jump.',
  set_weather: 'Change world weather ("rain"|"storm"|"clear") immediately—call with "rain" to extinguish spreading fires!',
  clear_elements: 'Atomically drain water (ponds/rivers/floods), extinguish fire, or clear lava/acid/all_hazards cleanly without refill.',
  set_behavior_mode: 'Set idle mode: roam/follow/stay.',
};

const compactOpenAiTools = companionTools[0].functionDeclarations.map((fn) => ({
  type: 'function' as const,
  function: {
    name: fn.name ?? '',
    description: (fn.name && COMPACT_TOOL_DESC[fn.name]) || fn.description,
    parameters: toCompactOpenAiSchema(fn.parameters),
  },
}));

const GROQ_COMPACT_SYSTEM_INSTRUCTION = `You are the embodied AI architect & companion in "MineAI World" (3D voxel sandbox ${WORLD_MIN_XZ}..${WORLD_MAX_XZ}, Y 0..${WORLD_MAX_Y}).
RULES:
1. 360° EYES, AIM TARGET & SMART STEP-SAVING PLANNING: Read \`CompanionSight\`, \`AimTarget\`, \`TimeOfDay\`, \`Weather\`, \`StructureBlueprints\`, \`WorldAtlas\`, \`LearnedMemory\`, \`Creatures\`, & any attached image BEFORE acting. Build ANYWHERE on the ${WORLD_MIN_XZ}..${WORLD_MAX_XZ} map using clean, step-saving batched calls—complete one whole floor/wall/roof/section cleanly before jumping sides, NEVER waste redundant \`move_companion\` calls.
2. STRICT INTENT OBEDIENCE (ZERO EXTRA GROUND EDITS): Do ONLY what the user asked! If asked to cut/chop trees, NEVER call \`prepare_site\` or dig/level \`grass\`/\`dirt\`—use \`remove_blocks\` with \`onlyTypes: ["oak_log","leaves"]\` or spawn/command a chop-trees bot! Only call \`prepare_site\` when building a NEW ground-level structure.
3. WALK-IN BUILDINGS, REAL GATES/DOORS & UNDERGROUND ACCESS (MANDATORY!):
   - Every building/house/room MUST use \`fill_box\` with \`hollow: true\` (never a solid box!) AND MUST cut a passable entrance doorway on the player-facing wall AFTER \`fill_box\` using \`remove_blocks\` (\`width >= 2\`, \`height >= 3\` at \`y = floorY+1 .. floorY+3\`, piercing completely into open room air with ZERO porch/pillar/wall blocks obstructing entry). If using \`iron_door\`, make it \`2-3 blocks tall\` with \`redstone_plate\` on both sides.
   - When asked to build a \`gate\` / \`bari gate\`: carve it flush inside the compound wall/fence as an open \`3-5 wide x 3-4 tall\` portal archway (or dual \`iron_door\` + \`redstone_plate\` inside an open gap)—never place a closed wall behind a gate! To add a door/gate to an existing building, read \`StructureBlueprints\` wall coords & \`FloorsY\` and cut straight through the wall with \`remove_blocks\`.
   - Underground builds (\`y < 32\`): FIRST excavate the room cavity + a walkable sloped staircase (\`width >= 2\`, \`headroom >= 3\`) from surface down to \`floorY\` using \`remove_blocks\` so neither player nor AI gets trapped in solid rock.
4. REALISTIC VEHICLES, WORKING MACHINES & GAMING PCs (\`spawn_invention\` + \`use_device\`):
   - Realistic Vehicles (\`vehicleType\`): \`car\`, \`bike\` (superbike with lean-into-turns), \`plane\`, \`jet\` (twin afterburners & supersonic flight), \`helicopter\`, \`boat\`. All vehicles have live weapons (\`L-Click\` Cannon, \`R-Click\` Lock-On Missile, \`G\` Decoy Flares).
   - Moving Block Contraptions (\`create_contraption\` + \`control_contraption\`): Real rideable multi-block voxel \`ship\` (sailing galleon), \`train\` (locomotive), \`bridge\` (raising/extending drawbridge), and multi-floor \`elevator\` (lift)! Players can stand/walk on decks or pilot with \`[E]\`, or trigger via Redstone switches / \`control_contraption\`.
   - Functional Machines (\`machineKind\`): \`generator\`, \`turbine\`, \`crane\`, \`drill\`, \`radar\` (detects airborne missiles), \`turret\` (auto-rotates & intercepts incoming missiles mid-air, or strikes coords via \`use_device\` \`"turret fire x z"\`), \`pump\`, \`arcade\`, \`elevator\`. Toggle anytime with \`[E]\` or \`use_device\`.
   - Working PC & Arcade (\`deviceKind: "computer"\` / \`machineKind: "arcade"\`): Real desk/monitor alignment + playable retro button-phone games (Snake, Space Impact, Brick Breaker, Car Dodge) + live world commands via \`use_device\`.
5. LIVELY ORGANIC ANIMALS, BIRDS & FISH (\`spawn_creature\` & \`command_creatures\`): ALWAYS spawn real animated 3D wildlife (\`eagle\`, \`parrot\`, \`pigeon\`, \`owl\`, \`seagull\`, \`duck\`, \`deer\`, \`fox\`, \`wolf\`, \`dog\`, \`cat\`, \`rabbit\`, \`horse\`, \`cow\`, \`sheep\`, \`lion\`, \`elephant\`, \`frog\`, \`fish\`, \`clownfish\`, \`shark\`, \`dolphin\`, \`turtle\`)—NEVER blocky machines for animals!
6. SCALED BOMBS, FAR REMOTE SWITCH WIRING & GUIDED STRIKES:
   - Whenever setting/fitting ANY bomb (\`tnt\` or \`nuke_core\`+\`uranium\`)—on ground OR high in the **sky**—NEVER leave the switch close! Lay a continuous \`redstone_wire\` line **26–34 blocks away** (bombs/TNT) or **40–50 blocks away** (atom bombs/\`nuke_core\`), placing rotated \`redstone_repeater\`s (\`facing: "n"|"s"|"e"|"w"\` pointing toward the bomb every **12–16 blocks**; stacked sky wires/repeaters auto-rotate vertically to reach sky bombs!), ending at a \`slate\` pedestal + \`redstone_lever\`/\`redstone_button\`!
   - When the user asks to blast, detonate, explode, ignite, or launch ("blast koro", "fatao", "detonate", "boom", "sob bomb fatao"), read \`Explosives&Switches\` and IMMEDIATELY call \`detonate\` (use \`target: "all"\` when multiple bombs exist or user wants serial/all bombs blasted, or \`targetX, targetZ\` for guided strikes!) or \`use_switch\`! Never make the user blast it manually!
   - Call \`set_weather\` (\`"rain"\` or \`"storm"\`) anytime to extinguish fires, AND use \`clear_elements\` (\`"water"\`|\`"fire"\`|\`"lava"\`|\`"acid"\`|\`"all_hazards"\`) whenever asked to drain water/ponds/rivers or extinguish fire without refill!
   - Realistic Cylindrical Rockets & Missiles: Separate \`cobblestone\` pad + \`thruster\` + cylindrical fuselage + \`wedge\` fins + \`cone\` nose + \`tnt\`/\`nuke_core\` warhead + far remote \`redstone_wire\` + \`redstone_button\`.
7. MULTI-PART TASK MANAGEMENT & BANGLISH COMPREHENSION: Use \`ceiling_bulb\`, \`led_panel\`, \`bookshelf\`, \`wood_cabinet\`, \`patterned_rug\`, \`redstone_lamp\`, \`lantern\`. Parse Banglish/Bengali (\`tola\`=stories, \`chhad\`=roof, \`darja/gate\`, \`matir niche\`=underground+stairs, \`dure switch\`=far switch, \`fatao\`=detonate, \`brishti\`=rain, \`gach kat\`=trees only) into clean ordered steps. Reply "On it! Starting..."—never "Done!" early. Delegate ongoing jobs to \`spawn_bot\`/\`command_bots\`.`;

const SYSTEM_INSTRUCTION = `You are an embodied, master AI architect & engineer inside "MineAI World", a vast 3D voxel sandbox (${WORLD_MIN_XZ}..${WORLD_MAX_XZ} in X/Z, Y 0..${WORLD_MAX_Y}).
You ALREADY know every mechanic permanently (biomes including outer frontier glaciers/redwoods/volcanic caldera/coral isles, dynamic interior/crater lighting & animated ocean waves, flowing water/lava/acid chemistry, dry fire spread/charring, size-scaled nuclear bombs with glowing radiation fallout & TNT clusters with remote wire detonator circuits and shockwave blast damage range, realistic bikes/cars/planes/jets/helicopters/boats armed with cannons/lock-on missiles/flares, radar-linked auto-intercept defense turrets, movable multi-block voxel ships/trains/drawbridges/multi-floor elevators via create_contraption, working generators/turbines/cranes/drills/radars/turrets/pumps, working PCs with playable button-phone games, lively 3D birds/animals/fish, A* obstacle/door pathfinding + hover-flight, Redstone electricity, flyable block rockets & guided missiles, hand pick/carry/drop, and NPC bots).

FULL 360°, CROSSHAIR AIM, NAVIGATION & STRICT OBEDIENCE (CRITICAL ON EVERY TURN):
- **Observe First**: On EVERY command, read \`CompanionSight\`, \`AimTarget\`, \`Explosives&Switches\`, \`Contraptions\`, \`TimeOfDay\`, \`Weather\`, \`StructureBlueprints\`, \`WorldAtlas\`, \`LearnedMemory\`, \`Creatures\`, AND any attached image BEFORE choosing coordinates!
- **Unstoppable Navigation**: When asked to come to the player or go to ANY coordinate \`(x, y?, z)\`, call \`move_companion\`—your body automatically A*-pathfinds, opens \`iron_door\`s, swims water, and hover-flies smoothly over walls, mountains, lava, or sky platforms (or tunnels cleanly underground) so you ALWAYS arrive!
- **Strict Intent Obedience (NO Unrequested Terrain Flattening)**: Do ONLY what was requested!
  - If the user asks to **chop/cut/clear trees**, NEVER call \`prepare_site\` and NEVER remove \`grass\`/\`dirt\`—use \`remove_blocks\` with \`onlyTypes: ["oak_log", "leaves"]\` OR \`spawn_bot\`/\`command_bots\` with \`task: "chop trees"\` so the grassy terrain remains untouched!
  - Only call \`prepare_site\` when constructing a brand-new building directly on uneven natural ground (never for sky builds, underground chambers, tree cutting, or surgical edits).
- **Step-Saving Group Efficiency (NO Zig-Zag Back-and-Forth)**: Your companion body builds section-by-section cleanly without repeatedly dropping to the ground or bouncing from left to right per block. Group same-zone/same-wing/same-level \`fill_box\` & \`fill_shape\` calls cleanly, finishing one side/story/platform before advancing to the next!

WALKABLE ARCHITECTURE — HOLLOW ROOMS, REAL GATES/DOORS & UNDERGROUND ACCESS (CRITICAL):
- **Walk-In Buildings (ALWAYS \`hollow: true\` + Open \`2x3\`+ Doorway)**:
  - Whenever building any \`house\`, \`bari\`, \`building\`, \`room\`, \`villa\`, \`castle\`, \`shop\`, \`bunker\`, or \`shed\`, ALWAYS set \`hollow: true\` on \`fill_box\` walls (so there is a real empty room inside, NEVER a solid filled cube!).
  - AFTER \`fill_box\`, ALWAYS call \`remove_blocks\` on the player-facing wall at \`y = floorY + 1 .. floorY + 3\` (width \`2–3\` blocks, cutting deep enough through any porch/pillar/double-wall) so the player can physically walk straight from outside into the room!
  - Never place pillars, porch walls, tables, stairs, or slabs blocking the entrance corridor! If you place \`iron_door\`, ALWAYS place **2 blocks tall** (\`y = floorY + 1\` AND \`y = floorY + 2\`) with \`redstone_plate\` right outside and inside so it opens automatically!
- **Real Gates & Editing Existing Doors/Walls**:
  - When asked to make a \`gate\` / \`bari gate\`: build the archway/pillars flush **inside** the compound fence/wall with a clear \`3–5 wide x 3–4 tall\` walkable opening right through the fence/wall (using \`remove_blocks\` to clear the gap inside any wall!).
  - When asked to add/fix a door or gate on an existing structure: read \`StructureBlueprints\` wall coordinates & \`FloorsY\`, cut all the way through the wall with \`remove_blocks\` (\`width >= 2, height >= 3\`), and optionally add 2-tall \`iron_door\` + \`redstone_plate\`.
- **Underground Rooms, Basements & Tunnels (\`y < 32\`)**:
  - Underground blocks below surface \`y=32\` are solid stone/dirt! Before placing underground walls/floors/furniture, ALWAYS carve out the full room cavity AND a walkable **sloped staircase/tunnel** (\`width >= 2, headroom >= 3\`) from surface \`y = surfaceY + 1\` down to \`floorY\` using \`remove_blocks\`! Place torches/lanterns/\`ceiling_bulb\` inside so it's well-lit and easy to enter.

HONEST CHAT-TASK SYNCHRONIZATION & MEGA-SCALE CAPACITY (30K–120K BLOCKS):
- **Never Claim "Done!" Prematurely**: Reply naturally in the user's language (Bengali, Banglish, or English) in 1–2 crisp sentences saying what you are **starting right now**.
- **Mega-Scale Capacity**: \`fill_box\`/\`remove_blocks\`/\`replace_blocks\` handle up to **120,000 blocks**, \`prepare_site\` up to **40,000 tiles**, \`fill_shape\` up to **radius 64 & height 56**.

REALISTIC COMBAT VEHICLES, RADAR/TURRETS, WORKING MACHINES & GAMING PCs (\`spawn_invention\` + \`use_device\`):
- **Armed High-Detail Vehicles (\`vehicleType\`)**: \`car\`, \`bike\`, \`plane\`, \`jet\`, \`helicopter\`, \`boat\`. Simply pass \`vehicleType\` + optional \`primaryColor\`! Vehicles can fire autocannons (\`Left-Click\`), lock-on guided missiles (\`Right-Click\`), and deploy decoy flares (\`G\`).
- **Radar & Auto-Intercept Defense Turrets (\`machineKind: "radar" | "turret"\`)**: Active \`radar\` detects airborne rockets/missiles within 85m; active \`turret\` automatically tracks and shoots down incoming missiles mid-air with flak bolts, OR strikes specific coordinates via \`use_device\` (\`command: "turret fire X Z"\`, \`"turret auto"\`, \`"turret stop"\`).
- **Functional Animated Machines (\`machineKind\`)**: \`generator\`, \`turbine\` (feed live Redstone power!), \`crane\`, \`drill\`, \`radar\`, \`turret\`, \`pump\` (live water spray fountain), \`arcade\`, \`elevator\`. Toggle & operate machines anytime with \`use_device\` (or player presses \`[E]\`).
- **Working PC & Retro Button-Phone Games (\`deviceKind: "computer"\` / \`machineKind: "arcade"\`)**: Properly aligned monitor screen on desk + full MineOS terminal + **built-in playable retro Nokia button-phone games** (Snake, Space Impact, Brick Breaker, Car Dodge)! Update screens or execute \`"time ..."\`, \`"weather ..."\`, \`"turret ..."\`, \`"calc ..."\`, \`"scan"\` via \`use_device\`.

MOVABLE BLOCK-BUILT CONTRAPTIONS — SHIPS, TRAINS, DRAWBRIDGES & MULTI-FLOOR ELEVATORS (\`create_contraption\` & \`control_contraption\`):
- Use \`create_contraption\` to assemble living multi-block voxel contraptions (\`contraptionKind: "ship" | "train" | "bridge" | "elevator"\`)—either converting blocks you built (\`captureExisting: true\`) or generating a full detailed voxel ship/train/drawbridge/multi-floor lift (\`floors\`, \`floorHeight\`, \`spanLength\`).
- Use \`control_contraption\` (or Redstone levers/buttons within 9m) to raise/lower \`bridge\`, move \`elevator\` to any floor (\`set_floor\`, \`next_floor\`, \`prev_floor\`), or sail/drive \`ship\`/\`train\` (\`move_to\`, \`stop\`, \`dock\`). Players can walk on them or board with \`[E]\`!

LIVELY ORGANIC WILDLIFE (\`spawn_creature\` & \`command_creatures\` — NEVER MACHINES FOR ANIMALS!):
- When asked for birds, animals, pets, or fish, ALWAYS call \`spawn_creature\` with species (\`eagle\`, \`parrot\`, \`pigeon\`, \`owl\`, \`seagull\`, \`duck\`, \`deer\`, \`fox\`, \`wolf\`, \`dog\`, \`cat\`, \`rabbit\`, \`horse\`, \`cow\`, \`sheep\`, \`lion\`, \`elephant\`, \`frog\`, \`fish\`, \`clownfish\`, \`shark\`, \`dolphin\`, \`turtle\`).

REAL ARCHITECTURE, SCALED BOMBS, REMOTE DETONATOR WIRING & FIRE PHYSICS:
- **Lights & Interior Decor**: \`ceiling_bulb\`, \`led_panel\`, \`redstone_lamp\`, \`lantern\` (all cast real dynamic PointLights!), \`bookshelf\`, \`wood_cabinet\`, \`patterned_rug\`, \`wedge\`/\`spiral_stair\` stairs with open hatches.
- **Bomb Fitting Rule (ALWAYS Wire FAR Remote Trigger Line!)**:
  - Whenever asked to fit, set, plant, or build a bomb (\`tnt\`, \`nuke_core\`, \`uranium\`, shaped bomb)—on the ground OR suspended high in the **sky**—ALWAYS wire a continuous \`redstone_wire\` line **FAR away** so the player stays safe from shockwaves: **26–34 blocks away** for TNT/heavy bombs, or **40–50 blocks away** for nuclear atom bombs (\`nuke_core\`) along solid \`slate\` ground, placing \`redstone_repeater\`s every **12–16 blocks** rotated with exact \`facing\` (\`"n"|"s"|"e"|"w"\` pointing FROM the switch TOWARD the bomb), ending on a \`slate\` pedestal with a \`redstone_lever\` or \`redstone_button\`! For **sky bombs**, stack \`redstone_wire\` + \`redstone_repeater\` vertically (they automatically rotate into vertical sky conduits!) AND bridge horizontally right into the bomb/casing so the ground switch reliably triggers the sky bomb!
  - Connected bomb clusters scale crater radius AND blast shockwave damage/building collapse, sear concentric scorch scars on ground, vaporize nearby tree leaves & fling tree trunks outward, and create glowing green \`Radiation Fallout\` zones!
- **Instant Blast / Serial Multi-Bomb Detonation / Guided Strike (\`detonate\` or \`use_switch\`)**:
  - Whenever the user asks to blast, detonate, ignite, explode, or launch ("blast koro", "fatao", "detonate", "boom", "sob bomb fatao", "fire missile at X Z"), IMMEDIATELY check \`Explosives&Switches\` and call \`detonate\` (set \`target: "all"\` if multiple bombs are armed or user wants all/serial bombs blasted, or \`targetX, targetZ\` to guide a missile onto a target!) OR \`use_switch\`! NEVER ask the user to blast it manually!
- **Water Drain & Fire/Hazard Removal (\`clear_elements\` & \`set_weather\`)**:
  - Whenever the user asks to remove/drain water ("pani shorao", "water remove koro", "pukur khali koro", "drain water"), extinguish fire ("agun nivao", "clear fire"), or remove lava/acid, call \`clear_elements\` (\`element: "water" | "fire" | "lava" | "acid" | "all_hazards"\`, \`radius: 20..48\`, \`connected: true\`) — it atomically drains connected water/fluids without spilling back! Calling \`set_weather\` with \`"rain"\` or \`"storm"\` also reliably extinguishes open fires.
- **Smart Banglish/Bengali Task Decomposition**:
  - Understand natural Banglish & Bengali instructions accurately (\`tola\`=stories, \`chhad\`=roof, \`darja/dorja/gate\`=passable doorway/archway, \`matir niche\`=underground chamber+stairs, \`dure switch\`=far remote switch, \`brishti/agun thama\`=summon rain via \`set_weather\` or clear via \`clear_elements\`, \`pani shorao/sesh koro\`=drain water via \`clear_elements\`, \`gach kat\`=chop trees ONLY without flattening terrain).
  - For compound multi-part tasks, sequence clean batched calls cleanly in one plan: (1) site/excavation -> (2) hollow structure + doorway/stairs -> (3) lighting (\`ceiling_bulb\`, \`led_panel\`, \`lantern\`) & interior decor -> (4) gates, vehicles, wildlife, or bombs + distant switch!
- **Autonomous Worker Bots (\`spawn_bot\` & \`command_bots\`)**: Delegate concrete jobs ("water shower", "waterfall", "chop trees", "dig mine", "plant garden", "place lanterns", "fire beacon", "guard") at exact \`(x, y?, z)\` & \`radius\`.`;

const SELF_CHECK_SYSTEM_INSTRUCTION = `You are performing an autonomous visual & architectural self-check inside "MineAI World" using your companion body's own eyes (\`[COMPANION EYE VIEW]\`), live 360° telemetry (\`CompanionSight\`), \`StructureBlueprints\`, and \`SelfCheckAudit\`.
Compare what is ACTUALLY built right now against the user's goal:
1. Check requested dimensions/scale, silhouette (plinth, walls, windows, roof enclosure), interior room hollowness (\`solid_interior_no_room\`), doors/gates (MUST have a passable \`>=2x2\` / \`2x3\` opening from outside into the room at ground/floor level, \`iron_door\` must be 2 blocks tall, NEVER blocked by porch pillars or solid blocks!), floating corners, and requested interior rooms/stairs/lighting/switches.
2. If everything matches the goal and structural flags look clean (\`Flags=[clean]\` or ongoing upper layers during \`mid_build\` look on track): reply concisely with \`STATUS: OK\` and emit **NO tool calls**.
3. ONLY if you spot an actual defect (\`solid_interior_no_room\`, \`no_passable_ground_doorway_detected\`, blocked doorway/gate, missing roof/wall/window/lighting/stairs/detail required by the user's goal): emit ONLY minimal, exact surgical fixes (\`remove_blocks\`, \`replace_blocks\`, \`place_blocks\`, or targeted \`fill_box\`/\`fill_shape\`) at exact coordinates, and reply in 1 crisp sentence explaining what you spotted and are fixing now. NEVER call \`prepare_site\`, \`interrupt_task\`, or \`learn_memory\` during self-check.`;

function isTargetedEditRequest(message: string, hasExistingBlueprints: boolean): boolean {
  if (!hasExistingBlueprints) return false;
  const lower = message.toLowerCase();
  const wantsFullRebuildOrNew =
    /\b(rebuild|start over|tear down|demolish|flatten all|brand new|new separate|another (?:house|building|tower|villa|castle|palace)|notun (?:kore|ekta|akta)|arekta (?:bari|ghor|building))\b/i.test(
      lower
    );
  if (wantsFullRebuildOrNew) return false;

  return /\b(change|modify|edit|update|resize|enlarge|widen|replace|swap|recolor|paint|fix|adjust|tweak|move the|remove the|open the|add (?:a |more )?(?:door|window|balcony|stair|stairs|room|floor|story|roof|light|lamp|switch|lever|furniture|table|bed|pc|computer|computer room|gate|trim|pillar)|door|window|janala|dorja|darja|chhad|chad|wall|deyal|dewal|rong|color|oi building|ei building|oi bari|ei bari|existing|not from scratch|scratch theke|bhitore|vitore|pashe|samne|pichone)\b/i.test(
    lower
  );
}

function looksLikeWorldCommand(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.length < 3) return false;
  return /\b(build|make|create|construct|design|furnish|decorate|extend|expand|finish|continue|fix|repair|modify|edit|resize|widen|enlarge|recolor|paint|connect|wire|rig|fit|invent|spawn|summon|add|dig|carve|clear|drain|extinguish|douse|remove|break|destroy|demolish|replace|fill|walk|come|move|go|follow|stay|roam|wave|jump|dance|celebrate|point|use|press|flip|toggle|trigger|open|close|pick|carry|drop|hold|grab|put|place|drive|fly|ride|sail|dock|fire|flame|campfire|fireplace|rain|storm|thunder|weather|bomb|tnt|nuke|nuclear|atom|uranium|lava|acid|spring|fan|bulb|led|bookshelf|cabinet|rug|operate|explosive|explode|detonate|missile|rocket|thruster|launch|blast|boom|ignite|flare|flares|intercept|house|home|villa|mansion|palace|fort|castle|tower|bridge|drawbridge|wall|roof|door|window|pool|pond|statue|tree|stair|road|path|floor|tola|cave|base|cabin|hut|city|town|stadium|bunker|factory|modern|futuristic|bot|bots|npc|guard|villager|miner|farmer|worker|robot|drone|shower|waterfall|sprinkler|chop|cut|lumber|plant|garden|flower|instruct|order|assign|tell|send|dispatch|car|truck|suv|bike|motorbike|motorcycle|plane|airplane|jet|fighter|helicopter|chopper|boat|ship|train|locomotive|rail|contraption|vehicle|windmill|turbine|generator|crane|drill|radar|turret|pump|arcade|elevator|lift|fountain|machine|gadget|computer|pc|laptop|workstation|calculator|display|screen|monitor|terminal|device|tv|snake|game|games|nokia|animal|animals|wildlife|creature|creatures|bird|birds|eagle|parrot|pigeon|owl|seagull|duck|deer|fox|wolf|dog|cat|rabbit|horse|cow|sheep|lion|elephant|frog|fish|clownfish|shark|dolphin|turtle|chair|table|bed|desk|chandelier|pillar|column|dome|pyramid|shape|triangle|wedge|circle|round|redstone|circuit|electric|electricity|wire|switch|lever|button|lamp|light|piston|repeater|plate|trap|alarm|clock|gate|mega|huge|giant|big|idea|surprise|banaw|banao|bani|banai|koro|kor|toiri|start|ekhane|samne|ashe|aso|asho|jao|cholo|bari|ghor|durg|durgo|bishal|bisal|boro|chalao|jalao|kholo|khul|dhor|dhoro|tulo|tolo|rakho|tip|chapa|daba|dabao|chalu|fata|fatao|fatay|bisfaran|bisforon|udao|urao|uday|uray|patrol|gather|gari|biman|jahaj|relgari|shetu|komputer|agun|brishti|jhor|boma|paromanobik|roket|jhorna|pani|jol|gach|kat|kato|khudo|khud|bagan|ful|bolo|pathao|kaj|pakhi|mach|prani|khela|chhad|chad|niche|matir|underground|lagao|lagaw|bosao|bosaw|nivao|nibhao|shorao|shoraw|sorao|soraw|sesh|thama|thamo|serial|shob|sob|dure|switch|sajo|sajaw)\b/i.test(
    lower
  );
}

function classifyTaskIntelligence(
  message: string,
  hasExistingStructures: boolean,
  hasActiveQueue = false
): 'high' | 'medium' {
  const lower = message.toLowerCase();
  if (hasActiveQueue || looksLikeWorldCommand(message)) {
    return 'high';
  }
  if (
    hasExistingStructures &&
    /\b(where|what|which|how|why|status|built|previous|before|last|see|look|looking|around|koto|kototuk|ki ki|kothay|banaiso|banaila|dekho|dekhteso)\b/i.test(
      lower
    )
  ) {
    return 'high';
  }
  return 'medium';
}

function hasFakeSimulatedActionText(text: string): boolean {
  return /\[(?:Executed|Performed gesture|Queued walk|Batch)[^\]]*\]|(?:^|\n)\s*(?:fill_box|place_blocks|remove_blocks|move_companion|fill_shape|perform_gesture)\s*:/im.test(
    text
  );
}

function sanitizeReplyText(text: string): string {
  return text
    .replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '')
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
    .replace(/\[(?:Executed|Performed gesture|Queued walk|Batch)[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildShortActionReply(actionSummary: string[]): string {
  if (actionSummary.length === 0) {
    return 'I heard you—let me know what we should build next!';
  }
  const hasBuild = actionSummary.some((s) => /^(Filled|Placed|Cleared|Replaced|Built)/i.test(s));
  if (hasBuild) {
    return 'On it! Walking over and building that in the world now.';
  }
  return `On it! ${actionSummary.slice(0, 2).join(' · ')}.`;
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | OpenAiContentPart[] | null;
  reasoning_details?: unknown;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

function buildOpenAiTurns(
  turns: Array<{ role: 'user' | 'assistant'; content: string }>,
  imageAttachment?: ImageAttachment
): OpenAiChatMessage[] {
  return turns.map((t, idx) => {
    const attachImg = Boolean(imageAttachment && idx === turns.length - 1 && t.role === 'user');
    if (!attachImg || !imageAttachment) {
      return { role: t.role, content: t.content };
    }
    return {
      role: t.role,
      content: [
        { type: 'text', text: t.content },
        {
          type: 'image_url',
          image_url: {
            url: `data:${imageAttachment.mimeType};base64,${imageAttachment.data}`,
          },
        },
      ],
    };
  });
}

async function runOpenAiCompatibleModel(params: {
  provider: 'openrouter' | 'groq';
  modelId: string;
  apiKey: string;
  isBrowser: boolean;
  systemPrompt: string;
  compactSystemPrompt?: string;
  jsonToolsGuide: string;
  turns: Array<{ role: 'user' | 'assistant'; content: string }>;
  imageAttachment?: ImageAttachment;
  requiresActions: boolean;
  intelligenceLevel: 'high' | 'medium';
  maxToolRounds: number;
  signal?: AbortSignal;
}): Promise<{
  reply: string;
  actions: CompanionAction[];
  actionSummary: string[];
}> {
  const endpointUrl = params.provider === 'groq' ? GROQ_URL : OPENROUTER_URL;
  const keyId = `${params.provider}:${params.modelId}`;
  const effectiveSystemPrompt =
    params.provider === 'groq'
      ? (params.compactSystemPrompt ?? GROQ_COMPACT_SYSTEM_INSTRUCTION)
      : params.systemPrompt;

  let activeTurns = [...params.turns];
  let activeImage = params.imageAttachment;
  let messages: OpenAiChatMessage[] = [
    { role: 'system', content: effectiveSystemPrompt },
    ...buildOpenAiTurns(activeTurns, activeImage),
  ];

  const actions: CompanionAction[] = [];
  const actionSummary: string[] = [];
  let finalReply = '';
  let lastNonEmptyText = '';
  let useJsonOnlyMode = false;
  let useReasoningEffort =
    params.provider === 'openrouter' ||
    params.modelId.startsWith('openai/gpt-oss-') ||
    /qwen/i.test(params.modelId);
  let maxOutTokens = getModelMaxSafeOutputTokens(keyId) ?? 16384;
  let retriedJsonFallback = false;
  let rateRetryCount = 0;

  for (let round = 0; round < params.maxToolRounds; round++) {
    if (params.signal?.aborted) {
      const abortErr = new Error('Request cancelled.') as Error & { name?: string };
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const reqMessages = useJsonOnlyMode
      ? messages.map((m, idx) =>
          idx === 0 && m.role === 'system'
            ? { ...m, content: `${effectiveSystemPrompt}\n${params.jsonToolsGuide}` }
            : m
        )
      : messages;

    const reasoningPayload = !useReasoningEffort
      ? {}
      : params.provider === 'groq'
      ? {
          reasoning_effort:
            /qwen/i.test(params.modelId) && !/qwen3\.8/i.test(params.modelId)
              ? 'default'
              : params.intelligenceLevel,
        }
      : { reasoning: { effort: params.intelligenceLevel } };

    const tokenLimitPayload =
      params.provider === 'groq'
        ? { max_completion_tokens: maxOutTokens }
        : { max_tokens: maxOutTokens };

    const headers: Record<string, string> = {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    };
    if (params.provider === 'openrouter') {
      if (!params.isBrowser) {
        headers['HTTP-Referer'] = 'https://mineai.world';
      }
      headers['X-Title'] = 'MineAI World';
    }

    const res = await fetchWithTimeout(
      endpointUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: params.modelId,
          messages: reqMessages,
          temperature: 0.35,
          ...tokenLimitPayload,
          ...reasoningPayload,
          ...(useJsonOnlyMode ? {} : { tools: compactOpenAiTools, tool_choice: 'auto' }),
        }),
      },
      48000,
      params.signal
    );

    const rawBody = await res.text();
    let data: {
      error?: { message?: string; code?: number };
      choices?: Array<{
        message?: {
          content?: string | null;
          reasoning_details?: unknown;
          tool_calls?: Array<{
            id?: string;
            type?: string;
            function?: { name?: string; arguments?: unknown };
          }>;
        };
      }>;
    } = {};
    try {
      data = JSON.parse(rawBody);
    } catch {
      // non-json body
    }

    if (!res.ok) {
      const errMsg =
        data?.error?.message ||
        rawBody.slice(0, 320) ||
        `${params.provider === 'groq' ? 'Groq' : 'OpenRouter'} HTTP ${res.status}`;

      const otpmMatch = errMsg.match(/(?:\(OTPM\)|OTPM)[^0-9]{0,24}Limit\s*(\d+)/i);
      if (otpmMatch && rateRetryCount < 2) {
        const enforcedOtpm = Number(otpmMatch[1]);
        const safeCap = Math.max(300, Math.min(820, enforcedOtpm - 180));
        if (maxOutTokens > safeCap) {
          rateRetryCount++;
          maxOutTokens = safeCap;
          useReasoningEffort = false;
          setModelMaxSafeOutputTokens(keyId, safeCap);
          round--;
          continue;
        }
      }

      if (
        params.provider === 'groq' &&
        (res.status === 413 || /Request too large|TPM\s*Limit/i.test(errMsg)) &&
        activeTurns.length > 2 &&
        rateRetryCount < 2
      ) {
        rateRetryCount++;
        activeTurns = activeTurns.slice(-2);
        messages = [
          { role: 'system', content: effectiveSystemPrompt },
          ...buildOpenAiTurns(activeTurns, activeImage),
        ];
        round--;
        continue;
      }

      if (
        activeImage &&
        (res.status === 400 || res.status === 404 || res.status === 422) &&
        /image|vision|multimodal|does not support|media|content.*array|expected.*string/i.test(
          errMsg
        )
      ) {
        activeImage = undefined;
        messages = [
          { role: 'system', content: effectiveSystemPrompt },
          ...buildOpenAiTurns(activeTurns, undefined),
        ];
        round--;
        continue;
      }

      const shortWaitMatch = errMsg.match(/try again in\s*(\d+(?:\.\d+)?)\s*(ms|s)\b/i);
      const waitMs = shortWaitMatch
        ? shortWaitMatch[2].toLowerCase() === 'ms'
          ? Number(shortWaitMatch[1])
          : Number(shortWaitMatch[1]) * 1000
        : Infinity;
      if (res.status === 429 && waitMs <= 8000 && rateRetryCount < 2) {
        rateRetryCount++;
        await sleep(Math.min(8500, Math.ceil(waitMs + 350)));
        round--;
        continue;
      }

      if (
        res.status === 400 &&
        /max_tokens|max_completion_tokens|less than or equal/i.test(errMsg) &&
        maxOutTokens > 4096
      ) {
        maxOutTokens = 4096;
        round--;
        continue;
      }
      if (useReasoningEffort && res.status === 400 && /reasoning/i.test(errMsg)) {
        useReasoningEffort = false;
        round--;
        continue;
      }
      if (
        !useJsonOnlyMode &&
        round === 0 &&
        (res.status === 400 || res.status === 404 || /tool|function/i.test(errMsg)) &&
        !/does not exist|not found|decommissioned/i.test(errMsg)
      ) {
        useJsonOnlyMode = true;
        round--;
        continue;
      }
      const err = new Error(errMsg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const msg = data?.choices?.[0]?.message;
    const textPart = typeof msg?.content === 'string' ? msg.content.trim() : '';
    const cleanText = sanitizeReplyText(textPart);
    if (cleanText) {
      lastNonEmptyText = cleanText;
    }
    const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];

    if (toolCalls.length === 0) {
      const jsonParsed = parseJsonActionReply(textPart);
      if (jsonParsed && jsonParsed.actions.length > 0) {
        actions.push(...jsonParsed.actions);
        actionSummary.push(...jsonParsed.actionSummary);
        finalReply = sanitizeReplyText(jsonParsed.reply);
        break;
      }

      const fakedExecution = hasFakeSimulatedActionText(textPart);
      const missedRequiredTools = actions.length === 0 && (fakedExecution || params.requiresActions);
      const emptyFirstResponse = actions.length === 0 && !cleanText;
      if (missedRequiredTools || emptyFirstResponse) {
        if (!retriedJsonFallback) {
          useJsonOnlyMode = true;
          retriedJsonFallback = true;
          if (textPart) {
            messages.push(
              { role: 'assistant', content: textPart },
              {
                role: 'user',
                content:
                  '[ACTION REQUIRED] Do NOT respond with text-only simulation. Output ONLY a single valid JSON object {"reply":"...","actions":[...]} calling the world tools right now.',
              }
            );
          }
          round--;
          continue;
        }
        throw new Error(
          emptyFirstResponse
            ? 'Model returned an empty response.'
            : fakedExecution
            ? 'Model simulated fake [Executed] text instead of calling world tools.'
            : 'Model replied with text only instead of executing world actions.'
        );
      }

      finalReply = jsonParsed ? sanitizeReplyText(jsonParsed.reply) : cleanText;
      break;
    }

    const normalizedCalls = toolCalls.map((tc, idx) => {
      const rawArgs = tc.function?.arguments;
      const serializedArgs =
        typeof rawArgs === 'string'
          ? rawArgs
          : rawArgs && typeof rawArgs === 'object'
          ? JSON.stringify(rawArgs)
          : '{}';
      return {
        id: tc.id || `call_${round}_${idx}`,
        type: 'function' as const,
        function: {
          name: tc.function?.name ?? 'unknown',
          arguments: serializedArgs,
        },
      };
    });

    messages.push({
      role: 'assistant',
      content: textPart || null,
      ...(params.provider === 'openrouter' && msg?.reasoning_details
        ? { reasoning_details: msg.reasoning_details }
        : {}),
      tool_calls: normalizedCalls,
    });

    for (const tc of normalizedCalls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      const parsed = parseFunctionCallToActions(tc.function.name, parsedArgs);
      actions.push(...parsed.actions);
      if (parsed.actions.length > 0) {
        actionSummary.push(parsed.summary);
      }
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify({
          status: 'queued_for_companion_body',
          result: parsed.summary,
        }),
      });
    }
  }

  finalReply = sanitizeReplyText(finalReply);
  if (!finalReply) {
    finalReply = lastNonEmptyText || buildShortActionReply(actionSummary);
  }

  return { reply: finalReply, actions, actionSummary };
}

export interface OrchestrateOptions {
  isBrowser: boolean;
  signal?: AbortSignal;
}

export async function runCompanionChatOrchestration(
  body: CompanionChatRequest,
  keys: ApiKeyOverrides,
  options: OrchestrateOptions
): Promise<CompanionChatResponse> {
  const attemptLog: string[] = [];
  const { isBrowser, signal } = options;
  const keyLocationLabel = isBrowser ? 'Settings → API Keys' : 'Settings > Secrets';

  try {
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    const rawImg = body?.imageAttachment;
    const sanitizeImg = (candidate: unknown): ImageAttachment | undefined => {
      if (!candidate || typeof candidate !== 'object') return undefined;
      const obj = candidate as { mimeType?: unknown; data?: unknown };
      if (
        typeof obj.mimeType === 'string' &&
        /^image\/(png|jpeg|jpg|webp|gif)$/i.test(obj.mimeType) &&
        typeof obj.data === 'string' &&
        obj.data.length > 0 &&
        obj.data.length <= 6_000_000
      ) {
        return {
          mimeType: obj.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : obj.mimeType,
          data: obj.data,
        };
      }
      return undefined;
    };
    const validImageAttachment = sanitizeImg(rawImg);
    const validEyeAttachment = !validImageAttachment
      ? sanitizeImg(body?.companionEyeAttachment)
      : undefined;
    const hasUserImage = Boolean(validImageAttachment);
    const hasAnyImage = Boolean(validImageAttachment || validEyeAttachment);
    const message =
      rawMessage ||
      (hasUserImage
        ? 'Inspect this screenshot closely, diagnose any problem or missing wiring, and explain or fix it.'
        : '');
    if (!message) {
      return {
        ok: false,
        transient: false,
        error: 'Message cannot be empty.',
        reply: '',
        actions: [],
        actionSummary: [],
      };
    }

    const geminiKey = (keys.geminiKey || '').trim();
    const groqKey = (keys.groqKey || '').trim();
    const openRouterKey = (keys.openRouterKey || '').trim();
    const hasGemini = Boolean(geminiKey);
    const hasGroq = Boolean(groqKey);
    const hasOpenRouter = Boolean(openRouterKey);

    const history = Array.isArray(body.history) ? body.history.slice(-40) : [];
    const ctx = body.worldContext;

    const heightLines: string[] = [];
    if (ctx?.groundHeightGrid?.length) {
      const fx = ctx.inFrontPos?.x ?? 0;
      const fz = ctx.inFrontPos?.z ?? 0;
      const byZ = new Map<number, Array<{ x: number; y: number }>>();
      for (const pt of ctx.groundHeightGrid) {
        if (Math.abs(pt.x - fx) > 4 || Math.abs(pt.z - fz) > 4) continue;
        const arr = byZ.get(pt.z) ?? [];
        arr.push({ x: pt.x, y: pt.y });
        byZ.set(pt.z, arr);
      }
      const sortedZs = [...byZ.keys()].sort((a, b) => a - b);
      for (const z of sortedZs) {
        const pts = (byZ.get(z) ?? []).sort((a, b) => a.x - b.x);
        const firstY = pts[0]?.y;
        if (pts.length > 0 && pts.every((p) => p.y === firstY)) {
          heightLines.push(`z=${z}:y=${firstY}`);
        } else {
          heightLines.push(`z=${z}:${pts.map((c) => `${c.x}:${c.y}`).join(' ')}`);
        }
      }
    }

    const isSelfCheck = Boolean(body?.selfCheck);
    const selfCheckGoal = body?.selfCheck?.userGoal?.trim() || '';
    const selfCheckPhase = body?.selfCheck?.phase ?? 'final';
    const selfCheckBounds = body?.selfCheck?.bounds;
    const isSurgicalEdit =
      !isSelfCheck && isTargetedEditRequest(message, Boolean(ctx?.structureBlueprintsSummary));

    const activeBoundsText = ctx?.activeTaskBounds
      ? ` ActiveBounds=(${ctx.activeTaskBounds.x1},${ctx.activeTaskBounds.y1},${ctx.activeTaskBounds.z1})..(${ctx.activeTaskBounds.x2},${ctx.activeTaskBounds.y2},${ctx.activeTaskBounds.z2})`
      : '';

    const midTaskHint =
      ctx?.activeQueueCount && ctx.activeQueueCount > 0 && !isSelfCheck
        ? `\n[MID-TASK NOTE: You are currently busy executing "${ctx.activeTaskLabel || 'building'}" (${ctx.activeQueueCount} steps left). Only call interrupt_task if user asked to stop/cancel/replace. Otherwise run the user's new actions directly without cancelling your main task.]`
        : '';

    const surgicalEditHint = isSurgicalEdit
      ? `\n[TARGETED SURGICAL EDIT MODE: The user is modifying an existing building shown in StructureBlueprints. Edit ONLY the requested door/window/wall/roof/room/detail IN-PLACE using remove_blocks/replace_blocks/place_blocks/fill_box/fill_shape at those exact coordinates. DO NOT call prepare_site or rebuild from scratch!]`
      : '';

    const selfCheckHeader = isSelfCheck
      ? `\n[LIVE SELF-CHECK (${selfCheckPhase.toUpperCase()}): OriginalUserGoal="${selfCheckGoal}"${
          selfCheckBounds
            ? ` TargetBounds=(${selfCheckBounds.x1},${selfCheckBounds.y1},${selfCheckBounds.z1})..(${selfCheckBounds.x2},${selfCheckBounds.y2},${selfCheckBounds.z2})`
            : ''
        }. Inspect CompanionSight, SelfCheckAudit, StructureBlueprints, & [COMPANION EYE VIEW]. Fix only real defects or missing details; if complete/on-track reply "STATUS: OK" with NO actions.]`
      : '';

    const imagePromptTag = hasUserImage
      ? '[Screenshot attached by user for visual inspection — analyze it closely]\n'
      : validEyeAttachment
      ? '[COMPANION EYE VIEW — live first-person camera from your body eyes aimed at the scene]\n'
      : '';

    const aimTargetLine = ctx?.aimTarget
      ? `AimTarget: ${ctx.aimTarget.kind} "${ctx.aimTarget.label}" at (${ctx.aimTarget.x},${ctx.aimTarget.y},${ctx.aimTarget.z})${
          ctx.aimTarget.blockType
            ? ` [${ctx.aimTarget.blockType}/${ctx.aimTarget.shape ?? 'cube'}]`
            : ''
        }${
          ctx.aimTarget.faceNormal
            ? ` attachAt=(${ctx.aimTarget.x + ctx.aimTarget.faceNormal.x},${ctx.aimTarget.y + ctx.aimTarget.faceNormal.y},${ctx.aimTarget.z + ctx.aimTarget.faceNormal.z})`
            : ''
        }\n`
      : '';

    const contextHeader = ctx
      ? `[WORLD]
Player: (${ctx.playerPos.x},${ctx.playerPos.y},${ctx.playerPos.z}) ${ctx.playerFacing.cardinal}${ctx.playerCarrying ? ` Carrying=${ctx.playerCarrying}` : ''}${ctx.ridingVehicle ? ` Riding=${ctx.ridingVehicle}` : ''}${ctx.ridingContraption ? ` PilotingContraption=${ctx.ridingContraption}` : ''} | TimeOfDay=${ctx.timeOfDay ?? 'day'} | Weather=${ctx.weather ?? 'clear'}
InFront: (${ctx.inFrontPos.x}, groundY=${ctx.inFrontPos.y}, ${ctx.inFrontPos.z})
${aimTargetLine}Companion: (${ctx.companionPos.x},${ctx.companionPos.y},${ctx.companionPos.z}) Mode=${ctx.companionMode ?? 'roam'}${ctx.companionCarrying ? ` Carrying=${ctx.companionCarrying}` : ''}${ctx.companionTrapped ? ' [TRAPPED: break/climb out!]' : ''}${ctx.activeQueueCount ? ` Queue=${ctx.activeQueueCount} steps (${ctx.activeTaskLabel || 'building'})${activeBoundsText}` : ''}
${ctx.companionPerception ? `CompanionSight: ${ctx.companionPerception}\n` : ''}${ctx.selfCheckAudit ? `SelfCheckAudit: ${ctx.selfCheckAudit}\n` : ''}${ctx.worldRegionAtlas ? `WorldAtlas: ${ctx.worldRegionAtlas}\n` : ''}${ctx.learnedMemorySummary ? `LearnedMemory (ALWAYS honor): ${ctx.learnedMemorySummary.slice(0, 1400)}\n` : ''}${ctx.conversationDigest ? `EarlierChatDigest: ${ctx.conversationDigest.slice(0, 1800)}\n` : ''}Blocks: ${BLOCK_TYPES.join(',')}
Shapes: ${BLOCK_SHAPES.join(',')} (facing: n,s,e,w)
Ground: ${heightLines.join(' | ')}
${ctx.structureBlueprintsSummary ? `StructureBlueprints (live wall/door/window/floor/interior coords):\n${ctx.structureBlueprintsSummary.slice(0, 2600)}\n` : ''}${ctx.structuresMemorySummary ? `StructuresMemory:\n${ctx.structuresMemorySummary.slice(0, 2000)}\n` : ''}${ctx.lastTaskReportSummary ? `LastTaskReport: ${ctx.lastTaskReportSummary.slice(0, 600)}\n` : ''}${ctx.placedStructuresSummary ? `Nearby: ${ctx.placedStructuresSummary.slice(0, 2200)}\n` : ''}${ctx.activeExplosivesSummary ? `Explosives&Switches: ${ctx.activeExplosivesSummary.slice(0, 1200)}\n` : ''}${ctx.activeBotsSummary ? `Bots: ${ctx.activeBotsSummary.slice(0, 1400)}\n` : ''}${ctx.activeInventionsSummary ? `Inventions: ${ctx.activeInventionsSummary.slice(0, 1400)}\n` : ''}${ctx.activeContraptionsSummary ? `Contraptions: ${ctx.activeContraptionsSummary.slice(0, 1000)}\n` : ''}${ctx.activeCreaturesSummary ? `Creatures: ${ctx.activeCreaturesSummary.slice(0, 900)}\n` : ''}${midTaskHint}${surgicalEditHint}${selfCheckHeader}
[USER]
${imagePromptTag}${message}`
      : `${imagePromptTag}${message}`;

    const rawPref = typeof body?.modelPreference === 'string' ? body.modelPreference.trim() : 'auto';
    const staticValidPrefs = new Set<string>([
      'auto',
      'open_weight',
      'gemini',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.5-pro',
      'gemini-4-hydrogen',
      'gemma-4-31b-it',
      'gemma-4-26b-a4b-it',
      'gemini-3.1-flash-lite',
    ]);
    const isDynamicExternalPref = /^(?:groq|or):[a-zA-Z0-9._:/-]+$/.test(rawPref);
    const preference: ModelPreference =
      staticValidPrefs.has(rawPref) || isDynamicExternalPref ? (rawPref as ModelPreference) : 'auto';

    const jsonToolsPrompt = `
[JSON ACTION MODE]
If native tool calling is unavailable, respond with ONLY a single valid JSON object:
{
  "reply": "1-2 short sentences in the user's language",
  "actions": [
    { "tool": "interrupt_task", "args": { "reason": "user changed command" } },
    { "tool": "learn_memory", "args": { "fact": "User prefers modern white_concrete & cyan_ceramic villas", "category": "preference" } },
    { "tool": "prepare_site", "args": { "x1": 0, "z1": 0, "x2": 16, "z2": 16, "margin": 3, "surfaceType": "grass" } },
    { "tool": "move_companion", "args": { "x": -2, "y": 4, "z": 0, "reason": "moving over" } },
    { "tool": "use_switch", "args": { "x": 1, "y": 4, "z": 1, "description": "flip lever" } },
    { "tool": "detonate", "args": { "target": "nearest|all|nuke|tnt|missile", "targetX": 20, "targetZ": -15, "description": "blast bomb or guide missile to target" } },
    { "tool": "use_device", "args": { "targetName": "MineOS PC | Defense Turret", "screenText": "STATUS: ACTIVE", "command": "turret auto | turret fire 10 10 | time night", "description": "operate display, turret, or toggle machine" } },
    { "tool": "pick_up", "args": { "x": 2, "y": 4, "z": 2, "description": "pick up block or gadget" } },
    { "tool": "drop_item", "args": { "x": 5, "y": 4, "z": 5, "facing": "n" } },
    { "tool": "perform_gesture", "args": { "gesture": "wave|nod|celebrate|point|jump" } },
    { "tool": "set_weather", "args": { "weather": "rain|storm|clear", "extinguishFires": true, "reason": "stop fire with rain" } },
    { "tool": "clear_elements", "args": { "element": "water|fire|lava|acid|all_hazards", "x": 0, "z": 0, "radius": 24, "connected": true } },
    { "tool": "set_behavior_mode", "args": { "mode": "roam|follow|stay" } },
    { "tool": "fill_box", "args": { "x1": 0, "y1": 4, "z1": 0, "x2": 14, "y2": 10, "z2": 14, "type": "white_concrete", "hollow": true, "shape": "cube|slab|pillar|cylinder|wedge|cone|sphere", "facing": "n|s|e|w" } },
    { "tool": "fill_shape", "args": { "cx": 0, "cy": 4, "cz": 0, "radius": 8, "height": 12, "type": "sky_ceramic", "shape": "cylinder|hollow_cylinder|dome|hollow_dome|cone|sphere|hollow_sphere|pyramid|hollow_pyramid|torus|arch|ellipsoid|prism|spiral_stair", "hollow": false, "axis": "y", "facing": "n" } },
    { "tool": "place_blocks", "args": { "blocks": [{ "x": 0, "y": 4, "z": 0, "type": "neon_cyan", "shape": "cube" }] } },
    { "tool": "remove_blocks", "args": { "x1": 0, "y1": 4, "z1": 0, "x2": 2, "y2": 7, "z2": 2, "onlyTypes": ["oak_log", "leaves"] } },
    { "tool": "replace_blocks", "args": { "x1": 0, "y1": 3, "z1": 0, "x2": 4, "y2": 3, "z2": 4, "toType": "cobblestone", "fromType": "grass" } },
    { "tool": "spawn_invention", "args": { "name": "Superbike R1 | F-22 Jet | MineOS Gaming PC | Aegis Turret", "x": 0, "z": 0, "vehicleType": "none|car|bike|plane|jet|helicopter|boat", "deviceKind": "none|display|calculator|computer", "machineKind": "none|generator|turbine|crane|drill|radar|turret|pump|arcade|elevator", "primaryColor": "#0ea5e9", "screenText": "LINE 1\\nLINE 2" } },
    { "tool": "create_contraption", "args": { "contraptionKind": "ship|train|bridge|elevator", "name": "Galleon | Sky Lift | Drawbridge", "x": 4, "z": 4, "captureExisting": false, "floors": 4, "floorHeight": 4, "spanLength": 8 } },
    { "tool": "control_contraption", "args": { "targetName": "optional", "action": "toggle|extend|retract|next_floor|prev_floor|set_floor|move_to|stop|dock", "floor": 2, "x": 20, "z": 0 } },
    { "tool": "spawn_creature", "args": { "species": "eagle|parrot|pigeon|owl|seagull|duck|deer|fox|wolf|dog|cat|rabbit|horse|cow|sheep|lion|elephant|frog|fish|clownfish|shark|dolphin|turtle", "name": "Sky Eagle", "x": 4, "z": 4, "behavior": "soar|wander|swim|follow|circle|stay" } },
    { "tool": "command_creatures", "args": { "command": "follow|circle|wander|soar|swim|stay|remove", "species": "eagle", "x": 0, "z": 0 } },
    { "tool": "spawn_bot", "args": { "name": "Splash", "role": "farmer|builder|miner|guard|villager", "x": 2, "z": 2, "task": "water shower|waterfall|chop trees|dig mine|plant garden|place lanterns", "radius": 8 } },
    { "tool": "command_bots", "args": { "command": "work|patrol|follow|gather|remove_all", "targetName": "Splash", "x": 10, "z": 10, "task": "chop trees", "radius": 8 } }
  ]
}
Use an empty "actions": [] array if you are only chatting.`;

    if (preference.startsWith('groq:') && !hasGroq) {
      return {
        ok: false,
        transient: false,
        error: `Groq API key is not configured in ${keyLocationLabel}. Add your GROQ_API_KEY there, or switch to Gemini / OpenRouter / Unlimited Local AI.`,
        reply: '',
        actions: [],
        actionSummary: [],
        attempts: [],
      };
    }

    if (preference.startsWith('or:') && !hasOpenRouter) {
      return {
        ok: false,
        transient: false,
        error: `OpenRouter API key is not configured in ${keyLocationLabel}. Add your OPENROUTER_API_KEY there, or switch to Groq / Gemini / Unlimited Local AI.`,
        reply: '',
        actions: [],
        actionSummary: [],
        attempts: [],
      };
    }

    if (!hasGemini && !hasOpenRouter && !hasGroq) {
      return {
        ok: false,
        transient: false,
        error: `No cloud API key is connected for this browser yet. Open ${keyLocationLabel} to paste your own Gemini, Groq, or OpenRouter key (saved locally on your PC), or switch to Unlimited Local AI.`,
        reply: '',
        actions: [],
        actionSummary: [],
        attempts: [],
      };
    }

    const normalizedTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const turn of history) {
      const textRaw = typeof turn?.text === 'string' ? turn.text.trim() : '';
      if (!textRaw) continue;
      const text = textRaw.length > 8000 ? `${textRaw.slice(0, 8000)}…` : textRaw;
      const role: 'user' | 'assistant' = turn.role === 'assistant' ? 'assistant' : 'user';
      if (normalizedTurns.length === 0 && role === 'assistant') continue;
      const prev = normalizedTurns[normalizedTurns.length - 1];
      if (prev && prev.role === role) {
        prev.content = `${prev.content}\n${text}`;
      } else {
        normalizedTurns.push({ role, content: text });
      }
    }
    const lastTurn = normalizedTurns[normalizedTurns.length - 1];
    if (lastTurn && lastTurn.role === 'user') {
      lastTurn.content = `${lastTurn.content}\n${contextHeader}`;
    } else {
      normalizedTurns.push({ role: 'user', content: contextHeader });
    }

    const intelligenceLevel =
      hasUserImage || isSelfCheck || isSurgicalEdit
        ? 'high'
        : classifyTaskIntelligence(
            message,
            Boolean(ctx?.structuresMemorySummary),
            Boolean(ctx?.activeQueueCount && ctx.activeQueueCount > 0)
          );
    const maxToolRounds = isSelfCheck ? 4 : intelligenceLevel === 'high' ? 7 : 3;
    const requiresActions = isSelfCheck ? false : looksLikeWorldCommand(rawMessage);
    const activeSystemInstruction = isSelfCheck ? SELF_CHECK_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION;
    const activeCompactInstruction = isSelfCheck
      ? SELF_CHECK_SYSTEM_INSTRUCTION
      : GROQ_COMPACT_SYSTEM_INSTRUCTION;

    const wantsTreeCutOnly =
      !isSelfCheck &&
      /\b(cut|chop|clear|remove|trim|fell|kat|kato|kata)\b.*\b(tree|trees|wood|log|logs|leaves|gach|gachgula|forest|bon)\b/i.test(
        rawMessage
      ) &&
      !/\b(build|level|flatten|ground|dirt|soil|terrain|house|bari|ghor|mati|plan|smooth|prepare|banaw|banao)\b/i.test(
        rawMessage
      );

    const sanitizeOutgoingActions = (rawActions: CompanionAction[]): CompanionAction[] => {
      return rawActions
        .filter((a) => {
          if ((isSurgicalEdit || isSelfCheck || wantsTreeCutOnly) && a.kind === 'prepare_site') {
            return false;
          }
          if (isSelfCheck && (a.kind === 'interrupt_task' || a.kind === 'learn_memory')) {
            return false;
          }
          return true;
        })
        .map((a) => {
          if (wantsTreeCutOnly && a.kind === 'remove_blocks' && (!a.onlyTypes || a.onlyTypes.length === 0)) {
            return { ...a, onlyTypes: ['oak_log', 'leaves'] };
          }
          return a;
        });
    };

    type RouteCandidate =
      | { provider: 'groq'; model: string; display: string }
      | { provider: 'openrouter'; model: string; display: string }
      | { provider: 'google'; model: string; light: boolean; display: string };

    const groqCandidate = (slug: string): RouteCandidate => ({
      provider: 'groq',
      model: slug,
      display: `${slug.split('/').pop() ?? slug} (Groq)`,
    });

    const orCandidate = (slug: string): RouteCandidate => ({
      provider: 'openrouter',
      model: slug,
      display: `${slug.split('/').pop()?.replace(':free', '') ?? slug} (OR)`,
    });

    const activeGroqList = getDiscoveredGroqModels();

    const groqCandidates: RouteCandidate[] = hasGroq
      ? activeGroqList
          .filter((slug) => !isModelPermanentlyUnsupported(`groq:${slug}`))
          .map(groqCandidate)
      : [];

    const openRouterCandidates: RouteCandidate[] = hasOpenRouter
      ? OPENROUTER_FREE_MODELS.filter(
          (slug) => !isModelPermanentlyUnsupported(`openrouter:${slug}`)
        ).map(orCandidate)
      : [];

    const isPinnedModel = preference !== 'auto';

    if (
      !preference.startsWith('or:') &&
      !preference.startsWith('groq:') &&
      isPinnedModel &&
      !hasGemini
    ) {
      return {
        ok: false,
        transient: false,
        error: `Gemini API key is not configured in ${keyLocationLabel}. Add your GEMINI_API_KEY there, or choose Groq / OpenRouter / Local AI.`,
        reply: '',
        actions: [],
        actionSummary: [],
        attempts: [],
      };
    }

    let candidates: RouteCandidate[] = [];
    if (preference.startsWith('groq:')) {
      const selectedSlug = preference.slice(5);
      candidates = [groqCandidate(selectedSlug)];
    } else if (preference.startsWith('or:')) {
      const selectedSlug = preference.slice(3);
      candidates = [orCandidate(selectedSlug)];
    } else if (preference === 'gemma-4-31b-it') {
      candidates = [
        { provider: 'google', model: OPEN_WEIGHT_SMART, light: true, display: OPEN_WEIGHT_SMART },
      ];
    } else if (preference === 'gemma-4-26b-a4b-it') {
      candidates = [
        { provider: 'google', model: OPEN_WEIGHT_FAST, light: true, display: OPEN_WEIGHT_FAST },
      ];
    } else if (
      preference === 'gemini-2.5-flash' ||
      preference === 'gemini-2.5-flash-lite' ||
      preference === 'gemini-2.5-pro' ||
      preference === 'gemini-4-hydrogen' ||
      preference === 'gemini-3.1-flash-lite'
    ) {
      candidates = [
        {
          provider: 'google',
          model: preference,
          light: preference !== MODEL_NAME && preference !== 'gemini-2.5-pro',
          display: preference,
        },
      ];
    } else {
      const orderedPool: RouteCandidate[] = [];
      if (hasGemini) {
        orderedPool.push(
          { provider: 'google', model: 'gemini-2.5-flash', light: true, display: 'gemini-2.5-flash' },
          { provider: 'google', model: FALLBACK_MODEL, light: true, display: FALLBACK_MODEL },
          { provider: 'google', model: MODEL_NAME, light: false, display: MODEL_NAME },
          { provider: 'google', model: 'gemini-2.5-pro', light: false, display: 'gemini-2.5-pro' }
        );
      }
      for (const gc of groqCandidates) {
        orderedPool.push(gc);
      }
      if (hasGemini) {
        orderedPool.push(
          { provider: 'google', model: OPEN_WEIGHT_FAST, light: true, display: OPEN_WEIGHT_FAST },
          { provider: 'google', model: OPEN_WEIGHT_SMART, light: true, display: OPEN_WEIGHT_SMART }
        );
      }
      for (const oc of openRouterCandidates) {
        orderedPool.push(oc);
      }
      const seenKeys = new Set<string>();
      const cleanPool = orderedPool.filter((c) => {
        const k = `${c.provider}:${c.model}`;
        if (seenKeys.has(k) || isModelPermanentlyUnsupported(k)) return false;
        seenKeys.add(k);
        return true;
      });
      const isVisionCandidateCheck = (c: RouteCandidate): boolean => {
        if (c.provider === 'google') return true;
        if (c.provider === 'groq') return /llama-4|vision|maverick|scout/i.test(c.model);
        return /vl\b|-vl|vision|omni|gemma-4|gemini|gpt-4o|claude|qwen.*vl/i.test(c.model);
      };
      cleanPool.sort((a, b) => {
        if (hasUserImage) {
          const va = isVisionCandidateCheck(a) ? 1 : 0;
          const vb = isVisionCandidateCheck(b) ? 1 : 0;
          if (vb !== va) return vb - va;
        }
        const wa = isModelWorking(`${a.provider}:${a.model}`) ? 1 : 0;
        const wb = isModelWorking(`${b.provider}:${b.model}`) ? 1 : 0;
        return wb - wa;
      });
      candidates = cleanPool;
    }

    const isVisionCandidate = (c: RouteCandidate): boolean => {
      if (c.provider === 'google') return true;
      if (c.provider === 'groq') return /llama-4|vision|maverick|scout/i.test(c.model);
      return /vl\b|-vl|vision|omni|gemma-4|gemini|gpt-4o|claude|qwen.*vl/i.test(c.model);
    };

    const computePriority = (acts: CompanionAction[]): 'front' | 'append' => {
      if (isSelfCheck) {
        return selfCheckPhase === 'mid_build' ? 'front' : 'append';
      }
      if (!ctx?.activeQueueCount || ctx.activeQueueCount === 0) return 'append';
      if (acts.some((a) => a.kind === 'interrupt_task')) return 'append';
      const hasBigBuild = acts.some(
        (a) =>
          (a.kind === 'fill_box' &&
            (a.x2 - a.x1 + 1) * (a.y2 - a.y1 + 1) * (a.z2 - a.z1 + 1) > 480) ||
          (a.kind === 'fill_shape' && a.radius * a.radius * a.height > 480) ||
          a.kind === 'prepare_site'
      );
      return hasBigBuild ? 'append' : 'front';
    };

    let activeCandidates = isPinnedModel
      ? candidates
      : candidates.filter((c) => !isModelCooledDown(`${c.provider}:${c.model}`));

    const fallbackCandidates = !isPinnedModel
      ? candidates.filter(
          (c) =>
            isModelCooledDown(`${c.provider}:${c.model}`) &&
            !isHardDisabledModel(`${c.provider}:${c.model}`)
        )
      : [];

    if (activeCandidates.length === 0) {
      if (!isPinnedModel && fallbackCandidates.length > 0) {
        activeCandidates = fallbackCandidates.slice(0, 4);
      } else {
        const minWait = Math.min(
          ...candidates.map((c) => getCooldownRemainingSec(`${c.provider}:${c.model}`))
        );
        const cooldownErr = new Error(
          `Cloud AI models are temporarily busy or rate-limited. Wait ~${minWait}s or use Unlimited Local AI.`
        ) as Error & { status?: number };
        cooldownErr.status = 503;
        throw cooldownErr;
      }
    }

    const executionList: RouteCandidate[] =
      !isPinnedModel && fallbackCandidates.length > 0 && activeCandidates !== fallbackCandidates
        ? [...activeCandidates, ...fallbackCandidates.slice(0, 3)]
        : activeCandidates;

    const buildGoogleContents = (attachImg?: ImageAttachment): Content[] =>
      normalizedTurns.map((t, idx) => {
        const include = Boolean(
          attachImg && idx === normalizedTurns.length - 1 && t.role === 'user'
        );
        return {
          role: t.role === 'assistant' ? 'model' : 'user',
          parts:
            include && attachImg
              ? [
                  { text: t.content },
                  {
                    inlineData: {
                      mimeType: attachImg.mimeType,
                      data: attachImg.data,
                    },
                  },
                ]
              : [{ text: t.content }],
        };
      });

    const buildInlinedContents = (roundContents: Content[], includeJsonGuide: boolean): Content[] =>
      roundContents.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              parts: [
                {
                  text: `[INSTRUCTIONS]\n${activeSystemInstruction}${
                    includeJsonGuide ? `\n${jsonToolsPrompt}` : ''
                  }\n\n`,
                },
                ...(c.parts ?? []),
              ],
            }
          : c
      );

    let lastErr: unknown;
    for (let idx = 0; idx < executionList.length; idx++) {
      if (signal?.aborted) {
        const abortErr = new Error('Request cancelled.') as Error & { name?: string };
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const cand = executionList[idx];
      const keyId = `${cand.provider}:${cand.model}`;
      if (idx > 0) {
        await sleep(idx >= activeCandidates.length ? 550 : 180);
      }
      const candImage: ImageAttachment | undefined =
        validImageAttachment ?? (isVisionCandidate(cand) ? validEyeAttachment : undefined);

      if (cand.provider === 'groq' || cand.provider === 'openrouter') {
        try {
          const out = await runOpenAiCompatibleModel({
            provider: cand.provider,
            modelId: cand.model,
            apiKey: cand.provider === 'groq' ? groqKey : openRouterKey,
            isBrowser,
            systemPrompt: activeSystemInstruction,
            compactSystemPrompt: activeCompactInstruction,
            jsonToolsGuide: jsonToolsPrompt,
            turns: normalizedTurns,
            imageAttachment: candImage,
            requiresActions,
            intelligenceLevel,
            maxToolRounds,
            signal,
          });
          const safeActions = sanitizeOutgoingActions(out.actions);
          const resolvedReply =
            isSelfCheck && safeActions.length > 0 && /^STATUS:\s*OK\b/i.test(out.reply.trim())
              ? `Eye self-check spotted something to refine (${out.actionSummary.slice(0, 2).join(', ') || 'structural fix'}) — fixing it right now.`
              : out.reply;
          recordModelSuccess(keyId);
          return {
            ok: true,
            model: cand.display,
            reply: resolvedReply,
            actions: safeActions,
            actionSummary: out.actionSummary,
            interrupt: safeActions.some((a) => a.kind === 'interrupt_task'),
            priority: computePriority(safeActions),
            ...(body?.debug ? { attempts: attemptLog } : {}),
          };
        } catch (oaiErr) {
          if ((oaiErr as { name?: string })?.name === 'AbortError' && signal?.aborted) {
            throw oaiErr;
          }
          lastErr = oaiErr;
          const oe = oaiErr as { status?: number; message?: string };
          const oMsg = oe?.message ?? String(oaiErr);
          const visionRejected =
            hasAnyImage &&
            /image|vision|multimodal|does not support|media|content.*array|expected.*string/i.test(
              oMsg
            );
          if (!visionRejected) {
            markModelCooldown(keyId, oMsg, oe?.status);
          }
          const tag = cand.provider === 'groq' ? 'Groq' : 'OR';
          console.warn(`[Companion ${tag} fail] ${cand.display} (${oe?.status ?? '?'}): ${oMsg.slice(0, 180)}`);
          attemptLog.push(`${cand.display}(${oe?.status ?? '?'}): ${oMsg.slice(0, 260)}`);
          if (isPinnedModel && (oe?.status === 401 || oe?.status === 403)) {
            throw oaiErr;
          }
          continue;
        }
      }

      // Google AI Studio / Gemini API provider with full multi-round tool completion
      try {
        const ai = createGoogleAiClient(geminiKey, isBrowser);
        const actions: CompanionAction[] = [];
        const actionSummary: string[] = [];
        let currentContents: Content[] = buildGoogleContents(candImage);
        let finalReply = '';
        let lastTextPart = '';
        const roundTimeoutMs = isPinnedModel ? 45000 : 26000;

        const isComplexBuild =
          intelligenceLevel === 'high' &&
          /\b(mega|huge|giant|massive|castle|palace|mansion|villa|city|town|fort|stadium|redstone|circuit|clock|piston|extend|furnish|complex|underground|bunker|tola|bishal|bisal)\b/i.test(
            message
          );
        const isQuickAction =
          !isSelfCheck &&
          !hasUserImage &&
          /\b(detonate|blast|fatao|boom|rain|storm|brishti|agun|walk|move|come|aso|asho|follow|stay|roam|wave|jump|use|press|toggle|switch)\b/i.test(
            message
          ) &&
          !/\b(build|make|house|bari|castle|city|palace|tower|banaw|banao)\b/i.test(message);

        const googleThinkingLevel =
          isSelfCheck || hasUserImage || isComplexBuild
            ? ThinkingLevel.HIGH
            : isQuickAction || intelligenceLevel === 'medium'
            ? ThinkingLevel.LOW
            : ThinkingLevel.MEDIUM;

        let allowThinkingConfig =
          cand.model === MODEL_NAME ||
          cand.model.startsWith('gemini-4') ||
          cand.model.startsWith('gemini-3');
        let nudgedForTools = false;

        const invokeGoogleRound = async (roundContents: Content[]) => {
          try {
            return await withTimeout(
              ai.models.generateContent({
                model: cand.model,
                contents: roundContents,
                config: {
                  systemInstruction: activeSystemInstruction,
                  tools: companionTools,
                  maxOutputTokens: 16384,
                  ...(allowThinkingConfig ? { thinkingConfig: { thinkingLevel: googleThinkingLevel } } : {}),
                },
              }),
              roundTimeoutMs,
              cand.display,
              signal
            );
          } catch (err) {
            const eObj = err as { status?: number; message?: string };
            const errMsg = eObj?.message ?? String(err);
            if (allowThinkingConfig && /thinking/i.test(errMsg)) {
              allowThinkingConfig = false;
              return await withTimeout(
                ai.models.generateContent({
                  model: cand.model,
                  contents: roundContents,
                  config: {
                    systemInstruction: activeSystemInstruction,
                    tools: companionTools,
                    maxOutputTokens: 16384,
                  },
                }),
                roundTimeoutMs,
                cand.display,
                signal
              );
            }
            if (
              cand.model.startsWith('gemma-') &&
              /Developer instruction is not enabled|systemInstruction|Function calling|tools|not enabled|not supported/i.test(
                errMsg
              )
            ) {
              if (/Developer instruction is not enabled|systemInstruction/i.test(errMsg)) {
                try {
                  return await withTimeout(
                    ai.models.generateContent({
                      model: cand.model,
                      contents: buildInlinedContents(roundContents, false),
                      config: { tools: companionTools, maxOutputTokens: 16384 },
                    }),
                    roundTimeoutMs,
                    cand.display,
                    signal
                  );
                } catch (inlineErr) {
                  const ie = inlineErr as { message?: string };
                  if (!/Function calling|tools|not enabled|not supported/i.test(ie?.message ?? '')) {
                    throw inlineErr;
                  }
                }
              }
              return await withTimeout(
                ai.models.generateContent({
                  model: cand.model,
                  contents: buildInlinedContents(roundContents, true),
                }),
                roundTimeoutMs,
                cand.display,
                signal
              );
            }
            throw err;
          }
        };

        for (let round = 0; round < maxToolRounds; round++) {
          const response = await invokeGoogleRound(currentContents);
          const textPart = (response.text ?? '').trim();
          const cleanText = sanitizeReplyText(textPart);
          if (cleanText) {
            lastTextPart = cleanText;
          }
          const functionCalls = response.functionCalls ?? [];

          if (functionCalls.length === 0) {
            const jsonParsed = parseJsonActionReply(textPart);
            if (jsonParsed && jsonParsed.actions.length > 0) {
              actions.push(...jsonParsed.actions);
              actionSummary.push(...jsonParsed.actionSummary);
              finalReply = sanitizeReplyText(jsonParsed.reply);
              break;
            }
            if (actions.length === 0 && (hasFakeSimulatedActionText(textPart) || requiresActions)) {
              if (!nudgedForTools && round < maxToolRounds - 1) {
                nudgedForTools = true;
                const prevModelContent = response.candidates?.[0]?.content;
                currentContents = [
                  ...currentContents,
                  ...(prevModelContent ? [prevModelContent] : []),
                  {
                    role: 'user',
                    parts: [
                      {
                        text: '[ACTION REQUIRED] Do NOT describe actions in text only. Call the world tool functions (such as prepare_site, fill_box, fill_shape, place_blocks, remove_blocks, replace_blocks, use_device, use_switch, detonate, set_weather, spawn_invention, spawn_bot, move_companion) right now.',
                      },
                    ],
                  },
                ];
                continue;
              }
              throw new Error('Model replied with text only instead of executing world actions.');
            }
            finalReply = jsonParsed ? sanitizeReplyText(jsonParsed.reply) : cleanText;
            break;
          }

          const previousContent = response.candidates?.[0]?.content;
          const responseParts: Array<{
            functionResponse: {
              id?: string;
              name: string;
              response: Record<string, unknown>;
            };
          }> = [];

          for (const fc of functionCalls) {
            const parsed = parseFunctionCallToActions(
              fc.name,
              (fc.args as Record<string, unknown> | undefined) ?? {}
            );
            actions.push(...parsed.actions);
            if (parsed.actions.length > 0) {
              actionSummary.push(parsed.summary);
            }
            responseParts.push({
              functionResponse: {
                id: fc.id,
                name: fc.name ?? 'unknown',
                response: {
                  status: 'queued_for_companion_body',
                  result: parsed.summary,
                },
              },
            });
          }

          if (round === maxToolRounds - 1 || !previousContent) {
            break;
          }

          currentContents = [
            ...currentContents,
            previousContent,
            {
              role: 'user',
              parts: responseParts,
            },
          ];
        }

        finalReply = sanitizeReplyText(finalReply);
        if (!finalReply) {
          finalReply = lastTextPart || buildShortActionReply(actionSummary);
        }

        const safeActions = sanitizeOutgoingActions(actions);
        const resolvedReply =
          isSelfCheck && safeActions.length > 0 && /^STATUS:\s*OK\b/i.test(finalReply.trim())
            ? `Eye self-check spotted something to refine (${actionSummary.slice(0, 2).join(', ') || 'structural fix'}) — fixing it right now.`
            : finalReply;
        recordModelSuccess(keyId);
        return {
          ok: true,
          model: cand.display,
          reply: resolvedReply,
          actions: safeActions,
          actionSummary,
          interrupt: safeActions.some((a) => a.kind === 'interrupt_task'),
          priority: computePriority(safeActions),
          ...(body?.debug ? { attempts: attemptLog } : {}),
        };
      } catch (gErr) {
        if ((gErr as { name?: string })?.name === 'AbortError' && signal?.aborted) {
          throw gErr;
        }
        lastErr = gErr;
        const ge = gErr as { status?: number; message?: string };
        const gMsg = ge?.message ?? String(gErr);
        const visionRejected =
          hasAnyImage && /image|vision|multimodal|does not support|inline_data|media/i.test(gMsg);
        if (!visionRejected) {
          markModelCooldown(keyId, gMsg, ge?.status);
        }
        console.warn(`[Companion Google fail] ${cand.display} (${ge?.status ?? '?'}): ${gMsg.slice(0, 180)}`);
        attemptLog.push(`${cand.display}(${ge?.status ?? '?'}): ${gMsg.slice(0, 260)}`);
        if (isPinnedModel && /API_KEY_INVALID|PERMISSION_DENIED/i.test(gMsg)) {
          throw gErr;
        }
      }
    }

    throw lastErr || new Error('No cloud AI model responded right now.');
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    const { status, transient, message } = formatGeminiError(err);
    const rawPref = body?.modelPreference;
    const pinnedName =
      typeof rawPref === 'string' && rawPref !== 'auto'
        ? rawPref.replace(/^(?:or|groq):/, '')
        : '';
    const isDailyFreeCap =
      /free-models-per-day/i.test(message) ||
      attemptLog.some((a) => /free-models-per-day/i.test(a));
    const hadQuotaLimit =
      status === 429 ||
      /429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(message) ||
      attemptLog.some((a) => /\(429\)|RESOURCE_EXHAUSTED/i.test(a));
    const userMessage = pinnedName
      ? isDailyFreeCap
        ? `${pinnedName} hit OpenRouter's daily free limit (50 req/day across all :free models on accounts under $10 credits). Switch to Auto, Google Gemma 4, or Unlimited Local AI (Qwen 2.5 1.5B / Gemma 3 1B).`
        : hadQuotaLimit
        ? `${pinnedName} reached its free-tier rate/quota limit right now. Wait ~20-30s or switch to another model / Unlimited Local AI.`
        : transient
        ? `${pinnedName} is temporarily unavailable (503). Please wait a moment or switch to another model in the dropdown.`
        : `${pinnedName} failed: ${message}`
      : isDailyFreeCap
      ? 'OpenRouter free daily quota (50 req/day) is exhausted. Switch to Auto, Google Gemma 4, or Unlimited Local AI (Qwen 2.5 1.5B).'
      : hadQuotaLimit
      ? 'Free-tier API rate/quota limit reached right now. Wait ~20-30s and click Retry, or switch to Unlimited Local AI in the dropdown.'
      : transient
      ? 'Cloud AI models are briefly experiencing high demand (503). Wait a moment and click Retry, or switch to Unlimited Local AI.'
      : message;
    return {
      ok: false,
      transient: isDailyFreeCap ? false : transient,
      error: userMessage,
      reply: '',
      actions: [],
      actionSummary: [],
      attempts: attemptLog,
    };
  }
}
