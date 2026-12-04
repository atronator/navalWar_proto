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
  splashMinSpeed: 5.2,    // Min ship speed to kick up a hockey-stop drift splash shield
  splashMinAngle: 35,     // Min continuous turning angle (degrees) before drift splash triggers
  splashDuration: 0.55,   // How long each drift splash curtain lingers to block flames (s)
  splashMaxBurst: 0.85,   // Max continuous duration of a single splash burst (s)
  splashCooldown: 1.4,    // Cooldown after a burst before another splash can trigger (s)
  splashRadius: 2.8,      // Flame-blocking radius of each drift splash wall segment
  reloadTime: 2.6,        // Default seconds between broadsides per side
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
};

export const DEBUG_STORAGE_KEY = 'broadside_debug_tuning_v2';

export const BASE_SHIP_STATS = { ...DEFAULT_SHIP_STATS };

// Hydrate saved debug tuning settings from localStorage if present
try {
  const raw = typeof localStorage !== 'undefined' && localStorage.getItem(DEBUG_STORAGE_KEY);
  if (raw) {
    const saved = JSON.parse(raw);
    for (const key of Object.keys(DEFAULT_SHIP_STATS)) {
      if (typeof saved[key] === typeof DEFAULT_SHIP_STATS[key]) {
        BASE_SHIP_STATS[key] = saved[key];
      }
    }
  }
} catch {
  // ignore storage errors
}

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
