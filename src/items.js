import * as THREE from 'three';
import { BASE_SHIP_STATS, BOMBER_ITEM_LIST, ISLANDS, ITEM_LIST, ITEM_TYPES } from './config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  surfaceDistance,
  worldSurfaceDistance,
  randomSphereDir,
} from './planet.js';
import { sound } from './audio.js';
import { toonMat, addInkEdges } from './toon.js';
import {
  normalizeMonsterLootConfig,
  getMonsterJewelryRule,
  getEntityGemRate,
} from './modes/modeConfigs.js';

const BUOY_BASE_GEO = new THREE.SphereGeometry(1.05, 10, 8);
const BUOY_TOP_GEO = new THREE.ConeGeometry(0.78, 1.15, 8);
const SHELL_GEO = new THREE.DodecahedronGeometry(1.78, 0);
const SHELL_BAND_GEO = new THREE.TorusGeometry(1.42, 0.16, 6, 10);
SHELL_BAND_GEO.rotateX(Math.PI / 2);
const RING_GEO = new THREE.RingGeometry(1.65, 2.05, 24);
RING_GEO.rotateX(-Math.PI / 2);
const GEM_GEO = new THREE.OctahedronGeometry(1.12, 0);
const GEM_CORE_GEO = new THREE.OctahedronGeometry(0.58, 0);
const GEM_ORBIT_GEO = new THREE.TorusGeometry(1.52, 0.085, 6, 20);
const HINT_DOT_GEO = new THREE.CircleGeometry(0.55, 12);
HINT_DOT_GEO.rotateX(-Math.PI / 2);

// Shared static materials (eliminates per-gem/buoy material allocations & shader churn)
const GEM_MAT = new THREE.MeshStandardMaterial({
  color: 0x38f8ff,
  emissive: 0x06b6d4,
  emissiveIntensity: 1.25,
  roughness: 0.12,
  metalness: 0.35,
  transparent: true,
  opacity: 0.94,
});
const GEM_CORE_MAT = new THREE.MeshBasicMaterial({ color: 0xfff7cc, toneMapped: false });
const GEM_ORBIT_MAT = new THREE.MeshBasicMaterial({
  color: 0xf472b6,
  transparent: true,
  opacity: 0.85,
  toneMapped: false,
});
const BUOY_CREAM_MAT = toonMat(0xf5efe0);
const BUOY_SHELL_MAT = toonMat(0x5f6b6e, { surface: 'stone' });
const _buoyAccentMats = new Map();
function getBuoyAccentMat(def) {
  let m = _buoyAccentMats.get(def.id);
  if (!m) {
    m = toonMat(def.hex);
    _buoyAccentMats.set(def.id, m);
  }
  return m;
}

const ITEM_TOGGLE_KEY = {
  shipSpeed: 'enableItemShipSpeed',
  fireRate: 'enableItemFireRate',
  ballSpeed: 'enableItemBallSpeed',
  cannonCount: 'enableItemCannonCount',
  blastRadius: 'enableItemBlastRadius',
  cannonRange: 'enableItemCannonRange',
  repair: 'enableItemRepair',
  waveBomb: 'enableItemWaveBomb',
  bomberFire: 'enableItemBomberFire',
  bomberCount: 'enableItemBomberCount',
  timeBomb: 'enableItemTimeBomb',
};

function isItemEnabled(itemId) {
  const key = ITEM_TOGGLE_KEY[itemId];
  return !key || BASE_SHIP_STATS[key] !== false;
}

const UP_Y = new THREE.Vector3(0, 1, 0);
const spriteCache = new Map();

function getIconSpriteMaterial(itemDef) {
  if (spriteCache.has(itemDef.id)) return spriteCache.get(itemDef.id);

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 22, 40, 0.85)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = itemDef.color;
  ctx.stroke();

  ctx.font = 'bold 54px "Segoe UI Emoji", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(itemDef.symbol, 64, 68);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  spriteCache.set(itemDef.id, mat);
  return mat;
}

export class ItemManager {
  constructor(scene, onPlayerPickup) {
    this.scene = scene;
    this.onPlayerPickup = onPlayerPickup;
    this.items = [];
    this.spawnTimer = 1.5;
    this.maxAmbientItems = 14;
    this.bomberArenaMode = false;
    this.maxBomberItems = 2;
    this.bomberRespawnTimer = 4.5;
    this.findSafeSpawnPoint = null;
    this.monsterLootEnabled = false;
    this.disableAmbientUpgrades = false;
    this.monsterLootConfig = normalizeMonsterLootConfig(null);
    this.onPrizeSank = null;
    this._rolledMonsterPairs = new Set();
    this._rolledSpikePairs = new Set();
    this._rolledEelLeaps = new Set();
    this.gemPool = [];
    this.gemPoolCap = 28;
  }

  prewarmGems(count = 6) {
    const def = ITEM_TYPES.bonusPoints;
    if (!def) return;
    const needed = Math.max(0, Math.min(this.gemPoolCap, count) - this.gemPool.length);
    for (let i = 0; i < needed; i++) {
      const it = this.spawnAtPoint(UP_Y, 'bonusPoints', false, false);
      if (it) {
        const idx = this.items.indexOf(it);
        if (idx >= 0) this.items.splice(idx, 1);
        this._disposeItemResources(it);
      }
    }
  }

  setBomberArenaMode(enabled) {
    this.bomberArenaMode = Boolean(enabled);
  }

  setMonsterLootMode(cfg = null) {
    this.monsterLootConfig = normalizeMonsterLootConfig(cfg);
    this.monsterLootEnabled = this.monsterLootConfig.enabled;
    this.disableAmbientUpgrades = this.monsterLootConfig.disableAmbientUpgrades;
    this._rolledEelLeaps.clear();
  }

  countActivePowerUps() {
    let n = 0;
    for (const it of this.items) {
      if (it.sinking) continue;
      if (it.def.id !== 'bonusPoints') n++;
    }
    return n;
  }

  _disposeItemResources(it) {
    // Recycle pooled Sea Gems instead of destroying & reallocating meshes/materials!
    if (it.isPooledGem && this.gemPool.length < this.gemPoolCap) {
      it.mesh.visible = false;
      if (it.hintMesh) it.hintMesh.visible = false;
      if (it.tetherLine) {
        this.scene.remove(it.tetherLine);
        it.tetherGeo?.dispose();
        it.tetherMat?.dispose();
        it.tetherLine = null;
      }
      it.owner = null;
      it.pairA = null;
      it.pairB = null;
      it.wallA = null;
      it.wallB = null;
      it.isMonsterPrize = false;
      it.isMonsterPairGem = false;
      it.isSpikeWallGem = false;
      it.isEelLeapGem = false;
      it.leapGen = 0;
      it.immediateReveal = false;
      it.sinking = false;
      it.sinkAge = 0;
      it.leashInitialized = false;
      this.gemPool.push(it);
      return;
    }

    this.scene.remove(it.mesh);
    it.ring.material.dispose();
    if (it.extraMats) {
      for (const m of it.extraMats) m.dispose();
      it.extraMats = null;
    }
    if (it.hintMesh) {
      this.scene.remove(it.hintMesh);
      it.hintMesh.material.dispose();
      it.hintMesh = null;
    }
    if (it.tetherLine) {
      this.scene.remove(it.tetherLine);
      it.tetherGeo?.dispose();
      it.tetherMat?.dispose();
      it.tetherLine = null;
    }
  }

  _initProximityHint(item) {
    if (item.hintMesh) {
      item.hintMesh.material.color.setHex(item.def.id === 'bonusPoints' ? 0x67e8f9 : item.def.hex);
      item.hintMesh.visible = false;
      item.revealed = false;
      item.revealAnim = 0;
      return;
    }
    const hintMat = new THREE.MeshBasicMaterial({
      color: item.def.id === 'bonusPoints' ? 0x67e8f9 : item.def.hex,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const hintMesh = new THREE.Mesh(HINT_DOT_GEO, hintMat);
    hintMesh.visible = false;
    this.scene.add(hintMesh);
    item.hintMesh = hintMesh;
    item.revealed = false;
    item.revealAnim = 0;
  }

  syncSpikeWallGems(spikeWalls = []) {
    const validWalls = new Set(spikeWalls);
    const activePairs = [];
    for (let i = 0; i < spikeWalls.length; i++) {
      const wA = spikeWalls[i];
      for (let j = i + 1; j < spikeWalls.length; j++) {
        const wB = spikeWalls[j];
        const maxPairDist = ((wA.halfLength || 9) + (wB.halfLength || 9)) * 2.4 + 16;
        if (worldSurfaceDistance(wA.position, wB.position) <= maxPairDist) {
          activePairs.push([wA, wB]);
        }
      }
    }

    const hasPair = (wA, wB) =>
      activePairs.some(([a, b]) => (a === wA && b === wB) || (a === wB && b === wA));

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (
        it.isSpikeWallGem &&
        (!validWalls.has(it.wallA) || !validWalls.has(it.wallB) || !hasPair(it.wallA, it.wallB))
      ) {
        this._disposeItemResources(it);
        this.items.splice(i, 1);
      }
    }

    const pairChance = Math.max(0, Math.min(1, BASE_SHIP_STATS.monsterPairGemChance ?? 0.42));
    for (const [wA, wB] of activePairs) {
      const mA = Number(wA.spawnCluster?.stats?.gemMult ?? 1.0);
      const mB = Number(wB.spawnCluster?.stats?.gemMult ?? 1.0);
      const effMult = 0.5 * (mA + mB) * pairChance;
      if (effMult <= 0) continue;
      const exists = this.items.some(
        (it) =>
          it.isSpikeWallGem &&
          ((it.wallA === wA && it.wallB === wB) || (it.wallA === wB && it.wallB === wA))
      );
      if (!exists) {
        const keyA = wA.id || wA.mesh?.uuid || '';
        const keyB = wB.id || wB.mesh?.uuid || '';
        const pairKey = keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
        if (this._rolledSpikePairs.has(pairKey)) continue;
        this._rolledSpikePairs.add(pairKey);
        if (effMult < 1 && Math.random() > effMult) continue;
        this.attachSpikeTipPairGem(wA, wB);
      }
    }
  }

  /**
   * Spawn a proximity-revealed 3D Sea Gem between two nearby Spike Walls
   * whenever a tip of one wall swings close to a tip of the other wall!
   */
  attachSpikeTipPairGem(wallA, wallB) {
    if (!wallA || !wallB) return null;
    const initPt = isBoardMode()
      ? wallA.position.clone().lerp(wallB.position, 0.5)
      : wallA.up.clone().add(wallB.up).normalize();
    const item = this.spawnAtPoint(initPt, 'bonusPoints', false, false);
    if (!item) return null;

    item.mesh.scale.setScalar(0.01);
    item.owner = wallA;
    item.wallA = wallA;
    item.wallB = wallB;
    item.tetherMode = 'spikeTipPair';
    item.isMonsterPrize = true;
    item.isSpikeWallGem = true;
    item.respawnTimer = 0;
    item.sinking = false;
    item.sinkAge = 0;
    item.sinkDur = 0.4;
    item.sinkBaseScale = 1.3;
    item.ring.material.color.setHex(0x38f8ff);
    item.ring.material.opacity = 0.92;
    this._initProximityHint(item);
    this._syncTetheredPrize(item, 0, null);
    return item;
  }

  _getEntityGemMult(m) {
    return getEntityGemRate(m, this.monsterLootConfig);
  }

  /**
   * Backward-compatible alias for syncMonsterJewelry().
   */
  syncMonsterPairGems(monsters) {
    this.syncMonsterJewelry(monsters);
  }

  /**
   * Synchronize all monster-driven Sea Gems according to the active mode's
   * declarative `monsterLoot` config & per-monster jewelry rules:
   *  - Monster-pair gems between close monsters whose rule has `allowPair: true`
   *    (e.g., Bomb Fish, Octopus, Saw Shark — Electric Eel excluded by default).
   *  - Per-leap midpoint gems for monsters whose rule has `leapMidGem: true`
   *    (Electric Eel: spawns midway between launchPos and landPos on each leap).
   */
  syncMonsterJewelry(monsters) {
    if (!monsters || !this.monsterLootConfig?.enabled) return;
    const cfg = this.monsterLootConfig;

    // 1. Pair Sea Gems between close pair-eligible monsters
    if (cfg.pairGems) {
      const chance = Math.max(0, Math.min(1, BASE_SHIP_STATS.monsterPairGemChance ?? 0.42));
      const maxDist = Math.max(12, Number(BASE_SHIP_STATS.monsterPairGemDist ?? 38));
      const maxPairGems = Math.max(0, Math.round(BASE_SHIP_STATS.monsterPairGemMax ?? 8));

      const list = [];
      const addIfPairable = (m) => {
        if (!m || !m.alive) return;
        const rule = getMonsterJewelryRule(cfg, m);
        if (rule?.allowPair) list.push(m);
      };
      for (const bf of monsters.bombFish || []) {
        if (!bf.harborTarget) addIfPairable(bf);
      }
      for (const o of monsters.octopuses || []) addIfPairable(o);
      for (const e of monsters.electricEels || []) addIfPairable(e);
      for (const s of monsters.sawSharks || []) addIfPairable(s);

      // Track active monster uids to prune stale rolled keys cleanly
      const aliveIds = new Set();
      for (const m of list) {
        if (m._spawnUid != null) aliveIds.add(m._spawnUid);
      }
      if (this._rolledMonsterPairs.size > 250) {
        for (const k of Array.from(this._rolledMonsterPairs)) {
          const [a, b] = k.split('|').map(Number);
          if (!aliveIds.has(a) && !aliveIds.has(b)) {
            this._rolledMonsterPairs.delete(k);
          }
        }
      }

      // Cap simultaneous active pair gems so screen stays readable & performant
      let activePairGems = 0;
      for (const it of this.items) {
        if (it.isMonsterPairGem && !it.sinking) activePairGems += 1;
      }

      for (let i = 0; i < list.length && activePairGems < maxPairGems; i++) {
        const mA = list[i];
        const idA = mA._spawnUid ?? i;
        const multA = this._getEntityGemMult(mA);
        for (let j = i + 1; j < list.length && activePairGems < maxPairGems; j++) {
          const mB = list[j];
          const idB = mB._spawnUid ?? j;
          const pairKey = idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
          if (this._rolledMonsterPairs.has(pairKey)) continue;

          if (worldSurfaceDistance(mA.position, mB.position) > maxDist) continue;

          // Roll probability once for this close pair (averaged per-type & per-cluster multiplier!)
          this._rolledMonsterPairs.add(pairKey);
          const multB = this._getEntityGemMult(mB);
          const effChance = Math.max(0, Math.min(1, chance * 0.5 * (multA + multB)));
          if (effChance <= 0 || Math.random() > effChance) continue;

          if (this.attachMonsterPairGem(mA, mB, idA, idB)) {
            activePairGems += 1;
          }
        }
      }
    }

    // 2. Per-leap launch->landing midpoint Sea Gems (Electric Eel)
    const eels = monsters.electricEels || [];
    if (eels.length > 0) {
      if (this._rolledEelLeaps.size > 250) {
        const aliveEelIds = new Set();
        for (const e of eels) {
          if (e.alive && e._spawnUid != null) aliveEelIds.add(e._spawnUid);
        }
        for (const k of Array.from(this._rolledEelLeaps)) {
          const uid = Number(k.split('|')[0]);
          if (!aliveEelIds.has(uid)) this._rolledEelLeaps.delete(k);
        }
      }

      for (const eel of eels) {
        if (!eel.alive || !(eel._leapGen > 0)) continue;
        if (eel.state !== 'telegraph' && eel.state !== 'leap') continue;
        const rule = getMonsterJewelryRule(cfg, eel);
        if (!rule?.leapMidGem) continue;

        const leapKey = `${eel._spawnUid ?? 0}|${eel._leapGen}`;
        if (this._rolledEelLeaps.has(leapKey)) continue;
        this._rolledEelLeaps.add(leapKey);

        const effChance = Math.max(0, Math.min(1, this._getEntityGemMult(eel)));
        if (effChance <= 0 || (effChance < 1 && Math.random() > effChance)) continue;

        this.attachEelLeapGem(eel, rule);
      }
    }
  }

  /**
   * Spawn a Sea Gem at the midpoint between an Electric Eel's launch position
   * and its landing position for the duration of that leap (telegraph + leap).
   */
  attachEelLeapGem(eel, rule = null) {
    if (!eel) return null;
    const initPt = isBoardMode()
      ? eel.launchPos.clone().lerp(eel.landPos, 0.5)
      : eel.launchUp.clone().lerp(eel.landUp, 0.5).normalize();
    const item = this.spawnAtPoint(initPt, 'bonusPoints', false, false);
    if (!item) return null;

    const immediateReveal = rule?.immediateReveal !== false;
    item.mesh.scale.setScalar(0.01);
    item.owner = eel;
    item.tetherMode = 'eelMid';
    item.isMonsterPrize = true;
    item.isEelLeapGem = true;
    item.leapGen = eel._leapGen || 0;
    item.immediateReveal = immediateReveal;
    item.sinking = false;
    item.sinkAge = 0;
    item.sinkDur = 0.4;
    item.sinkBaseScale = 1.35;
    item.ring.material.color.setHex(0x67e8f9);
    item.ring.material.opacity = 0.94;
    item.tetherGeo = null;
    item.tetherMat = null;
    item.tetherLine = null;

    this._initProximityHint(item);
    if (immediateReveal) {
      item.revealed = true;
      item.revealAnim = 0;
    }
    this._syncTetheredPrize(item, 0, null);
    return item;
  }

  attachMonsterPairGem(mA, mB, idA = null, idB = null) {
    if (!mA || !mB) return null;
    const initPt = isBoardMode()
      ? mA.position.clone().lerp(mB.position, 0.5)
      : mA.up.clone().add(mB.up).normalize();
    const item = this.spawnAtPoint(initPt, 'bonusPoints', false, false);
    if (!item) return null;

    item.mesh.scale.setScalar(0.01);
    item.owner = mA;
    item.pairA = mA;
    item.pairB = mB;
    item.pairIdA = idA ?? mA._spawnUid;
    item.pairIdB = idB ?? mB._spawnUid;
    item.tetherMode = 'monsterPair';
    item.isMonsterPrize = true;
    item.isMonsterPairGem = true;
    item.sinking = false;
    item.sinkAge = 0;
    item.sinkDur = 0.45;
    item.sinkBaseScale = 1.35;
    item.revealed = true;
    item.revealAnim = 0;
    item.ring.material.color.setHex(0x67e8f9);
    item.ring.material.opacity = 0.94;

    // Tether line between monsters and pair gem disabled for a cleaner ocean silhouette
    item.tetherGeo = null;
    item.tetherMat = null;
    item.tetherLine = null;

    this._initProximityHint(item);
    this._syncTetheredPrize(item, 0, null);
    return item;
  }

  /**
   * Spawn a high-risk bonus prize tethered directly behind a monster / fish school
   * (or at the Electric Eel's launch->landing surface midpoint).
   * Hidden behind a faint shimmer until the player gets within `gemRevealRange`!
   * Only the player can snatch it alive; if the owner dies first, it sinks!
   */
  spawnMonsterPrize(owner, typeId = 'bonusPoints', tetherMode = 'back') {
    if (!owner) return null;
    const def = ITEM_TYPES[typeId] || ITEM_TYPES.bonusPoints;
    const initPt = isBoardMode()
      ? (owner.position || new THREE.Vector3()).clone()
      : (owner.up || UP_Y).clone();
    const item = this.spawnAtPoint(initPt, def.id, false, false);
    if (!item) return null;

    item.mesh.scale.setScalar(0.01);
    item.owner = owner;
    item.tetherMode = tetherMode; // 'back' | 'schoolBack' | 'eelMid' | 'spikeWall'
    item.isMonsterPrize = true;
    item.sinking = false;
    item.sinkAge = 0;
    item.sinkDur = 0.45;
    item.sinkBaseScale = def.id === 'bonusPoints' ? 1.32 : 1.25;

    // Bright glowing ring tint matching prize type (diamond aqua vs upgrade hue)
    item.ring.material.color.setHex(def.hex);
    item.ring.material.opacity = 0.92;

    // Tether line between monster and gem/prize disabled for a cleaner ocean silhouette
    item.tetherGeo = null;
    item.tetherMat = null;
    item.tetherLine = null;

    this._initProximityHint(item);
    this._syncTetheredPrize(item, 0, null);
    return item;
  }

  _applyPointLeash(it, followPos, followUp, followFwd, leashDist, anchorLift, anchorPos, board, R) {
    if (board) {
      const B = getBoardHalfSize() - 3.5;
      if (!it.leashInitialized) {
        it.leashInitialized = true;
        it.pos.set(
          Math.max(-B, Math.min(B, followPos.x - followFwd.x * leashDist)),
          0,
          Math.max(-B, Math.min(B, followPos.z - followFwd.z * leashDist))
        );
      } else {
        const dx = it.pos.x - followPos.x;
        const dz = it.pos.z - followPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > leashDist && dist > 1e-4) {
          it.pos.set(
            Math.max(-B, Math.min(B, followPos.x + (dx / dist) * leashDist)),
            0,
            Math.max(-B, Math.min(B, followPos.z + (dz / dist) * leashDist))
          );
        }
      }
      it.dir.copy(UP_Y);
      anchorPos.set(followPos.x, anchorLift, followPos.z);
      return;
    }

    if (!it.leashInitialized) {
      it.leashInitialized = true;
      const theta = leashDist / Math.max(1, R);
      const backDir = followFwd.clone().negate();
      it.dir
        .copy(followUp)
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(backDir, Math.sin(theta))
        .normalize();
    } else {
      const dist = worldSurfaceDistance(followPos, it.pos);
      if (dist > leashDist && dist > 1e-4) {
        const dirOut = it.dir.clone().addScaledVector(followUp, -it.dir.dot(followUp));
        if (dirOut.lengthSq() > 1e-6) {
          dirOut.normalize();
        } else {
          dirOut.copy(followFwd).negate();
        }
        const theta = leashDist / Math.max(1, R);
        it.dir
          .copy(followUp)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(dirOut, Math.sin(theta))
          .normalize();
      }
    }
    it.pos.copy(it.dir).multiplyScalar(R);
    anchorPos.copy(followPos).addScaledVector(followUp, anchorLift);
    it.mesh.quaternion.setFromUnitVectors(UP_Y, it.dir);
  }

  _syncTetheredPrize(it, time, player = null, dt = 0) {
    const owner = it.owner;
    if (it.isSpikeWallGem) {
      if (!owner) return false;
      if (it.respawnTimer > 0) {
        it.respawnTimer = Math.max(0, it.respawnTimer - dt);
        it.mesh.visible = false;
        if (it.hintMesh) it.hintMesh.visible = false;
        if (it.respawnTimer <= 0) {
          it.revealed = false;
          it.revealAnim = 0;
        }
        return true;
      }
    } else if (it.isMonsterPairGem) {
      const aAlive = Boolean(it.pairA && it.pairA.alive && it.pairA._spawnUid === it.pairIdA);
      const bAlive = Boolean(it.pairB && it.pairB.alive && it.pairB._spawnUid === it.pairIdB);
      if (!aAlive && !bAlive) return false;
    } else if (!owner || !owner.alive) {
      return false;
    }

    const board = isBoardMode();
    const R = getPlanetRadius();
    const anchorPos = new THREE.Vector3();
    let entityVisible = true;

    if (it.tetherMode === 'monsterPair') {
      const aAlive = Boolean(it.pairA && it.pairA.alive && it.pairA._spawnUid === it.pairIdA);
      const bAlive = Boolean(it.pairB && it.pairB.alive && it.pairB._spawnUid === it.pairIdB);
      if (!aAlive && !bAlive) return false;

      if (aAlive && bAlive) {
        if (board) {
          it.pos.set(
            (it.pairA.position.x + it.pairB.position.x) * 0.5,
            0,
            (it.pairA.position.z + it.pairB.position.z) * 0.5
          );
          it.dir.copy(UP_Y);
        } else {
          it.dir.copy(it.pairA.up).add(it.pairB.up).normalize();
          it.pos.copy(it.dir).multiplyScalar(R);
          it.mesh.quaternion.setFromUnitVectors(UP_Y, it.dir);
        }
      } else {
        // One monster disappeared: stay near the surviving monster until both disappear
        const surv = aAlive ? it.pairA : it.pairB;
        const fwd = surv.forward || new THREE.Vector3(0, 0, -1);
        this._applyPointLeash(it, surv.position, surv.up || UP_Y, fwd, 9.0, 0.9, anchorPos, board, R);
      }

      // Always visible while active between close monsters (generous reveal)
      it.revealed = true;
      it.mesh.visible = true;
      if (it.hintMesh) it.hintMesh.visible = false;
      it.revealAnim = Math.min(1, (it.revealAnim || 0) + dt * 3.4);
      const t = it.revealAnim;
      const spring = t >= 1 ? 1 : 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.26;
      const baseSc = it.sinkBaseScale || 1.35;
      it.mesh.scale.setScalar(Math.max(0.05, baseSc * spring));

      const bob = 0.65 + Math.sin(time * 3.4 + it.phase) * 0.24;
      if (board) {
        it.mesh.position.set(it.pos.x, bob, it.pos.z);
      } else {
        it.mesh.position.copy(it.dir).multiplyScalar(R + bob);
      }
      if (it.mesh.children[0]) it.mesh.children[0].rotation.y = time * 2.4 + it.phase;
      if (it.orbitRing) {
        it.orbitRing.rotation.z = time * 2.8 + it.phase;
        it.orbitRing.rotation.x = Math.PI * 0.35 + Math.sin(time * 1.9 + it.phase) * 0.18;
      }
      if (it.tetherLine) {
        it.tetherLine.visible = true;
        const attr = it.tetherGeo.attributes.position;
        const gLift = board
          ? new THREE.Vector3(it.pos.x, bob + 0.9, it.pos.z)
          : it.dir.clone().multiplyScalar(R + bob + 0.9);
        const pA = aAlive ? it.pairA.position : gLift;
        const pB = bAlive ? it.pairB.position : gLift;
        attr.setXYZ(0, pA.x, pA.y + (board ? 0.9 : 0), pA.z);
        attr.setXYZ(1, gLift.x, gLift.y, gLift.z);
        attr.setXYZ(2, pB.x, pB.y + (board ? 0.9 : 0), pB.z);
        attr.needsUpdate = true;
      }
      return true;
    } else if (it.tetherMode === 'spikeTipPair') {
      const wA = it.wallA;
      const wB = it.wallB;
      if (!wA || !wB) return false;
      const getAxis = (w) => {
        const ax = new THREE.Vector3(Math.cos(w.angle), 0, -Math.sin(w.angle));
        if (!board && w.refQuat) ax.applyQuaternion(w.refQuat).normalize();
        return ax;
      };
      const axA = getAxis(wA);
      const axB = getAxis(wB);
      const hA = wA.halfLength || 8;
      const hB = wB.halfLength || 8;

      let bestDist = Infinity;
      let bestMid = null;
      for (const sA of [-1, 1]) {
        const tipA = wA.position.clone().addScaledVector(axA, sA * hA);
        if (!board) tipA.normalize().multiplyScalar(R);
        for (const sB of [-1, 1]) {
          const tipB = wB.position.clone().addScaledVector(axB, sB * hB);
          if (!board) tipB.normalize().multiplyScalar(R);
          const d = worldSurfaceDistance(tipA, tipB);
          if (d < bestDist) {
            bestDist = d;
            bestMid = tipA.add(tipB).multiplyScalar(0.5);
          }
        }
      }

      if (bestMid) {
        if (board) {
          it.pos.set(bestMid.x, 0, bestMid.z);
          it.dir.copy(UP_Y);
        } else {
          it.dir.copy(bestMid).normalize();
          it.pos.copy(it.dir).multiplyScalar(R);
          it.mesh.quaternion.setFromUnitVectors(UP_Y, it.dir);
        }
      }

      const centerDist = worldSurfaceDistance(wA.position, wB.position);
      const tipThreshold = Math.max(15.0, (hA + hB) * 0.85);
      entityVisible = bestDist <= tipThreshold && bestDist < centerDist * 0.88;
      if (!entityVisible) {
        it.revealed = false;
        it.revealAnim = 0;
      }
    } else if (it.tetherMode === 'eelMid') {
      const activeLeap = owner.state === 'telegraph' || owner.state === 'leap';
      if (it.isEelLeapGem) {
        if (!activeLeap || owner._leapGen !== it.leapGen) {
          return false;
        }
      } else if (!activeLeap) {
        it.mesh.visible = false;
        if (it.hintMesh) it.hintMesh.visible = false;
        if (it.tetherLine) it.tetherLine.visible = false;
        return true;
      }
      if (board) {
        it.pos.set(
          (owner.launchPos.x + owner.landPos.x) * 0.5,
          0,
          (owner.launchPos.z + owner.landPos.z) * 0.5
        );
        it.dir.copy(UP_Y);
        anchorPos.set(it.pos.x, Math.max(2.5, (owner.peakHeight || 12) * 0.88), it.pos.z);
      } else {
        it.dir.copy(owner.launchUp).lerp(owner.landUp, 0.5).normalize();
        it.pos.copy(it.dir).multiplyScalar(R);
        anchorPos.copy(it.dir).multiplyScalar(R + Math.max(2.5, (owner.peakHeight || 12) * 0.88));
        it.mesh.quaternion.setFromUnitVectors(UP_Y, it.dir);
      }
    } else if (it.tetherMode === 'schoolBack') {
      const lead = owner.fish?.find((f) => f.alive);
      if (!lead) return false;
      if (lead.emerge && lead.emerge.state === 'bubbling') {
        entityVisible = false;
      }
      const fwd = lead.forward || owner.forward || new THREE.Vector3(0, 0, -1);
      this._applyPointLeash(it, lead.position, lead.up || UP_Y, fwd, 7.8, 0.7, anchorPos, board, R);
    } else {
      // 'back': Bomb Fish, Octopus, Saw Shark — point-leash tow constraint (doesn't whip on turns!)
      if (
        (owner.type === 'sawShark' && (owner.state === 'submerged' || owner.state === 'bubbling')) ||
        (owner.emerge && owner.emerge.state === 'bubbling')
      ) {
        entityVisible = false;
      }
      const fwd = owner.forward || new THREE.Vector3(0, 0, -1);
      const leashDist =
        owner.type === 'octopus'
          ? 15.6
          : owner.type === 'sawShark'
            ? 13.2
            : owner.isLarge
              ? 10.8
              : 7.95;
      const anchorLift = owner.type === 'octopus' ? 1.8 : 0.9;
      this._applyPointLeash(it, owner.position, owner.up || UP_Y, fwd, leashDist, anchorLift, anchorPos, board, R);
    }

    // Proximity reveal check (hysteresis +8m so revealed gems don't flicker at edge)
    const baseReveal = Math.max(10, BASE_SHIP_STATS.gemRevealRange ?? 30);
    const revealDist = it.tetherMode === 'spikeTipPair' ? Math.max(baseReveal * 1.75, 52) : baseReveal;
    const distToPlayer = player ? worldSurfaceDistance(player.position, it.pos) : Infinity;
    if (it.immediateReveal) {
      it.revealed = true;
    } else if (entityVisible && player) {
      if (!it.revealed && distToPlayer <= revealDist) {
        it.revealed = true;
        it.revealAnim = 0;
        sound.playGemReveal?.();
      } else if (it.revealed && distToPlayer > revealDist + 8) {
        it.revealed = false;
        it.revealAnim = 0;
      }
    }

    const showFull = entityVisible && it.revealed;
    it.mesh.visible = showFull;

    // Subtle glint hint on surface before full reveal (encourages curiosity & close approaches)
    if (it.hintMesh) {
      const showHint = entityVisible && !it.revealed && distToPlayer <= revealDist + 26;
      it.hintMesh.visible = showHint;
      if (showHint) {
        if (board) {
          it.hintMesh.position.set(it.pos.x, 0.25, it.pos.z);
        } else {
          it.hintMesh.position.copy(it.dir).multiplyScalar(R + 0.25);
          it.hintMesh.quaternion.setFromUnitVectors(UP_Y, it.dir);
        }
        const hPulse = 0.72 + Math.sin(time * 5.2 + it.phase) * 0.35;
        it.hintMesh.scale.setScalar(hPulse);
        it.hintMesh.material.opacity = 0.22 + (Math.sin(time * 6.5 + it.phase) * 0.5 + 0.5) * 0.28;
      }
    }

    if (showFull) {
      it.revealAnim = Math.min(1, (it.revealAnim || 0) + dt * 3.4);
      const t = it.revealAnim;
      // Snappy spring overshoot on pop-in!
      const spring = t >= 1 ? 1 : 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.26;
      const baseSc = it.sinkBaseScale || 1.25;
      it.mesh.scale.setScalar(Math.max(0.05, baseSc * spring));

      const bob = (it.def.id === 'bonusPoints' ? 0.65 : 0.0) + Math.sin(time * 3.4 + it.phase) * 0.24;
      if (board) {
        it.mesh.position.set(it.pos.x, bob, it.pos.z);
      } else {
        it.mesh.position.copy(it.dir).multiplyScalar(R + bob);
      }
      if (it.def.id === 'bonusPoints') {
        it.mesh.children[0].rotation.y = time * 2.4 + it.phase;
        if (it.orbitRing) {
          it.orbitRing.rotation.z = time * 2.8 + it.phase;
          it.orbitRing.rotation.x = Math.PI * 0.35 + Math.sin(time * 1.9 + it.phase) * 0.18;
        }
      } else {
        it.mesh.children[0].rotation.y = time * 1.4 + it.phase;
        it.mesh.children[1].rotation.y = time * 1.4 + it.phase;
      }
      it.ring.scale.setScalar(1.0 + Math.sin(time * 4.6 + it.phase) * 0.2);
    }

    if (it.tetherLine) {
      it.tetherLine.visible = showFull;
      if (showFull) {
        const attr = it.tetherGeo.attributes.position;
        attr.setXYZ(0, anchorPos.x, anchorPos.y, anchorPos.z);
        const bob = (it.def.id === 'bonusPoints' ? 0.65 : 0.0) + Math.sin(time * 3.4 + it.phase) * 0.24;
        const topLift = board
          ? new THREE.Vector3(it.pos.x, bob + 0.9, it.pos.z)
          : it.dir.clone().multiplyScalar(R + bob + 0.9);
        attr.setXYZ(1, topLift.x, topLift.y, topLift.z);
        attr.needsUpdate = true;
      }
    }
    return true;
  }

  sinkPrizesForOwner(owner, notify = false) {
    let sankAny = false;
    for (const it of this.items) {
      if (it.isMonsterPairGem) {
        const aAlive = Boolean(it.pairA && it.pairA.alive && it.pairA._spawnUid === it.pairIdA);
        const bAlive = Boolean(it.pairB && it.pairB.alive && it.pairB._spawnUid === it.pairIdB);
        if (aAlive || bAlive) continue;
      }
      if (it.owner === owner && !it.sinking) {
        it.sinking = true;
        it.sinkAge = 0;
        it.owner = null;
        if (it.tetherLine) {
          this.scene.remove(it.tetherLine);
          it.tetherGeo?.dispose();
          it.tetherMat?.dispose();
          it.tetherLine = null;
        }
        sankAny = true;
      }
    }
    if (sankAny && notify) {
      this.onPrizeSank?.();
    }
    return sankAny;
  }

  pickRandomType(allowRepair = true) {
    const basePool = this.bomberArenaMode ? BOMBER_ITEM_LIST : ITEM_LIST;
    const pool = basePool.filter(
      (t) => isItemEnabled(t.id) && (allowRepair || this.bomberArenaMode || t.id !== 'repair')
    );
    if (pool.length === 0) return null;
    const getWeight = (t) => {
      if (t.id === 'repair') return Math.max(0, BASE_SHIP_STATS.weightRepair ?? t.weight);
      if (t.id === 'waveBomb') return Math.max(0, BASE_SHIP_STATS.weightWaveBomb ?? t.weight);
      return t.weight;
    };
    const total = pool.reduce((sum, t) => sum + getWeight(t), 0);
    if (total <= 0) return pool[0];
    let r = Math.random() * total;
    for (const def of pool) {
      r -= getWeight(def);
      if (r <= 0) return def;
    }
    return pool[0];
  }

  removeByItemId(itemId) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.def.id === itemId) {
        this._disposeItemResources(it);
        this.items.splice(i, 1);
      }
    }
  }

  // Backward-compatible alias used by sphere callers
  spawnAtDir(dirOrPos, typeId = null, wrapped = false, flyToPlayer = false) {
    return this.spawnAtPoint(dirOrPos, typeId, wrapped, flyToPlayer);
  }

  spawnAtPoint(posOrDir, typeId = null, wrapped = false, flyToPlayer = false) {
    const board = isBoardMode();
    const def = typeId ? ITEM_TYPES[typeId] : this.pickRandomType(true);
    if (!def) return null;

    // Fast path: reuse a pooled Sea Gem with ZERO allocations!
    if (def.id === 'bonusPoints' && !wrapped && this.gemPool.length > 0) {
      const item = this.gemPool.pop();
      if (board) {
        const B = getBoardHalfSize() - 4;
        item.pos.set(
          Math.max(-B, Math.min(B, posOrDir.x)),
          0,
          Math.max(-B, Math.min(B, posOrDir.z))
        );
        item.dir.copy(UP_Y);
        item.mesh.position.copy(item.pos);
        item.mesh.quaternion.identity();
      } else {
        item.dir.copy(posOrDir).normalize();
        item.pos.copy(item.dir).multiplyScalar(getPlanetRadius());
        item.mesh.position.copy(item.pos);
        item.mesh.quaternion.setFromUnitVectors(UP_Y, item.dir);
      }
      item.startPos.copy(item.pos);
      item.startDir.copy(item.dir);
      item.ring.material.color.setHex(0xeaf7f4);
      item.ring.material.opacity = 0.72;
      item.sprite.visible = true;
      item.mesh.scale.setScalar(1.5);
      item.mesh.visible = true;
      if (item.hintMesh) item.hintMesh.visible = false;
      item.flyToPlayer = Boolean(flyToPlayer);
      item.flyDelay = 0.45;
      item.flyAge = 0;
      item.flyDuration = 0.69;
      item.age = 0;
      item.phase = Math.random() * Math.PI * 2;
      item.revealed = true;
      item.revealAnim = 0;
      item.isMonsterPrize = false;
      item.isMonsterPairGem = false;
      item.isSpikeWallGem = false;
      item.isEelLeapGem = false;
      item.leapGen = 0;
      item.immediateReveal = false;
      item.sinking = false;
      item.sinkAge = 0;
      item.leashInitialized = false;
      this.items.push(item);
      return item;
    }

    const group = new THREE.Group();

    let orbitRing = null;
    let extraMats = null;
    const isPooledGem = def.id === 'bonusPoints' && !wrapped;
    if (def.id === 'bonusPoints') {
      // Real 3D faceted Sea Gem / Diamond crystal with inner glow core + orbiting ring (shared mats!)
      const gem = new THREE.Mesh(GEM_GEO, GEM_MAT);
      gem.scale.set(0.9, 1.45, 0.9);
      gem.position.y = 1.45;
      addInkEdges(gem, 22);
      group.add(gem);

      const core = new THREE.Mesh(GEM_CORE_GEO, GEM_CORE_MAT);
      core.scale.set(0.68, 1.05, 0.68);
      core.position.y = 1.45;
      group.add(core);

      orbitRing = new THREE.Mesh(GEM_ORBIT_GEO, GEM_ORBIT_MAT);
      orbitRing.position.y = 1.45;
      orbitRing.rotation.x = Math.PI * 0.35;
      group.add(orbitRing);
    } else {
      const buoyBase = new THREE.Mesh(BUOY_BASE_GEO, BUOY_CREAM_MAT);
      buoyBase.scale.set(1.0, 0.72, 1.0);
      buoyBase.position.y = 0.35;
      buoyBase.castShadow = true;
      addInkEdges(buoyBase, 35);
      group.add(buoyBase);

      const buoyTop = new THREE.Mesh(BUOY_TOP_GEO, getBuoyAccentMat(def));
      buoyTop.position.y = 1.25;
      buoyTop.castShadow = true;
      addInkEdges(buoyTop, 30);
      group.add(buoyTop);
    }

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xeaf7f4,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(RING_GEO, ringMat);
    ring.position.y = 0.14;
    group.add(ring);

    const sprite = new THREE.Sprite(getIconSpriteMaterial(def));
    sprite.scale.set(2.4, 2.4, 1);
    sprite.position.set(0, 3.3, 0);
    sprite.visible = !wrapped;
    group.add(sprite);

    let shellGroup = null;
    if (wrapped) {
      shellGroup = new THREE.Group();
      const shell = new THREE.Mesh(SHELL_GEO, BUOY_SHELL_MAT);
      shell.scale.set(1.05, 0.92, 1.05);
      shell.position.y = 0.95;
      shell.castShadow = true;
      shell.receiveShadow = true;
      addInkEdges(shell, 26);
      shellGroup.add(shell);

      // Subtle glowing seam hint peeking from the armored shell
      const seamMat = new THREE.MeshBasicMaterial({
        color: def.hex,
        transparent: true,
        opacity: 0.78,
      });
      const seam = new THREE.Mesh(SHELL_BAND_GEO, seamMat);
      seam.position.y = 1.05;
      shellGroup.add(seam);
      extraMats = [seamMat];

      group.add(shellGroup);
    }

    let pos;
    let dir;
    if (board) {
      const B = getBoardHalfSize() - 4;
      pos = new THREE.Vector3(
        Math.max(-B, Math.min(B, posOrDir.x)),
        0,
        Math.max(-B, Math.min(B, posOrDir.z))
      );
      dir = UP_Y.clone();
      group.position.copy(pos);
    } else {
      dir = posOrDir.clone().normalize();
      pos = dir.clone().multiplyScalar(getPlanetRadius());
      group.position.copy(pos);
      group.quaternion.setFromUnitVectors(UP_Y, dir);
    }

    group.scale.setScalar(1.5);
    this.scene.add(group);
    const item = {
      def,
      isPooledGem,
      mesh: group,
      ring,
      sprite,
      shellGroup,
      orbitRing,
      extraMats,
      wrapped: Boolean(wrapped),
      shellRadius: wrapped ? 1.95 : 0,
      pos,
      dir,
      startPos: pos.clone(),
      startDir: dir.clone(),
      flyToPlayer: Boolean(flyToPlayer && !wrapped),
      flyDelay: 0.45,
      flyAge: 0,
      flyDuration: 0.69,
      age: 0,
      phase: Math.random() * Math.PI * 2,
    };
    this.items.push(item);
    return item;
  }

  /**
   * Crack open a protected shell when hit by a cannon/bomb explosion,
   * revealing the blast-proof upgrade buoy inside.
   */
  crackShell(it) {
    if (!it || !it.wrapped) return false;
    it.wrapped = false;
    it.shellRadius = 0;
    it.age = 0;
    if (it.shellGroup) {
      it.mesh.remove(it.shellGroup);
      it.shellGroup = null;
    }
    if (it.sprite) {
      it.sprite.visible = true;
    }
    sound.playHit();
    return true;
  }

  _pickBomberItemId(ships = []) {
    const player = ships.find((s) => s.isPlayer);
    const hasTimeBomb = Boolean(player && player.hasTimeBomb);
    const timeBombOnBoard = this.items.some((it) => it.def.id === 'timeBomb');
    if (isItemEnabled('timeBomb') && !hasTimeBomb && !timeBombOnBoard && Math.random() < 0.45) {
      return 'timeBomb';
    }
    const canFire = isItemEnabled('bomberFire');
    const canCount = isItemEnabled('bomberCount');
    if (canFire && canCount) return Math.random() < 0.55 ? 'bomberFire' : 'bomberCount';
    if (canFire) return 'bomberFire';
    if (canCount) return 'bomberCount';
    if (isItemEnabled('timeBomb')) return 'timeBomb';
    return null;
  }

  _spawnOneNeutralShell(playerPos, itemId) {
    if (!this.findSafeSpawnPoint || !itemId) return null;
    let pt = null;
    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = this.findSafeSpawnPoint(playerPos, 15, 50);
      const tooCloseToItem = this.items.some(
        (existing) => worldSurfaceDistance(existing.pos, candidate) < 12.0
      );
      if (!tooCloseToItem) {
        pt = candidate;
        break;
      }
    }
    if (!pt) pt = this.findSafeSpawnPoint(playerPos, 15, 50);
    return this.spawnAtPoint(pt, itemId, true);
  }

  /**
   * Populate Bomber Sea with 2 neutral shelled items on the board (no free initial open items!).
   */
  spawnNeutralShelledItems(findSafeSpawnPoint, playerPos) {
    this.bomberArenaMode = true;
    this.findSafeSpawnPoint = findSafeSpawnPoint;
    this.bomberRespawnTimer = 4.5;

    const initialPool = ['bomberFire', Math.random() < 0.5 ? 'bomberCount' : 'timeBomb'];
    for (const itemId of initialPool) {
      this._spawnOneNeutralShell(playerPos, itemId);
    }
  }

  spawnAmbient() {
    if (this.bomberArenaMode || this.disableAmbientUpgrades) return;

    if (isBoardMode()) {
      const B = getBoardHalfSize() - 7;
      for (let attempt = 0; attempt < 25; attempt++) {
        const x = (Math.random() * 2 - 1) * B;
        const z = (Math.random() * 2 - 1) * B;
        if (Math.hypot(x - (-B + 3), z - (-B + 3)) < 18) continue;
        this.spawnAtPoint(new THREE.Vector3(x, 0, z));
        return;
      }
      return;
    }

    const R = getPlanetRadius();
    const dir = new THREE.Vector3();
    for (let attempt = 0; attempt < 30; attempt++) {
      randomSphereDir(dir);
      let clear = true;
      for (const isl of ISLANDS) {
        if (surfaceDistance(dir, isl.dir, R) < isl.radius + 7) {
          clear = false;
          break;
        }
      }
      if (clear) {
        this.spawnAtPoint(dir);
        return;
      }
    }
  }

  update(dt, time, ships) {
    const R = getPlanetRadius();
    const board = isBoardMode();

    const interval = Math.max(0.5, BASE_SHIP_STATS.itemSpawnInterval || 4.5);
    const maxAmbient = Math.max(0, Math.round(BASE_SHIP_STATS.maxAmbientItems ?? this.maxAmbientItems));
    if (!this.bomberArenaMode) {
      if (!this.disableAmbientUpgrades) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = interval;
          if (this.items.length < maxAmbient) {
            this.spawnAmbient();
          }
        }
      }
    } else if (this.items.length < this.maxBomberItems && this.findSafeSpawnPoint) {
      this.bomberRespawnTimer -= dt;
      if (this.bomberRespawnTimer <= 0) {
        this.bomberRespawnTimer = interval;
        const player = ships.find((s) => s.isPlayer);
        const itemId = this._pickBomberItemId(ships);
        this._spawnOneNeutralShell(player ? player.position : null, itemId);
      }
    }

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;

      // Sinking animation when carrying monster dies before player grabs it
      if (it.sinking) {
        it.sinkAge += dt;
        const st = Math.min(1, it.sinkAge / Math.max(0.05, it.sinkDur));
        const depth = -2.8 * st * st;
        if (board) {
          it.mesh.position.set(it.pos.x, depth, it.pos.z);
        } else {
          it.mesh.position.copy(it.dir).multiplyScalar(R + depth);
        }
        it.mesh.rotation.y += dt * 7.5;
        it.mesh.scale.setScalar(Math.max(0.01, (it.sinkBaseScale || 1.25) * (1 - st)));
        it.ring.material.opacity = Math.max(0, 0.9 * (1 - st));
        if (st >= 1) {
          this._disposeItemResources(it);
          this.items.splice(i, 1);
        }
        continue;
      }

      // Tethered monster prize (back/tail, Eel midpoint, or Spike Wall sweep)
      if (it.isMonsterPrize) {
        const player = ships.find((s) => s.isPlayer && s.alive) || null;
        const alive = this._syncTetheredPrize(it, time, player, dt);
        if (!alive) {
          it.sinking = true;
          it.sinkAge = 0;
          it.owner = null;
          if (it.hintMesh) it.hintMesh.visible = false;
          if (it.tetherLine) {
            this.scene.remove(it.tetherLine);
            it.tetherGeo?.dispose();
            it.tetherMat?.dispose();
            it.tetherLine = null;
          }
          continue;
        }
        if (!it.isSpikeWallGem || it.respawnTimer <= 0) {
          if (player && player.magnetTimer > 0 && !(player.invulnTimer > 0)) {
            const dMag = worldSurfaceDistance(player.position, it.pos);
            if (dMag <= 38) {
              it.revealed = true;
              it.mesh.visible = true;
              if (dMag > 0.4) {
                const pull = Math.min(dMag, 32 * dt);
                if (board) {
                  it.pos.x += ((player.position.x - it.pos.x) / dMag) * pull;
                  it.pos.z += ((player.position.z - it.pos.z) / dMag) * pull;
                  it.mesh.position.set(it.pos.x, 1.4, it.pos.z);
                } else {
                  it.dir.lerp(player.up, Math.min(1, pull / Math.max(1, dMag))).normalize();
                  it.pos.copy(it.dir).multiplyScalar(R);
                  it.mesh.position.copy(it.dir).multiplyScalar(R + 1.4);
                }
              }
            }
          }
          if (it.mesh.visible && player && !(player.invulnTimer > 0) && worldSurfaceDistance(player.position, it.pos) <= player.radius + (player.magnetTimer > 0 ? 4.0 : 3.2)) {
            const applied = player.applyUpgrade(it.def.id);
            if (it.def.id !== 'bonusPoints') player.addBoostGauge(0.25);
            sound.playPickup();
            this.onPlayerPickup?.(it.def, applied, {
              isMonsterPrize: true,
              isSpikeWallGem: Boolean(it.isSpikeWallGem),
            });
            if (it.isSpikeWallGem) {
              it.respawnTimer = 5.0;
              it.revealed = false;
              it.revealAnim = 0;
              it.mesh.visible = false;
              if (it.hintMesh) it.hintMesh.visible = false;
            } else {
              this._disposeItemResources(it);
              this.items.splice(i, 1);
            }
          }
        }
        continue;
      }

      if (it.flyToPlayer) {
        const player = ships.find((s) => s.isPlayer && s.alive);
        if (player) {
          if (it.flyDelay > 0) {
            it.flyDelay -= dt;
            const bob = Math.sin(time * 2.6 + it.phase) * 0.24;
            if (board) {
              it.mesh.position.set(it.pos.x, bob, it.pos.z);
            } else {
              it.mesh.position.copy(it.dir).multiplyScalar(R + bob);
            }
            it.mesh.children[0].rotation.y = time * 1.4 + it.phase;
            continue;
          }
          it.flyAge += dt;
          const t = Math.min(1, it.flyAge / it.flyDuration);
          const ease = 1 - Math.pow(1 - t, 2.2);
          const arcH = Math.sin(t * Math.PI) * 4.5;
          if (board) {
            it.pos.x = it.startPos.x + (player.position.x - it.startPos.x) * ease;
            it.pos.z = it.startPos.z + (player.position.z - it.startPos.z) * ease;
            it.mesh.position.set(it.pos.x, arcH, it.pos.z);
          } else {
            it.dir.copy(it.startDir).lerp(player.up, ease).normalize();
            it.pos.copy(it.dir).multiplyScalar(R);
            it.mesh.position.copy(it.dir).multiplyScalar(R + arcH);
            it.mesh.quaternion.setFromUnitVectors(UP_Y, it.dir);
          }
          it.mesh.children[0].rotation.y = time * 3.6 + it.phase;
          it.mesh.scale.setScalar(1.5 * (1.0 - t * 0.3));

          if (t >= 1) {
            if (player.invulnTimer > 0) {
              it.flyToPlayer = false;
              it.mesh.scale.setScalar(1.0);
              continue;
            }
            const applied = player.applyUpgrade(it.def.id);
            sound.playPickup();
            this.onPlayerPickup?.(it.def, applied);
            this.scene.remove(it.mesh);
            it.ring.material.dispose();
            this.items.splice(i, 1);
          }
          continue;
        } else {
          it.flyToPlayer = false;
        }
      }

      const bob = it.wrapped ? Math.sin(time * 1.4 + it.phase) * 0.06 : Math.sin(time * 2.6 + it.phase) * 0.24;
      if (board) {
        it.mesh.position.set(it.pos.x, bob, it.pos.z);
      } else {
        it.pos.copy(it.dir).multiplyScalar(R);
        it.mesh.position.copy(it.dir).multiplyScalar(R + bob);
      }
      it.mesh.children[0].rotation.y = time * 0.9 + it.phase;
      it.mesh.children[1].rotation.y = time * 0.9 + it.phase;
      const pulse = 1 + Math.sin(time * 3.8 + it.phase) * 0.16;
      it.ring.scale.setScalar(pulse);

      let collected = false;
      if (!it.wrapped) {
        const magPlayer = ships.find((s) => s.isPlayer && s.alive && s.magnetTimer > 0 && !(s.invulnTimer > 0));
        if (magPlayer) {
          const dMag = worldSurfaceDistance(magPlayer.position, it.pos);
          if (dMag > 0.4 && dMag <= 34) {
            const pull = Math.min(dMag, 28 * dt);
            if (board) {
              it.pos.x += ((magPlayer.position.x - it.pos.x) / dMag) * pull;
              it.pos.z += ((magPlayer.position.z - it.pos.z) / dMag) * pull;
            } else {
              it.dir.lerp(magPlayer.up, Math.min(1, pull / Math.max(1, dMag))).normalize();
              it.pos.copy(it.dir).multiplyScalar(R);
            }
          }
        }
        for (const ship of ships) {
          if (!ship.alive || (ship.isPlayer && ship.invulnTimer > 0)) continue;
          if (worldSurfaceDistance(ship.position, it.pos) <= ship.radius + 2.65) {
            const applied = ship.applyUpgrade(it.def.id);
            if (ship.isPlayer) {
              sound.playPickup();
              this.onPlayerPickup?.(it.def, applied);
            }
            collected = true;
            break;
          }
        }
      }

      const expired = !it.wrapped && !this.bomberArenaMode && it.age > 85;
      if (collected || expired) {
        if (collected && this.bomberArenaMode && this.items.length >= this.maxBomberItems) {
          this.bomberRespawnTimer = 4.0 + Math.random() * 2.0;
        }
        this.scene.remove(it.mesh);
        it.ring.material.dispose();
        this.items.splice(i, 1);
      }
    }
  }

  clear() {
    for (const it of this.items) {
      this._disposeItemResources(it);
    }
    this.items = [];
    this.spawnTimer = 1.5;
    this.bomberArenaMode = false;
    this.bomberRespawnTimer = 4.5;
    this.findSafeSpawnPoint = null;
    this.monsterLootEnabled = false;
    this.disableAmbientUpgrades = false;
    this.monsterLootConfig = normalizeMonsterLootConfig(null);
    this._rolledMonsterPairs.clear();
    this._rolledSpikePairs.clear();
    this._rolledEelLeaps.clear();
  }
}
