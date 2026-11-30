// ============================================================================
// Efectos: humo de neumáticos, polvo, chispas, fuego, escombros de choque,
// marcas de frenada. Todo con pools preasignados (sin basura en el bucle).
// ============================================================================
import * as THREE from 'three';

function softTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.5)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const VS = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor;
uniform float uScale;
void main(){
  vAlpha = aAlpha; vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FS = `
uniform sampler2D uTex; varying float vAlpha; varying vec3 vColor;
void main(){ vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vColor, t.a * vAlpha); if(gl_FragColor.a<0.01) discard; }`;

class ParticlePool {
  constructor(scene, max, additive, tex) {
    this.max = max; this.n = 0; this.cursor = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.grow = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.a0 = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex }, uScale: { value: 300 } }, vertexShader: VS, fragmentShader: FS,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
    this.geo = g; scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, size, life, r, gC, b, alpha, grow = 1, grav = 0, drag = 0.5) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.size[i] = size; this.life[i] = life; this.maxLife[i] = life; this.grow[i] = grow; this.grav[i] = grav; this.drag[i] = drag;
    this.col[i * 3] = r; this.col[i * 3 + 1] = gC; this.col[i * 3 + 2] = b; this.a0[i] = alpha; this.alpha[i] = alpha;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const d = 1 - this.drag[i] * dt;
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.a0[i] * k;
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = a.aColor.needsUpdate = true;
  }
  setScale(h) { this.mat.uniforms.uScale.value = h * 0.5; }
}

class SkidMarks {
  constructor(scene, max = 1600) {
    this.max = max; this.i = 0;
    const pos = new Float32Array(max * 4 * 3), alpha = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let k = 0; k < max; k++) { const b = k * 4; idx.set([b, b + 2, b + 1, b + 1, b + 2, b + 3], k * 6); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA=alpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(0.02,0.02,0.02,vA*0.55);}',
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh); this.geo = g; this.last = new Map();
  }
  add(key, x, y, z, lx, lz, strength) {
    const prev = this.last.get(key);
    const w = 0.14;
    if (prev && (x - prev[0]) ** 2 + (z - prev[2]) ** 2 < 0.25) return;
    if (prev && (x - prev[0]) ** 2 + (z - prev[2]) ** 2 < 9) {
      const k = this.i; this.i = (this.i + 1) % this.max;
      const p = this.geo.attributes.position.array, a = this.geo.attributes.alpha.array;
      p.set([prev[0] + prev[3] * w, prev[1], prev[2] + prev[4] * w, prev[0] - prev[3] * w, prev[1], prev[2] - prev[4] * w,
        x + lx * w, y, z + lz * w, x - lx * w, y, z - lz * w], k * 12);
      a.set([prev[5], prev[5], strength, strength], k * 4);
      this.geo.attributes.position.needsUpdate = true; this.geo.attributes.alpha.needsUpdate = true;
    }
    this.last.set(key, [x, y, z, lx, lz, strength]);
  }
  cut(key) { this.last.delete(key); }
}

class Debris {
  constructor(scene, max = 60) {
    this.max = max; this.items = [];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.5 }), max);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    for (let i = 0; i < max; i++) this.items.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), ground: 0 });
    this.dummy = new THREE.Object3D(); this.cursor = 0; this.col = new THREE.Color();
    for (let i = 0; i < max; i++) { this.dummy.scale.setScalar(0); this.dummy.updateMatrix(); this.mesh.setMatrixAt(i, this.dummy.matrix); this.mesh.setColorAt(i, this.col.set(0x222222)); }
    scene.add(this.mesh);
  }
  spawn(x, y, z, vx, vz, color, n, ground) {
    for (let k = 0; k < n; k++) {
      const it = this.items[this.cursor]; const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      it.life = 4 + Math.random() * 2; it.ground = ground;
      it.p.set(x + (Math.random() - 0.5), y + 0.5 + Math.random() * 0.4, z + (Math.random() - 0.5));
      it.v.set(vx * 0.5 + (Math.random() - 0.5) * 9, 3 + Math.random() * 6, vz * 0.5 + (Math.random() - 0.5) * 9);
      it.w.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
      const big = Math.random() < 0.3;
      it.s.set(big ? 0.5 + Math.random() * 0.4 : 0.1 + Math.random() * 0.25, 0.04 + Math.random() * 0.05, big ? 0.3 + Math.random() * 0.4 : 0.1 + Math.random() * 0.2);
      this.mesh.setColorAt(i, this.col.set(Math.random() < 0.6 ? color : (Math.random() < 0.5 ? 0x111111 : 0x888888)));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      const it = this.items[i];
      if (it.life <= 0) continue;
      it.life -= dt;
      it.v.y -= 9.8 * dt; it.p.addScaledVector(it.v, dt);
      if (it.p.y < it.ground + it.s.y) { it.p.y = it.ground + it.s.y; it.v.y *= -0.3; it.v.x *= 0.7; it.v.z *= 0.7; it.w.multiplyScalar(0.7); }
      it.r.x += it.w.x * dt; it.r.y += it.w.y * dt; it.r.z += it.w.z * dt;
      this.dummy.position.copy(it.p); this.dummy.rotation.copy(it.r);
      const sc = it.life < 1 ? it.life : 1;
      this.dummy.scale.copy(it.s).multiplyScalar(sc);
      this.dummy.updateMatrix(); this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene, quality) {
    const tex = softTex();
    const q = quality;
    this.q = q;
    this.smoke = new ParticlePool(scene, q >= 2 ? 900 : 400, false, tex);
    this.sparks = new ParticlePool(scene, q >= 2 ? 500 : 250, true, tex);
    this.fire = new ParticlePool(scene, 200, true, tex);
    this.skids = new SkidMarks(scene, q >= 2 ? 2400 : 1000);
    this.debris = new Debris(scene, q >= 2 ? 90 : 45);
    this.flash = 0;
  }
  setViewport(h) { [this.smoke, this.sparks, this.fire].forEach(p => p.setScale(h)); }

  tireSmoke(x, y, z, vx, vz, amount, dusty, colorTone = null) {
    if (Math.random() > amount * (this.q >= 2 ? 1 : 0.5)) return;
    const c = dusty ? (colorTone || [0.55, 0.45, 0.32]) : [0.85, 0.85, 0.88];
    this.smoke.emit(x, y + 0.3, z, vx * 0.25 + (Math.random() - 0.5), 0.6 + Math.random() * 0.8, vz * 0.25 + (Math.random() - 0.5),
      1.2 + Math.random(), 1.4 + Math.random() * 1.2, c[0], c[1], c[2], dusty ? 0.5 : 0.38, 2.6, -0.3, 1.2);
  }
  sparksAt(x, y, z, vx, vz, n) {
    for (let i = 0; i < n; i++) this.sparks.emit(x, y + 0.3, z, vx * 0.4 + (Math.random() - 0.5) * 8, 1 + Math.random() * 5, vz * 0.4 + (Math.random() - 0.5) * 8,
      0.22 + Math.random() * 0.2, 0.25 + Math.random() * 0.45, 1, 0.65 + Math.random() * 0.3, 0.25, 1, -0.1, 14, 0.4);
  }
  engineSmoke(x, y, z, dmg) {
    if (Math.random() > dmg * 0.6) return;
    const g = 0.5 - dmg * 0.35;
    this.smoke.emit(x, y + 0.9, z, (Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6, 0.8, 2, g, g, g, 0.45, 1.8, -0.4, 0.8);
  }
  fireAt(x, y, z, scale = 1) {
    this.fire.emit(x + (Math.random() - 0.5) * 0.6, y + 0.6, z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5), 2 + Math.random() * 2, (Math.random() - 0.5),
      (0.8 + Math.random() * 0.6) * scale, 0.35 + Math.random() * 0.3, 1, 0.45 + Math.random() * 0.25, 0.1, 0.95, -1.2, -1, 0.5);
  }
  backfire(x, y, z, fx, fz) {
    for (let i = 0; i < 4; i++) this.fire.emit(x, y, z, -fx * (6 + Math.random() * 4), 0.4, -fz * (6 + Math.random() * 4), 0.35 + Math.random() * 0.2, 0.09 + Math.random() * 0.06, 0.6, 0.7, 1, 1, 0.5, 0, 3);
  }
  explosion(x, y, z, color, vx, vz, ground) {
    this.debris.spawn(x, y, z, vx, vz, color, this.q >= 2 ? 18 : 10, ground);
    this.sparksAt(x, y, z, vx, vz, 40);
    for (let i = 0; i < 26; i++) this.smoke.emit(x + (Math.random() - 0.5) * 2, y + 0.5, z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 5, 1 + Math.random() * 3, (Math.random() - 0.5) * 5, 2 + Math.random() * 2, 2.5 + Math.random() * 2, 0.25, 0.25, 0.27, 0.6, 3, -0.2, 1);
    for (let i = 0; i < 25; i++) this.fireAt(x, y, z, 1.6);
  }
  update(dt) {
    this.smoke.update(dt); this.sparks.update(dt); this.fire.update(dt); this.debris.update(dt);
  }
}
