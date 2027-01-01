import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  resnapSurfacePose,
  setSurfaceQuaternion,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';
import { FieldObstacleManager } from './obstacles.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpVec = new THREE.Vector3();
const _awayVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _arrowDir = new THREE.Vector3();
const _arrowRight = new THREE.Vector3();
const _arrowMat = new THREE.Matrix4();

const RING_GEO = new THREE.RingGeometry(0.84, 1.0, 32);
RING_GEO.rotateX(-Math.PI / 2);

const FW_SPARK_GEO = new THREE.OctahedronGeometry(0.62, 0);
const FW_STREAK_GEO = new THREE.CylinderGeometry(0.15, 0.03, 2.4, 6);
const FW_FLASH_GEO = new THREE.SphereGeometry(1.0, 10, 10);
const FW_RING_GEO = new THREE.RingGeometry(0.76, 1.0, 28);
const WHIP_BRUSH_GEO = new THREE.PlaneGeometry(9.2, 5.2);
WHIP_BRUSH_GEO.rotateX(-Math.PI / 2);
WHIP_BRUSH_GEO.rotateY(Math.PI); // Top of canvas (y=0) maps cleanly to +Z (forward travel direction)
const WHIP_AURA_GEO = new THREE.BoxGeometry(2.35, 1.95, 2.35);
let _whipBrushTex = null;

function getWhipBrushTexture() {
  if (_whipBrushTex) return _whipBrushTex;
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Helper to paint a tapered multi-bristle crescent arc (convex toward y=0 / +Z forward!)
  const drawBrushArc = (yCenter, rx, ry, baseWidth, color, alpha, bristleCount = 9, jitter = 1.0) => {
    for (let b = 0; b < bristleCount; b++) {
      const bf = bristleCount > 1 ? (b / (bristleCount - 1)) * 2 - 1 : 0; // -1..+1 across brush thickness
      const segs = 34;
      const startAng = Math.PI * (0.06 + Math.abs(bf) * 0.05);
      const endAng = Math.PI * (0.94 - Math.abs(bf) * 0.05);
      ctx.strokeStyle = color;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const a0 = startAng + (endAng - startAng) * t0;
        const a1 = startAng + (endAng - startAng) * t1;
        const midT = (t0 + t1) * 0.5;
        // Taper sharply at both tips, thick bold belly in the middle
        const taper = Math.pow(Math.sin(midT * Math.PI), 0.72);
        // Dry-brush break near tips on outer bristles
        const dryBreak =
          Math.abs(bf) > 0.65 && (midT < 0.22 || midT > 0.78) && (s + b) % 3 === 0 ? 0.18 : 1.0;

        const rOff = bf * baseWidth * 0.42 * taper;
        const wob0 = Math.sin(t0 * 19 + b * 2.3) * 2.4 * jitter;
        const wob1 = Math.sin(t1 * 19 + b * 2.3) * 2.4 * jitter;

        const x0 = w * 0.5 - Math.cos(a0) * (rx + rOff);
        const y0 = yCenter - Math.sin(a0) * (ry + rOff) + wob0;
        const x1 = w * 0.5 - Math.cos(a1) * (rx + rOff);
        const y1 = yCenter - Math.sin(a1) * (ry + rOff) + wob1;

        ctx.globalAlpha = Math.max(0.02, alpha * taper * dryBreak * (1 - Math.abs(bf) * 0.22));
        ctx.lineWidth = Math.max(1.4, (baseWidth / bristleCount) * 1.95 * taper);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }
  };

  // 1. Deep ocean-ink shadow under-stroke for crisp stylized contrast on bright cyan water
  drawBrushArc(236, 224, 174, 46, '#034e7b', 0.85, 11, 1.3);

  // 2. Vibrant painterly cyan-turquoise main brush sweep
  drawBrushArc(226, 220, 176, 40, '#0ea5e9', 0.92, 12, 1.1);
  drawBrushArc(220, 214, 176, 30, '#38f8ff', 0.95, 10, 0.9);

  // 3. Thick creamy white-gold impasto highlight ridge along the leading front edge
  drawBrushArc(212, 208, 176, 17, '#ffffff', 0.98, 8, 0.7);
  drawBrushArc(207, 200, 174, 8, '#fef08a', 0.82, 5, 0.5);

  // 4. Stylized paint-splatter droplets flicking off the leading edge & trailing tips
  const splatters = [
    [68, 146, 7.5, '#ffffff'],
    [44, 178, 5.0, '#38f8ff'],
    [444, 146, 7.0, '#ffffff'],
    [468, 176, 5.2, '#38f8ff'],
    [138, 66, 6.2, '#ffffff'],
    [175, 42, 4.5, '#fef08a'],
    [256, 22, 6.8, '#ffffff'],
    [332, 44, 5.0, '#fef08a'],
    [376, 68, 6.0, '#ffffff'],
    [98, 112, 4.2, '#034e7b'],
    [414, 110, 4.4, '#034e7b'],
    [206, 86, 4.0, '#ffffff'],
    [308, 84, 4.2, '#ffffff'],
    [28, 204, 3.8, '#0ea5e9'],
    [484, 202, 3.8, '#0ea5e9'],
  ];
  for (const [sx, sy, sr, col] of splatters) {
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(sx, sy, sr * 1.35, sr * 0.78, (sx - 256) * 0.003, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1.0;

  _whipBrushTex = new THREE.CanvasTexture(c);
  _whipBrushTex.needsUpdate = true;
  return _whipBrushTex;
}
const _fwTanA = new THREE.Vector3();
const _fwTanB = new THREE.Vector3();
const _fwVelDir = new THREE.Vector3();

const HARBOR_RADIUS = 7.5;

const MISSION_TIER_VISUALS = {
  red: { hex: 0xf87171, css: '#f87171', signCss: '#fca5a5' },
  yellow: { hex: 0xfacc15, css: '#facc15', signCss: '#fde047' },
  green: { hex: 0x4ade80, css: '#4ade80', signCss: '#86efac' },
  urgent: { hex: 0xff3b9a, css: '#ff3b9a', signCss: '#ff85c0' },
  special: { hex: 0xc084fc, css: '#c084fc', signCss: '#f5d0fe' },
};

function getMissionTierVisual(colorTier) {
  return MISSION_TIER_VISUALS[colorTier] || MISSION_TIER_VISUALS.yellow;
}

function formatMissionPriceLabel(mission) {
  const cash = Math.max(0, Math.round(mission?.baseCash || 0));
  if (mission?.isUrgent) return `⚡ $${cash}`;
  return mission?.isSpecial ? `👑 $${cash}` : `$${cash}`;
}

export const CRAZY_HABITAT_ZONES = [
  {
    id: 'pirate',
    name: 'Pirate Waters',
    icon: '☠️',
    color: '#fb923c',
    dir: new THREE.Vector3(0.76, 0.36, 0.54).normalize(),
    boardFrac: [0.46, -0.35],
    radiusFrac: 0.28,
    largeBombChance: 0.28,
  },
  {
    id: 'kraken',
    name: 'Kraken Trench',
    icon: '🐙',
    color: '#c084fc',
    dir: new THREE.Vector3(-0.72, -0.35, 0.60).normalize(),
    boardFrac: [-0.48, 0.42],
    radiusFrac: 0.28,
    largeBombChance: 0.62,
  },
  {
    id: 'minefield',
    name: 'Bomb Reef',
    icon: '💣',
    color: '#f87171',
    dir: new THREE.Vector3(-0.18, 0.52, -0.83).normalize(),
    boardFrac: [-0.10, -0.52],
    radiusFrac: 0.25,
    largeBombChance: 0.48,
  },
];

const CALM_HABITAT = {
  id: 'calm',
  name: 'Calm Shoals',
  icon: '🌊',
  color: '#38bdf8',
  largeBombChance: 0.2,
};

function getIslandWorldPos(isl, out = new THREE.Vector3()) {
  if (isBoardMode()) {
    const half = getBoardHalfSize();
    const [fx, fz] = isl.boardFrac || [0, 0];
    return out.set(fx * half, 0, fz * half);
  }
  return out.copy(isl.dir).multiplyScalar(getPlanetRadius());
}

function getIslandHarborPose(idx, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
  const isl = CRAZY_ISLANDS[idx] || CRAZY_ISLANDS[0];
  if (!isl) {
    outUp.set(0, 1, 0);
    outPos.set(0, isBoardMode() ? 0 : getPlanetRadius(), 0);
    return { pos: outPos, up: outUp };
  }
  const pierAngle = isl.pierAngle ?? idx * 1.45;
  const offsetDist = isl.radius + HARBOR_RADIUS + 1.2;

  if (isBoardMode()) {
    const center = getIslandWorldPos(isl, _tmpVec);
    outUp.set(0, 1, 0);
    outPos.set(
      center.x + Math.sin(pierAngle) * offsetDist,
      0,
      center.z + Math.cos(pierAngle) * offsetDist
    );
    return { pos: outPos, up: outUp };
  }

  const R = getPlanetRadius();
  const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
  const pierDir = new THREE.Vector3(Math.sin(pierAngle), 0, Math.cos(pierAngle))
    .applyQuaternion(quat)
    .normalize();
  const theta = offsetDist / R;
  outUp
    .copy(isl.dir)
    .multiplyScalar(Math.cos(theta))
    .addScaledVector(pierDir, Math.sin(theta))
    .normalize();
  outPos.copy(outUp).multiplyScalar(R);
  return { pos: outPos, up: outUp };
}

function buildCrateVisual() {
  const g = new THREE.Group();
  const raft = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 0.38, 2.3),
    toonMat(0x7c5132, { surface: 'wood' })
  );
  raft.position.y = 0.2;
  raft.castShadow = true;
  addInkEdges(raft, 30);
  g.add(raft);

  const boxMat = toonMat(0xd99b43, { surface: 'wood' });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 1.75), boxMat);
  box.position.y = 1.08;
  box.castShadow = true;
  addInkEdges(box, 30);
  g.add(box);

  const strapMat = toonMat(0xf5c542, { surface: 'metal' });
  const strap = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.2, 1.82), strapMat);
  strap.position.y = 1.45;
  g.add(strap);

  const flagMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: DoubleSideFallback() });
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.5), flagMat);
  flag.position.set(0.9, 2.5, 0.45);
  g.add(flag);

  // Translucent hydro-shield aura that lights up when crate enters Boosted Whip Mode
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0x38f8ff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const aura = new THREE.Mesh(WHIP_AURA_GEO, auraMat);
  aura.position.y = 1.08;
  aura.visible = false;
  g.add(aura);

  return { group: g, box, boxMat, strapMat, flagMat, aura, auraMat };
}

function DoubleSideFallback() {
  return THREE.DoubleSide;
}

const _arrowColorTmp = new THREE.Color();
const _arrowPastelTmp = new THREE.Color();
const _arrowWhite = new THREE.Color(0xffffff);
let _sharedBowArrowGeos = null;

function buildRoundedArrowContour2D(pts, cornerRadii) {
  const shape = new THREE.Shape();
  const curvePts = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;
    const r = Math.min(cornerRadii[i] ?? 0.14, l1 * 0.35, l2 * 0.35);
    const pAx = curr[0] + (v1x / l1) * r;
    const pAy = curr[1] + (v1y / l1) * r;
    const pBx = curr[0] + (v2x / l2) * r;
    const pBy = curr[1] + (v2y / l2) * r;

    if (i === 0) shape.moveTo(pAx, pAy);
    else shape.lineTo(pAx, pAy);
    shape.quadraticCurveTo(curr[0], curr[1], pBx, pBy);

    // Sample the rounded corner cleanly for the 3D neon outline tube
    const segs = 4;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const omt = 1 - t;
      const qx = omt * omt * pAx + 2 * omt * t * curr[0] + t * t * pBx;
      const qy = omt * omt * pAy + 2 * omt * t * curr[1] + t * t * pBy;
      curvePts.push(new THREE.Vector3(qx, 0, qy));
    }
  }
  shape.closePath();
  return { shape, curvePts };
}

function getSharedBowArrowGeos() {
  if (_sharedBowArrowGeos) return _sharedBowArrowGeos;

  // Plump rounded arcade arrow silhouette (2D +Y maps to 3D +Z forward)
  const outerPts = [
    [0.0, 1.88],    // 0: rounded tip
    [-1.54, 0.14],  // 1: left wing
    [-0.68, 0.14],  // 2: left notch
    [-0.68, -1.66], // 3: bottom-left
    [0.68, -1.66],  // 4: bottom-right
    [0.68, 0.14],   // 5: right notch
    [1.54, 0.14],   // 6: right wing
  ];
  const radii = [0.22, 0.18, 0.08, 0.16, 0.16, 0.08, 0.18];
  const { shape: arrowShape, curvePts } = buildRoundedArrowContour2D(outerPts, radii);

  // 1. Sleek beveled 3D translucent core
  const depth = 0.22;
  const coreGeo = new THREE.ExtrudeGeometry(arrowShape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 3,
    curveSegments: 10,
  });
  coreGeo.rotateX(Math.PI / 2);
  coreGeo.translate(0, depth * 0.5, 0);

  // 2. Closed 3D CurvePath for crisp neon rim + soft outer glow halo
  const outlinePath = new THREE.CurvePath();
  for (let i = 0; i < curvePts.length; i++) {
    const a = curvePts[i];
    const b = curvePts[(i + 1) % curvePts.length];
    if (a.distanceToSquared(b) > 1e-6) {
      outlinePath.add(new THREE.LineCurve3(a, b));
    }
  }
  const rimGeo = new THREE.TubeGeometry(outlinePath, 96, 0.062, 8, true);
  const haloGeo = new THREE.TubeGeometry(outlinePath, 72, 0.14, 8, true);

  // 3. Bold crisp forward-pointing chevron (3 stacked inside the shaft, high-readability at gameplay distance)
  const chevShape = new THREE.Shape();
  const cw = 0.50;
  const ch = 0.30;
  const ct = 0.17;
  chevShape.moveTo(0, ch);
  chevShape.lineTo(-cw, -0.10);
  chevShape.lineTo(-cw, -0.10 - ct);
  chevShape.lineTo(0, ch - ct);
  chevShape.lineTo(cw, -0.10 - ct);
  chevShape.lineTo(cw, -0.10);
  chevShape.closePath();
  const chevGeo = new THREE.ShapeGeometry(chevShape);
  chevGeo.rotateX(Math.PI / 2);

  // 4. Tiny sparkle diamond for rim shimmer specks
  const sparkGeo = new THREE.OctahedronGeometry(0.085, 0);

  _sharedBowArrowGeos = { coreGeo, rimGeo, haloGeo, chevGeo, sparkGeo };
  return _sharedBowArrowGeos;
}

function buildBowArrowMesh() {
  const geos = getSharedBowArrowGeos();
  const g = new THREE.Group();

  // Rich saturated translucent body (MeshBasicMaterial avoids sun/bloom blowout so rim & chevrons pop!)
  const mat = new THREE.MeshBasicMaterial({
    color: 0xf46b6b,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const core = new THREE.Mesh(geos.coreGeo, mat);
  core.renderOrder = 2;
  g.add(core);

  // Crisp glowing bright white-tinted neon contour rim (sits cleanly inside/on outer lip)
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const rim = new THREE.Mesh(geos.rimGeo, rimMat);
  rim.position.y = 0.15;
  rim.scale.set(0.95, 1.0, 0.95);
  rim.renderOrder = 3;
  g.add(rim);

  // Soft colored outer neon glow hugging the outer perimeter (subtle, never washes out the body)
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xf46b6b,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(geos.haloGeo, haloMat);
  halo.position.y = 0.04;
  halo.scale.set(1.06, 1.0, 1.06);
  halo.renderOrder = 1;
  g.add(halo);

  // 3 stacked animated forward-scrolling white chevrons inside the shaft
  const chevrons = [];
  const chevZ = [-1.26, -0.72, -0.18];
  for (let i = 0; i < chevZ.length; i++) {
    const cMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cMesh = new THREE.Mesh(geos.chevGeo, cMat);
    cMesh.position.set(0, 0.23, chevZ[i]);
    cMesh.renderOrder = 4;
    g.add(cMesh);
    chevrons.push({ mesh: cMesh, mat: cMat, baseZ: chevZ[i], idx: i });
  }

  // 6 tiny twinkling ambient rim sparkles
  const sparkAnchors = [
    [-1.48, 0.18, 0.55],
    [1.46, 0.22, 0.72],
    [0.54, 0.24, 1.76],
    [-1.0, 0.16, -0.95],
    [1.02, 0.18, -1.25],
    [-0.48, 0.22, 1.68],
  ];
  const sparkles = [];
  for (let i = 0; i < sparkAnchors.length; i++) {
    const [sx, sy, sz] = sparkAnchors[i];
    const sMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sMesh = new THREE.Mesh(geos.sparkGeo, sMat);
    sMesh.position.set(sx, sy, sz);
    sMesh.renderOrder = 5;
    g.add(sMesh);
    sparkles.push({ mesh: sMesh, mat: sMat, bx: sx, by: sy, bz: sz, phase: i * 1.15 });
  }

  g.scale.setScalar(1.56);
  return { group: g, mat, rimMat, haloMat, chevrons, sparkles };
}

function createHarborBeaconTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0.65)');
  g.addColorStop(0.65, 'rgba(255, 255, 255, 0.25)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const HARBOR_BEACON_TEX = createHarborBeaconTexture();

function buildDockBeacon(colorHex) {
  const g = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.position.y = 0.28;
  g.add(ring);

  // Outer glowing harbor curtain (4x taller than harbor objects: ~42 units tall)
  const beamMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: HARBOR_BEACON_TEX,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.0, 42, 20, 1, true),
    beamMat
  );
  beam.position.y = 21.0;
  g.add(beam);

  // Bright flashing inner core spire (~44 units tall)
  const coreMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: HARBOR_BEACON_TEX,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.42, 44, 12, 1, true),
    coreMat
  );
  core.position.y = 22.0;
  g.add(core);

  // Floating high-altitude harbor sign sprite
  const sc = document.createElement('canvas');
  sc.width = 256;
  sc.height = 72;
  const sctx = sc.getContext('2d');
  const signTex = new THREE.CanvasTexture(sc);
  const signMat = new THREE.SpriteMaterial({
    map: signTex,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  const sign = new THREE.Sprite(signMat);
  sign.position.set(0, 26, 0);
  sign.scale.set(16, 4.5, 1);
  g.add(sign);

  let lastSignKey = '';
  const setSign = (text, color) => {
    const key = `${text}|${color}`;
    if (key === lastSignKey) return;
    lastSignKey = key;
    sctx.clearRect(0, 0, sc.width, sc.height);
    sctx.font = 'bold 30px Consolas, monospace';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.lineWidth = 7;
    sctx.strokeStyle = 'rgba(6, 18, 24, 0.92)';
    sctx.strokeText(text, sc.width / 2, sc.height / 2);
    sctx.fillStyle = color;
    sctx.fillText(text, sc.width / 2, sc.height / 2);
    signTex.needsUpdate = true;
  };

  return { group: g, ring, ringMat, beam, beamMat, core, coreMat, sign, setSign };
}

export class CrazyDeliveryManager {
  constructor(
    scene,
    onToast,
    onTimeUp = null,
    onCashEarned = null,
    onMissionReceipt = null,
    onMissionStarted = null
  ) {
    this.scene = scene;
    this.onToast = onToast;
    this.onTimeUp = onTimeUp;
    this.onCashEarned = onCashEarned;
    this.onMissionReceipt = onMissionReceipt;
    this.onMissionStarted = onMissionStarted;
    this.missionStartedAt = 0;

    this.active = false;
    this.phase = 'pick_mission'; // 'pick_mission' | 'to_deliver' | 'defending' | 'bounty_hunt'
    this.cash = 0;
    this.deliveries = 0;
    this.huntMult = 1.0;
    this.specialCounter = 0;
    this.monsters = null;

    this.defenseHarborHp = 0;
    this.defenseHarborMaxHp = 100;
    this.defenseSpawnTimer = 0;
    this.defenseSpawnCount = 0;
    this.defenseOctoSpawned = false;
    this.defenseAttackers = [];
    this.bountyBoss = null;
    this._recycleTimer = 0;

    this.masterTimeLeft = 90;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.clockFreezeTimer = 0;
    this.missionDamaged = false;
    this.cargoDamaged = false;
    this.perfectStreak = 0;
    this.tallyActive = false;
    this._cargoToastCooldown = 0;
    this._missionLastHp = 0;
    this._onTimeExpiredNotified = false;
    this.timeUpTriggered = false;

    this.activeMission = null;
    this.missionChoices = [];
    this.lastOriginIdx = 0;

    this.obstacles = new FieldObstacleManager(scene, {
      onToast,
      getIslands: () => CRAZY_ISLANDS,
      onFortDestroyed: (fort) => {
        this.registerKill('fort', fort.position);
        this.cash += 75;
        this.onToast?.('🏰 MORTAR FORT DESTROYED! +$75 & TIME BONUS!', '#fb923c');
      },
    });
    this.dockBeacons = [];
    this.train = [];
    this.fireworks = [];
    this.whipWaves = [];
    this._tailPeakSwing = 0;
    this._tailWhipCooldown = 0;
    this._wasBoostingWhip = false;
    this._whipToastCd = 0;
    this.bowArrow = null;
    this.combatSystem = null;
    this.spawnField = null;

    const ropeMat = new THREE.LineBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.88,
    });
    this.ropeGeo = new THREE.BufferGeometry();
    this.ropeLine = new THREE.Line(this.ropeGeo, ropeMat);
    this.ropeLine.frustumCulled = false;
    this.ropeLine.visible = false;
  }

  get reefs() {
    return this.obstacles.reefs;
  }
  get mortarForts() {
    return this.obstacles.mortarForts;
  }

  get volcanoes() {
    return this.obstacles.volcanoes;
  }
  get spikeWalls() {
    return this.obstacles.spikeWalls;
  }
  get broadsideSwitches() {
    return this.obstacles.broadsideSwitches;
  }

  setMonsterManager(monsters) {
    this.monsters = monsters;
  }

  setCombatSystem(combatSystem) {
    this.combatSystem = combatSystem;
    this.obstacles.setCombatSystem(combatSystem);
  }

  setSpawnField(spawnField) {
    this.spawnField = spawnField;
  }

  getSpawnObstacles() {
    return {
      harbors: this.dockBeacons,
      ...this.obstacles.getSpawnExclusions(),
    };
  }

  setOnKillReward(cb) {
    this.onKillReward = cb;
  }

  applyKillTime(sec) {
    if (!this.active || this.timeUpTriggered) return;
    this.masterTimeLeft = Math.min(240, this.masterTimeLeft + sec);
  }

  applyKillMult(add) {
    if (!this.active || this.phase === 'pick_mission') return;
    this.huntMult = Math.min(3.5, Math.round((this.huntMult + add) * 100) / 100);
  }

  getHabitatZonesWorld() {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    return CRAZY_HABITAT_ZONES.map((z) => {
      const pos = board
        ? new THREE.Vector3(z.boardFrac[0] * half, 0, z.boardFrac[1] * half)
        : z.dir.clone().multiplyScalar(R);
      const radius = board ? half * z.radiusFrac * 1.4 : R * z.radiusFrac * 1.35;
      return { ...z, pos, radius };
    });
  }

  getHabitatAt(pos) {
    if (!pos) return CALM_HABITAT;
    const zones = this.getHabitatZonesWorld();
    for (const z of zones) {
      if (worldSurfaceDistance(pos, z.pos) <= z.radius) {
        return z;
      }
    }
    return CALM_HABITAT;
  }

  getRouteHabitatSummary(startPos, pickupIdx, deliverIdx) {
    const p1 = getIslandHarborPose(pickupIdx).pos;
    const p2 = getIslandHarborPose(deliverIdx).pos;
    if (this.spawnField) {
      const waypoints = startPos ? [startPos, p1, p2] : [p1, p2];
      const threat = this.spawnField.evaluateRouteThreat(waypoints);
      if (threat.dominantTypes.length > 0) {
        const icons = threat.dominantTypes.map((t) => `${t.icon} ${t.short}`).join(' · ');
        return {
          id: threat.riskTier.toLowerCase(),
          name: `${threat.riskTier} (${icons})`,
          icon: threat.dominantTypes[0].icon,
          color: threat.riskColor,
          threat,
        };
      }
      return {
        id: 'calm',
        name: 'CALM WATERS',
        icon: '🌊',
        color: '#38bdf8',
        threat,
      };
    }
    const samples = [p1, p2];
    if (startPos) {
      samples.push(startPos.clone().lerp(p1, 0.5));
      samples.push(p1.clone().lerp(p2, 0.5));
    }
    for (const pt of samples) {
      if (!isBoardMode()) pt.normalize().multiplyScalar(getPlanetRadius());
      const hab = this.getHabitatAt(pt);
      if (hab.id !== 'calm') return hab;
    }
    return CALM_HABITAT;
  }

  findCorridorSpawnPoint(player, minDist = 24, maxDist = 56) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    if (!player || !player.alive) {
      return board
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(0, 1, 0).multiplyScalar(R);
    }

    const targetInfo = this.getActiveTargetInfo(player.position);
    const fwdDir = player.forward.clone();
    fwdDir.addScaledVector(player.up, -fwdDir.dot(player.up));
    if (fwdDir.lengthSq() < 1e-5) fwdDir.set(0, 0, -1);
    else fwdDir.normalize();

    // Blend player's actual heading (45%) + active route target (55%) to predict future path
    let baseDir = fwdDir.clone();
    if (targetInfo) {
      const toTarget = worldTangentDirection(player.position, player.up, targetInfo.pos, _tmpVec);
      if (toTarget && toTarget.lengthSq() > 1e-5) {
        baseDir.multiplyScalar(0.45).addScaledVector(toTarget, 0.55);
      }
    }
    baseDir.addScaledVector(player.up, -baseDir.dot(player.up));
    if (baseDir.lengthSq() < 1e-5) baseDir.copy(fwdDir);
    else baseDir.normalize();

    const right = new THREE.Vector3().crossVectors(player.up, baseDir).normalize();

    for (let attempt = 0; attempt < 24; attempt++) {
      const dist = minDist + Math.random() * Math.max(4, maxDist - minDist);
      const spreadAngle = (Math.random() - 0.5) * 0.92; // ±26° tight forward corridor cone
      const dir = baseDir
        .clone()
        .multiplyScalar(Math.cos(spreadAngle))
        .addScaledVector(right, Math.sin(spreadAngle))
        .normalize();

      let candidate;
      if (board) {
        const bound = half - 6;
        candidate = new THREE.Vector3(
          Math.max(-bound, Math.min(bound, player.position.x + dir.x * dist)),
          0,
          Math.max(-bound, Math.min(bound, player.position.z + dir.z * dist))
        );
      } else {
        const theta = dist / R;
        const up = player.up
          .clone()
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(dir, Math.sin(theta))
          .normalize();
        candidate = up.multiplyScalar(R);
      }

      let safe = true;
      for (const isl of CRAZY_ISLANDS) {
        const ip = getIslandWorldPos(isl, _tmpVec);
        if (worldSurfaceDistance(candidate, ip) < isl.radius + 7) {
          safe = false;
          break;
        }
      }
      if (safe) return candidate;
    }
    return board
      ? new THREE.Vector3(0, 0, 0)
      : player.up.clone().multiplyScalar(R);
  }

  recycleFarEnemies(dt, player, ships, monsters) {
    if (!this.active || !player || !player.alive) return;
    this._recycleTimer -= dt;
    if (this._recycleTimer > 0) return;
    this._recycleTimer = 1.0;

    const maxKeepDist = 85;
    const behindRecycleDist = 50;
    const shouldRecycle = (enemyPos) => {
      const d = worldSurfaceDistance(player.position, enemyPos);
      if (d > maxKeepDist) return true;
      if (d > behindRecycleDist) {
        const dirToEnemy = worldTangentDirection(player.position, player.up, enemyPos, _tmpVec);
        if (dirToEnemy && dirToEnemy.dot(player.forward) < -0.3) return true;
      }
      return false;
    };

    for (const s of ships) {
      if (!s.alive || s.team !== 'yellow') continue;
      if (shouldRecycle(s.position)) {
        s.alive = false;
        s.sinking = true;
        s.sinkTimer = 99;
      }
    }
    if (monsters) {
      for (const bf of monsters.bombFish) {
        if (!bf.alive || bf.harborTarget) continue;
        if (shouldRecycle(bf.position)) {
          bf.alive = false;
        }
      }
      for (const octo of monsters.octopuses) {
        if (!octo.alive || octo === this.bountyBoss) continue;
        if (shouldRecycle(octo.position)) {
          octo.alive = false;
        }
      }
    }
  }

  _clearSpecialState() {
    for (const bf of this.defenseAttackers) {
      if (bf) bf.harborTarget = null;
    }
    this.defenseAttackers = [];
    this.bountyBoss = null;
    this._recycleTimer = 0;
    this.defenseHarborHp = 0;
    this.defenseSpawnTimer = 0;
    this.defenseSpawnCount = 0;
    this.defenseOctoSpawned = false;
  }

  start(playerPos = null) {
    this.clear();
    this.active = true;
    this.phase = 'pick_mission';
    this.cash = 0;
    this.deliveries = 0;
    this.huntMult = 1.0;
    this.specialCounter = 0;

    this.masterTimeLeft = Math.max(15, BASE_SHIP_STATS.crazyMasterTime ?? 60);
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.clockFreezeTimer = 0;
    this.missionDamaged = false;
    this.cargoDamaged = false;
    this.perfectStreak = 0;
    this.tallyActive = false;
    this._cargoToastCooldown = 0;
    this._missionLastHp = 0;
    this._onTimeExpiredNotified = false;
    this.timeUpTriggered = false;
    this.activeMission = null;
    this.lastOriginIdx = 0;

    if (!this.ropeLine.parent) this.scene.add(this.ropeLine);
    this.bowArrow = buildBowArrowMesh();
    this.scene.add(this.bowArrow.group);

    this._rebuildBeacons();
    this.syncFieldObstacles();
    this.spawnField?.clearAllEntities();
    this.spawnField?.rebuildAllSlots(this.getSpawnObstacles());

    const originIdx = this._findNearestIslandIdx(playerPos || getIslandWorldPos(CRAZY_ISLANDS[0]));
    this.lastOriginIdx = originIdx;
    this.missionChoices = this.generateMissionChoices(originIdx, playerPos);
    const isBossStart = this.missionChoices.length === 1 && this.missionChoices[0].isSpecial;
    this.onToast?.(
      isBossStart
        ? '👑 BOSS STAGE! SAIL TO THE GLOWING HARBOR!'
        : '⚓ SAIL TO ANY GLOWING HARBOR TO START A DELIVERY!',
      isBossStart ? '#c084fc' : '#fde047'
    );
  }

  clear() {
    this.active = false;
    this.tallyActive = false;
    this._clearSpecialState();
    this._clearFireworks();
    this._clearWhipWaves();
    if (this.bowArrow) {
      this.scene.remove(this.bowArrow.group);
      this.bowArrow = null;
    }
    if (this.ropeLine.parent) this.scene.remove(this.ropeLine);
    this.ropeLine.visible = false;

    for (const c of this.train) this.scene.remove(c.visual.group);
    this.train = [];

    for (const b of this.dockBeacons) this.scene.remove(b.visual.group);
    this.dockBeacons = [];

    this.obstacles.clear();
    this.spawnField?.clearAllEntities();
  }

  _findNearestIslandIdx(pos) {
    if (!pos) return 0;
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
      const p = getIslandWorldPos(CRAZY_ISLANDS[i], _tmpVec);
      const d = worldSurfaceDistance(pos, p);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  _rebuildBeacons() {
    for (const b of this.dockBeacons) this.scene.remove(b.visual.group);
    this.dockBeacons = [];

    for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
      const dockRadius = HARBOR_RADIUS;
      const { pos, up } = getIslandHarborPose(i);
      const visual = buildDockBeacon(0x38bdf8);
      visual.group.position.copy(pos);
      if (!isBoardMode()) visual.group.quaternion.setFromUnitVectors(UP_Y, up);
      visual.ring.scale.setScalar(dockRadius);
      visual.beam.scale.set(dockRadius, 1, dockRadius);
      visual.core.scale.set(dockRadius * 0.45, 1, dockRadius * 0.45);
      this.scene.add(visual.group);

      this.dockBeacons.push({
        islandIdx: i,
        position: pos,
        up,
        radius: dockRadius,
        visual,
      });
    }
  }

  getHarborPose(idx, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
    return getIslandHarborPose(idx, outPos, outUp);
  }

  resyncBeaconPose(idx) {
    const b = this.dockBeacons.find((item) => item.islandIdx === idx);
    if (!b || idx < 0 || idx >= CRAZY_ISLANDS.length) return;
    getIslandHarborPose(idx, b.position, b.up);
    b.visual.group.position.copy(b.position);
    if (isBoardMode()) {
      b.visual.group.quaternion.identity();
    } else {
      b.visual.group.quaternion.setFromUnitVectors(UP_Y, b.up);
    }
  }

  syncWorldScale(ratio = 1, prevBoardHalf = null) {
    if (!this.active) return;
    for (let i = 0; i < this.dockBeacons.length; i++) {
      this.resyncBeaconPose(this.dockBeacons[i].islandIdx);
    }
    const prevHalf = prevBoardHalf ?? (ratio > 0 ? getBoardHalfSize() / ratio : null);
    for (const c of this.train) {
      if (c.position && c.up) {
        resnapSurfacePose(c.position, c.up, prevHalf);
        c.visual?.group?.position?.copy(c.position);
        if (!isBoardMode() && c.visual?.group) {
          c.visual.group.quaternion.setFromUnitVectors(UP_Y, c.up);
        }
      }
    }
    this.syncFieldObstacles();
  }

  onIslandsChanged(playerPos = null) {
    if (!this.active) return;
    const maxIdx = Math.max(0, CRAZY_ISLANDS.length - 1);
    this.lastOriginIdx = Math.min(this.lastOriginIdx, maxIdx);
    if (this.activeMission) {
      if (
        this.activeMission.pickupIdx > maxIdx ||
        this.activeMission.deliverIdx > maxIdx
      ) {
        this._clearSpecialState();
        this._clearTrain();
        this.activeMission = null;
        this.phase = 'pick_mission';
        this.hud?.showToast?.('🏝️ Island layout updated — pick a new harbor mission', '#fde047');
      }
    }
    this._rebuildBeacons();
    if (this.phase === 'pick_mission') {
      this.missionChoices = this.generateMissionChoices(this.lastOriginIdx, playerPos);
    }
    this.syncFieldObstacles();
  }

  resyncTopology(playerPos = null) {
    if (!this.active) return;
    if (this.phase === 'to_defense' || this.phase === 'defending' || this.phase === 'bounty_hunt') {
      this._clearSpecialState();
      this.phase = 'pick_mission';
      this.activeMission = null;
    }
    this.obstacles.clear();
    this._rebuildBeacons();
    this.syncFieldObstacles();
    this.spawnField?.clearAllEntities();
    this.spawnField?.rebuildAllSlots(this.getSpawnObstacles());
    this.missionChoices = this.generateMissionChoices(this.lastOriginIdx, playerPos);
  }

  respawnObstacles() {
    if (!this.active) return;
    this.syncFieldObstacles();
  }

  syncFieldObstacles() {
    if (!this.active || !this.spawnField) return;
    this.obstacles.syncFromSpawnField(this.spawnField);
  }

  updateSpikeClusterLive(cluster) {
    if (!this.active) return;
    this.obstacles.updateSpikeClusterLive(cluster);
  }

  checkDirectHit(pos, damage = 20) {
    if (!this.active) return false;
    return this.obstacles.checkDirectHit(pos, damage);
  }

  handleBlast(pos, radius, damage = 20) {
    if (!this.active) return;
    this.obstacles.handleBlast(pos, radius, damage);
  }

  resolveShipCollisions(ships) {
    if (!this.active) return;
    this.obstacles.resolveShipCollisions(ships);
  }

  _estimateObstacleDetour(posA, posB, excludeIdxA, excludeIdxB) {
    const abDist = worldSurfaceDistance(posA, posB);
    if (abDist < 1) return 0;
    let detour = 0;

    // Check blocking islands along segment
    const samples = 6;
    for (let idx = 0; idx < CRAZY_ISLANDS.length; idx++) {
      if (idx === excludeIdxA || idx === excludeIdxB) continue;
      const isl = CRAZY_ISLANDS[idx];
      const ip = getIslandWorldPos(isl, _tmpVec);
      let minSegDist = Infinity;
      for (let s = 1; s < samples; s++) {
        const t = s / samples;
        const p = new THREE.Vector3().lerpVectors(posA, posB, t);
        if (!isBoardMode()) p.normalize().multiplyScalar(getPlanetRadius());
        const d = worldSurfaceDistance(p, ip);
        if (d < minSegDist) minSegDist = d;
      }
      const clearance = isl.radius + 3.5;
      if (minSegDist < clearance) {
        detour += (clearance - minSegDist) * 0.65;
      }
    }

    // Check blocking reefs
    for (const reef of this.reefs) {
      let minSegDist = Infinity;
      for (let s = 1; s < samples; s++) {
        const t = s / samples;
        const p = new THREE.Vector3().lerpVectors(posA, posB, t);
        if (!isBoardMode()) p.normalize().multiplyScalar(getPlanetRadius());
        const d = worldSurfaceDistance(p, reef.position);
        if (d < minSegDist) minSegDist = d;
      }
      const clearance = reef.radius + 2.5;
      if (minSegDist < clearance) {
        detour += (clearance - minSegDist) * 0.5;
      }
    }

    return detour;
  }

  computeMissionBudget(startPos, originIdx, pickupIdx, deliverIdx, crateCount, colorTier) {
    const { pos: pickPos } = getIslandHarborPose(pickupIdx);
    const { pos: delPos } = getIslandHarborPose(deliverIdx);

    const d1Raw = Math.max(8, worldSurfaceDistance(startPos, pickPos) - HARBOR_RADIUS * 0.5);
    const d2Raw = Math.max(10, worldSurfaceDistance(pickPos, delPos) - HARBOR_RADIUS);

    const obs1 = this._estimateObstacleDetour(startPos, pickPos, originIdx, pickupIdx);
    const obs2 = this._estimateObstacleDetour(pickPos, delPos, pickupIdx, deliverIdx);

    const shipSpeed = Math.max(2.0, BASE_SHIP_STATS.shipSpeed || 9.2);
    const drag = Math.max(0, BASE_SHIP_STATS.uberCargoDrag ?? 0.025);
    const loadedMult = Math.max(0.55, 1 - crateCount * drag);

    const tMin = (d1Raw + obs1) / shipSpeed + (d2Raw + obs2) / (shipSpeed * loadedMult) + 3.0;
    const tierMult = colorTier === 'red' ? 1.18 : colorTier === 'green' ? 1.40 : 1.28;
    const userMult = (BASE_SHIP_STATS.crazyTimeMult ?? 1.28) / 1.28;
    const flat = Math.max(0, BASE_SHIP_STATS.crazyFlatBuffer ?? 10);

    return {
      totalDist: Math.round(d1Raw + d2Raw),
      timeLimit: Math.max(14, Math.ceil(tMin * tierMult * userMult + flat)),
    };
  }

  computeDeliveryLegBudget(pickupIdx, deliverIdx, crateCount, colorTier) {
    const { pos: pickPos } = getIslandHarborPose(pickupIdx);
    const { pos: delPos } = getIslandHarborPose(deliverIdx);
    const d2Raw = Math.max(12, worldSurfaceDistance(pickPos, delPos) - HARBOR_RADIUS);
    const obs2 = this._estimateObstacleDetour(pickPos, delPos, pickupIdx, deliverIdx);

    const shipSpeed = Math.max(2.0, BASE_SHIP_STATS.shipSpeed || 9.2);
    const drag = Math.max(0, BASE_SHIP_STATS.uberCargoDrag ?? 0.025);
    const loadedMult = Math.max(0.55, 1 - crateCount * drag);

    const tMin = (d2Raw + obs2) / (shipSpeed * loadedMult) + 2.5;
    const tierMult =
      colorTier === 'red' || colorTier === 'urgent'
        ? 1.18
        : colorTier === 'green'
          ? 1.38
          : 1.28;
    const userMult = (BASE_SHIP_STATS.crazyTimeMult ?? 1.28) / 1.28;
    const flat = Math.max(0, BASE_SHIP_STATS.crazyFlatBuffer ?? 10);

    return {
      legDist: Math.round(d2Raw),
      timeLimit: Math.max(12, Math.ceil(tMin * tierMult * userMult + flat)),
    };
  }

  generateMissionChoices(originIdx = 0, playerPos = null) {
    const startPos = playerPos ? playerPos.clone() : getIslandHarborPose(originIdx).pos;
    const maxSpan = isBoardMode()
      ? getBoardHalfSize() * 1.9
      : Math.PI * getPlanetRadius();

    // Periodic Special Mission (temporarily disabled — both Island Defense & Bounty Hunt boss stages)
    const shouldSpawnSpecial = false;
    if (shouldSpawnSpecial) {
      const specialType = 'bounty'; // Island Defense temporarily disabled
      this.specialCounter += 1;

      const freeIslands = [];
      for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
        if (i === originIdx) continue;
        const { pos } = getIslandHarborPose(i);
        freeIslands.push({ idx: i, dist: worldSurfaceDistance(startPos, pos) });
      }
      if (freeIslands.length > 0) {
        const farEnough = freeIslands.filter((x) => x.dist >= 24);
        let pool = farEnough.length > 0 ? farEnough : freeIslands;
        if (specialType === 'bounty') {
          const midPool = pool.filter(
            (x) => x.dist >= maxSpan * 0.2 && x.dist <= maxSpan * 0.55
          );
          if (midPool.length > 0) pool = midPool;
        }
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        const targetIdx = chosen.idx;
        const rawDist = Math.max(15, chosen.dist);
        const shipSpeed = Math.max(2.0, BASE_SHIP_STATS.shipSpeed || 9.6);
        const flat = Math.max(0, BASE_SHIP_STATS.crazyFlatBuffer ?? 10);
        const arrivalLimit = Math.max(16, Math.ceil((rawDist / shipSpeed) * 1.35 + flat));

        if (specialType === 'defense') {
          const siegeDur = Math.max(15, Math.round(BASE_SHIP_STATS.crazyDefenseDuration ?? 28));
          const harborHp = Math.max(50, Math.round(BASE_SHIP_STATS.crazyDefenseHarborHp ?? 100));
          return [
            {
              id: `sp_def_${this.deliveries}_${this.specialCounter}`,
              type: 'defense',
              isSpecial: true,
              tier: 1,
              requiredGear: null,
              colorTier: 'special',
              label: '👑 BOSS STAGE · ISLAND DEFENSE',
              icon: '🛡️',
              originIdx,
              pickupIdx: targetIdx,
              deliverIdx: targetIdx,
              crateCount: 0,
              baseCash: 720,
              basePts: 720,
              timeLimit: arrivalLimit,
              siegeDuration: siegeDur,
              harborMaxHp: harborHp,
              masterBonusSec: 26,
              distance: Math.round(rawDist),
              desc: `Deploy to ${CRAZY_ISLANDS[targetIdx].name} Harbor and hold off the monster siege for ${siegeDur}s!`,
            },
          ];
        }
        return [
          {
            id: `sp_bty_${this.deliveries}_${this.specialCounter}`,
            type: 'bounty',
            isSpecial: true,
            tier: 1,
            requiredGear: null,
            colorTier: 'special',
            label: '👑 BOSS STAGE · ALPHA KRAKEN',
            icon: '🐙',
            originIdx,
            pickupIdx: targetIdx,
            deliverIdx: targetIdx,
            crateCount: 0,
            baseCash: 680,
            basePts: 680,
            timeLimit: arrivalLimit + 32,
            masterBonusSec: 22,
            distance: Math.round(rawDist),
            desc: `Hunt down the Alpha Octopus terrorizing waters near ${CRAZY_ISLANDS[targetIdx].name}!`,
          },
        ];
      }
    }

    // Stage A: Eligible pickup islands sorted by distance from player's current ship
    const pickupCandidates = [];
    for (let i = 0; i < CRAZY_ISLANDS.length; i++) {
      if (i === originIdx) continue;
      const { pos } = getIslandHarborPose(i);
      const dShip = worldSurfaceDistance(startPos, pos);
      if (dShip < 22) continue;
      pickupCandidates.push({ idx: i, pos, dShip });
    }
    pickupCandidates.sort((a, b) => a.dShip - b.dShip);

    const spawnUrgent = this.deliveries > 0 && this.deliveries % 3 === 1;
    const specs = [
      {
        colorTier: 'red',
        label: 'RUSH',
        crateCount: 2,
        baseCash: 120,
        onTimeBonus: 80,
        masterBonusSec: 8,
        pickupRank: 0, // 1st nearest island
        delMin: 0.32,
        delMax: 0.52,
      },
      spawnUrgent
        ? {
            colorTier: 'urgent',
            label: '⚡ URGENT',
            isUrgent: true,
            crateCount: 3,
            baseCash: 260,
            onTimeBonus: 150,
            urgentBonus: 650,
            masterBonusSec: 16,
            pickupRank: 1, // 2nd nearest island
            delMin: 0.46,
            delMax: 0.72,
          }
        : {
            colorTier: 'yellow',
            label: 'STANDARD',
            crateCount: 3,
            baseCash: 260,
            onTimeBonus: 150,
            masterBonusSec: 14,
            pickupRank: 1, // 2nd nearest island
            delMin: 0.46,
            delMax: 0.72,
          },
      {
        colorTier: 'green',
        label: 'LONG HAUL',
        crateCount: 4,
        baseCash: 480,
        onTimeBonus: 260,
        masterBonusSec: 22,
        pickupRank: 3, // 4th nearest island
        delMin: 0.65,
        delMax: 0.96,
      },
    ];

    const usedPickup = new Set();
    const usedDeliver = new Set();

    const pickPickupIsland = (sp) => {
      const target = pickupCandidates[sp.pickupRank];
      if (target && !usedPickup.has(target.idx)) {
        return target;
      }
      // Fallback if fewer than 4 eligible islands exist: pick the closest unused rank
      const avail = pickupCandidates.filter((c) => !usedPickup.has(c.idx));
      if (avail.length > 0) {
        const clamped = Math.min(sp.pickupRank, avail.length - 1);
        return avail[clamped];
      }
      return pickupCandidates[Math.min(sp.pickupRank, pickupCandidates.length - 1)];
    };

    const pickDeliverIsland = (pickupItem, sp) => {
      const candidates = [];
      for (let d = 0; d < CRAZY_ISLANDS.length; d++) {
        if (d === pickupItem.idx) continue;
        const { pos } = getIslandHarborPose(d);
        candidates.push({ idx: d, dLeg2: worldSurfaceDistance(pickupItem.pos, pos) });
      }
      const minD = sp.delMin * maxSpan;
      const maxD = sp.delMax * maxSpan;
      const unused = candidates.filter((c) => !usedDeliver.has(c.idx));
      const inBand = unused.filter((c) => c.dLeg2 >= minD && c.dLeg2 <= maxD);
      if (inBand.length > 0) {
        return inBand[Math.floor(Math.random() * inBand.length)].idx;
      }
      const farUnused = unused.filter((c) => c.dLeg2 >= minD);
      if (farUnused.length > 0) {
        return farUnused[Math.floor(Math.random() * farUnused.length)].idx;
      }
      const farAny = candidates.filter((c) => c.dLeg2 >= minD);
      if (farAny.length > 0) {
        return farAny[Math.floor(Math.random() * farAny.length)].idx;
      }
      candidates.sort((a, b) => b.dLeg2 - a.dLeg2);
      return candidates[0].idx;
    };

    return specs.map((sp, idx) => {
      const pickupItem = pickPickupIsland(sp);
      usedPickup.add(pickupItem.idx);
      const deliverIdx = pickDeliverIsland(pickupItem, sp);
      usedDeliver.add(deliverIdx);

      const legBudget = this.computeDeliveryLegBudget(
        pickupItem.idx,
        deliverIdx,
        sp.crateCount,
        sp.colorTier
      );
      return {
        id: `m_${this.deliveries}_${idx}`,
        type: 'delivery',
        isSpecial: false,
        isUrgent: Boolean(sp.isUrgent),
        tier: 1,
        requiredGear: null,
        colorTier: sp.colorTier,
        label: sp.label,
        originIdx,
        pickupIdx: pickupItem.idx,
        deliverIdx,
        crateCount: sp.crateCount,
        baseCash: sp.baseCash,
        basePts: sp.baseCash,
        onTimeBonus: sp.onTimeBonus || 100,
        urgentBonus: sp.urgentBonus || 0,
        timeLimit: legBudget.timeLimit,
        masterBonusSec: sp.masterBonusSec,
        distance: legBudget.legDist,
      };
    });
  }

  _spawnSeawardOfHarbor(islandIdx, extraDist = 30, angleJitter = 0.8) {
    const isl = CRAZY_ISLANDS[islandIdx];
    const { pos: hPos, up: hUp } = getIslandHarborPose(islandIdx);
    const pierAngle = islandIdx * 1.45 + (Math.random() - 0.5) * angleJitter;
    if (isBoardMode()) {
      const half = getBoardHalfSize() - 6;
      return new THREE.Vector3(
        Math.max(-half, Math.min(half, hPos.x + Math.sin(pierAngle) * extraDist)),
        0,
        Math.max(-half, Math.min(half, hPos.z + Math.cos(pierAngle) * extraDist))
      );
    }
    const R = getPlanetRadius();
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
    const dir = new THREE.Vector3(Math.sin(pierAngle), 0, Math.cos(pierAngle))
      .applyQuaternion(quat)
      .normalize();
    const theta = extraDist / R;
    return hUp
      .clone()
      .multiplyScalar(Math.cos(theta))
      .addScaledVector(dir, Math.sin(theta))
      .normalize();
  }

  startMissionFromHarbor(mission, player) {
    if (!this.active || !mission || !player) return;
    this._clearSpecialState();
    this._clearTrain();
    this.activeMission = mission;
    this.huntMult = 1.0;
    this.missionStartedAt = performance.now();

    const pickName = CRAZY_ISLANDS[mission.pickupIdx]?.name || 'Harbor';

    if (mission.type === 'defense') {
      this._startDefenseSiege(mission.pickupIdx);
      this.onMissionStarted?.(mission);
      return;
    }

    if (mission.type === 'bounty') {
      const huntLimit = Math.max(
        38,
        Math.round((BASE_SHIP_STATS.crazyDefenseDuration ?? 28) + 22)
      );
      this.phase = 'bounty_hunt';
      this.missionTimeLimit = huntLimit;
      this.missionTimeLeft = huntLimit;
      if (this.monsters) {
        const spawnPt = this._spawnSeawardOfHarbor(mission.pickupIdx, 26, 0.5);
        this.bountyBoss = this.monsters.spawnOctopus(spawnPt, {
          isAlpha: true,
          scale: 1.55,
          hpMult: 2.2,
        });
      }
      sound.playPickup();
      this.onToast?.(
        `👑 ALPHA KRAKEN NEAR ${pickName.toUpperCase()}! SLAY IT IN ${huntLimit}s!`,
        '#f43f5e'
      );
      this.onMissionStarted?.(mission);
      return;
    }

    const legBudget = this.computeDeliveryLegBudget(
      mission.pickupIdx,
      mission.deliverIdx,
      mission.crateCount,
      mission.colorTier
    );
    this.missionTimeLimit = legBudget.timeLimit;
    this.missionTimeLeft = legBudget.timeLimit;
    this.missionDamaged = false;
    this.cargoDamaged = false;
    this._cargoToastCooldown = 0;
    this._missionLastHp = player.hp ?? 100;
    this._onTimeExpiredNotified = false;
    this.masterTimeLeft = Math.min(240, this.masterTimeLeft + legBudget.timeLimit);
    this._spawnTrainForMission(player, mission.crateCount);
    this.phase = 'to_deliver';
    sound.playPickup();

    const delName = CRAZY_ISLANDS[mission.deliverIdx]?.name || 'Destination';
    const nextPerfectPct = (this.perfectStreak + 1) * 15;
    const streakNote =
      this.perfectStreak > 0
        ? ` | ✨ PERFECT CHAIN ×${this.perfectStreak + 1} (+${nextPerfectPct}%)`
        : ` | ✨ NO-DMG +15%`;
    if (mission.isUrgent) {
      this.onToast?.(
        `⚡ URGENT → ${delName.toUpperCase()}! +$${mission.urgentBonus} BONUS IF ON TIME (${legBudget.timeLimit}s) & NO DAMAGE!${streakNote}`,
        '#ff3b9a'
      );
    } else {
      this.onToast?.(
        `📦 CARGO LOADED → ${delName.toUpperCase()}! +$${mission.onTimeBonus || 100} ON-TIME (${legBudget.timeLimit}s)${streakNote}`,
        '#4ade80'
      );
    }
    this.onMissionStarted?.(mission);
  }

  registerKill(kind, worldPos = null, extraTimeBonus = 0) {
    if (!this.active) return null;
    const baseTimeBonus =
      kind === 'fort'
        ? 10
        : kind === 'ship'
          ? 8
          : kind === 'octopus'
            ? 12
            : kind === 'electricEel'
              ? 7
              : kind === 'largeBombFish'
                ? 5
                : 3;
    const timeBonus = baseTimeBonus + Math.max(0, Math.round(extraTimeBonus || 0));
    const multBonus =
      this.phase === 'pick_mission'
        ? 0
        : kind === 'fort'
          ? 0.45
          : kind === 'ship'
            ? 0.35
            : kind === 'octopus'
              ? 0.5
              : kind === 'electricEel'
                ? 0.3
                : kind === 'largeBombFish'
                  ? 0.25
                  : 0.15;

    if (this.onKillReward && worldPos) {
      this.onKillReward({ worldPos: worldPos.clone(), timeBonus, multBonus });
    } else {
      this.applyKillTime(timeBonus);
      if (multBonus > 0) this.applyKillMult(multBonus);
    }
    return { timeBonus, multBonus };
  }

  _clearTrain() {
    for (const c of this.train) this.scene.remove(c.visual.group);
    this.train = [];
    this.ropeLine.visible = false;
  }

  _spawnTrainForMission(player, crateCount) {
    this._clearTrain();
    const spacing = Math.max(2.6, BASE_SHIP_STATS.uberCargoSpacing || 4.6);
    for (let i = 0; i < crateCount; i++) {
      const visual = buildCrateVisual();
      const pos = player.position
        .clone()
        .addScaledVector(player.forward, -(i + 1) * spacing);
      if (!isBoardMode()) {
        pos.normalize().multiplyScalar(getPlanetRadius());
      } else {
        pos.y = 0;
      }
      const up = isBoardMode() ? new THREE.Vector3(0, 1, 0) : pos.clone().normalize();
      visual.group.position.copy(pos);
      this.scene.add(visual.group);
      this.train.push({
        position: pos,
        prevPos: pos.clone(),
        frameDelta: new THREE.Vector3(),
        up,
        forward: player.forward.clone(),
        vel: new THREE.Vector3(),
        latDir: new THREE.Vector3(),
        latSpeed: 0,
        whipCharge: 0,
        whipArmed: false,
        whipHitCd: 0,
        phase: Math.random() * Math.PI * 2,
        maxHp: 3,
        hp: 3,
        invulnTimer: 0,
        hitFlash: 0,
        tiltSign: i % 2 === 0 ? 1 : -1,
        visual,
      });
    }
  }

  getCargoIntegrity() {
    if (!this.train || this.train.length === 0) return 1.0;
    let hpSum = 0;
    let maxSum = 0;
    for (const c of this.train) {
      hpSum += Math.max(0, c.hp ?? 3);
      maxSum += Math.max(1, c.maxHp ?? 3);
    }
    return maxSum > 0 ? hpSum / maxSum : 1.0;
  }

  _syncCrateVisual(crate) {
    const v = crate?.visual;
    if (!v || !v.boxMat) return;
    if (crate.hitFlash > 0) {
      v.boxMat.color.setHex(0xff5555);
      v.strapMat.color.setHex(0xffffff);
      v.flagMat.color.setHex(0xff3b30);
      return;
    }
    const ratio = crate.maxHp > 0 ? crate.hp / crate.maxHp : 1;
    if (ratio >= 0.99) {
      v.boxMat.color.setHex(0xd99b43);
      v.strapMat.color.setHex(0xf5c542);
      v.flagMat.color.setHex(this.activeMission?.isUrgent ? 0xff3b9a : 0xfacc15);
    } else if (ratio > 0.4) {
      v.boxMat.color.setHex(0x9e632b);
      v.strapMat.color.setHex(0xf97316);
      v.flagMat.color.setHex(0xfb923c);
    } else {
      v.boxMat.color.setHex(0x5c3622);
      v.strapMat.color.setHex(0xef4444);
      v.flagMat.color.setHex(0xef4444);
    }
  }

  damageCrate(crate, amount = 1) {
    if (!this.active || this.phase !== 'to_deliver' || !crate) return false;
    if (this._playerRef?.godShieldTimer > 0) return false;
    if (crate.whipArmed) return false; // Boosted Whip Mode parries hazards & protects Perfect Chain!
    if (crate.invulnTimer > 0) return false;
    crate.hp = Math.max(0, (crate.hp ?? 3) - Math.max(1, amount));
    crate.invulnTimer = 1.1;
    crate.hitFlash = 0.35;
    this.cargoDamaged = true;
    this.missionDamaged = true;
    this._syncCrateVisual(crate);
    sound.playHit();

    if (this._cargoToastCooldown <= 0) {
      this._cargoToastCooldown = 1.8;
      const pct = Math.round(this.getCargoIntegrity() * 100);
      if (this.activeMission?.isUrgent && this.missionTimeLeft > 0) {
        this.onToast?.(
          `📦 CARGO HIT (${pct}% INTACT) — URGENT & PERFECT BONUS LOST!`,
          '#f87171'
        );
      } else {
        this.onToast?.(
          `📦 CARGO DAMAGED! (${pct}% INTACT — BONUS REDUCED)`,
          '#fb923c'
        );
      }
    }
    return true;
  }

  repairAllCargo() {
    let repaired = 0;
    if (this.train && this.train.length > 0) {
      for (const c of this.train) {
        const missing = Math.max(0, (c.maxHp ?? 3) - (c.hp ?? 3));
        if (missing > 0) repaired += missing;
        c.hp = c.maxHp ?? 3;
        c.hitFlash = 0;
        c.invulnTimer = Math.max(c.invulnTimer || 0, 1.5);
        this._syncCrateVisual(c);
        if (c.visual?.box) {
          c.visual.box.rotation.set(0, 0, 0);
        }
      }
    }
    const hadDamage = Boolean(this.cargoDamaged || this.missionDamaged || repaired > 0);
    this.cargoDamaged = false;
    this.missionDamaged = false;
    return { repaired, hadDamage };
  }

  damageCargoInRadius(pos, radius, amount = 1) {
    if (!this.active || this.phase !== 'to_deliver' || !this.train?.length || !pos) return 0;
    let hits = 0;
    for (const c of this.train) {
      if (worldSurfaceDistance(pos, c.position) <= radius + 1.6) {
        if (this.damageCrate(c, amount)) hits += 1;
      }
    }
    return hits;
  }

  _checkCrateHazardCollisions() {
    if (!this.train?.length) return;
    const board = isBoardMode();

    // 1. Spike walls hitting towed cargo crates
    const walls = this.obstacles?.spikeWalls || [];
    if (walls.length > 0) {
      for (const c of this.train) {
        if (c.invulnTimer > 0) continue;
        for (const w of walls) {
          const minDist = w.halfThickness + 1.45;
          if (worldSurfaceDistance(c.position, w.position) > w.halfLength + minDist + 2) continue;
          if (board) {
            const cosA = Math.cos(w.angle);
            const sinA = Math.sin(w.angle);
            const axX = cosA;
            const axZ = -sinA;
            const dx = c.position.x - w.position.x;
            const dz = c.position.z - w.position.z;
            const proj = Math.max(-w.halfLength, Math.min(w.halfLength, dx * axX + dz * axZ));
            const cx = w.position.x + axX * proj;
            const cz = w.position.z + axZ * proj;
            if (Math.hypot(c.position.x - cx, c.position.z - cz) < minDist) {
              this.damageCrate(c, 1);
              break;
            }
          } else {
            const axisX = _tmpVec.set(1, 0, 0).applyQuaternion(w.mesh.quaternion).normalize();
            const dVecX = c.position.x - w.position.x;
            const dVecY = c.position.y - w.position.y;
            const dVecZ = c.position.z - w.position.z;
            const proj = Math.max(
              -w.halfLength,
              Math.min(w.halfLength, dVecX * axisX.x + dVecY * axisX.y + dVecZ * axisX.z)
            );
            const cx = w.position.x + axisX.x * proj;
            const cy = w.position.y + axisX.y * proj;
            const cz = w.position.z + axisX.z * proj;
            if (Math.hypot(c.position.x - cx, c.position.y - cy, c.position.z - cz) < minDist) {
              this.damageCrate(c, 1);
              break;
            }
          }
        }
      }
    }

    // 2. Hostile monsters directly striking towed cargo crates
    const mm = this.monsters;
    if (!mm) return;
    for (const c of this.train) {
      if (c.invulnTimer > 0) continue;
      let hit = false;
      if (mm.octopuses) {
        for (const o of mm.octopuses) {
          if (o.alive && worldSurfaceDistance(c.position, o.position) <= (o.radius || 3.2) + 1.4) {
            this.damageCrate(c, 1);
            hit = true;
            break;
          }
        }
      }
      if (!hit && mm.electricEels) {
        for (const e of mm.electricEels) {
          if (e.alive && e.attackActive && worldSurfaceDistance(c.position, e.position) <= 3.6) {
            this.damageCrate(c, 1);
            hit = true;
            break;
          }
        }
      }
      if (!hit && mm.bulletTurtlePacks) {
        for (const pack of mm.bulletTurtlePacks) {
          if (!pack.alive || !pack.babies) continue;
          for (const b of pack.babies) {
            if (b.active && worldSurfaceDistance(c.position, b.position) <= 2.3) {
              this.damageCrate(c, 1);
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
      }
    }
  }

  _updateCrateFollow(c, leaderPos, leaderUp, targetDist, dt, player = null, chainIdx = 0) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const stepDt = Math.min(0.05, Math.max(0.0001, dt));
    const elasticity = Math.max(0, Math.min(1, BASE_SHIP_STATS.uberCargoElasticity ?? 0));
    const swing = Math.max(0, Math.min(1, BASE_SHIP_STATS.uberCargoSwing ?? 0.55));
    const prevX = c.position.x;
    const prevY = c.position.y;
    const prevZ = c.position.z;
    if (c.prevPos) c.prevPos.copy(c.position);

    // 1. Inertial swing drift + centrifugal whip when the ship carves a turn
    if (swing > 0.001) {
      if (player && player.speed > 1.0 && Math.abs(player.turnInput || 0) > 0.01) {
        // Outward centrifugal side vector (opposite to turn direction; amplifies down the tail)
        const side = _tmpVec.crossVectors(c.up, player.forward);
        if (side.lengthSq() > 1e-5) {
          side.normalize();
          const speedRatio = Math.min(1.6, (player.speed || 0) / Math.max(4, player.getMaxSpeed?.() || 10));
          const whipGain = (1 + chainIdx * 0.34) * swing * 18.0 * speedRatio;
          c.vel.addScaledVector(side, -(player.turnInput || 0) * whipGain * stepDt);
        }
      }
      // Integrate inertial momentum with water drag (lower drag = wider, silkier water-ski swing)
      const waterDrag = 4.6 - swing * 3.1;
      c.vel.multiplyScalar(Math.exp(-waterDrag * stepDt));
      if (board) {
        c.vel.y = 0;
      } else {
        c.vel.addScaledVector(c.up, -c.vel.dot(c.up));
      }
      if (c.vel.lengthSq() > 58 * 58) c.vel.setLength(58);
      c.position.addScaledVector(c.vel, stepDt);
    }

    const d = worldSurfaceDistance(leaderPos, c.position);
    const away = worldTangentDirection(leaderPos, leaderUp, c.position, _awayVec);

    // 2. Rope constraint (taut pendulum arc preserves tangential swing velocity; elastic adds spring bounce)
    if (away && d > 0.01) {
      if (elasticity <= 0.001) {
        if (d > targetDist) {
          c.position.set(
            leaderPos.x + away.x * targetDist,
            leaderPos.y + away.y * targetDist,
            leaderPos.z + away.z * targetDist
          );
          if (swing > 0.001) {
            // Remove outward radial velocity while keeping tangential swing velocity intact!
            const vRad = c.vel.dot(away);
            if (vRad > 0) c.vel.addScaledVector(away, -vRad);
          } else {
            c.vel.set(0, 0, 0);
          }
        } else if (d < targetDist * 0.72) {
          const push = (targetDist * 0.72 - d) * Math.min(1, stepDt * 8);
          c.position.addScaledVector(away, push);
        }
      } else {
        const stiffness = 85 - elasticity * 69;
        const damping = 14 - elasticity * 10.2;
        if (d > targetDist) {
          c.vel.x += (leaderPos.x + away.x * targetDist - c.position.x) * stiffness * stepDt;
          c.vel.y += (leaderPos.y + away.y * targetDist - c.position.y) * stiffness * stepDt;
          c.vel.z += (leaderPos.z + away.z * targetDist - c.position.z) * stiffness * stepDt;
        } else if (d < targetDist * 0.72) {
          c.vel.addScaledVector(away, (targetDist * 0.72 - d) * stiffness * 0.55 * stepDt);
        }
        c.vel.multiplyScalar(Math.exp(-damping * stepDt));
        if (board) {
          c.vel.y = 0;
        } else {
          c.vel.addScaledVector(c.up, -c.vel.dot(c.up));
        }
        if (c.vel.lengthSq() > 65 * 65) c.vel.setLength(65);
        c.position.addScaledVector(c.vel, stepDt);
      }
    }

    if (board) {
      c.position.y = 0;
      c.up.set(0, 1, 0);
    } else {
      c.up.copy(c.position).normalize();
      c.position.copy(c.up).multiplyScalar(R);
    }

    // Record exact frame-to-frame surface displacement (pos_now - pos_prevFrame)
    if (c.frameDelta) {
      c.frameDelta.set(c.position.x - prevX, c.position.y - prevY, c.position.z - prevZ);
      if (board) c.frameDelta.y = 0;
      else c.frameDelta.addScaledVector(c.up, -c.frameDelta.dot(c.up));
    }

    // 3. Feed actual frame motion back into inertial velocity so tight rope pulls carry real swing momentum!
    if (swing > 0.001 && elasticity <= 0.001) {
      const vx = (c.position.x - prevX) / stepDt;
      const vy = (c.position.y - prevY) / stepDt;
      const vz = (c.position.z - prevZ) / stepDt;
      const blend = Math.min(1, stepDt * (8.5 - swing * 4.5));
      c.vel.x += (vx - c.vel.x) * blend;
      c.vel.y += (vy - c.vel.y) * blend;
      c.vel.z += (vz - c.vel.z) * blend;
      if (board) c.vel.y = 0;
      else c.vel.addScaledVector(c.up, -c.vel.dot(c.up));
    }

    // 4. Orient crate toward leader & compute lateral banking roll during swing
    const toLeader = worldTangentDirection(c.position, c.up, leaderPos, _tmpVec);
    if (toLeader) {
      c.forward.lerp(toLeader, Math.min(1, stepDt * 10)).normalize();
      c.forward.addScaledVector(c.up, -c.forward.dot(c.up));
      if (c.forward.lengthSq() > 1e-5) c.forward.normalize();
    }
    const crateSide = _awayVec.crossVectors(c.up, c.forward);
    let latSpeed = 0;
    if (crateSide.lengthSq() > 1e-5) {
      crateSide.normalize();
      latSpeed = c.vel.dot(crateSide);
      if (c.latDir) {
        c.latDir.copy(crateSide).multiplyScalar(latSpeed >= 0 ? 1 : -1);
      }
    }
    c.latSpeed = latSpeed;
    const targetRoll = Math.max(-0.48, Math.min(0.48, latSpeed * 0.025 * swing));
    c.swingRoll = (c.swingRoll || 0) + (targetRoll - (c.swingRoll || 0)) * Math.min(1, stepDt * 9);
  }

  _clearWhipWaves() {
    if (!this.whipWaves) return;
    for (const w of this.whipWaves) {
      if (w.group) {
        this.scene.remove(w.group);
        w.bodyMat?.dispose?.();
        w.crestMat?.dispose?.();
      }
    }
    this.whipWaves = [];
  }

  _applyWhipImpact(pos, radius, damage, ships, hitIds = null, isWave = false) {
    let hitAny = false;
    if (this.monsters?.damageInRadius) {
      const mHits = this.monsters.damageInRadius(pos, radius, damage, ships || [], this.combatSystem, true);
      if (mHits > 0) hitAny = true;
    }
    if (ships && ships.length > 0) {
      for (const s of ships) {
        if (!s.alive || s.team === 'blue') continue;
        if (hitIds && hitIds.has(s.id)) continue;
        if (worldSurfaceDistance(pos, s.position) <= radius + (s.radius || 2.2)) {
          hitIds?.add(s.id);
          hitAny = true;
          const sunk = s.takeDamage(damage);
          s.applyStun?.(1.2);
          this.combatSystem?.spawnMonsterSplash?.(s.position, isWave ? 3.8 : 3.0);
          if (sunk) {
            this.combatSystem?.notifyExternalShipSink?.(s, this._playerRef || null);
            this.cash += 50;
            this.onCashEarned?.(50);
            if (this._whipToastCd <= 0) {
              this._whipToastCd = 1.6;
              this.onToast?.('🌀 CARGO WHIP KILL! +$50', '#38f8ff');
            }
          }
        }
      }
    }
    return hitAny;
  }

  spawnWhipWave(originPos, originUp, launchDir, waveScale = 1.0) {
    const dir = launchDir.clone();
    dir.addScaledVector(originUp, -dir.dot(originUp));
    if (dir.lengthSq() < 1e-5) return;
    dir.normalize();

    const brushTex = getWhipBrushTexture();
    const g = new THREE.Group();

    // Primary cel-painted brush-stroke wave (NormalBlending for bold ink/cyan contrast on bright water)
    const bodyMat = new THREE.MeshBasicMaterial({
      map: brushTex,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const body = new THREE.Mesh(WHIP_BRUSH_GEO, bodyMat);
    body.position.set(0, 0.32, 0.85);
    g.add(body);

    // Subtle sunlit additive paint-crest shimmer layer slightly above
    const crestMat = new THREE.MeshBasicMaterial({
      map: brushTex,
      color: 0xe0faff,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const crest = new THREE.Mesh(WHIP_BRUSH_GEO, crestMat);
    crest.position.set(0, 0.48, 1.05);
    crest.scale.set(0.96, 1.0, 0.92);
    g.add(crest);

    const pos = originPos.clone();
    const up = originUp.clone().normalize();
    setSurfaceQuaternion(up, dir, _tmpQuat);
    g.position.copy(pos);
    g.quaternion.copy(_tmpQuat);
    g.scale.setScalar(0.85 * waveScale);
    this.scene.add(g);

    this.combatSystem?.spawnMonsterSplash?.(pos, 3.6 * waveScale);
    sound.playSplash(0.95);
    sound.playWakeGateSlice?.();

    this.whipWaves.push({
      group: g,
      bodyMat,
      crestMat,
      position: pos,
      up,
      forward: dir,
      age: 0,
      maxLife: 0.78 * Math.pow(waveScale, 0.35),
      speed: 34.0,
      waveScale,
      hitIds: new Set(),
      monsterTickCd: 0,
    });
  }

  updateWhipWaves(dt, ships) {
    if (!this.whipWaves || this.whipWaves.length === 0) return;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const B = getBoardHalfSize();
    const baseDmg = Math.max(15, BASE_SHIP_STATS.cargoWhipDamage ?? 55);

    for (let i = this.whipWaves.length - 1; i >= 0; i--) {
      const w = this.whipWaves[i];
      w.age += dt;
      const t = w.age / w.maxLife;
      if (t >= 1) {
        this.scene.remove(w.group);
        w.bodyMat?.dispose?.();
        w.crestMat?.dispose?.();
        this.whipWaves.splice(i, 1);
        continue;
      }

      const step = w.speed * (1 - t * 0.35) * dt;
      if (board) {
        w.position.x += w.forward.x * step;
        w.position.z += w.forward.z * step;
        w.position.y = 0;
        w.up.set(0, 1, 0);
        if (Math.abs(w.position.x) > B - 1.5 || Math.abs(w.position.z) > B - 1.5) {
          w.age = w.maxLife;
          continue;
        }
      } else {
        const theta = step / R;
        w.up
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(w.forward, Math.sin(theta))
          .normalize();
        w.forward.addScaledVector(w.up, -w.forward.dot(w.up)).normalize();
        w.position.copy(w.up).multiplyScalar(R);
      }

      const sc = (0.78 + Math.pow(t, 0.65) * 1.42) * w.waveScale;
      const zStretch = (1.18 - t * 0.28) * w.waveScale;
      w.group.position.copy(w.position);
      setSurfaceQuaternion(w.up, w.forward, _tmpQuat);
      w.group.quaternion.copy(_tmpQuat);
      w.group.scale.set(sc, 1.0, sc * 0.85 * (zStretch / w.waveScale));
      w.bodyMat.opacity = Math.max(0, (1 - t * t) * 0.96);
      w.crestMat.opacity = Math.max(0, (1 - t) * 0.42);

      w.monsterTickCd -= dt;
      if (w.monsterTickCd <= 0) {
        w.monsterTickCd = 0.08;
        const hitRadius = 3.2 * sc;
        this._applyWhipImpact(w.position, hitRadius, baseDmg, ships, w.hitIds, true);
      }
    }
  }

  _clearFireworks() {
    if (!this.fireworks) return;
    for (const fw of this.fireworks) {
      if (fw.mesh) {
        this.scene.remove(fw.mesh);
        fw.mesh.material?.dispose?.();
      }
    }
    this.fireworks = [];
  }

  spawnDeliveryFireworks(islandIdx, isUrgent = false, isPerfect = false) {
    if (BASE_SHIP_STATS.crazyDeliveryFireworks === false) return;
    const { pos, up } = getIslandHarborPose(islandIdx);
    const ref = Math.abs(up.y) < 0.9 ? UP_Y : new THREE.Vector3(1, 0, 0);
    _fwTanA.crossVectors(up, ref).normalize();
    _fwTanB.crossVectors(up, _fwTanA).normalize();

    const palette = isUrgent
      ? [0xff3b9a, 0xfde047, 0x38bdf8, 0xffffff, 0xf97316]
      : isPerfect
        ? [0xfde047, 0x4ade80, 0x38bdf8, 0xfb923c, 0xc084fc]
        : [0xfde047, 0x4ade80, 0x38bdf8, 0xfb923c];

    const burstCount = isUrgent || isPerfect ? 4 : 3;
    const offsets = [
      [0, 0, 14.5],
      [-7.2, 3.6, 17.5],
      [7.4, -3.2, 16.5],
      [0.8, 6.8, 20.5],
    ];

    for (let b = 0; b < burstCount; b++) {
      const delay = b * 0.24;
      const [ox, oz, baseH] = offsets[b % offsets.length];
      const spreadA = ox + (Math.random() - 0.5) * 2.4;
      const spreadB = oz + (Math.random() - 0.5) * 2.4;
      const height = baseH + Math.random() * 2.2;

      const origin = pos
        .clone()
        .addScaledVector(up, height)
        .addScaledVector(_fwTanA, spreadA)
        .addScaledVector(_fwTanB, spreadB);

      const mainColor = palette[b % palette.length];
      const coreColor = palette[(b + 2) % palette.length];

      // 1. Bright detonation flash orb
      const flashMat = new THREE.MeshBasicMaterial({
        color: 0xfffbeb,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flashMesh = new THREE.Mesh(FW_FLASH_GEO, flashMat);
      flashMesh.position.copy(origin);
      flashMesh.visible = delay <= 0;
      flashMesh.scale.setScalar(0.5);
      this.scene.add(flashMesh);
      this.fireworks.push({
        kind: 'flash',
        mesh: flashMesh,
        delay,
        age: 0,
        maxLife: 0.28,
        maxScale: isUrgent ? 6.4 : 5.2,
      });

      // 2. Double expanding shockwave rings (colored outer + white tilted inner)
      for (let r = 0; r < 2; r++) {
        const ringMat = new THREE.MeshBasicMaterial({
          color: r === 0 ? mainColor : 0xffffff,
          transparent: true,
          opacity: r === 0 ? 0.95 : 0.8,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(FW_RING_GEO, ringMat);
        ringMesh.position.copy(origin);
        ringMesh.quaternion.setFromUnitVectors(UP_Y, up);
        ringMesh.rotateX(r === 0 ? Math.PI / 2 : Math.PI * 0.28);
        if (r === 1) ringMesh.rotateY(b * 1.1);
        ringMesh.visible = delay <= 0;
        ringMesh.scale.setScalar(0.4);
        this.scene.add(ringMesh);
        this.fireworks.push({
          kind: 'ring',
          mesh: ringMesh,
          delay,
          age: 0,
          maxLife: r === 0 ? 0.68 : 0.48,
          maxScale: (r === 0 ? 11.2 : 7.6) + (isUrgent ? 2.4 : 0),
          playPop: r === 0,
        });
      }

      // 3. Outer blazing comet streaks (chrysanthemum shell)
      const streakCount = isUrgent ? 24 : 20;
      for (let i = 0; i < streakCount; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / streakCount);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i + b * 0.8;
        const speed = 15.5 + Math.random() * 8.5;
        const vel = new THREE.Vector3()
          .addScaledVector(_fwTanA, Math.sin(phi) * Math.cos(theta) * speed)
          .addScaledVector(_fwTanB, Math.sin(phi) * Math.sin(theta) * speed)
          .addScaledVector(up, Math.cos(phi) * speed + 3.5);

        const col = i % 3 === 0 ? 0xffffff : palette[(i + b) % palette.length];
        const mat = new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 1.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(FW_STREAK_GEO, mat);
        mesh.position.copy(origin);
        mesh.visible = delay <= 0;
        this.scene.add(mesh);
        this.fireworks.push({
          kind: 'streak',
          mesh,
          vel,
          up: up.clone(),
          delay,
          age: 0,
          maxLife: 0.92 + Math.random() * 0.36,
          twinklePhase: Math.random() * Math.PI * 2,
        });
      }

      // 4. Inner contrasting glitter star burst
      const innerCount = 12;
      for (let i = 0; i < innerCount; i++) {
        const theta = (Math.PI * 2 * i) / innerCount + (Math.random() - 0.5) * 0.3;
        const elev = (Math.random() - 0.2) * 1.1;
        const speed = 8.0 + Math.random() * 4.5;
        const vel = new THREE.Vector3()
          .addScaledVector(_fwTanA, Math.cos(theta) * Math.cos(elev) * speed)
          .addScaledVector(_fwTanB, Math.sin(theta) * Math.cos(elev) * speed)
          .addScaledVector(up, Math.sin(elev) * speed + 2.5);

        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? coreColor : 0xfef08a,
          transparent: true,
          opacity: 1.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(FW_SPARK_GEO, mat);
        mesh.position.copy(origin);
        mesh.visible = delay <= 0;
        this.scene.add(mesh);
        this.fireworks.push({
          kind: 'spark',
          mesh,
          vel,
          up: up.clone(),
          delay: delay + 0.04,
          age: 0,
          maxLife: 0.85 + Math.random() * 0.3,
          twinklePhase: Math.random() * Math.PI * 2,
        });
      }
    }
  }

  updateFireworks(dt) {
    if (!this.fireworks || this.fireworks.length === 0) return;
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const fw = this.fireworks[i];
      if (fw.delay > 0) {
        fw.delay -= dt;
        if (fw.delay <= 0) {
          fw.mesh.visible = true;
          if (fw.playPop) sound.playSplash(0.45);
        }
        continue;
      }
      fw.age += dt;
      const t = fw.age / fw.maxLife;
      if (t >= 1) {
        this.scene.remove(fw.mesh);
        fw.mesh.material?.dispose?.();
        this.fireworks.splice(i, 1);
        continue;
      }
      if (fw.kind === 'flash') {
        const ease = 1 - Math.pow(1 - t, 3);
        fw.mesh.scale.setScalar(0.5 + ease * fw.maxScale);
        fw.mesh.material.opacity = Math.max(0, (1 - t) * (1 - t) * 0.95);
      } else if (fw.kind === 'ring') {
        const ease = 1 - Math.pow(1 - t, 3);
        fw.mesh.scale.setScalar(0.4 + ease * fw.maxScale);
        fw.mesh.material.opacity = Math.max(0, (1 - t) * 0.92);
      } else if (fw.kind === 'streak') {
        fw.vel.multiplyScalar(Math.pow(0.24, dt));
        fw.vel.addScaledVector(fw.up, -12.0 * dt);
        fw.mesh.position.addScaledVector(fw.vel, dt);
        const spd = fw.vel.length();
        if (spd > 0.2) {
          _fwVelDir.copy(fw.vel).divideScalar(spd);
          fw.mesh.quaternion.setFromUnitVectors(UP_Y, _fwVelDir);
        }
        const stretch = Math.max(0.35, Math.min(1.6, spd * 0.085));
        const width = Math.max(0.15, 1.25 - t * 0.95);
        fw.mesh.scale.set(width, stretch, width);
        const twinkle = t > 0.55 ? 0.55 + 0.45 * Math.sin(fw.age * 38 + fw.twinklePhase) : 1.0;
        fw.mesh.material.opacity = Math.max(0, (1 - t * t) * twinkle);
      } else {
        fw.vel.multiplyScalar(Math.pow(0.22, dt));
        fw.vel.addScaledVector(fw.up, -10.5 * dt);
        fw.mesh.position.addScaledVector(fw.vel, dt);
        fw.mesh.rotation.x += dt * 8;
        fw.mesh.rotation.y += dt * 10;
        const twinkle = 0.65 + 0.35 * Math.sin(fw.age * 32 + fw.twinklePhase);
        const sc = Math.max(0.08, (1 - t * 0.85) * 1.25 * twinkle);
        fw.mesh.scale.setScalar(sc);
        fw.mesh.material.opacity = Math.max(0, (1 - t * t) * twinkle);
      }
    }
  }

  update(dt, time, player, ships = []) {
    if (!this.active) return;
    this._playerRef = player || null;
    this.updateFireworks(dt);
    this.updateWhipWaves(dt, ships);
    if (this._tailWhipCooldown > 0) this._tailWhipCooldown = Math.max(0, this._tailWhipCooldown - dt);
    if (this._whipToastCd > 0) this._whipToastCd = Math.max(0, this._whipToastCd - dt);

    // 1. Master Clock countdown (paused during Boss fights, Dev Mode, or Freeze Clock!)
    const devMode = Boolean(BASE_SHIP_STATS.godMode);
    if (this.clockFreezeTimer > 0) {
      this.clockFreezeTimer = Math.max(0, this.clockFreezeTimer - dt);
    }
    const clockFrozen = this.clockFreezeTimer > 0;
    const inBossFight = this.phase === 'defending' || this.phase === 'bounty_hunt';
    if (!this.timeUpTriggered && !inBossFight && !devMode && !clockFrozen) {
      this.masterTimeLeft = Math.max(0, this.masterTimeLeft - dt);
      if (this.masterTimeLeft <= 0) {
        this.timeUpTriggered = true;
        this.onTimeUp?.();
        return;
      }
    }

    // 2. Mission Fare Timer countdown (and Special Mission win/fail checks)
    if (this.phase === 'bounty_hunt' && this.activeMission) {
      if (this.bountyBoss && !this.bountyBoss.alive) {
        const ratio = this.missionTimeLimit > 0 ? this.missionTimeLeft / this.missionTimeLimit : 0;
        const speedBonus = ratio >= 0.35 ? 160 : ratio >= 0.1 ? 80 : 0;
        this._completeSpecialMission(player, this.activeMission.pickupIdx, {
          gradeTag: 'MONSTER SLAIN!',
          bonusCash: speedBonus,
          bonusLabel: 'Speed Bonus',
        });
        return;
      }
      if (!devMode) {
        this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
        if (this.missionTimeLeft <= 0) {
          this._failMission(player, 'BOUNTY ESCAPED!');
          return;
        }
      }
    } else if (this.phase === 'defending' && this.activeMission) {
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
      this._updateDefenseSiege(dt, player);
      if (!this.active) return;
      if (this.defenseHarborHp <= 0) {
        this._failMission(player, 'HARBOR OVERRUN!');
        return;
      } else if (this.missionTimeLeft <= 0) {
        const hpRatio = this.defenseHarborMaxHp > 0 ? this.defenseHarborHp / this.defenseHarborMaxHp : 0;
        const integrityBonus = hpRatio >= 0.75 ? 200 : hpRatio >= 0.4 ? 100 : 0;
        this._completeSpecialMission(player, this.activeMission.pickupIdx, {
          gradeTag: hpRatio >= 0.75 ? 'HEROIC DEFENSE!' : 'HARBOR SAVED!',
          bonusCash: integrityBonus,
          bonusLabel: 'Harbor Integrity',
        });
        return;
      }
    } else if (this.phase !== 'pick_mission' && this.activeMission) {
      // Track hull damage during active deliveries (used for Urgent No-Damage bonus)
      if (this.phase === 'to_deliver' && player && player.alive) {
        if (!this.missionDamaged && player.hp < this._missionLastHp - 0.01) {
          this.missionDamaged = true;
          if (this.activeMission.isUrgent && this.missionTimeLeft > 0) {
            this.onToast?.('⚠️ HULL DAMAGED — URGENT NO-DAMAGE BONUS LOST!', '#fb923c');
          }
        }
        this._missionLastHp = player.hp;
      }

      // Bonus timer ticks down without failing the delivery
      if (!devMode && !clockFrozen && this.missionTimeLeft > 0) {
        this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
        if (this.missionTimeLeft <= 0 && !this._onTimeExpiredNotified) {
          this._onTimeExpiredNotified = true;
          this.onToast?.('⏱️ ON-TIME BONUS EXPIRED — DELIVER FOR BASE PAY!', '#fb923c');
        }
      }
    }

    // 2.5 Update Spike Walls, Broadside Switches, and Anchored Mortar Forts
    this.obstacles.update(dt, time, player);

    // 3. Animate harbor beacons (ALL mission harbors glow in pick_mission; ONLY destination glows once selected!)
    const missionByPickup = new Map();
    if (this.phase === 'pick_mission') {
      for (const m of this.missionChoices || []) {
        missionByPickup.set(m.pickupIdx, m);
      }
    }

    for (const b of this.dockBeacons) {
      const idx = b.islandIdx;
      let visible = false;
      let isActiveContractHarbor = false;
      let colorHex = 0x38bdf8;
      let signText = '';
      let signColor = '#7dd3fc';
      const pickupMission = missionByPickup.get(idx) || null;

      if (this.phase === 'pick_mission' && pickupMission) {
        const tierVis = getMissionTierVisual(pickupMission.colorTier);
        visible = true;
        isActiveContractHarbor = true;
        colorHex = tierVis.hex;
        signText = formatMissionPriceLabel(pickupMission);
        signColor = tierVis.signCss;
      } else if (this.phase === 'to_pickup' && this.activeMission?.pickupIdx === idx) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = 0xfacc15;
        signText = formatMissionPriceLabel(this.activeMission);
        signColor = '#fde047';
      } else if (this.phase === 'to_deliver' && this.activeMission?.deliverIdx === idx) {
        const urgentLive =
          this.activeMission.isUrgent && !this.missionDamaged && this.missionTimeLeft > 0;
        visible = true;
        isActiveContractHarbor = true;
        colorHex = urgentLive ? 0xff3b9a : 0x4ade80;
        signText = urgentLive
          ? `⚡🏁 $${Math.round(this.activeMission.baseCash || 0)}`
          : `🏁 $${Math.round(this.activeMission.baseCash || 0)}`;
        signColor = urgentLive ? '#ff85c0' : '#86efac';
      } else if (
        (this.phase === 'to_defense' || this.phase === 'defending') &&
        this.activeMission?.pickupIdx === idx
      ) {
        visible = true;
        isActiveContractHarbor = true;
        colorHex = this.phase === 'defending' ? 0xf43f5e : 0xc084fc;
        signText = this.phase === 'defending' ? '🛡️ DEFEND!' : formatMissionPriceLabel(this.activeMission);
        signColor = '#f5d0fe';
      }

      b.visual.group.visible = visible;
      if (visible) {
        const flash = isActiveContractHarbor ? 0.5 + 0.5 * Math.sin(time * 7.5 + idx * 0.9) : 0.35;
        b.visual.ringMat.color.setHex(colorHex);
        b.visual.beamMat.color.setHex(colorHex);
        b.visual.coreMat.color.setHex(colorHex);
        b.visual.ringMat.opacity = isActiveContractHarbor ? 0.65 + flash * 0.35 : 0.65;
        b.visual.beamMat.opacity = isActiveContractHarbor ? 0.30 + flash * 0.42 : 0.22;
        b.visual.coreMat.opacity = isActiveContractHarbor ? 0.42 + flash * 0.52 : 0.25;
        const pulse = 1 + Math.sin(time * (isActiveContractHarbor ? 6.2 : 3.2) + idx) * (isActiveContractHarbor ? 0.08 : 0.03);
        b.visual.ring.scale.setScalar(b.radius * pulse);
        b.visual.beam.scale.set(b.radius * (isActiveContractHarbor ? 1.0 + flash * 0.12 : 0.85), 1, b.radius * (isActiveContractHarbor ? 1.0 + flash * 0.12 : 0.85));
        b.visual.core.scale.set(b.radius * (0.35 + flash * 0.25), 1, b.radius * (0.35 + flash * 0.25));
        b.visual.sign.visible = isActiveContractHarbor;
        if (isActiveContractHarbor) {
          b.visual.setSign(signText, signColor);
        }
      }

      if (visible && player && player.alive) {
        const d = worldSurfaceDistance(player.position, b.position);
        if (d <= b.radius + player.radius * 0.6) {
          if (this.phase === 'pick_mission' && pickupMission) {
            this.lastOriginIdx = idx;
            this.startMissionFromHarbor(pickupMission, player);
            return;
          }
          if (this.phase === 'to_pickup' && this.activeMission?.pickupIdx === idx) {
            this._spawnTrainForMission(player, this.activeMission.crateCount);
            this.phase = 'to_deliver';
            sound.playPickup();
            const delName = CRAZY_ISLANDS[this.activeMission.deliverIdx]?.name || 'Destination';
            this.onToast?.(`📦 CARGO LOADED! RUSH TO ${delName.toUpperCase()}!`, '#4ade80');
          } else if (this.phase === 'to_deliver' && this.activeMission?.deliverIdx === idx) {
            this._completeDelivery(player, idx);
            return;
          } else if (this.phase === 'to_defense' && this.activeMission?.pickupIdx === idx) {
            this._startDefenseSiege(idx);
          }
        }
      }
    }

    // 4. Update towed cargo train & rope
    if (this._cargoToastCooldown > 0) {
      this._cargoToastCooldown = Math.max(0, this._cargoToastCooldown - dt);
    }
    if (player && player.alive && this.train.length > 0) {
      this._checkCrateHazardCollisions();
      const dragPerCrate = Math.max(0, BASE_SHIP_STATS.uberCargoDrag ?? 0.025);
      player.cargoSpeedMult = Math.max(0.55, 1 - this.train.length * dragPerCrate);
      const baseSpacing = Math.max(2.6, BASE_SHIP_STATS.uberCargoSpacing || 4.6);

      const ropePoints = [
        player.position
          .clone()
          .addScaledVector(player.up, 0.75)
          .addScaledVector(player.forward, -2.8),
      ];

      let maxWhipCharge = 0;
      const whipBaseDmg = Math.max(15, BASE_SHIP_STATS.cargoWhipDamage ?? 55);
      const waveEnabled = BASE_SHIP_STATS.cargoWhipWaveEnabled !== false;
      const waveScale = Math.max(0.5, Math.min(2.2, BASE_SHIP_STATS.cargoWhipWaveSize ?? 1.0));

      for (let i = 0; i < this.train.length; i++) {
        const c = this.train[i];
        const isTail = i === this.train.length - 1;
        if (c.invulnTimer > 0) c.invulnTimer = Math.max(0, c.invulnTimer - dt);
        if (c.whipHitCd > 0) c.whipHitCd = Math.max(0, c.whipHitCd - dt);
        if (c.hitFlash > 0) {
          c.hitFlash = Math.max(0, c.hitFlash - dt);
          if (c.hitFlash <= 0) this._syncCrateVisual(c);
        }
        const leader = i === 0 ? player : this.train[i - 1];
        const dist = i === 0 ? baseSpacing + 1.2 : baseSpacing;
        this._updateCrateFollow(c, leader.position, leader.up, dist, dt, player, i);

        // Charge Whip Mode when boosting + swinging/carving
        const latAbs = Math.abs(c.latSpeed || 0);
        const carvingBoost = Boolean(
          player.isBoosting && (latAbs >= 3.8 || Math.abs(player.turnInput || 0) > 0.25)
        );
        if (carvingBoost) {
          const chargeRate = 2.6 + Math.min(2.4, latAbs * 0.16) + (isTail ? 0.5 : 0);
          c.whipCharge = Math.min(1.0, (c.whipCharge || 0) + dt * chargeRate);
        } else {
          c.whipCharge = Math.max(0.0, (c.whipCharge || 0) - dt * 2.1);
        }
        c.whipArmed = c.whipCharge >= 0.45;
        if (c.whipCharge > maxWhipCharge) maxWhipCharge = c.whipCharge;

        // Direct Whip-Slam contact damage when charged!
        if (c.whipArmed && c.whipHitCd <= 0) {
          const hitR = isTail ? 4.2 : 3.2;
          const hitDmg = Math.round(whipBaseDmg * (isTail ? 1.35 : 1.0));
          if (this._applyWhipImpact(c.position, hitR, hitDmg, ships, null, false)) {
            c.whipHitCd = 0.26;
            sound.playHit();
            this.combatSystem?.spawnMonsterSplash?.(c.position, isTail ? 3.8 : 2.8);
          }
        }

        // Visual transformation: glowing hydro-shield aura + slight scale surge
        if (c.visual.aura && c.visual.auraMat) {
          const showAura = c.whipCharge > 0.15;
          c.visual.aura.visible = showAura;
          if (showAura) {
            const pulse = 0.5 + 0.5 * Math.sin(time * 24 + i * 1.4);
            c.visual.auraMat.color.setHex(isTail && c.whipCharge >= 0.72 ? 0xfde047 : 0x38f8ff);
            c.visual.auraMat.opacity = Math.min(0.62, (c.whipCharge - 0.15) * (0.55 + pulse * 0.25));
            c.visual.aura.scale.setScalar(1.0 + c.whipCharge * 0.16 + pulse * 0.05);
          }
        }

        const dmgLevel = Math.max(0, (c.maxHp ?? 3) - (c.hp ?? 3));
        const bob = Math.sin(time * 3.4 + c.phase) * 0.16;
        c.visual.group.position.copy(c.position).addScaledVector(c.up, bob);
        setSurfaceQuaternion(c.up, c.forward, _tmpQuat);
        c.visual.group.quaternion.copy(_tmpQuat);
        c.visual.group.scale.setScalar(1.0 + c.whipCharge * 0.12);
        if (c.visual.box) {
          const shake = c.hitFlash > 0 ? Math.sin(time * 55) * 0.18 : 0;
          c.visual.box.rotation.z = dmgLevel * 0.11 * (c.tiltSign || 1) + (c.swingRoll || 0) + shake;
          c.visual.box.rotation.x = dmgLevel * 0.06;
        }
        ropePoints.push(c.position.clone().addScaledVector(c.up, 0.75));
      }

      // Option B/C: "Crack the Whip" — fling a crescent Surf Wave off the tail crate!
      const tail = this.train[this.train.length - 1];
      if (waveEnabled && tail) {
        const tailLat = Math.abs(tail.latSpeed || 0);
        if (tail.whipCharge >= 0.65 && tailLat > this._tailPeakSwing) {
          this._tailPeakSwing = tailLat;
        }
        const snapBack = this._tailPeakSwing >= 8.5 && tailLat < this._tailPeakSwing * 0.84;
        const boostReleaseSnap = !player.isBoosting && this._wasBoostingWhip && tail.whipCharge >= 0.55;
        const extremeCrack = tail.whipCharge >= 0.88 && tailLat >= 14.5;

        if (this._tailWhipCooldown <= 0 && (snapBack || boostReleaseSnap || extremeCrack)) {
          // Exact frame-to-frame tail swing vector: tail.position - tail.prevPos!
          const launchDir = new THREE.Vector3();
          if (tail.frameDelta && tail.frameDelta.lengthSq() > 1e-6) {
            launchDir.copy(tail.frameDelta).normalize();
          } else if (tail.vel && tail.vel.lengthSq() > 1e-4) {
            launchDir.copy(tail.vel).normalize();
          } else if (tail.latDir && tail.latDir.lengthSq() > 0.1) {
            launchDir.copy(tail.latDir).normalize();
          } else {
            launchDir.copy(player.forward).normalize();
          }
          this.spawnWhipWave(tail.position, tail.up, launchDir, waveScale);
          this._tailWhipCooldown = 0.85;
          this._tailPeakSwing = 0;
        }
        if (tail.whipCharge < 0.25) {
          this._tailPeakSwing = 0;
        }
        this._wasBoostingWhip = Boolean(player.isBoosting && tail.whipCharge >= 0.55);
      }

      // Shift tow rope color from calm gold -> crackling electric cyan as whip charges!
      if (this.ropeLine?.material?.color) {
        this.ropeLine.material.color.setHex(maxWhipCharge >= 0.45 ? 0x38f8ff : 0xfde68a);
      }

      this.ropeGeo.setFromPoints(ropePoints);
      this.ropeLine.visible = true;
    } else {
      if (player) player.cargoSpeedMult = 1.0;
      this.ropeLine.visible = false;
    }

    // 5. Update 3D Overhead Bow Arrow
    this._updateBowArrow(time, player);
  }

  _startDefenseSiege(islandIdx) {
    const m = this.activeMission;
    if (!m) return;
    this.phase = 'defending';
    this.defenseHarborMaxHp = m.harborMaxHp || 100;
    this.defenseHarborHp = this.defenseHarborMaxHp;
    this.missionTimeLimit = m.siegeDuration || 28;
    this.missionTimeLeft = this.missionTimeLimit;
    this.defenseSpawnTimer = 0.5;
    this.defenseSpawnCount = 0;
    this.defenseOctoSpawned = false;
    this.defenseAttackers = [];
    sound.playPickup();
    this.onToast?.(
      `👑 BOSS STAGE STARTED! DEFEND ${CRAZY_ISLANDS[islandIdx].name.toUpperCase()} HARBOR FOR ${this.missionTimeLimit}s!`,
      '#f43f5e'
    );
  }

  _damageDefenseHarbor(dmg) {
    if (this.phase !== 'defending') return;
    this.defenseHarborHp = Math.max(0, this.defenseHarborHp - dmg);
    this.onToast?.(`💥 HARBOR HIT! (-${dmg} HP)`, '#f87171');
  }

  _updateDefenseSiege(dt) {
    if (!this.monsters || !this.activeMission) return;
    const idx = this.activeMission.pickupIdx;
    const { pos: harborPos } = getIslandHarborPose(idx);
    const isl = CRAZY_ISLANDS[idx];

    this.defenseSpawnTimer -= dt;
    if (this.defenseSpawnTimer <= 0) {
      this.defenseSpawnTimer = 2.8;
      this.defenseSpawnCount += 1;
      for (let k = 0; k < 2; k++) {
        const isLarge = k === 1 && this.defenseSpawnCount % 2 === 0;
        const spawnPt = this._spawnSeawardOfHarbor(idx, 36 + Math.random() * 10, 1.35);
        const bf = this.monsters.spawnBombFish(spawnPt, isLarge);
        if (bf) {
          bf.harborTarget = {
            pos: harborPos.clone(),
            radius: HARBOR_RADIUS,
            islandDir: isl.dir,
            onHit: (dmg) => this._damageDefenseHarbor(dmg),
          };
          this.defenseAttackers.push(bf);
        }
      }
    }

    if (!this.defenseOctoSpawned && this.missionTimeLeft <= this.missionTimeLimit * 0.55) {
      this.defenseOctoSpawned = true;
      const octoPt = this._spawnSeawardOfHarbor(idx, 34, 0.9);
      this.monsters.spawnOctopus(octoPt);
      this.onToast?.('🐙 OCTOPUS JOINED THE SIEGE!', '#c084fc');
    }
  }

  _failMission(player, reasonTag = 'FAILED TO DELIVER') {
    const m = this.activeMission;
    this._clearTrain();
    this._clearSpecialState();
    if (player) player.cargoSpeedMult = 1.0;
    this.phase = 'pick_mission';
    this.activeMission = null;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.huntMult = 1.0;

    const nearestIdx = this._findNearestIslandIdx(player?.position);
    this.lastOriginIdx = nearestIdx;
    this.missionChoices = this.generateMissionChoices(nearestIdx, player?.position);
    const receipt = {
      failed: true,
      isSpecial: Boolean(m?.isSpecial),
      speedTag: reasonTag,
      baseCash: 0,
      huntMult: 1,
      speedCashBonus: 0,
      payout: 0,
      timeAdded: 0,
      deliveries: this.deliveries,
    };
    this.onMissionReceipt?.(receipt);
  }

  _completeSpecialMission(player, islandIdx, extra = {}) {
    const m = this.activeMission;
    if (!m) return;
    const bonusCash = extra.bonusCash || 0;
    const huntMultUsed = this.huntMult;
    const payout = Math.round(m.basePts * huntMultUsed) + bonusCash;

    this.cash += payout;
    this.deliveries += 1;
    this.masterTimeLeft = Math.min(180, this.masterTimeLeft + m.masterBonusSec);
    this.onCashEarned?.(payout);

    const receipt = {
      isSpecial: true,
      speedTag: extra.gradeTag || 'BOSS CLEARED!',
      baseCash: m.basePts,
      huntMult: huntMultUsed,
      speedCashBonus: bonusCash,
      bonusLabel: extra.bonusLabel || 'Bonus',
      payout,
      timeAdded: m.masterBonusSec,
      deliveries: this.deliveries,
    };

    this._clearSpecialState();
    this._clearTrain();
    if (player) player.cargoSpeedMult = 1.0;
    this.phase = 'pick_mission';
    this.activeMission = null;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.huntMult = 1.0;
    sound.playPickup();

    this.lastOriginIdx = islandIdx;
    this.missionChoices = this.generateMissionChoices(islandIdx, player?.position);
    this.onMissionReceipt?.(receipt);
  }

  getSpecialHudStatus() {
    if (!this.active) return null;
    if (this.phase === 'defending') {
      return {
        kind: 'defense',
        label: '👑 BOSS STAGE · HARBOR HP',
        cur: Math.ceil(this.defenseHarborHp),
        max: this.defenseHarborMaxHp,
        extra: `HOLD ${Math.ceil(this.missionTimeLeft)}s`,
      };
    }
    if (this.phase === 'bounty_hunt' && this.bountyBoss && this.bountyBoss.alive) {
      return {
        kind: 'bounty',
        label: '👑 BOSS · ALPHA KRAKEN',
        cur: Math.ceil(this.bountyBoss.hp),
        max: this.bountyBoss.maxHp,
        extra: `${Math.ceil(this.missionTimeLeft)}s`,
      };
    }
    return null;
  }

  _completeDelivery(player, islandIdx) {
    const m = this.activeMission;
    if (!m) return;
    const onTime = this.missionTimeLeft > 0;
    const integrity = this.getCargoIntegrity();
    const cargoPerfect = !this.cargoDamaged && integrity >= 0.999;
    const urgentPerfect = Boolean(m.isUrgent && onTime && !this.missionDamaged && cargoPerfect);

    let speedBonusTime = 0;
    let speedCashBonus = 0;
    let speedTag = 'DELIVERED';
    let bonusLabel = '';

    if (urgentPerfect) {
      speedBonusTime = 12;
      speedCashBonus = m.urgentBonus || 650;
      speedTag = '⚡ URGENT PERFECT!';
      bonusLabel = 'Urgent No-Damage Bonus';
    } else if (m.isUrgent && onTime && (!cargoPerfect || this.missionDamaged)) {
      speedBonusTime = 3;
      speedCashBonus = 0;
      speedTag = 'DELIVERED (DAMAGED)';
      bonusLabel = '';
    } else if (onTime) {
      speedBonusTime = cargoPerfect ? 6 : Math.round(6 * integrity);
      speedCashBonus = Math.round((m.onTimeBonus || 100) * integrity);
      speedTag = cargoPerfect ? 'ON-TIME BONUS!' : `ON-TIME (${Math.round(integrity * 100)}% CARGO)`;
      bonusLabel = cargoPerfect ? 'On-Time Bonus' : 'Reduced On-Time';
    } else {
      speedBonusTime = 0;
      speedCashBonus = 0;
      speedTag = cargoPerfect ? 'DELIVERED' : `DELIVERED (${Math.round(integrity * 100)}% CARGO)`;
      bonusLabel = '';
    }

    const totalTimeAdd = m.masterBonusSec + speedBonusTime;
    const huntMultUsed = this.huntMult;
    const baseWithHunt = Math.round(m.basePts * huntMultUsed);

    // Chained No-Damage Cargo Bonus: 15% on 1st perfect, 30% on 2nd, 45% on 3rd...
    let perfectBonusPct = 0;
    let perfectCashBonus = 0;
    if (cargoPerfect) {
      this.perfectStreak += 1;
      perfectBonusPct = this.perfectStreak * 15;
      perfectCashBonus = Math.round(baseWithHunt * (perfectBonusPct / 100));
    } else {
      this.perfectStreak = 0;
    }

    const payout = baseWithHunt + speedCashBonus + perfectCashBonus;
    const prevCash = this.cash;
    const prevTime = this.masterTimeLeft;

    this.cash += payout;
    this.deliveries += 1;
    this.masterTimeLeft = Math.min(180, this.masterTimeLeft + totalTimeAdd);
    this.onCashEarned?.(payout);

    const receipt = {
      speedTag,
      baseCash: m.basePts,
      baseWithHunt,
      huntMult: huntMultUsed,
      speedCashBonus,
      bonusLabel,
      perfectStreak: this.perfectStreak,
      perfectBonusPct,
      perfectCashBonus,
      cargoIntegrity: integrity,
      cargoPerfect,
      isUrgent: Boolean(m.isUrgent),
      urgentPerfect,
      onTime,
      prevCash,
      newCash: this.cash,
      prevTime,
      newTime: this.masterTimeLeft,
      payout,
      timeAdded: totalTimeAdd,
      deliveries: this.deliveries,
    };

    this._clearTrain();
    player.cargoSpeedMult = 1.0;
    this.phase = 'pick_mission';
    this.activeMission = null;
    this.missionTimeLimit = 0;
    this.missionTimeLeft = 0;
    this.missionDamaged = false;
    this.cargoDamaged = false;
    this._onTimeExpiredNotified = false;
    this.huntMult = 1.0;
    this.tallyActive = true;
    this.spawnDeliveryFireworks(islandIdx, Boolean(m.isUrgent || urgentPerfect), cargoPerfect);
    sound.playPickup();

    this.lastOriginIdx = islandIdx;
    this.missionChoices = this.generateMissionChoices(islandIdx, player.position);
    this.onMissionReceipt?.(receipt);
  }

  getMissionTargetsForHud(playerPos) {
    if (!this.active || !playerPos) return [];
    if (this.phase === 'pick_mission') {
      const out = [];
      for (const m of this.missionChoices || []) {
        const isl = CRAZY_ISLANDS[m.pickupIdx];
        if (!isl) continue;
        const { pos, up } = getIslandHarborPose(m.pickupIdx);
        const tierVis = getMissionTierVisual(m.colorTier);
        out.push({
          kind: 'missionPickup',
          islandIdx: m.pickupIdx,
          name: `${isl.name} Harbor`,
          label: formatMissionPriceLabel(m),
          color: tierVis.css,
          signColor: tierVis.signCss,
          pos,
          up,
          dist: worldSurfaceDistance(playerPos, pos),
          isSpecial: Boolean(m.isSpecial),
          mission: m,
        });
      }
      return out;
    }

    const active = this.getActiveTargetInfo(playerPos);
    if (!active) return [];
    const cash = Math.max(0, Math.round(this.activeMission?.baseCash || 0));
    const label =
      this.phase === 'to_deliver'
        ? `🏁 $${cash}`
        : this.phase === 'bounty_hunt'
          ? `🐙 $${cash}`
          : this.phase === 'defending' || this.phase === 'to_defense'
            ? `🛡️ $${cash}`
            : active.prefix;
    return [
      {
        kind: 'activeTarget',
        islandIdx: active.islandIdx,
        name: active.name,
        label,
        color: active.color,
        signColor: active.color,
        pos: active.pos,
        up: isBoardMode() ? new THREE.Vector3(0, 1, 0) : active.pos.clone().normalize(),
        dist: active.dist,
        isSpecial: Boolean(this.activeMission?.isSpecial),
        mission: this.activeMission,
      },
    ];
  }

  getActiveTargetInfo(playerPos, playerForward = null) {
    if (!this.active || !playerPos) return null;
    if (this.phase === 'bounty_hunt' && this.bountyBoss && this.bountyBoss.alive) {
      const dist = worldSurfaceDistance(playerPos, this.bountyBoss.position);
      return {
        islandIdx: this.activeMission?.pickupIdx ?? 0,
        name: 'Alpha Octopus',
        prefix: '🐙',
        color: '#f43f5e',
        pos: this.bountyBoss.position,
        dist,
      };
    }

    if (this.phase === 'pick_mission' && this.missionChoices?.length > 0) {
      const playerUp = isBoardMode() ? UP_Y : _tmpVec.copy(playerPos).normalize();
      let best = null;
      let bestScore = Infinity;
      for (const m of this.missionChoices) {
        const isl = CRAZY_ISLANDS[m.pickupIdx];
        if (!isl) continue;
        const { pos } = getIslandHarborPose(m.pickupIdx);
        const dist = worldSurfaceDistance(playerPos, pos);
        let score = dist;
        if (playerForward) {
          const dir = worldTangentDirection(playerPos, playerUp, pos, _awayVec);
          if (dir) {
            const align = dir.dot(playerForward);
            score = dist * (1.18 - 0.38 * Math.max(-1, Math.min(1, align)));
          }
        }
        if (score < bestScore) {
          bestScore = score;
          const tierVis = getMissionTierVisual(m.colorTier);
          best = {
            islandIdx: m.pickupIdx,
            name: `${isl.name} Harbor`,
            prefix: formatMissionPriceLabel(m),
            color: tierVis.css,
            pos,
            dist,
          };
        }
      }
      if (best) return best;
    }

    let idx = 0;
    let prefix = '🚕';
    let color = '#38bdf8';

    if (this.phase === 'to_pickup' && this.activeMission) {
      idx = this.activeMission.pickupIdx;
      prefix = '📦';
      color = '#facc15';
    } else if (this.phase === 'to_deliver' && this.activeMission) {
      idx = this.activeMission.deliverIdx;
      prefix = '🏁';
      const ratio = this.missionTimeLimit > 0 ? this.missionTimeLeft / this.missionTimeLimit : 1;
      color = ratio > 0.45 ? '#4ade80' : ratio > 0.2 ? '#facc15' : '#f87171';
    } else if (
      (this.phase === 'to_defense' || this.phase === 'defending') &&
      this.activeMission
    ) {
      idx = this.activeMission.pickupIdx;
      prefix = '🛡️';
      color = this.phase === 'defending' ? '#f43f5e' : '#c084fc';
    } else {
      idx = this._findNearestIslandIdx(playerPos);
    }

    const isl = CRAZY_ISLANDS[idx];
    if (!isl) return null;
    const { pos } = getIslandHarborPose(idx);
    const dist = worldSurfaceDistance(playerPos, pos);
    return {
      islandIdx: idx,
      name: `${isl.name} Harbor`,
      prefix,
      color,
      pos,
      dist,
    };
  }

  _updateBowArrow(time, player) {
    if (!this.bowArrow || !player || !player.alive) {
      if (this.bowArrow) this.bowArrow.group.visible = false;
      return;
    }

    const target = this.getActiveTargetInfo(player.position, player.forward);
    if (!target) {
      this.bowArrow.group.visible = false;
      return;
    }

    const dir = worldTangentDirection(player.position, player.up, target.pos, _arrowDir);
    if (!dir) {
      this.bowArrow.group.visible = false;
      return;
    }

    const onMission = Boolean(this.activeMission && this.phase !== 'pick_mission');
    const wrongWay = onMission && player.forward && player.forward.dot(dir) < -0.05;

    this.bowArrow.group.visible = true;
    let alphaMult = 1.0;
    if (wrongWay) {
      const blinkOn = Math.sin(time * 22.0) > 0;
      _arrowColorTmp.setHex(0xff3b30);
      this.bowArrow.mat.color.copy(_arrowColorTmp);
      alphaMult = blinkOn ? 1.0 : 0.2;
      this.bowArrow.mat.opacity = 0.84 * alphaMult;
      this.bowArrow.group.scale.setScalar(blinkOn ? 1.68 : 1.38);
    } else {
      _arrowColorTmp.set(target.color);
      // Keep body rich & saturated (slightly deepened so white rim & chevrons contrast sharply!)
      _arrowPastelTmp.copy(_arrowColorTmp).multiplyScalar(0.86);
      this.bowArrow.mat.color.copy(_arrowPastelTmp);
      this.bowArrow.mat.opacity = 0.78;
      this.bowArrow.group.scale.setScalar(1.56);
    }

    // Crisp bright white-tinted inner neon rim + soft colored outer bloom halo
    if (this.bowArrow.rimMat) {
      this.bowArrow.rimMat.color.copy(_arrowColorTmp).lerp(_arrowWhite, 0.78);
      this.bowArrow.rimMat.opacity = 0.96 * alphaMult;
    }
    if (this.bowArrow.haloMat) {
      this.bowArrow.haloMat.color.copy(_arrowColorTmp);
      const pulse = 0.2 + 0.08 * Math.sin(time * 5.2);
      this.bowArrow.haloMat.opacity = (wrongWay ? 0.36 : pulse) * alphaMult;
    }

    // Animate 3 stacked forward-scrolling chevrons inside the shaft
    if (this.bowArrow.chevrons) {
      const waveRate = wrongWay ? 9.5 : 5.2;
      for (const ch of this.bowArrow.chevrons) {
        const w = 0.5 + 0.5 * Math.sin(time * waveRate - ch.idx * 1.25);
        ch.mat.color.copy(_arrowColorTmp).lerp(_arrowWhite, 0.82);
        ch.mat.opacity = (0.45 + 0.53 * w) * alphaMult;
        ch.mesh.position.z = ch.baseZ + w * 0.08;
      }
    }

    // Twinkling ambient rim sparkles
    if (this.bowArrow.sparkles) {
      for (const sp of this.bowArrow.sparkles) {
        const tw = Math.pow(0.5 + 0.5 * Math.sin(time * 4.4 + sp.phase), 2.0);
        sp.mat.opacity = (0.15 + 0.85 * tw) * alphaMult;
        sp.mesh.scale.setScalar(0.45 + tw * 0.9);
        sp.mesh.position.y = sp.by + Math.sin(time * 3.1 + sp.phase) * 0.12;
        sp.mesh.rotation.y = time * 2.5 + sp.phase;
      }
    }

    const bob = Math.sin(time * 5.0) * 0.28;
    this.bowArrow.group.position
      .copy(player.position)
      .addScaledVector(player.up, 6.4 + bob)
      .addScaledVector(dir, 3.8);

    _arrowRight.crossVectors(player.up, dir).normalize();
    _arrowMat.makeBasis(_arrowRight, player.up, dir);
    this.bowArrow.group.quaternion.setFromRotationMatrix(_arrowMat);
  }
}
