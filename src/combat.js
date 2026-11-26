import * as THREE from 'three';
import { sound } from './audio.js';
import { getSoftGlowTexture } from './environment.js';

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

    // Play staggered cannon audio for player or nearby ships
    if (ship.isPlayer) {
      const sounds = Math.min(count, 4);
      for (let i = 0; i < sounds; i++) {
        sound.playCannon(0.26, i * 0.055);
      }
      this.onShake?.(0.22);
    } else {
      sound.playCannon(0.1, 0);
    }
    return true;
  }

  _spawnCannonball(shot) {
    const { ship, side, localZ, spreadIndex, powerRatio = 1.0 } = shot;
    if (!ship.alive) return;

    const fwd = ship.getForwardDir();
    const broadDir = side === 'port' ? ship.getPortDir() : ship.getStarboardDir();

    // Slight horizontal fan & natural naval inaccuracy
    const fanAngle = spreadIndex * 0.045 + (Math.random() - 0.5) * 0.05;
    const cosA = Math.cos(fanAngle);
    const sinA = Math.sin(fanAngle);
    const dir = new THREE.Vector3(
      broadDir.x * cosA - broadDir.z * sinA,
      0,
      broadDir.x * sinA + broadDir.z * cosA
    ).normalize();

    const origin = new THREE.Vector3(
      ship.position.x + fwd.x * localZ + broadDir.x * 1.55,
      1.15,
      ship.position.z + fwd.z * localZ + broadDir.z * 1.55
    );

    // Slow, arcing ballistic trajectory parameterized by charge powerRatio, range & ballSpeed
    const baseTargetRange = ship.getAimRange(powerRatio);
    const range = baseTargetRange * (0.94 + Math.random() * 0.12);
    const hSpeed = ship.getBallSpeed();
    const flightTime = Math.max(0.42, range / hSpeed);
    const peakHeight = Math.min(18, 3.2 + range * 0.15);

    // Solve y(t) = y0 + vy*t - 0.5*g*t^2 so y(flightTime) = 0 with peak ~ peakHeight
    const g = (8 * peakHeight) / (flightTime * flightTime);
    const vy = (4 * peakHeight - origin.y) / flightTime;

    const velocity = new THREE.Vector3(
      dir.x * hSpeed + fwd.x * ship.speed * 0.25,
      vy,
      dir.z * hSpeed + fwd.z * ship.speed * 0.25
    );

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
    group.position.copy(origin);
    this.scene.add(group);

    // Glowing fiery ribbon trail (history of recent positions)
    const trailMax = 14;
    const trailPositions = new Float32Array(trailMax * 3);
    for (let i = 0; i < trailMax; i++) {
      trailPositions[i * 3] = origin.x;
      trailPositions[i * 3 + 1] = origin.y;
      trailPositions[i * 3 + 2] = origin.z;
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

    // Compute exact analytical ocean landing position (y(t) = y0 + vy*t - 0.5*g*t^2 = 0.05)
    const yAboveWater = Math.max(0.01, origin.y - 0.05);
    const exactFlightTime = (vy + Math.sqrt(vy * vy + 2 * g * yAboveWater)) / g;
    const landX = origin.x + velocity.x * exactFlightTime;
    const landZ = origin.z + velocity.z * exactFlightTime;
    const blastRadius = ship.getBlastRadius();

    // Live landing-zone reticle on the ocean surface
    const reticleColor = ship.isPlayer ? 0xffe082 : ship.team === 'blue' ? 0x8edbd6 : 0xff5a45;
    const landingGroup = new THREE.Group();
    landingGroup.position.set(landX, 0.21, landZ);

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
    const centerDot = new THREE.Mesh(LANDING_DOT_GEO, dotMat);
    landingGroup.add(centerDot);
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
      expectedFlightTime: exactFlightTime,
      pos: origin.clone(),
      vel: velocity,
      gravity: g,
      owner: ship,
      team: ship.team,
      damage: ship.getDamage(),
      blastRadius,
      age: 0,
      trailSpawnAccum: 0,
    });

    // Gunport muzzle flash flame burst & cel-shaded smoke puffs
    this._spawnParticle(origin, dir.clone().multiplyScalar(5.8).add(new THREE.Vector3(0, 0.8, 0)), 0xffe49e, 1.35, 0.22);
    this._spawnParticle(origin, dir.clone().multiplyScalar(4.0).add(new THREE.Vector3(0, 1.2, 0)), 0xff9436, 1.05, 0.3);
    for (let s = 0; s < 3; s++) {
      this._spawnParticle(
        origin,
        dir.clone().multiplyScalar(2.4 + Math.random() * 2.2).add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.7 + Math.random() * 1.1, (Math.random() - 0.5) * 1.6)),
        0xf3f5f2,
        1.15,
        0.82
      );
    }
  }

  update(dt, ships) {
    // Process staggered broadside shots
    for (let i = this.pendingShots.length - 1; i >= 0; i--) {
      const s = this.pendingShots[i];
      s.delay -= dt;
      if (s.delay <= 0) {
        this._spawnCannonball(s);
        this.pendingShots.splice(i, 1);
      }
    }

    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      // Animate landing-zone fill disc expanding to blastRadius as impact approaches
      if (p.landingFill) {
        const progress = Math.min(1, p.age / Math.max(0.1, p.expectedFlightTime));
        p.landingFill.scale.setScalar(Math.max(0.12, p.blastRadius * progress));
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

      // Glowing ember puffs along arc (gives that lush fiery streak from screenshot)
      p.trailSpawnAccum += dt;
      if (p.trailSpawnAccum >= 0.032) {
        p.trailSpawnAccum = 0;
        this._spawnParticle(
          p.pos,
          new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.5, (Math.random() - 0.5) * 0.7),
          Math.random() < 0.65 ? 0xff9f38 : 0xffe082,
          0.62,
          0.32
        );
      }

      // Check direct hit against enemy ship hull
      let impacted = false;
      if (p.pos.y <= 3.6 && p.age > 0.12) {
        for (const ship of ships) {
          if (!ship.alive || ship.team === p.team) continue;
          const dx = p.pos.x - ship.position.x;
          const dz = p.pos.z - ship.position.z;
          const hitR = ship.radius + 0.65;
          if (dx * dx + dz * dz <= hitR * hitR) {
            this._handleDirectHit(p, ship, ships);
            impacted = true;
            break;
          }
        }
      }

      // Check ocean surface impact -> AoE water explosion!
      if (!impacted && p.pos.y <= 0.05) {
        this._handleOceanExplosion(p, ships);
        impacted = true;
      }

      if (impacted || p.age > 9) {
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

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.mesh);
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        pt.vel.y -= pt.gravity * dt;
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
        r.mesh.scale.setScalar(radius);
        r.mesh.material.opacity = (1 - t) * r.startOpacity;
      }
    }
  }

  _handleDirectHit(proj, hitShip, allShips) {
    sound.playHit();
    const sunk = hitShip.takeDamage(proj.damage * 1.25);
    if (sunk) {
      this._triggerShipSink(hitShip, proj.owner);
    }

    // Fiery wood splinter burst
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 5;
      this._spawnParticle(
        proj.pos,
        new THREE.Vector3(Math.cos(a) * spd, 3 + Math.random() * 5, Math.sin(a) * spd),
        i % 2 === 0 ? 0xff7b1c : 0xffe066,
        0.85,
        0.55,
        14
      );
    }

    // Also trigger splash shockwave around hit
    this._applySplashDamage(proj, allShips, hitShip);
    this._spawnSplashVisual(proj.pos.x, proj.pos.z, proj.blastRadius * 0.85);
  }

  _handleOceanExplosion(proj, allShips) {
    const scaleFactor = proj.blastRadius / 4.2;
    sound.playSplash(scaleFactor);
    if (proj.owner.isPlayer && scaleFactor >= 1.35) {
      this.onShake?.(0.18 * scaleFactor);
    }

    this._spawnSplashVisual(proj.pos.x, proj.pos.z, proj.blastRadius);
    this._applySplashDamage(proj, allShips, null);
  }

  _applySplashDamage(proj, allShips, excludeShip) {
    const r = proj.blastRadius;
    for (const ship of allShips) {
      if (!ship.alive || ship.team === proj.team || ship === excludeShip) continue;
      const dist = Math.hypot(ship.position.x - proj.pos.x, ship.position.z - proj.pos.z);
      const effectiveRadius = r + ship.radius;
      if (dist <= effectiveRadius) {
        const falloff = Math.max(0.35, 1 - (dist / effectiveRadius) * 0.65);
        const sunk = ship.takeDamage(proj.damage * falloff);
        if (sunk) {
          this._triggerShipSink(ship, proj.owner);
        }
      }
    }
  }

  _triggerShipSink(ship, killer) {
    sound.playSink();
    this.onShake?.(0.45);
    this._spawnSplashVisual(ship.position.x, ship.position.z, 8.5, true);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 7;
      this._spawnParticle(
        new THREE.Vector3(ship.position.x, 1.5, ship.position.z),
        new THREE.Vector3(Math.cos(a) * spd, 4 + Math.random() * 7, Math.sin(a) * spd),
        i % 3 === 0 ? 0xff5a1f : i % 3 === 1 ? 0xffd166 : 0xffffff,
        1.25,
        0.9,
        12
      );
    }
    this.onShipSunk?.(ship, killer);
  }

  _spawnSplashVisual(x, z, blastRadius, fiery = false) {
    // Outer white ocean foam ring (exact blast radius!)
    this._spawnRing(x, z, 0.8, blastRadius, 0xf0fbff, 0.85, 0.78);
    // Secondary inner splash wave
    this._spawnRing(
      x,
      z,
      0.5,
      blastRadius * 0.68,
      fiery || blastRadius > 5.5 ? 0xffb347 : 0xbbeeff,
      0.7,
      0.52
    );

    // Water plume & explosion droplets scaled by blastRadius
    const count = Math.min(22, Math.floor(7 + blastRadius * 1.3));
    const power = 0.7 + blastRadius * 0.14;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spread = (1.5 + Math.random() * 3.5) * power;
      const isFire = fiery || (blastRadius > 5.2 && i < count * 0.35);
      this._spawnParticle(
        new THREE.Vector3(x + (Math.random() - 0.5) * 0.8, 0.25, z + (Math.random() - 0.5) * 0.8),
        new THREE.Vector3(Math.cos(a) * spread, (4.5 + Math.random() * 5.5) * power, Math.sin(a) * spread),
        isFire ? 0xff9436 : 0xeaf8ff,
        0.65 + power * 0.35,
        0.6 + Math.random() * 0.3,
        16
      );
    }
  }

  _spawnRing(x, z, startR, endR, color, opacity, duration) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(RING_GEO, mat);
    mesh.position.set(x, 0.16, z);
    mesh.scale.setScalar(startR);
    this.scene.add(mesh);
    this.rings.push({
      mesh,
      age: 0,
      maxAge: duration,
      startRadius: startR,
      endRadius: endR,
      startOpacity: opacity,
    });
  }

  _spawnParticle(pos, vel, color, scale, maxAge, gravity = 0) {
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
