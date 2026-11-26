export const ARENA_RADIUS = 135;

export const ISLANDS = [
  // Prominent northeast rocky island with lighthouse (inspired by screenshot)
  { x: 78, z: -72, radius: 26, height: 15, hasLighthouse: true, palms: 9 },
  // Southwest reef island
  { x: -84, z: 68, radius: 19, height: 10, hasLighthouse: false, palms: 6 },
  // Northwest rocky outcrop
  { x: -72, z: -76, radius: 15, height: 9, hasLighthouse: false, palms: 4 },
  // Southeast small islet
  { x: 82, z: 72, radius: 14, height: 8, hasLighthouse: false, palms: 4 },
];

// Deliberately slow naval movement and slow arcing cannonballs
export const DEFAULT_SHIP_STATS = {
  maxHp: 100,
  shipSpeed: 7.2,         // Player & ally sailing speed (units/sec)
  enemySpeed: 7.2,        // Enemy AI sailing speed (units/sec)
  turnRate: 0.72,         // Deliberate rudder turning (rad/sec)
  reloadTime: 2.6,        // Default seconds between broadsides per side
  ballSpeed: 21.0,        // Cannonball horizontal speed
  cannonCount: 2,         // Cannons per side (port & starboard)
  blastRadius: 4.2,       // Default ocean splash explosion radius
  cannonRange: 34.0,      // Default max horizontal travel distance
  damage: 16,             // Base direct/splash damage per cannonball
  enemyCount: 7,          // Target enemy count in wave
  chargeSpeed: 1.25,      // Power bar oscillation speed (sweeps/sec)
  godMode: false,         // Invincible player flagship toggle
};

export const DEBUG_STORAGE_KEY = 'broadside_debug_tuning_v1';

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
};

export const ITEM_LIST = Object.values(ITEM_TYPES);
