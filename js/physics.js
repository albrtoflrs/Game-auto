// ============================================================================
// Motor de físicas del vehículo (modelo bicicleta dinámico con neumáticos
// tipo Pacejka, transferencia de peso, aerodinámica, caja de cambios, ayudas
// a la conducción, superficies y colisiones de cuerpo rígido).
// Integración en el plano XZ del mundo con paso fijo.
// ============================================================================

const G = 9.81;
const RHO = 1.2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Curva de par normalizada (rpm/redline -> fracción de par máximo)
function torqueCurve(x) {
  if (x < 0.2) return 0.55 + x * 1.5;
  if (x < 0.65) return 0.85 + (x - 0.2) * 0.33;
  if (x < 0.9) return 1.0 - (x - 0.65) * 0.3;
  return Math.max(0.0, 0.925 - (x - 0.9) * 2.5);
}

// Fórmula mágica simplificada
function pacejka(alpha, D) {
  const B = 11.5, C = 1.45, E = -0.2;
  const Ba = B * alpha;
  return D * Math.sin(C * Math.atan(Ba - E * (Ba - Math.atan(Ba))));
}

export const SURFACE = { ASPHALT: 0, KERB: 1, GRASS: 2, SAND: 3 };

export class Vehicle {
  constructor(spec, tune = {}) {
    this.spec = spec;
    this.applyTune(tune);
    this.x = 0; this.z = 0; this.y = 0;
    this.h = 0;           // heading (rad), forward = (sin h, cos h)
    this.vx = 0; this.vz = 0;
    this.w = 0;           // yaw rate
    this.u = 0; this.v = 0; // velocidades locales (long., lateral izq.)
    this.steer = 0;       // ángulo actual de ruedas (rad)
    this.gear = 1; this.rpm = spec.idle || 0; this.shiftTimer = 0; this.clutch = 1;
    this.ax = 0; this.ay = 0; // aceleraciones locales (para inercia visual)
    this.throttle = 0; this.brake = 0; this.handbrake = 0;
    this.slipF = 0; this.slipR = 0; this.wheelspin = 0; this.lockup = 0;
    this.surfaceL = 0; this.surfaceR = 0; this.onKerb = 0; this.offTrack = 0;
    this.damage = 0;      // 0..100
    this.steerPull = 0;   // desviación por daño
    this.draft = 0;       // 0..1 rebufo
    this.wheelRot = 0;
    this.gripMul = 1;     // clima
    this.powerMul = 1; this.brakeMul = 1; this.noCollide = false; // panel de trucos
    this.assists = { abs: true, tcs: true, esc: true, autoGear: true, steerAssist: true };
    this.ghost = 0;       // tiempo sin colisiones (respawn)
    this.lastImpact = 0;
    this.manualShift = 0;
    this.pitch = 0; this.roll = 0; this.pitchV = 0; this.rollV = 0; // suspensión visual
    this.frozen = false;
  }

  applyTune(t) {
    const s = this.spec;
    const df = (t.downforce ?? 50) / 50;      // 0..2
    const gr = (t.gearing ?? 50) / 50;         // 0..2  (>1 aceleración, <1 punta)
    this.ClA = s.ClA * (0.55 + 0.45 * df);
    this.CdA = s.CdA * (0.9 + 0.1 * df);
    this.brakeBias = (t.brakeBias ?? 58) / 100;
    this.finalDrive = s.finalDrive * (0.9 + 0.1 * gr);
    this.steerMul = 0.8 + 0.4 * ((t.steering ?? 50) / 100);
    this.diffLock = (t.diff ?? 50) / 100;
    this.L = s.a + s.b;
    this.Iz = s.mass * s.a * s.b * 1.05;
  }

  get forwardX() { return Math.sin(this.h); }
  get forwardZ() { return Math.cos(this.h); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get kmh() { return Math.abs(this.u) * 3.6; }

  place(x, z, h, y = 0) {
    this.x = x; this.z = z; this.h = h; this.y = y;
    this.vx = this.vz = this.w = this.u = this.v = 0;
    this.steer = 0; this.gear = 1; this.rpm = this.spec.idle; this.shiftTimer = 0;
    this.pitch = this.roll = this.pitchV = this.rollV = 0;
  }

  engineForce(throttle) {
    const s = this.spec;
    const ratio = s.gears[this.gear - 1] * this.finalDrive;
    const wheelRps = Math.abs(this.u) / s.wheelR;
    let rpm = wheelRps * ratio * 60 / (2 * Math.PI);
    // embrague patinando a baja velocidad
    const launchRpm = s.ev ? 0 : s.idle + (s.redline * 0.42 - s.idle) * throttle;
    if (!s.ev && rpm < launchRpm && this.gear === 1) rpm = rpm + (launchRpm - rpm) * 0.85;
    if (!s.ev && rpm < s.idle) rpm = s.idle;
    this.rpmTarget = rpm;
    if (this.shiftTimer > 0) return 0;
    if (rpm >= s.redline) return 0; // limitador
    let torque;
    if (s.ev) {
      const wRad = rpm * 2 * Math.PI / 60;
      torque = Math.min(s.torque, s.power / Math.max(wRad, 1));
    } else {
      torque = s.torque * torqueCurve(rpm / s.redline);
      // limitar a potencia máxima
      const wRad = rpm * 2 * Math.PI / 60;
      torque = Math.min(torque, s.power / Math.max(wRad, 1) * 1.05);
    }
    const dmg = 1 - this.damage * 0.0035;
    return this.powerMul * torque * ratio * 0.9 / s.wheelR * throttle * dmg;
  }

  autoShift(dt) {
    const s = this.spec;
    if (this.shiftTimer > 0) { this.shiftTimer -= dt; return; }
    if (s.gears.length === 1) return;
    const r = this.rpmTarget || this.rpm;
    if (this.assists.autoGear) {
      if (r > s.redline * 0.95 && this.gear < s.gears.length && this.u > 2) { this.gear++; this.shiftTimer = 0.11; this.onShift && this.onShift(1); }
      else if (this.gear > 1) {
        const lower = s.gears[this.gear - 2] * this.finalDrive * Math.abs(this.u) / s.wheelR * 60 / (2 * Math.PI);
        const thr = this.throttle > 0.5 ? 0.72 : 0.58;
        if (lower < s.redline * thr) { this.gear--; this.shiftTimer = 0.07; this.onShift && this.onShift(-1); }
      }
    } else if (this.manualShift) {
      const ng = clamp(this.gear + this.manualShift, 1, s.gears.length);
      if (ng !== this.gear) { this.gear = ng; this.shiftTimer = 0.09; this.onShift && this.onShift(this.manualShift); }
      this.manualShift = 0;
    }
  }

  // input: {steer:-1..1 (positivo = izquierda), throttle 0..1, brake 0..1, handbrake 0..1}
  step(dt, input, surf) {
    if (this.frozen) { this.vx = this.vz = this.w = 0; this.u = this.v = 0; this.rpm += ((this.spec.idle + input.throttle * this.spec.redline * 0.8) - this.rpm) * Math.min(1, dt * 8); return; }
    const s = this.spec;
    const m = s.mass;
    if (this.ghost > 0) this.ghost -= dt;

    const sh = Math.sin(this.h), ch = Math.cos(this.h);
    // forward F=(sh,ch) ; left Lf=(ch,-sh)
    let u = this.vx * sh + this.vz * ch;
    let v = this.vx * ch - this.vz * sh;
    const speed = Math.abs(u);

    // ---- Dirección (sensible a la velocidad) ----
    let maxSteer = s.maxSteer * this.steerMul / (1 + speed * speed / 900);
    let target = clamp(input.steer, -1, 1) * maxSteer;
    if (this.assists.steerAssist && speed > 4) {
      // contravolanteo asistido según ángulo de deriva
      const beta = Math.atan2(v, speed);
      target += clamp(beta * 0.55, -0.25, 0.25) * (1 - Math.abs(input.steer) * 0.5);
    }
    target += this.steerPull;
    const steerRate = 3.2 + 2.2 / (1 + speed / 20);
    this.steer += clamp(target - this.steer, -steerRate * dt, steerRate * dt);
    const delta = this.steer;

    // ---- Superficie ----
    const surfGrip = (k) => k === SURFACE.GRASS ? 0.58 : k === SURFACE.SAND ? 0.45 : k === SURFACE.KERB ? 0.95 : 1;
    const gripL = surfGrip(surf.left), gripR = surfGrip(surf.right);
    const grip = (gripL + gripR) * 0.5 * this.gripMul;
    const rollRes = (surf.left >= 2 || surf.right >= 2) ? 0.08 + 0.12 * (surf.left === 3 || surf.right === 3 ? 1 : 0) : 0.014;

    // ---- Cargas verticales ----
    const df = 0.5 * RHO * this.ClA * u * u;
    const Wst = m * G / Math.sqrt(1 + (surf.slope || 0) ** 2);
    const transfer = m * this.ax * s.cgH / this.L;
    let Fzf = Wst * (s.b / this.L) + df * s.aeroBal - transfer;
    let Fzr = Wst * (s.a / this.L) + df * (1 - s.aeroBal) + transfer;
    Fzf = Math.max(Fzf, m * G * 0.12); Fzr = Math.max(Fzr, m * G * 0.12);
    const mu = s.mu * grip;
    const Df = mu * Fzf, Dr = mu * Fzr;

    // ---- Ángulos de deriva ----
    const uDen = Math.max(speed, 3);
    const alphaF = Math.atan2(v + s.a * this.w, uDen) - delta * Math.sign(u || 1);
    const alphaR = Math.atan2(v - s.b * this.w, uDen);
    let FyF = -pacejka(alphaF, Df);
    let FyR = -pacejka(alphaR, Dr);

    // ---- Fuerzas longitudinales ----
    let throttle = input.throttle, brake = input.brake;
    let reversing = false;
    // marcha atrás: freno sostenido casi detenido
    if (brake > 0.3 && throttle < 0.1 && u < 0.8) { reversing = true; }
    this.throttle = throttle; this.brake = brake; this.handbrake = input.handbrake;

    let drive = 0;
    if (reversing) {
      drive = u > -9 ? -brake * m * 3.2 : 0;
      brake = 0;
      this.gear = 1;
    } else {
      drive = this.engineForce(throttle);
    }
    // Rebufo: menos resistencia
    const drag = 0.5 * RHO * this.CdA * (1 - this.draft * 0.35) * u * Math.abs(u);
    const rolling = rollRes * m * G * Math.sign(u) * Math.min(1, speed);
    const slopeF = -m * G * (surf.slope || 0) / Math.sqrt(1 + (surf.slope || 0) ** 2);

    // tracción y frenos por eje
    let FxF = 0, FxR = 0;
    const awd = s.drive === 'AWD';
    let driveF = awd ? drive * 0.4 : 0, driveR = awd ? drive * 0.6 : drive;
    // Control de tracción
    this.wheelspin = 0;
    const availR = Math.sqrt(Math.max(0, Dr * Dr - FyR * FyR * 0.6));
    const availF = Math.sqrt(Math.max(0, Df * Df - FyF * FyF * 0.6));
    if (Math.abs(driveR) > availR) {
      const excess = Math.abs(driveR) / availR - 1;
      if (this.assists.tcs) { driveR = Math.sign(driveR) * availR * 1.02; driveF = awd ? Math.sign(driveF) * Math.min(Math.abs(driveF), availF) : 0; }
      else { this.wheelspin = Math.min(1, excess); driveR = Math.sign(driveR) * availR * 0.92; }
    }
    if (awd && Math.abs(driveF) > availF) driveF = Math.sign(driveF) * availF;

    let brakeF = 0, brakeR = 0;
    const sgn = Math.sign(u) || 0;
    if (brake > 0 && speed > 0.3) {
      const Fb = s.brake * 2 * brake * this.brakeMul;
      brakeF = Fb * this.brakeBias; brakeR = Fb * (1 - this.brakeBias);
    }
    if (input.handbrake > 0 && speed > 0.3) brakeR += m * G * 0.9 * input.handbrake;
    this.lockup = 0;
    if (brakeF > availF) { if (this.assists.abs) brakeF = availF * 0.98; else { this.lockup = Math.min(1, brakeF / availF - 1 + 0.3); brakeF = availF * 0.85; FyF *= 0.35; } }
    if (brakeR > availR) { if (this.assists.abs && input.handbrake <= 0) brakeR = availR * 0.98; else { this.lockup = Math.max(this.lockup, 0.6); brakeR = availR * 0.8; FyR *= input.handbrake > 0 ? 0.42 : 0.45; } }
    FxF = driveF - brakeF * sgn;
    FxR = driveR - brakeR * sgn;
    if (this.wheelspin > 0) FyR *= 1 - 0.55 * this.wheelspin;

    // diferencial: algo de momento estabilizador
    // ---- Círculo de fricción final ----
    const limitAxle = (Fx, Fy, D) => {
      const t = Math.hypot(Fx, Fy);
      if (t > D && t > 0) { const k = D / t; return [Fx * k, Fy * k]; }
      return [Fx, Fy];
    };
    [FxF, FyF] = limitAxle(FxF, FyF, Df * 1.02);
    [FxR, FyR] = limitAxle(FxR, FyR, Dr * 1.02);

    const cd = Math.cos(delta), sd = Math.sin(delta);
    let Flong = FxR + FxF * cd - FyF * sd - drag - rolling + slopeF;
    let Flat = FyR + FyF * cd + FxF * sd;
    let torque = s.a * (FyF * cd + FxF * sd) - s.b * FyR;

    // ESC: limita la guiñada excesiva
    if (this.assists.esc && speed > 6) {
      const wTarget = u * Math.tan(delta) / this.L;
      const wMax = mu * G / Math.max(speed, 1) * 1.15;
      const wDes = clamp(wTarget, -wMax, wMax);
      const err = this.w - wDes;
      const beta = Math.atan2(v, speed);
      if (Math.abs(beta) > 0.12 || Math.abs(err) > 0.25) {
        torque -= err * this.Iz * 2.2;
        if (Math.abs(beta) > 0.2) Flong -= Math.max(0, drive) * 0.5;
      }
    }

    // Integración en el mundo
    const axW = (Flong * sh + Flat * ch) / m;
    const azW = (Flong * ch - Flat * sh) / m;
    // braking no debe invertir el sentido
    const prevU = u;
    this.vx += axW * dt; this.vz += azW * dt;
    this.w += torque / this.Iz * dt;

    // Velocidades bajas: modelo cinemático (estable)
    u = this.vx * sh + this.vz * ch; v = this.vx * ch - this.vz * sh;
    if ((brake > 0 || input.handbrake > 0) && !reversing && prevU * u < 0) u = 0;
    if (!reversing && throttle < 0.05 && Math.abs(u) < 0.25 && brake > 0) u = 0;
    const lowBlend = clamp(1 - (Math.abs(u) - 1.5) / 3, 0, 1);
    if (lowBlend > 0) {
      const wKin = u * Math.tan(delta) / this.L;
      this.w += (wKin - this.w) * Math.min(1, lowBlend * 12 * dt);
      v *= 1 - Math.min(1, lowBlend * 10 * dt);
    }
    // amortiguación de guiñada (neumáticos) — evita oscilaciones numéricas
    this.w *= 1 - Math.min(0.5, 0.6 * dt);
    this.vx = u * sh + v * ch; this.vz = u * ch - v * sh;

    this.ax += ((Flong / m) - this.ax) * Math.min(1, dt * 8);
    this.ay += ((Flat / m) - this.ay) * Math.min(1, dt * 8);

    this.x += this.vx * dt; this.z += this.vz * dt;
    this.h += this.w * dt;
    this.u = u; this.v = v;

    this.slipF = Math.abs(alphaF); this.slipR = Math.abs(alphaR);
    this.wheelRot += u / s.wheelR * dt;

    // RPM suavizadas y cambios
    this.autoShift(dt);
    let rt = reversing ? s.idle + Math.abs(u) * 120 : (this.rpmTarget || s.idle);
    if (this.wheelspin > 0) rt = Math.min(s.redline, rt + this.wheelspin * s.redline * 0.3);
    if (this.shiftTimer > 0) rt *= 0.92;
    if (!s.ev && throttle > 0.1 && speed < 0.5) rt = Math.max(rt, s.idle + throttle * (s.redline - s.idle) * 0.55);
    this.rpm += (rt - this.rpm) * Math.min(1, dt * 14);

    // Suspensión visual (resorte-amortiguador)
    const tp = clamp(-this.ax * 0.0085, -0.06, 0.06), tr = clamp(this.ay * 0.011, -0.08, 0.08);
    this.pitchV += ((tp - this.pitch) * 160 - this.pitchV * 16) * dt; this.pitch += this.pitchV * dt;
    this.rollV += ((tr - this.roll) * 130 - this.rollV * 14) * dt; this.roll += this.rollV * dt;
  }

  addImpulse(jx, jz, rx, rz) {
    const m = this.spec.mass;
    this.vx += jx / m; this.vz += jz / m;
    this.w += (rz * jx - rx * jz) / this.Iz;
  }

  // Corners en coordenadas del mundo (relativas al CG)
  corners(out) {
    const hl = this.spec.len * 0.5, hw = this.spec.wid * 0.5;
    const sh = Math.sin(this.h), ch = Math.cos(this.h);
    const pts = [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]];
    for (let i = 0; i < 4; i++) {
      const [f, l] = pts[i];
      out[i * 2] = f * sh + l * ch;
      out[i * 2 + 1] = f * ch - l * sh;
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Colisión con muros: devuelve la velocidad normal de impacto (0 si no hay)
// ---------------------------------------------------------------------------
const _c = new Float32Array(8);
export function collideWalls(car, proj, wallDist) {
  car.corners(_c);
  let maxPen = 0, cx = 0, cz = 0, side = 0;
  for (let i = 0; i < 4; i++) {
    const ox = _c[i * 2], oz = _c[i * 2 + 1];
    const d = proj.d + ox * proj.nx + oz * proj.nz;
    if (d > wallDist && d - wallDist > maxPen) { maxPen = d - wallDist; cx = ox; cz = oz; side = 1; }
    if (d < -wallDist && -wallDist - d > maxPen) { maxPen = -wallDist - d; cx = ox; cz = oz; side = -1; }
  }
  if (!side) return 0;
  // normal del muro apuntando hacia el interior de la pista
  const nx = -proj.nx * side, nz = -proj.nz * side;
  car.x += nx * maxPen; car.z += nz * maxPen;
  const vpx = car.vx + car.w * cz, vpz = car.vz - car.w * cx;
  const vn = vpx * nx + vpz * nz;
  if (vn >= 0) return 0;
  const m = car.spec.mass, I = car.Iz;
  const rn = cz * nx - cx * nz;
  const e = 0.28;
  const j = -(1 + e) * vn / (1 / m + rn * rn / I);
  car.addImpulse(nx * j, nz * j, cx, cz);
  // fricción contra el muro
  const tx = -nz, tz = nx;
  const vt = vpx * tx + vpz * tz;
  const rt = cz * tx - cx * tz;
  let jt = -vt / (1 / m + rt * rt / I);
  const maxF = j * 0.35;
  jt = clamp(jt, -maxF, maxF);
  car.addImpulse(tx * jt, tz * jt, cx, cz);
  car.lastWallTangent = Math.abs(vt);
  return -vn;
}

// ---------------------------------------------------------------------------
// Colisión auto-auto (cada auto = 3 círculos a lo largo). Devuelve info o null
// ---------------------------------------------------------------------------
function circles(car, out) {
  const hl = car.spec.len * 0.5 - car.spec.wid * 0.45;
  const sh = Math.sin(car.h), ch = Math.cos(car.h);
  out[0] = car.x + sh * hl; out[1] = car.z + ch * hl;
  out[2] = car.x; out[3] = car.z;
  out[4] = car.x - sh * hl; out[5] = car.z - ch * hl;
  return out;
}
const _ca = new Float32Array(6), _cb = new Float32Array(6);
export function collideCars(A, B, onlyA = false) {
  const dx0 = B.x - A.x, dz0 = B.z - A.z;
  if (dx0 * dx0 + dz0 * dz0 > 49) return null;
  if (A.ghost > 0 || B.ghost > 0 || A.noCollide || B.noCollide) return null;
  circles(A, _ca); circles(B, _cb);
  const ra = A.spec.wid * 0.5, rb = B.spec.wid * 0.5;
  let best = 0, bnx = 0, bnz = 0, px = 0, pz = 0;
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    const dx = _cb[k * 2] - _ca[i * 2], dz = _cb[k * 2 + 1] - _ca[i * 2 + 1];
    const d = Math.hypot(dx, dz);
    const pen = ra + rb - d;
    if (pen > best && d > 1e-4) {
      best = pen; bnx = dx / d; bnz = dz / d;
      px = _ca[i * 2] + bnx * ra; pz = _ca[i * 2 + 1] + bnz * ra;
    }
  }
  if (best <= 0) return null;
  const mA = A.spec.mass, mB = B.spec.mass;
  // separación posicional
  if (onlyA) { A.x -= bnx * best; A.z -= bnz * best; }
  else {
    const tA = mB / (mA + mB);
    A.x -= bnx * best * tA; A.z -= bnz * best * tA;
    B.x += bnx * best * (1 - tA); B.z += bnz * best * (1 - tA);
  }
  const rax = px - A.x, raz = pz - A.z, rbx = px - B.x, rbz = pz - B.z;
  const vax = A.vx + A.w * raz, vaz = A.vz - A.w * rax;
  const vbx = B.vx + B.w * rbz, vbz = B.vz - B.w * rbx;
  const rvx = vbx - vax, rvz = vbz - vaz;
  const vn = rvx * bnx + rvz * bnz;
  if (vn > 0) return { impact: 0, x: px, z: pz };
  const rnA = raz * bnx - rax * bnz, rnB = rbz * bnx - rbx * bnz;
  const invB = onlyA ? 1 / mB : 1 / mB;
  const e = 0.25;
  const j = -(1 + e) * vn / (1 / mA + invB + rnA * rnA / A.Iz + rnB * rnB / B.Iz);
  A.addImpulse(-bnx * j, -bnz * j, rax, raz);
  if (!onlyA) B.addImpulse(bnx * j, bnz * j, rbx, rbz);
  // fricción tangencial
  const tx = -bnz, tz = bnx;
  const vt = rvx * tx + rvz * tz;
  let jt = -vt / (1 / mA + invB) * 0.3;
  jt = clamp(jt, -j * 0.3, j * 0.3);
  A.addImpulse(-tx * jt, -tz * jt, rax, raz);
  if (!onlyA) B.addImpulse(tx * jt, tz * jt, rbx, rbz);
  return { impact: -vn, x: px, z: pz };
}
