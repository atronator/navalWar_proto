import * as THREE from 'three';
import {
  BASE_PLANET_RADIUS,
  BASE_SHIP_STATS,
  CRAZY_ISLAND_DEFS,
  CRAZY_ISLANDS,
  ISLAND_THEMES,
  MAX_WATER_ISLANDS,
  removeStorageFromServer,
  setActiveIslandMode,
  syncStorageToServer,
} from './config.js';
import { getBoardHalfSize, getPlanetRadius, isBoardMode } from './planet.js';

export const MIN_ISLANDS = 2;
export const MAX_ISLANDS = MAX_WATER_ISLANDS;
export const ISLAND_OVERLAP_MARGIN = 8; // meters of guaranteed water clearance

const THEME_KEYS = Object.keys(ISLAND_THEMES);

const NAME_PREFIXES = [
  'Azure', 'Bramble', 'Cinder', 'Dawn', 'Echo', 'Frost', 'Gilded', 'Hollow',
  'Iron', 'Jade', 'Kestrel', 'Lantern', 'Mariner', 'Nimbus', 'Opal', 'Pelican',
  'Quartz', 'Raven', 'Silver', 'Tide', 'Umber', 'Velvet', 'Whisper', 'Zephyr',
];
const NAME_SUFFIXES = [
  'Atoll', 'Bay', 'Cay', 'Cove', 'Haven', 'Isle', 'Key', 'Lagoon',
  'Point', 'Reef', 'Rock', 'Shoal', 'Spire', 'Watch',
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function normVec3(input, fallback = [0, 1, 0]) {
  if (input && typeof input.x === 'number' && typeof input.y === 'number' && typeof input.z === 'number') {
    const v = new THREE.Vector3(input.x, input.y, input.z);
    if (v.lengthSq() > 1e-6) return v.normalize();
  } else if (Array.isArray(input) && input.length >= 3) {
    const x = Number(input[0]);
    const y = Number(input[1]);
    const z = Number(input[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      const v = new THREE.Vector3(x, y, z);
      if (v.lengthSq() > 1e-6) return v.normalize();
    }
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]).normalize();
}

export function dirToBoardFrac(dir) {
  const d = normVec3(dir);
  const lon = Math.atan2(d.x, d.z);
  const lat = Math.asin(clamp(d.y, -1, 1));
  const fx = clamp((lon / Math.PI) * 0.82, -0.82, 0.82);
  const fz = clamp((-lat / (Math.PI * 0.5)) * 0.82, -0.82, 0.82);
  return [Number(fx.toFixed(3)), Number(fz.toFixed(3))];
}

export function boardFracToDir(fx, fz) {
  const cfx = clamp(Number(fx) || 0, -0.86, 0.86);
  const cfz = clamp(Number(fz) || 0, -0.86, 0.86);
  const lon = (cfx / 0.82) * Math.PI;
  const lat = clamp((-cfz / 0.82) * (Math.PI * 0.46), -Math.PI * 0.47, Math.PI * 0.47);
  const cosLat = Math.cos(lat);
  return new THREE.Vector3(
    Math.sin(lon) * cosLat,
    Math.sin(lat),
    Math.cos(lon) * cosLat
  ).normalize();
}

function fibSphereDir(i, n, yawOffset = 0.4) {
  const y = 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const phi = i * 2.399963229728653 + yawOffset;
  return new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r).normalize();
}

export function getDefaultCrazyIslands() {
  return CRAZY_ISLAND_DEFS.map((def, i) => ({
    id: def.id || `isl_${i}`,
    name: def.name || `Island ${i + 1}`,
    theme: def.theme && ISLAND_THEMES[def.theme] ? def.theme : 'harbor',
    color: def.color || ISLAND_THEMES[def.theme]?.color || '#facc15',
    dir: fibSphereDir(i, CRAZY_ISLAND_DEFS.length),
    boardFrac: Array.isArray(def.boardFrac)
      ? [clamp(def.boardFrac[0], -0.86, 0.86), clamp(def.boardFrac[1], -0.86, 0.86)]
      : [0, 0],
    radius: clamp(Number(def.radius) || 12, 6, 26),
    height: clamp(Number(def.height) || 10, 6, 18),
    palms: Math.round(clamp(Number(def.palms ?? 5), 0, 12)),
    hasLighthouse: Boolean(def.hasLighthouse),
    pierAngle: ((i * 1.45) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2),
    seed: i,
    customCorals: [],
  }));
}

export function normalizeCustomCoral(raw, fallbackIdx = 0) {
  const x = Number(raw?.x);
  const z = Number(raw?.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const id =
    typeof raw?.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 32)
      : `cc_${Date.now().toString(36)}_${fallbackIdx}_${Math.random().toString(36).slice(2, 5)}`;
  const rawColor = Number(raw?.colorIdx);
  const colorIdx = Number.isFinite(rawColor) ? Math.max(-1, Math.min(5, Math.round(rawColor))) : -1;
  const rawSeed = Number(raw?.seed);
  const seed = Number.isFinite(rawSeed) ? Math.max(0, Math.round(rawSeed)) : Math.floor(Math.random() * 9999);
  const rawRot = Number(raw?.rot);
  const rot = Number.isFinite(rawRot) ? rawRot : Math.random() * Math.PI * 2;
  return {
    id,
    x: Number(clamp(x, -90, 90).toFixed(2)),
    z: Number(clamp(z, -90, 90).toFixed(2)),
    scale: Number(clamp(Number(raw?.scale ?? 1.25), 0.4, 3.0).toFixed(2)),
    spikiness: Number(clamp(Number(raw?.spikiness ?? 1.35), 0.4, 2.8).toFixed(2)),
    colorIdx,
    rot: Number(rot.toFixed(3)),
    seed,
  };
}

export function normalizeCustomCorals(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const out = [];
  const cap = Math.min(140, rawList.length);
  for (let i = 0; i < cap; i++) {
    const c = normalizeCustomCoral(rawList[i], i);
    if (c) out.push(c);
  }
  return out;
}

export function normalizeIslandDef(raw, fallbackIdx = 0, usedIds = null) {
  const theme = raw?.theme && ISLAND_THEMES[raw.theme] ? raw.theme : THEME_KEYS[fallbackIdx % THEME_KEYS.length];
  const color = typeof raw?.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw.color)
    ? raw.color
    : ISLAND_THEMES[theme].color;
  const dir = normVec3(raw?.dir, [0.3, 0.8, 0.5]);
  const boardFrac = Array.isArray(raw?.boardFrac) && raw.boardFrac.length >= 2
    ? [
        Number(clamp(Number(raw.boardFrac[0]) || 0, -0.86, 0.86).toFixed(3)),
        Number(clamp(Number(raw.boardFrac[1]) || 0, -0.86, 0.86).toFixed(3)),
      ]
    : dirToBoardFrac(dir);

  let id = typeof raw?.id === 'string' && raw.id.trim()
    ? raw.id.trim().slice(0, 48)
    : `isl_${fallbackIdx}_${Math.random().toString(36).slice(2, 6)}`;
  if (usedIds) {
    let base = id;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${base}_${suffix++}`;
    }
    usedIds.add(id);
  }

  const rawName = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : `Island ${fallbackIdx + 1}`;
  const rawPier = Number(raw?.pierAngle);
  const pierAngle = Number.isFinite(rawPier)
    ? ((rawPier % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
    : ((fallbackIdx * 1.45) % (Math.PI * 2));
  const rawSeed = Number(raw?.seed);
  const seed = Number.isFinite(rawSeed) ? Math.max(0, Math.round(rawSeed)) : fallbackIdx;

  return {
    id,
    name: rawName.slice(0, 28),
    theme,
    color,
    dir,
    boardFrac,
    radius: Number(clamp(Number(raw?.radius) || 12, 6, 26).toFixed(1)),
    height: Number(clamp(Number(raw?.height) || 10, 6, 18).toFixed(1)),
    palms: Math.round(clamp(Number(raw?.palms ?? 5), 0, 12)),
    hasLighthouse: Boolean(raw?.hasLighthouse),
    pierAngle,
    seed,
    customCorals: normalizeCustomCorals(raw?.customCorals),
  };
}

export function serializeIsland(isl) {
  const d = normVec3(isl.dir);
  return {
    id: isl.id,
    name: isl.name,
    theme: isl.theme,
    color: isl.color,
    dir: [Number(d.x.toFixed(5)), Number(d.y.toFixed(5)), Number(d.z.toFixed(5))],
    boardFrac: [
      Number(clamp(isl.boardFrac?.[0] ?? 0, -0.86, 0.86).toFixed(3)),
      Number(clamp(isl.boardFrac?.[1] ?? 0, -0.86, 0.86).toFixed(3)),
    ],
    radius: Number(clamp(isl.radius ?? 12, 6, 26).toFixed(1)),
    height: Number(clamp(isl.height ?? 10, 6, 18).toFixed(1)),
    palms: Math.round(clamp(isl.palms ?? 5, 0, 12)),
    hasLighthouse: Boolean(isl.hasLighthouse),
    pierAngle: Number((((isl.pierAngle ?? 0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)),
    seed: Math.max(0, Math.round(isl.seed ?? 0)),
    customCorals: normalizeCustomCorals(isl.customCorals),
  };
}

export class IslandFieldManager {
  constructor({ mode = 'crazy', getActiveMode = () => 'crazy' } = {}) {
    this.mode = mode;
    this.getActiveMode = getActiveMode;
    this.storageKey = `broadside_islands_v1_${mode}`;
    this.savedSlotsKey = `broadside_islands_slots_v1_${mode}`;
    this.islands = getDefaultCrazyIslands();
    this.undoStack = [];
    this.redoStack = [];
    this.maxUndo = 40;
    this._nextSeed = this.islands.length;
    this._syncGlobalArray();
  }

  _syncGlobalArray() {
    CRAZY_ISLANDS.length = 0;
    CRAZY_ISLANDS.push(...this.islands);
    if (this.getActiveMode() === 'crazy') {
      setActiveIslandMode('crazy');
    }
  }

  _generateUniqueName() {
    const used = new Set(this.islands.map((i) => i.name.toLowerCase()));
    for (let attempt = 0; attempt < 60; attempt++) {
      const p = NAME_PREFIXES[Math.floor(Math.random() * NAME_PREFIXES.length)];
      const s = NAME_SUFFIXES[Math.floor(Math.random() * NAME_SUFFIXES.length)];
      const name = `${p} ${s}`;
      if (!used.has(name.toLowerCase())) return name;
    }
    return `Outpost ${this.islands.length + 1}`;
  }

  _snapshot() {
    return this.islands.map(serializeIsland);
  }

  pushUndoSnapshot() {
    this.undoStack.push(this._snapshot());
    if (this.undoStack.length > this.maxUndo) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.redoStack.push(this._snapshot());
    const snap = this.undoStack.pop();
    this._applyRawList(snap, false);
    this.saveToLocal();
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.undoStack.push(this._snapshot());
    const snap = this.redoStack.pop();
    this._applyRawList(snap, false);
    this.saveToLocal();
    return true;
  }

  _applyRawList(rawList, pushUndo = true) {
    if (!Array.isArray(rawList) || rawList.length < MIN_ISLANDS) return false;
    if (pushUndo) this.pushUndoSnapshot();
    const usedIds = new Set();
    const next = [];
    const cap = Math.min(MAX_ISLANDS, rawList.length);
    let maxSeed = 0;
    for (let i = 0; i < cap; i++) {
      const isl = normalizeIslandDef(rawList[i], i, usedIds);
      if (isl.seed > maxSeed) maxSeed = isl.seed;
      next.push(isl);
    }
    this.islands = next;
    this._nextSeed = maxSeed + 1;
    this._syncGlobalArray();
    return true;
  }

  getById(id) {
    return this.islands.find((i) => i.id === id) || null;
  }

  getIndexById(id) {
    return this.islands.findIndex((i) => i.id === id);
  }

  addIsland(opts = {}, { pushUndo = true } = {}) {
    if (this.islands.length >= MAX_ISLANDS) return null;
    if (pushUndo) this.pushUndoSnapshot();
    const usedIds = new Set(this.islands.map((i) => i.id));
    const idx = this.islands.length;
    const theme = opts.theme && ISLAND_THEMES[opts.theme] ? opts.theme : THEME_KEYS[idx % THEME_KEYS.length];
    const seed = this._nextSeed++;
    const dir = opts.dir ? normVec3(opts.dir) : this._sampleFarthestSphereDir();
    const boardFrac = Array.isArray(opts.boardFrac) ? opts.boardFrac : dirToBoardFrac(dir);
    const isl = normalizeIslandDef(
      {
        id: opts.id || `isl_${Date.now().toString(36)}_${seed}`,
        name: opts.name || this._generateUniqueName(),
        theme,
        color: opts.color || ISLAND_THEMES[theme].color,
        dir,
        boardFrac,
        radius: opts.radius ?? 12,
        height: opts.height ?? 10,
        palms: opts.palms ?? 5,
        hasLighthouse: Boolean(opts.hasLighthouse),
        pierAngle: opts.pierAngle ?? ((seed * 1.45) % (Math.PI * 2)),
        seed,
      },
      idx,
      usedIds
    );
    this.islands.push(isl);
    this._syncGlobalArray();
    this.saveToLocal();
    return isl;
  }

  duplicateIsland(id) {
    if (this.islands.length >= MAX_ISLANDS) return null;
    const src = this.getById(id);
    if (!src) return null;
    // Offset slightly on both sphere and board without overlapping
    const tmp = Math.abs(src.dir.y) < 0.85 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const tangent = new THREE.Vector3().crossVectors(src.dir, tmp).normalize();
    const sepRad = Math.max(0.28, (src.radius * 2 + 18) / Math.max(30, getPlanetRadius()));
    const newDir = src.dir.clone().multiplyScalar(Math.cos(sepRad)).addScaledVector(tangent, Math.sin(sepRad)).normalize();
    const fx = clamp((src.boardFrac?.[0] ?? 0) + 0.14, -0.84, 0.84);
    const fz = clamp((src.boardFrac?.[1] ?? 0) + 0.1, -0.84, 0.84);
    return this.addIsland({
      name: `${src.name.slice(0, 22)} II`,
      theme: src.theme,
      color: src.color,
      dir: newDir,
      boardFrac: [fx, fz],
      radius: src.radius,
      height: src.height,
      palms: src.palms,
      hasLighthouse: false,
      pierAngle: src.pierAngle + 0.8,
      customCorals: normalizeCustomCorals(src.customCorals),
    });
  }

  addCustomCoral(islandId, rawCoral, { pushUndo = false } = {}) {
    const isl = this.getById(islandId);
    if (!isl) return null;
    if (!Array.isArray(isl.customCorals)) isl.customCorals = [];
    if (isl.customCorals.length >= 140) return null;
    const item = normalizeCustomCoral(rawCoral, isl.customCorals.length);
    if (!item) return null;
    if (pushUndo) this.pushUndoSnapshot();
    isl.customCorals.push(item);
    return item;
  }

  removeCustomCoralsInRadius(islandId, localX, localZ, radius = 4.0, { pushUndo = false } = {}) {
    const isl = this.getById(islandId);
    if (!isl || !Array.isArray(isl.customCorals) || isl.customCorals.length === 0) return [];
    const r2 = Math.max(0.5, radius) * Math.max(0.5, radius);
    const removedIds = [];
    const kept = [];
    for (const c of isl.customCorals) {
      const dx = c.x - localX;
      const dz = c.z - localZ;
      if (dx * dx + dz * dz <= r2) removedIds.push(c.id);
      else kept.push(c);
    }
    if (removedIds.length === 0) return [];
    if (pushUndo) this.pushUndoSnapshot();
    isl.customCorals = kept;
    return removedIds;
  }

  clearCustomCorals(islandId) {
    const isl = this.getById(islandId);
    if (!isl || !Array.isArray(isl.customCorals) || isl.customCorals.length === 0) return 0;
    const count = isl.customCorals.length;
    this.pushUndoSnapshot();
    isl.customCorals = [];
    this.saveToLocal();
    return count;
  }

  deleteIsland(id) {
    if (this.islands.length <= MIN_ISLANDS) return false;
    const idx = this.getIndexById(id);
    if (idx < 0) return false;
    this.pushUndoSnapshot();
    this.islands.splice(idx, 1);
    this._syncGlobalArray();
    this.saveToLocal();
    return true;
  }

  /**
   * Fast in-place coordinate update during drag (does NOT rebuild meshes or push undo).
   */
  setIslandPose(id, { dir = null, boardFrac = null }) {
    const idx = this.getIndexById(id);
    if (idx < 0) return -1;
    const isl = this.islands[idx];
    if (dir) {
      isl.dir.copy(normVec3(dir));
    }
    if (Array.isArray(boardFrac) && boardFrac.length >= 2) {
      isl.boardFrac = [
        Number(clamp(boardFrac[0], -0.86, 0.86).toFixed(3)),
        Number(clamp(boardFrac[1], -0.86, 0.86).toFixed(3)),
      ];
    }
    return idx;
  }

  updateIslandProps(id, patch, { pushUndo = false } = {}) {
    const isl = this.getById(id);
    if (!isl) return false;
    if (pushUndo) this.pushUndoSnapshot();
    if (typeof patch.name === 'string') {
      const clean = patch.name.trim().slice(0, 28);
      if (clean) isl.name = clean;
    }
    if (patch.theme && ISLAND_THEMES[patch.theme]) {
      isl.theme = patch.theme;
    }
    if (typeof patch.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(patch.color)) {
      isl.color = patch.color;
    }
    if (typeof patch.radius === 'number' && Number.isFinite(patch.radius)) {
      isl.radius = Number(clamp(patch.radius, 6, 26).toFixed(1));
    }
    if (typeof patch.height === 'number' && Number.isFinite(patch.height)) {
      isl.height = Number(clamp(patch.height, 6, 18).toFixed(1));
    }
    if (typeof patch.palms === 'number' && Number.isFinite(patch.palms)) {
      isl.palms = Math.round(clamp(patch.palms, 0, 12));
    }
    if (typeof patch.hasLighthouse === 'boolean') {
      isl.hasLighthouse = patch.hasLighthouse;
    }
    if (typeof patch.pierAngle === 'number' && Number.isFinite(patch.pierAngle)) {
      isl.pierAngle = ((patch.pierAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    }
    this.saveToLocal();
    return true;
  }

  /**
   * Greedy farthest-point sampling on the unit sphere so existing islands NEVER move
   * and every new island lands in the largest open ocean gap.
   */
  _sampleFarthestSphereDir(candidates = 260) {
    if (this.islands.length === 0) return new THREE.Vector3(0, 1, 0);
    let bestDir = new THREE.Vector3(0, 1, 0);
    let bestMinAngle = -1;
    const sample = new THREE.Vector3();
    for (let c = 0; c < candidates; c++) {
      // Stratified Fibonacci + jitter for uniform ocean coverage
      const y = 1 - ((c + 0.5) / candidates) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const phi = c * 2.399963229728653 + this.islands.length * 0.71;
      sample.set(Math.cos(phi) * r, y, Math.sin(phi) * r).normalize();
      let minAngle = Infinity;
      for (const isl of this.islands) {
        const dp = clamp(sample.dot(isl.dir), -1, 1);
        const ang = Math.acos(dp);
        if (ang < minAngle) minAngle = ang;
      }
      if (minAngle > bestMinAngle) {
        bestMinAngle = minAngle;
        bestDir.copy(sample);
      }
    }
    return bestDir;
  }

  /**
   * Add `count` new islands in the largest open ocean gaps without moving any existing island.
   */
  addDistributedIslands(count = 4) {
    const room = MAX_ISLANDS - this.islands.length;
    const toAdd = Math.max(0, Math.min(room, Math.round(count)));
    if (toAdd <= 0) return [];
    this.pushUndoSnapshot();
    const added = [];
    for (let i = 0; i < toAdd; i++) {
      const dir = this._sampleFarthestSphereDir(280);
      const boardFrac = dirToBoardFrac(dir);
      const isl = this.addIsland(
        {
          dir,
          boardFrac,
          radius: 10.5 + (Math.random() * 4.0),
          height: 8.5 + (Math.random() * 3.5),
          palms: 4 + Math.floor(Math.random() * 5),
        },
        { pushUndo: false }
      );
      if (isl) added.push(isl);
    }
    return added;
  }

  /**
   * Compute pairwise overlaps & nearest neighbor metrics at the CURRENT worldScale.
   * Angular separation (deg) is strictly invariant under worldScale!
   */
  getPairwiseReport() {
    const ws = BASE_SHIP_STATS.worldScale || 1.0;
    const R = BASE_PLANET_RADIUS * ws;
    const half = getBoardHalfSize();
    const board = isBoardMode();
    const n = this.islands.length;
    const overlappingIds = new Set();
    const overlaps = [];
    const nearest = new Map();

    for (let i = 0; i < n; i++) {
      const a = this.islands[i];
      let bestDist = Infinity;
      let bestDeg = 180;
      let bestOther = null;
      let bestClearance = Infinity;

      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const b = this.islands[j];
        const dp = clamp(a.dir.dot(b.dir), -1, 1);
        const angRad = Math.acos(dp);
        const angDeg = angRad * (180 / Math.PI);
        const surfDist = board
          ? Math.hypot(((a.boardFrac?.[0] ?? 0) - (b.boardFrac?.[0] ?? 0)) * half, ((a.boardFrac?.[1] ?? 0) - (b.boardFrac?.[1] ?? 0)) * half)
          : angRad * R;
        const reqDist = (a.radius || 12) + (b.radius || 12) + ISLAND_OVERLAP_MARGIN;
        const clearance = surfDist - reqDist;

        if (surfDist < bestDist) {
          bestDist = surfDist;
          bestDeg = angDeg;
          bestOther = b;
          bestClearance = clearance;
        }
        if (j > i && clearance < 0) {
          overlappingIds.add(a.id);
          overlappingIds.add(b.id);
          overlaps.push({ a, b, surfDist, reqDist, angDeg });
        }
      }

      if (bestOther) {
        nearest.set(a.id, {
          other: bestOther,
          distMeters: bestDist,
          angleDeg: bestDeg,
          clearance: bestClearance,
          overlaps: bestClearance < 0,
        });
      }
    }

    return { overlappingIds, overlaps, nearest, worldScale: ws };
  }

  resetToDefaults({ syncServer = true } = {}) {
    this.pushUndoSnapshot();
    this.islands = getDefaultCrazyIslands();
    this._nextSeed = this.islands.length;
    this._syncGlobalArray();
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // ignore
    }
    if (syncServer) removeStorageFromServer(this.storageKey);
  }

  buildBundle(metaName = '') {
    return {
      version: 1,
      modeId: this.mode,
      name: metaName || undefined,
      savedAt: new Date().toISOString(),
      count: this.islands.length,
      meta: {
        worldScale: BASE_SHIP_STATS.worldScale || 1.0,
        topology: isBoardMode() ? 'board' : 'sphere',
      },
      islands: this._snapshot(),
    };
  }

  /**
   * Auto-save working draft to THIS browser's localStorage only (never silently overwrites disk).
   */
  saveToLocal() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(this.storageKey, JSON.stringify(this.buildBundle()));
    } catch {
      // ignore storage errors
    }
  }

  /**
   * Explicit save to both localStorage AND shared saved_settings.json on disk.
   */
  saveToStorage({ syncServer = true } = {}) {
    try {
      const serialized = JSON.stringify(this.buildBundle());
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, serialized);
      }
      if (syncServer) syncStorageToServer(this.storageKey, serialized);
      return true;
    } catch {
      return false;
    }
  }

  loadFromStorage() {
    try {
      if (typeof localStorage === 'undefined') return false;
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed?.islands;
      if (!Array.isArray(list) || list.length < MIN_ISLANDS) return false;
      return this._applyRawList(list, false);
    } catch {
      return false;
    }
  }

  _readSavedSlotsMap() {
    try {
      if (typeof localStorage === 'undefined') return {};
      const raw = localStorage.getItem(this.savedSlotsKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return parsed;
    } catch {
      return {};
    }
  }

  _writeSavedSlotsMap(map, { syncServer = true } = {}) {
    try {
      const serialized = JSON.stringify(map);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.savedSlotsKey, serialized);
      }
      if (syncServer) syncStorageToServer(this.savedSlotsKey, serialized);
      return true;
    } catch {
      return false;
    }
  }

  listSavedSlots() {
    const map = this._readSavedSlotsMap();
    return Object.entries(map)
      .filter(([, v]) => v && Array.isArray(v.islands) && v.islands.length >= MIN_ISLANDS)
      .map(([name, bundle]) => ({
        name,
        savedAt: bundle.savedAt || '',
        count: bundle.islands.length,
        worldScale: bundle.meta?.worldScale ?? null,
      }))
      .sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  }

  saveNamedSlot(name) {
    const clean = String(name || '').trim().slice(0, 40);
    if (!clean) return false;
    const bundle = this.buildBundle(clean);
    const map = this._readSavedSlotsMap();
    map[clean] = bundle;
    const ok = this._writeSavedSlotsMap(map, { syncServer: true });
    if (ok) this.saveToStorage({ syncServer: true });
    return ok;
  }

  loadNamedSlot(name) {
    const clean = String(name || '').trim();
    const map = this._readSavedSlotsMap();
    const bundle = map[clean];
    if (!bundle || !Array.isArray(bundle.islands)) return false;
    const ok = this._applyRawList(bundle.islands, true);
    if (ok) this.saveToStorage({ syncServer: true });
    return ok;
  }

  deleteNamedSlot(name) {
    const clean = String(name || '').trim();
    const map = this._readSavedSlotsMap();
    if (!(clean in map)) return false;
    delete map[clean];
    return this._writeSavedSlotsMap(map, { syncServer: true });
  }

  exportJSON() {
    return JSON.stringify(this.buildBundle(), null, 2);
  }

  importJSON(jsonText) {
    try {
      const parsed = JSON.parse(String(jsonText || ''));
      const list = Array.isArray(parsed) ? parsed : parsed?.islands;
      if (!Array.isArray(list) || list.length < MIN_ISLANDS) {
        return { ok: false, error: `Need at least ${MIN_ISLANDS} islands.` };
      }
      this._applyRawList(list, true);
      this.saveToStorage({ syncServer: true });
      return { ok: true, count: this.islands.length };
    } catch (err) {
      return { ok: false, error: err?.message || 'Invalid JSON' };
    }
  }
}
