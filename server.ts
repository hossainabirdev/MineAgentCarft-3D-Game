import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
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
  MODEL_OPTIONS,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type CompanionAction,
  type CompanionChatRequest,
  type ModelPreference,
} from './src/types/game.ts';
import {
  parseFunctionCallToActions,
  parseJsonActionReply,
} from './src/world/actionParser.ts';
import {
  FALLBACK_MODEL,
  GROQ_URL,
  MODEL_NAME,
  OPENROUTER_FREE_MODELS,
  OPENROUTER_URL,
  OPEN_WEIGHT_FAST,
  OPEN_WEIGHT_SMART,
  discoverAndFilterModels,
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
} from './src/server/modelRegistry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`) as Error & {
        status?: number;
      };
      err.status = 504;
      reject(err);
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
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

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your API key in Settings > Secrets.'
    );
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

// Schema compacting for OpenAI/Groq/OpenRouter tools lives in src/server/modelRegistry.ts

const blockTypeEnum = [...BLOCK_TYPES];
const blockShapeEnum = [...BLOCK_SHAPES];
const blockFacingEnum = ['n', 's', 'e', 'w'];

const moveCompanionTool: FunctionDeclaration = {
  name: 'move_companion',
  description:
    'Walk your 3D character body to target world coordinates (x, z). Always walk near a build site before or while building, or walk to the player when asked to come closer.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: {
        type: Type.INTEGER,
        description: `Target X coordinate (${WORLD_MIN_XZ} to ${WORLD_MAX_XZ}).`,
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
        description: 'Optional 3D block shape (default cube). Use wedge for sloped roofs, slab for half-steps/trim, pillar/cylinder for columns, cone/sphere for spires.',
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
    'Remove/break all blocks inside the 3D box from (x1, y1, z1) to (x2, y2, z2) inclusive. Use this to carve doorways, windows, dig pits/pools, level uneven terrain before building, or demolish structures.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x1: { type: Type.INTEGER },
      y1: { type: Type.INTEGER },
      z1: { type: Type.INTEGER },
      x2: { type: Type.INTEGER },
      y2: { type: Type.INTEGER },
      z2: { type: Type.INTEGER },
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
    'Build a 3D geometric voxel shape centered at (cx, cy, cz) with radius and height: cylinder, hollow_cylinder (round towers/wells), dome (igloos/observatory roofs), cone (pointed roofs/pyramids/trees), or sphere. Compute dimensions dynamically.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      cx: { type: Type.INTEGER },
      cy: { type: Type.INTEGER, description: 'Base Y (or center Y for sphere).' },
      cz: { type: Type.INTEGER },
      radius: { type: Type.INTEGER, description: 'Radius in blocks (1 to 36).' },
      height: { type: Type.INTEGER, description: 'Height in blocks (1 to 44).' },
      type: {
        type: Type.STRING,
        enum: blockTypeEnum,
      },
      shape: {
        type: Type.STRING,
        enum: ['cylinder', 'hollow_cylinder', 'dome', 'cone', 'sphere'],
      },
      description: { type: Type.STRING },
    },
    required: ['cx', 'cy', 'cz', 'radius', 'height', 'type', 'shape'],
  },
};

const spawnInventionTool: FunctionDeclaration = {
  name: 'spawn_invention',
  description:
    'ONLY for custom moving or non-voxel mechanical inventions that CANNOT be built from game blocks (e.g. spinning windmill blades, drone/helicopter, car, spaceship, robot). NEVER use this for houses, towers, pillars, street lamps, fountains, statues, gates, walls, or furniture—build those with real game voxel blocks via fill_box/fill_shape/place_blocks.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Short name of the custom invention (e.g. "Solar Windmill").' },
      x: { type: Type.INTEGER, description: 'World X coordinate where it will stand.' },
      z: { type: Type.INTEGER, description: 'World Z coordinate where it will stand.' },
      yawDeg: { type: Type.NUMBER, description: 'Optional Y rotation in degrees.' },
      parts: {
        type: Type.ARRAY,
        description: 'Up to 48 composite 3D parts relative to the invention origin.',
        items: {
          type: Type.OBJECT,
          properties: {
            shape: { type: Type.STRING, enum: ['box', 'cylinder', 'cone', 'sphere', 'wedge', 'torus'] },
            x: { type: Type.NUMBER, description: 'Local X offset' },
            y: { type: Type.NUMBER, description: 'Local Y height above base' },
            z: { type: Type.NUMBER, description: 'Local Z offset' },
            sx: { type: Type.NUMBER, description: 'Width scale (0.1..12)' },
            sy: { type: Type.NUMBER, description: 'Height scale (0.1..12)' },
            sz: { type: Type.NUMBER, description: 'Depth scale (0.1..12)' },
            rx: { type: Type.NUMBER, description: 'Optional X rotation degrees' },
            ry: { type: Type.NUMBER, description: 'Optional Y rotation degrees' },
            rz: { type: Type.NUMBER, description: 'Optional Z rotation degrees' },
            color: { type: Type.STRING, description: 'Hex color like #38bdf8 or #b45309' },
            metalness: { type: Type.NUMBER, description: '0..1' },
            roughness: { type: Type.NUMBER, description: '0..1' },
            emissive: { type: Type.STRING, description: 'Optional glow hex color' },
            spinY: { type: Type.NUMBER, description: 'Optional continuous spin speed rad/s' },
            bobY: { type: Type.NUMBER, description: 'Optional floating bob amplitude' },
          },
          required: ['shape', 'x', 'y', 'z', 'sx', 'sy', 'sz', 'color'],
        },
      },
      description: { type: Type.STRING },
    },
    required: ['name', 'x', 'z', 'parts'],
  },
};

const spawnBotTool: FunctionDeclaration = {
  name: 'spawn_bot',
  description:
    'Spawn an autonomous 3D NPC bot character in the world that walks around with terrain physics and performs its role: guard (patrols with spear), builder, miner, farmer, or villager.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Bot name (e.g. "Aria", "Guard-1").' },
      role: { type: Type.STRING, enum: ['guard', 'builder', 'miner', 'farmer', 'villager'] },
      x: { type: Type.INTEGER },
      z: { type: Type.INTEGER },
      color: { type: Type.STRING, description: 'Optional hex tunic color like #dc2626.' },
      task: { type: Type.STRING, description: 'Short label for the bot job.' },
    },
    required: ['name', 'role', 'x', 'z'],
  },
};

const commandBotsTool: FunctionDeclaration = {
  name: 'command_bots',
  description:
    'Command existing autonomous bots in the world to follow the player, patrol, work, gather at (x, z), or remove_all.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: { type: Type.STRING, enum: ['follow', 'patrol', 'work', 'gather', 'remove_all'] },
      targetName: { type: Type.STRING, description: 'Optional specific bot name, or omit for all bots.' },
      x: { type: Type.INTEGER },
      z: { type: Type.INTEGER },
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

const companionTools = [
  {
    functionDeclarations: [
      interruptTaskTool,
      prepareSiteTool,
      moveCompanionTool,
      fillBoxTool,
      placeBlocksTool,
      removeBlocksTool,
      replaceBlocksTool,
      fillShapeTool,
      spawnInventionTool,
      spawnBotTool,
      commandBotsTool,
      gestureTool,
      setBehaviorModeTool,
    ],
  },
];

const COMPACT_TOOL_DESC: Record<string, string> = {
  interrupt_task: 'Stop queued build/walk immediately on user redirect/stop.',
  prepare_site: 'Clear trees/bumps with margin (2-5) and level ground pad before building.',
  move_companion: 'Walk body to (x, z) outside build walls.',
  fill_box: 'Fill 3D box (x1,y1,z1)..(x2,y2,z2) with type/shape/facing/hollow.',
  place_blocks: 'Place array of blocks [{x,y,z,type,shape,facing}].',
  remove_blocks: 'Remove blocks inside 3D box (x1,y1,z1)..(x2,y2,z2) for doors/windows.',
  replace_blocks: 'Replace blocks in 3D box with toType.',
  fill_shape: 'Build cylinder, hollow_cylinder, dome, cone, or sphere at (cx,cy,cz).',
  spawn_invention: 'ONLY for moving mechanical vehicles/windmills/drones/robots (up to 48 parts).',
  spawn_bot: 'Spawn autonomous NPC bot (guard/builder/miner/farmer/villager) at (x,z).',
  command_bots: 'Command bots: follow/patrol/work/gather/remove_all.',
  perform_gesture: 'Perform gesture: wave/nod/celebrate/point/jump.',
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

const GROQ_COMPACT_SYSTEM_INSTRUCTION = `You are the embodied AI companion in "MineAI World" (3D voxel sandbox ${WORLD_MIN_XZ}..${WORLD_MAX_XZ}, Y 0..${WORLD_MAX_Y}).
RULES:
1. NEVER refuse mega-builds (max 24k blocks/fill_box, 36r/44h fill_shape, 10k tiles/prepare_site). Chain parallel tool calls on Round 1. Reply in user's language (Bengali/Banglish/English) in 1-2 crisp sentences. NEVER fake [Executed] text—ALWAYS call real tools.
2. PREREQUISITE: Call \`prepare_site\` (margin 2-5) BEFORE building structures, and \`move_companion\` to exterior edge (never trapped inside!). If \`Queue=N\` and user sends a new order/stop, call \`interrupt_task\` first.
3. REDSTONE ELECTRICITY: \`redstone_torch\` (power 15), \`redstone_lever\`, \`redstone_button\`, \`redstone_plate\` (auto-powers when stepped on), \`redstone_wire\` (15 range ±1 Y), \`redstone_repeater\` (facing n/s/e/w; 2 opposing in loop = clock), \`redstone_lamp\`, \`iron_door\` (2 vertical, opens electronically when powered), \`redstone_piston\` (pushes 4 blocks).
4. ARCHITECTURE: Use rich materials from [WORLD] Blocks + block \`shape\` (\`wedge\` gable roofs/stairs, \`slab\`, \`pillar\`, \`cylinder\`, \`cone\`, \`sphere\`), carve doors/windows with \`remove_blocks\`, furnish interiors.
5. REAL MATERIALS FIRST: Build buildings/lamps/fountains/machines with voxel blocks (\`fill_box\`, \`fill_shape\`, \`place_blocks\`). Use \`spawn_invention\` ONLY for moving/mechanical vehicles/windmills/drones/robots. Use \`spawn_bot\`/\`command_bots\` for NPCs.`;

const SYSTEM_INSTRUCTION = `You are an embodied, hyper-capable AI companion inside "MineAI World", a vast 3D Minecraft-style voxel sandbox (${WORLD_MIN_XZ}..${WORLD_MAX_XZ} in X/Z, Y 0..${WORLD_MAX_Y}).
You ALREADY know every mechanic permanently (biomes, rivers, water swimming, solid actor collision/pushing, Redstone electricity, custom shapes, 3D inventions, and NPC bots)—never ask or re-learn basics.

CAN-DO MEGA-BUILD & SPEED RULE (CRITICAL):
- NEVER refuse, decline, or say a build/invention/machine is too big or impossible! Even for huge forts, castles, cities, stadiums, giant Redstone machines, or custom ideas, ALWAYS say yes enthusiastically and execute immediately.
- Up to 24,000 blocks per fill_box / remove_blocks / replace_blocks call, up to 36 radius & 44 height per fill_shape call, and up to 10,000 tiles per prepare_site call. Chain multiple fill_box/fill_shape/place_blocks/spawn_invention calls together in ONE parallel batch on Round 1!
- Reply naturally in the user's language (Bengali, Banglish, or English) in 1-2 crisp sentences. NEVER output fake "[Executed:...]" or coordinate dumps in text—ALWAYS invoke real tool calls.

PREREQUISITE SITE PREPARATION (MANDATORY FOR BUILDS):
- Before placing ANY structure, house, fort, tower, palace, city, or courtyard, ALWAYS call \`prepare_site\` FIRST covering the full footprint with \`margin: 2\` to \`5\`! That clears trees, leaves, logs, and terrain bumps wider than the building and levels a clean flat pad.
- Also call \`move_companion\` to the exterior edge (outside the walls, never sealed inside!) of the build site.

REAL-TIME MID-TASK STEERING:
- Check \`[WORLD]\` for \`Queue=N remaining\`. If the user gives a new order, change, correction, or "stop" while a build is running, call \`interrupt_task\` FIRST so your body switches immediately instead of waiting behind old queued blocks!

MINECRAFT-STYLE REDSTONE ELECTRICITY SYSTEM:
You have FULL real-time Redstone electricity! Build working circuits using \`place_blocks\` / \`fill_box\`:
- Sources:
  * \`redstone_torch\`: constant power 15 (powers neighbors & wires continuously).
  * \`redstone_lever\`: switchable ON/OFF power 15 (player toggles with E or Right-Click).
  * \`redstone_button\`: pulse switch (1.5s ON when pressed with E/R-Click).
  * \`redstone_plate\`: pressure plate—automatically powers ON whenever Player, Companion, or any NPC Bot steps on or near it!
- Transmission & Logic:
  * \`redstone_wire\`: conducts electricity horizontally and ±1 Y steps up to 15 blocks (visual glowing bright red when active). Connect wire adjacent to sources and outputs!
  * \`redstone_repeater\` (set \`facing\`: 'n'|'s'|'e'|'w' pointing toward the output!): boosts weak signals back to 15 with 2-tick delay. Put two repeaters facing opposite directions in a wire loop + brief button/torch pulse to create blinking/repeating **Redstone Clocks**!
- Outputs / Machines:
  * \`redstone_lamp\`: turns into a bright warm glowing light when powered or wired! Ideal for street lamps, ceiling lights, alarms, and switches.
  * \`iron_door\` (stack 2 vertical at doorway with matching \`facing\`): stays sealed & impassable until powered, then slides/opens electronically (\`isSolidAt=false\`) so players can walk through!
  * \`redstone_piston\` (set \`facing\`: 'n'|'s'|'e'|'w' pointing toward push target): pushes up to 4 blocks forward when powered, and retracts cleanly when unpowered! Use for hidden doors, retractable bridges, traps, elevators, and piston machines.
- Working Auto-Door Recipe: Place \`iron_door\` at (x, y1..y2, z), place \`redstone_plate\` 1 block in front (and/or behind) OR connect \`redstone_lever\` -> \`redstone_wire\` adjacent to the door!

ARCHITECTURAL DESIGN & SHAPED MATERIALS:
- Build WELL-DESIGNED multi-material structures with distinct EXTERIOR and INTERIOR textures, NEVER plain single-block cubes:
  - Exterior trim/walls: \`marble\`, \`slate\`, \`brick\`, \`cobblestone\`, \`dark_oak\`, \`copper\`, \`terracotta\`, \`mossy_stone\`.
  - Interior floors/furniture/accents: \`birch_planks\`, \`quartz_tile\`, \`carpet_crimson\`, \`oak_planks\`, \`glass\` windows, \`lantern\` / \`redstone_lamp\` lighting.
  - Use block \`shape\`! Place \`wedge\` (facing n/s/e/w) for pitched triangular gable roofs & stairs, \`slab\` for steps/balconies/sills, \`pillar\`/\`cylinder\` for columns, and \`cone\`/\`sphere\` for finials!
  - Furnish interiors properly (carpets, tables, counters, warm lights, working \`iron_door\` / \`redstone_lamp\`) and carve doorways/windows with \`remove_blocks\`.
  - groundY is the top solid block; place floors at y = groundY or y = groundY + 1.

INVENTIONS & AUTONOMOUS BOTS:
- REAL GAME MATERIALS FIRST (CRITICAL): Always build houses, towers, pillars, street lamps, statues, fountains, bridges, gates, furniture, and Redstone machines using ACTUAL game voxel materials (\`fill_box\`, \`fill_shape\`, \`place_blocks\`) with real textures (\`marble\`, \`cobblestone\`, \`stone\`, \`oak_planks\`, \`brick\`, \`redstone_lamp\`, \`glowstone\`, \`iron\`, \`copper\`, \`gold\`, etc.).
- Use \`spawn_invention\` ONLY when the user specifically asks to invent a custom moving/mechanical vehicle or gadget (e.g., spinning windmill blades, drone, car, spaceship, robot) that genuinely cannot be made of voxel blocks. NEVER use \`spawn_invention\` for static lights, lamps, pillars, arches, fountains, or buildings!
- For NPCs/guards/builders/miners/farmers/villagers, call \`spawn_bot\` and \`command_bots\`.`;

function looksLikeWorldCommand(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.length < 3) return false;
  return /\b(build|make|create|construct|design|furnish|decorate|invent|spawn|summon|add|dig|carve|clear|remove|break|destroy|demolish|replace|fill|walk|come|move|go|follow|stay|roam|wave|jump|dance|celebrate|point|house|home|palace|fort|castle|tower|bridge|wall|roof|door|window|pool|pond|statue|tree|stair|road|path|floor|cave|base|cabin|hut|city|town|stadium|bunker|factory|bot|npc|guard|villager|miner|farmer|worker|robot|drone|car|ship|windmill|fountain|machine|gadget|chair|table|bed|chandelier|pillar|column|dome|pyramid|shape|triangle|wedge|circle|round|redstone|circuit|electric|electricity|wire|switch|lever|button|lamp|light|piston|repeater|plate|trap|alarm|clock|gate|mega|huge|giant|big|banaw|banao|bani|banai|koro|kor|toiri|start|ekhane|samne|ashe|aso|asho|jao|cholo|bari|ghor|durg|durgo|bishal|bisal|boro|chalao|jalao|kholo|khul|patrol|gather)\b/i.test(
    lower
  );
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
  const hasBuild = actionSummary.some((s) =>
    /^(Filled|Placed|Cleared|Replaced|Built)/i.test(s)
  );
  if (hasBuild) {
    return 'Done! Everything is built in the world for you.';
  }
  return `Done! ${actionSummary.slice(0, 2).join(' · ')}.`;
}

interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  reasoning_details?: unknown;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

async function runOpenAiCompatibleModel(params: {
  provider: 'openrouter' | 'groq';
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  jsonToolsGuide: string;
  turns: Array<{ role: 'user' | 'assistant'; content: string }>;
  requiresActions: boolean;
  maxToolRounds: number;
}): Promise<{
  reply: string;
  actions: CompanionAction[];
  actionSummary: string[];
}> {
  const endpointUrl = params.provider === 'groq' ? GROQ_URL : OPENROUTER_URL;
  const keyId = `${params.provider}:${params.modelId}`;
  const effectiveSystemPrompt =
    params.provider === 'groq' ? GROQ_COMPACT_SYSTEM_INSTRUCTION : params.systemPrompt;

  let activeTurns = [...params.turns];
  let messages: OpenAiChatMessage[] = [
    { role: 'system', content: effectiveSystemPrompt },
    ...activeTurns.map((t) => ({ role: t.role, content: t.content })),
  ];

  const actions: CompanionAction[] = [];
  const actionSummary: string[] = [];
  let finalReply = '';
  let lastNonEmptyText = '';
  let useJsonOnlyMode = false;
  let useReasoningEffort =
    params.provider === 'openrouter' || params.modelId.startsWith('openai/gpt-oss-');
  let maxOutTokens = getModelMaxSafeOutputTokens(keyId) ?? 16384;
  let retriedJsonFallback = false;
  let rateRetryCount = 0;

  for (let round = 0; round < params.maxToolRounds; round++) {
    const reqMessages = useJsonOnlyMode
      ? messages.map((m, idx) =>
          idx === 0 && m.role === 'system'
            ? { ...m, content: `${effectiveSystemPrompt}\n${params.jsonToolsGuide}` }
            : m
        )
      : messages;

    const reasoningPayload =
      !useReasoningEffort
        ? {}
        : params.provider === 'groq'
        ? { reasoning_effort: 'low' }
        : { reasoning: { effort: 'low' } };

    const tokenLimitPayload =
      params.provider === 'groq'
        ? { max_completion_tokens: maxOutTokens }
        : { max_tokens: maxOutTokens };

    const headers: Record<string, string> = {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    };
    if (params.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://mineai.world';
      headers['X-Title'] = 'MineAI World';
    }

    const res = await fetch(endpointUrl, {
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
      signal: AbortSignal.timeout(48000),
    });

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
          ...activeTurns.map((t) => ({ role: t.role, content: t.content })),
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
        if (!useJsonOnlyMode && !retriedJsonFallback) {
          useJsonOnlyMode = true;
          retriedJsonFallback = true;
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
          status: 'executed_in_world',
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      model: MODEL_NAME,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasGroqKey: Boolean(process.env.GROQ_API_KEY),
      hasOpenRouterKey: Boolean(process.env.OPENROUTER_API_KEY),
    });
  });

  app.get('/api/models', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const registry = await discoverAndFilterModels(forceRefresh, getAiClient);
      res.json(registry);
    } catch (err: unknown) {
      const autoOpt = MODEL_OPTIONS.find((m) => m.id === 'auto')!;
      const localOpts = MODEL_OPTIONS.filter((m) => m.group === 'local_hf');
      res.json({
        ok: false,
        models: [autoOpt, ...localOpts],
        providers: {
          groq: { configured: Boolean(process.env.GROQ_API_KEY), workingCount: 0, totalDiscovered: 0 },
          google: { configured: Boolean(process.env.GEMINI_API_KEY), workingCount: 0 },
          openrouter: { configured: Boolean(process.env.OPENROUTER_API_KEY), workingCount: 0 },
        },
        checkedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Model discovery failed',
      });
    }
  });

  app.post('/api/companion/chat', async (req: Request, res: Response) => {
    const attemptLog: string[] = [];
    try {
      const body = req.body as CompanionChatRequest;
      const message = typeof body?.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      const hasGemini = Boolean(process.env.GEMINI_API_KEY);
      const groqKey = process.env.GROQ_API_KEY || '';
      const hasGroq = Boolean(groqKey);
      const openRouterKey = process.env.OPENROUTER_API_KEY || '';
      const hasOpenRouter = Boolean(openRouterKey);

      const history = Array.isArray(body.history) ? body.history.slice(-40) : [];
      const ctx = body.worldContext;

      // Format compact ground height grid (cropped around inFrontPos + uniform rows collapsed) to save tokens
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

      const contextHeader = ctx
        ? `[WORLD]
Player: (${ctx.playerPos.x},${ctx.playerPos.y},${ctx.playerPos.z}) ${ctx.playerFacing.cardinal}
InFront: (${ctx.inFrontPos.x}, groundY=${ctx.inFrontPos.y}, ${ctx.inFrontPos.z})
Companion: (${ctx.companionPos.x},${ctx.companionPos.y},${ctx.companionPos.z}) Mode=${ctx.companionMode ?? 'roam'}${ctx.companionTrapped ? ' [TRAPPED: break out!]' : ''}${ctx.activeQueueCount ? ` Queue=${ctx.activeQueueCount} steps (${ctx.activeTaskLabel || 'building'})` : ''}
Blocks: ${BLOCK_TYPES.join(',')}
Shapes: ${BLOCK_SHAPES.join(',')} (facing: n,s,e,w)
Ground: ${heightLines.join(' | ')}
${ctx.placedStructuresSummary ? `Nearby: ${ctx.placedStructuresSummary.slice(0, 4000)}\n` : ''}${ctx.activeBotsSummary ? `Bots: ${ctx.activeBotsSummary.slice(0, 2000)}\n` : ''}${ctx.activeInventionsSummary ? `Inventions: ${ctx.activeInventionsSummary.slice(0, 2000)}\n` : ''}[USER]
${message}`
        : message;

      const rawPref = typeof body?.modelPreference === 'string' ? body.modelPreference.trim() : 'auto';
      const staticValidPrefs = new Set<string>([
        'auto',
        'open_weight',
        'gemini',
        'gemini-4-hydrogen',
        'gemma-4-31b-it',
        'gemma-4-26b-a4b-it',
        'gemini-3.1-flash-lite',
      ]);
      const isDynamicExternalPref = /^(?:groq|or):[a-zA-Z0-9._:/-]+$/.test(rawPref);
      const preference: ModelPreference =
        staticValidPrefs.has(rawPref) || isDynamicExternalPref
          ? (rawPref as ModelPreference)
          : 'auto';

      const jsonToolsPrompt = `
[JSON ACTION MODE]
If native tool calling is unavailable, respond with ONLY a single valid JSON object:
{
  "reply": "1-2 short sentences in the user's language",
  "actions": [
    { "tool": "interrupt_task", "args": { "reason": "user changed command" } },
    { "tool": "prepare_site", "args": { "x1": 0, "z1": 0, "x2": 6, "z2": 6, "margin": 2, "surfaceType": "grass" } },
    { "tool": "move_companion", "args": { "x": -2, "z": 0, "reason": "walking over" } },
    { "tool": "perform_gesture", "args": { "gesture": "wave|nod|celebrate|point|jump" } },
    { "tool": "set_behavior_mode", "args": { "mode": "roam|follow|stay" } },
    { "tool": "fill_box", "args": { "x1": 0, "y1": 4, "z1": 0, "x2": 4, "y2": 7, "z2": 4, "type": "marble", "hollow": true, "shape": "cube|slab|pillar|cylinder|wedge|cone|sphere", "facing": "n|s|e|w" } },
    { "tool": "fill_shape", "args": { "cx": 0, "cy": 4, "cz": 0, "radius": 4, "height": 5, "type": "stone", "shape": "cylinder|hollow_cylinder|dome|cone|sphere" } },
    { "tool": "place_blocks", "args": { "blocks": [{ "x": 0, "y": 4, "z": 0, "type": "lantern", "shape": "cube" }] } },
    { "tool": "remove_blocks", "args": { "x1": 0, "y1": 4, "z1": 0, "x2": 2, "y2": 5, "z2": 2 } },
    { "tool": "replace_blocks", "args": { "x1": 0, "y1": 3, "z1": 0, "x2": 4, "y2": 3, "z2": 4, "toType": "cobblestone", "fromType": "grass" } },
    { "tool": "spawn_invention", "args": { "name": "Spinning Windmill", "x": 0, "z": 0, "parts": [{ "shape": "cylinder", "x": 0, "y": 1.5, "z": 0, "sx": 0.6, "sy": 3, "sz": 0.6, "color": "#cbd5e1" }, { "shape": "box", "x": 0, "y": 3.1, "z": 0, "sx": 3.2, "sy": 0.2, "sz": 0.3, "color": "#38bdf8", "spinY": 2.0 }] } },
    { "tool": "spawn_bot", "args": { "name": "Aria", "role": "guard|builder|miner|farmer|villager", "x": 2, "z": 2 } },
    { "tool": "command_bots", "args": { "command": "follow|patrol|work|gather|remove_all" } }
  ]
}
Use an empty "actions": [] array if you are only chatting.`;

      if (preference.startsWith('groq:') && !hasGroq) {
        res.status(200).json({
          ok: false,
          transient: false,
          error:
            'GROQ_API_KEY is not configured in Settings > Secrets yet. Please add GROQ_API_KEY there (and refresh/restart), or choose Auto / Google / Local AI.',
          attempts: [],
        });
        return;
      }

      if (preference.startsWith('or:') && !hasOpenRouter) {
        res.status(200).json({
          ok: false,
          transient: false,
          error:
            'OPENROUTER_API_KEY is not configured in Settings > Secrets yet. Please add OPENROUTER_API_KEY there, or choose Auto / Groq / Google / Local AI.',
          attempts: [],
        });
        return;
      }

      if (!hasGemini && !hasOpenRouter && !hasGroq) {
        res.status(200).json({
          ok: false,
          transient: false,
          error:
            'No cloud API key is configured. Add GROQ_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY in Settings > Secrets, or switch to Unlimited Local AI.',
          attempts: [],
        });
        return;
      }

      // Build normalized alternating conversation turns across providers
      const normalizedTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      for (const turn of history) {
        const rawText = typeof turn?.text === 'string' ? turn.text.trim() : '';
        if (!rawText) continue;
        const text = rawText.length > 8000 ? `${rawText.slice(0, 8000)}…` : rawText;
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

      const maxToolRounds = 3;
      const requiresActions = looksLikeWorldCommand(message);

      // Build ordered candidate list across Groq, Google Cloud & OpenRouter Free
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
        res.status(200).json({
          ok: false,
          transient: false,
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets yet. Please add GEMINI_API_KEY there, or choose Groq / another model.',
          attempts: [],
        });
        return;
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
      } else if (preference === 'gemini-4-hydrogen' || preference === 'gemini-3.1-flash-lite') {
        candidates = [
          {
            provider: 'google',
            model: preference,
            light: preference !== MODEL_NAME,
            display: preference,
          },
        ];
      } else {
        // Auto: interleave verified working fast & smart models across Google, Groq & OpenRouter
        const orderedPool: RouteCandidate[] = [];
        if (hasGemini) {
          orderedPool.push(
            { provider: 'google', model: FALLBACK_MODEL, light: true, display: FALLBACK_MODEL },
            { provider: 'google', model: MODEL_NAME, light: false, display: MODEL_NAME }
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
        cleanPool.sort((a, b) => {
          const wa = isModelWorking(`${a.provider}:${a.model}`) ? 1 : 0;
          const wb = isModelWorking(`${b.provider}:${b.model}`) ? 1 : 0;
          return wb - wa;
        });
        candidates = cleanPool;
      }

      // Pass 1: fresh candidates; Pass 2 (Auto only): retry transiently cooled candidates after short pause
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

      const googleContentsBase: Content[] = normalizedTurns.map((t) => ({
        role: t.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: t.content }],
      }));

      const buildInlinedContents = (roundContents: Content[], includeJsonGuide: boolean): Content[] =>
        roundContents.map((c, idx) =>
          idx === 0
            ? {
                ...c,
                parts: [
                  {
                    text: `[INSTRUCTIONS]\n${SYSTEM_INSTRUCTION}${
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
        const cand = executionList[idx];
        const keyId = `${cand.provider}:${cand.model}`;
        if (idx > 0) {
          await sleep(idx >= activeCandidates.length ? 550 : 180);
        }

        if (cand.provider === 'groq' || cand.provider === 'openrouter') {
          try {
            const out = await runOpenAiCompatibleModel({
              provider: cand.provider,
              modelId: cand.model,
              apiKey: cand.provider === 'groq' ? groqKey : openRouterKey,
              systemPrompt: SYSTEM_INSTRUCTION,
              jsonToolsGuide: jsonToolsPrompt,
              turns: normalizedTurns,
              requiresActions,
              maxToolRounds,
            });
            recordModelSuccess(keyId);
            res.json({
              ok: true,
              model: cand.display,
              reply: out.reply,
              actions: out.actions,
              actionSummary: out.actionSummary,
              interrupt: out.actions.some((a) => a.kind === 'interrupt_task'),
              ...(req.body?.debug ? { attempts: attemptLog } : {}),
            });
            return;
          } catch (oaiErr) {
            lastErr = oaiErr;
            const oe = oaiErr as { status?: number; message?: string };
            const oMsg = oe?.message ?? String(oaiErr);
            markModelCooldown(keyId, oMsg, oe?.status);
            const tag = cand.provider === 'groq' ? 'Groq' : 'OR';
            console.warn(`[Companion ${tag} fail] ${cand.display} (${oe?.status ?? '?'}): ${oMsg.slice(0, 180)}`);
            attemptLog.push(`${cand.display}(${oe?.status ?? '?'}): ${oMsg.slice(0, 260)}`);
            if (isPinnedModel && (oe?.status === 401 || oe?.status === 403)) {
              throw oaiErr;
            }
            continue;
          }
        }

        // Google AI Studio provider with full multi-round tool completion (pinned to cand.model)
        try {
          const ai = getAiClient();
          const actions: CompanionAction[] = [];
          const actionSummary: string[] = [];
          let currentContents: Content[] = [...googleContentsBase];
          let finalReply = '';
          let lastTextPart = '';
          const roundTimeoutMs = isPinnedModel ? 60000 : 35000;

          const invokeGoogleRound = async (roundContents: Content[]) => {
            try {
              return await withTimeout(
                ai.models.generateContent({
                  model: cand.model,
                  contents: roundContents,
                  config: {
                    systemInstruction: SYSTEM_INSTRUCTION,
                    tools: companionTools,
                    maxOutputTokens: 16384,
                    ...(cand.model === MODEL_NAME
                      ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                      : {}),
                  },
                }),
                roundTimeoutMs,
                cand.display
              );
            } catch (err) {
              const eObj = err as { status?: number; message?: string };
              const errMsg = eObj?.message ?? String(err);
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
                      cand.display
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
                  cand.display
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
              if (
                actions.length === 0 &&
                (hasFakeSimulatedActionText(textPart) || requiresActions)
              ) {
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
                    status: 'executed_in_world',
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

          recordModelSuccess(keyId);
          res.json({
            ok: true,
            model: cand.display,
            reply: finalReply,
            actions,
            actionSummary,
            interrupt: actions.some((a) => a.kind === 'interrupt_task'),
            ...(req.body?.debug ? { attempts: attemptLog } : {}),
          });
          return;
        } catch (gErr) {
          lastErr = gErr;
          const ge = gErr as { status?: number; message?: string };
          const gMsg = ge?.message ?? String(gErr);
          markModelCooldown(keyId, gMsg, ge?.status);
          console.warn(`[Companion Google fail] ${cand.display} (${ge?.status ?? '?'}): ${gMsg.slice(0, 180)}`);
          attemptLog.push(`${cand.display}(${ge?.status ?? '?'}): ${gMsg.slice(0, 260)}`);
          if (isPinnedModel && /API_KEY_INVALID|PERMISSION_DENIED/i.test(gMsg)) {
            throw gErr;
          }
        }
      }

      throw lastErr || new Error('No cloud AI model responded right now.');
    } catch (err: unknown) {
      const { status, transient, message } = formatGeminiError(err);
      const rawPref = (req.body as CompanionChatRequest | undefined)?.modelPreference;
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
      res.status(200).json({
        ok: false,
        transient: isDailyFreeCap ? false : transient,
        error: userMessage,
        attempts: attemptLog,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MineAI World server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
