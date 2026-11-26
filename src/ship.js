import * as THREE from 'three';
import { ARENA_RADIUS, BASE_SHIP_STATS, ISLANDS } from './config.js';
import { toonMat, addInkEdges } from './toon.js';
import { getSoftGlowTexture } from './environment.js';

// Shared geometries/materials for wake foam, contact shadow & cannon barrels
const CANNON_BARREL_GEO = new THREE.CylinderGeometry(0.11, 0.14, 0.95, 7);
CANNON_BARREL_GEO.rotateZ(Math.PI / 2);
const CANNON_MAT = toonMat(0x2f3a3d);
const GUNPORT_GEO = new THREE.BoxGeometry(0.08, 0.34, 0.36);
const GUNPORT_MAT = new THREE.MeshBasicMaterial({ color: 0x1e2629 });

const WAKE_GEO = new THREE.RingGeometry(0.55, 0.92, 16);
WAKE_GEO.rotateX(-Math.PI / 2);

const RIGGING_MAT = new THREE.LineBasicMaterial({
  color: 0x3b2c20,
  transparent: true,
  opacity: 0.72,
});

let sharedContactShadowTex = null;
function getContactShadowTexture() {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 64, 6, 32, 64, 30);
  g.addColorStop(0, 'rgba(10, 32, 48, 0.55)');
  g.addColorStop(0.65, 'rgba(10, 32, 48, 0.25)');
  g.addColorStop(1, 'rgba(10, 32, 48, 0.0)');
  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.restore();
  sharedContactShadowTex = new THREE.CanvasTexture(c);
  return sharedContactShadowTex;
}

export class Ship {
  constructor(scene, options) {
    this.scene = scene;
    this.id = options.id;
    this.team = options.team; // 'blue' | 'yellow'
    this.isPlayer = Boolean(options.isPlayer);

    this.position = new THREE.Vector3(options.x || 0, 0, options.z || 0);
    this.heading = options.heading || 0; // 0 = +Z forward, rotated around Y
    this.speed = 0;
    this.throttle = this.isPlayer ? 0.5 : 0.75; // 0, 0.33, 0.66, 1.0
    this.turnInput = 0;
    this.heelAngle = 0;
    this.radius = 2.6;

    // Upgrade levels (start at 1)
    this.levels = {
      shipSpeed: 1,
      fireRate: 1,
      ballSpeed: 1,
      cannonCount: BASE_SHIP_STATS.cannonCount,
      blastRadius: 1,
      cannonRange: 1,
    };

    // Derived combat/movement stats
    this.maxHp = options.maxHp || BASE_SHIP_STATS.maxHp;
    this.hp = this.maxHp;
    this.alive = true;
    this.sinking = false;
    this.sinkTimer = 0;
    this.hitFlash = 0;

    // Broadside independent reload timers (seconds remaining)
    this.portCooldown = 0;
    this.starboardCooldown = 0;

    // Player aiming power (0..1) for live water preview ring
    this.portAimPower = 1.0;
    this.starboardAimPower = 1.0;

    // Wake spawning accumulator
    this.wakeTimer = 0;
    this.wakes = [];

    // AI state (used by ai.js if non-player)
    this.ai = {
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      retargetTimer: Math.random() * 1.5,
      targetId: null,
      wanderAngle: Math.random() * Math.PI * 2,
    };

    this.mesh = this._buildShipMesh();
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.heading;
    scene.add(this.mesh);

    // Broadside aim guides (player only)
    this.aimGuides = null;
    if (this.isPlayer) {
      this._buildAimGuides();
    }

    // Floating 3D health bar sprite for non-player ships
    this.hpBar = null;
    if (!this.isPlayer) {
      this._buildHealthBar();
    }
  }

  // ---- Derived Stat Getters ----
  getMaxSpeed() {
    const base = this.team === 'yellow' ? BASE_SHIP_STATS.enemySpeed : BASE_SHIP_STATS.shipSpeed;
    return base * (1 + (this.levels.shipSpeed - 1) * 0.14);
  }

  getTurnRate() {
    return BASE_SHIP_STATS.turnRate * (1 + (this.levels.shipSpeed - 1) * 0.08);
  }

  getReloadTime() {
    return Math.max(0.75, BASE_SHIP_STATS.reloadTime * Math.pow(0.87, this.levels.fireRate - 1));
  }

  getBallSpeed() {
    return BASE_SHIP_STATS.ballSpeed * (1 + (this.levels.ballSpeed - 1) * 0.14);
  }

  getCannonCount() {
    return this.levels.cannonCount;
  }

  getBlastRadius() {
    return BASE_SHIP_STATS.blastRadius * (1 + (this.levels.blastRadius - 1) * 0.24);
  }

  getCannonRange() {
    return BASE_SHIP_STATS.cannonRange * (1 + (this.levels.cannonRange - 1) * 0.16);
  }

  getAimRange(powerRatio = 1.0) {
    const maxR = this.getCannonRange();
    const minR = Math.min(8.5, maxR * 0.25);
    const t = Math.max(0, Math.min(1, powerRatio));
    return minR + (maxR - minR) * t;
  }

  getDamage() {
    return BASE_SHIP_STATS.damage;
  }

  getForwardDir() {
    return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  // Starboard (right) vector when looking along +forward
  getStarboardDir() {
    return new THREE.Vector3(-Math.cos(this.heading), 0, Math.sin(this.heading));
  }

  getPortDir() {
    return new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
  }

  applyUpgrade(itemId) {
    if (itemId === 'repair') {
      this.hp = Math.min(this.maxHp, this.hp + 30);
      this._updateHealthBar();
      return true;
    }
    if (itemId === 'cannonCount') {
      if (this.levels.cannonCount >= 8) return false;
      this.levels.cannonCount += 1;
      this._rebuildCannons();
      return true;
    }
    if (this.levels[itemId] !== undefined) {
      if (this.levels[itemId] >= 8) return false;
      this.levels[itemId] += 1;
      if ((itemId === 'cannonRange' || itemId === 'blastRadius') && this.isPlayer) {
        this._rebuildAimGuides();
      }
      return true;
    }
    return false;
  }

  takeDamage(amount) {
    if (!this.alive) return false;
    if (this.isPlayer && BASE_SHIP_STATS.godMode) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 0.2;
    this._updateHealthBar();
    if (this.hp <= 0) {
      this.alive = false;
      this.sinking = true;
      this.sinkTimer = 0;
      if (this.aimGuides) this.aimGuides.visible = false;
      if (this.hpBar) this.hpBar.visible = false;
      return true; // sunk
    }
    return false;
  }

  canFire(side) {
    if (!this.alive) return false;
    return side === 'port' ? this.portCooldown <= 0 : this.starboardCooldown <= 0;
  }

  triggerCooldown(side) {
    const cd = this.getReloadTime();
    if (side === 'port') this.portCooldown = cd;
    else this.starboardCooldown = cd;
  }

  getPortReloadRatio() {
    const cd = this.getReloadTime();
    return Math.max(0, Math.min(1, 1 - this.portCooldown / cd));
  }

  getStarboardReloadRatio() {
    const cd = this.getReloadTime();
    return Math.max(0, Math.min(1, 1 - this.starboardCooldown / cd));
  }

  update(dt, time, allShips) {
    // Update wakes even while sinking
    this._updateWakes(dt);

    if (this.sinking) {
      this.sinkTimer += dt;
      this.mesh.position.y = -this.sinkTimer * 2.2;
      this.mesh.rotation.z += dt * 0.45;
      this.mesh.rotation.x += dt * 0.25;
      return;
    }
    if (!this.alive) return;

    // Cooldowns
    if (this.portCooldown > 0) this.portCooldown = Math.max(0, this.portCooldown - dt);
    if (this.starboardCooldown > 0) this.starboardCooldown = Math.max(0, this.starboardCooldown - dt);

    // Hit flash feedback on hull
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const t = this.hitFlash / 0.2;
      this.hullMat.emissive.setRGB(t * 0.75, t * 0.2, t * 0.08);
    } else {
      this.hullMat.emissive.setRGB(0, 0, 0);
    }

    // Slow, weighty acceleration toward throttle target
    const targetSpeed = this.getMaxSpeed() * this.throttle;
    const accel = 2.6; // Deliberate naval inertia
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * accel);

    // Rudder turning: turns smoothly even at low speed, stronger with steerageway
    const speedFactor = 0.45 + 0.55 * (this.speed / Math.max(1, this.getMaxSpeed()));
    this.heading += this.turnInput * this.getTurnRate() * speedFactor * dt;

    // Move along heading
    const fwd = this.getForwardDir();
    this.position.addScaledVector(fwd, this.speed * dt);

    // Island collision resolution
    for (const isl of ISLANDS) {
      const dx = this.position.x - isl.x;
      const dz = this.position.z - isl.z;
      const minDist = isl.radius + this.radius + 1.5;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        this.position.x = isl.x + nx * minDist;
        this.position.z = isl.z + nz * minDist;
        this.speed *= 0.82;
      }
    }

    // Ship-to-ship soft separation
    for (const other of allShips) {
      if (other === this || !other.alive) continue;
      const dx = this.position.x - other.position.x;
      const dz = this.position.z - other.position.z;
      const minDist = this.radius + other.radius + 0.8;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) * 0.5;
        this.position.x += (dx / dist) * push;
        this.position.z += (dz / dist) * push;
      }
    }

    // Arena circular boundary
    const distFromCenter = Math.hypot(this.position.x, this.position.z);
    if (distFromCenter > ARENA_RADIUS - 3) {
      const scale = (ARENA_RADIUS - 3) / distFromCenter;
      this.position.x *= scale;
      this.position.z *= scale;
    }

    // Visual bobbing & turning heel
    const bob = Math.sin(time * 2.1 + this.position.x * 0.09) * 0.16;
    const pitch = Math.cos(time * 1.7 + this.position.z * 0.09) * 0.035;
    const targetHeel = -this.turnInput * 0.14 * (this.speed / Math.max(1, this.getMaxSpeed()));
    this.heelAngle += (targetHeel - this.heelAngle) * Math.min(1, dt * 4.5);

    this.mesh.position.set(this.position.x, bob, this.position.z);
    this.mesh.rotation.set(pitch, this.heading, this.heelAngle);

    // Sail puff animation based on throttle
    const puff = 0.82 + this.throttle * 0.32 + Math.sin(time * 3.5 + this.id) * 0.04;
    for (const sail of this.sails) {
      sail.scale.z = puff;
    }

    // Crisp V-shaped bow wave scales smoothly with forward speed
    if (this.bowWaveGroup) {
      const spdNorm = Math.min(1, this.speed / Math.max(1, this.getMaxSpeed()));
      this.bowWaveGroup.visible = spdNorm > 0.08;
      this.bowWaveGroup.scale.set(0.65 + spdNorm * 0.55, 1, 0.55 + spdNorm * 0.7);
      this.bowWaveMat.opacity = spdNorm * 0.62;
    }

    // Player broadside aiming guides: keep flat on ocean surface (single-axis Y rotation only)
    if (this.aimGuides) {
      this.aimGuides.position.set(this.position.x, 0.2, this.position.z);
      this.aimGuides.rotation.set(0, this.heading, 0);

      const pReady = this.portCooldown <= 0;
      const sReady = this.starboardCooldown <= 0;
      this.portGuideMat.opacity = pReady ? 0.22 : 0.08;
      this.portLineMat.opacity = pReady ? 0.95 : 0.45;
      this.starboardGuideMat.opacity = sReady ? 0.22 : 0.08;
      this.starboardLineMat.opacity = sReady ? 0.95 : 0.45;

      if (this.portPreviewGroup) {
        this.portPreviewGroup.position.x = this.getAimRange(this.portAimPower);
      }
      if (this.starboardPreviewGroup) {
        this.starboardPreviewGroup.position.x = -this.getAimRange(this.starboardAimPower);
      }
    }

    // Spawn white foam wakes behind stern
    this.wakeTimer += dt * (0.4 + this.speed * 0.48);
    if (this.wakeTimer >= 0.45 && this.speed > 1.0) {
      this.wakeTimer = 0;
      this._spawnWake();
    }
  }

  _spawnWake() {
    const fwd = this.getForwardDir();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe6f7ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const wake = new THREE.Mesh(WAKE_GEO, mat);
    wake.position.set(
      this.position.x - fwd.x * 3.0 + (Math.random() - 0.5) * 0.5,
      0.12,
      this.position.z - fwd.z * 3.0 + (Math.random() - 0.5) * 0.5
    );
    wake.scale.setScalar(0.85);
    this.scene.add(wake);
    this.wakes.push({ mesh: wake, age: 0, maxAge: 2.2 });
  }

  _updateWakes(dt) {
    for (let i = this.wakes.length - 1; i >= 0; i--) {
      const w = this.wakes[i];
      w.age += dt;
      if (w.age >= w.maxAge) {
        this.scene.remove(w.mesh);
        w.mesh.material.dispose();
        this.wakes.splice(i, 1);
      } else {
        const t = w.age / w.maxAge;
        w.mesh.scale.setScalar(0.85 + t * 2.4);
        w.mesh.material.opacity = (1 - t) * 0.5;
      }
    }
  }

  _buildShipMesh() {
    const group = new THREE.Group();
    const hullRoot = new THREE.Group();
    if (this.isPlayer) {
      hullRoot.scale.setScalar(1.12);
    }
    group.add(hullRoot);

    const isBlue = this.team === 'blue';
    // Cozy illustrated harbor palette: Cream/Slate-Teal for Blue team, Terracotta/Ochre for Rival Fleet
    const sailColor = this.isPlayer ? 0xf5efe0 : isBlue ? 0x488596 : 0xd98f45;
    const trimColor = this.isPlayer ? 0xc85a43 : isBlue ? 0xf3ebd1 : 0xc4513d;

    this.hullMat = toonMat(isBlue ? 0xb47f52 : 0x9b6844);
    const plankAccentMat = toonMat(isBlue ? 0x8e6039 : 0x7a4e31);
    const deckMat = toonMat(0xe5d3ad);
    const darkWoodMat = toonMat(0x6e4b32);
    const trimMat = toonMat(trimColor);
    const sailMat = toonMat(sailColor, { side: THREE.DoubleSide });

    // Soft water contact shadow directly beneath hull
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 8.6),
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, 0.11, 0.35);
    hullRoot.add(shadowPlane);

    // Crisp V-shaped bow wave foam streaks
    this.bowWaveGroup = new THREE.Group();
    this.bowWaveGroup.position.set(0, 0.14, 3.85);
    this.bowWaveMat = new THREE.MeshBasicMaterial({
      color: 0xf4fcff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wingGeo = new THREE.PlaneGeometry(0.45, 3.2);
    wingGeo.rotateX(-Math.PI / 2);
    const bowL = new THREE.Mesh(wingGeo, this.bowWaveMat);
    bowL.position.set(0.95, 0, -1.2);
    bowL.rotation.y = -0.46;
    this.bowWaveGroup.add(bowL);
    const bowR = new THREE.Mesh(wingGeo, this.bowWaveMat);
    bowR.position.set(-0.95, 0, -1.2);
    bowR.rotation.y = 0.46;
    this.bowWaveGroup.add(bowR);
    hullRoot.add(this.bowWaveGroup);

    // Main sculpted wooden hull (elongated along Z)
    const hullGeo = new THREE.BoxGeometry(2.35, 1.25, 5.4);
    const hull = new THREE.Mesh(hullGeo, this.hullMat);
    hull.position.set(0, 0.45, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    addInkEdges(hull);
    hullRoot.add(hull);

    // Horizontal wooden hull strake/plank accent band
    const strake = new THREE.Mesh(new THREE.BoxGeometry(2.43, 0.22, 5.42), plankAccentMat);
    strake.position.set(0, 0.52, 0);
    hullRoot.add(strake);

    // Pointed bow (+Z)
    const bowGeo = new THREE.ConeGeometry(1.58, 2.3, 4);
    bowGeo.rotateY(Math.PI / 4);
    bowGeo.rotateX(Math.PI / 2);
    const bow = new THREE.Mesh(bowGeo, this.hullMat);
    bow.scale.set(1.05, 0.56, 1.0);
    bow.position.set(0, 0.48, 3.6);
    bow.castShadow = true;
    addInkEdges(bow);
    hullRoot.add(bow);

    // Deck planking
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.16, 5.1), deckMat);
    deck.position.set(0, 1.08, 0.05);
    deck.receiveShadow = true;
    hullRoot.add(deck);

    // Raised stern / cozy harbor cabin (-Z) with warm glowing stern windows & lantern
    const stern = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.9, 1.85),
      toonMat(this.isPlayer ? 0x467988 : isBlue ? 0x5c8c99 : 0xb8523f)
    );
    stern.position.set(0, 1.48, -1.9);
    stern.castShadow = true;
    addInkEdges(stern);
    hullRoot.add(stern);

    // Warm stern lantern(s)
    const lanternPositions = this.isPlayer ? [-0.65, 0.65] : [0];
    const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
    for (const lx of lanternPositions) {
      const lBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.24), lanternMat);
      lBox.position.set(lx, 2.08, -2.85);
      hullRoot.add(lBox);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getSoftGlowTexture(),
          color: 0xffdf8c,
          transparent: true,
          opacity: this.isPlayer ? 0.9 : 0.6,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      glow.scale.set(this.isPlayer ? 2.1 : 1.5, this.isPlayer ? 2.1 : 1.5, 1);
      glow.position.set(lx, 2.08, -2.9);
      hullRoot.add(glow);
    }

    // Decorative side trim rail
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 5.3), trimMat);
    railL.position.set(1.18, 1.16, 0);
    addInkEdges(railL);
    hullRoot.add(railL);
    const railR = railL.clone();
    railR.position.x = -1.18;
    hullRoot.add(railR);

    // Bowsprit pointing forward
    const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 2.9, 6), darkWoodMat);
    bowsprit.rotation.x = Math.PI / 2 - 0.28;
    bowsprit.position.set(0, 1.32, 4.4);
    hullRoot.add(bowsprit);

    // Masts, Crow's Nest & Billowing Sails
    this.sails = [];
    const mastConfigs = [
      { z: 0.45, height: 5.7, sailW: 3.15, sailH: 2.85, sailY: 3.25, hasCrowsNest: true },
      { z: -1.4, height: 4.4, sailW: 2.35, sailH: 2.1, sailY: 2.8, hasCrowsNest: false },
    ];

    for (const m of mastConfigs) {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.15, m.height, 7),
        darkWoodMat
      );
      mast.position.set(0, 1.0 + m.height * 0.5, m.z);
      mast.castShadow = true;
      hullRoot.add(mast);

      // Crow's nest on main mast
      if (m.hasCrowsNest) {
        const nest = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.44, 7), darkWoodMat);
        nest.position.set(0, 5.35, m.z);
        addInkEdges(nest, 35);
        hullRoot.add(nest);
      }

      // Yardarm
      const yard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, m.sailW + 0.55, 6),
        darkWoodMat
      );
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, m.sailY + m.sailH * 0.48, m.z + 0.12);
      hullRoot.add(yard);

      // Curved billowing sail
      const sailGeo = new THREE.PlaneGeometry(m.sailW, m.sailH, 8, 6);
      const posAttr = sailGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const nx = x / (m.sailW * 0.5);
        const ny = y / (m.sailH * 0.5);
        const bulge = Math.cos(nx * 1.1) * Math.cos(ny * 1.2) * 0.72;
        posAttr.setZ(i, bulge);
      }
      sailGeo.computeVertexNormals();
      const sail = new THREE.Mesh(sailGeo, sailMat);
      sail.position.set(0, m.sailY, m.z + 0.22);
      sail.castShadow = true;
      addInkEdges(sail, 42);
      hullRoot.add(sail);
      this.sails.push(sail);
    }

    // Crisp rope rigging lines (shrouds & stays)
    const rigPts = [
      // Forestay from main mast top to bowsprit tip
      new THREE.Vector3(0, 6.2, 0.45), new THREE.Vector3(0, 1.9, 5.5),
      // Stay between main mast and mizzen mast
      new THREE.Vector3(0, 6.0, 0.45), new THREE.Vector3(0, 5.1, -1.4),
      // Backstay to stern
      new THREE.Vector3(0, 5.1, -1.4), new THREE.Vector3(0, 1.9, -2.7),
      // Main mast shrouds to port & starboard rails
      new THREE.Vector3(0, 5.3, 0.45), new THREE.Vector3(1.15, 1.2, 0.35),
      new THREE.Vector3(0, 5.3, 0.45), new THREE.Vector3(-1.15, 1.2, 0.35),
      // Mizzen mast shrouds
      new THREE.Vector3(0, 4.3, -1.4), new THREE.Vector3(1.1, 1.5, -1.5),
      new THREE.Vector3(0, 4.3, -1.4), new THREE.Vector3(-1.1, 1.5, -1.5),
    ];
    const rigGeo = new THREE.BufferGeometry().setFromPoints(rigPts);
    hullRoot.add(new THREE.LineSegments(rigGeo, RIGGING_MAT));

    // Top pennant flag
    const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.45, 3), trimMat);
    pennant.rotation.x = -Math.PI / 2;
    pennant.position.set(0, 6.65, -0.15);
    hullRoot.add(pennant);

    // Player flagship crisp cream-white water halo
    if (this.isPlayer) {
      const ringGeo = new THREE.RingGeometry(3.45, 3.85, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf5efe0,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(ringGeo, ringMat);
      halo.position.y = 0.16;
      group.add(halo);
    }

    // Dynamic broadside cannons container
    this.cannonGroup = new THREE.Group();
    hullRoot.add(this.cannonGroup);
    this._rebuildCannons();

    return group;
  }

  _rebuildCannons() {
    while (this.cannonGroup.children.length > 0) {
      this.cannonGroup.remove(this.cannonGroup.children[0]);
    }
    const count = this.getCannonCount();
    const span = Math.min(4.2, 1.4 + count * 0.45);
    for (let i = 0; i < count; i++) {
      const z = count === 1 ? 0 : -span * 0.5 + (i / (count - 1)) * span;
      // Port (+X in local ship frame) gunport + barrel
      const portGunport = new THREE.Mesh(GUNPORT_GEO, GUNPORT_MAT);
      portGunport.position.set(1.19, 0.88, z);
      this.cannonGroup.add(portGunport);
      const portBarrel = new THREE.Mesh(CANNON_BARREL_GEO, CANNON_MAT);
      portBarrel.position.set(1.36, 0.9, z);
      this.cannonGroup.add(portBarrel);

      // Starboard (-X in local ship frame) gunport + barrel
      const stbdGunport = new THREE.Mesh(GUNPORT_GEO, GUNPORT_MAT);
      stbdGunport.position.set(-1.19, 0.88, z);
      this.cannonGroup.add(stbdGunport);
      const stbdBarrel = new THREE.Mesh(CANNON_BARREL_GEO, CANNON_MAT);
      stbdBarrel.position.set(-1.36, 0.9, z);
      this.cannonGroup.add(stbdBarrel);
    }
  }

  _buildAimGuides() {
    this.aimGuides = new THREE.Group();
    this.aimGuides.position.set(this.position.x, 0.2, this.position.z);
    this.aimGuides.rotation.set(0, this.heading, 0);
    this.portGuideMat = new THREE.MeshBasicMaterial({
      color: 0x162b36,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.portLineMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.starboardGuideMat = new THREE.MeshBasicMaterial({
      color: 0x162b36,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.starboardLineMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.scene.add(this.aimGuides);
    this._rebuildAimGuides();
  }

  _rebuildAimGuides() {
    if (!this.aimGuides) return;
    while (this.aimGuides.children.length > 0) {
      const child = this.aimGuides.children[0];
      this.aimGuides.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.children) {
        for (const sub of child.children) {
          if (sub.geometry) sub.geometry.dispose();
        }
      }
    }
    const range = this.getCannonRange();
    const blastR = this.getBlastRadius();
    const arcSpan = 0.42; // ~24 deg broadside sector
    const innerR = 4.2;

    const buildSideGuide = (baseAngle, fillMat, lineMat, dirSign) => {
      // Soft filled sector showing cannon reach
      const sectorGeo = new THREE.RingGeometry(innerR, range, 24, 1, baseAngle - arcSpan * 0.5, arcSpan);
      sectorGeo.rotateX(-Math.PI / 2);
      this.aimGuides.add(new THREE.Mesh(sectorGeo, fillMat));

      // Crisp outer range arc rim
      const outerArcGeo = new THREE.RingGeometry(range - 0.55, range + 0.15, 28, 1, baseAngle - arcSpan * 0.5, arcSpan);
      outerArcGeo.rotateX(-Math.PI / 2);
      this.aimGuides.add(new THREE.Mesh(outerArcGeo, lineMat));

      // Side radial range lines
      for (const edgeSign of [-1, 1]) {
        const a = baseAngle + edgeSign * arcSpan * 0.5;
        const pts = [
          new THREE.Vector3(Math.cos(a) * innerR, 0.02, -Math.sin(a) * innerR),
          new THREE.Vector3(Math.cos(a) * range, 0.02, -Math.sin(a) * range),
        ];
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        this.aimGuides.add(new THREE.Line(lineGeo, lineMat));
      }

      // Predicted ocean blast-radius landing preview ring (moves with charge strength!)
      const previewGroup = new THREE.Group();
      const previewRingGeo = new THREE.RingGeometry(Math.max(0.5, blastR - 0.3), blastR, 24);
      previewRingGeo.rotateX(-Math.PI / 2);
      const previewRing = new THREE.Mesh(previewRingGeo, lineMat);
      previewRing.position.y = 0.03;
      previewGroup.add(previewRing);

      // Center dot inside predicted impact zone
      const dotGeo = new THREE.CircleGeometry(0.45, 12);
      dotGeo.rotateX(-Math.PI / 2);
      const dot = new THREE.Mesh(dotGeo, lineMat);
      dot.position.y = 0.03;
      previewGroup.add(dot);

      const initialDist = this.getAimRange(dirSign > 0 ? this.portAimPower : this.starboardAimPower);
      previewGroup.position.set(dirSign * initialDist, 0, 0);
      this.aimGuides.add(previewGroup);
      return previewGroup;
    };

    // Port (+X in local ship frame -> baseAngle 0)
    this.portPreviewGroup = buildSideGuide(0, this.portGuideMat, this.portLineMat, 1);
    // Starboard (-X in local ship frame -> baseAngle PI)
    this.starboardPreviewGroup = buildSideGuide(Math.PI, this.starboardGuideMat, this.starboardLineMat, -1);
  }

  _buildHealthBar() {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 16;
    this.hpCanvas = canvas;
    this.hpCtx = canvas.getContext('2d');
    this.hpTex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: this.hpTex, depthTest: false });
    this.hpBar = new THREE.Sprite(mat);
    this.hpBar.scale.set(4.2, 0.7, 1);
    this.hpBar.position.set(0, 7.6, 0);
    this.mesh.add(this.hpBar);
    this._updateHealthBar();
  }

  _updateHealthBar() {
    if (!this.hpCtx) return;
    const ctx = this.hpCtx;
    const w = this.hpCanvas.width;
    const h = this.hpCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const ratio = Math.max(0, this.hp / this.maxHp);
    ctx.fillStyle = 'rgba(6, 18, 34, 0.75)';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = this.team === 'blue' ? '#38bdf8' : ratio > 0.45 ? '#facc15' : '#ef4444';
    ctx.fillRect(3, 3, (w - 6) * ratio, h - 6);

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    this.hpTex.needsUpdate = true;
  }

  dispose() {
    for (const w of this.wakes) {
      this.scene.remove(w.mesh);
      w.mesh.material.dispose();
    }
    this.wakes = [];
    this.scene.remove(this.mesh);
    if (this.aimGuides) {
      this.scene.remove(this.aimGuides);
    }
    if (this.hpTex) this.hpTex.dispose();
  }
}
