import * as THREE from 'three';
import { ISLANDS } from './config.js';
import { evalFalloffWeight } from './spawnField.js';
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

    this.scoreboardClassic = document.getElementById('scoreboard-classic');
    this.scoreboardUber = document.getElementById('scoreboard-uber');
    this.scoreboardCrazy = document.getElementById('scoreboard-crazy');
    this.crazyMasterTimeEl = document.getElementById('crazy-master-time');
    this.crazyMissionTimeEl = document.getElementById('crazy-mission-time');
    this.crazyHuntMultEl = document.getElementById('crazy-hunt-mult');
    this.crazyDeliveriesEl = document.getElementById('crazy-deliveries');
    this.crazyCashEl = document.getElementById('crazy-cash');
    this.crazySpecialBar = document.getElementById('crazy-special-bar');
    this.crazySpecialLabel = document.getElementById('crazy-special-label');
    this.crazySpecialFill = document.getElementById('crazy-special-fill');
    this.crazySpecialVal = document.getElementById('crazy-special-val');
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
    if (this.scoreboardClassic) this.scoreboardClassic.classList.toggle('hidden', isUber || isCrazy);
    if (this.scoreboardUber) this.scoreboardUber.classList.toggle('hidden', !isUber);
    if (this.scoreboardCrazy) this.scoreboardCrazy.classList.toggle('hidden', !isCrazy);

    if (isCrazy) {
      const cd = state.crazyDelivery;
      const inBossFight = cd.phase === 'defending' || cd.phase === 'bounty_hunt';
      const mSecs = Math.max(0, Math.ceil(cd.masterTimeLeft ?? 0));
      if (this.crazyMasterTimeEl) {
        this.crazyMasterTimeEl.textContent = inBossFight ? 'BOSS' : `${mSecs}s`;
        this.crazyMasterTimeEl.classList.toggle('warn', !inBossFight && mSecs <= 25 && mSecs > 12);
        this.crazyMasterTimeEl.classList.toggle('crit', !inBossFight && mSecs <= 12);
      }
      if (this.crazyHuntMultEl) {
        this.crazyHuntMultEl.textContent = `${(cd.huntMult || 1).toFixed(2).replace(/\.00$/, '.0')}×`;
      }
      if (this.crazyDeliveriesEl) this.crazyDeliveriesEl.textContent = String(cd.deliveries || 0);
      if (this.crazyCashEl) this.crazyCashEl.textContent = `$${Math.max(0, Math.round(cd.cash || 0))}`;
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
      if (this.timeUrgentVignette) {
        this.timeUrgentVignette.classList.add('hidden');
      }
      if (this.upgradeTray) {
        this.upgradeTray.classList.add('hidden');
      }
    }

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

    if (isBoardMode()) {
      this._drawBoardMinimap(
        player,
        ships,
        items,
        state.radarNorth,
        state.monsters,
        state.cover,
        state.delivery,
        state.crazyDelivery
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
        state.crazyDelivery
      );
    }

    this._updateEdgeIndicators(
      player,
      ships,
      state.delivery,
      state.camera,
      isUber,
      state.crazyDelivery,
      isCrazy
    );
  }

  // Isometric Diamond Arena Minimap for Bomber Sea & Uber Delivery!
  _drawBoardMinimap(player, ships, items, radarNorth, monsters, cover, delivery = null, crazyDelivery = null) {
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

    // Crazy Delivery: subtle radial probability danger clouds on Board radar
    if (crazyDelivery?.active && crazyDelivery.spawnField) {
      const renderClusters = crazyDelivery.spawnField.getRenderClusters();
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

    // Top-corner Harbor Fortress Bastion
    const bast = projectXZ(-B + 7.5, -B + 7.5);
    ctx.beginPath();
    ctx.arc(bast.x, bast.y, Math.max(5, 13.5 * scale), 0, Math.PI * 2);
    ctx.fillStyle = '#e7d9b8';
    ctx.fill();
    ctx.strokeStyle = '#68916d';
    ctx.lineWidth = 1.4;
    ctx.stroke();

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

    // Crazy Delivery: obstacles + prominent pulsing target harbor + directional arrow on board radar
    if (crazyDelivery?.active && player?.alive) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 2;
      for (const w of crazyDelivery.spikeWalls || []) {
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
      for (const sw of crazyDelivery.broadsideSwitches || []) {
        const sp = projectXZ(sw.position.x, sw.position.z);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fb923c';
      for (const f of crazyDelivery.mortarForts || []) {
        if (!f.alive) continue;
        const fp = projectXZ(f.position.x, f.position.z);
        ctx.fillRect(fp.x - 2.8, fp.y - 2.8, 5.6, 5.6);
      }
      const target = crazyDelivery.getActiveTargetInfo(player.position);
      if (target) {
        const pp = projectXZ(player.position.x, player.position.z);
        const tp = projectXZ(target.pos.x, target.pos.z);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, tp.x, tp.y, target.color, false);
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
  _drawSphereMinimap(player, ships, items, radarNorth, monsters, cover, delivery = null, crazyDelivery = null) {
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

    // Crazy Delivery: subtle radial probability danger clouds on Sphere radar
    if (crazyDelivery?.active && crazyDelivery.spawnField) {
      const renderClusters = crazyDelivery.spawnField.getRenderClusters();
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, mapR, 0, Math.PI * 2);
      ctx.clip();
      for (const rc of renderClusters) {
        if (!rc.enabledByToggle) continue;
        const p = projectDir(rc.up);
        if (p.farSide) continue;
        const rPx = Math.max(9, (rc.radius / (planetR * Math.PI * 0.55)) * mapR);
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

    // Islands on near hemisphere
    for (const isl of ISLANDS) {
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

    // Crazy Delivery: obstacles + prominent pulsing target harbor + directional arrow on sphere radar
    if (crazyDelivery?.active && player?.alive) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.82)';
      ctx.lineWidth = 2;
      for (const w of crazyDelivery.spikeWalls || []) {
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
      for (const sw of crazyDelivery.broadsideSwitches || []) {
        const sp = projectDir(sw.up);
        if (sp.farSide) continue;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fb923c';
      for (const f of crazyDelivery.mortarForts || []) {
        if (!f.alive) continue;
        const fp = projectDir(f.up);
        if (fp.farSide) continue;
        ctx.fillRect(fp.x - 2.5, fp.y - 2.5, 5, 5);
      }
      const target = crazyDelivery.getActiveTargetInfo(player.position);
      if (target) {
        const pp = projectDir(player.up);
        const targetUp = target.pos.clone().normalize();
        const tp = projectDir(targetUp);
        this._drawRadarTargetOverlay(ctx, pp.x, pp.y, tp.x, tp.y, target.color, tp.farSide);
      }
    }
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

  _updateEdgeIndicators(player, ships, delivery, camera, isUber, crazyDelivery = null, isCrazy = false) {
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

    if ((!isUber && !isCrazy) || !player?.alive || !camera) return;
    if (isUber && !delivery?.active) return;
    if (isCrazy && !crazyDelivery?.active) return;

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
      const target = crazyDelivery.getActiveTargetInfo(player.position);
      if (target) {
        targets.push({
          kind: 'crazyTarget',
          pos: target.pos,
          label: `${target.prefix} ${target.name} · ${Math.round(target.dist)}m`,
          color: target.color,
          dist: target.dist,
        });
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

      const fill =
        t.kind === 'crazyTarget'
          ? t.color || '#facc15'
          : t.kind === 'harbor'
            ? t.ready
              ? '#4ade80'
              : '#fb923c'
            : t.isVip
              ? '#f43f5e'
              : '#facc15';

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

      // Label badge for Crazy Target, Harbor (⚓ + distance), and VIP cargo (★)
      if (isMajor || t.isVip) {
        const lx = ax - dx * (size + 16);
        const ly = ay - dy * (size + 16);
        ctx.save();
        ctx.globalAlpha = arrowAlpha;
        ctx.font = isMajor ? '700 12px Consolas, monospace' : '700 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label =
          t.kind === 'crazyTarget'
            ? t.label
            : t.kind === 'harbor'
              ? `⚓ ${Math.round(t.dist)}m`
              : '★';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(10, 20, 22, 0.92)';
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = fill;
        ctx.fillText(label, lx, ly);
        ctx.restore();
      }
    }
  }
}
