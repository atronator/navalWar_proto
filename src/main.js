import * as THREE from 'three';
import { ARENA_RADIUS, BASE_SHIP_STATS, DEBUG_STORAGE_KEY, DEFAULT_SHIP_STATS, ISLANDS } from './config.js';
import { createEnvironment } from './environment.js';
import { Ship } from './ship.js';
import { CombatSystem } from './combat.js';
import { ItemManager } from './items.js';
import { updateShipAI } from './ai.js';
import { HudController } from './hud.js';
import { sound } from './audio.js';

// ---- Scene, Renderer & Camera ----
const container = document.getElementById('game-container');
const scene = new THREE.Scene();

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
container.appendChild(renderer.domElement);

// Low-FOV isometric diorama camera (gives crisp tabletop miniature proportions)
const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 1, 750);
const CAM_STORAGE_KEY = 'broadside_default_camera_v1';

function loadDefaultCamera() {
  try {
    const raw = localStorage.getItem(CAM_STORAGE_KEY);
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
  return { yaw: 0.67, pitch: 0.76, zoom: 1.0 };
}

let defaultCam = loadDefaultCamera();
let cameraZoom = defaultCam.zoom; // 0.65 (close) to 1.65 (wide fleet view)
let cameraYaw = defaultCam.yaw;
let cameraPitch = defaultCam.pitch;
let isOrbiting = false;
let lastMouseX = 0;
let lastMouseY = 0;
let shakeIntensity = 0;
const cameraTarget = new THREE.Vector3(0, 0, 0);

const environment = createEnvironment(scene);
const hud = new HudController();

// ---- Game State ----
let ships = [];
let nextShipId = 1;
let player = null;
let mode = 'skirmish'; // 'skirmish' | 'solo'
let phase = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
let wave = 1;
let sunkCount = 0;
let itemsLooted = 0;
let waveBannerTimer = 0;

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
  if (def.id !== 'repair') {
    hud.pulseStat(def.id);
  }
});

const combat = new CombatSystem(
  scene,
  (sunkShip, killer) => {
    // Drop 1-2 upgrade crates where the enemy sank
    if (sunkShip.team === 'yellow') {
      const drops = Math.random() < 0.45 ? 2 : 1;
      for (let i = 0; i < drops; i++) {
        itemManager.spawnAt(
          sunkShip.position.x + (Math.random() - 0.5) * 5,
          sunkShip.position.z + (Math.random() - 0.5) * 5
        );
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
  }
);

// ---- Spawning Helpers ----
function findSafeSpawn(minDistFromCenter, maxDistFromCenter) {
  for (let i = 0; i < 40; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = minDistFromCenter + Math.random() * (maxDistFromCenter - minDistFromCenter);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;

    let safe = true;
    for (const isl of ISLANDS) {
      if (Math.hypot(x - isl.x, z - isl.z) < isl.radius + 11) {
        safe = false;
        break;
      }
    }
    if (!safe) continue;

    for (const s of ships) {
      if (s.alive && Math.hypot(x - s.position.x, z - s.position.z) < 12) {
        safe = false;
        break;
      }
    }
    if (safe) return { x, z };
  }
  return { x: 0, z: 30 };
}

function clearEntities() {
  for (const s of ships) s.dispose();
  ships = [];
  player = null;
  combat.clear();
  itemManager.clear();
}

function spawnSingleEnemy(waveNum = 1) {
  const pos = findSafeSpawn(42, ARENA_RADIUS - 18);
  const heading = Math.atan2(-pos.x, -pos.z);
  const enemy = new Ship(scene, {
    id: nextShipId++,
    team: 'yellow',
    isPlayer: false,
    x: pos.x,
    z: pos.z,
    heading,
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
  const enemyCount = BASE_SHIP_STATS.enemyCount + (waveNum - 1) * (mode === 'skirmish' ? 2 : 1);
  for (let i = 0; i < enemyCount; i++) {
    spawnSingleEnemy(waveNum);
  }

  // Replenish a blue escort in skirmish mode if player lost allies
  if (mode === 'skirmish' && phase === 'playing') {
    const blueAllies = ships.filter((s) => s.alive && s.team === 'blue' && !s.isPlayer).length;
    const needed = Math.max(0, 2 - blueAllies);
    for (let i = 0; i < needed; i++) {
      const pos = findSafeSpawn(18, 42);
      ships.push(
        new Ship(scene, {
          id: nextShipId++,
          team: 'blue',
          isPlayer: false,
          x: pos.x,
          z: pos.z,
          heading: Math.PI,
          maxHp: 95,
        })
      );
    }
  }
}

function startBackgroundDemo() {
  clearEntities();
  phase = 'menu';
  for (let i = 0; i < 4; i++) {
    const pos = findSafeSpawn(16, 62);
    ships.push(
      new Ship(scene, {
        id: nextShipId++,
        team: 'blue',
        isPlayer: false,
        x: pos.x,
        z: pos.z,
        heading: Math.random() * Math.PI * 2,
      })
    );
  }
  for (let i = 0; i < 6; i++) {
    const pos = findSafeSpawn(26, 76);
    ships.push(
      new Ship(scene, {
        id: nextShipId++,
        team: 'yellow',
        isPlayer: false,
        x: pos.x,
        z: pos.z,
        heading: Math.random() * Math.PI * 2,
      })
    );
  }
  for (let i = 0; i < 6; i++) itemManager.spawnAmbient();
}

function startNewGame() {
  sound.init();
  clearEntities();
  resetChargeState();

  phase = 'playing';
  wave = 1;
  sunkCount = 0;
  itemsLooted = 0;
  waveBannerTimer = 0;

  // Spawn Player Flagship facing north (-Z)
  player = new Ship(scene, {
    id: nextShipId++,
    team: 'blue',
    isPlayer: true,
    x: 0,
    z: 14,
    heading: Math.PI,
    maxHp: 120,
  });
  ships.push(player);

  // Spawn initial crates around the player so upgrades are immediately discoverable
  const starterItems = ['shipSpeed', 'fireRate', 'ballSpeed', 'cannonCount', 'blastRadius', 'cannonRange'];
  starterItems.forEach((itemId, i) => {
    const a = (i / starterItems.length) * Math.PI * 2;
    itemManager.spawnAt(Math.cos(a) * 28, 14 + Math.sin(a) * 28, itemId);
  });

  spawnWave(wave);

  document.getElementById('menu-overlay').classList.add('hidden');
  document.getElementById('gameover-overlay').classList.add('hidden');
  hud.setVisible(true);
  hud.showToast('WAVE 1 — BROADSIDE ENGAGE!', '#7dd3fc');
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
    cameraYaw = defaultCam.yaw;
    cameraPitch = defaultCam.pitch;
    cameraZoom = defaultCam.zoom;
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
  isOrbiting = false;
  renderer.domElement.style.cursor = 'default';
});

renderer.domElement.addEventListener('mousedown', (e) => {
  // Alt + Drag (or Middle-Click Drag) orbits & tilts camera angle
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
    startCharge('port');
  } else if (e.button === 2) {
    startCharge('starboard');
  }
});

window.addEventListener('mousemove', (e) => {
  if (!isOrbiting) {
    renderer.domElement.style.cursor = e.altKey ? 'grab' : 'default';
    return;
  }
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;

  cameraYaw -= dx * 0.0065;
  cameraPitch = Math.max(0.24, Math.min(1.42, cameraPitch + dy * 0.0055));
});

window.addEventListener('mouseup', (e) => {
  if (isOrbiting) {
    isOrbiting = false;
    renderer.domElement.style.cursor = 'default';
  }
  if (e.button === 0) {
    releaseCharge('port');
  } else if (e.button === 2) {
    releaseCharge('starboard');
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

window.addEventListener(
  'wheel',
  (e) => {
    cameraZoom = Math.max(0.65, Math.min(1.65, cameraZoom + e.deltaY * 0.0008));
  },
  { passive: true }
);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- UI Buttons ----
document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    mode = btn.dataset.mode;
  });
});

document.getElementById('btn-start').addEventListener('click', startNewGame);
document.getElementById('btn-restart').addEventListener('click', startNewGame);

const saveCamBtn = document.getElementById('btn-save-cam');
saveCamBtn.addEventListener('click', () => {
  defaultCam = { yaw: cameraYaw, pitch: cameraPitch, zoom: cameraZoom };
  try {
    localStorage.setItem(CAM_STORAGE_KEY, JSON.stringify(defaultCam));
  } catch {
    // ignore storage errors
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
  'enemyCount',
  'shipSpeed',
  'enemySpeed',
  'turnRate',
  'ballSpeed',
  'cannonRange',
  'reloadTime',
  'blastRadius',
  'damage',
  'chargeSpeed',
];

function syncDebugInputs() {
  for (const key of debugSliderKeys) {
    const input = document.getElementById(`dbg-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    if (!input || !valEl) continue;
    input.value = String(BASE_SHIP_STATS[key]);
    valEl.textContent = Number.isInteger(BASE_SHIP_STATS[key])
      ? String(BASE_SHIP_STATS[key])
      : BASE_SHIP_STATS[key].toFixed(key === 'turnRate' || key === 'chargeSpeed' ? 2 : 1);
  }
  const godCheck = document.getElementById('dbg-godMode');
  if (godCheck) godCheck.checked = Boolean(BASE_SHIP_STATS.godMode);
}

for (const key of debugSliderKeys) {
  const input = document.getElementById(`dbg-${key}`);
  const valEl = document.getElementById(`val-${key}`);
  if (!input || !valEl) continue;
  input.addEventListener('input', () => {
    const val = parseFloat(input.value);
    BASE_SHIP_STATS[key] = val;
    valEl.textContent = Number.isInteger(val)
      ? String(val)
      : val.toFixed(key === 'turnRate' || key === 'chargeSpeed' ? 2 : 1);

    if (key === 'enemyCount' && phase === 'playing') {
      setEnemyCountLive(Math.round(val));
    } else if ((key === 'cannonRange' || key === 'blastRadius') && player && player.isPlayer) {
      player._rebuildAimGuides();
    }
  });
}

document.getElementById('dbg-godMode')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.godMode = e.target.checked;
});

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
  if (player && player.isPlayer) player._rebuildAimGuides();
  if (phase === 'playing') setEnemyCountLive(BASE_SHIP_STATS.enemyCount);
  hud.showToast('⚙ DEFAULTS RESTORED', '#f5efe0');
});

syncDebugInputs();

// ---- Main Loop ----
let lastTime = performance.now();
let elapsed = 0;

function updatePlayerControls(dt) {
  if (!player || !player.alive) return;

  // Sail throttle
  if (keys.has('KeyW') || keys.has('ArrowUp')) {
    player.throttle = Math.min(1.0, player.throttle + dt * 0.85);
  }
  if (keys.has('KeyS') || keys.has('ArrowDown')) {
    player.throttle = Math.max(0.0, player.throttle - dt * 0.85);
  }

  // Rudder turning: A = Port (Left, +1), D = Starboard (Right, -1)
  let turn = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) turn += 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) turn -= 1;
  player.turnInput = turn;

  // Oscillate broadside strength bars up & down while held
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

  if (phase !== 'paused') {
    elapsed += dt;
    environment.update(elapsed, dt, cameraTarget);

    if (phase === 'playing') {
      updatePlayerControls(dt);
    }

    // Update AI & all ships
    for (const ship of ships) {
      if (!ship.isPlayer) {
        updateShipAI(ship, dt, ships, itemManager.items, combat);
      }
      ship.update(dt, elapsed, ships);
    }

    // Remove fully sunk ships
    for (let i = ships.length - 1; i >= 0; i--) {
      if (ships[i].sinking && ships[i].sinkTimer > 3.2) {
        ships[i].dispose();
        ships.splice(i, 1);
      }
    }

    combat.update(dt, ships);
    itemManager.update(dt, elapsed, ships);

    // Wave progression during gameplay
    if (phase === 'playing') {
      const enemiesLeft = ships.filter((s) => s.alive && s.team === 'yellow').length;
      if (enemiesLeft === 0) {
        waveBannerTimer += dt;
        if (waveBannerTimer > 1.8) {
          waveBannerTimer = 0;
          wave += 1;
          spawnWave(wave);
          hud.showToast(`WAVE ${wave} — REINFORCEMENTS INBOUND!`, '#facc15');
        }
      }
      hud.update(player, ships, itemManager.items, { sunkCount, wave, charge: chargeState });
    } else if (phase === 'menu') {
      // Keep demo battle populated
      const yellows = ships.filter((s) => s.alive && s.team === 'yellow').length;
      const blues = ships.filter((s) => s.alive && s.team === 'blue').length;
      if (yellows < 4 || blues < 2) {
        const pos = findSafeSpawn(22, 68);
        ships.push(
          new Ship(scene, {
            id: nextShipId++,
            team: yellows < 4 ? 'yellow' : 'blue',
            isPlayer: false,
            x: pos.x,
            z: pos.z,
            heading: Math.random() * Math.PI * 2,
          })
        );
      }
    }
  }

  // Isometric diorama camera tracking
  if (phase === 'menu') {
    const camAngle = 0.65 + elapsed * 0.06;
    cameraTarget.set(16, 0, -14);
    camera.position.set(
      cameraTarget.x + Math.sin(camAngle) * 145,
      108,
      cameraTarget.z + Math.cos(camAngle) * 145
    );
    camera.lookAt(cameraTarget);
  } else if (player) {
    const desiredTarget = player.position;
    cameraTarget.lerp(desiredTarget, Math.min(1, dt * 4.5));

    shakeIntensity = Math.max(0, shakeIntensity - dt * 2.4);
    const sx = (Math.random() - 0.5) * shakeIntensity * 1.4;
    const sz = (Math.random() - 0.5) * shakeIntensity * 1.4;

    const dist = 136 * cameraZoom;
    const horiz = Math.cos(cameraPitch) * dist;
    const vert = Math.sin(cameraPitch) * dist;

    camera.position.set(
      cameraTarget.x + Math.sin(cameraYaw) * horiz + sx,
      vert,
      cameraTarget.z + Math.cos(cameraYaw) * horiz + sz
    );
    camera.lookAt(cameraTarget);
  }

  renderer.render(scene, camera);
}

// Start with a lively background demo behind the menu!
startBackgroundDemo();
requestAnimationFrame(animate);
