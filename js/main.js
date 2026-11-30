// ============================================================================
// APEX RACING — Aplicación principal: render, navegación de menús, garaje,
// configuración de carrera, ajustes, ranking ELO, multijugador y resultados.
// ============================================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CARS, CAR_ORDER, PAINTS, FINISHES, RIMS, LIVERIES, SPOILERS, UNDERGLOW, TRACKS, TRACK_ORDER, DIFFICULTIES, BOT_NAMES, BOT_COLORS, TIPS } from './config.js';
import { store } from './storage.js';
import { tierOf, computeElo, TIERS } from './elo.js';
import { skillFromRating } from './ai.js';
import { Showroom } from './showroom.js';
import { Race, getTrack } from './game.js';
import { audio } from './audio.js';
import { input } from './input.js';
import { drawTrackMap, fmtTime, escapeHtml } from './hud.js';
import { Net } from './net.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

class App {
  constructor() {
    this.stack = ['menu'];
    this.setup = { mode: 'quick', trackId: 'costa', laps: 3, bots: 5, difficulty: 'medio', time: 'auto', weather: 'dry' };
    this.fps = 60; this.fpsAcc = 0; this.fpsN = 0; this.fpsText = '';
    this.dynScale = 1; this.lowT = 0; this.highT = 0;
    this.net = null;
  }

  // ------------------------------------------------------------------ init
  async init() {
    const bootFill = $('#boot-fill'), bootMsg = $('#boot-msg');
    const step = (p, m) => { bootFill.style.width = (p * 100) + '%'; if (m) bootMsg.textContent = m; };
    step(0.1, 'Iniciando motor gráfico…');
    if (isTouch) document.body.classList.add('is-touch');
    document.body.classList.toggle('portrait', innerHeight > innerWidth);
    this.applyQualityLevel();
    const canvas = $('#gl');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.qualityLevel >= 2, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyPixelRatio();
    this.renderer.setSize(innerWidth, innerHeight);
    step(0.35, 'Preparando el garaje…');
    await tick();
    this.showroom = new Showroom(this.renderer);
    this.showroom.active = true;
    this.setupComposer();
    this.refreshShowroomCar();
    step(0.6, 'Calculando trazadas ideales…');
    await tick();
    // pre-calcular pistas (línea de carrera) en segundo plano progresivo
    for (const id of TRACK_ORDER) { getTrack(id); await tick(); }
    step(0.9, 'Calibrando rivales…');
    this.bindUI();
    this.applySettings();
    input.bindTouch($('#scr-hud'));
    input.actions = {
      camera: () => this.race?.cycleCamera(), pause: () => this.togglePause(), respawn: () => this.race?.requestRespawn(),
      shiftUp: () => this.race?.shift(1), shiftDown: () => this.race?.shift(-1)
    };
    addEventListener('resize', () => this.onResize());
    addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 200));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.race && !this.race.paused && !this.net) this.togglePause(true); });
    // desbloqueo de audio en la primera interacción
    const unlock = () => { audio.init(); audio.setVolumes(this.volumes()); if (!this.race) audio.startMusic(); removeEventListener('pointerdown', unlock); removeEventListener('keydown', unlock); };
    addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
    step(1, '¡Listo!');
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
    await new Promise(r => setTimeout(r, 350));
    this.show('menu', true);
    // invitación por enlace
    const sala = new URLSearchParams(location.search).get('sala');
    if (sala) { this.show('mp'); $('#mp-code').value = sala.toUpperCase(); setTimeout(() => this.joinRoom(), 300); }
  }

  applyQualityLevel() {
    const q = store.settings.quality;
    const lv = { low: 0, medium: 1, high: 2, ultra: 3 };
    if (q === 'auto') {
      const small = Math.min(screen.width, screen.height) < 800;
      const cores = navigator.hardwareConcurrency || 4;
      this.qualityLevel = isTouch || small ? (cores >= 8 ? 1 : 0) : 2;
    } else this.qualityLevel = lv[q] ?? 2;
  }
  applyPixelRatio() {
    const caps = [1, 1.25, 1.5, 2];
    const pr = Math.min(devicePixelRatio || 1, caps[this.qualityLevel]) * store.settings.resScale * this.dynScale;
    this.renderer.setPixelRatio(Math.max(0.5, pr));
    if (this.composer) { this.composer.setPixelRatio(Math.max(0.5, pr)); this.composer.setSize(innerWidth, innerHeight); }
  }
  setupComposer() {
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.showroom.scene, this.showroom.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.45, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.applyPixelRatio();
  }
  useBloom() { return store.settings.bloom && this.qualityLevel >= 2; }

  onResize() {
    this.renderer.setSize(innerWidth, innerHeight);
    this.applyPixelRatio();
    this.showroom.resize();
    this.race?.resize();
    document.body.classList.toggle('portrait', innerHeight > innerWidth);
  }

  // ------------------------------------------------------------------ loop
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    // fps y resolución dinámica
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0;
      this.fpsText = Math.round(this.fps) + ' FPS · ' + this.renderer.getPixelRatio().toFixed(2) + 'x';
      if (store.settings.dynRes && this.race && !this.race.paused) {
        if (this.fps < 42) { this.lowT += 0.5; this.highT = 0; } else if (this.fps > 57) { this.highT += 0.5; this.lowT = 0; } else { this.lowT = this.highT = 0; }
        if (this.lowT >= 1.5 && this.dynScale > 0.55) { this.dynScale = Math.max(0.55, this.dynScale - 0.1); this.applyPixelRatio(); this.lowT = 0; }
        if (this.highT >= 5 && this.dynScale < 1) { this.dynScale = Math.min(1, this.dynScale + 0.05); this.applyPixelRatio(); this.highT = 0; }
      }
    }
    let scene, cam;
    if (this.race && this.raceActive) {
      this.race.update(dt);
      scene = this.race.scene; cam = this.race.camera;
    } else {
      this.showroom.update(dt, now / 1000);
      scene = this.showroom.scene; cam = this.showroom.camera;
    }
    if (this.useBloom()) {
      this.renderPass.scene = scene; this.renderPass.camera = cam;
      this.composer.render(dt);
    } else this.renderer.render(scene, cam);
  }

  // ------------------------------------------------------------------ navegación
  show(name, replace = false) {
    $$('.screen').forEach(s => { if (!s.classList.contains('overlay')) s.classList.remove('active'); });
    const el = $('#scr-' + name); if (!el) return;
    el.classList.add('active');
    if (replace) this.stack = [name]; else if (this.stack[this.stack.length - 1] !== name) this.stack.push(name);
    this.showroom.active = ['menu', 'garage'].includes(name);
    this.showroom.setOffset(name === 'garage' ? (innerWidth > 980 ? -0.9 : 0) : name === 'menu' ? (innerWidth > 700 ? -1.2 : 0) : 0);
    $('#vignette').style.opacity = name === 'hud' ? 0.6 : 1;
    if (name === 'menu') this.renderMenu();
    if (name === 'garage') this.renderGarage();
    if (name === 'setup') this.renderSetup();
    if (name === 'leaderboard') this.renderLeaderboard();
    if (name === 'mp') this.renderMp();
  }
  back() {
    if (this.stack.length > 1) this.stack.pop();
    const prev = this.stack[this.stack.length - 1] || 'menu';
    this.stack.pop(); this.show(prev);
  }
  openOverlay(id) { $('#scr-' + id).classList.add('active'); if (id === 'settings') this.renderSettings(); }
  closeOverlay(id) { $('#scr-' + id).classList.remove('active'); }

  toast(msg, kind = '') {
    const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg;
    $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3100);
  }

  bindUI() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (b) audio.click();
      const nav = e.target.closest('[data-nav]');
      if (nav) { const n = nav.dataset.nav; if (n === 'settings') this.openOverlay('settings'); else this.show(n); return; }
      if (e.target.closest('[data-back]')) { this.back(); return; }
      const close = e.target.closest('[data-close]'); if (close) { close.closest('.screen').classList.remove('active'); this.applySettings(); return; }
      const mode = e.target.closest('[data-mode]');
      if (mode) { this.setup.mode = mode.dataset.mode; this.show('setup'); }
    });
    // garaje
    $$('.gtab').forEach(t => t.addEventListener('click', () => { $$('.gtab').forEach(x => x.classList.remove('active')); t.classList.add('active'); this.gtab = t.dataset.gtab; this.renderGaragePanel(); }));
    $('#g-cam').addEventListener('click', () => this.toast('Vista: ' + this.showroom.cyclePreset()));
    $('#g-lights').addEventListener('click', () => this.showroom.toggleLights());
    $('#g-action').addEventListener('click', () => this.garageAction());
    // setup
    $$('#scr-setup .stepper button').forEach(b => b.addEventListener('click', () => {
      const opt = b.closest('.opt').dataset.opt, d = +b.dataset.step;
      if (opt === 'laps') this.setup.laps = Math.max(1, Math.min(10, this.setup.laps + d));
      if (opt === 'bots') this.setup.bots = Math.max(0, Math.min(7, this.setup.bots + d));
      this.renderSetup();
    }));
    $('#btn-start-race').addEventListener('click', () => this.startLocalRace());
    // hud
    $('#h-cam').addEventListener('click', () => this.race?.cycleCamera());
    $('#h-pause').addEventListener('click', () => this.togglePause());
    $('#tc-respawn').addEventListener('click', () => this.race?.requestRespawn());
    $('#tc-cal').addEventListener('click', () => { input.calibrateTilt(); this.toast('Inclinación calibrada'); });
    $('#p-resume').addEventListener('click', () => this.togglePause(false));
    $('#p-restart').addEventListener('click', () => { this.closeOverlay('pause'); this.restartRace(); });
    $('#p-settings').addEventListener('click', () => this.openOverlay('settings'));
    $('#p-quit').addEventListener('click', () => { this.closeOverlay('pause'); this.quitRace(); });
    // resultados
    $('#res-menu').addEventListener('click', () => this.leaveResults(false));
    $('#res-again').addEventListener('click', () => this.leaveResults(true));
    // ranking
    $('#lb-name').addEventListener('change', (e) => { store.profile.name = e.target.value.trim().slice(0, 16) || store.profile.name; store.save(); this.renderLeaderboard(); });
    // multijugador
    $('#mp-create').addEventListener('click', () => this.createRoom());
    $('#mp-join').addEventListener('click', () => this.joinRoom());
    $('#mp-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.joinRoom(); });
    $('#mp-leave').addEventListener('click', () => { this.net?.leave(); this.net = null; this.renderMp(); });
    $('#mp-share').addEventListener('click', () => this.shareRoom());
    $('#mp-go').addEventListener('click', () => this.mpGo());
    // ajustes
    $$('.stab').forEach(t => t.addEventListener('click', () => { $$('.stab').forEach(x => x.classList.remove('active')); t.classList.add('active'); this.stab = t.dataset.stab; this.renderSettings(); }));
    // panel secreto: escribir "elnene" en cualquier momento, o tocar 5 veces el logo (móvil)
    let typed = '';
    addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (!e.key || e.key.length !== 1) return;
      typed = (typed + e.key.toLowerCase()).slice(-12);
      if (typed.endsWith('elnene')) { typed = ''; this.unlockCheats(); }
    });
    let taps = 0, tapT = 0;
    $$('.logo').forEach(l => l.addEventListener('click', () => {
      const now = performance.now(); taps = now - tapT < 1500 ? taps + 1 : 1; tapT = now;
      if (taps >= 5) { taps = 0; this.openCode(); }
    }));
    $('#code-ok').addEventListener('click', () => this.checkCode());
    $('#code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.checkCode(); });
    $('#btn-cheats').addEventListener('click', () => this.openCheats());
    $('#p-cheats').addEventListener('click', () => this.openCheats());
    this.refreshCheatButtons();
    // hover sonoro en tarjetas
    $$('.mode-card').forEach(c => c.addEventListener('pointerenter', () => audio.hover()));
  }

  // ------------------------------------------------------------------ menú
  renderMenu() {
    const p = store.profile, tier = tierOf(p.rating);
    $('#menu-name').textContent = p.name;
    $('#menu-rank').textContent = `${tier.label} · ${p.rating}`;
    const em = $('#menu-rank-emblem'); em.style.color = tier.color; em.innerHTML = `<i class="fa-solid ${tier.icon}"></i>`;
    this.refreshCoins();
    $('#menu-credits').textContent = this.coinText();
    $('#mc-rank-badge').textContent = `${tier.label} · ${p.rating}`;
    const spec = CARS[p.car];
    $('#menu-car-name').textContent = spec.name; $('#menu-car-tag').textContent = spec.tag;
    $('#menu-car-stats').innerHTML = statBars(spec);
    this.refreshShowroomCar();
  }
  refreshShowroomCar(carId = store.profile.car) {
    const key = carId + JSON.stringify(store.profile.custom[carId]);
    if (this._showKey === key) return; this._showKey = key;
    this.showroom.setCar(carId, store.profile.custom[carId]);
  }

  // ------------------------------------------------------------------ garaje
  renderGarage() {
    this.gCar = this.gCar && CARS[this.gCar] ? this.gCar : store.profile.car;
    this.gtab = this.gtab || 'cars';
    this.refreshCoins();
    $$('.credits-val').forEach(e => e.textContent = this.coinText());
    this.renderGarageInfo(); this.renderGaragePanel();
  }
  renderGarageInfo() {
    const id = this.gCar, spec = CARS[id], owned = store.profile.owned.includes(id);
    $('#g-car-name').textContent = spec.name; $('#g-car-tag').textContent = spec.tag;
    $('#g-car-stats').innerHTML = statBars(spec);
    $('#g-car-specs').innerHTML = `<div><small>POTENCIA</small><b>${spec.hp} CV</b></div><div><small>PESO</small><b>${spec.mass} kg</b></div><div><small>TRACCIÓN</small><b>${spec.drive}</b></div><div><small>MOTOR</small><b>${spec.ev ? 'Eléctrico' : spec.id === 'kaiser' ? 'V12' : 'V8'}</b></div>`;
    const btn = $('#g-action');
    if (!owned) { btn.innerHTML = `<i class="fa-solid fa-coins"></i> Comprar ${spec.price.toLocaleString('es')}`; btn.disabled = store.profile.credits < spec.price; }
    else if (store.profile.car === id) { btn.innerHTML = '<i class="fa-solid fa-check"></i> Seleccionado'; btn.disabled = true; }
    else { btn.innerHTML = 'Seleccionar'; btn.disabled = false; }
    this.refreshShowroomCar(id);
  }
  garageAction() {
    const id = this.gCar, p = store.profile, spec = CARS[id];
    if (!p.owned.includes(id)) {
      if (p.credits < spec.price) return;
      p.credits -= spec.price; p.owned.push(id); this.toast(`¡${spec.name} es tuyo!`, 'ok'); audio.win();
    }
    p.car = id; this.refreshCoins(); store.save(); this.renderGarage();
  }
  renderGaragePanel() {
    const panel = $('#garage-panel'), id = this.gCar, c = store.profile.custom[id], t = store.profile.tune[id];
    const save = () => { store.save(); this._showKey = null; this.refreshShowroomCar(id); };
    const chips = (obj, key, cur) => `<div class="chips">${Object.entries(obj).map(([k, v]) => `<button class="chip ${cur === k ? 'active' : ''}" data-k="${key}" data-v="${k}">${v.name}</button>`).join('')}</div>`;
    const swatches = (key, cur, list = PAINTS) => `<div class="swatches">${list.map(p => `<button class="swatch ${cur.toLowerCase() === p.hex.toLowerCase() ? 'active' : ''}" title="${p.name}" style="background:${p.hex}" data-k="${key}" data-v="${p.hex}"></button>`).join('')}<label class="swatch custom" title="Color personalizado"><input type="color" data-k="${key}" value="${cur}"></label></div>`;
    const tab = this.gtab;
    if (tab === 'cars') {
      panel.innerHTML = `<h4>Colección</h4><div class="car-list">${CAR_ORDER.map(cid => {
        const s = CARS[cid], own = store.profile.owned.includes(cid);
        return `<button class="car-item ${cid === id ? 'active' : ''}" data-car="${cid}"><span class="ci-ico" style="color:${store.profile.custom[cid].paint}"><i class="fa-solid fa-car-side"></i></span><div><b>${s.name}</b><small>${s.hp} CV · ${s.drive}</small></div><span class="ci-price ${own ? 'owned' : ''}">${own ? (store.profile.car === cid ? '<i class="fa-solid fa-circle-check"></i>' : 'En propiedad') : '<i class="fa-solid fa-coins"></i> ' + s.price.toLocaleString('es')}</span></button>`;
      }).join('')}</div>`;
      $$('.car-item', panel).forEach(b => b.addEventListener('click', () => { this.gCar = b.dataset.car; this.renderGarage(); }));
      return;
    }
    if (tab === 'paint') {
      panel.innerHTML = `<h4>Color principal</h4>${swatches('paint', c.paint)}<h4>Acabado</h4>${chips(FINISHES, 'finish', c.finish)}<h4>Color secundario</h4>${swatches('accent', c.accent)}`;
    } else if (tab === 'wheels') {
      panel.innerHTML = `<h4>Diseño de llanta</h4>${chips(RIMS, 'rim', c.rim)}<h4>Color de llanta</h4>${swatches('rimColor', c.rimColor, [{ hex: '#1b1b1f', name: 'Negro' }, { hex: '#c0c4cc', name: 'Plata' }, { hex: '#c9a227', name: 'Oro' }, { hex: '#3a3d44', name: 'Grafito' }, { hex: '#ffffff', name: 'Blanco' }, { hex: '#ff2d55', name: 'Rojo' }, { hex: '#0b5cff', name: 'Azul' }, { hex: '#8c5a2b', name: 'Bronce' }])}<h4>Pinzas de freno</h4>${swatches('caliper', c.caliper, [{ hex: '#e6b800', name: 'Amarillo' }, { hex: '#d61f2c', name: 'Rojo' }, { hex: '#0b5cff', name: 'Azul' }, { hex: '#7ed321', name: 'Verde' }, { hex: '#111111', name: 'Negro' }, { hex: '#f2f2f2', name: 'Blanco' }])}`;
    } else if (tab === 'body') {
      panel.innerHTML = `<h4>Decoración</h4>${chips(LIVERIES, 'livery', c.livery)}<h4>Color de decoración</h4>${swatches('liveryColor', c.liveryColor)}
        <h4>Número de carrera</h4><input class="num-input" type="number" min="0" max="99" value="${c.number}" id="g-num">
        <h4>Alerón</h4>${chips(SPOILERS, 'spoiler', c.spoiler)}
        <h4>Neón inferior</h4><div class="chips">${UNDERGLOW.map(u => `<button class="chip ${c.underglow === u.id ? 'active' : ''}" data-k="underglow" data-v="${u.id}">${u.hex ? `<i class="fa-solid fa-circle" style="color:${u.hex}"></i> ` : ''}${u.name}</button>`).join('')}</div>
        <div class="slider-row"><label>Tintado de lunas <b>${Math.round(c.tint * 100)}%</b></label><input type="range" min="0" max="1" step="0.05" value="${c.tint}" data-k="tint"></div>`;
      $('#g-num', panel).addEventListener('change', (e) => { c.number = Math.max(0, Math.min(99, parseInt(e.target.value) || 0)); save(); });
    } else if (tab === 'tune') {
      const sl = (k, label, lo, hi, desc) => `<div class="slider-row"><label>${label} <b>${t[k]}</b></label><input type="range" min="0" max="100" step="1" value="${t[k]}" data-tune="${k}"><div class="ends"><span>${lo}</span><span>${hi}</span></div></div>`;
      panel.innerHTML = `<h4>Puesta a punto</h4><p class="muted small">Los ajustes modifican las físicas reales del auto.</p>
        ${sl('downforce', 'Carga aerodinámica', 'Velocidad punta', 'Agarre en curva')}
        ${sl('brakeBias', 'Reparto de frenada', 'Trasera', 'Delantera')}
        ${sl('gearing', 'Desarrollo de marchas', 'Punta', 'Aceleración')}
        ${sl('steering', 'Dirección', 'Suave', 'Directa')}
        <button class="btn wide" id="tune-reset"><i class="fa-solid fa-rotate-left"></i> Restablecer</button>`;
      $$('[data-tune]', panel).forEach(r => r.addEventListener('input', () => { t[r.dataset.tune] = +r.value; r.previousElementSibling.querySelector('b').textContent = r.value; store.save(); }));
      $('#tune-reset', panel).addEventListener('click', () => { Object.assign(t, { downforce: 50, brakeBias: 58, gearing: 50, steering: 50, diff: 50 }); store.save(); this.renderGaragePanel(); });
      return;
    }
    $$('[data-k]', panel).forEach(el => {
      const ev = el.tagName === 'INPUT' ? 'input' : 'click';
      el.addEventListener(ev, () => {
        const k = el.dataset.k; let v = el.tagName === 'INPUT' ? el.value : el.dataset.v;
        if (k === 'tint') v = +v;
        c[k] = v; save();
        if (el.tagName !== 'INPUT') this.renderGaragePanel();
        else if (k === 'tint') el.previousElementSibling.querySelector('b').textContent = Math.round(v * 100) + '%';
      });
      if (el.type === 'color') el.addEventListener('change', () => this.renderGaragePanel());
    });
  }

  // ------------------------------------------------------------------ configurar carrera
  renderSetup() {
    const s = this.setup, mode = s.mode;
    $('#setup-title').textContent = { quick: 'Carrera rápida', ranked: 'Clasificatoria', timetrial: 'Contrarreloj' }[mode];
    const grid = $('#track-grid');
    grid.innerHTML = TRACK_ORDER.map(id => {
      const T = TRACKS[id], tr = getTrack(id), best = store.profile.best[id];
      return `<button class="track-card ${s.trackId === id ? 'active' : ''}" data-track="${id}"><canvas width="300" height="160"></canvas>${best ? `<span class="best"><i class="fa-solid fa-stopwatch"></i> ${fmtTime(best.lap)}</span>` : ''}<b>${T.name}</b><small>${T.subtitle}</small><div class="tc-meta"><span><i class="fa-solid fa-route"></i>${(tr.length / 1000).toFixed(2)} km</span><span><i class="fa-solid fa-${T.time === 'night' ? 'moon' : T.time === 'sunset' ? 'cloud-sun' : 'sun'}"></i>${{ day: 'Día', sunset: 'Atardecer', night: 'Noche' }[T.time]}</span></div></button>`;
    }).join('');
    $$('.track-card', grid).forEach(card => {
      drawTrackMap(card.querySelector('canvas'), getTrack(card.dataset.track), { pad: 16, width: 4, color: card.dataset.track === s.trackId ? '#ff2d55' : 'rgba(255,255,255,0.85)' });
      card.addEventListener('click', () => { s.trackId = card.dataset.track; this.renderSetup(); });
    });
    $('#opt-laps').textContent = s.laps; $('#opt-bots').textContent = s.bots;
    const showFor = (sel, on) => $(sel).closest('.opt').style.display = on ? '' : 'none';
    showFor('#opt-bots', mode !== 'timetrial'); showFor('#opt-laps', mode !== 'timetrial'); showFor('#opt-diff', mode === 'quick');
    segment($('#opt-diff'), Object.entries(DIFFICULTIES).map(([k, v]) => [k, v.name]), s.difficulty, v => { s.difficulty = v; });
    segment($('#opt-time'), [['auto', 'Pista'], ['day', 'Día'], ['sunset', 'Tarde'], ['night', 'Noche']], s.time, v => { s.time = v; });
    segment($('#opt-weather'), [['dry', 'Seco'], ['rain', 'Lluvia']], s.weather, v => { s.weather = v; });
    const info = $('#ranked-info');
    if (mode === 'ranked') {
      const t = tierOf(store.profile.rating);
      info.innerHTML = `Tu ELO: <b>${store.profile.rating}</b> (${t.label}). Los rivales se eligen por emparejamiento según tu nivel y su ritmo se iguala a tu auto. Abandonar cuenta como último puesto.${store.profile.games < 10 ? `<br>Partidas de calibración: <b>${store.profile.games}/10</b> (K alto)` : ''}`;
    } else if (mode === 'timetrial') {
      const g = store.loadGhost(s.trackId);
      info.innerHTML = g ? `Fantasma: <b>${fmtTime(g.lap)}</b> con ${CARS[g.car]?.name || ''}` : 'Marca un tiempo para crear tu fantasma.';
    } else info.innerHTML = '';
  }

  makeBotCustom(color) {
    return {
      paint: color, finish: rnd(['gloss', 'metallic', 'metallic', 'pearl', 'matte']), accent: rnd(['#111111', '#f2f4f7', '#3a3d44']),
      rim: rnd(Object.keys(RIMS)), rimColor: rnd(['#1b1b1f', '#c0c4cc', '#c9a227', '#3a3d44']), caliper: rnd(['#e6b800', '#d61f2c', '#0b5cff']),
      livery: rnd(['none', 'stripes', 'center', 'race', 'race', 'twotone']), liveryColor: rnd(['#ffffff', '#111111', '#ffc400', '#ff2d55']),
      spoiler: rnd(['lip', 'duck', 'gt', 'gt', 'none']), number: Math.floor(Math.random() * 98) + 1, underglow: 'off', tint: 0.7
    };
  }

  idealLap(trackId, carId) {
    const t = getTrack(trackId), prof = t.speedProfile(CARS[carId]);
    let s = 0; for (let i = 0; i < t.N; i++) s += t.length / t.N / prof[i]; return s;
  }

  buildGrid(mode, trackId, nBots, difficulty, humans) {
    const p = store.profile;
    const grid = [];
    const playerCar = p.car;
    const usedNames = new Set(humans.map(h => h.name));
    const colors = BOT_COLORS.filter(c => c.toLowerCase() !== p.custom[playerCar].paint.toLowerCase());
    let roster = [];
    if (mode === 'ranked') {
      // emparejamiento: rivales cercanos a tu ELO
      roster = store.roster.slice().sort((a, b) => Math.abs(a.rating - p.rating + (Math.random() - 0.5) * 220) - Math.abs(b.rating - p.rating + (Math.random() - 0.5) * 220)).slice(0, nBots);
    }
    for (let i = 0; i < nBots; i++) {
      const carId = mode === 'ranked' ? rnd(CAR_ORDER) : rnd(CAR_ORDER);
      let name, rating, skill, id;
      if (mode === 'ranked') { const npc = roster[i]; name = npc.name; rating = npc.rating; skill = skillFromRating(rating); id = npc.id; }
      else {
        do { name = rnd(BOT_NAMES); } while (usedNames.has(name) && usedNames.size < BOT_NAMES.length);
        const base = DIFFICULTIES[difficulty]?.skill ?? 0.6;
        skill = Math.max(0.15, Math.min(1, base + (i / Math.max(1, nBots - 1) - 0.5) * 0.16 + (Math.random() - 0.5) * 0.05));
        rating = Math.round(700 + skill * 1400); id = 'bot' + i;
      }
      usedNames.add(name);
      // igualar el rendimiento del auto en clasificatoria
      const paceScale = mode === 'ranked' || mode === 'online' ? Math.max(0.86, Math.min(1.14, this.idealLap(trackId, carId) / this.idealLap(trackId, humans[0]?.carId || playerCar))) : 1;
      grid.push({ id, name, carId, custom: this.makeBotCustom(colors[i % colors.length]), isBot: true, skill, rating, seed: Math.floor(Math.random() * 1e9), aggression: 0.3 + Math.random() * 0.5, paceScale });
    }
    // jugadores humanos al fondo de la parrilla (o mezclados en ranked según ELO)
    const hs = humans.map(h => ({ ...h, isHuman: true }));
    if (mode === 'ranked') {
      // posición de salida según ELO (rivales más fuertes delante)
      const all = grid.concat(hs);
      all.sort((a, b) => b.rating - a.rating);
      return all;
    }
    return grid.concat(hs);
  }

  startLocalRace() {
    const s = this.setup, p = store.profile;
    const nBots = s.mode === 'timetrial' ? 0 : s.bots;
    if (s.mode === 'ranked' && nBots < 1) { this.toast('La clasificatoria necesita al menos 1 rival', 'err'); return; }
    const me = { id: 'me', name: p.name, carId: p.car, custom: p.custom[p.car], tune: p.tune[p.car], isPlayer: true, rating: p.rating };
    const grid = this.buildGrid(s.mode, s.trackId, nBots, s.difficulty, [me]);
    const T = TRACKS[s.trackId];
    this.launchRace({ mode: s.mode, trackId: s.trackId, laps: s.mode === 'timetrial' ? 999 : s.laps, grid, time: s.time === 'auto' ? T.time : s.time, weather: s.weather });
  }

  async launchRace(cfg) {
    this.lastCfg = cfg;
    audio.init(); audio.stopMusic();
    const T = TRACKS[cfg.trackId];
    $('#rl-mode').textContent = { quick: 'CARRERA RÁPIDA', ranked: 'CLASIFICATORIA', timetrial: 'CONTRARRELOJ', online: 'MULTIJUGADOR' }[cfg.mode];
    $('#rl-track').textContent = T.name; $('#rl-sub').textContent = `${T.subtitle} · ${cfg.mode === 'timetrial' ? 'Vueltas libres' : cfg.laps + ' vueltas'} · ${cfg.grid.length} pilotos`;
    $('#rl-tip').textContent = rnd(TIPS);
    drawTrackMap($('#rl-map'), getTrack(cfg.trackId), { pad: 14, width: 4, color: '#ff2d55' });
    const fill = $('#rl-fill'); fill.style.width = '0%';
    this.show('raceload');
    await tick(); await tick();
    if (this.race) { this.race.dispose(); this.race = null; }
    const race = new Race(this, cfg);
    await race.build((p) => { fill.style.width = (p * 100) + '%'; });
    this.race = race; this.raceActive = true; this.showroom.active = false;
    race.resize();
    // modo de controles táctiles
    document.body.classList.remove('mode-buttons', 'mode-wheel', 'mode-tilt');
    document.body.classList.add('mode-' + store.settings.mobileMode);
    document.body.classList.toggle('left-handed', !!store.settings.leftHanded);
    if (isTouch) input.lastDevice = 'touch';
    if (store.settings.mobileMode === 'tilt' && isTouch) { const ok = await input.enableTilt(); if (ok) setTimeout(() => input.calibrateTilt(), 600); else this.toast('Inclinación no disponible: usando botones', 'err'); }
    input.reset();
    await new Promise(r => setTimeout(r, 300));
    this.show('hud');
    $('#h-pause').style.display = '';
    race.start();
    if (cfg.mode === 'online') this.race.hud.message('Sincronizando salida…', '', '#29e0ff');
  }

  togglePause(force) {
    if (!this.race || !this.raceActive || this.race.resultsShown) return;
    const on = force ?? !this.race.paused;
    this.race.paused = on;
    $('#scr-pause').classList.toggle('active', on);
    $('#p-warn').textContent = this.race.cfg.mode === 'ranked' ? 'Abandonar una clasificatoria cuenta como último puesto.' : this.net ? 'La carrera online continúa mientras estás en pausa.' : '';
    $('#p-restart').style.display = this.net ? 'none' : '';
    if (on) audio.silence(); else audio.startEngine(!!this.race.player.spec.ev, 8);
  }

  restartRace() { if (this.lastCfg && !this.net) { const cfg = { ...this.lastCfg }; this.endRace(); this.launchRace(cfg); } }
  quitRace() {
    if (!this.race) return;
    if (this.race.cfg.mode === 'ranked' && this.race.sim.racing) {
      // abandono = último puesto
      const res = this.race.buildResults();
      const pl = res.rows.find(r => r.isPlayer); res.rows = res.rows.filter(r => !r.isPlayer); pl.dnf = true; pl.time = Infinity; res.rows.push(pl);
      res.rows.forEach((r, i) => r.place = i + 1); res.player = pl;
      this.onRaceEnd(res);
      return;
    }
    if (this.net) { this.net.leave(); this.net = null; }
    this.endRace(); this.show('menu', true); audio.startMusic();
  }
  endRace() {
    if (this.race) { this.race.dispose(); this.race = null; }
    this.raceActive = false; this.showroom.active = true;
    $('#scr-pause').classList.remove('active');
    this.dynScale = 1; this.applyPixelRatio();
  }

  // ------------------------------------------------------------------ resultados
  onRaceEnd(res) {
    const p = store.profile;
    const me = res.player;
    const n = res.rows.length;
    let delta = 0, oldRating = p.rating;
    const ranked = res.mode === 'ranked' || (res.mode === 'online' && res.rows.filter(r => r.isHuman).length > 1);
    if (ranked) {
      const pool = res.mode === 'online' ? res.rows.filter(r => r.isHuman) : res.rows;
      const placeIn = (r) => pool.filter(x => !x.dnf).sort((a, b) => a.place - b.place).indexOf(r) + 1;
      const input = pool.map(r => ({ id: r.id, rating: r.isPlayer ? p.rating : (r.rating ?? 1000), games: r.isPlayer ? p.games : 40, place: placeIn(r), dnf: !!r.dnf }));
      const out = computeElo(input);
      delta = out[me.id].delta;
      p.rating = Math.max(100, p.rating + delta); p.games++;
      p.peak = Math.max(p.peak, p.rating);
      p.history.push(p.rating); if (p.history.length > 60) p.history.shift();
      // actualizar rivales virtuales
      if (res.mode === 'ranked') for (const r of res.rows) { const npc = store.roster.find(x => x.id === r.id); if (npc && out[r.id]) { npc.rating = Math.max(100, npc.rating + out[r.id].delta); npc.games++; if (r.place === 1) npc.wins++; } }
      res.rows.forEach(r => { if (out[r.id]) r.delta = out[r.id].delta; });
    }
    // recompensas
    const rewards = [];
    let credits = 0;
    if (res.mode !== 'timetrial') {
      const base = [1200, 850, 650, 480, 380, 300, 240, 200][me.place - 1] ?? 150;
      const lapsK = Math.max(0.5, Math.min(2.5, (res.laps || 3) / 3));
      const modeK = res.mode === 'ranked' ? 1.3 : res.mode === 'online' ? 1.4 : 1;
      const posC = me.dnf ? 0 : Math.round(base * lapsK * modeK * (0.6 + n * 0.08));
      rewards.push(['Posición final', posC]); credits += posC;
      const dmg = this.race?.player.car.damage ?? 0;
      if (!me.dnf && dmg < 12) { rewards.push(['Carrera limpia', 250]); credits += 250; }
      const bestRow = res.rows.filter(r => isFinite(r.bestLap)).sort((a, b) => a.bestLap - b.bestLap)[0];
      if (bestRow && bestRow.isPlayer) { rewards.push(['Vuelta rápida', 200]); credits += 200; }
      if (!me.dnf) { p.races++; if (me.place === 1) { p.wins++; p.streak++; } else p.streak = 0; if (me.place <= 3) p.podiums++; }
      if (p.streak >= 2 && me.place === 1) { const b = 100 * p.streak; rewards.push([`Racha de ${p.streak} victorias`, b]); credits += b; }
    } else {
      const lt = this.race?.player.lapTimes.length ?? 0;
      credits = lt * 120; rewards.push([`${lt} vueltas completadas`, credits]);
    }
    p.credits += credits; this.refreshCoins(); store.save();
    this.showResults(res, { delta, oldRating, credits, rewards, ranked });
  }

  showResults(res, info) {
    const me = res.player, n = res.rows.length, T = TRACKS[res.trackId];
    const scr = $('#scr-results');
    scr.classList.remove('lose', 'podium', 'win');
    let title, sub, icon;
    if (res.mode === 'timetrial') {
      const best = this.race?.player.bestLap;
      title = 'CONTRARRELOJ'; sub = isFinite(best) ? `Mejor vuelta ${fmtTime(best)} en ${T.name}` : 'Sin vueltas completadas'; icon = 'fa-stopwatch'; scr.classList.add('podium');
    } else if (me.dnf) { title = 'ABANDONO'; sub = 'Has abandonado la carrera'; icon = 'fa-flag'; scr.classList.add('lose'); audio.lose(); }
    else if (me.place === 1) { title = '¡VICTORIA!'; sub = `Has ganado en ${T.name}`; icon = 'fa-trophy'; scr.classList.add('win'); }
    else if (me.place <= 3) { title = '¡PODIO!'; sub = `${me.place}º puesto en ${T.name}`; icon = 'fa-medal'; scr.classList.add('podium'); audio.win(); }
    else { title = 'DERROTA'; sub = `Terminaste ${me.place}º de ${n}. ¡A por la revancha!`; icon = 'fa-flag-checkered'; scr.classList.add('lose'); audio.lose(); }
    $('#res-title').textContent = title; $('#res-sub').textContent = sub;
    $('#res-trophy').innerHTML = `<i class="fa-solid ${icon}"></i>`;
    const winnerT = res.rows[0].time;
    $('#res-table').innerHTML = res.rows.map((r, i) => `<li class="${r.isPlayer ? 'me' : ''}" style="animation-delay:${0.25 + i * 0.07}s"><span class="p">${r.dnf ? '—' : r.place}</span><span class="c" style="background:${r.custom?.paint || '#888'}"></span><span>${escapeHtml(r.name)} ${r.isHuman && !r.isPlayer ? '<i class="fa-solid fa-user" style="color:var(--cyan);font-size:11px"></i>' : ''}<br><small class="muted">${CARS[r.carId]?.name || ''}${isFinite(r.bestLap) ? ' · VR ' + fmtTime(r.bestLap) : ''}</small></span><span class="t">${r.dnf ? 'DNF' : i === 0 ? fmtTime(r.time) : '+' + (r.time - winnerT).toFixed(3) + (r.est ? '*' : '')}</span><span class="d ${r.delta > 0 ? 'up' : r.delta < 0 ? 'down' : ''}">${r.delta != null ? (r.delta > 0 ? '+' : '') + r.delta : ''}</span></li>`).join('');
    // ELO animado
    const p = store.profile;
    const oldT = tierOf(info.oldRating), newT = tierOf(p.rating);
    const em = $('#res-emblem'); em.style.color = newT.color; em.innerHTML = `<i class="fa-solid ${newT.icon}"></i>`;
    $('#res-rank').textContent = newT.label;
    const dEl = $('#res-delta');
    dEl.className = 'res-delta ' + (info.delta > 0 ? 'up' : info.delta < 0 ? 'down' : 'flat');
    dEl.textContent = info.ranked ? (info.delta > 0 ? '+' : '') + info.delta : 'Sin ELO';
    $('#res-elo').style.display = '';
    const val = $('#res-elo-val');
    const t0 = performance.now(), from = info.oldRating, to = p.rating;
    const anim = () => { const k = Math.min(1, (performance.now() - t0) / 1400); const e = 1 - Math.pow(1 - k, 3); val.textContent = Math.round(from + (to - from) * e); if (k < 1) requestAnimationFrame(anim); };
    val.textContent = from; setTimeout(anim, 600);
    const fillEl = $('#res-tier-fill'); fillEl.style.width = (oldT.progress * 100) + '%'; fillEl.style.background = `linear-gradient(90deg, ${newT.color}, ${newT.next?.color || newT.color})`;
    setTimeout(() => fillEl.style.width = (newT.progress * 100) + '%', 700);
    let rw = info.rewards.map(([k, v], i) => `<div style="animation-delay:${0.8 + i * 0.12}s"><span>${k}</span><b><i class="fa-solid fa-coins" style="color:var(--gold)"></i> +${v}</b></div>`).join('');
    if (newT.index > oldT.index) { rw = `<div class="promo"><i class="fa-solid fa-angles-up"></i> ¡ASCENSO A ${newT.name.toUpperCase()}!</div>` + rw; setTimeout(() => this.toast(`¡Has ascendido a ${newT.name}!`, 'ok'), 1500); }
    else if (newT.index < oldT.index) rw = `<div class="promo" style="color:#ff6b81;background:rgba(255,107,129,.1)">Descenso a ${newT.name}</div>` + rw;
    else if (info.ranked && newT.div !== oldT.div && info.delta > 0) rw = `<div class="promo">Subes a ${newT.label}</div>` + rw;
    $('#res-rewards').innerHTML = rw;
    $('#res-again').innerHTML = this.net ? '<i class="fa-solid fa-users"></i> Volver a la sala' : '<i class="fa-solid fa-rotate-right"></i> Revancha';
    $('#res-again').style.display = this.net && !this.net.isHost ? 'none' : '';
    $('#scr-hud').classList.remove('active');
    scr.classList.add('active');
    if (res.mode !== 'timetrial' && !me.dnf && me.place === 1) this.confetti();
  }

  leaveResults(again) {
    $('#scr-results').classList.remove('active');
    this.stopConfetti();
    if (this.net) {
      this.endRace();
      if (again && this.net.isHost) this.net.sendAll({ t: 'back' });
      this.show('mp', true); this.renderMp();
      audio.startMusic();
      return;
    }
    if (again && this.lastCfg) {
      const cfg = this.lastCfg;
      // en clasificatoria se rehace el emparejamiento con el nuevo ELO
      if (cfg.mode === 'ranked' || cfg.mode === 'quick') { this.endRace(); this.setup.trackId = cfg.trackId; this.startLocalRace(); return; }
      this.endRace(); this.launchRace(cfg); return;
    }
    this.endRace(); this.show('menu', true); audio.startMusic();
  }

  confetti() {
    const c = $('#confetti'), ctx = c.getContext('2d');
    c.width = innerWidth; c.height = innerHeight;
    const cols = ['#ff2d55', '#ffcc33', '#29e0ff', '#2ee59d', '#ffffff', '#c77dff'];
    const parts = Array.from({ length: 180 }, () => ({ x: Math.random() * c.width, y: -20 - Math.random() * c.height, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3, s: 5 + Math.random() * 7, col: rnd(cols) }));
    let t = 0;
    const draw = () => {
      ctx.clearRect(0, 0, c.width, c.height); t++;
      for (const p of parts) { p.x += p.vx + Math.sin((t + p.s * 10) * 0.03); p.y += p.vy; p.r += p.vr; if (p.y > c.height + 20 && t < 260) { p.y = -20; } ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
      if (t < 420) this._conf = requestAnimationFrame(draw); else ctx.clearRect(0, 0, c.width, c.height);
    };
    draw();
  }
  stopConfetti() { cancelAnimationFrame(this._conf); const c = $('#confetti'); c.getContext('2d').clearRect(0, 0, c.width, c.height); }

  // ------------------------------------------------------------------ ranking
  renderLeaderboard() {
    const p = store.profile, tier = tierOf(p.rating);
    $('#lb-name').value = p.name;
    const em = $('#lb-emblem'); em.style.color = tier.color; em.innerHTML = `<i class="fa-solid ${tier.icon}"></i>`;
    $('#lb-rank').textContent = tier.label; $('#lb-rank').style.color = tier.color;
    $('#lb-elo').textContent = p.rating;
    const fill = $('#lb-tier-fill'); fill.style.width = (tier.progress * 100) + '%'; fill.style.background = `linear-gradient(90deg, ${tier.color}, ${tier.next?.color || tier.color})`;
    $('#lb-next').textContent = tier.next ? `Siguiente: ${tier.next.name} (${tier.next.min})` : 'Rango máximo alcanzado';
    const wr = p.races ? Math.round(p.wins / p.races * 100) : 0;
    $('#lb-stats').innerHTML = `<div><b>${p.races}</b><small>Carreras</small></div><div><b>${p.wins}</b><small>Victorias</small></div><div><b>${p.podiums}</b><small>Podios</small></div><div><b>${wr}%</b><small>% Victoria</small></div><div><b>${p.peak}</b><small>ELO máx.</small></div><div><b>${p.games}</b><small>Clasif.</small></div>`;
    $('#lb-ladder').innerHTML = TIERS.map(t => `<span class="${p.peak >= t.min ? 'reached' : ''}" style="color:${t.color}"><i class="fa-solid ${t.icon}"></i>${t.name}</span>`).join('');
    this.drawEloChart();
    const rows = store.roster.map(r => ({ ...r })).concat([{ id: 'me', name: p.name, rating: p.rating, me: true }]).sort((a, b) => b.rating - a.rating);
    $('#lb-table').innerHTML = rows.map((r, i) => { const t = tierOf(r.rating); return `<li class="${r.me ? 'me' : ''} ${i < 3 ? 'top' + (i + 1) : ''}"><span class="n">${i + 1}</span><span>${escapeHtml(r.name)}${r.me ? ' (tú)' : ''}</span><span class="tier" style="color:${t.color}"><i class="fa-solid ${t.icon}"></i>${t.label}</span><span class="elo">${r.rating}</span></li>`; }).join('');
    setTimeout(() => $('#lb-table li.me')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100);
  }
  drawEloChart() {
    const c = $('#lb-chart'), ctx = c.getContext('2d'), h = store.profile.history;
    const W = c.width = c.clientWidth * 2 || 640, H = c.height = 220;
    ctx.clearRect(0, 0, W, H);
    if (h.length < 2) { ctx.fillStyle = '#9093a3'; ctx.font = '24px Inter'; ctx.textAlign = 'center'; ctx.fillText('Juega clasificatorias para ver tu progreso', W / 2, H / 2); return; }
    const mn = Math.min(...h) - 20, mx = Math.max(...h) + 20;
    const X = i => 10 + i / (h.length - 1) * (W - 20), Y = v => H - 16 - (v - mn) / (mx - mn) * (H - 32);
    // líneas de división
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 2;
    for (const t of TIERS) if (t.min > mn && t.min < mx) { ctx.beginPath(); ctx.moveTo(0, Y(t.min)); ctx.lineTo(W, Y(t.min)); ctx.stroke(); ctx.fillStyle = t.color; ctx.font = '18px Rajdhani'; ctx.fillText(t.name, 8, Y(t.min) - 4); }
    const grd = ctx.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, 'rgba(255,45,85,0.35)'); grd.addColorStop(1, 'rgba(255,45,85,0)');
    ctx.beginPath(); h.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))); ctx.lineTo(X(h.length - 1), H); ctx.lineTo(X(0), H); ctx.fillStyle = grd; ctx.fill();
    ctx.beginPath(); h.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))); ctx.strokeStyle = '#ff2d55'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.arc(X(h.length - 1), Y(h[h.length - 1]), 7, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
  }

  // ------------------------------------------------------------------ ajustes
  volumes() { const s = store.settings; return { master: s.master, engine: s.engineVol, sfx: s.sfxVol, music: s.musicVol }; }
  applySettings() {
    const s = store.settings;
    input.settings = { mobileMode: s.mobileMode, sensitivity: s.sensitivity, autoAccel: s.autoAccel, haptics: s.haptics };
    audio.setVolumes(this.volumes());
    const prevQ = this.qualityLevel;
    this.applyQualityLevel();
    if (prevQ !== undefined && prevQ !== this.qualityLevel && this.race) this.toast('La calidad se aplicará en la próxima carrera');
    this.applyPixelRatio();
    this.renderer.shadowMap.enabled = s.shadows && this.qualityLevel >= 1;
    if (this.race) {
      const c = this.race.player.car; Object.assign(c.assists, { abs: s.abs, tcs: s.tcs, esc: s.esc, autoGear: s.autoGear, steerAssist: s.steerAssist });
      this.race.settings = s;
      document.body.classList.remove('mode-buttons', 'mode-wheel', 'mode-tilt'); document.body.classList.add('mode-' + s.mobileMode);
      document.body.classList.toggle('left-handed', !!s.leftHanded);
      $('#h-map').style.display = s.minimap ? '' : 'none';
      this.race.hud.opts.minimap = s.minimap; this.race.hud.opts.units = s.units;
    }
    $('#h-fps').style.display = s.showFps ? '' : 'none';
  }
  renderSettings() {
    const s = store.settings, body = $('#set-body'), tab = this.stab || 'graphics';
    const row = (title, desc, ctrl) => `<div class="set-row"><div><b>${title}</b><small>${desc}</small></div>${ctrl}</div>`;
    const tog = (k) => `<button class="toggle ${s[k] ? 'on' : ''}" data-tog="${k}" aria-label="${k}"></button>`;
    const seg = (k, opts) => `<div class="seg" data-seg="${k}">${opts.map(([v, l]) => `<button class="${String(s[k]) === String(v) ? 'active' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const rng = (k, min, max, st, fmt = v => v) => `<input type="range" min="${min}" max="${max}" step="${st}" value="${s[k]}" data-rng="${k}" title="${fmt(s[k])}">`;
    let h = '';
    if (tab === 'graphics') {
      h += row('Calidad', 'Automática detecta tu dispositivo', seg('quality', [['auto', 'Auto'], ['low', 'Baja'], ['medium', 'Media'], ['high', 'Alta'], ['ultra', 'Ultra']]));
      h += row('Escala de resolución', `${Math.round(s.resScale * 100)}% de la resolución nativa`, rng('resScale', 0.5, 1, 0.05));
      h += row('Resolución dinámica', 'Baja la resolución si caen los FPS', tog('dynRes'));
      h += row('Sombras', 'Sombras en tiempo real', tog('shadows'));
      h += row('Resplandor (bloom)', 'Brillo cinematográfico en luces', tog('bloom'));
      h += row('Partículas', 'Humo, polvo y spray', tog('particles'));
      h += row('Mostrar FPS', 'Contador de rendimiento', tog('showFps'));
    } else if (tab === 'controls') {
      h += row('Control táctil', 'Cómo giras en móvil', seg('mobileMode', [['buttons', 'Botones'], ['wheel', 'Volante'], ['tilt', 'Inclinar']]));
      h += row('Sensibilidad', `${s.sensitivity.toFixed(2)}x`, rng('sensitivity', 0.5, 1.6, 0.05));
      h += row('Aceleración automática', 'El auto acelera solo (móvil)', tog('autoAccel'));
      h += row('Modo zurdo', 'Invierte los controles táctiles', tog('leftHanded'));
      h += row('Vibración', 'Respuesta háptica en choques', tog('haptics'));
      h += `<p class="muted small"><b>Teclado:</b> W/↑ acelerar · S/↓ frenar/marcha atrás · A D/← → girar · Espacio freno de mano · C cámara · B mirar atrás · R reaparecer · Q/E cambio manual · Esc pausa.<br><b>Mando:</b> RT/LT pedales · stick izq. dirección · A freno de mano · Y cámara · X reaparecer · LB/RB marchas.</p>`;
    } else if (tab === 'assists') {
      h += row('ABS', 'Evita el bloqueo de ruedas al frenar', tog('abs'));
      h += row('Control de tracción', 'Evita que las ruedas patinen al acelerar', tog('tcs'));
      h += row('Control de estabilidad', 'Corrige trompos y sobreviraje', tog('esc'));
      h += row('Dirección asistida', 'Contravolanteo automático en derrapes', tog('steerAssist'));
      h += row('Cambio automático', 'Desactívalo para usar Q/E', tog('autoGear'));
      h += row('Ayuda a rezagados (bots)', 'Los bots se adaptan a tu ritmo (no aplica en clasificatoria)', seg('catchup', [[0, 'No'], [0.5, 'Leve'], [1, 'Alta']]));
    } else if (tab === 'audio') {
      h += row('Volumen general', '', rng('master', 0, 1, 0.05));
      h += row('Motor', '', rng('engineVol', 0, 1, 0.05));
      h += row('Efectos', '', rng('sfxVol', 0, 1, 0.05));
      h += row('Música', '', rng('musicVol', 0, 1, 0.05));
    } else if (tab === 'hud') {
      h += row('Cámara por defecto', '', seg('camera', [[0, 'Cerca'], [1, 'Lejos'], [2, 'Capó'], [3, 'Cabina']]));
      h += row('Campo de visión', `${s.fov}°`, rng('fov', 55, 85, 1));
      h += row('Sacudida de cámara', '', rng('shake', 0, 1.5, 0.1));
      h += row('Unidades', '', seg('units', [['kmh', 'km/h'], ['mph', 'mph']]));
      h += row('Minimapa', '', tog('minimap'));
      h += row('Fantasma en contrarreloj', '', tog('ghost'));
      h += `<div class="set-row"><div><b>Restablecer progreso</b><small>Borra perfil, ELO y ajustes</small></div><button class="btn danger" id="reset-all">Borrar</button></div>`;
    }
    body.innerHTML = h;
    $$('[data-tog]', body).forEach(b => b.addEventListener('click', () => { s[b.dataset.tog] = !s[b.dataset.tog]; store.save(); this.applySettings(); this.renderSettings(); }));
    $$('[data-seg]', body).forEach(g => $$('button', g).forEach(b => b.addEventListener('click', () => {
      const k = g.dataset.seg; let v = b.dataset.v; if (['camera', 'catchup'].includes(k)) v = +v;
      s[k] = v; store.save(); this.applySettings(); this.renderSettings();
      if (k === 'mobileMode' && v === 'tilt' && isTouch) input.enableTilt();
    })));
    $$('[data-rng]', body).forEach(r => r.addEventListener('input', () => { s[r.dataset.rng] = +r.value; store.save(); this.applySettings(); const sm = r.closest('.set-row').querySelector('small'); if (r.dataset.rng === 'sensitivity') sm.textContent = (+r.value).toFixed(2) + 'x'; if (r.dataset.rng === 'fov') sm.textContent = r.value + '°'; if (r.dataset.rng === 'resScale') sm.textContent = Math.round(r.value * 100) + '% de la resolución nativa'; }));
    $('#reset-all', body)?.addEventListener('click', () => { if (confirm('¿Seguro? Se borrará todo tu progreso.')) store.reset(); });
  }

  // ------------------------------------------------------------------ panel secreto
  cheatsOn() { return store.profile.cheats.unlocked; }
  coinText() { return this.cheatsOn() && store.profile.cheats.coins ? '∞' : store.profile.credits.toLocaleString('es'); }
  refreshCoins() { if (this.cheatsOn() && store.profile.cheats.coins) store.profile.credits = 9999999; }
  refreshCheatButtons() { $$('.cheat-btn').forEach(b => b.classList.toggle('hidden', !this.cheatsOn())); }
  openCode() { const i = $('#code-input'); i.value = ''; i.classList.remove('bad'); this.openOverlay('code'); setTimeout(() => i.focus(), 50); }
  checkCode() {
    const i = $('#code-input');
    const v = i.value.toLowerCase().replace(/[^a-z]/g, '');
    if (v === 'elnene') { this.closeOverlay('code'); this.unlockCheats(); }
    else { i.classList.remove('bad'); void i.offsetWidth; i.classList.add('bad'); audio.lose(); }
  }
  unlockCheats() {
    const ch = store.profile.cheats;
    const first = !ch.unlocked;
    ch.unlocked = true; store.save();
    this.refreshCheatButtons();
    if (first) { audio.win(); this.toast('🔓 Panel secreto desbloqueado', 'ok'); }
    this.openCheats();
  }
  openCheats() { this.openOverlay('cheats'); this.renderCheats(); }
  cheatsChanged() {
    this.refreshCoins(); store.save();
    if (this.race) this.race.applyCheats();
    if ($('#scr-menu').classList.contains('active')) this.renderMenu();
    if ($('#scr-garage').classList.contains('active')) this.renderGarage();
  }
  renderCheats() {
    const ch = store.profile.cheats, p = store.profile, body = $('#cheat-body');
    const pct = (v) => Math.round(v * 100) + '%';
    const apText = () => ch.autopilot ? `${ch.autopilot}% · ${ch.autopilot >= 100 ? 'conduce solo' : 'corrige tu trazada y frenada'}` : 'Apagado';
    const row = (t, d, ctrl) => `<div class="set-row"><div><b>${t}</b><small>${d}</small></div>${ctrl}</div>`;
    const tog = (k) => `<button class="toggle ${ch[k] ? 'on' : ''}" data-ctog="${k}" aria-label="${k}"></button>`;
    const rng = (k, min, max, st) => `<input type="range" min="${min}" max="${max}" step="${st}" value="${ch[k]}" data-crng="${k}">`;
    const sec = (icon, title, inner) => `<details class="cheat-sec" open><summary><i class="fa-solid ${icon}"></i>${title}</summary><div class="inner">${inner}</div></details>`;
    body.innerHTML = `
      <div class="cheat-actions"><button class="btn god" id="ch-god"><i class="fa-solid fa-crown"></i> Modo dios</button><button class="btn" id="ch-off"><i class="fa-solid fa-power-off"></i> Desactivar todo</button></div>
      ${sec('fa-coins', 'Recursos', `
        ${row('Monedas infinitas', 'Créditos ilimitados para comprar todo', tog('coins'))}
        ${row('Todos los autos', `${p.owned.length}/${CAR_ORDER.length} en tu garaje`, '<button class="btn" id="ch-cars">Desbloquear</button>')}
        ${row('Ser el nº 1', `ELO actual ${p.rating} · ${tierOf(p.rating).label}`, '<button class="btn" id="ch-top">Leyenda</button>')}`)}
      ${sec('fa-gauge-high', 'Mejoras del auto', `
        ${row('Potencia del motor', pct(ch.power), rng('power', 1, 2, 0.05))}
        ${row('Agarre de neumáticos', pct(ch.grip), rng('grip', 1, 1.6, 0.05))}
        ${row('Potencia de frenada', pct(ch.brakes), rng('brakes', 1, 2, 0.05))}
        ${row('Indestructible', 'Sin daños ni accidentes', tog('invincible'))}`)}
      ${sec('fa-route', 'Ayudas de carrera', `
        ${row('Piloto asistido', apText(), rng('autopilot', 0, 100, 5))}
        ${row('Línea ideal en la pista', 'Verde acelera · amarillo mantén · rojo frena', tog('line'))}
        ${row('Atravesar rivales', 'Los otros autos no te chocan', tog('noCollide'))}
        ${row('Reaparecer siempre', 'Sin esperar a frenar', tog('freeRespawn'))}
        ${row('Rivales más lentos', 'Los bots van un 14% más lento', tog('slowBots'))}`)}
      <p class="muted small">Las mejoras se aplican al momento, también en plena carrera; "Rivales más lentos" cuenta desde la siguiente. Escribe <b>elnene</b> o toca 5 veces el logo para volver a abrir este panel.</p>
      <button class="btn wide danger" id="ch-lock"><i class="fa-solid fa-lock"></i> Ocultar panel</button>`;
    $$('[data-ctog]', body).forEach(b => b.addEventListener('click', () => { ch[b.dataset.ctog] = !ch[b.dataset.ctog]; this.cheatsChanged(); this.renderCheats(); }));
    $$('[data-crng]', body).forEach(r => r.addEventListener('input', () => {
      ch[r.dataset.crng] = +r.value;
      r.closest('.set-row').querySelector('small').textContent = r.dataset.crng === 'autopilot' ? apText() : pct(+r.value);
      this.cheatsChanged();
    }));
    $('#ch-cars', body).addEventListener('click', () => { p.owned = CAR_ORDER.slice(); this.cheatsChanged(); this.toast('Todos los autos desbloqueados', 'ok'); this.renderCheats(); });
    $('#ch-top', body).addEventListener('click', () => {
      const top = Math.max(...store.roster.map(r => r.rating));
      p.rating = Math.max(p.rating, top + 150, 2150); p.peak = Math.max(p.peak, p.rating);
      p.history.push(p.rating); if (p.history.length > 60) p.history.shift();
      this.cheatsChanged(); this.toast('👑 Eres el nº 1 del ranking', 'ok'); this.renderCheats();
    });
    $('#ch-god', body).addEventListener('click', () => {
      Object.assign(ch, { coins: true, power: 1.6, grip: 1.4, brakes: 1.6, invincible: true, autopilot: 70, line: true, freeRespawn: true, slowBots: true });
      p.owned = CAR_ORDER.slice();
      this.cheatsChanged(); this.toast('👑 Modo dios activado', 'ok'); this.renderCheats();
    });
    $('#ch-off', body).addEventListener('click', () => {
      Object.assign(ch, { coins: false, power: 1, grip: 1, brakes: 1, invincible: false, autopilot: 0, line: false, noCollide: false, freeRespawn: false, slowBots: false });
      this.cheatsChanged(); this.renderCheats();
    });
    $('#ch-lock', body).addEventListener('click', () => {
      ch.unlocked = false; this.cheatsChanged(); this.refreshCheatButtons(); this.closeOverlay('cheats'); this.toast('Panel oculto: las mejoras quedan en pausa');
    });
  }

  // ------------------------------------------------------------------ multijugador
  meForNet() { const p = store.profile; return { name: p.name, car: p.car, custom: p.custom[p.car], rating: p.rating }; }
  renderMp() {
    const inLobby = this.net && this.net.connected;
    $('#mp-start').classList.toggle('hidden', !!inLobby);
    $('#mp-lobby').classList.toggle('hidden', !inLobby);
    if (!inLobby) return;
    const net = this.net;
    $('#mp-room-code').textContent = net.code;
    net.players.forEach(pl => { pl.car = CARS[pl.car] ? pl.car : 'vortex'; pl.rating = Math.max(100, Math.min(4000, +pl.rating || 1000)); });
    $('#mp-players').innerHTML = net.players.map(pl => `<li><span class="dot ${pl.ready ? 'ok' : ''}"></span><b>${escapeHtml(pl.name)}</b>${pl.host ? ' <i class="fa-solid fa-crown" style="color:var(--gold)"></i>' : ''}${pl.id === net.myId ? ' <span class="muted">(tú)</span>' : ''}<small>${CARS[pl.car]?.name || ''} · ${tierOf(pl.rating || 1000).label}</small></li>`).join('') + (net.players.length < 2 ? '<li class="muted"><i class="fa-solid fa-hourglass-half"></i> Esperando a tu amigo…</li>' : '');
    const st = net.settings || {};
    const box = $('#mp-settings');
    if (net.isHost) {
      box.innerHTML = `<div class="opt"><label>Pista</label><div class="chips">${TRACK_ORDER.map(id => `<button class="chip ${st.trackId === id ? 'active' : ''}" data-mpt="${id}">${TRACKS[id].name}</button>`).join('')}</div></div>
        <div class="opt"><label>Vueltas · Bots</label><div style="display:flex;gap:10px"><div class="stepper" style="flex:1"><button data-mps="laps" data-d="-1">−</button><b>${st.laps}</b><button data-mps="laps" data-d="1">+</button></div><div class="stepper" style="flex:1"><button data-mps="bots" data-d="-1">−</button><b>${st.bots}</b><button data-mps="bots" data-d="1">+</button></div></div></div>
        <div class="opt"><label>Dificultad bots</label><div class="seg" id="mp-diff"></div></div>
        <div class="opt"><label>Hora / Clima</label><div class="seg" id="mp-time"></div></div>`;
      $$('[data-mpt]', box).forEach(b => b.addEventListener('click', () => { st.trackId = b.dataset.mpt; net.setSettings(st); this.renderMp(); }));
      $$('[data-mps]', box).forEach(b => b.addEventListener('click', () => { const k = b.dataset.mps; st[k] = Math.max(k === 'laps' ? 1 : 0, Math.min(k === 'laps' ? 10 : 6, st[k] + +b.dataset.d)); net.setSettings(st); this.renderMp(); }));
      segment($('#mp-diff'), Object.entries(DIFFICULTIES).map(([k, v]) => [k, v.name]), st.difficulty, v => { st.difficulty = v; net.setSettings(st); });
      segment($('#mp-time'), [['day', 'Día'], ['sunset', 'Tarde'], ['night', 'Noche'], ['rain', 'Lluvia']], st.weather === 'rain' ? 'rain' : st.time, v => { if (v === 'rain') { st.weather = 'rain'; st.time = 'day'; } else { st.weather = 'dry'; st.time = v; } net.setSettings(st); });
      const allReady = net.players.length >= 2 && net.players.every(pl => pl.ready);
      $('#mp-go').disabled = !allReady; $('#mp-go').innerHTML = '<i class="fa-solid fa-flag-checkered"></i> Iniciar';
    } else {
      box.innerHTML = `<p class="muted"><i class="fa-solid fa-map-location-dot"></i> ${TRACKS[st.trackId]?.name || '—'} · ${st.laps} vueltas · ${st.bots} bots · ${DIFFICULTIES[st.difficulty]?.name || ''}</p>`;
      const me = net.players.find(pl => pl.id === net.myId);
      $('#mp-go').disabled = false;
      $('#mp-go').innerHTML = me?.ready ? '<i class="fa-solid fa-xmark"></i> No listo' : '<i class="fa-solid fa-check"></i> Listo';
    }
  }
  bindNetHandlers() {
    const net = this.net;
    net.on('lobby', () => { if (!this.race) this.renderMp(); });
    net.on('left', () => { if (!this.race) { this.renderMp(); this.toast('Un jugador ha salido'); } });
    net.on('hostLeft', () => { if (!this.race) { this.toast('El anfitrión cerró la sala', 'err'); this.net.leave(); this.net = null; this.renderMp(); } });
    net.on('error', (e) => this.toast(e.message || 'Error de conexión', 'err'));
    net.on('start', (m) => this.onNetStart(m));
    net.on('backToLobby', () => { if (this.race && $('#scr-results').classList.contains('active')) { /* el jugador decide */ } });
  }
  async createRoom() {
    const st = $('#mp-status'); st.className = 'mp-status'; st.textContent = 'Creando sala…';
    try {
      this.net = new Net(); this.bindNetHandlers();
      await this.net.createRoom(this.meForNet());
      this.net.settings = { trackId: 'costa', laps: 3, bots: 2, difficulty: 'medio', time: 'day', weather: 'dry' };
      this.net.broadcastLobby();
      st.textContent = '';
      this.renderMp();
    } catch (e) { st.className = 'mp-status err'; st.textContent = 'No se pudo crear la sala: ' + (e.message || e.type || 'error de red'); this.net = null; }
  }
  async joinRoom() {
    const code = $('#mp-code').value.trim().toUpperCase();
    const st = $('#mp-status');
    if (code.length !== 5) { st.className = 'mp-status err'; st.textContent = 'El código tiene 5 caracteres'; return; }
    st.className = 'mp-status'; st.textContent = 'Conectando con ' + code + '…';
    try {
      this.net = new Net(); this.bindNetHandlers();
      await this.net.joinRoom(code, this.meForNet());
      st.textContent = ''; this.renderMp(); this.toast('¡Conectado a la sala!', 'ok');
    } catch (e) { st.className = 'mp-status err'; st.textContent = e.message || 'No se pudo conectar'; this.net?.leave(); this.net = null; }
  }
  async shareRoom() {
    const url = `${location.origin}${location.pathname}?sala=${this.net.code}`;
    const text = `¡Corre conmigo en Apex Racing! Código de sala: ${this.net.code}`;
    try { if (navigator.share) { await navigator.share({ title: 'Apex Racing', text, url }); return; } } catch { }
    try { await navigator.clipboard.writeText(url); this.toast('Enlace copiado', 'ok'); } catch { this.toast(url); }
  }
  mpGo() {
    const net = this.net; if (!net) return;
    if (!net.isHost) {
      const me = net.players.find(pl => pl.id === net.myId); const v = !me?.ready;
      const p = store.profile; net.setReady(v, p.car, p.custom[p.car]);
      return;
    }
    const st = net.settings;
    const humans = net.players.map(pl => sanitizeEntry({ id: pl.id, name: pl.name, carId: pl.id === net.myId ? store.profile.car : pl.car, custom: pl.id === net.myId ? store.profile.custom[store.profile.car] : pl.custom, rating: pl.id === net.myId ? store.profile.rating : pl.rating }));
    const grid = this.buildGrid('online', st.trackId, st.bots, st.difficulty, humans).map(g => ({ ...g, tune: undefined }));
    const startAt = net.now() + 14000;
    const msg = { t: 'start', trackId: st.trackId, laps: st.laps, grid, time: st.time, weather: st.weather, startAt };
    net.sendAll(msg);
    this.onNetStart(msg);
  }
  onNetStart(m) {
    const net = this.net;
    if (!TRACKS[m.trackId] || !Array.isArray(m.grid)) return;
    m.laps = Math.max(1, Math.min(10, m.laps | 0));
    const grid = m.grid.slice(0, 12).map(sanitizeEntry).map(g => {
      const mine = g.id === net.myId;
      return { ...g, isPlayer: mine, remote: !mine && (g.isHuman || !net.isHost), isBot: g.isBot, tune: mine ? store.profile.tune[g.carId] : undefined };
    });
    this.launchRace({ mode: 'online', trackId: m.trackId, laps: m.laps, grid, time: m.time, weather: m.weather, startAt: m.startAt, net });
  }
}

// Validación de datos recibidos de otros jugadores
const HEX = /^#[0-9a-f]{6}$/i;
function sanitizeCustom(c = {}) {
  const d = { ...DEFAULT_CUSTOM_SAFE };
  for (const k of ['paint', 'accent', 'rimColor', 'caliper', 'liveryColor']) if (HEX.test(c[k])) d[k] = c[k];
  if (FINISHES[c.finish]) d.finish = c.finish; if (RIMS[c.rim]) d.rim = c.rim; if (LIVERIES[c.livery]) d.livery = c.livery;
  if (SPOILERS[c.spoiler]) d.spoiler = c.spoiler; if (UNDERGLOW.some(u => u.id === c.underglow)) d.underglow = c.underglow;
  d.number = Math.max(0, Math.min(99, c.number | 0)); d.tint = Math.max(0, Math.min(1, +c.tint || 0));
  return d;
}
function sanitizeEntry(g) {
  return {
    id: String(g.id).slice(0, 64), name: String(g.name || 'Piloto').slice(0, 16), carId: CARS[g.carId] ? g.carId : 'vortex',
    custom: sanitizeCustom(g.custom), isBot: !!g.isBot, isHuman: !!g.isHuman, rating: Math.max(100, Math.min(4000, +g.rating || 1000)),
    skill: Math.max(0, Math.min(1, +g.skill || 0.5)), seed: g.seed | 0, aggression: Math.max(0, Math.min(1, +g.aggression || 0.5)),
    paceScale: Math.max(0.8, Math.min(1.2, +g.paceScale || 1))
  };
}
const DEFAULT_CUSTOM_SAFE = { paint: '#888888', finish: 'metallic', accent: '#111111', rim: 'five', rimColor: '#1b1b1f', caliper: '#e6b800', livery: 'none', liveryColor: '#ffffff', spoiler: 'lip', number: 7, underglow: 'off', tint: 0.6 };

function statBars(spec) {
  const s = spec.stats;
  return [['Velocidad', s.speed], ['Aceleración', s.accel], ['Agarre', s.grip], ['Frenada', s.brake]]
    .map(([n, v]) => `<div class="stat-row"><span>${n}</span><span class="bar"><i style="width:${v}%"></i></span><b>${v}</b></div>`).join('');
}
function segment(el, opts, cur, onPick) {
  el.innerHTML = opts.map(([v, l]) => `<button class="${String(cur) === String(v) ? 'active' : ''}" data-v="${v}">${l}</button>`).join('');
  $$('button', el).forEach(b => b.addEventListener('click', () => { $$('button', el).forEach(x => x.classList.remove('active')); b.classList.add('active'); onPick(b.dataset.v); }));
}
function tick() { return new Promise(r => requestAnimationFrame(() => r())); }

const app = new App();
window.__app = app;
app.init().catch(err => {
  console.error(err);
  const m = document.getElementById('boot-msg');
  if (m) m.textContent = 'Error al iniciar: ' + (err.message || err) + '. Tu navegador necesita WebGL.';
});
