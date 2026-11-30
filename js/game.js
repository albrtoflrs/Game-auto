// ============================================================================
// Carrera en ejecución: une simulación, render 3D, cámara, efectos, audio,
// HUD, fantasmas de contrarreloj y sincronización online.
// ============================================================================
import * as THREE from 'three';
import { CARS, TRACKS } from './config.js';
import { TrackData } from './trackData.js';
import { RaceSim } from './raceSim.js';
import { World } from './world.js';
import { buildCar } from './carModel.js';
import { Effects } from './effects.js';
import { Hud, fmtTime } from './hud.js';
import { audio } from './audio.js';
import { input } from './input.js';
import { store } from './storage.js';
import { BotDriver } from './ai.js';

const trackCache = {};
export function getTrack(id) { return trackCache[id] || (trackCache[id] = new TrackData(TRACKS[id])); }

const CAM_NAMES = ['Persecución', 'Persecución lejana', 'Capó', 'Cabina'];

export class Race {
  constructor(app, cfg) {
    this.app = app; this.cfg = cfg;
    this.settings = store.settings;
    this.q = app.qualityLevel;
    this.track = getTrack(cfg.trackId);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, innerWidth / innerHeight, 0.08, 5000);
    this.state = 'intro'; this.t = 0; this.timeScale = 1; this.slowmo = 0;
    this.camMode = this.settings.camera || 0;
    this.shake = 0;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.camHeading = 0;
    this.visuals = new Map();
    this.paused = false;
    this.net = cfg.net || null;
    this.remoteBuf = new Map();
    this.sendT = 0;
    this.finishedAt = 0;
  }

  async build(progress) {
    const cfg = this.cfg, t = this.track;
    progress(0.15);
    const rain = cfg.weather === 'rain';
    this.world = new World(this.app.renderer, this.scene, t, { time: cfg.time, rain, quality: this.q, shadows: this.settings.shadows });
    progress(0.55);
    await new Promise(r => setTimeout(r, 0));
    this.sim = new RaceSim(t, { laps: cfg.mode === 'timetrial' ? 999 : cfg.laps, gripMul: rain ? 0.8 : 1, sand: t.def.theme === 'desert' });
    this.sim.catchupRef = null;
    const assists = { abs: this.settings.abs, tcs: this.settings.tcs, esc: this.settings.esc, autoGear: this.settings.autoGear, steerAssist: this.settings.steerAssist };
    // Entradas: el orden define la parrilla
    for (const d of cfg.grid) {
      const e = this.sim.addEntry({
        id: d.id, name: d.name, spec: CARS[d.carId], tune: d.tune, custom: d.custom, rating: d.rating,
        isPlayer: d.isPlayer, isBot: d.isBot && !d.remote, isRemote: !!d.remote,
        assists: d.isPlayer ? assists : null,
        bot: d.isBot ? { skill: d.skill, seed: d.seed, aggression: d.aggression ?? 0.5, catchup: cfg.mode === 'ranked' ? 0.15 : this.settings.catchup } : null
      });
      e.isHuman = !!d.isHuman; e.carId = d.carId;
      if (e.driver && d.paceScale) e.driver.pace *= d.paceScale;
      if (e.driver && store.profile.cheats.unlocked && store.profile.cheats.slowBots) e.driver.pace *= 0.86;
      if (d.isPlayer) this.player = e;
      const vis = buildCar(d.carId, d.custom, { lod: (d.isPlayer || this.q >= 2) ? 'high' : 'low', headlights: d.isPlayer && (cfg.time === 'night' || rain) });
      vis.root.traverse(o => { if (o.isMesh && o !== vis.shadow) o.castShadow = (d.isPlayer || this.q >= 3) && o.castShadow; });
      this.scene.add(vis.root);
      vis.setHeadlights(cfg.time !== 'day' || rain);
      this.visuals.set(e, vis);
    }
    progress(0.8);
    this.sim.placeGrid();
    this.effects = new Effects(this.scene, this.q);
    this.effects.setViewport(innerHeight);
    this.hud = new Hud();
    const best = store.profile.best[cfg.trackId]?.lap ?? Infinity;
    this.hud.setup(t, this.sim.entries, this.player, { minimap: this.settings.minimap, units: this.settings.units, bestLap: best, timeTrial: cfg.mode === 'timetrial' });
    // Fantasma
    if (cfg.mode === 'timetrial' && this.settings.ghost) this.loadGhost();
    this.recording = []; this.recT = 0;
    this.buildCockpit();
    this.applyCheats();
    this.bindEvents();
    // Cámara inicial
    const p = this.player.car;
    this.camHeading = p.h;
    this.camPos.set(p.x - Math.sin(p.h) * 30, p.y + 15, p.z - Math.cos(p.h) * 30);
    this.camera.position.copy(this.camPos);
    if (this.net) this.bindNet();
    progress(1);
  }

  buildCockpit() {
    const vis = this.visuals.get(this.player);
    const g = new THREE.Group();
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.8 });
    const H = this.player.spec.hgt;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.42), dashMat);
    dash.position.set(0, H * 0.66, 0.62); dash.rotation.x = 0.12; g.add(dash);
    const wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.02, 8, 24), new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.6 }));
    wheel.add(rim);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.04), new THREE.MeshStandardMaterial({ color: 0x222, metalness: 0.6 }));
    wheel.add(hub);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.05), new THREE.MeshBasicMaterial({ color: 0x29e0ff }));
    scr.position.z = -0.025; scr.rotation.y = Math.PI; wheel.add(scr);
    wheel.position.set(0.36, H * 0.64, 0.28); wheel.rotation.x = -0.45;
    g.add(wheel);
    g.visible = false; vis.body.add(g);
    this.cockpit = g; this.steeringWheel = wheel;
  }

  bindEvents() {
    const sim = this.sim;
    sim.events.impact = (e, imp, other, info) => {
      const vis = this.visuals.get(e); if (!vis) return;
      const near = this.distToCam(e.car) < 60;
      if (imp > 4 && near) this.effects.sparksAt(info.x, e.car.y, info.z, e.car.vx, e.car.vz, Math.min(30, Math.floor(imp * 1.5)));
      const side = Math.sign((info.x - e.car.x) * Math.cos(e.car.h) - (info.z - e.car.z) * Math.sin(e.car.h)) || 1;
      if (imp > 7) vis.crash(imp, -side);
      if (imp > 9 && e.spec && vis.spoilerMesh && vis.spoilerMesh.visible && e.car.damage > 60 && Math.random() < 0.5) {
        vis.spoilerMesh.visible = false;
        this.effects.debris.spawn(e.car.x, e.car.y + 0.6, e.car.z, e.car.vx, e.car.vz, 0x111111, 3, e.car.y);
      }
      if (e === this.player) {
        audio.crash(imp); input.buzz(Math.min(200, imp * 10));
        this.shake = Math.min(1.4, this.shake + imp * 0.05);
        if (imp > 13) {
          this.flash(); this.slowmo = 0.9;
          this.effects.debris.spawn(info.x, e.car.y, info.z, e.car.vx, e.car.vz, new THREE.Color(e.custom.paint).getHex(), 8, e.car.y);
          this.hud.message('¡IMPACTO!', `Daños ${Math.round(e.car.damage)}%`, '#ff6b81');
        }
        if (this.net) this.net.send({ t: 'evt', k: 'imp', id: e.id, x: info.x, z: info.z, i: imp });
      } else if (near && imp > 6) {
        const d = this.distToCam(e.car);
        audio.burst(0.2, 1200, Math.min(0.5, imp / 30) * Math.max(0, 1 - d / 60));
        if (imp > 13) this.effects.debris.spawn(info.x, e.car.y, info.z, e.car.vx, e.car.vz, new THREE.Color(e.custom.paint).getHex(), 5, e.car.y);
      }
    };
    sim.events.wreck = (e, imp) => {
      const vis = this.visuals.get(e);
      const near = this.distToCam(e.car) < 90;
      if (near) {
        this.effects.explosion(e.car.x, e.car.y, e.car.z, new THREE.Color(e.custom.paint).getHex(), e.car.vx, e.car.vz, e.car.y);
        vis.crashV[0] += (Math.random() < 0.5 ? -1 : 1) * 14; vis.crashV[1] += 4;
        if (vis.spoilerMesh) vis.spoilerMesh.visible = false;
      }
      e.burnT = 2.4;
      if (e === this.player) {
        this.slowmo = 1.6; this.flash(true); audio.crash(30); input.buzz([80, 40, 160]);
        this.hud.message('¡ACCIDENTE!', 'Reaparición en 2 s', '#ff2d55'); this.shake = 2;
      } else if (near) { audio.crash(18); this.hud.message(`${e.name} ha chocado`, '', '#ffcc33'); }
    };
    sim.events.respawn = (e) => {
      const vis = this.visuals.get(e);
      vis.crashRoll = vis.crashPitch = 0; vis.crashV[0] = vis.crashV[1] = 0;
      vis.setGhost(true); e.ghostVis = true;
      this.effects.skids.cut(e.id + 'L'); this.effects.skids.cut(e.id + 'R');
      if (e === this.player) input.reset();
    };
    sim.events.lap = (e, lt, best) => {
      if (e !== this.player) return;
      const rec = store.profile.best[this.cfg.trackId];
      const record = !rec || lt < rec.lap;
      if (record) { store.profile.best[this.cfg.trackId] = { lap: lt, car: this.player.carId }; store.save(); }
      audio.lapChime(best || record);
      if (this.cfg.mode === 'timetrial') {
        const gap = this.ghostLap ? lt - this.ghostLap : null;
        this.hud.message(record ? '¡RÉCORD!' : fmtTime(lt), gap != null ? `${gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(3)} vs fantasma` : '', record ? '#ffcc33' : '');
        if (record) this.saveGhost(lt);
        this.recording = [];
      } else {
        const remaining = this.sim.laps - e.lapTimes.length;
        if (remaining === 1) this.hud.message('ÚLTIMA VUELTA', best ? `Vuelta rápida ${fmtTime(lt)}` : fmtTime(lt), '#ffcc33');
        else if (remaining > 1) this.hud.message(fmtTime(lt), best ? 'Mejor vuelta personal' : `Vuelta ${e.lapTimes.length + 1}/${this.sim.laps}`, best ? '#2ee59d' : '');
      }
    };
    sim.events.finish = (e) => {
      if (e === this.player) {
        this.state = 'finished'; this.finishedAt = this.t;
        const pos = this.sim.standings().indexOf(e) + 1;
        this.hud.message(pos === 1 ? '¡VICTORIA!' : `P${pos}`, '¡Bandera a cuadros!', pos === 1 ? '#ffcc33' : '#fff');
        if (pos === 1) audio.win();
        if (this.net) this.net.send({ t: 'fin', id: e.id, time: e.finishTime, best: e.bestLap });
        if (this.net && this.net.isHost) this.hostFinish(e.id, e.finishTime, e.bestLap);
      }
    };
  }

  flash(big) {
    const f = document.getElementById('impact-flash');
    f.classList.remove('hit'); void f.offsetWidth; f.classList.add('hit');
  }
  distToCam(car) { return Math.hypot(car.x - this.camera.position.x, car.z - this.camera.position.z); }

  // ---------------- Cuenta atrás ----------------
  start() {
    this.state = 'intro'; this.t = 0;
    audio.startEngine(!!this.player.spec.ev, this.player.spec.body === 'muscle' ? 8 : this.player.spec.id === 'kaiser' ? 12 : 8);
    this.world.setStartLights(0);
    document.body.classList.add('racing');
    this.introDur = this.cfg.mode === 'timetrial' ? 1.5 : 3.0;
    this.lightsOutAt = this.introDur + 5 * 0.85 + 0.4 + Math.random() * 0.8;
    if (this.net) {
      // salida sincronizada por reloj compartido
      const now = this.net.now();
      this.lightsOutAt = this.lightsOutAtFixed();
      this.t = this.lightsOutAt - (this.cfg.startAt - now) / 1000;
    }
    this.lastLights = -1;
    this.player.car.onShift = (d) => { if (d > 0) { this.player.car._shifted = true; audio.shift(); } };
  }
  lightsOutAtFixed() { return this.introDur + 5 * 0.85 + 0.6; }

  updateCountdown() {
    if (this.state !== 'intro' && this.state !== 'lights') return;
    if (this.t >= this.introDur && this.state === 'intro') this.state = 'lights';
    if (this.state !== 'lights') return;
    const n = Math.min(5, Math.floor((this.t - this.introDur) / 0.85) + 1);
    if (n !== this.lastLights && this.t < this.lightsOutAt) {
      this.lastLights = n; this.world.setStartLights(n); audio.beep(false);
      this.hud.countdown(n >= 3 ? String(6 - n) : null);
    }
    if (this.t >= this.lightsOutAt) {
      this.state = 'racing'; this.sim.racing = true; this.world.setStartLights(0, true);
      this.hud.countdown('¡YA!'); audio.beep(true); input.buzz(60);
      setTimeout(() => this.hud.countdown(null), 900);
      setTimeout(() => this.world && this.world.setStartLights(0), 3000);
    }
  }

  // ---------------- Bucle principal ----------------
  update(rdt) {
    if (this.paused && !this.net) { audio.update(this.player.car, null); return; }
    let dt = Math.min(rdt, 0.05);
    if (this.slowmo > 0) { this.slowmo -= rdt; this.timeScale += (0.28 - this.timeScale) * Math.min(1, rdt * 10); }
    else this.timeScale += (1 - this.timeScale) * Math.min(1, rdt * 4);
    dt *= this.timeScale;
    this.t += dt;
    this.updateCountdown();

    const p = this.player, car = p.car;
    const inp = input.update(rdt, Math.abs(car.u));
    if (!p.finished) {
      p.input.steer = inp.steer; p.input.throttle = inp.throttle; p.input.brake = inp.brake; p.input.handbrake = inp.handbrake;
      // piloto asistido (panel de trucos): mezcla tu conducción con la de un piloto perfecto
      if (this.autoDriver && this.state === 'racing' && p.wrecked <= 0) {
        const a = this.autoPilot;
        const bi = this.autoDriver.update(rdt, this.sim.entries, { racing: true, raceTime: this.sim.time, catchupRef: null });
        this.autoDriver.wantRespawn = false;
        p.input.steer = Math.max(-1, Math.min(1, inp.steer * (1 - a) + bi.steer * a));
        p.input.throttle = Math.min(1, inp.throttle * (1 - a) + bi.throttle * a);
        p.input.brake = Math.max(inp.brake * (1 - a * 0.5), bi.brake * a);
      }
    }
    // rebufo del jugador
    let draft = 0;
    for (const e of this.sim.entries) {
      if (e === p) continue;
      const ds = e.progress - p.progress;
      if (ds > 2 && ds < 28 && Math.abs(e.proj.d - p.proj.d) < 2.4) draft = Math.max(draft, 1 - ds / 28);
    }
    car.draft = draft;
    if (this.cfg.mode !== 'timetrial') this.sim.catchupRef = p.progress;
    // remotos (online)
    if (this.net) this.updateRemotes();
    this.sim.step(dt);
    if (this.net) this.netSend(rdt);
    // fantasma: grabar
    if (this.cfg.mode === 'timetrial' && this.sim.racing) {
      this.recT += dt;
      if (this.recT >= 0.05) { this.recT = 0; this.recording.push([+(this.sim.time - p.lapStart).toFixed(3), +car.x.toFixed(2), +car.z.toFixed(2), +car.h.toFixed(3)]); }
    }
    this.syncVisuals(dt);
    this.updateCamera(rdt);
    this.effects.update(dt);
    this.world.update(this.t, dt, this.camera.position);
    if (this.world.sun && this.q >= 1) this.world.updateShadow(car.x, car.y, car.z);
    const standings = this.sim.standings();
    this.hud.update(rdt, this.sim, standings, this.settings.showFps ? this.app.fpsText : null);
    // audio de rival más cercano
    let near = null, nd = 1e9;
    for (const e of this.sim.entries) { if (e === p) continue; const d = Math.hypot(e.car.x - car.x, e.car.z - car.z); if (d < nd) { nd = d; near = e; } }
    audio.update(car, near ? { rpm: near.car.rpm, throttle: near.car.throttle || 0.6, vol: Math.max(0, 1 - nd / 40) * 0.5 } : null);
    // fin de carrera (solo)
    if (this.state === 'finished' && !this.net && this.t - this.finishedAt > 4.5 && !this.resultsShown) {
      this.resultsShown = true; this.app.onRaceEnd(this.buildResults());
    }
    if (this.net && this.state === 'finished' && !this.resultsShown && this.t - this.finishedAt > 2 && !this.waitMsg) {
      this.waitMsg = true; this.hud.message('Esperando al resto…', '', '#29e0ff');
    }
    if (this.net && this.net.isHost && this.hostFinishes && !this.resultsShown) this.hostCheckEnd();
  }

  syncVisuals(dt) {
    const fx = this.effects;
    const rain = this.cfg.weather === 'rain';
    for (const [e, vis] of this.visuals) {
      const c = e.car;
      c._slopeVis = e.proj.slope * (Math.sin(c.h) * e.proj.tx + Math.cos(c.h) * e.proj.tz);
      vis.sync(c, dt);
      if (e.ghostVis && c.ghost <= 0) { vis.setGhost(false); e.ghostVis = false; }
      if (e === this.player) this.steeringWheel.rotation.z = -c.steer * 4;
      const dcam = this.distToCam(c);
      if (dcam > 120) continue;
      // posiciones de ruedas traseras
      const sh = Math.sin(c.h), ch = Math.cos(c.h);
      const hb = c.spec.b * 0.92, ht = c.spec.wid * 0.42;
      const rlx = c.x - sh * hb + ch * ht, rlz = c.z - ch * hb - sh * ht;
      const rrx = c.x - sh * hb - ch * ht, rrz = c.z - ch * hb + sh * ht;
      const speed = Math.abs(c.u);
      const slip = Math.max(0, c.slipR - 0.11) * 3 + c.wheelspin + c.lockup + (c.handbrake && speed > 5 ? 0.6 : 0);
      if (this.settings.particles !== false) {
        if (slip > 0.25 && speed > 2 && !c.offTrack && !rain) { fx.tireSmoke(rlx, c.y, rlz, c.vx, c.vz, Math.min(1, slip), false); fx.tireSmoke(rrx, c.y, rrz, c.vx, c.vz, Math.min(1, slip), false); }
        if (c.offTrack && speed > 4) { const sand = this.track.def.theme === 'desert'; fx.tireSmoke(rlx, c.y, rlz, c.vx, c.vz, Math.min(1, speed / 25), true, sand ? [0.8, 0.68, 0.45] : [0.42, 0.36, 0.26]); }
        if (rain && speed > 15) fx.tireSmoke(rlx, c.y, rlz, c.vx * 0.6, c.vz * 0.6, Math.min(0.9, speed / 60), true, [0.75, 0.78, 0.82]);
        if (c.damage > 50) fx.engineSmoke(c.x + sh * c.spec.a * 0.6, c.y, c.z + ch * c.spec.a * 0.6, (c.damage - 50) / 50);
        if (e.burnT > 0) { e.burnT -= dt; fx.fireAt(c.x, c.y, c.z, 1); fx.engineSmoke(c.x, c.y, c.z, 1); }
      }
      // marcas de frenada
      const mark = (slip > 0.35 || c.lockup > 0.2) && !c.offTrack && speed > 3;
      if (mark) {
        const lx = ch, lz = -sh;
        fx.skids.add(e.id + 'L', rlx, c.y + 0.045, rlz, lx, lz, Math.min(1, slip));
        fx.skids.add(e.id + 'R', rrx, c.y + 0.045, rrz, lx, lz, Math.min(1, slip));
      } else { fx.skids.cut(e.id + 'L'); fx.skids.cut(e.id + 'R'); }
      // petardeo al cambiar
      if (e === this.player && c._shifted) { c._shifted = false; if (Math.random() < 0.6 && !c.spec.ev) { fx.backfire(c.x - sh * (c.spec.len / 2 + 0.1), c.y + 0.3, c.z - ch * (c.spec.len / 2 + 0.1), sh, ch); audio.backfire(); } }
    }
    if (this.ghostVis) this.updateGhost();
  }

  updateCamera(dt) {
    const p = this.player, c = p.car, cam = this.camera;
    const vis = this.visuals.get(p);
    const sh = Math.sin(c.h), ch = Math.cos(c.h);
    const speed = Math.abs(c.u);
    let mode = this.camMode;
    const lookBack = input.lookBack;
    if (this.state === 'intro') {
      // vuelo cinematográfico sobre la parrilla
      const k = Math.max(0, Math.min(1, this.t / this.introDur));
      const e = k * k * (3 - 2 * k);
      const ang = c.h + Math.PI * (1.2 - e * 1.2);
      const dist = 26 - e * 20, hgt = 14 - e * 11.6;
      cam.position.set(c.x + Math.sin(ang) * -dist, c.y + hgt, c.z + Math.cos(ang) * -dist);
      cam.lookAt(c.x, c.y + 0.8, c.z);
      this.camPos.copy(cam.position); this.camHeading = c.h;
      this.cockpit.visible = false;
      return;
    }
    if (this.state === 'finished' && this.t - this.finishedAt > 1.2) {
      const a = (this.t - this.finishedAt) * 0.35 + c.h;
      cam.position.lerp(new THREE.Vector3(c.x + Math.sin(a) * 9, c.y + 2.6, c.z + Math.cos(a) * 9), Math.min(1, dt * 2));
      cam.lookAt(c.x, c.y + 0.7, c.z);
      cam.fov += (55 - cam.fov) * Math.min(1, dt * 2); cam.updateProjectionMatrix();
      this.cockpit.visible = false; vis.root.visible = true;
      return;
    }
    // rumbo suavizado para ver derrapes
    let dh = c.h - this.camHeading; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    this.camHeading += dh * Math.min(1, dt * (mode >= 2 ? 30 : 5.5));
    const hh = lookBack ? this.camHeading + Math.PI : this.camHeading;
    const fx = Math.sin(hh), fz = Math.cos(hh);
    this.cockpit.visible = mode === 3 && !lookBack;
    let target;
    if (mode <= 1 || lookBack) {
      const dist = (mode === 1 ? 8.8 : 6.2) + speed * 0.025;
      const hgt = (mode === 1 ? 3.1 : 2.15) + speed * 0.004;
      target = new THREE.Vector3(c.x - fx * dist, c.y + hgt, c.z - fz * dist);
      // evitar que la cámara atraviese el terreno
      if (this.world.terrainHeight) target.y = Math.max(target.y, this.track.project(target.x, target.z, p.proj.i, {}).y + 1.2);
      const k = 1 - Math.exp(-dt * 12);
      this.camPos.lerp(target, k);
      cam.position.copy(this.camPos);
      this.camLook.set(c.x + fx * 4, c.y + 0.9, c.z + fz * 4);
      cam.lookAt(this.camLook);
    } else {
      const H = p.spec.hgt;
      const fwdOff = mode === 2 ? 0.35 : -0.22, up = mode === 2 ? H * 1.05 : H * 0.84, side = mode === 3 ? 0.36 : 0;
      vis.body.updateWorldMatrix(true, false);
      const v = new THREE.Vector3(side, up, fwdOff).applyMatrix4(vis.body.matrixWorld);
      cam.position.copy(v); this.camPos.copy(v);
      const look = new THREE.Vector3(side, up - 0.9, 30).applyMatrix4(vis.body.matrixWorld);
      cam.lookAt(look);
    }
    // sacudida
    if (this.shake > 0.01 || c.onKerb || c.offTrack) {
      const s = this.shake * 0.25 * this.settings.shake + (c.onKerb ? 0.012 : 0) * Math.min(1, speed / 30) + (c.offTrack ? 0.03 : 0) * Math.min(1, speed / 20);
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-dt * 4);
    }
    const fovT = this.settings.fov + Math.min(22, speed * 0.2) * (mode >= 2 ? 0.6 : 1);
    cam.fov += (fovT - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
    vis.root.visible = true;
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % 4;
    store.settings.camera = this.camMode; store.save();
    this.app.toast('Cámara: ' + CAM_NAMES[this.camMode]);
  }
  shift(d) { const c = this.player.car; if (!c.assists.autoGear) c.manualShift = d; }
  requestRespawn() {
    const p = this.player;
    if (this.state !== 'racing' || p.finished || p.wrecked > 0) return;
    if (p.car.speed > 6 && !(store.profile.cheats.unlocked && store.profile.cheats.freeRespawn)) { this.app.toast('Reduce la velocidad para reaparecer'); return; }
    this.sim.respawn(p);
  }

  // ---------------- Panel de trucos ----------------
  applyCheats() {
    const p = this.player; if (!p) return;
    const on = store.profile.cheats.unlocked;
    const ch = on ? store.profile.cheats : { power: 1, brakes: 1, grip: 1, noCollide: false, invincible: false, autopilot: 0, line: false };
    const c = p.car;
    if (this._baseGrip == null) this._baseGrip = c.gripMul;
    c.powerMul = ch.power; c.brakeMul = ch.brakes; c.gripMul = this._baseGrip * ch.grip; c.noCollide = !!ch.noCollide;
    p.invincible = !!ch.invincible; if (p.invincible) c.damage = 0;
    this.autoPilot = ch.autopilot / 100;
    if (this.autoPilot > 0 && !this.autoDriver) this.autoDriver = new BotDriver(p, this.track, { skill: 1, seed: 7, aggression: 0.7, catchup: 0 });
    if (this.autoPilot <= 0) this.autoDriver = null;
    if (ch.line && !this.lineMesh) this.buildRacingLineMesh();
    if (this.lineMesh) this.lineMesh.visible = !!ch.line;
  }
  buildRacingLineMesh() {
    const t = this.track, N = t.N, prof = t.speedProfile(this.player.spec);
    const pos = [], col = [], idx = [];
    for (let k = 0; k <= N; k++) {
      const i = k % N, j = (i + 1) % N;
      let dx = t.lineX[j] - t.lineX[i], dz = t.lineZ[j] - t.lineZ[i]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const y = t.py[i] + 0.06, w = 0.45;
      pos.push(t.lineX[i] + dz * w, y, t.lineZ[i] - dx * w, t.lineX[i] - dz * w, y, t.lineZ[i] + dx * w);
      // rojo = frenar, amarillo = mantener, verde = acelerar
      const ahead = prof[(i + 6) % N] - prof[i];
      const c = ahead < -0.6 ? [1, 0.15, 0.2] : ahead < 0.25 ? [1, 0.8, 0.1] : [0.15, 1, 0.45];
      col.push(...c, ...c);
      if (k > 0) { const b = (k - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.renderOrder = 2; this.scene.add(m); this.lineMesh = m;
  }

  // ---------------- Fantasma ----------------
  loadGhost() {
    const g = store.loadGhost(this.cfg.trackId);
    if (!g || !g.samples?.length) return;
    this.ghost = g; this.ghostLap = g.lap;
    const vis = buildCar(g.car || 'vortex', { ...store.profile.custom[g.car || 'vortex'], paint: '#29e0ff', finish: 'gloss', livery: 'none', underglow: 'off' }, { lod: 'low' });
    vis.setGhost(true); vis.shadow.visible = false;
    this.scene.add(vis.root); this.ghostVis = vis;
  }
  updateGhost() {
    const g = this.ghost, vis = this.ghostVis, p = this.player;
    if (!this.sim.racing) { const s = g.samples[0]; vis.root.position.set(s[1], p.car.y, s[2]); vis.root.rotation.y = s[3]; return; }
    const lt = this.sim.time - p.lapStart;
    const arr = g.samples;
    let lo = 0, hi = arr.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (arr[mid][0] <= lt) lo = mid; else hi = mid; }
    const a = arr[lo], b = arr[hi]; const k = b[0] > a[0] ? Math.min(1, Math.max(0, (lt - a[0]) / (b[0] - a[0]))) : 0;
    const x = a[1] + (b[1] - a[1]) * k, z = a[2] + (b[2] - a[2]) * k;
    let dh = b[3] - a[3]; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    const pr = this.track.project(x, z, -1, {});
    vis.root.position.set(x, pr.y, z); vis.root.rotation.y = a[3] + dh * k;
    vis.root.visible = lt < g.lap + 0.5;
  }
  saveGhost(lap) {
    if (this.recording.length < 10) return;
    store.saveGhost(this.cfg.trackId, { lap, car: this.player.carId, samples: this.recording });
    this.ghost = { lap, car: this.player.carId, samples: this.recording.slice() }; this.ghostLap = lap;
    if (!this.ghostVis) { this.loadGhostFrom(this.ghost); }
  }
  loadGhostFrom(g) {
    const vis = buildCar(g.car, { ...store.profile.custom[g.car], paint: '#29e0ff', finish: 'gloss', livery: 'none', underglow: 'off' }, { lod: 'low' });
    vis.setGhost(true); vis.shadow.visible = false; this.scene.add(vis.root); this.ghostVis = vis;
  }

  // ---------------- Resultados ----------------
  buildResults() {
    const sim = this.sim, L = this.track.length;
    const st = sim.standings();
    // estimar tiempos de los que no han terminado
    const rows = st.map(e => {
      let time = e.finishTime, est = false;
      if (!e.finished) {
        const remaining = sim.laps * L - e.progress;
        const avg = Math.max(15, e.progress > 50 ? e.progress / Math.max(1, sim.time) : 30);
        time = sim.time + remaining / avg; est = true;
      }
      return { id: e.id, name: e.name, carId: e.carId, custom: e.custom, isPlayer: e.isPlayer, isHuman: e.isHuman || e.isPlayer, rating: e.rating, time, est, bestLap: e.bestLap, dnf: false };
    });
    rows.sort((a, b) => a.time - b.time);
    rows.forEach((r, i) => r.place = i + 1);
    return { mode: this.cfg.mode, trackId: this.cfg.trackId, laps: sim.laps, rows, player: rows.find(r => r.isPlayer), cfg: this.cfg };
  }

  // ---------------- Online ----------------
  bindNet() {
    const net = this.net;
    net.on('state', (m) => this.pushRemote(m.s));
    net.on('bots', (m) => { for (const s of m.b) this.pushRemote(s); });
    net.on('evt', (m) => {
      if (m.k === 'imp') { const e = this.sim.entries.find(x => x.id === m.id); if (e) this.effects.sparksAt(m.x, e.car.y, m.z, 0, 0, Math.min(25, m.i)); }
    });
    net.on('finish', (m) => { if (net.isHost) this.hostFinish(m.id, m.time, m.best); });
    net.on('results', (m) => {
      if (this.resultsShown || !Array.isArray(m.rows)) return;
      const known = new Map(this.sim.entries.map(e => [e.id, e]));
      const rows = m.rows.filter(r => known.has(r.id)).map(r => { const e = known.get(r.id); return { id: e.id, name: e.name, carId: e.carId, custom: e.custom, isHuman: e.isHuman || e.isPlayer, rating: e.rating, time: Number.isFinite(r.time) ? r.time : null, est: !!r.est, bestLap: Number.isFinite(r.bestLap) ? r.bestLap : null, dnf: !!r.dnf, place: r.place | 0 }; });
      this.resultsShown = true; this.app.onRaceEnd(this.netResults(rows));
    });
    net.on('left', (id) => { const e = this.sim.entries.find(x => x.id === id); if (e) { e.dnf = true; this.app.toast(`${e.name} se ha desconectado`, 'err'); if (net.isHost) this.hostFinish(id, Infinity, Infinity, true); } });
    net.on('hostLeft', () => { this.app.toast('El anfitrión se ha desconectado', 'err'); if (!this.resultsShown) { this.resultsShown = true; this.app.onRaceEnd(this.buildResults()); } });
    if (net.isHost) {
      this.hostFinishes = new Map();
      this.humans = this.sim.entries.filter(e => e.isHuman || e.isPlayer).map(e => e.id);
    }
  }
  pushRemote(s) {
    // s = [id, t, x, z, h, vx, vz, w, steer, rpm, thr, brk, progress, lap, fin, ftime, dmg, wrecked, u, best]
    let buf = this.remoteBuf.get(s[0]);
    if (!buf) { buf = []; this.remoteBuf.set(s[0], buf); }
    buf.push(s); if (buf.length > 12) buf.shift();
  }
  updateRemotes() {
    const now = this.net.now() - 110;
    for (const e of this.sim.entries) {
      if (!e.isRemote) continue;
      const buf = this.remoteBuf.get(e.id); if (!buf || !buf.length) continue;
      let a = buf[0], b = buf[buf.length - 1];
      for (let i = 0; i < buf.length - 1; i++) if (buf[i][1] <= now && buf[i + 1][1] >= now) { a = buf[i]; b = buf[i + 1]; break; }
      let k = b[1] > a[1] ? (now - a[1]) / (b[1] - a[1]) : 0;
      const c = e.car;
      if (now > b[1]) { // extrapolar
        const ex = Math.min(0.25, (now - b[1]) / 1000);
        a = b; k = 0;
        c.x = b[2] + b[5] * ex; c.z = b[3] + b[6] * ex; c.h = b[4] + b[7] * ex;
      } else {
        k = Math.max(0, Math.min(1, k));
        c.x = a[2] + (b[2] - a[2]) * k; c.z = a[3] + (b[3] - a[3]) * k;
        let dh = b[4] - a[4]; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
        c.h = a[4] + dh * k;
      }
      const s = b;
      c.vx = s[5]; c.vz = s[6]; c.w = s[7]; c.steer = s[8]; c.rpm = s[9]; c.throttle = s[10]; c.brake = s[11];
      c.u = s[18]; c.wheelRot += c.u / c.spec.wheelR * (1 / 60);
      e.progress = s[12]; e.lap = s[13]; e.finished = !!s[14]; e.finishTime = s[15]; c.damage = s[16]; e.wrecked = s[17]; e.bestLap = s[19] || Infinity;
      e.hint = -1; this.sim.project(e);
    }
  }
  packState(e) {
    const c = e.car;
    return [e.id, Math.round(this.net.now()), +c.x.toFixed(2), +c.z.toFixed(2), +c.h.toFixed(4), +c.vx.toFixed(2), +c.vz.toFixed(2), +c.w.toFixed(3), +c.steer.toFixed(3), Math.round(c.rpm), +(c.throttle || 0).toFixed(2), +(c.brake || 0).toFixed(2), +e.progress.toFixed(1), e.lap, e.finished ? 1 : 0, +e.finishTime.toFixed(3), Math.round(c.damage), e.wrecked > 0 ? 1 : 0, +c.u.toFixed(2), isFinite(e.bestLap) ? +e.bestLap.toFixed(3) : 0];
  }
  netSend(dt) {
    this.sendT += dt;
    if (this.sendT < 1 / 20) return;
    this.sendT = 0;
    this.net.send({ t: 'st', s: this.packState(this.player) });
    if (this.net.isHost) {
      const bots = this.sim.entries.filter(e => e.isBot && !e.isRemote).map(e => this.packState(e));
      if (bots.length) this.net.sendAll({ t: 'bots', b: bots });
    }
  }
  hostFinish(id, time, best, dnf = false) {
    if (!this.hostFinishes) return;
    if (!this.hostFinishes.has(id)) this.hostFinishes.set(id, { time, best, dnf });
    if (!this.firstFinishT) this.firstFinishT = performance.now();
  }
  hostCheckEnd() {
    const allDone = this.humans.every(id => this.hostFinishes.has(id));
    const timeout = this.firstFinishT && performance.now() - this.firstFinishT > 60000;
    if (!allDone && !timeout) return;
    const res = this.buildResults();
    for (const r of res.rows) {
      const f = this.hostFinishes.get(r.id);
      if (f) { r.time = f.dnf ? Infinity : f.time; r.dnf = f.dnf; r.est = false; if (isFinite(f.best)) r.bestLap = f.best; }
      else if (r.isHuman) { r.dnf = true; r.time = Infinity; }
    }
    res.rows.sort((a, b) => a.time - b.time); res.rows.forEach((r, i) => r.place = i + 1);
    const rows = res.rows.map(r => ({ id: r.id, name: r.name, carId: r.carId, custom: r.custom, isHuman: r.isHuman, rating: r.rating, time: isFinite(r.time) ? r.time : null, est: r.est, bestLap: isFinite(r.bestLap) ? r.bestLap : null, dnf: r.dnf, place: r.place }));
    this.net.sendAll({ t: 'res', rows });
    this.resultsShown = true;
    this.app.onRaceEnd(this.netResults(rows));
  }
  netResults(rows) {
    const out = rows.map(r => ({ ...r, isPlayer: r.id === this.player.id, time: r.time ?? Infinity, bestLap: r.bestLap ?? Infinity }));
    return { mode: 'online', trackId: this.cfg.trackId, laps: this.sim.laps, rows: out, player: out.find(r => r.isPlayer), cfg: this.cfg };
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.effects?.setViewport(innerHeight * Math.min(devicePixelRatio, 2));
  }

  dispose() {
    audio.silence();
    document.body.classList.remove('racing');
    for (const vis of this.visuals.values()) { this.scene.remove(vis.root); vis.dispose(); }
    if (this.ghostVis) { this.scene.remove(this.ghostVis.root); this.ghostVis.dispose(); }
    this.world.dispose();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); });
    if (this.net) ['state', 'bots', 'evt', 'finish', 'results', 'left', 'hostLeft'].forEach(k => this.net.on(k, null));
  }
}
