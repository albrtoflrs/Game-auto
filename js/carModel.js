// ============================================================================
// Modelos 3D procedurales de los autos con personalización completa:
// carrocería con pasos de rueda reales, cabina de cristal, llantas, pinzas,
// alerones, decoraciones, número de carrera, luces y neón inferior.
// Ejes locales: +Z adelante, +Y arriba, +X izquierda. Origen en el suelo.
// ============================================================================
import * as THREE from 'three';
import { CARS, FINISHES } from './config.js';

const texCache = {};
function carbonTexture() {
  if (texCache.carbon) return texCache.carbon;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const v = (x + y) % 2 ? 38 : 22;
    const grd = g.createLinearGradient(x * 8, y * 8, x * 8 + 8, y * 8 + 8);
    grd.addColorStop(0, `rgb(${v},${v},${v + 4})`); grd.addColorStop(1, `rgb(${v + 14},${v + 14},${v + 18})`);
    g.fillStyle = grd; g.fillRect(x * 8, y * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6);
  t.colorSpace = THREE.SRGBColorSpace;
  return (texCache.carbon = t);
}
function glowTexture() {
  if (texCache.glow) return texCache.glow;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.4, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return (texCache.glow = new THREE.CanvasTexture(c));
}
function shadowTexture() {
  if (texCache.shadow) return texCache.shadow;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 64, 6, 32, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)'); grd.addColorStop(0.6, 'rgba(0,0,0,0.4)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 128);
  return (texCache.shadow = new THREE.CanvasTexture(c));
}
function numberTexture(num, color, bg) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
  g.lineWidth = 6; g.strokeStyle = color; g.stroke();
  g.fillStyle = color; g.font = 'bold 72px Orbitron, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Perfiles por estilo (z normalizado -0.5 cola .. 0.5 morro; alturas en fracción de H; anchos en fracción de W)
const STYLES = {
  wedge: {
    top:   [[-0.5, 0.50], [-0.44, 0.60], [-0.30, 0.62], [-0.10, 0.60], [0.12, 0.57], [0.30, 0.52], [0.44, 0.38], [0.5, 0.27]],
    width: [[-0.5, 0.86], [-0.40, 0.98], [-0.2, 1.0], [0.1, 0.97], [0.32, 0.98], [0.45, 0.9], [0.5, 0.72]],
    cabin: [[-0.30, 0.58], [-0.20, 0.86], [-0.08, 0.97], [0.04, 0.99], [0.14, 0.86], [0.25, 0.58]],
    cabW: 0.74, wheelbase: 0.60, clearance: 0.10, tumble: 0.22, nose: 0.28
  },
  muscle: {
    top:   [[-0.5, 0.56], [-0.46, 0.64], [-0.25, 0.64], [0.0, 0.62], [0.30, 0.64], [0.46, 0.62], [0.5, 0.50]],
    width: [[-0.5, 0.92], [-0.42, 0.99], [0.0, 0.97], [0.40, 0.99], [0.5, 0.92]],
    cabin: [[-0.25, 0.62], [-0.16, 0.92], [-0.02, 1.0], [0.08, 0.98], [0.20, 0.63]],
    cabW: 0.78, wheelbase: 0.58, clearance: 0.12, tumble: 0.12, nose: 0.5
  },
  proto: {
    top:   [[-0.5, 0.62], [-0.42, 0.66], [-0.25, 0.60], [-0.05, 0.56], [0.15, 0.55], [0.30, 0.50], [0.44, 0.34], [0.5, 0.22]],
    width: [[-0.5, 0.95], [-0.4, 1.0], [-0.2, 0.96], [0.05, 0.9], [0.3, 1.0], [0.45, 0.94], [0.5, 0.8]],
    cabin: [[-0.24, 0.55], [-0.14, 0.88], [-0.04, 0.99], [0.06, 0.97], [0.16, 0.80], [0.24, 0.54]],
    cabW: 0.62, wheelbase: 0.62, clearance: 0.08, tumble: 0.30, nose: 0.22
  },
  hyper: {
    top:   [[-0.5, 0.52], [-0.43, 0.63], [-0.28, 0.64], [-0.08, 0.60], [0.15, 0.56], [0.32, 0.50], [0.45, 0.35], [0.5, 0.26]],
    width: [[-0.5, 0.88], [-0.38, 1.0], [-0.15, 0.97], [0.1, 0.95], [0.32, 1.0], [0.46, 0.9], [0.5, 0.74]],
    cabin: [[-0.32, 0.60], [-0.20, 0.88], [-0.06, 0.98], [0.06, 0.99], [0.16, 0.86], [0.27, 0.56]],
    cabW: 0.72, wheelbase: 0.60, clearance: 0.09, tumble: 0.24, nose: 0.26
  },
  ev: {
    top:   [[-0.5, 0.56], [-0.42, 0.66], [-0.25, 0.66], [0.0, 0.62], [0.25, 0.56], [0.44, 0.42], [0.5, 0.32]],
    width: [[-0.5, 0.9], [-0.4, 0.99], [0.0, 1.0], [0.35, 0.98], [0.46, 0.9], [0.5, 0.76]],
    cabin: [[-0.40, 0.64], [-0.26, 0.92], [-0.08, 1.0], [0.08, 0.98], [0.20, 0.82], [0.30, 0.57]],
    cabW: 0.76, wheelbase: 0.62, clearance: 0.10, tumble: 0.22, nose: 0.3
  }
};

// Interpolación Catmull-Rom sobre puntos de control [z, v]
function curveAt(pts, z) {
  if (z <= pts[0][0]) return pts[0][1];
  if (z >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  let i = 0; while (i < pts.length - 2 && z > pts[i + 1][0]) i++;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
  const t = (z - p1[0]) / (p2[0] - p1[0]);
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
}

// Generador de superficie "lofted" a partir de secciones transversales superelípticas
function makeLoft(sec, slices, ring, th0 = 0, th1 = Math.PI * 2, opts = {}) {
  // sec(zn) -> {z, a (semiancho), mid, b (semialto), tumble} o null
  const pos = [], uv = [], idx = [];
  const rows = [];
  const scale = opts.scale || 1, lift = opts.lift || 0;
  for (let s = 0; s <= slices; s++) {
    const zn = opts.z0 != null ? opts.z0 + (opts.z1 - opts.z0) * s / slices : -0.5 + s / slices;
    const c = sec(zn);
    const row = [];
    for (let r = 0; r <= ring; r++) {
      const th = th0 + (th1 - th0) * r / ring;
      const cs = Math.cos(th), sn = Math.sin(th);
      const nU = sn >= 0 ? c.nTop : c.nBot;
      const x0 = Math.sign(cs) * Math.pow(Math.abs(cs), 2 / nU);
      const y0 = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / nU);
      const up = Math.max(0, y0);
      const x = x0 * c.a * (1 - c.tumble * up * up) * scale;
      const y = c.mid + y0 * c.b * (sn >= 0 ? scale : 1) + lift * Math.max(0, y0);
      row.push(pos.length / 3);
      pos.push(x, y, c.z);
      uv.push(s / slices, r / ring);
    }
    rows.push(row);
  }
  for (let s = 0; s < slices; s++) for (let r = 0; r < ring; r++) {
    const a = rows[s][r], b = rows[s][r + 1], c2 = rows[s + 1][r], d = rows[s + 1][r + 1];
    idx.push(a, b, c2, b, d, c2);
  }
  // tapas en los extremos (abanico)
  if (opts.caps) {
    for (const s of [0, slices]) {
      const row = rows[s]; let cx = 0, cy = 0, cz = 0;
      for (const v of row) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; }
      const n = row.length; const ci = pos.length / 3; pos.push(cx / n, cy / n, cz / n); uv.push(s / slices, 0.5);
      for (let r = 0; r < ring; r++) s === 0 ? idx.push(ci, row[r + 1], row[r]) : idx.push(ci, row[r], row[r + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function makePaintMaterial(custom) {
  const f = FINISHES[custom.finish] || FINISHES.metallic;
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(custom.paint), metalness: f.metalness, roughness: f.roughness,
    clearcoat: f.clearcoat, clearcoatRoughness: f.clearcoatRoughness, envMapIntensity: 1.25
  });
  if (f.iridescence && 'iridescence' in m) { m.iridescence = f.iridescence; m.iridescenceIOR = 1.6; m.iridescenceThicknessRange = [250, 650]; }
  if (f.carbon) { m.map = carbonTexture(); m.color.multiplyScalar(1).lerp(new THREE.Color('#ffffff'), 0.6); }
  return m;
}

function rimGroup(style, r, w, mat, darkMat) {
  const g = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w * 0.9, 20, 1, true), darkMat);
  barrel.rotation.z = Math.PI / 2; g.add(barrel);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.018, 6, 24), mat);
  lip.rotation.y = Math.PI / 2; lip.position.x = w * 0.42; g.add(lip);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.22, 0.06, 12), mat);
  hub.rotation.z = Math.PI / 2; hub.position.x = w * 0.36; g.add(hub);
  const addSpokes = (n, thick, twist = 0, len = r * 0.8) => {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.035, len, thick), mat);
      const a = i / n * Math.PI * 2;
      s.position.set(w * 0.36, Math.cos(a) * len * 0.55, Math.sin(a) * len * 0.55);
      s.rotation.x = -a; s.rotation.y = twist;
      g.add(s);
    }
  };
  if (style === 'five') addSpokes(5, r * 0.22);
  else if (style === 'mesh') { addSpokes(10, r * 0.07, 0.35); addSpokes(10, r * 0.07, -0.35); }
  else if (style === 'turbine') addSpokes(14, r * 0.1, 0.6);
  else if (style === 'multi') addSpokes(16, r * 0.06);
  else if (style === 'aero') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.03, 24), mat);
    disc.rotation.z = Math.PI / 2; disc.position.x = w * 0.36; g.add(disc);
    for (let i = 0; i < 6; i++) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.1, r * 0.1, 0.035, 8), darkMat);
      const a = i / 6 * Math.PI * 2; hole.rotation.z = Math.PI / 2;
      hole.position.set(w * 0.37, Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6); g.add(hole);
    }
  }
  return g;
}

const shared = {};
function sharedMats() {
  if (shared.tire) return shared;
  shared.tire = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.92, metalness: 0 });
  shared.dark = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.7, metalness: 0.2 });
  shared.carbon = new THREE.MeshStandardMaterial({ color: 0xffffff, map: carbonTexture(), roughness: 0.35, metalness: 0.4 });
  shared.disc = new THREE.MeshStandardMaterial({ color: 0x6b6b70, roughness: 0.4, metalness: 0.9 });
  shared.chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.1, metalness: 1 });
  shared.grille = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 });
  return shared;
}

export function buildCar(carId, custom, opts = {}) {
  const spec = CARS[carId];
  const st = STYLES[spec.body] || STYLES.wedge;
  const S = sharedMats();
  const L = spec.len, W = spec.wid, H = spec.hgt;
  const wheelR = spec.wheelR;
  const root = new THREE.Group();     // posición/rotación en el mundo
  const body = new THREE.Group();     // cabeceo y balanceo (suspensión)
  root.add(body);
  const hi = opts.lod !== 'low';
  const mats = [];

  const paint = makePaintMaterial(custom); mats.push(paint);
  const accentMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(custom.accent), metalness: 0.5, roughness: 0.35, clearcoat: 1 }); mats.push(accentMat);
  const liveryMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(custom.liveryColor), metalness: 0.3, roughness: 0.3, clearcoat: 1 }); mats.push(liveryMat);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0d12, metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.72 + custom.tint * 0.26, clearcoat: 1, envMapIntensity: 1.8 }); mats.push(glass);
  const rimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(custom.rimColor), metalness: 0.85, roughness: 0.25 }); mats.push(rimMat);
  const caliperMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(custom.caliper), metalness: 0.3, roughness: 0.4 }); mats.push(caliperMat);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf4ff, emissiveIntensity: 1.4 }); mats.push(headMat);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff0820, emissiveIntensity: 1.2 }); mats.push(tailMat);

  // ---- Carrocería (superficie lofted suave) ----
  const zW = st.wheelbase * L / 2;
  const R = wheelR + 0.05;
  const SL = hi ? 72 : 36, RG = hi ? 32 : 16;
  const bottomAt = (zn) => {
    const z = zn * L; let b = st.clearance;
    for (const zc of [zW, -zW]) { const dz = z - zc; if (Math.abs(dz) < R) b = Math.max(b, wheelR + Math.sqrt(R * R - dz * dz) * 0.98); }
    if (zn > 0.42) b += (zn - 0.42) * 1.2; // ángulo de ataque del morro
    if (zn < -0.44) b += (-0.44 - zn) * 1.0;
    return b;
  };
  const endK = (zn) => { const e = Math.max(0, (Math.abs(zn) - 0.45) / 0.05); return Math.sqrt(Math.max(0, 1 - e * e)); };
  const topAt = (zn) => {
    let t = curveAt(st.top, zn) * H;
    const z = zn * L;
    for (const zc of [zW, -zW]) { const dz = Math.abs(z - zc); if (dz < R + 0.25) t = Math.max(t, wheelR + R + 0.07 - Math.max(0, dz - R) * 0.2); }
    return t;
  };
  const widthAt = (zn) => curveAt(st.width, zn) * W / 2;
  const bodySec = (zn) => {
    const k = endK(zn);
    const top = topAt(zn), bot = bottomAt(zn);
    const b0 = (top - bot) / 2;
    return { z: zn * L, a: widthAt(zn) * (0.55 + 0.45 * k), mid: bot + b0, b: b0 * (0.7 + 0.3 * k), nTop: 2.6, nBot: 5, tumble: st.tumble };
  };
  const bodyGeo = makeLoft(bodySec, SL, RG, 0, Math.PI * 2, { caps: true });
  const bodyMesh = new THREE.Mesh(bodyGeo, paint);
  bodyMesh.castShadow = true; body.add(bodyMesh);

  // ---- Cabina de cristal + techo pintado ----
  const c0 = st.cabin[0][0], c1 = st.cabin[st.cabin.length - 1][0];
  const cabSec = (zn) => {
    const roof = curveAt(st.cabin, zn) * H, base = topAt(zn) - 0.14;
    const u = (zn - (c0 + c1) / 2) / ((c1 - c0) / 2);
    const b = Math.max(0.03, (roof - base) / 2);
    return { z: zn * L, a: st.cabW * W / 2 * (1 - 0.22 * Math.pow(Math.abs(u), 3)), mid: base + b, b, nTop: 2.3, nBot: 4, tumble: 0.42 };
  };
  const cabMesh = new THREE.Mesh(makeLoft(cabSec, hi ? 40 : 20, RG, 0, Math.PI * 2, { caps: true, z0: c0, z1: c1 }), glass);
  body.add(cabMesh);
  const rz0 = c0 + (c1 - c0) * 0.1, rz1 = c0 + (c1 - c0) * 0.62;
  const roofMesh = new THREE.Mesh(makeLoft(cabSec, hi ? 24 : 12, hi ? 14 : 8, Math.PI / 2 - 1.05, Math.PI / 2 + 1.05, { z0: rz0, z1: rz1, scale: 1.01, lift: 0.012 }), paint);
  roofMesh.castShadow = true; body.add(roofMesh);
  // ---- Decoración ----
  const liveryGroup = new THREE.Group(); body.add(liveryGroup);
  const nT = 2.6;
  const band = (f1, f2) => { const ta = Math.acos(Math.pow(f2, nT / 2)), tb = Math.acos(Math.pow(f1, nT / 2)); return [[ta, tb], [Math.PI - tb, Math.PI - ta]]; };
  const stripe = (f1, f2) => {
    for (const [t0, t1] of band(f1, f2)) {
      for (const [z0, z1] of [[-0.5, c0 + 0.02], [c1 - 0.03, 0.5]]) liveryGroup.add(new THREE.Mesh(makeLoft(bodySec, Math.max(6, Math.round((z1 - z0) * SL)), 3, t0, t1, { z0, z1, lift: 0.008, scale: 1.002 }), liveryMat));
      liveryGroup.add(new THREE.Mesh(makeLoft(cabSec, 12, 3, t0, t1, { z0: rz0, z1: rz1, scale: 1.016, lift: 0.02 }), liveryMat));
    }
  };
  if (custom.livery === 'stripes') stripe(0.12, 0.3);
  else if (custom.livery === 'center' || custom.livery === 'race') stripe(0.0, 0.26);
  if (custom.livery === 'twotone') liveryGroup.add(new THREE.Mesh(makeLoft(bodySec, SL, RG, Math.PI + 0.12, Math.PI * 2 - 0.12, { scale: 1.006 }), accentMat));
  if (custom.livery === 'race') {
    const tex = numberTexture(custom.number ?? 7, '#111', '#ffffff'); mats.push(tex);
    const nm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }); mats.push(nm);
    const sc = bodySec(-0.04);
    for (const side of [1, -1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), nm);
      p.position.set(side * (sc.a + 0.012), sc.mid + 0.02, sc.z);
      p.rotation.y = side * Math.PI / 2; liveryGroup.add(p);
    }
  }

  // ---- Detalles: parrilla, splitter, difusor, tomas, espejos, faros, escapes ----
  const addBox = (w, h, d, x, y, z, mat, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.x = rx; body.add(m); return m; };
  addBox(W * 0.84, 0.035, 0.34, 0, st.clearance + 0.02, L / 2 - 0.2, S.carbon);           // splitter
  const fz = 0.47, fs = bodySec(fz);
  addBox(W * 0.46, Math.min(0.14, fs.b * 0.8), 0.06, 0, fs.mid - fs.b * 0.2, L * fz + 0.06, S.grille); // parrilla
  addBox(W * 0.74, 0.1, 0.3, 0, st.clearance + 0.07, -L / 2 + 0.2, S.carbon);          // difusor
  if (hi) for (let i = -2; i <= 2; i++) addBox(0.02, 0.12, 0.28, i * 0.2, st.clearance + 0.1, -L / 2 + 0.2, S.dark);
  const slopeAt = (zn) => Math.atan2(topAt(zn + 0.02) - topAt(zn - 0.02), 0.04 * L);
  for (const side of [1, -1]) {
    // faros: tira LED sobre la superficie del morro
    const hz = spec.body === 'muscle' ? 0.485 : 0.43, hsec = bodySec(hz);
    const surfY = hsec.mid + hsec.b * Math.pow(1 - Math.pow(0.62, 2.6), 1 / 2.6);
    const hl = addBox(0.32, 0.035, 0.15, side * hsec.a * 0.62, spec.body === 'muscle' ? hsec.mid : surfY - 0.01, hz * L + (spec.body === 'muscle' ? 0.12 : 0), headMat, spec.body === 'muscle' ? 0 : -slopeAt(hz));
    hl.rotation.y = side * 0.12;
    // pilotos traseros
    const ts = bodySec(-0.495);
    addBox(0.46, 0.06, 0.04, side * ts.a * 0.55, ts.mid + ts.b * 0.55, -L / 2 + 0.01, tailMat);
    // tomas laterales
    const is = bodySec(-0.16);
    if (spec.body !== 'muscle') addBox(0.06, Math.min(0.18, is.b * 0.6), 0.55, side * (is.a - 0.027), is.mid + 0.02, is.z, S.grille);
    // espejo
    const ms = cabSec(c1 - 0.06);
    const mir = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.05), S.dark); arm.position.x = side * 0.07; mir.add(arm);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.15), paint); cap.position.x = side * 0.16; mir.add(cap);
    mir.position.set(side * ms.a * 0.95, ms.mid, ms.z); body.add(mir);
    // escapes
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.2, 10, 1, true), S.chrome);
    ex.rotation.x = Math.PI / 2; ex.position.set(side * (spec.body === 'muscle' ? W * 0.33 : 0.13), st.clearance + 0.17, -L / 2 + 0.02); body.add(ex);
  }
  const tsc = bodySec(-0.495);
  addBox(W * 0.36, 0.022, 0.04, 0, tsc.mid + tsc.b * 0.55, -L / 2 + 0.01, tailMat);
  const noseY = topAt(0.47);

  // ---- Alerones ----
  let spoilerMesh = null;
  const deckY = topAt(-0.45);
  if (custom.spoiler === 'lip') spoilerMesh = addBox(W * 0.8, 0.05, 0.16, 0, deckY + 0.02, -L / 2 + 0.14, S.carbon, 0.25);
  else if (custom.spoiler === 'duck') spoilerMesh = addBox(W * 0.84, 0.1, 0.32, 0, deckY + 0.04, -L / 2 + 0.2, paint, 0.32);
  else if (custom.spoiler === 'gt') {
    spoilerMesh = new THREE.Group();
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.04, 0.34), S.carbon); wing.position.y = 0.36; wing.rotation.x = 0.12; spoilerMesh.add(wing);
    for (const side of [1, -1]) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.4), S.carbon); ep.position.set(side * W * 0.49, 0.32, 0); spoilerMesh.add(ep);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.12), S.dark); strut.position.set(side * 0.38, 0.17, 0.04); spoilerMesh.add(strut);
    }
    spoilerMesh.position.set(0, deckY, -L / 2 + 0.3); body.add(spoilerMesh);
  }

  // ---- Ruedas ----
  const tw = 0.3;
  const wheels = [];
  const tireProfile = [];
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + i / 8 * Math.PI; tireProfile.push(new THREE.Vector2(wheelR - 0.07 + Math.cos(a) * 0.07, Math.sin(a) * tw / 2)); }
  const tireGeo = new THREE.LatheGeometry(tireProfile, hi ? 24 : 12); tireGeo.rotateZ(Math.PI / 2);
  for (const [front, side] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const holder = new THREE.Group();
    holder.position.set(side * (W / 2 - tw / 2 - 0.02), wheelR, front * zW);
    const steer = new THREE.Group(); holder.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    const tire = new THREE.Mesh(tireGeo, S.tire); tire.castShadow = true; spin.add(tire);
    const rim = rimGroup(custom.rim, wheelR - 0.09, tw, rimMat, S.dark);
    if (side < 0) rim.scale.x = -1;
    spin.add(rim);
    if (hi) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.6, wheelR * 0.6, 0.03, 18), S.disc);
      disc.rotation.z = Math.PI / 2; disc.position.x = side * 0.02; steer.add(disc);
      const cal = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.2, 0.12), caliperMat);
      cal.position.set(side * 0.06, 0.1, -front * 0.12); steer.add(cal);
    }
    root.add(holder);
    wheels.push({ holder, steer, spin, front: front > 0, side, baseY: wheelR });
  }

  // ---- Sombra de contacto y neón ----
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.35, L * 1.25), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; shadow.renderOrder = 1; root.add(shadow);
  let glow = null;
  if (custom.underglow && custom.underglow !== 'off') {
    const col = { cyan: '#00e5ff', magenta: '#ff00c8', verde: '#39ff14', rojo: '#ff1a1a', blanco: '#ffffff' }[custom.underglow] || '#00e5ff';
    glow = new THREE.Mesh(new THREE.PlaneGeometry(W * 2.2, L * 1.5), new THREE.MeshBasicMaterial({ map: glowTexture(), color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03; glow.renderOrder = 2; root.add(glow);
  }

  // ---- Faros (solo auto del jugador en la noche) ----
  let beams = null;
  if (opts.headlights) {
    beams = [];
    for (const side of [1, -1]) {
      const sp = new THREE.SpotLight(0xfff4e0, 0, 90, 0.45, 0.5, 1.2);
      sp.position.set(side * W * 0.3, 0.7, L / 2 - 0.2);
      sp.target.position.set(side * W * 0.3, 0, L / 2 + 30);
      body.add(sp); body.add(sp.target); beams.push(sp);
    }
  }

  const api = {
    root, body, wheels, spec, spoilerMesh, bodyMesh, paint, tailMat, headMat, glow, beams, shadow,
    crashRoll: 0, crashPitch: 0, crashV: [0, 0], dent: 0,
    setBrake(v) { tailMat.emissiveIntensity = 1.2 + v * 4; },
    setHeadlights(on) { headMat.emissiveIntensity = on ? 3 : 1.2; if (beams) beams.forEach(b => b.intensity = on ? 60 : 0); },
    // Sincronizar con la física
    sync(car, dt) {
      root.position.set(car.x, car.y, car.z);
      root.rotation.y = car.h;
      // inclinación por pendiente
      const slope = car._slopeVis || 0;
      root.rotation.x = -Math.atan(slope);
      // suspensión + animación de choque
      if (Math.abs(api.crashV[0]) > 0.001 || Math.abs(api.crashRoll) > 0.001) {
        api.crashV[0] += (-api.crashRoll * 30 - api.crashV[0] * 3.5) * dt;
        api.crashRoll += api.crashV[0] * dt;
        api.crashV[1] += (-api.crashPitch * 30 - api.crashV[1] * 3.5) * dt;
        api.crashPitch += api.crashV[1] * dt;
      }
      body.rotation.z = car.roll + api.crashRoll;
      body.rotation.x = car.pitch + api.crashPitch;
      body.position.y = Math.abs(api.crashRoll) * 0.6 + (car.onKerb ? (Math.random() - 0.5) * 0.02 : 0) + (car.offTrack ? (Math.random() - 0.5) * 0.03 : 0);
      for (const w of wheels) {
        w.spin.rotation.x = car.wheelRot;
        if (w.front) w.steer.rotation.y = car.steer * 1.2;
      }
      api.setBrake(car.brake > 0.05 ? car.brake : 0);
    },
    crash(intensity, side) {
      api.crashV[0] += side * Math.min(9, intensity * 0.35);
      api.crashV[1] += (Math.random() - 0.5) * Math.min(5, intensity * 0.2);
      api.dent = Math.min(1, api.dent + intensity * 0.02);
      bodyMesh.scale.set(1 - api.dent * 0.04, 1 - api.dent * 0.05, 1 - api.dent * 0.05);
      paint.roughness = Math.min(0.9, paint.roughness + intensity * 0.004);
    },
    repair() { api.dent = 0; bodyMesh.scale.set(1, 1, 1); paint.roughness = (FINISHES[custom.finish] || FINISHES.metallic).roughness; if (spoilerMesh) spoilerMesh.visible = true; },
    setGhost(on) {
      root.traverse(o => { if (o.material && o.material !== shadow.material) { o.material.transparent = on || o.material === glass || !!o.material.map && o.material.transparent; o.material.opacity = on ? 0.35 : (o.material === glass ? 0.72 + custom.tint * 0.26 : 1); } });
    },
    dispose() {
      root.traverse(o => { if (o.geometry && o.geometry !== tireGeo) o.geometry.dispose(); });
      tireGeo.dispose();
      mats.forEach(m => m.dispose && m.dispose());
    }
  };
  return api;
}
