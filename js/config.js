// ============================================================================
// APEX RACING — Datos del juego: autos, pinturas, llantas, pistas, dificultad
// ============================================================================

export const CARS = {
  vortex: {
    id: 'vortex', name: 'Vortex RS', tag: 'Superdeportivo V8 biturbo', price: 0,
    body: 'wedge', drive: 'RWD', hp: 800,
    mass: 1450, power: 588000, torque: 800, idle: 1000, redline: 8500,
    gears: [3.15, 2.25, 1.72, 1.37, 1.12, 0.94, 0.80], finalDrive: 3.55, wheelR: 0.34,
    a: 1.28, b: 1.40, cgH: 0.44, mu: 1.58, CdA: 0.80, ClA: 2.3, aeroBal: 0.45,
    brake: 23000, maxSteer: 0.56, len: 4.55, wid: 1.98, hgt: 1.16,
    stats: { speed: 86, accel: 82, grip: 78, brake: 80 }
  },
  bandido: {
    id: 'bandido', name: 'Bandido 69', tag: 'Muscle car V8 sobrealimentado', price: 0,
    body: 'muscle', drive: 'RWD', hp: 640,
    mass: 1580, power: 470000, torque: 880, idle: 850, redline: 7000,
    gears: [2.95, 2.10, 1.58, 1.24, 1.00, 0.82], finalDrive: 3.70, wheelR: 0.35,
    a: 1.35, b: 1.38, cgH: 0.52, mu: 1.36, CdA: 0.98, ClA: 0.5, aeroBal: 0.5,
    brake: 20000, maxSteer: 0.6, len: 4.75, wid: 1.96, hgt: 1.28,
    stats: { speed: 72, accel: 74, grip: 58, brake: 64 }
  },
  strale: {
    id: 'strale', name: 'Strale LM', tag: 'Prototipo de resistencia', price: 12000,
    body: 'proto', drive: 'RWD', hp: 720,
    mass: 1120, power: 530000, torque: 640, idle: 1200, redline: 9600,
    gears: [3.05, 2.30, 1.82, 1.48, 1.23, 1.04, 0.90], finalDrive: 3.95, wheelR: 0.33,
    a: 1.30, b: 1.32, cgH: 0.36, mu: 1.72, CdA: 0.92, ClA: 3.9, aeroBal: 0.46,
    brake: 21000, maxSteer: 0.52, len: 4.70, wid: 2.00, hgt: 1.05,
    stats: { speed: 84, accel: 86, grip: 95, brake: 92 }
  },
  kaiser: {
    id: 'kaiser', name: 'Kaiser V12', tag: 'Hiperauto V12 híbrido AWD', price: 20000,
    body: 'hyper', drive: 'AWD', hp: 1000,
    mass: 1640, power: 736000, torque: 1050, idle: 1000, redline: 8600,
    gears: [3.20, 2.35, 1.80, 1.45, 1.19, 0.99, 0.84], finalDrive: 3.40, wheelR: 0.35,
    a: 1.36, b: 1.40, cgH: 0.43, mu: 1.60, CdA: 0.84, ClA: 2.8, aeroBal: 0.46,
    brake: 26000, maxSteer: 0.55, len: 4.85, wid: 2.08, hgt: 1.14,
    stats: { speed: 96, accel: 92, grip: 84, brake: 86 }
  },
  nova: {
    id: 'nova', name: 'Nova E-Volt', tag: 'Hiperauto eléctrico 4 motores', price: 30000,
    body: 'ev', drive: 'AWD', hp: 1360, ev: true,
    mass: 1860, power: 1000000, torque: 1500, idle: 0, redline: 16500,
    gears: [5.6], finalDrive: 1.0, wheelR: 0.35,
    a: 1.40, b: 1.42, cgH: 0.40, mu: 1.60, CdA: 0.78, ClA: 2.4, aeroBal: 0.47,
    brake: 28000, maxSteer: 0.55, len: 4.80, wid: 2.05, hgt: 1.12,
    stats: { speed: 92, accel: 100, grip: 82, brake: 88 }
  }
};
export const CAR_ORDER = ['vortex', 'bandido', 'strale', 'kaiser', 'nova'];

export const PAINTS = [
  { id: 'rojo', name: 'Rojo Carrera', hex: '#c8101e' },
  { id: 'naranja', name: 'Naranja Volcán', hex: '#ff5a0a' },
  { id: 'amarillo', name: 'Amarillo Solar', hex: '#ffc400' },
  { id: 'lima', name: 'Verde Ácido', hex: '#7ed321' },
  { id: 'verde', name: 'Verde Británico', hex: '#0d4d2b' },
  { id: 'turquesa', name: 'Turquesa', hex: '#00b3a7' },
  { id: 'azul', name: 'Azul Eléctrico', hex: '#0b5cff' },
  { id: 'marino', name: 'Azul Medianoche', hex: '#0d1b3e' },
  { id: 'violeta', name: 'Violeta Neón', hex: '#7b2ff7' },
  { id: 'rosa', name: 'Rosa Fucsia', hex: '#ff2d87' },
  { id: 'blanco', name: 'Blanco Glaciar', hex: '#f2f4f7' },
  { id: 'plata', name: 'Plata Líquida', hex: '#b9c0c9' },
  { id: 'grafito', name: 'Grafito', hex: '#3a3d44' },
  { id: 'negro', name: 'Negro Obsidiana', hex: '#0b0b0e' },
  { id: 'bronce', name: 'Bronce', hex: '#8c5a2b' },
  { id: 'oro', name: 'Oro', hex: '#c9a227' }
];

export const FINISHES = {
  gloss:    { name: 'Brillo',   metalness: 0.15, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  metallic: { name: 'Metálico', metalness: 0.75, roughness: 0.30, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  pearl:    { name: 'Perla',    metalness: 0.45, roughness: 0.25, clearcoat: 1.0, clearcoatRoughness: 0.03, iridescence: 0.8 },
  matte:    { name: 'Mate',     metalness: 0.30, roughness: 0.75, clearcoat: 0.0, clearcoatRoughness: 0.6 },
  chrome:   { name: 'Cromo',    metalness: 1.00, roughness: 0.06, clearcoat: 0.6, clearcoatRoughness: 0.02 },
  carbon:   { name: 'Carbono',  metalness: 0.35, roughness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.05, carbon: true }
};

export const RIMS = {
  five:    { name: '5 Radios' },
  mesh:    { name: 'Malla' },
  turbine: { name: 'Turbina' },
  multi:   { name: 'Multi-radio' },
  aero:    { name: 'Disco Aero' }
};

export const LIVERIES = {
  none:    { name: 'Ninguna' },
  stripes: { name: 'Franjas dobles' },
  center:  { name: 'Franja central' },
  twotone: { name: 'Bicolor' },
  race:    { name: 'Carreras (número)' }
};

export const SPOILERS = {
  none: { name: 'Sin alerón' },
  lip:  { name: 'Labio' },
  duck: { name: 'Cola de pato' },
  gt:   { name: 'Ala GT' }
};

export const UNDERGLOW = [
  { id: 'off', name: 'Apagado', hex: null },
  { id: 'cyan', name: 'Cian', hex: '#00e5ff' },
  { id: 'magenta', name: 'Magenta', hex: '#ff00c8' },
  { id: 'verde', name: 'Verde', hex: '#39ff14' },
  { id: 'rojo', name: 'Rojo', hex: '#ff1a1a' },
  { id: 'blanco', name: 'Blanco', hex: '#ffffff' }
];

export const DEFAULT_CUSTOM = {
  paint: '#c8101e', finish: 'metallic', accent: '#111111', rim: 'five', rimColor: '#1b1b1f',
  caliper: '#e6b800', livery: 'stripes', liveryColor: '#ffffff', spoiler: 'lip', number: 7,
  underglow: 'off', tint: 0.6
};

// Ajustes de puesta a punto (modificadores de físicas)
export const DEFAULT_TUNE = { downforce: 50, brakeBias: 58, gearing: 50, steering: 50, diff: 50 };

// ---------------------------------------------------------------------------
// PISTAS ORIGINALES — puntos de control [x, z, altura]
// ---------------------------------------------------------------------------
export const TRACKS = {
  costa: {
    id: 'costa', name: 'Costa Azul', subtitle: 'Circuito costero de alta velocidad',
    theme: 'coast', scale: 4.2, halfWidth: 7.5, runoff: 9, laps: 3, time: 'day',
    points: [
      [0, 0, 0], [0, 45, 0], [2, 85, 1], [12, 112, 2], [36, 128, 3], [66, 126, 3], [86, 108, 2],
      [88, 82, 1], [74, 64, 1], [74, 44, 1], [92, 30, 2], [120, 30, 3], [140, 14, 3], [140, -14, 2],
      [122, -36, 1], [90, -44, 0], [62, -34, 0], [44, -50, 0], [22, -58, 0], [4, -42, 0], [0, -20, 0]
    ]
  },
  neon: {
    id: 'neon', name: 'Neón Bahía', subtitle: 'Callejero nocturno técnico',
    theme: 'city', scale: 3.6, halfWidth: 6.5, runoff: 2.2, laps: 3, time: 'night',
    points: [
      [0, 0, 0], [0, 40, 0], [0, 88, 0], [3, 100, 0], [14, 104, 0], [32, 104, 0], [41, 101, 0], [44, 90, 0],
      [44, 70, 0], [47, 58, 0], [58, 54, 0], [84, 54, 0], [93, 51, 0], [96, 40, 0], [96, 8, 0], [93, -3, 0],
      [82, -6, 0], [64, -6, 0], [53, -9, 0], [50, -20, 0], [50, -46, 0], [47, -58, 0], [36, -62, 0], [14, -62, 0],
      [3, -58, 0], [0, -46, 0], [0, -24, 0]
    ]
  },
  sierra: {
    id: 'sierra', name: 'Sierra Alta', subtitle: 'Montaña con desniveles extremos',
    theme: 'forest', scale: 4.0, halfWidth: 7, runoff: 6, laps: 3, time: 'day',
    points: [
      [0, 0, 0], [0, 40, 2], [-6, 76, 6], [-26, 100, 11], [-56, 104, 15], [-78, 88, 16], [-80, 60, 14],
      [-64, 42, 12], [-66, 18, 10], [-90, 4, 9], [-104, -22, 8], [-94, -50, 7], [-66, -60, 5],
      [-40, -48, 4], [-26, -66, 3], [-8, -74, 1], [6, -58, 0], [4, -26, 0]
    ]
  },
  dunas: {
    id: 'dunas', name: 'Dunas Doradas', subtitle: 'Desierto de rectas infinitas',
    theme: 'desert', scale: 4.6, halfWidth: 8, runoff: 12, laps: 3, time: 'sunset',
    points: [
      [0, 0, 0], [0, 60, 0], [0, 120, 1], [8, 146, 1], [32, 156, 2], [56, 144, 2], [62, 118, 2],
      [52, 92, 1], [60, 70, 1], [86, 62, 1], [112, 72, 2], [132, 64, 2], [138, 36, 1], [130, 0, 1],
      [128, -40, 0], [112, -64, 0], [80, -70, 0], [52, -56, 0], [26, -60, 0], [6, -46, 0], [0, -22, 0]
    ]
  }
};
export const TRACK_ORDER = ['costa', 'neon', 'sierra', 'dunas'];

// Dificultad de bots: habilidad 0..1
export const DIFFICULTIES = {
  facil:   { name: 'Fácil',   skill: 0.35 },
  medio:   { name: 'Medio',   skill: 0.6 },
  dificil: { name: 'Difícil', skill: 0.8 },
  experto: { name: 'Experto', skill: 0.95 }
};

export const BOT_NAMES = [
  'M. Vela', 'K. Arata', 'L. Ferro', 'S. Novak', 'D. Okafor', 'J. Lindqvist', 'R. Castillo', 'T. Moreau',
  'A. Petrova', 'E. Duarte', 'H. Tanaka', 'C. Romano', 'N. Haddad', 'P. Walsh', 'V. Ibarra', 'Y. Kowal',
  'F. Brandt', 'G. Silva', 'I. Ruiz', 'O. Mensah', 'B. Kerr', 'Z. Aydin', 'Q. Laurent', 'U. Rossi',
  'W. Becker', 'X. Morales', 'L. Quintero', 'S. Park', 'A. Nilsen', 'D. Varga'
];
export const BOT_COLORS = ['#0b5cff', '#ffc400', '#00b3a7', '#ff5a0a', '#7b2ff7', '#f2f4f7', '#7ed321', '#ff2d87', '#3a3d44', '#c9a227'];

export const TIPS = [
  'Frena en línea recta antes de la curva y acelera progresivamente al salir.',
  'Los pianos dan agarre extra, pero la hierba te frena mucho.',
  'Sube el ELO ganando a rivales de nivel superior: ¡vale más puntos!',
  'Con el freno de mano puedes provocar derrapes controlados.',
  'Más carga aerodinámica = más agarre en curva pero menos velocidad punta.',
  'Usa el rebufo: detrás de otro auto tienes menos resistencia al aire.',
  'Un choque fuerte daña el motor y la dirección. ¡Conduce limpio!',
  'En móvil, prueba el modo inclinación para una dirección analógica.',
  'Invita a un amigo con el código de sala desde Multijugador.'
];
