import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from './config.js';
import {
  getPlanetRadius,
  surfaceDistance,
  tangentDirection,
  setSurfaceQuaternion,
  arbitraryTangent,
  advanceOnSphere,
  rotateAroundUp,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpTan = new THREE.Vector3();
const _tmpRepel = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

const WARN_RING_GEO = new THREE.RingGeometry(0.84, 1.0, 28);
WARN_RING_GEO.rotateX(-Math.PI / 2);
const SLAM_FILL_GEO = new THREE.CircleGeometry(1.0, 28);
SLAM_FILL_GEO.rotateX(-Math.PI / 2);
const SLAM_DOT_GEO = new THREE.CircleGeometry(0.42, 12);
SLAM_DOT_GEO.rotateX(-Math.PI / 2);

/**
 * Build a smooth 7-segment articulated octopus tentacle chain (nested pivots for fluid S-wave motion!)
 */
function buildSmoothTentacle(tentacleMat, suckerMat, scale = 1.0) {
  const root = new THREE.Group();
  const segments = [];
  const segCount = 7;
  const segLen = 1.32 * scale;
  let parent = root;

  for (let k = 0; k < segCount; k++) {
    const t0 = k / segCount;
    const t1 = (k + 1) / segCount;
    const rBot = (0.56 * (1 - t0 * 0.82)) * scale;
    const rTop = (0.56 * (1 - t1 * 0.82)) * scale;

    const joint = new THREE.Group();
    joint.position.y = k === 0 ? 0 : segLen * 0.94;
    parent.add(joint);

    // Smooth tapered limb segment
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.06, rTop), rBot, segLen, 10),
      tentacleMat
    );
    cyl.position.y = segLen * 0.5;
    cyl.castShadow = true;
    joint.add(cyl);

    // Rounded joint cap so bending looks seamless & organic
    const cap = new THREE.Mesh(new THREE.SphereGeometry(rBot * 0.98, 8, 8), tentacleMat);
    joint.add(cap);

    // Pale cream suction cups along underside (+Z side of tentacle)
    if (k < segCount - 1) {
      const sucker = new THREE.Mesh(new THREE.SphereGeometry(rBot * 0.34, 6, 6), suckerMat);
      sucker.scale.set(1, 0.6, 0.55);
      sucker.position.set(0, segLen * 0.5, rBot * 0.82);
      joint.add(sucker);
    }

    segments.push(joint);
    parent = joint;
  }

  return { root, segments };
}

function makeHealthBarSprite(width = 3.2) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 14;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(width, 0.55, 1);
  return { sprite, canvas, ctx, tex };
}

function drawHealthBar(bar, ratio, color = '#f87171') {
  if (!bar) return;
  const { ctx, canvas, tex } = bar;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(10, 20, 28, 0.78)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(2, 2, Math.max(0, (w - 4) * ratio), h - 4);
  ctx.strokeStyle = 'rgba(245, 239, 224, 0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  tex.needsUpdate = true;
}

/**
 * 1 & 2. Small & Large Monster Bomb Fish
 * Swims toward player's boat; explodes on death or contact, damaging EVERYTHING nearby (including enemies!).
 */
class BombFish {
  constructor(scene, dir, isLarge = false) {
    this.scene = scene;
    this.type = isLarge ? 'largeBombFish' : 'smallBombFish';
    this.isLarge = isLarge;

    this.up = dir.clone().normalize();
    this.forward = arbitraryTangent(this.up);
    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    this.maxHp = isLarge ? 52 : 14;
    this.hp = this.maxHp;
    this.radius = isLarge ? 2.4 : 1.45;
    this.blastRadius = isLarge ? 12.5 : 7.8;
    this.blastDamage = isLarge ? 44 : 28;
    this.baseSpeed = isLarge ? 4.4 : 6.2;
    this.turnRate = isLarge ? 1.15 : 1.75;
    this.alive = true;
    this.hitFlash = 0;
    this.phase = Math.random() * Math.PI * 2;

    this.mesh = this._buildMesh();
    this._syncTransform(0);
    scene.add(this.mesh);
  }

  _buildMesh() {
    const g = new THREE.Group();
    const s = this.isLarge ? 1.55 : 0.95;

    const bodyColor = this.isLarge ? 0x7a2844 : 0xc8433b;
    const bellyColor = 0xf2dfc1;
    const spikeColor = 0x262e33;

    this.bodyMat = toonMat(bodyColor);
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 1), this.bodyMat);
    body.scale.set(0.95, 0.9, 1.15);
    body.position.y = 0.85;
    body.castShadow = true;
    addInkEdges(body, 32);
    g.add(body);

    // Cream puffer belly
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.92, 10, 8), toonMat(bellyColor));
    belly.scale.set(0.95, 0.65, 1.05);
    belly.position.set(0, 0.52, 0.1);
    g.add(belly);

    // Naval-mine spikes jutting around body
    const spikeGeo = new THREE.ConeGeometry(0.22, 0.72, 5);
    const spikeMat = toonMat(spikeColor);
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
      const sp = new THREE.Mesh(spikeGeo, spikeMat);
      sp.quaternion.setFromUnitVectors(UP_Y, v);
      sp.position.set(0, 0.85, 0).addScaledVector(v, 1.25);
      g.add(sp);
    }

    // Angry glowing yellow eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe466 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), eyeMat);
      eye.position.set(side * 0.54, 1.08, 0.96);
      g.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), pupilMat);
      pupil.position.set(side * 0.56, 1.08, 1.15);
      g.add(pupil);
    }

    // Wiggling tail fin
    const tailGeo = new THREE.ConeGeometry(0.62, 1.05, 4);
    tailGeo.rotateX(-Math.PI / 2);
    this.tail = new THREE.Mesh(tailGeo, toonMat(this.isLarge ? 0x9b3656 : 0xe05d44));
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

    return g;
  }

  _syncTransform(time) {
    const R = getPlanetRadius();
    const bob = Math.sin(time * 4.2 + this.phase) * 0.18;
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    this.mesh.position.copy(this.up).multiplyScalar(R + bob);
    this.mesh.quaternion.copy(this.surfaceQuat);
  }

  takeDamage(amount) {
    if (!this.alive) return false;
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

  update(dt, time, player, ships, onExplode) {
    if (!this.alive) return;
    const R = getPlanetRadius();

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.18;
      this.bodyMat.emissive.setRGB(t * 0.9, t * 0.4, t * 0.15);
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(time * (this.isLarge ? 5.5 : 7.5) + this.phase);
      this.bodyMat.emissive.setRGB(pulse * 0.25, pulse * 0.04, 0);
    }

    // Steer toward player boat (or nearest blue ship)
    let target = player && player.alive ? player : null;
    if (!target) {
      for (const s of ships) {
        if (s.alive && s.team === 'blue') {
          target = s;
          break;
        }
      }
    }

    const steer = new THREE.Vector3().copy(this.forward);
    if (target) {
      const dir = tangentDirection(this.up, target.up, _tmpTan);
      if (dir) steer.copy(dir);
    }

    // Avoid island
    for (const isl of ISLANDS) {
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

    steer.addScaledVector(this.up, -steer.dot(this.up));
    if (steer.lengthSq() > 1e-5) {
      steer.normalize();
      const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
      const angleDiff = Math.atan2(steer.dot(port), steer.dot(this.forward));
      const maxTurn = this.turnRate * dt;
      rotateAroundUp(this.forward, this.up, Math.max(-maxTurn, Math.min(maxTurn, angleDiff)));
    }

    const speedScale = BASE_SHIP_STATS.enemySpeed / 7.2;
    advanceOnSphere(this.up, this.forward, this.baseSpeed * speedScale * dt, R);

    // Tail wiggle & pulsing warning ring
    this.tail.rotation.y = Math.sin(time * 12 + this.phase) * 0.45;
    const ringScale = 1.65 + Math.sin(time * 6.5 + this.phase) * 0.28;
    this.warnRing.scale.setScalar(ringScale);

    this._syncTransform(time);

    // Detonate on contact with player or allied blue ship!
    for (const s of ships) {
      if (!s.alive || s.team !== 'blue') continue;
      if (surfaceDistance(this.up, s.up, R) <= this.radius + s.radius + 0.4) {
        this.alive = false;
        onExplode(this);
        return;
      }
    }
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.warnMat.dispose();
    if (this.hpBar) this.hpBar.tex.dispose();
  }
}

/**
 * 3. School of Fish (V-shape or I-shape formation!)
 * Spawns away from player, locks one straight great-circle direction toward player's position at spawn,
 * flashes a brief telegraph, then darts fast in a single straight direction without homing.
 */
class FishSchool {
  constructor(scene, spawnDir, targetDir, formation = 'V') {
    this.scene = scene;
    this.type = 'fishSchool';
    this.formation = formation; // 'V' or 'I'
    this.alive = true;

    this.centerUp = spawnDir.clone().normalize();
    const tan = tangentDirection(this.centerUp, targetDir);
    this.forward = tan ? tan.clone() : arbitraryTangent(this.centerUp);
    this.speed = 16.5; // Fast darting school!
    this.age = 0;
    this.windupTime = 0.75;
    this.maxAge = 8.5;

    this.fish = [];
    this._buildFormation();
  }

  _buildFormation() {
    const R = getPlanetRadius();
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
        offsets.push({ fwd: -i * 2.1, side: (i % 2 === 0 ? 0.35 : -0.35) });
      }
    }

    const bodyMat = toonMat(0x285b7a);
    const finMat = toonMat(0x9be2db);
    const noseMat = toonMat(0xf5efe0);

    for (let idx = 0; idx < offsets.length; idx++) {
      const off = offsets[idx];
      const fUp = this.centerUp
        .clone()
        .addScaledVector(this.forward, off.fwd / R)
        .addScaledVector(port, off.side / R)
        .normalize();
      const fFwd = this.forward.clone();
      fFwd.addScaledVector(fUp, -fFwd.dot(fUp)).normalize();

      const g = new THREE.Group();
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

      const quat = new THREE.Quaternion();
      setSurfaceQuaternion(fUp, fFwd, quat);
      g.position.copy(fUp).multiplyScalar(R);
      g.quaternion.copy(quat);
      this.scene.add(g);

      this.fish.push({
        mesh: g,
        up: fUp,
        forward: fFwd,
        quat,
        radius: 1.05,
        alive: true,
        phase: idx * 0.85,
      });
    }
  }

  update(dt, time, ships, combat) {
    if (!this.alive) return;
    const R = getPlanetRadius();
    this.age += dt;

    if (this.age >= this.maxAge) {
      this.alive = false;
      return;
    }

    // Brief surface emergence windup, then charge straight along locked great circle!
    const charging = this.age >= this.windupTime;
    const speedScale = 0.85 + 0.15 * (BASE_SHIP_STATS.enemySpeed / 7.2);
    const curSpeed = charging ? this.speed * speedScale : 2.2;

    let anyAlive = false;
    for (const f of this.fish) {
      if (!f.alive) continue;
      anyAlive = true;

      advanceOnSphere(f.up, f.forward, curSpeed * dt, R);

      // Dive out cleanly if hitting an island
      for (const isl of ISLANDS) {
        if (surfaceDistance(f.up, isl.dir, R) < isl.radius + 0.8) {
          f.alive = false;
          this.scene.remove(f.mesh);
          break;
        }
      }
      if (!f.alive) continue;

      setSurfaceQuaternion(f.up, f.forward, f.quat);
      const hop = charging ? Math.abs(Math.sin(time * 9.5 + f.phase)) * 0.45 : -0.35 + (this.age / this.windupTime) * 0.45;
      f.mesh.position.copy(f.up).multiplyScalar(R + hop);
      f.mesh.quaternion.copy(f.quat);

      // Ram check against blue ships (player + allies)
      if (charging) {
        for (const s of ships) {
          if (!s.alive || s.team !== 'blue') continue;
          if (surfaceDistance(f.up, s.up, R) <= f.radius + s.radius) {
            f.alive = false;
            this.scene.remove(f.mesh);
            sound.playHit();
            combat.spawnMonsterSplash(f.up, 3.2);
            const sunk = s.takeDamage(10);
            if (sunk) combat.notifyExternalShipSink(s, null);
            break;
          }
        }
      }
    }

    // Keep track of representative position for minimap
    const firstAlive = this.fish.find((f) => f.alive);
    if (firstAlive) this.centerUp.copy(firstAlive.up);
    if (!anyAlive) this.alive = false;
  }

  damageAt(impactDir, radius, damage, combat) {
    const R = getPlanetRadius();
    let hitAny = false;
    for (const f of this.fish) {
      if (!f.alive) continue;
      if (surfaceDistance(f.up, impactDir, R) <= radius + f.radius + 0.6) {
        f.alive = false;
        this.scene.remove(f.mesh);
        combat.spawnMonsterSplash(f.up, 2.8);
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
      if (f.alive) this.scene.remove(f.mesh);
    }
    this.fish = [];
  }
}

/**
 * 4. Giant Octopus (Kraken Mini-Boss)
 * Articulated tentacles that telegraph a slam zone and whip down onto nearby boats!
 * Drops multiple upgrade buoys + Wave Bomb when defeated.
 */
class Octopus {
  constructor(scene, dir) {
    this.scene = scene;
    this.type = 'octopus';

    this.up = dir.clone().normalize();
    this.forward = arbitraryTangent(this.up);
    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    this.maxHp = 95;
    this.hp = this.maxHp;
    this.radius = 3.2;
    this.baseSpeed = 3.8;
    this.alive = true;
    this.hitFlash = 0;
    this.phase = Math.random() * Math.PI * 2;

    // Tentacle slam attack state
    this.attackCooldown = 2.4;
    this.slam = null;

    this.mesh = this._buildMesh();
    this._syncTransform(0);
    scene.add(this.mesh);
  }

  _buildMesh() {
    const g = new THREE.Group();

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

    return g;
  }

  _syncTransform(time) {
    const R = getPlanetRadius();
    const bob = Math.sin(time * 2.2 + this.phase) * 0.28;
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    this.mesh.position.copy(this.up).multiplyScalar(R + bob);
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

  _startTentacleSlam(targetUp, combat) {
    const R = getPlanetRadius();
    const slamRadius = 5.6;
    const telegraphDur = Math.max(0.4, BASE_SHIP_STATS.octopusDelay || 2.0);

    // Pick the tentacle facing closest to the target so it visibly dives underwater first!
    const toTarget = tangentDirection(this.up, targetUp, _tmpTan) || this.forward;
    const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
    const targetLocalAngle = Math.atan2(toTarget.dot(port), toTarget.dot(this.forward));
    let bestIdx = 0;
    let bestDelta = Infinity;
    this.tentacles.forEach((t, idx) => {
      let d = Math.abs(t.baseAngle - targetLocalAngle);
      while (d > Math.PI) d = Math.abs(d - Math.PI * 2);
      if (d < bestDelta) {
        bestDelta = d;
        bestIdx = idx;
      }
    });

    // Small splash right where the attacking tentacle dives under from the octopus!
    combat.spawnMonsterSplash(this.up, 3.2, false);

    // Red warning circle matching cannon landing reticles!
    const reticleGroup = new THREE.Group();
    reticleGroup.position.copy(targetUp).multiplyScalar(R + 0.24);
    reticleGroup.quaternion.setFromUnitVectors(UP_Y, targetUp);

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
      color: 0xff4757,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fill = new THREE.Mesh(SLAM_FILL_GEO, fillMat);
    fill.scale.setScalar(0.1);
    reticleGroup.add(fill);

    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const centerDot = new THREE.Mesh(SLAM_DOT_GEO, dotMat);
    reticleGroup.add(centerDot);

    // Long, smooth 7-segment attacking tentacle (starts hidden underwater until telegraph finishes!)
    const strikeTentacle = buildSmoothTentacle(this.tentacleMat, this.suckerMat, 1.25);
    strikeTentacle.root.visible = false;
    strikeTentacle.root.rotation.y = Math.random() * Math.PI * 2;
    reticleGroup.add(strikeTentacle.root);

    this.scene.add(reticleGroup);

    this.slam = {
      tentacleIdx: bestIdx,
      targetDir: targetUp.clone().normalize(),
      phase: 'telegraph', // 'telegraph' -> 'strike' -> 'retract'
      timer: 0,
      telegraphDur,
      strikeDur: 0.55,
      retractDur: 0.65,
      damaged: false,
      radius: slamRadius,
      reticleGroup,
      outer,
      fill,
      centerDot,
      strikeTentacle,
      mats: [outerMat, fillMat, dotMat],
    };
  }

  _clearSlam() {
    if (!this.slam) return;
    this.scene.remove(this.slam.reticleGroup);
    for (const m of this.slam.mats) m.dispose();
    this.slam = null;
  }

  update(dt, time, player, ships, combat) {
    if (!this.alive) return;
    const R = getPlanetRadius();

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.18;
      this.bodyMat.emissive.setRGB(t * 0.85, t * 0.25, t * 0.55);
    } else {
      this.bodyMat.emissive.setRGB(0, 0, 0);
    }

    // Smooth traveling-wave idle animation down all 7 segments of each tentacle!
    for (let i = 0; i < this.tentacles.length; i++) {
      const t = this.tentacles[i];
      const shouldHide =
        this.slam &&
        this.slam.tentacleIdx === i &&
        this.slam.phase !== 'retract';
      const targetSub = shouldHide ? 1 : 0;
      t.submerge += (targetSub - t.submerge) * Math.min(1, dt * 6.5);

      t.root.visible = t.submerge < 0.96;
      t.root.position.y = -t.submerge * 6.2;
      const scaleFade = Math.max(0.05, 1 - t.submerge * 0.45);
      t.root.scale.setScalar(scaleFade);

      // Rich organic multi-joint S-wave curl & lateral sway
      const segs = t.segments;
      for (let k = 0; k < segs.length; k++) {
        const wave = Math.sin(time * 2.7 - k * 0.68 + t.phase);
        const sway = Math.cos(time * 2.0 - k * 0.52 + t.phase * 1.3);
        if (k === 0) {
          // Outward arch from body
          segs[k].rotation.x = 0.52 + wave * 0.18 + t.submerge * 0.5;
          segs[k].rotation.z = sway * 0.14;
        } else {
          // Progressive graceful curl toward tip
          const curlBias = k < 3 ? 0.14 : -0.22;
          segs[k].rotation.x = curlBias + wave * (0.2 + k * 0.045);
          segs[k].rotation.z = sway * (0.1 + k * 0.025);
        }
      }
    }

    // Move deliberately toward medium tentacle-strike range from player
    const target = player && player.alive ? player : ships.find((s) => s.alive && s.team === 'blue');
    if (target) {
      const dist = surfaceDistance(this.up, target.up, R);
      const toTarget = tangentDirection(this.up, target.up, _tmpTan);
      if (toTarget) {
        const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
        const angleDiff = Math.atan2(toTarget.dot(port), toTarget.dot(this.forward));
        rotateAroundUp(this.forward, this.up, Math.max(-0.9 * dt, Math.min(0.9 * dt, angleDiff)));

        if (dist > 14) {
          const speedScale = BASE_SHIP_STATS.enemySpeed / 7.2;
          advanceOnSphere(this.up, this.forward, this.baseSpeed * speedScale * dt, R);
        }
      }

      if (!this.slam) {
        this.attackCooldown -= dt;
        if (this.attackCooldown <= 0 && dist <= 26) {
          this.attackCooldown = 2.6;
          // Lead gently ahead of player boat
          const leadSec = Math.min(1.0, (BASE_SHIP_STATS.octopusDelay || 2.0) * 0.45);
          const slamDir = target.up
            .clone()
            .addScaledVector(target.forward, (target.speed * leadSec) / R)
            .normalize();
          this._startTentacleSlam(slamDir, combat);
        }
      }
    }

    // Avoid island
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
          this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
        }
      }
    }

    // Update 3-phase tentacle attack: Telegraph (red circle) -> Erupt & Slam -> Retract
    if (this.slam) {
      const sl = this.slam;
      sl.timer += dt;
      sl.reticleGroup.position.copy(sl.targetDir).multiplyScalar(R + 0.24);

      if (sl.phase === 'telegraph') {
        const u = Math.min(1, sl.timer / sl.telegraphDur);
        sl.fill.scale.setScalar(Math.max(0.12, sl.radius * u));
        // Subtle urgent pulse in final 0.5s before eruption
        const pulse = u > 0.72 ? 1 + Math.sin(time * 28) * 0.05 : 1;
        sl.outer.scale.setScalar(sl.radius * pulse);

        if (sl.timer >= sl.telegraphDur) {
          sl.phase = 'strike';
          sl.timer = 0;
          sl.strikeTentacle.root.visible = true;
          sound.playSplash(1.65);
          combat.spawnMonsterSplash(sl.targetDir, sl.radius + 1.2, true);
          combat.shake(0.32);
        }
      } else if (sl.phase === 'strike') {
        const u = Math.min(1, sl.timer / sl.strikeDur);
        // Hide warning circle quickly as tentacle erupts out of the waves
        const fade = Math.max(0, 1 - u * 2.5);
        sl.mats[0].opacity = 0.94 * fade;
        sl.mats[1].opacity = 0.26 * fade;
        sl.mats[2].opacity = 0.92 * fade;

        // Smooth eruption upward (0..0.45) then dramatic whip curl slam (0.45..1.0)!
        const rise = Math.min(1, u / 0.45);
        const whip = Math.max(0, (u - 0.42) / 0.58);
        sl.strikeTentacle.root.position.y = -7.5 + rise * 7.8;

        const segs = sl.strikeTentacle.segments;
        for (let k = 0; k < segs.length; k++) {
          const bend = k === 0 ? -0.25 + whip * 1.15 : 0.12 + whip * (0.28 + k * 0.04);
          segs[k].rotation.x = bend;
          segs[k].rotation.z = Math.sin(time * 10 - k * 0.5) * 0.12;
        }

        // Apply impact damage once at peak eruption/slam!
        if (!sl.damaged && u >= 0.35) {
          sl.damaged = true;
          for (const s of ships) {
            if (!s.alive || s.team !== 'blue') continue;
            if (surfaceDistance(s.up, sl.targetDir, R) <= sl.radius + s.radius) {
              const sunk = s.takeDamage(22);
              if (sunk) combat.notifyExternalShipSink(s, null);
            }
          }
        }

        if (sl.timer >= sl.strikeDur) {
          sl.phase = 'retract';
          sl.timer = 0;
        }
      } else if (sl.phase === 'retract') {
        const u = Math.min(1, sl.timer / sl.retractDur);
        sl.strikeTentacle.root.position.y = 0.3 - u * 10.5;
        const segs = sl.strikeTentacle.segments;
        for (let k = 0; k < segs.length; k++) {
          segs[k].rotation.x *= 1 - dt * 2.5;
        }
        if (sl.timer >= sl.retractDur) {
          this._clearSlam();
        }
      }
    }

    this._syncTransform(time);
  }

  dispose() {
    this._clearSlam();
    this.scene.remove(this.mesh);
    if (this.hpBar) this.hpBar.tex.dispose();
  }
}

/**
 * Coordinates all sea monster types on the spherical ocean planet!
 */
export class MonsterManager {
  constructor(scene, itemManager, onMonsterKilled, onToast) {
    this.scene = scene;
    this.itemManager = itemManager;
    this.onMonsterKilled = onMonsterKilled;
    this.onToast = onToast;

    this.bombFish = [];
    this.fishSchools = [];
    this.octopuses = [];

    this.schoolTimer = 6.5;
    this.bombTimer = 5.0;
  }

  spawnWaveMonsters(waveNum, findSafeSpawnDir, playerUp) {
    // 1. Small Bomb Fish
    if (BASE_SHIP_STATS.enableSmallBombFish) {
      const smallCount = 2 + Math.min(4, waveNum);
      for (let i = 0; i < smallCount; i++) {
        this.spawnBombFish(findSafeSpawnDir(playerUp, 28, 75), false);
      }
    }

    // 2. Large Bomb Fish (multi-hit!)
    if (BASE_SHIP_STATS.enableLargeBombFish) {
      const largeCount = 1 + Math.floor(waveNum / 2);
      for (let i = 0; i < largeCount; i++) {
        this.spawnBombFish(findSafeSpawnDir(playerUp, 36, 85), true);
      }
    }

    // 4. Giant Octopus mini-boss (1 on Wave 1, 2 on Wave 3+)
    if (BASE_SHIP_STATS.enableOctopus) {
      const octoCount = waveNum >= 3 ? 2 : 1;
      for (let i = 0; i < octoCount; i++) {
        this.spawnOctopus(findSafeSpawnDir(playerUp, 38, 82));
      }
    }

    // 3. Kick off first V/I fish school soon
    this.schoolTimer = 5.0;
  }

  removeByType(type) {
    if (type === 'smallBombFish' || type === 'largeBombFish') {
      const wantLarge = type === 'largeBombFish';
      for (let i = this.bombFish.length - 1; i >= 0; i--) {
        if (this.bombFish[i].isLarge === wantLarge) {
          this.bombFish[i].dispose();
          this.bombFish.splice(i, 1);
        }
      }
    } else if (type === 'fishSchool') {
      for (const sc of this.fishSchools) sc.dispose();
      this.fishSchools = [];
    } else if (type === 'octopus') {
      for (const o of this.octopuses) o.dispose();
      this.octopuses = [];
    }
  }

  spawnBombFish(dir, isLarge = false) {
    const bf = new BombFish(this.scene, dir, isLarge);
    this.bombFish.push(bf);
    return bf;
  }

  spawnFishSchool(spawnDir, targetDir, formation = null) {
    const form = formation || (Math.random() < 0.5 ? 'V' : 'I');
    const school = new FishSchool(this.scene, spawnDir, targetDir, form);
    this.fishSchools.push(school);
    this.onToast?.(`🐟 ${form}-FORMATION FISH SCHOOL INCOMING!`, '#7dd3fc');
    return school;
  }

  spawnOctopus(dir) {
    const octo = new Octopus(this.scene, dir);
    this.octopuses.push(octo);
    return octo;
  }

  getAliveCount() {
    return (
      this.bombFish.filter((b) => b.alive).length +
      this.octopuses.filter((o) => o.alive).length
    );
  }

  /**
   * Called when a cannonball directly hits a monster or explodes in the ocean near monsters!
   */
  damageInRadius(impactDir, radius, damage, ships, combat, fromPlayer = false) {
    const R = getPlanetRadius();
    let hitAny = false;

    // Bomb Fish (triggers chain-reaction explosion damaging EVERYTHING nearby!)
    for (const bf of this.bombFish) {
      if (!bf.alive) continue;
      if (surfaceDistance(bf.up, impactDir, R) <= radius + bf.radius) {
        hitAny = true;
        const died = bf.takeDamage(damage);
        if (died) {
          this._detonateBombFish(bf, ships, combat, fromPlayer);
        }
      }
    }

    // Giant Octopuses
    for (const octo of this.octopuses) {
      if (!octo.alive) continue;
      if (surfaceDistance(octo.up, impactDir, R) <= radius + octo.radius) {
        hitAny = true;
        const died = octo.takeDamage(damage);
        if (died) {
          this._killOctopus(octo, combat, fromPlayer);
        }
      }
    }

    // Fish Schools
    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      if (sc.damageAt(impactDir, radius, damage, combat)) {
        hitAny = true;
      }
    }

    return hitAny;
  }

  /**
   * Direct mid-air cannonball collision check against monsters.
   */
  checkDirectHit(curDir, damage, ships, combat, fromPlayer) {
    const R = getPlanetRadius();

    for (const bf of this.bombFish) {
      if (!bf.alive) continue;
      if (surfaceDistance(bf.up, curDir, R) <= bf.radius + 0.85) {
        sound.playHit();
        const died = bf.takeDamage(damage * 1.25);
        if (died) this._detonateBombFish(bf, ships, combat, fromPlayer);
        return true;
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive) continue;
      if (surfaceDistance(octo.up, curDir, R) <= octo.radius + 0.9) {
        sound.playHit();
        const died = octo.takeDamage(damage * 1.25);
        if (died) this._killOctopus(octo, combat, fromPlayer);
        return true;
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      if (sc.damageAt(curDir, 1.4, damage, combat)) {
        sound.playHit();
        return true;
      }
    }

    return false;
  }

  /**
   * Chain-reaction Bomb Fish explosion: damages ALL ships (player, allies, AND ENEMIES!) + nearby monsters!
   */
  _detonateBombFish(bf, ships, combat, fromPlayer) {
    const R = getPlanetRadius();
    sound.playSink();
    combat.spawnMonsterSplash(bf.up, bf.blastRadius, true);
    combat.shake(bf.isLarge ? 0.65 : 0.4);

    // Damage EVERY nearby ship regardless of team (enemies included!)
    for (const s of ships) {
      if (!s.alive) continue;
      const dist = surfaceDistance(s.up, bf.up, R);
      if (dist <= bf.blastRadius + s.radius) {
        const falloff = Math.max(0.4, 1 - (dist / (bf.blastRadius + s.radius)) * 0.6);
        const sunk = s.takeDamage(bf.blastDamage * falloff);
        if (sunk) {
          combat.notifyExternalShipSink(s, fromPlayer ? ships.find((x) => x.isPlayer) : null);
        }
      }
    }

    // Chain-detonate nearby bomb fish, octopuses, and fish schools!
    this.damageInRadius(bf.up, bf.blastRadius, bf.blastDamage * 0.9, ships, combat, fromPlayer);

    // Large bomb fish drops a random upgrade buoy
    if (bf.isLarge) {
      this.itemManager.spawnAtDir(bf.up);
    }

    this.onMonsterKilled?.(bf.type, fromPlayer);
  }

  /**
   * Octopus defeated: drops weapon/speed upgrades AND a Wave Bomb!
   */
  _killOctopus(octo, combat, fromPlayer) {
    const R = getPlanetRadius();
    sound.playSink();
    combat.spawnMonsterSplash(octo.up, 9.5, true);
    combat.shake(0.6);

    const t1 = arbitraryTangent(octo.up);
    const t2 = new THREE.Vector3().crossVectors(octo.up, t1).normalize();
    const upgradePool = ['cannonCount', 'shipSpeed', 'fireRate', 'ballSpeed', 'blastRadius', 'cannonRange'];
    const lootTypes = [
      'waveBomb',
      upgradePool[Math.floor(Math.random() * upgradePool.length)],
      upgradePool[Math.floor(Math.random() * upgradePool.length)],
    ];

    lootTypes.forEach((itemId, i) => {
      const a = (i / lootTypes.length) * Math.PI * 2;
      const dropDir = octo.up
        .clone()
        .addScaledVector(t1, (Math.cos(a) * 4.5) / R)
        .addScaledVector(t2, (Math.sin(a) * 4.5) / R)
        .normalize();
      this.itemManager.spawnAtDir(dropDir, itemId);
    });

    this.onToast?.('🐙 OCTOPUS DEFEATED — LOOT DROPPED!', '#c084fc');
    this.onMonsterKilled?.('octopus', fromPlayer);
  }

  update(dt, time, player, ships, combat, findSafeSpawnDir, isPlaying) {
    // Periodic Fish School (V or I formation) & occasional Bomb Fish spawns during active gameplay
    if (isPlaying && player && player.alive) {
      if (BASE_SHIP_STATS.enableFishSchools) {
        this.schoolTimer -= dt;
        if (this.schoolTimer <= 0) {
          this.schoolTimer = 11 + Math.random() * 6;
          if (this.fishSchools.length < 2) {
            const spawnDir = findSafeSpawnDir(player.up, 44, 62);
            this.spawnFishSchool(spawnDir, player.up);
          }
        }
      }

      if (BASE_SHIP_STATS.enableSmallBombFish || BASE_SHIP_STATS.enableLargeBombFish) {
        this.bombTimer -= dt;
        if (this.bombTimer <= 0) {
          this.bombTimer = 9 + Math.random() * 5;
          if (this.bombFish.length < 6) {
            const canSmall = BASE_SHIP_STATS.enableSmallBombFish;
            const canLarge = BASE_SHIP_STATS.enableLargeBombFish;
            const isLarge = canLarge && (!canSmall || Math.random() < 0.32);
            const spawnDir = findSafeSpawnDir(player.up, 36, 72);
            this.spawnBombFish(spawnDir, isLarge);
          }
        }
      }
    }

    for (let i = this.bombFish.length - 1; i >= 0; i--) {
      const bf = this.bombFish[i];
      if (!bf.alive) {
        bf.dispose();
        this.bombFish.splice(i, 1);
      } else {
        bf.update(dt, time, player, ships, (exploded) => {
          this._detonateBombFish(exploded, ships, combat, false);
        });
      }
    }

    for (let i = this.fishSchools.length - 1; i >= 0; i--) {
      const sc = this.fishSchools[i];
      if (!sc.alive) {
        sc.dispose();
        this.fishSchools.splice(i, 1);
      } else {
        sc.update(dt, time, ships, combat);
      }
    }

    for (let i = this.octopuses.length - 1; i >= 0; i--) {
      const octo = this.octopuses[i];
      if (!octo.alive) {
        octo.dispose();
        this.octopuses.splice(i, 1);
      } else {
        octo.update(dt, time, player, ships, combat);
      }
    }
  }

  clear() {
    for (const bf of this.bombFish) bf.dispose();
    for (const sc of this.fishSchools) sc.dispose();
    for (const octo of this.octopuses) octo.dispose();
    this.bombFish = [];
    this.fishSchools = [];
    this.octopuses = [];
    this.schoolTimer = 6.5;
    this.bombTimer = 5.0;
  }
}
