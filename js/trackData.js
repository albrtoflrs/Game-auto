// ============================================================================
// Datos geométricos de la pista: muestreo, proyección, línea de carrera ideal
// y perfil de velocidad para los bots. Sin dependencias de render.
// ============================================================================
import * as THREE from 'three';

const G = 9.81;

export class TrackData {
  constructor(def) {
    this.def = def;
    this.halfWidth = def.halfWidth;
    this.runoff = def.runoff;
    this.wallDist = def.halfWidth + def.runoff;

    const ctrl = def.points.map(([x, z, y = 0]) => new THREE.Vector3(x * def.scale, y, z * def.scale));
    this.curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
    const approxLen = this.curve.getLength();
    const N = Math.max(200, Math.round(approxLen / 2));
    this.N = N;

    // Muestreo uniforme por longitud de arco
    const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);
    const pts = this.curve.getSpacedPoints(N);
    for (let i = 0; i < N; i++) { px[i] = pts[i].x; py[i] = pts[i].y; pz[i] = pts[i].z; }
    // suavizado de la altura para evitar saltos bruscos
    for (let it = 0; it < 6; it++) {
      const tmp = Float32Array.from(py);
      for (let i = 0; i < N; i++) py[i] = (tmp[(i - 1 + N) % N] + 2 * tmp[i] + tmp[(i + 1) % N]) / 4;
    }
    this.px = px; this.py = py; this.pz = pz;

    const tx = new Float32Array(N), tz = new Float32Array(N), s = new Float32Array(N);
    const curv = new Float32Array(N), slope = new Float32Array(N);
    let acc = 0;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, k = (i - 1 + N) % N;
      let dx = px[j] - px[k], dz = pz[j] - pz[k];
      const l = Math.hypot(dx, dz) || 1;
      tx[i] = dx / l; tz[i] = dz / l;
      s[i] = acc;
      acc += Math.hypot(px[j] - px[i], pz[j] - pz[i]);
      slope[i] = (py[j] - py[k]) / (l || 1);
    }
    this.length = acc;
    this.tx = tx; this.tz = tz; this.s = s; this.slope = slope;
    // normal izquierda = (tz, -tx)
    this.nx = new Float32Array(N); this.nz = new Float32Array(N);
    for (let i = 0; i < N; i++) { this.nx[i] = tz[i]; this.nz[i] = -tx[i]; }
    // curvatura con signo (positiva = gira a la izquierda)
    for (let i = 0; i < N; i++) {
      const a = (i - 3 + N) % N, b = (i + 3) % N;
      const ha = Math.atan2(tx[a], tz[a]), hb = Math.atan2(tx[b], tz[b]);
      let dh = hb - ha; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      curv[i] = dh / (6 * this.length / N);
    }
    this.curv = curv;

    // Pianos: en el interior de curvas cerradas (y un poco en el exterior a la salida)
    this.kerbL = new Uint8Array(N); this.kerbR = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (let k = -4; k <= 4; k++) m = Math.max(m, Math.abs(curv[(i + k + N) % N]));
      const c = curv[i];
      if (m > 0.011) {
        if (c > 0) { this.kerbL[i] = 1; if (m > 0.02) this.kerbR[i] = 1; }
        else { this.kerbR[i] = 1; if (m > 0.02) this.kerbL[i] = 1; }
      }
    }
    this.buildRacingLine();
    this._profiles = {};
  }

  idx(i) { const N = this.N; return ((i % N) + N) % N; }

  // Proyecta una posición del mundo sobre la pista. hint = índice previo (o -1)
  project(x, z, hint, out) {
    const N = this.N, px = this.px, pz = this.pz;
    let best = -1, bestD = Infinity;
    if (hint >= 0) {
      for (let k = -30; k <= 30; k++) {
        const i = (hint + k + N) % N;
        const dx = x - px[i], dz = z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (bestD > 900) hint = -1; // lejos: búsqueda completa
    }
    if (hint < 0) {
      bestD = Infinity;
      for (let i = 0; i < N; i++) {
        const dx = x - px[i], dz = z - pz[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    // refinamiento sobre el segmento
    const i = best;
    let dx = x - px[i], dz = z - pz[i];
    let along = dx * this.tx[i] + dz * this.tz[i];
    let j = along >= 0 ? i : (i - 1 + N) % N;
    const j2 = (j + 1) % N;
    const segx = px[j2] - px[j], segz = pz[j2] - pz[j];
    const segL2 = segx * segx + segz * segz || 1;
    let t = ((x - px[j]) * segx + (z - pz[j]) * segz) / segL2;
    t = Math.max(0, Math.min(1, t));
    const segL = Math.sqrt(segL2);
    let sv = this.s[j] + t * segL;
    if (sv >= this.length) sv -= this.length;
    const cx = px[j] + segx * t, cz = pz[j] + segz * t;
    const nx = this.nx[j] * (1 - t) + this.nx[j2] * t, nz = this.nz[j] * (1 - t) + this.nz[j2] * t;
    const nl = Math.hypot(nx, nz) || 1;
    const d = ((x - cx) * nx + (z - cz) * nz) / nl;
    out = out || {};
    out.i = i; out.seg = j; out.t = t; out.s = sv; out.d = d;
    out.y = this.py[j] * (1 - t) + this.py[j2] * t;
    out.slope = this.slope[j] * (1 - t) + this.slope[j2] * t;
    out.tx = this.tx[j] * (1 - t) + this.tx[j2] * t; out.tz = this.tz[j] * (1 - t) + this.tz[j2] * t;
    out.nx = nx / nl; out.nz = nz / nl;
    return out;
  }

  // Punto en distancia s con desplazamiento lateral d
  pointAt(sv, d, out) {
    const N = this.N, L = this.length;
    sv = ((sv % L) + L) % L;
    let i = Math.floor(sv / L * N);
    i = Math.min(N - 1, Math.max(0, i));
    while (i > 0 && this.s[i] > sv) i--;
    while (i < N - 1 && this.s[i + 1] <= sv) i++;
    const j = (i + 1) % N;
    const segL = (j === 0 ? L : this.s[j]) - this.s[i];
    const t = segL > 0 ? (sv - this.s[i]) / segL : 0;
    const nx = this.nx[i] * (1 - t) + this.nx[j] * t, nz = this.nz[i] * (1 - t) + this.nz[j] * t;
    out = out || {};
    out.x = this.px[i] * (1 - t) + this.px[j] * t + nx * d;
    out.z = this.pz[i] * (1 - t) + this.pz[j] * t + nz * d;
    out.y = this.py[i] * (1 - t) + this.py[j] * t;
    out.heading = Math.atan2(this.tx[i] * (1 - t) + this.tx[j] * t, this.tz[i] * (1 - t) + this.tz[j] * t);
    out.i = i;
    return out;
  }

  // Línea de carrera por minimización de curvatura (iterativa, con límites de pista)
  buildRacingLine() {
    const N = this.N;
    const lim = this.halfWidth - 1.6;
    const off = new Float32Array(N);
    const X = new Float32Array(N), Z = new Float32Array(N);
    const upd = () => { for (let i = 0; i < N; i++) { X[i] = this.px[i] + this.nx[i] * off[i]; Z[i] = this.pz[i] + this.nz[i] * off[i]; } };
    upd();
    for (let it = 0; it < 700; it++) {
      const k = it < 300 ? 12 : it < 550 ? 6 : 2;
      for (let i = 0; i < N; i++) {
        const a = (i - k + N) % N, c = (i + k) % N;
        const txp = (X[a] + X[c]) * 0.5, tzp = (Z[a] + Z[c]) * 0.5;
        let o = (txp - this.px[i]) * this.nx[i] + (tzp - this.pz[i]) * this.nz[i];
        o = off[i] + (o - off[i]) * 0.5;
        off[i] = Math.max(-lim, Math.min(lim, o));
        X[i] = this.px[i] + this.nx[i] * off[i]; Z[i] = this.pz[i] + this.nz[i] * off[i];
      }
    }
    // suavizado final del offset
    for (let it = 0; it < 8; it++) {
      const tmp = Float32Array.from(off);
      for (let i = 0; i < N; i++) off[i] = (tmp[(i - 1 + N) % N] + 2 * tmp[i] + tmp[(i + 1) % N]) / 4;
    }
    upd();
    this.lineOff = off;
    // curvatura de la línea (radio de circunferencia por 3 puntos)
    const lc = new Float32Array(N);
    const k = 4;
    for (let i = 0; i < N; i++) {
      const a = (i - k + N) % N, c = (i + k) % N;
      const ax = X[a], az = Z[a], bx = X[i], bz = Z[i], cx = X[c], cz = Z[c];
      const ab = Math.hypot(bx - ax, bz - az), bc = Math.hypot(cx - bx, cz - bz), ca = Math.hypot(ax - cx, az - cz);
      const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      lc[i] = ab * bc * ca > 1e-6 ? (2 * cross) / (ab * bc * ca) : 0;
    }
    // suavizar curvatura
    for (let it = 0; it < 3; it++) {
      const tmp = Float32Array.from(lc);
      for (let i = 0; i < N; i++) lc[i] = (tmp[(i - 1 + N) % N] + tmp[i] + tmp[(i + 1) % N]) / 3;
    }
    this.lineCurv = lc;
    this.lineX = X; this.lineZ = Z;
  }

  // Perfil de velocidad ideal para un auto (cacheado por id)
  speedProfile(spec) {
    if (this._profiles[spec.id]) return this._profiles[spec.id];
    const N = this.N, ds = this.length / N;
    const m = spec.mass, mu = spec.mu * 0.94;
    const kdf = 0.5 * 1.2 * spec.ClA;
    const v = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const kap = Math.abs(this.lineCurv[i]) + 1e-5;
      const den = kap - mu * kdf / m;
      v[i] = den <= 0 ? 110 : Math.min(110, Math.sqrt(mu * G / den));
    }
    const accelAt = (u) => {
      const drag = 0.5 * 1.2 * spec.CdA * u * u;
      const F = Math.min(spec.power / Math.max(u, 5), m * G * mu * (spec.drive === 'AWD' ? 0.95 : 0.6));
      return Math.max(0, (F - drag) / m);
    };
    const brakeAt = (u) => Math.min(spec.brake * 2 / m, mu * (G + kdf * u * u / m)) * 0.86 + 0.5 * 1.2 * spec.CdA * u * u / m;
    // pasadas adelante/atrás dos veces por la circularidad
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < N; i++) {
        const p = (i - 1 + N) % N;
        const lim = Math.sqrt(v[p] * v[p] + 2 * accelAt(v[p]) * ds);
        if (v[i] > lim) v[i] = lim;
      }
      for (let i = N - 1; i >= 0; i--) {
        const nx = (i + 1) % N;
        const lim = Math.sqrt(v[nx] * v[nx] + 2 * brakeAt(v[nx]) * ds);
        if (v[i] > lim) v[i] = lim;
      }
    }
    this._profiles[spec.id] = v;
    return v;
  }
}
