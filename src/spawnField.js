import * as THREE from 'three';
import { BASE_PLANET_RADIUS, BASE_SHIP_STATS, CRAZY_ISLANDS, syncStorageToServer } from './config.js';
import {
  BASE_BOARD_HALF,
  arbitraryTangent,
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';

export const SPAWN_MAP_STORAGE_KEY = 'broadside_spawn_map_v2_crazy';
export const SPAWN_MAP_SAVED_SETTING_KEY = 'broadside_spawn_map_saved_v1';
export const DEFAULT_CRAZY_WORLD_SCALE = 3.1;

export const SPAWN_CATEGORIES = [
  { id: 'obstacles', label: 'Obstacles', icon: '🧱' },
  { id: 'monsters', label: 'Monsters', icon: '🐙' },
  { id: 'ships', label: 'Enemy Ships', icon: '⛵' },
];

export const SPAWN_ENEMY_TYPES = {
  // ---- Obstacles ----
  reef: {
    id: 'reef',
    category: 'obstacles',
    isObstacle: true,
    label: 'Reef Pillars',
    short: 'Reefs',
    icon: '🪨',
    color: '#94a3b8',
    enableKey: null,
    minSpace: 12,
    maxSpace: 22,
    defaultMaxActive: 6,
    defaultDensity: 2.4,
    defaultRadius: 42,
    defaultRespawnSec: 0,
    isSingleMarked: false,
    isPassing: false,
  },
  spikeWall: {
    id: 'spikeWall',
    category: 'obstacles',
    isObstacle: true,
    label: 'Spike Walls',
    short: 'Spikes',
    icon: '🚧',
    color: '#ef4444',
    enableKey: null,
    minSpace: 10,
    maxSpace: 18,
    defaultMaxActive: 4,
    defaultDensity: 2.6,
    defaultRadius: 34,
    defaultRespawnSec: 0,
    isSingleMarked: false,
    isPassing: false,
  },
  mortarFort: {
    id: 'mortarFort',
    category: 'obstacles',
    isObstacle: true,
    label: 'Mortar Fort',
    short: 'Fort',
    icon: '🏰',
    color: '#f97316',
    enableKey: null,
    minSpace: 16,
    maxSpace: 26,
    defaultMaxActive: 1,
    defaultDensity: 0.8,
    defaultRadius: 26,
    defaultRespawnSec: 0,
    isSingleMarked: true,
    isPassing: false,
  },
  volcano: {
    id: 'volcano',
    category: 'obstacles',
    isObstacle: true,
    label: 'Volcano',
    short: 'Volc',
    icon: '🌋',
    color: '#ef4444',
    enableKey: null,
    minSpace: 24,
    maxSpace: 36,
    defaultMaxActive: 3,
    defaultDensity: 1.2,
    defaultRadius: 42,
    defaultRespawnSec: 0,
    isSingleMarked: false,
    isPassing: false,
  },

  // ---- Monsters ----
  smallBombFish: {
    id: 'smallBombFish',
    category: 'monsters',
    isObstacle: false,
    label: 'Small Bomb',
    short: 'S-Bomb',
    icon: '💣',
    color: '#f87171',
    enableKey: 'enableSmallBombFish',
    minSpace: 6.5,
    maxSpace: 14,
    defaultMaxActive: 8,
    defaultDensity: 2.2,
    defaultRadius: 48,
    defaultRespawnSec: 2.5,
    defaultBatchMin: 2,
    defaultBatchMax: 4,
    isSingleMarked: false,
    isPassing: false,
  },
  largeBombFish: {
    id: 'largeBombFish',
    category: 'monsters',
    isObstacle: false,
    label: 'Large Bomb',
    short: 'L-Bomb',
    icon: '💥',
    color: '#e11d48',
    enableKey: 'enableLargeBombFish',
    minSpace: 8.5,
    maxSpace: 17,
    defaultMaxActive: 5,
    defaultDensity: 1.4,
    defaultRadius: 46,
    defaultRespawnSec: 3.0,
    defaultBatchMin: 1,
    defaultBatchMax: 2,
    isSingleMarked: false,
    isPassing: false,
  },
  octopus: {
    id: 'octopus',
    category: 'monsters',
    isObstacle: false,
    label: 'Octopus',
    short: 'Octo',
    icon: '🐙',
    color: '#c084fc',
    enableKey: 'enableOctopus',
    minSpace: 14,
    maxSpace: 25,
    defaultMaxActive: 3,
    defaultDensity: 0.85,
    defaultRadius: 58,
    defaultRespawnSec: 4.0,
    defaultBatchMin: 1,
    defaultBatchMax: 1,
    isSingleMarked: false,
    isPassing: false,
  },
  fishSchool: {
    id: 'fishSchool',
    category: 'monsters',
    isObstacle: false,
    label: 'Fish School',
    short: 'School',
    icon: '🐟',
    color: '#38bdf8',
    enableKey: 'enableFishSchools',
    minSpace: 14,
    maxSpace: 24,
    defaultMaxActive: 2,
    defaultDensity: 0.75,
    defaultRadius: 54,
    defaultRespawnSec: 2.0,
    defaultBatchMin: 1,
    defaultBatchMax: 1,
    isSingleMarked: false,
    isPassing: true,
  },
  electricEel: {
    id: 'electricEel',
    category: 'monsters',
    isObstacle: false,
    label: 'Electric Eel',
    short: 'Eel',
    icon: '⚡',
    color: '#22d3ee',
    enableKey: 'enableElectricEel',
    minSpace: 22,
    maxSpace: 34,
    defaultMaxActive: 4,
    defaultDensity: 1.2,
    defaultRadius: 62,
    defaultRespawnSec: 3.0,
    defaultBatchMin: 1,
    defaultBatchMax: 2,
    isSingleMarked: false,
    isPassing: false,
  },
  sawShark: {
    id: 'sawShark',
    category: 'monsters',
    isObstacle: false,
    label: 'Saw Shark',
    short: 'Shark',
    icon: '🦈',
    color: '#f97316',
    enableKey: 'enableSawShark',
    minSpace: 10,
    maxSpace: 20,
    defaultMaxActive: 6,
    defaultDensity: 1.6,
    defaultRadius: 58,
    defaultRespawnSec: 2.5,
    defaultBatchMin: 2,
    defaultBatchMax: 4,
    isSingleMarked: false,
    isPassing: false,
  },

  // ---- Enemy Ships ----
  pirate: {
    id: 'pirate',
    category: 'ships',
    isObstacle: false,
    label: 'Pirate Ship',
    short: 'Pirate',
    icon: '⛵',
    color: '#fb923c',
    enableKey: 'enableEnemyShips',
    minSpace: 9,
    maxSpace: 19,
    defaultMaxActive: 6,
    defaultDensity: 1.5,
    defaultRadius: 56,
    defaultRespawnSec: 3.0,
    defaultBatchMin: 1,
    defaultBatchMax: 2,
    isSingleMarked: false,
    isPassing: false,
  },
  ironclad: {
    id: 'ironclad',
    category: 'ships',
    isObstacle: false,
    label: 'Ironclad',
    short: 'Ironclad',
    icon: '🛡',
    color: '#f59e0b',
    enableKey: 'enableEnemyShips',
    minSpace: 16,
    maxSpace: 28,
    defaultMaxActive: 1,
    defaultDensity: 0.45,
    defaultRadius: 52,
    defaultRespawnSec: 4.5,
    defaultBatchMin: 1,
    defaultBatchMax: 1,
    isSingleMarked: true,
    isPassing: false,
  },
};

export const SPAWN_ENEMY_TYPE_LIST = Object.values(SPAWN_ENEMY_TYPES);

function normTuple(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [
    Number((x / len).toFixed(4)),
    Number((y / len).toFixed(4)),
    Number((z / len).toFixed(4)),
  ];
}

// ---- Speed- & Map-Size-Aware Procedural Ocean Generator ----

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function _procSphereIslandHarborDir(isl, idx, R) {
  const pierAngle = idx * 1.45;
  const offsetDist = (isl.radius || 12) + 8.7;
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), isl.dir);
  const pierDir = new THREE.Vector3(Math.sin(pierAngle), 0, Math.cos(pierAngle))
    .applyQuaternion(quat)
    .normalize();
  const theta = offsetDist / Math.max(10, R);
  return isl.dir
    .clone()
    .multiplyScalar(Math.cos(theta))
    .addScaledVector(pierDir, Math.sin(theta))
    .normalize();
}

function _procBoardIslandHarborPos(isl, idx, B) {
  const [fx, fz] = isl.boardFrac || [0, 0];
  const pierAngle = idx * 1.45;
  const offsetDist = (isl.radius || 12) + 8.7;
  return {
    x: fx * B + Math.sin(pierAngle) * offsetDist,
    z: fz * B + Math.cos(pierAngle) * offsetDist,
  };
}

/**
 * Compute physical encounter metrics from live shipSpeed and map dimensions (worldScale / topology).
 */
export function computeProceduralMetrics({
  shipSpeed = BASE_SHIP_STATS.shipSpeed || 9.6,
  worldScale = BASE_SHIP_STATS.worldScale || DEFAULT_CRAZY_WORLD_SCALE,
  boardMode = isBoardMode(),
  islands = CRAZY_ISLANDS,
  defaultWorldScale = DEFAULT_CRAZY_WORLD_SCALE,
} = {}) {
  const islandList = Array.isArray(islands) && islands.length > 0 ? islands : CRAZY_ISLANDS;
  const vBase = clampNum(Number(shipSpeed) || 9.6, 3.5, 40);
  const vEff = vBase * 1.18; // cruising + periodic boost cadence
  const speedFactor = vBase / 9.6;

  const refScale = Math.max(0.5, Number(defaultWorldScale) || DEFAULT_CRAZY_WORLD_SCALE);
  const wScale = clampNum(Number(worldScale) || refScale, 0.55, 12.0);
  const scaleRatio = wScale / refScale;
  const planetR = BASE_PLANET_RADIUS * wScale;
  const boardHalf = BASE_BOARD_HALF * wScale;

  let islandFootprintArea = 0;
  for (const isl of islandList) {
    const rExcl = (isl.radius || 12) + 12;
    islandFootprintArea += Math.PI * rExcl * rExcl;
  }

  const sphereArea = 4 * Math.PI * planetR * planetR;
  const boardArea = (2 * boardHalf) * (2 * boardHalf);
  const sphereOceanArea = Math.max(24000, sphereArea - islandFootprintArea);
  const boardOceanArea = Math.max(16000, boardArea - islandFootprintArea);
  const activeOceanArea = boardMode ? boardOceanArea : sphereOceanArea;

  // Treat sparse 1-island oceans as at least 6 navigation sectors so channel width stays reasonable
  const effectiveSectors = Math.max(6, islandList.length);
  const chanSphere = Math.sqrt(sphereArea / effectiveSectors);
  const chanBoard = Math.sqrt(boardArea / effectiveSectors);
  const activeChan = boardMode ? chanBoard : chanSphere;

  // Encounter dwell time ~7.4s through a cluster chord (1.55 * R), blended with channel width
  const rFromSpeed = (vEff * 7.4) / 1.55;
  const rFromMap = activeChan * 0.44;
  const baseWorldRadius = clampNum(
    0.45 * rFromSpeed + 0.55 * rFromMap,
    26,
    Math.min(108, activeChan * 0.58)
  );
  const baseStoredRadius = clampNum(baseWorldRadius / Math.max(0.2, scaleRatio), 24, 118);

  const clusterFootprint = Math.PI * baseWorldRadius * baseWorldRadius;
  const enemyClusterCount = clampNum(
    Math.round((activeOceanArea * 1.06) / Math.max(1500, clusterFootprint)),
    12,
    28
  );
  const obstacleClusterCount = clampNum(Math.round(enemyClusterCount * 0.42), 5, 12);

  return {
    shipSpeed: vBase,
    vEff,
    speedFactor,
    worldScale: wScale,
    scaleRatio,
    boardMode: Boolean(boardMode),
    planetR,
    boardHalf,
    sphereOceanArea,
    boardOceanArea,
    activeOceanArea,
    activeChan,
    baseWorldRadius,
    baseStoredRadius,
    enemyClusterCount,
    obstacleClusterCount,
    totalClusters: enemyClusterCount + obstacleClusterCount,
  };
}

const PROC_ARCHETYPES = {
  // Warm-up skirmish zones near starting Harbor Port
  near: [
    { enemyType: 'smallBombFish', names: ['Bomb Fish Shoal', 'Spark Reef', 'Mine Shallows'], rMult: 0.94, desired: 8, maxActive: 11, falloff: 'gaussian', power: 1.85, batchMin: 2, batchMax: 4, burst: 3.0, respawn: 15, hp: 0.96, spd: 1.0, dmg: 0.95, aggro: 52, bonus: 0 },
    { enemyType: 'pirate', names: ['Raider Cove', 'Cutlass Channel', 'Skirmish Strait'], rMult: 1.06, desired: 5, maxActive: 8, falloff: 'gaussian', power: 1.85, batchMin: 1, batchMax: 2, burst: 3.4, respawn: 17, hp: 0.98, spd: 1.02, dmg: 0.96, aggro: 56, bonus: 1 },
    { enemyType: 'fishSchool', names: ['Silverfin Drift', 'Darting Current', 'Swordfish Run'], rMult: 1.08, desired: 2, maxActive: 3, falloff: 'linear', power: 1.1, batchMin: 1, batchMax: 1, burst: 3.8, respawn: 13, hp: 1.0, spd: 1.04, dmg: 1.0, aggro: 58, bonus: 0 },
  ],
  // Mid-archipelago shipping-lane gauntlets
  mid: [
    { enemyType: 'pirate', names: ['Corsair Blockade', 'Cutthroat Reach', 'Broadside Alley', 'Privateer Crossing'], rMult: 1.08, desired: 6, maxActive: 9, falloff: 'gaussian', power: 1.85, batchMin: 2, batchMax: 3, burst: 3.3, respawn: 16, hp: 1.08, spd: 1.06, dmg: 1.04, aggro: 60, bonus: 1 },
    { enemyType: 'smallBombFish', names: ['Powder Keg Reef', 'Detonator Drift', 'Spiny Minefield'], rMult: 0.95, desired: 9, maxActive: 12, falloff: 'gaussian', power: 1.8, batchMin: 2, batchMax: 4, burst: 2.8, respawn: 14, hp: 1.02, spd: 1.06, dmg: 1.04, aggro: 54, bonus: 0 },
    { enemyType: 'largeBombFish', names: ['Crimson Minefield', 'Volcanic Shallows', 'Blaster Basin'], rMult: 0.88, desired: 5, maxActive: 8, falloff: 'gaussian', power: 2.0, batchMin: 1, batchMax: 2, burst: 3.4, respawn: 18, hp: 1.05, spd: 1.05, dmg: 1.08, aggro: 52, bonus: 2 },
    { enemyType: 'electricEel', names: ['Storm Eel Strait', 'Volt Surge Shoals', 'Lightning Trench', 'Arc Current'], rMult: 1.04, desired: 4, maxActive: 6, falloff: 'gaussian', power: 1.75, batchMin: 1, batchMax: 2, burst: 4.5, respawn: 19, hp: 1.05, spd: 1.05, dmg: 1.05, aggro: 58, bonus: 2 },
    { enemyType: 'sawShark', names: ['Sawtooth Ambush', 'Bladefin Pack', 'Ironjaw Shoals', 'Torpedo Trench'], rMult: 0.96, desired: 5, maxActive: 8, falloff: 'gaussian', power: 1.85, batchMin: 2, batchMax: 4, burst: 4.2, respawn: 18, hp: 1.0, spd: 1.02, dmg: 1.05, aggro: 56, bonus: 2 },
    { enemyType: 'octopus', names: ['Kraken Trench', 'Tentacle Basin', 'Inkwell Depths'], rMult: 1.08, desired: 3, maxActive: 4, falloff: 'smoothstep', power: 1.4, batchMin: 1, batchMax: 2, burst: 4.4, respawn: 22, hp: 1.08, spd: 1.04, dmg: 1.05, aggro: 56, bonus: 3 },
    { enemyType: 'fishSchool', names: ['Riptide School', 'Maelstrom Current', 'Needlefish Run'], rMult: 1.1, desired: 2, maxActive: 3, falloff: 'linear', power: 1.1, batchMin: 1, batchMax: 1, burst: 3.6, respawn: 12, hp: 1.0, spd: 1.08, dmg: 1.05, aggro: 62, bonus: 0 },
  ],
  // Outer Long-Haul high-risk waters
  outer: [
    { enemyType: 'ironclad', names: ['Ironclad Bastion', 'Dreadnought Crossing', 'Armada Sentinel', 'Steel Armada Gate'], rMult: 1.0, desired: 1, maxActive: 1, falloff: 'smoothstep', power: 1.35, batchMin: 1, batchMax: 1, burst: 4.0, respawn: 26, hp: 1.18, spd: 1.06, dmg: 1.12, aggro: 68, bonus: 6 },
    { enemyType: 'pirate', names: ['Blackflag Armada', 'Skull & Sail Gauntlet', 'Marauder Sea'], rMult: 1.1, desired: 7, maxActive: 10, falloff: 'gaussian', power: 1.8, batchMin: 2, batchMax: 3, burst: 3.0, respawn: 15, hp: 1.18, spd: 1.1, dmg: 1.12, aggro: 64, bonus: 2 },
    { enemyType: 'electricEel', names: ['Thunderhead Abyss', 'Tempest Eel Swarm', 'Static Maelstrom'], rMult: 1.05, desired: 5, maxActive: 7, falloff: 'gaussian', power: 1.7, batchMin: 1, batchMax: 2, burst: 4.1, respawn: 18, hp: 1.15, spd: 1.1, dmg: 1.12, aggro: 62, bonus: 3 },
    { enemyType: 'sawShark', names: ['Dread Saw Pack', 'Abyssal Grinder Swarm', 'Steeljaw Gauntlet'], rMult: 0.98, desired: 6, maxActive: 9, falloff: 'gaussian', power: 1.8, batchMin: 3, batchMax: 4, burst: 3.8, respawn: 17, hp: 1.12, spd: 1.08, dmg: 1.12, aggro: 60, bonus: 3 },
    { enemyType: 'octopus', names: ['Abyssal Whirlpool', 'Leviathan Pit', 'Sunken Maw'], rMult: 1.08, desired: 3, maxActive: 5, falloff: 'smoothstep', power: 1.35, batchMin: 1, batchMax: 2, burst: 4.2, respawn: 20, hp: 1.18, spd: 1.08, dmg: 1.12, aggro: 58, bonus: 4 },
    { enemyType: 'largeBombFish', names: ['Hellfire Minefield', 'Deep Sea Mines', 'Brimstone Drift'], rMult: 0.92, desired: 6, maxActive: 9, falloff: 'gaussian', power: 1.95, batchMin: 1, batchMax: 3, burst: 3.1, respawn: 16, hp: 1.12, spd: 1.08, dmg: 1.15, aggro: 56, bonus: 2 },
  ],
  obstacles: [
    { enemyType: 'reef', names: ['Razor Reefs', 'Jagged Shoals', 'Shipwreck Rocks', 'Shatter Pillars', 'Fang Atoll'], rMult: 0.62, desired: 5, maxActive: 7, falloff: 'gaussian', power: 1.8 },
    { enemyType: 'spikeWall', names: ['Switch Spike Gate', 'Bastion Gate', 'Harbor Lock'], rMult: 0.48, desired: 3, maxActive: 4, falloff: 'gaussian', power: 2.0, spikeConfig: { rotateMode: 'switch', spikeScale: 1.0, minDistMult: 1.15, rotateSpeed: 1.1, intervalSec: 3.5, intervalAngleDeg: 90 } },
    { enemyType: 'spikeWall', names: ['Clockwork Spikes', 'Tidal Barrier', 'Gear Channel'], rMult: 0.48, desired: 3, maxActive: 4, falloff: 'gaussian', power: 2.0, spikeConfig: { rotateMode: 'interval', spikeScale: 1.05, minDistMult: 1.15, rotateSpeed: 1.1, intervalSec: 3.2, intervalAngleDeg: 90 } },
    { enemyType: 'spikeWall', names: ['Whirlwind Blades', 'Spinning Gauntlet'], rMult: 0.46, desired: 3, maxActive: 4, falloff: 'gaussian', power: 2.0, spikeConfig: { rotateMode: 'constant', spikeScale: 1.0, minDistMult: 1.15, rotateSpeed: 0.85, intervalSec: 3.5, intervalAngleDeg: 90 } },
    { enemyType: 'mortarFort', names: ['Channel Mortar Fort', 'Crossfire Bastion', 'Artillery Outpost', 'Watchtower Battery'], rMult: 0.36, desired: 1, maxActive: 1, falloff: 'gaussian', power: 2.0, aggro: 68 },
    { enemyType: 'volcano', names: ['Cinder Peak', 'Ember Caldera', 'Magma Cone', 'Brimstone Atoll'], rMult: 0.38, desired: 1, maxActive: 1, falloff: 'gaussian', power: 2.0, volcanoConfig: { scale: 1.0, minDistMult: 1.5, stoneCountMin: 3, stoneCountMax: 7, eruptInterval: 6.5, maxRange: 46 } },
  ],
};

function _buildSphereCandidates(planetR, rng, islands = CRAZY_ISLANDS) {
  const islandList = Array.isArray(islands) && islands.length > 0 ? islands : CRAZY_ISLANDS;
  const harbors = islandList.map((isl, idx) => _procSphereIslandHarborDir(isl, idx, planetR));
  const isClear = (dir) => {
    for (let i = 0; i < islandList.length; i++) {
      const isl = islandList[i];
      const dIsl = Math.acos(clampNum(dir.dot(isl.dir), -1, 1)) * planetR;
      if (dIsl < (isl.radius || 12) + 17) return false;
      const dHarb = Math.acos(clampNum(dir.dot(harbors[i]), -1, 1)) * planetR;
      if (dHarb < 16) return false;
    }
    return true;
  };

  const candidates = [];
  const originDir = islandList[0].dir;
  const maxArc = Math.PI * planetR;

  // 1. Shipping-lane midpoints between neighboring islands
  const seenPairs = new Set();
  for (let i = 0; i < islandList.length; i++) {
    const neigh = [];
    for (let j = 0; j < islandList.length; j++) {
      if (i === j) continue;
      const d = Math.acos(clampNum(islandList[i].dir.dot(islandList[j].dir), -1, 1)) * planetR;
      neigh.push({ j, d });
    }
    neigh.sort((a, b) => a.d - b.d);
    for (const n of neigh.slice(0, 4)) {
      const a = Math.min(i, n.j);
      const b = Math.max(i, n.j);
      const key = `${a}_${b}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      const mid = islandList[a].dir.clone().add(islandList[b].dir);
      if (mid.lengthSq() < 1e-4) continue;
      mid.normalize();
      // Gentle random lateral jitter in pure sphere tangent plane so re-rolls vary cleanly
      const refAxis = Math.abs(mid.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const t1 = new THREE.Vector3().crossVectors(refAxis, mid).normalize();
      const t2 = new THREE.Vector3().crossVectors(mid, t1).normalize();
      const jAmt = (rng() - 0.5) * 0.09;
      const jAmt2 = (rng() - 0.5) * 0.09;
      mid.addScaledVector(t1, jAmt).addScaledVector(t2, jAmt2).normalize();
      if (!isClear(mid)) continue;
      const uFar = clampNum((Math.acos(clampNum(mid.dot(originDir), -1, 1)) * planetR) / maxArc, 0, 1);
      candidates.push({ dir: mid, uFar, isLane: true });
    }
  }

  // 2. Open-sea Fibonacci sphere supplement
  const fibN = 128;
  const yawOff = rng() * Math.PI * 2;
  for (let i = 0; i < fibN; i++) {
    const y = 1 - ((i + 0.5) / fibN) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.399963229728653 + yawOff;
    const dir = new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r).normalize();
    if (!isClear(dir)) continue;
    const uFar = clampNum((Math.acos(clampNum(dir.dot(originDir), -1, 1)) * planetR) / maxArc, 0, 1);
    candidates.push({ dir, uFar, isLane: false });
  }

  return candidates;
}

function _buildBoardCandidates(boardHalf, rng, islands = CRAZY_ISLANDS) {
  const islandList = Array.isArray(islands) && islands.length > 0 ? islands : CRAZY_ISLANDS;
  const harbors = islandList.map((isl, idx) => _procBoardIslandHarborPos(isl, idx, boardHalf));
  const bx = -boardHalf + 7.5;
  const bz = -boardHalf + 7.5;
  const isClear = (fx, fz) => {
    if (Math.abs(fx) > 0.82 || Math.abs(fz) > 0.82) return false;
    const x = fx * boardHalf;
    const z = fz * boardHalf;
    if (Math.hypot(x - bx, z - bz) < 24) return false;
    for (let i = 0; i < islandList.length; i++) {
      const isl = islandList[i];
      const [ix, iz] = isl.boardFrac || [0, 0];
      if (Math.hypot(x - ix * boardHalf, z - iz * boardHalf) < (isl.radius || 12) + 15) return false;
      if (Math.hypot(x - harbors[i].x, z - harbors[i].z) < 14) return false;
    }
    return true;
  };

  const candidates = [];
  const [ox, oz] = islandList[0].boardFrac || [-0.66, -0.62];
  const maxSpan = boardHalf * 2.1;

  // 1. Shipping-lane midpoints between neighboring board islands
  const seenPairs = new Set();
  for (let i = 0; i < islandList.length; i++) {
    const [ix, iz] = islandList[i].boardFrac || [0, 0];
    const neigh = [];
    for (let j = 0; j < islandList.length; j++) {
      if (i === j) continue;
      const [jx, jz] = islandList[j].boardFrac || [0, 0];
      neigh.push({ j, d: Math.hypot(ix - jx, iz - jz) });
    }
    neigh.sort((a, b) => a.d - b.d);
    for (const n of neigh.slice(0, 4)) {
      const a = Math.min(i, n.j);
      const b = Math.max(i, n.j);
      const key = `${a}_${b}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      const [ax, az] = islandList[a].boardFrac || [0, 0];
      const [bx2, bz2] = islandList[b].boardFrac || [0, 0];
      const fx = clampNum((ax + bx2) * 0.5 + (rng() - 0.5) * 0.08, -0.8, 0.8);
      const fz = clampNum((az + bz2) * 0.5 + (rng() - 0.5) * 0.08, -0.8, 0.8);
      if (!isClear(fx, fz)) continue;
      const uFar = clampNum(Math.hypot((fx - ox) * boardHalf, (fz - oz) * boardHalf) / maxSpan, 0, 1);
      candidates.push({ boardFrac: [Number(fx.toFixed(3)), Number(fz.toFixed(3))], uFar, isLane: true });
    }
  }

  // 2. Open-water jittered grid supplement
  const gridN = 11;
  for (let gx = 0; gx < gridN; gx++) {
    for (let gz = 0; gz < gridN; gz++) {
      const fx = -0.78 + ((gx + 0.25 + rng() * 0.5) / gridN) * 1.56;
      const fz = -0.78 + ((gz + 0.25 + rng() * 0.5) / gridN) * 1.56;
      if (!isClear(fx, fz)) continue;
      const uFar = clampNum(Math.hypot((fx - ox) * boardHalf, (fz - oz) * boardHalf) / maxSpan, 0, 1);
      candidates.push({ boardFrac: [Number(fx.toFixed(3)), Number(fz.toFixed(3))], uFar, isLane: false });
    }
  }

  return candidates;
}

function _pickWellSpacedPoint(candidates, chosen, distFn, bandMin, bandMax, preferLane, rng) {
  let pool = candidates.filter((c) => c.uFar >= bandMin && c.uFar <= bandMax);
  if (pool.length === 0) pool = candidates;
  if (pool.length === 0) return null;

  let best = null;
  let bestScore = -Infinity;
  for (const cand of pool) {
    let minD = Infinity;
    for (const prev of chosen) {
      const d = distFn(cand, prev);
      if (d < minD) minD = d;
    }
    if (!Number.isFinite(minD)) minD = 1000;
    const laneBonus = preferLane && cand.isLane ? 1.14 : 1.0;
    const score = minD * laneBonus * (0.86 + rng() * 0.28);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/**
 * Procedurally populate the entire ocean with a challenging, balanced mix of enemies & obstacles,
 * mathematically scaled to `shipSpeed` and map size (`worldScale`, Sphere & Board topologies).
 */
export function generateProceduralSpawnClusters({
  shipSpeed = BASE_SHIP_STATS.shipSpeed || 9.6,
  worldScale = BASE_SHIP_STATS.worldScale || DEFAULT_CRAZY_WORLD_SCALE,
  boardMode = isBoardMode(),
  seed = 42077,
  islands = CRAZY_ISLANDS,
  defaultWorldScale = DEFAULT_CRAZY_WORLD_SCALE,
  allowedTypes = null,
} = {}) {
  const rng = mulberry32(seed);
  const m = computeProceduralMetrics({ shipSpeed, worldScale, boardMode, islands, defaultWorldScale });
  const kV = m.speedFactor;
  const allowSet = allowedTypes ? new Set(allowedTypes) : null;
  const filterPool = (pool) => (allowSet ? pool.filter((a) => allowSet.has(a.enemyType)) : pool);

  const sphereCands = _buildSphereCandidates(m.planetR, rng, islands);
  const boardCands = _buildBoardCandidates(m.boardHalf, rng, islands);

  const sphereDist = (a, b) => Math.acos(clampNum(a.dir.dot(b.dir), -1, 1)) * m.planetR;
  const boardDist = (a, b) =>
    Math.hypot((a.boardFrac[0] - b.boardFrac[0]) * m.boardHalf, (a.boardFrac[1] - b.boardFrac[1]) * m.boardHalf);

  const chosenSphereEnemies = [];
  const chosenBoardEnemies = [];
  const clusters = [];
  const usedNames = new Map();
  const nextName = (names) => {
    const base = names[Math.floor(rng() * names.length)];
    const count = (usedNames.get(base) || 0) + 1;
    usedNames.set(base, count);
    return count === 1 ? base : `${base} ${count}`;
  };

  // Build balanced enemy tier schedule: ~20% near skirmish, ~50% mid gauntlets, ~30% outer high-risk
  const nEnemy = m.enemyClusterCount;
  const nNear = Math.max(2, Math.round(nEnemy * 0.2));
  const nOuter = Math.max(3, Math.round(nEnemy * 0.32));
  const nMid = Math.max(4, nEnemy - nNear - nOuter);

  const enemySpecs = [];
  // Guarantee every major threat type appears cleanly across the ocean
  const nearPool = filterPool(PROC_ARCHETYPES.near);
  const midPool = filterPool(PROC_ARCHETYPES.mid);
  const outerPool = filterPool(PROC_ARCHETYPES.outer);
  if (nearPool.length > 0) {
    for (let i = 0; i < nNear; i++) {
      enemySpecs.push({ band: [0.08, 0.34], arch: nearPool[i % nearPool.length], tier: 'near' });
    }
  }
  if (midPool.length > 0) {
    for (let i = 0; i < nMid; i++) {
      enemySpecs.push({ band: [0.26, 0.72], arch: midPool[i % midPool.length], tier: 'mid' });
    }
  }
  if (outerPool.length > 0) {
    for (let i = 0; i < nOuter; i++) {
      enemySpecs.push({ band: [0.60, 1.0], arch: outerPool[i % outerPool.length], tier: 'outer' });
    }
  }

  for (let i = 0; i < enemySpecs.length; i++) {
    const { band, arch, tier } = enemySpecs[i];
    const spPt = _pickWellSpacedPoint(sphereCands, chosenSphereEnemies, sphereDist, band[0], band[1], true, rng);
    const brPt = _pickWellSpacedPoint(boardCands, chosenBoardEnemies, boardDist, band[0], band[1], true, rng);
    if (!spPt && !brPt) continue;
    if (spPt) chosenSphereEnemies.push(spPt);
    if (brPt) chosenBoardEnemies.push(brPt);

    const dirTuple = spPt
      ? normTuple(spPt.dir.x, spPt.dir.y, spPt.dir.z)
      : boardFracToSphereDir(brPt.boardFrac);
    const boardFrac = brPt ? brPt.boardFrac : sphereDirToBoardFrac(dirTuple);

    // Radius scaled by ship speed & map size, jittered slightly for organic feel
    const storedRadius = clampNum(
      Math.round(m.baseStoredRadius * arch.rMult * (0.92 + rng() * 0.16)),
      26,
      118
    );
    const effR = Math.max(12, storedRadius * m.scaleRatio);
    const avgW = getFalloffDiskAverage(arch.falloff, arch.power);
    const areaK = (Math.PI * effR * effR) / 1000;
    const typeDef = SPAWN_ENEMY_TYPES[arch.enemyType] || SPAWN_ENEMY_TYPES.pirate;

    // Invert 2D disk integral so cluster hits its exact challenging target count at this radius!
    const desiredCount = typeDef.isSingleMarked
      ? 1
      : clampNum(Math.round(arch.desired * (0.9 + rng() * 0.2)), 1, arch.maxActive);
    const solvedDensity = typeDef.isSingleMarked
      ? 0.48
      : clampNum(Number((desiredCount / Math.max(0.15, areaK * avgW)).toFixed(2)), 0.4, 6.2);

    // Speed-aware aggro, burst cadence, respawn, and slight enemy speed compensation
    const aggroRange = clampNum(Math.round(arch.aggro * Math.pow(kV, 0.52)), 38, 92);
    const speedMult = clampNum(Number((arch.spd * (0.86 + 0.14 * kV)).toFixed(2)), 0.85, 1.5);
    const burstDelaySec = clampNum(Number((arch.burst / Math.pow(kV, 0.38)).toFixed(1)), 1.4, 6.5);
    const respawnSec = clampNum(Number(((arch.respawn / 6) / Math.pow(kV, 0.28)).toFixed(1)), 1.0, 5.0);

    clusters.push(
      cloneCluster({
        id: `proc_${tier}_${arch.enemyType}_${i + 1}`,
        label: nextName(arch.names),
        enemyType: arch.enemyType,
        enabled: true,
        dir: dirTuple,
        boardFrac,
        radius: storedRadius,
        peakDensity: solvedDensity,
        falloff: arch.falloff,
        falloffPower: arch.power,
        maxActive: arch.maxActive,
        spawnBatchMin: arch.batchMin,
        spawnBatchMax: arch.batchMax,
        burstDelaySec,
        leashMult: tier === 'outer' ? 1.85 : 1.72,
        respawnSec,
        stats: {
          hpMult: arch.hp,
          speedMult,
          damageMult: arch.dmg,
          aggroRange,
          timeRewardBonus: arch.bonus,
        },
      })
    );
  }

  // Tactical obstacle clusters placed strictly along shipping-lane choke points
  const chosenSphereObs = [];
  const chosenBoardObs = [];
  const obsPool = filterPool(PROC_ARCHETYPES.obstacles);
  const nObs = obsPool.length > 0 ? m.obstacleClusterCount : 0;

  for (let i = 0; i < nObs; i++) {
    const arch = obsPool[i % obsPool.length];
    const band = i === 0 ? [0.12, 0.42] : [0.18, 0.96];
    const spPt = _pickWellSpacedPoint(sphereCands, chosenSphereObs, sphereDist, band[0], band[1], true, rng);
    const brPt = _pickWellSpacedPoint(boardCands, chosenBoardObs, boardDist, band[0], band[1], true, rng);
    if (!spPt && !brPt) continue;
    if (spPt) chosenSphereObs.push(spPt);
    if (brPt) chosenBoardObs.push(brPt);

    const dirTuple = spPt
      ? normTuple(spPt.dir.x, spPt.dir.y, spPt.dir.z)
      : boardFracToSphereDir(brPt.boardFrac);
    const boardFrac = brPt ? brPt.boardFrac : sphereDirToBoardFrac(dirTuple);

    const storedRadius = clampNum(
      Math.round(m.baseStoredRadius * arch.rMult * (0.94 + rng() * 0.12)),
      20,
      62
    );
    const effR = Math.max(12, storedRadius * m.scaleRatio);
    const avgW = getFalloffDiskAverage(arch.falloff, arch.power);
    const areaK = (Math.PI * effR * effR) / 1000;
    const typeDef = SPAWN_ENEMY_TYPES[arch.enemyType];
    const solvedDensity = typeDef?.isSingleMarked
      ? 0.85
      : clampNum(Number((arch.desired / Math.max(0.12, areaK * avgW)).toFixed(2)), 0.6, 5.5);

    clusters.push(
      cloneCluster({
        id: `proc_obs_${arch.enemyType}_${i + 1}`,
        label: nextName(arch.names),
        enemyType: arch.enemyType,
        enabled: true,
        dir: dirTuple,
        boardFrac,
        radius: storedRadius,
        peakDensity: solvedDensity,
        falloff: arch.falloff,
        falloffPower: arch.power,
        maxActive: arch.maxActive,
        leashMult: 1.5,
        respawnSec: 0,
        stats: {
          hpMult: 1.0,
          speedMult: 1.0,
          damageMult: 1.0,
          aggroRange: arch.aggro || 56,
          timeRewardBonus: 0,
        },
        spikeConfig: arch.spikeConfig || {},
        volcanoConfig: arch.volcanoConfig || {},
      })
    );
  }

  return clusters;
}

// Default Crazy Delivery preset: generated via our speed- & map-size-aware procedural equation
export const DEFAULT_CRAZY_SPAWN_CLUSTERS = [];

// ---- Exact Radial Falloff & 2D Disk Integral Math ----

export function evalFalloffWeight(u, falloff = 'gaussian', power = 2.2) {
  if (u >= 1) return 0;
  if (u <= 0) return 1;
  const p = Math.max(0.25, Number.isFinite(power) ? power : 2.2);
  if (falloff === 'linear') {
    return Math.pow(1 - u, p);
  }
  if (falloff === 'smoothstep') {
    const s = 1 - (3 * u * u - 2 * u * u * u);
    return Math.pow(Math.max(0, s), p);
  }
  // Gaussian: (e^(-p u^2) - e^-p) / (1 - e^-p)
  const ep = Math.exp(-p);
  const denom = 1 - ep;
  if (denom < 1e-6) return 1 - u * u;
  return Math.max(0, (Math.exp(-p * u * u) - ep) / denom);
}

/**
 * Exact 2D disk average radial weight: (1 / (pi R^2)) * int_0^R w(r/R) * 2*pi*r dr = 2 * int_0^1 u * w(u) du.
 */
export function getFalloffDiskAverage(falloff = 'gaussian', power = 2.2) {
  const p = Math.max(0.25, Number.isFinite(power) ? power : 2.2);
  if (falloff === 'linear') {
    return 2 / ((p + 1) * (p + 2));
  }
  if (falloff === 'gaussian') {
    if (p < 1e-3) return 0.5;
    const ep = Math.exp(-p);
    return Math.max(0.01, 1 / p - ep / (1 - ep));
  }
  // Smoothstep: 16-panel Simpson's rule over [0, 1] for f(u) = 2 * u * w(u)
  const n = 16;
  const h = 1 / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const u = i * h;
    const f = 2 * u * evalFalloffWeight(u, 'smoothstep', p);
    const coeff = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += coeff * f;
  }
  return Math.max(0.01, (h / 3) * sum);
}

export function getEffectiveClusterRadius(cluster, defaultWorldScale = DEFAULT_CRAZY_WORLD_SCALE) {
  const ref = Math.max(0.5, Number(defaultWorldScale) || DEFAULT_CRAZY_WORLD_SCALE);
  const scale = (BASE_SHIP_STATS.worldScale || ref) / ref;
  return Math.max(8, (cluster.radius || 48) * scale);
}

export function getClusterMetrics(
  cluster,
  useEffectiveRadius = false,
  difficultyMult = 1.0,
  defaultWorldScale = DEFAULT_CRAZY_WORLD_SCALE
) {
  const typeDef = SPAWN_ENEMY_TYPES[cluster.enemyType] || SPAWN_ENEMY_TYPES.pirate;
  const r = useEffectiveRadius
    ? getEffectiveClusterRadius(cluster, defaultWorldScale)
    : Math.max(8, cluster.radius || 48);
  const area = Math.PI * r * r;
  const avgWeight = getFalloffDiskAverage(cluster.falloff, cluster.falloffPower);
  const diff = typeDef.isObstacle
    ? 1.0
    : Math.max(0.25, Math.min(3.5, Number.isFinite(difficultyMult) ? difficultyMult : 1.0));
  const effDensity = Math.max(0, cluster.peakDensity || 0) * diff;
  const raw = effDensity * (area / 1000) * avgWeight;
  const baseMax = Math.max(1, Math.round(cluster.maxActive || 1));
  const maxActive = typeDef.isSingleMarked
    ? baseMax
    : Math.min(24, Math.max(1, Math.ceil(baseMax * diff)));
  const target = raw <= 0.01 ? 0 : Math.min(maxActive, Math.max(1, Math.round(raw)));
  return { radius: r, area, avgWeight, raw, target, maxActive };
}

export const OCTOPUS_BASE_DIAMETER = 6.4; // 2 * BASE_OCTOPUS_RADIUS (3.2m)

export function getOctopusMinDistMeters(cluster) {
  const mult = Math.max(0.5, Math.min(8.0, Number(cluster?.octopusConfig?.minDistMult ?? 2.0)));
  const scale = Math.max(0.4, Math.min(4.0, Number(BASE_SHIP_STATS.octopusScale) || 1.0));
  return mult * OCTOPUS_BASE_DIAMETER * scale;
}

export function getElectricEelMinDistMeters(cluster) {
  const fallback = Number(BASE_SHIP_STATS.electricEelMinSpacing ?? 22);
  const raw = cluster?.eelConfig?.minDist ?? fallback;
  return Math.max(8, Math.min(60, Number(raw) || 22));
}

export function cloneCluster(c) {
  const typeDef = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
  const dir = Array.isArray(c.dir) && c.dir.length === 3 ? normTuple(c.dir[0], c.dir[1], c.dir[2]) : [0, 1, 0];
  const bf = Array.isArray(c.boardFrac) && c.boardFrac.length === 2
    ? [
        Math.max(-0.88, Math.min(0.88, Number(c.boardFrac[0]) || 0)),
        Math.max(-0.88, Math.min(0.88, Number(c.boardFrac[1]) || 0)),
      ]
    : [0, 0];
  const stats = c.stats || {};
  const sc = c.spikeConfig || {};
  const oc = c.octopusConfig || {};
  const ec = c.eelConfig || {};
  const vc = c.volcanoConfig || {};
  const rotateMode =
    sc.rotateMode === 'interval' || sc.rotateMode === 'constant' ? sc.rotateMode : 'switch';
  return {
    id: String(c.id || `cluster_${Math.random().toString(36).slice(2, 7)}`),
    label: String(c.label || typeDef.label),
    enemyType: typeDef.id,
    enabled: c.enabled !== false,
    dir,
    boardFrac: bf,
    radius: Math.max(10, Math.min(130, Number(c.radius) || typeDef.defaultRadius)),
    peakDensity: Math.max(0, Math.min(10, Number(c.peakDensity ?? typeDef.defaultDensity))),
    falloff: c.falloff === 'smoothstep' || c.falloff === 'linear' ? c.falloff : 'gaussian',
    falloffPower: Math.max(0.5, Math.min(4.5, Number(c.falloffPower ?? 2.2))),
    maxActive: Math.max(1, Math.min(16, Math.round(Number(c.maxActive ?? typeDef.defaultMaxActive)))),
    spawnBatchMin: Math.max(1, Math.min(12, Math.round(Number(c.spawnBatchMin ?? typeDef.defaultBatchMin ?? 1)))),
    spawnBatchMax: Math.max(1, Math.min(12, Math.round(Number(c.spawnBatchMax ?? typeDef.defaultBatchMax ?? 2)))),
    burstDelaySec: Math.max(0.0, Math.min(15.0, Math.round(Number(c.burstDelaySec ?? 3.5) * 10) / 10)),
    leashMult: Math.max(1.0, Math.min(3.0, Number(c.leashMult ?? 1.75))),
    respawnSec: Math.max(0.0, Math.min(5.0, Math.round(Number(c.respawnSec ?? typeDef.defaultRespawnSec) * 10) / 10)),
    stats: {
      hpMult: Math.max(0.3, Math.min(3.0, Number(stats.hpMult ?? 1.0))),
      speedMult: Math.max(0.4, Math.min(2.2, Number(stats.speedMult ?? 1.0))),
      damageMult: Math.max(0.3, Math.min(3.0, Number(stats.damageMult ?? 1.0))),
      aggroRange: Math.max(18, Math.min(95, Math.round(Number(stats.aggroRange ?? 50)))),
      timeRewardBonus: Math.max(0, Math.min(20, Math.round(Number(stats.timeRewardBonus ?? 0)))),
      gemMult: Math.max(0, Math.min(2.5, Number(stats.gemMult ?? 1.0))),
    },
    spikeConfig: {
      rotateMode,
      spikeScale: Math.max(0.4, Math.min(2.2, Number(sc.spikeScale ?? 1.0))),
      minDistMult: Math.max(0.8, Math.min(2.5, Number(sc.minDistMult ?? 1.15))),
      rotateSpeed: Math.max(0.2, Math.min(4.0, Number(sc.rotateSpeed ?? 1.0))),
      intervalSec: Math.max(0.5, Math.min(15.0, Number(sc.intervalSec ?? 3.5))),
      intervalAngleDeg: Math.max(15, Math.min(180, Math.round(Number(sc.intervalAngleDeg ?? 90)))),
    },
    octopusConfig: {
      minDistMult: Math.max(0.5, Math.min(8.0, Number(oc.minDistMult ?? 2.0))),
    },
    eelConfig: {
      minDist: Math.max(8, Math.min(60, Math.round(Number(ec.minDist ?? BASE_SHIP_STATS.electricEelMinSpacing ?? 22)))),
    },
    volcanoConfig: {
      scale: Math.max(0.6, Math.min(2.4, Number(vc.scale ?? 1.0))),
      minDistMult: Math.max(0.8, Math.min(12.0, Number(vc.minDistMult ?? 1.5))),
      stoneCountMin: Math.max(1, Math.min(12, Math.round(Number(vc.stoneCountMin ?? Math.max(2, (vc.stoneCount ?? 5) - 1))))),
      stoneCountMax: Math.max(1, Math.min(12, Math.round(Number(vc.stoneCountMax ?? Math.min(12, (vc.stoneCount ?? 5) + 2))))),
      eruptInterval: Math.max(2.5, Math.min(16.0, Number(vc.eruptInterval ?? 6.5))),
      maxRange: Math.max(20, Math.min(90, Math.round(Number(vc.maxRange ?? 46)))),
    },
  };
}

export function sphereDirToBoardFrac(dirTuple) {
  const [x, y, z] = normTuple(dirTuple[0], dirTuple[1], dirTuple[2]);
  const lon = Math.atan2(x, z); // [-PI, PI]
  const lat = Math.asin(Math.max(-1, Math.min(1, y))); // [-PI/2, PI/2]
  return [
    Math.max(-0.84, Math.min(0.84, (lon / Math.PI) * 0.82)),
    Math.max(-0.84, Math.min(0.84, (-lat / (Math.PI * 0.5)) * 0.82)),
  ];
}

export function boardFracToSphereDir(boardFrac) {
  const fx = Math.max(-0.88, Math.min(0.88, boardFrac[0] || 0));
  const fz = Math.max(-0.88, Math.min(0.88, boardFrac[1] || 0));
  const lon = (fx / 0.85) * Math.PI;
  const lat = -(fz / 0.85) * (Math.PI * 0.45);
  const cosLat = Math.cos(lat);
  return normTuple(Math.sin(lon) * cosLat, Math.sin(lat), Math.cos(lon) * cosLat);
}

// Populate the canonical default Crazy Delivery preset now that helpers are initialized
DEFAULT_CRAZY_SPAWN_CLUSTERS.push(
  ...generateProceduralSpawnClusters({
    shipSpeed: 9.6,
    worldScale: DEFAULT_CRAZY_WORLD_SCALE,
    boardMode: false,
    seed: 42077,
  })
);

const _tmpVec = new THREE.Vector3();
const _tmpTan = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpT1 = new THREE.Vector3();
const _tmpT2 = new THREE.Vector3();
const _tmpIslPos = new THREE.Vector3();

function getIslandPos(isl, out = _tmpIslPos) {
  if (isBoardMode()) {
    const half = getBoardHalfSize();
    const [fx, fz] = isl.boardFrac || [0, 0];
    return out.set(fx * half, 0, fz * half);
  }
  return out.copy(isl.dir).multiplyScalar(getPlanetRadius());
}

export class SpawnFieldManager {
  constructor({
    modeId = 'crazy',
    storageKey = SPAWN_MAP_STORAGE_KEY,
    savedSlotKey = SPAWN_MAP_SAVED_SETTING_KEY,
    defaultWorldScale = DEFAULT_CRAZY_WORLD_SCALE,
    defaultSeed = 42077,
    getIslands = () => CRAZY_ISLANDS,
    allowedTypes = null,
  } = {}) {
    this.modeId = modeId;
    this.storageKey = storageKey;
    this.savedSlotKey = savedSlotKey;
    this.savedSlotsKey = `${savedSlotKey}_slots`;
    this.defaultWorldScale = defaultWorldScale;
    this.defaultSeed = defaultSeed;
    this.getIslands = getIslands;
    this.allowedTypes = allowedTypes ? new Set(allowedTypes) : null;

    this.clusters = [];
    this.runtime = new Map(); // clusterId -> { slots: [], lullUntil: 0 }
    this.difficultyMult = 1.0;
    this._tickAccum = 0;
    this._nextClusterNum = 1;
    this.loadFromStorage();
  }

  /**
   * Switch storage keys, island exclusion set, world scale baseline, and allowed types for a game mode.
   */
  setModeConfig({
    modeId = 'crazy',
    storageKey = null,
    savedSlotKey = null,
    defaultWorldScale = DEFAULT_CRAZY_WORLD_SCALE,
    defaultSeed = 42077,
    getIslands = null,
    allowedTypes = null,
  } = {}) {
    this.modeId = modeId;
    this.storageKey = storageKey || `broadside_spawn_map_v2_${modeId}`;
    this.savedSlotKey = savedSlotKey || `broadside_spawn_map_saved_v1_${modeId}`;
    this.savedSlotsKey = `${this.savedSlotKey}_slots`;
    this.defaultWorldScale = Math.max(0.5, Number(defaultWorldScale) || DEFAULT_CRAZY_WORLD_SCALE);
    this.defaultSeed = defaultSeed;
    if (typeof getIslands === 'function') this.getIslands = getIslands;
    this.allowedTypes = Array.isArray(allowedTypes) ? new Set(allowedTypes) : null;
    this.clearAllEntities();
    this.loadFromStorage();
  }

  _buildDefaultClusters() {
    if (this.modeId === 'crazy' && !this.allowedTypes) {
      return DEFAULT_CRAZY_SPAWN_CLUSTERS.map(cloneCluster);
    }
    return generateProceduralSpawnClusters({
      shipSpeed: BASE_SHIP_STATS.shipSpeed || 9.6,
      worldScale: this.defaultWorldScale,
      defaultWorldScale: this.defaultWorldScale,
      boardMode: isBoardMode(),
      seed: this.defaultSeed,
      islands: this.getIslands(),
      allowedTypes: this.allowedTypes ? Array.from(this.allowedTypes) : null,
    });
  }

  setDifficultyMult(mult, obstacles = null) {
    const next = Math.max(0.25, Math.min(3.5, Number.isFinite(mult) ? mult : 1.0));
    if (Math.abs(next - this.difficultyMult) <= 0.01) return false;
    this.difficultyMult = next;
    this.rebuildAllSlots(obstacles);
    this._tickAccum = 1.0;
    return true;
  }

  loadFromStorage() {
    let loaded = null;
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          loaded = parsed.map(cloneCluster);
        }
      }
    } catch {
      // ignore corrupted storage
    }
    this.clusters = loaded || this._buildDefaultClusters();
    this._nextClusterNum = this.clusters.length + 1;
    this._syncRuntimeKeys();
  }

  saveToStorage() {
    try {
      const serialized = JSON.stringify(this.clusters);
      localStorage.setItem(this.storageKey, serialized);
      syncStorageToServer(this.storageKey, serialized);
    } catch {
      // ignore storage errors
    }
  }

  resetToDefault(obstacles = null) {
    this.clusters = this._buildDefaultClusters();
    this._nextClusterNum = this.clusters.length + 1;
    this.saveToStorage();
    this.rebuildAllSlots(obstacles);
  }

  proceduralPopulate(options = {}, obstacles = null) {
    const opts = {
      shipSpeed: options.shipSpeed ?? BASE_SHIP_STATS.shipSpeed ?? 9.6,
      worldScale: options.worldScale ?? BASE_SHIP_STATS.worldScale ?? this.defaultWorldScale,
      defaultWorldScale: this.defaultWorldScale,
      boardMode: options.boardMode ?? isBoardMode(),
      islands: options.islands ?? this.getIslands(),
      allowedTypes:
        options.allowedTypes ?? (this.allowedTypes ? Array.from(this.allowedTypes) : null),
      seed: options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0),
    };
    const metrics = computeProceduralMetrics(opts);
    this.clusters = generateProceduralSpawnClusters(opts);
    this._nextClusterNum = this.clusters.length + 1;
    this.saveToStorage();
    this.rebuildAllSlots(obstacles);
    return { count: this.clusters.length, metrics, seed: opts.seed };
  }

  exportSettingBundle(extraSettings = null) {
    const settings = extraSettings || {
      crazyUseDifficultyCurve: Boolean(BASE_SHIP_STATS.crazyUseDifficultyCurve),
      enableEnemyShips: BASE_SHIP_STATS.enableEnemyShips !== false,
      enableSmallBombFish: BASE_SHIP_STATS.enableSmallBombFish !== false,
      enableLargeBombFish: BASE_SHIP_STATS.enableLargeBombFish !== false,
      enableFishSchools: BASE_SHIP_STATS.enableFishSchools !== false,
      enableOctopus: BASE_SHIP_STATS.enableOctopus !== false,
      enableElectricEel: BASE_SHIP_STATS.enableElectricEel !== false,
      enableSawShark: BASE_SHIP_STATS.enableSawShark !== false,
    };
    return {
      version: 2,
      modeId: this.modeId,
      savedAt: new Date().toISOString(),
      meta: {
        shipSpeed: Number(BASE_SHIP_STATS.shipSpeed || 9.6),
        worldScale: Number(BASE_SHIP_STATS.worldScale || this.defaultWorldScale),
        topology: isBoardMode() ? 'board' : 'sphere',
      },
      settings,
      clusters: this.clusters.map(cloneCluster),
    };
  }

  _readSlotsMap() {
    try {
      const raw = localStorage.getItem(this.savedSlotsKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      }
      // Migrate legacy single save slot if present
      const legacyRaw = localStorage.getItem(this.savedSlotKey);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        const list = Array.isArray(legacy) ? legacy : legacy?.clusters;
        if (Array.isArray(list) && list.length > 0) {
          const migrated = { 'Quick Save': legacy };
          localStorage.setItem(this.savedSlotsKey, JSON.stringify(migrated));
          return migrated;
        }
      }
    } catch {
      // ignore corrupted storage
    }
    return {};
  }

  _writeSlotsMap(slotsMap) {
    try {
      const serialized = JSON.stringify(slotsMap);
      localStorage.setItem(this.savedSlotsKey, serialized);
      syncStorageToServer(this.savedSlotsKey, serialized);
    } catch {
      // ignore storage errors
    }
  }

  listSavedSlots() {
    const map = this._readSlotsMap();
    const out = [];
    for (const [name, bundle] of Object.entries(map)) {
      const list = Array.isArray(bundle) ? bundle : bundle?.clusters;
      if (!Array.isArray(list) || list.length === 0) continue;
      out.push({
        name,
        count: list.length,
        savedAt: bundle?.savedAt || null,
        meta: bundle?.meta || null,
      });
    }
    out.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    return out;
  }

  saveNamedSlot(rawName, extraSettings = null) {
    const cleanName = String(rawName || '').trim() || `Map ${this.listSavedSlots().length + 1}`;
    const bundle = this.exportSettingBundle(extraSettings);
    const map = this._readSlotsMap();
    map[cleanName] = bundle;
    this._writeSlotsMap(map);
    try {
      localStorage.setItem(this.savedSlotKey, JSON.stringify(bundle));
      localStorage.setItem(this.storageKey, JSON.stringify(this.clusters));
    } catch {
      // ignore storage errors
    }
    return { name: cleanName, count: bundle.clusters.length, savedAt: bundle.savedAt, meta: bundle.meta };
  }

  loadNamedSlot(rawName, obstacles = null) {
    const name = String(rawName || '').trim();
    const map = this._readSlotsMap();
    const bundle = map[name];
    if (!bundle) {
      throw new Error(`Saved map "${name}" not found.`);
    }
    const res = this.importJSON(JSON.stringify(bundle), obstacles);
    return { name, ...res };
  }

  deleteNamedSlot(rawName) {
    const name = String(rawName || '').trim();
    const map = this._readSlotsMap();
    if (!(name in map)) return false;
    delete map[name];
    this._writeSlotsMap(map);
    return true;
  }

  exportNamedSlotJSON(rawName) {
    const name = String(rawName || '').trim();
    const map = this._readSlotsMap();
    const bundle = map[name];
    if (!bundle) throw new Error(`Saved map "${name}" not found.`);
    return JSON.stringify(bundle, null, 2);
  }

  saveSettingToSlot(extraSettings = null) {
    const bundle = this.exportSettingBundle(extraSettings);
    try {
      localStorage.setItem(this.savedSlotKey, JSON.stringify(bundle));
      localStorage.setItem(this.storageKey, JSON.stringify(this.clusters));
    } catch {
      // ignore storage errors
    }
    return { count: bundle.clusters.length, savedAt: bundle.savedAt, meta: bundle.meta };
  }

  getSavedSettingInfo() {
    try {
      const raw = localStorage.getItem(this.savedSlotKey);
      if (!raw) return { exists: false };
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed?.clusters;
      if (!Array.isArray(list) || list.length === 0) return { exists: false };
      return {
        exists: true,
        count: list.length,
        savedAt: parsed?.savedAt || null,
        meta: parsed?.meta || null,
      };
    } catch {
      return { exists: false };
    }
  }

  loadSettingFromSlot(obstacles = null) {
    const raw = localStorage.getItem(this.savedSlotKey);
    if (!raw) {
      throw new Error('No saved map setting found.');
    }
    return this.importJSON(raw, obstacles);
  }

  exportJSON(extraSettings = null) {
    return JSON.stringify(this.exportSettingBundle(extraSettings), null, 2);
  }

  importJSON(rawText, obstacles = null) {
    const parsed = JSON.parse(rawText);
    const arr = Array.isArray(parsed) ? parsed : parsed?.clusters;
    if (!Array.isArray(arr) || arr.length === 0) {
      throw new Error('Expected a non-empty Spawn Map JSON setting or cluster array.');
    }
    this.clusters = arr.map(cloneCluster);
    this._nextClusterNum = this.clusters.length + 1;
    this.saveToStorage();
    this.rebuildAllSlots(obstacles);
    return {
      count: this.clusters.length,
      settings: parsed && !Array.isArray(parsed) && parsed.settings ? parsed.settings : null,
      meta: parsed && !Array.isArray(parsed) && parsed.meta ? parsed.meta : null,
    };
  }

  replaceClustersSnapshot(clustersCopy, obstacles = null) {
    this.clusters = (clustersCopy || []).map(cloneCluster);
    this.saveToStorage();
    this.rebuildAllSlots(obstacles);
  }

  getClusterById(id) {
    return this.clusters.find((c) => c.id === id) || null;
  }

  addCluster(partial = {}, obstacles = null) {
    const typeDef = SPAWN_ENEMY_TYPES[partial.enemyType] || SPAWN_ENEMY_TYPES.pirate;
    const id = `cluster_${Date.now().toString(36)}_${this._nextClusterNum++}`;
    let dir = partial.dir;
    let boardFrac = partial.boardFrac;
    if (!dir && boardFrac) dir = boardFracToSphereDir(boardFrac);
    if (!boardFrac && dir) boardFrac = sphereDirToBoardFrac(dir);
    if (!dir) dir = [0, 1, 0];
    if (!boardFrac) boardFrac = [0, 0];

    const c = cloneCluster({
      id,
      label: partial.label || `${typeDef.label} #${this._nextClusterNum - 1}`,
      enemyType: typeDef.id,
      enabled: true,
      dir,
      boardFrac,
      radius: partial.radius ?? typeDef.defaultRadius,
      peakDensity: partial.peakDensity ?? typeDef.defaultDensity,
      falloff: partial.falloff || 'gaussian',
      falloffPower: partial.falloffPower ?? 2.2,
      maxActive: partial.maxActive ?? typeDef.defaultMaxActive,
      spawnBatchMin: partial.spawnBatchMin ?? typeDef.defaultBatchMin ?? 1,
      spawnBatchMax: partial.spawnBatchMax ?? typeDef.defaultBatchMax ?? 2,
      burstDelaySec: partial.burstDelaySec ?? 3.5,
      leashMult: partial.leashMult ?? 1.75,
      respawnSec: partial.respawnSec ?? typeDef.defaultRespawnSec,
      stats: partial.stats || {},
      spikeConfig: partial.spikeConfig || {},
      octopusConfig: partial.octopusConfig || {},
      volcanoConfig: partial.volcanoConfig || {},
    });
    this.clusters.push(c);
    this.saveToStorage();
    this.rebuildClusterSlots(c, obstacles);
    return c;
  }

  removeCluster(id) {
    const idx = this.clusters.findIndex((c) => c.id === id);
    if (idx < 0) return false;
    this.clusters.splice(idx, 1);
    this.runtime.delete(id);
    this.saveToStorage();
    return true;
  }

  getClusterWorldCenter(cluster, out = new THREE.Vector3()) {
    if (isBoardMode()) {
      const half = getBoardHalfSize();
      return out.set((cluster.boardFrac?.[0] || 0) * half, 0, (cluster.boardFrac?.[1] || 0) * half);
    }
    const R = getPlanetRadius();
    const d = cluster.dir || [0, 1, 0];
    return out.set(d[0], d[1], d[2]).normalize().multiplyScalar(R);
  }

  _syncRuntimeKeys() {
    const validIds = new Set(this.clusters.map((c) => c.id));
    for (const k of this.runtime.keys()) {
      if (!validIds.has(k)) this.runtime.delete(k);
    }
    for (const c of this.clusters) {
      if (!this.runtime.has(c.id)) {
        this.runtime.set(c.id, { slots: [], lullUntil: 0, nextBurstAt: 0 });
      }
    }
  }

  _isPointExcluded(pos, obstacles = null) {
    const board = isBoardMode();
    if (board) {
      const half = getBoardHalfSize();
      const bound = half - 8;
      if (Math.abs(pos.x) > bound || Math.abs(pos.z) > bound) return true;
      // Top-left board corner bastion
      const bx = -half + 7.5;
      const bz = -half + 7.5;
      if (Math.hypot(pos.x - bx, pos.z - bz) < 22) return true;
    }

    // 1. Islands safe zone (radius + 10m) using active mode's island set
    const islands = this.getIslands?.() || CRAZY_ISLANDS;
    for (const isl of islands) {
      const ip = getIslandPos(isl, _tmpIslPos);
      if (worldSurfaceDistance(pos, ip) < (isl.radius || 12) + 10) return true;
    }

    if (!obstacles) return false;

    // 2. Harbor dock zones
    if (obstacles.harbors) {
      for (const h of obstacles.harbors) {
        if (worldSurfaceDistance(pos, h.position) < (h.radius || 7.5) + 8.5) return true;
      }
    }

    // 3. Reefs
    if (obstacles.reefs) {
      for (const r of obstacles.reefs) {
        if (worldSurfaceDistance(pos, r.position) < (r.radius || 3.2) + 6) return true;
      }
    }

    // 4. Rotating spike walls
    if (obstacles.spikeWalls) {
      for (const w of obstacles.spikeWalls) {
        if (worldSurfaceDistance(pos, w.position) < (w.halfLength || 8) + 6) return true;
      }
    }

    // 5. Anchored mortar forts
    if (obstacles.mortarForts) {
      for (const f of obstacles.mortarForts) {
        if (f.alive && worldSurfaceDistance(pos, f.position) < (f.radius || 4) + 8) return true;
      }
    }

    // 6. Erupting volcanoes
    if (obstacles.volcanoes) {
      for (const v of obstacles.volcanoes) {
        if (worldSurfaceDistance(pos, v.position) < (v.radius || 7.2) + 9) return true;
      }
    }

    return false;
  }

  _sampleSlotInCluster(cluster, effectiveRadius, existingSlots, obstacles) {
    const typeDef = SPAWN_ENEMY_TYPES[cluster.enemyType] || SPAWN_ENEMY_TYPES.pirate;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const center = this.getClusterWorldCenter(cluster, _tmpCenter);

    if (!board) {
      _tmpUp.copy(center).normalize();
      arbitraryTangent(_tmpUp, _tmpT1);
      _tmpT2.crossVectors(_tmpUp, _tmpT1).normalize();
    }

    const attempts = 44;
    let bestCandidate = null;
    let bestWeight = -1;

    for (let i = 0; i < attempts; i++) {
      // Polar sampling weighted by radial falloff
      const u = Math.sqrt(Math.random());
      const w = evalFalloffWeight(u, cluster.falloff, cluster.falloffPower);
      if (i < 34 && Math.random() > Math.max(0.08, w)) continue;

      const angle = Math.random() * Math.PI * 2;
      const dist = u * effectiveRadius;
      const candPos = new THREE.Vector3();
      const candUp = new THREE.Vector3();

      if (board) {
        candPos.set(center.x + Math.cos(angle) * dist, 0, center.z + Math.sin(angle) * dist);
        candUp.set(0, 1, 0);
      } else {
        const theta = dist / R;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        candUp
          .copy(_tmpUp)
          .multiplyScalar(cosT)
          .addScaledVector(_tmpT1, Math.cos(angle) * sinT)
          .addScaledVector(_tmpT2, Math.sin(angle) * sinT)
          .normalize();
        candPos.copy(candUp).multiplyScalar(R);
      }

      if (this._isPointExcluded(candPos, obstacles)) continue;

      // Variable-radius minimum spacing (Octopus clusters use explicit octopus-size units!)
      const minSpace =
        cluster.enemyType === 'octopus'
          ? getOctopusMinDistMeters(cluster)
          : cluster.enemyType === 'electricEel'
            ? getElectricEelMinDistMeters(cluster)
            : typeDef.maxSpace + (typeDef.minSpace - typeDef.maxSpace) * w;
      let tooClose = false;
      for (const s of existingSlots) {
        if (worldSurfaceDistance(candPos, s.homePos) < minSpace) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      if (w > bestWeight) {
        bestWeight = w;
        bestCandidate = { homePos: candPos, homeUp: candUp, weight: w };
        if (w >= 0.35 || i > 18) break;
      }
    }

    return bestCandidate;
  }

  rebuildClusterSlots(cluster, obstacles = null) {
    this._syncRuntimeKeys();
    const rt = this.runtime.get(cluster.id);
    if (!rt) return;

    const effR = getEffectiveClusterRadius(cluster, this.defaultWorldScale);
    const { target } = getClusterMetrics(cluster, true, this.difficultyMult, this.defaultWorldScale);
    const prevSlots = rt.slots || [];
    const nextSlots = [];

    for (let i = 0; i < target; i++) {
      const sampled = this._sampleSlotInCluster(cluster, effR, nextSlots, obstacles);
      if (!sampled) continue;
      const old = prevSlots[i];
      nextSlots.push({
        id: `${cluster.id}_s${i}`,
        clusterId: cluster.id,
        homePos: sampled.homePos,
        homeUp: sampled.homeUp,
        weight: sampled.weight,
        entity: old?.entity && old.entity.alive ? old.entity : null,
        respawnAt: old?.respawnAt || 0,
      });
    }

    rt.slots = nextSlots;
  }

  rebuildAllSlots(obstacles = null) {
    this._syncRuntimeKeys();
    for (const c of this.clusters) {
      this.rebuildClusterSlots(c, obstacles);
    }
  }

  clearAllEntities() {
    for (const rt of this.runtime.values()) {
      rt.lullUntil = 0;
      rt.nextBurstAt = 0;
      for (const s of rt.slots) {
        s.entity = null;
        s.respawnAt = 0;
      }
    }
  }

  onEntityKilled(entity, nowSec) {
    const slot = entity?.spawnSlot;
    const cluster = entity?.spawnCluster;
    if (!slot || !cluster) return 0;

    slot.entity = null;
    const respawnScale = 1 / Math.sqrt(Math.max(0.25, this.difficultyMult || 1.0));
    const baseRespawn = Math.max(0, cluster.respawnSec ?? 2.5);
    slot.respawnAt = nowSec + baseRespawn * respawnScale;

    const rt = this.runtime.get(cluster.id);
    if (rt) {
      const anyAlive = rt.slots.some((s) => s.entity && s.entity.alive);
      if (!anyAlive && baseRespawn > 0) {
        rt.lullUntil = Math.max(rt.lullUntil, nowSec + Math.min(7.0, baseRespawn));
      }
    }
    return cluster.stats?.timeRewardBonus || 0;
  }

  getActiveCountForCluster(clusterId) {
    const rt = this.runtime.get(clusterId);
    if (!rt) return 0;
    let count = 0;
    for (const s of rt.slots) {
      if (s.entity && s.entity.alive) count += 1;
    }
    return count;
  }

  /**
   * Main runtime director tick for Crazy Delivery:
   * - Cleans up dead references
   * - Recycles distant/behind enemies with hysteresis (never mid-fight)
   * - Dynamically samples dormant slots into the ship's forward density window inside overlapping clusters
   */
  _sampleForwardPointInCluster(
    player,
    baseDir,
    cluster,
    effR,
    minDist,
    maxDist,
    halfAngleRad,
    alivePositions,
    obstacles
  ) {
    const typeDef = SPAWN_ENEMY_TYPES[cluster.enemyType] || SPAWN_ENEMY_TYPES.pirate;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const boardHalf = board ? getBoardHalfSize() - 10 : 0;
    const center = this.getClusterWorldCenter(cluster, _tmpCenter);

    const sideDir = _tmpT2.crossVectors(player.up, baseDir);
    if (sideDir.lengthSq() < 1e-6) {
      arbitraryTangent(player.up, sideDir);
    } else {
      sideDir.normalize();
    }

    const attempts = 24;
    let bestPos = null;
    let bestUp = null;
    let bestScore = -1;

    for (let i = 0; i < attempts; i++) {
      const ang = (Math.random() * 2 - 1) * halfAngleRad;
      const dist = minDist + Math.pow(Math.random(), 1.2) * Math.max(2, maxDist - minDist);
      const dir = _tmpT1
        .copy(baseDir)
        .multiplyScalar(Math.cos(ang))
        .addScaledVector(sideDir, Math.sin(ang))
        .normalize();

      const candPos = new THREE.Vector3();
      const candUp = new THREE.Vector3();
      if (board) {
        candPos.set(
          Math.max(-boardHalf, Math.min(boardHalf, player.position.x + dir.x * dist)),
          0,
          Math.max(-boardHalf, Math.min(boardHalf, player.position.z + dir.z * dist))
        );
        candUp.set(0, 1, 0);
        // Keep no-pop-in distance after board-edge clamping
        if (worldSurfaceDistance(player.position, candPos) < minDist * 0.85) continue;
      } else {
        const theta = dist / R;
        candUp
          .copy(player.up)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(dir, Math.sin(theta))
          .normalize();
        candPos.copy(candUp).multiplyScalar(R);
      }

      const dToCenter = worldSurfaceDistance(candPos, center);
      if (dToCenter > effR) continue;

      const u = Math.min(1, dToCenter / Math.max(1, effR));
      const w = evalFalloffWeight(u, cluster.falloff, cluster.falloffPower);
      // Generous rim floor so crossing a cluster edge always triggers spawns cleanly
      if (i < 18 && Math.random() > Math.max(0.28, w)) continue;

      if (this._isPointExcluded(candPos, obstacles)) continue;

      const minSpace =
        cluster.enemyType === 'octopus'
          ? getOctopusMinDistMeters(cluster)
          : cluster.enemyType === 'electricEel'
            ? getElectricEelMinDistMeters(cluster)
            : typeDef.maxSpace + (typeDef.minSpace - typeDef.maxSpace) * w;
      let tooClose = false;
      for (let j = 0; j < alivePositions.length; j++) {
        if (worldSurfaceDistance(candPos, alivePositions[j]) < minSpace) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      if (w > bestScore) {
        bestScore = w;
        bestPos = candPos;
        bestUp = candUp;
        if (w >= 0.35 || i >= 10) break;
      }
    }

    return bestPos ? { pos: bestPos, up: bestUp } : null;
  }

  update(dt, nowSec, ctx) {
    const { player, targetPos, ships, monsters, spawnCallbacks, obstacles = null } = ctx || {};
    if (!player || !player.alive || !spawnCallbacks) return;

    this._tickAccum += dt;
    if (this._tickAccum < 0.22) return;
    this._tickAccum = 0;

    // 1. Clean dead refs & hysteresis recycle (scales lookahead horizon gently with shipSpeed!)
    const shipSpd = Math.max(4, BASE_SHIP_STATS.shipSpeed || 9.6);
    const minDist = Math.max(24, Math.min(44, 18 + shipSpd * 0.75));
    const maxDist = Math.max(72, Math.min(145, 52 + shipSpd * 2.4));
    const maxKeepDist = Math.max(105, maxDist + 28);
    const behindRecycleDist = Math.max(68, Math.min(96, 52 + shipSpd * 1.8));
    const halfAngleRad = THREE.MathUtils.degToRad(58);
    const shouldRecycle = (pos) => {
      const d = worldSurfaceDistance(player.position, pos);
      if (d > maxKeepDist) return true;
      if (d > behindRecycleDist) {
        const dirTo = worldTangentDirection(player.position, player.up, pos, _tmpTan);
        if (dirTo && dirTo.dot(player.forward) < -0.35) return true;
      }
      return false;
    };

    for (const c of this.clusters) {
      const rt = this.runtime.get(c.id);
      if (!rt) continue;
      const typeDef = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
      if (typeDef.isObstacle) continue;
      for (const slot of rt.slots) {
        const ent = slot.entity;
        if (!ent) continue;
        if (!ent.alive) {
          slot.entity = null;
          continue;
        }
        if (typeDef.isPassing) continue; // Fish schools expire via their own maxAge
        if (shouldRecycle(ent.position)) {
          spawnCallbacks.recycleEntity(ent, c.enemyType);
          slot.entity = null;
        }
      }
    }

    // 2. Compute blended forward-route direction (45% player heading + 55% active contract target)
    const fwdDir = player.forward.clone();
    fwdDir.addScaledVector(player.up, -fwdDir.dot(player.up));
    if (fwdDir.lengthSq() < 1e-5) fwdDir.set(0, 0, -1);
    else fwdDir.normalize();

    const baseDir = fwdDir.clone();
    if (targetPos) {
      const toTarget = worldTangentDirection(player.position, player.up, targetPos, _tmpTan);
      if (toTarget && toTarget.lengthSq() > 1e-5) {
        baseDir.multiplyScalar(0.45).addScaledVector(toTarget, 0.55);
      }
    }
    baseDir.addScaledVector(player.up, -baseDir.dot(player.up));
    if (baseDir.lengthSq() < 1e-5) baseDir.copy(fwdDir);
    else baseDir.normalize();

    // Forward-window density probe points ahead of the ship (player, min, mid, far)
    const board = isBoardMode();
    const R = getPlanetRadius();
    const boardHalf = board ? getBoardHalfSize() - 10 : 0;
    const probeDist = (minDist + maxDist) * 0.45;
    const makeProbe = (d) => {
      const p = new THREE.Vector3();
      if (d <= 0) return p.copy(player.position);
      if (board) {
        p.set(
          Math.max(-boardHalf, Math.min(boardHalf, player.position.x + baseDir.x * d)),
          0,
          Math.max(-boardHalf, Math.min(boardHalf, player.position.z + baseDir.z * d))
        );
      } else {
        const theta = d / R;
        p.copy(player.up)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(baseDir, Math.sin(theta))
          .normalize()
          .multiplyScalar(R);
      }
      return p;
    };
    const probePoints = [
      makeProbe(0),
      makeProbe(minDist),
      makeProbe(probeDist),
      makeProbe(maxDist * 0.85),
    ];

    // Global FPS safety caps (scale smoothly with Difficulty curve)
    const capScale = Math.max(1.0, this.difficultyMult || 1.0);
    const maxShipsCap = Math.min(34, Math.round(20 * capScale));
    const maxBombCap = Math.min(38, Math.round(24 * capScale));
    const maxOctoCap = Math.min(10, Math.round(6 * capScale));
    const maxEelCap = Math.min(12, Math.round(6 * capScale));
    const maxSawSharkCap = Math.min(18, Math.round(10 * capScale));
    const maxSchoolCap = Math.min(12, Math.max(6, Math.round(6 * capScale)));

    let aliveYellowShips = ships.filter((s) => s.alive && s.team === 'yellow').length;
    let aliveBombFish = monsters ? monsters.bombFish.filter((b) => b.alive && !b.harborTarget).length : 0;
    let aliveOctos = monsters ? monsters.octopuses.filter((o) => o.alive && !o.isAlpha).length : 0;
    let aliveEels = monsters ? (monsters.electricEels || []).filter((e) => e.alive).length : 0;
    let aliveSawSharks = monsters ? (monsters.sawSharks || []).filter((s) => s.alive).length : 0;
    let aliveSchools = monsters ? monsters.fishSchools.filter((sc) => sc.alive).length : 0;

    let spawnsThisTick = 0;
    const maxSpawnsPerTick = 2;

    for (const c of this.clusters) {
      if (spawnsThisTick >= maxSpawnsPerTick) break;
      if (!c.enabled) continue;
      const typeDef = SPAWN_ENEMY_TYPES[c.enemyType];
      if (!typeDef || typeDef.isObstacle) continue;
      if (typeDef.enableKey && BASE_SHIP_STATS[typeDef.enableKey] === false) continue;

      const rt = this.runtime.get(c.id);
      if (!rt || rt.slots.length === 0) continue;
      if (nowSec < rt.lullUntil) continue;
      if (nowSec < (rt.nextBurstAt || 0)) continue;

      const effR = getEffectiveClusterRadius(c, this.defaultWorldScale);
      const center = this.getClusterWorldCenter(c, _tmpCenter);
      if (worldSurfaceDistance(player.position, center) > effR + maxDist + 8) continue;

      // Evaluate local density across the ship's forward window
      let localWeight = 0;
      for (const pp of probePoints) {
        const dCenter = worldSurfaceDistance(pp, center);
        if (dCenter > effR) continue;
        const w = evalFalloffWeight(dCenter / Math.max(1, effR), c.falloff, c.falloffPower);
        if (w > localWeight) localWeight = w;
      }
      if (localWeight <= 0.02) continue;

      // Respect per-cluster Min/Max per spawn burst (1 school set = 1 spawn)
      const bLo = Math.max(1, Math.min(c.spawnBatchMin || 1, c.spawnBatchMax || 2));
      const bHi = Math.max(bLo, Math.max(c.spawnBatchMin || 1, c.spawnBatchMax || 2));

      // Smooth rim-to-core scaling: never below bLo when cluster has enough slots
      const localDesired = Math.min(
        rt.slots.length,
        Math.max(bLo, Math.round(rt.slots.length * (0.28 + 0.72 * localWeight)))
      );
      const alivePositions = [];
      const dormant = [];
      for (const slot of rt.slots) {
        if (slot.entity && slot.entity.alive) {
          const entPos = slot.entity.position || slot.entity.centerPos;
          if (entPos) alivePositions.push(entPos);
        } else if (nowSec >= slot.respawnAt) {
          dormant.push(slot);
        }
      }
      const needCount = localDesired - alivePositions.length;
      if (needCount <= 0 || dormant.length === 0) continue;
      if (typeDef.isPassing && aliveSchools >= maxSchoolCap) continue;

      const batchLimit = Math.min(needCount, bLo + Math.floor(Math.random() * (bHi - bLo + 1)));

      const cMinDist = typeDef.isPassing ? Math.max(26, minDist) : minDist;
      const cMaxDist = typeDef.isPassing ? Math.min(92, maxDist * 0.72) : maxDist;

      let spawnedInCluster = 0;
      const burstSideHint = Math.random() < 0.5 ? 1 : -1;
      for (const slot of dormant) {
        if (spawnedInCluster >= batchLimit) break;
        if (!typeDef.isPassing) {
          if ((c.enemyType === 'pirate' || c.enemyType === 'ironclad') && aliveYellowShips >= maxShipsCap) break;
          if ((c.enemyType === 'smallBombFish' || c.enemyType === 'largeBombFish') && aliveBombFish >= maxBombCap) break;
          if (c.enemyType === 'octopus' && aliveOctos >= maxOctoCap) break;
          if (c.enemyType === 'electricEel' && aliveEels >= maxEelCap) break;
          if (c.enemyType === 'sawShark' && aliveSawSharks >= maxSawSharkCap) break;
        } else if (aliveSchools >= maxSchoolCap) {
          break;
        }

        const spot = this._sampleForwardPointInCluster(
          player,
          baseDir,
          c,
          effR,
          cMinDist,
          cMaxDist,
          halfAngleRad,
          alivePositions,
          obstacles
        );
        if (!spot && !typeDef.isPassing) continue;

        // Re-anchor this slot's home to the forward spawn point so leash stays local
        if (spot) {
          slot.homePos.copy(spot.pos);
          slot.homeUp.copy(spot.up);
        }

        const entity = spawnCallbacks.spawnFromSlot(c, slot, effR, {
          burstIndex: spawnedInCluster,
          burstTotal: batchLimit,
          sideHint: burstSideHint,
        });
        if (entity) {
          slot.entity = entity;
          entity.spawnSlot = slot;
          entity.spawnCluster = c;
          const entPos = entity.position || entity.centerPos;
          if (entPos) alivePositions.push(entPos);
          if (typeDef.isPassing) {
            slot.respawnAt = nowSec + Math.max(0, c.respawnSec ?? 2.0);
            aliveSchools += 1;
          } else if (c.enemyType === 'pirate' || c.enemyType === 'ironclad') {
            aliveYellowShips += 1;
          } else if (c.enemyType === 'smallBombFish' || c.enemyType === 'largeBombFish') {
            aliveBombFish += 1;
          } else if (c.enemyType === 'octopus') {
            aliveOctos += 1;
          } else if (c.enemyType === 'electricEel') {
            aliveEels += 1;
          } else if (c.enemyType === 'sawShark') {
            aliveSawSharks += 1;
          }
          spawnsThisTick += 1;
          spawnedInCluster += 1;
        }
      }

      if (spawnedInCluster > 0) {
        const gapScale = 1 / Math.sqrt(Math.max(0.25, this.difficultyMult || 1.0));
        rt.nextBurstAt = nowSec + Math.max(0, (c.burstDelaySec ?? 3.5) * gapScale);
      }
    }
  }

  /**
   * Evaluate overlapping probability density at any world surface point.
   */
  evaluateFieldAt(pos) {
    const byType = {};
    let totalDensity = 0;
    let dominantType = null;
    let dominantVal = 0;

    for (const c of this.clusters) {
      if (!c.enabled) continue;
      const typeDef = SPAWN_ENEMY_TYPES[c.enemyType];
      if (!typeDef || typeDef.isObstacle) continue;
      if (typeDef.enableKey && BASE_SHIP_STATS[typeDef.enableKey] === false) continue;

      const center = this.getClusterWorldCenter(c, _tmpCenter);
      const effR = getEffectiveClusterRadius(c, this.defaultWorldScale);
      const d = worldSurfaceDistance(pos, center);
      if (d >= effR) continue;
      const w = evalFalloffWeight(d / effR, c.falloff, c.falloffPower);
      const contrib = (c.peakDensity || 0) * w;
      if (contrib <= 0.001) continue;

      byType[c.enemyType] = (byType[c.enemyType] || 0) + contrib;
      totalDensity += contrib;
      if (byType[c.enemyType] > dominantVal) {
        dominantVal = byType[c.enemyType];
        dominantType = c.enemyType;
      }
    }

    return { totalDensity, byType, dominantType };
  }

  /**
   * Sample the probability field along delivery route waypoints for Sea-Chart contract cards.
   */
  evaluateRouteThreat(waypoints) {
    const totals = {};
    let peakDensity = 0;
    let sumDensity = 0;
    let sampleCount = 0;
    const board = isBoardMode();
    const R = getPlanetRadius();

    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      if (!a || !b) continue;
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        _tmpVec.lerpVectors(a, b, t);
        if (!board) _tmpVec.normalize().multiplyScalar(R);
        const f = this.evaluateFieldAt(_tmpVec);
        sumDensity += f.totalDensity;
        if (f.totalDensity > peakDensity) peakDensity = f.totalDensity;
        for (const [k, v] of Object.entries(f.byType)) {
          totals[k] = (totals[k] || 0) + v;
        }
        sampleCount += 1;
      }
    }

    const avgDensity = sampleCount > 0 ? sumDensity / sampleCount : 0;
    const ranked = Object.entries(totals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([typeId, score]) => ({
        ...SPAWN_ENEMY_TYPES[typeId],
        score: score / Math.max(1, sampleCount),
      }));

    let riskTier = 'CALM';
    let riskColor = '#38bdf8';
    if (peakDensity >= 3.2 || avgDensity >= 1.35) {
      riskTier = 'EXTREME';
      riskColor = '#f43f5e';
    } else if (peakDensity >= 1.8 || avgDensity >= 0.7) {
      riskTier = 'HIGH';
      riskColor = '#fb923c';
    } else if (peakDensity >= 0.55 || avgDensity >= 0.2) {
      riskTier = 'MODERATE';
      riskColor = '#facc15';
    }

    return { riskTier, riskColor, avgDensity, peakDensity, dominantTypes: ranked };
  }

  /**
   * Expose live clusters with world coordinates for Sea-Chart & HUD Radar rendering.
   */
  getRenderClusters(includeObstacles = false) {
    return this.clusters
      .filter((c) => {
        if (!c.enabled) return false;
        const td = SPAWN_ENEMY_TYPES[c.enemyType];
        if (!td) return false;
        if (td.isObstacle && !includeObstacles) return false;
        return true;
      })
      .map((c) => {
        const typeDef = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
        const pos = this.getClusterWorldCenter(c, new THREE.Vector3());
        const up = isBoardMode() ? new THREE.Vector3(0, 1, 0) : pos.clone().normalize();
        const effRadius = getEffectiveClusterRadius(c, this.defaultWorldScale);
        return {
          cluster: c,
          id: c.id,
          label: c.label,
          enemyType: c.enemyType,
          category: typeDef.category,
          isObstacle: Boolean(typeDef.isObstacle),
          icon: typeDef.icon,
          color: typeDef.color,
          pos,
          up,
          radius: effRadius,
          peakDensity: c.peakDensity,
          falloff: c.falloff,
          falloffPower: c.falloffPower,
          enabledByToggle: !typeDef.enableKey || BASE_SHIP_STATS[typeDef.enableKey] !== false,
        };
      });
  }

  getObstacleClusters() {
    return this.clusters.filter((c) => c.enabled && SPAWN_ENEMY_TYPES[c.enemyType]?.isObstacle);
  }

  /**
   * Convert a live world surface position (Sphere or Board) into portable cluster coords.
   */
  worldPointToCoords(pos) {
    if (!pos) return { dir: [0, 1, 0], boardFrac: [0, 0] };
    if (isBoardMode()) {
      const half = Math.max(1, getBoardHalfSize());
      const fx = Math.max(-0.88, Math.min(0.88, pos.x / half));
      const fz = Math.max(-0.88, Math.min(0.88, pos.z / half));
      return {
        boardFrac: [fx, fz],
        dir: boardFracToSphereDir([fx, fz]),
      };
    }
    const d = normTuple(pos.x, pos.y, pos.z);
    return {
      dir: d,
      boardFrac: sphereDirToBoardFrac(d),
    };
  }

  /**
   * Return all clusters whose effective radius contains `pos`, sorted closest-center first.
   */
  getClustersAtPoint(pos) {
    if (!pos) return [];
    const hits = [];
    const center = new THREE.Vector3();
    for (const c of this.clusters) {
      const effR = getEffectiveClusterRadius(c, this.defaultWorldScale);
      this.getClusterWorldCenter(c, center);
      const dist = worldSurfaceDistance(pos, center);
      if (dist <= effR) {
        hits.push({ cluster: c, dist, effR });
      }
    }
    hits.sort((a, b) => a.dist - b.dist);
    return hits.map((h) => h.cluster);
  }

  /**
   * Rebuild a single cluster's slots and immediately spawn a live batch (for instant playtest tuning).
   */
  spawnClusterImmediate(cluster, obstacles = null, spawnCallbacks = null, nowSec = 0) {
    if (!cluster) return 0;
    const typeDef = SPAWN_ENEMY_TYPES[cluster.enemyType];
    if (!typeDef || typeDef.isObstacle || !spawnCallbacks?.spawnFromSlot) return 0;

    this._syncRuntimeKeys();
    const rt = this.runtime.get(cluster.id);
    if (rt) {
      rt.lullUntil = 0;
      rt.nextBurstAt = 0;
      for (const s of rt.slots) {
        s.entity = null;
        s.respawnAt = 0;
      }
    }
    this.rebuildClusterSlots(cluster, obstacles);
    const updatedRt = this.runtime.get(cluster.id);
    if (!updatedRt || updatedRt.slots.length === 0) return 0;

    const effR = getEffectiveClusterRadius(cluster, this.defaultWorldScale);
    const want = Math.max(1, Math.min(updatedRt.slots.length, Math.min(4, cluster.spawnBatchMax || 2)));
    let spawned = 0;
    for (const slot of updatedRt.slots) {
      if (spawned >= want) break;
      const entity = spawnCallbacks.spawnFromSlot(cluster, slot, effR);
      if (entity) {
        slot.entity = entity;
        entity.spawnSlot = slot;
        entity.spawnCluster = cluster;
        slot.respawnAt = typeDef.isPassing ? nowSec + Math.max(0, cluster.respawnSec ?? 2.0) : 0;
        spawned += 1;
      }
    }
    return spawned;
  }
}
