import * as THREE from 'three';
import { sound } from './audio.js';
import { getSoftGlowTexture } from './environment.js';
import { getPlanetRadius, surfaceDistance, arbitraryTangent } from './planet.js';

const BALL_GEO = new THREE.SphereGeometry(0.4, 8, 8);
const BALL_MAT = new THREE.MeshBasicMaterial({ color: 0xf7cf76 });
const GLOW_GEO = new THREE.SphereGeometry(0.66, 8, 8);
const GLOW_MAT = new THREE.MeshBasicMaterial({
  color: 0xd96846,
  transparent: true,
  opacity: 0.52,
  depthWrite: false,
});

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

export class CombatSystem {
  constructor(scene, onShipSunk, onShake) {
    this.scene = scene;
    this.onShipSunk = onShipSunk;
    this.onShake = onShake;

    this.projectiles = [];
    this.pendingShots = [];
    this.particles = [];
    this.rings = [];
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

    const R = getPlanetRadius();
    const up = ship.up.clone();
    const fwd = ship.getForwardDir();
    const broadDir = side === 'port' ? ship.getPortDir() : ship.getStarboardDir();

    // Gunport radial surface direction
    const startDir = up
      .clone()
      .addScaledVector(fwd, localZ / R)
      .addScaledVector(broadDir, 1.55 / R)
      .normalize();

    // Slight horizontal fan & natural naval inaccuracy rotated around `up`
    const fanAngle = spreadIndex * 0.045 + (Math.random() - 0.5) * 0.05;
    const hSpeed = ship.getBallSpeed();
    const launchTan = broadDir
      .clone()
      .applyAxisAngle(up, fanAngle)
      .addScaledVector(fwd, (ship.speed * 0.25) / Math.max(1, hSpeed));
    launchTan.addScaledVector(startDir, -launchTan.dot(startDir)).normalize();

    // Geodesic parabolic arc parameters
    const baseTargetRange = ship.getAimRange(powerRatio);
    const arcDist = baseTargetRange * (0.94 + Math.random() * 0.12);
    const flightTime = Math.max(0.42, arcDist / hSpeed);
    const peakHeight = Math.min(18, 3.2 + arcDist * 0.15);
    const totalAngle = arcDist / R;
    const h0 = 1.15;

    const originPos = startDir.clone().multiplyScalar(R + h0);

    // Exact analytical ocean landing normal on the sphere
    const landDir = startDir
      .clone()
      .multiplyScalar(Math.cos(totalAngle))
      .addScaledVector(launchTan, Math.sin(totalAngle))
      .normalize();

    // Cannonball visual mesh + glowing aura + soft additive bloom sprite
    const group = new THREE.Group();
    group.add(new THREE.Mesh(BALL_GEO, BALL_MAT));
    group.add(new THREE.Mesh(GLOW_GEO, GLOW_MAT));
    const ballHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: 0xffb347,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ballHalo.scale.set(2.4, 2.4, 1);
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
      color: 0xff9436,
      transparent: true,
      opacity: 0.9,
    });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    this.scene.add(trailLine);

    const blastRadius = ship.getBlastRadius();

    // Live landing-zone reticle tangent to `landDir` on the ocean sphere
    const reticleColor = ship.isPlayer ? 0xffe082 : ship.team === 'blue' ? 0x8edbd6 : 0xff5a45;
    const landingGroup = new THREE.Group();
    landingGroup.position.copy(landDir).multiplyScalar(R + 0.24);
    landingGroup.quaternion.setFromUnitVectors(UP_Y, landDir);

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
    const fillDisc = new THREE.Mesh(LANDING_FILL_GEO, fillMat);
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

    this.projectiles.push({
      mesh: group,
      trailLine,
      trailGeo,
      trailPositions,
      trailMax,
      landingGroup,
      landingFill: fillDisc,
      landingMats: [outerMat, fillMat, dotMat],
      startDir,
      launchTan,
      landDir,
      totalAngle,
      flightTime,
      peakHeight,
      h0,
      pos: originPos.clone(),
      curDir: startDir.clone(),
      owner: ship,
      team: ship.team,
      damage: ship.getDamage(),
      blastRadius,
      age: 0,
      trailSpawnAccum: 0,
    });

    // Gunport muzzle flash flame burst & cel-shaded smoke puffs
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
      const theta = p.totalAngle * u;

      p.curDir
        .copy(p.startDir)
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(p.launchTan, Math.sin(theta))
        .normalize();

      const alt = p.h0 * (1 - u) + 4 * p.peakHeight * u * (1 - u);
      p.pos.copy(p.curDir).multiplyScalar(R + alt);
      p.mesh.position.copy(p.pos);

      // Keep landing reticle seated on current R & animate countdown fill
      if (p.landingGroup) {
        p.landingGroup.position.copy(p.landDir).multiplyScalar(R + 0.24);
        p.landingFill.scale.setScalar(Math.max(0.12, p.blastRadius * u));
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

      // Glowing ember puffs along curved arc
      p.trailSpawnAccum += dt;
      if (p.trailSpawnAccum >= 0.032) {
        p.trailSpawnAccum = 0;
        const emberVel = p.curDir.clone().multiplyScalar(0.5);
        this._spawnParticle(
          p.pos,
          emberVel,
          p.curDir,
          Math.random() < 0.65 ? 0xff9f38 : 0xffe082,
          0.62,
          0.32
        );
      }

      // Direct hull / monster hit check on sphere
      let impacted = false;
      if (alt <= 3.6 && p.age > 0.12) {
        for (const ship of ships) {
          if (!ship.alive || ship.team === p.team) continue;
          const dist = surfaceDistance(p.curDir, ship.up, R);
          if (dist <= ship.radius + 0.7) {
            this._handleDirectHit(p, ship, ships, monsters, R);
            impacted = true;
            break;
          }
        }
        if (!impacted && monsters && p.team === 'blue') {
          if (monsters.checkDirectHit(p.curDir, p.damage, ships, this, p.owner.isPlayer)) {
            this._spawnSplashVisual(p.curDir, p.blastRadius * 0.85, R);
            this._applySplashDamage(p, p.curDir, ships, null, monsters, R);
            impacted = true;
          }
        }
      }

      // Ocean impact when arc completes
      if (!impacted && u >= 1.0) {
        this._handleOceanExplosion(p, ships, monsters, R);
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
        this.projectiles.splice(i, 1);
      }
    }

    // Update particles with radial planetary gravity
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

    // Update expanding ocean splash rings on sphere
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
        r.mesh.position.copy(r.dir).multiplyScalar(R + 0.18);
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
      this._spawnParticle(proj.pos, vel, up, i % 2 === 0 ? 0xff7b1c : 0xffe066, 0.85, 0.55, 14);
    }

    this._applySplashDamage(proj, proj.curDir, allShips, hitShip, monsters, R);
    this._spawnSplashVisual(proj.curDir, proj.blastRadius * 0.85, R);
  }

  _handleOceanExplosion(proj, allShips, monsters, R) {
    const scaleFactor = proj.blastRadius / 4.2;
    sound.playSplash(scaleFactor);
    if (proj.owner.isPlayer && scaleFactor >= 1.35) {
      this.onShake?.(0.18 * scaleFactor);
    }

    this._spawnSplashVisual(proj.landDir, proj.blastRadius, R);
    this._applySplashDamage(proj, proj.landDir, allShips, null, monsters, R);
  }

  _applySplashDamage(proj, impactDir, allShips, excludeShip, monsters, R) {
    const r = proj.blastRadius;
    for (const ship of allShips) {
      if (!ship.alive || ship.team === proj.team || ship === excludeShip) continue;
      const dist = surfaceDistance(ship.up, impactDir, R);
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
      monsters.damageInRadius(impactDir, r, proj.damage, allShips, this, proj.owner.isPlayer);
    }
  }

  // Public helpers for monsters & Wave Bomb pickup!
  spawnMonsterSplash(impactDir, blastRadius, fiery = false) {
    this._spawnSplashVisual(impactDir, blastRadius, getPlanetRadius(), fiery);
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
    const dir = originShip.up.clone().normalize();

    sound.playSink();
    this.onShake?.(0.75);

    // Massive expanding turquoise & white tidal shockwave rings!
    this._spawnRing(dir, 2.5, waveRadius, 0x22d3ee, 0.95, 1.05, R);
    this._spawnRing(dir, 1.5, waveRadius * 0.8, 0xf4fcff, 0.9, 0.85, R);
    this._spawnRing(dir, 1.0, waveRadius * 0.55, 0xa5f3fc, 0.75, 0.65, R);

    // Damage all enemy ships in wave radius
    for (const s of allShips) {
      if (!s.alive || s.team === originShip.team) continue;
      if (surfaceDistance(s.up, dir, R) <= waveRadius + s.radius) {
        const sunk = s.takeDamage(waveDamage);
        if (sunk) this._triggerShipSink(s, originShip, R);
      }
    }

    // Damage / detonate all sea monsters in wave radius!
    if (monsters) {
      monsters.damageInRadius(dir, waveRadius, waveDamage, allShips, this, originShip.isPlayer);
    }
  }

  _triggerShipSink(ship, killer, R) {
    sound.playSink();
    this.onShake?.(0.45);
    this._spawnSplashVisual(ship.up, 8.5, R, true);

    const up = ship.up;
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const origin = up.clone().multiplyScalar(R + 1.5);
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

  _spawnSplashVisual(impactDir, blastRadius, R, fiery = false) {
    const dir = impactDir.clone().normalize();
    this._spawnRing(dir, 0.8, blastRadius, 0xf0fbff, 0.85, 0.78, R);
    this._spawnRing(
      dir,
      0.5,
      blastRadius * 0.68,
      fiery || blastRadius > 5.5 ? 0xffb347 : 0xbbeeff,
      0.7,
      0.52,
      R
    );

    const t1 = arbitraryTangent(dir);
    const t2 = new THREE.Vector3().crossVectors(dir, t1).normalize();
    const basePos = dir.clone().multiplyScalar(R + 0.25);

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
      const vel = dir
        .clone()
        .multiplyScalar((4.5 + Math.random() * 5.5) * power)
        .addScaledVector(t1, Math.cos(a) * spread)
        .addScaledVector(t2, Math.sin(a) * spread);
      this._spawnParticle(
        pos,
        vel,
        dir,
        isFire ? 0xff9436 : 0xeaf8ff,
        0.65 + power * 0.35,
        0.6 + Math.random() * 0.3,
        16
      );
    }
  }

  _spawnRing(dir, startR, endR, color, opacity, duration, R) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(RING_GEO, mat);
    mesh.position.copy(dir).multiplyScalar(R + 0.18);
    mesh.quaternion.setFromUnitVectors(UP_Y, dir);
    mesh.scale.setScalar(startR);
    this.scene.add(mesh);
    this.rings.push({
      mesh,
      dir: dir.clone(),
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
    this.particles = [];
    this.rings = [];
  }
}
