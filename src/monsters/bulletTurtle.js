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
  UP_Y,
  _tmpTan,
  makeHealthBarSprite,
  drawHealthBar,
  createCreatureStunRing,
  createSurfaceEmergence,
  stepSurfaceEmergence,
  disposeSurfaceEmergence,
} from './shared.js';

const MAX_PACK_TURTLES = 4;
const MAX_BABIES_PER_TURTLE = 12;

// 100% shared geometries & materials (zero per-spawn GPU/CPU allocation!)
let sharedTurtleAssets = null;
function getSharedTurtleAssets() {
  if (sharedTurtleAssets) return sharedTurtleAssets;

  const shellGeo = new THREE.SphereGeometry(2.35, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const rimGeo = new THREE.TorusGeometry(2.3, 0.24, 6, 16);
  rimGeo.rotateX(Math.PI / 2);
  const scuteGeo = new THREE.CylinderGeometry(0.92, 1.15, 0.28, 6);
  const headGeo = new THREE.SphereGeometry(0.68, 8, 7);
  const eyeGeo = new THREE.SphereGeometry(0.16, 6, 6);
  const flipperGeo = new THREE.SphereGeometry(0.62, 7, 6);
  const tailGeo = new THREE.ConeGeometry(0.28, 0.85, 5);
  tailGeo.rotateX(-Math.PI / 2);

  const babyShellGeo = new THREE.SphereGeometry(0.46, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const babyRimGeo = new THREE.TorusGeometry(0.44, 0.06, 5, 10);
  babyRimGeo.rotateX(Math.PI / 2);
  const babyHeadGeo = new THREE.SphereGeometry(0.19, 6, 6);
  const babyFlipperGeo = new THREE.SphereGeometry(0.16, 5, 5);
  const babyWakeGeo = new THREE.PlaneGeometry(0.55, 2.2);
  babyWakeGeo.rotateX(-Math.PI / 2);

  const allGeos = [
    shellGeo,
    rimGeo,
    scuteGeo,
    headGeo,
    eyeGeo,
    flipperGeo,
    tailGeo,
    babyShellGeo,
    babyRimGeo,
    babyHeadGeo,
    babyFlipperGeo,
    babyWakeGeo,
  ];
  for (const g of allGeos) g.userData.sharedGeo = true;

  sharedTurtleAssets = {
    shellGeo,
    rimGeo,
    scuteGeo,
    headGeo,
    eyeGeo,
    flipperGeo,
    tailGeo,
    babyShellGeo,
    babyRimGeo,
    babyHeadGeo,
    babyFlipperGeo,
    babyWakeGeo,
    rimMat: toonMat(0xe8c56b, { surface: 'wood' }),
    scuteMat: toonMat(0x1f6e5b, { surface: 'skin' }),
    skinMat: toonMat(0x52a878, { surface: 'skin' }),
    eyeMat: new THREE.MeshBasicMaterial({ color: 0xfff8d6 }),
    pupilMat: new THREE.MeshBasicMaterial({ color: 0x102028 }),
    babyShellMat: toonMat(0x38d9a9, { surface: 'skin' }),
    babyRimMat: toonMat(0xfde047, { surface: 'wood' }),
    babySkinMat: toonMat(0x86efac, { surface: 'skin' }),
    babyWakeMat: new THREE.MeshBasicMaterial({
      color: 0xe6fbff,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  };
  return sharedTurtleAssets;
}

function buildGiantTurtleVisual(assets) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const shellMat = toonMat(0x288f76, { surface: 'skin' });
  const shell = new THREE.Mesh(assets.shellGeo, shellMat);
  shell.scale.set(1.0, 0.72, 1.14);
  shell.position.y = 0.25;
  shell.castShadow = true;
  addInkEdges(shell, 38);
  bodyGroup.add(shell);

  const rim = new THREE.Mesh(assets.rimGeo, assets.rimMat);
  rim.scale.set(1.0, 1.0, 1.14);
  rim.position.y = 0.28;
  bodyGroup.add(rim);

  const scute = new THREE.Mesh(assets.scuteGeo, assets.scuteMat);
  scute.position.set(0, 1.82, 0);
  bodyGroup.add(scute);

  const head = new THREE.Mesh(assets.headGeo, assets.skinMat);
  head.scale.set(0.9, 0.82, 1.15);
  head.position.set(0, 0.65, 2.85);
  head.castShadow = true;
  bodyGroup.add(head);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(assets.eyeGeo, assets.eyeMat);
    eye.position.set(side * 0.36, 0.85, 3.25);
    bodyGroup.add(eye);
    const pupil = new THREE.Mesh(assets.eyeGeo, assets.pupilMat);
    pupil.scale.setScalar(0.5);
    pupil.position.set(side * 0.38, 0.86, 3.36);
    bodyGroup.add(pupil);
  }

  const flippers = [];
  const flipDefs = [
    { x: 2.15, z: 1.35, sx: 1.55, sz: 0.62, ry: -0.35 },
    { x: -2.15, z: 1.35, sx: 1.55, sz: 0.62, ry: 0.35 },
    { x: 1.85, z: -1.55, sx: 1.15, sz: 0.52, ry: 0.45 },
    { x: -1.85, z: -1.55, sx: 1.15, sz: 0.52, ry: -0.45 },
  ];
  for (const fd of flipDefs) {
    const fl = new THREE.Mesh(assets.flipperGeo, assets.skinMat);
    fl.scale.set(fd.sx, 0.28, fd.sz);
    fl.position.set(fd.x, 0.22, fd.z);
    fl.rotation.y = fd.ry;
    fl.castShadow = true;
    bodyGroup.add(fl);
    flippers.push(fl);
  }

  const tail = new THREE.Mesh(assets.tailGeo, assets.skinMat);
  tail.position.set(0, 0.32, -2.8);
  bodyGroup.add(tail);

  const hpBar = makeHealthBarSprite(3.8);
  hpBar.sprite.position.set(0, 3.8, 0);
  bodyGroup.add(hpBar.sprite);

  const stunVisual = createCreatureStunRing(3.3, 1.8);
  root.add(stunVisual);

  const emerge = createSurfaceEmergence(2.2, {
    bubbleDur: 0.85,
    riseDur: 0.45,
    startDepth: -5.4,
    overshoot: 0.85,
  });
  root.add(emerge.group);

  return { root, bodyGroup, shellMat, flippers, hpBar, stunVisual, emerge };
}

function buildBabyTurtleVisual(assets) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shell = new THREE.Mesh(assets.babyShellGeo, assets.babyShellMat);
  shell.scale.set(1.0, 0.78, 1.15);
  shell.position.y = 0.14;
  shell.castShadow = true;
  body.add(shell);

  const rim = new THREE.Mesh(assets.babyRimGeo, assets.babyRimMat);
  rim.scale.set(1.0, 1.0, 1.15);
  rim.position.y = 0.15;
  body.add(rim);

  const head = new THREE.Mesh(assets.babyHeadGeo, assets.babySkinMat);
  head.position.set(0, 0.24, 0.56);
  body.add(head);

  for (const side of [-1, 1]) {
    const fl = new THREE.Mesh(assets.babyFlipperGeo, assets.babySkinMat);
    fl.scale.set(1.4, 0.32, 0.65);
    fl.position.set(side * 0.45, 0.12, 0.18);
    body.add(fl);
  }

  const wake = new THREE.Mesh(assets.babyWakeGeo, assets.babyWakeMat);
  wake.position.set(0, 0.08, -1.25);
  wake.visible = false;
  root.add(wake);

  return { root, body, wake };
}

/**
 * Bullet Fish #1 — Giant Carrier Turtle Pack!
 * 2–3 Giant Turtles surface together with N baby turtles arranged in a circle on each back,
 * all facing forward. After a brief telegraph, the babies leap off onto the ocean in their
 * circular ring formation and skim fast forward like a bullet-hell volley.
 * The Giant Turtles linger briefly, dive back underwater, and can optionally reappear N cycles
 * with fresh sets of baby turtles.
 */
export class BulletTurtlePack {
  constructor(scene, spawnPosOrDir, targetPosOrDir, opts = null) {
    this.scene = scene;
    this.type = 'bulletTurtle';
    this.alive = true;
    this.spawnSlot = null;
    this.spawnCluster = null;

    this.centerPos = new THREE.Vector3();
    this.centerUp = new THREE.Vector3(0, 1, 0);
    this.turtles = [];

    const assets = getSharedTurtleAssets();
    for (let i = 0; i < MAX_PACK_TURTLES; i++) {
      const vis = buildGiantTurtleVisual(assets);
      vis.root.visible = false;
      this.scene.add(vis.root);

      const babies = [];
      for (let b = 0; b < MAX_BABIES_PER_TURTLE; b++) {
        const bVis = buildBabyTurtleVisual(assets);
        bVis.root.visible = false;
        this.scene.add(bVis.root);
        babies.push({
          mesh: bVis.root,
          body: bVis.body,
          wake: bVis.wake,
          state: 'inactive', // 'inactive' | 'perched' | 'jumping' | 'skimming'
          ringAngle: 0,
          position: new THREE.Vector3(),
          up: new THREE.Vector3(0, 1, 0),
          forward: new THREE.Vector3(0, 0, 1),
          quat: new THREE.Quaternion(),
          jumpAge: 0,
          jumpDur: 0.36,
          age: 0,
          maxAge: 7.2,
          radius: 0.92,
          stunTimer: 0,
        });
      }

      this.turtles.push({
        index: i,
        active: false,
        alive: false,
        mesh: vis.root,
        bodyGroup: vis.bodyGroup,
        shellMat: vis.shellMat,
        flippers: vis.flippers,
        hpBar: vis.hpBar,
        stunVisual: vis.stunVisual,
        emerge: vis.emerge,
        babies,
        position: new THREE.Vector3(),
        up: new THREE.Vector3(0, 1, 0),
        forward: new THREE.Vector3(0, 0, 1),
        quat: new THREE.Quaternion(),
        radius: 2.75,
        hp: 48,
        maxHp: 48,
        hitFlash: 0,
        stunTimer: 0,
        phase: i * 1.4,
        state: 'done', // 'waiting' | 'bubbling' | 'rising' | 'telegraph' | 'linger' | 'diving' | 'submerged' | 'done'
        stateTimer: 0,
        cycle: 1,
        maxCycles: 2,
        diveDepth: 0,
        orbitAngle: 0,
      });
    }

    this.reset(spawnPosOrDir, targetPosOrDir, opts);
  }

  _getScale() {
    return Math.max(0.5, Math.min(2.5, Number(BASE_SHIP_STATS.bulletTurtleScale ?? 1.0)));
  }

  _getShipDistance() {
    return Math.max(10, Math.min(60, Number(BASE_SHIP_STATS.bulletTurtleDistance ?? 24)));
  }

  _computeShipRingAnchor(shipOrPos, orbitAngle, dist, outPos, outUp) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const isShipObj = Boolean(shipOrPos && shipOrPos.position && shipOrPos.up && shipOrPos.forward);
    const basePos = isShipObj ? shipOrPos.position : shipOrPos;
    const baseUp = isShipObj
      ? shipOrPos.up
      : board
        ? UP_Y
        : basePos.clone().normalize();
    const baseFwd = isShipObj
      ? shipOrPos.forward
      : board
        ? new THREE.Vector3(0, 0, 1)
        : arbitraryTangent(baseUp);
    const port = new THREE.Vector3().crossVectors(baseUp, baseFwd).normalize();

    const fwdOff = Math.cos(orbitAngle) * dist;
    const sideOff = Math.sin(orbitAngle) * dist;
    offsetSurfacePoint(basePos, baseUp, baseFwd, fwdOff, port, sideOff, outPos, outUp);
    if (board) {
      const B = getBoardHalfSize() - 4.5;
      outPos.x = Math.max(-B, Math.min(B, outPos.x));
      outPos.z = Math.max(-B, Math.min(B, outPos.z));
      outUp.set(0, 1, 0);
    } else {
      outUp.normalize();
      outPos.copy(outUp).multiplyScalar(R);
    }
  }

  _placeTurtleAroundShip(t, shipOrPos, orbitAngle) {
    const dist = this._getShipDistance();
    t.orbitAngle = orbitAngle;
    this._computeShipRingAnchor(shipOrPos, orbitAngle, dist, t.position, t.up);
    const targetPos = shipOrPos && shipOrPos.position ? shipOrPos.position : shipOrPos;
    const aim = worldTangentDirection(t.position, t.up, targetPos, _tmpTan);
    if (aim && aim.lengthSq() > 1e-5) {
      t.forward.copy(aim);
    } else if (!isBoardMode()) {
      t.forward.copy(arbitraryTangent(t.up));
    }
    setSurfaceQuaternion(t.up, t.forward, t.quat);
  }

  _armBabiesOnShell(t) {
    const count = Math.max(
      3,
      Math.min(MAX_BABIES_PER_TURTLE, Math.round(BASE_SHIP_STATS.bulletTurtleBabyCount ?? 6))
    );
    const halfSpreadRad = THREE.MathUtils.degToRad(
      Math.max(0, Math.min(180, Number(BASE_SHIP_STATS.bulletTurtleSpreadDeg ?? 35)))
    );
    for (let b = 0; b < t.babies.length; b++) {
      const baby = t.babies[b];
      if (b < count) {
        baby.state = 'perched';
        // Distribute evenly across [-halfSpread, +halfSpread] (or full 360° ring at 180°)
        if (halfSpreadRad >= Math.PI - 0.01) {
          baby.ringAngle = (b / count) * Math.PI * 2;
        } else {
          const frac = count > 1 ? b / (count - 1) : 0.5;
          baby.ringAngle = (frac * 2 - 1) * halfSpreadRad;
        }
        baby.jumpAge = 0;
        baby.age = 0;
        baby.stunTimer = 0;
        baby.wake.visible = false;
        baby.mesh.visible = false;
      } else {
        baby.state = 'inactive';
        baby.mesh.visible = false;
      }
    }
  }

  _syncPerchedBabies(t, time, bodyYOffset) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const sc = this._getScale();
    const port = new THREE.Vector3().crossVectors(t.up, t.forward).normalize();
    const shellRingR = 1.48 * sc;
    const shellTopY = (1.92 + bodyYOffset) * sc;
    const visibleNow = t.mesh.visible && t.bodyGroup.visible;

    for (const baby of t.babies) {
      if (baby.state !== 'perched') continue;
      baby.mesh.visible = visibleNow;
      if (!visibleNow) continue;
      baby.mesh.scale.setScalar(sc);
      baby.radius = 0.92 * sc;
      const ca = Math.cos(baby.ringAngle);
      const sa = Math.sin(baby.ringAngle);
      const fwdOff = ca * shellRingR;
      const sideOff = sa * shellRingR;
      offsetSurfacePoint(t.position, t.up, t.forward, fwdOff, port, sideOff, baby.position, baby.up);
      // Point each baby turtle outward along its own angled fan ray!
      baby.forward
        .copy(t.forward)
        .multiplyScalar(ca)
        .addScaledVector(port, sa);
      baby.forward.addScaledVector(baby.up, -baby.forward.dot(baby.up)).normalize();
      setSurfaceQuaternion(baby.up, baby.forward, baby.quat);

      const eagerHop = t.state === 'telegraph' ? Math.abs(Math.sin(time * 16 + baby.ringAngle)) * 0.28 * sc : 0;
      const yLift = shellTopY + eagerHop;
      if (board) {
        baby.mesh.position.set(baby.position.x, yLift, baby.position.z);
      } else {
        baby.mesh.position.copy(baby.up).multiplyScalar(R + yLift);
      }
      baby.mesh.quaternion.copy(baby.quat);
      baby.body.rotation.x = 0;
    }
  }

  _launchBabiesFromShell(t) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const sc = this._getScale();
    const port = new THREE.Vector3().crossVectors(t.up, t.forward).normalize();
    const launchRingR = Math.max(1.4, (BASE_SHIP_STATS.bulletTurtleRingRadius ?? 2.6) * sc);

    let launched = 0;
    for (const baby of t.babies) {
      if (baby.state !== 'perched') continue;
      baby.state = 'jumping';
      baby.jumpAge = 0;
      baby.age = 0;
      baby.stunTimer = 0;
      baby.mesh.scale.setScalar(sc);
      baby.radius = 0.92 * sc;
      baby.mesh.visible = true;
      baby.wake.visible = false;

      // Launch each baby turtle along its own angled fan ray!
      const ca = Math.cos(baby.ringAngle);
      const sa = Math.sin(baby.ringAngle);
      const fwdOff = ca * launchRingR;
      const sideOff = sa * launchRingR;
      offsetSurfacePoint(t.position, t.up, t.forward, fwdOff, port, sideOff, baby.position, baby.up);
      if (!board) baby.position.copy(baby.up).multiplyScalar(R);
      baby.forward
        .copy(t.forward)
        .multiplyScalar(ca)
        .addScaledVector(port, sa);
      baby.forward.addScaledVector(baby.up, -baby.forward.dot(baby.up)).normalize();
      setSurfaceQuaternion(baby.up, baby.forward, baby.quat);
      launched++;
    }
    if (launched > 0) {
      sound.playSplash(0.55);
    }
  }

  _beginEmergence(t, delaySec = 0) {
    t.diveDepth = 0;
    t.bodyGroup.rotation.set(0, 0, 0);
    t.bodyGroup.position.y = -5.4;
    t.bodyGroup.visible = false;
    t.emerge.state = 'bubbling';
    t.emerge.timer = t.emerge.bubbleDur;
    t.emerge.depthOffset = t.emerge.startDepth;
    t.emerge.splashed = false;
    t.emerge.group.visible = delaySec <= 0;

    if (delaySec > 0) {
      t.state = 'waiting';
      t.stateTimer = delaySec;
      t.mesh.visible = false;
    } else {
      t.state = 'bubbling';
      t.stateTimer = 0;
      t.mesh.visible = true;
    }
    this._armBabiesOnShell(t);
  }

  reset(spawnPosOrDir, targetPosOrDir, opts = null) {
    this.alive = true;
    this.spawnSlot = null;
    this.spawnCluster = null;

    const hpMult = opts?.hpMult ?? 1.0;
    this.speedMult = opts?.speedMult ?? 1.0;
    this.damageMult = opts?.damageMult ?? 1.0;

    const packSize = Math.max(
      2,
      Math.min(MAX_PACK_TURTLES, Math.round(opts?.packSize ?? BASE_SHIP_STATS.bulletTurtlePackSize ?? 3))
    );
    const maxCycles = Math.max(
      1,
      Math.min(5, Math.round(opts?.cycles ?? BASE_SHIP_STATS.bulletTurtleCycles ?? 2))
    );
    const maxHp = Math.max(12, Math.round((BASE_SHIP_STATS.bulletTurtleHp ?? 48) * hpMult));
    const sc = this._getScale();
    const shipRef = opts?.player || targetPosOrDir || spawnPosOrDir;
    const baseArc = (Math.random() - 0.5) * 0.4;

    for (let i = 0; i < this.turtles.length; i++) {
      const t = this.turtles[i];
      for (const baby of t.babies) {
        baby.state = 'inactive';
        baby.mesh.visible = false;
        baby.wake.visible = false;
      }

      if (i < packSize) {
        t.active = true;
        t.alive = true;
        t.maxHp = maxHp;
        t.hp = maxHp;
        t.radius = 2.75 * sc;
        t.mesh.scale.setScalar(sc);
        t.hitFlash = 0;
        t.stunTimer = 0;
        t.cycle = 1;
        t.maxCycles = maxCycles;
        t.stunVisual.visible = false;
        t.shellMat.emissive.setHex(0x000000);
        drawHealthBar(t.hpBar, 1, '#34d399');

        // Place pack evenly around the player ship's forward/flank arc at bulletTurtleDistance!
        const frac = packSize > 1 ? i / (packSize - 1) : 0.5;
        const orbitAngle = baseArc + (frac * 2 - 1) * 1.18; // ~±68° around ship's bow/flanks
        this._placeTurtleAroundShip(t, shipRef, orbitAngle);
        this._beginEmergence(t, i * 0.25);
      } else {
        t.active = false;
        t.alive = false;
        t.state = 'done';
        t.mesh.visible = false;
      }
    }

    if (this.turtles[0]?.active) {
      this.centerPos.copy(this.turtles[0].position);
      this.centerUp.copy(this.turtles[0].up);
    }
  }

  deactivate() {
    this.alive = false;
    this.spawnSlot = null;
    this.spawnCluster = null;
    for (const t of this.turtles) {
      t.active = false;
      t.alive = false;
      t.state = 'done';
      t.mesh.visible = false;
      t.stunVisual.visible = false;
      if (t.emerge?.group) t.emerge.group.visible = false;
      for (const baby of t.babies) {
        baby.state = 'inactive';
        baby.mesh.visible = false;
        baby.wake.visible = false;
      }
    }
  }

  syncWorldScale(ratio) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const clampB = getBoardHalfSize() - 4.0;
    for (const t of this.turtles) {
      if (!t.active) continue;
      if (board) {
        if (ratio) {
          t.position.x = Math.max(-clampB, Math.min(clampB, t.position.x * ratio));
          t.position.z = Math.max(-clampB, Math.min(clampB, t.position.z * ratio));
        }
        t.up.set(0, 1, 0);
      } else {
        t.position.copy(t.up).multiplyScalar(R);
      }
      for (const baby of t.babies) {
        if (baby.state === 'inactive') continue;
        if (board) {
          if (ratio) {
            baby.position.x = Math.max(-clampB, Math.min(clampB, baby.position.x * ratio));
            baby.position.z = Math.max(-clampB, Math.min(clampB, baby.position.z * ratio));
          }
          baby.up.set(0, 1, 0);
        } else {
          baby.position.copy(baby.up).multiplyScalar(R);
        }
      }
    }
  }

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0) return;
    for (const t of this.turtles) {
      if (!t.active) continue;
      if (t.alive && (t.state === 'telegraph' || t.state === 'linger')) {
        t.stunTimer = Math.max(t.stunTimer, duration);
        t.stunVisual.visible = true;
      }
      for (const baby of t.babies) {
        if (baby.state === 'skimming' || baby.state === 'jumping') {
          baby.stunTimer = Math.max(baby.stunTimer, duration);
        }
      }
    }
  }

  damageAt(impactPos, radius, damage, combat, fromPlayer = false, onTurtleKilled = null) {
    let hitAny = false;
    for (const t of this.turtles) {
      if (!t.active) continue;

      // Shoot giant turtle while surfaced (cancels volley if shot during telegraph, or stops reappear cycles!)
      if (t.alive && (t.state === 'rising' || t.state === 'telegraph' || t.state === 'linger')) {
        if (worldSurfaceDistance(t.position, impactPos) <= radius + t.radius) {
          hitAny = true;
          t.hp -= damage;
          t.hitFlash = 0.2;
          drawHealthBar(t.hpBar, Math.max(0, t.hp / t.maxHp), '#34d399');
          if (t.hp <= 0) {
            t.alive = false;
            t.state = 'done';
            t.mesh.visible = false;
            // Cancel any babies still perched on its back
            for (const baby of t.babies) {
              if (baby.state === 'perched') {
                baby.state = 'inactive';
                baby.mesh.visible = false;
              }
            }
            combat.spawnMonsterSplash(t.position, 5.2, false);
            sound.playSplash(0.85);
            onTurtleKilled?.(t.position, fromPlayer);
          }
        }
      }

      // Shoot individual skimming/jumping baby turtles to carve a safe lane!
      for (const baby of t.babies) {
        if (baby.state !== 'skimming' && baby.state !== 'jumping') continue;
        if (worldSurfaceDistance(baby.position, impactPos) <= radius + baby.radius + 0.5) {
          hitAny = true;
          baby.state = 'inactive';
          baby.mesh.visible = false;
          baby.wake.visible = false;
          combat.spawnMonsterSplash(baby.position, 2.2, false);
        }
      }
    }
    return hitAny;
  }

  update(dt, time, player, ships, combat, findSafeSpawnPoint = null) {
    if (!this.alive) return;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const B = getBoardHalfSize();

    const babySpeed = (BASE_SHIP_STATS.bulletTurtleBabySpeed ?? 18.5) * (this.speedMult || 1.0);
    const babyDamage = Math.max(
      1,
      Math.round((BASE_SHIP_STATS.bulletTurtleBabyDamage ?? 14) * (this.damageMult || 1.0))
    );
    const lingerDur = Math.max(0.35, BASE_SHIP_STATS.bulletTurtleLingerSec ?? 1.8);
    const sc = this._getScale();
    const shipDist = this._getShipDistance();
    const desiredAnchorPos = new THREE.Vector3();
    const desiredAnchorUp = new THREE.Vector3();

    let anyActive = false;
    let firstVisibleTurtle = null;

    for (const t of this.turtles) {
      if (!t.active) continue;

      if (t.alive && t.state !== 'done') {
        anyActive = true;
        t.mesh.scale.setScalar(sc);
        t.radius = 2.75 * sc;

        // Swim along with the player ship at `shipDist` and keep aiming toward the ship while active!
        if (
          player &&
          player.alive &&
          t.stunTimer <= 0 &&
          (t.state === 'waiting' ||
            t.state === 'bubbling' ||
            t.state === 'rising' ||
            t.state === 'telegraph' ||
            t.state === 'linger')
        ) {
          this._computeShipRingAnchor(player, t.orbitAngle, shipDist, desiredAnchorPos, desiredAnchorUp);
          const followLerp = Math.min(1, dt * 4.5);
          if (board) {
            t.position.x += (desiredAnchorPos.x - t.position.x) * followLerp;
            t.position.z += (desiredAnchorPos.z - t.position.z) * followLerp;
            t.up.set(0, 1, 0);
          } else {
            t.up.lerp(desiredAnchorUp, followLerp).normalize();
            t.position.copy(t.up).multiplyScalar(R);
          }
          // Smoothly rotate to aim directly toward the player ship
          const aim = worldTangentDirection(t.position, t.up, player.position, _tmpTan);
          if (aim && aim.lengthSq() > 1e-5) {
            t.forward.lerp(aim, Math.min(1, dt * 7.5));
            t.forward.addScaledVector(t.up, -t.forward.dot(t.up));
            if (t.forward.lengthSq() > 1e-5) t.forward.normalize();
          }
        }

        if (t.hitFlash > 0) {
          t.hitFlash = Math.max(0, t.hitFlash - dt);
          const f = t.hitFlash / 0.2;
          t.shellMat.emissive.setRGB(f * 0.85, f * 0.75, f * 0.35);
        } else if (t.state === 'telegraph') {
          const pulse = 0.5 + 0.5 * Math.sin(time * 18 + t.phase);
          t.shellMat.emissive.setRGB(pulse * 0.45, pulse * 0.42, pulse * 0.08);
        } else {
          t.shellMat.emissive.setHex(0x000000);
        }

        // Flipper swimming animation
        const flap = Math.sin(time * 5.2 + t.phase) * 0.28;
        if (t.flippers.length >= 4) {
          t.flippers[0].rotation.z = flap;
          t.flippers[1].rotation.z = -flap;
          t.flippers[2].rotation.z = -flap * 0.7;
          t.flippers[3].rotation.z = flap * 0.7;
        }

        if (t.stunTimer > 0) {
          t.stunTimer = Math.max(0, t.stunTimer - dt);
          t.stunVisual.visible = t.stunTimer > 0;
          t.stunVisual.rotation.y = time * 5.2;
        } else {
          t.stunVisual.visible = false;

          if (t.state === 'waiting') {
            t.stateTimer -= dt;
            if (t.stateTimer <= 0) {
              t.state = 'bubbling';
              t.mesh.visible = true;
              t.emerge.group.visible = true;
            }
          } else if (t.state === 'bubbling' || t.state === 'rising') {
            const st = stepSurfaceEmergence(t.emerge, dt, () => {
              sound.playSplash(0.6);
            });
            t.state = st === 'done' ? 'telegraph' : st;
            if (t.state === 'telegraph') {
              t.stateTimer = 0.65;
            }
          } else if (t.state === 'telegraph') {
            t.stateTimer -= dt;
            if (t.stateTimer <= 0) {
              this._launchBabiesFromShell(t);
              t.state = 'linger';
              t.stateTimer = lingerDur;
            }
          } else if (t.state === 'linger') {
            t.stateTimer -= dt;
            if (t.stateTimer <= 0) {
              t.state = 'diving';
              t.stateTimer = 0.65;
            }
          } else if (t.state === 'diving') {
            t.stateTimer -= dt;
            const u = 1 - Math.max(0, t.stateTimer / 0.65);
            t.diveDepth = -u * 5.5;
            t.bodyGroup.rotation.x = u * 0.65;
            if (t.stateTimer <= 0) {
              t.mesh.visible = false;
              if (t.cycle < t.maxCycles && player && player.alive) {
                t.cycle += 1;
                t.state = 'submerged';
                t.stateTimer = 1.45 + t.index * 0.22;
              } else {
                t.state = 'done';
              }
            }
          } else if (t.state === 'submerged') {
            t.stateTimer -= dt;
            if (t.stateTimer <= 0) {
              if (player && player.alive) {
                // Reappear at a fresh flank bearing around the player's current ship!
                const nextAngle = t.orbitAngle + (t.index % 2 === 0 ? 0.55 : -0.55);
                this._placeTurtleAroundShip(t, player, nextAngle);
                this._beginEmergence(t, 0);
              } else {
                t.state = 'done';
              }
            }
          }
        }

        // Sync Giant Turtle transform & any perched babies
        if (t.mesh.visible) {
          const emerging = t.state === 'bubbling' || t.state === 'rising';
          t.bodyGroup.visible = t.state !== 'bubbling';
          const bob = emerging || t.state === 'diving' ? 0 : Math.sin(time * 3.1 + t.phase) * 0.2;
          const bodyY = emerging ? t.emerge.depthOffset : t.state === 'diving' ? t.diveDepth : 0;
          t.bodyGroup.position.y = bodyY;

          setSurfaceQuaternion(t.up, t.forward, t.quat);
          if (board) {
            t.mesh.position.set(t.position.x, bob, t.position.z);
          } else {
            t.mesh.position.copy(t.up).multiplyScalar(R + bob);
          }
          t.mesh.quaternion.copy(t.quat);
          this._syncPerchedBabies(t, time, bob + bodyY);
          if (!firstVisibleTurtle) firstVisibleTurtle = t;
        }
      }

      // Update launched baby turtles (jumping arc -> fast forward skimming bullet ring!)
      for (const baby of t.babies) {
        if (baby.state !== 'jumping' && baby.state !== 'skimming') continue;
        anyActive = true;

        if (baby.stunTimer > 0) {
          baby.stunTimer = Math.max(0, baby.stunTimer - dt);
          baby.body.rotation.y += dt * 10;
          continue;
        }
        baby.body.rotation.y = 0;

        baby.age += dt;
        if (baby.age >= baby.maxAge) {
          baby.state = 'inactive';
          baby.mesh.visible = false;
          baby.wake.visible = false;
          continue;
        }

        let hopY = 0.14 * sc;
        let curSpd = babySpeed;
        baby.mesh.scale.setScalar(sc);
        baby.radius = 0.92 * sc;
        if (baby.state === 'jumping') {
          baby.jumpAge += dt;
          const u = Math.min(1, baby.jumpAge / baby.jumpDur);
          hopY = ((1 - u) * 1.92 + Math.sin(u * Math.PI) * 1.85) * sc;
          curSpd = babySpeed * (0.45 + 0.55 * u);
          baby.body.rotation.x = (u - 0.35) * 0.9;
          if (u >= 1) {
            baby.state = 'skimming';
            baby.body.rotation.x = 0;
            baby.wake.visible = true;
          }
        } else {
          hopY = (0.12 + Math.abs(Math.sin(time * 12 + baby.ringAngle)) * 0.16) * sc;
        }

        // Move straight forward across ocean surface
        if (board) {
          baby.position.x += baby.forward.x * curSpd * dt;
          baby.position.z += baby.forward.z * curSpd * dt;
          baby.position.y = 0;
          baby.up.set(0, 1, 0);
          const hitWall = Math.abs(baby.position.x) > B - 1.5 || Math.abs(baby.position.z) > B - 1.5;
          const hitBastion = Math.hypot(baby.position.x - (-B + 7.5), baby.position.z - (-B + 7.5)) < 14.5;
          if (hitWall || hitBastion) {
            baby.state = 'inactive';
            baby.mesh.visible = false;
            baby.wake.visible = false;
            continue;
          }
        } else {
          advanceWorldPose(baby.position, baby.up, baby.forward, curSpd * dt);
          let hitIsland = false;
          for (const isl of ISLANDS) {
            if (surfaceDistance(baby.up, isl.dir, R) < isl.radius + 0.8) {
              hitIsland = true;
              break;
            }
          }
          if (hitIsland) {
            baby.state = 'inactive';
            baby.mesh.visible = false;
            baby.wake.visible = false;
            continue;
          }
        }

        setSurfaceQuaternion(baby.up, baby.forward, baby.quat);
        if (board) {
          baby.mesh.position.set(baby.position.x, hopY, baby.position.z);
        } else {
          baby.mesh.position.copy(baby.up).multiplyScalar(R + hopY);
        }
        baby.mesh.quaternion.copy(baby.quat);

        // Ram collision against blue ships (player + allies)
        if (baby.state === 'skimming') {
          for (const s of ships) {
            if (!s.alive || s.team !== 'blue') continue;
            if (worldSurfaceDistance(baby.position, s.position) <= baby.radius + s.radius) {
              baby.state = 'inactive';
              baby.mesh.visible = false;
              baby.wake.visible = false;
              sound.playHit();
              combat.spawnMonsterSplash(baby.position, 2.8, false);
              const sunk = s.takeDamage(babyDamage);
              if (sunk) combat.notifyExternalShipSink(s, null);
              break;
            }
          }
        }
      }
    }

    if (firstVisibleTurtle) {
      this.centerPos.copy(firstVisibleTurtle.position);
      this.centerUp.copy(firstVisibleTurtle.up);
    }

    if (!anyActive) {
      this.alive = false;
    }
  }

  dispose() {
    for (const t of this.turtles) {
      disposeSurfaceEmergence(t.emerge);
      t.hpBar?.tex?.dispose();
      t.shellMat?.dispose();
      this.scene.remove(t.mesh);
      for (const baby of t.babies) {
        this.scene.remove(baby.mesh);
      }
    }
    this.turtles = [];
  }
}
