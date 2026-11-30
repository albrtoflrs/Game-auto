# Apex Racing

Juego de carreras 3D para navegador (escritorio y móvil) con físicas de simulación, bots competitivos, ranking ELO, personalización completa y multijugador entre dispositivos. Todo es HTML + JavaScript sin paso de compilación.

## Cómo jugarlo

El juego usa módulos ES, así que hay que servirlo por HTTP; abrir `index.html` con doble clic (`file://`) no funciona.

- **GitHub Pages:** activa Pages en la rama del repositorio y abre la URL publicada.
- **En local**, desde la carpeta del repo:

```bash
npx serve .
```

o

```bash
python3 -m http.server 8080
```

three.js, PeerJS, las fuentes y los iconos se cargan desde CDN, así que hace falta conexión a internet.

## Modos de juego

| Modo | Descripción |
|---|---|
| **Clasificatoria** | Emparejamiento por ELO con pilotos virtuales de tu nivel. Su ritmo se iguala al rendimiento de tu auto, así que la carrera es justa elijas el auto que elijas. Abandonar cuenta como último puesto. |
| **Carrera rápida** | Eliges pista, vueltas (1-10), número de rivales (0-7), dificultad, hora del día y clima. |
| **Contrarreloj** | Vueltas libres contra el fantasma de tu mejor vuelta, que se guarda por pista. |
| **Multijugador** | Creas una sala, compartes el código de 5 letras o el enlace y tu amigo se une desde otro dispositivo. Admite hasta 4 jugadores más bots. |

## Qué incluye

- **Físicas:** modelo de bicicleta dinámico con neumáticos tipo Pacejka y círculo de fricción, transferencia de masas, carga aerodinámica y resistencia al aire, curva de par y caja de cambios real, rebufo, pendientes, superficies (asfalto, pianos, hierba, arena) y lluvia con menos agarre. Ayudas desactivables: ABS, control de tracción, control de estabilidad, dirección asistida y cambio automático o manual.
- **Choques:** impulsos de cuerpo rígido contra muros y entre autos, con daños que afectan al motor y a la dirección. La animación incluye cámara lenta, sacudida, chispas, piezas que salen volando, humo, fuego y vuelco. Si el auto queda destrozado, reaparece en la pista.
- **Bots de IA:** siguen una línea de carrera optimizada con un perfil de velocidad físico (frenan donde toca). Adelantan por el hueco libre, mantienen la distancia lado a lado, aprovechan el rebufo, cometen errores humanos según su nivel y se recuperan si se quedan atascados.
- **ELO:** sistema multijugador por pares con factor K de calibración (48 → 32 → 24 → 16). Hay 7 divisiones (Bronce → Leyenda), cada una con subniveles III/II/I, una clasificación de 30 pilotos persistentes cuyo ELO también cambia, y un gráfico con tu evolución.
- **Personalización:** 5 autos (2 gratis y 3 que se compran con los créditos ganados), 16 colores más selector libre, 6 acabados (incluidos perla, cromo y carbono), color secundario, 5 llantas, color de llanta y de pinzas, decoraciones, número de carrera, 4 alerones, neón inferior y tintado de lunas. También hay puesta a punto: carga aerodinámica, reparto de frenada, desarrollo de marchas y dirección.
- **Gráficos:** carrocerías procedurales con superficies suaves, cielo físico, reflejos, sombras, bloom, 4 pistas con temática propia (costa, ciudad nocturna, montaña y desierto), 3 horas del día, lluvia, público, tribunas, semáforo de salida real, marcas de frenada y 4 cámaras (persecución cerca y lejos, capó y cabina).
- **Rendimiento:** calidad automática según el dispositivo, resolución dinámica cuando bajan los FPS, objetos instanciados, pools de partículas y física a paso fijo de 120 Hz.

## Controles

| | Teclado | Mando | Táctil |
|---|---|---|---|
| Acelerar | W / ↑ | RT | Pedal GAS (o aceleración automática) |
| Frenar / marcha atrás | S / ↓ | LT | Pedal FRENO |
| Girar | A D / ← → | Stick izq. | Botones, volante virtual o inclinación |
| Freno de mano | Espacio | A | Botón P |
| Cámara | C | Y | Botón de cámara |
| Mirar atrás | B | B | — |
| Reaparecer | R | X | Botón ↻ |
| Cambio manual | Q / E | LB / RB | — |
| Pausa | Esc / P | Start | Botón de pausa |

## Multijugador: cómo funciona

La conexión es directa entre navegadores (WebRTC con [PeerJS](https://peerjs.com)). El servidor público de PeerJS solo se usa para que los dos dispositivos se encuentren; durante la carrera no hay ningún servidor propio.

El anfitrión simula los bots, sincroniza el reloj para que la salida sea simultánea y reparte los resultados. Funciona en la mayoría de redes domésticas y móviles. En algunas redes corporativas, o detrás de un NAT estricto, la conexión directa puede fallar porque no hay servidor TURN configurado.

## Estructura

```
index.html          Interfaz (pantallas, HUD, controles táctiles)
css/style.css       Estilos y diseño adaptable
js/main.js          Aplicación: menús, garaje, ajustes, ranking, lobby, resultados
js/game.js          Carrera en curso: render, cámara, efectos, HUD, fantasma, red
js/physics.js       Física del vehículo y colisiones
js/ai.js            Pilotos de IA
js/raceSim.js       Simulación de carrera (vueltas, posiciones, daños)
js/trackData.js     Geometría de pista, línea ideal y perfil de velocidad
js/world.js         Escenario 3D por temática, cielo, clima
js/carModel.js      Modelos 3D procedurales y personalización
js/effects.js       Partículas, marcas de frenada, escombros
js/audio.js         Sonido sintetizado (motor, derrapes, choques, música)
js/input.js         Teclado, mando, táctil e inclinación
js/hud.js           Velocímetro, minimapa, torre de posiciones
js/elo.js           Sistema ELO y divisiones
js/net.js           Multijugador P2P
js/storage.js       Perfil y ajustes (localStorage)
```

El progreso (perfil, ELO, créditos, autos, ajustes y fantasmas) se guarda en el navegador.
