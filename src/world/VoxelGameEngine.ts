import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BLOCK_CATALOG,
  DEFAULT_GAME_SETTINGS,
  WORLD_BASE_SURFACE_Y,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  WORLD_WATER_Y,
  type AimTargetContext,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type CarriedItem,
  type CompanionAction,
  type CompanionBehaviorMode,
  type ContraptionControlAction,
  type ContraptionKind,
  type GameSettings,
  type ImageAttachment,
  type InventionDeviceKind,
  type InventionMachineKind,
  type InventionVehicleType,
  type SerializedWorldState,
  type TaskExecutionReport,
  type ToolMode,
  type WeatherMode,
  type WorldContextSnapshot,
  type WorldPreset,
  type WorldRadarSnapshot,
} from '../types/game';
import { BotManager } from './botManager';
import { CompanionActor } from './companionActor';
import { ContraptionManager, type VoxelContraption } from './contraptionSystem';
import { CreatureManager } from './creatureSystem';
import { InventionManager, type ActiveInvention } from './customObjects';
import { RedstoneSystem, type TechTriggerKind } from './redstoneSystem';
import { soundEngine, type SurfaceSoundType } from './sound';
import { createBlockMaterials, type BlockMaterialSet } from './textures';
import { coordKey, VoxelWorld, type VoxelEntry } from './voxelWorld';

// Pre-allocated scratch math objects (zero GC in render loop)
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _mouseNdc = new THREE.Vector2(0, 0);
const _pMat = new THREE.Matrix4();
const _pPos = new THREE.Vector3();
const _pQuat = new THREE.Quaternion();
const _pScale = new THREE.Vector3();
const _pColor = new THREE.Color();

export type TimeOfDay = 'day' | 'sunset' | 'night';
export type CameraMode = 'first' | 'third' | 'orbit';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: string;
  gravity: number;
  scale: number;
}

interface ActiveTntFuse {
  x: number;
  y: number;
  z: number;
  timer: number;
  duration: number;
  isNuclear?: boolean;
  blastRadius?: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
}

interface ActiveCraft {
  group: THREE.Group;
  isMissile: boolean;
  hasWarhead: boolean;
  hasNuclear: boolean;
  warheadPower?: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  speed: number;
  age: number;
  maxAge: number;
  nozzleLocalOffsets: THREE.Vector3[];
  boundingRadius: number;
  targetX?: number;
  targetY?: number;
  targetZ?: number;
  decoyed?: boolean;
}

interface ActiveProjectile {
  kind: 'cannon' | 'missile' | 'flak' | 'flare';
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  age: number;
  maxAge: number;
  targetCraftIdx?: number;
  targetPos?: { x: number; y: number; z: number };
  ownerVehicleId?: string;
}

interface RadiationZone {
  x: number;
  y: number;
  z: number;
  radius: number;
  timer: number;
  maxTimer: number;
  emitAccum: number;
}

interface ActiveBlastEffect {
  fireball: THREE.Mesh;
  fireballMat: THREE.MeshBasicMaterial;
  shockRing: THREE.Mesh;
  shockRingMat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  maxRadius: number;
}

interface ActiveMushroomCloud {
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  emitAccum: number;
  radius: number;
}

interface ActiveFallingBlock {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  maxAge: number;
  bouncesLeft: number;
  color: string;
  baseScale: number;
  vanishing: boolean;
  isWater?: boolean;
}

interface ActiveSmokePlume {
  x: number;
  y: number;
  z: number;
  timer: number;
  emitAccum: number;
  radius: number;
}

interface ActiveWaterGeyser {
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  radius: number;
  nuclear: boolean;
  emitAccum: number;
}

interface FluidDrainZone {
  x: number;
  z: number;
  rSq: number;
  expiresAt: number;
}

const MAX_PARTICLES = 750;
const MAX_FALLING_BLOCKS = 180;
const RAIN_COUNT = 420;

const NATURAL_GROUND_TYPES = new Set<BlockType>([
  'grass',
  'dirt',
  'sand',
  'stone',
]);

const FRAGILE_BLAST_TYPES = new Set<BlockType>([
  'glass',
  'tinted_glass',
  'leaves',
  'fire',
  'wool_red',
  'wool_blue',
  'wool_white',
  'pink_wool',
  'green_wool',
  'carpet_crimson',
  'patterned_rug',
  'ceiling_bulb',
  'led_panel',
  'lantern',
  'redstone_torch',
  'redstone_wire',
  'redstone_lever',
  'redstone_button',
  'redstone_plate',
]);

const OUTER_WOOD_DAMAGE_TYPES = new Set<BlockType>([
  'oak_planks',
  'birch_planks',
  'dark_oak',
  'bookshelf',
  'wood_cabinet',
  'iron_door',
  'redstone_lamp',
]);

const BOMB_EXPLOSIVE_TYPES = new Set<BlockType>(['tnt', 'nuke_core', 'uranium']);

const BOMB_CASING_TYPES = new Set<BlockType>([
  'iron',
  'gold',
  'copper',
  'slate',
  'black_concrete',
  'gray_concrete',
  'white_concrete',
  'yellow_concrete',
  'orange_concrete',
  'redstone_lamp',
  'redstone_torch',
  'redstone_button',
  'redstone_lever',
  'obsidian',
]);

const FLAMMABLE_FIRE_TYPES = new Set<BlockType>([
  'leaves',
  'oak_log',
  'oak_planks',
  'birch_planks',
  'dark_oak',
  'bookshelf',
  'wood_cabinet',
  'wool_red',
  'wool_blue',
  'wool_white',
  'pink_wool',
  'green_wool',
  'carpet_crimson',
  'patterned_rug',
]);

const SOFT_CHAR_CONSUME_TYPES = new Set<BlockType>([
  'leaves',
  'wool_red',
  'wool_blue',
  'wool_white',
  'pink_wool',
  'green_wool',
  'carpet_crimson',
  'patterned_rug',
]);

const CRAFT_EXCLUDED_TYPES = new Set<BlockType>([
  'grass',
  'dirt',
  'stone',
  'cobblestone',
  'mossy_stone',
  'sand',
  'water',
  'lava',
  'acid',
  'leaves',
  'oak_log',
  'fire',
  'redstone_lever',
  'redstone_button',
  'redstone_plate',
  'redstone_wire',
  'redstone_repeater',
  'redstone_torch',
  'iron_door',
  'weather_beacon',
]);

export interface EngineCallbacks {
  onCoordsChange?: (pos: { x: number; y: number; z: number; facing: string }) => void;
  onCompanionStatus?: (status: { busy: boolean; label: string; progress: number }) => void;
  onBehaviorModeChange?: (mode: CompanionBehaviorMode) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onFlyModeChange?: (flying: boolean) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  onBlockSelectChange?: (block: BlockType, shape?: BlockShape) => void;
  onShapeChange?: (shape: BlockShape, facing: BlockFacing) => void;
  onToolModeChange?: (mode: ToolMode) => void;
  onTimeOfDayChange?: (tod: TimeOfDay) => void;
  onWeatherChange?: (weather: WeatherMode) => void;
  onTaskReport?: (report: TaskExecutionReport) => void;
  onMidBuildCheckpoint?: (info: {
    label: string;
    progress: number;
    placed: number;
    total: number;
    bounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  }) => void;
  onLearnMemory?: (
    fact: string,
    category?: 'preference' | 'style' | 'correction' | 'location'
  ) => void;
  onTargetHintChange?: (hint: string | null) => void;
  onPlayerCarryingChange?: (item: CarriedItem | null) => void;
  onCompanionCarryingChange?: (item: CarriedItem | null) => void;
  onOpenDevice?: (device: {
    id: string;
    name: string;
    kind: Exclude<InventionDeviceKind, 'none'>;
    screenText?: string;
  }) => void;
  onVehicleStateChange?: (
    vehicle: {
      id: string;
      name: string;
      type: Exclude<InventionVehicleType, 'none'>;
      speedKmh: number;
      altitude: number;
      lockedTarget?: string | null;
      flaresReady?: boolean;
    } | null
  ) => void;
  onContraptionStateChange?: (
    contraption: {
      id: string;
      name: string;
      kind: ContraptionKind;
      floor?: number;
      totalFloors?: number;
      extended?: boolean;
      speedKmh?: number;
      piloting?: boolean;
    } | null
  ) => void;
  onFeedbackToast?: (msg: string) => void;
  onWebglError?: (msg: string | null) => void;
}

export class VoxelGameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly companionEyeCamera: THREE.PerspectiveCamera;
  private readonly companionEyeTarget: THREE.WebGLRenderTarget;
  private companionEyeCanvas: HTMLCanvasElement | null = null;
  private companionEyeBuffer: Uint8Array | null = null;
  private readonly isSoftwareGl: boolean;
  private readonly isLowPowerGpu: boolean;
  private basePixelRatio = 1;
  private currentPixelRatio = 1;
  private avgFrameMs = 16.6;
  private perfCheckAccum = 0;
  private resizeObserver: ResizeObserver | null = null;
  private readonly materialSet: BlockMaterialSet;
  public readonly world: VoxelWorld;
  public readonly companion: CompanionActor;
  public readonly inventions: InventionManager;
  public readonly contraptions: ContraptionManager;
  public readonly bots: BotManager;
  public readonly creatures: CreatureManager;
  public readonly redstone = new RedstoneSystem();
  private readonly actorPositionsScratch: THREE.Vector3[] = [];
  private readonly activeGeneratorCoordsScratch: Array<{ x: number; y: number; z: number }> = [];
  private readonly horizonMesh: THREE.Mesh;
  private readonly highlightBox: THREE.LineSegments;
  private readonly placeGhostBox: THREE.LineSegments;
  private readonly cloudsGroup = new THREE.Group();
  private readonly starsPoints: THREE.Points;
  private readonly starsMat: THREE.PointsMaterial;
  private readonly sunDisc: THREE.Mesh;
  private readonly moonDisc: THREE.Mesh;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly hearthLight: THREE.PointLight;
  private readonly skyColor = new THREE.Color('#8bc6ec');
  private isCameraSubmerged = false;
  private mapRasterCache: {
    width: number;
    height: number;
    step: number;
    rgba: Uint8ClampedArray;
    heights: Uint8Array;
    capturedAt: number;
    modCount: number;
  } | null = null;
  private readonly clock = new THREE.Clock();
  private readonly raycaster = new THREE.Raycaster();

  // First-person held block viewmodel
  private readonly viewmodelGroup = new THREE.Group();
  private readonly heldBlockViewMesh: THREE.Mesh;
  private viewSwingTimer = 0;
  private walkBobPhase = 0;
  private lastFootstepHalfCycle = 0;

  // Third-person / Orbit player voxel avatar
  private readonly playerAvatar = new THREE.Group();
  private readonly playerLeftLeg = new THREE.Group();
  private readonly playerRightLeg = new THREE.Group();
  private readonly playerLeftArm = new THREE.Group();
  private readonly playerRightArm = new THREE.Group();
  private readonly playerHead = new THREE.Group();
  private readonly playerHeldMesh: THREE.Mesh;

  // Voxel particle pool
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];

  private frameId = 0;
  private disposed = false;
  private bgWorker: Worker | null = null;
  private bgWorkerUrl: string | null = null;
  private bgFallbackTimer = 0;
  private lastBgTickMs = 0;
  private totalSimElapsed = 0;

  // Player state
  public readonly playerPos = new THREE.Vector3(0, WORLD_BASE_SURFACE_Y + 2.5, 6);
  private readonly playerVel = new THREE.Vector3(0, 0, 0);
  private visualEyeY = WORLD_BASE_SURFACE_Y + 2.5 + 1.62;
  private yaw = 0;
  private pitch = -0.08;
  private targetYaw = 0;
  private targetPitch = -0.08;
  private onGround = false;
  private wasOnGround = false;
  private wasInWater = false;
  private airFallPeakY = WORLD_BASE_SURFACE_Y + 2.5;
  public flyMode = false;
  public cameraMode: CameraMode = 'first';
  private thirdPersonDist = 5.6;
  private orbitDist = 13.0;
  private smoothCamDist = 5.6;
  public selectedBlock: BlockType = 'oak_planks';
  public selectedShape: BlockShape = 'cube';
  public selectedFacing: BlockFacing = 'n';
  public toolMode: ToolMode = 'auto';
  public timeOfDay: TimeOfDay = 'day';
  public weatherMode: WeatherMode = 'clear';
  public settings: GameSettings = { ...DEFAULT_GAME_SETTINGS };
  public playerCarriedItem: CarriedItem | null = null;
  public ridingInventionId: string | null = null;
  public ridingContraptionId: string | null = null;
  private carriedInvPreviewMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.45 });
  private lastTaskReportSummary = '';
  private lastTargetHint: string | null = null;
  private lastVehicleEmit = 0;
  private lastContraptionEmit = 0;

  // Dynamic pooled lighting, water wave shader uniform, vehicle combat & fallout state
  private readonly horizonWaterTimeUniform = { value: 0 };
  private readonly dynamicLights: THREE.PointLight[] = [];
  private readonly dynamicLightTargets: Array<{
    x: number;
    y: number;
    z: number;
    color: string;
    intensity: number;
    distance: number;
  }> = [];
  private dynamicLightScanAccum = 0;
  private readonly sunBaseOffset = new THREE.Vector3(24, 38, 18);
  private cannonCooldown = 0;
  private missileCooldown = 0;
  private flareCooldown = 0;
  private lockedTargetLabel: string | null = null;
  private lockedTargetPos: { x: number; y: number; z: number } | null = null;
  private lastRadiationWarnAt = -30;

  // Technology, Weather, Fire, Chemistry, Nuclear Bomb & Rocket/Missile runtime state
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly rainOffsets: Array<{ ox: number; oy: number; oz: number; speed: number }> = [];
  private readonly blastLight: THREE.PointLight;
  private blastLightIntensity = 0;
  private cameraShakeIntensity = 0;
  private blastExposureBoost = 0;
  private lightningTimer = 6;
  private lightningFlash = 0;
  private techScanAccum = 0;
  private fluidAccum = 0;
  private chemistryAccum = 0;
  private springBounceCooldown = 0;
  private hazardToastCooldown = 0;
  private wildlifeReplenishAccum = 0;
  private readonly fluidQueue: Array<{ x: number; y: number; z: number }> = [];
  private readonly fluidInQueue = new Set<string>();
  private readonly fluidFlowDist = new Map<string, number>();
  private readonly activeTntFuses: ActiveTntFuse[] = [];
  private readonly activeCrafts: ActiveCraft[] = [];
  private readonly activeBlasts: ActiveBlastEffect[] = [];
  private readonly activeMushroomClouds: ActiveMushroomCloud[] = [];
  private readonly activeFallingBlocks: ActiveFallingBlock[] = [];
  private readonly activeSmokePlumes: ActiveSmokePlume[] = [];
  private readonly activeWaterGeysers: ActiveWaterGeyser[] = [];
  private readonly activeProjectiles: ActiveProjectile[] = [];
  private readonly activeRadiationZones: RadiationZone[] = [];
  private readonly fluidDrainZones: FluidDrainZone[] = [];
  private fluidSimTime = 0;

  // Input state
  private readonly keys = new Set<string>();
  private readonly virtualKeys = new Set<string>();
  private virtualMoveF = 0;
  private virtualMoveR = 0;
  private isDraggingLook = false;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerNdcX = 0;
  private pointerNdcY = 0;
  private hasPointerHover = false;
  private lastCoordsEmit = 0;
  private lastCoordsKey = '';
  private companionLabelEl: HTMLElement | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const gpuInfo = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const probe =
          probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
        if (!probe) return { software: true, lowPower: true };
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param) ?? '');
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        const software = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        const lowPower =
          software ||
          /Intel\(R\)\s*(?:UHD|HD|Iris)|AMD Radeon\(TM\)\s*Graphics|Vega|Mali|Adreno|Apple\s*GPU/i.test(
            gpu
          );
        return { software, lowPower };
      } catch {
        return { software: true, lowPower: true };
      }
    })();
    this.isSoftwareGl = gpuInfo.software;
    this.isLowPowerGpu = gpuInfo.lowPower;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const createSafeRenderer = (): THREE.WebGLRenderer => {
      const attempts: THREE.WebGLRendererParameters[] = [
        {
          antialias: !this.isSoftwareGl && !this.isLowPowerGpu,
          powerPreference: this.isLowPowerGpu ? 'default' : 'high-performance',
        },
        {
          antialias: false,
          powerPreference: 'default',
        },
        {
          antialias: false,
          failIfMajorPerformanceCaveat: false,
        },
      ];
      let lastErr: unknown = null;
      for (const opts of attempts) {
        try {
          return new THREE.WebGLRenderer(opts);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr instanceof Error
        ? lastErr
        : new Error('WebGL could not be initialized on this display.');
    };

    this.renderer = createSafeRenderer();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    const rawDpr = window.devicePixelRatio || 1;
    this.basePixelRatio = this.isSoftwareGl
      ? 1
      : this.isLowPowerGpu
        ? Math.min(rawDpr, 1.0)
        : Math.min(rawDpr, 1.25);
    this.currentPixelRatio = this.basePixelRatio;
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this.skyColor;
    this.scene.fog = new THREE.Fog(this.skyColor.getHex(), 95, 320);

    this.camera = new THREE.PerspectiveCamera(70, width / height, 0.08, 560);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.companionEyeCamera = new THREE.PerspectiveCamera(84, 320 / 180, 0.12, 280);
    this.companionEyeTarget = new THREE.WebGLRenderTarget(320, 180, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    });

    try {
      const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmremGenerator.dispose();
    } catch {
      // Non-fatal fallback if PMREM texture generation is unsupported on driver
    }

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight('#d6f0ff', '#544634', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 1.65);
    this.sunLight.position.set(52, 108, 42);
    this.sunLight.target.position.set(0, WORLD_BASE_SURFACE_Y, 0);
    this.scene.add(this.sunLight.target);
    this.sunLight.castShadow = !this.isSoftwareGl;
    const shadowRes = this.isSoftwareGl || this.isLowPowerGpu ? 1024 : 1536;
    this.sunLight.shadow.mapSize.width = shadowRes;
    this.sunLight.shadow.mapSize.height = shadowRes;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 280;
    const d = 88;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    const rim = new THREE.DirectionalLight('#b7dcff', 0.42);
    rim.position.set(-34, 56, -36);
    this.scene.add(rim);

    // Warm lantern light near spawn
    this.hearthLight = new THREE.PointLight('#ffb74d', 2.4, 14, 1.8);
    this.hearthLight.position.set(8, WORLD_BASE_SURFACE_Y + 4.2, -6);
    this.scene.add(this.hearthLight);

    // Dynamic explosion & rocket flash point light (zero shader recompilation at runtime)
    this.blastLight = new THREE.PointLight('#ff9800', 0, 56, 1.35);
    this.scene.add(this.blastLight);

    // Pre-allocated pool of dynamic PointLights for emissive bulbs, lanterns, fires, & radiation zones
    const poolCount = this.isSoftwareGl || this.isLowPowerGpu ? 3 : 5;
    for (let i = 0; i < poolCount; i++) {
      const pl = new THREE.PointLight('#ffd28a', 0, 15, 1.6);
      this.scene.add(pl);
      this.dynamicLights.push(pl);
      this.dynamicLightTargets.push({
        x: 0,
        y: -999,
        z: 0,
        color: '#ffd28a',
        intensity: 0,
        distance: 15,
      });
    }

    // Starfield for night mode
    const starCount = 440;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.15 + Math.random() * 0.85);
      const r = 380;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starsMat = new THREE.PointsMaterial({
      color: '#e2e8f0',
      size: 1.0,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.starsPoints = new THREE.Points(starsGeo, this.starsMat);
    this.scene.add(this.starsPoints);

    // Celestial Sun & Moon discs (high-altitude sky landmarks, fog-immune)
    const sunGeo = new THREE.CircleGeometry(22, 24);
    const sunMat = new THREE.MeshBasicMaterial({
      color: '#fef08a',
      fog: false,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    this.sunDisc = new THREE.Mesh(sunGeo, sunMat);
    this.sunDisc.position.set(170, 260, 125);
    this.sunDisc.lookAt(0, WORLD_BASE_SURFACE_Y, 0);
    this.scene.add(this.sunDisc);

    const moonGeo = new THREE.CircleGeometry(16, 20);
    const moonMat = new THREE.MeshBasicMaterial({
      color: '#dbeafe',
      fog: false,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    this.moonDisc = new THREE.Mesh(moonGeo, moonMat);
    this.moonDisc.position.set(-150, 235, 165);
    this.moonDisc.lookAt(0, WORLD_BASE_SURFACE_Y, 0);
    this.moonDisc.visible = false;
    this.scene.add(this.moonDisc);

    // Block materials & voxel world
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.materialSet = createBlockMaterials(maxAniso);
    this.world = new VoxelWorld(this.materialSet);
    this.scene.add(this.world.group);

    // Distant ocean skirt strictly outside the 417x417 world with animated wave shimmer
    const outerHalf = 700;
    const innerMin = WORLD_MIN_XZ - 0.5;
    const innerMax = WORLD_MAX_XZ + 0.5;
    const horizonShape = new THREE.Shape();
    horizonShape.moveTo(-outerHalf, -outerHalf);
    horizonShape.lineTo(outerHalf, -outerHalf);
    horizonShape.lineTo(outerHalf, outerHalf);
    horizonShape.lineTo(-outerHalf, outerHalf);
    horizonShape.closePath();

    const worldHole = new THREE.Path();
    worldHole.moveTo(innerMin, innerMin);
    worldHole.lineTo(innerMin, innerMax);
    worldHole.lineTo(innerMax, innerMax);
    worldHole.lineTo(innerMax, innerMin);
    worldHole.closePath();
    horizonShape.holes.push(worldHole);

    const horizonGeo = new THREE.ShapeGeometry(horizonShape);
    horizonGeo.rotateX(-Math.PI / 2);
    const horizonMat = new THREE.MeshStandardMaterial({
      color: '#2569b8',
      roughness: 0.22,
      metalness: 0.14,
    });
    const hUniform = this.horizonWaterTimeUniform;
    horizonMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterTime = hUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vHorizonWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vHorizonWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWaterTime;
           varying vec3 vHorizonWorldPos;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float hw1 = sin(vHorizonWorldPos.x * 0.28 + uWaterTime * 1.45) * cos(vHorizonWorldPos.z * 0.24 - uWaterTime * 1.15);
           float hw2 = sin((vHorizonWorldPos.x + vHorizonWorldPos.z) * 0.18 + uWaterTime * 1.9);
           float crest = smoothstep(0.45, 0.98, (hw1 + hw2) * 0.5);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.78, 0.98), crest * 0.34);`
        );
    };
    horizonMat.customProgramCacheKey = () => 'horizon_water_waves_v1';
    this.horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    this.horizonMesh.position.y = WORLD_WATER_Y - 0.05;
    this.horizonMesh.receiveShadow = false;
    this.scene.add(this.horizonMesh);

    this.inventions = new InventionManager(this.scene);
    this.contraptions = new ContraptionManager(this.scene);
    this.bots = new BotManager(this.scene);
    this.creatures = new CreatureManager(this.scene);
    this.creatures.populateNaturalWildlife(this.world);
    this.bots.extraCollidesAt = (px, py, pz, r, h) =>
      this.inventions.collidesWithCapsule(px, py, pz, r, h) ||
      this.contraptions.collidesWithCapsule(px, py, pz, r, h);
    this.bots.onBlockEffect = (x, y, z, color, count = 5) => {
      this.spawnBlockParticles(x, y, z, color, count);
      this.enqueueFluidNeighbors(Math.round(x), Math.round(y), Math.round(z));
    };
    this.bots.onPlaySound = (kind, x, y, z) => {
      if (Math.hypot(x - this.playerPos.x, y - this.playerPos.y, z - this.playerPos.z) > 26) {
        return;
      }
      if (kind === 'place') soundEngine.playPlace(0.08);
      else if (kind === 'break') soundEngine.playBreak();
      else if (kind === 'splash') soundEngine.playSplash();
      else if (kind === 'ignite') soundEngine.playIgnite();
    };
    this.bots.onUseBlock = (x, y, z) => {
      this.interactRedstoneWithLabel(x, y, z);
    };

    this.buildClouds();

    // First-person held block viewmodel attached to camera
    const armGeo = new THREE.BoxGeometry(0.14, 0.14, 0.42);
    const armMat = new THREE.MeshStandardMaterial({
      color: '#d9b193',
      roughness: 0.78,
    });
    const armMesh = new THREE.Mesh(armGeo, armMat);
    armMesh.position.set(0.11, -0.09, 0.14);
    armMesh.rotation.set(0.25, -0.22, 0);

    const heldGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    this.heldBlockViewMesh = new THREE.Mesh(
      heldGeo,
      this.materialSet.materials[this.selectedBlock]
    );
    this.heldBlockViewMesh.position.set(0, 0, 0);
    this.heldBlockViewMesh.rotation.set(0.12, 0.55, 0.08);

    this.viewmodelGroup.add(armMesh, this.heldBlockViewMesh);
    this.viewmodelGroup.position.set(0.36, -0.31, -0.52);
    this.camera.add(this.viewmodelGroup);

    // Build Player 3D Voxel Avatar (visible in 3rd-person & orbit modes)
    this.playerHeldMesh = this.buildPlayerAvatar();
    this.playerAvatar.visible = false;
    this.scene.add(this.playerAvatar);

    // Voxel particle pool
    const pGeo = new THREE.BoxGeometry(0.15, 0.15, 0.15);
    const pMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.85,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.5,
        color: '#ffffff',
        gravity: 12,
        scale: 1,
      });
    }

    // Rain / Storm LineSegments renderer (zero GC per frame)
    this.rainPositions = new Float32Array(RAIN_COUNT * 6);
    for (let i = 0; i < RAIN_COUNT; i++) {
      const ox = (Math.random() - 0.5) * 34;
      const oy = Math.random() * 22;
      const oz = (Math.random() - 0.5) * 34;
      const speed = 17 + Math.random() * 7;
      this.rainOffsets.push({ ox, oy, oz, speed });
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.52,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // Companion actor
    this.companion = new CompanionActor(this.scene, maxAniso);
    this.companion.spawnAt(0, 0, this.world);
    this.companion.onStatusChange = (status) => {
      this.callbacks.onCompanionStatus?.(status);
    };
    this.companion.onSelfRecover = (msg) => {
      this.callbacks.onFeedbackToast?.(msg);
    };
    this.companion.onBehaviorModeChange = (mode) => {
      this.callbacks.onBehaviorModeChange?.(mode);
    };
    this.companion.onCarryingChange = (item) => {
      this.callbacks.onCompanionCarryingChange?.(item);
    };
    this.companion.onUseBlock = (x, y, z) => {
      return this.interactRedstoneWithLabel(x, y, z);
    };
    this.companion.onFindDeviceCoords = (targetName) => {
      const dev = this.inventions.findDevice(
        targetName,
        this.companion.group.position.x,
        this.companion.group.position.z
      );
      return dev ? { x: dev.x, z: dev.z } : null;
    };
    this.companion.onUseDevice = (act) => {
      return this.operateInventionDeviceByAI(act);
    };
    this.companion.onPickUpInventionNear = (x, _y, z) => {
      const nearest = this.inventions.items.find(
        (inv) => Math.hypot(inv.x - x, inv.z - z) <= 3.0
      );
      if (!nearest) return null;
      const removed = this.inventions.removeById(nearest.id);
      if (!removed) return null;
      return {
        kind: 'invention',
        name: removed.name,
        yawDeg: removed.yawDeg,
        vehicleType: removed.vehicleType,
        deviceKind: removed.deviceKind,
        machineKind: removed.machineKind,
        primaryColor: removed.primaryColor,
        screenText: removed.screenText,
        parts: removed.parts,
      };
    };
    this.companion.onDropInvention = (item, x, z) => {
      this.inventions.spawnInvention(
        {
          name: item.name,
          x,
          z,
          yawDeg: item.yawDeg,
          vehicleType: item.vehicleType,
          deviceKind: item.deviceKind,
          machineKind: item.machineKind,
          primaryColor: item.primaryColor,
          screenText: item.screenText,
          parts: item.parts,
        },
        this.world
      );
    };
    this.companion.onBlockEffect = (x, y, z, color) => {
      this.spawnBlockParticles(x, y, z, color, 7);
      this.redstone.markDirty();
      this.enqueueFluidNeighbors(Math.round(x), Math.round(y), Math.round(z));
    };
    this.companion.onSpawnInvention = (act) => {
      this.inventions.spawnInvention(act, this.world);
    };
    this.companion.onSpawnCreature = (act) => {
      const isBird = ['eagle', 'parrot', 'pigeon', 'owl', 'seagull', 'duck'].includes(act.species);
      const isWater = ['fish', 'clownfish', 'shark', 'dolphin', 'turtle'].includes(act.species);
      let spawnX = act.x;
      let spawnZ = act.z;
      let spawnY = act.y;
      if (isBird) {
        const surf = this.world.getSurfaceY(Math.round(spawnX), Math.round(spawnZ));
        spawnY = Math.max(spawnY ?? surf + 12, surf + 10);
      } else if (isWater) {
        let foundWater: { x: number; y: number; z: number } | null = null;
        for (let r = 0; r <= 24 && !foundWater; r += 3) {
          for (let a = 0; a < 8 && !foundWater; a++) {
            const ang = (a / 8) * Math.PI * 2;
            const wx = Math.round(spawnX + Math.cos(ang) * r);
            const wz = Math.round(spawnZ + Math.sin(ang) * r);
            for (let wy = WORLD_WATER_Y + 2; wy >= 4; wy--) {
              if (this.world.getBlock(wx, wy, wz)?.type === 'water') {
                foundWater = { x: wx + 0.5, y: wy - 0.35, z: wz + 0.5 };
                break;
              }
            }
          }
        }
        if (foundWater) {
          spawnX = foundWater.x;
          spawnY = foundWater.y;
          spawnZ = foundWater.z;
        } else {
          spawnY = WORLD_WATER_Y;
        }
      } else {
        const surf = this.world.getSurfaceY(Math.round(spawnX), Math.round(spawnZ));
        spawnY = Math.max(surf + 1.02, spawnY ?? surf + 1.02);
      }
      const c = this.creatures.spawnCreature({
        species: act.species,
        name: act.name,
        x: spawnX,
        y: spawnY,
        z: spawnZ,
        color: act.color,
        scale: act.scale,
        behavior: act.behavior,
      });
      this.spawnBlockParticles(spawnX, spawnY + 0.5, spawnZ, c.colorHex, 8);
      return `creature:${c.name}(${c.species})`;
    };
    this.companion.onCommandCreatures = (act) => {
      const affected = this.creatures.commandCreatures({
        command: act.command,
        species: act.species,
        targetName: act.targetName,
        x: act.x,
        y: act.y,
        z: act.z,
      });
      return `creatures:${act.command}(${affected})`;
    };
    this.companion.onSpawnBot = (act) => {
      const bot = this.bots.spawnBot(act, this.world);
      return `bot:${bot.name}(${bot.role}/${bot.skill})`;
    };
    this.companion.onCommandBots = (act) => {
      const affected = this.bots.commandBots(act, this.world);
      return `bots:${act.command}(${affected}${act.targetName ? `:${act.targetName}` : ''}${act.task ? `:${act.task}` : ''})`;
    };
    this.companion.onSetWeather = (weather, extinguishFires = weather !== 'clear', reason) => {
      const dousedBefore = this.setWeatherMode(weather);
      if (weather !== 'clear' && extinguishFires !== false) {
        let doused = dousedBefore;
        doused += this.extinguishOpenFiresAround(
          Math.round(this.companion.group.position.x),
          Math.round(this.companion.group.position.y),
          Math.round(this.companion.group.position.z),
          64
        );
        if (doused > 0) {
          this.world.syncMeshes();
          this.redstone.markDirty();
          soundEngine.playSplash();
          this.callbacks.onFeedbackToast?.(
            `AI triggered ${weather} — extinguished ${doused} fires`
          );
          return `weather:${weather} (extinguished ${doused} fires${reason ? `, ${reason}` : ''})`;
        }
      }
      return `weather:${weather}${reason ? ` (${reason})` : ''}`;
    };
    this.companion.onClearElements = (act) => {
      return this.clearElementsByAI(act);
    };
    this.companion.onClearFluidBox = (x1, y1, z1, x2, y2, z2, onlyTypes) => {
      return this.clearFluidBoxInstant(x1, y1, z1, x2, y2, z2, onlyTypes);
    };
    this.companion.onDetonate = (act) => {
      return this.detonateByAI(act);
    };
    this.companion.onBuildComplete = (label, x, y, z) => {
      this.world.registerLandmark(label, x, y, z, label);
    };
    this.companion.onTaskReport = (report) => {
      const autoSwitchMsg = this.maybeAutoWireBombLine(report);
      const autoDoorMsg = this.maybeEnsureBuildingEntrance(report);
      const mats = Object.entries(report.materials)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([t, c]) => `${t}:${c}`)
        .join(', ');
      const b = report.bounds
        ? `bounds=(${report.bounds.x1},${report.bounds.y1},${report.bounds.z1})..(${report.bounds.x2},${report.bounds.y2},${report.bounds.z2})`
        : '';
      this.lastTaskReportSummary = `[${report.status}] "${report.label}": placed=${report.blocksPlaced}, removed=${report.blocksRemoved}, replaced=${report.blocksReplaced}${mats ? `, mats=[${mats}]` : ''}${b ? `, ${b}` : ''}${report.spawned.length ? `, spawned=[${report.spawned.join(',')}]` : ''}${report.interactions.length ? `, actions=[${report.interactions.join(',')}]` : ''}${autoSwitchMsg ? `, ${autoSwitchMsg}` : ''}${autoDoorMsg ? `, ${autoDoorMsg}` : ''}`;
      this.callbacks.onTaskReport?.(report);
    };
    this.companion.onMidBuildCheckpoint = (info) => {
      this.callbacks.onMidBuildCheckpoint?.(info);
    };
    this.companion.onLearnMemory = (fact, category) => {
      this.callbacks.onLearnMemory?.(fact, category);
    };
    this.companion.onCreateContraption = (act) => {
      const c = this.contraptions.createContraption(
        {
          kind: act.contraptionKind,
          name: act.name,
          x: act.x,
          y: act.y,
          z: act.z,
          facing: act.facing,
          captureExisting: act.captureExisting,
          floors: act.floors,
          length: act.length,
        },
        this.world
      );
      this.contraptions.bindMaterials(this.materialSet);
      this.redstone.markDirty();
      this.spawnBlockParticles(c.x, c.y + 1.2, c.z, '#38bdf8', 16);
      this.callbacks.onFeedbackToast?.(
        `Assembled ${c.kind} "${c.name}" (${c.blocks.length} moving blocks)`
      );
      return `contraption:${c.name}(${c.kind},${c.blocks.length}b)`;
    };
    this.companion.onControlContraption = (act) => {
      const msg = this.contraptions.control(act.targetName, act.action, {
        floor: act.floor,
        x: act.x,
        z: act.z,
        nearX: act.x ?? this.companion.group.position.x,
        nearZ: act.z ?? this.companion.group.position.z,
      });
      if (!msg) return 'No matching ship/train/bridge/elevator found';
      soundEngine.playContraptionChime();
      this.callbacks.onFeedbackToast?.(msg);
      return msg;
    };
    this.companion.extraCollidesAt = (px, py, pz, r, h) =>
      this.inventions.collidesWithCapsule(px, py, pz, r, h) ||
      this.contraptions.collidesWithCapsule(px, py, pz, r, h);

    const spawnGround = this.world.getSurfaceY(0, 6);
    this.playerPos.set(0, spawnGround + 0.5, 6);
    this.visualEyeY = this.playerPos.y + 1.62;

    // Block target wireframe highlight + placement ghost
    const hlGeo = new THREE.BoxGeometry(1.015, 1.015, 1.015);
    const hlEdges = new THREE.EdgesGeometry(hlGeo);
    hlGeo.dispose();
    this.highlightBox = new THREE.LineSegments(
      hlEdges,
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92 })
    );
    this.highlightBox.visible = false;
    this.scene.add(this.highlightBox);

    const ghostGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
    const ghostEdges = new THREE.EdgesGeometry(ghostGeo);
    ghostGeo.dispose();
    this.placeGhostBox = new THREE.LineSegments(
      ghostEdges,
      new THREE.LineBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.7 })
    );
    this.placeGhostBox.visible = false;
    this.scene.add(this.placeGhostBox);

    this.bindEvents();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(container);
    }
    this.initBackgroundWorker();
    this.syncCamera(0.016, false);
    this.tick();
  }

  private buildClouds() {
    const cloudGeo = new THREE.BoxGeometry(1, 0.7, 1);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 1,
      metalness: 0,
    });
    const clusters = [
      { x: -162, y: WORLD_BASE_SURFACE_Y + 37, z: -158, w: 16, d: 9 },
      { x: 158, y: WORLD_BASE_SURFACE_Y + 36, z: -148, w: 15, d: 8 },
      { x: -152, y: WORLD_BASE_SURFACE_Y + 35, z: 148, w: 15, d: 8 },
      { x: 154, y: WORLD_BASE_SURFACE_Y + 38, z: 152, w: 16, d: 9 },
      { x: -102, y: WORLD_BASE_SURFACE_Y + 34, z: -92, w: 14, d: 8 },
      { x: -58, y: WORLD_BASE_SURFACE_Y + 32, z: -52, w: 12, d: 7 },
      { x: 28, y: WORLD_BASE_SURFACE_Y + 34, z: -42, w: 13, d: 7 },
      { x: 96, y: WORLD_BASE_SURFACE_Y + 36, z: -76, w: 15, d: 8 },
      { x: -24, y: WORLD_BASE_SURFACE_Y + 33, z: 42, w: 11, d: 6 },
      { x: 52, y: WORLD_BASE_SURFACE_Y + 35, z: 46, w: 13, d: 7 },
      { x: -98, y: WORLD_BASE_SURFACE_Y + 35, z: 82, w: 14, d: 8 },
      { x: 6, y: WORLD_BASE_SURFACE_Y + 32, z: -104, w: 12, d: 7 },
      { x: -82, y: WORLD_BASE_SURFACE_Y + 33, z: 12, w: 11, d: 6 },
      { x: 88, y: WORLD_BASE_SURFACE_Y + 34, z: -10, w: 13, d: 7 },
      { x: 24, y: WORLD_BASE_SURFACE_Y + 36, z: 98, w: 14, d: 7 },
    ];
    for (const c of clusters) {
      const mesh = new THREE.Mesh(cloudGeo, cloudMat);
      mesh.position.set(c.x, c.y, c.z);
      mesh.scale.set(c.w, 1, c.d);
      this.cloudsGroup.add(mesh);
    }
    this.scene.add(this.cloudsGroup);
  }

  private buildPlayerAvatar(): THREE.Mesh {
    const skinMat = new THREE.MeshStandardMaterial({ color: '#e2b594', roughness: 0.78 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#271c15', roughness: 0.9 });
    const jacketMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.72 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.55 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.88 });
    const bootMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5 });

    const legGeo = new THREE.BoxGeometry(0.24, 0.68, 0.24);
    const makeLeg = (pivot: THREE.Group, x: number) => {
      pivot.position.set(x, 0.7, 0);
      const mesh = new THREE.Mesh(legGeo, pantsMat);
      mesh.position.y = -0.34;
      mesh.castShadow = true;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.16, 0.27), bootMat);
      boot.position.set(0, -0.62, 0.01);
      pivot.add(mesh, boot);
      this.playerAvatar.add(pivot);
    };
    makeLeg(this.playerLeftLeg, -0.13);
    makeLeg(this.playerRightLeg, 0.13);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.72, 0.26), jacketMat);
    torso.position.set(0, 1.06, 0);
    torso.castShadow = true;
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.1, 0.28), trimMat);
    belt.position.set(0, 0.78, 0);
    this.playerAvatar.add(torso, belt);

    const armGeo = new THREE.BoxGeometry(0.2, 0.62, 0.2);
    const makeArm = (pivot: THREE.Group, x: number) => {
      pivot.position.set(x, 1.38, 0);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.38, 0.21), jacketMat);
      sleeve.position.y = -0.18;
      sleeve.castShadow = true;
      const hand = new THREE.Mesh(armGeo, skinMat);
      hand.scale.set(0.9, 0.45, 0.9);
      hand.position.y = -0.48;
      pivot.add(sleeve, hand);
      this.playerAvatar.add(pivot);
    };
    makeArm(this.playerLeftArm, -0.36);
    makeArm(this.playerRightArm, 0.36);

    const heldMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.24, 0.24),
      this.materialSet.materials[this.selectedBlock]
    );
    heldMesh.position.set(0, -0.58, -0.14);
    this.playerRightArm.add(heldMesh);

    this.playerHead.position.set(0, 1.44, 0);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
    head.position.y = 0.23;
    head.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.5), hairMat);
    cap.position.set(0, 0.42, 0);
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#0f172a' });
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.04), eyeMat);
    eyeL.position.set(-0.1, 0.24, -0.23);
    const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.04), eyeMat);
    eyeR.position.set(0.1, 0.24, -0.23);
    this.playerHead.add(head, cap, eyeL, eyeR);
    this.playerAvatar.add(this.playerHead);

    return heldMesh;
  }

  public setSelectedBlock(block: BlockType) {
    this.selectedBlock = block;
    this.syncPlayerHeldVisual();
  }

  private syncPlayerHeldVisual() {
    if (this.playerCarriedItem) {
      if (this.playerCarriedItem.kind === 'block') {
        const mat = this.materialSet.materials[this.playerCarriedItem.type];
        this.heldBlockViewMesh.material = mat;
        this.playerHeldMesh.material = mat;
      } else {
        this.carriedInvPreviewMat.color.set(
          this.playerCarriedItem.parts[0]?.color ?? '#38bdf8'
        );
        this.heldBlockViewMesh.material = this.carriedInvPreviewMat;
        this.playerHeldMesh.material = this.carriedInvPreviewMat;
      }
      return;
    }
    const mat = this.materialSet.materials[this.selectedBlock];
    this.heldBlockViewMesh.material = mat;
    this.playerHeldMesh.material = mat;
  }

  public getPlayerCarriedLabel(): string | null {
    if (!this.playerCarriedItem) return null;
    if (this.playerCarriedItem.kind === 'block') {
      return BLOCK_CATALOG[this.playerCarriedItem.type]?.label ?? this.playerCarriedItem.type;
    }
    return this.playerCarriedItem.name;
  }

  public setSelectedShape(shape: BlockShape) {
    this.selectedShape = shape;
    this.callbacks.onShapeChange?.(this.selectedShape, this.selectedFacing);
  }

  public rotateFacing(): BlockFacing {
    const order: BlockFacing[] = ['n', 'e', 's', 'w'];
    this.selectedFacing = order[(order.indexOf(this.selectedFacing) + 1) % order.length];
    this.callbacks.onShapeChange?.(this.selectedShape, this.selectedFacing);
    return this.selectedFacing;
  }

  public cycleToolMode(): ToolMode {
    const order: ToolMode[] = ['auto', 'mine', 'place', 'use', 'pick'];
    const next = order[(order.indexOf(this.toolMode) + 1) % order.length];
    this.toolMode = next;
    this.callbacks.onToolModeChange?.(next);
    return next;
  }

  public updateDeviceScreen(id: string, title: string, lines: string[], rawText?: string) {
    this.inventions.updateDeviceScreen(id, title, lines, rawText);
  }

  public toggleAllRedstoneLevers(turnOn?: boolean): number {
    const activeSet = new Set(this.redstone.exportState().levers);
    let changed = 0;
    for (const b of this.world.getRedstoneEntries()) {
      if (b.type !== 'redstone_lever') continue;
      const key = `${b.x},${b.y},${b.z}`;
      const isCurrentlyOn = activeSet.has(key);
      if (turnOn === undefined || isCurrentlyOn !== turnOn) {
        this.redstone.interactAt(b.x, b.y, b.z, this.world);
        changed++;
      }
    }
    if (changed > 0) {
      this.world.syncMeshes();
      soundEngine.playChime();
    }
    return changed;
  }

  public getWorldDiagnosticLines(): string[] {
    const mem = this.world.structureMemory.slice(-3).map((s) => `${s.name}(${s.blocksPlaced})`);
    const leversOn = this.redstone.exportState().levers.length;
    return [
      `POS ${Math.round(this.playerPos.x)},${Math.round(this.playerPos.y)},${Math.round(this.playerPos.z)} TIME:${this.timeOfDay.toUpperCase()} WX:${this.weatherMode.toUpperCase()}`,
      `STRUCTURES:${this.world.structureMemory.length} INVENTIONS:${this.inventions.items.length} BOTS:${this.bots.bots.length}`,
      `LEVERS_ON:${leversOn} COMP:${this.companion.behaviorMode.toUpperCase()}`,
      mem.length > 0 ? `RECENT:${mem.join(' ').slice(0, 32)}` : 'NO RECENT STRUCTURES',
    ];
  }

  public executeWorldDeviceCommand(rawCmd: string): string[] {
    const clean = rawCmd.trim();
    const low = clean.toLowerCase();
    if (!low || low === 'help') {
      return [
        'COMMANDS: status | switches on | switches off | time day|sunset|night',
        '          weather clear|rain|storm | nuke | come | stop',
      ];
    }
    if (low === 'status' || low === 'diag' || low === 'diagnostics') {
      return this.getWorldDiagnosticLines();
    }
    if (low === 'switches on' || low === 'power on' || low === 'lights on') {
      const n = this.toggleAllRedstoneLevers(true);
      return [`SWITCHES ENABLED: ${n} LEVER(S) SWITCHED ON`];
    }
    if (low === 'switches off' || low === 'power off' || low === 'lights off') {
      const n = this.toggleAllRedstoneLevers(false);
      return [`SWITCHES DISABLED: ${n} LEVER(S) SWITCHED OFF`];
    }
    if (low.startsWith('time ')) {
      const arg = low.slice(5).trim();
      if (arg === 'day' || arg === 'sunset' || arg === 'night') {
        this.setTimeOfDay(arg);
        return [`TIME SET TO ${arg.toUpperCase()}`];
      }
      return ['INVALID TIME (USE: day | sunset | night)'];
    }
    if (low === 'weather' || low.startsWith('weather ')) {
      const arg = low === 'weather' ? '' : low.slice(8).trim();
      if (arg === 'clear' || arg === 'rain' || arg === 'storm') {
        this.setWeatherMode(arg);
        return [`WEATHER SET TO ${arg.toUpperCase()}`];
      }
      const next = this.cycleWeatherMode();
      return [`WEATHER CYCLED TO ${next.toUpperCase()}`];
    }
    if (low === 'nuke' || low === 'detonate') {
      const px = Math.round(this.playerPos.x);
      const py = Math.round(this.playerPos.y);
      const pz = Math.round(this.playerPos.z);
      let triggered = 0;
      for (let r = 0; r <= 48 && triggered === 0; r += 8) {
        const minX = px - Math.max(8, r);
        const maxX = px + Math.max(8, r);
        const minZ = pz - Math.max(8, r);
        const maxZ = pz + Math.max(8, r);
        for (let x = minX; x <= maxX && triggered < 2; x++) {
          for (let z = minZ; z <= maxZ && triggered < 2; z++) {
            for (let y = Math.max(1, py - 14); y <= Math.min(WORLD_MAX_Y, py + 28); y++) {
              const blk = this.world.getBlock(x, y, z);
              if (blk?.type === 'nuke_core') {
                if (this.igniteNukeAt(x, y, z)) triggered++;
              } else if (blk?.type === 'thruster') {
                if (this.launchThrusterAt(x, y, z)) triggered++;
              }
            }
          }
        }
      }
      if (triggered > 0) {
        return [`REMOTE DETONATION TRIGGERED (${triggered} CORE/THRUSTER)`];
      }
      return ['NO ARMED NUKE_CORE OR THRUSTER WITHIN 48M'];
    }
    if (low === 'come' || low === 'summon') {
      this.callCompanionToPlayer();
      return ['COMPANION SUMMONED TO PLAYER'];
    }
    if (low === 'stop' || low === 'halt') {
      this.companion.cancelQueue(this.world, true);
      return ['COMPANION TASK QUEUE HALTED'];
    }
    if (low.startsWith('turret')) {
      const turrets = this.inventions.items.filter((i) => i.machineKind === 'turret');
      if (turrets.length === 0) return ['NO TURRET BUILT IN WORLD'];
      if (/stop|off|hold|standby/.test(low)) {
        for (const t of turrets) {
          t.turretMode = 'hold';
          t.turretTarget = undefined;
          this.inventions.toggleMachine(t.id, false);
        }
        return [`${turrets.length} TURRET(S) SET TO STANDBY`];
      }
      const coords = low.match(/-?\d+/g);
      if (/fire|shoot|strike|attack/.test(low) && coords && coords.length >= 2) {
        const tx = THREE.MathUtils.clamp(Number(coords[0]), WORLD_MIN_XZ, WORLD_MAX_XZ);
        const tz = THREE.MathUtils.clamp(Number(coords[1]), WORLD_MIN_XZ, WORLD_MAX_XZ);
        const ty = coords.length >= 3 ? Number(coords[2]) : this.world.getSurfaceY(tx, tz) + 1;
        for (const t of turrets) {
          t.turretMode = 'manual';
          t.turretTarget = { x: tx, y: ty, z: tz };
          this.inventions.toggleMachine(t.id, true);
        }
        return [`TURRET BATTERY TARGETING (${tx}, ${ty}, ${tz})`];
      }
      for (const t of turrets) {
        t.turretMode = 'auto';
        t.turretTarget = undefined;
        this.inventions.toggleMachine(t.id, true);
      }
      return [`${turrets.length} TURRET(S) ARMED IN AUTO-INTERCEPT MODE`];
    }
    return [`EXEC: ${clean.toUpperCase()} -> OK`];
  }

  private operateInventionDeviceByAI(action: {
    targetName?: string;
    screenText?: string;
    command?: string;
  }): string {
    const dev = this.inventions.findDevice(
      action.targetName,
      this.companion.group.position.x,
      this.companion.group.position.z
    );
    if (!dev) {
      return 'No machine, display, computer, or calculator found in the world';
    }
    if (dev.machineKind === 'turret') {
      const low = (action.command ?? 'auto').toLowerCase();
      if (/\b(off|stop|hold|standby)\b/.test(low)) {
        dev.turretMode = 'hold';
        dev.turretTarget = undefined;
        this.inventions.toggleMachine(dev.id, false);
        return `${dev.name} turret set to STANDBY`;
      }
      const nums = low.match(/-?\d+/g);
      if (nums && nums.length >= 2) {
        const tx = THREE.MathUtils.clamp(Number(nums[0]), WORLD_MIN_XZ, WORLD_MAX_XZ);
        const tz = THREE.MathUtils.clamp(Number(nums[1]), WORLD_MIN_XZ, WORLD_MAX_XZ);
        const ty = nums.length >= 3 ? Number(nums[2]) : this.world.getSurfaceY(tx, tz) + 1;
        dev.turretMode = 'manual';
        dev.turretTarget = { x: tx, y: ty, z: tz };
        this.inventions.toggleMachine(dev.id, true);
        soundEngine.playChime();
        return `${dev.name} turret engaging (${tx}, ${ty}, ${tz})`;
      }
      dev.turretMode = 'auto';
      dev.turretTarget = undefined;
      this.inventions.toggleMachine(dev.id, true);
      soundEngine.playChime();
      return `${dev.name} turret ARMED (auto-defense + radar lock)`;
    }
    if (dev.machineKind !== 'none' && dev.deviceKind === 'none') {
      const low = (action.command ?? '').toLowerCase();
      const force = /\b(off|stop|halt|disable|pause)\b/.test(low)
        ? false
        : /\b(on|start|run|enable|activate|toggle)\b/.test(low)
        ? undefined
        : undefined;
      const next = this.inventions.toggleMachine(
        dev.id,
        force === undefined && !/\btoggle\b/.test(low) ? true : force
      );
      this.redstone.markDirty();
      soundEngine.playChime();
      this.spawnBlockParticles(dev.x, dev.y + 1.2, dev.z, next ? '#34d399' : '#94a3b8', 10);
      return `${dev.name} [${dev.machineKind}] is now ${next ? 'RUNNING' : 'STANDBY'}`;
    }
    if (action.command && action.command.trim()) {
      const low = action.command.trim().toLowerCase();
      if (dev.machineKind !== 'none' && /\b(off|stop|start|on|toggle)\b/.test(low)) {
        const next = this.inventions.toggleMachine(
          dev.id,
          /\b(off|stop)\b/.test(low) ? false : /\b(on|start)\b/.test(low) ? true : undefined
        );
        this.redstone.markDirty();
        soundEngine.playChime();
        return `${dev.name} [${dev.machineKind}] -> ${next ? 'RUNNING' : 'STANDBY'}`;
      }
      const out = this.executeWorldDeviceCommand(action.command.trim());
      const lines = out.slice(0, 4).map((l) => l.slice(0, 38));
      this.inventions.updateDeviceScreen(dev.id, dev.name.toUpperCase(), lines, out.join('\n'));
      soundEngine.playChime();
      return `Operated ${dev.name} (${action.command}): ${out[0] ?? 'OK'}`;
    }
    if (action.screenText && action.screenText.trim()) {
      const lines = action.screenText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);
      this.inventions.updateDeviceScreen(
        dev.id,
        dev.name.toUpperCase(),
        lines.length > 0 ? lines : ['READY'],
        action.screenText.trim()
      );
      soundEngine.playChime();
      return `Updated ${dev.name} screen`;
    }
    const diag = this.getWorldDiagnosticLines();
    this.inventions.updateDeviceScreen(dev.id, dev.name.toUpperCase(), diag, diag.join('\n'));
    soundEngine.playChime();
    return `Checked ${dev.name} (${diag[0]})`;
  }

  public resetWorldEntities() {
    this.ridingInventionId = null;
    this.ridingContraptionId = null;
    this.callbacks.onVehicleStateChange?.(null);
    this.callbacks.onContraptionStateChange?.(null);
    this.clearActiveTechEntities();
    this.setWeatherMode('clear', true);
    this.inventions.clearAll();
    this.contraptions.clearAll();
    this.bots.clearAll();
    this.creatures.clearAll();
    this.redstone.reset();
    for (let i = 0; i < this.dynamicLights.length; i++) {
      this.dynamicLights[i].intensity = 0;
      this.dynamicLightTargets[i].intensity = 0;
    }
    this.playerCarriedItem = null;
    this.companion.setCarriedItem(null);
    this.syncPlayerHeldVisual();
    this.callbacks.onPlayerCarryingChange?.(null);
    this.lastTaskReportSummary = '';
  }

  public createNewWorld(preset: WorldPreset) {
    this.companion.cancelQueue(this.world, true);
    this.resetWorldEntities();
    this.world.resetWorld(preset);
    this.creatures.populateNaturalWildlife(this.world);
    this.resetPlayerPosition();
    this.yaw = 0;
    this.targetYaw = 0;
    this.pitch = -0.08;
    this.targetPitch = -0.08;
    this.companion.spawnAt(0, 0, this.world);
    this.companion.setBehaviorMode('roam');
    this.callbacks.onFeedbackToast?.(`Created new ${preset} world`);
  }

  public exportWorldState(id: string, name: string): SerializedWorldState {
    return {
      version: 1,
      id,
      name,
      preset: this.world.currentPreset,
      updatedAt: Date.now(),
      timeOfDay: this.timeOfDay,
      weather: this.weatherMode,
      playerPos: {
        x: Number(this.playerPos.x.toFixed(2)),
        y: Number(this.playerPos.y.toFixed(2)),
        z: Number(this.playerPos.z.toFixed(2)),
      },
      playerYaw: Number(this.yaw.toFixed(3)),
      companionPos: {
        x: Number(this.companion.group.position.x.toFixed(2)),
        y: Number(this.companion.group.position.y.toFixed(2)),
        z: Number(this.companion.group.position.z.toFixed(2)),
      },
      companionMode: this.companion.behaviorMode,
      diffs: this.world.exportDiffs(),
      structuresMemory: [...this.world.structureMemory],
      landmarks: [...this.world.landmarks],
      redstone: this.redstone.exportState(),
      inventions: this.inventions.exportAll(),
      contraptions: this.contraptions.exportAll(),
      bots: this.bots.exportAll(),
      creatures: this.creatures.exportAll(),
    };
  }

  public importWorldState(state: SerializedWorldState) {
    this.companion.cancelQueue(this.world, true);
    this.resetWorldEntities();
    this.world.resetWorld(state.preset || 'classic');
    if (Array.isArray(state.diffs) && state.diffs.length > 0) {
      this.world.applyDiffs(state.diffs);
    }
    if (Array.isArray(state.structuresMemory)) {
      for (const s of state.structuresMemory) {
        this.world.recordStructureMemory(s);
      }
    }
    if (Array.isArray(state.landmarks)) {
      for (const l of state.landmarks) {
        this.world.registerLandmark(l.name, l.x, l.y, l.z, l.summary);
      }
    }
    this.redstone.importState(state.redstone);
    if (Array.isArray(state.inventions)) {
      this.inventions.importAll(state.inventions, this.world);
    }
    if (Array.isArray(state.contraptions)) {
      this.contraptions.importAll(state.contraptions, this.world, this.materialSet);
    }
    if (Array.isArray(state.bots)) {
      this.bots.importAll(state.bots, this.world);
    }
    if (Array.isArray(state.creatures) && state.creatures.length > 0) {
      this.creatures.importAll(state.creatures);
    } else {
      this.creatures.populateNaturalWildlife(this.world);
    }
    if (state.timeOfDay) {
      this.setTimeOfDay(state.timeOfDay);
    }
    this.setWeatherMode(state.weather ?? 'clear', true);
    if (state.playerPos) {
      this.playerPos.set(state.playerPos.x, state.playerPos.y, state.playerPos.z);
      this.playerVel.set(0, 0, 0);
      this.visualEyeY = this.playerPos.y + 1.62;
    }
    if (typeof state.playerYaw === 'number') {
      this.yaw = state.playerYaw;
      this.targetYaw = state.playerYaw;
    }
    if (state.companionPos) {
      this.companion.group.position.set(
        state.companionPos.x,
        state.companionPos.y,
        state.companionPos.z
      );
    }
    if (state.companionMode) {
      this.companion.setBehaviorMode(state.companionMode);
    }
    this.redstone.markDirty();
    this.callbacks.onFeedbackToast?.(`Loaded world "${state.name}"`);
  }

  public applySettings(next: GameSettings) {
    this.settings = { ...next };
    this.camera.fov = next.fov;
    this.camera.far = Math.max(360, next.renderDistance * 2.5);
    this.camera.updateProjectionMatrix();

    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = Math.max(28, next.renderDistance * 0.45);
      this.scene.fog.far = Math.max(85, next.renderDistance * 1.45);
    }

    const useShadows = !this.isSoftwareGl && next.shadows;
    this.renderer.shadowMap.enabled = useShadows;
    this.renderer.shadowMap.autoUpdate = useShadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.sunLight.castShadow = useShadows;
    this.cloudsGroup.visible = next.clouds && this.timeOfDay !== 'night';

    if (!next.particles) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        this.particles[i].active = false;
      }
      this.particleMesh.count = 0;
    }

    soundEngine.syncSettings({
      enabled: next.soundEnabled,
      volume: next.volume,
      musicEnabled: next.musicEnabled ?? true,
      musicVolume: next.musicVolume ?? 0.45,
      ambientEnabled: next.ambientEnabled ?? true,
    });

    this.companion.buildSpeedMultiplier = next.companionBuildSpeed;
    this.companion.movementSpeedMultiplier = next.speedMultiplier;

    if (this.companionLabelEl) {
      this.companionLabelEl.style.display = next.showNametag ? '' : 'none';
    }
  }

  public setVirtualMove(forward: number, right: number) {
    this.virtualMoveF = THREE.MathUtils.clamp(forward, -1, 1);
    this.virtualMoveR = THREE.MathUtils.clamp(right, -1, 1);
  }

  public setVirtualKey(code: string, pressed: boolean) {
    if (pressed) {
      this.virtualKeys.add(code);
    } else {
      this.virtualKeys.delete(code);
    }
  }

  public triggerPrimaryAction() {
    this.hasPointerHover = false;
    if (this.toolMode === 'use') {
      this.performUseAction();
    } else if (this.toolMode === 'pick') {
      this.performPickDropAction();
    } else if (this.toolMode === 'place') {
      this.interactBlock('place');
    } else {
      this.interactBlock('mine');
    }
  }

  public triggerSecondaryAction() {
    this.hasPointerHover = false;
    if (this.toolMode === 'pick' && this.playerCarriedItem) {
      this.performPickDropAction();
    } else {
      this.interactBlock('place');
    }
  }

  public teleportToSpawn() {
    this.resetPlayerPosition();
    this.callbacks.onFeedbackToast?.('Teleported to spawn');
  }

  public teleportTo(x: number, z: number, label?: string) {
    if (this.ridingInventionId) {
      this.exitVehicle();
    }
    const tx = THREE.MathUtils.clamp(Math.round(x), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    const tz = THREE.MathUtils.clamp(Math.round(z), WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2);
    const ty = this.world.getSurfaceY(tx, tz);
    this.playerPos.set(tx, Math.min(WORLD_MAX_Y + 4, ty + 0.6), tz);
    this.playerVel.set(0, 0, 0);
    this.visualEyeY = this.playerPos.y + 1.62;
    this.callbacks.onFeedbackToast?.(
      label ? `Teleported to ${label} (${tx}, ${tz})` : `Teleported to (${tx}, ${tz})`
    );
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['first', 'third', 'orbit'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
    return next;
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    if (mode === 'orbit') {
      this.targetPitch = Math.min(this.targetPitch, -0.45);
      this.unlockPointer();
    }
    this.viewmodelGroup.visible = mode === 'first' && !this.ridingInventionId;
    this.playerAvatar.visible = mode !== 'first' && !this.ridingInventionId;
    this.callbacks.onCameraModeChange?.(mode);
  }

  public setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
    this.applyEnvironmentMood();
    this.callbacks.onTimeOfDayChange?.(tod);
  }

  public setWeatherMode(mode: WeatherMode, silent = false): number {
    this.weatherMode = mode;
    this.rainLines.visible = mode !== 'clear';
    this.lightningFlash = 0;
    this.lightningTimer = mode === 'storm' ? 3.5 + Math.random() * 5.5 : 8;
    this.applyEnvironmentMood();

    let doused = 0;
    if (mode === 'rain' || mode === 'storm') {
      doused += this.extinguishOpenFiresAround(
        Math.round(this.playerPos.x),
        Math.round(this.playerPos.y),
        Math.round(this.playerPos.z),
        64
      );
      doused += this.extinguishOpenFiresAround(
        Math.round(this.companion.group.position.x),
        Math.round(this.companion.group.position.y),
        Math.round(this.companion.group.position.z),
        52
      );
      if (doused > 0) {
        this.world.syncMeshes();
        soundEngine.playSplash();
      }
    }

    this.redstone.markDirty();
    this.callbacks.onWeatherChange?.(mode);
    if (!silent) {
      if (mode === 'storm') {
        soundEngine.playThunder();
      } else {
        soundEngine.playChime();
      }
      this.callbacks.onFeedbackToast?.(
        mode === 'clear'
          ? 'Weather: Clear Sky'
          : mode === 'rain'
            ? doused > 0
              ? `Weather: Rain Started (Extinguished ${doused} fires)`
              : 'Weather: Rain Started'
            : doused > 0
              ? `Weather: Thunderstorm (Extinguished ${doused} fires)`
              : 'Weather: Thunderstorm'
      );
    }
    return doused;
  }

  public cycleWeatherMode(): WeatherMode {
    const order: WeatherMode[] = ['clear', 'rain', 'storm'];
    const next = order[(order.indexOf(this.weatherMode) + 1) % order.length];
    this.setWeatherMode(next);
    return next;
  }

  private extinguishOpenFiresAround(
    cx: number,
    cy: number,
    cz: number,
    radius = 64
  ): number {
    let doused = 0;
    const xMin = Math.max(WORLD_MIN_XZ, cx - radius);
    const xMax = Math.min(WORLD_MAX_XZ, cx + radius);
    const zMin = Math.max(WORLD_MIN_XZ, cz - radius);
    const zMax = Math.min(WORLD_MAX_XZ, cz + radius);
    const yMin = Math.max(1, cy - 16);
    const yMax = Math.min(WORLD_MAX_Y, cy + 32);

    for (let x = xMin; x <= xMax; x++) {
      for (let z = zMin; z <= zMax; z++) {
        for (let y = yMin; y <= yMax; y++) {
          const blk = this.world.getBlock(x, y, z);
          if (!blk || blk.type !== 'fire') continue;
          let sheltered = false;
          for (let sy = y + 1; sy <= Math.min(WORLD_MAX_Y, y + 14); sy++) {
            const sb = this.world.getBlock(x, sy, z);
            // Rain drops filter through tree leaves, only solid roofs block rain
            if (sb && sb.type !== 'leaves' && BLOCK_CATALOG[sb.type].solid) {
              sheltered = true;
              break;
            }
          }
          if (sheltered) continue;
          this.world.removeBlock(x, y, z);
          if (doused % 3 === 0) {
            this.spawnBlockParticles(x, y + 0.35, z, '#cbd5e1', 3);
          }
          doused++;
        }
      }
    }
    return doused;
  }

  private clearDrainZoneAt(x: number, z: number) {
    for (let i = this.fluidDrainZones.length - 1; i >= 0; i--) {
      const dz = this.fluidDrainZones[i];
      const dx = x - dz.x;
      const ddz = z - dz.z;
      if (dx * dx + ddz * ddz <= dz.rSq) {
        this.fluidDrainZones.splice(i, 1);
      }
    }
  }

  private isInsideFluidDrainZone(x: number, z: number): boolean {
    for (let i = this.fluidDrainZones.length - 1; i >= 0; i--) {
      const dz = this.fluidDrainZones[i];
      if (this.fluidSimTime >= dz.expiresAt) {
        this.fluidDrainZones.splice(i, 1);
        continue;
      }
      const dx = x - dz.x;
      const ddz = z - dz.z;
      if (dx * dx + ddz * ddz <= dz.rSq) return true;
    }
    return false;
  }

  private clearFluidBoxInstant(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    onlyTypes?: Set<BlockType>
  ): { removed: number; lastX?: number; lastY?: number; lastZ?: number } {
    const minX = Math.max(WORLD_MIN_XZ, Math.min(x1, x2));
    const maxX = Math.min(WORLD_MAX_XZ, Math.max(x1, x2));
    const minY = Math.max(1, Math.min(y1, y2));
    const maxY = Math.min(WORLD_MAX_Y, Math.max(y1, y2));
    const minZ = Math.max(WORLD_MIN_XZ, Math.min(z1, z2));
    const maxZ = Math.min(WORLD_MAX_XZ, Math.max(z1, z2));

    let removed = 0;
    let removedFluid = false;
    let lastX: number | undefined;
    let lastY: number | undefined;
    let lastZ: number | undefined;

    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          const blk = this.world.getBlock(x, y, z);
          if (!blk) continue;
          if (onlyTypes && !onlyTypes.has(blk.type)) continue;
          if (blk.type === 'water' || blk.type === 'lava' || blk.type === 'acid') {
            removedFluid = true;
          }
          this.fluidFlowDist.delete(`${x},${y},${z}`);
          this.world.removeBlock(x, y, z);
          removed++;
          lastX = x;
          lastY = y;
          lastZ = z;
          if (removed % 14 === 0) {
            this.spawnBlockParticles(x, y + 0.35, z, '#e0f2fe', 2, 1.8, 1.4, 1.8, 6, 0.7, 0.35);
          }
        }
      }
    }

    if (removed > 0) {
      if (removedFluid) {
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const rad = Math.max(4, Math.hypot(maxX - minX, maxZ - minZ) * 0.5 + 2.5);
        this.fluidDrainZones.push({
          x: cx,
          z: cz,
          rSq: rad * rad,
          expiresAt: this.fluidSimTime + 20,
        });
      }
      this.world.syncMeshes();
      this.redstone.markDirty();
      soundEngine.playSplash();
    }

    return { removed, lastX, lastY, lastZ };
  }

  private clearElementsByAI(
    act: Extract<CompanionAction, { kind: 'clear_elements' }>
  ): string {
    const targetSet = new Set<BlockType>(
      act.element === 'all_hazards'
        ? ['water', 'fire', 'lava', 'acid']
        : [act.element]
    );
    const hasFluid =
      targetSet.has('water') || targetSet.has('lava') || targetSet.has('acid');
    const baseRadius = Math.max(
      4,
      Math.min(64, act.radius ?? (act.element === 'fire' ? 36 : 20))
    );
    const cx = Math.round(act.x ?? this.companion.group.position.x);
    const cy = Math.round(act.y ?? this.companion.group.position.y);
    const cz = Math.round(act.z ?? this.companion.group.position.z);

    // Collect seed positions in the area (expanded search if AI stands slightly away from the pool/fire)
    const seeds: Array<[number, number, number]> = [];
    const scanR = Math.min(36, Math.max(baseRadius, 24));
    const xMin = Math.max(WORLD_MIN_XZ, cx - scanR);
    const xMax = Math.min(WORLD_MAX_XZ, cx + scanR);
    const zMin = Math.max(WORLD_MIN_XZ, cz - scanR);
    const zMax = Math.min(WORLD_MAX_XZ, cz + scanR);
    const yMin = Math.max(1, cy - 14);
    const yMax = Math.min(WORLD_MAX_Y, cy + 28);

    for (let x = xMin; x <= xMax; x++) {
      for (let z = zMin; z <= zMax; z++) {
        for (let y = yMin; y <= yMax; y++) {
          const b = this.world.getBlock(x, y, z);
          if (b && targetSet.has(b.type)) {
            seeds.push([x, y, z]);
          }
        }
      }
    }

    if (seeds.length === 0) {
      return `No ${act.element} blocks found nearby to clear`;
    }

    const removedSet = new Set<string>();
    let removed = 0;
    let minRx = cx;
    let maxRx = cx;
    let minRz = cz;
    let maxRz = cz;

    const removeOne = (bx: number, by: number, bz: number, bType: BlockType) => {
      const k = `${bx},${by},${bz}`;
      if (removedSet.has(k)) return false;
      removedSet.add(k);
      this.fluidFlowDist.delete(k);
      this.world.removeBlock(bx, by, bz);
      removed++;
      if (bx < minRx) minRx = bx;
      if (bx > maxRx) maxRx = bx;
      if (bz < minRz) minRz = bz;
      if (bz > maxRz) maxRz = bz;
      if (removed % 18 === 0) {
        const pCol =
          bType === 'fire'
            ? '#cbd5e1'
            : bType === 'lava'
              ? '#fb923c'
              : bType === 'acid'
                ? '#bef264'
                : '#e0f2fe';
        this.spawnBlockParticles(bx, by + 0.4, bz, pCol, 2, 2.0, 1.5, 2.0, 6, 0.75, 0.35);
      }
      return true;
    };

    if (act.connected !== false && hasFluid) {
      // Connected flood-fill drains entire bounded lakes/ponds/rivers up to 40,000 blocks cleanly
      const maxReach = Math.min(64, baseRadius + 24);
      const maxBlocks = 40000;
      const queue: Array<[number, number, number]> = [];
      const visited = new Set<string>();
      for (const s of seeds) {
        const sk = `${s[0]},${s[1]},${s[2]}`;
        if (!visited.has(sk)) {
          visited.add(sk);
          queue.push(s);
        }
      }
      const dirs6: Array<[number, number, number]> = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ];
      let head = 0;
      while (head < queue.length && removed < maxBlocks) {
        const [bx, by, bz] = queue[head++];
        const blk = this.world.getBlock(bx, by, bz);
        if (!blk || !targetSet.has(blk.type)) continue;
        removeOne(bx, by, bz, blk.type);

        for (const [dx, dy, dz] of dirs6) {
          const nx = bx + dx;
          const ny = by + dy;
          const nz = bz + dz;
          if (
            nx < WORLD_MIN_XZ ||
            nx > WORLD_MAX_XZ ||
            nz < WORLD_MIN_XZ ||
            nz > WORLD_MAX_XZ ||
            ny < 1 ||
            ny > WORLD_MAX_Y
          ) {
            continue;
          }
          if (Math.hypot(nx - cx, nz - cz) > maxReach) continue;
          const nk = `${nx},${ny},${nz}`;
          if (visited.has(nk)) continue;
          visited.add(nk);
          const nb = this.world.getBlock(nx, ny, nz);
          if (nb && targetSet.has(nb.type)) {
            queue.push([nx, ny, nz]);
          }
        }
      }
    } else {
      for (const [sx, sy, sz] of seeds) {
        const b = this.world.getBlock(sx, sy, sz);
        if (b && targetSet.has(b.type)) {
          removeOne(sx, sy, sz, b.type);
        }
      }
    }

    if (removed > 0) {
      if (hasFluid) {
        const zoneCx = (minRx + maxRx) * 0.5;
        const zoneCz = (minRz + maxRz) * 0.5;
        const zoneR = Math.max(6, Math.hypot(maxRx - minRx, maxRz - minRz) * 0.5 + 3.5);
        this.fluidDrainZones.push({
          x: zoneCx,
          z: zoneCz,
          rSq: zoneR * zoneR,
          expiresAt: this.fluidSimTime + 22,
        });
      }
      this.world.syncMeshes();
      this.redstone.markDirty();
      soundEngine.playSplash();
      const label = act.element === 'all_hazards' ? 'water/fire/hazards' : act.element;
      this.callbacks.onFeedbackToast?.(`AI cleared ${removed} ${label} blocks`);
    }

    return `cleared:${act.element}(${removed} blocks)`;
  }

  private applyEnvironmentMood() {
    const tod = this.timeOfDay;
    const wx = this.weatherMode;

    if (tod === 'day') {
      this.skyColor.set(wx === 'storm' ? '#334155' : wx === 'rain' ? '#64748b' : '#8bc6ec');
      this.sunLight.color.set(wx === 'clear' ? '#fff2d6' : '#cbd5e1');
      this.sunLight.intensity = wx === 'storm' ? 0.55 : wx === 'rain' ? 0.95 : 1.65;
      this.sunBaseOffset.set(24, 38, 18);
      this.hemiLight.color.set(wx === 'clear' ? '#d6f0ff' : '#94a3b8');
      this.hemiLight.groundColor.set(wx === 'clear' ? '#544634' : '#334155');
      this.hemiLight.intensity = wx === 'storm' ? 0.52 : wx === 'rain' ? 0.68 : 0.85;
      this.starsMat.opacity = 0;
      this.hearthLight.intensity = wx === 'clear' ? 1.4 : 2.8;
      this.cloudsGroup.visible = this.settings.clouds;
    } else if (tod === 'sunset') {
      this.skyColor.set(wx === 'storm' ? '#3f2e3e' : wx === 'rain' ? '#7c5d58' : '#d9876c');
      this.sunLight.color.set(wx === 'clear' ? '#ff9e5e' : '#cbd5e1');
      this.sunLight.intensity = wx === 'storm' ? 0.5 : wx === 'rain' ? 0.85 : 1.45;
      this.sunBaseOffset.set(-34, 14, -18);
      this.hemiLight.color.set(wx === 'clear' ? '#ffd2b3' : '#94a3b8');
      this.hemiLight.groundColor.set('#3d2c36');
      this.hemiLight.intensity = wx === 'storm' ? 0.45 : 0.72;
      this.starsMat.opacity = wx === 'clear' ? 0.25 : 0;
      this.hearthLight.intensity = 3.2;
      this.cloudsGroup.visible = this.settings.clouds;
    } else {
      this.skyColor.set(wx === 'storm' ? '#070b14' : '#0c1528');
      this.sunLight.color.set('#93c5fd');
      this.sunLight.intensity = wx === 'storm' ? 0.28 : 0.42;
      this.sunBaseOffset.set(-20, 32, 22);
      this.hemiLight.color.set('#283c66');
      this.hemiLight.groundColor.set('#141923');
      this.hemiLight.intensity = wx === 'storm' ? 0.35 : 0.45;
      this.starsMat.opacity = wx === 'clear' ? 0.92 : 0.1;
      this.hearthLight.intensity = 5.5;
      this.cloudsGroup.visible = false;
    }

    // Sync Sun & Moon sky discs with time-of-day & weather
    const sunMat = this.sunDisc.material as THREE.MeshBasicMaterial;
    const moonMat = this.moonDisc.material as THREE.MeshBasicMaterial;
    if (tod === 'day') {
      this.sunDisc.visible = wx !== 'storm';
      this.sunDisc.position.set(this.playerPos.x + 170, 255, this.playerPos.z + 125);
      this.sunDisc.lookAt(this.playerPos);
      sunMat.color.set(wx === 'clear' ? '#fef08a' : '#e2e8f0');
      sunMat.opacity = wx === 'clear' ? 0.96 : 0.35;
      this.moonDisc.visible = false;
    } else if (tod === 'sunset') {
      this.sunDisc.visible = wx !== 'storm';
      this.sunDisc.position.set(this.playerPos.x - 245, 76, this.playerPos.z - 130);
      this.sunDisc.lookAt(this.playerPos);
      sunMat.color.set('#fb923c');
      sunMat.opacity = wx === 'clear' ? 0.95 : 0.4;
      this.moonDisc.visible = wx === 'clear';
      this.moonDisc.position.set(this.playerPos.x + 210, 145, this.playerPos.z + 140);
      this.moonDisc.lookAt(this.playerPos);
      moonMat.opacity = 0.35;
    } else {
      this.sunDisc.visible = false;
      this.moonDisc.visible = wx !== 'storm';
      this.moonDisc.position.set(this.playerPos.x - 150, 235, this.playerPos.z + 165);
      this.moonDisc.lookAt(this.playerPos);
      moonMat.opacity = wx === 'clear' ? 0.94 : 0.35;
    }

    this.syncSunShadowPosition();

    if (this.lightningFlash > 0.01) {
      this.sunLight.intensity += this.lightningFlash * 2.2;
      this.skyColor.lerp(_pColor.set('#dbeafe'), Math.min(0.65, this.lightningFlash * 0.55));
    }

    if (this.isCameraSubmerged) {
      this.skyColor.set(tod === 'night' ? '#072238' : '#0d4a70');
      this.scene.background = this.skyColor;
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(this.skyColor);
        this.scene.fog.near = 1.5;
        this.scene.fog.far = 26;
      }
      return;
    }

    this.scene.background = this.skyColor;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.skyColor);
      const baseNear = Math.max(28, this.settings.renderDistance * 0.45);
      const baseFar = Math.max(85, this.settings.renderDistance * 1.45);
      const wxScale = wx === 'storm' ? 0.55 : wx === 'rain' ? 0.75 : 1.0;
      this.scene.fog.near = baseNear * wxScale;
      this.scene.fog.far = baseFar * wxScale;
    }
  }

  private syncSunShadowPosition() {
    // Snap shadow target to 4m grid around player so shadows stay crisp across the 417x417 map
    const sx = Math.round(this.playerPos.x / 4) * 4;
    const sz = Math.round(this.playerPos.z / 4) * 4;
    this.sunLight.target.position.set(sx, WORLD_BASE_SURFACE_Y, sz);
    this.sunLight.position.set(
      sx + this.sunBaseOffset.x * 1.5,
      WORLD_BASE_SURFACE_Y + this.sunBaseOffset.y * 1.6,
      sz + this.sunBaseOffset.z * 1.5
    );
    this.sunLight.target.updateMatrixWorld();
  }

  private updateDynamicLights(dt: number) {
    if (this.dynamicLights.length === 0) return;
    this.dynamicLightScanAccum += dt;
    if (this.dynamicLightScanAccum >= 0.28) {
      this.dynamicLightScanAccum = 0;
      const px = this.playerPos.x;
      const py = this.playerPos.y;
      const pz = this.playerPos.z;

      const candidates: Array<{
        x: number;
        y: number;
        z: number;
        color: string;
        intensity: number;
        distance: number;
        distSq: number;
      }> = [];

      const maxDistSq = 22 * 22;
      for (const b of this.world.getLightSourceEntries()) {
        const dx = b.x - px;
        const dy = b.y - py;
        const dz = b.z - pz;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > maxDistSq) continue;

        let color = '';
        let intensity = 0;
        let distance = 14;
        switch (b.type) {
          case 'ceiling_bulb':
            color = '#fff3c4';
            intensity = this.timeOfDay === 'night' ? 8.5 : 4.2;
            distance = 16;
            break;
          case 'led_panel':
            color = '#e0f2fe';
            intensity = this.timeOfDay === 'night' ? 7.8 : 3.8;
            distance = 15;
            break;
          case 'redstone_lamp':
            if (b.powered) {
              color = '#fde047';
              intensity = 8.2;
              distance = 16;
            }
            break;
          case 'lantern':
            color = '#ffb74d';
            intensity = this.timeOfDay === 'night' ? 7.2 : 3.4;
            distance = 14;
            break;
          case 'glowstone':
            color = '#fef08a';
            intensity = 6.5;
            distance = 14;
            break;
          case 'neon_cyan':
            color = '#22d3ee';
            intensity = this.timeOfDay === 'night' ? 7.2 : 3.2;
            distance = 13;
            break;
          case 'neon_magenta':
            color = '#e879f9';
            intensity = this.timeOfDay === 'night' ? 7.2 : 3.2;
            distance = 13;
            break;
          case 'fire':
            color = '#fb923c';
            intensity = 6.2;
            distance = 12;
            break;
          case 'lava':
            color = '#f97316';
            intensity = 6.8;
            distance = 13;
            break;
          case 'uranium':
          case 'nuke_core':
            color = '#a3e635';
            intensity = 6.4;
            distance = 13;
            break;
        }
        if (intensity <= 0) continue;
        candidates.push({
          x: b.x,
          y: b.y + 0.2,
          z: b.z,
          color,
          intensity,
          distance,
          distSq,
        });
      }

      for (const rz of this.activeRadiationZones) {
        const dx = rz.x - this.playerPos.x;
        const dy = rz.y - this.playerPos.y;
        const dz = rz.z - this.playerPos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < 46 * 46) {
          const fade = Math.max(0.15, rz.timer / rz.maxTimer);
          candidates.push({
            x: rz.x,
            y: rz.y + 1.8,
            z: rz.z,
            color: '#84cc16',
            intensity: 10.5 * fade,
            distance: 24,
            distSq: distSq * 0.45,
          });
        }
      }

      candidates.sort((a, b) => a.distSq - b.distSq);
      for (let i = 0; i < this.dynamicLightTargets.length; i++) {
        const tgt = this.dynamicLightTargets[i];
        const cand = candidates[i];
        if (cand) {
          tgt.x = cand.x;
          tgt.y = cand.y;
          tgt.z = cand.z;
          tgt.color = cand.color;
          tgt.intensity = cand.intensity;
          tgt.distance = cand.distance;
        } else {
          tgt.intensity = 0;
        }
      }
    }

    for (let i = 0; i < this.dynamicLights.length; i++) {
      const pl = this.dynamicLights[i];
      const tgt = this.dynamicLightTargets[i];
      if (tgt.intensity > 0.05) {
        pl.position.x = THREE.MathUtils.damp(pl.position.x, tgt.x, 12, dt);
        pl.position.y = THREE.MathUtils.damp(pl.position.y, tgt.y, 12, dt);
        pl.position.z = THREE.MathUtils.damp(pl.position.z, tgt.z, 12, dt);
        pl.color.lerp(_pColor.set(tgt.color), Math.min(1, dt * 10));
        pl.distance = tgt.distance;
      }
      pl.intensity = THREE.MathUtils.damp(pl.intensity, tgt.intensity, 8, dt);
    }
  }

  private spawnBlockParticles(
    x: number,
    y: number,
    z: number,
    color: string,
    count = 9,
    spread = 3.4,
    vyMin = 1.6,
    vyRange = 2.6,
    gravity = 12,
    scale = 1,
    maxLifeBase = 0.36
  ) {
    if (!this.settings.particles) return;
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.65;
      p.y = y + (Math.random() - 0.5) * 0.65;
      p.z = z + (Math.random() - 0.5) * 0.65;
      p.vx = (Math.random() - 0.5) * spread;
      p.vy = vyMin + Math.random() * vyRange;
      p.vz = (Math.random() - 0.5) * spread;
      p.maxLife = maxLifeBase + Math.random() * 0.28;
      p.life = p.maxLife;
      p.color = color;
      p.gravity = gravity;
      p.scale = scale;
      spawned++;
    }
  }

  private spawnExplosionParticles(cx: number, cy: number, cz: number, radius: number) {
    if (!this.settings.particles) return;
    const scaleFactor = Math.max(0.8, radius / 4.2);
    // Hot radial sparks & fireball chunks
    this.spawnBlockParticles(
      cx,
      cy + 0.5,
      cz,
      '#fff7ed',
      Math.round(18 * scaleFactor),
      13.5,
      3.5,
      8.5,
      10,
      1.5,
      0.32
    );
    this.spawnBlockParticles(
      cx,
      cy + 0.6,
      cz,
      '#fde047',
      Math.round(24 * scaleFactor),
      15.5,
      2.8,
      9.2,
      9.5,
      1.75,
      0.42
    );
    this.spawnBlockParticles(
      cx,
      cy + 0.7,
      cz,
      '#f97316',
      Math.round(28 * scaleFactor),
      14.0,
      2.2,
      8.0,
      8.5,
      2.0,
      0.52
    );
    // Buoyant billowing charcoal smoke clouds (negative gravity makes them rise)
    this.spawnBlockParticles(
      cx,
      cy + 1.0,
      cz,
      '#334155',
      Math.round(24 * scaleFactor),
      7.5,
      2.0,
      4.5,
      -1.8,
      2.85,
      1.35
    );
    this.spawnBlockParticles(
      cx,
      cy + 1.2,
      cz,
      '#1e293b',
      Math.round(18 * scaleFactor),
      6.5,
      1.6,
      3.8,
      -1.4,
      3.15,
      1.65
    );
  }

  private updateParticles(dt: number) {
    let activeCount = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const lifeFrac = Math.max(0.05, p.life / p.maxLife);
      const s =
        p.gravity < 0
          ? p.scale * (0.7 + (1 - lifeFrac) * 0.85) * Math.min(1, lifeFrac * 2.2)
          : p.scale * lifeFrac;
      _pPos.set(p.x, p.y, p.z);
      _pQuat.identity();
      _pScale.set(s, s, s);
      _pMat.compose(_pPos, _pQuat, _pScale);
      this.particleMesh.setMatrixAt(activeCount, _pMat);
      _pColor.set(p.color);
      this.particleMesh.setColorAt(activeCount, _pColor);
      activeCount++;
    }
    this.particleMesh.count = activeCount;
    if (activeCount > 0 || this.particleMesh.instanceMatrix.needsUpdate) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public setCompanionLabelElement(el: HTMLElement | null) {
    this.companionLabelEl = el;
  }

  public getBlockPreviews(): Record<BlockType, string> {
    return this.materialSet.previews;
  }

  public lockPointer() {
    if (document.pointerLockElement !== this.renderer.domElement) {
      try {
        Promise.resolve(this.renderer.domElement.requestPointerLock?.()).catch(() => {});
      } catch {
        // Ignore browser pointer lock rejection in restricted contexts
      }
    }
  }

  public unlockPointer() {
    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
  }

  public resetPlayerPosition() {
    const spawnGround = this.world.getSurfaceY(0, 6);
    this.playerPos.set(0, spawnGround + 0.5, 6);
    this.playerVel.set(0, 0, 0);
    this.visualEyeY = this.playerPos.y + 1.62;
  }

  public isPointerLocked(): boolean {
    return document.pointerLockElement === this.renderer.domElement;
  }

  public toggleFlyMode(): boolean {
    this.flyMode = !this.flyMode;
    this.playerVel.y = 0;
    this.callbacks.onFlyModeChange?.(this.flyMode);
    return this.flyMode;
  }

  public callCompanionToPlayer() {
    const px = Math.round(this.playerPos.x);
    const py = Math.round(this.playerPos.y);
    const pz = Math.round(this.playerPos.z);
    const dirX = -Math.sin(this.yaw);
    const dirZ = -Math.cos(this.yaw);
    const tx = THREE.MathUtils.clamp(Math.round(px + dirX * 3), WORLD_MIN_XZ, WORLD_MAX_XZ);
    const tz = THREE.MathUtils.clamp(Math.round(pz + dirZ * 3), WORLD_MIN_XZ, WORLD_MAX_XZ);
    this.companion.enqueueActions(
      [
        { kind: 'move', x: tx, y: py, z: tz, reason: 'Called by player' },
        { kind: 'look_at_player' },
        { kind: 'gesture', gesture: 'wave' },
      ],
      this.world
    );
  }

  public setCompanionBehaviorMode(mode: CompanionBehaviorMode) {
    this.companion.setBehaviorMode(mode);
    if (mode === 'pilot' && this.cameraMode === 'first') {
      this.setCameraMode('third');
    }
  }

  public enqueueCompanionActions(
    actions: CompanionAction[],
    options?: { interrupt?: boolean; priority?: 'front' | 'append' }
  ) {
    this.companion.enqueueActions(actions, this.world, options);
  }

  public captureCompanionEyeImage(): ImageAttachment | null {
    if (this.disposed) return null;
    try {
      const w = 320;
      const h = 180;
      if (!this.companionEyeCanvas) {
        this.companionEyeCanvas = document.createElement('canvas');
        this.companionEyeCanvas.width = w;
        this.companionEyeCanvas.height = h;
      }
      if (!this.companionEyeBuffer) {
        this.companionEyeBuffer = new Uint8Array(w * h * 4);
      }

      const pose = this.companion.getEyePose(this.playerPos);
      this.companionEyeCamera.position.set(pose.eyeX, pose.eyeY, pose.eyeZ);
      this.companionEyeCamera.lookAt(pose.lookX, pose.lookY, pose.lookZ);
      this.companionEyeCamera.updateMatrixWorld();

      const prevAvatarVis = this.playerAvatar.visible;
      const prevTarget = this.renderer.getRenderTarget();
      this.companion.setMeshesVisibleForEyeCapture(false);
      // Show player avatar during companion eye shot so companion literally sees the player in 3D
      this.playerAvatar.visible = true;

      this.renderer.setRenderTarget(this.companionEyeTarget);
      this.renderer.render(this.scene, this.companionEyeCamera);
      this.renderer.readRenderTargetPixels(
        this.companionEyeTarget,
        0,
        0,
        w,
        h,
        this.companionEyeBuffer
      );

      this.renderer.setRenderTarget(prevTarget);
      this.companion.setMeshesVisibleForEyeCapture(true);
      this.playerAvatar.visible = prevAvatarVis;

      const ctx = this.companionEyeCanvas.getContext('2d');
      if (!ctx) return null;
      const imgData = ctx.createImageData(w, h);
      const src = this.companionEyeBuffer;
      const dst = imgData.data;
      // Flip WebGL bottom-up rows to standard top-down 2D canvas rows
      for (let y = 0; y < h; y++) {
        const srcRow = (h - 1 - y) * w * 4;
        const dstRow = y * w * 4;
        for (let x = 0; x < w * 4; x++) {
          dst[dstRow + x] = src[srcRow + x];
        }
      }
      ctx.putImageData(imgData, 0, 0);
      const dataUrl = this.companionEyeCanvas.toDataURL('image/jpeg', 0.68);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return null;
      return {
        mimeType: 'image/jpeg',
        data: dataUrl.slice(commaIdx + 1),
      };
    } catch {
      this.companion.setMeshesVisibleForEyeCapture(true);
      return null;
    }
  }

  public captureEyeLookingAt(x: number, y: number, z: number): ImageAttachment | null {
    this.companion.setTempEyeTarget(x, y, z, 1500);
    const img = this.captureCompanionEyeImage();
    this.companion.setTempEyeTarget(x, y, z, 0);
    return img;
  }

  public auditZone(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ): string {
    return this.world.auditStructureArea(x1, y1, z1, x2, y2, z2);
  }

  public captureViewportScreenshot(): ImageAttachment | null {
    if (this.disposed) return null;
    try {
      this.renderer.render(this.scene, this.camera);
      const srcCanvas = this.renderer.domElement;
      const srcW = Math.max(1, srcCanvas.width);
      const srcH = Math.max(1, srcCanvas.height);
      const maxEdge = 1024;
      const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      const outCanvas = document.createElement('canvas');
      outCanvas.width = w;
      outCanvas.height = h;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(srcCanvas, 0, 0, w, h);
      const dataUrl = outCanvas.toDataURL('image/jpeg', 0.82);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return null;
      return {
        mimeType: 'image/jpeg',
        data: dataUrl.slice(commaIdx + 1),
      };
    } catch {
      return null;
    }
  }

  public getWorldMapRaster(force = false): {
    width: number;
    height: number;
    step: number;
    rgba: Uint8ClampedArray;
    heights: Uint8Array;
  } {
    const now = performance.now();
    const modCount = this.world.getModifiedBlockCount();
    if (
      !force &&
      this.mapRasterCache &&
      this.mapRasterCache.modCount === modCount &&
      now - this.mapRasterCache.capturedAt < 1400
    ) {
      return this.mapRasterCache;
    }
    const sampled = this.world.sampleTopDownMapRaster(2);
    this.mapRasterCache = {
      ...sampled,
      capturedAt: now,
      modCount,
    };
    return this.mapRasterCache;
  }

  public getTerrainColumnSummary(x: number, z: number): {
    x: number;
    y: number;
    z: number;
    biome: string;
  } {
    const cx = THREE.MathUtils.clamp(Math.round(x), WORLD_MIN_XZ, WORLD_MAX_XZ);
    const cz = THREE.MathUtils.clamp(Math.round(z), WORLD_MIN_XZ, WORLD_MAX_XZ);
    return {
      x: cx,
      y: this.world.getSurfaceY(cx, cz),
      z: cz,
      biome: this.world.getBiomeLabelAt(cx, cz),
    };
  }

  public getRadarSnapshot(): WorldRadarSnapshot {
    const queue = this.companion.getQueueSummary();
    const px = Math.round(this.playerPos.x);
    const pz = Math.round(this.playerPos.z);

    // Group placed & armed explosives cleanly for radar plotting
    const explosives: NonNullable<WorldRadarSnapshot['explosives']> = [];
    for (const f of this.activeTntFuses) {
      explosives.push({
        kind: f.isNuclear ? 'nuke' : 'tnt',
        x: Math.round(f.x),
        z: Math.round(f.z),
        armed: true,
      });
    }
    for (const e of this.world.getRedstoneEntries()) {
      if (e.type !== 'tnt' && e.type !== 'nuke_core' && e.type !== 'thruster') continue;
      const kind: 'tnt' | 'nuke' | 'missile' =
        e.type === 'nuke_core' ? 'nuke' : e.type === 'thruster' ? 'missile' : 'tnt';
      const dup = explosives.some(
        (ex) => Math.abs(ex.x - e.x) <= 3 && Math.abs(ex.z - e.z) <= 3 && ex.kind === kind
      );
      if (!dup) {
        explosives.push({ kind, x: e.x, z: e.z, armed: false });
      }
      if (explosives.length >= 48) break;
    }

    return {
      player: {
        x: px,
        y: Math.round(this.playerPos.y),
        z: pz,
        yaw: this.yaw,
      },
      playerBiome: this.world.getBiomeLabelAt(px, pz),
      companion: {
        x: Math.round(this.companion.group.position.x),
        z: Math.round(this.companion.group.position.z),
        busy: queue.count > 0,
      },
      bots: this.bots.bots.map((b) => ({
        name: b.name,
        role: b.role,
        x: Math.round(b.group.position.x),
        z: Math.round(b.group.position.z),
      })),
      inventions: this.inventions.items.map((inv) => ({
        name: inv.name,
        x: Math.round(inv.group.position.x),
        z: Math.round(inv.group.position.z),
        vehicleType: inv.vehicleType,
        deviceKind: inv.deviceKind,
        machineKind: inv.machineKind,
      })),
      contraptions: this.contraptions.items.map((c) => ({
        name: c.name,
        kind: c.kind,
        x: Math.round(c.group.position.x),
        z: Math.round(c.group.position.z),
      })),
      structures: this.world.structureMemory.map((s) => ({
        id: s.id,
        name: s.name,
        x1: Math.min(s.x1, s.x2),
        z1: Math.min(s.z1, s.z2),
        x2: Math.max(s.x1, s.x2),
        z2: Math.max(s.z1, s.z2),
      })),
      explosives,
      radiationZones: this.activeRadiationZones.map((rz) => ({
        x: Math.round(rz.x),
        z: Math.round(rz.z),
        radius: Math.round(rz.radius),
      })),
      creatures: this.creatures.getRadarMarkers(),
      timeOfDay: this.timeOfDay,
      weather: this.weatherMode,
    };
  }

  public getWorldContextSnapshot(): WorldContextSnapshot {
    const px = Math.round(this.playerPos.x);
    const py = Math.round(this.playerPos.y);
    const pz = Math.round(this.playerPos.z);

    const dx = -Math.sin(this.yaw);
    const dz = -Math.cos(this.yaw);
    const cardinal = this.getCardinalLabel(dx, dz);

    const frontX = THREE.MathUtils.clamp(Math.round(px + dx * 6), WORLD_MIN_XZ, WORLD_MAX_XZ);
    const frontZ = THREE.MathUtils.clamp(Math.round(pz + dz * 6), WORLD_MIN_XZ, WORLD_MAX_XZ);
    const frontY = this.world.getSurfaceY(frontX, frontZ);

    const compX = Math.round(this.companion.group.position.x);
    const compY = Math.round(this.companion.group.position.y);
    const compZ = Math.round(this.companion.group.position.z);

    const groundHeightGrid = this.world.getGroundHeightGrid(frontX, frontZ, 4);
    const queueInfo = this.companion.getQueueSummary();
    const blueprints = this.world.getStructureBlueprintsSummary();
    let nearbyFireCount = 0;
    let nearestFireStr = '';
    let bestFireDist = Infinity;
    for (let dx = -22; dx <= 22; dx += 2) {
      for (let dz = -22; dz <= 22; dz += 2) {
        const fx = THREE.MathUtils.clamp(compX + dx, WORLD_MIN_XZ, WORLD_MAX_XZ);
        const fz = THREE.MathUtils.clamp(compZ + dz, WORLD_MIN_XZ, WORLD_MAX_XZ);
        for (let fy = Math.max(1, compY - 6); fy <= Math.min(WORLD_MAX_Y, compY + 14); fy++) {
          if (this.world.getBlock(fx, fy, fz)?.type === 'fire') {
            nearbyFireCount++;
            const d = Math.hypot(fx - compX, fy - compY, fz - compZ);
            if (d < bestFireDist) {
              bestFireDist = d;
              nearestFireStr = `(${fx},${fy},${fz})`;
            }
          }
        }
      }
    }
    const basePerception = this.companion.getPerceptionSummary(this.world, this.playerPos);
    const perceptionWithFires =
      nearbyFireCount > 0
        ? `${basePerception} | ActiveFires=${nearbyFireCount}(nearest@${nearestFireStr})`
        : basePerception;

    let aimTarget: AimTargetContext | undefined;
    if (!this.ridingInventionId) {
      const farLimit = this.cameraMode === 'first' ? 14 : 28;
      const invHit = this.raycastTargetInvention(farLimit);
      const blockHit = this.raycastTargetBlock();
      if (invHit && (!blockHit || invHit.distance <= blockHit.distance + 0.1)) {
        const invObj = this.inventions.items.find((i) => i.id === invHit.id);
        if (invObj) {
          aimTarget = {
            kind: 'invention',
            x: Math.round(invObj.group.position.x),
            y: Math.round(invObj.group.position.y),
            z: Math.round(invObj.group.position.z),
            label: invObj.name,
          };
        }
      } else if (blockHit) {
        aimTarget = {
          kind: 'block',
          x: blockHit.block.x,
          y: blockHit.block.y,
          z: blockHit.block.z,
          label: BLOCK_CATALOG[blockHit.block.type]?.label ?? blockHit.block.type,
          blockType: blockHit.block.type,
          shape: blockHit.block.shape,
          faceNormal: {
            x: Math.round(blockHit.normal.x),
            y: Math.round(blockHit.normal.y),
            z: Math.round(blockHit.normal.z),
          },
        };
      }
    }

    const explosivesSummary = this.world.getExplosivesAndSwitchesSummary(compX, compZ);

    return {
      playerPos: { x: px, y: py, z: pz },
      playerFacing: {
        dx: Number(dx.toFixed(2)),
        dz: Number(dz.toFixed(2)),
        cardinal,
      },
      inFrontPos: { x: frontX, y: frontY, z: frontZ },
      timeOfDay: this.timeOfDay,
      weather: this.weatherMode,
      ...(aimTarget ? { aimTarget } : {}),
      companionPos: { x: compX, y: compY, z: compZ },
      companionTrapped: this.companion.isTrapped(this.world),
      companionPerception: perceptionWithFires,
      groundHeightGrid,
      worldRegionAtlas: this.world.getWorldAtlasSummary(px, pz),
      placedStructuresSummary: this.world.getPlacedStructuresSummary(),
      structuresMemorySummary: this.world.getStructuresMemorySummary(),
      ...(blueprints ? { structureBlueprintsSummary: blueprints } : {}),
      lastTaskReportSummary: this.lastTaskReportSummary || undefined,
      companionCarrying: this.companion.getCarriedLabel(),
      playerCarrying: this.getPlayerCarriedLabel(),
      activeBotsSummary: this.bots.getSummary(),
      activeInventionsSummary: this.inventions.getSummary(),
      activeContraptionsSummary: this.contraptions.getSummary(),
      activeCreaturesSummary: this.creatures.getSummary(),
      ...(explosivesSummary ? { activeExplosivesSummary: explosivesSummary } : {}),
      companionMode: this.companion.behaviorMode,
      activeQueueCount: queueInfo.count,
      activeTaskLabel: queueInfo.label,
      activeTaskBounds: queueInfo.bounds,
      ridingVehicle:
        this.ridingInventionId
          ? this.inventions.items.find((i) => i.id === this.ridingInventionId)?.name ?? null
          : null,
      ridingContraption:
        this.ridingContraptionId
          ? this.contraptions.items.find((c) => c.id === this.ridingContraptionId)?.name ?? null
          : null,
    };
  }

  private getCardinalLabel(dx: number, dz: number): string {
    if (Math.abs(dx) > Math.abs(dz)) {
      return dx > 0 ? 'East (+X)' : 'West (-X)';
    }
    return dz > 0 ? 'South (+Z)' : 'North (-Z)';
  }

  private interactRedstoneWithLabel(x: number, y: number, z: number): string | null {
    let tx = x;
    let ty = y;
    let tz = z;
    let kind = this.redstone.interactAt(tx, ty, tz, this.world);
    if (!kind) {
      // Forgiving nearby scan if AI aimed at casing, support pedestal, or was off by 1-3 blocks
      const priorityRank: Partial<Record<BlockType, number>> = {
        redstone_button: 1,
        redstone_lever: 2,
        thruster: 3,
        nuke_core: 4,
        tnt: 5,
        weather_beacon: 6,
        iron_door: 7,
        redstone_plate: 8,
        redstone_repeater: 9,
      };
      let bestScore = Infinity;
      let bestX = x;
      let bestY = y;
      let bestZ = z;
      for (let dx = -3; dx <= 3; dx++) {
        for (let dy = -3; dy <= 3; dy++) {
          for (let dz = -3; dz <= 3; dz++) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;
            if (ny < 1 || ny > WORLD_MAX_Y) continue;
            const blk = this.world.getBlock(nx, ny, nz);
            if (!blk) continue;
            const rank = priorityRank[blk.type];
            if (!rank) continue;
            const d2 = dx * dx + dy * dy + dz * dz;
            const score = d2 + rank * 0.25;
            if (score < bestScore) {
              bestScore = score;
              bestX = nx;
              bestY = ny;
              bestZ = nz;
            }
          }
        }
      }
      if (Number.isFinite(bestScore)) {
        tx = bestX;
        ty = bestY;
        tz = bestZ;
        kind = this.redstone.interactAt(tx, ty, tz, this.world);
      }
    }
    if (!kind) return null;
    if (
      kind === 'ignite_tnt' ||
      kind === 'ignite_nuke' ||
      kind === 'launch_thruster' ||
      kind === 'toggle_weather'
    ) {
      return this.handleTechTrigger(kind, tx, ty, tz);
    }
    // If lever was toggled OFF while an un-detonated bomb/thruster is wired right nearby or downrange, re-pulse it ON so AI switch flip actually detonates!
    if (kind === 'lever' && !this.world.getBlock(tx, ty, tz)?.powered) {
      const nearEntries = this.world.getRedstoneEntries();
      const wiredBomb = nearEntries.find(
        (e) =>
          (e.type === 'nuke_core' || e.type === 'tnt' || e.type === 'thruster') &&
          Math.hypot(e.x - tx, e.z - tz) <= 135 &&
          Math.abs(e.y - ty) <= 40
      );
      if (wiredBomb) {
        this.redstone.interactAt(tx, ty, tz, this.world);
      }
    }
    this.world.syncMeshes();
    this.viewSwingTimer = 0.16;
    if (kind === 'lever' || kind === 'button' || kind === 'plate') {
      const nearContraption = this.contraptions.findNearestWithin(tx, ty, tz, 9.0);
      if (nearContraption) {
        const cMsg = this.contraptions.control(nearContraption.name, 'toggle', {
          nearX: tx,
          nearZ: tz,
        });
        soundEngine.playContraptionChime();
        if (cMsg) return cMsg;
      }
    }
    if (kind === 'lever') return 'Toggled Lever';
    if (kind === 'button') return 'Pressed Button';
    if (kind === 'repeater') return 'Adjusted Repeater';
    if (kind === 'plate') return 'Pressed Pressure Plate';
    return 'Toggled Door';
  }

  private detonateByAI(
    action: Extract<CompanionAction, { kind: 'detonate' }>
  ): { summary: string; dangerX?: number; dangerZ?: number } {
    const entries = this.world.getRedstoneEntries();
    const explosives = entries.filter(
      (e) => e.type === 'nuke_core' || e.type === 'tnt' || e.type === 'thruster'
    );
    const switches = entries.filter(
      (e) => e.type === 'redstone_lever' || e.type === 'redstone_button'
    );

    if (explosives.length === 0) {
      // Fall back to any switch near target point if no explosives remain
      if (action.x !== undefined && action.z !== undefined) {
        const msg = this.interactRedstoneWithLabel(
          action.x,
          action.y ?? this.world.getSurfaceY(action.x, action.z) + 1,
          action.z
        );
        if (msg) {
          this.callbacks.onFeedbackToast?.(msg);
          return { summary: msg };
        }
      }
      this.callbacks.onFeedbackToast?.('No bombs, TNT, or rockets placed yet!');
      return { summary: 'No bombs/rockets found to detonate' };
    }

    const refX = action.x ?? this.companion.group.position.x;
    const refZ = action.z ?? this.companion.group.position.z;

    // Group ONLY directly touching explosives into composite bombs so serial bombs stay independent!
    const used = new Set<number>();
    const targets: Array<{
      kind: 'nuke' | 'tnt' | 'missile';
      seed: VoxelEntry;
      cx: number;
      cy: number;
      cz: number;
      dist: number;
    }> = [];

    for (let i = 0; i < explosives.length; i++) {
      if (used.has(i)) continue;
      const seed = explosives[i];
      used.add(i);
      const q = [seed];
      const members = [seed];
      let hasNuke = seed.type === 'nuke_core';
      let hasThruster = seed.type === 'thruster';
      let bestSeed = seed;
      while (q.length > 0 && members.length < 180) {
        const cur = q.shift()!;
        for (let j = 0; j < explosives.length; j++) {
          if (used.has(j)) continue;
          const other = explosives[j];
          if (
            Math.abs(other.x - cur.x) <= 1 &&
            Math.abs(other.y - cur.y) <= 1 &&
            Math.abs(other.z - cur.z) <= 1
          ) {
            used.add(j);
            q.push(other);
            members.push(other);
            if (other.type === 'nuke_core') {
              hasNuke = true;
              bestSeed = other;
            }
            if (other.type === 'thruster') {
              hasThruster = true;
              bestSeed = other;
            }
          }
        }
      }
      const kind: 'nuke' | 'tnt' | 'missile' = hasThruster ? 'missile' : hasNuke ? 'nuke' : 'tnt';
      targets.push({
        kind,
        seed: bestSeed,
        cx: bestSeed.x,
        cy: bestSeed.y,
        cz: bestSeed.z,
        dist: Math.hypot(bestSeed.x - refX, bestSeed.z - refZ),
      });
    }

    const mode = action.target ?? 'nearest';
    let filtered = targets.filter((t) => {
      if (mode === 'nuke') return t.kind === 'nuke';
      if (mode === 'tnt') return t.kind === 'tnt';
      if (mode === 'missile') return t.kind === 'missile';
      return true;
    });
    if (filtered.length === 0) filtered = targets;
    filtered.sort((a, b) => a.dist - b.dist);

    // If user placed a serial line/battery of bombs nearby without specifying exact single coords, trigger the whole serial cluster cleanly!
    const nearest = filtered[0];
    const serialCluster =
      mode !== 'all' && action.x === undefined && action.z === undefined && nearest
        ? filtered.filter((t) => Math.hypot(t.cx - nearest.cx, t.cz - nearest.cz) <= 28)
        : [nearest];

    const chosen = mode === 'all' ? filtered : serialCluster;
    const results: string[] = [];
    let primaryDangerX: number | undefined;
    let primaryDangerZ: number | undefined;
    const guidedTarget =
      action.targetX !== undefined && action.targetZ !== undefined
        ? {
            x: action.targetX,
            y: action.targetY ?? this.world.getSurfaceY(action.targetX, action.targetZ) + 1,
            z: action.targetZ,
          }
        : undefined;

    for (let idx = 0; idx < chosen.length; idx++) {
      const t = chosen[idx];
      if (!t) continue;
      // Press/flip connected remote switch if present for satisfying visual/audio click
      const connSw = switches.find(
        (s) => Math.hypot(s.x - t.cx, s.z - t.cz) <= 56 && Math.abs(s.y - t.cy) <= 14
      );
      if (connSw && idx === 0) {
        this.redstone.interactAt(connSw.x, connSw.y, connSw.z, this.world);
        this.spawnBlockParticles(connSw.x, connSw.y + 0.4, connSw.z, '#ef4444', 6);
      }

      if (t.kind === 'missile') {
        const msg = this.launchThrusterAt(t.seed.x, t.seed.y, t.seed.z, guidedTarget);
        if (msg) results.push(msg);
      } else if (t.kind === 'nuke') {
        const delay = 2.1 + idx * 0.48;
        if (this.igniteNukeAt(t.seed.x, t.seed.y, t.seed.z, delay)) {
          results.push(`Armed Atom Bomb @(${t.cx},${t.cy},${t.cz})`);
          if (primaryDangerX === undefined) {
            primaryDangerX = t.cx;
            primaryDangerZ = t.cz;
          }
        }
      } else {
        const delay = 1.65 + idx * 0.3;
        if (this.igniteTntAt(t.seed.x, t.seed.y, t.seed.z, delay)) {
          results.push(`Ignited Bomb @(${t.cx},${t.cy},${t.cz})`);
          if (primaryDangerX === undefined) {
            primaryDangerX = t.cx;
            primaryDangerZ = t.cz;
          }
        }
      }
    }

    this.world.syncMeshes();
    this.redstone.markDirty();
    if (results.length === 0) {
      return { summary: 'Explosives already detonating or triggered' };
    }
    const label = results.join(' · ');
    this.callbacks.onFeedbackToast?.(label);
    return {
      summary: label,
      dangerX: primaryDangerX,
      dangerZ: primaryDangerZ,
    };
  }

  private isBombConnectedToSwitches(
    bombs: VoxelEntry[],
    switches: VoxelEntry[]
  ): { connected: boolean; reachableNodes: VoxelEntry[]; repeatersFound: number } {
    if (bombs.length === 0 || switches.length === 0) {
      return { connected: false, reachableNodes: [], repeatersFound: 0 };
    }

    const bombKeys = new Set<string>(bombs.map((b) => coordKey(b.x, b.y, b.z)));
    const visited = new Set<string>();
    const queue: Array<{ x: number; y: number; z: number; kind: 'emitter' | 'wire' | 'casing'; casingDepth: number }> = [];
    const reachableNodes: VoxelEntry[] = [];
    let repeatersFound = 0;

    for (const sw of switches) {
      const sk = coordKey(sw.x, sw.y, sw.z);
      if (visited.has(sk)) continue;
      visited.add(sk);
      queue.push({ x: sw.x, y: sw.y, z: sw.z, kind: 'emitter', casingDepth: 0 });
      reachableNodes.push(sw);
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

    let connected = false;
    let head = 0;
    while (head < queue.length && visited.size < 4500) {
      const cur = queue[head++];

      if (cur.kind === 'emitter' || cur.kind === 'wire') {
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          const nz = cur.z + dz;
          if (ny < 1 || ny > WORLD_MAX_Y) continue;
          const nk = coordKey(nx, ny, nz);
          if (bombKeys.has(nk)) {
            connected = true;
          }
          const nb = this.world.getBlock(nx, ny, nz);
          if (!nb || visited.has(nk)) continue;
          if (nb.type === 'redstone_wire') {
            visited.add(nk);
            queue.push({ x: nx, y: ny, z: nz, kind: 'wire', casingDepth: 0 });
            reachableNodes.push(nb);
          } else if (nb.type === 'redstone_repeater') {
            visited.add(nk);
            repeatersFound++;
            queue.push({ x: nx, y: ny, z: nz, kind: 'emitter', casingDepth: 0 });
            reachableNodes.push(nb);
          } else if (BOMB_CASING_TYPES.has(nb.type) || BOMB_EXPLOSIVE_TYPES.has(nb.type)) {
            visited.add(nk);
            queue.push({ x: nx, y: ny, z: nz, kind: 'casing', casingDepth: 1 });
          }
        }
      }

      if (cur.kind === 'wire') {
        for (const [dx, dz] of CARDINAL_4) {
          for (const dy of [-1, 0, 1]) {
            const nx = cur.x + dx;
            const ny = cur.y + dy;
            const nz = cur.z + dz;
            if (ny < 1 || ny > WORLD_MAX_Y) continue;
            const nk = coordKey(nx, ny, nz);
            if (bombKeys.has(nk)) connected = true;
            if (visited.has(nk)) continue;
            const nb = this.world.getBlock(nx, ny, nz);
            if (!nb) continue;
            if (nb.type === 'redstone_wire') {
              visited.add(nk);
              queue.push({ x: nx, y: ny, z: nz, kind: 'wire', casingDepth: 0 });
              reachableNodes.push(nb);
            } else if (nb.type === 'redstone_repeater') {
              visited.add(nk);
              repeatersFound++;
              queue.push({ x: nx, y: ny, z: nz, kind: 'emitter', casingDepth: 0 });
              reachableNodes.push(nb);
            }
          }
        }
      }

      if (cur.kind === 'casing' && cur.casingDepth < 3) {
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          const nz = cur.z + dz;
          if (ny < 1 || ny > WORLD_MAX_Y) continue;
          const nk = coordKey(nx, ny, nz);
          if (bombKeys.has(nk)) {
            connected = true;
          }
          if (visited.has(nk)) continue;
          const nb = this.world.getBlock(nx, ny, nz);
          if (nb && (BOMB_CASING_TYPES.has(nb.type) || BOMB_EXPLOSIVE_TYPES.has(nb.type))) {
            visited.add(nk);
            queue.push({ x: nx, y: ny, z: nz, kind: 'casing', casingDepth: cur.casingDepth + 1 });
          }
        }
      }
    }

    return { connected, reachableNodes, repeatersFound };
  }

  private placeVerticalSkyConduit(
    wx: number,
    fromY: number,
    toY: number,
    wz: number,
    repeaterFacing: BlockFacing
  ): number {
    let placed = 0;
    const minY = Math.min(fromY, toY);
    const maxY = Math.max(fromY, toY);
    const span = maxY - minY;
    const midY = Math.round((fromY + toY) / 2);

    // Ensure a single floor support pad strictly underneath the shaft bottom (never inside the shaft)
    if (minY > 1 && !this.world.isSolidAt(wx, minY - 1, wz)) {
      this.world.setBlock(wx, minY - 1, wz, 'slate', true);
    }

    const yStep = toY > fromY ? 1 : -1;
    for (let ry = fromY; ; ry += yStep) {
      const clampedY = THREE.MathUtils.clamp(ry, 2, WORLD_MAX_Y - 2);
      const rBlk = this.world.getBlock(wx, clampedY, wz);
      if (rBlk && !BOMB_EXPLOSIVE_TYPES.has(rBlk.type)) {
        this.world.removeBlock(wx, clampedY, wz);
      }
      if (!rBlk || !BOMB_EXPLOSIVE_TYPES.has(rBlk.type)) {
        const useRepeater = span >= 8 && clampedY === midY;
        if (useRepeater) {
          this.world.setBlock(wx, clampedY, wz, 'redstone_repeater', true, undefined, 'cube', repeaterFacing);
        } else {
          this.world.setBlock(wx, clampedY, wz, 'redstone_wire', true);
        }
        placed++;
      }
      if (ry === toY) break;
    }
    return placed;
  }

  private bridgeWireBetween(
    sx: number,
    sy: number,
    sz: number,
    tx: number,
    ty: number,
    tz: number,
    repeaterFacing: BlockFacing
  ): number {
    let placed = 0;
    let cx = sx;
    let cz = sz;

    // 1. Climb vertically first if needed so horizontal leg enters bomb cleanly at target height
    if (sy !== ty) {
      placed += this.placeVerticalSkyConduit(cx, sy, ty, cz, repeaterFacing);
    }

    // 2. Bridge horizontally along X then Z at targetY without overwriting explosives
    let stepIdx = 0;
    const stepAxis = (nx: number, nz: number) => {
      stepIdx++;
      const existing = this.world.getBlock(nx, ty, nz);
      if (existing && (BOMB_EXPLOSIVE_TYPES.has(existing.type) || BOMB_CASING_TYPES.has(existing.type))) {
        return;
      }
      if (existing) {
        this.world.removeBlock(nx, ty, nz);
      }
      const distLeft = Math.abs(tx - nx) + Math.abs(tz - nz);
      if (stepIdx % 12 === 0 && distLeft >= 2) {
        this.world.setBlock(nx, ty, nz, 'redstone_repeater', true, undefined, 'cube', repeaterFacing);
      } else {
        this.world.setBlock(nx, ty, nz, 'redstone_wire', true);
      }
      placed++;
    };

    while (cx !== tx) {
      cx += Math.sign(tx - cx);
      if (cx === tx && cz === tz) break;
      stepAxis(cx, cz);
    }
    while (cz !== tz) {
      cz += Math.sign(tz - cz);
      if (cx === tx && cz === tz) break;
      stepAxis(cx, cz);
    }
    return placed;
  }

  private maybeAutoWireBombLine(report: TaskExecutionReport): string | null {
    if (report.status !== 'completed' || !report.bounds) return null;
    const tntPlaced = report.materials.tnt ?? 0;
    const nukePlaced = report.materials.nuke_core ?? 0;
    const thrusterPlaced = report.materials.thruster ?? 0;
    const wireOrSwitchPlaced =
      (report.materials.redstone_wire ?? 0) +
      (report.materials.redstone_repeater ?? 0) +
      (report.materials.redstone_lever ?? 0) +
      (report.materials.redstone_button ?? 0);

    // Only auto-wire static bombs/nukes (missiles use thruster pads)
    if (thrusterPlaced > 0) {
      return null;
    }

    const entries = this.world.getRedstoneEntries();
    const { x1, y1, z1, x2, y2, z2 } = report.bounds;
    let bombs: VoxelEntry[] = [];

    if (tntPlaced + nukePlaced > 0) {
      bombs = entries.filter(
        (e) =>
          (e.type === 'tnt' || e.type === 'nuke_core') &&
          e.x >= x1 - 1 &&
          e.x <= x2 + 1 &&
          e.y >= y1 - 1 &&
          e.y <= y2 + 1 &&
          e.z >= z1 - 1 &&
          e.z <= z2 + 1
      );
    } else if (wireOrSwitchPlaced > 0) {
      // Follow-up wiring/repeater/switch edit: check if nearby bombs are still electrically disconnected
      const bCx = Math.round((x1 + x2) / 2);
      const bCz = Math.round((z1 + z2) / 2);
      const nearbyBombs = entries.filter(
        (e) =>
          (e.type === 'tnt' || e.type === 'nuke_core') &&
          Math.hypot(e.x - bCx, e.z - bCz) <= 85
      );
      if (nearbyBombs.length > 0) {
        const allSwitches = entries.filter(
          (e) =>
            e.type === 'redstone_lever' ||
            e.type === 'redstone_button' ||
            e.type === 'redstone_plate' ||
            e.type === 'redstone_torch'
        );
        const conn = this.isBombConnectedToSwitches(nearbyBombs, allSwitches);
        if (conn.connected) {
          return null;
        }
        bombs = nearbyBombs;
      }
    }
    if (bombs.length === 0) return null;

    let sx = 0,
      sy = 0,
      sz = 0;
    for (const b of bombs) {
      sx += b.x;
      sy += b.y;
      sz += b.z;
    }
    const cx = Math.round(sx / bombs.length);
    const cy = Math.round(sy / bombs.length);
    const cz = Math.round(sz / bombs.length);

    const hasNuke = bombs.some((b) => b.type === 'nuke_core') || nukePlaced > 0 || (report.materials.uranium ?? 0) >= 2;
    const minSafeDist = hasNuke ? 28 : 16;
    const maxSafeCheck = 120;

    // Choose cardinal direction pointing roughly toward player/open terrain
    const toPlayerX = this.playerPos.x - cx;
    const toPlayerZ = this.playerPos.z - cz;
    const dirX = Math.abs(toPlayerX) >= Math.abs(toPlayerZ) ? Math.sign(toPlayerX) || 1 : 0;
    const dirZ = Math.abs(toPlayerX) >= Math.abs(toPlayerZ) ? 0 : Math.sign(toPlayerZ) || 1;
    const repeaterFacing: BlockFacing =
      dirX > 0 ? 'w' : dirX < 0 ? 'e' : dirZ > 0 ? 'n' : 's';

    // Pick bomb block closest to the wire direction for guaranteed direct electrical contact
    let anchorBomb = bombs[0];
    let bestAnchorScore = -Infinity;
    for (const b of bombs) {
      const score = (b.x - cx) * dirX + (b.z - cz) * dirZ - Math.abs(b.y - cy) * 0.1;
      if (score > bestAnchorScore) {
        bestAnchorScore = score;
        anchorBomb = b;
      }
    }

    // Check if a safe switch already exists nearby (within 120m)
    const existingSwitches = entries.filter((e) => {
      if (
        e.type !== 'redstone_lever' &&
        e.type !== 'redstone_button' &&
        e.type !== 'redstone_plate'
      ) {
        return false;
      }
      const d = Math.hypot(e.x - cx, e.z - cz);
      return d >= minSafeDist && d <= maxSafeCheck && Math.abs(e.y - cy) <= 45;
    });

    if (existingSwitches.length > 0) {
      const check = this.isBombConnectedToSwitches(bombs, existingSwitches);
      if (check.connected) {
        return null;
      }

      // Existing switch exists, but its sky/ground wire is disconnected! Repair bridge from closest reachable tip to anchorBomb!
      let bestTip = check.reachableNodes[0];
      let bestTipDist = Infinity;
      for (const n of check.reachableNodes) {
        const d = Math.hypot(n.x - anchorBomb.x, n.y - anchorBomb.y, n.z - anchorBomb.z);
        if (d < bestTipDist) {
          bestTipDist = d;
          bestTip = n;
        }
      }
      if (bestTip && bestTipDist <= 42) {
        const tipToBombDx = anchorBomb.x - bestTip.x;
        const tipToBombDz = anchorBomb.z - bestTip.z;
        const bridgeFacing: BlockFacing =
          Math.abs(tipToBombDx) >= Math.abs(tipToBombDz)
            ? tipToBombDx >= 0
              ? 'e'
              : 'w'
            : tipToBombDz >= 0
              ? 's'
              : 'n';
        const repairedCount = this.bridgeWireBetween(
          bestTip.x,
          bestTip.y,
          bestTip.z,
          anchorBomb.x,
          anchorBomb.y,
          anchorBomb.z,
          bridgeFacing
        );
        if (repairedCount > 0) {
          this.world.syncMeshes();
          this.redstone.markDirty();
          this.callbacks.onFeedbackToast?.(
            `Repaired sky wire & repeater connection to bomb (+${repairedCount} links)`
          );
          return `repairedSkyWire=+${repairedCount}`;
        }
      }
    }

    // Walk outward from anchorBomb along chosen axis until past outer casing
    let startDist = 1;
    while (startDist <= 10) {
      const px = anchorBomb.x + dirX * startDist;
      const pz = anchorBomb.z + dirZ * startDist;
      const blk = this.world.getBlock(px, anchorBomb.y, pz);
      if (!blk || (!BOMB_EXPLOSIVE_TYPES.has(blk.type) && !BOMB_CASING_TYPES.has(blk.type))) {
        break;
      }
      startDist++;
    }

    // Far safe stand-off distance: 26-34 blocks for bombs, 40-48 blocks for atom bombs
    const lineLen = hasNuke
      ? Math.min(48, Math.max(40, 38 + Math.round(nukePlaced * 1.5)))
      : Math.min(34, Math.max(26, 24 + Math.round(tntPlaced * 0.8)));

    const startSurfY = this.world.getSurfaceY(anchorBomb.x, anchorBomb.z);
    const isSkyBomb = anchorBomb.y > startSurfY + 3;

    let prevY = THREE.MathUtils.clamp(anchorBomb.y, 2, WORLD_MAX_Y - 3);
    let endX = anchorBomb.x + dirX * (startDist + lineLen);
    let endZ = anchorBomb.z + dirZ * (startDist + lineLen);
    let endY = prevY;
    let placedWireCount = 0;

    for (let step = 0; step < lineLen; step++) {
      const wx = THREE.MathUtils.clamp(
        anchorBomb.x + dirX * (startDist + step),
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );
      const wz = THREE.MathUtils.clamp(
        anchorBomb.z + dirZ * (startDist + step),
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );
      const surfY = this.world.getSurfaceY(wx, wz);

      // Boost signal every 12 blocks along ground with properly rotated repeaters
      const isRepeaterStep = step >= 10 && step <= lineLen - 4 && step % 12 === 0;
      const nearRepeater =
        isRepeaterStep ||
        (step >= 9 && step <= lineLen - 3 && ((step + 1) % 12 === 0 || (step - 1) % 12 === 0));

      // Keep step 0 (and step 1 if in sky) horizontal right out of the sky bomb before dropping down cleanly
      let targetY = step === 0 || (isSkyBomb && step === 1) ? prevY : surfY + 1;
      if (nearRepeater && !(isSkyBomb && step <= 2)) {
        targetY = prevY;
      }
      const wy = THREE.MathUtils.clamp(targetY, 2, WORLD_MAX_Y - 3);

      // Build clean vertical sky riser shaft (with midpoint sky repeater on tall climbs)
      if (step > 0 && Math.abs(wy - prevY) > 1) {
        const yStep = wy > prevY ? 1 : -1;
        placedWireCount += this.placeVerticalSkyConduit(
          wx,
          prevY,
          wy - yStep,
          wz,
          repeaterFacing
        );
      }

      // Clear any obstructing non-bomb block along wire path and place solid ground support (skip slate under floating sky launch stub)
      const existingAt = this.world.getBlock(wx, wy, wz);
      if (existingAt && !BOMB_EXPLOSIVE_TYPES.has(existingAt.type)) {
        this.world.removeBlock(wx, wy, wz);
      }
      const existingAbove = this.world.getBlock(wx, wy + 1, wz);
      if (existingAbove && existingAbove.type === 'leaves') {
        this.world.removeBlock(wx, wy + 1, wz);
      }
      if (!isSkyBomb || step >= 2) {
        if (!this.world.isSolidAt(wx, wy - 1, wz)) {
          this.world.setBlock(wx, wy - 1, wz, 'slate', true);
        }
      }

      const curBlk = this.world.getBlock(wx, wy, wz);
      if (!curBlk || !BOMB_EXPLOSIVE_TYPES.has(curBlk.type)) {
        if (isRepeaterStep) {
          this.world.setBlock(wx, wy, wz, 'redstone_repeater', true, undefined, 'cube', repeaterFacing);
        } else {
          this.world.setBlock(wx, wy, wz, 'redstone_wire', true);
        }
        placedWireCount++;
      }
      prevY = wy;
      endX = wx;
      endZ = wz;
      endY = wy;
    }

    if (placedWireCount === 0) return null;

    // Place clean remote detonator pedestal + lever/button switch + beacon lantern at far safe end
    const swX = THREE.MathUtils.clamp(endX + dirX, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
    const swZ = THREE.MathUtils.clamp(endZ + dirZ, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
    const pedY = THREE.MathUtils.clamp(endY, 2, WORLD_MAX_Y - 3);
    this.world.setBlock(swX, pedY - 1, swZ, 'slate', true);
    this.world.setBlock(swX, pedY, swZ, 'slate', true);
    this.world.setBlock(swX, pedY + 1, swZ, 'redstone_lever', true);
    const sideX = THREE.MathUtils.clamp(swX + (dirZ !== 0 ? 1 : 0), WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
    const sideZ = THREE.MathUtils.clamp(swZ + (dirX !== 0 ? 1 : 0), WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
    if (!this.world.isSolidAt(sideX, pedY, sideZ)) {
      this.world.setBlock(sideX, pedY, sideZ, 'slate', true);
    }
    this.world.setBlock(sideX, pedY + 1, sideZ, 'lantern', true);

    this.world.syncMeshes();
    this.redstone.markDirty();
    this.spawnBlockParticles(swX, pedY + 1.4, swZ, '#38bdf8', 12);
    this.callbacks.onFeedbackToast?.(
      `Safe remote detonator wired ${lineLen}m away with repeaters at (${swX}, ${pedY + 1}, ${swZ})`
    );
    return `autoSwitch=(${swX},${pedY + 1},${swZ})`;
  }

  private maybeEnsureBuildingEntrance(report: TaskExecutionReport): string | null {
    if (report.status !== 'completed' || !report.bounds || report.blocksPlaced < 20) {
      return null;
    }
    const { x1, y1, z1, x2, y2, z2 } = report.bounds;
    const w = x2 - x1 + 1;
    const h = y2 - y1 + 1;
    const d = z2 - z1 + 1;
    if (w < 5 || d < 5 || h < 4) return null;

    const buildingRegex =
      /\b(house|home|building|villa|mansion|palace|castle|cabin|hut|tower|fort|bunker|basement|room|shop|hall|temple|mosque|garage|bari|ghor|durg|durgo|gate|compound|wall|walls|apartment|hotel|hospital|school|office|base|shelter|cottage)\b/i;
    const nonBuildingRegex =
      /\b(bomb|nuke|tnt|rocket|missile|tree|forest|pond|lake|river|pool|mountain|hill|statue|bridge|pyramid|sphere|dome|crater|ship|train|car|bike|plane|jet)\b/i;

    const isExplicitBuilding = buildingRegex.test(report.label);
    if (nonBuildingRegex.test(report.label) && !isExplicitBuilding) {
      return null;
    }
    if (!isExplicitBuilding && !(report.blocksPlaced >= 48 && w >= 6 && d >= 6 && h >= 4)) {
      return null;
    }

    const res = this.world.ensureBuildingEntrance(
      x1,
      y1,
      z1,
      x2,
      y2,
      z2,
      Math.round(this.playerPos.x),
      Math.round(this.playerPos.z)
    );
    if (!res.fixed) return null;

    this.redstone.markDirty();
    if (res.doorX !== undefined && res.doorY !== undefined && res.doorZ !== undefined) {
      this.spawnBlockParticles(res.doorX, res.doorY + 0.5, res.doorZ, '#38bdf8', 10);
    }

    const toast =
      res.hollowed && res.doorX !== undefined
        ? 'Hollowed sealed interior & opened walk-in doorway'
        : res.hollowed
          ? 'Hollowed sealed building interior'
          : 'Opened clear walk-in doorway into structure';
    this.callbacks.onFeedbackToast?.(toast);

    const parts: string[] = [];
    if (res.hollowed) parts.push('autoHollow=true');
    if (res.doorX !== undefined && res.doorY !== undefined && res.doorZ !== undefined) {
      parts.push(`autoDoor=(${res.doorX},${res.doorY},${res.doorZ})`);
    }
    return parts.join(', ') || 'autoEntrance=true';
  }

  private handleTechTrigger(kind: TechTriggerKind, x: number, y: number, z: number): string | null {
    this.viewSwingTimer = 0.16;
    if (kind === 'ignite_tnt') {
      if (this.igniteTntAt(x, y, z)) {
        return 'Bomb / TNT Ignited!';
      }
      return null;
    }
    if (kind === 'ignite_nuke') {
      if (this.igniteNukeAt(x, y, z)) {
        return 'CRITICAL: Nuclear Atom Bomb Armed!';
      }
      return null;
    }
    if (kind === 'launch_thruster') {
      return this.launchThrusterAt(x, y, z);
    }
    if (kind === 'toggle_weather') {
      const next = this.cycleWeatherMode();
      return `Weather: ${next.toUpperCase()}`;
    }
    return null;
  }

  private clearActiveTechEntities() {
    for (const f of this.activeTntFuses) {
      this.scene.remove(f.mesh);
      f.mesh.geometry.dispose();
      f.mat.dispose();
    }
    this.activeTntFuses.length = 0;

    for (const craft of this.activeCrafts) {
      this.scene.remove(craft.group);
      craft.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (m.userData?.isPlume && !Array.isArray(m.material)) {
            m.material.dispose();
          }
        }
      });
    }
    this.activeCrafts.length = 0;

    for (const b of this.activeBlasts) {
      this.scene.remove(b.fireball);
      this.scene.remove(b.shockRing);
      b.fireball.geometry.dispose();
      b.fireballMat.dispose();
      b.shockRing.geometry.dispose();
      b.shockRingMat.dispose();
    }
    this.activeBlasts.length = 0;

    for (const fb of this.activeFallingBlocks) {
      this.scene.remove(fb.mesh);
      fb.mesh.geometry.dispose();
    }
    this.activeFallingBlocks.length = 0;
    this.activeSmokePlumes.length = 0;
    this.activeWaterGeysers.length = 0;
    this.activeMushroomClouds.length = 0;
    this.fluidDrainZones.length = 0;
    for (const pr of this.activeProjectiles) {
      this.scene.remove(pr.mesh);
      pr.mesh.geometry.dispose();
      pr.mat.dispose();
    }
    this.activeProjectiles.length = 0;
    this.activeRadiationZones.length = 0;
    this.fluidQueue.length = 0;
    this.fluidInQueue.clear();
    this.fluidFlowDist.clear();

    this.blastLightIntensity = 0;
    this.blastLight.intensity = 0;
    this.cameraShakeIntensity = 0;
    this.blastExposureBoost = 0;
    this.renderer.toneMappingExposure = 1.05;
  }

  private assembleBombCluster(sx: number, sy: number, sz: number): {
    blocks: VoxelEntry[];
    cx: number;
    cy: number;
    cz: number;
    isNuclear: boolean;
    blastRadius: number;
  } | null {
    const start = this.world.getBlock(sx, sy, sz);
    if (!start || (!BOMB_EXPLOSIVE_TYPES.has(start.type) && start.type !== 'nuke_core' && start.type !== 'tnt')) {
      return null;
    }

    const dirs6: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];

    const visited = new Set<string>([`${sx},${sy},${sz}`]);
    const queue: Array<[number, number, number]> = [[sx, sy, sz]];
    const blocks: VoxelEntry[] = [];
    let explosiveMass = 0;
    let nukeCount = 0;
    let uraniumCount = 0;
    let casingCount = 0;

    while (queue.length > 0 && blocks.length < 160) {
      const [bx, by, bz] = queue.shift()!;
      const entry = this.world.getBlock(bx, by, bz);
      if (!entry || by <= 0) continue;

      const isExplosive = BOMB_EXPLOSIVE_TYPES.has(entry.type);
      const isCasing = BOMB_CASING_TYPES.has(entry.type);
      if (!isExplosive && !isCasing) continue;

      blocks.push(entry);
      if (entry.type === 'tnt') explosiveMass += 1;
      else if (entry.type === 'uranium') {
        explosiveMass += 2.5;
        uraniumCount++;
      } else if (entry.type === 'nuke_core') {
        explosiveMass += 6;
        nukeCount++;
      } else {
        casingCount++;
      }

      for (const [dx, dy, dz] of dirs6) {
        const nx = bx + dx;
        const ny = by + dy;
        const nz = bz + dz;
        const k = `${nx},${ny},${nz}`;
        if (visited.has(k) || ny <= 0 || ny > WORLD_MAX_Y) continue;
        visited.add(k);
        const nb = this.world.getBlock(nx, ny, nz);
        if (!nb) continue;
        if (BOMB_EXPLOSIVE_TYPES.has(nb.type)) {
          queue.push([nx, ny, nz]);
        } else if (
          isExplosive &&
          BOMB_CASING_TYPES.has(nb.type) &&
          Math.abs(nx - sx) <= 3 &&
          Math.abs(nz - sz) <= 3 &&
          ny >= sy - 1 &&
          casingCount < 48
        ) {
          // Only absorb immediate shell blocks touching an explosive core — never bridge across a shared floor to swallow separate serial bombs!
          blocks.push(nb);
          casingCount++;
        }
      }
    }

    if (blocks.length === 0) return null;

    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    for (const b of blocks) {
      sumX += b.x;
      sumY += b.y;
      sumZ += b.z;
    }
    const cx = sumX / blocks.length;
    const cy = sumY / blocks.length;
    const cz = sumZ / blocks.length;
    const isNuclear = nukeCount > 0 || uraniumCount >= 2;

    const blastRadius = isNuclear
      ? Math.min(26, 11.5 + Math.cbrt(Math.max(1, explosiveMass)) * 2.4 + casingCount * 0.05)
      : blocks.length <= 2 && explosiveMass <= 1.2
      ? 4.4
      : Math.min(18.5, 4.4 + Math.cbrt(Math.max(1, explosiveMass)) * 2.25 + casingCount * 0.04);

    return { blocks, cx, cy, cz, isNuclear, blastRadius };
  }

  private igniteTntAt(x: number, y: number, z: number, duration = 1.9): boolean {
    const entry = this.world.getBlock(x, y, z);
    if (!entry || entry.type !== 'tnt') return false;
    const cluster = this.assembleBombCluster(x, y, z);
    if (!cluster) return false;

    for (const blk of cluster.blocks) {
      this.world.removeBlock(blk.x, blk.y, blk.z);
    }
    this.world.syncMeshes();
    this.redstone.markDirty();

    const scale = Math.min(2.2, 1 + Math.cbrt(cluster.blocks.length - 1) * 0.18);
    const geo = new THREE.BoxGeometry(scale, scale, scale);
    const mat = new THREE.MeshStandardMaterial({
      color: cluster.isNuclear ? '#a3e635' : '#ef4444',
      emissive: cluster.isNuclear ? '#84cc16' : '#ff4500',
      emissiveIntensity: cluster.isNuclear ? 1.25 : 0.75,
      roughness: 0.4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cluster.cx, cluster.cy, cluster.cz);
    this.scene.add(mesh);

    soundEngine.playIgnite();
    this.spawnBlockParticles(cluster.cx, cluster.cy + 0.65, cluster.cz, cluster.isNuclear ? '#a3e635' : '#fde047', 14);
    this.activeTntFuses.push({
      x: cluster.cx,
      y: cluster.cy,
      z: cluster.cz,
      timer: duration,
      duration,
      isNuclear: cluster.isNuclear,
      blastRadius: cluster.blastRadius,
      mesh,
      mat,
    });
    return true;
  }

  private igniteNukeAt(x: number, y: number, z: number, duration = 2.6): boolean {
    const entry = this.world.getBlock(x, y, z);
    if (!entry || entry.type !== 'nuke_core') return false;
    const cluster = this.assembleBombCluster(x, y, z);
    if (!cluster) return false;

    for (const blk of cluster.blocks) {
      this.world.removeBlock(blk.x, blk.y, blk.z);
    }
    this.world.syncMeshes();
    this.redstone.markDirty();

    const scale = Math.min(2.6, 1.08 + Math.cbrt(cluster.blocks.length - 1) * 0.2);
    const geo = new THREE.BoxGeometry(scale, scale, scale);
    const mat = new THREE.MeshStandardMaterial({
      color: '#a3e635',
      emissive: '#84cc16',
      emissiveIntensity: 1.35,
      metalness: 0.5,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cluster.cx, cluster.cy, cluster.cz);
    this.scene.add(mesh);

    soundEngine.playIgnite();
    this.spawnBlockParticles(cluster.cx, cluster.cy + 0.7, cluster.cz, '#a3e635', 22, 4.8, 2.4, 3.8, 8, 1.4, 0.6);
    this.activeTntFuses.push({
      x: cluster.cx,
      y: cluster.cy,
      z: cluster.cz,
      timer: duration,
      duration,
      isNuclear: true,
      blastRadius: Math.max(12, cluster.blastRadius),
      mesh,
      mat,
    });
    return true;
  }

  private spawnFallingDebris(
    entry: VoxelEntry,
    vx: number,
    vy: number,
    vz: number,
    baseScale = 0.78,
    bouncesLeft = 1,
    maxAge = 3.2,
    isWater = false
  ) {
    if (this.activeFallingBlocks.length >= MAX_FALLING_BLOCKS) return;
    const geo = this.createCraftVoxelGeometry(entry.shape);
    const mat = this.materialSet.materials[entry.type];
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(entry.x, entry.y, entry.z);
    mesh.scale.setScalar(baseScale);
    const yawMap: Record<BlockFacing, number> = {
      n: 0,
      e: -Math.PI / 2,
      s: Math.PI,
      w: Math.PI / 2,
    };
    mesh.rotation.y = yawMap[entry.facing ?? 'n'];
    this.scene.add(mesh);

    this.activeFallingBlocks.push({
      mesh,
      vx,
      vy,
      vz,
      rx: (Math.random() - 0.5) * 6.5,
      ry: (Math.random() - 0.5) * 6.5,
      rz: (Math.random() - 0.5) * 6.5,
      age: 0,
      maxAge,
      bouncesLeft,
      color: isWater ? '#e0f2fe' : BLOCK_CATALOG[entry.type].color,
      baseScale,
      vanishing: false,
      isWater,
    });
  }

  private collapseUnsupportedStructures(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    removedCoords: Array<[number, number, number]>
  ) {
    if (removedCoords.length === 0) return;

    const dirs6: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];

    const seedMap = new Map<string, [number, number, number]>();
    for (const [rx, ry, rz] of removedCoords) {
      for (const [dx, dy, dz] of dirs6) {
        const nx = rx + dx;
        const ny = ry + dy;
        const nz = rz + dz;
        if (ny <= 1 || ny > WORLD_MAX_Y) continue;
        const nb = this.world.getBlock(nx, ny, nz);
        if (!nb || nb.type === 'water' || nb.type === 'fire' || nb.type === 'obsidian') continue;
        seedMap.set(`${nx},${ny},${nz}`, [nx, ny, nz]);
      }
    }

    if (seedMap.size === 0) return;

    const visitedGlobal = new Set<string>();
    const toCollapse: VoxelEntry[] = [];
    const MAX_SCAN = 2600;
    const anchorDistLimit = radius + 14.0;

    for (const [startKey, [sx, sy, sz]] of seedMap) {
      if (visitedGlobal.has(startKey)) continue;
      const startEntry = this.world.getBlock(sx, sy, sz);
      if (!startEntry) continue;

      const component: VoxelEntry[] = [];
      const queue: Array<[number, number, number]> = [[sx, sy, sz]];
      visitedGlobal.add(startKey);
      let isGrounded = false;

      while (queue.length > 0) {
        const [bx, by, bz] = queue.shift()!;
        const entry = this.world.getBlock(bx, by, bz);
        if (!entry || entry.type === 'water' || entry.type === 'fire') continue;

        component.push(entry);

        if (
          by <= 1 ||
          (by <= this.world.getUndergroundTopY(bx, bz) + 2 &&
            NATURAL_GROUND_TYPES.has(entry.type)) ||
          (NATURAL_GROUND_TYPES.has(entry.type) &&
            Math.hypot(bx - cx, bz - cz) > anchorDistLimit) ||
          component.length >= MAX_SCAN
        ) {
          isGrounded = true;
          break;
        }

        for (const [dx, dy, dz] of dirs6) {
          const nx = bx + dx;
          const ny = by + dy;
          const nz = bz + dz;
          const k = `${nx},${ny},${nz}`;
          if (visitedGlobal.has(k) || ny < 0 || ny > WORLD_MAX_Y) continue;
          const nb = this.world.getBlock(nx, ny, nz);
          if (!nb || nb.type === 'water' || nb.type === 'fire') continue;
          visitedGlobal.add(k);
          queue.push([nx, ny, nz]);
        }
      }

      if (!isGrounded && component.length > 0 && component.length < MAX_SCAN) {
        for (const item of component) {
          toCollapse.push(item);
        }
      }
    }

    // Also crumble small dangling overhang shards directly over the crater rim
    const overhangSet = new Set<string>(toCollapse.map((b) => `${b.x},${b.y},${b.z}`));
    for (const [key, [sx, sy, sz]] of seedMap) {
      if (overhangSet.has(key)) continue;
      if (sy <= Math.max(1, cy - 0.5)) continue;
      if (Math.hypot(sx - cx, sy - cy, sz - cz) > radius + 1.85) continue;
      const below = this.world.getBlock(sx, sy - 1, sz);
      if (below && BLOCK_CATALOG[below.type].solid) continue;
      let horizNeighbors = 0;
      if (this.world.getBlock(sx + 1, sy, sz)) horizNeighbors++;
      if (this.world.getBlock(sx - 1, sy, sz)) horizNeighbors++;
      if (this.world.getBlock(sx, sy, sz + 1)) horizNeighbors++;
      if (this.world.getBlock(sx, sy, sz - 1)) horizNeighbors++;
      if (horizNeighbors <= 1) {
        const e = this.world.getBlock(sx, sy, sz);
        if (e && !NATURAL_GROUND_TYPES.has(e.type) && e.type !== 'obsidian') {
          toCollapse.push(e);
          overhangSet.add(key);
        }
      }
    }

    if (toCollapse.length === 0) return;

    for (const blk of toCollapse) {
      this.world.removeBlock(blk.x, blk.y, blk.z);
    }
    this.world.syncMeshes();
    this.redstone.markDirty();

    soundEngine.playCollapse();
    this.cameraShakeIntensity = Math.min(1.45, this.cameraShakeIntensity + 0.36);

    // Spawn falling physics meshes (capped smoothly so large collapses stay 60fps)
    const maxCollapseMeshes = 110;
    const stride = Math.max(1, Math.ceil(toCollapse.length / maxCollapseMeshes));
    for (let i = 0; i < toCollapse.length; i++) {
      const blk = toCollapse[i];
      if (i % stride === 0) {
        const dx = blk.x - cx;
        const dz = blk.z - cz;
        const dist = Math.hypot(dx, dz) || 1;
        this.spawnFallingDebris(
          blk,
          (dx / dist) * (0.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4,
          -0.6 - Math.random() * 1.8,
          (dz / dist) * (0.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4,
          0.95,
          1,
          3.8
        );
      } else if (i % 2 === 0) {
        this.spawnBlockParticles(
          blk.x,
          blk.y,
          blk.z,
          BLOCK_CATALOG[blk.type].color,
          4,
          3.0,
          -0.5,
          1.5,
          11,
          1.5,
          0.65
        );
      }
    }

    if (toCollapse.length >= 6) {
      this.callbacks.onFeedbackToast?.(`Structure collapsed! (${toCollapse.length} blocks)`);
    }
  }

  private detonateAt(cx: number, cy: number, cz: number, radius = 4.4, nuclear = false) {
    const effRadius = nuclear ? Math.max(radius, 11.5) : Math.max(radius, 4.2);
    const powerScale = effRadius / 4.2;
    const outerRadius = effRadius * (nuclear ? 1.65 : 1.48);
    const damageRange = effRadius * (nuclear ? 2.45 : 2.15);

    soundEngine.playExplosion(nuclear ? powerScale * 1.45 : powerScale);
    if (nuclear) {
      soundEngine.playThunder();
    }

    // Distance-attenuated camera shake, exposure flash & blast light
    const camDist = this.camera.position.distanceTo(_rayOrigin.set(cx, cy, cz));
    const maxAudioRange = nuclear ? 190 : 72 * Math.min(2, powerScale);
    const camAtten = Math.max(0, 1 - camDist / maxAudioRange);
    if (camAtten > 0.01) {
      this.cameraShakeIntensity = Math.min(
        nuclear ? 1.95 : 1.65,
        this.cameraShakeIntensity + camAtten * camAtten * powerScale * (nuclear ? 1.25 : 1.05)
      );
      this.blastExposureBoost = Math.min(
        nuclear ? 1.6 : 1.3,
        this.blastExposureBoost + camAtten * powerScale * (nuclear ? 1.15 : 0.9)
      );
    }
    this.blastLight.position.set(cx, cy + (nuclear ? 4.5 : 1.2), cz);
    this.blastLight.color.set(nuclear ? '#bef264' : '#ff9800');
    this.blastLightIntensity = Math.max(this.blastLightIntensity, (nuclear ? 70 : 26) * powerScale);

    // Physical blast knockback on player, companion, bots, creatures & nearby inventions
    if (!this.ridingInventionId) {
      const pdx = this.playerPos.x - cx;
      const pdy = this.playerPos.y + 0.8 - cy;
      const pdz = this.playerPos.z - cz;
      const pDist = Math.hypot(pdx, pdy, pdz);
      const knockRange = Math.max(effRadius * 3.0, damageRange * 1.35);
      if (pDist < knockRange && pDist > 0.05) {
        const push = (1 - pDist / knockRange) * (nuclear ? 24 : 16) * Math.min(2.4, powerScale);
        this.playerVel.x += (pdx / pDist) * push;
        this.playerVel.z += (pdz / pDist) * push;
        this.playerVel.y = Math.max(this.playerVel.y, 4.4 + push * 0.5);
        this.onGround = false;
      }
    }

    // Blast shockwave knockback & brief scatter on companion
    const compDx = this.companion.group.position.x - cx;
    const compDy = this.companion.group.position.y + 0.8 - cy;
    const compDz = this.companion.group.position.z - cz;
    const compDist = Math.hypot(compDx, compDy, compDz);
    const compRange = Math.max(damageRange * 1.3, effRadius * 2.6);
    if (compDist < compRange && compDist > 0.05) {
      const falloff = 1 - compDist / compRange;
      const cHoriz = (nuclear ? 22 : 14) * falloff * Math.min(2.0, powerScale);
      const cVert = (nuclear ? 13.5 : 8.5) * falloff + 3.2;
      this.companion.launchByBlast(
        (compDx / compDist) * cHoriz,
        cVert,
        (compDz / compDist) * cHoriz,
        nuclear ? 4.2 : 2.8
      );
    }

    // Blast shockwave launch & temporary panic flee on autonomous bots
    const botRange = Math.max(damageRange * 1.45, effRadius * 3.0);
    for (const bot of this.bots.bots) {
      const bdx = bot.group.position.x - cx;
      const bdy = bot.group.position.y + 0.7 - cy;
      const bdz = bot.group.position.z - cz;
      const bDist = Math.hypot(bdx, bdy, bdz);
      if (bDist < botRange && bDist > 0.05) {
        const falloff = 1 - bDist / botRange;
        const bHoriz = (nuclear ? 23 : 14) * falloff * Math.min(2.1, powerScale);
        const bVert = (nuclear ? 14 : 9) * falloff + 3.5;
        this.bots.launchBotByBlast(
          bot,
          (bdx / bDist) * bHoriz,
          bVert,
          (bdz / bDist) * bHoriz,
          nuclear ? 4.8 : 3.2
        );
      }
    }

    // Blast damage, vaporize, violent fatal fling then vanish/die, shockwave launch & wide panic flee on wildlife
    const vaporizeRange = effRadius * 0.45;
    const lethalFlingRange = nuclear ? effRadius * 1.48 : effRadius * 1.1;
    const creatureShockRange = Math.max(damageRange * 1.55, effRadius * 3.4);
    const creatureFleeRange = nuclear
      ? Math.max(95, effRadius * 6.5)
      : Math.max(52, effRadius * 4.2);
    const blastRes = this.creatures.applyBlastWave(
      cx,
      cy,
      cz,
      vaporizeRange,
      lethalFlingRange,
      creatureShockRange,
      creatureFleeRange,
      nuclear
    );
    for (const v of blastRes.vanished) {
      this.spawnBlockParticles(v.x, v.y + 0.45, v.z, v.color, 14, 7.5, 2.5, 5.5, 11, 1.1, 0.55);
      this.spawnBlockParticles(
        v.x,
        v.y + 0.55,
        v.z,
        v.habitat === 'water' ? '#38bdf8' : '#ef4444',
        7,
        5.2,
        1.8,
        4.0,
        9,
        0.9,
        0.45
      );
    }
    for (const l of blastRes.launched) {
      this.spawnBlockParticles(
        l.x,
        l.y + 0.3,
        l.z,
        l.habitat === 'water' ? '#60a5fa' : '#e2e8f0',
        6,
        4.2,
        1.4,
        2.5,
        10,
        0.8,
        0.38
      );
    }

    // Blast damage / destruction on nearby vehicles, machines & devices within range
    for (let i = this.inventions.items.length - 1; i >= 0; i--) {
      const inv = this.inventions.items[i];
      if (inv.id === this.ridingInventionId) continue;
      const idx = inv.group.position.x - cx;
      const idy = inv.group.position.y - cy;
      const idz = inv.group.position.z - cz;
      const iDist = Math.hypot(idx, idy, idz);
      if (iDist <= effRadius * 1.1) {
        this.spawnBlockParticles(inv.group.position.x, inv.group.position.y + 0.8, inv.group.position.z, '#f97316', 18);
        this.inventions.removeById(inv.id);
      } else if (iDist <= damageRange) {
        this.spawnBlockParticles(inv.group.position.x, inv.group.position.y + 0.7, inv.group.position.z, '#fde047', 10);
        if (inv.vehicleType !== 'none') {
          inv.heading = Math.atan2(-(idx / (iDist || 1)), -(idz / (iDist || 1)));
          inv.speed = Math.min(28, inv.speed + (1 - iDist / damageRange) * 18);
          inv.velY = Math.max(inv.velY, 4.5);
          inv.grounded = false;
        }
      }
    }

    // Expanding glowing fireball + horizontal shockwave ring
    const fireballGeo = new THREE.SphereGeometry(1, 18, 14);
    const fireballMat = new THREE.MeshBasicMaterial({
      color: nuclear ? '#f7fee7' : '#fffbeb',
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const fireball = new THREE.Mesh(fireballGeo, fireballMat);
    fireball.position.set(cx, cy + 0.4, cz);
    fireball.scale.setScalar(0.8);
    this.scene.add(fireball);

    const shockGeo = new THREE.RingGeometry(0.7, 1.0, 36);
    const shockMat = new THREE.MeshBasicMaterial({
      color: nuclear ? '#ffffff' : '#fde047',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shockRing = new THREE.Mesh(shockGeo, shockMat);
    shockRing.position.set(cx, cy + 0.28, cz);
    shockRing.rotation.x = -Math.PI / 2;
    shockRing.scale.setScalar(0.6);
    this.scene.add(shockRing);

    this.activeBlasts.push({
      fireball,
      fireballMat,
      shockRing,
      shockRingMat: shockMat,
      age: 0,
      duration: nuclear ? 1.25 : Math.min(0.95, 0.54 + powerScale * 0.08),
      maxRadius: outerRadius * 1.45,
    });

    if (nuclear) {
      // Secondary golden thermal shockwave ring
      const fb2Geo = new THREE.SphereGeometry(1, 14, 10);
      const fb2Mat = new THREE.MeshBasicMaterial({
        color: '#f97316',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const fb2 = new THREE.Mesh(fb2Geo, fb2Mat);
      fb2.position.set(cx, cy + 1.2, cz);
      this.scene.add(fb2);

      const sr2Geo = new THREE.RingGeometry(0.72, 1.0, 36);
      const sr2Mat = new THREE.MeshBasicMaterial({
        color: '#a3e635',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const sr2 = new THREE.Mesh(sr2Geo, sr2Mat);
      sr2.position.set(cx, cy + 0.65, cz);
      sr2.rotation.x = -Math.PI / 2;
      this.scene.add(sr2);

      this.activeBlasts.push({
        fireball: fb2,
        fireballMat: fb2Mat,
        shockRing: sr2,
        shockRingMat: sr2Mat,
        age: 0,
        duration: 1.65,
        maxRadius: outerRadius * 1.75,
      });

      this.activeMushroomClouds.push({
        x: cx,
        y: cy + 0.5,
        z: cz,
        age: 0,
        duration: Math.min(12, 7.5 + powerScale * 0.9),
        emitAccum: 0,
        radius: effRadius,
      });
      this.activeRadiationZones.push({
        x: cx,
        y: cy + 0.5,
        z: cz,
        radius: outerRadius * 1.45,
        timer: 26,
        maxTimer: 26,
        emitAccum: 0,
      });
      this.callbacks.onFeedbackToast?.(
        `NUCLEAR DETONATION! (Crater ${Math.round(effRadius)}m · Damage Range ${Math.round(damageRange)}m)`
      );
    } else if (effRadius >= 6.5) {
      this.callbacks.onFeedbackToast?.(
        `Heavy Bomb Blast! (Crater ${Math.round(effRadius)}m · Damage Range ${Math.round(damageRange)}m)`
      );
    }

    this.spawnExplosionParticles(cx, cy, cz, effRadius);
    this.activeSmokePlumes.push({
      x: cx,
      y: cy + 0.4,
      z: cz,
      timer: nuclear ? 10.5 : Math.min(8.5, 4.5 + powerScale * 0.7),
      emitAccum: 0,
      radius: effRadius,
    });

    const outerCeil = Math.ceil(outerRadius);
    const canopyCeil = outerCeil + 8;
    const scarRadius = Math.min(outerRadius * 1.32, damageRange * 0.96);
    const scarCeil = Math.ceil(scarRadius);
    const rSq = effRadius * effRadius;
    const outerSq = outerRadius * outerRadius;
    const scarSq = scarRadius * scarRadius;
    const chainTnts: Array<{ x: number; y: number; z: number; dist: number }> = [];
    const chainNukes: Array<{ x: number; y: number; z: number; dist: number }> = [];
    const removedCoords: Array<[number, number, number]> = [];
    const destroyedEntries: VoxelEntry[] = [];
    const flingLogs: VoxelEntry[] = [];
    const scorchCandidates: Array<{ x: number; y: number; z: number; dist: number }> = [];
    const fireIgniteCandidates: Array<[number, number, number]> = [];

    const waterEntries: VoxelEntry[] = [];
    let maxWaterSurfaceY = WORLD_WATER_Y;

    for (let dx = -scarCeil; dx <= scarCeil; dx++) {
      for (let dz = -scarCeil; dz <= scarCeil; dz++) {
        const horizDistSq = dx * dx + dz * dz;
        if (horizDistSq > scarSq) continue;

        for (let dy = -outerCeil; dy <= canopyCeil; dy++) {
          const distSq = horizDistSq + dy * dy;
          const by = Math.round(cy + dy);
          if (by < 1 || by > WORLD_MAX_Y) continue;
          const bx = Math.round(cx + dx);
          const bz = Math.round(cz + dz);
          const blk = this.world.getBlock(bx, by, bz);
          if (!blk) continue;

          if (blk.type === 'water' && distSq <= outerSq) {
            waterEntries.push({ ...blk });
            if (blk.y > maxWaterSurfaceY) maxWaterSurfaceY = blk.y;
          }

          // Extended overhead canopy sweep only targets elevated tree logs/leaves & fragile building crowns above blast
          if (distSq > outerSq) {
            const isElevatedTreePart = dy > 0 && (blk.type === 'leaves' || blk.type === 'oak_log') && horizDistSq <= outerSq * 1.15;
            const isShockwaveFragile =
              distSq <= scarSq &&
              (blk.type === 'glass' ||
                blk.type === 'tinted_glass' ||
                blk.type === 'lantern' ||
                blk.type === 'ceiling_bulb' ||
                blk.type === 'led_panel' ||
                blk.type === 'redstone_lamp' ||
                blk.type === 'leaves');
            if (isElevatedTreePart || isShockwaveFragile) {
              if (blk.type === 'leaves') {
                this.world.removeBlock(bx, by, bz);
                removedCoords.push([bx, by, bz]);
                if (Math.random() < 0.25) {
                  this.spawnBlockParticles(bx, by, bz, '#374151', 3, 5.5, 2.8, 3.8, 4, 1.0, 0.55);
                }
              } else if (blk.type === 'oak_log') {
                flingLogs.push({ ...blk });
                this.world.removeBlock(bx, by, bz);
                removedCoords.push([bx, by, bz]);
              } else {
                destroyedEntries.push({ ...blk });
                this.world.removeBlock(bx, by, bz);
                removedCoords.push([bx, by, bz]);
              }
            } else if (
              distSq <= scarSq &&
              (blk.type === 'grass' || blk.type === 'dirt' || blk.type === 'sand')
            ) {
              const rayNoise = Math.abs(Math.sin(Math.atan2(dz, dx) * 5 + cx * 0.13));
              if (Math.random() < (nuclear ? 0.58 : 0.34) + rayNoise * 0.26) {
                scorchCandidates.push({ x: bx, y: by, z: bz, dist: Math.sqrt(distSq) });
              }
            } else if (
              distSq <= scarSq &&
              !NATURAL_GROUND_TYPES.has(blk.type) &&
              blk.type !== 'obsidian' &&
              (blk.type === 'oak_planks' ||
                blk.type === 'birch_planks' ||
                blk.type === 'brick' ||
                blk.type === 'white_concrete' ||
                blk.type === 'terracotta') &&
              Math.random() < (nuclear ? 0.42 : 0.22)
            ) {
              if (Math.random() < 0.52) {
                destroyedEntries.push({ ...blk });
                this.world.removeBlock(bx, by, bz);
                removedCoords.push([bx, by, bz]);
              } else {
                this.world.setBlock(bx, by, bz, 'cobblestone', false);
              }
            }
            continue;
          }

          if (blk.type === 'obsidian' && !nuclear) continue;
          if (blk.type === 'obsidian' && nuclear && distSq > rSq * 0.45) continue;
          if (blk.type === 'tnt') {
            chainTnts.push({ x: bx, y: by, z: bz, dist: Math.sqrt(distSq) });
            continue;
          }
          if (blk.type === 'nuke_core') {
            chainNukes.push({ x: bx, y: by, z: bz, dist: Math.sqrt(distSq) });
            continue;
          }

          if (distSq > rSq) {
            // Outer blast wave zone: vaporize tree foliage, fling logs, shatter glass/doors/wood & scorch ground
            if (blk.type === 'leaves') {
              this.world.removeBlock(bx, by, bz);
              removedCoords.push([bx, by, bz]);
              if (Math.random() < 0.32) {
                this.spawnBlockParticles(bx, by, bz, '#1f2937', 4, 6.2, 3.2, 4.4, 3, 1.15, 0.65);
              }
            } else if (blk.type === 'oak_log') {
              flingLogs.push({ ...blk });
              this.world.removeBlock(bx, by, bz);
              removedCoords.push([bx, by, bz]);
            } else if (blk.type === 'water') {
              if (Math.random() < 0.65) {
                this.world.removeBlock(bx, by, bz);
                removedCoords.push([bx, by, bz]);
              }
            } else if (
              FRAGILE_BLAST_TYPES.has(blk.type) ||
              (OUTER_WOOD_DAMAGE_TYPES.has(blk.type) && Math.random() < (nuclear ? 0.88 : 0.58)) ||
              (nuclear && !NATURAL_GROUND_TYPES.has(blk.type) && Math.random() < 0.52)
            ) {
              destroyedEntries.push({ ...blk });
              this.world.removeBlock(bx, by, bz);
              removedCoords.push([bx, by, bz]);
            } else if (FLAMMABLE_FIRE_TYPES.has(blk.type) && Math.random() < (nuclear ? 0.5 : 0.28)) {
              fireIgniteCandidates.push([bx, by, bz]);
            } else if (blk.type === 'grass' || blk.type === 'sand' || (nuclear && blk.type === 'dirt')) {
              scorchCandidates.push({ x: bx, y: by, z: bz, dist: Math.sqrt(distSq) });
            } else if (
              (blk.type === 'stone' || blk.type === 'brick' || blk.type === 'white_concrete' || blk.type === 'marble') &&
              Math.random() < (nuclear ? 0.45 : 0.25)
            ) {
              this.world.setBlock(bx, by, bz, Math.random() < 0.45 ? 'slate' : 'cobblestone', false);
            }
            continue;
          }

          // Inner crater core
          if (distSq > rSq * 0.78 && !FRAGILE_BLAST_TYPES.has(blk.type) && blk.type !== 'leaves' && blk.type !== 'water' && Math.random() < 0.2) {
            if (blk.type === 'grass' || blk.type === 'dirt' || nuclear) {
              scorchCandidates.push({ x: bx, y: by, z: bz, dist: Math.sqrt(distSq) });
            }
            continue;
          }

          if (blk.type === 'leaves') {
            this.world.removeBlock(bx, by, bz);
            removedCoords.push([bx, by, bz]);
            if (Math.random() < 0.35) {
              this.spawnBlockParticles(bx, by, bz, nuclear ? '#f97316' : '#374151', 4, 7.5, 4.0, 5.2, 4, 1.2, 0.7);
            }
          } else if (blk.type === 'oak_log') {
            flingLogs.push({ ...blk });
            this.world.removeBlock(bx, by, bz);
            removedCoords.push([bx, by, bz]);
          } else {
            destroyedEntries.push({ ...blk });
            this.world.removeBlock(bx, by, bz);
            removedCoords.push([bx, by, bz]);
          }
        }
      }
    }

    const isWaterBlast = waterEntries.length >= 4;

    // Realistic pond/ocean/river hydro blast geyser, foam shockwave ring & 3D water splashes
    if (isWaterBlast) {
      soundEngine.playSplash();
      const surfY = Math.max(cy + 0.35, maxWaterSurfaceY + 0.45);
      const sprayMat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const sprayOrb = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), sprayMat);
      sprayOrb.position.set(cx, surfY, cz);

      const foamMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const foamRing = new THREE.Mesh(new THREE.RingGeometry(0.65, 1.0, 36), foamMat);
      foamRing.position.set(cx, surfY + 0.15, cz);
      foamRing.rotation.x = -Math.PI / 2;
      this.scene.add(sprayOrb);
      this.scene.add(foamRing);
      this.activeBlasts.push({
        fireball: sprayOrb,
        fireballMat: sprayMat,
        shockRing: foamRing,
        shockRingMat: foamMat,
        age: 0,
        duration: nuclear ? 1.85 : 1.15,
        maxRadius: outerRadius * 1.85,
      });

      this.activeWaterGeysers.push({
        x: cx,
        y: surfY,
        z: cz,
        age: 0,
        duration: nuclear ? 3.2 : 1.85,
        radius: effRadius,
        nuclear,
        emitAccum: 0,
      });

      this.spawnBlockParticles(
        cx,
        Math.max(1.2, cy + 0.3),
        cz,
        '#bae6fd',
        nuclear ? 38 : 24,
        outerRadius * 1.4,
        3.5,
        nuclear ? 14 : 9,
        10,
        1.15,
        0.75
      );
      this.spawnBlockParticles(
        cx,
        surfY,
        cz,
        '#ffffff',
        nuclear ? 34 : 22,
        effRadius * 0.9,
        8.5,
        nuclear ? 18 : 11,
        14,
        1.25,
        0.85
      );

      // Fling 3D physical water splash blocks spiraling high above the pond/ocean
      const maxSplashBlocks = Math.min(nuclear ? 42 : 28, waterEntries.length);
      const waterStride = Math.max(1, Math.ceil(waterEntries.length / Math.max(1, maxSplashBlocks)));
      for (let i = 0; i < waterEntries.length; i += waterStride) {
        const wBlk = waterEntries[i];
        const dx = wBlk.x - cx + (Math.random() - 0.5) * 1.2;
        const dz = wBlk.z - cz + (Math.random() - 0.5) * 1.2;
        const len = Math.hypot(dx, dz) || 1;
        const outSpd = (3.5 + Math.random() * 8.5) * Math.min(2.0, powerScale);
        const upSpd = (10.5 + Math.random() * (nuclear ? 16 : 9.5)) * Math.min(1.85, powerScale);
        this.spawnFallingDebris(
          wBlk,
          (dx / len) * outSpd,
          upSpd,
          (dz / len) * outSpd,
          0.55 + Math.random() * 0.3,
          0,
          2.6,
          true
        );
      }
    }

    // Concentric realistic ground blast scarring & crater charring (mati te dag)
    for (const sc of scorchCandidates) {
      const above = this.world.getBlock(sc.x, sc.y + 1, sc.z);
      if (!above) {
        const rel = sc.dist / Math.max(1, scarRadius);
        let scorched: BlockType;
        if (nuclear) {
          if (rel < 0.58) {
            scorched = Math.random() < 0.55 ? 'obsidian' : 'black_concrete';
          } else if (rel < 0.82) {
            scorched = Math.random() < 0.5 ? 'black_concrete' : Math.random() < 0.5 ? 'slate' : 'terracotta';
          } else {
            scorched = Math.random() < 0.45 ? 'slate' : Math.random() < 0.55 ? 'cobblestone' : 'dirt';
          }
        } else {
          if (rel < 0.65) {
            scorched = Math.random() < 0.45 ? 'black_concrete' : 'slate';
          } else {
            scorched = Math.random() < 0.45 ? 'cobblestone' : 'dirt';
          }
        }
        this.world.setBlock(sc.x, sc.y, sc.z, scorched, false);
      }
    }

    // Also sear exposed crater bowl rim & floor directly under blast
    for (const [rx, ry, rz] of removedCoords) {
      const below = this.world.getBlock(rx, ry - 1, rz);
      if (
        below &&
        (below.type === 'grass' || below.type === 'dirt' || below.type === 'sand' || below.type === 'stone')
      ) {
        const hd = Math.hypot(rx - cx, rz - cz);
        const bowlChar: BlockType = nuclear
          ? hd < effRadius * 0.45
            ? 'obsidian'
            : hd < effRadius * 0.85
            ? 'black_concrete'
            : 'slate'
          : hd < effRadius * 0.5
          ? 'slate'
          : 'cobblestone';
        this.world.setBlock(rx, ry - 1, rz, bowlChar, false);
      }
    }

    // Ignite outer flammable trees/wood in clear weather (suppressed on open-water blasts)
    if (this.weatherMode === 'clear' && !isWaterBlast) {
      let ignitedCount = 0;
      const maxOuterFires = nuclear ? 28 : 12;
      for (const [fx, fy, fz] of fireIgniteCandidates) {
        if (ignitedCount >= maxOuterFires) break;
        if (fy < WORLD_MAX_Y && !this.world.getBlock(fx, fy + 1, fz)) {
          this.world.setBlock(fx, fy + 1, fz, 'fire', true);
          ignitedCount++;
        }
      }
    }

    // Nuclear vitrification, uranium flecks & molten crater floor pool
    if (nuclear) {
      const poolR = Math.max(3, Math.floor(effRadius * 0.36));
      for (const [rx, ry, rz] of removedCoords) {
        const horiz = Math.hypot(rx - cx, rz - cz);
        const below = this.world.getBlock(rx, ry - 1, rz);
        if (!below || !BLOCK_CATALOG[below.type].solid) continue;
        if (horiz <= poolR && ry <= cy) {
          if (Math.random() < 0.68) {
            this.world.setBlock(
              rx,
              ry,
              rz,
              isWaterBlast ? 'obsidian' : Math.random() < 0.22 ? 'uranium' : 'lava',
              false
            );
          }
        } else if (!isWaterBlast && Math.random() < 0.16 && !this.world.getBlock(rx, ry, rz)) {
          this.world.setBlock(rx, ry, rz, Math.random() < 0.4 ? 'obsidian' : 'fire', true);
        }
      }
    }

    // Fling shattered tree trunks far outward across the sky/ground!
    const maxLogDebris = Math.min(36, flingLogs.length);
    const logStride = Math.max(1, Math.ceil(flingLogs.length / Math.max(1, maxLogDebris)));
    for (let i = 0; i < flingLogs.length; i += logStride) {
      const blk = flingLogs[i];
      const dx = blk.x - cx;
      const dz = blk.z - cz;
      const len = Math.hypot(dx, dz) || 1;
      const flingSpeed = (12.5 + Math.random() * 14.0) * Math.min(2.1, powerScale);
      this.spawnFallingDebris(
        blk,
        (dx / len) * flingSpeed + (Math.random() - 0.5) * 4.2,
        7.5 + Math.random() * 10.5,
        (dz / len) * flingSpeed + (Math.random() - 0.5) * 4.2,
        0.82,
        2,
        3.8
      );
    }

    // Launch flying physical 3D block debris outward from explosion
    const maxDebris = Math.min(84, Math.round(36 * Math.min(2.3, powerScale)));
    const debrisStride = Math.max(1, Math.ceil(destroyedEntries.length / maxDebris));
    for (let i = 0; i < destroyedEntries.length; i += debrisStride) {
      const blk = destroyedEntries[i];
      if (blk.type === 'water' || blk.type === 'fire' || blk.type === 'lava' || blk.type === 'acid') continue;
      const dx = blk.x - cx;
      const dy = blk.y - cy + 0.65;
      const dz = blk.z - cz;
      const len = Math.hypot(dx, dy, dz) || 1;
      const speed = (6.5 + Math.random() * 8.5) * Math.min(1.9, powerScale);
      this.spawnFallingDebris(
        blk,
        (dx / len) * speed + (Math.random() - 0.5) * 3.0,
        Math.max(4.0, (dy / len) * speed + 3.2 + Math.random() * 4.5),
        (dz / len) * speed + (Math.random() - 0.5) * 3.0,
        0.58 + Math.random() * 0.26,
        1,
        2.9
      );
    }

    // Leave scattered fire patches on dry craters in clear weather
    if (this.weatherMode === 'clear' && !isWaterBlast) {
      let firesPlaced = 0;
      const maxFires = nuclear ? 18 : Math.min(12, Math.round(5 * powerScale));
      for (const [fx, fy, fz] of removedCoords) {
        if (firesPlaced >= maxFires) break;
        if (Math.random() > 0.16) continue;
        const below = this.world.getBlock(fx, fy - 1, fz);
        if (below && BLOCK_CATALOG[below.type].solid && !this.world.getBlock(fx, fy, fz)) {
          this.world.setBlock(fx, fy, fz, 'fire', true);
          firesPlaced++;
        }
      }
    }

    this.world.syncMeshes();
    this.redstone.markDirty();
    this.enqueueFluidNeighbors(Math.round(cx), Math.round(cy), Math.round(cz));
    for (const [rx, ry, rz] of removedCoords) {
      this.fluidFlowDist.delete(`${rx},${ry},${rz}`);
      this.enqueueFluidNeighbors(rx, ry, rz);
      if (this.fluidQueue.length >= 1650) break;
    }
    if (isWaterBlast) {
      // Trigger realistic water rim surge back into the underwater crater
      const rimR = Math.ceil(effRadius + 1);
      for (let a = 0; a < 24 && this.fluidQueue.length < 1800; a++) {
        const ang = (a / 24) * Math.PI * 2;
        const rx = Math.round(cx + Math.cos(ang) * rimR);
        const rz = Math.round(cz + Math.sin(ang) * rimR);
        for (let wy = Math.max(1, maxWaterSurfaceY - 2); wy <= maxWaterSurfaceY + 1; wy++) {
          this.enqueueFluidNeighbors(rx, wy, rz);
        }
      }
    }

    // Check & collapse any unsupported floating building sections created by the blast!
    this.collapseUnsupportedStructures(cx, cy, cz, effRadius, removedCoords);

    // Trigger staggered cascading chain detonations sorted by distance!
    chainTnts.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < chainTnts.length; i++) {
      const t = chainTnts[i];
      if (this.world.getBlock(t.x, t.y, t.z)?.type === 'tnt') {
        const stagger = 0.18 + Math.min(1.5, t.dist * 0.055) + i * 0.04;
        this.igniteTntAt(t.x, t.y, t.z, stagger);
      }
    }
    chainNukes.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < chainNukes.length; i++) {
      const n = chainNukes[i];
      if (this.world.getBlock(n.x, n.y, n.z)?.type === 'nuke_core') {
        const stagger = 0.28 + Math.min(1.8, n.dist * 0.06) + i * 0.08;
        this.igniteNukeAt(n.x, n.y, n.z, stagger);
      }
    }
  }

  private createCraftVoxelGeometry(shape: BlockShape): THREE.BufferGeometry {
    if (shape === 'slab') {
      const g = new THREE.BoxGeometry(1, 0.5, 1);
      g.translate(0, -0.25, 0);
      return g;
    }
    if (shape === 'pillar') return new THREE.BoxGeometry(0.46, 1, 0.46);
    if (shape === 'cylinder') return new THREE.CylinderGeometry(0.48, 0.48, 1, 12);
    if (shape === 'cone') return new THREE.ConeGeometry(0.5, 1, 12);
    if (shape === 'sphere') return new THREE.SphereGeometry(0.48, 12, 8);
    if (shape === 'wedge') {
      const s = new THREE.Shape();
      s.moveTo(-0.5, -0.5);
      s.lineTo(0.5, -0.5);
      s.lineTo(0.5, 0.5);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, steps: 1 });
      g.translate(0, 0, -0.5);
      g.rotateY(-Math.PI / 2);
      return g;
    }
    return new THREE.BoxGeometry(1, 1, 1);
  }

  private launchThrusterAt(
    tx: number,
    ty: number,
    tz: number,
    guidedTarget?: { x: number; y: number; z: number }
  ): string | null {
    const start = this.world.getBlock(tx, ty, tz);
    if (!start || start.type !== 'thruster') return null;

    // BFS connected engineered blocks (excludes ground terrain & launchpad switches)
    const visited = new Set<string>();
    const craftBlocks: VoxelEntry[] = [];
    const queue: Array<[number, number, number]> = [[tx, ty, tz]];
    visited.add(`${tx},${ty},${tz}`);

    const dirs: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];

    while (queue.length > 0 && craftBlocks.length < 140) {
      const [bx, by, bz] = queue.shift()!;
      const entry = this.world.getBlock(bx, by, bz);
      if (!entry || entry.y <= 0) continue;
      if (CRAFT_EXCLUDED_TYPES.has(entry.type) && entry.type !== 'thruster') continue;

      craftBlocks.push(entry);

      for (const [dx, dy, dz] of dirs) {
        const nx = bx + dx;
        const ny = by + dy;
        const nz = bz + dz;
        const k = `${nx},${ny},${nz}`;
        if (visited.has(k) || ny <= 0 || ny > WORLD_MAX_Y) continue;
        visited.add(k);
        const nb = this.world.getBlock(nx, ny, nz);
        if (!nb || CRAFT_EXCLUDED_TYPES.has(nb.type)) continue;
        queue.push([nx, ny, nz]);
      }
    }

    if (craftBlocks.length === 0) return null;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    let hasWarhead = false;
    let hasNuclear = false;
    let warheadMass = 0;
    const thrusters: VoxelEntry[] = [];

    for (const b of craftBlocks) {
      minX = Math.min(minX, b.x);
      maxX = Math.max(maxX, b.x);
      minY = Math.min(minY, b.y);
      maxY = Math.max(maxY, b.y);
      minZ = Math.min(minZ, b.z);
      maxZ = Math.max(maxZ, b.z);
      if (b.type === 'tnt') {
        hasWarhead = true;
        warheadMass += 1;
      }
      if (b.type === 'nuke_core' || b.type === 'uranium') {
        hasNuclear = true;
        hasWarhead = true;
        warheadMass += b.type === 'nuke_core' ? 6 : 2.5;
      }
      if (b.type === 'thruster') thrusters.push(b);
    }

    const warheadPower = hasNuclear
      ? Math.min(25, 11.5 + Math.cbrt(Math.max(1, warheadMass)) * 2.2)
      : hasWarhead
      ? Math.min(16, 4.8 + Math.cbrt(Math.max(1, warheadMass)) * 2.1)
      : 3.4;

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const spanZ = maxZ - minZ;

    // Auto-detect horizontal Missile vs vertical Rocket from craft proportions & thruster placement
    let isMissile = false;
    let dirX = 0;
    let dirY = 1;
    let dirZ = 0;

    if (Math.max(spanX, spanZ) > spanY) {
      isMissile = true;
      if (spanX >= spanZ) {
        dirX = tx <= cx ? 1 : -1;
        dirY = 0.08;
      } else {
        dirZ = tz <= cz ? 1 : -1;
        dirY = 0.08;
      }
    }

    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    dirX /= len;
    dirY /= len;
    dirZ /= len;

    const group = new THREE.Group();
    group.position.set(cx, cy, cz);

    const nozzleLocalOffsets: THREE.Vector3[] = [];
    for (const b of craftBlocks) {
      const geo = this.createCraftVoxelGeometry(b.shape);
      const mat =
        b.type === 'thruster' && this.materialSet.poweredMaterials.thruster
          ? this.materialSet.poweredMaterials.thruster
          : this.materialSet.materials[b.type];
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(b.x - cx, b.y - cy, b.z - cz);
      const yawMap: Record<BlockFacing, number> = {
        n: 0,
        e: -Math.PI / 2,
        s: Math.PI,
        w: Math.PI / 2,
      };
      mesh.rotation.y = yawMap[b.facing ?? 'n'];
      group.add(mesh);

      if (b.type === 'thruster') {
        nozzleLocalOffsets.push(new THREE.Vector3(b.x - cx, b.y - cy, b.z - cz));
        // Add glowing exhaust plume cone behind thruster
        const plumeGeo = new THREE.ConeGeometry(0.42, 1.5, 10);
        const plumeMat = new THREE.MeshBasicMaterial({
          color: hasNuclear ? '#a3e635' : '#fb923c',
          transparent: true,
          opacity: 0.9,
        });
        const plume = new THREE.Mesh(plumeGeo, plumeMat);
        plume.userData.isPlume = true;
        plume.position.set(
          b.x - cx - dirX * 0.95,
          b.y - cy - dirY * 0.95,
          b.z - cz - dirZ * 0.95
        );
        const backDir = new THREE.Vector3(-dirX, -dirY, -dirZ).normalize();
        plume.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), backDir);
        group.add(plume);
      }

      this.world.removeBlock(b.x, b.y, b.z);
    }

    this.world.syncMeshes();
    this.redstone.markDirty();
    this.scene.add(group);
    soundEngine.playRocketLaunch();

    const boundingRadius = Math.max(0.8, Math.hypot(spanX, spanY, spanZ) * 0.45);
    this.activeCrafts.push({
      group,
      isMissile: isMissile || Boolean(guidedTarget),
      hasWarhead,
      hasNuclear,
      warheadPower,
      dirX,
      dirY,
      dirZ,
      speed: isMissile ? 14 : 9,
      age: 0,
      maxAge: guidedTarget ? 15 : isMissile ? 9.5 : 8.5,
      nozzleLocalOffsets,
      boundingRadius,
      ...(guidedTarget
        ? { targetX: guidedTarget.x, targetY: guidedTarget.y, targetZ: guidedTarget.z }
        : {}),
    });

    const prefix = hasNuclear ? 'Nuclear ' : '';
    const suffix = guidedTarget
      ? ` -> (${Math.round(guidedTarget.x)}, ${Math.round(guidedTarget.z)})`
      : '';
    return isMissile || guidedTarget
      ? `${prefix}Missile Launched!${suffix} (${craftBlocks.length} blocks)`
      : `${prefix}Rocket Launched! (${craftBlocks.length} blocks)`;
  }

  private updateTechSystems(dt: number) {
    if (this.cannonCooldown > 0) this.cannonCooldown = Math.max(0, this.cannonCooldown - dt);
    if (this.missileCooldown > 0) this.missileCooldown = Math.max(0, this.missileCooldown - dt);
    if (this.flareCooldown > 0) this.flareCooldown = Math.max(0, this.flareCooldown - dt);
    // 1. Update animated rain / storm drops + lightning
    if (this.weatherMode !== 'clear') {
      const px = this.playerPos.x;
      const py = this.playerPos.y;
      const pz = this.playerPos.z;
      const isStorm = this.weatherMode === 'storm';
      const slantX = isStorm ? 2.6 : 0.7;
      const dropLen = isStorm ? 0.85 : 0.6;
      const activeCount = isStorm ? RAIN_COUNT : Math.floor(RAIN_COUNT * 0.62);

      for (let i = 0; i < RAIN_COUNT; i++) {
        const idx6 = i * 6;
        if (i >= activeCount) {
          this.rainPositions[idx6] = 0;
          this.rainPositions[idx6 + 1] = -999;
          this.rainPositions[idx6 + 2] = 0;
          this.rainPositions[idx6 + 3] = 0;
          this.rainPositions[idx6 + 4] = -999;
          this.rainPositions[idx6 + 5] = 0;
          continue;
        }
        const drop = this.rainOffsets[i];
        drop.oy -= drop.speed * (isStorm ? 1.25 : 1) * dt;
        drop.ox += slantX * dt;
        if (drop.oy < -2) {
          drop.oy = 19 + Math.random() * 4;
          drop.ox = (Math.random() - 0.5) * 34;
          drop.oz = (Math.random() - 0.5) * 34;
        }
        const wx = px + drop.ox;
        const wy = py + drop.oy;
        const wz = pz + drop.oz;
        this.rainPositions[idx6] = wx;
        this.rainPositions[idx6 + 1] = wy;
        this.rainPositions[idx6 + 2] = wz;
        this.rainPositions[idx6 + 3] = wx + slantX * 0.03;
        this.rainPositions[idx6 + 4] = wy - dropLen;
        this.rainPositions[idx6 + 5] = wz;
      }
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;

      // Ground rain splash droplets around player
      const splashChance = isStorm ? 0.85 : 0.45;
      if (Math.random() < splashChance) {
        const rx = Math.round(px + (Math.random() - 0.5) * 24);
        const rz = Math.round(pz + (Math.random() - 0.5) * 24);
        if (rx >= WORLD_MIN_XZ && rx <= WORLD_MAX_XZ && rz >= WORLD_MIN_XZ && rz <= WORLD_MAX_XZ) {
          const sy = this.world.getSurfaceY(rx, rz);
          this.spawnBlockParticles(rx, sy + 0.6, rz, '#bae6fd', 2, 1.4, 1.2, 1.4, 12, 0.42, 0.22);
        }
      }

      if (isStorm) {
        this.lightningTimer -= dt;
        if (this.lightningTimer <= 0) {
          this.lightningFlash = 1.0;
          this.lightningTimer = 5.5 + Math.random() * 8.5;
          soundEngine.playThunder();
        }
      }
    }

    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.8);
      this.applyEnvironmentMood();
    }

    // Gentle ecosystem wildlife replenishment if nukes/blasts heavily depleted ambient animals
    this.wildlifeReplenishAccum += dt;
    if (this.wildlifeReplenishAccum >= 18) {
      this.wildlifeReplenishAccum = 0;
      this.creatures.replenishWildlifeIfDepleted(this.world, this.playerPos);
    }

    // 2. Real Fire-Spread & Burning Physics + Active Machine FX around player & companion
    this.techScanAccum += dt;
    if (this.techScanAccum >= 0.24) {
      this.techScanAccum = 0;
      const scanCenters: Array<{ cx: number; cy: number; cz: number; allowSpread: boolean }> = [
        {
          cx: Math.round(this.playerPos.x),
          cy: Math.round(this.playerPos.y),
          cz: Math.round(this.playerPos.z),
          allowSpread: true,
        },
      ];
      const compX = Math.round(this.companion.group.position.x);
      const compY = Math.round(this.companion.group.position.y);
      const compZ = Math.round(this.companion.group.position.z);
      if (Math.hypot(compX - scanCenters[0].cx, compZ - scanCenters[0].cz) > 12) {
        scanCenters.push({ cx: compX, cy: compY, cz: compZ, allowSpread: false });
      }

      let fireChanged = false;
      let extinguished = false;
      let fireOps = 0;
      const maxFireOpsPerTick = 10;
      const dirs6: Array<[number, number, number]> = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ];

      for (const center of scanCenters) {
        const scanR = center.allowSpread ? 26 : 18;
        const yMin = Math.max(1, center.cy - 8);
        const yMax = Math.min(WORLD_MAX_Y, center.cy + 18);
        for (let x = center.cx - scanR; x <= center.cx + scanR; x++) {
          for (let z = center.cz - scanR; z <= center.cz + scanR; z++) {
            for (let y = yMin; y <= yMax; y++) {
              const b = this.world.getBlock(x, y, z);
              if (!b || b.type !== 'fire') continue;

              const adjWater =
                this.world.getBlock(x + 1, y, z)?.type === 'water' ||
                this.world.getBlock(x - 1, y, z)?.type === 'water' ||
                this.world.getBlock(x, y + 1, z)?.type === 'water' ||
                this.world.getBlock(x, y - 1, z)?.type === 'water' ||
                this.world.getBlock(x, y, z + 1)?.type === 'water' ||
                this.world.getBlock(x, y, z - 1)?.type === 'water';

              let rainedOut = false;
              if (!adjWater && this.weatherMode !== 'clear') {
                let sheltered = false;
                for (let sy = y + 1; sy <= Math.min(WORLD_MAX_Y, y + 14); sy++) {
                  const sb = this.world.getBlock(x, sy, z);
                  if (sb && sb.type !== 'leaves' && BLOCK_CATALOG[sb.type].solid) {
                    sheltered = true;
                    break;
                  }
                }
                if (!sheltered && Math.random() < (this.weatherMode === 'storm' ? 0.96 : 0.85)) {
                  rainedOut = true;
                }
              }

              if (adjWater || rainedOut) {
                this.world.removeBlock(x, y, z);
                this.spawnBlockParticles(x, y + 0.3, z, '#cbd5e1', 5);
                extinguished = true;
                continue;
              }
              if (!center.allowSpread || this.weatherMode !== 'clear') continue;

            if (Math.random() < 0.42) {
              this.spawnBlockParticles(x, y + 0.35, z, Math.random() > 0.35 ? '#f97316' : '#fde047', 1);
            }

            // Ignite nearby explosives or spread & burn flammable blocks when dry
            let touchingFuel = false;
            for (const [dx, dy, dz] of dirs6) {
              const nx = x + dx;
              const ny = y + dy;
              const nz = z + dz;
              if (ny < 1 || ny > WORLD_MAX_Y) continue;
              const nb = this.world.getBlock(nx, ny, nz);
              if (!nb) continue;

              if (nb.type === 'tnt') {
                this.igniteTntAt(nx, ny, nz, 0.75);
              } else if (nb.type === 'nuke_core') {
                this.igniteNukeAt(nx, ny, nz, 1.0);
              } else if (FLAMMABLE_FIRE_TYPES.has(nb.type)) {
                touchingFuel = true;
                if (fireOps < maxFireOpsPerTick && Math.random() < 0.14) {
                  // Spread to an open neighbor of that fuel block
                  for (const [sx, sy, sz] of dirs6) {
                    const fx = nx + sx;
                    const fy = ny + sy;
                    const fz = nz + sz;
                    if (fy >= 1 && fy <= WORLD_MAX_Y && !this.world.getBlock(fx, fy, fz)) {
                      this.world.setBlock(fx, fy, fz, 'fire', true);
                      fireChanged = true;
                      fireOps++;
                      break;
                    }
                  }
                }
                if (fireOps < maxFireOpsPerTick && Math.random() < 0.1) {
                  // Consume soft flammables or char structural timber to slate/ash
                  if (SOFT_CHAR_CONSUME_TYPES.has(nb.type) || Math.random() < 0.65) {
                    this.world.removeBlock(nx, ny, nz);
                  } else {
                    this.world.setBlock(nx, ny, nz, 'slate', false, undefined, nb.shape, nb.facing);
                  }
                  this.spawnBlockParticles(nx, ny + 0.4, nz, '#334155', 4);
                  fireChanged = true;
                  fireOps++;
                }
              }
            }

            // Non-fueled stray crater fires gradually burn out
            if (!touchingFuel && fireOps < maxFireOpsPerTick && Math.random() < 0.035) {
              this.world.removeBlock(x, y, z);
              this.spawnBlockParticles(x, y + 0.2, z, '#94a3b8', 2);
              fireChanged = true;
              fireOps++;
              }
            }
          }
        }
      }
      if (extinguished || fireChanged) {
        this.world.syncMeshes();
        this.redstone.markDirty();
        if (extinguished) soundEngine.playSplash();
      }

      // Live effects for active 3D machines
      for (const inv of this.inventions.items) {
        if (!inv.machineActive || inv.machineKind === 'none') continue;
        const mx = inv.group.position.x;
        const my = inv.group.position.y;
        const mz = inv.group.position.z;
        if (inv.machineKind === 'pump') {
          this.spawnBlockParticles(mx, my + 2.15, mz, '#38bdf8', 3, 2.4, 3.6, 2.4, 12, 1.0, 0.55);
        } else if (inv.machineKind === 'drill') {
          this.spawnBlockParticles(mx, my + 0.4, mz, Math.random() > 0.4 ? '#fbbf24' : '#94a3b8', 3, 3.2, 2.2, 3.2, 14, 0.85, 0.4);
        } else if (inv.machineKind === 'generator' || inv.machineKind === 'turbine') {
          if (Math.random() < 0.45) {
            this.spawnBlockParticles(mx, my + 1.4, mz, inv.machineKind === 'generator' ? '#22d3ee' : '#e0f2fe', 2, 1.5, 1.4, 1.5, -1, 0.85, 0.45);
          }
        } else if (inv.machineKind === 'turret') {
          const barrelYaw = inv.machineParts[0]?.mesh.rotation.y ?? inv.heading;
          const bdx = -Math.sin(inv.heading + barrelYaw);
          const bdz = -Math.cos(inv.heading + barrelYaw);
          this.spawnBlockParticles(
            mx + bdx * 1.4,
            my + 1.45,
            mz + bdz * 1.4,
            '#f97316',
            2,
            0.5,
            0.2,
            0.5,
            0,
            0.6,
            0.55
          );
        } else if (inv.machineKind === 'radar' && Math.random() < 0.5) {
          this.spawnBlockParticles(mx, my + 2.4, mz, '#22d3ee', 1, 0.4, 1.8, 0.4, -0.5, 0.9, 0.5);
        }
      }
    }

    // 3. Primed TNT, Shaped Bombs & Nuclear Bomb fuses
    for (let i = this.activeTntFuses.length - 1; i >= 0; i--) {
      const f = this.activeTntFuses[i];
      f.timer -= dt;
      const progress = 1 - Math.max(0, f.timer) / f.duration;
      const blink = Math.sin(progress * progress * (f.isNuclear ? 48 : 36)) > 0;
      if (f.isNuclear) {
        f.mat.color.set(blink ? '#ffffff' : '#a3e635');
        f.mat.emissive.set(blink ? '#22d3ee' : '#84cc16');
      } else {
        f.mat.color.set(blink ? '#ffffff' : '#dc2626');
        f.mat.emissive.set(blink ? '#fde047' : '#ff3d00');
      }
      const s = 1 + Math.sin(progress * 28) * 0.08;
      f.mesh.scale.set(s, s, s);
      if (Math.random() < 0.5) {
        this.spawnBlockParticles(f.x, f.y + 0.6, f.z, f.isNuclear ? '#a3e635' : '#fde047', 1);
      }
      if (f.timer <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        f.mat.dispose();
        this.activeTntFuses.splice(i, 1);
        this.detonateAt(
          f.x,
          f.y,
          f.z,
          f.blastRadius ?? (f.isNuclear ? 11.5 : 4.4),
          Boolean(f.isNuclear)
        );
      }
    }

    // 4. Flying Block-Built Rockets & Guided Missiles
    for (let i = this.activeCrafts.length - 1; i >= 0; i--) {
      const craft = this.activeCrafts[i];
      craft.age += dt;
      craft.speed = Math.min(craft.isMissile ? 34 : 30, craft.speed + (craft.isMissile ? 14 : 18) * dt);
      if (craft.targetX !== undefined && craft.targetZ !== undefined && craft.age > 0.35 && !craft.decoyed) {
        // Steer guided craft smoothly toward designated strike coordinates
        const tx = craft.targetX - craft.group.position.x;
        const ty = (craft.targetY ?? WORLD_BASE_SURFACE_Y) - craft.group.position.y;
        const tz = craft.targetZ - craft.group.position.z;
        const td = Math.hypot(tx, ty, tz) || 1;
        const arcLift = td > 18 && craft.group.position.y < (craft.targetY ?? WORLD_BASE_SURFACE_Y) + 12 ? 0.25 : 0;
        const gx = tx / td;
        const gy = Math.max(-0.85, Math.min(0.85, ty / td + arcLift));
        const gz = tz / td;
        const turnRate = Math.min(1, dt * 3.6);
        craft.dirX = THREE.MathUtils.lerp(craft.dirX, gx, turnRate);
        craft.dirY = THREE.MathUtils.lerp(craft.dirY, gy, turnRate);
        craft.dirZ = THREE.MathUtils.lerp(craft.dirZ, gz, turnRate);
        const dl = Math.hypot(craft.dirX, craft.dirY, craft.dirZ) || 1;
        craft.dirX /= dl;
        craft.dirY /= dl;
        craft.dirZ /= dl;
      } else if (craft.isMissile && craft.age > 0.75) {
        craft.dirY = Math.max(-0.65, craft.dirY - 0.34 * dt);
      }

      craft.group.position.x += craft.dirX * craft.speed * dt;
      craft.group.position.y += craft.dirY * craft.speed * dt;
      craft.group.position.z += craft.dirZ * craft.speed * dt;

      // Exhaust fire + smoke particles behind every thruster
      for (const noz of craft.nozzleLocalOffsets) {
        const wx = craft.group.position.x + noz.x;
        const wy = craft.group.position.y + noz.y;
        const wz = craft.group.position.z + noz.z;
        this.spawnBlockParticles(
          wx - craft.dirX * 0.5,
          wy - craft.dirY * 0.5,
          wz - craft.dirZ * 0.5,
          craft.hasNuclear ? (Math.random() > 0.4 ? '#a3e635' : '#f97316') : (Math.random() > 0.35 ? '#f97316' : '#e2e8f0'),
          2
        );
      }

      const px = craft.group.position.x;
      const py = craft.group.position.y;
      const pz = craft.group.position.z;

      if (i === 0 && this.blastLightIntensity < 14) {
        this.blastLight.position.set(px, py, pz);
        this.blastLight.color.set(craft.hasNuclear ? '#a3e635' : '#fb923c');
        this.blastLightIntensity = Math.max(this.blastLightIntensity, craft.hasNuclear ? 14 : 9);
      }

      let hitTerrain = false;
      if (craft.age > 0.22) {
        const leadDist = Math.min(1.6, craft.boundingRadius * 0.65 + 0.5);
        const hx = Math.round(px + craft.dirX * leadDist);
        const hy = Math.round(py + craft.dirY * leadDist);
        const hz = Math.round(pz + craft.dirZ * leadDist);
        if (this.world.isSolidAt(hx, hy, hz) || this.world.isSolidAt(Math.round(px), Math.round(py), Math.round(pz))) {
          hitTerrain = true;
        }
      }

      const outOfBounds =
        px < WORLD_MIN_XZ - 10 ||
        px > WORLD_MAX_XZ + 10 ||
        pz < WORLD_MIN_XZ - 10 ||
        pz > WORLD_MAX_XZ + 10 ||
        py > WORLD_MAX_Y + 32 ||
        py < 0.5 ||
        craft.age >= craft.maxAge;

      if (hitTerrain || (craft.isMissile && py < 1.2)) {
        this.scene.remove(craft.group);
        craft.group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
            if (m.userData?.isPlume && !Array.isArray(m.material)) m.material.dispose();
          }
        });
        this.activeCrafts.splice(i, 1);
        if (craft.hasNuclear) {
          this.detonateAt(px, Math.max(1, py), pz, craft.warheadPower ?? 12.0, true);
        } else if (craft.hasWarhead || craft.isMissile) {
          this.detonateAt(px, Math.max(1, py), pz, craft.warheadPower ?? (craft.hasWarhead ? 5.6 : 3.8), false);
        } else {
          soundEngine.playExplosion();
          this.spawnBlockParticles(px, py, pz, '#f97316', 18);
        }
      } else if (outOfBounds) {
        this.scene.remove(craft.group);
        craft.group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
            if (m.userData?.isPlume && !Array.isArray(m.material)) m.material.dispose();
          }
        });
        this.activeCrafts.splice(i, 1);
        if (craft.hasNuclear && craft.isMissile) {
          this.detonateAt(
            THREE.MathUtils.clamp(px, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2),
            Math.max(2, Math.min(WORLD_MAX_Y - 2, py)),
            THREE.MathUtils.clamp(pz, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2),
            craft.warheadPower ?? 12.0,
            true
          );
        } else if (craft.isMissile && craft.hasWarhead) {
          this.detonateAt(
            THREE.MathUtils.clamp(px, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2),
            Math.max(2, Math.min(WORLD_MAX_Y - 2, py)),
            THREE.MathUtils.clamp(pz, WORLD_MIN_XZ + 2, WORLD_MAX_XZ - 2),
            craft.warheadPower ?? 5.2,
            false
          );
        } else {
          // High-altitude firework burst
          soundEngine.playChime();
          this.spawnBlockParticles(px, py, pz, '#38bdf8', 16);
          this.spawnBlockParticles(px, py, pz, '#facc15', 16);
          this.spawnBlockParticles(px, py, pz, '#e879f9', 14);
        }
      }
    }

    // 5. Explosion flash light & exposure recovery
    if (this.blastLightIntensity > 0.01) {
      this.blastLightIntensity = Math.max(0, this.blastLightIntensity - dt * 52);
      this.blastLight.intensity = this.blastLightIntensity;
    } else if (this.blastLight.intensity !== 0) {
      this.blastLight.intensity = 0;
    }
    if (this.blastExposureBoost > 0.005) {
      this.blastExposureBoost = Math.max(0, this.blastExposureBoost - dt * 3.1);
      this.renderer.toneMappingExposure = 1.05 + this.blastExposureBoost;
    } else if (this.renderer.toneMappingExposure !== 1.05) {
      this.blastExposureBoost = 0;
      this.renderer.toneMappingExposure = 1.05;
    }

    // 6. Expanding fireball & shockwave rings
    for (let i = this.activeBlasts.length - 1; i >= 0; i--) {
      const b = this.activeBlasts[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);

      b.fireball.scale.setScalar(0.65 + easeOut * b.maxRadius);
      if (t < 0.25) {
        b.fireballMat.color.set('#fffbeb').lerp(_pColor.set('#f97316'), t / 0.25);
      } else {
        b.fireballMat.color.set('#f97316').lerp(_pColor.set('#334155'), (t - 0.25) / 0.75);
      }
      b.fireballMat.opacity = Math.max(0, (1 - t) * 0.88);

      b.shockRing.scale.setScalar(0.6 + easeOut * (b.maxRadius * 1.9));
      b.shockRingMat.opacity = Math.max(0, (1 - t * 1.25) * 0.85);

      if (b.age >= b.duration) {
        this.scene.remove(b.fireball);
        this.scene.remove(b.shockRing);
        b.fireball.geometry.dispose();
        b.fireballMat.dispose();
        b.shockRing.geometry.dispose();
        b.shockRingMat.dispose();
        this.activeBlasts.splice(i, 1);
      }
    }

    // 7. Lingering crater smoke plumes after detonation
    for (let i = this.activeSmokePlumes.length - 1; i >= 0; i--) {
      const sp = this.activeSmokePlumes[i];
      sp.timer -= dt;
      sp.emitAccum += dt;
      if (sp.emitAccum >= 0.14) {
        sp.emitAccum = 0;
        const ox = sp.x + (Math.random() - 0.5) * sp.radius * 0.85;
        const oz = sp.z + (Math.random() - 0.5) * sp.radius * 0.85;
        this.spawnBlockParticles(
          ox,
          sp.y,
          oz,
          Math.random() > 0.25 ? '#475569' : '#334155',
          2,
          2.2,
          1.6,
          2.1,
          -1.45,
          2.5,
          1.35
        );
        if (sp.timer > 2.2 && Math.random() < 0.45) {
          this.spawnBlockParticles(ox, sp.y, oz, '#f97316', 1, 2.4, 2.5, 2.5, 7, 1.1, 0.45);
        }
      }
      if (sp.timer <= 0) {
        this.activeSmokePlumes.splice(i, 1);
      }
    }

    // 7b. Rising nuclear mushroom clouds (stem + toroidal cap + Wilson condensation ring)
    for (let i = this.activeMushroomClouds.length - 1; i >= 0; i--) {
      const mc = this.activeMushroomClouds[i];
      mc.age += dt;
      mc.emitAccum += dt;
      if (mc.emitAccum >= 0.08) {
        mc.emitAccum = 0;
        const stemH = Math.min(28, mc.age * 7.2);
        const fade = Math.max(0.25, 1 - mc.age / mc.duration);
        this.spawnBlockParticles(
          mc.x + (Math.random() - 0.5) * 2.4,
          mc.y + stemH * 0.5,
          mc.z + (Math.random() - 0.5) * 2.4,
          mc.age < 2.2 ? '#f97316' : '#475569',
          2,
          2.0,
          3.2,
          3.5,
          -1.6,
          2.9 * fade + 1.0,
          1.45
        );
        const ang = Math.random() * Math.PI * 2;
        const ringR = Math.min(mc.radius * 1.15, 2.5 + mc.age * 2.2);
        this.spawnBlockParticles(
          mc.x + Math.cos(ang) * ringR,
          mc.y + stemH,
          mc.z + Math.sin(ang) * ringR,
          Math.random() < 0.45 ? '#fb923c' : '#334155',
          3,
          3.2,
          1.4,
          2.2,
          -1.1,
          3.4 * fade + 1.2,
          1.6
        );
        if (mc.age > 0.5 && mc.age < 2.6) {
          const wAng = Math.random() * Math.PI * 2;
          const wR = mc.radius * 0.95;
          this.spawnBlockParticles(
            mc.x + Math.cos(wAng) * wR,
            mc.y + stemH * 0.58,
            mc.z + Math.sin(wAng) * wR,
            '#f8fafc',
            2,
            2.2,
            0.4,
            0.8,
            -0.3,
            2.5,
            0.85
          );
        }
      }
      if (mc.age >= mc.duration) {
        this.activeMushroomClouds.splice(i, 1);
      }
    }

    // 7c. Towering pond/ocean/river hydro blast water geysers
    for (let i = this.activeWaterGeysers.length - 1; i >= 0; i--) {
      const wg = this.activeWaterGeysers[i];
      wg.age += dt;
      wg.emitAccum += dt;
      if (wg.emitAccum >= 0.055) {
        wg.emitAccum = 0;
        const progress = Math.min(1, wg.age / wg.duration);
        const peakH = (wg.nuclear ? 28 : 13) * Math.sin(progress * Math.PI);
        const colW = Math.max(1.8, wg.radius * 0.48 * (1 - progress * 0.45));
        this.spawnBlockParticles(
          wg.x + (Math.random() - 0.5) * colW,
          wg.y + Math.max(0.5, peakH * (0.4 + Math.random() * 0.6)),
          wg.z + (Math.random() - 0.5) * colW,
          Math.random() < 0.55 ? '#e0f2fe' : '#38bdf8',
          wg.nuclear ? 5 : 3,
          colW * 1.4,
          4.5,
          6.5,
          12,
          1.25,
          0.7
        );
      }
      if (wg.age >= wg.duration) {
        this.activeWaterGeysers.splice(i, 1);
      }
    }

    // 8. Flying blast debris & collapsing building blocks (crash, bounce, dust & vanish)
    for (let i = this.activeFallingBlocks.length - 1; i >= 0; i--) {
      const fb = this.activeFallingBlocks[i];
      fb.age += dt;
      fb.vy -= 24 * dt;
      fb.mesh.position.x += fb.vx * dt;
      fb.mesh.position.y += fb.vy * dt;
      fb.mesh.position.z += fb.vz * dt;
      fb.mesh.rotation.x += fb.rx * dt;
      fb.mesh.rotation.y += fb.ry * dt;
      fb.mesh.rotation.z += fb.rz * dt;

      const gx = Math.round(fb.mesh.position.x);
      const gy = Math.floor(fb.mesh.position.y - 0.35 * fb.baseScale);
      const gz = Math.round(fb.mesh.position.z);
      const hitBlock = this.world.getBlock(gx, gy, gz);
      const hitSurface =
        fb.mesh.position.y <= 0.8 ||
        (hitBlock !== undefined && (BLOCK_CATALOG[hitBlock.type].solid || (fb.isWater && hitBlock.type === 'water')));

      if (hitSurface && fb.vy < 0) {
        if (fb.isWater) {
          this.spawnBlockParticles(
            fb.mesh.position.x,
            Math.max(1.1, fb.mesh.position.y),
            fb.mesh.position.z,
            Math.random() < 0.55 ? '#e0f2fe' : '#38bdf8',
            7,
            4.8,
            2.2,
            3.6,
            12,
            0.95,
            0.42
          );
          fb.vanishing = true;
          fb.maxAge = Math.min(fb.maxAge, fb.age + 0.08);
        } else if (fb.bouncesLeft > 0) {
          fb.bouncesLeft--;
          fb.mesh.position.y = Math.max(1.2, gy + 1.0 - 0.1);
          fb.vy = Math.abs(fb.vy) * 0.28 + 1.2;
          fb.vx *= 0.48;
          fb.vz *= 0.48;
          fb.rx *= 0.5;
          fb.ry *= 0.5;
          fb.rz *= 0.5;
          this.spawnBlockParticles(
            fb.mesh.position.x,
            fb.mesh.position.y,
            fb.mesh.position.z,
            fb.color,
            5,
            4.2,
            1.4,
            2.4,
            11,
            1.2,
            0.38
          );
          fb.vanishing = true;
          fb.maxAge = Math.min(fb.maxAge, fb.age + 0.55);
        } else {
          fb.vanishing = true;
          fb.maxAge = Math.min(fb.maxAge, fb.age + 0.16);
        }
      }

      if (fb.vanishing) {
        const remain = Math.max(0, (fb.maxAge - fb.age) / 0.55);
        fb.mesh.scale.setScalar(Math.max(0.04, fb.baseScale * Math.min(1, remain)));
      }

      if (fb.age >= fb.maxAge || fb.mesh.position.y < -4) {
        this.spawnBlockParticles(
          fb.mesh.position.x,
          Math.max(1, fb.mesh.position.y),
          fb.mesh.position.z,
          fb.color,
          4,
          3.4,
          1.2,
          1.8,
          9,
          1.0,
          0.3
        );
        this.scene.remove(fb.mesh);
        fb.mesh.geometry.dispose();
        this.activeFallingBlocks.splice(i, 1);
      }
    }

    // 9. Radar Scanning + Auto-Defense Turret Tracking & Interception
    for (const rad of this.inventions.items) {
      if (rad.machineKind !== 'radar' || !rad.machineActive) continue;
      let contacts = 0;
      for (const craft of this.activeCrafts) {
        if (Math.hypot(craft.group.position.x - rad.x, craft.group.position.z - rad.z) <= 85) {
          contacts++;
        }
      }
      rad.radarContacts = contacts;
    }

    for (const tur of this.inventions.items) {
      if (tur.machineKind !== 'turret' || !tur.machineActive || tur.turretMode === 'hold') continue;
      if ((tur.turretCooldown ?? 0) > 0) {
        tur.turretCooldown = Math.max(0, (tur.turretCooldown ?? 0) - dt);
      }
      const tx = tur.group.position.x;
      const ty = tur.group.position.y;
      const tz = tur.group.position.z;

      // Priority 1: Incoming airborne rockets/missiles detected within 72m
      let aimX: number | undefined;
      let aimY: number | undefined;
      let aimZ: number | undefined;
      let bestCraftIdx = -1;
      let bestDist = 72;
      for (let ci = 0; ci < this.activeCrafts.length; ci++) {
        const craft = this.activeCrafts[ci];
        const d = Math.hypot(
          craft.group.position.x - tx,
          craft.group.position.y - (ty + 1.4),
          craft.group.position.z - tz
        );
        if (d < bestDist) {
          bestDist = d;
          bestCraftIdx = ci;
          aimX = craft.group.position.x;
          aimY = craft.group.position.y;
          aimZ = craft.group.position.z;
        }
      }

      // Priority 2: Manual ground/air coordinate target assigned via AI or terminal
      if (bestCraftIdx === -1 && tur.turretMode === 'manual' && tur.turretTarget) {
        aimX = tur.turretTarget.x;
        aimY = tur.turretTarget.y;
        aimZ = tur.turretTarget.z;
      }

      if (aimX !== undefined && aimY !== undefined && aimZ !== undefined) {
        const dx = aimX - tx;
        const dy = aimY - (ty + 1.45);
        const dz = aimZ - tz;
        // Turret barrels point along -Z when local yaw = 0, heading offset is tur.heading
        const desiredWorldYaw = Math.atan2(-dx, -dz);
        const localTargetYaw = desiredWorldYaw - tur.heading;
        if (tur.turretHeadPivot) {
          tur.turretHeadPivot.rotation.y = lerpAngle(
            tur.turretHeadPivot.rotation.y,
            localTargetYaw,
            dt * 8.5
          );
        }
        if ((tur.turretCooldown ?? 0) <= 0) {
          tur.turretCooldown = bestCraftIdx >= 0 ? 0.28 : 0.48;
          const len = Math.hypot(dx, dy, dz) || 1;
          const bdx = dx / len;
          const bdy = dy / len;
          const bdz = dz / len;
          this.spawnProjectile(
            'flak',
            tx + bdx * 1.45,
            ty + 1.45 + bdy * 1.45,
            tz + bdz * 1.45,
            bdx,
            bdy,
            bdz,
            56,
            bestCraftIdx >= 0 ? bestCraftIdx : undefined,
            bestCraftIdx === -1 ? { x: aimX, y: aimY, z: aimZ } : undefined,
            tur.id
          );
          soundEngine.playCannonFire();
          this.spawnBlockParticles(tx + bdx * 1.45, ty + 1.45, tz + bdz * 1.45, '#fb923c', 4);
        }
      }
    }

    // 10. Step Active Projectiles (Cannon, Guided Missiles, Flak Intercept, Decoy Flares)
    this.stepProjectiles(dt);

    // 11. Post-Nuclear Radiation Fallout Zones (emerald glowing fallout dust + HUD proximity alert)
    for (let i = this.activeRadiationZones.length - 1; i >= 0; i--) {
      const rz = this.activeRadiationZones[i];
      rz.timer -= dt;
      rz.emitAccum += dt;
      if (rz.emitAccum >= 0.16) {
        rz.emitAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * rz.radius * 0.85;
        this.spawnBlockParticles(
          rz.x + Math.cos(ang) * dist,
          rz.y + 0.5 + Math.random() * 2.5,
          rz.z + Math.sin(ang) * dist,
          Math.random() > 0.35 ? '#a3e635' : '#22c55e',
          2,
          1.4,
          0.9,
          1.4,
          -0.6,
          1.2,
          0.95
        );
      }
      const pd = Math.hypot(this.playerPos.x - rz.x, this.playerPos.z - rz.z);
      if (pd <= rz.radius && this.totalSimElapsed - this.lastRadiationWarnAt > 8) {
        this.lastRadiationWarnAt = this.totalSimElapsed;
        this.callbacks.onFeedbackToast?.('WARNING: Radiation Fallout Zone!');
      }
      if (rz.timer <= 0) {
        this.activeRadiationZones.splice(i, 1);
      }
    }
  }

  private enqueueFluidNeighbors(x: number, y: number, z: number) {
    const offsets: Array<[number, number, number]> = [
      [0, 0, 0],
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const [dx, dy, dz] of offsets) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (
        nx < WORLD_MIN_XZ + 1 ||
        nx > WORLD_MAX_XZ - 1 ||
        nz < WORLD_MIN_XZ + 1 ||
        nz > WORLD_MAX_XZ - 1 ||
        ny < 1 ||
        ny > WORLD_MAX_Y
      ) {
        continue;
      }
      const key = `${nx},${ny},${nz}`;
      if (this.fluidInQueue.has(key) || this.fluidQueue.length >= 1800) continue;
      const blk = this.world.getBlock(nx, ny, nz);
      if (blk && (blk.type === 'water' || blk.type === 'lava' || blk.type === 'acid')) {
        this.fluidInQueue.add(key);
        this.fluidQueue.push({ x: nx, y: ny, z: nz });
      }
    }
  }

  private stepFluidAndChemistry(dt: number) {
    this.fluidSimTime += dt;
    // 1. Ambient chemistry sparks & acid/lava reactions around player
    this.chemistryAccum += dt;
    let worldChanged = false;
    if (this.chemistryAccum >= 0.2) {
      this.chemistryAccum = 0;
      const cx = Math.round(this.playerPos.x);
      const cy = Math.round(this.playerPos.y);
      const cz = Math.round(this.playerPos.z);
      const yMin = Math.max(1, cy - 4);
      const yMax = Math.min(WORLD_MAX_Y, cy + 7);
      const acidTargets = new Set<BlockType>([
        'leaves',
        'oak_log',
        'oak_planks',
        'birch_planks',
        'dark_oak',
        'dirt',
        'grass',
        'wool_red',
        'wool_blue',
        'wool_white',
        'pink_wool',
        'green_wool',
        'carpet_crimson',
      ]);

      for (let x = cx - 9; x <= cx + 9; x++) {
        for (let z = cz - 9; z <= cz + 9; z++) {
          for (let y = yMin; y <= yMax; y++) {
            const b = this.world.getBlock(x, y, z);
            if (!b) continue;
            if (b.type === 'uranium' && Math.random() < 0.22) {
              this.spawnBlockParticles(x, y + 0.55, z, Math.random() < 0.7 ? '#a3e635' : '#22d3ee', 1, 1.4, 0.8, 1.2, 2, 0.85, 0.45);
            } else if (b.type === 'fan_rotor' && Math.random() < 0.35) {
              this.spawnBlockParticles(x, y + 0.65, z, '#e0f2fe', 1, 0.7, 4.5, 2.2, -0.5, 0.75, 0.55);
            } else if (b.type === 'lava' && Math.random() < 0.12) {
              this.spawnBlockParticles(x, y + 0.5, z, '#fb923c', 1, 1.2, 1.8, 1.5, 6, 0.9, 0.42);
              if (this.weatherMode !== 'clear' && !this.world.getBlock(x, y + 1, z) && Math.random() < 0.2) {
                this.world.setBlock(x, y, z, 'cobblestone', false);
                this.spawnBlockParticles(x, y + 0.6, z, '#e2e8f0', 4);
                worldChanged = true;
              }
            } else if (b.type === 'acid') {
              if (Math.random() < 0.2) {
                this.spawnBlockParticles(x, y + 0.5, z, '#84cc16', 1, 1.1, 1.0, 1.4, 3, 0.85, 0.4);
              }
              if (Math.random() < 0.08) {
                const nDirs: Array<[number, number, number]> = [[1,0,0],[-1,0,0],[0,-1,0],[0,0,1],[0,0,-1]];
                for (const [dx, dy, dz] of nDirs) {
                  const nb = this.world.getBlock(x + dx, y + dy, z + dz);
                  if (nb && acidTargets.has(nb.type)) {
                    this.world.removeBlock(nb.x, nb.y, nb.z);
                    this.spawnBlockParticles(nb.x, nb.y + 0.4, nb.z, '#a3e635', 5);
                    this.enqueueFluidNeighbors(nb.x, nb.y, nb.z);
                    worldChanged = true;
                    break;
                  }
                }
              }
            }
          }
        }
      }
    }

    // 2. Bounded fluid flow, orphan drainage, slope-seeking & fluid chemistry queue
    this.fluidAccum += dt;
    if (this.fluidAccum >= 0.11 && this.fluidQueue.length > 0) {
      this.fluidAccum = 0;
      const dirs6: Array<[number, number, number]> = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ];
      const horiz: Array<[number, number]> = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      const maxOps = 72;
      let ops = 0;
      while (ops < maxOps && this.fluidQueue.length > 0) {
        const cell = this.fluidQueue.shift()!;
        const key = `${cell.x},${cell.y},${cell.z}`;
        this.fluidInQueue.delete(key);
        ops++;

        const b = this.world.getBlock(cell.x, cell.y, cell.z);
        if (!b || (b.type !== 'water' && b.type !== 'lava' && b.type !== 'acid')) {
          this.fluidFlowDist.delete(key);
          continue;
        }

        const hasRecordedDist = this.fluidFlowDist.has(key);
        const dist = this.fluidFlowDist.get(key) ?? 0;
        const maxSpread = b.type === 'water' ? 6 : 3;

        // Drain orphaned flowed fluid (dist > 0) once its source / upstream column is gone
        if (hasRecordedDist && dist > 0) {
          const above = this.world.getBlock(cell.x, cell.y + 1, cell.z);
          let hasFeeder = above?.type === b.type;
          if (!hasFeeder) {
            for (const [dx, dz] of horiz) {
              const nx = cell.x + dx;
              const nz = cell.z + dz;
              const nb = this.world.getBlock(nx, cell.y, nz);
              if (nb?.type === b.type) {
                const nDist = this.fluidFlowDist.get(`${nx},${cell.y},${nz}`) ?? 0;
                if (nDist < dist) {
                  hasFeeder = true;
                  break;
                }
              }
            }
          }
          if (!hasFeeder) {
            this.world.removeBlock(cell.x, cell.y, cell.z);
            this.fluidFlowDist.delete(key);
            this.enqueueFluidNeighbors(cell.x, cell.y, cell.z);
            worldChanged = true;
            continue;
          }
        }

        // Fluid-fluid chemistry & water fire-suppression
        let reacted = false;
        for (const [dx, dy, dz] of dirs6) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          const nz = cell.z + dz;
          const nb = this.world.getBlock(nx, ny, nz);
          if (!nb) continue;

          if (b.type === 'water' && nb.type === 'fire') {
            this.world.removeBlock(nx, ny, nz);
            this.spawnBlockParticles(nx, ny + 0.35, nz, '#cbd5e1', 5);
            soundEngine.playSplash();
            worldChanged = true;
            continue;
          }

          if ((b.type === 'lava' && nb.type === 'water') || (b.type === 'water' && nb.type === 'lava')) {
            const lx = b.type === 'lava' ? cell.x : nx;
            const ly = b.type === 'lava' ? cell.y : ny;
            const lz = b.type === 'lava' ? cell.z : nz;
            const lKey = `${lx},${ly},${lz}`;
            const lDist = this.fluidFlowDist.get(lKey) ?? 0;
            this.fluidFlowDist.delete(lKey);
            this.world.setBlock(lx, ly, lz, lDist === 0 ? 'obsidian' : 'cobblestone', false);
            this.spawnBlockParticles(lx, ly + 0.6, lz, '#e2e8f0', 6);
            soundEngine.playSplash();
            worldChanged = true;
            if (b.type === 'lava') reacted = true;
            break;
          }
          if ((b.type === 'acid' && nb.type === 'water') || (b.type === 'water' && nb.type === 'acid')) {
            const ax = b.type === 'acid' ? cell.x : nx;
            const ay = b.type === 'acid' ? cell.y : ny;
            const az = b.type === 'acid' ? cell.z : nz;
            this.fluidFlowDist.delete(`${ax},${ay},${az}`);
            this.world.removeBlock(ax, ay, az);
            this.spawnBlockParticles(ax, ay + 0.5, az, '#bae6fd', 6);
            worldChanged = true;
            if (b.type === 'acid') reacted = true;
            break;
          }
          if (b.type === 'lava') {
            if (nb.type === 'tnt') {
              this.igniteTntAt(nb.x, nb.y, nb.z, 0.6);
            } else if (nb.type === 'nuke_core') {
              this.igniteNukeAt(nb.x, nb.y, nb.z, 0.9);
            }
          }
        }
        if (reacted) continue;

        // Avoid spreading sea edge into empty void
        if (
          b.type === 'water' &&
          cell.y <= WORLD_WATER_Y &&
          (cell.x <= WORLD_MIN_XZ + 2 ||
            cell.x >= WORLD_MAX_XZ - 2 ||
            cell.z <= WORLD_MIN_XZ + 2 ||
            cell.z >= WORLD_MAX_XZ - 2)
        ) {
          continue;
        }

        // Downward gravity flow (skip pouring back into recently AI-drained basins)
        let belowBlock = cell.y > 1 ? this.world.getBlock(cell.x, cell.y - 1, cell.z) : undefined;
        if (
          cell.y > 1 &&
          (!belowBlock || belowBlock.type === 'fire') &&
          !this.isInsideFluidDrainZone(cell.x, cell.z)
        ) {
          if (belowBlock?.type === 'fire') {
            this.spawnBlockParticles(cell.x, cell.y - 0.5, cell.z, '#cbd5e1', 5);
            soundEngine.playSplash();
          }
          this.world.setBlock(cell.x, cell.y - 1, cell.z, b.type, false);
          this.fluidFlowDist.set(`${cell.x},${cell.y - 1},${cell.z}`, 1);
          this.enqueueFluidNeighbors(cell.x, cell.y - 1, cell.z);
          worldChanged = true;
          continue;
        }

        // Do not fan horizontally out in mid-air inside a still-falling column
        if (
          belowBlock?.type === b.type &&
          cell.y > 2 &&
          !this.world.getBlock(cell.x, cell.y - 2, cell.z)
        ) {
          continue;
        }

        // Slope-seeking horizontal spread when resting on solid ground or a full basin
        if (dist < maxSpread) {
          const openDirs: Array<{ dx: number; dz: number; dropDist: number }> = [];
          let bestDrop = 99;
          for (const [dx, dz] of horiz) {
            const nx = cell.x + dx;
            const nz = cell.z + dz;
            if (
              nx < WORLD_MIN_XZ + 1 ||
              nx > WORLD_MAX_XZ - 1 ||
              nz < WORLD_MIN_XZ + 1 ||
              nz > WORLD_MAX_XZ - 1 ||
              this.isInsideFluidDrainZone(nx, nz)
            ) {
              continue;
            }
            const nb = this.world.getBlock(nx, cell.y, nz);
            if (!nb || nb.type === 'fire') {
              let dropDist = 99;
              if (cell.y > 1) {
                const under1 = this.world.getBlock(nx, cell.y - 1, nz);
                if (!under1 || under1.type === 'fire') {
                  dropDist = 1;
                } else {
                  const nx2 = nx + dx;
                  const nz2 = nz + dz;
                  const ahead2 = this.world.getBlock(nx2, cell.y, nz2);
                  const under2 = this.world.getBlock(nx2, cell.y - 1, nz2);
                  if ((!ahead2 || ahead2.type === 'fire') && (!under2 || under2.type === 'fire')) {
                    dropDist = 2;
                  }
                }
              }
              if (dropDist < bestDrop) bestDrop = dropDist;
              openDirs.push({ dx, dz, dropDist });
            }
          }

          for (const dir of openDirs) {
            if (bestDrop <= 2 && dir.dropDist > bestDrop) continue;
            const nx = cell.x + dir.dx;
            const nz = cell.z + dir.dz;
            const curAt = this.world.getBlock(nx, cell.y, nz);
            if (curAt?.type === 'fire') {
              this.spawnBlockParticles(nx, cell.y + 0.35, nz, '#cbd5e1', 5);
              soundEngine.playSplash();
            }
            this.world.setBlock(nx, cell.y, nz, b.type, false);
            this.fluidFlowDist.set(`${nx},${cell.y},${nz}`, dist + 1);
            this.enqueueFluidNeighbors(nx, cell.y, nz);
            worldChanged = true;
          }
        }
      }
    }

    if (worldChanged) {
      this.world.syncMeshes();
      this.redstone.markDirty();
    }
  }

  private spawnProjectile(
    kind: ActiveProjectile['kind'],
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    speed: number,
    targetCraftIdx?: number,
    targetPos?: { x: number; y: number; z: number },
    ownerVehicleId?: string
  ) {
    const color =
      kind === 'cannon'
        ? '#38bdf8'
        : kind === 'missile'
        ? '#ef4444'
        : kind === 'flak'
        ? '#fb923c'
        : '#fef08a';
    const geo =
      kind === 'missile'
        ? new THREE.CylinderGeometry(0.12, 0.16, 0.9, 8)
        : kind === 'flare'
        ? new THREE.SphereGeometry(0.18, 6, 6)
        : new THREE.BoxGeometry(0.18, 0.18, 0.52);
    if (kind === 'missile') geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    const len = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;
    mesh.lookAt(x + nx * 5, y + ny * 5, z + nz * 5);
    this.scene.add(mesh);

    this.activeProjectiles.push({
      kind,
      mesh,
      mat,
      vx: nx * speed,
      vy: ny * speed,
      vz: nz * speed,
      speed,
      age: 0,
      maxAge: kind === 'flare' ? 2.6 : kind === 'missile' ? 7.5 : 3.2,
      targetCraftIdx,
      targetPos,
      ownerVehicleId,
    });
  }

  private stepProjectiles(dt: number) {
    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const pr = this.activeProjectiles[i];
      pr.age += dt;

      if (pr.kind === 'flare') {
        pr.vy -= 9.5 * dt;
        pr.vx *= 0.985;
        pr.vz *= 0.985;
        if (Math.random() < 0.75) {
          this.spawnBlockParticles(
            pr.mesh.position.x,
            pr.mesh.position.y,
            pr.mesh.position.z,
            Math.random() > 0.35 ? '#fef08a' : '#f97316',
            1,
            0.8,
            0.4,
            0.6,
            -0.5,
            0.9,
            0.45
          );
        }
        // Decoy flares pull away incoming guided crafts & hostile missiles!
        for (const craft of this.activeCrafts) {
          const d = Math.hypot(
            craft.group.position.x - pr.mesh.position.x,
            craft.group.position.y - pr.mesh.position.y,
            craft.group.position.z - pr.mesh.position.z
          );
          if (d < 28 && !craft.decoyed) {
            craft.decoyed = true;
            craft.targetX = pr.mesh.position.x;
            craft.targetY = pr.mesh.position.y + 4;
            craft.targetZ = pr.mesh.position.z;
          }
        }
      } else if (pr.kind === 'missile' || pr.kind === 'flak') {
        let tx: number | undefined;
        let ty: number | undefined;
        let tz: number | undefined;
        if (pr.targetCraftIdx !== undefined && this.activeCrafts[pr.targetCraftIdx]) {
          const craft = this.activeCrafts[pr.targetCraftIdx];
          tx = craft.group.position.x;
          ty = craft.group.position.y;
          tz = craft.group.position.z;
        } else if (pr.targetPos) {
          tx = pr.targetPos.x;
          ty = pr.targetPos.y;
          tz = pr.targetPos.z;
        }
        if (tx !== undefined && ty !== undefined && tz !== undefined) {
          const dx = tx - pr.mesh.position.x;
          const dy = ty - pr.mesh.position.y;
          const dz = tz - pr.mesh.position.z;
          const dist = Math.hypot(dx, dy, dz) || 1;
          const steer = Math.min(1, dt * (pr.kind === 'missile' ? 5.5 : 7.5));
          const curSpeed = Math.hypot(pr.vx, pr.vy, pr.vz) || pr.speed;
          const nx = THREE.MathUtils.lerp(pr.vx / curSpeed, dx / dist, steer);
          const ny = THREE.MathUtils.lerp(pr.vy / curSpeed, dy / dist, steer);
          const nz = THREE.MathUtils.lerp(pr.vz / curSpeed, dz / dist, steer);
          const nLen = Math.hypot(nx, ny, nz) || 1;
          pr.vx = (nx / nLen) * pr.speed;
          pr.vy = (ny / nLen) * pr.speed;
          pr.vz = (nz / nLen) * pr.speed;
          pr.mesh.lookAt(
            pr.mesh.position.x + pr.vx,
            pr.mesh.position.y + pr.vy,
            pr.mesh.position.z + pr.vz
          );
        }
        if (Math.random() < 0.65) {
          this.spawnBlockParticles(
            pr.mesh.position.x,
            pr.mesh.position.y,
            pr.mesh.position.z,
            pr.kind === 'missile' ? '#e2e8f0' : '#fb923c',
            1,
            0.5,
            0.1,
            0.3,
            -0.2,
            0.65,
            0.3
          );
        }
      }

      pr.mesh.position.x += pr.vx * dt;
      pr.mesh.position.y += pr.vy * dt;
      pr.mesh.position.z += pr.vz * dt;

      const px = pr.mesh.position.x;
      const py = pr.mesh.position.y;
      const pz = pr.mesh.position.z;

      let removeProj = pr.age >= pr.maxAge || py < 0.5;

      // Intercept airborne ActiveCraft rockets/missiles mid-air
      if (!removeProj && pr.kind !== 'flare') {
        for (let ci = this.activeCrafts.length - 1; ci >= 0; ci--) {
          const craft = this.activeCrafts[ci];
          const hitDist = Math.max(2.2, craft.boundingRadius + 1.1);
          const d = Math.hypot(
            craft.group.position.x - px,
            craft.group.position.y - py,
            craft.group.position.z - pz
          );
          if (d <= hitDist) {
            const cx = craft.group.position.x;
            const cy = craft.group.position.y;
            const cz = craft.group.position.z;
            this.scene.remove(craft.group);
            craft.group.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                m.geometry?.dispose();
                if (m.userData?.isPlume && !Array.isArray(m.material)) m.material.dispose();
              }
            });
            this.activeCrafts.splice(ci, 1);
            soundEngine.playExplosion(0.9);
            this.spawnBlockParticles(cx, cy, cz, '#f97316', 24, 6.5, 2.0, 4.5, 9, 1.35, 0.55);
            this.spawnBlockParticles(cx, cy, cz, '#fde047', 12, 4.8, 2.0, 3.2, 5, 1.1, 0.45);
            this.callbacks.onFeedbackToast?.('Incoming missile intercepted mid-air!');
            removeProj = true;
            break;
          }
        }
      }

      // Terrain / manual strike hit
      if (!removeProj && pr.kind !== 'flare' && pr.age > 0.1) {
        const hitGround = this.world.isSolidAt(Math.round(px), Math.round(py), Math.round(pz));
        const reachedManualTarget =
          pr.targetPos !== undefined &&
          Math.hypot(pr.targetPos.x - px, pr.targetPos.y - py, pr.targetPos.z - pz) < 2.1;
        if (hitGround || reachedManualTarget) {
          if (pr.kind === 'missile') {
            this.detonateAt(px, Math.max(1, py), pz, 4.6, false);
          } else if (pr.kind === 'flak') {
            this.detonateAt(px, Math.max(1, py), pz, 2.6, false);
          } else {
            // Autocannon bolt blasts nearby fragile/target blocks
            soundEngine.playBreak();
            this.spawnBlockParticles(px, py, pz, '#38bdf8', 10, 3.4, 1.4, 2.5, 10, 0.8, 0.35);
            const bx = Math.round(px);
            const by = Math.round(py);
            const bz = Math.round(pz);
            const blk = this.world.getBlock(bx, by, bz);
            if (blk && blk.y > 0) {
              if (blk.type === 'tnt') {
                this.igniteTntAt(bx, by, bz, 0.2);
              } else if (blk.type === 'nuke_core') {
                this.igniteNukeAt(bx, by, bz, 0.4);
              } else {
                this.world.removeBlock(bx, by, bz);
                this.world.syncMeshes();
                this.redstone.markDirty();
              }
            }
          }
          removeProj = true;
        }
      }

      if (removeProj) {
        this.scene.remove(pr.mesh);
        pr.mesh.geometry.dispose();
        pr.mat.dispose();
        this.activeProjectiles.splice(i, 1);
      }
    }
  }

  private updateVehicleTargeting() {
    const veh = this.ridingInventionId
      ? this.inventions.items.find((i) => i.id === this.ridingInventionId)
      : undefined;
    if (!veh) {
      this.lockedTargetLabel = null;
      this.lockedTargetPos = null;
      return;
    }

    const fwdX = -Math.sin(veh.heading);
    const fwdZ = -Math.cos(veh.heading);
    const vx = veh.group.position.x;
    const vy = veh.group.position.y + 1.0;
    const vz = veh.group.position.z;

    let bestScore = Infinity;
    let bestLabel: string | null = null;
    let bestPos: { x: number; y: number; z: number } | null = null;

    for (const craft of this.activeCrafts) {
      const dx = craft.group.position.x - vx;
      const dy = craft.group.position.y - vy;
      const dz = craft.group.position.z - vz;
      const d = Math.hypot(dx, dy, dz);
      if (d > 110 || d < 4) continue;
      const dot = (dx * fwdX + dz * fwdZ) / Math.max(1, Math.hypot(dx, dz));
      if (dot > 0.35 && d < bestScore) {
        bestScore = d;
        bestLabel = `MISSILE (${Math.round(d)}m)`;
        bestPos = {
          x: craft.group.position.x,
          y: craft.group.position.y,
          z: craft.group.position.z,
        };
      }
    }

    if (!bestPos) {
      for (const inv of this.inventions.items) {
        if (inv.id === veh.id) continue;
        const dx = inv.group.position.x - vx;
        const dy = inv.group.position.y + 1 - vy;
        const dz = inv.group.position.z - vz;
        const d = Math.hypot(dx, dy, dz);
        if (d > 85 || d < 5) continue;
        const dot = (dx * fwdX + dz * fwdZ) / Math.max(1, Math.hypot(dx, dz));
        if (dot > 0.72 && d < bestScore) {
          bestScore = d;
          bestLabel = `${inv.name.slice(0, 14).toUpperCase()} (${Math.round(d)}m)`;
          bestPos = {
            x: inv.group.position.x,
            y: inv.group.position.y + 1,
            z: inv.group.position.z,
          };
        }
      }
    }

    if (bestLabel && !this.lockedTargetLabel) {
      soundEngine.playLockOnChime();
    }
    this.lockedTargetLabel = bestLabel;
    this.lockedTargetPos = bestPos;
  }

  public triggerVehicleCannon() {
    this.fireVehicleCannon();
  }

  public triggerVehicleMissile() {
    this.fireVehicleMissile();
  }

  public triggerVehicleFlares() {
    this.launchVehicleFlares();
  }

  private fireVehicleCannon() {
    const veh = this.ridingInventionId
      ? this.inventions.items.find((i) => i.id === this.ridingInventionId)
      : undefined;
    if (!veh || this.cannonCooldown > 0) return;
    this.cannonCooldown = 0.16;

    const fx = -Math.sin(this.yaw) * Math.cos(this.pitch * 0.5);
    const fy = Math.sin(this.pitch * 0.65);
    const fz = -Math.cos(this.yaw) * Math.cos(this.pitch * 0.5);
    const len = Math.hypot(fx, fy, fz) || 1;
    const dx = fx / len;
    const dy = fy / len;
    const dz = fz / len;

    const ox = veh.group.position.x + dx * 2.2;
    const oy = veh.group.position.y + 1.0 + dy * 1.4;
    const oz = veh.group.position.z + dz * 2.2;
    this.spawnProjectile('cannon', ox, oy, oz, dx, dy, dz, 78, undefined, undefined, veh.id);
    soundEngine.playCannonFire();
    this.spawnBlockParticles(ox, oy, oz, '#38bdf8', 4, 1.5, 0.3, 0.8, 2, 0.5, 0.25);
  }

  private fireVehicleMissile() {
    const veh = this.ridingInventionId
      ? this.inventions.items.find((i) => i.id === this.ridingInventionId)
      : undefined;
    if (!veh || this.missileCooldown > 0) return;
    this.missileCooldown = 0.85;

    const fx = -Math.sin(veh.heading);
    const fy = veh.pitchAngle || 0;
    const fz = -Math.cos(veh.heading);
    const len = Math.hypot(fx, fy, fz) || 1;
    const dx = fx / len;
    const dy = fy / len;
    const dz = fz / len;

    let targetCraftIdx: number | undefined;
    if (this.activeCrafts.length > 0 && this.lockedTargetPos) {
      const idx = this.activeCrafts.findIndex(
        (c) =>
          Math.hypot(
            c.group.position.x - this.lockedTargetPos!.x,
            c.group.position.z - this.lockedTargetPos!.z
          ) < 8
      );
      if (idx >= 0) targetCraftIdx = idx;
    }
    let fallbackTargetPos = this.lockedTargetPos ?? undefined;
    if (!fallbackTargetPos && targetCraftIdx === undefined) {
      const hit = this.raycastTargetBlock();
      if (hit) {
        fallbackTargetPos = { x: hit.block.x, y: hit.block.y, z: hit.block.z };
      }
    }

    const ox = veh.group.position.x + dx * 2.4;
    const oy = veh.group.position.y + 0.9;
    const oz = veh.group.position.z + dz * 2.4;
    this.spawnProjectile(
      'missile',
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      46,
      targetCraftIdx,
      fallbackTargetPos,
      veh.id
    );
    soundEngine.playMissileLaunch();
    this.spawnBlockParticles(ox, oy, oz, '#f97316', 10, 2.2, 0.5, 1.4, 4, 0.9, 0.4);
  }

  private launchVehicleFlares() {
    const veh = this.ridingInventionId
      ? this.inventions.items.find((i) => i.id === this.ridingInventionId)
      : undefined;
    if (!veh || this.flareCooldown > 0) return;
    this.flareCooldown = 3.2;

    const rx = Math.cos(veh.heading);
    const rz = -Math.sin(veh.heading);
    const ox = veh.group.position.x;
    const oy = veh.group.position.y + 0.8;
    const oz = veh.group.position.z;

    for (const side of [-1, 1]) {
      this.spawnProjectile(
        'flare',
        ox + rx * side * 1.1,
        oy,
        oz + rz * side * 1.1,
        rx * side * 0.7 + Math.sin(veh.heading) * 0.3,
        0.55,
        rz * side * 0.7 + Math.cos(veh.heading) * 0.3,
        14,
        undefined,
        undefined,
        veh.id
      );
    }
    soundEngine.playFlareLaunch();
    this.callbacks.onFeedbackToast?.('Decoy Flares Deployed!');
  }

  private enterContraption(c: VoxelContraption) {
    this.ridingContraptionId = c.id;
    this.playerVel.set(0, 0, 0);
    if (this.cameraMode === 'first') {
      this.setCameraMode('third');
    }
    soundEngine.playContraptionChime();
    this.callbacks.onFeedbackToast?.(
      `Piloting ${c.kind} "${c.name}" · W/S Throttle · A/D Steer · E Exit`
    );
  }

  public exitContraption() {
    const c = this.contraptions.items.find((it) => it.id === this.ridingContraptionId);
    this.ridingContraptionId = null;
    this.callbacks.onContraptionStateChange?.(null);
    if (c) {
      soundEngine.playClick(false);
      this.callbacks.onFeedbackToast?.(`Disembarked ${c.name}`);
    }
  }

  public controlActiveContraption(action: ContraptionControlAction, floor?: number) {
    const target =
      (this.ridingContraptionId
        ? this.contraptions.items.find((c) => c.id === this.ridingContraptionId)
        : undefined) ??
      this.contraptions.findNearestWithin(
        this.playerPos.x,
        this.playerPos.y,
        this.playerPos.z,
        12
      );
    if (!target) return;
    if (action === 'dock' && this.ridingContraptionId === target.id) {
      this.exitContraption();
      return;
    }
    const msg = this.contraptions.control(target.name, action, {
      floor,
      nearX: this.playerPos.x,
      nearZ: this.playerPos.z,
    });
    soundEngine.playContraptionChime();
    if (msg) this.callbacks.onFeedbackToast?.(msg);
  }

  private enterVehicle(inv: ActiveInvention) {
    if (inv.vehicleType === 'none') return;
    this.ridingInventionId = inv.id;
    this.playerVel.set(0, 0, 0);
    this.targetYaw = inv.heading;
    this.yaw = inv.heading;
    if (this.cameraMode === 'first') {
      this.setCameraMode('third');
    }
    this.callbacks.onVehicleStateChange?.({
      id: inv.id,
      name: inv.name,
      type: inv.vehicleType,
      speedKmh: Math.round(Math.abs(inv.speed) * 3.6),
      altitude: Math.max(0, Math.round(inv.group.position.y - this.world.getSurfaceY(inv.x, inv.z))),
      lockedTarget: this.lockedTargetLabel,
      flaresReady: this.flareCooldown <= 0.05,
    });
    soundEngine.playChime();
    const hint =
      inv.vehicleType === 'plane' || inv.vehicleType === 'jet' || inv.vehicleType === 'helicopter'
        ? `Piloting ${inv.name} · L-Click Cannon · R-Click Missile · G Flares · F Boost · E Exit`
        : `Driving ${inv.name} · L-Click Cannon · R-Click Missile · F Boost · E Exit`;
    this.callbacks.onFeedbackToast?.(hint);
  }

  private exitVehicle() {
    const inv = this.inventions.items.find((i) => i.id === this.ridingInventionId);
    this.ridingInventionId = null;
    this.lockedTargetLabel = null;
    this.lockedTargetPos = null;
    this.callbacks.onVehicleStateChange?.(null);
    if (!inv) return;

    this.inventions.rebuildColliders(inv);
    // Find clean ground dismount spot beside the vehicle
    const sideAngles = [Math.PI / 2, -Math.PI / 2, Math.PI, 0];
    let placed = false;
    for (const a of sideAngles) {
      const ang = inv.heading + a;
      const sx = THREE.MathUtils.clamp(
        inv.group.position.x + Math.sin(ang) * (inv.footprintRadius + 1.15),
        WORLD_MIN_XZ,
        WORLD_MAX_XZ
      );
      const sz = THREE.MathUtils.clamp(
        inv.group.position.z + Math.cos(ang) * (inv.footprintRadius + 1.15),
        WORLD_MIN_XZ,
        WORLD_MAX_XZ
      );
      const sy = this.world.getSurfaceY(Math.round(sx), Math.round(sz)) + 0.55;
      if (!this.collidesAt(sx, sy, sz)) {
        this.playerPos.set(sx, sy, sz);
        placed = true;
        break;
      }
    }
    if (!placed) {
      this.playerPos.set(
        inv.group.position.x,
        Math.min(WORLD_MAX_Y + 4, inv.group.position.y + 2.4),
        inv.group.position.z
      );
    }
    this.playerVel.set(0, 0, 0);
    this.visualEyeY = this.playerPos.y + 1.62;
    this.callbacks.onFeedbackToast?.(`Exited ${inv.name}`);
  }

  private findNearestProximityInteractable():
    | { kind: 'device' | 'machine'; inv: ActiveInvention; hint: string; dist: number }
    | { kind: 'vehicle'; inv: ActiveInvention; hint: string; dist: number }
    | { kind: 'contraption'; contraption: VoxelContraption; hint: string; dist: number }
    | { kind: 'redstone'; x: number; y: number; z: number; hint: string; dist: number }
    | null {
    const origin =
      this.companion.behaviorMode === 'pilot' ? this.companion.group.position : this.playerPos;

    let bestDist = Infinity;
    let bestResult:
      | { kind: 'device' | 'machine'; inv: ActiveInvention; hint: string; dist: number }
      | { kind: 'vehicle'; inv: ActiveInvention; hint: string; dist: number }
      | { kind: 'contraption'; contraption: VoxelContraption; hint: string; dist: number }
      | { kind: 'redstone'; x: number; y: number; z: number; hint: string; dist: number }
      | null = null;

    if (this.companion.behaviorMode !== 'pilot') {
      const nearContraption = this.contraptions.findNearestWithin(origin.x, origin.y, origin.z, 5.2);
      if (nearContraption) {
        const d = Math.hypot(
          nearContraption.group.position.x - origin.x,
          nearContraption.group.position.z - origin.z
        );
        const cHint =
          nearContraption.kind === 'ship' || nearContraption.kind === 'train'
            ? `Board ${nearContraption.name} (${nearContraption.kind})`
            : nearContraption.kind === 'elevator'
            ? `Cycle Elevator (${nearContraption.name} F${nearContraption.currentFloor + 1})`
            : `${nearContraption.targetProgress > 0.5 ? 'Retract' : 'Extend'} ${nearContraption.name}`;
        bestDist = d;
        bestResult = { kind: 'contraption', contraption: nearContraption, hint: cHint, dist: d };
      }

      for (const inv of this.inventions.items) {
        if (inv.deviceKind === 'none' && inv.vehicleType === 'none' && inv.machineKind === 'none') continue;
        const dist = Math.hypot(inv.group.position.x - origin.x, inv.group.position.z - origin.z);
        const dy = Math.abs(inv.group.position.y - origin.y);
        if (dist <= 3.9 && dy <= 3.2 && dist < bestDist) {
          bestDist = dist;
          if (inv.deviceKind !== 'none') {
            const label =
              inv.deviceKind === 'calculator'
                ? `Use Calculator (${inv.name})`
                : inv.machineKind === 'arcade'
                ? `Play Arcade Games (${inv.name})`
                : inv.deviceKind === 'computer'
                ? `Open Computer & Games (${inv.name})`
                : `View Display (${inv.name})`;
            bestResult = { kind: 'device', inv, hint: label, dist };
          } else if (inv.machineKind !== 'none') {
            bestResult = {
              kind: 'machine',
              inv,
              hint: `${inv.machineActive ? 'Stop' : 'Start'} ${inv.name}`,
              dist,
            };
          } else {
            const verb =
              inv.vehicleType === 'plane' || inv.vehicleType === 'jet' || inv.vehicleType === 'helicopter'
                ? 'Fly'
                : inv.vehicleType === 'boat'
                ? 'Sail'
                : inv.vehicleType === 'bike'
                ? 'Ride'
                : 'Drive';
            bestResult = { kind: 'vehicle', inv, hint: `${verb} ${inv.name}`, dist };
          }
        }
      }
    }

    const cx = Math.round(origin.x);
    const cy = Math.round(origin.y);
    const cz = Math.round(origin.z);
    for (let dy = -1; dy <= 2; dy++) {
      const y = cy + dy;
      if (y < 1 || y > WORLD_MAX_Y) continue;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          const x = cx + dx;
          const z = cz + dz;
          const block = this.world.getBlock(x, y, z);
          if (!block) continue;
          const rHint = this.redstone.getInteractHint(block);
          if (!rHint) continue;
          const d = Math.hypot(x - origin.x, y - (origin.y + 0.8), z - origin.z);
          if (d <= 3.15 && d < bestDist) {
            bestDist = d;
            bestResult = { kind: 'redstone', x, y, z, hint: rHint, dist: d };
          }
        }
      }
    }

    return bestResult;
  }

  public performUseAction() {
    if (this.ridingInventionId) {
      this.exitVehicle();
      return;
    }
    if (this.ridingContraptionId) {
      this.exitContraption();
      return;
    }

    const invHit = this.raycastTargetInvention(7.5);
    const target = this.raycastTargetBlock();

    if (invHit && this.companion.behaviorMode !== 'pilot') {
      const invObj = this.inventions.items.find((i) => i.id === invHit.id);
      if (invObj) {
        if (invObj.deviceKind !== 'none') {
          this.unlockPointer();
          this.callbacks.onOpenDevice?.({
            id: invObj.id,
            name: invObj.name,
            kind: invObj.deviceKind,
            screenText: invObj.screenText,
          });
          soundEngine.playChime();
          return;
        }
        if (invObj.machineKind !== 'none') {
          const active = this.inventions.toggleMachine(invObj.id);
          this.redstone.markDirty();
          soundEngine.playClick(active);
          this.spawnBlockParticles(invObj.x, invObj.y + 1.2, invObj.z, active ? '#34d399' : '#94a3b8', 10);
          this.callbacks.onFeedbackToast?.(`${invObj.name}: ${active ? 'RUNNING' : 'STANDBY'}`);
          return;
        }
        if (invObj.vehicleType !== 'none') {
          this.enterVehicle(invObj);
          return;
        }
      }
    }

    if (target) {
      const { block } = target;
      if (this.companion.behaviorMode === 'pilot') {
        const msg = this.companion.pilotUseOrPick('use', block.x, block.y, block.z, this.world);
        if (msg) {
          this.callbacks.onFeedbackToast?.(msg);
          return;
        }
      } else {
        const msg = this.interactRedstoneWithLabel(block.x, block.y, block.z);
        if (msg) {
          this.callbacks.onFeedbackToast?.(msg);
          return;
        }
      }
    }

    // Proximity auto-interaction fallback (walk close to a switch, door, machine, computer, contraption, car, jet & press E!)
    const prox = this.findNearestProximityInteractable();
    if (prox) {
      if (prox.kind === 'contraption') {
        if (prox.contraption.kind === 'ship' || prox.contraption.kind === 'train') {
          this.enterContraption(prox.contraption);
        } else {
          const cMsg = this.contraptions.control(prox.contraption.name, 'toggle', {
            nearX: this.playerPos.x,
            nearZ: this.playerPos.z,
          });
          soundEngine.playContraptionChime();
          if (cMsg) this.callbacks.onFeedbackToast?.(cMsg);
        }
        return;
      }
      if (prox.kind === 'device' && prox.inv.deviceKind !== 'none') {
        this.unlockPointer();
        this.callbacks.onOpenDevice?.({
          id: prox.inv.id,
          name: prox.inv.name,
          kind: prox.inv.deviceKind,
          screenText: prox.inv.screenText,
        });
        soundEngine.playChime();
        return;
      }
      if (prox.kind === 'machine') {
        const active = this.inventions.toggleMachine(prox.inv.id);
        this.redstone.markDirty();
        soundEngine.playClick(active);
        this.spawnBlockParticles(prox.inv.x, prox.inv.y + 1.2, prox.inv.z, active ? '#34d399' : '#94a3b8', 10);
        this.callbacks.onFeedbackToast?.(`${prox.inv.name}: ${active ? 'RUNNING' : 'STANDBY'}`);
        return;
      }
      if (prox.kind === 'vehicle') {
        this.enterVehicle(prox.inv);
        return;
      }
      if (prox.kind === 'redstone') {
        if (this.companion.behaviorMode === 'pilot') {
          const msg = this.companion.pilotUseOrPick('use', prox.x, prox.y, prox.z, this.world);
          if (msg) this.callbacks.onFeedbackToast?.(msg);
        } else {
          const msg = this.interactRedstoneWithLabel(prox.x, prox.y, prox.z);
          if (msg) this.callbacks.onFeedbackToast?.(msg);
        }
        return;
      }
    }

    if (target) {
      this.callbacks.onFeedbackToast?.(`${BLOCK_CATALOG[target.block.type].label} has no switch`);
    } else {
      this.callbacks.onFeedbackToast?.('Move near or aim at a switch, door, contraption, device, or vehicle');
    }
  }

  public performPickDropAction() {
    if (this.ridingInventionId) {
      this.launchVehicleFlares();
      return;
    }
    if (this.companion.behaviorMode === 'pilot') {
      const target = this.raycastTargetBlock();
      const invHit = this.raycastTargetInvention(this.cameraMode === 'first' ? 9 : 26);
      if (!this.companion.carriedItem && invHit) {
        const msg = this.companion.pilotUseOrPick(
          'pick',
          Math.round(invHit.point.x),
          Math.round(invHit.point.y),
          Math.round(invHit.point.z),
          this.world
        );
        if (msg) this.callbacks.onFeedbackToast?.(msg);
        return;
      }
      if (!target) {
        this.callbacks.onFeedbackToast?.(
          this.companion.carriedItem ? 'Aim at ground to drop' : 'Aim at a block or invention'
        );
        return;
      }
      const { block, normal } = target;
      const dropX = this.companion.carriedItem ? block.x + Math.round(normal.x) : block.x;
      const dropY = this.companion.carriedItem ? block.y + Math.round(normal.y) : block.y;
      const dropZ = this.companion.carriedItem ? block.z + Math.round(normal.z) : block.z;
      const msg = this.companion.pilotUseOrPick('pick', dropX, dropY, dropZ, this.world);
      if (msg) this.callbacks.onFeedbackToast?.(msg);
      return;
    }

    // Player Pick / Carry / Drop
    if (this.playerCarriedItem) {
      const target = this.raycastTargetBlock();
      if (!target) {
        this.callbacks.onFeedbackToast?.('Aim at a surface to drop carried item');
        return;
      }
      const { block, normal } = target;
      const nx = block.x + Math.round(normal.x);
      const ny = block.y + Math.round(normal.y);
      const nz = block.z + Math.round(normal.z);
      const carried = this.playerCarriedItem;

      if (carried.kind === 'invention') {
        this.inventions.spawnInvention(
          {
            name: carried.name,
            x: nx,
            z: nz,
            yawDeg: carried.yawDeg,
            vehicleType: carried.vehicleType,
            deviceKind: carried.deviceKind,
            machineKind: carried.machineKind,
            primaryColor: carried.primaryColor,
            screenText: carried.screenText,
            parts: carried.parts,
          },
          this.world
        );
        soundEngine.playChime();
        this.spawnBlockParticles(nx, ny, nz, '#38bdf8', 10);
        this.playerCarriedItem = null;
        this.syncPlayerHeldVisual();
        this.callbacks.onPlayerCarryingChange?.(null);
        this.callbacks.onFeedbackToast?.(`Placed ${carried.name}`);
        this.viewSwingTimer = 0.2;
        return;
      }

      if (
        this.world.setBlock(
          nx,
          ny,
          nz,
          carried.type,
          false,
          undefined,
          carried.shape,
          carried.facing
        )
      ) {
        if (carried.type === 'water' || carried.type === 'lava' || carried.type === 'acid') {
          this.clearDrainZoneAt(nx, nz);
          this.fluidFlowDist.set(`${nx},${ny},${nz}`, 0);
        }
        this.enqueueFluidNeighbors(nx, ny, nz);
        this.world.syncMeshes();
        this.redstone.markDirty();
        soundEngine.playPlace(0.15);
        this.spawnBlockParticles(nx, ny, nz, BLOCK_CATALOG[carried.type].color, 6);
        this.playerCarriedItem = null;
        this.syncPlayerHeldVisual();
        this.callbacks.onPlayerCarryingChange?.(null);
        this.callbacks.onFeedbackToast?.(`Dropped ${BLOCK_CATALOG[carried.type].label}`);
        this.viewSwingTimer = 0.2;
      }
      return;
    }

    // Pick up invention or block
    const farLimit = this.cameraMode === 'first' ? 9 : 26;
    const invHit = this.raycastTargetInvention(farLimit);
    const target = this.raycastTargetBlock();
    if (invHit && (!target || invHit.distance <= farLimit)) {
      const picked = this.inventions.removeById(invHit.id);
      if (picked) {
        this.playerCarriedItem = {
          kind: 'invention',
          name: picked.name,
          yawDeg: picked.yawDeg,
          vehicleType: picked.vehicleType,
          deviceKind: picked.deviceKind,
          machineKind: picked.machineKind,
          primaryColor: picked.primaryColor,
          screenText: picked.screenText,
          parts: picked.parts,
        };
        this.syncPlayerHeldVisual();
        this.callbacks.onPlayerCarryingChange?.(this.playerCarriedItem);
        this.callbacks.onFeedbackToast?.(`Carrying ${picked.name} · Press G or click to drop`);
        soundEngine.playChime();
        this.viewSwingTimer = 0.2;
        return;
      }
    }

    if (!target || target.block.y <= 0) {
      this.callbacks.onFeedbackToast?.('Aim at a block or invention to pick up');
      return;
    }
    const { block } = target;
    if (this.world.removeBlock(block.x, block.y, block.z)) {
      this.fluidFlowDist.delete(`${block.x},${block.y},${block.z}`);
      this.enqueueFluidNeighbors(block.x, block.y, block.z);
      this.world.syncMeshes();
      this.redstone.markDirty();
      soundEngine.playBreak();
      this.spawnBlockParticles(block.x, block.y, block.z, BLOCK_CATALOG[block.type].color, 8);
      this.playerCarriedItem = {
        kind: 'block',
        type: block.type,
        shape: block.shape,
        facing: block.facing ?? 'n',
      };
      this.syncPlayerHeldVisual();
      this.callbacks.onPlayerCarryingChange?.(this.playerCarriedItem);
      this.callbacks.onFeedbackToast?.(
        `Carrying ${BLOCK_CATALOG[block.type].label} · Press G or click to drop`
      );
      this.viewSwingTimer = 0.2;
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      if (e.key === 'Escape') {
        (document.activeElement as HTMLElement).blur();
      }
      return;
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.code === 'KeyF') {
      if (!this.ridingInventionId) {
        this.toggleFlyMode();
      }
    } else if (e.code === 'KeyV') {
      this.cycleCameraMode();
    } else if (e.code === 'KeyR') {
      this.rotateFacing();
    } else if (e.code === 'KeyE') {
      this.performUseAction();
    } else if (e.code === 'KeyG') {
      this.performPickDropAction();
    } else if (e.code === 'KeyQ') {
      const nextMode = this.cycleToolMode();
      this.callbacks.onFeedbackToast?.(`Tool Mode: ${nextMode.toUpperCase()}`);
    } else if (e.code === 'KeyL') {
      if (this.isPointerLocked()) {
        this.unlockPointer();
      } else {
        this.lockPointer();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent) => {
    const canvas = this.renderer.domElement;
    if (e.target !== canvas) return;

    if (e.button === 1) {
      e.preventDefault();
    }

    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragMoved = false;

    if (e.button === 0 && !this.isPointerLocked()) {
      this.isDraggingLook = true;
      this.updatePointerNdc(e);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const ySign = this.settings.invertY ? -1 : 1;
    const sensScale = this.settings.mouseSensitivity;
    if (this.isPointerLocked()) {
      const sens = 0.0022 * sensScale;
      this.targetYaw -= e.movementX * sens;
      this.targetPitch = THREE.MathUtils.clamp(
        this.targetPitch - e.movementY * sens * ySign,
        -Math.PI / 2 + 0.05,
        Math.PI / 2 - 0.05
      );
      this.hasPointerHover = false;
      return;
    }

    this.updatePointerNdc(e);
    this.hasPointerHover = true;

    if (this.isDraggingLook) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      if (Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY) > 5) {
        this.dragMoved = true;
      }
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      const sens = 0.0044 * sensScale;
      this.targetYaw -= dx * sens;
      this.targetPitch = THREE.MathUtils.clamp(
        this.targetPitch - dy * sens * ySign,
        -Math.PI / 2 + 0.05,
        Math.PI / 2 - 0.05
      );
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const wasDragging = this.isDraggingLook;
    this.isDraggingLook = false;

    if (e.target !== this.renderer.domElement) return;

    if (!this.isPointerLocked() && wasDragging && this.dragMoved) {
      return;
    }

    if (e.pointerType === 'touch') {
      this.updatePointerNdc(e);
      this.hasPointerHover = true;
    }

    if (e.button === 1) {
      e.preventDefault();
      this.updatePointerNdc(e);
      const hit = this.raycastTargetBlock();
      if (hit) {
        this.selectedBlock = hit.block.type;
        this.selectedShape = hit.block.shape;
        this.syncPlayerHeldVisual();
        this.callbacks.onBlockSelectChange?.(hit.block.type, hit.block.shape);
        this.callbacks.onShapeChange?.(this.selectedShape, this.selectedFacing);
        soundEngine.playPlace(0.15);
        this.callbacks.onFeedbackToast?.(
          `Picked ${BLOCK_CATALOG[hit.block.type]?.label ?? hit.block.type} (${hit.block.shape})`
        );
      }
      return;
    }

    if (this.ridingInventionId) {
      if (e.button === 0) {
        this.fireVehicleCannon();
      } else if (e.button === 2) {
        this.fireVehicleMissile();
      }
      return;
    }

    if (e.button === 0) {
      if (this.toolMode === 'use') {
        this.performUseAction();
      } else if (this.toolMode === 'pick') {
        this.performPickDropAction();
      } else if (this.toolMode === 'place' || e.shiftKey) {
        this.interactBlock('place');
      } else {
        this.interactBlock('mine');
      }
    } else if (e.button === 2) {
      if (this.toolMode === 'pick' && this.playerCarriedItem) {
        this.performPickDropAction();
      } else {
        this.interactBlock('place');
      }
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onPointerLockChange = () => {
    const locked = this.isPointerLocked();
    this.keys.clear();
    this.isDraggingLook = false;
    this.callbacks.onPointerLockChange?.(locked);
  };

  private onResize = () => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onWebglContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onWebglError?.('3D graphics context was interrupted. Attempting recovery...');
  };

  private onWebglContextRestored = () => {
    this.callbacks.onWebglError?.(null);
  };

  private onWheel = (e: WheelEvent) => {
    if (this.cameraMode === 'third') {
      e.preventDefault();
      this.thirdPersonDist = THREE.MathUtils.clamp(
        this.thirdPersonDist + e.deltaY * 0.005,
        3.0,
        12.0
      );
    } else if (this.cameraMode === 'orbit') {
      e.preventDefault();
      this.orbitDist = THREE.MathUtils.clamp(
        this.orbitDist + e.deltaY * 0.01,
        5.0,
        28.0
      );
    }
  };

  private bindEvents() {
    const canvas = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('webglcontextlost', this.onWebglContextLost);
    canvas.addEventListener('webglcontextrestored', this.onWebglContextRestored);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private updatePointerNdc(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastTargetBlock() {
    if (this.isPointerLocked() || !this.hasPointerHover) {
      _mouseNdc.set(0, 0);
    } else {
      _mouseNdc.set(this.pointerNdcX, this.pointerNdcY);
    }
    const maxDist = this.cameraMode === 'first' ? 9 : 26;
    this.raycaster.far = maxDist;
    this.raycaster.setFromCamera(_mouseNdc, this.camera);
    return this.world.raycastVoxel(
      this.raycaster.ray.origin,
      this.raycaster.ray.direction,
      maxDist
    );
  }

  private raycastTargetInvention(maxDist: number) {
    const targets = this.inventions.getRaycastTargets();
    if (targets.length === 0) return null;
    if (this.isPointerLocked() || !this.hasPointerHover) {
      _mouseNdc.set(0, 0);
    } else {
      _mouseNdc.set(this.pointerNdcX, this.pointerNdcY);
    }
    this.raycaster.far = maxDist;
    this.raycaster.setFromCamera(_mouseNdc, this.camera);
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;
    const hit = hits[0];
    const id = hit.object?.userData?.inventionId;
    if (typeof id !== 'string') return null;
    return { id, distance: hit.distance, point: hit.point };
  }

  private interactBlock(action: 'mine' | 'place') {
    if (action === 'mine') {
      const invTargets = this.inventions.getRaycastTargets();
      if (invTargets.length > 0) {
        const farLimit = this.cameraMode === 'first' ? 9 : 26;
        const blockHit = this.raycastTargetBlock();
        const invHit = this.raycastTargetInvention(farLimit);
        if (invHit && (!blockHit || invHit.distance <= blockHit.distance + 0.05)) {
          const removed = this.inventions.removeById(invHit.id);
          if (removed) {
            soundEngine.playBreak();
            this.spawnBlockParticles(
              invHit.point.x,
              invHit.point.y,
              invHit.point.z,
              '#facc15',
              12
            );
            this.viewSwingTimer = 0.2;
            return;
          }
        }
      }
    }

    const target = this.raycastTargetBlock();
    if (!target) return;

    const { block, normal } = target;
    if (action === 'mine') {
      const color = BLOCK_CATALOG[block.type].color;
      if (this.world.removeBlock(block.x, block.y, block.z)) {
        this.fluidFlowDist.delete(`${block.x},${block.y},${block.z}`);
        this.enqueueFluidNeighbors(block.x, block.y, block.z);
        this.world.syncMeshes();
        this.redstone.markDirty();
        soundEngine.playBreak();
        this.spawnBlockParticles(block.x, block.y, block.z, color, 10);
        this.viewSwingTimer = 0.2;
      }
    } else {
      // Right-clicking (or Auto-clicking) an interactive invention or Redstone switch uses it directly
      if (this.toolMode === 'auto') {
        const invHit = this.raycastTargetInvention(7.5);
        if (invHit) {
          const invObj = this.inventions.items.find((i) => i.id === invHit.id);
          if (invObj && (invObj.deviceKind !== 'none' || invObj.vehicleType !== 'none')) {
            this.performUseAction();
            return;
          }
        }
      }

      const targetPre = this.raycastTargetBlock();
      if (
        targetPre &&
        this.toolMode === 'auto' &&
        (targetPre.block.type === 'redstone_lever' ||
          targetPre.block.type === 'redstone_button' ||
          targetPre.block.type === 'redstone_repeater' ||
          targetPre.block.type === 'redstone_plate' ||
          targetPre.block.type === 'iron_door')
      ) {
        const msg = this.interactRedstoneWithLabel(
          targetPre.block.x,
          targetPre.block.y,
          targetPre.block.z
        );
        if (msg) {
          this.callbacks.onFeedbackToast?.(msg);
          return;
        }
      }

      const nx = block.x + Math.round(normal.x);
      const ny = block.y + Math.round(normal.y);
      const nz = block.z + Math.round(normal.z);

      const dx = Math.abs(nx - this.playerPos.x);
      const dz = Math.abs(nz - this.playerPos.z);
      const overlapsPlayer =
        BLOCK_CATALOG[this.selectedBlock].solid &&
        dx < 0.72 &&
        dz < 0.72 &&
        ny + 0.5 > this.playerPos.y &&
        ny - 0.5 < this.playerPos.y + 1.75;
      if (overlapsPlayer) return;

      const cdx = Math.abs(nx - this.companion.group.position.x);
      const cdz = Math.abs(nz - this.companion.group.position.z);
      const overlapsCompanion =
        BLOCK_CATALOG[this.selectedBlock].solid &&
        cdx < 0.7 &&
        cdz < 0.7 &&
        ny + 0.5 > this.companion.group.position.y &&
        ny - 0.5 < this.companion.group.position.y + 1.75;
      if (overlapsCompanion) return;

      if (
        this.world.setBlock(
          nx,
          ny,
          nz,
          this.selectedBlock,
          true,
          undefined,
          this.selectedShape,
          this.selectedFacing
        )
      ) {
        if (this.selectedBlock === 'water' || this.selectedBlock === 'lava' || this.selectedBlock === 'acid') {
          this.clearDrainZoneAt(nx, nz);
          this.fluidFlowDist.set(`${nx},${ny},${nz}`, 0);
        }
        this.enqueueFluidNeighbors(nx, ny, nz);
        // Pouring water extinguishes adjacent fire immediately
        if (this.selectedBlock === 'water') {
          const dirs: Array<[number, number, number]> = [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, -1, 0],
            [0, 0, 1],
            [0, 0, -1],
          ];
          for (const [dx, dy, dz] of dirs) {
            if (this.world.getBlock(nx + dx, ny + dy, nz + dz)?.type === 'fire') {
              this.world.removeBlock(nx + dx, ny + dy, nz + dz);
              this.spawnBlockParticles(nx + dx, ny + dy + 0.3, nz + dz, '#cbd5e1', 6);
              soundEngine.playSplash();
            }
          }
        }
        this.world.syncMeshes();
        this.redstone.markDirty();
        soundEngine.playPlace(0.2);
        this.spawnBlockParticles(
          nx,
          ny,
          nz,
          BLOCK_CATALOG[this.selectedBlock].color,
          6
        );
        this.viewSwingTimer = 0.2;
      }
    }
  }

  private collidesAt(px: number, py: number, pz: number): boolean {
    const r = 0.28;
    const h = 1.75;
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minY = Math.round(py + 0.002);
    const maxY = Math.round(py + h - 0.05);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (this.world.isSolidAt(x, y, z)) {
            return true;
          }
        }
      }
    }
    if (
      this.inventions.collidesWithCapsule(
        px,
        py,
        pz,
        r,
        h,
        this.ridingInventionId ?? undefined
      ) ||
      this.contraptions.collidesWithCapsule(
        px,
        py,
        pz,
        r,
        h,
        this.ridingContraptionId ?? undefined
      )
    ) {
      return true;
    }
    return false;
  }

  private findHighestSolidYInFootprint(px: number, minY: number, maxY: number, pz: number): number | null {
    const r = 0.28;
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);
    for (let y = maxY; y >= minY; y--) {
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (this.world.isSolidAt(x, y, z)) {
            return y;
          }
        }
      }
    }
    return null;
  }

  private isInWater(px: number, py: number, pz: number): boolean {
    const ix = Math.round(px);
    const iz = Math.round(pz);
    const feetY = Math.round(py + 0.35);
    const waistY = Math.round(py + 1.0);
    return (
      this.world.getBlock(ix, feetY, iz)?.type === 'water' ||
      this.world.getBlock(ix, waistY, iz)?.type === 'water'
    );
  }

  private pushPlayerSafely(dx: number, dz: number) {
    const nx = THREE.MathUtils.clamp(
      this.playerPos.x + dx,
      WORLD_MIN_XZ - 0.3,
      WORLD_MAX_XZ + 0.3
    );
    if (!this.collidesAt(nx, this.playerPos.y, this.playerPos.z)) {
      this.playerPos.x = nx;
    }
    const nz = THREE.MathUtils.clamp(
      this.playerPos.z + dz,
      WORLD_MIN_XZ - 0.3,
      WORLD_MAX_XZ + 0.3
    );
    if (!this.collidesAt(this.playerPos.x, this.playerPos.y, nz)) {
      this.playerPos.z = nz;
    }
  }

  private resolvePlayerActorCollisions(allowPushActors: boolean) {
    if (this.companion.behaviorMode === 'pilot') return;

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);

    // 1. Player <-> Companion solid capsule collision & physical shoving
    const compPos = this.companion.group.position;
    if (Math.abs(this.playerPos.y - compPos.y) < 1.72) {
      let dx = compPos.x - this.playerPos.x;
      let dz = compPos.z - this.playerPos.z;
      let dist = Math.hypot(dx, dz);
      const minSep = 0.78;
      if (dist < minSep) {
        let nx = dist > 0.001 ? dx / dist : fwdX;
        let nz = dist > 0.001 ? dz / dist : fwdZ;
        if (Math.hypot(nx, nz) < 0.001) {
          nx = 1;
          nz = 0;
        }
        const overlap = minSep - dist;
        if (allowPushActors) {
          this.companion.pushBy(
            nx * Math.max(overlap, 0.03) * 1.12,
            nz * Math.max(overlap, 0.03) * 1.12,
            this.world,
            fwdX,
            fwdZ
          );
          dx = compPos.x - this.playerPos.x;
          dz = compPos.z - this.playerPos.z;
          dist = Math.hypot(dx, dz);
          if (dist > 0.001) {
            nx = dx / dist;
            nz = dz / dist;
          }
        }
        if (dist < minSep) {
          const rem = minSep - dist;
          this.pushPlayerSafely(-nx * rem, -nz * rem);
          const inward = this.playerVel.x * nx + this.playerVel.z * nz;
          if (inward > 0) {
            this.playerVel.x -= nx * inward * 0.85;
            this.playerVel.z -= nz * inward * 0.85;
          }
        }
      }
    }

    // 2. Player <-> WorldBots solid capsule collision & shoving
    const minBotSep = 0.68;
    for (const bot of this.bots.bots) {
      const bPos = bot.group.position;
      if (Math.abs(this.playerPos.y - bPos.y) >= 1.66) continue;
      let dx = bPos.x - this.playerPos.x;
      let dz = bPos.z - this.playerPos.z;
      let dist = Math.hypot(dx, dz);
      if (dist < minBotSep) {
        let nx = dist > 0.001 ? dx / dist : fwdX;
        let nz = dist > 0.001 ? dz / dist : fwdZ;
        if (Math.hypot(nx, nz) < 0.001) {
          nx = 1;
          nz = 0;
        }
        const overlap = minBotSep - dist;
        if (allowPushActors) {
          this.bots.pushBot(
            bot,
            nx * Math.max(overlap, 0.03) * 1.1,
            nz * Math.max(overlap, 0.03) * 1.1,
            this.world
          );
          dx = bPos.x - this.playerPos.x;
          dz = bPos.z - this.playerPos.z;
          dist = Math.hypot(dx, dz);
          if (dist > 0.001) {
            nx = dx / dist;
            nz = dz / dist;
          }
        }
        if (dist < minBotSep) {
          const rem = minBotSep - dist;
          this.pushPlayerSafely(-nx * rem, -nz * rem);
          const inward = this.playerVel.x * nx + this.playerVel.z * nz;
          if (inward > 0) {
            this.playerVel.x -= nx * inward * 0.82;
            this.playerVel.z -= nz * inward * 0.82;
          }
        }
      }
    }
  }

  private updatePlayer(delta: number) {
    const dt = Math.min(delta, 0.05);

    // Smooth look interpolation
    this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 32, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 32, dt);

    _forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    let moveF = this.virtualMoveF;
    let moveR = this.virtualMoveR;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveF -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveR += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveR -= 1;
    moveF = THREE.MathUtils.clamp(moveF, -1, 1);
    moveR = THREE.MathUtils.clamp(moveR, -1, 1);

    const hasJumpKey = this.keys.has('Space') || this.virtualKeys.has('Space');
    const hasShiftKey =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualKeys.has('ShiftLeft');
    const hasBoostKey = this.keys.has('KeyF') || this.virtualKeys.has('KeyF');

    const activeVehicle = this.ridingInventionId
      ? this.inventions.items.find((i) => i.id === this.ridingInventionId)
      : undefined;
    if (this.ridingInventionId && !activeVehicle) {
      this.ridingInventionId = null;
      this.callbacks.onVehicleStateChange?.(null);
    }

    if (activeVehicle) {
      const throttle = moveF;
      const steerInput = -moveR;
      let climbInput = 0;
      if (hasJumpKey) climbInput += 1;
      if (hasShiftKey) climbInput -= 1;
      const boost = hasBoostKey;

      this.inventions.stepVehiclePhysics(
        activeVehicle,
        throttle,
        steerInput,
        climbInput,
        boost,
        dt,
        this.world
      );

      this.playerPos.set(
        activeVehicle.group.position.x,
        activeVehicle.group.position.y + 0.55,
        activeVehicle.group.position.z
      );
      this.playerVel.set(0, 0, 0);
      this.onGround = activeVehicle.grounded;
      this.visualEyeY = THREE.MathUtils.damp(this.visualEyeY, this.playerPos.y + 1.45, 22, dt);

      const absSpeed = Math.abs(activeVehicle.speed);
      const bx = Math.sin(activeVehicle.heading);
      const bz = Math.cos(activeVehicle.heading);
      if ((activeVehicle.vehicleType === 'jet' || activeVehicle.vehicleType === 'plane') && absSpeed > 8 && Math.random() < 0.72) {
        this.spawnBlockParticles(
          activeVehicle.group.position.x + bx * 2.4,
          activeVehicle.group.position.y + 0.85,
          activeVehicle.group.position.z + bz * 2.4,
          activeVehicle.vehicleType === 'jet' ? (boost ? '#38bdf8' : '#fb923c') : '#e2e8f0',
          boost ? 2 : 1,
          0.9,
          0.3,
          0.9,
          0,
          0.45,
          boost ? 0.65 : 0.45
        );
      } else if (activeVehicle.vehicleType === 'boat' && absSpeed > 2.2 && Math.random() < 0.78) {
        this.spawnBlockParticles(
          activeVehicle.group.position.x + bx * 1.9,
          activeVehicle.group.position.y + 0.22,
          activeVehicle.group.position.z + bz * 1.9,
          '#e0f2fe',
          2,
          2.2,
          0.8,
          1.2,
          9,
          0.55,
          0.35
        );
      } else if (activeVehicle.vehicleType === 'helicopter' && !activeVehicle.grounded && Math.random() < 0.5) {
        const surfY = this.world.getSurfaceY(
          Math.round(activeVehicle.group.position.x),
          Math.round(activeVehicle.group.position.z)
        );
        if (activeVehicle.group.position.y - surfY < 6.5) {
          this.spawnBlockParticles(
            activeVehicle.group.position.x + (Math.random() - 0.5) * 1.8,
            surfY + 0.65,
            activeVehicle.group.position.z + (Math.random() - 0.5) * 1.8,
            '#cbd5e1',
            2,
            3.5,
            0.6,
            0.9,
            5,
            0.55,
            0.35
          );
        }
      } else if (
        (activeVehicle.vehicleType === 'car' || activeVehicle.vehicleType === 'bike') &&
        activeVehicle.grounded &&
        absSpeed > 6.5 &&
        Math.random() < (boost ? 0.7 : 0.35)
      ) {
        this.spawnBlockParticles(
          activeVehicle.group.position.x + bx * 1.4,
          activeVehicle.group.position.y + 0.2,
          activeVehicle.group.position.z + bz * 1.4,
          boost ? '#f97316' : '#cbd5e1',
          1,
          1.2,
          0.6,
          0.9,
          4,
          boost ? 0.55 : 0.42,
          0.28
        );
      }

      if (!this.isDraggingLook && !this.isPointerLocked()) {
        // Gently align chase camera behind vehicle heading when steering with keyboard
        this.targetYaw = lerpAngle(this.targetYaw, activeVehicle.heading, dt * 3.4);
      }
      return;
    }

    const activeContraption = this.ridingContraptionId
      ? this.contraptions.items.find((c) => c.id === this.ridingContraptionId)
      : undefined;
    if (this.ridingContraptionId && !activeContraption) {
      this.ridingContraptionId = null;
      this.callbacks.onContraptionStateChange?.(null);
    }
    if (activeContraption) {
      this.contraptions.stepPilotInput(
        activeContraption,
        moveF * (hasBoostKey ? 1.45 : 1),
        -moveR,
        dt,
        this.world
      );
      const deckY =
        this.contraptions.getHighestSurfaceY(
          activeContraption.group.position.x,
          activeContraption.group.position.y - 2,
          activeContraption.group.position.y + 6,
          activeContraption.group.position.z
        ) ?? activeContraption.group.position.y + 0.6;
      this.playerPos.set(
        activeContraption.group.position.x,
        deckY,
        activeContraption.group.position.z
      );
      this.playerVel.set(0, 0, 0);
      this.onGround = true;
      this.visualEyeY = THREE.MathUtils.damp(this.visualEyeY, this.playerPos.y + 1.62, 20, dt);
      if (!this.isDraggingLook && !this.isPointerLocked()) {
        this.targetYaw = lerpAngle(this.targetYaw, activeContraption.heading, dt * 3.0);
      }
      return;
    }

    // Carry player smoothly when standing on a moving bridge, elevator, ship, or train
    const contraptionCarry = this.contraptions.getPassengerDelta(
      this.playerPos.x,
      this.playerPos.y,
      this.playerPos.z
    );
    if (contraptionCarry) {
      this.playerPos.x += contraptionCarry.dx;
      this.playerPos.y += contraptionCarry.dy;
      this.playerPos.z += contraptionCarry.dz;
    }

    const pilotingCompanion = this.companion.behaviorMode === 'pilot';
    if (pilotingCompanion) {
      _rayDir.set(0, 0, 0).addScaledVector(_forward, moveF).addScaledVector(_right, moveR);
      const isSprintingPilot = moveF > 0 && hasShiftKey;
      const pilotSpeed = (isSprintingPilot ? 9.5 : 6.5) * this.settings.speedMultiplier;
      this.companion.pilotMove(
        _rayDir.x,
        _rayDir.z,
        pilotSpeed,
        hasJumpKey,
        dt,
        this.world
      );
      moveF = 0;
      moveR = 0;
    }

    const inWater = !this.flyMode && this.isInWater(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    if (inWater && !this.wasInWater) {
      soundEngine.playSplash();
      this.spawnBlockParticles(this.playerPos.x, this.playerPos.y + 0.8, this.playerPos.z, '#60a5fa', 10);
      this.playerVel.y *= 0.35;
    }

    const isSprinting = !this.flyMode && !inWater && moveF > 0 && hasShiftKey;
    const maxSpeed =
      (this.flyMode ? 13.125 : inWater ? 4.375 : isSprinting ? 10.0 : 7.0) *
      this.settings.speedMultiplier;

    _rayDir.set(0, 0, 0).addScaledVector(_forward, moveF).addScaledVector(_right, moveR);
    if (_rayDir.lengthSq() > 0) {
      _rayDir.normalize();
    }

    const targetVx = _rayDir.x * maxSpeed;
    const targetVz = _rayDir.z * maxSpeed;
    const accelLambda = this.onGround || this.flyMode ? 16 : inWater ? 8 : 7;
    this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, targetVx, accelLambda, dt);
    this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, targetVz, accelLambda, dt);

    // Dynamic FOV widening while sprinting or flying fast
    const flatSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const baseFov = this.settings.fov;
    const targetFov = isSprinting || (this.flyMode && flatSpeed > 7.5) ? baseFov + 6 : baseFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10, dt);
      this.camera.updateProjectionMatrix();
    }

    // Horizontal move with smooth 1-block auto-step up on ground or water surface
    const canAutoStep = this.onGround || inWater;
    const nextX = THREE.MathUtils.clamp(
      this.playerPos.x + this.playerVel.x * dt,
      WORLD_MIN_XZ - 0.3,
      WORLD_MAX_XZ + 0.3
    );
    if (!this.collidesAt(nextX, this.playerPos.y, this.playerPos.z)) {
      this.playerPos.x = nextX;
    } else if (
      canAutoStep &&
      !this.collidesAt(nextX, this.playerPos.y + 1.0, this.playerPos.z)
    ) {
      this.playerPos.x = nextX;
      this.playerPos.y += 1.0;
    } else {
      this.playerVel.x = 0;
    }

    const nextZ = THREE.MathUtils.clamp(
      this.playerPos.z + this.playerVel.z * dt,
      WORLD_MIN_XZ - 0.3,
      WORLD_MAX_XZ + 0.3
    );
    if (!this.collidesAt(this.playerPos.x, this.playerPos.y, nextZ)) {
      this.playerPos.z = nextZ;
    } else if (
      canAutoStep &&
      !this.collidesAt(this.playerPos.x, this.playerPos.y + 1.0, nextZ)
    ) {
      this.playerPos.z = nextZ;
      this.playerPos.y += 1.0;
    } else {
      this.playerVel.z = 0;
    }

    // Resolve solid collisions & physical shoving with Companion + Bots
    this.resolvePlayerActorCollisions(true);

    // Vertical physics (Fly / Swim / Walk-Gravity)
    this.wasOnGround = this.onGround;
    if (this.flyMode) {
      let vy = 0;
      if (!pilotingCompanion) {
        if (hasJumpKey) vy += 7.0;
        if (hasShiftKey) vy -= 7.0;
      }
      this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, vy, 12, dt);
      const nextY = THREE.MathUtils.clamp(
        this.playerPos.y + this.playerVel.y * dt,
        0.5,
        WORLD_MAX_Y + 6
      );
      if (!this.collidesAt(this.playerPos.x, nextY, this.playerPos.z)) {
        this.playerPos.y = nextY;
      }
      this.onGround = false;
      this.airFallPeakY = this.playerPos.y;
    } else if (inWater) {
      if (!pilotingCompanion && hasJumpKey) {
        this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, 4.4, 10, dt);
      } else if (!pilotingCompanion && hasShiftKey) {
        this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, -3.4, 8, dt);
      } else {
        // Gentle water buoyancy + reduced sink rate
        const submergedDeep =
          this.world.getBlock(Math.round(this.playerPos.x), Math.round(this.playerPos.y + 1.25), Math.round(this.playerPos.z))
            ?.type === 'water';
        const targetFloatVy = submergedDeep ? 1.15 : -0.45;
        this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, targetFloatVy, 5, dt);
      }
      const nextY = this.playerPos.y + this.playerVel.y * dt;
      if (this.collidesAt(this.playerPos.x, nextY, this.playerPos.z)) {
        if (this.playerVel.y < 0) {
          const hitTop = this.findHighestSolidYInFootprint(
            this.playerPos.x,
            Math.round(nextY + 0.002),
            Math.round(this.playerPos.y + 0.2),
            this.playerPos.z
          );
          const invTop = this.inventions.getHighestSurfaceY(
            this.playerPos.x,
            nextY,
            this.playerPos.y + 0.25,
            this.playerPos.z
          );
          const ctrTop = this.contraptions.getHighestSurfaceY(
            this.playerPos.x,
            nextY,
            this.playerPos.y + 0.25,
            this.playerPos.z
          );
          const landY = Math.max(
            hitTop !== null ? hitTop + 0.5 : -Infinity,
            invTop ?? -Infinity,
            ctrTop ?? -Infinity
          );
          if (Number.isFinite(landY)) {
            this.playerPos.y = landY;
          }
          this.onGround = true;
        }
        this.playerVel.y = 0;
      } else {
        this.playerPos.y = Math.max(0.5, nextY);
        this.onGround = false;
      }
      this.airFallPeakY = this.playerPos.y;
    } else {
      if (!pilotingCompanion && hasJumpKey && this.onGround) {
        this.playerVel.y = 7.6;
        this.onGround = false;
      }
      if (!this.onGround) {
        this.airFallPeakY = Math.max(this.airFallPeakY, this.playerPos.y);
      }
      this.playerVel.y -= 21 * dt;
      const nextY = this.playerPos.y + this.playerVel.y * dt;

      if (this.collidesAt(this.playerPos.x, nextY, this.playerPos.z)) {
        if (this.playerVel.y < 0) {
          const hitTop = this.findHighestSolidYInFootprint(
            this.playerPos.x,
            Math.round(nextY + 0.002),
            Math.round(this.playerPos.y + 0.2),
            this.playerPos.z
          );
          const invTop = this.inventions.getHighestSurfaceY(
            this.playerPos.x,
            nextY,
            this.playerPos.y + 0.25,
            this.playerPos.z
          );
          const ctrTop = this.contraptions.getHighestSurfaceY(
            this.playerPos.x,
            nextY,
            this.playerPos.y + 0.25,
            this.playerPos.z
          );
          const landY = Math.max(
            hitTop !== null ? hitTop + 0.5 : -Infinity,
            invTop ?? -Infinity,
            ctrTop ?? -Infinity
          );
          if (Number.isFinite(landY)) {
            this.playerPos.y = landY;
          } else {
            const footBlockY = Math.round(nextY - 0.5);
            this.playerPos.y = footBlockY + 0.5;
          }
          this.onGround = true;
          const fallDist = this.airFallPeakY - this.playerPos.y;
          if (!this.wasOnGround && fallDist > 2.8) {
            soundEngine.playThud(Math.min(1, fallDist / 10));
            this.visualEyeY -= Math.min(0.24, fallDist * 0.025);
            this.spawnBlockParticles(this.playerPos.x, this.playerPos.y + 0.1, this.playerPos.z, '#cbd5e1', 6);
          }
          this.airFallPeakY = this.playerPos.y;
        }
        this.playerVel.y = 0;
      } else {
        this.playerPos.y = Math.max(0.5, nextY);
        this.onGround = false;
      }
    }

    // Spring Pad bounce, Fan Rotor updraft levitation, and Lava/Acid hazard chemistry
    this.springBounceCooldown = Math.max(0, this.springBounceCooldown - dt);
    this.hazardToastCooldown = Math.max(0, this.hazardToastCooldown - dt);
    if (!this.flyMode && !pilotingCompanion) {
      const ix = Math.round(this.playerPos.x);
      const iyFoot = Math.round(this.playerPos.y - 0.55);
      const iz = Math.round(this.playerPos.z);
      const footBlk = this.world.getBlock(ix, iyFoot, iz);
      if (footBlk?.type === 'spring_pad' && this.springBounceCooldown <= 0) {
        const powered = Boolean(footBlk.powered);
        this.playerVel.y = powered ? 21.5 : 14.5;
        this.onGround = false;
        this.springBounceCooldown = 0.25;
        this.airFallPeakY = this.playerPos.y + 10;
        soundEngine.playPlace(0.32);
        this.spawnBlockParticles(ix, iyFoot + 0.65, iz, '#38bdf8', 10);
      } else {
        // Fan rotor updraft wind column
        for (let dy = 0; dy <= 14; dy++) {
          const checkY = Math.round(this.playerPos.y) - dy;
          if (checkY < 1) break;
          const b = this.world.getBlock(ix, checkY, iz);
          if (!b) continue;
          if (b.type === 'fan_rotor') {
            const powered = Boolean(b.powered);
            const maxWindH = powered ? 14 : 7;
            if (dy <= maxWindH) {
              this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, hasShiftKey ? -1.5 : 8.5, 8, dt);
              this.onGround = false;
            }
            break;
          }
          if (BLOCK_CATALOG[b.type].solid) break;
        }
      }

      const bodyBlk =
        this.world.getBlock(ix, Math.round(this.playerPos.y + 0.2), iz) ??
        this.world.getBlock(ix, Math.round(this.playerPos.y + 0.9), iz);
      if (bodyBlk && (bodyBlk.type === 'lava' || bodyBlk.type === 'acid')) {
        this.playerVel.y = Math.max(this.playerVel.y, 4.5);
        this.onGround = false;
        if (Math.random() < 0.35) {
          this.spawnBlockParticles(
            this.playerPos.x,
            this.playerPos.y + 0.4,
            this.playerPos.z,
            bodyBlk.type === 'lava' ? '#f97316' : '#a3e635',
            3
          );
        }
        if (this.hazardToastCooldown <= 0) {
          this.hazardToastCooldown = 2.6;
          soundEngine.playSplash();
          this.callbacks.onFeedbackToast?.(
            bodyBlk.type === 'lava' ? 'Hot Molten Lava!' : 'Corrosive Acid Pool!'
          );
        }
      }
    }

    this.wasInWater = inWater;
    if ((this.onGround || inWater) && flatSpeed > 0.6) {
      this.walkBobPhase += dt * (isSprinting ? 13 : inWater ? 6.5 : 9.5);
      if (flatSpeed > 1.2) {
        const halfCycle = Math.floor(this.walkBobPhase / Math.PI);
        if (halfCycle !== this.lastFootstepHalfCycle) {
          this.lastFootstepHalfCycle = halfCycle;
          soundEngine.playFootstep(this.getFootSurfaceType(inWater), isSprinting);
        }
      }
    }
  }

  private getFootSurfaceType(inWater: boolean): SurfaceSoundType {
    if (inWater) return 'water';
    const bx = Math.round(this.playerPos.x);
    const by = Math.round(this.playerPos.y - 0.55);
    const bz = Math.round(this.playerPos.z);
    const blk = this.world.getBlock(bx, by, bz);
    if (!blk) return 'grass';
    const t = blk.type;
    if (t === 'water') return 'water';
    if (t === 'sand') return 'sand';
    if (t === 'oak_planks' || t === 'oak_log' || t === 'birch_planks' || t === 'dark_oak') {
      return 'wood';
    }
    if (
      t === 'stone' ||
      t === 'cobblestone' ||
      t === 'marble' ||
      t === 'slate' ||
      t === 'brick' ||
      t === 'mossy_stone' ||
      t === 'quartz_tile' ||
      t === 'iron' ||
      t === 'obsidian' ||
      t.includes('concrete') ||
      t.includes('ceramic')
    ) {
      return 'stone';
    }
    return 'grass';
  }

  private syncCamera(dt: number, bobEnabled = true) {
    const flatSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const bobAmp =
      this.cameraMode === 'first' && this.onGround && flatSpeed > 0.6 && bobEnabled
        ? 0.045
        : 0;
    const bobY = Math.sin(this.walkBobPhase * 2) * bobAmp;
    const targetEyeY = this.playerPos.y + 1.62 + bobY;

    this.visualEyeY = THREE.MathUtils.damp(this.visualEyeY, targetEyeY, 22, dt);

    // Sync 3D player avatar transform & limb animation
    this.playerAvatar.visible = this.cameraMode !== 'first' && !this.ridingInventionId;
    this.viewmodelGroup.visible = this.cameraMode === 'first' && !this.ridingInventionId;
    this.playerAvatar.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    this.playerAvatar.rotation.y = this.yaw;
    this.playerHead.rotation.x = THREE.MathUtils.clamp(this.pitch * 0.6, -0.5, 0.5);

    if (this.viewSwingTimer > 0) {
      this.viewSwingTimer = Math.max(0, this.viewSwingTimer - dt);
    }
    const swingFrac =
      this.viewSwingTimer > 0 ? Math.sin((this.viewSwingTimer / 0.2) * Math.PI) : 0;

    const moving = flatSpeed > 0.5;
    const legSwing = moving ? Math.sin(this.walkBobPhase) * 0.62 : 0;
    this.playerLeftLeg.rotation.x = THREE.MathUtils.damp(
      this.playerLeftLeg.rotation.x,
      legSwing,
      16,
      dt
    );
    this.playerRightLeg.rotation.x = THREE.MathUtils.damp(
      this.playerRightLeg.rotation.x,
      -legSwing,
      16,
      dt
    );
    this.playerLeftArm.rotation.x = THREE.MathUtils.damp(
      this.playerLeftArm.rotation.x,
      -legSwing * 0.7,
      16,
      dt
    );
    this.playerRightArm.rotation.x = THREE.MathUtils.damp(
      this.playerRightArm.rotation.x,
      swingFrac > 0 ? -0.9 - swingFrac * 0.9 : legSwing * 0.7,
      18,
      dt
    );

    if (this.cameraShakeIntensity > 0.002) {
      this.cameraShakeIntensity = Math.max(0, this.cameraShakeIntensity - dt * 2.5);
    } else {
      this.cameraShakeIntensity = 0;
    }
    const shakePow = this.cameraShakeIntensity * this.cameraShakeIntensity;
    const shakeX = (Math.random() - 0.5) * shakePow * 0.42;
    const shakeY = (Math.random() - 0.5) * shakePow * 0.42;
    const shakeZ = (Math.random() - 0.5) * shakePow * 0.42;
    const shakeYaw = (Math.random() - 0.5) * shakePow * 0.045;
    const shakePitch = (Math.random() - 0.5) * shakePow * 0.045;

    if (this.cameraMode === 'first') {
      this.camera.position.set(
        this.playerPos.x + shakeX,
        this.visualEyeY + shakeY,
        this.playerPos.z + shakeZ
      );
      this.camera.rotation.y = this.yaw + shakeYaw;
      this.camera.rotation.x = this.pitch + shakePitch;

      const vmSwayX = Math.cos(this.walkBobPhase) * bobAmp * 0.35;
      const vmSwayY = Math.abs(Math.sin(this.walkBobPhase)) * bobAmp * 0.45;
      this.viewmodelGroup.position.set(
        0.36 + vmSwayX - swingFrac * 0.14,
        -0.31 - vmSwayY - swingFrac * 0.09,
        -0.52 - swingFrac * 0.14
      );
      this.viewmodelGroup.rotation.set(
        -swingFrac * 0.75,
        swingFrac * 0.35,
        swingFrac * 0.2
      );
    } else {
      const ridingVehicle = this.ridingInventionId
        ? this.inventions.items.find((i) => i.id === this.ridingInventionId)
        : undefined;
      const baseTargetDist =
        this.cameraMode === 'third' ? this.thirdPersonDist : this.orbitDist;
      const targetDist = ridingVehicle
        ? Math.max(baseTargetDist, ridingVehicle.footprintRadius + 3.4)
        : baseTargetDist;
      this.smoothCamDist = THREE.MathUtils.damp(this.smoothCamDist, targetDist, 14, dt);

      const usePitch =
        this.cameraMode === 'orbit'
          ? THREE.MathUtils.clamp(this.pitch, -1.35, -0.15)
          : this.pitch;

      const cosP = Math.cos(usePitch);
      const backX = Math.sin(this.yaw) * cosP;
      const backY = -Math.sin(usePitch);
      const backZ = Math.cos(this.yaw) * cosP;

      const focusX =
        this.companion.behaviorMode === 'pilot'
          ? this.companion.group.position.x
          : this.playerPos.x;
      const focusY =
        this.companion.behaviorMode === 'pilot'
          ? this.companion.group.position.y + 1.55
          : this.visualEyeY;
      const focusZ =
        this.companion.behaviorMode === 'pilot'
          ? this.companion.group.position.z
          : this.playerPos.z;

      let actualDist = this.smoothCamDist;
      if (this.cameraMode === 'third') {
        // Pull camera forward if terrain/blocks sit behind target
        for (let step = 0.6; step <= this.smoothCamDist; step += 0.45) {
          const cx = focusX + backX * step;
          const cy = focusY + backY * step;
          const cz = focusZ + backZ * step;
          if (this.world.isSolidAt(Math.round(cx), Math.round(cy), Math.round(cz))) {
            actualDist = Math.max(1.2, step - 0.5);
            break;
          }
        }
      }

      const camX = focusX + backX * actualDist + shakeX;
      const camY = Math.max(1.2, focusY + backY * actualDist + shakeY);
      const camZ = focusZ + backZ * actualDist + shakeZ;

      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(focusX + shakeYaw * 3, focusY - 0.15 + shakePitch * 3, focusZ);
    }
  }

  private updateCompanionLabel() {
    const el = this.companionLabelEl;
    if (!el) return;

    _projVec.set(
      this.companion.group.position.x,
      this.companion.group.position.y + 2.34,
      this.companion.group.position.z
    );
    _rayOrigin.copy(this.camera.position);
    const dist = _rayOrigin.distanceTo(_projVec);
    _projVec.project(this.camera);

    if (_projVec.z > 1 || dist > 38) {
      el.style.opacity = '0';
      return;
    }

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const sx = ((_projVec.x + 1) / 2) * w;
    const sy = ((-_projVec.y + 1) / 2) * h;

    el.style.opacity = '1';
    el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private initBackgroundWorker() {
    if (typeof Worker !== 'undefined') {
      try {
        const code = `
          let timer = null;
          self.onmessage = (e) => {
            if (e.data === 'start') {
              if (!timer) timer = setInterval(() => self.postMessage('tick'), 50);
            } else if (e.data === 'stop') {
              if (timer) { clearInterval(timer); timer = null; }
            }
          };
        `;
        const blob = new Blob([code], { type: 'application/javascript' });
        this.bgWorkerUrl = URL.createObjectURL(blob);
        this.bgWorker = new Worker(this.bgWorkerUrl);
        this.bgWorker.onmessage = () => this.onBackgroundWorkerTick();
        return;
      } catch {
        this.bgWorker = null;
      }
    }
  }

  private onBackgroundWorkerTick = () => {
    if (this.disposed || !document.hidden) return;
    const now = performance.now();
    const rawDt = this.lastBgTickMs > 0 ? (now - this.lastBgTickMs) / 1000 : 0.05;
    this.lastBgTickMs = now;
    const clamped = Math.min(Math.max(rawDt, 0.01), 0.12);
    const steps = clamped > 0.055 ? 2 : 1;
    const subDt = clamped / steps;
    for (let i = 0; i < steps; i++) {
      this.totalSimElapsed += subDt;
      this.stepSimulation(subDt, this.totalSimElapsed, false);
    }
  };

  private onVisibilityChange = () => {
    if (this.disposed) return;
    if (document.hidden) {
      this.lastBgTickMs = performance.now();
      if (this.bgWorker) {
        this.bgWorker.postMessage('start');
      } else {
        window.clearInterval(this.bgFallbackTimer);
        this.bgFallbackTimer = window.setInterval(() => this.onBackgroundWorkerTick(), 50);
      }
    } else {
      if (this.bgWorker) {
        this.bgWorker.postMessage('stop');
      }
      if (this.bgFallbackTimer) {
        window.clearInterval(this.bgFallbackTimer);
        this.bgFallbackTimer = 0;
      }
      // Flush accumulated sleep delta so first visible frame isn't skewed
      this.clock.getDelta();
    }
  };

  private stepSimulation(dt: number, elapsed: number, renderScene: boolean) {
    this.materialSet.waterTimeUniform.value = elapsed;
    this.horizonWaterTimeUniform.value = elapsed;
    this.contraptions.update(dt, elapsed, this.world, this.ridingContraptionId);
    this.updatePlayer(dt);
    const compCarry = this.contraptions.getPassengerDelta(
      this.companion.group.position.x,
      this.companion.group.position.y,
      this.companion.group.position.z
    );
    if (compCarry) {
      this.companion.group.position.x += compCarry.dx;
      this.companion.group.position.y += compCarry.dy;
      this.companion.group.position.z += compCarry.dz;
    }
    this.companion.update(dt, this.world, this.playerPos, elapsed);
    this.inventions.update(dt, elapsed, this.ridingInventionId);
    this.bots.update(dt, this.world, this.playerPos, elapsed, this.companion.group.position);
    this.creatures.update(
      dt,
      this.world,
      this.playerPos,
      this.companion.group.position,
      {
        timeOfDay: this.timeOfDay,
        weather: this.weatherMode,
        radiationZones: this.activeRadiationZones,
        activeFuses: this.activeTntFuses,
      },
      (vx, vy, vz, vColor, vHabitat, trailOnly) => {
        if (trailOnly) {
          this.spawnBlockParticles(vx, vy, vz, '#475569', 1, 1.4, 0.4, 0.8, 3, 0.75, 0.32);
        } else {
          this.spawnBlockParticles(vx, vy, vz, vColor, 12, 6.2, 1.8, 4.5, 10, 1.0, 0.5);
          this.spawnBlockParticles(
            vx,
            vy + 0.2,
            vz,
            vHabitat === 'water' ? '#38bdf8' : '#f97316',
            6,
            4.5,
            1.4,
            3.2,
            8,
            0.85,
            0.4
          );
        }
      }
    );
    if (!this.ridingInventionId && !this.ridingContraptionId) {
      this.resolvePlayerActorCollisions(false);
    }
    this.actorPositionsScratch.length = 0;
    this.actorPositionsScratch.push(this.playerPos, this.companion.group.position);
    for (const bot of this.bots.bots) {
      this.actorPositionsScratch.push(bot.group.position);
    }
    this.activeGeneratorCoordsScratch.length = 0;
    for (const inv of this.inventions.items) {
      if (
        inv.machineActive &&
        (inv.machineKind === 'generator' || inv.machineKind === 'turbine')
      ) {
        this.activeGeneratorCoordsScratch.push({
          x: inv.group.position.x,
          y: inv.group.position.y + 1,
          z: inv.group.position.z,
        });
      }
    }
    this.redstone.update(
      dt,
      this.world,
      this.actorPositionsScratch,
      (x, y, z, color) => {
        this.spawnBlockParticles(x, y, z, color, 5);
      },
      (kind, x, y, z) => {
        const msg = this.handleTechTrigger(kind, x, y, z);
        if (msg) this.callbacks.onFeedbackToast?.(msg);
      },
      this.weatherMode !== 'clear',
      this.activeGeneratorCoordsScratch
    );
    this.stepFluidAndChemistry(dt);
    this.updateTechSystems(dt);
    this.updateVehicleTargeting();
    if (renderScene) {
      this.syncSunShadowPosition();
      this.updateDynamicLights(dt);
    }
    this.syncCamera(dt, this.settings.headBob);
    this.updateParticles(dt);

    // Gentle cloud drift across expanded horizon
    this.cloudsGroup.children.forEach((c, idx) => {
      c.position.x += dt * (0.25 + idx * 0.04);
      if (c.position.x > 210) c.position.x = -210;
    });

    if (!renderScene) return;

    const camSubmergedNow =
      this.world.getBlock(
        Math.round(this.camera.position.x),
        Math.round(this.camera.position.y),
        Math.round(this.camera.position.z)
      )?.type === 'water';
    if (camSubmergedNow !== this.isCameraSubmerged) {
      this.isCameraSubmerged = camSubmergedNow;
      this.applyEnvironmentMood();
    }
    if (camSubmergedNow && Math.random() < 0.35) {
      this.spawnBlockParticles(
        this.playerPos.x + (Math.random() - 0.5) * 1.6,
        this.playerPos.y + 0.6 + Math.random() * 0.9,
        this.playerPos.z + (Math.random() - 0.5) * 1.6,
        '#bae6fd',
        1,
        0.5,
        1.8,
        0.6,
        -1.2,
        0.75,
        0.24
      );
    }

    const headBlock = this.world.getBlock(
      Math.round(this.playerPos.x),
      Math.round(this.playerPos.y + 1.45),
      Math.round(this.playerPos.z)
    );
    soundEngine.setEnvironment({
      timeOfDay: this.timeOfDay,
      weather: this.weatherMode,
      underwater: headBlock?.type === 'water',
      underground: this.playerPos.y < 26,
    });

    // Subtle lantern warmth flicker
    if (this.timeOfDay !== 'day') {
      this.hearthLight.intensity =
        (this.timeOfDay === 'night' ? 5.2 : 3.0) + Math.sin(elapsed * 7.5) * 0.35;
    }

    // Update target block wireframe highlight & placement ghost
    const ridingAnything = Boolean(this.ridingInventionId || this.ridingContraptionId);
    const target = ridingAnything ? null : this.raycastTargetBlock();
    const invHit = ridingAnything
      ? null
      : this.raycastTargetInvention(this.cameraMode === 'first' ? 9 : 26);
    if (target) {
      this.highlightBox.position.set(target.block.x, target.block.y, target.block.z);
      this.highlightBox.visible = true;
      if (this.toolMode === 'place' || (this.toolMode === 'pick' && Boolean(this.playerCarriedItem))) {
        this.placeGhostBox.position.set(
          target.block.x + Math.round(target.normal.x),
          target.block.y + Math.round(target.normal.y),
          target.block.z + Math.round(target.normal.z)
        );
        this.placeGhostBox.visible = true;
      } else {
        this.placeGhostBox.visible = false;
      }
    } else {
      this.highlightBox.visible = false;
      this.placeGhostBox.visible = false;
    }

    if (this.ridingInventionId && elapsed - this.lastVehicleEmit > 0.08) {
      this.lastVehicleEmit = elapsed;
      const activeVeh = this.inventions.items.find((i) => i.id === this.ridingInventionId);
      if (activeVeh && activeVeh.vehicleType !== 'none') {
        const groundBelow = this.world.getSurfaceY(activeVeh.x, activeVeh.z);
        this.callbacks.onVehicleStateChange?.({
          id: activeVeh.id,
          name: activeVeh.name,
          type: activeVeh.vehicleType,
          speedKmh: Math.round(Math.abs(activeVeh.speed) * 3.6),
          altitude: Math.max(0, Math.round(activeVeh.group.position.y - groundBelow)),
          lockedTarget: this.lockedTargetLabel,
          flaresReady: this.flareCooldown <= 0.05,
        });
      }
    }

    if (elapsed - this.lastContraptionEmit > 0.14) {
      this.lastContraptionEmit = elapsed;
      const activeCtr =
        (this.ridingContraptionId
          ? this.contraptions.items.find((c) => c.id === this.ridingContraptionId)
          : undefined) ??
        this.contraptions.findNearestWithin(
          this.playerPos.x,
          this.playerPos.y,
          this.playerPos.z,
          8.5
        );
      if (activeCtr) {
        this.callbacks.onContraptionStateChange?.({
          id: activeCtr.id,
          name: activeCtr.name,
          kind: activeCtr.kind,
          floor: activeCtr.currentFloor + 1,
          totalFloors: activeCtr.floorHeights.length,
          extended: activeCtr.targetProgress > 0.5,
          speedKmh: Math.round(Math.abs(activeCtr.speed) * 3.6),
          piloting: this.ridingContraptionId === activeCtr.id,
        });
      } else {
        this.callbacks.onContraptionStateChange?.(null);
      }
    }

    let nextHint: string | null = null;
    if (this.ridingInventionId) {
      const veh = this.inventions.items.find((i) => i.id === this.ridingInventionId);
      if (veh) {
        const isAir =
          veh.vehicleType === 'plane' ||
          veh.vehicleType === 'jet' ||
          veh.vehicleType === 'helicopter';
        nextHint = isAir
          ? `[E] Exit ${veh.name} · L-Click Cannon · R-Click Missile · G Flares · F Boost`
          : `[E] Exit ${veh.name} · L-Click Cannon · R-Click Missile · W/S Drive · F Boost`;
      }
    } else if (this.ridingContraptionId) {
      const ctr = this.contraptions.items.find((c) => c.id === this.ridingContraptionId);
      if (ctr) {
        nextHint = `[E] Exit ${ctr.name} · W/S Throttle · A/D Steer · F Boost`;
      }
    } else if (this.companion.behaviorMode === 'pilot' && this.companion.carriedItem) {
      nextHint = `Companion holding ${this.companion.getCarriedLabel()} · [G] / Click to Drop`;
    } else if (this.playerCarriedItem) {
      nextHint = `Carrying ${this.getPlayerCarriedLabel()} · [G] / Click to Drop`;
    } else if (invHit && (!target || invHit.distance <= 8.5)) {
      const invObj = this.inventions.items.find((i) => i.id === invHit.id);
      if (invObj) {
        if (invObj.deviceKind !== 'none') {
          nextHint =
            invObj.machineKind === 'arcade'
              ? `[E] Play Arcade Games (${invObj.name}) · [G] Pick Up`
              : `[E] Open ${invObj.name} · [G] Pick Up`;
        } else if (invObj.machineKind !== 'none') {
          nextHint = `[E] ${invObj.machineActive ? 'Stop' : 'Start'} ${invObj.name} · [G] Pick Up`;
        } else if (invObj.vehicleType !== 'none') {
          const verb =
            invObj.vehicleType === 'plane' ||
            invObj.vehicleType === 'jet' ||
            invObj.vehicleType === 'helicopter'
              ? 'Fly'
              : invObj.vehicleType === 'boat'
              ? 'Sail'
              : invObj.vehicleType === 'bike'
              ? 'Ride'
              : 'Drive';
          nextHint = `[E] ${verb} ${invObj.name} · [G] Pick Up`;
        } else {
          nextHint = `${invObj.name} · Press [G] or Pick to carry`;
        }
      }
    } else if (target) {
      const rHint = this.redstone.getInteractHint(target.block);
      if (rHint) {
        nextHint = `[E] ${rHint}`;
      }
    }

    if (!nextHint && !ridingAnything) {
      const prox = this.findNearestProximityInteractable();
      if (prox) {
        nextHint = `[E] ${prox.hint}`;
      } else if (target && this.toolMode === 'pick') {
        nextHint = `[G] Pick up ${BLOCK_CATALOG[target.block.type].label}`;
      }
    }

    if (nextHint !== this.lastTargetHint) {
      this.lastTargetHint = nextHint;
      this.callbacks.onTargetHintChange?.(nextHint);
    }

    this.updateCompanionLabel();

    if (elapsed - this.lastCoordsEmit > 0.12) {
      this.lastCoordsEmit = elapsed;
      const rx = Math.round(this.playerPos.x);
      const ry = Math.round(this.playerPos.y);
      const rz = Math.round(this.playerPos.z);
      const dx = -Math.sin(this.yaw);
      const dz = -Math.cos(this.yaw);
      const facing = this.getCardinalLabel(dx, dz);
      const cKey = `${rx},${ry},${rz},${facing}`;
      if (cKey !== this.lastCoordsKey) {
        this.lastCoordsKey = cKey;
        this.callbacks.onCoordsChange?.({ x: rx, y: ry, z: rz, facing });
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  private tick = () => {
    if (this.disposed) return;

    const delta = this.clock.getDelta();
    const dt = Math.min(delta, 0.05);
    this.totalSimElapsed += dt;

    if (!document.hidden && delta > 0 && delta < 0.25) {
      this.avgFrameMs = this.avgFrameMs * 0.9 + delta * 1000 * 0.1;
      this.perfCheckAccum += dt;
      if (this.perfCheckAccum >= 1.8) {
        this.perfCheckAccum = 0;
        if (this.avgFrameMs > 34 && this.currentPixelRatio > 0.78) {
          this.currentPixelRatio = Math.max(0.75, +(this.currentPixelRatio - 0.15).toFixed(2));
          this.renderer.setPixelRatio(this.currentPixelRatio);
        } else if (
          this.avgFrameMs < 15 &&
          this.currentPixelRatio < this.basePixelRatio - 0.05
        ) {
          this.currentPixelRatio = Math.min(
            this.basePixelRatio,
            +(this.currentPixelRatio + 0.1).toFixed(2)
          );
          this.renderer.setPixelRatio(this.currentPixelRatio);
        }
      }
    }

    try {
      this.stepSimulation(dt, this.totalSimElapsed, !document.hidden);
    } catch (err) {
      console.error('Frame step error:', err);
    }

    if (this.isSoftwareGl && typeof navigator !== 'undefined' && navigator.webdriver) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.bgFallbackTimer) {
      window.clearInterval(this.bgFallbackTimer);
      this.bgFallbackTimer = 0;
    }
    if (this.bgWorker) {
      this.bgWorker.terminate();
      this.bgWorker = null;
    }
    if (this.bgWorkerUrl) {
      URL.revokeObjectURL(this.bgWorkerUrl);
      this.bgWorkerUrl = null;
    }

    const canvas = this.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    canvas.removeEventListener('webglcontextlost', this.onWebglContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onWebglContextRestored);

    this.companion.dispose();
    this.clearActiveTechEntities();
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.inventions.dispose();
    this.contraptions.dispose();
    this.bots.dispose();
    this.creatures.dispose();
    this.world.dispose();
    this.horizonMesh.geometry.dispose();
    (this.horizonMesh.material as THREE.Material).dispose();
    this.materialSet.dispose();
    this.scene.environment?.dispose();
    const disposeGroup = (grp: THREE.Object3D) => {
      grp.traverse((obj) => {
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
    };
    disposeGroup(this.cloudsGroup);
    disposeGroup(this.playerAvatar);
    disposeGroup(this.viewmodelGroup);
    this.highlightBox.geometry.dispose();
    (this.highlightBox.material as THREE.Material).dispose();
    this.placeGhostBox.geometry.dispose();
    (this.placeGhostBox.material as THREE.Material).dispose();
    this.starsPoints.geometry.dispose();
    this.starsMat.dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.moonDisc.geometry.dispose();
    (this.moonDisc.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.carriedInvPreviewMat.dispose();
    this.companionEyeTarget.dispose();
    soundEngine.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}

function lerpAngle(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, Math.max(0, t));
}
