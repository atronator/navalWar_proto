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
  makeHealthBarSprite,
  drawHealthBar,
  createCreatureStunRing,
  createSurfaceEmergence,
  stepSurfaceEmergence,
  disposeSurfaceEmergence,
} from './shared.js';

const BOMB_BODY_GEO = new THREE.DodecahedronGeometry(1.15, 1);
const BOMB_BELLY_GEO = new THREE.SphereGeometry(0.92, 10, 8);
const BOMB_SPIKE_GEO = new THREE.ConeGeometry(0.22, 0.72, 5);
const BOMB_EYE_GEO = new THREE.SphereGeometry(0.24, 8, 8);
const BOMB_PUPIL_GEO = new THREE.SphereGeometry(0.11, 6, 6);
const BOMB_TAIL_GEO = new THREE.ConeGeometry(0.62, 1.05, 4);
BOMB_TAIL_GEO.rotateX(-Math.PI / 2);
const BOMB_BELLY_MAT = toonMat(0xf2dfc1);
const BOMB_SPIKE_MAT = toonMat(0x262e33);
const BOMB_EYE_MAT = new THREE.MeshBasicMaterial({ color: 0xffe466 });
const BOMB_PUPIL_MAT = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });

/**
 * 1 & 2. Small & Large Monster Bomb Fish
 * Swims toward player's boat; explodes on death or contact, damaging EVERYTHING nearby (including enemies!).
 */
export class BombFish {
  constructor(scene, posOrDir, isLarge = false, opts = null) {
    this.scene = scene;
    this.type = isLarge ? 'largeBombFish' : 'smallBombFish';
    this.isLarge = isLarge;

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
    const damageMult = opts?.damageMult ?? 1.0;

    this.maxHp = Math.max(
      4,
      Math.round(
        (isLarge ? (BASE_SHIP_STATS.largeBombHp ?? 52) : (BASE_SHIP_STATS.smallBombHp ?? 14)) * hpMult
      )
    );
    this.hp = this.maxHp;
    this.radius = isLarge ? 2.4 : 1.45;
    this.blastRadius = isLarge
      ? (BASE_SHIP_STATS.largeBombBlastRadius ?? 12.5)
      : (BASE_SHIP_STATS.smallBombBlastRadius ?? 7.8);
    this.blastDamage = Math.max(
      1,
      Math.round(
        (isLarge ? (BASE_SHIP_STATS.largeBombDamage ?? 44) : (BASE_SHIP_STATS.smallBombDamage ?? 28)) *
          damageMult
      )
    );
    this.baseSpeed =
      (isLarge ? (BASE_SHIP_STATS.largeBombSpeed ?? 4.4) : (BASE_SHIP_STATS.smallBombSpeed ?? 6.2)) *
      speedMult;
    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 48;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.leashState = 'engaged';
    this.leashReturnTimer = 0;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.turnRate = isLarge ? 1.15 : 1.75;
    this.alive = true;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.dizzyBellyUp = false;
    this.bowlState = null;
    this.onWakeDamage = null;
    this.phase = Math.random() * Math.PI * 2;

    this.mesh = this._buildMesh();
    this.stunVisual = createCreatureStunRing(this.isLarge ? 2.6 : 2.3, 1.15);
    this.mesh.add(this.stunVisual);
    this._syncTransform(0);
    scene.add(this.mesh);
  }

  _buildMesh() {
    const root = new THREE.Group();
    const g = new THREE.Group();
    this.bodyGroup = g;
    root.add(g);
    const s = this.isLarge ? 1.55 : 0.95;

    const bodyColor = this.isLarge ? 0x7a2844 : 0xc8433b;
    const bellyColor = 0xf2dfc1;
    const spikeColor = 0x262e33;

    this.bodyMat = toonMat(bodyColor);
    const body = new THREE.Mesh(BOMB_BODY_GEO, this.bodyMat);
    body.scale.set(0.95, 0.9, 1.15);
    body.position.y = 0.85;
    body.castShadow = true;
    addInkEdges(body, 32);
    g.add(body);

    // Cream puffer belly
    const belly = new THREE.Mesh(BOMB_BELLY_GEO, BOMB_BELLY_MAT);
    belly.scale.set(0.95, 0.65, 1.05);
    belly.position.set(0, 0.52, 0.1);
    g.add(belly);

    // Naval-mine spikes jutting around body
    const spikeDirs = [
      [0, 1, 0],
      [0.85, 0.5, 0.2],
      [-0.85, 0.5, 0.2],
      [0.85, 0.5, -0.4],
      [-0.85, 0.5, -0.4],
      [0, 0.7, -0.7],
      [0, 0.7, 0.7],
    ];
    for (const [sx, sy, sz] of spikeDirs) {
      const v = new THREE.Vector3(sx, sy, sz).normalize();
      const sp = new THREE.Mesh(BOMB_SPIKE_GEO, BOMB_SPIKE_MAT);
      sp.quaternion.setFromUnitVectors(UP_Y, v);
      sp.position.set(0, 0.85, 0).addScaledVector(v, 1.25);
      g.add(sp);
    }

    // Angry glowing yellow eyes
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(BOMB_EYE_GEO, BOMB_EYE_MAT);
      eye.position.set(side * 0.54, 1.08, 0.96);
      g.add(eye);
      const pupil = new THREE.Mesh(BOMB_PUPIL_GEO, BOMB_PUPIL_MAT);
      pupil.position.set(side * 0.56, 1.08, 1.15);
      g.add(pupil);
    }

    // Wiggling tail fin
    this.tail = new THREE.Mesh(BOMB_TAIL_GEO, toonMat(this.isLarge ? 0x9b3656 : 0xe05d44));
    this.tail.scale.set(0.32, 1.0, 1.0);
    this.tail.position.set(0, 0.85, -1.45);
    addInkEdges(this.tail);
    g.add(this.tail);

    // Pulsing warning ring on water
    this.warnMat = new THREE.MeshBasicMaterial({
      color: this.isLarge ? 0xf43f5e : 0xfb923c,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.warnRing = new THREE.Mesh(WARN_RING_GEO, this.warnMat);
    this.warnRing.position.y = 0.18;
    this.warnRing.scale.setScalar(1.9);
    g.add(this.warnRing);

    g.scale.setScalar(s);

    // Large bomb fish gets a health bar so player can track multi-hit progress!
    if (this.isLarge) {
      this.hpBar = makeHealthBarSprite(3.6);
      this.hpBar.sprite.position.set(0, 3.3, 0);
      g.add(this.hpBar.sprite);
      drawHealthBar(this.hpBar, 1, '#fb7185');
    }

    this.emerge = createSurfaceEmergence(this.isLarge ? 1.45 : 0.95, {
      bubbleDur: this.isLarge ? 0.9 : 0.72,
      riseDur: 0.36,
      startDepth: this.isLarge ? -4.8 : -3.4,
      overshoot: this.isLarge ? 0.95 : 0.72,
    });
    root.add(this.emerge.group);
    g.visible = false;

    return root;
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      const clampB = getBoardHalfSize() - 3.2;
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
    const bob = emerging ? 0 : Math.sin(time * 4.2 + this.phase) * 0.18;
    if (this.bodyGroup) {
      this.bodyGroup.visible = !this.emerge || this.emerge.state !== 'bubbling';
      if (emerging) {
        this.bodyGroup.position.y = this.emerge.depthOffset;
      } else if (!this.dizzyBellyUp && !this.bowlState) {
        this.bodyGroup.position.y = 0;
      }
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
    if (this.onWakeDamage && this.onWakeDamage(this, amount)) {
      this.hitFlash = 0.18;
      return false;
    }
    this.hp -= amount;
    this.hitFlash = 0.18;
    if (this.hpBar) {
      drawHealthBar(this.hpBar, Math.max(0, this.hp / this.maxHp), '#fb7185');
    }
    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.hitFlash = Math.max(this.hitFlash, 0.16);
    if (this.stunVisual) this.stunVisual.visible = true;
  }

  update(dt, time, player, ships, onExplode) {
    if (!this.alive) return;
    const board = isBoardMode();

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.18;
      this.bodyMat.emissive.setRGB(t * 0.9, t * 0.4, t * 0.15);
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(time * (this.isLarge ? 5.5 : 7.5) + this.phase);
      this.bodyMat.emissive.setRGB(pulse * 0.25, pulse * 0.04, 0);
    }

    if (this.emerge && this.emerge.state !== 'done') {
      const st = stepSurfaceEmergence(this.emerge, dt, () => {
        sound.playSplash(this.isLarge ? 0.5 : 0.35);
      });
      this._syncTransform(time);
      if (st === 'bubbling') return;
      if (st === 'rising') return;
    }

    if (this.bowlState) {
      const bs = this.bowlState;
      const step = bs.speed * dt;
      advanceWorldPose(this.position, this.up, bs.dir, step, 3.2, false);
      this.forward.copy(bs.dir);
      bs.traveled += step;
      if (this.bodyGroup) {
        this.bodyGroup.rotation.z = Math.PI;
        this.bodyGroup.rotation.y += dt * 16;
        this.bodyGroup.position.y = 1.65;
      }
      if (this.stunVisual) this.stunVisual.visible = false;
      this._syncTransform(time);
      if (bs.onStep?.(this, dt) || bs.traveled >= bs.maxDist) {
        this.bowlState = null;
        this.dizzyBellyUp = false;
        if (this.bodyGroup) {
          this.bodyGroup.rotation.set(0, 0, 0);
          this.bodyGroup.position.y = 0;
        }
        this.alive = false;
        onExplode(this);
      }
      return;
    }

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      if (this.stunVisual) {
        this.stunVisual.visible = this.stunTimer > 0;
        this.stunVisual.rotation.y = time * 5.5;
      }
      this._syncTransform(time);
      if (this.dizzyBellyUp && this.bodyGroup) {
        this.bodyGroup.rotation.z = Math.PI;
        this.bodyGroup.position.y = 1.65;
      }
      this.mesh.rotateZ(Math.sin(time * (this.dizzyBellyUp ? 12 : 15) + this.phase) * (this.dizzyBellyUp ? 0.22 : 0.24));
      return;
    } else {
      if (this.stunVisual && this.stunVisual.visible) this.stunVisual.visible = false;
      if (this.dizzyBellyUp) {
        this.dizzyBellyUp = false;
        if (this.bodyGroup) {
          this.bodyGroup.rotation.set(0, 0, 0);
          this.bodyGroup.position.y = 0;
        }
      }
    }

    // Steer toward harbor siege target (unless player ship is nearby, then aggro player!)
    const steer = new THREE.Vector3().copy(this.forward);
    let curSpeedMult = 1.0;
    if (this.harborTarget) {
      const chasePlayer =
        player && player.alive && worldSurfaceDistance(this.position, player.position) <= 18;
      const targetPos = chasePlayer ? player.position : this.harborTarget.pos;
      const dir = worldTangentDirection(this.position, this.up, targetPos, _tmpTan);
      if (dir) steer.copy(dir);
    } else {
      let target = player && player.alive ? player : null;
      if (!target) {
        for (const s of ships) {
          if (s.alive && s.team === 'blue') {
            target = s;
            break;
          }
        }
      }
      // 2-state disengage leash + aggroRange for cluster-owned Bomb Fish
      let leashedReturning = false;
      let outOfAggro = false;
      if (this.homePos && this.leashRadius > 0) {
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
          this.leashReturnTimer = 2.4;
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
          if (leashedReturning || homeDist > this.clusterRadius * 0.6) {
            steer.copy(toHome).addScaledVector(orbit, 0.25);
            curSpeedMult = leashedReturning ? 0.95 : 0.62;
          } else {
            steer.copy(orbit).addScaledVector(toHome, 0.22);
            curSpeedMult = 0.5;
          }
        }
      } else if (target) {
        const dir = worldTangentDirection(this.position, this.up, target.position, _tmpTan);
        if (dir) steer.copy(dir);
      }
    }

    if (board) {
      // Avoid top-corner harbor bastion on the isometric board
      const B = getBoardHalfSize();
      _bastionPos.set(-B + 7.5, 0, -B + 7.5);
      const dist = worldSurfaceDistance(this.position, _bastionPos);
      const safe = 14.5 + this.radius + 5;
      if (dist < safe && dist > 0.05) {
        const away = worldTangentDirection(_bastionPos, this.up, this.position, _tmpRepel);
        if (away) {
          steer.addScaledVector(away, ((safe - dist) / safe) * 3.0);
        }
      }
    } else {
      const R = getPlanetRadius();
      for (const isl of ISLANDS) {
        if (this.harborTarget?.islandDir && isl.dir === this.harborTarget.islandDir) continue;
        const dist = surfaceDistance(this.up, isl.dir, R);
        const safe = isl.radius + this.radius + 7;
        if (dist < safe && dist > 0.05) {
          const away = tangentDirection(isl.dir, this.up, _tmpRepel);
          if (away) {
            away.addScaledVector(this.up, -away.dot(this.up));
            if (away.lengthSq() > 1e-5) {
              steer.addScaledVector(away.normalize(), ((safe - dist) / safe) * 3.0);
            }
          }
        }
      }
    }

    steer.addScaledVector(this.up, -steer.dot(this.up));
    if (steer.lengthSq() > 1e-5) {
      steer.normalize();
      const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
      const angleDiff = Math.atan2(steer.dot(port), steer.dot(this.forward));
      const maxTurn = this.turnRate * dt;
      rotateAroundUp(this.forward, this.up, Math.max(-maxTurn, Math.min(maxTurn, angleDiff)));
    }

    const speedScale = BASE_SHIP_STATS.enemySpeed / 7.2;
    advanceWorldPose(this.position, this.up, this.forward, this.baseSpeed * speedScale * curSpeedMult * dt, 3.2, true);

    // Tail wiggle & pulsing warning ring
    this.tail.rotation.y = Math.sin(time * 12 + this.phase) * 0.45;
    const ringScale = 1.65 + Math.sin(time * 6.5 + this.phase) * 0.28;
    this.warnRing.scale.setScalar(ringScale);

    this._syncTransform(time);

    // Detonate on contact with targeted siege harbor
    if (
      this.harborTarget &&
      worldSurfaceDistance(this.position, this.harborTarget.pos) <=
        this.harborTarget.radius + this.radius
    ) {
      this.alive = false;
      this.harborTarget.onHit?.(this.isLarge ? 22 : 12);
      onExplode(this);
      return;
    }

    // Detonate on contact with player or allied blue ship!
    for (const s of ships) {
      if (!s.alive || s.team !== 'blue') continue;
      if (worldSurfaceDistance(this.position, s.position) <= this.radius + s.radius + 0.4) {
        this.alive = false;
        onExplode(this);
        return;
      }
    }
  }

  deactivate() {
    this.alive = false;
    this.harborTarget = null;
    this.spawnSlot = null;
    this.spawnCluster = null;
    this.dizzyBellyUp = false;
    this.bowlState = null;
    this.onWakeDamage = null;
    if (this.bodyGroup) {
      this.bodyGroup.rotation.set(0, 0, 0);
      this.bodyGroup.position.y = 0;
    }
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
    const damageMult = opts?.damageMult ?? 1.0;
    this.maxHp = Math.max(
      4,
      Math.round(
        (this.isLarge ? (BASE_SHIP_STATS.largeBombHp ?? 52) : (BASE_SHIP_STATS.smallBombHp ?? 14)) * hpMult
      )
    );
    this.hp = this.maxHp;
    this.blastRadius = this.isLarge
      ? (BASE_SHIP_STATS.largeBombBlastRadius ?? 12.5)
      : (BASE_SHIP_STATS.smallBombBlastRadius ?? 7.8);
    this.blastDamage = Math.max(
      1,
      Math.round(
        (this.isLarge ? (BASE_SHIP_STATS.largeBombDamage ?? 44) : (BASE_SHIP_STATS.smallBombDamage ?? 28)) *
          damageMult
      )
    );
    this.baseSpeed =
      (this.isLarge ? (BASE_SHIP_STATS.largeBombSpeed ?? 4.4) : (BASE_SHIP_STATS.smallBombSpeed ?? 6.2)) *
      speedMult;
    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 48;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.leashState = 'engaged';
    this.leashReturnTimer = 0;
    this.harborTarget = null;
    this.alive = true;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.dizzyBellyUp = false;
    this.bowlState = null;
    this.onWakeDamage = null;
    if (this.bodyGroup) {
      this.bodyGroup.rotation.set(0, 0, 0);
      this.bodyGroup.position.y = 0;
    }
    this.phase = Math.random() * Math.PI * 2;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    if (this.stunVisual) this.stunVisual.visible = false;
    if (this.bodyMat?.emissive) this.bodyMat.emissive.setRGB(0, 0, 0);
    if (this.hpBar) drawHealthBar(this.hpBar, 1, '#fb7185');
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
    this.scene.remove(this.mesh);
    this.warnMat.dispose();
    disposeSurfaceEmergence(this.emerge);
    if (this.hpBar) this.hpBar.tex.dispose();
  }
}
