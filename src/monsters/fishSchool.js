import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from '../config.js';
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
  offsetSurfacePoint,
  rotateAroundUp,
} from '../planet.js';
import { toonMat, addInkEdges } from '../toon.js';
import { sound } from '../audio.js';
import {
  createSurfaceEmergence,
  stepSurfaceEmergence,
  disposeSurfaceEmergence,
} from './shared.js';

const FISH_BODY_GEO = new THREE.ConeGeometry(0.42, 2.0, 5);
const FISH_DORSAL_GEO = new THREE.ConeGeometry(0.24, 0.75, 3);
const FISH_SPEAR_GEO = new THREE.ConeGeometry(0.1, 0.9, 4);
const FISH_WAKE_GEO = new THREE.PlaneGeometry(0.55, 2.4);
FISH_WAKE_GEO.rotateX(-Math.PI / 2);
const FISH_SHADOW_GEO = new THREE.CircleGeometry(1.15, 16);
FISH_SHADOW_GEO.rotateX(-Math.PI / 2);
const FISH_LAND_RING_GEO = new THREE.RingGeometry(0.76, 1.0, 20);
FISH_LAND_RING_GEO.rotateX(-Math.PI / 2);
const _upY = new THREE.Vector3(0, 1, 0);
const _landPos = new THREE.Vector3();
const _landUp = new THREE.Vector3();
const _landQuat = new THREE.Quaternion();
const _landColorStart = new THREE.Color(0x38bdf8);
const _landColorMid = new THREE.Color(0xfacc15);
const _landColorEnd = new THREE.Color(0xff4d4d);
const FISH_BODY_MAT = toonMat(0x285b7a);
const FISH_FIN_MAT = toonMat(0x9be2db);
const FISH_NOSE_MAT = toonMat(0xf5efe0);
const FISH_WAKE_MAT = new THREE.MeshBasicMaterial({
  color: 0xeaf8ff,
  transparent: true,
  opacity: 0.45,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const FISH_HIT_ALTITUDE = 2.35; // Ships can sail safely underneath fish leaping higher than this!
const MAX_FISH_PER_SCHOOL = 15;
const FISH_MAX_BUBBLE_TRACK_YAW = THREE.MathUtils.degToRad(25);

function pickFishSchoolSize(opts = null) {
  if (opts?.schoolSize != null) {
    return Math.max(1, Math.min(MAX_FISH_PER_SCHOOL, Math.round(opts.schoolSize)));
  }
  const rawMin = Math.round(BASE_SHIP_STATS.fishSchoolMinCount ?? 5);
  const rawMax = Math.round(BASE_SHIP_STATS.fishSchoolMaxCount ?? 9);
  const lo = Math.max(1, Math.min(MAX_FISH_PER_SCHOOL, Math.min(rawMin, rawMax)));
  const hi = Math.max(lo, Math.min(MAX_FISH_PER_SCHOOL, Math.max(rawMin, rawMax)));
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}
const _trackPort = new THREE.Vector3();
const _trackTarget = new THREE.Vector3();
const _trackUp = new THREE.Vector3();
const _trackFwd = new THREE.Vector3();
const _trackDesDir = new THREE.Vector3();

function isFishSpawnClear(pos, up) {
  const board = isBoardMode();
  const R = getPlanetRadius();
  const B = getBoardHalfSize();
  if (board) {
    if (Math.abs(pos.x) > B - 4.5 || Math.abs(pos.z) > B - 4.5) return false;
    if (Math.hypot(pos.x - (-B + 7.5), pos.z - (-B + 7.5)) < 17.5) return false;
    for (const isl of ISLANDS) {
      if (!isl.boardFrac) continue;
      const ix = isl.boardFrac[0] * B;
      const iz = isl.boardFrac[1] * B;
      if (Math.hypot(pos.x - ix, pos.z - iz) < (isl.radius || 12) + 4.0) return false;
    }
    return true;
  }
  for (const isl of ISLANDS) {
    if (surfaceDistance(up, isl.dir, R) < (isl.radius || 12) + 4.0) return false;
  }
  return true;
}

/**
 * Computes a predictive, jump-stride-aligned intercept spawn plan for a FishSchool
 * using the ship's live position, heading, and speed.
 * Supports solo choreographies (Cross-Bow Ambush, Head-On Gauntlet, Diagonal Cut)
 * and coordinated multi-school bursts (Scissor Cross-Wave & Staggered Pincer Cascade).
 */
export function planFishSchoolIntercept(player, opts = null) {
  const board = isBoardMode();
  const B = getBoardHalfSize();

  const speedMult = opts?.speedMult ?? 1.0;
  const speedScale = 0.85 + 0.15 * ((BASE_SHIP_STATS.enemySpeed ?? 7.2) / 7.2);
  const vFish = Math.max(4.0, (BASE_SHIP_STATS.fishSchoolSpeed ?? 11.5) * speedMult * speedScale);
  const windupTime = Math.max(0.2, BASE_SHIP_STATS.fishSchoolSpawnDelay ?? 0.85);
  const jumpPeriod = Math.max(0.5, BASE_SHIP_STATS.fishSchoolJumpPeriod ?? 1.8);
  const jumpStride = vFish * jumpPeriod;

  // Pick a readable travel window (~2.0-3.0s) snapped to half-jump strides so alternating
  // even/odd splash-down rings land directly across the player's lane while opposite rows soar overhead!
  const halfStrideSec = jumpPeriod * 0.5;
  const desiredTravelSec = 2.45;
  const halfSteps = Math.max(2, Math.round(desiredTravelSec / Math.max(0.25, halfStrideSec)));
  const tTravel = Math.max(1.5, Math.min(3.4, halfSteps * halfStrideSec));
  const dFish = Math.max(18, Math.min(48, vFish * tTravel));
  const tHit = windupTime + dFish / vFish;

  const burstIndex = Math.max(0, opts?.burstIndex ?? 0);
  const burstTotal = Math.max(1, opts?.burstTotal ?? 1);

  // Project ship's predicted intercept point ahead along its current heading
  const shipSpd = Math.max(0, player.speed || 0);
  const laneStagger =
    burstTotal >= 2 ? burstIndex * Math.max(9.5, Math.min(15.0, jumpStride * 0.6)) : 0;
  const leadDist = Math.max(14, Math.min(66, shipSpd * tHit)) + laneStagger;

  const iPos = player.position.clone();
  const iUp = player.up.clone().normalize();
  const iFwd = player.forward.clone();
  iFwd.addScaledVector(iUp, -iFwd.dot(iUp));
  if (iFwd.lengthSq() < 1e-5) arbitraryTangent(iUp, iFwd);
  else iFwd.normalize();

  if (board) {
    iPos.x = Math.max(-B + 10, Math.min(B - 10, iPos.x + iFwd.x * leadDist));
    iPos.z = Math.max(-B + 10, Math.min(B - 10, iPos.z + iFwd.z * leadDist));
    iPos.y = 0;
    iUp.set(0, 1, 0);
  } else {
    advanceWorldPose(iPos, iUp, iFwd, leadDist);
  }

  // Choose choreography + matching formation
  const sideFlip = opts?.sideHint ?? (Math.random() < 0.5 ? 1 : -1);
  let primaryAngleDeg = 84 * sideFlip; // angle of spawn vector relative to iFwd (0 = dead ahead, ±90 = flank)
  let pattern = 'cross';
  let chosenForm = opts?.formation || null;

  if (burstTotal >= 3) {
    // Staggered Pincer Cascade: Port flank -> Starboard flank -> Head-On Gauntlet
    const mod = burstIndex % 3;
    if (mod === 0) {
      primaryAngleDeg = 82 * sideFlip;
      pattern = 'scissor_port';
      if (!chosenForm) chosenForm = 'I';
    } else if (mod === 1) {
      primaryAngleDeg = -82 * sideFlip;
      pattern = 'scissor_stbd';
      if (!chosenForm) chosenForm = 'I';
    } else {
      primaryAngleDeg = (Math.random() - 0.5) * 16;
      pattern = 'head_on';
      if (!chosenForm) chosenForm = 'V';
    }
  } else if (burstTotal === 2) {
    // 2-School Scissor Cross-Wave: opposite flanks staggered down the shipping lane
    primaryAngleDeg = (burstIndex === 0 ? 84 : -84) * sideFlip;
    pattern = burstIndex === 0 ? 'scissor_a' : 'scissor_b';
    if (!chosenForm) chosenForm = Math.random() < 0.55 ? 'V' : 'I';
  } else {
    const roll = Math.random();
    if (roll < 0.45) {
      primaryAngleDeg = (78 + Math.random() * 14) * sideFlip;
      pattern = 'cross';
      if (!chosenForm) chosenForm = Math.random() < 0.5 ? 'V' : 'I';
    } else if (roll < 0.75) {
      primaryAngleDeg = (Math.random() - 0.5) * 20;
      pattern = 'head_on';
      if (!chosenForm) chosenForm = Math.random() < 0.72 ? 'V' : 'I';
    } else {
      primaryAngleDeg = (40 + Math.random() * 14) * sideFlip;
      pattern = 'diagonal';
      if (!chosenForm) chosenForm = Math.random() < 0.7 ? 'I' : 'V';
    }
  }

  // Ordered candidate list: primary choreography -> mirror side -> diagonals -> head-on -> tighter stride
  const candidates = [
    { deg: primaryAngleDeg, dScale: 1.0 },
    { deg: -primaryAngleDeg, dScale: 1.0 },
    { deg: 46 * sideFlip, dScale: 1.0 },
    { deg: -46 * sideFlip, dScale: 1.0 },
    { deg: 0, dScale: 1.0 },
    { deg: primaryAngleDeg, dScale: 0.76 },
    { deg: -primaryAngleDeg, dScale: 0.76 },
    { deg: 0, dScale: 0.76 },
  ];

  const iPort = new THREE.Vector3().crossVectors(iUp, iFwd).normalize();

  for (const cand of candidates) {
    const rad = THREE.MathUtils.degToRad(cand.deg);
    const dist = dFish * cand.dScale;
    const fwdOff = Math.cos(rad) * dist;
    const sideOff = Math.sin(rad) * dist;
    const sPos = new THREE.Vector3();
    const sUp = new THREE.Vector3();
    offsetSurfacePoint(iPos, iUp, iFwd, fwdOff, iPort, sideOff, sPos, sUp);

    if (worldSurfaceDistance(sPos, player.position) < 16) continue;
    if (!isFishSpawnClear(sPos, sUp)) continue;
    if (opts?.isInvalidPoint?.(sPos, sUp)) continue;

    return {
      spawnPosOrDir: board ? sPos : sUp,
      targetPosOrDir: board ? iPos : iUp,
      formation: chosenForm || 'V',
      pattern,
      tTravel: dist / vFish,
    };
  }

  // Fallback: keep cluster/safe spawn point, still aimed at predicted intercept point I!
  const fb = opts?.fallbackPos
    ? opts.fallbackPos.clone()
    : board
      ? player.position.clone().addScaledVector(iFwd, 36)
      : iUp.clone();
  return {
    spawnPosOrDir: fb,
    targetPosOrDir: board ? iPos : iUp,
    formation: chosenForm || 'V',
    pattern: 'fallback_lead',
    tTravel: dFish / vFish,
  };
}

/**
 * 3. School of Fish (V-shape or I-shape formation!)
 * Spawns away from player, locks one straight direction toward player's position at spawn,
 * flashes a brief telegraph, then darts fast in a single straight direction without homing.
 */
export class FishSchool {
  constructor(scene, spawnPosOrDir, targetPosOrDir, formation = 'V', opts = null) {
    this.scene = scene;
    this.type = 'fishSchool';
    this.formation = formation; // 'V' or 'I'
    this.alive = true;

    if (isBoardMode()) {
      this.centerUp = new THREE.Vector3(0, 1, 0);
      this.centerPos = new THREE.Vector3(spawnPosOrDir.x, 0, spawnPosOrDir.z);
      const tPos = new THREE.Vector3(targetPosOrDir.x, 0, targetPosOrDir.z);
      const tan = worldTangentDirection(this.centerPos, this.centerUp, tPos);
      this.forward = tan ? tan.clone() : new THREE.Vector3(0, 0, 1);
    } else {
      const R = getPlanetRadius();
      this.centerUp = spawnPosOrDir.clone().normalize();
      this.centerPos = this.centerUp.clone().multiplyScalar(R);
      const tDir = targetPosOrDir.clone().normalize();
      const tan = tangentDirection(this.centerUp, tDir);
      this.forward = tan ? tan.clone() : arbitraryTangent(this.centerUp);
    }

    // Alias position -> centerPos so SpawnFieldManager / spatial queries read a valid Vector3
    this.position = this.centerPos;

    this.initialForward = this.forward.clone();
    this.trackPlayer = opts?.player || null;
    this.tTravel = opts?.tTravel ?? 2.4;
    this.speedMult = opts?.speedMult ?? 1.0;
    this.speed = (BASE_SHIP_STATS.fishSchoolSpeed ?? 11.5) * this.speedMult; // Slower readable leaping school
    this.damageMult = opts?.damageMult ?? 1.0;
    this.age = 0;
    this.windupTime = Math.max(0.2, BASE_SHIP_STATS.fishSchoolSpawnDelay ?? 0.85);
    this.maxAge = this.windupTime + 11.5;
    this.stunTimer = 0;
    this.schoolSize = pickFishSchoolSize(opts);

    this.fish = [];
    this._buildFormation();
  }

  _createFishSlot(idx) {
    const root = new THREE.Group();
    const g = new THREE.Group();
    root.add(g);
    const body = new THREE.Mesh(FISH_BODY_GEO, FISH_BODY_MAT);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.5;
    addInkEdges(body, 32);
    g.add(body);

    const dorsal = new THREE.Mesh(FISH_DORSAL_GEO, FISH_FIN_MAT);
    dorsal.scale.set(0.25, 1.0, 1.0);
    dorsal.position.set(0, 0.95, -0.1);
    g.add(dorsal);

    const spear = new THREE.Mesh(FISH_SPEAR_GEO, FISH_NOSE_MAT);
    spear.rotation.x = Math.PI / 2;
    spear.position.set(0, 0.5, 1.35);
    g.add(spear);

    const wake = new THREE.Mesh(FISH_WAKE_GEO, FISH_WAKE_MAT);
    wake.position.set(0, 0.16, -1.6);
    g.add(wake);

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x051824,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(FISH_SHADOW_GEO, shadowMat);
    shadow.position.y = 0.08;
    shadow.visible = false;
    root.add(shadow);

    const landMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const landRing = new THREE.Mesh(FISH_LAND_RING_GEO, landMat);
    landRing.visible = false;
    this.scene.add(landRing);

    const riseDur = Math.min(0.34, this.windupTime * 0.4);
    const baseBubbleDur = Math.max(0.08, this.windupTime - riseDur);
    const emerge = createSurfaceEmergence(0.75, {
      bubbleDur: baseBubbleDur + idx * 0.03,
      riseDur,
      startDepth: -2.8,
      overshoot: 0.72,
    });
    root.add(emerge.group);
    g.visible = false;
    this.scene.add(root);

    return {
      mesh: root,
      bodyGroup: g,
      wake,
      shadow,
      shadowMat,
      landRing,
      landMat,
      emerge,
      position: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
      forward: new THREE.Vector3(0, 0, 1),
      quat: new THREE.Quaternion(),
      radius: 1.05,
      alive: false,
      row: idx,
      altitude: 0,
      lastPhase01: 0,
      phase: idx * 0.85,
    };
  }

  _ensureFishCapacity(count) {
    while (this.fish.length < count) {
      this.fish.push(this._createFishSlot(this.fish.length));
    }
  }

  _layoutActiveFish() {
    this._ensureFishCapacity(this.schoolSize);
    const port = new THREE.Vector3().crossVectors(this.centerUp, this.forward).normalize();
    const offsets = this._getFormationOffsets(this.schoolSize);
    const riseDur = Math.min(0.34, this.windupTime * 0.4);
    const baseBubbleDur = Math.max(0.08, this.windupTime - riseDur);

    for (let idx = 0; idx < this.fish.length; idx++) {
      const f = this.fish[idx];
      if (idx >= offsets.length) {
        f.alive = false;
        f.mesh.visible = false;
        if (f.landRing) f.landRing.visible = false;
        if (f.shadow) f.shadow.visible = false;
        if (f.emerge?.group) f.emerge.group.visible = false;
        continue;
      }

      const off = offsets[idx];
      f.row = off.row ?? idx;
      f.altitude = 0;
      f.lastPhase01 = f.row % 2 === 1 ? 0.5 : 0.0;
      offsetSurfacePoint(
        this.centerPos,
        this.centerUp,
        this.forward,
        off.fwd,
        port,
        off.side,
        f.position,
        f.up
      );
      f.forward.copy(this.forward);
      f.forward.addScaledVector(f.up, -f.forward.dot(f.up)).normalize();
      setSurfaceQuaternion(f.up, f.forward, f.quat);
      f.mesh.position.copy(f.position);
      f.mesh.quaternion.copy(f.quat);
      f.mesh.visible = true;
      f.bodyGroup.visible = false;
      f.bodyGroup.position.y = -2.8;
      f.bodyGroup.rotation.x = 0;
      if (f.shadow) f.shadow.visible = false;
      if (f.landRing) f.landRing.visible = false;
      if (f.wake) f.wake.visible = true;
      if (f.emerge) {
        f.emerge.state = 'bubbling';
        f.emerge.bubbleDur = baseBubbleDur + idx * 0.03;
        f.emerge.riseDur = riseDur;
        f.emerge.timer = baseBubbleDur + idx * 0.03;
        f.emerge.depthOffset = -2.8;
        f.emerge.splashed = false;
        f.emerge.group.visible = true;
      }
      f.alive = true;
    }
  }

  _buildFormation() {
    this._layoutActiveFish();
  }

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
  }

  update(dt, time, ships, combat) {
    if (!this.alive) return;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const B = getBoardHalfSize();

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      for (const f of this.fish) {
        if (!f.alive) continue;
        f.mesh.rotateZ(Math.sin(time * 16 + f.phase) * 0.08);
      }
      return;
    }

    this.age += dt;

    if (this.age >= this.maxAge) {
      this.alive = false;
      return;
    }

    // Brief underwater bubble -> pop-up emergence, then slow high-arcing leaps!
    const charging = this.age >= this.windupTime;
    const chargeAge = Math.max(0, this.age - this.windupTime);
    const speedScale = 0.85 + 0.15 * (BASE_SHIP_STATS.enemySpeed / 7.2);
    const curSpeed = charging ? this.speed * speedScale : 0.0;
    const jumpHeight = Math.max(0.5, BASE_SHIP_STATS.fishSchoolJumpHeight ?? 6.5);
    const jumpPeriod = Math.max(0.5, BASE_SHIP_STATS.fishSchoolJumpPeriod ?? 1.8);

    // Optional soft yaw tracking during early bubble delay (first 60% of windup, capped ±25°, hard-locked before breach)
    if (
      !charging &&
      BASE_SHIP_STATS.fishSchoolBubbleTrack &&
      this.age < this.windupTime * 0.6 &&
      this.trackPlayer &&
      this.trackPlayer.alive
    ) {
      this._updateBubbleTracking(dt, board, B);
    }

    let anyAlive = false;
    for (const f of this.fish) {
      if (!f.alive) continue;
      anyAlive = true;

      if (f.emerge && f.emerge.state !== 'done') {
        stepSurfaceEmergence(f.emerge, dt, () => {
          if (!this._breachSplashed) {
            this._breachSplashed = true;
            sound.playSplash(0.45);
          }
        });
      }

      if (curSpeed > 0.01) {
        if (board) {
          f.position.x += f.forward.x * curSpeed * dt;
          f.position.z += f.forward.z * curSpeed * dt;
          f.position.y = 0;
          f.up.set(0, 1, 0);

          // Dive out cleanly at board walls or corner bastion
          const hitWall = Math.abs(f.position.x) > B - 1.5 || Math.abs(f.position.z) > B - 1.5;
          const hitBastion = Math.hypot(f.position.x - (-B + 7.5), f.position.z - (-B + 7.5)) < 14.5;
          if (hitWall || hitBastion) {
            f.alive = false;
            f.mesh.visible = false;
            if (f.landRing) f.landRing.visible = false;
            continue;
          }
        } else {
          advanceWorldPose(f.position, f.up, f.forward, curSpeed * dt);
          for (const isl of ISLANDS) {
            if (surfaceDistance(f.up, isl.dir, R) < isl.radius + 0.8) {
              f.alive = false;
              f.mesh.visible = false;
              if (f.landRing) f.landRing.visible = false;
              break;
            }
          }
          if (!f.alive) continue;
        }
      }

      setSurfaceQuaternion(f.up, f.forward, f.quat);
      const emerging = f.emerge && f.emerge.state !== 'done';

      // Keep root glued to water surface so shadow stays on water; elevate bodyGroup along its arc!
      if (board) {
        f.mesh.position.set(f.position.x, 0, f.position.z);
      } else {
        f.mesh.position.copy(f.up).multiplyScalar(R);
      }
      f.mesh.quaternion.copy(f.quat);

      if (emerging || !charging) {
        f.altitude = 0;
        if (f.bodyGroup) {
          f.bodyGroup.visible = !f.emerge || f.emerge.state !== 'bubbling';
          f.bodyGroup.position.y = f.emerge && f.emerge.state !== 'done' ? f.emerge.depthOffset : 0;
          f.bodyGroup.rotation.x = 0;
        }
        if (f.shadow) f.shadow.visible = false;
        if (f.landRing) f.landRing.visible = false;
        if (f.wake) f.wake.visible = true;
      } else {
        // Even rows vs odd rows alternate by half a jump cycle (0.5)
        const rowOffset = f.row % 2 === 1 ? 0.5 : 0.0;
        const phase01 = ((chargeAge / jumpPeriod + rowOffset) % 1 + 1) % 1;
        if (chargeAge > 0.08 && phase01 < f.lastPhase01) {
          combat?.spawnMonsterSplash?.(f.position, 1.8);
        }
        f.lastPhase01 = phase01;

        const arcSin = Math.sin(phase01 * Math.PI);
        f.altitude = arcSin * jumpHeight;
        if (f.bodyGroup) {
          f.bodyGroup.visible = true;
          f.bodyGroup.position.y = f.altitude;
          // Pitch nose-up on launch, level at apex, nose-down on dive
          f.bodyGroup.rotation.x = -Math.cos(phase01 * Math.PI) * 0.62;
        }
        if (f.wake) f.wake.visible = f.altitude < 1.1;
        if (f.shadow && f.shadowMat) {
          f.shadow.visible = true;
          const hNorm = Math.min(1, f.altitude / Math.max(1, jumpHeight));
          f.shadow.scale.setScalar(1.25 - hNorm * 0.55);
          f.shadowMat.opacity = 0.52 - hNorm * 0.30;
        }

        // Predicted splash-down landing ring (shrinks & solidifies as fish approaches water)
        if (f.landRing && f.landMat) {
          const remDist = curSpeed * (1 - phase01) * jumpPeriod;
          let showRing = curSpeed > 0.1 && phase01 > 0.03 && phase01 < 0.98;
          if (showRing) {
            if (board) {
              const lx = f.position.x + f.forward.x * remDist;
              const lz = f.position.z + f.forward.z * remDist;
              if (Math.abs(lx) > B - 1.5 || Math.abs(lz) > B - 1.5) {
                showRing = false;
              } else {
                f.landRing.position.set(lx, 0.14, lz);
                f.landRing.quaternion.identity();
              }
            } else {
              const theta = remDist / R;
              _landUp
                .copy(f.up)
                .multiplyScalar(Math.cos(theta))
                .addScaledVector(f.forward, Math.sin(theta))
                .normalize();
              _landPos.copy(_landUp).multiplyScalar(R + 0.14);
              _landQuat.setFromUnitVectors(_upY, _landUp);
              f.landRing.position.copy(_landPos);
              f.landRing.quaternion.copy(_landQuat);
            }
          }
          f.landRing.visible = showRing;
          if (showRing) {
            // Shrink from 2.2m down to 0.75m and solidify cyan -> gold -> red on impact
            const radius = 2.25 - phase01 * 1.45;
            f.landRing.scale.setScalar(radius);
            f.landMat.opacity = 0.18 + phase01 * phase01 * 0.76;
            if (phase01 < 0.55) {
              f.landMat.color.lerpColors(_landColorStart, _landColorMid, phase01 / 0.55);
            } else {
              f.landMat.color.lerpColors(_landColorMid, _landColorEnd, (phase01 - 0.55) / 0.45);
            }
          }
        }
      }

      // Ram check against blue ships — only hits when low enough (players can sail UNDER high leaps!)
      if (charging && f.altitude <= FISH_HIT_ALTITUDE) {
        for (const s of ships) {
          if (!s.alive || s.team !== 'blue') continue;
          if (worldSurfaceDistance(f.position, s.position) <= f.radius + s.radius) {
            f.alive = false;
            f.mesh.visible = false;
            if (f.landRing) f.landRing.visible = false;
            sound.playHit();
            combat.spawnMonsterSplash(f.position, 3.2);
            const ramDmg = Math.max(1, Math.round((BASE_SHIP_STATS.fishSchoolDamage ?? 18) * (this.damageMult || 1.0)));
            const sunk = s.takeDamage(ramDmg);
            if (sunk) combat.notifyExternalShipSink(s, null);
            break;
          }
        }
      }
    }

    // Keep track of representative position for minimap
    const firstAlive = this.fish.find((f) => f.alive);
    if (firstAlive) {
      this.centerPos.copy(firstAlive.position);
      this.centerUp.copy(firstAlive.up);
    }
    if (!anyAlive) this.alive = false;
  }

  damageAt(impactPos, radius, damage, combat) {
    let hitAny = false;
    for (const f of this.fish) {
      if (!f.alive) continue;
      if (worldSurfaceDistance(f.position, impactPos) <= radius + f.radius + 0.6) {
        f.alive = false;
        f.mesh.visible = false;
        if (f.landRing) f.landRing.visible = false;
        combat.spawnMonsterSplash(f.position, 2.8);
        hitAny = true;
      }
    }
    if (!this.fish.some((f) => f.alive)) {
      this.alive = false;
    }
    return hitAny;
  }

  _getFormationOffsets(count = this.schoolSize || 7) {
    const n = Math.max(1, Math.min(MAX_FISH_PER_SCHOOL, Math.round(count)));
    const offsets = [];
    if (this.formation === 'V') {
      offsets.push({ fwd: 0, side: 0, row: 0 });
      let row = 1;
      while (offsets.length < n) {
        offsets.push({ fwd: -row * 2.6, side: row * 2.1, row });
        if (offsets.length < n) {
          offsets.push({ fwd: -row * 2.6, side: -row * 2.1, row });
        }
        row += 1;
      }
    } else {
      for (let i = 0; i < n; i++) {
        offsets.push({ fwd: -i * 2.5, side: i % 2 === 0 ? 0.35 : -0.35, row: i });
      }
    }
    return offsets;
  }

  _updateBubbleTracking(dt, board, B) {
    const p = this.trackPlayer;
    const remTime = Math.max(0.2, this.windupTime - this.age) + (this.tTravel || 2.4);
    const leadDist = Math.max(10, Math.min(60, Math.max(0, p.speed || 0) * remTime));

    _trackTarget.copy(p.position);
    _trackUp.copy(p.up).normalize();
    _trackFwd.copy(p.forward);
    _trackFwd.addScaledVector(_trackUp, -_trackFwd.dot(_trackUp));
    if (_trackFwd.lengthSq() < 1e-5) return;
    _trackFwd.normalize();

    if (board) {
      _trackTarget.x = Math.max(-B + 10, Math.min(B - 10, _trackTarget.x + _trackFwd.x * leadDist));
      _trackTarget.z = Math.max(-B + 10, Math.min(B - 10, _trackTarget.z + _trackFwd.z * leadDist));
      _trackTarget.y = 0;
    } else {
      advanceWorldPose(_trackTarget, _trackUp, _trackFwd, leadDist);
    }

    const desired = worldTangentDirection(this.centerPos, this.centerUp, _trackTarget, _trackDesDir);
    if (!desired) return;

    // Signed yaw from initialForward -> desired (clamped to ±25° so bubbles stay readable & fair)
    const initPort = _trackPort.crossVectors(this.centerUp, this.initialForward).normalize();
    const rawFromInit = Math.atan2(desired.dot(initPort), desired.dot(this.initialForward));
    const clampedFromInit = Math.max(
      -FISH_MAX_BUBBLE_TRACK_YAW,
      Math.min(FISH_MAX_BUBBLE_TRACK_YAW, rawFromInit)
    );
    const curFromInit = Math.atan2(this.forward.dot(initPort), this.forward.dot(this.initialForward));
    const diff = clampedFromInit - curFromInit;
    const maxStep = 1.65 * dt;
    const step = Math.max(-maxStep, Math.min(maxStep, diff));
    if (Math.abs(step) < 1e-4) return;

    rotateAroundUp(this.forward, this.centerUp, step);
    this.forward.addScaledVector(this.centerUp, -this.forward.dot(this.centerUp)).normalize();

    // Smoothly pivot the bubbling formation around lead/centerPos
    const port = _trackPort.crossVectors(this.centerUp, this.forward).normalize();
    const offsets = this._getFormationOffsets(this.schoolSize);
    for (let idx = 0; idx < Math.min(this.fish.length, offsets.length); idx++) {
      const f = this.fish[idx];
      if (!f.alive) continue;
      const off = offsets[idx];
      offsetSurfacePoint(
        this.centerPos,
        this.centerUp,
        this.forward,
        off.fwd,
        port,
        off.side,
        f.position,
        f.up
      );
      f.forward.copy(this.forward);
      f.forward.addScaledVector(f.up, -f.forward.dot(f.up)).normalize();
    }
  }

  deactivate() {
    this.alive = false;
    this.spawnSlot = null;
    this.spawnCluster = null;
    this.trackPlayer = null;
    for (const f of this.fish) {
      f.alive = false;
      f.mesh.visible = false;
      if (f.landRing) f.landRing.visible = false;
      if (f.emerge?.group) f.emerge.group.visible = false;
    }
  }

  reset(spawnPosOrDir, targetPosOrDir, formation = 'V', opts = null) {
    this.formation = formation;
    this.alive = true;
    this._breachSplashed = false;
    this.spawnSlot = null;
    this.spawnCluster = null;

    if (isBoardMode()) {
      this.centerUp.set(0, 1, 0);
      this.centerPos.set(spawnPosOrDir.x, 0, spawnPosOrDir.z);
      const tPos = new THREE.Vector3(targetPosOrDir.x, 0, targetPosOrDir.z);
      const tan = worldTangentDirection(this.centerPos, this.centerUp, tPos);
      this.forward.copy(tan || new THREE.Vector3(0, 0, 1));
    } else {
      const R = getPlanetRadius();
      this.centerUp.copy(spawnPosOrDir).normalize();
      this.centerPos.copy(this.centerUp).multiplyScalar(R);
      const tDir = targetPosOrDir.clone().normalize();
      const tan = tangentDirection(this.centerUp, tDir);
      this.forward.copy(tan || arbitraryTangent(this.centerUp));
    }

    this.initialForward.copy(this.forward);
    this.trackPlayer = opts?.player || null;
    this.tTravel = opts?.tTravel ?? 2.4;
    this.speedMult = opts?.speedMult ?? 1.0;
    this.speed = (BASE_SHIP_STATS.fishSchoolSpeed ?? 11.5) * this.speedMult;
    this.damageMult = opts?.damageMult ?? 1.0;
    this.age = 0;
    this.windupTime = Math.max(0.2, BASE_SHIP_STATS.fishSchoolSpawnDelay ?? 0.85);
    this.maxAge = this.windupTime + 11.5;
    this.stunTimer = 0;
    this.schoolSize = pickFishSchoolSize(opts);

    this._layoutActiveFish();
  }

  dispose() {
    for (const f of this.fish) {
      disposeSurfaceEmergence(f.emerge);
      f.shadowMat?.dispose?.();
      if (f.landRing) {
        this.scene.remove(f.landRing);
        f.landMat?.dispose?.();
      }
      this.scene.remove(f.mesh);
    }
    this.fish = [];
  }
}
