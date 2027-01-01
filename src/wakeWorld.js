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
import { toonMat, addInkEdges } from './toon.js';
import { sound } from './audio.js';

const UP_Y = new THREE.Vector3(0, 1, 0);
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

export const WAKE_MEDALS = [
  { id: 'sunbringer', icon: '🌅', label: 'Sunbringer', color: '#fde047', desc: 'Awakened the entire ocean planet' },
  { id: 'bowlingAce', icon: '🎳', label: 'Bowling Ace', color: '#fb923c', desc: '2+ Bomb Fish bowl strikes' },
  { id: 'eelWrangler', icon: '⚡', label: 'Eel Wrangler', color: '#22d3ee', desc: 'Powered a lighthouse with a live Eel' },
  { id: 'matador', icon: '🦈', label: 'Matador', color: '#f43f5e', desc: 'Baited a Saw Shark through Iron Chains' },
  { id: 'waveRider', icon: '🌊', label: 'Wave Rider', color: '#34d399', desc: 'Doused all 3 Lava Vents with Drift Splash' },
  { id: 'pacifist', icon: '🕊️', label: 'Pacifist Captain', color: '#e2e8f0', desc: '0 cannonballs fired!' },
  { id: 'speedVoyager', icon: '⏱️', label: 'Speed Voyager', color: '#c084fc', desc: 'Awakened the planet in under 5:00' },
];

const SHRINE_SPECS = [
  { kind: 'vault', icon: '💣', label: 'VAULT', color: '#fb923c', hex: 0xfb923c, perk: '🎳 Mega-Bounce Bowling (+30% speed, +35% blast)!' },
  { kind: 'lighthouse', icon: '⚡', label: 'TOWER', color: '#22d3ee', hex: 0x22d3ee, perk: '🌊 Jet Slipstream Hoops unlocked across the sea!' },
  { kind: 'volcano', icon: '🌋', label: 'VENTS', color: '#f97316', hex: 0xf97316, perk: '🌀 Super Drift Wave (+2 Shield size & fast boost)!' },
  { kind: 'irongate', icon: '🦈', label: 'GATE', color: '#f43f5e', hex: 0xf43f5e, perk: '🎆 Friendly Harbor Mortars defend you!' },
  { kind: 'bellreef', icon: '🔔', label: 'BELL', color: '#fde047', hex: 0xfde047, perk: '☀️ Sun-Shield Blessing (+40 Max HP & Full Repair)!' },
];

const RING_GEO = new THREE.RingGeometry(0.88, 1.0, 44);
RING_GEO.rotateX(-Math.PI / 2);
const DISC_GEO = new THREE.CircleGeometry(1.0, 36);
DISC_GEO.rotateX(-Math.PI / 2);
const BEAM_GEO = new THREE.CylinderGeometry(1.1, 2.8, 72, 14, 1, true);
const HOOP_GEO = new THREE.TorusGeometry(4.8, 0.36, 10, 28);
const COTTAGE_BOX_GEO = new THREE.BoxGeometry(2.1, 1.6, 2.1);
const ROOF_GEO = new THREE.ConeGeometry(1.85, 1.35, 4);

function getIslandHarborPose(islandIdx, extraOffset = 11.2, outPos = new THREE.Vector3(), outUp = new THREE.Vector3()) {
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

function disposeGroup(group) {
  if (!group) return;
  const shared = new Set([RING_GEO, DISC_GEO, BEAM_GEO, HOOP_GEO, COTTAGE_BOX_GEO, ROOF_GEO]);
  const seenGeos = new Set();
  const seenMats = new Set();
  group.traverse((o) => {
    if (o.geometry && !o.geometry.userData?.sharedGeo && !shared.has(o.geometry) && !seenGeos.has(o.geometry)) {
      seenGeos.add(o.geometry);
      o.geometry.dispose();
    }
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m && !m.userData?.sharedMat && !seenMats.has(m)) {
          seenMats.add(m);
          m.dispose();
        }
      }
    }
  });
}

function buildFestivalCluster(colorHex) {
  const g = new THREE.Group();
  const houseColors = [0xfef3c7, 0xfecdd3, 0xbae6fd];
  const roofColors = [colorHex, 0xfb7185, 0x38bdf8];
  const offsets = [
    [-3.2, -1.2],
    [0.0, 0.2],
    [3.1, -0.9],
  ];
  offsets.forEach(([ox, oz], i) => {
    const body = new THREE.Mesh(COTTAGE_BOX_GEO, toonMat(houseColors[i % houseColors.length], { surface: 'stone' }));
    body.position.set(ox, 0.85, oz);
    body.castShadow = true;
    addInkEdges(body, 30);
    g.add(body);
    const roof = new THREE.Mesh(ROOF_GEO, toonMat(roofColors[i % roofColors.length], { surface: 'wood' }));
    roof.position.set(ox, 2.3, oz);
    roof.rotation.y = Math.PI * 0.25;
    roof.castShadow = true;
    addInkEdges(roof, 30);
    g.add(roof);
  });

  // Spinning joyful wooden windmill
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 1.15, 5.2, 6),
    toonMat(0xf5f5f4, { surface: 'stone' })
  );
  tower.position.set(0, 2.6, -2.5);
  tower.castShadow = true;
  addInkEdges(tower, 30);
  g.add(tower);

  const rotor = new THREE.Group();
  rotor.position.set(0, 4.7, -1.7);
  const bladeMat = toonMat(0xfde047, { surface: 'cloth' });
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.6, 0.14), bladeMat);
    blade.position.y = 1.4;
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    arm.add(blade);
    rotor.add(arm);
  }
  g.add(rotor);

  // Warm golden sunbeam
  const beam = new THREE.Mesh(
    BEAM_GEO,
    new THREE.MeshBasicMaterial({
      color: 0xffe896,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
  );
  beam.position.y = 36;
  g.add(beam);

  return { group: g, rotor };
}

function buildVaultMesh() {
  const g = new THREE.Group();
  const stoneMat = toonMat(0x52525b, { surface: 'stone' });
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 6.2, 2.6), stoneMat);
  leftPillar.position.set(-3.2, 3.0, 0);
  leftPillar.castShadow = true;
  addInkEdges(leftPillar, 30);
  const rightPillar = leftPillar.clone();
  rightPillar.position.x = 3.2;
  const arch = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.9, 2.9), stoneMat);
  arch.position.set(0, 6.4, 0);
  arch.castShadow = true;
  addInkEdges(arch, 30);

  const plugMat = new THREE.MeshStandardMaterial({
    color: 0x451a03,
    emissive: 0xff6b1a,
    emissiveIntensity: 1.0,
    roughness: 0.65,
  });
  const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(2.85, 0), plugMat);
  boulder.position.set(0, 2.8, 0);
  boulder.castShadow = true;
  addInkEdges(boulder, 28);

  const ring = new THREE.Mesh(
    RING_GEO,
    new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.position.y = 0.34;
  ring.scale.setScalar(11.5);
  const beam = new THREE.Mesh(
    BEAM_GEO,
    new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  beam.position.y = 36;
  g.add(leftPillar, rightPillar, arch, boulder, ring, beam);
  return { group: g, boulder, plugMat, ring };
}

function buildLighthouseMesh() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.65, 8.8, 8), toonMat(0x334155, { surface: 'stone' }));
  base.position.y = 4.4;
  base.castShadow = true;
  addInkEdges(base, 30);
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.6,
    roughness: 0.25,
  });
  const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), lanternMat);
  lantern.position.y = 10.2;
  const ring = new THREE.Mesh(
    RING_GEO,
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.position.y = 0.34;
  ring.scale.setScalar(16.0);
  const beam = new THREE.Mesh(
    BEAM_GEO,
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  beam.position.y = 36;
  g.add(base, lantern, ring, beam);
  return { group: g, lantern, lanternMat, ring };
}

function buildIronGateMesh() {
  const g = new THREE.Group();
  const ironMat = toonMat(0x1e293b, { surface: 'metal' });
  const chainMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    emissive: 0xf43f5e,
    emissiveIntensity: 0.55,
    metalness: 0.85,
    roughness: 0.3,
  });
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 7.6, 6), ironMat);
    bar.position.set(i * 1.45, 3.8, 0);
    bar.castShadow = true;
    g.add(bar);
  }
  const chain1 = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.26, 6, 18), chainMat);
  chain1.position.y = 3.6;
  chain1.rotation.z = 0.55;
  const chain2 = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.26, 6, 18), chainMat);
  chain2.position.y = 3.6;
  chain2.rotation.z = -0.55;
  const ring = new THREE.Mesh(
    RING_GEO,
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.position.y = 0.34;
  ring.scale.setScalar(11.5);
  const beam = new THREE.Mesh(
    BEAM_GEO,
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  beam.position.y = 36;
  g.add(chain1, chain2, ring, beam);
  return { group: g, chainMat, ring };
}

function buildBellArchMesh() {
  const g = new THREE.Group();
  const goldMat = toonMat(0xfde047, { surface: 'metal' });
  const pillarMat = toonMat(0xe2e8f0, { surface: 'stone' });
  const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 8.2, 8), pillarMat);
  pL.position.set(-3.4, 4.1, 0);
  const pR = pL.clone();
  pR.position.x = 3.4;
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.0, 1.2), goldMat);
  topBeam.position.set(0, 8.2, 0);
  const bell = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.8, 12), goldMat);
  bell.position.set(0, 6.2, 0);
  const ring = new THREE.Mesh(
    RING_GEO,
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.position.y = 0.34;
  ring.scale.setScalar(12.5);
  const beam = new THREE.Mesh(
    BEAM_GEO,
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  beam.position.y = 36;
  g.add(pL, pR, topBeam, bell, ring, beam);
  return { group: g, bell, ring };
}

/**
 * Wake the World — Nintendo Toybox Adventure Mode
 * Splash monsters dizzy -> Bowl Bomb Fish like Koopa Shells -> Tow Electric Eels to
 * Dark Lighthouses -> Bait Saw Sharks into Iron Gates -> Drift-Splash Volcano Vents ->
 * Awaken 5 Islands from storm to sunshine -> Defeat the 3-Heart Storm Kraken!
 */
export class WakeWorldManager {
  constructor({ scene, combat, monsters, environment, post, getShips, spawnEnemyShip, onToast, onVictory }) {
    this.scene = scene;
    this.combat = combat;
    this.monsters = monsters;
    this.environment = environment;
    this.post = post;
    this.getShips = getShips;
    this.spawnEnemyShip = spawnEnemyShip;
    this.onToast = onToast;
    this.onVictory = onVictory;

    this.root = new THREE.Group();
    scene.add(this.root);

    this.active = false;
    this.phase = 'awakening'; // 'awakening' | 'kraken_boss' | 'victory'
    this.shrines = [];
    this.awakenedCount = 0;
    this.worldSunProgress = 0;
    this.targetSunProgress = 0;

    this.megaBounceUnlocked = false;
    this.harborSupportUnlocked = false;
    this.hoops = [];
    this.harborSupportTimer = 6.0;

    this.towedEel = null;
    this.towedEelMesh = null;
    this.towedEelLine = null;

    this.boss = null;
    this.bossHearts = 3;
    this.bossHalo = null;
    this.bossHeartCooldown = 0;
    this.krakenCooledTimer = 0;
    this.bossToyTimer = 4.0;
    this.bossCannonDmgAccum = 0;

    this.bolts = [];
    this.monsterRespawnTimer = 2.0;
    this.voyageTimeSec = 0;
    this.cannonShotsFired = 0;
    this.bowlStrikes = 0;
    this.eelsDelivered = 0;
    this.gatesSliced = 0;
    this.ventsDoused = 0;
    this.earnedMedals = [];
    this._dizzyHintShown = false;
    this._playerRef = null;
  }

  clear() {
    this.active = false;
    this.phase = 'awakening';
    this.awakenedCount = 0;
    this.worldSunProgress = 0;
    this.targetSunProgress = 0;
    this.megaBounceUnlocked = false;
    this.harborSupportUnlocked = false;
    this.voyageTimeSec = 0;
    this.cannonShotsFired = 0;
    this.bowlStrikes = 0;
    this.eelsDelivered = 0;
    this.gatesSliced = 0;
    this.ventsDoused = 0;
    this.earnedMedals = [];
    this._dizzyHintShown = false;

    this._clearTowedEel();
    if (this.bossHalo?.parent) this.bossHalo.parent.remove(this.bossHalo);
    disposeGroup(this.bossHalo);
    this.bossHalo = null;
    this.boss = null;
    this.bossHearts = 3;
    this.bossCannonDmgAccum = 0;
    this.krakenCooledTimer = 0;

    for (const s of this.shrines) {
      disposeGroup(s.group);
      if (s.festival?.group) disposeGroup(s.festival.group);
      for (const v of s.vents || []) disposeGroup(v.group);
      for (const lk of s.locks || []) disposeGroup(lk.group);
    }
    this.shrines = [];
    for (const h of this.hoops) disposeGroup(h.group);
    this.hoops = [];
    for (const b of this.bolts) {
      b.line.geometry.dispose();
      b.line.material.dispose();
    }
    this.bolts = [];
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    if (this._playerRef) {
      this._playerRef.onDriftSplash = null;
      this._playerRef.neonBoostRechargeRate = 0;
      this._playerRef = null;
    }
  }

  start(player) {
    this.clear();
    this.active = true;
    this._playerRef = player;
    this.phase = 'awakening';
    this.worldSunProgress = 0;
    this.targetSunProgress = 0;
    this.environment?.setWakeProgress?.(0);
    this.post?.setWakeSunlight?.(0);

    // Choose 5 well-spread islands starting near player (vault first for instant joy!)
    const refPos = player?.position || new THREE.Vector3(0, getPlanetRadius(), 0);
    const candidates = CRAZY_ISLANDS.map((isl, idx) => {
      const { pos } = getIslandHarborPose(idx, 11.2, new THREE.Vector3(), new THREE.Vector3());
      return { idx, dist: worldSurfaceDistance(refPos, pos) };
    }).sort((a, b) => a.dist - b.dist);

    const pickedIndices = [];
    const pickSlots = [0, 0.22, 0.44, 0.66, 0.85];
    for (const frac of pickSlots) {
      const raw = Math.min(candidates.length - 1, Math.floor(frac * candidates.length));
      let idx = candidates[raw]?.idx ?? 0;
      for (let k = 0; k < candidates.length && pickedIndices.includes(idx); k++) {
        idx = candidates[(raw + k) % candidates.length].idx;
      }
      pickedIndices.push(idx);
    }

    SHRINE_SPECS.forEach((spec, i) => {
      const islIdx = pickedIndices[i];
      const { pos, up } = getIslandHarborPose(islIdx, 11.2, new THREE.Vector3(), new THREE.Vector3());
      const islName = CRAZY_ISLANDS[islIdx]?.name || 'Island';
      const shrine = {
        ...spec,
        islandIdx: islIdx,
        islandName: islName,
        pos,
        up,
        awakened: false,
        group: new THREE.Group(),
        festival: null,
        vents: [],
        locks: [],
      };

      const tangent = arbitraryTangent(up);
      if (spec.kind === 'vault') {
        const built = buildVaultMesh();
        shrine.group = built.group;
        shrine.refs = built;
      } else if (spec.kind === 'lighthouse') {
        const built = buildLighthouseMesh();
        shrine.group = built.group;
        shrine.refs = built;
      } else if (spec.kind === 'irongate') {
        const built = buildIronGateMesh();
        shrine.group = built.group;
        shrine.refs = built;
      } else if (spec.kind === 'bellreef') {
        const built = buildBellArchMesh();
        shrine.group = built.group;
        shrine.refs = built;
        // 2 Cyan Crystal Locks flanking the golden bell
        const t2 = new THREE.Vector3().crossVectors(up, tangent).normalize();
        [-1, 1].forEach((side) => {
          const lp = new THREE.Vector3();
          offsetSurfacePoint(pos, up, tangent, side * 7.8, t2, 3.2, lp);
          const lup = isBoardMode() ? UP_Y.clone() : lp.clone().normalize();
          if (!isBoardMode()) lp.copy(lup).multiplyScalar(getPlanetRadius());
          const lg = new THREE.Group();
          const crystalMat = new THREE.MeshBasicMaterial({ color: 0x38f8ff, toneMapped: false });
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(2.0, 0), crystalMat);
          crystal.position.y = 3.2;
          crystal.scale.set(0.85, 1.45, 0.85);
          lg.add(crystal);
          const lring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: 0x38f8ff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
          lring.position.y = 0.3;
          lring.scale.setScalar(5.2);
          lg.add(lring);
          lg.position.copy(lp);
          lg.quaternion.setFromUnitVectors(UP_Y, lup);
          this.root.add(lg);
          shrine.locks.push({ pos: lp, up: lup, hp: 2, alive: true, group: lg, crystal });
        });
      } else if (spec.kind === 'volcano') {
        // 3 Red-Hot Shore Lava Vents arranged in a crescent
        const t2 = new THREE.Vector3().crossVectors(up, tangent).normalize();
        const beam = new THREE.Mesh(
          BEAM_GEO,
          new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
        );
        beam.position.y = 36;
        shrine.group.add(beam);
        [-1, 0, 1].forEach((k) => {
          const vp = new THREE.Vector3();
          offsetSurfacePoint(pos, up, tangent, k * 9.5, t2, Math.abs(k) * 3.5, vp);
          const vup = isBoardMode() ? UP_Y.clone() : vp.clone().normalize();
          if (!isBoardMode()) vp.copy(vup).multiplyScalar(getPlanetRadius());
          const vg = new THREE.Group();
          const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.5, 2.8, 7), toonMat(0x3a2a28, { surface: 'stone' }));
          cone.position.y = 1.2;
          addInkEdges(cone, 28);
          const glowMat = new THREE.MeshBasicMaterial({ color: 0xff5a00, toneMapped: false });
          const glow = new THREE.Mesh(new THREE.SphereGeometry(1.15, 10, 8), glowMat);
          glow.position.y = 2.6;
          const vring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: 0xff5a00, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
          vring.position.y = 0.34;
          vring.scale.setScalar(7.0);
          vg.add(cone, glow, vring);
          vg.position.copy(vp);
          vg.quaternion.setFromUnitVectors(UP_Y, vup);
          this.root.add(vg);
          shrine.vents.push({ pos: vp, up: vup, doused: false, group: vg, glow, glowMat, vring });
        });
      }

      setSurfaceQuaternion(up, tangent, _tmpQuat);
      shrine.group.position.copy(pos);
      shrine.group.quaternion.copy(_tmpQuat);
      this.root.add(shrine.group);
      this.shrines.push(shrine);
    });

    this._seedPuzzleMonsters(true);
    // Light pirate patrol for juicy Bomb Fish bowling strikes
    for (let i = 0; i < 3; i++) {
      const sh = this.shrines[i % this.shrines.length];
      this.spawnEnemyShip?.(this._sampleNear(sh.pos, 18, 30), false);
    }
  }

  _sampleNear(centerPos, minDist, maxDist, returnDir = false) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = board ? UP_Y.clone() : centerPos.clone().normalize();
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const out = new THREE.Vector3();
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = minDist + Math.random() * Math.max(4, maxDist - minDist);
      offsetSurfacePoint(centerPos, up, t1, Math.cos(a) * dist, t2, Math.sin(a) * dist, out);
      let safe = true;
      for (const isl of CRAZY_ISLANDS) {
        const ip = board
          ? _tmpVec.set((isl.boardFrac?.[0] || 0) * getBoardHalfSize(), 0, (isl.boardFrac?.[1] || 0) * getBoardHalfSize())
          : _tmpVec.copy(isl.dir).multiplyScalar(R);
        if (worldSurfaceDistance(out, ip) < (isl.radius || 12) + 7) {
          safe = false;
          break;
        }
      }
      if (safe) break;
    }
    return returnDir && !board ? out.clone().normalize() : out;
  }

  _configureBombFishAsToy(bf) {
    if (!bf) return;
    bf.onWakeDamage = (fish) => {
      if (!fish.alive || fish.bowlState) return true;
      if (fish.dizzyBellyUp) {
        // Shooting an already-dizzy Bomb Fish bowls it straight away from the player!
        const dir = this._playerRef
          ? worldTangentDirection(this._playerRef.position, fish.up, fish.position, new THREE.Vector3())
          : fish.forward.clone();
        this.launchBowledBombFish(fish, dir || fish.forward);
      } else {
        this.flipBombFishDizzy(fish);
      }
      return true;
    };
  }

  _seedPuzzleMonsters(initial = false) {
    if (!this.monsters) return;
    const vault = this.shrines.find((s) => s.kind === 'vault' && !s.awakened);
    if (vault && (this.monsters.bombFish?.filter((b) => b.alive).length || 0) < 3) {
      const need = 3 - (this.monsters.bombFish?.filter((b) => b.alive).length || 0);
      for (let i = 0; i < need; i++) {
        const bf = this.monsters.spawnBombFish(this._sampleNear(vault.pos, 10, 22, true), false);
        this._configureBombFishAsToy(bf);
      }
    }
    const lh = this.shrines.find((s) => s.kind === 'lighthouse' && !s.awakened);
    if (lh && !this.towedEel && (this.monsters.electricEels?.filter((e) => e.alive).length || 0) < 2) {
      const need = 2 - (this.monsters.electricEels?.filter((e) => e.alive).length || 0);
      for (let i = 0; i < need; i++) {
        this.monsters.spawnElectricEel(this._sampleNear(lh.pos, 12, 26, true));
      }
    }
    const gate = this.shrines.find((s) => s.kind === 'irongate' && !s.awakened);
    if (gate && (this.monsters.sawSharks?.filter((s) => s.alive).length || 0) < 2) {
      const need = 2 - (this.monsters.sawSharks?.filter((s) => s.alive).length || 0);
      for (let i = 0; i < need; i++) {
        this.monsters.spawnSawShark(this._sampleNear(gate.pos, 14, 26, true));
      }
    }
    const bell = this.shrines.find((s) => s.kind === 'bellreef' && !s.awakened);
    if (bell && initial) {
      const bf = this.monsters.spawnBombFish(this._sampleNear(bell.pos, 10, 20, true), false);
      this._configureBombFishAsToy(bf);
    }
  }

  registerCannonShot() {
    if (!this.active) return;
    this.cannonShotsFired += 1;
  }

  flipBombFishDizzy(bf) {
    if (!bf || !bf.alive || bf.bowlState) return;
    const dur = Math.max(3.0, Number(BASE_SHIP_STATS.wakeDizzySec ?? 7.5));
    bf.dizzyBellyUp = true;
    bf.stunTimer = dur;
    if (bf.stunVisual) bf.stunVisual.visible = true;
    sound.playWakeDizzy?.();
    if (!this._dizzyHintShown) {
      this._dizzyHintShown = true;
      this.onToast?.('🎳 BOMB FISH DIZZY — RAM OR SHOOT IT TO BOWL LIKE A SHELL!', '#fde047');
    }
  }

  launchBowledBombFish(bf, dir) {
    if (!bf || !bf.alive || bf.bowlState) return;
    const bowlDir = dir ? dir.clone().normalize() : bf.forward.clone().normalize();
    const baseSpd = Math.max(16, Number(BASE_SHIP_STATS.wakeBowlSpeed ?? 36.0));
    const speed = baseSpd * (this.megaBounceUnlocked ? 1.25 : 1.0);
    const maxDist = this.megaBounceUnlocked ? 78 : 58;
    sound.playWakeBowlKick?.();
    this.combat?.spawnNeonRing?.(bf.position, 0.8, 6.5, 0xfde047, 0.85, 0.36);

    bf.bowlState = {
      dir: bowlDir,
      speed,
      traveled: 0,
      maxDist,
      onStep: (fish) => {
        // 1. Check Cracked Vault
        const vault = this.shrines.find((s) => s.kind === 'vault' && !s.awakened);
        if (vault && worldSurfaceDistance(fish.position, vault.pos) <= 11.5) {
          this.bowlStrikes += 1;
          this.combat?.spawnNeonBurst?.(vault.pos, 0xfb923c, 16);
          this._awakenShrine(vault);
          return true;
        }
        // 2. Check Bell Reef Crystal Locks
        const bell = this.shrines.find((s) => s.kind === 'bellreef' && !s.awakened);
        if (bell) {
          for (const lk of bell.locks) {
            if (lk.alive && worldSurfaceDistance(fish.position, lk.pos) <= 8.5) {
              this.bowlStrikes += 1;
              this._breakBellLock(bell, lk);
              return true;
            }
          }
        }
        // 3. Check Storm Kraken Boss
        if (this.phase === 'kraken_boss' && this.boss?.alive) {
          if (worldSurfaceDistance(fish.position, this.boss.position) <= fish.radius + this.boss.radius + 3.2) {
            this.bowlStrikes += 1;
            this._damageBossHeart('🎳 BOMB FISH CROWN STRIKE!');
            return true;
          }
        }
        // 4. Check Enemy Yellow Ships (STRIKE!)
        for (const s of this.getShips?.() || []) {
          if (!s.alive || s.team === 'blue') continue;
          if (worldSurfaceDistance(fish.position, s.position) <= fish.radius + s.radius + 2.4) {
            this.bowlStrikes += 1;
            this.onToast?.('🎳 STRIKE!!', '#fde047');
            const sunk = s.takeDamage(95);
            if (sunk) this.combat?.notifyExternalShipSink?.(s, this._playerRef);
            return true;
          }
        }
        return false;
      },
    };
  }

  onMonsterSplashed(entity) {
    if (!this.active || !entity) return;
    if (entity.type === 'smallBombFish' || entity.type === 'largeBombFish') {
      this._configureBombFishAsToy(entity);
      this.flipBombFishDizzy(entity);
    } else if (entity.type === 'electricEel' && !this.towedEel && this._playerRef?.alive) {
      this._catchEelOnTow(entity);
    }
  }

  _catchEelOnTow(eel) {
    if (!eel || !eel.alive || this.towedEel || !this._playerRef) return;
    eel.alive = false;
    eel.deactivate?.();
    const towDur = Math.max(10, Number(BASE_SHIP_STATS.wakeEelTowSec ?? 28.0));

    // Build wriggling glowing towed Eel mesh + crackling tether line
    const g = new THREE.Group();
    const segs = [];
    const segMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.75 - i * 0.1, 8, 8), segMat);
      m.position.set(0, 0.9, -i * 1.15);
      g.add(m);
      segs.push(m);
    }
    const R = getPlanetRadius();
    const pos = this._playerRef.position.clone().addScaledVector(this._playerRef.forward, -5.2);
    const up = isBoardMode() ? UP_Y.clone() : pos.clone().normalize();
    if (!isBoardMode()) pos.copy(up).multiplyScalar(R);
    g.position.copy(pos);
    this.root.add(g);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([this._playerRef.position.clone(), pos.clone()]);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(lineGeo, lineMat);
    this.root.add(line);

    this.towedEel = { pos, up, timeLeft: towDur, maxTime: towDur, zapCooldown: 0 };
    this.towedEelMesh = { group: g, segs };
    this.towedEelLine = line;

    sound.playWakeDizzy?.();
    this.onToast?.('⚡ EEL LASSOED! TOW IT TO DARK LIGHTHOUSE POINT!', '#22d3ee');
  }

  _clearTowedEel() {
    if (this.towedEelMesh) {
      this.root.remove(this.towedEelMesh.group);
      disposeGroup(this.towedEelMesh.group);
      this.towedEelMesh = null;
    }
    if (this.towedEelLine) {
      this.root.remove(this.towedEelLine);
      this.towedEelLine.geometry.dispose();
      this.towedEelLine.material.dispose();
      this.towedEelLine = null;
    }
    this.towedEel = null;
  }

  _spawnBolt(fromPos, toPos, colorHex = 0x22d3ee, duration = 0.35) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      _tmpVec.lerpVectors(fromPos, toPos, t);
      if (!board) _tmpVec.normalize().multiplyScalar(R);
      const up = board ? UP_Y : _tmpUp.copy(_tmpVec).normalize();
      const lift = 1.8 + Math.sin(t * Math.PI) * 5.2;
      const p = _tmpVec.clone().addScaledVector(up, lift);
      if (i > 0 && i < 6) {
        const tan = arbitraryTangent(up);
        const side = _tmpVec2.crossVectors(up, tan).normalize();
        p.addScaledVector(tan, (Math.random() - 0.5) * 2.0).addScaledVector(side, (Math.random() - 0.5) * 2.0);
      }
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 1.0, toneMapped: false });
    const line = new THREE.Line(geo, mat);
    this.root.add(line);
    this.bolts.push({ line, age: 0, maxAge: duration });
  }

  onDirectHit(hitPos) {
    if (!this.active || !hitPos) return false;
    const gate = this.shrines.find((s) => s.kind === 'irongate' && !s.awakened);
    if (gate && worldSurfaceDistance(hitPos, gate.pos) <= 9.5) {
      sound.playWakeGateSlice?.();
      this.onToast?.('🛡️ TOO THICK FOR CANNONS — BAIT A SAW SHARK INTO THE CHAINS!', '#f43f5e');
      return true;
    }
    const bell = this.shrines.find((s) => s.kind === 'bellreef' && !s.awakened);
    if (bell) {
      for (const lk of bell.locks) {
        if (lk.alive && worldSurfaceDistance(hitPos, lk.pos) <= 5.5) {
          lk.hp -= 1;
          if (lk.hp <= 0) this._breakBellLock(bell, lk);
          else this.combat?.spawnNeonBurst?.(lk.pos, 0x38f8ff, 8);
          return true;
        }
      }
    }
    return false;
  }

  onPlayerBlast(impactPos, blastRadius, baseDamage) {
    if (!this.active || !impactPos) return;
    // Also allow cannon blasts near Bomb Fish to flip or bowl them!
    for (const bf of this.monsters?.bombFish || []) {
      if (!bf.alive || bf.bowlState) continue;
      if (worldSurfaceDistance(impactPos, bf.position) <= blastRadius + bf.radius + 2.0) {
        this._configureBombFishAsToy(bf);
        if (bf.dizzyBellyUp) {
          const dir = worldTangentDirection(impactPos, bf.up, bf.position, _tmpFwd);
          this.launchBowledBombFish(bf, dir || bf.forward);
        } else {
          this.flipBombFishDizzy(bf);
        }
      }
    }
    // Bell reef crystal locks take blast damage
    const bell = this.shrines.find((s) => s.kind === 'bellreef' && !s.awakened);
    if (bell) {
      for (const lk of bell.locks) {
        if (lk.alive && worldSurfaceDistance(impactPos, lk.pos) <= blastRadius + 3.8) {
          lk.hp -= 1;
          if (lk.hp <= 0) this._breakBellLock(bell, lk);
          else this.combat?.spawnNeonBurst?.(lk.pos, 0x38f8ff, 6);
        }
      }
    }
    // Sustained cannon fallback on Kraken when exposed
    if (this.phase === 'kraken_boss' && this.boss?.alive) {
      if (worldSurfaceDistance(impactPos, this.boss.position) <= blastRadius + this.boss.radius + 1.5) {
        this.bossCannonDmgAccum += baseDamage * (this.krakenCooledTimer > 0 ? 1.5 : 0.6);
        if (this.bossCannonDmgAccum >= 110) {
          this.bossCannonDmgAccum = 0;
          this._damageBossHeart('💥 KRAKEN HEART SHATTERED!');
        }
      }
    }
  }

  onPlayerDriftSplash(player, pos, radius) {
    if (!this.active || !player?.alive || !pos) return;
    const vol = this.shrines.find((s) => s.kind === 'volcano' && !s.awakened);
    if (vol) {
      for (const v of vol.vents) {
        if (v.doused) continue;
        if (worldSurfaceDistance(pos, v.pos) <= Math.max(16, radius + 9.5)) {
          v.doused = true;
          this.ventsDoused += 1;
          v.glowMat.color.setHex(0x34d399);
          v.vring.material.color.setHex(0x34d399);
          sound.playWakeSteamHiss?.();
          this.combat?.spawnNeonBurst?.(v.pos, 0xe2f8ff, 12);
          const doneCount = vol.vents.filter((x) => x.doused).length;
          if (doneCount >= vol.vents.length) {
            this._awakenShrine(vol);
          } else {
            this.onToast?.(`💨 VENT COOLED (${doneCount}/${vol.vents.length})!`, '#34d399');
          }
        }
      }
    }
    if (this.phase === 'kraken_boss' && this.boss?.alive) {
      if (worldSurfaceDistance(pos, this.boss.position) <= Math.max(16, radius + 10)) {
        this.krakenCooledTimer = 8.0;
        this.boss.applyStun?.(3.2);
        sound.playWakeSteamHiss?.();
        this.onToast?.('💦 KRAKEN COOLED & STUNNED — STRIKE NOW!', '#67e8f9');
      }
    }
  }

  _breakBellLock(bell, lock) {
    if (!lock.alive) return;
    lock.alive = false;
    this.root.remove(lock.group);
    disposeGroup(lock.group);
    sound.playWakeGateSlice?.();
    this.combat?.spawnNeonBurst?.(lock.pos, 0x38f8ff, 12);
    const left = bell.locks.filter((l) => l.alive).length;
    if (left === 0) {
      this._awakenShrine(bell);
    } else {
      this.onToast?.(`🔔 CRYSTAL LOCK SHATTERED! (${left} LEFT)`, '#fde047');
    }
  }

  _spawnJetHoops() {
    for (const h of this.hoops) {
      this.root.remove(h.group);
      disposeGroup(h.group);
    }
    this.hoops = [];
    const R = getPlanetRadius();
    for (let i = 0; i < 5; i++) {
      const refSh = this.shrines[i % this.shrines.length];
      const pos = this._sampleNear(refSh.pos, 22, 42);
      const up = isBoardMode() ? UP_Y.clone() : pos.clone().normalize();
      if (!isBoardMode()) pos.copy(up).multiplyScalar(R);
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0x38f8ff, transparent: true, opacity: 0.9, toneMapped: false });
      const hoop = new THREE.Mesh(HOOP_GEO, mat);
      hoop.position.y = 3.2;
      g.add(hoop);
      setSurfaceQuaternion(up, arbitraryTangent(up), _tmpQuat);
      g.position.copy(pos);
      g.quaternion.copy(_tmpQuat);
      this.root.add(g);
      this.hoops.push({ pos, up, group: g, hoop, cooldown: 0 });
    }
  }

  _awakenShrine(shrine) {
    if (!shrine || shrine.awakened) return;
    shrine.awakened = true;
    this.awakenedCount += 1;
    this.targetSunProgress = Math.min(0.85, (this.awakenedCount / 5) * 0.85);

    sound.playWakeIslandAwaken?.(this.awakenedCount);
    this.combat?.shake?.(0.5);
    this.combat?.spawnNeonRing?.(shrine.pos, 1.5, 22, shrine.hex, 0.95, 0.8);
    this.combat?.spawnNeonBurst?.(shrine.pos, 0xfde047, 16);

    // Replace dark obstacle with joyful Townscaper Festival Shore Cluster!
    this.root.remove(shrine.group);
    disposeGroup(shrine.group);
    for (const v of shrine.vents) {
      this.root.remove(v.group);
      disposeGroup(v.group);
    }
    shrine.vents = [];
    for (const lk of shrine.locks) {
      this.root.remove(lk.group);
      disposeGroup(lk.group);
    }
    shrine.locks = [];

    const fest = buildFestivalCluster(shrine.hex);
    fest.group.position.copy(shrine.pos);
    fest.group.quaternion.setFromUnitVectors(UP_Y, shrine.up);
    this.root.add(fest.group);
    shrine.festival = fest;

    // Apply joyful world toy reward!
    if (shrine.kind === 'vault') {
      this.megaBounceUnlocked = true;
    } else if (shrine.kind === 'lighthouse') {
      this._spawnJetHoops();
    } else if (shrine.kind === 'volcano' && this._playerRef) {
      this._playerRef.levels.splashShield = Math.min(8, (this._playerRef.levels.splashShield || 1) + 2);
      this._playerRef.neonBoostRechargeRate = 0.22;
    } else if (shrine.kind === 'irongate') {
      this.harborSupportUnlocked = true;
    } else if (shrine.kind === 'bellreef' && this._playerRef) {
      this._playerRef.maxHp += 40;
      this._playerRef.baseMaxHp += 40;
      this._playerRef.hp = this._playerRef.maxHp;
      this._playerRef._updateHealthBar?.();
      this._playerRef._updateEnergyRing?.();
    }

    this.onToast?.(`☀️ ${shrine.islandName.toUpperCase()} AWAKENED (${this.awakenedCount}/5)! ${shrine.perk}`, '#fde047');

    if (this.awakenedCount >= 5 && this.phase === 'awakening') {
      this._startStormKraken();
    }
  }

  wakeNextShrineForDebug() {
    const next = this.shrines.find((s) => !s.awakened);
    if (next) {
      this._awakenShrine(next);
      return true;
    }
    if (this.phase === 'kraken_boss' && this.boss?.alive) {
      this.bossHeartCooldown = 0;
      this._damageBossHeart('☀️ DEBUG CROWN STRIKE!');
      return true;
    }
    return false;
  }

  _startStormKraken() {
    this.phase = 'kraken_boss';
    this.bossHearts = 3;
    this.bossHeartCooldown = 0;
    this.bossCannonDmgAccum = 0;
    this.krakenCooledTimer = 0;
    sound.playNeonBossRoar?.();

    const refPos = this._playerRef?.position || new THREE.Vector3(0, getPlanetRadius(), 0);
    const spawnPt = this._sampleNear(refPos, 30, 44, true);
    const boss = this.monsters?.spawnOctopus?.(spawnPt, {
      isAlpha: true,
      scale: 1.85,
      hpMult: 6.0,
      speedMult: 1.08,
    });
    this.boss = boss || null;
    if (boss?.mesh) {
      const halo = new THREE.Group();
      halo.position.y = 5.6;
      const crown = new THREE.Mesh(
        new THREE.TorusGeometry(4.8, 0.28, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0xfde047, toneMapped: false })
      );
      crown.rotation.x = Math.PI / 2;
      halo.add(crown);
      boss.mesh.add(halo);
      this.bossHalo = halo;
    }
    this._spawnBossToys();
    this.onToast?.('🐙 STORM KRAKEN AWAKENS! USE SPLASHES, BOMB FISH & SAW SHARKS (3 HEARTS)!', '#fde047');
  }

  _spawnBossToys() {
    if (!this.boss?.alive || !this.monsters) return;
    if ((this.monsters.bombFish?.filter((b) => b.alive).length || 0) < 2) {
      const bf = this.monsters.spawnBombFish(this._sampleNear(this.boss.position, 14, 24, true), false);
      this._configureBombFishAsToy(bf);
    }
    if ((this.monsters.sawSharks?.filter((s) => s.alive).length || 0) < 1) {
      this.monsters.spawnSawShark(this._sampleNear(this.boss.position, 16, 26, true));
    }
  }

  _damageBossHeart(msg) {
    if (this.phase !== 'kraken_boss' || !this.boss?.alive || this.bossHeartCooldown > 0) return;
    this.bossHearts = Math.max(0, this.bossHearts - 1);
    this.bossHeartCooldown = 1.6;
    this.bossCannonDmgAccum = 0;
    this.combat?.shake?.(0.65);
    this.combat?.spawnNeonBurst?.(this.boss.position, 0xfde047, 16);
    sound.playWakeIslandAwaken?.(3 - this.bossHearts + 2);
    if (this.bossHearts <= 0) {
      this.boss.alive = false;
      if (this.bossHalo?.parent) this.bossHalo.parent.remove(this.bossHalo);
      disposeGroup(this.bossHalo);
      this.bossHalo = null;
      this.boss = null;
      this._triggerVictory();
    } else {
      this.boss.applyStun?.(2.6);
      this.onToast?.(`${msg} (${'❤️'.repeat(this.bossHearts)} LEFT)`, '#fde047');
      this._spawnBossToys();
    }
  }

  _triggerVictory() {
    this.phase = 'victory';
    this.targetSunProgress = 1.0;
    this.worldSunProgress = 1.0;
    this.environment?.setWakeProgress?.(1.0);
    this.post?.setWakeSunlight?.(1.0);
    sound.playWakeMedalChime?.();
    if (this._playerRef) {
      this.combat?.spawnNeonBurst?.(this._playerRef.position, 0xfde047, 22);
      this.combat?.spawnNeonRing?.(this._playerRef.position, 2.0, 28, 0x38f8ff, 0.95, 0.95);
    }

    const medals = [WAKE_MEDALS[0]]; // Sunbringer
    if (this.bowlStrikes >= 2) medals.push(WAKE_MEDALS[1]);
    if (this.eelsDelivered >= 1) medals.push(WAKE_MEDALS[2]);
    if (this.gatesSliced >= 1) medals.push(WAKE_MEDALS[3]);
    if (this.ventsDoused >= 3) medals.push(WAKE_MEDALS[4]);
    if (this.cannonShotsFired === 0) medals.push(WAKE_MEDALS[5]);
    if (this.voyageTimeSec < 300) medals.push(WAKE_MEDALS[6]);
    this.earnedMedals = medals;
    this.onVictory?.(medals);
  }

  getTotalTricks() {
    return this.bowlStrikes + this.eelsDelivered + this.gatesSliced + this.ventsDoused;
  }

  update(dt, time, player, ships, monsters) {
    if (!this.active || !player?.alive) return;
    if (this.phase !== 'victory') this.voyageTimeSec += dt;

    // Smooth storm-to-sunshine planetary transformation!
    if (Math.abs(this.worldSunProgress - this.targetSunProgress) > 0.002) {
      this.worldSunProgress += (this.targetSunProgress - this.worldSunProgress) * Math.min(1, dt * 1.4);
      this.environment?.setWakeProgress?.(this.worldSunProgress);
      this.post?.setWakeSunlight?.(this.worldSunProgress);
    }

    // Ensure all live BombFish use the Nintendo dizzy-flip hook
    for (const bf of monsters?.bombFish || []) {
      if (bf.alive && !bf.onWakeDamage) this._configureBombFishAsToy(bf);
    }

    // Animate shrines & awakened festival windmills
    for (const s of this.shrines) {
      if (s.awakened && s.festival?.rotor) {
        s.festival.rotor.rotation.z = time * 1.8;
      } else if (!s.awakened) {
        if (s.refs?.ring) {
          const p = 1 + Math.sin(time * 3.0 + s.islandIdx) * 0.04;
          s.refs.ring.scale.setScalar((s.kind === 'lighthouse' ? 16 : s.kind === 'bellreef' ? 12.5 : 11.5) * p);
        }
        if (s.kind === 'bellreef') {
          for (const lk of s.locks) {
            if (lk.alive) lk.crystal.rotation.y = time * 2.2;
          }
        }
      }
    }

    // Ramming a dizzy Bomb Fish bowls it straight along ship heading!
    for (const bf of monsters?.bombFish || []) {
      if (!bf.alive || bf.bowlState || !bf.dizzyBellyUp) continue;
      if (worldSurfaceDistance(player.position, bf.position) <= player.radius + bf.radius + 2.8) {
        this.launchBowledBombFish(bf, player.forward);
      }
    }

    // Wild Electric Eel catching onto tow rope (leaping midpoint or stunned)
    if (!this.towedEel) {
      for (const eel of monsters?.electricEels || []) {
        if (!eel.alive) continue;
        if (eel.state === 'leap' || eel.stunTimer > 0) {
          if (worldSurfaceDistance(player.position, eel.position) <= 10.5) {
            this._catchEelOnTow(eel);
            break;
          }
        }
      }
    } else {
      // Towed Electric Eel elastic surface follow
      const te = this.towedEel;
      te.timeLeft -= dt;
      if (te.zapCooldown > 0) te.zapCooldown -= dt;
      const desired = player.position.clone().addScaledVector(player.forward, -5.6);
      const R = getPlanetRadius();
      if (isBoardMode()) {
        te.pos.lerp(desired, Math.min(1, dt * 6.5));
        te.pos.y = 0;
      } else {
        te.pos.lerp(desired, Math.min(1, dt * 6.5));
        te.up.copy(te.pos).normalize();
        te.pos.copy(te.up).multiplyScalar(R);
      }
      if (this.towedEelMesh) {
        setSurfaceQuaternion(te.up, player.forward, _tmpQuat);
        this.towedEelMesh.group.position.copy(te.pos);
        this.towedEelMesh.group.quaternion.copy(_tmpQuat);
        this.towedEelMesh.segs.forEach((seg, i) => {
          seg.position.x = Math.sin(time * 9.0 + i * 0.9) * 0.45;
          seg.position.y = 0.85 + Math.cos(time * 7.0 + i) * 0.25;
        });
      }
      if (this.towedEelLine) {
        const arr = this.towedEelLine.geometry.attributes.position.array;
        arr[0] = player.position.x;
        arr[1] = player.position.y + 1.2;
        arr[2] = player.position.z;
        arr[3] = te.pos.x;
        arr[4] = te.pos.y + 1.0;
        arr[5] = te.pos.z;
        this.towedEelLine.geometry.attributes.position.needsUpdate = true;
      }
      // Power up Dark Lighthouse Point!
      const lh = this.shrines.find((s) => s.kind === 'lighthouse' && !s.awakened);
      if (lh && worldSurfaceDistance(player.position, lh.pos) <= 16.5) {
        this._spawnBolt(te.pos, lh.pos, 0x22d3ee, 0.55);
        this.eelsDelivered += 1;
        this._clearTowedEel();
        this._awakenShrine(lh);
      } else if (te.zapCooldown <= 0) {
        // Zap pursuing enemy ships or Kraken!
        for (const s of ships || []) {
          if (s.alive && s.team === 'yellow' && worldSurfaceDistance(te.pos, s.position) <= 9.0) {
            te.zapCooldown = 1.6;
            s.applyStun?.(2.5, { electric: true });
            s.takeDamage(22);
            this._spawnBolt(te.pos, s.position, 0x22d3ee, 0.28);
            sound.playNeonChainLightning?.();
            break;
          }
        }
        if (this.phase === 'kraken_boss' && this.boss?.alive && worldSurfaceDistance(te.pos, this.boss.position) <= 11.5) {
          te.zapCooldown = 3.0;
          this.boss.applyStun?.(3.2);
          this._spawnBolt(te.pos, this.boss.position, 0xfde047, 0.36);
          sound.playNeonChainLightning?.();
          this.bossCannonDmgAccum += 60;
        }
      }
      if (this.towedEel && te.timeLeft <= 0) {
        this._clearTowedEel();
        this.onToast?.('⚡ EEL SLIPPED FREE!', '#94a3b8');
      }
    }

    // Saw Shark rockets slicing Iron Gate, Bell Locks, or Kraken!
    for (const ss of monsters?.sawSharks || []) {
      if (!ss.alive || ss.state !== 'rocket') continue;
      const gate = this.shrines.find((s) => s.kind === 'irongate' && !s.awakened);
      if (gate && worldSurfaceDistance(ss.position, gate.pos) <= 11.5) {
        this.gatesSliced += 1;
        ss.alive = false;
        sound.playWakeGateSlice?.();
        this.combat?.spawnNeonBurst?.(gate.pos, 0xf43f5e, 16);
        this._awakenShrine(gate);
        continue;
      }
      const bell = this.shrines.find((s) => s.kind === 'bellreef' && !s.awakened);
      if (bell) {
        for (const lk of bell.locks) {
          if (lk.alive && worldSurfaceDistance(ss.position, lk.pos) <= 8.5) {
            ss.alive = false;
            this._breakBellLock(bell, lk);
            break;
          }
        }
      }
      if (this.phase === 'kraken_boss' && this.boss?.alive && worldSurfaceDistance(ss.position, this.boss.position) <= this.boss.radius + 4.5) {
        ss.alive = false;
        sound.playWakeGateSlice?.();
        this._damageBossHeart('🦈 SAW SHARK ARMOR SLICE!');
      }
    }

    // Jet Slipstream Hoops
    for (const h of this.hoops) {
      if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
      h.hoop.rotation.z = time * 1.4;
      h.hoop.visible = h.cooldown <= 0;
      if (h.cooldown <= 0 && worldSurfaceDistance(player.position, h.pos) <= 6.8) {
        h.cooldown = 10.0;
        player.addBoostGauge?.(1.0);
        player.speed = Math.max(player.speed, player.getMaxSpeed() * 1.85);
        sound.playNeonCombo?.(5);
        this.combat?.spawnNeonBurst?.(h.pos, 0x38f8ff, 8);
        this.onToast?.('🌊 SLIPSTREAM SURGE!', '#38f8ff');
      }
    }

    // Friendly Harbor Mortar Support once Iron Gate is awakened
    if (this.harborSupportUnlocked) {
      this.harborSupportTimer -= dt;
      if (this.harborSupportTimer <= 0) {
        this.harborSupportTimer = 6.5;
        const target = (ships || []).find(
          (s) => s.alive && s.team === 'yellow' && worldSurfaceDistance(s.position, player.position) <= 44
        );
        if (target) {
          this._spawnBolt(player.position, target.position, 0xfde047, 0.3);
          const sunk = target.takeDamage(32);
          if (sunk) this.combat?.notifyExternalShipSink?.(target, player);
        }
      }
    }

    // Respawn puzzle monsters near sleeping islands
    this.monsterRespawnTimer -= dt;
    if (this.monsterRespawnTimer <= 0) {
      this.monsterRespawnTimer = 4.5;
      if (this.phase === 'awakening') this._seedPuzzleMonsters(false);
    }

    // Storm Kraken boss update
    if (this.phase === 'kraken_boss') {
      if (this.bossHeartCooldown > 0) this.bossHeartCooldown = Math.max(0, this.bossHeartCooldown - dt);
      if (this.krakenCooledTimer > 0) this.krakenCooledTimer = Math.max(0, this.krakenCooledTimer - dt);
      if (this.boss?.alive && this.bossHalo) {
        this.bossHalo.rotation.y = time * 1.8;
      } else if (!this.boss || !this.boss.alive) {
        this._triggerVictory();
      }
      this.bossToyTimer -= dt;
      if (this.bossToyTimer <= 0 && this.boss?.alive) {
        this.bossToyTimer = 8.5;
        this._spawnBossToys();
      }
    }

    // Fade lightning bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.root.remove(b.line);
        b.line.geometry.dispose();
        b.line.material.dispose();
        this.bolts.splice(i, 1);
      } else {
        b.line.material.opacity = 1 - b.age / b.maxAge;
      }
    }
  }

  syncWorldScale() {
    if (!this.active) return;
    const R = getPlanetRadius();
    for (const s of this.shrines) {
      getIslandHarborPose(s.islandIdx, 11.2, s.pos, s.up);
      s.group.position.copy(s.pos);
      s.group.quaternion.setFromUnitVectors(UP_Y, s.up);
      if (s.festival?.group) {
        s.festival.group.position.copy(s.pos);
        s.festival.group.quaternion.setFromUnitVectors(UP_Y, s.up);
      }
    }
    for (const h of this.hoops) {
      if (!isBoardMode()) h.pos.copy(h.up).multiplyScalar(R);
      h.group.position.copy(h.pos);
    }
  }

  getHudState(playerPos = null) {
    let hint = '';
    if (this.phase === 'kraken_boss' && this.boss?.alive) {
      hint = `🐙 STORM KRAKEN ${'❤️'.repeat(this.bossHearts)} · Splash, Bowl Bomb Fish or Bait Saw Shark!`;
    } else if (this.towedEel) {
      hint = `⚡ TOWING EEL (${Math.ceil(this.towedEel.timeLeft)}s) → Sail to Dark Lighthouse Point!`;
    } else if (playerPos) {
      let nearest = null;
      let bestD = 38;
      for (const s of this.shrines) {
        if (s.awakened) continue;
        const d = worldSurfaceDistance(playerPos, s.pos);
        if (d < bestD) {
          bestD = d;
          nearest = s;
        }
      }
      if (nearest) {
        hint =
          nearest.kind === 'vault'
            ? '💣 Splash or Shoot Bomb Fish Dizzy → Ram to Bowl into Vault!'
            : nearest.kind === 'lighthouse'
              ? '⚡ Catch Leaping or Splashed Electric Eel → Tow to Lighthouse!'
              : nearest.kind === 'volcano'
                ? `🌋 Drift Splash (Space + Turn) near Lava Vents (${nearest.vents.filter((v) => v.doused).length}/3)!`
                : nearest.kind === 'irongate'
                  ? '🦈 Bait a Saw Shark to Rocket into the Iron Sea-Gate!'
                  : `🔔 Break ${nearest.locks.filter((l) => l.alive).length} Crystal Locks with Toys or Cannons!`;
      }
    }
    return {
      awakened: this.awakenedCount,
      total: 5,
      tricks: this.getTotalTricks(),
      timeSec: this.voyageTimeSec,
      towingEelSec: this.towedEel ? Math.ceil(this.towedEel.timeLeft) : 0,
      isBoss: this.phase === 'kraken_boss',
      hint,
    };
  }

  getRadarData() {
    return {
      shrines: this.shrines.map((s) => ({ pos: s.pos, up: s.up, color: s.awakened ? '#fde047' : s.color, awakened: s.awakened })),
      hoops: this.hoops.map((h) => ({ pos: h.pos, up: h.up, ready: h.cooldown <= 0 })),
      boss: this.boss?.alive ? { pos: this.boss.position, up: this.boss.up } : null,
    };
  }

  getEdgeTargets(playerPos) {
    const out = [];
    if (!playerPos) return out;
    if (this.phase === 'kraken_boss' && this.boss?.alive) {
      out.push({
        kind: 'crazyTarget',
        pos: this.boss.position,
        label: '🐙 KRAKEN',
        color: '#fde047',
        dist: worldSurfaceDistance(playerPos, this.boss.position),
      });
      return out;
    }
    for (const s of this.shrines) {
      if (s.awakened) continue;
      out.push({
        kind: 'crazyTarget',
        pos: s.pos,
        label: `${s.icon} ${s.label}`,
        color: s.color,
        dist: worldSurfaceDistance(playerPos, s.pos),
      });
    }
    return out;
  }
}
