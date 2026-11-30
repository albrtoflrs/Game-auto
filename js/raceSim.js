// ============================================================================
// Simulación de carrera (sin render): parrilla, superficies, colisiones,
// vueltas, posiciones, daños, reaparición. Se usa igual en navegador y tests.
// ============================================================================
import { Vehicle, SURFACE, collideWalls, collideCars } from './physics.js';
import { BotDriver } from './ai.js';

export const DT = 1 / 120;

export class RaceSim {
  constructor(track, opts = {}) {
    this.track = track;
    this.laps = opts.laps ?? 3;
    this.entries = [];
    this.time = 0;          // tiempo de carrera desde la salida
    this.racing = false;
    this.acc = 0;
    this.gripMul = opts.gripMul ?? 1;
    this.sandRunoff = opts.sand ?? false;
    this.events = { impact: null, lap: null, finish: null, wreck: null, respawn: null };
    this.finishOrder = [];
    this.catchupRef = null;
  }

  addEntry(cfg) {
    const car = new Vehicle(cfg.spec, cfg.tune || {});
    car.gripMul = this.gripMul;
    if (cfg.assists) Object.assign(car.assists, cfg.assists);
    const e = {
      id: cfg.id, name: cfg.name, spec: cfg.spec, custom: cfg.custom, rating: cfg.rating,
      isPlayer: !!cfg.isPlayer, isBot: !!cfg.isBot, isRemote: !!cfg.isRemote,
      car, proj: { i: -1, s: 0, d: 0, y: 0, nx: 1, nz: 0, tx: 0, tz: 1, slope: 0 }, hint: -1,
      progress: 0, lastS: 0, lap: 0, lapsDone: 0, lapStart: 0, lapTimes: [], bestLap: Infinity, lastLap: 0,
      finished: false, finishTime: 0, position: 0, wrecked: 0, wrongWay: 0,
      input: { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, slot: this.entries.length,
      sector: 0, impactCooldown: 0, dnf: false
    };
    if (e.isBot) e.driver = new BotDriver(e, this.track, cfg.bot || {});
    this.entries.push(e);
    return e;
  }

  // Coloca la parrilla (escalonada de 2 en 2 detrás de la línea)
  placeGrid(order) {
    const t = this.track;
    const list = order || this.entries;
    list.forEach((e, k) => {
      const sv = t.length - 10 - k * 8.5;
      const d = (k % 2 === 0 ? 1 : -1) * Math.min(3.2, t.halfWidth - 2.2);
      const p = t.pointAt(sv, d);
      e.car.place(p.x, p.z, p.heading, p.y);
      e.hint = -1;
      this.project(e);
      e.progress = e.proj.s - t.length; e.lastS = e.proj.s;
      e.slot = k;
    });
  }

  project(e) {
    const t = this.track;
    t.project(e.car.x, e.car.z, e.hint, e.proj);
    e.hint = e.proj.i;
    e.car.y = e.proj.y;
  }

  surfaceFor(e) {
    const t = this.track, p = e.proj, hw = t.halfWidth;
    const half = e.spec.wid * 0.5;
    const sideSurf = (d, left) => {
      const ad = Math.abs(d);
      if (ad <= hw) return SURFACE.ASPHALT;
      const kerb = left ? t.kerbL[p.i] : t.kerbR[p.i];
      if (kerb && ad <= hw + 1.4) return SURFACE.KERB;
      if (ad <= hw + 0.6) return SURFACE.ASPHALT; // línea blanca exterior
      return this.sandRunoff ? SURFACE.SAND : SURFACE.GRASS;
    };
    const s = e._surf || (e._surf = { left: 0, right: 0, slope: 0 });
    s.left = sideSurf(p.d + half, p.d + half > 0);
    s.right = sideSurf(p.d - half, p.d - half > 0);
    // pendiente en la dirección de marcha
    const sh = Math.sin(e.car.h), ch = Math.cos(e.car.h);
    s.slope = p.slope * (sh * p.tx + ch * p.tz);
    e.car.onKerb = (s.left === SURFACE.KERB || s.right === SURFACE.KERB) ? 1 : 0;
    e.car.offTrack = (s.left >= 2 ? 0.5 : 0) + (s.right >= 2 ? 0.5 : 0);
    e.car.surfaceGrass = e.car.offTrack > 0;
    return s;
  }

  respawn(e) {
    const t = this.track;
    const sv = e.proj.s - 4;
    const p = t.pointAt(sv, Math.max(-t.halfWidth + 2, Math.min(t.halfWidth - 2, t.lineOff[e.proj.i] * 0.5)));
    e.car.place(p.x, p.z, p.heading, p.y);
    e.car.ghost = 2.5;
    e.car.frozen = false;
    e.wrecked = 0;
    e.hint = -1; this.project(e);
    // mantener progreso continuo
    let ds = e.proj.s - e.lastS;
    if (ds > t.length / 2) ds -= t.length; if (ds < -t.length / 2) ds += t.length;
    e.progress += ds; e.lastS = e.proj.s;
    if (e.driver) e.driver.wantRespawn = false;
    this.events.respawn && this.events.respawn(e);
  }

  step(frameDt) {
    this.acc += Math.min(frameDt, 0.1);
    let n = 0;
    while (this.acc >= DT && n < 14) { this.fixed(DT); this.acc -= DT; n++; }
    if (n >= 14) this.acc = 0;
  }

  fixed(dt) {
    const t = this.track;
    if (this.racing) this.time += dt;
    const ctx = { racing: this.racing, raceTime: this.time, catchupRef: this.catchupRef };
    const ents = this.entries;
    for (const e of ents) {
      if (e.isRemote) continue;
      if (e.wrecked > 0) {
        e.wrecked -= dt;
        e.car.vx *= 0.96; e.car.vz *= 0.96; e.car.w *= 0.95;
        e.car.x += e.car.vx * dt; e.car.z += e.car.vz * dt; e.car.h += e.car.w * dt;
        if (e.wrecked <= 0) this.respawn(e);
        continue;
      }
      let input = e.input;
      if (e.driver) {
        input = e.driver.update(dt, ents, ctx);
        if (e.driver.wantRespawn) { this.respawn(e); continue; }
      } else if (!this.racing || e.finished && e.isPlayer && false) {
        // jugador durante la cuenta atrás: puede revolucionar sin moverse
      }
      if (!this.racing && !e.finished) { e.car.frozen = true; } else e.car.frozen = false;
      if (e.finished && e.isPlayer) {
        // tras la meta: piloto automático suave
        input = e._auto || (e._auto = { steer: 0, throttle: 0, brake: 0.25, handbrake: 0 });
        const p = e.proj; input.steer = Math.max(-1, Math.min(1, -p.d * 0.06 + Math.atan2(Math.sin(Math.atan2(p.tx, p.tz) - e.car.h), Math.cos(Math.atan2(p.tx, p.tz) - e.car.h)) * 1.5));
        input.brake = e.car.u > 12 ? 0.3 : 0; input.throttle = e.car.u < 10 ? 0.3 : 0;
      }
      const surf = this.surfaceFor(e);
      e.car.step(dt, input, surf);
      this.project(e);
      const imp = collideWalls(e.car, e.proj, t.wallDist);
      if (imp > 0) this.onImpact(e, imp, null);
    }
    // colisiones entre autos
    for (let i = 0; i < ents.length; i++) {
      for (let k = i + 1; k < ents.length; k++) {
        const A = ents[i], B = ents[k];
        if (A.isRemote && B.isRemote) continue;
        if (A.wrecked > 0 && B.wrecked > 0) continue;
        let r;
        if (B.isRemote) r = collideCars(A.car, B.car, true);
        else if (A.isRemote) r = collideCars(B.car, A.car, true);
        else r = collideCars(A.car, B.car);
        if (r && r.impact > 0) {
          if (!A.isRemote) this.onImpact(A, r.impact, B, r);
          if (!B.isRemote) this.onImpact(B, r.impact, A, r);
        }
      }
    }
    // progreso y vueltas
    for (const e of ents) {
      if (e.impactCooldown > 0) e.impactCooldown -= dt;
      if (e.isRemote) continue;
      let ds = e.proj.s - e.lastS;
      if (ds > t.length / 2) ds -= t.length; else if (ds < -t.length / 2) ds += t.length;
      e.progress += ds; e.lastS = e.proj.s;
      // sentido contrario
      const fwdDot = Math.sin(e.car.h) * e.proj.tx + Math.cos(e.car.h) * e.proj.tz;
      e.wrongWay = (fwdDot < -0.3 && e.car.speed > 3) ? e.wrongWay + dt : 0;
      const lapIdx = Math.floor(e.progress / t.length); // 0 = primera vuelta en curso
      if (this.racing && !e.finished && lapIdx + 1 > e.lap) {
        if (e.lap >= 1) {
          const lt = this.time - e.lapStart;
          e.lapTimes.push(lt); e.lastLap = lt;
          const best = lt < e.bestLap; if (best) e.bestLap = lt;
          this.events.lap && this.events.lap(e, lt, best);
        }
        e.lap = lapIdx + 1; e.lapStart = this.time;
        if (e.lap > this.laps && !e.finished) {
          e.finished = true; e.finishTime = this.time; e.lap = this.laps;
          this.finishOrder.push(e);
          this.events.finish && this.events.finish(e);
        }
      }
    }
  }

  onImpact(e, impact, other, info) {
    if (impact < 2.5) return;
    if (e.invincible) { e.car.damage = 0; return; }
    const big = impact > 13;
    if (e.impactCooldown <= 0 || big) {
      const dmg = Math.max(0, impact - (other ? 5 : 6)) * (other ? 1.6 : 2.4);
      e.car.damage = Math.min(100, e.car.damage + dmg);
      if (e.car.damage > 45 && Math.abs(e.car.steerPull) < 0.001) e.car.steerPull = (Math.random() - 0.5) * 0.03;
      e.impactCooldown = 0.25;
      this.events.impact && this.events.impact(e, impact, other, info || { x: e.car.x, z: e.car.z });
      if (e.car.damage >= 100 && !e.wrecked) {
        e.wrecked = 2.6;
        e.car.damage = 55;
        this.events.wreck && this.events.wreck(e, impact);
      }
    }
  }

  standings() {
    const arr = this.entries.slice();
    arr.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return b.progress - a.progress;
    });
    arr.forEach((e, i) => e.position = i + 1);
    return arr;
  }
}
