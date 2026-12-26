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
} from '../planet.js';
import { toonMat, addInkEdges } from '../toon.js';
import { sound } from '../audio.js';
import {
  createSurfaceEmergence,
  stepSurfaceEmergence,
  disposeSurfaceEmergence,
} from './shared.js';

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

    this.speed = (BASE_SHIP_STATS.fishSchoolSpeed ?? 16.5) * (opts?.speedMult ?? 1.0); // Fast darting school!
    this.damageMult = opts?.damageMult ?? 1.0;
    this.age = 0;
    this.windupTime = 0.85;
    this.maxAge = 8.5;
    this.stunTimer = 0;

    this.fish = [];
    this._buildFormation();
  }

  _buildFormation() {
    const port = new THREE.Vector3().crossVectors(this.centerUp, this.forward).normalize();
    const offsets = [];

    if (this.formation === 'V') {
      // V-chevron of 7 fast swordfish
      offsets.push({ fwd: 0, side: 0 });
      for (let i = 1; i <= 3; i++) {
        offsets.push({ fwd: -i * 2.2, side: i * 1.9 });
        offsets.push({ fwd: -i * 2.2, side: -i * 1.9 });
      }
    } else {
      // I-shape torpedo line of 7 fish
      for (let i = 0; i < 7; i++) {
        offsets.push({ fwd: -i * 2.1, side: i % 2 === 0 ? 0.35 : -0.35 });
      }
    }

    const bodyMat = toonMat(0x285b7a);
    const finMat = toonMat(0x9be2db);
    const noseMat = toonMat(0xf5efe0);

    for (let idx = 0; idx < offsets.length; idx++) {
      const off = offsets[idx];
      const fPos = new THREE.Vector3();
      const fUp = new THREE.Vector3();
      offsetSurfacePoint(
        this.centerPos,
        this.centerUp,
        this.forward,
        off.fwd,
        port,
        off.side,
        fPos,
        fUp
      );
      const fFwd = this.forward.clone();
      fFwd.addScaledVector(fUp, -fFwd.dot(fUp)).normalize();

      const root = new THREE.Group();
      const g = new THREE.Group();
      root.add(g);
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.0, 5), bodyMat);
      body.rotation.x = Math.PI / 2;
      body.position.y = 0.5;
      addInkEdges(body, 32);
      g.add(body);

      const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.75, 3), finMat);
      dorsal.scale.set(0.25, 1.0, 1.0);
      dorsal.position.set(0, 0.95, -0.1);
      g.add(dorsal);

      const spear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.9, 4), noseMat);
      spear.rotation.x = Math.PI / 2;
      spear.position.set(0, 0.5, 1.35);
      g.add(spear);

      // Subtle wake chevron under each darting fish
      const wake = new THREE.Mesh(
        new THREE.PlaneGeometry(0.55, 2.4),
        new THREE.MeshBasicMaterial({
          color: 0xeaf8ff,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(0, 0.16, -1.6);
      g.add(wake);

      const emerge = createSurfaceEmergence(0.75, {
        bubbleDur: 0.52 + idx * 0.04,
        riseDur: 0.34,
        startDepth: -2.8,
        overshoot: 0.72,
      });
      root.add(emerge.group);
      g.visible = false;

      const quat = new THREE.Quaternion();
      setSurfaceQuaternion(fUp, fFwd, quat);
      root.position.copy(fPos);
      root.quaternion.copy(quat);
      this.scene.add(root);

      this.fish.push({
        mesh: root,
        bodyGroup: g,
        emerge,
        position: fPos,
        up: fUp,
        forward: fFwd,
        quat,
        radius: 1.05,
        alive: true,
        phase: idx * 0.85,
      });
    }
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

    // Brief underwater bubble -> pop-up emergence, then charge straight ahead!
    const charging = this.age >= this.windupTime;
    const speedScale = 0.85 + 0.15 * (BASE_SHIP_STATS.enemySpeed / 7.2);
    const curSpeed = charging ? this.speed * speedScale : 0.0;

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
      if (f.bodyGroup) {
        f.bodyGroup.visible = !f.emerge || f.emerge.state !== 'bubbling';
        f.bodyGroup.position.y = f.emerge && f.emerge.state !== 'done' ? f.emerge.depthOffset : 0;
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
            this.scene.remove(f.mesh);
            continue;
          }
        } else {
          advanceWorldPose(f.position, f.up, f.forward, curSpeed * dt);
          for (const isl of ISLANDS) {
            if (surfaceDistance(f.up, isl.dir, R) < isl.radius + 0.8) {
              f.alive = false;
              this.scene.remove(f.mesh);
              break;
            }
          }
          if (!f.alive) continue;
        }
      }

      setSurfaceQuaternion(f.up, f.forward, f.quat);
      const emerging = f.emerge && f.emerge.state !== 'done';
      const hop = emerging ? 0 : Math.abs(Math.sin(time * 9.5 + f.phase)) * 0.45;
      if (board) {
        f.mesh.position.set(f.position.x, hop, f.position.z);
      } else {
        f.mesh.position.copy(f.up).multiplyScalar(R + hop);
      }
      f.mesh.quaternion.copy(f.quat);

      // Ram check against blue ships (player + allies)
      if (charging) {
        for (const s of ships) {
          if (!s.alive || s.team !== 'blue') continue;
          if (worldSurfaceDistance(f.position, s.position) <= f.radius + s.radius) {
            f.alive = false;
            this.scene.remove(f.mesh);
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
        this.scene.remove(f.mesh);
        combat.spawnMonsterSplash(f.position, 2.8);
        hitAny = true;
      }
    }
    if (!this.fish.some((f) => f.alive)) {
      this.alive = false;
    }
    return hitAny;
  }

  dispose() {
    for (const f of this.fish) {
      disposeSurfaceEmergence(f.emerge);
      if (f.alive) this.scene.remove(f.mesh);
    }
    this.fish = [];
  }
}
