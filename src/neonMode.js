import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS } from './config.js';
import {
  arbitraryTangent,
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  offsetSurfacePoint,
  setSurfaceQuaternion,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';
import { sound } from './audio.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

const BEACON_TIERS = [
  { id: 'cyan', label: '1.0×', fluxMult: 1.0, hex: 0x22d3ee, css: '#22d3ee' },
  { id: 'magenta', label: '1.5×', fluxMult: 1.5, hex: 0xf43fff, css: '#f43fff' },
  { id: 'gold', label: '2.2×', fluxMult: 2.2, hex: 0xfde047, css: '#fde047' },
];

const BEACON_RING_RADIUS = 18.5;
const EXTRACTION_RADIUS = 12.0;
const EXTRACTION_HOLD_SEC = 4.0;
const GATE_COUNT = 6;
const GATE_COOLDOWN_SEC = 12.0;
const MAX_SHARDS = 65;

export const NEON_RELICS = [
  {
    id: 'arcCapacitor',
    icon: '⚡',
    name: 'Arc Capacitor',
    rarity: 'overclocked',
    color: '#38f8ff',
    maxRank: 4,
    describe: (r) => `Cannon hits chain lightning to ${2 + r} foes (18m) for ${14 + 8 * (r - 1)} dmg.`,
  },
  {
    id: 'plasmaWake',
    icon: '🌊',
    name: 'Plasma Wake',
    rarity: 'overclocked',
    color: '#22d3ee',
    maxRank: 4,
    describe: (r) => `Drift Splash triggers a ${(12 + r * 2.5).toFixed(1)}m EMP (${22 + 12 * (r - 1)} dmg + stun), vacuums Flux (42m) & +1 Speed.`,
  },
  {
    id: 'volatileFuse',
    icon: '💣',
    name: 'Volatile Fuse',
    rarity: 'mythic',
    color: '#f43fff',
    maxRank: 4,
    describe: (r) => `Slain foes erupt in a ${(10 + r * 1.5).toFixed(1)}m Neon Nova (${24 + 12 * (r - 1)} dmg), chaining blasts!`,
  },
  {
    id: 'prismVolley',
    icon: '🎯',
    name: 'Prism Volley',
    rarity: 'core',
    color: '#facc15',
    maxRank: 4,
    describe: () => `+1 Cannon / Side & +1 Ball Speed.`,
  },
  {
    id: 'overclockBreeches',
    icon: '🔥',
    name: 'Overclock Breeches',
    rarity: 'core',
    color: '#fb923c',
    maxRank: 4,
    describe: () => `+1 Reload Speed, +18% Damage & +20% Overdrive charge gain.`,
  },
  {
    id: 'fluxSingularity',
    icon: '🧲',
    name: 'Flux Singularity',
    rarity: 'core',
    color: '#a855f7',
    maxRank: 4,
    describe: () => `+65% Flux magnet radius, +2.2s Combo window & +35% Flux/Score.`,
  },
  {
    id: 'phaseHull',
    icon: '🛡️',
    name: 'Phase Hull',
    rarity: 'core',
    color: '#34d399',
    maxRank: 4,
    describe: (r) => `+35 Max HP, heal +45 HP, & taking hits fires a 16m Repulse Wave (${28 * r} dmg + stun).`,
  },
  {
    id: 'warpThrusters',
    icon: '🚀',
    name: 'Warp Thrusters',
    rarity: 'core',
    color: '#38bdf8',
    maxRank: 4,
    describe: (r) => `+1 Ship Speed, +35% Boost recharge & +${30 * r}% Crit dmg while boosting.`,
  },
  {
    id: 'cryoMines',
    icon: '❄️',
    name: 'Neon Wake Mines',
    rarity: 'overclocked',
    color: '#e879f9',
    maxRank: 4,
    describe: (r) => `Drop Neon Mines every 1.8s while boosting/turning (max ${6 + r * 2}, ${28 + 12 * (r - 1)} dmg + stun).`,
  },
  {
    id: 'solarOverdrive',
    icon: '🌟',
    name: 'Solar Overdrive',
    rarity: 'mythic',
    color: '#fde047',
    maxRank: 4,
    describe: () => `Overdrive lasts +3.5s, fires a free Wave Bomb & heals 30% Max HP on activation.`,
  },
  {
    id: 'railgunBarrels',
    icon: '🔭',
    name: 'Railgun Barrels',
    rarity: 'overclocked',
    color: '#4ade80',
    maxRank: 4,
    describe: (r) => `+1 Range, +1 Ball Speed & long shots (>20m) deal +${45 * r}% Sniper Crit dmg.`,
  },
  {
    id: 'prismReplicator',
    icon: '💎',
    name: 'Prism Replicator',
    rarity: 'mythic',
    color: '#67e8f9',
    maxRank: 4,
    describe: () => `Every 4 kills erupts 3 Flux Shards, +12% Overdrive & +10 HP.`,
  },
];

const RELIC_MAP = Object.fromEntries(NEON_RELICS.map((r) => [r.id, r]));

// Shared geometries for shards, mines, lightning & portals
const SHARD_GEO = new THREE.OctahedronGeometry(0.92, 0);
const MINE_CORE_GEO = new THREE.OctahedronGeometry(0.95, 0);
const MINE_RING_GEO = new THREE.TorusGeometry(1.18, 0.14, 6, 14);
MINE_RING_GEO.rotateX(Math.PI / 2);
const RING_FLAT_GEO = new THREE.RingGeometry(0.9, 1.0, 48);
RING_FLAT_GEO.rotateX(-Math.PI / 2);
const FILL_DISC_GEO = new THREE.CircleGeometry(1.0, 48);
FILL_DISC_GEO.rotateX(-Math.PI / 2);
const CRYSTAL_GEO = new THREE.OctahedronGeometry(2.1, 0);
const BASE_HEX_GEO = new THREE.CylinderGeometry(2.4, 3.1, 1.6, 6);
const BEAM_GEO = new THREE.CylinderGeometry(1.35, 3.1, 92, 16, 1, true);
const CLAIMED_BEAM_GEO = new THREE.CylinderGeometry(0.45, 1.25, 58, 12, 1, true);
const GATE_TORUS_GEO = new THREE.TorusGeometry(4.4, 0.34, 10, 28);
const GATE_INNER_GEO = new THREE.TorusGeometry(3.65, 0.14, 8, 24);
const PORTAL_TORUS_OUTER = new THREE.TorusGeometry(6.8, 0.55, 12, 36);
const PORTAL_TORUS_INNER = new THREE.TorusGeometry(4.9, 0.34, 10, 32);
const PORTAL_BEAM_GEO = new THREE.CylinderGeometry(2.4, 6.2, 110, 20, 1, true);

function getIslandHarborPose(islandIdx, extraOffset = 10.2, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
  const isl = CRAZY_ISLANDS[islandIdx] || CRAZY_ISLANDS[0];
  if (!isl) {
    outUp.set(0, 1, 0);
    outPos.set(0, isBoardMode() ? 0 : getPlanetRadius(), 0);
    return { pos: outPos, up: outUp };
  }
  const pierAngle = isl.pierAngle ?? islandIdx * 1.45;
  const dist = (isl.radius || 12) + extraOffset;
  if (isBoardMode()) {
    const half = getBoardHalfSize();
    const [fx, fz] = isl.boardFrac || [0, 0];
    outUp.set(0, 1, 0);
    outPos.set(fx * half + Math.sin(pierAngle) * dist, 0, fz * half + Math.cos(pierAngle) * dist);
    return { pos: outPos, up: outUp };
  }
  const R = getPlanetRadius();
  const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
  const pierDir = new THREE.Vector3(Math.sin(pierAngle), 0, Math.cos(pierAngle)).applyQuaternion(quat).normalize();
  const theta = dist / R;
  outUp.copy(isl.dir).multiplyScalar(Math.cos(theta)).addScaledVector(pierDir, Math.sin(theta)).normalize();
  outPos.copy(outUp).multiplyScalar(R);
  return { pos: outPos, up: outUp };
}

function disposeObj(root) {
  if (!root) return;
  const seenGeos = new Set([
    SHARD_GEO,
    MINE_CORE_GEO,
    MINE_RING_GEO,
    RING_FLAT_GEO,
    FILL_DISC_GEO,
    CRYSTAL_GEO,
    BASE_HEX_GEO,
    BEAM_GEO,
    CLAIMED_BEAM_GEO,
    GATE_TORUS_GEO,
    GATE_INNER_GEO,
    PORTAL_TORUS_OUTER,
    PORTAL_TORUS_INNER,
    PORTAL_BEAM_GEO,
  ]);
  const seenMats = new Set();
  root.traverse((obj) => {
    if (obj.geometry && !obj.geometry.userData?.sharedGeo && !seenGeos.has(obj.geometry)) {
      seenGeos.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !seenMats.has(m)) {
          seenMats.add(m);
          m.dispose();
        }
      }
    }
  });
}

function hdrColor(hex, mult = 1.6) {
  return new THREE.Color(hex).multiplyScalar(mult);
}

/**
 * Neon Mode — Bioluminescent Archipelago Extraction & Chain-Reaction Roguelite
 * Core loop: Ignite 3 Island Beacons -> Draft Synergistic Relics -> Overdrive ->
 * Slay the Sector Leviathan Boss -> Extract (2.0x Victory Bonus) or Greed Loop Deeper!
 */
export class NeonModeManager {
  constructor({ scene, combat, monsters, environment, getShips, spawnEnemyShip, onToast, onOpenDraft, onVictoryExtract }) {
    this.scene = scene;
    this.combat = combat;
    this.monsters = monsters;
    this.environment = environment;
    this.getShips = getShips;
    this.spawnEnemyShip = spawnEnemyShip;
    this.onToast = onToast;
    this.onOpenDraft = onOpenDraft;
    this.onVictoryExtract = onVictoryExtract;

    this.root = new THREE.Group();
    scene.add(this.root);

    this.active = false;
    this.phase = 'beacon_hunt'; // 'beacon_hunt' | 'boss_fight' | 'extract_or_push'
    this.sector = 1;
    this.beaconsLitInSector = 0;
    this.beaconsRequired = 3;
    this.totalBeaconsLit = 0;

    this.score = 0;
    this.flux = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.comboTimer = 0;
    this.killCount = 0;

    this.overdriveGauge = 0; // 0..100
    this.overdriveActive = false;
    this.overdriveTimer = 0;
    this.overdriveMaxDuration = 9.0;

    this.relicRanks = {};
    this.draftOpen = false;
    this.draftChoices = [];

    this.beacons = [];
    this.claimedPillars = [];
    this.visitedIslandIds = new Set();
    this.gates = [];
    this.shards = [];
    this.mines = [];
    this.bolts = [];

    this.activeChargingBeacon = null;
    this.siegeTimer = 0;
    this.patrolTimer = 0;
    this.boss = null;
    this.bossHalo = null;
    this.bossMinionTimer = 0;

    this.portal = null;
    this.extractHoldTimer = 0;
    this.driftVacTimer = 0;
    this.mineDropTimer = 0;
    this._novaDepth = 0;
    this._beaconSpawnCount = 0;
    this._playerAura = null;
    this._playerRef = null;
    this._lastTime = 0;
  }

  getRelicRank(id) {
    return this.relicRanks[id] || 0;
  }

  getOwnedRelics() {
    const out = [];
    for (const def of NEON_RELICS) {
      const rank = this.relicRanks[def.id] || 0;
      if (rank > 0) out.push({ ...def, rank });
    }
    return out;
  }

  getComboWindow() {
    const base = Math.max(2.0, Number(BASE_SHIP_STATS.neonComboWindow ?? 5.5));
    return base + this.getRelicRank('fluxSingularity') * 2.2;
  }

  getFluxMultiplier() {
    const userMult = Math.max(0.25, Number(BASE_SHIP_STATS.neonFluxMult ?? 1.0));
    const relicMult = 1 + this.getRelicRank('fluxSingularity') * 0.35;
    const odMult = this.overdriveActive ? 2.0 : 1.0;
    return userMult * relicMult * odMult;
  }

  getSectorScoreMult() {
    return 1 + (this.sector - 1) * 0.5;
  }

  clear() {
    this.active = false;
    this.phase = 'beacon_hunt';
    this.sector = 1;
    this.beaconsLitInSector = 0;
    this.totalBeaconsLit = 0;
    this.score = 0;
    this.flux = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.comboTimer = 0;
    this.killCount = 0;
    this.overdriveGauge = 0;
    this.overdriveActive = false;
    this.overdriveTimer = 0;
    this.relicRanks = {};
    this.draftOpen = false;
    this.draftChoices = [];
    this.activeChargingBeacon = null;
    this.boss = null;
    this.extractHoldTimer = 0;
    this.driftVacTimer = 0;
    this.mineDropTimer = 0;
    this.siegeTimer = 0;
    this.patrolTimer = 0;
    this.bossMinionTimer = 0;
    this.visitedIslandIds.clear();
    this._beaconSpawnCount = 0;
    this._novaDepth = 0;

    if (this.bossHalo?.parent) this.bossHalo.parent.remove(this.bossHalo);
    disposeObj(this.bossHalo);
    this.bossHalo = null;

    if (this._playerAura?.parent) this._playerAura.parent.remove(this._playerAura);
    disposeObj(this._playerAura);
    this._playerAura = null;

    if (this._playerRef) {
      this._playerRef.neonSpeedMult = 1.0;
      this._playerRef.neonReloadMult = 1.0;
      this._playerRef.neonDamageMult = 1.0;
      this._playerRef.neonInfiniteBoost = false;
      this._playerRef.neonBoostRechargeRate = 0;
      this._playerRef.neonOverdriveActive = false;
      this._playerRef.onDriftSplash = null;
      this._playerRef.onTakeDamage = null;
      this._playerRef = null;
    }

    for (const b of this.beacons) disposeObj(b.group);
    this.beacons = [];
    for (const p of this.claimedPillars) disposeObj(p.group);
    this.claimedPillars = [];
    for (const g of this.gates) disposeObj(g.group);
    this.gates = [];
    for (const s of this.shards) disposeObj(s.mesh);
    this.shards = [];
    for (const m of this.mines) disposeObj(m.group);
    this.mines = [];
    for (const bolt of this.bolts) {
      bolt.line.geometry.dispose();
      bolt.line.material.dispose();
    }
    this.bolts = [];
    if (this.portal) {
      disposeObj(this.portal.group);
      this.portal = null;
    }
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.environment?.setNeonEclipse?.(0);
  }

  start(player) {
    this.clear();
    this.active = true;
    this._playerRef = player;
    this.phase = 'beacon_hunt';
    this.sector = 1;
    this.beaconsLitInSector = 0;
    this.beaconsRequired = 3;
    this.environment?.setNeonEclipse?.(0);

    if (player) {
      this._syncPlayerModifiers(player);
      this._attachPlayerAura(player);
      player.addBoostGauge?.(0.5);
    }

    this._spawnSectorBeacons(player?.position || null);
    this._spawnBoostGates(player?.position || null);
    this._spawnInitialPatrol(player);
  }

  _syncPlayerModifiers(player) {
    if (!player) return;
    const warp = this.getRelicRank('warpThrusters');
    const overclock = this.getRelicRank('overclockBreeches');
    player.neonSpeedMult = this.overdriveActive ? 1.35 : 1.0;
    player.neonReloadMult = this.overdriveActive ? 2.0 : 1.0;
    player.neonDamageMult = 1 + overclock * 0.18;
    player.neonInfiniteBoost = this.overdriveActive;
    player.neonBoostRechargeRate = 0.08 + warp * 0.07;
    player.neonOverdriveActive = this.overdriveActive;
  }

  _attachPlayerAura(player) {
    if (!player?.mesh) return;
    const aura = new THREE.Group();
    aura.position.y = 0.24;

    const ring1Mat = new THREE.MeshBasicMaterial({
      color: hdrColor(0x22d3ee, 1.5),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(4.1, 0.12, 8, 36), ring1Mat);
    ring1.rotation.x = Math.PI / 2;
    aura.add(ring1);

    const ring2Mat = new THREE.MeshBasicMaterial({
      color: hdrColor(0xf43fff, 2.0),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(4.95, 0.16, 8, 36), ring2Mat);
    ring2.rotation.x = Math.PI / 2;
    aura.add(ring2);

    aura.userData = { ring1, ring2, ring1Mat, ring2Mat };
    player.mesh.add(aura);
    this._playerAura = aura;
  }

  _pickIslandIndices(count, refPos = null) {
    const total = CRAZY_ISLANDS.length;
    if (total === 0) return [];
    const available = [];
    for (let i = 0; i < total; i++) {
      const isl = CRAZY_ISLANDS[i];
      if (!this.visitedIslandIds.has(isl.id)) available.push(i);
    }
    const pool = available.length >= count ? available : Array.from({ length: total }, (_, i) => i);
    const chosen = [];
    const used = new Set();

    // Sort candidates by distance from player for well-paced spread (nearest first, then medium, then far)
    const scored = pool.map((idx) => {
      const { pos } = getIslandHarborPose(idx, 10.2, _tmpVec, _tmpUp);
      const dist = refPos ? worldSurfaceDistance(refPos, pos) : 50;
      return { idx, dist };
    });
    scored.sort((a, b) => a.dist - b.dist);

    const targets = [
      scored[Math.min(scored.length - 1, 0)],
      scored[Math.min(scored.length - 1, Math.floor(scored.length * 0.35))],
      scored[Math.min(scored.length - 1, Math.floor(scored.length * 0.65))],
    ];
    for (const cand of targets) {
      if (cand && !used.has(cand.idx) && chosen.length < count) {
        used.add(cand.idx);
        chosen.push(cand.idx);
      }
    }
    for (const s of scored) {
      if (chosen.length >= count) break;
      if (!used.has(s.idx)) {
        used.add(s.idx);
        chosen.push(s.idx);
      }
    }
    return chosen;
  }

  _spawnSectorBeacons(refPos = null) {
    for (const b of this.beacons) {
      this.root.remove(b.group);
      disposeObj(b.group);
    }
    this.beacons = [];
    this.activeChargingBeacon = null;

    const indices = this._pickIslandIndices(this.beaconsRequired, refPos);
    indices.forEach((islIdx, i) => {
      const tier = BEACON_TIERS[i % BEACON_TIERS.length];
      const { pos, up } = getIslandHarborPose(islIdx, 10.8, new THREE.Vector3(), new THREE.Vector3());
      const g = new THREE.Group();

      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: tier.hex,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.7,
      });
      const base = new THREE.Mesh(BASE_HEX_GEO, baseMat);
      base.position.y = 0.8;
      g.add(base);

      const crystalMat = new THREE.MeshBasicMaterial({
        color: hdrColor(tier.hex, 1.9),
        toneMapped: false,
      });
      const crystal = new THREE.Mesh(CRYSTAL_GEO, crystalMat);
      crystal.position.y = 5.4;
      crystal.scale.set(0.85, 1.45, 0.85);
      g.add(crystal);

      const beamMat = new THREE.MeshBasicMaterial({
        color: hdrColor(tier.hex, 1.45),
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const beam = new THREE.Mesh(BEAM_GEO, beamMat);
      beam.position.y = 46;
      g.add(beam);

      const ringMat = new THREE.MeshBasicMaterial({
        color: hdrColor(tier.hex, 1.7),
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const outerRing = new THREE.Mesh(RING_FLAT_GEO, ringMat);
      outerRing.position.y = 0.36;
      outerRing.scale.setScalar(BEACON_RING_RADIUS);
      g.add(outerRing);

      const fillMat = new THREE.MeshBasicMaterial({
        color: hdrColor(tier.hex, 1.4),
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const fillDisc = new THREE.Mesh(FILL_DISC_GEO, fillMat);
      fillDisc.position.y = 0.28;
      fillDisc.scale.setScalar(0.1);
      g.add(fillDisc);

      g.position.copy(pos);
      g.quaternion.setFromUnitVectors(UP_Y, up);
      this.root.add(g);

      this.beacons.push({
        id: `nb_${this.sector}_${++this._beaconSpawnCount}`,
        islandIdx: islIdx,
        islandId: CRAZY_ISLANDS[islIdx]?.id || String(islIdx),
        islandName: CRAZY_ISLANDS[islIdx]?.name || 'Island',
        tier,
        pos,
        up,
        radius: BEACON_RING_RADIUS,
        progress: 0, // 0..1
        started: false,
        group: g,
        crystal,
        beam,
        beamMat,
        outerRing,
        ringMat,
        fillDisc,
        fillMat,
      });
    });
  }

  _spawnClaimedPillar(beacon) {
    const g = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: hdrColor(beacon.tier.hex, 1.25),
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(CLAIMED_BEAM_GEO, beamMat);
    beam.position.y = 29;
    g.add(beam);

    const crystalMat = new THREE.MeshBasicMaterial({
      color: hdrColor(beacon.tier.hex, 1.45),
      toneMapped: false,
    });
    const crystal = new THREE.Mesh(CRYSTAL_GEO, crystalMat);
    crystal.position.y = 4.0;
    crystal.scale.set(0.55, 1.0, 0.55);
    g.add(crystal);

    const ringMat = new THREE.MeshBasicMaterial({
      color: hdrColor(beacon.tier.hex, 1.2),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(RING_FLAT_GEO, ringMat);
    ring.position.y = 0.25;
    ring.scale.setScalar(6.5);
    g.add(ring);

    g.position.copy(beacon.pos);
    g.quaternion.setFromUnitVectors(UP_Y, beacon.up);
    this.root.add(g);

    this.claimedPillars.push({
      islandIdx: beacon.islandIdx,
      pos: beacon.pos.clone(),
      up: beacon.up.clone(),
      color: beacon.tier.css,
      group: g,
      crystal,
    });
  }

  _spawnBoostGates(refPos = null) {
    for (const g of this.gates) {
      this.root.remove(g.group);
      disposeObj(g.group);
    }
    this.gates = [];
    const R = getPlanetRadius();
    const refUp = refPos && !isBoardMode() ? refPos.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const t1 = arbitraryTangent(refUp);
    const t2 = new THREE.Vector3().crossVectors(refUp, t1).normalize();

    for (let i = 0; i < GATE_COUNT; i++) {
      const baseA = (i / GATE_COUNT) * Math.PI * 2 + 0.35;
      let pos = new THREE.Vector3();
      let up = new THREE.Vector3(0, 1, 0);
      for (let attempt = 0; attempt < 24; attempt++) {
        const a = baseA + attempt * 0.19;
        const dist = 34 + (i % 3) * 28 + attempt * 4;
        if (isBoardMode()) {
          const half = getBoardHalfSize() - 18;
          pos.set(
            Math.max(-half, Math.min(half, Math.cos(a) * dist)),
            0,
            Math.max(-half, Math.min(half, Math.sin(a) * dist))
          );
          up.set(0, 1, 0);
        } else {
          const theta = Math.min(Math.PI * 0.78, dist / R);
          up.copy(refUp)
            .multiplyScalar(Math.cos(theta))
            .addScaledVector(t1, Math.cos(a) * Math.sin(theta))
            .addScaledVector(t2, Math.sin(a) * Math.sin(theta))
            .normalize();
          pos.copy(up).multiplyScalar(R);
        }
        let clear = true;
        for (const isl of CRAZY_ISLANDS) {
          const ip = isBoardMode()
            ? _tmpVec.set((isl.boardFrac?.[0] || 0) * getBoardHalfSize(), 0, (isl.boardFrac?.[1] || 0) * getBoardHalfSize())
            : _tmpVec.copy(isl.dir).multiplyScalar(R);
          if (worldSurfaceDistance(pos, ip) < (isl.radius || 12) + 11) {
            clear = false;
            break;
          }
        }
        if (clear) break;
      }

      const fwd = arbitraryTangent(up);
      const group = new THREE.Group();
      const outerMat = new THREE.MeshBasicMaterial({
        color: hdrColor(i % 2 === 0 ? 0x22d3ee : 0xf43fff, 1.8),
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
      });
      const outer = new THREE.Mesh(GATE_TORUS_GEO, outerMat);
      outer.position.y = 3.2;
      group.add(outer);

      const innerMat = new THREE.MeshBasicMaterial({
        color: hdrColor(0xfde047, 1.6),
        transparent: true,
        opacity: 0.72,
        toneMapped: false,
      });
      const inner = new THREE.Mesh(GATE_INNER_GEO, innerMat);
      inner.position.y = 3.2;
      group.add(inner);

      setSurfaceQuaternion(up, fwd, _tmpQuat);
      group.position.copy(pos);
      group.quaternion.copy(_tmpQuat);
      this.root.add(group);

      this.gates.push({
        pos,
        up,
        fwd,
        radius: 6.5,
        cooldown: 0,
        baseColor: i % 2 === 0 ? 0x22d3ee : 0xf43fff,
        group,
        outer,
        inner,
        outerMat,
        innerMat,
      });
    }
  }

  _spawnInitialPatrol(player) {
    if (!player) return;
    const base = this._sampleRingPoint(player.position, 28, 46);
    this.spawnEnemyShip?.(base, false, { hpMult: 1.0, speedMult: 1.0 });
    this.monsters?.spawnBombFish?.(this._sampleRingPoint(player.position, 24, 42, true), false);
    this.monsters?.spawnSawShark?.(this._sampleRingPoint(player.position, 30, 50, true));
  }

  _sampleRingPoint(centerPos, minDist, maxDist, returnDir = false) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = board ? UP_Y.clone() : centerPos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const out = new THREE.Vector3();

    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = minDist + Math.random() * Math.max(4, maxDist - minDist);
      offsetSurfacePoint(centerPos, up, t1, Math.cos(a) * dist, t2, Math.sin(a) * dist, out);
      let safe = true;
      for (const isl of CRAZY_ISLANDS) {
        const ip = board
          ? _tmpVec.set((isl.boardFrac?.[0] || 0) * getBoardHalfSize(), 0, (isl.boardFrac?.[1] || 0) * getBoardHalfSize())
          : _tmpVec.copy(isl.dir).multiplyScalar(R);
        if (worldSurfaceDistance(out, ip) < (isl.radius || 12) + 8) {
          safe = false;
          break;
        }
      }
      if (safe) break;
    }
    if (returnDir && !board) return out.clone().normalize();
    return out;
  }

  _spawnFluxShard(worldPos, value = 100, colorHex = 0x22d3ee) {
    if (!worldPos) return;
    if (this.shards.length >= MAX_SHARDS) {
      const oldest = this.shards.shift();
      this.root.remove(oldest.mesh);
      oldest.mesh.material.dispose();
    }
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = board ? UP_Y.clone() : worldPos.clone().normalize();
    const pos = board ? new THREE.Vector3(worldPos.x, 0, worldPos.z) : up.clone().multiplyScalar(R);

    const mat = new THREE.MeshBasicMaterial({
      color: hdrColor(colorHex, 1.85),
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(SHARD_GEO, mat);
    mesh.position.copy(pos).addScaledVector(up, 1.5);
    this.root.add(mesh);

    this.shards.push({
      pos,
      up,
      mesh,
      value,
      colorHex,
      age: 0,
      maxAge: 26,
      phase: Math.random() * Math.PI * 2,
      pullBoost: false,
    });
  }

  _spawnBolt(fromPos, toPos, colorHex = 0x38f8ff, duration = 0.24) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const segs = 6;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      _tmpVec.lerpVectors(fromPos, toPos, t);
      if (!board) _tmpVec.normalize().multiplyScalar(R);
      const up = board ? UP_Y : _tmpUp.copy(_tmpVec).normalize();
      const jitter = i === 0 || i === segs ? 0 : 1.7;
      const lift = 1.6 + Math.sin(t * Math.PI) * 3.8 + (Math.random() - 0.5) * 1.1;
      const p = _tmpVec.clone().addScaledVector(up, lift);
      if (jitter > 0) {
        const tan = arbitraryTangent(up);
        const side = _tmpVec2.crossVectors(up, tan).normalize();
        p.addScaledVector(tan, (Math.random() - 0.5) * jitter).addScaledVector(side, (Math.random() - 0.5) * jitter);
      }
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: hdrColor(colorHex, 2.2),
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const line = new THREE.Line(geo, mat);
    this.root.add(line);
    this.bolts.push({ line, age: 0, maxAge: duration });
  }

  _spawnWakeMine(player) {
    const rank = this.getRelicRank('cryoMines');
    if (rank <= 0 || !player?.alive) return;
    const cap = 6 + rank * 2;
    if (this.mines.length >= cap) {
      const oldest = this.mines.shift();
      this.root.remove(oldest.group);
      disposeObj(oldest.group);
    }
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = player.up.clone();
    const pos = player.position.clone().addScaledVector(player.forward, -4.4);
    if (board) pos.y = 0;
    else pos.normalize().multiplyScalar(R);

    const g = new THREE.Group();
    const core = new THREE.Mesh(
      MINE_CORE_GEO,
      new THREE.MeshBasicMaterial({ color: hdrColor(0xf43fff, 1.9), toneMapped: false })
    );
    core.position.y = 1.0;
    g.add(core);
    const ring = new THREE.Mesh(
      MINE_RING_GEO,
      new THREE.MeshBasicMaterial({
        color: hdrColor(0x22d3ee, 1.7),
        transparent: true,
        opacity: 0.9,
        toneMapped: false,
      })
    );
    ring.position.y = 0.7;
    g.add(ring);

    g.position.copy(pos);
    g.quaternion.setFromUnitVectors(UP_Y, up);
    this.root.add(g);

    this.mines.push({
      pos,
      up,
      group: g,
      core,
      ring,
      age: 0,
      maxAge: 22,
      damage: 28 + 12 * (rank - 1),
      radius: 4.8,
    });
  }

  activateOverdrive(player, ships, monsters) {
    if (!this.active || !player?.alive || this.overdriveActive || this.overdriveGauge < 100) return false;
    const solarRank = this.getRelicRank('solarOverdrive');
    const baseDur = Math.max(4.0, Number(BASE_SHIP_STATS.neonOverdriveDuration ?? 9.0));
    this.overdriveGauge = 0;
    this.overdriveActive = true;
    this.overdriveMaxDuration = baseDur + solarRank * 3.5;
    this.overdriveTimer = this.overdriveMaxDuration;
    this._syncPlayerModifiers(player);
    player.addBoostGauge?.(1.0);

    sound.playNeonOverdrive?.();
    this.combat?.shake?.(0.55);
    this.combat?.spawnNeonRing?.(player.position, 2.0, 26, 0x22d3ee, 0.95, 0.7);
    this.combat?.spawnNeonRing?.(player.position, 1.0, 20, 0xf43fff, 0.85, 0.55);
    this.combat?.spawnNeonBurst?.(player.position, 0x22d3ee, 14);

    if (solarRank > 0) {
      const healAmt = Math.round(player.maxHp * 0.3);
      player.hp = Math.min(player.maxHp, player.hp + healAmt);
      player._updateHealthBar?.();
      player._updateEnergyRing?.();
      this.combat?.triggerWaveBomb?.(player, ships, monsters);
      this.onToast?.(`🌟 SOLAR OVERDRIVE! +${healAmt} HP & WAVE BOMB!`, '#fde047');
    } else {
      this.onToast?.('⚡ NEON OVERDRIVE ENGAGED! 2× FIRE RATE & SCORE!', '#22d3ee');
    }
    return true;
  }

  _addOverdrive(amount) {
    if (this.overdriveActive) return;
    const overclockBonus = 1 + this.getRelicRank('overclockBreeches') * 0.2;
    this.overdriveGauge = Math.min(100, this.overdriveGauge + amount * overclockBonus);
  }

  _damageEnemiesInRadius(centerPos, radius, damage, player, ships, monsters, { stun = 0, excludeEntity = null, color = 0x22d3ee } = {}) {
    for (const s of ships || []) {
      if (!s.alive || s.team === 'blue' || s === excludeEntity) continue;
      if (worldSurfaceDistance(s.position, centerPos) <= radius + s.radius) {
        if (stun > 0) s.applyStun?.(stun);
        const sunk = s.takeDamage(damage);
        if (sunk) this.combat?.notifyExternalShipSink?.(s, player);
      }
    }
    if (monsters) {
      monsters.damageInRadius(centerPos, radius, damage, ships, this.combat, true);
    }
    this.combat?.spawnNeonRing?.(centerPos, 1.0, radius, color, 0.85, 0.48);
  }

  onPlayerBlast(impactPos, blastRadius, baseDamage, player, ships, monsters, proj = null) {
    if (!this.active || !player?.alive || !impactPos) return;

    // Warp Thrusters crit while boosting
    const warpRank = this.getRelicRank('warpThrusters');
    if (warpRank > 0 && player.isBoosting) {
      const bonusDmg = baseDamage * 0.3 * warpRank;
      this._damageEnemiesInRadius(impactPos, blastRadius + 1.2, bonusDmg, player, ships, monsters, { color: 0x38bdf8 });
    }

    // Railgun Barrels sniper crit (>20m)
    const railRank = this.getRelicRank('railgunBarrels');
    if (railRank > 0 && worldSurfaceDistance(player.position, impactPos) > 20) {
      const bonusDmg = baseDamage * 0.45 * railRank;
      this._damageEnemiesInRadius(impactPos, blastRadius + 1.5, bonusDmg, player, ships, monsters, { color: 0x4ade80 });
    }

    // Chain Lightning from Arc Capacitor or Overdrive
    const arcRank = this.getRelicRank('arcCapacitor');
    const jumps = (arcRank > 0 ? 2 + arcRank : 0) + (this.overdriveActive ? 2 : 0);
    if (jumps <= 0) return;
    const arcDmg = arcRank > 0 ? 14 + 8 * (arcRank - 1) + (this.overdriveActive ? 10 : 0) : 14;
    const candidates = [];

    for (const s of ships || []) {
      if (!s.alive || s.team === 'blue') continue;
      const d = worldSurfaceDistance(impactPos, s.position);
      if (d <= 18) candidates.push({ kind: 'ship', entity: s, pos: s.position, d });
    }
    if (monsters) {
      for (const bf of monsters.bombFish || []) {
        if (!bf.alive || bf.emerge?.state === 'bubbling') continue;
        const d = worldSurfaceDistance(impactPos, bf.position);
        if (d <= 18) candidates.push({ kind: 'monster', entity: bf, pos: bf.position, d });
      }
      for (const octo of monsters.octopuses || []) {
        if (!octo.alive || octo.emerge?.state === 'bubbling') continue;
        const d = worldSurfaceDistance(impactPos, octo.position);
        if (d <= 18) candidates.push({ kind: 'monster', entity: octo, pos: octo.position, d });
      }
      for (const eel of monsters.electricEels || []) {
        if (!eel.alive) continue;
        const d = worldSurfaceDistance(impactPos, eel.position);
        if (d <= 18) candidates.push({ kind: 'monster', entity: eel, pos: eel.position, d });
      }
      for (const ss of monsters.sawSharks || []) {
        if (!ss.alive || ss.state === 'submerged' || ss.state === 'bubbling') continue;
        const d = worldSurfaceDistance(impactPos, ss.position);
        if (d <= 18) candidates.push({ kind: 'monster', entity: ss, pos: ss.position, d });
      }
    }
    candidates.sort((a, b) => a.d - b.d);
    const hitTargets = candidates.slice(0, jumps);
    if (hitTargets.length === 0) return;

    sound.playNeonChainLightning?.();
    let prevPos = impactPos;
    for (const t of hitTargets) {
      this._spawnBolt(prevPos, t.pos, this.overdriveActive ? 0xf43fff : 0x38f8ff, 0.24);
      prevPos = t.pos;
      if (t.kind === 'ship') {
        const sunk = t.entity.takeDamage(arcDmg);
        if (sunk) this.combat?.notifyExternalShipSink?.(t.entity, player);
      } else {
        monsters.damageInRadius(t.pos, 2.2, arcDmg, ships, this.combat, true);
      }
    }
  }

  onPlayerDriftSplash(player, pos, radius, ships, monsters) {
    if (!this.active || !player?.alive || !pos) return;
    const rank = this.getRelicRank('plasmaWake');
    this.driftVacTimer = Math.max(this.driftVacTimer, rank > 0 ? 1.8 : 0.7);
    if (rank > 0) {
      const empR = 12 + rank * 2.5;
      const empDmg = 22 + 12 * (rank - 1);
      sound.playNeonChainLightning?.();
      this._damageEnemiesInRadius(pos, empR, empDmg, player, ships, monsters, { stun: 2.2, color: 0x22d3ee });
      this.combat?.spawnNeonBurst?.(pos, 0x22d3ee, 8);
    } else {
      this.combat?.spawnNeonRing?.(pos, 1.0, Math.max(6, radius + 3), 0x22d3ee, 0.65, 0.38);
    }
  }

  onPlayerTakeDamage(player, amount, ships, monsters) {
    if (!this.active || !player?.alive || amount <= 0) return;
    const rank = this.getRelicRank('phaseHull');
    if (rank <= 0) return;
    sound.playNeonChainLightning?.();
    this._damageEnemiesInRadius(player.position, 16, 28 * rank, player, ships, monsters, { stun: 2.2, color: 0x34d399 });
    this.combat?.spawnNeonRing?.(player.position, 1.2, 16, 0x34d399, 0.9, 0.55);
  }

  onEnemyKilled(kind, worldPos, fromPlayer, entity, ships, monsters) {
    if (!this.active) return;

    const isBossKill = Boolean(this.boss && entity === this.boss);
    if (fromPlayer || isBossKill) {
      this.combo += 1;
      if (this.combo > this.bestCombo) this.bestCombo = this.combo;
      this.comboTimer = this.getComboWindow();
      this.killCount += 1;
      sound.playNeonCombo?.(this.combo);

      const basePts =
        kind === 'boss' || isBossKill
          ? 2500
          : kind === 'ironclad'
            ? 380
            : kind === 'octopus'
              ? 420
              : kind === 'ship'
                ? 220
                : kind === 'electricEel' || kind === 'sawShark'
                  ? 180
                  : 120;
      const gained = Math.round(basePts * Math.min(12, this.combo) * this.getSectorScoreMult() * this.getFluxMultiplier());
      this.score += gained;
      this._addOverdrive(isBossKill ? 100 : kind === 'ship' || kind === 'ironclad' || kind === 'octopus' ? 12 : 7);

      const shardCount = isBossKill ? 12 : kind === 'ironclad' || kind === 'octopus' ? 4 : kind === 'ship' ? 2 : 1;
      const shardColor = isBossKill ? 0xfde047 : kind === 'ship' || kind === 'ironclad' ? 0xf43fff : 0x22d3ee;
      for (let i = 0; i < shardCount; i++) {
        const up = isBoardMode() ? UP_Y : worldPos.clone().normalize();
        const t1 = arbitraryTangent(up);
        const t2 = _tmpVec2.crossVectors(up, t1).normalize();
        const a = (i / shardCount) * Math.PI * 2 + Math.random() * 0.4;
        const spread = shardCount === 1 ? 0.5 : 2.5 + Math.random() * 3.5;
        offsetSurfacePoint(worldPos, up, t1, Math.cos(a) * spread, t2, Math.sin(a) * spread, _tmpVec);
        this._spawnFluxShard(_tmpVec, isBossKill ? 240 : 110, shardColor);
      }

      // Resonance kill feeds instant charge straight into nearby charging beacon!
      if (this.activeChargingBeacon && worldPos && worldSurfaceDistance(worldPos, this.activeChargingBeacon.pos) <= 44) {
        const boost = kind === 'ship' || kind === 'ironclad' || kind === 'octopus' ? 0.15 : 0.09;
        this.activeChargingBeacon.progress = Math.min(1.0, this.activeChargingBeacon.progress + boost);
        this._spawnBolt(worldPos, this.activeChargingBeacon.pos, this.activeChargingBeacon.tier.hex, 0.34);
      }

      // Prism Replicator every 4 kills
      if (this.getRelicRank('prismReplicator') > 0 && this.killCount % 4 === 0 && worldPos) {
        for (let i = 0; i < 3; i++) {
          this._spawnFluxShard(worldPos, 160, 0x67e8f9);
        }
        this._addOverdrive(12);
        if (this._playerRef?.alive) {
          this._playerRef.hp = Math.min(this._playerRef.maxHp, this._playerRef.hp + 10);
          this._playerRef._updateHealthBar?.();
          this._playerRef._updateEnergyRing?.();
        }
      }

      // Volatile Fuse Neon Nova chain reaction
      const fuseRank = this.getRelicRank('volatileFuse');
      if (fuseRank > 0 && worldPos && this._novaDepth < 3 && this._playerRef?.alive) {
        this._novaDepth += 1;
        const novaR = 10 + fuseRank * 1.5;
        const novaDmg = 24 + 12 * (fuseRank - 1);
        this._damageEnemiesInRadius(worldPos, novaR, novaDmg, this._playerRef, ships, monsters, {
          excludeEntity: entity,
          color: 0xf43fff,
        });
        this._novaDepth -= 1;
      }
    }

    if (isBossKill) {
      this._onBossDefeated(this._playerRef);
    }
  }

  _rollRelicDraft(guaranteedHigh = false) {
    const eligible = NEON_RELICS.filter((r) => (this.relicRanks[r.id] || 0) < r.maxRank);
    if (eligible.length === 0) return [];
    const shuffled = [...eligible].sort(() => Math.random() - 0.5);
    let picks = shuffled.slice(0, 3);
    if (guaranteedHigh && !picks.some((p) => p.rarity === 'mythic' || p.rarity === 'overclocked')) {
      const high = shuffled.find((p) => p.rarity === 'mythic' || p.rarity === 'overclocked');
      if (high) picks[0] = high;
    }
    return picks.map((def) => ({
      ...def,
      nextRank: (this.relicRanks[def.id] || 0) + 1,
    }));
  }

  _openDraft(reason, guaranteedHigh = false) {
    const choices = this._rollRelicDraft(guaranteedHigh);
    if (choices.length === 0) return;
    this.draftOpen = true;
    this.draftChoices = choices;
    this.onOpenDraft?.(choices, reason);
  }

  selectRelic(idx) {
    if (!this.draftOpen || !this.draftChoices[idx]) return false;
    const chosen = this.draftChoices[idx];
    const id = chosen.id;
    this.relicRanks[id] = (this.relicRanks[id] || 0) + 1;
    this.draftOpen = false;
    this.draftChoices = [];

    const p = this._playerRef;
    if (p?.alive) {
      if (id === 'plasmaWake' || id === 'warpThrusters') p.applyUpgrade?.('shipSpeed');
      if (id === 'prismVolley') {
        p.applyUpgrade?.('cannonCount');
        p.applyUpgrade?.('ballSpeed');
      }
      if (id === 'overclockBreeches') p.applyUpgrade?.('fireRate');
      if (id === 'railgunBarrels') {
        p.applyUpgrade?.('cannonRange');
        p.applyUpgrade?.('ballSpeed');
      }
      if (id === 'phaseHull') {
        p.maxHp += 35;
        p.baseMaxHp += 35;
        p.hp = Math.min(p.maxHp, p.hp + 45);
        p._updateHealthBar?.();
        p._updateEnergyRing?.();
      }
      this._syncPlayerModifiers(p);
    }

    sound.playNeonBeaconComplete?.();
    this.onToast?.(`${chosen.icon} ${chosen.name.toUpperCase()} RANK ${this.relicRanks[id]}!`, chosen.color);
    return true;
  }

  _completeBeacon(beacon, player, ships, monsters) {
    this.visitedIslandIds.add(beacon.islandId);
    this.beaconsLitInSector += 1;
    this.totalBeaconsLit += 1;

    const pts = Math.round(650 * beacon.tier.fluxMult * this.getSectorScoreMult() * this.getFluxMultiplier());
    this.score += pts;
    this._addOverdrive(35);

    sound.playNeonBeaconComplete?.();
    this.combat?.shake?.(0.5);
    this.combat?.spawnNeonRing?.(beacon.pos, 2.0, BEACON_RING_RADIUS * 1.45, beacon.tier.hex, 0.95, 0.78);
    this.combat?.spawnNeonBurst?.(beacon.pos, beacon.tier.hex, 16);

    // Clear minor threats right inside the blast
    this._damageEnemiesInRadius(beacon.pos, BEACON_RING_RADIUS * 1.15, 45, player, ships, monsters, {
      stun: 2.0,
      color: beacon.tier.hex,
    });

    // Transform into calm claimed sky spire!
    this._spawnClaimedPillar(beacon);

    // Remove beacon
    this.root.remove(beacon.group);
    disposeObj(beacon.group);
    this.beacons = this.beacons.filter((b) => b !== beacon);
    if (this.activeChargingBeacon === beacon) this.activeChargingBeacon = null;

    if (this.beaconsLitInSector >= this.beaconsRequired) {
      this._startBossFight(player);
    } else {
      this.onToast?.(
        `⚡ BEACON IGNITED (${this.beaconsLitInSector}/${this.beaconsRequired}) · +${pts} PTS!`,
        beacon.tier.css
      );
      this._openDraft(`BEACON ${this.beaconsLitInSector}/${this.beaconsRequired} IGNITED — CHOOSE A RELIC`, beacon.tier.id === 'gold');
    }
  }

  _startBossFight(player) {
    this.phase = 'boss_fight';
    this.environment?.setNeonEclipse?.(1.0);
    sound.playNeonBossRoar?.();

    const spawnPt = this._sampleRingPoint(player.position, 32, 46, true);
    const boss = this.monsters?.spawnOctopus?.(spawnPt, {
      isAlpha: true,
      scale: 1.7 + 0.14 * (this.sector - 1),
      hpMult: 2.5 + 0.9 * (this.sector - 1),
      speedMult: 1.12 + 0.08 * (this.sector - 1),
    });
    this.boss = boss || null;
    if (boss) {
      boss.bodyMat?.emissive?.setHex(0xf43fff);
      boss.tentacleMat?.emissive?.setHex(0x22d3ee);
      if (boss.mesh) {
        const halo = new THREE.Group();
        halo.position.y = 5.4;
        const h1 = new THREE.Mesh(
          new THREE.TorusGeometry(4.6, 0.24, 8, 32),
          new THREE.MeshBasicMaterial({ color: hdrColor(0xf43fff, 2.0), toneMapped: false })
        );
        h1.rotation.x = Math.PI / 2;
        const h2 = new THREE.Mesh(
          new THREE.TorusGeometry(3.4, 0.18, 8, 28),
          new THREE.MeshBasicMaterial({ color: hdrColor(0x22d3ee, 1.9), toneMapped: false })
        );
        h2.rotation.y = Math.PI / 2;
        halo.add(h1, h2);
        boss.mesh.add(halo);
        this.bossHalo = halo;
      }
    }

    // Sector 2+ adds an escort Ironclad Galleon or pair of Electric Eels!
    if (this.sector >= 2) {
      if (this.sector % 2 === 0) {
        this.spawnEnemyShip?.(this._sampleRingPoint(player.position, 34, 52), true, {
          hpMult: 1 + (this.sector - 2) * 0.25,
          speedMult: 1.05,
        });
      } else {
        this.monsters?.spawnElectricEel?.(this._sampleRingPoint(player.position, 26, 44, true));
        this.monsters?.spawnElectricEel?.(this._sampleRingPoint(player.position, 28, 46, true));
      }
    }

    this.bossMinionTimer = 9.0;
    this.onToast?.(`👾 SECTOR ${this.sector} LEVIATHAN AWAKENS!`, '#f43fff');
  }

  _onBossDefeated(player) {
    this.boss = null;
    if (this.bossHalo?.parent) this.bossHalo.parent.remove(this.bossHalo);
    disposeObj(this.bossHalo);
    this.bossHalo = null;
    this.environment?.setNeonEclipse?.(0);

    this.phase = 'extract_or_push';
    this.extractHoldTimer = 0;
    this._spawnExtractionPortal(player);
    this._spawnSectorBeacons(player?.position || null);

    this.onToast?.(`👑 LEVIATHAN SLAIN! EXTRACT (2× BONUS) OR PUSH TO SECTOR ${this.sector + 1}!`, '#fde047');
    this._openDraft(`SECTOR ${this.sector} BOSS DEFEATED — MYTHIC DRAFT`, true);
  }

  _spawnExtractionPortal(player) {
    if (this.portal) {
      this.root.remove(this.portal.group);
      disposeObj(this.portal.group);
      this.portal = null;
    }
    const board = isBoardMode();
    const R = getPlanetRadius();
    let pos = new THREE.Vector3();
    let up = UP_Y.clone();
    if (player) {
      offsetSurfacePoint(player.position, player.up, player.forward, 34, arbitraryTangent(player.up), 0, pos);
      if (board) pos.y = 0;
      else up.copy(pos).normalize();
      if (!board) pos.copy(up).multiplyScalar(R);
    } else {
      pos.set(0, board ? 0 : R, 0);
    }

    const g = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: hdrColor(0x22d3ee, 2.0),
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });
    const outer = new THREE.Mesh(PORTAL_TORUS_OUTER, outerMat);
    outer.position.y = 6.2;
    g.add(outer);

    const innerMat = new THREE.MeshBasicMaterial({
      color: hdrColor(0xfde047, 2.1),
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    });
    const inner = new THREE.Mesh(PORTAL_TORUS_INNER, innerMat);
    inner.position.y = 6.2;
    g.add(inner);

    const beamMat = new THREE.MeshBasicMaterial({
      color: hdrColor(0x67e8f9, 1.5),
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(PORTAL_BEAM_GEO, beamMat);
    beam.position.y = 55;
    g.add(beam);

    const ring = new THREE.Mesh(
      RING_FLAT_GEO,
      new THREE.MeshBasicMaterial({
        color: hdrColor(0xfde047, 1.7),
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    ring.position.y = 0.36;
    ring.scale.setScalar(EXTRACTION_RADIUS);
    g.add(ring);

    const fillDisc = new THREE.Mesh(
      FILL_DISC_GEO,
      new THREE.MeshBasicMaterial({
        color: hdrColor(0x22d3ee, 1.4),
        transparent: true,
        opacity: 0.26,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    fillDisc.position.y = 0.3;
    fillDisc.scale.setScalar(0.1);
    g.add(fillDisc);

    g.position.copy(pos);
    g.quaternion.setFromUnitVectors(UP_Y, up);
    this.root.add(g);

    this.portal = { pos, up, radius: EXTRACTION_RADIUS, group: g, outer, inner, fillDisc };
  }

  _collapseExtractionPortal() {
    if (!this.portal) return;
    this.combat?.spawnNeonBurst?.(this.portal.pos, 0xfde047, 12);
    this.root.remove(this.portal.group);
    disposeObj(this.portal.group);
    this.portal = null;
    this.extractHoldTimer = 0;
  }

  update(dt, time, player, ships, monsters) {
    if (!this.active || !player?.alive) return;
    this._lastTime = time;

    // 1. Combo decay
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    // 2. Overdrive timer & aura animation
    if (this.overdriveActive) {
      this.overdriveTimer -= dt;
      if (this.overdriveTimer <= 0) {
        this.overdriveActive = false;
        this.overdriveTimer = 0;
        this._syncPlayerModifiers(player);
        this.onToast?.('OVERDRIVE DEPLETED', '#94a3b8');
      }
    }
    if (this._playerAura) {
      const { ring1, ring2, ring1Mat, ring2Mat } = this._playerAura.userData;
      const pulse = 0.5 + 0.5 * Math.sin(time * (this.overdriveActive ? 10 : 3));
      ring1.rotation.z = time * (this.overdriveActive ? 3.5 : 0.8);
      ring2.rotation.z = -time * 2.8;
      ring1Mat.opacity = this.overdriveActive ? 0.88 : 0.28 + pulse * 0.14;
      ring2Mat.opacity = this.overdriveActive ? 0.65 + pulse * 0.3 : 0.0;
    }

    // 3. Drift pull timer & wake mine drops
    if (this.driftVacTimer > 0) this.driftVacTimer = Math.max(0, this.driftVacTimer - dt);
    if (this.getRelicRank('cryoMines') > 0 && (player.isBoosting || Math.abs(player.turnInput || 0) > 0.5)) {
      this.mineDropTimer -= dt;
      if (this.mineDropTimer <= 0) {
        this.mineDropTimer = 1.8;
        this._spawnWakeMine(player);
      }
    }

    // 4. Boost Gates
    for (const g of this.gates) {
      if (g.cooldown > 0) g.cooldown = Math.max(0, g.cooldown - dt);
      const ready = g.cooldown <= 0;
      g.outer.rotation.z = time * (ready ? 0.9 : 0.2);
      g.inner.rotation.z = -time * (ready ? 1.5 : 0.3);
      g.outerMat.opacity = ready ? 0.92 : 0.24;
      g.innerMat.opacity = ready ? 0.72 : 0.12;
      if (ready && worldSurfaceDistance(player.position, g.pos) <= g.radius) {
        g.cooldown = GATE_COOLDOWN_SEC;
        player.addBoostGauge?.(0.35);
        this._addOverdrive(15);
        const pts = Math.round(150 * this.getSectorScoreMult());
        this.score += pts;
        sound.playNeonCombo?.(Math.max(3, this.combo + 2));
        this.combat?.spawnNeonBurst?.(g.pos, g.baseColor, 10);
        this.onToast?.(`⚡ NEON GATE! +35% BOOST · +15% OVERDRIVE · +${pts}`, '#22d3ee');
      }
    }

    // 5. Claimed Pillars ambient spin
    for (const p of this.claimedPillars) {
      p.crystal.rotation.y = time * 1.4;
      p.crystal.position.y = 4.0 + Math.sin(time * 2.2 + p.islandIdx) * 0.45;
    }

    // 6. Active Beacons
    const chargeSec = Math.max(4.0, Number(BASE_SHIP_STATS.neonBeaconChargeSec ?? 15.0));
    let charging = null;
    for (const b of this.beacons) {
      b.crystal.rotation.y = time * 1.9;
      b.crystal.position.y = 5.4 + Math.sin(time * 2.6 + b.islandIdx) * 0.65;
      b.outerRing.rotation.z = time * 0.5;
      const dist = worldSurfaceDistance(player.position, b.pos);
      if (dist <= b.radius) {
        charging = b;
        if (!b.started) {
          b.started = true;
          sound.playNeonBeaconIgnite?.();
          if (this.phase === 'extract_or_push') {
            this._collapseExtractionPortal();
            this.phase = 'beacon_hunt';
            this.sector += 1;
            this.beaconsLitInSector = 0;
            this.onToast?.(`🔥 SECTOR ${this.sector} — GREED LOOP! (+50% SCORE MULTIPLIER)`, '#f43fff');
          } else {
            this.onToast?.(`⚡ CHARGING ${b.islandName.toUpperCase()} (${b.tier.label}) — HOLD THE RING!`, b.tier.css);
          }
        }
        b.progress = Math.min(1.0, b.progress + dt / chargeSec);
        b.beamMat.opacity = 0.34 + 0.14 * Math.sin(time * 8.0);
      } else {
        b.beamMat.opacity = 0.19 + 0.06 * Math.sin(time * 2.4 + b.islandIdx);
      }
      b.fillDisc.scale.setScalar(Math.max(0.1, b.radius * b.progress));
      if (b.progress >= 1.0) {
        this._completeBeacon(b, player, ships, monsters);
        break;
      }
    }
    this.activeChargingBeacon = charging;

    // 7. Siege / Patrol Spawning
    if (this.phase === 'beacon_hunt' && charging) {
      this.siegeTimer -= dt;
      if (this.siegeTimer <= 0) {
        this.siegeTimer = Math.max(2.6, 5.2 - (this.sector - 1) * 0.45);
        const aliveEnemies = (ships || []).filter((s) => s.alive && s.team === 'yellow').length;
        const aliveMonsters = monsters?.getAliveCount?.() || 0;
        if (aliveEnemies + aliveMonsters < 10 + this.sector * 2) {
          const roll = Math.random();
          if (roll < 0.36) {
            this.spawnEnemyShip?.(this._sampleRingPoint(charging.pos, 26, 44), this.sector >= 2 && Math.random() < 0.25, {
              hpMult: 1 + (this.sector - 1) * 0.2,
              speedMult: 1 + (this.sector - 1) * 0.06,
            });
          } else if (roll < 0.6) {
            monsters?.spawnBombFish?.(this._sampleRingPoint(charging.pos, 22, 38, true), Math.random() < 0.35);
          } else if (roll < 0.78) {
            monsters?.spawnSawShark?.(this._sampleRingPoint(charging.pos, 24, 42, true));
          } else {
            monsters?.spawnElectricEel?.(this._sampleRingPoint(charging.pos, 24, 42, true));
          }
        }
      }
    } else if (this.phase === 'beacon_hunt') {
      this.patrolTimer -= dt;
      if (this.patrolTimer <= 0) {
        this.patrolTimer = 8.5;
        const aliveTotal =
          ((ships || []).filter((s) => s.alive && s.team === 'yellow').length) +
          (monsters?.getAliveCount?.() || 0);
        if (aliveTotal < 6) {
          if (Math.random() < 0.5) {
            this.spawnEnemyShip?.(this._sampleRingPoint(player.position, 28, 48), false, {
              hpMult: 1 + (this.sector - 1) * 0.15,
            });
          } else {
            monsters?.spawnBombFish?.(this._sampleRingPoint(player.position, 24, 40, true), false);
          }
        }
      }
    }

    // 8. Boss fight minion trickle & halo animation
    if (this.phase === 'boss_fight') {
      if (this.boss && this.boss.alive && this.bossHalo) {
        this.bossHalo.rotation.y = time * 1.8;
        this.bossHalo.rotation.z = Math.sin(time * 2.2) * 0.18;
      } else if (!this.boss || !this.boss.alive) {
        this._onBossDefeated(player);
      }
      this.bossMinionTimer -= dt;
      if (this.bossMinionTimer <= 0 && this.boss?.alive) {
        this.bossMinionTimer = 10.5;
        if ((monsters?.getAliveCount?.() || 0) < 6) {
          monsters?.spawnBombFish?.(this._sampleRingPoint(this.boss.position, 14, 26, true), Math.random() < 0.4);
          monsters?.spawnSawShark?.(this._sampleRingPoint(this.boss.position, 16, 28, true));
        }
      }
    }

    // 9. Extraction Portal hold
    if (this.portal) {
      this.portal.outer.rotation.z = time * 1.4;
      this.portal.inner.rotation.z = -time * 2.4;
      if (worldSurfaceDistance(player.position, this.portal.pos) <= this.portal.radius) {
        this.extractHoldTimer += dt;
        const pct = Math.min(1.0, this.extractHoldTimer / EXTRACTION_HOLD_SEC);
        this.portal.fillDisc.scale.setScalar(Math.max(0.1, this.portal.radius * pct));
        if (this.extractHoldTimer >= EXTRACTION_HOLD_SEC) {
          this.score = Math.round(this.score * 2.0);
          sound.playNeonBeaconComplete?.();
          this.combat?.spawnNeonBurst?.(this.portal.pos, 0xfde047, 18);
          this.onVictoryExtract?.();
          return;
        }
      } else {
        this.extractHoldTimer = Math.max(0, this.extractHoldTimer - dt * 1.5);
        this.portal.fillDisc.scale.setScalar(Math.max(0.1, this.portal.radius * (this.extractHoldTimer / EXTRACTION_HOLD_SEC)));
      }
    }

    // 10. Magnetic Flux Shards
    const board = isBoardMode();
    const R = getPlanetRadius();
    const pullRadius =
      this.driftVacTimer > 0 && this.getRelicRank('plasmaWake') > 0
        ? 42
        : (16 + (this.driftVacTimer > 0 ? 8 : 0)) * (1 + 0.65 * this.getRelicRank('fluxSingularity'));

    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        this.root.remove(sh.mesh);
        sh.mesh.material.dispose();
        this.shards.splice(i, 1);
        continue;
      }
      const dist = worldSurfaceDistance(sh.pos, player.position);
      if (dist <= pullRadius) {
        const dir = worldTangentDirection(sh.pos, sh.up, player.position, _tmpFwd);
        if (dir) {
          const pullSpd = 18 + (1 - dist / Math.max(1, pullRadius)) * 28;
          if (board) {
            sh.pos.x += dir.x * pullSpd * dt;
            sh.pos.z += dir.z * pullSpd * dt;
          } else {
            sh.up.addScaledVector(dir, (pullSpd * dt) / R).normalize();
            sh.pos.copy(sh.up).multiplyScalar(R);
          }
        }
      }
      sh.mesh.position.copy(sh.pos).addScaledVector(sh.up, 1.45 + Math.sin(time * 5.0 + sh.phase) * 0.4);
      sh.mesh.rotation.y = time * 3.8 + sh.phase;
      sh.mesh.rotation.x = time * 2.1;

      if (dist <= player.radius + 2.4) {
        const gain = Math.round(sh.value * this.getFluxMultiplier());
        this.flux += gain;
        this.score += gain;
        this._addOverdrive(sh.value >= 200 ? 7.0 : 3.5);
        sound.playPickup?.();
        this.root.remove(sh.mesh);
        sh.mesh.material.dispose();
        this.shards.splice(i, 1);
      }
    }

    // 11. Wake Mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.age += dt;
      m.core.rotation.y = time * 3.5;
      m.ring.rotation.z = -time * 2.6;
      let boom = m.age >= m.maxAge;
      if (!boom) {
        for (const s of ships || []) {
          if (s.alive && s.team === 'yellow' && worldSurfaceDistance(s.position, m.pos) <= m.radius + s.radius) {
            boom = true;
            break;
          }
        }
      }
      if (!boom && monsters) {
        for (const bf of monsters.bombFish || []) {
          if (bf.alive && worldSurfaceDistance(bf.position, m.pos) <= m.radius + bf.radius) {
            boom = true;
            break;
          }
        }
        if (!boom) {
          for (const ss of monsters.sawSharks || []) {
            if (ss.alive && ss.state !== 'submerged' && worldSurfaceDistance(ss.position, m.pos) <= m.radius + ss.radius) {
              boom = true;
              break;
            }
          }
        }
        if (!boom) {
          for (const o of monsters.octopuses || []) {
            if (o.alive && worldSurfaceDistance(o.position, m.pos) <= m.radius + o.radius) {
              boom = true;
              break;
            }
          }
        }
      }
      if (boom) {
        if (m.age < m.maxAge) {
          sound.playNeonChainLightning?.();
          this._damageEnemiesInRadius(m.pos, 9.5, m.damage, player, ships, monsters, { stun: 1.8, color: 0xe879f9 });
        }
        this.root.remove(m.group);
        disposeObj(m.group);
        this.mines.splice(i, 1);
      }
    }

    // 12. Lightning bolts fade
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const bolt = this.bolts[i];
      bolt.age += dt;
      if (bolt.age >= bolt.maxAge) {
        this.root.remove(bolt.line);
        bolt.line.geometry.dispose();
        bolt.line.material.dispose();
        this.bolts.splice(i, 1);
      } else {
        bolt.line.material.opacity = 1 - bolt.age / bolt.maxAge;
      }
    }
  }

  syncWorldScale() {
    if (!this.active) return;
    const R = getPlanetRadius();
    for (const b of this.beacons) {
      getIslandHarborPose(b.islandIdx, 10.8, b.pos, b.up);
      b.group.position.copy(b.pos);
      b.group.quaternion.setFromUnitVectors(UP_Y, b.up);
    }
    for (const p of this.claimedPillars) {
      getIslandHarborPose(p.islandIdx, 10.8, p.pos, p.up);
      p.group.position.copy(p.pos);
      p.group.quaternion.setFromUnitVectors(UP_Y, p.up);
    }
    for (const g of this.gates) {
      if (!isBoardMode()) g.pos.copy(g.up).multiplyScalar(R);
      g.group.position.copy(g.pos);
    }
    if (this.portal) {
      if (!isBoardMode()) this.portal.pos.copy(this.portal.up).multiplyScalar(R);
      this.portal.group.position.copy(this.portal.pos);
    }
    for (const sh of this.shards) {
      if (!isBoardMode()) sh.pos.copy(sh.up).multiplyScalar(R);
    }
    for (const m of this.mines) {
      if (!isBoardMode()) m.pos.copy(m.up).multiplyScalar(R);
      m.group.position.copy(m.pos);
    }
  }

  getHudState() {
    const comboMax = this.getComboWindow();
    let objective = null;
    if (this.phase === 'boss_fight' && this.boss?.alive) {
      objective = {
        kind: 'boss',
        label: `👾 SECTOR ${this.sector} LEVIATHAN`,
        cur: Math.ceil(this.boss.hp),
        max: Math.ceil(this.boss.maxHp),
        extra: `${Math.max(0, Math.round((this.boss.hp / Math.max(1, this.boss.maxHp)) * 100))}%`,
      };
    } else if (this.activeChargingBeacon) {
      const pct = Math.round(this.activeChargingBeacon.progress * 100);
      objective = {
        kind: 'beacon',
        label: `⚡ ${this.activeChargingBeacon.islandName.toUpperCase()} (${this.activeChargingBeacon.tier.label})`,
        cur: pct,
        max: 100,
        extra: `${pct}%`,
      };
    } else if (this.portal && this.extractHoldTimer > 0.05) {
      const pct = Math.round(Math.min(1, this.extractHoldTimer / EXTRACTION_HOLD_SEC) * 100);
      objective = {
        kind: 'extract',
        label: '🌀 EXTRACTING (2.0× VICTORY)',
        cur: pct,
        max: 100,
        extra: `${(EXTRACTION_HOLD_SEC - this.extractHoldTimer).toFixed(1)}s`,
      };
    }

    return {
      sector: this.sector,
      beaconsLabel:
        this.phase === 'boss_fight'
          ? 'BOSS'
          : this.phase === 'extract_or_push'
            ? 'PORTAL'
            : `${this.beaconsLitInSector}/${this.beaconsRequired}`,
      combo: this.combo,
      comboRatio: this.combo > 0 ? Math.max(0, Math.min(1, this.comboTimer / Math.max(0.5, comboMax))) : 0,
      score: Math.round(this.score),
      overdriveGauge: Math.round(this.overdriveGauge),
      overdriveActive: this.overdriveActive,
      overdriveTimer: this.overdriveTimer,
      overdriveMax: this.overdriveMaxDuration,
      overdriveReady: !this.overdriveActive && this.overdriveGauge >= 100,
      objective,
      ownedRelics: this.getOwnedRelics(),
    };
  }

  getRadarData() {
    return {
      beacons: this.beacons.map((b) => ({ pos: b.pos, up: b.up, color: b.tier.css, progress: b.progress })),
      claimed: this.claimedPillars.map((p) => ({ pos: p.pos, up: p.up, color: p.color })),
      gates: this.gates.map((g) => ({ pos: g.pos, up: g.up, ready: g.cooldown <= 0 })),
      mines: this.mines.map((m) => ({ pos: m.pos, up: m.up })),
      boss: this.boss?.alive ? { pos: this.boss.position, up: this.boss.up } : null,
      portal: this.portal ? { pos: this.portal.pos, up: this.portal.up } : null,
    };
  }

  getEdgeTargets(playerPos) {
    const out = [];
    if (!playerPos) return out;
    if (this.phase === 'boss_fight' && this.boss?.alive) {
      out.push({
        kind: 'crazyTarget',
        pos: this.boss.position,
        label: '👾 LEVIATHAN',
        color: '#f43fff',
        dist: worldSurfaceDistance(playerPos, this.boss.position),
      });
    }
    if (this.portal) {
      out.push({
        kind: 'crazyTarget',
        pos: this.portal.pos,
        label: '🌀 EXTRACT 2×',
        color: '#fde047',
        dist: worldSurfaceDistance(playerPos, this.portal.pos),
      });
    }
    for (const b of this.beacons) {
      out.push({
        kind: 'crazyTarget',
        pos: b.pos,
        label: b.tier.id === 'gold' ? `👑 ${b.tier.label}` : `⚡ ${b.tier.label}`,
        color: b.tier.css,
        dist: worldSurfaceDistance(playerPos, b.pos),
      });
    }
    return out;
  }
}
