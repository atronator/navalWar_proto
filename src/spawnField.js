import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS } from './config.js';
import {
  arbitraryTangent,
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';

export const SPAWN_MAP_STORAGE_KEY = 'broadside_spawn_map_v1_crazy';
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
    defaultRespawnSec: 18,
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
    defaultRespawnSec: 22,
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
    defaultRespawnSec: 26,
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
    defaultRespawnSec: 15,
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
    minSpace: 14,
    maxSpace: 24,
    defaultMaxActive: 4,
    defaultDensity: 1.2,
    defaultRadius: 62,
    defaultRespawnSec: 20,
    defaultBatchMin: 1,
    defaultBatchMax: 2,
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
    defaultRespawnSec: 20,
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
    defaultRespawnSec: 32,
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

// Default Crazy Delivery preset in source (developer edits override in localStorage)
export const DEFAULT_CRAZY_SPAWN_CLUSTERS = [
  {
    id: 'pirate_north',
    label: 'Pirate Waters',
    enemyType: 'pirate',
    enabled: true,
    dir: normTuple(0.68, 0.48, 0.55),
    boardFrac: [0.38, -0.40],
    radius: 86,
    peakDensity: 2.0,
    falloff: 'gaussian',
    falloffPower: 1.9,
    maxActive: 9,
    leashMult: 1.75,
    respawnSec: 16,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 58, timeRewardBonus: 0 },
  },
  {
    id: 'bomb_reef_ne',
    label: 'Bomb Fish Shoal',
    enemyType: 'smallBombFish',
    enabled: true,
    dir: normTuple(0.45, 0.62, 0.64),
    boardFrac: [0.18, -0.34],
    radius: 74,
    peakDensity: 3.0,
    falloff: 'gaussian',
    falloffPower: 1.8,
    maxActive: 10,
    leashMult: 1.65,
    respawnSec: 14,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 52, timeRewardBonus: 0 },
  },
  {
    id: 'pirate_south',
    label: 'Corsair Strait',
    enemyType: 'pirate',
    enabled: true,
    dir: normTuple(-0.56, -0.42, 0.71),
    boardFrac: [-0.32, 0.44],
    radius: 84,
    peakDensity: 1.9,
    falloff: 'gaussian',
    falloffPower: 1.9,
    maxActive: 8,
    leashMult: 1.75,
    respawnSec: 16,
    stats: { hpMult: 1.05, speedMult: 1.0, damageMult: 1.0, aggroRange: 58, timeRewardBonus: 1 },
  },
  {
    id: 'octopus_trench',
    label: 'Kraken Trench',
    enemyType: 'octopus',
    enabled: true,
    dir: normTuple(-0.74, -0.26, 0.62),
    boardFrac: [-0.52, 0.24],
    radius: 82,
    peakDensity: 1.15,
    falloff: 'smoothstep',
    falloffPower: 1.4,
    maxActive: 4,
    leashMult: 1.6,
    respawnSec: 22,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 54, timeRewardBonus: 3 },
  },
  {
    id: 'bomb_reef_nw',
    label: 'Powder Keg Reef',
    enemyType: 'smallBombFish',
    enabled: true,
    dir: normTuple(-0.22, 0.56, -0.80),
    boardFrac: [-0.24, -0.44],
    radius: 76,
    peakDensity: 2.9,
    falloff: 'gaussian',
    falloffPower: 1.9,
    maxActive: 10,
    leashMult: 1.65,
    respawnSec: 14,
    stats: { hpMult: 1.0, speedMult: 1.05, damageMult: 1.0, aggroRange: 52, timeRewardBonus: 0 },
  },
  {
    id: 'large_bomb_core',
    label: 'Crimson Minefield',
    enemyType: 'largeBombFish',
    enabled: true,
    dir: normTuple(-0.12, 0.42, -0.90),
    boardFrac: [-0.08, -0.52],
    radius: 66,
    peakDensity: 2.2,
    falloff: 'gaussian',
    falloffPower: 2.1,
    maxActive: 7,
    leashMult: 1.55,
    respawnSec: 18,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 50, timeRewardBonus: 2 },
  },
  {
    id: 'ironclad_bastion',
    label: 'Ironclad Patrol',
    enemyType: 'ironclad',
    enabled: true,
    dir: normTuple(0.24, -0.68, -0.69),
    boardFrac: [0.46, 0.28],
    radius: 74,
    peakDensity: 0.45,
    falloff: 'smoothstep',
    falloffPower: 1.4,
    maxActive: 1,
    leashMult: 1.8,
    respawnSec: 28,
    stats: { hpMult: 1.1, speedMult: 1.0, damageMult: 1.05, aggroRange: 62, timeRewardBonus: 5 },
  },
  {
    id: 'pirate_east',
    label: 'Cutthroat Reach',
    enemyType: 'pirate',
    enabled: true,
    dir: normTuple(0.84, -0.22, -0.49),
    boardFrac: [0.54, -0.08],
    radius: 82,
    peakDensity: 1.95,
    falloff: 'gaussian',
    falloffPower: 1.9,
    maxActive: 8,
    leashMult: 1.75,
    respawnSec: 16,
    stats: { hpMult: 1.0, speedMult: 1.05, damageMult: 1.0, aggroRange: 58, timeRewardBonus: 0 },
  },
  {
    id: 'large_bomb_se',
    label: 'Volcanic Shallows',
    enemyType: 'largeBombFish',
    enabled: true,
    dir: normTuple(0.54, -0.58, 0.61),
    boardFrac: [0.22, 0.48],
    radius: 72,
    peakDensity: 2.0,
    falloff: 'gaussian',
    falloffPower: 2.0,
    maxActive: 7,
    leashMult: 1.6,
    respawnSec: 18,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.05, aggroRange: 50, timeRewardBonus: 2 },
  },
  {
    id: 'octopus_abyss',
    label: 'Abyssal Whirlpool',
    enemyType: 'octopus',
    enabled: true,
    dir: normTuple(-0.62, 0.22, -0.75),
    boardFrac: [-0.46, -0.14],
    radius: 80,
    peakDensity: 1.1,
    falloff: 'gaussian',
    falloffPower: 1.8,
    maxActive: 4,
    leashMult: 1.6,
    respawnSec: 22,
    stats: { hpMult: 1.1, speedMult: 1.0, damageMult: 1.0, aggroRange: 54, timeRewardBonus: 3 },
  },
  {
    id: 'school_channel',
    label: 'Swordfish Current',
    enemyType: 'fishSchool',
    enabled: true,
    dir: normTuple(0.14, 0.86, 0.49),
    boardFrac: [0.02, 0.06],
    radius: 86,
    peakDensity: 1.1,
    falloff: 'linear',
    falloffPower: 1.1,
    maxActive: 3,
    leashMult: 1.5,
    respawnSec: 12,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 60, timeRewardBonus: 0 },
  },
  {
    id: 'eel_lagoon_east',
    label: 'Electric Eel Shallows',
    enemyType: 'electricEel',
    enabled: true,
    dir: normTuple(0.32, 0.68, -0.66),
    boardFrac: [0.28, -0.22],
    radius: 72,
    peakDensity: 1.4,
    falloff: 'gaussian',
    falloffPower: 1.8,
    maxActive: 4,
    leashMult: 1.7,
    respawnSec: 18,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 56, timeRewardBonus: 2 },
  },
  {
    id: 'ironclad_south',
    label: 'Dreadnought Crossing',
    enemyType: 'ironclad',
    enabled: true,
    dir: normTuple(-0.34, -0.82, -0.46),
    boardFrac: [-0.04, 0.56],
    radius: 74,
    peakDensity: 0.45,
    falloff: 'smoothstep',
    falloffPower: 1.4,
    maxActive: 1,
    leashMult: 1.8,
    respawnSec: 28,
    stats: { hpMult: 1.15, speedMult: 1.0, damageMult: 1.1, aggroRange: 62, timeRewardBonus: 6 },
  },
  // ---- Default Obstacle Clusters (all editable/deletable in Spawn Map Editor) ----
  {
    id: 'reef_shoal_north',
    label: 'Northern Reefs',
    enemyType: 'reef',
    enabled: true,
    dir: normTuple(0.18, 0.72, -0.67),
    boardFrac: [0.06, -0.38],
    radius: 46,
    peakDensity: 2.4,
    falloff: 'gaussian',
    falloffPower: 1.8,
    maxActive: 6,
    leashMult: 1.5,
    respawnSec: 0,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 50, timeRewardBonus: 0 },
  },
  {
    id: 'reef_shoal_south',
    label: 'Southern Reefs',
    enemyType: 'reef',
    enabled: true,
    dir: normTuple(-0.26, -0.62, 0.74),
    boardFrac: [-0.14, 0.34],
    radius: 46,
    peakDensity: 2.4,
    falloff: 'gaussian',
    falloffPower: 1.8,
    maxActive: 6,
    leashMult: 1.5,
    respawnSec: 0,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 50, timeRewardBonus: 0 },
  },
  {
    id: 'spike_gate_ne',
    label: 'Switch Spike Gate',
    enemyType: 'spikeWall',
    enabled: true,
    dir: normTuple(0.56, 0.22, 0.80),
    boardFrac: [0.34, -0.14],
    radius: 34,
    peakDensity: 2.6,
    falloff: 'gaussian',
    falloffPower: 2.0,
    maxActive: 4,
    leashMult: 1.5,
    respawnSec: 0,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 50, timeRewardBonus: 0 },
    spikeConfig: { rotateMode: 'switch', spikeScale: 1.0, rotateSpeed: 1.0, intervalSec: 3.5, intervalAngleDeg: 90 },
  },
  {
    id: 'spike_gate_sw',
    label: 'Interval Spike Maze',
    enemyType: 'spikeWall',
    enabled: true,
    dir: normTuple(-0.68, -0.18, -0.71),
    boardFrac: [-0.36, 0.10],
    radius: 34,
    peakDensity: 2.6,
    falloff: 'gaussian',
    falloffPower: 2.0,
    maxActive: 4,
    leashMult: 1.5,
    respawnSec: 0,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 50, timeRewardBonus: 0 },
    spikeConfig: { rotateMode: 'interval', spikeScale: 1.0, rotateSpeed: 1.0, intervalSec: 3.5, intervalAngleDeg: 90 },
  },
  {
    id: 'fort_east',
    label: 'East Mortar Fort',
    enemyType: 'mortarFort',
    enabled: true,
    dir: normTuple(0.86, 0.14, -0.49),
    boardFrac: [0.46, 0.08],
    radius: 26,
    peakDensity: 0.8,
    falloff: 'gaussian',
    falloffPower: 2.0,
    maxActive: 1,
    leashMult: 1.5,
    respawnSec: 0,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 64, timeRewardBonus: 0 },
  },
  {
    id: 'fort_west',
    label: 'West Mortar Fort',
    enemyType: 'mortarFort',
    enabled: true,
    dir: normTuple(-0.82, 0.34, 0.46),
    boardFrac: [-0.46, -0.26],
    radius: 26,
    peakDensity: 0.8,
    falloff: 'gaussian',
    falloffPower: 2.0,
    maxActive: 1,
    leashMult: 1.5,
    respawnSec: 0,
    stats: { hpMult: 1.0, speedMult: 1.0, damageMult: 1.0, aggroRange: 64, timeRewardBonus: 0 },
  },
];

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

export function getEffectiveClusterRadius(cluster) {
  const scale = (BASE_SHIP_STATS.worldScale || DEFAULT_CRAZY_WORLD_SCALE) / DEFAULT_CRAZY_WORLD_SCALE;
  return Math.max(8, (cluster.radius || 48) * scale);
}

export function getClusterMetrics(cluster, useEffectiveRadius = false, difficultyMult = 1.0) {
  const typeDef = SPAWN_ENEMY_TYPES[cluster.enemyType] || SPAWN_ENEMY_TYPES.pirate;
  const r = useEffectiveRadius ? getEffectiveClusterRadius(cluster) : Math.max(8, cluster.radius || 48);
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
    burstDelaySec: Math.max(0.5, Math.min(15.0, Number(c.burstDelaySec ?? 3.5))),
    leashMult: Math.max(1.0, Math.min(3.0, Number(c.leashMult ?? 1.75))),
    respawnSec: Math.max(4, Math.min(60, Math.round(Number(c.respawnSec ?? typeDef.defaultRespawnSec)))),
    stats: {
      hpMult: Math.max(0.3, Math.min(3.0, Number(stats.hpMult ?? 1.0))),
      speedMult: Math.max(0.4, Math.min(2.2, Number(stats.speedMult ?? 1.0))),
      damageMult: Math.max(0.3, Math.min(3.0, Number(stats.damageMult ?? 1.0))),
      aggroRange: Math.max(18, Math.min(95, Math.round(Number(stats.aggroRange ?? 50)))),
      timeRewardBonus: Math.max(0, Math.min(20, Math.round(Number(stats.timeRewardBonus ?? 0)))),
    },
    spikeConfig: {
      rotateMode,
      spikeScale: Math.max(0.4, Math.min(2.2, Number(sc.spikeScale ?? 1.0))),
      rotateSpeed: Math.max(0.2, Math.min(4.0, Number(sc.rotateSpeed ?? 1.0))),
      intervalSec: Math.max(0.5, Math.min(15.0, Number(sc.intervalSec ?? 3.5))),
      intervalAngleDeg: Math.max(15, Math.min(180, Math.round(Number(sc.intervalAngleDeg ?? 90)))),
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
  constructor() {
    this.clusters = [];
    this.runtime = new Map(); // clusterId -> { slots: [], lullUntil: 0 }
    this.difficultyMult = 1.0;
    this._tickAccum = 0;
    this._nextClusterNum = 1;
    this.loadFromStorage();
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
      const raw = localStorage.getItem(SPAWN_MAP_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          loaded = parsed.map(cloneCluster);
        }
      }
    } catch {
      // ignore corrupted storage
    }
    this.clusters = loaded || DEFAULT_CRAZY_SPAWN_CLUSTERS.map(cloneCluster);
    this._nextClusterNum = this.clusters.length + 1;
    this._syncRuntimeKeys();
  }

  saveToStorage() {
    try {
      localStorage.setItem(SPAWN_MAP_STORAGE_KEY, JSON.stringify(this.clusters));
    } catch {
      // ignore storage errors
    }
  }

  resetToDefault(obstacles = null) {
    this.clusters = DEFAULT_CRAZY_SPAWN_CLUSTERS.map(cloneCluster);
    this._nextClusterNum = this.clusters.length + 1;
    this.saveToStorage();
    this.rebuildAllSlots(obstacles);
  }

  exportJSON() {
    return JSON.stringify(this.clusters, null, 2);
  }

  importJSON(rawText, obstacles = null) {
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('Expected a non-empty JSON array of clusters.');
    }
    this.clusters = parsed.map(cloneCluster);
    this._nextClusterNum = this.clusters.length + 1;
    this.saveToStorage();
    this.rebuildAllSlots(obstacles);
    return this.clusters.length;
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

    // 1. Islands safe zone (radius + 10m)
    for (const isl of CRAZY_ISLANDS) {
      const ip = getIslandPos(isl, _tmpIslPos);
      if (worldSurfaceDistance(pos, ip) < isl.radius + 10) return true;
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

      // Variable-radius minimum spacing: dense cores pack tighter, rims spread looser
      const minSpace = typeDef.maxSpace + (typeDef.minSpace - typeDef.maxSpace) * w;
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

    const effR = getEffectiveClusterRadius(cluster);
    const { target } = getClusterMetrics(cluster, true, this.difficultyMult);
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
    slot.respawnAt = nowSec + Math.max(4, (cluster.respawnSec || 20) * respawnScale);

    const rt = this.runtime.get(cluster.id);
    if (rt) {
      const anyAlive = rt.slots.some((s) => s.entity && s.entity.alive);
      if (!anyAlive) {
        rt.lullUntil = Math.max(rt.lullUntil, nowSec + 7.0);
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
   * - Spawns dormant slots whose homePos is inside the forward corridor and outside the no-pop-in ring
   */
  update(dt, nowSec, ctx) {
    const { player, targetPos, ships, monsters, spawnCallbacks } = ctx || {};
    if (!player || !player.alive || !spawnCallbacks) return;

    this._tickAccum += dt;
    if (this._tickAccum < 0.35) return;
    this._tickAccum = 0;

    // 1. Clean dead refs & hysteresis recycle
    const maxKeepDist = 115;
    const behindRecycleDist = 68;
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

    // Global FPS safety caps (scale smoothly with Difficulty curve)
    const capScale = Math.max(1.0, this.difficultyMult || 1.0);
    const maxShipsCap = Math.min(34, Math.round(20 * capScale));
    const maxBombCap = Math.min(38, Math.round(24 * capScale));
    const maxOctoCap = Math.min(10, Math.round(6 * capScale));
    const maxEelCap = Math.min(12, Math.round(6 * capScale));
    const maxSchoolCap = 4;

    let aliveYellowShips = ships.filter((s) => s.alive && s.team === 'yellow').length;
    let aliveBombFish = monsters ? monsters.bombFish.filter((b) => b.alive && !b.harborTarget).length : 0;
    let aliveOctos = monsters ? monsters.octopuses.filter((o) => o.alive && !o.isAlpha).length : 0;
    let aliveEels = monsters ? (monsters.electricEels || []).filter((e) => e.alive).length : 0;
    let aliveSchools = monsters ? monsters.fishSchools.filter((sc) => sc.alive).length : 0;

    let spawnsThisTick = 0;
    const maxSpawnsPerTick = 5;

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

      const effR = getEffectiveClusterRadius(c);
      const center = this.getClusterWorldCenter(c, _tmpCenter);
      if (worldSurfaceDistance(player.position, center) > effR + 108) continue;

      // Gather eligible dormant slots in the forward corridor
      const eligible = [];
      for (const slot of rt.slots) {
        if (slot.entity && slot.entity.alive) continue;
        if (nowSec < slot.respawnAt) continue;

        const d = worldSurfaceDistance(player.position, slot.homePos);
        if (typeDef.isPassing) {
          if (aliveSchools >= maxSchoolCap) continue;
          if (d < 24 || d > 68) continue;
          const toHome = worldTangentDirection(player.position, player.up, slot.homePos, _tmpTan);
          if (toHome && toHome.dot(baseDir) < 0.05) continue;
        } else {
          if (d < 22 || d > 105) continue;
          const toHome = worldTangentDirection(player.position, player.up, slot.homePos, _tmpTan);
          if (toHome && toHome.dot(baseDir) < 0.05 && d > 52) continue;
        }
        eligible.push(slot);
      }

      if (eligible.length === 0) continue;

      // Respect per-cluster Min/Max per spawn burst!
      const bLo = Math.max(1, Math.min(c.spawnBatchMin || 1, c.spawnBatchMax || 2));
      const bHi = Math.max(bLo, Math.max(c.spawnBatchMin || 1, c.spawnBatchMax || 2));
      const batchLimit = bLo + Math.floor(Math.random() * (bHi - bLo + 1));

      // Shuffle eligible slots so burst spawns aren't always from the same side
      for (let i = eligible.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = eligible[i];
        eligible[i] = eligible[j];
        eligible[j] = tmp;
      }

      let spawnedInCluster = 0;
      for (const slot of eligible) {
        if (spawnsThisTick >= maxSpawnsPerTick || spawnedInCluster >= batchLimit) break;
        if (!typeDef.isPassing) {
          if ((c.enemyType === 'pirate' || c.enemyType === 'ironclad') && aliveYellowShips >= maxShipsCap) break;
          if ((c.enemyType === 'smallBombFish' || c.enemyType === 'largeBombFish') && aliveBombFish >= maxBombCap) break;
          if (c.enemyType === 'octopus' && aliveOctos >= maxOctoCap) break;
          if (c.enemyType === 'electricEel' && aliveEels >= maxEelCap) break;
        }

        const entity = spawnCallbacks.spawnFromSlot(c, slot, effR);
        if (entity) {
          slot.entity = entity;
          entity.spawnSlot = slot;
          entity.spawnCluster = c;
          if (typeDef.isPassing) {
            slot.respawnAt = nowSec + Math.max(10, c.respawnSec || 15);
            aliveSchools += 1;
          } else if (c.enemyType === 'pirate' || c.enemyType === 'ironclad') {
            aliveYellowShips += 1;
          } else if (c.enemyType === 'smallBombFish' || c.enemyType === 'largeBombFish') {
            aliveBombFish += 1;
          } else if (c.enemyType === 'octopus') {
            aliveOctos += 1;
          } else if (c.enemyType === 'electricEel') {
            aliveEels += 1;
          }
          spawnsThisTick += 1;
          spawnedInCluster += 1;
        }
      }

      if (spawnedInCluster > 0) {
        const gapScale = 1 / Math.sqrt(Math.max(0.25, this.difficultyMult || 1.0));
        rt.nextBurstAt = nowSec + Math.max(0.5, (c.burstDelaySec ?? 3.5) * gapScale);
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
      const effR = getEffectiveClusterRadius(c);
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
        const effRadius = getEffectiveClusterRadius(c);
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
}
