import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from '../config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  surfaceDistance,
  worldSurfaceDistance,
  worldTangentDirection,
  arbitraryTangent,
  advanceWorldPose,
  rotateAroundUp,
} from '../planet.js';
import { toonMat } from '../toon.js';
import { sound } from '../audio.js';
import { getSoftGlowTexture } from '../environment.js';
import {
  UP_Y,
  _tmpTan,
  WARN_RING_GEO,
  SLAM_FILL_GEO,
  makeHealthBarSprite,
  drawHealthBar,
  createCreatureStunRing,
} from './shared.js';

const _boltSeg = new THREE.Vector3();
const _boltSideA = new THREE.Vector3();
const _boltSideB = new THREE.Vector3();
const _boltRef = new THREE.Vector3();

/**
 * Builds a real 3D crossed-quad (`+` cross-section) lightning bolt mesh so lightning stays
 * bold, legible, and HDR-blooming from every camera angle (never thin 1px WebGL lines!).
 */
function createLightningRibbon(segCount, material) {
  const quadVerts = (segCount + 1) * 4; // 2 strips * 2 verts per point
  const positions = new Float32Array(quadVerts * 3);
  const indices = [];
  for (let strip = 0; strip < 2; strip++) {
    const baseOffset = strip * (segCount + 1) * 2;
    for (let i = 0; i < segCount; i++) {
      const a = baseOffset + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  return { mesh, geo, segCount };
}

function updateLightningRibbon(ribbon, points, baseHalfWidth, tipFrac = 0.14) {
  const pos = ribbon.geo.attributes.position.array;
  const n = Math.min(points.length, ribbon.segCount + 1);
  if (n < 2) return;
  const stripStride = (ribbon.segCount + 1) * 2;

  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (i < n - 1) {
      _boltSeg.subVectors(points[i + 1], p);
    } else {
      _boltSeg.subVectors(p, points[i - 1]);
    }
    if (_boltSeg.lengthSq() < 1e-6) _boltSeg.set(0, 1, 0);
    else _boltSeg.normalize();

    if (Math.abs(_boltSeg.y) < 0.92) _boltRef.set(0, 1, 0);
    else _boltRef.set(1, 0, 0);
    _boltSideA.crossVectors(_boltSeg, _boltRef).normalize();
    _boltSideB.crossVectors(_boltSeg, _boltSideA).normalize();

    const frac = i / Math.max(1, n - 1);
    const w = baseHalfWidth * (1 - frac * (1 - tipFrac));

    // Strip 0 along SideA
    const idx0 = i * 2 * 3;
    pos[idx0] = p.x - _boltSideA.x * w;
    pos[idx0 + 1] = p.y - _boltSideA.y * w;
    pos[idx0 + 2] = p.z - _boltSideA.z * w;
    pos[idx0 + 3] = p.x + _boltSideA.x * w;
    pos[idx0 + 4] = p.y + _boltSideA.y * w;
    pos[idx0 + 5] = p.z + _boltSideA.z * w;

    // Strip 1 orthogonal along SideB
    const idx1 = (stripStride + i * 2) * 3;
    pos[idx1] = p.x - _boltSideB.x * w;
    pos[idx1 + 1] = p.y - _boltSideB.y * w;
    pos[idx1 + 2] = p.z - _boltSideB.z * w;
    pos[idx1 + 3] = p.x + _boltSideB.x * w;
    pos[idx1 + 4] = p.y + _boltSideB.y * w;
    pos[idx1 + 5] = p.z + _boltSideB.z * w;
  }
  ribbon.geo.attributes.position.needsUpdate = true;
}

const SHOCK_DOME_GEO = new THREE.SphereGeometry(1.0, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);

function createElectricDomeMaterial(colorHex) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex).multiplyScalar(1.28) },
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewV;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vNormalV = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uIntensity;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      varying vec3 vLocal;
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewV)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.1);
        float ang = atan(vLocal.z, vLocal.x);
        float bands = sin(ang * 9.0 + uTime * 26.0 + vLocal.y * 8.0) * 0.5 + 0.5;
        float arcMask = smoothstep(0.62, 0.96, bands);
        float alpha = (fresnel * 0.72 + arcMask * 0.45 + 0.14) * uIntensity;
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, vec3(1.75, 1.85, 1.95), arcMask * 0.42);
        gl_FragColor = vec4(col, min(0.62, alpha));
      }
    `,
  });
}

/**
 * 5. Jumping Electric Eel
 * Marks BOTH its Launch Zone and Landing Zone with glowing electric rings before leaping in a
 * high parabolic arc out of the water. Discharges AoE electric shockwaves at launch AND splashdown,
 * damaging any ship inside either marked area (not just direct contact!).
 */
export class ElectricEel {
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
    this.dischargeDur = 0.6;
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
    this._leapGen = 0;
    this.isFirstJump = true;
    this.crossSide = Math.random() < 0.5 ? 1 : -1;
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
    const primaryColor = isLanding ? 0xff7a1a : 0x22e8ff;
    const secondaryColor = isLanding ? 0xff4f24 : 0x6c4bff;

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(primaryColor).multiplyScalar(1.22),
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const outer = new THREE.Mesh(WARN_RING_GEO, outerMat);
    outer.scale.setScalar(radius);
    g.add(outer);

    const fillMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(secondaryColor).multiplyScalar(0.95),
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const fill = new THREE.Mesh(SLAM_FILL_GEO, fillMat);
    fill.scale.setScalar(0.15);
    g.add(fill);

    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(isLanding ? 0xffe14d : 0xffe84a).multiplyScalar(1.22),
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const inner = new THREE.Mesh(WARN_RING_GEO, innerMat);
    inner.scale.setScalar(radius * 0.55);
    g.add(inner);

    // 2 fast-expanding HDR electric shockwave water rings on launch & landing!
    const shockRing1Mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(isLanding ? 0xff842b : 0x2beeff).multiplyScalar(1.38),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const shockRing1 = new THREE.Mesh(WARN_RING_GEO, shockRing1Mat);
    shockRing1.position.y = 0.22;
    g.add(shockRing1);

    const shockRing2Mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(isLanding ? 0xffe94a : 0xb85eff).multiplyScalar(1.4),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const shockRing2 = new THREE.Mesh(WARN_RING_GEO, shockRing2Mat);
    shockRing2.position.y = 0.28;
    g.add(shockRing2);

    // Crackling plasma shockwave dome that erupts upward & outward on takeoff & impact!
    const domeMat = createElectricDomeMaterial(isLanding ? 0xff7d38 : 0x45d8ff);
    const shockDome = new THREE.Mesh(SHOCK_DOME_GEO, domeMat);
    shockDome.position.y = 0.05;
    shockDome.scale.setScalar(0.1);
    shockDome.visible = false;
    g.add(shockDome);

    // Crisp HDR electric core flash glow sprite
    const coreFlashMat = new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: new THREE.Color(isLanding ? 0xff9a3d : 0x6cf6ff).multiplyScalar(1.35),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const coreFlash = new THREE.Sprite(coreFlashMat);
    coreFlash.position.y = 1.3;
    coreFlash.scale.set(radius * 0.95, radius * 0.95, 1);
    g.add(coreFlash);

    // HDR multi-color materials for balanced 3D crossed-ribbon lightning bolts
    const boltCyanMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x26f2ff).multiplyScalar(1.32),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const boltCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(isLanding ? 0xffeb4a : 0xfff059).multiplyScalar(1.38),
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const boltAccentMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(isLanding ? 0xff5a22 : 0xb85cff).multiplyScalar(1.36),
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const boltPalette = [boltCoreMat, boltCyanMat, boltAccentMat];

    // 6 multi-color 3D radial ground-crawl lightning ribbons snaking across the water
    const boltGeos = [];
    const groundRibbons = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rib = createLightningRibbon(7, boltPalette[i % 3]);
      g.add(rib.mesh);
      boltGeos.push(rib.geo);
      groundRibbons.push({
        ribbon: rib,
        angle: a,
        phase: i * 1.9,
        pts: Array.from({ length: 8 }, () => new THREE.Vector3()),
      });
    }

    // 6 multi-color perimeter arc lightning ribbons snapping around the outer rim
    const ringArcRibbons = [];
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      const rib = createLightningRibbon(6, boltPalette[(i + 1) % 3]);
      g.add(rib.mesh);
      boltGeos.push(rib.geo);
      ringArcRibbons.push({
        ribbon: rib,
        a0,
        a1,
        phase: i * 2.3 + 0.7,
        pts: Array.from({ length: 7 }, () => new THREE.Vector3()),
      });
    }

    // 6 multi-color 3D crown lightning strikes (+ 3 forked side branches) erupting skyward
    const crownBolts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + (isLanding ? 0.2 : 0);
      const rib = createLightningRibbon(8, boltPalette[i % 3]);
      g.add(rib.mesh);
      boltGeos.push(rib.geo);
      let branch = null;
      if (i % 2 === 0) {
        const bRib = createLightningRibbon(4, boltAccentMat);
        g.add(bRib.mesh);
        boltGeos.push(bRib.geo);
        branch = {
          ribbon: bRib,
          pts: Array.from({ length: 5 }, () => new THREE.Vector3()),
        };
      }
      crownBolts.push({
        ribbon: rib,
        branch,
        angle: a,
        phase: i * 1.73,
        pts: Array.from({ length: 9 }, () => new THREE.Vector3()),
      });
    }

    // 1 central vertical sky-strike bolt blasting out of the impact center
    const centerStrikes = [];
    for (let i = 0; i < 1; i++) {
      const rib = createLightningRibbon(9, boltCoreMat);
      g.add(rib.mesh);
      boltGeos.push(rib.geo);
      centerStrikes.push({
        ribbon: rib,
        phase: i * 3.1 + (isLanding ? 1.4 : 0.3),
        pts: Array.from({ length: 10 }, () => new THREE.Vector3()),
      });
    }

    // Small pinpoint landing dot (shown before impact so only launch shows full danger circle)
    let landDotGroup = null;
    let landDotCore = null;
    let landDotHalo = null;
    let landDotGlow = null;
    let landDotCoreMat = null;
    let landDotHaloMat = null;
    let landDotGlowMat = null;
    if (isLanding) {
      landDotGroup = new THREE.Group();
      landDotGroup.position.y = 0.06;

      landDotCoreMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff3818).multiplyScalar(1.75),
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      landDotCore = new THREE.Mesh(SLAM_FILL_GEO, landDotCoreMat);
      landDotCore.scale.setScalar(0.75);
      landDotGroup.add(landDotCore);

      landDotHaloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff6b1a).multiplyScalar(1.55),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      landDotHalo = new THREE.Mesh(WARN_RING_GEO, landDotHaloMat);
      landDotHalo.position.y = 0.02;
      landDotHalo.scale.setScalar(1.32);
      landDotGroup.add(landDotHalo);

      landDotGlowMat = new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: new THREE.Color(0xff4a1a).multiplyScalar(1.45),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      landDotGlow = new THREE.Sprite(landDotGlowMat);
      landDotGlow.position.y = 0.45;
      landDotGlow.scale.set(3.4, 3.4, 1);
      landDotGroup.add(landDotGlow);

      landDotGroup.visible = false;
      g.add(landDotGroup);
    }

    const mats = [
      outerMat,
      fillMat,
      innerMat,
      boltCyanMat,
      boltCoreMat,
      shockRing1Mat,
      shockRing2Mat,
      domeMat,
      coreFlashMat,
      boltAccentMat,
    ];
    if (landDotCoreMat) mats.push(landDotCoreMat, landDotHaloMat, landDotGlowMat);

    g.visible = false;
    this.scene.add(g);
    return {
      group: g,
      outer,
      fill,
      inner,
      shockRing1,
      shockRing2,
      shockDome,
      domeMat,
      coreFlash,
      coreFlashMat,
      landDotGroup,
      landDotCore,
      landDotHalo,
      landDotGlow,
      landDotCoreMat,
      landDotHaloMat,
      landDotGlowMat,
      groundRibbons,
      ringArcRibbons,
      crownBolts,
      centerStrikes,
      baseRadius: radius,
      isLanding,
      mats,
      boltGeos,
    };
  }

  _setFullMarkerVisible(marker, visible) {
    marker.outer.visible = visible;
    marker.fill.visible = visible;
    marker.inner.visible = visible;
    for (const gb of marker.groundRibbons) gb.ribbon.mesh.visible = visible;
    for (const ra of marker.ringArcRibbons) ra.ribbon.mesh.visible = visible;
    if (!visible) {
      for (const cb of marker.crownBolts) {
        cb.ribbon.mesh.visible = false;
        if (cb.branch) cb.branch.ribbon.mesh.visible = false;
      }
      for (const cs of marker.centerStrikes) cs.ribbon.mesh.visible = false;
      marker.shockRing1.visible = false;
      marker.shockRing2.visible = false;
      marker.shockDome.visible = false;
      marker.coreFlash.visible = false;
    } else {
      marker.coreFlash.visible = true;
    }
  }

  _animateZoneElectricity(marker, time, charge01, burst01, globalAlpha = 1.0) {
    const r = marker.baseRadius;
    // Stepped ~22Hz strobe clock so lightning snaps & crackles sharply instead of swimming smoothly
    const snapT = Math.floor(time * 22.0) * 0.37;
    const burstCurve = Math.pow(Math.max(0, burst01), 0.72);
    const burstPop = Math.sin(Math.min(1, 1 - burst01) * Math.PI); // peaks sharply right after impact
    const burstExpand = 1 - Math.max(0, burst01);

    // 1. Low-profile 3D radial ground-crawl lightning tendrils
    const groundW = 0.062 + charge01 * 0.055 + burstCurve * 0.14;
    for (const gb of marker.groundRibbons) {
      const a = gb.angle + Math.sin(snapT * 2.7 + gb.phase) * 0.08;
      const reach = r * (0.98 + burstCurve * 0.18);
      const jitterH = 0.09 + charge01 * 0.14 + burstCurve * 0.38;
      for (let s = 0; s < gb.pts.length; s++) {
        const t = s / (gb.pts.length - 1);
        const dist = reach * t;
        const zig = Math.sin(snapT * 8.1 + gb.phase + s * 2.9) >= 0 ? 1 : -1;
        const kAmt = 0.3 + 0.7 * Math.abs(Math.sin(snapT * 13.7 + gb.phase + s * 4.3 + this.phase));
        const wob =
          s === 0 || s === gb.pts.length - 1
            ? 0
            : zig * kAmt * (r * (0.062 + burstCurve * 0.048));
        const px = Math.cos(a) * dist - Math.sin(a) * wob;
        const pz = Math.sin(a) * dist + Math.cos(a) * wob;
        const py =
          s === 0
            ? 0.2
            : s === gb.pts.length - 1
              ? 0.14
              : 0.18 + Math.abs(Math.cos(snapT * 11.3 + s * 3.1 + gb.phase)) * jitterH;
        gb.pts[s].set(px, py, pz);
      }
      updateLightningRibbon(gb.ribbon, gb.pts, groundW, 0.12);
    }

    // 2. Low-profile perimeter arc lightning hugging the outer rim
    const ringArcW = 0.052 + charge01 * 0.044 + burstCurve * 0.1;
    for (const ra of marker.ringArcRibbons) {
      const rr = r * (0.95 + burstCurve * 0.1);
      for (let s = 0; s < ra.pts.length; s++) {
        const t = s / (ra.pts.length - 1);
        const ang = ra.a0 + (ra.a1 - ra.a0) * t;
        const zig = Math.sin(snapT * 9.3 + ra.phase + s * 3.3) >= 0 ? 1 : -1;
        const kAmt = 0.28 + 0.72 * Math.abs(Math.sin(snapT * 15.1 + ra.phase + s * 3.7));
        const radialJig =
          s === 0 || s === ra.pts.length - 1
            ? 0
            : zig * kAmt * (0.36 + burstCurve * 0.48);
        const curR = rr + radialJig;
        const lift =
          s === 0 || s === ra.pts.length - 1
            ? 0.22
            : 0.22 + charge01 * 0.18 + burstCurve * 0.42 * Math.abs(Math.sin(snapT * 10.4 + s * 2.5 + ra.phase));
        ra.pts[s].set(Math.cos(ang) * curR, lift, Math.sin(ang) * curR);
      }
      updateLightningRibbon(ra.ribbon, ra.pts, ringArcW, 0.5);
    }

    // 3. Compact 3D crown lightning arcs (upward spike height reduced >55%)
    const crownW = 0.068 + charge01 * 0.065 + burstCurve * 0.16;
    const crownActive = (charge01 * 0.4 + burstCurve * 0.92) * globalAlpha > 0.05;
    for (const cb of marker.crownBolts) {
      cb.ribbon.mesh.visible = crownActive;
      if (cb.branch) cb.branch.ribbon.mesh.visible = crownActive && burstCurve > 0.16;
      if (!crownActive) continue;

      const a = cb.angle + Math.sin(snapT * 3.7 + cb.phase) * 0.12;
      const baseR = r * (0.55 + burstCurve * 0.28);
      const peakH = (marker.isLanding ? 0.72 : 0.58) + charge01 * 0.85 + burstCurve * (marker.isLanding ? 2.95 : 2.35);
      for (let s = 0; s < cb.pts.length; s++) {
        const t = s / (cb.pts.length - 1);
        const spread = baseR + t * (0.52 + burstCurve * 1.25);
        const zig = Math.sin(snapT * 7.9 + cb.phase + s * 4.1) >= 0 ? 1 : -1;
        const kAmt = 0.28 + 0.72 * Math.abs(Math.sin(snapT * 16.3 + cb.phase + s * 4.7 + this.phase));
        const wob =
          s === 0
            ? 0
            : zig * kAmt * (0.28 + burstCurve * 0.46);
        const px = Math.cos(a) * spread - Math.sin(a) * wob;
        const pz = Math.sin(a) * spread + Math.cos(a) * wob;
        const py = 0.15 + t * peakH * (0.86 + 0.18 * Math.sin(snapT * 9.7 + cb.phase));
        cb.pts[s].set(px, py, pz);
      }
      updateLightningRibbon(cb.ribbon, cb.pts, crownW, 0.12);

      if (cb.branch && cb.branch.ribbon.mesh.visible) {
        const forkStart = cb.pts[3];
        const forkAngle = a + (cb.phase % 2 > 1 ? 0.62 : -0.62);
        for (let b = 0; b < cb.branch.pts.length; b++) {
          const bt = b / (cb.branch.pts.length - 1);
          const brSpread = bt * (0.82 + burstCurve * 1.05);
          const bZig = b % 2 === 0 ? 1 : -1;
          const bWob = b === 0 ? 0 : bZig * (0.4 + 0.6 * Math.abs(Math.cos(snapT * 17.1 + cb.phase + b * 3.7))) * 0.34;
          cb.branch.pts[b].set(
            forkStart.x + Math.cos(forkAngle) * brSpread - Math.sin(forkAngle) * bWob,
            forkStart.y + bt * (0.58 + burstCurve * 1.02),
            forkStart.z + Math.sin(forkAngle) * brSpread + Math.cos(forkAngle) * bWob
          );
        }
        updateLightningRibbon(cb.branch.ribbon, cb.branch.pts, crownW * 0.56, 0.12);
      }
    }

    // 4. Compact central electric surge bolt on burst (height reduced >55%)
    const centerVisible = burstCurve > 0.1;
    for (const cs of marker.centerStrikes) {
      cs.ribbon.mesh.visible = centerVisible;
      if (!centerVisible) continue;
      const strikeH = (marker.isLanding ? 4.2 : 3.2) * (0.65 + burstCurve * 0.45);
      for (let s = 0; s < cs.pts.length; s++) {
        const t = s / (cs.pts.length - 1);
        const zigX = Math.sin(snapT * 11.1 + cs.phase + s * 3.7) >= 0 ? 1 : -1;
        const zigZ = Math.cos(snapT * 9.7 + cs.phase + s * 4.3) >= 0 ? 1 : -1;
        const jig = s === 0 ? 0 : (0.28 + t * 0.46) * burstCurve;
        const jx = zigX * (0.35 + 0.65 * Math.abs(Math.sin(snapT * 19.3 + cs.phase + s * 4.9))) * jig;
        const jz = zigZ * (0.32 + 0.65 * Math.abs(Math.cos(snapT * 17.9 + cs.phase * 1.4 + s * 4.3))) * jig;
        cs.pts[s].set(jx, 0.2 + t * strikeH, jz);
      }
      updateLightningRibbon(cs.ribbon, cs.pts, 0.11 + burstCurve * 0.16, 0.11);
    }

    // 6. Plasma shockwave dome + core flash + dual expanding water shock rings
    const hasBurst = burst01 > 0.01;
    marker.shockDome.visible = hasBurst;
    if (hasBurst) {
      const domeScale = r * (0.4 + burstExpand * 0.85);
      marker.shockDome.scale.set(domeScale, domeScale * 0.66, domeScale);
      marker.domeMat.uniforms.uTime.value = time;
      marker.domeMat.uniforms.uIntensity.value = burstCurve * (marker.isLanding ? 0.54 : 0.44) * globalAlpha;
    }

    marker.coreFlashMat.opacity = Math.min(0.68, (charge01 * 0.12 + burstCurve * 0.56) * globalAlpha);
    const flashSize = r * (0.62 + charge01 * 0.26 + (burstPop * 0.55 + burstCurve * 0.72) * 0.82);
    marker.coreFlash.scale.set(flashSize, flashSize, 1);

    const ring1Mat = marker.mats[5];
    const ring2Mat = marker.mats[6];
    if (hasBurst) {
      marker.shockRing1.visible = true;
      marker.shockRing2.visible = true;
      marker.shockRing1.scale.setScalar(r * (0.44 + burstExpand * 1.15));
      marker.shockRing2.scale.setScalar(r * (0.24 + Math.pow(burstExpand, 0.7) * 0.96));
      ring1Mat.opacity = Math.max(0, burst01 * 0.56 * globalAlpha);
      ring2Mat.opacity = Math.max(0, Math.pow(burst01, 0.7) * 0.52 * globalAlpha);
    } else {
      marker.shockRing1.visible = false;
      marker.shockRing2.visible = false;
      ring1Mat.opacity = 0;
      ring2Mat.opacity = 0;
    }

    // Opacity sync for HDR multi-color bolt materials
    marker.mats[3].opacity = Math.max(0, Math.min(0.84, (0.36 + charge01 * 0.25 + burstCurve * 0.32) * globalAlpha));
    marker.mats[4].opacity = Math.max(0, Math.min(0.88, (0.36 + charge01 * 0.27 + burstCurve * 0.36) * globalAlpha));
    if (marker.mats[9]) {
      marker.mats[9].opacity = Math.max(0, Math.min(0.86, (0.36 + charge01 * 0.26 + burstCurve * 0.34) * globalAlpha));
    }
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

    // 2-strand HDR 3D crackling electric guide arc connecting launch -> landing dot
    this.arcSteps = 18;
    this.arcLine = new THREE.Group();
    this.arcLine.visible = false;
    const arcSpecs = [
      { color: new THREE.Color(0x28f2ff).multiplyScalar(1.32), width: 0.085, amp: 0.34, phase: 0.0, opacity: 0.68 },
      { color: new THREE.Color(0xffe94a).multiplyScalar(1.34), width: 0.052, amp: 0.52, phase: 2.1, opacity: 0.46 },
    ];
    this.arcStrands = [];
    for (const spec of arcSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const rib = createLightningRibbon(this.arcSteps, mat);
      this.arcLine.add(rib.mesh);
      this.arcStrands.push({
        ribbon: rib,
        geo: rib.geo,
        mat,
        width: spec.width,
        amp: spec.amp,
        phase: spec.phase,
        baseOpacity: spec.opacity,
        pts: Array.from({ length: this.arcSteps + 1 }, () => new THREE.Vector3()),
      });
    }
    this.scene.add(this.arcLine);

    // 2 thick HDR 3D crackling electricity trail ribbons following the leaping eel!
    this.trailCount = 14;
    this.trailBolts = [];
    const trailSpecs = [
      { color: new THREE.Color(0x38f8ff).multiplyScalar(1.45), width: 0.18, amp: 0.82, phase: 0 },
      { color: new THREE.Color(0xfff7ba).multiplyScalar(1.78), width: 0.11, amp: 0.48, phase: 2.35 },
    ];
    for (let i = 0; i < trailSpecs.length; i++) {
      const spec = trailSpecs[i];
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const rib = createLightningRibbon(this.trailCount - 1, mat);
      rib.mesh.visible = false;
      this.scene.add(rib.mesh);
      this.trailBolts.push({
        ribbon: rib,
        geo: rib.geo,
        mat,
        line: rib.mesh,
        phase: spec.phase,
        amp: spec.amp,
        width: spec.width,
        pts: Array.from({ length: this.trailCount }, () => new THREE.Vector3()),
      });
    }

    // Shared geometry/material for fading HDR mid-air electric spark shards
    this.sparkGeo = new THREE.OctahedronGeometry(0.3, 0);
    this.sparkCyanMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x38f8ff).multiplyScalar(1.48),
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparkYellowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff29c).multiplyScalar(1.56),
      transparent: true,
      opacity: 0.86,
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

  _updateArcLine(time = 0, intensity = 1.0) {
    const tmpP = new THREE.Vector3();
    const tmpU = new THREE.Vector3();
    const tmpNext = new THREE.Vector3();
    const tmpNextU = new THREE.Vector3();
    const side = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const steps = this.arcSteps;
    const snapT = Math.floor(time * 18.0) * 0.43;

    for (let sIdx = 0; sIdx < this.arcStrands.length; sIdx++) {
      const st = this.arcStrands[sIdx];
      const freq = sIdx === 0 ? 3.2 : 4.7;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        this._evalArcPoint(t, tmpP, tmpU);
        if (i > 0 && i < steps) {
          this._evalArcPoint(Math.min(1, t + 0.03), tmpNext, tmpNextU);
          tan.subVectors(tmpNext, tmpP);
          if (tan.lengthSq() > 1e-5) tan.normalize();
          else tan.copy(this.forward);
          side.crossVectors(tmpU, tan);
          if (side.lengthSq() > 1e-5) side.normalize();
          else side.set(1, 0, 0);

          const env = Math.sin(t * Math.PI);
          const signA = Math.sin(snapT * 7.3 + st.phase + i * freq + this.phase) >= 0 ? 1 : -1;
          const magA = 0.28 + 0.72 * Math.abs(Math.sin(snapT * 13.1 + st.phase + i * 3.9));
          const magB = Math.cos(snapT * 10.7 + st.phase * 1.4 + i * 4.3);
          const jigSide = signA * magA * st.amp * env;
          const jigUp = magB * st.amp * 0.55 * env;
          tmpP.addScaledVector(side, jigSide).addScaledVector(tmpU, jigUp);
        }
        st.pts[i].copy(tmpP);
      }
      const wScale = sIdx === 0 ? 0.85 + intensity * 0.28 : 0.75 + intensity * 0.35;
      updateLightningRibbon(st.ribbon, st.pts, st.width * wScale, 0.45);
      st.mat.opacity = Math.max(0.08, Math.min(0.88, st.baseOpacity * (0.55 + intensity * 0.65)));
    }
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

  _pickNextJump(player, ships, otherEels = null) {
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
      // Plan a crossing leap AHEAD of the ship in its moving direction, jumping perpendicular across its lane!
      const shipSpd = Math.max(0, blueTarget.speed || 0);
      const tCross = this.telegraphDur + this.leapDur * 0.5;
      // Add slight per-eel stagger so multiple eels form sequential left/right arches ahead of the ship
      const eelOffset = ((this.phase % 1.0) * 14.0);
      const baseAhead = Math.max(15, Math.min(46, shipSpd * tCross + 10 + eelOffset));

      const shipFwd = blueTarget.forward
        ? blueTarget.forward.clone()
        : worldTangentDirection(blueTarget.position, blueTarget.up, this.position, _tmpTan) ||
          arbitraryTangent(blueTarget.up);
      shipFwd.addScaledVector(blueTarget.up, -shipFwd.dot(blueTarget.up));
      if (shipFwd.lengthSq() < 1e-5) arbitraryTangent(blueTarget.up, shipFwd);
      else shipFwd.normalize();

      // 1. Pick crossing midpoint ahead of the ship along its moving direction,
      //    enforcing minimum spacing from other active Electric Eels so they never overlap!
      const minEelSpace = Math.max(
        8,
        Number(this.spawnCluster?.eelConfig?.minDist ?? BASE_SHIP_STATS.electricEelMinSpacing ?? 22)
      );
      const isClearOfOtherEels = (candPos) => {
        if (!otherEels || otherEels.length <= 1) return true;
        for (const other of otherEels) {
          if (!other || other === this || !other.alive || other.state === 'submerged') continue;
          const refPos = other.midPos || other.position;
          if (worldSurfaceDistance(candPos, refPos) < minEelSpace) return false;
          if (other.launchPos && worldSurfaceDistance(candPos, other.launchPos) < minEelSpace * 0.72) return false;
          if (other.landPos && worldSurfaceDistance(candPos, other.landPos) < minEelSpace * 0.72) return false;
        }
        return true;
      };

      const candidateDists = [
        baseAhead,
        baseAhead + minEelSpace,
        baseAhead + minEelSpace * 2,
        Math.max(14, baseAhead - minEelSpace),
        baseAhead + minEelSpace * 3,
      ];
      let mid = this._offsetFromPoint(blueTarget.position, blueTarget.up, shipFwd, baseAhead);
      let foundSpacedMid = false;
      for (const tryDist of candidateDists) {
        const candMid = this._offsetFromPoint(blueTarget.position, blueTarget.up, shipFwd, tryDist);
        if (this._isSpotSafe(candMid.pos, candMid.up) && isClearOfOtherEels(candMid.pos)) {
          mid = candMid;
          foundSpacedMid = true;
          break;
        }
      }
      if (!foundSpacedMid && !this._isSpotSafe(mid.pos, mid.up)) {
        for (const tryDist of [baseAhead * 0.7, baseAhead * 1.25, 16, 28]) {
          const candMid = this._offsetFromPoint(blueTarget.position, blueTarget.up, shipFwd, tryDist);
          if (this._isSpotSafe(candMid.pos, candMid.up)) {
            mid = candMid;
            break;
          }
        }
      }
      if (!this.midPos) this.midPos = mid.pos.clone();
      else this.midPos.copy(mid.pos);

      // 2. Compute perpendicular cross-direction across the ship's forward path at `mid`
      const midFwd = shipFwd.clone();
      midFwd.addScaledVector(mid.up, -midFwd.dot(mid.up));
      if (midFwd.lengthSq() < 1e-5) arbitraryTangent(mid.up, midFwd);
      else midFwd.normalize();
      const crossDir = new THREE.Vector3().crossVectors(mid.up, midFwd).normalize();

      // Alternate right->left and left->right across jumps
      this.crossSide = -this.crossSide;
      const halfSpan = Math.max(minRange * 0.5, Math.min(maxRange * 0.5, idealArcDist * 0.5));

      let launchPos = this.position.clone();
      let launchUp = this.up.clone();
      let landPos = mid.pos.clone();
      let landUp = mid.up.clone();

      // Try full perpendicular cross leap (both sides), then slightly shorter span if near an island/wall
      let pickedPair = null;
      const attempts = [
        { side: this.crossSide, span: halfSpan, skew: 0 },
        { side: -this.crossSide, span: halfSpan, skew: 0 },
        { side: this.crossSide, span: halfSpan * 0.78, skew: 0.18 },
        { side: -this.crossSide, span: halfSpan * 0.78, skew: -0.18 },
        { side: this.crossSide, span: minRange * 0.5, skew: 0 },
      ];
      for (const att of attempts) {
        const dirA = crossDir.clone().multiplyScalar(att.side);
        if (att.skew) rotateAroundUp(dirA, mid.up, att.skew);
        const dirB = dirA.clone().negate();
        const candLaunch = this._offsetFromPoint(mid.pos, mid.up, dirA, att.span);
        const candLand = this._offsetFromPoint(mid.pos, mid.up, dirB, att.span);
        if (!this._isSpotSafe(candLaunch.pos, candLaunch.up) || !this._isSpotSafe(candLand.pos, candLand.up)) {
          continue;
        }
        if (this.homePos && this.leashRadius > 0) {
          if (worldSurfaceDistance(candLaunch.pos, this.homePos) > this.leashRadius * 1.15) continue;
        }
        pickedPair = { launch: candLaunch, land: candLand };
        break;
      }

      if (pickedPair) {
        launchPos = pickedPair.launch.pos;
        launchUp = pickedPair.launch.up;
        landPos = pickedPair.land.pos;
        landUp = pickedPair.land.up;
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
        const hop = this._offsetFromPoint(launchPos, launchUp, crossDir, minRange);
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
    sound.playElectricZap?.(isLanding ? 1.25 : 0.95);
    sound.playSplash(isLanding ? 1.45 : 1.05);
    // Whitewater geyser crown (pure high-voltage ocean impact, never orange fireball)
    combat.spawnMonsterSplash(centerPos, radius + 1.0, false);
    combat.spawnFlashLight?.(
      centerPos,
      isLanding ? 0x7df9ff : 0x38f8ff,
      isLanding ? 48 : 36,
      44,
      isLanding ? 0.33 : 0.24
    );
    if (isLanding) {
      combat.shake(0.2);
      this.landBurstTimer = 0.6;
    } else {
      combat.shake(0.1);
      this.launchBurstTimer = 0.52;
    }

    // Erupt an outward shower of crisp HDR electric spark shards around the launch/landing zone
    const upVec = isBoardMode() ? UP_Y : centerPos.clone().normalize();
    const t1 = arbitraryTangent(upVec);
    const t2 = new THREE.Vector3().crossVectors(upVec, t1).normalize();
    const sparkTotal = isLanding ? 9 : 7;
    for (let i = 0; i < sparkTotal; i++) {
      const a = (i / sparkTotal) * Math.PI * 2 + Math.random() * 0.35;
      const radial = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
      const ringFrac = 0.35 + Math.random() * 0.65;
      const spawnPt = centerPos
        .clone()
        .addScaledVector(radial, radius * ringFrac)
        .addScaledVector(upVec, 0.7 + Math.random() * 1.1);
      const velDir = radial.multiplyScalar(0.78 + Math.random() * 0.32).addScaledVector(upVec, 1.25 + Math.random() * 0.65).normalize();
      this._spawnAirSpark(spawnPt, velDir, (isLanding ? 1.08 : 0.9) * (0.75 + Math.random() * 0.42));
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
        if (s.isPlayer) s.invulnTimer = 0;
        s.applyStun(BASE_SHIP_STATS.electricStunDuration ?? 2.2, { electric: true });
        const sunk = s.takeDamage(dmg, { bypassInvuln: true, grantInvuln: false });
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

  update(dt, time, player, ships, combat, otherEels = null) {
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
        this._pickNextJump(player, ships, otherEels);
        this._leapGen += 1;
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
      this._updateArcLine(time, 0.45 + u * 0.65);

      this.launchMarker.fill.scale.setScalar(Math.max(0.15, this.shockRadius * 0.92 * u));
      this.launchMarker.outer.scale.setScalar(this.shockRadius * 0.92 * pulse);
      this._setFullMarkerVisible(this.launchMarker, true);
      this._animateZoneElectricity(this.launchMarker, time, u, 0, 1.0);

      // Before impact, show only a small glowing dot at the landing spot (no big circle yet)
      this._setFullMarkerVisible(this.landMarker, false);
      if (this.landMarker.landDotGroup) {
        this.landMarker.landDotGroup.visible = true;
        const dotPulse = 0.88 + Math.sin(time * 18 + this.phase) * 0.16 + u * 0.18;
        this.landMarker.landDotCore.scale.setScalar(0.72 * (0.92 + Math.sin(time * 22 + this.phase) * 0.1));
        this.landMarker.landDotHalo.scale.setScalar(1.25 * dotPulse);
        this.landMarker.landDotCoreMat.opacity = 0.82 + u * 0.18;
        this.landMarker.landDotHaloMat.opacity = 0.52 + u * 0.32;
        this.landMarker.landDotGlowMat.opacity = 0.45 + u * 0.3;
        this.landMarker.landDotGlow.scale.setScalar(2.8 + u * 1.1);
      }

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

      const launchFade = Math.max(0, 1 - u * 1.35);
      const launchBurst01 = Math.min(1, this.launchBurstTimer / 0.56);
      this.launchMarker.group.visible = launchFade > 0.02 || launchBurst01 > 0.02;
      this.launchMarker.mats[0].opacity = 0.9 * Math.max(launchFade, launchBurst01 * 0.85);
      this.launchMarker.mats[1].opacity = 0.24 * Math.max(launchFade, launchBurst01);
      this.launchMarker.mats[2].opacity = 0.62 * Math.max(launchFade, launchBurst01);
      this._animateZoneElectricity(this.launchMarker, time, 1.0, launchBurst01, Math.max(launchFade, launchBurst01));

      this.landMarker.group.visible = true;
      if (this.landShockDone) {
        if (this.landMarker.landDotGroup) this.landMarker.landDotGroup.visible = false;
        this._setFullMarkerVisible(this.landMarker, true);
        const landPulse = 1 + Math.sin(time * 30) * 0.08;
        const landBurst01 = Math.min(1, this.landBurstTimer / 0.64);
        this.landMarker.outer.scale.setScalar(this.shockRadius * landPulse);
        this.landMarker.fill.scale.setScalar(this.shockRadius * Math.min(1, 0.72 + landBurst01 * 0.28));
        this._animateZoneElectricity(this.landMarker, time, 1.0, landBurst01, 1.0);
      } else {
        this._setFullMarkerVisible(this.landMarker, false);
        if (this.landMarker.landDotGroup) {
          this.landMarker.landDotGroup.visible = true;
          const dotPulse = 0.95 + Math.sin(time * 28 + this.phase) * 0.22 + u * 0.2;
          this.landMarker.landDotCore.scale.setScalar(0.8 * (0.94 + Math.sin(time * 32) * 0.12));
          this.landMarker.landDotHalo.scale.setScalar(1.38 * dotPulse);
          this.landMarker.landDotCoreMat.opacity = 0.95;
          this.landMarker.landDotHaloMat.opacity = 0.78 + Math.sin(time * 24) * 0.16;
          this.landMarker.landDotGlowMat.opacity = 0.68 + u * 0.22;
          this.landMarker.landDotGlow.scale.setScalar(3.6 + u * 1.1);
        }
      }
      this.arcLine.visible = true;
      this._updateArcLine(time, Math.max(0.2, 0.95 * (1 - u * 0.55)));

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

      // Crackling thick 3D HDR electricity trail ribbons trailing behind the jumping eel!
      const trailLenT = 0.62;
      const trailSnapT = Math.floor(time * 24.0) * 0.41;
      for (const tb of this.trailBolts) {
        tb.line.visible = true;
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

          const env = Math.sin(frac * Math.PI);
          const jigSide = Math.sin(trailSnapT * 11.5 + i * 2.7 + tb.phase + this.phase) * tb.amp * env;
          const jigUp = Math.cos(trailSnapT * 9.8 + i * 2.3 + tb.phase * 1.4) * tb.amp * 0.85 * env;
          tmpP.addScaledVector(side, jigSide).addScaledVector(tmpU, jigUp);
          tb.pts[i].copy(tmpP);
        }
        updateLightningRibbon(tb.ribbon, tb.pts, tb.width, 0.12);
        tb.mat.opacity = 0.82;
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
      const landBurst01 = Math.min(1, this.landBurstTimer / 0.64);
      this.landMarker.group.visible = fade > 0.02 || landBurst01 > 0.02;
      if (this.landMarker.landDotGroup) this.landMarker.landDotGroup.visible = false;
      this._setFullMarkerVisible(this.landMarker, true);
      this.landMarker.outer.scale.setScalar(this.shockRadius * (1 + u * 0.32));
      this.landMarker.mats[0].opacity = 0.9 * fade;
      this.landMarker.mats[1].opacity = 0.28 * fade;
      this.landMarker.mats[2].opacity = 0.62 * fade;
      this._animateZoneElectricity(this.landMarker, time, 0.35, landBurst01, Math.max(fade, landBurst01));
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

  deactivate() {
    this.alive = false;
    this.spawnSlot = null;
    this.spawnCluster = null;
    for (const seg of this.segments) seg.visible = false;
    for (const tb of this.trailBolts) tb.line.visible = false;
    for (const sp of this.airSparks) this.scene.remove(sp.mesh);
    this.airSparks = [];
    this.arcLine.visible = false;
    this.launchMarker.group.visible = false;
    this.landMarker.group.visible = false;
    this.hpBar.sprite.visible = false;
    this.stunVisual.visible = false;
  }

  reset(posOrDir, opts = null) {
    if (isBoardMode()) {
      this.up.set(0, 1, 0);
      this.position.set(posOrDir.x, 0, posOrDir.z);
      const a = Math.random() * Math.PI * 2;
      this.forward.set(Math.sin(a), 0, Math.cos(a));
    } else {
      this.up.copy(posOrDir).normalize();
      this.forward.copy(arbitraryTangent(this.up));
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }

    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    this.damageMult = opts?.damageMult ?? 1.0;
    this.speedMult = speedMult;
    this.maxHp = Math.max(12, Math.round((BASE_SHIP_STATS.electricEelHp ?? 68) * hpMult));
    this.hp = this.maxHp;
    this.shockRadius = BASE_SHIP_STATS.electricEelShockRadius ?? 7.2;
    this.shockDamage = Math.max(
      4,
      Math.round((BASE_SHIP_STATS.electricEelDamage ?? 24) * this.damageMult)
    );
    const baseLeapSpeed = Math.max(0.3, BASE_SHIP_STATS.electricEelSpeed ?? 1.0) * speedMult;
    this.telegraphDur = Math.max(0.3, BASE_SHIP_STATS.electricEelTelegraph ?? 1.4);
    this.leapDur = 1.3 / Math.max(0.3, Math.min(3.0, baseLeapSpeed));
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
    this.state = 'submerged';
    this.stateTimer = 0.25 + Math.random() * 1.1;
    this._leapGen = 0;
    this.isFirstJump = true;
    this.launchPos.copy(this.position);
    this.launchUp.copy(this.up);
    this.landPos.copy(this.position);
    this.landUp.copy(this.up);
    this.launchShockDone = false;
    this.landShockDone = false;
    this.launchBurstTimer = 0;
    this.landBurstTimer = 0;
    this._sparkAccum = 0;
    for (const sp of this.airSparks) this.scene.remove(sp.mesh);
    this.airSparks = [];
    for (const seg of this.segments) seg.visible = false;
    for (const tb of this.trailBolts) tb.line.visible = false;
    this.arcLine.visible = false;
    this.launchMarker.group.visible = false;
    this.landMarker.group.visible = false;
    this.stunVisual.visible = false;
    this.hpBar.sprite.visible = false;
    drawHealthBar(this.hpBar, 1, '#22d3ee');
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
    for (const st of this.arcStrands) {
      st.geo.dispose();
      st.mat.dispose();
    }
    this.scene.remove(this.launchMarker.group);
    for (const m of this.launchMarker.mats) m.dispose();
    for (const g of this.launchMarker.boltGeos) g.dispose();
    this.scene.remove(this.landMarker.group);
    for (const m of this.landMarker.mats) m.dispose();
    for (const g of this.landMarker.boltGeos) g.dispose();
    this.scene.remove(this.hpBar.sprite);
    this.hpBar.tex.dispose();
    this.scene.remove(this.stunVisual);
  }
}
