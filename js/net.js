// ============================================================================
// Multijugador P2P con WebRTC (PeerJS). El anfitrión crea una sala con un
// código de 5 letras; el amigo se une desde otro dispositivo con ese código
// o con el enlace de invitación. Topología en estrella: el anfitrión simula
// los bots, sincroniza el reloj y reenvía los estados de cada jugador.
// ============================================================================
const PEER_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const PREFIX = 'apexr-race-';

function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = PEER_URL; s.async = true;
    s.onload = () => res(window.Peer); s.onerror = () => rej(new Error('No se pudo cargar PeerJS'));
    document.head.appendChild(s);
  });
}
const code5 = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)]; return s; };

export class Net {
  constructor() {
    this.peer = null; this.conns = new Map(); this.host = null; this.isHost = false;
    this.handlers = {}; this.myId = null; this.code = null; this.offset = 0; this.rtt = 0;
    this.players = []; this.settings = null; this.connected = false;
  }
  on(t, fn) { this.handlers[t] = fn; }
  emit(t, ...a) { this.handlers[t] && this.handlers[t](...a); }
  now() { return performance.now() + this.offset; }

  async createRoom(me) {
    const Peer = await loadPeer();
    this.isHost = true;
    for (let attempt = 0; attempt < 4; attempt++) {
      this.code = code5();
      try {
        await new Promise((res, rej) => {
          this.peer = new Peer(PREFIX + this.code, { debug: 0 });
          this.peer.on('open', (id) => { this.myId = id; res(); });
          this.peer.on('error', (e) => { if (!this.connected) rej(e); else this.emit('error', e); });
        });
        break;
      } catch (e) {
        try { this.peer.destroy(); } catch { }
        if (e.type !== 'unavailable-id' || attempt === 3) throw e;
      }
    }
    this.connected = true;
    this.players = [{ id: this.myId, ...me, host: true, ready: true }];
    this.peer.on('connection', (c) => this.acceptConn(c));
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch { } });
    return this.code;
  }

  acceptConn(c) {
    c.on('open', () => {
      if (this.conns.size >= 3) { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); return; }
      this.conns.set(c.peer, c);
    });
    c.on('data', (m) => this.onHostData(c, m));
    c.on('close', () => {
      this.conns.delete(c.peer);
      this.players = this.players.filter(p => p.id !== c.peer);
      this.broadcastLobby(); this.emit('left', c.peer);
    });
  }

  onHostData(c, m) {
    switch (m.t) {
      case 'hello':
        if (!this.players.find(p => p.id === c.peer)) this.players.push({ id: c.peer, name: m.name, car: m.car, custom: m.custom, rating: m.rating, ready: false });
        this.broadcastLobby(); this.emit('lobby', this.players, this.settings);
        break;
      case 'ping': c.send({ t: 'pong', c: m.c, h: performance.now() }); break;
      case 'ready': { const p = this.players.find(p => p.id === c.peer); if (p) { p.ready = m.v; p.car = m.car ?? p.car; p.custom = m.custom ?? p.custom; } this.broadcastLobby(); this.emit('lobby', this.players, this.settings); break; }
      case 'st': this.emit('state', m); this.relay(m, c.peer); break;
      case 'fin': this.emit('finish', m); this.relay(m, c.peer); break;
      case 'evt': this.emit('evt', m); this.relay(m, c.peer); break;
      case 'emote': this.emit('emote', m); this.relay(m, c.peer); break;
    }
  }
  relay(m, except) { for (const [id, c] of this.conns) if (id !== except && c.open) c.send(m); }

  broadcastLobby() { this.sendAll({ t: 'lobby', players: this.players, settings: this.settings }); }
  setSettings(s) { this.settings = s; if (this.isHost) this.broadcastLobby(); }

  async joinRoom(code, me) {
    const Peer = await loadPeer();
    this.isHost = false; this.code = code.toUpperCase().trim();
    await new Promise((res, rej) => {
      this.peer = new Peer(undefined, { debug: 0 });
      this.peer.on('open', (id) => { this.myId = id; res(); });
      this.peer.on('error', rej);
    });
    await new Promise((res, rej) => {
      const c = this.peer.connect(PREFIX + this.code, { reliable: true });
      const to = setTimeout(() => rej(new Error('Tiempo de espera agotado. ¿Código correcto?')), 12000);
      this.peer.on('error', (e) => { clearTimeout(to); rej(e.type === 'peer-unavailable' ? new Error('Sala no encontrada') : e); });
      c.on('open', () => {
        clearTimeout(to); this.host = c; this.connected = true;
        c.send({ t: 'hello', ...me });
        this.syncClock();
        res();
      });
      c.on('data', (m) => this.onClientData(m));
      c.on('close', () => { this.connected = false; this.emit('hostLeft'); });
    });
  }

  syncClock() {
    let samples = [];
    const ping = () => { if (this.host?.open) this.host.send({ t: 'ping', c: performance.now() }); };
    this._pong = (m) => {
      const now = performance.now(); const rtt = now - m.c;
      samples.push({ rtt, off: m.h + rtt / 2 - now });
      samples.sort((a, b) => a.rtt - b.rtt);
      this.offset = samples[0].off; this.rtt = samples[0].rtt;
      if (samples.length < 6) setTimeout(ping, 120);
    };
    ping();
    clearInterval(this._clockInt);
    this._clockInt = setInterval(() => { samples = samples.slice(0, 3); ping(); }, 5000);
  }

  onClientData(m) {
    switch (m.t) {
      case 'pong': this._pong && this._pong(m); break;
      case 'lobby': this.players = m.players; this.settings = m.settings; this.emit('lobby', m.players, m.settings); break;
      case 'start': this.emit('start', m); break;
      case 'st': this.emit('state', m); break;
      case 'bots': this.emit('bots', m); break;
      case 'fin': this.emit('finish', m); break;
      case 'res': this.emit('results', m); break;
      case 'evt': this.emit('evt', m); break;
      case 'emote': this.emit('emote', m); break;
      case 'back': this.emit('backToLobby', m); break;
      case 'full': this.emit('error', new Error('La sala está llena')); break;
    }
  }

  send(m) { if (this.isHost) this.sendAll(m); else if (this.host?.open) this.host.send(m); }
  sendAll(m) { for (const c of this.conns.values()) if (c.open) c.send(m); }
  setReady(v, car, custom) { if (!this.isHost) this.host?.send({ t: 'ready', v, car, custom }); }

  leave() {
    clearInterval(this._clockInt);
    try { for (const c of this.conns.values()) c.close(); } catch { }
    try { this.host?.close(); } catch { }
    try { this.peer?.destroy(); } catch { }
    this.peer = null; this.conns.clear(); this.host = null; this.connected = false; this.players = []; this.isHost = false;
  }
}
