// ============================================================================
// Construcción del mundo 3D: asfalto, pianos, muros, terreno con relieve,
// cielo físico, iluminación por hora del día, clima y decorado por temática.
// ============================================================================
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

function canvasTex(w, h, draw, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function asphaltTex(city) {
  return canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = city ? '#2b2c30' : '#36373b'; g.fillRect(0, 0, w, h);
    const r = rng(7);
    for (let i = 0; i < 9000; i++) {
      const v = 30 + r() * 45; g.fillStyle = `rgba(${v},${v},${v + 3},${0.25 + r() * 0.4})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    // marcas de goma en la trazada
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0.0, 'rgba(0,0,0,0)'); grd.addColorStop(0.35, 'rgba(10,10,12,0.25)'); grd.addColorStop(0.5, 'rgba(10,10,12,0.35)'); grd.addColorStop(0.65, 'rgba(10,10,12,0.25)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    // líneas blancas de borde
    g.fillStyle = '#e9e9e9'; g.fillRect(3, 0, 7, h); g.fillRect(w - 10, 0, 7, h);
    if (city) { g.fillStyle = '#d9b300'; for (let y = 0; y < h; y += 128) g.fillRect(w / 2 - 3, y, 6, 64); }
  }, [1, 1]);
}
function kerbTex() {
  return canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#d0141c'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#f2f2f2'; g.fillRect(0, h / 2, w, h / 2);
    g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(0, 0, 6, h);
  });
}
function barrierTex(kind) {
  return canvasTex(256, 64, (g, w, h) => {
    if (kind === 'concrete') {
      g.fillStyle = '#b9bcc2'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#d61f2c'; g.fillRect(0, 0, w / 2, 10); g.fillStyle = '#f0f0f0'; g.fillRect(w / 2, 0, w / 2, 10);
      g.fillStyle = '#121418'; g.fillRect(0, 18, w, 30);
      g.fillStyle = '#29e0ff'; g.font = 'bold 22px Arial'; g.fillText('APEX • RACING', 40, 41);
    } else {
      g.fillStyle = '#9aa1aa'; g.fillRect(0, 0, w, h);
      for (let y = 8; y < h; y += 18) { g.fillStyle = '#c7ccd3'; g.fillRect(0, y, w, 6); g.fillStyle = '#6f757d'; g.fillRect(0, y + 6, w, 3); }
      for (let x = 0; x < w; x += 64) { g.fillStyle = '#4a4f57'; g.fillRect(x, 0, 6, h); }
    }
  });
}
function grassTex(col) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 6000; i++) {
      const d = (r() - 0.5) * 40;
      g.fillStyle = `rgba(${128 + d},${128 + d},${128 + d},0.12)`;
      g.fillRect(r() * w, r() * h, 2, 2 + r() * 3);
    }
  }, [60, 60]);
}
function windowsTex() {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#0d0f16'; g.fillRect(0, 0, w, h);
    const r = rng(11);
    for (let y = 6; y < h; y += 12) for (let x = 6; x < w; x += 12) {
      const on = r() < 0.42;
      g.fillStyle = on ? (r() < 0.5 ? '#ffd98a' : '#9fd8ff') : '#1a1e28';
      g.fillRect(x, y, 7, 8);
    }
  }, [1, 1]);
}

const THEMES = {
  coast: { grass: '#5d8a3a', ground2: '#d8c690', barrier: 'armco', fog: 0.0018, props: 'palms' },
  city: { grass: '#3a3d44', ground2: '#2a2c31', barrier: 'concrete', fog: 0.003, props: 'city' },
  forest: { grass: '#476f2e', ground2: '#5b6e3a', barrier: 'armco', fog: 0.0024, props: 'pines' },
  desert: { grass: '#c9a36a', ground2: '#b98b52', barrier: 'armco', fog: 0.0016, props: 'desert' }
};

export const TIMES = {
  day:    { sunElev: 48, sunAz: 140, turbidity: 6, rayleigh: 1.2, exposure: 0.62, hemi: 0.9, sun: 3.2, fogColor: 0xbcd3e6, ambient: 0x99aabb },
  sunset: { sunElev: 6, sunAz: 250, turbidity: 10, rayleigh: 3, exposure: 0.55, hemi: 0.55, sun: 2.4, fogColor: 0xe0a070, ambient: 0x886655 },
  night:  { sunElev: -10, sunAz: 200, turbidity: 2, rayleigh: 0.3, exposure: 0.85, hemi: 0.22, sun: 0.35, fogColor: 0x0a0e1a, ambient: 0x223355 }
};

export class World {
  constructor(renderer, scene, track, opts) {
    this.renderer = renderer; this.scene = scene; this.track = track;
    this.opts = opts; // {time, rain, quality: 0..3, theme}
    this.group = new THREE.Group(); scene.add(this.group);
    this.theme = THEMES[track.def.theme] || THEMES.coast;
    this.disposables = [];
    this.animated = [];
    this.buildDistanceGrid();
    this.buildSky();
    this.buildLights();
    this.buildRoad();
    this.buildWalls();
    this.buildTerrain();
    this.buildStartArea();
    this.buildProps();
    if (opts.rain) this.buildRain();
  }

  // Rejilla espacial para distancia a la pista
  buildDistanceGrid() {
    const t = this.track; const cell = 25;
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (let i = 0; i < t.N; i++) { minx = Math.min(minx, t.px[i]); maxx = Math.max(maxx, t.px[i]); minz = Math.min(minz, t.pz[i]); maxz = Math.max(maxz, t.pz[i]); }
    this.bounds = { minx, maxx, minz, maxz, cx: (minx + maxx) / 2, cz: (minz + maxz) / 2, r: Math.max(maxx - minx, maxz - minz) / 2 };
    const grid = new Map();
    for (let i = 0; i < t.N; i++) {
      const k = Math.floor(t.px[i] / cell) + ',' + Math.floor(t.pz[i] / cell);
      if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
    this._grid = grid; this._cell = cell;
  }
  nearest(x, z) {
    const t = this.track, cell = this._cell;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    let best = Infinity, bi = 0;
    for (let r = 0; r < 12; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const arr = this._grid.get((cx + dx) + ',' + (cz + dz)); if (!arr) continue;
        for (const i of arr) { const d = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (d < best) { best = d; bi = i; } }
      }
      if (best < (r * cell) ** 2) break;
    }
    if (!isFinite(best)) {
      for (let i = 0; i < t.N; i += 4) { const d = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (d < best) { best = d; bi = i; } }
    }
    return { d: Math.sqrt(best), i: bi };
  }

  buildSky() {
    const T = TIMES[this.opts.time] || TIMES.day;
    this.timeCfg = T;
    const rain = this.opts.rain;
    const sky = new Sky(); sky.scale.setScalar(4000);
    const u = sky.material.uniforms;
    u.turbidity.value = rain ? 18 : T.turbidity; u.rayleigh.value = rain ? 0.6 : T.rayleigh;
    u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    const phi = THREE.MathUtils.degToRad(90 - T.sunElev), theta = THREE.MathUtils.degToRad(T.sunAz);
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sunDir);
    this.group.add(sky); this.sky = sky;
    this.renderer.toneMappingExposure = T.exposure * (rain ? 0.8 : 1);

    // Mapa de entorno para reflejos (generado una vez)
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const sky2 = new Sky(); sky2.scale.setScalar(1000);
    Object.keys(u).forEach(k => { if (sky2.material.uniforms[k]) sky2.material.uniforms[k].value = u[k].value; });
    envScene.add(sky2);
    if (this.opts.time === 'night') {
      envScene.background = new THREE.Color(0x05070d); sky2.visible = false;
      const g = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 8), new THREE.MeshBasicMaterial({ color: 0x223355, side: THREE.BackSide }));
      envScene.add(g);
      for (let i = 0; i < 8; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 4), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff40c0 : 0x40d0ff })); l.position.set(Math.cos(i) * 8, 1 + (i % 3), Math.sin(i) * 8); envScene.add(l); }
    }
    const rt = pm.fromScene(envScene, 0.02);
    this.scene.environment = rt.texture;
    this.disposables.push(rt, pm);

    if (this.opts.time === 'night') {
      sky.visible = false;
      this.scene.background = new THREE.Color(0x04060c);
      // estrellas
      const n = 1500, pos = new Float32Array(n * 3); const r = rng(5);
      for (let i = 0; i < n; i++) {
        const th = r() * Math.PI * 2, ph = Math.acos(r() * 0.95);
        pos.set([Math.sin(ph) * Math.cos(th) * 1800, Math.cos(ph) * 1800, Math.sin(ph) * Math.sin(th) * 1800], i * 3);
      }
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false }));
      this.group.add(stars);
      const moon = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), new THREE.MeshBasicMaterial({ color: 0xf4f1e6, fog: false }));
      moon.position.set(-900, 700, -1200); this.group.add(moon);
    } else this.scene.background = null;
    const fogCol = rain ? 0x8a929c : T.fogColor;
    this.scene.fog = new THREE.FogExp2(fogCol, this.theme.fog * (rain ? 2.2 : 1));
  }

  buildLights() {
    const T = this.timeCfg, q = this.opts.quality;
    const hemi = new THREE.HemisphereLight(this.opts.time === 'night' ? 0x334466 : 0xcfe6ff, this.opts.time === 'night' ? 0x080a10 : 0x5a5040, T.hemi * (this.opts.rain ? 0.8 : 1));
    this.group.add(hemi);
    const sunCol = this.opts.time === 'sunset' ? 0xffb070 : this.opts.time === 'night' ? 0x8899cc : 0xfff3e0;
    const sun = new THREE.DirectionalLight(sunCol, T.sun * (this.opts.rain ? 0.45 : 1));
    const dir = this.opts.time === 'night' ? new THREE.Vector3(-0.5, 0.7, -0.6).normalize() : this.sunDir.clone();
    if (dir.y < 0.15) dir.y = 0.15;
    this.lightDir = dir.normalize();
    sun.position.copy(this.lightDir).multiplyScalar(120);
    if (q >= 1 && this.opts.shadows) {
      sun.castShadow = true;
      const sz = q >= 3 ? 4096 : q >= 2 ? 2048 : 1024;
      sun.shadow.mapSize.set(sz, sz);
      const c = sun.shadow.camera; c.left = -60; c.right = 60; c.top = 60; c.bottom = -60; c.near = 10; c.far = 320;
      sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    }
    this.group.add(sun); this.group.add(sun.target);
    this.sun = sun;
  }

  // Seguir al jugador con la sombra
  updateShadow(x, y, z) {
    this.sun.position.set(x + this.lightDir.x * 150, y + this.lightDir.y * 150, z + this.lightDir.z * 150);
    this.sun.target.position.set(x, y, z);
  }

  ribbon(fromD, toD, yOff, mat, filter, vScale = 0.1, segAcross = 1, yFn = null) {
    const t = this.track, N = t.N;
    const pos = [], uv = [], idx = [];
    let vi = 0;
    let run = false;
    for (let k = 0; k <= N; k++) {
      const i = k % N;
      const on = !filter || filter(i);
      if (!on) { run = false; continue; }
      for (let a = 0; a <= segAcross; a++) {
        const f = a / segAcross;
        const d = fromD + (toD - fromD) * f;
        const y = t.py[i] + yOff + (yFn ? yFn(f) : 0);
        pos.push(t.px[i] + t.nx[i] * d, y, t.pz[i] + t.nz[i] * d);
        uv.push(f, (k === N ? t.length : t.s[i]) * vScale);
      }
      if (run) {
        const base = vi - (segAcross + 1);
        for (let a = 0; a < segAcross; a++) {
          const p0 = base + a, p1 = base + a + 1, p2 = vi + a, p3 = vi + a + 1;
          idx.push(p0, p1, p2, p1, p3, p2);
        }
      }
      vi += segAcross + 1; run = true;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    this.group.add(m);
    return m;
  }

  buildRoad() {
    const t = this.track, hw = t.halfWidth;
    const city = t.def.theme === 'city';
    const wet = this.opts.rain;
    const tex = asphaltTex(city); tex.repeat.set(1, 1);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: wet ? 0.18 : 0.86, metalness: wet ? 0.35 : 0.0, envMapIntensity: wet ? 1.6 : 0.4 });
    const road = this.ribbon(hw + 0.5, -hw - 0.5, 0.03, mat, null, 1 / 24, 4);
    road.receiveShadow = true;
    // pianos
    const km = new THREE.MeshStandardMaterial({ map: kerbTex(), roughness: 0.6 });
    km.map.repeat.set(1, 1);
    const kL = this.ribbon(hw + 1.5, hw + 0.1, 0.04, km, i => t.kerbL[i], 1 / 4, 2, f => Math.sin(f * Math.PI) * 0.05);
    const kR = this.ribbon(-hw - 0.1, -hw - 1.5, 0.04, km, i => t.kerbR[i], 1 / 4, 2, f => Math.sin(f * Math.PI) * 0.05);
    kL.receiveShadow = kR.receiveShadow = true;
    // escapatoria (grava en curvas / acera en ciudad)
    const runMat = new THREE.MeshStandardMaterial({ color: city ? 0x55585f : (t.def.theme === 'desert' ? 0xd8b880 : 0xb8a888), roughness: 1 });
    const wd = t.wallDist;
    if (t.runoff > 3) {
      this.ribbon(wd, hw + 1.4, 0.015, runMat, i => t.kerbR[i] || t.kerbL[i], 1 / 8, 1).receiveShadow = true;
      this.ribbon(-hw - 1.4, -wd, 0.015, runMat, i => t.kerbR[i] || t.kerbL[i], 1 / 8, 1).receiveShadow = true;
    } else {
      this.ribbon(wd, hw + 0.5, 0.06, runMat, null, 1 / 8, 1).receiveShadow = true;
      this.ribbon(-hw - 0.5, -wd, 0.06, runMat, null, 1 / 8, 1).receiveShadow = true;
    }
    // línea de salida/meta (ajedrezado)
    const chk = canvasTex(128, 16, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 8, y * 8, 8, 8); } });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 1, 1.6), new THREE.MeshStandardMaterial({ map: chk, roughness: 0.7 }));
    const p0 = t.pointAt(0, 0);
    line.rotation.x = -Math.PI / 2; line.rotation.z = p0.heading + Math.PI / 2 - Math.PI / 2;
    line.position.set(p0.x, p0.y + 0.045, p0.z);
    line.rotation.order = 'YXZ'; line.rotation.set(-Math.PI / 2, p0.heading, 0); line.rotation.y = p0.heading;
    this.group.add(line);
    // casillas de parrilla
    const gm = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let k = 0; k < 8; k++) {
      const sv = t.length - 10 - k * 8.5 + 2.6;
      const d = (k % 2 === 0 ? 1 : -1) * Math.min(3.2, t.halfWidth - 2.2);
      const p = t.pointAt(sv, d);
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.25), gm);
      bar.rotation.order = 'YXZ'; bar.rotation.set(-Math.PI / 2, p.heading, 0);
      bar.position.set(p.x, p.y + 0.045, p.z); this.group.add(bar);
    }
  }

  buildWalls() {
    const t = this.track, wd = t.wallDist;
    const kind = this.theme.barrier;
    const tex = barrierTex(kind);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: kind === 'concrete' ? 0.85 : 0.4, metalness: kind === 'concrete' ? 0 : 0.6, side: THREE.DoubleSide });
    const h = kind === 'concrete' ? 1.1 : 0.9;
    for (const side of [1, -1]) {
      const N = t.N, pos = [], uv = [], idx = [];
      for (let k = 0; k <= N; k++) {
        const i = k % N; const d = side * wd;
        const x = t.px[i] + t.nx[i] * d, z = t.pz[i] + t.nz[i] * d, y = t.py[i];
        const v = (k === N ? t.length : t.s[i]) / 8;
        pos.push(x, y - 0.3, z, x, y + h, z); uv.push(v, 0, v, 1);
        if (k > 0) { const b = (k - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.castShadow = this.opts.quality >= 2; m.receiveShadow = true;
      this.group.add(m);
    }
    // vallas altas (ciudad) / pilas de neumáticos en curvas
    if (kind === 'concrete' || this.opts.quality >= 1) {
      const fenceTex = canvasTex(64, 64, (g) => { g.strokeStyle = 'rgba(200,210,220,0.7)'; g.lineWidth = 2; for (let i = -64; i < 128; i += 10) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke(); g.beginPath(); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); } }, [1, 1]);
      const fm = new THREE.MeshBasicMaterial({ map: fenceTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.1 });
      for (const side of [1, -1]) {
        const N = t.N, pos = [], uv = [], idx = [];
        for (let k = 0; k <= N; k++) {
          const i = k % N; const d = side * (wd + 0.3);
          const x = t.px[i] + t.nx[i] * d, z = t.pz[i] + t.nz[i] * d, y = t.py[i];
          const v = (k === N ? t.length : t.s[i]) / 3;
          pos.push(x, y + h, z, x, y + h + 2.4, z); uv.push(v, 0, v, 1);
          if (k > 0) { const b = (k - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
        this.group.add(new THREE.Mesh(g, fm));
      }
    }
  }

  buildTerrain() {
    const b = this.bounds, t = this.track;
    const size = b.r * 2 + 900;
    const seg = this.opts.quality >= 2 ? 180 : 120;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const theme = t.def.theme;
    const colors = new Float32Array(pos.count * 3);
    const c1 = new THREE.Color(this.theme.grass), c2 = new THREE.Color(this.theme.ground2);
    const r = rng(99);
    const noise = (x, z) => Math.sin(x * 0.011) * Math.cos(z * 0.013) + 0.5 * Math.sin(x * 0.027 + 1.3) * Math.sin(z * 0.021 + 0.7) + 0.25 * Math.sin(x * 0.061 + z * 0.05);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + b.cx, z = pos.getZ(i) + b.cz;
      const n = this.nearest(x, z);
      const ty = t.py[n.i];
      const edge = t.wallDist + 6;
      const f = Math.min(1, Math.max(0, (n.d - edge) / 90));
      const ff = f * f * (3 - 2 * f);
      let hill = noise(x, z) * (theme === 'forest' ? 14 : theme === 'desert' ? 6 : theme === 'city' ? 0 : 5) + (theme === 'forest' ? 8 : 0);
      if (theme === 'forest') hill += Math.min(60, Math.max(0, n.d - 200) * 0.25); // montañas alrededor
      if (theme === 'coast' && x < b.minx - 30) hill -= Math.min(14, (b.minx - 30 - x) * 0.15) + 4; // mar
      let y = ty - 0.12 + ff * hill;
      if (n.d < t.wallDist + 2) y = ty - 0.12;
      pos.setY(i, y);
      pos.setX(i, x); pos.setZ(i, z);
      const mix = Math.min(1, Math.max(0, 0.5 + noise(x * 2.3, z * 2.1) * 0.35 + (r() - 0.5) * 0.1));
      const c = c1.clone().lerp(c2, theme === 'coast' && x < b.minx - 20 ? 1 : mix * 0.6);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const tex = grassTex('#ffffff');
    const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.95 });
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
    this.group.add(m);
    this.terrainHeight = (x, z) => {
      const n = this.nearest(x, z); const ty = t.py[n.i];
      const f = Math.min(1, Math.max(0, (n.d - t.wallDist - 6) / 90)); const ff = f * f * (3 - 2 * f);
      let hill = noise(x, z) * (theme === 'forest' ? 14 : theme === 'desert' ? 6 : theme === 'city' ? 0 : 5) + (theme === 'forest' ? 8 : 0);
      if (theme === 'forest') hill += Math.min(60, Math.max(0, n.d - 200) * 0.25);
      if (theme === 'coast' && x < b.minx - 30) hill -= Math.min(14, (b.minx - 30 - x) * 0.15) + 4;
      return ty - 0.12 + ff * hill;
    };
    if (theme === 'coast') {
      const water = new THREE.Mesh(new THREE.PlaneGeometry(size * 3, size * 3), new THREE.MeshStandardMaterial({ color: 0x0f5c7a, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.4 }));
      water.rotation.x = -Math.PI / 2; water.position.set(b.cx, -3.2, b.cz); this.group.add(water);
      this.animated.push((time) => { water.position.y = -3.2 + Math.sin(time * 0.6) * 0.08; });
    }
  }

  placeAlong(sv, d) { return this.track.pointAt(sv, d); }

  buildStartArea() {
    const t = this.track, wd = t.wallDist;
    const p = t.pointAt(0, 0);
    // pórtico de salida con semáforo
    const gantry = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.8, roughness: 0.35 });
    const span = (t.halfWidth + 1.5) * 2;
    for (const s of [1, -1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 0.5), steel); post.position.set(s * span / 2, 3.75, 0); gantry.add(post); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 1.4, 0.7), steel); beam.position.y = 7.2; gantry.add(beam);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.7, 1.1), new THREE.MeshBasicMaterial({ map: canvasTex(512, 64, (g, w, h) => { g.fillStyle = '#0b0c10'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff2d55'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.fillText('APEX  •  START / FINISH', w / 2, 48); }) }));
    banner.position.set(0, 7.2, -0.36); banner.rotation.y = Math.PI; gantry.add(banner);
    this.startLights = [];
    for (let i = 0; i < 5; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 0.3), new THREE.MeshStandardMaterial({ color: 0x050505 }));
      box.position.set((i - 2) * 1.0, 5.8, -0.2); gantry.add(box);
      const lm = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff0000, emissiveIntensity: 0 });
      for (const yy of [0.25, -0.25]) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), lm); l.position.set((i - 2) * 1.0, 5.8 + yy, -0.36); l.rotation.y = Math.PI; gantry.add(l); }
      this.startLights.push(lm);
    }
    gantry.position.set(p.x, p.y, p.z); gantry.rotation.y = p.heading; this.group.add(gantry);

    // tribunas con público (instanciado)
    const q = this.opts.quality;
    const standMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xd0303a, roughness: 0.6 });
    const crowdN = q >= 2 ? 900 : q >= 1 ? 450 : 180;
    const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.8, 0.35), new THREE.MeshStandardMaterial({ roughness: 0.9 }), crowdN * 2);
    let ci = 0; const dummy = new THREE.Object3D(); const col = new THREE.Color(); const r = rng(21);
    for (const side of [1, -1]) {
      for (const sv of [-60, 20]) {
        const pp = t.pointAt(sv, side * (wd + 4.5));
        const stand = new THREE.Group();
        for (let row = 0; row < 6; row++) {
          const step = new THREE.Mesh(new THREE.BoxGeometry(40, 0.6, 1.2), standMat);
          step.position.set(0, row * 0.6 + 0.3, row * 1.2); stand.add(step);
        }
        const back = new THREE.Mesh(new THREE.BoxGeometry(40, 6, 0.4), standMat); back.position.set(0, 3, 7.4); stand.add(back);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(41, 0.3, 9), roofMat); roof.position.set(0, 6.6, 3.5); stand.add(roof);
        stand.position.set(pp.x, pp.y, pp.z);
        stand.rotation.y = pp.heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
        stand.updateMatrixWorld(true);
        this.group.add(stand);
        for (let k = 0; k < crowdN / 2 && ci < crowdN * 2; k++) {
          const row = Math.floor(r() * 6);
          dummy.position.set((r() - 0.5) * 38, row * 0.6 + 1.0, row * 1.2 + (r() - 0.5) * 0.3);
          dummy.rotation.set(0, Math.PI + (r() - 0.5) * 0.4, 0);
          dummy.updateMatrix();
          dummy.matrix.premultiply(stand.matrixWorld);
          crowd.setMatrixAt(ci, dummy.matrix);
          crowd.setColorAt(ci, col.setHSL(r(), 0.6, 0.35 + r() * 0.3));
          ci++;
        }
      }
    }
    crowd.count = ci; this.group.add(crowd);
    this.crowd = crowd;
  }

  setStartLights(n, green = false) {
    this.startLights?.forEach((m, i) => {
      if (green) { m.emissive.setHex(0x00ff40); m.emissiveIntensity = 3; }
      else { m.emissive.setHex(0xff0000); m.emissiveIntensity = i < n ? 4 : 0; }
    });
  }

  scatter(count, minD, maxD, fn) {
    const t = this.track, r = rng(count * 13 + 1); const out = [];
    let tries = 0;
    while (out.length < count && tries < count * 8) {
      tries++;
      const sv = r() * t.length, side = r() < 0.5 ? 1 : -1;
      const d = side * (t.wallDist + minD + r() * (maxD - minD));
      const p = t.pointAt(sv, d);
      const n = this.nearest(p.x, p.z);
      if (n.d < t.wallDist + minD - 1) continue;
      p.y = this.terrainHeight(p.x, p.z);
      out.push(p);
    }
    out.forEach((p, i) => fn(p, i, r));
    return out.length;
  }

  buildProps() {
    const q = this.opts.quality, theme = this.theme.props, t = this.track;
    const dens = [0.35, 0.6, 1, 1.4][q];
    const dummy = new THREE.Object3D();
    const inst = (geo, mat, n, shadow = false) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = shadow && q >= 2; m.receiveShadow = false; this.group.add(m); return m; };

    if (theme === 'pines' || theme === 'palms') {
      const n = Math.floor((theme === 'pines' ? 900 : 380) * dens);
      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, theme === 'palms' ? 7 : 3, 6); trunkGeo.translate(0, theme === 'palms' ? 3.5 : 1.5, 0);
      const trunk = inst(trunkGeo, new THREE.MeshStandardMaterial({ color: theme === 'palms' ? 0x8a6a45 : 0x4a3320, roughness: 1 }), n, true);
      let leafGeo;
      if (theme === 'pines') { leafGeo = new THREE.ConeGeometry(2.2, 7, 7); leafGeo.translate(0, 6, 0); }
      else {
        const parts = [];
        for (let k = 0; k < 7; k++) { const g = new THREE.BoxGeometry(0.6, 0.08, 3.4); g.translate(0, 0, 1.6); g.rotateX(0.35); g.rotateY(k / 7 * Math.PI * 2); g.translate(0, 7, 0); parts.push(g); }
        leafGeo = mergeGeos(parts);
      }
      const leaves = inst(leafGeo, new THREE.MeshStandardMaterial({ color: theme === 'pines' ? 0x1f4a26 : 0x3d8a3a, roughness: 0.9, flatShading: true }), n, true);
      const c = new THREE.Color();
      const placed = this.scatter(n, 4, theme === 'pines' ? 160 : 110, (p, i, r) => {
        const s = 0.7 + r() * 0.8;
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set((r() - 0.5) * 0.1, r() * 6.28, (r() - 0.5) * (theme === 'palms' ? 0.25 : 0.05)); dummy.scale.set(s, s * (0.8 + r() * 0.5), s);
        dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix); leaves.setMatrixAt(i, dummy.matrix);
        leaves.setColorAt(i, c.setHSL(theme === 'pines' ? 0.33 + r() * 0.05 : 0.3, 0.5, 0.22 + r() * 0.12));
      });
      trunk.count = leaves.count = placed;
    }
    if (theme === 'desert') {
      const n = Math.floor(260 * dens);
      const cg = new THREE.CylinderGeometry(0.35, 0.4, 4, 7); cg.translate(0, 2, 0);
      const arm = new THREE.CylinderGeometry(0.25, 0.25, 1.6, 6); arm.translate(0.8, 2.6, 0);
      const arm2 = new THREE.CylinderGeometry(0.25, 0.25, 1.2, 6); arm2.rotateZ(Math.PI / 2); arm2.translate(0.4, 1.9, 0);
      const cact = inst(mergeGeos([cg, arm, arm2]), new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.9, flatShading: true }), n, true);
      const placed = this.scatter(n, 6, 160, (p, i, r) => { const s = 0.6 + r() * 0.8; dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, r() * 6.28, 0); dummy.scale.setScalar(s); dummy.updateMatrix(); cact.setMatrixAt(i, dummy.matrix); });
      cact.count = placed;
      // mesetas lejanas
      const mesaMat = new THREE.MeshStandardMaterial({ color: 0xa8643a, roughness: 1, flatShading: true });
      for (let k = 0; k < 10; k++) {
        const a = k / 10 * Math.PI * 2, R = this.bounds.r + 380 + (k % 3) * 60;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(40 + k * 4, 70 + k * 5, 50 + (k % 4) * 20, 7), mesaMat);
        m.position.set(this.bounds.cx + Math.cos(a) * R, 10, this.bounds.cz + Math.sin(a) * R); this.group.add(m);
      }
    }
    if (theme === 'pines') {
      // picos nevados
      const mm = new THREE.MeshStandardMaterial({ color: 0x5c6b73, roughness: 1, flatShading: true });
      const sm = new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.8, flatShading: true });
      for (let k = 0; k < 12; k++) {
        const a = k / 12 * Math.PI * 2 + 0.2, R = this.bounds.r + 420 + (k % 3) * 80;
        const h = 140 + (k % 4) * 50;
        const m = new THREE.Mesh(new THREE.ConeGeometry(120 + (k % 3) * 30, h, 6), mm);
        m.position.set(this.bounds.cx + Math.cos(a) * R, h / 2 - 5, this.bounds.cz + Math.sin(a) * R); this.group.add(m);
        const cap = new THREE.Mesh(new THREE.ConeGeometry((120 + (k % 3) * 30) * 0.32, h * 0.32, 6), sm);
        cap.position.set(m.position.x, h - 5 - h * 0.16 + 0.5, m.position.z); this.group.add(cap);
      }
    }
    if (theme === 'city') {
      const n = Math.floor(260 * dens);
      const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
      const wt = windowsTex();
      const bm = new THREE.MeshStandardMaterial({ map: wt, emissiveMap: wt, emissive: 0xffffff, emissiveIntensity: this.opts.time === 'night' ? 1.1 : 0.15, roughness: 0.5, metalness: 0.3 });
      const bld = inst(bg, bm, n, true);
      const c = new THREE.Color();
      const placed = this.scatter(n, 8, 140, (p, i, r) => {
        const w = 12 + r() * 18, h = 15 + Math.pow(r(), 2) * 90;
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.heading, 0); dummy.scale.set(w, h, w * (0.7 + r() * 0.6));
        dummy.updateMatrix(); bld.setMatrixAt(i, dummy.matrix); bld.setColorAt(i, c.setHSL(0.6 + r() * 0.1, 0.1, 0.5 + r() * 0.4));
      });
      bld.count = placed;
      // carteles de neón
      const neonCols = [0xff2d87, 0x00e5ff, 0x9b5cff, 0xffd400, 0x39ff14];
      for (let k = 0; k < 26 * dens; k++) {
        const sv = (k / (26 * dens)) * t.length + 20, side = k % 2 ? 1 : -1;
        const p = t.pointAt(sv, side * (t.wallDist + 3));
        const nm = new THREE.Mesh(new THREE.BoxGeometry(6, 1.2, 0.2), new THREE.MeshBasicMaterial({ color: neonCols[k % 5] }));
        nm.position.set(p.x, p.y + 5 + (k % 3), p.z); nm.rotation.y = p.heading + Math.PI / 2; this.group.add(nm);
      }
    }
    if (theme === 'palms') {
      // yates / boyas en el mar
      for (let k = 0; k < 8; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(4, 1.5, 12), new THREE.MeshStandardMaterial({ color: 0xf4f4f4 }));
        b.position.set(this.bounds.minx - 120 - k * 40, -2.5, this.bounds.cz + (k - 4) * 70); b.rotation.y = k; this.group.add(b);
      }
    }
    // Farolas (todas las pistas de noche + ciudad) con charcos de luz falsos
    if (this.opts.time === 'night' || theme === 'city') {
      const n = Math.floor(t.length / 40);
      const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 9, 6); poleGeo.translate(0, 4.5, 0);
      const poles = inst(poleGeo, new THREE.MeshStandardMaterial({ color: 0x30343a, metalness: 0.7, roughness: 0.4 }), n);
      const headGeo = new THREE.BoxGeometry(0.5, 0.2, 1.6); headGeo.translate(0, 9, 0);
      const heads = inst(headGeo, new THREE.MeshBasicMaterial({ color: 0xfff1c9 }), n);
      const pools = this.opts.time === 'night' ? inst(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xffe2a8, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }), n) : null;
      for (let k = 0; k < n; k++) {
        const side = k % 2 ? 1 : -1;
        const p = t.pointAt(k * 40, side * (t.wallDist + 0.8));
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.heading, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
        poles.setMatrixAt(k, dummy.matrix); heads.setMatrixAt(k, dummy.matrix);
        if (pools) { const pp = t.pointAt(k * 40, side * (t.wallDist - 4)); dummy.position.set(pp.x, pp.y + 0.07, pp.z); dummy.updateMatrix(); pools.setMatrixAt(k, dummy.matrix); }
      }
      if (pools) pools.renderOrder = 1;
    }
    // Carteles de distancia antes de las curvas fuertes
    const bm = {};
    const signMat = (n) => bm[n] || (bm[n] = new THREE.MeshBasicMaterial({ map: canvasTex(64, 64, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#111'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.fillText(String(n), 32, 44); }) }));
    let lastSign = -999;
    for (let i = 0; i < t.N; i++) {
      const sv = t.s[i];
      if (Math.abs(t.lineCurv[i]) > 0.03 && sv - lastSign > 250) {
        lastSign = sv;
        const side = t.lineCurv[i] > 0 ? -1 : 1;
        for (const dist of [150, 100, 50]) {
          const p = t.pointAt(sv - dist - 30, side * (t.halfWidth + 2.5));
          const post = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), signMat(dist));
          post.position.set(p.x, p.y + 1.2, p.z); post.rotation.y = p.heading + Math.PI; this.group.add(post);
        }
      }
    }
    // Vallas publicitarias
    const adTex = ['APEX', 'TURBO', 'NITRO', 'VELOX', 'GRID'].map((txt, k) => canvasTex(256, 64, (g, w, h) => { g.fillStyle = ['#0b5cff', '#ff2d55', '#111', '#ffc400', '#00b3a7'][k]; g.fillRect(0, 0, w, h); g.fillStyle = k === 3 ? '#111' : '#fff'; g.font = 'italic bold 42px Arial'; g.textAlign = 'center'; g.fillText(txt, w / 2, 47); }));
    for (let k = 0; k < Math.floor(t.length / 160); k++) {
      const side = k % 2 ? 1 : -1;
      const p = t.pointAt(k * 160 + 60, side * (t.wallDist + 0.5));
      const ad = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshBasicMaterial({ map: adTex[k % 5], side: THREE.DoubleSide }));
      ad.position.set(p.x, p.y + 1.6, p.z); ad.rotation.y = p.heading + Math.PI / 2; this.group.add(ad);
    }
  }

  buildRain() {
    const n = this.opts.quality >= 2 ? 6000 : 2500;
    const pos = new Float32Array(n * 6);
    const r = rng(77);
    for (let i = 0; i < n; i++) { const x = (r() - 0.5) * 80, y = r() * 40, z = (r() - 0.5) * 80; pos.set([x, y, z, x + 0.05, y - 0.9, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0.45 }));
    rain.frustumCulled = false; this.group.add(rain); this.rain = rain;
  }

  update(time, dt, camPos) {
    for (const f of this.animated) f(time, dt);
    if (this.rain) {
      this.rain.position.set(camPos.x, camPos.y - 10, camPos.z);
      const p = this.rain.geometry.attributes.position; const arr = p.array;
      for (let i = 0; i < arr.length; i += 6) { arr[i + 1] -= dt * 28; arr[i + 4] -= dt * 28; if (arr[i + 4] < 0) { arr[i + 1] += 40; arr[i + 4] += 40; } }
      p.needsUpdate = true;
    }
    if (this.crowd && Math.floor(time * 6) % 2 === 0) {
      // ligero "salto" del público (barato: solo posición del grupo)
      this.crowd.position.y = Math.abs(Math.sin(time * 7)) * 0.05;
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.map && m.map.dispose(); m.dispose(); }); }
    });
    this.disposables.forEach(d => d.dispose && d.dispose());
    this.scene.environment = null; this.scene.fog = null;
  }
}

let _glow;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32); grd.addColorStop(0, 'rgba(255,255,255,0.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64); return (_glow = new THREE.CanvasTexture(c));
}

export function mergeGeos(geos) {
  // fusión simple de geometrías no indexadas/indexadas (posición+normal)
  let total = 0; const parts = geos.map(g => g.index ? g.toNonIndexed() : g);
  parts.forEach(g => total += g.attributes.position.count);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) { g.computeVertexNormals(); pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
