import * as THREE from 'three';
import {
  BASE_SHIP_STATS,
  DIFFICULTY_CURVE_DEFS,
  ISLANDS,
  MODE_LABELS,
  getDifficultyCurveValue,
  loadModeDebugStats,
  saveModeDebugStats,
  resetModeDebugStats,
} from './config.js';
import { DifficultyCurveEditor } from './curveEditor.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  setWorldTopology,
  surfaceDistance,
  worldSurfaceDistance,
  arbitraryTangent,
  offsetSurfacePoint,
  randomSphereDir,
} from './planet.js';
import { createEnvironment } from './environment.js';
import { createPostPipeline } from './post.js';
import { enableRealShadows } from './toon.js';
import { Ship } from './ship.js';
import { CombatSystem } from './combat.js';
import { ItemManager } from './items.js';
import { MonsterManager } from './monsters.js';
import { CoverManager } from './cover.js';
import { DeliveryManager } from './delivery.js';
import { updateShipAI } from './ai.js';
import { HudController } from './hud.js';
import { sound } from './audio.js';

// ---- Scene, Renderer & Camera ----
const container = document.getElementById('game-container');
const scene = new THREE.Scene();

// MSAA lives on the HDR scene target, so the canvas itself needs no multisampling
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Tone mapping, grading and sRGB encoding all happen in the HDR post pipeline
renderer.toneMapping = THREE.NoToneMapping;
container.appendChild(renderer.domElement);
const post = createPostPipeline(renderer);

// Anything that joins the stage (ships, cover, monsters, pickups...) takes part in real shadowing
scene.addEventListener('childadded', (e) => enableRealShadows(e.child));

// Low-FOV miniature diorama camera (26° in Isometric Board mode, 32° in Spherical Planet mode)
const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 1, 1100);
const SPHERE_CAM_STORAGE_KEY = 'broadside_default_camera_v2';
const BOARD_CAM_STORAGE_KEY = 'broadside_board_camera_v1';

function loadSavedCamera(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        typeof parsed.yaw === 'number' &&
        typeof parsed.pitch === 'number' &&
        typeof parsed.zoom === 'number'
      ) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...fallback };
}

let defaultSphereCam = loadSavedCamera(SPHERE_CAM_STORAGE_KEY, {
  yaw: 0.55,
  pitch: 0.78,
  zoom: 1.15,
});
let defaultBoardCam = loadSavedCamera(BOARD_CAM_STORAGE_KEY, {
  yaw: Math.PI * 0.25,
  pitch: 0.62,
  zoom: 1.0,
});

let cameraZoom = defaultSphereCam.zoom;
let cameraYaw = defaultSphereCam.yaw;
let cameraPitch = defaultSphereCam.pitch;
let isOrbiting = false;
let lastMouseX = 0;
let lastMouseY = 0;
let shakeIntensity = 0;

// Camera frame vectors
const camUp = new THREE.Vector3(0, 1, 0);
const camRefFwd = new THREE.Vector3(0, 0, -1);
const _prevCamUp = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _orbitBack = new THREE.Vector3();
const _camSide = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _focusPoint = new THREE.Vector3();

const environment = createEnvironment(scene, renderer);const hud = new HudController();

// ---- Game State ----
let ships = [];
let nextShipId = 1;
let player = null;
let mode = 'skirmish'; // 'skirmish' | 'solo' | 'bomber' | 'uber'
let phase = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
let wave = 1;
let sunkCount = 0;
let itemsLooted = 0;
let waveBannerTimer = 0;

function getActiveDefaultCam() {
  return isBoardMode() ? defaultBoardCam : defaultSphereCam;
}

function applyModeTopology() {
  loadModeDebugStats(mode);
  syncDebugInputs();

  const board = mode === 'bomber';
  setWorldTopology(board ? 'board' : 'sphere');
  environment.setTopology(board ? 'board' : 'sphere');
  environment.updateWorldScale();
  camera.fov = board ? 26 : 32;
  camera.updateProjectionMatrix();

  const activeCam = getActiveDefaultCam();
  cameraYaw = activeCam.yaw;
  cameraPitch = activeCam.pitch;
  cameraZoom = activeCam.zoom;
  camUp.set(0, 1, 0);
  camRefFwd.set(0, 0, -1);
}

const keys = new Set();

const chargeState = {
  port: { active: false, value: 0.15, dir: 1 },
  starboard: { active: false, value: 0.15, dir: 1 },
};

function resetChargeState() {
  chargeState.port.active = false;
  chargeState.port.value = 0.15;
  chargeState.port.dir = 1;
  chargeState.starboard.active = false;
  chargeState.starboard.value = 0.15;
  chargeState.starboard.dir = 1;
  if (typeof mouseAim !== 'undefined') mouseAim.active = false;
}

function startCharge(side) {
  const c = chargeState[side];
  if (!c.active) {
    c.active = true;
    c.value = 0.08;
    c.dir = 1;
  }
}

function releaseCharge(side) {
  const c = chargeState[side];
  if (!c.active) return;
  c.active = false;
  if (phase === 'playing' && player && player.alive && player.canFire(side)) {
    combat.fireBroadside(player, side, c.value);
  }
}

const itemManager = new ItemManager(scene, (def, applied) => {
  itemsLooted += 1;
  hud.showToast(applied ? `${def.symbol} ${def.toast}` : `${def.symbol} ${def.label} MAX`, def.color);
  if (def.id === 'waveBomb' && player && player.alive) {
    combat.triggerWaveBomb(player, ships, monsters);
  } else if (def.id === 'repair') {
    hud.pulseMetric('hp');
  } else {
    hud.pulseStat(def.id);
    if (def.id === 'shipSpeed') hud.pulseMetric('boost');
  }
});

const monsters = new MonsterManager(
  scene,
  itemManager,
  (monsterType, fromPlayer, pos) => {
    if (phase === 'playing' && fromPlayer) {
      sunkCount += 1;
      if (mode === 'uber' && pos) {
        const bonusSec =
          monsterType === 'octopus' ? 15 : monsterType === 'largeBombFish' ? 8 : 4;
        deliveryManager.spawnTimePickup(pos, bonusSec);
      }
    }
  },
  (msg, color) => hud.showToast(msg, color)
);

const combat = new CombatSystem(
  scene,
  (sunkShip, killer) => {
    if (sunkShip.team === 'yellow') {
      const t1 = arbitraryTangent(sunkShip.up);
      const t2 = new THREE.Vector3().crossVectors(sunkShip.up, t1).normalize();
      const dropPos = new THREE.Vector3();
      const dropChance = BASE_SHIP_STATS.enemyDropChance ?? 1.0;
      const drops = Math.random() < dropChance ? (Math.random() < 0.45 ? 2 : 1) : 0;
      for (let i = 0; i < drops; i++) {
        offsetSurfacePoint(
          sunkShip.position,
          sunkShip.up,
          t1,
          (Math.random() - 0.5) * 4,
          t2,
          (Math.random() - 0.5) * 4,
          dropPos
        );
        itemManager.spawnAtPoint(dropPos, null, false, phase === 'playing');
      }
      if (phase === 'playing') {
        sunkCount += 1;
        if (mode === 'uber') {
          const byPlayer = Boolean(killer && killer.isPlayer);
          deliveryManager.onEnemySunk(sunkShip, byPlayer);
          if (byPlayer) {
            const shipTimeBonus = 10 + Math.min(8, (wave - 1) * 2);
            deliveryManager.spawnTimePickup(sunkShip.position, shipTimeBonus);
          }
        } else if (killer && killer.isPlayer) {
          hud.showToast('⚓ ENEMY SHIP SUNK!', '#fde047');
        }
      }
    }

    if (sunkShip.isPlayer && phase === 'playing') {
      triggerGameOver();
    }
  },
  (amount) => {
    shakeIntensity = Math.min(1.6, shakeIntensity + amount);
  },
  () => {
    hud.showToast('🛡 PROTECTED BY COVER SHADOW!', '#8edbd6');
  }
);

const coverManager = new CoverManager(scene, itemManager);
coverManager.setShipsGetter(() => ships);
combat.setCoverManager(coverManager);

function getDifficultyStage() {
  if (mode === 'uber') return Math.max(1, deliveryManager.turn || 1);
  return Math.max(1, wave || 1);
}

function getUberSpawnScale() {
  if (phase !== 'playing') return 1.0;
  return getDifficultyCurveValue('spawnRate', getDifficultyStage());
}

function triggerUberHardWave() {
  if (phase !== 'playing' || mode !== 'uber' || !player || !player.alive) return;
  wave += 1;
  const scale = getUberSpawnScale();
  if (BASE_SHIP_STATS.enableEnemyShips) {
    const baseTarget = Math.max(0, Math.round(BASE_SHIP_STATS.enemyCount));
    const targetCount = baseTarget > 0 ? Math.max(1, Math.round(baseTarget * scale)) : 0;
    const aliveEnemies = ships.filter((s) => s.alive && s.team === 'yellow').length;
    const toSpawn = Math.max(0, targetCount - aliveEnemies);
    for (let i = 0; i < toSpawn; i++) {
      spawnSingleEnemy(wave);
    }
  }
  const near = player.position;
  if (BASE_SHIP_STATS.enableSmallBombFish) {
    const smallCount = Math.round((2 + Math.min(4, wave)) * scale);
    for (let i = 0; i < smallCount; i++) {
      monsters.spawnBombFish(findSafeSpawnDir(near, 24, 62), false);
    }
  }
  if (BASE_SHIP_STATS.enableLargeBombFish) {
    const largeCount = Math.round((1 + Math.min(3, Math.floor(wave / 2))) * scale);
    for (let i = 0; i < largeCount; i++) {
      monsters.spawnBombFish(findSafeSpawnDir(near, 28, 66), true);
    }
  }
  hud.showToast(`⚠ HARD WAVE ${wave} — ENEMY FLEET & BOMB FISHES!`, '#fb7185');
}

const deliveryManager = new DeliveryManager(
  scene,
  (msg, color) => hud.showToast(msg, color),
  triggerUberHardWave,
  () => {
    if (phase === 'playing') triggerGameOver('timeup');
  },
  (metric) => hud.pulseMetric(metric)
);
combat.setDeliveryManager(deliveryManager);

// ---- Dual-Topology Safe Spawning Helper (Isometric Board & Spherical Planet) ----
function findSafeSpawnDir(nearRef = null, minDist = 26, maxDist = 95) {
  if (isBoardMode()) {
    const B = getBoardHalfSize();
    const bound = B - 6.5;
    const cliffMin = -B + 9.5;
    const bastionX = -B + 7.5;
    const bastionZ = -B + 7.5;

    for (let i = 0; i < 65; i++) {
      let cx;
      let cz;
      if (nearRef && i < 42) {
        const lo = Math.min(minDist, bound * 0.55);
        const hi = Math.max(lo + 8, Math.min(maxDist, bound * 1.35));
        const dist = lo + Math.random() * (hi - lo);
        const a = Math.random() * Math.PI * 2;
        cx = nearRef.x + Math.cos(a) * dist;
        cz = nearRef.z + Math.sin(a) * dist;
        if (cx < cliffMin || cx > bound || cz < cliffMin || cz > bound) {
          cx = cliffMin + Math.random() * (bound - cliffMin);
          cz = cliffMin + Math.random() * (bound - cliffMin);
        }
      } else {
        cx = cliffMin + Math.random() * (bound - cliffMin);
        cz = cliffMin + Math.random() * (bound - cliffMin);
      }

      // Avoid top-corner harbor fortress bastion
      if (Math.hypot(cx - bastionX, cz - bastionZ) < 19.5) continue;

      // Respect minimum distance from reference point (usually player)
      if (nearRef && Math.hypot(cx - nearRef.x, cz - nearRef.z) < Math.min(minDist, 12.5)) {
        continue;
      }

      let safe = true;
      for (const s of ships) {
        if (s.alive && Math.hypot(cx - s.position.x, cz - s.position.z) < 10.5) {
          safe = false;
          break;
        }
      }
      if (!safe) continue;

      if (coverManager.active) {
        for (const t of coverManager.turtles) {
          if (Math.hypot(cx - t.position.x, cz - t.position.z) < t.radius + 6.0) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;
        for (const ice of coverManager.icebergs) {
          if (ice.alive && Math.hypot(cx - ice.position.x, cz - ice.position.z) < ice.radius + 5.2) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;
        for (const p of coverManager.pillars) {
          if (Math.hypot(cx - p.position.x, cz - p.position.z) < p.radius + 5.5) {
            safe = false;
            break;
          }
        }
      }

      if (safe) return new THREE.Vector3(cx, 0, cz);
    }
    return new THREE.Vector3(B * 0.42, 0, -B * 0.28);
  }

  // Spherical Planet safe spawn
  const R = getPlanetRadius();
  const nearDir = nearRef ? nearRef.clone().normalize() : null;
  const candidate = new THREE.Vector3();
  const t1 = nearDir ? arbitraryTangent(nearDir) : null;
  const t2 = nearDir ? new THREE.Vector3().crossVectors(nearDir, t1).normalize() : null;

  for (let i = 0; i < 50; i++) {
    if (nearDir) {
      const arc = minDist + Math.random() * Math.max(4, maxDist - minDist);
      const theta = Math.min(Math.PI * 0.92, arc / R);
      const a = Math.random() * Math.PI * 2;
      candidate
        .copy(nearDir)
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(t1, Math.cos(a) * Math.sin(theta))
        .addScaledVector(t2, Math.sin(a) * Math.sin(theta))
        .normalize();
    } else {
      randomSphereDir(candidate);
    }

    let safe = true;
    for (const isl of ISLANDS) {
      if (surfaceDistance(candidate, isl.dir, R) < isl.radius + 9) {
        safe = false;
        break;
      }
    }
    if (!safe) continue;

    for (const s of ships) {
      if (s.alive && surfaceDistance(candidate, s.up, R) < 11) {
        safe = false;
        break;
      }
    }
    if (!safe) continue;

    if (coverManager.active) {
      for (const t of coverManager.turtles) {
        if (surfaceDistance(candidate, t.up, R) < t.radius + 7) {
          safe = false;
          break;
        }
      }
      if (!safe) continue;
      for (const ice of coverManager.icebergs) {
        if (ice.alive && surfaceDistance(candidate, ice.up, R) < ice.radius + 6) {
          safe = false;
          break;
        }
      }
      if (!safe) continue;
      for (const p of coverManager.pillars) {
        if (surfaceDistance(candidate, p.up, R) < p.radius + 6) {
          safe = false;
          break;
        }
      }
    }
    if (safe) return candidate.clone();
  }
  return new THREE.Vector3(0, 1, 0);
}

function clearEntities() {
  for (const s of ships) s.dispose();
  ships = [];
  player = null;
  combat.clear();
  itemManager.clear();
  monsters.clear();
  coverManager.clear();
  deliveryManager.clear();
}

function spawnSingleEnemy(waveNum = 1) {
  const board = isBoardMode();
  const near = player ? player.position : board ? new THREE.Vector3(0, 0, 10) : new THREE.Vector3(0, 1, 0);
  const spawnPt = findSafeSpawnDir(
    near,
    board ? 24 : 34,
    board ? getBoardHalfSize() * 1.3 : Math.max(70, getPlanetRadius() * 2.2)
  );
  const stage = getDifficultyStage();
  const hpMult = getDifficultyCurveValue('enemyHp', stage);
  const speedMult = getDifficultyCurveValue('enemySpeed', stage);
  const fireRateMult = getDifficultyCurveValue('enemyFireRate', stage);
  const enemy = new Ship(scene, {
    id: nextShipId++,
    team: 'yellow',
    isPlayer: false,
    bomberMode: mode === 'bomber',
    pos: spawnPt,
    dir: spawnPt,
    maxHp: Math.max(10, Math.round((BASE_SHIP_STATS.enemyBaseHp + (waveNum - 1) * BASE_SHIP_STATS.enemyHpPerWave) * hpMult)),
    difficultySpeedMult: speedMult,
    difficultyFireRateMult: fireRateMult,
  });
  for (let u = 1; u < waveNum; u++) {
    if (u % 2 === 1) enemy.applyUpgrade('cannonCount');
    if (u % 2 === 0) enemy.applyUpgrade('blastRadius');
  }
  ships.push(enemy);
  return enemy;
}

function setEnemyCountLive(targetCount) {
  const aliveEnemies = ships.filter((s) => s.alive && s.team === 'yellow');
  if (aliveEnemies.length < targetCount) {
    const toAdd = targetCount - aliveEnemies.length;
    for (let i = 0; i < toAdd; i++) {
      spawnSingleEnemy(wave);
    }
  } else if (aliveEnemies.length > targetCount) {
    let toRemove = aliveEnemies.length - targetCount;
    for (let i = ships.length - 1; i >= 0 && toRemove > 0; i--) {
      if (ships[i].alive && ships[i].team === 'yellow') {
        ships[i].dispose();
        ships.splice(i, 1);
        toRemove -= 1;
      }
    }
  }
}

function spawnWave(waveNum) {
  const scale = getUberSpawnScale();
  if (BASE_SHIP_STATS.enableEnemyShips) {
    const baseCount = BASE_SHIP_STATS.enemyCount + (waveNum - 1) * (mode === 'skirmish' ? 2 : 1);
    const enemyCount = baseCount > 0 ? Math.max(1, Math.round(baseCount * scale)) : 0;
    for (let i = 0; i < enemyCount; i++) {
      spawnSingleEnemy(waveNum);
    }
  }

  if (phase === 'playing') {
    const near = player ? player.position : new THREE.Vector3(0, 1, 0);
    monsters.spawnWaveMonsters(waveNum, findSafeSpawnDir, near, scale);
  }

  if (mode === 'skirmish' && phase === 'playing') {
    const blueAllies = ships.filter((s) => s.alive && s.team === 'blue' && !s.isPlayer).length;
    const needed = Math.max(0, 2 - blueAllies);
    for (let i = 0; i < needed; i++) {
      const spawnPt = findSafeSpawnDir(player.position, 16, 36);
      ships.push(
        new Ship(scene, {
          id: nextShipId++,
          team: 'blue',
          isPlayer: false,
          pos: spawnPt,
          dir: spawnPt,
          maxHp: 95,
        })
      );
    }
  }
}

function startBackgroundDemo() {
  applyModeTopology();
  clearEntities();
  phase = 'menu';

  const board = isBoardMode();
  const isBomber = mode === 'bomber';
  itemManager.setBomberArenaMode(isBomber);
  if (isBomber) {
    coverManager.populateBomberArena(findSafeSpawnDir, new THREE.Vector3(0, 0, 12));
  }

  const blueCount = board ? 3 : 5;
  const yellowCount = board ? 5 : 8;
  for (let i = 0; i < blueCount; i++) {
    const pt = findSafeSpawnDir();
    ships.push(
      new Ship(scene, {
        id: nextShipId++,
        team: 'blue',
        isPlayer: false,
        bomberMode: isBomber,
        pos: pt,
        dir: pt,
      })
    );
  }
  for (let i = 0; i < yellowCount; i++) {
    const pt = findSafeSpawnDir();
    ships.push(
      new Ship(scene, {
        id: nextShipId++,
        team: 'yellow',
        isPlayer: false,
        bomberMode: isBomber,
        pos: pt,
        dir: pt,
      })
    );
  }
  for (let i = 0; i < 8; i++) itemManager.spawnAmbient();
}

function startNewGame() {
  sound.init();
  applyModeTopology();
  clearEntities();
  resetChargeState();

  phase = 'playing';
  wave = 1;
  sunkCount = 0;
  itemsLooted = 0;
  waveBannerTimer = 0;

  const board = isBoardMode();
  const starterItems = [
    'shipSpeed',
    'fireRate',
    'ballSpeed',
    'cannonCount',
    'blastRadius',
    'cannonRange',
  ];

  if (board) {
    const isBomber = mode === 'bomber';
    const isUber = mode === 'uber';
    itemManager.setBomberArenaMode(isBomber);

    // Spawn Player Flagship in the lower-center of the isometric diamond facing up-board (-X, -Z)!
    const startPos = new THREE.Vector3(8, 0, 16);
    const startFwd = new THREE.Vector3(-0.7071, 0, -0.7071);
    camUp.set(0, 1, 0);
    camRefFwd.set(0, 0, -1);
    _lookTarget.set(startPos.x * 0.28, -1.5, startPos.z * 0.28);

    player = new Ship(scene, {
      id: nextShipId++,
      team: 'blue',
      isPlayer: true,
      bomberMode: isBomber,
      pos: startPos,
      forward: startFwd,
      maxHp: 120,
    });
    ships.push(player);

    if (isBomber) {
      coverManager.populateBomberArena(findSafeSpawnDir, player.position);
      itemManager.spawnNeutralShelledItems(findSafeSpawnDir, player.position);
    }
  } else {
    itemManager.setBomberArenaMode(false);
    // Spherical Planet spawn near North Pole looking north (-Z)
    const startUp = new THREE.Vector3(0, 1, 0);
    const startFwd = new THREE.Vector3(0, 0, -1);
    camUp.copy(startUp);
    camRefFwd.copy(startFwd);

    player = new Ship(scene, {
      id: nextShipId++,
      team: 'blue',
      isPlayer: true,
      bomberMode: false,
      dir: startUp,
      forward: startFwd,
      maxHp: 120,
    });
    ships.push(player);

    if (mode === 'uber') {
      deliveryManager.start(findSafeSpawnDir, player.position);
    } else {
      const R = getPlanetRadius();
      starterItems.forEach((itemId, i) => {
        const a = (i / starterItems.length) * Math.PI * 2;
        const theta = 26 / R;
        const dir = new THREE.Vector3(
          Math.cos(a) * Math.sin(theta),
          Math.cos(theta),
          Math.sin(a) * Math.sin(theta)
        ).normalize();
        itemManager.spawnAtPoint(dir, itemId);
      });
    }
  }

  spawnWave(wave);

  document.getElementById('menu-overlay').classList.add('hidden');
  document.getElementById('gameover-overlay').classList.add('hidden');
  hud.setVisible(true);
  hud.showToast(
    mode === 'bomber'
      ? '💣 BOMBER SEA — CRACK SHELLS TO UNLOCK UPGRADES!'
      : mode === 'uber'
        ? '📦 UBER DELIVERY — COLLECT CARGO & DELIVER TO HARBOR FOR COMBO POINTS!'
        : 'WAVE 1 — BROADSIDE ENGAGE!',
    mode === 'bomber' ? '#facc15' : mode === 'uber' ? '#34d399' : '#7dd3fc'
  );
}

function triggerGameOver(reason = 'sunk') {
  phase = 'gameover';
  const badge = document.getElementById('gameover-badge');
  const title = document.getElementById('gameover-title');
  if (reason === 'timeup') {
    if (badge) badge.textContent = 'TIME EXPIRED';
    if (title) title.textContent = 'SHIPMENT OVERDUE';
  } else {
    if (badge) badge.textContent = 'SHIP SUNK';
    if (title) title.textContent = 'SENT TO DAVY JONES';
  }
  const lbl1 = document.getElementById('final-label-1');
  const lbl2 = document.getElementById('final-label-2');
  const lbl3 = document.getElementById('final-label-3');
  if (mode === 'uber') {
    deliveryManager.flushPendingScore();
    if (lbl1) lbl1.textContent = 'Delivery Score';
    if (lbl2) lbl2.textContent = 'Cargo Delivered';
    if (lbl3) lbl3.textContent = 'Best Combo';
    document.getElementById('final-sunk').textContent = String(deliveryManager.score);
    document.getElementById('final-wave').textContent = String(deliveryManager.deliveredTotal);
    document.getElementById('final-items').textContent = `${deliveryManager.bestCombo}x`;
  } else {
    if (lbl1) lbl1.textContent = 'Ships Sunk';
    if (lbl2) lbl2.textContent = 'Wave Reached';
    if (lbl3) lbl3.textContent = 'Crates Looted';
    document.getElementById('final-sunk').textContent = String(sunkCount);
    document.getElementById('final-wave').textContent = String(wave);
    document.getElementById('final-items').textContent = String(itemsLooted);
  }
  document.getElementById('gameover-overlay').classList.remove('hidden');
}

// ---- Input Handling ----
window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (e.key === 'Alt') {
    e.preventDefault();
    renderer.domElement.style.cursor = 'grab';
  }
  keys.add(code);

  if (phase !== 'playing' || !player || !player.alive) {
    if (code === 'Escape' && phase === 'paused') {
      togglePause();
    }
    return;
  }

  if (code === 'KeyQ') {
    if (!e.repeat) startCharge('port');
  } else if (code === 'KeyE') {
    if (!e.repeat) startCharge('starboard');
  } else if (code === 'Space') {
    e.preventDefault();
  } else if (code === 'KeyR') {
    const activeCam = getActiveDefaultCam();
    cameraYaw = activeCam.yaw;
    cameraPitch = activeCam.pitch;
    cameraZoom = activeCam.zoom;
    hud.showToast('CAMERA RESET', '#8edbd6');
  } else if (code === 'Escape') {
    if (mouseAim.active) {
      mouseAim.active = false;
      if (player) {
        player.aimState.port = false;
        player.aimState.starboard = false;
        player.aimState.cancel = false;
      }
      return;
    }
    togglePause();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyQ') {
    releaseCharge('port');
  } else if (e.code === 'KeyE') {
    releaseCharge('starboard');
  } else if (e.key === 'Alt') {
    isOrbiting = false;
    renderer.domElement.style.cursor = 'default';
  }
});

window.addEventListener('blur', () => {
  keys.clear();
  resetChargeState();
  mouseAim.active = false;
  isOrbiting = false;
  renderer.domElement.style.cursor = 'default';
});

const _raycaster = new THREE.Raycaster();
const _mouseNdc = new THREE.Vector2();
const _shipPlane = new THREE.Plane();
const _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _planeHit = new THREE.Vector3();
const _relVec = new THREE.Vector3();
const _projOrigin = new THREE.Vector3();
const _projFwd = new THREE.Vector3();
const _projPort = new THREE.Vector3();
const _planetSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 64);

const mouseAim = {
  active: false,
  side: 'port',
  side3d: 'port',
  power: 0.5,
  cancel: false,
  clientX: 0,
  clientY: 0,
  hitType: 'none',
  rayDist: 0,
  landDist: 0,
  hitPoint: new THREE.Vector3(),
};

// Live raycast debug visualization: geodesic line from ship -> ray hit + hit marker + floating distance text
const AIM_DBG_SEGMENTS = 24;
const aimDbgPositions = new Float32Array((AIM_DBG_SEGMENTS + 1) * 3);
const aimDbgLineGeo = new THREE.BufferGeometry();
aimDbgLineGeo.setAttribute('position', new THREE.BufferAttribute(aimDbgPositions, 3));
const aimDbgLineMat = new THREE.LineBasicMaterial({
  color: 0x38f8ff,
  transparent: true,
  opacity: 0.95,
  depthTest: false,
  toneMapped: false,
});
const aimDbgLine = new THREE.Line(aimDbgLineGeo, aimDbgLineMat);
aimDbgLine.frustumCulled = false;
aimDbgLine.renderOrder = 999;
aimDbgLine.visible = false;
scene.add(aimDbgLine);

const aimDbgDot = new THREE.Mesh(
  new THREE.SphereGeometry(0.75, 12, 12),
  new THREE.MeshBasicMaterial({
    color: 0xff38b8,
    depthTest: false,
    toneMapped: false,
  })
);
aimDbgDot.renderOrder = 1000;
aimDbgDot.visible = false;
scene.add(aimDbgDot);

const aimDbgLabel = document.createElement('div');
aimDbgLabel.id = 'aim-debug-label';
Object.assign(aimDbgLabel.style, {
  position: 'fixed',
  left: '0px',
  top: '0px',
  transform: 'translate(-50%, -120%)',
  pointerEvents: 'none',
  zIndex: '60',
  padding: '4px 8px',
  borderRadius: '6px',
  background: 'rgba(10, 18, 22, 0.88)',
  border: '1px solid rgba(56, 248, 255, 0.75)',
  color: '#e0faff',
  fontFamily: 'Consolas, ui-monospace, monospace',
  fontSize: '12px',
  fontWeight: '700',
  lineHeight: '1.35',
  whiteSpace: 'nowrap',
  textShadow: '0 1px 2px #000',
  display: 'none',
});
document.body.appendChild(aimDbgLabel);

const _dbgPtA = new THREE.Vector3();
const _dbgPtB = new THREE.Vector3();
const _dbgMid = new THREE.Vector3();
const _dbgCamToHit = new THREE.Vector3();

function applyMouseAim(aim) {
  mouseAim.side = aim.side;
  mouseAim.side3d = aim.side3d || aim.side;
  mouseAim.power = aim.power;
  mouseAim.cancel = aim.cancel;
  mouseAim.hitType = aim.hitType || 'none';
  mouseAim.rayDist = aim.rayDist || 0;
  mouseAim.landDist = aim.landDist || 0;
  if (aim.hitPoint) mouseAim.hitPoint.copy(aim.hitPoint);
}

function updateAimDebugVisual() {
  if (!mouseAim.active || phase !== 'playing' || !player || !player.alive) {
    aimDbgLine.visible = false;
    aimDbgDot.visible = false;
    aimDbgLabel.style.display = 'none';
    return;
  }

  const hasHit = mouseAim.hitType !== 'none';
  if (hasHit) {
    aimDbgLine.visible = true;
    aimDbgDot.visible = true;
    aimDbgDot.position.copy(mouseAim.hitPoint);

    const board = isBoardMode();
    const R = getPlanetRadius();
    const lift = 0.55;

    if (board || mouseAim.hitType === 'plane') {
      _dbgPtA.copy(player.position).addScaledVector(player.up, lift);
      _dbgPtB.copy(mouseAim.hitPoint).addScaledVector(player.up, lift);
      for (let i = 0; i <= AIM_DBG_SEGMENTS; i++) {
        const t = i / AIM_DBG_SEGMENTS;
        _dbgMid.lerpVectors(_dbgPtA, _dbgPtB, t);
        aimDbgPositions[i * 3] = _dbgMid.x;
        aimDbgPositions[i * 3 + 1] = _dbgMid.y;
        aimDbgPositions[i * 3 + 2] = _dbgMid.z;
      }
      _dbgMid.lerpVectors(_dbgPtA, _dbgPtB, 0.5);
    } else {
      _dbgPtA.copy(player.position).normalize();
      _dbgPtB.copy(mouseAim.hitPoint).normalize();
      const dot = Math.max(-1, Math.min(1, _dbgPtA.dot(_dbgPtB)));
      const omega = Math.acos(dot);
      const sinO = Math.sin(omega);
      for (let i = 0; i <= AIM_DBG_SEGMENTS; i++) {
        const t = i / AIM_DBG_SEGMENTS;
        if (sinO > 1e-4) {
          const wA = Math.sin((1 - t) * omega) / sinO;
          const wB = Math.sin(t * omega) / sinO;
          _dbgMid.copy(_dbgPtA).multiplyScalar(wA).addScaledVector(_dbgPtB, wB);
        } else {
          _dbgMid.lerpVectors(_dbgPtA, _dbgPtB, t).normalize();
        }
        _dbgMid.multiplyScalar(R + lift);
        aimDbgPositions[i * 3] = _dbgMid.x;
        aimDbgPositions[i * 3 + 1] = _dbgMid.y;
        aimDbgPositions[i * 3 + 2] = _dbgMid.z;
      }
      // Midpoint along geodesic for label placement
      const midIdx = Math.floor(AIM_DBG_SEGMENTS / 2) * 3;
      _dbgMid.set(aimDbgPositions[midIdx], aimDbgPositions[midIdx + 1], aimDbgPositions[midIdx + 2]);
    }
    aimDbgLineGeo.attributes.position.needsUpdate = true;

    // Position debug label on top of the line midpoint in screen coordinates
    camera.updateMatrixWorld();
    _dbgMid.project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    const sx = rect.left + (_dbgMid.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-_dbgMid.y * 0.5 + 0.5) * rect.height;

    const aimRange = 1.55 + player.getAimRange(mouseAim.power);
    let sideTag = mouseAim.side === 'port' ? 'PORT(L)' : 'STBD(R)';
    const mismatch = mouseAim.side !== mouseAim.side3d;
    const cd = mouseAim.side === 'port' ? player.portCooldown : player.starboardCooldown;
    const fireState = !player.canFire(mouseAim.side)
      ? player.stunTimer > 0
        ? `STUN:${player.stunTimer.toFixed(1)}s`
        : player.bomberMode && player.activeBombs >= player.getMaxActiveBombs()
          ? `BOMBS:${player.activeBombs}/${player.getMaxActiveBombs()}`
          : `CD:${cd.toFixed(1)}s`
      : 'READY';
    let faceTag = '';
    if (!board && mouseAim.hitType === 'sphere') {
      _dbgCamToHit.subVectors(camera.position, mouseAim.hitPoint);
      faceTag = mouseAim.hitPoint.dot(_dbgCamToHit) >= 0 ? ' FRONT' : ' ⚠BACK';
    }

    aimDbgLabel.style.left = `${Math.round(sx)}px`;
    aimDbgLabel.style.top = `${Math.round(sy)}px`;
    aimDbgLabel.style.borderColor = mismatch ? '#ff5a5f' : fireState !== 'READY' ? '#94a3b8' : 'rgba(56, 248, 255, 0.75)';
    aimDbgLabel.textContent =
      `RAY: ${mouseAim.rayDist.toFixed(1)}u | AIM: ${aimRange.toFixed(1)}u | ${sideTag} [${fireState}] [${mouseAim.hitType}${faceTag}]` +
      (mismatch ? ` ⚠3D:${mouseAim.side3d.toUpperCase()}` : '');
    aimDbgLabel.style.display = 'block';
  } else {
    aimDbgLine.visible = false;
    aimDbgDot.visible = false;
    aimDbgLabel.style.left = `${Math.round(mouseAim.clientX)}px`;
    aimDbgLabel.style.top = `${Math.round(mouseAim.clientY)}px`;
    aimDbgLabel.style.borderColor = '#facc15';
    aimDbgLabel.textContent = `RAY: MISS | ${mouseAim.side === 'port' ? 'PORT(L)' : 'STBD(R)'} [none]`;
    aimDbgLabel.style.display = 'block';
  }
}

function getAimForClientPoint(clientX, clientY) {
  if (!player) return { side: 'port', side3d: 'port', power: 0.5, cancel: false, hitType: 'none', rayDist: 0, landDist: 0 };
  const rect = renderer.domElement.getBoundingClientRect();
  _mouseNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );

  _raycaster.setFromCamera(_mouseNdc, camera);
  let hit = false;
  let hitType = 'none';

  if (isBoardMode()) {
    hit = Boolean(_raycaster.ray.intersectPlane(_waterPlane, _planeHit));
    if (hit) hitType = 'board';
  } else {
    _planetSphere.radius = getPlanetRadius();
    hit = Boolean(_raycaster.ray.intersectSphere(_planetSphere, _planeHit));
    if (hit) {
      hitType = 'sphere';
    } else {
      _shipPlane.setFromNormalAndCoplanarPoint(player.up, player.position);
      hit = Boolean(_raycaster.ray.intersectPlane(_shipPlane, _planeHit));
      if (hit) hitType = 'plane';
    }
  }

  const maxR = player.getCannonRange();
  const minR = Math.min(8.5, maxR * 0.25);
  const rayDist = hit ? worldSurfaceDistance(player.position, _planeHit) : 0;

  // Click on (or right next to) our own ship -> cancel the shot
  if (hit && rayDist < 4.0) {
    return {
      side: mouseAim.side || 'port',
      side3d: mouseAim.side || 'port',
      power: 0,
      cancel: true,
      hitType,
      rayDist,
      landDist: 0,
      hitPoint: _planeHit,
    };
  }

  // Port (left) vs Starboard (right): decided on screen against the ship's visible bow line,
  // which is exactly how the player judges "left/right of my ship".
  _projOrigin.copy(player.position).project(camera);
  _projFwd.copy(player.position).addScaledVector(player.forward, 4).project(camera);
  _projPort.copy(player.position).addScaledVector(player.getPortDir(), 4).project(camera);
  const fx = _projFwd.x - _projOrigin.x;
  const fy = _projFwd.y - _projOrigin.y;
  const px = _projPort.x - _projOrigin.x;
  const py = _projPort.y - _projOrigin.y;
  const sx = _mouseNdc.x - _projOrigin.x;
  const sy = _mouseNdc.y - _projOrigin.y;
  const portCross = fx * py - fy * px;
  const mouseCross = fx * sy - fy * sx;
  const side =
    Math.abs(portCross) > 1e-6
      ? mouseCross * portCross >= 0
        ? 'port'
        : 'starboard'
      : sx * px + sy * py >= 0
        ? 'port'
        : 'starboard';

  if (!hit) return { side, side3d: side, power: 1.0, cancel: false, hitType: 'none', rayDist: 0, landDist: maxR };

  // Range = distance to the point on the broadside line CLOSEST to the click (perpendicular foot),
  // NOT the straight-line distance to the click. Using the raw click distance meant a click far
  // ahead/behind the bow fired that whole distance sideways, which on the small planet often sent
  // the shot over the horizon onto the hidden far side of the sphere.
  const portDir = player.getPortDir();
  const side3d = _relVec.subVectors(_planeHit, player.position).dot(portDir) >= 0 ? 'port' : 'starboard';
  let landDist;
  if (isBoardMode()) {
    _relVec.subVectors(_planeHit, player.position);
    landDist = Math.abs(_relVec.dot(portDir));
  } else {
    const R = getPlanetRadius();
    _relVec.copy(_planeHit).normalize();
    landDist = Math.atan2(Math.abs(_relVec.dot(portDir)), _relVec.dot(player.up)) * R;
  }
  // Landing ring sits at 1.55 (broadside offset) + aimRange(power)
  const power = Math.max(0, Math.min(1, (landDist - 1.55 - minR) / Math.max(1, maxR - minR)));
  return { side, side3d, power, cancel: false, hitType, rayDist, landDist, hitPoint: _planeHit };
}

renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.altKey || e.button === 1) {
    e.preventDefault();
    isOrbiting = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    renderer.domElement.style.cursor = 'grabbing';
    return;
  }

  if (phase !== 'playing' || !player || !player.alive) return;
  sound.init();
  if (e.button === 0) {
    mouseAim.active = true;
    mouseAim.clientX = e.clientX;
    mouseAim.clientY = e.clientY;
    const aim = getAimForClientPoint(e.clientX, e.clientY);
    applyMouseAim(aim);
    player.hoveredSide = aim.side;
  } else if (e.button === 2 && player.bomberMode) {
    if (player.hasTimeBomb) {
      combat.dropTimeBomb(player);
    } else {
      hud.showToast('⏱ CRACK A TIME BOMB SHELL FIRST!', '#94a3b8');
    }
  }
});

window.addEventListener('mousemove', (e) => {
  if (!isOrbiting) {
    renderer.domElement.style.cursor = e.altKey ? 'grab' : 'default';
    if (phase === 'playing' && player && player.alive && mouseAim.active) {
      mouseAim.clientX = e.clientX;
      mouseAim.clientY = e.clientY;
      const aim = getAimForClientPoint(e.clientX, e.clientY);
      applyMouseAim(aim);
      player.hoveredSide = aim.side;
    }
    return;
  }
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;

  cameraYaw -= dx * 0.0065;
  cameraPitch = Math.max(0.24, Math.min(1.38, cameraPitch + dy * 0.0055));
});

window.addEventListener('mouseup', (e) => {
  if (isOrbiting) {
    isOrbiting = false;
    renderer.domElement.style.cursor = 'default';
  }
  if (e.button === 0 && mouseAim.active) {
    const aim = getAimForClientPoint(e.clientX, e.clientY);
    mouseAim.active = false;
    if (phase === 'playing' && player && player.alive && !aim.cancel && player.canFire(aim.side)) {
      combat.fireBroadside(player, aim.side, aim.power);
    }
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

window.addEventListener(
  'wheel',
  (e) => {
    cameraZoom = Math.max(0.45, Math.min(2.8, cameraZoom + e.deltaY * 0.0009));
  },
  { passive: true }
);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.setSize();
});

// ---- UI Buttons ----
document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const nextMode = btn.dataset.mode;
    if (nextMode !== mode) {
      mode = nextMode;
      if (phase === 'menu') {
        startBackgroundDemo();
      }
    }
  });
});

document.getElementById('btn-start').addEventListener('click', startNewGame);
document.getElementById('btn-restart').addEventListener('click', startNewGame);

const saveCamBtn = document.getElementById('btn-save-cam');
saveCamBtn.addEventListener('click', () => {
  const saved = { yaw: cameraYaw, pitch: cameraPitch, zoom: cameraZoom };
  if (isBoardMode()) {
    defaultBoardCam = saved;
    try {
      localStorage.setItem(BOARD_CAM_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  } else {
    defaultSphereCam = saved;
    try {
      localStorage.setItem(SPHERE_CAM_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  }
  hud.showToast('📌 DEFAULT CAMERA SAVED', '#f5efe0');
});

const muteBtn = document.getElementById('btn-mute');
muteBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  muteBtn.textContent = muted ? '🔇' : '🔊';
});

const pauseBtn = document.getElementById('btn-pause');
function togglePause() {
  if (phase === 'playing') {
    phase = 'paused';
    pauseBtn.textContent = '▶';
    hud.showToast('PAUSED', '#cbd5e1');
  } else if (phase === 'paused') {
    phase = 'playing';
    pauseBtn.textContent = '⏸';
  }
}
pauseBtn.addEventListener('click', togglePause);

// ---- Debug Tuning UI ----
const debugBtn = document.getElementById('btn-debug');
const debugPanel = document.getElementById('debug-panel');
const debugCloseBtn = document.getElementById('btn-debug-close');

function toggleDebugPanel() {
  const isHidden = debugPanel.classList.toggle('hidden');
  debugBtn.classList.toggle('active', !isHidden);
}
debugBtn.addEventListener('click', toggleDebugPanel);
debugCloseBtn.addEventListener('click', toggleDebugPanel);

const debugSliderKeys = [
  'worldScale',
  'waterPatternScale',
  'enemyCount',
  'enemyBaseHp',
  'enemyHpPerWave',
  'shipSpeed',
  'enemySpeed',
  'octopusDelay',
  'turnRate',
  'splashMinAngle',
  'splashDuration',
  'splashMaxBurst',
  'splashCooldown',
  'splashRadius',
  'splashStunDuration',
  'cannonScale',
  'ballSpeed',
  'enemyBallSpeed',
  'turtleCount',
  'turtleSpeed',
  'icebergCount',
  'cannonRange',
  'reloadTime',
  'enemyReloadTime',
  'blastRadius',
  'bomberBlastRadius',
  'bomberFuse',
  'bomberSpreadSpeed',
  'damage',
  'chargeSpeed',
  'uberCargoCount',
  'uberCargoSpacing',
  'uberCargoDrag',
  'uberWaveInterval',
  'uberBoostDuration',
  'uberBoostMult',
  'uberVipBonus',
  'uberVipTimeSec',
  'uberTimeBufferMult',
  'uberTimeBufferFlat',
  'itemSpawnInterval',
  'maxAmbientItems',
  'enemyDropChance',
  'weightRepair',
  'weightWaveBomb',
];

// Debug panel tab switching (World vs Ship vs Enemies vs Items vs Curves)
let curveEditor = null;

function applyDifficultyCurvesLive() {
  if (phase !== 'playing') return;
  const stage = getDifficultyStage();
  const speedMult = getDifficultyCurveValue('enemySpeed', stage);
  const fireRateMult = getDifficultyCurveValue('enemyFireRate', stage);
  for (const s of ships) {
    if (s.alive && s.team === 'yellow') {
      s.difficultySpeedMult = speedMult;
      s.difficultyFireRateMult = fireRateMult;
    }
  }
}

const curvesTabContainer = document.getElementById('dbg-tab-curves');
if (curvesTabContainer) {
  curveEditor = new DifficultyCurveEditor({
    container: curvesTabContainer,
    curveDefs: DIFFICULTY_CURVE_DEFS,
    getCurves: () => BASE_SHIP_STATS.difficultyCurves,
    getActiveStage: () => getDifficultyStage(),
    getStageLabel: () => (mode === 'uber' ? 'DELIVERY' : 'WAVE'),
    onChange: () => applyDifficultyCurvesLive(),
  });
}

document.querySelectorAll('.dbg-tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.tab;
    document.querySelectorAll('.dbg-tab').forEach((b) => b.classList.toggle('active', b === tabBtn));
    document.getElementById('dbg-tab-general')?.classList.toggle('hidden', target !== 'general');
    document.getElementById('dbg-tab-ship')?.classList.toggle('hidden', target !== 'ship');
    document.getElementById('dbg-tab-enemies')?.classList.toggle('hidden', target !== 'enemies');
    document.getElementById('dbg-tab-items')?.classList.toggle('hidden', target !== 'items');
    document.getElementById('dbg-tab-curves')?.classList.toggle('hidden', target !== 'curves');
    if (target === 'curves') curveEditor?.refresh();
  });
});

function applyWorldScaleLive() {
  const prevB = player ? player.lastBoardHalf : getBoardHalfSize();
  environment.updateWorldScale();
  const nextB = getBoardHalfSize();
  const ratio = prevB > 1 ? nextB / prevB : 1;
  coverManager.syncToPlanetRadius();
  monsters.syncToPlanetRadius();
  deliveryManager.syncWorldScale(ratio);
  for (const s of ships) {
    s.syncToPlanetRadius();
  }
}

function applyTurtleCountLive() {
  if (!coverManager.active || !isBoardMode()) return;
  const near = player ? player.position : new THREE.Vector3(0, 0, 12);
  coverManager.setTurtleCount(BASE_SHIP_STATS.turtleCount, findSafeSpawnDir, near);
}

function applyIcebergCountLive() {
  if (!coverManager.active || !isBoardMode()) return;
  const near = player ? player.position : new THREE.Vector3(0, 0, 12);
  coverManager.setIcebergCount(BASE_SHIP_STATS.icebergCount, findSafeSpawnDir, near);
}

function formatDebugVal(key, val) {
  if (Number.isInteger(val) && key !== 'worldScale') return String(val);
  if (
    key === 'worldScale' ||
    key === 'waterPatternScale' ||
    key === 'turnRate' ||
    key === 'cannonScale' ||
    key === 'chargeSpeed' ||
    key === 'bomberSpreadSpeed' ||
    key === 'splashDuration' ||
    key === 'splashMaxBurst' ||
    key === 'splashStunDuration' ||
    key === 'uberBoostMult' ||
    key === 'uberTimeBufferMult' ||
    key === 'weightRepair' ||
    key === 'weightWaveBomb'
  ) {
    return val.toFixed(2);
  }
  if (key === 'uberCargoDrag' || key === 'uberVipBonus' || key === 'enemyDropChance') {
    return `${Math.round(val * 100)}%`;
  }
  return val.toFixed(1);
}

const enemyToggleKeys = [
  'enableEnemyShips',
  'enableSmallBombFish',
  'enableLargeBombFish',
  'enableFishSchools',
  'enableOctopus',
];

const itemToggleMap = {
  enableItemShipSpeed: 'shipSpeed',
  enableItemFireRate: 'fireRate',
  enableItemBallSpeed: 'ballSpeed',
  enableItemCannonCount: 'cannonCount',
  enableItemBlastRadius: 'blastRadius',
  enableItemCannonRange: 'cannonRange',
  enableItemRepair: 'repair',
  enableItemWaveBomb: 'waveBomb',
  enableItemBomberFire: 'bomberFire',
  enableItemBomberCount: 'bomberCount',
  enableItemTimeBomb: 'timeBomb',
};
const itemToggleKeys = Object.keys(itemToggleMap);

function syncDebugInputs() {
  const badge = document.getElementById('debug-mode-badge');
  if (badge) {
    badge.textContent = `DEBUG · ${MODE_LABELS[mode] || mode.toUpperCase()}`;
  }
  document.querySelectorAll('#debug-panel [data-modes]').forEach((el) => {
    const allowed = el.dataset.modes.split(/\s+/);
    el.classList.toggle('hidden', !allowed.includes(mode));
  });

  for (const key of debugSliderKeys) {
    const input = document.getElementById(`dbg-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    if (!input || !valEl) continue;
    input.value = String(BASE_SHIP_STATS[key]);
    valEl.textContent = formatDebugVal(key, BASE_SHIP_STATS[key]);
  }
  const rainCheck = document.getElementById('dbg-rainEnabled');
  if (rainCheck) rainCheck.checked = Boolean(BASE_SHIP_STATS.rainEnabled);
  const godCheck = document.getElementById('dbg-godMode');
  if (godCheck) godCheck.checked = Boolean(BASE_SHIP_STATS.godMode);
  const gridCheck = document.getElementById('dbg-debugBlastGrid');
  if (gridCheck) gridCheck.checked = Boolean(BASE_SHIP_STATS.debugBlastGrid);
  for (const key of enemyToggleKeys) {
    const el = document.getElementById(`dbg-${key}`);
    if (el) el.checked = Boolean(BASE_SHIP_STATS[key]);
  }
  for (const key of itemToggleKeys) {
    const el = document.getElementById(`dbg-${key}`);
    if (el) el.checked = BASE_SHIP_STATS[key] !== false;
  }
  curveEditor?.refresh();
}

for (const key of debugSliderKeys) {
  const input = document.getElementById(`dbg-${key}`);
  const valEl = document.getElementById(`val-${key}`);
  if (!input || !valEl) continue;
  input.addEventListener('input', () => {
    const val = parseFloat(input.value);
    BASE_SHIP_STATS[key] = val;
    valEl.textContent = formatDebugVal(key, val);

    if (key === 'worldScale') {
      applyWorldScaleLive();
    } else if (key === 'enemyCount' && phase === 'playing') {
      setEnemyCountLive(Math.round(val));
    } else if ((key === 'enemyBaseHp' || key === 'enemyHpPerWave') && phase === 'playing') {
      const targetMaxHp = Math.max(
        1,
        BASE_SHIP_STATS.enemyBaseHp + (wave - 1) * BASE_SHIP_STATS.enemyHpPerWave
      );
      for (const s of ships) {
        if (s.alive && s.team === 'yellow') {
          const ratio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
          s.maxHp = targetMaxHp;
          s.hp = Math.max(1, targetMaxHp * ratio);
          s._updateHealthBar();
          s._updateEnergyRing?.();
        }
      }
    } else if (key === 'turtleCount') {
      applyTurtleCountLive();
    } else if (key === 'icebergCount') {
      applyIcebergCountLive();
    } else if (key === 'cannonScale') {
      for (const s of ships) {
        if (s.alive) s._rebuildCannons();
      }
    } else if (
      (key === 'cannonRange' || key === 'blastRadius' || key === 'bomberBlastRadius') &&
      player &&
      player.isPlayer
    ) {
      player._rebuildAimGuides();
    }
  });
}

document.getElementById('dbg-rainEnabled')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.rainEnabled = e.target.checked;
});

document.getElementById('dbg-godMode')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.godMode = e.target.checked;
});

document.getElementById('dbg-debugBlastGrid')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.debugBlastGrid = e.target.checked;
});

function applyEnemyToggleLive(key, enabled) {
  if (phase !== 'playing' || !player) return;
  if (key === 'enableEnemyShips') {
    setEnemyCountLive(enabled ? BASE_SHIP_STATS.enemyCount : 0);
  } else if (key === 'enableSmallBombFish') {
    if (!enabled) monsters.removeByType('smallBombFish');
    else if (!monsters.bombFish.some((b) => !b.isLarge && b.alive)) {
      monsters.spawnBombFish(findSafeSpawnDir(player.position, 24, 42), false);
      monsters.spawnBombFish(findSafeSpawnDir(player.position, 24, 42), false);
    }
  } else if (key === 'enableLargeBombFish') {
    if (!enabled) monsters.removeByType('largeBombFish');
    else if (!monsters.bombFish.some((b) => b.isLarge && b.alive)) {
      monsters.spawnBombFish(findSafeSpawnDir(player.position, 28, 46), true);
    }
  } else if (key === 'enableFishSchools') {
    if (!enabled) monsters.removeByType('fishSchool');
    else if (monsters.fishSchools.length === 0) {
      monsters.spawnFishSchool(findSafeSpawnDir(player.position, 34, 52), player.position);
    }
  } else if (key === 'enableOctopus') {
    if (!enabled) monsters.removeByType('octopus');
    else if (monsters.octopuses.length === 0) {
      monsters.spawnOctopus(findSafeSpawnDir(player.position, 28, 46));
    }
  }
}

for (const key of enemyToggleKeys) {
  document.getElementById(`dbg-${key}`)?.addEventListener('change', (e) => {
    BASE_SHIP_STATS[key] = e.target.checked;
    applyEnemyToggleLive(key, e.target.checked);
  });
}

for (const key of itemToggleKeys) {
  document.getElementById(`dbg-${key}`)?.addEventListener('change', (e) => {
    BASE_SHIP_STATS[key] = e.target.checked;
    if (!e.target.checked && phase === 'playing') {
      itemManager.removeByItemId(itemToggleMap[key]);
    }
  });
}

document.getElementById('dbg-save')?.addEventListener('click', () => {
  try {
    saveModeDebugStats(mode);
    const label = MODE_LABELS[mode] || mode.toUpperCase();
    hud.showToast(`💾 ${label} SAVED`, '#f5efe0');
  } catch {
    hud.showToast('SAVE FAILED', '#e07660');
  }
});

document.getElementById('dbg-heal')?.addEventListener('click', () => {
  if (player && player.alive) {
    player.hp = player.maxHp;
    player._updateEnergyRing?.();
    hud.showToast('✚ HULL RESTORED', '#8edbd6');
  }
});

document.getElementById('dbg-restart')?.addEventListener('click', () => {
  startNewGame();
});

document.getElementById('dbg-reset')?.addEventListener('click', () => {
  resetModeDebugStats(mode);
  syncDebugInputs();
  applyWorldScaleLive();
  applyTurtleCountLive();
  applyIcebergCountLive();
  for (const s of ships) {
    if (s.alive) s._rebuildCannons();
  }
  if (phase === 'playing') {
    for (const key of enemyToggleKeys) {
      applyEnemyToggleLive(key, BASE_SHIP_STATS[key]);
    }
  }
  const label = MODE_LABELS[mode] || mode.toUpperCase();
  hud.showToast(`⚙ ${label} DEFAULTS`, '#f5efe0');
});

syncDebugInputs();

// ---- Main Loop ----
let lastTime = performance.now();
let elapsed = 0;

function updatePlayerControls(dt) {
  if (!player || !player.alive) return;

  if (keys.has('KeyS') || keys.has('ArrowDown')) {
    player.throttle = Math.max(0.0, player.throttle - dt * 0.85);
  } else if (keys.has('KeyW') || keys.has('ArrowUp')) {
    player.throttle = Math.min(1.0, player.throttle + dt * 0.85);
  } else {
    player.throttle = Math.min(1.0, player.throttle + dt * 0.45);
  }

  let turn = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) turn += 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) turn -= 1;
  player.turnInput = turn;
  player.boostInput = keys.has('Space');

  const chargeSpeed = BASE_SHIP_STATS.chargeSpeed;
  for (const side of ['port', 'starboard']) {
    const c = chargeState[side];
    if (c.active && player.canFire(side)) {
      c.value += c.dir * dt * chargeSpeed;
      if (c.value >= 1) {
        c.value = 1;
        c.dir = -1;
      } else if (c.value <= 0) {
        c.value = 0;
        c.dir = 1;
      }
      if (side === 'port') player.portAimPower = c.value;
      else player.starboardAimPower = c.value;
    }
  }

  // Recompute live mouse aim every frame so trajectory tracks the cursor as the ship sails & turns!
  if (mouseAim.active) {
    const aim = getAimForClientPoint(mouseAim.clientX, mouseAim.clientY);
    applyMouseAim(aim);
    if (aim.side === 'port') player.portAimPower = aim.power;
    else player.starboardAimPower = aim.power;
  }

  player.aimState.port = Boolean(chargeState.port.active || (mouseAim.active && mouseAim.side === 'port'));
  player.aimState.starboard = Boolean(
    chargeState.starboard.active || (mouseAim.active && mouseAim.side === 'starboard')
  );
  player.aimState.cancel = Boolean(mouseAim.active && mouseAim.cancel);
}

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  const board = isBoardMode();
  const R = getPlanetRadius();

  if (phase !== 'paused') {
    elapsed += dt;
    environment.update(
      elapsed,
      dt,
      phase === 'playing' && player && !board ? camUp : new THREE.Vector3(0, 1, 0)
    );

    if (phase === 'playing') {
      updatePlayerControls(dt);
    }

    coverManager.update(dt, elapsed, combat, findSafeSpawnDir, player ? player.position : null);

    for (const ship of ships) {
      if (!ship.isPlayer) {
        updateShipAI(ship, dt, ships, itemManager.items, combat, coverManager);
      }
      ship.update(dt, elapsed, ships);
    }

    coverManager.resolveShipCollisions(ships, dt);

    for (let i = ships.length - 1; i >= 0; i--) {
      if (ships[i].sinking && ships[i].sinkTimer > 3.2) {
        ships[i].dispose();
        ships.splice(i, 1);
      }
    }

    combat.update(dt, ships, monsters);
    monsters.update(
      dt,
      elapsed,
      player,
      ships,
      combat,
      findSafeSpawnDir,
      phase === 'playing',
      getUberSpawnScale()
    );
    itemManager.update(dt, elapsed, ships);
    deliveryManager.update(dt, elapsed, player, ships, findSafeSpawnDir, phase === 'playing');

    if (phase === 'playing') {
      if (mode !== 'uber') {
        const anyWaveEnemyEnabled =
          BASE_SHIP_STATS.enableEnemyShips || BASE_SHIP_STATS.enableOctopus;
        const enemiesLeft =
          ships.filter((s) => s.alive && s.team === 'yellow').length +
          monsters.octopuses.filter((o) => o.alive).length;
        if (anyWaveEnemyEnabled && enemiesLeft === 0) {
          waveBannerTimer += dt;
          if (waveBannerTimer > 1.8) {
            waveBannerTimer = 0;
            wave += 1;
            spawnWave(wave);
            hud.showToast(`WAVE ${wave} — REINFORCEMENTS INBOUND!`, '#facc15');
          }
        }
      }
      // Pass current screen-up compass north into minimap
      const radarNorth = camRefFwd.clone().applyAxisAngle(camUp, cameraYaw);
      const hudCharge = {
        port: {
          active: chargeState.port.active || (mouseAim.active && mouseAim.side === 'port' && !mouseAim.cancel),
          value: mouseAim.active && mouseAim.side === 'port' ? mouseAim.power : chargeState.port.value,
        },
        starboard: {
          active:
            chargeState.starboard.active ||
            (mouseAim.active && mouseAim.side === 'starboard' && !mouseAim.cancel),
          value:
            mouseAim.active && mouseAim.side === 'starboard'
              ? mouseAim.power
              : chargeState.starboard.value,
        },
      };
      hud.update(player, ships, itemManager.items, {
        mode,
        sunkCount,
        wave,
        charge: hudCharge,
        radarNorth,
        monsters,
        cover: coverManager,
        delivery: deliveryManager,
        camera,
      });
    } else if (phase === 'menu') {
      const yellows = ships.filter((s) => s.alive && s.team === 'yellow').length;
      const blues = ships.filter((s) => s.alive && s.team === 'blue').length;
      const wantYellows = board ? 4 : 6;
      const wantBlues = board ? 2 : 3;
      if (yellows < wantYellows || blues < wantBlues) {
        const pt = findSafeSpawnDir();
        ships.push(
          new Ship(scene, {
            id: nextShipId++,
            team: yellows < wantYellows ? 'yellow' : 'blue',
            isPlayer: false,
            bomberMode: mode === 'bomber',
            pos: pt,
            dir: pt,
          })
        );
      }
    }
  }

  // ---- Dual Camera Framing: Cutaway Isometric Diorama Board vs Spherical Ocean Planet ----
  if (board) {
    camUp.set(0, 1, 0);
    camRefFwd.set(0, 0, -1);
    shakeIntensity = Math.max(0, shakeIntensity - dt * 2.4);
    const ws = BASE_SHIP_STATS.worldScale || 1.0;

    if (phase === 'menu') {
      const swayYaw = Math.PI * 0.25 + Math.sin(elapsed * 0.22) * 0.11;
      const dist = 232 * (0.45 + 0.55 * ws);
      _orbitBack.set(Math.sin(swayYaw), 0, Math.cos(swayYaw)).normalize();
      _lookTarget.set(0, -1.5, 0);
      camera.position
        .copy(_lookTarget)
        .addScaledVector(camUp, Math.sin(0.62) * dist)
        .addScaledVector(_orbitBack, Math.cos(0.62) * dist);
      camera.up.set(0, 1, 0);
      camera.lookAt(_lookTarget);
    } else if (player) {
      // Follow ship gently while keeping the cutaway geological edges, waterfall & fortress framed!
      const followWeight = cameraZoom < 0.85 ? 0.68 : cameraZoom > 1.25 ? 0.12 : 0.34;
      _desiredTarget.set(
        player.position.x * followWeight,
        -1.2,
        player.position.z * followWeight
      );
      _lookTarget.lerp(_desiredTarget, Math.min(1, dt * 4.2));

      _orbitBack.copy(camRefFwd).negate().applyAxisAngle(camUp, cameraYaw).normalize();
      _camSide.crossVectors(camUp, _orbitBack).normalize();

      const dist = 224 * cameraZoom * (0.5 + 0.5 * ws);
      const sx = (Math.random() - 0.5) * shakeIntensity * 1.3;
      const sz = (Math.random() - 0.5) * shakeIntensity * 1.3;

      camera.position
        .copy(_lookTarget)
        .addScaledVector(camUp, Math.sin(cameraPitch) * dist)
        .addScaledVector(_orbitBack, Math.cos(cameraPitch) * dist + sz)
        .addScaledVector(_camSide, sx);

      camera.up.set(0, 1, 0);
      camera.lookAt(_lookTarget);
    }
  } else if (phase === 'menu') {
    // Full globe diorama orbit showcasing the tiny ocean planet in starry space!
    const a = 0.55 + elapsed * 0.08;
    const orbitDist = R * 4.4;
    camera.up.set(0, 1, 0);
    camera.position.set(
      Math.sin(a) * orbitDist * 0.88,
      orbitDist * 0.48,
      Math.cos(a) * orbitDist * 0.88
    );
    camera.lookAt(0, 0, 0);
    _focusPoint.copy(camera.position).setLength(R);
  } else if (player) {
    // Smoothly parallel-transport the camera tangent frame as player sails around the planet!
    _prevCamUp.copy(camUp);
    camUp.lerp(player.up, Math.min(1, dt * 4.8)).normalize();
    _deltaQuat.setFromUnitVectors(_prevCamUp, camUp);
    camRefFwd.applyQuaternion(_deltaQuat);
    camRefFwd.addScaledVector(camUp, -camRefFwd.dot(camUp)).normalize();

    shakeIntensity = Math.max(0, shakeIntensity - dt * 2.4);

    // Orbit offset vector in the ship's local tangent frame
    _orbitBack.copy(camRefFwd).negate().applyAxisAngle(camUp, cameraYaw).normalize();
    _camSide.crossVectors(camUp, _orbitBack).normalize();

    const dist = 132 * cameraZoom;
    // As user zooms far out, shift look-target gently inward so the whole planet frames nicely!
    const globeFrameBlend = Math.max(0, Math.min(1, (cameraZoom - 1.45) / 1.25));
    const targetRadius = R * (1 - globeFrameBlend * 0.55);
    _lookTarget.copy(camUp).multiplyScalar(targetRadius);

    const sx = (Math.random() - 0.5) * shakeIntensity * 1.3;
    const sz = (Math.random() - 0.5) * shakeIntensity * 1.3;

    camera.position
      .copy(_lookTarget)
      .addScaledVector(camUp, Math.sin(cameraPitch) * dist)
      .addScaledVector(_orbitBack, Math.cos(cameraPitch) * dist + sz)
      .addScaledVector(_camSide, sx);

    camera.up.copy(camUp);
    camera.lookAt(_lookTarget);
  }
  if (board || phase !== 'menu') _focusPoint.copy(_lookTarget);
  updateAimDebugVisual();

  // Keep the lens focused on whatever the camera is framing (miniature depth of field)
  post.render(scene, camera, camera.position.distanceTo(_focusPoint), elapsed);
}

startBackgroundDemo();
requestAnimationFrame(animate);
