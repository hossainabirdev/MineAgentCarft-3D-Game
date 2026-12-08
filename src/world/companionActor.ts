import * as THREE from 'three';
import {
  BLOCK_CATALOG,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type CarriedItem,
  type CompanionAction,
  type CompanionBehaviorMode,
  type GestureType,
  type TaskExecutionReport,
  type WeatherMode,
} from '../types/game';
import { soundEngine } from './sound';
import { type UndoRecord, type VoxelWorld } from './voxelWorld';

type QueuedStep =
  | { kind: 'move'; x: number; y?: number; z: number }
  | {
      kind: 'place';
      x: number;
      y: number;
      z: number;
      type: BlockType;
      shape?: BlockShape;
      facing?: BlockFacing;
    }
  | { kind: 'remove'; x: number; y: number; z: number }
  | { kind: 'use_switch'; x: number; y: number; z: number; description?: string }
  | { kind: 'use_device'; action: Extract<CompanionAction, { kind: 'use_device' }> }
  | { kind: 'pick_up'; x: number; y: number; z: number; description?: string }
  | {
      kind: 'drop_item';
      x: number;
      y: number;
      z: number;
      facing?: BlockFacing;
      description?: string;
    }
  | { kind: 'spawn_invention'; action: Extract<CompanionAction, { kind: 'spawn_invention' }> }
  | { kind: 'create_contraption'; action: Extract<CompanionAction, { kind: 'create_contraption' }> }
  | { kind: 'control_contraption'; action: Extract<CompanionAction, { kind: 'control_contraption' }> }
  | { kind: 'spawn_bot'; action: Extract<CompanionAction, { kind: 'spawn_bot' }> }
  | { kind: 'command_bots'; action: Extract<CompanionAction, { kind: 'command_bots' }> }
  | { kind: 'spawn_creature'; action: Extract<CompanionAction, { kind: 'spawn_creature' }> }
  | { kind: 'command_creatures'; action: Extract<CompanionAction, { kind: 'command_creatures' }> }
  | { kind: 'set_weather'; weather: WeatherMode; extinguishFires?: boolean; reason?: string }
  | { kind: 'clear_elements'; action: Extract<CompanionAction, { kind: 'clear_elements' }> }
  | {
      kind: 'clear_fluid_box';
      x1: number;
      y1: number;
      z1: number;
      x2: number;
      y2: number;
      z2: number;
      onlyTypes?: BlockType[];
      description?: string;
    }
  | { kind: 'detonate'; action: Extract<CompanionAction, { kind: 'detonate' }> }
  | { kind: 'gesture'; gesture: GestureType; targetX?: number; targetZ?: number }
  | { kind: 'look_at_player' };

function makeFaceTexture(
  maxAnisotropy: number,
  blinking: boolean
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = canvas2d(c);

  // Warm stylized voxel skin
  ctx.fillStyle = '#e7bfa0';
  ctx.fillRect(0, 0, 16, 16);
  // Subtle cheek warmth
  ctx.fillStyle = '#dfa886';
  ctx.fillRect(2, 10, 2, 1);
  ctx.fillRect(12, 10, 2, 1);

  // Dark slate hair / hood fringe
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 16, 4);
  ctx.fillRect(0, 4, 2, 3);
  ctx.fillRect(14, 4, 2, 3);

  // Sleek cyan visor trim
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 3, 16, 1);

  if (blinking) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(3, 8, 3, 1);
    ctx.fillRect(10, 8, 3, 1);
  } else {
    // Expressive eyes
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(3, 7, 3, 2);
    ctx.fillRect(10, 7, 3, 2);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(4, 7, 2, 2);
    ctx.fillRect(10, 7, 2, 2);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(5, 7, 1, 1);
    ctx.fillRect(11, 7, 1, 1);
    // Eyebrows
    ctx.fillStyle = '#334155';
    ctx.fillRect(3, 6, 3, 1);
    ctx.fillRect(10, 6, 3, 1);
  }

  // Friendly smile
  ctx.fillStyle = '#9c664d';
  ctx.fillRect(6, 12, 4, 1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function makeHeadSideTexture(maxAnisotropy: number, flip = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = canvas2d(c);

  ctx.fillStyle = '#e7bfa0';
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 16, 6);
  ctx.fillRect(flip ? 6 : 0, 6, 10, 5);
  // Headset earcup
  ctx.fillStyle = '#334155';
  ctx.fillRect(6, 6, 4, 5);
  ctx.fillStyle = '#34d399';
  ctx.fillRect(7, 7, 2, 3);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function makeTunicTexture(maxAnisotropy: number, back = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = canvas2d(c);

  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 16, 16);
  // Subtle jacket seam shading
  ctx.fillStyle = '#1e40af';
  ctx.fillRect(0, 0, 1, 16);
  ctx.fillRect(15, 0, 1, 16);

  if (!back) {
    // Collar & zipper trim
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(5, 0, 6, 3);
    ctx.fillStyle = '#60a5fa';
    ctx.fillRect(7, 3, 2, 9);
    // Core emblem
    ctx.fillStyle = '#34d399';
    ctx.fillRect(6, 5, 4, 3);
    ctx.fillStyle = '#a7f3d0';
    ctx.fillRect(7, 6, 2, 1);
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(4, 0, 8, 2);
  }

  // Utility belt
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 12, 16, 2);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(6, 12, 4, 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function canvas2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext('2d')!;
}

export class CompanionActor {
  public readonly group = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  public readonly headPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly heldBlockMesh: THREE.Mesh;
  private readonly buildCursorMesh: THREE.Mesh;
  private readonly faceMat: THREE.MeshStandardMaterial;
  private readonly faceOpenTex: THREE.CanvasTexture;
  private readonly faceBlinkTex: THREE.CanvasTexture;
  private readonly beaconMat: THREE.MeshStandardMaterial;
  private readonly companionLight: THREE.PointLight;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private queue: QueuedStep[] = [];
  private activeUndoLog: UndoRecord[] = [];
  private stepTimer = 0;
  private walkPhase = 0;
  private swingTimer = 0;
  private activeGesture: {
    type: GestureType;
    timer: number;
    duration: number;
    targetX?: number;
    targetZ?: number;
  } | null = null;
  private jumpOffset = 0;
  private blinkTimer = 2.6;
  private isThinking = false;
  private totalBatchBlocks = 0;
  private processedBatchBlocks = 0;
  private activeBuildLabel = '';
  private activeTaskId = '';
  private taskPlacedCount = 0;
  private taskRemovedCount = 0;
  private taskReplacedCount = 0;
  private taskMaterials: Record<string, number> = {};
  private taskMinX = Infinity;
  private taskMaxX = -Infinity;
  private taskMinY = Infinity;
  private taskMaxY = -Infinity;
  private taskMinZ = Infinity;
  private taskMaxZ = -Infinity;
  private taskSpawned: string[] = [];
  private taskInteractions: string[] = [];
  private buildCenterSumX = 0;
  private buildCenterSumY = 0;
  private buildCenterSumZ = 0;
  private buildCenterCount = 0;
  private tempScaffolds: Array<{ x: number; y: number; z: number }> = [];
  private tempBreachedBlocks: Array<{
    x: number;
    y: number;
    z: number;
    type: BlockType;
    shape: BlockShape;
    facing: BlockFacing;
  }> = [];
  private queuedCoordSet = new Set<string>();
  private buildTargetAimY: number | null = null;
  private midCheckpointFired = false;
  private tempEyeOverride: { x: number; y: number; z: number; until: number } | null = null;

  // Carrying & speed multipliers
  public carriedItem: CarriedItem | null = null;
  public movementSpeedMultiplier = 1.0;
  public buildSpeedMultiplier = 1.0;

  // Autonomous free-will, follow & pilot state
  public behaviorMode: CompanionBehaviorMode = 'roam';
  private roamTarget: { x: number; z: number } | null = null;
  private roamTimer = 2.4;
  private roamStuckTimer = 0;
  private moveStuckTimer = 0;
  private wallFollowSign: 1 | -1 = 1;
  private progressProbeTimer = 0;
  private progressProbeX = 0;
  private progressProbeZ = 0;
  private breachAttempts = 0;
  private approachBlocked = false;
  private activePath: Array<{ x: number; z: number }> = [];
  private activePathGoalKey = '';
  private pathReplanCooldown = 0;
  private doorAutoOpenCooldown = 0;
  private curiousLookYaw = 0;
  private curiousLookPitch = 0;
  private lastFreeGreetAt = -20;
  private pilotVelY = 0;
  private pilotOnGround = true;
  private pilotWalkingThisFrame = false;
  private shoveYieldTimer = 0;
  private shovedThisFrame = false;
  private waterSplashCooldown = 0;
  private builderHoverActive = false;
  private hoverThrustCooldown = 0;
  private isFlyingThisFrame = false;
  private lastBuildSectorKey = '';
  private workStagnationTimer = 0;
  private recoveryStage = 0;
  private navProbeTimer = 0;
  private navRefDist = Infinity;
  private navRefKey = '';
  private lastBuildApproachDist = Infinity;
  private buildApproachProbeTimer = 0;
  private verticalBlockedTimer = 0;
  private lastRecoveryToastAt = -30;
  private readonly blastVel = new THREE.Vector3();
  private panicTimer = 0;
  private panicYaw = 0;

  public onStatusChange?: (status: {
    busy: boolean;
    label: string;
    progress: number;
  }) => void;
  public onSetWeather?: (
    weather: WeatherMode,
    extinguishFires?: boolean,
    reason?: string
  ) => string | void;
  public onClearElements?: (
    action: Extract<CompanionAction, { kind: 'clear_elements' }>
  ) => string | void;
  public onClearFluidBox?: (
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    onlyTypes?: Set<BlockType>
  ) => { removed: number; lastX?: number; lastY?: number; lastZ?: number } | void;
  public onDetonate?: (
    action: Extract<CompanionAction, { kind: 'detonate' }>
  ) => { summary: string; dangerX?: number; dangerZ?: number } | string | void;
  public onSelfRecover?: (message: string) => void;
  public onBehaviorModeChange?: (mode: CompanionBehaviorMode) => void;
  public onCarryingChange?: (item: CarriedItem | null) => void;
  public onBlockEffect?: (x: number, y: number, z: number, color: string) => void;
  public onUseBlock?: (x: number, y: number, z: number) => string | null;
  public onFindDeviceCoords?: (targetName?: string) => { x: number; z: number } | null;
  public onUseDevice?: (action: Extract<CompanionAction, { kind: 'use_device' }>) => string | null;
  public onPickUpInventionNear?: (x: number, y: number, z: number) => CarriedItem | null;
  public onDropInvention?: (
    item: Extract<CarriedItem, { kind: 'invention' }>,
    x: number,
    z: number
  ) => void;
  public onSpawnInvention?: (action: Extract<CompanionAction, { kind: 'spawn_invention' }>) => void;
  public onCreateContraption?: (
    action: Extract<CompanionAction, { kind: 'create_contraption' }>
  ) => string | void;
  public onControlContraption?: (
    action: Extract<CompanionAction, { kind: 'control_contraption' }>
  ) => string | void;
  public onSpawnBot?: (action: Extract<CompanionAction, { kind: 'spawn_bot' }>) => string | void;
  public onCommandBots?: (
    action: Extract<CompanionAction, { kind: 'command_bots' }>
  ) => string | void;
  public onSpawnCreature?: (
    action: Extract<CompanionAction, { kind: 'spawn_creature' }>
  ) => string | void;
  public onCommandCreatures?: (
    action: Extract<CompanionAction, { kind: 'command_creatures' }>
  ) => string | void;
  public onBuildComplete?: (label: string, x: number, y: number, z: number) => void;
  public onMidBuildCheckpoint?: (info: {
    label: string;
    progress: number;
    placed: number;
    total: number;
    bounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  }) => void;
  public onTaskReport?: (report: TaskExecutionReport) => void;
  public onLearnMemory?: (
    fact: string,
    category?: 'preference' | 'style' | 'correction' | 'location'
  ) => void;
  public extraCollidesAt?: (
    px: number,
    py: number,
    pz: number,
    radius: number,
    height: number
  ) => boolean;

  constructor(scene: THREE.Scene, maxAnisotropy: number) {
    this.faceOpenTex = makeFaceTexture(maxAnisotropy, false);
    this.faceBlinkTex = makeFaceTexture(maxAnisotropy, true);
    const sideRightTex = makeHeadSideTexture(maxAnisotropy, false);
    const sideLeftTex = makeHeadSideTexture(maxAnisotropy, true);
    const tunicFrontTex = makeTunicTexture(maxAnisotropy, false);
    const tunicBackTex = makeTunicTexture(maxAnisotropy, true);
    this.disposables.push(
      this.faceOpenTex,
      this.faceBlinkTex,
      sideRightTex,
      sideLeftTex,
      tunicFrontTex,
      tunicBackTex
    );

    const skinMat = new THREE.MeshStandardMaterial({
      color: '#e7bfa0',
      roughness: 0.78,
      metalness: 0.02,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.9,
      metalness: 0.05,
    });
    this.faceMat = new THREE.MeshStandardMaterial({
      map: this.faceOpenTex,
      roughness: 0.72,
    });
    const headRightMat = new THREE.MeshStandardMaterial({
      map: sideRightTex,
      roughness: 0.78,
    });
    const headLeftMat = new THREE.MeshStandardMaterial({
      map: sideLeftTex,
      roughness: 0.78,
    });
    const tunicFrontMat = new THREE.MeshStandardMaterial({
      map: tunicFrontTex,
      roughness: 0.68,
      metalness: 0.08,
    });
    const tunicBackMat = new THREE.MeshStandardMaterial({
      map: tunicBackTex,
      roughness: 0.7,
      metalness: 0.08,
    });
    const tunicSolidMat = new THREE.MeshStandardMaterial({
      color: '#1d4ed8',
      roughness: 0.72,
      metalness: 0.08,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: '#2563eb',
      roughness: 0.7,
    });
    const wristbandMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: new THREE.Color('#0ea5e9'),
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const trouserMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.88,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.42,
      metalness: 0.28,
    });
    const soleMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.9,
    });
    const packMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      roughness: 0.5,
      metalness: 0.18,
    });
    this.beaconMat = new THREE.MeshStandardMaterial({
      color: '#34d399',
      emissive: new THREE.Color('#10b981'),
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    this.disposables.push(
      skinMat,
      hairMat,
      this.faceMat,
      headRightMat,
      headLeftMat,
      tunicFrontMat,
      tunicBackMat,
      tunicSolidMat,
      sleeveMat,
      wristbandMat,
      trouserMat,
      bootMat,
      soleMat,
      packMat,
      this.beaconMat
    );

    // Body container inside group (allows hop/jump displacement cleanly)
    this.group.add(this.bodyPivot);

    // 1. Legs (pivoted at hip y = 0.72)
    const legGeo = new THREE.BoxGeometry(0.24, 0.52, 0.24);
    const bootGeo = new THREE.BoxGeometry(0.26, 0.14, 0.28);
    const soleGeo = new THREE.BoxGeometry(0.27, 0.06, 0.3);
    this.disposables.push(legGeo, bootGeo, soleGeo);

    const makeLeg = (pivot: THREE.Group, offsetX: number) => {
      pivot.position.set(offsetX, 0.72, 0);
      const leg = new THREE.Mesh(legGeo, trouserMat);
      leg.position.set(0, -0.26, 0);
      leg.castShadow = true;
      leg.receiveShadow = true;
      const boot = new THREE.Mesh(bootGeo, bootMat);
      boot.position.set(0, -0.59, 0.02);
      boot.castShadow = true;
      const sole = new THREE.Mesh(soleGeo, soleMat);
      sole.position.set(0, -0.69, 0.02);
      pivot.add(leg, boot, sole);
      this.bodyPivot.add(pivot);
    };
    makeLeg(this.leftLegPivot, -0.13);
    makeLeg(this.rightLegPivot, 0.13);

    // 2. Torso (0.72 to 1.44)
    const torsoGeo = new THREE.BoxGeometry(0.52, 0.72, 0.28);
    const padGeo = new THREE.BoxGeometry(0.16, 0.1, 0.3);
    this.disposables.push(torsoGeo, padGeo);
    const torso = new THREE.Mesh(torsoGeo, [
      tunicSolidMat,
      tunicSolidMat,
      tunicSolidMat,
      tunicSolidMat,
      tunicFrontMat,
      tunicBackMat,
    ]);
    torso.position.set(0, 1.08, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    const padL = new THREE.Mesh(padGeo, bootMat);
    padL.position.set(-0.32, 1.41, 0);
    const padR = new THREE.Mesh(padGeo, bootMat);
    padR.position.set(0.32, 1.41, 0);
    this.bodyPivot.add(torso, padL, padR);

    // 3. Builder Backpack + Beacon
    const packGeo = new THREE.BoxGeometry(0.38, 0.44, 0.16);
    const antennaGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.24, 8);
    const tipGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
    this.disposables.push(packGeo, antennaGeo, tipGeo);
    const pack = new THREE.Mesh(packGeo, packMat);
    pack.position.set(0, 1.1, -0.21);
    pack.castShadow = true;
    const antenna = new THREE.Mesh(antennaGeo, bootMat);
    antenna.position.set(0.12, 1.42, -0.22);
    const tip = new THREE.Mesh(tipGeo, this.beaconMat);
    tip.position.set(0.12, 1.56, -0.22);
    this.bodyPivot.add(pack, antenna, tip);

    // Subtle localized companion light (helps at night)
    this.companionLight = new THREE.PointLight('#6ee7b7', 0.9, 6.5, 2);
    this.companionLight.position.set(0, 1.65, 0.2);
    this.bodyPivot.add(this.companionLight);

    // 4. Arms (pivoted at shoulders y = 1.40)
    const upperArmGeo = new THREE.BoxGeometry(0.2, 0.38, 0.22);
    const bandGeo = new THREE.BoxGeometry(0.21, 0.07, 0.23);
    const handGeo = new THREE.BoxGeometry(0.18, 0.22, 0.2);
    const heldGeo = new THREE.BoxGeometry(0.25, 0.25, 0.25);
    const heldMat = new THREE.MeshStandardMaterial({
      color: '#58a142',
      roughness: 0.65,
    });
    this.disposables.push(upperArmGeo, bandGeo, handGeo, heldGeo, heldMat);

    const makeArm = (pivot: THREE.Group, offsetX: number) => {
      pivot.position.set(offsetX, 1.4, 0);
      const sleeve = new THREE.Mesh(upperArmGeo, sleeveMat);
      sleeve.position.set(0, -0.17, 0);
      sleeve.castShadow = true;
      const band = new THREE.Mesh(bandGeo, wristbandMat);
      band.position.set(0, -0.39, 0);
      const hand = new THREE.Mesh(handGeo, skinMat);
      hand.position.set(0, -0.53, 0);
      hand.castShadow = true;
      pivot.add(sleeve, band, hand);
      this.bodyPivot.add(pivot);
    };
    makeArm(this.leftArmPivot, -0.37);
    makeArm(this.rightArmPivot, 0.37);

    this.heldBlockMesh = new THREE.Mesh(heldGeo, heldMat);
    this.heldBlockMesh.position.set(0, -0.62, 0.16);
    this.heldBlockMesh.castShadow = true;
    this.heldBlockMesh.visible = false;
    this.rightArmPivot.add(this.heldBlockMesh);

    // 5. Head (pivoted at neck y = 1.46)
    const headGeo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
    const visorGeo = new THREE.BoxGeometry(0.52, 0.08, 0.5);
    this.disposables.push(headGeo, visorGeo);
    this.headPivot.position.set(0, 1.46, 0);
    const headMesh = new THREE.Mesh(headGeo, [
      headRightMat, // +X
      headLeftMat,  // -X
      hairMat,      // +Y
      skinMat,      // -Y
      this.faceMat, // +Z front
      hairMat,      // -Z back
    ]);
    headMesh.position.set(0, 0.24, 0);
    headMesh.castShadow = true;
    const visor = new THREE.Mesh(visorGeo, this.beaconMat);
    visor.position.set(0, 0.37, 0);
    this.headPivot.add(headMesh, visor);
    this.bodyPivot.add(this.headPivot);

    // 6. Ground contact shadow disc (stays on ground even when body jumps)
    const shadowGeo = new THREE.CircleGeometry(0.46, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#000000',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.disposables.push(shadowGeo, shadowMat);
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.02;
    this.group.add(contactShadow);

    // 7. Build cursor wireframe indicator in scene
    const cursorGeo = new THREE.BoxGeometry(1.04, 1.04, 1.04);
    const cursorEdges = new THREE.EdgesGeometry(cursorGeo);
    const cursorMat = new THREE.LineBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.9,
    });
    cursorGeo.dispose();
    this.disposables.push(cursorEdges, cursorMat);
    this.buildCursorMesh = new THREE.LineSegments(cursorEdges, cursorMat) as unknown as THREE.Mesh;
    this.buildCursorMesh.visible = false;
    scene.add(this.buildCursorMesh);

    scene.add(this.group);
  }

  public spawnAt(x: number, z: number, world: VoxelWorld) {
    const surfaceY = world.getSurfaceY(Math.round(x), Math.round(z));
    this.group.position.set(x, surfaceY + 0.5, z);
    this.group.rotation.y = 0;
    this.roamTarget = null;
  }

  public setBehaviorMode(mode: CompanionBehaviorMode) {
    this.behaviorMode = mode;
    this.roamTarget = null;
    this.roamTimer = 1.2;
    this.pilotVelY = 0;
    this.onBehaviorModeChange?.(mode);
    if (!this.isBusy()) {
      const label =
        mode === 'roam'
          ? 'Free Will'
          : mode === 'follow'
          ? 'Following'
          : mode === 'pilot'
          ? 'Manual Control'
          : 'Ready';
      this.emitStatus(false, label, 1);
    }
  }

  public cycleBehaviorMode(): CompanionBehaviorMode {
    const order: CompanionBehaviorMode[] = ['roam', 'follow', 'stay', 'pilot'];
    const next = order[(order.indexOf(this.behaviorMode) + 1) % order.length];
    this.setBehaviorMode(next);
    return next;
  }

  public pilotMove(
    dirX: number,
    dirZ: number,
    speed: number,
    jumpPressed: boolean,
    dt: number,
    world: VoxelWorld
  ) {
    if (this.behaviorMode !== 'pilot' || this.queue.length > 0) return;
    const len = Math.hypot(dirX, dirZ);
    if (len > 0.001) {
      const nx = dirX / len;
      const nz = dirZ / len;
      const moved = this.tryMoveHorizontal(nx * speed * dt, nz * speed * dt, world);
      if (moved) {
        this.pilotWalkingThisFrame = true;
      }
      this.group.rotation.y = lerpAngle(
        this.group.rotation.y,
        Math.atan2(nx, nz),
        dt * 14
      );
    }
    if (jumpPressed && this.pilotOnGround) {
      this.pilotVelY = 7.4;
      this.pilotOnGround = false;
    }
  }

  public setThinking(thinking: boolean) {
    this.isThinking = thinking;
    if (thinking) {
      this.roamTarget = null;
      this.beaconMat.color.set('#f59e0b');
      this.beaconMat.emissive.set('#f59e0b');
    } else {
      this.beaconMat.color.set('#34d399');
      this.beaconMat.emissive.set('#10b981');
    }
    if (thinking && this.queue.length === 0) {
      this.emitStatus(true, 'Thinking & planning...', 0);
    } else if (!thinking && this.queue.length === 0) {
      const idleLabel =
        this.behaviorMode === 'roam'
          ? 'Free Will'
          : this.behaviorMode === 'follow'
          ? 'Following'
          : this.behaviorMode === 'pilot'
          ? 'Manual Control'
          : 'Ready';
      this.emitStatus(false, idleLabel, 1);
    }
  }

  public triggerGesture(gesture: GestureType, targetX?: number, targetZ?: number) {
    const durMap: Record<GestureType, number> = {
      wave: 1.5,
      nod: 1.0,
      celebrate: 1.6,
      point: 1.4,
      jump: 0.75,
    };
    this.activeGesture = {
      type: gesture,
      timer: durMap[gesture],
      duration: durMap[gesture],
      targetX,
      targetZ,
    };
  }

  private getGroundTerrainY(x: number, z: number, world: VoxelWorld): number {
    for (let y = WORLD_MAX_Y; y >= 1; y--) {
      const b = world.getBlock(x, y, z);
      if (!b || !BLOCK_CATALOG[b.type].solid) continue;
      if (!b.byAI && (b.type === 'oak_log' || b.type === 'leaves')) continue;
      return y;
    }
    return 2;
  }

  public getQueueSummary(): {
    count: number;
    label: string;
    bounds?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };
  } {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const step of this.queue) {
      if (step.kind === 'place') {
        if (step.x < minX) minX = step.x;
        if (step.x > maxX) maxX = step.x;
        if (step.y < minY) minY = step.y;
        if (step.y > maxY) maxY = step.y;
        if (step.z < minZ) minZ = step.z;
        if (step.z > maxZ) maxZ = step.z;
      } else if (step.kind === 'spawn_invention' || step.kind === 'create_contraption') {
        if (step.action.x - 2 < minX) minX = step.action.x - 2;
        if (step.action.x + 2 > maxX) maxX = step.action.x + 2;
        if (step.action.z - 2 < minZ) minZ = step.action.z - 2;
        if (step.action.z + 2 > maxZ) maxZ = step.action.z + 2;
        minY = Math.min(minY, 3);
        maxY = Math.max(maxY, 8);
      }
    }
    const bounds = Number.isFinite(minX)
      ? { x1: minX, y1: minY, z1: minZ, x2: maxX, y2: maxY, z2: maxZ }
      : undefined;
    return {
      count: this.queue.length,
      label: this.activeBuildLabel || (this.queue.length > 0 ? 'working' : ''),
      bounds,
    };
  }

  public setTempEyeTarget(x: number, y: number, z: number, durationMs = 1500) {
    if (durationMs <= 0) {
      this.tempEyeOverride = null;
      return;
    }
    this.tempEyeOverride = { x, y, z, until: Date.now() + durationMs };
  }

  public getEyePose(playerPos?: THREE.Vector3): {
    eyeX: number;
    eyeY: number;
    eyeZ: number;
    lookX: number;
    lookY: number;
    lookZ: number;
    facingYaw: number;
  } {
    const px = this.group.position.x;
    const py = this.group.position.y;
    const pz = this.group.position.z;
    const eyeY = py + 1.66;
    const yaw = this.group.rotation.y + this.headPivot.rotation.y;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);

    if (this.tempEyeOverride) {
      if (Date.now() <= this.tempEyeOverride.until) {
        const dx = this.tempEyeOverride.x - px;
        const dz = this.tempEyeOverride.z - pz;
        const aimYaw = Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : yaw;
        return {
          eyeX: px,
          eyeY,
          eyeZ: pz,
          lookX: this.tempEyeOverride.x,
          lookY: this.tempEyeOverride.y,
          lookZ: this.tempEyeOverride.z,
          facingYaw: aimYaw,
        };
      }
      this.tempEyeOverride = null;
    }

    if (this.buildCursorMesh.visible) {
      return {
        eyeX: px,
        eyeY,
        eyeZ: pz,
        lookX: this.buildCursorMesh.position.x,
        lookY: this.buildCursorMesh.position.y,
        lookZ: this.buildCursorMesh.position.z,
        facingYaw: yaw,
      };
    }

    const head = this.queue[0];
    if (head && (head.kind === 'place' || head.kind === 'remove' || head.kind === 'use_switch' || head.kind === 'pick_up' || head.kind === 'drop_item')) {
      return {
        eyeX: px,
        eyeY,
        eyeZ: pz,
        lookX: head.x,
        lookY: head.y,
        lookZ: head.z,
        facingYaw: yaw,
      };
    }

    if (playerPos) {
      const pDist = Math.hypot(playerPos.x - px, playerPos.z - pz);
      if (pDist < 16 && Math.hypot(fwdX, fwdZ) > 0.1) {
        const dot = ((playerPos.x - px) * fwdX + (playerPos.z - pz) * fwdZ) / Math.max(0.01, pDist);
        if (dot > 0.25) {
          return {
            eyeX: px,
            eyeY,
            eyeZ: pz,
            lookX: playerPos.x,
            lookY: playerPos.y + 1.45,
            lookZ: playerPos.z,
            facingYaw: yaw,
          };
        }
      }
    }

    const pitch = this.headPivot.rotation.x;
    const lookDist = 8;
    return {
      eyeX: px,
      eyeY,
      eyeZ: pz,
      lookX: px + fwdX * Math.cos(pitch) * lookDist,
      lookY: eyeY - Math.sin(pitch) * lookDist - 0.35,
      lookZ: pz + fwdZ * Math.cos(pitch) * lookDist,
      facingYaw: yaw,
    };
  }

  public setMeshesVisibleForEyeCapture(visible: boolean) {
    this.bodyPivot.visible = visible;
  }

  public getPerceptionSummary(world: VoxelWorld, playerPos: THREE.Vector3): string {
    const px = this.group.position.x;
    const py = this.group.position.y;
    const pz = this.group.position.z;
    const eyeY = py + 1.66;
    const yaw = this.group.rotation.y + this.headPivot.rotation.y;

    // 360-degree eye sweep (8 horizontal bearings + DownFwd + Up) out to 24m
    const raySpecs: Array<{ name: string; yawOff: number; pitchOff: number }> = [
      { name: 'Ahead', yawOff: 0, pitchOff: -0.04 },
      { name: 'FL45', yawOff: Math.PI * 0.25, pitchOff: -0.04 },
      { name: 'Left', yawOff: Math.PI * 0.5, pitchOff: -0.04 },
      { name: 'Back', yawOff: Math.PI, pitchOff: -0.04 },
      { name: 'Right', yawOff: -Math.PI * 0.5, pitchOff: -0.04 },
      { name: 'FR45', yawOff: -Math.PI * 0.25, pitchOff: -0.04 },
      { name: 'DownFwd', yawOff: 0, pitchOff: -0.45 },
      { name: 'Up', yawOff: 0, pitchOff: 1.42 },
    ];
    const origin = new THREE.Vector3(px, eyeY, pz);
    const dir = new THREE.Vector3();
    const sightHits: string[] = [];

    for (const spec of raySpecs) {
      const ry = yaw + spec.yawOff;
      const cp = Math.cos(spec.pitchOff);
      dir.set(Math.sin(ry) * cp, Math.sin(spec.pitchOff), Math.cos(ry) * cp).normalize();
      const hit = world.raycastVoxel(origin, dir, 24);
      if (hit) {
        const d = Math.round(
          Math.hypot(hit.block.x - px, hit.block.y - eyeY, hit.block.z - pz)
        );
        sightHits.push(`${spec.name}:${hit.block.type}@(${hit.block.x},${hit.block.y},${hit.block.z})[${d}m]`);
      } else {
        sightHits.push(`${spec.name}:clear`);
      }
    }

    // Immediate 4-way clearance around body
    const rx = Math.round(px);
    const ry = Math.round(py);
    const rz = Math.round(pz);
    const checkSide = (dx: number, dz: number, label: string) => {
      const nx = px + dx * 0.72;
      const nz = pz + dz * 0.72;
      const blk = world.getBlock(rx + dx, ry, rz + dz);
      const headBlk = world.getBlock(rx + dx, ry + 1, rz + dz);
      if (blk?.type === 'iron_door' || headBlk?.type === 'iron_door') {
        return `${label}:door`;
      }
      if (!this.collidesAt(nx, py, nz, world)) {
        const floor = this.findFloorBelow(nx, py, nz, world);
        if (world.getBlock(rx + dx, Math.round(floor - 0.5), rz + dz)?.type === 'water') {
          return `${label}:water`;
        }
        return `${label}:open`;
      }
      if (!this.collidesAt(nx, py + 1.0, nz, world)) {
        return `${label}:step+1`;
      }
      return `${label}:wall(${headBlk?.type ?? blk?.type ?? 'solid'})`;
    };
    const clearance = [
      checkSide(0, -1, 'N'),
      checkSide(1, 0, 'E'),
      checkSide(0, 1, 'S'),
      checkSide(-1, 0, 'W'),
    ].join(',');

    // Interior vs Outdoors enclosure check directly overhead + cardinal wall distances
    let roofOverheadY: number | null = null;
    for (let y = ry + 2; y <= Math.min(WORLD_MAX_Y, ry + 16); y++) {
      if (world.isSolidAt(rx, y, rz)) {
        roofOverheadY = y;
        break;
      }
    }
    const zoneDesc = roofOverheadY !== null ? `Indoors(roof@y=${roofOverheadY},headroom=${roofOverheadY - ry})` : 'Outdoors(OpenSky)';

    // Local spatial scan (r=12 XZ, y-1..y+8): interactive switches/doors/lamps & architectural windows
    const nearbyInteractive: string[] = [];
    const nearbyWindows: string[] = [];
    let nearbyAiCount = 0;
    for (let dy = -1; dy <= 7; dy++) {
      const sy = ry + dy;
      if (sy < 1 || sy > WORLD_MAX_Y) continue;
      for (let dx = -12; dx <= 12; dx++) {
        for (let dz = -12; dz <= 12; dz++) {
          const blk = world.getBlock(rx + dx, sy, rz + dz);
          if (!blk) continue;
          if (blk.byAI) nearbyAiCount++;
          if (
            nearbyInteractive.length < 10 &&
            (blk.type === 'redstone_lever' ||
              blk.type === 'redstone_button' ||
              blk.type === 'redstone_plate' ||
              blk.type === 'iron_door' ||
              blk.type === 'redstone_lamp')
          ) {
            nearbyInteractive.push(`${blk.type}@(${rx + dx},${sy},${rz + dz})`);
          } else if (
            nearbyWindows.length < 4 &&
            (blk.type === 'glass' || blk.type === 'tinted_glass') &&
            dy >= 1 &&
            dy <= 3
          ) {
            nearbyWindows.push(`(${rx + dx},${sy},${rz + dz})`);
          }
        }
      }
    }

    const pdx = playerPos.x - px;
    const pdz = playerPos.z - pz;
    const pDist = Math.round(Math.hypot(pdx, pdz));
    const pCardinal =
      Math.abs(pdx) > Math.abs(pdz)
        ? pdx > 0
          ? 'E'
          : 'W'
        : pdz > 0
        ? 'S'
        : 'N';

    return `Zone=${zoneDesc} NearbyBuiltBlocks=${nearbyAiCount} | 360Eyes=[${sightHits.join(' | ')}] | Clearance=[${clearance}] | Player=${pDist}m ${pCardinal}${
      nearbyInteractive.length > 0 ? ` | NearbySwitches/Doors=[${nearbyInteractive.join(', ')}]` : ''
    }${nearbyWindows.length > 0 ? ` | Glass=[${nearbyWindows.join(',')}]` : ''}`;
  }

  public getCarriedLabel(): string | null {
    if (!this.carriedItem) return null;
    if (this.carriedItem.kind === 'block') {
      return BLOCK_CATALOG[this.carriedItem.type]?.label ?? this.carriedItem.type;
    }
    return this.carriedItem.name;
  }

  public setCarriedItem(item: CarriedItem | null) {
    this.carriedItem = item;
    this.syncCarriedVisual();
    this.onCarryingChange?.(item);
  }

  private syncCarriedVisual() {
    if (!this.carriedItem) {
      this.heldBlockMesh.visible = false;
      return;
    }
    if (this.carriedItem.kind === 'block') {
      const meta = BLOCK_CATALOG[this.carriedItem.type];
      (this.heldBlockMesh.material as THREE.MeshStandardMaterial).color.set(meta?.color ?? '#cbd5e1');
    } else {
      const primaryColor = this.carriedItem.parts[0]?.color ?? '#38bdf8';
      (this.heldBlockMesh.material as THREE.MeshStandardMaterial).color.set(primaryColor);
    }
    this.heldBlockMesh.visible = true;
  }

  public pilotUseOrPick(
    mode: 'use' | 'pick',
    x: number,
    y: number,
    z: number,
    world: VoxelWorld
  ): string | null {
    const dist = Math.hypot(x - this.group.position.x, z - this.group.position.z);
    if (dist > 6.0) return 'Move companion closer';

    if (mode === 'use') {
      this.swingTimer = 0.18;
      return this.onUseBlock?.(x, y, z) ?? null;
    }

    // Pick / Drop toggle for companion in pilot mode
    if (this.carriedItem) {
      return this.executeDropAt(x, y, z, undefined, world);
    }
    return this.executePickUpAt(x, y, z, world);
  }

  private executePickUpAt(x: number, y: number, z: number, world: VoxelWorld): string | null {
    const invItem = this.onPickUpInventionNear?.(x, y, z);
    if (invItem) {
      this.setCarriedItem(invItem);
      this.swingTimer = 0.2;
      soundEngine.playChime();
      this.onBlockEffect?.(x, y, z, '#38bdf8');
      return `Picked up ${invItem.kind === 'invention' ? invItem.name : invItem.type}`;
    }

    const blk = world.getBlock(x, y, z);
    if (!blk || y <= 0) return null;
    if (world.removeBlock(x, y, z, this.activeUndoLog)) {
      world.syncMeshes();
      soundEngine.playBreak();
      this.swingTimer = 0.2;
      this.taskRemovedCount++;
      this.onBlockEffect?.(x, y, z, BLOCK_CATALOG[blk.type].color);
      this.setCarriedItem({
        kind: 'block',
        type: blk.type,
        shape: blk.shape,
        facing: blk.facing ?? 'n',
      });
      return `Picked up ${BLOCK_CATALOG[blk.type].label}`;
    }
    return null;
  }

  private executeDropAt(
    x: number,
    y: number,
    z: number,
    facing: BlockFacing | undefined,
    world: VoxelWorld
  ): string | null {
    const item = this.carriedItem;
    if (!item) return null;

    if (item.kind === 'invention') {
      this.onDropInvention?.(item, x, z);
      this.setCarriedItem(null);
      this.swingTimer = 0.2;
      soundEngine.playChime();
      this.onBlockEffect?.(x, y, z, '#38bdf8');
      return `Dropped ${item.name} at (${x}, ${z})`;
    }

    let placeY = y;
    if (world.isSolidAt(x, placeY, z)) {
      placeY = world.getSurfaceY(x, z) + 1;
    }
    const useFacing = facing ?? item.facing;
    if (world.setBlock(x, placeY, z, item.type, true, this.activeUndoLog, item.shape, useFacing)) {
      world.syncMeshes();
      soundEngine.playPlace(0.15);
      this.swingTimer = 0.2;
      this.recordPlacedStat(x, placeY, z, item.type);
      this.onBlockEffect?.(x, placeY, z, BLOCK_CATALOG[item.type].color);
      this.setCarriedItem(null);
      return `Placed carried ${BLOCK_CATALOG[item.type].label} at (${x}, ${placeY}, ${z})`;
    }
    return null;
  }

  private resetTaskStats() {
    this.activeTaskId = `task-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    this.midCheckpointFired = false;
    this.taskPlacedCount = 0;
    this.taskRemovedCount = 0;
    this.taskReplacedCount = 0;
    this.taskMaterials = {};
    this.taskMinX = Infinity;
    this.taskMaxX = -Infinity;
    this.taskMinY = Infinity;
    this.taskMaxY = -Infinity;
    this.taskMinZ = Infinity;
    this.taskMaxZ = -Infinity;
    this.taskSpawned = [];
    this.taskInteractions = [];
  }

  private recordPlacedStat(x: number, y: number, z: number, type: BlockType) {
    this.taskPlacedCount++;
    this.taskMaterials[type] = (this.taskMaterials[type] ?? 0) + 1;
    if (x < this.taskMinX) this.taskMinX = x;
    if (x > this.taskMaxX) this.taskMaxX = x;
    if (y < this.taskMinY) this.taskMinY = y;
    if (y > this.taskMaxY) this.taskMaxY = y;
    if (z < this.taskMinZ) this.taskMinZ = z;
    if (z > this.taskMaxZ) this.taskMaxZ = z;
  }

  private finalizeTaskStats(
    world: VoxelWorld,
    status: 'completed' | 'interrupted',
    remainingSkipped: number
  ) {
    const hasActivity =
      this.taskPlacedCount > 0 ||
      this.taskRemovedCount > 0 ||
      this.taskReplacedCount > 0 ||
      this.taskSpawned.length > 0 ||
      this.taskInteractions.length > 0;

    if (!hasActivity && remainingSkipped === 0) return;

    const bounds =
      this.taskPlacedCount > 0 && Number.isFinite(this.taskMinX)
        ? {
            x1: this.taskMinX,
            y1: this.taskMinY,
            z1: this.taskMinZ,
            x2: this.taskMaxX,
            y2: this.taskMaxY,
            z2: this.taskMaxZ,
          }
        : undefined;

    const label = this.activeBuildLabel || (this.taskSpawned[0] ?? 'world task');

    if (this.taskPlacedCount > 0 && bounds) {
      world.recordStructureMemory({
        id: this.activeTaskId || `struct-${Date.now()}`,
        name: label,
        ...bounds,
        blocksPlaced: this.taskPlacedCount,
        totalPlanned: Math.max(this.taskPlacedCount, this.totalBatchBlocks),
        status,
        materials: { ...this.taskMaterials },
        updatedAt: Date.now(),
      });
    }

    if (hasActivity || status === 'interrupted') {
      this.onTaskReport?.({
        id: this.activeTaskId || `task-${Date.now()}`,
        label,
        status,
        blocksPlaced: this.taskPlacedCount,
        blocksRemoved: this.taskRemovedCount,
        blocksReplaced: this.taskReplacedCount,
        materials: { ...this.taskMaterials },
        bounds,
        spawned: [...this.taskSpawned],
        interactions: [...this.taskInteractions],
        remainingSkipped,
        timestamp: Date.now(),
      });
    }
    this.resetTaskStats();
  }

  public enqueueActions(
    actions: CompanionAction[],
    world: VoxelWorld,
    options?: { interrupt?: boolean; priority?: 'front' | 'append' }
  ) {
    if (actions.length === 0) return;

    const wantsInterrupt =
      Boolean(options?.interrupt) || actions.some((a) => a.kind === 'interrupt_task');
    if (wantsInterrupt && this.queue.length > 0) {
      this.cancelQueue(world, true);
    }

    const wasRunning = this.queue.length > 0;
    if (!wasRunning) {
      this.resetTaskStats();
    }

    this.roamTarget = null;
    this.approachBlocked = false;
    this.moveStuckTimer = 0;
    this.breachAttempts = 0;
    this.progressProbeTimer = 0;
    this.workStagnationTimer = 0;
    this.recoveryStage = 0;
    this.navProbeTimer = 0;
    this.navRefDist = Infinity;
    this.navRefKey = '';
    this.lastBuildApproachDist = Infinity;
    this.buildApproachProbeTimer = 0;
    this.verticalBlockedTimer = 0;
    this.activePath.length = 0;
    this.activePathGoalKey = '';

    const preExistingQueued = new Set(this.queuedCoordSet);
    const newSteps: QueuedStep[] = [];
    let blockOpsCount = 0;
    const virtualBlocks = new Map<string, { type: BlockType; shape: BlockShape; facing: BlockFacing } | null>();
    const vKey = (x: number, y: number, z: number) => `${x},${y},${z}`;
    const getVirtualEntry = (
      x: number,
      y: number,
      z: number
    ): { type: BlockType; shape: BlockShape; facing: BlockFacing } | null => {
      const k = vKey(x, y, z);
      if (virtualBlocks.has(k)) return virtualBlocks.get(k) ?? null;
      const b = world.getBlock(x, y, z);
      return b ? { type: b.type, shape: b.shape, facing: b.facing ?? 'n' } : null;
    };
    const pushPlace = (
      x: number,
      y: number,
      z: number,
      type: BlockType,
      shape?: BlockShape,
      facing?: BlockFacing
    ) => {
      const resolvedShape: BlockShape = shape ?? 'cube';
      const resolvedFacing: BlockFacing = facing ?? 'n';
      const k = vKey(x, y, z);
      const cur = getVirtualEntry(x, y, z);
      // Skip redundant no-op blocks when target material/shape/facing is already present and not pending removal
      if (
        cur &&
        cur.type === type &&
        cur.shape === resolvedShape &&
        cur.facing === resolvedFacing &&
        !this.queuedCoordSet.has(k)
      ) {
        return;
      }
      virtualBlocks.set(k, { type, shape: resolvedShape, facing: resolvedFacing });
      this.queuedCoordSet.add(k);
      newSteps.push({ kind: 'place', x, y, z, type, shape, facing });
      this.buildCenterSumX += x;
      this.buildCenterSumY += y;
      this.buildCenterSumZ += z;
      this.buildCenterCount++;
      blockOpsCount++;
    };
    const pushRemove = (x: number, y: number, z: number) => {
      const k = vKey(x, y, z);
      const cur = getVirtualEntry(x, y, z);
      if (!cur && !this.queuedCoordSet.has(k)) {
        return;
      }
      virtualBlocks.set(k, null);
      this.queuedCoordSet.add(k);
      newSteps.push({ kind: 'remove', x, y, z });
      blockOpsCount++;
    };

    // Auto-clear natural trees/canopies overlapping a build footprint if AI didn't call prepare_site
    const hasExplicitSitePrep = actions.some((a) => a.kind === 'prepare_site');
    if (!hasExplicitSitePrep) {
      let bMinX = Infinity,
        bMaxX = -Infinity,
        bMinY = Infinity,
        bMaxY = -Infinity,
        bMinZ = Infinity,
        bMaxZ = -Infinity;
      for (const a of actions) {
        if (a.kind === 'fill_box') {
          bMinX = Math.min(bMinX, a.x1);
          bMaxX = Math.max(bMaxX, a.x2);
          bMinY = Math.min(bMinY, a.y1);
          bMaxY = Math.max(bMaxY, a.y2);
          bMinZ = Math.min(bMinZ, a.z1);
          bMaxZ = Math.max(bMaxZ, a.z2);
        } else if (a.kind === 'fill_shape') {
          bMinX = Math.min(bMinX, a.cx - a.radius);
          bMaxX = Math.max(bMaxX, a.cx + a.radius);
          bMinY = Math.min(bMinY, a.cy);
          bMaxY = Math.max(bMaxY, a.cy + a.height);
          bMinZ = Math.min(bMinZ, a.cz - a.radius);
          bMaxZ = Math.max(bMaxZ, a.cz + a.radius);
        } else if (a.kind === 'spawn_invention') {
          bMinX = Math.min(bMinX, a.x - 3);
          bMaxX = Math.max(bMaxX, a.x + 3);
          bMinY = Math.min(bMinY, 3);
          bMaxY = Math.max(bMaxY, 10);
          bMinZ = Math.min(bMinZ, a.z - 3);
          bMaxZ = Math.max(bMaxZ, a.z + 3);
        }
      }
      if (Number.isFinite(bMinX) && (bMaxX - bMinX + 4) * (bMaxZ - bMinZ + 4) <= 32000) {
        const cx1 = Math.max(WORLD_MIN_XZ, bMinX - 2);
        const cx2 = Math.min(WORLD_MAX_XZ, bMaxX + 2);
        const cz1 = Math.max(WORLD_MIN_XZ, bMinZ - 2);
        const cz2 = Math.min(WORLD_MAX_XZ, bMaxZ + 2);
        const topClearY = Math.min(WORLD_MAX_Y, bMaxY + 6);
        for (let y = topClearY; y >= Math.max(1, bMinY); y--) {
          for (let x = cx1; x <= cx2; x++) {
            for (let z = cz1; z <= cz2; z++) {
              const blk = world.getBlock(x, y, z);
              if (blk && !blk.byAI && (blk.type === 'oak_log' || blk.type === 'leaves')) {
                pushRemove(x, y, z);
              }
            }
          }
        }
      }
    }

    const setAdditiveLabel = (desc?: string) => {
      if (!desc) return;
      if (!this.activeBuildLabel) {
        this.activeBuildLabel = desc;
      } else if (!this.activeBuildLabel.includes(desc) && this.activeBuildLabel.length < 72) {
        this.activeBuildLabel = `${this.activeBuildLabel} + ${desc}`;
      }
    };

    for (const action of actions) {
      switch (action.kind) {
        case 'interrupt_task': {
          break;
        }
        case 'prepare_site': {
          const margin = action.margin ?? 2;
          const px1 = Math.max(WORLD_MIN_XZ, action.x1 - margin);
          const px2 = Math.min(WORLD_MAX_XZ, action.x2 + margin);
          const pz1 = Math.max(WORLD_MIN_XZ, action.z1 - margin);
          const pz2 = Math.min(WORLD_MAX_XZ, action.z2 + margin);

          let targetY = action.baseY;
          if (targetY === undefined) {
            const samples: number[] = [];
            for (let x = action.x1; x <= action.x2; x += 2) {
              for (let z = action.z1; z <= action.z2; z += 2) {
                samples.push(this.getGroundTerrainY(x, z, world));
              }
            }
            samples.sort((a, b) => a - b);
            targetY = samples.length > 0 ? samples[Math.floor(samples.length / 2)] : 3;
          }
          targetY = Math.max(2, Math.min(WORLD_MAX_Y - 14, targetY));
          const surfaceType = action.surfaceType ?? 'grass';
          setAdditiveLabel(action.description);

          // 1. Clear all trees, canopies, boulders, and uneven terrain bumps above targetY
          // Preserve any blocks already queued by an ongoing active build!
          const clearTop = Math.min(WORLD_MAX_Y, targetY + 14);
          for (let y = clearTop; y >= targetY + 1; y--) {
            for (let x = px1; x <= px2; x++) {
              for (let z = pz1; z <= pz2; z++) {
                const coord = vKey(x, y, z);
                if (this.queuedCoordSet.has(coord)) continue;
                if (getVirtualEntry(x, y, z)) {
                  pushRemove(x, y, z);
                }
              }
            }
          }
          // 2. Fill a clean, level solid pad wider than the structure (snake order)
          for (let x = px1; x <= px2; x++) {
            const reverseZ = (x - px1) % 2 === 1;
            for (let zi = 0; zi <= pz2 - pz1; zi++) {
              const z = reverseZ ? pz2 - zi : pz1 + zi;
              const subY = Math.max(1, targetY - 1);
              const subEntry = getVirtualEntry(x, subY, z);
              if (!this.queuedCoordSet.has(vKey(x, subY, z)) && (!subEntry || subEntry.type === 'water')) {
                pushPlace(x, subY, z, 'dirt');
              }
              const topEntry = getVirtualEntry(x, targetY, z);
              if (!this.queuedCoordSet.has(vKey(x, targetY, z)) && topEntry?.type !== surfaceType) {
                pushPlace(x, targetY, z, surfaceType);
              }
            }
          }
          break;
        }
        case 'set_behavior_mode': {
          this.setBehaviorMode(action.mode);
          break;
        }
        case 'move': {
          newSteps.push({ kind: 'move', x: action.x, y: action.y, z: action.z });
          break;
        }
        case 'place_blocks': {
          setAdditiveLabel(action.description);
          const sorted = [...action.blocks].sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z);
          for (const b of sorted) {
            pushPlace(b.x, b.y, b.z, b.type, b.shape, b.facing);
          }
          break;
        }
        case 'fill_box': {
          setAdditiveLabel(action.description);
          const { x1, y1, z1, x2, y2, z2, type, hollow, shape, facing } = action;
          for (let y = y1; y <= y2; y++) {
            for (let x = x1; x <= x2; x++) {
              const reverseZ = (x - x1) % 2 === 1;
              for (let zi = 0; zi <= z2 - z1; zi++) {
                const z = reverseZ ? z2 - zi : z1 + zi;
                if (hollow) {
                  const onWall =
                    x === x1 ||
                    x === x2 ||
                    z === z1 ||
                    z === z2 ||
                    y === y1 ||
                    y === y2;
                  if (!onWall) continue;
                }
                pushPlace(x, y, z, type, shape, facing);
              }
            }
          }
          break;
        }
        case 'remove_blocks': {
          const { x1, y1, z1, x2, y2, z2, onlyTypes, instant } = action;
          const isFluidOrFireOnly =
            Boolean(onlyTypes && onlyTypes.length > 0) &&
            onlyTypes!.every(
              (t) => t === 'water' || t === 'fire' || t === 'lava' || t === 'acid'
            );
          if (isFluidOrFireOnly || instant) {
            newSteps.push({
              kind: 'clear_fluid_box',
              x1,
              y1,
              z1,
              x2,
              y2,
              z2,
              onlyTypes,
              description: action.description,
            });
            break;
          }
          const allowedSet =
            onlyTypes && onlyTypes.length > 0 ? new Set<BlockType>(onlyTypes) : null;
          for (let y = y2; y >= y1; y--) {
            for (let x = x1; x <= x2; x++) {
              for (let z = z1; z <= z2; z++) {
                const cur = getVirtualEntry(x, y, z);
                if (cur && (!allowedSet || allowedSet.has(cur.type))) {
                  pushRemove(x, y, z);
                }
              }
            }
          }
          break;
        }
        case 'replace_blocks': {
          const { x1, y1, z1, x2, y2, z2, fromType, toType, shape } = action;
          for (let y = y1; y <= y2; y++) {
            for (let x = x1; x <= x2; x++) {
              for (let z = z1; z <= z2; z++) {
                const existing = getVirtualEntry(x, y, z);
                if (!existing) continue;
                if (fromType && existing.type !== fromType) continue;
                pushPlace(x, y, z, toType, shape);
              }
            }
          }
          break;
        }
        case 'fill_shape': {
          setAdditiveLabel(action.description);
          const { cx, cy, cz, radius, height, type, shape, hollow, axis, facing } = action;
          const r = Math.max(1, Math.min(64, radius));
          const h = Math.max(1, Math.min(56, height));
          const isHollow =
            hollow === true ||
            shape === 'hollow_cylinder' ||
            shape === 'hollow_dome' ||
            shape === 'hollow_sphere' ||
            shape === 'hollow_pyramid' ||
            shape === 'dome';

          if (shape === 'spiral_stair') {
            const innerR = Math.max(1, Math.floor(r * 0.25));
            for (let yOff = 0; yOff < h; yOff++) {
              const y = cy + yOff;
              if (y < 1 || y > WORLD_MAX_Y) break;
              // Central pillar
              for (let dx = -innerR + 1; dx <= innerR - 1; dx++) {
                for (let dz = -innerR + 1; dz <= innerR - 1; dz++) {
                  const x = cx + dx;
                  const z = cz + dz;
                  if (x >= WORLD_MIN_XZ && x <= WORLD_MAX_XZ && z >= WORLD_MIN_XZ && z <= WORLD_MAX_XZ) {
                    pushPlace(x, y, z, type);
                  }
                }
              }
              const theta = yOff * 0.42;
              const cosT = Math.cos(theta);
              const sinT = Math.sin(theta);
              for (let rad = innerR; rad <= r; rad++) {
                for (let w = -1; w <= 1; w++) {
                  const x = Math.round(cx + cosT * rad - sinT * w * 0.65);
                  const z = Math.round(cz + sinT * rad + cosT * w * 0.65);
                  if (x >= WORLD_MIN_XZ && x <= WORLD_MAX_XZ && z >= WORLD_MIN_XZ && z <= WORLD_MAX_XZ) {
                    pushPlace(x, y, z, type, w === 1 ? 'slab' : 'cube');
                  }
                }
              }
            }
            break;
          }

          if (shape === 'torus') {
            const majorR = Math.max(2, r * 0.72);
            const minorR = Math.max(1.2, Math.min(r * 0.28, h * 0.5));
            const tAxis = axis ?? 'y';
            const minY = tAxis === 'y' ? Math.max(1, Math.floor(cy - minorR - 1)) : Math.max(1, Math.floor(cy - majorR - minorR - 1));
            const maxY = tAxis === 'y' ? Math.min(WORLD_MAX_Y, Math.ceil(cy + minorR + 1)) : Math.min(WORLD_MAX_Y, Math.ceil(cy + majorR + minorR + 1));
            const boundXZ = Math.ceil(majorR + minorR + 1);
            for (let y = minY; y <= maxY; y++) {
              const dy = y - cy;
              for (let dx = -boundXZ; dx <= boundXZ; dx++) {
                for (let dz = -boundXZ; dz <= boundXZ; dz++) {
                  const x = cx + dx;
                  const z = cz + dz;
                  if (x < WORLD_MIN_XZ || x > WORLD_MAX_XZ || z < WORLD_MIN_XZ || z > WORLD_MAX_XZ) continue;
                  let q = 0;
                  let perp = 0;
                  if (tAxis === 'x') {
                    q = Math.hypot(dy, dz) - majorR;
                    perp = dx;
                  } else if (tAxis === 'z') {
                    q = Math.hypot(dx, dy) - majorR;
                    perp = dz;
                  } else {
                    q = Math.hypot(dx, dz) - majorR;
                    perp = dy;
                  }
                  const distTube = Math.hypot(q, perp);
                  const hit = hollow
                    ? distTube <= minorR + 0.35 && distTube >= minorR - 1.05
                    : distTube <= minorR + 0.35;
                  if (hit) pushPlace(x, y, z, type);
                }
              }
            }
            break;
          }

          const minY =
            shape === 'sphere' || shape === 'hollow_sphere'
              ? Math.max(1, cy - r)
              : shape === 'ellipsoid'
              ? Math.max(1, cy - Math.ceil(h * 0.5))
              : Math.max(1, cy);
          const maxY =
            shape === 'sphere' || shape === 'hollow_sphere' || shape === 'dome' || shape === 'hollow_dome'
              ? Math.min(WORLD_MAX_Y, cy + r)
              : Math.min(WORLD_MAX_Y, cy + h - 1);

          for (let y = minY; y <= maxY; y++) {
            for (let dx = -r; dx <= r; dx++) {
              const reverseZ = (dx + r) % 2 === 1;
              for (let zi = 0; zi <= 2 * r; zi++) {
                const dz = reverseZ ? r - zi : -r + zi;
                const x = cx + dx;
                const z = cz + dz;
                if (
                  x < WORLD_MIN_XZ ||
                  x > WORLD_MAX_XZ ||
                  z < WORLD_MIN_XZ ||
                  z > WORLD_MAX_XZ
                ) {
                  continue;
                }
                const distXZ = Math.hypot(dx, dz);
                let include = false;

                if (shape === 'cylinder' || shape === 'hollow_cylinder') {
                  include = isHollow
                    ? distXZ <= r + 0.35 && distXZ >= r - 1.0
                    : distXZ <= r + 0.35;
                } else if (shape === 'cone') {
                  const progress = h > 1 ? (y - cy) / (h - 1) : 0;
                  const layerR = Math.max(0.4, r * (1 - progress));
                  include = isHollow
                    ? distXZ <= layerR + 0.35 && (distXZ >= layerR - 1.0 || y === cy || y === maxY)
                    : distXZ <= layerR + 0.35;
                } else if (shape === 'dome' || shape === 'hollow_dome') {
                  const dy = y - cy;
                  const d3 = Math.hypot(dx, dy, dz);
                  include = dy >= 0 && (isHollow ? d3 <= r + 0.35 && d3 >= r - 1.15 : d3 <= r + 0.35);
                } else if (shape === 'sphere' || shape === 'hollow_sphere') {
                  const dy = y - cy;
                  const d3 = Math.hypot(dx, dy, dz);
                  include = isHollow
                    ? d3 <= r + 0.35 && d3 >= r - 1.15
                    : d3 <= r + 0.35;
                } else if (shape === 'ellipsoid') {
                  const ry = Math.max(1, h * 0.5);
                  const dy = y - cy;
                  const norm = Math.sqrt((dx * dx) / (r * r) + (dz * dz) / (r * r) + (dy * dy) / (ry * ry));
                  include = isHollow ? norm <= 1.04 && norm >= 0.82 : norm <= 1.04;
                } else if (shape === 'pyramid' || shape === 'hollow_pyramid') {
                  const progress = h > 1 ? (y - cy) / (h - 1) : 0;
                  const halfSpan = Math.max(0, r * (1 - progress));
                  const boxDist = Math.max(Math.abs(dx), Math.abs(dz));
                  include = isHollow
                    ? boxDist <= halfSpan + 0.35 && (boxDist >= halfSpan - 1.0 || y === cy || y === maxY)
                    : boxDist <= halfSpan + 0.35;
                } else if (shape === 'arch') {
                  const alongX = facing === 'e' || facing === 'w';
                  const spanCoord = alongX ? dz : dx;
                  const depthCoord = alongX ? dx : dz;
                  const dy = y - cy;
                  const straightH = Math.max(1, Math.floor(h * 0.45));
                  const archR = Math.max(1, r);
                  const thickness = Math.max(1.5, Math.min(3, Math.ceil(r * 0.25)));
                  const inDepth = Math.abs(depthCoord) <= Math.max(1, Math.floor(thickness));
                  if (inDepth) {
                    if (dy <= straightH) {
                      include = Math.abs(spanCoord) <= archR + 0.35 && Math.abs(spanCoord) >= archR - 1.35;
                    } else {
                      const dArch = Math.hypot(spanCoord, dy - straightH);
                      include = dArch <= archR + 0.35 && dArch >= archR - 1.35;
                    }
                  }
                } else if (shape === 'prism') {
                  const alongX = facing === 'e' || facing === 'w';
                  const slopeCoord = alongX ? Math.abs(dz) : Math.abs(dx);
                  const progress = h > 1 ? (y - cy) / (h - 1) : 0;
                  const halfWidth = Math.max(0.4, r * (1 - progress));
                  include = isHollow
                    ? slopeCoord <= halfWidth + 0.35 &&
                      (slopeCoord >= halfWidth - 1.0 || Math.abs(alongX ? dx : dz) >= r - 0.5 || y === cy)
                    : slopeCoord <= halfWidth + 0.35;
                }

                if (include) {
                  pushPlace(x, y, z, type);
                }
              }
            }
          }
          break;
        }
        case 'learn_memory': {
          this.onLearnMemory?.(action.fact, action.category);
          break;
        }
        case 'spawn_invention': {
          newSteps.push({ kind: 'spawn_invention', action });
          break;
        }
        case 'create_contraption': {
          newSteps.push({ kind: 'create_contraption', action });
          break;
        }
        case 'control_contraption': {
          newSteps.push({ kind: 'control_contraption', action });
          break;
        }
        case 'spawn_bot': {
          newSteps.push({ kind: 'spawn_bot', action });
          break;
        }
        case 'command_bots': {
          newSteps.push({ kind: 'command_bots', action });
          break;
        }
        case 'spawn_creature': {
          newSteps.push({ kind: 'spawn_creature', action });
          break;
        }
        case 'command_creatures': {
          newSteps.push({ kind: 'command_creatures', action });
          break;
        }
        case 'set_weather': {
          newSteps.push({
            kind: 'set_weather',
            weather: action.weather,
            extinguishFires: action.extinguishFires,
            reason: action.reason,
          });
          break;
        }
        case 'clear_elements': {
          newSteps.push({ kind: 'clear_elements', action });
          break;
        }
        case 'detonate': {
          newSteps.push({ kind: 'detonate', action });
          break;
        }
        case 'use_switch': {
          newSteps.push({
            kind: 'use_switch',
            x: action.x,
            y: action.y,
            z: action.z,
            description: action.description,
          });
          break;
        }
        case 'use_device': {
          newSteps.push({ kind: 'use_device', action });
          break;
        }
        case 'pick_up': {
          newSteps.push({
            kind: 'pick_up',
            x: action.x,
            y: action.y,
            z: action.z,
            description: action.description,
          });
          break;
        }
        case 'drop_item': {
          newSteps.push({
            kind: 'drop_item',
            x: action.x,
            y: action.y,
            z: action.z,
            facing: action.facing,
            description: action.description,
          });
          break;
        }
        case 'look_at_player': {
          newSteps.push({ kind: 'look_at_player' });
          break;
        }
        case 'gesture': {
          newSteps.push({
            kind: 'gesture',
            gesture: action.gesture,
            targetX: action.targetX,
            targetZ: action.targetZ,
          });
          break;
        }
        case 'wave': {
          newSteps.push({ kind: 'gesture', gesture: 'wave' });
          break;
        }
      }
    }

    // Ensure every iron_door spans at least 2 vertical blocks (passable doorway height)
    const doorAutoAdditions: QueuedStep[] = [];
    for (const st of newSteps) {
      if (st.kind !== 'place' || st.type !== 'iron_door') continue;
      const below = getVirtualEntry(st.x, st.y - 1, st.z);
      if (below?.type === 'iron_door') continue;
      const aboveY = st.y + 1;
      if (aboveY > WORLD_MAX_Y) continue;
      const above = getVirtualEntry(st.x, aboveY, st.z);
      if (above?.type !== 'iron_door' && !this.queuedCoordSet.has(vKey(st.x, aboveY, st.z))) {
        const resolvedFacing = st.facing ?? 'n';
        virtualBlocks.set(vKey(st.x, aboveY, st.z), {
          type: 'iron_door',
          shape: 'cube',
          facing: resolvedFacing,
        });
        this.queuedCoordSet.add(vKey(st.x, aboveY, st.z));
        doorAutoAdditions.push({
          kind: 'place',
          x: st.x,
          y: aboveY,
          z: st.z,
          type: 'iron_door',
          shape: 'cube',
          facing: resolvedFacing,
        });
        blockOpsCount++;
      }
    }
    if (doorAutoAdditions.length > 0) {
      newSteps.push(...doorAutoAdditions);
    }

    const optimizedSteps = this.optimizeBuildStepsOrder(
      newSteps,
      this.group.position.x,
      this.group.position.z,
      world,
      preExistingQueued
    );
    blockOpsCount = 0;
    for (const st of optimizedSteps) {
      if (st.kind === 'place' || st.kind === 'remove') blockOpsCount++;
    }

    if (optimizedSteps.length > 0) {
      // Mid-task urgent/interactive/small follow-ups execute at the FRONT immediately instead of waiting behind thousands of old blocks!
      const isQuickOrInteractiveOnly =
        blockOpsCount <= 480 &&
        optimizedSteps.every(
          (s) =>
            s.kind === 'move' ||
            s.kind === 'use_switch' ||
            s.kind === 'use_device' ||
            s.kind === 'pick_up' ||
            s.kind === 'drop_item' ||
            s.kind === 'spawn_invention' ||
            s.kind === 'create_contraption' ||
            s.kind === 'control_contraption' ||
            s.kind === 'spawn_bot' ||
            s.kind === 'command_bots' ||
            s.kind === 'spawn_creature' ||
            s.kind === 'command_creatures' ||
            s.kind === 'set_weather' ||
            s.kind === 'detonate' ||
            s.kind === 'gesture' ||
            s.kind === 'look_at_player' ||
            s.kind === 'place' ||
            s.kind === 'remove'
        );
      const shouldPrepend =
        wasRunning && (options?.priority === 'front' || (options?.priority !== 'append' && isQuickOrInteractiveOnly));

      if (shouldPrepend) {
        this.queue.unshift(...optimizedSteps);
      } else {
        this.queue.push(...optimizedSteps);
      }

      this.totalBatchBlocks += blockOpsCount;
      const prog =
        this.totalBatchBlocks > 0
          ? Math.min(1, this.processedBatchBlocks / this.totalBatchBlocks)
          : 0;
      this.emitStatus(
        true,
        wasRunning
          ? `Building (${this.processedBatchBlocks}/${this.totalBatchBlocks})`
          : blockOpsCount > 0
          ? `Building (${blockOpsCount} blocks)`
          : 'Working',
        prog
      );
    }
  }

  private isDetailOrAttachmentBlock(type: BlockType): boolean {
    const meta = BLOCK_CATALOG[type];
    return (
      !meta.solid ||
      type === 'iron_door' ||
      type === 'redstone_lamp' ||
      type === 'ceiling_bulb' ||
      type === 'led_panel' ||
      type === 'redstone_piston' ||
      type === 'redstone_repeater' ||
      type === 'redstone_lever' ||
      type === 'redstone_button' ||
      type === 'redstone_plate' ||
      type === 'redstone_torch' ||
      type === 'redstone_wire' ||
      type === 'spring_pad' ||
      type === 'fan_rotor' ||
      type === 'nuke_core' ||
      type === 'water' ||
      type === 'lava' ||
      type === 'acid'
    );
  }

  private optimizeBuildStepsOrder(
    rawSteps: QueuedStep[],
    startX: number,
    startZ: number,
    world: VoxelWorld,
    preExistingQueued: Set<string>
  ): QueuedStep[] {
    if (rawSteps.length <= 1) return rawSteps;

    type BlockStep = Extract<QueuedStep, { kind: 'place' | 'remove' }>;
    const result: QueuedStep[] = [];
    let refX = startX;
    let refZ = startZ;
    let segment: BlockStep[] = [];

    const flushSegment = () => {
      if (segment.length === 0) return;

      // 1. Collapse repeated operations on the exact same (x, y, z) to the final intended action
      const dedup = new Map<string, BlockStep>();
      for (const st of segment) {
        dedup.set(`${st.x},${st.y},${st.z}`, st);
      }

      const SECTOR_SIZE = 10;
      interface SectorBucket {
        cx: number;
        cz: number;
        steps: BlockStep[];
      }

      const removeBuckets = new Map<string, SectorBucket>();
      const placeBuckets = new Map<string, SectorBucket>();

      const addToBucket = (map: Map<string, SectorBucket>, st: BlockStep) => {
        const sx = Math.floor(st.x / SECTOR_SIZE);
        const sz = Math.floor(st.z / SECTOR_SIZE);
        const key = `${sx},${sz}`;
        let bucket = map.get(key);
        if (!bucket) {
          bucket = { cx: 0, cz: 0, steps: [] };
          map.set(key, bucket);
        }
        bucket.steps.push(st);
      };

      for (const [coordKey, st] of dedup.entries()) {
        if (st.kind === 'remove' && !world.getBlock(st.x, st.y, st.z) && !preExistingQueued.has(coordKey)) {
          this.queuedCoordSet.delete(coordKey);
          continue;
        }
        if (st.kind === 'remove') {
          addToBucket(removeBuckets, st);
        } else {
          addToBucket(placeBuckets, st);
        }
      }

      const tourBuckets = (
        map: Map<string, SectorBucket>,
        sortBucketSteps: (steps: BlockStep[]) => BlockStep[]
      ) => {
        if (map.size === 0) return;
        const list = Array.from(map.values());
        for (const b of list) {
          let sx = 0;
          let sz = 0;
          for (const st of b.steps) {
            sx += st.x;
            sz += st.z;
          }
          b.cx = sx / b.steps.length;
          b.cz = sz / b.steps.length;
        }

        // Nearest-neighbor sector tour so one whole side/zone finishes cleanly before moving on
        while (list.length > 0) {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < list.length; i++) {
            const d = Math.hypot(list[i].cx - refX, list[i].cz - refZ);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }
          const chosen = list[bestIdx];
          list[bestIdx] = list[list.length - 1];
          list.pop();

          const ordered = sortBucketSteps(chosen.steps);
          for (const st of ordered) {
            result.push(st);
          }
          if (ordered.length > 0) {
            const tail = ordered[ordered.length - 1];
            refX = tail.x;
            refZ = tail.z;
          } else {
            refX = chosen.cx;
            refZ = chosen.cz;
          }
        }
      };

      // Clearances first (top-to-bottom per sector)
      tourBuckets(removeBuckets, (steps) =>
        steps.sort((a, b) => {
          if (b.y !== a.y) return b.y - a.y;
          if (a.x !== b.x) return a.x - b.x;
          return (a.x & 1) === 0 ? a.z - b.z : b.z - a.z;
        })
      );

      // Placements per sector: bottom-to-top structural solids first, then details/redstone/liquids in the SAME sector
      tourBuckets(placeBuckets, (steps) => {
        const structural: BlockStep[] = [];
        const details: BlockStep[] = [];
        for (const st of steps) {
          if (st.kind === 'place' && this.isDetailOrAttachmentBlock(st.type)) {
            details.push(st);
          } else {
            structural.push(st);
          }
        }
        const cmpBottomUpSnake = (a: BlockStep, b: BlockStep) => {
          if (a.y !== b.y) return a.y - b.y;
          if (a.x !== b.x) return a.x - b.x;
          return (a.x & 1) === 0 ? a.z - b.z : b.z - a.z;
        };
        structural.sort(cmpBottomUpSnake);
        details.sort(cmpBottomUpSnake);
        return structural.length > 0 && details.length > 0
          ? [...structural, ...details]
          : structural.length > 0
          ? structural
          : details;
      });

      segment = [];
    };

    for (const st of rawSteps) {
      if (st.kind === 'place' || st.kind === 'remove') {
        segment.push(st);
      } else {
        flushSegment();
        result.push(st);
        if (st.kind === 'move' || st.kind === 'use_switch' || st.kind === 'pick_up' || st.kind === 'drop_item') {
          refX = st.x;
          refZ = st.z;
        } else if (
          st.kind === 'spawn_invention' ||
          st.kind === 'create_contraption' ||
          st.kind === 'spawn_bot' ||
          st.kind === 'spawn_creature'
        ) {
          refX = st.action.x;
          refZ = st.action.z;
        }
      }
    }
    flushSegment();

    return result;
  }

  private cleanupScaffolds(world: VoxelWorld) {
    if (this.tempScaffolds.length === 0) return;
    let removed = false;
    for (let i = this.tempScaffolds.length - 1; i >= 0; i--) {
      const s = this.tempScaffolds[i];
      if (!this.queuedCoordSet.has(`${s.x},${s.y},${s.z}`)) {
        if (world.removeBlock(s.x, s.y, s.z)) {
          removed = true;
        }
      }
    }
    this.tempScaffolds.length = 0;
    if (removed) {
      world.syncMeshes();
    }
  }

  public cancelQueue(world: VoxelWorld, silent = false) {
    const remainingSkipped = this.queue.filter(
      (s) => s.kind === 'place' || s.kind === 'remove'
    ).length;
    this.finalizeTaskStats(world, 'interrupted', remainingSkipped);

    this.queue.length = 0;
    this.buildCursorMesh.visible = false;
    this.syncCarriedVisual();
    this.buildTargetAimY = null;
    this.cleanupScaffolds(world);
    this.queuedCoordSet.clear();
    if (this.activeUndoLog.length > 0) {
      world.pushUndoBatch(this.activeUndoLog);
      this.activeUndoLog = [];
    }
    this.totalBatchBlocks = 0;
    this.processedBatchBlocks = 0;
    this.midCheckpointFired = false;
    this.activeBuildLabel = '';
    this.buildCenterCount = 0;
    this.buildCenterSumX = 0;
    this.buildCenterSumY = 0;
    this.buildCenterSumZ = 0;
    this.approachBlocked = false;
    this.moveStuckTimer = 0;
    this.breachAttempts = 0;
    this.progressProbeTimer = 0;
    this.workStagnationTimer = 0;
    this.recoveryStage = 0;
    this.navProbeTimer = 0;
    this.navRefDist = Infinity;
    this.navRefKey = '';
    this.lastBuildApproachDist = Infinity;
    this.buildApproachProbeTimer = 0;
    this.verticalBlockedTimer = 0;
    this.activePath.length = 0;
    this.activePathGoalKey = '';
    this.builderHoverActive = false;
    this.isFlyingThisFrame = false;
    if (!silent) {
      this.emitStatus(false, 'Stopped', 1);
    }
  }

  public isBusy(): boolean {
    return this.queue.length > 0 || this.isThinking;
  }

  private lastStatusEmitKey = '';

  private emitStatus(busy: boolean, label: string, progress: number) {
    const pct = Math.round(progress * 100);
    const key = `${busy ? 1 : 0}|${label}|${pct}`;
    if (key === this.lastStatusEmitKey) return;
    this.lastStatusEmitKey = key;
    this.onStatusChange?.({ busy, label, progress });
  }

  private collidesAt(px: number, py: number, pz: number, world: VoxelWorld): boolean {
    const r = 0.26;
    const h = 1.75;
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minY = Math.round(py + 0.12);
    const maxY = Math.round(py + h - 0.08);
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
    if (this.extraCollidesAt?.(px, py, pz, r, h)) {
      return true;
    }
    return false;
  }

  private findFloorBelow(px: number, py: number, pz: number, world: VoxelWorld): number {
    const r = 0.24;
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);
    const startY = Math.min(WORLD_MAX_Y, Math.round(py - 0.2));
    for (let y = startY; y >= 0; y--) {
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (world.isSolidAt(x, y, z)) {
            return y + 0.5;
          }
        }
      }
    }
    return 0.5;
  }

  private tryMoveHorizontal(
    stepX: number,
    stepZ: number,
    world: VoxelWorld,
    avoidPos?: THREE.Vector3
  ): boolean {
    let moved = false;
    const curY = this.group.position.y;
    const minPlayerSep = 0.76;
    const hitsAvoid = (cx: number, cy: number, cz: number): boolean => {
      if (!avoidPos) return false;
      if (Math.abs(cy - avoidPos.y) >= 1.7) return false;
      const nextDist = Math.hypot(cx - avoidPos.x, cz - avoidPos.z);
      const curDist = Math.hypot(
        this.group.position.x - avoidPos.x,
        this.group.position.z - avoidPos.z
      );
      return nextDist < minPlayerSep && nextDist < curDist;
    };

    const nx = THREE.MathUtils.clamp(
      this.group.position.x + stepX,
      WORLD_MIN_XZ,
      WORLD_MAX_XZ
    );
    if (!this.collidesAt(nx, curY, this.group.position.z, world) && !hitsAvoid(nx, curY, this.group.position.z)) {
      if (Math.abs(nx - this.group.position.x) > 0.0005) moved = true;
      this.group.position.x = nx;
    } else if (
      !this.collidesAt(nx, curY + 1.0, this.group.position.z, world) &&
      !hitsAvoid(nx, curY + 1.0, this.group.position.z)
    ) {
      this.group.position.x = nx;
      this.group.position.y = curY + 1.0;
      moved = true;
    }

    const updatedY = this.group.position.y;
    const nz = THREE.MathUtils.clamp(
      this.group.position.z + stepZ,
      WORLD_MIN_XZ,
      WORLD_MAX_XZ
    );
    if (!this.collidesAt(this.group.position.x, updatedY, nz, world) && !hitsAvoid(this.group.position.x, updatedY, nz)) {
      if (Math.abs(nz - this.group.position.z) > 0.0005) moved = true;
      this.group.position.z = nz;
    } else if (
      !this.collidesAt(this.group.position.x, updatedY + 1.0, nz, world) &&
      !hitsAvoid(this.group.position.x, updatedY + 1.0, nz)
    ) {
      this.group.position.z = nz;
      this.group.position.y = updatedY + 1.0;
      moved = true;
    }

    return moved;
  }

  private smartSteerMove(
    dirX: number,
    dirZ: number,
    stepDist: number,
    world: VoxelWorld,
    avoidPos?: THREE.Vector3
  ): boolean {
    const mag = Math.hypot(dirX, dirZ);
    if (mag < 0.0001 || stepDist <= 0.0001) return false;
    const ux = dirX / mag;
    const uz = dirZ / mag;

    const startX = this.group.position.x;
    const startY = this.group.position.y;
    const startZ = this.group.position.z;

    this.tryMoveHorizontal(ux * stepDist, uz * stepDist, world, avoidPos);
    const directMoved = Math.hypot(
      this.group.position.x - startX,
      this.group.position.z - startZ
    );
    if (directMoved >= stepDist * 0.42) {
      return true;
    }

    // Direct path was substantially blocked — reset and probe multi-angle steering fan
    this.group.position.set(startX, startY, startZ);
    const s = this.wallFollowSign;
    const angleDegs = [
      30 * s,
      58 * s,
      -32 * s,
      88 * s,
      -62 * s,
      115 * s,
      -92 * s,
      -122 * s,
    ];
    for (const deg of angleDegs) {
      const rad = THREE.MathUtils.degToRad(deg);
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const rx = ux * cosA - uz * sinA;
      const rz = ux * sinA + uz * cosA;
      this.group.position.set(startX, startY, startZ);
      this.tryMoveHorizontal(rx * stepDist, rz * stepDist, world, avoidPos);
      const distMoved = Math.hypot(
        this.group.position.x - startX,
        this.group.position.z - startZ
      );
      if (distMoved >= stepDist * 0.35) {
        if (Math.sign(deg) !== s) {
          this.wallFollowSign = deg >= 0 ? 1 : -1;
        }
        return true;
      }
    }

    // Restore if completely wedged so higher-level breach/jump escape triggers cleanly
    this.group.position.set(startX, startY, startZ);
    return false;
  }

  private tryAirFlyMove(
    dirX: number,
    dirZ: number,
    stepDist: number,
    world: VoxelWorld
  ): boolean {
    const mag = Math.hypot(dirX, dirZ);
    if (mag < 0.0001 || stepDist <= 0.0001) return false;
    const ux = dirX / mag;
    const uz = dirZ / mag;

    const curX = this.group.position.x;
    const curY = this.group.position.y;
    const curZ = this.group.position.z;

    const tryOffset = (ox: number, oz: number, yOffset = 0): boolean => {
      const nx = THREE.MathUtils.clamp(curX + ox, WORLD_MIN_XZ, WORLD_MAX_XZ);
      const ny = THREE.MathUtils.clamp(curY + yOffset, 1, WORLD_MAX_Y - 1);
      const nz = THREE.MathUtils.clamp(curZ + oz, WORLD_MIN_XZ, WORLD_MAX_XZ);
      if (!this.collidesAt(nx, ny, nz, world)) {
        this.group.position.set(nx, ny, nz);
        return true;
      }
      return false;
    };

    if (tryOffset(ux * stepDist, uz * stepDist)) return true;

    const angles = [32, -32, 65, -65, 95, -95, 130, -130];
    for (const deg of angles) {
      const rad = THREE.MathUtils.degToRad(deg);
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const rx = ux * cosA - uz * sinA;
      const rz = ux * sinA + uz * cosA;
      if (tryOffset(rx * stepDist, rz * stepDist)) return true;
    }

    // Climb smoothly over wall if all horizontal air vectors are blocked
    const climb = Math.min(1.8, stepDist * 0.8 + 0.6);
    if (tryOffset(ux * stepDist * 0.65, uz * stepDist * 0.65, climb)) return true;
    return tryOffset(0, 0, climb);
  }

  private isTileWalkable(
    tx: number,
    tz: number,
    curY: number,
    world: VoxelWorld
  ): { floorY: number; isDoor: boolean; isWater: boolean } | null {
    if (tx < WORLD_MIN_XZ || tx > WORLD_MAX_XZ || tz < WORLD_MIN_XZ || tz > WORLD_MAX_XZ) {
      return null;
    }
    const baseFeetY = Math.round(curY);
    for (const dy of [0, 1, -1, -2]) {
      const feetY = baseFeetY + dy;
      if (feetY < 1 || feetY + 1 > WORLD_MAX_Y) continue;
      const groundBlk = world.getBlock(tx, feetY - 1, tz);
      const isWater = groundBlk?.type === 'water';
      const hasFloor = Boolean(groundBlk && (BLOCK_CATALOG[groundBlk.type].solid || isWater));
      if (!hasFloor) continue;

      const atFeet = world.getBlock(tx, feetY, tz);
      const atHead = world.getBlock(tx, feetY + 1, tz);
      const feetDoor = atFeet?.type === 'iron_door';
      const headDoor = atHead?.type === 'iron_door';
      const feetBlocked = Boolean(atFeet && BLOCK_CATALOG[atFeet.type].solid && !feetDoor);
      const headBlocked = Boolean(atHead && BLOCK_CATALOG[atHead.type].solid && !headDoor);
      if (!feetBlocked && !headBlocked) {
        return { floorY: feetY - 0.5, isDoor: feetDoor || headDoor, isWater };
      }
    }
    return null;
  }

  private findWalkPath(
    goalX: number,
    goalZ: number,
    world: VoxelWorld,
    stopWithinDist = 0.8
  ): Array<{ x: number; z: number }> {
    const startX = Math.round(this.group.position.x);
    const startZ = Math.round(this.group.position.z);
    const gx = THREE.MathUtils.clamp(Math.round(goalX), WORLD_MIN_XZ, WORLD_MAX_XZ);
    const gz = THREE.MathUtils.clamp(Math.round(goalZ), WORLD_MIN_XZ, WORLD_MAX_XZ);

    if (Math.hypot(gx - startX, gz - startZ) <= Math.max(1.2, stopWithinDist)) {
      return [];
    }

    const pad = Math.min(34, Math.max(18, Math.round(Math.hypot(gx - startX, gz - startZ) * 0.45) + 14));
    const minX = Math.max(WORLD_MIN_XZ, Math.min(startX, gx) - pad);
    const maxX = Math.min(WORLD_MAX_XZ, Math.max(startX, gx) + pad);
    const minZ = Math.max(WORLD_MIN_XZ, Math.min(startZ, gz) - pad);
    const maxZ = Math.min(WORLD_MAX_XZ, Math.max(startZ, gz) + pad);

    const key = (x: number, z: number) => `${x},${z}`;
    const startKey = key(startX, startZ);

    interface PathNode {
      x: number;
      z: number;
      y: number;
      g: number;
      f: number;
    }

    const open: PathNode[] = [
      {
        x: startX,
        z: startZ,
        y: this.group.position.y,
        g: 0,
        f: Math.hypot(gx - startX, gz - startZ),
      },
    ];
    const bestG = new Map<string, number>([[startKey, 0]]);
    const cameFrom = new Map<string, string>();
    const coordsByKey = new Map<string, { x: number; z: number }>([
      [startKey, { x: startX, z: startZ }],
    ]);

    let closestKey = startKey;
    let closestDist = Math.hypot(gx - startX, gz - startZ);
    const dirs: Array<[number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.42],
      [1, -1, 1.42],
      [-1, 1, 1.42],
      [-1, -1, 1.42],
    ];

    let expansions = 0;
    let reachedKey: string | null = null;

    while (open.length > 0 && expansions < 2400) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const cur = open[bestIdx];
      open[bestIdx] = open[open.length - 1];
      open.pop();

      const curKey = key(cur.x, cur.z);
      const distGoal = Math.hypot(gx - cur.x, gz - cur.z);
      if (distGoal < closestDist) {
        closestDist = distGoal;
        closestKey = curKey;
      }
      if (distGoal <= Math.max(1.0, stopWithinDist)) {
        reachedKey = curKey;
        break;
      }
      if (cur.g > (bestG.get(curKey) ?? Infinity) + 0.01) continue;
      expansions++;

      for (const [dx, dz, stepCost] of dirs) {
        const nx = cur.x + dx;
        const nz = cur.z + dz;
        if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
        // Prevent diagonal corner-cutting through solid walls
        if (dx !== 0 && dz !== 0) {
          if (
            !this.isTileWalkable(cur.x + dx, cur.z, cur.y, world) ||
            !this.isTileWalkable(cur.x, cur.z + dz, cur.y, world)
          ) {
            continue;
          }
        }
        const walkInfo = this.isTileWalkable(nx, nz, cur.y, world);
        if (!walkInfo) continue;

        const extraCost =
          (walkInfo.isWater ? 2.8 : 0) +
          (walkInfo.isDoor ? 0.6 : 0) +
          Math.abs(walkInfo.floorY - cur.y) * 0.25;
        const ng = cur.g + stepCost + extraCost;
        const nk = key(nx, nz);
        if (ng < (bestG.get(nk) ?? Infinity)) {
          bestG.set(nk, ng);
          cameFrom.set(nk, curKey);
          coordsByKey.set(nk, { x: nx, z: nz });
          open.push({
            x: nx,
            z: nz,
            y: walkInfo.floorY,
            g: ng,
            f: ng + Math.hypot(gx - nx, gz - nz) * 1.15,
          });
        }
      }
    }

    const endKey = reachedKey ?? (closestKey !== startKey ? closestKey : null);
    if (!endKey) return [];

    const path: Array<{ x: number; z: number }> = [];
    let trace: string | undefined = endKey;
    while (trace && trace !== startKey) {
      const pt = coordsByKey.get(trace);
      if (pt) path.push(pt);
      trace = cameFrom.get(trace);
    }
    path.reverse();
    return path;
  }

  private tryAutoOpenDoorAhead(dirX: number, dirZ: number, world: VoxelWorld) {
    if (this.doorAutoOpenCooldown > 0) return;
    const len = Math.hypot(dirX, dirZ);
    const ux = len > 0.01 ? dirX / len : 0;
    const uz = len > 0.01 ? dirZ / len : 0;
    const py = Math.round(this.group.position.y);
    for (const d of [0.85, 1.55]) {
      const cx = Math.round(this.group.position.x + ux * d);
      const cz = Math.round(this.group.position.z + uz * d);
      for (const dy of [0, 1]) {
        const blk = world.getBlock(cx, py + dy, cz);
        if (blk?.type === 'iron_door' && !blk.powered) {
          this.onUseBlock?.(cx, py + dy, cz);
          this.doorAutoOpenCooldown = 0.45;
          return;
        }
      }
    }
  }

  private moveAlongPathOrSteer(
    goalX: number,
    goalZ: number,
    stepDist: number,
    stopWithinDist: number,
    world: VoxelWorld,
    avoidPos?: THREE.Vector3
  ): { moved: boolean; aimX: number; aimZ: number } {
    const dx = goalX - this.group.position.x;
    const dz = goalZ - this.group.position.z;
    const directDist = Math.hypot(dx, dz);

    this.tryAutoOpenDoorAhead(dx, dz, world);

    // Try fast straight steer if clear ahead or very close
    const goalKey = `${Math.round(goalX)},${Math.round(goalZ)},${stopWithinDist.toFixed(1)}`;
    if (this.activePathGoalKey !== goalKey || this.pathReplanCooldown <= 0) {
      if (directDist > 2.2) {
        const computed = this.findWalkPath(goalX, goalZ, world, stopWithinDist);
        if (computed.length > 0) {
          this.activePath = computed;
          this.activePathGoalKey = goalKey;
          this.pathReplanCooldown = 0.85;
        } else {
          this.activePath.length = 0;
          this.pathReplanCooldown = 0.4;
        }
      } else {
        this.activePath.length = 0;
      }
    }

    while (this.activePath.length > 0) {
      const wp = this.activePath[0];
      if (Math.hypot(wp.x - this.group.position.x, wp.z - this.group.position.z) < 0.65) {
        this.activePath.shift();
      } else {
        break;
      }
    }

    const wp = this.activePath[0];
    const targetX = wp ? wp.x : goalX;
    const targetZ = wp ? wp.z : goalZ;
    const wx = targetX - this.group.position.x;
    const wz = targetZ - this.group.position.z;

    this.tryAutoOpenDoorAhead(wx, wz, world);
    const moved = this.smartSteerMove(wx, wz, stepDist, world, avoidPos);
    if (!moved && wp) {
      // Force quick A* replan on next tick if cached waypoint got blocked
      this.activePath.length = 0;
      this.pathReplanCooldown = 0;
    }
    return { moved, aimX: wx, aimZ: wz };
  }

  public pushBy(
    pushX: number,
    pushZ: number,
    world: VoxelWorld,
    playerForwardX = 0,
    playerForwardZ = 0
  ): boolean {
    const startX = this.group.position.x;
    const startZ = this.group.position.z;
    const mag = Math.hypot(pushX, pushZ);
    if (mag < 0.0001) return false;

    const nx = pushX / mag;
    const nz = pushZ / mag;

    // Slight lateral sidestep bias when bumped straight-on so companion smoothly steps aside
    const sideDot = -nz * playerForwardX + nx * playerForwardZ;
    const sideSign = sideDot >= 0 ? 1 : -1;
    const lateralScale = Math.min(0.09, Math.max(0.035, mag * 0.65));

    let moved = this.tryMoveHorizontal(
      pushX + -nz * sideSign * lateralScale * 0.35,
      pushZ + nx * sideSign * lateralScale * 0.35,
      world
    );
    const actualDist = Math.hypot(
      this.group.position.x - startX,
      this.group.position.z - startZ
    );

    if (!moved || actualDist < mag * 0.4) {
      const altA = this.tryMoveHorizontal(
        -nz * sideSign * lateralScale + pushX * 0.25,
        nx * sideSign * lateralScale + pushZ * 0.25,
        world
      );
      if (altA) {
        moved = true;
      } else if (
        this.tryMoveHorizontal(
          nz * sideSign * lateralScale + pushX * 0.25,
          -nx * sideSign * lateralScale + pushZ * 0.25,
          world
        )
      ) {
        moved = true;
      }
    }

    if (moved) {
      this.shoveYieldTimer = 0.45;
      this.shovedThisFrame = true;
      this.roamTimer = Math.max(this.roamTimer, 1.3);
      this.walkPhase += 0.26;
      this.curiousLookYaw = THREE.MathUtils.clamp(-sideSign * 0.28, -0.4, 0.4);
    }
    return moved;
  }

  public launchByBlast(vx: number, vy: number, vz: number, panicSec = 3.2) {
    this.blastVel.set(vx, Math.max(this.blastVel.y, vy), vz);
    this.panicTimer = Math.max(this.panicTimer, panicSec);
    const spd = Math.hypot(vx, vz);
    if (spd > 0.25) {
      this.panicYaw = Math.atan2(vx, vz);
      this.group.rotation.y = this.panicYaw;
    }
    this.activePath.length = 0;
    this.builderHoverActive = false;
    this.pilotOnGround = false;
  }

  public isTrapped(world: VoxelWorld): boolean {
    const px = this.group.position.x;
    const py = this.group.position.y;
    const pz = this.group.position.z;
    const dirs: Array<[number, number]> = [
      [0.65, 0],
      [-0.65, 0],
      [0, 0.65],
      [0, -0.65],
    ];
    for (const [dx, dz] of dirs) {
      const canFlat = !this.collidesAt(px + dx, py, pz + dz, world);
      const canStep = !this.collidesAt(px + dx, py + 1.0, pz + dz, world);
      if (canFlat || canStep) return false;
    }
    return true;
  }

  private tryBreachEscape(
    dirX: number,
    dirZ: number,
    world: VoxelWorld,
    allowTunnelCarve = false
  ): boolean {
    const px = Math.round(this.group.position.x);
    const py = Math.round(this.group.position.y);
    const pz = Math.round(this.group.position.z);
    const len = Math.hypot(dirX, dirZ);
    const nx = len > 0.01 ? dirX / len : 0;
    const nz = len > 0.01 ? dirZ / len : 1;

    // Candidate escape directions: primary forward, diagonals, sides, then upward climb
    const candidates: Array<[number, number]> = [];
    const primaryX = Math.round(nx);
    const primaryZ = Math.round(nz);
    if (primaryX !== 0 || primaryZ !== 0) {
      candidates.push([primaryX, primaryZ]);
    }
    if (Math.abs(nx) >= Math.abs(nz)) {
      candidates.push([nx >= 0 ? 1 : -1, 0], [0, 1], [0, -1], [nx >= 0 ? -1 : 1, 0]);
    } else {
      candidates.push([0, nz >= 0 ? 1 : -1], [1, 0], [-1, 0], [0, nz >= 0 ? -1 : 1]);
    }

    let modified = false;
    const breakIfSolid = (bx: number, by: number, bz: number) => {
      if (by <= 0 || by > WORLD_MAX_Y) return false;
      const existing = world.getBlock(bx, by, bz);
      if (!existing || !BLOCK_CATALOG[existing.type].solid) return false;
      const k = `${bx},${by},${bz}`;
      if (world.removeBlock(bx, by, bz, this.activeUndoLog)) {
        if (
          !allowTunnelCarve &&
          existing.byAI &&
          !this.queuedCoordSet.has(k) &&
          existing.type !== 'leaves'
        ) {
          this.tempBreachedBlocks.push({
            x: bx,
            y: by,
            z: bz,
            type: existing.type,
            shape: existing.shape,
            facing: existing.facing ?? 'n',
          });
        }
        this.onBlockEffect?.(bx, by, bz, BLOCK_CATALOG[existing.type].color);
        modified = true;
        return true;
      }
      return false;
    };

    for (const [ox, oz] of candidates) {
      const tx = px + ox;
      const tz = pz + oz;
      if (tx < WORLD_MIN_XZ || tx > WORLD_MAX_XZ || tz < WORLD_MIN_XZ || tz > WORLD_MAX_XZ) {
        continue;
      }
      const brokeFeet = breakIfSolid(tx, py, tz);
      const brokeHead = breakIfSolid(tx, py + 1, tz);
      const brokeExtra = allowTunnelCarve
        ? breakIfSolid(tx + ox, py, tz + oz) || breakIfSolid(tx + ox, py + 1, tz + oz)
        : false;
      if (brokeFeet || brokeHead || brokeExtra) {
        this.swingTimer = 0.18;
        soundEngine.playBreak();
        world.syncMeshes();
        return true;
      }
    }

    // If trapped inside a sunken 1x1 hole with open sky above, place temporary scaffold under feet and climb up
    if (
      !allowTunnelCarve &&
      py + 2 <= WORLD_MAX_Y &&
      !world.isSolidAt(px, py + 2, pz) &&
      !world.isSolidAt(px, py + 1, pz)
    ) {
      if (!world.isSolidAt(px, py, pz)) {
        if (world.setBlock(px, py, pz, 'oak_planks', true, undefined, 'cube', 'n')) {
          this.tempScaffolds.push({ x: px, y: py, z: pz });
          world.syncMeshes();
          this.group.position.y = py + 0.55;
          this.swingTimer = 0.16;
          soundEngine.playPlace(0.2);
          return true;
        }
      }
    }

    return modified;
  }

  private repairBreachedBlocks(world: VoxelWorld, playerPos: THREE.Vector3) {
    if (this.tempBreachedBlocks.length === 0) return;
    if (
      this.queue.length > 0 &&
      this.hasOverheadBlock(this.group.position.x, this.group.position.y, this.group.position.z, world, 16)
    ) {
      return;
    }
    let changed = false;
    for (let i = this.tempBreachedBlocks.length - 1; i >= 0; i--) {
      const b = this.tempBreachedBlocks[i];
      const distCompXZ = Math.hypot(this.group.position.x - b.x, this.group.position.z - b.z);
      const distCompY = Math.abs(this.group.position.y - b.y);
      const distPlayerXZ = Math.hypot(playerPos.x - b.x, playerPos.z - b.z);
      const distPlayerY = Math.abs(playerPos.y - b.y);

      const compClear = distCompXZ > 1.75 || distCompY > 1.9;
      const playerClear = distPlayerXZ > 1.05 || distPlayerY > 1.9;
      if (!compClear || !playerClear) continue;

      const k = `${b.x},${b.y},${b.z}`;
      if (!this.queuedCoordSet.has(k) && !world.isSolidAt(b.x, b.y, b.z)) {
        if (
          world.setBlock(
            b.x,
            b.y,
            b.z,
            b.type,
            true,
            this.activeUndoLog,
            b.shape,
            b.facing
          )
        ) {
          this.swingTimer = 0.14;
          soundEngine.playPlace(0.15);
          this.onBlockEffect?.(b.x, b.y, b.z, BLOCK_CATALOG[b.type].color);
          changed = true;
        }
      }
      this.tempBreachedBlocks.splice(i, 1);
    }
    if (changed) {
      world.syncMeshes();
    }
  }

  private popOutOfSolidBlocks(world: VoxelWorld, preferStayLevel = false): boolean {
    const px = this.group.position.x;
    const py = this.group.position.y;
    const pz = this.group.position.z;
    if (!this.collidesAt(px, py, pz, world)) return false;

    const dyOrder = preferStayLevel ? [0, -1, 1, -2, 2] : [0, 1, 2, -1, 3, 4];
    for (let r = 1; r <= 6; r++) {
      for (const dy of dyOrder) {
        const ny = THREE.MathUtils.clamp(py + dy, 1, WORLD_MAX_Y - 2);
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          const nx = THREE.MathUtils.clamp(px + Math.cos(ang) * r, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
          const nz = THREE.MathUtils.clamp(pz + Math.sin(ang) * r, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
          if (!this.collidesAt(nx, ny, nz, world)) {
            this.group.position.set(nx, ny, nz);
            this.onBlockEffect?.(nx, ny + 0.5, nz, '#38bdf8');
            return true;
          }
        }
      }
    }

    if (preferStayLevel) {
      const localY = Math.max(
        1,
        this.findFloorBelow(px, Math.min(WORLD_MAX_Y - 2, py + 2.5), pz, world)
      );
      if (!this.collidesAt(px, localY, pz, world)) {
        this.group.position.set(px, localY, pz);
        this.onBlockEffect?.(px, localY + 0.5, pz, '#38bdf8');
        return true;
      }
      return false;
    }

    const openTopY = Math.min(WORLD_MAX_Y - 2, this.findFloorBelow(px, WORLD_MAX_Y - 1, pz, world) + 0.5);
    if (!this.collidesAt(px, openTopY, pz, world)) {
      this.group.position.set(px, openTopY, pz);
      this.onBlockEffect?.(px, openTopY + 0.5, pz, '#38bdf8');
      return true;
    }
    return false;
  }

  private hasOverheadBlock(
    px: number,
    py: number,
    pz: number,
    world: VoxelWorld,
    maxScan = 5
  ): boolean {
    const rx = Math.round(px);
    const rz = Math.round(pz);
    const startY = Math.round(py + 2);
    const endY = Math.min(WORLD_MAX_Y, startY + maxScan);
    for (let y = startY; y <= endY; y++) {
      if (world.isSolidAt(rx, y, rz)) return true;
    }
    return false;
  }

  private isUndergroundPoint(x: number, y: number, z: number, world: VoxelWorld): boolean {
    const rx = Math.round(x);
    const rz = Math.round(z);
    const ry = Math.round(y);
    if (ry < world.getUndergroundTopY(rx, rz) - 1) return true;
    return this.hasOverheadBlock(rx, ry, rz, world, 16);
  }

  private findNearestOpenAirExit(px: number, py: number, pz: number, world: VoxelWorld): { x: number; z: number } | null {
    const startX = Math.round(px);
    const startZ = Math.round(pz);
    for (let r = 2; r <= 18; r += 2) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const cx = THREE.MathUtils.clamp(Math.round(startX + Math.cos(ang) * r), WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
        const cz = THREE.MathUtils.clamp(Math.round(startZ + Math.sin(ang) * r), WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
        if (!this.collidesAt(cx, py, cz, world) && !this.hasOverheadBlock(cx, py, cz, world)) {
          return { x: cx, z: cz };
        }
      }
    }
    return null;
  }

  private findOptimalWorkVantage(
    tx: number,
    ty: number,
    tz: number,
    world: VoxelWorld
  ): { x: number; y: number; z: number; hover: boolean } | null {
    const curX = this.group.position.x;
    const curZ = this.group.position.z;
    const baseAngle = Math.atan2(curZ - tz, curX - tx);
    const targetUnderground = this.isUndergroundPoint(tx, ty, tz, world);

    let foundBest = false;
    let bestScore = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;
    let bestHover = false;
    const radii = targetUnderground ? [2.2, 3.8, 5.5, 7.2] : [3.5, 5.5, 7.2, 1.8, 9.5, 12.5];
    const yOffsets = targetUnderground ? [0, -1, 1, -2, 2, -3] : [0.6, 2.2, -1.2, 4.0, -3.0, 6.0];

    for (const r of radii) {
      for (let i = 0; i < 12; i++) {
        const ang = baseAngle + (i / 12) * Math.PI * 2;
        const cx = THREE.MathUtils.clamp(tx + Math.cos(ang) * r, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
        const cz = THREE.MathUtils.clamp(tz + Math.sin(ang) * r, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
        const scanTop = targetUnderground
          ? Math.min(WORLD_MAX_Y - 1, Math.round(ty + 2))
          : Math.min(WORLD_MAX_Y - 1, Math.round(ty + 6));
        const floorY = this.findFloorBelow(cx, scanTop, cz, world);

        for (const dy of yOffsets) {
          const cy = THREE.MathUtils.clamp(ty + dy, 1.0, WORLD_MAX_Y - 2);
          if (this.collidesAt(cx, cy, cz, world)) continue;

          const isGrounded = Math.abs(cy - floorY) <= 0.9;
          const openSky = !this.hasOverheadBlock(cx, cy, cz, world);
          const distFromCur = Math.hypot(cx - curX, cz - curZ);
          const distFromTarget = Math.hypot(cx - tx, cz - tz);
          const score =
            (distFromTarget <= 8.2 ? 0 : 120) +
            distFromTarget * 1.4 +
            distFromCur * 0.15 -
            (!targetUnderground && openSky ? 12 : 0) -
            (targetUnderground && Math.abs(cy - ty) <= 2.2 ? 14 : 0) -
            (isGrounded ? 6 : 0);

          if (!foundBest || score < bestScore) {
            foundBest = true;
            bestScore = score;
            bestX = cx;
            bestY = cy;
            bestZ = cz;
            bestHover = targetUnderground ? false : !isGrounded;
          }
        }
      }
      if (foundBest && bestScore < 20) break;
    }

    if (foundBest) {
      return { x: bestX, y: bestY, z: bestZ, hover: bestHover };
    }

    if (targetUnderground) {
      return null;
    }

    // Ultimate fallback (above-ground only): open sky directly above target
    const skyY = THREE.MathUtils.clamp(
      this.findFloorBelow(tx, WORLD_MAX_Y - 1, tz, world) + 1.5,
      1.5,
      WORLD_MAX_Y - 2
    );
    if (!this.collidesAt(tx, skyY, tz, world)) {
      return { x: tx, y: skyY, z: tz, hover: true };
    }
    return null;
  }

  private getStepTargetCoords(
    step: QueuedStep,
    world: VoxelWorld
  ): { x: number; y: number; z: number; key: string } | null {
    if (step.kind === 'place' || step.kind === 'remove') {
      return { x: step.x, y: step.y, z: step.z, key: `blk:${step.x},${step.y},${step.z}` };
    }
    if (step.kind === 'move') {
      const ty = step.y ?? this.findFloorBelow(step.x, WORLD_MAX_Y - 1, step.z, world);
      return { x: step.x, y: ty, z: step.z, key: `mov:${step.x},${ty.toFixed(1)},${step.z}` };
    }
    if (step.kind === 'use_switch' || step.kind === 'pick_up' || step.kind === 'drop_item') {
      return { x: step.x, y: step.y, z: step.z, key: `${step.kind}:${step.x},${step.y},${step.z}` };
    }
    if (step.kind === 'use_device') {
      const coords = this.onFindDeviceCoords?.(step.action.targetName);
      if (!coords) return null;
      const ty = world.getSurfaceY(coords.x, coords.z) + 0.5;
      return { x: coords.x, y: ty, z: coords.z, key: `dev:${coords.x},${coords.z}` };
    }
    if (
      step.kind === 'spawn_invention' ||
      step.kind === 'spawn_bot' ||
      step.kind === 'create_contraption'
    ) {
      const ty = world.getSurfaceY(step.action.x, step.action.z) + 0.5;
      return {
        x: step.action.x,
        y: ty,
        z: step.action.z,
        key: `${step.kind}:${step.action.x},${step.action.z}`,
      };
    }
    return null;
  }

  private runIntelligentStallWatchdog(
    dt: number,
    headStep: QueuedStep,
    world: VoxelWorld,
    elapsed: number
  ) {
    this.workStagnationTimer += dt;
    this.navProbeTimer += dt;

    const target = this.getStepTargetCoords(headStep, world);
    if (target) {
      if (target.key !== this.navRefKey) {
        this.navRefKey = target.key;
        this.navRefDist = Math.hypot(
          target.x - this.group.position.x,
          target.y - this.group.position.y,
          target.z - this.group.position.z
        );
        this.navProbeTimer = 0;
      } else if (this.navProbeTimer >= 1.2) {
        const curDist = Math.hypot(
          target.x - this.group.position.x,
          target.y - this.group.position.y,
          target.z - this.group.position.z
        );
        if (curDist < this.navRefDist - 1.6) {
          this.navRefDist = curDist;
          this.workStagnationTimer = Math.max(0, this.workStagnationTimer - 1.1);
          this.recoveryStage = 0;
        }
        this.navProbeTimer = 0;
      }
    }

    const tx = target?.x ?? this.group.position.x;
    const ty = target?.y ?? this.group.position.y;
    const tz = target?.z ?? this.group.position.z;
    const dx = tx - this.group.position.x;
    const dz = tz - this.group.position.z;
    const undergroundContext =
      this.isUndergroundPoint(tx, ty, tz, world) ||
      this.hasOverheadBlock(
        this.group.position.x,
        this.group.position.y,
        this.group.position.z,
        world,
        16
      );

    // Stage 1: Inspect collision, open doors, tunnel ahead if underground, replan A*
    const stage1Threshold = undergroundContext ? 2.0 : 3.2;
    if (this.workStagnationTimer >= stage1Threshold && this.recoveryStage < 1) {
      this.recoveryStage = 1;
      this.popOutOfSolidBlocks(world, undergroundContext);
      this.tryAutoOpenDoorAhead(dx, dz, world);
      if (undergroundContext) {
        this.tryBreachEscape(dx, dz, world, true);
      }
      this.wallFollowSign = this.wallFollowSign === 1 ? -1 : 1;
      this.activePath.length = 0;
      this.pathReplanCooldown = 0;
      this.moveStuckTimer = 0;
      this.emitStatus(
        true,
        undergroundContext ? 'Tunneling around underground rock...' : 'Checking obstacle & rerouting...',
        this.totalBatchBlocks > 0
          ? Math.min(1, this.processedBatchBlocks / this.totalBatchBlocks)
          : 0
      );
    }

    // Stage 2: Underground stays grounded & clears/advances; outdoors engages hover + open-sky exit
    const stage2Threshold = undergroundContext ? 4.4 : 7.0;
    if (this.workStagnationTimer >= stage2Threshold && this.recoveryStage < 2) {
      this.recoveryStage = 2;
      this.popOutOfSolidBlocks(world, undergroundContext);
      if (undergroundContext) {
        this.builderHoverActive = false;
        this.tryBreachEscape(dx, dz, world, true);
        if (headStep.kind === 'place' || headStep.kind === 'remove') {
          this.approachBlocked = true;
        }
      } else {
        this.builderHoverActive = true;
        if (this.hasOverheadBlock(this.group.position.x, this.group.position.y, this.group.position.z, world)) {
          const exit = this.findNearestOpenAirExit(this.group.position.x, this.group.position.y, this.group.position.z, world);
          if (exit) {
            const exitY = Math.max(
              this.group.position.y,
              this.findFloorBelow(exit.x, WORLD_MAX_Y - 1, exit.z, world) + 0.5
            );
            if (!this.collidesAt(exit.x, exitY, exit.z, world)) {
              this.group.position.set(exit.x, exitY, exit.z);
              this.onBlockEffect?.(exit.x, exitY + 0.4, exit.z, '#38bdf8');
            }
          }
        }
        this.tryBreachEscape(dx, dz, world, false);
      }
      this.activePath.length = 0;
      this.moveStuckTimer = 0;
      this.emitStatus(
        true,
        undergroundContext ? 'Clearing underground work pocket...' : 'Escaping tight spot & flying over...',
        this.totalBatchBlocks > 0
          ? Math.min(1, this.processedBatchBlocks / this.totalBatchBlocks)
          : 0
      );
    }

    // Stage 3: Find clear working vantage point within reach
    const stage3Threshold = undergroundContext ? 7.2 : 10.8;
    if (this.workStagnationTimer >= stage3Threshold && this.recoveryStage < 3) {
      this.recoveryStage = 3;
      const vantage = this.findOptimalWorkVantage(tx, ty, tz, world);
      if (vantage) {
        this.group.position.set(vantage.x, vantage.y, vantage.z);
        this.builderHoverActive = vantage.hover;
        this.onBlockEffect?.(vantage.x, vantage.y + 0.5, vantage.z, '#38bdf8');
      } else {
        this.popOutOfSolidBlocks(world, undergroundContext);
        this.builderHoverActive = !undergroundContext;
        if (undergroundContext && (headStep.kind === 'place' || headStep.kind === 'remove')) {
          this.approachBlocked = true;
        }
      }
      this.moveStuckTimer = 0;
      this.verticalBlockedTimer = 0;
      this.activePath.length = 0;
      this.emitStatus(
        true,
        'Found clear angle — resuming...',
        this.totalBatchBlocks > 0
          ? Math.min(1, this.processedBatchBlocks / this.totalBatchBlocks)
          : 0
      );
    }

    // Stage 4 (<15s HARD GUARANTEE): Force immediate unblock / completion
    const stage4Threshold = undergroundContext ? 10.5 : 14.2;
    if (this.workStagnationTimer >= stage4Threshold) {
      const vantage = this.findOptimalWorkVantage(tx, ty, tz, world);
      if (vantage) {
        this.group.position.set(vantage.x, vantage.y, vantage.z);
        this.builderHoverActive = vantage.hover;
      } else {
        this.popOutOfSolidBlocks(world, undergroundContext);
        this.builderHoverActive = !undergroundContext;
      }

      if (headStep.kind === 'place' || headStep.kind === 'remove') {
        this.approachBlocked = true;
      } else if (headStep.kind === 'move') {
        const landX = THREE.MathUtils.clamp(tx, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
        const landZ = THREE.MathUtils.clamp(tz, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
        const landY =
          headStep.y !== undefined
            ? THREE.MathUtils.clamp(headStep.y, 1, WORLD_MAX_Y - 2)
            : this.findFloorBelow(
                landX,
                undergroundContext ? Math.min(WORLD_MAX_Y - 1, ty + 3) : WORLD_MAX_Y - 1,
                landZ,
                world
              );
        if (!this.collidesAt(landX, landY, landZ, world)) {
          this.group.position.set(landX, landY, landZ);
        }
        this.builderHoverActive = false;
        this.activePath.length = 0;
        this.queue.shift();
      } else {
        this.approachBlocked = true;
      }

      this.moveStuckTimer = 0;
      this.breachAttempts = 0;
      this.verticalBlockedTimer = 0;
      this.buildApproachProbeTimer = 0;
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      this.stepTimer = Math.max(this.stepTimer, 0.05);
      this.onBlockEffect?.(
        this.group.position.x,
        this.group.position.y + 0.6,
        this.group.position.z,
        '#34d399'
      );

      if (elapsed - this.lastRecoveryToastAt > 12) {
        this.lastRecoveryToastAt = elapsed;
        this.onSelfRecover?.('AI detected a stuck spot, rerouted cleanly & resumed building');
      }
    }
  }

  public update(
    delta: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    elapsed: number
  ) {
    const dt = Math.min(delta, 0.05);
    let isWalking = this.pilotWalkingThisFrame || this.shovedThisFrame;
    this.pilotWalkingThisFrame = false;
    this.shovedThisFrame = false;
    this.isFlyingThisFrame = false;
    if (this.shoveYieldTimer > 0) {
      this.shoveYieldTimer = Math.max(0, this.shoveYieldTimer - dt);
    }
    if (this.waterSplashCooldown > 0) {
      this.waterSplashCooldown = Math.max(0, this.waterSplashCooldown - dt);
    }
    if (this.hoverThrustCooldown > 0) {
      this.hoverThrustCooldown = Math.max(0, this.hoverThrustCooldown - dt);
    }
    if (this.pathReplanCooldown > 0) {
      this.pathReplanCooldown = Math.max(0, this.pathReplanCooldown - dt);
    }
    if (this.doorAutoOpenCooldown > 0) {
      this.doorAutoOpenCooldown = Math.max(0, this.doorAutoOpenCooldown - dt);
    }
    this.repairBreachedBlocks(world, playerPos);

    // Natural eye blink
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.faceMat.map = this.faceBlinkTex;
      if (this.blinkTimer <= -0.14) {
        this.faceMat.map = this.faceOpenTex;
        this.blinkTimer = 2.5 + Math.random() * 2.8;
      }
    }

    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dt);
    }

    const headStep = this.queue[0];
    if (!headStep) {
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      this.navProbeTimer = 0;
      this.navRefDist = Infinity;
      this.navRefKey = '';
      this.lastBuildApproachDist = Infinity;
      this.buildApproachProbeTimer = 0;
      this.verticalBlockedTimer = 0;
      this.builderHoverActive = false;
      this.buildCursorMesh.visible = false;
      this.syncCarriedVisual();
      this.buildTargetAimY = null;
      this.cleanupScaffolds(world);
      this.queuedCoordSet.clear();
      if (
        this.activeUndoLog.length > 0 ||
        this.totalBatchBlocks > 0 ||
        this.processedBatchBlocks > 0 ||
        this.taskPlacedCount > 0 ||
        this.taskRemovedCount > 0 ||
        this.taskSpawned.length > 0 ||
        this.taskInteractions.length > 0
      ) {
        if (this.activeUndoLog.length > 0) {
          world.pushUndoBatch(this.activeUndoLog);
          this.activeUndoLog = [];
        }
        if (this.buildCenterCount >= 18) {
          this.onBuildComplete?.(
            this.activeBuildLabel || 'structure',
            Math.round(this.buildCenterSumX / this.buildCenterCount),
            Math.round(this.buildCenterSumY / this.buildCenterCount),
            Math.round(this.buildCenterSumZ / this.buildCenterCount)
          );
        }
        this.finalizeTaskStats(world, 'completed', 0);
        this.totalBatchBlocks = 0;
        this.processedBatchBlocks = 0;
        this.midCheckpointFired = false;
        this.activeBuildLabel = '';
        this.buildCenterCount = 0;
        this.buildCenterSumX = 0;
        this.buildCenterSumY = 0;
        this.buildCenterSumZ = 0;
        this.approachBlocked = false;
        this.moveStuckTimer = 0;
        this.progressProbeTimer = 0;
        if (!this.isThinking) {
          const doneLabel =
            this.behaviorMode === 'roam'
              ? 'Free Will'
              : this.behaviorMode === 'follow'
              ? 'Following'
              : this.behaviorMode === 'pilot'
              ? 'Manual Control'
              : 'Ready';
          this.emitStatus(false, doneLabel, 1);
        }
      }

      const pdx = playerPos.x - this.group.position.x;
      const pdz = playerPos.z - this.group.position.z;
      const playerDist = Math.hypot(pdx, pdz);

      if (!this.isThinking) {
        if (this.behaviorMode === 'follow') {
          if (playerDist > 3.8 && this.shoveYieldTimer <= 0) {
            const speed =
              Math.min(10.8, 6.8 + (playerDist - 3.8) * 0.42) * this.movementSpeedMultiplier;
            const stepDist = Math.min(playerDist - 2.6, speed * dt);
            const { moved, aimX, aimZ } = this.moveAlongPathOrSteer(
              playerPos.x,
              playerPos.z,
              stepDist,
              2.6,
              world,
              playerPos
            );
            isWalking = moved;
            if (!moved) {
              this.moveStuckTimer += dt;
              if (this.moveStuckTimer > 0.5) {
                this.tryBreachEscape(pdx, pdz, world);
                this.moveStuckTimer = 0;
                this.pathReplanCooldown = 0;
              }
            } else {
              this.moveStuckTimer = 0;
            }
            this.group.rotation.y = lerpAngle(
              this.group.rotation.y,
              Math.atan2(aimX, aimZ),
              dt * 11
            );
          } else {
            this.group.rotation.y = lerpAngle(
              this.group.rotation.y,
              Math.atan2(pdx, pdz),
              dt * 4.5
            );
          }
        } else if (this.behaviorMode === 'roam') {
          if (this.roamTarget && this.shoveYieldTimer <= 0) {
            const rdx = this.roamTarget.x - this.group.position.x;
            const rdz = this.roamTarget.z - this.group.position.z;
            const rDist = Math.hypot(rdx, rdz);
            this.roamStuckTimer += dt;
            this.progressProbeTimer += dt;
            if (this.progressProbeTimer >= 0.7) {
              const movedSpan = Math.hypot(
                this.group.position.x - this.progressProbeX,
                this.group.position.z - this.progressProbeZ
              );
              this.progressProbeX = this.group.position.x;
              this.progressProbeZ = this.group.position.z;
              this.progressProbeTimer = 0;
              if (movedSpan < 0.25) {
                this.wallFollowSign = this.wallFollowSign === 1 ? -1 : 1;
                this.roamStuckTimer += 1.2;
              }
            }
            if (rDist < 0.55 || this.roamStuckTimer > 3.2) {
              this.roamTarget = null;
              this.roamStuckTimer = 0;
              this.progressProbeTimer = 0;
              this.roamTimer = 2.0 + Math.random() * 2.8;
              this.curiousLookYaw = (Math.random() - 0.5) * 0.65;
              this.curiousLookPitch = (Math.random() - 0.5) * 0.22;
            } else {
              const speed = 4.6 * this.movementSpeedMultiplier;
              const stepDist = Math.min(rDist, speed * dt);
              const moved = this.smartSteerMove(rdx, rdz, stepDist, world, playerPos);
              isWalking = moved;
              if (!moved) {
                this.roamStuckTimer += dt * 2.5;
                if (this.isTrapped(world)) {
                  this.tryBreachEscape(rdx, rdz, world);
                }
              }
              this.group.rotation.y = lerpAngle(
                this.group.rotation.y,
                Math.atan2(rdx, rdz),
                dt * 8
              );
            }
          } else {
            this.roamTimer -= dt;
            if (playerDist < 14 && (!this.activeGesture || this.activeGesture.type !== 'point')) {
              this.group.rotation.y = lerpAngle(
                this.group.rotation.y,
                Math.atan2(pdx, pdz),
                dt * 2.8
              );
            }
            if (this.roamTimer <= 0) {
              const roll = Math.random();
              if (roll < 0.14 && playerDist < 11 && elapsed - this.lastFreeGreetAt > 18) {
                this.lastFreeGreetAt = elapsed;
                this.triggerGesture(Math.random() < 0.5 ? 'wave' : 'nod');
                this.roamTimer = 2.8 + Math.random() * 2.5;
              } else if (roll < 0.26) {
                this.curiousLookYaw = (Math.random() - 0.5) * 0.9;
                this.curiousLookPitch = -0.15 + Math.random() * 0.3;
                if (Math.random() < 0.35) this.triggerGesture('jump');
                this.roamTimer = 2.4 + Math.random() * 2.2;
              } else {
                this.curiousLookYaw = 0;
                this.curiousLookPitch = 0;
                const anchorX = playerDist > 24 ? playerPos.x : this.group.position.x;
                const anchorZ = playerDist > 24 ? playerPos.z : this.group.position.z;
                const curY = Math.round(this.group.position.y);
                for (let tries = 0; tries < 10; tries++) {
                  const angle = Math.random() * Math.PI * 2;
                  const rad = 4 + Math.random() * 10;
                  const candX = THREE.MathUtils.clamp(
                    Math.round(anchorX + Math.cos(angle) * rad),
                    WORLD_MIN_XZ + 3,
                    WORLD_MAX_XZ - 3
                  );
                  const candZ = THREE.MathUtils.clamp(
                    Math.round(anchorZ + Math.sin(angle) * rad),
                    WORLD_MIN_XZ + 3,
                    WORLD_MAX_XZ - 3
                  );
                  const surfY = world.getSurfaceY(candX, candZ);
                  const midX = Math.round((this.group.position.x + candX) * 0.5);
                  const midZ = Math.round((this.group.position.z + candZ) * 0.5);
                  const midSurfY = world.getSurfaceY(midX, midZ);
                  const isWater = world.getBlock(candX, 2, candZ)?.type === 'water' && surfY <= 1;
                  const cliffOk = Math.abs(surfY - curY) <= 4 && Math.abs(midSurfY - curY) <= 4;
                  if (!isWater && cliffOk) {
                    this.roamTarget = { x: candX, z: candZ };
                    this.roamStuckTimer = 0;
                    this.progressProbeTimer = 0;
                    this.progressProbeX = this.group.position.x;
                    this.progressProbeZ = this.group.position.z;
                    break;
                  }
                }
                this.roamTimer = 2.4 + Math.random() * 2.4;
              }
            }
          }
        } else if (this.behaviorMode === 'stay') {
          if (playerDist < 18 && (!this.activeGesture || this.activeGesture.type !== 'point')) {
            this.group.rotation.y = lerpAngle(
              this.group.rotation.y,
              Math.atan2(pdx, pdz),
              dt * 4
            );
          }
        }
      }
    } else {
      this.runIntelligentStallWatchdog(dt, headStep, world, elapsed);
      const activeHead = this.queue[0];
      if (!activeHead) {
        // Watchdog completed a blocked move step cleanly
      } else if (activeHead.kind === 'move') {
      this.buildCursorMesh.visible = false;
      this.buildTargetAimY = null;
      const dx = activeHead.x - this.group.position.x;
      const dz = activeHead.z - this.group.position.z;
      const dist = Math.hypot(dx, dz);
      const targetUnderground =
        activeHead.y !== undefined
          ? this.isUndergroundPoint(activeHead.x, activeHead.y, activeHead.z, world)
          : this.hasOverheadBlock(
              this.group.position.x,
              this.group.position.y,
              this.group.position.z,
              world,
              16
            );
      const targetFloorY =
        activeHead.y !== undefined
          ? Math.max(0.5, activeHead.y)
          : this.findFloorBelow(
              activeHead.x,
              targetUnderground ? Math.min(WORLD_MAX_Y - 1, this.group.position.y + 4) : WORLD_MAX_Y - 1,
              activeHead.z,
              world
            );
      const vertDiff = targetFloorY - this.group.position.y;
      const needsElevatedFlight =
        !targetUnderground &&
        ((activeHead.y !== undefined && Math.abs(vertDiff) > 2.2) ||
          this.moveStuckTimer > 0.75);

      if (dist < 0.9 && (activeHead.y === undefined || Math.abs(vertDiff) < 1.6)) {
        this.moveStuckTimer = 0;
        this.breachAttempts = 0;
        this.progressProbeTimer = 0;
        this.workStagnationTimer = 0;
        this.recoveryStage = 0;
        this.builderHoverActive = false;
        this.activePath.length = 0;
        this.queue.shift();
        if (this.queue.length === 0 && !this.isThinking) {
          const idleLabel =
            this.behaviorMode === 'roam'
              ? 'Free Will'
              : this.behaviorMode === 'follow'
              ? 'Following'
              : this.behaviorMode === 'pilot'
              ? 'Manual Control'
              : 'Ready';
          this.emitStatus(false, idleLabel, 1);
        }
      } else if (needsElevatedFlight) {
        this.builderHoverActive = true;
        this.isFlyingThisFrame = true;
        this.beaconMat.color.set('#38bdf8');
        this.beaconMat.emissive.set('#0ea5e9');
        const flySpeed = 16.5 * this.movementSpeedMultiplier;
        const flyStep = Math.min(Math.max(dist, 0.2), flySpeed * dt);
        const safeCruiseY = Math.max(
          targetFloorY + 0.6,
          this.findFloorBelow(this.group.position.x, WORLD_MAX_Y - 1, this.group.position.z, world) + 2.2
        );
        const desiredY = dist < 2.2 ? targetFloorY : THREE.MathUtils.clamp(safeCruiseY, 1.5, WORLD_MAX_Y - 1.5);
        const yStep = Math.min(Math.abs(desiredY - this.group.position.y), 18 * dt);
        if (Math.abs(desiredY - this.group.position.y) > 0.05) {
          const nextFlyY = this.group.position.y + Math.sign(desiredY - this.group.position.y) * yStep;
          if (!this.collidesAt(this.group.position.x, nextFlyY, this.group.position.z, world)) {
            this.group.position.y = nextFlyY;
          }
        }
        const flew = dist >= 0.4 ? this.tryAirFlyMove(dx, dz, flyStep, world) : true;
        if (!flew) {
          this.moveStuckTimer += dt;
          if (this.moveStuckTimer > 3.6) {
            const landX = THREE.MathUtils.clamp(activeHead.x, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
            const landZ = THREE.MathUtils.clamp(activeHead.z, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
            const landY =
              activeHead.y !== undefined
                ? THREE.MathUtils.clamp(activeHead.y, 1, WORLD_MAX_Y - 2)
                : this.findFloorBelow(landX, WORLD_MAX_Y - 1, landZ, world);
            this.group.position.set(landX, landY, landZ);
            this.onBlockEffect?.(landX, landY + 0.6, landZ, '#38bdf8');
            this.moveStuckTimer = 0;
            this.breachAttempts = 0;
            this.workStagnationTimer = 0;
            this.recoveryStage = 0;
            this.builderHoverActive = false;
            this.activePath.length = 0;
            this.queue.shift();
          }
        } else {
          this.moveStuckTimer = 0.78;
        }
        if (dist > 0.2) {
          this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(dx, dz), dt * 13);
        }
      } else {
        this.builderHoverActive = false;
        const speed = 13.5 * this.movementSpeedMultiplier;
        const stepDist = Math.min(dist, speed * dt);
        const { moved, aimX, aimZ } = this.moveAlongPathOrSteer(
          activeHead.x,
          activeHead.z,
          stepDist,
          0.6,
          world,
          playerPos
        );
        isWalking = moved;
        this.progressProbeTimer += dt;
        if (this.progressProbeTimer >= 0.55) {
          const span = Math.hypot(
            this.group.position.x - this.progressProbeX,
            this.group.position.z - this.progressProbeZ
          );
          this.progressProbeX = this.group.position.x;
          this.progressProbeZ = this.group.position.z;
          this.progressProbeTimer = 0;
          if (span < 0.25) {
            this.wallFollowSign = this.wallFollowSign === 1 ? -1 : 1;
            this.activePath.length = 0;
            this.pathReplanCooldown = 0;
            this.moveStuckTimer += 0.5;
          }
        }
        if (!moved) {
          this.moveStuckTimer += dt;
          const maxBreaches = targetUnderground ? 8 : 4;
          if (this.moveStuckTimer > 0.35 && this.breachAttempts < maxBreaches) {
            if (this.tryBreachEscape(dx, dz, world, targetUnderground)) {
              this.breachAttempts++;
              this.moveStuckTimer = 0.1;
              this.pathReplanCooldown = 0;
            }
          }
          if (targetUnderground && this.moveStuckTimer > 2.4) {
            const landX = THREE.MathUtils.clamp(activeHead.x, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
            const landZ = THREE.MathUtils.clamp(activeHead.z, WORLD_MIN_XZ + 1, WORLD_MAX_XZ - 1);
            const landY = THREE.MathUtils.clamp(targetFloorY, 1, WORLD_MAX_Y - 2);
            if (!this.collidesAt(landX, landY, landZ, world)) {
              this.group.position.set(landX, landY, landZ);
            }
            this.moveStuckTimer = 0;
            this.breachAttempts = 0;
            this.workStagnationTimer = 0;
            this.recoveryStage = 0;
            this.activePath.length = 0;
            this.queue.shift();
          }
        } else {
          this.moveStuckTimer = 0;
          this.breachAttempts = 0;
        }
        const targetYaw = Math.atan2(aimX, aimZ);
        this.group.rotation.y = lerpAngle(this.group.rotation.y, targetYaw, dt * 13);
      }
    } else if (activeHead.kind === 'use_device') {
      const targetCoords = this.onFindDeviceCoords?.(activeHead.action.targetName);
      const dx = targetCoords ? targetCoords.x - this.group.position.x : 0;
      const dz = targetCoords ? targetCoords.z - this.group.position.z : 0;
      const dist = targetCoords ? Math.hypot(dx, dz) : 0;
      if (targetCoords && dist > 4.5 && !this.approachBlocked) {
        const speed = 12.6 * this.movementSpeedMultiplier;
        const stepDist = Math.min(dist - 2.6, speed * dt);
        const { moved, aimX, aimZ } = this.moveAlongPathOrSteer(
          targetCoords.x,
          targetCoords.z,
          stepDist,
          3.5,
          world,
          playerPos
        );
        isWalking = moved;
        this.moveStuckTimer = moved ? 0 : this.moveStuckTimer + dt;
        if (this.moveStuckTimer > 1.4) {
          this.approachBlocked = true;
          this.moveStuckTimer = 0;
        }
        this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(aimX, aimZ), dt * 12);
      } else {
        if (targetCoords && dist > 0.3) {
          this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(dx, dz), dt * 14);
        }
        this.queue.shift();
        this.workStagnationTimer = 0;
        this.recoveryStage = 0;
        this.approachBlocked = false;
        this.moveStuckTimer = 0;
        this.activePath.length = 0;
        this.swingTimer = 0.2;
        const devRes = this.onUseDevice?.(activeHead.action);
        if (devRes) {
          this.taskInteractions.push(devRes);
        }
        if (targetCoords) {
          this.onBlockEffect?.(
            targetCoords.x,
            world.getSurfaceY(targetCoords.x, targetCoords.z) + 1.5,
            targetCoords.z,
            '#38bdf8'
          );
          this.triggerGesture('point', targetCoords.x, targetCoords.z);
        } else {
          this.triggerGesture('nod');
        }
        soundEngine.playChime();
      }
    } else if (activeHead.kind === 'use_switch' || activeHead.kind === 'pick_up' || activeHead.kind === 'drop_item') {
      const tx = activeHead.x;
      const ty = activeHead.y;
      const tz = activeHead.z;
      const dx = tx - this.group.position.x;
      const dz = tz - this.group.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 6.5 && !this.approachBlocked) {
        const speed = 12.2 * this.movementSpeedMultiplier;
        const stepDist = Math.min(dist - 3.5, speed * dt);
        const { moved, aimX, aimZ } = this.moveAlongPathOrSteer(
          tx,
          tz,
          stepDist,
          5.0,
          world,
          playerPos
        );
        isWalking = moved;
        this.moveStuckTimer = moved ? 0 : this.moveStuckTimer + dt;
        if (this.moveStuckTimer > 0.45 && this.breachAttempts < 5) {
          if (this.tryBreachEscape(dx, dz, world)) {
            this.breachAttempts++;
            this.moveStuckTimer = 0;
            this.pathReplanCooldown = 0;
          }
        }
        if (this.moveStuckTimer > 2.0) {
          this.approachBlocked = true;
          this.moveStuckTimer = 0;
          this.breachAttempts = 0;
        }
        this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(aimX, aimZ), dt * 12);
      } else {
        this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(dx, dz), dt * 14);
        this.queue.shift();
        this.workStagnationTimer = 0;
        this.recoveryStage = 0;
        this.approachBlocked = false;
        this.moveStuckTimer = 0;
        this.activePath.length = 0;
        this.swingTimer = 0.18;
        if (activeHead.kind === 'use_switch') {
          const res = this.onUseBlock?.(tx, ty, tz);
          if (res) {
            this.taskInteractions.push(`${res}@(${tx},${ty},${tz})`);
            this.onBlockEffect?.(tx, ty + 0.4, tz, '#ef4444');
          }
          this.triggerGesture('point', tx, tz);
        } else if (activeHead.kind === 'pick_up') {
          const res = this.executePickUpAt(tx, ty, tz, world);
          if (res) {
            this.taskInteractions.push(res);
          }
          this.triggerGesture('nod');
        } else {
          const res = this.executeDropAt(tx, ty, tz, activeHead.facing, world);
          if (res) {
            this.taskInteractions.push(res);
          }
          this.triggerGesture('point', tx, tz);
        }
      }
    } else if (
      activeHead.kind === 'spawn_invention' ||
      activeHead.kind === 'spawn_bot' ||
      activeHead.kind === 'create_contraption'
    ) {
      const tx = activeHead.action.x;
      const tz = activeHead.action.z;
      const dx = tx - this.group.position.x;
      const dz = tz - this.group.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 7.5 && !this.approachBlocked) {
        const speed = 12.2 * this.movementSpeedMultiplier;
        const stepDist = Math.min(dist - 4.0, speed * dt);
        const { moved, aimX, aimZ } = this.moveAlongPathOrSteer(
          tx,
          tz,
          stepDist,
          6.0,
          world,
          playerPos
        );
        isWalking = moved;
        this.moveStuckTimer = moved ? 0 : this.moveStuckTimer + dt;
        if (this.moveStuckTimer > 0.45 && this.breachAttempts < 5) {
          if (this.tryBreachEscape(dx, dz, world)) {
            this.breachAttempts++;
            this.moveStuckTimer = 0;
            this.pathReplanCooldown = 0;
          }
        }
        if (this.moveStuckTimer > 2.1) {
          this.approachBlocked = true;
          this.moveStuckTimer = 0;
          this.breachAttempts = 0;
          isWalking = false;
        }
        this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(aimX, aimZ), dt * 11);
      } else {
        this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(dx, dz), dt * 12);
        this.queue.shift();
        this.workStagnationTimer = 0;
        this.recoveryStage = 0;
        this.approachBlocked = false;
        this.activePath.length = 0;
        this.swingTimer = 0.18;
        if (activeHead.kind === 'spawn_invention') {
          this.onSpawnInvention?.(activeHead.action);
          this.taskSpawned.push(`invention:${activeHead.action.name}`);
          this.onBlockEffect?.(tx, world.getSurfaceY(tx, tz) + 1, tz, '#38bdf8');
          this.triggerGesture('point', tx, tz);
        } else if (activeHead.kind === 'create_contraption') {
          const cLabel = this.onCreateContraption?.(activeHead.action);
          this.taskSpawned.push(cLabel || `contraption:${activeHead.action.name}`);
          this.onBlockEffect?.(tx, world.getSurfaceY(tx, tz) + 1.4, tz, '#38bdf8');
          this.triggerGesture('celebrate', tx, tz);
        } else {
          const spawnedLabel = this.onSpawnBot?.(activeHead.action);
          this.taskSpawned.push(
            spawnedLabel || `bot:${activeHead.action.name}(${activeHead.action.role})`
          );
          const fxY =
            activeHead.action.y !== undefined ? activeHead.action.y + 1 : world.getSurfaceY(tx, tz) + 1;
          this.onBlockEffect?.(tx, fxY, tz, '#34d399');
          this.triggerGesture('nod');
        }
        soundEngine.playChime();
      }
    } else if (activeHead.kind === 'control_contraption') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const res = this.onControlContraption?.(activeHead.action);
      this.taskInteractions.push(res || `contraption:${activeHead.action.action}`);
      this.swingTimer = 0.16;
      this.triggerGesture('point', activeHead.action.x, activeHead.action.z);
      soundEngine.playChime();
    } else if (activeHead.kind === 'command_bots') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      if (activeHead.action.x !== undefined && activeHead.action.z !== undefined) {
        const dx = activeHead.action.x - this.group.position.x;
        const dz = activeHead.action.z - this.group.position.z;
        if (Math.hypot(dx, dz) > 0.4) {
          this.group.rotation.y = Math.atan2(dx, dz);
        }
        const fxY =
          activeHead.action.y !== undefined
            ? activeHead.action.y + 1
            : world.getSurfaceY(activeHead.action.x, activeHead.action.z) + 1;
        this.onBlockEffect?.(activeHead.action.x, fxY, activeHead.action.z, '#38bdf8');
      }
      const cmdLabel = this.onCommandBots?.(activeHead.action);
      this.taskInteractions.push(cmdLabel || `bots:${activeHead.action.command}`);
      this.swingTimer = 0.16;
      this.triggerGesture('point', activeHead.action.x, activeHead.action.z);
      soundEngine.playChime();
    } else if (activeHead.kind === 'spawn_creature') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const tx = activeHead.action.x;
      const tz = activeHead.action.z;
      const dx = tx - this.group.position.x;
      const dz = tz - this.group.position.z;
      if (Math.hypot(dx, dz) > 0.4) {
        this.group.rotation.y = Math.atan2(dx, dz);
      }
      const spawned = this.onSpawnCreature?.(activeHead.action);
      this.taskSpawned.push(spawned || `creature:${activeHead.action.species}`);
      const fxY = activeHead.action.y ?? world.getSurfaceY(tx, tz) + 1.5;
      this.onBlockEffect?.(tx, fxY, tz, '#4ade80');
      this.swingTimer = 0.16;
      this.triggerGesture('point', tx, tz);
      soundEngine.playChime();
    } else if (activeHead.kind === 'command_creatures') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const res = this.onCommandCreatures?.(activeHead.action);
      this.taskInteractions.push(res || `creatures:${activeHead.action.command}`);
      this.swingTimer = 0.14;
      this.triggerGesture('point', activeHead.action.x, activeHead.action.z);
      soundEngine.playChime();
    } else if (activeHead.kind === 'look_at_player') {
      const dx = playerPos.x - this.group.position.x;
      const dz = playerPos.z - this.group.position.z;
      this.group.rotation.y = Math.atan2(dx, dz);
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
    } else if (activeHead.kind === 'gesture') {
      this.triggerGesture(activeHead.gesture, activeHead.targetX, activeHead.targetZ);
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
    } else if (activeHead.kind === 'set_weather') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const res = this.onSetWeather?.(
        activeHead.weather,
        activeHead.extinguishFires,
        activeHead.reason
      );
      this.taskInteractions.push(res || `weather:${activeHead.weather}`);
      this.swingTimer = 0.16;
      this.triggerGesture(activeHead.weather === 'clear' ? 'wave' : 'celebrate');
      this.onBlockEffect?.(
        this.group.position.x,
        this.group.position.y + 2.2,
        this.group.position.z,
        activeHead.weather === 'clear' ? '#facc15' : '#38bdf8'
      );
      soundEngine.playChime();
    } else if (activeHead.kind === 'clear_elements') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const res = this.onClearElements?.(activeHead.action);
      this.taskInteractions.push(res || `cleared:${activeHead.action.element}`);
      this.swingTimer = 0.2;
      this.triggerGesture(
        'point',
        activeHead.action.x ?? this.group.position.x,
        activeHead.action.z ?? this.group.position.z
      );
      this.onBlockEffect?.(
        activeHead.action.x ?? this.group.position.x,
        activeHead.action.y ?? this.group.position.y + 1,
        activeHead.action.z ?? this.group.position.z,
        activeHead.action.element === 'fire' ? '#cbd5e1' : '#38bdf8'
      );
      soundEngine.playChime();
    } else if (activeHead.kind === 'clear_fluid_box') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const typeSet =
        activeHead.onlyTypes && activeHead.onlyTypes.length > 0
          ? new Set<BlockType>(activeHead.onlyTypes)
          : undefined;
      const res = this.onClearFluidBox?.(
        activeHead.x1,
        activeHead.y1,
        activeHead.z1,
        activeHead.x2,
        activeHead.y2,
        activeHead.z2,
        typeSet
      );
      if (res && typeof res === 'object') {
        this.taskRemovedCount += res.removed;
        this.taskInteractions.push(`cleared_box:${res.removed}`);
        if (res.lastX !== undefined && res.lastY !== undefined && res.lastZ !== undefined) {
          this.onBlockEffect?.(res.lastX, res.lastY, res.lastZ, '#e0f2fe');
        }
      }
      this.swingTimer = 0.2;
      this.triggerGesture(
        'point',
        (activeHead.x1 + activeHead.x2) * 0.5,
        (activeHead.z1 + activeHead.z2) * 0.5
      );
      soundEngine.playChime();
    } else if (activeHead.kind === 'detonate') {
      this.queue.shift();
      this.workStagnationTimer = 0;
      this.recoveryStage = 0;
      const res = this.onDetonate?.(activeHead.action);
      const summary =
        typeof res === 'string'
          ? res
          : res && typeof res === 'object'
          ? res.summary
          : 'detonate';
      this.taskInteractions.push(summary);
      this.swingTimer = 0.2;
      this.onBlockEffect?.(
        this.group.position.x,
        this.group.position.y + 1.4,
        this.group.position.z,
        '#f97316'
      );
      if (res && typeof res === 'object' && res.dangerX !== undefined && res.dangerZ !== undefined) {
        const dx = this.group.position.x - res.dangerX;
        const dz = this.group.position.z - res.dangerZ;
        const d = Math.hypot(dx, dz);
        if (d < 16) {
          this.panicYaw = d > 0.2 ? Math.atan2(dx, dz) : this.group.rotation.y + Math.PI;
          this.panicTimer = Math.max(this.panicTimer, 2.5);
        }
        this.triggerGesture('point', res.dangerX, res.dangerZ);
      } else {
        this.triggerGesture('point');
      }
      soundEngine.playChime();
    } else if (activeHead.kind === 'place' || activeHead.kind === 'remove') {
      const dx = activeHead.x - this.group.position.x;
      const dz = activeHead.z - this.group.position.z;
      const flatDist = Math.hypot(dx, dz);
      this.buildTargetAimY = activeHead.y;

      const sectorKey = `${Math.floor(activeHead.x / 10)},${Math.floor(activeHead.z / 10)}`;
      if (sectorKey !== this.lastBuildSectorKey) {
        this.lastBuildSectorKey = sectorKey;
        this.approachBlocked = false;
        this.moveStuckTimer = 0;
        this.breachAttempts = 0;
        this.lastBuildApproachDist = flatDist;
        this.buildApproachProbeTimer = 0;
        this.verticalBlockedTimer = 0;
      }

      const targetUnderground = this.isUndergroundPoint(
        activeHead.x,
        activeHead.y,
        activeHead.z,
        world
      );

      // Immediately escape if newly placed blocks trapped the companion capsule
      this.popOutOfSolidBlocks(world, targetUnderground);

      // Determine whether this build target is elevated/sky-based so companion hovers stably instead of pillar-spamming & falling
      const floorHere = this.findFloorBelow(
        this.group.position.x,
        targetUnderground ? Math.min(WORLD_MAX_Y - 1, this.group.position.y + 2) : this.group.position.y,
        this.group.position.z,
        world
      );
      const floorUnderTarget = this.findFloorBelow(
        activeHead.x,
        targetUnderground ? Math.min(WORLD_MAX_Y - 1, activeHead.y + 1) : activeHead.y - 0.5,
        activeHead.z,
        world
      );
      const needsHighReach = !targetUnderground && activeHead.y > this.group.position.y + 6.2;
      const targetIsElevated = !targetUnderground && activeHead.y - floorUnderTarget > 5.5;
      const alreadyHoveringOverGap =
        !targetUnderground &&
        this.builderHoverActive &&
        this.group.position.y - floorHere > 1.8;

      if (targetUnderground) {
        this.builderHoverActive = false;
      } else if (needsHighReach || targetIsElevated || alreadyHoveringOverGap) {
        this.builderHoverActive = true;
      } else if (
        this.builderHoverActive &&
        activeHead.y <= floorHere + 5.2 &&
        Math.abs(activeHead.y - this.group.position.y) <= 4.5
      ) {
        this.builderHoverActive = false;
      }

      if (this.builderHoverActive) {
        this.isFlyingThisFrame = true;
        this.beaconMat.color.set('#38bdf8');
        this.beaconMat.emissive.set('#0ea5e9');
        if (this.hoverThrustCooldown <= 0 && this.group.position.y - floorHere > 0.7) {
          this.hoverThrustCooldown = 0.18;
          this.onBlockEffect?.(
            this.group.position.x,
            this.group.position.y - 0.1,
            this.group.position.z,
            '#38bdf8'
          );
        }

        let desiredWorkY = THREE.MathUtils.clamp(activeHead.y + 0.65, 1.5, WORLD_MAX_Y - 1.5);
        if (
          this.collidesAt(
            this.group.position.x,
            desiredWorkY,
            this.group.position.z,
            world
          )
        ) {
          for (const dyOff of [1.5, 3.0, -1.5, 4.5, -3.0]) {
            const candY = THREE.MathUtils.clamp(desiredWorkY + dyOff, 1.5, WORLD_MAX_Y - 1.5);
            if (!this.collidesAt(this.group.position.x, candY, this.group.position.z, world)) {
              desiredWorkY = candY;
              break;
            }
          }
        }

        const vertDiff = desiredWorkY - this.group.position.y;
        const vertSpeed = 22.0 * this.movementSpeedMultiplier;
        const maxVertStep = vertSpeed * dt;
        let vertBlocked = false;
        if (Math.abs(vertDiff) > 0.08) {
          const stepY = Math.abs(vertDiff) > maxVertStep ? Math.sign(vertDiff) * maxVertStep : vertDiff;
          const nextFlyY = this.group.position.y + stepY;
          if (!this.collidesAt(this.group.position.x, nextFlyY, this.group.position.z, world)) {
            this.group.position.y = nextFlyY;
            this.verticalBlockedTimer = 0;
          } else {
            vertBlocked = true;
            this.verticalBlockedTimer += dt;
          }
        } else {
          this.verticalBlockedTimer = 0;
        }

        const reachH = 9.6;
        const outOfVertReach =
          activeHead.y > this.group.position.y + 7.8 ||
          activeHead.y < this.group.position.y - 8.2;

        if (flatDist > reachH && !this.approachBlocked) {
          const flySpeed =
            (activeHead.y - this.group.position.y > 9.0 ? 8.5 : 16.5) *
            this.movementSpeedMultiplier;
          const stepDist = Math.min(flatDist - 4.5, flySpeed * dt);
          const moved = this.tryAirFlyMove(dx, dz, stepDist, world);
          this.buildApproachProbeTimer += dt;
          if (this.buildApproachProbeTimer >= 0.75) {
            if (flatDist >= this.lastBuildApproachDist - 0.35) {
              this.moveStuckTimer += 0.65;
            } else {
              this.lastBuildApproachDist = flatDist;
              this.moveStuckTimer = 0;
            }
            this.buildApproachProbeTimer = 0;
          }
          if (!moved) {
            this.moveStuckTimer += dt;
          }
          if (this.moveStuckTimer > 1.2) {
            this.approachBlocked = true;
            this.moveStuckTimer = 0;
          }
          if (flatDist > 0.18) {
            this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(dx, dz), dt * 13);
          }
        } else if ((outOfVertReach || vertBlocked) && !this.approachBlocked) {
          const flySpeed = 14.0 * this.movementSpeedMultiplier;
          if (vertBlocked && this.verticalBlockedTimer > 0.35) {
            const exit = this.findNearestOpenAirExit(
              this.group.position.x,
              this.group.position.y,
              this.group.position.z,
              world
            );
            const exDx = exit ? exit.x - this.group.position.x : -dx;
            const exDz = exit ? exit.z - this.group.position.z : -dz;
            const movedOut = this.tryAirFlyMove(exDx, exDz, flySpeed * dt, world);
            if (!movedOut || this.verticalBlockedTimer > 1.4) {
              this.approachBlocked = true;
              this.verticalBlockedTimer = 0;
            }
          }
          if (flatDist > 0.18) {
            this.group.rotation.y = lerpAngle(this.group.rotation.y, Math.atan2(dx, dz), dt * 13);
          }
        }
      } else {
        // Grounded walking approach with A* pathfinding + underground tunneling fallback
        if (flatDist > 9.2 && !this.approachBlocked) {
          const speed = 13.8 * this.movementSpeedMultiplier;
          const stepDist = Math.min(flatDist - 4.8, speed * dt);
          const { moved, aimX, aimZ } = this.moveAlongPathOrSteer(
            activeHead.x,
            activeHead.z,
            stepDist,
            7.2,
            world,
            playerPos
          );
          isWalking = moved;

          this.buildApproachProbeTimer += dt;
          if (this.buildApproachProbeTimer >= 0.8) {
            if (flatDist >= this.lastBuildApproachDist - 0.4) {
              this.moveStuckTimer += 0.75;
              this.wallFollowSign = this.wallFollowSign === 1 ? -1 : 1;
            } else {
              this.lastBuildApproachDist = flatDist;
              this.moveStuckTimer = 0;
            }
            this.buildApproachProbeTimer = 0;
          }

          if (!moved) {
            this.moveStuckTimer += dt;
            if (this.moveStuckTimer > 0.35 && this.breachAttempts < (targetUnderground ? 8 : 5)) {
              if (this.tryBreachEscape(dx, dz, world, targetUnderground)) {
                this.breachAttempts++;
                this.moveStuckTimer = 0;
                this.pathReplanCooldown = 0;
              }
            }
          }
          const targetYaw = Math.atan2(aimX, aimZ);
          this.group.rotation.y = lerpAngle(this.group.rotation.y, targetYaw, dt * 13);
          if (this.moveStuckTimer > 1.35) {
            this.moveStuckTimer = 0;
            this.breachAttempts = 0;
            if (targetUnderground) {
              // Underground: carve pocket / execute within sector instead of trying to fly through cave roof!
              this.approachBlocked = true;
            } else {
              this.builderHoverActive = true;
            }
            isWalking = false;
          }
        }
      }

      const inHoverReach =
        this.builderHoverActive &&
        flatDist <= 9.8 &&
        activeHead.y <= this.group.position.y + 8.0 &&
        activeHead.y >= this.group.position.y - 8.4;
      const canBuildNow = this.builderHoverActive
        ? inHoverReach || this.approachBlocked
        : this.approachBlocked || (!isWalking && flatDist <= 9.4);

      if (canBuildNow) {
        if (flatDist > 0.18) {
          const targetYaw = Math.atan2(dx, dz);
          this.group.rotation.y = lerpAngle(this.group.rotation.y, targetYaw, dt * 15);
        }

        const remaining = this.queue.length;
        const speedMul = Math.max(0.4, Math.min(4.0, this.buildSpeedMultiplier));
        // Adaptive cadence: smooth hand-placed pace for small builds, burst throughput for 30K-120K+ mega-builds
        const interval =
          (remaining > 2000
            ? 0.012
            : remaining > 750
            ? 0.014
            : remaining > 220
            ? 0.016
            : 0.018) / speedMul;
        const burstPerTick =
          remaining > 20000
            ? 95
            : remaining > 10000
            ? 64
            : remaining > 5000
            ? 42
            : remaining > 2000
            ? 24
            : remaining > 750
            ? 12
            : remaining > 220
            ? 5
            : 2;
        const maxOpsThisFrame = Math.max(1, Math.round(burstPerTick * Math.max(0.85, speedMul)));
        this.stepTimer += dt;

        let changed = false;
        let opsThisFrame = 0;
        const activeReachH = this.builderHoverActive ? 9.9 : 9.4;
        const particleStride = remaining > 5000 ? 28 : remaining > 1000 ? 12 : 1;

        if (this.stepTimer >= interval) {
          this.stepTimer = Math.min(this.stepTimer - interval, interval * 2);
          while (this.queue.length > 0 && opsThisFrame < maxOpsThisFrame) {
            const step = this.queue[0];
            if (step.kind !== 'place' && step.kind !== 'remove') break;
            const sDist = Math.hypot(step.x - this.group.position.x, step.z - this.group.position.z);
            const outOfReachY =
              step.y > this.group.position.y + 8.0 ||
              (this.builderHoverActive && step.y < this.group.position.y - 8.5);
            if ((sDist > activeReachH || outOfReachY) && !this.approachBlocked) {
              break;
            }

            this.queue.shift();
            opsThisFrame++;

            this.buildCursorMesh.position.set(step.x, step.y, step.z);
            this.buildCursorMesh.visible = true;
            this.buildTargetAimY = step.y;

            if (step.kind === 'place') {
              const meta = BLOCK_CATALOG[step.type];
              (this.heldBlockMesh.material as THREE.MeshStandardMaterial).color.set(meta.color);
              this.heldBlockMesh.visible = true;

              if (
                meta.solid &&
                Math.abs(step.x - this.group.position.x) < 0.68 &&
                Math.abs(step.z - this.group.position.z) < 0.68 &&
                step.y >= Math.round(this.group.position.y) &&
                step.y <= Math.round(this.group.position.y + 1.5)
              ) {
                const bCenterX =
                  this.buildCenterCount > 0 ? this.buildCenterSumX / this.buildCenterCount : step.x;
                const bCenterZ =
                  this.buildCenterCount > 0 ? this.buildCenterSumZ / this.buildCenterCount : step.z;
                const adj: Array<[number, number]> = [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                  [1, 1],
                  [-1, -1],
                  [1, -1],
                  [-1, 1],
                  [2, 0],
                  [-2, 0],
                  [0, 2],
                  [0, -2],
                ];
                adj.sort((a, b) => {
                  const da = Math.hypot(step.x + a[0] - bCenterX, step.z + a[1] - bCenterZ);
                  const db = Math.hypot(step.x + b[0] - bCenterX, step.z + b[1] - bCenterZ);
                  return db - da;
                });
                let steppedClear = false;
                for (const [ox, oz] of adj) {
                  const cx = step.x + ox;
                  const cz = step.z + oz;
                  if (!this.collidesAt(cx, this.group.position.y, cz, world)) {
                    this.group.position.x = cx;
                    this.group.position.z = cz;
                    steppedClear = true;
                    break;
                  }
                }
                if (!steppedClear) {
                  const stepUpY = Math.max(this.group.position.y, step.y + 0.55);
                  if (!this.collidesAt(this.group.position.x, stepUpY, this.group.position.z, world)) {
                    this.group.position.y = stepUpY;
                  }
                }
              }

              const existingBefore = world.getBlock(step.x, step.y, step.z);
              if (
                world.setBlock(
                  step.x,
                  step.y,
                  step.z,
                  step.type,
                  true,
                  this.activeUndoLog,
                  step.shape ?? 'cube',
                  step.facing ?? 'n'
                )
              ) {
                changed = true;
                if (existingBefore) {
                  this.taskReplacedCount++;
                }
                this.recordPlacedStat(step.x, step.y, step.z, step.type);
                if (opsThisFrame === 1 || opsThisFrame % particleStride === 0) {
                  if (opsThisFrame === 1) {
                    soundEngine.playPlace((step.y % 6) * 0.25);
                  }
                  this.onBlockEffect?.(step.x, step.y, step.z, meta.color);
                }
              }
            } else {
              if (!this.carriedItem) {
                this.heldBlockMesh.visible = false;
              }
              const prev = world.getBlock(step.x, step.y, step.z);
              if (world.removeBlock(step.x, step.y, step.z, this.activeUndoLog)) {
                changed = true;
                this.taskRemovedCount++;
                if (opsThisFrame === 1 || opsThisFrame % particleStride === 0) {
                  if (opsThisFrame === 1) {
                    soundEngine.playBreak();
                  }
                  if (prev) {
                    this.onBlockEffect?.(
                      step.x,
                      step.y,
                      step.z,
                      BLOCK_CATALOG[prev.type].color
                    );
                  }
                }
              }
            }

            this.swingTimer = 0.16;
            this.processedBatchBlocks++;
          }
        }

        if (opsThisFrame > 0) {
          this.workStagnationTimer = 0;
          this.recoveryStage = 0;
        }

        if (changed) {
          world.syncMeshes();
          const prog =
            this.totalBatchBlocks > 0
              ? Math.min(1, this.processedBatchBlocks / this.totalBatchBlocks)
              : 1;
          this.emitStatus(
            true,
            `Building (${this.processedBatchBlocks}/${this.totalBatchBlocks})`,
            prog
          );

          if (
            !this.midCheckpointFired &&
            this.totalBatchBlocks >= 350 &&
            prog >= 0.5 &&
            prog < 0.9
          ) {
            this.midCheckpointFired = true;
            const qInfo = this.getQueueSummary();
            const qB = qInfo.bounds;
            const hasPlaced = Number.isFinite(this.taskMinX);
            const unionBounds =
              hasPlaced && qB
                ? {
                    x1: Math.min(this.taskMinX, qB.x1),
                    y1: Math.min(this.taskMinY, qB.y1),
                    z1: Math.min(this.taskMinZ, qB.z1),
                    x2: Math.max(this.taskMaxX, qB.x2),
                    y2: Math.max(this.taskMaxY, qB.y2),
                    z2: Math.max(this.taskMaxZ, qB.z2),
                  }
                : qB ??
                  (hasPlaced
                    ? {
                        x1: this.taskMinX,
                        y1: this.taskMinY,
                        z1: this.taskMinZ,
                        x2: this.taskMaxX,
                        y2: this.taskMaxY,
                        z2: this.taskMaxZ,
                      }
                    : undefined);
            this.onMidBuildCheckpoint?.({
              label: this.activeBuildLabel || 'building',
              progress: prog,
              placed: this.taskPlacedCount,
              total: this.totalBatchBlocks,
              bounds: unionBounds,
            });
          }
        }
      }
    }
    }

    if (this.panicTimer > 0) {
      this.panicTimer = Math.max(0, this.panicTimer - dt);
      if (this.blastVel.lengthSq() <= 0.08 && !this.queue[0] && this.behaviorMode !== 'pilot') {
        const fleeStep = 8.2 * dt;
        const fx = Math.sin(this.panicYaw) * fleeStep;
        const fz = Math.cos(this.panicYaw) * fleeStep;
        if (!this.tryMoveHorizontal(fx, fz, world)) {
          this.panicYaw += Math.PI * 0.65;
        }
        this.group.rotation.y = lerpAngle(this.group.rotation.y, this.panicYaw, dt * 12);
        isWalking = true;
      }
    }

    // Ground & jump physics (supports blast launch, manual pilot jumping, sky-builder hover, & gentle landing)
    if (this.blastVel.lengthSq() > 0.04) {
      this.blastVel.y -= 22 * dt;
      const hMoved = this.tryMoveHorizontal(this.blastVel.x * dt, this.blastVel.z * dt, world);
      if (!hMoved) {
        this.blastVel.x *= 0.35;
        this.blastVel.z *= 0.35;
      }
      const nextY = this.group.position.y + this.blastVel.y * dt;
      const floorY = this.findFloorBelow(
        this.group.position.x,
        Math.max(this.group.position.y, nextY) + 0.35,
        this.group.position.z,
        world
      );
      if (this.blastVel.y <= 0 && nextY <= floorY) {
        this.group.position.y = floorY;
        if (this.blastVel.y < -6.5) {
          this.blastVel.y = Math.abs(this.blastVel.y) * 0.28;
        } else {
          this.blastVel.y = 0;
        }
        this.blastVel.x *= 0.68;
        this.blastVel.z *= 0.68;
      } else if (this.collidesAt(this.group.position.x, nextY, this.group.position.z, world)) {
        if (this.blastVel.y > 0) {
          this.blastVel.y = -Math.abs(this.blastVel.y) * 0.2;
        } else {
          this.group.position.y = floorY;
          this.blastVel.set(0, 0, 0);
        }
      } else {
        this.group.position.y = THREE.MathUtils.clamp(nextY, 0.5, WORLD_MAX_Y + 6);
      }
      this.blastVel.x *= Math.max(0, 1 - dt * 1.35);
      this.blastVel.z *= Math.max(0, 1 - dt * 1.35);
      if (
        Math.abs(this.blastVel.x) < 0.16 &&
        Math.abs(this.blastVel.z) < 0.16 &&
        Math.abs(this.blastVel.y) < 0.3 &&
        this.group.position.y <= floorY + 0.25
      ) {
        this.blastVel.set(0, 0, 0);
      }
      this.isFlyingThisFrame = true;
    } else if (this.behaviorMode === 'pilot' && !this.queue[0]) {
      this.pilotVelY -= 21 * dt;
      const nextY = this.group.position.y + this.pilotVelY * dt;
      const floorY = this.findFloorBelow(
        this.group.position.x,
        Math.max(this.group.position.y, nextY),
        this.group.position.z,
        world
      );
      if (this.pilotVelY <= 0 && nextY <= floorY) {
        this.group.position.y = floorY;
        this.pilotVelY = 0;
        this.pilotOnGround = true;
      } else if (this.collidesAt(this.group.position.x, nextY, this.group.position.z, world)) {
        if (this.pilotVelY > 0) {
          this.pilotVelY = 0;
        } else {
          this.group.position.y = floorY;
          this.pilotVelY = 0;
          this.pilotOnGround = true;
        }
      } else {
        this.group.position.y = Math.max(0.5, nextY);
        this.pilotOnGround = false;
      }
    } else if (!this.builderHoverActive) {
      let targetY = this.findFloorBelow(
        this.group.position.x,
        this.group.position.y,
        this.group.position.z,
        world
      );
      const wx = Math.round(this.group.position.x);
      const wz = Math.round(this.group.position.z);
      const footY = Math.round(this.group.position.y + 0.35);
      const footType = world.getBlock(wx, footY, wz)?.type;
      if (footType === 'water') {
        targetY = Math.max(targetY, footY - 0.15 + Math.sin(elapsed * 3.4) * 0.08);
        if (isWalking && this.waterSplashCooldown <= 0) {
          this.waterSplashCooldown = 0.28;
          this.onBlockEffect?.(wx, footY + 0.2, wz, '#60a5fa');
        }
      } else if (footType === 'lava' || footType === 'acid') {
        targetY = Math.max(targetY, footY + 0.45);
        if (this.waterSplashCooldown <= 0) {
          this.waterSplashCooldown = 0.25;
          this.onBlockEffect?.(wx, footY + 0.4, wz, footType === 'lava' ? '#fb923c' : '#84cc16');
        }
      }
      const dampRate = this.group.position.y - targetY > 3.0 ? 5.5 : 14;
      this.group.position.y = THREE.MathUtils.damp(this.group.position.y, targetY, dampRate, dt);
    }

    if (!this.builderHoverActive && !this.isThinking) {
      this.beaconMat.color.set('#34d399');
      this.beaconMat.emissive.set('#10b981');
    }

    // Base target poses for smooth damped animation
    let targetLeftLegX = 0;
    let targetRightLegX = 0;
    let targetLeftArmX = -Math.sin(elapsed * 2) * 0.04;
    let targetLeftArmZ = -0.05;
    let targetRightArmX = Math.sin(elapsed * 2) * 0.04;
    let targetRightArmZ = 0.05;
    let targetHeadX = this.behaviorMode === 'roam' && !isWalking ? this.curiousLookPitch : 0;
    if (this.buildTargetAimY !== null && !this.activeGesture) {
      const eyeY = this.group.position.y + 1.65;
      targetHeadX = THREE.MathUtils.clamp((eyeY - this.buildTargetAimY) * 0.18, -0.75, 0.55);
    }
    let targetHeadY = this.behaviorMode === 'roam' && !isWalking ? this.curiousLookYaw : 0;
    let targetBodyY = Math.sin(elapsed * 2.2) * 0.025; // idle breath bob

    if (this.isFlyingThisFrame) {
      targetLeftLegX = 0.2 + Math.sin(elapsed * 3.5) * 0.06;
      targetRightLegX = -0.14 + Math.cos(elapsed * 3.5) * 0.06;
      targetLeftArmX = -0.18;
      targetLeftArmZ = -0.26;
      targetRightArmX = -0.18;
      targetRightArmZ = 0.26;
      targetBodyY = Math.sin(elapsed * 4.5) * 0.11;
    } else if (isWalking) {
      this.walkPhase += dt * 11.5;
      const swing = Math.sin(this.walkPhase) * 0.68;
      targetLeftLegX = swing;
      targetRightLegX = -swing;
      targetLeftArmX = -swing * 0.78;
      targetRightArmX = swing * 0.78;
      targetBodyY = Math.abs(Math.cos(this.walkPhase)) * 0.06;
    }

    // Thinking pose overrides idle arms & head
    if (this.isThinking && !isWalking && !this.activeGesture) {
      targetRightArmX = -1.35;
      targetRightArmZ = -0.45;
      targetHeadX = -0.15 + Math.sin(elapsed * 2.5) * 0.06;
      targetHeadY = Math.sin(elapsed * 1.4) * 0.16;
    }

    // Expressive active gesture
    if (this.activeGesture) {
      this.activeGesture.timer -= dt;
      const g = this.activeGesture;
      const t = g.duration - g.timer;
      if (g.timer <= 0) {
        this.activeGesture = null;
        this.jumpOffset = 0;
      } else if (g.type === 'wave') {
        targetRightArmX = -Math.PI * 0.84;
        targetRightArmZ = 0.35 + Math.sin(t * 13) * 0.38;
        targetHeadY = Math.sin(t * 4) * 0.12;
      } else if (g.type === 'nod') {
        targetHeadX = Math.sin(t * 14) * 0.28;
      } else if (g.type === 'point') {
        if (g.targetX !== undefined && g.targetZ !== undefined) {
          const px = g.targetX - this.group.position.x;
          const pz = g.targetZ - this.group.position.z;
          if (Math.hypot(px, pz) > 0.3) {
            this.group.rotation.y = lerpAngle(
              this.group.rotation.y,
              Math.atan2(px, pz),
              dt * 12
            );
          }
        }
        targetRightArmX = -Math.PI * 0.52;
        targetRightArmZ = 0.05;
        targetHeadX = -0.08;
      } else if (g.type === 'celebrate') {
        targetLeftArmX = -Math.PI * 0.86;
        targetRightArmX = -Math.PI * 0.86;
        targetLeftArmZ = -0.35 - Math.sin(t * 12) * 0.2;
        targetRightArmZ = 0.35 + Math.sin(t * 12) * 0.2;
        this.jumpOffset = Math.abs(Math.sin(t * Math.PI * 2.2)) * 0.55;
        this.group.rotation.y += dt * 4.5;
      } else if (g.type === 'jump') {
        const norm = t / g.duration;
        this.jumpOffset = Math.sin(norm * Math.PI) * 0.72;
        targetLeftArmX = -0.7;
        targetRightArmX = -0.7;
        targetLeftLegX = 0.35;
        targetRightLegX = -0.25;
      }
    } else {
      this.jumpOffset = THREE.MathUtils.damp(this.jumpOffset, 0, 14, dt);
    }

    // Active block-placing swing overrides right arm
    if (this.swingTimer > 0) {
      const p = Math.sin((this.swingTimer / 0.16) * Math.PI);
      targetRightArmX = -0.75 - p * 0.95;
      targetRightArmZ = 0.18;
    }

    // Smooth exponential damping across all joints
    this.leftLegPivot.rotation.x = THREE.MathUtils.damp(
      this.leftLegPivot.rotation.x,
      targetLeftLegX,
      16,
      dt
    );
    this.rightLegPivot.rotation.x = THREE.MathUtils.damp(
      this.rightLegPivot.rotation.x,
      targetRightLegX,
      16,
      dt
    );
    this.leftArmPivot.rotation.x = THREE.MathUtils.damp(
      this.leftArmPivot.rotation.x,
      targetLeftArmX,
      16,
      dt
    );
    this.leftArmPivot.rotation.z = THREE.MathUtils.damp(
      this.leftArmPivot.rotation.z,
      targetLeftArmZ,
      14,
      dt
    );
    this.rightArmPivot.rotation.x = THREE.MathUtils.damp(
      this.rightArmPivot.rotation.x,
      targetRightArmX,
      18,
      dt
    );
    this.rightArmPivot.rotation.z = THREE.MathUtils.damp(
      this.rightArmPivot.rotation.z,
      targetRightArmZ,
      16,
      dt
    );
    this.headPivot.rotation.x = THREE.MathUtils.damp(
      this.headPivot.rotation.x,
      targetHeadX,
      14,
      dt
    );
    this.headPivot.rotation.y = THREE.MathUtils.damp(
      this.headPivot.rotation.y,
      targetHeadY,
      12,
      dt
    );
    this.bodyPivot.position.y = THREE.MathUtils.damp(
      this.bodyPivot.position.y,
      targetBodyY + this.jumpOffset,
      18,
      dt
    );
  }

  public dispose() {
    this.group.removeFromParent();
    this.buildCursorMesh.removeFromParent();
    this.disposables.forEach((d) => d.dispose());
  }
}

function lerpAngle(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, t);
}
