import * as THREE from 'three';
import { ISLANDS } from './config.js';
import { getPlanetRadius } from './planet.js';

const _right = new THREE.Vector3();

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
    };

    this.toastContainer = document.getElementById('toast-container');
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
  }

  setVisible(visible) {
    this.hudEl.classList.toggle('hidden', !visible);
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

    const enemiesAlive =
      ships.filter((s) => s.alive && s.team === 'yellow').length +
      (state.monsters ? state.monsters.getAliveCount() : 0);
    this.scoreSunk.textContent = String(state.sunkCount);
    this.scoreEnemies.textContent = String(enemiesAlive);
    this.scoreWave.textContent = String(state.wave);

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

    this.lvlEls.shipSpeed.textContent = `Lv.${player.levels.shipSpeed}`;
    this.lvlEls.fireRate.textContent = `Lv.${player.levels.fireRate}`;
    this.lvlEls.ballSpeed.textContent = `Lv.${player.levels.ballSpeed}`;
    this.lvlEls.cannonCount.textContent = `${player.levels.cannonCount}`;
    this.lvlEls.blastRadius.textContent = `Lv.${player.levels.blastRadius}`;
    this.lvlEls.cannonRange.textContent = `Lv.${player.levels.cannonRange}`;

    this._drawMinimap(player, ships, items, state.radarNorth, state.monsters);
  }

  // Spherical globe radar centered on player's position (near hemisphere inside, far side pinned on horizon rim)
  _drawMinimap(player, ships, items, radarNorth, monsters) {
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

    // Floating buoys (near hemisphere)
    for (const it of items) {
      const p = projectDir(it.dir);
      if (p.farSide) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = it.def.color;
      ctx.fill();
    }

    // Sea monsters (bomb fish = bright orange/rose, octopuses = large purple, fish schools = cyan)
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
    }

    // Ships (enemies on far side appear softly on the rim so you know which way to sail!)
    for (const s of ships) {
      if (!s.alive) continue;
      const p = projectDir(s.up);
      ctx.save();
      ctx.globalAlpha = p.farSide ? 0.48 : 1.0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, s.isPlayer ? 4.2 : p.farSide ? 2.6 : 3.1, 0, Math.PI * 2);
      ctx.fillStyle = s.isPlayer ? '#f5efe0' : s.team === 'blue' ? '#3d7c8d' : '#c85a43';
      ctx.fill();
      if (s.isPlayer) {
        ctx.strokeStyle = '#263234';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
