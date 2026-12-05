import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BLOCK_CATALOG,
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type BlockFacing,
  type BlockShape,
  type BlockType,
  type CompanionAction,
  type CompanionBehaviorMode,
  type WorldContextSnapshot,
} from '../types/game';
import { BotManager } from './botManager';
import { CompanionActor } from './companionActor';
import { InventionManager } from './customObjects';
import { RedstoneSystem } from './redstoneSystem';
import { soundEngine } from './sound';
import { createBlockMaterials, type BlockMaterialSet } from './textures';
import { VoxelWorld } from './voxelWorld';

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
}

const MAX_PARTICLES = 160;

export interface EngineCallbacks {
  onCoordsChange?: (pos: { x: number; y: number; z: number; facing: string }) => void;
  onCompanionStatus?: (status: { busy: boolean; label: string; progress: number }) => void;
  onBehaviorModeChange?: (mode: CompanionBehaviorMode) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onFlyModeChange?: (flying: boolean) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  onShapeChange?: (shape: BlockShape, facing: BlockFacing) => void;
  onWebglError?: (msg: string | null) => void;
}

export class VoxelGameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;
  private readonly materialSet: BlockMaterialSet;
  public readonly world: VoxelWorld;
  public readonly companion: CompanionActor;
  public readonly inventions: InventionManager;
  public readonly bots: BotManager;
  public readonly redstone = new RedstoneSystem();
  private readonly actorPositionsScratch: THREE.Vector3[] = [];
  private readonly horizonMesh: THREE.Mesh;
  private readonly highlightBox: THREE.LineSegments;
  private readonly placeGhostBox: THREE.LineSegments;
  private readonly cloudsGroup = new THREE.Group();
  private readonly starsPoints: THREE.Points;
  private readonly starsMat: THREE.PointsMaterial;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly hearthLight: THREE.PointLight;
  private readonly skyColor = new THREE.Color('#8bc6ec');
  private readonly clock = new THREE.Clock();
  private readonly raycaster = new THREE.Raycaster();

  // First-person held block viewmodel
  private readonly viewmodelGroup = new THREE.Group();
  private readonly heldBlockViewMesh: THREE.Mesh;
  private viewSwingTimer = 0;
  private walkBobPhase = 0;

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

  // Player state
  public readonly playerPos = new THREE.Vector3(0, 5.5, 6);
  private readonly playerVel = new THREE.Vector3(0, 0, 0);
  private visualEyeY = 5.5 + 1.62;
  private yaw = 0;
  private pitch = -0.08;
  private targetYaw = 0;
  private targetPitch = -0.08;
  private onGround = false;
  private wasOnGround = false;
  private wasInWater = false;
  private airFallPeakY = 5.5;
  public flyMode = false;
  public cameraMode: CameraMode = 'first';
  private thirdPersonDist = 5.6;
  private orbitDist = 13.0;
  private smoothCamDist = 5.6;
  public selectedBlock: BlockType = 'oak_planks';
  public selectedShape: BlockShape = 'cube';
  public selectedFacing: BlockFacing = 'n';
  public toolMode: 'auto' | 'place' | 'mine' = 'auto';
  public timeOfDay: TimeOfDay = 'day';

  // Input state
  private readonly keys = new Set<string>();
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
  private companionLabelEl: HTMLElement | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this.skyColor;
    this.scene.fog = new THREE.Fog(this.skyColor.getHex(), 72, 215);

    this.camera = new THREE.PerspectiveCamera(70, width / height, 0.08, 320);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight('#d6f0ff', '#544634', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 1.65);
    this.sunLight.position.set(52, 76, 42);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 220;
    const d = 88;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    const rim = new THREE.DirectionalLight('#b7dcff', 0.42);
    rim.position.set(-34, 24, -36);
    this.scene.add(rim);

    // Warm lantern light near spawn
    this.hearthLight = new THREE.PointLight('#ffb74d', 2.4, 14, 1.8);
    this.hearthLight.position.set(4, 7.2, -3);
    this.scene.add(this.hearthLight);

    // Starfield for night mode
    const starCount = 360;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.15 + Math.random() * 0.85);
      const r = 205;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starsMat = new THREE.PointsMaterial({
      color: '#e2e8f0',
      size: 0.9,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.starsPoints = new THREE.Points(starsGeo, this.starsMat);
    this.scene.add(this.starsPoints);

    // Block materials & voxel world
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.materialSet = createBlockMaterials(maxAniso);
    this.world = new VoxelWorld(this.materialSet);
    this.scene.add(this.world.group);

    // Distant ocean skirt outside the 193x193 world so horizon looks seamless
    const horizonGeo = new THREE.PlaneGeometry(640, 640);
    horizonGeo.rotateX(-Math.PI / 2);
    const horizonMat = new THREE.MeshStandardMaterial({
      color: '#2569b8',
      roughness: 0.25,
      metalness: 0.1,
    });
    this.horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    this.horizonMesh.position.y = 1.95;
    this.horizonMesh.receiveShadow = true;
    this.scene.add(this.horizonMesh);

    this.inventions = new InventionManager(this.scene);
    this.bots = new BotManager(this.scene);
    this.bots.extraCollidesAt = (px, py, pz, r, h) =>
      this.inventions.collidesWithCapsule(px, py, pz, r, h);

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
      });
    }

    // Companion actor
    this.companion = new CompanionActor(this.scene, maxAniso);
    this.companion.spawnAt(0, 0, this.world);
    this.companion.onStatusChange = (status) => {
      this.callbacks.onCompanionStatus?.(status);
    };
    this.companion.onBehaviorModeChange = (mode) => {
      this.callbacks.onBehaviorModeChange?.(mode);
    };
    this.companion.onBlockEffect = (x, y, z, color) => {
      this.spawnBlockParticles(x, y, z, color, 7);
      this.redstone.markDirty();
    };
    this.companion.onSpawnInvention = (act) => {
      this.inventions.spawnInvention(act, this.world);
    };
    this.companion.onSpawnBot = (act) => {
      this.bots.spawnBot(act, this.world);
    };
    this.companion.onCommandBots = (act) => {
      this.bots.commandBots(act);
    };
    this.companion.onBuildComplete = (label, x, y, z) => {
      this.world.registerLandmark(label, x, y, z, label);
    };
    this.companion.extraCollidesAt = (px, py, pz, r, h) =>
      this.inventions.collidesWithCapsule(px, py, pz, r, h);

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

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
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
      { x: -72, y: 31, z: -68, w: 12, d: 7 },
      { x: -42, y: 29, z: -38, w: 10, d: 6 },
      { x: 24, y: 31, z: -32, w: 11, d: 6 },
      { x: 74, y: 33, z: -56, w: 13, d: 7 },
      { x: -18, y: 30, z: 32, w: 9, d: 5 },
      { x: 38, y: 32, z: 34, w: 11, d: 6 },
      { x: -76, y: 32, z: 58, w: 12, d: 7 },
      { x: 4, y: 29, z: -78, w: 10, d: 6 },
      { x: -58, y: 30, z: 8, w: 9, d: 5 },
      { x: 64, y: 31, z: -6, w: 11, d: 6 },
      { x: 18, y: 33, z: 74, w: 12, d: 6 },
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
    const mat = this.materialSet.materials[block];
    this.heldBlockViewMesh.material = mat;
    this.playerHeldMesh.material = mat;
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

  public resetWorldEntities() {
    this.inventions.clearAll();
    this.bots.clearAll();
    this.redstone.reset();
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
    this.viewmodelGroup.visible = mode === 'first';
    this.playerAvatar.visible = mode !== 'first';
    this.callbacks.onCameraModeChange?.(mode);
  }

  public setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
    if (tod === 'day') {
      this.skyColor.set('#8bc6ec');
      this.sunLight.color.set('#fff2d6');
      this.sunLight.intensity = 1.65;
      this.sunLight.position.set(24, 38, 18);
      this.hemiLight.color.set('#d6f0ff');
      this.hemiLight.groundColor.set('#544634');
      this.hemiLight.intensity = 0.85;
      this.starsMat.opacity = 0;
      this.hearthLight.intensity = 1.4;
      this.cloudsGroup.visible = true;
    } else if (tod === 'sunset') {
      this.skyColor.set('#d9876c');
      this.sunLight.color.set('#ff9e5e');
      this.sunLight.intensity = 1.45;
      this.sunLight.position.set(-34, 14, -18);
      this.hemiLight.color.set('#ffd2b3');
      this.hemiLight.groundColor.set('#3d2c36');
      this.hemiLight.intensity = 0.72;
      this.starsMat.opacity = 0.25;
      this.hearthLight.intensity = 3.2;
      this.cloudsGroup.visible = true;
    } else {
      this.skyColor.set('#0c1528');
      this.sunLight.color.set('#93c5fd');
      this.sunLight.intensity = 0.42;
      this.sunLight.position.set(-20, 32, 22);
      this.hemiLight.color.set('#283c66');
      this.hemiLight.groundColor.set('#141923');
      this.hemiLight.intensity = 0.45;
      this.starsMat.opacity = 0.92;
      this.hearthLight.intensity = 5.5;
      this.cloudsGroup.visible = false;
    }
    this.scene.background = this.skyColor;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.skyColor);
    }
  }

  private spawnBlockParticles(
    x: number,
    y: number,
    z: number,
    color: string,
    count = 9
  ) {
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.55;
      p.y = y + (Math.random() - 0.5) * 0.55;
      p.z = z + (Math.random() - 0.5) * 0.55;
      p.vx = (Math.random() - 0.5) * 3.4;
      p.vy = 1.6 + Math.random() * 2.6;
      p.vz = (Math.random() - 0.5) * 3.4;
      p.maxLife = 0.36 + Math.random() * 0.25;
      p.life = p.maxLife;
      p.color = color;
      spawned++;
    }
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
      p.vy -= 12 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const s = Math.max(0.05, p.life / p.maxLife);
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
    const pz = Math.round(this.playerPos.z);
    const dirX = -Math.sin(this.yaw);
    const dirZ = -Math.cos(this.yaw);
    const tx = THREE.MathUtils.clamp(Math.round(px + dirX * 3), WORLD_MIN_XZ, WORLD_MAX_XZ);
    const tz = THREE.MathUtils.clamp(Math.round(pz + dirZ * 3), WORLD_MIN_XZ, WORLD_MAX_XZ);
    this.companion.enqueueActions(
      [
        { kind: 'move', x: tx, z: tz, reason: 'Called by player' },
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

  public enqueueCompanionActions(actions: CompanionAction[], options?: { interrupt?: boolean }) {
    this.companion.enqueueActions(actions, this.world, options);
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

    return {
      playerPos: { x: px, y: py, z: pz },
      playerFacing: {
        dx: Number(dx.toFixed(2)),
        dz: Number(dz.toFixed(2)),
        cardinal,
      },
      inFrontPos: { x: frontX, y: frontY, z: frontZ },
      companionPos: { x: compX, y: compY, z: compZ },
      companionTrapped: this.companion.isTrapped(this.world),
      groundHeightGrid,
      placedStructuresSummary: this.world.getPlacedStructuresSummary(),
      activeBotsSummary: this.bots.getSummary(),
      activeInventionsSummary: this.inventions.getSummary(),
      companionMode: this.companion.behaviorMode,
      activeQueueCount: queueInfo.count,
      activeTaskLabel: queueInfo.label,
    };
  }

  private getCardinalLabel(dx: number, dz: number): string {
    if (Math.abs(dx) > Math.abs(dz)) {
      return dx > 0 ? 'East (+X)' : 'West (-X)';
    }
    return dz > 0 ? 'South (+Z)' : 'North (-Z)';
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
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
      this.toggleFlyMode();
    } else if (e.code === 'KeyV') {
      this.cycleCameraMode();
    } else if (e.code === 'KeyR') {
      this.rotateFacing();
    } else if (e.code === 'KeyE') {
      const target = this.raycastTargetBlock();
      if (target) {
        this.redstone.interactAt(target.block.x, target.block.y, target.block.z, this.world);
      }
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

    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragMoved = false;

    if (!this.isPointerLocked()) {
      this.isDraggingLook = true;
      this.updatePointerNdc(e);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.isPointerLocked()) {
      const sens = 0.0022;
      this.targetYaw -= e.movementX * sens;
      this.targetPitch = THREE.MathUtils.clamp(
        this.targetPitch - e.movementY * sens,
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
      const sens = 0.0044;
      this.targetYaw -= dx * sens;
      this.targetPitch = THREE.MathUtils.clamp(
        this.targetPitch - dy * sens,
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

    if (e.button === 0) {
      if (this.toolMode === 'place' || e.shiftKey) {
        this.interactBlock('place');
      } else {
        this.interactBlock('mine');
      }
    } else if (e.button === 2) {
      this.interactBlock('place');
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
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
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
    this.raycaster.far = this.cameraMode === 'first' ? 9 : 26;
    this.raycaster.setFromCamera(_mouseNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.world.meshArray, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const block = this.world.getBlockFromRaycastHit(hit);
    if (!block || !hit.face) return null;

    return { block, normal: hit.face.normal };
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
        const blockHit = (() => {
          if (this.isPointerLocked() || !this.hasPointerHover) {
            _mouseNdc.set(0, 0);
          } else {
            _mouseNdc.set(this.pointerNdcX, this.pointerNdcY);
          }
          this.raycaster.far = farLimit;
          this.raycaster.setFromCamera(_mouseNdc, this.camera);
          const bh = this.raycaster.intersectObjects(this.world.meshArray, false);
          return bh[0] ?? null;
        })();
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
        this.world.syncMeshes();
        this.redstone.markDirty();
        soundEngine.playBreak();
        this.spawnBlockParticles(block.x, block.y, block.z, color, 10);
        this.viewSwingTimer = 0.2;
      }
    } else {
      // Right-clicking a Redstone switch/button/repeater interacts with it directly
      if (
        this.toolMode === 'auto' &&
        (block.type === 'redstone_lever' ||
          block.type === 'redstone_button' ||
          block.type === 'redstone_repeater')
      ) {
        if (this.redstone.interactAt(block.x, block.y, block.z, this.world)) {
          this.viewSwingTimer = 0.16;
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
    if (this.inventions.collidesWithCapsule(px, py, pz, r, h)) {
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

    let moveF = 0;
    let moveR = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveF -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveR += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveR -= 1;

    const pilotingCompanion = this.companion.behaviorMode === 'pilot';
    if (pilotingCompanion) {
      _rayDir.set(0, 0, 0).addScaledVector(_forward, moveF).addScaledVector(_right, moveR);
      const isSprintingPilot =
        moveF > 0 && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
      const pilotSpeed = isSprintingPilot ? 7.6 : 5.2;
      this.companion.pilotMove(
        _rayDir.x,
        _rayDir.z,
        pilotSpeed,
        this.keys.has('Space'),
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

    const isSprinting =
      !this.flyMode &&
      !inWater &&
      moveF > 0 &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
    const maxSpeed = this.flyMode ? 10.5 : inWater ? 3.5 : isSprinting ? 8.0 : 5.6;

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
    const targetFov = isSprinting || (this.flyMode && flatSpeed > 6) ? 76 : 70;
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
        if (this.keys.has('Space')) vy += 7.0;
        if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) vy -= 7.0;
      }
      this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, vy, 12, dt);
      const nextY = THREE.MathUtils.clamp(
        this.playerPos.y + this.playerVel.y * dt,
        1,
        WORLD_MAX_Y + 6
      );
      if (!this.collidesAt(this.playerPos.x, nextY, this.playerPos.z)) {
        this.playerPos.y = nextY;
      }
      this.onGround = false;
      this.airFallPeakY = this.playerPos.y;
    } else if (inWater) {
      if (!pilotingCompanion && this.keys.has('Space')) {
        this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, 4.4, 10, dt);
      } else if (
        !pilotingCompanion &&
        (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'))
      ) {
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
          const landY = Math.max(hitTop !== null ? hitTop + 0.5 : -Infinity, invTop ?? -Infinity);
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
      if (!pilotingCompanion && this.keys.has('Space') && this.onGround) {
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
          const landY = Math.max(hitTop !== null ? hitTop + 0.5 : -Infinity, invTop ?? -Infinity);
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

    this.wasInWater = inWater;
    if ((this.onGround || inWater) && flatSpeed > 0.6) {
      this.walkBobPhase += dt * (isSprinting ? 13 : inWater ? 6.5 : 9.5);
    }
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

    if (this.cameraMode === 'first') {
      this.camera.position.set(this.playerPos.x, this.visualEyeY, this.playerPos.z);
      this.camera.rotation.y = this.yaw;
      this.camera.rotation.x = this.pitch;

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
      const targetDist =
        this.cameraMode === 'third' ? this.thirdPersonDist : this.orbitDist;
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

      const camX = focusX + backX * actualDist;
      const camY = Math.max(1.2, focusY + backY * actualDist);
      const camZ = focusZ + backZ * actualDist;

      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(focusX, focusY - 0.15, focusZ);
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

  private tick = () => {
    if (this.disposed) return;

    const delta = this.clock.getDelta();
    const dt = Math.min(delta, 0.05);
    const elapsed = this.clock.getElapsedTime();

    this.updatePlayer(dt);
    this.companion.update(dt, this.world, this.playerPos, elapsed);
    this.inventions.update(dt, elapsed);
    this.bots.update(dt, this.world, this.playerPos, elapsed, this.companion.group.position);
    this.resolvePlayerActorCollisions(false);
    this.actorPositionsScratch.length = 0;
    this.actorPositionsScratch.push(this.playerPos, this.companion.group.position);
    for (const bot of this.bots.bots) {
      this.actorPositionsScratch.push(bot.group.position);
    }
    this.redstone.update(dt, this.world, this.actorPositionsScratch, (x, y, z, color) => {
      this.spawnBlockParticles(x, y, z, color, 5);
    });
    this.syncCamera(dt);
    this.updateParticles(dt);

    // Subtle lantern warmth flicker
    if (this.timeOfDay !== 'day') {
      this.hearthLight.intensity =
        (this.timeOfDay === 'night' ? 5.2 : 3.0) + Math.sin(elapsed * 7.5) * 0.35;
    }

    // Gentle cloud drift
    this.cloudsGroup.children.forEach((c, idx) => {
      c.position.x += dt * (0.25 + idx * 0.04);
      if (c.position.x > 105) c.position.x = -105;
    });

    // Update target block wireframe highlight & placement ghost
    const target = this.raycastTargetBlock();
    if (target) {
      this.highlightBox.position.set(target.block.x, target.block.y, target.block.z);
      this.highlightBox.visible = true;
      if (this.toolMode === 'place') {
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

    this.updateCompanionLabel();

    if (elapsed - this.lastCoordsEmit > 0.12) {
      this.lastCoordsEmit = elapsed;
      const dx = -Math.sin(this.yaw);
      const dz = -Math.cos(this.yaw);
      this.callbacks.onCoordsChange?.({
        x: Math.round(this.playerPos.x),
        y: Math.round(this.playerPos.y),
        z: Math.round(this.playerPos.z),
        facing: this.getCardinalLabel(dx, dz),
      });
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const canvas = this.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    canvas.removeEventListener('webglcontextlost', this.onWebglContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onWebglContextRestored);

    this.companion.dispose();
    this.inventions.dispose();
    this.bots.dispose();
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
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
