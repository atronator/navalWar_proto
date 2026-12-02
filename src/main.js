import * as THREE from 'three';
import { BASE_SHIP_STATS, DEBUG_STORAGE_KEY, DEFAULT_SHIP_STATS, ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  setWorldTopology,
  surfaceDistance,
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
let mode = 'skirmish'; // 'skirmish' | 'solo' | 'bomber'
let phase = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
let wave = 1;
let sunkCount = 0;
let itemsLooted = 0;
let waveBannerTimer = 0;

function getActiveDefaultCam() {
  return isBoardMode() ? defaultBoardCam : defaultSphereCam;
}

function applyModeTopology() {
  const board = mode === 'bomber';
  setWorldTopology(board ? 'board' : 'sphere');
  environment.setTopology(board ? 'board' : 'sphere');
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
  } else if (def.id !== 'repair') {
    hud.pulseStat(def.id);
  }
});

const monsters = new MonsterManager(
  scene,
  itemManager,
  (monsterType, fromPlayer) => {
    if (phase === 'playing' && fromPlayer) {
      sunkCount += 1;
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
      const drops = Math.random() < 0.45 ? 2 : 1;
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
        itemManager.spawnAtPoint(dropPos);
      }
      if (phase === 'playing') {
        sunkCount += 1;
        if (killer && killer.isPlayer) {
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
combat.setCoverManager(coverManager);

// ---- Dual-Topology Safe Spawning Helper (Isometric Board & Spherical Planet) ----
function findSafeSpawnDir(nearRef = null, minDist = 26, maxDist = 95) {
  if (isBoardMode()) {
    const B = getBoardHalfSize();
    const bound = B - 6.5;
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
        if (Math.abs(cx) > bound || Math.abs(cz) > bound) {
          cx = (Math.random() * 2 - 1) * bound;
          cz = (Math.random() * 2 - 1) * bound;
        }
      } else {
        cx = (Math.random() * 2 - 1) * bound;
        cz = (Math.random() * 2 - 1) * bound;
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
}

function spawnSingleEnemy(waveNum = 1) {
  const board = isBoardMode();
  const near = player ? player.position : board ? new THREE.Vector3(0, 0, 10) : new THREE.Vector3(0, 1, 0);
  const spawnPt = findSafeSpawnDir(
    near,
    board ? 24 : 34,
    board ? getBoardHalfSize() * 1.3 : Math.max(70, getPlanetRadius() * 2.2)
  );
  const enemy = new Ship(scene, {
    id: nextShipId++,
    team: 'yellow',
    isPlayer: false,
    bomberMode: mode === 'bomber',
    pos: spawnPt,
    dir: spawnPt,
    maxHp: 75 + (waveNum - 1) * 15,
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
  if (BASE_SHIP_STATS.enableEnemyShips) {
    const enemyCount = BASE_SHIP_STATS.enemyCount + (waveNum - 1) * (mode === 'skirmish' ? 2 : 1);
    for (let i = 0; i < enemyCount; i++) {
      spawnSingleEnemy(waveNum);
    }
  }

  if (phase === 'playing') {
    const near = player ? player.position : new THREE.Vector3(0, 1, 0);
    monsters.spawnWaveMonsters(waveNum, findSafeSpawnDir, near);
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
  if (board) {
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
        bomberMode: board,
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
        bomberMode: board,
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
      bomberMode: true,
      pos: startPos,
      forward: startFwd,
      maxHp: 120,
    });
    ships.push(player);

    coverManager.populateBomberArena(findSafeSpawnDir, player.position);

    starterItems.forEach((itemId, i) => {
      const a = (i / starterItems.length) * Math.PI * 2 + 0.35;
      const pt = new THREE.Vector3(Math.cos(a) * 22, 0, Math.sin(a) * 22);
      itemManager.spawnAtPoint(pt, itemId);
    });
  } else {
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

  spawnWave(wave);

  document.getElementById('menu-overlay').classList.add('hidden');
  document.getElementById('gameover-overlay').classList.add('hidden');
  hud.setVisible(true);
  hud.showToast(
    mode === 'bomber'
      ? '💣 BOMBER SEA — USE TURTLES & ICEBERGS FOR BLAST COVER!'
      : 'WAVE 1 — BROADSIDE ENGAGE!',
    mode === 'bomber' ? '#facc15' : '#7dd3fc'
  );
}

function triggerGameOver() {
  phase = 'gameover';
  document.getElementById('final-sunk').textContent = String(sunkCount);
  document.getElementById('final-wave').textContent = String(wave);
  document.getElementById('final-items').textContent = String(itemsLooted);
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
    if (!e.repeat) {
      startCharge('port');
      startCharge('starboard');
    }
  } else if (code === 'KeyR') {
    const activeCam = getActiveDefaultCam();
    cameraYaw = activeCam.yaw;
    cameraPitch = activeCam.pitch;
    cameraZoom = activeCam.zoom;
    hud.showToast('CAMERA RESET', '#8edbd6');
  } else if (code === 'Escape') {
    togglePause();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyQ') {
    releaseCharge('port');
  } else if (e.code === 'KeyE') {
    releaseCharge('starboard');
  } else if (e.code === 'Space') {
    releaseCharge('port');
    releaseCharge('starboard');
  } else if (e.key === 'Alt') {
    isOrbiting = false;
    renderer.domElement.style.cursor = 'default';
  }
});

window.addEventListener('blur', () => {
  keys.clear();
  resetChargeState();
  mouseChargeSide = null;
  isOrbiting = false;
  renderer.domElement.style.cursor = 'default';
});

const _raycaster = new THREE.Raycaster();
const _mouseNdc = new THREE.Vector2();
const _shipPlane = new THREE.Plane();
const _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _planeHit = new THREE.Vector3();
const _projOrigin = new THREE.Vector3();
const _projPort = new THREE.Vector3();
const _planetSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 64);
let mouseChargeSide = null;

function getSideForClientPoint(clientX, clientY) {
  if (!player) return 'port';
  const rect = renderer.domElement.getBoundingClientRect();
  _mouseNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );

  _raycaster.setFromCamera(_mouseNdc, camera);

  // In Isometric Board mode, intersect directly with the flat sea plane y = 0!
  if (isBoardMode()) {
    if (_raycaster.ray.intersectPlane(_waterPlane, _planeHit)) {
      const rel = _planeHit.sub(player.position);
      return rel.dot(player.getPortDir()) >= 0 ? 'port' : 'starboard';
    }
  } else {
    // Exact 3D intersection on the spherical ocean surface
    _planetSphere.radius = getPlanetRadius();
    if (_raycaster.ray.intersectSphere(_planetSphere, _planeHit)) {
      const rel = _planeHit.sub(player.position);
      return rel.dot(player.getPortDir()) >= 0 ? 'port' : 'starboard';
    }

    // Fallback: ship's local tangent plane
    _shipPlane.setFromNormalAndCoplanarPoint(player.up, player.position);
    if (_raycaster.ray.intersectPlane(_shipPlane, _planeHit)) {
      const rel = _planeHit.sub(player.position);
      return rel.dot(player.getPortDir()) >= 0 ? 'port' : 'starboard';
    }
  }

  // Screen-space fallback
  _projOrigin.copy(player.position).project(camera);
  _projPort.copy(player.position).addScaledVector(player.getPortDir(), 5).project(camera);
  const sx = _mouseNdc.x - _projOrigin.x;
  const sy = _mouseNdc.y - _projOrigin.y;
  const px = _projPort.x - _projOrigin.x;
  const py = _projPort.y - _projOrigin.y;
  return sx * px + sy * py >= 0 ? 'port' : 'starboard';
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
    const side = getSideForClientPoint(e.clientX, e.clientY);
    mouseChargeSide = side;
    player.hoveredSide = side;
    startCharge(side);
  }
});

window.addEventListener('mousemove', (e) => {
  if (!isOrbiting) {
    renderer.domElement.style.cursor = e.altKey ? 'grab' : 'default';
    if (phase === 'playing' && player && player.alive && !mouseChargeSide) {
      player.hoveredSide = getSideForClientPoint(e.clientX, e.clientY);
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
  if (e.button === 0 && mouseChargeSide) {
    const side = mouseChargeSide;
    mouseChargeSide = null;
    releaseCharge(side);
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
  'enemyCount',
  'shipSpeed',
  'enemySpeed',
  'octopusDelay',
  'turnRate',
  'ballSpeed',
  'cannonRange',
  'reloadTime',
  'blastRadius',
  'bomberBlastRadius',
  'bomberFuse',
  'damage',
  'chargeSpeed',
];

// Debug panel tab switching (Player & World vs Enemies)
document.querySelectorAll('.dbg-tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.tab;
    document.querySelectorAll('.dbg-tab').forEach((b) => b.classList.toggle('active', b === tabBtn));
    document.getElementById('dbg-tab-general')?.classList.toggle('hidden', target !== 'general');
    document.getElementById('dbg-tab-enemies')?.classList.toggle('hidden', target !== 'enemies');
  });
});

function applyWorldScaleLive() {
  environment.updateWorldScale();
  coverManager.syncToPlanetRadius();
  monsters.syncToPlanetRadius();
  for (const s of ships) {
    s.syncToPlanetRadius();
  }
}

function formatDebugVal(key, val) {
  if (Number.isInteger(val) && key !== 'worldScale') return String(val);
  if (key === 'worldScale' || key === 'turnRate' || key === 'chargeSpeed') return val.toFixed(2);
  return val.toFixed(1);
}

const enemyToggleKeys = [
  'enableEnemyShips',
  'enableSmallBombFish',
  'enableLargeBombFish',
  'enableFishSchools',
  'enableOctopus',
];

function syncDebugInputs() {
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
  for (const key of enemyToggleKeys) {
    const el = document.getElementById(`dbg-${key}`);
    if (el) el.checked = Boolean(BASE_SHIP_STATS[key]);
  }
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

document.getElementById('dbg-save')?.addEventListener('click', () => {
  try {
    localStorage.setItem(DEBUG_STORAGE_KEY, JSON.stringify(BASE_SHIP_STATS));
    hud.showToast('💾 SETTINGS SAVED', '#f5efe0');
  } catch {
    hud.showToast('SAVE FAILED', '#e07660');
  }
});

document.getElementById('dbg-heal')?.addEventListener('click', () => {
  if (player && player.alive) {
    player.hp = player.maxHp;
    hud.showToast('✚ HULL RESTORED', '#8edbd6');
  }
});

document.getElementById('dbg-reset')?.addEventListener('click', () => {
  Object.assign(BASE_SHIP_STATS, DEFAULT_SHIP_STATS);
  try {
    localStorage.removeItem(DEBUG_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  syncDebugInputs();
  applyWorldScaleLive();
  if (phase === 'playing') {
    for (const key of enemyToggleKeys) {
      applyEnemyToggleLive(key, BASE_SHIP_STATS[key]);
    }
  }
  hud.showToast('⚙ DEFAULTS RESTORED', '#f5efe0');
});

syncDebugInputs();

// ---- Main Loop ----
let lastTime = performance.now();
let elapsed = 0;

function updatePlayerControls(dt) {
  if (!player || !player.alive) return;

  if (keys.has('KeyW') || keys.has('ArrowUp')) {
    player.throttle = Math.min(1.0, player.throttle + dt * 0.85);
  }
  if (keys.has('KeyS') || keys.has('ArrowDown')) {
    player.throttle = Math.max(0.0, player.throttle - dt * 0.85);
  }

  let turn = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) turn += 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) turn -= 1;
  player.turnInput = turn;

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
    } else {
      if (side === 'port') player.portAimPower = 1.0;
      else player.starboardAimPower = 1.0;
    }
  }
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

    coverManager.resolveShipCollisions(ships);

    for (let i = ships.length - 1; i >= 0; i--) {
      if (ships[i].sinking && ships[i].sinkTimer > 3.2) {
        ships[i].dispose();
        ships.splice(i, 1);
      }
    }

    combat.update(dt, ships, monsters);
    monsters.update(dt, elapsed, player, ships, combat, findSafeSpawnDir, phase === 'playing');
    itemManager.update(dt, elapsed, ships);

    if (phase === 'playing') {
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
      // Pass current screen-up compass north into minimap
      const radarNorth = camRefFwd.clone().applyAxisAngle(camUp, cameraYaw);
      hud.update(player, ships, itemManager.items, {
        sunkCount,
        wave,
        charge: chargeState,
        radarNorth,
        monsters,
        cover: coverManager,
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
            bomberMode: board,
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

  // Keep the lens focused on whatever the camera is framing (miniature depth of field)
  post.render(scene, camera, camera.position.distanceTo(_focusPoint), elapsed);
}

startBackgroundDemo();
requestAnimationFrame(animate);
