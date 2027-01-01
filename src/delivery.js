import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS, getDifficultyCurveValue } from './config.js';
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
  rotateAroundUp,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const UBER_CASH_STORAGE_KEY = 'broadside_uber_cash_v1';
const _tmpVec = new THREE.Vector3();
const _awayVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

const RING_GEO = new THREE.RingGeometry(0.82, 1.0, 32);
RING_GEO.rotateX(-Math.PI / 2);
const DISC_GEO = new THREE.CircleGeometry(1.0, 32);
DISC_GEO.rotateX(-Math.PI / 2);
const PARTICLE_GEO = new THREE.BoxGeometry(0.45, 0.45, 0.45);

function buildCargoCrateMesh(isVip = false) {
  const g = new THREE.Group();

  // Floating timber raft base
  const raft = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 0.42, 2.5),
    toonMat(0x7c5132, { surface: 'wood' })
  );
  raft.position.y = 0.22;
  raft.castShadow = true;
  addInkEdges(raft, 30);
  g.add(raft);

  // Main wooden cargo crate (Crimson-red chest for VIP vs warm wood)
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 1.55, 1.9),
    toonMat(isVip ? 0xb91c1c : 0xc98a42, { surface: 'wood' })
  );
  box.position.y = 1.15;
  if (isVip) box.scale.setScalar(1.08);
  box.castShadow = true;
  addInkEdges(box, 30);
  g.add(box);

  // Brass straps
  const strapMat = toonMat(isVip ? 0xfef08a : 0xf5c542, { surface: 'metal' });
  const strap1 = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.22, 1.98), strapMat);
  strap1.position.y = 1.55;
  g.add(strap1);
  const strap2 = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.22, 1.98), strapMat);
  strap2.position.y = 0.75;
  g.add(strap2);

  // Signal mast + bright pennant so crates are easy to spot
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6),
    toonMat(0x5a3b24, { surface: 'wood' })
  );
  mast.position.set(0.55, 2.7, 0.55);
  g.add(mast);

  const flagMat = new THREE.MeshBasicMaterial({
    color: isVip ? 0xf43f5e : 0xfacc15,
    side: THREE.DoubleSide,
  });
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.55), flagMat);
  flag.position.set(1.08, 3.45, 0.55);
  g.add(flag);

  // Water ring
  const ringMat = new THREE.MeshBasicMaterial({
    color: isVip ? 0xf43f5e : 0xfde047,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.position.y = 0.14;
  ring.scale.setScalar(2.15);
  g.add(ring);

  // Floating bonus badge above carried cargo (hidden until towed as extra or VIP)
  const bc = document.createElement('canvas');
  bc.width = 160;
  bc.height = 64;
  const bctx = bc.getContext('2d');
  const bonusTex = new THREE.CanvasTexture(bc);
  const bonusMat = new THREE.SpriteMaterial({
    map: bonusTex,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  const bonusSprite = new THREE.Sprite(bonusMat);
  bonusSprite.position.set(0, 4.75, 0);
  bonusSprite.scale.set(3.8, 1.52, 1);
  bonusSprite.visible = false;
  g.add(bonusSprite);

  let lastBonusKey = '';
  const setBonusLabel = (text, color = '#fde047') => {
    if (!text) {
      if (bonusSprite.visible) bonusSprite.visible = false;
      lastBonusKey = '';
      return;
    }
    const key = `${text}|${color}`;
    bonusSprite.visible = true;
    if (key === lastBonusKey) return;
    lastBonusKey = key;

    bctx.clearRect(0, 0, bc.width, bc.height);
    bctx.fillStyle = 'rgba(10, 22, 26, 0.88)';
    bctx.strokeStyle = color;
    bctx.lineWidth = 4;
    bctx.beginPath();
    bctx.roundRect(6, 6, bc.width - 12, bc.height - 12, 16);
    bctx.fill();
    bctx.stroke();

    bctx.font = 'bold 30px Consolas, monospace';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillStyle = color;
    bctx.fillText(text, bc.width / 2, bc.height / 2 + 1);
    bonusTex.needsUpdate = true;
  };

  g.scale.setScalar(1.5);
  return { group: g, flag, flagMat, ring, ringMat, bonusSprite, setBonusLabel };
}

function buildSpeedBoostMesh() {
  const g = new THREE.Group();

  // Floating cyan turbine buoy
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.25, 0.45, 12),
    toonMat(0x0ea5e9, { surface: 'metal' })
  );
  base.position.y = 0.25;
  addInkEdges(base, 35);
  g.add(base);

  // Spinning electric-cyan diamond core
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x38f8ff,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.3,
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), coreMat);
  core.position.y = 1.65;
  core.castShadow = true;
  g.add(core);

  // Outer glowing ring
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38f8ff,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.position.y = 0.16;
  ring.scale.setScalar(2.35);
  g.add(ring);

  g.scale.setScalar(1.5);
  return { group: g, core, ring, ringMat };
}

function buildTimeExtendMesh(seconds) {
  const g = new THREE.Group();

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.2, 0.42, 12),
    toonMat(0x65a30d, { surface: 'metal' })
  );
  base.position.y = 0.24;
  addInkEdges(base, 35);
  g.add(base);

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xa3e635,
    emissive: 0x65a30d,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    metalness: 0.25,
  });
  const core = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.24, 8, 18), coreMat);
  core.position.y = 1.65;
  core.castShadow = true;
  g.add(core);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xa3e635,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.position.y = 0.16;
  ring.scale.setScalar(2.25);
  g.add(ring);

  // Floating "+Xs" label above the buoy
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 72;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 42px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(10, 26, 16, 0.92)';
  ctx.strokeText(`+${seconds}s`, c.width / 2, c.height / 2);
  ctx.fillStyle = '#bef264';
  ctx.fillText(`+${seconds}s`, c.width / 2, c.height / 2);
  const labelTex = new THREE.CanvasTexture(c);
  const labelMat = new THREE.SpriteMaterial({
    map: labelTex,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  const label = new THREE.Sprite(labelMat);
  label.position.set(0, 3.35, 0);
  label.scale.set(3.2, 1.45, 1);
  g.add(label);

  g.scale.setScalar(1.5);
  return { group: g, core, ring, ringMat, labelTex, labelMat };
}

function createHarborCurtainTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0.0, 'rgba(52, 211, 153, 0.95)');
  g.addColorStop(0.28, 'rgba(52, 211, 153, 0.55)');
  g.addColorStop(0.65, 'rgba(250, 204, 21, 0.22)');
  g.addColorStop(1.0, 'rgba(250, 204, 21, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createHarborSignSprite() {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 116;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(31.8, 10.2, 1);

  const redraw = (ready, line1 = '⚓ NEED 0/3', line2 = '') => {
    ctx.clearRect(0, 0, c.width, c.height);
    // Pill background: Orange when unmet, Glowing Green when met
    ctx.fillStyle = ready ? 'rgba(6, 78, 59, 0.92)' : 'rgba(67, 20, 7, 0.90)';
    ctx.strokeStyle = ready ? '#4ade80' : '#fb923c';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(10, 10, c.width - 20, c.height - 20, 22);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (line2) {
      ctx.font = 'bold 27px Consolas, monospace';
      ctx.fillStyle = ready ? '#bbf7d0' : '#fed7aa';
      ctx.fillText(line1, c.width / 2, c.height * 0.36);

      ctx.font = 'bold 23px Consolas, monospace';
      ctx.fillStyle = ready ? '#fde047' : '#fda4af';
      ctx.fillText(line2, c.width / 2, c.height * 0.69);
    } else {
      ctx.font = 'bold 30px Consolas, monospace';
      ctx.fillStyle = ready ? '#bbf7d0' : '#fed7aa';
      ctx.fillText(line1, c.width / 2, c.height / 2 + 1);
    }
    tex.needsUpdate = true;
  };

  redraw(false, '⚓ NEED 0/3', '');
  return { sprite, redraw, lastReady: false, lastLine1: '⚓ NEED 0/3', lastLine2: '' };
}

function buildHarborZoneMesh(radius) {
  const g = new THREE.Group();

  // Translucent emerald-gold glowing water disc
  const discMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const disc = new THREE.Mesh(DISC_GEO, discMat);
  disc.position.y = 0.2;
  disc.scale.setScalar(radius);
  g.add(disc);

  // Thick high-contrast glowing outer ring (catches bloom!)
  const outerGeo = new THREE.RingGeometry(0.76, 1.0, 48);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);
  outerRing.position.y = 0.24;
  outerRing.scale.setScalar(radius);
  g.add(outerRing);

  // Rising glowing light-curtain cylinder around perimeter
  const curtainTex = createHarborCurtainTexture();
  const curtainMat = new THREE.MeshBasicMaterial({
    map: curtainTex,
    color: 0x6ee7b7,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const curtain = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 4.2, 48, 1, true),
    curtainMat
  );
  curtain.position.y = 2.15;
  g.add(curtain);

  // Two staggered expanding golden ripple rings
  const pulseMat1 = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const pulseRing1 = new THREE.Mesh(RING_GEO, pulseMat1);
  pulseRing1.position.y = 0.26;
  pulseRing1.scale.setScalar(radius * 0.5);
  g.add(pulseRing1);

  const pulseMat2 = pulseMat1.clone();
  const pulseRing2 = new THREE.Mesh(RING_GEO, pulseMat2);
  pulseRing2.position.y = 0.27;
  pulseRing2.scale.setScalar(radius * 0.8);
  g.add(pulseRing2);

  // 4 Harbor beacon buoys with bright bloom-lit lanterns
  const buoys = [];
  const buoyBodyMat = toonMat(0x059669, { surface: 'metal' });
  const lanternMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    toneMapped: false,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bg = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.58, 2.8, 8), buoyBodyMat);
    post.position.y = 1.3;
    post.castShadow = true;
    bg.add(post);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 10), lanternMat);
    lantern.position.y = 3.0;
    bg.add(lantern);
    bg.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    g.add(bg);
    buoys.push(bg);
  }

  // Floating sign beacon above center
  const sign = createHarborSignSprite();
  sign.sprite.position.set(0, 11.8, 0);
  g.add(sign.sprite);

  return {
    group: g,
    discMat,
    outerMat,
    curtain,
    curtainMat,
    pulseRing1,
    pulseMat1,
    pulseRing2,
    pulseMat2,
    buoys,
    buoyBodyMat,
    lanternMat,
    sign,
  };
}

export class DeliveryManager {
  constructor(
    scene,
    onToast,
    onHardWave,
    onTimeUp = null,
    onUiPulse = null,
    onStatPulse = null,
    onOrderComplete = null
  ) {
    this.scene = scene;
    this.onToast = onToast;
    this.onHardWave = onHardWave;
    this.onTimeUp = onTimeUp;
    this.onUiPulse = onUiPulse;
    this.onStatPulse = onStatPulse;
    this.onOrderComplete = onOrderComplete;

    this.active = false;
    this.score = 0;
    this.cash = this._loadStoredCash();
    this.shopOpen = false;
    this.permLevels = this._createDefaultPermLevels();
    this.buildingLevels = this._createDefaultBuildingLevels();
    this.deliveredTotal = 0;
    this.bestCombo = 0;
    this.turn = 1;
    this.requiredQuota = 3;
    this.requiredVipQuota = 0;
    this.orderTimeLimit = 45;
    this.orderTimeLeft = 45;
    this.timeUpTriggered = false;
    this.shortWarnCooldown = 0;
    this.fullWarnCooldown = 0;
    this.waveTimer = 45;

    this.harborUp = new THREE.Vector3(0, 1, 0);
    this.harborPos = new THREE.Vector3();
    this.harborRadius = 8.2;
    this.harborVisual = null;

    this.freeCrates = [];
    this.train = [];
    this.overflowCrates = [];
    this.deliveringCrates = [];
    this.cashingUpgrades = [];
    this.floatingTexts = [];
    this.boostPickups = [];
    this.timePickups = [];
    this.particles = [];
    this.enemyTows = new Map(); // ship.id -> { crate, ropeGeo, ropeMat, ropeLine }

    this.cargoSpawnTimer = 0;
    this.boostSpawnTimer = 0;

    // Tow rope line connecting ship -> cargo train
    this.ropeGeo = new THREE.BufferGeometry();
    this.ropeMat = new THREE.LineBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.9,
    });
    this.ropeLine = new THREE.Line(this.ropeGeo, this.ropeMat);
    this.ropeLine.visible = false;
    this.ropeLine.frustumCulled = false;
  }

  _computeHarborPose() {
    if (isBoardMode()) {
      const B = getBoardHalfSize();
      this.harborUp.set(0, 1, 0);
      this.harborPos.set(-B + 25.5, 0, -B + 25.5);
      return;
    }
    const R = getPlanetRadius();
    const isl = ISLANDS[0];
    const pole = new THREE.Vector3(0, 1, 0);
    const dirToPole = tangentDirection(isl.dir, pole, _tmpVec) || arbitraryTangent(isl.dir);
    const theta = (isl.radius + this.harborRadius + 2.5) / R;
    this.harborUp
      .copy(isl.dir)
      .multiplyScalar(Math.cos(theta))
      .addScaledVector(dirToPole, Math.sin(theta))
      .normalize();
    this.harborPos.copy(this.harborUp).multiplyScalar(R);
  }

  _syncHarborVisual() {
    if (!this.harborVisual) return;
    this.harborVisual.group.position.copy(this.harborPos);
    this.harborVisual.group.quaternion.setFromUnitVectors(UP_Y, this.harborUp);
  }

  _spawnArgToPose(pt) {
    if (isBoardMode()) {
      return {
        up: new THREE.Vector3(0, 1, 0),
        pos: new THREE.Vector3(pt.x, 0, pt.z),
        fwd: new THREE.Vector3(0, 0, -1),
      };
    }
    const up = pt.clone().normalize();
    const pos = up.clone().multiplyScalar(getPlanetRadius());
    const fwd = arbitraryTangent(up);
    return { up, pos, fwd };
  }

  _syncSurfaceItem(item, bob = 0, useForward = true) {
    if (isBoardMode()) {
      item.up.set(0, 1, 0);
      item.visual.group.position.set(item.position.x, bob, item.position.z);
      if (useForward) {
        item.visual.group.quaternion.setFromAxisAngle(UP_Y, Math.atan2(item.forward.x, item.forward.z));
      } else {
        item.visual.group.quaternion.identity();
      }
      return;
    }
    const R = getPlanetRadius();
    item.position.copy(item.up).multiplyScalar(R);
    item.visual.group.position.copy(item.up).multiplyScalar(R + bob);
    if (useForward) {
      setSurfaceQuaternion(item.up, item.forward, _tmpQuat);
      item.visual.group.quaternion.copy(_tmpQuat);
    } else {
      item.visual.group.quaternion.setFromUnitVectors(UP_Y, item.up);
    }
  }

  _updateTrailerFollow(c, leaderPos, leaderUp, targetDist, dt) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const stepDt = Math.min(0.05, Math.max(0.0001, dt));
    const elasticity = Math.max(0, Math.min(1, BASE_SHIP_STATS.uberCargoElasticity ?? 0.35));
    const swing = Math.max(0, Math.min(1, BASE_SHIP_STATS.uberCargoSwing ?? 0.55));
    if (!c.vel) c.vel = new THREE.Vector3();
    const prevX = c.position.x;
    const prevY = c.position.y;
    const prevZ = c.position.z;

    if (swing > 0.001) {
      const waterDrag = 4.6 - swing * 3.1;
      c.vel.multiplyScalar(Math.exp(-waterDrag * stepDt));
      if (board) c.vel.y = 0;
      else c.vel.addScaledVector(c.up, -c.vel.dot(c.up));
      if (c.vel.lengthSq() > 58 * 58) c.vel.setLength(58);
      c.position.addScaledVector(c.vel, stepDt);
    }

    const d = worldSurfaceDistance(leaderPos, c.position);
    const away = worldTangentDirection(leaderPos, leaderUp, c.position, _awayVec);

    if (away && d > 0.01) {
      if (elasticity <= 0.001) {
        if (d > targetDist) {
          c.position.set(
            leaderPos.x + away.x * targetDist,
            leaderPos.y + away.y * targetDist,
            leaderPos.z + away.z * targetDist
          );
          if (swing > 0.001) {
            const vRad = c.vel.dot(away);
            if (vRad > 0) c.vel.addScaledVector(away, -vRad);
          } else {
            c.vel.set(0, 0, 0);
          }
        } else if (d < targetDist * 0.72) {
          const push = (targetDist * 0.72 - d) * Math.min(1, stepDt * 6);
          c.position.addScaledVector(away, push);
        }
      } else {
        // Damped spring toward targetDist behind leader (higher elasticity = softer spring + lower damping)
        const stiffness = 85 - elasticity * 69;
        const damping = 14 - elasticity * 10.2;

        if (d > targetDist) {
          const desiredX = leaderPos.x + away.x * targetDist;
          const desiredY = leaderPos.y + away.y * targetDist;
          const desiredZ = leaderPos.z + away.z * targetDist;
          c.vel.x += (desiredX - c.position.x) * stiffness * stepDt;
          c.vel.y += (desiredY - c.position.y) * stiffness * stepDt;
          c.vel.z += (desiredZ - c.position.z) * stiffness * stepDt;
        } else if (d < targetDist * 0.72) {
          const pushDist = targetDist * 0.72 - d;
          c.vel.addScaledVector(away, pushDist * stiffness * 0.55 * stepDt);
        }

        const dampFactor = Math.exp(-damping * stepDt);
        c.vel.multiplyScalar(dampFactor);

        // Keep velocity tangent to surface and clamp to avoid slingshot spikes
        if (board) {
          c.vel.y = 0;
        } else {
          const radial = c.vel.dot(c.up);
          c.vel.addScaledVector(c.up, -radial);
        }
        const maxSpd = 65;
        if (c.vel.lengthSq() > maxSpd * maxSpd) {
          c.vel.setLength(maxSpd);
        }
        c.position.addScaledVector(c.vel, stepDt);
      }
    }

    if (swing > 0.001 && elasticity <= 0.001) {
      const vx = (c.position.x - prevX) / stepDt;
      const vy = (c.position.y - prevY) / stepDt;
      const vz = (c.position.z - prevZ) / stepDt;
      const blend = Math.min(1, stepDt * (8.5 - swing * 4.5));
      c.vel.x += (vx - c.vel.x) * blend;
      c.vel.y += (vy - c.vel.y) * blend;
      c.vel.z += (vz - c.vel.z) * blend;
      if (board) c.vel.y = 0;
      else c.vel.addScaledVector(c.up, -c.vel.dot(c.up));
    }

    if (board) {
      const B = getBoardHalfSize();
      const clampB = B - 3.2;
      const bastionX = -B + 7.5;
      const bastionZ = -B + 7.5;
      c.position.y = 0;
      c.position.x = Math.max(-clampB, Math.min(clampB, c.position.x));
      c.position.z = Math.max(-clampB, Math.min(clampB, c.position.z));
      const bdx = c.position.x - bastionX;
      const bdz = c.position.z - bastionZ;
      const bd = Math.hypot(bdx, bdz);
      if (bd < 16.0 && bd > 0.01) {
        c.position.x = bastionX + (bdx / bd) * 16.0;
        c.position.z = bastionZ + (bdz / bd) * 16.0;
      }
      c.up.set(0, 1, 0);
    } else {
      c.up.copy(c.position).normalize();
      for (const isl of ISLANDS) {
        const minDist = isl.radius + 2.2;
        if (surfaceDistance(c.up, isl.dir, R) < minDist) {
          const pushDir = tangentDirection(isl.dir, c.up, _tmpVec);
          if (pushDir) {
            const theta = minDist / R;
            c.up
              .copy(isl.dir)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(pushDir, Math.sin(theta))
              .normalize();
          }
        }
      }
      c.position.copy(c.up).multiplyScalar(R);
    }

    const toLeader = worldTangentDirection(c.position, c.up, leaderPos, _tmpVec);
    if (toLeader) {
      c.forward.lerp(toLeader, Math.min(1, dt * 8));
      c.forward.addScaledVector(c.up, -c.forward.dot(c.up));
      if (c.forward.lengthSq() > 1e-5) c.forward.normalize();
      else arbitraryTangent(c.up, c.forward);
    }
  }

  _loadStoredCash() {
    try {
      const raw = window.localStorage.getItem(UBER_CASH_STORAGE_KEY);
      if (raw === null) return 0;
      const parsed = Math.floor(Number(raw));
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  _saveStoredCash() {
    try {
      window.localStorage.setItem(
        UBER_CASH_STORAGE_KEY,
        String(Math.max(0, Math.floor(this.cash || 0)))
      );
    } catch {
      // Ignore storage quota/privacy mode errors
    }
  }

  setCash(amount) {
    const val = Math.floor(Number(amount) || 0);
    this.cash = Number.isFinite(val) ? Math.max(0, val) : 0;
    this._saveStoredCash();
    return this.cash;
  }

  addCash(delta) {
    return this.setCash((this.cash || 0) + (Number(delta) || 0));
  }

  _createDefaultBuildingLevels() {
    return {
      shipyard: 0,
      foundry: 0,
      sailmaker: 0,
      defense: 0,
      eco_market: 0,
      eco_garden: 0,
    };
  }

  _createDefaultPermLevels() {
    return {
      shipSpeed: 1,
      fireRate: 1,
      ballSpeed: 1,
      cannonCount: Math.max(1, Math.round(BASE_SHIP_STATS.cannonCount || 2)),
      blastRadius: 1,
      cannonRange: 1,
      damage: 1,
      maxHp: 1,
      splashShield: 1,
      maxCargo: 1,
    };
  }

  getMaxCargo() {
    const base = Math.max(5, Math.round(BASE_SHIP_STATS.uberMaxCargo || 7));
    const bonus = Math.max(0, (this.permLevels?.maxCargo || 1) - 1);
    return base + bonus;
  }

  start(findSafeSpawnDir, playerPos) {
    this.clear();
    this.active = true;
    this.score = 0;
    this.cash = this._loadStoredCash();
    this.shopOpen = false;
    this.permLevels = this._createDefaultPermLevels();
    this.buildingLevels = this._createDefaultBuildingLevels();
    this.deliveredTotal = 0;
    this.bestCombo = 0;
    this.turn = 1;
    this.requiredQuota = Math.max(1, this.getMaxCargo() - 4);
    this.requiredVipQuota = 0;
    this.shortWarnCooldown = 0;
    this.fullWarnCooldown = 0;
    const timingMult = getDifficultyCurveValue('spawnTiming', this.turn);
    this.waveTimer = Math.max(8, (BASE_SHIP_STATS.uberWaveInterval || 45) * timingMult);
    this.cargoSpawnTimer = 0;
    this.boostSpawnTimer = 0;

    this._computeHarborPose();
    this.harborVisual = buildHarborZoneMesh(this.harborRadius);
    this._syncHarborVisual();
    this.scene.add(this.harborVisual.group);
    this.scene.add(this.ropeLine);

    const targetCargo = Math.max(1, Math.round(BASE_SHIP_STATS.uberCargoCount || 8));
    for (let i = 0; i < targetCargo; i++) {
      this._spawnFreeCargo(findSafeSpawnDir, playerPos);
    }
    for (let i = 0; i < 2; i++) {
      this._spawnSpeedBoost(findSafeSpawnDir, playerPos);
    }
    this._resetOrderTimer(null, playerPos);
  }

  _computeOrderTimeLimit(player = null, startPosOverride = null, speedLvlOverride = null) {
    const startPos = startPosOverride || (player ? player.position : this.harborPos);
    const needed = Math.max(1, this.requiredQuota);
    const remaining = this.freeCrates.filter((c) => !c.isVip).map((c) => c.position);

    let cur = startPos;
    let routeDist = 0;
    const fallbackHop = isBoardMode() ? getBoardHalfSize() * 0.55 : getPlanetRadius() * 0.45;

    for (let step = 0; step < needed; step++) {
      if (remaining.length > 0) {
        let bestIdx = 0;
        let bestD = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const d = worldSurfaceDistance(cur, remaining[i]);
          if (d < bestD) {
            bestD = d;
            bestIdx = i;
          }
        }
        routeDist += bestD;
        cur = remaining[bestIdx];
        remaining.splice(bestIdx, 1);
      } else {
        routeDist += fallbackHop;
      }
    }
    routeDist += worldSurfaceDistance(cur, this.harborPos);

    const speedLvl =
      speedLvlOverride != null
        ? speedLvlOverride
        : player && player.levels
          ? player.levels.shipSpeed || 1
          : 1;
    const shipSpeed = Math.max(1.0, (BASE_SHIP_STATS.shipSpeed || 7.2) * (1 + (speedLvl - 1) * 0.14));
    const travelSec = routeDist / shipSpeed;

    const mult = Math.max(0.5, BASE_SHIP_STATS.uberTimeBufferMult ?? 1.25);
    const flat = Math.max(0, BASE_SHIP_STATS.uberTimeBufferFlat ?? 12);
    const vipSec = Math.max(0, BASE_SHIP_STATS.uberVipTimeSec ?? 10);
    return Math.max(10, Math.ceil(travelSec * mult + this.requiredVipQuota * vipSec + flat));
  }

  _resetOrderTimer(player = null, startPosOverride = null, speedLvlOverride = null) {
    this.orderTimeLimit = this._computeOrderTimeLimit(player, startPosOverride, speedLvlOverride);
    this.orderTimeLeft = this.orderTimeLimit;
    this.timeUpTriggered = false;
  }

  isReturnTimeUrgent(player) {
    if (!this.active || !player || !player.alive || this.orderTimeLeft <= 0) return false;
    const dist = Math.max(0, worldSurfaceDistance(player.position, this.harborPos) - this.harborRadius);
    const speedLvl = player.levels ? player.levels.shipSpeed || 1 : 1;
    const effSpeed = Math.max(
      1.0,
      (BASE_SHIP_STATS.shipSpeed || 7.2) * (1 + (speedLvl - 1) * 0.14) * (player.cargoSpeedMult || 1.0)
    );
    const timeToHarbor = dist / effSpeed;
    return this.orderTimeLeft <= Math.max(5.0, timeToHarbor * 1.3);
  }

  clear() {
    this.active = false;
    if (this.harborVisual) {
      this.scene.remove(this.harborVisual.group);
      this.harborVisual = null;
    }
    if (this.ropeLine.parent) {
      this.scene.remove(this.ropeLine);
    }
    this.ropeLine.visible = false;

    for (const c of this.freeCrates) this.scene.remove(c.visual.group);
    for (const c of this.train) this.scene.remove(c.visual.group);
    for (const oc of this.overflowCrates) this.scene.remove(oc.crate.visual.group);
    for (const dc of this.deliveringCrates) this.scene.remove(dc.crate.visual.group);
    for (const ft of this.floatingTexts) {
      this.scene.remove(ft.sprite);
      ft.tex.dispose();
      ft.mat.dispose();
    }
    for (const b of this.boostPickups) this.scene.remove(b.visual.group);
    for (const tp of this.timePickups) {
      this.scene.remove(tp.visual.group);
      tp.visual.labelTex.dispose();
      tp.visual.labelMat.dispose();
    }
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    this.freeCrates = [];
    this.train = [];
    this.overflowCrates = [];
    this.deliveringCrates = [];
    this.cashingUpgrades = [];
    this.floatingTexts = [];
    this.boostPickups = [];
    this.timePickups = [];
    this.particles = [];
    for (const tow of this.enemyTows.values()) {
      this.scene.remove(tow.crate.visual.group);
      this.scene.remove(tow.ropeLine);
      tow.ropeGeo.dispose();
      tow.ropeMat.dispose();
    }
    this.enemyTows.clear();
  }

  _rollNextOrder(turn) {
    const quota = Math.max(1, this.getMaxCargo() - 4);
    if (turn <= 1) return { quota, vipQuota: 0 };

    let vipQuota = 0;
    const maxEnemies = Math.max(0, Math.round(BASE_SHIP_STATS.enemyCount || 0));
    if (BASE_SHIP_STATS.enableEnemyShips && maxEnemies > 0 && Math.random() < 0.55) {
      vipQuota = turn >= 5 && quota >= 6 && Math.random() < 0.45 ? 2 : 1;
      vipQuota = Math.min(vipQuota, maxEnemies, quota);
    }
    return { quota, vipQuota };
  }

  getBasePoints(quota = this.requiredQuota) {
    const table = { 1: 5, 2: 10, 3: 15, 4: 26, 5: 40, 6: 60, 7: 85, 8: 115, 9: 150 };
    if (table[quota] != null) return table[quota];
    return quota > 9 ? 150 + (quota - 9) * 40 : Math.max(5, quota * 5);
  }

  getExtraCargoMultiplier(extraIndex) {
    if (extraIndex <= 1) return 1.5;
    if (extraIndex === 2) return 1.75;
    return 2.0;
  }

  getExtraCompoundedTotal(base, extra) {
    let total = base;
    for (let k = 1; k <= extra; k++) {
      const add = Math.floor(total * this.getExtraCargoMultiplier(k));
      total += add;
    }
    return total;
  }

  getTowedVipCount() {
    let v = 0;
    for (const c of this.train) if (c.isVip) v++;
    return v;
  }

  isOrderReady(carriedCount = this.train.length, vipCount = this.getTowedVipCount()) {
    return carriedCount >= this.requiredQuota && vipCount >= this.requiredVipQuota;
  }

  calculatePayout(carriedCount = this.train.length, vipCount = this.getTowedVipCount()) {
    if (!this.isOrderReady(carriedCount, vipCount)) return 0;
    const base = this.getBasePoints(this.requiredQuota);
    const extra = Math.max(0, carriedCount - this.requiredQuota);
    const totalWithExtra = this.getExtraCompoundedTotal(base, extra);
    const vipBonus = BASE_SHIP_STATS.uberVipBonus ?? 0.3;
    const vipMult = 1 + vipCount * vipBonus;
    return Math.round(totalWithExtra * vipMult);
  }

  flushPendingScore() {
    if (!this.active) return;
    for (const dc of this.deliveringCrates) {
      this.score += dc.pts;
      this.addCash(dc.pts);
      this.scene.remove(dc.crate.visual.group);
    }
    this.deliveringCrates = [];
    for (const cu of this.cashingUpgrades) {
      this.score += cu.pts;
      this.addCash(cu.cash);
    }
    this.cashingUpgrades = [];
  }

  _spawnFloatingPoint(pos, pts, isVip = false) {
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = 96;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    const text = isVip ? `+${pts} ★` : `+${pts}`;
    ctx.font = 'bold 52px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(6, 24, 34, 0.92)';
    ctx.strokeText(text, c.width / 2, c.height / 2);
    ctx.fillStyle = isVip ? '#fde047' : '#4ade80';
    ctx.fillText(text, c.width / 2, c.height / 2);

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    const up = isBoardMode() ? UP_Y.clone() : pos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const basePos = pos
      .clone()
      .addScaledVector(up, 4.2)
      .addScaledVector(t1, (Math.random() - 0.5) * 4.5)
      .addScaledVector(t2, (Math.random() - 0.5) * 4.5);
    sprite.position.copy(basePos);
    sprite.scale.set(11.5, 4.6, 1);
    this.scene.add(sprite);

    this.floatingTexts.push({
      sprite,
      tex,
      mat,
      basePos,
      up,
      age: 0,
      maxAge: 1.15,
    });
  }

  _spawnFloatingLabel(pos, text, color = '#facc15') {
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 96;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    ctx.font = 'bold 44px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(6, 24, 34, 0.94)';
    ctx.strokeText(text, c.width / 2, c.height / 2);
    ctx.fillStyle = color;
    ctx.fillText(text, c.width / 2, c.height / 2);

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    const up = isBoardMode() ? UP_Y.clone() : pos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const basePos = pos
      .clone()
      .addScaledVector(up, 5.2)
      .addScaledVector(t1, (Math.random() - 0.5) * 4.2)
      .addScaledVector(t2, (Math.random() - 0.5) * 4.2);
    sprite.position.copy(basePos);
    sprite.scale.set(13.5, 4.4, 1);
    this.scene.add(sprite);

    this.floatingTexts.push({
      sprite,
      tex,
      mat,
      basePos,
      up,
      age: 0,
      maxAge: 1.25,
    });
  }

  spawnTimePickup(pos, seconds = 6, flyToPlayer = true) {
    if (!this.active || !pos || seconds <= 0) return;
    if (this.timePickups.length >= 10) {
      const oldest = this.timePickups.shift();
      this.scene.remove(oldest.visual.group);
      oldest.visual.labelTex.dispose();
      oldest.visual.labelMat.dispose();
    }
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = board ? UP_Y.clone() : pos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const ang = Math.random() * Math.PI * 2;
    const offset = 3.2;
    let spawnPos;
    let spawnUp;
    if (board) {
      const clampB = getBoardHalfSize() - 4.5;
      spawnPos = new THREE.Vector3(
        Math.max(-clampB, Math.min(clampB, pos.x + Math.cos(ang) * offset)),
        0,
        Math.max(-clampB, Math.min(clampB, pos.z + Math.sin(ang) * offset))
      );
      spawnUp = UP_Y.clone();
    } else {
      spawnUp = up
        .clone()
        .addScaledVector(t1, (Math.cos(ang) * offset) / R)
        .addScaledVector(t2, (Math.sin(ang) * offset) / R)
        .normalize();
      spawnPos = spawnUp.clone().multiplyScalar(R);
    }

    const sec = Math.max(1, Math.round(seconds));
    const visual = buildTimeExtendMesh(sec);
    const item = {
      up: spawnUp,
      position: spawnPos,
      startPos: spawnPos.clone(),
      startUp: spawnUp.clone(),
      flyToPlayer: Boolean(flyToPlayer),
      flyDelay: 0.45,
      flyAge: 0,
      flyDuration: 0.69,
      radius: 1.5,
      seconds: sec,
      phase: Math.random() * Math.PI * 2,
      visual,
    };
    this._syncSurfaceItem(item, 0, false);
    this.scene.add(visual.group);
    this.timePickups.push(item);
  }

  /**
   * Disconnects the last regular (non-VIP) crate from the train so a VIP crate can take its slot.
   * Returns true if a regular crate was released, false if the train has no regular crates.
   */
  _releaseLastRegularCrate() {
    let regIdx = -1;
    for (let j = this.train.length - 1; j >= 0; j--) {
      if (!this.train[j].isVip) {
        regIdx = j;
        break;
      }
    }
    if (regIdx === -1) return false;
    const dropped = this.train.splice(regIdx, 1)[0];
    dropped.visual.ringMat.color.setHex(0xfde047);
    dropped.visual.flagMat.color.setHex(0xfacc15);
    dropped.visual.setBonusLabel?.('');
    dropped.rejectCooldown = 2.6;
    dropped.sinkTimer = 0;
    dropped.sinkMaxTime = 0;
    dropped.scatterSpeed = 0;
    dropped.scatterDir = null;
    this.freeCrates.push(dropped);
    this._spawnBurstParticles(dropped.position, 0xfde047, 8);
    return true;
  }

  onEnemySunk(sunkShip, byPlayer = false) {
    if (!this.active || !sunkShip) return;
    if (byPlayer) {
      this.score += 5;
      this.onUiPulse?.('points');
    }
    const tow = this.enemyTows.get(sunkShip.id);
    if (tow) {
      this.enemyTows.delete(sunkShip.id);
      this.scene.remove(tow.ropeLine);
      tow.ropeGeo.dispose();
      tow.ropeMat.dispose();

      let vipAttached = false;
      let swappedOut = false;
      if (byPlayer) {
        if (this.train.length >= this.getMaxCargo()) {
          swappedOut = this._releaseLastRegularCrate();
        }
        if (this.train.length < this.getMaxCargo()) {
          tow.crate.visual.ringMat.color.setHex(0xfbbf24);
          tow.crate.visual.flagMat.color.setHex(0xfbbf24);
          this.train.push(tow.crate);
          this.onUiPulse?.('cargo');
          this._spawnBurstParticles(tow.crate.position, 0xfef08a, 12);
          vipAttached = true;
        }
      }
      if (!vipAttached) {
        const vipFreeCount = this.freeCrates.filter((c) => c.isVip).length;
        if (vipFreeCount < 8) {
          this.freeCrates.push(tow.crate);
          this._spawnBurstParticles(tow.crate.position, 0xfef08a, 10);
        } else {
          this.scene.remove(tow.crate.visual.group);
        }
      }
      if (byPlayer) {
        this.onToast?.(
          swappedOut
            ? '🏴‍☠️ ENEMY SUNK! +5 PTS · ★ VIP SWAPPED IN (1 REGULAR RELEASED)!'
            : vipAttached
              ? '🏴‍☠️ ENEMY SUNK! +5 PTS · ★ VIP CARGO ATTACHED!'
              : `🏴‍☠️ ENEMY SUNK! +5 PTS · CARGO FULL (${this.train.length}/${this.getMaxCargo()}) — ★ VIP DROPPED!`,
          '#fde047'
        );
      }
    } else if (byPlayer) {
      this.onToast?.('🏴‍☠️ ENEMY SUNK! +5 PTS', '#fde047');
    }
  }

  syncWorldScale(ratio) {
    if (!this.active) return;
    this._computeHarborPose();
    this._syncHarborVisual();
    const board = isBoardMode();
    const clampB = getBoardHalfSize() - 4.5;
    const rescaleList = (list, useForward) => {
      for (const item of list) {
        if (board && ratio) {
          item.position.x = Math.max(-clampB, Math.min(clampB, item.position.x * ratio));
          item.position.z = Math.max(-clampB, Math.min(clampB, item.position.z * ratio));
        }
        this._syncSurfaceItem(item, 0, useForward);
      }
    };
    rescaleList(this.freeCrates, true);
    rescaleList(this.train, true);
    rescaleList(this.boostPickups, false);
    rescaleList(this.timePickups, false);
    rescaleList(Array.from(this.enemyTows.values(), (t) => t.crate), true);
  }

  _spawnFreeCargo(findSafeSpawnDir, playerPos, isVip = false) {
    const board = isBoardMode();
    const maxDist = board ? getBoardHalfSize() * 1.45 : Math.max(70, getPlanetRadius() * 2.2);
    for (let attempt = 0; attempt < 24; attempt++) {
      const pt = findSafeSpawnDir(playerPos, 14, maxDist);
      const { up, pos, fwd } = this._spawnArgToPose(pt);
      // Keep free cargo outside the harbor delivery zone so it isn't auto-delivered
      if (worldSurfaceDistance(pos, this.harborPos) < this.harborRadius + 9.0) continue;
      let tooClose = false;
      for (const c of this.freeCrates) {
        if (worldSurfaceDistance(pos, c.position) < 6.5) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const visual = buildCargoCrateMesh(isVip);
      const crate = {
        up,
        position: pos,
        forward: fwd,
        radius: 1.5,
        phase: Math.random() * Math.PI * 2,
        isVip: Boolean(isVip),
        visual,
      };
      this._syncSurfaceItem(crate, 0, true);
      this.scene.add(visual.group);
      this.freeCrates.push(crate);
      return true;
    }
    return false;
  }

  _spawnSpeedBoost(findSafeSpawnDir, playerPos) {
    const board = isBoardMode();
    const maxDist = board ? getBoardHalfSize() * 1.4 : Math.max(70, getPlanetRadius() * 2.2);
    for (let attempt = 0; attempt < 20; attempt++) {
      const pt = findSafeSpawnDir(playerPos, 16, maxDist);
      const { up, pos } = this._spawnArgToPose(pt);
      if (worldSurfaceDistance(pos, this.harborPos) < this.harborRadius + 6.0) continue;
      const visual = buildSpeedBoostMesh();
      const boost = {
        up,
        position: pos,
        radius: 1.5,
        phase: Math.random() * Math.PI * 2,
        visual,
      };
      this._syncSurfaceItem(boost, 0, false);
      this.scene.add(visual.group);
      this.boostPickups.push(boost);
      return true;
    }
    return false;
  }

  _spawnBurstParticles(pos, colorHex, count = 12) {
    const up = isBoardMode() ? UP_Y.clone() : pos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3.0 + Math.random() * 5.5;
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(PARTICLE_GEO, mat);
      mesh.position.copy(pos).addScaledVector(up, 1.0);
      this.scene.add(mesh);
      const vel = up
        .clone()
        .multiplyScalar(4.5 + Math.random() * 5.5)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      this.particles.push({
        mesh,
        vel,
        up,
        age: 0,
        maxAge: 0.65 + Math.random() * 0.35,
      });
    }
  }

  /**
   * Check if a hostile explosion hits any towed cargo crate.
   * Per Option C: if crate `i` is hit, crate `i` AND all crates behind it are lost at sea!
   */
  handleBlast(impactPos, blastRadius, isHostile = true, playerShip = null) {
    if (!this.active || !isHostile || this.train.length === 0) return 0;

    let hitIdx = -1;
    for (let i = 0; i < this.train.length; i++) {
      const c = this.train[i];
      const dist = worldSurfaceDistance(c.position, impactPos);
      if (dist <= blastRadius + c.radius) {
        // Respect player's Drift Splash Shield if active between blast & crate!
        if (playerShip && this._isProtectedBySplash(impactPos, c.position, playerShip)) {
          continue;
        }
        hitIdx = i;
        break;
      }
    }

    if (hitIdx === -1) return 0;

    return this._breakTrainAt(hitIdx, impactPos);
  }

  /**
   * Destroy ONLY crate `hitIdx`, and scatter all crates behind it with a sinking countdown timer.
   */
  _breakTrainAt(hitIdx, impactPos) {
    if (hitIdx < 0 || hitIdx >= this.train.length) return 0;
    const severed = this.train.splice(hitIdx);
    const destroyed = severed.shift();

    // 1. Destroy only the struck crate
    if (destroyed) {
      this._spawnBurstParticles(destroyed.position, 0xd97706, 12);
      this._spawnBurstParticles(destroyed.position, 0xe0f2fe, 8);
      this.scene.remove(destroyed.visual.group);
    }

    // 2. Scatter all crates behind it into the sea with a rescue timer before they sink
    const SCATTER_TIME = 14.0;
    for (let k = 0; k < severed.length; k++) {
      const c = severed[k];
      const up = isBoardMode() ? UP_Y.clone() : c.up.clone().normalize();
      let dir = impactPos
        ? worldTangentDirection(impactPos, up, c.position, new THREE.Vector3())
        : null;
      if (!dir || dir.lengthSq() < 1e-4) dir = arbitraryTangent(up);
      // Fan scattered crates out in varied directions
      const spreadAngle = (k % 2 === 0 ? 1 : -1) * (0.45 + Math.random() * 0.75) + (Math.random() - 0.5) * 0.4;
      rotateAroundUp(dir, up, spreadAngle);

      c.scatterDir = dir.normalize();
      c.scatterSpeed = 18.5 + Math.random() * 9.5;
      c.sinkTimer = SCATTER_TIME;
      c.sinkMaxTime = SCATTER_TIME;
      c.sinking = false;
      c.sinkAnim = 0;
      c.rejectCooldown = 0.65;
      c.visual.ringMat.color.setHex(0xfb923c);
      c.visual.flagMat.color.setHex(c.isVip ? 0xf43f5e : 0xfb923c);
      c.visual.setBonusLabel?.(`${Math.ceil(SCATTER_TIME)}s`, '#fde047');
      this.freeCrates.push(c);
      this._spawnBurstParticles(c.position, 0xe0f2fe, 6);
    }

    this.onUiPulse?.('cargo');
    sound.playHit();
    if (severed.length > 0) {
      this.onToast?.(
        `💥 1 CARGO DESTROYED · ${severed.length} SCATTERED (${SCATTER_TIME}s TO RESCUE)!`,
        '#fb923c'
      );
    } else {
      this.onToast?.('💥 CARGO CRATE DESTROYED!', '#f87171');
    }
    return 1;
  }

  _isProtectedBySplash(blastPos, targetPos, playerShip) {
    const segs = playerShip.splashShields;
    if (!segs || segs.length === 0) return false;
    const dx = targetPos.x - blastPos.x;
    const dy = targetPos.y - blastPos.y;
    const dz = targetPos.z - blastPos.z;
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq < 0.01) return false;

    for (const seg of segs) {
      if (seg.age >= seg.maxAge * 0.95) continue;
      const sx = seg.position.x - blastPos.x;
      const sy = seg.position.y - blastPos.y;
      const sz = seg.position.z - blastPos.z;
      const t = Math.max(0, Math.min(1, (sx * dx + sy * dy + sz * dz) / lenSq));
      const px = blastPos.x + dx * t;
      const py = blastPos.y + dy * t;
      const pz = blastPos.z + dz * t;
      if (seg.position.distanceTo(_tmpVec.set(px, py, pz)) <= seg.radius + 0.6) {
        return true;
      }
    }
    return false;
  }

  checkBombFishContact(pos, radius) {
    if (!this.active || this.train.length === 0) return false;
    for (const c of this.train) {
      if (worldSurfaceDistance(pos, c.position) <= radius + c.radius + 0.45) {
        return true;
      }
    }
    return false;
  }

  update(dt, time, player, ships, findSafeSpawnDir, isPlaying, camera = null) {
    if (!this.active) return;

    // 1. Update splash/celebration particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.addScaledVector(p.up, -15 * dt);
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 5;
        p.mesh.rotation.y += dt * 4;
        const fade = 1 - p.age / p.maxAge;
        p.mesh.scale.setScalar(Math.max(0.05, fade));
        p.mesh.material.opacity = fade;
      }
    }

    // 1b. Animate crates flying into Harbor & awarding per-cargo points
    const board = isBoardMode();
    const R = getPlanetRadius();
    this._updateDeliveringEffects(dt, time, player);

    // 2. Animate Fixed Harbor Delivery Zone (Orange when unmet, Glowing Green when met)
    if (this.harborVisual) {
      const hv = this.harborVisual;
      const vipCount = this.getTowedVipCount();
      const ready = this.isOrderReady(this.train.length, vipCount);
      const pulse = 0.5 + 0.5 * Math.sin(time * (ready ? 5.6 : 2.6));

      hv.discMat.color.setHex(ready ? 0x22c55e : 0xf97316);
      hv.discMat.opacity = ready ? 0.42 + pulse * 0.24 : 0.24 + pulse * 0.1;
      hv.outerMat.color.setHex(ready ? 0x4ade80 : 0xfb923c);
      hv.outerMat.opacity = ready ? 0.92 + pulse * 0.08 : 0.78 + pulse * 0.16;

      // Rising glowing light curtain pulses taller & brighter green when quota is met
      hv.curtain.scale.y = ready ? 1.22 + pulse * 0.38 : 0.85 + pulse * 0.12;
      hv.curtain.position.y = 2.1 * hv.curtain.scale.y;
      hv.curtainMat.color.setHex(ready ? 0x86efac : 0xfdba74);
      hv.curtainMat.opacity = ready ? 0.72 + pulse * 0.28 : 0.4 + pulse * 0.15;

      // Two staggered expanding ripples
      const speed = ready ? 0.85 : 0.45;
      const t1 = (time * speed) % 1;
      const t2 = (time * speed + 0.5) % 1;
      hv.pulseRing1.scale.setScalar(this.harborRadius * (0.25 + t1 * 0.85));
      hv.pulseMat1.color.setHex(ready ? 0x4ade80 : 0xfb923c);
      hv.pulseMat1.opacity = (1 - t1) * (ready ? 0.96 : 0.55);
      hv.pulseRing2.scale.setScalar(this.harborRadius * (0.25 + t2 * 0.85));
      hv.pulseMat2.color.setHex(ready ? 0x86efac : 0xfdba74);
      hv.pulseMat2.opacity = (1 - t2) * (ready ? 0.96 : 0.55);

      hv.buoyBodyMat.color.setHex(ready ? 0x16a34a : 0xc2410c);
      hv.lanternMat.color.setHex(ready ? 0x86efac : 0xfdba74);

      // Floating sign badge over Harbor displaying both total & VIP requirements
      const line1 = ready
        ? `⚓ DELIVER ${this.train.length}/${this.requiredQuota} (+${this.calculatePayout(this.train.length, vipCount)})`
        : `⚓ NEED ${this.train.length}/${this.requiredQuota}`;
      const line2 =
        this.requiredVipQuota > 0
          ? `★ VIP CARGO: ${vipCount}/${this.requiredVipQuota}${vipCount >= this.requiredVipQuota ? ' ✓' : ''}`
          : '';
      if (
        hv.sign.lastReady !== ready ||
        hv.sign.lastLine1 !== line1 ||
        hv.sign.lastLine2 !== line2
      ) {
        hv.sign.lastReady = ready;
        hv.sign.lastLine1 = line1;
        hv.sign.lastLine2 = line2;
        hv.sign.redraw(ready, line1, line2);
      }
      hv.sign.sprite.position.y = (ready ? 12.8 : 11.8) + Math.sin(time * 3.4) * 0.65;
      const signScale = ready ? 1.06 + pulse * 0.1 : 1.0;
      hv.sign.sprite.scale.set(31.8 * signScale, 10.2 * signScale, 1);
      if (!board && camera) {
        hv.sign.sprite.visible = this.harborPos.dot(camera.position) > R * R * 0.995;
      } else {
        hv.sign.sprite.visible = true;
      }

      for (let i = 0; i < hv.buoys.length; i++) {
        hv.buoys[i].position.y = Math.sin(time * 2.8 + i * 1.4) * 0.25;
      }
    }

    if (!isPlaying) return;

    // 2b. Shipment countdown timer (paused in Dev Mode)
    if (!this.timeUpTriggered && !BASE_SHIP_STATS.godMode) {
      this.orderTimeLeft = Math.max(0, this.orderTimeLeft - dt);
      if (this.orderTimeLeft <= 0) {
        this.timeUpTriggered = true;
        this.onTimeUp?.();
        return;
      }
    }

    // 3. Hard wave countdown timer
    const timingMult = getDifficultyCurveValue('spawnTiming', this.turn);
    const interval = Math.max(8, (BASE_SHIP_STATS.uberWaveInterval || 45) * timingMult);
    if (this.waveTimer > interval) this.waveTimer = interval;
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.waveTimer = interval;
      this.onHardWave?.();
    }

    // 4. Maintain free cargo crates & speed boost pickups
    const nonVipFree = this.freeCrates.filter((c) => !c.isVip).length;
    const targetCargo = Math.max(
      Math.round(BASE_SHIP_STATS.uberCargoCount || 8),
      this.requiredQuota + 2
    );
    if (nonVipFree < targetCargo) {
      this.cargoSpawnTimer += dt;
      if (this.cargoSpawnTimer >= 2.2) {
        this.cargoSpawnTimer = 0;
        this._spawnFreeCargo(findSafeSpawnDir, player ? player.position : null);
      }
    }
    if (this.boostPickups.length < 3) {
      this.boostSpawnTimer += dt;
      if (this.boostSpawnTimer >= 11.0) {
        this.boostSpawnTimer = 0;
        this._spawnSpeedBoost(findSafeSpawnDir, player ? player.position : null);
      }
    }

    // 4b. Update Enemy-Towed VIP Cargo
    const aliveEnemyIds = new Set();
    if (ships) {
      for (const s of ships) {
        if (!s.alive || s.team !== 'yellow') continue;
        aliveEnemyIds.add(s.id);
        let tow = this.enemyTows.get(s.id);
        if (!tow) {
          const visual = buildCargoCrateMesh(true);
          const pos = s.position.clone().addScaledVector(s.forward, -5.4);
          const up = board ? UP_Y.clone() : pos.clone().normalize();
          if (!board) pos.copy(up).multiplyScalar(R);
          else pos.y = 0;

          const ropeGeo = new THREE.BufferGeometry();
          const ropeMat = new THREE.LineBasicMaterial({
            color: 0xfca5a5,
            transparent: true,
            opacity: 0.85,
          });
          const ropeLine = new THREE.Line(ropeGeo, ropeMat);
          ropeLine.frustumCulled = false;
          this.scene.add(visual.group);
          this.scene.add(ropeLine);

          tow = {
            crate: {
              up,
              position: pos,
              forward: s.forward.clone(),
              radius: 1.5,
              phase: Math.random() * Math.PI * 2,
              isVip: true,
              visual,
            },
            ropeGeo,
            ropeMat,
            ropeLine,
          };
          this._syncSurfaceItem(tow.crate, 0, true);
          this.enemyTows.set(s.id, tow);
        }

        const c = tow.crate;
        this._updateTrailerFollow(c, s.position, s.up, 5.4, dt);
        const bob = Math.sin(time * 3.4 + c.phase) * 0.16;
        this._syncSurfaceItem(c, bob, true);
        tow.ropeGeo.setFromPoints([
          s.position.clone().addScaledVector(s.up, 0.75).addScaledVector(s.forward, -2.8),
          c.position.clone().addScaledVector(c.up, 0.75),
        ]);
      }
    }

    // Cleanup enemyTows for enemies removed by debug sliders
    for (const [id, tow] of this.enemyTows.entries()) {
      if (!aliveEnemyIds.has(id)) {
        this.enemyTows.delete(id);
        this.scene.remove(tow.crate.visual.group);
        this.scene.remove(tow.ropeLine);
        tow.ropeGeo.dispose();
        tow.ropeMat.dispose();
      }
    }

    // 4c. Guarantee required VIP quota is always achievable (e.g. if a VIP crate was destroyed/sunk with no enemies left)
    if (this.requiredVipQuota > 0) {
      const freeVipCount = this.freeCrates.filter((c) => c.isVip && !c.sinking).length;
      const totalAvailVip = this.getTowedVipCount() + freeVipCount + this.enemyTows.size;
      if (totalAvailVip < this.requiredVipQuota) {
        this._spawnFreeCargo(findSafeSpawnDir, player ? player.position : null, true);
      }
    }

    if (this.fullWarnCooldown > 0) {
      this.fullWarnCooldown = Math.max(0, this.fullWarnCooldown - dt);
    }

    // 5. Animate free cargo crates (including scattered crates with rescue timer) & check player pickup
    for (let i = this.freeCrates.length - 1; i >= 0; i--) {
      const c = this.freeCrates[i];

      // Sinking animation after rescue timer expires
      if (c.sinking) {
        c.sinkAnim += dt;
        const t = Math.min(1, c.sinkAnim / 0.85);
        this._syncSurfaceItem(c, -t * 3.2, true);
        c.visual.group.scale.setScalar(1.5 * Math.max(0.05, 1 - t * 0.85));
        c.visual.group.rotation.z += dt * 2.2;
        if (t >= 1) {
          this.scene.remove(c.visual.group);
          this.freeCrates.splice(i, 1);
        }
        continue;
      }

      if (c.rejectCooldown > 0) {
        c.rejectCooldown = Math.max(0, c.rejectCooldown - dt);
      }

      // Outward scatter impulse that smoothly damps on the ocean surface
      if (c.scatterSpeed > 0.15 && c.scatterDir) {
        const step = c.scatterSpeed * dt;
        if (board) {
          const bound = getBoardHalfSize() - 5.0;
          c.position.x = Math.max(-bound, Math.min(bound, c.position.x + c.scatterDir.x * step));
          c.position.z = Math.max(-bound, Math.min(bound, c.position.z + c.scatterDir.z * step));
        } else {
          c.up.addScaledVector(c.scatterDir, step / R).normalize();
          c.position.copy(c.up).multiplyScalar(R);
        }
        c.scatterSpeed *= Math.exp(-2.2 * dt);
      }

      // Rescue countdown timer for scattered crates
      if (c.sinkTimer > 0) {
        c.sinkTimer -= dt;
        const secs = Math.max(0, Math.ceil(c.sinkTimer));
        const urgent = c.sinkTimer <= 4.0;
        const blink = urgent && Math.sin(time * 22) > 0;
        c.visual.ringMat.color.setHex(blink ? 0xef4444 : urgent ? 0xfb923c : 0xfde047);
        c.visual.setBonusLabel?.(
          c.isVip ? `★ ${secs}s` : `${secs}s`,
          urgent ? '#f87171' : '#fde047'
        );
        if (c.sinkTimer <= 0) {
          c.sinking = true;
          c.sinkAnim = 0;
          c.visual.setBonusLabel?.('');
          this._spawnBurstParticles(c.position, 0x38bdf8, 10);
          continue;
        }
      }

      const bob = Math.sin(time * (c.sinkTimer > 0 && c.sinkTimer <= 4 ? 7.5 : 2.6) + c.phase) * 0.2;
      rotateAroundUp(c.forward, c.up, dt * 0.55);
      this._syncSurfaceItem(c, bob, true);
      c.visual.ring.scale.setScalar(2.0 + Math.sin(time * 3.8 + c.phase) * 0.22);

      if (player && player.alive && !(c.rejectCooldown > 0)) {
        const dist = worldSurfaceDistance(player.position, c.position);
        if (dist <= player.radius + c.radius * 1.15 + 1.78) {
          const maxC = this.getMaxCargo();
          let swappedForVip = false;
          if (this.train.length >= maxC) {
            if (c.isVip && this._releaseLastRegularCrate()) {
              swappedForVip = true;
            } else {
              // Attach briefly to end of train, flash red with "MAX!", then detach!
              this.freeCrates.splice(i, 1);
              c.visual.ringMat.color.setHex(0xf87171);
              c.visual.flagMat.color.setHex(0xf87171);
              c.visual.setBonusLabel?.('MAX!', '#f87171');
              this.overflowCrates.push({ crate: c, timer: 0.9, age: 0 });
              this.onUiPulse?.('cargo');
              sound.playHit();
              if (this.fullWarnCooldown <= 0) {
                this.fullWarnCooldown = 2.2;
                this.onToast?.(`📦 CARGO FULL (${this.train.length}/${maxC}) — DELIVER AT HARBOR!`, '#f87171');
              }
              continue;
            }
          }
          this.freeCrates.splice(i, 1);
          c.sinkTimer = 0;
          c.sinkMaxTime = 0;
          c.scatterSpeed = 0;
          c.scatterDir = null;
          const towedColor = c.isVip ? 0xfbbf24 : 0x34d399;
          c.visual.ringMat.color.setHex(towedColor);
          c.visual.flagMat.color.setHex(towedColor);
          this.train.push(c);
          this.onUiPulse?.('cargo');
          const n = this.train.length;
          const vip = this.getTowedVipCount();
          sound.playPickup();
          const vipLabel = c.isVip ? '★ VIP ' : '';
          if (swappedForVip) {
            this.onToast?.(
              `★ VIP SWAPPED IN! (1 REGULAR RELEASED · ${n}/${this.requiredQuota})`,
              '#fbbf24'
            );
          } else if (this.isOrderReady(n, vip)) {
            this.onToast?.(
              `📦 ${vipLabel}CARGO ${n}/${this.requiredQuota} READY! (+${this.calculatePayout(n, vip)} PTS)`,
              '#4ade80'
            );
          } else {
            const needPkg = Math.max(0, this.requiredQuota - n);
            const needVip = Math.max(0, this.requiredVipQuota - vip);
            const parts = [];
            if (needPkg > 0) parts.push(`${needPkg} MORE`);
            if (needVip > 0) parts.push(`${needVip}★ VIP`);
            this.onToast?.(
              `📦 ${vipLabel}CARGO ${n}/${this.requiredQuota} (NEED ${parts.join(' & ')})`,
              c.isVip ? '#fbbf24' : '#fb923c'
            );
          }
        }
      }
    }

    // 6. Animate speed boost pickups & check player pickup
    for (let i = this.boostPickups.length - 1; i >= 0; i--) {
      const b = this.boostPickups[i];
      const bob = Math.sin(time * 3.4 + b.phase) * 0.22;
      this._syncSurfaceItem(b, bob, false);
      b.visual.core.rotation.y += dt * 2.8;
      b.visual.core.position.y = 1.65 + Math.sin(time * 4.5 + b.phase) * 0.22;
      b.visual.ring.scale.setScalar(2.2 + Math.sin(time * 5.0 + b.phase) * 0.26);

      if (player && player.alive) {
        if (worldSurfaceDistance(player.position, b.position) <= player.radius + b.radius * 1.15 + 1.61) {
          this.scene.remove(b.visual.group);
          this.boostPickups.splice(i, 1);
          player.addBoostGauge(0.5);
          this.onUiPulse?.('boost');
          this._spawnBurstParticles(player.position, 0x38f8ff, 12);
          sound.playPickup();
          const pct = Math.round(player.boostGauge * 100);
          this.onToast?.(`⚡ BOOST FUEL +50%! (${pct}% · HOLD SPACE)`, '#38f8ff');
        }
      }
    }

    // 6b. Animate Time Extension pickups (fly into player ship if dropped by enemy!)
    for (let i = this.timePickups.length - 1; i >= 0; i--) {
      const tp = this.timePickups[i];
      if (tp.flyToPlayer && player && player.alive) {
        if (tp.flyDelay > 0) {
          tp.flyDelay -= dt;
          const bob = Math.sin(time * 3.6 + tp.phase) * 0.22;
          this._syncSurfaceItem(tp, bob, false);
          tp.visual.core.rotation.y += dt * 3.2;
          continue;
        }
        tp.flyAge += dt;
        const t = Math.min(1, tp.flyAge / tp.flyDuration);
        const ease = 1 - Math.pow(1 - t, 2.2);
        const arcH = Math.sin(t * Math.PI) * 4.5;
        if (board) {
          tp.position.x = tp.startPos.x + (player.position.x - tp.startPos.x) * ease;
          tp.position.z = tp.startPos.z + (player.position.z - tp.startPos.z) * ease;
          tp.visual.group.position.set(tp.position.x, arcH, tp.position.z);
        } else {
          tp.up.copy(tp.startUp).lerp(player.up, ease).normalize();
          tp.position.copy(tp.up).multiplyScalar(R);
          tp.visual.group.position.copy(tp.up).multiplyScalar(R + arcH);
          tp.visual.group.quaternion.setFromUnitVectors(UP_Y, tp.up);
        }
        tp.visual.core.rotation.y += dt * 4.8;
        tp.visual.group.scale.setScalar(1.5 * (1.0 - t * 0.3));
        if (t >= 1) {
          this._collectTimePickup(tp, i, player.position);
        }
        continue;
      }

      const bob = Math.sin(time * 3.6 + tp.phase) * 0.22;
      this._syncSurfaceItem(tp, bob, false);
      tp.visual.core.rotation.y += dt * 3.2;
      tp.visual.core.position.y = 1.65 + Math.sin(time * 4.2 + tp.phase) * 0.2;
      tp.visual.ring.scale.setScalar(2.15 + Math.sin(time * 5.2 + tp.phase) * 0.24);

      if (player && player.alive) {
        if (worldSurfaceDistance(player.position, tp.position) <= player.radius + tp.radius * 1.15 + 1.72) {
          this._collectTimePickup(tp, i, player.position);
        }
      }
    }

    // 7. Update towed cargo trailer chain & cargo drag
    if (player && player.alive) {
      const dragPerCrate = Math.max(0, BASE_SHIP_STATS.uberCargoDrag || 0);
      player.cargoSpeedMult = Math.max(0.52, 1 - this.train.length * dragPerCrate);

      const baseSpacing = Math.max(2.6, BASE_SHIP_STATS.uberCargoSpacing || 4.6);

      const ropePoints = [];
      if (this.train.length > 0) {
        // Start rope at player's stern
        ropePoints.push(
          player.position
            .clone()
            .addScaledVector(player.up, 0.75)
            .addScaledVector(player.forward, -2.8)
        );
      }

      const basePts = this.getBasePoints(this.requiredQuota);
      const vipBonus = BASE_SHIP_STATS.uberVipBonus ?? 0.3;
      let runningVip = 0;
      for (let i = 0; i < this.train.length; i++) {
        const c = this.train[i];
        const leader = i === 0 ? player : this.train[i - 1];
        const targetDist = i === 0 ? baseSpacing + 1.2 : baseSpacing;
        this._updateTrailerFollow(c, leader.position, leader.up, targetDist, dt);

        const bob = Math.sin(time * 3.4 + c.phase) * 0.16;
        this._syncSurfaceItem(c, bob, true);
        c.visual.ring.scale.setScalar(1.8 + Math.sin(time * 4.2 + i) * 0.14);

        const prevVip = runningVip;
        if (c.isVip) runningVip += 1;
        if (i >= this.requiredQuota) {
          const prevSub = this.getExtraCompoundedTotal(basePts, i - this.requiredQuota);
          const nextSub = this.getExtraCompoundedTotal(basePts, i + 1 - this.requiredQuota);
          const prevVal = Math.round(prevSub * (1 + prevVip * vipBonus));
          const nextVal = Math.round(nextSub * (1 + runningVip * vipBonus));
          const bonusPts = Math.max(1, nextVal - prevVal);
          c.visual.setBonusLabel?.(
            c.isVip ? `+${bonusPts}★` : `+${bonusPts}`,
            c.isVip ? '#fda4af' : '#4ade80'
          );
        } else if (c.isVip) {
          c.visual.setBonusLabel?.(`★+${Math.round(vipBonus * 100)}%`, '#fda4af');
        } else {
          c.visual.setBonusLabel?.('');
        }

        ropePoints.push(c.position.clone().addScaledVector(c.up, 0.75));
      }

      // 7b. Animate over-limit cargo attached briefly to the tail: flash red/white, then detach!
      for (let i = this.overflowCrates.length - 1; i >= 0; i--) {
        const oc = this.overflowCrates[i];
        const c = oc.crate;
        oc.age += dt;
        oc.timer -= dt;
        const leader =
          i === 0
            ? this.train.length > 0
              ? this.train[this.train.length - 1]
              : player
            : this.overflowCrates[i - 1].crate;
        this._updateTrailerFollow(c, leader.position, leader.up, baseSpacing, dt);

        const blink = Math.sin(oc.age * 28) > 0;
        const flashHex = blink ? 0xef4444 : 0xffffff;
        c.visual.ringMat.color.setHex(flashHex);
        c.visual.flagMat.color.setHex(flashHex);
        c.visual.group.scale.setScalar(blink ? 1.68 : 1.42);
        c.visual.setBonusLabel?.('MAX!', blink ? '#f87171' : '#fef08a');

        const bob = Math.sin(time * 6.0 + c.phase) * 0.22;
        this._syncSurfaceItem(c, bob, true);
        ropePoints.push(c.position.clone().addScaledVector(c.up, 0.75));

        if (oc.timer <= 0) {
          this.overflowCrates.splice(i, 1);
          c.visual.group.scale.setScalar(1.5);
          c.visual.ringMat.color.setHex(c.isVip ? 0xf43f5e : 0xfde047);
          c.visual.flagMat.color.setHex(c.isVip ? 0xf43f5e : 0xfacc15);
          c.visual.setBonusLabel?.('');
          c.rejectCooldown = 2.8;
          this.freeCrates.push(c);
          this._spawnBurstParticles(c.position, 0xf87171, 10);
          sound.playHit();
        }
      }

      if (this.overflowCrates.length > 0) {
        const ropeBlink = Math.sin(time * 26) > 0;
        this.ropeMat.color.setHex(ropeBlink ? 0xf87171 : 0xfde68a);
      } else {
        this.ropeMat.color.setHex(0xfde68a);
      }

      if (ropePoints.length >= 2) {
        this.ropeGeo.setFromPoints(ropePoints);
        this.ropeLine.visible = true;
      } else {
        this.ropeLine.visible = false;
      }

      // 7c. Check if an enemy ship physically crashes into any towed cargo crate
      if (this.train.length > 0 && ships) {
        for (const s of ships) {
          if (!s.alive || s.team !== 'yellow') continue;
          if (s._cargoRamCooldown > 0) {
            s._cargoRamCooldown = Math.max(0, s._cargoRamCooldown - dt);
            continue;
          }
          let ramIdx = -1;
          for (let i = 0; i < this.train.length; i++) {
            const c = this.train[i];
            if (worldSurfaceDistance(s.position, c.position) <= s.radius + c.radius * 0.85) {
              ramIdx = i;
              break;
            }
          }
          if (ramIdx !== -1) {
            s._cargoRamCooldown = 1.6;
            this._breakTrainAt(ramIdx, s.position);
            break;
          }
        }
      }

      // 8. Check Harbor Delivery Zone!
      if (this.shortWarnCooldown > 0) {
        this.shortWarnCooldown = Math.max(0, this.shortWarnCooldown - dt);
      }
      if (
        this.train.length > 0 &&
        worldSurfaceDistance(player.position, this.harborPos) <= this.harborRadius + player.radius
      ) {
        const n = this.train.length;
        const vip = this.getTowedVipCount();
        if (!this.isOrderReady(n, vip)) {
          if (this.shortWarnCooldown <= 0) {
            this.shortWarnCooldown = 3.0;
            const vipNeedStr =
              this.requiredVipQuota > vip ? ` · ★ VIP ${vip}/${this.requiredVipQuota}` : '';
            this.onToast?.(
              `⚓ ORDER UNMET! (${n}/${this.requiredQuota}${vipNeedStr})`,
              '#fb923c'
            );
          }
        } else {
          const pts = this.calculatePayout(n, vip);
          const extra = n - this.requiredQuota;
          this.deliveredTotal += n;
          if (n > this.bestCombo) this.bestCombo = n;

          // Distribute total payout across crates via largest-remainder allocation so per-cargo points always sum to `pts`
          const vipBonus = BASE_SHIP_STATS.uberVipBonus ?? 0.3;
          const weights = this.train.map((c) => (c.isVip ? 1 + vipBonus : 1));
          const totalW = weights.reduce((a, b) => a + b, 0);
          const exactShares = weights.map((w) => (pts * w) / totalW);
          const cratePtsList = exactShares.map((s) => Math.floor(s));
          let rem = pts - cratePtsList.reduce((a, b) => a + b, 0);
          const order = exactShares
            .map((s, idx) => ({ idx, frac: s - cratePtsList[idx] }))
            .sort((a, b) => b.frac - a.frac);
          for (let k = 0; k < rem; k++) {
            cratePtsList[order[k % order.length].idx] += 1;
          }

          for (let i = 0; i < this.train.length; i++) {
            const c = this.train[i];
            c.visual.setBonusLabel?.('');
            this.deliveringCrates.push({
              crate: c,
              startPos: c.position.clone(),
              pts: cratePtsList[i],
              delay: i * 0.15,
              age: 0,
              duration: 0.42,
            });
          }
          this.train = [];
          this.ropeLine.visible = false;

          this.turn += 1;
          this.onOrderComplete?.(
            this.permLevels,
            Math.max(0, this.turn - 1),
            this.buildingLevels
          );
          const next = this._rollNextOrder(this.turn);
          this.requiredQuota = next.quota;
          this.requiredVipQuota = next.vipQuota;

          // Queue each temporary sea upgrade to cash out one-by-one into Cash + Points
          const upgradeMeta = [
            { key: 'shipSpeed', icon: '⛵', color: '#38bdf8' },
            { key: 'fireRate', icon: '⚡', color: '#facc15' },
            { key: 'ballSpeed', icon: '☄', color: '#fb923c' },
            { key: 'cannonCount', icon: '💣', color: '#f87171' },
            { key: 'blastRadius', icon: '💥', color: '#c084fc' },
            { key: 'cannonRange', icon: '🎯', color: '#4ade80' },
          ];
          const crateFinishDelay = n * 0.15 + 0.42;
          let tempLvls = 0;
          for (const meta of upgradeMeta) {
            const baseLv = this.permLevels[meta.key] || 1;
            const alreadyQueued = this.cashingUpgrades.filter((cu) => cu.key === meta.key).length;
            const extraLvls = Math.max(0, (player.levels[meta.key] || baseLv) - baseLv - alreadyQueued);
            for (let k = 0; k < extraLvls; k++) {
              this.cashingUpgrades.push({
                key: meta.key,
                icon: meta.icon,
                color: meta.color,
                cash: 25,
                pts: 25,
                delay: crateFinishDelay + tempLvls * 0.24,
              });
              tempLvls += 1;
            }
          }

          this._resetOrderTimer(player, null, this.permLevels.shipSpeed || 1);

          const tempNote = tempLvls > 0 ? ` · ${tempLvls} UPGRADE${tempLvls > 1 ? 'S' : ''} → +$${tempLvls * 25}` : '';
          const nextReqStr =
            next.vipQuota > 0 ? `${next.quota} (+★${next.vipQuota} VIP)` : `${next.quota}`;
          this.onToast?.(
            `⚓ DELIVERED ${n} CARGO (+${pts} PTS · +$${pts}${tempNote})${extra > 0 ? ` · +${extra} EXTRA` : ''}${vip > 0 ? ` · ★${vip} VIP` : ''} → NEXT: ${nextReqStr} (${this.orderTimeLimit}s)`,
            '#4ade80'
          );
        }
      }
    } else {
      this.ropeLine.visible = false;
    }
  }

  updatePausedEffects(dt, time, player = null) {
    if (!this.active) return;
    this._updateDeliveringEffects(dt, time, player);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.addScaledVector(p.up, -15 * dt);
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 5;
        p.mesh.rotation.y += dt * 4;
        const fade = 1 - p.age / p.maxAge;
        p.mesh.scale.setScalar(Math.max(0.05, fade));
        p.mesh.material.opacity = fade;
      }
    }
  }

  _updateDeliveringEffects(dt, time, player = null) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    for (let i = this.deliveringCrates.length - 1; i >= 0; i--) {
      const dc = this.deliveringCrates[i];
      if (dc.delay > 0) {
        dc.delay -= dt;
        const bob = Math.sin(time * 4.5 + dc.crate.phase) * 0.18;
        this._syncSurfaceItem(dc.crate, bob, true);
        continue;
      }
      dc.age += dt;
      const t = Math.min(1, dc.age / dc.duration);
      const ease = 1 - Math.pow(1 - t, 2.2);
      const arcH = Math.sin(t * Math.PI) * 4.8;
      if (board) {
        const x = dc.startPos.x + (this.harborPos.x - dc.startPos.x) * ease;
        const z = dc.startPos.z + (this.harborPos.z - dc.startPos.z) * ease;
        dc.crate.visual.group.position.set(x, arcH, z);
        dc.crate.visual.group.rotation.y += dt * 7.5;
      } else {
        _tmpVec.copy(dc.crate.up).lerp(this.harborUp, ease).normalize();
        dc.crate.visual.group.position.copy(_tmpVec).multiplyScalar(R + arcH);
        dc.crate.visual.group.quaternion.setFromUnitVectors(UP_Y, _tmpVec);
        dc.crate.visual.group.rotateY(dc.age * 7.5);
      }
      dc.crate.visual.group.scale.setScalar(1.5 * (1.0 - t * 0.35));

      if (t >= 1) {
        this.scene.remove(dc.crate.visual.group);
        this.deliveringCrates.splice(i, 1);
        this.score += dc.pts;
        this.addCash(dc.pts);
        this.onUiPulse?.('points');
        this.onUiPulse?.('cash');
        this._spawnBurstParticles(this.harborPos, dc.crate.isVip ? 0xfde047 : 0x4ade80, 9);
        this._spawnFloatingPoint(this.harborPos, dc.pts, dc.crate.isVip);
        sound.playPickup();
      }
    }

    // 1b-2. Cash out temporary upgrades one by one into Cash + Points
    for (let i = this.cashingUpgrades.length - 1; i >= 0; i--) {
      const cu = this.cashingUpgrades[i];
      cu.delay -= dt;
      if (cu.delay <= 0) {
        this.cashingUpgrades.splice(i, 1);
        if (player && player.levels) {
          const minLv = this.permLevels[cu.key] || 1;
          if ((player.levels[cu.key] || minLv) > minLv) {
            player.levels[cu.key] -= 1;
            if (cu.key === 'cannonCount') player._rebuildCannons?.();
            if (cu.key === 'cannonRange' || cu.key === 'blastRadius') player._rebuildAimGuides?.();
          }
        }
        this.addCash(cu.cash);
        this.score += cu.pts;
        this.onUiPulse?.('cash');
        this.onUiPulse?.('points');
        this.onStatPulse?.(cu.key, cu.cash);
        this._spawnBurstParticles(this.harborPos, 0xfacc15, 7);
        this._spawnFloatingLabel(this.harborPos, `${cu.icon} +$${cu.cash}`, cu.color);
        sound.playPickup();
      }
    }

    // 1c. Animate rising per-cargo point popups
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      if (ft.age >= ft.maxAge) {
        this.scene.remove(ft.sprite);
        ft.tex.dispose();
        ft.mat.dispose();
        this.floatingTexts.splice(i, 1);
      } else {
        const t = ft.age / ft.maxAge;
        ft.sprite.position.copy(ft.basePos).addScaledVector(ft.up, t * 7.5);
        const pop = t < 0.15 ? 0.65 + (t / 0.15) * 0.5 : 1.15 - (t - 0.15) * 0.15;
        ft.sprite.scale.set(11.5 * pop, 4.6 * pop, 1);
        ft.mat.opacity = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
      }
    }
  }

  _collectTimePickup(tp, index, playerPos) {
    this.scene.remove(tp.visual.group);
    tp.visual.labelTex.dispose();
    tp.visual.labelMat.dispose();
    this.timePickups.splice(index, 1);

    const prevTime = this.orderTimeLeft;
    const maxTime = Math.max(prevTime, this.orderTimeLimit || 0);
    this.orderTimeLeft = Math.min(maxTime, prevTime + tp.seconds);
    const gained = Math.max(0, Math.round(this.orderTimeLeft - prevTime));

    if (gained > 0) {
      this.onUiPulse?.('time');
      this.onToast?.(`⏱ +${gained}s TIME EXTENDED!`, '#a3e635');
    } else {
      this.onToast?.(`⏱ TIME AT MAX (${Math.round(this.orderTimeLimit)}s)`, '#a3e635');
    }
    this._spawnBurstParticles(playerPos, 0xa3e635, 12);
    sound.playPickup();
  }
}
