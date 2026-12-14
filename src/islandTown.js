import * as THREE from 'three';
import { BASE_SHIP_STATS } from './config.js';
import { toonMat, addInkEdges, enableRealShadows } from './toon.js';

// Pastel Townscaper wall & roof palettes (pure JSON-like data, Unity ScriptableObject portable)
export const TOWN_PALETTES = [
  { wall: 0xf4e4c1, roof: 0xc45a43, trim: 0xd9c29c }, // Warm cream + terracotta
  { wall: 0xe9b897, roof: 0x4b7683, trim: 0xcfa07e }, // Peach plaster + slate blue
  { wall: 0xd8e2cf, roof: 0xb8523d, trim: 0xbac7b0 }, // Sage plaster + red tile
  { wall: 0xf0d28b, roof: 0x3f6573, trim: 0xd1b36b }, // Ochre + deep teal tile
  { wall: 0xcadbe2, roof: 0xc86b4a, trim: 0xaabec6 }, // Coastal blue + copper tile
];

// Interactive Building Hubs (click in 3D or via district bar)
export const BUILDING_HUBS = [
  {
    id: 'shipyard',
    name: 'Shipyard',
    icon: '⚓',
    category: 'Harbor Industry',
    desc: 'Constructs heavy broadside mounts and expands cargo rigging.',
    buildCost: 70,
    stepCost: 85,
    maxLv: 3,
    shipUpgrades: ['cannonCount', 'maxCargo'],
    isEcosystem: false,
  },
  {
    id: 'foundry',
    name: 'Ordnance Foundry',
    icon: '🔥',
    category: 'Harbor Industry',
    desc: 'Forges high-caliber shot, powder charges, and explosive shells.',
    buildCost: 60,
    stepCost: 75,
    maxLv: 3,
    shipUpgrades: ['damage', 'blastRadius', 'ballSpeed'],
    isEcosystem: false,
  },
  {
    id: 'sailmaker',
    name: 'Sailmaker Loft',
    icon: '⛵',
    category: 'Harbor Industry',
    desc: 'Weaves racing canvas, rigging blocks, and drift-shield hulls.',
    buildCost: 60,
    stepCost: 75,
    maxLv: 3,
    shipUpgrades: ['shipSpeed', 'fireRate', 'splashShield'],
    isEcosystem: false,
  },
  {
    id: 'defense',
    name: 'Citadel Watchtower',
    icon: '🗼',
    category: 'Harbor Defense',
    desc: 'Reinforces hull plating, spotter range, and emergency harbor supplies.',
    buildCost: 65,
    stepCost: 80,
    maxLv: 3,
    shipUpgrades: ['maxHp', 'cannonRange', 'repairInstant', 'boostInstant'],
    isEcosystem: false,
  },
  {
    id: 'eco_market',
    name: 'Harbor Market',
    icon: '🏪',
    category: 'Island Ecosystem',
    desc: 'Bustling waterfront stalls & trade plaza. Purely for island life & future ecosystem hooks (no ship stat impact).',
    buildCost: 50,
    stepCost: 65,
    maxLv: 3,
    shipUpgrades: [],
    isEcosystem: true,
  },
  {
    id: 'eco_garden',
    name: 'Coastal Garden',
    icon: '🌿',
    category: 'Island Ecosystem',
    desc: 'Terraced greenery, coastal blooms & lanterns. Purely for island life & future ecosystem hooks (no ship stat impact).',
    buildCost: 45,
    stepCost: 60,
    maxLv: 3,
    shipUpgrades: [],
    isEcosystem: true,
  },
];

export const BUILDING_HUB_MAP = Object.fromEntries(BUILDING_HUBS.map((h) => [h.id, h]));

// Terraced slots in island-local XZ space (origin = island center, y = deckY)
// Avoids lighthouse at (5.44, 3.74) and pier entrance around (0, +12..+17)
export const TOWN_SLOTS = [
  // ---- Starter Hamlet (always visible at Town Lv.0) ----
  { id: 'home_1',     district: 'town',       x: -4.8, z: -3.2, rot:  0.42, w: 2.3, d: 2.0, maxFloors: 3, palette: 0, starter: true },
  { id: 'home_2',     district: 'town',       x: -1.6, z: -5.4, rot:  0.18, w: 2.0, d: 1.9, maxFloors: 3, palette: 1, starter: true },

  // ---- Shipyard District ----
  { id: 'shipyard_1', district: 'shipyard',   x: -7.2, z:  4.5, rot: -0.55, w: 2.8, d: 2.2, maxFloors: 3, palette: 4, special: 'crane', primaryPlot: 'shipyard' },
  { id: 'shipyard_2', district: 'shipyard',   x: -5.2, z:  7.2, rot: -0.32, w: 2.4, d: 2.0, maxFloors: 3, palette: 0, special: 'drydock' },

  // ---- Foundry District ----
  { id: 'foundry_1',  district: 'foundry',    x:  4.2, z: -4.8, rot:  0.65, w: 2.6, d: 2.3, maxFloors: 3, palette: 2, special: 'chimney', primaryPlot: 'foundry' },
  { id: 'foundry_2',  district: 'foundry',    x:  7.4, z: -2.0, rot:  1.05, w: 2.2, d: 2.1, maxFloors: 3, palette: 3, special: 'chimney' },

  // ---- Sailmaker / Boathouse District ----
  { id: 'sail_1',     district: 'sailmaker',  x: -8.0, z:  0.4, rot: -1.15, w: 2.4, d: 2.0, maxFloors: 3, palette: 1, special: 'awning', primaryPlot: 'sailmaker' },
  { id: 'sail_2',     district: 'sailmaker',  x: -6.8, z: -6.2, rot:  0.80, w: 2.1, d: 2.0, maxFloors: 3, palette: 4 },

  // ---- Watchtower / Citadel District ----
  { id: 'tower_1',    district: 'defense',    x:  2.0, z: -8.2, rot:  0.10, w: 2.2, d: 2.2, maxFloors: 4, palette: 3, special: 'spire', primaryPlot: 'defense' },
  { id: 'tower_2',    district: 'defense',    x: -2.4, z: -8.6, rot: -0.22, w: 2.0, d: 2.0, maxFloors: 3, palette: 0 },

  // ---- Ecosystem Buildings (no ship stat impact) ----
  { id: 'eco_market', district: 'eco_market', x:  3.2, z:  6.6, rot: -0.45, w: 2.4, d: 2.0, maxFloors: 3, palette: 0, special: 'market', primaryPlot: 'eco_market' },
  { id: 'eco_garden', district: 'eco_garden', x: -1.8, z:  6.8, rot:  0.32, w: 2.3, d: 2.0, maxFloors: 3, palette: 2, special: 'garden', primaryPlot: 'eco_garden' },

  // ---- Townhouses & Terraced Skyline (grows automatically with deliveries + total upgrades) ----
  { id: 'town_3',     district: 'town',       x:  1.4, z: -2.2, rot:  0.35, w: 2.2, d: 1.9, maxFloors: 4, palette: 2 },
  { id: 'town_4',     district: 'town',       x: -2.2, z: -1.4, rot: -0.25, w: 2.1, d: 2.0, maxFloors: 4, palette: 3 },
  { id: 'town_5',     district: 'town',       x:  5.8, z: -6.6, rot:  0.88, w: 2.0, d: 1.8, maxFloors: 3, palette: 1 },
  { id: 'town_6',     district: 'town',       x: -4.2, z:  1.8, rot: -0.60, w: 2.2, d: 1.9, maxFloors: 3, palette: 0 },
  { id: 'town_7',     district: 'town',       x:  8.4, z:  1.8, rot:  1.35, w: 2.1, d: 1.8, maxFloors: 2, palette: 4 },
  { id: 'town_8',     district: 'town',       x: -0.6, z:  2.6, rot:  0.08, w: 2.3, d: 2.0, maxFloors: 4, palette: 1, special: 'clock' },
];

export const DISTRICT_RULES = {
  shipyard: ['cannonCount', 'maxCargo'],
  foundry: ['damage', 'blastRadius', 'ballSpeed'],
  sailmaker: ['shipSpeed', 'splashShield', 'fireRate'],
  defense: ['maxHp', 'cannonRange'],
};

const PLINTH_H = 0.55;
const STORY_H = 1.35;

function getStatBaseLevel(key) {
  if (key === 'cannonCount') {
    return Math.max(1, Math.round(BASE_SHIP_STATS.cannonCount || 2));
  }
  return 1;
}

function getBoughtLevels(permLevels, key) {
  const baseLv = getStatBaseLevel(key);
  const curLv = permLevels?.[key] ?? baseLv;
  return Math.max(0, Math.floor(curLv - baseLv));
}

function distributeFloors(slots, budget, preserveStarters = false) {
  const floors = new Map();
  for (const s of slots) {
    floors.set(s.id, preserveStarters && s.starter ? 1 : 0);
  }
  let remaining = Math.max(0, Math.floor(budget));

  for (const s of slots) {
    if (remaining <= 0) break;
    if (floors.get(s.id) === 0 && s.maxFloors >= 1) {
      floors.set(s.id, 1);
      remaining -= 1;
    }
  }

  let progressed = true;
  while (remaining > 0 && progressed) {
    progressed = false;
    for (const s of slots) {
      if (remaining <= 0) break;
      const cur = floors.get(s.id);
      if (cur < s.maxFloors) {
        floors.set(s.id, cur + 1);
        remaining -= 1;
        progressed = true;
      }
    }
  }

  return floors;
}

export class IslandTown {
  constructor(parentGroup, deckY) {
    this.root = new THREE.Group();
    this.root.position.y = deckY;
    parentGroup.add(this.root);

    this._slotState = new Map();
    this._popAnims = [];
    this._smokeEmitters = [];
    this._smokePuffs = [];
    this._popPuffs = [];
    this._interactiveMeshes = [];
    this._hoveredId = null;
    this._selectedId = null;

    this._initMaterials();
    this._initHighlightRings();

    // Initialize to the 2-cottage starter hamlet + unbuilt primary plots
    this.syncFromProgress({}, 0, false, {});
  }

  _initMaterials() {
    this._palMats = TOWN_PALETTES.map((p) => ({
      wall: toonMat(p.wall, { surface: 'stone' }),
      roof: toonMat(p.roof, { surface: 'stone' }),
      trim: toonMat(p.trim, { surface: 'wood' }),
    }));
    this._stonePlinthMat = toonMat(0x9a9488, { surface: 'stone' });
    this._plotPadMat = toonMat(0xb6ae9c, { surface: 'stone' });
    this._timberMat = toonMat(0x7c5434, { surface: 'wood' });
    this._darkTimberMat = toonMat(0x4f3522, { surface: 'wood' });
    this._brickMat = toonMat(0x524642, { surface: 'stone' });
    this._goldMat = toonMat(0xe8be54, { surface: 'metal' });
    this._ironMat = toonMat(0x363d42, { surface: 'metal' });
    this._awningBlueMat = toonMat(0x3a6f8f, { surface: 'cloth' });
    this._awningWhiteMat = toonMat(0xf4efe4, { surface: 'cloth' });
    this._awningTerracottaMat = toonMat(0xd96b43, { surface: 'cloth' });
    this._foliageMat = toonMat(0x5a9e66, { surface: 'cloth' });
    this._flowerMat = toonMat(0xf472b6, { surface: 'cloth' });
    this._windowMat = new THREE.MeshBasicMaterial({ color: 0xffdf8e });
    this._clockFaceMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    this._plotBeaconMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    this._smokeGeo = new THREE.IcosahedronGeometry(0.32, 0);
    this._popGeo = new THREE.IcosahedronGeometry(0.24, 0);
  }

  _initHighlightRings() {
    const ringGeo = new THREE.RingGeometry(1.75, 2.15, 28);
    ringGeo.rotateX(-Math.PI / 2);

    this._hoverRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this._hoverRing.position.y = 0.08;
    this._hoverRing.visible = false;
    this.root.add(this._hoverRing);

    this._selectRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this._selectRing.position.y = 0.1;
    this._selectRing.visible = false;
    this.root.add(this._selectRing);
  }

  computeTargetFloors(permLevels = {}, completedDeliveries = 0, buildingLevels = {}) {
    const result = new Map();
    let totalUpgrades = 0;
    let totalBuildingLevels = 0;

    for (const [district, statKeys] of Object.entries(DISTRICT_RULES)) {
      let districtBudget = Math.max(0, Math.floor(buildingLevels?.[district] || 0));
      totalBuildingLevels += districtBudget;
      for (const key of statKeys) {
        const bought = getBoughtLevels(permLevels, key);
        districtBudget += bought;
        totalUpgrades += bought;
      }
      const districtSlots = TOWN_SLOTS.filter((s) => s.district === district);
      const distMap = distributeFloors(districtSlots, districtBudget, false);
      for (const [id, fl] of distMap.entries()) {
        result.set(id, fl);
      }
    }

    for (const ecoId of ['eco_market', 'eco_garden']) {
      const lv = Math.max(0, Math.min(3, Math.floor(buildingLevels?.[ecoId] || 0)));
      totalBuildingLevels += lv;
      result.set(ecoId, lv);
    }

    const townBudget =
      Math.max(0, Math.floor(completedDeliveries)) +
      Math.floor((totalUpgrades + totalBuildingLevels) / 2);
    const townSlots = TOWN_SLOTS.filter((s) => s.district === 'town');
    const townMap = distributeFloors(townSlots, townBudget, true);
    for (const [id, fl] of townMap.entries()) {
      result.set(id, fl);
    }

    return result;
  }

  syncFromProgress(permLevels = {}, completedDeliveries = 0, animate = true, buildingLevels = {}) {
    const targets = this.computeTargetFloors(permLevels, completedDeliveries, buildingLevels);
    let anyChanged = false;
    let anyGrew = false;

    for (const slot of TOWN_SLOTS) {
      const nextFloors = targets.get(slot.id) || 0;
      const hasPlotPad = nextFloors === 0 && Boolean(slot.primaryPlot);
      const nextVisualKey = nextFloors > 0 ? nextFloors : hasPlotPad ? -1 : 0;

      const entry = this._slotState.get(slot.id) || { floors: 0, visualKey: 0, group: null };
      const prevFloors = entry.floors;

      if (nextVisualKey === entry.visualKey) continue;
      anyChanged = true;

      if (entry.group) {
        this.root.remove(entry.group);
        this._removeSmokeEmittersForSlot(slot.id);
        this._removePopAnimsForGroup(entry.group);
        entry.group = null;
      }

      if (nextFloors > 0) {
        const slotGroup = this._buildSlotMesh(slot, nextFloors);
        slotGroup.position.set(slot.x, 0, slot.z);
        slotGroup.rotation.y = slot.rot;
        this._tagInteractive(slotGroup, slot.district);
        enableRealShadows(slotGroup);
        this.root.add(slotGroup);
        entry.group = slotGroup;

        if (animate && nextFloors > prevFloors) {
          anyGrew = true;
          slotGroup.scale.set(1, 0.05, 1);
          this._popAnims.push({ group: slotGroup, age: 0, duration: 0.45 });
          this._spawnPopBurst(slot.x, PLINTH_H + (nextFloors - 1) * STORY_H * 0.5, slot.z, slot.w);
        }
      } else if (hasPlotPad) {
        const plotGroup = this._buildPlotPadMesh(slot);
        plotGroup.position.set(slot.x, 0, slot.z);
        plotGroup.rotation.y = slot.rot;
        this._tagInteractive(plotGroup, slot.primaryPlot);
        enableRealShadows(plotGroup);
        this.root.add(plotGroup);
        entry.group = plotGroup;
      }

      entry.floors = nextFloors;
      entry.visualKey = nextVisualKey;
      this._slotState.set(slot.id, entry);
    }

    if (anyChanged) {
      this._rebuildInteractiveCache();
      this._positionRing(this._hoverRing, this._hoveredId);
      this._positionRing(this._selectRing, this._selectedId);
    }

    return { anyChanged, anyGrew, tier: this.getTownTier() };
  }

  _tagInteractive(group, buildingId) {
    if (!BUILDING_HUB_MAP[buildingId]) return;
    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.userData.buildingId = buildingId;
      }
    });
  }

  _rebuildInteractiveCache() {
    this._interactiveMeshes = [];
    for (const slot of TOWN_SLOTS) {
      if (!BUILDING_HUB_MAP[slot.district]) continue;
      const entry = this._slotState.get(slot.id);
      if (!entry?.group) continue;
      entry.group.traverse((obj) => {
        if (obj.isMesh && obj.userData.buildingId) {
          this._interactiveMeshes.push(obj);
        }
      });
    }
  }

  getInteractiveMeshes() {
    return this._interactiveMeshes;
  }

  setHoveredBuilding(buildingId) {
    if (this._hoveredId === buildingId) return;
    this._hoveredId = buildingId || null;
    this._positionRing(this._hoverRing, this._hoveredId);
  }

  setSelectedBuilding(buildingId) {
    this._selectedId = buildingId || null;
    this._positionRing(this._selectRing, this._selectedId);
  }

  _positionRing(ring, buildingId) {
    if (!buildingId) {
      ring.visible = false;
      return;
    }
    const primarySlot = TOWN_SLOTS.find((s) => s.primaryPlot === buildingId);
    if (!primarySlot) {
      ring.visible = false;
      return;
    }
    ring.position.set(primarySlot.x, ring === this._selectRing ? 0.12 : 0.08, primarySlot.z);
    const scale = Math.max(primarySlot.w, primarySlot.d) * 0.48;
    ring.scale.setScalar(scale);
    ring.visible = true;
  }

  reset() {
    this._clearParticles();
    this._hoveredId = null;
    this._selectedId = null;
    this._hoverRing.visible = false;
    this._selectRing.visible = false;
    this.syncFromProgress({}, 0, false, {});
  }

  getTownTier() {
    let totalFloors = 0;
    for (const entry of this._slotState.values()) {
      totalFloors += entry.floors || 0;
    }
    if (totalFloors >= 24) return { tier: 4, totalFloors, label: 'Grand Citadel' };
    if (totalFloors >= 14) return { tier: 3, totalFloors, label: 'Industrial Port' };
    if (totalFloors >= 6) return { tier: 2, totalFloors, label: 'Port Town' };
    return { tier: 1, totalFloors, label: 'Hamlet' };
  }

  update(dt, time) {
    // Subtle pulse on selected / hovered rings
    if (this._selectRing.visible) {
      this._selectRing.material.opacity = 0.72 + Math.sin(time * 4.5) * 0.22;
    }

    // 1. Elastic Y pop-in animations
    for (let i = this._popAnims.length - 1; i >= 0; i--) {
      const anim = this._popAnims[i];
      anim.age += dt;
      const t = Math.min(1, anim.age / anim.duration);
      if (t >= 1) {
        anim.group.scale.set(1, 1, 1);
        this._popAnims.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        const overshoot = Math.sin(t * Math.PI) * 0.28 * (1 - t);
        const sy = Math.max(0.05, ease + overshoot);
        const sxz = 1 + Math.sin(t * Math.PI) * 0.08 * (1 - t);
        anim.group.scale.set(sxz, sy, sxz);
      }
    }

    // 2. Foundry chimney smoke emitters
    for (const em of this._smokeEmitters) {
      em.timer -= dt;
      if (em.timer <= 0) {
        em.timer = 0.52 + Math.random() * 0.28;
        const mat = new THREE.MeshBasicMaterial({
          color: 0xe8ecee,
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
        });
        const puff = new THREE.Mesh(this._smokeGeo, mat);
        puff.position.set(
          em.x + (Math.random() - 0.5) * 0.14,
          em.y,
          em.z + (Math.random() - 0.5) * 0.14
        );
        puff.scale.setScalar(0.55);
        this.root.add(puff);
        this._smokePuffs.push({
          mesh: puff,
          mat,
          age: 0,
          life: 1.9 + Math.random() * 0.5,
          vx: 0.38 + Math.random() * 0.22,
          vy: 1.35 + Math.random() * 0.35,
          vz: -0.18 + (Math.random() - 0.5) * 0.28,
          phase: time + Math.random() * 6.28,
        });
      }
    }

    // 3. Step smoke puffs
    for (let i = this._smokePuffs.length - 1; i >= 0; i--) {
      const p = this._smokePuffs[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        this.root.remove(p.mesh);
        p.mat.dispose();
        this._smokePuffs.splice(i, 1);
      } else {
        p.mesh.position.x += (p.vx + Math.sin(time * 2.2 + p.phase) * 0.18) * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(0.55 + t * 1.45);
        p.mat.opacity = 0.58 * (1 - t) * (1 - t);
      }
    }

    // 4. Step pop-in dust/sparkle puffs
    for (let i = this._popPuffs.length - 1; i >= 0; i--) {
      const p = this._popPuffs[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        this.root.remove(p.mesh);
        p.mat.dispose();
        this._popPuffs.splice(i, 1);
      } else {
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.vy -= 2.2 * dt;
        p.mesh.scale.setScalar(Math.max(0.05, (1 - t) * 1.1));
        p.mat.opacity = 0.78 * (1 - t);
      }
    }
  }

  _spawnPopBurst(x, y, z, width) {
    const count = 6;
    const rad = width * 0.55;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xfff2c6 : 0xf4e4c1,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._popGeo, mat);
      mesh.position.set(x + Math.cos(a) * rad * 0.4, y + 0.3, z + Math.sin(a) * rad * 0.4);
      this.root.add(mesh);
      this._popPuffs.push({
        mesh,
        mat,
        age: 0,
        life: 0.48 + Math.random() * 0.16,
        vx: Math.cos(a) * (1.5 + Math.random() * 0.8),
        vy: 1.6 + Math.random() * 0.9,
        vz: Math.sin(a) * (1.5 + Math.random() * 0.8),
      });
    }
  }

  _removeSmokeEmittersForSlot(slotId) {
    this._smokeEmitters = this._smokeEmitters.filter((e) => e.slotId !== slotId);
  }

  _removePopAnimsForGroup(group) {
    this._popAnims = this._popAnims.filter((a) => a.group !== group);
  }

  _clearParticles() {
    for (const p of this._smokePuffs) {
      this.root.remove(p.mesh);
      p.mat.dispose();
    }
    this._smokePuffs = [];
    for (const p of this._popPuffs) {
      this.root.remove(p.mesh);
      p.mat.dispose();
    }
    this._popPuffs = [];
  }

  _buildPlotPadMesh(slot) {
    const g = new THREE.Group();
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(slot.w * 1.04, 0.18, slot.d * 1.04),
      this._plotPadMat
    );
    pad.position.y = 0.09;
    addInkEdges(pad, 35);
    g.add(pad);

    // 4 wooden corner stakes
    const stakeGeo = new THREE.BoxGeometry(0.14, 0.52, 0.14);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const stake = new THREE.Mesh(stakeGeo, this._timberMat);
        stake.position.set(sx * (slot.w * 0.46), 0.26, sz * (slot.d * 0.46));
        g.add(stake);
      }
    }

    // Subtle glowing plot ring so unbuilt plots are clearly clickable
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 20),
      this._plotBeaconMat
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.2;
    g.add(ring);

    return g;
  }

  _buildSlotMesh(slot, floors) {
    const g = new THREE.Group();
    const pal = this._palMats[slot.palette % this._palMats.length];

    // 1. Stone Foundation Plinth
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(slot.w * 1.08, PLINTH_H, slot.d * 1.08),
      this._stonePlinthMat
    );
    plinth.position.y = PLINTH_H * 0.5;
    addInkEdges(plinth, 32);
    g.add(plinth);

    // 2. Stacked Plaster Stories
    let curY = PLINTH_H;
    let topW = slot.w;
    let topD = slot.d;

    for (let f = 0; f < floors; f++) {
      const taper = 1.0 - f * 0.04;
      const fw = slot.w * taper;
      const fd = slot.d * taper;
      topW = fw;
      topD = fd;

      const body = new THREE.Mesh(new THREE.BoxGeometry(fw, STORY_H, fd), pal.wall);
      body.position.y = curY + STORY_H * 0.5;
      addInkEdges(body, 32);
      g.add(body);

      const cornice = new THREE.Mesh(
        new THREE.BoxGeometry(fw * 1.05, 0.14, fd * 1.05),
        pal.trim
      );
      cornice.position.y = curY + STORY_H - 0.04;
      g.add(cornice);

      const winY = curY + STORY_H * 0.56;
      const winOffX = fw * 0.24;
      for (const side of [-1, 1]) {
        const zFace = side * (fd * 0.5 + 0.02);
        for (const sx of [-1, 1]) {
          if (f === 0 && side === 1 && sx === -1) continue;
          const win = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.05), this._windowMat);
          win.position.set(sx * winOffX, winY, zFace);
          g.add(win);
        }
      }

      if (f === 0) {
        const door = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, 0.72, 0.08),
          this._darkTimberMat
        );
        door.position.set(-winOffX, curY + 0.36, fd * 0.5 + 0.02);
        g.add(door);
      }

      curY += STORY_H;
    }

    // 3. Contextual Rooftop
    const isSpire = floors >= 3 || slot.special === 'spire';
    if (isSpire) {
      const spireH = 2.1;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.8, spireH, 4), pal.roof);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(topW, 1, topD);
      roof.position.y = curY + spireH * 0.5;
      addInkEdges(roof, 30);
      g.add(roof);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.75, 6), this._goldMat);
      pole.position.y = curY + spireH + 0.32;
      g.add(pole);
      const vane = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.04), this._goldMat);
      vane.position.set(0.14, curY + spireH + 0.56, 0);
      g.add(vane);
    } else {
      const roofH = 1.15;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.82, roofH, 4), pal.roof);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(topW, 1, topD);
      roof.position.y = curY + roofH * 0.5;
      addInkEdges(roof, 30);
      g.add(roof);

      if (slot.special !== 'chimney') {
        const chim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.32), this._brickMat);
        chim.position.set(topW * 0.22, curY + roofH * 0.62, -topD * 0.18);
        addInkEdges(chim, 35);
        g.add(chim);
      }
    }

    // 4. District Specials
    if (slot.special === 'crane') {
      const craneG = new THREE.Group();
      craneG.position.set(slot.w * 0.56, PLINTH_H, 0);
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 0.24), this._timberMat);
      mast.position.y = 1.6;
      addInkEdges(mast, 35);
      craneG.add(mast);

      const boom = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 0.18), this._timberMat);
      boom.position.set(0.85, 3.05, 0);
      boom.rotation.z = 0.28;
      addInkEdges(boom, 35);
      craneG.add(boom);

      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.35, 5), this._ironMat);
      rope.position.set(1.75, 2.65, 0);
      craneG.add(rope);

      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.55), this._darkTimberMat);
      crate.position.set(1.75, 1.85, 0);
      addInkEdges(crate, 35);
      craneG.add(crate);

      g.add(craneG);
    } else if (slot.special === 'drydock') {
      const dockG = new THREE.Group();
      dockG.position.set(-slot.w * 0.62, PLINTH_H * 0.5, 0.15);
      for (let i = -1; i <= 1; i++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 0.14), this._timberMat);
        rib.position.set(0, 0.15, i * 0.55);
        dockG.add(rib);
      }
      const hull = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 1.45), this._darkTimberMat);
      hull.position.set(0, 0.4, 0);
      addInkEdges(hull, 35);
      dockG.add(hull);
      g.add(dockG);
    } else if (slot.special === 'chimney') {
      const stackH = curY + 1.65;
      const sx = topW * 0.34;
      const sz = -topD * 0.28;
      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.34, stackH, 7),
        this._brickMat
      );
      stack.position.set(sx, stackH * 0.5, sz);
      addInkEdges(stack, 32);
      g.add(stack);

      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.28, 0.16, 7), this._ironMat);
      rim.position.set(sx, stackH + 0.04, sz);
      g.add(rim);

      const cosR = Math.cos(slot.rot);
      const sinR = Math.sin(slot.rot);
      const emitX = slot.x + sx * cosR + sz * sinR;
      const emitZ = slot.z - sx * sinR + sz * cosR;
      this._smokeEmitters.push({
        slotId: slot.id,
        x: emitX,
        y: stackH + 0.22,
        z: emitZ,
        timer: Math.random() * 0.4,
      });
    } else if (slot.special === 'awning') {
      const stripes = 5;
      const awningW = slot.w * 0.88;
      const stripeW = awningW / stripes;
      for (let i = 0; i < stripes; i++) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(stripeW, 0.07, 0.78),
          i % 2 === 0 ? this._awningBlueMat : this._awningWhiteMat
        );
        stripe.position.set(
          -awningW * 0.5 + stripeW * (i + 0.5),
          PLINTH_H + 1.02,
          slot.d * 0.5 + 0.34
        );
        stripe.rotation.x = 0.28;
        g.add(stripe);
      }
    } else if (slot.special === 'market') {
      // Colorful striped market canopy + stacked trade crates
      const stripes = 5;
      const awningW = slot.w * 0.96;
      const stripeW = awningW / stripes;
      for (let i = 0; i < stripes; i++) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(stripeW, 0.07, 0.85),
          i % 2 === 0 ? this._awningTerracottaMat : this._awningWhiteMat
        );
        stripe.position.set(
          -awningW * 0.5 + stripeW * (i + 0.5),
          PLINTH_H + 1.02,
          slot.d * 0.5 + 0.38
        );
        stripe.rotation.x = 0.26;
        g.add(stripe);
      }
      const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.42), this._timberMat);
      crate1.position.set(slot.w * 0.35, PLINTH_H + 0.19, slot.d * 0.5 + 0.32);
      addInkEdges(crate1, 35);
      g.add(crate1);
    } else if (slot.special === 'garden') {
      // Terraced planter boxes + coastal shrubs & blooms around the garden building
      const planter = new THREE.Mesh(
        new THREE.BoxGeometry(slot.w * 1.16, 0.28, 0.65),
        this._stonePlinthMat
      );
      planter.position.set(0, PLINTH_H * 0.5 + 0.14, slot.d * 0.5 + 0.36);
      addInkEdges(planter, 35);
      g.add(planter);

      for (const sx of [-0.65, 0, 0.65]) {
        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), this._foliageMat);
        bush.position.set(sx, PLINTH_H * 0.5 + 0.44, slot.d * 0.5 + 0.36);
        addInkEdges(bush, 35);
        g.add(bush);

        const bloom = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), this._flowerMat);
        bloom.position.set(sx + 0.06, PLINTH_H * 0.5 + 0.66, slot.d * 0.5 + 0.42);
        g.add(bloom);
      }
    } else if (slot.special === 'clock') {
      const clockY = curY - STORY_H * 0.48;
      const clockZ = topD * 0.5 + 0.04;
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 12), this._goldMat);
      bezel.rotation.x = Math.PI / 2;
      bezel.position.set(0, clockY, clockZ);
      g.add(bezel);

      const face = new THREE.Mesh(new THREE.CircleGeometry(0.3, 12), this._clockFaceMat);
      face.position.set(0, clockY, clockZ + 0.05);
      g.add(face);

      const hand1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.02), this._ironMat);
      hand1.position.set(0, clockY + 0.07, clockZ + 0.065);
      g.add(hand1);
      const hand2 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.04, 0.02), this._ironMat);
      hand2.position.set(0.06, clockY, clockZ + 0.065);
      g.add(hand2);
    }

    return g;
  }
}
