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
  // Full-spectrum architectural color, concrete, ceramic, glass & neon shades
  'white_concrete',
  'light_gray_concrete',
  'gray_concrete',
  'black_concrete',
  'cream_plaster',
  'brown_ceramic',
  'yellow_concrete',
  'amber_ceramic',
  'orange_concrete',
  'coral_ceramic',
  'pink_wool',
  'rose_ceramic',
  'magenta_ceramic',
  'purple_ceramic',
  'violet_ceramic',
  'indigo_ceramic',
  'navy_concrete',
  'sky_ceramic',
  'cyan_ceramic',
  'teal_ceramic',
  'lime_ceramic',
  'green_wool',
  'forest_green',
  'tinted_glass',
  'neon_cyan',
  'neon_magenta',
  // Interactive technology & weather blocks
  'fire',
  'tnt',
  'thruster',
  'weather_beacon',
  // Lights & room decoration materials
  'ceiling_bulb',
  'led_panel',
  'bookshelf',
  'wood_cabinet',
  'patterned_rug',
  // Physics, chemistry & nuclear engineering blocks
  'lava',
  'acid',
  'uranium',
  'nuke_core',
  'spring_pad',
  'fan_rotor',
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
  'tnt',
  'nuke_core',
  'uranium',
  'thruster',
  'spring_pad',
  'fan_rotor',
  'weather_beacon',
];

export type BlockCategory = 'terrain' | 'architecture' | 'color' | 'glow' | 'redstone';

export interface BlockMeta {
  id: BlockType;
  label: string;
  color: string;
  transparent?: boolean;
  emissive?: boolean;
  solid: boolean;
  redstone?: boolean;
  category?: BlockCategory;
}

export const BLOCK_CATALOG: Record<BlockType, BlockMeta> = {
  grass: { id: 'grass', label: 'Grass', color: '#58a142', solid: true, category: 'terrain' },
  dirt: { id: 'dirt', label: 'Dirt', color: '#865b3a', solid: true, category: 'terrain' },
  stone: { id: 'stone', label: 'Stone', color: '#7f848a', solid: true, category: 'terrain' },
  cobblestone: { id: 'cobblestone', label: 'Cobble', color: '#6b7075', solid: true, category: 'architecture' },
  oak_log: { id: 'oak_log', label: 'Oak Log', color: '#6b4a2b', solid: true, category: 'terrain' },
  oak_planks: { id: 'oak_planks', label: 'Oak Planks', color: '#b78952', solid: true, category: 'architecture' },
  leaves: { id: 'leaves', label: 'Leaves', color: '#3f7e2d', solid: true, category: 'terrain' },
  brick: { id: 'brick', label: 'Brick', color: '#9c4536', solid: true, category: 'architecture' },
  glass: { id: 'glass', label: 'Glass', color: '#9fd8ec', transparent: true, solid: true, category: 'glow' },
  sand: { id: 'sand', label: 'Sand', color: '#dfd099', solid: true, category: 'terrain' },
  water: { id: 'water', label: 'Water', color: '#2b7bd6', transparent: true, solid: false, category: 'terrain' },
  gold: { id: 'gold', label: 'Gold', color: '#e6b832', solid: true, category: 'architecture' },
  diamond: { id: 'diamond', label: 'Diamond', color: '#45d4d0', solid: true, category: 'architecture' },
  glowstone: { id: 'glowstone', label: 'Glowstone', color: '#f7c85c', emissive: true, solid: true, category: 'glow' },
  obsidian: { id: 'obsidian', label: 'Obsidian', color: '#251c33', solid: true, category: 'architecture' },
  wool_red: { id: 'wool_red', label: 'Red', color: '#c43737', solid: true, category: 'color' },
  wool_blue: { id: 'wool_blue', label: 'Blue', color: '#3461b8', solid: true, category: 'color' },
  wool_white: { id: 'wool_white', label: 'White Wool', color: '#ebeef2', solid: true, category: 'color' },
  terracotta: { id: 'terracotta', label: 'Terracotta', color: '#b56343', solid: true, category: 'architecture' },
  marble: { id: 'marble', label: 'Marble', color: '#ede9e2', solid: true, category: 'architecture' },
  slate: { id: 'slate', label: 'Slate', color: '#363d4a', solid: true, category: 'architecture' },
  birch_planks: { id: 'birch_planks', label: 'Birch', color: '#dfc99d', solid: true, category: 'architecture' },
  dark_oak: { id: 'dark_oak', label: 'Dark Oak', color: '#4b321d', solid: true, category: 'architecture' },
  copper: { id: 'copper', label: 'Copper', color: '#c7724a', solid: true, category: 'architecture' },
  iron: { id: 'iron', label: 'Iron', color: '#a5adb8', solid: true, category: 'architecture' },
  quartz_tile: { id: 'quartz_tile', label: 'Quartz Tile', color: '#e5dfd5', solid: true, category: 'architecture' },
  carpet_crimson: { id: 'carpet_crimson', label: 'Crimson', color: '#9f2332', solid: true, category: 'color' },
  emerald: { id: 'emerald', label: 'Emerald', color: '#2ecc71', solid: true, category: 'architecture' },
  lantern: { id: 'lantern', label: 'Lantern', color: '#ffd275', emissive: true, solid: true, category: 'glow' },
  mossy_stone: { id: 'mossy_stone', label: 'Mossy Stone', color: '#5c7356', solid: true, category: 'terrain' },
  redstone_wire: { id: 'redstone_wire', label: 'Redstone Wire', color: '#dc2626', transparent: true, solid: false, redstone: true, category: 'redstone' },
  redstone_torch: { id: 'redstone_torch', label: 'Redstone Torch', color: '#ef4444', emissive: true, transparent: true, solid: false, redstone: true, category: 'redstone' },
  redstone_lever: { id: 'redstone_lever', label: 'Lever Switch', color: '#b45309', solid: false, redstone: true, category: 'redstone' },
  redstone_button: { id: 'redstone_button', label: 'Push Button', color: '#94a3b8', solid: false, redstone: true, category: 'redstone' },
  redstone_plate: { id: 'redstone_plate', label: 'Pressure Plate', color: '#cbd5e1', transparent: true, solid: false, redstone: true, category: 'redstone' },
  redstone_lamp: { id: 'redstone_lamp', label: 'Redstone Lamp', color: '#785a32', solid: true, redstone: true, category: 'redstone' },
  redstone_repeater: { id: 'redstone_repeater', label: 'Repeater', color: '#9ca3af', transparent: true, solid: false, redstone: true, category: 'redstone' },
  redstone_piston: { id: 'redstone_piston', label: 'Piston', color: '#9a7b4f', solid: true, redstone: true, category: 'redstone' },
  iron_door: { id: 'iron_door', label: 'Power Door', color: '#94a3b8', transparent: true, solid: true, redstone: true, category: 'redstone' },
  // Full-spectrum colors, neutrals, tinted glass & neon emitters
  white_concrete: { id: 'white_concrete', label: 'White Concrete', color: '#f3f5f8', solid: true, category: 'color' },
  light_gray_concrete: { id: 'light_gray_concrete', label: 'Light Gray', color: '#b8c0cc', solid: true, category: 'color' },
  gray_concrete: { id: 'gray_concrete', label: 'Gray Concrete', color: '#5c6470', solid: true, category: 'color' },
  black_concrete: { id: 'black_concrete', label: 'Black Concrete', color: '#1b1f27', solid: true, category: 'color' },
  cream_plaster: { id: 'cream_plaster', label: 'Cream Plaster', color: '#f2e6cf', solid: true, category: 'color' },
  brown_ceramic: { id: 'brown_ceramic', label: 'Brown', color: '#6e472d', solid: true, category: 'color' },
  yellow_concrete: { id: 'yellow_concrete', label: 'Yellow', color: '#eab308', solid: true, category: 'color' },
  amber_ceramic: { id: 'amber_ceramic', label: 'Amber', color: '#d97706', solid: true, category: 'color' },
  orange_concrete: { id: 'orange_concrete', label: 'Orange', color: '#ea580c', solid: true, category: 'color' },
  coral_ceramic: { id: 'coral_ceramic', label: 'Coral', color: '#f97362', solid: true, category: 'color' },
  pink_wool: { id: 'pink_wool', label: 'Pink', color: '#f472b6', solid: true, category: 'color' },
  rose_ceramic: { id: 'rose_ceramic', label: 'Rose', color: '#e11d48', solid: true, category: 'color' },
  magenta_ceramic: { id: 'magenta_ceramic', label: 'Magenta', color: '#c026d3', solid: true, category: 'color' },
  purple_ceramic: { id: 'purple_ceramic', label: 'Purple', color: '#7e22ce', solid: true, category: 'color' },
  violet_ceramic: { id: 'violet_ceramic', label: 'Violet', color: '#8b5cf6', solid: true, category: 'color' },
  indigo_ceramic: { id: 'indigo_ceramic', label: 'Indigo', color: '#4338ca', solid: true, category: 'color' },
  navy_concrete: { id: 'navy_concrete', label: 'Navy Blue', color: '#1e3a8a', solid: true, category: 'color' },
  sky_ceramic: { id: 'sky_ceramic', label: 'Sky Blue', color: '#38bdf8', solid: true, category: 'color' },
  cyan_ceramic: { id: 'cyan_ceramic', label: 'Cyan', color: '#06b6d4', solid: true, category: 'color' },
  teal_ceramic: { id: 'teal_ceramic', label: 'Teal', color: '#0d9488', solid: true, category: 'color' },
  lime_ceramic: { id: 'lime_ceramic', label: 'Lime', color: '#84cc16', solid: true, category: 'color' },
  green_wool: { id: 'green_wool', label: 'Green', color: '#16a34a', solid: true, category: 'color' },
  forest_green: { id: 'forest_green', label: 'Forest Green', color: '#166534', solid: true, category: 'color' },
  tinted_glass: { id: 'tinted_glass', label: 'Tinted Glass', color: '#334155', transparent: true, solid: true, category: 'glow' },
  neon_cyan: { id: 'neon_cyan', label: 'Neon Cyan', color: '#22d3ee', emissive: true, solid: true, category: 'glow' },
  neon_magenta: { id: 'neon_magenta', label: 'Neon Magenta', color: '#e879f9', emissive: true, solid: true, category: 'glow' },
  fire: { id: 'fire', label: 'Fire', color: '#f97316', emissive: true, transparent: true, solid: false, category: 'glow' },
  tnt: { id: 'tnt', label: 'Bomb / TNT', color: '#dc2626', solid: true, redstone: true, category: 'redstone' },
  thruster: { id: 'thruster', label: 'Rocket Thruster', color: '#f59e0b', emissive: true, solid: true, redstone: true, category: 'redstone' },
  weather_beacon: { id: 'weather_beacon', label: 'Weather Beacon', color: '#38bdf8', emissive: true, solid: true, redstone: true, category: 'redstone' },
  ceiling_bulb: { id: 'ceiling_bulb', label: 'Ceiling Bulb', color: '#fef08a', emissive: true, solid: true, category: 'glow' },
  led_panel: { id: 'led_panel', label: 'LED Panel', color: '#e0f2fe', emissive: true, solid: true, category: 'glow' },
  bookshelf: { id: 'bookshelf', label: 'Bookshelf', color: '#8b5a2b', solid: true, category: 'architecture' },
  wood_cabinet: { id: 'wood_cabinet', label: 'Wood Cabinet', color: '#784c27', solid: true, category: 'architecture' },
  patterned_rug: { id: 'patterned_rug', label: 'Patterned Rug', color: '#b91c1c', solid: true, category: 'color' },
  lava: { id: 'lava', label: 'Molten Lava', color: '#f97316', emissive: true, solid: false, category: 'glow' },
  acid: { id: 'acid', label: 'Chemical Acid', color: '#84cc16', emissive: true, transparent: true, solid: false, category: 'glow' },
  uranium: { id: 'uranium', label: 'Uranium Core', color: '#4ade80', emissive: true, solid: true, redstone: true, category: 'redstone' },
  nuke_core: { id: 'nuke_core', label: 'Atom Bomb Core', color: '#facc15', emissive: true, solid: true, redstone: true, category: 'redstone' },
  spring_pad: { id: 'spring_pad', label: 'Spring Launchpad', color: '#38bdf8', solid: true, redstone: true, category: 'redstone' },
  fan_rotor: { id: 'fan_rotor', label: 'Updraft Fan', color: '#94a3b8', solid: true, redstone: true, category: 'redstone' },
};

export const WORLD_MIN_XZ = -208;
export const WORLD_MAX_XZ = 208;
export const WORLD_WATER_Y = 32;
export const WORLD_BASE_SURFACE_Y = 33;
export const WORLD_MAX_Y = 112;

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
export type WeatherMode = 'clear' | 'rain' | 'storm';

export type InventionVehicleType = 'none' | 'car' | 'bike' | 'plane' | 'jet' | 'helicopter' | 'boat';
export type InventionDeviceKind = 'none' | 'display' | 'calculator' | 'computer';
export type InventionMachineKind =
  | 'none'
  | 'generator'
  | 'turbine'
  | 'crane'
  | 'drill'
  | 'radar'
  | 'turret'
  | 'pump'
  | 'arcade'
  | 'elevator';

export type ContraptionKind = 'ship' | 'train' | 'bridge' | 'elevator';
export type ContraptionControlAction =
  | 'toggle'
  | 'extend'
  | 'retract'
  | 'next_floor'
  | 'prev_floor'
  | 'set_floor'
  | 'move_to'
  | 'stop'
  | 'dock';

export interface SerializedContraptionBlock {
  lx: number;
  ly: number;
  lz: number;
  type: BlockType;
  shape: BlockShape;
  facing: BlockFacing;
}

export interface SerializedContraption {
  id?: string;
  name: string;
  kind: ContraptionKind;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  heading: number;
  facing: BlockFacing;
  progress: number;
  targetProgress: number;
  currentFloor: number;
  floorHeights: number[];
  span: number;
  active: boolean;
  blocks: SerializedContraptionBlock[];
}

export type CreatureSpecies =
  | 'eagle'
  | 'parrot'
  | 'pigeon'
  | 'owl'
  | 'seagull'
  | 'duck'
  | 'deer'
  | 'fox'
  | 'wolf'
  | 'dog'
  | 'cat'
  | 'rabbit'
  | 'horse'
  | 'cow'
  | 'sheep'
  | 'lion'
  | 'elephant'
  | 'frog'
  | 'fish'
  | 'clownfish'
  | 'shark'
  | 'dolphin'
  | 'turtle';

export type CreatureBehavior = 'wander' | 'soar' | 'swim' | 'follow' | 'circle' | 'stay' | 'wild';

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
      machineKind?: InventionMachineKind;
      primaryColor?: string;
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
  musicEnabled: boolean;
  musicVolume: number;
  ambientEnabled: boolean;
  voiceEnabled: boolean;
  voiceVolume: number;
  voiceLanguage: 'auto' | 'en' | 'bn';
  voiceName: string;
  companionBuildSpeed: number;
  autoReportTasks: boolean;
  autoSelfCheck: boolean;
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
  musicEnabled: true,
  musicVolume: 0.45,
  ambientEnabled: true,
  voiceEnabled: true,
  voiceVolume: 0.9,
  voiceLanguage: 'auto',
  voiceName: '',
  companionBuildSpeed: 1.0,
  autoReportTasks: true,
  autoSelfCheck: true,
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
  weather?: WeatherMode;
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
    machineKind?: InventionMachineKind;
    primaryColor?: string;
    screenText?: string;
    parts: InventionPart[];
  }>;
  bots: Array<{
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
  }>;
  creatures?: Array<{
    id?: string;
    name: string;
    species: CreatureSpecies;
    x: number;
    y?: number;
    z: number;
    yaw?: number;
    color?: string;
    scale?: number;
    behavior?: CreatureBehavior;
    homeX?: number;
    homeY?: number;
    homeZ?: number;
    ambient?: boolean;
  }>;
  contraptions?: SerializedContraption[];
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
export type GeometricShape =
  | 'cylinder'
  | 'hollow_cylinder'
  | 'dome'
  | 'hollow_dome'
  | 'cone'
  | 'sphere'
  | 'hollow_sphere'
  | 'pyramid'
  | 'hollow_pyramid'
  | 'torus'
  | 'arch'
  | 'ellipsoid'
  | 'prism'
  | 'spiral_stair';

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
  | { kind: 'move'; x: number; y?: number; z: number; reason?: string }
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
      onlyTypes?: BlockType[];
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
      hollow?: boolean;
      axis?: 'x' | 'y' | 'z';
      facing?: BlockFacing;
      instant?: boolean;
      description?: string;
    }
  | {
      kind: 'learn_memory';
      fact: string;
      category?: 'preference' | 'style' | 'correction' | 'location';
    }
  | {
      kind: 'spawn_invention';
      name: string;
      x: number;
      z: number;
      yawDeg?: number;
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      machineKind?: InventionMachineKind;
      primaryColor?: string;
      screenText?: string;
      parts: InventionPart[];
      description?: string;
    }
  | {
      kind: 'spawn_creature';
      species: CreatureSpecies;
      name?: string;
      x: number;
      y?: number;
      z: number;
      count?: number;
      color?: string;
      scale?: number;
      behavior?: CreatureBehavior;
      description?: string;
    }
  | {
      kind: 'command_creatures';
      command: 'wander' | 'follow' | 'circle' | 'stay' | 'soar' | 'swim' | 'remove';
      species?: CreatureSpecies;
      targetName?: string;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      kind: 'spawn_bot';
      name: string;
      role: BotRole;
      x: number;
      y?: number;
      z: number;
      color?: string;
      task?: string;
      radius?: number;
      blockType?: BlockType;
    }
  | {
      kind: 'command_bots';
      command: 'follow' | 'patrol' | 'work' | 'gather' | 'remove_all';
      targetName?: string;
      x?: number;
      y?: number;
      z?: number;
      task?: string;
      radius?: number;
      role?: BotRole;
      blockType?: BlockType;
    }
  | {
      kind: 'use_switch';
      x: number;
      y: number;
      z: number;
      description?: string;
    }
  | {
      kind: 'use_device';
      targetName?: string;
      x?: number;
      z?: number;
      command?: string;
      screenText?: string;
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
  | {
      kind: 'set_weather';
      weather: WeatherMode;
      extinguishFires?: boolean;
      reason?: string;
    }
  | {
      kind: 'clear_elements';
      element: 'water' | 'fire' | 'lava' | 'acid' | 'all_hazards';
      x?: number;
      y?: number;
      z?: number;
      radius?: number;
      connected?: boolean;
      description?: string;
    }
  | {
      kind: 'detonate';
      target?: 'nearest' | 'all' | 'nuke' | 'tnt' | 'missile';
      x?: number;
      y?: number;
      z?: number;
      targetX?: number;
      targetY?: number;
      targetZ?: number;
      description?: string;
    }
  | {
      kind: 'create_contraption';
      contraptionKind: ContraptionKind;
      name?: string;
      x: number;
      y?: number;
      z: number;
      facing?: BlockFacing;
      floors?: number;
      length?: number;
      captureExisting?: boolean;
      description?: string;
    }
  | {
      kind: 'control_contraption';
      targetName?: string;
      action: ContraptionControlAction;
      floor?: number;
      x?: number;
      z?: number;
      description?: string;
    }
  | { kind: 'set_behavior_mode'; mode: CompanionBehaviorMode }
  | { kind: 'look_at_player' }
  | { kind: 'gesture'; gesture: GestureType; targetX?: number; targetZ?: number }
  | { kind: 'wave' };

export interface AimTargetContext {
  kind: 'block' | 'invention';
  x: number;
  y: number;
  z: number;
  label: string;
  blockType?: BlockType;
  shape?: BlockShape;
  faceNormal?: { x: number; y: number; z: number };
}

export interface WorldRadarSnapshot {
  player: { x: number; y: number; z: number; yaw: number };
  playerBiome?: string;
  companion: { x: number; z: number; busy: boolean };
  bots: Array<{ name: string; role: BotRole; x: number; z: number }>;
  inventions: Array<{
    name: string;
    x: number;
    z: number;
    vehicleType: InventionVehicleType;
    deviceKind: InventionDeviceKind;
    machineKind?: InventionMachineKind;
  }>;
  structures: Array<{
    id: string;
    name: string;
    x1: number;
    z1: number;
    x2: number;
    z2: number;
  }>;
  contraptions?: Array<{
    name: string;
    kind: ContraptionKind;
    x: number;
    z: number;
  }>;
  explosives?: Array<{
    kind: 'tnt' | 'nuke' | 'missile';
    x: number;
    z: number;
    armed?: boolean;
  }>;
  radiationZones?: Array<{
    x: number;
    z: number;
    radius: number;
  }>;
  creatures?: Array<{
    x: number;
    z: number;
    habitat: 'sky' | 'land' | 'water';
  }>;
  timeOfDay: 'day' | 'sunset' | 'night';
  weather?: WeatherMode;
}

export interface WorldContextSnapshot {
  playerPos: { x: number; y: number; z: number };
  playerFacing: { dx: number; dz: number; cardinal: string };
  inFrontPos: { x: number; y: number; z: number };
  timeOfDay?: 'day' | 'sunset' | 'night';
  weather?: WeatherMode;
  aimTarget?: AimTargetContext;
  companionPos: { x: number; y: number; z: number };
  companionTrapped?: boolean;
  companionPerception?: string;
  worldRegionAtlas?: string;
  learnedMemorySummary?: string;
  conversationDigest?: string;
  groundHeightGrid: Array<{ x: number; z: number; y: number }>;
  placedStructuresSummary: string;
  structuresMemorySummary?: string;
  structureBlueprintsSummary?: string;
  selfCheckAudit?: string;
  lastTaskReportSummary?: string;
  companionCarrying?: string | null;
  playerCarrying?: string | null;
  activeBotsSummary?: string;
  activeInventionsSummary?: string;
  activeCreaturesSummary?: string;
  activeContraptionsSummary?: string;
  activeExplosivesSummary?: string;
  companionMode?: CompanionBehaviorMode;
  activeQueueCount?: number;
  activeTaskLabel?: string;
  activeTaskBounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  ridingVehicle?: string | null;
  ridingContraption?: string | null;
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
  | 'gemini-2.5-flash'
  | 'gemini-2.5-flash-lite'
  | 'gemini-2.5-pro'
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
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Google · Fast & Vision)',
    shortLabel: 'Gemini 2.5 Flash',
    tier: 'Tier S',
    group: 'api_cloud',
    description: 'Fast public Google Gemini model with multimodal vision & multi-step builds',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro (Google · Deep Architect)',
    shortLabel: 'Gemini 2.5 Pro',
    tier: 'Tier S+',
    group: 'api_cloud',
    description: 'High-precision Google Gemini Pro model for massive architecture & spatial logic',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (Google · Default Fast)',
    shortLabel: 'Gemini 3.1 Flash',
    tier: 'Tier S',
    group: 'api_cloud',
    description: 'Default fast Google Gemini 3.1 Flash model with reliable vision & multi-step world builds',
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
  debug?: boolean;
  selfCheck?: {
    userGoal: string;
    phase: 'mid_build' | 'final';
    bounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  };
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
  attempts?: string[];
}
