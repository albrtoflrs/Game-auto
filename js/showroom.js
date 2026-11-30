// ============================================================================
// Escena de garaje/showroom para menús: estudio con suelo reflectante,
// anillos de luz, plataforma giratoria y cámara orbital interactiva.
// ============================================================================
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCar } from './carModel.js';

const PRESETS = [
  { name: 'Orbital', r: 7.2, y: 1.9, look: 0.55 },
  { name: 'Frontal', r: 5.6, y: 1.0, look: 0.5, a: 0 },
  { name: 'Perfil', r: 6.2, y: 1.1, look: 0.5, a: Math.PI / 2 },
  { name: 'Trasera', r: 5.8, y: 1.4, look: 0.6, a: Math.PI },
  { name: 'Detalle', r: 3.6, y: 0.8, look: 0.4, a: 0.7 }
];

export class Showroom {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07070b);
    this.scene.fog = new THREE.Fog(0x07070b, 12, 30);
    this.camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 100);
    const pm = new THREE.PMREMGenerator(renderer);
    this.env = pm.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    this.scene.environment = this.env;
    pm.dispose();
    this.angle = 0.7; this.targetAngle = 0.7; this.preset = 0; this.autoRotate = true; this.lastInteract = 0;
    this.offsetX = 0; this.targetOffsetX = 0;
    this.lightsOn = true;
    this.buildStage();
    this.bindPointer();
  }

  buildStage() {
    const s = this.scene;
    // suelo pulido con brillo radial
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    const grd = g.createRadialGradient(256, 256, 20, 256, 256, 256);
    grd.addColorStop(0, '#2a2b33'); grd.addColorStop(0.5, '#121319'); grd.addColorStop(1, '#07070b');
    g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
    for (let i = 0; i < 512; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
    const floorTex = new THREE.CanvasTexture(c); floorTex.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.25, metalness: 0.6 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    // plataforma giratoria
    this.turntable = new THREE.Group(); s.add(this.turntable);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.5, 0.08, 64), new THREE.MeshStandardMaterial({ color: 0x18191f, roughness: 0.3, metalness: 0.8 }));
    disc.position.y = 0.04; disc.receiveShadow = true; this.turntable.add(disc);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff2d55 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.025, 8, 96), ringMat); ring.rotation.x = Math.PI / 2; ring.position.y = 0.085; this.turntable.add(ring);
    this.ringMat = ringMat;
    // anillos de luz del techo
    const halo = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.05, 8, 96), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    halo.rotation.x = Math.PI / 2; halo.position.y = 5.5; s.add(halo);
    const halo2 = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.04, 8, 96), new THREE.MeshBasicMaterial({ color: 0x29e0ff }));
    halo2.rotation.x = Math.PI / 2; halo2.position.y = 5.6; s.add(halo2);
    // luces
    s.add(new THREE.HemisphereLight(0xbfd4ff, 0x101015, 0.6));
    const key = new THREE.SpotLight(0xffffff, 120, 30, 0.6, 0.6, 1.6); key.position.set(4, 7, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; s.add(key);
    const rim = new THREE.SpotLight(0xff2d55, 60, 25, 0.7, 0.8, 1.5); rim.position.set(-5, 3, -5); s.add(rim);
    const fill = new THREE.SpotLight(0x29e0ff, 40, 25, 0.7, 0.8, 1.5); fill.position.set(5, 2.5, -4); s.add(fill);
    // paneles verticales de luz al fondo
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 0.65 + i / 6 * Math.PI * 0.7;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 6), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff2d55 : 0x2a2c36 }));
      p.position.set(Math.cos(a) * 14, 3, Math.sin(a) * 14); p.lookAt(0, 3, 0); s.add(p);
    }
  }

  setCar(carId, custom) {
    if (this.car) { this.turntable.remove(this.car.root); this.car.dispose(); }
    this.car = buildCar(carId, custom, { lod: 'high' });
    this.car.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.car.setHeadlights(this.lightsOn);
    this.turntable.add(this.car.root);
    this.ringMat.color.set(custom.paint);
    this.pop = 1;
  }

  toggleLights() { this.lightsOn = !this.lightsOn; this.car?.setHeadlights(this.lightsOn); }
  cyclePreset() { this.preset = (this.preset + 1) % PRESETS.length; const p = PRESETS[this.preset]; if (p.a != null) { this.targetAngle = p.a; this.autoRotate = false; this.lastInteract = performance.now(); } return p.name; }
  setOffset(x) { this.targetOffsetX = x; }

  bindPointer() {
    const el = this.renderer.domElement;
    let down = false, lx = 0;
    el.addEventListener('pointerdown', (e) => { if (!this.active) return; down = true; lx = e.clientX; this.autoRotate = false; });
    window.addEventListener('pointermove', (e) => { if (!down) return; this.targetAngle -= (e.clientX - lx) * 0.008; lx = e.clientX; this.lastInteract = performance.now(); });
    window.addEventListener('pointerup', () => { down = false; this.lastInteract = performance.now(); });
  }

  update(dt, t) {
    if (!this.autoRotate && performance.now() - this.lastInteract > 5000) this.autoRotate = true;
    if (this.autoRotate) this.targetAngle += dt * 0.18;
    this.angle += (this.targetAngle - this.angle) * Math.min(1, dt * 4);
    this.offsetX += (this.targetOffsetX - this.offsetX) * Math.min(1, dt * 4);
    const p = PRESETS[this.preset];
    const aspect = innerWidth / innerHeight;
    const r = p.r * (aspect < 1 ? 1.6 : aspect < 1.4 ? 1.2 : 1);
    const cam = this.camera;
    cam.position.set(Math.sin(this.angle) * r, p.y + (aspect < 1 ? 0.8 : 0), Math.cos(this.angle) * r);
    // desplazar lateralmente para dejar espacio a los paneles
    const right = new THREE.Vector3(Math.cos(this.angle), 0, -Math.sin(this.angle));
    cam.position.addScaledVector(right, -this.offsetX);
    cam.lookAt(right.x * -this.offsetX, p.look, right.z * -this.offsetX);
    if (this.camOverride) { cam.position.set(...this.camOverride); cam.lookAt(0, 0.5, 0); }
    if (this.car) {
      if (this.pop > 0) { this.pop = Math.max(0, this.pop - dt * 2.5); const s = 1 - this.pop * this.pop * 0.12; this.car.root.scale.setScalar(s); this.car.root.position.y = this.pop * this.pop * 0.4; }
      this.car.wheels.forEach(w => { if (w.front) w.steer.rotation.y = Math.sin(t * 0.6) * 0.25; });
    }
  }

  resize() { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }
}
