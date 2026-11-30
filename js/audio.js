// ============================================================================
// Audio sintetizado con WebAudio: motor por RPM (combustión / eléctrico),
// derrape, viento, choques, cambios, cuenta atrás, interfaz y música.
// ============================================================================

class EngineVoice {
  constructor(ctx, out, ev) {
    this.ctx = ctx; this.ev = ev;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 800; this.filter.Q.value = 2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.4); }
    shaper.curve = curve;
    this.oscs = [];
    const mk = (type, mul, g) => { const o = ctx.createOscillator(); o.type = type; const gg = ctx.createGain(); gg.gain.value = g; o.connect(gg); gg.connect(shaper); o.start(); this.oscs.push({ o, mul }); };
    if (ev) { mk('sine', 1, 0.5); mk('triangle', 2.01, 0.25); mk('sine', 0.5, 0.3); }
    else { mk('sawtooth', 1, 0.35); mk('sawtooth', 0.5, 0.35); mk('square', 0.25, 0.25); mk('sawtooth', 1.503, 0.12); }
    shaper.connect(this.filter); this.filter.connect(this.gain); this.gain.connect(out);
    this.pan = null;
  }
  set(rpm, throttle, vol, cyl = 8) {
    const t = this.ctx.currentTime;
    const f = this.ev ? 60 + rpm * 0.055 : Math.max(20, rpm / 60 * cyl / 2);
    for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.025);
    this.filter.frequency.setTargetAtTime(this.ev ? 1400 + throttle * 2000 : 350 + throttle * 2600 + rpm * 0.15, t, 0.05);
    this.gain.gain.setTargetAtTime(vol * (0.35 + throttle * 0.65), t, 0.05);
  }
  stop() { const t = this.ctx.currentTime; this.gain.gain.setTargetAtTime(0, t, 0.1); setTimeout(() => this.oscs.forEach(({ o }) => { try { o.stop(); } catch { } }), 600); }
}

export class GameAudio {
  constructor() { this.ctx = null; this.vol = { master: 0.8, engine: 0.85, sfx: 0.8, music: 0.35 }; this.musicOn = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(this.master);
    this.bus = comp;
    this.engineBus = this.ctx.createGain(); this.engineBus.connect(comp);
    this.sfxBus = this.ctx.createGain(); this.sfxBus.connect(comp);
    this.musicBus = this.ctx.createGain(); this.musicBus.connect(this.master);
    // ruido compartido
    const len = this.ctx.sampleRate * 2; const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const loop = (type, freq, q) => {
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = this.ctx.createGain(); g.gain.value = 0; src.connect(f); f.connect(g); g.connect(this.sfxBus); src.start();
      return { g, f };
    };
    this.screech = loop('bandpass', 1900, 4);
    this.screech2 = loop('bandpass', 2600, 6);
    this.wind = loop('lowpass', 500, 0.5);
    this.gravel = loop('lowpass', 320, 1);
    this.applyVolumes();
  }

  setVolumes(v) { Object.assign(this.vol, v); this.applyVolumes(); }
  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master;
    this.engineBus.gain.value = this.vol.engine;
    this.sfxBus.gain.value = this.vol.sfx;
    this.musicBus.gain.value = this.vol.music * 0.5;
  }

  startEngine(ev, cyl) {
    if (!this.ctx) return;
    this.stopEngine();
    this.engine = new EngineVoice(this.ctx, this.engineBus, ev); this.cyl = cyl;
    // voz de rival cercano
    this.rivalOut = this.ctx.createGain(); this.rivalOut.gain.value = 0; this.rivalOut.connect(this.engineBus);
    this.rival = new EngineVoice(this.ctx, this.rivalOut, false);
  }
  stopEngine() { if (this.engine) { this.engine.stop(); this.engine = null; } if (this.rival) { this.rival.stop(); this.rival = null; } }

  update(car, extra) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    this.engine.set(car.rpm, Math.max(car.throttle, 0.05), 0.55, this.cyl);
    const slip = Math.max(0, Math.max(car.slipR, car.slipF) - 0.09) * 4 + car.wheelspin * 0.8 + car.lockup * 0.8;
    const onRoad = car.offTrack ? 0.2 : 1;
    const sk = Math.min(1, slip) * Math.min(1, Math.abs(car.u) / 6) * onRoad;
    this.screech.g.gain.setTargetAtTime(sk * 0.32, t, 0.05);
    this.screech2.g.gain.setTargetAtTime(sk * 0.12, t, 0.05);
    this.screech.f.frequency.setTargetAtTime(1600 + sk * 700, t, 0.1);
    const sp = Math.abs(car.u);
    this.wind.g.gain.setTargetAtTime(Math.min(0.5, sp * sp / 9000), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 12, t, 0.1);
    this.gravel.g.gain.setTargetAtTime(car.offTrack ? Math.min(0.6, sp / 30) : car.onKerb ? Math.min(0.35, sp / 40) : 0, t, 0.04);
    this.gravel.f.frequency.setTargetAtTime(car.onKerb && !car.offTrack ? 120 : 380, t, 0.04);
    if (this.rival && extra) {
      this.rival.set(extra.rpm, extra.throttle, 0.6, 8);
      this.rivalOut.gain.setTargetAtTime(extra.vol, t, 0.1);
    }
  }

  silence() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    [this.screech, this.screech2, this.wind, this.gravel].forEach(n => n && n.g.gain.setTargetAtTime(0, t, 0.05));
    this.stopEngine();
  }

  burst(dur, freq, gain, type = 'lowpass') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxBus); src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  tone(freq, dur, gain = 0.2, type = 'sine', slideTo = null, bus = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(bus || this.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }
  crash(intensity) {
    const k = Math.min(1, intensity / 25);
    this.burst(0.25 + k * 0.6, 900 + k * 1500, 0.4 + k * 0.6);
    this.tone(90, 0.3 + k * 0.3, 0.4 + k * 0.5, 'sine', 35);
    if (k > 0.4) setTimeout(() => this.burst(0.5, 4000, 0.15 * k, 'highpass'), 80); // cristales
  }
  scrape(v) { this.burst(0.12, 2500, Math.min(0.25, v * 0.02), 'bandpass'); }
  shift() { this.burst(0.08, 600, 0.15); }
  backfire() { this.burst(0.09, 300, 0.35); this.tone(70, 0.08, 0.3, 'square', 40); }
  beep(go) { this.tone(go ? 880 : 440, go ? 0.6 : 0.25, 0.3, 'square'); }
  click() { this.tone(1200, 0.05, 0.08, 'triangle'); }
  hover() { this.tone(1800, 0.03, 0.03, 'sine'); }
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.5, 0.18, 'triangle'), i * 140)); }
  lose() { [392, 330, 262].forEach((f, i) => setTimeout(() => this.tone(f, 0.6, 0.15, 'triangle'), i * 220)); }
  lapChime(best) { this.tone(best ? 1320 : 990, 0.25, 0.15, 'sine'); if (best) setTimeout(() => this.tone(1760, 0.3, 0.15), 120); }

  // Música procedural (synthwave suave)
  startMusic(intense = false) {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const bpm = intense ? 118 : 96, step = 60 / bpm / 2;
    const chords = [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 55]];
    let n = 0;
    const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
    const tick = () => {
      if (!this.musicOn) return;
      const t = this.ctx.currentTime + 0.05;
      const ch = chords[Math.floor(n / 16) % 4];
      // bajo
      if (n % 2 === 0) this.note(mtof(ch[0] - 12), step * 1.8, 0.16, 'sawtooth', 300, t);
      // arpegio
      this.note(mtof(ch[(n % 4)] + 12), step * 0.9, 0.05, 'square', 2200, t);
      // pad al inicio del compás
      if (n % 16 === 0) ch.forEach(m => this.note(mtof(m), step * 16, 0.035, 'sawtooth', 900, t));
      // percusión
      if (n % 4 === 0) this.kick(t);
      if (n % 4 === 2) this.hat(t, 0.05);
      if (n % 8 === 4) this.hat(t, 0.12, 1500);
      n++;
      this._musicTimer = setTimeout(tick, step * 1000);
    };
    tick();
  }
  stopMusic() { this.musicOn = false; clearTimeout(this._musicTimer); }
  note(f, dur, g, type, cutoff, t) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const fl = this.ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cutoff;
    const gn = this.ctx.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(g, t + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(fl); fl.connect(gn); gn.connect(this.musicBus); o.start(t); o.stop(t + dur + 0.05);
  }
  kick(t) { const o = this.ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15); const g = this.ctx.createGain(); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.25); }
  hat(t, g0, freq = 7000) { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = freq; const g = this.ctx.createGain(); g.gain.setValueAtTime(g0, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06); s.connect(f); f.connect(g); g.connect(this.musicBus); s.start(t, Math.random()); s.stop(t + 0.08); }
}

export const audio = new GameAudio();
