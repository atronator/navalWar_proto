import * as THREE from 'three';
import {
  BASE_SHIP_STATS,
  CRAZY_ISLANDS,
  ISLANDS,
  MODE_LABELS,
  isEnemyUnlocked,
  loadModeDebugStats,
  hydrateSharedStorageFromServer,
  setActiveIslandMode,
} from './config.js';
import { IslandFieldManager, MAX_ISLANDS } from './islandField.js';
import { SPAWN_ENEMY_TYPES, SpawnFieldManager } from './spawnField.js';
import { GlobeLiveOverlay } from './globeLiveOverlay.js';
import { DebugPanelController } from './debugPanel.js';
import {
  evaluateModeCurves,
  getModeConfig,
  getModeIslands,
  resolveModeTopology,
} from './modes/modeConfigs.js';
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
  rotateAroundUp,
  setSurfaceQuaternion,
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
import { CrazyDeliveryManager } from './crazyDelivery.js';
import { NeonModeManager } from './neonMode.js';
import { WakeWorldManager } from './wakeWorld.js';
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
const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 1, 2600);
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

let mode = 'skirmish'; // 'skirmish' | 'solo' | 'bomber' | 'uber' | 'crazy'
const islandField = new IslandFieldManager({ mode: 'crazy', getActiveMode: () => mode });
islandField.loadFromStorage();

const environment = createEnvironment(scene, renderer);const hud = new HudController();

// ---- Game State ----
let ships = [];
let nextShipId = 1;
let player = null;

// Reusable enemy ship pools (eliminates geometry/texture/WakeRibbon allocation hitches on spawn)
const enemyShipPools = { pirate: [], ironclad: [] };
const ENEMY_SHIP_POOL_CAPS = { pirate: 28, ironclad: 8 };
const _shipPrewarmQueue = ['pirate', 'pirate', 'pirate', 'pirate', 'pirate', 'pirate', 'ironclad', 'ironclad'];
let _playPrewarmAccum = 0;
let _shadersPrecompiled = false;

function precompileAllShadersOnce() {
  if (_shadersPrecompiled) return;
  _shadersPrecompiled = true;
  try {
    combat.prewarmVfx?.();
    itemManager.prewarmGems?.(6);
    // Ensure at least 1 pooled prototype of every ship & monster type exists so its WebGL shader compiles now
    while (_shipPrewarmQueue.length > 0 && (enemyShipPools.pirate.length === 0 || enemyShipPools.ironclad.length === 0)) {
      stepEnemyShipPrewarm();
    }
    while (monsters._prewarmQueue && monsters._prewarmQueue.length > 0) {
      const needMore =
        monsters.pools.smallBombFish.length === 0 ||
        monsters.pools.largeBombFish.length === 0 ||
        monsters.pools.sawShark.length === 0 ||
        monsters.pools.octopus.length === 0 ||
        monsters.pools.electricEel.length === 0 ||
        monsters.pools.fishSchool.length === 0 ||
        monsters.pools.bulletTurtle.length === 0;
      if (!needMore) break;
      monsters.stepPrewarm();
    }
    // Temporarily unhide pooled/hidden meshes for a single renderer.compile() pass so ANGLE compiles all shaders up front
    const hiddenObjs = [];
    scene.traverse((obj) => {
      if (!obj.visible) {
        hiddenObjs.push(obj);
        obj.visible = true;
      }
    });
    try {
      renderer.compile(scene, camera);
    } finally {
      for (let i = 0; i < hiddenObjs.length; i++) {
        hiddenObjs[i].visible = false;
      }
    }
  } catch (err) {
    console.warn('Shader precompile skipped:', err);
  }
}

function acquireEnemyShip(options) {
  const key = options.isIronclad ? 'ironclad' : 'pirate';
  const pooled = enemyShipPools[key].pop();
  if (pooled) {
    pooled.reset(options);
    return pooled;
  }
  return new Ship(scene, options);
}

function releaseEnemyShip(ship) {
  if (!ship) return;
  if (!ship.isPlayer && ship.team === 'yellow' && ship.deactivate) {
    const key = ship.isIronclad ? 'ironclad' : 'pirate';
    const pool = enemyShipPools[key];
    if (pool && pool.length < (ENEMY_SHIP_POOL_CAPS[key] ?? 0)) {
      ship.deactivate();
      pool.push(ship);
      return;
    }
  }
  ship.dispose();
}

function stepEnemyShipPrewarm() {
  if (_shipPrewarmQueue.length === 0) return false;
  const key = _shipPrewarmQueue.shift();
  const pool = enemyShipPools[key];
  if (!pool || pool.length >= (ENEMY_SHIP_POOL_CAPS[key] ?? 0)) return true;
  const isIronclad = key === 'ironclad';
  const pos = isBoardMode() ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(0, 1, 0);
  const s = new Ship(scene, {
    id: nextShipId++,
    team: 'yellow',
    isPlayer: false,
    isIronclad,
    bomberMode: false,
    pos,
    dir: pos,
    maxHp: isIronclad ? (BASE_SHIP_STATS.ironcladHp ?? 165) : BASE_SHIP_STATS.enemyBaseHp,
  });
  s.deactivate();
  pool.push(s);
  return true;
}
let phase = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
let liveEditPaused = false;
const globeLiveOverlay = new GlobeLiveOverlay(scene);
const liveCam = {
  active: false,
  initialized: false,
  yaw: 0.55,
  pitch: 0.65,
  dist: 320,
  target: new THREE.Vector3(0, 0, 0),
  dragMode: null, // null | 'orbit' | 'pan' | 'moveItem'
  dragItem: null,
  lastX: 0,
  lastY: 0,
};

function isLiveEditActive() {
  const ed = debugPanelController?.spawnMapEditor;
  if (!ed || !ed.liveMode || (phase !== 'playing' && phase !== 'paused')) return false;
  const panel = debugPanelController?.spawnMapFloatPanel;
  const popOpen = Boolean(debugPanelController?.spawnMapPopoutWin && !debugPanelController.spawnMapPopoutWin.closed);
  return popOpen || Boolean(panel && !panel.classList.contains('hidden'));
}

function isCoralBrushActive() {
  if (mode !== 'crazy' || (phase !== 'playing' && phase !== 'paused')) return false;
  const ed = debugPanelController?.spawnMapEditor;
  const ie = ed?.islandEditor;
  if (!ed || !ie || ed.editorMode !== 'islands' || !ie.coralPaintActive) return false;
  if (islandField.getIndexById(ie.selectedId) < 0) return false;
  const panel = debugPanelController?.spawnMapFloatPanel;
  const popOpen = Boolean(debugPanelController?.spawnMapPopoutWin && !debugPanelController.spawnMapPopoutWin.closed);
  return popOpen || Boolean(panel && !panel.classList.contains('hidden'));
}

let coralStrokeState = null;
const _coralLocalVec = new THREE.Vector3();

function applyCoralBrushAtClientPoint(clientX, clientY, isErase) {
  const ed = debugPanelController?.spawnMapEditor;
  const ie = ed?.islandEditor;
  if (!ed || !ie) return null;
  const islIdx = islandField.getIndexById(ie.selectedId);
  if (islIdx < 0) return null;
  const isl = islandField.islands[islIdx];
  const mesh = environment.getCrazyIslandMesh?.(islIdx);
  if (!isl || !mesh) return null;

  const surf = globeLiveOverlay.raycastSurface(clientX, clientY, camera, renderer.domElement);
  const brushR = Math.max(1.5, Number(ie.coralBrushRadius) || 4.0);
  if (!surf) {
    globeLiveOverlay.clearPreview();
    return null;
  }
  globeLiveOverlay.setPreview(surf, brushR, isErase ? '#ef4444' : '#f45d7b', true);

  mesh.updateMatrixWorld(true);
  _coralLocalVec.copy(surf.pos);
  mesh.worldToLocal(_coralLocalVec);
  const lx = _coralLocalVec.x;
  const lz = _coralLocalVec.z;

  if (isErase) {
    const removedIds = islandField.removeCustomCoralsInRadius(
      isl.id,
      lx,
      lz,
      Math.max(2.0, brushR),
      { pushUndo: false }
    );
    if (removedIds.length > 0) {
      environment.removeCustomCoralMeshes?.(islIdx, removedIds);
      if (coralStrokeState) coralStrokeState.changed = true;
      ie.updateCoralCountReadout();
      ed.draw();
    }
    return surf;
  }

  const maxDist = Math.max(28, (isl.radius || 12) * 2.8);
  if (Math.hypot(lx, lz) > maxDist) return surf;

  if (coralStrokeState?.lastLocal) {
    const stepDist = Math.hypot(lx - coralStrokeState.lastLocal.x, lz - coralStrokeState.lastLocal.z);
    if (stepDist < Math.max(1.3, brushR * 0.62)) return surf;
  }

  const scaleBase = Math.max(0.5, Number(ie.coralBrushScale) || 1.3);
  const spikeBase = Math.max(0.5, Number(ie.coralBrushSpikiness) || 1.35);
  const minGap = Math.max(1.25, 1.35 * scaleBase);
  const stampCount = brushR >= 6.5 ? 3 : brushR >= 4.0 ? 2 : 1;
  let stampedAny = false;

  for (let s = 0; s < stampCount; s++) {
    const jitterR = s === 0 ? Math.min(0.65, brushR * 0.14) : brushR * (0.35 + Math.random() * 0.55);
    const jitterAng = Math.random() * Math.PI * 2;
    const px = lx + Math.cos(jitterAng) * jitterR;
    const pz = lz + Math.sin(jitterAng) * jitterR;
    if (Math.hypot(px, pz) > maxDist) continue;

    // Prevent piling directly onto an existing painted coral
    let tooClose = false;
    const existing = isl.customCorals || [];
    for (let i = 0; i < existing.length; i++) {
      const c = existing[i];
      if (Math.hypot(c.x - px, c.z - pz) < minGap) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const colorIdx =
      ie.coralBrushColorIdx >= 0
        ? ie.coralBrushColorIdx
        : Math.floor(Math.random() * 6);
    const added = islandField.addCustomCoral(
      isl.id,
      {
        x: px,
        z: pz,
        scale: scaleBase * (0.86 + Math.random() * 0.28),
        spikiness: spikeBase * (0.9 + Math.random() * 0.2),
        colorIdx,
        rot: Math.random() * Math.PI * 2,
        seed: Math.floor(Math.random() * 10000),
      },
      { pushUndo: false }
    );
    if (!added) break;
    environment.addCustomCoralMesh?.(islIdx, added);
    stampedAny = true;
  }

  if (stampedAny) {
    if (coralStrokeState) {
      coralStrokeState.changed = true;
      coralStrokeState.lastLocal = { x: lx, z: lz };
    }
    ie.updateCoralCountReadout();
    ed.draw();
  }
  return surf;
}

function initLiveCamFromCurrent() {
  const R = getPlanetRadius();
  const board = isBoardMode();
  if (board) {
    liveCam.target.copy(_lookTarget);
    liveCam.dist = Math.max(90, camera.position.distanceTo(liveCam.target));
    const offset = camera.position.clone().sub(liveCam.target);
    liveCam.yaw = Math.atan2(offset.x, offset.z);
    liveCam.pitch = Math.max(0.18, Math.min(1.48, Math.asin(Math.max(-1, Math.min(1, offset.y / Math.max(1, liveCam.dist))))));
  } else {
    // Frame around current ship spot, easily zoomable out to full globe (0,0,0)
    const offset = camera.position.clone();
    liveCam.dist = Math.max(R * 1.15, offset.length());
    liveCam.target.set(0, 0, 0);
    const n = offset.clone().normalize();
    liveCam.yaw = Math.atan2(n.x, n.z);
    liveCam.pitch = Math.max(-1.46, Math.min(1.46, Math.asin(Math.max(-1, Math.min(1, n.y)))));
  }
  liveCam.initialized = true;
}
let wave = 1;
let sunkCount = 0;
let itemsLooted = 0;
let bonusScore = 0;
let gemGauge = 0;
let gemGraceTimer = 0;
let gemFlashSeq = 0;
let gemWheelStreak = 0;
const roulette = {
  active: false,
  stage: 'idle', // 'idle' | 'celebrate' | 'ready' | 'spinning' | 'won'
  tier: 1, // 1: Brass (1.0x), 2: Royal Gold (1.5x), 3: Mythic Diamond (2.0x)
  won: false,
  timer: 0,
  celebrateDur: 0.95,
  spinDur: 4.6,
  holdTimer: 0,
  slices: [],
  winnerIdx: 0,
  lastTickStep: -1,
  currentSlice: null,
  wonSlice: null,
  isBust: false,
  gambled: false,
  isGambleSpin: false,
  gambleOutcome: null, // null | 'double' | 'bust'
  charging: false,
  chargePower: 0,
  chargeDir: 1,
  angle: 0,
  startAngle: 0,
  targetAngle: 0,
  angularVel: 0,
  triggerSeq: 0,
  winSeq: 0,
};

function attachSliceAngles(slices) {
  const twoPi = Math.PI * 2;
  let totalW = 0;
  for (const s of slices) totalW += Math.max(0.0001, Number(s.weight ?? 1));
  let acc = 0;
  return slices.map((s) => {
    const w = Math.max(0.0001, Number(s.weight ?? 1)) / totalW;
    const startFrac = acc;
    const endFrac = Math.min(1, acc + w);
    acc = endFrac;
    return {
      ...s,
      weight: w,
      startFrac,
      endFrac,
      startRad: startFrac * twoPi,
      endRad: endFrac * twoPi,
      arcRad: (endFrac - startFrac) * twoPi,
    };
  });
}

function getSliceAtAngle(slices, wheelAngle) {
  if (!slices || slices.length === 0) return null;
  const twoPi = Math.PI * 2;
  const rel = ((-Math.PI / 2 - wheelAngle) % twoPi + twoPi) % twoPi;
  for (const s of slices) {
    if (rel >= s.startRad && rel < s.endRad) return s;
  }
  return slices[slices.length - 1];
}

function pickWeightedSliceIndex(slices) {
  const r = Math.random();
  for (let i = 0; i < slices.length; i++) {
    if (r < (slices[i].endFrac ?? (i + 1) / slices.length)) return i;
  }
  return Math.max(0, slices.length - 1);
}

function buildGambleSlices() {
  const failFrac = Math.max(0, Math.min(0.95, Number(BASE_SHIP_STATS.gambleFailChance ?? 0.5)));
  const winFrac = Math.max(0, 1 - failFrac);
  if (failFrac <= 0.001) {
    return attachSliceAngles(
      [1, 2, 3, 4, 5, 6].map((k) => ({
        id: `double${k}`,
        icon: '🔥',
        label: '2× DOUBLE!',
        gamble: 'double',
        weight: 1 / 6,
      }))
    );
  }
  const out = [];
  for (let k = 1; k <= 3; k++) {
    if (winFrac > 0.001) {
      out.push({
        id: `double${k}`,
        icon: '🔥',
        label: '2× DOUBLE!',
        gamble: 'double',
        weight: winFrac / 3,
      });
    }
    out.push({
      id: `bust${k}`,
      icon: '💀',
      label: 'BUST!',
      gamble: 'bust',
      isBust: true,
      weight: failFrac / 3,
    });
  }
  return attachSliceAngles(out);
}

function buildTieredSlices(modeId, tier = 1) {
  const mult = tier >= 3 ? 2.0 : tier === 2 ? 1.5 : 1.0;
  const durMult = tier >= 3 ? 1.5 : tier === 2 ? 1.25 : 1.0;
  const clamp60 = (k, d) => Math.max(0, Math.min(0.60, Number(BASE_SHIP_STATS[k] ?? d)));

  const failFrac = Math.max(0, Math.min(0.75, Number(BASE_SHIP_STATS.wheelFailChance ?? 0.15)));
  const godFrac = clamp60('wheelGodModePct', 0.09);
  const godDur = Math.max(3, Math.round(Number(BASE_SHIP_STATS.wheelGodModeDuration ?? 10) * durMult));
  const fixFrac = clamp60('wheelFixCargoPct', 0.09);
  const boostFrac = clamp60('wheelFillBoostPct', 0.10);
  const timeFrac = clamp60('wheelTimePct', 0.11);
  const timeAmt = Math.max(5, Math.round(Number(BASE_SHIP_STATS.wheelTimeAmount ?? 15) * mult));
  const magnetFrac = clamp60('wheelMagnetPct', 0.06);
  const magnetDur = Math.max(4, Math.round(Number(BASE_SHIP_STATS.wheelMagnetDuration ?? 14) * durMult));
  const waveFrac = clamp60('wheelWaveClearPct', 0.06);
  const perfFrac = clamp60('wheelPerfectUpPct', 0.06);
  const tailFrac = clamp60('wheelTailwindPct', 0.06);
  const tailDur = Math.max(4, Math.round(Number(BASE_SHIP_STATS.wheelTailwindDuration ?? 10) * durMult));
  const freezeFrac = clamp60('wheelFreezeClockPct', 0.06);
  const freezeDur = Math.max(4, Math.round(Number(BASE_SHIP_STATS.wheelFreezeClockDuration ?? 10) * durMult));

  const rewards = [];
  const pushReward = (slice, weight) => {
    if (weight <= 0.001) return;
    rewards.push({ ...slice, colorIdx: rewards.length, weight });
  };

  if (modeId === 'crazy') {
    const usedItems = failFrac + godFrac + fixFrac + boostFrac + timeFrac + magnetFrac + waveFrac + perfFrac + tailFrac + freezeFrac;
    const cashRemain = Math.max(0, 1.0 - usedItems);

    if (cashRemain > 0.005) {
      const smallCash = Math.round(350 * mult);
      pushReward(
        { id: 'cashSmall', icon: '💰', label: `+$${smallCash} CASH`, cash: smallCash },
        cashRemain * 0.54
      );
      if (tier === 2) {
        pushReward(
          { id: 'royalJackpot', icon: '👑', label: 'ROYAL $950+15s', cash: 950, time: 15, boost: true, isRare: true },
          cashRemain * 0.46
        );
      } else if (tier >= 3) {
        pushReward(
          { id: 'mythicJackpot', icon: '💠', label: 'MYTHIC $1500+25s', cash: 1500, time: 25, boost: true, repair: 50, isRare: true },
          cashRemain * 0.46
        );
      } else {
        const megaCash = Math.round(600 * mult);
        pushReward(
          { id: 'cashMega', icon: '🤑', label: `+$${megaCash} MEGA CASH`, cash: megaCash },
          cashRemain * 0.46
        );
      }
    }

    pushReward({ id: 'timeBonus', icon: '⏱️', label: `+${timeAmt}s TIME`, time: timeAmt }, timeFrac);
    pushReward({ id: 'godMode', icon: '🛡️', label: `GOD MODE ${godDur}s`, godMode: godDur }, godFrac);
    pushReward({ id: 'fillBoost', icon: '⚡', label: 'FULL BOOST!', boost: true, cash: Math.round(150 * mult) }, boostFrac);
    pushReward({ id: 'fixCargo', icon: '🔧', label: 'FIX CARGO!', fixCargo: true, cash: Math.round(120 * mult) }, fixFrac);
    pushReward({ id: 'magnet', icon: '🧲', label: `MAGNET ${magnetDur}s`, magnet: magnetDur }, magnetFrac);
    pushReward({ id: 'waveClear', icon: '🌊', label: 'WAVE CLEAR!', waveBomb: true }, waveFrac);
    pushReward({ id: 'perfectUp', icon: '✨', label: 'PERFECT +1!', perfectUp: 1 }, perfFrac);
    pushReward({ id: 'tailwind', icon: '💨', label: `TAILWIND ${tailDur}s`, tailwind: tailDur }, tailFrac);
    pushReward({ id: 'freezeClock', icon: '❄️', label: `FREEZE ${freezeDur}s`, freezeClock: freezeDur }, freezeFrac);

    if (rewards.length === 0) {
      pushReward({ id: 'cashSmall', icon: '💰', label: `+$${Math.round(350 * mult)} CASH`, cash: Math.round(350 * mult) }, 1);
    }
  } else {
    const usedItems = failFrac + godFrac + boostFrac + magnetFrac + waveFrac + tailFrac;
    const remain = Math.max(0, 1.0 - usedItems);
    const otherSlices = [
      { id: 'ptsSmall', icon: '★', label: `+${Math.round(500 * mult)} POINTS`, pts: Math.round(500 * mult) },
      tier === 2
        ? { id: 'royalJackpot', icon: '👑', label: 'ROYAL +2000 PTS', pts: 2000, upgrade: true, boost: true, isRare: true }
        : tier >= 3
          ? { id: 'mythicJackpot', icon: '💠', label: 'MYTHIC +3500 PTS', pts: 3500, upgrade: true, waveBomb: true, boost: true, isRare: true }
          : { id: 'ptsMega', icon: '💎', label: `+${Math.round(1000 * mult)} MEGA PTS`, pts: Math.round(1000 * mult) },
      { id: 'repairPts', icon: '🛠️', label: `+${Math.round(40 * mult)}HP + ${Math.round(250 * mult)}`, repair: Math.round(40 * mult), pts: Math.round(250 * mult) },
      { id: 'upgrade', icon: '⬆️', label: 'RANDOM UPGRADE!', upgrade: true },
    ];
    if (remain > 0.005) {
      const eachW = remain / otherSlices.length;
      for (const os of otherSlices) pushReward(os, eachW);
    }
    pushReward({ id: 'godMode', icon: '🛡️', label: `GOD MODE ${godDur}s`, godMode: godDur }, godFrac);
    pushReward({ id: 'fillBoost', icon: '⚡', label: 'FULL BOOST!', boost: true, pts: Math.round(250 * mult) }, boostFrac);
    pushReward({ id: 'magnet', icon: '🧲', label: `MAGNET ${magnetDur}s`, magnet: magnetDur }, magnetFrac);
    pushReward({ id: 'waveClear', icon: '🌊', label: 'WAVE CLEAR!', waveBomb: true }, waveFrac);
    pushReward({ id: 'tailwind', icon: '💨', label: `TAILWIND ${tailDur}s`, tailwind: tailDur }, tailFrac);
    if (rewards.length === 0) {
      pushReward(otherSlices[0], 1);
    }
  }

  if (failFrac <= 0.001) {
    return attachSliceAngles(rewards);
  }

  // Mix BUST! wedges evenly between the reward wedges
  const rewardCount = rewards.length;
  const bustCount = failFrac > 0.301 ? Math.min(6, rewardCount) : failFrac > 0.121 ? Math.min(3, rewardCount) : Math.min(2, rewardCount);
  const bustWeight = failFrac / Math.max(1, bustCount);
  const step = Math.max(1, Math.round(rewardCount / Math.max(1, bustCount)));
  const mixed = [];
  let bustsAdded = 0;
  for (let i = 0; i < rewards.length; i++) {
    mixed.push(rewards[i]);
    if (bustsAdded < bustCount && (i + 1) % step === 0) {
      bustsAdded += 1;
      mixed.push({
        id: `bust_${bustsAdded}`,
        icon: '💀',
        label: 'BUST!',
        isBust: true,
        weight: bustWeight,
      });
    }
  }
  while (bustsAdded < bustCount) {
    bustsAdded += 1;
    mixed.push({
      id: `bust_${bustsAdded}`,
      icon: '💀',
      label: 'BUST!',
      isBust: true,
      weight: bustWeight,
    });
  }
  return attachSliceAngles(mixed);
}

function syncRouletteSlicesLive() {
  if (!roulette.active || roulette.stage !== 'ready') return;
  roulette.slices = roulette.isGambleSpin
    ? buildGambleSlices()
    : buildTieredSlices(mode, roulette.tier || 1);
  roulette.winnerIdx = pickWeightedSliceIndex(roulette.slices);
}

function scaleRewardSlice(slice, factor) {
  if (!slice) return null;
  const out = { ...slice };
  if (out.cash) out.cash = Math.max(25, Math.round(out.cash * factor));
  if (out.time) out.time = Math.max(3, Math.round(out.time * factor));
  if (out.godMode) out.godMode = Math.max(3, Math.round(out.godMode * factor));
  if (out.magnet) out.magnet = Math.max(4, Math.round(out.magnet * factor));
  if (out.tailwind) out.tailwind = Math.max(4, Math.round(out.tailwind * factor));
  if (out.freezeClock) out.freezeClock = Math.max(4, Math.round(out.freezeClock * factor));
  if (out.perfectUp) out.perfectUp = Math.max(1, Math.round(out.perfectUp * factor));
  if (out.hunt) out.hunt = Math.max(0.2, Math.round(out.hunt * factor * 10) / 10);
  if (out.pts) out.pts = Math.max(100, Math.round(out.pts * factor));
  if (out.repair) out.repair = Math.max(10, Math.round(out.repair * factor));
  const prefix = factor >= 1.5 ? '2× ' : '½ ';
  const parts = [];
  if (out.godMode) parts.push(`GOD ${out.godMode}s`);
  if (out.magnet) parts.push(`MAGNET ${out.magnet}s`);
  if (out.tailwind) parts.push(`TAILWIND ${out.tailwind}s`);
  if (out.freezeClock) parts.push(`FREEZE ${out.freezeClock}s`);
  if (out.perfectUp) parts.push(`PERFECT +${out.perfectUp}`);
  if (out.fixCargo) parts.push('FIX CARGO');
  if (out.cash) parts.push(`+$${out.cash}`);
  if (out.time) parts.push(`+${out.time}s`);
  if (out.hunt) parts.push(`HUNT +${out.hunt}`);
  if (out.pts) parts.push(`+${out.pts} PTS`);
  if (out.repair) parts.push(`+${out.repair} HP`);
  if (out.boost && factor >= 1.5) parts.push('FULL BOOST');
  if (out.upgrade) parts.push('UPGRADE');
  if (out.waveBomb) parts.push('WAVE BOMB');
  out.label = `${prefix}${parts.join(' · ') || slice.label}`;
  out.icon = factor >= 1.5 ? '🔥' : '🪙';
  return out;
}

const CRAZY_ROULETTE_SLICES = [
  { id: 'cashSmall', icon: '💰', label: '+$350 CASH', cash: 350 },
  { id: 'cashMega', icon: '🤑', label: '+$600 MEGA CASH', cash: 600 },
  { id: 'timeBonus', icon: '⏱️', label: '+12s TIME', time: 12 },
  { id: 'boostCash', icon: '⚡', label: 'FULL BOOST + $200', boost: true, cash: 200 },
  { id: 'huntBoost', icon: '🔥', label: 'HUNT ×+0.5', hunt: 0.5 },
  { id: 'repairCash', icon: '🛠️', label: '+35 HP + $150', repair: 35, cash: 150 },
];

const SKIRMISH_ROULETTE_SLICES = [
  { id: 'ptsSmall', icon: '★', label: '+500 POINTS', pts: 500 },
  { id: 'ptsMega', icon: '💎', label: '+1000 MEGA PTS', pts: 1000 },
  { id: 'waveBomb', icon: '🌊', label: 'WAVE BOMB!', waveBomb: true },
  { id: 'boostPts', icon: '⚡', label: 'FULL BOOST + 250', boost: true, pts: 250 },
  { id: 'repairPts', icon: '🛠️', label: '+40 HP + 250', repair: 40, pts: 250 },
  { id: 'upgrade', icon: '⬆️', label: 'RANDOM UPGRADE!', upgrade: true },
];

function resetGemSystem() {
  gemGauge = 0;
  gemGraceTimer = 0;
  gemWheelStreak = 0;
  roulette.active = false;
  roulette.stage = 'idle';
  roulette.tier = 1;
  roulette.won = false;
  roulette.timer = 0;
  roulette.holdTimer = 0;
  roulette.slices = [];
  roulette.currentSlice = null;
  roulette.wonSlice = null;
  roulette.isBust = false;
  roulette.gambled = false;
  roulette.isGambleSpin = false;
  roulette.gambleOutcome = null;
  roulette.charging = false;
  roulette.chargePower = 0;
  roulette.lastTickStep = -1;
  roulette.angularVel = 0;
}

function startGemRoulette() {
  gemWheelStreak += 1;
  const tier = Math.min(3, gemWheelStreak);
  const pool = buildTieredSlices(mode, tier);
  const startAngle = Math.random() * Math.PI * 2;
  roulette.active = true;
  roulette.stage = 'celebrate'; // Confetti pops BEFORE wheel appears!
  roulette.tier = tier;
  roulette.won = false;
  roulette.timer = 0;
  roulette.celebrateDur = 0.95;
  roulette.spinDur = 4.6;
  roulette.holdTimer = 0;
  roulette.slices = pool;
  roulette.winnerIdx = pickWeightedSliceIndex(pool);
  roulette.startAngle = startAngle;
  roulette.angle = startAngle;
  roulette.targetAngle = startAngle;
  roulette.angularVel = 0;
  roulette.lastTickStep = -1;
  roulette.currentSlice = null;
  roulette.wonSlice = null;
  roulette.isBust = false;
  roulette.gambled = false;
  roulette.isGambleSpin = false;
  roulette.gambleOutcome = null;
  roulette.charging = false;
  roulette.chargePower = 0;
  roulette.chargeDir = 1;
  roulette.triggerSeq += 1;
  sound.playRouletteWin?.();
}

function beginRouletteSpin(power = 0.65) {
  if (!roulette.active || roulette.stage !== 'ready') return;
  const pwr = Math.max(0.25, Math.min(1.0, Number(power) || 0.65));
  const pool = roulette.slices;
  if (!pool || pool.length === 0) return;
  const winnerIdx = pickWeightedSliceIndex(pool);
  const winner = pool[winnerIdx];
  const startAngle = roulette.angle;
  const midRad = (winner.startRad + winner.endRad) * 0.5;
  const sliceArc = winner.arcRad || (Math.PI * 2) / pool.length;
  const nearPeg = Math.random() < 0.82;
  const offset = nearPeg
    ? (Math.random() < 0.5 ? 1 : -1) * sliceArc * (0.28 + Math.random() * 0.14)
    : (Math.random() - 0.5) * sliceArc * 0.34;
  const centerTarget = -Math.PI / 2 - (midRad + offset);
  const deltaMod = ((centerTarget - startAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const spinTurns = Math.round(8 + pwr * 7); // 10..15 blazing initial revolutions!
  const fullSpins = spinTurns * Math.PI * 2;

  roulette.charging = false;
  roulette.chargePower = 0;
  roulette.stage = 'spinning';
  roulette.timer = 0;
  roulette.spinDur = roulette.isGambleSpin ? 6.0 : 5.8 + pwr * 2.2; // 6.4s..8.0s with long suspenseful crawl!
  roulette.winnerIdx = winnerIdx;
  roulette.startAngle = startAngle;
  roulette.targetAngle = startAngle + fullSpins + deltaMod;
  const pegArc = (Math.PI * 2) / 12;
  roulette.lastTickStep = Math.floor(startAngle / pegArc);
  sound.playRouletteTick?.(1.35 + pwr * 0.4);
}

function startGambleSpin() {
  if (!roulette.active || roulette.stage !== 'won' || roulette.gambled || roulette.isBust || !roulette.wonSlice) return;
  roulette.gambled = true;
  roulette.isGambleSpin = true;
  roulette.gambleOutcome = null;
  roulette.isBust = false;
  roulette.won = false;
  roulette.slices = buildGambleSlices();
  roulette.stage = 'ready';
  beginRouletteSpin(0.82);
}

function collectGemRouletteReward() {
  if (!roulette.active || roulette.stage !== 'won') return;
  const prize = roulette.isBust ? null : (roulette.wonSlice || roulette.currentSlice);
  roulette.active = false;
  roulette.stage = 'idle';
  roulette.won = false;
  roulette.isBust = false;
  roulette.currentSlice = null;
  roulette.wonSlice = null;
  roulette.isGambleSpin = false;
  roulette.charging = false;
  roulette.chargePower = 0;
  gemGauge = 0;
  if (prize && !prize.isBust) {
    applyRouletteReward(prize);
  } else {
    hud.showToast('💀 BUST! BETTER LUCK NEXT SPIN!', '#94a3b8');
  }
}

// Interactive Pull-Strength Hold OR Drag-Flick on the Wheel!
let wheelFlickState = null;
const wheelWrapEl = document.getElementById('gem-wheel-wrap');
wheelWrapEl?.addEventListener('pointerdown', (e) => {
  if (!roulette.active || roulette.stage !== 'ready') return;
  e.stopPropagation();
  const rect = wheelWrapEl.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  wheelFlickState = {
    startX: e.clientX,
    startY: e.clientY,
    lastAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
    peakVel: 0,
    dragged: false,
    lastTime: performance.now(),
    cx,
    cy,
  };
  roulette.charging = true;
  roulette.chargePower = 0.25;
  roulette.chargeDir = 1;
  wheelWrapEl.setPointerCapture?.(e.pointerId);
});
wheelWrapEl?.addEventListener('pointermove', (e) => {
  if (!wheelFlickState || !roulette.active || roulette.stage !== 'ready') return;
  const now = performance.now();
  const dtMs = Math.max(8, now - wheelFlickState.lastTime);
  const dist = Math.hypot(e.clientX - wheelFlickState.startX, e.clientY - wheelFlickState.startY);
  const ang = Math.atan2(e.clientY - wheelFlickState.cy, e.clientX - wheelFlickState.cx);
  let dAng = ang - wheelFlickState.lastAngle;
  while (dAng > Math.PI) dAng -= Math.PI * 2;
  while (dAng < -Math.PI) dAng += Math.PI * 2;
  if (dist > 10) {
    wheelFlickState.dragged = true;
    roulette.angle += dAng;
    const angVel = Math.abs(dAng) / (dtMs * 0.001);
    if (angVel > wheelFlickState.peakVel) wheelFlickState.peakVel = angVel;
    roulette.chargePower = Math.max(roulette.chargePower, Math.min(1, angVel / 7.5));
  }
  wheelFlickState.lastAngle = ang;
  wheelFlickState.lastTime = now;
});
const releaseWheelSpin = (e) => {
  if (!wheelFlickState) return;
  const st = wheelFlickState;
  wheelFlickState = null;
  if (wheelWrapEl?.hasPointerCapture?.(e.pointerId)) {
    wheelWrapEl.releasePointerCapture(e.pointerId);
  }
  if (!roulette.active || roulette.stage !== 'ready') {
    roulette.charging = false;
    return;
  }
  const pwr = st.dragged
    ? Math.max(0.35, Math.min(1.0, st.peakVel / 6.5))
    : Math.max(0.55, roulette.chargePower);
  beginRouletteSpin(pwr);
};
wheelWrapEl?.addEventListener('pointerup', releaseWheelSpin);
wheelWrapEl?.addEventListener('pointercancel', releaseWheelSpin);

document.getElementById('btn-roulette-collect')?.addEventListener('click', (e) => {
  e.stopPropagation();
  collectGemRouletteReward();
});
document.getElementById('btn-roulette-gamble')?.addEventListener('click', (e) => {
  e.stopPropagation();
  startGambleSpin();
});

function applyRouletteReward(slice) {
  if (!slice) return;
  if (slice.cash && mode === 'crazy') {
    crazyDelivery.cash += slice.cash;
  }
  if (slice.time && mode === 'crazy') {
    crazyDelivery.masterTimeLeft = Math.min(240, crazyDelivery.masterTimeLeft + slice.time);
    if (crazyDelivery.phase === 'to_deliver' && crazyDelivery.missionTimeLimit > 0) {
      crazyDelivery.missionTimeLeft = Math.min(
        crazyDelivery.missionTimeLimit,
        crazyDelivery.missionTimeLeft + Math.round(slice.time * 0.5)
      );
    }
    hud.pulseMetric?.('crazyTime');
  }
  if (slice.godMode && player && player.alive) {
    player.godShieldTimer = Math.max(player.godShieldTimer || 0, slice.godMode);
    player.stunTimer = 0;
    player.electricStunTimer = 0;
    if (player.electricShockVisual) player.electricShockVisual.visible = false;
    if (player.stunVisual) player.stunVisual.visible = false;
    sound.playRouletteWin();
  }
  if (slice.fixCargo && mode === 'crazy') {
    const res = crazyDelivery.repairAllCargo();
    if (player && player.alive) {
      player.hp = Math.min(player.maxHp, player.hp + (res.hadDamage ? 25 : 45));
      player._updateHealthBar?.();
      player._updateEnergyRing?.();
      hud.pulseMetric('hp');
    }
    if (res.hadDamage) {
      hud.showToast('🔧 CARGO 100% RESTORED — PERFECT STREAK SAVED!', '#4ade80');
    }
  }
  if (slice.magnet && player && player.alive) {
    player.magnetTimer = Math.max(player.magnetTimer || 0, slice.magnet);
  }
  if (slice.tailwind && player && player.alive) {
    player.tailwindTimer = Math.max(player.tailwindTimer || 0, slice.tailwind);
  }
  if (slice.perfectUp && mode === 'crazy') {
    crazyDelivery.perfectStreak = (crazyDelivery.perfectStreak || 0) + slice.perfectUp;
    const nextPct = crazyDelivery.perfectStreak * 15;
    hud.showToast(`✨ PERFECT CHAIN UP → +${nextPct}% BONUS!`, '#38bdf8');
  }
  if (slice.freezeClock && mode === 'crazy') {
    crazyDelivery.clockFreezeTimer = Math.max(crazyDelivery.clockFreezeTimer || 0, slice.freezeClock);
    hud.pulseMetric?.('crazyTime');
  }
  if (slice.hunt && mode === 'crazy') {
    crazyDelivery.huntMult = Math.min(3.5, Math.round((crazyDelivery.huntMult + slice.hunt) * 100) / 100);
  }
  if (slice.pts) {
    bonusScore += slice.pts;
  }
  if (slice.boost && player && player.alive) {
    player.addBoostGauge(1.0);
    hud.pulseMetric('boost');
  }
  if (slice.repair && player && player.alive) {
    player.hp = Math.min(player.maxHp, player.hp + slice.repair);
    player._updateHealthBar?.();
    player._updateEnergyRing?.();
    hud.pulseMetric('hp');
  }
  if (slice.waveBomb && player && player.alive) {
    combat.triggerWaveBomb(player, ships, monsters);
  }
  if (slice.upgrade && player && player.alive) {
    const def = itemManager.pickRandomType(false);
    if (def) {
      player.applyUpgrade(def.id);
      hud.pulseStat(def.id);
    }
  }
  hud.showToast(`💎 JACKPOT: ${slice.icon} ${slice.label}!`, '#fde047');
}

function addGemCharge(amount) {
  if (!getModeConfig(mode).monsterLoot?.gemGauge) return;
  gemGauge = Math.min(100, gemGauge + amount);
  gemGraceTimer = 1.8;
  gemFlashSeq += 1;
  if (gemGauge >= 100 && !roulette.active) {
    gemGauge = 100;
    startGemRoulette();
  }
}

function updateGemGaugeAndRoulette(dt) {
  if (!getModeConfig(mode).monsterLoot?.gemGauge) return;
  if (roulette.active) {
    if (roulette.stage === 'celebrate') {
      roulette.timer += dt;
      if (roulette.timer >= roulette.celebrateDur) {
        roulette.stage = 'ready';
        roulette.timer = 0;
      }
      return;
    }
    if (roulette.stage === 'ready') {
      if (roulette.charging && !wheelFlickState?.dragged) {
        // Charge pull power smoothly up & oscillate near peak + wind wheel slightly back!
        roulette.chargePower += roulette.chargeDir * dt * 0.85;
        if (roulette.chargePower >= 1) {
          roulette.chargePower = 1;
          roulette.chargeDir = -1;
        } else if (roulette.chargePower <= 0.25) {
          roulette.chargePower = 0.25;
          roulette.chargeDir = 1;
        }
        roulette.angle -= dt * 0.45 * roulette.chargePower;
      } else if (!wheelFlickState?.dragged) {
        // Gentle inviting idle drift before user clicks/holds/flicks to spin
        roulette.angle += dt * 0.16;
      }
      roulette.angularVel = 0.16;
      return;
    }
    if (roulette.stage === 'spinning') {
      roulette.timer += dt;
      const t = Math.min(1, roulette.timer / Math.max(0.4, roulette.spinDur));
      // Dual-phase Wheel-of-Fortune curve: blazing fast initial whirr + long, nail-biting slow-motion finale!
      const u = 1 - t;
      const eased = 0.78 * (1 - Math.pow(u, 6.2)) + 0.22 * (1 - Math.pow(u, 2.55));
      const prevAngle = roulette.angle;
      const angle = roulette.startAngle + (roulette.targetAngle - roulette.startAngle) * eased;
      roulette.angle = angle;
      roulette.angularVel = dt > 1e-4 ? (angle - prevAngle) / dt : 0;

      const prevSlice = roulette.currentSlice;
      const activeSlice = getSliceAtAngle(roulette.slices, angle);
      roulette.currentSlice = activeSlice;

      const pegArc = (Math.PI * 2) / 12; // Matches 12 domed brass rim studs!
      const step = Math.floor(angle / pegArc);
      const crossedSlice = Boolean(prevSlice && activeSlice && prevSlice !== activeSlice);
      if (step !== roulette.lastTickStep || crossedSlice) {
        roulette.lastTickStep = step !== roulette.lastTickStep ? step : roulette.lastTickStep + 0.01;
        const speedNorm = Math.min(1, Math.abs(roulette.angularVel) / 28);
        const pitch = 0.58 + speedNorm * 0.95;
        sound.playRouletteTick?.(pitch);
      }
      if (t >= 1) {
        roulette.stage = 'won';
        roulette.won = true;
        roulette.angularVel = 0;
        const landed = roulette.slices[roulette.winnerIdx];
        if (roulette.isGambleSpin) {
          roulette.gambleOutcome = landed.gamble;
          if (landed.gamble === 'double') {
            roulette.isBust = false;
            roulette.wonSlice = scaleRewardSlice(roulette.wonSlice, 2.0);
            roulette.currentSlice = roulette.wonSlice;
            roulette.holdTimer = 6.0;
            roulette.winSeq += 1;
            sound.playRouletteWin?.();
          } else {
            // Double-down BUST (lose the wheel prize!)
            roulette.isBust = true;
            roulette.wonSlice = null;
            roulette.currentSlice = { id: 'bust', icon: '💀', label: 'BUST! LOST IT ALL!', isBust: true };
            roulette.holdTimer = 4.5;
            sound.playSplash?.(1.3);
          }
        } else if (landed?.isBust) {
          // Main Wheel BUST (zero reward, no Risk 2x!)
          roulette.isBust = true;
          roulette.gambled = true;
          roulette.wonSlice = null;
          roulette.currentSlice = { id: 'bust', icon: '💀', label: 'BUST! NO PRIZE!', isBust: true };
          roulette.holdTimer = 0;
          sound.playSplash?.(1.25);
        } else {
          roulette.isBust = false;
          roulette.wonSlice = landed;
          roulette.currentSlice = landed;
          roulette.holdTimer = 0; // Wait for player to pick COLLECT or RISK 2x!
          roulette.winSeq += 1;
          sound.playRouletteWin?.();
        }
      }
    } else if (roulette.stage === 'won') {
      if (roulette.gambled && roulette.holdTimer > 0) {
        roulette.holdTimer -= dt;
        if (roulette.holdTimer <= 0) {
          collectGemRouletteReward();
        }
      }
    }
    return;
  }
  if (gemGraceTimer > 0) {
    gemGraceTimer = Math.max(0, gemGraceTimer - dt);
  } else if (gemGauge > 0) {
    const drain = Math.max(0, BASE_SHIP_STATS.gemBarDecayRate ?? 2.2);
    if (drain > 0) {
      gemGauge = Math.max(0, gemGauge - drain * dt);
    }
  }
}
let waveBannerTimer = 0;

function getActiveDefaultCam() {
  return isBoardMode() ? defaultBoardCam : defaultSphereCam;
}

function getActiveModeCombatHooks() {
  return {
    onDirectHit: (pos, damage, team) => {
      if (team === 'blue' && typeof wakeWorld !== 'undefined' && wakeWorld.active) {
        return wakeWorld.onDirectHit(pos);
      }
      if (team === 'blue' && crazyDelivery.active) {
        return crazyDelivery.checkDirectHit(pos, damage);
      }
      return false;
    },
    onBlast: (pos, radius, damage, team, playerShip) => {
      if (team === 'yellow' && deliveryManager.active) {
        deliveryManager.handleBlast(pos, radius, true, playerShip);
      }
      if (team === 'yellow' && crazyDelivery.active) {
        crazyDelivery.damageCargoInRadius(pos, radius, 1);
      }
      if (team === 'blue' && crazyDelivery.active) {
        crazyDelivery.handleBlast(pos, radius, damage);
      }
    },
    onPlayerBlast: (impactPos, radius, damage, playerShip, allShips, allMonsters, proj) => {
      if (typeof neonMode !== 'undefined' && neonMode.active) {
        neonMode.onPlayerBlast(impactPos, radius, damage, playerShip, allShips, allMonsters, proj);
      }
      if (typeof wakeWorld !== 'undefined' && wakeWorld.active) {
        wakeWorld.onPlayerBlast(impactPos, radius, damage);
      }
    },
    onExternalBlast: (pos, radius, isHostile, playerShip) => {
      if (deliveryManager.active) {
        deliveryManager.handleBlast(pos, radius, isHostile, playerShip);
      }
      if (isHostile && crazyDelivery.active) {
        crazyDelivery.damageCargoInRadius(pos, radius, 1);
      }
    },
    onWaveBlast: (pos, waveRadius, waveDamage, originShip) => {
      if (originShip?.isPlayer && crazyDelivery.active) {
        crazyDelivery.handleBlast(pos, waveRadius, waveDamage);
      }
    },
    onBombFishContact: (pos, radius) => {
      if (deliveryManager.active && deliveryManager.checkBombFishContact(pos, radius)) return true;
      if (crazyDelivery.active && crazyDelivery.train?.length > 0) {
        for (const c of crazyDelivery.train) {
          if (worldSurfaceDistance(pos, c.position) <= radius + 1.85) return true;
        }
      }
      return false;
    },
    onGetCargoPoints: () => {
      if (deliveryManager.active && deliveryManager.train?.length > 0) return deliveryManager.train;
      if (crazyDelivery.active && crazyDelivery.train?.length > 0) return crazyDelivery.train;
      return [];
    },
  };
}

let debugPanelController = null;

function applyModeTopology() {
  const cfg = getModeConfig(mode);
  loadModeDebugStats(mode);
  setActiveIslandMode(cfg.world.islandMode);

  const topo = resolveModeTopology(mode, BASE_SHIP_STATS);
  const board = topo === 'board';
  setWorldTopology(topo);
  environment.setTopology(topo);
  environment.setIslandMode(cfg.world.islandMode === 'crazy');
  environment.setWaterPalette(cfg.world.waterPalette);
  environment.setVisualMood(mode);
  post.setVisualMood(mode);
  environment.updateWorldScale();
  camera.fov = board ? 26 : 32;
  camera.updateProjectionMatrix();

  if (typeof spawnField !== 'undefined') {
    spawnField.setModeConfig({
      modeId: mode,
      storageKey: cfg.spawnMap.storageKey,
      savedSlotKey: cfg.spawnMap.savedSlotKey,
      defaultWorldScale: cfg.world.defaultWorldScale,
      defaultSeed: cfg.spawnMap.defaultSeed,
      getIslands: () => getModeIslands(mode),
      allowedTypes: cfg.spawnMap.allowedTypes,
    });
  }
  if (typeof combat !== 'undefined') {
    combat.setModeHooks(getActiveModeCombatHooks());
  }
  debugPanelController?.syncMode(mode);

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
  bow: { active: false, value: 0.08, dir: 1 },
};

function resetChargeState() {
  chargeState.port.active = false;
  chargeState.port.value = 0.15;
  chargeState.port.dir = 1;
  chargeState.starboard.active = false;
  chargeState.starboard.value = 0.15;
  chargeState.starboard.dir = 1;
  chargeState.bow.active = false;
  chargeState.bow.value = 0.08;
  chargeState.bow.dir = 1;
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
    if (mode === 'wake' && typeof wakeWorld !== 'undefined' && wakeWorld.active) {
      wakeWorld.registerCannonShot();
    }
  }
}

const itemManager = new ItemManager(scene, (def, applied, meta = null) => {
  itemsLooted += 1;
  if (def.id === 'bonusPoints') {
    const pts = Math.max(10, Math.round(BASE_SHIP_STATS.monsterPrizeBonusPoints ?? 250));
    bonusScore += pts;
    if (mode === 'crazy') {
      crazyDelivery.cash += 50;
    }
    const fillAmt = Math.max(5, Number(BASE_SHIP_STATS.gemFillPerGem ?? 25));
    addGemCharge(fillAmt);
    hud.pulseMetric('boost');
    const extraTag = mode === 'crazy' ? '+$50 & ' : `+${pts} & `;
    const srcTag = meta?.isSpikeWallGem ? 'SPIKE GEM' : 'SEA GEM';
    hud.showToast(`💎 ${srcTag}! ${extraTag}+${Math.round(fillAmt)}% GAUGE (+25% BOOST)`, '#67e8f9');
    return;
  }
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
  if (meta?.isMonsterPrize) {
    hud.showToast(
      applied
        ? `${def.symbol} STOLEN: ${def.toast} (+25% BOOST)`
        : `${def.symbol} ${def.label} MAX (+25% BOOST)`,
      def.color
    );
    hud.pulseMetric('boost');
  } else {
    hud.showToast(applied ? `${def.symbol} ${def.toast}` : `${def.symbol} ${def.label} MAX`, def.color);
  }
  if (def.id === 'waveBomb' && player && player.alive) {
    combat.triggerWaveBomb(player, ships, monsters);
  } else if (def.id === 'repair') {
    hud.pulseMetric('hp');
  } else {
    hud.pulseStat(def.id);
    if (def.id === 'shipSpeed') hud.pulseMetric('boost');
  }
});
itemManager.onPrizeSank = () => {
  if (phase === 'playing') {
    hud.showToast('💔 PRIZE SANK WITH THE MONSTER!', '#f87171');
  }
};

const monsters = new MonsterManager(
  scene,
  itemManager,
  (monsterType, fromPlayer, pos, entity = null) => {
    if (phase === 'playing') {
      if (mode === 'crazy') {
        const extraTime = spawnField.onEntityKilled(entity, elapsed);
        if (fromPlayer) {
          sunkCount += 1;
          crazyDelivery.registerKill(monsterType, pos, extraTime);
        }
        return;
      }
      if (mode === 'neon' && neonMode.active) {
        if (fromPlayer || entity === neonMode.boss) sunkCount += 1;
        neonMode.onEnemyKilled(monsterType, pos, fromPlayer, entity, ships, monsters);
        return;
      }
      if (fromPlayer) {
        sunkCount += 1;
        if (mode === 'uber' && pos) {
          const bonusSec =
            monsterType === 'octopus' ? 15 : monsterType === 'largeBombFish' ? 8 : 4;
          deliveryManager.spawnTimePickup(pos, bonusSec);
        }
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
      const allowShipDrop = !getModeConfig(mode).monsterLoot?.disableAmbientUpgrades;
      const drops = allowShipDrop && Math.random() < dropChance ? (Math.random() < 0.45 ? 2 : 1) : 0;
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
        } else if (mode === 'crazy') {
          const extraTime = spawnField.onEntityKilled(sunkShip, elapsed);
          if (killer && killer.isPlayer) {
            crazyDelivery.registerKill('ship', sunkShip.position, extraTime);
          }
        } else if (mode === 'neon' && neonMode.active) {
          neonMode.onEnemyKilled(
            sunkShip.isIronclad ? 'ironclad' : 'ship',
            sunkShip.position,
            Boolean(killer && killer.isPlayer),
            sunkShip,
            ships,
            monsters
          );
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
  if (mode === 'crazy') return Math.max(1, (crazyDelivery.deliveries || 0) + 1);
  return Math.max(1, wave || 1);
}

function getActiveCurveModifiers() {
  return evaluateModeCurves(mode, getDifficultyStage(), BASE_SHIP_STATS);
}

function getUberSpawnScale() {
  if (phase !== 'playing') return 1.0;
  return getActiveCurveModifiers().spawnRateMult;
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

const crazyDelivery = new CrazyDeliveryManager(
  scene,
  (msg, color) => hud.showToast(msg, color),
  () => {
    if (phase === 'playing') triggerGameOver('timeup');
  },
  null,
  (receipt) => {
    if (receipt?.failed) {
      crazyDelivery.tallyActive = false;
      hud.showCrazyReceipt(receipt);
    } else {
      hud.showCrazyDeliveryTally(receipt, () => {
        crazyDelivery.tallyActive = false;
      });
    }
  },
  () => {
    if (spawnField) spawnField._tickAccum = 1.0;
  }
);
crazyDelivery.obstacles.onVolcanoesChanged = (volcs) => {
  environment.setExtraWaterShores(volcs);
};
const initialSpawnCfg = getModeConfig('crazy');
const spawnField = new SpawnFieldManager({
  modeId: 'crazy',
  storageKey: initialSpawnCfg.spawnMap.storageKey,
  savedSlotKey: initialSpawnCfg.spawnMap.savedSlotKey,
  defaultWorldScale: initialSpawnCfg.world.defaultWorldScale,
  defaultSeed: initialSpawnCfg.spawnMap.defaultSeed,
  getIslands: () => getModeIslands('crazy'),
  allowedTypes: initialSpawnCfg.spawnMap.allowedTypes,
});
const neonRelicModalEl = document.getElementById('neon-relic-modal');
const neonRelicKickerEl = document.getElementById('neon-relic-kicker');
const neonRelicCardsEl = document.getElementById('neon-relic-cards');

function closeNeonRelicDraft() {
  neonRelicModalEl?.classList.add('hidden');
  if (neonRelicCardsEl) neonRelicCardsEl.innerHTML = '';
}

function openNeonRelicDraft(choices, reason) {
  if (!neonRelicModalEl || !neonRelicCardsEl || !choices || choices.length === 0) return;
  resetChargeState();
  if (neonRelicKickerEl) neonRelicKickerEl.textContent = `⚡ ${reason || 'CHOOSE A RELIC'}`;
  neonRelicCardsEl.innerHTML = '';
  choices.forEach((choice, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `neon-relic-card rarity-${choice.rarity}`;
    btn.style.setProperty('--card-color', choice.color);
    btn.innerHTML = `
      <span class="neon-relic-key">${idx + 1}</span>
      <span class="neon-relic-rarity">${choice.rarity}</span>
      <div class="neon-relic-icon">${choice.icon}</div>
      <div class="neon-relic-name">${choice.name}</div>
      <div class="neon-relic-rank">${choice.nextRank > 1 ? `RANK ${choice.nextRank}` : 'NEW RELIC'}</div>
      <div class="neon-relic-desc">${choice.describe(choice.nextRank)}</div>
    `;
    btn.addEventListener('click', () => {
      if (neonMode.selectRelic(idx)) closeNeonRelicDraft();
    });
    neonRelicCardsEl.appendChild(btn);
  });
  neonRelicModalEl.classList.remove('hidden');
}

const neonMode = new NeonModeManager({
  scene,
  combat,
  monsters,
  environment,
  getShips: () => ships,
  spawnEnemyShip: (pos, isIronclad = false, opts = null) => {
    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    const baseHp = isIronclad
      ? (BASE_SHIP_STATS.ironcladHp ?? 165)
      : BASE_SHIP_STATS.enemyBaseHp + (neonMode.sector - 1) * BASE_SHIP_STATS.enemyHpPerWave;
    const enemy = acquireEnemyShip({
      id: nextShipId++,
      team: 'yellow',
      isPlayer: false,
      isIronclad,
      bomberMode: false,
      pos: pos.clone(),
      dir: isBoardMode() ? new THREE.Vector3(0, 1, 0) : pos.clone().normalize(),
      maxHp: Math.max(15, Math.round(baseHp * hpMult)),
      difficultySpeedMult: speedMult,
    });
    ships.push(enemy);
    return enemy;
  },
  onToast: (msg, color) => hud.showToast(msg, color),
  onOpenDraft: (choices, reason) => openNeonRelicDraft(choices, reason),
  onVictoryExtract: () => {
    if (phase === 'playing') triggerGameOver('neon_extracted');
  },
});

document.getElementById('neon-overdrive-bar')?.addEventListener('click', () => {
  if (phase === 'playing' && mode === 'neon' && player?.alive) {
    neonMode.activateOverdrive(player, ships, monsters);
  }
});

const wakeWorld = new WakeWorldManager({
  scene,
  combat,
  monsters,
  environment,
  post,
  getShips: () => ships,
  spawnEnemyShip: (pos, isIronclad = false, opts = null) => {
    const enemy = acquireEnemyShip({
      id: nextShipId++,
      team: 'yellow',
      isPlayer: false,
      isIronclad,
      bomberMode: false,
      pos: pos.clone(),
      dir: isBoardMode() ? new THREE.Vector3(0, 1, 0) : pos.clone().normalize(),
      maxHp: Math.max(15, Math.round((opts?.hpMult ?? 1.0) * (BASE_SHIP_STATS.enemyBaseHp || 75))),
      difficultySpeedMult: opts?.speedMult ?? 1.0,
    });
    ships.push(enemy);
    return enemy;
  },
  onToast: (msg, color) => hud.showToast(msg, color),
  onVictory: () => {
    if (phase === 'playing') triggerGameOver('wake_victory');
  },
});
monsters.onMonsterSplashed = (entity, ship) => {
  if (mode === 'wake' && wakeWorld.active) wakeWorld.onMonsterSplashed(entity, ship);
};

crazyDelivery.setMonsterManager(monsters);
crazyDelivery.setCombatSystem(combat);
crazyDelivery.setSpawnField(spawnField);
combat.setCrazyDelivery(crazyDelivery);
combat.setModeHooks(getActiveModeCombatHooks());

const spawnFieldCallbacks = {
  spawnFromSlot(cluster, slot, effRadius, burstInfo = null) {
    const ev = getActiveCurveModifiers();
    const st = cluster.stats || {};
    const hpMult = (st.hpMult ?? 1.0) * ev.hpMult;
    const speedMult = (st.speedMult ?? 1.0) * ev.speedMult;
    const damageMult = (st.damageMult ?? 1.0) * ev.damageMult;
    const aggroRange = st.aggroRange ?? 50;
    const leashRadius = effRadius * (cluster.leashMult ?? 1.75);
    const spawnPt = isBoardMode() ? slot.homePos.clone() : slot.homeUp.clone();

    if (cluster.enemyType === 'pirate' || cluster.enemyType === 'ironclad') {
      const isIronclad = cluster.enemyType === 'ironclad';
      const baseHp = isIronclad ? (BASE_SHIP_STATS.ironcladHp ?? 165) : BASE_SHIP_STATS.enemyBaseHp;
      const enemy = acquireEnemyShip({
        id: nextShipId++,
        team: 'yellow',
        isPlayer: false,
        isIronclad,
        bomberMode: getModeConfig(mode).gameplay.bomberMode,
        pos: slot.homePos.clone(),
        dir: slot.homeUp.clone(),
        maxHp: Math.max(10, Math.round(baseHp * hpMult)),
        difficultySpeedMult: speedMult,
        difficultyFireRateMult: ev.fireRateMult,
        damageMult,
        homePos: slot.homePos,
        clusterRadius: effRadius,
        leashRadius,
        aggroRange,
      });
      ships.push(enemy);
      return enemy;
    }

    if (cluster.enemyType === 'smallBombFish' || cluster.enemyType === 'largeBombFish') {
      return monsters.spawnBombFish(spawnPt, cluster.enemyType === 'largeBombFish', {
        hpMult,
        speedMult,
        damageMult,
        homePos: slot.homePos,
        clusterRadius: effRadius,
        leashRadius,
        aggroRange,
      });
    }

    if (cluster.enemyType === 'octopus') {
      return monsters.spawnOctopus(spawnPt, {
        hpMult,
        speedMult,
        damageMult,
        homePos: slot.homePos,
        clusterRadius: effRadius,
        leashRadius,
        aggroRange,
      });
    }

    if (cluster.enemyType === 'electricEel') {
      return monsters.spawnElectricEel(spawnPt, {
        hpMult,
        speedMult,
        damageMult,
        homePos: slot.homePos,
        clusterRadius: effRadius,
        leashRadius,
        aggroRange,
      });
    }

    if (cluster.enemyType === 'sawShark') {
      return monsters.spawnSawShark(spawnPt, {
        hpMult,
        speedMult,
        damageMult,
        homePos: slot.homePos,
        clusterRadius: effRadius,
        leashRadius,
        aggroRange,
      });
    }

    if (cluster.enemyType === 'fishSchool' && player && player.alive) {
      return monsters.spawnFishSchool(spawnPt, player.position, null, {
        speedMult,
        damageMult,
        player,
        burstIndex: burstInfo?.burstIndex ?? 0,
        burstTotal: burstInfo?.burstTotal ?? 1,
        sideHint: burstInfo?.sideHint,
        fallbackPos: spawnPt,
      });
    }
    return null;
  },
  recycleEntity(entity, enemyType) {
    if (!entity) return;
    if (enemyType === 'pirate' || enemyType === 'ironclad') {
      entity.alive = false;
      entity.sinking = true;
      entity.sinkTimer = 99;
    } else {
      entity.alive = false;
    }
  },
};
crazyDelivery.setOnKillReward(({ worldPos, timeBonus, multBonus }) => {
  if (timeBonus > 0) {
    hud.spawnFlyingReward(
      worldPos,
      camera,
      `🧭 +${timeBonus}s`,
      '#fde047',
      hud.crazyMasterTimeEl,
      () => {
        crazyDelivery.applyKillTime(timeBonus);
        hud.pulseMetric('crazyTime');
        sound.playPickup();
      },
      0
    );
  }
  if (multBonus > 0) {
    hud.spawnFlyingReward(
      worldPos,
      camera,
      `⚓ +${multBonus.toFixed(2)}×`,
      '#4ade80',
      hud.crazyHuntMultEl,
      () => {
        crazyDelivery.applyKillMult(multBonus);
        hud.pulseMetric('crazyHunt');
      },
      90
    );
  }
});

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
  for (const s of ships) releaseEnemyShip(s);
  ships = [];
  player = null;
  combat.clear();
  itemManager.clear();
  monsters.clear();
  coverManager.clear();
  deliveryManager.clear();
  crazyDelivery.clear();
  hud.cancelCrazyTally();
  neonMode.clear();
  wakeWorld.clear();
  closeNeonRelicDraft();
  resetGemSystem();
  liveEditPaused = false;
}

function spawnSingleEnemy(waveNum = 1, isIronclad = false) {
  const board = isBoardMode();
  const near = player ? player.position : board ? new THREE.Vector3(0, 0, 10) : new THREE.Vector3(0, 1, 0);
  const spawnPt =
    mode === 'crazy' && crazyDelivery.active && player
      ? crazyDelivery.findCorridorSpawnPoint(player, 26, 58)
      : findSafeSpawnDir(
          near,
          board ? 24 : 34,
          board ? getBoardHalfSize() * 1.3 : Math.max(70, getPlanetRadius() * 2.2)
        );
  const cfg = getModeConfig(mode);
  const ev = getActiveCurveModifiers();
  const baseHp = isIronclad
    ? (BASE_SHIP_STATS.ironcladHp ?? 165)
    : BASE_SHIP_STATS.enemyBaseHp + (waveNum - 1) * BASE_SHIP_STATS.enemyHpPerWave;
  const enemy = acquireEnemyShip({
    id: nextShipId++,
    team: 'yellow',
    isPlayer: false,
    isIronclad,
    bomberMode: cfg.gameplay.bomberMode,
    pos: spawnPt,
    dir: spawnPt,
    maxHp: Math.max(10, Math.round(baseHp * ev.hpMult)),
    difficultySpeedMult: ev.speedMult,
    difficultyFireRateMult: ev.fireRateMult,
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
        releaseEnemyShip(ships[i]);
        ships.splice(i, 1);
        toRemove -= 1;
      }
    }
  }
}

function spawnWave(waveNum) {
  const cfg = getModeConfig(mode);
  const stage = getDifficultyStage();
  const scale = getUberSpawnScale();
  if (BASE_SHIP_STATS.enableEnemyShips && isEnemyUnlocked('enemyShip', stage)) {
    const baseCount = BASE_SHIP_STATS.enemyCount + (waveNum - 1) * (cfg.gameplay.waveEnemyGrowth || 1);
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

  const targetAllies = cfg.gameplay.allyCount || 0;
  if (targetAllies > 0 && phase === 'playing') {
    const blueAllies = ships.filter((s) => s.alive && s.team === 'blue' && !s.isPlayer).length;
    const needed = Math.max(0, targetAllies - blueAllies);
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
  precompileAllShadersOnce();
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
  bonusScore = 0;
  resetGemSystem();
  waveBannerTimer = 0;
  const activeModeCfg = getModeConfig(mode);
  const mlCfg = activeModeCfg.monsterLoot || { enabled: false, disableAmbientUpgrades: false };
  itemManager.setMonsterLootMode(mlCfg);
  monsters.setMonsterLootConfig(mlCfg);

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
    itemManager.setBomberArenaMode(isBomber);

    // Pick a random safe open-water start spot & heading on the Flat Sea
    const B = getBoardHalfSize();
    const margin = Math.max(14, B * 0.22);
    const span = Math.max(10, B - margin);
    const startPos = new THREE.Vector3(8, 0, 16);
    for (let attempt = 0; attempt < 48; attempt++) {
      const cx = (Math.random() * 2 - 1) * span;
      const cz = (Math.random() * 2 - 1) * span;
      if (Math.hypot(cx - (-B + 7.5), cz - (-B + 7.5)) < 20) continue;
      let clear = true;
      for (const isl of ISLANDS) {
        if (!isl.boardFrac) continue;
        const ix = isl.boardFrac[0] * B;
        const iz = isl.boardFrac[1] * B;
        if (Math.hypot(cx - ix, cz - iz) < (isl.radius || 12) + 9.5) {
          clear = false;
          break;
        }
      }
      if (clear) {
        startPos.set(cx, 0, cz);
        break;
      }
    }
    const startAng = Math.random() * Math.PI * 2;
    const startFwd = new THREE.Vector3(Math.sin(startAng), 0, Math.cos(startAng));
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
    } else if (mode === 'crazy') {
      crazyDelivery.start(player.position);
    }
  } else {
    itemManager.setBomberArenaMode(false);
    // Pick a random safe open-water start spot & heading anywhere on the Spherical Globe
    const R = getPlanetRadius();
    const startUp = new THREE.Vector3(0, 1, 0);
    for (let attempt = 0; attempt < 60; attempt++) {
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      const cand = new THREE.Vector3(s * Math.cos(phi), u, s * Math.sin(phi)).normalize();
      let clear = true;
      for (const isl of ISLANDS) {
        if (surfaceDistance(cand, isl.dir, R) < (isl.radius || 12) + 9.5) {
          clear = false;
          break;
        }
      }
      if (clear) {
        startUp.copy(cand);
        break;
      }
    }
    const startFwd = arbitraryTangent(startUp);
    rotateAroundUp(startFwd, startUp, Math.random() * Math.PI * 2);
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
    } else if (mode === 'crazy') {
      crazyDelivery.start(player.position);
    } else if (mode === 'neon') {
      player.onDriftSplash = (ship, pos, rad) => neonMode.onPlayerDriftSplash(ship, pos, rad, ships, monsters);
      player.onTakeDamage = (ship, amt) => neonMode.onPlayerTakeDamage(ship, amt, ships, monsters);
      neonMode.start(player);
    } else if (mode === 'wake') {
      player.onDriftSplash = (ship, pos, rad) => wakeWorld.onPlayerDriftSplash(ship, pos, rad);
      wakeWorld.start(player);
    } else if (!activeModeCfg.monsterLoot?.disableAmbientUpgrades) {
      const startSide = new THREE.Vector3().crossVectors(startUp, startFwd).normalize();
      starterItems.forEach((itemId, i) => {
        const a = (i / starterItems.length) * Math.PI * 2;
        const theta = 26 / R;
        const dir = startUp
          .clone()
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(startFwd, Math.cos(a) * Math.sin(theta))
          .addScaledVector(startSide, Math.sin(a) * Math.sin(theta))
          .normalize();
        itemManager.spawnAtPoint(dir, itemId);
      });
    }
  }

  const modeCfg = getModeConfig(mode);
  if (!modeCfg.spawnMap?.enabled) {
    spawnWave(wave);
  }

  document.getElementById('menu-overlay').classList.add('hidden');
  document.getElementById('gameover-overlay').classList.add('hidden');
  hud.setVisible(true);
  hud.showToast(modeCfg.gameplay.startToast, modeCfg.gameplay.toastColor);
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
      : targetMode === 'crazy'
        ? {
            id: runId,
            name: getCaptainName(),
            primary: crazyDelivery.cash,
            secondary: crazyDelivery.deliveries,
            tertiary: sunkCount,
            date: new Date().toLocaleDateString(),
          }
        : targetMode === 'neon'
          ? {
              id: runId,
              name: getCaptainName(),
              primary: Math.round(neonMode.score),
              secondary: neonMode.sector,
              tertiary: neonMode.bestCombo,
              date: new Date().toLocaleDateString(),
            }
          : targetMode === 'wake'
            ? {
                id: runId,
                name: getCaptainName(),
                primary: wakeWorld.earnedMedals.length,
                secondary: wakeWorld.getTotalTricks(),
                tertiary: Math.max(0, 9999 - Math.round(wakeWorld.voyageTimeSec)),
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
        : targetMode === 'crazy'
          ? `$${e.primary} · ${e.secondary}📦`
          : targetMode === 'neon'
            ? `${e.primary.toLocaleString()} · S${e.secondary}`
            : targetMode === 'wake'
              ? `${e.primary}🏅 · ${e.secondary} tricks`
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
  const medalsRow = document.getElementById('wake-medals-row');
  if (medalsRow) {
    medalsRow.classList.toggle('hidden', !(mode === 'wake' && reason === 'wake_victory' && wakeWorld.earnedMedals.length > 0));
    if (mode === 'wake' && reason === 'wake_victory') {
      medalsRow.innerHTML = '';
      for (const m of wakeWorld.earnedMedals) {
        const chip = document.createElement('span');
        chip.className = 'wake-medal-chip';
        chip.style.setProperty('--medal-color', m.color);
        chip.title = m.desc;
        chip.textContent = `${m.icon} ${m.label}`;
        medalsRow.appendChild(chip);
      }
    }
  }
  badge?.classList.toggle('neon-victory', reason === 'neon_extracted');
  badge?.classList.toggle('wake-victory', reason === 'wake_victory');
  if (reason === 'wake_victory') {
    if (badge) badge.textContent = '☀️ WORLD AWAKENED!';
    if (title) title.textContent = 'SUNRISE VICTORY!';
  } else if (reason === 'neon_extracted') {
    if (badge) badge.textContent = '🌀 EXTRACTION COMPLETE';
    if (title) title.textContent = 'NEON VICTORY · 2.0× BONUS!';
  } else if (reason === 'timeup') {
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
  } else if (mode === 'crazy') {
    if (reason === 'timeup' && hud.crazyMasterTimeEl) {
      hud.crazyMasterTimeEl.textContent = '0s';
    }
    if (lbl1) lbl1.textContent = 'Cash Earned';
    if (lbl2) lbl2.textContent = 'Deliveries';
    if (lbl3) lbl3.textContent = 'Enemies & Monsters';
    document.getElementById('final-sunk').textContent = `$${crazyDelivery.cash}`;
    document.getElementById('final-wave').textContent = String(crazyDelivery.deliveries);
    document.getElementById('final-items').textContent = String(sunkCount);
  } else if (mode === 'neon') {
    closeNeonRelicDraft();
    if (lbl1) lbl1.textContent = 'Neon Score';
    if (lbl2) lbl2.textContent = 'Sector · Beacons';
    if (lbl3) lbl3.textContent = 'Best Combo';
    document.getElementById('final-sunk').textContent = Math.round(neonMode.score).toLocaleString();
    document.getElementById('final-wave').textContent = `S${neonMode.sector} · ${neonMode.totalBeaconsLit}⚡`;
    document.getElementById('final-items').textContent = `×${neonMode.bestCombo}`;
  } else if (mode === 'wake') {
    const mins = Math.floor(wakeWorld.voyageTimeSec / 60);
    const secs = Math.floor(wakeWorld.voyageTimeSec % 60);
    if (lbl1) lbl1.textContent = 'Voyage Time';
    if (lbl2) lbl2.textContent = 'Toy Tricks';
    if (lbl3) lbl3.textContent = 'Medals';
    document.getElementById('final-sunk').textContent = `${mins}:${String(secs).padStart(2, '0')}`;
    document.getElementById('final-wave').textContent = String(wakeWorld.getTotalTricks());
    document.getElementById('final-items').textContent = `${wakeWorld.earnedMedals.length}🏅`;
  } else {
    const showBonus = Boolean(getModeConfig(mode).monsterLoot?.enabled);
    if (lbl1) lbl1.textContent = 'Ships Sunk';
    if (lbl2) lbl2.textContent = 'Wave Reached';
    if (lbl3) lbl3.textContent = showBonus ? 'Bonus Points' : 'Crates Looted';
    document.getElementById('final-sunk').textContent = String(sunkCount);
    document.getElementById('final-wave').textContent = String(wave);
    document.getElementById('final-items').textContent = String(showBonus ? bonusScore : itemsLooted);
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
  if (neonMode.draftOpen) {
    if (code === 'Digit1' || code === 'Numpad1') {
      e.preventDefault();
      if (neonMode.selectRelic(0)) closeNeonRelicDraft();
    } else if (code === 'Digit2' || code === 'Numpad2') {
      e.preventDefault();
      if (neonMode.selectRelic(1)) closeNeonRelicDraft();
    } else if (code === 'Digit3' || code === 'Numpad3') {
      e.preventDefault();
      if (neonMode.selectRelic(2)) closeNeonRelicDraft();
    }
    return;
  }
  if (roulette.active) {
    if (code === 'Space' || code === 'Enter') {
      e.preventDefault();
      if (roulette.stage === 'ready' && !e.repeat) {
        roulette.charging = true;
        roulette.chargePower = 0.25;
        roulette.chargeDir = 1;
      } else if (roulette.stage === 'won' && !e.repeat) {
        collectGemRouletteReward();
      }
    } else if (code === 'KeyG' && roulette.stage === 'won' && !roulette.gambled && !e.repeat) {
      e.preventDefault();
      startGambleSpin();
    }
    return;
  }
  if (debugPanelController?.handleKeydown(e)) return;
  if (e.key === 'Alt') {
    e.preventDefault();
    renderer.domElement.style.cursor = 'grab';
  }
  keys.add(code);

  if (code === 'Escape') {
    if (isCoralBrushActive()) {
      debugPanelController?.spawnMapEditor?.islandEditor?.setCoralPaintActive(false);
      return;
    }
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
    if (!e.repeat) startCharge(player.isBowCannonShip?.() ? 'bow' : 'port');
  } else if (code === 'KeyE') {
    if (!e.repeat) startCharge(player.isBowCannonShip?.() ? 'bow' : 'starboard');
  } else if ((code === 'KeyF' || code === 'ShiftLeft' || code === 'ShiftRight') && mode === 'neon') {
    if (!e.repeat) neonMode.activateOverdrive(player, ships, monsters);
  } else if (code === 'Space') {
    e.preventDefault();
  } else if (code === 'KeyR') {
    if (isLiveEditActive()) {
      initLiveCamFromCurrent();
      hud.showToast('LIVE CAMERA RESET', '#8edbd6');
    } else {
      const activeCam = getActiveDefaultCam();
      cameraYaw = activeCam.yaw;
      cameraPitch = activeCam.pitch;
      cameraZoom = activeCam.zoom;
      hud.showToast('CAMERA RESET', '#8edbd6');
    }
  } else if (code === 'Escape') {
    if (mouseAim.active) {
      mouseAim.active = false;
      if (player) {
        player.aimState.port = false;
        player.aimState.starboard = false;
        player.aimState.bow = false;
        player.aimState.cancel = false;
      }
      return;
    }
    togglePause();
  }
});

window.addEventListener('keyup', (e) => {
  if (roulette.active && roulette.stage === 'ready' && roulette.charging && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    beginRouletteSpin(Math.max(0.45, roulette.chargePower));
    return;
  }
  keys.delete(e.code);
  if (e.code === 'KeyQ') {
    releaseCharge(player?.isBowCannonShip?.() ? 'bow' : 'port');
  } else if (e.code === 'KeyE') {
    releaseCharge(player?.isBowCannonShip?.() ? 'bow' : 'starboard');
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
  coralStrokeState = null;
  globeLiveOverlay.clearPreview();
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

  // Island Coral Paint Brush mode: left-drag paints (or erases), right-drag quick-erases (Alt/middle still orbits/pans)
  if (isCoralBrushActive() && !e.altKey && e.button !== 1) {
    if (e.button === 0 || e.button === 2) {
      e.preventDefault();
      const ie = debugPanelController.spawnMapEditor.islandEditor;
      const isErase = e.button === 2 || ie.coralBrushMode === 'erase';
      coralStrokeState = {
        isErase,
        snapshot: islandField._snapshot(),
        changed: false,
        lastLocal: null,
      };
      applyCoralBrushAtClientPoint(e.clientX, e.clientY, isErase);
      renderer.domElement.style.cursor = 'crosshair';
      return;
    }
  }

  // Direct 3D Globe / Board Live Edit interaction: drag islands/clusters, orbit freely, pan freely!
  if (isLiveEditActive()) {
    e.preventDefault();
    liveCam.lastX = e.clientX;
    liveCam.lastY = e.clientY;
    if (e.button === 1 || (e.shiftKey && (e.button === 0 || e.button === 2))) {
      liveCam.dragMode = 'pan';
      renderer.domElement.style.cursor = 'move';
      return;
    }
    if (e.button === 2 || e.altKey) {
      liveCam.dragMode = 'orbit';
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 0) {
      const ed = debugPanelController.spawnMapEditor;

      // ＋ Add mode on Islands tab: click anywhere on 3D globe/board to place a new island!
      if (ed.editorMode === 'islands' && ed.islandEditor?.toolMode === 'add') {
        const surf = globeLiveOverlay.raycastSurface(e.clientX, e.clientY, camera, renderer.domElement);
        const coord = globeLiveOverlay.coordsFromSurf(surf);
        if (coord) {
          const added = islandField.addIsland({
            dir: coord.dirVec,
            boardFrac: coord.boardFrac,
          });
          if (!added) {
            hud.showToast(`Max ${MAX_ISLANDS} islands reached!`, '#f87171');
            return;
          }
          ed.lockSelection = true;
          if (ed.chkLiveLock) ed.chkLiveLock.checked = true;
          ed.islandEditor.selectedId = added.id;
          if (!e.shiftKey) ed.islandEditor.toolMode = 'select';
          globeLiveOverlay.clearPreview();
          environment.rebuildCrazyIslands?.(CRAZY_ISLANDS);
          if (crazyDelivery.active) crazyDelivery.onIslandsChanged(player?.position || null);
          spawnField.rebuildAllSlots(crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
          ed.refresh();
          hud.showToast(`🏝️ PLACED "${added.name}"`, added.color);
          renderer.domElement.style.cursor = ed.islandEditor.toolMode === 'add' ? 'crosshair' : 'default';
          return;
        }
      }

      const picked = globeLiveOverlay.pickAt(e.clientX, e.clientY, camera, renderer.domElement, {
        spawnField,
        islandField,
        editor: ed,
      });
      if (picked) {
        // Keep Inspector focused on the item the user clicked/dragged in 3D
        ed.lockSelection = true;
        if (ed.chkLiveLock) ed.chkLiveLock.checked = true;
        if (picked.kind === 'island') {
          ed.islandEditor.selectedId = picked.id;
          ed.islandEditor._renderList();
          ed.islandEditor._renderInspector();
          liveCam.dragMode = 'moveItem';
          liveCam.dragItem = {
            kind: 'island',
            id: picked.id,
            snapshot: islandField._snapshot(),
            moved: false,
          };
        } else {
          ed._setSingleSelection(picked.id);
          ed.refresh();
          liveCam.dragMode = 'moveItem';
          liveCam.dragItem = {
            kind: 'cluster',
            id: picked.id,
            snapshot: ed._captureSnapshot(),
            moved: false,
          };
        }
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      // Empty ocean/sky left-drag => free 360° orbit!
      liveCam.dragMode = 'orbit';
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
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
    if (player.isBowCannonShip?.()) {
      startCharge('bow');
      mouseAim.active = true;
      mouseAim.side = 'bow';
      mouseAim.cancel = false;
      mouseAim.clientX = e.clientX;
      mouseAim.clientY = e.clientY;
    } else {
      mouseAim.active = true;
      mouseAim.clientX = e.clientX;
      mouseAim.clientY = e.clientY;
      const aim = getAimForClientPoint(e.clientX, e.clientY);
      applyMouseAim(aim);
      player.hoveredSide = aim.side;
    }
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

  // Active Coral Paint Brush drag or hover preview ring
  if (coralStrokeState) {
    applyCoralBrushAtClientPoint(e.clientX, e.clientY, coralStrokeState.isErase);
    renderer.domElement.style.cursor = 'crosshair';
    return;
  }
  if (isCoralBrushActive() && !liveCam.dragMode && !isOrbiting) {
    if (e.target !== renderer.domElement) {
      globeLiveOverlay.clearPreview();
      return;
    }
    const ie = debugPanelController.spawnMapEditor.islandEditor;
    const surf = globeLiveOverlay.raycastSurface(e.clientX, e.clientY, camera, renderer.domElement);
    const isErase = ie.coralBrushMode === 'erase';
    globeLiveOverlay.setPreview(surf, ie.coralBrushRadius, isErase ? '#ef4444' : '#f45d7b', true);
    renderer.domElement.style.cursor = 'crosshair';
    return;
  }

  // Show ghost preview ring + crosshair when hovering 3D globe in ＋ Add mode
  if (isLiveEditActive() && !liveCam.dragMode) {
    if (e.target !== renderer.domElement) {
      globeLiveOverlay.clearPreview();
      return;
    }
    const ed = debugPanelController.spawnMapEditor;
    if (ed.editorMode === 'islands' && ed.islandEditor?.toolMode === 'add') {
      const surf = globeLiveOverlay.raycastSurface(e.clientX, e.clientY, camera, renderer.domElement);
      globeLiveOverlay.setPreview(surf, 16, '#4ade80');
      renderer.domElement.style.cursor = 'crosshair';
      return;
    }
    globeLiveOverlay.clearPreview();
    const hovered = globeLiveOverlay.pickAt(e.clientX, e.clientY, camera, renderer.domElement, {
      spawnField,
      islandField,
      editor: ed,
    });
    renderer.domElement.style.cursor = hovered ? 'grab' : 'default';
    return;
  }

  if (isLiveEditActive() && liveCam.dragMode) {
    const dx = e.clientX - liveCam.lastX;
    const dy = e.clientY - liveCam.lastY;
    liveCam.lastX = e.clientX;
    liveCam.lastY = e.clientY;
    if (liveCam.dragMode === 'orbit') {
      liveCam.yaw -= dx * 0.0065;
      liveCam.pitch = isBoardMode()
        ? Math.max(0.16, Math.min(1.5, liveCam.pitch + dy * 0.0055))
        : Math.max(-1.46, Math.min(1.46, liveCam.pitch + dy * 0.0055));
    } else if (liveCam.dragMode === 'pan') {
      const panScale = Math.max(0.15, liveCam.dist * 0.0014);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      const upVec = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      liveCam.target.addScaledVector(right, -dx * panScale);
      liveCam.target.addScaledVector(upVec, dy * panScale);
      if (isBoardMode()) {
        const half = getBoardHalfSize() * 1.25;
        liveCam.target.y = 0;
        liveCam.target.x = Math.max(-half, Math.min(half, liveCam.target.x));
        liveCam.target.z = Math.max(-half, Math.min(half, liveCam.target.z));
      } else {
        const maxPan = getPlanetRadius() * 1.15;
        if (liveCam.target.length() > maxPan) liveCam.target.setLength(maxPan);
      }
    } else if (liveCam.dragMode === 'moveItem' && liveCam.dragItem) {
      const surf = globeLiveOverlay.raycastSurface(e.clientX, e.clientY, camera, renderer.domElement);
      const coord = globeLiveOverlay.coordsFromSurf(surf);
      if (coord) {
        const ed = debugPanelController.spawnMapEditor;
        if (liveCam.dragItem.kind === 'island') {
          const idx = islandField.setIslandPose(liveCam.dragItem.id, {
            dir: coord.dirVec || null,
            boardFrac: coord.boardFrac || null,
          });
          if (idx >= 0) {
            liveCam.dragItem.moved = true;
            const isl = islandField.islands[idx];
            environment.updateIslandPose?.(idx, isl);
            if (crazyDelivery.active) crazyDelivery.resyncBeaconPose(idx);
            ed.islandEditor._renderInspector();
            ed.draw();
          }
        } else {
          const c = spawnField.getClusterById(liveCam.dragItem.id);
          if (c) {
            liveCam.dragItem.moved = true;
            if (coord.dirTuple) c.dir = [...coord.dirTuple];
            if (coord.boardFrac) c.boardFrac = [...coord.boardFrac];
            spawnField.rebuildClusterSlots(c, crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
            if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
            ed.draw();
          }
        }
      }
    }
    return;
  }

  if (!isOrbiting) {
    renderer.domElement.style.cursor = e.altKey ? 'grab' : 'default';
    if (phase === 'playing' && player && player.alive && mouseAim.active) {
      mouseAim.clientX = e.clientX;
      mouseAim.clientY = e.clientY;
      const aim = getAimForClientPoint(e.clientX, e.clientY);
      if (player.isBowCannonShip?.() && mouseAim.side === 'bow') {
        mouseAim.cancel = aim.cancel;
      } else {
        applyMouseAim(aim);
        player.hoveredSide = aim.side;
      }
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

  if (coralStrokeState) {
    const st = coralStrokeState;
    coralStrokeState = null;
    if (st.changed) {
      islandField.undoStack.push(st.snapshot);
      if (islandField.undoStack.length > islandField.maxUndo) islandField.undoStack.shift();
      islandField.redoStack.length = 0;
      islandField.saveToLocal();
      debugPanelController?.spawnMapEditor?._syncUndoButtons?.();
    }
    return;
  }

  if (liveCam.dragMode) {
    const item = liveCam.dragItem;
    liveCam.dragMode = null;
    liveCam.dragItem = null;
    renderer.domElement.style.cursor = 'default';
    if (item && item.moved) {
      const ed = debugPanelController?.spawnMapEditor;
      if (item.kind === 'island') {
        islandField.undoStack.push(item.snapshot);
        if (islandField.undoStack.length > islandField.maxUndo) islandField.undoStack.shift();
        islandField.redoStack.length = 0;
        islandField.saveToLocal();
        spawnField.rebuildAllSlots(crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
        ed?.refresh();
      } else {
        ed?._pushUndo(item.snapshot);
        spawnField.saveToStorage();
        if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
        ed?.refresh();
      }
    }
    return;
  }

  if (isOrbiting) {
    isOrbiting = false;
    renderer.domElement.style.cursor = 'default';
  }
  if (e.button === 0 && mouseAim.active) {
    if (player?.isBowCannonShip?.() && mouseAim.side === 'bow') {
      const aim = getAimForClientPoint(e.clientX, e.clientY);
      mouseAim.active = false;
      if (aim.cancel) {
        chargeState.bow.active = false;
      } else {
        releaseCharge('bow');
      }
    } else {
      const aim = getAimForClientPoint(e.clientX, e.clientY);
      mouseAim.active = false;
      if (phase === 'playing' && player && player.alive && !aim.cancel && player.canFire(aim.side)) {
        combat.fireBroadside(player, aim.side, aim.power);
        if (mode === 'wake' && typeof wakeWorld !== 'undefined' && wakeWorld.active) {
          wakeWorld.registerCannonShot();
        }
      }
    }
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

// Direct drag-and-drop of Obstacles / Monsters / Enemy Ships palette cards onto the 3D globe!
renderer.domElement.addEventListener('dragover', (e) => {
  if (!isLiveEditActive()) return;
  const ed = debugPanelController?.spawnMapEditor;
  const typeId = ed?._paletteDragType || e.dataTransfer?.getData('text/plain');
  if (!typeId || !SPAWN_ENEMY_TYPES[typeId]) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  const def = SPAWN_ENEMY_TYPES[typeId];
  const surf = globeLiveOverlay.raycastSurface(e.clientX, e.clientY, camera, renderer.domElement);
  globeLiveOverlay.setPreview(surf, def.defaultRadius || 28, def.color || '#38bdf8');
});

renderer.domElement.addEventListener('dragleave', () => {
  globeLiveOverlay.clearPreview();
});

renderer.domElement.addEventListener('drop', (e) => {
  if (!isLiveEditActive()) return;
  const ed = debugPanelController?.spawnMapEditor;
  const typeId = ed?._paletteDragType || e.dataTransfer?.getData('text/plain');
  globeLiveOverlay.clearPreview();
  if (!typeId || !SPAWN_ENEMY_TYPES[typeId]) return;
  e.preventDefault();
  ed._paletteDragType = null;
  const surf = globeLiveOverlay.raycastSurface(e.clientX, e.clientY, camera, renderer.domElement);
  const coord = globeLiveOverlay.coordsFromSurf(surf);
  if (!coord) return;
  const def = SPAWN_ENEMY_TYPES[typeId];
  const snap = ed._captureSnapshot();
  const obs = crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null;
  const extra =
    def.id === 'spikeWall' && ed._lastSpikeConfig
      ? { spikeConfig: { ...ed._lastSpikeConfig } }
      : {};
  const created = spawnField.addCluster(
    {
      enemyType: def.id,
      dir: coord.dirTuple,
      boardFrac: coord.boardFrac,
      ...extra,
    },
    obs
  );
  ed._pushUndo(snap);
  ed.lockSelection = true;
  if (ed.chkLiveLock) ed.chkLiveLock.checked = true;
  ed._setSingleSelection(created.id);
  ed.visibleTypes.add(def.id);
  ed.brushType = def.id;
  if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
  if (!def.isObstacle) respawnSingleClusterNow(created);
  ed.refresh();
  hud.showToast(`🌍 DROPPED ${def.icon} ${created.label.toUpperCase()}`, def.color);
});

window.addEventListener(
  'wheel',
  (e) => {
    if (
      e.target?.closest?.(
        '#debug-panel, #curves-floating-panel, #spawn-map-float-panel, .island-inspector, .island-topbar, #tutorial-modal, #menu-overlay, #gameover-overlay'
      )
    ) {
      return;
    }
    if (isLiveEditActive()) {
      const R = getPlanetRadius();
      const board = isBoardMode();
      const minDist = board ? 40 : R * 0.65;
      const maxDist = board ? Math.max(400, getBoardHalfSize() * 5.2) : R * 6.5;
      const factor = Math.exp(e.deltaY * 0.0012);
      liveCam.dist = Math.max(minDist, Math.min(maxDist, liveCam.dist * factor));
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

// ---- Debug Tuning UI (encapsulated in src/debugPanel.js) ----
function respawnSingleClusterNow(cluster) {
  if (!cluster || phase !== 'playing') return;
  const def = spawnField.getClusterById(cluster.id);
  const target = def || cluster;
  const obs = crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null;
  if (
    target.enemyType === 'reef' ||
    target.enemyType === 'spikeWall' ||
    target.enemyType === 'mortarFort'
  ) {
    if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
    spawnField.rebuildClusterSlots(target, obs);
    hud.showToast(`🔄 REFRESHED ${target.label}`, '#38bdf8');
    return;
  }
  for (const s of ships) {
    if (s.alive && s.team === 'yellow' && s.spawnCluster?.id === target.id) {
      s.alive = false;
      s.sinking = true;
      s.sinkTimer = 99;
    }
  }
  for (const bf of monsters.bombFish) {
    if (bf.alive && bf.spawnCluster?.id === target.id) bf.alive = false;
  }
  for (const o of monsters.octopuses) {
    if (o.alive && o.spawnCluster?.id === target.id) o.alive = false;
  }
  for (const e of monsters.electricEels || []) {
    if (e.alive && e.spawnCluster?.id === target.id) e.alive = false;
  }
  for (const ss of monsters.sawSharks || []) {
    if (ss.alive && ss.spawnCluster?.id === target.id) ss.alive = false;
  }
  const spawned = spawnField.spawnClusterImmediate(target, obs, spawnFieldCallbacks, elapsed);
  hud.showToast(
    spawned > 0
      ? `🔄 SPAWNED ${spawned} IN ${target.label}`
      : `🔄 UPDATED ${target.label}`,
    '#4ade80'
  );
}

// Surface-projected 3D Ocean Boundary Ring + subtle fill for the selected Spawn Map cluster
const _ringUpY = new THREE.Vector3(0, 1, 0);
const _ringT1 = new THREE.Vector3();
const _ringT2 = new THREE.Vector3();
const _ringDir = new THREE.Vector3();
const _ringPt = new THREE.Vector3();
const CLUSTER_RING_SEGS = 96;
const CLUSTER_RING_FILL_RINGS = 3;

const clusterRingGroup = new THREE.Group();
clusterRingGroup.visible = false;

const clusterRingOuterMat = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.8,
  side: THREE.DoubleSide,
  depthWrite: false,
  toneMapped: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});
const clusterRingPos = new Float32Array((CLUSTER_RING_SEGS + 1) * 2 * 3);
const clusterRingIdx = [];
for (let i = 0; i < CLUSTER_RING_SEGS; i++) {
  const a = i * 2;
  const b = a + 1;
  const c = a + 2;
  const d = a + 3;
  clusterRingIdx.push(a, b, c, b, d, c);
}
const clusterRingGeo = new THREE.BufferGeometry();
clusterRingGeo.setAttribute('position', new THREE.BufferAttribute(clusterRingPos, 3));
clusterRingGeo.setIndex(clusterRingIdx);
const clusterRingMesh = new THREE.Mesh(clusterRingGeo, clusterRingOuterMat);
clusterRingMesh.frustumCulled = false;
clusterRingMesh.renderOrder = 6;
clusterRingGroup.add(clusterRingMesh);

// Subtle curved surface fill so you can immediately see whether your ship is inside a big cluster
const clusterRingFillMat = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.12,
  side: THREE.DoubleSide,
  depthWrite: false,
  toneMapped: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
});
const fillVertCount = 1 + CLUSTER_RING_FILL_RINGS * (CLUSTER_RING_SEGS + 1);
const clusterRingFillPos = new Float32Array(fillVertCount * 3);
const clusterRingFillIdx = [];
for (let r = 0; r < CLUSTER_RING_FILL_RINGS; r++) {
  const ringBase = 1 + r * (CLUSTER_RING_SEGS + 1);
  if (r === 0) {
    for (let i = 0; i < CLUSTER_RING_SEGS; i++) {
      clusterRingFillIdx.push(0, ringBase + i, ringBase + i + 1);
    }
  } else {
    const prevBase = 1 + (r - 1) * (CLUSTER_RING_SEGS + 1);
    for (let i = 0; i < CLUSTER_RING_SEGS; i++) {
      const a = prevBase + i;
      const b = prevBase + i + 1;
      const c = ringBase + i;
      const d = ringBase + i + 1;
      clusterRingFillIdx.push(a, c, b, b, c, d);
    }
  }
}
const clusterRingFillGeo = new THREE.BufferGeometry();
clusterRingFillGeo.setAttribute('position', new THREE.BufferAttribute(clusterRingFillPos, 3));
clusterRingFillGeo.setIndex(clusterRingFillIdx);
const clusterRingFillMesh = new THREE.Mesh(clusterRingFillGeo, clusterRingFillMat);
clusterRingFillMesh.frustumCulled = false;
clusterRingFillMesh.renderOrder = 5;
clusterRingGroup.add(clusterRingFillMesh);

const clusterRingDotMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.85,
  side: THREE.DoubleSide,
  depthWrite: false,
  toneMapped: false,
});
const clusterRingDotGeo = new THREE.CircleGeometry(1.4, 20);
clusterRingDotGeo.rotateX(-Math.PI / 2);
const clusterRingDot = new THREE.Mesh(clusterRingDotGeo, clusterRingDotMat);
clusterRingDot.renderOrder = 7;
clusterRingGroup.add(clusterRingDot);
scene.add(clusterRingGroup);

let _lastClusterRingKey = '';

function _projectClusterPoint(centerPos, centerUp, t1, t2, ang, dist, board, R, lift, out) {
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);
  if (board) {
    out.set(
      centerPos.x + (t1.x * cosA + t2.x * sinA) * dist,
      lift,
      centerPos.z + (t1.z * cosA + t2.z * sinA) * dist
    );
    return out;
  }
  const theta = dist / Math.max(1, R);
  _ringDir.copy(t1).multiplyScalar(cosA).addScaledVector(t2, sinA);
  out
    .copy(centerUp)
    .multiplyScalar(Math.cos(theta))
    .addScaledVector(_ringDir, Math.sin(theta))
    .normalize()
    .multiplyScalar(R + lift);
  return out;
}

function updateClusterBoundaryRing() {
  if (globeLiveOverlay.root.visible) {
    clusterRingGroup.visible = false;
    return;
  }
  const info = debugPanelController?.getSelectedClusterRing?.();
  if (!info || (phase !== 'playing' && phase !== 'paused')) {
    clusterRingGroup.visible = false;
    return;
  }
  clusterRingGroup.visible = true;
  const board = isBoardMode();
  const R = getPlanetRadius();
  const radius = Math.max(4, info.radius);
  const lift = 0.65;
  const bandHalf = Math.max(0.55, Math.min(1.5, radius * 0.022));

  const ringKey = `${board ? 1 : 0}|${R.toFixed(1)}|${radius.toFixed(1)}|${info.pos.x.toFixed(2)},${info.pos.y.toFixed(2)},${info.pos.z.toFixed(2)}`;
  if (ringKey !== _lastClusterRingKey) {
    _lastClusterRingKey = ringKey;
    if (board) {
      _ringT1.set(1, 0, 0);
      _ringT2.set(0, 0, 1);
      clusterRingDot.position.set(info.pos.x, lift + 0.08, info.pos.z);
      clusterRingDot.quaternion.identity();
    } else {
      arbitraryTangent(info.up, _ringT1);
      _ringT2.crossVectors(info.up, _ringT1).normalize();
      clusterRingDot.position.copy(info.up).multiplyScalar(R + lift + 0.08);
      clusterRingDot.quaternion.setFromUnitVectors(_ringUpY, info.up);
    }

    const rIn = Math.max(1, radius - bandHalf);
    const rOut = radius + bandHalf;
    const pAttr = clusterRingGeo.attributes.position;
    for (let i = 0; i <= CLUSTER_RING_SEGS; i++) {
      const ang = (i / CLUSTER_RING_SEGS) * Math.PI * 2;
      _projectClusterPoint(info.pos, info.up, _ringT1, _ringT2, ang, rIn, board, R, lift, _ringPt);
      pAttr.setXYZ(i * 2, _ringPt.x, _ringPt.y, _ringPt.z);
      _projectClusterPoint(info.pos, info.up, _ringT1, _ringT2, ang, rOut, board, R, lift, _ringPt);
      pAttr.setXYZ(i * 2 + 1, _ringPt.x, _ringPt.y, _ringPt.z);
    }
    pAttr.needsUpdate = true;

    const fAttr = clusterRingFillGeo.attributes.position;
    _projectClusterPoint(info.pos, info.up, _ringT1, _ringT2, 0, 0, board, R, lift - 0.14, _ringPt);
    fAttr.setXYZ(0, _ringPt.x, _ringPt.y, _ringPt.z);
    for (let r = 0; r < CLUSTER_RING_FILL_RINGS; r++) {
      const frac = (r + 1) / CLUSTER_RING_FILL_RINGS;
      const dist = radius * frac;
      const ringBase = 1 + r * (CLUSTER_RING_SEGS + 1);
      for (let i = 0; i <= CLUSTER_RING_SEGS; i++) {
        const ang = (i / CLUSTER_RING_SEGS) * Math.PI * 2;
        _projectClusterPoint(info.pos, info.up, _ringT1, _ringT2, ang, dist, board, R, lift - 0.14, _ringPt);
        fAttr.setXYZ(ringBase + i, _ringPt.x, _ringPt.y, _ringPt.z);
      }
    }
    fAttr.needsUpdate = true;
  }

  const realT = performance.now() * 0.001;
  clusterRingOuterMat.color.set(info.color);
  clusterRingOuterMat.opacity = info.enabled
    ? 0.68 + Math.sin(realT * 4.0) * 0.16
    : 0.28;
  clusterRingFillMat.color.set(info.color);
  clusterRingFillMat.opacity = info.enabled ? 0.11 : 0.04;
  clusterRingDotMat.color.set(info.color);
}

function respawnSpawnFieldNow() {
  const cfg = getModeConfig(mode);
  if (cfg.spawnMap?.enabled && phase === 'playing') {
    for (const s of ships) {
      if (s.alive && s.team === 'yellow' && s.spawnCluster) {
        s.alive = false;
        s.sinking = true;
        s.sinkTimer = 99;
      }
    }
    for (const bf of monsters.bombFish) {
      if (bf.alive && bf.spawnCluster) bf.alive = false;
    }
    for (const o of monsters.octopuses) {
      if (o.alive && o.spawnCluster) o.alive = false;
    }
    for (const e of monsters.electricEels || []) {
      if (e.alive && e.spawnCluster) e.alive = false;
    }
    for (const ss of monsters.sawSharks || []) {
      if (ss.alive && ss.spawnCluster) ss.alive = false;
    }
    spawnField.clearAllEntities();
    if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
    spawnField.rebuildAllSlots(crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
    spawnField._tickAccum = 1.0;
    hud.showToast('⚡ SPAWN CLUSTERS RESPAWNED!', '#38bdf8');
  } else {
    spawnField.rebuildAllSlots(crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
    hud.showToast('🗺️ SPAWN SLOTS REBUILT', '#38bdf8');
  }
}

function spawnDebugEnemyById(enemyId) {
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
  } else if (enemyId === 'electricEel') {
    monsters.spawnElectricEel(findSafeSpawnDir(near, 24, 46));
    hud.showToast('⚡ ELECTRIC EEL SPAWNED!', '#22d3ee');
  } else if (enemyId === 'sawShark') {
    const pack = Math.max(1, Math.round(BASE_SHIP_STATS.sawSharkPackSize ?? 3));
    monsters.spawnSawSharkCluster(findSafeSpawnDir(near, 28, 48), pack);
    hud.showToast(`🦈 SAW SHARK PACK (${pack}) SURFACING!`, '#f97316');
  }
}

debugPanelController = new DebugPanelController({
  getMode: () => mode,
  getPhase: () => phase,
  getWave: () => wave,
  getPlayer: () => player,
  getShips: () => ships,
  getDifficultyStage,
  getSpawnObstacles: () => (crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null),
  spawnField,
  islandField,
  hud,
  environment,
  coverManager,
  monsters,
  itemManager,
  deliveryManager,
  crazyDelivery,
  neonMode,
  wakeWorld,
  findSafeSpawnDir,
  setEnemyCountLive,
  startNewGame,
  renderHarborShop,
  spawnDebugEnemy: spawnDebugEnemyById,
  respawnSpawnFieldNow,
  respawnSingleClusterNow,
  setLiveEditPaused: (paused) => {
    liveEditPaused = Boolean(paused);
  },
  onSpawnMapMutate: () => {
    if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
  },
  onWheelChanceChanged: () => syncRouletteSlicesLive(),
  onSpikeClusterLive: (cluster) => {
    if (crazyDelivery.active) crazyDelivery.updateSpikeClusterLive(cluster);
  },
  onIslandDragMove: (idx, isl) => {
    environment.updateIslandPose?.(idx, isl);
    if (crazyDelivery.active) crazyDelivery.resyncBeaconPose(idx);
  },
  onIslandsChanged: (kind) => {
    if (kind === 'live') {
      environment.rebuildCrazyIslands?.(CRAZY_ISLANDS);
      if (crazyDelivery.active) {
        for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
          crazyDelivery.resyncBeaconPose(i);
        }
      }
      return;
    }
    if (kind === 'structural' || kind === 'meta') {
      environment.rebuildCrazyIslands?.(CRAZY_ISLANDS);
    }
    if (crazyDelivery.active) {
      crazyDelivery.onIslandsChanged(player?.position || null);
    }
    spawnField.rebuildAllSlots(crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
    debugPanelController?.refreshSpawnMap();
  },
  onCoralPaintChange: (active) => {
    if (!active) {
      coralStrokeState = null;
      globeLiveOverlay.clearPreview();
      renderer.domElement.style.cursor = 'default';
    }
  },
  onMovePlayerToIsland: (isl, idx) => {
    if (!player || !player.alive || !isl) return;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const pose = crazyDelivery.getHarborPose(idx);
    const dirOut = board
      ? new THREE.Vector3(Math.sin(isl.pierAngle ?? 0), 0, Math.cos(isl.pierAngle ?? 0))
      : pose.up.clone().sub(isl.dir.clone().multiplyScalar(pose.up.dot(isl.dir))).normalize();
    const extraOut = 9.0;
    if (board) {
      const half = getBoardHalfSize() - 10;
      player.position.set(
        Math.max(-half, Math.min(half, pose.pos.x + dirOut.x * extraOut)),
        0,
        Math.max(-half, Math.min(half, pose.pos.z + dirOut.z * extraOut))
      );
      player.up.set(0, 1, 0);
      player.forward.copy(dirOut).negate();
      _lookTarget.set(player.position.x * 0.34, -1.2, player.position.z * 0.34);
    } else {
      const theta = extraOut / R;
      player.up.copy(pose.up).multiplyScalar(Math.cos(theta)).addScaledVector(dirOut, Math.sin(theta)).normalize();
      player.position.copy(player.up).multiplyScalar(R);
      player.forward.copy(dirOut).negate();
      player.forward.addScaledVector(player.up, -player.forward.dot(player.up));
      if (player.forward.lengthSq() < 1e-4) player.forward.copy(arbitraryTangent(player.up));
      else player.forward.normalize();
      camUp.copy(player.up);
      camRefFwd.copy(player.forward);
      _lookTarget.copy(camUp).multiplyScalar(R);
    }
    player.speed = 0;
    setSurfaceQuaternion(player.up, player.forward, player.surfaceQuat);
    player.mesh.position.copy(player.position);
    player.mesh.quaternion.copy(player.surfaceQuat);
    player.wakeRibbon?.clear?.();
    if (isLiveEditActive()) {
      if (board) {
        liveCam.target.set(
          (isl.boardFrac?.[0] || 0) * getBoardHalfSize(),
          0,
          (isl.boardFrac?.[1] || 0) * getBoardHalfSize()
        );
        liveCam.dist = Math.min(liveCam.dist, 120);
      } else {
        liveCam.target.set(0, 0, 0);
        const n = isl.dir.clone().normalize();
        liveCam.yaw = Math.atan2(n.x, n.z);
        liveCam.pitch = Math.max(-1.46, Math.min(1.46, Math.asin(Math.max(-1, Math.min(1, n.y)))));
        liveCam.dist = Math.max(R * 1.18, Math.min(liveCam.dist, R * 1.65));
      }
    }
  },
  onMovePlayerToCluster: (cluster) => {
    if (!player || !player.alive || !cluster) return;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const target = spawnField.getClusterWorldCenter(cluster, new THREE.Vector3());

    // Nudge slightly clear if center sits inside an island or solid obstacle
    const nudged = target.clone();
    const pushClear = (cx, cz, cy, minClear) => {
      if (board) {
        const dx = nudged.x - cx;
        const dz = nudged.z - cz;
        const d = Math.hypot(dx, dz);
        if (d < minClear) {
          const nx = d > 0.01 ? dx / d : 0;
          const nz = d > 0.01 ? dz / d : 1;
          nudged.x = cx + nx * minClear;
          nudged.z = cz + nz * minClear;
        }
      } else {
        const cVec = new THREE.Vector3(cx, cy, cz).normalize();
        const curU = nudged.clone().normalize();
        const d = worldSurfaceDistance(nudged, cVec.clone().multiplyScalar(R));
        if (d < minClear) {
          let tan = curU.clone().addScaledVector(cVec, -curU.dot(cVec));
          if (tan.lengthSq() < 1e-5) tan = arbitraryTangent(cVec);
          else tan.normalize();
          const theta = minClear / R;
          nudged.copy(cVec).multiplyScalar(Math.cos(theta)).addScaledVector(tan, Math.sin(theta)).multiplyScalar(R);
        }
      }
    };

    const islands = getModeIslands(mode) || ISLANDS;
    for (const isl of islands) {
      const ip = board
        ? new THREE.Vector3((isl.boardFrac?.[0] || 0) * getBoardHalfSize(), 0, (isl.boardFrac?.[1] || 0) * getBoardHalfSize())
        : isl.dir.clone().multiplyScalar(R);
      pushClear(ip.x, ip.z, ip.y, (isl.radius || 12) + player.radius + 5);
    }
    if (crazyDelivery.active) {
      for (const r of crazyDelivery.reefs || []) pushClear(r.position.x, r.position.z, r.position.y, r.radius + player.radius + 4);
      for (const f of crazyDelivery.mortarForts || []) if (f.alive) pushClear(f.position.x, f.position.z, f.position.y, f.radius + player.radius + 5);
      for (const v of crazyDelivery.volcanoes || []) pushClear(v.position.x, v.position.z, v.position.y, v.radius + player.radius + 6);
      for (const w of crazyDelivery.spikeWalls || []) pushClear(w.position.x, w.position.z, w.position.y, (w.halfLength || 9) + player.radius + 5);
    }

    if (board) {
      const half = getBoardHalfSize() - 12;
      player.position.set(
        Math.max(-half, Math.min(half, nudged.x)),
        0,
        Math.max(-half, Math.min(half, nudged.z))
      );
      player.up.set(0, 1, 0);
      const ws = BASE_SHIP_STATS.worldScale || 1.0;
      const followWeight = cameraZoom < 0.85 ? 0.68 : cameraZoom > 1.25 ? 0.12 : 0.34;
      _lookTarget.set(player.position.x * followWeight, -1.2, player.position.z * followWeight);
    } else {
      player.up.copy(nudged).normalize();
      player.position.copy(player.up).multiplyScalar(R);
      player.forward.addScaledVector(player.up, -player.forward.dot(player.up));
      if (player.forward.lengthSq() < 1e-4) player.forward.copy(arbitraryTangent(player.up));
      else player.forward.normalize();
      camUp.copy(player.up);
      camRefFwd.copy(player.forward);
      _lookTarget.copy(camUp).multiplyScalar(R);
    }

    player.speed = 0;
    setSurfaceQuaternion(player.up, player.forward, player.surfaceQuat);
    player.mesh.position.copy(player.position);
    player.mesh.quaternion.copy(player.surfaceQuat);
    player.wakeRibbon?.clear?.();

    // Reposition any towed cargo neatly behind the ship
    const train = crazyDelivery.active && crazyDelivery.train?.length > 0
      ? crazyDelivery.train
      : deliveryManager.active && deliveryManager.train?.length > 0
        ? deliveryManager.train
        : null;
    if (train) {
      const back = player.forward.clone().negate();
      train.forEach((seg, idx) => {
        const dist = (idx + 1) * 5.2;
        if (board) {
          seg.position.set(player.position.x + back.x * dist, 0, player.position.z + back.z * dist);
          seg.up.set(0, 1, 0);
        } else {
          const theta = dist / R;
          seg.up.copy(player.up).multiplyScalar(Math.cos(theta)).addScaledVector(back, Math.sin(theta)).normalize();
          seg.position.copy(seg.up).multiplyScalar(R);
        }
        seg.forward.copy(player.forward);
        if (seg.vel) seg.vel.set(0, 0, 0);
      });
    }

    hud.showToast(`⛵ MOVED TO ${cluster.label.toUpperCase()}`, '#38bdf8');
  },
  onTopologyChangedLive: (useBoard) => {
    camera.fov = useBoard ? 26 : 32;
    camera.updateProjectionMatrix();
    if (player) {
      if (useBoard) {
        player.position.set(0, 0, 12);
        player.up.set(0, 1, 0);
        player.forward.set(0, 0, -1);
      } else {
        player.up.set(0, 1, 0);
        player.position.copy(player.up).multiplyScalar(getPlanetRadius());
        player.forward.set(0, 0, -1);
      }
      camUp.set(0, 1, 0);
      camRefFwd.set(0, 0, -1);
      if (crazyDelivery.active) crazyDelivery.resyncTopology(player.position);
    }
  },
});

// Sync shared settings from saved_settings.json so Chrome, Edge & Antigravity share identical Debug & Spawn Map state
hydrateSharedStorageFromServer().then((updated) => {
  if (!updated) return;
  if (islandField.loadFromStorage()) {
    environment.rebuildCrazyIslands?.(CRAZY_ISLANDS);
    if (crazyDelivery.active) crazyDelivery.onIslandsChanged(player?.position || null);
  }
  applyModeTopology();
  spawnField.loadFromStorage();
  if (crazyDelivery.active) crazyDelivery.syncFieldObstacles();
  environment.syncWaterUniforms();
  if (player && player.setShipType) {
    player.setShipType(BASE_SHIP_STATS.playerShipType || 'broadside');
  }
  debugPanelController?.syncInputs();
  debugPanelController?.refreshSpawnMap();
});

// ---- Main Loop ----
let lastTime = performance.now();
let elapsed = 0;

function updatePlayerControls(dt) {
  if (!player || !player.alive) return;

  if (isCoralBrushActive() && !keys.has('KeyW') && !keys.has('ArrowUp') && !keys.has('Space')) {
    player.throttle = 0;
    player.speed *= Math.max(0, 1 - dt * 5.0);
  } else if (keys.has('KeyS') || keys.has('ArrowDown')) {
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
  for (const side of ['port', 'starboard', 'bow']) {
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
      else if (side === 'starboard') player.starboardAimPower = c.value;
      else player.bowAimPower = c.value;
    }
  }

  // Recompute live mouse aim every frame so trajectory tracks the cursor as the ship sails & turns!
  if (mouseAim.active) {
    const aim = getAimForClientPoint(mouseAim.clientX, mouseAim.clientY);
    if (player.isBowCannonShip?.() && mouseAim.side === 'bow') {
      mouseAim.cancel = aim.cancel;
    } else {
      applyMouseAim(aim);
      if (aim.side === 'port') player.portAimPower = aim.power;
      else player.starboardAimPower = aim.power;
    }
  }

  const isBow = Boolean(player.isBowCannonShip?.());
  player.aimState.port = !isBow && Boolean(chargeState.port.active || (mouseAim.active && mouseAim.side === 'port'));
  player.aimState.starboard = !isBow && Boolean(
    chargeState.starboard.active || (mouseAim.active && mouseAim.side === 'starboard')
  );
  player.aimState.bow = isBow && Boolean(chargeState.bow.active || (mouseAim.active && mouseAim.side === 'bow'));
  player.aimState.cancel = Boolean(mouseAim.active && mouseAim.cancel);
}

let hitStopTimer = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!combat.onHitStop) {
    combat.onHitStop = (sec) => {
      hitStopTimer = Math.max(hitStopTimer, sec);
    };
  }
  const dt = hitStopTimer > 0 ? rawDt * 0.08 : rawDt;
  if (hitStopTimer > 0) hitStopTimer = Math.max(0, hitStopTimer - rawDt);

  const board = isBoardMode();
  const R = getPlanetRadius();

  if (phase !== 'paused' && !liveEditPaused) {
    elapsed += dt;
    environment.update(
      elapsed,
      dt,
      phase === 'playing' && player
        ? (board ? player.position : camUp)
        : new THREE.Vector3(0, 1, 0),
      camera
    );

    if (phase === 'playing' && deliveryManager.shopOpen) {
      deliveryManager.updatePausedEffects(dt, elapsed, player);
    } else if (phase === 'playing' && (roulette.active || neonMode.draftOpen || crazyDelivery.tallyActive)) {
      if (roulette.active) updateGemGaugeAndRoulette(dt);
      if (crazyDelivery.tallyActive) crazyDelivery.updateFireworks(dt);
    } else {
      if (phase === 'playing') {
        if (tutorialRecorder?.active) {
          tutorialRecorder.update(dt);
        } else {
          updatePlayerControls(dt);
        }
      }

      coverManager.update(dt, elapsed, combat, findSafeSpawnDir, player ? player.position : null);

      const modeCfg = getModeConfig(mode);
      const activeIslands = getModeIslands(mode);
      const curveMods = getActiveCurveModifiers();
      const crazyTarget =
        mode === 'crazy' && crazyDelivery.active && player
          ? crazyDelivery.getActiveTargetInfo(player.position)?.pos || null
          : null;
      const aiModeCtx = {
        mode,
        shipBehavior: modeCfg.enemyBehavior.ship,
        islands: activeIslands,
        objectivePos: crazyTarget,
        interceptAnchorPos: mode === 'uber' && deliveryManager.active ? deliveryManager.harborPos : null,
        interceptActive: mode === 'uber' && deliveryManager.active && deliveryManager.train.length > 0,
      };
      for (const ship of ships) {
        if (!ship.isPlayer) {
          updateShipAI(ship, dt, ships, itemManager.items, combat, coverManager, aiModeCtx);
        }
        ship.update(dt, elapsed, ships);
      }

      coverManager.resolveShipCollisions(ships, dt);
      crazyDelivery.resolveShipCollisions(ships);

      for (let i = ships.length - 1; i >= 0; i--) {
        if (ships[i].sinking && ships[i].sinkTimer > 3.2) {
          releaseEnemyShip(ships[i]);
          ships.splice(i, 1);
        }
      }

      combat.update(dt, ships, monsters);
      const monsterSpawnFinder =
        mode === 'crazy' && crazyDelivery.active && player
          ? (ref, minD, maxD) => crazyDelivery.findCorridorSpawnPoint(player, minD, maxD)
          : findSafeSpawnDir;
      monsters.update(dt, elapsed, {
        player,
        ships,
        combat,
        findSafeSpawnPoint: monsterSpawnFinder,
        isPlaying: phase === 'playing',
        spawnScale: (modeCfg.enemyBehavior.monster.ambientScale ?? 1.0) * curveMods.spawnRateMult,
        timingScale: curveMods.timingMult,
        stage: getDifficultyStage(),
        useSpawnField: Boolean(modeCfg.spawnMap?.enabled || mode === 'neon' || mode === 'wake'),
      });
      itemManager.update(dt, elapsed, ships);
      deliveryManager.update(dt, elapsed, player, ships, findSafeSpawnDir, phase === 'playing', camera);
      crazyDelivery.update(dt, elapsed, player, ships);
      if (mode === 'neon' && neonMode.active && phase === 'playing') {
        neonMode.update(dt, elapsed, player, ships, monsters);
      }
      if (mode === 'wake' && wakeWorld.active && phase === 'playing') {
        wakeWorld.update(dt, elapsed, player, ships, monsters);
      }
      if (modeCfg.monsterLoot?.enabled && modeCfg.monsterLoot?.spikeWallGems && crazyDelivery.active) {
        itemManager.syncSpikeWallGems(crazyDelivery.obstacles.spikeWalls);
      }
      // Finish warming remaining ship/monster pools gently (1 entity every ~0.25s) if menu exited early
      if (phase === 'playing' && (_shipPrewarmQueue.length > 0 || monsters._prewarmQueue?.length > 0)) {
        _playPrewarmAccum += dt;
        if (_playPrewarmAccum >= 0.25) {
          _playPrewarmAccum = 0;
          if (!stepEnemyShipPrewarm()) monsters.stepPrewarm();
        }
      }
      if (modeCfg.monsterLoot?.enabled && phase === 'playing') {
        itemManager.syncMonsterJewelry(monsters);
      }
      if (phase === 'playing') {
        updateGemGaugeAndRoulette(dt);
      }
      if (modeCfg.spawnMap?.enabled && phase === 'playing' && player?.alive) {
        const curDiff = curveMods.difficultyMult;
        if (Math.abs(curDiff - spawnField.difficultyMult) > 0.01) {
          spawnField.setDifficultyMult(curDiff, crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null);
          debugPanelController?.refreshSpawnMap();
        }
        spawnField.update(dt, elapsed, {
          player,
          targetPos: crazyTarget,
          ships,
          monsters,
          spawnCallbacks: spawnFieldCallbacks,
          obstacles: crazyDelivery.active ? crazyDelivery.getSpawnObstacles() : null,
        });
      }
      if (Math.floor(elapsed * 4) !== Math.floor((elapsed - dt) * 4)) {
        debugPanelController?.drawLiveMapIfOpen();
      }

      if (phase === 'playing' && modeCfg.gameplay.waveAutoSpawn) {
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

    if (phase === 'playing') {
      const modeCfg = getModeConfig(mode);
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
        bonusScore,
        showBonusPoints: Boolean(modeCfg.monsterLoot?.enabled && mode !== 'crazy'),
        showGemGauge: Boolean(modeCfg.monsterLoot?.gemGauge),
        gemGauge,
        gemDecaying: gemGraceTimer <= 0 && gemGauge > 0 && !roulette.active,
        gemFlashSeq,
        roulette: roulette.active ? roulette : null,
        dt,
        wave,
        charge: hudCharge,
        radarNorth,
        monsters,
        cover: coverManager,
        delivery: deliveryManager,
        crazyDelivery,
        neonMode: mode === 'neon' ? neonMode : null,
        wakeWorld: mode === 'wake' ? wakeWorld : null,
        spawnField: modeCfg.spawnMap?.enabled ? spawnField : null,
        obstacles: crazyDelivery.active ? crazyDelivery.obstacles : null,
        islands: getModeIslands(mode),
        camera,
      });
    } else if (phase === 'menu') {
      // Gently warm 1 pooled ship/monster per menu frame, then pre-compile all GPU shaders once!
      if (!stepEnemyShipPrewarm() && !monsters.stepPrewarm()) {
        precompileAllShadersOnce();
      }
      const yellows = ships.filter((s) => s.alive && s.team === 'yellow').length;
      const blues = ships.filter((s) => s.alive && s.team === 'blue').length;
      const wantYellows = board ? 4 : 6;
      const wantBlues = board ? 2 : 3;
      if (yellows < wantYellows || blues < wantBlues) {
        const pt = findSafeSpawnDir();
        const isYellow = yellows < wantYellows;
        ships.push(
          isYellow
            ? acquireEnemyShip({
                id: nextShipId++,
                team: 'yellow',
                isPlayer: false,
                bomberMode: mode === 'bomber',
                pos: pt,
                dir: pt,
              })
            : new Ship(scene, {
                id: nextShipId++,
                team: 'blue',
                isPlayer: false,
                bomberMode: mode === 'bomber',
                pos: pt,
                dir: pt,
              })
        );
      }
    }
  }

  const liveOn = isLiveEditActive();
  globeLiveOverlay.update(liveOn, {
    camera,
    spawnField,
    islandField,
    editor: debugPanelController?.spawnMapEditor,
  });
  updateClusterBoundaryRing(elapsed);
  if (liveEditPaused && phase === 'playing') {
    debugPanelController?.drawLiveMapIfOpen();
  }

  if (liveOn && !liveCam.active) {
    liveCam.active = true;
    initLiveCamFromCurrent();
  } else if (!liveOn && liveCam.active) {
    liveCam.active = false;
    liveCam.dragMode = null;
    liveCam.dragItem = null;
  }

  // Ensure far clip never hides the far side of the globe when zoomed way out in Live Edit
  const neededFar = liveOn ? Math.max(3000, getPlanetRadius() * 14) : 2600;
  if (Math.abs(camera.far - neededFar) > 200) {
    camera.far = neededFar;
    camera.updateProjectionMatrix();
  }

  // ---- Dual Camera Framing: Free Live Edit Globe/Board vs Gameplay Camera ----
  if (liveOn) {
    const cp = Math.cos(liveCam.pitch);
    const sp = Math.sin(liveCam.pitch);
    const ox = Math.sin(liveCam.yaw) * cp * liveCam.dist;
    const oy = sp * liveCam.dist;
    const oz = Math.cos(liveCam.yaw) * cp * liveCam.dist;
    camera.up.set(0, 1, 0);
    camera.position.set(
      liveCam.target.x + ox,
      liveCam.target.y + oy,
      liveCam.target.z + oz
    );
    camera.lookAt(liveCam.target);
    _focusPoint.copy(liveCam.target);
  } else if (board) {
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

  // Subtle dynamic FOV pull-out while boosting for tactile speed sensation
  const baseFov = board ? 26 : 32;
  const targetFov = phase === 'playing' && player?.alive && player.isBoosting ? baseFov + 3.2 : baseFov;
  if (Math.abs(camera.fov - targetFov) > 0.02) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6.5);
    camera.updateProjectionMatrix();
  }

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
            releaseEnemyShip(ships[i]);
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
