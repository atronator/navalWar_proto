import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  surfaceDistance,
  tangentDirection,
  worldSurfaceDistance,
  worldTangentDirection,
  setSurfaceQuaternion,
  arbitraryTangent,
  advanceWorldPose,
  deflectForwardFromNormal,
  rotateAroundUp,
  projectLocalToSphere,
} from './planet.js';
import { toonMat, glowMat, addInkEdges, getWoodPlankTexture, getSailClothTexture } from './toon.js';
import { getSoftGlowTexture } from './environment.js';
import {
  WakeRibbon,
  createDriftWaveCrest,
  getBubbleTexture,
  getSprayTexture,
} from './wakeVfx.js';
import { sound } from './audio.js';

// Shared geometries/materials for wake foam, contact shadow & cannon barrels
const CANNON_BARREL_GEO = new THREE.CylinderGeometry(0.22, 0.3, 1.55, 8);
CANNON_BARREL_GEO.rotateZ(Math.PI / 2);
const CANNON_MUZZLE_GEO = new THREE.CylinderGeometry(0.27, 0.25, 0.22, 8);
CANNON_MUZZLE_GEO.rotateZ(Math.PI / 2);
const CANNON_MAT = toonMat(0x283336, { surface: 'metal' });
const CANNON_BRASS_MAT = toonMat(0xe8b948, { surface: 'metal' });
const GUNPORT_GEO = new THREE.BoxGeometry(0.22, 0.54, 0.6);
const GUNPORT_MAT = new THREE.MeshBasicMaterial({ color: 0x1a2224 });

const WAKE_GEO = new THREE.RingGeometry(0.55, 0.92, 16);
WAKE_GEO.rotateX(-Math.PI / 2);
const SPLASH_PLUME_GEO = new THREE.DodecahedronGeometry(0.95, 0);
const SPLASH_DROP_GEO = new THREE.DodecahedronGeometry(0.24, 0);
const SPLASH_BASE_GEO = new THREE.PlaneGeometry(3.2, 4.4);
SPLASH_BASE_GEO.rotateX(-Math.PI / 2);

let sharedShipGeos = null;
function getSharedShipGeos() {
  if (sharedShipGeos) return sharedShipGeos;

  // Sculpted curved wooden galleon hull built ONCE and shared across all ships!
  // Shape Y maps to -Z after rotateX(-PI/2), so bow is at shape Y = -4.65 -> world +Z!
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.98, 2.65);
  hullShape.quadraticCurveTo(0, 2.92, 0.98, 2.65);
  hullShape.bezierCurveTo(1.28, 1.6, 1.32, -0.9, 1.16, -2.25);
  hullShape.quadraticCurveTo(0.88, -3.65, 0, -4.65);
  hullShape.quadraticCurveTo(-0.88, -3.65, -1.16, -2.25);
  hullShape.bezierCurveTo(-1.32, -0.9, -1.28, 1.6, -0.98, 2.65);
  const hull = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.02,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 2,
    curveSegments: 10,
  });
  hull.rotateX(-Math.PI / 2);

  const bowWing = new THREE.PlaneGeometry(0.45, 3.2);
  bowWing.rotateX(-Math.PI / 2);

  const makeSailGeo = (w, h) => {
    const g = new THREE.PlaneGeometry(w, h, 8, 6);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i) / (w * 0.5);
      const ny = pos.getY(i) / (h * 0.5);
      pos.setZ(i, Math.cos(nx * 1.1) * Math.cos(ny * 1.2) * 0.72);
    }
    g.computeVertexNormals();
    return g;
  };

  const jib = new THREE.BufferGeometry();
  jib.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 5.2, 0.55, 0.14, 2.7, 2.55, 0, 1.95, 5.15]), 3)
  );
  jib.computeVertexNormals();

  const rigPts = [
    new THREE.Vector3(0, 6.2, 0.45), new THREE.Vector3(0, 1.9, 5.5),
    new THREE.Vector3(0, 6.0, 0.45), new THREE.Vector3(0, 5.1, -1.4),
    new THREE.Vector3(0, 5.1, -1.4), new THREE.Vector3(0, 1.9, -2.7),
    new THREE.Vector3(0, 5.3, 0.45), new THREE.Vector3(1.15, 1.2, 0.35),
    new THREE.Vector3(0, 5.3, 0.45), new THREE.Vector3(-1.15, 1.2, 0.35),
    new THREE.Vector3(0, 4.3, -1.4), new THREE.Vector3(1.1, 1.5, -1.5),
    new THREE.Vector3(0, 4.3, -1.4), new THREE.Vector3(-1.1, 1.5, -1.5),
  ];

  const playerRing = new THREE.RingGeometry(3.45, 3.85, 32);
  playerRing.rotateX(-Math.PI / 2);

  sharedShipGeos = {
    hull,
    shadowPlane: new THREE.PlaneGeometry(4.4, 8.6),
    bowWing,
    strake: new THREE.BoxGeometry(2.58, 0.22, 4.85),
    deck: new THREE.BoxGeometry(2.02, 0.16, 4.95),
    sternArch: new THREE.TorusGeometry(0.95, 0.08, 6, 12, Math.PI),
    stern: new THREE.BoxGeometry(2.2, 0.9, 1.85),
    cabinWin: new THREE.BoxGeometry(0.32, 0.28, 0.08),
    helmWheel: new THREE.TorusGeometry(0.28, 0.045, 6, 10),
    deckBarrel: new THREE.CylinderGeometry(0.22, 0.24, 0.42, 7),
    bowCheek: new THREE.BoxGeometry(0.46, 0.72, 2.3),
    figurehead: new THREE.OctahedronGeometry(0.28, 0),
    lanternBox: new THREE.BoxGeometry(0.24, 0.34, 0.24),
    rail: new THREE.BoxGeometry(0.14, 0.24, 5.3),
    bowsprit: new THREE.CylinderGeometry(0.08, 0.15, 2.9, 6),
    crowsNest: new THREE.CylinderGeometry(0.42, 0.32, 0.44, 7),
    masts: [
      new THREE.CylinderGeometry(0.1, 0.15, 5.7, 7),
      new THREE.CylinderGeometry(0.1, 0.15, 4.4, 7),
    ],
    yards: [
      new THREE.CylinderGeometry(0.06, 0.06, 3.15 + 0.55, 6),
      new THREE.CylinderGeometry(0.06, 0.06, 2.35 + 0.55, 6),
    ],
    sails: [makeSailGeo(3.15, 2.85), makeSailGeo(2.35, 2.1)],
    jib,
    rigging: new THREE.BufferGeometry().setFromPoints(rigPts),
    playerRing,
  };
  for (const g of Object.values(sharedShipGeos)) {
    if (Array.isArray(g)) {
      for (const sub of g) sub.userData.sharedGeo = true;
    } else if (g?.userData) {
      g.userData.sharedGeo = true;
    }
  }
  return sharedShipGeos;
}

let sharedSplashWashTex = null;
function getSplashWashTexture() {
  if (sharedSplashWashTex) return sharedSplashWashTex;
  const w = 512;
  const h = 768;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Soft translucent aqua wash underneath the wave crest (no hard edges or donut hole!)
  const baseGrad = ctx.createRadialGradient(w * 0.52, h * 0.5, 16, w * 0.52, h * 0.5, w * 0.48);
  baseGrad.addColorStop(0, 'rgba(218, 252, 255, 0.58)');
  baseGrad.addColorStop(0.45, 'rgba(130, 232, 248, 0.32)');
  baseGrad.addColorStop(0.8, 'rgba(85, 200, 228, 0.08)');
  baseGrad.addColorStop(1, 'rgba(85, 200, 228, 0.0)');
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(0.95, 1.48);
  ctx.translate(-w * 0.5, -h * 0.5);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Organic lacy foam wisps & frothy bubbles streaking along the wave foot
  const seed = [
    { x: 0.46, y: 0.24, r: 0.12, a: 0.62 },
    { x: 0.56, y: 0.36, r: 0.15, a: 0.72 },
    { x: 0.42, y: 0.48, r: 0.16, a: 0.66 },
    { x: 0.58, y: 0.58, r: 0.14, a: 0.7 },
    { x: 0.48, y: 0.7, r: 0.13, a: 0.58 },
    { x: 0.54, y: 0.8, r: 0.09, a: 0.45 },
    { x: 0.35, y: 0.38, r: 0.08, a: 0.42 },
    { x: 0.66, y: 0.45, r: 0.09, a: 0.45 },
    { x: 0.36, y: 0.62, r: 0.07, a: 0.38 },
    { x: 0.64, y: 0.69, r: 0.08, a: 0.35 },
  ];
  for (const p of seed) {
    const cx = p.x * w;
    const cy = p.y * h;
    const rr = p.r * w;
    const g = ctx.createRadialGradient(cx, cy, rr * 0.1, cx, cy, rr);
    g.addColorStop(0, `rgba(255, 255, 255, ${p.a})`);
    g.addColorStop(0.55, `rgba(225, 250, 255, ${p.a * 0.5})`);
    g.addColorStop(1, 'rgba(180, 240, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.fill();
  }

  sharedSplashWashTex = new THREE.CanvasTexture(c);
  sharedSplashWashTex.generateMipmaps = true;
  sharedSplashWashTex.minFilter = THREE.LinearMipmapLinearFilter;
  sharedSplashWashTex.magFilter = THREE.LinearFilter;
  sharedSplashWashTex.needsUpdate = true;
  return sharedSplashWashTex;
}

const RIGGING_MAT = new THREE.LineBasicMaterial({
  color: 0x3b2c20,
  transparent: true,
  opacity: 0.72,
});

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpTan = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tiltQuat = new THREE.Quaternion();
const _tiltEuler = new THREE.Euler();

let sharedContactShadowTex = null;
function getContactShadowTexture() {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 64, 6, 32, 64, 30);
  g.addColorStop(0, 'rgba(10, 32, 48, 0.55)');
  g.addColorStop(0.65, 'rgba(10, 32, 48, 0.25)');
  g.addColorStop(1, 'rgba(10, 32, 48, 0.0)');
  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.restore();
  sharedContactShadowTex = new THREE.CanvasTexture(c);
  return sharedContactShadowTex;
}

export class Ship {
  constructor(scene, options) {
    this.scene = scene;
    this.id = options.id;
    this.team = options.team; // 'blue' | 'yellow'
    this.isPlayer = Boolean(options.isPlayer);
    this.bomberMode = Boolean(options.bomberMode);
    this.shipType = options.shipType || (this.isPlayer ? BASE_SHIP_STATS.playerShipType : 'broadside') || 'broadside';

    // Surface pose: supports both Isometric Board `(x, 0, z)` and Spherical Planet `dir * R`
    if (isBoardMode()) {
      this.up = new THREE.Vector3(0, 1, 0);
      const p = options.pos || options.dir || new THREE.Vector3(0, 0, 0);
      this.position = new THREE.Vector3(p.x, 0, p.z);
      if (options.forward) {
        this.forward = new THREE.Vector3(options.forward.x, 0, options.forward.z);
        if (this.forward.lengthSq() < 1e-4) this.forward.set(0, 0, -1);
        else this.forward.normalize();
      } else {
        const a = Math.random() * Math.PI * 2;
        this.forward = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      }
    } else {
      this.up = options.dir ? options.dir.clone().normalize() : new THREE.Vector3(0, 1, 0);
      if (options.forward) {
        this.forward = options.forward.clone();
        this.forward.addScaledVector(this.up, -this.forward.dot(this.up));
        if (this.forward.lengthSq() < 1e-4) arbitraryTangent(this.up, this.forward);
        else this.forward.normalize();
      } else {
        this.forward = arbitraryTangent(this.up);
      }
      const R = getPlanetRadius();
      this.position = this.up.clone().multiplyScalar(R);
    }

    this.lastBoardHalf = getBoardHalfSize();
    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    this.speed = 0;
    this.throttle = this.isPlayer ? 0.5 : 0.75;
    this.turnInput = 0;
    this.heelAngle = 0;
    this.isIronclad = Boolean(options.isIronclad);
    this.radius = this.isIronclad ? 3.8 : this.team === 'yellow' ? 2.86 : 2.6;

    const ironMinRaw = Math.max(1, Math.round(BASE_SHIP_STATS.ironcladCannonMin ?? 4));
    const ironMaxRaw = Math.max(1, Math.round(BASE_SHIP_STATS.ironcladCannonMax ?? 6));
    const ironMin = Math.min(ironMinRaw, ironMaxRaw);
    const ironMax = Math.max(ironMinRaw, ironMaxRaw);
    const ironCannons = ironMin + Math.floor(Math.random() * (ironMax - ironMin + 1));

    // Upgrade levels (Bomber mode uses 1-unit Fire Up, Extra Active Cannon, and Time Bomb)
    this.levels = {
      shipSpeed: 1,
      fireRate: 1,
      ballSpeed: 1,
      cannonCount: this.bomberMode ? 1 : this.isIronclad ? ironCannons : BASE_SHIP_STATS.cannonCount,
      blastRadius: 1,
      cannonRange: 1,
      damage: 1,
      maxHp: 1,
      splashShield: 1,
      bomberFire: 1,
      bomberCount: 1,
      timeBomb: 0,
    };

    this.hasTimeBomb = false;
    this.activeBombs = 0;
    this.boostGauge = this.isPlayer ? 0.5 : 0; // 0.0 - 1.0 (starts at 50% for player)
    this.boostInput = false;
    this.isBoosting = false;
    this.cargoSpeedMult = 1.0;
    this.difficultySpeedMult = options.difficultySpeedMult ?? 1.0;
    this.difficultyFireRateMult = options.difficultyFireRateMult ?? 1.0;
    this.clusterDamageMult = options.damageMult ?? 1.0;
    this.homePos = options.homePos ? options.homePos.clone() : null;
    this.clusterRadius = options.clusterRadius ?? 50;
    this.leashRadius = options.leashRadius ?? 0;
    this.aggroRange = options.aggroRange ?? 0;
    this.leashState = 'engaged'; // 'engaged' | 'returning'
    this.leashReturnTimer = 0;

    // Optional Neon Mode runtime modifiers (neutral in all other modes)
    this.neonSpeedMult = 1.0;
    this.neonReloadMult = 1.0;
    this.neonDamageMult = 1.0;
    this.neonInfiniteBoost = false;
    this.neonBoostRechargeRate = 0;
    this.neonOverdriveActive = false;
    this.onDriftSplash = null;
    this.onTakeDamage = null;

    this.baseMaxHp = options.maxHp || BASE_SHIP_STATS.maxHp;
    this.maxHp = this.baseMaxHp;
    this.hp = this.maxHp;
    this.alive = true;
    this.sinking = false;
    this.sinkTimer = 0;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.electricStunTimer = 0;
    this._shockArcTimer = 0;
    this.invulnTimer = 0;
    this.godShieldTimer = 0;
    this.magnetTimer = 0;
    this.tailwindTimer = 0;

    this.portCooldown = 0;
    this.starboardCooldown = 0;
    this.bowCooldown = 0;
    this.portAimPower = 1.0;
    this.starboardAimPower = 1.0;
    this.bowAimPower = 0.08;
    this.bowChargeRing = null;
    this.bowChargeMat = null;
    this.hoveredSide = null;
    this.aimState = {
      port: false,
      starboard: false,
      bow: false,
      cancel: false,
    };

    this.wakeTimer = 0;
    this.wakes = [];
    this.damageSmokeTimer = 0;
    this.damageSmoke = [];
    this.splashTimer = 0;
    this.turnAccumDeg = 0;
    this.turnAccumDir = 0;
    this.splashBurstElapsed = 0;
    this.splashCooldownTimer = 0;
    this.splashShields = [];
    this.splashDrops = [];

    this.ai = {
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      retargetTimer: Math.random() * 1.5,
      targetId: null,
      wanderSpin: (Math.random() - 0.5) * 0.4,
    };

    this.mesh = this._buildShipMesh();
    this.wakeRibbon = new WakeRibbon(scene, this.isPlayer, this.mesh);
    this.flashMaterials = [];
    this.mesh.traverse((obj) => {
      if (obj.isMesh && obj.material && obj.material.emissive && !this.flashMaterials.includes(obj.material)) {
        this.flashMaterials.push(obj.material);
      }
    });
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.surfaceQuat);
    scene.add(this.mesh);

    this.aimGuides = null;
    if (this.isPlayer) {
      this._buildAimGuides();
    }

    this._buildEnergyRing();
    this._buildStunVisual();
    this._buildElectricShockVisual();

    this.hpBar = null;
    if (!this.isPlayer) {
      this._buildHealthBar();
    }
  }

  // ---- Derived Stat Getters ----
  getMaxSpeed() {
    const base = this.isIronclad
      ? (BASE_SHIP_STATS.ironcladSpeed ?? BASE_SHIP_STATS.enemySpeed * 0.52)
      : this.team === 'yellow'
        ? BASE_SHIP_STATS.enemySpeed
        : BASE_SHIP_STATS.shipSpeed;
    const boost = this.isBoosting ? Math.max(1.1, BASE_SHIP_STATS.uberBoostMult || 1.55) : 1.0;
    const diffMult = this.team === 'yellow' ? this.difficultySpeedMult : 1.0;
    const cargoMult = this.tailwindTimer > 0 ? 1.0 : this.cargoSpeedMult;
    const tailwindMult = this.tailwindTimer > 0 ? 1.35 : 1.0;
    return base * (1 + (this.levels.shipSpeed - 1) * 0.14) * cargoMult * boost * tailwindMult * diffMult * (this.neonSpeedMult || 1.0);
  }

  addBoostGauge(amount = 0.5) {
    const prev = this.boostGauge;
    this.boostGauge = Math.min(1.0, Math.max(0, this.boostGauge + amount));
    return this.boostGauge > prev + 0.001;
  }

  getTurnRate() {
    const tailwindTurn = this.tailwindTimer > 0 ? 1.25 : 1.0;
    return BASE_SHIP_STATS.turnRate * (1 + (this.levels.shipSpeed - 1) * 0.08) * tailwindTurn;
  }

  getReloadTime() {
    const base = this.isIronclad
      ? (BASE_SHIP_STATS.ironcladReloadTime ?? BASE_SHIP_STATS.enemyReloadTime ?? BASE_SHIP_STATS.reloadTime)
      : this.team === 'yellow'
        ? BASE_SHIP_STATS.enemyReloadTime || BASE_SHIP_STATS.reloadTime
        : BASE_SHIP_STATS.reloadTime;
    const fireRateMult = this.team === 'yellow' ? Math.max(0.2, this.difficultyFireRateMult) : 1.0;
    const neonMult = Math.max(0.25, this.neonReloadMult || 1.0);
    const minCd = neonMult > 1 ? 0.28 : 0.5;
    return Math.max(minCd, (base * Math.pow(0.87, this.levels.fireRate - 1)) / (fireRateMult * neonMult));
  }

  getBallSpeed() {
    const base = this.isIronclad
      ? (BASE_SHIP_STATS.ironcladBallSpeed ?? BASE_SHIP_STATS.enemyBallSpeed)
      : this.team === 'yellow'
        ? BASE_SHIP_STATS.enemyBallSpeed
        : BASE_SHIP_STATS.ballSpeed;
    return base * (1 + (this.levels.ballSpeed - 1) * 0.14);
  }

  getCannonCount() {
    return this.bomberMode ? 1 : this.levels.cannonCount;
  }

  getMaxActiveBombs() {
    return this.levels.bomberCount;
  }

  getBlastRadius() {
    if (this.bomberMode) {
      const units = Math.max(1, this.levels.bomberFire + (this.levels.blastRadius - 1));
      return BASE_SHIP_STATS.bomberBlastRadius + (units - 1) * 3.5;
    }
    return BASE_SHIP_STATS.blastRadius * (1 + (this.levels.blastRadius - 1) * 0.24);
  }

  getCannonRange() {
    return BASE_SHIP_STATS.cannonRange * (1 + (this.levels.cannonRange - 1) * 0.16);
  }

  getAimRange(powerRatio = 1.0) {
    const maxR = this.getCannonRange();
    const minR = Math.min(8.5, maxR * 0.25);
    const t = Math.max(0, Math.min(1, powerRatio));
    return minR + (maxR - minR) * t;
  }

  getDamage() {
    const base = this.isIronclad ? Math.round(BASE_SHIP_STATS.damage * 1.4) : BASE_SHIP_STATS.damage;
    return Math.max(1, Math.round(base * (1 + ((this.levels.damage || 1) - 1) * 0.2) * (this.clusterDamageMult || 1.0) * (this.neonDamageMult || 1.0)));
  }

  getSplashShieldRadius() {
    const base = Math.max(1.2, BASE_SHIP_STATS.splashRadius || 2.8);
    return base * (1 + ((this.levels.splashShield || 1) - 1) * 0.18);
  }

  getForwardDir() {
    return this.forward.clone();
  }

  getPortDir() {
    return new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
  }

  getStarboardDir() {
    return new THREE.Vector3().crossVectors(this.forward, this.up).normalize();
  }

  syncToPlanetRadius() {
    if (isBoardMode()) {
      const curB = getBoardHalfSize();
      if (this.lastBoardHalf > 1) {
        const ratio = curB / this.lastBoardHalf;
        this.position.x *= ratio;
        this.position.z *= ratio;
      }
      this.lastBoardHalf = curB;
      this.up.set(0, 1, 0);
    } else {
      const R = getPlanetRadius();
      this.position.copy(this.up).multiplyScalar(R);
    }
    this.mesh.position.copy(this.position);
    if (this.wakeRibbon) this.wakeRibbon.clear();
    if (this.isPlayer && this.aimGuides) {
      this._rebuildAimGuides();
      this.aimGuides.position.copy(this.position);
      this.aimGuides.quaternion.copy(this.surfaceQuat);
    }
  }

  resetLevelsToBaseline(baseline = {}) {
    const baseKeys = [
      'shipSpeed',
      'fireRate',
      'ballSpeed',
      'cannonCount',
      'blastRadius',
      'cannonRange',
      'damage',
      'maxHp',
      'splashShield',
    ];
    for (const k of baseKeys) {
      if (typeof baseline[k] === 'number') {
        this.levels[k] = baseline[k];
      }
    }
    const prevMaxHp = this.maxHp || this.baseMaxHp;
    const hpRatio = prevMaxHp > 0 ? this.hp / prevMaxHp : 1;
    this.maxHp = Math.max(10, Math.round(this.baseMaxHp * (1 + ((this.levels.maxHp || 1) - 1) * 0.2)));
    this.hp = Math.min(this.maxHp, Math.max(1, Math.round(this.maxHp * hpRatio)));
    this._rebuildCannons();
    if (this.isPlayer && this.aimGuides) {
      this._rebuildAimGuides();
    }
    this._updateHealthBar();
    this._updateEnergyRing();
  }

  applyUpgrade(itemId) {
    if (itemId === 'bonusPoints') {
      if (this.isPlayer) this.addBoostGauge(0.25);
      return true;
    }
    if (itemId === 'waveBomb') {
      return true;
    }
    if (itemId === 'repair') {
      this.hp = Math.min(this.maxHp, this.hp + 30);
      this._updateHealthBar();
      this._updateEnergyRing();
      return true;
    }
    if (itemId === 'timeBomb') {
      if (this.hasTimeBomb) return false;
      this.hasTimeBomb = true;
      this.levels.timeBomb = 1;
      return true;
    }
    if (itemId === 'bomberCount') {
      if (this.levels.bomberCount >= 6) return false;
      this.levels.bomberCount += 1;
      return true;
    }
    if (itemId === 'bomberFire') {
      if (this.levels.bomberFire >= 8) return false;
      this.levels.bomberFire += 1;
      if (this.isPlayer) this._rebuildAimGuides();
      return true;
    }
    if (itemId === 'cannonCount') {
      if (this.levels.cannonCount >= 8) return false;
      this.levels.cannonCount += 1;
      this._rebuildCannons();
      return true;
    }
    if (this.levels[itemId] !== undefined) {
      if (itemId === 'shipSpeed' && this.isPlayer) {
        this.addBoostGauge(0.5);
      }
      if (this.levels[itemId] >= 8) return false;
      this.levels[itemId] += 1;
      if ((itemId === 'cannonRange' || itemId === 'blastRadius') && this.isPlayer) {
        this._rebuildAimGuides();
      }
      return true;
    }
    return false;
  }

  takeDamage(amount, opts = null) {
    if (!this.alive) return false;
    if (this.isPlayer && (BASE_SHIP_STATS.godMode || this.godShieldTimer > 0)) return false;
    if (this.isPlayer && this.invulnTimer > 0 && this.stunTimer <= 0 && !opts?.bypassInvuln) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 0.28;
    this._updateHealthBar();
    this._updateEnergyRing();
    if (this.hp > 0 && amount > 0 && this.onTakeDamage) {
      this.onTakeDamage(this, amount);
    }
    if (this.hp <= 0) {
      this.alive = false;
      this.sinking = true;
      this.sinkTimer = 0;
      this.invulnTimer = 0;
      if (this.aimGuides) this.aimGuides.visible = false;
      if (this.hpBar) this.hpBar.visible = false;
      if (this.energySprite) this.energySprite.visible = false;
      return true;
    }
    if (this.isPlayer && amount > 0 && opts?.grantInvuln !== false) {
      this.invulnTimer = Math.max(0, BASE_SHIP_STATS.hitInvulnDuration ?? 11.5);
    }
    return false;
  }

  isBowCannonShip() {
    return this.isPlayer && this.shipType === 'bowCannon';
  }

  setShipType(type) {
    const next = type === 'bowCannon' ? 'bowCannon' : 'broadside';
    if (this.shipType === next) return;
    this.shipType = next;
    this.aimState.port = false;
    this.aimState.starboard = false;
    this.aimState.bow = false;
    this.aimState.cancel = false;
    if (this.mesh) {
      // Preserve attached HUD/VFX children (energySprite, stunVisual, electricShockVisual)
      const keep = new Set([this.energySprite, this.stunVisual, this.electricShockVisual].filter(Boolean));
      for (let i = this.mesh.children.length - 1; i >= 0; i--) {
        const ch = this.mesh.children[i];
        if (!keep.has(ch)) this.mesh.remove(ch);
      }
      const rebuilt = this._buildShipMesh();
      while (rebuilt.children.length > 0) {
        this.mesh.add(rebuilt.children[0]);
      }
      this.flashMaterials = [];
      this.mesh.traverse((obj) => {
        if (obj.isMesh && obj.material && obj.material.emissive && !this.flashMaterials.includes(obj.material)) {
          this.flashMaterials.push(obj.material);
        }
      });
    }
    if (this.isPlayer && this.aimGuides) {
      this._rebuildAimGuides();
    }
  }

  canFire(side) {
    if (!this.alive || this.stunTimer > 0) return false;
    if (this.bomberMode && this.activeBombs >= this.getMaxActiveBombs()) {
      return false;
    }
    if (side === 'bow') return this.bowCooldown <= 0;
    return side === 'port' ? this.portCooldown <= 0 : this.starboardCooldown <= 0;
  }

  applyStun(duration = BASE_SHIP_STATS.splashStunDuration || 2.5, opts = null) {
    if (!this.alive || duration <= 0) return;
    if (this.isPlayer && (BASE_SHIP_STATS.godMode || this.godShieldTimer > 0)) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    if (opts?.electric) {
      this.electricStunTimer = Math.max(this.electricStunTimer, duration);
      this._shockArcTimer = 0;
      if (this.electricShockVisual) {
        this.electricShockVisual.visible = true;
        this._refreshShockBolts();
      }
    }
    this.speed *= 0.3;
    this.turnInput = 0;
    this.hitFlash = Math.max(this.hitFlash, 0.22);
    if (this.stunVisual) this.stunVisual.visible = true;
  }

  triggerCooldown(side) {
    const cd = this.bomberMode && this.isPlayer ? 0.14 : this.getReloadTime();
    if (side === 'bow') this.bowCooldown = cd * 0.72;
    else if (side === 'port') this.portCooldown = cd;
    else this.starboardCooldown = cd;
  }

  getPortReloadRatio() {
    if (this.bomberMode && this.isPlayer) {
      return this.activeBombs < this.getMaxActiveBombs() ? 1 : 0;
    }
    const cd = this.getReloadTime();
    return Math.max(0, Math.min(1, 1 - this.portCooldown / cd));
  }

  getStarboardReloadRatio() {
    if (this.bomberMode && this.isPlayer) {
      return this.activeBombs < this.getMaxActiveBombs() ? 1 : 0;
    }
    const cd = this.getReloadTime();
    return Math.max(0, Math.min(1, 1 - this.starboardCooldown / cd));
  }

  update(dt, time, allShips) {
    const R = getPlanetRadius();
    const board = isBoardMode();
    if (this.wakeRibbon) this.wakeRibbon.update(dt, time, this, R);
    this._updateWakes(dt, R);
    this._updateDriftSplashes(dt, R, allShips, time);

    if (this.sinking) {
      this.sinkTimer += dt;
      this.mesh.position.copy(this.position).addScaledVector(this.up, -this.sinkTimer * 2.2);
      _tiltEuler.set(this.sinkTimer * 0.25, 0, this.sinkTimer * 0.55);
      _tiltQuat.setFromEuler(_tiltEuler);
      this.mesh.quaternion.copy(this.surfaceQuat).multiply(_tiltQuat);
      return;
    }
    if (!this.alive) return;

    if (this.portCooldown > 0) this.portCooldown = Math.max(0, this.portCooldown - dt);
    if (this.starboardCooldown > 0) this.starboardCooldown = Math.max(0, this.starboardCooldown - dt);
    if (this.bowCooldown > 0) this.bowCooldown = Math.max(0, this.bowCooldown - dt);
    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      if (this.stunVisual) {
        this.stunVisual.visible = this.stunTimer > 0;
        this.stunVisual.rotation.y = time * 5.2;
        this.stunVisual.position.y = 6.2 + Math.sin(time * 6.5) * 0.22;
      }
    } else if (this.stunVisual && this.stunVisual.visible) {
      this.stunVisual.visible = false;
    }
    if (this.electricStunTimer > 0) {
      this.electricStunTimer = Math.max(0, this.electricStunTimer - dt);
      if (this.stunTimer <= 0) this.electricStunTimer = 0;
      this._updateElectricShockVisual(dt, time);
    } else if (this.electricShockVisual && this.electricShockVisual.visible) {
      this.electricShockVisual.visible = false;
    }
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }
    if (this.godShieldTimer > 0) {
      this.godShieldTimer = Math.max(0, this.godShieldTimer - dt);
    }
    if (this.magnetTimer > 0) {
      this.magnetTimer = Math.max(0, this.magnetTimer - dt);
    }
    if (this.tailwindTimer > 0) {
      this.tailwindTimer = Math.max(0, this.tailwindTimer - dt);
    }
    if (this.isPlayer && this.mesh) {
      const blinking = this.invulnTimer > 0 && this.godShieldTimer <= 0 && this.stunTimer <= 0;
      const showHull = !blinking || Math.floor(time * 14) % 2 === 0;
      for (const child of this.mesh.children) {
        if (
          child === this.stunVisual ||
          child === this.electricShockVisual ||
          child === this.energySprite ||
          child === this.aimGuides
        ) continue;
        child.visible = showHull;
      }
    }
    const devMode = this.isPlayer && BASE_SHIP_STATS.godMode;
    if (devMode) {
      this.boostGauge = 1.0;
      if (this.hp < this.maxHp) {
        this.hp = this.maxHp;
        this._updateEnergyRing?.();
      }
    }
    if (this.boostInput && (this.boostGauge > 0 || this.neonInfiniteBoost)) {
      this.isBoosting = true;
      if (this.neonInfiniteBoost) {
        this.boostGauge = 1.0;
      } else if (!devMode) {
        const tankSeconds = Math.max(1.0, BASE_SHIP_STATS.uberBoostDuration || 6.0);
        this.boostGauge = Math.max(0, this.boostGauge - dt / tankSeconds);
        if (this.boostGauge <= 0) this.isBoosting = false;
      }
      if (this.bowWaveMat) this.bowWaveMat.color.setHex(0x38f8ff);
    } else {
      this.isBoosting = false;
      if (this.neonBoostRechargeRate > 0 && this.boostGauge < 1.0) {
        this.boostGauge = Math.min(1.0, this.boostGauge + this.neonBoostRechargeRate * dt);
      }
      if (this.bowWaveMat) this.bowWaveMat.color.setHex(this.tailwindTimer > 0 ? 0x67e8f9 : 0xf4fcff);
    }

    if (this.electricStunTimer > 0) {
      if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);
      const pulse = Math.sin(time * 42 + this.id * 3.1) > -0.15 ? 1.0 : 0.22;
      const zapWhite = Math.sin(time * 61 + this.id * 1.7) > 0.45 ? 0.95 : 0.0;
      const er = 0.22 * pulse + 1.1 * zapWhite;
      const eg = 1.25 * pulse + 0.9 * zapWhite;
      const eb = 1.95 * pulse + 0.7 * zapWhite;
      for (const mat of this.flashMaterials) {
        mat.emissive.setRGB(er, eg, eb);
      }
    } else if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.28;
      // Crisp white-red shade flash: hot white-pink peak fading into deep crimson red
      const whiteMix = Math.max(0, (t - 0.5) / 0.5);
      const er = 1.85 * t + 0.45 * whiteMix;
      const eg = 0.14 * t + 1.35 * whiteMix;
      const eb = 0.12 * t + 1.25 * whiteMix;
      for (const mat of this.flashMaterials) {
        mat.emissive.setRGB(er, eg, eb);
      }
      if (this.hitFlash === 0) {
        this._updateEnergyRing();
      }
    } else if (this.godShieldTimer > 0) {
      const warn = this.godShieldTimer <= 2.2;
      const rate = warn ? 22.0 : 9.0;
      const ph = time * rate;
      const er = 0.55 + 0.45 * Math.sin(ph);
      const eg = 0.45 + 0.42 * Math.sin(ph + 2.09);
      const eb = 0.25 + 0.40 * Math.sin(ph + 4.18);
      const boost = warn ? (Math.sin(time * 28) > 0 ? 1.15 : 0.25) : 1.0;
      for (const mat of this.flashMaterials) {
        mat.emissive.setRGB(er * boost, eg * boost, eb * boost);
      }
    } else if (this.neonOverdriveActive) {
      const p = 0.5 + 0.5 * Math.sin(time * 9.0 + this.id);
      for (const mat of this.flashMaterials) {
        mat.emissive.setRGB(0.18 + p * 0.45, 0.55 + p * 0.35, 0.95);
      }
    } else {
      for (const mat of this.flashMaterials) {
        mat.emissive.setRGB(0, 0, 0);
      }
    }

    // Weighty naval acceleration (snappier burst while boosting; halted when stunned)
    const stunned = this.stunTimer > 0;
    const effThrottle = stunned ? 0 : this.isBoosting ? Math.max(this.throttle, 0.7) : this.throttle;
    const targetSpeed = this.getMaxSpeed() * effThrottle;
    const accelRate = stunned ? 4.5 : this.isBoosting ? 5.2 : 2.6;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * accelRate);

    // Rudder turning around local `up` (disabled while stunned)
    const speedFactor = 0.45 + 0.55 * (this.speed / Math.max(1, this.getMaxSpeed()));
    const dHeading = stunned ? 0 : this.turnInput * this.getTurnRate() * speedFactor * dt;
    rotateAroundUp(this.forward, this.up, dHeading);

    // Advance across board or sphere
    advanceWorldPose(this.position, this.up, this.forward, this.speed * dt, 4.2, false);

    if (board) {
      // Smoothly deflect off board borders & back rocky cliff walls (-X, -Z)
      const B = getBoardHalfSize();
      const frontMax = B - 4.25;
      const cliffMin = -B + 7.65;
      const deflectRate = this.getTurnRate() * 1.5;
      if (this.position.x >= frontMax && this.forward.x > 0) {
        deflectForwardFromNormal(this.forward, this.up, _tmpTan.set(-1, 0, 0), this.turnInput, dt, deflectRate);
      } else if (this.position.x <= cliffMin && this.forward.x < 0) {
        deflectForwardFromNormal(this.forward, this.up, _tmpTan.set(1, 0, 0), this.turnInput, dt, deflectRate);
      }
      if (this.position.z >= frontMax && this.forward.z > 0) {
        deflectForwardFromNormal(this.forward, this.up, _tmpTan.set(0, 0, -1), this.turnInput, dt, deflectRate);
      } else if (this.position.z <= cliffMin && this.forward.z < 0) {
        deflectForwardFromNormal(this.forward, this.up, _tmpTan.set(0, 0, 1), this.turnInput, dt, deflectRate);
      }

      // Corner Harbor Bastion collision on Isometric Board
      const bx = -B + 7.5;
      const bz = -B + 7.5;
      const minD = 14.0 + this.radius;
      const dx = this.position.x - bx;
      const dz = this.position.z - bz;
      const d = Math.hypot(dx, dz);
      if (d < minD && d > 0.01) {
        _tmpTan.set(dx / d, 0, dz / d);
        this.position.x = bx + _tmpTan.x * minD;
        this.position.z = bz + _tmpTan.z * minD;
        deflectForwardFromNormal(this.forward, this.up, _tmpTan, this.turnInput, dt, deflectRate);
      }
    } else {
      // Island collision resolution along spherical great-circle distance
      const deflectRate = this.getTurnRate() * 1.5;
      for (const isl of ISLANDS) {
        const minDist = isl.radius + this.radius + 1.4;
        const dist = surfaceDistance(this.up, isl.dir, R);
        if (dist < minDist) {
          const pushDir = tangentDirection(isl.dir, this.up, _tmpTan);
          if (pushDir) {
            const theta = minDist / R;
            this.up
              .copy(isl.dir)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(pushDir, Math.sin(theta))
              .normalize();
            this.position.copy(this.up).multiplyScalar(R);
            deflectForwardFromNormal(this.forward, this.up, pushDir, this.turnInput, dt, deflectRate);
          }
        }
      }
    }

    // Soft ship-to-ship separation
    for (const other of allShips) {
      if (other === this || !other.alive) continue;
      const minDist = this.radius + other.radius + 0.8;
      const dist = worldSurfaceDistance(this.position, other.position);
      if (dist < minDist && dist > 0.01) {
        const pushDir = worldTangentDirection(other.position, this.up, this.position, _tmpTan);
        if (pushDir) {
          const pushArc = (minDist - dist) * 0.5;
          if (board) {
            this.position.x += pushDir.x * pushArc;
            this.position.z += pushDir.z * pushArc;
          } else {
            this.up.addScaledVector(pushDir, pushArc / R).normalize();
            this.position.copy(this.up).multiplyScalar(R);
            this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
          }
        }
      }
    }

    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    // Track continuous sharp-turn angle while boosting + timed burst & cooldown
    if (this.splashCooldownTimer > 0) {
      this.splashCooldownTimer = Math.max(0, this.splashCooldownTimer - dt);
    }

    const minSplashAngle = BASE_SHIP_STATS.splashMinAngle ?? 35;
    const maxBurst = Math.max(0.2, BASE_SHIP_STATS.splashMaxBurst || 0.85);
    const splashCd = Math.max(0, BASE_SHIP_STATS.splashCooldown ?? 1.4);
    const turnSign = Math.abs(this.turnInput) > 0.5 ? Math.sign(this.turnInput) : 0;

    if (this.splashCooldownTimer <= 0 && turnSign !== 0 && this.isBoosting) {
      if (turnSign !== this.turnAccumDir) {
        this.turnAccumDir = turnSign;
        this.turnAccumDeg = 0;
      }
      this.turnAccumDeg += Math.abs(dHeading) * (180 / Math.PI);
    } else {
      if (this.splashBurstElapsed > 0) {
        this.splashCooldownTimer = splashCd;
        this.splashBurstElapsed = 0;
      }
      this.turnAccumDeg = Math.max(0, this.turnAccumDeg - dt * 140);
      if (this.turnAccumDeg <= 0.1) this.turnAccumDir = 0;
    }

    // Visual bobbing & turning heel applied ONLY to hull mesh
    const isDriftSplashing =
      this.splashCooldownTimer <= 0 &&
      turnSign !== 0 &&
      this.isBoosting &&
      this.turnAccumDeg >= minSplashAngle &&
      this.splashBurstElapsed < maxBurst;

    if (isDriftSplashing) {
      this.splashBurstElapsed += dt;
      // Hockey-stop carve naturally scrubs a bit of speed
      this.speed = Math.max(0, this.speed - dt * 1.8);
      if (this.splashBurstElapsed >= maxBurst) {
        this.splashCooldownTimer = splashCd;
        this.splashBurstElapsed = 0;
        this.turnAccumDeg = 0;
        this.turnAccumDir = 0;
      }
    }
    const bob = Math.sin(time * 2.1 + this.id * 1.7) * 0.16;
    const pitch = Math.cos(time * 1.7 + this.id * 2.3) * 0.035;
    const heelMult = isDriftSplashing ? 0.24 : 0.14;
    const targetHeel = this.electricStunTimer > 0
      ? Math.sin(time * 38.0 + this.id) * 0.14 + Math.sin(time * 13.0 + this.id) * 0.12
      : stunned
        ? Math.sin(time * 13.0 + this.id) * 0.18
        : -this.turnInput * heelMult * (this.speed / Math.max(1, this.getMaxSpeed()));
    this.heelAngle += (targetHeel - this.heelAngle) * Math.min(1, dt * (this.electricStunTimer > 0 ? 18 : stunned ? 10 : 5.2));

    this.mesh.position.copy(this.position).addScaledVector(this.up, bob);
    _tiltEuler.set(pitch, 0, this.heelAngle);
    _tiltQuat.setFromEuler(_tiltEuler);
    this.mesh.quaternion.copy(this.surfaceQuat).multiply(_tiltQuat);

    // Sail puff + living cloth wind ripple & subtle sail yaw into turns + fluttering pennant
    const speedRatio = Math.min(1.5, this.speed / Math.max(1, this.getMaxSpeed()));
    const boostTight = this.isBoosting ? 0.24 : 0;
    const puff =
      0.82 +
      this.throttle * 0.32 +
      boostTight +
      Math.sin(time * (this.isBoosting ? 7.2 : 3.6) + this.id) * (this.isBoosting ? 0.065 : 0.04);
    for (let si = 0; si < this.sails.length; si++) {
      const sail = this.sails[si];
      sail.scale.z = puff;
      // Gentle yard trim into turn so sails feel responsive to wind
      sail.rotation.y = this.turnInput * 0.14 * (si === 0 ? 1.0 : 0.75);
    }
    if (this.jibSail) {
      this.jibSail.scale.x = 0.85 + speedRatio * 0.35 + Math.sin(time * 5.1 + this.id) * 0.08;
    }
    if (this.pennantGeo) {
      const pPos = this.pennantGeo.attributes.position;
      const flutterFreq = 7.5 + speedRatio * 5.5 + (this.isBoosting ? 4.5 : 0);
      for (let i = 0; i < pPos.count; i++) {
        const zLocal = pPos.getZ(i); // 0 at mast -> -1.85 at tip
        const frac = Math.min(1, Math.abs(zLocal) / 1.85);
        const wave = Math.sin(time * flutterFreq - frac * 4.2 + this.id * 1.9) * 0.28 * frac * frac;
        pPos.setX(i, wave);
      }
      pPos.needsUpdate = true;
    }

    // Visual hull damage storytelling: rising dark smoke wisps & embers when below 45% HP
    this._updateDamageSmoke(dt, time);

    // V-shaped bow wave (replaced by WakeRibbon's curling Drift-Splash-style bow wave)
    if (this.bowWaveGroup) {
      this.bowWaveGroup.visible = false;
    }

    // Angry Birds 3D dotted parabolic trajectory (shown ONLY while actively aiming!)
    if (this.aimGuides) {
      this.aimGuides.position.copy(this.position);
      this.aimGuides.quaternion.copy(this.surfaceQuat);

      const showPort = Boolean(this.aimState.port) && !this.aimState.cancel;
      const showStbd = Boolean(this.aimState.starboard) && !this.aimState.cancel;
      const showBow = Boolean(this.aimState.bow) && !this.aimState.cancel;
      const showCancel = Boolean(
        this.aimState.cancel && (this.aimState.port || this.aimState.starboard || this.aimState.bow)
      );
      this.aimGuides.visible = showPort || showStbd || showBow || showCancel;

      if (this.cancelGuide) {
        this.cancelGuide.visible = showCancel;
        if (showCancel) {
          const pulse = 1.0 + Math.sin(time * 8.0) * 0.06;
          this.cancelGuide.scale.set(pulse, 1, pulse);
        }
      }

      if (showPort) {
        this._updateTrajectoryGuide(
          this.portTrajectory,
          1,
          this.getAimRange(this.portAimPower),
          R,
          time,
          this.canFire('port'),
          this.aimState.cancel,
          false
        );
      } else if (this.portTrajectory) {
        this.portTrajectory.group.visible = false;
      }

      if (showStbd) {
        this._updateTrajectoryGuide(
          this.starboardTrajectory,
          -1,
          this.getAimRange(this.starboardAimPower),
          R,
          time,
          this.canFire('starboard'),
          this.aimState.cancel,
          false
        );
      } else if (this.starboardTrajectory) {
        this.starboardTrajectory.group.visible = false;
      }

      if (showBow) {
        this._updateTrajectoryGuide(
          this.bowTrajectory,
          1,
          this.getAimRange(this.bowAimPower),
          R,
          time,
          this.canFire('bow'),
          this.aimState.cancel,
          true
        );
      } else if (this.bowTrajectory) {
        this.bowTrajectory.group.visible = false;
      }

      // Glow & scale the bow cannon energy charge ring + inward energy-sucking vortex while charging!
      if (this.bowChargeRing && this.bowChargeMat) {
        if (showBow && this.canFire('bow')) {
          const pwr = Math.max(0, Math.min(1, this.bowAimPower));
          const tierColor = pwr > 0.8 ? 0xff8c2b : pwr > 0.45 ? 0xfef08a : 0x38f8ff;
          const tierEmissive = pwr > 0.8 ? 0xea580c : pwr > 0.45 ? 0xf59e0b : 0x06b6d4;
          const pulse = 1.0 + pwr * 0.78 + Math.sin(time * (16 + pwr * 16)) * 0.14;
          this.bowChargeRing.scale.setScalar(pulse);
          this.bowChargeMat.color.setHex(tierColor);
          this.bowChargeMat.emissive.setHex(tierEmissive);
          this.bowChargeMat.emissiveIntensity = 1.5 + pwr * 4.8;

          if (this.bowChargeVfx) {
            this.bowChargeVfx.visible = true;
            const coreScale = 0.35 + pwr * 1.45 + Math.sin(time * (22 + pwr * 14)) * (0.08 + pwr * 0.12);
            this.bowChargeCore.scale.setScalar(coreScale);
            this.bowChargeCoreMat.color.setHex(pwr > 0.8 ? 0xffffff : tierColor);
            this.bowChargeHalo.scale.setScalar(1.4 + pwr * 3.8);
            this.bowChargeHaloMat.color.setHex(tierColor);
            this.bowChargeHaloMat.opacity = 0.5 + pwr * 0.48;

            const suckSpd = 1.15 + pwr * 2.15;
            const maxPullR = 1.45 + pwr * 2.35;
            for (const p of this.bowSuckParticles) {
              const u = (time * suckSpd + p.phase) % 1;
              const r = maxPullR * Math.pow(1 - u, 1.15);
              const ang = p.angle + u * 2.8 + time * (2.2 + pwr * 2.8);
              const xOff = p.axial * (1 - u);
              p.mesh.position.set(xOff, Math.cos(ang) * r, Math.sin(ang) * r);
              const ps = (0.55 + pwr * 0.85) * (1 - u * 0.65);
              p.mesh.scale.setScalar(ps);
              p.mat.color.setHex(u > 0.65 ? 0xffffff : tierColor);
              p.mat.opacity = Math.sin(u * Math.PI) * (0.65 + pwr * 0.35);
            }

            for (let ri = 0; ri < this.bowSuckRings.length; ri++) {
              const sr = this.bowSuckRings[ri];
              const ru = (time * (1.05 + pwr * 1.75) + ri * 0.5) % 1;
              const rs = (2.1 + pwr * 1.55) * (1 - ru * 0.88);
              sr.mesh.scale.setScalar(rs);
              sr.mat.color.setHex(tierColor);
              sr.mat.opacity = Math.sin(ru * Math.PI) * (0.45 + pwr * 0.45);
            }
          }
        } else {
          this.bowChargeRing.scale.setScalar(1.0);
          this.bowChargeMat.color.setHex(0x38bdf8);
          this.bowChargeMat.emissive.setHex(0x0284c7);
          this.bowChargeMat.emissiveIntensity = this.canFire('bow') ? 0.9 : 0.2;
          if (this.bowChargeVfx) this.bowChargeVfx.visible = false;
        }
      }
    }

    // Hockey-stop drift splash wall on the OUTSIDE (opposite) flank of a sharp high-speed turn!
    if (isDriftSplashing) {
      this.splashTimer += dt;
      if (this.splashTimer >= 0.065) {
        this.splashTimer = 0;
        const outsideDir = this.turnInput > 0 ? this.getStarboardDir() : this.getPortDir();
        const outwardSign = this.turnInput > 0 ? -1 : 1;
        this._spawnDriftSplash(outsideDir, R, outwardSign);
      }
    } else {
      this.splashTimer = 0.065; // Ready immediately on next sharp turn
    }
  }

  _updateTrajectoryGuide(traj, dirSign, arcDist, R, time, ready, cancel, isForward = false) {
    if (!traj) return;
    traj.group.visible = true;

    const pwr = isForward ? Math.max(0, Math.min(1, this.bowAimPower)) : 0;
    const colorHex = cancel
      ? 0xff6b6b
      : ready
        ? isForward
          ? pwr > 0.8
            ? 0xff8c2b
            : pwr > 0.45
              ? 0xfef08a
              : 0x38f8ff
          : this.bomberMode
            ? 0xfde047
            : 0xffe082
        : 0x94a3b8;
    const baseOpacity = cancel ? 0.45 : ready ? 0.94 : 0.38;
    traj.dotMat.color.setHex(colorHex);
    traj.dotMat.opacity = baseOpacity;
    traj.ringMat.color.setHex(colorHex);
    traj.ringMat.opacity = cancel ? 0.35 : ready ? 0.88 : 0.32;
    traj.fillMat.color.setHex(colorHex);
    traj.fillMat.opacity = cancel ? 0.08 : ready ? (isForward ? 0.16 + pwr * 0.16 : 0.16) : 0.06;

    // Exact parabolic arc matching CombatSystem._spawnCannonball
    const startOffset = isForward ? 4.2 : 1.55;
    const h0 = isForward ? 1.55 : 1.15;
    const peakHeight = Math.min(19, (this.bomberMode ? 4.5 : isForward ? 3.8 : 3.2) + arcDist * 0.16);
    const count = traj.dots.length;
    const flow = (time * 2.4) % 1;

    for (let i = 0; i < count; i++) {
      const u = Math.min(0.98, (i + flow) / count);
      const horiz = startOffset + arcDist * u;
      const alt = h0 * (1 - u) + 4 * peakHeight * u * (1 - u);
      if (isForward) {
        projectLocalToSphere(0, horiz, alt, R, traj.dots[i].position);
      } else {
        projectLocalToSphere(dirSign * horiz, 0, alt, R, traj.dots[i].position);
      }
      // Angry-Birds-style dot sizing: fuller along the mid-arc, larger as bow charge increases!
      const size = (isForward ? 0.72 + pwr * 0.65 : 0.65) + Math.sin(u * Math.PI) * 0.55;
      traj.dots[i].scale.setScalar(size);
    }

    // Position the landing target + blast radius ring right where the shot lands
    if (isForward) {
      const dist = startOffset + arcDist;
      const blastScale = 1.0 + pwr * 0.85;
      traj.landingGroup.scale.setScalar(blastScale);
      if (isBoardMode()) {
        traj.landingGroup.position.set(0, 0.25, dist);
        traj.landingGroup.rotation.set(0, 0, 0);
      } else {
        const theta = dist / R;
        const r = R + 0.25;
        traj.landingGroup.position.set(0, Math.cos(theta) * r - R, Math.sin(theta) * r);
        traj.landingGroup.rotation.set(theta, 0, 0);
      }
    } else {
      traj.landingGroup.scale.setScalar(1.0);
      this._positionCurvedPreview(traj.landingGroup, dirSign, startOffset + arcDist, R);
    }
  }

  _positionCurvedPreview(previewGroup, dirSign, dist, R) {
    if (!previewGroup) return;
    if (isBoardMode()) {
      previewGroup.position.set(dirSign * dist, 0.25, 0);
      previewGroup.rotation.set(0, 0, 0);
      return;
    }
    const theta = dist / R;
    const r = R + 0.25;
    previewGroup.position.set(
      dirSign * Math.sin(theta) * r,
      Math.cos(theta) * r - R,
      0
    );
    previewGroup.rotation.set(0, 0, -dirSign * theta);
  }

  _spawnDriftSplash(outsideDir, R, outwardSign = 1) {
    const board = isBoardMode();
    const up = this.up.clone();
    const fwd = this.forward.clone();
    const flankOffset = 2.65;
    const alongOffset = (Math.random() - 0.5) * 1.8;

    let pos;
    let shieldUp;
    if (board) {
      pos = new THREE.Vector3(
        this.position.x + outsideDir.x * flankOffset + fwd.x * alongOffset,
        0,
        this.position.z + outsideDir.z * flankOffset + fwd.z * alongOffset
      );
      shieldUp = UP_Y.clone();
    } else {
      shieldUp = up
        .clone()
        .addScaledVector(outsideDir, flankOffset / R)
        .addScaledVector(fwd, alongOffset / R)
        .normalize();
      pos = shieldUp.clone().multiplyScalar(R);
    }

    const shieldRadius = Math.max(4.4, this.getSplashShieldRadius());
    const maxAge = Math.max(0.9, BASE_SHIP_STATS.splashDuration || 1.25);
    const scaleFactor = shieldRadius / 3.1;

    // 1. Towering translucent curling turquoise & lacy foam wave crest (blocks blasts & sweeps enemies!)
    const group = new THREE.Group();
    const mats = [];

    const crest = createDriftWaveCrest(scaleFactor * 1.28, outwardSign);
    group.add(crest.mesh);
    mats.push(crest.mat);

    const baseMat = new THREE.MeshBasicMaterial({
      map: getSplashWashTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    mats.push(baseMat);

    const baseWash = new THREE.Mesh(SPLASH_BASE_GEO, baseMat);
    baseWash.position.y = 0.17;
    baseWash.scale.set(1.05 * scaleFactor, 1, 1.15 * scaleFactor);
    group.add(baseWash);

    group.position.copy(pos);
    setSurfaceQuaternion(shieldUp, fwd, _tmpQuat);
    group.quaternion.copy(_tmpQuat);
    this.scene.add(group);

    this.splashShields.push({
      group,
      crestMat: crest.mat,
      baseMat,
      position: pos,
      up: shieldUp,
      vel: outsideDir.clone().multiplyScalar(5.0 * scaleFactor),
      radius: shieldRadius,
      age: 0,
      maxAge,
      mats,
    });
    this.onDriftSplash?.(this, pos, shieldRadius);

    // 2. Lush lacy white mist spray + big glossy translucent water bubbles bursting off the wave crest!
    const sprayTex = getSprayTexture();
    const bubbleTex = getBubbleTexture();
    const dropCount = 13;
    for (let i = 0; i < dropCount; i++) {
      const isBubble = i < 6;
      const sMat = new THREE.SpriteMaterial({
        map: isBubble ? bubbleTex : sprayTex,
        color: isBubble ? 0xe0fbff : 0xffffff,
        transparent: true,
        opacity: isBubble ? 0.94 : 0.88,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(sMat);
      const startPos = pos
        .clone()
        .addScaledVector(shieldUp, (isBubble ? 1.8 : 1.1) + Math.random() * 2.0)
        .addScaledVector(fwd, (Math.random() - 0.5) * 4.4);
      sprite.position.copy(startPos);
      const baseSize = (isBubble ? 1.15 + Math.random() * 1.25 : 1.5 + Math.random() * 1.8) * scaleFactor;
      sprite.scale.set(baseSize, baseSize, 1);
      sprite.renderOrder = 5;
      this.scene.add(sprite);

      const outSpd = (isBubble ? 5.2 + Math.random() * 6.5 : 6.8 + Math.random() * 8.2) * scaleFactor;
      const upSpd = (isBubble ? 6.4 + Math.random() * 5.0 : 4.8 + Math.random() * 5.2) * scaleFactor;
      const fwdSpd = (Math.random() - 0.5) * 4.4;
      const vel = outsideDir
        .clone()
        .multiplyScalar(outSpd)
        .addScaledVector(shieldUp, upSpd)
        .addScaledVector(fwd, fwdSpd);

      this.splashDrops.push({
        mesh: sprite,
        vel,
        up: shieldUp.clone(),
        gravity: isBubble ? 8.8 : 16.5,
        baseSize,
        isBubble,
        age: 0,
        maxAge: (isBubble ? 0.72 : 0.52) + Math.random() * 0.35,
      });
    }
  }

  _updateDriftSplashes(dt, R, allShips = [], time = 0) {
    const board = isBoardMode();

    for (let i = this.splashShields.length - 1; i >= 0; i--) {
      const s = this.splashShields[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.scene.remove(s.group);
        for (const m of s.mats) m.dispose();
        this.splashShields.splice(i, 1);
      } else {
        const t = s.age / s.maxAge;
        if (s.crestMat) {
          s.crestMat.uniforms.uTime.value = time;
          s.crestMat.uniforms.uProgress.value = t;
        }
        const spread = 1.0 + t * 0.65;
        s.group.scale.set(spread, 1 + t * 0.18, spread);

        if (board) {
          s.position.x += s.vel.x * dt * (1 - t);
          s.position.z += s.vel.z * dt * (1 - t);
          s.group.position.set(s.position.x, 0, s.position.z);
        } else {
          s.up.addScaledVector(s.vel, (dt * (1 - t)) / R).normalize();
          s.position.copy(s.up).multiplyScalar(R);
          s.group.position.copy(s.position);
        }

        // Stun, push back & splash-damage opposing ships hit by the surging wave wall!
        if (t < 0.88 && allShips && allShips.length > 0) {
          const stunDur = Math.max(0.25, BASE_SHIP_STATS.splashStunDuration || 2.8);
          for (const other of allShips) {
            if (!other.alive || other.team === this.team) continue;
            const d = worldSurfaceDistance(s.position, other.position);
            if (d <= s.radius + other.radius + 1.15) {
              const wasStunned = other.stunTimer > 0.2;
              other.applyStun(stunDur);
              if (!wasStunned && this.isPlayer) {
                other.takeDamage(14);
                sound.playSplash(1.0);
              }
              const away = worldTangentDirection(s.position, other.up, other.position, _tmpTan);
              if (away) {
                const push = dt * 12.5;
                if (board) {
                  other.position.x += away.x * push;
                  other.position.z += away.z * push;
                } else {
                  other.up.addScaledVector(away, push / R).normalize();
                  other.position.copy(other.up).multiplyScalar(R);
                }
              }
            }
          }
        }

        const fade = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
        if (s.baseMat) s.baseMat.opacity = 0.72 * fade * (t < 0.12 ? t / 0.12 : 1);
      }
    }

    for (let i = this.splashDrops.length - 1; i >= 0; i--) {
      const d = this.splashDrops[i];
      d.age += dt;
      if (d.age >= d.maxAge) {
        this.scene.remove(d.mesh);
        d.mesh.material.dispose();
        this.splashDrops.splice(i, 1);
      } else {
        d.vel.addScaledVector(d.up, -(d.gravity ?? 18) * dt);
        d.mesh.position.addScaledVector(d.vel, dt);
        const t = d.age / d.maxAge;
        const grow = d.isBubble ? 0.75 + t * 0.45 : 0.85 + t * 0.75;
        d.mesh.scale.set(d.baseSize * grow, d.baseSize * grow, 1);
        d.mesh.material.opacity = (1 - t * t) * (d.isBubble ? 0.92 : 0.82);
      }
    }
  }

  _spawnWake(R) {
    const port = this.getPortDir();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe6f7ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wake = new THREE.Mesh(WAKE_GEO, mat);

    if (isBoardMode()) {
      const wakePos = this.position
        .clone()
        .addScaledVector(this.forward, -3.0)
        .addScaledVector(port, (Math.random() - 0.5) * 0.5);
      wakePos.y = 0.14;
      wake.position.copy(wakePos);
      wake.scale.setScalar(0.85);
      this.scene.add(wake);
      this.wakes.push({ mesh: wake, pos: wakePos, dir: null, age: 0, maxAge: 2.2 });
      return;
    }

    const wakeDir = this.up
      .clone()
      .addScaledVector(this.forward, -3.0 / R)
      .addScaledVector(port, ((Math.random() - 0.5) * 0.5) / R)
      .normalize();

    wake.position.copy(wakeDir).multiplyScalar(R + 0.14);
    wake.quaternion.setFromUnitVectors(UP_Y, wakeDir);
    wake.scale.setScalar(0.85);
    this.scene.add(wake);
    this.wakes.push({ mesh: wake, pos: null, dir: wakeDir, age: 0, maxAge: 2.2 });
  }

  _updateWakes(dt, R) {
    for (let i = this.wakes.length - 1; i >= 0; i--) {
      const w = this.wakes[i];
      w.age += dt;
      if (w.age >= w.maxAge) {
        this.scene.remove(w.mesh);
        w.mesh.material.dispose();
        this.wakes.splice(i, 1);
      } else {
        const t = w.age / w.maxAge;
        if (w.dir) w.mesh.position.copy(w.dir).multiplyScalar(R + 0.14);
        w.mesh.scale.setScalar(0.85 + t * 2.4);
        w.mesh.material.opacity = (1 - t) * 0.5;
      }
    }
  }

  _buildShipMesh() {
    const group = new THREE.Group();
    const hullRoot = new THREE.Group();
    if (this.isPlayer) {
      hullRoot.scale.setScalar(1.12);
    } else if (this.isIronclad) {
      hullRoot.scale.setScalar(1.42);
    }
    group.add(hullRoot);

    const isBlue = this.team === 'blue';
    const isBow = this.isBowCannonShip();
    const sailColor = isBow
      ? 0xe0f2fe
      : this.isPlayer
        ? 0xf5efe0
        : isBlue
          ? 0x488596
          : this.isIronclad
            ? 0x334155
            : 0xd98f45;
    const trimColor = isBow
      ? 0x38bdf8
      : this.isPlayer
        ? 0xc85a43
        : isBlue
          ? 0xf3ebd1
          : this.isIronclad
            ? 0xf59e0b
            : 0xc4513d;

    this.hullMat = toonMat(
      isBow ? 0x334155 : isBlue ? 0xb47f52 : this.isIronclad ? 0x475569 : 0x9b6844,
      {
        surface: isBow || this.isIronclad ? 'metal' : 'wood',
        map: isBow || this.isIronclad ? null : getWoodPlankTexture(2, 1),
      }
    );
    const plankAccentMat = toonMat(
      isBow ? 0x0f766e : isBlue ? 0x8e6039 : this.isIronclad ? 0x1e293b : 0x7a4e31,
      {
        surface: isBow || this.isIronclad ? 'metal' : 'wood',
        map: isBow || this.isIronclad ? null : getWoodPlankTexture(2, 1),
      }
    );
    const deckMat = toonMat(0xe5d3ad, { surface: 'wood', map: getWoodPlankTexture(1, 2) });
    const darkWoodMat = toonMat(0x6e4b32, { surface: 'wood' });
    const trimMat = toonMat(trimColor);
    const sailMat = toonMat(sailColor, {
      side: THREE.DoubleSide,
      surface: 'cloth',
      map: getSailClothTexture(),
    });

    const sg = getSharedShipGeos();
    const shadowPlane = new THREE.Mesh(
      sg.shadowPlane,
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, 0.12, 0.35);
    hullRoot.add(shadowPlane);

    this.bowWaveGroup = new THREE.Group();
    this.bowWaveGroup.position.set(0, 0.15, 3.85);
    this.bowWaveMat = new THREE.MeshBasicMaterial({
      color: 0xf4fcff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bowL = new THREE.Mesh(sg.bowWing, this.bowWaveMat);
    bowL.position.set(0.95, 0, -1.2);
    bowL.rotation.y = -0.46;
    this.bowWaveGroup.add(bowL);
    const bowR = new THREE.Mesh(sg.bowWing, this.bowWaveMat);
    bowR.position.set(-0.95, 0, -1.2);
    bowR.rotation.y = 0.46;
    this.bowWaveGroup.add(bowR);
    hullRoot.add(this.bowWaveGroup);

    // Sculpted curved wooden galleon hull (cached shared geometry + cached EdgesGeometry!)
    const hull = new THREE.Mesh(sg.hull, this.hullMat);
    hull.position.set(0, -0.04, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    addInkEdges(hull, 36);
    hullRoot.add(hull);

    // Sculpted gunwale strake & brass hawse-ring accent framing the waist
    const strake = new THREE.Mesh(sg.strake, plankAccentMat);
    strake.position.set(0, 0.62, -0.1);
    hullRoot.add(strake);

    const deck = new THREE.Mesh(sg.deck, deckMat);
    deck.position.set(0, 1.08, -0.05);
    deck.receiveShadow = true;
    hullRoot.add(deck);

    // Curved brass stern transom arch framing the captain's cabin
    const sternArch = new THREE.Mesh(sg.sternArch, CANNON_BRASS_MAT);
    sternArch.position.set(0, 1.92, -2.82);
    hullRoot.add(sternArch);

    const stern = new THREE.Mesh(
      sg.stern,
      toonMat(this.isPlayer ? 0x467988 : isBlue ? 0x5c8c99 : 0xb8523f)
    );
    stern.position.set(0, 1.48, -1.9);
    stern.castShadow = true;
    addInkEdges(stern);
    hullRoot.add(stern);

    // Warm glowing stern cabin transom windows + brass wheel & deck cargo barrels
    const cabinWinMat = glowMat(0xffd784, 2.2);
    for (const wx of [-0.55, 0, 0.55]) {
      const win = new THREE.Mesh(sg.cabinWin, cabinWinMat);
      win.position.set(wx, 1.54, -2.84);
      hullRoot.add(win);
    }
    const helmWheel = new THREE.Mesh(sg.helmWheel, CANNON_BRASS_MAT);
    helmWheel.position.set(0, 2.18, -1.12);
    hullRoot.add(helmWheel);
    const barrelMat = toonMat(0x875430, { surface: 'wood' });
    const deckBarrel = new THREE.Mesh(sg.deckBarrel, barrelMat);
    deckBarrel.position.set(0.65, 1.36, 1.35);
    hullRoot.add(deckBarrel);
    if (this.isPlayer) {
      if (isBow) {
        // Armored twin bow cheeks framing the front cannon turret
        const cheekMat = toonMat(0x0f766e, { surface: 'metal' });
        for (const side of [-1, 1]) {
          const cheek = new THREE.Mesh(sg.bowCheek, cheekMat);
          cheek.position.set(side * 1.12, 0.92, 2.6);
          cheek.rotation.y = side * -0.18;
          cheek.castShadow = true;
          addInkEdges(cheek);
          hullRoot.add(cheek);
        }
      } else {
        // Golden gilded bowsprit figurehead ornament on player flagship
        const figurehead = new THREE.Mesh(sg.figurehead, CANNON_BRASS_MAT);
        figurehead.scale.set(0.75, 1.15, 1.45);
        figurehead.position.set(0, 1.12, 4.78);
        hullRoot.add(figurehead);
      }
    }

    const lanternPositions = this.isPlayer ? [-0.65, 0.65] : [0];
    const lanternMat = glowMat(0xffe49e, 3.0);
    for (const lx of lanternPositions) {
      const lBox = new THREE.Mesh(sg.lanternBox, lanternMat);
      lBox.position.set(lx, 2.08, -2.85);
      hullRoot.add(lBox);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getSoftGlowTexture(),
          color: 0xffdf8c,
          transparent: true,
          opacity: this.isPlayer ? 0.9 : 0.6,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      glow.scale.set(this.isPlayer ? 2.1 : 1.5, this.isPlayer ? 2.1 : 1.5, 1);
      glow.position.set(lx, 2.08, -2.9);
      hullRoot.add(glow);
    }

    const railL = new THREE.Mesh(sg.rail, trimMat);
    railL.position.set(1.18, 1.16, 0);
    addInkEdges(railL);
    hullRoot.add(railL);
    const railR = railL.clone();
    railR.position.x = -1.18;
    hullRoot.add(railR);

    const bowsprit = new THREE.Mesh(sg.bowsprit, darkWoodMat);
    bowsprit.rotation.x = Math.PI / 2 - 0.28;
    bowsprit.position.set(0, 1.32, 4.4);
    hullRoot.add(bowsprit);

    this.sails = [];
    const mastConfigs = [
      { z: 0.45, height: 5.7, sailW: 3.15, sailH: 2.85, sailY: 3.25, hasCrowsNest: true },
      { z: -1.4, height: 4.4, sailW: 2.35, sailH: 2.1, sailY: 2.8, hasCrowsNest: false },
    ];

    for (let mi = 0; mi < mastConfigs.length; mi++) {
      const m = mastConfigs[mi];
      const mast = new THREE.Mesh(sg.masts[mi], darkWoodMat);
      mast.position.set(0, 1.0 + m.height * 0.5, m.z);
      mast.castShadow = true;
      hullRoot.add(mast);

      if (m.hasCrowsNest) {
        const nest = new THREE.Mesh(sg.crowsNest, darkWoodMat);
        nest.position.set(0, 5.35, m.z);
        addInkEdges(nest, 35);
        hullRoot.add(nest);
      }

      const yard = new THREE.Mesh(sg.yards[mi], darkWoodMat);
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, m.sailY + m.sailH * 0.48, m.z + 0.12);
      hullRoot.add(yard);

      const sail = new THREE.Mesh(sg.sails[mi], sailMat);
      sail.position.set(0, m.sailY, m.z + 0.22);
      sail.castShadow = true;
      addInkEdges(sail, 42);
      hullRoot.add(sail);
      this.sails.push(sail);
    }

    // Triangular fore-staysail (jib) bridging bowsprit to foremast for classic tall-ship silhouette
    this.jibSail = new THREE.Mesh(sg.jib, sailMat);
    this.jibSail.castShadow = true;
    hullRoot.add(this.jibSail);

    hullRoot.add(new THREE.LineSegments(sg.rigging, RIGGING_MAT));

    // Segmented cloth masthead pennant that flutters smoothly in the wind!
    const penSegs = 6;
    const penLen = 1.85;
    const penVerts = [];
    const penIndices = [];
    for (let i = 0; i <= penSegs; i++) {
      const f = i / penSegs;
      const halfH = 0.26 * (1 - f * 0.88);
      const z = -f * penLen;
      penVerts.push(0, halfH, z, 0, -halfH, z);
      if (i < penSegs) {
        const a = i * 2;
        penIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.pennantGeo = new THREE.BufferGeometry();
    this.pennantGeo.setAttribute('position', new THREE.Float32BufferAttribute(penVerts, 3));
    this.pennantGeo.setIndex(penIndices);
    this.pennantGeo.computeVertexNormals();
    const pennantMat = toonMat(trimColor, { surface: 'cloth', side: THREE.DoubleSide });
    const pennant = new THREE.Mesh(this.pennantGeo, pennantMat);
    pennant.position.set(0, 6.65, 0.45);
    hullRoot.add(pennant);

    if (this.isPlayer) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf5efe0,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(sg.playerRing, ringMat);
      halo.position.y = 0.17;
      group.add(halo);
    }

    this.cannonGroup = new THREE.Group();
    hullRoot.add(this.cannonGroup);
    this._rebuildCannons();

    return group;
  }

  _rebuildCannons() {
    while (this.cannonGroup.children.length > 0) {
      this.cannonGroup.remove(this.cannonGroup.children[0]);
    }
    this.bowChargeRing = null;
    this.bowChargeMat = null;
    const cannonScale = BASE_SHIP_STATS.cannonScale || 1.0;

    if (this.isBowCannonShip()) {
      // Heavy front bow-mounted cannon turret pointing straight ahead (+Z)
      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.88, 1.05, 0.65, 8),
        toonMat(0x1e293b, { surface: 'metal' })
      );
      pedestal.position.set(0, 1.32, 2.35);
      pedestal.scale.setScalar(cannonScale);
      pedestal.castShadow = true;
      addInkEdges(pedestal, 30);
      this.cannonGroup.add(pedestal);

      const mount = new THREE.Group();
      mount.position.set(0, 1.62, 2.35);
      mount.rotation.set(-0.18, -Math.PI / 2, 0); // Aim local +X straight ahead along +Z
      mount.scale.setScalar(cannonScale * 1.65);

      const barrel = new THREE.Mesh(CANNON_BARREL_GEO, CANNON_MAT);
      barrel.position.set(0.55, 0, 0);
      barrel.castShadow = true;
      addInkEdges(barrel, 35);
      mount.add(barrel);

      const muzzle = new THREE.Mesh(CANNON_MUZZLE_GEO, CANNON_BRASS_MAT);
      muzzle.position.set(1.28, 0, 0);
      addInkEdges(muzzle, 35);
      mount.add(muzzle);

      this.bowChargeMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
        roughness: 0.15,
        metalness: 0.3,
      });
      const chargeRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.36, 0.085, 8, 18),
        this.bowChargeMat
      );
      chargeRing.rotation.y = Math.PI / 2;
      chargeRing.position.set(0.88, 0, 0);
      mount.add(chargeRing);
      this.bowChargeRing = chargeRing;

      // Energy-sucking charge vortex anchored right at the bow cannon muzzle
      const vfx = new THREE.Group();
      vfx.position.set(1.38, 0, 0);
      vfx.visible = false;

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0x38f8ff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), coreMat);
      vfx.add(coreMesh);

      const haloMat = new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: 0x38f8ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const haloSprite = new THREE.Sprite(haloMat);
      haloSprite.scale.set(2.2, 2.2, 1);
      vfx.add(haloSprite);

      // 14 glowing energy orbs spiraling inward straight into the muzzle
      this.bowSuckParticles = [];
      const orbGeo = new THREE.SphereGeometry(0.11, 6, 6);
      for (let i = 0; i < 14; i++) {
        const pMat = new THREE.MeshBasicMaterial({
          color: 0x38f8ff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const pMesh = new THREE.Mesh(orbGeo, pMat);
        vfx.add(pMesh);
        this.bowSuckParticles.push({
          mesh: pMesh,
          mat: pMat,
          phase: i / 14 + Math.random() * 0.08,
          angle: Math.random() * Math.PI * 2,
          axial: (Math.random() - 0.35) * 1.6,
        });
      }

      // 2 inward-contracting suction shockwave rings
      this.bowSuckRings = [];
      const srGeo = new THREE.TorusGeometry(0.75, 0.048, 6, 22);
      srGeo.rotateY(Math.PI / 2);
      for (let i = 0; i < 2; i++) {
        const srMat = new THREE.MeshBasicMaterial({
          color: 0x38f8ff,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const srMesh = new THREE.Mesh(srGeo, srMat);
        srMesh.position.set(0.12 * i, 0, 0);
        vfx.add(srMesh);
        this.bowSuckRings.push({ mesh: srMesh, mat: srMat });
      }

      mount.add(vfx);
      this.bowChargeVfx = vfx;
      this.bowChargeCore = coreMesh;
      this.bowChargeCoreMat = coreMat;
      this.bowChargeHalo = haloSprite;
      this.bowChargeHaloMat = haloMat;

      this.cannonGroup.add(mount);
      return;
    }

    const count = this.getCannonCount();
    const span = Math.min(4.2, 1.4 + count * 0.45);
    const buildCannonSide = (sideSign, z) => {
      const gunport = new THREE.Mesh(GUNPORT_GEO, GUNPORT_MAT);
      gunport.position.set(sideSign * 1.18, 0.98, z);
      gunport.scale.setScalar(cannonScale);
      this.cannonGroup.add(gunport);

      const mount = new THREE.Group();
      mount.position.set(sideSign * 1.16, 1.02, z);
      mount.rotation.z = sideSign * 0.16; // Slight heroic upward tilt
      mount.scale.setScalar(cannonScale);

      const barrel = new THREE.Mesh(CANNON_BARREL_GEO, CANNON_MAT);
      barrel.position.set(sideSign * 0.52, 0, 0);
      barrel.castShadow = true;
      addInkEdges(barrel, 35);
      mount.add(barrel);

      const muzzle = new THREE.Mesh(CANNON_MUZZLE_GEO, CANNON_BRASS_MAT);
      muzzle.position.set(sideSign * 1.24, 0, 0);
      addInkEdges(muzzle, 35);
      mount.add(muzzle);

      this.cannonGroup.add(mount);
    };

    for (let i = 0; i < count; i++) {
      const z = count === 1 ? 0 : -span * 0.5 + (i / (count - 1)) * span;
      buildCannonSide(1, z);
      buildCannonSide(-1, z);
    }
  }

  _buildAimGuides() {
    this.aimGuides = new THREE.Group();
    this.aimGuides.position.copy(this.position);
    this.aimGuides.quaternion.copy(this.surfaceQuat);
    this.aimGuides.visible = false;
    this.scene.add(this.aimGuides);
    this._rebuildAimGuides();
  }

  // Curve any flat XZ BufferGeometry onto the ocean sphere!
  _curveGeometryToSphere(geo, lift, R) {
    const pos = geo.attributes.position;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      projectLocalToSphere(pos.getX(i), pos.getZ(i), lift, R, p);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    pos.needsUpdate = true;
    geo.computeBoundingSphere();
    return geo;
  }

  _rebuildAimGuides() {
    if (!this.aimGuides) return;
    while (this.aimGuides.children.length > 0) {
      const child = this.aimGuides.children[0];
      this.aimGuides.remove(child);
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }

    const R = getPlanetRadius();
    const blastR = this.getBlastRadius();
    const DOT_COUNT = 16;

    const buildTrajectorySide = () => {
      const group = new THREE.Group();
      group.visible = false;

      const dotMat = new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const dotGeo = new THREE.SphereGeometry(0.36, 8, 8);
      const dots = [];
      for (let i = 0; i < DOT_COUNT; i++) {
        const m = new THREE.Mesh(dotGeo, dotMat);
        group.add(m);
        dots.push(m);
      }

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const landingGroup = new THREE.Group();
      const ringGeo = new THREE.RingGeometry(Math.max(0.5, blastR - 0.35), blastR, 32);
      ringGeo.rotateX(-Math.PI / 2);
      this._curveGeometryToSphere(ringGeo, 0.04, R);
      landingGroup.add(new THREE.Mesh(ringGeo, ringMat));

      const fillGeo = new THREE.CircleGeometry(blastR, 28);
      fillGeo.rotateX(-Math.PI / 2);
      this._curveGeometryToSphere(fillGeo, 0.02, R);
      landingGroup.add(new THREE.Mesh(fillGeo, fillMat));

      const centerDotGeo = new THREE.CircleGeometry(0.52, 12);
      centerDotGeo.rotateX(-Math.PI / 2);
      landingGroup.add(new THREE.Mesh(centerDotGeo, ringMat));

      group.add(landingGroup);
      this.aimGuides.add(group);
      return { group, dots, dotMat, ringMat, fillMat, landingGroup };
    };

    this.portTrajectory = buildTrajectorySide();
    this.starboardTrajectory = buildTrajectorySide();
    this.bowTrajectory = buildTrajectorySide();

    // Visible red Cancel Ring + "✕ CANCEL" badge when dragging cursor back onto your flagship
    const cancelGroup = new THREE.Group();
    cancelGroup.visible = false;
    const cancelRingGeo = new THREE.RingGeometry(3.45, 4.0, 36);
    cancelRingGeo.rotateX(-Math.PI / 2);
    this._curveGeometryToSphere(cancelRingGeo, 0.08, R);
    cancelGroup.add(
      new THREE.Mesh(
        cancelRingGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff5a5f,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
    );
    const cancelFillGeo = new THREE.CircleGeometry(3.45, 32);
    cancelFillGeo.rotateX(-Math.PI / 2);
    this._curveGeometryToSphere(cancelFillGeo, 0.05, R);
    cancelGroup.add(
      new THREE.Mesh(
        cancelFillGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff5a5f,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
    );
    const cc = document.createElement('canvas');
    cc.width = 220;
    cc.height = 72;
    const cctx = cc.getContext('2d');
    cctx.fillStyle = 'rgba(69, 10, 10, 0.88)';
    cctx.strokeStyle = '#ff6b6b';
    cctx.lineWidth = 4;
    cctx.beginPath();
    cctx.roundRect(8, 8, cc.width - 16, cc.height - 16, 16);
    cctx.fill();
    cctx.stroke();
    cctx.font = 'bold 30px Consolas, monospace';
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    cctx.fillStyle = '#fecaca';
    cctx.fillText('✕ CANCEL', cc.width / 2, cc.height / 2 + 1);
    const cancelTex = new THREE.CanvasTexture(cc);
    const cancelSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cancelTex,
        transparent: true,
        depthTest: false,
        toneMapped: false,
      })
    );
    cancelSprite.position.set(0, 6.2, 0);
    cancelSprite.scale.set(6.8, 2.25, 1);
    cancelGroup.add(cancelSprite);
    this.aimGuides.add(cancelGroup);
    this.cancelGuide = cancelGroup;
  }

  _buildStunVisual() {
    const g = new THREE.Group();
    g.position.set(0, 6.2, 0);
    g.visible = false;

    const ringGeo = new THREE.TorusGeometry(1.55, 0.08, 6, 24);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    });
    g.add(new THREE.Mesh(ringGeo, ringMat));

    const starGeo = new THREE.OctahedronGeometry(0.38, 0);
    const starMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      toneMapped: false,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const star = new THREE.Mesh(starGeo, starMat);
      star.position.set(Math.cos(a) * 1.55, 0.1, Math.sin(a) * 1.55);
      g.add(star);
    }

    this.mesh.add(g);
    this.stunVisual = g;
  }

  _buildElectricShockVisual() {
    const g = new THREE.Group();
    g.visible = false;
    this._shockBolts = [];
    this._shockRings = [];
    this._shockSparks = [];

    const segs = 8;
    const boltColors = [0x38f8ff, 0xe0faff, 0x38f8ff, 0xfef08a, 0x22d3ee, 0xffffff];
    for (let i = 0; i < boltColors.length; i++) {
      const positions = new Float32Array(segs * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: boltColors[i],
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 9;
      g.add(line);
      this._shockBolts.push({ line, geo, mat, positions, segs });
    }

    // Two tilted electric cage rings crackling around the hull
    for (let i = 0; i < 2; i++) {
      const rGeo = new THREE.TorusGeometry(i === 0 ? 3.25 : 2.55, 0.085, 6, 26);
      const rMat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0x38f8ff : 0xfef08a,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.position.set(0, 2.25 + i * 0.7, 0.25);
      ring.rotation.set(i === 0 ? Math.PI * 0.42 : -Math.PI * 0.34, i * 1.1, i * 0.7);
      ring.renderOrder = 9;
      g.add(ring);
      this._shockRings.push({ ring, mat: rMat });
    }

    // Three crackling glow sprites popping along the hull & masts
    for (let i = 0; i < 3; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: i === 1 ? 0xfef08a : 0x38f8ff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sp = new THREE.Sprite(sMat);
      sp.scale.set(2.8, 2.8, 1);
      sp.renderOrder = 11;
      g.add(sp);
      this._shockSparks.push({ sprite: sp, mat: sMat });
    }

    this.mesh.add(g);
    this.electricShockVisual = g;
  }

  _refreshShockBolts() {
    if (!this._shockBolts || this._shockBolts.length === 0) return;
    for (let bi = 0; bi < this._shockBolts.length; bi++) {
      const bolt = this._shockBolts[bi];
      const pos = bolt.positions;
      const a0 = Math.random() * Math.PI * 2;
      const a1 = a0 + (Math.random() < 0.5 ? 1 : -1) * (1.2 + Math.random() * 1.6);
      const r0 = 1.15 + Math.random() * 1.4;
      const r1 = 0.85 + Math.random() * 1.65;
      const y0 = 0.4 + Math.random() * 2.2;
      const y1 = 2.6 + Math.random() * 4.2;
      const zStretch = 1.45;
      for (let i = 0; i < bolt.segs; i++) {
        const t = i / (bolt.segs - 1);
        const a = a0 + (a1 - a0) * t;
        const r = r0 + (r1 - r0) * t;
        const jitter = i === 0 || i === bolt.segs - 1 ? 0.15 : 0.95;
        pos[i * 3] = Math.cos(a) * r + (Math.random() - 0.5) * jitter;
        pos[i * 3 + 1] = y0 + (y1 - y0) * t + (Math.random() - 0.5) * jitter * 0.9;
        pos[i * 3 + 2] = Math.sin(a) * r * zStretch + 0.35 + (Math.random() - 0.5) * jitter;
      }
      bolt.geo.attributes.position.needsUpdate = true;
    }
  }

  _updateElectricShockVisual(dt, time) {
    if (!this.electricShockVisual) return;
    const on = this.electricStunTimer > 0;
    this.electricShockVisual.visible = on;
    if (!on) return;

    this._shockArcTimer -= dt;
    if (this._shockArcTimer <= 0) {
      this._shockArcTimer = 0.055;
      this._refreshShockBolts();
      for (const sp of this._shockSparks) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.6 + Math.random() * 1.85;
        sp.sprite.position.set(
          Math.cos(a) * r,
          0.9 + Math.random() * 4.8,
          Math.sin(a) * r * 1.45 + 0.25
        );
        const sc = 1.6 + Math.random() * 2.2;
        sp.sprite.scale.set(sc, sc, 1);
        sp.mat.opacity = 0.5 + Math.random() * 0.5;
      }
    }

    const r0 = this._shockRings[0];
    const r1 = this._shockRings[1];
    if (r0) {
      r0.ring.rotation.z = time * 6.5;
      r0.ring.rotation.x = Math.PI * 0.42 + Math.sin(time * 18) * 0.28;
      r0.mat.opacity = 0.35 + Math.abs(Math.sin(time * 24)) * 0.55;
    }
    if (r1) {
      r1.ring.rotation.z = -time * 8.2;
      r1.ring.rotation.y = Math.cos(time * 16) * 0.45;
      r1.mat.opacity = 0.28 + Math.abs(Math.cos(time * 28)) * 0.52;
    }
  }

  _buildEnergyRing() {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 160;
    this.energyCanvas = canvas;
    this.energyCtx = canvas.getContext('2d');
    this.energyTex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.MeshBasicMaterial({
      map: this.energyTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const s = this.isPlayer ? 9.4 : 7.8;
    const planeGeo = new THREE.PlaneGeometry(s, s);
    planeGeo.rotateX(-Math.PI / 2);
    // Grounded diegetic keel ring lying flat on the ocean plane (never blocks hull or sails!)
    this.energySprite = new THREE.Mesh(planeGeo, mat);
    this.energySprite.position.set(0, 0.24, 0.15);
    this.energySprite.renderOrder = 4;
    this.mesh.add(this.energySprite);
    this._updateEnergyRing();
  }

  _updateEnergyRing() {
    if (!this.energyCtx) return;
    const ctx = this.energyCtx;
    const size = this.energyCanvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const r = 64;
    ctx.clearRect(0, 0, size, size);

    const ratio = Math.max(0, Math.min(1, this.hp / this.maxHp));

    // Subtle dark backing ring in camera space
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(8, 22, 30, 0.48)';
    ctx.lineWidth = 8;
    ctx.stroke();

    if (ratio > 0.005) {
      let color;
      if (this.hitFlash > 0.14) {
        color = '#ffe4e6';
      } else if (this.team === 'blue') {
        color = ratio > 0.55 ? '#5eead4' : ratio > 0.25 ? '#facc15' : '#ff4757';
      } else {
        color = ratio > 0.45 ? '#fbbf24' : '#ef4444';
      }

      const start = -Math.PI / 2;
      const end = start + Math.PI * 2 * ratio;

      ctx.beginPath();
      ctx.arc(cx, cy, r, start, end);
      ctx.strokeStyle = color;
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    this.energyTex.needsUpdate = true;
  }

  _buildHealthBar() {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 16;
    this.hpCanvas = canvas;
    this.hpCtx = canvas.getContext('2d');
    this.hpTex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: this.hpTex, depthTest: false });
    this.hpBar = new THREE.Sprite(mat);
    this.hpBar.scale.set(4.2, 0.7, 1);
    this.hpBar.position.set(0, 7.6, 0);
    this.mesh.add(this.hpBar);
    this._updateHealthBar();
  }

  _updateHealthBar() {
    if (!this.hpCtx) return;
    const ctx = this.hpCtx;
    const w = this.hpCanvas.width;
    const h = this.hpCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const ratio = Math.max(0, this.hp / this.maxHp);
    ctx.fillStyle = 'rgba(6, 18, 34, 0.75)';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = this.team === 'blue' ? '#38bdf8' : ratio > 0.45 ? '#facc15' : '#ef4444';
    ctx.fillRect(3, 3, (w - 6) * ratio, h - 6);

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    this.hpTex.needsUpdate = true;
  }

  _updateDamageSmoke(dt) {
    const hpRatio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    if (this.alive && hpRatio < 0.45) {
      const rate = hpRatio < 0.25 ? 0.16 : 0.3;
      this.damageSmokeTimer += dt;
      if (this.damageSmokeTimer >= rate && this.damageSmoke.length < 10) {
        this.damageSmokeTimer = 0;
        const isEmber = hpRatio < 0.25 && Math.random() < 0.32;
        const mat = new THREE.SpriteMaterial({
          map: isEmber ? getSoftGlowTexture() : getSprayTexture(),
          color: isEmber ? 0xff9436 : 0x3b3f44,
          transparent: true,
          opacity: isEmber ? 0.92 : 0.62,
          blending: isEmber ? THREE.AdditiveBlending : THREE.NormalBlending,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(mat);
        const startPos = this.position.clone().addScaledVector(this.up, 2.2);
        sp.position.copy(startPos);
        const s0 = isEmber ? 0.85 : 1.15 + Math.random() * 0.45;
        sp.scale.set(s0, s0, 1);
        this.scene.add(sp);
        this.damageSmoke.push({
          sprite: sp,
          vel: this.up
            .clone()
            .multiplyScalar(isEmber ? 4.4 : 2.9 + Math.random() * 1.1)
            .addScaledVector(this.forward, -1.2),
          age: 0,
          maxAge: isEmber ? 0.52 : 1.15,
          startScale: s0,
          startOpacity: mat.opacity,
          isEmber,
        });
      }
    }
    for (let i = this.damageSmoke.length - 1; i >= 0; i--) {
      const p = this.damageSmoke[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.damageSmoke.splice(i, 1);
      } else {
        const t = p.age / p.maxAge;
        p.sprite.position.addScaledVector(p.vel, dt);
        const sc = p.startScale * (p.isEmber ? 1 - t * 0.6 : 1 + t * 1.65);
        p.sprite.scale.set(sc, sc, 1);
        p.sprite.material.opacity = (1 - t) * p.startOpacity;
      }
    }
  }

  _clearTransientVfx() {
    if (this.wakeRibbon) this.wakeRibbon.clear();
    for (const p of this.damageSmoke) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.damageSmoke = [];
    for (const w of this.wakes) {
      this.scene.remove(w.mesh);
      w.mesh.material.dispose();
    }
    this.wakes = [];
    for (const s of this.splashShields) {
      this.scene.remove(s.group);
      for (const m of s.mats) m.dispose();
    }
    this.splashShields = [];
    for (const d of this.splashDrops) {
      this.scene.remove(d.mesh);
      d.mesh.material.dispose();
    }
    this.splashDrops = [];
  }

  deactivate() {
    this.alive = false;
    this.sinking = false;
    this.sinkTimer = 0;
    this.spawnSlot = null;
    this.spawnCluster = null;
    this.harborTarget = null;
    this.onTakeDamage = null;
    this.onDriftSplash = null;
    this._clearTransientVfx();
    if (this.stunVisual) this.stunVisual.visible = false;
    if (this.electricShockVisual) this.electricShockVisual.visible = false;
    for (const m of this.flashMaterials || []) {
      m.emissive?.setHex(0x000000);
    }
    this.mesh.visible = false;
  }

  reset(options = {}) {
    this.id = options.id ?? this.id;
    this.bomberMode = Boolean(options.bomberMode);
    if (isBoardMode()) {
      this.up.set(0, 1, 0);
      const p = options.pos || options.dir || new THREE.Vector3(0, 0, 0);
      this.position.set(p.x, 0, p.z);
      if (options.forward) {
        this.forward.set(options.forward.x, 0, options.forward.z);
        if (this.forward.lengthSq() < 1e-4) this.forward.set(0, 0, -1);
        else this.forward.normalize();
      } else {
        const a = Math.random() * Math.PI * 2;
        this.forward.set(Math.sin(a), 0, Math.cos(a));
      }
    } else {
      if (options.dir) this.up.copy(options.dir).normalize();
      else if (options.pos && options.pos.lengthSq() > 1e-4) this.up.copy(options.pos).normalize();
      else this.up.set(0, 1, 0);
      if (options.forward) {
        this.forward.copy(options.forward);
        this.forward.addScaledVector(this.up, -this.forward.dot(this.up));
        if (this.forward.lengthSq() < 1e-4) arbitraryTangent(this.up, this.forward);
        else this.forward.normalize();
      } else {
        this.forward.copy(arbitraryTangent(this.up));
      }
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }

    this.lastBoardHalf = getBoardHalfSize();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    this.speed = 0;
    this.throttle = this.isPlayer ? 0.5 : 0.75;
    this.turnInput = 0;
    this.heelAngle = 0;

    const prevCannons = this.levels.cannonCount;
    const ironMinRaw = Math.max(1, Math.round(BASE_SHIP_STATS.ironcladCannonMin ?? 4));
    const ironMaxRaw = Math.max(1, Math.round(BASE_SHIP_STATS.ironcladCannonMax ?? 6));
    const ironMin = Math.min(ironMinRaw, ironMaxRaw);
    const ironMax = Math.max(ironMinRaw, ironMaxRaw);
    const ironCannons = ironMin + Math.floor(Math.random() * (ironMax - ironMin + 1));
    const nextCannons = this.bomberMode ? 1 : this.isIronclad ? ironCannons : BASE_SHIP_STATS.cannonCount;

    this.levels.shipSpeed = 1;
    this.levels.fireRate = 1;
    this.levels.ballSpeed = 1;
    this.levels.cannonCount = nextCannons;
    this.levels.blastRadius = 1;
    this.levels.cannonRange = 1;
    this.levels.damage = 1;
    this.levels.maxHp = 1;
    this.levels.splashShield = 1;
    this.levels.bomberFire = 1;
    this.levels.bomberCount = 1;
    this.levels.timeBomb = 0;

    this.hasTimeBomb = false;
    this.activeBombs = 0;
    this.boostGauge = 0;
    this.boostInput = false;
    this.isBoosting = false;
    this.cargoSpeedMult = 1.0;
    this.difficultySpeedMult = options.difficultySpeedMult ?? 1.0;
    this.difficultyFireRateMult = options.difficultyFireRateMult ?? 1.0;
    this.clusterDamageMult = options.damageMult ?? 1.0;
    this.homePos = options.homePos ? options.homePos.clone() : null;
    this.clusterRadius = options.clusterRadius ?? 50;
    this.leashRadius = options.leashRadius ?? 0;
    this.aggroRange = options.aggroRange ?? 0;
    this.leashState = 'engaged';
    this.leashReturnTimer = 0;
    this.spawnSlot = null;
    this.spawnCluster = null;
    this.harborTarget = null;
    this.onTakeDamage = null;
    this.onDriftSplash = null;

    this.neonSpeedMult = 1.0;
    this.neonReloadMult = 1.0;
    this.neonDamageMult = 1.0;
    this.neonInfiniteBoost = false;
    this.neonBoostRechargeRate = 0;
    this.neonOverdriveActive = false;

    this.baseMaxHp = options.maxHp || BASE_SHIP_STATS.maxHp;
    this.maxHp = this.baseMaxHp;
    this.hp = this.maxHp;
    this.alive = true;
    this.sinking = false;
    this.sinkTimer = 0;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.electricStunTimer = 0;
    this._shockArcTimer = 0;
    this.invulnTimer = 0;
    this.godShieldTimer = 0;
    this.magnetTimer = 0;
    this.tailwindTimer = 0;

    this.portCooldown = 0;
    this.starboardCooldown = 0;
    this.bowCooldown = 0;
    this.portAimPower = 1.0;
    this.starboardAimPower = 1.0;
    this.bowAimPower = 0.08;
    this.hoveredSide = null;
    this.aimState.port = false;
    this.aimState.starboard = false;
    this.aimState.bow = false;
    this.aimState.cancel = false;

    this.wakeTimer = 0;
    this.damageSmokeTimer = 0;
    this.splashTimer = 0;
    this.turnAccumDeg = 0;
    this.turnAccumDir = 0;
    this.splashBurstElapsed = 0;
    this.splashCooldownTimer = 0;

    this.ai.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.ai.retargetTimer = Math.random() * 1.5;
    this.ai.targetId = null;
    this.ai.wanderSpin = (Math.random() - 0.5) * 0.4;

    this._clearTransientVfx();
    if (this.stunVisual) this.stunVisual.visible = false;
    if (this.electricShockVisual) this.electricShockVisual.visible = false;
    for (const m of this.flashMaterials || []) {
      m.emissive?.setHex(0x000000);
    }
    for (const child of this.mesh.children) {
      if (child === this.stunVisual || child === this.electricShockVisual || child === this.aimGuides) continue;
      child.visible = true;
    }

    if (prevCannons !== nextCannons) {
      this._rebuildCannons();
    }
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.surfaceQuat);
    this.mesh.visible = true;
    this._updateEnergyRing();
    this._updateHealthBar();
  }

  dispose() {
    this._clearTransientVfx();
    if (this.wakeRibbon) {
      this.wakeRibbon.dispose();
      this.wakeRibbon = null;
    }
    if (this.pennantGeo) this.pennantGeo.dispose();
    this.scene.remove(this.mesh);
    if (this.aimGuides) {
      this.scene.remove(this.aimGuides);
    }
    if (this.hpTex) this.hpTex.dispose();
    if (this.energyTex) this.energyTex.dispose();
  }
}
