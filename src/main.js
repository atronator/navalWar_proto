import * as THREE from 'three';
import {
  BASE_SHIP_STATS,
  DIFFICULTY_CURVE_DEFS,
  ENEMY_UNLOCK_DEFS,
  ISLANDS,
  MODE_LABELS,
  getDifficultyCurveValue,
  isEnemyUnlocked,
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
import { BUILDING_HUBS, BUILDING_HUB_MAP } from './islandTown.js';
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
  environment.setWaterPalette(mode === 'uber' || mode === 'bomber' ? 'bomber' : 'classic');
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
  const isCashableStat =
    def.id === 'shipSpeed' ||
    def.id === 'fireRate' ||
    def.id === 'ballSpeed' ||
    def.id === 'cannonCount' ||
    def.id === 'blastRadius' ||
    def.id === 'cannonRange';
  if (mode === 'uber' && deliveryManager.active && !applied && isCashableStat) {
    deliveryManager.cash += 25;
    deliveryManager.score += 25;
    hud.pulseMetric('cash');
    hud.pulseMetric('points');
    hud.showToast(`${def.symbol} ${def.label} MAX → +$25 CASH!`, '#facc15');
    return;
  }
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
            const baseBonus = sunkShip.isIronclad ? 16 : 10;
            const shipTimeBonus = baseBonus + Math.min(8, (wave - 1) * 2);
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
  const stage = getDifficultyStage();
  const scale = getUberSpawnScale();
  if (BASE_SHIP_STATS.enableEnemyShips && isEnemyUnlocked('enemyShip', stage)) {
    const baseTarget = Math.max(0, Math.round(BASE_SHIP_STATS.enemyCount));
    const targetCount = baseTarget > 0 ? Math.max(1, Math.round(baseTarget * scale)) : 0;
    const aliveEnemies = ships.filter((s) => s.alive && s.team === 'yellow').length;
    const toSpawn = Math.max(0, targetCount - aliveEnemies);
    for (let i = 0; i < toSpawn; i++) {
      spawnSingleEnemy(wave);
    }
  }
  if (
    BASE_SHIP_STATS.enableEnemyShips &&
    isEnemyUnlocked('ironclad', stage) &&
    !ships.some((s) => s.alive && s.isIronclad)
  ) {
    spawnSingleEnemy(wave, true);
  }
  const near = player.position;
  if (BASE_SHIP_STATS.enableSmallBombFish && isEnemyUnlocked('smallBombFish', stage)) {
    const smallCount = Math.round((2 + Math.min(4, wave)) * scale);
    for (let i = 0; i < smallCount; i++) {
      monsters.spawnBombFish(findSafeSpawnDir(near, 24, 62), false);
    }
  }
  if (BASE_SHIP_STATS.enableLargeBombFish && isEnemyUnlocked('largeBombFish', stage)) {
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
  (metric) => hud.pulseMetric(metric),
  (statKey, cashAmount) => {
    hud.pulseStat(statKey);
    if (cashAmount) hud.showUpgradeCashOutPop(statKey, cashAmount);
  },
  (permLevels, completedDeliveries, buildingLevels) => {
    environment.syncHarborTown(permLevels, completedDeliveries, true, buildingLevels);
  }
);
combat.setDeliveryManager(deliveryManager);

// ---- Harbor Island Upgrade View (Uber Delivery) ----
const harborShopModal = document.getElementById('harbor-shop-modal');
const harborShopGrid = document.getElementById('harbor-shop-grid');
const shopCashBalanceEl = document.getElementById('shop-cash-balance');
const shopNextOrderEl = document.getElementById('shop-next-order');
const shopBadgeEl = document.getElementById('shop-badge');
const islandPillsEl = document.getElementById('island-building-pills');
const islandInspectorEmptyEl = document.getElementById('island-inspector-empty');
const islandInspectorContentEl = document.getElementById('island-inspector-content');
const inspectorCategoryEl = document.getElementById('inspector-category');
const inspectorTitleEl = document.getElementById('inspector-title');
const inspectorLevelEl = document.getElementById('inspector-level');
const inspectorDescEl = document.getElementById('inspector-desc');
const btnBuildUpgradeEl = document.getElementById('btn-build-upgrade');
const inspectorUpgradesSectionEl = document.getElementById('inspector-upgrades-section');
const inspectorEcoNoteEl = document.getElementById('inspector-eco-note');

let selectedBuildingId = null;
let islandViewYaw = 0.35;
let islandViewPitch = 0.56;
let islandViewDist = 44;
let islandDragState = null;

const HARBOR_SHOP_ITEMS = [
  { key: 'cannonCount', icon: '🔫', name: 'Extra Cannon', desc: '+1 cannon per broadside', baseCost: 90, stepCost: 70, maxLv: 8 },
  { key: 'damage', icon: '💥', name: 'Cannon Damage', desc: '+20% shot damage', baseCost: 65, stepCost: 45, maxLv: 8 },
  { key: 'fireRate', icon: '⚡', name: 'Reload Speed', desc: 'Faster broadside reload', baseCost: 60, stepCost: 40, maxLv: 8 },
  { key: 'cannonRange', icon: '🎯', name: 'Cannon Range', desc: '+16% shot range', baseCost: 55, stepCost: 35, maxLv: 8 },
  { key: 'ballSpeed', icon: '☄', name: 'Ball Speed', desc: '+14% projectile speed', baseCost: 50, stepCost: 35, maxLv: 8 },
  { key: 'blastRadius', icon: '💣', name: 'Blast Radius', desc: '+24% splash radius', baseCost: 60, stepCost: 40, maxLv: 8 },
  { key: 'shipSpeed', icon: '⛵', name: 'Ship Speed', desc: '+14% sailing speed', baseCost: 60, stepCost: 40, maxLv: 8 },
  { key: 'splashShield', icon: '🌊', name: 'Splash Shield', desc: '+18% drift shield size', baseCost: 65, stepCost: 45, maxLv: 8 },
  { key: 'maxCargo', icon: '📦', name: 'Cargo Capacity', desc: '+1 max cargo (mission = max - 4)', baseCost: 85, stepCost: 60, maxLv: 9 },
  { key: 'maxHp', icon: '🛡', name: 'Max Hull', desc: '+20% max hull & +30 HP', baseCost: 70, stepCost: 50, maxLv: 8 },
  { key: 'repairInstant', icon: '✚', name: 'Repair Hull', desc: 'Restore +40 HP now', flatCost: 35, instant: true },
  { key: 'boostInstant', icon: '🔋', name: 'Refill Boost', desc: 'Fill boost gauge to 100%', flatCost: 30, instant: true },
];

function getShopItemCost(item) {
  if (item.instant) return item.flatCost;
  const baseLv = item.key === 'cannonCount' ? Math.max(1, Math.round(BASE_SHIP_STATS.cannonCount || 2)) : 1;
  const curLv = deliveryManager.permLevels[item.key] || baseLv;
  const bought = Math.max(0, curLv - baseLv);
  return item.baseCost + bought * item.stepCost;
}

function updateHarborShopBadge() {
  if (!shopBadgeEl) return;
  const town = environment.getHarborTownTier();
  shopBadgeEl.textContent = `⚓ ${town.label.toUpperCase()} · TIER ${town.tier} · DELIVERY #${deliveryManager.turn}`;
}

function getBuildingCost(hub, curLv) {
  return hub.buildCost + curLv * hub.stepCost;
}

function selectIslandBuilding(buildingId) {
  selectedBuildingId = buildingId && BUILDING_HUB_MAP[buildingId] ? buildingId : null;
  environment.getIslandTown()?.setSelectedBuilding(selectedBuildingId);
  renderHarborShop();
}

function pickIslandBuildingAt(clientX, clientY) {
  const town = environment.getIslandTown();
  if (!town) return null;
  const meshes = town.getInteractiveMeshes();
  if (!meshes.length) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  _mouseNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  _mouseNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  _raycaster.setFromCamera(_mouseNdc, camera);
  const hits = _raycaster.intersectObjects(meshes, false);
  for (const hit of hits) {
    const id = hit.object?.userData?.buildingId;
    if (id && BUILDING_HUB_MAP[id]) return id;
  }
  return null;
}

function renderHarborShop() {
  if (!harborShopGrid || !player) return;
  updateHarborShopBadge();
  if (shopCashBalanceEl) shopCashBalanceEl.textContent = `$${deliveryManager.cash || 0}`;

  if (islandPillsEl) {
    islandPillsEl.innerHTML = '';
    for (const hub of BUILDING_HUBS) {
      const lv = deliveryManager.buildingLevels?.[hub.id] || 0;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `island-pill-btn${hub.isEcosystem ? ' eco' : ''}${selectedBuildingId === hub.id ? ' active' : ''}`;
      pill.textContent = `${hub.icon} ${hub.name} ${lv > 0 ? `Lv.${lv}` : 'Plot'}`;
      pill.addEventListener('click', () => selectIslandBuilding(hub.id));
      islandPillsEl.appendChild(pill);
    }
  }

  const hub = selectedBuildingId ? BUILDING_HUB_MAP[selectedBuildingId] : null;
  if (!hub) {
    islandInspectorEmptyEl?.classList.remove('hidden');
    islandInspectorContentEl?.classList.add('hidden');
    return;
  }

  islandInspectorEmptyEl?.classList.add('hidden');
  islandInspectorContentEl?.classList.remove('hidden');

  const bLv = deliveryManager.buildingLevels?.[hub.id] || 0;
  if (inspectorCategoryEl) inspectorCategoryEl.textContent = hub.category;
  if (inspectorTitleEl) inspectorTitleEl.textContent = `${hub.icon} ${hub.name}`;
  if (inspectorLevelEl) {
    inspectorLevelEl.textContent = bLv > 0 ? `Lv.${bLv}/${hub.maxLv}` : 'Not Built';
  }
  if (inspectorDescEl) inspectorDescEl.textContent = hub.desc;

  if (btnBuildUpgradeEl) {
    const bCost = getBuildingCost(hub, bLv);
    const isMax = bLv >= hub.maxLv;
    btnBuildUpgradeEl.disabled = isMax || (deliveryManager.cash || 0) < bCost;
    btnBuildUpgradeEl.textContent = isMax
      ? 'MAX BUILDING LEVEL'
      : bLv === 0
        ? `BUILD ${hub.name.toUpperCase()} · $${bCost}`
        : `UPGRADE TO LV.${bLv + 1} · $${bCost}`;
    btnBuildUpgradeEl.onclick = () => {
      if (bLv >= hub.maxLv || (deliveryManager.cash || 0) < bCost) return;
      deliveryManager.addCash(-bCost);
      deliveryManager.buildingLevels[hub.id] = bLv + 1;
      environment.syncHarborTown(
        deliveryManager.permLevels,
        Math.max(0, deliveryManager.turn - 1),
        true,
        deliveryManager.buildingLevels
      );
      sound.playPickup();
      hud.pulseMetric('cash');
      renderHarborShop();
    };
  }

  if (hub.isEcosystem) {
    inspectorUpgradesSectionEl?.classList.add('hidden');
    inspectorEcoNoteEl?.classList.remove('hidden');
    harborShopGrid.innerHTML = '';
    return;
  }

  inspectorUpgradesSectionEl?.classList.remove('hidden');
  inspectorEcoNoteEl?.classList.add('hidden');
  harborShopGrid.innerHTML = '';

  const visibleItems = HARBOR_SHOP_ITEMS.filter((it) => hub.shipUpgrades.includes(it.key));
  for (const item of visibleItems) {
    const card = document.createElement('div');
    card.className = 'shop-item';

    const cost = getShopItemCost(item);
    let lvText = 'INSTANT';
    let disabled = bLv === 0 || (deliveryManager.cash || 0) < cost;
    let btnText = bLv === 0 ? `LOCKED · BUILD LV.1` : `BUY · $${cost}`;

    if (!item.instant) {
      const curLv = deliveryManager.permLevels[item.key] || 1;
      const allowedMax =
        bLv <= 0 ? 0 : bLv >= hub.maxLv ? item.maxLv : Math.min(item.maxLv, bLv * 3);
      lvText = `Lv.${curLv}/${item.maxLv}`;
      if (bLv > 0 && curLv >= item.maxLv) {
        disabled = true;
        btnText = 'MAXED';
      } else if (bLv > 0 && curLv >= allowedMax) {
        disabled = true;
        btnText = `NEED ${hub.name.toUpperCase()} LV.${bLv + 1}`;
      }
    } else if (bLv > 0 && item.key === 'repairInstant' && player.hp >= player.maxHp - 0.5) {
      disabled = true;
      btnText = 'FULL HP';
    } else if (bLv > 0 && item.key === 'boostInstant' && (player.boostGauge ?? 0) >= 0.995) {
      disabled = true;
      btnText = 'FULL BOOST';
    }

    card.innerHTML = `
      <div>
        <div class="shop-item-top">
          <span class="shop-item-name">${item.icon} ${item.name}</span>
          <span class="shop-item-lvl">${lvText}</span>
        </div>
        <div class="shop-item-desc">${item.desc}</div>
      </div>
    `;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shop-buy-btn';
    btn.disabled = disabled;
    btn.textContent = btnText;
    btn.addEventListener('click', () => {
      if (bLv <= 0 || (deliveryManager.cash || 0) < cost) return;
      if (item.key === 'repairInstant') {
        if (player.hp >= player.maxHp - 0.5) return;
        deliveryManager.addCash(-cost);
        player.hp = Math.min(player.maxHp, player.hp + 40);
        player._updateHealthBar?.();
        player._updateEnergyRing?.();
      } else if (item.key === 'boostInstant') {
        if ((player.boostGauge ?? 0) >= 0.995) return;
        deliveryManager.addCash(-cost);
        player.boostGauge = 1.0;
      } else {
        const curLv = deliveryManager.permLevels[item.key] || 1;
        const allowedMax = bLv >= hub.maxLv ? item.maxLv : Math.min(item.maxLv, bLv * 3);
        if (curLv >= item.maxLv || curLv >= allowedMax) return;
        deliveryManager.addCash(-cost);
        deliveryManager.permLevels[item.key] = curLv + 1;
        player.levels[item.key] = Math.min(item.maxLv, Math.max(curLv + 1, (player.levels[item.key] || 1) + 1));
        if (item.key === 'cannonCount') player._rebuildCannons?.();
        if (item.key === 'cannonRange' || item.key === 'blastRadius') player._rebuildAimGuides?.();
        if (item.key === 'maxCargo') {
          deliveryManager.requiredQuota = Math.max(1, deliveryManager.getMaxCargo() - 4);
        }
        if (item.key === 'maxHp') {
          player.maxHp = Math.max(10, Math.round(player.baseMaxHp * (1 + (player.levels.maxHp - 1) * 0.2)));
          player.hp = Math.min(player.maxHp, player.hp + 30);
          player._updateHealthBar?.();
          player._updateEnergyRing?.();
        }
        environment.syncHarborTown(
          deliveryManager.permLevels,
          Math.max(0, deliveryManager.turn - 1),
          true,
          deliveryManager.buildingLevels
        );
      }
      sound.playPickup();
      hud.pulseMetric('cash');
      renderHarborShop();
    });

    card.appendChild(btn);
    harborShopGrid.appendChild(card);
  }
}

function openHarborShop() {
  if (!harborShopModal || phase !== 'playing' || mode !== 'uber' || !deliveryManager.active) return;
  resetChargeState();
  deliveryManager.shopOpen = true;
  selectedBuildingId = null;
  islandViewYaw = 0.35;
  islandViewPitch = 0.56;
  islandViewDist = 44;
  environment.getIslandTown()?.setSelectedBuilding(null);
  environment.getIslandTown()?.setHoveredBuilding(null);
  updateHarborShopBadge();
  if (shopNextOrderEl) {
    const vipTxt = deliveryManager.requiredVipQuota > 0 ? ` (+★${deliveryManager.requiredVipQuota} VIP)` : '';
    shopNextOrderEl.textContent = `Current Order: ${deliveryManager.requiredQuota} Cargo${vipTxt}`;
  }
  renderHarborShop();
  document.getElementById('hud')?.classList.add('hidden');
  harborShopModal.classList.remove('hidden');
}

function closeHarborShop(resumeOrderTimer = false) {
  if (!harborShopModal) return;
  harborShopModal.classList.add('hidden');
  if (phase === 'playing') {
    document.getElementById('hud')?.classList.remove('hidden');
  }
  deliveryManager.shopOpen = false;
  selectedBuildingId = null;
  islandDragState = null;
  environment.getIslandTown()?.setSelectedBuilding(null);
  environment.getIslandTown()?.setHoveredBuilding(null);
  renderer.domElement.style.cursor = 'default';
  if (resumeOrderTimer && player && mode === 'uber' && deliveryManager.active) {
    player.resetLevelsToBaseline?.(deliveryManager.permLevels);
  }
}

document.getElementById('btn-open-shop')?.addEventListener('click', () => {
  openHarborShop();
});

document.getElementById('btn-shop-sail')?.addEventListener('click', () => {
  closeHarborShop(false);
});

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

function spawnSingleEnemy(waveNum = 1, isIronclad = false) {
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
  const baseHp = isIronclad
    ? (BASE_SHIP_STATS.ironcladHp ?? 165)
    : BASE_SHIP_STATS.enemyBaseHp + (waveNum - 1) * BASE_SHIP_STATS.enemyHpPerWave;
  const enemy = new Ship(scene, {
    id: nextShipId++,
    team: 'yellow',
    isPlayer: false,
    isIronclad,
    bomberMode: mode === 'bomber',
    pos: spawnPt,
    dir: spawnPt,
    maxHp: Math.max(10, Math.round(baseHp * hpMult)),
    difficultySpeedMult: speedMult,
    difficultyFireRateMult: fireRateMult,
  });
  for (let u = 1; u < waveNum; u++) {
    if (u % 2 === 1 && !isIronclad) enemy.applyUpgrade('cannonCount');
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
  const stage = getDifficultyStage();
  const scale = getUberSpawnScale();
  if (BASE_SHIP_STATS.enableEnemyShips && isEnemyUnlocked('enemyShip', stage)) {
    const baseCount = BASE_SHIP_STATS.enemyCount + (waveNum - 1) * (mode === 'skirmish' ? 2 : 1);
    const enemyCount = baseCount > 0 ? Math.max(1, Math.round(baseCount * scale)) : 0;
    for (let i = 0; i < enemyCount; i++) {
      spawnSingleEnemy(waveNum);
    }
  }
  if (
    BASE_SHIP_STATS.enableEnemyShips &&
    isEnemyUnlocked('ironclad', stage) &&
    !ships.some((s) => s.alive && s.isIronclad)
  ) {
    spawnSingleEnemy(waveNum, true);
  }

  if (phase === 'playing') {
    const near = player ? player.position : new THREE.Vector3(0, 1, 0);
    monsters.spawnWaveMonsters(waveNum, findSafeSpawnDir, near, scale, stage);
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
  closeHarborShop(false);
  environment.resetHarborTown();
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

const LEADERBOARD_STORAGE_KEY = 'broadside_leaderboard_v1';
const CAPTAIN_NAME_STORAGE_KEY = 'broadside_captain_name_v1';
const captainInput = document.getElementById('captain-name-input');
try {
  const savedName = localStorage.getItem(CAPTAIN_NAME_STORAGE_KEY);
  if (savedName && captainInput) captainInput.value = savedName;
} catch {
  // ignore storage errors
}
captainInput?.addEventListener('input', () => {
  try {
    localStorage.setItem(CAPTAIN_NAME_STORAGE_KEY, captainInput.value.trim() || 'Captain');
  } catch {
    // ignore storage errors
  }
});

function getCaptainName() {
  const raw = captainInput ? captainInput.value.trim() : '';
  return raw || 'Captain';
}

function loadLeaderboard(targetMode = mode) {
  try {
    const raw = localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.[targetMode]) ? parsed[targetMode] : [];
  } catch {
    return [];
  }
}

function saveLeaderboard(targetMode, entries) {
  try {
    const raw = localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[targetMode] = entries;
    localStorage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

function recordLeaderboardRun(targetMode) {
  const runId = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const entry =
    targetMode === 'uber'
      ? {
          id: runId,
          name: getCaptainName(),
          primary: deliveryManager.score,
          secondary: deliveryManager.deliveredTotal,
          tertiary: deliveryManager.bestCombo,
          date: new Date().toLocaleDateString(),
        }
      : {
          id: runId,
          name: getCaptainName(),
          primary: sunkCount,
          secondary: wave,
          tertiary: itemsLooted,
          date: new Date().toLocaleDateString(),
        };

  const entries = loadLeaderboard(targetMode);
  entries.push(entry);
  entries.sort((a, b) => b.primary - a.primary || b.secondary - a.secondary || b.tertiary - a.tertiary);
  const top = entries.slice(0, 10);
  saveLeaderboard(targetMode, top);
  const rank = top.findIndex((e) => e.id === runId);
  return { entries: top, runId, rank };
}

function renderLeaderboardList(listEl, targetMode, entries, highlightId = null) {
  if (!listEl) return;
  listEl.innerHTML = '';
  if (!entries || entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'lb-empty';
    empty.textContent = 'No voyages recorded yet for this mode.';
    listEl.appendChild(empty);
    return;
  }

  entries.slice(0, 8).forEach((e, idx) => {
    const row = document.createElement('div');
    row.className = 'lb-row' + (highlightId && e.id === highlightId ? ' highlight' : '');

    const rankEl = document.createElement('span');
    rankEl.className = 'lb-rank';
    rankEl.textContent = `#${idx + 1}`;

    const nameEl = document.createElement('span');
    nameEl.className = 'lb-name';
    nameEl.textContent = e.name || 'Captain';

    const scoreEl = document.createElement('span');
    scoreEl.className = 'lb-score';
    scoreEl.textContent =
      targetMode === 'uber'
        ? `${e.primary} pts · ${e.secondary}📦`
        : `${e.primary} sunk · W${e.secondary}`;

    row.append(rankEl, nameEl, scoreEl);
    listEl.appendChild(row);
  });
}

function refreshMenuLeaderboard() {
  const titleEl = document.getElementById('menu-lb-title');
  if (titleEl) {
    titleEl.textContent = `🏆 TOP CAPTAINS · ${MODE_LABELS[mode] || mode.toUpperCase()}`;
  }
  renderLeaderboardList(document.getElementById('menu-lb-list'), mode, loadLeaderboard(mode));
}

function triggerGameOver(reason = 'sunk') {
  closeHarborShop(false);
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
    if (reason === 'timeup' && hud.scoreOrderTime) {
      hud.scoreOrderTime.textContent = '0s';
    }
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

  const { entries, runId, rank } = recordLeaderboardRun(mode);
  const lbTitle = document.getElementById('gameover-lb-title');
  if (lbTitle) lbTitle.textContent = `🏆 LEADERBOARD · ${MODE_LABELS[mode] || mode.toUpperCase()}`;
  const rankBadge = document.getElementById('gameover-rank-badge');
  if (rankBadge) {
    rankBadge.classList.toggle('hidden', rank !== 0);
    if (rank === 0) rankBadge.textContent = 'NEW #1!';
  }
  renderLeaderboardList(document.getElementById('gameover-lb-list'), mode, entries, runId);
  refreshMenuLeaderboard();

  document.getElementById('gameover-overlay').classList.remove('hidden');
}

// ---- Input Handling ----
window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (
    (e.ctrlKey || e.metaKey) &&
    curvesFloatPanel &&
    !curvesFloatPanel.classList.contains('hidden')
  ) {
    if (code === 'KeyZ' && !e.shiftKey) {
      e.preventDefault();
      curveEditor?.undo();
      return;
    }
    if (code === 'KeyY' || (code === 'KeyZ' && e.shiftKey)) {
      e.preventDefault();
      curveEditor?.redo();
      return;
    }
  }
  if (e.key === 'Alt') {
    e.preventDefault();
    renderer.domElement.style.cursor = 'grab';
  }
  keys.add(code);

  if (code === 'Escape') {
    if (tutorialModal && !tutorialModal.classList.contains('hidden')) {
      closeTutorialModal();
      return;
    }
    if (deliveryManager.shopOpen) {
      closeHarborShop(false);
      return;
    }
  }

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
  power: 0.5,
  cancel: false,
  clientX: 0,
  clientY: 0,
};

function applyMouseAim(aim) {
  mouseAim.side = aim.side;
  mouseAim.power = aim.power;
  mouseAim.cancel = aim.cancel;
}

function getAimForClientPoint(clientX, clientY) {
  if (!player) return { side: 'port', power: 0.5, cancel: false };
  const rect = renderer.domElement.getBoundingClientRect();
  _mouseNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );

  _raycaster.setFromCamera(_mouseNdc, camera);
  let hit = false;

  if (isBoardMode()) {
    hit = Boolean(_raycaster.ray.intersectPlane(_waterPlane, _planeHit));
  } else {
    _planetSphere.radius = getPlanetRadius();
    hit = Boolean(_raycaster.ray.intersectSphere(_planetSphere, _planeHit));
    if (!hit) {
      _shipPlane.setFromNormalAndCoplanarPoint(player.up, player.position);
      hit = Boolean(_raycaster.ray.intersectPlane(_shipPlane, _planeHit));
    }
  }

  const maxR = player.getCannonRange();
  const minR = Math.min(8.5, maxR * 0.25);
  const rayDist = hit ? worldSurfaceDistance(player.position, _planeHit) : 0;

  // Click on (or right next to) our own ship -> cancel the shot
  if (hit && rayDist < 4.0) {
    return { side: mouseAim.side || 'port', power: 0, cancel: true };
  }

  // Port (left) vs Starboard (right): decided on screen against the ship's visible bow line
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

  if (!hit) return { side, power: 1.0, cancel: false };

  const portDir = player.getPortDir();
  let landDist;
  if (isBoardMode()) {
    _relVec.subVectors(_planeHit, player.position);
    landDist = Math.abs(_relVec.dot(portDir));
  } else {
    const R = getPlanetRadius();
    _relVec.copy(_planeHit).normalize();
    landDist = Math.atan2(Math.abs(_relVec.dot(portDir)), _relVec.dot(player.up)) * R;
  }
  const power = Math.max(0, Math.min(1, (landDist - 1.55 - minR) / Math.max(1, maxR - minR)));
  return { side, power, cancel: false };
}

renderer.domElement.addEventListener('mousedown', (e) => {
  if (deliveryManager.shopOpen) {
    e.preventDefault();
    islandDragState = {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      dragged: false,
      button: e.button,
    };
    return;
  }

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
  if (deliveryManager.shopOpen) {
    if (islandDragState) {
      const totalMove = Math.hypot(e.clientX - islandDragState.startX, e.clientY - islandDragState.startY);
      if (totalMove > 4) islandDragState.dragged = true;
      if (islandDragState.dragged) {
        const dx = e.clientX - islandDragState.lastX;
        const dy = e.clientY - islandDragState.lastY;
        islandViewYaw -= dx * 0.007;
        islandViewPitch = Math.max(0.28, Math.min(1.28, islandViewPitch + dy * 0.0055));
        renderer.domElement.style.cursor = 'grabbing';
      }
      islandDragState.lastX = e.clientX;
      islandDragState.lastY = e.clientY;
    } else if (!e.target?.closest?.('.island-inspector, .island-topbar')) {
      const hovered = pickIslandBuildingAt(e.clientX, e.clientY);
      environment.getIslandTown()?.setHoveredBuilding(hovered);
      renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab';
    }
    return;
  }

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
  if (deliveryManager.shopOpen && islandDragState) {
    const wasClick = !islandDragState.dragged && islandDragState.button === 0;
    islandDragState = null;
    if (wasClick && !e.target?.closest?.('.island-inspector, .island-topbar')) {
      const picked = pickIslandBuildingAt(e.clientX, e.clientY);
      if (picked) {
        sound.init();
        selectIslandBuilding(picked);
      }
    }
    const hovered = pickIslandBuildingAt(e.clientX, e.clientY);
    renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab';
    return;
  }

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
    if (
      e.target?.closest?.(
        '#debug-panel, #curves-floating-panel, .island-inspector, .island-topbar, #tutorial-modal, #menu-overlay, #gameover-overlay'
      )
    ) {
      return;
    }
    if (deliveryManager.shopOpen) {
      islandViewDist = Math.max(24, Math.min(72, islandViewDist + e.deltaY * 0.035));
      return;
    }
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
      refreshMenuLeaderboard();
      if (phase === 'menu') {
        startBackgroundDemo();
      }
    }
  });
});

document.getElementById('btn-leaderboard')?.addEventListener('click', () => {
  const panel = document.getElementById('menu-leaderboard');
  if (!panel) return;
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) {
    refreshMenuLeaderboard();
  }
});

document.getElementById('btn-lb-clear')?.addEventListener('click', () => {
  saveLeaderboard(mode, []);
  refreshMenuLeaderboard();
});

refreshMenuLeaderboard();

const TUTORIAL_SEEN_KEY = 'broadside_uber_tutorial_seen_v1';
const tutorialModal = document.getElementById('tutorial-modal');
const tutorialVideo = document.getElementById('tutorial-video');
const tutorialCloseBtn = document.getElementById('btn-tutorial-close');
const tutorialSkipChk = document.getElementById('chk-tutorial-skip');
let tutorialStartOnClose = false;
let tutorialResumeOnClose = false;

function openTutorialModal({ startOnClose = false, resumeOnClose = false } = {}) {
  if (!tutorialModal) {
    if (startOnClose) startNewGame();
    return;
  }
  tutorialStartOnClose = startOnClose;
  tutorialResumeOnClose = resumeOnClose;
  if (tutorialCloseBtn) {
    tutorialCloseBtn.textContent = startOnClose
      ? '⛵ GOT IT — SET SAIL!'
      : resumeOnClose
        ? '▶ RESUME GAME'
        : '✕ CLOSE';
  }
  tutorialModal.classList.remove('hidden');
  if (tutorialVideo) {
    tutorialVideo.currentTime = 0;
    tutorialVideo.play().catch(() => {});
  }
}

function closeTutorialModal() {
  if (!tutorialModal) return;
  tutorialModal.classList.add('hidden');
  if (tutorialVideo) {
    tutorialVideo.pause();
  }
  try {
    if (tutorialSkipChk?.checked) {
      localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
    } else {
      localStorage.removeItem(TUTORIAL_SEEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
  const shouldStart = tutorialStartOnClose;
  const shouldResume = tutorialResumeOnClose;
  tutorialStartOnClose = false;
  tutorialResumeOnClose = false;
  if (shouldStart) {
    startNewGame();
  } else if (shouldResume && phase === 'paused') {
    phase = 'playing';
    if (pauseBtn) pauseBtn.textContent = '⏸';
  }
}

document.getElementById('btn-tutorial-close')?.addEventListener('click', closeTutorialModal);
document.getElementById('btn-tutorial-x')?.addEventListener('click', closeTutorialModal);
document.getElementById('btn-menu-tutorial')?.addEventListener('click', () => {
  openTutorialModal({ startOnClose: false, resumeOnClose: false });
});
document.getElementById('btn-hud-tutorial')?.addEventListener('click', () => {
  const wasPlaying = phase === 'playing';
  if (wasPlaying) phase = 'paused';
  openTutorialModal({ startOnClose: false, resumeOnClose: wasPlaying });
});

document.getElementById('btn-start').addEventListener('click', () => {
  let seen = false;
  try {
    seen = localStorage.getItem(TUTORIAL_SEEN_KEY) === '1';
  } catch {
    seen = false;
  }
  if (mode === 'uber' && !seen) {
    openTutorialModal({ startOnClose: true, resumeOnClose: false });
  } else {
    startNewGame();
  }
});
document.getElementById('btn-restart').addEventListener('click', startNewGame);
document.getElementById('btn-gameover-menu')?.addEventListener('click', () => {
  document.getElementById('gameover-overlay').classList.add('hidden');
  hud.setVisible(false);
  document.getElementById('menu-overlay').classList.remove('hidden');
  startBackgroundDemo();
  refreshMenuLeaderboard();
});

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
  if (deliveryManager.shopOpen) return;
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
  if (!isHidden) {
    const uberCashEl = document.getElementById('dbg-uberCash');
    if (uberCashEl) uberCashEl.value = String(deliveryManager.cash || 0);
  }
}
debugBtn.addEventListener('click', toggleDebugPanel);
debugCloseBtn.addEventListener('click', toggleDebugPanel);

const debugSliderKeys = [
  'worldScale',
  'waterPatternScale',
  'enemyCount',
  'enemyBaseHp',
  'enemyHpPerWave',
  'ironcladSpeed',
  'ironcladReloadTime',
  'ironcladHp',
  'ironcladBallSpeed',
  'ironcladCannonMin',
  'ironcladCannonMax',
  'ironcladPatternSpread',
  'ironcladFanSpread',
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
  'uberMaxCargo',
  'uberCargoSpacing',
  'uberCargoDrag',
  'uberCargoElasticity',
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
    enemyUnlockDefs: ENEMY_UNLOCK_DEFS,
    getEnemyUnlocks: () => BASE_SHIP_STATS.enemyUnlockStage,
    getEnemyIntervals: () => BASE_SHIP_STATS.enemySpawnInterval,
    getActiveStage: () => getDifficultyStage(),
    getStageLabel: () => (mode === 'uber' ? 'DELIVERY' : 'WAVE'),
    onChange: () => applyDifficultyCurvesLive(),
    onEnemySpawn: (enemyId) => {
      if (phase !== 'playing' || !player) {
        hud.showToast('Start a game first to spawn enemies', '#fb923c');
        return;
      }
      const near = player.position;
      if (enemyId === 'enemyShip') {
        spawnSingleEnemy(wave, false);
        hud.showToast('⛵ PIRATE SHIP SPAWNED!', '#facc15');
      } else if (enemyId === 'ironclad') {
        spawnSingleEnemy(wave, true);
        hud.showToast('🛡 IRONCLAD GALLEON SPAWNED!', '#fbbf24');
      } else if (enemyId === 'smallBombFish') {
        monsters.spawnBombFish(findSafeSpawnDir(near, 24, 46), false);
        hud.showToast('💣 SMALL BOMB FISH SPAWNED!', '#fb923c');
      } else if (enemyId === 'largeBombFish') {
        monsters.spawnBombFish(findSafeSpawnDir(near, 24, 46), true);
        hud.showToast('💥 LARGE BOMB FISH SPAWNED!', '#f87171');
      } else if (enemyId === 'fishSchool') {
        monsters.spawnFishSchool(findSafeSpawnDir(near, 28, 52), near);
        hud.showToast('🐟 FISH SCHOOL SPAWNED!', '#38bdf8');
      } else if (enemyId === 'octopus') {
        monsters.spawnOctopus(findSafeSpawnDir(near, 26, 48));
        hud.showToast('🐙 OCTOPUS SPAWNED!', '#c084fc');
      }
    },
  });
}

const curvesFloatPanel = document.getElementById('curves-floating-panel');
const curvesFloatHeader = document.getElementById('curves-float-header');
const curvesScaleReadout = document.getElementById('curves-scale-readout');
let curvesUiScale = 1.0;

function applyCurvesUiScale(next) {
  curvesUiScale = Math.max(0.75, Math.min(1.6, Number(next.toFixed(2))));
  if (curvesFloatPanel) {
    curvesFloatPanel.style.zoom = String(curvesUiScale);
  }
  if (curvesScaleReadout) {
    curvesScaleReadout.textContent = `${Math.round(curvesUiScale * 100)}%`;
  }
  curveEditor?.refresh();
}

document.getElementById('btn-curves-scale-down')?.addEventListener('click', () => {
  applyCurvesUiScale(curvesUiScale - 0.1);
});
document.getElementById('btn-curves-scale-up')?.addEventListener('click', () => {
  applyCurvesUiScale(curvesUiScale + 0.1);
});
document.getElementById('btn-curves-close')?.addEventListener('click', () => {
  curvesFloatPanel?.classList.add('hidden');
});

if (curvesFloatPanel && curvesFloatHeader) {
  let dragWin = false;
  let winOffX = 0;
  let winOffY = 0;
  curvesFloatHeader.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    dragWin = true;
    const rect = curvesFloatPanel.getBoundingClientRect();
    curvesFloatPanel.style.left = `${rect.left}px`;
    curvesFloatPanel.style.top = `${rect.top}px`;
    curvesFloatPanel.style.right = 'auto';
    winOffX = e.clientX - rect.left;
    winOffY = e.clientY - rect.top;
    curvesFloatHeader.setPointerCapture(e.pointerId);
  });
  curvesFloatHeader.addEventListener('pointermove', (e) => {
    if (!dragWin) return;
    const x = Math.max(8, Math.min(window.innerWidth - 120, e.clientX - winOffX));
    const y = Math.max(8, Math.min(window.innerHeight - 60, e.clientY - winOffY));
    curvesFloatPanel.style.left = `${x}px`;
    curvesFloatPanel.style.top = `${y}px`;
  });
  const stopWinDrag = (e) => {
    if (!dragWin) return;
    dragWin = false;
    if (curvesFloatHeader.hasPointerCapture?.(e.pointerId)) {
      curvesFloatHeader.releasePointerCapture(e.pointerId);
    }
  };
  curvesFloatHeader.addEventListener('pointerup', stopWinDrag);
  curvesFloatHeader.addEventListener('pointercancel', stopWinDrag);
}

document.querySelectorAll('.dbg-tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.tab;
    if (target === 'curves') {
      curvesFloatPanel?.classList.toggle('hidden');
      if (!curvesFloatPanel?.classList.contains('hidden')) {
        curveEditor?.refresh();
      }
      return;
    }
    document.querySelectorAll('.dbg-tab').forEach((b) => {
      if (b.dataset.tab !== 'curves') b.classList.toggle('active', b === tabBtn);
    });
    document.getElementById('dbg-tab-general')?.classList.toggle('hidden', target !== 'general');
    document.getElementById('dbg-tab-ship')?.classList.toggle('hidden', target !== 'ship');
    document.getElementById('dbg-tab-enemies')?.classList.toggle('hidden', target !== 'enemies');
    document.getElementById('dbg-tab-items')?.classList.toggle('hidden', target !== 'items');
    document.getElementById('dbg-tab-ironclad')?.classList.toggle('hidden', target !== 'ironclad');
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
    key === 'weightWaveBomb' ||
    key === 'ironcladPatternSpread' ||
    key === 'ironcladFanSpread'
  ) {
    return val.toFixed(2);
  }
  if (
    key === 'uberCargoDrag' ||
    key === 'uberCargoElasticity' ||
    key === 'uberVipBonus' ||
    key === 'enemyDropChance'
  ) {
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
  const shotPatEl = document.getElementById('dbg-ironcladShotPattern');
  if (shotPatEl) shotPatEl.value = BASE_SHIP_STATS.ironcladShotPattern || 'linear';
  const uberCashEl = document.getElementById('dbg-uberCash');
  if (uberCashEl) uberCashEl.value = String(deliveryManager.cash || 0);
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
        if (s.alive && s.team === 'yellow' && !s.isIronclad) {
          const ratio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
          s.maxHp = targetMaxHp;
          s.hp = Math.max(1, targetMaxHp * ratio);
          s._updateHealthBar();
          s._updateEnergyRing?.();
        }
      }
    } else if (key === 'ironcladHp' && phase === 'playing') {
      const targetMaxHp = Math.max(
        10,
        Math.round(val * getDifficultyCurveValue('enemyHp', getDifficultyStage()))
      );
      for (const s of ships) {
        if (s.alive && s.isIronclad) {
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
    } else if (key === 'uberMaxCargo' && phase === 'playing' && mode === 'uber' && deliveryManager.active) {
      deliveryManager.requiredQuota = Math.max(1, deliveryManager.getMaxCargo() - 4);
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

function applyDebugCash(amount) {
  const next = deliveryManager.setCash(amount);
  const uberCashEl = document.getElementById('dbg-uberCash');
  if (uberCashEl && document.activeElement !== uberCashEl) {
    uberCashEl.value = String(next);
  }
  hud.pulseMetric('cash');
  if (deliveryManager.shopOpen) renderHarborShop();
}

const dbgUberCashEl = document.getElementById('dbg-uberCash');
dbgUberCashEl?.addEventListener('input', () => {
  const raw = Number(dbgUberCashEl.value);
  if (!Number.isFinite(raw)) return;
  applyDebugCash(raw);
});
dbgUberCashEl?.addEventListener('change', () => {
  const next = deliveryManager.setCash(dbgUberCashEl.value);
  dbgUberCashEl.value = String(next);
  hud.pulseMetric('cash');
  if (deliveryManager.shopOpen) renderHarborShop();
});
document.getElementById('btn-dbg-add-cash')?.addEventListener('click', () => {
  applyDebugCash((deliveryManager.cash || 0) + 250);
  if (dbgUberCashEl) dbgUberCashEl.value = String(deliveryManager.cash || 0);
});
document.getElementById('btn-dbg-reset-cash')?.addEventListener('click', () => {
  applyDebugCash(0);
  if (dbgUberCashEl) dbgUberCashEl.value = '0';
});

document.getElementById('dbg-rainEnabled')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.rainEnabled = e.target.checked;
});

document.getElementById('dbg-godMode')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.godMode = e.target.checked;
});

document.getElementById('dbg-debugBlastGrid')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.debugBlastGrid = e.target.checked;
});

document.getElementById('dbg-ironcladShotPattern')?.addEventListener('change', (e) => {
  BASE_SHIP_STATS.ironcladShotPattern = e.target.value;
});

document.getElementById('btn-spawn-ironclad')?.addEventListener('click', () => {
  if (phase !== 'playing') return;
  spawnSingleEnemy(wave, true);
  hud.showToast('🛡 IRONCLAD GALLEON SPAWNED!', '#fbbf24');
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
    player.boostGauge = 1.0;
    player._updateEnergyRing?.();
    if (mode === 'uber' && deliveryManager.active) {
      deliveryManager.orderTimeLeft = deliveryManager.orderTimeLimit;
      deliveryManager.timeUpTriggered = false;
      hud.pulseMetric('time');
      hud.showToast('✚ HULL, BOOST & TIME RESTORED', '#8edbd6');
    } else {
      hud.showToast('✚ HULL & BOOST RESTORED', '#8edbd6');
    }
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

    if (phase === 'playing' && deliveryManager.shopOpen) {
      deliveryManager.updatePausedEffects(dt, elapsed, player);
    } else {
      if (phase === 'playing') {
        if (tutorialRecorder?.active) {
          tutorialRecorder.update(dt);
        } else {
          updatePlayerControls(dt);
        }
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
        getUberSpawnScale(),
        getDifficultyCurveValue('spawnTiming', getDifficultyStage()),
        getDifficultyStage()
      );
      itemManager.update(dt, elapsed, ships);
      deliveryManager.update(dt, elapsed, player, ships, findSafeSpawnDir, phase === 'playing', camera);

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
      }
    }

    if (phase === 'playing') {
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
    } else if (deliveryManager.shopOpen && environment.getHarborIslandEntry()) {
    const islEntry = environment.getHarborIslandEntry();
    _prevCamUp.copy(camUp);
    camUp.lerp(islEntry.cfg.dir, Math.min(1, dt * 6.0)).normalize();
    _deltaQuat.setFromUnitVectors(_prevCamUp, camUp);
    camRefFwd.applyQuaternion(_deltaQuat);
    camRefFwd.addScaledVector(camUp, -camRefFwd.dot(camUp)).normalize();

    _orbitBack.copy(camRefFwd).negate().applyAxisAngle(camUp, islandViewYaw).normalize();
    _lookTarget.copy(camUp).multiplyScalar(R + 3.2);

    camera.position
      .copy(_lookTarget)
      .addScaledVector(camUp, Math.sin(islandViewPitch) * islandViewDist)
      .addScaledVector(_orbitBack, Math.cos(islandViewPitch) * islandViewDist);

    camera.up.copy(camUp);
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
  } else if (deliveryManager.shopOpen && environment.getHarborIslandEntry()) {
    const islEntry = environment.getHarborIslandEntry();
    _prevCamUp.copy(camUp);
    camUp.lerp(islEntry.cfg.dir, Math.min(1, dt * 6.0)).normalize();
    _deltaQuat.setFromUnitVectors(_prevCamUp, camUp);
    camRefFwd.applyQuaternion(_deltaQuat);
    camRefFwd.addScaledVector(camUp, -camRefFwd.dot(camUp)).normalize();

    _orbitBack.copy(camRefFwd).negate().applyAxisAngle(camUp, islandViewYaw).normalize();
    _lookTarget.copy(camUp).multiplyScalar(R + 3.2);

    camera.position
      .copy(_lookTarget)
      .addScaledVector(camUp, Math.sin(islandViewPitch) * islandViewDist)
      .addScaledVector(_orbitBack, Math.cos(islandViewPitch) * islandViewDist);

    camera.up.copy(camUp);
    camera.lookAt(_lookTarget);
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
  tutorialRecorder?.captureFrame(renderer.domElement);
}

let tutorialRecorder = null;
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('recordTutorial') === '1') {
  mode = 'uber';
  import('./tutorialRecorder.js').then(({ TutorialVideoRecorder }) => {
    startNewGame();
    tutorialRecorder = new TutorialVideoRecorder({
      scene,
      ships,
      combat,
      monsters,
      deliveryManager,
      getPlayer: () => player,
      setCameraZoom: (z) => {
        cameraZoom = z;
      },
      setGodMode: (v) => {
        BASE_SHIP_STATS.godMode = v;
      },
      clearNonPlayerThreats: () => {
        for (let i = ships.length - 1; i >= 0; i--) {
          if (!ships[i].isPlayer) {
            ships[i].dispose();
            ships.splice(i, 1);
          }
        }
        monsters.clear();
      },
    });
    tutorialRecorder.start();
  });
} else {
  startBackgroundDemo();
}
requestAnimationFrame(animate);
