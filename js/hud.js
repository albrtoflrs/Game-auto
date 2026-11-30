// ============================================================================
// HUD de carrera: velocímetro/tacómetro en canvas, torre de posiciones,
// minimapa, tiempos por vuelta, mensajes y cuenta atrás.
// ============================================================================
const $ = (id) => document.getElementById(id);

export function fmtTime(t) {
  if (!isFinite(t) || t <= 0) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`;
}
export function fmtGap(g) { return (g >= 0 ? '+' : '−') + Math.abs(g).toFixed(1); }

export function drawTrackMap(canvas, track, opts = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
  for (let i = 0; i < track.N; i++) { minx = Math.min(minx, track.px[i]); maxx = Math.max(maxx, track.px[i]); minz = Math.min(minz, track.pz[i]); maxz = Math.max(maxz, track.pz[i]); }
  const pad = opts.pad ?? 14;
  const sc = Math.min((W - pad * 2) / (maxx - minx), (H - pad * 2) / (maxz - minz));
  const ox = (W - (maxx - minx) * sc) / 2, oz = (H - (maxz - minz) * sc) / 2;
  // X invertido para que coincida con la vista desde arriba (izquierda = +X)
  const tf = (x, z) => [W - (ox + (x - minx) * sc), H - (oz + (z - minz) * sc)];
  ctx.clearRect(0, 0, W, H);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const path = () => { ctx.beginPath(); for (let i = 0; i <= track.N; i++) { const k = i % track.N; const [x, y] = tf(track.px[k], track.pz[k]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } };
  path(); ctx.strokeStyle = opts.outline || 'rgba(255,255,255,0.18)'; ctx.lineWidth = opts.width ? opts.width + 4 : 8; ctx.stroke();
  path(); ctx.strokeStyle = opts.color || 'rgba(255,255,255,0.85)'; ctx.lineWidth = opts.width || 3.5; ctx.stroke();
  const [sx, sy] = tf(track.px[0], track.pz[0]);
  ctx.fillStyle = '#ff2d55'; ctx.fillRect(sx - 4, sy - 4, 8, 8);
  return tf;
}

export class Hud {
  constructor() {
    this.el = {
      pos: $('h-pos'), posOf: $('h-pos-of'), lap: $('h-lap'), time: $('h-time'), best: $('h-best'),
      tower: $('h-tower'), map: $('h-map'), msg: $('h-msg'), sub: $('h-sub'), count: $('h-count'),
      wrong: $('h-wrong'), gauge: $('h-gauge'), dmg: $('h-dmg'), fps: $('h-fps')
    };
    this.gctx = this.el.gauge.getContext('2d');
    this.mctx = this.el.map.getContext('2d');
    this.t = 0; this.lastPos = 0;
  }

  setup(track, entries, player, opts) {
    this.track = track; this.player = player; this.opts = opts;
    this.el.posOf.textContent = '/' + entries.length;
    this.el.map.style.display = opts.minimap ? '' : 'none';
    // pre-render del trazado
    const off = document.createElement('canvas'); off.width = this.el.map.width; off.height = this.el.map.height;
    this.tf = drawTrackMap(off, track, { pad: 18, width: 3 });
    this.mapBg = off;
    this.el.tower.innerHTML = '';
    this.towerRows = new Map();
    for (const e of entries) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="p"></span><span class="c" style="background:${e.custom?.paint || '#888'}"></span><span class="n">${escapeHtml(e.name)}${e.isHuman && !e.isPlayer ? '<i class="fa-solid fa-user hum"></i>' : ''}</span><span class="g"></span>`;
      if (e.isPlayer) li.classList.add('me');
      this.towerRows.set(e, li);
      this.el.tower.appendChild(li);
    }
    this.el.dmg.style.width = '0%';
    this.el.wrong.style.display = 'none';
    this.el.best.textContent = fmtTime(opts.bestLap);
  }

  message(text, sub = '', color = '') {
    const m = this.el.msg; m.textContent = text; m.style.color = color; m.classList.remove('show'); void m.offsetWidth; m.classList.add('show');
    const s = this.el.sub; s.textContent = sub; s.classList.remove('show'); if (sub) { void s.offsetWidth; s.classList.add('show'); }
  }
  countdown(v) {
    const c = this.el.count;
    if (v == null) { c.style.display = 'none'; return; }
    c.style.display = 'block'; c.textContent = v; c.classList.toggle('go', v === '¡YA!');
    c.classList.remove('tick'); void c.offsetWidth; c.classList.add('tick');
  }

  update(dt, sim, standings, fps) {
    this.t += dt;
    const p = this.player, car = p.car;
    this.drawGauge(car);
    if (this.t < 0.1) return; // DOM a 10 Hz
    this.t = 0;
    const L = sim.track.length;
    const pos = p.position;
    if (pos !== this.lastPos) {
      this.el.pos.textContent = pos;
      if (this.lastPos && pos < this.lastPos) { this.el.pos.parentElement.classList.remove('pulse'); void this.el.pos.offsetWidth; this.el.pos.parentElement.classList.add('pulse'); }
      this.lastPos = pos;
    }
    const lap = Math.max(1, Math.min(sim.laps, p.lap || 1));
    this.el.lap.textContent = this.opts.timeTrial ? `${p.lapTimes.length + 1}` : `${lap}/${sim.laps}`;
    const cur = sim.racing && !p.finished ? sim.time - p.lapStart : 0;
    this.el.time.textContent = sim.racing ? fmtTime(this.opts.timeTrial ? cur : (p.finished ? p.finishTime : sim.time)) : '0:00.000';
    if (isFinite(p.bestLap)) this.el.best.textContent = fmtTime(p.bestLap);
    // torre
    const myProg = p.progress;
    const avgSpeed = Math.max(20, Math.abs(car.u));
    standings.forEach((e, i) => {
      const li = this.towerRows.get(e); if (!li) return;
      li.style.order = i;
      li.children[0].textContent = i + 1;
      let g = '';
      if (e === p) g = e.finished ? '🏁' : '';
      else if (e.finished && p.finished) g = fmtGap(e.finishTime - p.finishTime);
      else g = fmtGap((myProg - e.progress) / avgSpeed);
      if (e.wrecked > 0) g = '💥';
      li.children[3].textContent = g;
    });
    this.el.wrong.style.display = p.wrongWay > 1 ? 'block' : 'none';
    this.el.dmg.style.width = car.damage.toFixed(0) + '%';
    if (fps != null) this.el.fps.textContent = fps;
    // minimapa
    if (this.opts.minimap) {
      const ctx = this.mctx; ctx.clearRect(0, 0, 180, 180); ctx.drawImage(this.mapBg, 0, 0);
      for (const e of standings) {
        const [x, y] = this.tf(e.car.x, e.car.z);
        ctx.beginPath(); ctx.arc(x, y, e === p ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = e === p ? '#fff' : (e.custom?.paint || '#aaa'); ctx.fill();
        if (e === p) { ctx.lineWidth = 2.5; ctx.strokeStyle = '#ff2d55'; ctx.stroke(); }
      }
    }
  }

  drawGauge(car) {
    const ctx = this.gctx, W = 260, cx = 130, cy = 140, R = 104;
    ctx.clearRect(0, 0, W, W);
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const spec = car.spec;
    const rpmF = Math.min(1, Math.max(0, car.rpm / spec.redline));
    // fondo
    ctx.beginPath(); ctx.arc(cx, cy, R + 14, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,8,12,0.55)'; ctx.fill();
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 12; ctx.stroke();
    // zona roja
    ctx.beginPath(); ctx.arc(cx, cy, R, a0 + (a1 - a0) * 0.88, a1); ctx.strokeStyle = 'rgba(255,45,85,0.35)'; ctx.stroke();
    // tacómetro
    const grd = ctx.createLinearGradient(20, 0, 240, 0); grd.addColorStop(0, '#29e0ff'); grd.addColorStop(0.7, '#ffcc33'); grd.addColorStop(1, '#ff2d55');
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a0 + (a1 - a0) * rpmF); ctx.strokeStyle = rpmF > 0.9 ? '#ff2d55' : grd; ctx.lineWidth = 12; ctx.stroke();
    // marcas
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    const steps = Math.ceil(spec.redline / 1000);
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (a1 - a0) * Math.min(1, i * 1000 / spec.redline);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (R - 16), cy + Math.sin(a) * (R - 16)); ctx.lineTo(cx + Math.cos(a) * (R - 24), cy + Math.sin(a) * (R - 24)); ctx.stroke();
    }
    // velocidad
    const mph = this.opts?.units === 'mph';
    const v = Math.round(Math.abs(car.u) * (mph ? 2.237 : 3.6));
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 italic 58px Orbitron, sans-serif'; ctx.fillText(v, cx, cy - 4);
    ctx.font = '700 15px Rajdhani, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText(mph ? 'MPH' : 'KM/H', cx, cy + 30);
    // marcha
    const gear = car.u < -0.5 && car.brake > 0.3 ? 'R' : (spec.ev ? 'D' : String(car.gear));
    ctx.font = '800 26px Orbitron, sans-serif';
    ctx.fillStyle = car.shiftTimer > 0 ? '#ffcc33' : rpmF > 0.93 ? '#ff2d55' : '#29e0ff';
    ctx.fillText(gear, cx, cy + 66);
    // luces de cambio
    if (!spec.ev) for (let i = 0; i < 5; i++) {
      const on = rpmF > 0.72 + i * 0.05;
      ctx.beginPath(); ctx.arc(cx - 40 + i * 20, cy - 56, 5, 0, Math.PI * 2);
      ctx.fillStyle = on ? (i < 2 ? '#2ee59d' : i < 4 ? '#ffcc33' : '#ff2d55') : 'rgba(255,255,255,0.12)'; ctx.fill();
    }
    // indicadores de ayudas
    ctx.font = '700 11px Rajdhani'; ctx.fillStyle = car.wheelspin > 0.1 ? '#ffcc33' : 'rgba(255,255,255,0.25)';
    ctx.fillText('TCS', cx - 54, cy + 92);
    ctx.fillStyle = car.lockup > 0.1 ? '#ffcc33' : 'rgba(255,255,255,0.25)'; ctx.fillText('ABS', cx + 54, cy + 92);
    if (car.draft > 0.15) { ctx.fillStyle = '#29e0ff'; ctx.fillText('REBUFO', cx, cy + 92); }
  }
}

export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
