import * as THREE from 'three';
import { BASE_SHIP_STATS } from './config.js';
import { sound } from './audio.js';
import { getSoftGlowTexture } from './environment.js';
import {
  createSplashCrown,
  getBubbleTexture,
  getSprayTexture,
} from './wakeVfx.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
  arbitraryTangent,
  computeBlastFalloff,
} from './planet.js';
import { SHADOW_RAY_COUNT } from './cover.js';
import { toonMat, addInkEdges } from './toon.js';

const BALL_GEO = new THREE.SphereGeometry(0.58, 10, 10);
const BOMBER_BALL_GEO = new THREE.SphereGeometry(0.88, 12, 12);
const BALL_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffdfa0).multiplyScalar(1.45), toneMapped: false });
const BOMBER_BALL_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff49a).multiplyScalar(1.65), toneMapped: false });
const GLOW_GEO = new THREE.SphereGeometry(1.05, 10, 10);
const GLOW_MAT = new THREE.MeshBasicMaterial({
  color: new THREE.Color(0xe86c36).multiplyScalar(1.2),
  transparent: true,
  opacity: 0.56,
  depthWrite: false,
  toneMapped: false,
});

const KEG_GEO = new THREE.CylinderGeometry(0.62, 0.68, 1.15, 9);
const KEG_BAND_GEO = new THREE.CylinderGeometry(0.71, 0.71, 0.24, 9);

const PARTICLE_GEO = new THREE.DodecahedronGeometry(0.46, 0);
const SPLINTER_GEO = new THREE.BoxGeometry(0.18, 0.12, 0.92);
const RING_GEO = new THREE.RingGeometry(0.72, 1.0, 28);
RING_GEO.rotateX(-Math.PI / 2);

let sharedSmokePuffTex = null;
function getSmokePuffTexture() {
  if (sharedSmokePuffTex) return sharedSmokePuffTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  const lobes = [
    { x: 64, y: 66, r: 40, a: 0.72 },
    { x: 44, y: 58, r: 28, a: 0.68 },
    { x: 84, y: 60, r: 27, a: 0.65 },
    { x: 58, y: 44, r: 26, a: 0.75 },
    { x: 74, y: 78, r: 24, a: 0.55 },
  ];
  for (const l of lobes) {
    const g = ctx.createRadialGradient(l.x - 4, l.y - 5, 2, l.x, l.y, l.r);
    g.addColorStop(0, `rgba(255, 252, 245, ${l.a})`);
    g.addColorStop(0.55, `rgba(218, 224, 230, ${l.a * 0.65})`);
    g.addColorStop(1, 'rgba(165, 178, 190, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }
  sharedSmokePuffTex = new THREE.CanvasTexture(c);
  return sharedSmokePuffTex;
}
const LANDING_OUTER_GEO = new THREE.RingGeometry(0.92, 1.0, 32);
LANDING_OUTER_GEO.rotateX(-Math.PI / 2);
const LANDING_APPROACH_GEO = new THREE.RingGeometry(0.78, 1.0, 32);
LANDING_APPROACH_GEO.rotateX(-Math.PI / 2);
const LANDING_SHADOW_GEO = new THREE.CircleGeometry(1.0, 24);
LANDING_SHADOW_GEO.rotateX(-Math.PI / 2);
const LANDING_DOT_GEO = new THREE.CircleGeometry(0.35, 12);
LANDING_DOT_GEO.rotateX(-Math.PI / 2);
const _reticleHotColor = new THREE.Color(0xfff6d6);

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

const VOLCANIC_VERT = /* glsl */ `
  varying vec2 vLocal;
  void main() {
    vLocal = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VOLCANIC_FRAG = /* glsl */ `
  uniform float uAge;
  uniform float uDuration;
  uniform float uSpreadTime;
  uniform float uMaxRadius;
  uniform float uSeed;
  varying vec2 vLocal;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float t = clamp(uAge / max(0.01, uDuration), 0.0, 1.0);
    float r = length(vLocal);
    float ang = atan(vLocal.y, vLocal.x);

    // Fast initial outward expansion to full upgraded blastRadius
    float expandEase = 1.0 - pow(1.0 - clamp(uAge / max(0.05, uSpreadTime), 0.0, 1.0), 3.0);
    float waveR = max(0.6, uMaxRadius * expandEase);
    float normR = r / waveR;

    // Radial flame streaks + organic volcanic turbulence
    vec2 dir = r > 0.001 ? vLocal / r : vec2(1.0, 0.0);
    float streakNoise = fbm(vec2(ang * 7.5 + uSeed, r * 0.34 - uAge * 5.2));
    float streakFine = fbm(vec2(ang * 19.0 - uSeed * 1.7, r * 0.72 - uAge * 7.5));
    float flameTurb = fbm(vLocal * 0.45 - dir * (uAge * 5.0) + uSeed);

    // Sharp jagged lava tendrils & dark soot pockets (high-contrast volcanic look)
    float jaggedEdge = 0.66 + 0.38 * streakNoise + 0.16 * streakFine;
    float edgeMask = 1.0 - smoothstep(jaggedEdge - 0.16, jaggedEdge + 0.05, normR);

    float fadeOut = 1.0 - smoothstep(0.30, 1.0, t);
    float innerHollow = smoothstep(0.05, 0.60, t) * (1.0 - smoothstep(0.10, 0.68, normR));
    float rawHeat =
      (1.0 - normR * 0.78) * 0.58 +
      pow(streakFine, 1.35) * 0.62 +
      flameTurb * 0.38 -
      innerHollow * 0.72;
    float heat = clamp(rawHeat, 0.0, 1.35);

    // Deep charred soot, crimson magma, rich orange flames, and a tight hot-gold core
    vec3 sootCol = vec3(0.03, 0.02, 0.015);
    vec3 lavaRed = vec3(0.75, 0.09, 0.01);
    vec3 flameOrange = vec3(1.55, 0.36, 0.03);
    vec3 coreGold = vec3(2.4, 1.25, 0.32);

    vec3 col = mix(sootCol, lavaRed, smoothstep(0.26, 0.50, heat));
    col = mix(col, flameOrange, smoothstep(0.50, 0.80, heat));
    col = mix(col, coreGold, smoothstep(0.90, 1.18, heat) * (1.0 - smoothstep(0.0, 0.42, t)));

    // Crisp ember rim at the expanding shockwave front
    float rimBand = smoothstep(0.68, 0.90, normR) * (1.0 - smoothstep(0.90, 1.06, normR));
    col += vec3(1.1, 0.28, 0.03) * rimBand * streakFine * (1.0 - smoothstep(0.15, 0.68, t));

    float alpha = edgeMask * fadeOut * smoothstep(0.10, 0.36, heat + 0.22);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha * 0.96);
  }
`;

function createVolcanicBlastVisual(scene, maxRadius) {
  const fanGeo = new THREE.BufferGeometry();
  fanGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(SHADOW_RAY_COUNT * 9), 3)
  );
  fanGeo.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array(SHADOW_RAY_COUNT * 6), 2)
  );
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uAge: { value: 0 },
      uDuration: { value: 1.05 },
      uSpreadTime: { value: 0.44 },
      uMaxRadius: { value: maxRadius },
      uSeed: { value: Math.random() * 40.0 },
    },
    vertexShader: VOLCANIC_VERT,
    fragmentShader: VOLCANIC_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(fanGeo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, fanGeo, mat };
}

function disposeVolcanicBlastVisual(scene, v) {
  if (!v) return;
  scene.remove(v.mesh);
  v.fanGeo.dispose();
  v.mat.dispose();
}

export class CombatSystem {
  constructor(scene, onShipSunk, onShake, onCoverSaved = null) {
    this.scene = scene;
    this.onShipSunk = onShipSunk;
    this.onShake = onShake;
    this.onCoverSaved = onCoverSaved;
    this.onHitStop = null;
    this.coverManager = null;
    this.modeHooks = null;
    this.deliveryManager = null;
    this.crazyDelivery = null;

    this.projectiles = [];
    this.pendingShots = [];
    this.floatingBombs = []; // Used when Debug Bomb Fuse > 0s
    this.blastFlashes = []; // Brief bright yellow shockwave flashes matching shadow polygon
    this.volcanicBlasts = []; // Shadow-clipped expanding volcanic flame carpets
    this.particles = [];
    this.rings = [];
    this.splashCrowns = [];
    // Reusable high-frequency combat VFX pools (avoids per-shot/per-blast mesh & shader churn!)
    this.vfxPools = {
      rings: [],
      particles: [],
      sprites: [],
      crowns: [],
      reticles: [],
    };
    this.vfxPoolCaps = {
      rings: 40,
      particles: 120,
      sprites: 120,
      crowns: 16,
      reticles: 48,
    };

    // Pool of 4 reusable dynamic combat flash lights (illuminates nearby swells & hulls without shader churn)
    this.flashLights = [];
    this.flashLightCursor = 0;
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffaa44, 0, 48, 1.4);
      light.visible = false;
      scene.add(light);
      this.flashLights.push({ light, age: 0, maxAge: 0.25, startIntensity: 0 });
    }
  }

  spawnFlashLight(pos, color = 0xff9b38, intensity = 38, distance = 48, duration = 0.28) {
    if (!pos || this.flashLights.length === 0) return;
    const slot = this.flashLights[this.flashLightCursor % this.flashLights.length];
    this.flashLightCursor++;
    slot.light.color.setHex(color);
    slot.light.distance = distance;
    slot.light.position.copy(pos);
    // Lift slightly off ocean surface so water normals catch crisp specular reflection
    if (isBoardMode()) {
      slot.light.position.y = Math.max(2.2, pos.y + 1.8);
    } else if (pos.lengthSq() > 1) {
      slot.light.position.addScaledVector(pos.clone().normalize(), 2.2);
    }
    slot.light.intensity = intensity;
    slot.light.visible = true;
    slot.startIntensity = intensity;
    slot.age = 0;
    slot.maxAge = Math.max(0.08, duration);
  }

  setCoverManager(cm) {
    this.coverManager = cm;
  }

  setModeHooks(hooks) {
    this.modeHooks = hooks || null;
  }

  setDeliveryManager(dm) {
    this.deliveryManager = dm;
  }

  setCrazyDelivery(cd) {
    this.crazyDelivery = cd;
  }

  checkBombFishContact(pos, radius) {
    if (this.modeHooks?.onBombFishContact) {
      return Boolean(this.modeHooks.onBombFishContact(pos, radius));
    }
    return Boolean(this.deliveryManager?.checkBombFishContact(pos, radius));
  }

  getTargetCargoPoints() {
    if (this.modeHooks?.onGetCargoPoints) {
      return this.modeHooks.onGetCargoPoints() || [];
    }
    if (this.deliveryManager?.active && this.deliveryManager.train?.length > 0) {
      return this.deliveryManager.train;
    }
    return [];
  }

  fireMortarShot({
    originPos,
    originUp,
    landPos,
    flightTime = 1.65,
    blastRadius = 7.5,
    damage = 14,
    team = 'yellow',
    owner = null,
    h0 = 3.2,
    peakHeightOverride = null,
    isFlaming = false,
  }) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const startDir = board ? UP_Y.clone() : originUp.clone().normalize();
    const startPosXZ = board
      ? new THREE.Vector3(originPos.x, 0, originPos.z)
      : startDir.clone().multiplyScalar(R);
    const landXZ = board
      ? new THREE.Vector3(landPos.x, 0, landPos.z)
      : landPos.clone().normalize().multiplyScalar(R);
    const landDir = board ? UP_Y.clone() : landXZ.clone().normalize();

    const dist = worldSurfaceDistance(startPosXZ, landXZ);
    const totalAngle = board ? 0 : Math.max(0.001, startDir.angleTo(landDir));
    const launchTan = worldTangentDirection(startPosXZ, startDir, landXZ) || new THREE.Vector3(1, 0, 0);
    const peakHeight = peakHeightOverride ?? Math.max(11, 10 + dist * 0.18);

    const group = new THREE.Group();
    const ballGeo = isFlaming ? new THREE.DodecahedronGeometry(0.95, 0) : BALL_GEO;
    const ballMesh = new THREE.Mesh(
      ballGeo,
      new THREE.MeshStandardMaterial({
        color: isFlaming ? 0x3b150e : 0x262930,
        roughness: isFlaming ? 0.55 : 0.35,
        metalness: isFlaming ? 0.15 : 0.78,
        emissive: isFlaming ? 0xff5a00 : 0xff4500,
        emissiveIntensity: isFlaming ? 2.1 : 0.45,
      })
    );
    ballMesh.scale.setScalar(isFlaming ? 1.35 : 1.35);
    group.add(ballMesh);

    if (isFlaming) {
      const aura = new THREE.Mesh(
        new THREE.SphereGeometry(1.55, 8, 8),
        new THREE.MeshBasicMaterial({
          color: 0xffa62b,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        })
      );
      group.add(aura);
    }

    const origin3D = board
      ? new THREE.Vector3(startPosXZ.x, h0, startPosXZ.z)
      : startDir.clone().multiplyScalar(R + h0);
    group.position.copy(origin3D);
    this.scene.add(group);

    const trailMax = 14;
    const trailPositions = new Float32Array(trailMax * 3);
    for (let i = 0; i < trailMax; i++) {
      trailPositions[i * 3] = origin3D.x;
      trailPositions[i * 3 + 1] = origin3D.y;
      trailPositions[i * 3 + 2] = origin3D.z;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailLine = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({ color: isFlaming ? 0xff9f1c : 0xff5a45, transparent: true, opacity: 0.92 })
    );
    this.scene.add(trailLine);

    const reticleColor = isFlaming ? 0xff5a2a : 0xff4433;
    const landingReticle = this._acquireLandingReticle(
      landXZ,
      landDir,
      board,
      R,
      blastRadius,
      reticleColor,
      false
    );
    const landingGroup = landingReticle.group;
    const landingMats = [];

    this.projectiles.push({
      mesh: group,
      trailLine,
      trailGeo,
      trailPositions,
      trailMax,
      landingGroup,
      landingReticle,
      landingFill: null,
      landingMats,
      blastWeb: null,
      board,
      isBomber: false,
      startPosXZ,
      landPos: landXZ,
      startDir,
      launchTan,
      landDir,
      totalAngle,
      flightTime,
      peakHeight,
      h0,
      pos: origin3D.clone(),
      curSurfacePos: startPosXZ.clone(),
      curDir: startDir.clone(),
      owner: owner || { isPlayer: false, team },
      team,
      damage,
      blastRadius,
      age: 0,
      trailSpawnAccum: 0,
    });

    this._spawnParticle(origin3D, startDir.clone().multiplyScalar(5.5), startDir, 0xff9436, 1.4, 0.28);
    sound.playCannon(0.14, 0);
  }

  notifyExternalBlast(pos, radius, isHostile = true, playerShip = null) {
    if (this.modeHooks?.onExternalBlast) {
      this.modeHooks.onExternalBlast(pos, radius, isHostile, playerShip);
    } else {
      this.deliveryManager?.handleBlast(pos, radius, isHostile, playerShip);
    }
  }

  isBlockedBySplash(blastPos, targetPos, ships, defenderTeam = 'blue') {
    if (!ships || ships.length === 0) return false;
    const dx = targetPos.x - blastPos.x;
    const dy = targetPos.y - blastPos.y;
    const dz = targetPos.z - blastPos.z;
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq < 0.01) return false;

    const tmp = new THREE.Vector3();
    for (const ship of ships) {
      if (ship.team !== defenderTeam || !ship.splashShields || ship.splashShields.length === 0) {
        continue;
      }
      for (const seg of ship.splashShields) {
        if (seg.age >= seg.maxAge * 0.95) continue;
        const sx = seg.position.x - blastPos.x;
        const sy = seg.position.y - blastPos.y;
        const sz = seg.position.z - blastPos.z;
        const t = Math.max(0, Math.min(1, (sx * dx + sy * dy + sz * dz) / lenSq));
        tmp.set(blastPos.x + dx * t, blastPos.y + dy * t, blastPos.z + dz * t);
        if (seg.position.distanceTo(tmp) <= seg.radius + 0.9) {
          return true;
        }
      }
    }
    return false;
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

  getActiveBombCount(ship) {
    let count = 0;
    for (const s of this.pendingShots) {
      if (s.ship === ship) count++;
    }
    for (const p of this.projectiles) {
      if (p.owner === ship) count++;
    }
    for (const b of this.floatingBombs) {
      if (b.owner === ship && !b.detonated) count++;
    }
    for (const vb of this.volcanicBlasts) {
      if (vb.owner === ship && vb.age < vb.spreadTime) count++;
    }
    return count;
  }

  dropTimeBomb(ship, fuseSeconds = 2.5) {
    if (!ship.alive || !ship.bomberMode || !ship.hasTimeBomb) return false;
    if (this.getActiveBombCount(ship) >= ship.getMaxActiveBombs()) return false;

    const board = isBoardMode();
    const R = getPlanetRadius();
    const fwd = ship.getForwardDir();
    const dropPos = ship.position.clone().addScaledVector(fwd, -2.4);
    if (board) {
      const B = getBoardHalfSize() - 2.2;
      dropPos.x = Math.max(-B, Math.min(B, dropPos.x));
      dropPos.z = Math.max(-B, Math.min(B, dropPos.z));
      dropPos.y = 0;
    } else {
      dropPos.normalize().multiplyScalar(R);
    }

    const landDir = board ? UP_Y.clone() : dropPos.clone().normalize();
    this._spawnFloatingKeg(
      {
        board,
        landPos: dropPos,
        landDir,
        blastRadius: ship.getBlastRadius(),
        damage: ship.getDamage(),
        owner: ship,
      },
      fuseSeconds,
      R
    );
    ship.activeBombs += 1;
    return true;
  }

  fireBroadside(ship, side, powerRatio = 1.0) {
    if (!ship.canFire(side)) return false;
    ship.triggerCooldown(side);
    if (ship.bomberMode) {
      ship.activeBombs += 1;
    }

    const isBow = side === 'bow';
    const count = isBow ? 1 : ship.getCannonCount();
    const span = ship.isIronclad ? 14.0 + count * 3.8 : Math.min(4.2, 1.4 + count * 0.45);
    const ironPatterns = ['linear', 'staggered', 'wedge', 'diagonal', 'ripple'];
    let shotPattern = BASE_SHIP_STATS.ironcladShotPattern || 'linear';
    if (ship.isIronclad && shotPattern === 'random') {
      shotPattern = ironPatterns[Math.floor(Math.random() * ironPatterns.length)];
    }

    for (let i = 0; i < count; i++) {
      const localZ = count === 1 ? 0 : -span * 0.5 + (i / (count - 1)) * span;
      const delay = isBow ? 0 : ship.isIronclad ? (shotPattern === 'ripple' ? i * 0.14 : 0) : i * 0.045;
      this.pendingShots.push({
        ship,
        side,
        localZ,
        index: i,
        spreadIndex: i - (count - 1) * 0.5,
        count,
        powerRatio,
        shotPattern,
        delay,
      });
    }

    if (ship.isPlayer) {
      if (isBow) {
        const bp = Math.max(0, Math.min(1, powerRatio));
        sound.playCannon(0.22 + bp * 0.28, 0);
        this.onShake?.(0.16 + bp * 0.42);
      } else {
        const sounds = Math.min(count, 4);
        for (let i = 0; i < sounds; i++) {
          sound.playCannon(0.26, i * 0.055);
        }
        this.onShake?.(0.22);
      }
    } else {
      sound.playCannon(0.08, 0);
    }
    return true;
  }

  _spawnCannonball(shot) {
    const { ship, side, localZ, index = 0, count = 1, spreadIndex, powerRatio = 1.0, shotPattern = 'linear' } = shot;
    if (!ship.alive) return;

    const board = isBoardMode();
    const R = getPlanetRadius();
    const isBomber = Boolean(ship.bomberMode);
    const isBow = side === 'bow';
    const up = ship.up.clone();
    const fwd = ship.getForwardDir();
    const broadDir = isBow ? fwd.clone() : side === 'port' ? ship.getPortDir() : ship.getStarboardDir();

    const ironFan = BASE_SHIP_STATS.ironcladFanSpread ?? 0.16;
    const fanAngle = isBow
      ? 0
      : ship.isIronclad
        ? spreadIndex * ironFan
        : spreadIndex * (isBomber ? 0.08 : 0.045) + (Math.random() - 0.5) * 0.04;
    const hSpeed = ship.getBallSpeed();
    const baseTargetRange = ship.getAimRange(powerRatio);
    let arcDist;
    if (isBow) {
      arcDist = baseTargetRange;
    } else if (ship.isIronclad) {
      const spread = BASE_SHIP_STATS.ironcladPatternSpread ?? 0.26;
      let distMult = 1.0;
      if (shotPattern === 'staggered') {
        distMult = index % 2 === 0 ? 1 - spread : 1 + spread;
      } else if (shotPattern === 'wedge' && count > 1) {
        const edgeRatio = Math.abs(spreadIndex) / ((count - 1) * 0.5);
        distMult = 1 + spread * (1 - 2 * edgeRatio);
      } else if (shotPattern === 'diagonal' && count > 1) {
        const t = index / (count - 1);
        distMult = 1 + spread * (2 * t - 1);
      }
      arcDist = Math.max(6.0, baseTargetRange * distMult);
    } else {
      arcDist = baseTargetRange * (isBomber ? 0.98 + Math.random() * 0.04 : 0.94 + Math.random() * 0.12);
    }
    const flightTime = Math.max(0.45, arcDist / hSpeed);
    const peakHeight = Math.min(19, (isBomber ? 4.5 : isBow ? 3.8 : 3.2) + arcDist * 0.16);
    const h0 = isBow ? 1.55 : 1.15;

    let startDir;
    let launchTan;
    let totalAngle = 0;
    let startPosXZ;
    let originPos;
    let landDir;
    let landPos;
    const muzzleFwd = isBow ? 4.2 : localZ;
    const muzzleSide = isBow ? 0 : 1.55;

    if (board) {
      startDir = UP_Y.clone();
      landDir = UP_Y.clone();
      startPosXZ = new THREE.Vector3(
        ship.position.x + fwd.x * muzzleFwd + broadDir.x * muzzleSide,
        0,
        ship.position.z + fwd.z * muzzleFwd + broadDir.z * muzzleSide
      );
      originPos = new THREE.Vector3(startPosXZ.x, h0, startPosXZ.z);
      launchTan = broadDir
        .clone()
        .applyAxisAngle(UP_Y, fanAngle)
        .addScaledVector(fwd, isBow ? 0 : (ship.speed * 0.25) / Math.max(1, hSpeed));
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
        .addScaledVector(fwd, muzzleFwd / R)
        .addScaledVector(broadDir, muzzleSide / R)
        .normalize();
      launchTan = broadDir
        .clone()
        .applyAxisAngle(up, fanAngle)
        .addScaledVector(fwd, isBow ? 0 : (ship.speed * 0.25) / Math.max(1, hSpeed));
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
    const bowPwr = isBow ? Math.max(0, Math.min(1, powerRatio)) : 0;
    const bowColor = bowPwr > 0.8 ? 0xff8c2b : bowPwr > 0.45 ? 0xfef08a : 0x38f8ff;
    const ballHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: isBomber ? 0xfde047 : isBow ? bowColor : 0xffb347,
        transparent: true,
        opacity: isBow ? 0.96 : 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const bowChargeScale = isBow ? 0.95 + bowPwr * 1.35 : 1.0;
    ballHalo.scale.set((isBomber ? 3.8 : 2.9) * bowChargeScale, (isBomber ? 3.8 : 2.9) * bowChargeScale, 1);
    group.add(ballHalo);
    group.scale.setScalar((BASE_SHIP_STATS.cannonScale || 1.0) * bowChargeScale);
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
      color: isBomber ? 0xfacc15 : isBow ? bowColor : 0xff9436,
      transparent: true,
      opacity: 0.9,
    });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    this.scene.add(trailLine);

    const blastRadius = ship.getBlastRadius();

    // In Bomber Mode, display the live shadow-cast Yellow Spiderweb on the water!
    let landingGroup = null;
    let landingReticle = null;
    let fillDisc = null;
    let landingMats = [];
    let blastWeb = null;

    if (isBomber && this.coverManager) {
      const showGrid = Boolean(BASE_SHIP_STATS.debugBlastGrid);
      blastWeb = createBlastWebVisual(this.scene, ship.isPlayer);
      const shadowData = this.coverManager.computeBlastShadow(landPos, blastRadius, false);
      this.coverManager.updateBlastWebGeometries(
        landPos,
        shadowData,
        blastWeb.fanGeo,
        blastWeb.webLineGeo,
        0.25,
        showGrid
      );
      if (!showGrid) {
        blastWeb.fanMat.opacity = 0.08;
        blastWeb.webLineMat.opacity = 0.58;
      }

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
      landingReticle = this._acquireLandingReticle(
        landPos,
        landDir,
        board,
        R,
        blastRadius,
        reticleColor,
        ship.isPlayer
      );
      landingGroup = landingReticle.group;
      landingMats = [];
    }

    this.projectiles.push({
      mesh: group,
      trailLine,
      trailGeo,
      trailPositions,
      trailMax,
      landingGroup,
      landingReticle,
      landingFill: fillDisc,
      landingMats,
      blastWeb,
      board,
      isBomber,
      isBow,
      bowPower: bowPwr,
      bowColor,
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
      damage: isBow
        ? Math.round(ship.getDamage() * (1.0 + bowPwr * 1.4))
        : ship.getDamage(),
      blastRadius: isBow ? blastRadius * (1.0 + bowPwr * 0.85) : blastRadius,
      age: 0,
      trailSpawnAccum: 0,
    });

    // Tactile naval recoil roll away from the firing broadside
    if (typeof ship.heelAngle === 'number') {
      const recoilKick = isBow
        ? -(0.08 + bowPwr * 0.22)
        : (side === 'port' ? -1 : 1) * (ship.isIronclad ? 0.08 : 0.14);
      ship.heelAngle = Math.max(-0.42, Math.min(0.42, ship.heelAngle + recoilKick));
    }

    // Gunport muzzle flash: HDR flash bloom + dynamic ocean/hull flash light + billowing gunsmoke
    const sideTan = new THREE.Vector3().crossVectors(startDir, launchTan).normalize();
    if (index === 0) {
      this.spawnFlashLight(
        originPos,
        isBow ? bowColor : 0xffb347,
        isBow ? 28 + bowPwr * 48 : ship.isPlayer ? 32 : 18,
        isBow ? 30 + bowPwr * 30 : 34,
        isBow ? 0.22 + bowPwr * 0.18 : 0.2
      );
      if (isBow) {
        this._spawnRing(startPosXZ, 0.8, 3.8 + bowPwr * 7.2, bowColor, 0.92, 0.36 + bowPwr * 0.22, R);
      }
    }
    const muzzleSprite = this._spawnSpriteParticle(
      originPos.clone().addScaledVector(launchTan, 0.7),
      launchTan.clone().multiplyScalar(isBow ? 3.2 + bowPwr * 3.0 : 2.4),
      startDir,
      getSoftGlowTexture(),
      isBow ? bowColor : 0xffdc88,
      isBow ? 2.6 + bowPwr * 4.4 : 2.8,
      isBow ? 0.18 + bowPwr * 0.16 : 0.16,
      0,
      { additive: true, grow: isBow, startOpacity: 0.96 }
    );
    if (muzzleSprite) muzzleSprite.mesh.material.toneMapped = false;

    this._spawnParticle(
      originPos,
      launchTan.clone().multiplyScalar(6.4).addScaledVector(startDir, 0.8),
      startDir,
      0xffe49e,
      1.1,
      0.19
    );
    const smokeTex = getSmokePuffTexture();
    for (let s = 0; s < 4; s++) {
      const smokeVel = launchTan
        .clone()
        .multiplyScalar(2.8 + Math.random() * 2.8)
        .addScaledVector(startDir, 1.5 + Math.random() * 1.4)
        .addScaledVector(sideTan, (Math.random() - 0.5) * 2.1);
      this._spawnSpriteParticle(
        originPos.clone().addScaledVector(launchTan, 0.4 + s * 0.28),
        smokeVel,
        startDir,
        smokeTex,
        s === 0 ? 0xffe4c4 : 0xe9eef0,
        1.45 + Math.random() * 0.85,
        0.72 + Math.random() * 0.38,
        0,
        { grow: true, startOpacity: 0.72, drag: 2.2 }
      );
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
      const showGrid = Boolean(BASE_SHIP_STATS.debugBlastGrid);
      const shadowData = this.coverManager.computeBlastShadow(proj.landPos, proj.blastRadius, false);
      this.coverManager.updateBlastWebGeometries(
        proj.landPos,
        shadowData,
        blastWeb.fanGeo,
        blastWeb.webLineGeo,
        0.25,
        showGrid
      );
      if (!showGrid) {
        blastWeb.fanMat.opacity = 0.08;
        blastWeb.webLineMat.opacity = 0.62;
      }
    }

    sound.playSplash(0.75);
    this._spawnSplashVisual(proj.landPos, 3.6, R, false);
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

      if (BASE_SHIP_STATS.debugBlastGrid) {
        // Debug mode: bright yellow-gold shadow-clipped radial grid flash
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
          0.29,
          true
        );
        this.blastFlashes.push({ web: flashWeb, age: 0, maxAge: 0.42 });
      } else {
        // Actual Volcanic Explosion visualization scaled to upgraded blastRadius & clipped by cover!
        this._spawnVolcanicExplosion(landPos, blastRadius, shadowData, R, owner);
      }
    }

    if (BASE_SHIP_STATS.debugBlastGrid || !shadowData) {
      // Central fiery water plume
      this._spawnSplashVisual(landPos, Math.min(10, blastRadius * 0.55), R, true);
    }

    const bomberDmg = baseDamage * 1.75;

    // Damage ALL ships in the unshadowed blast zone — INCLUDING SELF-DAMAGE!
    for (const s of allShips) {
      if (!s.alive) continue;
      if (shadowData && this.coverManager) {
        const res = this.coverManager.testPointInBlast(landPos, shadowData, s.position, s.radius);
        if (res.hit) {
          const falloff = computeBlastFalloff(res.dist, blastRadius, s.radius);
          const sunk = s.takeDamage(bomberDmg * falloff);
          if (sunk) this._triggerShipSink(s, s === owner ? null : owner, R);
        } else if (res.blockedByCover && s.isPlayer) {
          this.onCoverSaved?.();
        }
      } else {
        const dist = worldSurfaceDistance(s.position, landPos);
        if (dist <= blastRadius + s.radius) {
          const falloff = computeBlastFalloff(dist, blastRadius, s.radius);
          const sunk = s.takeDamage(bomberDmg * falloff);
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

    const playerShip = allShips.find((s) => s.isPlayer) || null;
    if (this.modeHooks?.onBlast) {
      this.modeHooks.onBlast(landPos, blastRadius, baseDamage, 'yellow', playerShip);
    } else if (this.deliveryManager) {
      this.deliveryManager.handleBlast(landPos, blastRadius, true, playerShip);
    }
  }

  update(dt, ships, monsters = null) {
    const R = getPlanetRadius();
    for (const s of ships) {
      if (s.bomberMode) {
        s.activeBombs = this.getActiveBombCount(s);
      }
    }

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
        const showGrid = Boolean(BASE_SHIP_STATS.debugBlastGrid);
        // Recompute shadow every frame so swimming Sea Turtles & drifting Icebergs carve a live moving safe wedge!
        const shadowData = this.coverManager.computeBlastShadow(p.landPos, p.blastRadius, false);
        this.coverManager.updateBlastWebGeometries(
          p.landPos,
          shadowData,
          p.blastWeb.fanGeo,
          p.blastWeb.webLineGeo,
          0.25,
          showGrid
        );
        p.blastWeb.fanMat.opacity = showGrid
          ? (p.owner.isPlayer ? 0.18 : 0.14) + u * 0.16
          : (p.owner.isPlayer ? 0.06 : 0.05) + u * 0.06;
        p.blastWeb.webLineMat.opacity = showGrid ? 0.9 : 0.45 + u * 0.35;
      }
      if (p.landingGroup) {
        if (p.board) {
          p.landingGroup.position.set(p.landPos.x, 0.25, p.landPos.z);
        } else {
          p.landingGroup.position.copy(p.landDir).multiplyScalar(R + 0.25);
        }
        if (p.landingReticle) {
          this._updateLandingReticle(p.landingReticle, p.blastRadius, u);
        } else if (p.landingFill) {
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
      if (p.trailSpawnAccum >= 0.036) {
        p.trailSpawnAccum = 0;
        const isSmoke = Math.random() < 0.55;
        if (isSmoke) {
          this._spawnSpriteParticle(
            p.pos,
            p.curDir.clone().multiplyScalar(0.65),
            p.curDir,
            getSmokePuffTexture(),
            p.isBomber ? 0xffefc2 : 0xe4eaed,
            p.isBomber ? 1.25 : 0.92,
            0.36,
            0,
            { grow: true, startOpacity: 0.44, drag: 1.5 }
          );
        } else {
          this._spawnParticle(
            p.pos,
            p.curDir.clone().multiplyScalar(0.45),
            p.curDir,
            p.isBomber ? 0xfef08a : 0xffa940,
            0.48,
            0.24
          );
        }
      }

      // Drift Splash Shield intercepts incoming bombs & cannonballs!
      let impacted = false;
      if (alt <= 5.5 && p.age > 0.08) {
        for (const ship of ships) {
          if (ship.team === p.team || !ship.splashShields || ship.splashShields.length === 0) continue;
          for (const sp of ship.splashShields) {
            if (sp.age >= sp.maxAge * 0.95) continue;
            if (worldSurfaceDistance(p.curSurfacePos, sp.position) <= sp.radius + 0.95) {
              sound.playSplash(0.75);
              this._spawnSplashVisual(p.curSurfacePos, 2.8, R, false);
              if (ship.isPlayer) this.onCoverSaved?.();
              impacted = true;
              break;
            }
          }
          if (impacted) break;
        }
      }

      // Direct hull / monster hit check (in normal modes; in Bomber mode shots arc to landPos so cover math governs!)
      if (!impacted && !p.isBomber && alt <= 3.6 && p.age > 0.12) {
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
        if (!impacted && p.team === 'blue') {
          const hitMode = this.modeHooks?.onDirectHit
            ? this.modeHooks.onDirectHit(p.curSurfacePos, p.damage, p.team)
            : this.crazyDelivery?.checkDirectHit(p.curSurfacePos, p.damage);
          if (hitMode) {
            this._spawnSplashVisual(p.curSurfacePos, p.blastRadius * 0.7, R);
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
        if (p.landingReticle) {
          this._releaseLandingReticle(p.landingReticle);
        } else if (p.landingGroup) {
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
        const showGrid = Boolean(BASE_SHIP_STATS.debugBlastGrid);
        const shadowData = this.coverManager.computeBlastShadow(b.pos, b.blastRadius, false);
        this.coverManager.updateBlastWebGeometries(
          b.pos,
          shadowData,
          b.blastWeb.fanGeo,
          b.blastWeb.webLineGeo,
          0.25,
          showGrid
        );
        b.blastWeb.fanMat.opacity = showGrid ? 0.18 + pulse * 0.16 : 0.06 + pulse * 0.08;
        b.blastWeb.webLineMat.opacity = showGrid ? 0.9 : 0.55 + pulse * 0.35;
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

    // Update Volcanic Explosions
    for (let i = this.volcanicBlasts.length - 1; i >= 0; i--) {
      const vb = this.volcanicBlasts[i];
      vb.age += dt;
      if (vb.age >= vb.maxAge) {
        disposeVolcanicBlastVisual(this.scene, vb.carpet);
        if (vb.coreSprite) {
          this.scene.remove(vb.coreSprite);
          vb.coreSprite.material.dispose();
        }
        this.volcanicBlasts.splice(i, 1);
      } else {
        vb.carpet.mat.uniforms.uAge.value = vb.age;
        if (vb.coreSprite) {
          const ct = Math.min(1, vb.age / 0.48);
          const s = vb.blastRadius * (0.45 + ct * 0.75);
          vb.coreSprite.scale.set(s, s, 1);
          vb.coreSprite.material.opacity = Math.max(0, 1 - ct * 1.15);
        }
      }
    }

    // Update pooled dynamic combat flash lights
    for (const slot of this.flashLights) {
      if (!slot.light.visible) continue;
      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.light.intensity = 0;
        slot.light.visible = false;
      } else {
        const rem = 1 - slot.age / slot.maxAge;
        slot.light.intensity = slot.startIntensity * rem * rem;
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this._releaseParticle(pt);
        this.particles.splice(i, 1);
      } else {
        if (pt.gravity > 0) {
          pt.vel.addScaledVector(pt.upDir, -pt.gravity * dt);
        }
        if (pt.drag > 0) {
          pt.vel.multiplyScalar(Math.max(0, 1 - pt.drag * dt));
        }
        pt.mesh.position.addScaledVector(pt.vel, dt);
        if (pt.rotVel) {
          pt.mesh.rotation.x += pt.rotVel.x * dt;
          pt.mesh.rotation.y += pt.rotVel.y * dt;
          pt.mesh.rotation.z += pt.rotVel.z * dt;
        }
        const t = pt.age / pt.maxAge;
        const scale = pt.startScale * (pt.grow ? 1 + t * 1.45 : 1 - t * 0.65);
        pt.mesh.scale.setScalar(Math.max(0.05, scale));
        pt.mesh.material.opacity = (1 - t) * pt.startOpacity;
      }
    }

    // Update expanding ocean splash rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this._releaseRing(r);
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

    // Update 3D translucent splash crowns
    for (let i = this.splashCrowns.length - 1; i >= 0; i--) {
      const sc = this.splashCrowns[i];
      sc.age += dt;
      if (sc.age >= sc.maxAge) {
        this._releaseCrown(sc);
        this.splashCrowns.splice(i, 1);
      } else {
        const t = sc.age / sc.maxAge;
        sc.mat.uniforms.uTime.value += dt;
        sc.mat.uniforms.uProgress.value = t;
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
    this.spawnFlashLight(proj.pos, 0xff8c2b, 42, 42, 0.26);
    const hitGlow = this._spawnSpriteParticle(
      proj.pos,
      up.clone().multiplyScalar(1.2),
      up,
      getSoftGlowTexture(),
      0xffbe55,
      4.2,
      0.24,
      0,
      { additive: true, grow: true, startOpacity: 0.92 }
    );
    if (hitGlow) hitGlow.mesh.material.toneMapped = false;

    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3.2 + Math.random() * 5.6;
      const vel = up
        .clone()
        .multiplyScalar(3.4 + Math.random() * 5.2)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      if (i < 5) {
        // Tumbling wooden hull splinters!
        this._spawnSplinter(proj.pos, vel, up, hitShip.isIronclad ? 0x64748b : 0x8f5b34, 0.95 + Math.random() * 0.55, 0.75 + Math.random() * 0.25);
      } else {
        this._spawnParticle(
          proj.pos,
          vel,
          up,
          i % 2 === 0 ? 0xff7b1c : 0xffe066,
          0.72,
          0.52,
          14
        );
      }
    }

    if (proj.isBow) {
      const bp = proj.bowPower || 0;
      const bc = proj.bowColor || 0x38f8ff;
      this.onShake?.(0.18 + bp * 0.5);
      this.onHitStop?.(0.036 + bp * 0.028);
      this.spawnFlashLight(proj.curSurfacePos, bc, 42 + bp * 54, 46 + bp * 36, 0.3 + bp * 0.25);
      this._spawnRing(proj.curSurfacePos, 1.2, proj.blastRadius * 1.15, bc, 0.95, 0.45 + bp * 0.25, R);
      if (bp > 0.45) {
        this._spawnRing(proj.curSurfacePos, 0.8, proj.blastRadius * 0.78, 0xffffff, 0.88, 0.34 + bp * 0.16, R);
      }
    }
    this._applySplashDamage(proj, proj.curSurfacePos, allShips, hitShip, monsters, R);
    this._spawnSplashVisual(proj.curSurfacePos, proj.blastRadius * 0.85, R);
  }

  _handleOceanExplosion(proj, allShips, monsters, R) {
    const scaleFactor = proj.blastRadius / 4.2;
    sound.playSplash(scaleFactor);
    if (proj.isBow) {
      const bp = proj.bowPower || 0;
      const bc = proj.bowColor || 0x38f8ff;
      this.onShake?.(0.16 + bp * 0.55);
      this.spawnFlashLight(proj.landPos, bc, 40 + bp * 58, 48 + bp * 38, 0.32 + bp * 0.24);
      this._spawnRing(proj.landPos, 1.2, proj.blastRadius * 1.15, bc, 0.95, 0.48 + bp * 0.25, R);
      if (bp > 0.45) {
        this._spawnRing(proj.landPos, 0.8, proj.blastRadius * 0.78, 0xffffff, 0.88, 0.36 + bp * 0.18, R);
      }
    } else if (proj.owner.isPlayer && scaleFactor >= 1.35) {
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
        if (this.isBlockedBySplash(impactPos, ship.position, allShips, ship.team)) {
          if (ship.isPlayer) this.onCoverSaved?.();
          continue;
        }
        const falloff = computeBlastFalloff(dist, r, ship.radius);
        const sunk = ship.takeDamage(proj.damage * falloff);
        if (sunk) {
          this._triggerShipSink(ship, proj.owner, R);
        }
      }
    }
    if (monsters && proj.team === 'blue') {
      monsters.damageInRadius(impactPos, r, proj.damage, allShips, this, proj.owner.isPlayer);
    }
    const playerShip = allShips.find((s) => s.isPlayer) || null;
    if (proj.owner?.isPlayer && this.modeHooks?.onPlayerBlast) {
      this.modeHooks.onPlayerBlast(impactPos, r, proj.damage, proj.owner, allShips, monsters, proj);
    }
    if (this.modeHooks?.onBlast) {
      this.modeHooks.onBlast(impactPos, r, proj.damage, proj.team, playerShip);
    } else {
      if (this.deliveryManager && proj.team === 'yellow') {
        this.deliveryManager.handleBlast(impactPos, r, true, playerShip);
      }
      if (this.crazyDelivery && proj.team === 'blue') {
        this.crazyDelivery.handleBlast(impactPos, r, proj.damage);
      }
    }
  }

  spawnMonsterSplash(impactPosOrDir, blastRadius, fiery = false) {
    this._spawnSplashVisual(impactPosOrDir, blastRadius, getPlanetRadius(), fiery);
  }

  spawnNeonRing(pos, startR, endR, colorHex = 0x22d3ee, opacity = 0.9, duration = 0.55) {
    this._spawnRing(pos, startR, endR, colorHex, opacity, duration, getPlanetRadius());
  }

  spawnNeonBurst(pos, colorHex = 0x22d3ee, count = 10) {
    if (!pos) return;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = board ? UP_Y.clone() : pos.clone().normalize();
    const origin = board ? new THREE.Vector3(pos.x, 1.0, pos.z) : up.clone().multiplyScalar(R + 1.0);
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    this.spawnFlashLight(origin, colorHex, 42, 40, 0.28);
    for (let i = 0; i < count; i++) {
      const a = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.45;
      const spd = 3.5 + Math.random() * 6.5;
      const vel = up
        .clone()
        .multiplyScalar(3.5 + Math.random() * 6.0)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      this._spawnParticle(origin, vel, up, colorHex, 0.55 + Math.random() * 0.45, 0.42 + Math.random() * 0.22, 12);
    }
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
    this.spawnFlashLight(pos, 0x38f8ff, 72, 68, 0.55);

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
    if (originShip.isPlayer) {
      if (this.modeHooks?.onWaveBlast) {
        this.modeHooks.onWaveBlast(pos, waveRadius, waveDamage, originShip);
      } else if (this.crazyDelivery) {
        this.crazyDelivery.handleBlast(pos, waveRadius, waveDamage);
      }
    }
  }

  _triggerShipSink(ship, killer, R) {
    sound.playSink();
    this.onShake?.(0.45);
    this.onHitStop?.(0.068);
    this.spawnFlashLight(ship.position, 0xff7b20, 66, 58, 0.52);
    this._spawnSplashVisual(ship.position, 8.8, R, true);

    const up = ship.up;
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const origin = isBoardMode()
      ? new THREE.Vector3(ship.position.x, 1.5, ship.position.z)
      : up.clone().multiplyScalar(R + 1.5);
    const smokeTex = getSmokePuffTexture();

    // Blazing HDR ignition bloom on ship destruction
    const sinkGlow = this._spawnSpriteParticle(
      origin,
      up.clone().multiplyScalar(1.6),
      up,
      getSoftGlowTexture(),
      0xff9c38,
      7.2,
      0.38,
      0,
      { additive: true, grow: true, startOpacity: 0.95 }
    );
    if (sinkGlow) sinkGlow.mesh.material.toneMapped = false;

    // Billowing warm-to-charcoal smoke plume column
    for (let s = 0; s < 8; s++) {
      const a = Math.random() * Math.PI * 2;
      const vel = up
        .clone()
        .multiplyScalar(3.5 + Math.random() * 4.2)
        .addScaledVector(t1, Math.cos(a) * (1.2 + Math.random() * 2.4))
        .addScaledVector(t2, Math.sin(a) * (1.2 + Math.random() * 2.4));
      this._spawnSpriteParticle(
        origin.clone().addScaledVector(up, s * 0.22),
        vel,
        up,
        smokeTex,
        s < 3 ? 0xffb366 : 0x5c5856,
        2.1 + Math.random() * 1.4,
        0.95 + Math.random() * 0.5,
        0,
        { grow: true, startOpacity: 0.8, drag: 1.4 }
      );
    }

    // Tumbling wooden planks & incandescent sparks
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3.2 + Math.random() * 7.5;
      const vel = up
        .clone()
        .multiplyScalar(4.5 + Math.random() * 7.2)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      if (i < 8) {
        this._spawnSplinter(origin, vel, up, ship.isIronclad ? 0x475569 : 0x7c4a27, 1.25 + Math.random() * 0.65, 1.05 + Math.random() * 0.35);
      } else {
        this._spawnParticle(
          origin,
          vel,
          up,
          i % 2 === 0 ? 0xff5a1f : 0xffe066,
          0.95,
          0.78,
          13
        );
      }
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
      ? new THREE.Vector3(impactPosOrDir.x, 0.16, impactPosOrDir.z)
      : up.clone().multiplyScalar(R + 0.16);

    const power = 0.7 + blastRadius * 0.14;
    // Wind Waker cel impact puff ring: chunky cream-white smoke spheres + bright starburst core
    if (fiery || blastRadius > 5.0) {
      const puffCount = fiery ? 7 : 5;
      for (let p = 0; p < puffCount; p++) {
        const pa = (p / puffCount) * Math.PI * 2 + Math.random() * 0.35;
        const puffPos = basePos
          .clone()
          .addScaledVector(up, 0.45 + Math.random() * 0.35)
          .addScaledVector(t1, Math.cos(pa) * 0.9 * power)
          .addScaledVector(t2, Math.sin(pa) * 0.9 * power);
        const puffVel = up
          .clone()
          .multiplyScalar(2.4 + Math.random() * 2.0)
          .addScaledVector(t1, Math.cos(pa) * 3.8 * power)
          .addScaledVector(t2, Math.sin(pa) * 3.8 * power);
        this._spawnParticle(
          puffPos,
          puffVel,
          up,
          fiery && p % 2 === 0 ? 0xffefb0 : 0xfdfcf5,
          (fiery ? 1.15 : 0.85) * power,
          0.42 + Math.random() * 0.16,
          4.5
        );
      }
      if (fiery) {
        const star = this._spawnSpriteParticle(
          basePos.clone().addScaledVector(up, 0.9),
          up.clone().multiplyScalar(0.8),
          up,
          getSoftGlowTexture(),
          0xfff6c4,
          4.8 * power,
          0.19,
          0,
          { additive: true, grow: true, startOpacity: 0.98 }
        );
        if (star) star.mesh.material.toneMapped = false;
      }
    }
    if (fiery) {
      this.spawnFlashLight(basePos, 0xff8428, 48 + blastRadius * 2.2, 52, 0.36);
    } else {
      const crownScale = Math.max(0.65, blastRadius * 0.3);
      let crown = this.vfxPools.crowns.pop();
      if (crown) {
        crown.mesh.scale.setScalar(crownScale);
        crown.mat.uniforms.uTime.value = 0;
        crown.mat.uniforms.uProgress.value = 0;
        crown.mesh.visible = true;
      } else {
        crown = createSplashCrown(crownScale);
        this.scene.add(crown.mesh);
      }
      crown.mesh.position.copy(basePos);
      if (!board) {
        crown.mesh.quaternion.setFromUnitVectors(UP_Y, up);
      } else {
        crown.mesh.quaternion.identity();
      }
      this.splashCrowns.push({
        mesh: crown.mesh,
        mat: crown.mat,
        age: 0,
        maxAge: 0.76,
      });
      // Soft rising sea-mist core inside water geyser for extra volumetric depth
      this._spawnSpriteParticle(
        basePos.clone().addScaledVector(up, 0.6),
        up.clone().multiplyScalar(4.8 * power),
        up,
        getSmokePuffTexture(),
        0xeafbff,
        1.7 * power,
        0.64,
        8.5,
        { grow: true, startOpacity: 0.62, drag: 1.8 }
      );
    }

    const sprayTex = getSprayTexture();
    const bubbleTex = getBubbleTexture();
    const count = Math.min(22, Math.floor(8 + blastRadius * 1.4));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spread = (1.6 + Math.random() * 3.8) * power;
      const isFire = fiery || (blastRadius > 5.2 && i < count * 0.28);
      const isBubble = !isFire && i % 2 === 0;
      const pos = basePos
        .clone()
        .addScaledVector(up, 0.35 + Math.random() * 0.6)
        .addScaledVector(t1, (Math.random() - 0.5) * 1.1)
        .addScaledVector(t2, (Math.random() - 0.5) * 1.1);
      const vel = up
        .clone()
        .multiplyScalar((isBubble ? 5.2 : 4.4) + Math.random() * 5.2 * power)
        .addScaledVector(t1, Math.cos(a) * spread)
        .addScaledVector(t2, Math.sin(a) * spread);

      if (isFire) {
        this._spawnParticle(
          pos,
          vel,
          up,
          0xff9436,
          0.65 + power * 0.35,
          0.6 + Math.random() * 0.3,
          16
        );
      } else {
        this._spawnSpriteParticle(
          pos,
          vel,
          up,
          isBubble ? bubbleTex : sprayTex,
          isBubble ? 0xe0fbff : 0xffffff,
          (isBubble ? 0.8 + Math.random() * 0.85 : 1.1 + Math.random() * 1.25) * Math.min(1.4, power * 0.8),
          (isBubble ? 0.62 : 0.48) + Math.random() * 0.28,
          isBubble ? 10.5 : 16.5
        );
      }
    }
  }

  _spawnVolcanicExplosion(landPos, blastRadius, shadowData, R, owner = null) {
    const board = isBoardMode();
    const up = board ? UP_Y.clone() : landPos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const basePos = board
      ? new THREE.Vector3(landPos.x, 0.28, landPos.z)
      : up.clone().multiplyScalar(R + 0.28);

    const sizeFactor = Math.max(0.65, blastRadius / 16.5);
    const spreadSpeed = Math.max(0.2, BASE_SHIP_STATS.bomberSpreadSpeed || 1.0);
    const spreadTime = 0.44 / spreadSpeed;
    const duration = Math.max(0.75, spreadTime + 0.55 + Math.min(0.35, sizeFactor * 0.16));

    // 1. Shadow-clipped Volcanic Flame Carpet (expands from center to upgraded blastRadius!)
    const carpet = createVolcanicBlastVisual(this.scene, blastRadius);
    carpet.mat.uniforms.uDuration.value = duration;
    carpet.mat.uniforms.uSpreadTime.value = spreadTime;
    this.coverManager.updateBlastWebGeometries(landPos, shadowData, carpet.fanGeo, null, 0.28, false);

    // 2. Blazing Ignition Core Glow Sprite + Dynamic Explosion Flash Light!
    this.spawnFlashLight(basePos, 0xff741c, 76 * sizeFactor, 72, 0.55);
    const coreMat = new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: 0xff7b00,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const coreSprite = new THREE.Sprite(coreMat);
    coreSprite.position.copy(basePos).addScaledVector(up, 1.1);
    coreSprite.scale.set(blastRadius * 0.5, blastRadius * 0.5, 1);
    this.scene.add(coreSprite);

    this.volcanicBlasts.push({
      carpet,
      coreSprite,
      owner,
      spreadTime,
      blastRadius,
      age: 0,
      maxAge: duration,
    });

    // 3. Central Volumetric Fireball Puffs (Stage 1 & 2)
    const fireColors = [0xfff3b0, 0xffb703, 0xfb8500, 0xe85d04];
    const fireballCount = Math.min(14, Math.round(7 * sizeFactor));
    for (let i = 0; i < fireballCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (1.5 + Math.random() * 4.5) * sizeFactor;
      const pos = basePos
        .clone()
        .addScaledVector(t1, (Math.random() - 0.5) * 1.6 * sizeFactor)
        .addScaledVector(t2, (Math.random() - 0.5) * 1.6 * sizeFactor)
        .addScaledVector(up, 0.4 + Math.random() * 0.8);
      const vel = up
        .clone()
        .multiplyScalar((4.5 + Math.random() * 4.5) * sizeFactor)
        .addScaledVector(t1, Math.cos(a) * spd)
        .addScaledVector(t2, Math.sin(a) * spd);
      this._spawnParticle(
        pos,
        vel,
        up,
        fireColors[i % fireColors.length],
        (1.4 + Math.random() * 0.9) * sizeFactor,
        0.34 + Math.random() * 0.2,
        0
      );
    }

    // 4. Rising Billowing Volumetric Smoke Plume Column (soft painterly smoke sprites)
    const smokeColors = [0xf2e4d8, 0xd4cbc2, 0x9b928b, 0x69625d];
    const smokeTex = getSmokePuffTexture();
    const smokeCount = Math.min(20, Math.round(11 * sizeFactor));
    for (let i = 0; i < smokeCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const radialSpread = (0.5 + Math.random() * 2.4) * sizeFactor;
      const pos = basePos
        .clone()
        .addScaledVector(t1, Math.cos(a) * 0.95 * sizeFactor)
        .addScaledVector(t2, Math.sin(a) * 0.95 * sizeFactor)
        .addScaledVector(up, 0.9 + i * 0.26 * sizeFactor);
      const vel = up
        .clone()
        .multiplyScalar((5.2 + Math.random() * 4.8) * sizeFactor)
        .addScaledVector(t1, Math.cos(a) * radialSpread)
        .addScaledVector(t2, Math.sin(a) * radialSpread);
      this._spawnSpriteParticle(
        pos,
        vel,
        up,
        smokeTex,
        smokeColors[i % smokeColors.length],
        (2.1 + Math.random() * 1.6) * sizeFactor,
        0.72 + Math.random() * 0.5,
        0,
        { grow: true, startOpacity: 0.76, drag: 1.5 }
      );
    }

    // 5. Shadow-Clipped Radial Sparks & Lava Embers (Stage 2 & 3)
    const sparkCount = Math.min(54, Math.round(30 * sizeFactor));
    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rayIdx = Math.floor((ang / (Math.PI * 2)) * SHADOW_RAY_COUNT) % SHADOW_RAY_COUNT;
      const maxReach = shadowData.reaches[rayIdx];
      const life = Math.max(0.22, (0.36 + Math.random() * 0.32) / Math.sqrt(spreadSpeed));
      // Cap radial speed so sparks don't fly past blocking Sea Turtles, Pillars, or Icebergs!
      const targetTravel = Math.min(maxReach * 0.94, blastRadius * (0.45 + Math.random() * 0.52));
      const radialSpd = targetTravel / life;

      const tanDir = t1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t2, Math.sin(ang));
      const pos = basePos.clone().addScaledVector(up, 0.35 + Math.random() * 0.5);
      const vel = tanDir
        .multiplyScalar(radialSpd)
        .addScaledVector(up, 3.2 + Math.random() * 5.2);
      this._spawnParticle(
        pos,
        vel,
        up,
        i % 3 === 0 ? 0xfff3b0 : i % 3 === 1 ? 0xff9e00 : 0xff5400,
        (0.45 + Math.random() * 0.35) * Math.min(1.5, sizeFactor),
        life,
        14
      );
    }
  }

  _acquireLandingReticle(pos, dir, board, R, blastRadius, colorHex, isPlayer = false) {
    let ret = this.vfxPools.reticles.pop();
    if (!ret) {
      const group = new THREE.Group();
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x061524,
        transparent: true,
        opacity: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const shadowDisc = new THREE.Mesh(LANDING_SHADOW_GEO, shadowMat);
      shadowDisc.position.y = -0.02;
      group.add(shadowDisc);

      const approachMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const approachRing = new THREE.Mesh(LANDING_APPROACH_GEO, approachMat);
      approachRing.position.y = 0.02;
      group.add(approachRing);

      this.scene.add(group);
      ret = {
        group,
        shadowDisc,
        shadowMat,
        approachRing,
        approachMat,
        baseColor: new THREE.Color(colorHex),
        isPlayer,
      };
    }

    ret.baseColor.setHex(colorHex);
    ret.isPlayer = Boolean(isPlayer);
    ret.approachMat.color.copy(ret.baseColor);
    if (board) {
      ret.group.position.set(pos.x, 0.25, pos.z);
      ret.group.quaternion.identity();
    } else {
      ret.group.position.copy(dir).multiplyScalar(R + 0.25);
      ret.group.quaternion.setFromUnitVectors(UP_Y, dir);
    }
    ret.group.visible = true;
    this._updateLandingReticle(ret, blastRadius, 0);
    return ret;
  }

  _updateLandingReticle(ret, blastRadius, u) {
    const t = Math.max(0, Math.min(1, u));
    const visualR = blastRadius * 0.7;

    // 1. Closing approach ring: starts wide & semi-transparent, shrinks inward & turns opaque!
    const approachScale = Math.max(0.16, visualR * (1 - t * 0.84));
    ret.approachRing.scale.setScalar(approachScale);
    ret.approachMat.opacity = 0.22 + Math.pow(t, 1.15) * 0.78;
    // Hot flare toward bright white-gold in final 22% before impact
    const flare = t > 0.78 ? (t - 0.78) / 0.22 : 0;
    ret.approachMat.color.copy(ret.baseColor).lerp(_reticleHotColor, flare * 0.72);

    // 2. Soft drop-shadow on water: starts wide & faint, tightens & darkens as shot drops to surface
    const shadowScale = Math.max(0.35, visualR * (0.44 - t * 0.26));
    ret.shadowDisc.scale.setScalar(shadowScale);
    ret.shadowMat.opacity = 0.08 + t * t * 0.48;
  }

  _releaseLandingReticle(ret) {
    if (!ret) return;
    if (this.vfxPools.reticles.length < this.vfxPoolCaps.reticles) {
      ret.group.visible = false;
      this.vfxPools.reticles.push(ret);
    } else {
      this.scene.remove(ret.group);
      ret.shadowMat.dispose();
      ret.approachMat.dispose();
    }
  }

  _releaseRing(r) {
    if (this.vfxPools.rings.length < this.vfxPoolCaps.rings) {
      r.mesh.visible = false;
      this.vfxPools.rings.push(r.mesh);
    } else {
      this.scene.remove(r.mesh);
      r.mesh.material.dispose();
    }
  }

  _releaseParticle(pt) {
    if (pt.poolKind === 'particle' && this.vfxPools.particles.length < this.vfxPoolCaps.particles) {
      pt.mesh.visible = false;
      this.vfxPools.particles.push(pt.mesh);
    } else if (pt.poolKind === 'sprite' && this.vfxPools.sprites.length < this.vfxPoolCaps.sprites) {
      pt.mesh.visible = false;
      pt.mesh.material.toneMapped = true;
      this.vfxPools.sprites.push(pt.mesh);
    } else {
      this.scene.remove(pt.mesh);
      pt.mesh.material.dispose();
    }
  }

  _releaseCrown(sc) {
    if (this.vfxPools.crowns.length < this.vfxPoolCaps.crowns) {
      sc.mesh.visible = false;
      this.vfxPools.crowns.push({ mesh: sc.mesh, mat: sc.mat });
    } else {
      this.scene.remove(sc.mesh);
      sc.mat.dispose();
    }
  }

  prewarmVfx() {
    // Seed 1 pooled instance of each combat VFX shader/material so renderer.compile() compiles them up front!
    if (this.vfxPools.rings.length === 0) {
      const m = new THREE.Mesh(
        RING_GEO,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
      );
      m.visible = false;
      this.scene.add(m);
      this.vfxPools.rings.push(m);
    }
    if (this.vfxPools.particles.length === 0) {
      const m = new THREE.Mesh(
        PARTICLE_GEO,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false })
      );
      m.visible = false;
      this.scene.add(m);
      this.vfxPools.particles.push(m);
    }
    if (this.vfxPools.sprites.length === 0) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getSmokePuffTexture(), color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false })
      );
      s.visible = false;
      s.renderOrder = 5;
      this.scene.add(s);
      this.vfxPools.sprites.push(s);
    }
    if (this.vfxPools.crowns.length === 0) {
      const c = createSplashCrown(1.0);
      c.mesh.visible = false;
      this.scene.add(c.mesh);
      this.vfxPools.crowns.push(c);
    }
    if (this.vfxPools.reticles.length === 0) {
      const r = this._acquireLandingReticle(new THREE.Vector3(), UP_Y, false, getPlanetRadius(), 4.2, 0xffe082, true);
      this._releaseLandingReticle(r);
    }
  }

  _spawnRing(impactPosOrDir, startR, endR, color, opacity, duration, R) {
    const board = isBoardMode();
    let mesh = this.vfxPools.rings.pop();
    if (mesh) {
      mesh.material.color.setHex(color);
      mesh.material.opacity = opacity;
      mesh.visible = true;
    } else {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      mesh = new THREE.Mesh(RING_GEO, mat);
      this.scene.add(mesh);
    }
    let dir = UP_Y.clone();
    let pos = new THREE.Vector3();

    if (board) {
      pos.set(impactPosOrDir.x, 0.18, impactPosOrDir.z);
      mesh.position.copy(pos);
      mesh.quaternion.identity();
    } else {
      dir = impactPosOrDir.clone().normalize();
      pos.copy(dir).multiplyScalar(R + 0.18);
      mesh.position.copy(pos);
      mesh.quaternion.setFromUnitVectors(UP_Y, dir);
    }

    mesh.scale.setScalar(startR);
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

  _spawnSpriteParticle(pos, vel, upDir, map, color, scale, maxAge, gravity = 12, opts = null) {
    const startOpacity = opts?.startOpacity ?? 0.9;
    const targetBlending = opts?.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    let sprite = this.vfxPools.sprites.pop();
    if (sprite) {
      const mat = sprite.material;
      mat.map = map;
      mat.color.setHex(color);
      mat.opacity = startOpacity;
      mat.blending = targetBlending;
      mat.toneMapped = true;
      sprite.visible = true;
    } else {
      const mat = new THREE.SpriteMaterial({
        map,
        color,
        transparent: true,
        opacity: startOpacity,
        blending: targetBlending,
        depthWrite: false,
      });
      sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 5;
      this.scene.add(sprite);
    }
    sprite.position.copy(pos);
    sprite.scale.set(scale, scale, 1);
    const entry = {
      poolKind: 'sprite',
      mesh: sprite,
      vel,
      upDir: upDir.clone().normalize(),
      age: 0,
      maxAge,
      startScale: scale,
      startOpacity,
      gravity,
      drag: opts?.drag ?? 0,
      grow: Boolean(opts?.grow),
      rotVel: null,
    };
    this.particles.push(entry);
    return entry;
  }

  _spawnSplinter(pos, vel, upDir, color, scale, maxAge) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.82,
      metalness: 0.05,
      transparent: true,
      opacity: 0.96,
    });
    const mesh = new THREE.Mesh(SPLINTER_GEO, mat);
    mesh.position.copy(pos);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel,
      upDir: upDir.clone().normalize(),
      age: 0,
      maxAge,
      startScale: scale,
      startOpacity: 0.96,
      gravity: 15,
      drag: 0.4,
      grow: false,
      rotVel: new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      ),
    });
  }

  _spawnParticle(pos, vel, upDir, color, scale, maxAge, gravity = 0) {
    let mesh = this.vfxPools.particles.pop();
    if (mesh) {
      mesh.material.color.setHex(color);
      mesh.material.opacity = 0.9;
      mesh.visible = true;
    } else {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      mesh = new THREE.Mesh(PARTICLE_GEO, mat);
      this.scene.add(mesh);
    }
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale);
    this.particles.push({
      poolKind: 'particle',
      mesh,
      vel,
      upDir: upDir.clone().normalize(),
      age: 0,
      maxAge,
      startScale: scale,
      startOpacity: 0.9,
      gravity,
      drag: 0,
      grow: gravity === 0,
      rotVel: null,
    });
  }

  clear() {
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      this.scene.remove(p.trailLine);
      p.trailGeo.dispose();
      p.trailLine.material.dispose();
      if (p.landingReticle) {
        this._releaseLandingReticle(p.landingReticle);
      } else if (p.landingGroup) {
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
    for (const vb of this.volcanicBlasts) {
      disposeVolcanicBlastVisual(this.scene, vb.carpet);
      if (vb.coreSprite) {
        this.scene.remove(vb.coreSprite);
        vb.coreSprite.material.dispose();
      }
    }
    for (const pt of this.particles) {
      this._releaseParticle(pt);
    }
    for (const r of this.rings) {
      this._releaseRing(r);
    }
    for (const sc of this.splashCrowns) {
      this._releaseCrown(sc);
    }
    for (const slot of this.flashLights) {
      slot.light.intensity = 0;
      slot.light.visible = false;
      slot.age = 0;
    }
    this.projectiles = [];
    this.pendingShots = [];
    this.floatingBombs = [];
    this.blastFlashes = [];
    this.volcanicBlasts = [];
    this.particles = [];
    this.rings = [];
    this.splashCrowns = [];
    // Reusable high-frequency combat VFX pools (avoids per-shot/per-blast mesh & shader churn!)
    this.vfxPools = {
      rings: [],
      particles: [],
      sprites: [],
      crowns: [],
      reticles: [],
    };
    this.vfxPoolCaps = {
      rings: 40,
      particles: 120,
      sprites: 120,
      crowns: 16,
      reticles: 48,
    };
  }
}
