import * as THREE from 'three';

// Compact tiny-planet base radius (scaled live by BASE_SHIP_STATS.worldScale)
export const BASE_PLANET_RADIUS = 64;

// Islands distributed around the 3D sphere using unit direction vectors!
// Note: Player spawns near the North Pole (0, 1, 0), so Island 0 is immediately visible nearby.
function norm(x, y, z) {
  return new THREE.Vector3(x, y, z).normalize();
}

export const ISLANDS = [
  // Single cozy lighthouse harbor island on the ocean planet
  { dir: norm(0.42, 0.78, -0.46), radius: 17, height: 12, hasLighthouse: true, palms: 7 },
];

// Deliberately slow naval movement and slow arcing cannonballs
export const DEFAULT_SHIP_STATS = {
  maxHp: 100,
  worldScale: 1.0,        // Planet radius multiplier (0.55x to 2.2x)
  waterPatternScale: 1.0, // Voronoi ocean pattern scale multiplier (0.35x to 2.5x)
  shipSpeed: 7.2,         // Player & ally sailing speed (units/sec)
  enemySpeed: 7.2,        // Enemy AI sailing speed (units/sec)
  turnRate: 0.72,         // Deliberate rudder turning (rad/sec)
  splashMinAngle: 35,     // Min continuous turning angle (degrees) while boosting before drift splash triggers
  splashDuration: 0.55,   // How long each drift splash curtain lingers to block flames (s)
  splashMaxBurst: 0.85,   // Max continuous duration of a single splash burst (s)
  splashCooldown: 1.4,    // Cooldown after a burst before another splash can trigger (s)
  splashRadius: 2.8,      // Flame-blocking radius of each drift splash wall segment
  splashStunDuration: 2.5,// Seconds an enemy ship is stunned when hit by a drift splash wave
  reloadTime: 2.6,        // Default seconds between broadsides per side (player)
  enemyReloadTime: 2.6,   // Default seconds between broadsides per side (enemy)
  ballSpeed: 21.0,        // Player & ally cannonball horizontal speed
  enemyBallSpeed: 21.0,   // Enemy cannonball horizontal speed
  cannonScale: 1.0,       // Visual scale multiplier for ship cannons & cannonballs (0.5x - 2.5x)
  cannonCount: 2,         // Cannons per side (port & starboard)
  blastRadius: 4.2,       // Default ocean splash explosion radius
  cannonRange: 34.0,      // Default max horizontal travel distance
  damage: 16,             // Base direct/splash damage per cannonball
  enemyCount: 7,          // Target enemy count in wave
  enemyBaseHp: 75,        // Enemy ship initial life (HP) on Wave 1
  enemyHpPerWave: 15,     // Additional enemy ship HP per wave
  ironcladSpeed: 3.8,     // Ironclad Galleon base sailing speed (units/sec)
  ironcladReloadTime: 2.6,// Ironclad Galleon broadside reload time (s)
  ironcladCannonMin: 4,   // Ironclad Galleon min cannons per broadside
  ironcladCannonMax: 6,   // Ironclad Galleon max cannons per broadside
  ironcladHp: 165,        // Ironclad Galleon base energy / HP
  ironcladBallSpeed: 21.0,// Ironclad Galleon cannonball horizontal speed
  ironcladShotPattern: 'linear', // linear | staggered | wedge | diagonal | ripple | random
  ironcladPatternSpread: 0.26,   // Depth spread ratio for staggered/wedge/diagonal shots
  ironcladFanSpread: 0.16,       // Lateral fan angle step per cannon (radians)
  chargeSpeed: 1.25,      // Power bar oscillation speed (sweeps/sec)
  octopusDelay: 2.0,      // Seconds red warning circle shows before octopus tentacle erupts
  turtleCount: 5,         // Colossal sea turtles roaming the Bomber Sea arena
  turtleSpeed: 2.2,       // Base turtle swim speed (units/sec)
  icebergCount: 7,        // Drifting & fixed icebergs in the Bomber Sea arena
  bomberBlastRadius: 7.0, // Base 1-unit explosion radius in Bomber Sea mode
  bomberFuse: 0.0,        // Optional floating bomb fuse delay after water impact (seconds)
  bomberSpreadSpeed: 1.0, // Multiplier for volcanic flame expansion speed (0.25x - 3.0x)
  debugBlastGrid: false,  // Show 72-ray radial spiderweb debug grid instead of volcanic explosion
  rainEnabled: true,      // Toggle localized cloud rain & water ripples
  godMode: false,         // Invincible player flagship toggle
  enableEnemyShips: true,
  enableSmallBombFish: true,
  enableLargeBombFish: true,
  enableFishSchools: true,
  enableOctopus: true,
  uberCargoCount: 8,      // Max free-floating cargo crates in Uber Delivery
  uberMaxCargo: 7,        // Base max cargo capacity player can tow (mission = maxCargo - 4)
  uberCargoSpacing: 4.6,  // Follow distance between towed cargo trailers
  uberCargoDrag: 0.035,   // Speed penalty per towed crate (0 - 0.12)
  uberCargoElasticity: 0.35, // Spring elasticity of towed cargo chain (0 = rigid, 1 = bouncy)
  uberWaveInterval: 45,   // Seconds between hard enemy waves in Uber Delivery
  uberBoostDuration: 6.0, // Duration of Speed Boost pickup (seconds)
  uberBoostMult: 1.55,    // Speed multiplier while Speed Boost is active
  uberVipBonus: 0.30,     // Bonus multiplier per delivered VIP Cargo crate (+30%)
  uberVipTimeSec: 10,     // Extra time (s) granted per required VIP package
  uberTimeBufferMult: 1.25,// Multiplier on estimated route travel time
  uberTimeBufferFlat: 12, // Flat safety buffer (s) added to each shipment timer
  itemSpawnInterval: 4.5, // Seconds between item buoy spawns
  maxAmbientItems: 14,    // Max ambient item buoys on the ocean at once
  enemyDropChance: 1.0,   // Probability (0-1) a sunk enemy ship drops an item
  weightRepair: 0.45,     // Spawn weight for Hull Timber (repair)
  weightWaveBomb: 0.35,   // Spawn weight for Wave Bomb
  enableItemShipSpeed: true,
  enableItemFireRate: true,
  enableItemBallSpeed: true,
  enableItemCannonCount: true,
  enableItemBlastRadius: true,
  enableItemCannonRange: true,
  enableItemRepair: true,
  enableItemWaveBomb: true,
  enableItemBomberFire: true,
  enableItemBomberCount: true,
  enableItemTimeBomb: true,
};

export const DEBUG_STORAGE_KEY = 'broadside_debug_tuning_v2';

export const MODE_LABELS = {
  skirmish: 'FLEET SKIRMISH',
  solo: 'SOLO CAPTAIN',
  bomber: 'BOMBER SEA',
  uber: 'UBER DELIVERY',
};

// Optional per-mode default overrides (add new modes here!)
export const MODE_DEFAULT_OVERRIDES = {
  skirmish: {},
  solo: {},
  bomber: {},
  uber: {
    enemyCount: 3,
    enableOctopus: false,
  },
};

export const DIFFICULTY_CURVE_STEPS = 30;

// Extensible difficulty curve registry: add a new entry here to automatically
// expose a new curve channel in the Debug -> CURVES graph editor.
export const DIFFICULTY_CURVE_DEFS = [
  {
    id: 'spawnRate',
    label: 'Spawn Rate',
    color: '#38bdf8',
    min: 0.1,
    max: 2.5,
    step: 0.05,
    defaultPoints: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    uberPoints: [0.4, 0.6, 0.8, 1.0, 1.0, 1.1, 1.15, 1.2, 1.25, 1.3],
  },
  {
    id: 'enemyHp',
    label: 'Enemy HP',
    color: '#f87171',
    min: 0.2,
    max: 3.0,
    step: 0.05,
    defaultPoints: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
  },
  {
    id: 'enemySpeed',
    label: 'Enemy Speed',
    color: '#facc15',
    min: 0.4,
    max: 2.2,
    step: 0.05,
    defaultPoints: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
  },
  {
    id: 'enemyFireRate',
    label: 'Fire Rate',
    color: '#c084fc',
    min: 0.4,
    max: 2.5,
    step: 0.05,
    defaultPoints: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
  },
  {
    id: 'spawnTiming',
    label: 'Spawn Timing',
    color: '#2dd4bf',
    min: 0.4,
    max: 2.0,
    step: 0.05,
    defaultPoints: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
  },
];

export const ENEMY_UNLOCK_DEFS = [
  { id: 'enemyShip', icon: '⛵', label: 'Pirate Ship', color: '#facc15', defaultStage: 1, defaultInterval: -1 },
  { id: 'smallBombFish', icon: '💣', label: 'Small Bomb', color: '#fb923c', defaultStage: 1, defaultInterval: -1 },
  { id: 'largeBombFish', icon: '💥', label: 'Large Bomb', color: '#f87171', defaultStage: 1, uberStage: 2, defaultInterval: -1 },
  { id: 'fishSchool', icon: '🐟', label: 'Fish School', color: '#38bdf8', defaultStage: 1, defaultInterval: -1 },
  { id: 'octopus', icon: '🐙', label: 'Octopus', color: '#c084fc', defaultStage: 1, uberStage: 4, defaultInterval: -1 },
  { id: 'ironclad', icon: '🛡', label: 'Ironclad', color: '#94a3b8', defaultStage: 3, uberStage: 3, defaultInterval: 2 },
];

export function getDefaultEnemyUnlocks(mode = 'skirmish') {
  const map = {};
  for (const def of ENEMY_UNLOCK_DEFS) {
    map[def.id] = mode === 'uber' && def.uberStage ? def.uberStage : def.defaultStage;
  }
  return map;
}

export function getDefaultEnemyIntervals() {
  const map = {};
  for (const def of ENEMY_UNLOCK_DEFS) {
    map[def.id] = def.defaultInterval ?? -1;
  }
  return map;
}

export function getDefaultDifficultyCurves(mode = 'skirmish') {
  const curves = {};
  for (const def of DIFFICULTY_CURVE_DEFS) {
    const src = mode === 'uber' && def.uberPoints ? def.uberPoints : def.defaultPoints;
    curves[def.id] = src.slice(0, DIFFICULTY_CURVE_STEPS);
    while (curves[def.id].length < DIFFICULTY_CURVE_STEPS) {
      curves[def.id].push(curves[def.id][curves[def.id].length - 1] ?? 1.0);
    }
  }
  return curves;
}

export const BASE_SHIP_STATS = {
  ...DEFAULT_SHIP_STATS,
  difficultyCurves: getDefaultDifficultyCurves('skirmish'),
  enemyUnlockStage: getDefaultEnemyUnlocks('skirmish'),
  enemySpawnInterval: getDefaultEnemyIntervals(),
};

export function isEnemyUnlocked(enemyId, stage = 1) {
  const s = Math.max(1, Math.round(stage));
  const req = BASE_SHIP_STATS.enemyUnlockStage?.[enemyId] ?? 1;
  if (s < req) return false;
  const interval = BASE_SHIP_STATS.enemySpawnInterval?.[enemyId] ?? -1;
  if (interval > 0) {
    return (s - req) % interval === 0;
  }
  return true;
}

export function getDifficultyCurveValue(curveId, stage = 1) {
  const arr = BASE_SHIP_STATS.difficultyCurves?.[curveId];
  if (!Array.isArray(arr) || arr.length === 0) return 1.0;
  const idx = Math.max(0, Math.min(arr.length - 1, Math.round(stage) - 1));
  const v = arr[idx];
  return typeof v === 'number' && Number.isFinite(v) ? v : 1.0;
}

export function getModeDefaults(mode = 'skirmish') {
  return {
    ...DEFAULT_SHIP_STATS,
    ...(MODE_DEFAULT_OVERRIDES[mode] || {}),
    difficultyCurves: getDefaultDifficultyCurves(mode),
    enemyUnlockStage: getDefaultEnemyUnlocks(mode),
    enemySpawnInterval: getDefaultEnemyIntervals(),
  };
}

export function getDebugStorageKey(mode = 'skirmish') {
  return `${DEBUG_STORAGE_KEY}_${mode}`;
}

export function loadModeDebugStats(mode = 'skirmish') {
  const defaults = getModeDefaults(mode);
  Object.assign(BASE_SHIP_STATS, defaults);
  try {
    if (typeof localStorage === 'undefined') return;
    const raw =
      localStorage.getItem(getDebugStorageKey(mode)) ??
      localStorage.getItem(DEBUG_STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      for (const key of Object.keys(defaults)) {
        if (key === 'difficultyCurves' || key === 'enemyUnlockStage' || key === 'enemySpawnInterval') continue;
        if (typeof saved[key] === typeof defaults[key]) {
          BASE_SHIP_STATS[key] = saved[key];
        }
      }
      if (saved.enemySpawnInterval && typeof saved.enemySpawnInterval === 'object') {
        for (const def of ENEMY_UNLOCK_DEFS) {
          const val = saved.enemySpawnInterval[def.id];
          if (typeof val === 'number' && Number.isFinite(val)) {
            BASE_SHIP_STATS.enemySpawnInterval[def.id] = val <= 0 ? -1 : Math.round(val);
          }
        }
      }
      if (saved.enemyUnlockStage && typeof saved.enemyUnlockStage === 'object') {
        for (const def of ENEMY_UNLOCK_DEFS) {
          const val = saved.enemyUnlockStage[def.id];
          if (typeof val === 'number' && Number.isFinite(val)) {
            BASE_SHIP_STATS.enemyUnlockStage[def.id] = Math.max(
              1,
              Math.min(DIFFICULTY_CURVE_STEPS, Math.round(val))
            );
          }
        }
      }
      if (saved.difficultyCurves && typeof saved.difficultyCurves === 'object') {
        for (const def of DIFFICULTY_CURVE_DEFS) {
          const arr = saved.difficultyCurves[def.id];
          if (Array.isArray(arr) && arr.length > 0) {
            BASE_SHIP_STATS.difficultyCurves[def.id] = Array.from(
              { length: DIFFICULTY_CURVE_STEPS },
              (_, i) => {
                const rawVal = arr[Math.min(i, arr.length - 1)];
                const num = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : 1.0;
                return Math.max(def.min, Math.min(def.max, num));
              }
            );
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function saveModeDebugStats(mode = 'skirmish') {
  localStorage.setItem(getDebugStorageKey(mode), JSON.stringify(BASE_SHIP_STATS));
}

export function resetModeDebugStats(mode = 'skirmish') {
  Object.assign(BASE_SHIP_STATS, getModeDefaults(mode));
  try {
    localStorage.removeItem(getDebugStorageKey(mode));
  } catch {
    // ignore storage errors
  }
}

// Initial hydration for default mode
loadModeDebugStats('skirmish');

export const ITEM_TYPES = {
  shipSpeed: {
    id: 'shipSpeed',
    label: 'Wind Sail',
    toast: '+SHIP SPEED',
    color: '#38bdf8',
    hex: 0x38bdf8,
    symbol: '⛵',
    weight: 1.0,
    maxLevel: 8,
  },
  fireRate: {
    id: 'fireRate',
    label: 'Quick Loader',
    toast: '+CANNON RELOAD',
    color: '#facc15',
    hex: 0xfacc15,
    symbol: '⚡',
    weight: 1.0,
    maxLevel: 8,
  },
  ballSpeed: {
    id: 'ballSpeed',
    label: 'Swift Powder',
    toast: '+BALL SPEED',
    color: '#fb923c',
    hex: 0xfb923c,
    symbol: '☄',
    weight: 1.0,
    maxLevel: 8,
  },
  cannonCount: {
    id: 'cannonCount',
    label: 'Extra Cannon',
    toast: '+1 CANNON / SIDE',
    color: '#f87171',
    hex: 0xf87171,
    symbol: '💣',
    weight: 0.85,
    maxLevel: 8,
  },
  blastRadius: {
    id: 'blastRadius',
    label: 'Mega Blast',
    toast: '+OCEAN BLAST SIZE',
    color: '#c084fc',
    hex: 0xc084fc,
    symbol: '💥',
    weight: 1.0,
    maxLevel: 8,
  },
  cannonRange: {
    id: 'cannonRange',
    label: 'Long Barrel',
    toast: '+CANNON RANGE',
    color: '#4ade80',
    hex: 0x4ade80,
    symbol: '🎯',
    weight: 1.0,
    maxLevel: 8,
  },
  repair: {
    id: 'repair',
    label: 'Hull Timber',
    toast: '+30 HULL REPAIR',
    color: '#2dd4bf',
    hex: 0x2dd4bf,
    symbol: '✚',
    weight: 0.45,
    maxLevel: 99,
  },
  waveBomb: {
    id: 'waveBomb',
    label: 'Wave Bomb',
    toast: '🌊 WAVE BOMB BLAST!',
    color: '#22d3ee',
    hex: 0x22d3ee,
    symbol: '🌊',
    weight: 0.35,
    maxLevel: 99,
  },
  bomberFire: {
    id: 'bomberFire',
    label: 'Blast Unit +1',
    toast: '🔥 +1 BLAST UNIT!',
    color: '#fb923c',
    hex: 0xfb923c,
    symbol: '🔥',
    weight: 1.2,
    maxLevel: 8,
    bomberOnly: true,
    bomberPool: true,
  },
  bomberCount: {
    id: 'bomberCount',
    label: 'Extra Cannon',
    toast: '💣 +1 ACTIVE CANNON!',
    color: '#facc15',
    hex: 0xfacc15,
    symbol: '💣',
    weight: 1.0,
    maxLevel: 6,
    bomberOnly: true,
    bomberPool: true,
  },
  timeBomb: {
    id: 'timeBomb',
    label: 'Time Bomb',
    toast: '⏱ TIME BOMB UNLOCKED (RIGHT-CLICK)!',
    color: '#38bdf8',
    hex: 0x38bdf8,
    symbol: '⏱',
    weight: 0.55,
    maxLevel: 1,
    bomberOnly: true,
    bomberPool: true,
  },
};

export const ITEM_LIST = Object.values(ITEM_TYPES).filter((t) => !t.bomberOnly);
export const BOMBER_ITEM_LIST = Object.values(ITEM_TYPES).filter((t) => t.bomberPool);
