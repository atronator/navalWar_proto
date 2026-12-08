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

const BUOY_BASE_GEO = new THREE.SphereGeometry(1.05, 10, 8);
const BUOY_TOP_GEO = new THREE.ConeGeometry(0.78, 1.15, 8);
const SHELL_GEO = new THREE.DodecahedronGeometry(1.78, 0);
const SHELL_BAND_GEO = new THREE.TorusGeometry(1.42, 0.16, 6, 10);
SHELL_BAND_GEO.rotateX(Math.PI / 2);
const RING_GEO = new THREE.RingGeometry(1.65, 2.05, 24);
RING_GEO.rotateX(-Math.PI / 2);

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
  }

  setBomberArenaMode(enabled) {
    this.bomberArenaMode = Boolean(enabled);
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
        this.scene.remove(it.mesh);
        it.ring.material.dispose();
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
    const group = new THREE.Group();

    const creamMat = toonMat(0xf5efe0);
    const accentMat = toonMat(def.hex);

    const buoyBase = new THREE.Mesh(BUOY_BASE_GEO, creamMat);
    buoyBase.scale.set(1.0, 0.72, 1.0);
    buoyBase.position.y = 0.35;
    buoyBase.castShadow = true;
    addInkEdges(buoyBase, 35);
    group.add(buoyBase);

    const buoyTop = new THREE.Mesh(BUOY_TOP_GEO, accentMat);
    buoyTop.position.y = 1.25;
    buoyTop.castShadow = true;
    addInkEdges(buoyTop, 30);
    group.add(buoyTop);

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
      const shellMat = toonMat(0x5f6b6e, 'stone');
      const shell = new THREE.Mesh(SHELL_GEO, shellMat);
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
      mesh: group,
      ring,
      sprite,
      shellGroup,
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
    if (this.bomberArenaMode) return;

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
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = interval;
        if (this.items.length < maxAmbient) {
          this.spawnAmbient();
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
        for (const ship of ships) {
          if (!ship.alive) continue;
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
      this.scene.remove(it.mesh);
      it.ring.material.dispose();
    }
    this.items = [];
    this.spawnTimer = 1.5;
    this.bomberArenaMode = false;
    this.bomberRespawnTimer = 4.5;
    this.findSafeSpawnPoint = null;
  }
}
