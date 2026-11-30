// ============================================================================
// Controles unificados: teclado, mando (Gamepad API), táctil multitáctil
// (botones / volante virtual / inclinación) y vibración háptica.
// ============================================================================
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Input {
  constructor() {
    this.keys = new Set();
    this.state = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
    this.touch = { left: 0, right: 0, gas: 0, brake: 0, hand: 0, wheel: 0, wheelActive: false };
    this.tilt = { raw: 0, offset: 0, active: false, granted: false };
    this.actions = {};       // callbacks: camera, pause, respawn, shiftUp, shiftDown, lookBack
    this.lookBack = false;
    this.settings = { mobileMode: 'buttons', sensitivity: 1, autoAccel: false, haptics: true };
    this.kbSteer = 0;
    this.lastDevice = 'keyboard';
    this.bindKeyboard();
  }

  bindKeyboard() {
    const fire = (name) => this.actions[name] && this.actions[name]();
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
      if (e.repeat) { this.keys.add(k); return; }
      this.keys.add(k); this.lastDevice = 'keyboard';
      if (k === 'KeyC') fire('camera');
      if (k === 'Escape' || k === 'KeyP') fire('pause');
      if (k === 'KeyR') fire('respawn');
      if (k === 'KeyE' || k === 'ShiftLeft') fire('shiftUp');
      if (k === 'KeyQ' || k === 'ControlLeft') fire('shiftDown');
      if (k === 'KeyH') fire('horn');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  // Enlaza los controles táctiles del DOM
  bindTouch(root) {
    const bind = (id, prop, value = 1) => {
      const el = root.querySelector('#' + id); if (!el) return;
      const down = (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); this.touch[prop] = value; el.classList.add('pressed'); this.lastDevice = 'touch'; this.buzz(8); };
      const up = (e) => { e.preventDefault(); this.touch[prop] = 0; el.classList.remove('pressed'); };
      el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
      el.addEventListener('contextmenu', e => e.preventDefault());
    };
    bind('tc-left', 'left'); bind('tc-right', 'right');
    bind('tc-gas', 'gas'); bind('tc-brake', 'brake'); bind('tc-hand', 'hand');
    // pedal analógico: más presión = más acelerador según posición vertical
    const gas = root.querySelector('#tc-gas');
    if (gas) gas.addEventListener('pointermove', (e) => {
      if (!this.touch.gas) return;
      const r = gas.getBoundingClientRect();
      this.touch.gas = clamp(1.25 - (e.clientY - r.top) / r.height * 0.5, 0.6, 1);
    });
    // volante virtual: arrastre horizontal
    const wheel = root.querySelector('#tc-wheel');
    if (wheel) {
      const knob = wheel.querySelector('.knob');
      let cx = 0, id = null;
      const upd = (x) => {
        const r = wheel.getBoundingClientRect();
        const v = clamp((x - cx) / (r.width * 0.42), -1, 1);
        this.touch.wheel = -v; // positivo = izquierda
        if (knob) knob.style.transform = `translateX(${v * r.width * 0.36}px) rotate(${v * 90}deg)`;
      };
      wheel.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; wheel.setPointerCapture?.(id); const r = wheel.getBoundingClientRect(); cx = r.left + r.width / 2; this.touch.wheelActive = true; upd(e.clientX); this.lastDevice = 'touch'; });
      wheel.addEventListener('pointermove', (e) => { if (e.pointerId === id) upd(e.clientX); });
      const end = (e) => { if (e.pointerId !== id) return; id = null; this.touch.wheel = 0; this.touch.wheelActive = false; if (knob) knob.style.transform = ''; };
      wheel.addEventListener('pointerup', end); wheel.addEventListener('pointercancel', end);
    }
  }

  async enableTilt() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
    } catch { return false; }
    if (!this._tiltBound) {
      window.addEventListener('deviceorientation', (e) => {
        const ang = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
        let v;
        if (ang === 90) v = e.beta; else if (ang === -90 || ang === 270) v = -e.beta; else v = e.gamma;
        if (v == null) return;
        this.tilt.raw = v; this.tilt.active = true;
      });
      this._tiltBound = true;
    }
    this.tilt.granted = true;
    return true;
  }
  calibrateTilt() { this.tilt.offset = this.tilt.raw; }

  buzz(ms) { if (this.settings.haptics && navigator.vibrate) { try { navigator.vibrate(ms); } catch { } } }

  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = p.axes[0] || 0;
      const rt = p.buttons[7]?.value || 0, lt = p.buttons[6]?.value || 0;
      const active = Math.abs(ax) > 0.12 || rt > 0.05 || lt > 0.05 || p.buttons.some(b => b.pressed);
      if (!active && this.lastDevice !== 'gamepad') continue;
      if (active) this.lastDevice = 'gamepad';
      const prev = this._padPrev || [];
      const edge = (i) => p.buttons[i]?.pressed && !prev[i];
      if (edge(3)) this.actions.camera?.(); if (edge(9)) this.actions.pause?.();
      if (edge(2)) this.actions.respawn?.(); if (edge(5)) this.actions.shiftUp?.(); if (edge(4)) this.actions.shiftDown?.();
      this._padPrev = p.buttons.map(b => b.pressed);
      const dz = Math.abs(ax) < 0.08 ? 0 : (ax - Math.sign(ax) * 0.08) / 0.92;
      return { steer: -Math.sign(dz) * Math.pow(Math.abs(dz), 1.4), throttle: rt, brake: lt, handbrake: p.buttons[0]?.pressed ? 1 : 0, lookBack: p.buttons[1]?.pressed };
    }
    return null;
  }

  update(dt, speed = 0) {
    const s = this.state, k = this.keys, set = this.settings;
    const pad = this.pollGamepad();
    if (pad && this.lastDevice === 'gamepad') {
      s.steer = clamp(pad.steer * set.sensitivity, -1, 1); s.throttle = pad.throttle; s.brake = pad.brake; s.handbrake = pad.handbrake;
      this.lookBack = !!pad.lookBack;
      return s;
    }
    if (this.lastDevice === 'touch') {
      const t = this.touch;
      let steer = 0;
      if (set.mobileMode === 'tilt' && this.tilt.active) {
        const v = (this.tilt.raw - this.tilt.offset);
        steer = clamp(-v / (22 / set.sensitivity), -1, 1);
        if (Math.abs(steer) < 0.04) steer = 0;
      } else if (set.mobileMode === 'wheel') {
        steer = t.wheel * set.sensitivity;
      } else {
        const target = (t.left ? 1 : 0) - (t.right ? 1 : 0);
        const rate = target === 0 ? 7 : (Math.sign(target) !== Math.sign(this.kbSteer) ? 9 : 3.2 / (1 + speed / 45));
        this.kbSteer += clamp(target * set.sensitivity - this.kbSteer, -rate * dt, rate * dt);
        steer = this.kbSteer;
      }
      s.steer = clamp(steer, -1, 1);
      s.brake = t.brake ? 1 : 0;
      s.throttle = set.autoAccel ? (t.brake ? 0 : 1) : (t.gas ? t.gas : 0);
      s.handbrake = t.hand ? 1 : 0;
      this.lookBack = false;
      return s;
    }
    // teclado
    const left = k.has('ArrowLeft') || k.has('KeyA'), right = k.has('ArrowRight') || k.has('KeyD');
    const target = (left ? 1 : 0) - (right ? 1 : 0);
    const rate = target === 0 ? 6 : (Math.sign(target) !== Math.sign(this.kbSteer) && this.kbSteer !== 0 ? 8 : 2.8 / (1 + speed / 50));
    this.kbSteer += clamp(target * Math.min(1, set.sensitivity) - this.kbSteer, -rate * dt, rate * dt);
    s.steer = this.kbSteer;
    s.throttle = (k.has('ArrowUp') || k.has('KeyW')) ? 1 : 0;
    s.brake = (k.has('ArrowDown') || k.has('KeyS')) ? 1 : 0;
    s.handbrake = k.has('Space') ? 1 : 0;
    this.lookBack = k.has('KeyB');
    return s;
  }

  reset() { this.kbSteer = 0; Object.assign(this.state, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }); }
}

export const input = new Input();
