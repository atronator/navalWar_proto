class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playCannon(volume = 0.28, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;

    // Low boom oscillator
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.24);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);

    // Powder crack noise
    this._noiseBurst(now, 0.16, 480, volume * 0.7);
  }

  playSplash(intensity = 1.0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.32, 0.14 * intensity);
    this._noiseBurst(now, 0.32 + intensity * 0.08, 950, vol, 'bandpass');

    // Underwater thump for larger blasts
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(85, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.25);
    gain.gain.setValueAtTime(vol * 0.9, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playHit() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.14, 700, 0.22, 'lowpass');
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playPickup() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      gain.gain.setValueAtTime(0.14, now + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.24);
    });
  }

  playGemReveal() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [1046.5, 1396.9];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      gain.gain.setValueAtTime(0.08, now + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.18);
    });
  }

  playRouletteTick(pitch = 1.0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(420 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(180 * pitch, now + 0.03);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  playRouletteWin() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.14, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }

  playElectricZap(intensity = 1.0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.32, 0.16 * intensity);

    // High-voltage crackle burst
    this._noiseBurst(now, 0.18 + intensity * 0.06, 2600, vol * 0.95, 'bandpass');
    this._noiseBurst(now + 0.04, 0.24, 1400, vol * 0.7, 'highpass');

    // Descending plasma snap
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(920 + Math.random() * 240, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.19);
    gain.gain.setValueAtTime(vol * 0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);

    // Thunder bass punch
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    subGain.gain.setValueAtTime(vol * 0.95, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.38);
  }

  playSawCharge() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Metallic circular-saw rev up + sharp sonar lock-on ping
    const saw = this.ctx.createOscillator();
    const sawGain = this.ctx.createGain();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(175, now);
    saw.frequency.exponentialRampToValueAtTime(640, now + 0.36);
    sawGain.gain.setValueAtTime(0.11, now);
    sawGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    saw.connect(sawGain);
    sawGain.connect(this.ctx.destination);
    saw.start(now);
    saw.stop(now + 0.4);

    const ping = this.ctx.createOscillator();
    const pingGain = this.ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(1180, now);
    ping.frequency.setValueAtTime(1560, now + 0.08);
    pingGain.gain.setValueAtTime(0.13, now);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    ping.connect(pingGain);
    pingGain.connect(this.ctx.destination);
    ping.start(now);
    ping.stop(now + 0.22);
  }

  playRocketLaunch() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Hydro-jet torpedo ignition whoosh + low punch
    this._noiseBurst(now, 0.42, 1350, 0.22, 'bandpass');
    const jet = this.ctx.createOscillator();
    const jetGain = this.ctx.createGain();
    jet.type = 'sawtooth';
    jet.frequency.setValueAtTime(220, now);
    jet.frequency.exponentialRampToValueAtTime(86, now + 0.36);
    jetGain.gain.setValueAtTime(0.16, now);
    jetGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    jet.connect(jetGain);
    jetGain.connect(this.ctx.destination);
    jet.start(now);
    jet.stop(now + 0.4);
  }

  playSink() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.55, 420, 0.3, 'lowpass');
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.7);
  }

  playNeonCombo(comboLevel = 1) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const pentatonic = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const idx = Math.max(0, Math.min(pentatonic.length - 1, Math.round(comboLevel) - 1));
    const freq = pentatonic[idx];
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.09);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playNeonBeaconIgnite() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.42);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    for (const f of [261.63, 392.0]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime(f > 300 ? 7 : -7, now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + 0.68);
    }
  }

  playNeonBeaconComplete() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
    chord.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.12, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.46);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    });
  }

  playNeonOverdrive() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.48);
    subGain.gain.setValueAtTime(0.28, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.55);

    const sweep = this.ctx.createOscillator();
    const swGain = this.ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(220, now);
    sweep.frequency.exponentialRampToValueAtTime(880, now + 0.45);
    swGain.gain.setValueAtTime(0.08, now);
    swGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    sweep.connect(swGain);
    swGain.connect(this.ctx.destination);
    sweep.start(now);
    sweep.stop(now + 0.58);
  }

  playNeonChainLightning() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.09, 3200, 0.14, 'bandpass');
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1240 + Math.random() * 260, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.11);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playNeonBossRoar() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const growl = this.ctx.createOscillator();
    const growlGain = this.ctx.createGain();
    growl.type = 'sawtooth';
    growl.frequency.setValueAtTime(110, now);
    growl.frequency.exponentialRampToValueAtTime(34, now + 0.85);
    growlGain.gain.setValueAtTime(0.22, now);
    growlGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, now);
    growl.connect(lp);
    lp.connect(growlGain);
    growlGain.connect(this.ctx.destination);
    growl.start(now);
    growl.stop(now + 0.95);

    const fifth = this.ctx.createOscillator();
    const fGain = this.ctx.createGain();
    fifth.type = 'triangle';
    fifth.frequency.setValueAtTime(329.63, now);
    fifth.frequency.linearRampToValueAtTime(220, now + 0.72);
    fGain.gain.setValueAtTime(0.14, now);
    fGain.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
    fifth.connect(fGain);
    fGain.connect(this.ctx.destination);
    fifth.start(now);
    fifth.stop(now + 0.86);
  }

  playWakeDizzy() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.28);
    lfo.frequency.setValueAtTime(18, now);
    lfoGain.gain.setValueAtTime(55, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.32);
    lfo.stop(now + 0.32);
  }

  playWakeBowlKick() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const thump = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(190, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    tGain.gain.setValueAtTime(0.24, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thump.connect(tGain);
    tGain.connect(this.ctx.destination);
    thump.start(now);
    thump.stop(now + 0.18);

    const zip = this.ctx.createOscillator();
    const zGain = this.ctx.createGain();
    zip.type = 'sine';
    zip.frequency.setValueAtTime(280, now + 0.03);
    zip.frequency.exponentialRampToValueAtTime(920, now + 0.24);
    zGain.gain.setValueAtTime(0.12, now + 0.03);
    zGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    zip.connect(zGain);
    zGain.connect(this.ctx.destination);
    zip.start(now + 0.03);
    zip.stop(now + 0.3);
  }

  playWakeSteamHiss() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.42, 2200, 0.18, 'bandpass');
    const chime = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(784, now + 0.06);
    chime.frequency.setValueAtTime(1046.5, now + 0.14);
    cGain.gain.setValueAtTime(0.12, now + 0.06);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    chime.connect(cGain);
    cGain.connect(this.ctx.destination);
    chime.start(now + 0.06);
    chime.stop(now + 0.38);
  }

  playWakeGateSlice() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.24, 1800, 0.2, 'highpass');
    const clang = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    clang.type = 'square';
    clang.frequency.setValueAtTime(980, now);
    clang.frequency.exponentialRampToValueAtTime(220, now + 0.28);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    clang.connect(gain);
    gain.connect(this.ctx.destination);
    clang.start(now);
    clang.stop(now + 0.32);
  }

  playWakeIslandAwaken(awakenedCount = 1) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const transpose = Math.pow(2, (Math.max(0, awakenedCount - 1) * 1.5) / 12);
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === notes.length - 1 ? 'sine' : 'triangle';
      const t0 = now + i * 0.085;
      osc.frequency.setValueAtTime(f * transpose, t0);
      gain.gain.setValueAtTime(0.14, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + (i === notes.length - 1 ? 0.65 : 0.28));
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + (i === notes.length - 1 ? 0.68 : 0.3));
    });
  }

  playWakeMedalChime() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.075;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.13, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.52);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.54);
    });
  }

  _noiseBurst(startTime, duration, freq, volume, filterType = 'lowpass') {
    const sampleRate = this.ctx.sampleRate;
    const frameCount = Math.floor(sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(startTime);
    source.stop(startTime + duration);
  }
}

export const sound = new SoundEngine();
