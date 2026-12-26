import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  resnapSurfacePose,
  setSurfaceQuaternion,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';
import { FieldObstacleManager } from './obstacles.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpVec = new THREE.Vector3();
const _awayVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _arrowDir = new THREE.Vector3();
const _arrowRight = new THREE.Vector3();
const _arrowMat = new THREE.Matrix4();

const RING_GEO = new THREE.RingGeometry(0.84, 1.0, 32);
RING_GEO.rotateX(-Math.PI / 2);

const HARBOR_RADIUS = 7.5;

const MISSION_TIER_VISUALS = {
  red: { hex: 0xf87171, css: '#f87171', signCss: '#fca5a5' },
  yellow: { hex: 0xfacc15, css: '#facc15', signCss: '#fde047' },
  green: { hex: 0x4ade80, css: '#4ade80', signCss: '#86efac' },
  special: { hex: 0xc084fc, css: '#c084fc', signCss: '#f5d0fe' },
};

function getMissionTierVisual(colorTier) {
  return MISSION_TIER_VISUALS[colorTier] || MISSION_TIER_VISUALS.yellow;
}

function formatMissionPriceLabel(mission) {
  const cash = Math.max(0, Math.round(mission?.baseCash || 0));
  return mission?.isSpecial ? `👑 $${cash}` : `$${cash}`;
}

export const CRAZY_HABITAT_ZONES = [
  {
    id: 'pirate',
    name: 'Pirate Waters',
    icon: '☠️',
    color: '#fb923c',
    dir: new THREE.Vector3(0.76, 0.36, 0.54).normalize(),
    boardFrac: [0.46, -0.35],
    radiusFrac: 0.28,
    largeBombChance: 0.28,
  },
  {
    id: 'kraken',
    name: 'Kraken Trench',
    icon: '🐙',
    color: '#c084fc',
    dir: new THREE.Vector3(-0.72, -0.35, 0.60).normalize(),
    boardFrac: [-0.48, 0.42],
    radiusFrac: 0.28,
    largeBombChance: 0.62,
  },
  {
    id: 'minefield',
    name: 'Bomb Reef',
    icon: '💣',
    color: '#f87171',
    dir: new THREE.Vector3(-0.18, 0.52, -0.83).normalize(),
    boardFrac: [-0.10, -0.52],
    radiusFrac: 0.25,
    largeBombChance: 0.48,
  },
];

const CALM_HABITAT = {
  id: 'calm',
  name: 'Calm Shoals',
  icon: '🌊',
  color: '#38bdf8',
  largeBombChance: 0.2,
};

function getIslandWorldPos(isl, out = new THREE.Vector3()) {
  if (isBoardMode()) {
    const half = getBoardHalfSize();
    const [fx, fz] = isl.boardFrac || [0, 0];
    return out.set(fx * half, 0, fz * half);
  }
  return out.copy(isl.dir).multiplyScalar(getPlanetRadius());
}

function getIslandHarborPose(idx, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
  const isl = CRAZY_ISLANDS[idx] || CRAZY_ISLANDS[0];
  if (!isl) {
    outUp.set(0, 1, 0);
    outPos.set(0, isBoardMode() ? 0 : getPlanetRadius(), 0);
    return { pos: outPos, up: outUp };
  }
  const pierAngle = isl.pierAngle ?? idx * 1.45;
  const offsetDist = isl.radius + HARBOR_RADIUS + 1.2;

  if (isBoardMode()) {
    const center = getIslandWorldPos(isl, _tmpVec);
    outUp.set(0, 1, 0);
    outPos.set(
      center.x + Math.sin(pierAngle) * offsetDist,
      0,
      center.z + Math.cos(pierAngle) * offsetDist
    );
    return { pos: outPos, up: outUp };
  }

  const R = getPlanetRadius();
  const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
  const pierDir = new THREE.Vector3(Math.sin(pierAngle), 0, Math.cos(pierAngle))
    .applyQuaternion(quat)
    .normalize();
  const theta = offsetDist / R;
  outUp
    .copy(isl.dir)
    .multiplyScalar(Math.cos(theta))
    .addScaledVector(pierDir, Math.sin(theta))
    .normalize();
  outPos.copy(outUp).multiplyScalar(R);
  return { pos: outPos, up: outUp };
}

function buildCrateVisual() {
  const g = new THREE.Group();
  const raft = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 0.38, 2.3),
    toonMat(0x7c5132, { surface: 'wood' })
  );
  raft.position.y = 0.2;
  raft.castShadow = true;
  addInkEdges(raft, 30);
  g.add(raft);

  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 1.45, 1.75),
    toonMat(0xd99b43, { surface: 'wood' })
  );
  box.position.y = 1.08;
  box.castShadow = true;
  addInkEdges(box, 30);
  g.add(box);

  const strap = new THREE.Mesh(
    new THREE.BoxGeometry(1.82, 0.2, 1.82),
    toonMat(0xf5c542, { surface: 'metal' })
  );
  strap.position.y = 1.45;
  g.add(strap);

  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.5),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, side: DoubleSideFallback() })
  );
  flag.position.set(0.9, 2.5, 0.45);
  g.add(flag);

  return { group: g };
}

function DoubleSideFallback() {
  return THREE.DoubleSide;
}

function buildBowArrowMesh() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x22c55e,
    emissiveIntensity: 1.05,
    roughness: 0.25,
    metalness: 0.1,
  });

  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 2.2), mat);
  shaft.position.z = -0.45;
  addInkEdges(shaft, 30);
  g.add(shaft);

  const head = new THREE.Mesh(new THREE.ConeGeometry(1.45, 2.15, 4), mat);
  head.rotation.x = Math.PI / 2;
  head.rotation.y = Math.PI / 4;
  head.position.z = 1.45;
  addInkEdges(head, 30);
  g.add(head);

  g.scale.setScalar(1.35);
  return { group: g, mat };
}

function createHarborBeaconTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0.65)');
  g.addColorStop(0.65, 'rgba(255, 255, 255, 0.25)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const HARBOR_BEACON_TEX = createHarborBeaconTexture();

function buildDockBeacon(colorHex) {
  const g = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.position.y = 0.28;
  g.add(ring);

  // Outer glowing harbor curtain (4x taller than harbor objects: ~42 units tall)
  const beamMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: HARBOR_BEACON_TEX,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.0, 42, 20, 1, true),
    beamMat
  );
  beam.position.y = 21.0;
  g.add(beam);

  // Bright flashing inner core spire (~44 units tall)
  const coreMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: HARBOR_BEACON_TEX,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.42, 44, 12, 1, true),
    coreMat
  );
  core.position.y = 22.0;
  g.add(core);

  // Floating high-altitude harbor sign sprite
  const sc = document.createElement('canvas');
  sc.width = 256;
  sc.height = 72;
  const sctx = sc.getContext('2d');
  const signTex = new THREE.CanvasTexture(sc);
  const signMat = new THREE.SpriteMaterial({
    map: signTex,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  const sign = new THREE.Sprite(signMat);
  sign.position.set(0, 26, 0);
  sign.scale.set(16, 4.5, 1);
  g.add(sign);

  let lastSignKey = '';
  const setSign = (text, color) => {
    const key = `${text}|${color}`;
    if (key === lastSignKey) return;
    lastSignKey = key;
    sctx.clearRect(0, 0, sc.width, sc.height);
    sctx.font = 'bold 30px Consolas, monospace';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.lineWidth = 7;
    sctx.strokeStyle = 'rgba(6, 18, 24, 0.92)';
    sctx.strokeText(text, sc.width / 2, sc.height / 2);
    sctx.fillStyle = color;
    sctx.fillText(text, sc.width / 2, sc.height / 2);
    signTex.needsUpdate = true;
  };

  return { group: g, ring, ringMat, beam, beamMat, core, coreMat, sign, setSign };
}

export class CrazyDeliveryManager {
  constructor(
    scene,
    onToast,
    onTimeUp = null,
    onCashEarned = null,
    onMissionReceipt = null,
    onMissionStarted = null
  ) {
    this.scene = scene;
    this.onToast = onToast;
    this.onTimeUp = onTimeUp;
    this.onCashEarned = onCashEarned;
    this.onMissionReceipt = onMissionReceipt;
    this.onMissionStarted = onMissionStarted;
    this.missionStartedAt = 0;

    this.active = false;
    this.phase = 'pick_mission'; // 'pick_mission' | 'to_deliver' | 'defending' | 'bounty_hunt'
    this.cash = 0;
    this.deliveries = 0;
    this.huntMult = 1.0;
    this.specialCounter = 0;
    this.monsters = null;

    this.defenseHarborHp = 0;
    this.defenseHarborMaxHp = 100;
    this.defenseSpawnTimer = 0;
    this.defenseSpawnCount = 0;
    this.defenseOctoSpawned = false;
    this.defenseAttackers = [];
    this.bountyBoss = null;
    this._recycleTimer = 0;

    this.masterTimeLeft = 90;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.timeUpTriggered = false;

    this.activeMission = null;
    this.missionChoices = [];
    this.lastOriginIdx = 0;

    this.obstacles = new FieldObstacleManager(scene, {
      onToast,
      getIslands: () => CRAZY_ISLANDS,
      onFortDestroyed: (fort) => {
        this.registerKill('fort', fort.position);
        this.cash += 75;
        this.onToast?.('🏰 MORTAR FORT DESTROYED! +$75 & TIME BONUS!', '#fb923c');
      },
    });
    this.dockBeacons = [];
    this.train = [];
    this.bowArrow = null;
    this.combatSystem = null;
    this.spawnField = null;

    const ropeMat = new THREE.LineBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.88,
    });
    this.ropeGeo = new THREE.BufferGeometry();
    this.ropeLine = new THREE.Line(this.ropeGeo, ropeMat);
    this.ropeLine.frustumCulled = false;
    this.ropeLine.visible = false;
  }

  get reefs() {
    return this.obstacles.reefs;
  }
  get mortarForts() {
    return this.obstacles.mortarForts;
  }

  get volcanoes() {
    return this.obstacles.volcanoes;
  }
  get spikeWalls() {
    return this.obstacles.spikeWalls;
  }
  get broadsideSwitches() {
    return this.obstacles.broadsideSwitches;
  }

  setMonsterManager(monsters) {
    this.monsters = monsters;
  }

  setCombatSystem(combatSystem) {
    this.combatSystem = combatSystem;
    this.obstacles.setCombatSystem(combatSystem);
  }

  setSpawnField(spawnField) {
    this.spawnField = spawnField;
  }

  getSpawnObstacles() {
    return {
      harbors: this.dockBeacons,
      ...this.obstacles.getSpawnExclusions(),
    };
  }

  setOnKillReward(cb) {
    this.onKillReward = cb;
  }

  applyKillTime(sec) {
    if (!this.active || this.timeUpTriggered) return;
    this.masterTimeLeft = Math.min(240, this.masterTimeLeft + sec);
  }

  applyKillMult(add) {
    if (!this.active || this.phase === 'pick_mission') return;
    this.huntMult = Math.min(3.5, Math.round((this.huntMult + add) * 100) / 100);
  }

  getHabitatZonesWorld() {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    return CRAZY_HABITAT_ZONES.map((z) => {
      const pos = board
        ? new THREE.Vector3(z.boardFrac[0] * half, 0, z.boardFrac[1] * half)
        : z.dir.clone().multiplyScalar(R);
      const radius = board ? half * z.radiusFrac * 1.4 : R * z.radiusFrac * 1.35;
      return { ...z, pos, radius };
    });
  }

  getHabitatAt(pos) {
    if (!pos) return CALM_HABITAT;
    const zones = this.getHabitatZonesWorld();
    for (const z of zones) {
      if (worldSurfaceDistance(pos, z.pos) <= z.radius) {
        return z;
      }
    }
    return CALM_HABITAT;
  }

  getRouteHabitatSummary(startPos, pickupIdx, deliverIdx) {
    const p1 = getIslandHarborPose(pickupIdx).pos;
    const p2 = getIslandHarborPose(deliverIdx).pos;
    if (this.spawnField) {
      const waypoints = startPos ? [startPos, p1, p2] : [p1, p2];
      const threat = this.spawnField.evaluateRouteThreat(waypoints);
      if (threat.dominantTypes.length > 0) {
        const icons = threat.dominantTypes.map((t) => `${t.icon} ${t.short}`).join(' · ');
        return {
          id: threat.riskTier.toLowerCase(),
          name: `${threat.riskTier} (${icons})`,
          icon: threat.dominantTypes[0].icon,
          color: threat.riskColor,
          threat,
        };
      }
      return {
        id: 'calm',
        name: 'CALM WATERS',
        icon: '🌊',
        color: '#38bdf8',
        threat,
      };
    }
    const samples = [p1, p2];
    if (startPos) {
      samples.push(startPos.clone().lerp(p1, 0.5));
      samples.push(p1.clone().lerp(p2, 0.5));
    }
    for (const pt of samples) {
      if (!isBoardMode()) pt.normalize().multiplyScalar(getPlanetRadius());
      const hab = this.getHabitatAt(pt);
      if (hab.id !== 'calm') return hab;
    }
    return CALM_HABITAT;
  }

  findCorridorSpawnPoint(player, minDist = 24, maxDist = 56) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    if (!player || !player.alive) {
      return board
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(0, 1, 0).multiplyScalar(R);
    }

    const targetInfo = this.getActiveTargetInfo(player.position);
    const fwdDir = player.forward.clone();
    fwdDir.addScaledVector(player.up, -fwdDir.dot(player.up));
    if (fwdDir.lengthSq() < 1e-5) fwdDir.set(0, 0, -1);
    else fwdDir.normalize();

    // Blend player's actual heading (45%) + active route target (55%) to predict future path
    let baseDir = fwdDir.clone();
    if (targetInfo) {
      const toTarget = worldTangentDirection(player.position, player.up, targetInfo.pos, _tmpVec);
      if (toTarget && toTarget.lengthSq() > 1e-5) {
        baseDir.multiplyScalar(0.45).addScaledVector(toTarget, 0.55);
      }
    }
    baseDir.addScaledVector(player.up, -baseDir.dot(player.up));
    if (baseDir.lengthSq() < 1e-5) baseDir.copy(fwdDir);
    else baseDir.normalize();

    const right = new THREE.Vector3().crossVectors(player.up, baseDir).normalize();

    for (let attempt = 0; attempt < 24; attempt++) {
      const dist = minDist + Math.random() * Math.max(4, maxDist - minDist);
      const spreadAngle = (Math.random() - 0.5) * 0.92; // ±26° tight forward corridor cone
      const dir = baseDir
        .clone()
        .multiplyScalar(Math.cos(spreadAngle))
        .addScaledVector(right, Math.sin(spreadAngle))
        .normalize();

      let candidate;
      if (board) {
        const bound = half - 6;
        candidate = new THREE.Vector3(
          Math.max(-bound, Math.min(bound, player.position.x + dir.x * dist)),
          0,
          Math.max(-bound, Math.min(bound, player.position.z + dir.z * dist))
        );
      } else {
        const theta = dist / R;
        const up = player.up
          .clone()
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(dir, Math.sin(theta))
          .normalize();
        candidate = up.multiplyScalar(R);
      }

      let safe = true;
      for (const isl of CRAZY_ISLANDS) {
        const ip = getIslandWorldPos(isl, _tmpVec);
        if (worldSurfaceDistance(candidate, ip) < isl.radius + 7) {
          safe = false;
          break;
        }
      }
      if (safe) return candidate;
    }
    return board
      ? new THREE.Vector3(0, 0, 0)
      : player.up.clone().multiplyScalar(R);
  }

  recycleFarEnemies(dt, player, ships, monsters) {
    if (!this.active || !player || !player.alive) return;
    this._recycleTimer -= dt;
    if (this._recycleTimer > 0) return;
    this._recycleTimer = 1.0;

    const maxKeepDist = 85;
    const behindRecycleDist = 50;
    const shouldRecycle = (enemyPos) => {
      const d = worldSurfaceDistance(player.position, enemyPos);
      if (d > maxKeepDist) return true;
      if (d > behindRecycleDist) {
        const dirToEnemy = worldTangentDirection(player.position, player.up, enemyPos, _tmpVec);
        if (dirToEnemy && dirToEnemy.dot(player.forward) < -0.3) return true;
      }
      return false;
    };

    for (const s of ships) {
      if (!s.alive || s.team !== 'yellow') continue;
      if (shouldRecycle(s.position)) {
        s.alive = false;
        s.sinking = true;
        s.sinkTimer = 99;
      }
    }
    if (monsters) {
      for (const bf of monsters.bombFish) {
        if (!bf.alive || bf.harborTarget) continue;
        if (shouldRecycle(bf.position)) {
          bf.alive = false;
        }
      }
      for (const octo of monsters.octopuses) {
        if (!octo.alive || octo === this.bountyBoss) continue;
        if (shouldRecycle(octo.position)) {
          octo.alive = false;
        }
      }
    }
  }

  _clearSpecialState() {
    for (const bf of this.defenseAttackers) {
      if (bf) bf.harborTarget = null;
    }
    this.defenseAttackers = [];
    this.bountyBoss = null;
    this._recycleTimer = 0;
    this.defenseHarborHp = 0;
    this.defenseSpawnTimer = 0;
    this.defenseSpawnCount = 0;
    this.defenseOctoSpawned = false;
  }

  start(playerPos = null) {
    this.clear();
    this.active = true;
    this.phase = 'pick_mission';
    this.cash = 0;
    this.deliveries = 0;
    this.huntMult = 1.0;
    this.specialCounter = 0;

    this.masterTimeLeft = Math.max(20, BASE_SHIP_STATS.crazyMasterTime ?? 60);
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.timeUpTriggered = false;
    this.activeMission = null;
    this.lastOriginIdx = 0;

    if (!this.ropeLine.parent) this.scene.add(this.ropeLine);
    this.bowArrow = buildBowArrowMesh();
    this.scene.add(this.bowArrow.group);

    this._rebuildBeacons();
    this.syncFieldObstacles();
    this.spawnField?.clearAllEntities();
    this.spawnField?.rebuildAllSlots(this.getSpawnObstacles());

    const originIdx = this._findNearestIslandIdx(playerPos || getIslandWorldPos(CRAZY_ISLANDS[0]));
    this.lastOriginIdx = originIdx;
    this.missionChoices = this.generateMissionChoices(originIdx, playerPos);
    const isBossStart = this.missionChoices.length === 1 && this.missionChoices[0].isSpecial;
    this.onToast?.(
      isBossStart
        ? '👑 BOSS STAGE! SAIL TO THE GLOWING HARBOR!'
        : '⚓ SAIL TO ANY GLOWING HARBOR TO START A DELIVERY!',
      isBossStart ? '#c084fc' : '#fde047'
    );
  }

  clear() {
    this.active = false;
    this._clearSpecialState();
    if (this.bowArrow) {
      this.scene.remove(this.bowArrow.group);
      this.bowArrow = null;
    }
    if (this.ropeLine.parent) this.scene.remove(this.ropeLine);
    this.ropeLine.visible = false;

    for (const c of this.train) this.scene.remove(c.visual.group);
    this.train = [];

    for (const b of this.dockBeacons) this.scene.remove(b.visual.group);
    this.dockBeacons = [];

    this.obstacles.clear();
    this.spawnField?.clearAllEntities();
  }

  _findNearestIslandIdx(pos) {
    if (!pos) return 0;
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
      const p = getIslandWorldPos(CRAZY_ISLANDS[i], _tmpVec);
      const d = worldSurfaceDistance(pos, p);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  _rebuildBeacons() {
    for (const b of this.dockBeacons) this.scene.remove(b.visual.group);
    this.dockBeacons = [];

    for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
      const dockRadius = HARBOR_RADIUS;
      const { pos, up } = getIslandHarborPose(i);
      const visual = buildDockBeacon(0x38bdf8);
      visual.group.position.copy(pos);
      if (!isBoardMode()) visual.group.quaternion.setFromUnitVectors(UP_Y, up);
      visual.ring.scale.setScalar(dockRadius);
      visual.beam.scale.set(dockRadius, 1, dockRadius);
      visual.core.scale.set(dockRadius * 0.45, 1, dockRadius * 0.45);
      this.scene.add(visual.group);

      this.dockBeacons.push({
        islandIdx: i,
        position: pos,
        up,
        radius: dockRadius,
        visual,
      });
    }
  }

  getHarborPose(idx, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
    return getIslandHarborPose(idx, outPos, outUp);
  }

  resyncBeaconPose(idx) {
    const b = this.dockBeacons.find((item) => item.islandIdx === idx);
    if (!b || idx < 0 || idx >= CRAZY_ISLANDS.length) return;
    getIslandHarborPose(idx, b.position, b.up);
    b.visual.group.position.copy(b.position);
    if (isBoardMode()) {
      b.visual.group.quaternion.identity();
    } else {
      b.visual.group.quaternion.setFromUnitVectors(UP_Y, b.up);
    }
  }

  syncWorldScale(ratio = 1, prevBoardHalf = null) {
    if (!this.active) return;
    for (let i = 0; i < this.dockBeacons.length; i++) {
      this.resyncBeaconPose(this.dockBeacons[i].islandIdx);
    }
    const prevHalf = prevBoardHalf ?? (ratio > 0 ? getBoardHalfSize() / ratio : null);
    for (const c of this.train) {
      if (c.position && c.up) {
        resnapSurfacePose(c.position, c.up, prevHalf);
        c.visual?.group?.position?.copy(c.position);
        if (!isBoardMode() && c.visual?.group) {
          c.visual.group.quaternion.setFromUnitVectors(UP_Y, c.up);
        }
      }
    }
    this.syncFieldObstacles();
  }

  onIslandsChanged(playerPos = null) {
    if (!this.active) return;
    const maxIdx = Math.max(0, CRAZY_ISLANDS.length - 1);
    this.lastOriginIdx = Math.min(this.lastOriginIdx, maxIdx);
    if (this.activeMission) {
      if (
        this.activeMission.pickupIdx > maxIdx ||
        this.activeMission.deliverIdx > maxIdx
      ) {
        this._clearSpecialState();
        this._clearTrain();
        this.activeMission = null;
        this.phase = 'pick_mission';
        this.hud?.showToast?.('🏝️ Island layout updated — pick a new harbor mission', '#fde047');
      }
    }
    this._rebuildBeacons();
    if (this.phase === 'pick_mission') {
      this.missionChoices = this.generateMissionChoices(this.lastOriginIdx, playerPos);
    }
    this.syncFieldObstacles();
  }

  resyncTopology(playerPos = null) {
    if (!this.active) return;
    if (this.phase === 'to_defense' || this.phase === 'defending' || this.phase === 'bounty_hunt') {
      this._clearSpecialState();
      this.phase = 'pick_mission';
      this.activeMission = null;
    }
    this.obstacles.clear();
    this._rebuildBeacons();
    this.syncFieldObstacles();
    this.spawnField?.clearAllEntities();
    this.spawnField?.rebuildAllSlots(this.getSpawnObstacles());
    this.missionChoices = this.generateMissionChoices(this.lastOriginIdx, playerPos);
  }

  respawnObstacles() {
    if (!this.active) return;
    this.syncFieldObstacles();
  }

  syncFieldObstacles() {
    if (!this.active || !this.spawnField) return;
    this.obstacles.syncFromSpawnField(this.spawnField);
  }

  updateSpikeClusterLive(cluster) {
    if (!this.active) return;
    this.obstacles.updateSpikeClusterLive(cluster);
  }

  checkDirectHit(pos, damage = 20) {
    if (!this.active) return false;
    return this.obstacles.checkDirectHit(pos, damage);
  }

  handleBlast(pos, radius, damage = 20) {
    if (!this.active) return;
    this.obstacles.handleBlast(pos, radius, damage);
  }

  resolveShipCollisions(ships) {
    if (!this.active) return;
    this.obstacles.resolveShipCollisions(ships);
  }

  _estimateObstacleDetour(posA, posB, excludeIdxA, excludeIdxB) {
    const abDist = worldSurfaceDistance(posA, posB);
    if (abDist < 1) return 0;
    let detour = 0;

    // Check blocking islands along segment
    const samples = 6;
    for (let idx = 0; idx < CRAZY_ISLANDS.length; idx++) {
      if (idx === excludeIdxA || idx === excludeIdxB) continue;
      const isl = CRAZY_ISLANDS[idx];
      const ip = getIslandWorldPos(isl, _tmpVec);
      let minSegDist = Infinity;
      for (let s = 1; s < samples; s++) {
        const t = s / samples;
        const p = new THREE.Vector3().lerpVectors(posA, posB, t);
        if (!isBoardMode()) p.normalize().multiplyScalar(getPlanetRadius());
        const d = worldSurfaceDistance(p, ip);
        if (d < minSegDist) minSegDist = d;
      }
      const clearance = isl.radius + 3.5;
      if (minSegDist < clearance) {
        detour += (clearance - minSegDist) * 0.65;
      }
    }

    // Check blocking reefs
    for (const reef of this.reefs) {
      let minSegDist = Infinity;
      for (let s = 1; s < samples; s++) {
        const t = s / samples;
        const p = new THREE.Vector3().lerpVectors(posA, posB, t);
        if (!isBoardMode()) p.normalize().multiplyScalar(getPlanetRadius());
        const d = worldSurfaceDistance(p, reef.position);
        if (d < minSegDist) minSegDist = d;
      }
      const clearance = reef.radius + 2.5;
      if (minSegDist < clearance) {
        detour += (clearance - minSegDist) * 0.5;
      }
    }

    return detour;
  }

  computeMissionBudget(startPos, originIdx, pickupIdx, deliverIdx, crateCount, colorTier) {
    const { pos: pickPos } = getIslandHarborPose(pickupIdx);
    const { pos: delPos } = getIslandHarborPose(deliverIdx);

    const d1Raw = Math.max(8, worldSurfaceDistance(startPos, pickPos) - HARBOR_RADIUS * 0.5);
    const d2Raw = Math.max(10, worldSurfaceDistance(pickPos, delPos) - HARBOR_RADIUS);

    const obs1 = this._estimateObstacleDetour(startPos, pickPos, originIdx, pickupIdx);
    const obs2 = this._estimateObstacleDetour(pickPos, delPos, pickupIdx, deliverIdx);

    const shipSpeed = Math.max(2.0, BASE_SHIP_STATS.shipSpeed || 9.2);
    const drag = Math.max(0, BASE_SHIP_STATS.uberCargoDrag ?? 0.025);
    const loadedMult = Math.max(0.55, 1 - crateCount * drag);

    const tMin = (d1Raw + obs1) / shipSpeed + (d2Raw + obs2) / (shipSpeed * loadedMult) + 3.0;
    const tierMult = colorTier === 'red' ? 1.18 : colorTier === 'green' ? 1.40 : 1.28;
    const userMult = (BASE_SHIP_STATS.crazyTimeMult ?? 1.28) / 1.28;
    const flat = Math.max(0, BASE_SHIP_STATS.crazyFlatBuffer ?? 10);

    return {
      totalDist: Math.round(d1Raw + d2Raw),
      timeLimit: Math.max(14, Math.ceil(tMin * tierMult * userMult + flat)),
    };
  }

  computeDeliveryLegBudget(pickupIdx, deliverIdx, crateCount, colorTier) {
    const { pos: pickPos } = getIslandHarborPose(pickupIdx);
    const { pos: delPos } = getIslandHarborPose(deliverIdx);
    const d2Raw = Math.max(12, worldSurfaceDistance(pickPos, delPos) - HARBOR_RADIUS);
    const obs2 = this._estimateObstacleDetour(pickPos, delPos, pickupIdx, deliverIdx);

    const shipSpeed = Math.max(2.0, BASE_SHIP_STATS.shipSpeed || 9.2);
    const drag = Math.max(0, BASE_SHIP_STATS.uberCargoDrag ?? 0.025);
    const loadedMult = Math.max(0.55, 1 - crateCount * drag);

    const tMin = (d2Raw + obs2) / (shipSpeed * loadedMult) + 2.5;
    const tierMult = colorTier === 'red' ? 1.18 : colorTier === 'green' ? 1.38 : 1.28;
    const userMult = (BASE_SHIP_STATS.crazyTimeMult ?? 1.28) / 1.28;
    const flat = Math.max(0, BASE_SHIP_STATS.crazyFlatBuffer ?? 10);

    return {
      legDist: Math.round(d2Raw),
      timeLimit: Math.max(12, Math.ceil(tMin * tierMult * userMult + flat)),
    };
  }

  generateMissionChoices(originIdx = 0, playerPos = null) {
    const startPos = playerPos ? playerPos.clone() : getIslandHarborPose(originIdx).pos;
    const maxSpan = isBoardMode()
      ? getBoardHalfSize() * 1.9
      : Math.PI * getPlanetRadius();

    // Periodic Special Mission (temporarily disabled — both Island Defense & Bounty Hunt boss stages)
    const shouldSpawnSpecial = false;
    if (shouldSpawnSpecial) {
      const specialType = 'bounty'; // Island Defense temporarily disabled
      this.specialCounter += 1;

      const freeIslands = [];
      for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
        if (i === originIdx) continue;
        const { pos } = getIslandHarborPose(i);
        freeIslands.push({ idx: i, dist: worldSurfaceDistance(startPos, pos) });
      }
      if (freeIslands.length > 0) {
        const farEnough = freeIslands.filter((x) => x.dist >= 24);
        let pool = farEnough.length > 0 ? farEnough : freeIslands;
        if (specialType === 'bounty') {
          const midPool = pool.filter(
            (x) => x.dist >= maxSpan * 0.2 && x.dist <= maxSpan * 0.55
          );
          if (midPool.length > 0) pool = midPool;
        }
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        const targetIdx = chosen.idx;
        const rawDist = Math.max(15, chosen.dist);
        const shipSpeed = Math.max(2.0, BASE_SHIP_STATS.shipSpeed || 9.6);
        const flat = Math.max(0, BASE_SHIP_STATS.crazyFlatBuffer ?? 10);
        const arrivalLimit = Math.max(16, Math.ceil((rawDist / shipSpeed) * 1.35 + flat));

        if (specialType === 'defense') {
          const siegeDur = Math.max(15, Math.round(BASE_SHIP_STATS.crazyDefenseDuration ?? 28));
          const harborHp = Math.max(50, Math.round(BASE_SHIP_STATS.crazyDefenseHarborHp ?? 100));
          return [
            {
              id: `sp_def_${this.deliveries}_${this.specialCounter}`,
              type: 'defense',
              isSpecial: true,
              tier: 1,
              requiredGear: null,
              colorTier: 'special',
              label: '👑 BOSS STAGE · ISLAND DEFENSE',
              icon: '🛡️',
              originIdx,
              pickupIdx: targetIdx,
              deliverIdx: targetIdx,
              crateCount: 0,
              baseCash: 720,
              basePts: 720,
              timeLimit: arrivalLimit,
              siegeDuration: siegeDur,
              harborMaxHp: harborHp,
              masterBonusSec: 26,
              distance: Math.round(rawDist),
              desc: `Deploy to ${CRAZY_ISLANDS[targetIdx].name} Harbor and hold off the monster siege for ${siegeDur}s!`,
            },
          ];
        }
        return [
          {
            id: `sp_bty_${this.deliveries}_${this.specialCounter}`,
            type: 'bounty',
            isSpecial: true,
            tier: 1,
            requiredGear: null,
            colorTier: 'special',
            label: '👑 BOSS STAGE · ALPHA KRAKEN',
            icon: '🐙',
            originIdx,
            pickupIdx: targetIdx,
            deliverIdx: targetIdx,
            crateCount: 0,
            baseCash: 680,
            basePts: 680,
            timeLimit: arrivalLimit + 32,
            masterBonusSec: 22,
            distance: Math.round(rawDist),
            desc: `Hunt down the Alpha Octopus terrorizing waters near ${CRAZY_ISLANDS[targetIdx].name}!`,
          },
        ];
      }
    }

    // Stage A: Eligible pickup islands sorted by distance from player's current ship
    const pickupCandidates = [];
    for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
      if (i === originIdx) continue;
      const { pos } = getIslandHarborPose(i);
      const dShip = worldSurfaceDistance(startPos, pos);
      if (dShip < 22) continue;
      pickupCandidates.push({ idx: i, pos, dShip });
    }
    pickupCandidates.sort((a, b) => a.dShip - b.dShip);

    const specs = [
      {
        colorTier: 'red',
        label: 'RUSH',
        crateCount: 2,
        baseCash: 120,
        masterBonusSec: 8,
        pickMin: 0.08,
        pickMax: 0.34,
        delMin: 0.32,
        delMax: 0.52,
      },
      {
        colorTier: 'yellow',
        label: 'STANDARD',
        crateCount: 3,
        baseCash: 260,
        masterBonusSec: 14,
        pickMin: 0.20,
        pickMax: 0.50,
        delMin: 0.46,
        delMax: 0.72,
      },
      {
        colorTier: 'green',
        label: 'LONG HAUL',
        crateCount: 4,
        baseCash: 480,
        masterBonusSec: 22,
        pickMin: 0.30,
        pickMax: 0.62,
        delMin: 0.65,
        delMax: 0.96,
      },
    ];

    const usedPickup = new Set();
    const usedDeliver = new Set();

    const pickPickupIsland = (sp) => {
      const avail = pickupCandidates.filter((c) => !usedPickup.has(c.idx));
      const pool = avail.length > 0 ? avail : pickupCandidates;
      const lo = sp.pickMin * maxSpan;
      const hi = sp.pickMax * maxSpan;
      const inBand = pool.filter((c) => c.dShip >= lo && c.dShip <= hi);
      if (inBand.length > 0) {
        return inBand[Math.floor(Math.random() * inBand.length)];
      }
      const mid = (lo + hi) * 0.5;
      return pool.slice().sort((a, b) => Math.abs(a.dShip - mid) - Math.abs(b.dShip - mid))[0];
    };

    const pickDeliverIsland = (pickupItem, sp) => {
      const candidates = [];
      for (let d = 0; d < CRAZY_ISLANDS.length; d++) {
        if (d === pickupItem.idx) continue;
        const { pos } = getIslandHarborPose(d);
        candidates.push({ idx: d, dLeg2: worldSurfaceDistance(pickupItem.pos, pos) });
      }
      const minD = sp.delMin * maxSpan;
      const maxD = sp.delMax * maxSpan;
      const unused = candidates.filter((c) => !usedDeliver.has(c.idx));
      const inBand = unused.filter((c) => c.dLeg2 >= minD && c.dLeg2 <= maxD);
      if (inBand.length > 0) {
        return inBand[Math.floor(Math.random() * inBand.length)].idx;
      }
      const farUnused = unused.filter((c) => c.dLeg2 >= minD);
      if (farUnused.length > 0) {
        return farUnused[Math.floor(Math.random() * farUnused.length)].idx;
      }
      const farAny = candidates.filter((c) => c.dLeg2 >= minD);
      if (farAny.length > 0) {
        return farAny[Math.floor(Math.random() * farAny.length)].idx;
      }
      candidates.sort((a, b) => b.dLeg2 - a.dLeg2);
      return candidates[0].idx;
    };

    return specs.map((sp, idx) => {
      const pickupItem = pickPickupIsland(sp);
      usedPickup.add(pickupItem.idx);
      const deliverIdx = pickDeliverIsland(pickupItem, sp);
      usedDeliver.add(deliverIdx);

      const legBudget = this.computeDeliveryLegBudget(
        pickupItem.idx,
        deliverIdx,
        sp.crateCount,
        sp.colorTier
      );
      return {
        id: `m_${this.deliveries}_${idx}`,
        type: 'delivery',
        isSpecial: false,
        tier: 1,
        requiredGear: null,
        colorTier: sp.colorTier,
        label: sp.label,
        originIdx,
        pickupIdx: pickupItem.idx,
        deliverIdx,
        crateCount: sp.crateCount,
        baseCash: sp.baseCash,
        basePts: sp.baseCash,
        timeLimit: legBudget.timeLimit,
        masterBonusSec: sp.masterBonusSec,
        distance: legBudget.legDist,
      };
    });
  }

  _spawnSeawardOfHarbor(islandIdx, extraDist = 30, angleJitter = 0.8) {
    const isl = CRAZY_ISLANDS[islandIdx];
    const { pos: hPos, up: hUp } = getIslandHarborPose(islandIdx);
    const pierAngle = islandIdx * 1.45 + (Math.random() - 0.5) * angleJitter;
    if (isBoardMode()) {
      const half = getBoardHalfSize() - 6;
      return new THREE.Vector3(
        Math.max(-half, Math.min(half, hPos.x + Math.sin(pierAngle) * extraDist)),
        0,
        Math.max(-half, Math.min(half, hPos.z + Math.cos(pierAngle) * extraDist))
      );
    }
    const R = getPlanetRadius();
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
    const dir = new THREE.Vector3(Math.sin(pierAngle), 0, Math.cos(pierAngle))
      .applyQuaternion(quat)
      .normalize();
    const theta = extraDist / R;
    return hUp
      .clone()
      .multiplyScalar(Math.cos(theta))
      .addScaledVector(dir, Math.sin(theta))
      .normalize();
  }

  startMissionFromHarbor(mission, player) {
    if (!this.active || !mission || !player) return;
    this._clearSpecialState();
    this._clearTrain();
    this.activeMission = mission;
    this.huntMult = 1.0;
    this.missionStartedAt = performance.now();

    const pickName = CRAZY_ISLANDS[mission.pickupIdx]?.name || 'Harbor';

    if (mission.type === 'defense') {
      this._startDefenseSiege(mission.pickupIdx);
      this.onMissionStarted?.(mission);
      return;
    }

    if (mission.type === 'bounty') {
      const huntLimit = Math.max(
        38,
        Math.round((BASE_SHIP_STATS.crazyDefenseDuration ?? 28) + 22)
      );
      this.phase = 'bounty_hunt';
      this.missionTimeLimit = huntLimit;
      this.missionTimeLeft = huntLimit;
      if (this.monsters) {
        const spawnPt = this._spawnSeawardOfHarbor(mission.pickupIdx, 26, 0.5);
        this.bountyBoss = this.monsters.spawnOctopus(spawnPt, {
          isAlpha: true,
          scale: 1.55,
          hpMult: 2.2,
        });
      }
      sound.playPickup();
      this.onToast?.(
        `👑 ALPHA KRAKEN NEAR ${pickName.toUpperCase()}! SLAY IT IN ${huntLimit}s!`,
        '#f43f5e'
      );
      this.onMissionStarted?.(mission);
      return;
    }

    const legBudget = this.computeDeliveryLegBudget(
      mission.pickupIdx,
      mission.deliverIdx,
      mission.crateCount,
      mission.colorTier
    );
    this.missionTimeLimit = legBudget.timeLimit;
    this.missionTimeLeft = legBudget.timeLimit;
    this.masterTimeLeft = Math.min(240, this.masterTimeLeft + legBudget.timeLimit);
    this._spawnTrainForMission(player, mission.crateCount);
    this.phase = 'to_deliver';
    sound.playPickup();

    const delName = CRAZY_ISLANDS[mission.deliverIdx]?.name || 'Destination';
    this.onToast?.(
      `📦 $${mission.baseCash} CARGO LOADED! RUSH TO ${delName.toUpperCase()}!`,
      '#4ade80'
    );
    this.onMissionStarted?.(mission);
  }

  registerKill(kind, worldPos = null, extraTimeBonus = 0) {
    if (!this.active) return null;
    const baseTimeBonus =
      kind === 'fort'
        ? 10
        : kind === 'ship'
          ? 8
          : kind === 'octopus'
            ? 12
            : kind === 'electricEel'
              ? 7
              : kind === 'largeBombFish'
                ? 5
                : 3;
    const timeBonus = baseTimeBonus + Math.max(0, Math.round(extraTimeBonus || 0));
    const multBonus =
      this.phase === 'pick_mission'
        ? 0
        : kind === 'fort'
          ? 0.45
          : kind === 'ship'
            ? 0.35
            : kind === 'octopus'
              ? 0.5
              : kind === 'electricEel'
                ? 0.3
                : kind === 'largeBombFish'
                  ? 0.25
                  : 0.15;

    if (this.onKillReward && worldPos) {
      this.onKillReward({ worldPos: worldPos.clone(), timeBonus, multBonus });
    } else {
      this.applyKillTime(timeBonus);
      if (multBonus > 0) this.applyKillMult(multBonus);
    }
    return { timeBonus, multBonus };
  }

  _clearTrain() {
    for (const c of this.train) this.scene.remove(c.visual.group);
    this.train = [];
    this.ropeLine.visible = false;
  }

  _spawnTrainForMission(player, crateCount) {
    this._clearTrain();
    const spacing = Math.max(2.6, BASE_SHIP_STATS.uberCargoSpacing || 4.6);
    for (let i = 0; i < crateCount; i++) {
      const visual = buildCrateVisual();
      const pos = player.position
        .clone()
        .addScaledVector(player.forward, -(i + 1) * spacing);
      if (!isBoardMode()) {
        pos.normalize().multiplyScalar(getPlanetRadius());
      } else {
        pos.y = 0;
      }
      const up = isBoardMode() ? new THREE.Vector3(0, 1, 0) : pos.clone().normalize();
      visual.group.position.copy(pos);
      this.scene.add(visual.group);
      this.train.push({
        position: pos,
        up,
        forward: player.forward.clone(),
        vel: new THREE.Vector3(),
        phase: Math.random() * Math.PI * 2,
        visual,
      });
    }
  }

  _updateCrateFollow(c, leaderPos, leaderUp, targetDist, dt) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const d = worldSurfaceDistance(leaderPos, c.position);
    const away = worldTangentDirection(leaderPos, leaderUp, c.position, _awayVec);
    const elasticity = Math.max(0, Math.min(1, BASE_SHIP_STATS.uberCargoElasticity ?? 0));

    if (away && d > 0.01) {
      if (elasticity <= 0.001) {
        c.vel.set(0, 0, 0);
        if (d > targetDist) {
          c.position.set(
            leaderPos.x + away.x * targetDist,
            leaderPos.y + away.y * targetDist,
            leaderPos.z + away.z * targetDist
          );
        }
      } else {
        const stiffness = 85 - elasticity * 69;
        const damping = 14 - elasticity * 10.2;
        const stepDt = Math.min(0.05, dt);
        if (d > targetDist) {
          c.vel.x += (leaderPos.x + away.x * targetDist - c.position.x) * stiffness * stepDt;
          c.vel.y += (leaderPos.y + away.y * targetDist - c.position.y) * stiffness * stepDt;
          c.vel.z += (leaderPos.z + away.z * targetDist - c.position.z) * stiffness * stepDt;
        } else if (d < targetDist * 0.72) {
          c.vel.addScaledVector(away, (targetDist * 0.72 - d) * stiffness * 0.55 * stepDt);
        }
        c.vel.multiplyScalar(Math.exp(-damping * stepDt));
        if (board) {
          c.vel.y = 0;
        } else {
          c.vel.addScaledVector(c.up, -c.vel.dot(c.up));
        }
        if (c.vel.lengthSq() > 65 * 65) c.vel.setLength(65);
        c.position.addScaledVector(c.vel, stepDt);
      }
    }

    if (board) {
      c.position.y = 0;
      c.up.set(0, 1, 0);
    } else {
      c.up.copy(c.position).normalize();
      c.position.copy(c.up).multiplyScalar(R);
    }
  }

  update(dt, time, player) {
    if (!this.active) return;

    // 1. Master Clock countdown (paused during active Boss Stage fights or Dev Mode!)
    const devMode = Boolean(BASE_SHIP_STATS.godMode);
    const inBossFight = this.phase === 'defending' || this.phase === 'bounty_hunt';
    if (!this.timeUpTriggered && !inBossFight && !devMode) {
      this.masterTimeLeft = Math.max(0, this.masterTimeLeft - dt);
      if (this.masterTimeLeft <= 0) {
        this.timeUpTriggered = true;
        this.onTimeUp?.();
        return;
      }
    }

    // 2. Mission Fare Timer countdown (and Special Mission win/fail checks)
    if (this.phase === 'bounty_hunt' && this.activeMission) {
      if (this.bountyBoss && !this.bountyBoss.alive) {
        const ratio = this.missionTimeLimit > 0 ? this.missionTimeLeft / this.missionTimeLimit : 0;
        const speedBonus = ratio >= 0.35 ? 160 : ratio >= 0.1 ? 80 : 0;
        this._completeSpecialMission(player, this.activeMission.pickupIdx, {
          gradeTag: 'MONSTER SLAIN!',
          bonusCash: speedBonus,
          bonusLabel: 'Speed Bonus',
        });
        return;
      }
      if (!devMode) {
        this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
        if (this.missionTimeLeft <= 0) {
          this._failMission(player, 'BOUNTY ESCAPED!');
          return;
        }
      }
    } else if (this.phase === 'defending' && this.activeMission) {
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
      this._updateDefenseSiege(dt, player);
      if (!this.active) return;
      if (this.defenseHarborHp <= 0) {
        this._failMission(player, 'HARBOR OVERRUN!');
        return;
      } else if (this.missionTimeLeft <= 0) {
        const hpRatio = this.defenseHarborMaxHp > 0 ? this.defenseHarborHp / this.defenseHarborMaxHp : 0;
        const integrityBonus = hpRatio >= 0.75 ? 200 : hpRatio >= 0.4 ? 100 : 0;
        this._completeSpecialMission(player, this.activeMission.pickupIdx, {
          gradeTag: hpRatio >= 0.75 ? 'HEROIC DEFENSE!' : 'HARBOR SAVED!',
          bonusCash: integrityBonus,
          bonusLabel: 'Harbor Integrity',
        });
        return;
      }
    } else if (this.phase !== 'pick_mission' && this.activeMission) {
      if (!devMode) {
        this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
        if (this.missionTimeLeft <= 0) {
          this._failMission(player, 'FAILED TO DELIVER');
          return;
        }
      }
    }

    // 2.5 Update Spike Walls, Broadside Switches, and Anchored Mortar Forts
    this.obstacles.update(dt, time, player);

    // 3. Animate harbor beacons (ALL mission harbors glow in pick_mission; ONLY destination glows once selected!)
    const missionByPickup = new Map();
    if (this.phase === 'pick_mission') {
      for (const m of this.missionChoices || []) {
        missionByPickup.set(m.pickupIdx, m);
      }
    }

    for (const b of this.dockBeacons) {
      const idx = b.islandIdx;
      let visible = false;
      let isActiveContractHarbor = false;
      let colorHex = 0x38bdf8;
      let signText = '';
      let signColor = '#7dd3fc';
      const pickupMission = missionByPickup.get(idx) || null;

      if (this.phase === 'pick_mission' && pickupMission) {
        const tierVis = getMissionTierVisual(pickupMission.colorTier);
        visible = true;
        isActiveContractHarbor = true;
        colorHex = tierVis.hex;
        signText = formatMissionPriceLabel(pickupMission);
        signColor = tierVis.signCss;
      } else if (this.phase === 'to_pickup' && this.activeMission?.pickupIdx === idx) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = 0xfacc15;
        signText = formatMissionPriceLabel(this.activeMission);
        signColor = '#fde047';
      } else if (this.phase === 'to_deliver' && this.activeMission?.deliverIdx === idx) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = 0x4ade80;
        signText = `🏁 $${Math.round(this.activeMission.baseCash || 0)}`;
        signColor = '#86efac';
      } else if (
        (this.phase === 'to_defense' || this.phase === 'defending') &&
        this.activeMission?.pickupIdx === idx
      ) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = this.phase === 'defending' ? 0xf43f5e : 0xc084fc;
        signText = this.phase === 'defending' ? '🛡️ DEFEND!' : formatMissionPriceLabel(this.activeMission);
        signColor = '#f5d0fe';
      }

      b.visual.group.visible = visible;
      if (visible) {
        const flash = isActiveContractHarbor ? 0.5 + 0.5 * Math.sin(time * 7.5 + idx * 0.9) : 0.35;
        b.visual.ringMat.color.setHex(colorHex);
        b.visual.beamMat.color.setHex(colorHex);
        b.visual.coreMat.color.setHex(colorHex);
        b.visual.ringMat.opacity = isActiveContractHarbor ? 0.65 + flash * 0.35 : 0.65;
        b.visual.beamMat.opacity = isActiveContractHarbor ? 0.30 + flash * 0.42 : 0.22;
        b.visual.coreMat.opacity = isActiveContractHarbor ? 0.42 + flash * 0.52 : 0.25;
        const pulse = 1 + Math.sin(time * (isActiveContractHarbor ? 6.2 : 3.2) + idx) * (isActiveContractHarbor ? 0.08 : 0.03);
        b.visual.ring.scale.setScalar(b.radius * pulse);
        b.visual.beam.scale.set(b.radius * (isActiveContractHarbor ? 1.0 + flash * 0.12 : 0.85), 1, b.radius * (isActiveContractHarbor ? 1.0 + flash * 0.12 : 0.85));
        b.visual.core.scale.set(b.radius * (0.35 + flash * 0.25), 1, b.radius * (0.35 + flash * 0.25));
        b.visual.sign.visible = isActiveContractHarbor;
        if (isActiveContractHarbor) {
          b.visual.setSign(signText, signColor);
        }
      }

      if (visible && player && player.alive) {
        const d = worldSurfaceDistance(player.position, b.position);
        if (d <= b.radius + player.radius * 0.6) {
          if (this.phase === 'pick_mission' && pickupMission) {
            this.lastOriginIdx = idx;
            this.startMissionFromHarbor(pickupMission, player);
            return;
          }
          if (this.phase === 'to_pickup' && this.activeMission?.pickupIdx === idx) {
            this._spawnTrainForMission(player, this.activeMission.crateCount);
            this.phase = 'to_deliver';
            sound.playPickup();
            const delName = CRAZY_ISLANDS[this.activeMission.deliverIdx]?.name || 'Destination';
            this.onToast?.(`📦 CARGO LOADED! RUSH TO ${delName.toUpperCase()}!`, '#4ade80');
          } else if (this.phase === 'to_deliver' && this.activeMission?.deliverIdx === idx) {
            this._completeDelivery(player, idx);
            return;
          } else if (this.phase === 'to_defense' && this.activeMission?.pickupIdx === idx) {
            this._startDefenseSiege(idx);
          }
        }
      }
    }

    // 4. Update towed cargo train & rope
    if (player && player.alive && this.train.length > 0) {
      const dragPerCrate = Math.max(0, BASE_SHIP_STATS.uberCargoDrag ?? 0.025);
      player.cargoSpeedMult = Math.max(0.55, 1 - this.train.length * dragPerCrate);
      const baseSpacing = Math.max(2.6, BASE_SHIP_STATS.uberCargoSpacing || 4.6);

      const ropePoints = [
        player.position
          .clone()
          .addScaledVector(player.up, 0.75)
          .addScaledVector(player.forward, -2.8),
      ];

      for (let i = 0; i < this.train.length; i++) {
        const c = this.train[i];
        const leader = i === 0 ? player : this.train[i - 1];
        const dist = i === 0 ? baseSpacing + 1.2 : baseSpacing;
        this._updateCrateFollow(c, leader.position, leader.up, dist, dt);

        const bob = Math.sin(time * 3.4 + c.phase) * 0.16;
        c.visual.group.position.copy(c.position).addScaledVector(c.up, bob);
        if (isBoardMode()) {
          c.visual.group.quaternion.setFromUnitVectors(UP_Y, c.up);
        } else {
          c.visual.group.quaternion.setFromUnitVectors(UP_Y, c.up);
        }
        ropePoints.push(c.position.clone().addScaledVector(c.up, 0.75));
      }

      this.ropeGeo.setFromPoints(ropePoints);
      this.ropeLine.visible = true;
    } else {
      if (player) player.cargoSpeedMult = 1.0;
      this.ropeLine.visible = false;
    }

    // 5. Update 3D Overhead Bow Arrow
    this._updateBowArrow(time, player);
  }

  _startDefenseSiege(islandIdx) {
    const m = this.activeMission;
    if (!m) return;
    this.phase = 'defending';
    this.defenseHarborMaxHp = m.harborMaxHp || 100;
    this.defenseHarborHp = this.defenseHarborMaxHp;
    this.missionTimeLimit = m.siegeDuration || 28;
    this.missionTimeLeft = this.missionTimeLimit;
    this.defenseSpawnTimer = 0.5;
    this.defenseSpawnCount = 0;
    this.defenseOctoSpawned = false;
    this.defenseAttackers = [];
    sound.playPickup();
    this.onToast?.(
      `👑 BOSS STAGE STARTED! DEFEND ${CRAZY_ISLANDS[islandIdx].name.toUpperCase()} HARBOR FOR ${this.missionTimeLimit}s!`,
      '#f43f5e'
    );
  }

  _damageDefenseHarbor(dmg) {
    if (this.phase !== 'defending') return;
    this.defenseHarborHp = Math.max(0, this.defenseHarborHp - dmg);
    this.onToast?.(`💥 HARBOR HIT! (-${dmg} HP)`, '#f87171');
  }

  _updateDefenseSiege(dt) {
    if (!this.monsters || !this.activeMission) return;
    const idx = this.activeMission.pickupIdx;
    const { pos: harborPos } = getIslandHarborPose(idx);
    const isl = CRAZY_ISLANDS[idx];

    this.defenseSpawnTimer -= dt;
    if (this.defenseSpawnTimer <= 0) {
      this.defenseSpawnTimer = 2.8;
      this.defenseSpawnCount += 1;
      for (let k = 0; k < 2; k++) {
        const isLarge = k === 1 && this.defenseSpawnCount % 2 === 0;
        const spawnPt = this._spawnSeawardOfHarbor(idx, 36 + Math.random() * 10, 1.35);
        const bf = this.monsters.spawnBombFish(spawnPt, isLarge);
        if (bf) {
          bf.harborTarget = {
            pos: harborPos.clone(),
            radius: HARBOR_RADIUS,
            islandDir: isl.dir,
            onHit: (dmg) => this._damageDefenseHarbor(dmg),
          };
          this.defenseAttackers.push(bf);
        }
      }
    }

    if (!this.defenseOctoSpawned && this.missionTimeLeft <= this.missionTimeLimit * 0.55) {
      this.defenseOctoSpawned = true;
      const octoPt = this._spawnSeawardOfHarbor(idx, 34, 0.9);
      this.monsters.spawnOctopus(octoPt);
      this.onToast?.('🐙 OCTOPUS JOINED THE SIEGE!', '#c084fc');
    }
  }

  _failMission(player, reasonTag = 'FAILED TO DELIVER') {
    const m = this.activeMission;
    this._clearTrain();
    this._clearSpecialState();
    if (player) player.cargoSpeedMult = 1.0;
    this.phase = 'pick_mission';
    this.activeMission = null;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.huntMult = 1.0;

    const nearestIdx = this._findNearestIslandIdx(player?.position);
    this.lastOriginIdx = nearestIdx;
    this.missionChoices = this.generateMissionChoices(nearestIdx, player?.position);
    const receipt = {
      failed: true,
      isSpecial: Boolean(m?.isSpecial),
      speedTag: reasonTag,
      baseCash: 0,
      huntMult: 1,
      speedCashBonus: 0,
      payout: 0,
      timeAdded: 0,
      deliveries: this.deliveries,
    };
    this.onMissionReceipt?.(receipt);
  }

  _completeSpecialMission(player, islandIdx, extra = {}) {
    const m = this.activeMission;
    if (!m) return;
    const bonusCash = extra.bonusCash || 0;
    const huntMultUsed = this.huntMult;
    const payout = Math.round(m.basePts * huntMultUsed) + bonusCash;

    this.cash += payout;
    this.deliveries += 1;
    this.masterTimeLeft = Math.min(180, this.masterTimeLeft + m.masterBonusSec);
    this.onCashEarned?.(payout);

    const receipt = {
      isSpecial: true,
      speedTag: extra.gradeTag || 'BOSS CLEARED!',
      baseCash: m.basePts,
      huntMult: huntMultUsed,
      speedCashBonus: bonusCash,
      bonusLabel: extra.bonusLabel || 'Bonus',
      payout,
      timeAdded: m.masterBonusSec,
      deliveries: this.deliveries,
    };

    this._clearSpecialState();
    this._clearTrain();
    if (player) player.cargoSpeedMult = 1.0;
    this.phase = 'pick_mission';
    this.activeMission = null;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.huntMult = 1.0;
    sound.playPickup();

    this.lastOriginIdx = islandIdx;
    this.missionChoices = this.generateMissionChoices(islandIdx, player?.position);
    this.onMissionReceipt?.(receipt);
  }

  getSpecialHudStatus() {
    if (!this.active) return null;
    if (this.phase === 'defending') {
      return {
        kind: 'defense',
        label: '👑 BOSS STAGE · HARBOR HP',
        cur: Math.ceil(this.defenseHarborHp),
        max: this.defenseHarborMaxHp,
        extra: `HOLD ${Math.ceil(this.missionTimeLeft)}s`,
      };
    }
    if (this.phase === 'bounty_hunt' && this.bountyBoss && this.bountyBoss.alive) {
      return {
        kind: 'bounty',
        label: '👑 BOSS · ALPHA KRAKEN',
        cur: Math.ceil(this.bountyBoss.hp),
        max: this.bountyBoss.maxHp,
        extra: `${Math.ceil(this.missionTimeLeft)}s`,
      };
    }
    return null;
  }

  _completeDelivery(player, islandIdx) {
    const m = this.activeMission;
    if (!m) return;
    const ratio = this.missionTimeLimit > 0 ? this.missionTimeLeft / this.missionTimeLimit : 0;
    const speedBonusTime = ratio >= 0.35 ? 8 : ratio >= 0.1 ? 3 : 0;
    const speedTag = ratio >= 0.35 ? 'SPEEDY!' : ratio >= 0.1 ? 'NORMAL' : 'CLOSE!';
    const totalTimeAdd = m.masterBonusSec + speedBonusTime;
    const speedCashBonus = speedBonusTime * 15;
    const huntMultUsed = this.huntMult;
    const payout = Math.round(m.basePts * huntMultUsed) + speedCashBonus;

    this.cash += payout;
    this.deliveries += 1;
    this.masterTimeLeft = Math.min(180, this.masterTimeLeft + totalTimeAdd);
    this.onCashEarned?.(payout);

    const receipt = {
      speedTag,
      baseCash: m.basePts,
      huntMult: huntMultUsed,
      speedCashBonus,
      payout,
      timeAdded: totalTimeAdd,
      deliveries: this.deliveries,
    };

    this._clearTrain();
    player.cargoSpeedMult = 1.0;
    this.phase = 'pick_mission';
    this.activeMission = null;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.huntMult = 1.0;
    sound.playPickup();

    this.lastOriginIdx = islandIdx;
    this.missionChoices = this.generateMissionChoices(islandIdx, player.position);
    this.onMissionReceipt?.(receipt);
  }

  getMissionTargetsForHud(playerPos) {
    if (!this.active || !playerPos) return [];
    if (this.phase === 'pick_mission') {
      const out = [];
      for (const m of this.missionChoices || []) {
        const isl = CRAZY_ISLANDS[m.pickupIdx];
        if (!isl) continue;
        const { pos, up } = getIslandHarborPose(m.pickupIdx);
        const tierVis = getMissionTierVisual(m.colorTier);
        out.push({
          kind: 'missionPickup',
          islandIdx: m.pickupIdx,
          name: `${isl.name} Harbor`,
          label: formatMissionPriceLabel(m),
          color: tierVis.css,
          signColor: tierVis.signCss,
          pos,
          up,
          dist: worldSurfaceDistance(playerPos, pos),
          isSpecial: Boolean(m.isSpecial),
          mission: m,
        });
      }
      return out;
    }

    const active = this.getActiveTargetInfo(playerPos);
    if (!active) return [];
    const cash = Math.max(0, Math.round(this.activeMission?.baseCash || 0));
    const label =
      this.phase === 'to_deliver'
        ? `🏁 $${cash}`
        : this.phase === 'bounty_hunt'
          ? `🐙 $${cash}`
          : this.phase === 'defending' || this.phase === 'to_defense'
            ? `🛡️ $${cash}`
            : active.prefix;
    return [
      {
        kind: 'activeTarget',
        islandIdx: active.islandIdx,
        name: active.name,
        label,
        color: active.color,
        signColor: active.color,
        pos: active.pos,
        up: isBoardMode() ? new THREE.Vector3(0, 1, 0) : active.pos.clone().normalize(),
        dist: active.dist,
        isSpecial: Boolean(this.activeMission?.isSpecial),
        mission: this.activeMission,
      },
    ];
  }

  getActiveTargetInfo(playerPos, playerForward = null) {
    if (!this.active || !playerPos) return null;
    if (this.phase === 'bounty_hunt' && this.bountyBoss && this.bountyBoss.alive) {
      const dist = worldSurfaceDistance(playerPos, this.bountyBoss.position);
      return {
        islandIdx: this.activeMission?.pickupIdx ?? 0,
        name: 'Alpha Octopus',
        prefix: '🐙',
        color: '#f43f5e',
        pos: this.bountyBoss.position,
        dist,
      };
    }

    if (this.phase === 'pick_mission' && this.missionChoices?.length > 0) {
      const playerUp = isBoardMode() ? UP_Y : _tmpVec.copy(playerPos).normalize();
      let best = null;
      let bestScore = Infinity;
      for (const m of this.missionChoices) {
        const isl = CRAZY_ISLANDS[m.pickupIdx];
        if (!isl) continue;
        const { pos } = getIslandHarborPose(m.pickupIdx);
        const dist = worldSurfaceDistance(playerPos, pos);
        let score = dist;
        if (playerForward) {
          const dir = worldTangentDirection(playerPos, playerUp, pos, _awayVec);
          if (dir) {
            const align = dir.dot(playerForward);
            score = dist * (1.18 - 0.38 * Math.max(-1, Math.min(1, align)));
          }
        }
        if (score < bestScore) {
          bestScore = score;
          const tierVis = getMissionTierVisual(m.colorTier);
          best = {
            islandIdx: m.pickupIdx,
            name: `${isl.name} Harbor`,
            prefix: formatMissionPriceLabel(m),
            color: tierVis.css,
            pos,
            dist,
          };
        }
      }
      if (best) return best;
    }

    let idx = 0;
    let prefix = '🚕';
    let color = '#38bdf8';

    if (this.phase === 'to_pickup' && this.activeMission) {
      idx = this.activeMission.pickupIdx;
      prefix = '📦';
      color = '#facc15';
    } else if (this.phase === 'to_deliver' && this.activeMission) {
      idx = this.activeMission.deliverIdx;
      prefix = '🏁';
      const ratio = this.missionTimeLimit > 0 ? this.missionTimeLeft / this.missionTimeLimit : 1;
      color = ratio > 0.45 ? '#4ade80' : ratio > 0.2 ? '#facc15' : '#f87171';
    } else if (
      (this.phase === 'to_defense' || this.phase === 'defending') &&
      this.activeMission
    ) {
      idx = this.activeMission.pickupIdx;
      prefix = '🛡️';
      color = this.phase === 'defending' ? '#f43f5e' : '#c084fc';
    } else {
      idx = this._findNearestIslandIdx(playerPos);
    }

    const isl = CRAZY_ISLANDS[idx];
    if (!isl) return null;
    const { pos } = getIslandHarborPose(idx);
    const dist = worldSurfaceDistance(playerPos, pos);
    return {
      islandIdx: idx,
      name: `${isl.name} Harbor`,
      prefix,
      color,
      pos,
      dist,
    };
  }

  _updateBowArrow(time, player) {
    if (!this.bowArrow || !player || !player.alive) {
      if (this.bowArrow) this.bowArrow.group.visible = false;
      return;
    }

    const target = this.getActiveTargetInfo(player.position, player.forward);
    if (!target) {
      this.bowArrow.group.visible = false;
      return;
    }

    const dir = worldTangentDirection(player.position, player.up, target.pos, _arrowDir);
    if (!dir) {
      this.bowArrow.group.visible = false;
      return;
    }

    const colorHex = new THREE.Color(target.color).getHex();
    this.bowArrow.group.visible = true;
    this.bowArrow.mat.color.setHex(colorHex);
    this.bowArrow.mat.emissive.setHex(colorHex);

    const bob = Math.sin(time * 5.0) * 0.28;
    this.bowArrow.group.position
      .copy(player.position)
      .addScaledVector(player.up, 6.4 + bob)
      .addScaledVector(dir, 3.8);

    _arrowRight.crossVectors(player.up, dir).normalize();
    _arrowMat.makeBasis(_arrowRight, player.up, dir);
    this.bowArrow.group.quaternion.setFromRotationMatrix(_arrowMat);
  }
}
