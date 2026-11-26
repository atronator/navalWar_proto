import { ARENA_RADIUS, ISLANDS } from './config.js';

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

    // HP bar
    const hpPct = Math.max(0, (player.hp / player.maxHp) * 100);
    this.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    this.hpFill.style.width = `${hpPct}%`;
    this.hpFill.classList.toggle('warn', hpPct <= 55 && hpPct > 25);
    this.hpFill.classList.toggle('crit', hpPct <= 25);

    // Throttle & speed
    const knots = (player.speed * 1.4).toFixed(1);
    this.speedReadout.textContent = `${knots} kn`;
    const activePips = Math.round(player.throttle * 4);
    this.throttlePips.forEach((pip, idx) => {
      pip.classList.toggle('active', idx < activePips);
    });

    // Scoreboard
    const enemiesAlive = ships.filter((s) => s.alive && s.team === 'yellow').length;
    this.scoreSunk.textContent = String(state.sunkCount);
    this.scoreEnemies.textContent = String(enemiesAlive);
    this.scoreWave.textContent = String(state.wave);

    // Broadside reload bars & hold-to-charge strength bars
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

    // Upgrade levels
    this.lvlEls.shipSpeed.textContent = `Lv.${player.levels.shipSpeed}`;
    this.lvlEls.fireRate.textContent = `Lv.${player.levels.fireRate}`;
    this.lvlEls.ballSpeed.textContent = `Lv.${player.levels.ballSpeed}`;
    this.lvlEls.cannonCount.textContent = `${player.levels.cannonCount}`;
    this.lvlEls.blastRadius.textContent = `Lv.${player.levels.blastRadius}`;
    this.lvlEls.cannonRange.textContent = `Lv.${player.levels.cannonRange}`;

    this._drawMinimap(player, ships, items);
  }

  _drawMinimap(player, ships, items) {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = (w * 0.45) / ARENA_RADIUS;

    ctx.clearRect(0, 0, w, h);

    // Arena circle (bright cerulean harbor basin)
    ctx.beginPath();
    ctx.arc(cx, cy, ARENA_RADIUS * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#4aa8db';
    ctx.fill();
    ctx.strokeStyle = 'rgba(243, 235, 209, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Islands
    for (const isl of ISLANDS) {
      ctx.beginPath();
      ctx.arc(cx + isl.x * scale, cy + isl.z * scale, isl.radius * scale, 0, Math.PI * 2);
      ctx.fillStyle = '#e7d9b8';
      ctx.fill();
      ctx.strokeStyle = '#68916d';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Floating buoys
    for (const it of items) {
      ctx.beginPath();
      ctx.arc(cx + it.x * scale, cy + it.z * scale, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = it.def.color;
      ctx.fill();
    }

    // Ships
    for (const s of ships) {
      if (!s.alive) continue;
      const sx = cx + s.position.x * scale;
      const sy = cy + s.position.z * scale;
      ctx.beginPath();
      ctx.arc(sx, sy, s.isPlayer ? 4.2 : 3.0, 0, Math.PI * 2);
      ctx.fillStyle = s.isPlayer ? '#f5efe0' : s.team === 'blue' ? '#3d7c8d' : '#c85a43';
      ctx.fill();
      if (s.isPlayer) {
        ctx.strokeStyle = '#263234';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }
}
