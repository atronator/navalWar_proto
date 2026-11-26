import * as THREE from 'three';
import { ARENA_RADIUS, ISLANDS, ITEM_LIST, ITEM_TYPES } from './config.js';
import { sound } from './audio.js';
import { toonMat, addInkEdges } from './toon.js';

const BUOY_BASE_GEO = new THREE.SphereGeometry(1.05, 10, 8);
const BUOY_TOP_GEO = new THREE.ConeGeometry(0.78, 1.15, 8);
const RING_GEO = new THREE.RingGeometry(1.65, 2.05, 24);
RING_GEO.rotateX(-Math.PI / 2);

const spriteCache = new Map();

function getIconSpriteMaterial(itemDef) {
  if (spriteCache.has(itemDef.id)) return spriteCache.get(itemDef.id);

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Glowing badge circle
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 22, 40, 0.85)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = itemDef.color;
  ctx.stroke();

  // Icon symbol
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
    this.maxAmbientItems = 12;
  }

  pickRandomType(allowRepair = true) {
    const pool = allowRepair ? ITEM_LIST : ITEM_LIST.filter((t) => t.id !== 'repair');
    const total = pool.reduce((sum, t) => sum + t.weight, 0);
    let r = Math.random() * total;
    for (const def of pool) {
      r -= def.weight;
      if (r <= 0) return def;
    }
    return pool[0];
  }

  spawnAt(x, z, typeId = null) {
    const def = typeId ? ITEM_TYPES[typeId] : this.pickRandomType(true);
    const group = new THREE.Group();

    // Cozy illustrated harbor buoy (cream float base + color-coded striped cone top)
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
    group.add(sprite);

    group.position.set(x, 0, z);
    this.scene.add(group);

    this.items.push({
      def,
      mesh: group,
      ring,
      x,
      z,
      age: 0,
      phase: Math.random() * Math.PI * 2,
    });
  }

  spawnAmbient() {
    for (let attempt = 0; attempt < 25; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 16 + Math.random() * (ARENA_RADIUS - 26);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      let clear = true;
      for (const isl of ISLANDS) {
        if (Math.hypot(x - isl.x, z - isl.z) < isl.radius + 9) {
          clear = false;
          break;
        }
      }
      if (clear) {
        this.spawnAt(x, z);
        return;
      }
    }
  }

  update(dt, time, ships) {
    // Periodically spawn ambient crates in the ocean
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 4.5;
      if (this.items.length < this.maxAmbientItems) {
        this.spawnAmbient();
      }
    }

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;

      // Bobbing & gentle rotation
      it.mesh.position.y = Math.sin(time * 2.6 + it.phase) * 0.24;
      it.mesh.children[0].rotation.y = time * 0.9 + it.phase;
      it.mesh.children[1].rotation.y = time * 0.9 + it.phase;
      const pulse = 1 + Math.sin(time * 3.8 + it.phase) * 0.16;
      it.ring.scale.setScalar(pulse);

      // Check ship collection
      let collected = false;
      for (const ship of ships) {
        if (!ship.alive) continue;
        const dist = Math.hypot(ship.position.x - it.x, ship.position.z - it.z);
        if (dist <= ship.radius + 2.3) {
          const applied = ship.applyUpgrade(it.def.id);
          if (ship.isPlayer) {
            sound.playPickup();
            this.onPlayerPickup?.(it.def, applied);
          }
          collected = true;
          break;
        }
      }

      if (collected || it.age > 75) {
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
  }
}
