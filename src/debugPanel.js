import * as THREE from 'three';
import {
  BASE_SHIP_STATS,
  DIFFICULTY_CURVE_DEFS,
  ENEMY_UNLOCK_DEFS,
  MODE_LABELS,
  getDifficultyCurveValue,
  resetModeDebugStats,
  saveModeDebugStats,
  switchPlayerShipType,
} from './config.js';
import { DifficultyCurveEditor } from './curveEditor.js';
import { drawHealthBar } from './monsters/shared.js';
import { SPAWN_CATEGORIES, SPAWN_ENEMY_TYPE_LIST } from './spawnField.js';
import { SpawnMapEditor } from './spawnMapEditor.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  setWorldTopology,
} from './planet.js';
import {
  evaluateModeCurves,
  getModeConfig,
  getModeCurveDefs,
  getModeIslands,
} from './modes/modeConfigs.js';

export const DEBUG_SLIDER_KEYS = [
  'worldScale',
  'waterPatternScale',
  'waterPatternBlend',
  'waterSubCausticBlend',
  'waterFoamScale',
  'waterSwellBlend',
  'waterFoamAmount',
  'waterDepthPoolBlend',
  'waterWaveNormalStrength',
  'waterSunGlare',
  'waterReflection',
  'waterFresnel',
  'waterRoughness',
  'islandShoreWidth',
  'islandShoreFoam',
  'coralReefDensity',
  'coralReefScale',
  'coralReefSpikiness',
  'coralReefVibrance',
  'enemyCount',
  'enemyBaseHp',
  'enemyHpPerWave',
  'ironcladSpeed',
  'ironcladReloadTime',
  'ironcladHp',
  'ironcladBallSpeed',
  'ironcladCannonMin',
  'ironcladCannonMax',
  'ironcladPatternSpread',
  'ironcladFanSpread',
  'shipSpeed',
  'enemySpeed',
  'octopusDelay',
  'octopusHp',
  'octopusSpeed',
  'octopusDamage',
  'octopusScale',
  'smallBombHp',
  'smallBombSpeed',
  'smallBombDamage',
  'smallBombBlastRadius',
  'largeBombHp',
  'largeBombSpeed',
  'largeBombDamage',
  'largeBombBlastRadius',
  'fishSchoolSpeed',
  'fishSchoolDamage',
  'fishSchoolSpawnDelay',
  'fishSchoolJumpHeight',
  'fishSchoolJumpPeriod',
  'fishSchoolMinCount',
  'fishSchoolMaxCount',
  'bulletTurtlePackSize',
  'bulletTurtleScale',
  'bulletTurtleDistance',
  'bulletTurtleBabyCount',
  'bulletTurtleSpreadDeg',
  'bulletTurtleRingRadius',
  'bulletTurtleBabySpeed',
  'bulletTurtleBabyDamage',
  'bulletTurtleCycles',
  'bulletTurtleLingerSec',
  'bulletTurtleHp',
  'electricEelHp',
  'electricEelSpeed',
  'electricEelDamage',
  'electricEelShockRadius',
  'electricEelTelegraph',
  'electricEelJumpRange',
  'electricEelJumpHeight',
  'electricEelRestSec',
  'sawSharkHp',
  'sawSharkFovDeg',
  'sawSharkViewRange',
  'sawSharkSurfaceSec',
  'sawSharkSubmergeSec',
  'sawSharkLockSec',
  'sawSharkRocketSpeed',
  'sawSharkDamage',
  'sawSharkBlastRadius',
  'sawSharkPackSize',
  'turnRate',
  'hitInvulnDuration',
  'splashMinAngle',
  'splashDuration',
  'splashMaxBurst',
  'splashCooldown',
  'splashRadius',
  'splashStunDuration',
  'cannonScale',
  'ballSpeed',
  'enemyBallSpeed',
  'turtleCount',
  'turtleSpeed',
  'icebergCount',
  'cannonRange',
  'reloadTime',
  'enemyReloadTime',
  'blastRadius',
  'bomberBlastRadius',
  'bomberFuse',
  'bomberSpreadSpeed',
  'damage',
  'chargeSpeed',
  'uberCargoCount',
  'uberMaxCargo',
  'uberCargoSpacing',
  'uberCargoDrag',
  'uberCargoElasticity',
  'uberCargoSwing',
  'cargoWhipDamage',
  'cargoWhipWaveSize',
  'uberWaveInterval',
  'uberBoostDuration',
  'uberBoostMult',
  'uberVipBonus',
  'uberVipTimeSec',
  'uberTimeBufferMult',
  'uberTimeBufferFlat',
  'crazyMasterTime',
  'crazyTimeMult',
  'crazyFlatBuffer',
  'crazySpecialEvery',
  'crazyDefenseDuration',
  'crazySpikeClusters',
  'crazySpikeClusterRadius',
  'crazySpikeWallCount',
  'crazySpikeWallScale',
  'crazySwitchCount',
  'neonBeaconChargeSec',
  'neonOverdriveDuration',
  'neonComboWindow',
  'neonFluxMult',
  'wakeBowlSpeed',
  'wakeDizzySec',
  'wakeEelTowSec',
  'itemSpawnInterval',
  'maxAmbientItems',
  'monsterPrizeEveryN',
  'monsterPairGemChance',
  'monsterPairGemDist',
  'monsterPairGemMax',
  'smallBombGemChance',
  'largeBombGemChance',
  'octopusGemChance',
  'electricEelGemChance',
  'sawSharkGemChance',
  'monsterPrizeMaxPowerUps',
  'gemRevealRange',
  'gemBarDecayRate',
  'wheelFailChance',
  'gambleFailChance',
  'wheelGodModePct',
  'wheelGodModeDuration',
  'wheelFixCargoPct',
  'wheelFillBoostPct',
  'wheelTimePct',
  'wheelTimeAmount',
  'wheelMagnetPct',
  'wheelMagnetDuration',
  'wheelWaveClearPct',
  'wheelPerfectUpPct',
  'wheelTailwindPct',
  'wheelTailwindDuration',
  'wheelFreezeClockPct',
  'wheelFreezeClockDuration',
  'enemyDropChance',
  'weightRepair',
  'weightWaveBomb',
];

const WATER_LAYER_TOGGLE_KEYS = [
  'waterSurfaceWebEnabled',
  'waterSubCausticEnabled',
  'waterSwellEnabled',
  'waterFoamEnabled',
  'waterGlareEnabled',
  'waterDepthPoolsEnabled',
  'waterWaveNormalsEnabled',
  'waterCloudShadowEnabled',
  'coralReefEnabled',
];

const ENEMY_TOGGLE_KEYS = [
  'enableEnemyShips',
  'enableSmallBombFish',
  'enableLargeBombFish',
  'enableFishSchools',
  'enableOctopus',
  'enableElectricEel',
  'enableSawShark',
  'enableBulletTurtle',
];

const ITEM_TOGGLE_MAP = {
  enableItemShipSpeed: 'shipSpeed',
  enableItemFireRate: 'fireRate',
  enableItemBallSpeed: 'ballSpeed',
  enableItemCannonCount: 'cannonCount',
  enableItemBlastRadius: 'blastRadius',
  enableItemCannonRange: 'cannonRange',
  enableItemRepair: 'repair',
  enableItemWaveBomb: 'waveBomb',
  enableItemBomberFire: 'bomberFire',
  enableItemBomberCount: 'bomberCount',
  enableItemTimeBomb: 'timeBomb',
};
const ITEM_TOGGLE_KEYS = Object.keys(ITEM_TOGGLE_MAP);

function formatDebugVal(key, val) {
  if (Number.isInteger(val) && key !== 'worldScale') return String(val);
  if (key === 'octopusScale') {
    return `${val.toFixed(1)}×`;
  }
  if (
    key === 'worldScale' ||
    key === 'waterPatternScale' ||
    key === 'waterPatternBlend' ||
    key === 'waterSubCausticBlend' ||
    key === 'waterFoamScale' ||
    key === 'waterSwellBlend' ||
    key === 'waterFoamAmount' ||
    key === 'waterDepthPoolBlend' ||
    key === 'waterWaveNormalStrength' ||
    key === 'waterSunGlare' ||
    key === 'waterReflection' ||
    key === 'waterFresnel' ||
    key === 'waterRoughness' ||
    key === 'islandShoreWidth' ||
    key === 'islandShoreFoam' ||
    key === 'coralReefDensity' ||
    key === 'coralReefScale' ||
    key === 'coralReefSpikiness' ||
    key === 'coralReefVibrance' ||
    key === 'turnRate' ||
    key === 'hitInvulnDuration' ||
    key === 'cannonScale' ||
    key === 'chargeSpeed' ||
    key === 'bomberSpreadSpeed' ||
    key === 'splashDuration' ||
    key === 'splashMaxBurst' ||
    key === 'splashStunDuration' ||
    key === 'uberBoostMult' ||
    key === 'uberTimeBufferMult' ||
    key === 'crazyTimeMult' ||
    key === 'fishSchoolSpawnDelay' ||
    key === 'weightRepair' ||
    key === 'weightWaveBomb' ||
    key === 'ironcladPatternSpread' ||
    key === 'ironcladFanSpread' ||
    key === 'neonFluxMult'
  ) {
    return val.toFixed(2);
  }
  if (
    key === 'uberCargoDrag' ||
    key === 'uberCargoElasticity' ||
    key === 'uberCargoSwing' ||
    key === 'uberVipBonus' ||
    key === 'enemyDropChance' ||
    key === 'monsterPairGemChance' ||
    key === 'smallBombGemChance' ||
    key === 'largeBombGemChance' ||
    key === 'octopusGemChance' ||
    key === 'electricEelGemChance' ||
    key === 'sawSharkGemChance' ||
    key === 'wheelFailChance' ||
    key === 'gambleFailChance' ||
    key === 'wheelGodModePct' ||
    key === 'wheelFixCargoPct' ||
    key === 'wheelFillBoostPct' ||
    key === 'wheelTimePct' ||
    key === 'wheelMagnetPct' ||
    key === 'wheelWaveClearPct' ||
    key === 'wheelPerfectUpPct' ||
    key === 'wheelTailwindPct' ||
    key === 'wheelFreezeClockPct'
  ) {
    return `${Math.round(val * 100)}%`;
  }
  return val.toFixed(1);
}

function makeFloatingWindowDraggable(panelEl, headerEl, rightPad = 120) {
  if (!panelEl || !headerEl) return;
  let dragWin = false;
  let winOffX = 0;
  let winOffY = 0;
  headerEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    if (panelEl.classList.contains('popped-out')) return;
    dragWin = true;
    const rect = panelEl.getBoundingClientRect();
    panelEl.style.left = `${rect.left}px`;
    panelEl.style.top = `${rect.top}px`;
    panelEl.style.right = 'auto';
    winOffX = e.clientX - rect.left;
    winOffY = e.clientY - rect.top;
    headerEl.setPointerCapture(e.pointerId);
  });
  headerEl.addEventListener('pointermove', (e) => {
    if (!dragWin) return;
    const x = Math.max(8, Math.min(window.innerWidth - rightPad, e.clientX - winOffX));
    const y = Math.max(8, Math.min(window.innerHeight - 60, e.clientY - winOffY));
    panelEl.style.left = `${x}px`;
    panelEl.style.top = `${y}px`;
  });
  const stopWinDrag = (e) => {
    if (!dragWin) return;
    dragWin = false;
    if (headerEl.hasPointerCapture?.(e.pointerId)) {
      headerEl.releasePointerCapture(e.pointerId);
    }
  };
  headerEl.addEventListener('pointerup', stopWinDrag);
  headerEl.addEventListener('pointercancel', stopWinDrag);
}

/**
 * Encapsulated Debug Tuning Panel + floating DifficultyCurveEditor + floating SpawnMapEditor.
 * Mode-agnostic: automatically adapts sliders, curve channels, islands, and spawn-map storage
 * when `syncMode(modeId)` is called.
 */
export class DebugPanelController {
  constructor(ctx) {
    this.ctx = ctx;

    this.debugBtn = document.getElementById('btn-debug');
    this.debugPanel = document.getElementById('debug-panel');
    this.debugCloseBtn = document.getElementById('btn-debug-close');

    this.curvesFloatPanel = document.getElementById('curves-floating-panel');
    this.curvesFloatHeader = document.getElementById('curves-float-header');
    this.curvesScaleReadout = document.getElementById('curves-scale-readout');
    this.curvesUiScale = 1.0;

    this.spawnMapFloatPanel = document.getElementById('spawn-map-float-panel');
    this.spawnMapFloatHeader = document.getElementById('spawn-map-float-header');
    this.spawnMapScaleReadout = document.getElementById('spawn-map-scale-readout');
    this.spawnMapPopoutBtn = document.getElementById('btn-spawn-map-popout');
    this.spawnMapFloatParent = this.spawnMapFloatPanel?.parentElement || null;
    this.spawnMapFloatNextSibling = this.spawnMapFloatPanel?.nextSibling || null;
    this.spawnMapPopoutWin = null;
    this._savedSpawnMapPanelStyle = null;
    this._closePopoutOnUnload = () => {
      if (this.spawnMapPopoutWin && !this.spawnMapPopoutWin.closed) {
        this.spawnMapPopoutWin.close();
      }
    };
    this.spawnMapUiScale = 1.0;

    this.curveEditor = null;
    this.spawnMapEditor = null;

    this._initEditors();
    this._bindEvents();
    this._buildCategorySubtabs();
    this.syncInputs();
  }

  _initEditors() {
    const { spawnField, hud } = this.ctx;

    const curvesTabContainer = document.getElementById('dbg-tab-curves');
    if (curvesTabContainer) {
      const mode = this.ctx.getMode();
      this.curveEditor = new DifficultyCurveEditor({
        container: curvesTabContainer,
        curveDefs: getModeCurveDefs(mode),
        getCurves: () => BASE_SHIP_STATS.difficultyCurves,
        enemyUnlockDefs: ENEMY_UNLOCK_DEFS,
        getEnemyUnlocks: () => BASE_SHIP_STATS.enemyUnlockStage,
        getEnemyIntervals: () => BASE_SHIP_STATS.enemySpawnInterval,
        getActiveStage: () => this.ctx.getDifficultyStage(),
        getStageLabel: () => getModeConfig(this.ctx.getMode()).curves?.stageLabel || 'WAVE',
        getEnabled: () => BASE_SHIP_STATS.difficultyCurvesEnabled !== false,
        onToggleEnabled: (enabled) => {
          BASE_SHIP_STATS.difficultyCurvesEnabled = Boolean(enabled);
          saveModeDebugStats(this.ctx.getMode());
          this.applyDifficultyCurvesLive();
          hud.showToast(
            enabled
              ? '📈 DIFFICULTY CURVES ENABLED'
              : '⏸️ DIFFICULTY CURVES OFF (1.00× NEUTRAL)',
            enabled ? '#4ade80' : '#94a3b8'
          );
        },
        onChange: () => this.applyDifficultyCurvesLive(),
        onEnemySpawn: (enemyId) => this.ctx.spawnDebugEnemy(enemyId),
      });
    }

    const spawnMapContainer = document.getElementById('dbg-tab-spawnmap');
    if (spawnMapContainer) {
      this.spawnMapEditor = new SpawnMapEditor({
        container: spawnMapContainer,
        spawnField,
        islandField: this.ctx.islandField || null,
        getPlayer: () => this.ctx.getPlayer(),
        getIslands: () => getModeIslands(this.ctx.getMode()),
        getObstacles: () => this.ctx.getSpawnObstacles(),
        getModeLabel: () => getModeConfig(this.ctx.getMode()).label,
        getCrazyDelivery: () => this.ctx.crazyDelivery,
        getShips: () => this.ctx.getShips(),
        getMonsters: () => this.ctx.monsters,
        getDifficultyInfo: () => {
          const mode = this.ctx.getMode();
          const stage = this.ctx.getDifficultyStage();
          const ev = evaluateModeCurves(mode, stage);
          return {
            enabled: ev.useMasterDifficulty,
            mult: ev.difficultyMult,
            stage,
          };
        },
        onToggleDifficultyCurve: (enabled) => {
          BASE_SHIP_STATS.crazyUseDifficultyCurve = Boolean(enabled);
          saveModeDebugStats(this.ctx.getMode());
          this.applyDifficultyCurvesLive();
          const ev = evaluateModeCurves(this.ctx.getMode(), this.ctx.getDifficultyStage());
          hud.showToast(
            enabled
              ? `📈 DIFFICULTY CURVE OVERRIDE ON (${ev.difficultyMult.toFixed(2)}×)`
              : '🗺️ MANUAL SPAWN MAP MODE (CURVE OVERRIDE OFF)',
            enabled ? '#fb7185' : '#38bdf8'
          );
        },
        onApplyLoadedSettings: (loadedSettings) => {
          if (!loadedSettings) return;
          const keysToSync = ['crazyUseDifficultyCurve', ...ENEMY_TOGGLE_KEYS];
          for (const k of keysToSync) {
            if (typeof loadedSettings[k] === 'boolean') {
              BASE_SHIP_STATS[k] = loadedSettings[k];
              const chk = document.getElementById(`dbg-${k}`);
              if (chk) chk.checked = loadedSettings[k];
            }
          }
          saveModeDebugStats(this.ctx.getMode());
          this.applyDifficultyCurvesLive();
        },
        onOpenCurves: () => {
          if (this.curvesFloatPanel) {
            this.curvesFloatPanel.classList.remove('hidden');
            if (this.curveEditor) {
              if (this.curveEditor.curveDefs.some((d) => d.id === 'difficulty')) {
                this.curveEditor.activeId = 'difficulty';
              }
              this.curveEditor.refresh();
            }
          }
        },
        onMutate: () => {
          this.ctx.onSpawnMapMutate?.();
          this.syncSpawnMapLists();
        },
        onSpikeClusterLive: (cluster) => this.ctx.onSpikeClusterLive?.(cluster),
        onMovePlayerToCluster: (cluster) => this.ctx.onMovePlayerToCluster?.(cluster),
        onIslandDragMove: (idx, isl) => this.ctx.onIslandDragMove?.(idx, isl),
        onIslandsChanged: (kind) => this.ctx.onIslandsChanged?.(kind),
        onMovePlayerToIsland: (isl, idx) => this.ctx.onMovePlayerToIsland?.(isl, idx),
        onCoralPaintChange: (active) => this.ctx.onCoralPaintChange?.(active),
        onRespawnNow: () => this.ctx.respawnSpawnFieldNow(),
        onRespawnCluster: (cluster) => this.ctx.respawnSingleClusterNow?.(cluster),
        onToggleLivePause: (paused) => this.ctx.setLiveEditPaused?.(paused),
        onLiveModeChange: (live) => {
          this.spawnMapFloatPanel?.classList.toggle('live-mode', Boolean(live));
        },
        onToast: (msg, color) => hud.showToast(msg, color),
      });
    }

    makeFloatingWindowDraggable(this.curvesFloatPanel, this.curvesFloatHeader, 120);
    makeFloatingWindowDraggable(this.spawnMapFloatPanel, this.spawnMapFloatHeader, 160);
  }

  _bindEvents() {
    const { hud, environment, deliveryManager, crazyDelivery, itemManager, monsters } = this.ctx;

    this.debugBtn?.addEventListener('click', () => this.toggle());
    this.debugCloseBtn?.addEventListener('click', () => this.toggle());

    document.getElementById('btn-curves-scale-down')?.addEventListener('click', () => {
      this._applyCurvesUiScale(this.curvesUiScale - 0.1);
    });
    document.getElementById('btn-curves-scale-up')?.addEventListener('click', () => {
      this._applyCurvesUiScale(this.curvesUiScale + 0.1);
    });
    document.getElementById('btn-curves-close')?.addEventListener('click', () => {
      this.curvesFloatPanel?.classList.add('hidden');
    });

    this.spawnMapPopoutBtn?.addEventListener('click', () => {
      if (this.spawnMapPopoutWin && !this.spawnMapPopoutWin.closed) {
        this.dockSpawnMap();
      } else {
        this.popOutSpawnMap();
      }
    });
    document.getElementById('btn-spawn-map-scale-down')?.addEventListener('click', () => {
      this._applySpawnMapUiScale(this.spawnMapUiScale - 0.1);
    });
    document.getElementById('btn-spawn-map-scale-up')?.addEventListener('click', () => {
      this._applySpawnMapUiScale(this.spawnMapUiScale + 0.1);
    });
    document.getElementById('btn-spawn-map-close')?.addEventListener('click', () => {
      if (this.spawnMapPopoutWin && !this.spawnMapPopoutWin.closed) {
        this.dockSpawnMap();
      }
      this.spawnMapEditor?.islandEditor?.setCoralPaintActive?.(false, { silent: true });
      this.spawnMapFloatPanel?.classList.add('hidden');
      this.ctx.setLiveEditPaused?.(false);
    });

    // Debug panel tabs
    document.querySelectorAll('.dbg-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.tab;
        if (target === 'curves') {
          this.curvesFloatPanel?.classList.toggle('hidden');
          if (!this.curvesFloatPanel?.classList.contains('hidden')) {
            this.curveEditor?.refresh();
          }
          return;
        }
        if (target === 'spawnmap') {
          if (this.spawnMapPopoutWin && !this.spawnMapPopoutWin.closed) {
            this.spawnMapPopoutWin.focus();
            this.spawnMapEditor?.refresh();
            return;
          }
          const isNowHidden = this.spawnMapFloatPanel?.classList.toggle('hidden');
          if (!isNowHidden) {
            this.spawnMapEditor?.setEditorMode('clusters');
          } else {
            this.spawnMapEditor?.islandEditor?.setCoralPaintActive?.(false, { silent: true });
          }
          return;
        }
        document.querySelectorAll('.dbg-tab').forEach((b) => {
          if (b.dataset.tab !== 'curves' && b.dataset.tab !== 'spawnmap') {
            b.classList.toggle('active', b === tabBtn);
          }
        });
        document.getElementById('dbg-tab-general')?.classList.toggle('hidden', target !== 'general');
        document.getElementById('dbg-tab-ocean')?.classList.toggle('hidden', target !== 'ocean');
        document.getElementById('dbg-tab-ship')?.classList.toggle('hidden', target !== 'ship');
        document.getElementById('dbg-tab-obstacles')?.classList.toggle('hidden', target !== 'obstacles');
        document.getElementById('dbg-tab-monsters')?.classList.toggle('hidden', target !== 'monsters');
        document.getElementById('dbg-tab-bulletfish')?.classList.toggle('hidden', target !== 'bulletfish');
        document.getElementById('dbg-tab-ships')?.classList.toggle('hidden', target !== 'ships');
        document.getElementById('dbg-tab-items')?.classList.toggle('hidden', target !== 'items');
      });
    });

    // Sliders
    for (const key of DEBUG_SLIDER_KEYS) {
      const input = document.getElementById(`dbg-${key}`);
      const valEl = document.getElementById(`val-${key}`);
      if (!input || !valEl) continue;
      input.addEventListener('input', () => {
        const val = parseFloat(input.value);
        BASE_SHIP_STATS[key] = val;
        valEl.textContent = formatDebugVal(key, val);

        const phase = this.ctx.getPhase();
        const mode = this.ctx.getMode();
        const ships = this.ctx.getShips();
        const player = this.ctx.getPlayer();
        const wave = this.ctx.getWave();

        if (key === 'worldScale') {
          this.applyWorldScaleLive();
        } else if (
          key === 'waterPatternScale' ||
          key === 'waterPatternBlend' ||
          key === 'waterSubCausticBlend' ||
          key === 'waterFoamScale' ||
          key === 'waterSwellBlend' ||
          key === 'waterFoamAmount' ||
          key === 'waterDepthPoolBlend' ||
          key === 'waterWaveNormalStrength' ||
          key === 'waterSunGlare' ||
          key === 'waterReflection' ||
          key === 'waterFresnel' ||
          key === 'waterRoughness' ||
          key === 'islandShoreWidth' ||
          key === 'islandShoreFoam' ||
          key === 'coralReefDensity' ||
          key === 'coralReefScale' ||
          key === 'coralReefSpikiness' ||
          key === 'coralReefVibrance'
        ) {
          environment.syncWaterUniforms();
        } else if (key === 'enemyCount' && phase === 'playing') {
          this.ctx.setEnemyCountLive(Math.round(val));
        } else if ((key === 'enemyBaseHp' || key === 'enemyHpPerWave') && phase === 'playing') {
          const targetMaxHp = Math.max(
            1,
            BASE_SHIP_STATS.enemyBaseHp + (wave - 1) * BASE_SHIP_STATS.enemyHpPerWave
          );
          for (const s of ships) {
            if (s.alive && s.team === 'yellow' && !s.isIronclad) {
              const ratio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
              s.maxHp = targetMaxHp;
              s.hp = Math.max(1, targetMaxHp * ratio);
              s._updateHealthBar();
              s._updateEnergyRing?.();
            }
          }
        } else if (key === 'ironcladHp' && phase === 'playing') {
          const targetMaxHp = Math.max(
            10,
            Math.round(val * getDifficultyCurveValue('enemyHp', this.ctx.getDifficultyStage()))
          );
          for (const s of ships) {
            if (s.alive && s.isIronclad) {
              const ratio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
              s.maxHp = targetMaxHp;
              s.hp = Math.max(1, targetMaxHp * ratio);
              s._updateHealthBar();
              s._updateEnergyRing?.();
            }
          }
        } else if (key === 'turtleCount') {
          this.applyTurtleCountLive();
        } else if (key === 'icebergCount') {
          this.applyIcebergCountLive();
        } else if (key === 'crazyMasterTime' && phase === 'playing' && mode === 'crazy' && crazyDelivery.active) {
          crazyDelivery.masterTimeLeft = Math.max(5, val);
          crazyDelivery.timeUpTriggered = false;
          hud.pulseMetric('crazyTime');
        } else if (
          (key === 'crazySpikeClusters' ||
            key === 'crazySpikeClusterRadius' ||
            key === 'crazySpikeWallCount' ||
            key === 'crazySpikeWallScale' ||
            key === 'crazySwitchCount') &&
          crazyDelivery.active
        ) {
          crazyDelivery.respawnObstacles();
        } else if (key === 'uberMaxCargo' && phase === 'playing' && mode === 'uber' && deliveryManager.active) {
          deliveryManager.requiredQuota = Math.max(1, deliveryManager.getMaxCargo() - 4);
        } else if (key === 'cannonScale') {
          for (const s of ships) {
            if (s.alive) s._rebuildCannons();
          }
        } else if (
          (key === 'cannonRange' || key === 'blastRadius' || key === 'bomberBlastRadius') &&
          player &&
          player.isPlayer
        ) {
          player._rebuildAimGuides();
        } else if (
          key === 'wheelFailChance' ||
          key === 'gambleFailChance' ||
          key.startsWith('wheel')
        ) {
          this._updateWheelShareSummary();
          this.ctx.onWheelChanceChanged?.();
        } else {
          this.applyMonsterSliderLive(key, val);
        }
      });
      input.addEventListener('change', () => {
        try {
          saveModeDebugStats(this.ctx.getMode());
        } catch {
          // ignore storage errors
        }
      });
    }

    // Topology toggle (for modes with allowTopologyToggle)
    document.getElementById('dbg-crazyTopology')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.crazyTopology = e.target.value === 'board' ? 'board' : 'sphere';
      const cfg = getModeConfig(this.ctx.getMode());
      if (cfg.world.allowTopologyToggle) {
        const useBoard = BASE_SHIP_STATS.crazyTopology === 'board';
        setWorldTopology(useBoard ? 'board' : 'sphere');
        environment.setTopology(useBoard ? 'board' : 'sphere');
        environment.updateWorldScale();
        this.ctx.onTopologyChangedLive(useBoard);
        this.spawnMapEditor?.refresh();
        hud.showToast(useBoard ? '🗺️ FLAT SEA TOPOLOGY' : '🌐 SPHERICAL GLOBE TOPOLOGY', '#38bdf8');
      }
      try { saveModeDebugStats(this.ctx.getMode()); } catch {}
    });

    // Cash debug helpers
    const applyDebugCash = (amount) => {
      const next = deliveryManager.setCash(amount);
      const uberCashEl = document.getElementById('dbg-uberCash');
      if (uberCashEl && document.activeElement !== uberCashEl) {
        uberCashEl.value = String(next);
      }
      hud.pulseMetric('cash');
      if (deliveryManager.shopOpen) this.ctx.renderHarborShop?.();
    };
    const dbgUberCashEl = document.getElementById('dbg-uberCash');
    dbgUberCashEl?.addEventListener('input', () => {
      const raw = Number(dbgUberCashEl.value);
      if (!Number.isFinite(raw)) return;
      applyDebugCash(raw);
    });
    dbgUberCashEl?.addEventListener('change', () => {
      const next = deliveryManager.setCash(dbgUberCashEl.value);
      dbgUberCashEl.value = String(next);
      hud.pulseMetric('cash');
      if (deliveryManager.shopOpen) this.ctx.renderHarborShop?.();
    });
    document.getElementById('btn-dbg-add-cash')?.addEventListener('click', () => {
      applyDebugCash((deliveryManager.cash || 0) + 250);
      if (dbgUberCashEl) dbgUberCashEl.value = String(deliveryManager.cash || 0);
    });
    document.getElementById('btn-dbg-reset-cash')?.addEventListener('click', () => {
      applyDebugCash(0);
      if (dbgUberCashEl) dbgUberCashEl.value = '0';
    });
    document.getElementById('btn-dbg-wake-next')?.addEventListener('click', () => {
      this.ctx.wakeWorld?.wakeNextShrineForDebug?.();
    });

    // Toggles
    const autoSaveDebug = () => {
      try { saveModeDebugStats(this.ctx.getMode()); } catch {}
    };
    document.getElementById('btn-open-island-editor')?.addEventListener('click', () => {
      if (this.spawnMapFloatPanel) {
        this.spawnMapFloatPanel.classList.remove('hidden');
      }
      this.spawnMapEditor?.setEditorMode('islands');
    });

    document.getElementById('dbg-rainEnabled')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.rainEnabled = e.target.checked;
      autoSaveDebug();
    });
    document.getElementById('dbg-godMode')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.godMode = e.target.checked;
      const player = this.ctx.getPlayer();
      if (BASE_SHIP_STATS.godMode && player && player.alive) {
        player.hp = player.maxHp;
        player.boostGauge = 1.0;
        player._updateEnergyRing?.();
        hud.showToast('🛠 DEV MODE ON (∞ ENERGY, BOOST & TIME)', '#4ade80');
      } else if (!BASE_SHIP_STATS.godMode) {
        hud.showToast('🛠 DEV MODE OFF', '#94a3b8');
      }
      autoSaveDebug();
    });
    document.getElementById('dbg-debugBlastGrid')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.debugBlastGrid = e.target.checked;
      autoSaveDebug();
    });
    document.getElementById('dbg-crazyDeliveryFireworks')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.crazyDeliveryFireworks = e.target.checked;
      autoSaveDebug();
    });
    document.getElementById('dbg-fishSchoolBubbleTrack')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.fishSchoolBubbleTrack = e.target.checked;
      autoSaveDebug();
    });
    document.getElementById('dbg-cargoWhipWaveEnabled')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.cargoWhipWaveEnabled = e.target.checked;
      autoSaveDebug();
    });
    document.getElementById('dbg-sawSharkPackAlert')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.sawSharkPackAlert = e.target.checked;
      autoSaveDebug();
    });
    document.getElementById('dbg-sawSharkBooMode')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.sawSharkBooMode = e.target.checked;
      autoSaveDebug();
    });
    for (const key of WATER_LAYER_TOGGLE_KEYS) {
      document.getElementById(`dbg-${key}`)?.addEventListener('change', (e) => {
        BASE_SHIP_STATS[key] = e.target.checked;
        environment.syncWaterUniforms();
        autoSaveDebug();
      });
    }
    document.getElementById('dbg-ironcladShotPattern')?.addEventListener('change', (e) => {
      BASE_SHIP_STATS.ironcladShotPattern = e.target.value;
      autoSaveDebug();
    });
    document.getElementById('dbg-playerShipType')?.addEventListener('change', (e) => {
      const nextType = switchPlayerShipType(e.target.value);
      const player = this.ctx.getPlayer();
      const ships = this.ctx.getShips?.() || [];
      if (player && player.setShipType) {
        player.setShipType(nextType);
        player._rebuildAimGuides?.();
        player._updateEnergyRing?.();
      }
      for (const s of ships) {
        if (s.alive) s._rebuildCannons?.();
      }
      this.syncInputs();
      autoSaveDebug();
      hud.showToast(
        nextType === 'bowCannon'
          ? '🚢 BOW CANNON VANGUARD (HOLD Q/E OR CLICK TO CHARGE)'
          : '⛵ BROADSIDE FRIGATE',
        nextType === 'bowCannon' ? '#38bdf8' : '#fef08a'
      );
    });
    document.getElementById('btn-spawn-ironclad')?.addEventListener('click', () => {
      if (this.ctx.getPhase() !== 'playing') return;
      this.ctx.spawnDebugEnemy('ironclad');
    });
    document.getElementById('btn-dbg-spawn-bullet-turtle')?.addEventListener('click', () => {
      const player = this.ctx.getPlayer();
      if (!player || !player.alive) return;
      monsters.spawnBulletTurtlePack(player.position, player.position, { player });
    });

    for (const key of ENEMY_TOGGLE_KEYS) {
      document.getElementById(`dbg-${key}`)?.addEventListener('change', (e) => {
        BASE_SHIP_STATS[key] = e.target.checked;
        this.applyEnemyToggleLive(key, e.target.checked);
        autoSaveDebug();
      });
    }
    for (const key of ITEM_TOGGLE_KEYS) {
      document.getElementById(`dbg-${key}`)?.addEventListener('change', (e) => {
        BASE_SHIP_STATS[key] = e.target.checked;
        if (!e.target.checked && this.ctx.getPhase() === 'playing') {
          itemManager.removeByItemId(ITEM_TOGGLE_MAP[key]);
        }
        autoSaveDebug();
      });
    }

    // Bottom action buttons
    document.getElementById('dbg-save')?.addEventListener('click', () => {
      const mode = this.ctx.getMode();
      try {
        saveModeDebugStats(mode, { syncServer: true });
        const label = MODE_LABELS[mode] || mode.toUpperCase();
        hud.showToast(`💾 ${label} SAVED`, '#f5efe0');
      } catch {
        hud.showToast('SAVE FAILED', '#e07660');
      }
    });
    document.getElementById('dbg-heal')?.addEventListener('click', () => {
      const player = this.ctx.getPlayer();
      if (player && player.alive) {
        player.hp = player.maxHp;
        player.boostGauge = 1.0;
        player._updateEnergyRing?.();
        if (this.ctx.getMode() === 'uber' && deliveryManager.active) {
          deliveryManager.orderTimeLeft = deliveryManager.orderTimeLimit;
          deliveryManager.timeUpTriggered = false;
          hud.pulseMetric('time');
          hud.showToast('✚ HULL, BOOST & TIME RESTORED', '#8edbd6');
        } else {
          hud.showToast('✚ HULL & BOOST RESTORED', '#8edbd6');
        }
      }
    });
    document.getElementById('dbg-restart')?.addEventListener('click', () => {
      this.ctx.startNewGame();
    });
    document.getElementById('dbg-reset')?.addEventListener('click', () => {
      const mode = this.ctx.getMode();
      resetModeDebugStats(mode);
      this.syncInputs();
      this.ctx.environment.syncWaterUniforms?.();
      this.applyWorldScaleLive();
      this.applyTurtleCountLive();
      this.applyIcebergCountLive();
      for (const s of this.ctx.getShips()) {
        if (s.alive) s._rebuildCannons();
      }
      if (this.ctx.getPhase() === 'playing') {
        for (const key of ENEMY_TOGGLE_KEYS) {
          this.applyEnemyToggleLive(key, BASE_SHIP_STATS[key]);
        }
      }
      const label = MODE_LABELS[mode] || mode.toUpperCase();
      hud.showToast(`⚙ ${label} DEFAULTS`, '#f5efe0');
    });
  }

  _buildCategorySubtabs() {
    for (const cat of SPAWN_CATEGORIES) {
      const bar = document.getElementById(`dbg-subtabs-${cat.id}`);
      const tabPane = document.getElementById(`dbg-tab-${cat.id}`);
      if (!bar || !tabPane) continue;
      bar.innerHTML = '';
      const items = SPAWN_ENEMY_TYPE_LIST.filter((t) => t.category === cat.id);
      items.forEach((def, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dbg-subtab' + (idx === 0 ? ' active' : '');
        btn.dataset.spawnSubtab = def.id;
        btn.textContent = `${def.icon} ${def.short}`;
        btn.addEventListener('click', () => {
          bar.querySelectorAll('.dbg-subtab').forEach((b) => b.classList.toggle('active', b === btn));
          tabPane.querySelectorAll('[data-spawn-pane]').forEach((pane) => {
            pane.classList.toggle('hidden', pane.dataset.spawnPane !== def.id);
          });
        });
        bar.appendChild(btn);
      });
      if (items.length > 0) {
        const firstId = items[0].id;
        tabPane.querySelectorAll('[data-spawn-pane]').forEach((pane) => {
          pane.classList.toggle('hidden', pane.dataset.spawnPane !== firstId);
        });
      }
    }
  }

  _applyCurvesUiScale(next) {
    this.curvesUiScale = Math.max(0.75, Math.min(1.6, Number(next.toFixed(2))));
    if (this.curvesFloatPanel) this.curvesFloatPanel.style.zoom = String(this.curvesUiScale);
    if (this.curvesScaleReadout) {
      this.curvesScaleReadout.textContent = `${Math.round(this.curvesUiScale * 100)}%`;
    }
    this.curveEditor?.refresh();
    this.syncSpawnMapLists();
  }

  _applySpawnMapUiScale(next) {
    this.spawnMapUiScale = Math.max(0.75, Math.min(1.5, Number(next.toFixed(2))));
    if (this.spawnMapFloatPanel) this.spawnMapFloatPanel.style.zoom = String(this.spawnMapUiScale);
    if (this.spawnMapScaleReadout) {
      this.spawnMapScaleReadout.textContent = `${Math.round(this.spawnMapUiScale * 100)}%`;
    }
    this.spawnMapEditor?.refresh();
  }

  toggle() {
    const isHidden = this.debugPanel.classList.toggle('hidden');
    this.debugBtn.classList.toggle('active', !isHidden);
    if (!isHidden) {
      const crazyTopoEl = document.getElementById('dbg-crazyTopology');
      if (crazyTopoEl) crazyTopoEl.value = BASE_SHIP_STATS.crazyTopology || 'sphere';
      const uberCashEl = document.getElementById('dbg-uberCash');
      if (uberCashEl) uberCashEl.value = String(this.ctx.deliveryManager.cash || 0);
    }
  }

  handleKeydown(e) {
    const code = e.code;
    if (
      this.spawnMapFloatPanel &&
      !this.spawnMapFloatPanel.classList.contains('hidden') &&
      document.activeElement?.tagName !== 'INPUT'
    ) {
      if ((e.ctrlKey || e.metaKey) && code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        this.spawnMapEditor?.undo();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && (code === 'KeyY' || (code === 'KeyZ' && e.shiftKey))) {
        e.preventDefault();
        this.spawnMapEditor?.redo();
        return true;
      }
      if (code === 'Delete' || code === 'Backspace') {
        e.preventDefault();
        this.spawnMapEditor?.deleteSelected();
        return true;
      }
    }
    if (
      this.curvesFloatPanel &&
      !this.curvesFloatPanel.classList.contains('hidden') &&
      document.activeElement?.tagName !== 'INPUT'
    ) {
      if ((e.ctrlKey || e.metaKey) && code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        this.curveEditor?.undo();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && (code === 'KeyY' || (code === 'KeyZ' && e.shiftKey))) {
        e.preventDefault();
        this.curveEditor?.redo();
        return true;
      }
    }
    return false;
  }

  syncMode(modeId) {
    const cfg = getModeConfig(modeId);
    this.curveEditor?.setModeConfig({
      curveDefs: getModeCurveDefs(modeId),
      getStageLabel: () => cfg.curves?.stageLabel || 'WAVE',
    });
    this.spawnMapEditor?.refresh();
    this.syncInputs();
  }

  syncSpawnMapLists() {
    const { spawnField } = this.ctx;
    for (const cat of SPAWN_CATEGORIES) {
      const listEl = document.getElementById(`dbg-sync-${cat.id}`);
      if (!listEl) continue;
      listEl.innerHTML = '';
      const items = SPAWN_ENEMY_TYPE_LIST.filter((t) => t.category === cat.id);
      for (const def of items) {
        const count = spawnField.clusters.filter((c) => c.enemyType === def.id).length;
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'dbg-sync-row';
        row.style.setProperty('--sm-color', def.color);
        row.title = `Open Spawn Map & select all ${def.label} clusters`;
        row.innerHTML = `
          <span>${def.icon} ${def.label}</span>
          <span class="dbg-sync-badge">${count} on map</span>
        `;
        row.addEventListener('click', () => {
          if (this.spawnMapFloatPanel) this.spawnMapFloatPanel.classList.remove('hidden');
          if (this.spawnMapEditor) {
            this.spawnMapEditor.activeCategory = cat.id;
            this.spawnMapEditor._selectAllOfType(def.id);
          }
        });
        listEl.appendChild(row);
      }
    }
  }

  _updateWheelShareSummary() {
    const el = document.getElementById('val-wheelCashRemain');
    if (!el) return;
    const isCrazy = this.ctx.getMode() === 'crazy';
    const clamp60 = (k, d) => Math.max(0, Math.min(0.60, Number(BASE_SHIP_STATS[k] ?? d)));
    const bust = Math.max(0, Math.min(0.75, Number(BASE_SHIP_STATS.wheelFailChance ?? 0.15)));
    const god = clamp60('wheelGodModePct', 0.09);
    const fix = isCrazy ? clamp60('wheelFixCargoPct', 0.09) : 0;
    const boost = clamp60('wheelFillBoostPct', 0.10);
    const time = isCrazy ? clamp60('wheelTimePct', 0.11) : 0;
    const magnet = clamp60('wheelMagnetPct', 0.06);
    const wave = clamp60('wheelWaveClearPct', 0.06);
    const perf = isCrazy ? clamp60('wheelPerfectUpPct', 0.06) : 0;
    const tail = clamp60('wheelTailwindPct', 0.06);
    const freeze = isCrazy ? clamp60('wheelFreezeClockPct', 0.06) : 0;
    const used = bust + god + fix + boost + time + magnet + wave + perf + tail + freeze;
    const remain = Math.max(0, 1 - used);
    if (used > 1.005) {
      el.textContent = `0% (scaled ${Math.round(used * 100)}%)`;
      el.style.color = '#fb923c';
    } else {
      el.textContent = `${Math.round(remain * 100)}%`;
      el.style.color = '#fde047';
    }
  }

  syncInputs() {
    const mode = this.ctx.getMode();
    const badge = document.getElementById('debug-mode-badge');
    if (badge) {
      badge.textContent = `DEBUG · ${MODE_LABELS[mode] || mode.toUpperCase()}`;
    }
    this._updateWheelShareSummary();
    document.querySelectorAll('#debug-panel [data-modes]').forEach((el) => {
      const allowed = el.dataset.modes.split(/\s+/);
      el.classList.toggle('hidden', !allowed.includes(mode));
    });

    for (const key of DEBUG_SLIDER_KEYS) {
      const input = document.getElementById(`dbg-${key}`);
      const valEl = document.getElementById(`val-${key}`);
      if (!input || !valEl) continue;
      input.value = String(BASE_SHIP_STATS[key]);
      valEl.textContent = formatDebugVal(key, BASE_SHIP_STATS[key]);
    }
    const rainCheck = document.getElementById('dbg-rainEnabled');
    if (rainCheck) rainCheck.checked = Boolean(BASE_SHIP_STATS.rainEnabled);
    const godCheck = document.getElementById('dbg-godMode');
    if (godCheck) godCheck.checked = Boolean(BASE_SHIP_STATS.godMode);
    const gridCheck = document.getElementById('dbg-debugBlastGrid');
    if (gridCheck) gridCheck.checked = Boolean(BASE_SHIP_STATS.debugBlastGrid);
    const fwCheck = document.getElementById('dbg-crazyDeliveryFireworks');
    if (fwCheck) fwCheck.checked = BASE_SHIP_STATS.crazyDeliveryFireworks !== false;
    const fsTrackCheck = document.getElementById('dbg-fishSchoolBubbleTrack');
    if (fsTrackCheck) fsTrackCheck.checked = Boolean(BASE_SHIP_STATS.fishSchoolBubbleTrack);
    const whipWaveCheck = document.getElementById('dbg-cargoWhipWaveEnabled');
    if (whipWaveCheck) whipWaveCheck.checked = BASE_SHIP_STATS.cargoWhipWaveEnabled !== false;
    const packAlertCheck = document.getElementById('dbg-sawSharkPackAlert');
    if (packAlertCheck) packAlertCheck.checked = Boolean(BASE_SHIP_STATS.sawSharkPackAlert);
    const booCheck = document.getElementById('dbg-sawSharkBooMode');
    if (booCheck) booCheck.checked = Boolean(BASE_SHIP_STATS.sawSharkBooMode);
    for (const key of WATER_LAYER_TOGGLE_KEYS) {
      const el = document.getElementById(`dbg-${key}`);
      if (el) el.checked = BASE_SHIP_STATS[key] !== false;
    }
    for (const key of ENEMY_TOGGLE_KEYS) {
      const el = document.getElementById(`dbg-${key}`);
      if (el) el.checked = Boolean(BASE_SHIP_STATS[key]);
    }
    for (const key of ITEM_TOGGLE_KEYS) {
      const el = document.getElementById(`dbg-${key}`);
      if (el) el.checked = BASE_SHIP_STATS[key] !== false;
    }
    const shotPatEl = document.getElementById('dbg-ironcladShotPattern');
    if (shotPatEl) shotPatEl.value = BASE_SHIP_STATS.ironcladShotPattern || 'linear';
    const playerShipTypeEl = document.getElementById('dbg-playerShipType');
    if (playerShipTypeEl) playerShipTypeEl.value = BASE_SHIP_STATS.playerShipType || 'broadside';
    const crazyTopoEl = document.getElementById('dbg-crazyTopology');
    if (crazyTopoEl) crazyTopoEl.value = BASE_SHIP_STATS.crazyTopology || 'sphere';
    const uberCashEl = document.getElementById('dbg-uberCash');
    if (uberCashEl) uberCashEl.value = String(this.ctx.deliveryManager.cash || 0);
    this.curveEditor?.refresh();
    this.syncSpawnMapLists();
  }

  applyDifficultyCurvesLive() {
    const mode = this.ctx.getMode();
    const cfg = getModeConfig(mode);
    const stage = this.ctx.getDifficultyStage();
    const ev = evaluateModeCurves(mode, stage);

    if (cfg.spawnMap?.enabled) {
      this.ctx.spawnField.setDifficultyMult(ev.difficultyMult, this.ctx.getSpawnObstacles());
      this.spawnMapEditor?.refresh();
    }
    if (this.ctx.getPhase() !== 'playing') return;
    for (const s of this.ctx.getShips()) {
      if (s.alive && s.team === 'yellow') {
        const clusterSpd = s.spawnCluster?.stats?.speedMult ?? 1.0;
        s.difficultySpeedMult = ev.speedMult * (cfg.spawnMap?.enabled ? clusterSpd : 1.0);
        s.difficultyFireRateMult = ev.fireRateMult;
      }
    }
  }

  applyWorldScaleLive() {
    const player = this.ctx.getPlayer();
    const prevB = player ? player.lastBoardHalf : getBoardHalfSize();
    this.ctx.environment.updateWorldScale();
    const nextB = getBoardHalfSize();
    const ratio = prevB > 1 ? nextB / prevB : 1;
    this.ctx.coverManager.syncToPlanetRadius();
    this.ctx.monsters.syncToPlanetRadius();
    this.ctx.deliveryManager.syncWorldScale(ratio);
    this.ctx.crazyDelivery?.syncWorldScale?.(ratio, prevB);
    this.ctx.neonMode?.syncWorldScale?.();
    this.ctx.wakeWorld?.syncWorldScale?.();
    for (const s of this.ctx.getShips()) {
      s.syncToPlanetRadius();
    }
    const cfg = getModeConfig(this.ctx.getMode());
    if (cfg.spawnMap?.enabled) {
      this.ctx.spawnField.rebuildAllSlots(this.ctx.getSpawnObstacles());
    }
    this.spawnMapEditor?.refresh();
  }

  applyMonsterSliderLive(key, val) {
    const m = this.ctx.monsters;
    if (!m) return;
    const rescaleHp = (ent, nextMax, colorHex) => {
      if (!ent || !ent.alive) return;
      const ratio = ent.maxHp > 0 ? Math.max(0.05, Math.min(1, ent.hp / ent.maxHp)) : 1;
      ent.maxHp = Math.max(10, Math.round(nextMax));
      ent.hp = Math.max(1, ent.maxHp * ratio);
      if (ent.hpBar) drawHealthBar(ent.hpBar, ent.hp / ent.maxHp, colorHex);
    };

    if (key === 'octopusScale') {
      for (const o of m.octopuses || []) {
        if (o.alive) o.syncScale?.();
      }
    } else if (key === 'octopusHp') {
      for (const o of m.octopuses || []) {
        rescaleHp(o, val * (o.isAlpha ? 2.2 : 1.0) * (o.hpMult || 1.0), '#c084fc');
      }
    } else if (key === 'octopusSpeed') {
      for (const o of m.octopuses || []) {
        if (o.alive) o.baseSpeed = val * (o.speedMult || 1.0);
      }
    } else if (key.startsWith('smallBomb') || key.startsWith('largeBomb')) {
      const wantLarge = key.startsWith('largeBomb');
      for (const bf of m.bombFish || []) {
        if (!bf.alive || Boolean(bf.isLarge) !== wantLarge) continue;
        if (key.endsWith('Hp')) rescaleHp(bf, val * (bf.hpMult || 1.0), wantLarge ? '#f87171' : '#fb923c');
        else if (key.endsWith('Speed')) bf.baseSpeed = val * (bf.speedMult || 1.0);
        else if (key.endsWith('Damage')) bf.damage = Math.max(1, Math.round(val * (bf.damageMult || 1.0)));
        else if (key.endsWith('BlastRadius')) bf.blastRadius = val;
      }
    } else if (key === 'fishSchoolSpeed') {
      for (const fs of m.fishSchools || []) {
        if (fs.alive) fs.speed = val * (fs.speedMult || 1.0);
      }
    } else if (key === 'fishSchoolSpawnDelay') {
      for (const fs of m.fishSchools || []) {
        if (fs.alive) {
          fs.windupTime = Math.max(0.2, val);
          fs.maxAge = fs.windupTime + 11.5;
        }
      }
    } else if (key === 'fishSchoolMinCount' || key === 'fishSchoolMaxCount') {
      const lo = Math.min(BASE_SHIP_STATS.fishSchoolMinCount ?? 5, BASE_SHIP_STATS.fishSchoolMaxCount ?? 9);
      const hi = Math.max(BASE_SHIP_STATS.fishSchoolMinCount ?? 5, BASE_SHIP_STATS.fishSchoolMaxCount ?? 9);
      for (const fs of m.fishSchools || []) {
        if (fs.alive && fs.age < fs.windupTime && (fs.schoolSize < lo || fs.schoolSize > hi)) {
          fs.schoolSize = Math.max(lo, Math.min(hi, fs.schoolSize));
          fs._layoutActiveFish?.();
        }
      }
    } else if (key.startsWith('electricEel')) {
      for (const eel of m.electricEels || []) {
        if (!eel.alive) continue;
        if (key === 'electricEelHp') rescaleHp(eel, val * (eel.hpMult || 1.0), '#22d3ee');
        else if (key === 'electricEelDamage') eel.damage = Math.max(1, Math.round(val * (eel.damageMult || 1.0)));
        else if (key === 'electricEelShockRadius') eel.shockRadius = val;
        else if (key === 'electricEelTelegraph') eel.telegraphDur = Math.max(0.3, val);
        else if (key === 'electricEelRestSec') eel.submergeDur = Math.max(0.4, val);
      }
    } else if (key.startsWith('sawShark')) {
      for (const sh of m.sawSharks || []) {
        if (!sh.alive) continue;
        if (key === 'sawSharkHp') rescaleHp(sh, val * (sh.hpMult || 1.0), '#f97316');
        else if (key === 'sawSharkDamage') sh.blastDamage = Math.max(8, Math.round(val * (sh.damageMult || 1.0)));
        else if (key === 'sawSharkBlastRadius') sh.blastRadius = val;
        else if (key === 'sawSharkFovDeg' || key === 'sawSharkViewRange') sh._updateVisionCone?.();
      }
    }
  }

  applyTurtleCountLive() {
    if (!this.ctx.coverManager.active || !isBoardMode()) return;
    const player = this.ctx.getPlayer();
    const near = player ? player.position : new THREE.Vector3(0, 0, 12);
    this.ctx.coverManager.setTurtleCount(BASE_SHIP_STATS.turtleCount, this.ctx.findSafeSpawnDir, near);
  }

  applyIcebergCountLive() {
    if (!this.ctx.coverManager.active || !isBoardMode()) return;
    const player = this.ctx.getPlayer();
    const near = player ? player.position : new THREE.Vector3(0, 0, 12);
    this.ctx.coverManager.setIcebergCount(BASE_SHIP_STATS.icebergCount, this.ctx.findSafeSpawnDir, near);
  }

  applyEnemyToggleLive(key, enabled) {
    const player = this.ctx.getPlayer();
    if (this.ctx.getPhase() !== 'playing' || !player) return;
    const { monsters, findSafeSpawnDir } = this.ctx;
    if (key === 'enableEnemyShips') {
      this.ctx.setEnemyCountLive(enabled ? BASE_SHIP_STATS.enemyCount : 0);
    } else if (key === 'enableSmallBombFish') {
      if (!enabled) monsters.removeByType('smallBombFish');
      else if (!monsters.bombFish.some((b) => !b.isLarge && b.alive)) {
        monsters.spawnBombFish(findSafeSpawnDir(player.position, 24, 42), false);
        monsters.spawnBombFish(findSafeSpawnDir(player.position, 24, 42), false);
      }
    } else if (key === 'enableLargeBombFish') {
      if (!enabled) monsters.removeByType('largeBombFish');
      else if (!monsters.bombFish.some((b) => b.isLarge && b.alive)) {
        monsters.spawnBombFish(findSafeSpawnDir(player.position, 28, 46), true);
      }
    } else if (key === 'enableFishSchools') {
      if (!enabled) monsters.removeByType('fishSchool');
      else if (monsters.fishSchools.length === 0) {
        monsters.spawnFishSchool(findSafeSpawnDir(player.position, 34, 52), player.position, null, { player });
      }
    } else if (key === 'enableOctopus') {
      if (!enabled) monsters.removeByType('octopus');
      else if (monsters.octopuses.length === 0) {
        monsters.spawnOctopus(findSafeSpawnDir(player.position, 28, 46));
      }
    } else if (key === 'enableElectricEel') {
      if (!enabled) monsters.removeByType('electricEel');
      else if ((monsters.electricEels || []).length === 0) {
        monsters.spawnElectricEel(findSafeSpawnDir(player.position, 24, 44));
      }
    } else if (key === 'enableSawShark') {
      if (!enabled) monsters.removeByType('sawShark');
      else if ((monsters.sawSharks || []).length === 0) {
        const pack = Math.max(1, Math.round(BASE_SHIP_STATS.sawSharkPackSize ?? 3));
        monsters.spawnSawSharkCluster(findSafeSpawnDir(player.position, 26, 46), pack);
      }
    } else if (key === 'enableBulletTurtle') {
      if (!enabled) monsters.removeByType('bulletTurtle');
      else if ((monsters.bulletTurtles || []).length === 0) {
        monsters.spawnBulletTurtlePack(player.position, player.position, { player });
      }
    }
  }

  refreshSpawnMap() {
    this.spawnMapEditor?.refresh();
  }

  popOutSpawnMap() {
    if (!this.spawnMapFloatPanel) return false;
    if (this.spawnMapPopoutWin && !this.spawnMapPopoutWin.closed) {
      this.spawnMapPopoutWin.focus();
      return true;
    }

    const win = window.open(
      '',
      'broadside_spawn_map_editor',
      'width=1020,height=740,resizable=yes,scrollbars=no'
    );
    if (!win) {
      this.ctx.hud?.showToast?.(
        '⚠️ Pop-up blocked — allow pop-ups to detach Spawn Map',
        '#f87171'
      );
      return false;
    }

    this.spawnMapPopoutWin = win;
    win.document.title = `Broadside Armada — Enemy Spawn Map (${MODE_LABELS[this.ctx.getMode()] || this.ctx.getMode().toUpperCase()})`;
    win.document.head.innerHTML = '';

    // Copy active stylesheets (resolving href to absolute URL for about:blank)
    for (const el of document.head.querySelectorAll('link[rel="stylesheet"], style')) {
      if (el.tagName === 'LINK') {
        const clone = win.document.createElement('link');
        clone.rel = 'stylesheet';
        clone.href = el.href;
        clone.addEventListener('load', () => this.spawnMapEditor?.refresh());
        win.document.head.appendChild(clone);
      } else {
        const clone = win.document.createElement('style');
        clone.textContent = el.textContent;
        win.document.head.appendChild(clone);
      }
    }

    win.document.body.innerHTML = '';
    win.document.body.className = 'sm-popout-body';

    // Save current docked floating position/size
    const st = this.spawnMapFloatPanel.style;
    this._savedSpawnMapPanelStyle = {
      left: st.left,
      top: st.top,
      right: st.right,
      bottom: st.bottom,
      width: st.width,
      height: st.height,
    };

    this.spawnMapFloatPanel.classList.remove('hidden');
    this.spawnMapFloatPanel.classList.add('popped-out');
    win.document.body.appendChild(this.spawnMapFloatPanel);

    if (this.spawnMapPopoutBtn) {
      this.spawnMapPopoutBtn.textContent = '↙ Dock';
      this.spawnMapPopoutBtn.title = 'Dock Enemy Spawn Map back into the main game window';
    }

    win.addEventListener('resize', () => {
      this.spawnMapEditor?.draw();
    });
    win.addEventListener('beforeunload', () => {
      this.dockSpawnMap(true);
    });
    window.addEventListener('beforeunload', this._closePopoutOnUnload);

    this.spawnMapEditor?.refresh();
    setTimeout(() => this.spawnMapEditor?.refresh(), 80);
    this.ctx.hud?.showToast?.('⧉ SPAWN MAP DETACHED — DRAG TO DOCK ANYWHERE', '#38bdf8');
    return true;
  }

  dockSpawnMap(fromUnload = false) {
    const win = this.spawnMapPopoutWin;
    this.spawnMapPopoutWin = null;
    window.removeEventListener('beforeunload', this._closePopoutOnUnload);

    if (this.spawnMapFloatPanel) {
      this.spawnMapFloatPanel.classList.remove('popped-out');
      if (this._savedSpawnMapPanelStyle) {
        Object.assign(this.spawnMapFloatPanel.style, this._savedSpawnMapPanelStyle);
        this._savedSpawnMapPanelStyle = null;
      }
      if (this.spawnMapFloatParent) {
        if (
          this.spawnMapFloatNextSibling &&
          this.spawnMapFloatNextSibling.parentNode === this.spawnMapFloatParent
        ) {
          this.spawnMapFloatParent.insertBefore(
            this.spawnMapFloatPanel,
            this.spawnMapFloatNextSibling
          );
        } else {
          this.spawnMapFloatParent.appendChild(this.spawnMapFloatPanel);
        }
      }
    }

    if (this.spawnMapPopoutBtn) {
      this.spawnMapPopoutBtn.textContent = '⧉ Pop Out';
      this.spawnMapPopoutBtn.title = 'Open Enemy Spawn Map in a separate OS window';
    }

    if (!fromUnload && win && !win.closed) {
      win.close();
    }

    this.spawnMapEditor?.refresh();
    if (!fromUnload) {
      this.ctx.hud?.showToast?.('↙ SPAWN MAP DOCKED', '#94a3b8');
    }
  }

  drawLiveMapIfOpen() {
    if (this.spawnMapFloatPanel && !this.spawnMapFloatPanel.classList.contains('hidden')) {
      this.spawnMapEditor?.syncWithPlayerLocation();
      if (!this.spawnMapEditor?.liveMode) {
        this.spawnMapEditor?.draw();
      }
    }
  }

  getSelectedClusterRing() {
    if (
      !this.spawnMapFloatPanel ||
      this.spawnMapFloatPanel.classList.contains('hidden') ||
      !this.spawnMapEditor?.liveMode
    ) {
      return null;
    }
    return this.spawnMapEditor?.getSelectedRingInfo?.() || null;
  }
}
