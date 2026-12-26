import {
  BASE_SHIP_STATS,
  CRAZY_ISLANDS,
  DIFFICULTY_CURVE_DEFS,
  ENEMY_UNLOCK_DEFS,
  MODE_DEFAULT_OVERRIDES,
  MODE_LABELS,
  getActiveIslands,
  getDifficultyCurveValue,
} from '../config.js';

export const DEFAULT_SHIP_BEHAVIOR = {
  idealRangeFrac: 0.65,
  retreatWeight: -0.65,
  minThrottle: 0.72,
  buoyRange: 22,
  ignoreBuoyEnemyDist: 16,
  bomberSafeDist: false,
  avoidBlastZones: false,
  interceptObjectiveRange: 0,
  cargoInterceptRangeFrac: null,
  cargoInterceptThrottle: null,
  harborBiasWeight: 0,
};

const ALL_CURVE_CHANNELS = ['spawnRate', 'enemyHp', 'enemySpeed', 'enemyFireRate', 'spawnTiming'];
const CRAZY_CURVE_CHANNELS = ['difficulty', 'spawnRate', 'enemyHp', 'enemySpeed', 'enemyFireRate', 'spawnTiming'];
const ALL_SPAWN_TYPES = [
  'reef',
  'spikeWall',
  'mortarFort',
  'volcano',
  'smallBombFish',
  'largeBombFish',
  'octopus',
  'fishSchool',
  'electricEel',
  'sawShark',
  'pirate',
  'ironclad',
];

/**
 * Declarative per-mode configuration registry.
 * Adding a new game mode only requires adding one self-contained entry here
 * (plus an optional custom controller if it has bespoke mission mechanics).
 */
export const MODE_CONFIGS = {
  skirmish: {
    id: 'skirmish',
    label: MODE_LABELS.skirmish,
    world: {
      defaultTopology: 'sphere',
      allowTopologyToggle: false,
      waterPalette: 'classic',
      islandMode: 'skirmish',
      defaultWorldScale: 1.0,
    },
    gameplay: {
      allyCount: 2,
      bomberMode: false,
      waveAutoSpawn: true,
      waveEnemyGrowth: 2,
      startToast: 'FLEET SKIRMISH — SNATCH PRIZES OFF MONSTERS BEFORE THEY SINK!',
      toastColor: '#fbbf24',
    },
    monsterLoot: {
      enabled: true,
      disableAmbientUpgrades: true,
      gemGauge: true,
    },
    enemyBehavior: {
      ship: { ...DEFAULT_SHIP_BEHAVIOR },
      monster: {
        useSpawnField: false,
        ambientScale: 1.0,
      },
    },
    curves: {
      stageLabel: 'WAVE',
      channels: ALL_CURVE_CHANNELS,
      supportsMasterDifficulty: false,
    },
    spawnMap: {
      enabled: false,
      storageKey: 'broadside_spawn_map_v2_skirmish',
      savedSlotKey: 'broadside_spawn_map_saved_v1_skirmish',
      allowedTypes: ALL_SPAWN_TYPES,
      defaultSeed: 10101,
    },
  },

  solo: {
    id: 'solo',
    label: MODE_LABELS.solo,
    world: {
      defaultTopology: 'sphere',
      allowTopologyToggle: false,
      waterPalette: 'classic',
      islandMode: 'solo',
      defaultWorldScale: 1.0,
    },
    gameplay: {
      allyCount: 0,
      bomberMode: false,
      waveAutoSpawn: true,
      waveEnemyGrowth: 1,
      startToast: 'SOLO CAPTAIN — SURVIVE THE ARMADA ALONE!',
      toastColor: '#7dd3fc',
    },
    enemyBehavior: {
      ship: {
        ...DEFAULT_SHIP_BEHAVIOR,
        idealRangeFrac: 0.58,
        minThrottle: 0.86,
        buoyRange: 13,
        ignoreBuoyEnemyDist: 28,
      },
      monster: {
        useSpawnField: false,
        ambientScale: 1.0,
      },
    },
    curves: {
      stageLabel: 'WAVE',
      channels: ALL_CURVE_CHANNELS,
      supportsMasterDifficulty: false,
    },
    spawnMap: {
      enabled: false,
      storageKey: 'broadside_spawn_map_v2_solo',
      savedSlotKey: 'broadside_spawn_map_saved_v1_solo',
      allowedTypes: ALL_SPAWN_TYPES,
      defaultSeed: 20202,
    },
  },

  bomber: {
    id: 'bomber',
    label: MODE_LABELS.bomber,
    world: {
      defaultTopology: 'board',
      allowTopologyToggle: false,
      waterPalette: 'bomber',
      islandMode: 'bomber',
      defaultWorldScale: 1.0,
    },
    gameplay: {
      allyCount: 0,
      bomberMode: true,
      waveAutoSpawn: true,
      waveEnemyGrowth: 1,
      startToast: 'BOMBER SEA — USE COVER TO SURVIVE YOUR OWN BLASTS!',
      toastColor: '#facc15',
    },
    enemyBehavior: {
      ship: {
        ...DEFAULT_SHIP_BEHAVIOR,
        idealRangeFrac: 0.88,
        retreatWeight: -0.9,
        bomberSafeDist: true,
        avoidBlastZones: true,
      },
      monster: {
        useSpawnField: false,
        ambientScale: 1.0,
      },
    },
    curves: {
      stageLabel: 'WAVE',
      channels: ALL_CURVE_CHANNELS,
      supportsMasterDifficulty: false,
    },
    spawnMap: {
      enabled: false,
      storageKey: 'broadside_spawn_map_v2_bomber',
      savedSlotKey: 'broadside_spawn_map_saved_v1_bomber',
      allowedTypes: ALL_SPAWN_TYPES,
      defaultSeed: 30303,
    },
  },

  uber: {
    id: 'uber',
    label: MODE_LABELS.uber,
    world: {
      defaultTopology: 'sphere',
      allowTopologyToggle: false,
      waterPalette: 'bomber',
      islandMode: 'uber',
      defaultWorldScale: 1.0,
    },
    gameplay: {
      allyCount: 0,
      bomberMode: false,
      waveAutoSpawn: false,
      waveEnemyGrowth: 1,
      startToast: 'UBER DELIVERY — TOW CARGO TO THE HARBOR & SURVIVE THE PIRATES!',
      toastColor: '#34d399',
    },
    enemyBehavior: {
      ship: {
        ...DEFAULT_SHIP_BEHAVIOR,
        cargoInterceptRangeFrac: 0.56,
        cargoInterceptThrottle: 0.86,
        harborBiasWeight: 0.25,
      },
      monster: {
        useSpawnField: false,
        ambientScale: null, // driven dynamically by spawnRate curve
      },
    },
    curves: {
      stageLabel: 'DELIVERY',
      channels: ALL_CURVE_CHANNELS,
      supportsMasterDifficulty: false,
    },
    spawnMap: {
      enabled: false,
      storageKey: 'broadside_spawn_map_v2_uber',
      savedSlotKey: 'broadside_spawn_map_saved_v1_uber',
      allowedTypes: ALL_SPAWN_TYPES,
      defaultSeed: 40404,
    },
  },

  crazy: {
    id: 'crazy',
    label: MODE_LABELS.crazy,
    world: {
      defaultTopology: 'sphere',
      allowTopologyToggle: true,
      waterPalette: 'bomber',
      islandMode: 'crazy',
      defaultWorldScale: MODE_DEFAULT_OVERRIDES.crazy?.worldScale || 3.1,
    },
    gameplay: {
      allyCount: 0,
      bomberMode: false,
      waveAutoSpawn: false,
      waveEnemyGrowth: 1,
      startToast: 'CRAZY DELIVERY — SAIL TO GLOWING HARBORS · SINK ENEMIES FOR HUNT × CASH!',
      toastColor: '#facc15',
    },
    enemyBehavior: {
      ship: {
        ...DEFAULT_SHIP_BEHAVIOR,
        idealRangeFrac: 0.58,
        minThrottle: 0.86,
        buoyRange: 13,
        ignoreBuoyEnemyDist: 16,
        interceptObjectiveRange: 62,
      },
      monster: {
        useSpawnField: true,
        ambientScale: 1.55,
      },
    },
    curves: {
      stageLabel: 'DELIVERY',
      channels: CRAZY_CURVE_CHANNELS,
      supportsMasterDifficulty: true,
    },
    spawnMap: {
      enabled: true,
      storageKey: 'broadside_spawn_map_v2_crazy',
      savedSlotKey: 'broadside_spawn_map_saved_v1',
      allowedTypes: ALL_SPAWN_TYPES,
      defaultSeed: 42077,
    },
    monsterLoot: {
      enabled: true,
      disableAmbientUpgrades: false,
      gemGauge: true,
    },
  },
};

export function getModeConfig(modeId = 'skirmish') {
  return MODE_CONFIGS[modeId] || MODE_CONFIGS.skirmish;
}

export function getModeIslands(modeId = 'skirmish') {
  const cfg = getModeConfig(modeId);
  return cfg.world.islandMode === 'crazy' ? CRAZY_ISLANDS : getActiveIslands(cfg.world.islandMode);
}

export function resolveModeTopology(modeId = 'skirmish', stats = BASE_SHIP_STATS) {
  const cfg = getModeConfig(modeId);
  if (cfg.world.allowTopologyToggle && stats?.crazyTopology === 'board') {
    return 'board';
  }
  return cfg.world.defaultTopology;
}

export function getModeCurveDefs(modeId = 'skirmish') {
  const cfg = getModeConfig(modeId);
  const allowed = new Set(cfg.curves?.channels || ALL_CURVE_CHANNELS);
  const filtered = DIFFICULTY_CURVE_DEFS.filter((d) => allowed.has(d.id));
  return filtered.length > 0 ? filtered : DIFFICULTY_CURVE_DEFS;
}

export function getModeEnemyUnlockDefs() {
  return ENEMY_UNLOCK_DEFS;
}

/**
 * Unified single-source curve evaluator for any mode.
 * Supports both per-channel curves and optional master Difficulty curve override.
 */
export function evaluateModeCurves(modeId = 'skirmish', stage = 1, stats = BASE_SHIP_STATS) {
  if (stats?.difficultyCurvesEnabled === false) {
    return {
      useMasterDifficulty: false,
      difficultyMult: 1.0,
      spawnRateMult: 1.0,
      hpMult: 1.0,
      speedMult: 1.0,
      damageMult: 1.0,
      fireRateMult: 1.0,
      timingMult: 1.0,
    };
  }
  const cfg = getModeConfig(modeId);
  const supportsMaster = Boolean(cfg.curves?.supportsMasterDifficulty);
  const useMasterDifficulty = supportsMaster && Boolean(stats?.crazyUseDifficultyCurve);

  if (useMasterDifficulty) {
    const diff = getDifficultyCurveValue('difficulty', stage);
    return {
      useMasterDifficulty: true,
      difficultyMult: diff,
      spawnRateMult: diff,
      hpMult: 0.7 + 0.3 * diff,
      speedMult: 0.85 + 0.15 * diff,
      damageMult: 0.75 + 0.25 * diff,
      fireRateMult: 0.8 + 0.2 * diff,
      timingMult: 1 / Math.sqrt(Math.max(0.25, diff)),
    };
  }

  // If mode supports master difficulty override (spawn-map driven) and override is OFF,
  // cluster stats rule directly without extra multiplier stacking.
  if (supportsMaster && cfg.spawnMap?.enabled) {
    return {
      useMasterDifficulty: false,
      difficultyMult: 1.0,
      spawnRateMult: 1.0,
      hpMult: 1.0,
      speedMult: 1.0,
      damageMult: 1.0,
      fireRateMult: 1.0,
      timingMult: 1.0,
    };
  }

  return {
    useMasterDifficulty: false,
    difficultyMult: 1.0,
    spawnRateMult: getDifficultyCurveValue('spawnRate', stage),
    hpMult: getDifficultyCurveValue('enemyHp', stage),
    speedMult: getDifficultyCurveValue('enemySpeed', stage),
    damageMult: 1.0,
    fireRateMult: getDifficultyCurveValue('enemyFireRate', stage),
    timingMult: getDifficultyCurveValue('spawnTiming', stage),
  };
}
