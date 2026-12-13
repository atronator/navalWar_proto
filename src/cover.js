import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
  setSurfaceQuaternion,
  arbitraryTangent,
  advanceWorldPose,
  deflectForwardFromNormal,
  rotateAroundUp,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { buildFireBrazier, animateBrazier } from './environment.js';
import { sound } from './audio.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _repel = new THREE.Vector3();

export const SHADOW_RAY_COUNT = 72;

function initPoseFromOption(posOrDir) {
  if (isBoardMode()) {
    const pos = new THREE.Vector3(posOrDir.x, 0, posOrDir.z);
    const up = new THREE.Vector3(0, 1, 0);
    const forward = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5);
    if (forward.lengthSq() < 1e-4) forward.set(0, 0, 1);
    else forward.normalize();
    return { pos, up, forward };
  }
  const up = posOrDir.clone().normalize();
  const pos = up.clone().multiplyScalar(getPlanetRadius());
  const forward = arbitraryTangent(up);
  return { pos, up, forward };
}

/**
 * Colossal Stone-Shelled Sea Turtle:
 * Indestructible moving cover; swims slowly & predictably across the arena.
 * Half carry 3 destructible amber/crystal shell-stones on their shell rim!
 */
class ColossalSeaTurtle {
  constructor(scene, posOrDir, withShellStones = true) {
    this.scene = scene;
    this.kind = 'turtle';
    const { pos, up, forward } = initPoseFromOption(posOrDir);
    this.position = pos;
    this.up = up;
    this.forward = forward;
    this.driftTurn = (Math.random() - 0.5) * 0.04;
    // Per-turtle variation on top of the live-tunable BASE_SHIP_STATS.turtleSpeed
    this.speedJitter = Math.random() * 0.4;
    this.radius = 4.6;
    this.phase = Math.random() * Math.PI * 2;
    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    this.shellStones = [];
    this.mesh = this._buildMesh(withShellStones);
    this.syncWorldScale(null);
    scene.add(this.mesh);
  }

  _buildMesh(withShellStones) {
    const g = new THREE.Group();

    const shellRockMat = toonMat(0x5e6963, { surface: 'stone' });
    const mossMat = toonMat(0x6c9669, { roughness: 0.95, bump: 0.8 });
    const skinMat = toonMat(0x47736e, { surface: 'skin' });
    const rimMat = toonMat(0x88877a, { surface: 'stone' });

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(4.15, 4.55, 1.35, 12), rimMat);
    rim.position.y = 0.55;
    rim.castShadow = true;
    rim.receiveShadow = true;
    addInkEdges(rim, 28);
    g.add(rim);

    const dome = new THREE.Mesh(new THREE.DodecahedronGeometry(3.85, 1), shellRockMat);
    dome.scale.set(1.04, 0.68, 1.12);
    dome.position.y = 1.45;
    dome.castShadow = true;
    dome.receiveShadow = true;
    addInkEdges(dome, 26);
    g.add(dome);

    const moss = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.9, 0.55, 9), mossMat);
    moss.position.set(0, 3.65, -0.15);
    addInkEdges(moss, 32);
    g.add(moss);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.95, 4.85);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.25, 1.95), skinMat);
    head.castShadow = true;
    addInkEdges(head);
    headGroup.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf5efe0 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1b2726 });
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 6), eyeMat);
      eye.position.set(sx * 0.78, 0.2, 0.55);
      headGroup.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), pupilMat);
      pupil.position.set(sx * 0.86, 0.2, 0.64);
      headGroup.add(pupil);
    }
    this.headGroup = headGroup;
    g.add(headGroup);

    this.flippers = [];
    const flipperSpecs = [
      { x: 4.1, z: 2.3, sx: 1, front: true },
      { x: -4.1, z: 2.3, sx: -1, front: true },
      { x: 3.5, z: -2.7, sx: 1, front: false },
      { x: -3.5, z: -2.7, sx: -1, front: false },
    ];
    for (const f of flipperSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(f.x * 0.85, 0.45, f.z);
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(f.front ? 2.4 : 1.7, 0.32, f.front ? 1.15 : 0.9),
        skinMat
      );
      fin.position.set(f.sx * (f.front ? 1.0 : 0.7), 0, -0.2);
      fin.rotation.y = -f.sx * 0.35;
      addInkEdges(fin);
      pivot.add(fin);
      g.add(pivot);
      this.flippers.push({ pivot, sx: f.sx, front: f.front });
    }

    const ringGeo = new THREE.RingGeometry(4.65, 5.15, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xeaf8ff,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.y = 0.18;
    g.add(ring);

    if (withShellStones) {
      const stoneCount = 3;
      for (let i = 0; i < stoneCount; i++) {
        const angle = (i / stoneCount) * Math.PI * 2 + 0.55;
        const localX = Math.sin(angle) * 3.85;
        const localZ = Math.cos(angle) * 3.85;
        const stoneMat = toonMat(0xc9824b, { surface: 'stone' });
        const crystalMat = toonMat(0xfacc15, { surface: 'gem', emissive: 0x6b4a00 });

        const sg = new THREE.Group();
        sg.position.set(localX, 1.55, localZ);

        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.25, 0), stoneMat);
        rock.castShadow = true;
        addInkEdges(rock, 25);
        sg.add(rock);

        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), crystalMat);
        gem.position.set(0, 1.05, 0);
        addInkEdges(gem, 20);
        sg.add(gem);

        g.add(sg);
        this.shellStones.push({
          group: sg,
          mat: stoneMat,
          localX,
          localZ,
          radius: 1.55,
          alive: true,
          crumbleTimer: -1,
        });
      }
    }

    return g;
  }

  getStoneWorldPos(stone, out = new THREE.Vector3()) {
    const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
    if (isBoardMode()) {
      return out
        .copy(this.position)
        .addScaledVector(port, stone.localX)
        .addScaledVector(this.forward, stone.localZ);
    }
    const R = getPlanetRadius();
    return out
      .copy(this.up)
      .addScaledVector(port, stone.localX / R)
      .addScaledVector(this.forward, stone.localZ / R)
      .normalize()
      .multiplyScalar(R);
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      if (ratio) {
        this.position.x *= ratio;
        this.position.z *= ratio;
      }
      this.up.set(0, 1, 0);
    } else {
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.surfaceQuat);
  }

  update(dt, time, itemManager, combat, pillars) {
    let turn = this.driftTurn;

    if (isBoardMode()) {
      const B = getBoardHalfSize();
      const bastionPos = new THREE.Vector3(-B + 7.5, 0, -B + 7.5);
      const dBastion = worldSurfaceDistance(this.position, bastionPos);
      if (dBastion < 22) {
        const away = worldTangentDirection(bastionPos, this.up, this.position, _repel);
        if (away) {
          const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
          turn += Math.atan2(away.dot(port), away.dot(this.forward)) * 1.4;
        }
      }
      for (const pl of pillars) {
        const dP = worldSurfaceDistance(this.position, pl.position);
        if (dP < this.radius + pl.radius + 5) {
          const away = worldTangentDirection(pl.position, this.up, this.position, _repel);
          if (away) {
            const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
            turn += Math.atan2(away.dot(port), away.dot(this.forward)) * 1.6;
          }
        }
      }
    } else {
      const R = getPlanetRadius();
      for (const isl of ISLANDS) {
        const islPos = isl.dir.clone().multiplyScalar(R);
        const d = worldSurfaceDistance(this.position, islPos);
        if (d < isl.radius + this.radius + 12) {
          const away = worldTangentDirection(islPos, this.up, this.position, _repel);
          if (away) {
            const port = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
            turn += Math.atan2(away.dot(port), away.dot(this.forward));
          }
        }
      }
    }

    rotateAroundUp(this.forward, this.up, turn * dt);
    const baseSpeed = BASE_SHIP_STATS.turtleSpeed;
    const speed = baseSpeed > 0 ? baseSpeed + this.speedJitter : 0;
    advanceWorldPose(this.position, this.up, this.forward, speed * dt, 7.5, true);

    for (const f of this.flippers) {
      const stroke = Math.sin(time * 1.8 + this.phase + (f.front ? 0 : 1.4));
      f.pivot.rotation.y = f.sx * stroke * 0.32;
      f.pivot.rotation.z = f.sx * Math.cos(time * 1.8 + this.phase) * 0.12;
    }
    this.headGroup.position.y = 0.95 + Math.sin(time * 1.5 + this.phase) * 0.12;

    const bob = Math.sin(time * 1.6 + this.phase) * 0.14;
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    this.mesh.position.copy(this.position).addScaledVector(this.up, bob);
    this.mesh.quaternion.copy(this.surfaceQuat);

    for (const st of this.shellStones) {
      if (!st.alive || st.crumbleTimer < 0) continue;
      st.crumbleTimer -= dt;
      st.mat.emissive.setRGB(0.85, 0.55, 0.15);
      st.group.scale.setScalar(Math.max(0.2, st.crumbleTimer / 0.45));
      if (st.crumbleTimer <= 0) {
        st.alive = false;
        this.mesh.remove(st.group);
        const dropPos = this.getStoneWorldPos(st);
        combat.spawnMonsterSplash(dropPos, 3.4, false);
        itemManager.spawnAtPoint(dropPos);
      }
    }
  }

  dispose() {
    this.scene.remove(this.mesh);
  }
}

/**
 * Drifting or Fixed Iceberg (1-Blast Soft Cover -> shatters into Power-Up Buoy!)
 */
class IcebergObstacle {
  constructor(scene, posOrDir, moving = true) {
    this.scene = scene;
    this.kind = 'iceberg';
    this.moving = moving;
    const { pos, up, forward } = initPoseFromOption(posOrDir);
    this.position = pos;
    this.up = up;
    this.forward = forward;
    this.speed = moving ? 1.55 + Math.random() * 0.4 : 0;
    this.radius = 3.8;
    this.alive = true;
    this.crumbleTimer = -1;
    this.phase = Math.random() * Math.PI * 2;
    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    this.mesh = this._buildMesh();
    this.syncWorldScale(null);
    scene.add(this.mesh);
  }

  _buildMesh() {
    const g = new THREE.Group();
    this.iceMat = toonMat(0xdcf6ff, { surface: 'ice', emissive: 0x0d2a3a });
    this.deepIceMat = toonMat(0x88d4ec, { surface: 'ice', emissive: 0x0a2c40 });

    const shelf = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.85, 1.5, 8), this.deepIceMat);
    shelf.position.y = 0.45;
    shelf.castShadow = true;
    addInkEdges(shelf, 24);
    g.add(shelf);

    const peak1 = new THREE.Mesh(new THREE.ConeGeometry(2.65, 5.4, 6), this.iceMat);
    peak1.position.set(-0.35, 3.1, 0.2);
    peak1.rotation.y = 0.4;
    peak1.castShadow = true;
    addInkEdges(peak1, 20);
    g.add(peak1);

    const peak2 = new THREE.Mesh(new THREE.ConeGeometry(1.95, 3.8, 5), this.deepIceMat);
    peak2.position.set(1.25, 2.3, -0.65);
    peak2.rotation.z = -0.14;
    peak2.castShadow = true;
    addInkEdges(peak2, 20);
    g.add(peak2);

    const ringGeo = new THREE.RingGeometry(3.85, 4.3, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf4fdff,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.y = 0.16;
    g.add(ring);

    return g;
  }

  triggerHit() {
    if (!this.alive || this.crumbleTimer >= 0) return;
    this.crumbleTimer = 0.45;
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      if (ratio) {
        this.position.x *= ratio;
        this.position.z *= ratio;
      }
      this.up.set(0, 1, 0);
    } else {
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.surfaceQuat);
  }

  update(dt, time, itemManager, combat) {
    if (!this.alive) return;

    if (this.moving && this.crumbleTimer < 0) {
      if (isBoardMode()) {
        const B = getBoardHalfSize();
        const bastionPos = new THREE.Vector3(-B + 7.5, 0, -B + 7.5);
        if (worldSurfaceDistance(this.position, bastionPos) < 20) {
          const away = worldTangentDirection(bastionPos, this.up, this.position, _repel);
          if (away) this.forward.lerp(away, dt * 2.5).normalize();
        }
      }
      advanceWorldPose(this.position, this.up, this.forward, this.speed * dt, 6.5, true);
    }

    const bob = Math.sin(time * 1.9 + this.phase) * 0.15;
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    if (this.crumbleTimer >= 0) {
      this.crumbleTimer -= dt;
      this.iceMat.emissive.setRGB(0.55, 0.85, 1.0);
      const sink = (1 - Math.max(0, this.crumbleTimer / 0.45)) * 2.4;
      this.mesh.position.copy(this.position).addScaledVector(this.up, -sink);
      if (this.crumbleTimer <= 0) {
        this.alive = false;
        sound.playSink();
        combat.spawnMonsterSplash(this.position, 6.2, false);
        itemManager.spawnAtPoint(this.position);
      }
    } else {
      this.mesh.position.copy(this.position).addScaledVector(this.up, bob);
    }
    this.mesh.quaternion.copy(this.surfaceQuat);
  }

  dispose() {
    this.scene.remove(this.mesh);
  }
}

/**
 * Fixed Indestructible Stone Brazier Pillar (inspired by glowing towers in isometric reference!)
 */
class SeaStackPillar {
  constructor(scene, posOrDir) {
    this.scene = scene;
    this.kind = 'pillar';
    const { pos, up } = initPoseFromOption(posOrDir);
    this.position = pos;
    this.up = up;
    this.radius = 3.6;

    this.brazier = null;
    this.mesh = this._buildMesh();
    this.syncWorldScale(null);
    scene.add(this.mesh);
  }

  _buildMesh() {
    const g = new THREE.Group();
    const darkStone = toonMat(0x4a5254, { surface: 'stone' });
    const midStone = toonMat(0x6c726f, { surface: 'stone' });
    const trimStone = toonMat(0x9a9383, { surface: 'stone' });

  // Tapered cobblestone bastion pedestal + glowing fire brazier on top
    const col1 = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 3.65, 4.3, 8), midStone);
    col1.position.y = 2.0;
    col1.castShadow = true;
    col1.receiveShadow = true;
    addInkEdges(col1, 24);
    g.add(col1);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.45, 0.65, 8), trimStone);
    rim.position.y = 4.35;
    rim.castShadow = true;
    addInkEdges(rim, 24);
    g.add(rim);

    const col2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), darkStone);
    col2.position.set(1.75, 0.9, 1.35);
    addInkEdges(col2, 24);
    g.add(col2);

    this.brazier = buildFireBrazier(1.22);
    this.brazier.group.position.y = 4.65;
    g.add(this.brazier.group);

    const ringGeo = new THREE.RingGeometry(3.65, 4.1, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xeaf8ff,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.y = 0.16;
    g.add(ring);

    return g;
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      if (ratio) {
        this.position.x *= ratio;
        this.position.z *= ratio;
      }
      this.up.set(0, 1, 0);
      this.mesh.position.set(this.position.x, -0.3, this.position.z);
      this.mesh.quaternion.identity();
    } else {
      const R = getPlanetRadius();
      this.position.copy(this.up).multiplyScalar(R);
      this.mesh.position.copy(this.up).multiplyScalar(R - 0.5);
      this.mesh.quaternion.setFromUnitVectors(UP_Y, this.up);
    }
  }

  update(time) {
    if (this.brazier) {
      const flk = 0.92 + Math.sin(time * 13.5 + this.position.x) * 0.12;
      animateBrazier(this.brazier, flk);
    }
  }

  dispose() {
    this.scene.remove(this.mesh);
  }
}

export class CoverManager {
  constructor(scene, itemManager) {
    this.scene = scene;
    this.itemManager = itemManager;
    this.active = false;
    this.lastBoardHalf = getBoardHalfSize();

    this.turtles = [];
    this.icebergs = [];
    this.pillars = [];
    this.respawnTimer = 8.0;
    this.getShips = null;
  }

  setShipsGetter(fn) {
    this.getShips = fn;
  }

  populateBomberArena(findSafeSpawnPoint, playerPos) {
    this.clear();
    this.active = true;
    this.lastBoardHalf = getBoardHalfSize();

    if (isBoardMode()) {
      const B = getBoardHalfSize();
      const s = B / 54;
      // 4 Tactical Bomberman Stone Brazier Pillars arranged across the isometric arena!
      const pillarCoords = [
        new THREE.Vector3(-16 * s, 0, -14 * s),
        new THREE.Vector3(18 * s, 0, -18 * s),
        new THREE.Vector3(-18 * s, 0, 18 * s),
        new THREE.Vector3(18 * s, 0, 18 * s),
      ];
      for (const pc of pillarCoords) {
        this.pillars.push(new SeaStackPillar(this.scene, pc));
      }

      this.setTurtleCount(BASE_SHIP_STATS.turtleCount, findSafeSpawnPoint, playerPos);
      this.setIcebergCount(BASE_SHIP_STATS.icebergCount, findSafeSpawnPoint, playerPos);
      return;
    }

    // Fallback if ever used on sphere
    this.turtles.push(new ColossalSeaTurtle(this.scene, findSafeSpawnPoint(playerPos, 15, 24), true));
    this.icebergs.push(new IcebergObstacle(this.scene, findSafeSpawnPoint(playerPos, 14, 22), false));
    for (let i = 0; i < 4; i++) {
      this.turtles.push(new ColossalSeaTurtle(this.scene, findSafeSpawnPoint(playerPos, 26, 95), i % 2 === 0));
      this.icebergs.push(new IcebergObstacle(this.scene, findSafeSpawnPoint(playerPos, 22, 95), i % 2 === 0));
      this.pillars.push(new SeaStackPillar(this.scene, findSafeSpawnPoint(playerPos, 25, 90)));
    }
  }

  // Grows or shrinks the turtle herd; half of the newcomers carry destructible shell-stones
  setTurtleCount(target, findSafeSpawnPoint, playerPos) {
    const count = Math.max(0, Math.round(target));
    while (this.turtles.length > count) {
      this.turtles.pop().dispose();
    }
    while (this.turtles.length < count) {
      const pt = findSafeSpawnPoint(playerPos, 15, 48);
      this.turtles.push(new ColossalSeaTurtle(this.scene, pt, this.turtles.length % 2 === 0));
    }
  }

  // Grows or shrinks the iceberg count live
  setIcebergCount(target, findSafeSpawnPoint, playerPos) {
    const count = Math.max(0, Math.round(target));
    while (this.icebergs.length > count) {
      this.icebergs.pop().dispose();
    }
    while (this.icebergs.length < count) {
      const pt = findSafeSpawnPoint(playerPos, 13, 48);
      this.icebergs.push(new IcebergObstacle(this.scene, pt, this.icebergs.length % 2 === 0));
    }
  }

  syncToPlanetRadius() {
    const curB = getBoardHalfSize();
    const ratio = this.lastBoardHalf > 1 ? curB / this.lastBoardHalf : 1;
    this.lastBoardHalf = curB;
    for (const t of this.turtles) t.syncWorldScale(ratio);
    for (const ice of this.icebergs) ice.syncWorldScale(ratio);
    for (const p of this.pillars) p.syncWorldScale(ratio);
  }

  resolveShipCollisions(ships, dt = 0.016) {
    if (!this.active) return;

    const pushOut = (ship, obsPos, obsRadius) => {
      const minDist = obsRadius + ship.radius + 0.6;
      const dist = worldSurfaceDistance(ship.position, obsPos);
      if (dist < minDist && dist > 0.01) {
        const away = worldTangentDirection(obsPos, ship.up, ship.position, _repel);
        if (away) {
          if (isBoardMode()) {
            ship.position.x = obsPos.x + away.x * minDist;
            ship.position.z = obsPos.z + away.z * minDist;
          } else {
            const R = getPlanetRadius();
            const theta = minDist / R;
            const obsDir = obsPos.clone().normalize();
            ship.up
              .copy(obsDir)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(away, Math.sin(theta))
              .normalize();
            ship.position.copy(ship.up).multiplyScalar(R);
          }
          deflectForwardFromNormal(
            ship.forward,
            ship.up,
            away,
            ship.turnInput,
            dt,
            ship.getTurnRate() * 1.5
          );
          setSurfaceQuaternion(ship.up, ship.forward, ship.surfaceQuat);
          ship.mesh.position.x = ship.position.x;
          ship.mesh.position.z = ship.position.z;
          ship.mesh.quaternion.copy(ship.surfaceQuat);
          if (ship.aimGuides) {
            ship.aimGuides.position.copy(ship.position);
            ship.aimGuides.quaternion.copy(ship.surfaceQuat);
          }
        }
      }
    };

    for (const ship of ships) {
      if (!ship.alive) continue;
      for (const t of this.turtles) pushOut(ship, t.position, t.radius);
      for (const ice of this.icebergs) {
        if (ice.alive) pushOut(ship, ice.position, ice.radius);
      }
      for (const p of this.pillars) pushOut(ship, p.position, p.radius);
      if (this.itemManager) {
        for (const it of this.itemManager.items) {
          if (it.wrapped) pushOut(ship, it.pos, it.shellRadius);
        }
      }
    }
  }

  computeBlastShadow(centerPos, maxRadius, triggerDestructibles = false) {
    const board = isBoardMode();
    const centerDir = board ? UP_Y : centerPos.clone().normalize();
    if (board) {
      _t1.set(1, 0, 0);
      _t2.set(0, 0, 1);
    } else {
      arbitraryTangent(centerDir, _t1);
      _t2.crossVectors(centerDir, _t1).normalize();
    }

    const blockers = [];

    const addBlocker = (obsPos, r, onHit = null) => {
      const d = worldSurfaceDistance(centerPos, obsPos);
      if (d >= maxRadius + r + 1) return;
      if (board) {
        blockers.push({
          ox: obsPos.x - centerPos.x,
          oz: obsPos.z - centerPos.z,
          r,
          onHit,
        });
      } else {
        const tan = worldTangentDirection(centerPos, centerDir, obsPos, _tan);
        if (tan) {
          blockers.push({ ox: tan.dot(_t1) * d, oz: tan.dot(_t2) * d, r, onHit });
        }
      }
    };

    if (board) {
      const B = getBoardHalfSize();
      addBlocker(new THREE.Vector3(-B + 7.5, 0, -B + 7.5), 13.5, null);
    } else {
      const R = getPlanetRadius();
      for (const isl of ISLANDS) {
        addBlocker(isl.dir.clone().multiplyScalar(R), isl.radius, null);
      }
    }

    if (this.active) {
      const stonePos = new THREE.Vector3();
      for (const t of this.turtles) {
        addBlocker(t.position, t.radius, null);
        for (const st of t.shellStones) {
          if (!st.alive) continue;
          t.getStoneWorldPos(st, stonePos);
          addBlocker(stonePos, st.radius, () => {
            if (st.crumbleTimer < 0) st.crumbleTimer = 0.45;
          });
        }
      }

      for (const ice of this.icebergs) {
        if (!ice.alive) continue;
        addBlocker(ice.position, ice.radius, () => ice.triggerHit());
      }

      for (const p of this.pillars) {
        addBlocker(p.position, p.radius, null);
      }

      if (this.itemManager) {
        for (const it of this.itemManager.items) {
          if (it.wrapped) {
            addBlocker(it.pos, it.shellRadius, () => this.itemManager.crackShell(it));
          }
        }
      }

      // Hockey-stop drift splash shields block volcanic bomb flames from that direction!
      if (this.getShips) {
        const ships = this.getShips();
        for (const ship of ships) {
          if (!ship.splashShields || ship.splashShields.length === 0) continue;
          for (const sp of ship.splashShields) {
            if (sp.age < sp.maxAge * 0.92) {
              addBlocker(sp.position, sp.radius, null);
            }
          }
        }
      }
    }

    const reaches = new Float32Array(SHADOW_RAY_COUNT);
    const hitSet = new Set();
    const B = board ? getBoardHalfSize() : 9999;

    for (let i = 0; i < SHADOW_RAY_COUNT; i++) {
      const a = (i / SHADOW_RAY_COUNT) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      let reach = maxRadius;

      // Clip cleanly at the square diorama board edges too!
      if (board) {
        if (dx > 1e-4) reach = Math.min(reach, (B - centerPos.x) / dx);
        else if (dx < -1e-4) reach = Math.min(reach, (-B - centerPos.x) / dx);
        if (dz > 1e-4) reach = Math.min(reach, (B - centerPos.z) / dz);
        else if (dz < -1e-4) reach = Math.min(reach, (-B - centerPos.z) / dz);
        reach = Math.max(0.4, reach);
      }

      let closestBlocker = null;
      for (const b of blockers) {
        const proj = b.ox * dx + b.oz * dz;
        if (proj <= 0) continue;
        const distSq = b.ox * b.ox + b.oz * b.oz;
        const perpSq = distSq - proj * proj;
        const rSq = b.r * b.r;
        if (perpSq < rSq) {
          const hitDist = Math.max(0.5, proj - Math.sqrt(rSq - perpSq));
          if (hitDist < reach) {
            reach = hitDist;
            closestBlocker = b;
          }
        }
      }

      reaches[i] = reach;
      if (triggerDestructibles && closestBlocker && closestBlocker.onHit) {
        hitSet.add(closestBlocker);
      }
    }

    if (triggerDestructibles) {
      for (const b of hitSet) b.onHit();
    }

    return { reaches, t1: _t1.clone(), t2: _t2.clone(), maxRadius };
  }

  testPointInBlast(centerPos, shadowData, targetPos, entityRadius = 0) {
    const dist = worldSurfaceDistance(centerPos, targetPos);
    if (dist > shadowData.maxRadius + entityRadius) {
      return { hit: false, blockedByCover: false, dist };
    }
    if (dist < 0.8) {
      return { hit: true, blockedByCover: false, dist };
    }

    let lx = 0;
    let lz = 0;
    if (isBoardMode()) {
      lx = targetPos.x - centerPos.x;
      lz = targetPos.z - centerPos.z;
    } else {
      const centerDir = centerPos.clone().normalize();
      const tan = worldTangentDirection(centerPos, centerDir, targetPos, _tan);
      if (!tan) return { hit: true, blockedByCover: false, dist };
      lx = tan.dot(shadowData.t1);
      lz = tan.dot(shadowData.t2);
    }

    let angle = Math.atan2(lz, lx);
    if (angle < 0) angle += Math.PI * 2;

    const exactIdx = (angle / (Math.PI * 2)) * SHADOW_RAY_COUNT;
    const i0 = Math.floor(exactIdx) % SHADOW_RAY_COUNT;
    const i1 = (i0 + 1) % SHADOW_RAY_COUNT;
    const frac = exactIdx - Math.floor(exactIdx);
    const allowedReach = shadowData.reaches[i0] * (1 - frac) + shadowData.reaches[i1] * frac;

    if (dist - entityRadius * 0.45 <= allowedReach) {
      return { hit: true, blockedByCover: false, dist };
    }
    return { hit: false, blockedByCover: true, dist };
  }

  updateBlastWebGeometries(centerPos, shadowData, fanGeo, webLineGeo, lift = 0.25, showGrid = true) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const rSurf = R + lift;
    const centerDir = board ? UP_Y : centerPos.clone().normalize();
    const { reaches, t1, t2, maxRadius } = shadowData;

    const surfacePoint = (angle, dist, out) => {
      if (board) {
        return out.set(
          centerPos.x + Math.cos(angle) * dist,
          lift,
          centerPos.z + Math.sin(angle) * dist
        );
      }
      if (dist < 1e-4) {
        return out.copy(centerDir).multiplyScalar(rSurf);
      }
      const theta = dist / R;
      return out
        .copy(centerDir)
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(t1, Math.cos(angle) * Math.sin(theta))
        .addScaledVector(t2, Math.sin(angle) * Math.sin(theta))
        .normalize()
        .multiplyScalar(rSurf);
    };

    const fanArr = fanGeo.attributes.position.array;
    const uvAttr = fanGeo.attributes.uv || null;
    const uvArr = uvAttr ? uvAttr.array : null;
    const centerPt = surfacePoint(0, 0, new THREE.Vector3());
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();

    for (let i = 0; i < SHADOW_RAY_COUNT; i++) {
      const next = (i + 1) % SHADOW_RAY_COUNT;
      const a0 = (i / SHADOW_RAY_COUNT) * Math.PI * 2;
      const a1 = (next / SHADOW_RAY_COUNT) * Math.PI * 2;
      surfacePoint(a0, reaches[i], pA);
      surfacePoint(a1, reaches[next], pB);

      const base = i * 9;
      fanArr[base] = centerPt.x;
      fanArr[base + 1] = centerPt.y;
      fanArr[base + 2] = centerPt.z;
      fanArr[base + 3] = pA.x;
      fanArr[base + 4] = pA.y;
      fanArr[base + 5] = pA.z;
      fanArr[base + 6] = pB.x;
      fanArr[base + 7] = pB.y;
      fanArr[base + 8] = pB.z;

      if (uvArr) {
        const uvBase = i * 6;
        uvArr[uvBase] = 0;
        uvArr[uvBase + 1] = 0;
        uvArr[uvBase + 2] = Math.cos(a0) * reaches[i];
        uvArr[uvBase + 3] = Math.sin(a0) * reaches[i];
        uvArr[uvBase + 4] = Math.cos(a1) * reaches[next];
        uvArr[uvBase + 5] = Math.sin(a1) * reaches[next];
      }
    }
    fanGeo.attributes.position.needsUpdate = true;
    if (uvAttr) uvAttr.needsUpdate = true;

    if (!webLineGeo) return;

    const lineArr = webLineGeo.attributes.position.array;
    let cursor = 0;
    const ringFracs = [0.28, 0.52, 0.76, 1.0];

    for (const rf of ringFracs) {
      const targetR = maxRadius * rf;
      for (let i = 0; i < SHADOW_RAY_COUNT; i++) {
        const next = (i + 1) % SHADOW_RAY_COUNT;
        const r0 = rf === 1.0 ? reaches[i] : Math.min(targetR, reaches[i]);
        const r1 = rf === 1.0 ? reaches[next] : Math.min(targetR, reaches[next]);
        if (
          (!showGrid && rf < 1.0) ||
          (rf < 1.0 && (reaches[i] < targetR * 0.92 || reaches[next] < targetR * 0.92))
        ) {
          lineArr[cursor++] = 0;
          lineArr[cursor++] = 0;
          lineArr[cursor++] = 0;
          lineArr[cursor++] = 0;
          lineArr[cursor++] = 0;
          lineArr[cursor++] = 0;
          continue;
        }
        const a0 = (i / SHADOW_RAY_COUNT) * Math.PI * 2;
        const a1 = (next / SHADOW_RAY_COUNT) * Math.PI * 2;
        surfacePoint(a0, r0, pA);
        surfacePoint(a1, r1, pB);
        lineArr[cursor++] = pA.x;
        lineArr[cursor++] = pA.y;
        lineArr[cursor++] = pA.z;
        lineArr[cursor++] = pB.x;
        lineArr[cursor++] = pB.y;
        lineArr[cursor++] = pB.z;
      }
    }

    const spokeStep = SHADOW_RAY_COUNT / 18;
    for (let s = 0; s < 18; s++) {
      if (!showGrid) {
        lineArr[cursor++] = 0;
        lineArr[cursor++] = 0;
        lineArr[cursor++] = 0;
        lineArr[cursor++] = 0;
        lineArr[cursor++] = 0;
        lineArr[cursor++] = 0;
        continue;
      }
      const idx = Math.floor(s * spokeStep) % SHADOW_RAY_COUNT;
      const a = (idx / SHADOW_RAY_COUNT) * Math.PI * 2;
      surfacePoint(a, reaches[idx], pA);
      lineArr[cursor++] = centerPt.x;
      lineArr[cursor++] = centerPt.y;
      lineArr[cursor++] = centerPt.z;
      lineArr[cursor++] = pA.x;
      lineArr[cursor++] = pA.y;
      lineArr[cursor++] = pA.z;
    }
    webLineGeo.attributes.position.needsUpdate = true;
  }

  update(dt, time, combat, findSafeSpawnPoint, playerPos) {
    if (!this.active) return;

    for (const p of this.pillars) {
      p.update(time);
    }

    for (const t of this.turtles) {
      t.update(dt, time, this.itemManager, combat, this.pillars);
    }

    for (let i = this.icebergs.length - 1; i >= 0; i--) {
      const ice = this.icebergs[i];
      if (!ice.alive) {
        ice.dispose();
        this.icebergs.splice(i, 1);
      } else {
        ice.update(dt, time, this.itemManager, combat);
      }
    }

    this.respawnTimer -= dt;
    if (this.respawnTimer <= 0) {
      this.respawnTimer = 10.0;
      const targetIce = Math.max(0, Math.round(BASE_SHIP_STATS.icebergCount ?? 7));
      if (this.icebergs.length < targetIce && findSafeSpawnPoint && playerPos) {
        const pt = findSafeSpawnPoint(playerPos, 24, 48);
        this.icebergs.push(new IcebergObstacle(this.scene, pt, Math.random() < 0.55));
      }
    }
  }

  clear() {
    this.active = false;
    for (const t of this.turtles) t.dispose();
    for (const ice of this.icebergs) ice.dispose();
    for (const p of this.pillars) p.dispose();
    this.turtles = [];
    this.icebergs = [];
    this.pillars = [];
  }
}
