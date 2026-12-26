import * as THREE from 'three';
import { getBoardHalfSize, getPlanetRadius, isBoardMode } from './planet.js';
import {
  SPAWN_ENEMY_TYPES,
  getEffectiveClusterRadius,
} from './spawnField.js';
import { boardFracToDir, dirToBoardFrac } from './islandField.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const RING_SEGS = 48;

function makeLabelSprite(text, borderHex = '#67e8f9', bgRgba = 'rgba(6, 20, 29, 0.82)') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = bgRgba;
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 4;
  const r = 16;
  ctx.beginPath();
  ctx.moveTo(4 + r, 8);
  ctx.lineTo(252 - r, 8);
  ctx.quadraticCurveTo(252, 8, 252, 8 + r);
  ctx.lineTo(252, 48 - r);
  ctx.quadraticCurveTo(252, 48, 252 - r, 48);
  ctx.lineTo(4 + r, 48);
  ctx.quadraticCurveTo(4, 48, 4, 48 - r);
  ctx.lineTo(4, 8 + r);
  ctx.quadraticCurveTo(4, 8, 4 + r, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 22px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text || '').slice(0, 18), 128, 29);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 20;
  return { sprite, canvas, ctx, tex, mat };
}

function updateLabelSprite(entry, text, borderHex, bgRgba = 'rgba(6, 20, 29, 0.84)') {
  const key = `${text}|${borderHex}|${bgRgba}`;
  if (entry.labelKey === key) return;
  entry.labelKey = key;
  const { ctx, tex } = entry;
  ctx.clearRect(0, 0, 256, 56);
  ctx.fillStyle = bgRgba;
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 4;
  const r = 16;
  ctx.beginPath();
  ctx.moveTo(4 + r, 8);
  ctx.lineTo(252 - r, 8);
  ctx.quadraticCurveTo(252, 8, 252, 8 + r);
  ctx.lineTo(252, 48 - r);
  ctx.quadraticCurveTo(252, 48, 252 - r, 48);
  ctx.lineTo(4 + r, 48);
  ctx.quadraticCurveTo(4, 48, 4, 48 - r);
  ctx.lineTo(4, 8 + r);
  ctx.quadraticCurveTo(4, 8, 4 + r, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 21px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text || '').slice(0, 18), 128, 29);
  tex.needsUpdate = true;
}

function buildSurfaceRingPositions(outArr, centerUp, centerPos, radius, board, R, lift = 1.2) {
  let t1;
  if (board) {
    t1 = new THREE.Vector3(1, 0, 0);
  } else {
    t1 = Math.abs(centerUp.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    t1.crossVectors(centerUp, t1).normalize();
  }
  const t2 = board ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3().crossVectors(centerUp, t1).normalize();
  const theta = board ? 0 : Math.min(Math.PI * 0.45, radius / Math.max(10, R));
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  for (let i = 0; i < RING_SEGS; i++) {
    const a = (i / RING_SEGS) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const idx = i * 3;
    if (board) {
      outArr[idx] = centerPos.x + (t1.x * ca + t2.x * sa) * radius;
      outArr[idx + 1] = lift;
      outArr[idx + 2] = centerPos.z + (t1.z * ca + t2.z * sa) * radius;
    } else {
      const nx = centerUp.x * cosT + (t1.x * ca + t2.x * sa) * sinT;
      const ny = centerUp.y * cosT + (t1.y * ca + t2.y * sa) * sinT;
      const nz = centerUp.z * cosT + (t1.z * ca + t2.z * sa) * sinT;
      const rr = R + lift;
      outArr[idx] = nx * rr;
      outArr[idx + 1] = ny * rr;
      outArr[idx + 2] = nz * rr;
    }
  }
}

export class GlobeLiveOverlay {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.clusterEntries = new Map();
    this.islandEntries = new Map();

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._hitPt = new THREE.Vector3();
    this._boardPlane = new THREE.Plane(UP_Y, 0);
    this._sphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 64);
    this._tmpPos = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();

    // Ghost preview ring for + Add mode / dragging palette cards onto the 3D globe
    this._previewArr = new Float32Array(RING_SEGS * 3);
    this._previewGeo = new THREE.BufferGeometry();
    this._previewGeo.setAttribute('position', new THREE.BufferAttribute(this._previewArr, 3));
    this._previewMat = new THREE.LineBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this._previewRing = new THREE.LineLoop(this._previewGeo, this._previewMat);
    this._previewRing.frustumCulled = false;
    this._previewRing.renderOrder = 25;
    this._previewRing.visible = false;
    this.scene.add(this._previewRing);
  }

  setPreview(surf, radius = 14, colorHex = '#4ade80', allowWhenHidden = false) {
    if (!surf || (!this.root.visible && !allowWhenHidden)) {
      this._previewRing.visible = false;
      return;
    }
    const R = getPlanetRadius();
    buildSurfaceRingPositions(this._previewArr, surf.up, surf.pos, radius, surf.board, R, 2.8);
    this._previewGeo.attributes.position.needsUpdate = true;
    this._previewMat.color.set(colorHex);
    this._previewRing.visible = true;
  }

  clearPreview() {
    this._previewRing.visible = false;
  }

  _getOrCreateClusterEntry(id) {
    let e = this.clusterEntries.get(id);
    if (e) return e;

    const group = new THREE.Group();
    const ringArr = new Float32Array(RING_SEGS * 3);
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.BufferAttribute(ringArr, 3));
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const ring = new THREE.LineLoop(ringGeo, ringMat);
    ring.frustumCulled = false;
    ring.renderOrder = 12;

    const fillGeo = new THREE.CircleGeometry(1, 32);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.renderOrder = 10;

    const label = makeLabelSprite('', '#38bdf8');
    group.add(fill, ring, label.sprite);
    this.root.add(group);

    e = { group, ring, ringGeo, ringArr, ringMat, fill, fillMat, ...label, labelKey: '', worldCenter: new THREE.Vector3(), worldUp: new THREE.Vector3(), radius: 20 };
    this.clusterEntries.set(id, e);
    return e;
  }

  _getOrCreateIslandEntry(id) {
    let e = this.islandEntries.get(id);
    if (e) return e;

    const group = new THREE.Group();
    const ringArr = new Float32Array(RING_SEGS * 3);
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.BufferAttribute(ringArr, 3));
    const ringMat = new THREE.LineBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const ring = new THREE.LineLoop(ringGeo, ringMat);
    ring.frustumCulled = false;
    ring.renderOrder = 14;

    const pierArr = new Float32Array(6);
    const pierGeo = new THREE.BufferGeometry();
    pierGeo.setAttribute('position', new THREE.BufferAttribute(pierArr, 3));
    const pierMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const pierLine = new THREE.Line(pierGeo, pierMat);
    pierLine.frustumCulled = false;
    pierLine.renderOrder = 15;

    const label = makeLabelSprite('', '#facc15', 'rgba(15, 23, 42, 0.88)');
    group.add(ring, pierLine, label.sprite);
    this.root.add(group);

    e = { group, ring, ringGeo, ringArr, ringMat, pierLine, pierGeo, pierArr, pierMat, ...label, labelKey: '', worldCenter: new THREE.Vector3(), worldUp: new THREE.Vector3(), radius: 14 };
    this.islandEntries.set(id, e);
    return e;
  }

  update(visible, { camera, spawnField, islandField, editor }) {
    this.root.visible = Boolean(visible && editor);
    if (!this.root.visible) return;

    const board = isBoardMode();
    const R = getPlanetRadius();
    const half = getBoardHalfSize();
    const isIslandTab = editor.editorMode === 'islands';
    const camPos = camera.position;

    // 1. Sync Cluster Overlays
    const seenClusters = new Set();
    if (spawnField?.clusters) {
      for (const c of spawnField.clusters) {
        if (!c.enabled || !editor.visibleTypes.has(c.enemyType)) continue;
        seenClusters.add(c.id);
        const e = this._getOrCreateClusterEntry(c.id);
        e.group.visible = true;

        const def = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
        const isSel = !isIslandTab && editor.selectedId === c.id;
        const hex = isSel ? '#fde047' : def.color || '#38bdf8';
        const effR = getEffectiveClusterRadius(c, spawnField.defaultWorldScale);

        spawnField.getClusterWorldCenter(c, e.worldCenter);
        if (board) {
          e.worldUp.set(0, 1, 0);
        } else {
          e.worldUp.copy(e.worldCenter).normalize();
        }
        e.radius = effR;

        buildSurfaceRingPositions(e.ringArr, e.worldUp, e.worldCenter, effR, board, R, isSel ? 2.2 : 1.3);
        e.ringGeo.attributes.position.needsUpdate = true;
        e.ringMat.color.set(hex);
        e.ringMat.opacity = isIslandTab ? 0.3 : isSel ? 1.0 : 0.72;

        // Soft fill disc at cluster center
        const fillLift = isSel ? 1.2 : 0.8;
        if (board) {
          e.fill.position.set(e.worldCenter.x, fillLift, e.worldCenter.z);
          e.fill.quaternion.identity();
        } else {
          e.fill.position.copy(e.worldUp).multiplyScalar(R + fillLift);
          e.fill.quaternion.setFromUnitVectors(UP_Y, e.worldUp);
        }
        const flatCapScale = board ? effR : Math.sin(Math.min(Math.PI * 0.4, effR / Math.max(10, R))) * R;
        e.fill.scale.setScalar(flatCapScale);
        e.fillMat.color.set(def.color || '#38bdf8');
        e.fillMat.opacity = isIslandTab ? 0.05 : isSel ? 0.24 : 0.12;

        // Billboard label auto-scaled to camera distance
        const dist = camPos.distanceTo(e.worldCenter);
        const showLbl = !isIslandTab || isSel;
        e.sprite.visible = showLbl;
        if (showLbl) {
          const lift = isSel ? 14 : 9;
          e.sprite.position.copy(e.worldCenter).addScaledVector(e.worldUp, lift);
          const sc = Math.max(14, Math.min(92, dist * 0.095)) * (isSel ? 1.18 : 0.92);
          e.sprite.scale.set(sc * 1.15, sc * 0.25, 1);
          updateLabelSprite(e, `${def.icon} ${c.label}`, hex);
        }
      }
    }
    for (const [id, e] of this.clusterEntries.entries()) {
      if (!seenClusters.has(id)) e.group.visible = false;
    }

    // 2. Sync Island Overlays
    const seenIslands = new Set();
    if (editor.showIslands && islandField?.islands) {
      const report = isIslandTab ? islandField.getPairwiseReport() : null;
      for (const isl of islandField.islands) {
        seenIslands.add(isl.id);
        const e = this._getOrCreateIslandEntry(isl.id);
        e.group.visible = true;

        const isSel = isIslandTab && editor.islandEditor?.selectedId === isl.id;
        const isOver = Boolean(report?.overlappingIds?.has(isl.id));
        if (board) {
          e.worldCenter.set((isl.boardFrac?.[0] || 0) * half, 0, (isl.boardFrac?.[1] || 0) * half);
          e.worldUp.set(0, 1, 0);
        } else {
          e.worldUp.copy(isl.dir).normalize();
          e.worldCenter.copy(e.worldUp).multiplyScalar(R);
        }
        e.radius = isl.radius || 12;

        const ringR = e.radius + (isSel ? 6 : 4);
        buildSurfaceRingPositions(e.ringArr, e.worldUp, e.worldCenter, ringR, board, R, isSel ? 2.5 : 1.5);
        e.ringGeo.attributes.position.needsUpdate = true;
        const col = isOver ? '#f87171' : isSel ? '#fde047' : isl.color || '#facc15';
        e.ringMat.color.set(col);
        e.ringMat.opacity = isIslandTab ? (isSel || isOver ? 1.0 : 0.72) : 0.35;

        // Pier direction indicator tick
        const pa = isl.pierAngle ?? 0;
        const pIn = e.radius * 0.7;
        const pOut = e.radius + 11;
        if (board) {
          const sx = Math.sin(pa);
          const sz = Math.cos(pa);
          e.pierArr[0] = e.worldCenter.x + sx * pIn;
          e.pierArr[1] = 2.6;
          e.pierArr[2] = e.worldCenter.z + sz * pIn;
          e.pierArr[3] = e.worldCenter.x + sx * pOut;
          e.pierArr[4] = 2.6;
          e.pierArr[5] = e.worldCenter.z + sz * pOut;
        } else {
          const q = new THREE.Quaternion().setFromUnitVectors(UP_Y, e.worldUp);
          const pd = new THREE.Vector3(Math.sin(pa), 0, Math.cos(pa)).applyQuaternion(q).normalize();
          const tA = pIn / Math.max(10, R);
          const tB = pOut / Math.max(10, R);
          const p0 = e.worldUp.clone().multiplyScalar(Math.cos(tA)).addScaledVector(pd, Math.sin(tA)).multiplyScalar(R + 2.6);
          const p1 = e.worldUp.clone().multiplyScalar(Math.cos(tB)).addScaledVector(pd, Math.sin(tB)).multiplyScalar(R + 2.6);
          e.pierArr[0] = p0.x; e.pierArr[1] = p0.y; e.pierArr[2] = p0.z;
          e.pierArr[3] = p1.x; e.pierArr[4] = p1.y; e.pierArr[5] = p1.z;
        }
        e.pierGeo.attributes.position.needsUpdate = true;
        e.pierLine.visible = isIslandTab;

        // Island billboard label
        const dist = camPos.distanceTo(e.worldCenter);
        e.sprite.position.copy(e.worldCenter).addScaledVector(e.worldUp, (isl.height || 10) + 12);
        const sc = Math.max(16, Math.min(100, dist * 0.1)) * (isSel ? 1.2 : 0.9);
        e.sprite.scale.set(sc * 1.15, sc * 0.25, 1);
        updateLabelSprite(e, `🏝 ${isl.name}`, col, isOver ? 'rgba(127, 29, 29, 0.9)' : 'rgba(15, 23, 42, 0.88)');
      }
    }
    for (const [id, e] of this.islandEntries.entries()) {
      if (!seenIslands.has(id)) e.group.visible = false;
    }
  }

  raycastSurface(clientX, clientY, camera, domElement) {
    const rect = domElement.getBoundingClientRect();
    this._ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._ndc, camera);

    if (isBoardMode()) {
      const hit = this._raycaster.ray.intersectPlane(this._boardPlane, this._hitPt);
      if (!hit) return null;
      return {
        pos: this._hitPt.clone(),
        up: new THREE.Vector3(0, 1, 0),
        board: true,
      };
    }

    const R = getPlanetRadius();
    this._sphere.radius = R;
    const hit = this._raycaster.ray.intersectSphere(this._sphere, this._hitPt);
    if (!hit) return null;
    const up = this._hitPt.clone().normalize();
    return { pos: this._hitPt.clone(), up, board: false };
  }

  pickAt(clientX, clientY, camera, domElement, { spawnField, islandField, editor }) {
    const surf = this.raycastSurface(clientX, clientY, camera, domElement);
    if (!surf) return null;
    const board = surf.board;
    const R = getPlanetRadius();

    if (editor.editorMode === 'islands' && islandField) {
      let best = null;
      let bestD = Infinity;
      for (const isl of islandField.islands) {
        const half = getBoardHalfSize();
        const d = board
          ? Math.hypot((isl.boardFrac?.[0] || 0) * half - surf.pos.x, (isl.boardFrac?.[1] || 0) * half - surf.pos.z)
          : Math.acos(Math.max(-1, Math.min(1, isl.dir.dot(surf.up)))) * R;
        const pickR = (isl.radius || 12) + 8;
        if (d <= pickR && d < bestD) {
          bestD = d;
          best = isl;
        }
      }
      if (best) return { kind: 'island', id: best.id, surf };
      return null;
    }

    if (spawnField?.clusters) {
      let best = null;
      let bestR = Infinity;
      for (const c of spawnField.clusters) {
        if (!c.enabled || !editor.visibleTypes.has(c.enemyType)) continue;
        spawnField.getClusterWorldCenter(c, this._tmpPos);
        const effR = getEffectiveClusterRadius(c, spawnField.defaultWorldScale);
        const d = board
          ? Math.hypot(this._tmpPos.x - surf.pos.x, this._tmpPos.z - surf.pos.z)
          : Math.acos(Math.max(-1, Math.min(1, this._tmpUp.copy(this._tmpPos).normalize().dot(surf.up)))) * R;
        if (d <= Math.max(10, effR) && effR < bestR) {
          bestR = effR;
          best = c;
        }
      }
      if (best) return { kind: 'cluster', id: best.id, surf };
    }
    return null;
  }

  coordsFromSurf(surf) {
    if (!surf) return null;
    if (surf.board) {
      const half = Math.max(10, getBoardHalfSize());
      const fx = Math.max(-0.86, Math.min(0.86, surf.pos.x / half));
      const fz = Math.max(-0.86, Math.min(0.86, surf.pos.z / half));
      const dv = boardFracToDir(fx, fz);
      return { boardFrac: [fx, fz], dirVec: dv, dirTuple: [dv.x, dv.y, dv.z] };
    }
    const dv = surf.up.clone().normalize();
    return { dirVec: dv, dirTuple: [dv.x, dv.y, dv.z], boardFrac: dirToBoardFrac(dv) };
  }
}
