import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS, ISLANDS } from './config.js';
import { evalFalloffWeight } from './spawnField.js';
import { sound } from './audio.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';

const _right = new THREE.Vector3();
const _edgeProj = new THREE.Vector3();
const _edgeProjStep = new THREE.Vector3();
const _edgeCenterProj = new THREE.Vector3();
const _edgeTan = new THREE.Vector3();
const UP_Y = new THREE.Vector3(0, 1, 0);

export class HudController {
  constructor() {
    this.hudEl = document.getElementById('hud');
    this.hpText = document.getElementById('hp-text');
    this.hpFill = document.getElementById('hp-fill');
    this.speedReadout = document.getElementById('speed-readout');
    this.throttlePips = Array.from(document.querySelectorAll('#throttle-pips .pip'));

    this.scoreSunk = document.getElementById('score-sunk');
    this.scoreEnemies = document.getElementById('score-enemies');
    this.scoreWave = document.getElementById('score-wave');
    this.scoreBonusDiv = document.getElementById('score-bonus-div');
    this.scoreBonusWrap = document.getElementById('score-bonus-wrap');
    this.scoreBonus = document.getElementById('score-bonus');
    this.gemGaugeBar = document.getElementById('gem-gauge-bar');
    this.gemGaugeFill = document.getElementById('gem-gauge-fill');
    this.gemGaugeVal = document.getElementById('gem-gauge-val');
    this.crazyGemRing = document.getElementById('crazy-gem-ring');
    this.crazyGemArc = document.getElementById('crazy-gem-arc');
    this.crazyGemPct = document.getElementById('crazy-gem-pct');
    this.gemRoulette = document.getElementById('gem-roulette');
    this.gemCelebrateBanner = document.getElementById('gem-celebrate-banner');
    this.gemWheelCard = document.getElementById('gem-wheel-card');
    this.gemTierBadge = document.getElementById('gem-tier-badge');
    this.gemRouletteHead = document.getElementById('gem-roulette-head');
    this.gemRouletteHeadStroke = document.getElementById('gem-roulette-head-stroke');
    this.gemRouletteSub = document.getElementById('gem-roulette-sub');
    this.gemPowerBar = document.getElementById('gem-power-bar');
    this.gemPowerFill = document.getElementById('gem-power-fill');
    this.gemPowerVal = document.getElementById('gem-power-val');
    this.gemRouletteIcon = document.getElementById('gem-roulette-icon');
    this.gemRouletteLabel = document.getElementById('gem-roulette-label');
    this.gemRouletteHint = document.getElementById('gem-roulette-hint');
    this.gemRouletteActions = document.getElementById('gem-roulette-actions');
    this.gemCollectBtn = document.getElementById('btn-roulette-collect');
    this.gemCollectText = document.getElementById('gem-collect-text');
    this.gemGambleBtn = document.getElementById('btn-roulette-gamble');
    this.gemHubText = document.getElementById('gem-hub-text');
    this.gemWheelCanvas = document.getElementById('gem-wheel-canvas');
    this.gemWheelPointer = document.getElementById('gem-wheel-pointer');
    this.gemConfettiCanvas = document.getElementById('gem-confetti-canvas');
    this._lastGemFlashSeq = 0;
    this._lastRouletteTriggerSeq = 0;
    this._lastRouletteWinSeq = 0;
    this._lastRouletteTickStep = -1;
    this._pointerAngle = 0;
    this._pointerVel = 0;
    this._confettiParticles = [];

    this.scoreboardClassic = document.getElementById('scoreboard-classic');
    this.scoreboardUber = document.getElementById('scoreboard-uber');
    this.scoreboardCrazy = document.getElementById('scoreboard-crazy');
    this.scoreboardNeon = document.getElementById('scoreboard-neon');
    this.neonSectorEl = document.getElementById('neon-sector');
    this.neonBeaconsEl = document.getElementById('neon-beacons');
    this.neonComboEl = document.getElementById('neon-combo');
    this.neonComboFill = document.getElementById('neon-combo-fill');
    this.neonScoreEl = document.getElementById('neon-score');
    this.neonOverdriveBar = document.getElementById('neon-overdrive-bar');
    this.neonOverdriveFill = document.getElementById('neon-overdrive-fill');
    this.neonOverdriveText = document.getElementById('neon-overdrive-text');
    this.neonObjectiveBar = document.getElementById('neon-objective-bar');
    this.neonObjectiveLabel = document.getElementById('neon-objective-label');
    this.neonObjectiveFill = document.getElementById('neon-objective-fill');
    this.neonObjectiveVal = document.getElementById('neon-objective-val');
    this.neonRelicsStrip = document.getElementById('neon-relics-strip');
    this.scoreboardWake = document.getElementById('scoreboard-wake');
    this.wakeIslandsEl = document.getElementById('wake-islands');
    this.wakeTricksEl = document.getElementById('wake-tricks');
    this.wakeTimeEl = document.getElementById('wake-time');
    this.wakeTowChip = document.getElementById('wake-tow-chip');
    this.wakeHintBar = document.getElementById('wake-hint-bar');
    this.wakeHintText = document.getElementById('wake-hint-text');
    this.crazyMasterTimeEl = document.getElementById('crazy-master-time');
    this.crazyMissionTimeEl = document.getElementById('crazy-mission-time');
    this.crazyHuntMultEl = document.getElementById('crazy-hunt-mult');
    this.crazyDeliveriesEl = document.getElementById('crazy-deliveries');
    this.crazyPerfectBlock = document.getElementById('crazy-perfect-block');
    this.crazyPerfectMultEl = document.getElementById('crazy-perfect-mult');
    this.crazyCashEl = document.getElementById('crazy-cash');
    this.crazyTallyOverlay = document.getElementById('crazy-tally-overlay');
    this.crazyTallySparkles = document.getElementById('crazy-tally-sparkles');
    this.crazyTallyGrade = document.getElementById('crazy-tally-grade');
    this.crazyTallyKicker = document.getElementById('crazy-tally-kicker');
    this.crazyTallyHeadline = document.getElementById('crazy-tally-headline');
    this.crazyTallyRows = document.getElementById('crazy-tally-rows');
    this.crazyTallyTotalCash = document.getElementById('crazy-tally-total-cash');
    this.crazyTallyTotalTime = document.getElementById('crazy-tally-total-time');
    this._crazyTallySession = null;
    this._crazyDisplayCash = null;
    this._crazyDisplayTime = null;
    this._lastPerfectStreak = 0;
    this.crazySpecialBar = document.getElementById('crazy-special-bar');
    this.crazySpecialLabel = document.getElementById('crazy-special-label');
    this.crazySpecialFill = document.getElementById('crazy-special-fill');
    this.crazySpecialVal = document.getElementById('crazy-special-val');
    this.crazyCountdownHud = document.getElementById('crazy-countdown-hud');
    this.crazyCdDest = document.getElementById('crazy-cd-dest');
    this.crazyCdReward = document.getElementById('crazy-cd-reward');
    this.crazyCdSec = document.getElementById('crazy-cd-sec');
    this.crazyCdDec = document.getElementById('crazy-cd-dec');
    this.crazyCdDev = document.getElementById('crazy-cd-dev');
    this.crazyCdBarFill = document.getElementById('crazy-cd-bar-fill');
    this.crazyPayoutToast = document.getElementById('crazy-payout-toast');
    this.crazyPayoutToastHead = document.getElementById('crazy-payout-toast-head');
    this.crazyPayoutToastCash = document.getElementById('crazy-payout-toast-cash');
    this.crazyPayoutToastTime = document.getElementById('crazy-payout-toast-time');
    this.crazyPayoutToastSub = document.getElementById('crazy-payout-toast-sub');
    this._cdLastWholeSec = -1;
    this._cdVisible = false;
    this._cdPosX = null;
    this._cdPosY = null;
    this._receiptHideTimer = null;
    this._receiptRaf = 0;
    this.scorePoints = document.getElementById('score-points');
    this.scoreCash = document.getElementById('score-cash');
    this.scoreCargo = document.getElementById('score-cargo');
    this.scoreOrderTime = document.getElementById('score-ordertime');
    this.scoreNextWave = document.getElementById('score-nextwave');
    this.scoreUberWave = document.getElementById('score-uber-wave');
    this.boostPill = document.getElementById('boost-pill');
    this.boostRow = document.getElementById('boost-row');
    this.boostFill = document.getElementById('boost-fill');
    this.boostPct = document.getElementById('boost-pct');
    this.timeUrgentVignette = document.getElementById('time-urgent-vignette');

    this.portIndicator = document.getElementById('port-indicator');
    this.stbdIndicator = document.getElementById('starboard-indicator');
    this.portFill = document.getElementById('port-reload-fill');
    this.stbdFill = document.getElementById('starboard-reload-fill');
    this.portPowerFill = document.getElementById('port-power-fill');
    this.stbdPowerFill = document.getElementById('starboard-power-fill');
    this.portPowerPct = document.getElementById('port-power-pct');
    this.stbdPowerPct = document.getElementById('starboard-power-pct');

    this.lvlEls = {
      shipSpeed: document.getElementById('lvl-shipSpeed'),
      fireRate: document.getElementById('lvl-fireRate'),
      ballSpeed: document.getElementById('lvl-ballSpeed'),
      cannonCount: document.getElementById('lvl-cannonCount'),
      blastRadius: document.getElementById('lvl-blastRadius'),
      cannonRange: document.getElementById('lvl-cannonRange'),
      bomberFire: document.getElementById('lvl-bomberFire'),
      bomberCount: document.getElementById('lvl-bomberCount'),
      timeBomb: document.getElementById('lvl-timeBomb'),
    };
    this.classicStatRows = Array.from(document.querySelectorAll('.classic-stat'));
    this.bomberStatRows = Array.from(document.querySelectorAll('.bomber-stat'));

    this.toastContainer = document.getElementById('toast-container');
    this.upgradeTray = document.getElementById('uber-upgrade-tray');
    this.displayedCash = 0;
    this.upgradePopTimers = new Map();
    this.upgradePillEls = new Map();
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.edgeCanvas = document.getElementById('edge-indicators');
    this.edgeCtx = this.edgeCanvas ? this.edgeCanvas.getContext('2d') : null;
  }

  setVisible(visible) {
    this.hudEl.classList.toggle('hidden', !visible);
    if (this.edgeCanvas) this.edgeCanvas.classList.toggle('hidden', !visible);
    if (!visible) {
      if (this.crazyCountdownHud) this.crazyCountdownHud.classList.add('hidden');
      this._cdVisible = false;
      this._cdLastWholeSec = -1;
      this._cdPosX = null;
      this._cdPosY = null;
    }
  }

  showCrazyReceipt(receipt) {
    if (!this.crazyPayoutToast || !receipt) return;
    if (this._receiptHideTimer) {
      clearTimeout(this._receiptHideTimer);
      this._receiptHideTimer = null;
    }
    if (this._receiptRaf) {
      cancelAnimationFrame(this._receiptRaf);
      this._receiptRaf = 0;
    }

    const failed = Boolean(receipt.failed);
    this.crazyPayoutToast.classList.toggle('failed', failed);
    if (failed) {
      if (this.crazyPayoutToastHead) {
        this.crazyPayoutToastHead.textContent = `❌ ${receipt.speedTag || 'MISSION FAILED'}`;
      }
      if (this.crazyPayoutToastCash) {
        this.crazyPayoutToastCash.textContent = 'TIME EXPIRED';
      }
      if (this.crazyPayoutToastSub) {
        this.crazyPayoutToastSub.textContent = 'Sail to any glowing harbor for a new contract!';
      }
    } else {
      if (this.crazyPayoutToastHead) {
        this.crazyPayoutToastHead.textContent = receipt.isSpecial
          ? `👑 BOSS STAGE CLEARED · ${receipt.speedTag}`
          : `🏁 DELIVERY #${receipt.deliveries} · ${receipt.speedTag}`;
      }
      if (this.crazyPayoutToastTime) {
        this.crazyPayoutToastTime.textContent = `+${receipt.timeAdded || 0}s ⏱`;
      }
      if (this.crazyPayoutToastSub) {
        const huntStr = `${(receipt.huntMult || 1).toFixed(2).replace(/\.00$/, '.0')}× Hunt`;
        const bLbl = receipt.bonusLabel || 'Speed';
        const speedStr =
          receipt.speedCashBonus > 0 ? ` + $${receipt.speedCashBonus} ${bLbl}` : '';
        const perfectStr =
          receipt.perfectCashBonus > 0
            ? ` + $${receipt.perfectCashBonus} Perfect ×${receipt.perfectStreak} (+${receipt.perfectBonusPct}%)`
            : receipt.cargoIntegrity !== undefined && receipt.cargoIntegrity < 0.999
              ? ` · Cargo ${Math.round(receipt.cargoIntegrity * 100)}%`
              : '';
        this.crazyPayoutToastSub.textContent = `Base $${receipt.baseCash} × ${huntStr}${speedStr}${perfectStr}`;
      }
      const targetPayout = Math.max(0, Math.round(receipt.payout || 0));
      const startTs = performance.now();
      const dur = 480;
      const tick = (now) => {
        const t = Math.min(1, (now - startTs) / dur);
        const ease = 1 - Math.pow(1 - t, 3);
        if (this.crazyPayoutToastCash) {
          this.crazyPayoutToastCash.textContent = `+$${Math.round(targetPayout * ease)}`;
        }
        if (t < 1) {
          this._receiptRaf = requestAnimationFrame(tick);
        } else {
          this._receiptRaf = 0;
        }
      };
      this._receiptRaf = requestAnimationFrame(tick);
    }

    this.crazyPayoutToast.classList.remove('hidden');
    this.crazyPayoutToast.style.animation = 'none';
    void this.crazyPayoutToast.offsetWidth;
    this.crazyPayoutToast.style.animation = '';

    this._receiptHideTimer = setTimeout(() => {
      this.crazyPayoutToast?.classList.add('hidden');
      this._receiptHideTimer = null;
    }, 3400);
  }

  cancelCrazyTally() {
    const s = this._crazyTallySession;
    if (s) {
      s.cancelled = true;
      for (const id of s.timers) clearTimeout(id);
      for (const raf of s.rafs) cancelAnimationFrame(raf);
      for (const el of s.chips) el.remove();
      if (s.onKey) window.removeEventListener('keydown', s.onKey);
      if (s.onClick && this.crazyTallyOverlay) {
        this.crazyTallyOverlay.removeEventListener('click', s.onClick);
      }
      this._crazyTallySession = null;
    }
    this._crazyDisplayCash = null;
    this._crazyDisplayTime = null;
    if (this.crazyTallyOverlay) {
      this.crazyTallyOverlay.classList.add('hidden');
      this.crazyTallyOverlay.classList.remove('closing', 'urgent');
    }
    if (this.crazyTallySparkles) this.crazyTallySparkles.innerHTML = '';
  }

  _burstTallySparkles(count = 26, urgent = false) {
    if (!this.crazyTallySparkles) return;
    const palette = urgent
      ? ['#ff3b9a', '#fde047', '#ffffff', '#38bdf8', '#fb923c']
      : ['#fde047', '#4ade80', '#38bdf8', '#ffffff', '#f59e0b'];
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'crazy-sparkle-dot';
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 110 + Math.random() * 190;
      dot.style.setProperty('--tx', `${(Math.cos(angle) * dist).toFixed(1)}px`);
      dot.style.setProperty('--ty', `${(Math.sin(angle) * dist - 30).toFixed(1)}px`);
      dot.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 520)}deg`);
      dot.style.setProperty('--dur', `${(0.7 + Math.random() * 0.45).toFixed(2)}s`);
      dot.style.background = palette[i % palette.length];
      dot.style.width = `${6 + Math.round(Math.random() * 6)}px`;
      dot.style.height = `${6 + Math.round(Math.random() * 6)}px`;
      this.crazyTallySparkles.appendChild(dot);
      setTimeout(() => dot.remove(), 1250);
    }
  }

  showCrazyDeliveryTally(receipt, onComplete = null) {
    if (!receipt || receipt.failed || !this.crazyTallyOverlay) {
      this.showCrazyReceipt(receipt);
      onComplete?.();
      return;
    }
    this.cancelCrazyTally();

    const overlay = this.crazyTallyOverlay;
    const session = {
      cancelled: false,
      banking: false,
      timers: [],
      rafs: [],
      chips: [],
      onKey: null,
      onClick: null,
    };
    this._crazyTallySession = session;

    // Hold Top HUD display at pre-delivery values until flying chips land
    const prevCash = Math.max(0, Math.round(receipt.prevCash ?? 0));
    const newCash = Math.max(prevCash, Math.round(receipt.newCash ?? prevCash + (receipt.payout || 0)));
    const prevTime = Math.max(0, receipt.prevTime ?? 0);
    const newTime = Math.max(prevTime, receipt.newTime ?? prevTime + (receipt.timeAdded || 0));
    this._crazyDisplayCash = prevCash;
    this._crazyDisplayTime = prevTime;

    // Grade & header styling
    const grade = receipt.urgentPerfect
      ? 'S+'
      : receipt.cargoPerfect && receipt.onTime
        ? 'S'
        : receipt.onTime || receipt.cargoPerfect
          ? 'A'
          : 'B';
    overlay.classList.remove('hidden', 'closing');
    overlay.classList.toggle('urgent', Boolean(receipt.urgentPerfect || receipt.isUrgent));

    if (this.crazyTallyGrade) {
      this.crazyTallyGrade.textContent = grade;
      this.crazyTallyGrade.className = 'crazy-tally-grade';
      if (grade === 'S+') this.crazyTallyGrade.classList.add('grade-sp');
      else if (grade === 'B') this.crazyTallyGrade.classList.add('grade-b');
    }
    if (this.crazyTallyKicker) {
      this.crazyTallyKicker.textContent = `DELIVERY #${receipt.deliveries || 1} COMPLETE`;
    }
    if (this.crazyTallyHeadline) {
      this.crazyTallyHeadline.textContent = receipt.speedTag || 'DELIVERED!';
    }
    if (this.crazyTallyTotalCash) this.crazyTallyTotalCash.textContent = '+$0';
    if (this.crazyTallyTotalTime) {
      const tAdd = Math.max(0, Math.round(receipt.timeAdded || 0));
      this.crazyTallyTotalTime.textContent = `+${tAdd}s ⏱`;
      this.crazyTallyTotalTime.style.opacity = tAdd > 0 ? '1' : '0.35';
    }

    // Build line-item breakdown rows
    const items = [];
    const baseVal = Math.max(
      0,
      Math.round(receipt.baseWithHunt ?? (receipt.baseCash || 0) * (receipt.huntMult || 1))
    );
    const huntTag =
      (receipt.huntMult || 1) > 1.01
        ? ` (×${(receipt.huntMult || 1).toFixed(1)} Hunt)`
        : '';
    items.push({
      label: `📦 BASE DELIVERY${huntTag}`,
      amount: baseVal,
      cls: '',
      prefix: '+$',
    });

    if ((receipt.speedCashBonus || 0) > 0) {
      items.push({
        label: receipt.urgentPerfect
          ? '⚡ URGENT NO-DMG BONUS'
          : `⏱️ ${(receipt.bonusLabel || 'ON-TIME BONUS').toUpperCase()}`,
        amount: Math.round(receipt.speedCashBonus),
        cls: receipt.urgentPerfect ? 'highlight-urgent' : 'highlight-gold',
        prefix: '+$',
      });
    }

    if ((receipt.perfectCashBonus || 0) > 0) {
      items.push({
        label: `✨ PERFECT CHAIN ×${receipt.perfectStreak} (+${receipt.perfectBonusPct}%)`,
        amount: Math.round(receipt.perfectCashBonus),
        cls: 'highlight-perfect',
        prefix: '+$',
      });
    } else if (receipt.cargoIntegrity !== undefined && receipt.cargoIntegrity < 0.999) {
      items.push({
        label: `📦 CARGO ${Math.round(receipt.cargoIntegrity * 100)}% INTACT`,
        amount: 0,
        textVal: 'STREAK RESET',
        cls: 'muted',
      });
    }

    if (this.crazyTallyRows) {
      this.crazyTallyRows.innerHTML = '';
      for (const it of items) {
        const row = document.createElement('div');
        row.className = `crazy-tally-row ${it.cls}`;
        const lbl = document.createElement('span');
        lbl.className = 'crazy-tally-row-label';
        lbl.textContent = it.label;
        const val = document.createElement('span');
        val.className = 'crazy-tally-row-val';
        val.textContent = it.textVal ? it.textVal : `${it.prefix || '+$'}0`;
        row.appendChild(lbl);
        row.appendChild(val);
        this.crazyTallyRows.appendChild(row);
        it.rowEl = row;
        it.valEl = val;
      }
    }

    const schedule = (fn, ms) => {
      const id = setTimeout(() => {
        if (!session.cancelled) fn();
      }, ms);
      session.timers.push(id);
    };

    const animateNumber = (from, to, durMs, onStep, onDone) => {
      const t0 = performance.now();
      let lastTickIdx = -1;
      const frame = (now) => {
        if (session.cancelled) return;
        const t = Math.min(1, (now - t0) / Math.max(1, durMs));
        const ease = 1 - Math.pow(1 - t, 3);
        const cur = from + (to - from) * ease;
        onStep(cur);
        const tickIdx = Math.floor(t * 7);
        if (to > from && tickIdx > lastTickIdx && t < 0.96) {
          lastTickIdx = tickIdx;
          sound.playRouletteTick(1.0 + t * 0.45);
        }
        if (t < 1) {
          const raf = requestAnimationFrame(frame);
          session.rafs.push(raf);
        } else {
          onStep(to);
          onDone?.();
        }
      };
      const raf = requestAnimationFrame(frame);
      session.rafs.push(raf);
    };

    const launchFlyChip = (text, kind, fromEl, toEl, durMs, onLand) => {
      if (!fromEl || !toEl) {
        onLand?.();
        return;
      }
      const rFrom = fromEl.getBoundingClientRect();
      const rTo = toEl.getBoundingClientRect();
      if (rTo.width <= 0 && rTo.height <= 0) {
        onLand?.();
        return;
      }
      const sx = rFrom.left + rFrom.width * 0.5;
      const sy = rFrom.top + rFrom.height * 0.5;
      const ex = rTo.left + rTo.width * 0.5;
      const ey = rTo.top + rTo.height * 0.5;

      const chip = document.createElement('div');
      chip.className = `crazy-fly-chip ${kind}`;
      chip.textContent = text;
      chip.style.left = `${sx}px`;
      chip.style.top = `${sy}px`;
      document.body.appendChild(chip);
      session.chips.push(chip);

      const t0 = performance.now();
      const step = (now) => {
        if (session.cancelled) {
          chip.remove();
          return;
        }
        const t = Math.min(1, (now - t0) / Math.max(1, durMs));
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const arc = Math.sin(Math.PI * t) * -46;
        const x = sx + (ex - sx) * ease;
        const y = sy + (ey - sy) * ease + arc;
        const sc = 1.05 - 0.35 * t;
        chip.style.left = `${x.toFixed(1)}px`;
        chip.style.top = `${y.toFixed(1)}px`;
        chip.style.transform = `translate(-50%, -50%) scale(${sc.toFixed(2)})`;
        chip.style.opacity = t > 0.82 ? String(Math.max(0, 1 - (t - 0.82) / 0.18)) : '1';
        if (t < 1) {
          const raf = requestAnimationFrame(step);
          session.rafs.push(raf);
        } else {
          chip.remove();
          onLand?.();
        }
      };
      const raf = requestAnimationFrame(step);
      session.rafs.push(raf);
    };

    const triggerHudPop = (el) => {
      if (!el) return;
      el.classList.remove('hud-bank-pop');
      void el.offsetWidth;
      el.classList.add('hud-bank-pop');
    };

    const finishAndBank = (instant = false) => {
      if (session.cancelled || session.banking) return;
      session.banking = true;
      for (const id of session.timers) clearTimeout(id);
      session.timers = [];

      const totalVal = Math.max(0, Math.round(receipt.payout || 0));
      for (const it of items) {
        it.rowEl?.classList.add('visible');
        if (it.valEl && !it.textVal) it.valEl.textContent = `${it.prefix || '+$'}${it.amount}`;
      }
      if (this.crazyTallyTotalCash) this.crazyTallyTotalCash.textContent = `+$${totalVal}`;

      if (instant) {
        this._crazyDisplayCash = null;
        this._crazyDisplayTime = null;
        triggerHudPop(this.crazyCashEl);
        if ((receipt.timeAdded || 0) > 0) triggerHudPop(this.crazyMasterTimeEl);
        sound.playPickup();
        this.cancelCrazyTally();
        onComplete?.();
        return;
      }

      const flyDur = 460;
      launchFlyChip(
        `+$${totalVal}`,
        'cash',
        this.crazyTallyTotalCash,
        this.crazyCashEl,
        flyDur,
        () => {
          triggerHudPop(this.crazyCashEl);
          sound.playPickup();
          animateNumber(
            prevCash,
            newCash,
            300,
            (v) => {
              this._crazyDisplayCash = v;
            },
            () => {
              this._crazyDisplayCash = null;
            }
          );
        }
      );

      const tAdd = Math.max(0, Math.round(receipt.timeAdded || 0));
      if (tAdd > 0) {
        schedule(() => {
          launchFlyChip(
            `+${tAdd}s`,
            'time',
            this.crazyTallyTotalTime,
            this.crazyMasterTimeEl,
            flyDur,
            () => {
              triggerHudPop(this.crazyMasterTimeEl);
              animateNumber(
                prevTime,
                newTime,
                260,
                (v) => {
                  this._crazyDisplayTime = v;
                },
                () => {
                  this._crazyDisplayTime = null;
                }
              );
            }
          );
        }, 80);
      } else {
        this._crazyDisplayTime = null;
      }

      overlay.classList.add('closing');
      schedule(() => {
        this.cancelCrazyTally();
        onComplete?.();
      }, flyDur + 260);
    };

    session.onClick = () => finishAndBank(true);
    session.onKey = (e) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        finishAndBank(true);
      }
    };
    overlay.addEventListener('click', session.onClick);
    window.addEventListener('keydown', session.onKey);

    let runningTotal = 0;
    let idx = 0;
    const runNextRow = () => {
      if (session.cancelled || session.banking) return;
      if (idx >= items.length) {
        sound.playRouletteWin();
        this._burstTallySparkles(
          receipt.urgentPerfect ? 38 : receipt.cargoPerfect ? 28 : 16,
          Boolean(receipt.urgentPerfect || receipt.isUrgent)
        );
        if (this.crazyTallyTotalCash) {
          this.crazyTallyTotalCash.textContent = `+$${Math.max(0, Math.round(receipt.payout || 0))}`;
          triggerHudPop(this.crazyTallyTotalCash);
        }
        schedule(() => finishAndBank(false), 850);
        return;
      }

      const it = items[idx++];
      it.rowEl?.classList.add('visible');
      if (it.textVal || !it.amount) {
        schedule(runNextRow, 260);
        return;
      }
      const startTotal = runningTotal;
      const targetTotal = runningTotal + it.amount;
      animateNumber(
        0,
        it.amount,
        300,
        (v) => {
          const rounded = Math.round(v);
          if (it.valEl) it.valEl.textContent = `${it.prefix || '+$'}${rounded}`;
          if (this.crazyTallyTotalCash) {
            this.crazyTallyTotalCash.textContent = `+$${Math.round(startTotal + v)}`;
          }
        },
        () => {
          runningTotal = targetTotal;
          sound.playWakeMedalChime();
          schedule(runNextRow, 160);
        }
      );
    };

    schedule(runNextRow, 220);
  }

  showToast(text, color = '#7dd3fc') {
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.borderColor = color;
    el.style.color = color;
    el.textContent = text;
    this.toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  pulseStat(statId) {
    const row = document.querySelector(`.stat-row[data-stat="${statId}"]`);
    if (!row) return;
    row.classList.remove('pulse');
    void row.offsetWidth;
    row.classList.add('pulse');
  }

  spawnFlyingReward(worldPos, camera, text, color, targetEl, onArrive, delayMs = 0) {
    if (!worldPos || !camera || !targetEl) {
      onArrive?.();
      return;
    }
    const targetRect = targetEl.getBoundingClientRect();
    if (targetRect.width <= 0 || targetRect.height <= 0) {
      onArrive?.();
      return;
    }

    _edgeProj.copy(worldPos).project(camera);
    const w = window.innerWidth;
    const h = window.innerHeight;
    let sx = (_edgeProj.x * 0.5 + 0.5) * w;
    let sy = (-_edgeProj.y * 0.5 + 0.5) * h;
    if (_edgeProj.z > 1) {
      sx = w - sx;
      sy = h - sy;
    }
    sx = Math.max(48, Math.min(w - 48, sx));
    sy = Math.max(70, Math.min(h - 70, sy));

    const ex = targetRect.left + targetRect.width * 0.5;
    const ey = targetRect.top + targetRect.height * 0.5;

    const pill = document.createElement('div');
    pill.className = 'flying-reward-pill';
    pill.style.color = color;
    pill.textContent = text;
    pill.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(0.65)`;
    document.body.appendChild(pill);

    const holdMs = 170 + delayMs;
    const flyMs = 520;
    const startTs = performance.now();

    const step = (now) => {
      const elapsed = now - startTs;
      if (elapsed < holdMs) {
        const popT = Math.min(1, elapsed / 140);
        const sc = 0.65 + Math.sin(popT * Math.PI * 0.5) * 0.55;
        pill.style.transform = `translate(${sx}px, ${sy - popT * 10}px) translate(-50%, -50%) scale(${sc.toFixed(3)})`;
        requestAnimationFrame(step);
        return;
      }

      const t = Math.min(1, (elapsed - holdMs) / flyMs);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const arcY = Math.sin(t * Math.PI) * -28;
      const cx = sx + (ex - sx) * ease;
      const cy = sy - 10 + (ey - (sy - 10)) * ease + arcY;
      const sc = 1.15 - ease * 0.35;
      pill.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) translate(-50%, -50%) scale(${sc.toFixed(3)})`;
      pill.style.opacity = t > 0.85 ? String(Math.max(0.2, 1 - (t - 0.85) * 5)) : '1';

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        pill.remove();
        onArrive?.();
      }
    };
    requestAnimationFrame(step);
  }

  pulseMetric(metric) {
    const map = {
      hp: this.hpText,
      boost: this.boostRow,
      time: this.scoreOrderTime,
      cargo: this.scoreCargo,
      points: this.scorePoints,
      cash: this.scoreCash,
      sunk: this.scoreSunk,
      crazyTime: this.crazyMasterTimeEl,
      crazyHunt: this.crazyHuntMultEl,
    };
    const el = map[metric];
    if (!el) return;
    el.classList.remove('hud-pulse');
    void el.offsetWidth;
    el.classList.add('hud-pulse');
  }

  showUpgradeCashOutPop(statKey, cashAmount = 25) {
    this.upgradePopTimers.set(statKey, performance.now() + 450);
    const pill = this.upgradePillEls.get(statKey);
    if (!pill) return;
    pill.classList.remove('cash-pop');
    void pill.offsetWidth;
    pill.classList.add('cash-pop');
    setTimeout(() => pill.classList.remove('cash-pop'), 240);

    const pop = document.createElement('span');
    pop.className = 'cash-float-pop';
    pop.textContent = `+$${cashAmount}`;
    pill.appendChild(pop);
    setTimeout(() => pop.remove(), 780);
  }

  _updateUberUpgradeTray(player, dm) {
    if (!this.upgradeTray) return;
    const defs = [
      { key: 'shipSpeed', icon: '⛵', color: '#38bdf8' },
      { key: 'fireRate', icon: '⚡', color: '#facc15' },
      { key: 'ballSpeed', icon: '☄', color: '#fb923c' },
      { key: 'cannonCount', icon: '💣', color: '#f87171' },
      { key: 'blastRadius', icon: '💥', color: '#c084fc' },
      { key: 'cannonRange', icon: '🎯', color: '#4ade80' },
    ];
    const now = performance.now();
    let totalTemp = 0;
    let visibleCount = 0;

    if (!this.upgradeTray.dataset.init) {
      this.upgradeTray.dataset.init = '1';
      const lbl = document.createElement('span');
      lbl.className = 'upgrade-tray-label';
      lbl.textContent = 'UPGRADES';
      this.upgradeTray.appendChild(lbl);

      for (const d of defs) {
        const pill = document.createElement('span');
        pill.className = 'upgrade-pill hidden';
        pill.style.borderColor = `${d.color}66`;
        pill.innerHTML = `<span class="upgrade-pill-icon">${d.icon}</span><span class="upgrade-pill-count">×0</span>`;
        this.upgradeTray.appendChild(pill);
        this.upgradePillEls.set(d.key, pill);
      }

      const tot = document.createElement('span');
      tot.className = 'upgrade-tray-total';
      tot.id = 'upgrade-tray-total';
      tot.textContent = '→ +$0';
      this.upgradeTray.appendChild(tot);
      this.upgradeTrayTotalEl = tot;
    }

    for (const d of defs) {
      const baseLv = dm.permLevels?.[d.key] || 1;
      const curLv = player.levels?.[d.key] || baseLv;
      const tempCount = Math.max(0, curLv - baseLv);
      totalTemp += tempCount;
      const lingerUntil = this.upgradePopTimers.get(d.key) || 0;
      const show = tempCount > 0 || now < lingerUntil;
      const pill = this.upgradePillEls.get(d.key);
      if (!pill) continue;
      pill.classList.toggle('hidden', !show);
      if (show) {
        visibleCount += 1;
        const countEl = pill.querySelector('.upgrade-pill-count');
        if (countEl) countEl.textContent = `×${tempCount}`;
      }
    }

    this.upgradeTray.classList.toggle('hidden', visibleCount === 0);
    if (this.upgradeTrayTotalEl) {
      this.upgradeTrayTotalEl.textContent = totalTemp > 0 ? `→ +$${totalTemp * 25}` : 'CASHED!';
    }
  }

  update(player, ships, items, state) {
    if (!player) return;

    const hpPct = Math.max(0, (player.hp / player.maxHp) * 100);
    this.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    this.hpFill.style.width = `${hpPct}%`;
    this.hpFill.classList.toggle('warn', hpPct <= 55 && hpPct > 25);
    this.hpFill.classList.toggle('crit', hpPct <= 25);

    const knots = (player.speed * 1.4).toFixed(1);
    this.speedReadout.textContent = `${knots} kn`;
    const activePips = Math.round(player.throttle * 4);
    this.throttlePips.forEach((pip, idx) => {
      pip.classList.toggle('active', idx < activePips);
    });

    const isUber = state.mode === 'uber' && state.delivery && state.delivery.active;
    const isCrazy = state.mode === 'crazy' && state.crazyDelivery && state.crazyDelivery.active;
    const isNeon = state.mode === 'neon' && state.neonMode && state.neonMode.active;
    const isWake = state.mode === 'wake' && state.wakeWorld && state.wakeWorld.active;
    if (this.scoreboardClassic) this.scoreboardClassic.classList.toggle('hidden', isUber || isCrazy || isNeon || isWake);
    if (this.scoreboardUber) this.scoreboardUber.classList.toggle('hidden', !isUber);
    if (this.scoreboardCrazy) this.scoreboardCrazy.classList.toggle('hidden', !isCrazy);
    if (this.scoreboardNeon) this.scoreboardNeon.classList.toggle('hidden', !isNeon);
    if (this.scoreboardWake) this.scoreboardWake.classList.toggle('hidden', !isWake);
    if (this.neonOverdriveBar) this.neonOverdriveBar.classList.toggle('hidden', !isNeon);
    if (this.neonRelicsStrip) this.neonRelicsStrip.classList.toggle('hidden', !isNeon);

    if (isWake) {
      const ws = state.wakeWorld.getHudState(player.position);
      if (this.wakeIslandsEl) {
        this.wakeIslandsEl.textContent = ws.isBoss ? '🐙 BOSS' : ws.awakened >= ws.total ? '☀️ 5/5' : `${ws.awakened}/${ws.total}`;
      }
      if (this.wakeTricksEl) this.wakeTricksEl.textContent = String(ws.tricks);
      if (this.wakeTimeEl) {
        const mins = Math.floor(ws.timeSec / 60);
        const secs = Math.floor(ws.timeSec % 60);
        this.wakeTimeEl.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
      }
      if (this.wakeTowChip) {
        this.wakeTowChip.classList.toggle('hidden', ws.towingEelSec <= 0);
        if (ws.towingEelSec > 0) this.wakeTowChip.textContent = `⚡ EEL ${ws.towingEelSec}s`;
      }
      if (this.wakeHintBar) {
        this.wakeHintBar.classList.toggle('hidden', !ws.hint);
        if (ws.hint && this.wakeHintText) this.wakeHintText.textContent = ws.hint;
      }
      if (this.upgradeTray) this.upgradeTray.classList.add('hidden');
      if (this.timeUrgentVignette) this.timeUrgentVignette.classList.add('hidden');
    } else if (this.wakeHintBar) {
      this.wakeHintBar.classList.add('hidden');
    }

    if (isNeon) {
      const ns = state.neonMode.getHudState();
      if (this.neonSectorEl) this.neonSectorEl.textContent = String(ns.sector);
      if (this.neonBeaconsEl) this.neonBeaconsEl.textContent = ns.beaconsLabel;
      if (this.neonComboEl) {
        this.neonComboEl.textContent = `×${ns.combo}`;
        this.neonComboEl.classList.toggle('hot', ns.combo >= 5);
      }
      if (this.neonComboFill) {
        this.neonComboFill.style.width = `${Math.round(ns.comboRatio * 100)}%`;
      }
      if (this.neonScoreEl) this.neonScoreEl.textContent = ns.score.toLocaleString();

      if (this.neonOverdriveBar) {
        this.neonOverdriveBar.classList.toggle('ready', ns.overdriveReady);
        this.neonOverdriveBar.classList.toggle('active', ns.overdriveActive);
        const pct = ns.overdriveActive
          ? Math.max(0, Math.min(100, (ns.overdriveTimer / Math.max(0.1, ns.overdriveMax)) * 100))
          : ns.overdriveGauge;
        if (this.neonOverdriveFill) this.neonOverdriveFill.style.width = `${pct}%`;
        if (this.neonOverdriveText) {
          this.neonOverdriveText.textContent = ns.overdriveActive
            ? `🔥 OVERDRIVE ${ns.overdriveTimer.toFixed(1)}s · 2× FIRE & SCORE`
            : ns.overdriveReady
              ? '⚡ [F] ACTIVATE OVERDRIVE!'
              : `⚡ OVERDRIVE ${ns.overdriveGauge}%`;
        }
      }

      if (this.neonObjectiveBar) {
        const obj = ns.objective;
        this.neonObjectiveBar.classList.toggle('hidden', !obj);
        if (obj) {
          this.neonObjectiveBar.classList.toggle('boss', obj.kind === 'boss');
          this.neonObjectiveBar.classList.toggle('extract', obj.kind === 'extract');
          const pct = Math.max(0, Math.min(100, (obj.cur / Math.max(1, obj.max)) * 100));
          if (this.neonObjectiveLabel) this.neonObjectiveLabel.textContent = obj.label;
          if (this.neonObjectiveFill) this.neonObjectiveFill.style.width = `${pct}%`;
          if (this.neonObjectiveVal) this.neonObjectiveVal.textContent = obj.extra;
        }
      }

      if (this.neonRelicsStrip) {
        const key = ns.ownedRelics.map((r) => `${r.id}:${r.rank}`).join(',');
        if (this.neonRelicsStrip.dataset.key !== key) {
          this.neonRelicsStrip.dataset.key = key;
          this.neonRelicsStrip.innerHTML = '';
          for (const r of ns.ownedRelics) {
            const chip = document.createElement('span');
            chip.className = 'neon-relic-chip';
            chip.style.setProperty('--relic-color', r.color);
            chip.title = `${r.name} (Rank ${r.rank}): ${r.describe(r.rank)}`;
            chip.textContent = `${r.icon} R${r.rank}`;
            this.neonRelicsStrip.appendChild(chip);
          }
        }
      }
      if (this.upgradeTray) this.upgradeTray.classList.add('hidden');
      if (this.timeUrgentVignette) this.timeUrgentVignette.classList.add('hidden');
    } else if (this.neonObjectiveBar) {
      this.neonObjectiveBar.classList.add('hidden');
    }

    if (isCrazy) {
      const cd = state.crazyDelivery;
      const inBossFight = cd.phase === 'defending' || cd.phase === 'bounty_hunt';
      const mSecs = Math.max(0, Math.ceil(cd.masterTimeLeft ?? 0));
      if (this.crazyMasterTimeEl) {
        const shownTime =
          this._crazyDisplayTime !== null
            ? Math.max(0, Math.ceil(this._crazyDisplayTime))
            : mSecs;
        const frozen = (cd.clockFreezeTimer || 0) > 0;
        this.crazyMasterTimeEl.textContent = inBossFight ? 'BOSS' : frozen ? `❄️${shownTime}s` : `${shownTime}s`;
        this.crazyMasterTimeEl.classList.toggle('frozen', !inBossFight && frozen);
        this.crazyMasterTimeEl.classList.toggle('warn', !inBossFight && !frozen && shownTime <= 25 && shownTime > 12);
        this.crazyMasterTimeEl.classList.toggle('crit', !inBossFight && !frozen && shownTime <= 12);
      }
      if (this.crazyHuntMultEl) {
        this.crazyHuntMultEl.textContent = `${(cd.huntMult || 1).toFixed(2).replace(/\.00$/, '.0')}×`;
      }
      if (this.crazyDeliveriesEl) this.crazyDeliveriesEl.textContent = String(cd.deliveries || 0);
      if (this.crazyPerfectMultEl && this.crazyPerfectBlock) {
        const streak = Math.max(0, cd.perfectStreak || 0);
        const pct = streak * 15;
        this.crazyPerfectMultEl.textContent = `+${pct}%`;
        this.crazyPerfectBlock.classList.toggle('active', streak === 1);
        this.crazyPerfectBlock.classList.toggle('hot', streak === 2);
        this.crazyPerfectBlock.classList.toggle('blazing', streak >= 3);
        if (streak > this._lastPerfectStreak) {
          this.crazyPerfectMultEl.classList.remove('hud-bank-pop');
          void this.crazyPerfectMultEl.offsetWidth;
          this.crazyPerfectMultEl.classList.add('hud-bank-pop');
        }
        this._lastPerfectStreak = streak;
      }
      if (this.crazyCashEl) {
        const shownCash =
          this._crazyDisplayCash !== null
            ? Math.max(0, Math.round(this._crazyDisplayCash))
            : Math.max(0, Math.round(cd.cash || 0));
        this.crazyCashEl.textContent = `$${shownCash}`;
      }
      const sp = cd.getSpecialHudStatus?.();
      if (this.crazySpecialBar) {
        this.crazySpecialBar.classList.toggle('hidden', !sp);
        if (sp) {
          const pct = Math.max(0, Math.min(100, (sp.cur / Math.max(1, sp.max)) * 100));
          if (this.crazySpecialLabel) this.crazySpecialLabel.textContent = sp.label;
          if (this.crazySpecialFill) {
            this.crazySpecialFill.style.width = `${pct}%`;
            this.crazySpecialFill.classList.toggle('bounty', sp.kind === 'bounty');
          }
          if (this.crazySpecialVal) this.crazySpecialVal.textContent = `${sp.cur}/${sp.max} · ${sp.extra}`;
        }
      }
      if (this.upgradeTray) this.upgradeTray.classList.add('hidden');
      if (this.timeUrgentVignette) this.timeUrgentVignette.classList.toggle('hidden', mSecs > 12);
    } else if (this.crazySpecialBar) {
      this.crazySpecialBar.classList.add('hidden');
    }

    if (isUber) {
      const dm = state.delivery;
      const n = dm.train.length;
      const q = dm.requiredQuota;
      const vip = dm.getTowedVipCount();
      const vipReq = dm.requiredVipQuota || 0;
      const vipTag = vipReq > 0 ? ` ★${vip}/${vipReq}` : vip > 0 ? ` ★${vip}` : '';
      const ready = dm.isOrderReady(n, vip);
      if (this.scorePoints) this.scorePoints.textContent = String(dm.score);
      const targetCash = Math.max(0, Math.round(dm.cash || 0));
      if (targetCash < this.displayedCash) {
        this.displayedCash = targetCash;
      } else if (targetCash > this.displayedCash) {
        const step = Math.max(1, Math.ceil((targetCash - this.displayedCash) * 0.22));
        this.displayedCash = Math.min(targetCash, this.displayedCash + step);
      }
      if (this.scoreCash) this.scoreCash.textContent = `$${this.displayedCash}`;
      this._updateUberUpgradeTray(player, dm);
      if (this.scoreCargo) {
        const maxC = dm.getMaxCargo ? dm.getMaxCargo() : 7;
        this.scoreCargo.textContent = ready
          ? `${n}/${q} (max ${maxC})${vipTag} (+${dm.calculatePayout(n, vip)})`
          : `${n}/${q} (max ${maxC})${vipTag}`;
      }
      const urgent = dm.isReturnTimeUrgent(player);
      if (this.scoreOrderTime) {
        const secs = Math.max(0, Math.ceil(dm.orderTimeLeft ?? 0));
        this.scoreOrderTime.textContent = `${secs}s`;
        this.scoreOrderTime.classList.toggle('warn', !urgent && secs <= 15);
        this.scoreOrderTime.classList.toggle('crit', urgent);
      }
      if (this.timeUrgentVignette) {
        this.timeUrgentVignette.classList.toggle('hidden', !urgent);
      }
      if (this.scoreNextWave) {
        this.scoreNextWave.textContent = `${Math.max(0, Math.ceil(dm.waveTimer))}s`;
      }
      if (this.scoreUberWave) this.scoreUberWave.textContent = String(state.wave);
    } else {
      const enemiesAlive =
        ships.filter((s) => s.alive && s.team === 'yellow').length +
        (state.monsters ? state.monsters.getAliveCount() : 0);
      this.scoreSunk.textContent = String(state.sunkCount);
      this.scoreEnemies.textContent = String(enemiesAlive);
      this.scoreWave.textContent = String(state.wave);
      const showBonus = Boolean(state.showBonusPoints);
      if (this.scoreBonusDiv) this.scoreBonusDiv.classList.toggle('hidden', !showBonus);
      if (this.scoreBonusWrap) this.scoreBonusWrap.classList.toggle('hidden', !showBonus);
      if (this.scoreBonus && showBonus) this.scoreBonus.textContent = String(state.bonusScore ?? 0);
      if (this.timeUrgentVignette) {
        this.timeUrgentVignette.classList.add('hidden');
      }
      if (this.upgradeTray) {
        this.upgradeTray.classList.add('hidden');
      }
    }

    // Crystalline Gem Gauge (round ring built into Crazy Delivery pill; horizontal bar in Skirmish)
    const showGemBar = Boolean(state.showGemGauge);
    const useRoundCrazyGem = Boolean(showGemBar && state.mode === 'crazy' && this.crazyGemRing);
    const pct = Math.max(0, Math.min(100, Math.round(state.gemGauge ?? 0)));
    const isDraining = Boolean(state.gemDecaying && pct > 0 && pct < 100);
    const isFull = pct >= 100;
    const didFlash = (state.gemFlashSeq || 0) !== this._lastGemFlashSeq;
    if (didFlash) this._lastGemFlashSeq = state.gemFlashSeq || 0;

    if (this.crazyGemRing && useRoundCrazyGem) {
      const circ = 109.96; // 2 * PI * 17.5
      if (this.crazyGemArc) {
        this.crazyGemArc.style.strokeDashoffset = (circ * (1 - pct / 100)).toFixed(2);
      }
      if (this.crazyGemPct) this.crazyGemPct.textContent = `${pct}%`;
      this.crazyGemRing.classList.toggle('draining', isDraining);
      this.crazyGemRing.classList.toggle('full', isFull);
      if (didFlash) {
        this.crazyGemRing.classList.remove('flash');
        void this.crazyGemRing.offsetWidth;
        this.crazyGemRing.classList.add('flash');
      }
    }

    if (this.gemGaugeBar) {
      this.gemGaugeBar.classList.toggle('hidden', !showGemBar || useRoundCrazyGem);
      if (showGemBar && !useRoundCrazyGem) {
        if (this.gemGaugeFill) this.gemGaugeFill.style.width = `${pct}%`;
        if (this.gemGaugeVal) this.gemGaugeVal.textContent = `${pct}%`;
        this.gemGaugeBar.classList.toggle('draining', isDraining);
        this.gemGaugeBar.classList.toggle('full', isFull);
        if (didFlash) {
          this.gemGaugeBar.classList.remove('flash');
          void this.gemGaugeBar.offsetWidth;
          this.gemGaugeBar.classList.add('flash');
        }
      }
    }

    // Wheel of Fortune Jackpot Roulette Overlay
    this.updateRoulette(state.roulette, state.dt ?? 0.016);

    const boostPct = Math.round((player.boostGauge ?? 0) * 100);
    if (this.boostFill) this.boostFill.style.width = `${boostPct}%`;
    if (this.boostPct) this.boostPct.textContent = `${boostPct}%`;
    if (this.boostRow) this.boostRow.classList.toggle('boosting', Boolean(player.isBoosting));
    if (this.boostPill) {
      const boosted = Boolean(player.isBoosting);
      this.boostPill.classList.toggle('hidden', !boosted);
      if (boosted) {
        this.boostPill.textContent = '⚡ BOOST';
      }
    }

    const pRatio = player.getPortReloadRatio();
    const sRatio = player.getStarboardReloadRatio();
    this.portFill.style.width = `${pRatio * 100}%`;
    this.portFill.classList.toggle('ready', pRatio >= 0.999);
    this.stbdFill.style.width = `${sRatio * 100}%`;
    this.stbdFill.classList.toggle('ready', sRatio >= 0.999);

    const charge = state.charge;
    if (charge) {
      const pCharging = charge.port.active && player.canFire('port');
      const sCharging = charge.starboard.active && player.canFire('starboard');
      this.portIndicator.classList.toggle('charging', pCharging);
      this.stbdIndicator.classList.toggle('charging', sCharging);

      this.portPowerFill.style.width = pCharging ? `${Math.round(charge.port.value * 100)}%` : '0%';
      this.portPowerPct.textContent = pCharging ? `${Math.round(charge.port.value * 100)}%` : '—';

      this.stbdPowerFill.style.width = sCharging ? `${Math.round(charge.starboard.value * 100)}%` : '0%';
      this.stbdPowerPct.textContent = sCharging ? `${Math.round(charge.starboard.value * 100)}%` : '—';
    }

    const isBomber = Boolean(player.bomberMode);
    for (const r of this.classicStatRows) r.classList.toggle('hidden', isBomber);
    for (const r of this.bomberStatRows) r.classList.toggle('hidden', !isBomber);

    if (isBomber) {
      this.lvlEls.bomberFire.textContent = `${player.levels.bomberFire} u`;
      this.lvlEls.bomberCount.textContent = `${player.levels.bomberCount}`;
      this.lvlEls.timeBomb.textContent = player.hasTimeBomb ? 'R-CLICK' : 'LOCKED';
    } else {
      this.lvlEls.shipSpeed.textContent = `Lv.${player.levels.shipSpeed}`;
      this.lvlEls.fireRate.textContent = `Lv.${player.levels.fireRate}`;
      this.lvlEls.ballSpeed.textContent = `Lv.${player.levels.ballSpeed}`;
      this.lvlEls.cannonCount.textContent = `${player.levels.cannonCount}`;
      this.lvlEls.blastRadius.textContent = `Lv.${player.levels.blastRadius}`;
      this.lvlEls.cannonRange.textContent = `Lv.${player.levels.cannonRange}`;
    }

    const radarOpts = {
      spawnField: state.spawnField || (state.crazyDelivery?.active ? state.crazyDelivery.spawnField : null),
      obstacles: state.obstacles || (state.crazyDelivery?.active ? state.crazyDelivery : null),
      islands: state.islands || (state.crazyDelivery?.active ? CRAZY_ISLANDS : ISLANDS),
      neonMode: isNeon ? state.neonMode : null,
      wakeWorld: isWake ? state.wakeWorld : null,
    };
    if (isBoardMode()) {
      this._drawBoardMinimap(
        player,
        ships,
        items,
        state.radarNorth,
        state.monsters,
        state.cover,
        state.delivery,
        state.crazyDelivery,
        radarOpts
      );
    } else {
      this._drawSphereMinimap(
        player,
        ships,
        items,
        state.radarNorth,
        state.monsters,
        state.cover,
        state.delivery,
        state.crazyDelivery,
        radarOpts
      );
    }

    this._updateEdgeIndicators(
      player,
      ships,
      state.delivery,
      state.camera,
      isUber,
      state.crazyDelivery,
      isCrazy,
      isNeon ? state.neonMode : null,
      isNeon,
      isWake ? state.wakeWorld : null,
      isWake
    );
  }

  // Isometric Diamond Arena Minimap for Flat Sea / Board modes!
  _drawBoardMinimap(
    player,
    ships,
    items,
    radarNorth,
    monsters,
    cover,
    delivery = null,
    crazyDelivery = null,
    radarOpts = null
  ) {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const B = getBoardHalfSize();
    const scale = (w * 0.44) / (B * Math.SQRT2);

    ctx.clearRect(0, 0, w, h);

    const north = radarNorth ? radarNorth.clone() : new THREE.Vector3(-0.7071, 0, -0.7071);
    north.y = 0;
    if (north.lengthSq() < 1e-4) north.set(-0.7071, 0, -0.7071);
    else north.normalize();
    _right.crossVectors(north, UP_Y).normalize();

    const projectXZ = (x, z) => ({
      x: cx + (x * _right.x + z * _right.z) * scale,
      y: cy - (x * north.x + z * north.z) * scale,
    });

    const cTL = projectXZ(-B, -B);
    const cTR = projectXZ(B, -B);
    const cBR = projectXZ(B, B);
    const cBL = projectXZ(-B, B);

    ctx.save();
    // Clip inside isometric diamond board
    ctx.beginPath();
    ctx.moveTo(cTL.x, cTL.y);
    ctx.lineTo(cTR.x, cTR.y);
    ctx.lineTo(cBR.x, cBR.y);
    ctx.lineTo(cBL.x, cBL.y);
    ctx.closePath();
    ctx.fillStyle = '#3f9cd0';
    ctx.fill();
    ctx.clip();

    // Subtle tactical grid crosshairs inside the diamond board
    ctx.strokeStyle = 'rgba(243, 235, 209, 0.14)';
    ctx.lineWidth = 1;
    const mL = projectXZ(-B, 0);
    const mR = projectXZ(B, 0);
    const mT = projectXZ(0, -B);
    const mB = projectXZ(0, B);
    ctx.beginPath();
    ctx.moveTo(mL.x, mL.y);
    ctx.lineTo(mR.x, mR.y);
    ctx.moveTo(mT.x, mT.y);
    ctx.lineTo(mB.x, mB.y);
    ctx.stroke();

    // Subtle radial probability danger clouds on Board radar (works for ANY mode with SpawnField!)
    const activeSpawnField = radarOpts?.spawnField || (crazyDelivery?.active ? crazyDelivery.spawnField : null);
    if (activeSpawnField) {
      const renderClusters = activeSpawnField.getRenderClusters();
      ctx.save();
      for (const rc of renderClusters) {
        if (!rc.enabledByToggle) continue;
        const p = projectXZ(rc.pos.x, rc.pos.z);
        const rPx = Math.max(8, rc.radius * scale);
        const peakAlpha = Math.max(0.12, Math.min(0.28, 0.12 + (rc.peakDensity / 6.0) * 0.16));
        const clean = (rc.color || '#38bdf8').replace('#', '');
        const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
        const cr = (n >> 16) & 255;
        const cg = (n >> 8) & 255;
        const cb = n & 255;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rPx);
        for (const stop of [0, 0.45, 1.0]) {
          const wt = evalFalloffWeight(stop, rc.falloff, rc.falloffPower);
          grad.addColorStop(stop, `rgba(${cr},${cg},${cb},${(peakAlpha * wt).toFixed(3)})`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rPx, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Top-corner Harbor Fortress Bastion (or active mode's multi-island archipelago on Board radar)
    const boardIslands = radarOpts?.islands || (crazyDelivery?.active ? CRAZY_ISLANDS : ISLANDS);
    if (boardIslands.length > 1) {
      for (const isl of boardIslands) {
        const [fx, fz] = isl.boardFrac || [0, 0];
        const ip = projectXZ(fx * B, fz * B);
        ctx.beginPath();
        ctx.arc(ip.x, ip.y, Math.max(4, isl.radius * scale), 0, Math.PI * 2);
        ctx.fillStyle = '#e7d9b8';
        ctx.fill();
        ctx.strokeStyle = '#68916d';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else {
      const bast = projectXZ(-B + 7.5, -B + 7.5);
      ctx.beginPath();
      ctx.arc(bast.x, bast.y, Math.max(5, 13.5 * scale), 0, Math.PI * 2);
      ctx.fillStyle = '#e7d9b8';
      ctx.fill();
      ctx.strokeStyle = '#68916d';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Cover obstacles (Turtles, Icebergs, Brazier Pillars)
    if (cover && cover.active) {
      for (const t of cover.turtles) {
        const p = projectXZ(t.position.x, t.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(3.5, t.radius * scale), 0, Math.PI * 2);
        ctx.fillStyle = '#5e9a78';
        ctx.fill();
        ctx.strokeStyle = '#d4e2df';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      for (const ice of cover.icebergs) {
        if (!ice.alive) continue;
        const p = projectXZ(ice.position.x, ice.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2.8, ice.radius * scale), 0, Math.PI * 2);
        ctx.fillStyle = '#bae6fd';
        ctx.fill();
      }
      for (const pl of cover.pillars) {
        const p = projectXZ(pl.position.x, pl.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2.8, pl.radius * scale), 0, Math.PI * 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fill();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Uber Delivery: Harbor Drop-Off Zone, Free Cargo, Towed Train & Speed Boosts
    if (delivery && delivery.active) {
      const hp = projectXZ(delivery.harborPos.x, delivery.harborPos.z);
      const ready = delivery.isOrderReady();
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, Math.max(5.5, delivery.harborRadius * scale), 0, Math.PI * 2);
      ctx.fillStyle = ready ? 'rgba(34, 197, 94, 0.48)' : 'rgba(249, 115, 22, 0.34)';
      ctx.fill();
      ctx.strokeStyle = ready ? '#4ade80' : '#fb923c';
      ctx.lineWidth = ready ? 2.0 : 1.6;
      ctx.stroke();

      // Free floating cargo crates (amber squares; crimson-gold for VIP)
      for (const c of delivery.freeCrates) {
        const p = projectXZ(c.position.x, c.position.z);
        if (c.isVip) {
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(p.x - 2.7, p.y - 2.7, 5.4, 5.4);
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1;
          ctx.strokeRect(p.x - 2.7, p.y - 2.7, 5.4, 5.4);
        } else {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(p.x - 2.3, p.y - 2.3, 4.6, 4.6);
        }
      }

      // Speed boost pickups (cyan diamonds)
      ctx.fillStyle = '#38f8ff';
      for (const b of delivery.boostPickups) {
        const p = projectXZ(b.position.x, b.position.z);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 3.2);
        ctx.lineTo(p.x + 3.2, p.y);
        ctx.lineTo(p.x, p.y + 3.2);
        ctx.lineTo(p.x - 3.2, p.y);
        ctx.closePath();
        ctx.fill();
      }

      // Time extension pickups (lime circles)
      if (delivery.timePickups) {
        ctx.fillStyle = '#a3e635';
        for (const tp of delivery.timePickups) {
          const p = projectXZ(tp.position.x, tp.position.z);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Towed cargo train (emerald-gold linked dots)
      if (delivery.train.length > 0 && player) {
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        const pp = projectXZ(player.position.x, player.position.z);
        ctx.moveTo(pp.x, pp.y);
        for (const c of delivery.train) {
          const p = projectXZ(c.position.x, c.position.z);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();

        for (const c of delivery.train) {
          const p = projectXZ(c.position.x, c.position.z);
          ctx.fillStyle = c.isVip ? '#fbbf24' : '#34d399';
          ctx.beginPath();
          ctx.arc(p.x, p.y, c.isVip ? 2.8 : 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Enemy-towed VIP crates
      if (delivery.enemyTows && delivery.enemyTows.size > 0) {
        ctx.fillStyle = '#f43f5e';
        for (const tow of delivery.enemyTows.values()) {
          const p = projectXZ(tow.crate.position.x, tow.crate.position.z);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Shelled & unwrapped items
    for (const it of items) {
      const p = projectXZ(it.pos.x, it.pos.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, it.wrapped ? 2.5 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = it.wrapped ? '#7b8487' : it.def.color;
      ctx.fill();
      if (it.wrapped) {
        ctx.strokeStyle = '#d4e2df';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Sea monsters
    if (monsters) {
      for (const bf of monsters.bombFish) {
        if (!bf.alive) continue;
        const p = projectXZ(bf.position.x, bf.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, bf.isLarge ? 3.4 : 2.3, 0, Math.PI * 2);
        ctx.fillStyle = bf.isLarge ? '#fb7185' : '#fb923c';
        ctx.fill();
      }
      for (const sc of monsters.fishSchools) {
        if (!sc.alive) continue;
        const p = projectXZ(sc.centerPos.x, sc.centerPos.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
      }
      for (const bt of monsters.bulletTurtles || []) {
        if (!bt.alive) continue;
        for (const t of bt.turtles) {
          if (!t.active || !t.alive || !t.mesh.visible) continue;
          const p = projectXZ(t.position.x, t.position.z);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#34d399';
          ctx.fill();
        }
      }
      for (const octo of monsters.octopuses) {
        if (!octo.alive) continue;
        const p = projectXZ(octo.position.x, octo.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#c084fc';
        ctx.fill();
        ctx.strokeStyle = '#f5efe0';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      for (const eel of monsters.electricEels || []) {
        if (!eel.alive) continue;
        const p = projectXZ(eel.position.x, eel.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      for (const ss of monsters.sawSharks || []) {
        if (!ss.alive || ss.state === 'submerged') continue;
        const p = projectXZ(ss.position.x, ss.position.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, ss.state === 'bubbling' ? 2.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = ss.state === 'rocket' || ss.state === 'lockon' ? '#ef4444' : ss.state === 'bubbling' ? '#67e8f9' : '#f97316';
        ctx.fill();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }

    // Ships
    for (const s of ships) {
      if (!s.alive) continue;
      const p = projectXZ(s.position.x, s.position.z);
      if (s.isPlayer) {
        const pf = projectXZ(s.position.x + s.forward.x * 4, s.position.z + s.forward.z * 4);
        const ang = Math.atan2(pf.y - p.y, pf.x - p.x);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(22, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(8.5, 0);
        ctx.lineTo(-5.5, -5.2);
        ctx.lineTo(-2.8, 0);
        ctx.lineTo(-5.5, 5.2);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#0f2433';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = s.team === 'blue' ? '#3d7c8d' : '#c85a43';
        ctx.fill();
      }
    }

    // Field obstacles (any mode with FieldObstacleManager) + Crazy Delivery mission beacons
    const activeObstacles = radarOpts?.obstacles || (crazyDelivery?.active ? crazyDelivery : null);
    if (activeObstacles) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 2;
      for (const w of activeObstacles.spikeWalls || []) {
        const wp = projectXZ(w.position.x, w.position.z);
        ctx.save();
        ctx.translate(wp.x, wp.y);
        ctx.rotate(-w.angle);
        ctx.beginPath();
        ctx.moveTo(-5.5, 0);
        ctx.lineTo(5.5, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#38bdf8';
      for (const sw of activeObstacles.broadsideSwitches || []) {
        const sp = projectXZ(sw.position.x, sw.position.z);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fb923c';
      for (const f of activeObstacles.mortarForts || []) {
        if (!f.alive) continue;
        const fp = projectXZ(f.position.x, f.position.z);
        ctx.fillRect(fp.x - 2.8, fp.y - 2.8, 5.6, 5.6);
      }
      ctx.fillStyle = '#ef4444';
      for (const v of activeObstacles.volcanoes || []) {
        const vp = projectXZ(v.position.x, v.position.z);
        ctx.beginPath();
        ctx.moveTo(vp.x, vp.y - 4);
        ctx.lineTo(vp.x - 3.6, vp.y + 3);
        ctx.lineTo(vp.x + 3.6, vp.y + 3);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (crazyDelivery?.active && player?.alive) {
      const hudTargets = crazyDelivery.getMissionTargetsForHud(player.position);
      if (crazyDelivery.phase === 'pick_mission') {
        for (const t of hudTargets) {
          const tp = projectXZ(t.pos.x, t.pos.z);
          this._drawRadarMissionBeacon(ctx, tp.x, tp.y, t.color, t.label, false);
        }
      } else if (hudTargets.length > 0) {
        const t = hudTargets[0];
        const pp = projectXZ(player.position.x, player.position.z);
        const tp = projectXZ(t.pos.x, t.pos.z);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, tp.x, tp.y, t.color, false);
      }
    }
    if (radarOpts?.neonMode?.active) {
      const nd = radarOpts.neonMode.getRadarData();
      for (const c of nd.claimed) {
        const cp = projectXZ(c.pos.x, c.pos.z);
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const g of nd.gates) {
        const gp = projectXZ(g.pos.x, g.pos.z);
        ctx.fillStyle = g.ready ? '#67e8f9' : 'rgba(103, 232, 249, 0.35)';
        ctx.beginPath();
        ctx.moveTo(gp.x, gp.y - 3);
        ctx.lineTo(gp.x + 3, gp.y);
        ctx.lineTo(gp.x, gp.y + 3);
        ctx.lineTo(gp.x - 3, gp.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#f43fff';
      for (const m of nd.mines) {
        const mp = projectXZ(m.pos.x, m.pos.z);
        ctx.beginPath();
        ctx.arc(mp.x, mp.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const b of nd.beacons) {
        const bp = projectXZ(b.pos.x, b.pos.z);
        this._drawRadarMissionBeacon(ctx, bp.x, bp.y, b.color, null, false);
      }
      if (nd.boss) {
        const bp = projectXZ(nd.boss.pos.x, nd.boss.pos.z);
        const pp = projectXZ(player.position.x, player.position.z);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, bp.x, bp.y, '#f43fff', false);
      }
      if (nd.portal) {
        const tp = projectXZ(nd.portal.pos.x, nd.portal.pos.z);
        const pp = projectXZ(player.position.x, player.position.z);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, tp.x, tp.y, '#fde047', false);
      }
    }
    if (radarOpts?.wakeWorld?.active) {
      const wd = radarOpts.wakeWorld.getRadarData();
      for (const h of wd.hoops) {
        const hp = projectXZ(h.pos.x, h.pos.z);
        ctx.fillStyle = h.ready ? '#38f8ff' : 'rgba(56, 248, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const sh of wd.shrines) {
        const sp = projectXZ(sh.pos.x, sh.pos.z);
        if (sh.awakened) {
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 3.0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          this._drawRadarMissionBeacon(ctx, sp.x, sp.y, sh.color, null, false);
        }
      }
      if (wd.boss) {
        const bp = projectXZ(wd.boss.pos.x, wd.boss.pos.z);
        const pp = projectXZ(player.position.x, player.position.z);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, bp.x, bp.y, '#fde047', false);
      }
    }
    ctx.restore();

    // Crisp outer border (rocky cliff top edges vs bright cyan cutaway bottom edges!)
    ctx.beginPath();
    ctx.moveTo(cBL.x, cBL.y);
    ctx.lineTo(cTL.x, cTL.y);
    ctx.lineTo(cTR.x, cTR.y);
    ctx.strokeStyle = 'rgba(229, 214, 181, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cTR.x, cTR.y);
    ctx.lineTo(cBR.x, cBR.y);
    ctx.lineTo(cBL.x, cBL.y);
    ctx.strokeStyle = 'rgba(186, 242, 255, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Spherical globe radar centered on player's position (near hemisphere inside, far side pinned on horizon rim)
  _drawSphereMinimap(
    player,
    ships,
    items,
    radarNorth,
    monsters,
    cover,
    delivery = null,
    crazyDelivery = null,
    radarOpts = null
  ) {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const mapR = w * 0.44;
    const planetR = getPlanetRadius();

    ctx.clearRect(0, 0, w, h);

    // Globe hemisphere backdrop
    ctx.beginPath();
    ctx.arc(cx, cy, mapR, 0, Math.PI * 2);
    ctx.fillStyle = '#4aa8db';
    ctx.fill();
    ctx.strokeStyle = 'rgba(243, 235, 209, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Subtle equator/horizon inner guide ring
    ctx.beginPath();
    ctx.arc(cx, cy, mapR * 0.52, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(243, 235, 209, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const up = player.up;
    const north = radarNorth ? radarNorth.clone() : player.forward.clone();
    north.addScaledVector(up, -north.dot(up));
    if (north.lengthSq() < 1e-4) north.copy(player.forward);
    else north.normalize();
    _right.crossVectors(north, up).normalize();

    const projectDir = (dir) => {
      const dotUp = Math.max(-1, Math.min(1, dir.dot(up)));
      const xComp = dir.dot(_right);
      const yComp = dir.dot(north);
      const angle = Math.acos(dotUp); // 0 at player, PI/2 at horizon, PI at antipode
      const normDist = Math.min(1, angle / (Math.PI * 0.55));
      const len = Math.hypot(xComp, yComp);
      const ux = len > 1e-4 ? xComp / len : 0;
      const uy = len > 1e-4 ? yComp / len : 0;
      return {
        x: cx + ux * normDist * mapR,
        y: cy - uy * normDist * mapR,
        farSide: dotUp < 0,
      };
    };

    // Subtle radial probability danger clouds on Sphere radar (works for ANY mode with SpawnField!)
    const activeSpawnField = radarOpts?.spawnField || (crazyDelivery?.active ? crazyDelivery.spawnField : null);
    if (activeSpawnField) {
      const renderClusters = activeSpawnField.getRenderClusters();
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, mapR, 0, Math.PI * 2);
      ctx.clip();
      for (const rc of renderClusters) {
        if (!rc.enabledByToggle) continue;
        const p = projectDir(rc.up);
        if (p.farSide) continue;
        const rPx = Math.max(9, (rc.radius / (planetR * Math.PI * 0.55)) * mapR);
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(rPx)) continue;
        const peakAlpha = Math.max(0.12, Math.min(0.28, 0.12 + (rc.peakDensity / 6.0) * 0.16));
        const clean = (rc.color || '#38bdf8').replace('#', '');
        const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
        const cr = (n >> 16) & 255;
        const cg = (n >> 8) & 255;
        const cb = n & 255;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rPx);
        for (const stop of [0, 0.45, 1.0]) {
          const wt = evalFalloffWeight(stop, rc.falloff, rc.falloffPower);
          grad.addColorStop(stop, `rgba(${cr},${cg},${cb},${(peakAlpha * wt).toFixed(3)})`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rPx, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Islands on near hemisphere (uses active mode's islands!)
    const sphereIslands = radarOpts?.islands || ISLANDS;
    for (const isl of sphereIslands) {
      const p = projectDir(isl.dir);
      if (p.farSide) continue;
      const islPx = Math.max(4, (isl.radius / (planetR * Math.PI * 0.55)) * mapR);
      ctx.beginPath();
      ctx.arc(p.x, p.y, islPx, 0, Math.PI * 2);
      ctx.fillStyle = '#e7d9b8';
      ctx.fill();
      ctx.strokeStyle = '#68916d';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    if (cover && cover.active) {
      for (const t of cover.turtles) {
        const p = projectDir(t.up);
        if (p.farSide) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.0, 0, Math.PI * 2);
        ctx.fillStyle = '#5e9a78';
        ctx.fill();
        ctx.strokeStyle = '#d4e2df';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      for (const ice of cover.icebergs) {
        if (!ice.alive) continue;
        const p = projectDir(ice.up);
        if (p.farSide) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#bae6fd';
        ctx.fill();
      }
      for (const pl of cover.pillars) {
        const p = projectDir(pl.up);
        if (p.farSide) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.0, 0, Math.PI * 2);
        ctx.fillStyle = '#94a3b8';
        ctx.fill();
      }
    }

    // Uber Delivery: Harbor Drop-Off Zone, Free Cargo, Towed Train, Speed Boosts & Enemy VIP Crates
    if (delivery && delivery.active) {
      const hp = projectDir(delivery.harborUp);
      const ready = delivery.isOrderReady();
      const hrPx = Math.max(5.5, (delivery.harborRadius / (planetR * Math.PI * 0.55)) * mapR);
      ctx.save();
      ctx.globalAlpha = hp.farSide ? 0.65 : 1.0;
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, hrPx, 0, Math.PI * 2);
      ctx.fillStyle = ready ? 'rgba(34, 197, 94, 0.48)' : 'rgba(249, 115, 22, 0.34)';
      ctx.fill();
      ctx.strokeStyle = ready ? '#4ade80' : '#fb923c';
      ctx.lineWidth = ready ? 2.0 : 1.6;
      ctx.stroke();
      ctx.restore();

      for (const c of delivery.freeCrates) {
        const p = projectDir(c.up);
        ctx.save();
        ctx.globalAlpha = p.farSide ? 0.42 : 1.0;
        if (c.isVip) {
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(p.x - 2.7, p.y - 2.7, 5.4, 5.4);
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1;
          ctx.strokeRect(p.x - 2.7, p.y - 2.7, 5.4, 5.4);
        } else {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(p.x - 2.3, p.y - 2.3, 4.6, 4.6);
        }
        ctx.restore();
      }

      ctx.fillStyle = '#38f8ff';
      for (const b of delivery.boostPickups) {
        const p = projectDir(b.up);
        if (p.farSide) continue;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 3.2);
        ctx.lineTo(p.x + 3.2, p.y);
        ctx.lineTo(p.x, p.y + 3.2);
        ctx.lineTo(p.x - 3.2, p.y);
        ctx.closePath();
        ctx.fill();
      }

      if (delivery.timePickups) {
        ctx.fillStyle = '#a3e635';
        for (const tp of delivery.timePickups) {
          const p = projectDir(tp.up);
          if (p.farSide) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (delivery.train.length > 0 && player) {
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        const pp = projectDir(player.up);
        ctx.moveTo(pp.x, pp.y);
        for (const c of delivery.train) {
          const p = projectDir(c.up);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();

        for (const c of delivery.train) {
          const p = projectDir(c.up);
          ctx.fillStyle = c.isVip ? '#fbbf24' : '#34d399';
          ctx.beginPath();
          ctx.arc(p.x, p.y, c.isVip ? 2.8 : 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (delivery.enemyTows && delivery.enemyTows.size > 0) {
        for (const tow of delivery.enemyTows.values()) {
          const p = projectDir(tow.crate.up);
          ctx.save();
          ctx.globalAlpha = p.farSide ? 0.45 : 1.0;
          ctx.fillStyle = '#f43f5e';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Floating buoys (near hemisphere)
    for (const it of items) {
      const p = projectDir(it.dir);
      if (p.farSide) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = it.def.color;
      ctx.fill();
    }

    // Sea monsters
    if (monsters) {
      for (const bf of monsters.bombFish) {
        if (!bf.alive) continue;
        const p = projectDir(bf.up);
        ctx.save();
        ctx.globalAlpha = p.farSide ? 0.45 : 1.0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, bf.isLarge ? 3.5 : 2.3, 0, Math.PI * 2);
        ctx.fillStyle = bf.isLarge ? '#fb7185' : '#fb923c';
        ctx.fill();
        ctx.restore();
      }
      for (const sc of monsters.fishSchools) {
        if (!sc.alive) continue;
        const p = projectDir(sc.centerUp);
        if (p.farSide) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
      }
      for (const bt of monsters.bulletTurtles || []) {
        if (!bt.alive) continue;
        for (const t of bt.turtles) {
          if (!t.active || !t.alive || !t.mesh.visible) continue;
          const p = projectDir(t.up);
          if (p.farSide) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#34d399';
          ctx.fill();
        }
      }
      for (const octo of monsters.octopuses) {
        if (!octo.alive) continue;
        const p = projectDir(octo.up);
        ctx.save();
        ctx.globalAlpha = p.farSide ? 0.5 : 1.0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.3, 0, Math.PI * 2);
        ctx.fillStyle = '#c084fc';
        ctx.fill();
        ctx.strokeStyle = '#f5efe0';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
      for (const eel of monsters.electricEels || []) {
        if (!eel.alive) continue;
        const p = projectDir(eel.up);
        ctx.save();
        ctx.globalAlpha = p.farSide ? 0.45 : 1.0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
      for (const ss of monsters.sawSharks || []) {
        if (!ss.alive || ss.state === 'submerged') continue;
        const p = projectDir(ss.up);
        ctx.save();
        ctx.globalAlpha = p.farSide ? 0.45 : 1.0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, ss.state === 'bubbling' ? 2.5 : 3.6, 0, Math.PI * 2);
        ctx.fillStyle = ss.state === 'rocket' || ss.state === 'lockon' ? '#ef4444' : ss.state === 'bubbling' ? '#67e8f9' : '#f97316';
        ctx.fill();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Ships
    for (const s of ships) {
      if (!s.alive) continue;
      const p = projectDir(s.up);
      ctx.save();
      ctx.globalAlpha = p.farSide ? 0.48 : 1.0;
      if (s.isPlayer) {
        const fwdDir = s.up.clone().addScaledVector(s.forward, 0.12).normalize();
        const pf = projectDir(fwdDir);
        const ang = Math.atan2(pf.y - p.y, pf.x - p.x);
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.58)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(22, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(8.5, 0);
        ctx.lineTo(-5.5, -5.2);
        ctx.lineTo(-2.8, 0);
        ctx.lineTo(-5.5, 5.2);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#0f2433';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.farSide ? 2.6 : 3.1, 0, Math.PI * 2);
        ctx.fillStyle = s.team === 'blue' ? '#3d7c8d' : '#c85a43';
        ctx.fill();
      }
      ctx.restore();
    }

    // Field obstacles (any mode with FieldObstacleManager) + Crazy Delivery mission beacons on sphere radar
    const activeObstacles = radarOpts?.obstacles || (crazyDelivery?.active ? crazyDelivery : null);
    if (activeObstacles) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.82)';
      ctx.lineWidth = 2;
      for (const w of activeObstacles.spikeWalls || []) {
        const wp = projectDir(w.up);
        if (wp.farSide) continue;
        ctx.save();
        ctx.translate(wp.x, wp.y);
        ctx.rotate(-w.angle);
        ctx.beginPath();
        ctx.moveTo(-4.8, 0);
        ctx.lineTo(4.8, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#38bdf8';
      for (const sw of activeObstacles.broadsideSwitches || []) {
        const sp = projectDir(sw.up);
        if (sp.farSide) continue;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fb923c';
      for (const f of activeObstacles.mortarForts || []) {
        if (!f.alive) continue;
        const fp = projectDir(f.up);
        if (fp.farSide) continue;
        ctx.fillRect(fp.x - 2.5, fp.y - 2.5, 5, 5);
      }
      ctx.fillStyle = '#ef4444';
      for (const v of activeObstacles.volcanoes || []) {
        const vp = projectDir(v.up);
        if (vp.farSide) continue;
        ctx.beginPath();
        ctx.moveTo(vp.x, vp.y - 4);
        ctx.lineTo(vp.x - 3.6, vp.y + 3);
        ctx.lineTo(vp.x + 3.6, vp.y + 3);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (crazyDelivery?.active && player?.alive) {
      const hudTargets = crazyDelivery.getMissionTargetsForHud(player.position);
      if (crazyDelivery.phase === 'pick_mission') {
        for (const t of hudTargets) {
          const tp = projectDir(t.up);
          this._drawRadarMissionBeacon(ctx, tp.x, tp.y, t.color, t.label, tp.farSide);
        }
      } else if (hudTargets.length > 0) {
        const t = hudTargets[0];
        const pp = projectDir(player.up);
        const targetUp = t.pos.clone().normalize();
        const tp = projectDir(targetUp);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, tp.x, tp.y, t.color, tp.farSide);
      }
    }
    if (radarOpts?.neonMode?.active) {
      const nd = radarOpts.neonMode.getRadarData();
      for (const c of nd.claimed) {
        const cp = projectDir(c.up);
        ctx.save();
        ctx.globalAlpha = cp.farSide ? 0.35 : 0.85;
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (const g of nd.gates) {
        const gp = projectDir(g.up);
        if (gp.farSide) continue;
        ctx.fillStyle = g.ready ? '#67e8f9' : 'rgba(103, 232, 249, 0.35)';
        ctx.beginPath();
        ctx.moveTo(gp.x, gp.y - 3);
        ctx.lineTo(gp.x + 3, gp.y);
        ctx.lineTo(gp.x, gp.y + 3);
        ctx.lineTo(gp.x - 3, gp.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#f43fff';
      for (const m of nd.mines) {
        const mp = projectDir(m.up);
        if (mp.farSide) continue;
        ctx.beginPath();
        ctx.arc(mp.x, mp.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const b of nd.beacons) {
        const bp = projectDir(b.up);
        this._drawRadarMissionBeacon(ctx, bp.x, bp.y, b.color, null, bp.farSide);
      }
      if (nd.boss) {
        const bp = projectDir(nd.boss.up);
        const pp = projectDir(player.up);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, bp.x, bp.y, '#f43fff', bp.farSide);
      }
      if (nd.portal) {
        const tp = projectDir(nd.portal.up);
        const pp = projectDir(player.up);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, tp.x, tp.y, '#fde047', tp.farSide);
      }
    }
    if (radarOpts?.wakeWorld?.active) {
      const wd = radarOpts.wakeWorld.getRadarData();
      for (const h of wd.hoops) {
        const hp = projectDir(h.up);
        if (hp.farSide) continue;
        ctx.fillStyle = h.ready ? '#38f8ff' : 'rgba(56, 248, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const sh of wd.shrines) {
        const sp = projectDir(sh.up);
        if (sh.awakened) {
          ctx.save();
          ctx.globalAlpha = sp.farSide ? 0.5 : 1.0;
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 3.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          this._drawRadarMissionBeacon(ctx, sp.x, sp.y, sh.color, null, sp.farSide);
        }
      }
      if (wd.boss) {
        const bp = projectDir(wd.boss.up);
        const pp = projectDir(player.up);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, bp.x, bp.y, '#fde047', bp.farSide);
      }
    }
  }

  _drawRadarMissionBeacon(ctx, tx, ty, color, priceLabel, farSide = false) {
    const now = performance.now();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0075 + tx * 0.08);

    ctx.save();
    // Outer pulsing mission ring
    ctx.beginPath();
    ctx.arc(tx, ty, 5.5 + pulse * 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = (farSide ? 0.45 : 0.8) * (1 - pulse * 0.55);
    ctx.stroke();

    // Inner bright glow ring
    ctx.beginPath();
    ctx.arc(tx, ty, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = farSide ? 0.72 : 1.0;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#071b24';
    ctx.stroke();

    // Crisp center pinpoint
    ctx.beginPath();
    ctx.arc(tx, ty, 1.7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = farSide ? 0.75 : 1.0;
    ctx.fill();

    // Compact price micro-tag right above the radar dot
    if (priceLabel) {
      const w = this.minimapCanvas.width;
      const ly = ty < 26 ? ty + 11.5 : ty - 9.5;
      const lx = Math.max(24, Math.min(w - 24, tx));
      ctx.font = '800 9px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = farSide ? 0.8 : 0.98;
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(6, 18, 26, 0.95)';
      ctx.strokeText(priceLabel, lx, ly);
      ctx.fillStyle = color;
      ctx.fillText(priceLabel, lx, ly);
    }
    ctx.restore();
  }

  _drawRadarTargetOverlay(ctx, px, py, tx, ty, color, farSide = false) {
    const now = performance.now();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.009);
    const dx = tx - px;
    const dy = ty - py;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);

    ctx.save();
    // 1. Directional guide line + chevron arrow toward target harbor
    if (dist > 14) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(px + (dx / dist) * 11, py + (dy / dist) * 11);
      ctx.lineTo(tx - (dx / dist) * 10, ty - (dy / dist) * 10);
      ctx.stroke();
      ctx.setLineDash([]);

      // Directional chevron midway / near rim pointing toward target harbor
      const arrowDist = Math.min(dist - 12, Math.max(22, dist * 0.52));
      const ax = px + (dx / dist) * arrowDist;
      const ay = py + (dy / dist) * arrowDist;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-4.5, -4.5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#071b24';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // 2. Prominent pulsing concentric circles around target harbor
    const r1 = 6.5 + pulse * 5.5;
    const r2 = 10.5 + (1 - pulse) * 6.5;

    ctx.beginPath();
    ctx.arc(tx, ty, r2, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.25 + (1 - pulse) * 0.65;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tx, ty, r1, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.0;
    ctx.globalAlpha = 0.45 + pulse * 0.55;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tx, ty, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = farSide ? 0.78 : 1.0;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#071b24';
    ctx.stroke();
    ctx.restore();
  }

  _updateEdgeIndicators(player, ships, delivery, camera, isUber, crazyDelivery = null, isCrazy = false, neonMode = null, isNeon = false, wakeWorld = null, isWake = false) {
    if (!this.edgeCanvas || !this.edgeCtx) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));
    if (this.edgeCanvas.width !== pw || this.edgeCanvas.height !== ph) {
      this.edgeCanvas.width = pw;
      this.edgeCanvas.height = ph;
    }

    const ctx = this.edgeCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    this._updateCrazyCountdown(player, crazyDelivery, camera, isCrazy);

    if ((!isUber && !isCrazy && !isNeon && !isWake) || !player?.alive || !camera) return;
    if (isUber && !delivery?.active) return;
    if (isCrazy && !crazyDelivery?.active) return;
    if (isNeon && !neonMode?.active) return;
    if (isWake && !wakeWorld?.active) return;

    const board = isBoardMode();
    const R = getPlanetRadius();
    const maxDist = board ? getBoardHalfSize() * 2.2 : Math.PI * R;

    // Project ship & globe center to screen space
    _edgeProj.copy(player.position).project(camera);
    const shipX = (_edgeProj.x * 0.5 + 0.5) * w;
    const shipY = (-_edgeProj.y * 0.5 + 0.5) * h;

    let globeCx = w * 0.5;
    let globeCy = h * 0.5;
    let globeEdgeR = Infinity;
    if (!board) {
      _edgeCenterProj.set(0, 0, 0).project(camera);
      globeCx = (_edgeCenterProj.x * 0.5 + 0.5) * w;
      globeCy = (-_edgeCenterProj.y * 0.5 + 0.5) * h;
      const camD = camera.position.length();
      if (camD > R * 1.02) {
        const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
        const tangentDist = Math.sqrt(camD * camD - R * R);
        globeEdgeR = (R * (h * 0.5)) / (Math.tan(halfFovRad) * tangentDist) + 14;
      }
    }

    const targets = [];

    if (isCrazy) {
      const hudTargets = crazyDelivery.getMissionTargetsForHud(player.position);
      for (const target of hudTargets) {
        targets.push({
          kind: 'crazyTarget',
          pos: target.pos,
          label: target.label,
          color: target.color,
          dist: target.dist,
          isMissionChoice: target.kind === 'missionPickup',
        });
      }
    }

    if (isNeon && neonMode?.active) {
      const neonTargets = neonMode.getEdgeTargets(player.position);
      for (const target of neonTargets) {
        targets.push(target);
      }
    }

    if (isWake && wakeWorld?.active) {
      const wakeTargets = wakeWorld.getEdgeTargets(player.position);
      for (const target of wakeTargets) {
        targets.push(target);
      }
    }

    // 1. Harbor (always included when off-screen, drawn larger)
    if (isUber && delivery.harborPos) {
      targets.push({
        kind: 'harbor',
        pos: delivery.harborPos,
        isVip: false,
        ready: delivery.isOrderReady(),
        dist: worldSurfaceDistance(player.position, delivery.harborPos),
      });
    }

    // 2. Enemy-towed VIP cargo
    if (isUber) {
      for (const s of ships) {
        if (s.alive && s.team === 'yellow' && delivery.enemyTows?.has(s.id)) {
          targets.push({
            kind: 'cargo',
            pos: s.position,
            isVip: true,
            dist: worldSurfaceDistance(player.position, s.position),
          });
        }
      }

      // 3. Free-floating cargo crates
      for (const c of delivery.freeCrates) {
        targets.push({
          kind: 'cargo',
          pos: c.position,
          isVip: Boolean(c.isVip),
          dist: worldSurfaceDistance(player.position, c.position),
        });
      }
    }

    const padX = 48;
    const padTop = 84;
    const padBottom = 116;

    for (const t of targets) {
      // Hide arrow once the item itself is visible on screen
      _edgeProj.copy(t.pos).project(camera);
      const onFront = board || t.pos.dot(camera.position) > R * R * 0.995;
      if (
        onFront &&
        _edgeProj.z < 1 &&
        Math.abs(_edgeProj.x) <= 0.90 &&
        Math.abs(_edgeProj.y) <= 0.88
      ) {
        continue;
      }

      // Compute geodesic tangent direction from player toward target so far-side targets point accurately
      const tan = worldTangentDirection(player.position, player.up, t.pos, _edgeTan);
      if (!tan) continue;
      _edgeProjStep.copy(player.position).addScaledVector(tan, 8).project(camera);
      const stepX = (_edgeProjStep.x * 0.5 + 0.5) * w;
      const stepY = (-_edgeProjStep.y * 0.5 + 0.5) * h;

      let dx = stepX - shipX;
      let dy = stepY - shipY;
      const dLen = Math.hypot(dx, dy);
      if (dLen < 1e-3) continue;
      dx /= dLen;
      dy /= dLen;

      // Intersect ray (shipX, shipY) + u*(dx, dy) with viewport safe box
      let uBox = Infinity;
      if (dx > 1e-4) uBox = Math.min(uBox, (w - padX - shipX) / dx);
      else if (dx < -1e-4) uBox = Math.min(uBox, (padX - shipX) / dx);
      if (dy > 1e-4) uBox = Math.min(uBox, (h - padBottom - shipY) / dy);
      else if (dy < -1e-4) uBox = Math.min(uBox, (padTop - shipY) / dy);

      // Intersect ray with visible globe silhouette circle (if zoomed out enough to see globe rim)
      let uGlobe = Infinity;
      if (Number.isFinite(globeEdgeR)) {
        const ox = shipX - globeCx;
        const oy = shipY - globeCy;
        const b = ox * dx + oy * dy;
        const cVal = ox * ox + oy * oy - globeEdgeR * globeEdgeR;
        const disc = b * b - cVal;
        if (disc >= 0) {
          const uHit = -b + Math.sqrt(disc);
          if (uHit > 12) uGlobe = uHit;
        }
      }

      const u = Math.max(24, Math.min(uBox, uGlobe));
      const ax = Math.max(padX, Math.min(w - padX, shipX + dx * u));
      const ay = Math.max(padTop, Math.min(h - padBottom, shipY + dy * u));
      const angle = Math.atan2(dy, dx);

      // Arrow size proportional to distance (Harbor & Crazy target are always noticeably larger)
      const distNorm = Math.max(0, Math.min(1, t.dist / Math.max(1, maxDist)));
      const isMajor = t.kind === 'harbor' || t.kind === 'crazyTarget';
      const size = isMajor ? 20 + distNorm * 12 : 9 + distNorm * 9;

      // Fade distant cargo arrows past the threshold (~48% of max world distance) so nearby crates stand out
      const fadeThreshold = maxDist * 0.48;
      let arrowAlpha = 1.0;
      if (t.kind === 'cargo' && t.dist > fadeThreshold) {
        const over = Math.min(1, (t.dist - fadeThreshold) / Math.max(1, maxDist * 0.14));
        arrowAlpha = 1.0 - over * 0.68; // 1.0 -> 0.32 semi-transparent
      }

      const wrongWayCrazy =
        isCrazy &&
        t.kind === 'crazyTarget' &&
        !t.isMissionChoice &&
        crazyDelivery?.activeMission &&
        crazyDelivery.phase !== 'pick_mission' &&
        player.forward &&
        player.forward.dot(tan) < -0.05;

      const fill = wrongWayCrazy
        ? '#ff3b30'
        : t.kind === 'crazyTarget'
          ? t.color || '#facc15'
          : t.kind === 'harbor'
            ? t.ready
              ? '#4ade80'
              : '#fb923c'
            : t.isVip
              ? '#f43f5e'
              : '#facc15';

      if (wrongWayCrazy) {
        const blinkOn = Math.sin(performance.now() * 0.022) > 0;
        arrowAlpha = blinkOn ? 1.0 : 0.2;
      }

      ctx.save();
      ctx.globalAlpha = arrowAlpha;
      ctx.translate(ax, ay);
      ctx.rotate(angle);

      // Crisp directional chevron arrow
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.72, -size * 0.64);
      ctx.lineTo(-size * 0.36, 0);
      ctx.lineTo(-size * 0.72, size * 0.64);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isMajor ? 2.4 : 1.6;
      ctx.strokeStyle = 'rgba(10, 20, 22, 0.92)';
      ctx.stroke();
      ctx.restore();

      // Label badge for Crazy Target (sleek price pill), Harbor (⚓ + distance), and VIP cargo (★)
      if (t.kind === 'crazyTarget' && t.label) {
        const pull = size + 24;
        const lx = Math.max(54, Math.min(w - 54, ax - dx * pull));
        const ly = Math.max(padTop + 14, Math.min(h - padBottom - 14, ay - dy * pull));
        ctx.save();
        ctx.globalAlpha = arrowAlpha;
        ctx.font = '800 13px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = ctx.measureText(t.label).width;
        const pillW = Math.max(46, tw + 16);
        const pillH = 22;
        const rx = lx - pillW * 0.5;
        const ry = ly - pillH * 0.5;
        const rad = 11;
        ctx.beginPath();
        ctx.moveTo(rx + rad, ry);
        ctx.lineTo(rx + pillW - rad, ry);
        ctx.quadraticCurveTo(rx + pillW, ry, rx + pillW, ry + rad);
        ctx.lineTo(rx + pillW, ry + pillH - rad);
        ctx.quadraticCurveTo(rx + pillW, ry + pillH, rx + pillW - rad, ry + pillH);
        ctx.lineTo(rx + rad, ry + pillH);
        ctx.quadraticCurveTo(rx, ry + pillH, rx, ry + pillH - rad);
        ctx.lineTo(rx, ry + rad);
        ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
        ctx.closePath();
        ctx.fillStyle = 'rgba(7, 20, 29, 0.88)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = fill;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillText(t.label, lx, ly + 0.5);
        ctx.restore();
      } else if (isMajor || t.isVip) {
        const lx = ax - dx * (size + 16);
        const ly = ay - dy * (size + 16);
        ctx.save();
        ctx.globalAlpha = arrowAlpha;
        ctx.font = isMajor ? '700 12px Consolas, monospace' : '700 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = t.kind === 'harbor' ? `⚓ ${Math.round(t.dist)}m` : '★';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(10, 20, 22, 0.92)';
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = fill;
        ctx.fillText(label, lx, ly);
        ctx.restore();
      }
    }
  }

  _updateCrazyCountdown(player, crazyDelivery, camera, isCrazy) {
    const el = this.crazyCountdownHud;
    if (!el) return;

    const isDeliveryLeg = crazyDelivery?.phase === 'to_deliver';
    const rawRatio =
      crazyDelivery && crazyDelivery.missionTimeLimit > 0
        ? crazyDelivery.missionTimeLeft / crazyDelivery.missionTimeLimit
        : 0;
    const deliveryVisible =
      !isDeliveryLeg || (crazyDelivery.missionTimeLeft > 0 && rawRatio < 0.2);

    const active =
      isCrazy &&
      crazyDelivery?.active &&
      crazyDelivery.activeMission &&
      crazyDelivery.phase !== 'pick_mission' &&
      crazyDelivery.missionTimeLimit > 0 &&
      deliveryVisible &&
      player?.alive &&
      camera;

    if (!active) {
      if (this._cdVisible) {
        el.classList.add('hidden');
        el.classList.remove('entering', 'warn', 'crit');
        this._cdVisible = false;
        this._cdLastWholeSec = -1;
        this._cdPosX = null;
        this._cdPosY = null;
      }
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    _edgeProj.copy(player.position).project(camera);
    const shipX = (_edgeProj.x * 0.5 + 0.5) * w;
    const shipY = (-_edgeProj.y * 0.5 + 0.5) * h;

    // Position gracefully in camera space between top UI and ship
    let topEdge = 78;
    const scoreRect = this.scoreboardCrazy?.getBoundingClientRect();
    if (scoreRect && scoreRect.height > 0) {
      topEdge = Math.max(topEdge, scoreRect.bottom + 14);
    }
    if (this.crazySpecialBar && !this.crazySpecialBar.classList.contains('hidden')) {
      const spRect = this.crazySpecialBar.getBoundingClientRect();
      if (spRect.height > 0) {
        topEdge = Math.max(topEdge, spRect.bottom + 14);
      }
    }

    const shipUpperY = Math.max(topEdge + 92, shipY - 56);
    const minCenterY = topEdge + 40;
    const maxCenterY = Math.max(minCenterY, Math.min(h * 0.45, shipY - 90));
    const targetY = Math.max(minCenterY, Math.min(maxCenterY, (topEdge + shipUpperY) * 0.5));
    const targetX = Math.max(150, Math.min(w - 150, w * 0.5 + (shipX - w * 0.5) * 0.38));

    if (this._cdPosX === null || this._cdPosY === null) {
      this._cdPosX = targetX;
      this._cdPosY = targetY;
    } else {
      this._cdPosX += (targetX - this._cdPosX) * 0.2;
      this._cdPosY += (targetY - this._cdPosY) * 0.2;
    }

    el.style.left = `${this._cdPosX.toFixed(1)}px`;
    el.style.top = `${this._cdPosY.toFixed(1)}px`;

    const timeLeft = Math.max(0, crazyDelivery.missionTimeLeft);
    const timeLimit = Math.max(1, crazyDelivery.missionTimeLimit);
    const ratio = Math.max(0, Math.min(1, timeLeft / timeLimit));

    const wholeSec = Math.floor(timeLeft);
    const tenths = Math.floor((timeLeft - wholeSec) * 10);
    const ceilSec = Math.ceil(timeLeft);

    if (this.crazyCdSec) this.crazyCdSec.textContent = String(wholeSec);
    if (this.crazyCdDec) this.crazyCdDec.textContent = `.${tenths}`;
    if (this.crazyCdBarFill) this.crazyCdBarFill.style.width = `${(ratio * 100).toFixed(1)}%`;

    const m = crazyDelivery.activeMission;
    if (this.crazyCdDest) {
      if (crazyDelivery.phase === 'defending') {
        const islName = CRAZY_ISLANDS[m.pickupIdx]?.name || 'Harbor';
        this.crazyCdDest.textContent = `🛡️ DEFEND ${islName.toUpperCase()}`;
      } else if (crazyDelivery.phase === 'bounty_hunt') {
        this.crazyCdDest.textContent = '🐙 ALPHA KRAKEN';
      } else {
        const delName = CRAZY_ISLANDS[m.deliverIdx]?.name || 'Harbor';
        this.crazyCdDest.textContent = `🏁 ${delName.toUpperCase()}`;
      }
    }
    if (this.crazyCdReward) {
      if (m.isUrgent && !crazyDelivery.missionDamaged) {
        this.crazyCdReward.textContent = `⚡ +$${Math.round(m.urgentBonus || 650)} NO-DMG`;
      } else if (!m.isUrgent && m.onTimeBonus > 0) {
        this.crazyCdReward.textContent = `+$${Math.round(m.onTimeBonus)} BONUS`;
      } else {
        const mult = crazyDelivery.huntMult || 1;
        const base = Math.round(m.baseCash || 0);
        this.crazyCdReward.textContent =
          mult > 1.01 ? `$${Math.round(base * mult)} (${mult.toFixed(1)}×)` : `$${base}`;
      }
    }
    if (this.crazyCdDev) {
      this.crazyCdDev.classList.toggle('hidden', !BASE_SHIP_STATS.godMode);
    }

    const isCrit = !BASE_SHIP_STATS.godMode && (ratio <= 0.2 || timeLeft <= 8);
    const isWarn = !BASE_SHIP_STATS.godMode && !isCrit && ratio <= 0.45;
    el.classList.toggle('warn', isWarn);
    el.classList.toggle('crit', isCrit);

    if (!this._cdVisible) {
      this._cdVisible = true;
      this._cdLastWholeSec = ceilSec;
      el.classList.remove('hidden');
      el.classList.remove('entering');
      void el.offsetWidth;
      el.classList.add('entering');
    } else if (ceilSec !== this._cdLastWholeSec) {
      this._cdLastWholeSec = ceilSec;
      if (this.crazyCdSec && !BASE_SHIP_STATS.godMode) {
        this.crazyCdSec.classList.remove('tick');
        void this.crazyCdSec.offsetWidth;
        this.crazyCdSec.classList.add('tick');
      }
    }
  }

  updateRoulette(roul, dt = 0.016) {
    if (!this.gemRoulette) return;
    const showRoul = Boolean(roul && roul.active && roul.slices && roul.slices.length > 0);
    this.gemRoulette.classList.toggle('hidden', !showRoul);
    if (!showRoul) {
      if (this._confettiParticles.length > 0) this._confettiParticles.length = 0;
      this._pointerAngle = 0;
      this._pointerVel = 0;
      return;
    }

    const stage = roul.stage || (roul.won ? 'won' : 'spinning');
    const tier = roul.tier || 1;
    this.gemRoulette.classList.toggle('stage-celebrate', stage === 'celebrate');
    this.gemRoulette.classList.toggle('stage-ready', stage === 'ready');
    this.gemRoulette.classList.toggle('stage-spinning', stage === 'spinning');
    this.gemRoulette.classList.toggle('won', stage === 'won');
    this.gemRoulette.classList.toggle('busted', stage === 'won' && Boolean(roul.isBust));
    this.gemRoulette.classList.toggle('tier-2', tier === 2);
    this.gemRoulette.classList.toggle('tier-3', tier >= 3);
    this.gemRoulette.classList.toggle('gamble-mode', Boolean(roul.isGambleSpin));

    // Confetti celebrates FIRST before the wheel card pops in!
    this.gemCelebrateBanner?.classList.toggle('hidden', stage !== 'celebrate');
    this.gemWheelCard?.classList.toggle('hidden', stage === 'celebrate');

    if (this.gemTierBadge) {
      if (roul.isGambleSpin) {
        const failPct = Math.round(Math.max(0, Math.min(0.95, Number(BASE_SHIP_STATS.gambleFailChance ?? 0.5))) * 100);
        const winPct = Math.max(0, 100 - failPct);
        this.gemTierBadge.textContent = `🎲 DOUBLE OR BUST · ${winPct}% / ${failPct}%`;
      } else if (tier >= 3) {
        this.gemTierBadge.textContent = '💠 TIER III · MYTHIC DIAMOND (2.0×)';
      } else if (tier === 2) {
        this.gemTierBadge.textContent = '👑 TIER II · ROYAL GOLD (1.5×)';
      } else {
        this.gemTierBadge.textContent = '⚓ TIER I · BRASS WHEEL (1.0×)';
      }
    }
    if (this.gemRouletteHead) {
      const headTxt = roul.isGambleSpin ? 'RISK 2× GAMBLE' : 'TREASURE WHEEL';
      this.gemRouletteHead.textContent = headTxt;
      if (this.gemRouletteHeadStroke) this.gemRouletteHeadStroke.textContent = headTxt;
    }
    if (this.gemRouletteSub) {
      if (stage === 'ready') {
        this.gemRouletteSub.textContent = roul.charging
          ? '✦ RELEASE TO LAUNCH! ✦'
          : '✦ HOLD OR FLICK WHEEL! ✦';
      } else if (stage === 'spinning') {
        this.gemRouletteSub.textContent = roul.isGambleSpin ? '✦ HOLD YOUR BREATH... ✦' : '✦ GOOD LUCK, CAPTAIN... ✦';
      } else if (stage === 'won') {
        if (roul.gambleOutcome === 'double') this.gemRouletteSub.textContent = '✦ DOUBLED! MASSIVE JACKPOT! ✦';
        else if (roul.gambleOutcome === 'bust') this.gemRouletteSub.textContent = '✦ BUST! LOST IT ALL! ✦';
        else if (roul.isBust) this.gemRouletteSub.textContent = '✦ BUST! BETTER LUCK NEXT TIME! ✦';
        else this.gemRouletteSub.textContent = '✦ COLLECT OR RISK 2×? ✦';
      }
    }
    if (this.gemPowerBar) {
      const showPwr = stage === 'ready' && Boolean(roul.charging);
      this.gemPowerBar.classList.toggle('hidden', !showPwr);
      if (showPwr) {
        const pPct = Math.round((roul.chargePower || 0) * 100);
        if (this.gemPowerFill) this.gemPowerFill.style.width = `${pPct}%`;
        if (this.gemPowerVal) this.gemPowerVal.textContent = `${pPct}%`;
      }
    }
    if (this.gemHubText) {
      if (stage === 'ready') {
        this.gemHubText.textContent = roul.charging ? `${Math.round((roul.chargePower || 0) * 100)}%` : 'SPIN';
      }
    }
    if (stage === 'ready') {
      if (this.gemRouletteIcon) this.gemRouletteIcon.textContent = tier >= 3 ? '💠' : tier === 2 ? '👑' : '⚡';
      if (this.gemRouletteLabel) {
        this.gemRouletteLabel.textContent = roul.charging ? 'CHARGING PULL POWER...' : 'HOLD OR FLICK WHEEL!';
      }
    } else if (roul.currentSlice) {
      if (this.gemRouletteIcon) this.gemRouletteIcon.textContent = roul.currentSlice.icon;
      if (this.gemRouletteLabel) this.gemRouletteLabel.textContent = roul.currentSlice.label;
    }
    if (this.gemRouletteActions) {
      this.gemRouletteActions.classList.toggle('hidden', stage !== 'won');
    }
    if (this.gemCollectText) {
      this.gemCollectText.textContent =
        roul.gambleOutcome === 'double'
          ? 'COLLECT 2×!'
          : roul.gambleOutcome === 'bust'
            ? 'BACK TO SEA'
            : roul.isBust
              ? 'CONTINUE'
              : 'COLLECT';
    }
    if (this.gemGambleBtn) {
      this.gemGambleBtn.classList.toggle('hidden', stage !== 'won' || Boolean(roul.gambled) || Boolean(roul.isBust));
    }
    if (this.gemRouletteHint) {
      if (stage === 'ready') {
        this.gemRouletteHint.innerHTML = '<kbd>SPACE</kbd> HOLD TO CHARGE · OR FLICK WHEEL';
        this.gemRouletteHint.classList.remove('hidden');
      } else if (stage === 'won') {
        this.gemRouletteHint.innerHTML =
          roul.gambled || roul.isBust
            ? '<kbd>SPACE</kbd> TO CONTINUE'
            : '<kbd>SPACE</kbd> TO COLLECT &nbsp;•&nbsp; <kbd>G</kbd> TO RISK 2×';
        this.gemRouletteHint.classList.remove('hidden');
      } else {
        this.gemRouletteHint.classList.add('hidden');
      }
    }

    // Trigger multi-cannon confetti burst FIRST on meter full, and a 2nd golden climax burst on win!
    if ((roul.triggerSeq || 0) !== this._lastRouletteTriggerSeq) {
      this._lastRouletteTriggerSeq = roul.triggerSeq || 0;
      this._lastRouletteTickStep = -1;
      this._spawnRouletteConfetti(140, 0.48, 'celebrate');
    }
    if ((roul.winSeq || 0) !== this._lastRouletteWinSeq) {
      this._lastRouletteWinSeq = roul.winSeq || 0;
      this._spawnRouletteConfetti(190, 0.42, 'jackpot');
    }

    // Mechanical spring-return brass clapper physics on every peg kick
    if (stage === 'spinning' && roul.lastTickStep !== this._lastRouletteTickStep) {
      this._lastRouletteTickStep = roul.lastTickStep;
      const spd = Math.min(18, Math.abs(roul.angularVel || 0));
      // Kick harder & slower during the dramatic final peg crawl!
      this._pointerAngle = -(16 + Math.min(14, spd * 0.9 + (spd < 3.5 ? 10 : 0)));
      this._pointerVel = 40;
    }
    const stepDt = Math.min(0.05, dt);
    const springK = 260;
    const damp = 14;
    this._pointerVel += (-springK * this._pointerAngle - damp * this._pointerVel) * stepDt;
    this._pointerAngle += this._pointerVel * stepDt;
    if (Math.abs(this._pointerAngle) < 0.08 && Math.abs(this._pointerVel) < 0.5) {
      this._pointerAngle = 0;
      this._pointerVel = 0;
    }
    if (this.gemWheelPointer) {
      this.gemWheelPointer.style.transform = `rotate(${this._pointerAngle.toFixed(2)}deg)`;
    }

    if (stage !== 'celebrate') {
      this._drawRouletteWheel(roul);
    }
    this._updateRouletteConfetti(dt);
  }

  _drawRouletteWheel(roul) {
    const canvas = this.gemWheelCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width; // 880px Retina 2x backing store (spacious room for 8 turned helm handles!)
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rimOuterR = Math.min(w, h) * 0.386; // ~340px
    const rimInnerR = rimOuterR - 34;         // ~306px (thick carved wooden ship-helm rim)
    const wheelR = rimInnerR - 10;            // ~296px (inner brass trim + wedge disc)
    const handleTipR = Math.min(w, h) * 0.478;// ~420px (8 turned wooden helm handles!)
    const slices = roul.slices || [];
    const n = slices.length;
    if (n === 0) return;
    const arc = (Math.PI * 2) / n;
    const stage = roul.stage || (roul.won ? 'won' : 'spinning');
    const now = performance.now() * 0.001;
    const tier = roul.tier || 1;
    const angle = roul.angle || 0;

    // Vibrant Nintendo Storybook color-blocked wedge palette (warm top-lit matte-glossy tones)
    const palettes = [
      ['#ff9061', '#eb5c32'], // Coral Tangerine
      ['#ffe580', '#f0b835'], // Honey Gold
      ['#bc7bf5', '#823ec7'], // Royal Amethyst
      ['#f75e8c', '#c92659'], // Berry Magenta
      ['#4cd1de', '#1e8fa3'], // Lagoon Teal
      ['#5b9cf5', '#2a5ec4'], // Ocean Cobalt
    ];

    ctx.clearRect(0, 0, w, h);

    // 1. 8 Turned Wooden Ship's Helm Handles (rotating WITH the wheel!)
    const handleCount = 8;
    for (let i = 0; i < handleCount; i++) {
      const ha = angle + (i / handleCount) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ha);
      const x0 = rimOuterR - 10;
      const x1 = handleTipR;
      const len = x1 - x0;

      // Turned wooden handle silhouette (collar -> narrow neck -> plump bulbous grip -> finial tip)
      const hGrad = ctx.createLinearGradient(x0, -24, x0, 24);
      if (roul.isGambleSpin) {
        hGrad.addColorStop(0, '#c8505a');
        hGrad.addColorStop(0.35, '#8c2230');
        hGrad.addColorStop(1, '#420a14');
      } else if (tier >= 3) {
        hGrad.addColorStop(0, '#8cc4e8');
        hGrad.addColorStop(0.35, '#3b6a9c');
        hGrad.addColorStop(1, '#1a3254');
      } else {
        hGrad.addColorStop(0, '#e3a562');
        hGrad.addColorStop(0.35, '#ae6931');
        hGrad.addColorStop(0.75, '#7c441b');
        hGrad.addColorStop(1, '#4a250a');
      }

      ctx.beginPath();
      ctx.moveTo(x0, -16);
      ctx.quadraticCurveTo(x0 + len * 0.24, -10, x0 + len * 0.42, -13);
      ctx.bezierCurveTo(x0 + len * 0.68, -22, x1 + 4, -16, x1, 0);
      ctx.bezierCurveTo(x1 + 4, 16, x0 + len * 0.68, 22, x0 + len * 0.42, 13);
      ctx.quadraticCurveTo(x0 + len * 0.24, 10, x0, 16);
      ctx.closePath();
      ctx.fillStyle = hGrad;
      ctx.fill();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#331706';
      ctx.stroke();

      // Glossy top-edge wood highlight streak
      ctx.beginPath();
      ctx.moveTo(x0 + len * 0.22, -7);
      ctx.quadraticCurveTo(x0 + len * 0.62, -13, x1 - 12, -5);
      ctx.strokeStyle = 'rgba(255, 244, 214, 0.48)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Brass ferrule collar ring where handle meets the wheel rim
      const colGrad = ctx.createLinearGradient(x0, -17, x0, 17);
      colGrad.addColorStop(0, tier >= 3 ? '#e0f9ff' : '#fff0a6');
      colGrad.addColorStop(0.5, tier >= 3 ? '#56c2e6' : '#d69122');
      colGrad.addColorStop(1, tier >= 3 ? '#1e4e73' : '#78410c');
      ctx.beginPath();
      ctx.roundRect(x0 + 4, -15, 13, 30, 5);
      ctx.fillStyle = colGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#331706';
      ctx.stroke();

      ctx.restore();
    }

    // 2. Chunky Carved Wooden Outer Helm Rim
    ctx.beginPath();
    ctx.arc(cx, cy, rimOuterR, 0, Math.PI * 2);
    const woodGrad = ctx.createRadialGradient(cx - 80, cy - 110, rimInnerR * 0.8, cx, cy, rimOuterR + 14);
    if (roul.isGambleSpin) {
      woodGrad.addColorStop(0, '#c44554');
      woodGrad.addColorStop(0.6, '#871d2c');
      woodGrad.addColorStop(1, '#450914');
    } else if (tier >= 3) {
      woodGrad.addColorStop(0, '#72b6de');
      woodGrad.addColorStop(0.55, '#2f5c8f');
      woodGrad.addColorStop(1, '#162d52');
    } else if (tier === 2) {
      woodGrad.addColorStop(0, '#eab05c');
      woodGrad.addColorStop(0.58, '#b56e22');
      woodGrad.addColorStop(1, '#69370b');
    } else {
      woodGrad.addColorStop(0, '#d99652');
      woodGrad.addColorStop(0.62, '#a3612b');
      woodGrad.addColorStop(1, '#633412');
    }
    ctx.fillStyle = woodGrad;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#331706';
    ctx.stroke();

    // Subtle carved concentric wood-plank groove on the outer rim
    ctx.beginPath();
    ctx.arc(cx, cy, rimOuterR - 8, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 232, 186, 0.34)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 3. Inner Bevelled Brass Ring Framing the Wedges
    ctx.beginPath();
    ctx.arc(cx, cy, rimInnerR, 0, Math.PI * 2);
    const brassRingGrad = ctx.createLinearGradient(cx - rimInnerR, cy - rimInnerR, cx + rimInnerR, cy + rimInnerR);
    if (tier >= 3 && !roul.isGambleSpin) {
      brassRingGrad.addColorStop(0, '#ecfeff');
      brassRingGrad.addColorStop(0.5, '#67e8f9');
      brassRingGrad.addColorStop(1, '#2563eb');
    } else {
      brassRingGrad.addColorStop(0, '#fff4b3');
      brassRingGrad.addColorStop(0.45, '#e8a82e');
      brassRingGrad.addColorStop(1, '#8c4e0e');
    }
    ctx.fillStyle = brassRingGrad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#381907';
    ctx.stroke();

    // 4. Vibrant Hand-Painted Storybook Proportional Wedges + Custom Vector Art Icons + Bold Labels
    for (let i = 0; i < n; i++) {
      const s = slices[i];
      const sStart = Number.isFinite(s.startRad) ? s.startRad : i * arc;
      const sEnd = Number.isFinite(s.endRad) ? s.endRad : (i + 1) * arc;
      const arcSpan = Math.max(0.02, sEnd - sStart);
      const a0 = angle + sStart;
      const a1 = angle + sEnd;
      const mid = (a0 + a1) * 0.5;
      const isWinner = stage === 'won' && i === roul.winnerIdx;
      const isBustSlice = Boolean(s.isBust || s.gamble === 'bust' || s.gamble === 'half');
      const [cLight, cDark] = palettes[(s.colorIdx ?? i) % palettes.length];

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, wheelR, a0, a1);
      ctx.closePath();

      const wGrad = ctx.createRadialGradient(cx, cy, 42, cx, cy, wheelR);
      if (isWinner && !isBustSlice) {
        wGrad.addColorStop(0, '#fffdf0');
        wGrad.addColorStop(0.55, '#ffe066');
        wGrad.addColorStop(1, '#e69b19');
      } else if (s.gamble === 'double') {
        wGrad.addColorStop(0, '#6ee7b7');
        wGrad.addColorStop(0.65, '#16a34a');
        wGrad.addColorStop(1, '#14532d');
      } else if (isBustSlice) {
        if (roul.isGambleSpin) {
          wGrad.addColorStop(0, isWinner ? '#ef4444' : '#b91c1c');
          wGrad.addColorStop(0.68, '#7f1d1d');
          wGrad.addColorStop(1, '#3b0712');
        } else {
          wGrad.addColorStop(0, isWinner ? '#64748b' : '#4b5563');
          wGrad.addColorStop(0.68, '#2b3240');
          wGrad.addColorStop(1, '#151a24');
        }
      } else if (s.isRare) {
        wGrad.addColorStop(0, '#ffffff');
        wGrad.addColorStop(0.42, tier >= 3 ? '#67e8f9' : '#ffe45e');
        wGrad.addColorStop(0.85, tier >= 3 ? '#7c3aed' : '#d97706');
        wGrad.addColorStop(1, tier >= 3 ? '#1e1b4b' : '#78350f');
      } else {
        wGrad.addColorStop(0, cLight);
        wGrad.addColorStop(0.82, cDark);
        wGrad.addColorStop(1, cDark);
      }
      ctx.fillStyle = wGrad;
      ctx.fill();

      // Subtle inner-edge bevel highlight + diagonal hazard stripes on 꽝 bust wedges
      ctx.clip();
      if (isBustSlice) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(mid);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.lineWidth = 10;
        for (let k = -wheelR; k < wheelR; k += 26) {
          ctx.beginPath();
          ctx.moveTo(k, -wheelR);
          ctx.lineTo(k + wheelR * 0.65, wheelR);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, wheelR - 3, a0, a1);
      ctx.strokeStyle = isBustSlice ? 'rgba(248, 113, 113, 0.25)' : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 6;
      ctx.stroke();
      if ((isWinner && !isBustSlice) || s.isRare) {
        const shimmer = isWinner ? 0.22 + 0.18 * Math.sin(now * 8) : 0.14 + 0.12 * Math.sin(now * 4.5);
        ctx.fillStyle = `rgba(255, 255, 255, ${shimmer.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();

      // Crisp dark-ink + warm-gold wedge divider spoke (slimmer when 10-12 wedges for razor legibility)
      const spokeOuterW = n >= 10 ? 4.6 : 6.5;
      const spokeInnerW = n >= 10 ? 1.9 : 2.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * wheelR, cy + Math.sin(a0) * wheelR);
      ctx.strokeStyle = '#3b1c07';
      ctx.lineWidth = spokeOuterW;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * wheelR, cy + Math.sin(a0) * wheelR);
      ctx.strokeStyle = isWinner && !isBustSlice ? '#fffbeb' : '#f4c762';
      ctx.lineWidth = spokeInnerW;
      ctx.stroke();

      // Scale icon & label gracefully for narrow or wide variable-arc wedges (e.g. 6..12 mixed bars!)
      const fitScale = Math.max(0.50, Math.min(1.12, arcSpan / 0.82));

      // Draw custom hand-crafted Nintendo vector badge + crisp tangential cartoon label
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid + Math.PI * 0.5); // Orient wedge so outward = UP (-Y) for natural upright icons & labels!

      // Custom Inked Vector Icon in outer half of wedge
      if (arcSpan >= 0.21) {
        ctx.save();
        ctx.translate(0, -(wheelR * 0.745));
        const iconSc = 1.18 * Math.min(1.04, fitScale);
        ctx.scale(iconSc, iconSc);
        this._drawWheelSliceIcon(ctx, s);
        ctx.restore();
      }

      // Bold Cartoon-Outlined Label tucked neatly inward from icon
      if (arcSpan >= 0.17) {
        const rawLbl = isBustSlice ? 'BUST!' : String(s.label || '').replace(/^\+/, '').trim();
        const lines = this._wrapWheelLabel(rawLbl);
        const maxLineLen = Math.max(...lines.map((l) => l.length));
        const baseFont = isBustSlice ? 24 : maxLineLen >= 10 ? 20 : 23;
        const fontSize = Math.max(12, Math.round(baseFont * Math.min(1.06, fitScale)));
        ctx.font = `700 ${fontSize}px "Fredoka", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const baseTextY = arcSpan < 0.21 ? -(wheelR * 0.62) : -(wheelR * 0.465);
        const lineStep = fontSize + 2;
        const startY = baseTextY - ((lines.length - 1) * lineStep) * 0.5;
        for (let li = 0; li < lines.length; li++) {
          const ly = startY + li * lineStep;
          ctx.lineWidth = Math.max(3.6, fontSize * 0.27);
          ctx.strokeStyle = isBustSlice ? '#1f070a' : '#3b1c07';
          ctx.strokeText(lines[li], 0, ly);
          ctx.fillStyle = isBustSlice ? '#fca5a5' : isWinner ? '#fffdf5' : '#ffffff';
          ctx.fillText(lines[li], 0, ly);
        }
      }
      ctx.restore();
    }

    // Crisp outer border of wedge disc
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
    ctx.strokeStyle = '#3b1c07';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // 5. 12 Domed Brass Rivet Studs Spaced Around the Carved Wooden Rim
    const studCount = 12;
    const studR = (rimOuterR + rimInnerR) * 0.5;
    const chaseSpeed = stage === 'spinning' ? 14 : stage === 'won' ? 9 : 3.5;
    for (let i = 0; i < studCount; i++) {
      const sa = angle + (i / studCount) * Math.PI * 2;
      const sx = cx + Math.cos(sa) * studR;
      const sy = cy + Math.sin(sa) * studR;
      const gleam = stage === 'won' && (i + Math.floor(now * chaseSpeed)) % 2 === 0;

      if (gleam) {
        const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, 18);
        g.addColorStop(0, 'rgba(255, 248, 196, 0.92)');
        g.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      const sGrad = ctx.createRadialGradient(sx - 3, sy - 3, 1.5, sx, sy, 9.5);
      sGrad.addColorStop(0, '#fff9d6');
      sGrad.addColorStop(0.5, tier >= 3 && !roul.isGambleSpin ? '#7ceeff' : '#eab338');
      sGrad.addColorStop(1, tier >= 3 && !roul.isGambleSpin ? '#1d4ed8' : '#7a420c');
      ctx.beginPath();
      ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = sGrad;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#381907';
      ctx.stroke();
    }

    // 6. Ornate Miniature 8-Spoke Brass Ship's Wheel Hub + Faceted Center Jewel!
    this._drawWheelBrassHub(ctx, cx, cy, angle, tier, Boolean(roul.isGambleSpin), now);
  }

  _wrapWheelLabel(label) {
    if (label.length <= 10) return [label];
    const parts = label.split(/\s+/);
    if (parts.length <= 1) return [label.slice(0, 12)];
    let bestSplit = 1;
    let bestDiff = Infinity;
    for (let i = 1; i < parts.length; i++) {
      const a = parts.slice(0, i).join(' ');
      const b = parts.slice(i).join(' ');
      const diff = Math.abs(a.length - b.length);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestSplit = i;
      }
    }
    return [parts.slice(0, bestSplit).join(' '), parts.slice(bestSplit).join(' ')];
  }

  _drawWheelBrassHub(ctx, cx, cy, angle, tier, isGamble, now) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Recessed navy backdrop behind miniature spokes so brass filigree pops!
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fillStyle = isGamble ? '#3b0a17' : '#14334d';
    ctx.fill();

    // 8 Miniature Turned Brass Spokes + Outer Nubs
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i / 8) * Math.PI * 2);
      const spGrad = ctx.createLinearGradient(0, -8, 0, 8);
      spGrad.addColorStop(0, tier >= 3 && !isGamble ? '#e0fbff' : '#fff3b0');
      spGrad.addColorStop(0.5, tier >= 3 && !isGamble ? '#60c8f0' : '#df9a26');
      spGrad.addColorStop(1, tier >= 3 && !isGamble ? '#1e4e7a' : '#7a400a');

      ctx.beginPath();
      ctx.roundRect(22, -5.5, 72, 11, 5);
      ctx.fillStyle = spGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#381907';
      ctx.stroke();

      // Miniature outer peg finial bulb
      ctx.beginPath();
      ctx.arc(96, 0, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = spGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#381907';
      ctx.stroke();
      ctx.restore();
    }

    // Miniature Brass Ring Connecting Spokes
    ctx.beginPath();
    ctx.arc(0, 0, 68, 0, Math.PI * 2);
    ctx.lineWidth = 15;
    ctx.strokeStyle = '#381907';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 68, 0, Math.PI * 2);
    ctx.lineWidth = 9.5;
    ctx.strokeStyle = tier >= 3 && !isGamble ? '#7ceeff' : '#f2bd46';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 71, 0, Math.PI * 2);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = 'rgba(255, 250, 214, 0.72)';
    ctx.stroke();

    // Center Brass Bezel Collar
    const bezelG = ctx.createRadialGradient(-8, -10, 4, 0, 0, 38);
    bezelG.addColorStop(0, '#fff7cc');
    bezelG.addColorStop(0.55, tier >= 3 && !isGamble ? '#67e8f9' : '#e6a127');
    bezelG.addColorStop(1, '#753d09');
    ctx.beginPath();
    ctx.arc(0, 0, 36, 0, Math.PI * 2);
    ctx.fillStyle = bezelG;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#381907';
    ctx.stroke();

    // Sparkling Faceted Octagonal Center Jewel (Sapphire Tier 1, Ruby Tier 2/Gamble, Diamond Tier 3)
    const gemR = 25;
    const drawOct = (r) => {
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    const gGrad = ctx.createRadialGradient(-7, -8, 2, 0, 0, gemR);
    if (isGamble || tier === 2) {
      gGrad.addColorStop(0, '#ffe4ec');
      gGrad.addColorStop(0.35, '#fb3b6a');
      gGrad.addColorStop(1, '#7f0e2c');
    } else if (tier >= 3) {
      gGrad.addColorStop(0, '#ffffff');
      gGrad.addColorStop(0.45, '#7ceeff');
      gGrad.addColorStop(1, '#4f46e5');
    } else {
      gGrad.addColorStop(0, '#dcf8ff');
      gGrad.addColorStop(0.38, '#38bdf8');
      gGrad.addColorStop(0.85, '#1d4ed8');
      gGrad.addColorStop(1, '#102a6b');
    }
    drawOct(gemR);
    ctx.fillStyle = gGrad;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = '#1e293b';
    ctx.stroke();

    // Inner bright table facet + animated glint
    drawOct(gemR * 0.56);
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.36 + 0.14 * Math.sin(now * 4)).toFixed(2)})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-7, -7, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.fill();

    ctx.restore();
  }

  _drawWheelSliceIcon(ctx, s) {
    const id = s?.id || '';
    const ink = '#331706';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (s?.gamble === 'double') {
      // Blazing Flame + Bold 2x
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.bezierCurveTo(22, -16, 28, 8, 16, 26);
      ctx.quadraticCurveTo(0, 34, -16, 26);
      ctx.bezierCurveTo(-28, 8, -22, -16, 0, -34);
      const fg = ctx.createLinearGradient(0, -34, 0, 30);
      fg.addColorStop(0, '#fff7b2');
      fg.addColorStop(0.45, '#fb923c');
      fg.addColorStop(1, '#dc2626');
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.font = '700 24px "Fredoka", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = ink;
      ctx.strokeText('2×', 0, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('2×', 0, 6);
      return;
    }

    if (s?.isBust || s?.gamble === 'bust' || s?.gamble === 'half') {
      // Stylized Cartoon Pirate Skull + Crossbones ("꽝" Bust!)
      ctx.strokeStyle = '#f8f4e8';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-22, -16);
      ctx.lineTo(22, 18);
      ctx.moveTo(22, -16);
      ctx.lineTo(-22, 18);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -6, 20, Math.PI * 0.85, Math.PI * 2.15);
      ctx.lineTo(13, 16);
      ctx.quadraticCurveTo(0, 24, -13, 16);
      ctx.closePath();
      ctx.fillStyle = '#f8f4e8';
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // X eyes & teeth
      ctx.strokeStyle = '#b91c1c';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-11, -9); ctx.lineTo(-4, -2);
      ctx.moveTo(-4, -9); ctx.lineTo(-11, -2);
      ctx.moveTo(4, -9); ctx.lineTo(11, -2);
      ctx.moveTo(11, -9); ctx.lineTo(4, -2);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.moveTo(-5, 12); ctx.lineTo(-5, 19);
      ctx.moveTo(0, 13); ctx.lineTo(0, 20);
      ctx.moveTo(5, 12); ctx.lineTo(5, 19);
      ctx.lineWidth = 2.6;
      ctx.stroke();
      return;
    }

    if (s?.isRare) {
      // Royal Crown / Mythic Diamond Burst
      ctx.beginPath();
      ctx.moveTo(-26, 18);
      ctx.lineTo(-30, -12);
      ctx.lineTo(-12, 2);
      ctx.lineTo(0, -24);
      ctx.lineTo(12, 2);
      ctx.lineTo(30, -12);
      ctx.lineTo(26, 18);
      ctx.closePath();
      const cg = ctx.createLinearGradient(0, -24, 0, 20);
      cg.addColorStop(0, '#fff9c4');
      cg.addColorStop(0.55, '#fbbf24');
      cg.addColorStop(1, '#c27803');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.fillStyle = id === 'mythicJackpot' ? '#38f8ff' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, 6, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.stroke();
      return;
    }

    if (id === 'godMode' || s?.godMode) {
      // Gleaming Golden Invincibility Shield + 5-Point Star
      ctx.beginPath();
      ctx.moveTo(0, -30);
      ctx.lineTo(24, -18);
      ctx.quadraticCurveTo(25, 10, 0, 28);
      ctx.quadraticCurveTo(-25, 10, -24, -18);
      ctx.closePath();
      const sg = ctx.createLinearGradient(0, -30, 0, 28);
      sg.addColorStop(0, '#fffbeb');
      sg.addColorStop(0.45, '#facc15');
      sg.addColorStop(1, '#d97706');
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = ink;
      ctx.stroke();

      // Inner 5-point star
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? 13 : 5.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad + 1;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#92400e';
      ctx.stroke();
      return;
    }

    if (id === 'fixCargo' || s?.fixCargo) {
      // Golden Wooden Crate + Glowing Green Repair Plus Badge
      const bg = ctx.createLinearGradient(-22, -20, 22, 22);
      bg.addColorStop(0, '#fde68a');
      bg.addColorStop(0.55, '#d99b43');
      bg.addColorStop(1, '#92400e');
      ctx.beginPath();
      ctx.roundRect(-22, -18, 44, 38, 6);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Gold horizontal strap
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-20, -4, 40, 8);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.strokeRect(-20, -4, 40, 8);
      // Bright emerald repair badge in corner
      ctx.beginPath();
      ctx.arc(16, -14, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(16, -21);
      ctx.lineTo(16, -7);
      ctx.moveTo(9, -14);
      ctx.lineTo(23, -14);
      ctx.stroke();
      return;
    }

    if (id === 'magnet' || s?.magnet) {
      // Classic Red/Silver Horseshoe U-Magnet + Electric Cyan Arcs
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 4, 21, 0, Math.PI, false);
      ctx.lineTo(-21, -20);
      ctx.lineTo(-9, -20);
      ctx.lineTo(-9, 4);
      ctx.arc(0, 4, 9, Math.PI, 0, true);
      ctx.lineTo(9, -20);
      ctx.lineTo(21, -20);
      ctx.closePath();
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Silver pole tips
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-21, -20, 12, 10);
      ctx.fillRect(9, -20, 12, 10);
      ctx.strokeRect(-21, -20, 12, 10);
      ctx.strokeRect(9, -20, 12, 10);
      // Cyan magnetic field sparks
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -24, 11, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (id === 'perfectUp' || s?.perfectUp) {
      // Radiant Sparkling Star + "+1" Badge
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? 27 : 12;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const pg = ctx.createRadialGradient(0, -4, 2, 0, 0, 28);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.5, '#38bdf8');
      pg.addColorStop(1, '#2563eb');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.font = '700 20px "Fredoka", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = ink;
      ctx.strokeText('+1', 0, 2);
      ctx.fillStyle = '#fef08a';
      ctx.fillText('+1', 0, 2);
      return;
    }

    if (id === 'tailwind' || s?.tailwind) {
      // Sweeping Cyan/White Gale Gust Ribbons
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(-26, -12);
      ctx.quadraticCurveTo(6, -18, 18, -10);
      ctx.arc(18, -17, 7, Math.PI * 0.5, -Math.PI * 0.65, true);
      ctx.moveTo(-30, 2);
      ctx.quadraticCurveTo(2, -2, 24, 2);
      ctx.moveTo(-22, 16);
      ctx.quadraticCurveTo(4, 18, 14, 12);
      ctx.arc(14, 18, 6, -Math.PI * 0.5, Math.PI * 0.65, false);
      ctx.stroke();

      ctx.strokeStyle = '#a5f3fc';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      return;
    }

    if (id === 'freezeClock' || s?.freezeClock) {
      // Icy Crystal Snowflake
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8.5;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * 24, -Math.sin(a) * 24);
        ctx.lineTo(Math.cos(a) * 24, Math.sin(a) * 24);
        ctx.stroke();
      }
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 4.2;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * 24, -Math.sin(a) * 24);
        ctx.lineTo(Math.cos(a) * 24, Math.sin(a) * 24);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = '#0284c7';
      ctx.stroke();
      return;
    }

    if (id === 'waveBomb' || s?.waveBomb) {
      // Curling Ocean Wave + Cartoon Cannon Bomb (matches reference!)
      ctx.beginPath();
      ctx.moveTo(-30, 18);
      ctx.bezierCurveTo(-34, -18, -8, -32, 12, -20);
      ctx.bezierCurveTo(-2, -16, -6, -4, 4, 2);
      ctx.bezierCurveTo(-4, 10, 4, 22, -30, 18);
      ctx.closePath();
      const wg = ctx.createLinearGradient(-30, -28, 6, 20);
      wg.addColorStop(0, '#aef2ff');
      wg.addColorStop(0.5, '#29b6e6');
      wg.addColorStop(1, '#106299');
      ctx.fillStyle = wg;
      ctx.fill();
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = ink;
      ctx.stroke();

      // Cannon bomb
      ctx.beginPath();
      ctx.arc(12, 6, 16, 0, Math.PI * 2);
      const bg = ctx.createRadialGradient(6, 0, 2, 12, 6, 16);
      bg.addColorStop(0, '#64748b');
      bg.addColorStop(0.5, '#2b3440');
      bg.addColorStop(1, '#0f172a');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.stroke();
      // Fuse + orange-yellow spark
      ctx.beginPath();
      ctx.moveTo(16, -9);
      ctx.quadraticCurveTo(22, -20, 18, -26);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#d97706';
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(18, -26, 6, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (id === 'boostCash' || id === 'boostPts' || s?.boost) {
      // Stylized Jet-Cannon Rocket Booster with flame & puff (matches reference!)
      ctx.save();
      ctx.rotate(-0.55);
      // Flame jet at rear
      ctx.beginPath();
      ctx.moveTo(-22, -7);
      ctx.lineTo(-38, 0);
      ctx.lineTo(-22, 7);
      ctx.closePath();
      ctx.fillStyle = '#fb923c';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Cannon barrel
      const tg = ctx.createLinearGradient(0, -12, 0, 12);
      tg.addColorStop(0, '#e2e8f0');
      tg.addColorStop(0.5, '#94a3b8');
      tg.addColorStop(1, '#475569');
      ctx.beginPath();
      ctx.roundRect(-22, -11, 36, 22, 6);
      ctx.fillStyle = tg;
      ctx.fill();
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Cartoon smoke cloud ahead of muzzle
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(20, -4, 9, 0, Math.PI * 2);
      ctx.arc(27, 2, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (id === 'repairCash' || id === 'repairPts' || s?.repair) {
      // Crossed Metallic Wrench & Golden Sword (matches reference!)
      ctx.save();
      // Golden sword diagonal
      ctx.rotate(-0.75);
      ctx.beginPath();
      ctx.roundRect(-5, -28, 10, 42, 3);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-13, 10, 26, 7, 3);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-4, 17, 8, 12, 3);
      ctx.fillStyle = '#92400e';
      ctx.fill();
      ctx.stroke();

      // Wrench crossing perpendicular
      ctx.rotate(1.5);
      ctx.beginPath();
      ctx.roundRect(-6, -24, 12, 48, 5);
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -23, 12, 0.35 * Math.PI, 2.15 * Math.PI);
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (id === 'upgrade' || s?.upgrade) {
      // Metallic Gear + Golden Star Center (matches reference!)
      ctx.beginPath();
      const teeth = 8;
      for (let t = 0; t < teeth * 2; t++) {
        const a = (t / (teeth * 2)) * Math.PI * 2;
        const r = t % 2 === 0 ? 25 : 18;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (t === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Center golden star
      this._drawStarPath(ctx, 0, 0, 5, 13, 6);
      ctx.fillStyle = '#fde047';
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      return;
    }

    if (id === 'ptsMega' || id === 'cashMega') {
      if (id === 'cashMega') {
        // Overflowing Gold Doubloons Stack + Sparkle!
        for (let k = 0; k < 3; k++) {
          const cx0 = (k - 1) * 14;
          const cy0 = k === 1 ? -6 : 6;
          ctx.beginPath();
          ctx.arc(cx0, cy0, 16, 0, Math.PI * 2);
          const cg = ctx.createRadialGradient(cx0 - 4, cy0 - 5, 2, cx0, cy0, 16);
          cg.addColorStop(0, '#fff9c4');
          cg.addColorStop(0.55, '#fbbf24');
          cg.addColorStop(1, '#b45309');
          ctx.fillStyle = cg;
          ctx.fill();
          ctx.lineWidth = 3.4;
          ctx.strokeStyle = ink;
          ctx.stroke();
        }
        ctx.font = '700 22px "Fredoka", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#5c2804';
        ctx.fillText('$', 0, -5);
        return;
      }
      // Brilliant Faceted Cyan Diamond (matches reference!)
      ctx.beginPath();
      ctx.moveTo(-26, -6);
      ctx.lineTo(-14, -22);
      ctx.lineTo(14, -22);
      ctx.lineTo(26, -6);
      ctx.lineTo(0, 26);
      ctx.closePath();
      const dg = ctx.createLinearGradient(-22, -22, 22, 26);
      dg.addColorStop(0, '#e0faff');
      dg.addColorStop(0.45, '#38bdf8');
      dg.addColorStop(1, '#1d4ed8');
      ctx.fillStyle = dg;
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-25, -6);
      ctx.lineTo(25, -6);
      ctx.moveTo(-12, -22);
      ctx.lineTo(-8, -6);
      ctx.lineTo(0, 25);
      ctx.moveTo(12, -22);
      ctx.lineTo(8, -6);
      ctx.lineTo(0, 25);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.stroke();
      return;
    }

    if (id === 'cashSmall') {
      // Chunky Shining Gold Doubloon Coin
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      const cg = ctx.createRadialGradient(-6, -7, 3, 0, 0, 22);
      cg.addColorStop(0, '#fff9c4');
      cg.addColorStop(0.55, '#fbbf24');
      cg.addColorStop(1, '#b45309');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.5)';
      ctx.stroke();
      ctx.font = '700 24px "Fredoka", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#5c2804';
      ctx.fillText('$', 0, 1);
      return;
    }

    if (id === 'timeBonus' || s?.time) {
      // Nautical Brass Stopwatch
      ctx.beginPath();
      ctx.roundRect(-6, -30, 12, 8, 3);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 2, 22, 0, Math.PI * 2);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = '#d97706';
      ctx.stroke();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Hands
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.lineTo(0, -10);
      ctx.moveTo(0, 2);
      ctx.lineTo(10, 6);
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();
      return;
    }

    if (id === 'huntBoost' || s?.hunt) {
      // Blazing Hunt Flame Emblem
      ctx.beginPath();
      ctx.moveTo(0, -28);
      ctx.bezierCurveTo(22, -10, 26, 12, 12, 24);
      ctx.quadraticCurveTo(0, 30, -12, 24);
      ctx.bezierCurveTo(-26, 12, -22, -10, 0, -28);
      const fg = ctx.createLinearGradient(0, -28, 0, 28);
      fg.addColorStop(0, '#fff7b2');
      fg.addColorStop(0.5, '#fb923c');
      fg.addColorStop(1, '#dc2626');
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 9, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
      return;
    }

    // Default / ptsSmall: Chunky Faceted Gold Compass Star (matches reference!)
    this._drawStarPath(ctx, 0, 0, 5, 25, 11);
    const sg = ctx.createLinearGradient(-16, -24, 16, 24);
    sg.addColorStop(0, '#fff9c4');
    sg.addColorStop(0.55, '#fbbf24');
    sg.addColorStop(1, '#c27803');
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.lineWidth = 3.8;
    ctx.strokeStyle = ink;
    ctx.stroke();
  }

  _drawStarPath(ctx, cx, cy, spikes, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI * 0.5;
      const r = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  _spawnRouletteConfetti(count = 140, originYFrac = 0.45, style = 'celebrate') {
    const canvas = this.gemConfettiCanvas;
    if (!canvas) return;
    const w = (canvas.width = window.innerWidth || 1280);
    const h = (canvas.height = window.innerHeight || 720);
    const palette =
      style === 'jackpot'
        ? ['#fef08a', '#fde047', '#f59e0b', '#ffffff', '#38bdf8', '#f43f5e', '#4ade80']
        : ['#fde047', '#f43f5e', '#38bdf8', '#4ade80', '#e879f9', '#fb923c', '#ffffff'];

    // Dual side cannons + center burst for authentic festive spread!
    const origins =
      style === 'celebrate'
        ? [
            { x: w * 0.18, y: h * 0.62, angMin: -1.35, angMax: -0.45 },
            { x: w * 0.82, y: h * 0.62, angMin: -2.69, angMax: -1.79 },
            { x: w * 0.5, y: h * originYFrac, angMin: -Math.PI, angMax: 0 },
          ]
        : [{ x: w * 0.5, y: h * originYFrac, angMin: -Math.PI * 1.08, angMax: Math.PI * 0.08 }];

    for (let i = 0; i < count; i++) {
      const o = origins[i % origins.length];
      const ang = o.angMin + Math.random() * (o.angMax - o.angMin);
      const spd = 280 + Math.random() * 620;
      this._confettiParticles.push({
        x: o.x + (Math.random() - 0.5) * 48,
        y: o.y + (Math.random() - 0.5) * 32,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 140,
        w: 7 + Math.random() * 8,
        h: 4 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        color: palette[i % palette.length],
        life: 2.0 + Math.random() * 1.5,
        age: 0,
      });
    }
  }

  _updateRouletteConfetti(dt) {
    const canvas = this.gemConfettiCanvas;
    if (!canvas) return;
    if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) {
      canvas.width = window.innerWidth || 1280;
      canvas.height = window.innerHeight || 720;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const list = this._confettiParticles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life || p.y > canvas.height + 40) {
        list.splice(i, 1);
        continue;
      }
      p.vy += 680 * dt;
      p.vx *= 1 - 0.35 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
      const alpha = Math.max(0, 1 - Math.max(0, p.age - p.life * 0.65) / (p.life * 0.35));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      ctx.restore();
    }
  }
}
