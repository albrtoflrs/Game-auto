// ============================================================================
// Persistencia: perfil del piloto, ajustes y clasificación (localStorage)
// ============================================================================
import { DEFAULT_CUSTOM, DEFAULT_TUNE, BOT_NAMES, CARS, BOT_COLORS } from './config.js';
import { seedRoster } from './elo.js';

const KEY = 'apexr.v1';

// Panel de trucos (se desbloquea con el código secreto)
export const DEFAULT_CHEATS = {
  unlocked: false, coins: false, power: 1, grip: 1, brakes: 1, invincible: false,
  autopilot: 0, slowBots: false, noCollide: false, line: false, freeRespawn: false
};
const safe = (fn, fb) => { try { return fn(); } catch { return fb; } };

export const DEFAULT_SETTINGS = {
  quality: 'auto', resScale: 1, shadows: true, bloom: true, showFps: false, dynRes: true, particles: true,
  mobileMode: 'buttons', sensitivity: 1, autoAccel: false, haptics: true, leftHanded: false,
  abs: true, tcs: true, esc: true, autoGear: true, steerAssist: true,
  units: 'kmh', camera: 0, fov: 68, shake: 1,
  master: 0.8, engineVol: 0.85, sfxVol: 0.8, musicVol: 0.35,
  minimap: true, catchup: 0.5, ghost: true
};

function defaultProfile() {
  const custom = {}; const tune = {};
  Object.keys(CARS).forEach((id, i) => {
    custom[id] = { ...DEFAULT_CUSTOM, paint: i === 0 ? DEFAULT_CUSTOM.paint : BOT_COLORS[i % BOT_COLORS.length] };
    tune[id] = { ...DEFAULT_TUNE };
  });
  return {
    name: 'Piloto' + Math.floor(100 + Math.random() * 900),
    rating: 1000, peak: 1000, games: 0, wins: 0, podiums: 0, races: 0, streak: 0,
    credits: 3000, owned: ['vortex', 'bandido'], car: 'vortex', custom, tune,
    best: {}, history: [1000], lastDeltas: [], ghosts: {},
    cheats: { ...DEFAULT_CHEATS }
  };
}

class Store {
  constructor() {
    const raw = safe(() => JSON.parse(localStorage.getItem(KEY)), null);
    this.profile = Object.assign(defaultProfile(), raw?.profile || {});
    this.settings = Object.assign({}, DEFAULT_SETTINGS, raw?.settings || {});
    this.roster = raw?.roster || seedRoster(BOT_NAMES);
    this.profile.cheats = Object.assign({ ...DEFAULT_CHEATS }, raw?.profile?.cheats || {});
    // garantizar personalización de todos los autos
    for (const id in CARS) {
      this.profile.custom[id] = Object.assign({ ...DEFAULT_CUSTOM }, this.profile.custom[id] || {});
      this.profile.tune[id] = Object.assign({ ...DEFAULT_TUNE }, this.profile.tune[id] || {});
    }
  }
  save() {
    safe(() => localStorage.setItem(KEY, JSON.stringify({ profile: this.profile, settings: this.settings, roster: this.roster })));
  }
  saveGhost(trackId, data) {
    safe(() => localStorage.setItem(KEY + '.ghost.' + trackId, JSON.stringify(data)));
  }
  loadGhost(trackId) { return safe(() => JSON.parse(localStorage.getItem(KEY + '.ghost.' + trackId)), null); }
  reset() { safe(() => { Object.keys(localStorage).filter(k => k.startsWith(KEY)).forEach(k => localStorage.removeItem(k)); }); location.reload(); }
}

export const store = new Store();
