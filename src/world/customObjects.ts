import * as THREE from 'three';
import {
  WORLD_MAX_XZ,
  WORLD_MAX_Y,
  WORLD_MIN_XZ,
  type InventionDeviceKind,
  type InventionMachineKind,
  type InventionPart,
  type InventionPartShape,
  type InventionVehicleType,
} from '../types/game';
import type { VoxelWorld } from './voxelWorld';

export interface InventionColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface DeviceScreenHandle {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
}

export interface ActiveInvention {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yawDeg?: number;
  vehicleType: InventionVehicleType;
  deviceKind: InventionDeviceKind;
  machineKind: InventionMachineKind;
  machineActive: boolean;
  primaryColor?: string;
  screenText: string;
  parts: InventionPart[];
  group: THREE.Group;
  colliders: InventionColliderBox[];
  partBounds: Array<{
    cx: number;
    cy: number;
    cz: number;
    hx: number;
    hy: number;
    hz: number;
  }>;
  animatedParts: Array<{
    mesh: THREE.Mesh;
    baseY: number;
    spinX: number;
    spinY: number;
    spinZ: number;
    bobY: number;
  }>;
  machineParts: Array<{
    mesh: THREE.Mesh;
    baseY: number;
    spinX: number;
    spinY: number;
    spinZ: number;
    bobY: number;
    boundIndex?: number;
  }>;
  wheelMeshes: THREE.Mesh[];
  steerWheelMeshes: THREE.Mesh[];
  propellerMeshes: Array<{ mesh: THREE.Mesh; axis: 'x' | 'y' | 'z'; rate: number }>;
  afterburnerMeshes: THREE.Mesh[];
  screenHandle?: DeviceScreenHandle;
  // Live vehicle kinematics
  heading: number;
  speed: number;
  velY: number;
  pitchAngle: number;
  rollAngle: number;
  steerAngle: number;
  grounded: boolean;
  footprintRadius: number;
  // Turret / Radar defense state
  turretHeadPivot?: THREE.Group;
  turretMode?: 'auto' | 'manual' | 'hold';
  turretTarget?: { x: number; y: number; z: number } | null;
  turretCooldown?: number;
  radarContacts?: number;
}

function makeVoxelGrainTexture(): THREE.CanvasTexture {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        const shade = edge ? 224 : 236 + (hash % 20);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function inferMachineKind(
  explicit: InventionMachineKind | undefined,
  name: string,
  deviceKind: InventionDeviceKind
): InventionMachineKind {
  if (explicit && explicit !== 'none') return explicit;
  const s = name.toLowerCase();
  if (s.includes('arcade') || s.includes('gaming') || s.includes('game boy') || s.includes('console')) {
    return 'arcade';
  }
  if (s.includes('turbine') || s.includes('windmill')) return 'turbine';
  if (s.includes('generator') || s.includes('reactor') || s.includes('engine') || s.includes('power')) {
    return 'generator';
  }
  if (s.includes('crane')) return 'crane';
  if (s.includes('drill') || s.includes('miner') || s.includes('excavat')) return 'drill';
  if (s.includes('radar') || s.includes('satellite') || s.includes('dish') || s.includes('scanner')) {
    return 'radar';
  }
  if (s.includes('turret') || s.includes('cannon') || s.includes('laser')) return 'turret';
  if (s.includes('pump') || s.includes('sprinkler') || s.includes('fountain machine')) return 'pump';
  if (s.includes('elevator') || s.includes('lift')) return 'elevator';
  if (deviceKind === 'display' && s.includes('game')) return 'arcade';
  return 'none';
}

function buildProceduralArchetypeParts(
  name: string,
  vehicleType: InventionVehicleType,
  deviceKind: InventionDeviceKind,
  machineKind: InventionMachineKind,
  primaryColor?: string
): InventionPart[] | null {
  const accent = primaryColor && /^#[0-9a-f]{6}$/i.test(primaryColor) ? primaryColor : undefined;

  if (vehicleType === 'bike') {
    const bodyCol = accent ?? '#ef4444';
    return [
      // Front & rear tires + silver alloy rims
      { shape: 'cylinder', x: 0, y: 0.36, z: -0.92, sx: 0.16, sy: 0.72, sz: 0.72, rz: 90, color: '#111827', roughness: 0.85, wheel: true, steerable: true },
      { shape: 'cylinder', x: 0, y: 0.36, z: -0.92, sx: 0.19, sy: 0.42, sz: 0.42, rz: 90, color: '#cbd5e1', metalness: 0.85, roughness: 0.25, wheel: true, steerable: true },
      { shape: 'cylinder', x: 0, y: 0.38, z: 0.88, sx: 0.2, sy: 0.76, sz: 0.76, rz: 90, color: '#111827', roughness: 0.85, wheel: true },
      { shape: 'cylinder', x: 0, y: 0.38, z: 0.88, sx: 0.22, sy: 0.44, sz: 0.44, rz: 90, color: '#cbd5e1', metalness: 0.85, roughness: 0.25, wheel: true },
      // Frame & engine block
      { shape: 'box', x: 0, y: 0.56, z: 0.02, sx: 0.34, sy: 0.42, sz: 1.05, color: '#334155', metalness: 0.75, roughness: 0.35 },
      { shape: 'cylinder', x: 0, y: 0.48, z: -0.02, sx: 0.38, sy: 0.32, sz: 0.38, color: '#94a3b8', metalness: 0.85, roughness: 0.3 },
      // Fuel tank & fairing
      { shape: 'sphere', x: 0, y: 0.92, z: -0.22, sx: 0.42, sy: 0.34, sz: 0.76, color: bodyCol, roughness: 0.25, metalness: 0.55 },
      { shape: 'wedge', x: 0, y: 0.86, z: -0.68, sx: 0.34, sy: 0.38, sz: 0.62, color: bodyCol, roughness: 0.25, metalness: 0.5 },
      // Saddle & tail cowling
      { shape: 'box', x: 0, y: 0.86, z: 0.34, sx: 0.34, sy: 0.14, sz: 0.64, rx: -6, color: '#1e293b', roughness: 0.75 },
      { shape: 'wedge', x: 0, y: 0.9, z: 0.82, sx: 0.28, sy: 0.2, sz: 0.48, ry: 180, color: bodyCol, roughness: 0.28, metalness: 0.45 },
      // Front forks + handlebars + grips
      { shape: 'cylinder', x: -0.13, y: 0.74, z: -0.74, sx: 0.07, sy: 0.86, sz: 0.07, rx: -24, color: '#e2e8f0', metalness: 0.9, roughness: 0.2 },
      { shape: 'cylinder', x: 0.13, y: 0.74, z: -0.74, sx: 0.07, sy: 0.86, sz: 0.07, rx: -24, color: '#e2e8f0', metalness: 0.9, roughness: 0.2 },
      { shape: 'cylinder', x: 0, y: 1.08, z: -0.56, sx: 0.05, sy: 0.86, sz: 0.05, rz: 90, color: '#94a3b8', metalness: 0.85 },
      // Headlight, windshield & twin exhaust
      { shape: 'sphere', x: 0, y: 0.86, z: -0.96, sx: 0.18, sy: 0.15, sz: 0.12, color: '#fef08a', emissive: '#fde047' },
      { shape: 'box', x: 0, y: 1.06, z: -0.78, sx: 0.32, sy: 0.26, sz: 0.06, rx: -38, color: '#38bdf8', roughness: 0.1, metalness: 0.3 },
      { shape: 'cylinder', x: -0.22, y: 0.42, z: 0.65, sx: 0.09, sy: 0.88, sz: 0.09, rx: 84, color: '#cbd5e1', metalness: 0.9, roughness: 0.2 },
      { shape: 'cylinder', x: 0.22, y: 0.42, z: 0.65, sx: 0.09, sy: 0.88, sz: 0.09, rx: 84, color: '#cbd5e1', metalness: 0.9, roughness: 0.2 },
      { shape: 'box', x: 0, y: 0.88, z: 1.04, sx: 0.18, sy: 0.08, sz: 0.08, color: '#ef4444', emissive: '#ef4444' },
    ];
  }

  if (vehicleType === 'car') {
    const bodyCol = accent ?? '#dc2626';
    return [
      // Lower chassis & skirt
      { shape: 'box', x: 0, y: 0.48, z: 0, sx: 1.92, sy: 0.42, sz: 3.7, color: bodyCol, roughness: 0.28, metalness: 0.48 },
      { shape: 'box', x: 0, y: 0.26, z: 0, sx: 1.98, sy: 0.14, sz: 3.82, color: '#1e293b', roughness: 0.6 },
      // Hood slope & front grille
      { shape: 'wedge', x: 0, y: 0.72, z: -1.18, sx: 1.84, sy: 0.24, sz: 1.15, color: bodyCol, roughness: 0.28, metalness: 0.48 },
      { shape: 'box', x: 0, y: 0.44, z: -1.87, sx: 1.1, sy: 0.22, sz: 0.08, color: '#0f172a', metalness: 0.7 },
      // Cabin & sloped windshield
      { shape: 'box', x: 0, y: 1.06, z: 0.18, sx: 1.56, sy: 0.48, sz: 1.55, color: '#0f172a', roughness: 0.18, metalness: 0.35 },
      { shape: 'box', x: 0, y: 1.32, z: 0.22, sx: 1.5, sy: 0.1, sz: 1.4, color: bodyCol, roughness: 0.28, metalness: 0.45 },
      { shape: 'wedge', x: 0, y: 1.04, z: -0.78, sx: 1.52, sy: 0.48, sz: 0.54, color: '#38bdf8', roughness: 0.1, metalness: 0.4 },
      // Rear spoiler
      { shape: 'box', x: -0.64, y: 0.86, z: 1.66, sx: 0.08, sy: 0.26, sz: 0.18, color: '#1e293b' },
      { shape: 'box', x: 0.64, y: 0.86, z: 1.66, sx: 0.08, sy: 0.26, sz: 0.18, color: '#1e293b' },
      { shape: 'box', x: 0, y: 1.0, z: 1.7, sx: 1.86, sy: 0.07, sz: 0.34, rx: -8, color: bodyCol, roughness: 0.3 },
      // Headlights & tail lights
      { shape: 'box', x: -0.68, y: 0.54, z: -1.86, sx: 0.34, sy: 0.14, sz: 0.08, color: '#fef9c3', emissive: '#fef08a' },
      { shape: 'box', x: 0.68, y: 0.54, z: -1.86, sx: 0.34, sy: 0.14, sz: 0.08, color: '#fef9c3', emissive: '#fef08a' },
      { shape: 'box', x: -0.68, y: 0.56, z: 1.86, sx: 0.38, sy: 0.14, sz: 0.08, color: '#ef4444', emissive: '#dc2626' },
      { shape: 'box', x: 0.68, y: 0.56, z: 1.86, sx: 0.38, sy: 0.14, sz: 0.08, color: '#ef4444', emissive: '#dc2626' },
      // 4 wheels + rims
      { shape: 'cylinder', x: -0.96, y: 0.35, z: -1.16, sx: 0.3, sy: 0.7, sz: 0.7, rz: 90, color: '#111827', wheel: true, steerable: true },
      { shape: 'cylinder', x: 0.96, y: 0.35, z: -1.16, sx: 0.3, sy: 0.7, sz: 0.7, rz: 90, color: '#111827', wheel: true, steerable: true },
      { shape: 'cylinder', x: -0.96, y: 0.35, z: 1.16, sx: 0.3, sy: 0.7, sz: 0.7, rz: 90, color: '#111827', wheel: true },
      { shape: 'cylinder', x: 0.96, y: 0.35, z: 1.16, sx: 0.3, sy: 0.7, sz: 0.7, rz: 90, color: '#111827', wheel: true },
      { shape: 'cylinder', x: -0.98, y: 0.35, z: -1.16, sx: 0.32, sy: 0.4, sz: 0.4, rz: 90, color: '#e2e8f0', metalness: 0.85, wheel: true, steerable: true },
      { shape: 'cylinder', x: 0.98, y: 0.35, z: -1.16, sx: 0.32, sy: 0.4, sz: 0.4, rz: 90, color: '#e2e8f0', metalness: 0.85, wheel: true, steerable: true },
      { shape: 'cylinder', x: -0.98, y: 0.35, z: 1.16, sx: 0.32, sy: 0.4, sz: 0.4, rz: 90, color: '#e2e8f0', metalness: 0.85, wheel: true },
      { shape: 'cylinder', x: 0.98, y: 0.35, z: 1.16, sx: 0.32, sy: 0.4, sz: 0.4, rz: 90, color: '#e2e8f0', metalness: 0.85, wheel: true },
    ];
  }

  if (vehicleType === 'jet') {
    const bodyCol = accent ?? '#475569';
    return [
      // Sleek needle fuselage
      { shape: 'cylinder', x: 0, y: 0.72, z: 0.1, sx: 0.82, sy: 3.8, sz: 0.82, rx: 90, color: bodyCol, metalness: 0.65, roughness: 0.3 },
      { shape: 'cone', x: 0, y: 0.72, z: -2.55, sx: 0.78, sy: 1.55, sz: 0.78, rx: -90, color: '#1e293b', metalness: 0.55 },
      // Bubble canopy
      { shape: 'sphere', x: 0, y: 1.08, z: -0.95, sx: 0.56, sy: 0.46, sz: 1.55, color: '#38bdf8', metalness: 0.45, roughness: 0.1, emissive: '#0284c7' },
      // Twin side intakes
      { shape: 'box', x: -0.52, y: 0.64, z: -0.35, sx: 0.32, sy: 0.38, sz: 1.45, color: '#334155', metalness: 0.7 },
      { shape: 'box', x: 0.52, y: 0.64, z: -0.35, sx: 0.32, sy: 0.38, sz: 1.45, color: '#334155', metalness: 0.7 },
      // Swept delta wings + wingtip nav lights
      { shape: 'box', x: -1.55, y: 0.68, z: 0.55, sx: 2.55, sy: 0.1, sz: 1.45, ry: -22, color: bodyCol, metalness: 0.6 },
      { shape: 'box', x: 1.55, y: 0.68, z: 0.55, sx: 2.55, sy: 0.1, sz: 1.45, ry: 22, color: bodyCol, metalness: 0.6 },
      { shape: 'box', x: -2.7, y: 0.68, z: 1.05, sx: 0.12, sy: 0.1, sz: 0.85, color: '#ef4444', emissive: '#ef4444' },
      { shape: 'box', x: 2.7, y: 0.68, z: 1.05, sx: 0.12, sy: 0.1, sz: 0.85, color: '#22c55e', emissive: '#22c55e' },
      // Canted twin tail fins + rear elevators
      { shape: 'box', x: -0.56, y: 1.24, z: 1.65, sx: 0.1, sy: 0.96, sz: 0.82, rz: 20, color: '#334155', metalness: 0.6 },
      { shape: 'box', x: 0.56, y: 1.24, z: 1.65, sx: 0.1, sy: 0.96, sz: 0.82, rz: -20, color: '#334155', metalness: 0.6 },
      { shape: 'box', x: -0.82, y: 0.7, z: 1.85, sx: 1.15, sy: 0.08, sz: 0.62, ry: -18, color: bodyCol },
      { shape: 'box', x: 0.82, y: 0.7, z: 1.85, sx: 1.15, sy: 0.08, sz: 0.62, ry: 18, color: bodyCol },
      // Twin afterburner nozzles + plasma cones
      { shape: 'cylinder', x: -0.24, y: 0.7, z: 2.1, sx: 0.36, sy: 0.42, sz: 0.36, rx: 90, color: '#111827', metalness: 0.9 },
      { shape: 'cylinder', x: 0.24, y: 0.7, z: 2.1, sx: 0.36, sy: 0.42, sz: 0.36, rx: 90, color: '#111827', metalness: 0.9 },
      { shape: 'cone', x: -0.24, y: 0.7, z: 2.48, sx: 0.28, sy: 0.65, sz: 0.28, rx: 90, color: '#38bdf8', emissive: '#38bdf8' },
      { shape: 'cone', x: 0.24, y: 0.7, z: 2.48, sx: 0.28, sy: 0.65, sz: 0.28, rx: 90, color: '#38bdf8', emissive: '#38bdf8' },
      // Landing gear wheels
      { shape: 'cylinder', x: 0, y: 0.22, z: -1.55, sx: 0.14, sy: 0.34, sz: 0.34, rz: 90, color: '#111827' },
      { shape: 'cylinder', x: -0.68, y: 0.24, z: 0.55, sx: 0.16, sy: 0.38, sz: 0.38, rz: 90, color: '#111827' },
      { shape: 'cylinder', x: 0.68, y: 0.24, z: 0.55, sx: 0.16, sy: 0.38, sz: 0.38, rz: 90, color: '#111827' },
    ];
  }

  if (vehicleType === 'plane') {
    const bodyCol = accent ?? '#e2e8f0';
    const trimCol = '#0284c7';
    return [
      { shape: 'cylinder', x: 0, y: 0.85, z: 0.1, sx: 0.88, sy: 3.4, sz: 0.88, rx: 90, color: bodyCol, metalness: 0.45, roughness: 0.35 },
      { shape: 'cone', x: 0, y: 0.85, z: -2.05, sx: 0.74, sy: 0.95, sz: 0.74, rx: -90, color: trimCol, metalness: 0.5 },
      // Spinning front propeller hub & blades
      { shape: 'cone', x: 0, y: 0.85, z: -2.55, sx: 0.24, sy: 0.3, sz: 0.24, rx: -90, color: '#1e293b', propeller: true, spinZ: 22 },
      { shape: 'box', x: 0, y: 0.85, z: -2.42, sx: 2.15, sy: 0.12, sz: 0.06, color: '#111827', propeller: true, spinZ: 22 },
      { shape: 'box', x: 0, y: 0.85, z: -2.42, sx: 0.12, sy: 2.15, sz: 0.06, color: '#111827', propeller: true, spinZ: 22 },
      // Cockpit & cabin
      { shape: 'sphere', x: 0, y: 1.24, z: -0.45, sx: 0.68, sy: 0.44, sz: 1.25, color: '#38bdf8', roughness: 0.12 },
      // Main wings + tip nav lights
      { shape: 'box', x: 0, y: 0.86, z: -0.25, sx: 5.2, sy: 0.12, sz: 1.05, color: bodyCol, metalness: 0.4 },
      { shape: 'box', x: 0, y: 0.88, z: -0.25, sx: 4.8, sy: 0.14, sz: 0.26, color: trimCol },
      { shape: 'sphere', x: -2.6, y: 0.86, z: -0.25, sx: 0.16, sy: 0.14, sz: 0.24, color: '#ef4444', emissive: '#ef4444' },
      { shape: 'sphere', x: 2.6, y: 0.86, z: -0.25, sx: 0.16, sy: 0.14, sz: 0.24, color: '#22c55e', emissive: '#22c55e' },
      // Tail stabilizers
      { shape: 'box', x: 0, y: 0.9, z: 1.65, sx: 2.0, sy: 0.1, sz: 0.56, color: trimCol },
      { shape: 'box', x: 0, y: 1.38, z: 1.68, sx: 0.1, sy: 0.92, sz: 0.62, color: trimCol },
      // Landing gear
      { shape: 'cylinder', x: -0.62, y: 0.24, z: -0.65, sx: 0.16, sy: 0.38, sz: 0.38, rz: 90, color: '#111827' },
      { shape: 'cylinder', x: 0.62, y: 0.24, z: -0.65, sx: 0.16, sy: 0.38, sz: 0.38, rz: 90, color: '#111827' },
      { shape: 'cylinder', x: 0, y: 0.22, z: 1.45, sx: 0.12, sy: 0.26, sz: 0.26, rz: 90, color: '#111827' },
    ];
  }

  if (vehicleType === 'helicopter') {
    const bodyCol = accent ?? '#0284c7';
    return [
      { shape: 'sphere', x: 0, y: 0.98, z: -0.25, sx: 1.25, sy: 1.05, sz: 2.25, color: bodyCol, metalness: 0.45, roughness: 0.3 },
      { shape: 'sphere', x: 0, y: 1.05, z: -0.82, sx: 1.08, sy: 0.74, sz: 1.18, color: '#38bdf8', roughness: 0.1 },
      { shape: 'cylinder', x: 0, y: 1.05, z: 1.55, sx: 0.26, sy: 2.15, sz: 0.26, rx: 90, color: bodyCol, metalness: 0.45 },
      { shape: 'box', x: 0, y: 1.32, z: 2.52, sx: 0.08, sy: 0.62, sz: 0.34, color: '#f59e0b' },
      { shape: 'box', x: 0.14, y: 1.42, z: 2.56, sx: 0.05, sy: 0.72, sz: 0.1, color: '#1e293b', propeller: true, spinX: 20 },
      // Skids
      { shape: 'cylinder', x: -0.64, y: 0.12, z: -0.1, sx: 0.1, sy: 2.4, sz: 0.1, rx: 90, color: '#334155', metalness: 0.8 },
      { shape: 'cylinder', x: 0.64, y: 0.12, z: -0.1, sx: 0.1, sy: 2.4, sz: 0.1, rx: 90, color: '#334155', metalness: 0.8 },
      { shape: 'cylinder', x: -0.58, y: 0.4, z: -0.6, sx: 0.08, sy: 0.58, sz: 0.08, rz: -18, color: '#475569' },
      { shape: 'cylinder', x: 0.58, y: 0.4, z: -0.6, sx: 0.08, sy: 0.58, sz: 0.08, rz: 18, color: '#475569' },
      { shape: 'cylinder', x: -0.58, y: 0.4, z: 0.4, sx: 0.08, sy: 0.58, sz: 0.08, rz: -18, color: '#475569' },
      { shape: 'cylinder', x: 0.58, y: 0.4, z: 0.4, sx: 0.08, sy: 0.58, sz: 0.08, rz: 18, color: '#475569' },
      // Top rotor mast + main blades
      { shape: 'cylinder', x: 0, y: 1.66, z: -0.1, sx: 0.18, sy: 0.38, sz: 0.18, color: '#334155' },
      { shape: 'box', x: 0, y: 1.84, z: -0.1, sx: 4.8, sy: 0.06, sz: 0.2, color: '#0f172a', propeller: true, spinY: 16 },
      { shape: 'box', x: 0, y: 1.84, z: -0.1, sx: 0.2, sy: 0.06, sz: 4.8, color: '#0f172a', propeller: true, spinY: 16 },
    ];
  }

  if (vehicleType === 'boat') {
    const bodyCol = accent ?? '#f8fafc';
    return [
      { shape: 'box', x: 0, y: 0.36, z: 0.25, sx: 1.65, sy: 0.54, sz: 2.7, color: bodyCol, roughness: 0.32 },
      { shape: 'wedge', x: 0, y: 0.36, z: -1.6, sx: 1.56, sy: 0.54, sz: 1.1, color: '#0284c7', roughness: 0.32 },
      { shape: 'box', x: 0, y: 0.66, z: 0.25, sx: 1.42, sy: 0.08, sz: 2.4, color: '#92400e', roughness: 0.65 },
      { shape: 'wedge', x: 0, y: 0.92, z: -0.35, sx: 1.32, sy: 0.42, sz: 0.45, color: '#38bdf8', roughness: 0.1 },
      { shape: 'box', x: 0, y: 0.88, z: 0.6, sx: 0.64, sy: 0.36, sz: 0.52, color: '#1e293b' },
      { shape: 'box', x: 0, y: 0.68, z: 1.68, sx: 0.42, sy: 0.56, sz: 0.34, color: '#334155', metalness: 0.7 },
      { shape: 'cylinder', x: 0, y: 0.25, z: 1.78, sx: 0.14, sy: 0.3, sz: 0.3, rx: 90, color: '#f59e0b', spinZ: 14 },
    ];
  }

  // Machines!
  if (machineKind === 'arcade') {
    const cabCol = accent ?? '#1e1b4b';
    return [
      { shape: 'box', x: 0, y: 0.9, z: 0, sx: 1.15, sy: 1.8, sz: 0.9, color: cabCol, roughness: 0.45 },
      { shape: 'box', x: 0, y: 1.98, z: 0.08, sx: 1.18, sy: 0.32, sz: 0.98, color: '#ec4899', emissive: '#ec4899' },
      // Angled button deck + joystick + colored buttons
      { shape: 'box', x: 0, y: 0.96, z: 0.54, sx: 1.12, sy: 0.14, sz: 0.44, rx: 14, color: '#0f172a' },
      { shape: 'cylinder', x: -0.26, y: 1.09, z: 0.58, sx: 0.05, sy: 0.18, sz: 0.05, color: '#cbd5e1' },
      { shape: 'sphere', x: -0.26, y: 1.18, z: 0.58, sx: 0.1, sy: 0.1, sz: 0.1, color: '#ef4444', emissive: '#dc2626' },
      { shape: 'cylinder', x: 0.14, y: 1.03, z: 0.56, sx: 0.09, sy: 0.05, sz: 0.09, color: '#22c55e', emissive: '#22c55e' },
      { shape: 'cylinder', x: 0.32, y: 1.03, z: 0.58, sx: 0.09, sy: 0.05, sz: 0.09, color: '#38bdf8', emissive: '#38bdf8' },
      // Screen backing frame (actual crisp screen Plane mounts flush in front!)
      { shape: 'box', x: 0, y: 1.44, z: 0.44, sx: 0.96, sy: 0.66, sz: 0.08, color: '#020617', screenFace: true },
    ];
  }

  if (deviceKind === 'computer') {
    const towerCol = accent ?? '#0f172a';
    return [
      // Sleek gaming desk + legs
      { shape: 'box', x: 0, y: 0.82, z: 0, sx: 2.35, sy: 0.1, sz: 1.05, color: '#78350f', roughness: 0.58 },
      { shape: 'box', x: -1.04, y: 0.4, z: -0.4, sx: 0.1, sy: 0.8, sz: 0.1, color: '#1e293b', metalness: 0.7 },
      { shape: 'box', x: 1.04, y: 0.4, z: -0.4, sx: 0.1, sy: 0.8, sz: 0.1, color: '#1e293b', metalness: 0.7 },
      { shape: 'box', x: -1.04, y: 0.4, z: 0.4, sx: 0.1, sy: 0.8, sz: 0.1, color: '#1e293b', metalness: 0.7 },
      { shape: 'box', x: 1.04, y: 0.4, z: 0.4, sx: 0.1, sy: 0.8, sz: 0.1, color: '#1e293b', metalness: 0.7 },
      // Monitor stand + widescreen monitor frame
      { shape: 'box', x: -0.22, y: 0.9, z: -0.24, sx: 0.46, sy: 0.05, sz: 0.34, color: '#334155', metalness: 0.75 },
      { shape: 'box', x: -0.22, y: 1.12, z: -0.32, sx: 0.1, sy: 0.44, sz: 0.08, color: '#334155', metalness: 0.75 },
      { shape: 'box', x: -0.22, y: 1.46, z: -0.26, sx: 1.38, sy: 0.84, sz: 0.07, color: '#0f172a', roughness: 0.25 },
      // Actual monitor LCD screen face
      { shape: 'box', x: -0.22, y: 1.46, z: -0.215, sx: 1.28, sy: 0.74, sz: 0.03, color: '#060e1a', screenFace: true },
      // RGB PC Tower on desk right
      { shape: 'box', x: 0.8, y: 1.18, z: -0.1, sx: 0.36, sy: 0.64, sz: 0.62, color: towerCol, metalness: 0.65, roughness: 0.25 },
      { shape: 'box', x: 0.62, y: 1.18, z: -0.02, sx: 0.03, sy: 0.52, sz: 0.46, color: '#38bdf8', emissive: '#38bdf8' },
      { shape: 'cylinder', x: 0.8, y: 1.3, z: 0.22, sx: 0.18, sy: 0.04, sz: 0.18, rx: 90, color: '#a855f7', emissive: '#a855f7', spinZ: 6 },
      // Keyboard + RGB strip + Mouse pad + Mouse
      { shape: 'box', x: -0.24, y: 0.89, z: 0.18, sx: 0.74, sy: 0.04, sz: 0.26, color: '#1e293b' },
      { shape: 'box', x: -0.24, y: 0.915, z: 0.18, sx: 0.68, sy: 0.015, sz: 0.18, color: '#38bdf8', emissive: '#0ea5e9' },
      { shape: 'box', x: 0.34, y: 0.875, z: 0.22, sx: 0.34, sy: 0.015, sz: 0.28, color: '#0f172a' },
      { shape: 'sphere', x: 0.34, y: 0.9, z: 0.22, sx: 0.1, sy: 0.06, sz: 0.16, color: '#334155' },
    ];
  }

  if (deviceKind === 'calculator') {
    return [
      { shape: 'box', x: 0, y: 0.7, z: 0, sx: 1.0, sy: 1.4, sz: 0.24, rx: -18, color: '#334155', metalness: 0.4 },
      { shape: 'box', x: 0, y: 1.12, z: -0.02, sx: 0.82, sy: 0.38, sz: 0.12, rx: -18, color: '#071712', screenFace: true },
      { shape: 'box', x: -0.22, y: 0.72, z: 0.12, sx: 0.16, sy: 0.14, sz: 0.08, rx: -18, color: '#cbd5e1' },
      { shape: 'box', x: 0, y: 0.72, z: 0.12, sx: 0.16, sy: 0.14, sz: 0.08, rx: -18, color: '#cbd5e1' },
      { shape: 'box', x: 0.22, y: 0.72, z: 0.12, sx: 0.16, sy: 0.14, sz: 0.08, rx: -18, color: '#f59e0b' },
      { shape: 'box', x: -0.22, y: 0.5, z: 0.18, sx: 0.16, sy: 0.14, sz: 0.08, rx: -18, color: '#cbd5e1' },
      { shape: 'box', x: 0, y: 0.5, z: 0.18, sx: 0.16, sy: 0.14, sz: 0.08, rx: -18, color: '#cbd5e1' },
      { shape: 'box', x: 0.22, y: 0.5, z: 0.18, sx: 0.16, sy: 0.14, sz: 0.08, rx: -18, color: '#10b981' },
    ];
  }

  if (machineKind === 'turbine') {
    const col = accent ?? '#e2e8f0';
    return [
      { shape: 'cylinder', x: 0, y: 0.15, z: 0, sx: 1.4, sy: 0.3, sz: 1.4, color: '#475569', metalness: 0.6 },
      { shape: 'cylinder', x: 0, y: 2.2, z: 0, sx: 0.34, sy: 4.1, sz: 0.34, color: col, metalness: 0.55 },
      { shape: 'cylinder', x: 0, y: 4.25, z: -0.1, sx: 0.52, sy: 0.95, sz: 0.52, rx: 90, color: '#cbd5e1', metalness: 0.65 },
      { shape: 'cone', x: 0, y: 4.25, z: 0.52, sx: 0.44, sy: 0.45, sz: 0.44, rx: 90, color: '#38bdf8', emissive: '#0284c7', spinZ: 4.5 },
      { shape: 'box', x: 0, y: 4.25, z: 0.42, sx: 0.18, sy: 3.4, sz: 0.07, color: '#f8fafc', spinZ: 4.5 },
      { shape: 'box', x: 0, y: 4.25, z: 0.42, sx: 3.4, sy: 0.18, sz: 0.07, color: '#f8fafc', spinZ: 4.5 },
    ];
  }

  if (machineKind === 'generator') {
    const col = accent ?? '#0284c7';
    return [
      { shape: 'box', x: 0, y: 0.18, z: 0, sx: 2.2, sy: 0.36, sz: 1.6, color: '#1e293b', metalness: 0.7 },
      { shape: 'cylinder', x: 0, y: 0.9, z: 0, sx: 1.05, sy: 1.6, sz: 1.05, rz: 90, color: '#334155', metalness: 0.75 },
      { shape: 'torus', x: -0.45, y: 0.9, z: 0, sx: 1.15, sy: 1.15, sz: 0.45, ry: 90, color: '#f59e0b', metalness: 0.8 },
      { shape: 'torus', x: 0.45, y: 0.9, z: 0, sx: 1.15, sy: 1.15, sz: 0.45, ry: 90, color: '#f59e0b', metalness: 0.8 },
      // Glowing plasma core + spinning cooling turbine
      { shape: 'sphere', x: 0, y: 0.9, z: 0, sx: 0.62, sy: 0.62, sz: 0.62, color: col, emissive: col, spinY: 3.2, bobY: 0.06 },
      { shape: 'box', x: 0, y: 0.9, z: 0.62, sx: 0.82, sy: 0.12, sz: 0.08, color: '#e2e8f0', spinZ: 9.0 },
      { shape: 'box', x: 0, y: 0.9, z: 0.62, sx: 0.12, sy: 0.82, sz: 0.08, color: '#e2e8f0', spinZ: 9.0 },
      { shape: 'cylinder', x: -0.65, y: 1.45, z: -0.42, sx: 0.2, sy: 0.65, sz: 0.2, color: '#475569', metalness: 0.8 },
      { shape: 'sphere', x: 0, y: 1.56, z: 0, sx: 0.22, sy: 0.22, sz: 0.22, color: '#4ade80', emissive: '#22c55e' },
    ];
  }

  if (machineKind === 'drill') {
    const col = accent ?? '#eab308';
    return [
      { shape: 'box', x: 0, y: 0.2, z: 0, sx: 1.8, sy: 0.4, sz: 1.8, color: '#334155', metalness: 0.7 },
      { shape: 'box', x: -0.72, y: 1.35, z: 0, sx: 0.22, sy: 2.3, sz: 0.22, color: col, metalness: 0.5 },
      { shape: 'box', x: 0.72, y: 1.35, z: 0, sx: 0.22, sy: 2.3, sz: 0.22, color: col, metalness: 0.5 },
      { shape: 'box', x: 0, y: 2.45, z: 0, sx: 1.7, sy: 0.34, sz: 0.8, color: '#1e293b', metalness: 0.75 },
      { shape: 'cylinder', x: 0, y: 1.6, z: 0, sx: 0.48, sy: 0.9, sz: 0.48, color: '#475569', spinY: 8.5 },
      { shape: 'cone', x: 0, y: 0.85, z: 0, sx: 0.64, sy: 1.05, sz: 0.64, rx: 180, color: '#cbd5e1', metalness: 0.9, spinY: 11, bobY: 0.22 },
      { shape: 'sphere', x: 0, y: 2.74, z: 0, sx: 0.24, sy: 0.24, sz: 0.24, color: '#f97316', emissive: '#f97316' },
    ];
  }

  if (machineKind === 'radar') {
    const col = accent ?? '#38bdf8';
    return [
      { shape: 'cylinder', x: 0, y: 0.3, z: 0, sx: 1.4, sy: 0.6, sz: 1.4, color: '#334155', metalness: 0.75 },
      { shape: 'cylinder', x: 0, y: 1.15, z: 0, sx: 0.42, sy: 1.3, sz: 0.42, color: '#475569', metalness: 0.75 },
      { shape: 'sphere', x: 0, y: 2.15, z: 0, sx: 1.5, sy: 1.2, sz: 0.35, rx: -28, color: '#e2e8f0', metalness: 0.75, spinY: 1.8 },
      { shape: 'cylinder', x: 0, y: 2.32, z: 0.36, sx: 0.08, sy: 0.7, sz: 0.08, rx: 62, color: '#94a3b8', spinY: 1.8 },
      { shape: 'sphere', x: 0, y: 2.48, z: 0.65, sx: 0.2, sy: 0.2, sz: 0.2, color: col, emissive: col, spinY: 1.8 },
    ];
  }

  if (machineKind === 'turret') {
    const col = accent ?? '#ef4444';
    return [
      { shape: 'cylinder', x: 0, y: 0.35, z: 0, sx: 1.45, sy: 0.7, sz: 1.45, color: '#1e293b', metalness: 0.75 },
      { shape: 'box', x: 0, y: 1.05, z: 0, sx: 1.05, sy: 0.75, sz: 1.15, color: '#334155', metalness: 0.8 },
      { shape: 'cylinder', x: -0.26, y: 1.1, z: -0.85, sx: 0.14, sy: 1.15, sz: 0.14, rx: 90, color: '#94a3b8', metalness: 0.9 },
      { shape: 'cylinder', x: 0.26, y: 1.1, z: -0.85, sx: 0.14, sy: 1.15, sz: 0.14, rx: 90, color: '#94a3b8', metalness: 0.9 },
      { shape: 'sphere', x: -0.26, y: 1.1, z: -1.42, sx: 0.14, sy: 0.14, sz: 0.14, color: col, emissive: col },
      { shape: 'sphere', x: 0.26, y: 1.1, z: -1.42, sx: 0.14, sy: 0.14, sz: 0.14, color: col, emissive: col },
      { shape: 'sphere', x: 0, y: 1.52, z: -0.1, sx: 0.28, sy: 0.24, sz: 0.28, color: col, emissive: col },
    ];
  }

  if (machineKind === 'pump') {
    const col = accent ?? '#0ea5e9';
    return [
      { shape: 'box', x: 0, y: 0.22, z: 0, sx: 1.6, sy: 0.44, sz: 1.4, color: '#334155', metalness: 0.75 },
      { shape: 'cylinder', x: -0.35, y: 0.92, z: 0, sx: 0.85, sy: 1.0, sz: 0.85, color: col, metalness: 0.55 },
      { shape: 'cylinder', x: 0.45, y: 0.85, z: 0, sx: 0.45, sy: 0.7, sz: 0.45, color: '#f59e0b', metalness: 0.8, spinY: 7.5 },
      { shape: 'cylinder', x: 0, y: 1.62, z: 0, sx: 0.22, sy: 0.6, sz: 0.22, color: '#94a3b8', metalness: 0.85 },
      { shape: 'torus', x: 0, y: 1.9, z: 0, sx: 0.45, sy: 0.45, sz: 0.25, rx: 90, color: '#38bdf8', emissive: '#0ea5e9' },
    ];
  }

  if (machineKind === 'crane') {
    const col = accent ?? '#f59e0b';
    return [
      { shape: 'box', x: 0, y: 0.25, z: 0, sx: 1.9, sy: 0.5, sz: 1.9, color: '#334155', metalness: 0.7 },
      { shape: 'box', x: 0, y: 2.1, z: 0, sx: 0.55, sy: 3.4, sz: 0.55, color: col, metalness: 0.5 },
      { shape: 'box', x: 0, y: 3.9, z: 0.65, sx: 0.45, sy: 0.35, sz: 3.1, color: col, spinY: 0.55 },
      { shape: 'cylinder', x: 0, y: 3.25, z: 1.95, sx: 0.08, sy: 1.15, sz: 0.08, color: '#cbd5e1', spinY: 0.55 },
      { shape: 'box', x: 0, y: 2.6, z: 1.95, sx: 0.42, sy: 0.28, sz: 0.42, color: '#ef4444', emissive: '#ef4444', spinY: 0.55, bobY: 0.16 },
    ];
  }

  if (machineKind === 'elevator') {
    const col = accent ?? '#38bdf8';
    return [
      { shape: 'box', x: 0, y: 0.12, z: 0, sx: 2.2, sy: 0.24, sz: 2.2, color: '#334155', metalness: 0.8, bobY: 1.2 },
      { shape: 'cylinder', x: -0.95, y: 1.8, z: -0.95, sx: 0.14, sy: 3.6, sz: 0.14, color: '#94a3b8', metalness: 0.85 },
      { shape: 'cylinder', x: 0.95, y: 1.8, z: -0.95, sx: 0.14, sy: 3.6, sz: 0.14, color: '#94a3b8', metalness: 0.85 },
      { shape: 'box', x: 0, y: 0.28, z: 0, sx: 2.0, sy: 0.06, sz: 2.0, color: col, emissive: col, bobY: 1.2 },
    ];
  }

  const lower = name.toLowerCase();
  if (lower.includes('phone') || lower.includes('mobile') || lower.includes('nokia')) {
    return [
      { shape: 'box', x: 0, y: 0.72, z: 0, sx: 0.74, sy: 1.44, sz: 0.22, color: accent ?? '#1e293b', metalness: 0.5 },
      { shape: 'box', x: 0, y: 1.06, z: 0.06, sx: 0.62, sy: 0.48, sz: 0.14, color: '#14532d', screenFace: true },
      { shape: 'box', x: 0, y: 0.48, z: 0.12, sx: 0.58, sy: 0.52, sz: 0.05, color: '#334155' },
    ];
  }

  return null;
}

function renderDeviceScreenCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: InventionDeviceKind,
  machineKind: InventionMachineKind,
  title: string,
  lines: string[]
) {
  const isCalc = kind === 'calculator';
  const isPc = kind === 'computer';
  const isArcade = machineKind === 'arcade' || lines.some((l) => l.includes('SCORE:') || l.includes('SNAKE') || l.includes('SPACE'));

  ctx.fillStyle = isCalc ? '#071712' : isArcade ? '#0b1e10' : isPc ? '#060e1a' : '#0b1222';
  ctx.fillRect(0, 0, w, h);

  // Subtle grid lines
  ctx.strokeStyle = isCalc || isArcade
    ? 'rgba(52, 211, 153, 0.11)'
    : isPc
    ? 'rgba(56, 189, 248, 0.09)'
    : 'rgba(245, 158, 11, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 32; gx < w; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 32; gy < h; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Soft CRT scanline stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
  for (let sy = 54; sy < h; sy += 6) {
    ctx.fillRect(0, sy, w, 2);
  }

  // Header bar
  const accent = isCalc || isArcade ? '#4ade80' : isPc ? '#38bdf8' : '#f59e0b';
  ctx.fillStyle = isCalc || isArcade ? '#0f2c22' : isPc ? '#0f2036' : '#1b2436';
  ctx.fillRect(0, 0, w, 54);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 52, w, 3);

  ctx.font = 'bold 22px "JetBrains Mono", monospace';
  ctx.fillStyle = accent;
  ctx.fillText(title.slice(0, 26), 18, 35);

  // Live online badge on header right
  ctx.fillStyle = isCalc || isArcade ? '#065f46' : isPc ? '#0c4a6e' : '#78350f';
  ctx.fillRect(w - 108, 14, 90, 26);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(w - 108, 14, 90, 26);
  ctx.beginPath();
  ctx.arc(w - 92, 27, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#4ade80';
  ctx.fill();
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(isArcade ? 'ARCADE' : 'ONLINE', w - 80, 32);

  ctx.font = isCalc
    ? 'bold 30px "JetBrains Mono", monospace'
    : '21px "JetBrains Mono", monospace';
  const safeLines = lines.length > 0 ? lines.slice(-8) : ['READY'];
  let y = 94;
  safeLines.forEach((rawLine, idx) => {
    const line = String(rawLine).slice(0, 42);
    const isLast = idx === safeLines.length - 1;
    ctx.fillStyle = isLast
      ? isCalc || isArcade
        ? '#bbf7d0'
        : '#f8fafc'
      : isCalc || isArcade
      ? '#86efac'
      : '#cbd5e1';
    ctx.fillText(line, 20, y);
    y += isCalc ? 42 : 36;
  });

  // Outer bezel frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, w - 5, h - 5);
}

function makeInventionGeometry(shape: InventionPartShape): THREE.BufferGeometry {
  switch (shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 18);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 18);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 18, 14);
    case 'torus':
      return new THREE.TorusGeometry(0.4, 0.12, 12, 24);
    case 'wedge': {
      const s = new THREE.Shape();
      s.moveTo(-0.5, -0.5);
      s.lineTo(0.5, -0.5);
      s.lineTo(0.5, 0.5);
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, steps: 1 });
      geo.translate(0, 0, -0.5);
      geo.rotateY(-Math.PI / 2);
      geo.computeVertexNormals();
      return geo;
    }
    case 'box':
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export class InventionManager {
  public readonly root = new THREE.Group();
  public readonly items: ActiveInvention[] = [];
  private readonly sharedGeos = new Map<InventionPartShape, THREE.BufferGeometry>();
  private grainTexture: THREE.CanvasTexture | null = null;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    if (typeof document !== 'undefined') {
      this.grainTexture = makeVoxelGrainTexture();
    }
  }

  private getGeo(shape: InventionPartShape): THREE.BufferGeometry {
    let g = this.sharedGeos.get(shape);
    if (!g) {
      g = makeInventionGeometry(shape);
      this.sharedGeos.set(shape, g);
    }
    return g;
  }

  public spawnInvention(
    params: {
      name: string;
      x: number;
      z: number;
      yawDeg?: number;
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      machineKind?: InventionMachineKind;
      machineActive?: boolean;
      primaryColor?: string;
      screenText?: string;
      parts: InventionPart[];
    },
    world: VoxelWorld
  ): ActiveInvention {
    const surfaceY = world.getSurfaceY(params.x, params.z);
    const groundY = surfaceY + 0.5;
    const invId = `inv-${Date.now()}-${this.items.length}`;

    let vehicleType: InventionVehicleType = params.vehicleType ?? 'none';
    let deviceKind: InventionDeviceKind = params.deviceKind ?? 'none';
    const lowerName = params.name.toLowerCase();

    // Auto-infer vehicle/device types if LLM omitted them
    if (vehicleType === 'none') {
      if (lowerName.includes('motorcycle') || lowerName.includes('motorbike') || lowerName.includes('bike')) {
        vehicleType = 'bike';
      } else if (lowerName.includes('fighter jet') || lowerName.includes('jet')) {
        vehicleType = 'jet';
      } else if (lowerName.includes('helicopter') || lowerName.includes('chopper')) {
        vehicleType = 'helicopter';
      } else if (lowerName.includes('airplane') || lowerName.includes('plane')) {
        vehicleType = 'plane';
      } else if (lowerName.includes('boat') || lowerName.includes('yacht') || lowerName.includes('ship')) {
        vehicleType = 'boat';
      } else if (lowerName.includes('car') || lowerName.includes('truck') || lowerName.includes('jeep')) {
        vehicleType = 'car';
      }
    }
    if (deviceKind === 'none') {
      if (lowerName.includes('computer') || lowerName.includes('pc') || lowerName.includes('laptop')) {
        deviceKind = 'computer';
      } else if (lowerName.includes('calculator')) {
        deviceKind = 'calculator';
      } else if (lowerName.includes('arcade') || lowerName.includes('phone') || lowerName.includes('tv') || lowerName.includes('screen') || lowerName.includes('monitor')) {
        deviceKind = 'computer';
      }
    }

    const machineKind = inferMachineKind(params.machineKind, params.name, deviceKind);
    if (machineKind === 'arcade' && deviceKind === 'none') {
      deviceKind = 'computer';
    }

    // Upgrade sparse or empty specs to rich high-detail procedural models!
    let resolvedParts = Array.isArray(params.parts) ? params.parts : [];
    const needsUpgrade =
      resolvedParts.length < 10 &&
      (vehicleType !== 'none' || deviceKind !== 'none' || machineKind !== 'none');
    if (needsUpgrade || resolvedParts.length === 0) {
      const upgraded = buildProceduralArchetypeParts(
        params.name,
        vehicleType,
        deviceKind,
        machineKind,
        params.primaryColor
      );
      if (upgraded) {
        resolvedParts = upgraded;
      }
    }

    const initialScreenText =
      params.screenText ||
      (deviceKind === 'calculator'
        ? '0\nPress [E] to calculate'
        : machineKind === 'arcade'
        ? 'RETRO ARCADE\nPress [E] -> Phone Games'
        : deviceKind === 'computer'
        ? 'MineOS v3.0 Ready\nPress [E] · Play Games / CLI'
        : deviceKind === 'display'
        ? `${params.name}\nPress [E] to interact`
        : machineKind !== 'none'
        ? `${params.name}\nSTATUS: ACTIVE`
        : '');

    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    group.position.set(params.x, groundY, params.z);
    const yawRad = params.yawDeg ? THREE.MathUtils.degToRad(params.yawDeg) : 0;
    if (yawRad) {
      group.rotation.y = yawRad;
    }

    const animatedParts: ActiveInvention['animatedParts'] = [];
    const machineParts: ActiveInvention['machineParts'] = [];
    const wheelMeshes: THREE.Mesh[] = [];
    const steerWheelMeshes: THREE.Mesh[] = [];
    const propellerMeshes: ActiveInvention['propellerMeshes'] = [];
    const afterburnerMeshes: THREE.Mesh[] = [];
    let screenPartEntry: { mesh: THREE.Mesh; part: InventionPart; sx: number; sy: number; sz: number } | null = null;
    let largestBoxForScreen: { mesh: THREE.Mesh; part: InventionPart; sx: number; sy: number; sz: number } | null = null;
    let minLocalY = Infinity;
    let maxRadius = 1.1;

    const builtMeshes: Array<{
      mesh: THREE.Mesh;
      part: InventionPart;
      sx: number;
      sy: number;
      sz: number;
    }> = [];
    let turretHeadPivot: THREE.Group | undefined;
    if (machineKind === 'turret' || machineKind === 'radar') {
      turretHeadPivot = new THREE.Group();
      group.add(turretHeadPivot);
    }

    for (const part of resolvedParts.slice(0, 48)) {
      const mat = new THREE.MeshStandardMaterial({
        color: part.color || '#cbd5e1',
        ...(this.grainTexture && !part.screenFace && vehicleType === 'none'
          ? { map: this.grainTexture }
          : {}),
        roughness: part.roughness ?? (vehicleType !== 'none' ? 0.35 : 0.6),
        metalness: part.metalness ?? (vehicleType !== 'none' ? 0.45 : 0.18),
        ...(part.emissive
          ? {
              emissive: new THREE.Color(part.emissive),
              emissiveIntensity: 0.78,
            }
          : {}),
      });
      const mesh = new THREE.Mesh(this.getGeo(part.shape), mat);
      const sx = Math.max(0.03, Math.min(12, part.sx));
      const sy = Math.max(0.03, Math.min(12, part.sy));
      const sz = Math.max(0.03, Math.min(12, part.sz));

      mesh.position.set(part.x, part.y, part.z);
      mesh.scale.set(sx, sy, sz);
      if (part.rx || part.ry || part.rz) {
        mesh.rotation.set(
          THREE.MathUtils.degToRad(part.rx ?? 0),
          THREE.MathUtils.degToRad(part.ry ?? 0),
          THREE.MathUtils.degToRad(part.rz ?? 0)
        );
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.inventionId = invId;
      if (
        turretHeadPivot &&
        ((machineKind === 'turret' && part.y > 0.72) || (machineKind === 'radar' && part.y > 1.75))
      ) {
        turretHeadPivot.add(mesh);
      } else {
        group.add(mesh);
      }

      const bottomApprox = part.y - sy * 0.5;
      if (bottomApprox < minLocalY) minLocalY = bottomApprox;
      maxRadius = Math.max(maxRadius, Math.hypot(Math.abs(part.x) + sx * 0.5, Math.abs(part.z) + sz * 0.5));
      builtMeshes.push({ mesh, part, sx, sy, sz });

      if (part.screenFace) {
        screenPartEntry = { mesh, part, sx, sy, sz };
      }
      if (part.shape === 'box') {
        const area = sx * sy;
        if (!largestBoxForScreen || area > largestBoxForScreen.sx * largestBoxForScreen.sy) {
          largestBoxForScreen = { mesh, part, sx, sy, sz };
        }
      }
      if (vehicleType === 'jet' && part.shape === 'cone' && part.emissive) {
        afterburnerMeshes.push(mesh);
      }
    }

    // Shift parts vertically so the lowest component sits flush on groundY
    const yShift = Number.isFinite(minLocalY) && minLocalY < 0 ? -minLocalY : 0;
    const partBounds: ActiveInvention['partBounds'] = [];

    for (const { mesh, part, sx, sy, sz } of builtMeshes) {
      mesh.position.y += yShift;

      const spinX = part.spinX ?? 0;
      const spinY = part.spinY ?? 0;
      const spinZ = part.spinZ ?? 0;
      const bobY = part.bobY ?? 0;
      if (spinX || spinY || spinZ || bobY) {
        const animRec = {
          mesh,
          baseY: mesh.position.y,
          spinX,
          spinY,
          spinZ,
          bobY,
          boundIndex: partBounds.length,
        };
        if (machineKind !== 'none' && vehicleType === 'none') {
          machineParts.push(animRec);
        } else {
          animatedParts.push(animRec);
        }
      }

      if (vehicleType === 'car' || vehicleType === 'bike') {
        const looksLikeWheel =
          Boolean(part.wheel) ||
          ((part.shape === 'cylinder' || part.shape === 'torus') && mesh.position.y <= 0.85 && (vehicleType === 'bike' || Math.abs(part.x) >= 0.45));
        if (looksLikeWheel) {
          wheelMeshes.push(mesh);
          if (part.steerable || part.z < -0.25) {
            steerWheelMeshes.push(mesh);
          }
        }
      } else if (vehicleType === 'plane' || vehicleType === 'helicopter') {
        const isProp =
          Boolean(part.propeller) ||
          Math.abs(spinZ) > 0.5 ||
          Math.abs(spinY) > 0.5 ||
          (vehicleType === 'helicopter' && mesh.position.y > 1.2 && (sx > 1.6 || sz > 1.6) && sy < 0.28);
        if (isProp) {
          const axis: 'x' | 'y' | 'z' =
            Math.abs(spinX) > Math.max(Math.abs(spinY), Math.abs(spinZ))
              ? 'x'
              : Math.abs(spinY) > Math.abs(spinZ) || vehicleType === 'helicopter'
              ? 'y'
              : 'z';
          propellerMeshes.push({ mesh, axis, rate: axis === 'y' ? 16 : 22 });
        }
      }

      const localYawRad = THREE.MathUtils.degToRad(part.ry ?? 0);
      const pCos = Math.abs(Math.cos(localYawRad));
      const pSin = Math.abs(Math.sin(localYawRad));
      const tilted = Math.abs(part.rx ?? 0) > 10 || Math.abs(part.rz ?? 0) > 10;
      const hx = tilted ? Math.max(sx, sy, sz) * 0.45 : (sx * pCos + sz * pSin) * 0.5;
      const hz = tilted ? Math.max(sx, sy, sz) * 0.45 : (sx * pSin + sz * pCos) * 0.5;
      const hy = tilted ? Math.max(sx, sy, sz) * 0.45 : sy * 0.5;

      partBounds.push({
        cx: part.x,
        cy: mesh.position.y,
        cz: part.z,
        hx,
        hy,
        hz,
      });
    }

    // Always mount a crisp proud PlaneGeometry screen (never stretched across box sides or clipped by bezel!)
    let screenHandle: DeviceScreenHandle | undefined;
    if (deviceKind !== 'none' && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        renderDeviceScreenCanvas(
          ctx,
          canvas.width,
          canvas.height,
          deviceKind,
          machineKind,
          params.name,
          initialScreenText.split('\n')
        );
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;

        const host = screenPartEntry ?? largestBoxForScreen ?? builtMeshes[0];
        const w = host ? Math.max(0.5, host.sx * 0.94) : 1.3;
        const h = host ? Math.max(0.35, host.sy * 0.9) : 0.85;
        const screenGeo = new THREE.PlaneGeometry(w, h);
        const screenMat = new THREE.MeshStandardMaterial({
          map: texture,
          emissive: new THREE.Color('#ffffff'),
          emissiveMap: texture,
          emissiveIntensity: 0.82,
          roughness: 0.2,
          metalness: 0.05,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        });
        const targetMesh = new THREE.Mesh(screenGeo, screenMat);
        targetMesh.userData.inventionId = invId;
        targetMesh.userData.ownsGeometry = true;
        if (host) {
          targetMesh.position.set(
            host.part.x,
            host.mesh.position.y,
            host.part.z + host.sz * 0.5 + 0.028
          );
          if (host.part.rx || host.part.ry || host.part.rz) {
            targetMesh.rotation.copy(host.mesh.rotation);
          }
        } else {
          targetMesh.position.set(0, 1.15, 0.35);
        }
        group.add(targetMesh);
        screenHandle = { canvas, ctx, texture, mesh: targetMesh };
      }
    }

    this.root.add(group);
    const inv: ActiveInvention = {
      id: invId,
      name: params.name,
      x: params.x,
      y: Math.round(groundY),
      z: params.z,
      yawDeg: params.yawDeg,
      vehicleType,
      deviceKind,
      machineKind,
      machineActive: params.machineActive ?? true,
      primaryColor: params.primaryColor,
      screenText: initialScreenText,
      parts: resolvedParts.slice(0, 48).map((p) => ({ ...p })),
      group,
      colliders: [],
      partBounds,
      animatedParts,
      machineParts,
      wheelMeshes,
      steerWheelMeshes,
      propellerMeshes,
      afterburnerMeshes,
      screenHandle,
      heading: yawRad,
      speed: 0,
      velY: 0,
      pitchAngle: 0,
      rollAngle: 0,
      steerAngle: 0,
      grounded: true,
      footprintRadius: Math.max(0.75, Math.min(2.6, maxRadius * 0.65)),
      ...(turretHeadPivot ? { turretHeadPivot } : {}),
      ...(machineKind === 'turret'
        ? { turretMode: 'auto' as const, turretTarget: null, turretCooldown: 0 }
        : {}),
      ...(machineKind === 'radar' ? { radarContacts: 0 } : {}),
    };
    this.rebuildColliders(inv);

    this.items.push(inv);
    if (this.items.length > 28) {
      const oldest = this.items.shift();
      if (oldest) this.disposeInvention(oldest);
    }
    world.registerLandmark(params.name, params.x, Math.round(groundY), params.z, 'invention');
    return inv;
  }

  public toggleMachine(id: string, forceState?: boolean): boolean {
    const inv = this.items.find((i) => i.id === id);
    if (!inv) return false;
    inv.machineActive = forceState !== undefined ? forceState : !inv.machineActive;
    if (inv.screenHandle && inv.machineKind !== 'none' && inv.machineKind !== 'arcade') {
      this.updateDeviceScreen(inv.id, inv.name, [
        `${inv.machineKind.toUpperCase()} UNIT`,
        `STATUS: ${inv.machineActive ? 'RUNNING' : 'STANDBY'}`,
      ]);
    }
    return inv.machineActive;
  }

  public rebuildColliders(inv: ActiveInvention) {
    inv.colliders.length = 0;
    const cosYaw = Math.cos(inv.heading);
    const sinYaw = Math.sin(inv.heading);
    const gx = inv.group.position.x;
    const gy = inv.group.position.y;
    const gz = inv.group.position.z;

    for (const pb of inv.partBounds) {
      const hx = pb.hx * Math.abs(cosYaw) + pb.hz * Math.abs(sinYaw);
      const hz = pb.hx * Math.abs(sinYaw) + pb.hz * Math.abs(cosYaw);
      const worldCenterX = gx + pb.cx * cosYaw + pb.cz * sinYaw;
      const worldCenterZ = gz - pb.cx * sinYaw + pb.cz * cosYaw;
      const worldCenterY = gy + pb.cy;

      inv.colliders.push({
        minX: worldCenterX - hx,
        maxX: worldCenterX + hx,
        minY: worldCenterY - pb.hy,
        maxY: worldCenterY + pb.hy,
        minZ: worldCenterZ - hz,
        maxZ: worldCenterZ + hz,
      });
    }
  }

  public updateDeviceScreen(id: string, title: string, lines: string[], rawScreenText?: string) {
    const inv = this.items.find((i) => i.id === id);
    if (!inv || !inv.screenHandle) return;
    inv.screenText = rawScreenText ?? lines.join('\n');
    const { canvas, ctx, texture } = inv.screenHandle;
    renderDeviceScreenCanvas(
      ctx,
      canvas.width,
      canvas.height,
      inv.deviceKind === 'none' ? 'display' : inv.deviceKind,
      inv.machineKind,
      title || inv.name,
      lines
    );
    texture.needsUpdate = true;
  }

  public findDevice(targetName?: string, nearX?: number, nearZ?: number): ActiveInvention | null {
    const devices = this.items.filter(
      (i) => i.deviceKind !== 'none' || i.machineKind !== 'none' || Boolean(i.screenHandle)
    );
    if (devices.length === 0) return null;
    if (targetName && targetName.trim().length > 0) {
      const q = targetName.trim().toLowerCase();
      const exact = devices.find((d) => d.name.toLowerCase() === q);
      if (exact) return exact;
      const partial = devices.find(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.deviceKind.toLowerCase().includes(q) ||
          d.machineKind.toLowerCase().includes(q)
      );
      if (partial) return partial;
    }
    if (typeof nearX === 'number' && typeof nearZ === 'number') {
      let best = devices[0];
      let bestDist = Infinity;
      for (const d of devices) {
        const dist = Math.hypot(d.x - nearX, d.z - nearZ);
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
      return best;
    }
    return devices[devices.length - 1];
  }

  private findVehicleFloorY(
    inv: ActiveInvention,
    px: number,
    curY: number,
    pz: number,
    world: VoxelWorld
  ): number {
    const r = Math.min(1.4, inv.footprintRadius * 0.65);
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minZ = Math.round(pz - r);
    const maxZ = Math.round(pz + r);
    const topScan = Math.min(WORLD_MAX_Y, Math.round(curY + 0.95));
    for (let y = topScan; y >= 0; y--) {
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (inv.vehicleType === 'boat' && world.getBlock(x, y, z)?.type === 'water') {
            return y + 0.55;
          }
          if (world.isSolidAt(x, y, z)) {
            return y + 0.5;
          }
        }
      }
    }
    return 0.5;
  }

  private vehicleHitsWall(
    inv: ActiveInvention,
    px: number,
    py: number,
    pz: number,
    world: VoxelWorld
  ): boolean {
    const r = Math.min(1.4, inv.footprintRadius * 0.65);
    const minX = Math.round(px - r);
    const maxX = Math.round(px + r);
    const minY = Math.round(py + 0.35);
    const maxY = Math.round(py + 1.9);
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
    return false;
  }

  public stepVehiclePhysics(
    inv: ActiveInvention,
    throttle: number,
    steerInput: number,
    climbInput: number,
    boost: boolean,
    dt: number,
    world: VoxelWorld
  ) {
    const isJet = inv.vehicleType === 'jet';
    const isBike = inv.vehicleType === 'bike';
    const isAircraft =
      inv.vehicleType === 'plane' || inv.vehicleType === 'helicopter' || isJet;

    if (isAircraft) {
      const maxSpeed = isJet
        ? boost
          ? 62
          : 40
        : inv.vehicleType === 'plane'
        ? boost
          ? 40
          : 28
        : boost
        ? 24
        : 17;
      const minCruise = inv.vehicleType === 'helicopter' ? -10 : 0;
      const accel = throttle > 0 ? (isJet ? 30 : 18) : throttle < 0 ? 18 : 0;

      if (throttle !== 0) {
        inv.speed = THREE.MathUtils.clamp(inv.speed + throttle * accel * dt, minCruise, maxSpeed);
      } else {
        inv.speed = THREE.MathUtils.damp(inv.speed, 0, inv.grounded ? 3.2 : 0.65, dt);
      }

      const turnRate =
        (inv.vehicleType === 'helicopter' ? 2.0 : isJet ? 1.85 : 1.55) *
        (0.45 + Math.min(1, Math.abs(inv.speed) / 10) * 0.55);
      inv.heading += steerInput * turnRate * dt;

      const fwdX = -Math.sin(inv.heading);
      const fwdZ = -Math.cos(inv.heading);

      let nextX = THREE.MathUtils.clamp(
        inv.group.position.x + fwdX * inv.speed * dt,
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );
      let nextZ = THREE.MathUtils.clamp(
        inv.group.position.z + fwdZ * inv.speed * dt,
        WORLD_MIN_XZ + 2,
        WORLD_MAX_XZ - 2
      );

      const liftThreshold = isJet ? 12 : 9.5;
      const planeLift =
        (inv.vehicleType === 'plane' || isJet) && inv.speed > liftThreshold && climbInput >= 0
          ? Math.min(isJet ? 7.5 : 4.5, (inv.speed - liftThreshold) * 0.28)
          : 0;
      const targetVy =
        climbInput !== 0
          ? climbInput * (boost ? (isJet ? 18 : 13) : 9.5)
          : inv.vehicleType === 'helicopter'
          ? 0
          : inv.grounded
          ? planeLift
          : planeLift - (inv.speed < 8 ? 5.5 : 0.55);

      inv.velY = THREE.MathUtils.damp(inv.velY, targetVy, 6.5, dt);
      let nextY = inv.group.position.y + inv.velY * dt;
      const floorY = this.findVehicleFloorY(inv, nextX, inv.group.position.y, nextZ, world);

      if (nextY <= floorY) {
        nextY = floorY;
        inv.velY = Math.max(0, inv.velY);
        inv.grounded = true;
      } else {
        inv.grounded = false;
      }
      nextY = Math.min(WORLD_MAX_Y + 34, nextY);

      if (this.vehicleHitsWall(inv, nextX, nextY, nextZ, world)) {
        if (!inv.grounded && !this.vehicleHitsWall(inv, nextX, nextY + 1.4, nextZ, world)) {
          nextY += 1.4;
        } else {
          nextX = inv.group.position.x;
          nextZ = inv.group.position.z;
          inv.speed *= 0.25;
        }
      }

      inv.group.position.set(nextX, nextY, nextZ);

      const targetPitch =
        inv.grounded && inv.velY <= 0.1
          ? 0
          : inv.vehicleType === 'plane' || isJet
          ? THREE.MathUtils.clamp(inv.velY * 0.045, -0.42, 0.45)
          : THREE.MathUtils.clamp(-inv.speed * 0.015, -0.25, 0.22);
      const targetRoll = inv.grounded
        ? 0
        : THREE.MathUtils.clamp(steerInput * (isJet ? 0.65 : 0.42), -0.7, 0.7);

      inv.pitchAngle = THREE.MathUtils.damp(inv.pitchAngle, targetPitch, 8, dt);
      inv.rollAngle = THREE.MathUtils.damp(inv.rollAngle, targetRoll, 8, dt);
      inv.group.rotation.set(inv.pitchAngle, inv.heading, inv.rollAngle);

      for (const prop of inv.propellerMeshes) {
        const spinFactor = inv.grounded && Math.abs(inv.speed) < 0.5 && climbInput <= 0 ? 0.25 : 1.0;
        prop.mesh.rotation[prop.axis] += prop.rate * spinFactor * dt;
      }
      for (const ab of inv.afterburnerMeshes) {
        const abScale = boost && inv.speed > 5 ? 1.65 + Math.random() * 0.35 : inv.speed > 3 ? 1.15 : 0.65;
        ab.scale.set(0.28, 0.65 * abScale, 0.28);
      }
    } else {
      // Ground / Bike / Boat vehicle physics
      const maxSpeed = isBike ? (boost ? 34 : 23) : boost ? 27 : 18.5;
      const maxReverse = isBike ? -6.5 : -9;
      if (throttle > 0) {
        inv.speed = Math.min(maxSpeed, inv.speed + throttle * (boost ? 28 : isBike ? 21 : 16) * dt);
      } else if (throttle < 0) {
        inv.speed = Math.max(maxReverse, inv.speed + throttle * 20 * dt);
      } else {
        inv.speed = THREE.MathUtils.damp(inv.speed, 0, isBike ? 3.5 : 4.2, dt);
      }

      const speedRatio = Math.min(1, Math.abs(inv.speed) / 4.5);
      const dirSign = inv.speed >= -0.2 ? 1 : -1;
      inv.heading += steerInput * dirSign * (isBike ? 2.6 : 2.1) * (0.25 + 0.75 * speedRatio) * dt;
      inv.steerAngle = THREE.MathUtils.damp(inv.steerAngle, steerInput * 0.44, 14, dt);

      const fwdX = -Math.sin(inv.heading);
      const fwdZ = -Math.cos(inv.heading);
      const stepX = fwdX * inv.speed * dt;
      const stepZ = fwdZ * inv.speed * dt;

      let curX = inv.group.position.x;
      let curY = inv.group.position.y;
      let curZ = inv.group.position.z;

      const candX = THREE.MathUtils.clamp(curX + stepX, WORLD_MIN_XZ + 1.5, WORLD_MAX_XZ - 1.5);
      if (!this.vehicleHitsWall(inv, candX, curY, curZ, world)) {
        curX = candX;
      } else if (!this.vehicleHitsWall(inv, candX, curY + 1.05, curZ, world)) {
        curX = candX;
        curY += 1.0;
      } else {
        inv.speed *= 0.3;
      }

      const candZ = THREE.MathUtils.clamp(curZ + stepZ, WORLD_MIN_XZ + 1.5, WORLD_MAX_XZ - 1.5);
      if (!this.vehicleHitsWall(inv, curX, curY, candZ, world)) {
        curZ = candZ;
      } else if (!this.vehicleHitsWall(inv, curX, curY + 1.05, candZ, world)) {
        curZ = candZ;
        curY += 1.0;
      } else {
        inv.speed *= 0.3;
      }

      // Gravity + smooth floor follow
      inv.velY -= 22 * dt;
      let nextY = curY + inv.velY * dt;
      const floorY = this.findVehicleFloorY(inv, curX, curY, curZ, world);
      if (nextY <= floorY) {
        nextY = floorY;
        inv.velY = 0;
        inv.grounded = true;
      } else {
        inv.grounded = false;
      }

      inv.group.position.set(curX, nextY, curZ);

      // Authentic motorcycle wheelie & lean-into-turns!
      const bodyTiltPitch = isBike
        ? THREE.MathUtils.clamp(throttle > 0 && boost ? 0.14 : -throttle * 0.05, -0.08, 0.18)
        : THREE.MathUtils.clamp(-throttle * 0.04, -0.06, 0.06);
      const bodyTiltRoll = isBike
        ? THREE.MathUtils.clamp(steerInput * (inv.speed / 18) * 0.42, -0.48, 0.48)
        : THREE.MathUtils.clamp(steerInput * (inv.speed / 22) * 0.07, -0.1, 0.1);

      inv.pitchAngle = THREE.MathUtils.damp(inv.pitchAngle, bodyTiltPitch, 10, dt);
      inv.rollAngle = THREE.MathUtils.damp(inv.rollAngle, bodyTiltRoll, 10, dt);
      inv.group.rotation.set(inv.pitchAngle, inv.heading, inv.rollAngle);

      const wheelRotDelta = -inv.speed * dt * 2.2;
      for (const w of inv.wheelMeshes) {
        w.rotation.x += wheelRotDelta;
      }
      for (const sw of inv.steerWheelMeshes) {
        sw.rotation.y = inv.steerAngle;
      }
    }

    inv.x = Math.round(inv.group.position.x);
    inv.y = Math.round(inv.group.position.y);
    inv.z = Math.round(inv.group.position.z);
    inv.yawDeg = Math.round(THREE.MathUtils.radToDeg(inv.heading));
  }

  public collidesWithCapsule(
    px: number,
    py: number,
    pz: number,
    radius = 0.28,
    height = 1.75,
    ignoreInventionId?: string
  ): boolean {
    if (this.items.length === 0) return false;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinY = py + 0.04;
    const pMaxY = py + height - 0.05;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const inv of this.items) {
      if (ignoreInventionId && inv.id === ignoreInventionId) continue;
      for (const box of inv.colliders) {
        if (
          pMaxX > box.minX &&
          pMinX < box.maxX &&
          pMaxY > box.minY &&
          pMinY < box.maxY &&
          pMaxZ > box.minZ &&
          pMinZ < box.maxZ
        ) {
          return true;
        }
      }
    }
    return false;
  }

  public getHighestSurfaceY(
    px: number,
    minY: number,
    maxY: number,
    pz: number,
    radius = 0.28,
    ignoreInventionId?: string
  ): number | null {
    if (this.items.length === 0) return null;
    let best: number | null = null;
    const pMinX = px - radius;
    const pMaxX = px + radius;
    const pMinZ = pz - radius;
    const pMaxZ = pz + radius;

    for (const inv of this.items) {
      if (ignoreInventionId && inv.id === ignoreInventionId) continue;
      for (const box of inv.colliders) {
        if (
          pMaxX > box.minX &&
          pMinX < box.maxX &&
          pMaxZ > box.minZ &&
          pMinZ < box.maxZ &&
          box.maxY >= minY &&
          box.maxY <= maxY + 0.5
        ) {
          if (best === null || box.maxY > best) {
            best = box.maxY;
          }
        }
      }
    }
    return best;
  }

  public getRaycastTargets(): THREE.Object3D[] {
    return this.root.children;
  }

  public removeById(id: string): ActiveInvention | null {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return null;
    const [removed] = this.items.splice(idx, 1);
    this.disposeInvention(removed);
    return removed;
  }

  public update(dt: number, elapsed: number, ridingInventionId?: string | null) {
    for (const inv of this.items) {
      const beingRidden = ridingInventionId === inv.id;
      for (const anim of inv.animatedParts) {
        if (anim.spinX && !beingRidden) {
          anim.mesh.rotation.x += anim.spinX * dt;
        }
        if (anim.spinY && (!beingRidden || inv.vehicleType === 'helicopter')) {
          anim.mesh.rotation.y += anim.spinY * dt;
        }
        if (anim.spinZ && (!beingRidden || inv.vehicleType === 'plane')) {
          anim.mesh.rotation.z += anim.spinZ * dt;
        }
        if (anim.bobY && !beingRidden) {
          anim.mesh.position.y = anim.baseY + Math.sin(elapsed * 2.4) * anim.bobY;
        }
      }
      if (inv.machineActive && inv.machineKind === 'radar' && inv.turretHeadPivot) {
        inv.turretHeadPivot.rotation.y += 1.65 * dt;
      } else if (inv.machineActive && inv.machineKind === 'turret' && inv.turretHeadPivot && !inv.turretTarget && inv.turretMode !== 'hold') {
        inv.turretHeadPivot.rotation.y += 0.55 * dt;
      }
      if (inv.machineActive && inv.machineParts.length > 0) {
        for (const mp of inv.machineParts) {
          if (inv.turretHeadPivot && mp.mesh.parent === inv.turretHeadPivot) continue;
          if (mp.spinX) mp.mesh.rotation.x += mp.spinX * dt;
          if (mp.spinY) mp.mesh.rotation.y += mp.spinY * dt;
          if (mp.spinZ) mp.mesh.rotation.z += mp.spinZ * dt;
          if (mp.bobY) {
            mp.mesh.position.y = mp.baseY + Math.sin(elapsed * 2.8) * mp.bobY;
            if (mp.boundIndex !== undefined && inv.partBounds[mp.boundIndex]) {
              inv.partBounds[mp.boundIndex].cy = mp.mesh.position.y;
            }
          }
        }
        if (inv.machineKind === 'elevator') {
          this.rebuildColliders(inv);
        }
      }
    }
  }

  public getSummary(): string {
    if (this.items.length === 0) return '';
    return this.items
      .slice(-10)
      .map((i) => {
        const tag =
          i.vehicleType !== 'none'
            ? `[${i.vehicleType}]`
            : i.machineKind !== 'none'
            ? `[${i.machineKind}:${i.machineActive ? 'ON' : 'OFF'}]`
            : i.deviceKind !== 'none'
            ? `[${i.deviceKind}]`
            : '';
        return `${i.name}${tag}@(${i.x},${i.y},${i.z})`;
      })
      .join(', ');
  }

  public exportAll(): Array<{
    name: string;
    x: number;
    z: number;
    yawDeg?: number;
    vehicleType?: InventionVehicleType;
    deviceKind?: InventionDeviceKind;
    machineKind?: InventionMachineKind;
    machineActive?: boolean;
    primaryColor?: string;
    screenText?: string;
    parts: InventionPart[];
  }> {
    return this.items.map((item) => ({
      name: item.name,
      x: item.x,
      z: item.z,
      yawDeg: item.yawDeg,
      ...(item.vehicleType !== 'none' ? { vehicleType: item.vehicleType } : {}),
      ...(item.deviceKind !== 'none' ? { deviceKind: item.deviceKind } : {}),
      ...(item.machineKind !== 'none' ? { machineKind: item.machineKind } : {}),
      ...(item.machineKind !== 'none' ? { machineActive: item.machineActive } : {}),
      ...(item.primaryColor ? { primaryColor: item.primaryColor } : {}),
      ...(item.screenText ? { screenText: item.screenText } : {}),
      parts: item.parts.map((p) => ({ ...p })),
    }));
  }

  public importAll(
    list: Array<{
      name: string;
      x: number;
      z: number;
      yawDeg?: number;
      vehicleType?: InventionVehicleType;
      deviceKind?: InventionDeviceKind;
      machineKind?: InventionMachineKind;
      machineActive?: boolean;
      primaryColor?: string;
      screenText?: string;
      parts: InventionPart[];
    }>,
    world: VoxelWorld
  ) {
    this.clearAll();
    for (const item of list) {
      if (!item || !Array.isArray(item.parts)) continue;
      this.spawnInvention(item, world);
    }
  }

  private disposeInvention(inv: ActiveInvention) {
    this.root.remove(inv.group);
    if (inv.screenHandle) {
      inv.screenHandle.texture.dispose();
    }
    inv.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (m.userData.ownsGeometry) {
          m.geometry?.dispose();
        }
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
  }

  public clearAll() {
    while (this.items.length > 0) {
      const inv = this.items.pop();
      if (inv) this.disposeInvention(inv);
    }
  }

  public dispose() {
    this.clearAll();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedGeos.clear();
    this.grainTexture?.dispose();
    this.grainTexture = null;
  }
}
