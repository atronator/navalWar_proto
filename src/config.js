import * as THREE from 'three';

// Compact tiny-planet base radius (scaled live by BASE_SHIP_STATS.worldScale)
export const BASE_PLANET_RADIUS = 64;

// Islands distributed around the 3D sphere using unit direction vectors!
// Note: Player spawns near the North Pole (0, 1, 0), so Island 0 is immediately visible nearby.
function norm(x, y, z) {
  return new THREE.Vector3(x, y, z).normalize();
}

export const MAX_WATER_ISLANDS = 48;

export const ISLAND_THEMES = {
  harbor: { label: 'Harbor', color: '#facc15', icon: '⚓' },
  foundry: { label: 'Foundry', color: '#fb923c', icon: '⚒️' },
  lagoon: { label: 'Lagoon', color: '#38bdf8', icon: '🐚' },
  citadel: { label: 'Citadel', color: '#c084fc', icon: '🏰' },
  garden: { label: 'Garden', color: '#4ade80', icon: '🌴' },
  market: { label: 'Market', color: '#f472b6', icon: '🏮' },
};

const BASE_ISLANDS = [
  // Single cozy lighthouse harbor island on the ocean planet
  { id: 'isl_base_harbor', dir: norm(0.42, 0.78, -0.46), radius: 17, height: 12, hasLighthouse: true, palms: 7, name: 'Harbor Port', theme: 'harbor', color: '#facc15', pierAngle: 0, seed: 0, boardFrac: [0, 0] },
];

export const ISLANDS = [...BASE_ISLANDS];

function fibSphereDir(i, n, yawOffset = 0.4) {
  const y = 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const phi = i * 2.399963229728653 + yawOffset;
  return norm(Math.cos(phi) * r, y, Math.sin(phi) * r);
}

export const CRAZY_ISLAND_DEFS = [
  { id: 'isl_harbor_port', radius: 17, height: 12, hasLighthouse: true, palms: 7, name: 'Harbor Port', theme: 'harbor', color: '#facc15', boardFrac: [-0.66, -0.62] },
  { id: 'isl_foundry_atoll', radius: 13, height: 10, hasLighthouse: false, palms: 5, name: 'Foundry Atoll', theme: 'foundry', color: '#fb923c', boardFrac: [0.64, -0.64] },
  { id: 'isl_coral_lagoon', radius: 12, height: 9, hasLighthouse: false, palms: 6, name: 'Coral Lagoon', theme: 'lagoon', color: '#38bdf8', boardFrac: [-0.70, 0.48] },
  { id: 'isl_watchtower_rock', radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Watchtower Rock', theme: 'citadel', color: '#c084fc', boardFrac: [0.06, 0.72] },
  { id: 'isl_emerald_cay', radius: 13, height: 9, hasLighthouse: false, palms: 8, name: 'Emerald Cay', theme: 'garden', color: '#4ade80', boardFrac: [0.68, 0.56] },
  { id: 'isl_smugglers_cove', radius: 12, height: 10, hasLighthouse: false, palms: 5, name: "Smuggler's Cove", theme: 'market', color: '#f472b6', boardFrac: [0.14, -0.14] },
  { id: 'isl_suncrest_bastion', radius: 11, height: 10, hasLighthouse: false, palms: 5, name: 'Suncrest Bastion', theme: 'citadel', color: '#fbbf24', boardFrac: [-0.28, 0.28] },
  { id: 'isl_cobalt_shoals', radius: 11, height: 9, hasLighthouse: false, palms: 6, name: 'Cobalt Shoals', theme: 'lagoon', color: '#60a5fa', boardFrac: [-0.14, -0.68] },
  { id: 'isl_saffron_bay', radius: 12, height: 10, hasLighthouse: false, palms: 5, name: 'Saffron Bay', theme: 'market', color: '#f59e0b', boardFrac: [0.62, 0.04] },
  { id: 'isl_obsidian_reef', radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Obsidian Reef', theme: 'foundry', color: '#f87171', boardFrac: [-0.54, 0.02] },
  { id: 'isl_ambergris_key', radius: 12, height: 9, hasLighthouse: false, palms: 6, name: 'Ambergris Key', theme: 'garden', color: '#34d399', boardFrac: [-0.36, 0.68] },
  { id: 'isl_starlight_isle', radius: 13, height: 11, hasLighthouse: false, palms: 7, name: 'Starlight Isle', theme: 'harbor', color: '#a78bfa', boardFrac: [0.36, -0.36] },
  { id: 'isl_crescent_atoll', radius: 12, height: 10, hasLighthouse: false, palms: 5, name: 'Crescent Atoll', theme: 'lagoon', color: '#22d3ee', boardFrac: [0.34, 0.28] },
  { id: 'isl_crimson_cliffs', radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Crimson Cliffs', theme: 'foundry', color: '#fb7185', boardFrac: [-0.38, -0.34] },
  { id: 'isl_driftwood_key', radius: 12, height: 9, hasLighthouse: false, palms: 6, name: 'Driftwood Key', theme: 'garden', color: '#a3e635', boardFrac: [0.24, -0.66] },
  { id: 'isl_gale_point', radius: 11, height: 10, hasLighthouse: false, palms: 5, name: 'Gale Point', theme: 'citadel', color: '#93c5fd', boardFrac: [-0.68, -0.26] },
  { id: 'isl_pearl_haven', radius: 12, height: 10, hasLighthouse: false, palms: 6, name: 'Pearl Haven', theme: 'market', color: '#f9a8d4', boardFrac: [0.40, 0.66] },
  { id: 'isl_tempest_spire', radius: 11, height: 11, hasLighthouse: false, palms: 4, name: 'Tempest Spire', theme: 'citadel', color: '#c4b5fd', boardFrac: [-0.06, 0.38] },
];

export const CRAZY_ISLANDS = CRAZY_ISLAND_DEFS.map((def, i) => ({
  ...def,
  dir: fibSphereDir(i, CRAZY_ISLAND_DEFS.length),
  pierAngle: (i * 1.45) % (Math.PI * 2),
  seed: i,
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
  worldScale: 1.0,        // Planet radius multiplier (0.55x to 12.0x)
  waterPatternScale: 1.0, // Bubble-web ocean pattern scale multiplier (0.05x to 2.5x)
  waterPatternBlend: 1.0, // Layer 1 surface bubble-web blend (0.0 to 2.0)
  waterSubCausticBlend: 1.0, // Layer 2 deeper underwater caustic web blend (0.0 to 2.0)
  waterFoamScale: 1.0,    // Ocean swell & whitecap foam scale (0.05x to 2.5x)
  waterSwellBlend: 1.0,   // Layer 3 ocean swell/crest color blend (0.0 to 2.0)
  waterFoamAmount: 1.0,   // Layer 4 whitecap foam blend (0.0 to 2.0)
  waterDepthPoolBlend: 0.0,     // Base ocean depth-pool mottling blend (0.0 to 2.0)
  waterWaveNormalStrength: 1.0, // 3D wave bump normal tilt / sun-shadow relief strength (0.0 to 2.0)
  waterSurfaceWebEnabled: true,
  waterSubCausticEnabled: true,
  waterSwellEnabled: true,
  waterFoamEnabled: true,
  waterGlareEnabled: true,
  waterDepthPoolsEnabled: false,
  waterWaveNormalsEnabled: true,
  waterCloudShadowEnabled: true,
  waterSunGlare: 1.0,     // Sun specular glint & sheen intensity (0.0 to 2.5)
  waterReflection: 0.52,  // PBR environment/sky reflection intensity (0.0 to 2.0)
  waterFresnel: 1.0,      // Fresnel grazing-angle sky reflection (0.0 to 2.5)
  waterRoughness: 0.28,   // Base water surface roughness (0.05 to 0.90; lower = sharper mirror glare)
  islandShoreWidth: 1.0,  // Island sandy beach apron & shallow lagoon width multiplier (0.0 to 2.2)
  islandShoreFoam: 1.15,  // Shoreline surf waves & foaming lap intensity (0.0 to 2.0)
  coralReefEnabled: true, // Toggle spiky coral reefs around island shallows
  coralReefDensity: 1.3,  // Density of spiky coral clusters ringing each island (0.0 to 2.5)
  coralReefScale: 1.0,    // Overall scale multiplier for spiky coral reefs (0.4 to 2.5)
  coralReefSpikiness: 1.0,// Elongation & sharpness of spiky coral prongs (0.4 to 2.4)
  coralReefVibrance: 1.0, // Tropical color vibrance of coral reefs (0.0 weathered stone to 1.8 vivid)
  shipSpeed: 7.2,         // Player & ally sailing speed (units/sec)
  enemySpeed: 7.2,        // Enemy AI sailing speed (units/sec)
  playerShipType: 'broadside', // 'broadside' | 'bowCannon'
  turnRate: 1.10,         // Rudder turning (rad/sec)
  hitInvulnDuration: 11.5,// Seconds player blinks & is immune after taking a normal hit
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
  octopusDelay: 2.0,      // Seconds warning circle shows before octopus legs slam down
  octopusHp: 95,          // Octopus base HP
  octopusSpeed: 3.8,      // Octopus movement speed
  octopusDamage: 28,      // Octopus tentacle slam damage
  octopusScale: 1.0,      // Octopus size multiplier (0.5x - 3.5x)
  smallBombHp: 14,        // Small bomb fish HP
  smallBombSpeed: 6.2,    // Small bomb fish speed
  smallBombDamage: 28,    // Small bomb fish explosion damage
  smallBombBlastRadius: 7.8, // Small bomb fish blast radius
  largeBombHp: 52,        // Large bomb fish HP
  largeBombSpeed: 4.4,    // Large bomb fish speed
  largeBombDamage: 44,    // Large bomb fish explosion damage
  largeBombBlastRadius: 12.5, // Large bomb fish blast radius
  fishSchoolSpeed: 11.5,  // Fish school forward leap speed (slower for readable arcs)
  fishSchoolDamage: 18,   // Fish school ram damage
  fishSchoolSpawnDelay: 0.85, // Fish school bubble telegraph delay before surfacing & charging (s)
  fishSchoolJumpHeight: 6.5,  // Peak leap height (m) — sail underneath when > 2.35m!
  fishSchoolJumpPeriod: 1.8,  // Seconds per full leap arc (longer = slower, more hangtime)
  fishSchoolMinCount: 5,      // Minimum fish per school set (variable 1..15)
  fishSchoolMaxCount: 9,      // Maximum fish per school set (variable 1..15)
  fishSchoolBubbleTrack: false, // Soft capped yaw tracking during early bubble delay (hard-locks before breach)
  bulletTurtlePackSize: 3,    // Giant Carrier Turtles surfacing together (2-4)
  bulletTurtleScale: 1.0,     // Visual & hitbox scale multiplier for Giant & Baby Turtles (0.5-2.5)
  bulletTurtleDistance: 24,   // Swim-along orbit distance around the player ship (m)
  bulletTurtleBabyCount: 6,   // Baby turtles arranged in an arc/circle on each back (3-12)
  bulletTurtleSpreadDeg: 35,  // Half-angle fan spread in degrees (0 = straight, 35 = ±35° fan, 180 = full 360°)
  bulletTurtleRingRadius: 2.6,// Launch ring radius of baby turtles on water (1.6-4.8)
  bulletTurtleBabySpeed: 18.5,// Baby turtle skimming bullet speed (m/s)
  bulletTurtleBabyDamage: 14, // Baby turtle collision damage
  bulletTurtleCycles: 2,      // Reappear cycles with fresh baby turtles (1-5)
  bulletTurtleLingerSec: 1.8, // Seconds Giant Turtles linger before diving (0.4-4.5)
  bulletTurtleHp: 48,         // Giant Carrier Turtle HP (shootable to cancel/stop cycles)
  electricEelHp: 68,      // Jumping electric eel HP
  electricEelSpeed: 1.0,  // Jumping electric eel leap speed multiplier
  electricEelDamage: 24,  // Electric eel launch/landing AoE shock damage
  electricEelShockRadius: 7.2, // Electric eel AoE shock radius at launch & landing zones
  electricEelTelegraph: 1.4,   // Seconds launch & landing zones telegraph before jumping out of water
  electricEelJumpRange: 28,    // Max leap distance (m)
  electricEelJumpHeight: 13.0, // Peak jump arc height (m)
  electricEelRestSec: 2.2,     // Seconds submerged between jumps
  electricEelMinSpacing: 22,   // Minimum distance between Electric Eels in a cluster / crossing lane (m)
  sawSharkHp: 56,              // Circular Saw Shark HP
  sawSharkFovDeg: 50,          // Front vision cone angle in degrees (blind behind!)
  sawSharkViewRange: 34,       // Max vision cone range (m)
  sawSharkSurfaceSec: 7.5,     // Seconds patrolling at surface before diving back down
  sawSharkSubmergeSec: 3.2,    // Seconds submerged between surface patrols
  sawSharkLockSec: 0.48,       // Lock-on telegraph delay before rocketing straight forward
  sawSharkRocketSpeed: 38,     // Straight-line rocket-torpedo charge speed (m/s)
  sawSharkDamage: 30,          // Saw Shark explosion damage
  sawSharkBlastRadius: 6.8,    // Saw Shark explosion blast radius (m)
  sawSharkPackSize: 3,         // Default cluster pack count per spawn
  sawSharkPackAlert: false,    // When true, alerted packmates swivel toward the spotted target
  sawSharkBooMode: false,      // When true, follows player ship like Mario's Boo (freezes when looked at!)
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
  enableSawShark: true,
  enableBulletTurtle: true,
  uberCargoCount: 8,      // Max free-floating cargo crates in Uber Delivery
  uberMaxCargo: 7,        // Base max cargo capacity player can tow (mission = maxCargo - 4)
  uberCargoSpacing: 4.6,  // Follow distance between towed cargo trailers
  uberCargoDrag: 0.035,   // Speed penalty per towed crate (0 - 0.12)
  uberCargoElasticity: 0,    // Spring elasticity of towed cargo chain (0 = rigid, 1 = bouncy)
  uberCargoSwing: 0.55,      // Centrifugal whip/drift swing on turns (0 = strict follow, 1 = wide water-ski whip)
  cargoWhipDamage: 55,       // Boosted cargo whip-slam & crescent wave damage
  cargoWhipWaveEnabled: true,// Release a crescent Surf Wave off the tail crate when cracking the whip
  cargoWhipWaveSize: 1.0,    // Scale of the released crescent Surf Wave (0.5 - 2.2)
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
  crazyDeliveryFireworks: true, // Launch 3D harbor fireworks on delivery completion
  crazyTopology: 'sphere',// Crazy Delivery topology ('sphere' | 'board')
  difficultyCurvesEnabled: true, // When false, all Difficulty Curves & unlock gates are bypassed (1.00x neutral)
  crazyUseDifficultyCurve: true, // When true, master Difficulty curve scales all Spawn Map clusters & overrides individual curves
  crazySpecialEvery: 2,   // Spawn a Special Mission on the Sea Chart every N deliveries
  neonBeaconChargeSec: 15.0, // Seconds to charge a Neon Beacon inside its ring
  neonOverdriveDuration: 9.0, // Base duration of Neon Overdrive (seconds)
  neonComboWindow: 5.5,   // Seconds before Neon kill combo resets
  neonFluxMult: 1.0,      // Multiplier on Neon Flux & Score gains
  wakeBowlSpeed: 36.0,    // Bowled Bomb Fish shell speed (m/s)
  wakeDizzySec: 7.5,      // Dizzy belly-up duration after splash/tap (s)
  wakeEelTowSec: 28.0,    // Towed Electric Eel tether duration (s)
  crazyDefenseDuration: 28,// Island Defense siege duration (seconds)
  crazyDefenseHarborHp: 100,// Island Defense harbor HP pool
  crazySpikeClusters: 3,  // Crazy Delivery number of spike-wall clusters
  crazySpikeClusterRadius: 24, // Crazy Delivery cluster area radius
  crazySpikeWallCount: 4, // Crazy Delivery rotating spike walls per cluster
  crazySpikeWallScale: 1.0, // Crazy Delivery spike wall scale multiplier
  crazySwitchCount: 2,    // Crazy Delivery broadside switch buttons per cluster
  itemSpawnInterval: 4.5, // Seconds between item buoy spawns
  maxAmbientItems: 14,    // Max ambient item buoys on the ocean at once
  monsterPrizeEveryN: 4,  // Every Nth spawned monster carries a grab-it-alive prize (in monsterLoot modes)
  monsterPairGemChance: 0.42, // Probability (0-1) a Sea Gem spawns between close monsters (excluding fish schools)
  monsterPairGemDist: 38, // Max distance (m) between two monsters to pair a Sea Gem between them
  monsterPairGemMax: 8,   // Max simultaneous active pair Sea Gems on the ocean
  smallBombGemChance: 1.0,    // Per-type gem chance multiplier (0-1)
  largeBombGemChance: 1.0,    // Per-type gem chance multiplier (0-1)
  octopusGemChance: 1.0,      // Per-type gem chance multiplier (0-1)
  electricEelGemChance: 1.0,  // Per-type gem chance multiplier (0-1)
  sawSharkGemChance: 1.0,     // Per-type gem chance multiplier (0-1)
  monsterPrizeMaxPowerUps: 2, // Max active power-up prizes at once (excess become Sea Gems)
  monsterPrizeBonusPoints: 250, // Score awarded per Sea Gem (plus fills Gem Roulette gauge!)
  gemRevealRange: 30,     // Distance (m) within which hidden monster/spike-wall gems reveal
  gemFillPerGem: 25,      // % added to Gem Gauge per collected gem (4 gems -> Roulette!)
  gemBarDecayRate: 2.2,   // % per second slow drain on Gem Gauge after grace period
  wheelFailChance: 0.15,  // Fraction (0-0.75) of main Treasure Wheel that is "BUST!" (Fail)
  gambleFailChance: 0.50, // Fraction (0-0.95) of Risk 2x Double-Down wheel that is "BUST!" (Fail)
  wheelGodModePct: 0.09,  // Wheel real-estate % for God Mode (Invincible) item (0-0.60)
  wheelGodModeDuration: 10, // Duration (s) of Wheel God Mode invincibility
  wheelFixCargoPct: 0.09, // Wheel real-estate % for Fix Cargo Damage item (0-0.60)
  wheelFillBoostPct: 0.10,// Wheel real-estate % for Fill Boost item (0-0.60)
  wheelTimePct: 0.11,     // Wheel real-estate % for Bonus Time item (0-0.60)
  wheelTimeAmount: 15,    // Seconds added by Wheel Bonus Time item
  wheelMagnetPct: 0.06,   // Wheel real-estate % for Gem & Sea Magnet item (0-0.60)
  wheelMagnetDuration: 14,// Duration (s) of Gem & Sea Magnet
  wheelWaveClearPct: 0.06,// Wheel real-estate % for Shockwave Clear item (0-0.60)
  wheelPerfectUpPct: 0.06,// Wheel real-estate % for Instant +1 Perfect Chain item (0-0.60)
  wheelTailwindPct: 0.06, // Wheel real-estate % for Super Tailwind item (0-0.60)
  wheelTailwindDuration: 10, // Duration (s) of Super Tailwind (+35% speed, zero cargo drag)
  wheelFreezeClockPct: 0.06, // Wheel real-estate % for Freeze Clock item (0-0.60)
  wheelFreezeClockDuration: 10, // Duration (s) of Freeze Clock (pauses Master + Bonus timers)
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
  neon: 'NEON MODE',
  wake: 'WAKE THE WORLD',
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
    turnRate: 3.6,
    enemyCount: 7,
    uberCargoDrag: 0.025,
    uberCargoElasticity: 0,
    uberCargoSwing: 0.55,
  },
  neon: {
    worldScale: 2.2,
    shipSpeed: 9.4,
    turnRate: 2.4,
    enemyCount: 6,
    hitInvulnDuration: 3.5,
  },
  wake: {
    worldScale: 1.9,
    shipSpeed: 9.2,
    turnRate: 2.6,
    splashMinAngle: 16,
    splashCooldown: 0.45,
    hitInvulnDuration: 4.5,
    enemyCount: 3,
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
  { id: 'sawShark', icon: '🦈', label: 'Saw Shark', color: '#f97316', defaultStage: 1, uberStage: 2, defaultInterval: -1 },
  { id: 'ironclad', icon: '🛡', label: 'Ironclad', color: '#94a3b8', defaultStage: 3, uberStage: 3, defaultInterval: 2 },
];

// Per-mode curve & enemy unlock overrides (add new modes cleanly by key!)
export const MODE_CURVE_OVERRIDES = {
  uber: {
    spawnRate: [0.4, 0.6, 0.8, 1.0, 1.0, 1.1, 1.15, 1.2, 1.25, 1.3],
  },
  crazy: {
    difficulty: [1.0, 1.2, 1.4, 1.65, 1.9, 2.15, 2.4, 2.65, 2.85, 3.0],
  },
  neon: {
    enemyHp: [1.0, 1.18, 1.38, 1.6, 1.85, 2.1, 2.35, 2.6, 2.85, 3.0],
    enemySpeed: [1.0, 1.06, 1.12, 1.18, 1.25, 1.32, 1.38, 1.45, 1.52, 1.6],
  },
};

export const MODE_UNLOCK_OVERRIDES = {
  uber: {
    largeBombFish: 2,
    sawShark: 2,
    electricEel: 3,
    ironclad: 3,
    octopus: 4,
  },
};

export function getDefaultEnemyUnlocks(mode = 'skirmish') {
  const modeMap = MODE_UNLOCK_OVERRIDES[mode] || {};
  const map = {};
  for (const def of ENEMY_UNLOCK_DEFS) {
    map[def.id] = modeMap[def.id] ?? def.defaultStage;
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
  const modeCurves = MODE_CURVE_OVERRIDES[mode] || {};
  const curves = {};
  for (const def of DIFFICULTY_CURVE_DEFS) {
    const src = modeCurves[def.id] || def.defaultPoints;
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
  if (BASE_SHIP_STATS.difficultyCurvesEnabled === false) return true;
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

export const PLAYER_SHIP_TYPES = ['broadside', 'bowCannon'];

// All parameters controlled under the Debug -> SHIP tab (stored independently per ship type)
export const SHIP_TAB_KEYS = [
  'shipSpeed',
  'turnRate',
  'hitInvulnDuration',
  'uberBoostDuration',
  'uberBoostMult',
  'cannonScale',
  'ballSpeed',
  'cannonRange',
  'reloadTime',
  'blastRadius',
  'damage',
  'chargeSpeed',
  'splashMinAngle',
  'splashDuration',
  'splashMaxBurst',
  'splashCooldown',
  'splashRadius',
  'splashStunDuration',
];

function _normalizeShipType(type) {
  return type === 'bowCannon' ? 'bowCannon' : 'broadside';
}

function _buildShipProfileFromStats(stats) {
  const out = {};
  for (const k of SHIP_TAB_KEYS) {
    if (typeof stats[k] === 'number' && Number.isFinite(stats[k])) {
      out[k] = stats[k];
    }
  }
  return out;
}

export function saveCurrentShipProfile() {
  if (!BASE_SHIP_STATS.shipTypeProfiles || typeof BASE_SHIP_STATS.shipTypeProfiles !== 'object') {
    BASE_SHIP_STATS.shipTypeProfiles = {};
  }
  const activeType = _normalizeShipType(BASE_SHIP_STATS.playerShipType);
  BASE_SHIP_STATS.shipTypeProfiles[activeType] = _buildShipProfileFromStats(BASE_SHIP_STATS);
}

export function switchPlayerShipType(nextType) {
  const prevType = _normalizeShipType(BASE_SHIP_STATS.playerShipType);
  const cleanNext = _normalizeShipType(nextType);
  if (!BASE_SHIP_STATS.shipTypeProfiles || typeof BASE_SHIP_STATS.shipTypeProfiles !== 'object') {
    BASE_SHIP_STATS.shipTypeProfiles = {};
  }
  // Save outgoing ship type's current SHIP-tab values
  BASE_SHIP_STATS.shipTypeProfiles[prevType] = _buildShipProfileFromStats(BASE_SHIP_STATS);
  // Seed missing target profile from current values if first visit
  if (!BASE_SHIP_STATS.shipTypeProfiles[cleanNext]) {
    BASE_SHIP_STATS.shipTypeProfiles[cleanNext] = _buildShipProfileFromStats(BASE_SHIP_STATS);
  }
  BASE_SHIP_STATS.playerShipType = cleanNext;
  const targetProfile = BASE_SHIP_STATS.shipTypeProfiles[cleanNext];
  for (const k of SHIP_TAB_KEYS) {
    if (typeof targetProfile[k] === 'number' && Number.isFinite(targetProfile[k])) {
      BASE_SHIP_STATS[k] = targetProfile[k];
    }
  }
  return cleanNext;
}

export function getModeDefaults(mode = 'skirmish') {
  const merged = {
    ...DEFAULT_SHIP_STATS,
    ...(MODE_DEFAULT_OVERRIDES[mode] || {}),
  };
  const baseProfile = _buildShipProfileFromStats(merged);
  return {
    ...merged,
    shipTypeProfiles: {
      broadside: { ...baseProfile },
      bowCannon: { ...baseProfile },
    },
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
        if (
          key === 'difficultyCurves' ||
          key === 'enemyUnlockStage' ||
          key === 'enemySpawnInterval' ||
          key === 'shipTypeProfiles'
        ) continue;
        if (typeof saved[key] === typeof defaults[key]) {
          BASE_SHIP_STATS[key] = saved[key];
        }
      }
      // Hydrate per-ship-type profiles (fallback to hydrated flat stats for legacy saves)
      const fallbackProfile = _buildShipProfileFromStats(BASE_SHIP_STATS);
      BASE_SHIP_STATS.shipTypeProfiles = {
        broadside: { ...fallbackProfile },
        bowCannon: { ...fallbackProfile },
      };
      if (saved.shipTypeProfiles && typeof saved.shipTypeProfiles === 'object') {
        for (const t of PLAYER_SHIP_TYPES) {
          const sp = saved.shipTypeProfiles[t];
          if (!sp || typeof sp !== 'object') continue;
          for (const k of SHIP_TAB_KEYS) {
            if (typeof sp[k] === 'number' && Number.isFinite(sp[k])) {
              BASE_SHIP_STATS.shipTypeProfiles[t][k] = sp[k];
            }
          }
        }
      }
      // Apply the active ship type's profile onto live BASE_SHIP_STATS
      const activeType = _normalizeShipType(BASE_SHIP_STATS.playerShipType);
      BASE_SHIP_STATS.playerShipType = activeType;
      const activeProfile = BASE_SHIP_STATS.shipTypeProfiles[activeType];
      if (activeProfile) {
        for (const k of SHIP_TAB_KEYS) {
          if (typeof activeProfile[k] === 'number' && Number.isFinite(activeProfile[k])) {
            BASE_SHIP_STATS[k] = activeProfile[k];
          }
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

export function syncStorageToServer(key, value) {
  if (typeof fetch !== 'function' || !key) return;
  try {
    fetch('/api/storage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore offline/static hosting
  }
}

export function removeStorageFromServer(key) {
  if (typeof fetch !== 'function' || !key) return;
  try {
    fetch('/api/storage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ removeKey: key }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore offline/static hosting
  }
}

export async function hydrateSharedStorageFromServer() {
  if (typeof fetch !== 'function' || typeof localStorage === 'undefined') return false;
  try {
    const res = await fetch('/api/storage', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const serverKeys = Object.keys(data);
    if (serverKeys.length === 0) {
      return false;
    }
    let changed = false;
    for (const [k, v] of Object.entries(data)) {
      if (typeof v === 'string' && localStorage.getItem(k) !== v) {
        localStorage.setItem(k, v);
        changed = true;
      }
    }
    return changed;
  } catch {
    return false;
  }
}

export function saveModeDebugStats(mode = 'skirmish', { syncServer = false } = {}) {
  saveCurrentShipProfile();
  const key = getDebugStorageKey(mode);
  const serialized = JSON.stringify(BASE_SHIP_STATS);
  localStorage.setItem(key, serialized);
  if (syncServer) {
    syncStorageToServer(key, serialized);
  }
}

export function resetModeDebugStats(mode = 'skirmish') {
  Object.assign(BASE_SHIP_STATS, getModeDefaults(mode));
  const key = getDebugStorageKey(mode);
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
  removeStorageFromServer(key);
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
  bonusPoints: {
    id: 'bonusPoints',
    label: 'Sea Gem',
    toast: '+1 SEA GEM!',
    color: '#67e8f9',
    hex: 0x38f8ff,
    symbol: '💎',
    weight: 1.0,
    maxLevel: 999,
    prizeOnly: true,
  },
};

export const ITEM_LIST = Object.values(ITEM_TYPES).filter((t) => !t.bomberOnly && !t.prizeOnly);
export const BOMBER_ITEM_LIST = Object.values(ITEM_TYPES).filter((t) => t.bomberPool);
