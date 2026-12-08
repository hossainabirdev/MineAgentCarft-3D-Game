import * as THREE from 'three';
import {
  WORLD_MAX_XZ,
  WORLD_MIN_XZ,
  WORLD_WATER_Y,
  type CreatureBehavior,
  type CreatureSpecies,
} from '../types/game';
import type { VoxelWorld } from './voxelWorld';

export interface CreatureEnvironmentContext {
  timeOfDay: 'day' | 'sunset' | 'night';
  weather: 'clear' | 'rain' | 'storm';
  radiationZones: Array<{ x: number; z: number; radius: number }>;
  activeFuses: Array<{ x: number; y: number; z: number; isNuclear?: boolean }>;
}

export interface SerializedCreatureRecord {
  id: string;
  name: string;
  species: CreatureSpecies;
  x: number;
  y: number;
  z: number;
  yaw: number;
  color?: string;
  behavior: CreatureBehavior;
  scale?: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  ambient?: boolean;
}

type HabitatKind = 'sky' | 'land' | 'water';

interface CreatureRig {
  root: THREE.Group;
  body: THREE.Group;
  head?: THREE.Group;
  leftWingInner?: THREE.Group;
  leftWingOuter?: THREE.Group;
  rightWingInner?: THREE.Group;
  rightWingOuter?: THREE.Group;
  legs: THREE.Group[];
  tail?: THREE.Group;
  tailTip?: THREE.Group;
  finLeft?: THREE.Group;
  finRight?: THREE.Group;
}

interface CreatureEntity {
  id: string;
  name: string;
  species: CreatureSpecies;
  habitat: HabitatKind;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  blastVel: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  home: THREE.Vector3;
  behavior: CreatureBehavior;
  scale: number;
  colorHex: string;
  phase: number;
  decisionTimer: number;
  panicTimer: number;
  tumblePitch: number;
  tumbleRoll: number;
  tumbleSpin: number;
  speed: number;
  cruiseAlt: number;
  leapTimer: number;
  leapVy: number;
  fatalBlastTimer?: number;
  fatalOnImpact?: boolean;
  blastAge?: number;
  ambient: boolean;
  rig: CreatureRig;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

export interface CreatureBlastResult {
  vanished: Array<{ x: number; y: number; z: number; color: string; habitat: HabitatKind }>;
  launched: Array<{ x: number; y: number; z: number; color: string; habitat: HabitatKind }>;
}

const SKY_SPECIES = new Set<CreatureSpecies>([
  'eagle',
  'parrot',
  'pigeon',
  'owl',
  'seagull',
  'duck',
]);

const WATER_SPECIES = new Set<CreatureSpecies>([
  'fish',
  'clownfish',
  'shark',
  'dolphin',
  'turtle',
]);

const SPECIES_DEFAULT_COLORS: Record<CreatureSpecies, { main: string; accent: string; belly: string }> = {
  eagle: { main: '#5c3b22', accent: '#f5efe6', belly: '#3e2715' },
  parrot: { main: '#e53935', accent: '#1e88e5', belly: '#fdd835' },
  pigeon: { main: '#7d8a97', accent: '#455a64', belly: '#cfd8dc' },
  owl: { main: '#8d6e63', accent: '#4e342e', belly: '#efebe9' },
  seagull: { main: '#f8fafc', accent: '#64748b', belly: '#ffffff' },
  duck: { main: '#2e7d32', accent: '#a1887f', belly: '#d7ccc8' },
  deer: { main: '#b0713b', accent: '#5d4037', belly: '#f3e5d0' },
  fox: { main: '#e65100', accent: '#263238', belly: '#fff8e1' },
  wolf: { main: '#78909c', accent: '#37474f', belly: '#eceff1' },
  dog: { main: '#c68642', accent: '#5c3b1e', belly: '#f5deb3' },
  cat: { main: '#f59e0b', accent: '#78350f', belly: '#fffbeb' },
  rabbit: { main: '#e5e7eb', accent: '#f9a8d4', belly: '#ffffff' },
  horse: { main: '#6d4c41', accent: '#212121', belly: '#8d6e63' },
  cow: { main: '#f8fafc', accent: '#1e293b', belly: '#f1f5f9' },
  sheep: { main: '#f3f4f6', accent: '#374151', belly: '#ffffff' },
  lion: { main: '#d97706', accent: '#78350f', belly: '#fde68a' },
  elephant: { main: '#788492', accent: '#4b5563', belly: '#9ca3af' },
  frog: { main: '#43a047', accent: '#1b5e20', belly: '#dcedc8' },
  fish: { main: '#38bdf8', accent: '#0284c7', belly: '#e0f2fe' },
  clownfish: { main: '#fb923c', accent: '#ffffff', belly: '#fed7aa' },
  shark: { main: '#64748b', accent: '#334155', belly: '#f1f5f9' },
  dolphin: { main: '#60a5fa', accent: '#2563eb', belly: '#eff6ff' },
  turtle: { main: '#2e7d32', accent: '#5d4037', belly: '#c5e1a5' },
};

export function inferHabitat(species: CreatureSpecies): HabitatKind {
  if (SKY_SPECIES.has(species)) return 'sky';
  if (WATER_SPECIES.has(species)) return 'water';
  return 'land';
}

export function normalizeCreatureSpecies(raw: string | undefined | null): CreatureSpecies {
  const s = (raw ?? '').toLowerCase().trim();
  if (s.includes('eagle') || s.includes('hawk') || s.includes('falcon')) return 'eagle';
  if (s.includes('parrot') || s.includes('macaw') || s.includes('toucan')) return 'parrot';
  if (s.includes('pigeon') || s.includes('dove') || s.includes('sparrow') || s.includes('bird') || s.includes('crow')) return 'pigeon';
  if (s.includes('owl')) return 'owl';
  if (s.includes('seagull') || s.includes('gull') || s.includes('pelican')) return 'seagull';
  if (s.includes('duck') || s.includes('swan') || s.includes('goose')) return 'duck';
  if (s.includes('deer') || s.includes('stag') || s.includes('elk')) return 'deer';
  if (s.includes('fox')) return 'fox';
  if (s.includes('wolf')) return 'wolf';
  if (s.includes('dog') || s.includes('puppy') || s.includes('hound')) return 'dog';
  if (s.includes('cat') || s.includes('kitten') || s.includes('tiger') || s.includes('panther')) return 'cat';
  if (s.includes('rabbit') || s.includes('bunny') || s.includes('hare')) return 'rabbit';
  if (s.includes('horse') || s.includes('pony') || s.includes('zebra')) return 'horse';
  if (s.includes('cow') || s.includes('bull') || s.includes('cattle')) return 'cow';
  if (s.includes('sheep') || s.includes('lamb') || s.includes('goat')) return 'sheep';
  if (s.includes('lion')) return 'lion';
  if (s.includes('elephant') || s.includes('mammoth')) return 'elephant';
  if (s.includes('frog') || s.includes('toad')) return 'frog';
  if (s.includes('clown') || s.includes('nemo') || s.includes('tropical')) return 'clownfish';
  if (s.includes('shark')) return 'shark';
  if (s.includes('dolphin') || s.includes('whale')) return 'dolphin';
  if (s.includes('turtle') || s.includes('tortoise')) return 'turtle';
  if (s.includes('fish') || s.includes('salmon') || s.includes('koi') || s.includes('tuna')) return 'fish';
  return 'deer';
}

function clampAngleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class CreatureManager {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly creatures: CreatureEntity[] = [];
  private seq = 1;

  // Scratch objects to keep animation zero-GC
  private readonly tmpVec = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'MineAI_Creatures';
    this.scene.add(this.root);
  }

  public spawnCreature(opts: {
    id?: string;
    name?: string;
    species: CreatureSpecies;
    x: number;
    y: number;
    z: number;
    yaw?: number;
    color?: string;
    behavior?: CreatureBehavior;
    scale?: number;
    homeX?: number;
    homeY?: number;
    homeZ?: number;
    ambient?: boolean;
  }): CreatureEntity {
    const species = normalizeCreatureSpecies(opts.species);
    const habitat = inferHabitat(species);
    const scale = THREE.MathUtils.clamp(opts.scale ?? 1, 0.55, 2.2);
    const palette = SPECIES_DEFAULT_COLORS[species];
    const mainHex = opts.color && /^#[0-9a-f]{6}$/i.test(opts.color) ? opts.color : palette.main;

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const regMat = (color: string, roughness = 0.72, metalness = 0.04) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      materials.push(m);
      return m;
    };

    const rig = this.buildOrganicRig(species, habitat, mainHex, palette.accent, palette.belly, regGeo, regMat);
    rig.root.scale.setScalar(scale);
    rig.root.position.set(opts.x, opts.y, opts.z);
    const yaw = opts.yaw ?? Math.random() * Math.PI * 2;
    rig.root.rotation.y = yaw;
    this.root.add(rig.root);

    const id = opts.id ?? `creature_${this.seq++}_${Date.now().toString(36)}`;
    const defaultName = `${species.charAt(0).toUpperCase()}${species.slice(1)}`;
    const behavior: CreatureBehavior =
      opts.behavior ?? (habitat === 'sky' ? 'soar' : habitat === 'water' ? 'swim' : 'wander');

    const baseSpeed =
      species === 'eagle' || species === 'seagull'
        ? 7.2
        : species === 'parrot' || species === 'pigeon' || species === 'owl' || species === 'duck'
          ? 5.4
          : species === 'shark' || species === 'dolphin'
            ? 4.6
            : species === 'fish' || species === 'clownfish'
              ? 2.8
              : species === 'horse' || species === 'deer' || species === 'wolf' || species === 'lion'
                ? 3.8
                : species === 'elephant' || species === 'cow' || species === 'turtle'
                  ? 1.9
                  : 2.7;

    const entity: CreatureEntity = {
      id,
      name: opts.name?.trim() || defaultName,
      species,
      habitat,
      position: new THREE.Vector3(opts.x, opts.y, opts.z),
      velocity: new THREE.Vector3(),
      blastVel: new THREE.Vector3(),
      yaw,
      targetYaw: yaw,
      home: new THREE.Vector3(opts.homeX ?? opts.x, opts.homeY ?? opts.y, opts.homeZ ?? opts.z),
      behavior,
      scale,
      colorHex: mainHex,
      phase: Math.random() * Math.PI * 2,
      decisionTimer: 0.4 + Math.random() * 2.5,
      panicTimer: 0,
      tumblePitch: 0,
      tumbleRoll: 0,
      tumbleSpin: 0,
      speed: baseSpeed,
      cruiseAlt: habitat === 'sky' ? Math.max(opts.y, 18) : opts.y,
      leapTimer: 4 + Math.random() * 7,
      leapVy: 0,
      fatalBlastTimer: undefined,
      fatalOnImpact: false,
      blastAge: 0,
      ambient: Boolean(opts.ambient),
      rig,
      geometries,
      materials,
    };

    // Cap total active creatures safely to protect FPS
    if (this.creatures.length >= 64) {
      const dropIdx = this.creatures.findIndex((c) => c.ambient);
      const removeIdx = dropIdx >= 0 ? dropIdx : 0;
      const old = this.creatures.splice(removeIdx, 1)[0];
      this.disposeEntity(old);
    }

    this.creatures.push(entity);
    return entity;
  }

  private buildOrganicRig(
    species: CreatureSpecies,
    habitat: HabitatKind,
    mainHex: string,
    accentHex: string,
    bellyHex: string,
    regGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    regMat: (color: string, roughness?: number, metalness?: number) => THREE.MeshStandardMaterial
  ): CreatureRig {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const matMain = regMat(mainHex, 0.72, 0.03);
    const matAccent = regMat(accentHex, 0.76, 0.03);
    const matBelly = regMat(bellyHex, 0.78, 0.02);
    const matEye = regMat('#111827', 0.12, 0.25);
    const matEyeShine = regMat('#ffffff', 0.1, 0.1);
    const matBeak = regMat(species === 'duck' || species === 'parrot' || species === 'eagle' || species === 'seagull' ? '#f59e0b' : '#334155', 0.48, 0.05);
    const matPink = regMat('#f472b6', 0.65, 0.02);

    const addPart = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      sx = 1,
      sy = 1,
      sz = 1,
      rx = 0,
      ry = 0,
      rz = 0
    ) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    const addEyePair = (parent: THREE.Object3D, xSpread: number, yPos: number, zPos: number, r = 0.035) => {
      const eyeGeo = regGeo(new THREE.SphereGeometry(r, 10, 8));
      const shineGeo = regGeo(new THREE.SphereGeometry(r * 0.42, 6, 6));
      for (const side of [-1, 1]) {
        const e = addPart(parent, eyeGeo, matEye, side * xSpread, yPos, zPos);
        addPart(e, shineGeo, matEyeShine, side * r * 0.25, r * 0.35, r * 0.68);
      }
    };

    const legs: THREE.Group[] = [];
    const sphereGeo = regGeo(new THREE.SphereGeometry(0.5, 14, 12));
    const cylGeo = regGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
    const coneGeo = regGeo(new THREE.ConeGeometry(0.5, 1, 10));

    // =========================================================================
    // 1. BIRDS (Smooth aerodynamic bodies + articulated 2-segment wings + tail)
    // =========================================================================
    if (habitat === 'sky') {
      const spanScale =
        species === 'eagle'
          ? 1.45
          : species === 'seagull'
            ? 1.15
            : species === 'duck'
              ? 0.92
              : species === 'owl'
                ? 0.95
                : 0.78;
      const bodyLen = species === 'eagle' ? 0.95 : species === 'duck' ? 0.76 : 0.64;

      // Streamlined torso & chest
      addPart(body, sphereGeo, matMain, 0, 0, 0, bodyLen * 0.58, bodyLen * 0.46, bodyLen * 1.18);
      addPart(body, sphereGeo, matBelly, 0, -0.06, 0.04, bodyLen * 0.46, bodyLen * 0.36, bodyLen * 0.94);

      // Head
      const head = new THREE.Group();
      head.position.set(0, bodyLen * 0.18, bodyLen * 0.48);
      body.add(head);
      const headMat = species === 'eagle' || species === 'seagull' ? matAccent : species === 'duck' ? matMain : matMain;
      addPart(head, sphereGeo, headMat, 0, 0, 0, 0.3, 0.28, 0.34);
      addEyePair(head, 0.11, 0.04, 0.11, 0.032);

      // Curved/pointed beak
      if (species === 'duck') {
        addPart(head, sphereGeo, matBeak, 0, -0.02, 0.2, 0.14, 0.06, 0.24);
      } else if (species === 'parrot') {
        addPart(head, coneGeo, matBeak, 0, -0.02, 0.18, 0.12, 0.18, 0.12, Math.PI * 0.58, 0, 0);
        addPart(head, sphereGeo, matAccent, 0, 0.14, 0.02, 0.08, 0.12, 0.22); // crest
      } else {
        addPart(head, coneGeo, matBeak, 0, -0.01, 0.2, 0.09, 0.2, 0.09, Math.PI * 0.52, 0, 0);
      }

      // Articulated 2-segment wings (inner + outer primary feathers)
      const makeWing = (side: -1 | 1) => {
        const inner = new THREE.Group();
        inner.position.set(side * bodyLen * 0.22, bodyLen * 0.08, 0.05);
        body.add(inner);
        addPart(
          inner,
          sphereGeo,
          matMain,
          side * 0.34 * spanScale,
          0,
          -0.02,
          0.74 * spanScale,
          0.075,
          0.34 * spanScale
        );
        const outer = new THREE.Group();
        outer.position.set(side * 0.66 * spanScale, 0, -0.02);
        inner.add(outer);
        addPart(
          outer,
          sphereGeo,
          species === 'seagull' || species === 'parrot' ? matAccent : matMain,
          side * 0.28 * spanScale,
          0,
          -0.06,
          0.62 * spanScale,
          0.05,
          0.26 * spanScale,
          0,
          side * -0.18,
          0
        );
        return { inner, outer };
      };
      const lw = makeWing(-1);
      const rw = makeWing(1);

      // Fanned tail feathers
      const tail = new THREE.Group();
      tail.position.set(0, 0.02, -bodyLen * 0.52);
      body.add(tail);
      addPart(tail, sphereGeo, species === 'eagle' ? matAccent : matMain, 0, 0, -0.18, 0.38, 0.055, 0.44, -0.08, 0, 0);

      // Small tucked claws / webbed feet
      for (const side of [-1, 1]) {
        const leg = new THREE.Group();
        leg.position.set(side * 0.1, -0.16, -0.05);
        body.add(leg);
        addPart(leg, cylGeo, matBeak, 0, -0.08, 0, 0.035, 0.16, 0.035);
        legs.push(leg);
      }

      return {
        root,
        body,
        head,
        leftWingInner: lw.inner,
        leftWingOuter: lw.outer,
        rightWingInner: rw.inner,
        rightWingOuter: rw.outer,
        legs,
        tail,
      };
    }

    // =========================================================================
    // 2. AQUATIC LIFE (Smooth streamlined fish, clownfish, shark, dolphin, turtle)
    // =========================================================================
    if (habitat === 'water') {
      if (species === 'turtle') {
        // Domed organic turtle shell + flippers + head
        addPart(body, sphereGeo, matAccent, 0, 0.14, 0, 0.78, 0.36, 0.96);
        addPart(body, sphereGeo, matBelly, 0, 0.02, 0, 0.72, 0.14, 0.88);
        const head = new THREE.Group();
        head.position.set(0, 0.14, 0.5);
        body.add(head);
        addPart(head, sphereGeo, matMain, 0, 0, 0.12, 0.24, 0.2, 0.3);
        addEyePair(head, 0.09, 0.04, 0.18, 0.028);

        const finLeft = new THREE.Group();
        finLeft.position.set(-0.34, 0.05, 0.22);
        body.add(finLeft);
        addPart(finLeft, sphereGeo, matMain, -0.22, 0, 0, 0.46, 0.06, 0.18, 0, 0.35, 0);

        const finRight = new THREE.Group();
        finRight.position.set(0.34, 0.05, 0.22);
        body.add(finRight);
        addPart(finRight, sphereGeo, matMain, 0.22, 0, 0, 0.46, 0.06, 0.18, 0, -0.35, 0);

        const tail = new THREE.Group();
        tail.position.set(0, 0.08, -0.45);
        body.add(tail);
        addPart(tail, coneGeo, matMain, 0, 0, -0.1, 0.1, 0.22, 0.1, -Math.PI * 0.5, 0, 0);
        return { root, body, head, legs, tail, finLeft, finRight };
      }

      const isBig = species === 'shark' || species === 'dolphin';
      const bodyLen = species === 'shark' ? 1.8 : species === 'dolphin' ? 1.55 : 0.68;
      const bodyH = isBig ? 0.52 : 0.34;
      const bodyW = isBig ? 0.44 : 0.2;

      addPart(body, sphereGeo, matMain, 0, 0, 0.08, bodyW, bodyH, bodyLen * 0.72);
      addPart(body, sphereGeo, matBelly, 0, -bodyH * 0.14, 0.1, bodyW * 0.85, bodyH * 0.58, bodyLen * 0.62);

      // Snout / beak
      if (species === 'dolphin') {
        addPart(body, sphereGeo, matMain, 0, -0.02, bodyLen * 0.42, 0.14, 0.11, 0.34);
      } else if (species === 'shark') {
        addPart(body, coneGeo, matMain, 0, 0.02, bodyLen * 0.44, 0.32, 0.42, 0.26, Math.PI * 0.5, 0, 0);
      }

      // Eyes
      addEyePair(body, bodyW * 0.4, bodyH * 0.12, bodyLen * 0.26, isBig ? 0.04 : 0.028);

      // Clownfish signature white bands
      if (species === 'clownfish') {
        addPart(body, cylGeo, matAccent, 0, 0, 0.12, 0.215, 0.31, 0.09);
        addPart(body, cylGeo, matAccent, 0, 0, -0.06, 0.18, 0.27, 0.08);
      }

      // Dorsal fin for shark / dolphin / fish
      addPart(
        body,
        coneGeo,
        isBig ? matAccent : matMain,
        0,
        bodyH * 0.55,
        -0.02,
        isBig ? 0.08 : 0.04,
        isBig ? 0.42 : 0.18,
        isBig ? 0.32 : 0.18,
        -0.38,
        0,
        0
      );

      // Pectoral fins
      const finLeft = new THREE.Group();
      finLeft.position.set(-bodyW * 0.42, -bodyH * 0.1, 0.14);
      body.add(finLeft);
      addPart(finLeft, sphereGeo, matAccent, -0.18, 0, -0.04, isBig ? 0.42 : 0.2, 0.04, isBig ? 0.22 : 0.12, 0, 0.45, -0.2);

      const finRight = new THREE.Group();
      finRight.position.set(bodyW * 0.42, -bodyH * 0.1, 0.14);
      body.add(finRight);
      addPart(finRight, sphereGeo, matAccent, 0.18, 0, -0.04, isBig ? 0.42 : 0.2, 0.04, isBig ? 0.22 : 0.12, 0, -0.45, 0.2);

      // Articulated rear body + tail fin
      const tail = new THREE.Group();
      tail.position.set(0, 0, -bodyLen * 0.28);
      body.add(tail);
      addPart(tail, sphereGeo, matMain, 0, 0, -bodyLen * 0.16, bodyW * 0.54, bodyH * 0.56, bodyLen * 0.42);
      const tailTip = new THREE.Group();
      tailTip.position.set(0, 0, -bodyLen * 0.32);
      tail.add(tailTip);
      if (species === 'dolphin') {
        // Horizontal whale/dolphin fluke
        addPart(tailTip, sphereGeo, matAccent, 0, 0, -0.1, 0.58, 0.05, 0.26);
      } else {
        // Vertical fish/shark caudal fin
        addPart(tailTip, coneGeo, matAccent, 0, 0.1, -0.12, 0.06, isBig ? 0.42 : 0.26, isBig ? 0.36 : 0.22, -Math.PI * 0.35, 0, 0);
        addPart(tailTip, coneGeo, matAccent, 0, -0.08, -0.1, 0.05, isBig ? 0.28 : 0.2, isBig ? 0.26 : 0.18, -Math.PI * 0.68, 0, 0);
      }

      return { root, body, legs, tail, tailTip, finLeft, finRight };
    }

    // =========================================================================
    // 3. LAND ANIMALS (Curved organic mammals + frog with 4 articulated legs)
    // =========================================================================
    if (species === 'frog') {
      addPart(body, sphereGeo, matMain, 0, 0.2, 0, 0.38, 0.26, 0.44);
      addPart(body, sphereGeo, matBelly, 0, 0.14, 0.02, 0.32, 0.18, 0.36);
      const head = new THREE.Group();
      head.position.set(0, 0.26, 0.18);
      body.add(head);
      addPart(head, sphereGeo, matMain, 0, 0, 0, 0.32, 0.18, 0.26);
      addEyePair(head, 0.11, 0.08, 0.06, 0.042);

      const legCoords = [
        [-0.14, 0.16, 0.14],
        [0.14, 0.16, 0.14],
        [-0.18, 0.16, -0.16],
        [0.18, 0.16, -0.16],
      ];
      for (let i = 0; i < 4; i++) {
        const lg = new THREE.Group();
        lg.position.set(legCoords[i][0], legCoords[i][1], legCoords[i][2]);
        body.add(lg);
        addPart(lg, cylGeo, matAccent, 0, -0.08, i >= 2 ? -0.05 : 0.02, 0.075, 0.18, 0.075);
        legs.push(lg);
      }
      return { root, body, head, legs };
    }

    const isTiny = species === 'rabbit' || species === 'cat';
    const isLarge = species === 'horse' || species === 'cow' || species === 'elephant' || species === 'lion';
    const torsoW =
      species === 'elephant'
        ? 0.95
        : species === 'cow' || species === 'sheep'
          ? 0.66
          : species === 'horse' || species === 'lion'
            ? 0.56
            : isTiny
              ? 0.34
              : 0.44;
    const torsoH =
      species === 'elephant'
        ? 0.92
        : species === 'cow' || species === 'horse'
          ? 0.62
          : isTiny
            ? 0.32
            : 0.44;
    const torsoL =
      species === 'elephant'
        ? 1.65
        : species === 'horse' || species === 'cow' || species === 'lion'
          ? 1.32
          : species === 'deer' || species === 'wolf' || species === 'dog' || species === 'fox'
            ? 1.02
            : 0.58;
    const legLen =
      species === 'elephant'
        ? 0.85
        : species === 'horse' || species === 'deer'
          ? 0.78
          : species === 'cow' || species === 'lion'
            ? 0.62
            : species === 'rabbit'
              ? 0.22
              : 0.44;
    const hipY = legLen + torsoH * 0.28;

    // Rounded chest & torso
    addPart(body, sphereGeo, matMain, 0, hipY, 0, torsoW, torsoH, torsoL);
    addPart(body, sphereGeo, matBelly, 0, hipY - torsoH * 0.14, 0.03, torsoW * 0.82, torsoH * 0.64, torsoL * 0.84);
    if (species === 'cow') {
      addPart(body, sphereGeo, matAccent, torsoW * 0.28, hipY + 0.08, 0.12, 0.34, 0.28, 0.44);
      addPart(body, sphereGeo, matAccent, -torsoW * 0.26, hipY + 0.05, -0.22, 0.3, 0.26, 0.38);
    } else if (species === 'sheep') {
      // Fluffy wool puffs
      addPart(body, sphereGeo, matMain, 0, hipY + 0.08, 0.18, torsoW * 1.08, torsoH * 1.05, torsoL * 0.65);
      addPart(body, sphereGeo, matMain, 0, hipY + 0.06, -0.18, torsoW * 1.04, torsoH * 1.02, torsoL * 0.6);
    }

    // Neck & head
    const head = new THREE.Group();
    const neckUp = species === 'horse' || species === 'deer' ? 0.45 : species === 'elephant' ? 0.2 : 0.18;
    if (species === 'horse' || species === 'deer') {
      addPart(
        body,
        cylGeo,
        matMain,
        0,
        hipY + neckUp * 0.45,
        torsoL * 0.42,
        torsoW * 0.48,
        neckUp * 1.25,
        torsoW * 0.54,
        0.42,
        0,
        0
      );
    }
    head.position.set(0, hipY + neckUp, torsoL * 0.52);
    body.add(head);

    const headR = species === 'elephant' ? 0.62 : isLarge ? 0.42 : isTiny ? 0.26 : 0.34;
    addPart(head, sphereGeo, species === 'sheep' ? matAccent : matMain, 0, 0, 0.06, headR, headR * 0.92, headR * 1.12);
    // Snout
    addPart(
      head,
      sphereGeo,
      species === 'fox' || species === 'wolf' || species === 'dog' || species === 'deer' ? matBelly : matMain,
      0,
      -headR * 0.16,
      headR * 0.52,
      headR * 0.52,
      headR * 0.44,
      headR * 0.56
    );
    // Nose
    addPart(head, sphereGeo, species === 'rabbit' ? matPink : matEye, 0, -headR * 0.06, headR * 0.78, 0.07, 0.055, 0.06);
    addEyePair(head, headR * 0.34, headR * 0.14, headR * 0.38, isLarge ? 0.042 : 0.03);

    // Species signature anatomy
    if (species === 'elephant') {
      // Curved trunk + big floppy ears + ivory tusks
      addPart(head, cylGeo, matMain, 0, -0.26, 0.42, 0.14, 0.68, 0.14, 0.38, 0, 0);
      addPart(head, sphereGeo, matMain, -0.38, 0.02, -0.02, 0.08, 0.56, 0.46, 0, -0.35, 0);
      addPart(head, sphereGeo, matMain, 0.38, 0.02, -0.02, 0.08, 0.56, 0.46, 0, 0.35, 0);
      addPart(head, coneGeo, matBelly, -0.14, -0.16, 0.44, 0.06, 0.36, 0.06, 1.35, 0, 0);
      addPart(head, coneGeo, matBelly, 0.14, -0.16, 0.44, 0.06, 0.36, 0.06, 1.35, 0, 0);
    } else if (species === 'lion') {
      // Plush radial mane
      addPart(head, sphereGeo, matAccent, 0, 0.02, -0.06, headR * 1.48, headR * 1.48, headR * 0.92);
    } else if (species === 'deer') {
      // Branching antlers
      for (const side of [-1, 1]) {
        addPart(head, cylGeo, matAccent, side * 0.12, 0.28, -0.02, 0.035, 0.4, 0.035, -0.15, 0, -side * 0.32);
        addPart(head, cylGeo, matAccent, side * 0.22, 0.38, 0.04, 0.028, 0.24, 0.028, 0.3, 0, -side * 0.48);
      }
    } else if (species === 'cow') {
      for (const side of [-1, 1]) {
        addPart(head, coneGeo, matBelly, side * 0.2, 0.18, 0.02, 0.07, 0.22, 0.07, 0.2, 0, -side * 0.65);
      }
    } else if (species === 'rabbit') {
      for (const side of [-1, 1]) {
        addPart(head, sphereGeo, matMain, side * 0.08, 0.24, -0.04, 0.075, 0.34, 0.075, -0.15, 0, -side * 0.12);
        addPart(head, sphereGeo, matPink, side * 0.08, 0.24, -0.02, 0.04, 0.26, 0.03, -0.15, 0, -side * 0.12);
      }
    } else {
      // Pointed ears for fox, wolf, dog, cat, horse
      const earH = species === 'fox' || species === 'wolf' || species === 'cat' ? 0.18 : 0.14;
      for (const side of [-1, 1]) {
        addPart(
          head,
          coneGeo,
          species === 'dog' ? matAccent : matMain,
          side * headR * 0.36,
          headR * 0.48,
          -0.02,
          0.09,
          earH,
          0.09,
          0.1,
          0,
          -side * 0.22
        );
      }
      if (species === 'horse') {
        addPart(head, sphereGeo, matAccent, 0, 0.06, -0.18, 0.12, 0.42, 0.24, 0.45, 0, 0); // mane
      }
    }

    // 4 Articulated legs
    const legThickness = species === 'elephant' ? 0.24 : isLarge ? 0.13 : isTiny ? 0.075 : 0.095;
    const legX = torsoW * 0.34;
    const legZ = torsoL * 0.32;
    const coords = [
      [-legX, hipY - torsoH * 0.18, legZ],
      [legX, hipY - torsoH * 0.18, legZ],
      [-legX, hipY - torsoH * 0.18, -legZ],
      [legX, hipY - torsoH * 0.18, -legZ],
    ];
    for (const [lx, ly, lz] of coords) {
      const lg = new THREE.Group();
      lg.position.set(lx, ly, lz);
      body.add(lg);
      addPart(lg, cylGeo, species === 'sheep' || species === 'fox' ? matAccent : matMain, 0, -legLen * 0.46, 0, legThickness, legLen, legThickness);
      addPart(lg, sphereGeo, matAccent, 0, -legLen * 0.92, 0.01, legThickness * 1.15, legThickness * 0.85, legThickness * 1.25);
      legs.push(lg);
    }

    // Tail
    const tail = new THREE.Group();
    tail.position.set(0, hipY + torsoH * 0.06, -torsoL * 0.46);
    body.add(tail);
    if (species === 'rabbit' || species === 'deer' || species === 'sheep') {
      addPart(tail, sphereGeo, matBelly, 0, 0.04, -0.06, 0.14, 0.14, 0.16);
    } else if (species === 'fox' || species === 'wolf' || species === 'dog' || species === 'cat') {
      addPart(tail, sphereGeo, matMain, 0, 0.04, -0.22, 0.15, 0.15, 0.46, 0.28, 0, 0);
      if (species === 'fox') {
        addPart(tail, sphereGeo, matBelly, 0, 0.11, -0.4, 0.11, 0.11, 0.16, 0.28, 0, 0);
      }
    } else {
      addPart(tail, cylGeo, matAccent, 0, -0.2, -0.06, 0.06, 0.48, 0.06, 0.28, 0, 0);
    }

    return { root, body, head, legs, tail };
  }

  public populateNaturalWildlife(world: VoxelWorld) {
    // Clear previous ambient creatures on reset, keep user/AI spawned if explicitly requested?
    // Clear all when populating fresh world.
    this.clearAll();

    const tryFindLandSpot = (cx: number, cz: number, spread: number): { x: number; y: number; z: number } | null => {
      for (let attempt = 0; attempt < 16; attempt++) {
        const x = Math.round(cx + (Math.random() - 0.5) * spread * 2);
        const z = Math.round(cz + (Math.random() - 0.5) * spread * 2);
        if (x < WORLD_MIN_XZ + 8 || x > WORLD_MAX_XZ - 8 || z < WORLD_MIN_XZ + 8 || z > WORLD_MAX_XZ - 8) continue;
        const y = world.getSurfaceY(x, z);
        const top = world.getBlock(x, y, z);
        const above = world.getBlock(x, y + 1, z);
        if (!top || top.type === 'water' || top.type === 'lava' || top.type === 'leaves') continue;
        if (above && (above.type === 'water' || above.type === 'lava')) continue;
        return { x: x + 0.5, y: y + 1.02, z: z + 0.5 };
      }
      return null;
    };

    const tryFindWaterSpot = (cx: number, cz: number, spread: number): { x: number; y: number; z: number } | null => {
      for (let attempt = 0; attempt < 22; attempt++) {
        const x = Math.round(cx + (Math.random() - 0.5) * spread * 2);
        const z = Math.round(cz + (Math.random() - 0.5) * spread * 2);
        if (x < WORLD_MIN_XZ + 8 || x > WORLD_MAX_XZ - 8 || z < WORLD_MIN_XZ + 8 || z > WORLD_MAX_XZ - 8) continue;
        for (let y = WORLD_WATER_Y + 4; y >= 4; y--) {
          const blk = world.getBlock(x, y, z);
          if (blk?.type === 'water') {
            const below = world.getBlock(x, y - 1, z);
            const swimY = below?.type === 'water' ? y - 0.5 : y + 0.3;
            return { x: x + 0.5, y: swimY, z: z + 0.5 };
          }
        }
      }
      return null;
    };

    // Sky birds across inner & outer skies
    const skySeeds: Array<{ species: CreatureSpecies; x: number; z: number; alt: number }> = [
      { species: 'eagle', x: 18, z: -28, alt: 30 },
      { species: 'eagle', x: -110, z: -90, alt: 36 },
      { species: 'seagull', x: 120, z: 45, alt: 24 },
      { species: 'seagull', x: -60, z: 120, alt: 25 },
      { species: 'parrot', x: 55, z: -65, alt: 22 },
      { species: 'parrot', x: -35, z: 32, alt: 21 },
      { species: 'pigeon', x: 6, z: 16, alt: 20 },
      { species: 'pigeon', x: -24, z: -18, alt: 21 },
      { species: 'owl', x: -130, z: 110, alt: 26 },
    ];
    for (const s of skySeeds) {
      this.spawnCreature({
        species: s.species,
        x: s.x,
        y: s.alt,
        z: s.z,
        behavior: 'soar',
        ambient: true,
      });
    }

    // Land fauna distributed naturally by biome zones
    const landSeeds: Array<{ species: CreatureSpecies; cx: number; cz: number; spread: number; count: number }> = [
      { species: 'deer', cx: -22, cz: 20, spread: 24, count: 2 },
      { species: 'fox', cx: 24, cz: -18, spread: 22, count: 2 },
      { species: 'rabbit', cx: 12, cz: 18, spread: 20, count: 2 },
      { species: 'cow', cx: -32, cz: -24, spread: 22, count: 2 },
      { species: 'sheep', cx: 34, cz: 26, spread: 24, count: 2 },
      { species: 'horse', cx: 52, cz: -16, spread: 24, count: 2 },
      { species: 'wolf', cx: -145, cz: -145, spread: 28, count: 2 }, // snowy peaks
      { species: 'lion', cx: 145, cz: -145, spread: 28, count: 2 }, // red canyon
      { species: 'elephant', cx: 145, cz: 145, spread: 28, count: 1 },
      { species: 'frog', cx: 8, cz: -40, spread: 22, count: 2 },
    ];
    for (const seed of landSeeds) {
      for (let i = 0; i < seed.count; i++) {
        const spot = tryFindLandSpot(seed.cx, seed.cz, seed.spread);
        if (spot) {
          this.spawnCreature({
            species: seed.species,
            x: spot.x,
            y: spot.y,
            z: spot.z,
            behavior: 'wander',
            ambient: true,
          });
        }
      }
    }

    // Aquatic wildlife in river & coral sea
    const waterSeeds: Array<{ species: CreatureSpecies; cx: number; cz: number; spread: number; count: number }> = [
      { species: 'fish', cx: 0, cz: 0, spread: 48, count: 4 },
      { species: 'clownfish', cx: 150, cz: 150, spread: 36, count: 4 },
      { species: 'dolphin', cx: 145, cz: 135, spread: 38, count: 2 },
      { species: 'shark', cx: 162, cz: 162, spread: 28, count: 1 },
      { species: 'turtle', cx: 130, cz: 145, spread: 34, count: 2 },
      { species: 'duck', cx: -4, cz: -20, spread: 35, count: 2 },
    ];
    for (const seed of waterSeeds) {
      for (let i = 0; i < seed.count; i++) {
        const spot = tryFindWaterSpot(seed.cx, seed.cz, seed.spread);
        if (spot) {
          this.spawnCreature({
            species: seed.species,
            x: spot.x,
            y: spot.y,
            z: spot.z,
            behavior: seed.species === 'duck' ? 'soar' : 'swim',
            ambient: true,
          });
        }
      }
    }
  }

  public commandCreatures(opts: {
    command: CreatureBehavior | 'remove';
    species?: CreatureSpecies;
    targetName?: string;
    x?: number;
    y?: number;
    z?: number;
  }): number {
    const matchTarget = (c: CreatureEntity) => {
      if (opts.targetName && !c.name.toLowerCase().includes(opts.targetName.toLowerCase())) {
        if (c.species !== opts.targetName.toLowerCase()) return false;
      }
      if (opts.species && c.species !== opts.species) return false;
      return true;
    };

    if (opts.command === 'remove') {
      let removed = 0;
      for (let i = this.creatures.length - 1; i >= 0; i--) {
        if (matchTarget(this.creatures[i])) {
          const [old] = this.creatures.splice(i, 1);
          this.disposeEntity(old);
          removed++;
        }
      }
      return removed;
    }

    let updated = 0;
    for (const c of this.creatures) {
      if (!matchTarget(c)) continue;
      c.behavior = opts.command;
      if (opts.x !== undefined && opts.z !== undefined) {
        c.home.set(opts.x, opts.y ?? c.position.y, opts.z);
        if (c.habitat === 'sky' && opts.y !== undefined) {
          c.cruiseAlt = Math.max(14, opts.y + 8);
        }
      }
      updated++;
    }
    return updated;
  }

  public update(
    dt: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    companionPos: THREE.Vector3,
    env?: CreatureEnvironmentContext,
    onCreatureVanish?: (
      x: number,
      y: number,
      z: number,
      color: string,
      habitat: HabitatKind,
      trailOnly?: boolean
    ) => void
  ) {
    const step = Math.min(dt, 0.05);
    for (let i = this.creatures.length - 1; i >= 0; i--) {
      const c = this.creatures[i];
      if (c.panicTimer > 0) {
        c.panicTimer = Math.max(0, c.panicTimer - step);
      }

      // React to nearby armed bombs/nukes and radioactive fallout zones
      if (env) {
        for (const fuse of env.activeFuses) {
          const detectR = fuse.isNuclear ? 42 : 22;
          const dx = c.position.x - fuse.x;
          const dz = c.position.z - fuse.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < detectR * detectR && dSq > 0.01) {
            c.panicTimer = Math.max(c.panicTimer, fuse.isNuclear ? 5.2 : 3.2);
            c.targetYaw = Math.atan2(dx, dz);
            break;
          }
        }
        for (const rz of env.radiationZones) {
          const avoidR = rz.radius + 8;
          const dx = c.position.x - rz.x;
          const dz = c.position.z - rz.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < avoidR * avoidR && dSq > 0.01) {
            c.panicTimer = Math.max(c.panicTimer, 3.2);
            c.targetYaw = Math.atan2(dx, dz);
            break;
          }
        }
      }

      const panicRateMul = c.panicTimer > 0 ? 2.25 : 1.0;
      c.phase += step * (c.habitat === 'sky' ? 8.5 : c.habitat === 'water' ? 6.5 : 7.5) * panicRateMul;
      c.decisionTimer -= step;

      // 3D Shockwave ballistic launch & tumble arc
      const inBlastFlight = c.blastVel.lengthSq() > 0.05 || c.fatalBlastTimer !== undefined;
      let impactedDuringBlast = false;
      if (inBlastFlight) {
        c.blastAge = (c.blastAge ?? 0) + step;
        if (c.fatalBlastTimer !== undefined) {
          c.fatalBlastTimer -= step;
          if (onCreatureVanish && Math.random() < step * 18) {
            onCreatureVanish(c.position.x, c.position.y + 0.3, c.position.z, c.colorHex, c.habitat, true);
          }
        }

        c.position.x = THREE.MathUtils.clamp(
          c.position.x + c.blastVel.x * step,
          WORLD_MIN_XZ + 3,
          WORLD_MAX_XZ - 3
        );
        c.position.z = THREE.MathUtils.clamp(
          c.position.z + c.blastVel.z * step,
          WORLD_MIN_XZ + 3,
          WORLD_MAX_XZ - 3
        );
        c.position.y += c.blastVel.y * step;
        c.blastVel.y -= 22.0 * step;
        const airDrag = Math.pow(0.84, step * 10);
        c.blastVel.x *= airDrag;
        c.blastVel.z *= airDrag;

        c.tumblePitch += c.tumbleSpin * step;
        c.tumbleRoll += c.tumbleSpin * 0.72 * step;

        if (c.habitat === 'sky') {
          const groundBelow = world.getSurfaceY(Math.round(c.position.x), Math.round(c.position.z));
          const minAirY = groundBelow + 1.2;
          if (c.position.y <= minAirY) {
            c.position.y = minAirY;
            impactedDuringBlast = true;
            c.blastVel.y = Math.max(2.5, Math.abs(c.blastVel.y) * 0.35);
          }
          if (c.blastVel.y < -2.0) {
            c.blastVel.multiplyScalar(0.88);
          }
        } else if (c.habitat === 'water') {
          if (c.position.y <= WORLD_WATER_Y - 0.3 && c.blastVel.y <= 0) {
            c.position.y = WORLD_WATER_Y - 0.3;
            impactedDuringBlast = true;
            c.blastVel.y = 0;
            c.blastVel.x *= 0.45;
            c.blastVel.z *= 0.45;
          }
        } else {
          const surfY = world.getSurfaceY(Math.round(c.position.x), Math.round(c.position.z)) + 1.0;
          if (c.position.y <= surfY && c.blastVel.y <= 0) {
            c.position.y = surfY;
            impactedDuringBlast = true;
            if (c.blastVel.y < -6.5) {
              c.blastVel.y = Math.abs(c.blastVel.y) * 0.28;
              c.blastVel.x *= 0.55;
              c.blastVel.z *= 0.55;
            } else {
              c.blastVel.y = 0;
              c.blastVel.x *= 0.5;
              c.blastVel.z *= 0.5;
            }
          }
        }

        // Fatal blast impact or timer expiration -> die/vanish in a particle puff after visible fling
        if (
          c.fatalBlastTimer !== undefined &&
          (c.fatalBlastTimer <= 0 || (c.fatalOnImpact && (c.blastAge ?? 0) > 0.22 && impactedDuringBlast))
        ) {
          if (onCreatureVanish) {
            onCreatureVanish(c.position.x, c.position.y + 0.35, c.position.z, c.colorHex, c.habitat, false);
          }
          const [dead] = this.creatures.splice(i, 1);
          this.disposeEntity(dead);
          continue;
        }

        if (c.blastVel.lengthSq() < 0.25) {
          c.blastVel.set(0, 0, 0);
        }
      } else if (Math.abs(c.tumblePitch) > 0.01 || Math.abs(c.tumbleRoll) > 0.01) {
        c.tumblePitch = THREE.MathUtils.damp(c.tumblePitch, 0, 12, step);
        c.tumbleRoll = THREE.MathUtils.damp(c.tumbleRoll, 0, 12, step);
      }

      if (c.habitat === 'sky') {
        this.updateSkyCreature(c, step, world, playerPos, inBlastFlight, env);
      } else if (c.habitat === 'water') {
        this.updateWaterCreature(c, step, world, playerPos, inBlastFlight, env);
      } else {
        this.updateLandCreature(c, step, world, playerPos, companionPos, inBlastFlight, env);
      }

      c.rig.root.position.copy(c.position);
      c.rig.root.rotation.set(c.tumblePitch, c.yaw, c.tumbleRoll);
    }
  }

  private updateSkyCreature(
    c: CreatureEntity,
    dt: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    inBlastFlight = false,
    env?: CreatureEnvironmentContext
  ) {
    const panicking = c.panicTimer > 0;
    if (c.behavior === 'stay' && !panicking && !inBlastFlight) {
      c.rig.body.rotation.z *= 0.85;
      c.rig.body.rotation.x *= 0.85;
      if (c.rig.leftWingInner && c.rig.rightWingInner) {
        c.rig.leftWingInner.rotation.z = THREE.MathUtils.lerp(c.rig.leftWingInner.rotation.z, 0.55, 0.12);
        c.rig.rightWingInner.rotation.z = THREE.MathUtils.lerp(c.rig.rightWingInner.rotation.z, -0.55, 0.12);
      }
      return;
    }

    const center = c.behavior === 'follow' ? playerPos : c.home;
    const dx = center.x - c.position.x;
    const dz = center.z - c.position.z;
    const dist = Math.hypot(dx, dz);

    if (panicking) {
      // Keep flying outward from danger during temporary panic
      if (c.decisionTimer <= 0) {
        c.decisionTimer = 0.8 + Math.random() * 0.9;
        c.targetYaw += (Math.random() - 0.5) * 0.45;
      }
    } else if (c.behavior === 'follow' || c.behavior === 'circle') {
      const orbitAngle = Math.atan2(c.position.z - center.z, c.position.x - center.x) + 0.55;
      const desiredR = c.behavior === 'follow' ? 8 : 14;
      const tx = center.x + Math.cos(orbitAngle) * desiredR;
      const tz = center.z + Math.sin(orbitAngle) * desiredR;
      c.targetYaw = Math.atan2(tx - c.position.x, tz - c.position.z);
    } else if (dist > 36) {
      c.targetYaw = Math.atan2(dx, dz);
    } else if (c.decisionTimer <= 0) {
      c.decisionTimer = 1.6 + Math.random() * 2.4;
      c.targetYaw = c.yaw + (Math.random() - 0.5) * 1.4;
    }

    const yawDiff = clampAngleDiff(c.yaw, c.targetYaw);
    c.yaw += THREE.MathUtils.clamp(yawDiff, -(panicking ? 4.2 : 2.2) * dt, (panicking ? 4.2 : 2.2) * dt);

    // Banking into turns
    c.rig.body.rotation.z = THREE.MathUtils.lerp(
      c.rig.body.rotation.z,
      THREE.MathUtils.clamp(-yawDiff * 0.75, -0.6, 0.6),
      dt * 5
    );

    if (!inBlastFlight) {
      const groundBelow = world.getSurfaceY(Math.round(c.position.x), Math.round(c.position.z));
      const weatherDrop = !panicking && env && env.weather !== 'clear' ? 4.5 : 0;
      const minAlt = Math.max(
        c.cruiseAlt - weatherDrop + (panicking ? 5 : 0),
        groundBelow + (panicking ? 11 : env?.weather === 'storm' ? 3.5 : 6)
      );
      const targetY =
        (c.behavior === 'follow' && !panicking ? Math.max(playerPos.y + 8, groundBelow + 6) : minAlt) +
        Math.sin(c.phase * 0.18) * 1.6;
      const dy = THREE.MathUtils.clamp(targetY - c.position.y, -4, 4);
      c.position.y += dy * dt * (panicking ? 2.4 : 1.6);
      c.rig.body.rotation.x = THREE.MathUtils.lerp(c.rig.body.rotation.x, -dy * 0.08, dt * 4);

      let envSpeedMul = 1.0;
      if (!panicking && env) {
        if (c.species === 'owl') {
          envSpeedMul *= env.timeOfDay === 'night' ? 1.35 : env.timeOfDay === 'sunset' ? 1.15 : 0.65;
        } else if (env.timeOfDay === 'night') {
          envSpeedMul *= 0.68;
        }
        if (env.weather === 'rain') envSpeedMul *= 0.82;
        else if (env.weather === 'storm') envSpeedMul *= 0.68;
      }

      const moveSpeed = c.speed * (panicking ? 2.15 : envSpeedMul);
      const nx = Math.sin(c.yaw) * moveSpeed * dt;
      const nz = Math.cos(c.yaw) * moveSpeed * dt;
      c.position.x = THREE.MathUtils.clamp(c.position.x + nx, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4);
      c.position.z = THREE.MathUtils.clamp(c.position.z + nz, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4);
    }

    // Multi-segment graceful flapping with periodic soaring glide (rapid frantic flaps while panicking)
    const glideBlend = panicking ? 1.0 : Math.sin(c.phase * 0.12) > 0.35 ? 0.18 : 1.0;
    const flap = Math.sin(c.phase * 1.15) * (panicking ? 0.85 : 0.65) * glideBlend;
    const outerLag = Math.sin(c.phase * 1.15 - 0.55) * (panicking ? 0.65 : 0.48) * glideBlend;
    if (c.rig.leftWingInner && c.rig.rightWingInner) {
      c.rig.leftWingInner.rotation.z = flap;
      c.rig.rightWingInner.rotation.z = -flap;
    }
    if (c.rig.leftWingOuter && c.rig.rightWingOuter) {
      c.rig.leftWingOuter.rotation.z = outerLag;
      c.rig.rightWingOuter.rotation.z = -outerLag;
    }
    if (c.rig.tail) {
      c.rig.tail.rotation.x = Math.sin(c.phase * 0.4) * 0.12;
    }
  }

  private updateWaterCreature(
    c: CreatureEntity,
    dt: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    inBlastFlight = false,
    env?: CreatureEnvironmentContext
  ) {
    const panicking = c.panicTimer > 0;
    if (c.behavior === 'stay' && !panicking && !inBlastFlight) return;

    const ix = Math.round(c.position.x);
    const iz = Math.round(c.position.z);
    const aheadX = Math.round(c.position.x + Math.sin(c.yaw) * 2.2);
    const aheadZ = Math.round(c.position.z + Math.cos(c.yaw) * 2.2);
    const aheadWater = world.getBlock(aheadX, WORLD_WATER_Y, aheadZ)?.type === 'water' ||
      world.getBlock(aheadX, Math.round(c.position.y), aheadZ)?.type === 'water';

    if (!aheadWater) {
      c.targetYaw = c.yaw + Math.PI * (0.65 + Math.random() * 0.5);
      c.decisionTimer = 1.2;
    } else if (panicking) {
      if (c.decisionTimer <= 0) {
        c.decisionTimer = 0.7 + Math.random() * 0.8;
        c.targetYaw += (Math.random() - 0.5) * 0.4;
      }
    } else if (c.behavior === 'follow') {
      const targetWater = world.getBlock(Math.round(playerPos.x), WORLD_WATER_Y, Math.round(playerPos.z))?.type === 'water';
      if (targetWater) {
        c.targetYaw = Math.atan2(playerPos.x - c.position.x, playerPos.z - c.position.z);
      }
    } else if (c.decisionTimer <= 0) {
      c.decisionTimer = 1.4 + Math.random() * 2.8;
      const distHome = Math.hypot(c.home.x - c.position.x, c.home.z - c.position.z);
      if (distHome > 26) {
        c.targetYaw = Math.atan2(c.home.x - c.position.x, c.home.z - c.position.z);
      } else {
        c.targetYaw = c.yaw + (Math.random() - 0.5) * 1.5;
      }
    }

    const yawDiff = clampAngleDiff(c.yaw, c.targetYaw);
    c.yaw += THREE.MathUtils.clamp(yawDiff, -(panicking ? 4.5 : 2.5) * dt, (panicking ? 4.5 : 2.5) * dt);

    if (!inBlastFlight) {
      const sharkProwl =
        !panicking && c.species === 'shark' && env && (env.timeOfDay === 'night' || env.weather === 'storm')
          ? 1.24
          : 1.0;
      const swimSpeed = c.speed * (panicking ? 2.25 : sharkProwl);
      const nx = c.position.x + Math.sin(c.yaw) * swimSpeed * dt;
      const nz = c.position.z + Math.cos(c.yaw) * swimSpeed * dt;
      const nextIsWater =
        world.getBlock(Math.round(nx), WORLD_WATER_Y, Math.round(nz))?.type === 'water' ||
        world.getBlock(Math.round(nx), WORLD_WATER_Y - 1, Math.round(nz))?.type === 'water';

      if (nextIsWater) {
        c.position.x = THREE.MathUtils.clamp(nx, WORLD_MIN_XZ + 3, WORLD_MAX_XZ - 3);
        c.position.z = THREE.MathUtils.clamp(nz, WORLD_MIN_XZ + 3, WORLD_MAX_XZ - 3);
      } else {
        c.targetYaw = c.yaw + Math.PI * 0.85;
      }

      // Dolphins leap periodically out of water (calm down during storms)
      if (c.species === 'dolphin') {
        c.leapTimer -= dt;
        if (c.leapTimer <= 0 && c.leapVy === 0 && nextIsWater && env?.weather !== 'storm') {
          c.leapVy = 6.2;
          c.leapTimer = 6 + Math.random() * 8;
        }
        if (c.leapVy !== 0 || c.position.y > WORLD_WATER_Y + 0.25) {
          c.position.y += c.leapVy * dt;
          c.leapVy -= 13.5 * dt;
          c.rig.body.rotation.x = THREE.MathUtils.clamp(-c.leapVy * 0.09, -0.75, 0.75);
          if (c.position.y <= WORLD_WATER_Y - 0.35) {
            c.position.y = WORLD_WATER_Y - 0.35;
            c.leapVy = 0;
            c.rig.body.rotation.x = 0;
          }
        } else {
          const targetY = WORLD_WATER_Y - 0.35 + Math.sin(c.phase * 0.3) * 0.28;
          c.position.y = THREE.MathUtils.lerp(c.position.y, targetY, dt * 3);
          c.rig.body.rotation.x = THREE.MathUtils.lerp(c.rig.body.rotation.x, 0, dt * 4);
        }
      } else {
        const floorY = world.getSurfaceY(ix, iz);
        const waterDepthY = Math.max(floorY + 0.65, Math.min(WORLD_WATER_Y - 0.45, c.home.y));
        const bob = waterDepthY + Math.sin(c.phase * 0.45) * 0.22;
        c.position.y = THREE.MathUtils.lerp(c.position.y, bob, dt * 2.8);
      }
    }

    // Tail & fin swim kinematics
    if (c.species === 'dolphin') {
      if (c.rig.tail) c.rig.tail.rotation.x = Math.sin(c.phase * 1.4) * 0.34;
      if (c.rig.tailTip) c.rig.tailTip.rotation.x = Math.sin(c.phase * 1.4 - 0.6) * 0.42;
    } else if (c.species === 'turtle') {
      if (c.rig.finLeft && c.rig.finRight) {
        const paddle = Math.sin(c.phase * 0.9) * 0.45;
        c.rig.finLeft.rotation.y = paddle;
        c.rig.finRight.rotation.y = -paddle;
      }
    } else {
      if (c.rig.tail) c.rig.tail.rotation.y = Math.sin(c.phase * 1.65) * 0.34;
      if (c.rig.tailTip) c.rig.tailTip.rotation.y = Math.sin(c.phase * 1.65 - 0.65) * 0.48;
      if (c.rig.finLeft && c.rig.finRight) {
        c.rig.finLeft.rotation.z = Math.sin(c.phase * 1.1) * 0.25;
        c.rig.finRight.rotation.z = -Math.sin(c.phase * 1.1) * 0.25;
      }
    }
  }

  private updateLandCreature(
    c: CreatureEntity,
    dt: number,
    world: VoxelWorld,
    playerPos: THREE.Vector3,
    companionPos: THREE.Vector3,
    inBlastFlight = false,
    env?: CreatureEnvironmentContext
  ) {
    const panicking = c.panicTimer > 0;
    let moving = panicking || c.behavior !== 'stay';

    // Flee automatically if near fire, lava, or acid (wider 2-block sense)
    const cxRound = Math.round(c.position.x);
    const cyRound = Math.round(c.position.y);
    const czRound = Math.round(c.position.z);
    let foundFireHazard = false;
    for (let hdx = -2; hdx <= 2 && !foundFireHazard; hdx++) {
      for (let hdz = -2; hdz <= 2; hdz++) {
        const hb = world.getBlock(cxRound + hdx, cyRound, czRound + hdz) ?? world.getBlock(cxRound + hdx, cyRound - 1, czRound + hdz);
        if (hb && (hb.type === 'fire' || hb.type === 'lava' || hb.type === 'acid')) {
          c.panicTimer = Math.max(c.panicTimer, 3.0);
          c.targetYaw = Math.atan2(-hdx || (Math.random() - 0.5), -hdz || (Math.random() - 0.5));
          moving = true;
          foundFireHazard = true;
          break;
        }
      }
    }

    const isRainLover = c.species === 'frog' || c.species === 'duck';
    const isNocturnal = c.species === 'cat' || c.species === 'frog';
    const isRaining = env ? env.weather !== 'clear' : false;
    const isStorm = env?.weather === 'storm';

    // Check overhead shelter (tree canopy / roof) when raining
    let sheltered = false;
    if (isRaining && !isRainLover) {
      for (let oy = 1; oy <= 6; oy++) {
        if (world.getBlock(cxRound, cyRound + oy, czRound)) {
          sheltered = true;
          break;
        }
      }
    }

    if (panicking) {
      moving = true;
      if (c.decisionTimer <= 0) {
        c.decisionTimer = 0.75 + Math.random() * 0.75;
        c.targetYaw += (Math.random() - 0.5) * 0.55;
      }
    } else if (c.behavior === 'follow') {
      const d = Math.hypot(playerPos.x - c.position.x, playerPos.z - c.position.z);
      if (d < 3.4) {
        moving = false;
      } else {
        c.targetYaw = Math.atan2(playerPos.x - c.position.x, playerPos.z - c.position.z);
      }
    } else if (c.behavior === 'circle') {
      const ang = Math.atan2(c.position.z - c.home.z, c.position.x - c.home.x) + 0.7;
      const tx = c.home.x + Math.cos(ang) * 7;
      const tz = c.home.z + Math.sin(ang) * 7;
      c.targetYaw = Math.atan2(tx - c.position.x, tz - c.position.z);
    } else if (c.behavior === 'wander' || c.behavior === 'wild') {
      if (c.decisionTimer <= 0) {
        c.decisionTimer = 1.8 + Math.random() * 3.5;
        const restChance =
          sheltered && isRaining
            ? 0.75
            : env?.timeOfDay === 'night' && !isNocturnal
              ? 0.55
              : isRainLover && isRaining
                ? 0.08
                : 0.25;
        if (Math.random() < restChance) {
          c.velocity.x = 0; // grazing, sleeping at night, or sheltering under trees
        } else {
          c.velocity.x = 1;
          const distHome = Math.hypot(c.home.x - c.position.x, c.home.z - c.position.z);
          if (distHome > 24) {
            c.targetYaw = Math.atan2(c.home.x - c.position.x, c.home.z - c.position.z);
          } else {
            c.targetYaw = c.yaw + (Math.random() - 0.5) * 1.9;
          }
        }
      }
      if (c.velocity.x === 0) moving = false;
    }

    // Gentle separation from companion if close (skipped while bolting from a blast)
    if (!panicking && Math.hypot(companionPos.x - c.position.x, companionPos.z - c.position.z) < 1.6) {
      c.targetYaw = Math.atan2(c.position.x - companionPos.x, c.position.z - companionPos.z);
    }

    const yawDiff = clampAngleDiff(c.yaw, c.targetYaw);
    c.yaw += THREE.MathUtils.clamp(yawDiff, -(panicking ? 6.5 : 3.0) * dt, (panicking ? 6.5 : 3.0) * dt);

    const curGroundY = world.getSurfaceY(cxRound, czRound);
    let hopOffset = 0;

    if (!inBlastFlight) {
      if (moving) {
        let envSpeedMul = 1.0;
        if (!panicking && env) {
          if (isRainLover && isRaining) envSpeedMul *= 1.28;
          else if (isStorm) envSpeedMul *= 0.76;
          else if (isRaining) envSpeedMul *= 0.88;
          if (env.timeOfDay === 'night') {
            envSpeedMul *= isNocturnal ? 1.22 : 0.65;
          }
        }
        const moveSpeed = c.speed * (panicking ? 2.65 : envSpeedMul);
        const nx = c.position.x + Math.sin(c.yaw) * moveSpeed * dt;
        const nz = c.position.z + Math.cos(c.yaw) * moveSpeed * dt;
        const rx = Math.round(nx);
        const rz = Math.round(nz);
        const nextGroundY = world.getSurfaceY(rx, rz);
        const nextTop = world.getBlock(rx, nextGroundY, rz);
        const aboveTop = world.getBlock(rx, nextGroundY + 1, rz);
        const hazardAtNext =
          aboveTop?.type === 'water' ||
          aboveTop?.type === 'fire' ||
          nextTop?.type === 'water' ||
          nextTop?.type === 'lava' ||
          nextTop?.type === 'acid';
        const climb = nextGroundY - curGroundY;
        const maxClimb = panicking ? 2 : 1;
        const maxDrop = panicking ? -6 : -3;

        if (!hazardAtNext && climb <= maxClimb && climb >= maxDrop) {
          c.position.x = THREE.MathUtils.clamp(nx, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4);
          c.position.z = THREE.MathUtils.clamp(nz, WORLD_MIN_XZ + 4, WORLD_MAX_XZ - 4);
        } else {
          c.targetYaw = c.yaw + Math.PI * (0.55 + Math.random() * 0.55);
          c.decisionTimer = panicking ? 0.35 : 0.9;
        }

        if (c.species === 'rabbit' || c.species === 'frog' || panicking) {
          const frogRainHop = c.species === 'frog' && isRaining ? 1.4 : 1.0;
          hopOffset = Math.abs(Math.sin(c.phase * 1.4)) * (panicking ? 0.32 : 0.42 * frogRainHop);
        }
      }

      const targetGroundY = world.getSurfaceY(Math.round(c.position.x), Math.round(c.position.z)) + 1.0;
      c.position.y = THREE.MathUtils.lerp(c.position.y, targetGroundY + hopOffset, Math.min(1, dt * 10));
    }

    // Quadruped gait / idle head look
    const stride =
      inBlastFlight
        ? Math.sin(c.phase * 2.2) * 0.72
        : moving
          ? Math.sin(c.phase * 1.35) * (c.species === 'rabbit' || c.species === 'frog' || panicking ? 0.72 : 0.48)
          : 0;
    if (c.rig.legs.length >= 4) {
      c.rig.legs[0].rotation.x = stride;
      c.rig.legs[1].rotation.x = -stride;
      c.rig.legs[2].rotation.x = -stride;
      c.rig.legs[3].rotation.x = stride;
    }
    if (c.rig.head) {
      c.rig.head.rotation.x = moving ? Math.sin(c.phase * 1.35) * 0.08 : Math.sin(c.phase * 0.35) * 0.14;
      c.rig.head.rotation.y = moving ? 0 : Math.sin(c.phase * 0.22) * 0.28;
    }
    if (c.rig.tail) {
      c.rig.tail.rotation.y = Math.sin(c.phase * 1.2) * (c.species === 'dog' ? 0.55 : 0.22);
    }
  }

  public getSummary(): string {
    if (this.creatures.length === 0) return 'none';
    const counts = new Map<string, number>();
    const named: string[] = [];
    for (const c of this.creatures) {
      counts.set(c.species, (counts.get(c.species) ?? 0) + 1);
      if (!c.ambient || named.length < 8) {
        named.push(`${c.name}(${c.species},${c.behavior}@${Math.round(c.position.x)},${Math.round(c.position.y)},${Math.round(c.position.z)})`);
      }
    }
    const tally = Array.from(counts.entries())
      .map(([sp, n]) => `${n}x ${sp}`)
      .slice(0, 10)
      .join(', ');
    return `${this.creatures.length} living [${tally}] — ${named.slice(0, 8).join('; ')}`;
  }

  public getRadarMarkers(): Array<{ x: number; z: number; habitat: 'sky' | 'land' | 'water' }> {
    return this.creatures.map((c) => ({
      x: Math.round(c.position.x),
      z: Math.round(c.position.z),
      habitat: c.habitat,
    }));
  }

  public exportAll(): SerializedCreatureRecord[] {
    return this.creatures.map((c) => ({
      id: c.id,
      name: c.name,
      species: c.species,
      x: Math.round(c.position.x * 100) / 100,
      y: Math.round(c.position.y * 100) / 100,
      z: Math.round(c.position.z * 100) / 100,
      yaw: Math.round(c.yaw * 1000) / 1000,
      color: c.colorHex,
      behavior: c.behavior,
      scale: c.scale,
      homeX: c.home.x,
      homeY: c.home.y,
      homeZ: c.home.z,
      ambient: c.ambient,
    }));
  }

  public importAll(records: Array<Partial<SerializedCreatureRecord> & { species: CreatureSpecies; x: number; z: number }> | undefined) {
    this.clearAll();
    if (!records?.length) return;
    for (const r of records) {
      this.spawnCreature({
        id: r.id,
        name: r.name,
        species: r.species,
        x: r.x,
        y: r.y ?? WORLD_WATER_Y + 2,
        z: r.z,
        yaw: r.yaw,
        color: r.color,
        behavior: r.behavior,
        scale: r.scale,
        homeX: r.homeX,
        homeY: r.homeY,
        homeZ: r.homeZ,
        ambient: r.ambient,
      });
    }
  }

  public applyBlastWave(
    cx: number,
    cy: number,
    cz: number,
    vaporizeRadius: number,
    lethalFlingRadius: number,
    shockRadius: number,
    fleeRadius = shockRadius,
    nuclear = false
  ): CreatureBlastResult {
    const vanished: CreatureBlastResult['vanished'] = [];
    const launched: CreatureBlastResult['launched'] = [];
    const vaporizeSq = vaporizeRadius * vaporizeRadius;
    const lethalSq = lethalFlingRadius * lethalFlingRadius;
    const shockSq = shockRadius * shockRadius;
    const fleeSq = Math.max(shockRadius, fleeRadius) * Math.max(shockRadius, fleeRadius);

    for (let i = this.creatures.length - 1; i >= 0; i--) {
      const c = this.creatures[i];
      const dx = c.position.x - cx;
      const dy = c.position.y - cy;
      const dz = c.position.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > fleeSq) continue;

      if (distSq <= vaporizeSq) {
        vanished.push({
          x: c.position.x,
          y: c.position.y,
          z: c.position.z,
          color: c.colorHex,
          habitat: c.habitat,
        });
        const [dead] = this.creatures.splice(i, 1);
        this.disposeEntity(dead);
        continue;
      }

      const dist = Math.sqrt(distSq) || 1;
      const hLen = Math.hypot(dx, dz) || 1;
      const normX = dx / hLen;
      const normZ = dz / hLen;

      if (distSq <= lethalSq) {
        const intensity = THREE.MathUtils.clamp(
          1 - (dist - vaporizeRadius) / Math.max(1, lethalFlingRadius - vaporizeRadius),
          0.35,
          1.0
        );
        const weightFactor =
          c.species === 'elephant' || c.species === 'cow' || c.species === 'shark'
            ? 0.85
            : c.habitat === 'sky' || c.species === 'rabbit' || c.species === 'frog'
              ? 1.28
              : 1.05;

        const horizLaunch = (nuclear ? 19 : 11) + intensity * (nuclear ? 22 : 12);
        const upLaunch = (nuclear ? 14 : 9) + intensity * (nuclear ? 16 : 9);

        c.blastVel.set(
          normX * horizLaunch * weightFactor + (Math.random() - 0.5) * 3.5,
          upLaunch * weightFactor,
          normZ * horizLaunch * weightFactor + (Math.random() - 0.5) * 3.5
        );
        c.tumbleSpin = (Math.random() > 0.5 ? 1 : -1) * (8.5 + intensity * 10.5);
        c.fatalBlastTimer = (nuclear ? 0.65 : 0.48) + Math.random() * 0.65;
        c.fatalOnImpact = true;
        c.blastAge = 0;
        c.panicTimer = 8;
        c.targetYaw = Math.atan2(normX, normZ);

        launched.push({
          x: c.position.x,
          y: c.position.y,
          z: c.position.z,
          color: c.colorHex,
          habitat: c.habitat,
        });
      } else if (distSq <= shockSq) {
        const intensity = THREE.MathUtils.clamp(
          1 - (dist - lethalFlingRadius) / Math.max(1, shockRadius - lethalFlingRadius),
          0.22,
          1.0
        );
        const weightFactor =
          c.species === 'elephant' || c.species === 'cow' || c.species === 'shark'
            ? 0.78
            : c.habitat === 'sky' || c.species === 'rabbit' || c.species === 'frog'
              ? 1.22
              : 1.0;

        const horizLaunch = (7.0 + intensity * (nuclear ? 19.0 : 14.5)) * weightFactor;
        const upLaunch = (6.5 + intensity * (nuclear ? 15.0 : 11.5)) * weightFactor;

        c.blastVel.set(
          normX * horizLaunch + (Math.random() - 0.5) * 2.5,
          upLaunch,
          normZ * horizLaunch + (Math.random() - 0.5) * 2.5
        );
        c.tumbleSpin = (Math.random() > 0.5 ? 1 : -1) * (4.8 + intensity * 7.5);
        c.fatalBlastTimer = undefined;
        c.fatalOnImpact = false;
        c.panicTimer = nuclear ? 11.0 + Math.random() * 5.0 : 6.5 + Math.random() * 3.5;
        c.targetYaw = Math.atan2(normX, normZ);
        c.decisionTimer = 0.25;

        if (c.ambient) {
          const shift = nuclear ? 38 : 26;
          c.home.x = THREE.MathUtils.clamp(c.position.x + normX * shift, WORLD_MIN_XZ + 10, WORLD_MAX_XZ - 10);
          c.home.z = THREE.MathUtils.clamp(c.position.z + normZ * shift, WORLD_MIN_XZ + 10, WORLD_MAX_XZ - 10);
        }

        launched.push({
          x: c.position.x,
          y: c.position.y,
          z: c.position.z,
          color: c.colorHex,
          habitat: c.habitat,
        });
      } else {
        // Wide-area panic flee: animals farther out bolt rapidly away from the blast
        c.panicTimer = Math.max(
          c.panicTimer,
          nuclear ? 10.0 + Math.random() * 5.0 : 5.5 + Math.random() * 3.0
        );
        c.targetYaw = Math.atan2(normX, normZ);
        c.decisionTimer = 0.2;
        if (c.ambient) {
          const shift = nuclear ? 44 : 28;
          c.home.x = THREE.MathUtils.clamp(c.position.x + normX * shift, WORLD_MIN_XZ + 10, WORLD_MAX_XZ - 10);
          c.home.z = THREE.MathUtils.clamp(c.position.z + normZ * shift, WORLD_MIN_XZ + 10, WORLD_MAX_XZ - 10);
        }
      }
    }

    return { vanished, launched };
  }

  public replenishWildlifeIfDepleted(world: VoxelWorld, playerPos: THREE.Vector3): number {
    let ambientCount = 0;
    for (const c of this.creatures) {
      if (c.ambient) ambientCount++;
    }
    if (ambientCount >= 16) return 0;

    const candidates: CreatureSpecies[] = [
      'eagle',
      'seagull',
      'parrot',
      'deer',
      'fox',
      'rabbit',
      'sheep',
      'cow',
      'wolf',
    ];
    let added = 0;
    const needed = Math.min(4, 18 - ambientCount);
    for (let i = 0; i < needed; i++) {
      const sp = candidates[Math.floor(Math.random() * candidates.length)];
      const ang = Math.random() * Math.PI * 2;
      const dist = 56 + Math.random() * 72;
      const sx = THREE.MathUtils.clamp(Math.round(playerPos.x + Math.cos(ang) * dist), WORLD_MIN_XZ + 12, WORLD_MAX_XZ - 12);
      const sz = THREE.MathUtils.clamp(Math.round(playerPos.z + Math.sin(ang) * dist), WORLD_MIN_XZ + 12, WORLD_MAX_XZ - 12);
      const sy = world.getSurfaceY(sx, sz);
      const top = world.getBlock(sx, sy, sz);
      if (!top || top.type === 'water' || top.type === 'lava' || top.type === 'fire') continue;
      const isSky = SKY_SPECIES.has(sp);
      this.spawnCreature({
        species: sp,
        x: sx + 0.5,
        y: isSky ? sy + 18 : sy + 1.02,
        z: sz + 0.5,
        behavior: isSky ? 'soar' : 'wander',
        ambient: true,
      });
      added++;
    }
    return added;
  }

  private disposeEntity(entity: CreatureEntity) {
    this.root.remove(entity.rig.root);
    for (const g of entity.geometries) g.dispose();
    for (const m of entity.materials) m.dispose();
  }

  public clearAll() {
    while (this.creatures.length > 0) {
      const c = this.creatures.pop()!;
      this.disposeEntity(c);
    }
  }

  public dispose() {
    this.clearAll();
    this.scene.remove(this.root);
  }
}
