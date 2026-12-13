import * as THREE from 'three';
import { getPlanetRadius, setSurfaceQuaternion, worldTangentDirection, worldSurfaceDistance } from './planet.js';
import { Ship } from './ship.js';

const CHAPTERS = [
  {
    start: 0,
    end: 5.5,
    badge: '1 / 5 · SAIL & BOOST',
    title: 'Sail the Ocean & Use Speed Boost',
    hint: 'W / S  Throttle   ·   A / D  Steer   ·   Hold SPACE  to Boost',
    color: '#38bdf8',
  },
  {
    start: 5.5,
    end: 12.0,
    badge: '2 / 5 · COLLECT CARGO & VIP',
    title: 'Tow Cargo Crates to Fill the Order',
    hint: 'Extra crates & ★ VIP crates multiply your score & cash payout!',
    color: '#facc15',
  },
  {
    start: 12.0,
    end: 18.5,
    badge: '3 / 5 · BROADSIDE CANNONS',
    title: 'Aim & Fire From Port or Starboard',
    hint: 'Hold Q / E  or  Click & Hold either side of your ship — release to fire!',
    color: '#fb923c',
  },
  {
    start: 18.5,
    end: 25.0,
    badge: '4 / 5 · WAVE SPLASH SHIELD',
    title: 'Drift-Boost to Raise a Wave Shield',
    hint: 'Hold SPACE + Turn Sharp (A / D) to block shots & stun nearby enemies!',
    color: '#2dd4bf',
  },
  {
    start: 25.0,
    end: 32.5,
    badge: '5 / 5 · HARBOR CASH-OUT & SHOP',
    title: 'Deliver at Harbor & Upgrade Your Ship',
    hint: 'Dock when ready → cargo & sea upgrades turn into $ · Spend $ in 🛒 SHOP!',
    color: '#4ade80',
  },
];

const TOTAL_DURATION = 32.5;

export class TutorialVideoRecorder {
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.finished = false;
    this.t = 0;
    this.stageFlags = {};

    this.width = 960;
    this.height = 540;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.c2d = this.canvas.getContext('2d');

    this.chunks = [];
    this.recorder = null;
    this.demoTargetShip = null;
  }

  start() {
    this.active = true;
    this.finished = false;
    this.t = 0;
    this.stageFlags = {};
    this.chunks = [];

    // Hide HUD chrome that would clutter the clean tutorial video
    const hudEl = document.getElementById('hud');
    if (hudEl) hudEl.style.opacity = '0';

    // Close-up framing for crisp tutorial visibility
    this.ctx.setCameraZoom(0.68);
    this.ctx.setGodMode(true);

    // Clear distracting ambient enemies so each chapter is crystal clear
    this.ctx.clearNonPlayerThreats();

    const stream = this.canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
        ? 'video/webm;codecs=vp8'
        : 'video/webm';

    this.recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 3_600_000,
    });
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.onstop = async () => {
      const blob = new Blob(this.chunks, { type: mime });
      try {
        const res = await fetch('/__save-tutorial-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: blob,
        });
        const json = await res.json();
        window.__TUTORIAL_RECORD_RESULT = { ok: true, bytes: json.bytes, mime, duration: this.t };
        const badge = document.createElement('div');
        badge.id = 'tutorial-record-done';
        badge.textContent = `RECORDED_OK:${json.bytes}`;
        badge.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9999;background:#0f172a;color:#4ade80;padding:6px 10px;font:700 12px monospace;border-radius:6px;';
        document.body.appendChild(badge);
      } catch (err) {
        window.__TUTORIAL_RECORD_RESULT = { ok: false, error: String(err) };
      }
      const hudEl2 = document.getElementById('hud');
      if (hudEl2) hudEl2.style.opacity = '1';
      this.active = false;
      this.finished = true;
    };
    this.recorder.start(250);
  }

  _placePointAhead(player, forwardDist, rightDist = 0) {
    const R = getPlanetRadius();
    const stbd = player.getStarboardDir();
    const up = player.up
      .clone()
      .addScaledVector(player.forward, forwardDist / R)
      .addScaledVector(stbd, rightDist / R)
      .normalize();
    return up.multiplyScalar(R);
  }

  _steerToward(player, targetPos) {
    const desired = worldTangentDirection(player.position, player.up, targetPos, new THREE.Vector3());
    if (!desired) return 0;
    const port = player.getPortDir();
    const dotPort = desired.dot(port);
    return Math.max(-1, Math.min(1, dotPort * 2.6));
  }

  update(dt) {
    if (!this.active) return;
    const player = this.ctx.getPlayer();
    const dm = this.ctx.deliveryManager;
    const combat = this.ctx.combat;
    const monsters = this.ctx.monsters;
    if (!player || !player.alive) return;

    this.t += dt;
    player.hp = player.maxHp;

    // ---- Chapter 1 (0 - 5.5s): Sail & Boost ----
    if (this.t < 5.5) {
      player.throttle = 0.85;
      player.turnInput = Math.sin(this.t * 1.1) * 0.35;
      player.boostGauge = 1.0;
      player.boostInput = this.t >= 2.2;
      player.aimState.port = false;
      player.aimState.starboard = false;
      player.aimState.cancel = false;
    }

    // ---- Chapter 2 (5.5 - 12.0s): Collect Cargo & VIP Crates ----
    else if (this.t < 12.0) {
      player.throttle = 0.82;
      player.boostInput = false;
      if (!this.stageFlags.spawnedCargo) {
        this.stageFlags.spawnedCargo = true;
        // Place 3 normal + 1 VIP crate directly along the player's forward path
        const offsets = [
          { f: 11, r: 0.0, vip: false },
          { f: 20, r: 0.5, vip: false },
          { f: 29, r: -0.4, vip: false },
          { f: 38, r: 0.2, vip: true },
        ];
        // Reposition existing free crates onto this clean demo line
        for (let i = 0; i < offsets.length; i++) {
          const pt = this._placePointAhead(player, offsets[i].f, offsets[i].r);
          if (i < dm.freeCrates.length) {
            const c = dm.freeCrates[i];
            c.up.copy(pt).normalize();
            c.position.copy(pt);
            c.isVip = offsets[i].vip;
          }
        }
      }
      // Gently steer toward the closest remaining demo crate ahead
      let target = null;
      let bestD = Infinity;
      for (const c of dm.freeCrates) {
        const d = worldSurfaceDistance(player.position, c.position);
        if (d < 44 && d < bestD) {
          bestD = d;
          target = c.position;
        }
      }
      player.turnInput = target ? this._steerToward(player, target) * 0.65 : 0;
    }

    // ---- Chapter 3 (12.0 - 18.5s): Broadside Cannons ----
    else if (this.t < 18.5) {
      player.throttle = 0.55;
      player.turnInput = 0;
      player.boostInput = false;
      if (!this.stageFlags.spawnedEnemy) {
        this.stageFlags.spawnedEnemy = true;
        player.levels.cannonCount = 3;
        player._rebuildCannons();
        const enemyPos = this._placePointAhead(player, 4.0, 18.5);
        const enemy = new Ship(this.ctx.scene, {
          id: 9901,
          team: 'yellow',
          isPlayer: false,
          pos: enemyPos,
          dir: enemyPos,
          maxHp: 55,
        });
        enemy.throttle = 0.25;
        this.ctx.ships.push(enemy);
        this.demoTargetShip = enemy;
      }

      const localT = this.t - 12.0;
      if (localT < 2.2) {
        const pwr = 0.25 + (localT / 2.2) * 0.35;
        player.aimState.starboard = true;
        player.aimState.cancel = false;
        player.starboardAimPower = pwr;
      } else if (!this.stageFlags.fired1) {
        this.stageFlags.fired1 = true;
        player.aimState.starboard = false;
        player.starboardCooldown = 0;
        combat.fireBroadside(player, 'starboard', 0.58);
      } else if (localT >= 3.2 && localT < 4.9) {
        const pwr = 0.3 + ((localT - 3.2) / 1.7) * 0.32;
        player.aimState.starboard = true;
        player.aimState.cancel = false;
        player.starboardAimPower = pwr;
      } else if (localT >= 4.9 && !this.stageFlags.fired2) {
        this.stageFlags.fired2 = true;
        player.aimState.starboard = false;
        player.starboardCooldown = 0;
        combat.fireBroadside(player, 'starboard', 0.6);
      }
    }

    // ---- Chapter 4 (18.5 - 25.0s): Drift Wave Splash Shield ----
    else if (this.t < 25.0) {
      player.aimState.starboard = false;
      player.throttle = 1.0;
      player.boostGauge = 1.0;
      player.boostInput = true;
      player.turnInput = -1.0; // Hard starboard turn -> port-side wave splash shield erupts!

      if (!this.stageFlags.spawnedBomb) {
        this.stageFlags.spawnedBomb = true;
        const bombPos = this._placePointAhead(player, 9.0, -7.5);
        monsters.spawnBombFish(bombPos, false);
      }
      if (this.t > 21.8 && !this.stageFlags.spawnedBomb2) {
        this.stageFlags.spawnedBomb2 = true;
        const bombPos = this._placePointAhead(player, 7.5, -6.5);
        monsters.spawnBombFish(bombPos, false);
      }
    }

    // ---- Chapter 5 (25.0 - 32.5s): Harbor Cash-Out & Shop ----
    else if (this.t < TOTAL_DURATION) {
      player.boostInput = false;
      player.throttle = 0.78;

      if (!this.stageFlags.setupHarborApproach) {
        this.stageFlags.setupHarborApproach = true;
        // Give 2 temp sea upgrades so the viewer sees them cash out one by one!
        player.levels.shipSpeed = Math.max(player.levels.shipSpeed, 3);
        player.levels.fireRate = Math.max(player.levels.fireRate, 2);

        // Position player smoothly ~24 units away from Harbor facing straight into it
        const R = getPlanetRadius();
        const harborUp = dm.harborUp.clone();
        const approachDir = new THREE.Vector3(0, 1, 0).cross(harborUp);
        if (approachDir.lengthSq() < 1e-4) approachDir.set(1, 0, 0);
        approachDir.normalize();
        const startUp = harborUp.clone().addScaledVector(approachDir, 24 / R).normalize();
        player.up.copy(startUp);
        player.position.copy(startUp).multiplyScalar(R);
        const toHarbor = worldTangentDirection(player.position, player.up, dm.harborPos, new THREE.Vector3());
        if (toHarbor) player.forward.copy(toHarbor);
        setSurfaceQuaternion(player.up, player.forward, player.surfaceQuat);
        player.wakeRibbon?.clear();

        // Snap towed crates neatly behind the player
        for (let i = 0; i < dm.train.length; i++) {
          const c = dm.train[i];
          const cUp = player.up
            .clone()
            .addScaledVector(player.forward, -((i + 1) * 4.4) / R)
            .normalize();
          c.up.copy(cUp);
          c.position.copy(cUp).multiplyScalar(R);
        }
      }

      const dHarbor = worldSurfaceDistance(player.position, dm.harborPos);
      if (dHarbor > 5.0) {
        player.turnInput = this._steerToward(player, dm.harborPos);
      } else {
        player.throttle = 0.25;
        player.turnInput = 0.35;
      }
    }

    // ---- Finish Recording ----
    else if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.stop();
    }
  }

  captureFrame(webglCanvas) {
    if (!this.active || !this.c2d || !webglCanvas) return;
    const ctx = this.c2d;
    const W = this.width;
    const H = this.height;

    // 1. Draw live 3D game frame (aspect-cover fit)
    const srcW = webglCanvas.width;
    const srcH = webglCanvas.height;
    const scale = Math.max(W / srcW, H / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (W - drawW) * 0.5;
    const dy = (H - drawH) * 0.5;
    ctx.drawImage(webglCanvas, dx, dy, drawW, drawH);

    // 2. Subtle top & bottom vignette for crisp caption legibility
    const topGrad = ctx.createLinearGradient(0, 0, 0, 88);
    topGrad.addColorStop(0, 'rgba(6, 16, 24, 0.72)');
    topGrad.addColorStop(1, 'rgba(6, 16, 24, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, 88);

    const botGrad = ctx.createLinearGradient(0, H - 150, 0, H);
    botGrad.addColorStop(0, 'rgba(6, 16, 24, 0)');
    botGrad.addColorStop(0.45, 'rgba(6, 16, 24, 0.74)');
    botGrad.addColorStop(1, 'rgba(6, 16, 24, 0.92)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, H - 150, W, 150);

    // 3. Top-left title pill
    ctx.save();
    ctx.fillStyle = 'rgba(10, 26, 34, 0.82)';
    ctx.strokeStyle = 'rgba(142, 219, 214, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(22, 18, 250, 34, 9);
    ctx.fill();
    ctx.stroke();
    ctx.font = '700 13px Consolas, monospace';
    ctx.fillStyle = '#8edbd6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('📦 UBER DELIVERY · HOW TO PLAY', 34, 35);

    // Top-right live Cash/Score badge during chapter 5
    const dm = this.ctx.deliveryManager;
    if (dm && dm.active) {
      ctx.fillStyle = 'rgba(10, 26, 34, 0.82)';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.beginPath();
      ctx.roundRect(W - 210, 18, 188, 34, 9);
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 14px Consolas, monospace';
      ctx.fillStyle = '#4ade80';
      ctx.textAlign = 'left';
      ctx.fillText(`PTS ${dm.score}`, W - 196, 35);
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'right';
      ctx.fillText(`$${dm.cash || 0}`, W - 34, 35);
    }

    // 4. Active chapter lower-third banner
    const ch = CHAPTERS.find((c) => this.t >= c.start && this.t < c.end) || CHAPTERS[CHAPTERS.length - 1];
    const chAge = this.t - ch.start;
    const chFade = Math.min(1, chAge / 0.35);

    ctx.globalAlpha = chFade;
    // Badge pill
    ctx.font = '700 12px Consolas, monospace';
    const badgeW = ctx.measureText(ch.badge).width + 22;
    ctx.fillStyle = 'rgba(10, 26, 34, 0.88)';
    ctx.strokeStyle = ch.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(26, H - 108, badgeW, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ch.color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch.badge, 37, H - 96);

    // Main title
    ctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#f5efe0';
    ctx.fillText(ch.title, 26, H - 64);

    // Controls / hint line
    ctx.font = '600 14px Consolas, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(ch.hint, 26, H - 36);

    // 5. Progress bar along bottom edge
    ctx.globalAlpha = 1;
    const prog = Math.max(0, Math.min(1, this.t / TOTAL_DURATION));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(0, H - 5, W, 5);
    ctx.fillStyle = ch.color;
    ctx.fillRect(0, H - 5, W * prog, 5);
    ctx.restore();
  }
}
