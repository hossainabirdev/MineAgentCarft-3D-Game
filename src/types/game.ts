export const BLOCK_TYPES = [
  'grass',
  'dirt',
  'stone',
  'cobblestone',
  'oak_log',
  'oak_planks',
  'leaves',
  'brick',
  'glass',
  'sand',
  'water',
  'gold',
  'diamond',
  'glowstone',
  'obsidian',
  'wool_red',
  'wool_blue',
  'wool_white',
  'terracotta',
  'marble',
  'slate',
  'birch_planks',
  'dark_oak',
  'copper',
  'iron',
  'quartz_tile',
  'carpet_crimson',
  'emerald',
  'lantern',
  'mossy_stone',
  'redstone_wire',
  'redstone_torch',
  'redstone_lever',
  'redstone_button',
  'redstone_plate',
  'redstone_lamp',
  'redstone_repeater',
  'redstone_piston',
  'iron_door',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_SHAPES = [
  'cube',
  'slab',
  'pillar',
  'cylinder',
  'wedge',
  'cone',
  'sphere',
] as const;

export type BlockShape = (typeof BLOCK_SHAPES)[number];
export type BlockFacing = 'n' | 's' | 'e' | 'w';

export const HOTBAR_BLOCKS: BlockType[] = [
  'grass',
  'oak_planks',
  'cobblestone',
  'brick',
  'glass',
  'marble',
  'slate',
  'lantern',
  'birch_planks',
];

export const REDSTONE_BLOCKS: BlockType[] = [
  'redstone_wire',
  'redstone_torch',
  'redstone_lever',
  'redstone_button',
  'redstone_plate',
  'redstone_lamp',
  'redstone_repeater',
  'redstone_piston',
  'iron_door',
];

export interface BlockMeta {
  id: BlockType;
  label: string;
  color: string;
  transparent?: boolean;
  emissive?: boolean;
  solid: boolean;
  redstone?: boolean;
}

export const BLOCK_CATALOG: Record<BlockType, BlockMeta> = {
  grass: { id: 'grass', label: 'Grass', color: '#58a142', solid: true },
  dirt: { id: 'dirt', label: 'Dirt', color: '#865b3a', solid: true },
  stone: { id: 'stone', label: 'Stone', color: '#7f848a', solid: true },
  cobblestone: { id: 'cobblestone', label: 'Cobble', color: '#6b7075', solid: true },
  oak_log: { id: 'oak_log', label: 'Oak Log', color: '#6b4a2b', solid: true },
  oak_planks: { id: 'oak_planks', label: 'Oak Planks', color: '#b78952', solid: true },
  leaves: { id: 'leaves', label: 'Leaves', color: '#3f7e2d', solid: true },
  brick: { id: 'brick', label: 'Brick', color: '#9c4536', solid: true },
  glass: { id: 'glass', label: 'Glass', color: '#9fd8ec', transparent: true, solid: true },
  sand: { id: 'sand', label: 'Sand', color: '#dfd099', solid: true },
  water: { id: 'water', label: 'Water', color: '#2b7bd6', transparent: true, solid: false },
  gold: { id: 'gold', label: 'Gold', color: '#e6b832', solid: true },
  diamond: { id: 'diamond', label: 'Diamond', color: '#45d4d0', solid: true },
  glowstone: { id: 'glowstone', label: 'Glowstone', color: '#f7c85c', emissive: true, solid: true },
  obsidian: { id: 'obsidian', label: 'Obsidian', color: '#251c33', solid: true },
  wool_red: { id: 'wool_red', label: 'Red Wool', color: '#c43737', solid: true },
  wool_blue: { id: 'wool_blue', label: 'Blue Wool', color: '#3461b8', solid: true },
  wool_white: { id: 'wool_white', label: 'White Wool', color: '#ebeef2', solid: true },
  terracotta: { id: 'terracotta', label: 'Terracotta', color: '#b56343', solid: true },
  marble: { id: 'marble', label: 'Marble', color: '#ede9e2', solid: true },
  slate: { id: 'slate', label: 'Slate', color: '#363d4a', solid: true },
  birch_planks: { id: 'birch_planks', label: 'Birch', color: '#dfc99d', solid: true },
  dark_oak: { id: 'dark_oak', label: 'Dark Oak', color: '#4b321d', solid: true },
  copper: { id: 'copper', label: 'Copper', color: '#c7724a', solid: true },
  iron: { id: 'iron', label: 'Iron', color: '#a5adb8', solid: true },
  quartz_tile: { id: 'quartz_tile', label: 'Quartz Tile', color: '#e5dfd5', solid: true },
  carpet_crimson: { id: 'carpet_crimson', label: 'Crimson Carpet', color: '#9f2332', solid: true },
  emerald: { id: 'emerald', label: 'Emerald', color: '#2ecc71', solid: true },
  lantern: { id: 'lantern', label: 'Lantern', color: '#ffd275', emissive: true, solid: true },
  mossy_stone: { id: 'mossy_stone', label: 'Mossy Stone', color: '#5c7356', solid: true },
  redstone_wire: { id: 'redstone_wire', label: 'Redstone Wire', color: '#dc2626', transparent: true, solid: false, redstone: true },
  redstone_torch: { id: 'redstone_torch', label: 'Redstone Torch', color: '#ef4444', emissive: true, transparent: true, solid: false, redstone: true },
  redstone_lever: { id: 'redstone_lever', label: 'Lever Switch', color: '#b45309', solid: false, redstone: true },
  redstone_button: { id: 'redstone_button', label: 'Push Button', color: '#94a3b8', solid: false, redstone: true },
  redstone_plate: { id: 'redstone_plate', label: 'Pressure Plate', color: '#cbd5e1', transparent: true, solid: false, redstone: true },
  redstone_lamp: { id: 'redstone_lamp', label: 'Redstone Lamp', color: '#785a32', solid: true, redstone: true },
  redstone_repeater: { id: 'redstone_repeater', label: 'Repeater', color: '#9ca3af', transparent: true, solid: false, redstone: true },
  redstone_piston: { id: 'redstone_piston', label: 'Piston', color: '#9a7b4f', solid: true, redstone: true },
  iron_door: { id: 'iron_door', label: 'Power Door', color: '#94a3b8', transparent: true, solid: true, redstone: true },
};

export const WORLD_MIN_XZ = -128;
export const WORLD_MAX_XZ = 128;
export const WORLD_MAX_Y = 56;

export interface BlockPlacement {
  x: number;
  y: number;
  z: number;
  type: BlockType;
  shape?: BlockShape;
  facing?: BlockFacing;
}

export type ToolMode = 'auto' | 'mine' | 'place' | 'use' | 'pick';
export type WorldPreset = 'classic' | 'flat' | 'alpine' | 'desert';

export type InventionVehicleType = 'none' | 'car' | 'plane' | 'helicopter' | 'boat';
export type InventionDeviceKind = 'none' | 'display' | 'calculator' | 'computer';

export type CarriedItem =
  | {
      kind: 'block';
      type: BlockType;
      shape: BlockShape;
      facing: BlockFacing;
    }
  | {
      kind: 'invention';
      name: string;
      yawDeg?: number;
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      screenText?: string;
      parts: InventionPart[];
    };

export interface StructureMemoryEntry {
  id: string;
  name: string;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  blocksPlaced: number;
  totalPlanned: number;
  status: 'in_progress' | 'completed' | 'interrupted';
  materials: Record<string, number>;
  updatedAt: number;
}

export interface TaskExecutionReport {
  id: string;
  label: string;
  status: 'completed' | 'interrupted';
  blocksPlaced: number;
  blocksRemoved: number;
  blocksReplaced: number;
  materials: Record<string, number>;
  bounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  spawned: string[];
  interactions: string[];
  remainingSkipped: number;
  timestamp: number;
}

export interface GameSettings {
  fov: number;
  renderDistance: number;
  shadows: boolean;
  headBob: boolean;
  clouds: boolean;
  particles: boolean;
  mouseSensitivity: number;
  invertY: boolean;
  speedMultiplier: number;
  soundEnabled: boolean;
  volume: number;
  companionBuildSpeed: number;
  autoReportTasks: boolean;
  showNametag: boolean;
  touchControls: 'auto' | 'on' | 'off';
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  fov: 72,
  renderDistance: 155,
  shadows: true,
  headBob: true,
  clouds: true,
  particles: true,
  mouseSensitivity: 1.0,
  invertY: false,
  speedMultiplier: 1.0,
  soundEnabled: true,
  volume: 0.85,
  companionBuildSpeed: 1.0,
  autoReportTasks: true,
  showNametag: true,
  touchControls: 'auto',
};

export interface SerializedVoxelDiff {
  x: number;
  y: number;
  z: number;
  type: BlockType | null;
  shape?: BlockShape;
  facing?: BlockFacing;
  byAI?: boolean;
}

export interface SerializedWorldState {
  version: number;
  id: string;
  name: string;
  preset: WorldPreset;
  updatedAt: number;
  timeOfDay: 'day' | 'sunset' | 'night';
  playerPos: { x: number; y: number; z: number };
  playerYaw: number;
  companionPos: { x: number; y: number; z: number };
  companionMode: CompanionBehaviorMode;
  diffs: SerializedVoxelDiff[];
  structuresMemory: StructureMemoryEntry[];
  landmarks: Array<{ name: string; x: number; y: number; z: number; summary: string }>;
  redstone: { levers: string[]; manualDoors: string[] };
  inventions: Array<{
    name: string;
    x: number;
    z: number;
    yawDeg?: number;
    vehicleType?: InventionVehicleType;
    deviceKind?: InventionDeviceKind;
    screenText?: string;
    parts: InventionPart[];
  }>;
  bots: Array<{ name: string; role: BotRole; x: number; z: number; color?: string; task?: string }>;
}

export interface WorldSaveSlotMeta {
  id: string;
  name: string;
  preset: WorldPreset;
  updatedAt: number;
  blockCount: number;
  structureCount: number;
}

export type GestureType = 'wave' | 'nod' | 'celebrate' | 'point' | 'jump';
export type CompanionBehaviorMode = 'roam' | 'follow' | 'stay' | 'pilot';
export type GeometricShape = 'cylinder' | 'hollow_cylinder' | 'dome' | 'cone' | 'sphere';

export type BotRole = 'guard' | 'builder' | 'miner' | 'farmer' | 'villager';

export type InventionPartShape = 'box' | 'cylinder' | 'cone' | 'sphere' | 'wedge' | 'torus';

export interface InventionPart {
  shape: InventionPartShape;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx?: number;
  ry?: number;
  rz?: number;
  color: string;
  metalness?: number;
  roughness?: number;
  emissive?: string;
  spinX?: number;
  spinY?: number;
  spinZ?: number;
  bobY?: number;
  wheel?: boolean;
  steerable?: boolean;
  propeller?: boolean;
  screenFace?: boolean;
}

export type CompanionAction =
  | { kind: 'move'; x: number; z: number; reason?: string }
  | { kind: 'place_blocks'; blocks: BlockPlacement[]; instant?: boolean; description?: string }
  | {
      kind: 'fill_box';
      x1: number;
      y1: number;
      z1: number;
      x2: number;
      y2: number;
      z2: number;
      type: BlockType;
      hollow?: boolean;
      shape?: BlockShape;
      facing?: BlockFacing;
      instant?: boolean;
      description?: string;
    }
  | {
      kind: 'prepare_site';
      x1: number;
      z1: number;
      x2: number;
      z2: number;
      margin?: number;
      baseY?: number;
      surfaceType?: BlockType;
      instant?: boolean;
      description?: string;
    }
  | { kind: 'interrupt_task'; reason?: string }
  | {
      kind: 'remove_blocks';
      x1: number;
      y1: number;
      z1: number;
      x2: number;
      y2: number;
      z2: number;
      instant?: boolean;
      description?: string;
    }
  | {
      kind: 'replace_blocks';
      x1: number;
      y1: number;
      z1: number;
      x2: number;
      y2: number;
      z2: number;
      toType: BlockType;
      fromType?: BlockType;
      shape?: BlockShape;
      instant?: boolean;
      description?: string;
    }
  | {
      kind: 'fill_shape';
      cx: number;
      cy: number;
      cz: number;
      radius: number;
      height: number;
      type: BlockType;
      shape: GeometricShape;
      instant?: boolean;
      description?: string;
    }
  | {
      kind: 'spawn_invention';
      name: string;
      x: number;
      z: number;
      yawDeg?: number;
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      screenText?: string;
      parts: InventionPart[];
      description?: string;
    }
  | {
      kind: 'spawn_bot';
      name: string;
      role: BotRole;
      x: number;
      z: number;
      color?: string;
      task?: string;
    }
  | {
      kind: 'command_bots';
      command: 'follow' | 'patrol' | 'work' | 'gather' | 'remove_all';
      targetName?: string;
      x?: number;
      z?: number;
    }
  | {
      kind: 'use_switch';
      x: number;
      y: number;
      z: number;
      description?: string;
    }
  | {
      kind: 'pick_up';
      x: number;
      y: number;
      z: number;
      description?: string;
    }
  | {
      kind: 'drop_item';
      x: number;
      y: number;
      z: number;
      facing?: BlockFacing;
      description?: string;
    }
  | { kind: 'set_behavior_mode'; mode: CompanionBehaviorMode }
  | { kind: 'look_at_player' }
  | { kind: 'gesture'; gesture: GestureType; targetX?: number; targetZ?: number }
  | { kind: 'wave' };

export interface WorldContextSnapshot {
  playerPos: { x: number; y: number; z: number };
  playerFacing: { dx: number; dz: number; cardinal: string };
  inFrontPos: { x: number; y: number; z: number };
  companionPos: { x: number; y: number; z: number };
  companionTrapped?: boolean;
  companionPerception?: string;
  groundHeightGrid: Array<{ x: number; z: number; y: number }>;
  placedStructuresSummary: string;
  structuresMemorySummary?: string;
  lastTaskReportSummary?: string;
  companionCarrying?: string | null;
  playerCarrying?: string | null;
  activeBotsSummary?: string;
  activeInventionsSummary?: string;
  companionMode?: CompanionBehaviorMode;
  activeQueueCount?: number;
  activeTaskLabel?: string;
  activeTaskBounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  ridingVehicle?: string | null;
}

export interface ImageAttachment {
  mimeType: string;
  data: string;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export type ModelPreference =
  | 'auto'
  | 'open_weight'
  | 'gemini'
  | 'gemini-4-hydrogen'
  | 'gemma-4-31b-it'
  | 'gemma-4-26b-a4b-it'
  | 'gemini-3.1-flash-lite'
  | `groq:${string}`
  | `or:${string}`
  | 'hf:onnx-community/Qwen2.5-1.5B-Instruct'
  | 'hf:onnx-community/gemma-3-1b-it-ONNX-GQA';

export interface ModelOption {
  id: ModelPreference;
  label: string;
  shortLabel: string;
  tier: string;
  group: 'auto' | 'groq' | 'openrouter_free' | 'api_cloud' | 'local_hf';
  description: string;
  status?: 'working' | 'rate_limited' | 'failed';
}

export interface ModelsApiResponse {
  ok: boolean;
  models: ModelOption[];
  providers: {
    groq: { configured: boolean; workingCount: number; totalDiscovered: number; note?: string };
    google: { configured: boolean; workingCount: number; note?: string };
    openrouter: { configured: boolean; workingCount: number; note?: string };
  };
  checkedAt: number;
}

export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: 'auto',
    label: 'Auto · Smartest Working (Recommended)',
    shortLabel: 'Auto',
    tier: 'Tier S+',
    group: 'auto',
    description: 'Automatically rotates across healthy working models and retries until it gets a reply',
  },
  {
    id: 'groq:openai/gpt-oss-120b',
    label: 'GPT-OSS 120B (Groq · Flagship)',
    shortLabel: 'GPT-OSS 120B (Groq)',
    tier: 'Tier S+',
    group: 'groq',
    description: '120B flagship reasoning & architectural intelligence on Groq LPU',
  },
  {
    id: 'groq:qwen/qwen3.8-27b',
    label: 'Qwen 3.8 27B (Groq · Spatial & Creative)',
    shortLabel: 'Qwen 3.8 27B (Groq)',
    tier: 'Tier S',
    group: 'groq',
    description: 'High-intelligence Qwen 3.8 27B thinking + tool-calling model on Groq LPU',
  },
  {
    id: 'groq:openai/gpt-oss-20b',
    label: 'GPT-OSS 20B (Groq · Instant)',
    shortLabel: 'GPT-OSS 20B (Groq)',
    tier: 'Tier A+',
    group: 'groq',
    description: 'Blazing-fast 20B reasoning + native tool execution on Groq',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (Google · Fast)',
    shortLabel: 'Gemini 3.1 Lite',
    tier: 'Tier A+',
    group: 'api_cloud',
    description: 'Verified fast Google Gemini model with reliable multi-step builds',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Google · Flagship)',
    shortLabel: 'Gemini 4 Hydrogen',
    tier: 'Tier S+',
    group: 'api_cloud',
    description: 'Flagship Google Gemini reasoning & multi-step builder',
  },
  {
    id: 'gemma-4-31b-it',
    label: 'Gemma 4 31B (Google · Open-Weight)',
    shortLabel: 'Gemma 4 31B',
    tier: 'Tier S',
    group: 'api_cloud',
    description: 'Smartest Gemma 4 31B model for rich chat & complex builds',
  },
  {
    id: 'gemma-4-26b-a4b-it',
    label: 'Gemma 4 26B A4B (Google · Fast MoE)',
    shortLabel: 'Gemma 4 26B',
    tier: 'Tier A',
    group: 'api_cloud',
    description: 'Fast Google Cloud MoE model with native world actions',
  },
  {
    id: 'or:nvidia/nemotron-3-ultra-550b-a55b:free',
    label: 'Nemotron 3 Ultra 550B (OpenRouter Free)',
    shortLabel: 'Nemotron 550B',
    tier: 'Tier S+',
    group: 'openrouter_free',
    description: 'Flagship 550B MoE free OpenRouter model with native tools',
  },
  {
    id: 'or:nvidia/nemotron-3.5-super-vl:free',
    label: 'Nemotron 3.5 Super VL (OpenRouter Free)',
    shortLabel: 'Nemotron Super',
    tier: 'Tier S',
    group: 'openrouter_free',
    description: 'High-intelligence NVIDIA Nemotron 3.5 Super free OpenRouter model',
  },
  {
    id: 'or:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    label: 'Nemotron 3 Nano 30B (OpenRouter Free)',
    shortLabel: 'Nemotron Nano 30B',
    tier: 'Tier A',
    group: 'openrouter_free',
    description: 'Fast NVIDIA Nemotron 3 30B free OpenRouter model with tool support',
  },
  {
    id: 'or:nvidia/nemotron-3.5-lightning:free',
    label: 'Nemotron 3.5 Lightning (OpenRouter Free)',
    shortLabel: 'Nemotron Fast',
    tier: 'Tier A',
    group: 'openrouter_free',
    description: 'Low-latency NVIDIA Nemotron 3.5 Lightning free OpenRouter model',
  },
  {
    id: 'hf:onnx-community/Qwen2.5-1.5B-Instruct',
    label: 'Qwen 2.5 1.5B (Local Browser · Unlimited)',
    shortLabel: 'Qwen 2.5 1.5B Local',
    tier: 'Tier B+',
    group: 'local_hf',
    description: 'Unlimited in-browser 1.5B instruct model via WebGPU/WASM (zero daily cap or API key)',
  },
  {
    id: 'hf:onnx-community/gemma-3-1b-it-ONNX-GQA',
    label: 'Gemma 3 1B (Local Browser · Unlimited)',
    shortLabel: 'Gemma 3 1B Local',
    tier: 'Tier B',
    group: 'local_hf',
    description: 'Unlimited free Google Gemma 3 running locally in browser (zero daily cap or API key)',
  },
];

export interface CompanionChatRequest {
  message: string;
  history: ChatHistoryTurn[];
  worldContext: WorldContextSnapshot;
  modelPreference?: ModelPreference;
  imageAttachment?: ImageAttachment;
  companionEyeAttachment?: ImageAttachment;
}

export interface CompanionChatResponse {
  ok?: boolean;
  transient?: boolean;
  error?: string;
  model?: string;
  reply: string;
  actions: CompanionAction[];
  actionSummary: string[];
  interrupt?: boolean;
  priority?: 'front' | 'append';
}
