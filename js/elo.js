// ============================================================================
// Sistema ELO multijugador balanceado + divisiones de clasificación
// ============================================================================
export const TIERS = [
  { id: 'bronce',   name: 'Bronce',   min: 0,    color: '#c07a45', icon: 'fa-shield' },
  { id: 'plata',    name: 'Plata',    min: 1100, color: '#c9d1db', icon: 'fa-shield-halved' },
  { id: 'oro',      name: 'Oro',      min: 1300, color: '#ffcc33', icon: 'fa-medal' },
  { id: 'platino',  name: 'Platino',  min: 1500, color: '#3fe0d0', icon: 'fa-gem' },
  { id: 'diamante', name: 'Diamante', min: 1700, color: '#6fa8ff', icon: 'fa-diamond' },
  { id: 'maestro',  name: 'Maestro',  min: 1900, color: '#c77dff', icon: 'fa-crown' },
  { id: 'leyenda',  name: 'Leyenda',  min: 2100, color: '#ff4d6d', icon: 'fa-dragon' }
];

export function tierOf(rating) {
  let idx = 0;
  for (let i = 0; i < TIERS.length; i++) if (rating >= TIERS[i].min) idx = i;
  const t = TIERS[idx], next = TIERS[idx + 1];
  let div = '';
  let progress = 1;
  if (next) {
    const span = next.min - Math.max(t.min, idx === 0 ? 800 : t.min);
    const base = idx === 0 ? 800 : t.min;
    const p = Math.max(0, Math.min(0.9999, (rating - base) / span));
    div = ['III', 'II', 'I'][Math.floor(p * 3)];
    progress = p;
  }
  return { ...t, index: idx, div, label: t.name + (div ? ' ' + div : ''), next, progress };
}

export function kFactor(rating, games) {
  if (games < 10) return 48;         // partidas de calibración
  if (games < 30) return 32;
  return rating >= 2000 ? 16 : 24;
}

export function expected(ra, rb) { return 1 / (1 + Math.pow(10, (rb - ra) / 400)); }

/**
 * results: [{ id, rating, games, place, dnf }]
 * Cada par de corredores se trata como un duelo. El cambio se normaliza por (n-1)
 * para que el ELO total en juego no dependa del tamaño de la parrilla.
 * Devuelve { id: { delta, expectedPlace } }
 */
export function computeElo(results) {
  const n = results.length;
  const out = {};
  if (n < 2) { results.forEach(r => out[r.id] = { delta: 0, expectedPlace: 1 }); return out; }
  for (const a of results) {
    let sum = 0, expSum = 0;
    for (const b of results) {
      if (a === b) continue;
      let S;
      if (a.dnf && b.dnf) S = 0.5;
      else if (a.dnf) S = 0;
      else if (b.dnf) S = 1;
      else S = a.place < b.place ? 1 : a.place > b.place ? 0 : 0.5;
      const E = expected(a.rating, b.rating);
      sum += S - E; expSum += E;
    }
    const K = kFactor(a.rating, a.games || 0);
    // Multiplicador suave por tamaño de parrilla: ganar a 7 rivales vale algo más que a 1
    const sizeMul = 1 + Math.log2(n) * 0.25;
    let delta = K * sizeMul * sum / (n - 1);
    delta = Math.round(delta);
    out[a.id] = { delta, expectedPlace: n - expSum };
  }
  return out;
}

// Clasificación persistente de pilotos virtuales
export function seedRoster(names, rand = Math.random) {
  return names.map((name, i) => {
    // distribución sesgada: mayoría entre 900 y 1500
    const r = Math.round(850 + Math.pow(rand(), 1.6) * 1350 + (rand() - 0.5) * 80);
    return { id: 'npc' + i, name, rating: r, games: 30 + Math.floor(rand() * 200), wins: Math.floor(rand() * 40), car: null };
  });
}
