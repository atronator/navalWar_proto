import * as THREE from 'three';
import { BASE_SHIP_STATS } from './config.js';
import { sound } from './audio.js';
import { getSoftGlowTexture } from './environment.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  arbitraryTangent,
} from './planet.js';
import { SHADOW_RAY_COUNT } from './cover.js';
import { toonMat, addInkEdges } from './toon.js';

const BALL_GEO = new THREE.SphereGeometry(0.4, 8, 8);
const BOMBER_BALL_GEO = new THREE.SphereGeometry(0.62, 10, 10);
const BALL_MAT = new THREE.MeshBasicMaterial({ color: 0xf7cf76 });
const BOMBER_BALL_MAT = new THREE.MeshBasicMaterial({ color: 0xfef08a });
const GLOW_GEO = new THREE.SphereGeometry(0.66, 8, 8);
const GLOW_MAT = new THREE.MeshBasicMaterial({
  color: 0xd96846,
  transparent: true,
  opacity: 0.52,
  depthWrite: false,
});

const KEG_GEO = new THREE.CylinderGeometry(0.62, 0.68, 1.15, 9);
const KEG_BAND_GEO = new THREE.CylinderGeometry(0.71, 0.71, 0.24, 9);

const PARTICLE_GEO = new THREE.DodecahedronGeometry(0.46, 0);
const RING_GEO = new THREE.RingGeometry(0.72, 1.0, 28);
RING_GEO.rotateX(-Math.PI / 2);
const LANDING_OUTER_GEO = new THREE.RingGeometry(0.86, 1.0, 28);
LANDING_OUTER_GEO.rotateX(-Math.PI / 2);
const LANDING_FILL_GEO = new THREE.CircleGeometry(1.0, 24);
LANDING_FILL_GEO.rotateX(-Math.PI / 2);
const LANDING_DOT_GEO = new THREE.CircleGeometry(0.35, 12);
LANDING_DOT_GEO.rotateX(-Math.PI / 2);

const UP_Y = new THREE.Vector3(0, 1, 0);

function createBlastWebVisual(scene, isPlayerShot) {
  const color = isPlayerShot ? 0xfacc15 : 0xff6b4a;
  const lineColor = isPlayerShot ? 0xfef08a : 0xff9e7d;

  const fanGeo = new THREE.BufferGeometry();
  fanGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(SHADOW_RAY_COUNT * 9), 3)
  );
  const fanMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isPlayerShot ? 0.22 : 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fanMesh = new THREE.Mesh(fanGeo, fanMat);
  fanMesh.frustumCulled = false;

  // 4 concentric rings * SHADOW_RAY_COUNT segments + 18 radial spokes
  const totalSegments = 4 * SHADOW_RAY_COUNT + 18;
  const webLineGeo = new THREE.BufferGeometry();
  webLineGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(totalSegments * 6), 3)
  );
  const webLineMat = new THREE.LineBasicMaterial({
    color: lineColor,
    transparent: true,
    opacity: 0.9,
  });
  const webLines = new THREE.LineSegments(webLineGeo, webLineMat);
  webLines.frustumCulled = false;

  const group = new THREE.Group();
  group.add(fanMesh);
  group.add(webLines);
  scene.add(group);

  return { group, fanGeo, fanMat, webLineGeo, webLineMat };
}

function disposeBlastWebVisual(scene, web) {
  if (!web) return;
  scene.remove(web.group);
  web.fanGeo.dispose();
  web.fanMat.dispose();
  web.webLineGeo.dispose();
  web.webLineMat.dispose();
}

export class CombatSystem {
  constructor(scene, onShipSunk, onShake, onCoverSaved = null) {
    this.scene = scene;
    this.onShipSunk = onShipSunk;
    this.onShake = onShake;
    this.onCoverSaved = onCoverSaved;
    this.coverManager = null;

    this.projectiles = [];
    this.pendingShots = [];
    this.floatingBombs = []; // Used when Debug Bomb Fuse > 0s
    this.blastFlashes = []; // Brief bright yellow shockwave flashes matching shadow polygon
    this.particles = [];
    this.rings = [];
  }

  setCoverManager(cm) {
    this.coverManager = cm;
  }

  getActiveDangerZones() {
    const zones = [];
    for (const p of this.projectiles) {
      if (p.isBomber) zones.push({ pos: p.landPos, dir: p.landDir, radius: p.blastRadius });
    }
    for (const b of this.floatingBombs) {
      zones.push({ pos: b.pos, dir: b.dir, radius: b.blastRadius });
    }
    return zones;
  }

  fireBroadside(ship, side, powerRatio = 1.0) {
    if (!ship.canFire(side)) return false;
    ship.triggerCooldown(side);

    const count = ship.getCannonCount();
    const span = Math.min(4.2, 1.4 + count * 0.45);

    for (let i = 0; i < count; i++) {
      const localZ = count === 1 ? 0 : -span * 0.5 + (i / (count - 1)) * span;
      const delay = i * 0.045;
      this.pendingShots.push({
        ship,
        side,
        localZ,
        spreadIndex: i - (count - 1) * 0.5,
        count,
        powerRatio,
        delay,
      });
    }

    if (ship.isPlayer) {
      const sounds = Math.min(count, 4);
      for (let i = 0; i < sounds; i++) {
        sound.playCannon(0.26, i * 0.055);
      }
      this.onShake?.(0.22);
    } else {
      sound.playCannon(0.08, 0);
    }
    return true;
  }

  _spawnCannonball(shot) {
    const { ship, side, localZ, spreadIndex, powerRatio = 1.0 } = shot;
    if (!ship.alive) return;

    const board = isBoardMode();
    const R = getPlanetRadius();
    const isBomber = Boolean(ship.bomberMode);
    const up = ship.up.clone();
    const fwd = ship.getForwardDir();
    const broadDir = side === 'port' ? ship.getPortDir() : ship.getStarboardDir();

    const fanAngle = spreadIndex * (isBomber ? 0.08 : 0.045) + (Math.random() - 0.5) * 0.04;
    const hSpeed = ship.getBallSpeed();
    const baseTargetRange = ship.getAimRange(powerRatio);
    const arcDist =
      baseTargetRange * (isBomber ? 0.98 + Math.random() * 0.04 : 0.94 + Math.random() * 0.12);
    const flightTime = Math.max(0.45, arcDist / hSpeed);
    const peakHeight = Math.min(19, (isBomber ? 4.5 : 3.2) + arcDist * 0.16);
    const h0 = 1.15;

    let startDir;
    let launchTan;
    let totalAngle = 0;
    let startPosXZ;
    let originPos;
    let landDir;
    let landPos;

    if (board) {
      startDir = UP_Y.clone();
      landDir = UP_Y.clone();
      startPosXZ = new THREE.Vector3(
        ship.position.x + fwd.x * localZ + broadDir.x * 1.55,
        0,
        ship.position.z + fwd.z * localZ + broadDir.z * 1.55
      );
      originPos = new THREE.Vector3(startPosXZ.x, h0, startPosXZ.z);
      launchTan = broadDir
        .clone()
        .applyAxisAngle(UP_Y, fanAngle)
        .addScaledVector(fwd, (ship.speed * 0.25) / Math.max(1, hSpeed));
      launchTan.y = 0;
      if (launchTan.lengthSq() < 1e-5) launchTan.copy(broadDir);
      else launchTan.normalize();

      const B = getBoardHalfSize() - 2.0;
      landPos = new THREE.Vector3(
        Math.max(-B, Math.min(B, startPosXZ.x + launchTan.x * arcDist)),
        0,
        Math.max(-B, Math.min(B, startPosXZ.z + launchTan.z * arcDist))
      );
    } else {
      startDir = up
        .clone()
        .addScaledVector(fwd, localZ / R)
        .addScaledVector(broadDir, 1.55 / R)
        .normalize();
      launchTan = broadDir
        .clone()
        .applyAxisAngle(up, fanAngle)
        .addScaledVector(fwd, (ship.speed * 0.25) / Math.max(1, hSpeed));
      launchTan.addScaledVector(startDir, -launchTan.dot(startDir)).normalize();

      totalAngle = arcDist / R;
      startPosXZ = startDir.clone().multiplyScalar(R);
      originPos = startDir.clone().multiplyScalar(R + h0);
      landDir = startDir
        .clone()
        .multiplyScalar(Math.cos(totalAngle))
        .addScaledVector(launchTan, Math.sin(totalAngle))
        .normalize();
      landPos = landDir.clone().multiplyScalar(R);
    }

    // Cannonball visual mesh
    const group = new THREE.Group();
    group.add(
      new THREE.Mesh(
        isBomber ? BOMBER_BALL_GEO : BALL_GEO,
        isBomber ? BOMBER_BALL_MAT : BALL_MAT
      )
    );
    group.add(new THREE.Mesh(GLOW_GEO, GLOW_MAT));
    const ballHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: isBomber ? 0xfde047 : 0xffb347,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ballHalo.scale.set(isBomber ? 3.2 : 2.4, isBomber ? 3.2 : 2.4, 1);
    group.add(ballHalo);
    group.position.copy(originPos);
    this.scene.add(group);

    // Glowing fiery ribbon trail
    const trailMax = 14;
    const trailPositions = new Float32Array(trailMax * 3);
    for (let i = 0; i < trailMax; i++) {
      trailPositions[i * 3] = originPos.x;
      trailPositions[i * 3 + 1] = originPos.y;
      trailPositions[i * 3 + 2] = originPos.z;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: isBomber ? 0xfacc15 : 0xff9436,
      transparent: true,
      opacity: 0.9,
    });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    this.scene.add(trailLine);

    const blastRadius = ship.getBlastRadius();

    // In Bomber Mode, display the live shadow-cast Yellow Spiderweb on the water!
    let landingGroup = null;
    let fillDisc = null;
    let landingMats = [];
    let blastWeb = null;

    if (isBomber && this.coverManager) {
      blastWeb = createBlastWebVisual(this.scene, ship.isPlayer);
      const shadowData = this.coverManager.computeBlastShadow(landPos, blastRadius, false);
      this.coverManager.updateBlastWebGeometries(
        landPos,
        shadowData,
        blastWeb.fanGeo,
        blastWeb.webLineGeo,
        0.25
      );

      // Center impact marker dot
      landingGroup = new THREE.Group();
      if (board) {
        landingGroup.position.set(landPos.x, 0.27, landPos.z);
      } else {
        landingGroup.position.copy(landDir).multiplyScalar(R + 0.27);
        landingGroup.quaternion.setFromUnitVectors(UP_Y, landDir);
      }
      const dotMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      landingGroup.add(new THREE.Mesh(LANDING_DOT_GEO, dotMat));
      this.scene.add(landingGroup);
      landingMats = [dotMat];
    } else {
      const reticleColor = ship.isPlayer ? 0xffe082 : ship.team === 'blue' ? 0x8edbd6 : 0xff5a45;
      landingGroup = new THREE.Group();
      if (board) {
        landingGroup.position.set(landPos.x, 0.24, landPos.z);
      } else {
        landingGroup.position.copy(landDir).multiplyScalar(R + 0.24);
        landingGroup.quaternion.setFromUnitVectors(UP_Y, landDir);
      }

      const outerMat = new THREE.MeshBasicMaterial({
        color: reticleColor,
        transparent: true,
        opacity: ship.isPlayer ? 0.92 : 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outerRing = new THREE.Mesh(LANDING_OUTER_GEO, outerMat);
      outerRing.scale.setScalar(blastRadius);
      landingGroup.add(outerRing);

      const fillMat = new THREE.MeshBasicMaterial({
        color: reticleColor,
        transparent: true,
        opacity: ship.isPlayer ? 0.24 : 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      fillDisc = new THREE.Mesh(LANDING_FILL_GEO, fillMat);
      fillDisc.scale.setScalar(0.1);
      landingGroup.add(fillDisc);

      const dotMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      landingGroup.add(new THREE.Mesh(LANDING_DOT_GEO, dotMat));
      this.scene.add(landingGroup);
      landingMats = [outerMat, fillMat, dotMat];
    }

    this.projectiles.push({
      mesh: group,
      trailLine,
      trailGeo,
      trailPositions,
      trailMax,
      landingGroup,
      landingFill: fillDisc,
      landingMats,
      blastWeb,
      board,
      isBomber,
      startPosXZ,
      landPos,
      startDir,
      launchTan,
      landDir,
      totalAngle,
      flightTime,
      peakHeight,
      h0,
      pos: originPos.clone(),
      curSurfacePos: startPosXZ.clone(),
      curDir: startDir.clone(),
      owner: ship,
      team: ship.team,
      damage: ship.getDamage(),
      blastRadius,
      age: 0,
      trailSpawnAccum: 0,
    });

    // Gunport muzzle flash
    const sideTan = new THREE.Vector3().crossVectors(startDir, launchTan).normalize();
    this._spawnParticle(
      originPos,
      launchTan.clone().multiplyScalar(5.8).addScaledVector(startDir, 0.8),
      startDir,
      0xffe49e,
      1.35,
      0.22
    );
    this._spawnParticle(
      originPos,
      launchTan.clone().multiplyScalar(4.0).addScaledVector(startDir, 1.2),
      startDir,
      0xff9436,
      1.05,
      0.3
    );
    for (let s = 0; s < 3; s++) {
      const smokeVel = launchTan
        .clone()
        .multiplyScalar(2.4 + Math.random() * 2.2)
        .addScaledVector(startDir, 1.7 + Math.random() * 1.1)
        .addScaledVector(sideTan, (Math.random() - 0.5) * 1.6);
      this._spawnParticle(originPos, smokeVel, startDir, 0xf3f5f2, 1.15, 0.82);
    }
  }

  _spawnFloatingKeg(proj, fuseSeconds, R) {
    const kegGroup = new THREE.Group();
    const wood = toonMat(0x7c4a27);
    const band = new THREE.MeshBasicMaterial({ color: 0xfde047 });

    const body = new THREE.Mesh(KEG_GEO, wood);
    body.position.y = 0.55;
    addInkEdges(body, 30);
    kegGroup.add(body);

    const stripe = new THREE.Mesh(KEG_BAND_GEO, band);
    stripe.position.y = 0.6;
    kegGroup.add(stripe);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: 0xfde047,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.scale.set(3.2, 3.2, 1);
    halo.position.y = 1.15;
    kegGroup.add(halo);

    if (proj.board) {
      kegGroup.position.set(proj.landPos.x, 0, proj.landPos.z);
    } else {
      kegGroup.position.copy(proj.landDir).multiplyScalar(R);
      kegGroup.quaternion.setFromUnitVectors(UP_Y, proj.landDir);
    }
    this.scene.add(kegGroup);

    const blastWeb = createBlastWebVisual(this.scene, proj.owner.isPlayer);
    if (this.coverManager) {
      const shadowData = this.coverManager.computeBlastShadow(proj.landPos, proj.blastRadius, false);
      this.coverManager.updateBlastWebGeometries(
        proj.landPos,
        shadowData,
        blastWeb.fanGeo,
        blastWeb.webLineGeo,
        0.25
      );
    }

    sound.playSplash(0.75);
    this._spawnRing(proj.landPos, 0.5, 2.4, 0xfef08a, 0.8, 0.35, R);

    this.floatingBombs.push({
      mesh: kegGroup,
      bandMat: band,
      blastWeb,
      board: proj.board,
      pos: proj.landPos.clone(),
      dir: proj.landDir.clone(),
      blastRadius: proj.blastRadius,
      damage: proj.damage,
      owner: proj.owner,
      timer: fuseSeconds,
      duration: fuseSeconds,
      detonated: false,
    });
  }

  _detonateBomberBlast(landPos, blastRadius, baseDamage, owner, allShips, monsters, R) {
    sound.playSink();
    this.onShake?.(owner && owner.isPlayer ? 0.55 : 0.35);

    let shadowData = null;
    if (this.coverManager) {
      // Trigger 1-hit Icebergs & Turtle Shell-Stones while computing exact shadow polygon!
      shadowData = this.coverManager.computeBlastShadow(landPos, blastRadius, true);

      // Brief bright yellow-gold shadow-clipped shockwave flash on the ocean!
      const flashWeb = createBlastWebVisual(this.scene, true);
      flashWeb.fanMat.color.setHex(0xfef08a);
      flashWeb.fanMat.opacity = 0.62;
      flashWeb.webLineMat.color.setHex(0xffffff);
      flashWeb.webLineMat.opacity = 1.0;
      this.coverManager.updateBlastWebGeometries(
        landPos,
        shadowData,
        flashWeb.fanGeo,
        flashWeb.webLineGeo,
        0.29
      );
      this.blastFlashes.push({ web: flashWeb, age: 0, maxAge: 0.42 });
    }

    // Central fiery water plume
    this._spawnSplashVisual(landPos, Math.min(10, blastRadius * 0.55), R, true);

    const bomberDmg = baseDamage * 1.75;

    // Damage ALL ships in the unshadowed blast zone — INCLUDING SELF-DAMAGE!
    for (const s of allShips) {
      if (!s.alive) continue;
      if (shadowData && this.coverManager) {
        const res = this.coverManager.testPointInBlast(landPos, shadowData, s.position, s.radius);
        if (res.hit) {
          const falloff = Math.max(0.45, 1 - (res.dist / (blastRadius + s.radius)) * 0.55);
          const sunk = s.takeDamage(bomberDmg * falloff);
          if (sunk) this._triggerShipSink(s, s === owner ? null : owner, R);
        } else if (res.blockedByCover && s.isPlayer) {
          this.onCoverSaved?.();
        }
      } else {
        const dist = worldSurfaceDistance(s.position, landPos);
        if (dist <= blastRadius + s.radius) {
          const sunk = s.takeDamage(bomberDmg);
          if (sunk) this._triggerShipSink(s, s === owner ? null : owner, R);
        }
      }
    }

    // Damage / chain-detonate monsters inside the unshadowed blast zone!
    if (monsters) {
      if (shadowData && this.coverManager) {
        monsters.damageWithShadow(
          landPos,
          shadowData,
          this.coverManager,
          bomberDmg,
          allShips,
          this,
          Boolean(owner && owner.isPlayer)
        );
      } else {
        monsters.damageInRadius(
          landPos,
          blastRadius,
          bomberDmg,
          allShips,
          this,
          Boolean(owner && owner.isPlayer)
        );
      }
    }

    // Chain-detonate any other ticking floating Powder Kegs exposed to this blast!
    for (const keg of this.floatingBombs) {
      if (keg.detonated) continue;
      if (shadowData && this.coverManager) {
        const res = this.coverManager.testPointInBlast(landPos, shadowData, keg.pos, 1.0);
        if (res.hit && res.dist > 0.2) {
          keg.timer = Math.min(keg.timer, 0.06); // Rapid chain cascade!
        }
      }
    }
  }

  update(dt, ships, monsters = null) {
    const R = getPlanetRadius();

    for (let i = this.pendingShots.length - 1; i >= 0; i--) {
      const s = this.pendingShots[i];
      s.delay -= dt;
      if (s.delay <= 0) {
        this._spawnCannonball(s);
        this.pendingShots.splice(i, 1);
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      const u = Math.min(1, p.age / p.flightTime);
      const alt = p.h0 * (1 - u) + 4 * p.peakHeight * u * (1 - u);

      if (p.board) {
        p.curSurfacePos.lerpVectors(p.startPosXZ, p.landPos, u);
        p.curDir.set(0, 1, 0);
        p.pos.set(p.curSurfacePos.x, alt, p.curSurfacePos.z);
      } else {
        const theta = p.totalAngle * u;
        p.curDir
          .copy(p.startDir)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(p.launchTan, Math.sin(theta))
          .normalize();
        p.curSurfacePos.copy(p.curDir).multiplyScalar(R);
        p.landPos.copy(p.landDir).multiplyScalar(R);
        p.pos.copy(p.curDir).multiplyScalar(R + alt);
      }
      p.mesh.position.copy(p.pos);

      // Update live landing visualization
      if (p.blastWeb && this.coverManager) {
        // Recompute shadow every frame so swimming Sea Turtles & drifting Icebergs carve a live moving safe wedge!
        const shadowData = this.coverManager.computeBlastShadow(p.landPos, p.blastRadius, false);
        this.coverManager.updateBlastWebGeometries(
          p.landPos,
          shadowData,
          p.blastWeb.fanGeo,
          p.blastWeb.webLineGeo,
          0.25
        );
        p.blastWeb.fanMat.opacity = (p.owner.isPlayer ? 0.18 : 0.14) + u * 0.16;
      }
      if (p.landingGroup) {
        if (p.board) {
          p.landingGroup.position.set(p.landPos.x, 0.25, p.landPos.z);
        } else {
          p.landingGroup.position.copy(p.landDir).multiplyScalar(R + 0.25);
        }
        if (p.landingFill) {
          p.landingFill.scale.setScalar(Math.max(0.12, p.blastRadius * u));
        }
      }

      // Shift trail positions
      const arr = p.trailPositions;
      for (let k = p.trailMax - 1; k > 0; k--) {
        arr[k * 3] = arr[(k - 1) * 3];
        arr[k * 3 + 1] = arr[(k - 1) * 3 + 1];
        arr[k * 3 + 2] = arr[(k - 1) * 3 + 2];
      }
      arr[0] = p.pos.x;
      arr[1] = p.pos.y;
      arr[2] = p.pos.z;
      p.trailGeo.attributes.position.needsUpdate = true;

      p.trailSpawnAccum += dt;
      if (p.trailSpawnAccum >= 0.032) {
        p.trailSpawnAccum = 0;
        this._spawnParticle(
          p.pos,
          p.curDir.clone().multiplyScalar(0.5),
          p.curDir,
          p.isBomber || Math.random() < 0.65 ? 0xfacc15 : 0xff9f38,
          0.65,
          0.32
        );
      }

      // Direct hull / monster hit check (in normal modes; in Bomber mode shots arc to landPos so cover math governs!)
      let impacted = false;
      if (!p.isBomber && alt <= 3.6 && p.age > 0.12) {
        for (const ship of ships) {
          if (!ship.alive || ship.team === p.team) continue;
          const dist = worldSurfaceDistance(p.curSurfacePos, ship.position);
          if (dist <= ship.radius + 0.7) {
            this._handleDirectHit(p, ship, ships, monsters, R);
            impacted = true;
            break;
          }
        }
        if (!impacted && monsters && p.team === 'blue') {
          if (monsters.checkDirectHit(p.curSurfacePos, p.damage, ships, this, p.owner.isPlayer)) {
            this._spawnSplashVisual(p.curSurfacePos, p.blastRadius * 0.85, R);
            this._applySplashDamage(p, p.curSurfacePos, ships, null, monsters, R);
            impacted = true;
          }
        }
      }

      // Ocean impact when arc completes!
      if (!impacted && u >= 1.0) {
        if (p.isBomber) {
          const fuse = Math.max(0, BASE_SHIP_STATS.bomberFuse || 0);
          if (fuse > 0.02) {
            this._spawnFloatingKeg(p, fuse, R);
          } else {
            this._detonateBomberBlast(
              p.landPos,
              p.blastRadius,
              p.damage,
              p.owner,
              ships,
              monsters,
              R
            );
          }
        } else {
          this._handleOceanExplosion(p, ships, monsters, R);
        }
        impacted = true;
      }

      if (impacted || p.age > 10) {
        this.scene.remove(p.mesh);
        this.scene.remove(p.trailLine);
        p.trailGeo.dispose();
        p.trailLine.material.dispose();
        if (p.landingGroup) {
          this.scene.remove(p.landingGroup);
          for (const m of p.landingMats) m.dispose();
        }
        if (p.blastWeb) {
          disposeBlastWebVisual(this.scene, p.blastWeb);
        }
        this.projectiles.splice(i, 1);
      }
    }

    // Update optional ticking floating Powder Kegs (when Debug Bomb Fuse > 0s)
    for (let i = this.floatingBombs.length - 1; i >= 0; i--) {
      const b = this.floatingBombs[i];
      b.timer -= dt;
      const prog = 1 - Math.max(0, b.timer / Math.max(0.1, b.duration));
      const bob = Math.sin(prog * 22) * 0.16;
      if (b.board) {
        b.mesh.position.set(b.pos.x, bob, b.pos.z);
      } else {
        b.pos.copy(b.dir).multiplyScalar(R);
        b.mesh.position.copy(b.dir).multiplyScalar(R + bob);
      }
      const pulse = 0.5 + 0.5 * Math.sin(prog * 36);
      b.bandMat.color.setRGB(1.0, 0.4 + pulse * 0.55, 0.2);

      if (b.blastWeb && this.coverManager) {
        const shadowData = this.coverManager.computeBlastShadow(b.pos, b.blastRadius, false);
        this.coverManager.updateBlastWebGeometries(
          b.pos,
          shadowData,
          b.blastWeb.fanGeo,
          b.blastWeb.webLineGeo,
          0.25
        );
        b.blastWeb.fanMat.opacity = 0.18 + pulse * 0.16;
      }

      if (b.timer <= 0) {
        b.detonated = true;
        this.scene.remove(b.mesh);
        b.bandMat.dispose();
        disposeBlastWebVisual(this.scene, b.blastWeb);
        this.floatingBombs.splice(i, 1);
        this._detonateBomberBlast(b.pos, b.blastRadius, b.damage, b.owner, ships, monsters, R);
      }
    }

    // Update Bomber shockwave flashes
    for (let i = this.blastFlashes.length - 1; i >= 0; i--) {
      const fl = this.blastFlashes[i];
      fl.age += dt;
      if (fl.age >= fl.maxAge) {
        disposeBlastWebVisual(this.scene, fl.web);
        this.blastFlashes.splice(i, 1);
      } else {
        const fade = 1 - fl.age / fl.maxAge;
        fl.web.fanMat.opacity = 0.62 * fade;
        fl.web.webLineMat.opacity = fade;
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.mesh);
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        if (pt.gravity > 0) {
          pt.vel.addScaledVector(pt.upDir, -pt.gravity * dt);
        }
        pt.mesh.position.addScaledVector(pt.vel, dt);
        const t = pt.age / pt.maxAge;
        const scale = pt.startScale * (pt.grow ? 1 + t * 1.4 : 1 - t * 0.7);
        pt.mesh.scale.setScalar(Math.max(0.05, scale));
        pt.mesh.material.opacity = (1 - t) * pt.startOpacity;
      }
    }

    // Update expanding ocean splash rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      } else {
        const t = r.age / r.maxAge;
        const ease = 1 - Math.pow(1 - t, 2.2);
        const radius = r.startRadius + (r.endRadius - r.startRadius) * ease;
        if (r.board) {
          r.mesh.position.set(r.pos.x, 0.18, r.pos.z);
        } else {
          r.mesh.position.copy(r.dir).multiplyScalar(R + 0.18);
        }
        r.mesh.scale.setScalar(radius);
        r.mesh.material.opacity = (1 - t) * r.startOpacity;
      }
    }
  }

  _handleDirectHit(proj, hitShip, allShips, monsters, R) {
    sound.playHit();
    const sunk = hitShip.takeDamage(proj.damage * 1.25);
    if (sunk) {
      this._triggerShipSink(hitShip, proj.owner, R);
    }

    const up = hitShip.up;
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 5;
      const vel = up
        .clone()
        .multiplyScalar(3 + Math.random() * 5)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      this._spawnParticle(
        proj.pos,
        vel,
        up,
        i % 2 === 0 ? 0xff7b1c : 0xffe066,
        0.85,
        0.55,
        14
      );
    }

    this._applySplashDamage(proj, proj.curSurfacePos, allShips, hitShip, monsters, R);
    this._spawnSplashVisual(proj.curSurfacePos, proj.blastRadius * 0.85, R);
  }

  _handleOceanExplosion(proj, allShips, monsters, R) {
    const scaleFactor = proj.blastRadius / 4.2;
    sound.playSplash(scaleFactor);
    if (proj.owner.isPlayer && scaleFactor >= 1.35) {
      this.onShake?.(0.18 * scaleFactor);
    }

    this._spawnSplashVisual(proj.landPos, proj.blastRadius, R);
    this._applySplashDamage(proj, proj.landPos, allShips, null, monsters, R);
  }

  _applySplashDamage(proj, impactPos, allShips, excludeShip, monsters, R) {
    const r = proj.blastRadius;
    for (const ship of allShips) {
      if (!ship.alive || ship.team === proj.team || ship === excludeShip) continue;
      const dist = worldSurfaceDistance(ship.position, impactPos);
      const effectiveRadius = r + ship.radius;
      if (dist <= effectiveRadius) {
        const falloff = Math.max(0.35, 1 - (dist / effectiveRadius) * 0.65);
        const sunk = ship.takeDamage(proj.damage * falloff);
        if (sunk) {
          this._triggerShipSink(ship, proj.owner, R);
        }
      }
    }
    if (monsters && proj.team === 'blue') {
      monsters.damageInRadius(impactPos, r, proj.damage, allShips, this, proj.owner.isPlayer);
    }
  }

  spawnMonsterSplash(impactPosOrDir, blastRadius, fiery = false) {
    this._spawnSplashVisual(impactPosOrDir, blastRadius, getPlanetRadius(), fiery);
  }

  shake(amount) {
    this.onShake?.(amount);
  }

  notifyExternalShipSink(ship, killer) {
    this._triggerShipSink(ship, killer, getPlanetRadius());
  }

  triggerWaveBomb(originShip, allShips, monsters) {
    const R = getPlanetRadius();
    const waveRadius = 30;
    const waveDamage = 42;
    const pos = originShip.position.clone();

    sound.playSink();
    this.onShake?.(0.75);

    this._spawnRing(pos, 2.5, waveRadius, 0x22d3ee, 0.95, 1.05, R);
    this._spawnRing(pos, 1.5, waveRadius * 0.8, 0xf4fcff, 0.9, 0.85, R);
    this._spawnRing(pos, 1.0, waveRadius * 0.55, 0xa5f3fc, 0.75, 0.65, R);

    for (const s of allShips) {
      if (!s.alive || s.team === originShip.team) continue;
      if (worldSurfaceDistance(s.position, pos) <= waveRadius + s.radius) {
        const sunk = s.takeDamage(waveDamage);
        if (sunk) this._triggerShipSink(s, originShip, R);
      }
    }

    if (monsters) {
      monsters.damageInRadius(pos, waveRadius, waveDamage, allShips, this, originShip.isPlayer);
    }
  }

  _triggerShipSink(ship, killer, R) {
    sound.playSink();
    this.onShake?.(0.45);
    this._spawnSplashVisual(ship.position, 8.5, R, true);

    const up = ship.up;
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const origin = isBoardMode()
      ? new THREE.Vector3(ship.position.x, 1.5, ship.position.z)
      : up.clone().multiplyScalar(R + 1.5);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 7;
      const vel = up
        .clone()
        .multiplyScalar(4 + Math.random() * 7)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      this._spawnParticle(
        origin,
        vel,
        up,
        i % 3 === 0 ? 0xff5a1f : i % 3 === 1 ? 0xffd166 : 0xffffff,
        1.25,
        0.9,
        12
      );
    }
    this.onShipSunk?.(ship, killer);
  }

  _spawnSplashVisual(impactPosOrDir, blastRadius, R, fiery = false) {
    const board = isBoardMode();
    const up = board ? UP_Y.clone() : impactPosOrDir.clone().normalize();
    this._spawnRing(impactPosOrDir, 0.8, blastRadius, 0xf0fbff, 0.85, 0.78, R);
    this._spawnRing(
      impactPosOrDir,
      0.5,
      blastRadius * 0.68,
      fiery || blastRadius > 5.5 ? 0xffb347 : 0xbbeeff,
      0.7,
      0.52,
      R
    );

    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const basePos = board
      ? new THREE.Vector3(impactPosOrDir.x, 0.25, impactPosOrDir.z)
      : up.clone().multiplyScalar(R + 0.25);

    const count = Math.min(22, Math.floor(7 + blastRadius * 1.3));
    const power = 0.7 + blastRadius * 0.14;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spread = (1.5 + Math.random() * 3.5) * power;
      const isFire = fiery || (blastRadius > 5.2 && i < count * 0.35);
      const pos = basePos
        .clone()
        .addScaledVector(t1, (Math.random() - 0.5) * 0.8)
        .addScaledVector(t2, (Math.random() - 0.5) * 0.8);
      const vel = up
        .clone()
        .multiplyScalar((4.5 + Math.random() * 5.5) * power)
        .addScaledVector(t1, Math.cos(a) * spread)
        .addScaledVector(t2, Math.sin(a) * spread);
      this._spawnParticle(
        pos,
        vel,
        up,
        isFire ? 0xff9436 : 0xeaf8ff,
        0.65 + power * 0.35,
        0.6 + Math.random() * 0.3,
        16
      );
    }
  }

  _spawnRing(impactPosOrDir, startR, endR, color, opacity, duration, R) {
    const board = isBoardMode();
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(RING_GEO, mat);
    let dir = UP_Y.clone();
    let pos = new THREE.Vector3();

    if (board) {
      pos.set(impactPosOrDir.x, 0.18, impactPosOrDir.z);
      mesh.position.copy(pos);
    } else {
      dir = impactPosOrDir.clone().normalize();
      pos.copy(dir).multiplyScalar(R + 0.18);
      mesh.position.copy(pos);
      mesh.quaternion.setFromUnitVectors(UP_Y, dir);
    }

    mesh.scale.setScalar(startR);
    this.scene.add(mesh);
    this.rings.push({
      mesh,
      board,
      pos,
      dir,
      age: 0,
      maxAge: duration,
      startRadius: startR,
      endRadius: endR,
      startOpacity: opacity,
    });
  }

  _spawnParticle(pos, vel, upDir, color, scale, maxAge, gravity = 0) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(PARTICLE_GEO, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel,
      upDir: upDir.clone().normalize(),
      age: 0,
      maxAge,
      startScale: scale,
      startOpacity: 0.9,
      gravity,
      grow: gravity === 0,
    });
  }

  clear() {
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      this.scene.remove(p.trailLine);
      p.trailGeo.dispose();
      p.trailLine.material.dispose();
      if (p.landingGroup) {
        this.scene.remove(p.landingGroup);
        for (const m of p.landingMats) m.dispose();
      }
      if (p.blastWeb) disposeBlastWebVisual(this.scene, p.blastWeb);
    }
    for (const b of this.floatingBombs) {
      this.scene.remove(b.mesh);
      b.bandMat.dispose();
      disposeBlastWebVisual(this.scene, b.blastWeb);
    }
    for (const fl of this.blastFlashes) {
      disposeBlastWebVisual(this.scene, fl.web);
    }
    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
      pt.mesh.material.dispose();
    }
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.material.dispose();
    }
    this.projectiles = [];
    this.pendingShots = [];
    this.floatingBombs = [];
    this.blastFlashes = [];
    this.particles = [];
    this.rings = [];
  }
}
