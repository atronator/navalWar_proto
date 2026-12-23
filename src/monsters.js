import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS, isEnemyUnlocked } from './config.js';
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
  computeBlastFalloff,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';
import { getFoamPuffTexture } from './wakeVfx.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpTan = new THREE.Vector3();
const _tmpRepel = new THREE.Vector3();
const _bastionPos = new THREE.Vector3();
const _mPuffMat4 = new THREE.Matrix4();
const _mPuffPos = new THREE.Vector3();
const _mPuffQuat = new THREE.Quaternion();
const _mPuffRotQ = new THREE.Quaternion();
const _mPuffScale = new THREE.Vector3();

const MONSTER_TRAIL_VERT = /* glsl */ `
  attribute float aPuffAlpha;
  attribute vec3 aPuffColor;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    vAlpha = aPuffAlpha;
    vColor = aPuffColor;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const MONSTER_TRAIL_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    if (vAlpha <= 0.005) discard;
    vec4 tex = texture2D(uMap, vUv);
    float a = tex.a * vAlpha;
    if (a <= 0.01) discard;
    gl_FragColor = vec4(tex.rgb * vColor, a);
  }
`;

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
    const rBot = 0.56 * (1 - t0 * 0.82) * scale;
    const rTop = 0.56 * (1 - t1 * 0.82) * scale;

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

function createCreatureStunRing(y = 2.6, radius = 1.15) {
  const g = new THREE.Group();
  g.position.set(0, y, 0);
  g.visible = false;

  const ringGeo = new THREE.TorusGeometry(radius, 0.07, 6, 20);
  ringGeo.rotateX(Math.PI / 2);
  g.add(
    new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38f8ff,
        transparent: true,
        opacity: 0.85,
        toneMapped: false,
      })
    )
  );

  const starGeo = new THREE.OctahedronGeometry(0.28, 0);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.set(Math.cos(a) * radius, 0.08, Math.sin(a) * radius);
    g.add(star);
  }
  return g;
}

/**
 * 1 & 2. Small & Large Monster Bomb Fish
 * Swims toward player's boat; explodes on death or contact, damaging EVERYTHING nearby (including enemies!).
 */
class BombFish {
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
    this.phase = Math.random() * Math.PI * 2;

    this.mesh = this._buildMesh();
    this.stunVisual = createCreatureStunRing(this.isLarge ? 2.6 : 2.3, 1.15);
    this.mesh.add(this.stunVisual);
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
    const bob = Math.sin(time * 4.2 + this.phase) * 0.18;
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

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      if (this.stunVisual) {
        this.stunVisual.visible = this.stunTimer > 0;
        this.stunVisual.rotation.y = time * 5.5;
      }
      this._syncTransform(time);
      this.mesh.rotateZ(Math.sin(time * 15 + this.phase) * 0.24);
      return;
    } else if (this.stunVisual && this.stunVisual.visible) {
      this.stunVisual.visible = false;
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

  dispose() {
    this.scene.remove(this.mesh);
    this.warnMat.dispose();
    if (this.hpBar) this.hpBar.tex.dispose();
  }
}

/**
 * 3. School of Fish (V-shape or I-shape formation!)
 * Spawns away from player, locks one straight direction toward player's position at spawn,
 * flashes a brief telegraph, then darts fast in a single straight direction without homing.
 */
class FishSchool {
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
    this.windupTime = 0.75;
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
      g.position.copy(fPos);
      g.quaternion.copy(quat);
      this.scene.add(g);

      this.fish.push({
        mesh: g,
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

    // Brief surface emergence windup, then charge straight ahead!
    const charging = this.age >= this.windupTime;
    const speedScale = 0.85 + 0.15 * (BASE_SHIP_STATS.enemySpeed / 7.2);
    const curSpeed = charging ? this.speed * speedScale : 2.2;

    let anyAlive = false;
    for (const f of this.fish) {
      if (!f.alive) continue;
      anyAlive = true;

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

      setSurfaceQuaternion(f.up, f.forward, f.quat);
      const hop = charging
        ? Math.abs(Math.sin(time * 9.5 + f.phase)) * 0.45
        : -0.35 + (this.age / this.windupTime) * 0.45;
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
    this.damageMult = opts?.damageMult ?? 1.0;
    this.maxHp = Math.max(15, Math.round((BASE_SHIP_STATS.octopusHp ?? 95) * (this.isAlpha ? 1.0 : hpMult)));
    this.hp = this.maxHp;
    this.radius = 3.2;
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

    // Tentacle slam attack state
    this.attackCooldown = 2.4;
    this.slam = null;

    this.mesh = this._buildMesh();
    if (this.isAlpha) {
      const sc = opts?.scale ?? 1.55;
      this.mesh.scale.setScalar(sc);
      this.radius *= sc;
      this.maxHp = Math.round(this.maxHp * (opts?.hpMult ?? 2.2));
      this.hp = this.maxHp;
      if (this.bodyMat) this.bodyMat.emissive.setHex(0x6b1d3a);
      if (this.tentacleMat) this.tentacleMat.emissive.setHex(0x4a1228);
      this.hpBar?.update(this.hp, this.maxHp);
    }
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

    this.stunVisual = createCreatureStunRing(5.3, 1.85);
    g.add(this.stunVisual);

    return g;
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
    const bob = Math.sin(time * 2.2 + this.phase) * 0.28;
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

  _startTentacleSlam(targetPos, combat) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const slamRadius = 5.6;
    const telegraphDur = Math.max(0.4, BASE_SHIP_STATS.octopusDelay || 2.0);
    const targetUp = board ? UP_Y.clone() : targetPos.clone().normalize();

    // Pick the tentacle facing closest to the target so it visibly dives underwater first!
    const toTarget = worldTangentDirection(this.position, this.up, targetPos, _tmpTan) || this.forward;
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
    combat.spawnMonsterSplash(this.position, 3.2, false);

    // Red warning circle matching cannon landing reticles!
    const reticleGroup = new THREE.Group();
    if (board) {
      reticleGroup.position.set(targetPos.x, 0.24, targetPos.z);
    } else {
      reticleGroup.position.copy(targetUp).multiplyScalar(R + 0.24);
      reticleGroup.quaternion.setFromUnitVectors(UP_Y, targetUp);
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
      targetPos: targetPos.clone(),
      targetDir: targetUp,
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

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.hitFlash = Math.max(this.hitFlash, 0.16);
    if (this.stunVisual) this.stunVisual.visible = true;
  }

  update(dt, time, player, ships, combat) {
    if (!this.alive) return;
    const board = isBoardMode();
    const R = getPlanetRadius();

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.18;
      this.bodyMat.emissive.setRGB(t * 0.85, t * 0.25, t * 0.55);
    } else {
      this.bodyMat.emissive.setRGB(0, 0, 0);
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

    // Smooth traveling-wave idle animation down all 7 segments of each tentacle!
    for (let i = 0; i < this.tentacles.length; i++) {
      const t = this.tentacles[i];
      const shouldHide =
        this.slam && this.slam.tentacleIdx === i && this.slam.phase !== 'retract';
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
          segs[k].rotation.x = 0.52 + wave * 0.18 + t.submerge * 0.5;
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
        if (this.attackCooldown <= 0 && dist <= 26) {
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

    // Update 3-phase tentacle attack: Telegraph (red circle) -> Erupt & Slam -> Retract
    if (this.slam) {
      const sl = this.slam;
      sl.timer += dt;
      if (board) {
        sl.reticleGroup.position.set(sl.targetPos.x, 0.24, sl.targetPos.z);
      } else {
        sl.targetPos.copy(sl.targetDir).multiplyScalar(R);
        sl.reticleGroup.position.copy(sl.targetDir).multiplyScalar(R + 0.24);
      }

      if (sl.phase === 'telegraph') {
        const u = Math.min(1, sl.timer / sl.telegraphDur);
        sl.fill.scale.setScalar(Math.max(0.12, sl.radius * u));
        const pulse = u > 0.72 ? 1 + Math.sin(time * 28) * 0.05 : 1;
        sl.outer.scale.setScalar(sl.radius * pulse);

        if (sl.timer >= sl.telegraphDur) {
          sl.phase = 'strike';
          sl.timer = 0;
          sl.strikeTentacle.root.visible = true;
          sound.playSplash(1.65);
          combat.spawnMonsterSplash(sl.targetPos, sl.radius + 1.2, true);
          combat.shake(0.32);
        }
      } else if (sl.phase === 'strike') {
        const u = Math.min(1, sl.timer / sl.strikeDur);
        const fade = Math.max(0, 1 - u * 2.5);
        sl.mats[0].opacity = 0.94 * fade;
        sl.mats[1].opacity = 0.26 * fade;
        sl.mats[2].opacity = 0.92 * fade;

        const rise = Math.min(1, u / 0.45);
        const whip = Math.max(0, (u - 0.42) / 0.58);
        sl.strikeTentacle.root.position.y = -7.5 + rise * 7.8;

        const segs = sl.strikeTentacle.segments;
        for (let k = 0; k < segs.length; k++) {
          const bend = k === 0 ? -0.25 + whip * 1.15 : 0.12 + whip * (0.28 + k * 0.04);
          segs[k].rotation.x = bend;
          segs[k].rotation.z = Math.sin(time * 10 - k * 0.5) * 0.12;
        }

        if (!sl.damaged && u >= 0.35) {
          sl.damaged = true;
          for (const s of ships) {
            if (!s.alive || s.team !== 'blue') continue;
            if (worldSurfaceDistance(s.position, sl.targetPos) <= sl.radius + s.radius) {
              const slamDmg = Math.max(1, Math.round((BASE_SHIP_STATS.octopusDamage ?? 28) * (this.damageMult || 1.0)));
              const sunk = s.takeDamage(slamDmg);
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
 * 5. Jumping Electric Eel
 * Marks BOTH its Launch Zone and Landing Zone with glowing electric rings before leaping in a
 * high parabolic arc out of the water. Discharges AoE electric shockwaves at launch AND splashdown,
 * damaging any ship inside either marked area (not just direct contact!).
 */
class ElectricEel {
  constructor(scene, posOrDir, opts = null) {
    this.scene = scene;
    this.type = 'electricEel';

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

    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    this.damageMult = opts?.damageMult ?? 1.0;
    this.speedMult = speedMult;

    this.maxHp = Math.max(12, Math.round((BASE_SHIP_STATS.electricEelHp ?? 68) * hpMult));
    this.hp = this.maxHp;
    this.radius = 2.6;
    this.shockRadius = BASE_SHIP_STATS.electricEelShockRadius ?? 7.2;
    this.shockDamage = Math.max(
      4,
      Math.round((BASE_SHIP_STATS.electricEelDamage ?? 24) * this.damageMult)
    );
    const baseLeapSpeed = Math.max(0.3, BASE_SHIP_STATS.electricEelSpeed ?? 1.0) * speedMult;
    this.telegraphDur = Math.max(0.3, BASE_SHIP_STATS.electricEelTelegraph ?? 1.4);
    this.leapDur = 1.3 / Math.max(0.3, Math.min(3.0, baseLeapSpeed));
    this.dischargeDur = 0.55;
    this.submergeDur = Math.max(0.4, BASE_SHIP_STATS.electricEelRestSec ?? 2.2);

    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 56;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.leashState = 'engaged';
    this.leashReturnTimer = 0;

    this.alive = true;
    this.hitFlash = 0;
    this.stunTimer = 0;
    this.phase = Math.random() * Math.PI * 2;

    // Jump state machine: 'submerged' -> 'telegraph' -> 'leap' -> 'discharge'
    this.state = 'submerged';
    this.stateTimer = 0.25 + Math.random() * 1.1;
    this.isFirstJump = true;
    this.launchPos = this.position.clone();
    this.launchUp = this.up.clone();
    this.landPos = this.position.clone();
    this.landUp = this.up.clone();
    this.peakHeight = 12.5;
    this.launchShockDone = false;
    this.landShockDone = false;
    this.launchBurstTimer = 0;
    this.landBurstTimer = 0;
    this._sparkAccum = 0;
    this.airSparks = [];

    this._buildVisuals();
  }

  _createZoneMarker(radius, isLanding) {
    const g = new THREE.Group();
    const primaryColor = isLanding ? 0xfef08a : 0x22d3ee;
    const secondaryColor = isLanding ? 0x38f8ff : 0xfef08a;

    const outerMat = new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const outer = new THREE.Mesh(WARN_RING_GEO, outerMat);
    outer.scale.setScalar(radius);
    g.add(outer);

    const fillMat = new THREE.MeshBasicMaterial({
      color: secondaryColor,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const fill = new THREE.Mesh(SLAM_FILL_GEO, fillMat);
    fill.scale.setScalar(0.15);
    g.add(fill);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const inner = new THREE.Mesh(WARN_RING_GEO, innerMat);
    inner.scale.setScalar(radius * 0.55);
    g.add(inner);

    // 6 crackling electric zig-zag spokes inside the zone
    const boltMat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
    });
    const bolts = [];
    const boltLines = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pts = [
        new THREE.Vector3(0, 0.14, 0),
        new THREE.Vector3(Math.cos(a + 0.18) * radius * 0.38, 0.28, Math.sin(a + 0.18) * radius * 0.38),
        new THREE.Vector3(Math.cos(a - 0.14) * radius * 0.68, 0.22, Math.sin(a - 0.14) * radius * 0.68),
        new THREE.Vector3(Math.cos(a) * radius * 0.98, 0.14, Math.sin(a) * radius * 0.98),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, boltMat);
      g.add(line);
      bolts.push(geo);
      boltLines.push({ geo, angle: a });
    }

    // Ring of 10 glowing 3D electricity spikes rising around the launch/landing perimeter
    const spikeCyanMat = new THREE.MeshBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const spikeYellowMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const spikeGeo = new THREE.ConeGeometry(0.32, 1.0, 4);
    spikeGeo.translate(0, 0.5, 0);
    const spikes = [];
    const spikeCount = 10;
    for (let i = 0; i < spikeCount; i++) {
      const a = (i / spikeCount) * Math.PI * 2 + (isLanding ? 0.31 : 0);
      const mesh = new THREE.Mesh(spikeGeo, i % 2 === 0 ? spikeCyanMat : spikeYellowMat);
      const rr = radius * 0.92;
      mesh.position.set(Math.cos(a) * rr, 0.08, Math.sin(a) * rr);
      // Slight outward starburst tilt
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = -a + Math.PI * 0.5;
      mesh.rotation.x = 0.22 + (i % 3) * 0.08;
      mesh.scale.set(1.0, 0.3, 1.0);
      g.add(mesh);
      spikes.push({ mesh, angle: a, baseTilt: 0.22 + (i % 3) * 0.08, phase: i * 1.13 });
    }

    // 8 tall jagged crown lightning bolts that erupt vertically on takeoff & splashdown
    const crownMat = new THREE.LineBasicMaterial({
      color: isLanding ? 0xfef08a : 0x7df9ff,
      transparent: true,
      opacity: 0.0,
    });
    const crownBolts = [];
    const crownGeos = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const arr = new Float32Array(5 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const line = new THREE.Line(geo, crownMat);
      g.add(line);
      crownGeos.push(geo);
      crownBolts.push({ geo, angle: a, phase: i * 1.7 });
    }

    g.visible = false;
    this.scene.add(g);
    return {
      group: g,
      outer,
      fill,
      inner,
      spikes,
      spikeGeo,
      boltLines,
      crownBolts,
      baseRadius: radius,
      mats: [outerMat, fillMat, innerMat, boltMat, spikeCyanMat, spikeYellowMat, crownMat],
      boltGeos: [...bolts, ...crownGeos],
    };
  }

  _animateZoneElectricity(marker, time, charge01, burst01, globalAlpha = 1.0) {
    const r = marker.baseRadius;
    const spikeGain = 0.45 + charge01 * 1.5 + burst01 * 3.8;
    const spikeWidth = 0.8 + charge01 * 0.35 + burst01 * 0.85;

    for (const sp of marker.spikes) {
      const flicker = 0.55 + 0.45 * Math.abs(Math.sin(time * 28 + sp.phase + this.phase));
      const h = spikeGain * (0.65 + flicker * 0.9);
      sp.mesh.scale.set(spikeWidth, h, spikeWidth);
      sp.mesh.rotation.x = sp.baseTilt + burst01 * 0.35 + Math.sin(time * 22 + sp.phase) * 0.14;
      const rr = r * (0.86 + burst01 * 0.18 + Math.sin(time * 18 + sp.phase) * 0.04);
      sp.mesh.position.set(Math.cos(sp.angle) * rr, 0.06, Math.sin(sp.angle) * rr);
    }

    // Jitter radial ground lightning spokes so they visibly crackle
    for (const b of marker.boltLines) {
      const posAttr = b.geo.attributes.position;
      const a = b.angle;
      const jitterH = 0.25 + burst01 * 1.4;
      for (let s = 0; s < 4; s++) {
        const t = s / 3;
        const dist = r * 0.98 * t;
        const wob = s === 0 || s === 3 ? 0 : Math.sin(time * 34 + b.angle * 5 + s * 2.1 + this.phase) * (r * 0.16);
        const px = Math.cos(a) * dist - Math.sin(a) * wob;
        const pz = Math.sin(a) * dist + Math.cos(a) * wob;
        const py = s === 0 || s === 3 ? 0.14 : 0.18 + Math.abs(Math.cos(time * 29 + s * 1.7 + b.angle)) * jitterH;
        posAttr.setXYZ(s, px, py, pz);
      }
      posAttr.needsUpdate = true;
    }

    // Vertical crown lightning spikes erupting on takeoff & landing
    const crownMat = marker.mats[6];
    crownMat.opacity = Math.max(0, Math.min(1, (charge01 * 0.45 + burst01 * 1.0) * globalAlpha));
    for (const cb of marker.crownBolts) {
      const posAttr = cb.geo.attributes.position;
      const a = cb.angle + Math.sin(time * 12 + cb.phase) * 0.12;
      const baseR = r * (0.55 + burst01 * 0.35);
      const peakH = 1.6 + charge01 * 2.6 + burst01 * 7.8;
      for (let s = 0; s < 5; s++) {
        const t = s / 4;
        const spread = baseR + t * (1.2 + burst01 * 3.8);
        const wob = s === 0 ? 0 : Math.sin(time * 42 + cb.phase + s * 2.7) * (0.7 + burst01 * 1.1);
        const px = Math.cos(a) * spread - Math.sin(a) * wob;
        const pz = Math.sin(a) * spread + Math.cos(a) * wob;
        const py = 0.1 + t * peakH * (0.8 + 0.35 * Math.sin(time * 36 + cb.phase));
        posAttr.setXYZ(s, px, py, pz);
      }
      posAttr.needsUpdate = true;
    }

    marker.mats[4].opacity = Math.max(0, (0.75 + burst01 * 0.25) * globalAlpha);
    marker.mats[5].opacity = Math.max(0, (0.8 + burst01 * 0.2) * globalAlpha);
  }

  _buildVisuals() {
    this.bodyMat = toonMat(0x134e6f);
    this.finMat = new THREE.MeshBasicMaterial({ color: 0x38f8ff, toneMapped: false });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false });

    this.segments = [];
    const segCount = 10;
    for (let k = 0; k < segCount; k++) {
      const t = k / (segCount - 1);
      const r = k === 0 ? 0.88 : Math.max(0.22, 0.84 * (1 - t * 0.74));
      const seg = new THREE.Group();

      const body = new THREE.Mesh(
        new THREE.SphereGeometry(r, 9, 8),
        this.bodyMat
      );
      body.scale.set(0.92, 0.92, k === 0 ? 1.45 : 1.35);
      body.castShadow = true;
      seg.add(body);

      // Glowing dorsal electric fin crest
      const fin = new THREE.Mesh(
        new THREE.ConeGeometry(r * 0.35, r * 1.35, 4),
        k % 2 === 0 ? this.finMat : this.glowMat
      );
      fin.position.set(0, r * 0.95, 0);
      fin.scale.set(0.35, 1.0, 1.2);
      seg.add(fin);

      // Glowing yellow predator eyes on head segment
      if (k === 0) {
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false });
        for (const side of [-1, 1]) {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), eyeMat);
          eye.position.set(side * 0.48, 0.28, 0.65);
          seg.add(eye);
        }
      }

      seg.visible = false;
      this.scene.add(seg);
      this.segments.push(seg);
    }

    // Arc telegraph line connecting launch and landing zones
    this.arcGeo = new THREE.BufferGeometry();
    this.arcMat = new THREE.LineBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.6,
    });
    this.arcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.arcLine.frustumCulled = false;
    this.arcLine.visible = false;
    this.scene.add(this.arcLine);

    // 3 crackling mid-air electricity trail ribbons following the leaping eel
    this.trailCount = 14;
    this.trailBolts = [];
    const trailColors = [0x38f8ff, 0xfef08a, 0xffffff];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.trailCount * 3), 3));
      const mat = new THREE.LineBasicMaterial({
        color: trailColors[i],
        transparent: true,
        opacity: i === 2 ? 0.95 : 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);
      this.trailBolts.push({ geo, mat, line, phase: i * 2.15, amp: i === 2 ? 0.45 : 0.95 });
    }

    // Shared geometry/material for fading mid-air electric spark shards
    this.sparkGeo = new THREE.OctahedronGeometry(0.32, 0);
    this.sparkCyanMat = new THREE.MeshBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparkYellowMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.launchMarker = this._createZoneMarker(this.shockRadius * 0.92, false);
    this.landMarker = this._createZoneMarker(this.shockRadius, true);

    // Overhead health bar
    this.hpBar = makeHealthBarSprite(3.8);
    this.hpBar.sprite.visible = false;
    drawHealthBar(this.hpBar, 1, '#22d3ee');
    this.scene.add(this.hpBar.sprite);

    this.stunVisual = createCreatureStunRing(0, 1.45);
    this.scene.add(this.stunVisual);
  }

  _spawnAirSpark(pos, velDir, scale = 1.0) {
    if (this.airSparks.length >= 34) {
      const oldest = this.airSparks.shift();
      this.scene.remove(oldest.mesh);
    }
    const isYellow = Math.random() < 0.48;
    const mesh = new THREE.Mesh(this.sparkGeo, isYellow ? this.sparkYellowMat : this.sparkCyanMat);
    mesh.position.copy(pos);
    mesh.scale.set(scale * 0.65, scale * 1.6, scale * 0.65);
    this.scene.add(mesh);
    this.airSparks.push({
      mesh,
      vel: velDir.clone().multiplyScalar(2.2 + Math.random() * 4.5),
      age: 0,
      maxAge: 0.38 + Math.random() * 0.32,
      baseScale: scale,
    });
  }

  _updateAirSparks(dt) {
    for (let i = this.airSparks.length - 1; i >= 0; i--) {
      const sp = this.airSparks[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        this.scene.remove(sp.mesh);
        this.airSparks.splice(i, 1);
        continue;
      }
      const u = sp.age / sp.maxAge;
      const sc = sp.baseScale * (1 - u * 0.85);
      sp.mesh.position.addScaledVector(sp.vel, dt);
      sp.mesh.rotation.x += dt * 11;
      sp.mesh.rotation.y += dt * 9;
      sp.mesh.scale.set(sc * 0.65, sc * 1.8, sc * 0.65);
    }
  }

  _placeMarkerOnSurface(marker, pos, up, lift = 0.25) {
    if (isBoardMode()) {
      marker.group.position.set(pos.x, lift, pos.z);
      marker.group.quaternion.identity();
    } else {
      const R = getPlanetRadius();
      marker.group.position.copy(up).multiplyScalar(R + lift);
      marker.group.quaternion.setFromUnitVectors(UP_Y, up);
    }
  }

  _evalArcPoint(t, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
    const height = 4 * this.peakHeight * t * (1 - t);
    if (isBoardMode()) {
      outPos.lerpVectors(this.launchPos, this.landPos, t);
      outPos.y = height;
      outUp.set(0, 1, 0);
      return outPos;
    }
    const R = getPlanetRadius();
    outUp.lerpVectors(this.launchUp, this.landUp, t).normalize();
    outPos.copy(outUp).multiplyScalar(R + height);
    return outPos;
  }

  _updateArcLine() {
    const pts = [];
    const tmpP = new THREE.Vector3();
    const tmpU = new THREE.Vector3();
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      this._evalArcPoint(i / steps, tmpP, tmpU);
      pts.push(tmpP.clone());
    }
    this.arcGeo.setFromPoints(pts);
  }

  _isSpotSafe(pos, up) {
    const board = isBoardMode();
    if (board) {
      const B = getBoardHalfSize() - 7;
      if (Math.abs(pos.x) > B || Math.abs(pos.z) > B) return false;
      const bx = -getBoardHalfSize() + 7.5;
      const bz = -getBoardHalfSize() + 7.5;
      if (Math.hypot(pos.x - bx, pos.z - bz) < 20) return false;
    }
    const R = getPlanetRadius();
    for (const isl of ISLANDS) {
      if (board) {
        const half = getBoardHalfSize();
        const ix = (isl.boardFrac?.[0] || 0) * half;
        const iz = (isl.boardFrac?.[1] || 0) * half;
        if (Math.hypot(pos.x - ix, pos.z - iz) < isl.radius + 7) return false;
      } else {
        if (surfaceDistance(up, isl.dir, R) < isl.radius + 7) return false;
      }
    }
    return true;
  }

  /**
   * Predict a moving ship's future surface position & heading after `timeAhead` seconds,
   * accounting for speed, heading, boosting, and rudder turn rate on both Sphere and Board.
   */
  _predictTargetPose(target, timeAhead) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const pos = target.position.clone();
    const up = target.up.clone().normalize();
    const fwd = target.forward.clone();
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-5) arbitraryTangent(up, fwd);
    else fwd.normalize();

    const maxSpd = Math.max(1, target.getMaxSpeed?.() || BASE_SHIP_STATS.shipSpeed || 9.6);
    const speed = Math.max(0, target.speed || 0);
    const stunned = (target.stunTimer || 0) > 0;
    const turnRate = target.getTurnRate?.() || BASE_SHIP_STATS.turnRate || 1.2;
    const speedFactor = 0.45 + 0.55 * (speed / maxSpd);
    // Slightly damp turn prediction so brief rudder taps don't throw landing zones off wildly
    const omega = stunned ? 0 : (target.turnInput || 0) * turnRate * speedFactor * 0.65;

    const steps = 8;
    const h = Math.max(0, timeAhead) / steps;
    for (let i = 0; i < steps; i++) {
      rotateAroundUp(fwd, up, omega * h);
      if (board) {
        const B = getBoardHalfSize() - 8;
        pos.x = Math.max(-B, Math.min(B, pos.x + fwd.x * speed * h));
        pos.z = Math.max(-B, Math.min(B, pos.z + fwd.z * speed * h));
        pos.y = 0;
        up.set(0, 1, 0);
      } else {
        advanceWorldPose(pos, up, fwd, speed * h, 4.2, false);
      }
    }
    return { pos, up, forward: fwd, speed };
  }

  /**
   * Offset from a surface point along a tangent unit direction by `dist` meters.
   */
  _offsetFromPoint(basePos, baseUp, dir, dist) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const outPos = new THREE.Vector3();
    const outUp = new THREE.Vector3();
    if (board) {
      const B = getBoardHalfSize() - 8;
      outPos.set(
        Math.max(-B, Math.min(B, basePos.x + dir.x * dist)),
        0,
        Math.max(-B, Math.min(B, basePos.z + dir.z * dist))
      );
      outUp.set(0, 1, 0);
    } else {
      const theta = dist / R;
      outUp
        .copy(baseUp)
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(dir, Math.sin(theta))
        .normalize();
      outPos.copy(outUp).multiplyScalar(R);
    }
    return { pos: outPos, up: outUp };
  }

  _pickNextJump(player, ships) {
    // Re-sync live debug sliders on every jump cycle
    const baseLeapSpeed = Math.max(0.3, BASE_SHIP_STATS.electricEelSpeed ?? 1.0) * (this.speedMult || 1.0);
    this.telegraphDur = Math.max(0.3, BASE_SHIP_STATS.electricEelTelegraph ?? 1.4);
    this.leapDur = 1.3 / Math.max(0.3, Math.min(3.0, baseLeapSpeed));
    this.submergeDur = Math.max(0.4, BASE_SHIP_STATS.electricEelRestSec ?? 2.2);
    this.shockRadius = BASE_SHIP_STATS.electricEelShockRadius ?? 7.2;
    this.shockDamage = Math.max(
      4,
      Math.round((BASE_SHIP_STATS.electricEelDamage ?? 24) * (this.damageMult || 1.0))
    );

    const maxRange = Math.max(10, BASE_SHIP_STATS.electricEelJumpRange ?? 28);
    const minRange = Math.min(maxRange, Math.max(8, maxRange * 0.5));
    const idealArcDist = minRange + (maxRange - minRange) * 0.58;

    // 2-state disengage leash check
    let leashedReturning = false;
    if (this.homePos && this.leashRadius > 0) {
      const homeDist = worldSurfaceDistance(this.position, this.homePos);
      if (this.leashState === 'returning') {
        if (homeDist <= this.clusterRadius * 0.65 && this.leashReturnTimer <= 0) {
          this.leashState = 'engaged';
        } else {
          leashedReturning = true;
        }
      } else if (homeDist > this.leashRadius) {
        this.leashState = 'returning';
        this.leashReturnTimer = 3.0;
        leashedReturning = true;
      }
    }

    const blueTarget = player && player.alive ? player : ships.find((s) => s.alive && s.team === 'blue');
    const distToTarget = blueTarget ? worldSurfaceDistance(this.position, blueTarget.position) : Infinity;
    const inAggro = Boolean(blueTarget) && !leashedReturning && !(this.aggroRange > 0 && distToTarget > this.aggroRange);

    if (inAggro && blueTarget) {
      // Exact arrival time: telegraph + moment the head touches landing ring (headT = u * 1.28 -> u = 0.781)
      const tLand = this.telegraphDur + this.leapDur * 0.78;
      const predLand = this._predictTargetPose(blueTarget, tLand);

      // 1. Landing zone aims directly at the ship's predicted future position (with gentle scatter if stationary)
      let landPos = predLand.pos.clone();
      let landUp = predLand.up.clone();
      if (!this._isSpotSafe(landPos, landUp)) {
        // Fallback: pull landing spot slightly along ship heading or back toward eel
        const backDir = worldTangentDirection(predLand.pos, predLand.up, this.position, _tmpTan);
        if (backDir) {
          const pulled = this._offsetFromPoint(predLand.pos, predLand.up, backDir, 10);
          if (this._isSpotSafe(pulled.pos, pulled.up)) {
            landPos = pulled.pos;
            landUp = pulled.up;
          }
        }
      }

      // 2. Choose a SMART Launch Zone relative to the ship's position & heading:
      //    - On first jump or when submerged-repositioning far away, breach on a flanking angle
      //      (~50-85 deg off the ship's heading) so the eel visibly arcs across the player's bow!
      //    - Keep launch clamped within cluster leash if cluster-owned.
      let launchPos = this.position.clone();
      let launchUp = this.up.clone();
      const curDistToLand = worldSurfaceDistance(this.position, landPos);
      const needsReposition = this.isFirstJump || curDistToLand > maxRange * 0.95 || curDistToLand < minRange * 0.85;

      if (needsReposition) {
        const flankSide = (this.phase % 2 < 1 ? 1 : -1) * (this.isFirstJump ? 1 : Math.random() < 0.5 ? 1 : -1);
        const shipFwdAtLand = predLand.forward.clone();
        const tryAngles = [
          flankSide * 1.1,   // ~63° bow-flank ambush
          -flankSide * 1.1,
          flankSide * 0.65,  // ~37° ahead intercept
          -flankSide * 0.65,
          flankSide * 1.65,  // ~95° broadside cross
          -flankSide * 1.65,
          0,                 // straight ahead of bow
          Math.PI,           // behind stern
        ];

        let pickedLaunch = null;
        for (const ang of tryAngles) {
          const flankDir = shipFwdAtLand.clone();
          rotateAroundUp(flankDir, landUp, ang);
          const cand = this._offsetFromPoint(landPos, landUp, flankDir, idealArcDist);
          if (!this._isSpotSafe(cand.pos, cand.up)) continue;
          // Ensure launch isn't absurdly far from its own cluster home
          if (this.homePos && this.leashRadius > 0) {
            if (worldSurfaceDistance(cand.pos, this.homePos) > this.leashRadius * 0.95) continue;
          }
          // Avoid picking a launch spot right behind the ship when heading forward
          if (this.isFirstJump) {
            pickedLaunch = cand;
            break;
          }
          // Prefer flanking spots closer to where the eel currently is submerged
          if (!pickedLaunch || worldSurfaceDistance(this.position, cand.pos) < worldSurfaceDistance(this.position, pickedLaunch.pos)) {
            pickedLaunch = cand;
          }
        }

        if (pickedLaunch) {
          launchPos = pickedLaunch.pos;
          launchUp = pickedLaunch.up;
        }
      }

      // 3. Final safety clamp: ensure leap distance stays inside [minRange, maxRange]
      const finalDist = worldSurfaceDistance(launchPos, landPos);
      if (finalDist > maxRange) {
        const towardLand = worldTangentDirection(launchPos, launchUp, landPos, _tmpTan);
        if (towardLand) {
          const clamped = this._offsetFromPoint(launchPos, launchUp, towardLand, maxRange);
          if (this._isSpotSafe(clamped.pos, clamped.up)) {
            landPos = clamped.pos;
            landUp = clamped.up;
          }
        }
      } else if (finalDist < 6) {
        const outDir = predLand.forward.clone();
        rotateAroundUp(outDir, launchUp, (Math.random() < 0.5 ? 1 : -1) * 1.2);
        const hop = this._offsetFromPoint(launchPos, launchUp, outDir, minRange);
        if (this._isSpotSafe(hop.pos, hop.up)) {
          landPos = hop.pos;
          landUp = hop.up;
        }
      }

      this.isFirstJump = false;
      this.position.copy(launchPos);
      this.up.copy(launchUp);
      this.launchPos.copy(launchPos);
      this.launchUp.copy(launchUp);
      this.landPos.copy(landPos);
      this.landUp.copy(landUp);
      const fwdToLand = worldTangentDirection(launchPos, launchUp, landPos, _tmpTan);
      if (fwdToLand) this.forward.copy(fwdToLand);
      this.peakHeight = Math.max(4, BASE_SHIP_STATS.electricEelJumpHeight ?? 13.0);

      this._placeMarkerOnSurface(this.launchMarker, this.launchPos, this.launchUp, 0.24);
      this._placeMarkerOnSurface(this.landMarker, this.landPos, this.landUp, 0.24);
      this._updateArcLine();
      return;
    }

    // Idle patrol / leashed return toward homePos
    this.isFirstJump = false;
    this.launchPos.copy(this.position);
    this.launchUp.copy(this.up);
    const goalPos = leashedReturning || this.homePos ? this.homePos : null;
    let dir = goalPos ? worldTangentDirection(this.launchPos, this.launchUp, goalPos, _tmpTan) : null;
    if (!dir) {
      dir = arbitraryTangent(this.launchUp, _tmpTan);
      rotateAroundUp(dir, this.launchUp, Math.random() * Math.PI * 2);
    }
    const desiredDist = goalPos
      ? Math.max(minRange, Math.min(maxRange, worldSurfaceDistance(this.launchPos, goalPos)))
      : minRange + Math.random() * Math.max(2, maxRange - minRange);

    let chosen = null;
    for (const off of [0, 0.35, -0.35, 0.75, -0.75, 1.2, -1.2, Math.PI]) {
      const tryDir = dir.clone();
      rotateAroundUp(tryDir, this.launchUp, off);
      const cand = this._offsetFromPoint(this.launchPos, this.launchUp, tryDir, desiredDist);
      if (this._isSpotSafe(cand.pos, cand.up)) {
        chosen = cand;
        this.forward.copy(tryDir);
        break;
      }
    }
    if (!chosen) {
      chosen = { pos: this.launchPos.clone(), up: this.launchUp.clone() };
    }
    this.landPos.copy(chosen.pos);
    this.landUp.copy(chosen.up);
    this.peakHeight = Math.max(4, BASE_SHIP_STATS.electricEelJumpHeight ?? 13.0);

    this._placeMarkerOnSurface(this.launchMarker, this.launchPos, this.launchUp, 0.24);
    this._placeMarkerOnSurface(this.landMarker, this.landPos, this.landUp, 0.24);
    this._updateArcLine();
  }

  _triggerElectricShock(centerPos, radius, ships, combat, isLanding) {
    sound.playSplash(isLanding ? 1.55 : 1.15);
    combat.spawnMonsterSplash(centerPos, radius + 0.8, isLanding);
    if (isLanding) {
      combat.shake(0.28);
      this.landBurstTimer = 0.65;
    } else {
      this.launchBurstTimer = 0.55;
    }

    // Erupt an outward crown of electric spark shards around the launch/landing zone
    const upVec = isBoardMode() ? UP_Y : centerPos.clone().normalize();
    const t1 = arbitraryTangent(upVec);
    const t2 = new THREE.Vector3().crossVectors(upVec, t1).normalize();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
      const radial = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
      const spawnPt = centerPos.clone().addScaledVector(radial, radius * 0.65).addScaledVector(upVec, 0.8);
      const velDir = radial.multiplyScalar(0.7).addScaledVector(upVec, 1.3).normalize();
      this._spawnAirSpark(spawnPt, velDir, isLanding ? 1.55 : 1.25);
    }

    // Damage ANY blue ship inside the marked electric area (not just direct contact!)
    for (const s of ships) {
      if (!s.alive || s.team !== 'blue') continue;
      const dist = worldSurfaceDistance(s.position, centerPos);
      if (dist <= radius + s.radius) {
        if (combat.isBlockedBySplash(centerPos, s.position, ships, s.team)) {
          if (s.isPlayer) combat.onCoverSaved?.();
          continue;
        }
        const dmg = isLanding ? this.shockDamage : Math.round(this.shockDamage * 0.78);
        const sunk = s.takeDamage(dmg);
        if (sunk) combat.notifyExternalShipSink(s, null);
      }
    }
  }

  takeDamage(amount) {
    if (!this.alive) return false;
    this.hp -= amount;
    this.hitFlash = 0.2;
    drawHealthBar(this.hpBar, Math.max(0, this.hp / this.maxHp), '#22d3ee');
    if (this.hp <= 0) {
      this.alive = false;
      this._hideVisuals();
      return true;
    }
    return false;
  }

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.hitFlash = Math.max(this.hitFlash, 0.16);
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      const clampB = getBoardHalfSize() - 4.5;
      if (ratio) {
        this.position.x = Math.max(-clampB, Math.min(clampB, this.position.x * ratio));
        this.position.z = Math.max(-clampB, Math.min(clampB, this.position.z * ratio));
        this.launchPos.x = Math.max(-clampB, Math.min(clampB, this.launchPos.x * ratio));
        this.launchPos.z = Math.max(-clampB, Math.min(clampB, this.launchPos.z * ratio));
        this.landPos.x = Math.max(-clampB, Math.min(clampB, this.landPos.x * ratio));
        this.landPos.z = Math.max(-clampB, Math.min(clampB, this.landPos.z * ratio));
      }
      this.up.set(0, 1, 0);
    } else {
      const R = getPlanetRadius();
      this.position.copy(this.up).multiplyScalar(R);
      this.launchPos.copy(this.launchUp).multiplyScalar(R);
      this.landPos.copy(this.landUp).multiplyScalar(R);
    }
    this._placeMarkerOnSurface(this.launchMarker, this.launchPos, this.launchUp, 0.24);
    this._placeMarkerOnSurface(this.landMarker, this.landPos, this.landUp, 0.24);
    this._updateArcLine();
  }

  _hideVisuals() {
    for (const seg of this.segments) seg.visible = false;
    for (const tb of this.trailBolts) tb.line.visible = false;
    this.launchMarker.group.visible = false;
    this.landMarker.group.visible = false;
    this.arcLine.visible = false;
    this.hpBar.sprite.visible = false;
    this.stunVisual.visible = false;
  }

  update(dt, time, player, ships, combat) {
    if (!this.alive) return;

    this._updateAirSparks(dt);
    if (this.launchBurstTimer > 0) this.launchBurstTimer = Math.max(0, this.launchBurstTimer - dt);
    if (this.landBurstTimer > 0) this.landBurstTimer = Math.max(0, this.landBurstTimer - dt);

    if (this.leashReturnTimer > 0) {
      this.leashReturnTimer = Math.max(0, this.leashReturnTimer - dt);
    }

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.2;
      this.bodyMat.emissive.setRGB(t * 0.4, t * 0.95, t * 1.0);
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(time * 9.0 + this.phase);
      this.bodyMat.emissive.setRGB(0.05 * pulse, 0.28 * pulse, 0.38 * pulse);
    }

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      this.stunVisual.visible = this.stunTimer > 0;
      const liftUp = isBoardMode() ? UP_Y : this.up;
      this.stunVisual.position.copy(this.position).addScaledVector(liftUp, 3.2);
      this.stunVisual.rotation.y = time * 5.5;
      return;
    } else if (this.stunVisual.visible) {
      this.stunVisual.visible = false;
    }

    this.stateTimer -= dt;

    if (this.state === 'submerged') {
      this._hideVisuals();
      if (this.stateTimer <= 0) {
        this._pickNextJump(player, ships);
        this.state = 'telegraph';
        this.stateTimer = this.telegraphDur;
        this.launchShockDone = false;
        this.landShockDone = false;
      }
      return;
    }

    if (this.state === 'telegraph') {
      const u = 1 - Math.max(0, this.stateTimer / Math.max(0.01, this.telegraphDur));
      const pulse = 1 + Math.sin(time * 24 + this.phase) * 0.06;

      this.launchMarker.group.visible = true;
      this.landMarker.group.visible = true;
      this.arcLine.visible = true;
      this.arcMat.opacity = 0.25 + u * 0.45;

      this.launchMarker.fill.scale.setScalar(Math.max(0.15, this.shockRadius * 0.92 * u));
      this.launchMarker.outer.scale.setScalar(this.shockRadius * 0.92 * pulse);
      this._animateZoneElectricity(this.launchMarker, time, u, 0, 1.0);

      this.landMarker.fill.scale.setScalar(Math.max(0.15, this.shockRadius * (0.25 + u * 0.75)));
      this.landMarker.outer.scale.setScalar(this.shockRadius * pulse);
      this._animateZoneElectricity(this.landMarker, time, u * 0.85, 0, 1.0);

      this.hpBar.sprite.visible = true;
      const upBar = isBoardMode() ? UP_Y : this.launchUp;
      this.hpBar.sprite.position.copy(this.launchPos).addScaledVector(upBar, 4.2);

      if (this.stateTimer <= 0) {
        this.state = 'leap';
        this.stateTimer = this.leapDur;
      }
      return;
    }

    if (this.state === 'leap') {
      const u = 1 - Math.max(0, this.stateTimer / Math.max(0.01, this.leapDur));
      if (!this.launchShockDone) {
        this.launchShockDone = true;
        this._triggerElectricShock(this.launchPos, this.shockRadius * 0.92, ships, combat, false);
      }

      const launchFade = Math.max(0, 1 - u * 1.6);
      const launchBurst01 = Math.min(1, this.launchBurstTimer / 0.55);
      this.launchMarker.group.visible = launchFade > 0.02 || launchBurst01 > 0.02;
      this.launchMarker.mats[0].opacity = 0.92 * launchFade;
      this.launchMarker.mats[1].opacity = 0.24 * launchFade;
      this.launchMarker.mats[2].opacity = 0.75 * launchFade;
      this.launchMarker.mats[3].opacity = 0.92 * launchFade;
      this._animateZoneElectricity(this.launchMarker, time, 1.0, launchBurst01, Math.max(launchFade, launchBurst01));

      this.landMarker.group.visible = true;
      const landPulse = 1 + Math.sin(time * 30) * 0.08;
      const landBurst01 = Math.min(1, this.landBurstTimer / 0.65);
      this.landMarker.outer.scale.setScalar(this.shockRadius * landPulse);
      this.landMarker.fill.scale.setScalar(this.shockRadius * Math.min(1, 0.55 + u * 0.45));
      this._animateZoneElectricity(this.landMarker, time, 0.8 + u * 0.2, landBurst01, 1.0);
      this.arcLine.visible = true;
      this.arcMat.opacity = Math.max(0.15, 0.65 * (1 - u * 0.6));

      const headT = u * 1.28;
      const tmpP = new THREE.Vector3();
      const tmpU = new THREE.Vector3();
      const tmpNext = new THREE.Vector3();
      const tmpNextU = new THREE.Vector3();
      const side = new THREE.Vector3();

      for (let k = 0; k < this.segments.length; k++) {
        const seg = this.segments[k];
        const segT = headT - k * 0.036;
        if (segT < -0.02 || segT > 1.02) {
          seg.visible = false;
          continue;
        }
        seg.visible = true;
        const clampedT = Math.max(0, Math.min(1, segT));
        this._evalArcPoint(clampedT, tmpP, tmpU);
        const lookT = Math.min(1, clampedT + 0.03);
        this._evalArcPoint(lookT, tmpNext, tmpNextU);
        const tangent = tmpNext.sub(tmpP);
        if (tangent.lengthSq() > 1e-5) tangent.normalize();
        else tangent.copy(this.forward);

        side.crossVectors(tmpU, tangent);
        if (side.lengthSq() > 1e-5) {
          side.normalize();
          const wiggle = Math.sin(time * 16 - k * 0.85 + this.phase) * 0.42;
          tmpP.addScaledVector(side, wiggle);
        }

        seg.position.copy(tmpP);
        seg.lookAt(tmpP.x + tangent.x, tmpP.y + tangent.y, tmpP.z + tangent.z);

        if (k === 2) {
          if (isBoardMode()) {
            this.position.set(tmpP.x, 0, tmpP.z);
            this.up.set(0, 1, 0);
          } else {
            this.up.copy(tmpU);
            this.position.copy(tmpU).multiplyScalar(getPlanetRadius());
          }
          this.hpBar.sprite.visible = true;
          this.hpBar.sprite.position.copy(tmpP).addScaledVector(tmpU, 2.8);
        }
      }

      // Crackling mid-air electricity trail ribbons trailing behind the jumping eel!
      const trailLenT = 0.58;
      for (const tb of this.trailBolts) {
        tb.line.visible = true;
        const posAttr = tb.geo.attributes.position;
        for (let i = 0; i < this.trailCount; i++) {
          const frac = i / (this.trailCount - 1);
          const tt = Math.max(0, Math.min(1, headT - frac * trailLenT));
          this._evalArcPoint(tt, tmpP, tmpU);
          this._evalArcPoint(Math.min(1, tt + 0.025), tmpNext, tmpNextU);
          const tan = tmpNext.sub(tmpP);
          if (tan.lengthSq() > 1e-5) tan.normalize();
          else tan.copy(this.forward);
          side.crossVectors(tmpU, tan);
          if (side.lengthSq() > 1e-5) side.normalize();
          else side.set(1, 0, 0);

          const env = Math.sin(frac * Math.PI); // tight at head & tail end, wilder mid-trail
          const jigSide = Math.sin(time * 42 + i * 2.1 + tb.phase + this.phase) * tb.amp * env;
          const jigUp = Math.cos(time * 36 + i * 1.9 + tb.phase * 1.4) * tb.amp * 0.75 * env;
          tmpP.addScaledVector(side, jigSide).addScaledVector(tmpU, jigUp);
          posAttr.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);
        }
        posAttr.needsUpdate = true;
        tb.mat.opacity = 0.85;
      }

      // Emit fading electric spark shards off the leaping eel
      this._sparkAccum += dt;
      if (this._sparkAccum >= 0.055 && headT > 0.05 && headT < 1.05) {
        this._sparkAccum = 0;
        const sT = Math.max(0, Math.min(1, headT - Math.random() * 0.22));
        this._evalArcPoint(sT, tmpP, tmpU);
        const randDir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 - 0.2, Math.random() - 0.5).normalize();
        this._spawnAirSpark(tmpP, randDir, 0.95 + Math.random() * 0.55);
      }

      if (!this.landShockDone && headT >= 1.0) {
        this.landShockDone = true;
        this.position.copy(this.landPos);
        this.up.copy(this.landUp);
        this._triggerElectricShock(this.landPos, this.shockRadius, ships, combat, true);
      }

      if (this.stateTimer <= 0) {
        if (!this.landShockDone) {
          this.landShockDone = true;
          this.position.copy(this.landPos);
          this.up.copy(this.landUp);
          this._triggerElectricShock(this.landPos, this.shockRadius, ships, combat, true);
        }
        for (const seg of this.segments) seg.visible = false;
        for (const tb of this.trailBolts) tb.line.visible = false;
        this.arcLine.visible = false;
        this.launchMarker.group.visible = false;
        this.launchMarker.mats[0].opacity = 0.92;
        this.launchMarker.mats[1].opacity = 0.24;
        this.launchMarker.mats[2].opacity = 0.75;
        this.launchMarker.mats[3].opacity = 0.92;
        this.state = 'discharge';
        this.stateTimer = this.dischargeDur;
      }
      return;
    }

    if (this.state === 'discharge') {
      const u = 1 - Math.max(0, this.stateTimer / Math.max(0.01, this.dischargeDur));
      const fade = Math.max(0, 1 - u);
      const landBurst01 = Math.min(1, this.landBurstTimer / 0.65);
      this.landMarker.group.visible = fade > 0.02;
      this.landMarker.outer.scale.setScalar(this.shockRadius * (1 + u * 0.35));
      this.landMarker.mats[0].opacity = 0.92 * fade;
      this.landMarker.mats[1].opacity = 0.35 * fade;
      this.landMarker.mats[2].opacity = 0.75 * fade;
      this.landMarker.mats[3].opacity = 0.92 * fade;
      this._animateZoneElectricity(this.landMarker, time, 0.3, landBurst01, fade);
      this.hpBar.sprite.visible = true;
      const upBar = isBoardMode() ? UP_Y : this.landUp;
      this.hpBar.sprite.position.copy(this.landPos).addScaledVector(upBar, 3.6);

      if (this.stateTimer <= 0) {
        this.landMarker.mats[0].opacity = 0.92;
        this.landMarker.mats[1].opacity = 0.24;
        this.landMarker.mats[2].opacity = 0.75;
        this.landMarker.mats[3].opacity = 0.92;
        this.landMarker.group.visible = false;
        this.state = 'submerged';
        this.stateTimer = this.submergeDur;
      }
    }
  }

  dispose() {
    for (const seg of this.segments) this.scene.remove(seg);
    for (const tb of this.trailBolts) {
      this.scene.remove(tb.line);
      tb.geo.dispose();
      tb.mat.dispose();
    }
    for (const sp of this.airSparks) this.scene.remove(sp.mesh);
    this.airSparks = [];
    this.sparkGeo.dispose();
    this.sparkCyanMat.dispose();
    this.sparkYellowMat.dispose();
    this.scene.remove(this.arcLine);
    this.arcGeo.dispose();
    this.arcMat.dispose();
    this.scene.remove(this.launchMarker.group);
    this.launchMarker.spikeGeo.dispose();
    for (const m of this.launchMarker.mats) m.dispose();
    for (const g of this.launchMarker.boltGeos) g.dispose();
    this.scene.remove(this.landMarker.group);
    this.landMarker.spikeGeo.dispose();
    for (const m of this.landMarker.mats) m.dispose();
    for (const g of this.landMarker.boltGeos) g.dispose();
    this.scene.remove(this.hpBar.sprite);
    this.hpBar.tex.dispose();
    this.scene.remove(this.stunVisual);
  }
}

/**
 * Coordinates all sea monster types across both the Isometric Diorama Board and Spherical Ocean Planet!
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
    this.electricEels = [];

    this.lastBoardHalf = getBoardHalfSize();
    this.schoolTimer = 6.5;
    this.bombTimer = 5.0;
    this.eelTimer = 8.0;

    // Single shared 1-draw-call instanced foam trail pool for all small enemies & monsters
    this.maxTrailPuffs = 380;
    this.trailPuffs = [];
    this.trailGeo = new THREE.PlaneGeometry(1, 1);
    this.trailGeo.rotateX(-Math.PI / 2);
    this.trailAlphas = new Float32Array(this.maxTrailPuffs);
    this.trailColors = new Float32Array(this.maxTrailPuffs * 3);
    this.trailAlphaAttr = new THREE.InstancedBufferAttribute(this.trailAlphas, 1);
    this.trailColorAttr = new THREE.InstancedBufferAttribute(this.trailColors, 3);
    this.trailGeo.setAttribute('aPuffAlpha', this.trailAlphaAttr);
    this.trailGeo.setAttribute('aPuffColor', this.trailColorAttr);
    this.trailMat = new THREE.ShaderMaterial({
      vertexShader: MONSTER_TRAIL_VERT,
      fragmentShader: MONSTER_TRAIL_FRAG,
      uniforms: { uMap: { value: getFoamPuffTexture() } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.trailMesh = new THREE.InstancedMesh(this.trailGeo, this.trailMat, this.maxTrailPuffs);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 3;
    this.trailMesh.count = 0;
    scene.add(this.trailMesh);
  }

  _emitTrailPuff(pos, up, size, maxAge, alpha = 0.8) {
    if (this.trailPuffs.length >= this.maxTrailPuffs) {
      this.trailPuffs.shift();
    }
    this.trailPuffs.push({
      pos: pos.clone(),
      up: (up || UP_Y).clone(),
      size,
      age: 0,
      maxAge,
      alpha,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.6,
    });
  }

  _updateMonsterTrails(dt) {
    const board = isBoardMode();
    const R = getPlanetRadius();

    // Emit small simplified wakes for Bomb Fish, Fish Schools & Octopuses
    for (const bf of this.bombFish) {
      if (!bf.alive) continue;
      bf._trailTimer = (bf._trailTimer || 0) - dt;
      if (bf._trailTimer <= 0) {
        bf._trailTimer = bf.isLarge ? 0.085 : 0.11;
        const back = bf.isLarge ? 1.15 : 0.72;
        const side = new THREE.Vector3().crossVectors(bf.up, bf.forward).normalize();
        const lat = (Math.random() - 0.5) * (bf.isLarge ? 1.6 : 0.95);
        const p = bf.position.clone().addScaledVector(bf.forward, -back).addScaledVector(side, lat);
        const up = board ? UP_Y.clone() : p.clone().normalize();
        if (!board) p.copy(up).multiplyScalar(R);
        const size = (bf.isLarge ? 0.72 + Math.random() * 0.36 : 0.44 + Math.random() * 0.24) * 3.0;
        this._emitTrailPuff(p, up, size, bf.isLarge ? 1.65 : 1.25, bf.isLarge ? 0.84 : 0.74);
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      sc._trailTimer = (sc._trailTimer || 0) - dt;
      if (sc._trailTimer <= 0) {
        sc._trailTimer = 0.13;
        for (const f of sc.fish) {
          if (!f.alive) continue;
          const up = board ? UP_Y.clone() : f.position.clone().normalize();
          const p = board ? f.position.clone() : up.clone().multiplyScalar(R);
          this._emitTrailPuff(p, up, (0.3 + Math.random() * 0.18) * 3.0, 0.95, 0.65);
        }
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive) continue;
      octo._trailTimer = (octo._trailTimer || 0) - dt;
      if (octo._trailTimer <= 0) {
        octo._trailTimer = 0.1;
        const up = board ? UP_Y.clone() : octo.position.clone().normalize();
        const t1 = arbitraryTangent(up);
        const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
        const jitter = (Math.random() - 0.5) * 2.6;
        const jitter2 = (Math.random() - 0.5) * 2.6;
        const p = octo.position.clone().addScaledVector(t1, jitter).addScaledVector(t2, jitter2);
        const pUp = board ? UP_Y.clone() : p.clone().normalize();
        if (!board) p.copy(pUp).multiplyScalar(R);
        this._emitTrailPuff(p, pUp, (0.85 + Math.random() * 0.42) * 3.0, 1.75, 0.78);
      }
    }

    for (let i = this.trailPuffs.length - 1; i >= 0; i--) {
      const p = this.trailPuffs[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.trailPuffs.splice(i, 1);
      } else {
        p.rot += p.spin * dt;
      }
    }

    const lift = 0.2;
    const count = this.trailPuffs.length;
    for (let i = 0; i < count; i++) {
      const p = this.trailPuffs[i];
      const t = p.age / p.maxAge;
      const popIn = t < 0.12 ? t / 0.12 : 1.0;
      const sc = p.size * popIn * (1.0 + t * 0.42) * (t > 0.45 ? 1.0 - ((t - 0.45) / 0.55) * 0.65 : 1.0);

      if (board) {
        _mPuffPos.set(p.pos.x, lift, p.pos.z);
        _mPuffQuat.setFromAxisAngle(UP_Y, p.rot);
      } else {
        _mPuffPos.copy(p.up).multiplyScalar(R + lift);
        _mPuffQuat.setFromUnitVectors(UP_Y, p.up);
        _mPuffRotQ.setFromAxisAngle(UP_Y, p.rot);
        _mPuffQuat.multiply(_mPuffRotQ);
      }
      _mPuffScale.set(sc, sc, sc);
      _mPuffMat4.compose(_mPuffPos, _mPuffQuat, _mPuffScale);
      this.trailMesh.setMatrixAt(i, _mPuffMat4);

      const blueT = Math.max(0, Math.min(1, (t - 0.15) / 0.75));
      this.trailColors[i * 3] = 1.0 - blueT * 0.34;
      this.trailColors[i * 3 + 1] = 1.0 - blueT * 0.14;
      this.trailColors[i * 3 + 2] = 1.0;

      this.trailAlphas[i] = popIn * Math.pow(Math.max(0, 1 - t), 2.0) * p.alpha;
    }

    this.trailMesh.count = count;
    if (count > 0) {
      this.trailMesh.instanceMatrix.needsUpdate = true;
      this.trailAlphaAttr.needsUpdate = true;
      this.trailColorAttr.needsUpdate = true;
    }
  }

  syncToPlanetRadius() {
    const curB = getBoardHalfSize();
    const ratio = this.lastBoardHalf > 1 ? curB / this.lastBoardHalf : 1;
    this.lastBoardHalf = curB;
    for (const bf of this.bombFish) bf.syncWorldScale(ratio);
    for (const octo of this.octopuses) octo.syncWorldScale(ratio);
    for (const eel of this.electricEels) eel.syncWorldScale(ratio);
  }

  spawnWaveMonsters(waveNum, findSafeSpawnPoint, playerRef, spawnScale = 1.0, stage = waveNum) {
    this.lastBoardHalf = getBoardHalfSize();

    // 1. Small Bomb Fish
    if (BASE_SHIP_STATS.enableSmallBombFish && isEnemyUnlocked('smallBombFish', stage)) {
      const smallCount = Math.round((2 + Math.min(4, waveNum)) * spawnScale);
      for (let i = 0; i < smallCount; i++) {
        this.spawnBombFish(findSafeSpawnPoint(playerRef, 24, 68), false);
      }
    }

    // 2. Large Bomb Fish (multi-hit!)
    if (BASE_SHIP_STATS.enableLargeBombFish && isEnemyUnlocked('largeBombFish', stage)) {
      const largeCount = Math.round((1 + Math.floor(waveNum / 2)) * spawnScale);
      for (let i = 0; i < largeCount; i++) {
        this.spawnBombFish(findSafeSpawnPoint(playerRef, 30, 78), true);
      }
    }

    // 4. Giant Octopus mini-boss (1 on Wave 1, 2 on Wave 3+)
    if (BASE_SHIP_STATS.enableOctopus && isEnemyUnlocked('octopus', stage)) {
      const octoCount = waveNum >= 3 ? 2 : 1;
      for (let i = 0; i < octoCount; i++) {
        this.spawnOctopus(findSafeSpawnPoint(playerRef, 32, 76));
      }
    }

    // 5. Jumping Electric Eel
    if (BASE_SHIP_STATS.enableElectricEel && isEnemyUnlocked('electricEel', stage)) {
      const eelCount = Math.max(1, Math.round((1 + Math.floor(waveNum / 2)) * spawnScale));
      for (let i = 0; i < eelCount; i++) {
        this.spawnElectricEel(findSafeSpawnPoint(playerRef, 28, 72));
      }
    }

    // 3. Kick off first V/I fish school soon
    this.schoolTimer = 5.0 / Math.max(0.25, spawnScale);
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
    } else if (type === 'electricEel') {
      for (const e of this.electricEels) e.dispose();
      this.electricEels = [];
    }
  }

  spawnBombFish(posOrDir, isLarge = false, opts = null) {
    const bf = new BombFish(this.scene, posOrDir, isLarge, opts);
    this.bombFish.push(bf);
    return bf;
  }

  spawnFishSchool(spawnPosOrDir, targetPosOrDir, formation = null, opts = null) {
    const form = formation || (Math.random() < 0.5 ? 'V' : 'I');
    const school = new FishSchool(this.scene, spawnPosOrDir, targetPosOrDir, form, opts);
    this.fishSchools.push(school);
    this.onToast?.(`🐟 ${form}-FORMATION FISH SCHOOL INCOMING!`, '#7dd3fc');
    return school;
  }

  spawnOctopus(posOrDir, opts = null) {
    const octo = new Octopus(this.scene, posOrDir, opts);
    this.octopuses.push(octo);
    return octo;
  }

  spawnElectricEel(posOrDir, opts = null) {
    const eel = new ElectricEel(this.scene, posOrDir, opts);
    this.electricEels.push(eel);
    return eel;
  }

  getAliveCount() {
    return (
      this.bombFish.filter((b) => b.alive).length +
      this.octopuses.filter((o) => o.alive).length +
      this.electricEels.filter((e) => e.alive).length
    );
  }

  /**
   * Called when a cannonball directly hits a monster or explodes in the ocean near monsters!
   */
  damageInRadius(impactPos, radius, damage, ships, combat, fromPlayer = false) {
    let hitAny = false;

    for (const bf of this.bombFish) {
      if (!bf.alive) continue;
      if (worldSurfaceDistance(bf.position, impactPos) <= radius + bf.radius) {
        hitAny = true;
        const died = bf.takeDamage(damage);
        if (died) {
          this._detonateBombFish(bf, ships, combat, fromPlayer);
        }
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive) continue;
      if (worldSurfaceDistance(octo.position, impactPos) <= radius + octo.radius) {
        hitAny = true;
        const died = octo.takeDamage(damage);
        if (died) {
          this._killOctopus(octo, combat, fromPlayer);
        }
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      if (sc.damageAt(impactPos, radius, damage, combat)) {
        hitAny = true;
      }
    }

    for (const eel of this.electricEels) {
      if (!eel.alive) continue;
      if (worldSurfaceDistance(eel.position, impactPos) <= radius + eel.radius + 0.8) {
        hitAny = true;
        const died = eel.takeDamage(damage);
        if (died) this._killElectricEel(eel, combat, fromPlayer);
      }
    }

    return hitAny;
  }

  /**
   * Shadow-clipped Bomber Mode blast check against monsters (detonates exposed bomb fish!).
   */
  damageWithShadow(centerPos, shadowData, coverManager, damage, ships, combat, fromPlayer = false) {
    for (const bf of this.bombFish) {
      if (!bf.alive) continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, bf.position, bf.radius);
      if (res.hit) {
        const died = bf.takeDamage(damage);
        if (died) this._detonateBombFish(bf, ships, combat, fromPlayer);
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive) continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, octo.position, octo.radius);
      if (res.hit) {
        const died = octo.takeDamage(damage);
        if (died) this._killOctopus(octo, combat, fromPlayer);
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      for (const f of sc.fish) {
        if (!f.alive) continue;
        const res = coverManager.testPointInBlast(centerPos, shadowData, f.position, f.radius);
        if (res.hit) {
          f.alive = false;
          this.scene.remove(f.mesh);
          combat.spawnMonsterSplash(f.position, 2.6);
        }
      }
      if (!sc.fish.some((f) => f.alive)) sc.alive = false;
    }

    for (const eel of this.electricEels) {
      if (!eel.alive) continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, eel.position, eel.radius);
      if (res.hit) {
        const died = eel.takeDamage(damage);
        if (died) this._killElectricEel(eel, combat, fromPlayer);
      }
    }
  }

  /**
   * Direct mid-air cannonball collision check against monsters.
   */
  checkDirectHit(curPos, damage, ships, combat, fromPlayer) {
    for (const bf of this.bombFish) {
      if (!bf.alive) continue;
      if (worldSurfaceDistance(bf.position, curPos) <= bf.radius + 0.85) {
        sound.playHit();
        const died = bf.takeDamage(damage * 1.25);
        if (died) this._detonateBombFish(bf, ships, combat, fromPlayer);
        return true;
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive) continue;
      if (worldSurfaceDistance(octo.position, curPos) <= octo.radius + 0.9) {
        sound.playHit();
        const died = octo.takeDamage(damage * 1.25);
        if (died) this._killOctopus(octo, combat, fromPlayer);
        return true;
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      if (sc.damageAt(curPos, 1.4, damage, combat)) {
        sound.playHit();
        return true;
      }
    }

    for (const eel of this.electricEels) {
      if (!eel.alive) continue;
      if (worldSurfaceDistance(eel.position, curPos) <= eel.radius + 1.0) {
        sound.playHit();
        const died = eel.takeDamage(damage * 1.25);
        if (died) this._killElectricEel(eel, combat, fromPlayer);
        return true;
      }
    }

    return false;
  }

  /**
   * Chain-reaction Bomb Fish explosion: damages ALL ships (player, allies, AND ENEMIES!) + nearby monsters!
   */
  _detonateBombFish(bf, ships, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(bf.position, bf.blastRadius, true);
    combat.shake(bf.isLarge ? 0.65 : 0.4);

    for (const s of ships) {
      if (!s.alive) continue;
      const dist = worldSurfaceDistance(s.position, bf.position);
      if (dist <= bf.blastRadius + s.radius) {
        if (combat.isBlockedBySplash(bf.position, s.position, ships, s.team)) {
          if (s.isPlayer) combat.onCoverSaved?.();
          continue;
        }
        const falloff = computeBlastFalloff(dist, bf.blastRadius, s.radius);
        const sunk = s.takeDamage(bf.blastDamage * falloff);
        if (sunk) {
          combat.notifyExternalShipSink(s, fromPlayer ? ships.find((x) => x.isPlayer) : null);
        }
      }
    }

    this.damageInRadius(bf.position, bf.blastRadius, bf.blastDamage * 0.9, ships, combat, fromPlayer);

    const playerShip = ships.find((x) => x.isPlayer) || null;
    // Only hostile self-detonations (crashing into ship/cargo) destroy towed cargo — not when player shoots it!
    combat.notifyExternalBlast(bf.position, bf.blastRadius, !fromPlayer, playerShip);

    if (bf.isLarge) {
      this.itemManager.spawnAtPoint(bf.position, null, false, Boolean(fromPlayer));
    }

    this.onMonsterKilled?.(bf.type, fromPlayer, bf.position, bf);
  }

  /**
   * Octopus defeated: drops weapon/speed upgrades AND a Wave Bomb!
   */
  _killOctopus(octo, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(octo.position, 9.5, true);
    combat.shake(0.6);

    const t1 = arbitraryTangent(octo.up);
    const t2 = new THREE.Vector3().crossVectors(octo.up, t1).normalize();
    const upgradePool = this.itemManager.bomberArenaMode
      ? ['bomberFire', 'bomberCount', 'timeBomb']
      : ['cannonCount', 'shipSpeed', 'fireRate', 'ballSpeed', 'blastRadius', 'cannonRange'];
    const lootTypes = this.itemManager.bomberArenaMode
      ? [
          'bomberFire',
          'bomberCount',
          upgradePool[Math.floor(Math.random() * upgradePool.length)],
        ]
      : [
          'waveBomb',
          upgradePool[Math.floor(Math.random() * upgradePool.length)],
          upgradePool[Math.floor(Math.random() * upgradePool.length)],
        ];

    const dropPos = new THREE.Vector3();
    lootTypes.forEach((itemId, i) => {
      const a = (i / lootTypes.length) * Math.PI * 2;
      offsetSurfacePoint(
        octo.position,
        octo.up,
        t1,
        Math.cos(a) * 4.5,
        t2,
        Math.sin(a) * 4.5,
        dropPos
      );
      this.itemManager.spawnAtPoint(dropPos, itemId);
    });

    this.onToast?.('🐙 OCTOPUS DEFEATED — LOOT DROPPED!', '#c084fc');
    this.onMonsterKilled?.('octopus', fromPlayer, octo.position, octo);
  }

  _killElectricEel(eel, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(eel.position, 8.0, true);
    combat.shake(0.45);
    this.itemManager.spawnAtPoint(eel.position, null, false, Boolean(fromPlayer));
    this.onToast?.('⚡ ELECTRIC EEL DEFEATED!', '#22d3ee');
    this.onMonsterKilled?.('electricEel', fromPlayer, eel.position, eel);
  }

  update(dt, time, player, ships, combat, findSafeSpawnPoint, isPlaying, spawnScale = 1.0, timingScale = 1.0, stage = 1, crazyHabitat = null) {
    const disableAmbient = Boolean(crazyHabitat && crazyHabitat.useSpawnField);
    if (isPlaying && player && player.alive && !disableAmbient) {
      const rateScale = Math.max(0.25, spawnScale);
      const maxSchools = Math.max(1, Math.round(2 * spawnScale));
      const maxBombFish = Math.max(1, Math.round((crazyHabitat ? 8 : 6) * spawnScale));

      if (BASE_SHIP_STATS.enableFishSchools && isEnemyUnlocked('fishSchool', stage)) {
        this.schoolTimer -= dt;
        if (this.schoolTimer <= 0) {
          this.schoolTimer = ((11 + Math.random() * 6) / rateScale) * timingScale;
          if (this.fishSchools.length < maxSchools) {
            const spawnPt = findSafeSpawnPoint(player.position, 28, 52);
            this.spawnFishSchool(spawnPt, player.position);
          }
        }
      }

      const canSmall = BASE_SHIP_STATS.enableSmallBombFish && isEnemyUnlocked('smallBombFish', stage);
      const canLarge = BASE_SHIP_STATS.enableLargeBombFish && isEnemyUnlocked('largeBombFish', stage);
      if (canSmall || canLarge) {
        this.bombTimer -= dt;
        if (this.bombTimer <= 0) {
          this.bombTimer = (((crazyHabitat ? 4.8 : 9) + Math.random() * (crazyHabitat ? 3.2 : 5)) / rateScale) * timingScale;
          if (this.bombFish.length < maxBombFish) {
            const largeChance = crazyHabitat?.largeBombChance ?? 0.32;
            const isLarge = canLarge && (!canSmall || Math.random() < largeChance);
            const spawnPt = findSafeSpawnPoint(player.position, 24, 56);
            this.spawnBombFish(spawnPt, isLarge);
          }
          const maxCrazyOctos = crazyHabitat?.id === 'kraken' ? 3 : 2;
          const octoChance = crazyHabitat?.id === 'kraken' ? 0.45 : 0.22;
          if (
            crazyHabitat &&
            BASE_SHIP_STATS.enableOctopus &&
            this.octopuses.length < maxCrazyOctos &&
            Math.random() < octoChance
          ) {
            const octoPt = findSafeSpawnPoint(player.position, 28, 58);
            this.spawnOctopus(octoPt);
          }
        }
      }

      if (BASE_SHIP_STATS.enableElectricEel && isEnemyUnlocked('electricEel', stage)) {
        this.eelTimer -= dt;
        const maxEels = Math.max(1, Math.round(3 * spawnScale));
        if (this.eelTimer <= 0) {
          this.eelTimer = ((13 + Math.random() * 6) / rateScale) * timingScale;
          if (this.electricEels.length < maxEels) {
            const eelPt = findSafeSpawnPoint(player.position, 26, 56);
            this.spawnElectricEel(eelPt);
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
        // Drift Splash Shield physically blocks, pushes back & stuns incoming Bomb Fish!
        if (bf.alive) {
          const stunDur = Math.max(0.25, BASE_SHIP_STATS.splashStunDuration || 2.5);
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              const minD = sp.radius + bf.radius + 0.55;
              const d = worldSurfaceDistance(bf.position, sp.position);
              if (d < minD && d > 0.01) {
                bf.applyStun(stunDur);
                const away = worldTangentDirection(sp.position, bf.up, bf.position, _tmpRepel);
                if (away) {
                  const push = minD - d + 0.8;
                  if (isBoardMode()) {
                    bf.position.x += away.x * push;
                    bf.position.z += away.z * push;
                  } else {
                    const R = getPlanetRadius();
                    bf.up.addScaledVector(away, push / R).normalize();
                    bf.position.copy(bf.up).multiplyScalar(R);
                  }
                  bf.forward.copy(away);
                  bf._syncTransform(time);
                }
              }
            }
          }
        }
        if (bf.alive && combat.deliveryManager?.checkBombFishContact(bf.position, bf.radius)) {
          bf.alive = false;
          this._detonateBombFish(bf, ships, combat, false);
        }
      }
    }

    const creatureStunDur = Math.max(0.25, BASE_SHIP_STATS.splashStunDuration || 2.5);
    for (let i = this.fishSchools.length - 1; i >= 0; i--) {
      const sc = this.fishSchools[i];
      if (!sc.alive) {
        sc.dispose();
        this.fishSchools.splice(i, 1);
      } else {
        sc.update(dt, time, ships, combat);
        if (sc.alive && sc.stunTimer <= 0) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            let hitSplash = false;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              for (const f of sc.fish) {
                if (!f.alive) continue;
                if (worldSurfaceDistance(f.position, sp.position) <= sp.radius + 1.1) {
                  hitSplash = true;
                  break;
                }
              }
              if (hitSplash) break;
            }
            if (hitSplash) {
              sc.applyStun(creatureStunDur);
              break;
            }
          }
        }
      }
    }

    for (let i = this.octopuses.length - 1; i >= 0; i--) {
      const octo = this.octopuses[i];
      if (!octo.alive) {
        octo.dispose();
        this.octopuses.splice(i, 1);
      } else {
        octo.update(dt, time, player, ships, combat);
        if (octo.alive) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              if (worldSurfaceDistance(octo.position, sp.position) <= sp.radius + octo.radius + 0.65) {
                octo.applyStun(creatureStunDur);
                break;
              }
            }
          }
        }
      }
    }

    for (let i = this.electricEels.length - 1; i >= 0; i--) {
      const eel = this.electricEels[i];
      if (!eel.alive) {
        eel.dispose();
        this.electricEels.splice(i, 1);
      } else {
        eel.update(dt, time, player, ships, combat);
        if (eel.alive) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              if (worldSurfaceDistance(eel.position, sp.position) <= sp.radius + eel.radius + 0.65) {
                eel.applyStun(creatureStunDur);
                break;
              }
            }
          }
        }
      }
    }

    this._updateMonsterTrails(dt);
  }

  clear() {
    for (const bf of this.bombFish) bf.dispose();
    for (const sc of this.fishSchools) sc.dispose();
    for (const octo of this.octopuses) octo.dispose();
    for (const eel of this.electricEels) eel.dispose();
    this.bombFish = [];
    this.fishSchools = [];
    this.octopuses = [];
    this.electricEels = [];
    this.trailPuffs = [];
    if (this.trailMesh) this.trailMesh.count = 0;
    this.schoolTimer = 6.5;
    this.bombTimer = 5.0;
    this.eelTimer = 8.0;
  }
}
