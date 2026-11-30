// ============================================================================
// IA de competición: sigue la línea ideal con persecución pura, perfil de
// velocidad física, adelantamientos por el lado libre, defensa, errores
// humanos según habilidad, rebufo y recuperación.
// ============================================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function skillFromRating(r) { return clamp(0.3 + (r - 700) / 1400 * 0.7, 0.25, 1.0); }

export class BotDriver {
  constructor(entry, track, opts = {}) {
    this.e = entry;            // {car: Vehicle, proj, progress, ...}
    this.track = track;
    this.skill = clamp(opts.skill ?? 0.6, 0, 1);
    this.aggr = opts.aggression ?? 0.5;
    this.rand = mulberry(opts.seed ?? 1234);
    this.profile = track.speedProfile(entry.car.spec);
    this.offsetBias = 0; this.targetBias = 0;
    this.mistake = 0; this.mistakeType = 0;
    this.stuckT = 0;
    this.noise = 0; this.noiseT = 0;
    this.pace = 0.82 + 0.17 * this.skill + (this.rand() - 0.5) * 0.02;
    this.brakeMargin = 1.0 + (1 - this.skill) * 0.12;
    this.lineSlop = (1 - this.skill) * 1.2;
    this.reactT = 0;
    this.catchup = opts.catchup ?? 0.5;
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
    this.wantRespawn = false;
  }

  lineOff(sv) {
    const t = this.track, N = t.N;
    const f = (((sv % t.length) + t.length) % t.length) / t.length * N;
    const i = Math.floor(f) % N, j = (i + 1) % N, k = f - Math.floor(f);
    return t.lineOff[i] * (1 - k) + t.lineOff[j] * k;
  }
  profAt(sv) {
    const t = this.track, N = t.N;
    const i = Math.floor((((sv % t.length) + t.length) % t.length) / t.length * N) % N;
    return this.profile[i];
  }

  update(dt, all, ctx) {
    const car = this.e.car, p = this.e.proj, t = this.track;
    const inp = this.input;
    const speed = Math.max(0, car.u);
    const sh = Math.sin(car.h), ch = Math.cos(car.h);
    const lim = t.halfWidth - 1.3;

    // ---- Errores humanos ocasionales ----
    this.noiseT -= dt;
    if (this.noiseT <= 0) { this.noiseT = 0.6 + this.rand() * 1.2; this.noise = (this.rand() - 0.5) * this.lineSlop; }
    if (this.mistake > 0) this.mistake -= dt;
    else if (ctx.racing && this.rand() < dt * (1 - this.skill) * 0.05) {
      this.mistake = 1.2 + this.rand() * 1.5; this.mistakeType = this.rand() < 0.6 ? 1 : 2; // 1=frenada tardía, 2=levantar
    }

    // ---- Tráfico: adelantar / defender / evitar ----
    let blockSpeed = Infinity;
    let wantBias = 0;
    let closestAhead = Infinity;
    for (const o of all) {
      if (o === this.e || o.finished && o !== this.e && false) continue;
      if (o === this.e) continue;
      let ds = o.progress - this.e.progress;
      if (ds < -12 || ds > 45) continue;
      const od = o.proj.d, myd = p.d;
      const lat = od - myd;
      if (ds > 0 && Math.abs(lat) < 2.6) {
        // auto delante en mi trayectoria
        const closing = speed - Math.max(0, o.car.u);
        if (ds < closestAhead) closestAhead = ds;
        if (ds < 30 && (closing > 0.5 || ds < 10)) {
          // elegir el lado con más espacio
          const leftRoom = lim - od, rightRoom = od + lim;
          const side = leftRoom > rightRoom ? 1 : -1;
          const room = Math.max(leftRoom, rightRoom);
          if (room > 3.0 && (this.aggr > 0.25 || closing > 3)) wantBias = clamp(od + side * 3.3 - this.lineOff(p.s + 20), -lim * 2, lim * 2);
          else blockSpeed = Math.min(blockSpeed, Math.max(0, o.car.u) + Math.max(0, ds - 7) * 0.6);
        }
        if (ds < 7 && Math.abs(lat) < 2.2) blockSpeed = Math.min(blockSpeed, Math.max(0, o.car.u) - 1 + ds * 0.3);
      }
      // lado a lado: mantener separación
      if (Math.abs(ds) < 6 && Math.abs(lat) < 2.6) {
        const push = (2.6 - Math.abs(lat)) * (lat > 0 ? -1 : 1);
        wantBias += push * 1.4;
      }
    }
    this.targetBias = wantBias;
    this.offsetBias += clamp(this.targetBias - this.offsetBias, -3.2 * dt, 3.2 * dt);
    if (Math.abs(this.targetBias) < 0.01) this.offsetBias *= 1 - Math.min(1, dt * 0.5);

    // ---- Dirección: persecución pura sobre la línea ideal ----
    const Ld = clamp(6 + speed * 0.42, 7, 38);
    const sT = p.s + Ld;
    const off = clamp(this.lineOff(sT) + this.offsetBias + this.noise, -lim, lim);
    const tp = t.pointAt(sT, off, this._tp || (this._tp = {}));
    const dx = tp.x - car.x, dz = tp.z - car.z;
    const fwd = dx * sh + dz * ch, left = dx * ch - dz * sh;
    const k = 2 * left / Math.max(1, fwd * fwd + left * left);
    const delta = Math.atan(k * car.L);
    const maxSteer = car.spec.maxSteer * car.steerMul / (1 + speed * speed / 900);
    // corrección de deriva
    const beta = Math.atan2(car.v, Math.max(speed, 3));
    let steer = (delta + beta * 0.35) / maxSteer;
    inp.steer = clamp(steer, -1, 1);

    // ---- Velocidad objetivo ----
    let pace = this.pace;
    if (ctx.catchupRef != null && this.catchup > 0) {
      const gap = this.e.progress - ctx.catchupRef;
      if (gap < -120) pace += 0.035 * this.catchup * Math.min(1, (-gap - 120) / 200);
      if (gap > 120) pace -= 0.03 * this.catchup * Math.min(1, (gap - 120) / 200);
    }
    if (this.mistake > 0 && this.mistakeType === 2) pace *= 0.9;
    const look = speed * 0.32 * this.brakeMargin + 3;
    let vT = Math.min(this.profAt(p.s + look), this.profAt(p.s + look * 0.5), this.profAt(p.s)) * pace;
    if (this.mistake > 0 && this.mistakeType === 1) vT = Math.max(vT, this.profAt(p.s) * pace * 1.08);
    // fuera de línea: más cauteloso
    const devi = Math.abs(p.d - this.lineOff(p.s) - this.offsetBias);
    if (devi > 2.5) vT *= 0.97;
    if (car.surfaceGrass) vT = Math.min(vT, 30);
    vT = Math.min(vT, blockSpeed);
    // rebufo cuando va detrás
    car.draft = closestAhead < 25 ? (1 - closestAhead / 25) * 0.8 : 0;

    if (!ctx.racing) { inp.throttle = 0; inp.brake = 1; inp.handbrake = 0; return inp; }
    const err = vT - speed;
    if (err > 0) {
      inp.throttle = clamp(0.35 + err * 0.25, 0, 1);
      inp.brake = 0;
    } else {
      inp.throttle = err > -1.5 ? 0.25 : 0;
      inp.brake = err < -1.5 ? clamp(-err * 0.16, 0, 1) : 0;
    }
    // tracción en salida de curva: si derrapa, levantar
    if (Math.abs(beta) > 0.16) inp.throttle *= 0.5;
    inp.handbrake = 0;

    // ---- Atascado ----
    if (speed < 2.5 && ctx.raceTime > 4) { this.stuckT += dt; if (this.stuckT > 2.8) { this.wantRespawn = true; this.stuckT = 0; } }
    else this.stuckT = 0;
    // marcha en dirección contraria
    const fwdDot = sh * p.tx + ch * p.tz;
    if (fwdDot < -0.2 && speed > 1) { this.stuckT += dt * 2; }
    return inp;
  }
}
