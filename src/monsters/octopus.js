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
  rotateAroundUp,
} from '../planet.js';
import { toonMat, addInkEdges } from '../toon.js';
import { sound } from '../audio.js';
import {
  UP_Y,
  _tmpTan,
  _tmpRepel,
  _bastionPos,
  WARN_RING_GEO,
  SLAM_FILL_GEO,
  makeHealthBarSprite,
  drawHealthBar,
  createCreatureStunRing,
  createSurfaceEmergence,
  stepSurfaceEmergence,
  disposeSurfaceEmergence,
} from './shared.js';

const SLAM_DOT_GEO = new THREE.CircleGeometry(0.42, 12);
SLAM_DOT_GEO.rotateX(-Math.PI / 2);
const SHOCKWAVE_RING_GEO = new THREE.RingGeometry(0.76, 1.0, 32);
SHOCKWAVE_RING_GEO.rotateX(-Math.PI / 2);
const BASE_OCTOPUS_RADIUS = 3.2;

let sharedTentacleSegGeos = null;
function getSharedTentacleSegGeos() {
  if (sharedTentacleSegGeos) return sharedTentacleSegGeos;
  const segCount = 7;
  const segLen = 1.32;
  sharedTentacleSegGeos = [];
  for (let k = 0; k < segCount; k++) {
    const t0 = k / segCount;
    const t1 = (k + 1) / segCount;
    const rBot = 0.56 * (1 - t0 * 0.82);
    const rTop = 0.56 * (1 - t1 * 0.82);
    const cyl = new THREE.CylinderGeometry(Math.max(0.06, rTop), rBot, segLen, 10);
    const cap = new THREE.SphereGeometry(rBot * 0.98, 8, 8);
    const sucker = k < segCount - 1 ? new THREE.SphereGeometry(rBot * 0.34, 6, 6) : null;
    cyl.userData.sharedGeo = true;
    cap.userData.sharedGeo = true;
    if (sucker) sucker.userData.sharedGeo = true;
    sharedTentacleSegGeos.push({ cyl, cap, sucker, rBot });
  }
  return sharedTentacleSegGeos;
}

/**
 * Build a smooth 7-segment articulated octopus tentacle chain (nested pivots for fluid S-wave motion!)
 */
function buildSmoothTentacle(tentacleMat, suckerMat, scale = 1.0) {
  const root = new THREE.Group();
  const segments = [];
  const segGeos = getSharedTentacleSegGeos();
  const segLen = 1.32;
  let parent = root;

  for (let k = 0; k < segGeos.length; k++) {
    const sg = segGeos[k];
    const joint = new THREE.Group();
    joint.position.y = k === 0 ? 0 : segLen * 0.94;
    parent.add(joint);

    // Smooth tapered limb segment (shared geometry!)
    const cyl = new THREE.Mesh(sg.cyl, tentacleMat);
    cyl.position.y = segLen * 0.5;
    cyl.castShadow = true;
    joint.add(cyl);

    // Rounded joint cap so bending looks seamless & organic
    const cap = new THREE.Mesh(sg.cap, tentacleMat);
    joint.add(cap);

    // Pale cream suction cups along underside (+Z side of tentacle)
    if (sg.sucker) {
      const sucker = new THREE.Mesh(sg.sucker, suckerMat);
      sucker.scale.set(1, 0.6, 0.55);
      sucker.position.set(0, segLen * 0.5, sg.rBot * 0.82);
      joint.add(sucker);
    }

    segments.push(joint);
    parent = joint;
  }

  if (scale !== 1.0) root.scale.setScalar(scale);
  return { root, segments };
}

/**
 * 4. Giant Octopus (Kraken Mini-Boss)
 * Articulated tentacles that telegraph a slam zone and whip down onto nearby boats!
 * Drops multiple upgrade buoys + Wave Bomb when defeated.
 */
export class Octopus {
  constructor(scene, posOrDir, opts = null) {
    this.scene = scene;
    this.type = 'octopus';
    this.isAlpha = Boolean(opts?.isAlpha);

    if (isBoardMode()) {
      this.up = new THREE.Vector3(0, 1, 0);
      this.position = new THREE.Vector3(posOrDir.x, 0, posOrDir.z);
      const a = Math.random() * Math.PI * 2;
      this.forward = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    } else {
      this.up = posOrDir.clone().normalize();
      this.forward = arbitraryTangent(this.up);
      this.position = this.up.clone().multiplyScalar(getPlanetRadius());
    }

    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    this.hpMult = hpMult;
    this.speedMult = speedMult;
    this.damageMult = opts?.damageMult ?? 1.0;
    this.maxHp = Math.max(15, Math.round((BASE_SHIP_STATS.octopusHp ?? 95) * (this.isAlpha ? 1.0 : hpMult)));
    this.hp = this.maxHp;
    this.alphaScale = this.isAlpha ? (opts?.scale ?? 1.55) : 1.0;
    this.currentScale = this.alphaScale;
    this.radius = BASE_OCTOPUS_RADIUS;
    this.baseSpeed = (BASE_SHIP_STATS.octopusSpeed ?? 3.8) * speedMult;
    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 56;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.leashState = 'engaged';
    this.leashReturnTimer = 0;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.alive = true;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.phase = Math.random() * Math.PI * 2;

    // Multi-leg ocean slam attack & expanding shockwave state
    this.attackCooldown = 2.4;
    this.slam = null;
    this.shockwaves = [];

    this.mesh = this._buildMesh();
    if (this.isAlpha) {
      this.maxHp = Math.round(this.maxHp * (opts?.hpMult ?? 2.2));
      this.hp = this.maxHp;
      if (this.bodyMat) this.bodyMat.emissive.setHex(0x6b1d3a);
      if (this.tentacleMat) this.tentacleMat.emissive.setHex(0x4a1228);
      if (this.hpBar) drawHealthBar(this.hpBar, 1, '#c084fc');
    }
    this.syncScale();
    this._syncTransform(0);
    scene.add(this.mesh);
  }

  syncScale() {
    const userSc = Math.max(0.4, Math.min(4.0, Number(BASE_SHIP_STATS.octopusScale) || 1.0));
    const totalSc = this.alphaScale * userSc;
    if (Math.abs(totalSc - this.currentScale) < 0.001 && this.mesh?.scale.x === totalSc) return;
    this.currentScale = totalSc;
    if (this.mesh) this.mesh.scale.setScalar(totalSc);
    this.radius = BASE_OCTOPUS_RADIUS * totalSc;
  }

  _buildMesh() {
    const root = new THREE.Group();
    const g = new THREE.Group();
    this.bodyGroup = g;
    root.add(g);

    this.bodyMat = toonMat(0x7c3a6c);
    const spotMat = toonMat(0xb86b9d);
    this.tentacleMat = toonMat(0x692f5b);
    this.suckerMat = toonMat(0xf0d6c2);

    // Bulbous kraken head/mantle rising out of the ocean
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 12), this.bodyMat);
    head.scale.set(1.0, 1.32, 1.08);
    head.position.set(0, 2.35, -0.2);
    head.castShadow = true;
    addInkEdges(head, 32);
    g.add(head);

    // Mantle spots
    for (const [sx, sy, sz] of [
      [1.1, 3.3, 0.3],
      [-1.0, 3.6, -0.4],
      [0.3, 4.1, -0.9],
    ]) {
      const spot = new THREE.Mesh(new THREE.SphereGeometry(0.46, 8, 8), spotMat);
      spot.position.set(sx, sy, sz);
      g.add(spot);
    }

    // Glowing golden predator eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x16121a });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), eyeMat);
      eye.position.set(side * 1.12, 1.85, 1.48);
      g.add(eye);
      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.14), pupilMat);
      pupil.position.set(side * 1.18, 1.85, 1.86);
      g.add(pupil);
    }

    // 6 Long, smooth 7-segment articulated tentacles circling the octopus!
    this.tentacles = [];
    const tCount = 6;
    for (let i = 0; i < tCount; i++) {
      const angle = (i / tCount) * Math.PI * 2 + 0.3;
      const anchor = new THREE.Group();
      anchor.position.set(Math.sin(angle) * 1.55, 0.35, Math.cos(angle) * 1.55);
      anchor.rotation.y = angle;

      const { root, segments } = buildSmoothTentacle(this.tentacleMat, this.suckerMat, 1.0);
      anchor.add(root);
      g.add(anchor);

      this.tentacles.push({
        anchor,
        root,
        segments,
        baseAngle: angle,
        phase: i * 1.05,
        submerge: 0, // 0 = visible waving idle, 1 = tucked underwater while attacking
      });
    }

    // Overhead health bar
    this.hpBar = makeHealthBarSprite(4.6);
    this.hpBar.sprite.position.set(0, 6.4, 0);
    g.add(this.hpBar.sprite);
    drawHealthBar(this.hpBar, 1, '#c084fc');

    this.stunVisual = createCreatureStunRing(5.3, 1.85);
    g.add(this.stunVisual);

    this.emerge = createSurfaceEmergence(this.isAlpha ? 3.0 : 2.1, {
      bubbleDur: 1.2,
      riseDur: 0.52,
      startDepth: this.isAlpha ? -9.5 : -6.8,
      overshoot: this.isAlpha ? 1.5 : 1.15,
    });
    root.add(this.emerge.group);
    g.visible = false;

    return root;
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      const clampB = getBoardHalfSize() - 4.5;
      if (ratio) {
        this.position.x = Math.max(-clampB, Math.min(clampB, this.position.x * ratio));
        this.position.z = Math.max(-clampB, Math.min(clampB, this.position.z * ratio));
      }
      this.up.set(0, 1, 0);
    } else {
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }
    this._syncTransform(0);
  }

  _syncTransform(time) {
    const emerging = this.emerge && this.emerge.state !== 'done';
    const bob = emerging ? 0 : Math.sin(time * 2.2 + this.phase) * 0.28;
    if (this.bodyGroup) {
      this.bodyGroup.visible = !this.emerge || this.emerge.state !== 'bubbling';
      this.bodyGroup.position.y = emerging ? this.emerge.depthOffset : 0;
    }
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    if (isBoardMode()) {
      this.mesh.position.set(this.position.x, bob, this.position.z);
    } else {
      const R = getPlanetRadius();
      this.position.copy(this.up).multiplyScalar(R);
      this.mesh.position.copy(this.up).multiplyScalar(R + bob);
    }
    this.mesh.quaternion.copy(this.surfaceQuat);
  }

  takeDamage(amount) {
    if (!this.alive) return false;
    this.hp -= amount;
    this.hitFlash = 0.18;
    drawHealthBar(this.hpBar, Math.max(0, this.hp / this.maxHp), '#c084fc');
    if (this.hp <= 0) {
      this.alive = false;
      this._clearSlam();
      return true;
    }
    return false;
  }

  _spawnOceanShockwave(pos, upDir, maxRadius) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const group = new THREE.Group();
    if (board) {
      group.position.set(pos.x, 0.36, pos.z);
    } else {
      group.position.copy(upDir).multiplyScalar(R + 0.36);
      group.quaternion.setFromUnitVectors(UP_Y, upDir);
    }
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(SHOCKWAVE_RING_GEO, outerMat);
    outer.scale.setScalar(0.8);
    group.add(outer);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(SHOCKWAVE_RING_GEO, innerMat);
    inner.position.y = 0.08;
    inner.scale.setScalar(0.5);
    group.add(inner);

    this.scene.add(group);
    this.shockwaves.push({
      group,
      outer,
      inner,
      outerMat,
      innerMat,
      age: 0,
      dur: 0.78,
      maxRadius,
    });
  }

  _updateShockwaves(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const u = Math.min(1, sw.age / sw.dur);
      if (u >= 1) {
        this.scene.remove(sw.group);
        sw.outerMat.dispose();
        sw.innerMat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const easeOut = 1 - Math.pow(1 - u, 3);
      sw.outer.scale.setScalar(Math.max(0.5, sw.maxRadius * easeOut));
      sw.inner.scale.setScalar(Math.max(0.3, sw.maxRadius * 0.72 * easeOut));
      sw.outerMat.opacity = 0.92 * (1 - u);
      sw.innerMat.opacity = 0.72 * Math.pow(1 - u, 1.3);
    }
  }

  _clearShockwaves() {
    for (const sw of this.shockwaves) {
      this.scene.remove(sw.group);
      sw.outerMat.dispose();
      sw.innerMat.dispose();
    }
    this.shockwaves.length = 0;
  }

  _startTentacleSlam(targetPos, combat) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const totalSc = this.currentScale || 1.0;
    const slamRadius = Math.max(4.4, 5.4 * (0.65 + 0.35 * totalSc));
    const telegraphDur = Math.max(0.45, BASE_SHIP_STATS.octopusDelay || 2.0);

    // Choose 1–3 tentacles facing closest to the target to visibly rear up & slam the ocean!
    const toTarget = worldTangentDirection(this.position, this.up, targetPos, _tmpTan) || this.forward;
    const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
    const targetLocalAngle = Math.atan2(toTarget.dot(port), toTarget.dot(this.forward));

    const scored = this.tentacles.map((t, idx) => {
      let d = Math.abs(t.baseAngle - targetLocalAngle);
      while (d > Math.PI) d = Math.abs(d - Math.PI * 2);
      return { idx, d, angle: t.baseAngle };
    });
    scored.sort((a, b) => a.d - b.d);

    const roll = Math.random();
    const legCount = this.isAlpha
      ? (roll < 0.35 ? 2 : 3)
      : (roll < 0.38 ? 1 : roll < 0.8 ? 2 : 3);
    const chosen = scored.slice(0, legCount);
    const reachDist = Math.max(6.2, 8.8 * totalSc);

    const legs = [];
    for (const ch of chosen) {
      const worldAngleDir = this.forward
        .clone()
        .multiplyScalar(Math.cos(ch.angle))
        .addScaledVector(port, Math.sin(ch.angle))
        .normalize();

      let legPos;
      let legUp;
      if (board) {
        const B = getBoardHalfSize() - 3.5;
        legPos = new THREE.Vector3(
          Math.max(-B, Math.min(B, this.position.x + worldAngleDir.x * reachDist)),
          0,
          Math.max(-B, Math.min(B, this.position.z + worldAngleDir.z * reachDist))
        );
        legUp = UP_Y.clone();
      } else {
        const theta = reachDist / Math.max(1, R);
        legUp = this.up
          .clone()
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(worldAngleDir, Math.sin(theta))
          .normalize();
        legPos = legUp.clone().multiplyScalar(R);
      }

      const reticleGroup = new THREE.Group();
      if (board) {
        reticleGroup.position.set(legPos.x, 0.24, legPos.z);
      } else {
        reticleGroup.position.copy(legUp).multiplyScalar(R + 0.24);
        reticleGroup.quaternion.setFromUnitVectors(UP_Y, legUp);
      }

      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xff4757,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outer = new THREE.Mesh(WARN_RING_GEO, outerMat);
      outer.scale.setScalar(slamRadius);
      reticleGroup.add(outer);

      const fillMat = new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const fill = new THREE.Mesh(SLAM_FILL_GEO, fillMat);
      fill.scale.setScalar(0.1);
      reticleGroup.add(fill);

      const dotMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const centerDot = new THREE.Mesh(SLAM_DOT_GEO, dotMat);
      reticleGroup.add(centerDot);

      this.scene.add(reticleGroup);

      legs.push({
        tentacleIdx: ch.idx,
        localAngle: ch.angle,
        targetPos: legPos,
        targetDir: legUp,
        radius: slamRadius,
        reticleGroup,
        outer,
        fill,
        centerDot,
        mats: [outerMat, fillMat, dotMat],
      });
    }

    this.slam = {
      legs,
      legSet: new Set(legs.map((l) => l.tentacleIdx)),
      phase: 'telegraph', // 'telegraph' -> 'slam' -> 'recover'
      timer: 0,
      telegraphDur,
      slamDur: 0.3,
      recoverDur: 0.72,
      damaged: false,
    };
  }

  _clearSlam() {
    if (!this.slam) return;
    for (const leg of this.slam.legs || []) {
      this.scene.remove(leg.reticleGroup);
      for (const m of leg.mats) m.dispose();
    }
    this.slam = null;
  }

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.hitFlash = Math.max(this.hitFlash, 0.16);
    if (this.stunVisual) this.stunVisual.visible = true;
  }

  update(dt, time, player, ships, combat) {
    if (!this.alive) return;
    this.syncScale();
    this._updateShockwaves(dt);
    const board = isBoardMode();
    const R = getPlanetRadius();

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.18;
      this.bodyMat.emissive.setRGB(t * 0.85, t * 0.25, t * 0.55);
    } else {
      this.bodyMat.emissive.setRGB(0, 0, 0);
    }

    if (this.emerge && this.emerge.state !== 'done') {
      const st = stepSurfaceEmergence(this.emerge, dt, () => {
        sound.playSplash(0.8);
        combat.spawnMonsterSplash(this.position, 6.2, false);
      });
      this._syncTransform(time);
      if (st === 'bubbling' || st === 'rising') return;
    }

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      if (this.stunVisual) {
        this.stunVisual.visible = this.stunTimer > 0;
        this.stunVisual.rotation.y = time * 5.2;
      }
      this._syncTransform(time);
      this.mesh.rotateZ(Math.sin(time * 13 + this.phase) * 0.14);
      return;
    } else if (this.stunVisual && this.stunVisual.visible) {
      this.stunVisual.visible = false;
    }

    // Smooth traveling-wave idle animation + dramatic multi-leg raise/slam animation!
    for (let i = 0; i < this.tentacles.length; i++) {
      const t = this.tentacles[i];
      t.submerge = 0;
      t.root.visible = true;
      t.root.position.y = 0;
      t.root.scale.setScalar(1);

      const isSlamLeg = this.slam && this.slam.legSet.has(i);
      const segs = t.segments;

      if (isSlamLeg) {
        const sl = this.slam;
        if (sl.phase === 'telegraph') {
          const u = Math.min(1, sl.timer / Math.max(0.1, sl.telegraphDur));
          const raise = 1 - Math.pow(1 - u, 2.2);
          const tremble = u > 0.65 ? Math.sin(time * 40 + i) * 0.08 * (u - 0.65) : 0;
          for (let k = 0; k < segs.length; k++) {
            // Rear straight UP high into the sky, coiling back menacingly
            if (k === 0) {
              segs[k].rotation.x = 0.52 - raise * 0.85 + tremble;
              segs[k].rotation.z = tremble * 0.8;
            } else {
              segs[k].rotation.x = -0.18 * raise + tremble * 0.5;
              segs[k].rotation.z = tremble * 0.4;
            }
          }
        } else if (sl.phase === 'slam') {
          const u = Math.min(1, sl.timer / Math.max(0.05, sl.slamDur));
          const whip = Math.pow(u, 0.55); // Snappy violent downward whip!
          for (let k = 0; k < segs.length; k++) {
            if (k === 0) {
              segs[k].rotation.x = -0.33 + whip * 1.98;
              segs[k].rotation.z = 0;
            } else {
              segs[k].rotation.x = -0.18 + whip * 0.24;
              segs[k].rotation.z = 0;
            }
          }
        } else {
          // Recover smoothly from slammed flat back to idle curve
          const u = Math.min(1, sl.timer / Math.max(0.05, sl.recoverDur));
          const ease = 1 - Math.pow(1 - u, 2);
          for (let k = 0; k < segs.length; k++) {
            const wave = Math.sin(time * 2.7 - k * 0.68 + t.phase);
            if (k === 0) {
              segs[k].rotation.x = 1.65 * (1 - ease) + (0.52 + wave * 0.18) * ease;
              segs[k].rotation.z = 0;
            } else {
              const curlBias = k < 3 ? 0.14 : -0.22;
              segs[k].rotation.x = 0.06 * (1 - ease) + (curlBias + wave * 0.18) * ease;
              segs[k].rotation.z = 0;
            }
          }
        }
        continue;
      }

      // Rich organic multi-joint S-wave curl & lateral sway for non-attacking legs
      for (let k = 0; k < segs.length; k++) {
        const wave = Math.sin(time * 2.7 - k * 0.68 + t.phase);
        const sway = Math.cos(time * 2.0 - k * 0.52 + t.phase * 1.3);
        if (k === 0) {
          segs[k].rotation.x = 0.52 + wave * 0.18;
          segs[k].rotation.z = sway * 0.14;
        } else {
          const curlBias = k < 3 ? 0.14 : -0.22;
          segs[k].rotation.x = curlBias + wave * (0.2 + k * 0.045);
          segs[k].rotation.z = sway * (0.1 + k * 0.025);
        }
      }
    }

    // Move deliberately toward medium tentacle-strike range from player (with 2-state disengage leash if cluster-owned)
    const target = player && player.alive ? player : ships.find((s) => s.alive && s.team === 'blue');
    let leashedReturning = false;
    let outOfAggro = false;
    if (!this.isAlpha && this.homePos && this.leashRadius > 0) {
      const homeDist = worldSurfaceDistance(this.position, this.homePos);
      if (this.leashReturnTimer > 0) this.leashReturnTimer = Math.max(0, this.leashReturnTimer - dt);
      if (this.leashState === 'returning') {
        if (homeDist <= this.clusterRadius * 0.65 && this.leashReturnTimer <= 0) {
          this.leashState = 'engaged';
        } else {
          leashedReturning = true;
        }
      } else if (homeDist > this.leashRadius) {
        this.leashState = 'returning';
        this.leashReturnTimer = 2.6;
        leashedReturning = true;
      }
      if (!leashedReturning && this.aggroRange > 0 && target) {
        if (worldSurfaceDistance(this.position, target.position) > this.aggroRange) {
          outOfAggro = true;
        }
      }
    }

    if (leashedReturning || outOfAggro) {
      const homeDist = worldSurfaceDistance(this.position, this.homePos);
      const toHome = worldTangentDirection(this.position, this.up, this.homePos, _tmpTan);
      if (toHome) {
        const orbit = new THREE.Vector3().crossVectors(this.up, toHome).multiplyScalar(this.orbitDir).normalize();
        const desired = leashedReturning || homeDist > this.clusterRadius * 0.6
          ? toHome.clone().addScaledVector(orbit, 0.25).normalize()
          : orbit.addScaledVector(toHome, 0.2).normalize();
        const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
        const angleDiff = Math.atan2(desired.dot(port), desired.dot(this.forward));
        rotateAroundUp(this.forward, this.up, Math.max(-0.9 * dt, Math.min(0.9 * dt, angleDiff)));
        const speedScale = BASE_SHIP_STATS.enemySpeed / 7.2;
        const moveMult = leashedReturning ? 0.95 : 0.48;
        advanceWorldPose(this.position, this.up, this.forward, this.baseSpeed * speedScale * moveMult * dt, 4.5, true);
      }
    } else if (target) {
      const dist = worldSurfaceDistance(this.position, target.position);
      const toTarget = worldTangentDirection(this.position, this.up, target.position, _tmpTan);
      if (toTarget) {
        const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
        const angleDiff = Math.atan2(toTarget.dot(port), toTarget.dot(this.forward));
        rotateAroundUp(this.forward, this.up, Math.max(-0.9 * dt, Math.min(0.9 * dt, angleDiff)));

        if (dist > 14) {
          const speedScale = BASE_SHIP_STATS.enemySpeed / 7.2;
          advanceWorldPose(
            this.position,
            this.up,
            this.forward,
            this.baseSpeed * speedScale * dt,
            4.5,
            true
          );
        }
      }

      if (!this.slam) {
        this.attackCooldown -= dt;
        const triggerDist = Math.max(26, 16 * (this.currentScale || 1.0));
        if (this.attackCooldown <= 0 && dist <= triggerDist) {
          this.attackCooldown = 2.6;
          const leadSec = Math.min(1.0, (BASE_SHIP_STATS.octopusDelay || 2.0) * 0.45);
          let slamPos;
          if (board) {
            const B = getBoardHalfSize() - 4;
            slamPos = new THREE.Vector3(
              Math.max(-B, Math.min(B, target.position.x + target.forward.x * target.speed * leadSec)),
              0,
              Math.max(-B, Math.min(B, target.position.z + target.forward.z * target.speed * leadSec))
            );
          } else {
            const slamDir = target.up
              .clone()
              .addScaledVector(target.forward, (target.speed * leadSec) / R)
              .normalize();
            slamPos = slamDir.multiplyScalar(R);
          }
          this._startTentacleSlam(slamPos, combat);
        }
      }
    }

    // Avoid corner bastion (board) or islands (sphere)
    if (board) {
      const B = getBoardHalfSize();
      _bastionPos.set(-B + 7.5, 0, -B + 7.5);
      const dist = worldSurfaceDistance(this.position, _bastionPos);
      const safe = 14.5 + this.radius + 3;
      if (dist < safe && dist > 0.05) {
        const away = worldTangentDirection(_bastionPos, this.up, this.position, _tmpRepel);
        if (away) {
          this.position.x = _bastionPos.x + away.x * safe;
          this.position.z = _bastionPos.z + away.z * safe;
        }
      }
    } else {
      for (const isl of ISLANDS) {
        const dist = surfaceDistance(this.up, isl.dir, R);
        const safe = isl.radius + this.radius + 4;
        if (dist < safe && dist > 0.05) {
          const away = tangentDirection(isl.dir, this.up, _tmpRepel);
          if (away) {
            const theta = safe / R;
            this.up
              .copy(isl.dir)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(away, Math.sin(theta))
              .normalize();
            this.position.copy(this.up).multiplyScalar(R);
            this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
          }
        }
      }
    }

    // Update 3-phase multi-leg ocean slam: Telegraph (raise legs + warning rings) -> Slam (splash + shockwaves!) -> Recover
    if (this.slam) {
      const sl = this.slam;
      sl.timer += dt;

      // Keep warning rings anchored right under where each attacking leg will hit the ocean
      const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
      const reachDist = Math.max(6.2, 8.8 * (this.currentScale || 1.0));
      for (const leg of sl.legs) {
        if (sl.phase === 'telegraph') {
          const worldAngleDir = this.forward
            .clone()
            .multiplyScalar(Math.cos(leg.localAngle))
            .addScaledVector(port, Math.sin(leg.localAngle))
            .normalize();
          if (board) {
            const B = getBoardHalfSize() - 3.5;
            leg.targetPos.set(
              Math.max(-B, Math.min(B, this.position.x + worldAngleDir.x * reachDist)),
              0,
              Math.max(-B, Math.min(B, this.position.z + worldAngleDir.z * reachDist))
            );
            leg.reticleGroup.position.set(leg.targetPos.x, 0.24, leg.targetPos.z);
          } else {
            const theta = reachDist / Math.max(1, R);
            leg.targetDir
              .copy(this.up)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(worldAngleDir, Math.sin(theta))
              .normalize();
            leg.targetPos.copy(leg.targetDir).multiplyScalar(R);
            leg.reticleGroup.position.copy(leg.targetDir).multiplyScalar(R + 0.24);
            leg.reticleGroup.quaternion.setFromUnitVectors(UP_Y, leg.targetDir);
          }
        } else if (!board) {
          leg.targetPos.copy(leg.targetDir).multiplyScalar(R);
          leg.reticleGroup.position.copy(leg.targetDir).multiplyScalar(R + 0.24);
        }
      }

      if (sl.phase === 'telegraph') {
        const u = Math.min(1, sl.timer / sl.telegraphDur);
        const pulse = u > 0.72 ? 1 + Math.sin(time * 28) * 0.06 : 1;
        for (const leg of sl.legs) {
          leg.fill.scale.setScalar(Math.max(0.12, leg.radius * u));
          leg.outer.scale.setScalar(leg.radius * pulse);
        }
        if (sl.timer >= sl.telegraphDur) {
          sl.phase = 'slam';
          sl.timer = 0;
        }
      } else if (sl.phase === 'slam') {
        const u = Math.min(1, sl.timer / sl.slamDur);
        const fade = Math.max(0, 1 - u * 1.8);
        for (const leg of sl.legs) {
          leg.mats[0].opacity = 0.94 * fade;
          leg.mats[1].opacity = 0.28 * fade;
          leg.mats[2].opacity = 0.9 * fade;
        }

        if (!sl.damaged && u >= 0.45) {
          sl.damaged = true;
          sound.playSplash(Math.min(2.2, 1.35 + sl.legs.length * 0.25));
          combat.shake(Math.min(0.6, 0.24 + sl.legs.length * 0.1));
          const hitShips = new Set();

          for (const leg of sl.legs) {
            combat.spawnMonsterSplash(leg.targetPos, leg.radius + 1.8, true);
            this._spawnOceanShockwave(leg.targetPos, leg.targetDir, leg.radius * 2.35);

            for (const s of ships) {
              if (!s.alive || s.team !== 'blue' || hitShips.has(s)) continue;
              const hitR = leg.radius * 1.3 + s.radius;
              if (worldSurfaceDistance(s.position, leg.targetPos) <= hitR) {
                hitShips.add(s);
                const slamDmg = Math.max(1, Math.round((BASE_SHIP_STATS.octopusDamage ?? 28) * (this.damageMult || 1.0)));
                const sunk = s.takeDamage(slamDmg);
                if (sunk) combat.notifyExternalShipSink(s, null);
              }
            }
          }
        }

        if (sl.timer >= sl.slamDur) {
          sl.phase = 'recover';
          sl.timer = 0;
        }
      } else if (sl.phase === 'recover') {
        if (sl.timer >= sl.recoverDur) {
          this._clearSlam();
        }
      }
    }

    this._syncTransform(time);
  }

  deactivate() {
    this.alive = false;
    this.spawnSlot = null;
    this.spawnCluster = null;
    this._clearSlam();
    this._clearShockwaves();
    this.mesh.visible = false;
    if (this.stunVisual) this.stunVisual.visible = false;
    if (this.emerge?.group) this.emerge.group.visible = false;
  }

  reset(posOrDir, opts = null) {
    if (isBoardMode()) {
      this.up.set(0, 1, 0);
      this.position.set(posOrDir.x, 0, posOrDir.z);
      const a = Math.random() * Math.PI * 2;
      this.forward.set(Math.sin(a), 0, Math.cos(a));
    } else {
      this.up.copy(posOrDir).normalize();
      this.forward.copy(arbitraryTangent(this.up));
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    this.hpMult = hpMult;
    this.speedMult = speedMult;
    this.damageMult = opts?.damageMult ?? 1.0;
    this.maxHp = Math.max(15, Math.round((BASE_SHIP_STATS.octopusHp ?? 95) * hpMult));
    this.hp = this.maxHp;
    this.baseSpeed = (BASE_SHIP_STATS.octopusSpeed ?? 3.8) * speedMult;
    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 56;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.leashState = 'engaged';
    this.leashReturnTimer = 0;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.alive = true;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.attackCooldown = 2.4;
    this._clearSlam();
    this._clearShockwaves();
    this.syncScale();
    if (this.bodyMat?.emissive) this.bodyMat.emissive.setRGB(0, 0, 0);
    if (this.tentacleMat?.emissive) this.tentacleMat.emissive.setRGB(0, 0, 0);
    if (this.stunVisual) this.stunVisual.visible = false;
    if (this.hpBar) drawHealthBar(this.hpBar, 1, '#c084fc');
    if (this.emerge) {
      this.emerge.timer = 0;
      this.emerge.done = false;
      this.emerge.breachSplashDone = false;
      if (this.emerge.group) this.emerge.group.visible = true;
    }
    this.mesh.visible = true;
    this._syncTransform(0);
  }

  dispose() {
    this._clearSlam();
    this._clearShockwaves();
    this.scene.remove(this.mesh);
    disposeSurfaceEmergence(this.emerge);
    if (this.hpBar) this.hpBar.tex.dispose();
  }
}
