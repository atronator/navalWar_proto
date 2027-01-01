import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpVec = new THREE.Vector3();
const _awayVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

function getIslandWorldPos(isl, out = _tmpVec) {
  if (isBoardMode()) {
    const half = getBoardHalfSize();
    const [fx, fz] = isl.boardFrac || [0, 0];
    return out.set(fx * half, 0, fz * half);
  }
  return out.copy(isl.dir).multiplyScalar(getPlanetRadius());
}

function buildVolcanoShoreApron(seed = 1.7) {
  const segs = 28;
  // 4 concentric rings matching buildIslandShoreApron: dark basalt shelf -> volcanic sand -> wet surf rim -> submerged turquoise sandbar
  const ringSpecs = [
    { rFrac: 0.86, y: 0.72, col: new THREE.Color(0x4b4244) },
    { rFrac: 1.04, y: 0.28, col: new THREE.Color(0x524844) },
    { rFrac: 1.18, y: 0.02, col: new THREE.Color(0x3a3d42) },
    { rFrac: 1.36, y: -1.12, col: new THREE.Color(0x347474) },
  ];
  const baseR = 7.4;
  const positions = [];
  const colors = [];
  const indices = [];
  const colsPerRing = segs + 1;

  for (let ri = 0; ri < ringSpecs.length; ri++) {
    const spec = ringSpecs[ri];
    for (let si = 0; si <= segs; si++) {
      const ang = (si / segs) * Math.PI * 2;
      const coastWave =
        Math.sin(ang * 4 + seed * 1.9) * 0.075 +
        Math.cos(ang * 7 - seed * 1.3) * 0.045;
      const r = baseR * spec.rFrac * (1.0 + coastWave);
      positions.push(Math.cos(ang) * r, spec.y, Math.sin(ang) * r);
      colors.push(spec.col.r, spec.col.g, spec.col.b);
    }
  }
  for (let ri = 0; ri < ringSpecs.length - 1; ri++) {
    for (let si = 0; si < segs; si++) {
      const a = ri * colsPerRing + si;
      const b = a + 1;
      const c = (ri + 1) * colsPerRing + si;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildVolcanoMesh() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  // Island-matching coastal shore apron (basalt -> volcanic beach -> wet rim -> submerged turquoise sandbar)
  body.add(buildVolcanoShoreApron(Math.random() * 6.28));

  const basaltMat = toonMat(0x3a3235, { surface: 'stone' });
  const darkRockMat = toonMat(0x282124, { surface: 'stone' });
  const lavaMat = new THREE.MeshStandardMaterial({
    color: 0xff5a00,
    emissive: 0xff4500,
    emissiveIntensity: 1.5,
    roughness: 0.35,
  });

  // Sculpted dark volcanic cone with faceted rocky jitter
  const coneGeo = new THREE.CylinderGeometry(2.65, 7.6, 9.4, 10, 3);
  const pos = coneGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.5) {
      const ang = Math.atan2(z, x);
      const bump = 1 + Math.sin(ang * 4 + y * 0.4) * 0.08 + Math.cos(ang * 7 - y * 0.3) * 0.05;
      pos.setX(i, x * bump);
      pos.setZ(i, z * bump);
    }
  }
  coneGeo.computeVertexNormals();
  const cone = new THREE.Mesh(coneGeo, basaltMat);
  cone.position.y = 4.2;
  cone.castShadow = true;
  cone.receiveShadow = true;
  addInkEdges(cone, 28);
  body.add(cone);

  // Crater rim rocky outcrops
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95 + (i % 2) * 0.35, 0), darkRockMat);
    rock.scale.set(1.1, 0.85, 0.9);
    rock.position.set(Math.cos(a) * 2.55, 8.85, Math.sin(a) * 2.55);
    rock.rotation.set(i * 0.5, a, i * 0.3);
    rock.castShadow = true;
    addInkEdges(rock, 30);
    body.add(rock);
  }

  // Glowing molten lava pool sitting inside the crater
  const lavaPool = new THREE.Mesh(new THREE.CircleGeometry(2.25, 16), lavaMat);
  lavaPool.rotation.x = -Math.PI / 2;
  lavaPool.position.y = 8.95;
  body.add(lavaPool);

  // Subtle glowing lava trickle veins down the flank
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.6;
    const vein = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.28), lavaMat);
    vein.position.set(Math.cos(a) * 4.7, 4.4, Math.sin(a) * 4.7);
    vein.rotation.y = -a + Math.PI * 0.5;
    vein.rotation.x = 0.48;
    body.add(vein);
  }

  // Rising smoke & ember plume puffs
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0x3b3536,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const smokePuffs = [];
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9 + (i % 3) * 0.28, 0), smokeMat);
    puff.position.set(0, 9.6 + i * 1.4, 0);
    group.add(puff);
    smokePuffs.push({ mesh: puff, phase: i / 6, ox: (Math.random() - 0.5) * 1.3, oz: (Math.random() - 0.5) * 1.3 });
  }

  return { group, body, lavaPool, lavaMat, smokeMat, smokePuffs };
}

function buildReefMesh(radius, height) {
  const g = new THREE.Group();
  const stoneMat = toonMat(0x5b6568, { surface: 'stone' });
  const capMat = toonMat(0x7b857e, { surface: 'stone' });

  const main = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.65, radius * 1.05, height, 7),
    stoneMat
  );
  main.position.y = height * 0.42;
  main.castShadow = true;
  main.receiveShadow = true;
  addInkEdges(main, 28);
  g.add(main);

  const spire = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.58, height * 0.7, 6),
    capMat
  );
  spire.position.set(radius * 0.18, height * 0.9, -radius * 0.12);
  spire.castShadow = true;
  addInkEdges(spire, 30);
  g.add(spire);

  return g;
}

function makeFortHpBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 16;
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.2, 0.85, 1);
  sprite.position.y = 6.2;
  sprite.userData.canvas = canvas;
  sprite.userData.tex = tex;
  return sprite;
}

function drawFortHpBar(bar, ratio) {
  if (!bar) return;
  const canvas = bar.userData.canvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(2, 2, 92, 12);
  const w = Math.max(0, Math.min(1, ratio)) * 88;
  ctx.fillStyle = ratio > 0.5 ? '#fb923c' : '#ef4444';
  ctx.fillRect(4, 4, w, 8);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(2, 2, 92, 12);
  bar.userData.tex.needsUpdate = true;
}

function buildMortarFortMesh() {
  const g = new THREE.Group();
  const stoneMat = toonMat(0x525866, { surface: 'stone' });
  const trimMat = toonMat(0x7c4a27, { surface: 'wood' });
  const ironMat = toonMat(0x2d333b, { surface: 'metal' });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4500,
    emissiveIntensity: 0.9,
    roughness: 0.3,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 4.1, 2.4, 8), stoneMat);
  base.position.y = 1.1;
  base.castShadow = true;
  base.receiveShadow = true;
  addInkEdges(base, 26);
  g.add(base);

  const parapet = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.45, 0.55, 8), trimMat);
  parapet.position.y = 2.45;
  parapet.castShadow = true;
  addInkEdges(parapet, 26);
  g.add(parapet);

  const turretGroup = new THREE.Group();
  turretGroup.position.y = 2.75;

  const dome = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.85, 1.1, 8), ironMat);
  dome.position.y = 0.55;
  addInkEdges(dome, 26);
  turretGroup.add(dome);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 2.6, 10), ironMat);
  barrel.rotation.x = Math.PI * 0.28;
  barrel.position.set(0, 1.35, 1.05);
  addInkEdges(barrel, 26);
  turretGroup.add(barrel);

  const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.14, 8, 16), glowMat);
  muzzleRing.rotation.x = Math.PI * 0.28 + Math.PI * 0.5;
  muzzleRing.position.set(0, 2.15, 2.02);
  turretGroup.add(muzzleRing);

  g.add(turretGroup);

  const hpBar = makeFortHpBar();
  drawFortHpBar(hpBar, 1);
  g.add(hpBar);

  return { group: g, turretGroup, muzzleMat: glowMat, hpBar };
}

let _wallFoamTex = null;
function getWallFoamTexture() {
  if (_wallFoamTex) return _wallFoamTex;
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Soft capsule-shaped water foam wash with fully feathered edges (zero rectangular border!)
  const drawFoamBlob = (cx, cy, rx, ry, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1.0);
    grad.addColorStop(0.0, `rgba(235, 250, 255, ${alpha})`);
    grad.addColorStop(0.55, `rgba(205, 242, 255, ${alpha * 0.62})`);
    grad.addColorStop(0.85, `rgba(170, 232, 255, ${alpha * 0.18})`);
    grad.addColorStop(1.0, 'rgba(170, 232, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Main elongated shoreline wash hugging the wall spine
  drawFoamBlob(w * 0.5, h * 0.5, w * 0.44, h * 0.34, 0.72);

  // Layered lacy foam scallops along both sides & rounded end caps
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const x = w * (0.14 + t * 0.72);
    const jitterY = Math.sin(i * 2.7 + 0.4) * h * 0.09;
    const rX = (18 + (Math.cos(i * 1.9) * 0.5 + 0.5) * 14) * 4;
    const rY = (14 + (Math.sin(i * 3.1) * 0.5 + 0.5) * 12) * 4;
    drawFoamBlob(x, h * 0.5 + jitterY, rX, rY, 0.45);
  }
  // Soft frothy edge flecks
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    const x = w * 0.5 + Math.cos(ang) * w * (0.32 + Math.sin(i * 4.3) * 0.08);
    const y = h * 0.5 + Math.sin(ang) * h * (0.24 + Math.cos(i * 3.7) * 0.08);
    drawFoamBlob(x, y, (10 + (i % 4) * 3.5) * 4, (8 + (i % 3) * 3.0) * 4, 0.34);
  }

  _wallFoamTex = new THREE.CanvasTexture(canvas);
  _wallFoamTex.generateMipmaps = true;
  _wallFoamTex.minFilter = THREE.LinearMipmapLinearFilter;
  _wallFoamTex.magFilter = THREE.LinearFilter;
  _wallFoamTex.needsUpdate = true;
  return _wallFoamTex;
}

function buildSpikeWallMesh(length, thickness, height, spikeScale = 1.0) {
  const g = new THREE.Group();
  const s = spikeScale;
  const darkRockMat = toonMat(0x252a34, { surface: 'stone' });
  const collarMat = toonMat(0x4b5c6e, { surface: 'stone' });
  const spikeMat = new THREE.MeshStandardMaterial({
    color: 0xe11d48,
    emissive: 0x991b1b,
    emissiveIntensity: 0.25,
    roughness: 0.28,
    metalness: 0.2,
  });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.05,
    roughness: 0.15,
    metalness: 0.15,
  });
  g.userData.crystalMat = crystalMat;

  const foamMat = new THREE.MeshBasicMaterial({
    map: getWallFoamTexture(),
    color: 0xeaf9ff,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const foamStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(length + 4.4 * s, thickness + 3.8 * s),
    foamMat
  );
  foamStrip.rotation.x = -Math.PI / 2;
  foamStrip.position.y = 0.14;
  g.add(foamStrip);

  const spineGeo = new THREE.CylinderGeometry(thickness * 0.52, thickness * 0.56, length, 6);
  spineGeo.rotateZ(Math.PI / 2);
  const spine = new THREE.Mesh(spineGeo, darkRockMat);
  spine.scale.set(1, height / Math.max(0.1, thickness), 1);
  spine.position.y = height * 0.36;
  spine.castShadow = true;
  spine.receiveShadow = true;
  addInkEdges(spine, 26);
  g.add(spine);

  const crystalGeo = new THREE.CylinderGeometry(0.06 * s, 0.34 * s, 1.9 * s, 6);
  const smallCrystalGeo = new THREE.CylinderGeometry(0.04 * s, 0.22 * s, 1.15 * s, 6);
  const nodeSpikeGeo = new THREE.ConeGeometry(0.24 * s, 2.0 * s, 5);

  for (const px of [-length * 0.47, 0, length * 0.47]) {
    const node = new THREE.Group();
    node.position.set(px, 0, 0);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(thickness * 0.72, thickness * 0.84, height * 0.92, 6),
      collarMat
    );
    collar.position.y = height * 0.44;
    collar.castShadow = true;
    addInkEdges(collar, 26);
    node.add(collar);

    const mainShard = new THREE.Mesh(crystalGeo, crystalMat);
    mainShard.position.set(0, height * 0.88 + 0.65 * s, 0);
    mainShard.rotation.set(0.1, 0.3, -0.12);
    addInkEdges(mainShard, 28);
    node.add(mainShard);

    const shardOffsets = [
      [-0.36 * s, 0.28 * s, 0.32, 0.28],
      [0.34 * s, -0.26 * s, -0.35, -0.26],
      [-0.22 * s, -0.34 * s, -0.28, 0.22],
    ];
    for (const [ox, oz, rx, rz] of shardOffsets) {
      const shard = new THREE.Mesh(smallCrystalGeo, crystalMat);
      shard.position.set(ox, height * 0.82 + 0.32 * s, oz);
      shard.rotation.set(rx, 0.4, rz);
      addInkEdges(shard, 28);
      node.add(shard);
    }

    const cSpike = new THREE.Mesh(nodeSpikeGeo, spikeMat);
    cSpike.position.set(0.22 * s, height * 0.88 + 0.55 * s, 0.2 * s);
    cSpike.rotation.set(0.22, 0, -0.18);
    addInkEdges(cSpike, 28);
    node.add(cSpike);

    g.add(node);
  }

  const flankCount = Math.max(5, Math.floor(length / (2.5 * s)));
  const flankSpikeGeo = new THREE.ConeGeometry(0.25 * s, 2.75 * s, 5);
  const topSpikeGeo = new THREE.ConeGeometry(0.26 * s, 1.85 * s, 5);

  for (let i = 0; i < flankCount; i++) {
    const t = flankCount === 1 ? 0.5 : i / (flankCount - 1);
    const x = -length * 0.43 + t * (length * 0.86);

    for (const side of [-1, 1]) {
      const sideSpike = new THREE.Mesh(flankSpikeGeo, spikeMat);
      sideSpike.rotation.x = side * (Math.PI * 0.47);
      sideSpike.rotation.z = (i % 2 === 0 ? 0.08 : -0.08) * side;
      sideSpike.position.set(
        x + (side > 0 ? 0.25 * s : -0.25 * s),
        height * 0.44,
        side * (thickness * 0.48 + 1.15 * s)
      );
      addInkEdges(sideSpike, 28);
      g.add(sideSpike);
    }

    if (Math.abs(x) > 1.8 * s && Math.abs(Math.abs(x) - length * 0.47) > 1.8 * s) {
      const topSpike = new THREE.Mesh(topSpikeGeo, spikeMat);
      topSpike.position.set(x, height * 0.82 + 0.68 * s, 0);
      topSpike.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.1;
      addInkEdges(topSpike, 28);
      g.add(topSpike);
    }
  }

  const tuftSpikeGeo = new THREE.ConeGeometry(0.11 * s, 0.95 * s, 4);
  for (const mx of [-length * 0.24, length * 0.24]) {
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2;
      const tuft = new THREE.Mesh(tuftSpikeGeo, spikeMat);
      tuft.position.set(
        mx + Math.cos(ang) * 0.18 * s,
        height * 0.84 + 0.34 * s,
        Math.sin(ang) * 0.18 * s
      );
      tuft.rotation.set(Math.sin(ang) * 0.45, 0, -Math.cos(ang) * 0.45);
      g.add(tuft);
    }
  }

  return g;
}

function buildBroadsideSwitchMesh() {
  const g = new THREE.Group();
  const buoyMat = toonMat(0x1e293b, { surface: 'metal' });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.15,
    roughness: 0.2,
    metalness: 0.2,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.1, 1.2, 8), buoyMat);
  base.position.y = 0.55;
  base.castShadow = true;
  addInkEdges(base, 26);
  g.add(base);

  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.35, 0), crystalMat);
  crystal.position.y = 3.2;
  addInkEdges(crystal, 26);
  g.add(crystal);

  const ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.75, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.35;
  g.add(ring);

  return { group: g, crystal, crystalMat, ring, ringMat };
}

/**
 * Reusable world-obstacle manager driven by SpawnFieldManager obstacle clusters
 * (Reef Pillars, Rotating Spike Walls + Broadside Switches, and Anchored Mortar Forts).
 * Usable in ANY game mode that enables the Spawn Map Editor.
 */
export class FieldObstacleManager {
  constructor(
    scene,
    {
      onToast = null,
      onFortDestroyed = null,
      getIslands = () => ISLANDS,
    } = {}
  ) {
    this.scene = scene;
    this.onToast = onToast;
    this.onFortDestroyed = onFortDestroyed;
    this.getIslands = getIslands;
    this.combatSystem = null;

    this.reefs = [];
    this.mortarForts = [];
    this.volcanoes = [];
    this._allVolcanoes = [];
    this.onVolcanoesChanged = null;
    this.spikeWalls = [];
    this.broadsideSwitches = [];
    this._clusterCenters = new Map();
  }

  setCombatSystem(combatSystem) {
    this.combatSystem = combatSystem;
  }

  setIslandProvider(getIslands) {
    if (typeof getIslands === 'function') this.getIslands = getIslands;
  }

  clear() {
    for (const r of this.reefs) this.scene.remove(r.mesh);
    this.reefs = [];
    for (const f of this.mortarForts) this.scene.remove(f.mesh);
    this.mortarForts = [];
    for (const v of this._allVolcanoes) this.scene.remove(v.mesh);
    this._allVolcanoes = [];
    this.volcanoes.length = 0;
    this.onVolcanoesChanged?.(this.volcanoes);
    for (const w of this.spikeWalls) this.scene.remove(w.mesh);
    this.spikeWalls = [];
    for (const sw of this.broadsideSwitches) this.scene.remove(sw.mesh);
    this.broadsideSwitches = [];
    this._clusterCenters.clear();
  }

  getSpawnExclusions() {
    return {
      reefs: this.reefs,
      spikeWalls: this.spikeWalls,
      mortarForts: this.mortarForts,
      volcanoes: this.volcanoes,
    };
  }

  _refreshActiveVolcanoes() {
    this.volcanoes.length = 0;
    for (const v of this._allVolcanoes) {
      if (!v.hiddenBySpacing) this.volcanoes.push(v);
    }
    this.onVolcanoesChanged?.(this.volcanoes);
  }

  _updateWallTransform(wall) {
    if (isBoardMode()) {
      wall.mesh.position.copy(wall.position);
      wall.mesh.rotation.set(0, wall.angle, 0);
    } else {
      wall.mesh.position.copy(wall.position);
      _tmpQuat.setFromAxisAngle(UP_Y, wall.angle);
      wall.mesh.quaternion.copy(wall.refQuat).multiply(_tmpQuat);
    }
  }

  _pickSpotNear(
    centerPos,
    centerUp,
    minRadius = 4,
    maxRadius = 24,
    minIslandMargin = 11.5,
    minReefMargin = 8,
    minWallMargin = 8,
    minOtherMargin = 10,
    newWallLength = 0,
    newWallMinDistMult = 1.15,
    newVolcanoDiam = 0,
    newVolcanoMinDistMult = 1.5
  ) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    const islands = this.getIslands() || ISLANDS;

    for (let attempt = 0; attempt < 70; attempt++) {
      const dist = minRadius + Math.random() * Math.max(1, maxRadius - minRadius);
      let pos;
      let up;
      if (board) {
        const ang = Math.random() * Math.PI * 2;
        const b = half - 12;
        const x = Math.max(-b, Math.min(b, centerPos.x + Math.cos(ang) * dist));
        const z = Math.max(-b, Math.min(b, centerPos.z + Math.sin(ang) * dist));
        pos = new THREE.Vector3(x, 0, z);
        up = new THREE.Vector3(0, 1, 0);
      } else {
        const randVec = new THREE.Vector3(
          Math.random() * 2 - 1,
          Math.random() * 2 - 1,
          Math.random() * 2 - 1
        );
        const tan = randVec.addScaledVector(centerUp, -randVec.dot(centerUp));
        if (tan.lengthSq() < 1e-4) continue;
        tan.normalize();
        const theta = dist / R;
        up = centerUp
          .clone()
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(tan, Math.sin(theta))
          .normalize();
        pos = up.clone().multiplyScalar(R);
      }

      let bad = false;
      for (const isl of islands) {
        const ip = getIslandWorldPos(isl, _tmpVec);
        if (worldSurfaceDistance(pos, ip) < (isl.radius || 12) + minIslandMargin) {
          bad = true;
          break;
        }
      }
      if (!bad) {
        for (const r of this.reefs) {
          if (worldSurfaceDistance(pos, r.position) < r.radius + minReefMargin) {
            bad = true;
            break;
          }
        }
      }
      if (!bad) {
        for (const v of this.volcanoes) {
          const vMinDist =
            newVolcanoDiam > 0
              ? Math.max(
                  v.radius + minReefMargin + 4,
                  Math.max(newVolcanoMinDistMult, v.minDistMult || 1.5) *
                    0.5 *
                    (newVolcanoDiam + v.radius * 2)
                )
              : v.radius + minReefMargin + 4;
          if (worldSurfaceDistance(pos, v.position) < vMinDist) {
            bad = true;
            break;
          }
        }
      }
      if (!bad) {
        for (const w of this.spikeWalls) {
          const reqDist =
            newWallLength > 0
              ? Math.max(
                  minWallMargin,
                  Math.max(newWallMinDistMult, w.minDistMult || 1.15) *
                    0.5 *
                    (newWallLength + (w.length || newWallLength))
                )
              : minWallMargin;
          if (worldSurfaceDistance(pos, w.position) < reqDist) {
            bad = true;
            break;
          }
        }
      }
      if (!bad) {
        for (const f of this.mortarForts) {
          if (worldSurfaceDistance(pos, f.position) < f.radius + minOtherMargin) {
            bad = true;
            break;
          }
        }
      }
      if (!bad) {
        for (const sw of this.broadsideSwitches) {
          if (worldSurfaceDistance(pos, sw.position) < sw.radius + minOtherMargin) {
            bad = true;
            break;
          }
        }
      }
      if (!bad) return { pos, up };
    }
    return null;
  }

  /**
   * Incrementally sync 3D Reefs, Spike Walls (+ Broadside Switches), and Mortar Forts
   * from Obstacle clusters in `spawnField`. Existing obstacles stay in place unless
   * their cluster is deleted/disabled, moved, or reduced in count/density.
   */
  syncFromSpawnField(spawnField) {
    if (!spawnField) {
      this.clear();
      return;
    }
    const board = isBoardMode();
    const obstacleClusters = spawnField.getObstacleClusters();
    const activeIds = new Set(obstacleClusters.map((c) => c.id));
    const wallScale = Math.max(0.3, BASE_SHIP_STATS.crazySpikeWallScale ?? 1.0);

    const removeMatching = (arr, pred) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        if (pred(arr[i])) {
          this.scene.remove(arr[i].mesh);
          arr.splice(i, 1);
        }
      }
    };

    const trimCluster = (arr, clusterId, keepCount) => {
      let kept = 0;
      for (let i = 0; i < arr.length; ) {
        if (arr[i].clusterId === clusterId) {
          if (kept < keepCount) {
            kept++;
            i++;
          } else {
            this.scene.remove(arr[i].mesh);
            arr.splice(i, 1);
          }
        } else {
          i++;
        }
      }
      return kept;
    };

    // Drop obstacles whose cluster was deleted, disabled, or never tagged
    removeMatching(this.reefs, (x) => !activeIds.has(x.clusterId));
    removeMatching(this.spikeWalls, (x) => !activeIds.has(x.clusterId));
    removeMatching(this.broadsideSwitches, (x) => !activeIds.has(x.clusterId));
    removeMatching(this.mortarForts, (x) => !activeIds.has(x.clusterId));
    removeMatching(this._allVolcanoes, (x) => !activeIds.has(x.clusterId));
    this._refreshActiveVolcanoes();
    for (const id of Array.from(this._clusterCenters.keys())) {
      if (!activeIds.has(id)) this._clusterCenters.delete(id);
    }

    for (const c of obstacleClusters) {
      const centerPos = spawnField.getClusterWorldCenter(c, new THREE.Vector3());
      const centerUp = board ? new THREE.Vector3(0, 1, 0) : centerPos.clone().normalize();
      const rt = spawnField.runtime.get(c.id);
      const count = Math.max(1, rt?.slots?.length || c.maxActive || 1);
      const effR = Math.max(10, c.radius || 30);

      // If this specific cluster's center was dragged, rebuild only this cluster
      const prevCenter = this._clusterCenters.get(c.id);
      if (prevCenter && worldSurfaceDistance(prevCenter, centerPos) > 1.5) {
        removeMatching(this.reefs, (x) => x.clusterId === c.id);
        removeMatching(this.spikeWalls, (x) => x.clusterId === c.id);
        removeMatching(this.broadsideSwitches, (x) => x.clusterId === c.id);
        removeMatching(this.mortarForts, (x) => x.clusterId === c.id);
        removeMatching(this._allVolcanoes, (x) => x.clusterId === c.id);
        this._refreshActiveVolcanoes();
      }
      this._clusterCenters.set(c.id, centerPos.clone());

      if (c.enemyType === 'reef') {
        const existing = trimCluster(this.reefs, c.id, count);
        for (let i = existing; i < count; i++) {
          const spot = this._pickSpotNear(centerPos, centerUp, 2, effR, 11, 8, 8, 8);
          if (!spot) continue;
          const radius = 2.4 + Math.random() * 1.4;
          const height = 4.5 + Math.random() * 3.5;
          const mesh = buildReefMesh(radius, height);
          mesh.position.copy(spot.pos);
          if (!board) mesh.quaternion.setFromUnitVectors(UP_Y, spot.up);
          mesh.rotation.y += Math.random() * Math.PI * 2;
          this.scene.add(mesh);
          this.reefs.push({ position: spot.pos, up: spot.up, radius, clusterId: c.id, mesh, fromSpawnMap: true });
        }
      } else if (c.enemyType === 'spikeWall') {
        const sc = c.spikeConfig || {};
        const rotateMode = sc.rotateMode || 'switch';
        const cWallScale = Math.max(0.4, Number(sc.spikeScale ?? wallScale));
        const minDistMult = Math.max(0.8, Number(sc.minDistMult ?? 1.15));
        const rotateSpeed = Math.max(0.2, Number(sc.rotateSpeed ?? 1.0));
        const intervalSec = Math.max(0.5, Number(sc.intervalSec ?? 3.5));
        const intervalAngleRad = THREE.MathUtils.degToRad(sc.intervalAngleDeg ?? 90);

        const keptWalls = trimCluster(this.spikeWalls, c.id, count);
        for (const w of this.spikeWalls) {
          if (w.clusterId !== c.id) continue;
          const modeChanged = w.rotateMode !== rotateMode;
          w.rotateMode = rotateMode;
          w.minDistMult = minDistMult;
          w.spawnCluster = c;
          w.rotateSpeed = rotateSpeed;
          w.intervalSec = intervalSec;
          w.intervalAngleRad = intervalAngleRad;
          if (modeChanged) {
            w.targetAngle = w.angle;
            if (rotateMode === 'interval') {
              w.intervalTimer = intervalSec;
            } else if (w.crystalMat) {
              w.crystalMat.color.setHex(0x67e8f9);
              w.crystalMat.emissive.setHex(0x06b6d4);
              w.crystalMat.emissiveIntensity = 1.05;
            }
          } else {
            w.intervalTimer = Math.min(w.intervalTimer ?? intervalSec, intervalSec);
          }
          const ratio = cWallScale / (w.baseSpikeScale || cWallScale);
          w.length = (w.baseLength || w.length) * ratio;
          w.halfLength = (w.baseHalfLength || w.halfLength) * ratio;
          w.halfThickness = (w.baseHalfThickness || w.halfThickness) * ratio;
          if (w.mesh) w.mesh.scale.setScalar(ratio);
        }

        for (let i = keptWalls; i < count; i++) {
          const length = (16 + Math.random() * 5) * cWallScale;
          const minWallDist = length * minDistMult;
          const pickMaxR = Math.max(effR, minWallDist * (count >= 3 ? 1.25 : 0.95));
          const spot = this._pickSpotNear(
            centerPos,
            centerUp,
            2,
            pickMaxR,
            10,
            6.5,
            minWallDist,
            7,
            length,
            minDistMult
          );
          if (!spot) continue;
          const thickness = 1.6 * cWallScale;
          const height = 1.85 * cWallScale;
          const angle = Math.random() * Math.PI * 2;
          const mesh = buildSpikeWallMesh(length, thickness, height, cWallScale);
          const refQuat = board
            ? new THREE.Quaternion()
            : new THREE.Quaternion().setFromUnitVectors(UP_Y, spot.up);
          this.scene.add(mesh);
          const wall = {
            position: spot.pos,
            up: spot.up,
            refQuat,
            length,
            halfLength: length * 0.5,
            halfThickness: thickness * 0.5 + 0.9 * cWallScale,
            baseSpikeScale: cWallScale,
            baseLength: length,
            baseHalfLength: length * 0.5,
            baseHalfThickness: thickness * 0.5 + 0.9 * cWallScale,
            minDistMult,
            angle,
            targetAngle: angle,
            rotateMode,
            rotateSpeed,
            intervalSec,
            intervalTimer: intervalSec,
            intervalAngleRad,
            clusterId: c.id,
            spawnCluster: c,
            mesh,
            crystalMat: mesh.userData.crystalMat || null,
            fromSpawnMap: true,
          };
          this._updateWallTransform(wall);
          this.spikeWalls.push(wall);
        }

        const wantSw = rotateMode === 'switch' ? (count >= 3 ? 2 : 1) : 0;
        const keptSw = trimCluster(this.broadsideSwitches, c.id, wantSw);
        for (let i = keptSw; i < wantSw; i++) {
          const spot = this._pickSpotNear(centerPos, centerUp, effR * 0.45, effR + 8, 10, 6, 7, 7);
          if (!spot) continue;
          const visual = buildBroadsideSwitchMesh();
          visual.group.position.copy(spot.pos);
          if (!board) visual.group.quaternion.setFromUnitVectors(UP_Y, spot.up);
          this.scene.add(visual.group);
          this.broadsideSwitches.push({
            position: spot.pos,
            up: spot.up,
            radius: 2.8,
            cooldown: 0,
            flashTimer: 0,
            phase: Math.random() * Math.PI * 2,
            clusterId: c.id,
            mesh: visual.group,
            visual,
            fromSpawnMap: true,
          });
        }
      } else if (c.enemyType === 'mortarFort') {
        const hp = Math.max(15, Math.round(55 * (c.stats?.hpMult ?? 1.0)));
        const range = Math.max(24, Math.round(c.stats?.aggroRange ?? 64));
        const keptForts = trimCluster(this.mortarForts, c.id, count);
        for (const f of this.mortarForts) {
          if (f.clusterId !== c.id) continue;
          f.range = range;
          if (f.maxHp !== hp) {
            const ratio = f.maxHp > 0 ? f.hp / f.maxHp : 1;
            f.maxHp = hp;
            f.hp = Math.max(1, Math.round(hp * ratio));
            drawFortHpBar(f.visual.hpBar, f.hp / f.maxHp);
          }
        }
        for (let i = keptForts; i < count; i++) {
          const spot = this._pickSpotNear(centerPos, centerUp, 0, Math.min(effR, 14), 12, 7, 8, 10);
          if (!spot) continue;
          const visual = buildMortarFortMesh();
          visual.group.position.copy(spot.pos);
          const refQuat = board
            ? new THREE.Quaternion()
            : new THREE.Quaternion().setFromUnitVectors(UP_Y, spot.up);
          if (!board) visual.group.quaternion.copy(refQuat);
          this.scene.add(visual.group);
          this.mortarForts.push({
            position: spot.pos,
            up: spot.up,
            refQuat,
            radius: 3.8,
            hp,
            maxHp: hp,
            alive: true,
            range,
            fireCooldown: 2.2 + Math.random() * 1.8,
            clusterId: c.id,
            mesh: visual.group,
            visual,
            fromSpawnMap: true,
          });
        }
      } else if (c.enemyType === 'volcano') {
        const vc = c.volcanoConfig || {};
        const scale = Math.max(0.6, Math.min(2.4, Number(vc.scale ?? 1.0)));
        const minDistMult = Math.max(0.8, Math.min(12.0, Number(vc.minDistMult ?? 1.5)));
        const volcDiam = 14.4 * scale;
        const legacyStones = vc.stoneCount ?? 5;
        const stoneCountMin = Math.max(1, Math.min(12, Math.round(Number(vc.stoneCountMin ?? Math.max(2, legacyStones - 1)))));
        const stoneCountMax = Math.max(stoneCountMin, Math.min(12, Math.round(Number(vc.stoneCountMax ?? Math.min(12, legacyStones + 2)))));
        const eruptInterval = Math.max(2.5, Math.min(16.0, Number(vc.eruptInterval ?? 6.5)));
        const maxRange = Math.max(20, Math.min(90, Math.round(Number(vc.maxRange ?? 46))));
        const keptVolc = trimCluster(this._allVolcanoes, c.id, count);
        for (let i = keptVolc; i < count; i++) {
          let spot = this._pickSpotNear(
            centerPos,
            centerUp,
            0,
            Math.max(14, effR * 0.9),
            12,
            7,
            10,
            12,
            0,
            1.15,
            volcDiam,
            minDistMult
          );
          if (!spot) {
            // Fallback candidate home at base clearance so lowering Min Distance later restores it smoothly
            spot = this._pickSpotNear(
              centerPos,
              centerUp,
              0,
              Math.max(14, effR * 0.9),
              12,
              7,
              10,
              12,
              0,
              1.15,
              volcDiam,
              1.0
            );
          }
          if (!spot) continue;
          const visual = buildVolcanoMesh();
          visual.group.position.copy(spot.pos);
          visual.group.scale.setScalar(scale);
          if (!board) visual.group.quaternion.setFromUnitVectors(UP_Y, spot.up);
          this.scene.add(visual.group);
          const volcEntry = {
            position: spot.pos.clone(),
            up: spot.up.clone(),
            homePos: spot.pos.clone(),
            homeUp: spot.up.clone(),
            scale,
            minDistMult,
            radius: 7.2 * scale,
            stoneCountMin,
            stoneCountMax,
            eruptInterval,
            maxRange,
            timer: 2.2 + Math.random() * 2.5,
            eruptFlash: 0,
            phase: Math.random() * Math.PI * 2,
            clusterId: c.id,
            spawnCluster: c,
            mesh: visual.group,
            visual,
            hiddenBySpacing: false,
            fromSpawnMap: true,
          };
          this._allVolcanoes.push(volcEntry);
          this.volcanoes.push(volcEntry);
        }
        this.updateVolcanoClusterLive(c, centerPos, centerUp);
      }
    }
    this._refreshActiveVolcanoes();
  }

  updateVolcanoClusterLive(cluster, optCenterPos = null, optCenterUp = null) {
    if (!cluster || cluster.enemyType !== 'volcano') return;
    const vc = cluster.volcanoConfig || {};
    const scale = Math.max(0.6, Math.min(2.4, Number(vc.scale ?? 1.0)));
    const minDistMult = Math.max(0.8, Math.min(12.0, Number(vc.minDistMult ?? 1.5)));
    const legacyStones = vc.stoneCount ?? 5;
    const rawMin = Math.max(1, Math.min(12, Math.round(Number(vc.stoneCountMin ?? Math.max(2, legacyStones - 1)))));
    const rawMax = Math.max(1, Math.min(12, Math.round(Number(vc.stoneCountMax ?? Math.min(12, legacyStones + 2)))));
    const stoneCountMin = Math.min(rawMin, rawMax);
    const stoneCountMax = Math.max(rawMin, rawMax);
    const eruptInterval = Math.max(2.5, Math.min(16.0, Number(vc.eruptInterval ?? 6.5)));
    const maxRange = Math.max(20, Math.min(90, Math.round(Number(vc.maxRange ?? 46))));

    const clusterVolcs = [];
    const otherActiveVolcs = [];
    for (const v of this._allVolcanoes) {
      if (v.clusterId === cluster.id) {
        if (!v.homePos) v.homePos = v.position.clone();
        if (!v.homeUp) v.homeUp = v.up.clone();
        v.position.copy(v.homePos);
        v.up.copy(v.homeUp);
        v.scale = scale;
        v.minDistMult = minDistMult;
        v.radius = 7.2 * scale;
        v.stoneCountMin = stoneCountMin;
        v.stoneCountMax = stoneCountMax;
        v.eruptInterval = eruptInterval;
        v.maxRange = maxRange;
        v.hiddenBySpacing = false;
        if (v.mesh) {
          v.mesh.scale.setScalar(scale);
          v.mesh.visible = true;
        }
        clusterVolcs.push(v);
      } else if (!v.hiddenBySpacing) {
        otherActiveVolcs.push(v);
      }
    }
    if (clusterVolcs.length === 0) {
      this._refreshActiveVolcanoes();
      return;
    }

    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize() - 10;
    const islands = this.getIslands() || ISLANDS;
    const centerPos = optCenterPos || this._clusterCenters.get(cluster.id) || clusterVolcs[0].homePos;
    const centerUp = optCenterUp || (board ? UP_Y : centerPos.clone().normalize());
    const maxClusterR = Math.max(14, (Number(cluster.radius) || 30) * 0.96);

    const pushApartOnSurface = (vA, vB, push, moveBoth = true) => {
      if (board) {
        let dx = vB.position.x - vA.position.x;
        let dz = vB.position.z - vA.position.z;
        let d = Math.hypot(dx, dz);
        if (d < 0.01) {
          dx = 1;
          dz = 0;
          d = 1;
        }
        const nx = dx / d;
        const nz = dz / d;
        if (moveBoth) {
          vA.position.x = Math.max(-half, Math.min(half, vA.position.x - nx * push));
          vA.position.z = Math.max(-half, Math.min(half, vA.position.z - nz * push));
          vB.position.x = Math.max(-half, Math.min(half, vB.position.x + nx * push));
          vB.position.z = Math.max(-half, Math.min(half, vB.position.z + nz * push));
        } else {
          vA.position.x = Math.max(-half, Math.min(half, vA.position.x - nx * push));
          vA.position.z = Math.max(-half, Math.min(half, vA.position.z - nz * push));
        }
      } else {
        const tan = _tmpVec.subVectors(vB.position, vA.position);
        if (tan.lengthSq() < 1e-6) tan.set(1, 0, 0);
        const theta = push / R;
        const tanA = tan.clone().addScaledVector(vA.up, -tan.dot(vA.up));
        if (tanA.lengthSq() > 1e-8) {
          tanA.normalize();
          vA.up.addScaledVector(tanA, -Math.sin(theta)).normalize();
          vA.position.copy(vA.up).multiplyScalar(R);
        }
        if (moveBoth) {
          const tanB = tan.clone().addScaledVector(vB.up, -tan.dot(vB.up));
          if (tanB.lengthSq() > 1e-8) {
            tanB.normalize();
            vB.up.addScaledVector(tanB, Math.sin(theta)).normalize();
            vB.position.copy(vB.up).multiplyScalar(R);
          }
        }
      }
    };

    const clampToClusterAndIslands = (v) => {
      // Keep inside cluster radius
      const distFromCenter = worldSurfaceDistance(centerPos, v.position);
      if (distFromCenter > maxClusterR) {
        if (board) {
          const dx = v.position.x - centerPos.x;
          const dz = v.position.z - centerPos.z;
          const d = Math.hypot(dx, dz) || 1;
          v.position.x = Math.max(-half, Math.min(half, centerPos.x + (dx / d) * maxClusterR));
          v.position.z = Math.max(-half, Math.min(half, centerPos.z + (dz / d) * maxClusterR));
        } else {
          const outTan = v.up.clone().addScaledVector(centerUp, -v.up.dot(centerUp));
          if (outTan.lengthSq() > 1e-8) {
            outTan.normalize();
            const theta = maxClusterR / R;
            v.up
              .copy(centerUp)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(outTan, Math.sin(theta))
              .normalize();
            v.position.copy(v.up).multiplyScalar(R);
          }
        }
      }
      // Keep clear of islands
      for (const isl of islands) {
        const ip = getIslandWorldPos(isl, _tmpVec);
        const minClr = (isl.radius || 12) + v.radius + 5;
        const dIsl = worldSurfaceDistance(v.position, ip);
        if (dIsl < minClr) {
          pushApartOnSurface(v, { position: ip, up: board ? UP_Y : ip.clone().normalize() }, minClr - dIsl + 0.4, false);
        }
      }
    };

    // Bidirectional surface relaxation inside the cluster circle
    for (let pass = 0; pass < 10; pass++) {
      for (let i = 0; i < clusterVolcs.length; i++) {
        const vA = clusterVolcs[i];
        for (let j = i + 1; j < clusterVolcs.length; j++) {
          const vB = clusterVolcs[j];
          const reqDist = minDistMult * (vA.radius + vB.radius);
          const curDist = worldSurfaceDistance(vA.position, vB.position);
          if (curDist < reqDist) {
            pushApartOnSurface(vA, vB, (reqDist - curDist) * 0.52, true);
          }
        }
        for (const vOther of otherActiveVolcs) {
          const mult = Math.max(minDistMult, vOther.minDistMult || 1.5);
          const reqDist = mult * (vA.radius + vOther.radius);
          const curDist = worldSurfaceDistance(vA.position, vOther.position);
          if (curDist < reqDist) {
            pushApartOnSurface(vA, vOther, (reqDist - curDist) * 0.65, false);
          }
        }
        clampToClusterAndIslands(vA);
      }
    }

    // Enforce strict minimum distance inside the cluster: shelve excess volcanoes that physically can't fit
    // (they restore automatically as soon as Min Distance is dragged back down!)
    const kept = [];
    for (const v of clusterVolcs) {
      let fits = kept.length === 0;
      if (!fits) {
        fits = true;
        for (const k of kept) {
          const reqDist = minDistMult * (v.radius + k.radius);
          if (worldSurfaceDistance(v.position, k.position) < reqDist * 0.92) {
            fits = false;
            break;
          }
        }
      }
      if (fits) {
        for (const vOther of otherActiveVolcs) {
          const mult = Math.max(minDistMult, vOther.minDistMult || 1.5);
          const reqDist = mult * (v.radius + vOther.radius);
          if (worldSurfaceDistance(v.position, vOther.position) < reqDist * 0.92) {
            fits = false;
            break;
          }
        }
      }
      v.hiddenBySpacing = !fits;
      if (v.mesh) {
        v.mesh.visible = fits;
        v.mesh.position.copy(v.position);
        if (!board) v.mesh.quaternion.setFromUnitVectors(UP_Y, v.up);
      }
      if (fits) kept.push(v);
    }

    this._refreshActiveVolcanoes();
  }

  /**
   * Live-update spike wall scale, speed, interval, and rotation angle for a
   * cluster while dragging editor sliders without rebuilding or moving walls.
   */
  updateSpikeClusterLive(cluster) {
    if (!cluster || cluster.enemyType !== 'spikeWall') return;
    const sc = cluster.spikeConfig || {};
    const wallScale = Math.max(0.3, BASE_SHIP_STATS.crazySpikeWallScale ?? 1.0);
    const cWallScale = Math.max(0.4, Number(sc.spikeScale ?? wallScale));
    const minDistMult = Math.max(0.8, Number(sc.minDistMult ?? 1.15));
    const rotateSpeed = Math.max(0.2, Number(sc.rotateSpeed ?? 1.0));
    const intervalSec = Math.max(0.5, Number(sc.intervalSec ?? 3.5));
    const intervalAngleRad = THREE.MathUtils.degToRad(sc.intervalAngleDeg ?? 90);
    for (const wall of this.spikeWalls) {
      if (wall.clusterId !== cluster.id) continue;
      wall.minDistMult = minDistMult;
      wall.rotateSpeed = rotateSpeed;
      wall.intervalSec = intervalSec;
      wall.intervalTimer = Math.min(wall.intervalTimer, intervalSec);
      wall.intervalAngleRad = intervalAngleRad;
      const ratio = cWallScale / (wall.baseSpikeScale || cWallScale);
      wall.length = (wall.baseLength || wall.length) * ratio;
      wall.halfLength = (wall.baseHalfLength || wall.halfLength) * ratio;
      wall.halfThickness = (wall.baseHalfThickness || wall.halfThickness) * ratio;
      if (wall.mesh) wall.mesh.scale.setScalar(ratio);
    }

    // Gently enforce minimum center-to-center spacing in-place while dragging
    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize() - 10;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.spikeWalls.length; i++) {
        const wA = this.spikeWalls[i];
        for (let j = i + 1; j < this.spikeWalls.length; j++) {
          const wB = this.spikeWalls[j];
          if (wA.clusterId !== cluster.id && wB.clusterId !== cluster.id) continue;
          const mult = Math.max(wA.minDistMult || 1.15, wB.minDistMult || 1.15);
          const reqDist = mult * 0.5 * (wA.length + wB.length);
          const curDist = worldSurfaceDistance(wA.position, wB.position);
          if (curDist >= reqDist) continue;
          const push = (reqDist - curDist) * 0.52;
          if (board) {
            let dx = wB.position.x - wA.position.x;
            let dz = wB.position.z - wA.position.z;
            let d = Math.hypot(dx, dz);
            if (d < 0.01) {
              dx = 1;
              dz = 0;
              d = 1;
            }
            const nx = dx / d;
            const nz = dz / d;
            wA.position.x = Math.max(-half, Math.min(half, wA.position.x - nx * push));
            wA.position.z = Math.max(-half, Math.min(half, wA.position.z - nz * push));
            wB.position.x = Math.max(-half, Math.min(half, wB.position.x + nx * push));
            wB.position.z = Math.max(-half, Math.min(half, wB.position.z + nz * push));
          } else {
            const tan = _tmpVec.subVectors(wB.position, wA.position);
            if (tan.lengthSq() < 1e-6) tan.set(1, 0, 0);
            const theta = push / R;
            const tanA = tan.clone().addScaledVector(wA.up, -tan.dot(wA.up)).normalize();
            wA.up.addScaledVector(tanA, -Math.sin(theta)).normalize();
            wA.position.copy(wA.up).multiplyScalar(R);
            wA.refQuat.setFromUnitVectors(UP_Y, wA.up);
            const tanB = tan.clone().addScaledVector(wB.up, -tan.dot(wB.up)).normalize();
            wB.up.addScaledVector(tanB, Math.sin(theta)).normalize();
            wB.position.copy(wB.up).multiplyScalar(R);
            wB.refQuat.setFromUnitVectors(UP_Y, wB.up);
          }
          this._updateWallTransform(wA);
          this._updateWallTransform(wB);
        }
      }
    }
  }

  _triggerSwitch(sw) {
    if (!sw || sw.cooldown > 0) return false;
    sw.cooldown = 0.9;
    sw.flashTimer = 0.6;
    for (const w of this.spikeWalls) {
      if (w.rotateMode && w.rotateMode !== 'switch') continue;
      w.targetAngle += w.intervalAngleRad ?? Math.PI * 0.5;
    }
    sound.playPickup();
    this.onToast?.('⚙️ SWITCH HIT! SPIKE WALLS ROTATED!', '#38bdf8');
    return true;
  }

  _destroyMortarFort(fort) {
    if (!fort || !fort.alive) return;
    fort.alive = false;
    fort.mesh.visible = false;
    sound.playSink();
    this.onFortDestroyed?.(fort);
  }

  checkDirectHit(pos, damage = 20) {
    for (const sw of this.broadsideSwitches) {
      if (worldSurfaceDistance(pos, sw.position) <= sw.radius + 1.6) {
        this._triggerSwitch(sw);
        return true;
      }
    }
    for (const fort of this.mortarForts) {
      if (!fort.alive) continue;
      if (worldSurfaceDistance(pos, fort.position) <= fort.radius + 1.5) {
        fort.hp -= damage;
        drawFortHpBar(fort.visual.hpBar, fort.hp / fort.maxHp);
        if (fort.hp <= 0) this._destroyMortarFort(fort);
        else sound.playHit();
        return true;
      }
    }
    return false;
  }

  handleBlast(pos, radius, damage = 20) {
    for (const sw of this.broadsideSwitches) {
      if (worldSurfaceDistance(pos, sw.position) <= radius + sw.radius) {
        this._triggerSwitch(sw);
      }
    }
    for (const fort of this.mortarForts) {
      if (!fort.alive) continue;
      const d = worldSurfaceDistance(pos, fort.position);
      if (d <= radius + fort.radius) {
        const falloff = Math.max(0.35, 1 - d / (radius + fort.radius + 0.01));
        fort.hp -= damage * falloff;
        drawFortHpBar(fort.visual.hpBar, fort.hp / fort.maxHp);
        if (fort.hp <= 0) this._destroyMortarFort(fort);
      }
    }
  }

  update(dt, time, player) {
    for (const w of this.spikeWalls) {
      const spd = w.rotateSpeed ?? 1.0;
      if (w.rotateMode === 'constant') {
        w.angle += spd * dt;
        w.targetAngle = w.angle;
        this._updateWallTransform(w);
      } else {
        if (w.rotateMode === 'interval') {
          w.intervalTimer = (w.intervalTimer ?? (w.intervalSec || 3.5)) - dt;
          if (w.intervalTimer <= 0) {
            w.intervalTimer = Math.max(0.4, w.intervalSec || 3.5);
            w.targetAngle += w.intervalAngleRad ?? Math.PI * 0.5;
          }
          if (w.crystalMat) {
            const intervalTotal = Math.max(0.5, w.intervalSec || 3.5);
            const warnWindow = Math.min(2.0, intervalTotal * 0.65);
            const isRotating = Math.abs(w.targetAngle - w.angle) > 0.04;
            if (w.intervalTimer <= warnWindow) {
              const u = 1 - Math.max(0, w.intervalTimer) / Math.max(0.01, warnWindow);
              const blink = Math.pow(0.5 + 0.5 * Math.sin(time * (14 + u * 12)), 2);
              w.crystalMat.color.setHex(blink > 0.45 ? 0xffffff : 0x67e8f9);
              w.crystalMat.emissive.setHex(blink > 0.45 ? 0xbef8ff : 0x06b6d4);
              w.crystalMat.emissiveIntensity = 1.05 + (3.2 + u * 2.2) * blink;
            } else if (isRotating) {
              w.crystalMat.color.setHex(0xe0faff);
              w.crystalMat.emissive.setHex(0x38bdf8);
              w.crystalMat.emissiveIntensity = 2.8;
            } else {
              w.crystalMat.color.setHex(0x67e8f9);
              w.crystalMat.emissive.setHex(0x06b6d4);
              w.crystalMat.emissiveIntensity = 1.05;
            }
          }
        }
        if (Math.abs(w.targetAngle - w.angle) > 0.001) {
          w.angle += (w.targetAngle - w.angle) * Math.min(1, dt * 8.5 * spd);
          this._updateWallTransform(w);
        }
      }
    }

    for (const sw of this.broadsideSwitches) {
      if (sw.cooldown > 0) sw.cooldown = Math.max(0, sw.cooldown - dt);
      if (sw.flashTimer > 0) sw.flashTimer = Math.max(0, sw.flashTimer - dt);
      sw.visual.crystal.rotation.y = time * 2.4 + sw.phase;
      sw.visual.crystal.position.y = 3.2 + Math.sin(time * 3.2 + sw.phase) * 0.25;
      const flash = sw.flashTimer > 0;
      sw.visual.crystalMat.color.setHex(flash ? 0xfacc15 : 0x38bdf8);
      sw.visual.crystalMat.emissive.setHex(flash ? 0xfef08a : 0x0ea5e9);
      sw.visual.crystalMat.emissiveIntensity = flash ? 2.2 : 1.05;
      sw.visual.ring.scale.setScalar(1 + 0.12 * Math.sin(time * 4.5 + sw.phase));
    }

    for (const fort of this.mortarForts) {
      if (!fort.alive || !player || !player.alive) continue;
      const dist = worldSurfaceDistance(fort.position, player.position);
      if (dist > fort.range) {
        fort.visual.muzzleMat.emissiveIntensity = 0.45;
        continue;
      }

      const aimDir = worldTangentDirection(fort.position, fort.up, player.position, _tmpVec);
      if (aimDir) {
        const localFwd = aimDir.clone().applyQuaternion(fort.refQuat.clone().invert());
        fort.visual.turretGroup.rotation.y = Math.atan2(localFwd.x, localFwd.z);
      }

      fort.fireCooldown -= dt;
      const telegraph = fort.fireCooldown <= 0.7;
      fort.visual.muzzleMat.emissiveIntensity = telegraph
        ? 1.5 + Math.sin(time * 24) * 0.7
        : 0.6;

      if (fort.fireCooldown <= 0) {
        fort.fireCooldown = 3.4 + Math.random() * 0.9;
        const board = isBoardMode();
        const R = getPlanetRadius();
        const lead = Math.min(16, Math.abs(player.speed) * 0.7);
        const landPos = player.position
          .clone()
          .addScaledVector(player.forward, lead)
          .add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6));
        if (board) {
          const b = getBoardHalfSize() - 6;
          landPos.x = Math.max(-b, Math.min(b, landPos.x));
          landPos.z = Math.max(-b, Math.min(b, landPos.z));
          landPos.y = 0;
        } else {
          landPos.normalize().multiplyScalar(R);
        }
        this.combatSystem?.fireMortarShot({
          originPos: fort.position,
          originUp: fort.up,
          landPos,
          flightTime: 1.65,
          blastRadius: 7.2,
          damage: 14,
          team: 'yellow',
        });
      }
    }

    // Erupting Volcanoes: rumble & glow -> burst multiple flaming stones outward!
    for (const v of this.volcanoes) {
      v.timer -= dt;
      if (v.eruptFlash > 0) v.eruptFlash = Math.max(0, v.eruptFlash - dt);

      const telegraph = v.timer <= 1.35 && v.timer > 0;
      const flaring = telegraph || v.eruptFlash > 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * (flaring ? 18 : 3.2) + v.phase);
      v.visual.lavaMat.emissiveIntensity = flaring ? 2.4 + pulse * 1.4 : 1.2 + pulse * 0.5;
      v.visual.lavaPool.scale.setScalar(flaring ? 1.0 + pulse * 0.14 : 1.0);

      // Subtle rumble jitter right before erupting
      if (telegraph) {
        const mag = (1 - v.timer / 1.35) * 0.24;
        v.visual.body.position.set(
          Math.sin(time * 52 + v.phase) * mag,
          0,
          Math.cos(time * 47 + v.phase) * mag
        );
      } else {
        v.visual.body.position.set(0, 0, 0);
      }

      // Rising smoke / ember plume puffs
      v.visual.smokeMat.color.setHex(flaring ? 0xff7b29 : 0x3b3536);
      v.visual.smokeMat.opacity = flaring ? 0.78 : 0.52;
      const puffSpeed = flaring ? 0.68 : 0.26;
      for (const p of v.visual.smokePuffs) {
        const u = (p.phase + time * puffSpeed) % 1;
        p.mesh.position.set(p.ox * (1 + u * 2.2), 9.2 + u * 7.8, p.oz * (1 + u * 2.2));
        p.mesh.scale.setScalar(0.55 + u * 1.55);
      }

      if (v.timer <= 0) {
        v.timer = Math.max(2.5, v.eruptInterval + (Math.random() - 0.5) * 1.1);
        v.eruptFlash = 0.75;
        const board = isBoardMode();
        const R = getPlanetRadius();
        const nearPlayer = player && player.alive && worldSurfaceDistance(v.position, player.position) <= v.maxRange * 2.2;
        if (nearPlayer) {
          sound.playCannon?.(0.55);
          this.combatSystem?.shake?.(0.26);
        }

        const lo = Math.max(1, Math.min(v.stoneCountMin ?? 3, v.stoneCountMax ?? 7));
        const hi = Math.max(lo, Math.max(v.stoneCountMin ?? 3, v.stoneCountMax ?? 7));
        const count = lo + Math.floor(Math.random() * (hi - lo + 1));
        const baseAngle = Math.random() * Math.PI * 2;
        const h0 = 9.2 * (v.scale || 1.0);
        for (let i = 0; i < count; i++) {
          const ang = baseAngle + (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
          const dist = Math.max(12, v.radius + 7 + Math.random() * Math.max(8, v.maxRange - (v.radius + 7)));
          let landPos;
          if (board) {
            const b = getBoardHalfSize() - 6;
            landPos = new THREE.Vector3(
              Math.max(-b, Math.min(b, v.position.x + Math.cos(ang) * dist)),
              0,
              Math.max(-b, Math.min(b, v.position.z + Math.sin(ang) * dist))
            );
          } else {
            const q = new THREE.Quaternion().setFromUnitVectors(UP_Y, v.up);
            const tanDir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)).applyQuaternion(q).normalize();
            const theta = dist / Math.max(10, R);
            landPos = v.up
              .clone()
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(tanDir, Math.sin(theta))
              .normalize()
              .multiplyScalar(R);
          }
          this.combatSystem?.fireMortarShot({
            originPos: v.position,
            originUp: v.up,
            landPos,
            flightTime: 1.55 + Math.random() * 0.75,
            blastRadius: 6.4,
            damage: 16,
            team: 'yellow',
            h0,
            peakHeightOverride: h0 + 14 + dist * 0.2,
            isFlaming: true,
          });
        }
      }
    }
  }

  resolveShipCollisions(ships) {
    const board = isBoardMode();
    const R = getPlanetRadius();

    for (const s of ships) {
      if (!s.alive || (s.isPlayer && s.invulnTimer > 0)) continue;

      for (const reef of this.reefs) {
        const minDist = reef.radius + s.radius * 0.85;
        const d = worldSurfaceDistance(s.position, reef.position);
        if (d < minDist && d > 0.001) {
          const pushDir = worldTangentDirection(reef.position, reef.up, s.position, _tmpVec);
          if (pushDir) {
            if (board) {
              s.position.x = reef.position.x + pushDir.x * minDist;
              s.position.z = reef.position.z + pushDir.z * minDist;
            } else {
              const theta = minDist / R;
              s.up
                .copy(reef.up)
                .multiplyScalar(Math.cos(theta))
                .addScaledVector(pushDir, Math.sin(theta))
                .normalize();
              s.position.copy(s.up).multiplyScalar(R);
            }
            s.speed *= 0.72;
          }
        }
      }

      for (const fort of this.mortarForts) {
        if (!fort.alive) continue;
        const minDist = fort.radius + s.radius * 0.85;
        const d = worldSurfaceDistance(s.position, fort.position);
        if (d < minDist && d > 0.001) {
          const pushDir = worldTangentDirection(fort.position, fort.up, s.position, _tmpVec);
          if (pushDir) {
            if (board) {
              s.position.x = fort.position.x + pushDir.x * minDist;
              s.position.z = fort.position.z + pushDir.z * minDist;
            } else {
              const theta = minDist / R;
              s.up
                .copy(fort.up)
                .multiplyScalar(Math.cos(theta))
                .addScaledVector(pushDir, Math.sin(theta))
                .normalize();
              s.position.copy(s.up).multiplyScalar(R);
            }
            s.speed *= 0.72;
          }
        }
      }

      for (const v of this.volcanoes) {
        const minDist = v.radius + s.radius * 0.85;
        const d = worldSurfaceDistance(s.position, v.position);
        if (d < minDist && d > 0.001) {
          const pushDir = worldTangentDirection(v.position, v.up, s.position, _tmpVec);
          if (pushDir) {
            if (board) {
              s.position.x = v.position.x + pushDir.x * minDist;
              s.position.z = v.position.z + pushDir.z * minDist;
            } else {
              const theta = minDist / R;
              s.up
                .copy(v.up)
                .multiplyScalar(Math.cos(theta))
                .addScaledVector(pushDir, Math.sin(theta))
                .normalize();
              s.position.copy(s.up).multiplyScalar(R);
            }
            s.speed *= 0.65;
          }
        }
      }

      for (const w of this.spikeWalls) {
        const minDist = w.halfThickness + s.radius * 0.85;
        const quickD = worldSurfaceDistance(s.position, w.position);
        if (quickD > w.halfLength + minDist + 2) continue;

        if (board) {
          const cosA = Math.cos(w.angle);
          const sinA = Math.sin(w.angle);
          const axX = cosA;
          const axZ = -sinA;
          const dx = s.position.x - w.position.x;
          const dz = s.position.z - w.position.z;
          const proj = Math.max(-w.halfLength, Math.min(w.halfLength, dx * axX + dz * axZ));
          const cx = w.position.x + axX * proj;
          const cz = w.position.z + axZ * proj;
          const px = s.position.x - cx;
          const pz = s.position.z - cz;
          const d = Math.hypot(px, pz);
          if (d < minDist) {
            const nx = d > 0.001 ? px / d : sinA;
            const nz = d > 0.001 ? pz / d : cosA;
            const pushDist = minDist + 0.6;
            s.position.x = cx + nx * pushDist;
            s.position.z = cz + nz * pushDist;
            s.speed *= 0.62;
            if (s.isPlayer && !(s.invulnTimer > 0)) {
              const sunk = s.takeDamage(BASE_SHIP_STATS.spikeWallDamage ?? 14);
              if (sunk) this.combatSystem?.notifyExternalShipSink?.(s, null);
            }
          }
        } else {
          const axisX = _tmpVec.set(1, 0, 0).applyQuaternion(w.mesh.quaternion).normalize();
          const dVecX = s.position.x - w.position.x;
          const dVecY = s.position.y - w.position.y;
          const dVecZ = s.position.z - w.position.z;
          const proj = Math.max(
            -w.halfLength,
            Math.min(w.halfLength, dVecX * axisX.x + dVecY * axisX.y + dVecZ * axisX.z)
          );
          const closestPos = _awayVec
            .copy(w.position)
            .addScaledVector(axisX, proj)
            .normalize()
            .multiplyScalar(R);
          const d = worldSurfaceDistance(s.position, closestPos);
          if (d < minDist) {
            const closestUp = closestPos.clone().normalize();
            let pushDir = worldTangentDirection(closestPos, closestUp, s.position);
            if (!pushDir) {
              pushDir = new THREE.Vector3().crossVectors(closestUp, axisX).normalize();
            }
            const theta = (minDist + 0.6) / R;
            s.up
              .copy(closestUp)
              .multiplyScalar(Math.cos(theta))
              .addScaledVector(pushDir, Math.sin(theta))
              .normalize();
            s.position.copy(s.up).multiplyScalar(R);
            s.speed *= 0.62;
            if (s.isPlayer && !(s.invulnTimer > 0)) {
              const sunk = s.takeDamage(BASE_SHIP_STATS.spikeWallDamage ?? 14);
              if (sunk) this.combatSystem?.notifyExternalShipSink?.(s, null);
            }
          }
        }
      }
    }
  }
}
