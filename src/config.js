import * as THREE from 'three';

// Compact tiny-planet base radius (scaled live by BASE_SHIP_STATS.worldScale)
export const BASE_PLANET_RADIUS = 64;

// Islands distributed around the 3D sphere using unit direction vectors!
// Note: Player spawns near the North Pole (0, 1, 0), so Island 0 is immediately visible nearby.
function norm(x, y, z) {
  return new THREE.Vector3(x, y, z).normalize();
}

const BASE_ISLANDS = [
  // Single cozy lighthouse harbor island on the ocean planet
  { dir: norm(0.42, 0.78, -0.46), radius: 17, height: 12, hasLighthouse: true, palms: 7, name: 'Harbor Port', color: '#facc15', boardFrac: [0, 0] },
];

export const ISLANDS = [...BASE_ISLANDS];

function fibSphereDir(i, n, yawOffset = 0.4) {
  const y = 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const phi = i * 2.399963229728653 + yawOffset;
  return norm(Math.cos(phi) * r, y, Math.sin(phi) * r);
}

const CRAZY_ISLAND_DEFS = [
  { radius: 17, height: 12, hasLighthouse: true, palms: 7, name: 'Harbor Port', theme: 'harbor', color: '#facc15', boardFrac: [-0.66, -0.62] },
  { radius: 13, height: 10, hasLighthouse: false, palms: 5, name: 'Foundry Atoll', theme: 'foundry', color: '#fb923c', boardFrac: [0.64, -0.64] },
  { radius: 12, height: 9, hasLighthouse: false, palms: 6, name: 'Coral Lagoon', theme: 'lagoon', color: '#38bdf8', boardFrac: [-0.70, 0.48] },
  { radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Watchtower Rock', theme: 'citadel', color: '#c084fc', boardFrac: [0.06, 0.72] },
  { radius: 13, height: 9, hasLighthouse: false, palms: 8, name: 'Emerald Cay', theme: 'garden', color: '#4ade80', boardFrac: [0.68, 0.56] },
  { radius: 12, height: 10, hasLighthouse: false, palms: 5, name: "Smuggler's Cove", theme: 'market', color: '#f472b6', boardFrac: [0.14, -0.14] },
  { radius: 11, height: 10, hasLighthouse: false, palms: 5, name: 'Suncrest Bastion', theme: 'citadel', color: '#fbbf24', boardFrac: [-0.28, 0.28] },
  { radius: 11, height: 9, hasLighthouse: false, palms: 6, name: 'Cobalt Shoals', theme: 'lagoon', color: '#60a5fa', boardFrac: [-0.14, -0.68] },
  { radius: 12, height: 10, hasLighthouse: false, palms: 5, name: 'Saffron Bay', theme: 'market', color: '#f59e0b', boardFrac: [0.62, 0.04] },
  { radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Obsidian Reef', theme: 'foundry', color: '#f87171', boardFrac: [-0.54, 0.02] },
  { radius: 12, height: 9, hasLighthouse: false, palms: 6, name: 'Ambergris Key', theme: 'garden', color: '#34d399', boardFrac: [-0.36, 0.68] },
  { radius: 13, height: 11, hasLighthouse: false, palms: 7, name: 'Starlight Isle', theme: 'harbor', color: '#a78bfa', boardFrac: [0.36, -0.36] },
  { radius: 12, height: 10, hasLighthouse: false, palms: 5, name: 'Crescent Atoll', theme: 'lagoon', color: '#22d3ee', boardFrac: [0.34, 0.28] },
  { radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Crimson Cliffs', theme: 'foundry', color: '#fb7185', boardFrac: [-0.38, -0.34] },
  { radius: 12, height: 9, hasLighthouse: false, palms: 6, name: 'Driftwood Key', theme: 'garden', color: '#a3e635', boardFrac: [0.24, -0.66] },
  { radius: 11, height: 10, hasLighthouse: false, palms: 5, name: 'Gale Point', theme: 'citadel', color: '#93c5fd', boardFrac: [-0.68, -0.26] },
  { radius: 12, height: 10, hasLighthouse: false, palms: 6, name: 'Pearl Haven', theme: 'market', color: '#f9a8d4', boardFrac: [0.40, 0.66] },
  { radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Tempest Spire', theme: 'citadel', color: '#c4b5fd', boardFrac: [-0.06, 0.38] },
];

export const CRAZY_ISLANDS = CRAZY_ISLAND_DEFS.map((def, i) => ({
  ...def,
  dir: fibSphereDir(i, CRAZY_ISLAND_DEFS.length),
}));

export function setActiveIslandMode(mode = 'skirmish') {
  const src = mode === 'crazy' ? CRAZY_ISLANDS : BASE_ISLANDS;
  ISLANDS.length = 0;
  ISLANDS.push(...src);
}

export function getActiveIslands(mode = 'skirmish') {
  return mode === 'crazy' ? CRAZY_ISLANDS : BASE_ISLANDS;
}

// Deliberately slow naval movement and slow arcing cannonballs
export const DEFAULT_SHIP_STATS = {
  maxHp: 100,
  worldScale: 1.0,        // Planet radius multiplier (0.55x to 2.2x)
  waterPatternScale: 1.0, // Voronoi ocean pattern scale multiplier (0.05x to 2.5x)
  waterPatternBlend: 1.0, // 1st-layer Voronoi caustic color blend (0.0 to 2.0)
  waterFoamScale: 1.0,    // 2nd-layer ocean swell & foam pattern scale (0.05x to 2.5x)
  waterSwellBlend: 1.0,   // 2nd-layer ocean swell/crest color blend (0.0 to 2.0)
  waterFoamAmount: 1.0,   // 2nd-layer whitecap foam blend (0.0 to 2.0)
  shipSpeed: 7.2,         // Player & ally sailing speed (units/sec)
  enemySpeed: 7.2,        // Enemy AI sailing speed (units/sec)
  turnRate: 0.72,         // Deliberate rudder turning (rad/sec)
  splashMinAngle: 20,     // Min continuous turning angle (degrees) while boosting before drift splash triggers
  splashDuration: 1.25,   // How long each drift splash curtain lingers to block flames (s)
  splashMaxBurst: 1.35,   // Max continuous duration of a single splash burst (s)
  splashCooldown: 0.9,    // Cooldown after a burst before another splash can trigger (s)
  splashRadius: 5.2,      // Flame-blocking & wave-attack radius of each drift splash wall segment
  splashStunDuration: 2.8,// Seconds an enemy ship is stunned when hit by a drift splash wave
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
  octopusHp: 95,          // Octopus base HP
  octopusSpeed: 3.8,      // Octopus movement speed
  octopusDamage: 28,      // Octopus tentacle slam damage
  smallBombHp: 14,        // Small bomb fish HP
  smallBombSpeed: 6.2,    // Small bomb fish speed
  smallBombDamage: 28,    // Small bomb fish explosion damage
  smallBombBlastRadius: 7.8, // Small bomb fish blast radius
  largeBombHp: 52,        // Large bomb fish HP
  largeBombSpeed: 4.4,    // Large bomb fish speed
  largeBombDamage: 44,    // Large bomb fish explosion damage
  largeBombBlastRadius: 12.5, // Large bomb fish blast radius
  fishSchoolSpeed: 16.5,  // Fish school dart speed
  fishSchoolDamage: 18,   // Fish school ram damage
  electricEelHp: 68,      // Jumping electric eel HP
  electricEelSpeed: 1.0,  // Jumping electric eel leap speed multiplier
  electricEelDamage: 24,  // Electric eel launch/landing AoE shock damage
  electricEelShockRadius: 7.2, // Electric eel AoE shock radius at launch & landing zones
  electricEelTelegraph: 1.4,   // Seconds launch & landing zones telegraph before jumping out of water
  electricEelJumpRange: 28,    // Max leap distance (m)
  electricEelJumpHeight: 13.0, // Peak jump arc height (m)
  electricEelRestSec: 2.2,     // Seconds submerged between jumps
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
  enableElectricEel: true,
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
  crazyMasterTime: 60,    // Crazy Delivery starting unified clock (s)
  crazyTimeMult: 1.28,    // Crazy Delivery contract timer multiplier
  crazyFlatBuffer: 10,    // Crazy Delivery flat safety buffer (s)
  crazyTopology: 'sphere',// Crazy Delivery topology ('sphere' | 'board')
  crazyUseDifficultyCurve: true, // When true, master Difficulty curve scales all Spawn Map clusters & overrides individual curves
  crazySpecialEvery: 2,   // Spawn a Special Mission on the Sea Chart every N deliveries
  crazyDefenseDuration: 28,// Island Defense siege duration (seconds)
  crazyDefenseHarborHp: 100,// Island Defense harbor HP pool
  crazySpikeClusters: 3,  // Crazy Delivery number of spike-wall clusters
  crazySpikeClusterRadius: 24, // Crazy Delivery cluster area radius
  crazySpikeWallCount: 4, // Crazy Delivery rotating spike walls per cluster
  crazySpikeWallScale: 1.0, // Crazy Delivery spike wall scale multiplier
  crazySwitchCount: 2,    // Crazy Delivery broadside switch buttons per cluster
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
  crazy: 'CRAZY DELIVERY',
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
  crazy: {
    worldScale: 3.1,
    shipSpeed: 9.6,
    turnRate: 2.8,
    enemyCount: 7,
    uberCargoDrag: 0.025,
    uberCargoElasticity: 0.45,
  },
};

export const DIFFICULTY_CURVE_STEPS = 30;

// Extensible difficulty curve registry: add a new entry here to automatically
// expose a new curve channel in the Debug -> CURVES graph editor.
export const DIFFICULTY_CURVE_DEFS = [
  {
    id: 'difficulty',
    label: 'Difficulty',
    color: '#fb7185',
    min: 0.25,
    max: 3.0,
    step: 0.05,
    defaultPoints: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    crazyPoints: [1.0, 1.2, 1.4, 1.65, 1.9, 2.15, 2.4, 2.65, 2.85, 3.0],
  },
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
  { id: 'electricEel', icon: '⚡', label: 'Electric Eel', color: '#22d3ee', defaultStage: 1, uberStage: 3, defaultInterval: -1 },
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
    const src =
      mode === 'uber' && def.uberPoints
        ? def.uberPoints
        : mode === 'crazy' && def.crazyPoints
          ? def.crazyPoints
          : def.defaultPoints;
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
