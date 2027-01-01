import * as THREE from 'three';
import { BASE_SHIP_STATS, isEnemyUnlocked } from '../config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
  arbitraryTangent,
  offsetSurfacePoint,
  computeBlastFalloff,
} from '../planet.js';
import { sound } from '../audio.js';
import { getFoamPuffTexture } from '../wakeVfx.js';
import { UP_Y, _tmpRepel } from './shared.js';
import {
  normalizeMonsterLootConfig,
  getMonsterJewelryRule,
  getEntityGemRate,
} from '../modes/modeConfigs.js';
import { BombFish } from './bombFish.js';
import { FishSchool, planFishSchoolIntercept } from './fishSchool.js';
import { Octopus } from './octopus.js';
import { ElectricEel } from './electricEel.js';
import { SawShark } from './sawShark.js';
import { BulletTurtlePack } from './bulletTurtle.js';

const _mPuffMat4 = new THREE.Matrix4();
const _mPuffPos = new THREE.Vector3();
const _mPuffQuat = new THREE.Quaternion();
const _mPuffRotQ = new THREE.Quaternion();
const _mPuffScale = new THREE.Vector3();

const MONSTER_TRAIL_VERT = /* glsl */ `
  attribute float aPuffAlpha;
  attribute vec3 aPuffColor;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    vAlpha = aPuffAlpha;
    vColor = aPuffColor;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const MONSTER_TRAIL_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    if (vAlpha <= 0.005) discard;
    vec4 tex = texture2D(uMap, vUv);
    float a = tex.a * vAlpha;
    if (a <= 0.01) discard;
    gl_FragColor = vec4(tex.rgb * vColor, a);
  }
`;

/**
 * Coordinates all sea monster types across both the Isometric Diorama Board and Spherical Ocean Planet!
 */
export class MonsterManager {
  constructor(scene, itemManager, onMonsterKilled, onToast) {
    this.scene = scene;
    this.itemManager = itemManager;
    this.onMonsterKilled = onMonsterKilled;
    this.onToast = onToast;

    this.bombFish = [];
    this.fishSchools = [];
    this.octopuses = [];
    this.electricEels = [];
    this.sawSharks = [];
    this.bulletTurtles = [];

    // Reusable object pools (avoids rebuilding/disposing monster meshes during fast sailing)
    this.pools = {
      smallBombFish: [],
      largeBombFish: [],
      octopus: [],
      electricEel: [],
      sawShark: [],
      fishSchool: [],
      bulletTurtle: [],
    };
    this.poolCaps = {
      smallBombFish: 40,
      largeBombFish: 20,
      octopus: 14,
      electricEel: 16,
      sawShark: 24,
      fishSchool: 8,
      bulletTurtle: 6,
    };
    this._prewarmQueue = [
      'smallBombFish', 'smallBombFish', 'smallBombFish', 'smallBombFish', 'smallBombFish', 'smallBombFish',
      'largeBombFish', 'largeBombFish', 'largeBombFish',
      'sawShark', 'sawShark', 'sawShark', 'sawShark',
      'octopus', 'octopus',
      'electricEel', 'electricEel',
      'fishSchool', 'fishSchool',
      'bulletTurtle',
    ];

    this.lastBoardHalf = getBoardHalfSize();
    this.schoolTimer = 6.5;
    this.bulletTurtleTimer = 11.5;
    this.bombTimer = 5.0;
    this.eelTimer = 8.0;
    this.sawSharkTimer = 9.5;
    this._nextPackId = 1;
    this.monsterLootConfig = { enabled: false, disableAmbientUpgrades: false };
    this._prizeSpawnCounter = 0;
    this._spawnGen = 1;
    this.onMonsterSplashed = null;

    // Single shared 1-draw-call instanced foam trail pool for all small enemies & monsters
    this.maxTrailPuffs = 380;
    this.trailPuffs = [];
    this.trailGeo = new THREE.PlaneGeometry(1, 1);
    this.trailGeo.rotateX(-Math.PI / 2);
    this.trailAlphas = new Float32Array(this.maxTrailPuffs);
    this.trailColors = new Float32Array(this.maxTrailPuffs * 3);
    this.trailAlphaAttr = new THREE.InstancedBufferAttribute(this.trailAlphas, 1);
    this.trailColorAttr = new THREE.InstancedBufferAttribute(this.trailColors, 3);
    this.trailGeo.setAttribute('aPuffAlpha', this.trailAlphaAttr);
    this.trailGeo.setAttribute('aPuffColor', this.trailColorAttr);
    this.trailMat = new THREE.ShaderMaterial({
      vertexShader: MONSTER_TRAIL_VERT,
      fragmentShader: MONSTER_TRAIL_FRAG,
      uniforms: { uMap: { value: getFoamPuffTexture() } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.trailMesh = new THREE.InstancedMesh(this.trailGeo, this.trailMat, this.maxTrailPuffs);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 3;
    this.trailMesh.count = 0;
    scene.add(this.trailMesh);
  }

  _emitTrailPuff(pos, up, size, maxAge, alpha = 0.8) {
    if (this.trailPuffs.length >= this.maxTrailPuffs) {
      this.trailPuffs.shift();
    }
    this.trailPuffs.push({
      pos: pos.clone(),
      up: (up || UP_Y).clone(),
      size,
      age: 0,
      maxAge,
      alpha,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.6,
    });
  }

  _updateMonsterTrails(dt) {
    const board = isBoardMode();
    const R = getPlanetRadius();

    // Emit small simplified wakes for Bomb Fish, Fish Schools & Octopuses
    for (const bf of this.bombFish) {
      if (!bf.alive || bf.emerge?.state === 'bubbling') continue;
      bf._trailTimer = (bf._trailTimer || 0) - dt;
      if (bf._trailTimer <= 0) {
        bf._trailTimer = bf.isLarge ? 0.085 : 0.11;
        const back = bf.isLarge ? 1.15 : 0.72;
        const side = new THREE.Vector3().crossVectors(bf.up, bf.forward).normalize();
        const lat = (Math.random() - 0.5) * (bf.isLarge ? 1.6 : 0.95);
        const p = bf.position.clone().addScaledVector(bf.forward, -back).addScaledVector(side, lat);
        const up = board ? UP_Y.clone() : p.clone().normalize();
        if (!board) p.copy(up).multiplyScalar(R);
        const size = (bf.isLarge ? 0.72 + Math.random() * 0.36 : 0.44 + Math.random() * 0.24) * 3.0;
        this._emitTrailPuff(p, up, size, bf.isLarge ? 1.65 : 1.25, bf.isLarge ? 0.84 : 0.74);
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      sc._trailTimer = (sc._trailTimer || 0) - dt;
      if (sc._trailTimer <= 0) {
        sc._trailTimer = 0.13;
        for (const f of sc.fish) {
          if (!f.alive || f.emerge?.state === 'bubbling') continue;
          const up = board ? UP_Y.clone() : f.position.clone().normalize();
          const p = board ? f.position.clone() : up.clone().multiplyScalar(R);
          this._emitTrailPuff(p, up, (0.3 + Math.random() * 0.18) * 3.0, 0.95, 0.65);
        }
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive || octo.emerge?.state === 'bubbling') continue;
      octo._trailTimer = (octo._trailTimer || 0) - dt;
      if (octo._trailTimer <= 0) {
        octo._trailTimer = 0.1;
        const up = board ? UP_Y.clone() : octo.position.clone().normalize();
        const t1 = arbitraryTangent(up);
        const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
        const jitter = (Math.random() - 0.5) * 2.6;
        const jitter2 = (Math.random() - 0.5) * 2.6;
        const p = octo.position.clone().addScaledVector(t1, jitter).addScaledVector(t2, jitter2);
        const pUp = board ? UP_Y.clone() : p.clone().normalize();
        if (!board) p.copy(pUp).multiplyScalar(R);
        this._emitTrailPuff(p, pUp, (0.85 + Math.random() * 0.42) * 3.0, 1.75, 0.78);
      }
    }

    for (const ss of this.sawSharks) {
      if (!ss.alive || ss.state === 'submerged' || ss.state === 'bubbling') continue;
      const isRocket = ss.state === 'rocket';
      ss._trailTimer = (ss._trailTimer || 0) - dt;
      if (ss._trailTimer <= 0) {
        ss._trailTimer = isRocket ? 0.035 : 0.12;
        const side = new THREE.Vector3().crossVectors(ss.up, ss.forward).normalize();
        const lat = (Math.random() - 0.5) * (isRocket ? 1.8 : 1.1);
        const p = ss.position.clone().addScaledVector(ss.forward, -2.4).addScaledVector(side, lat);
        const pUp = board ? UP_Y.clone() : p.clone().normalize();
        if (!board) p.copy(pUp).multiplyScalar(R);
        this._emitTrailPuff(
          p,
          pUp,
          (isRocket ? 0.85 + Math.random() * 0.45 : 0.45 + Math.random() * 0.25) * 3.0,
          isRocket ? 1.35 : 0.95,
          isRocket ? 0.92 : 0.62
        );
      }
    }

    for (let i = this.trailPuffs.length - 1; i >= 0; i--) {
      const p = this.trailPuffs[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.trailPuffs.splice(i, 1);
      } else {
        p.rot += p.spin * dt;
      }
    }

    const lift = 0.2;
    const count = this.trailPuffs.length;
    for (let i = 0; i < count; i++) {
      const p = this.trailPuffs[i];
      const t = p.age / p.maxAge;
      const popIn = t < 0.12 ? t / 0.12 : 1.0;
      const sc = p.size * popIn * (1.0 + t * 0.42) * (t > 0.45 ? 1.0 - ((t - 0.45) / 0.55) * 0.65 : 1.0);

      if (board) {
        _mPuffPos.set(p.pos.x, lift, p.pos.z);
        _mPuffQuat.setFromAxisAngle(UP_Y, p.rot);
      } else {
        _mPuffPos.copy(p.up).multiplyScalar(R + lift);
        _mPuffQuat.setFromUnitVectors(UP_Y, p.up);
        _mPuffRotQ.setFromAxisAngle(UP_Y, p.rot);
        _mPuffQuat.multiply(_mPuffRotQ);
      }
      _mPuffScale.set(sc, sc, sc);
      _mPuffMat4.compose(_mPuffPos, _mPuffQuat, _mPuffScale);
      this.trailMesh.setMatrixAt(i, _mPuffMat4);

      const blueT = Math.max(0, Math.min(1, (t - 0.15) / 0.75));
      this.trailColors[i * 3] = 1.0 - blueT * 0.34;
      this.trailColors[i * 3 + 1] = 1.0 - blueT * 0.14;
      this.trailColors[i * 3 + 2] = 1.0;

      this.trailAlphas[i] = popIn * Math.pow(Math.max(0, 1 - t), 2.0) * p.alpha;
    }

    this.trailMesh.count = count;
    if (count > 0) {
      this.trailMesh.instanceMatrix.needsUpdate = true;
      this.trailAlphaAttr.needsUpdate = true;
      this.trailColorAttr.needsUpdate = true;
    }
  }

  syncToPlanetRadius() {
    const curB = getBoardHalfSize();
    const ratio = this.lastBoardHalf > 1 ? curB / this.lastBoardHalf : 1;
    this.lastBoardHalf = curB;
    for (const bf of this.bombFish) bf.syncWorldScale(ratio);
    for (const octo of this.octopuses) octo.syncWorldScale(ratio);
    for (const eel of this.electricEels) eel.syncWorldScale(ratio);
    for (const ss of this.sawSharks) ss.syncWorldScale(ratio);
    for (const bt of this.bulletTurtles) bt.syncWorldScale(ratio);
  }

  spawnWaveMonsters(waveNum, findSafeSpawnPoint, playerRef, spawnScale = 1.0, stage = waveNum) {
    this.lastBoardHalf = getBoardHalfSize();

    // 1. Small Bomb Fish
    if (BASE_SHIP_STATS.enableSmallBombFish && isEnemyUnlocked('smallBombFish', stage)) {
      const smallCount = Math.round((2 + Math.min(4, waveNum)) * spawnScale);
      for (let i = 0; i < smallCount; i++) {
        this.spawnBombFish(findSafeSpawnPoint(playerRef, 24, 68), false);
      }
    }

    // 2. Large Bomb Fish (multi-hit!)
    if (BASE_SHIP_STATS.enableLargeBombFish && isEnemyUnlocked('largeBombFish', stage)) {
      const largeCount = Math.round((1 + Math.floor(waveNum / 2)) * spawnScale);
      for (let i = 0; i < largeCount; i++) {
        this.spawnBombFish(findSafeSpawnPoint(playerRef, 30, 78), true);
      }
    }

    // 4. Giant Octopus mini-boss (1 on Wave 1, 2 on Wave 3+)
    if (BASE_SHIP_STATS.enableOctopus && isEnemyUnlocked('octopus', stage)) {
      const octoCount = waveNum >= 3 ? 2 : 1;
      for (let i = 0; i < octoCount; i++) {
        this.spawnOctopus(findSafeSpawnPoint(playerRef, 32, 76));
      }
    }

    // 5. Jumping Electric Eel
    if (BASE_SHIP_STATS.enableElectricEel && isEnemyUnlocked('electricEel', stage)) {
      const eelCount = Math.max(1, Math.round((1 + Math.floor(waveNum / 2)) * spawnScale));
      for (let i = 0; i < eelCount; i++) {
        this.spawnElectricEel(findSafeSpawnPoint(playerRef, 28, 72));
      }
    }

    // 6. Circular Saw Shark Stealth Cluster
    if (BASE_SHIP_STATS.enableSawShark && isEnemyUnlocked('sawShark', stage)) {
      const packSize = Math.max(1, Math.round((BASE_SHIP_STATS.sawSharkPackSize ?? 3) * Math.min(1.5, Math.max(0.6, spawnScale))));
      this.spawnSawSharkCluster(findSafeSpawnPoint(playerRef, 30, 74), packSize);
    }

    // 3. Kick off first V/I fish school soon
    this.schoolTimer = 5.0 / Math.max(0.25, spawnScale);
  }

  removeByType(type) {
    if (type === 'smallBombFish' || type === 'largeBombFish') {
      const wantLarge = type === 'largeBombFish';
      for (let i = this.bombFish.length - 1; i >= 0; i--) {
        if (this.bombFish[i].isLarge === wantLarge) {
          this.bombFish[i].dispose();
          this.bombFish.splice(i, 1);
        }
      }
    } else if (type === 'fishSchool') {
      for (const sc of this.fishSchools) sc.dispose();
      this.fishSchools = [];
    } else if (type === 'octopus') {
      for (const o of this.octopuses) o.dispose();
      this.octopuses = [];
    } else if (type === 'electricEel') {
      for (const e of this.electricEels) e.dispose();
      this.electricEels = [];
    } else if (type === 'sawShark') {
      for (const s of this.sawSharks) s.dispose();
      this.sawSharks = [];
    } else if (type === 'bulletTurtle') {
      for (const bt of this.bulletTurtles) this._releaseToPool('bulletTurtle', bt);
      this.bulletTurtles = [];
    }
  }

  setMonsterLootConfig(cfg = null) {
    this.monsterLootConfig = normalizeMonsterLootConfig(cfg);
    this._prizeSpawnCounter = 0;
    this._spawnGen = 1;
  }

  _getMonsterGemRate(entity) {
    return Math.max(0, Math.min(1, getEntityGemRate(entity, this.monsterLootConfig)));
  }

  _maybeAttachMonsterPrize(entity, anchorType = 'back') {
    if (
      !this.monsterLootConfig?.enabled ||
      !this.monsterLootConfig?.tetheredPrizes ||
      !this.itemManager?.spawnMonsterPrize
    ) {
      return;
    }
    const rule = getMonsterJewelryRule(this.monsterLootConfig, entity);
    if (!rule || !rule.tetherMode || rule.leapMidGem) return;
    const gemRate = this._getMonsterGemRate(entity);
    if (gemRate <= 0) return;
    const everyN = Math.max(1, Math.round(BASE_SHIP_STATS.monsterPrizeEveryN ?? 4));
    this._prizeSpawnCounter += 1;
    if (this._prizeSpawnCounter % everyN !== 0) return;
    if (gemRate < 1 && Math.random() > gemRate) return;

    const maxPowerUps = Math.max(0, Math.round(BASE_SHIP_STATS.monsterPrizeMaxPowerUps ?? 2));
    const activePowerUps = this.itemManager.countActivePowerUps?.() ?? 0;
    let itemId = 'bonusPoints';
    if (activePowerUps < maxPowerUps && Math.random() < 0.45) {
      const picked = this.itemManager.pickRandomType?.(true);
      itemId = picked ? picked.id : 'bonusPoints';
    }
    this.itemManager.spawnMonsterPrize(entity, itemId, rule.tetherMode || anchorType);
  }

  // Gradually pre-warm 1 pooled monster per idle/menu frame so first gameplay spawns never hitch
  stepPrewarm() {
    if (!this._prewarmQueue || this._prewarmQueue.length === 0) return false;
    const key = this._prewarmQueue.shift();
    const pool = this.pools[key];
    if (!pool || pool.length >= (this.poolCaps[key] ?? 0)) return true;
    const pos = isBoardMode() ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(0, 1, 0);
    let ent = null;
    if (key === 'smallBombFish') ent = new BombFish(this.scene, pos, false);
    else if (key === 'largeBombFish') ent = new BombFish(this.scene, pos, true);
    else if (key === 'octopus') ent = new Octopus(this.scene, pos);
    else if (key === 'electricEel') ent = new ElectricEel(this.scene, pos);
    else if (key === 'sawShark') ent = new SawShark(this.scene, pos);
    else if (key === 'fishSchool') ent = new FishSchool(this.scene, pos, new THREE.Vector3(0, 0, 1), 'V');
    else if (key === 'bulletTurtle') ent = new BulletTurtlePack(this.scene, pos, new THREE.Vector3(0, 0, 1));
    if (ent) {
      ent.deactivate();
      pool.push(ent);
    }
    return true;
  }

  _releaseToPool(poolKey, entity) {
    if (!entity) return;
    const pool = this.pools[poolKey];
    const cap = this.poolCaps[poolKey] ?? 0;
    if (pool && entity.deactivate && pool.length < cap) {
      entity.deactivate();
      pool.push(entity);
    } else {
      entity.dispose();
    }
  }

  spawnBombFish(posOrDir, isLarge = false, opts = null) {
    const key = isLarge ? 'largeBombFish' : 'smallBombFish';
    const pooled = this.pools[key].pop();
    let bf;
    if (pooled) {
      pooled.reset(posOrDir, opts);
      bf = pooled;
    } else {
      bf = new BombFish(this.scene, posOrDir, isLarge, opts);
    }
    bf._spawnUid = this._spawnGen++;
    this.bombFish.push(bf);
    this._maybeAttachMonsterPrize(bf, 'back');
    return bf;
  }

  spawnFishSchool(spawnPosOrDir, targetPosOrDir, formation = null, opts = null) {
    let actualSpawn = spawnPosOrDir;
    let actualTarget = targetPosOrDir;
    let form = formation;
    let runOpts = opts;

    if (opts?.player && opts.player.alive) {
      const plan = planFishSchoolIntercept(opts.player, {
        ...opts,
        formation,
        fallbackPos: opts.fallbackPos ?? spawnPosOrDir,
      });
      actualSpawn = plan.spawnPosOrDir;
      actualTarget = plan.targetPosOrDir;
      form = plan.formation;
      runOpts = { ...opts, tTravel: plan.tTravel };
    } else {
      form = formation || (Math.random() < 0.5 ? 'V' : 'I');
    }

    const pooled = this.pools.fishSchool.pop();
    let school;
    if (pooled) {
      pooled.reset(actualSpawn, actualTarget, form, runOpts);
      school = pooled;
    } else {
      school = new FishSchool(this.scene, actualSpawn, actualTarget, form, runOpts);
    }
    this.fishSchools.push(school);
    // Fish schools excluded from jewelry/gem spawning per design
    this.onToast?.(`🐟 ${form}-FORMATION FISH SCHOOL INCOMING!`, '#7dd3fc');
    return school;
  }

  spawnBulletTurtlePack(spawnPosOrDir, targetPosOrDir, opts = null) {
    const pooled = this.pools.bulletTurtle.pop();
    let pack;
    if (pooled) {
      pooled.reset(spawnPosOrDir, targetPosOrDir, opts);
      pack = pooled;
    } else {
      pack = new BulletTurtlePack(this.scene, spawnPosOrDir, targetPosOrDir, opts);
    }
    this.bulletTurtles.push(pack);
    this.onToast?.('🐢 GIANT CARRIER TURTLES SURFACING!', '#6ee7b7');
    return pack;
  }

  spawnOctopus(posOrDir, opts = null) {
    const usePool = !opts?.isAlpha;
    const pooled = usePool ? this.pools.octopus.pop() : null;
    let octo;
    if (pooled) {
      pooled.reset(posOrDir, opts);
      octo = pooled;
    } else {
      octo = new Octopus(this.scene, posOrDir, opts);
    }
    octo._spawnUid = this._spawnGen++;
    this.octopuses.push(octo);
    this._maybeAttachMonsterPrize(octo, 'back');
    return octo;
  }

  spawnElectricEel(posOrDir, opts = null) {
    const pooled = this.pools.electricEel.pop();
    let eel;
    if (pooled) {
      pooled.reset(posOrDir, opts);
      eel = pooled;
    } else {
      eel = new ElectricEel(this.scene, posOrDir, opts);
    }
    eel._spawnUid = this._spawnGen++;
    this.electricEels.push(eel);
    this._maybeAttachMonsterPrize(eel, 'eelMid');
    return eel;
  }

  spawnSawShark(posOrDir, opts = null) {
    const pooled = this.pools.sawShark.pop();
    let shark;
    if (pooled) {
      pooled.reset(posOrDir, opts);
      shark = pooled;
    } else {
      shark = new SawShark(this.scene, posOrDir, opts);
    }
    shark._spawnUid = this._spawnGen++;
    this.sawSharks.push(shark);
    this._maybeAttachMonsterPrize(shark, 'back');
    return shark;
  }

  spawnSawSharkCluster(centerPosOrDir, count = null, opts = null) {
    const packCount = Math.max(1, Math.min(8, Math.round(count ?? BASE_SHIP_STATS.sawSharkPackSize ?? 3)));
    const packId = this._nextPackId++;
    const board = isBoardMode();
    const R = getPlanetRadius();
    const up = board ? UP_Y.clone() : centerPosOrDir.clone().normalize();
    const centerPos = board
      ? new THREE.Vector3(centerPosOrDir.x, 0, centerPosOrDir.z)
      : up.clone().multiplyScalar(R);
    const t1 = arbitraryTangent(up);
    const t2 = new THREE.Vector3().crossVectors(up, t1).normalize();
    const baseAngle = Math.random() * Math.PI * 2;
    const spawned = [];
    const pt = new THREE.Vector3();

    for (let i = 0; i < packCount; i++) {
      const ringA = baseAngle + (i / packCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const dist = packCount === 1 ? 0 : 7.5 + (i % 2) * 4.5 + Math.random() * 2.5;
      offsetSurfacePoint(centerPos, up, t1, Math.cos(ringA) * dist, t2, Math.sin(ringA) * dist, pt);
      // Staggered outward/flanking headings so clusters leave readable blind-spot gaps behind their tails!
      const faceA = ringA + (i % 2 === 0 ? 0.55 : -0.65);
      const fwd = t1.clone().multiplyScalar(Math.cos(faceA)).addScaledVector(t2, Math.sin(faceA)).normalize();
      const shark = this.spawnSawShark(board ? pt : pt.clone().normalize(), {
        ...(opts || {}),
        packId,
        forward: fwd,
      });
      // Sequential one-by-one emergence: each shark waits its turn, boils bubbles first, pops up, and looks around!
      shark.state = 'submerged';
      shark.mesh.visible = false;
      shark.stateTimer = 0.05 + i * 1.35;
      spawned.push(shark);
    }
    return spawned;
  }

  getAliveCount() {
    return (
      this.bombFish.filter((b) => b.alive).length +
      this.octopuses.filter((o) => o.alive).length +
      this.electricEels.filter((e) => e.alive).length +
      this.sawSharks.filter((s) => s.alive).length
    );
  }

  /**
   * Called when a cannonball directly hits a monster or explodes in the ocean near monsters!
   */
  damageInRadius(impactPos, radius, damage, ships, combat, fromPlayer = false) {
    let hitAny = false;

    for (const bf of this.bombFish) {
      if (!bf.alive || bf.emerge?.state === 'bubbling') continue;
      if (worldSurfaceDistance(bf.position, impactPos) <= radius + bf.radius) {
        hitAny = true;
        const died = bf.takeDamage(damage);
        if (died) {
          this._detonateBombFish(bf, ships, combat, fromPlayer);
        }
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive || octo.emerge?.state === 'bubbling') continue;
      if (worldSurfaceDistance(octo.position, impactPos) <= radius + octo.radius) {
        hitAny = true;
        const died = octo.takeDamage(damage);
        if (died) {
          this._killOctopus(octo, combat, fromPlayer);
        }
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      if (sc.damageAt(impactPos, radius, damage, combat)) {
        hitAny = true;
      }
    }

    for (const bt of this.bulletTurtles) {
      if (!bt.alive) continue;
      if (
        bt.damageAt(impactPos, radius, damage, combat, fromPlayer, (pos, byPlayer) => {
          this.onMonsterKilled?.('bulletTurtle', byPlayer, pos, bt);
        })
      ) {
        hitAny = true;
      }
    }

    for (const eel of this.electricEels) {
      if (!eel.alive) continue;
      if (worldSurfaceDistance(eel.position, impactPos) <= radius + eel.radius + 0.8) {
        hitAny = true;
        const died = eel.takeDamage(damage);
        if (died) this._killElectricEel(eel, combat, fromPlayer);
      }
    }

    for (const ss of this.sawSharks) {
      if (!ss.alive || ss.state === 'submerged' || ss.state === 'bubbling') continue;
      if (worldSurfaceDistance(ss.position, impactPos) <= radius + ss.radius + 0.5) {
        hitAny = true;
        const playerShip = fromPlayer ? ships?.find((s) => s.isPlayer) : null;
        const crit = Boolean(playerShip && ss.isInBlindSpot(playerShip.position));
        const died = ss.takeDamage(damage, crit);
        if (died) this._detonateSawShark(ss, ships, combat, fromPlayer);
      }
    }

    return hitAny;
  }

  /**
   * Shadow-clipped Bomber Mode blast check against monsters (detonates exposed bomb fish!).
   */
  damageWithShadow(centerPos, shadowData, coverManager, damage, ships, combat, fromPlayer = false) {
    for (const bf of this.bombFish) {
      if (!bf.alive || bf.emerge?.state === 'bubbling') continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, bf.position, bf.radius);
      if (res.hit) {
        const died = bf.takeDamage(damage);
        if (died) this._detonateBombFish(bf, ships, combat, fromPlayer);
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive || octo.emerge?.state === 'bubbling') continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, octo.position, octo.radius);
      if (res.hit) {
        const died = octo.takeDamage(damage);
        if (died) this._killOctopus(octo, combat, fromPlayer);
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      for (const f of sc.fish) {
        if (!f.alive) continue;
        const res = coverManager.testPointInBlast(centerPos, shadowData, f.position, f.radius);
        if (res.hit) {
          f.alive = false;
          this.scene.remove(f.mesh);
          combat.spawnMonsterSplash(f.position, 2.6);
        }
      }
      if (!sc.fish.some((f) => f.alive)) sc.alive = false;
    }

    for (const eel of this.electricEels) {
      if (!eel.alive) continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, eel.position, eel.radius);
      if (res.hit) {
        const died = eel.takeDamage(damage);
        if (died) this._killElectricEel(eel, combat, fromPlayer);
      }
    }

    for (const ss of this.sawSharks) {
      if (!ss.alive || ss.state === 'submerged' || ss.state === 'bubbling') continue;
      const res = coverManager.testPointInBlast(centerPos, shadowData, ss.position, ss.radius);
      if (res.hit) {
        const died = ss.takeDamage(damage);
        if (died) this._detonateSawShark(ss, ships, combat, fromPlayer);
      }
    }
  }

  /**
   * Direct mid-air cannonball collision check against monsters.
   */
  checkDirectHit(curPos, damage, ships, combat, fromPlayer) {
    for (const bf of this.bombFish) {
      if (!bf.alive || bf.emerge?.state === 'bubbling') continue;
      if (worldSurfaceDistance(bf.position, curPos) <= bf.radius + 0.85) {
        sound.playHit();
        const died = bf.takeDamage(damage * 1.25);
        if (died) this._detonateBombFish(bf, ships, combat, fromPlayer);
        return true;
      }
    }

    for (const octo of this.octopuses) {
      if (!octo.alive || octo.emerge?.state === 'bubbling') continue;
      if (worldSurfaceDistance(octo.position, curPos) <= octo.radius + 0.9) {
        sound.playHit();
        const died = octo.takeDamage(damage * 1.25);
        if (died) this._killOctopus(octo, combat, fromPlayer);
        return true;
      }
    }

    for (const sc of this.fishSchools) {
      if (!sc.alive) continue;
      if (sc.damageAt(curPos, 1.4, damage, combat)) {
        sound.playHit();
        return true;
      }
    }

    for (const eel of this.electricEels) {
      if (!eel.alive) continue;
      if (worldSurfaceDistance(eel.position, curPos) <= eel.radius + 1.0) {
        sound.playHit();
        const died = eel.takeDamage(damage * 1.25);
        if (died) this._killElectricEel(eel, combat, fromPlayer);
        return true;
      }
    }

    for (const ss of this.sawSharks) {
      if (!ss.alive || ss.state === 'submerged' || ss.state === 'bubbling') continue;
      if (worldSurfaceDistance(ss.position, curPos) <= ss.radius + 1.0) {
        sound.playHit();
        const playerShip = fromPlayer ? ships?.find((s) => s.isPlayer) : null;
        const crit = Boolean(playerShip && ss.isInBlindSpot(playerShip.position));
        const died = ss.takeDamage(damage * 1.25, crit);
        if (died) {
          if (crit) this.onToast?.('🦈 BLIND-SPOT CRIT! SAW SHARK DETONATED!', '#fde047');
          this._detonateSawShark(ss, ships, combat, fromPlayer);
        }
        return true;
      }
    }

    return false;
  }

  /**
   * Chain-reaction Bomb Fish explosion: damages ALL ships (player, allies, AND ENEMIES!) + nearby monsters!
   */
  _detonateBombFish(bf, ships, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(bf.position, bf.blastRadius, true);
    combat.shake(bf.isLarge ? 0.65 : 0.4);

    for (const s of ships) {
      if (!s.alive) continue;
      const dist = worldSurfaceDistance(s.position, bf.position);
      if (dist <= bf.blastRadius + s.radius) {
        if (combat.isBlockedBySplash(bf.position, s.position, ships, s.team)) {
          if (s.isPlayer) combat.onCoverSaved?.();
          continue;
        }
        const falloff = computeBlastFalloff(dist, bf.blastRadius, s.radius);
        const sunk = s.takeDamage(bf.blastDamage * falloff);
        if (sunk) {
          combat.notifyExternalShipSink(s, fromPlayer ? ships.find((x) => x.isPlayer) : null);
        }
      }
    }

    this.damageInRadius(bf.position, bf.blastRadius, bf.blastDamage * 0.9, ships, combat, fromPlayer);

    const playerShip = ships.find((x) => x.isPlayer) || null;
    // Only hostile self-detonations (crashing into ship/cargo) destroy towed cargo — not when player shoots it!
    combat.notifyExternalBlast(bf.position, bf.blastRadius, !fromPlayer, playerShip);

    this.itemManager.sinkPrizesForOwner?.(bf, true);
    if (bf.isLarge && !this.monsterLootConfig.disableAmbientUpgrades) {
      this.itemManager.spawnAtPoint(bf.position, null, false, Boolean(fromPlayer));
    }

    this.onMonsterKilled?.(bf.type, fromPlayer, bf.position, bf);
  }

  /**
   * Octopus defeated: drops weapon/speed upgrades AND a Wave Bomb!
   */
  _killOctopus(octo, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(octo.position, 9.5, true);
    combat.shake(0.6);

    this.itemManager.sinkPrizesForOwner?.(octo, true);
    if (!this.monsterLootConfig.disableAmbientUpgrades) {
      const t1 = arbitraryTangent(octo.up);
      const t2 = new THREE.Vector3().crossVectors(octo.up, t1).normalize();
      const upgradePool = this.itemManager.bomberArenaMode
        ? ['bomberFire', 'bomberCount', 'timeBomb']
        : ['cannonCount', 'shipSpeed', 'fireRate', 'ballSpeed', 'blastRadius', 'cannonRange'];
      const lootTypes = this.itemManager.bomberArenaMode
        ? [
            'bomberFire',
            'bomberCount',
            upgradePool[Math.floor(Math.random() * upgradePool.length)],
          ]
        : [
            'waveBomb',
            upgradePool[Math.floor(Math.random() * upgradePool.length)],
            upgradePool[Math.floor(Math.random() * upgradePool.length)],
          ];

      const dropPos = new THREE.Vector3();
      lootTypes.forEach((itemId, i) => {
        const a = (i / lootTypes.length) * Math.PI * 2;
        offsetSurfacePoint(
          octo.position,
          octo.up,
          t1,
          Math.cos(a) * 4.5,
          t2,
          Math.sin(a) * 4.5,
          dropPos
        );
        this.itemManager.spawnAtPoint(dropPos, itemId);
      });

      this.onToast?.('🐙 OCTOPUS DEFEATED — LOOT DROPPED!', '#c084fc');
    } else {
      this.onToast?.('🐙 OCTOPUS DEFEATED!', '#c084fc');
    }
    this.onMonsterKilled?.('octopus', fromPlayer, octo.position, octo);
  }

  _killElectricEel(eel, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(eel.position, 8.0, true);
    combat.shake(0.45);
    this.itemManager.sinkPrizesForOwner?.(eel, true);
    if (!this.monsterLootConfig.disableAmbientUpgrades) {
      this.itemManager.spawnAtPoint(eel.position, null, false, Boolean(fromPlayer));
    }
    this.onToast?.('⚡ ELECTRIC EEL DEFEATED!', '#22d3ee');
    this.onMonsterKilled?.('electricEel', fromPlayer, eel.position, eel);
  }

  /**
   * Saw Shark torpedo detonation: damages ALL ships (enabling matador-dodge friendly fire!)
   * and chain-detonates nearby monsters & packmates!
   */
  _detonateSawShark(ss, ships, combat, fromPlayer) {
    sound.playSink();
    combat.spawnMonsterSplash(ss.position, ss.blastRadius, true);
    combat.spawnFlashLight?.(ss.position, 0xff8c28, 56, 52, 0.36);
    combat.shake(0.48);

    for (const s of ships) {
      if (!s.alive) continue;
      const dist = worldSurfaceDistance(s.position, ss.position);
      if (dist <= ss.blastRadius + s.radius) {
        if (combat.isBlockedBySplash(ss.position, s.position, ships, s.team)) {
          if (s.isPlayer) combat.onCoverSaved?.();
          continue;
        }
        const falloff = computeBlastFalloff(dist, ss.blastRadius, s.radius);
        const sunk = s.takeDamage(ss.blastDamage * falloff);
        if (sunk) {
          combat.notifyExternalShipSink(s, fromPlayer ? ships.find((x) => x.isPlayer) : null);
        }
      }
    }

    this.damageInRadius(ss.position, ss.blastRadius, ss.blastDamage * 0.95, ships, combat, fromPlayer);

    const playerShip = ships.find((x) => x.isPlayer) || null;
    combat.notifyExternalBlast(ss.position, ss.blastRadius, !fromPlayer, playerShip);

    this.itemManager.sinkPrizesForOwner?.(ss, true);
    if (fromPlayer && !this.monsterLootConfig.disableAmbientUpgrades) {
      this.itemManager.spawnAtPoint(ss.position, null, false, true);
    }

    this.onMonsterKilled?.('sawShark', fromPlayer, ss.position, ss);
  }

  update(dt, time, ctxOrPlayer, ...legacyArgs) {
    let player;
    let ships;
    let combat;
    let findSafeSpawnPoint;
    let isPlaying;
    let spawnScale = 1.0;
    let timingScale = 1.0;
    let stage = 1;
    let useSpawnField = false;
    let crazyHabitat = null;

    if (ctxOrPlayer && typeof ctxOrPlayer === 'object' && 'ships' in ctxOrPlayer && 'combat' in ctxOrPlayer) {
      ({
        player,
        ships,
        combat,
        findSafeSpawnPoint,
        isPlaying,
        spawnScale = 1.0,
        timingScale = 1.0,
        stage = 1,
        useSpawnField = false,
        crazyHabitat = null,
      } = ctxOrPlayer);
    } else {
      player = ctxOrPlayer;
      [
        ships,
        combat,
        findSafeSpawnPoint,
        isPlaying,
        spawnScale = 1.0,
        timingScale = 1.0,
        stage = 1,
        crazyHabitat = null,
      ] = legacyArgs;
      useSpawnField = Boolean(crazyHabitat && crazyHabitat.useSpawnField);
    }

    const disableAmbient = Boolean(useSpawnField || (crazyHabitat && crazyHabitat.useSpawnField));
    if (isPlaying && player && player.alive && !disableAmbient) {
      const rateScale = Math.max(0.25, spawnScale);
      const maxSchools = Math.max(1, Math.round(2 * spawnScale));
      const maxBombFish = Math.max(1, Math.round((crazyHabitat ? 8 : 6) * spawnScale));

      if (BASE_SHIP_STATS.enableFishSchools && isEnemyUnlocked('fishSchool', stage)) {
        this.schoolTimer -= dt;
        if (this.schoolTimer <= 0) {
          this.schoolTimer = ((11 + Math.random() * 6) / rateScale) * timingScale;
          if (this.fishSchools.length < maxSchools) {
            const spawnPt = findSafeSpawnPoint(player.position, 28, 52);
            this.spawnFishSchool(spawnPt, player.position, null, { player });
          }
        }
      }

      if (BASE_SHIP_STATS.enableBulletTurtle) {
        this.bulletTurtleTimer -= dt;
        if (this.bulletTurtleTimer <= 0) {
          this.bulletTurtleTimer = ((15 + Math.random() * 7) / rateScale) * timingScale;
          if (this.bulletTurtles.length < 2) {
            this.spawnBulletTurtlePack(player.position, player.position, { player });
          }
        }
      }

      const canSmall = BASE_SHIP_STATS.enableSmallBombFish && isEnemyUnlocked('smallBombFish', stage);
      const canLarge = BASE_SHIP_STATS.enableLargeBombFish && isEnemyUnlocked('largeBombFish', stage);
      if (canSmall || canLarge) {
        this.bombTimer -= dt;
        if (this.bombTimer <= 0) {
          this.bombTimer = (((crazyHabitat ? 4.8 : 9) + Math.random() * (crazyHabitat ? 3.2 : 5)) / rateScale) * timingScale;
          if (this.bombFish.length < maxBombFish) {
            const largeChance = crazyHabitat?.largeBombChance ?? 0.32;
            const isLarge = canLarge && (!canSmall || Math.random() < largeChance);
            const spawnPt = findSafeSpawnPoint(player.position, 24, 56);
            this.spawnBombFish(spawnPt, isLarge);
          }
          const maxCrazyOctos = crazyHabitat?.id === 'kraken' ? 3 : 2;
          const octoChance = crazyHabitat?.id === 'kraken' ? 0.45 : 0.22;
          if (
            crazyHabitat &&
            BASE_SHIP_STATS.enableOctopus &&
            this.octopuses.length < maxCrazyOctos &&
            Math.random() < octoChance
          ) {
            const octoPt = findSafeSpawnPoint(player.position, 28, 58);
            this.spawnOctopus(octoPt);
          }
        }
      }

      if (BASE_SHIP_STATS.enableElectricEel && isEnemyUnlocked('electricEel', stage)) {
        this.eelTimer -= dt;
        const maxEels = Math.max(1, Math.round(3 * spawnScale));
        if (this.eelTimer <= 0) {
          this.eelTimer = ((13 + Math.random() * 6) / rateScale) * timingScale;
          if (this.electricEels.length < maxEels) {
            const eelPt = findSafeSpawnPoint(player.position, 26, 56);
            this.spawnElectricEel(eelPt);
          }
        }
      }

      if (BASE_SHIP_STATS.enableSawShark && isEnemyUnlocked('sawShark', stage)) {
        this.sawSharkTimer -= dt;
        const packSize = Math.max(1, Math.round(BASE_SHIP_STATS.sawSharkPackSize ?? 3));
        const maxSharks = Math.max(packSize, Math.round(packSize * 2 * spawnScale));
        if (this.sawSharkTimer <= 0) {
          this.sawSharkTimer = ((14 + Math.random() * 6) / rateScale) * timingScale;
          if (this.sawSharks.length + packSize <= maxSharks) {
            const pt = findSafeSpawnPoint(player.position, 30, 58);
            this.spawnSawSharkCluster(pt, packSize);
          }
        }
      }
    }

    for (let i = this.bombFish.length - 1; i >= 0; i--) {
      const bf = this.bombFish[i];
      if (!bf.alive) {
        this._releaseToPool(bf.isLarge ? 'largeBombFish' : 'smallBombFish', bf);
        this.bombFish.splice(i, 1);
      } else {
        bf.update(dt, time, player, ships, (exploded) => {
          this._detonateBombFish(exploded, ships, combat, false);
        });
        // Drift Splash Shield physically blocks, pushes back & stuns incoming Bomb Fish!
        if (bf.alive) {
          const stunDur = Math.max(0.25, BASE_SHIP_STATS.splashStunDuration || 2.5);
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              const minD = sp.radius + bf.radius + 0.55;
              const d = worldSurfaceDistance(bf.position, sp.position);
              if (d < minD && d > 0.01) {
                bf.applyStun(stunDur);
                this.onMonsterSplashed?.(bf, s);
                const away = worldTangentDirection(sp.position, bf.up, bf.position, _tmpRepel);
                if (away) {
                  const push = minD - d + 0.8;
                  if (isBoardMode()) {
                    bf.position.x += away.x * push;
                    bf.position.z += away.z * push;
                  } else {
                    const R = getPlanetRadius();
                    bf.up.addScaledVector(away, push / R).normalize();
                    bf.position.copy(bf.up).multiplyScalar(R);
                  }
                  bf.forward.copy(away);
                  bf._syncTransform(time);
                }
              }
            }
          }
        }
        if (bf.alive && combat.checkBombFishContact?.(bf.position, bf.radius)) {
          bf.alive = false;
          this._detonateBombFish(bf, ships, combat, false);
        }
      }
    }

    const creatureStunDur = Math.max(0.25, BASE_SHIP_STATS.splashStunDuration || 2.5);
    for (let i = this.fishSchools.length - 1; i >= 0; i--) {
      const sc = this.fishSchools[i];
      if (!sc.alive) {
        this._releaseToPool('fishSchool', sc);
        this.fishSchools.splice(i, 1);
      } else {
        sc.update(dt, time, ships, combat);
        if (sc.alive && sc.stunTimer <= 0) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            let hitSplash = false;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              for (const f of sc.fish) {
                if (!f.alive) continue;
                if (worldSurfaceDistance(f.position, sp.position) <= sp.radius + 1.1) {
                  hitSplash = true;
                  break;
                }
              }
              if (hitSplash) break;
            }
            if (hitSplash) {
              sc.applyStun(creatureStunDur);
              break;
            }
          }
        }
      }
    }

    for (let i = this.bulletTurtles.length - 1; i >= 0; i--) {
      const bt = this.bulletTurtles[i];
      if (!bt.alive) {
        this._releaseToPool('bulletTurtle', bt);
        this.bulletTurtles.splice(i, 1);
      } else {
        bt.update(dt, time, player, ships, combat, findSafeSpawnPoint);
        if (bt.alive) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              let hitAny = false;
              for (const t of bt.turtles) {
                if (!t.active) continue;
                if (t.alive && t.mesh.visible && worldSurfaceDistance(t.position, sp.position) <= sp.radius + t.radius) {
                  hitAny = true;
                  break;
                }
                for (const baby of t.babies) {
                  if ((baby.state === 'skimming' || baby.state === 'jumping') &&
                      worldSurfaceDistance(baby.position, sp.position) <= sp.radius + baby.radius + 0.4) {
                    baby.stunTimer = Math.max(baby.stunTimer, creatureStunDur);
                  }
                }
              }
              if (hitAny) {
                bt.applyStun(creatureStunDur);
                break;
              }
            }
          }
        }
      }
    }

    for (let i = this.octopuses.length - 1; i >= 0; i--) {
      const octo = this.octopuses[i];
      if (!octo.alive) {
        if (octo.isAlpha) octo.dispose();
        else this._releaseToPool('octopus', octo);
        this.octopuses.splice(i, 1);
      } else {
        octo.update(dt, time, player, ships, combat);
        if (octo.alive) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              if (worldSurfaceDistance(octo.position, sp.position) <= sp.radius + octo.radius + 0.65) {
                octo.applyStun(creatureStunDur);
                break;
              }
            }
          }
        }
      }
    }

    for (let i = this.electricEels.length - 1; i >= 0; i--) {
      const eel = this.electricEels[i];
      if (!eel.alive) {
        this._releaseToPool('electricEel', eel);
        this.electricEels.splice(i, 1);
      } else {
        eel.update(dt, time, player, ships, combat, this.electricEels);
        if (eel.alive) {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              if (worldSurfaceDistance(eel.position, sp.position) <= sp.radius + eel.radius + 0.65) {
                eel.applyStun(creatureStunDur);
                this.onMonsterSplashed?.(eel, s);
                break;
              }
            }
          }
        }
      }
    }

    const onSawPackAlert = (alerter, targetPos) => {
      for (const other of this.sawSharks) {
        if (other === alerter || !other.alive || (other.state !== 'patrol' && other.state !== 'lookaround')) continue;
        if (worldSurfaceDistance(other.position, alerter.position) <= 32) {
          other.receivePackAlert(targetPos);
        }
      }
    };
    for (let i = this.sawSharks.length - 1; i >= 0; i--) {
      const ss = this.sawSharks[i];
      if (!ss.alive) {
        this._releaseToPool('sawShark', ss);
        this.sawSharks.splice(i, 1);
      } else {
        ss.update(
          dt,
          time,
          player,
          ships,
          combat,
          this,
          (exploded) => {
            this._detonateSawShark(exploded, ships, combat, false);
          },
          onSawPackAlert
        );
        // Drift Splash Shield deflects & stuns incoming Saw Sharks!
        if (ss.alive && ss.state !== 'submerged' && ss.state !== 'bubbling') {
          for (const s of ships) {
            if (!s.splashShields || s.splashShields.length === 0 || s.team !== 'blue') continue;
            for (const sp of s.splashShields) {
              if (sp.age >= sp.maxAge * 0.92) continue;
              const minD = sp.radius + ss.radius + 0.6;
              const d = worldSurfaceDistance(ss.position, sp.position);
              if (d < minD && d > 0.01) {
                ss.applyStun(creatureStunDur);
                if (ss.state === 'rocket') {
                  ss.state = 'patrol';
                  ss.stateTimer = Math.max(2.0, (BASE_SHIP_STATS.sawSharkSurfaceSec ?? 7.5) * 0.5);
                }
                const away = worldTangentDirection(sp.position, ss.up, ss.position, _tmpRepel);
                if (away) {
                  const push = minD - d + 0.9;
                  if (isBoardMode()) {
                    ss.position.x += away.x * push;
                    ss.position.z += away.z * push;
                  } else {
                    const R = getPlanetRadius();
                    ss.up.addScaledVector(away, push / R).normalize();
                    ss.position.copy(ss.up).multiplyScalar(R);
                  }
                  ss.forward.copy(away);
                  ss._syncTransform(time);
                }
                break;
              }
            }
          }
        }
      }
    }

    this._updateMonsterTrails(dt);
  }

  clear() {
    // Recycle active poolable monsters instead of destroying warm pools across restarts/mode changes!
    for (const bf of this.bombFish) this._releaseToPool(bf.isLarge ? 'largeBombFish' : 'smallBombFish', bf);
    for (const sc of this.fishSchools) this._releaseToPool('fishSchool', sc);
    for (const octo of this.octopuses) {
      if (octo.isAlpha) octo.dispose();
      else this._releaseToPool('octopus', octo);
    }
    for (const eel of this.electricEels) this._releaseToPool('electricEel', eel);
    for (const ss of this.sawSharks) this._releaseToPool('sawShark', ss);
    for (const bt of this.bulletTurtles) this._releaseToPool('bulletTurtle', bt);
    this.bombFish = [];
    this.fishSchools = [];
    this.octopuses = [];
    this.electricEels = [];
    this.sawSharks = [];
    this.bulletTurtles = [];
    this.trailPuffs = [];
    if (this.trailMesh) this.trailMesh.count = 0;
    this.schoolTimer = 6.5;
    this.bulletTurtleTimer = 11.5;
    this.bombTimer = 5.0;
    this.eelTimer = 8.0;
    this.sawSharkTimer = 9.5;
    this.monsterLootConfig = { enabled: false, disableAmbientUpgrades: false };
    this._prizeSpawnCounter = 0;
    this._spawnGen = 1;
    this.onMonsterSplashed = null;
  }
}

