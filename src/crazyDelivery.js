import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  setSurfaceQuaternion,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';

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
  const isl = CRAZY_ISLANDS[idx];
  const pierAngle = idx * 1.45;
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

function buildReefMesh(radius, height) {
  const g = new THREE.Group();
  const stoneMat = toonMat(0x5b6568, { surface: 'stone' });
  const capMat = toonMat(0x7b857e, { surface: 'stone' });

  const main = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.65, radius * 1.05, height, 7),
    stoneMat
  );
  main.position.y = height * 0.42;
  main.castShadow = true;
  main.receiveShadow = true;
  addInkEdges(main, 28);
  g.add(main);

  const spire = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.58, height * 0.7, 6),
    capMat
  );
  spire.position.set(radius * 0.18, height * 0.9, -radius * 0.12);
  spire.castShadow = true;
  addInkEdges(spire, 30);
  g.add(spire);

  return g;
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
  constructor(scene, onToast, onTimeUp = null, onCashEarned = null, onOpenDispatch = null) {
    this.scene = scene;
    this.onToast = onToast;
    this.onTimeUp = onTimeUp;
    this.onCashEarned = onCashEarned;
    this.onOpenDispatch = onOpenDispatch;

    this.active = false;
    this.dispatchOpen = false;
    this.phase = 'pick_mission'; // 'pick_mission' | 'to_pickup' | 'to_deliver' | 'to_defense' | 'defending' | 'bounty_hunt'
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

    this.reefs = [];
    this.dockBeacons = [];
    this.train = [];
    this.bowArrow = null;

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

  setMonsterManager(monsters) {
    this.monsters = monsters;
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

  findCorridorSpawnPoint(player, minDist = 28, maxDist = 66) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    if (!player || !player.alive) {
      return board
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(0, 1, 0).multiplyScalar(R);
    }

    const targetInfo = this.getActiveTargetInfo(player.position);
    let baseDir = player.forward.clone();
    if (targetInfo && Math.random() < 0.78) {
      const toTarget = worldTangentDirection(player.position, player.up, targetInfo.pos, _tmpVec);
      if (toTarget && toTarget.lengthSq() > 1e-5) baseDir.copy(toTarget);
    }
    baseDir.addScaledVector(player.up, -baseDir.dot(player.up));
    if (baseDir.lengthSq() < 1e-5) baseDir.set(0, 0, -1);
    else baseDir.normalize();

    const right = new THREE.Vector3().crossVectors(player.up, baseDir).normalize();

    for (let attempt = 0; attempt < 24; attempt++) {
      const dist = minDist + Math.random() * Math.max(4, maxDist - minDist);
      const spreadAngle = (Math.random() - 0.5) * 1.15; // ±33° forward corridor cone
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
    this._recycleTimer = 2.0;

    const maxKeepDist = 115;
    for (const s of ships) {
      if (!s.alive || s.team !== 'yellow') continue;
      if (worldSurfaceDistance(player.position, s.position) > maxKeepDist) {
        s.alive = false;
        s.sinking = true;
        s.sinkTimer = 99;
      }
    }
    if (monsters) {
      for (const bf of monsters.bombFish) {
        if (!bf.alive || bf.harborTarget) continue;
        if (worldSurfaceDistance(player.position, bf.position) > maxKeepDist) {
          bf.alive = false;
        }
      }
      for (const octo of monsters.octopuses) {
        if (!octo.alive || octo === this.bountyBoss) continue;
        if (worldSurfaceDistance(player.position, octo.position) > maxKeepDist) {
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
    this.dispatchOpen = false;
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

    this._spawnReefs();
    this._rebuildBeacons();

    const originIdx = this._findNearestIslandIdx(playerPos || getIslandWorldPos(CRAZY_ISLANDS[0]));
    this.lastOriginIdx = originIdx;
    this.missionChoices = this.generateMissionChoices(originIdx, playerPos);
    this.onOpenDispatch?.(this.missionChoices, originIdx);
  }

  clear() {
    this.active = false;
    this.dispatchOpen = false;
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

    for (const r of this.reefs) this.scene.remove(r.mesh);
    this.reefs = [];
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

  _spawnReefs() {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    const targetCount = 26;
    let attempts = 0;

    while (this.reefs.length < targetCount && attempts < 220) {
      attempts += 1;
      let pos;
      let up;
      if (board) {
        const b = half - 10;
        pos = new THREE.Vector3((Math.random() * 2 - 1) * b, 0, (Math.random() * 2 - 1) * b);
        up = new THREE.Vector3(0, 1, 0);
      } else {
        up = new THREE.Vector3(
          Math.random() * 2 - 1,
          Math.random() * 2 - 1,
          Math.random() * 2 - 1
        ).normalize();
        pos = up.clone().multiplyScalar(R);
      }

      // Keep clear of all islands + dock zones
      let tooClose = false;
      for (const isl of CRAZY_ISLANDS) {
        const ip = getIslandWorldPos(isl, _tmpVec);
        if (worldSurfaceDistance(pos, ip) < isl.radius + 11.5) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        for (const r of this.reefs) {
          if (worldSurfaceDistance(pos, r.position) < 16) {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;

      const radius = 2.4 + Math.random() * 1.4;
      const height = 4.5 + Math.random() * 3.5;
      const mesh = buildReefMesh(radius, height);
      mesh.position.copy(pos);
      if (!board) mesh.quaternion.setFromUnitVectors(UP_Y, up);
      mesh.rotation.y += Math.random() * Math.PI * 2;
      this.scene.add(mesh);

      this.reefs.push({ position: pos, up, radius, mesh });
    }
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

  resyncTopology(playerPos = null) {
    if (!this.active) return;
    if (this.phase === 'to_defense' || this.phase === 'defending' || this.phase === 'bounty_hunt') {
      this._clearSpecialState();
      this.phase = 'pick_mission';
      this.activeMission = null;
    }
    this._spawnReefsReset();
    this._rebuildBeacons();
    this.missionChoices = this.generateMissionChoices(this.lastOriginIdx, playerPos);
  }

  _spawnReefsReset() {
    for (const r of this.reefs) this.scene.remove(r.mesh);
    this.reefs = [];
    this._spawnReefs();
  }

  resolveShipCollisions(ships) {
    if (!this.active || !this.reefs.length) return;
    const board = isBoardMode();
    const R = getPlanetRadius();

    for (const s of ships) {
      if (!s.alive) continue;
      for (const reef of this.reefs) {
        const minDist = reef.radius + s.radius * 0.85;
        const d = worldSurfaceDistance(s.position, reef.position);
        if (d < minDist && d > 0.001) {
          const pushDir = worldTangentDirection(reef.position, reef.up, s.position, _tmpVec);
          if (pushDir) {
            if (board) {
              s.position.x = reef.position.x + pushDir.x * minDist;
              s.position.z = reef.position.z + pushDir.z * minDist;
            } else {
              const theta = minDist / R;
              s.up
                .copy(reef.up)
                .multiplyScalar(Math.cos(theta))
                .addScaledVector(pushDir, Math.sin(theta))
                .normalize();
              s.position.copy(s.up).multiplyScalar(R);
            }
            s.speed *= 0.72;
          }
        }
      }
    }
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

  generateMissionChoices(originIdx = 0, playerPos = null) {
    const startPos = playerPos ? playerPos.clone() : getIslandHarborPose(originIdx).pos;
    const maxSpan = isBoardMode()
      ? getBoardHalfSize() * 1.9
      : Math.PI * getPlanetRadius();

    // Periodic Special Mission (every N deliveries): disables all regular delivery missions
    const every = Math.max(1, Math.round(BASE_SHIP_STATS.crazySpecialEvery ?? 2));
    const shouldSpawnSpecial =
      every === 1 || (this.deliveries > 0 && this.deliveries % every === 0);
    if (shouldSpawnSpecial) {
      const specialType = this.specialCounter % 2 === 0 ? 'defense' : 'bounty';
      this.specialCounter += 1;

      const freeIslands = [];
      for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
        if (i === originIdx) continue;
        const { pos } = getIslandHarborPose(i);
        freeIslands.push({ idx: i, dist: worldSurfaceDistance(startPos, pos) });
      }
      if (freeIslands.length > 0) {
        let pool = freeIslands;
        if (specialType === 'bounty') {
          const midPool = freeIslands.filter(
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

      const budget = this.computeMissionBudget(
        startPos,
        originIdx,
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
        timeLimit: budget.timeLimit,
        masterBonusSec: sp.masterBonusSec,
        distance: budget.totalDist,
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

  acceptMission(mission, player = null) {
    if (!this.active || !mission) return;
    this._clearSpecialState();
    this._clearTrain();
    this.activeMission = mission;
    this.missionTimeLimit = mission.timeLimit;
    this.missionTimeLeft = mission.timeLimit;
    if (mission.type !== 'defense' && mission.type !== 'bounty') {
      this.masterTimeLeft = Math.min(240, this.masterTimeLeft + mission.timeLimit);
    }
    this.huntMult = 1.0;
    this.dispatchOpen = false;
    sound.playPickup();

    const pickName = CRAZY_ISLANDS[mission.pickupIdx]?.name || 'Pickup';
    if (mission.type === 'defense') {
      if (player && player.alive) {
        const { pos: hPos, up: hUp } = getIslandHarborPose(mission.pickupIdx);
        const deployPt = this._spawnSeawardOfHarbor(mission.pickupIdx, 9, 0);
        if (isBoardMode()) {
          player.position.set(deployPt.x, 0, deployPt.z);
          player.up.set(0, 1, 0);
        } else {
          player.up.copy(deployPt).normalize();
          player.position.copy(player.up).multiplyScalar(getPlanetRadius());
        }
        const awayFromHarbor = worldTangentDirection(hPos, hUp, player.position, _tmpVec);
        if (awayFromHarbor && awayFromHarbor.lengthSq() > 1e-5) {
          awayFromHarbor.addScaledVector(player.up, -awayFromHarbor.dot(player.up));
          if (awayFromHarbor.lengthSq() > 1e-5) {
            player.forward.copy(awayFromHarbor).normalize();
          }
        }
        player.wakeRibbon?.clear?.();
        player.mesh?.position.copy(player.position);
      }
      this._startDefenseSiege(mission.pickupIdx);
      return;
    }

    if (mission.type === 'bounty') {
      this.phase = 'bounty_hunt';
      if (this.monsters) {
        const spawnPt = this._spawnSeawardOfHarbor(mission.pickupIdx, 26, 0.5);
        this.bountyBoss = this.monsters.spawnOctopus(spawnPt, {
          isAlpha: true,
          scale: 1.55,
          hpMult: 2.2,
        });
      }
      this.onToast?.(
        `👑 BOSS STAGE! SLAY THE ALPHA KRAKEN NEAR ${pickName.toUpperCase()}!`,
        '#f43f5e'
      );
      return;
    }

    this.phase = 'to_pickup';
    const delName = CRAZY_ISLANDS[mission.deliverIdx]?.name || 'Destination';
    this.onToast?.(
      `🚕 +${mission.timeLimit}s TIME! PICK UP AT ${pickName.toUpperCase()} → ${delName.toUpperCase()}`,
      '#facc15'
    );
  }

  registerKill(kind, worldPos = null) {
    if (!this.active) return null;
    const timeBonus =
      kind === 'ship'
        ? 8
        : kind === 'octopus'
          ? 12
          : kind === 'largeBombFish'
            ? 5
            : 3;
    const multBonus =
      this.phase === 'pick_mission'
        ? 0
        : kind === 'ship'
          ? 0.35
          : kind === 'octopus'
            ? 0.5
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
    const elasticity = Math.max(0, Math.min(1, BASE_SHIP_STATS.uberCargoElasticity ?? 0.45));

    if (away && d > 0.01) {
      if (elasticity <= 0.001) {
        if (d > targetDist) {
          const pull = Math.min(1, dt * 15);
          c.position.x += (leaderPos.x + away.x * targetDist - c.position.x) * pull;
          c.position.y += (leaderPos.y + away.y * targetDist - c.position.y) * pull;
          c.position.z += (leaderPos.z + away.z * targetDist - c.position.z) * pull;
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
    if (!this.active || this.dispatchOpen) return;

    // 1. Master Clock countdown (paused during active Boss Stage fights!)
    const inBossFight = this.phase === 'defending' || this.phase === 'bounty_hunt';
    if (!this.timeUpTriggered && !inBossFight) {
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
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
      if (this.missionTimeLeft <= 0) {
        this._failMission(player, 'BOUNTY ESCAPED!');
        return;
      }
    } else if (this.phase === 'defending' && this.activeMission) {
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
      this._updateDefenseSiege(dt, player);
      if (!this.active || this.dispatchOpen) return;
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
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
      if (this.missionTimeLeft <= 0) {
        this._failMission(player, 'FAILED TO DELIVER');
        return;
      }
    }

    // 3. Animate harbor beacons (ONLY the single active target harbor glows!) & check harbor docking
    const nearestDispatchIdx =
      this.phase === 'pick_mission' && player
        ? this._findNearestIslandIdx(player.position)
        : this.lastOriginIdx;

    for (const b of this.dockBeacons) {
      const idx = b.islandIdx;
      let visible = false;
      let isActiveContractHarbor = false;
      let colorHex = 0x38bdf8;
      let signText = '🚕 HARBOR';
      let signColor = '#38bdf8';

      if (this.phase === 'pick_mission' && idx === nearestDispatchIdx) {
        visible = true;
        colorHex = 0x38bdf8;
        signText = '🚕 HARBOR';
        signColor = '#7dd3fc';
      } else if (this.phase === 'to_pickup' && this.activeMission?.pickupIdx === idx) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = 0xfacc15;
        signText = '📦 PICK UP';
        signColor = '#fde047';
      } else if (this.phase === 'to_deliver' && this.activeMission?.deliverIdx === idx) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = 0x4ade80;
        signText = '🏁 DROP OFF';
        signColor = '#86efac';
      } else if (
        (this.phase === 'to_defense' || this.phase === 'defending') &&
        this.activeMission?.pickupIdx === idx
      ) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = this.phase === 'defending' ? 0xf43f5e : 0xc084fc;
        signText = this.phase === 'defending' ? '🛡️ DEFEND!' : '🛡️ SOS HARBOR';
        signColor = '#f5d0fe';
      }

      b.visual.group.visible = visible;
      if (visible) {
        const flash = isActiveContractHarbor ? 0.5 + 0.5 * Math.sin(time * 8.0) : 0.35;
        b.visual.ringMat.color.setHex(colorHex);
        b.visual.beamMat.color.setHex(colorHex);
        b.visual.coreMat.color.setHex(colorHex);
        b.visual.ringMat.opacity = isActiveContractHarbor ? 0.65 + flash * 0.35 : 0.65;
        b.visual.beamMat.opacity = isActiveContractHarbor ? 0.32 + flash * 0.45 : 0.22;
        b.visual.coreMat.opacity = isActiveContractHarbor ? 0.45 + flash * 0.55 : 0.25;
        const pulse = 1 + Math.sin(time * (isActiveContractHarbor ? 6.5 : 3.2) + idx) * (isActiveContractHarbor ? 0.08 : 0.03);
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
          if (this.phase === 'pick_mission') {
            this.lastOriginIdx = idx;
            this.missionChoices = this.generateMissionChoices(idx, player.position);
            this.onOpenDispatch?.(this.missionChoices, idx);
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
    this.onOpenDispatch?.(this.missionChoices, nearestIdx, receipt);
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
    this.huntMult = 1.0;
    sound.playPickup();

    this.lastOriginIdx = islandIdx;
    this.missionChoices = this.generateMissionChoices(islandIdx, player?.position);
    this.onOpenDispatch?.(this.missionChoices, islandIdx, receipt);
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
    this.huntMult = 1.0;
    sound.playPickup();

    this.lastOriginIdx = islandIdx;
    this.missionChoices = this.generateMissionChoices(islandIdx, player.position);
    this.onOpenDispatch?.(this.missionChoices, islandIdx, receipt);
  }

  getActiveTargetInfo(playerPos) {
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

    const target = this.getActiveTargetInfo(player.position);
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
