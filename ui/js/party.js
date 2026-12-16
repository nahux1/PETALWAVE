// escuchar juntos: una sala con código; el anfitrión elige la música y los demás escuchan lo mismo, sincronizado,
// cada uno en su casa, con chat y pedidos de canciones.
// - las PCs/celulares se conectan directo entre sí (WebRTC). Para presentarse usan ntfy.sh (servicio gratis de
//   mensajes), con los mensajes cifrados (AES-GCM) con el código de la sala: ntfy no puede leer nada.
// - cada uno escucha la canción desde YouTube Music en su propio Petalwave (no se reenvía audio).
import { P, api, bus, toast, modal, esc, prompt2, $, isRemote, isCast, ctxMenu, local, norm } from './core.js';
import { T, remoteTrack, plOp } from './data.js';
import { fireworks, countdown, season, specialDay, setRoomSnow } from './fiestas.js';
import { setFxOverride, currentFx } from './bgfx.js';
import { REACTS, PICKER, icon, emojify, plain } from './pwemoji.js';
import { lockSfx } from './sfx.js';
import { okAv, myAvatar, myMini, avatarHtml } from './profile.js';
import { receiveComment } from './tcomments.js';
import { myPk } from './gifts.js';
import { addCard, paintCards } from './homecards.js';
import { engine } from './audio.js';
import * as player from './player.js';

const NTFY = 'https://ntfy.sh/';
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let party = null;   // { role, code, me, name, key, topic, es, peers: Map, members: Map, chat: [] }

// ---------- cifrado y señal ----------
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(code) {
  const raw = new TextEncoder().encode('petalwave-party:' + code.toUpperCase());
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  const topic = 'pw' + [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode('k:' + b64(h))), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { topic, key };
}
async function seal(obj, key = party.key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length); out.set(iv); out.set(ct, iv.length);
  return b64(out);
}
async function open(s, key = party && party.key) {
  try { const u = unb64(s); const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12)); return JSON.parse(new TextDecoder().decode(pt)); } catch { return null; }
}
const signal = async (obj) => fetch(NTFY + party.topic, { method: 'POST', body: await seal(obj), headers: { Cache: 'no', Firewall: 'no' } });
function listen(onMsg) {
  const es = new EventSource(NTFY + party.topic + '/sse');
  es.onmessage = async (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.event !== 'message' || !m.message) return; const o = await open(m.message); if (o) onMsg(o); };
  return es;
}
const waitIce = (pc) => new Promise((ok) => {
  if (pc.iceGatheringState === 'complete') return ok();
  const t = setTimeout(ok, 2500);
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } });
});

// ---------- sala ----------
const code6 = () => { const r = crypto.getRandomValues(new Uint8Array(8)); return [...r].map((b) => ALPHA[b % ALPHA.length]).join('').replace(/^(.{4})/, '$1-'); };
const rid = () => b64(crypto.getRandomValues(new Uint8Array(6))).replace(/[^\w]/g, 'x');
// id fijo de este Petalwave en las salas: así el anfitrión puede bloquear a alguien aunque se cambie el nombre
function myUid() { let u = P.get('partyUid'); if (!/^[\w]{12,40}$/.test(u || '')) { u = (rid() + rid()).replace(/[^\w]/g, 'x'); P.set('partyUid', u); } return u; }
export const inParty = () => !!party;
export const partyRole = () => party && party.role;

async function askName() {
  let n = P.get('partyName');
  if (!n) { n = await prompt2('Escuchar juntos', '¿Cómo te llamás? (lo ven los demás)', ''); if (!n) return null; n = n.trim().slice(0, 24); P.set('partyName', n); }
  return n;
}

export async function createParty(pub = false, fixed = null) {
  const name = await askName(); if (!name) return;
  const code = fixed && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(fixed.code || '') ? fixed.code : code6();
  const roomName = fixed && fixed.name ? String(fixed.name).trim().slice(0, 30) : '';
  party = { role: 'host', code, roomName, me: 'h' + rid(), name, peers: new Map(), members: new Map(), chat: [], banned: [], public: !!pub, ...extrasInit(), ...(await derive(code)) };
  if (roomName) saveRoom({ code, name: roomName, mine: true });
  if (myAvatar()) party.avatars.set(name, myAvatar());
  hostTrack = '';
  setTimeout(onHostTrack, 0);
  party.members.set(party.me, name);
  party.es = listen(onHostSignal);
  renderPanel();
  sysMsg(pub ? `sala pública creada: aparece en la lista de conectados de Petalwave (código ${code})` : `sala privada creada: pasales el código ${code} a tus amigos`);
  if (pub) { if (P.get('partyOnline') !== true) P.set('partyOnline', true); lobbyApply(); }
  lobbySoon();
  shareBg(false);
  toast('👥 sala creada', { sub: 'código ' + code + ' · lo que pongas lo escuchan todos', ms: 4000 });
}

async function onHostSignal(m) {
  if (!party || party.role !== 'host' || m.t !== 'offer' || !m.from || party.peers.has(m.from)) return;
  if (party.peers.size >= 12) return;
  const uid = String(m.uid || '').slice(0, 40), name = String(m.name || 'alguien').slice(0, 24);
  if (isBanned(uid, name)) { signal({ t: 'banned', to: m.from }); return; }
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const peer = { pc, ch: null, name, uid };
  party.peers.set(m.from, peer);
  pc.ondatachannel = (e) => { peer.ch = e.channel; wire(m.from, peer); };
  pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) dropPeer(m.from); };
  await pc.setRemoteDescription(m.sdp);
  await pc.setLocalDescription(await pc.createAnswer());
  await waitIce(pc);
  await signal({ t: 'answer', to: m.from, sdp: pc.localDescription });
}

export async function joinParty(code, opts = {}) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})/, '$1-');
  if (code.length !== 9) return toast('el código tiene 8 letras y números (como ABCD-1234)', { kind: 'warn' });
  const name = await askName(); if (!name) return;
  lockSfx(true);
  party = { role: 'guest', code, me: 'g' + rid(), name, peers: new Map(), members: new Map(), chat: [], ...extrasInit(), ...(await derive(code)) };
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const host = { pc, ch: pc.createDataChannel('party', { ordered: true }), name: 'anfitrión' };
  party.peers.set('host', host);
  wire('host', host);
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { toast('no se pudo conectar directo con la sala', { kind: 'err', sub: 'algunas redes (de empresas, datos móviles) lo bloquean; probá con otra WiFi' }); leaveParty(true); } };
  let answered = false;
  party.es = listen(async (m) => {
    if (m.t === 'answer' && m.to === party.me && !answered) { answered = true; await pc.setRemoteDescription(m.sdp); }
    if (m.t === 'banned' && m.to === party.me && !answered) { answered = true; toast('el anfitrión te bloqueó de esta sala', { kind: 'warn', sub: 'no podés volver a entrar' }); leaveParty(true); }
  });
  renderPanel();
  sysMsg('buscando la sala ' + code + '…');
  await new Promise((r) => setTimeout(r, 1200));   // que la suscripción quede abierta antes de llamar
  await pc.setLocalDescription(await pc.createOffer());
  await waitIce(pc);
  await signal({ t: 'offer', from: party.me, name, uid: myUid(), sdp: pc.localDescription });
  if (opts.genre) party.genre = opts.genre.id;
  setTimeout(() => {
    if (!party || party.role !== 'guest' || answered || party.code !== code) return;
    if (opts.genre) { leaveParty(true); openGenre(opts.genre, code); return; }   // sala abierta vacía: la abrís vos
    toast('no encontré esa sala', { kind: 'err', sub: '¿el código está bien? ¿el que la creó sigue con Petalwave abierto?' }); leaveParty(true);
  }, opts.genre ? 9000 : 25000);
}

function wire(id, peer) {
  const ch = peer.ch;
  ch.onopen = () => {
    if (!party) return;
    if (party.role === 'guest') { send(ch, { t: 'join', name: party.name, av: myAvatar() || undefined }); if (myAvatar()) party.avatars.set(party.name, myAvatar()); party.es && party.es.close(); party.es = null; sysMsg('conectado a la sala ✓ · el anfitrión elige la música'); }
    else { party.members.set(id, peer.name); send(ch, { t: 'welcome', members: [...party.members.values()], chat: party.chat.slice(-30).map((x) => (x.img ? { who: x.who, text: '🖼 imagen' } : x)), room: party.roomName || '', host: party.name, karaoke: !!party.karaoke, genre: party.genre || '', game: !!(party.game && party.game.on), guessOpen: !!(party.game && party.game.on && party.game.cur && !party.game.cur.solved), rate: !!(party.rate && party.rate.on) }); send(ch, { t: 'reqs', on: P.get('partyReqs') !== false }); if (party.roomBg && party.roomBg.k !== 'none') send(ch, { t: 'bg', ...party.roomBg }); send(ch, sceneMsg()); hostNp(ch); broadcastMembers(); sysMsg(peer.name + ' entró', true); }
    renderPanel();
  };
  ch.onclose = () => { if (party && party.role === 'host') dropPeer(id); else if (party && party.genre) genreClosed(); else if (party) { toast('se cerró la sala', { kind: 'warn' }); leaveParty(true); } };
  ch.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onPeer(id, peer, m); };
}
const send = (ch, o) => { try { if (ch && ch.readyState === 'open') ch.send(JSON.stringify(o)); } catch {} };
const toAll = (o, except) => { if (!party) return; for (const [id, p] of party.peers) if (id !== except) send(p.ch, o); };
function dropPeer(id) {
  if (!party) return;
  const p = party.peers.get(id); if (!p) return;
  party.peers.delete(id);
  try { p.pc.close(); } catch {}
  if (party.members.has(id)) { party.members.delete(id); if (!p.kicked) sysMsg(p.name + ' se fue', true); broadcastMembers(); }
  renderPanel();
}
const broadcastMembers = () => { toAll({ t: 'members', members: [...party.members.values()] }); lobbySoon(); };

// ---------- expulsar y bloquear (solo el anfitrión) ----------
// expulsar: lo saca, puede volver con el código. Bloquear: no puede volver a esta sala (por su Petalwave y por su nombre)
const isBanned = (uid, name) => !!party && (party.banned || []).some((b) => (uid && b.uid === uid) || b.name.toLowerCase() === String(name || '').toLowerCase());
function kick(id, ban) {
  if (!party || party.role !== 'host') return;
  const p = party.peers.get(id); if (!p || p.kicked) return;
  p.kicked = true;
  if (ban) party.banned.push({ uid: p.uid || '', name: p.name });
  send(p.ch, { t: 'kicked', ban: !!ban });
  if (party.pending) { party.pending = party.pending.filter((r) => r.pid !== id); renderReqs(); }
  sysMsg(`${p.name} ${ban ? 'fue bloqueado' : 'fue expulsado'} por el anfitrión`, true);
  setTimeout(() => dropPeer(id), 400);   // que le llegue el aviso antes de cortar
}
async function askBan(id) {
  const p = party && party.peers.get(id); if (!p) return;
  const r = await modal({
    title: '⛔ bloquear a ' + p.name,
    html: `<p>Lo saca de la sala y no puede volver a entrar mientras la sala esté abierta.</p><p class="m">Si solo querés sacarlo un rato, usá <b>expulsar</b>: puede volver con el código.</p>`,
    actions: [{ label: 'cancelar', value: null }, { label: 'bloquear', primary: true, value: 'ban' }],
  });
  if (r === 'ban') kick(id, true);
}
function unban(i) {
  if (!party || !party.banned || !party.banned[i]) return;
  const [b] = party.banned.splice(i, 1);
  sysMsg(b.name + ' ya puede volver a entrar');
  renderPanel();
}

// ---------- mensajes ----------
async function onPeer(id, peer, m) {
  if (!party) return;
  if (party.role === 'host') {
    if (m.t === 'join') { peer.name = String(m.name || peer.name).slice(0, 24); if (isBanned(peer.uid, peer.name)) { peer.kicked = true; send(peer.ch, { t: 'kicked', ban: true }); setTimeout(() => dropPeer(id), 400); return; } party.members.set(id, peer.name);
      if (okAv(m.av)) { party.avatars.set(peer.name, m.av); toAll({ t: 'av', name: peer.name, av: m.av }, id); }
      for (const [n, av] of party.avatars) if (n !== peer.name) send(peer.ch, { t: 'av', name: n, av });
      broadcastMembers(); renderPanel(); }
    if (m.t === 'av') { if (Date.now() - (peer.avAt || 0) < 3000) return; peer.avAt = Date.now(); if (okAv(m.av)) party.avatars.set(peer.name, m.av); else party.avatars.delete(peer.name); toAll({ t: 'av', name: peer.name, av: okAv(m.av) ? m.av : '' }, id); renderPanel(); }
    if (m.t === 'chat') { if (guessHit(id, peer.name, m.text)) return; chat(peer.name, m.text, true); }
    if (m.t === 'react') { const e = String(m.e || ''); if (!REACTS.includes(e) || Date.now() - (peer.reactAt || 0) < 350) return; peer.reactAt = Date.now(); react(peer.name, e, id); }
    if (m.t === 'rate') rateVote(id, +m.s);
    if (m.t === 'bentry') battleEntry(id, peer.name, String(m.q || '').slice(0, 120).trim());
    if (m.t === 'bvote') battleVote(id, String(m.pick || ''));
    if (m.t === 'tc' && /^[\w-]{11}$/.test(m.v || '') && Date.now() - (peer.tcAt || 0) > 3000) { peer.tcAt = Date.now(); const c = { t: 'tc', who: peer.name, v: m.v, s: +m.s || 0, text: String(m.text || '').slice(0, 140) }; receiveComment(c); toAll(c, id); }
    if (m.t === 'req') ask(id, peer.name, { kind: 'song', q: String(m.q || '').slice(0, 120).trim() });
    if (m.t === 'cmd') ask(id, peer.name, { kind: String(m.c || '') });
    if (m.t === 'nick') {
      const n = String(m.name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
      if (!n || n === peer.name || Date.now() - (peer.nickAt || 0) < 4000) return;
      peer.nickAt = Date.now();
      if (isBanned('', n)) return;   // no puede tomar el nombre de alguien bloqueado
      const old = peer.name; peer.name = n; party.members.set(id, n); moveAv(old, n); broadcastMembers();
      sysMsg(`${old} ahora se llama ${n}`, true); renderPanel(); return;
    }
    if (m.t === 'img' && okImg(m.data) && Date.now() - (peer.imgAt || 0) > 3000) { peer.imgAt = Date.now(); chatImg(peer.name, m.data); }
    return;
  }
  if (m.t === 'welcome') {
    party.members = new Map(m.members.map((n, i) => [i, n])); party.chat = (m.chat || []).slice(-30);
    party.roomName = String(m.room || '').slice(0, 30);
    if (m.genre) party.genre = String(m.genre).slice(0, 20);
    saveRoom({ code: party.code, name: party.roomName || 'sala de ' + String(m.host || m.members[0] || 'un amigo').slice(0, 24), mine: false });
    if (m.karaoke) setKaraoke(true);
    if (m.game) { setGuessMode(true); if (m.guessOpen) setGuessHidden(true); }
    if (m.rate) party.rate.on = true;
    renderPanel();
  }
  if (m.t === 'react') floatReact(String(m.who || ''), String(m.e || ''));
  if (m.t === 'av') { const n = String(m.name || '').slice(0, 24); if (n) { if (okAv(m.av)) party.avatars.set(n, m.av); else party.avatars.delete(n); renderPanel(); } }
  if (m.t === 'scene') { party.scene = { fx: String(m.fx || ''), snow: !!m.snow, on: m.on !== false }; applyScene(); }
  if (m.t === 'fx') onFx(m);
  if (m.t === 'handoff') party.handoff = { to: String(m.to || '').slice(0, 24) };
  if (m.t === 'tc') receiveComment(m);
  if (m.t === 'battle') {
    if (m.phase === 'collect') { party.battleCollect = true; party.battleView = null; }
    if (m.phase === 'vote') { party.battleCollect = false; party.battleView = m; party.myVote = ''; }
    if (m.phase === 'done') { party.battleCollect = false; party.battleView = null; party.myVote = ''; }
    if ('playing' in m) party.battlePlaying = String(m.playing || '');
    renderPanel();
  }
  if (m.t === 'karaoke') { setKaraoke(!!m.on); sysMsg(m.on ? '🎤 karaoke: el anfitrión abrió la letra para todos' : '🎤 karaoke apagado'); }
  if (m.t === 'game') { if (m.scores && typeof m.scores === 'object') party.game.scores = Object.fromEntries(Object.entries(m.scores).slice(0, 20).map(([k, v]) => [String(k).slice(0, 24), +v || 0])); if ('on' in m) setGuessMode(!!m.on); if (m.round) setGuessHidden(true); if (m.reveal) setGuessHidden(false); renderPanel(); }
  if (m.t === 'rate') { if ('on' in m) party.rate.on = !!m.on; if (m.reset) party.rate.mine = 0; renderPanel(); }
  if (m.t === 'members') { party.members = new Map(m.members.map((n, i) => [i, n])); renderPanel(); }
  if (m.t === 'chat') {
    const img = okImg(m.img) ? m.img : '';
    const kind = m.kind === 'cmd' ? 'cmd' : undefined;
    pushChat({ who: m.who, text: m.text, sys: m.sys, img, kind }); renderChat();
    if (m.sys) { if (kind) notify('cmd', '', m.text); }
    else if (m.who !== party.name) notify(img ? 'img' : 'msg', m.who, img ? 'mandó una imagen' : m.text);
  }
  if (m.t === 'reqs') { party.reqsOff = m.on === false; renderPanel(); }
  if (m.t === 'bg') {
    const k = String(m.k || ''), first = !party.roomBg;
    if (k === 'img' ? !okImg(m.data) : !BGS[k]) return;
    party.roomBg = k === 'img' ? { k, data: m.data } : { k };
    const el = $('#party'); if (el) applyBg(el);
    if (!first) sysMsg('🎨 el anfitrión cambió el fondo de la sala' + (P.get('partyBgMine') === true ? ' (estás viendo el tuyo: ⚙ → fondo)' : ''));
  }
  if (m.t === 'np') follow(m);
  if (m.t === 'kicked') {
    toast(m.ban ? 'el anfitrión te bloqueó de la sala' : 'el anfitrión te sacó de la sala', { kind: 'warn', sub: m.ban ? 'no podés volver a entrar a esta sala' : 'podés volver a entrar con el código' });
    leaveParty(true);
  }
}

// el anfitrión cuenta qué suena (al cambiar y cada 5 s)
function npMsg() {
  const t = player.current();
  if (!t) return { t: 'np', ytId: '' };
  // las online guardadas de antes pueden no tener ytId: sale del id (yt_XXXXXXXXXXX)
  const ytId = t.ytId || (isRemote(t.id) ? t.id.slice(3) : '');
  return { t: 'np', ytId, cast: isCast(t.id), title: t.title, artist: t.artist || '', dur: t.duration || engine.duration || 0, pos: engine.time || 0, playing: !engine.paused, by: (party && party.by.get(t.id)) || (party && party.role === 'host' ? party.name : '') };
}
const hostNp = (ch) => send(ch, npMsg());

// canciones del anfitrión sin ytId (archivos de su PC sin la etiqueta de YouTube): se buscan en YouTube Music
// por título y artista, una sola vez por canción
const found = new Map();   // «título — artista» → Promise<videoId | ''>
function lookup(m) {
  const k = (m.title + ' — ' + (m.artist || '')).toLowerCase();
  if (!found.has(k)) {
    found.set(k, (async () => {
      try {
        const j = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent((m.title + ' ' + (m.artist || '')).trim()));
        const its = (j.items || []).filter((x) => x.videoId);
        // la de duración parecida (la misma versión), si no la primera
        const it = its.find((x) => m.dur && x.duration && Math.abs(x.duration - m.dur) <= 8) || its[0];
        if (!it) return '';
        if (!T('yt_' + it.videoId)) remoteTrack(it);
        return it.videoId;
      } catch { found.delete(k); return ''; }   // sin conexión: se vuelve a probar con el próximo aviso
    })());
    if (found.size > 200) found.delete(found.keys().next().value);
  }
  return found.get(k);
}

// ¿lo que suena acá es esa canción? (start() cambia la online por el archivo si la tenés en la biblioteca)
const isCur = (yt) => { const c = player.current(); return !!c && (c.id === 'yt_' + yt || c.ytId === yt); };
// la canción ya cargó lo suficiente como para poder adelantarla
// (en Android suena el reproductor nativo: cargó cuando el servicio ya avisó la duración y no está esperando datos)
const loaded = () => (engine.native
  ? !!(engine.track && engine._metaFor === engine.track.id && engine.st && !engine.st.buffering)
  : !!(engine.active && engine.active.el && engine.active.el.readyState >= 1 && isFinite(engine.active.el.duration)));
let last = null;        // último aviso del anfitrión: { m, yt, at }
let following = 0;      // para que una búsqueda vieja no pise un aviso nuevo
let syncT = 0;
const want = () => (last.m.pos || 0) + 0.4 + (last.m.playing ? (Date.now() - last.at) / 1000 : 0);   // + lo que tardó el mensaje
function syncNow() {
  if (!party || !last || !isCur(last.yt)) return;
  if (last.m.playing === engine.paused) player.toggle();
  if (last.m.playing && Math.abs(engine.time - want()) > 2.5) engine.seek(want());
}
// al cambiar de canción: esperar a que cargue (yt-dlp tarda unos segundos la primera vez) y recién ahí sincronizar
function syncWhenLoaded() {
  clearInterval(syncT);
  const t0 = Date.now();
  syncT = setInterval(() => {
    if (!party || !last || !isCur(last.yt) || Date.now() - t0 > 30000) return clearInterval(syncT);
    if (!loaded()) return;
    clearInterval(syncT);
    syncNow();
  }, 300);
}

let warnedLocal = '';
async function follow(m) {
  const seq = ++following, at = Date.now();
  party.npText = m.title ? `♪ ${m.title} — ${m.artist}${m.by ? ' · la puso ' + String(m.by).slice(0, 24) : ''}` : 'el anfitrión no está reproduciendo nada';
  const box = $('#partyNp'); if (box) box.textContent = party.guessHidden ? '🎮 ¿qué canción es? escribí el nombre en el chat' : party.npText;
  if (!m.title && !m.ytId) return;
  const warn = (sub) => { if (warnedLocal !== m.title) { warnedLocal = m.title; toast('no se puede escuchar esta juntos', { sub, kind: 'warn' }); } };
  if (m.cast) return warn('«' + m.title + '» es una radio o un podcast del anfitrión');
  let yt = m.ytId;
  if (!yt) {
    yt = await lookup(m);
    if (seq !== following || !party) return;
    if (!yt) return warn('«' + m.title + '» es un archivo de la PC del anfitrión y no la encontré en YouTube Music');
  }
  const id = 'yt_' + yt;
  if (!T(id)) remoteTrack({ videoId: yt, title: m.title, artists: [m.artist], duration: m.dur });
  last = { m, yt, at };
  notePlayed(id);
  if (!isCur(yt)) { player.playList([id], 0); syncWhenLoaded(); return; }
  if (loaded()) syncNow();   // si todavía está cargando, la sincroniza syncWhenLoaded
}

// ---------- imágenes y emojis ----------
// solo imágenes de verdad, en data: base64 y chicas (un mensaje del canal no puede pasar de 256 KB)
const IMG_MAX = 230000;
const okImg = (d) => typeof d === 'string' && d.length <= IMG_MAX && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(d);
const readUrl = (f) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(f); });
// la imagen se achica (lado mayor 1000 px, JPEG) hasta que entre; los GIF chicos van tal cual (para que se muevan)
async function imgData(f) {
  if (!f || !/^image\//.test(f.type)) throw new Error('eso no es una imagen');
  if (f.type === 'image/gif' && f.size <= 190000) { const d = await readUrl(f); if (okImg(d)) return d; }
  const bmp = await createImageBitmap(f);
  for (const side of [1000, 800, 600, 420]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    for (const q of [0.82, 0.68, 0.52]) { const d = cv.toDataURL('image/jpeg', q); if (okImg(d)) return d; }
  }
  throw new Error('la imagen es demasiado grande');
}
let imgAt = 0;
async function sendImage(f) {
  if (!party) return;
  if (Date.now() - imgAt < 3000) return toast('esperá un momento entre imagen e imagen');
  let d; try { d = await imgData(f); } catch (e) { return toast(e.message, { kind: 'warn' }); }
  imgAt = Date.now();
  if (party.role === 'host') chatImg(party.name, d);
  else { send(party.peers.get('host').ch, { t: 'img', data: d }); pushChat({ who: party.name, text: '', img: d }); renderChat(); }
}
function chatImg(who, d) {
  pushChat({ who, text: '', img: d }); renderChat();
  if (party.role === 'host') toAll({ t: 'chat', who, text: '🖼 imagen', img: d });
  if (who !== party.name) notify('img', who, 'mandó una imagen');
}
// el chat guarda los últimos 200 mensajes (las imágenes ocupan memoria)
function pushChat(m) { party.chat.push(m); if (party.chat.length > 200) party.chat.splice(0, party.chat.length - 200); }

function chat(who, text, relay) {
  text = String(text || '').trim().slice(0, 300); if (!text) return;
  const msg = { t: 'chat', who, text };
  pushChat({ who, text }); renderChat();
  if (party.role === 'host') toAll(msg);
  if (who !== party.name) notify('msg', who, text);
  void relay;
}
function sysMsg(text, share, kind) {
  if (!party) return;
  pushChat({ who: '', text, sys: true, kind }); renderChat();
  if (share && party.role === 'host') toAll({ t: 'chat', who: '', text, sys: true, kind });
}
// avisos: un mensaje (💬, una nota), una imagen (🖼) o un pedido/comando (⚡, dos notas que suben) suenan y se ven distinto.
// El sonido va siempre (se apaga en ⚙ → sonidos de aviso); el cartel, solo si el chat está achicado o la ventana no está a la vista
let ac = null, beepAt = 0;
function beep(kind) {
  if (P.get('partySounds') === false || Date.now() - beepAt < 350) return;
  beepAt = Date.now();
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume().catch(() => {});
    const t = ac.currentTime + 0.01;
    const notes = kind === 'cmd' ? [[660, 0], [990, 0.11]] : kind === 'img' ? [[880, 0], [880, 0.09]] : [[784, 0]];
    for (const [f, d] of notes) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = kind === 'cmd' ? 'triangle' : 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.09, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22);
      o.connect(g); g.connect(ac.destination); o.start(t + d); o.stop(t + d + 0.25);
    }
  } catch {}
}
function notify(kind, who, text) {
  beep(kind);
  const el = $('#party');
  if (el && !el.classList.contains('min') && !document.hidden && document.hasFocus()) return;
  const ic = kind === 'cmd' ? '⚡ ' : kind === 'img' ? '🖼 ' : '💬 ';
  toast(ic + (who || 'sala'), { sub: plain(text).slice(0, 140), ms: kind === 'cmd' ? 5000 : 3000, kind: kind === 'cmd' ? 'warn' : undefined });
}

// pedidos: el anfitrión busca en YouTube Music y la pone después de la actual
// links: YouTube y YouTube Music (watch?v=, youtu.be/, shorts/, live/, embed/); devuelve el videoId o null
function ytLink(q) {
  if (!/^(https?:\/\/)?([\w-]+\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(q)) return null;
  const m = /(?:youtu\.be\/|[?&]v=|\/(?:shorts|live|embed)\/)([A-Za-z0-9_-]{11})/.exec(q);
  return m ? m[1] : null;
}
const isUrl = (q) => /^(https?:\/\/|www\.)\S+$/i.test(q);
// el invitado manda el link corto (los de compartir traen parámetros largos y el pedido se corta en 120 letras)
const shortReq = (q) => { const id = ytLink(q); return id ? 'https://youtu.be/' + id : q; };

// mensaje privado de la sala: solo lo ve esa persona (pid = su id; sin pid, es el propio anfitrión)
function tell(pid, text) {
  if (!party) return;
  if (!pid || pid === party.me) return sysMsg(text, false, 'cmd');
  const p = party.peers.get(pid); if (p) send(p.ch, { t: 'chat', who: '', text, sys: true, kind: 'cmd' });
}

// pedido de canción: los errores se le cuentan solo al que pidió; que se agregó lo ven todos (cambia lo que van a escuchar)
async function request(who, q, pid) {
  q = String(q || '').trim();
  if (!q) return;
  try {
    let it = null;
    const id = ytLink(q);
    if (id) {
      const j = await api.get('/api/ytm/songs?ids=' + id);
      it = (j.tracks || j.items || []).find((x) => x.videoId === id && x.title && x.available !== false) || null;
      if (!it) { tell(pid, 'ese link de YouTube no existe o no se puede escuchar'); return; }
    } else if (isUrl(q)) {
      tell(pid, 'ese link no es de YouTube: se puede pedir con un link de YouTube o YouTube Music, o con el nombre de la canción'); return;
    } else {
      const j = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(q));
      it = (j.items || []).find((x) => x.videoId);
      if (!it) { tell(pid, `no encontré «${q}»`); return; }
    }
    const t = T('yt_' + it.videoId) || remoteTrack(it);
    party.by.set(t.id, who);
    player.playNext([t.id]);
    sysMsg(`🎵 «${t.title}» — ${t.artist}: suena después de esta`, true, 'cmd');
  } catch { tell(pid, `no pude buscar «${q}»`); }
}

// ---------- comandos ----------
// lo que se puede escribir en el chat (/ayuda muestra la lista). El anfitrión los hace al instante;
// los de los invitados le llegan como pedidos y él decide si los acepta (o los acepta todos solos, si lo eligió)
const CMDS = [
  { re: /^\/(pedir|pido|p)\s+(.+)/i, kind: 'song', help: '/pedir canción o link — la pone después de la que suena' },
  { re: /^\/(saltar|siguiente|skip|next)$/i, kind: 'skip', help: '/saltar — pasa a la siguiente' },
  { re: /^\/(anterior|prev|volver)$/i, kind: 'prev', help: '/anterior — vuelve a la anterior' },
  { re: /^\/(pausa|pausar|pause)$/i, kind: 'pause', help: '/pausa — pausa la música' },
  { re: /^\/(play|seguir|reanudar|dale)$/i, kind: 'play', help: '/play — la música sigue' },
  { re: /^\/(adivina|adiviná|juego)$/i, kind: 'game', help: '/adivina — juego: adiviná la canción (anfitrión)' },
  { re: /^\/(calificar|estrellas|rating)$/i, kind: 'rate', help: '/calificar — ronda de estrellas (anfitrión)' },
  { re: /^\/(karaoke|letra)$/i, kind: 'karaoke', help: '/karaoke — la letra para todos (anfitrión)' },
  { re: /^\/(puntos|tabla)$/i, kind: 'score', help: '/puntos — tabla del juego' },
  { re: /^\/(fuegos|fuego)$/i, kind: 'fw', help: '/fuegos — fuegos artificiales para todos' },
  { re: /^\/(batalla|battle)$/i, kind: 'battle', help: '/batalla — batalla de canciones (anfitrión)' },
  { re: /^\/(b|entro|competir)\s+(.+)/i, kind: 'bentry', help: '/b canción — mandar tu canción a la batalla' },
  { re: /^\/(ayuda|comandos|help|\?)$/i, kind: 'help', help: '/ayuda — muestra esta lista' },
];
const CMD_TXT = { skip: 'saltar la canción', prev: 'volver a la anterior', pause: 'pausar la música', play: 'que la música siga' };
const KINDS = ['song', 'skip', 'prev', 'pause', 'play'];
function parseCmd(text) {
  for (const c of CMDS) { const m = c.re.exec(text); if (m) return { kind: c.kind, q: c.kind === 'song' || c.kind === 'bentry' ? m[2].trim() : '' }; }
  return /^\/\S/.test(text) ? { kind: 'unknown' } : null;
}
const label = (c) => (c.kind === 'song' ? `«${c.q}»` : CMD_TXT[c.kind]);
function showHelp() {
  const host = party.role === 'host';
  sysMsg('comandos: ' + CMDS.map((c) => c.help).join(' · ') + (host ? '' : ' · los pedidos los acepta el anfitrión y la respuesta te llega solo a vos'));
}

// el anfitrión hace el comando (suyo, o de un invitado que aceptó)
// (los comandos no se anuncian a toda la sala: el cambio en la música ya lo ven todos)
async function runCmd(who, c, pid) {
  if (c.kind === 'song') return request(who, c.q, pid);
  if (c.kind === 'skip') player.next();
  else if (c.kind === 'prev') player.prev();
  else if (c.kind === 'pause') { if (!engine.paused) await player.toggle(); }
  else if (c.kind === 'play') { if (engine.paused) await player.toggle(); }
  else return;
  if (pid && pid !== party.me) sysMsg(`${who}: ${CMD_TXT[c.kind]} ✓`, false, 'cmd');   // el anfitrión anota qué aceptó
}

// pedidos de los invitados: esperan a que el anfitrión los acepte o no.
// Son privados: el pedido, si se aceptó o no, solo lo ven el que pidió y el anfitrión (no toda la sala)
let reqN = 0;
function ask(pid, who, c) {
  if (!party || party.role !== 'host' || !KINDS.includes(c.kind) || (c.kind === 'song' && !c.q)) return;
  if (P.get('partyReqs') === false) return tell(pid, `el anfitrión desactivó los pedidos: no se mandó ${label(c)}`);
  if (P.get('partyAuto') === true) { tell(pid, `el anfitrión aceptó tu pedido: ${label(c)} ✓`); return runCmd(who, c, pid); }
  const list = party.pending || (party.pending = []);
  if (list.some((p) => p.pid === pid && p.c.kind === c.kind && p.c.q === c.q)) return;   // ya lo pidió
  if (list.length >= 20 || list.filter((p) => p.pid === pid).length >= 5) return tell(pid, 'tenés muchos pedidos esperando: esperá a que el anfitrión responda');
  list.push({ id: ++reqN, pid, who, c });
  tell(pid, `tu pedido le llegó al anfitrión: ${label(c)} · esperá a que lo acepte`);
  renderReqs();
  notify('cmd', who, 'pide ' + label(c) + ' · aceptalo o no en el chat de la sala');
}
function decide(id, ok) {
  if (!party || !party.pending) return;
  const i = party.pending.findIndex((p) => p.id === id); if (i < 0) return;
  const [p] = party.pending.splice(i, 1);
  renderReqs();
  if (ok) { tell(p.pid, `el anfitrión aceptó tu pedido: ${label(p.c)} ✓`); runCmd(p.who, p.c, p.pid); }
  else { tell(p.pid, `el anfitrión no aceptó tu pedido: ${label(p.c)}`); sysMsg(`no aceptaste lo que pidió ${p.who}: ${label(p.c)}`, false, 'cmd'); }
}
function renderReqs() {
  const box = $('#partyReqs'); if (!box || !party) return;
  const list = party.pending || [];
  box.innerHTML = list.map((p) => `<div class="preq"><span>${whoTag(p.who)} pide ${esc(label(p.c))}</span><button class="ico ok" data-ok="${p.id}" title="aceptar">✓</button><button class="ico no" data-no="${p.id}" title="no aceptar">✕</button></div>`).join('');
  box.hidden = !list.length;
}

export function leaveParty(quiet) {
  if (!party) return;
  if (party.role === 'host') toAll({ t: 'chat', who: '', text: 'el anfitrión cerró la sala', sys: true });
  for (const p of party.peers.values()) { try { p.ch && p.ch.close(); } catch {} try { p.pc.close(); } catch {} }
  try { party.es && party.es.close(); } catch {}
  const wasHost = party.role === 'host', wasPublic = wasHost && party.public;
  const keep = { played: party.played.slice(), name: party.roomName, code: party.code };
  if (wasHost && party.game && party.game.on) endGuess(true);
  if (wasHost && party.rate && party.rate.on) endRating(true);
  if (party.battle) party.battle.tok++;
  setKaraoke(false); setGuessMode(false);
  party = null; hostTrack = '';
  applyScene();
  lockSfx(false); last = null; clearInterval(syncT);
  if (wasPublic) lobbySoon();
  renderPanel();
  if (!quiet) toast(wasHost ? 'cerraste la sala' : 'saliste de la sala');
  savePlayed(keep);
}

// botón "salir de la sala" (y la ✕ de arriba): pregunta antes, porque el anfitrión la cierra para todos
async function askLeave() {
  if (!party) return;
  const host = party.role === 'host', n = party.peers.size;
  const r = await modal({
    title: host && party.genre ? '🚪 salir de la sala abierta' : host ? '🚪 cerrar la sala' : '🚪 salir de la sala',
    html: host && party.genre ? '<p>La sala sigue: el control pasa a otra persona y la música continúa para todos.</p>' : host
      ? `<p>Se cierra la sala para todos${n ? ` (${n === 1 ? 'hay 1 invitado' : `hay ${n} invitados`})` : ''}.</p><p class="m">La música sigue sonando en tu Petalwave.</p>`
      : `<p>Dejás de escuchar con la sala. Podés volver a entrar con el mismo código mientras siga abierta.</p>`,
    actions: [{ label: 'cancelar', value: null }, { label: host && !party.genre ? 'cerrar la sala' : 'salir', primary: true, value: 'leave' }],
  });
  if (r === 'leave') { if (host && party.genre && party.peers.size) { handoff(); setTimeout(() => leaveParty(), 400); } else leaveParty(); }
}

// ---------- panel ----------
function renderPanel() {
  let el = $('#party');
  if (!party) { if (el) el.remove(); $('#tParty') && $('#tParty').classList.remove('on'); return; }
  const fresh = !el;
  if (!el) { el = document.createElement('div'); el.id = 'party'; document.body.appendChild(el); dragPanel(el); sizePanel(el); applySize(el); }
  $('#tParty') && $('#tParty').classList.add('on');
  const host = party.role === 'host';
  el.innerHTML = `<div class="pbg"></div><div class="pgrip" title="arrastrá para agrandar o achicar el chat (doble clic: tamaño normal)"></div><header><b>👥 ${party.roomName ? esc(party.roomName) : host ? 'tu sala' : 'en la sala'}</b>${host ? `<small class="ptype" title="${party.public ? 'sala pública: aparece en la lista de conectados' : 'sala privada: solo se entra con el código'}">${party.public ? '🌐' : '🔒'}</small>` : ''}<code title="copiar código">${esc(party.code)}</code><span class="sp"></span>${!host && party.scene && party.scene.on && ((party.scene.fx && party.scene.fx !== 'none') || party.scene.snow) ? `<button class="ico pscene${P.get('partySceneOff') === true ? ' off' : ''}" data-pa="scene" title="${P.get('partySceneOff') === true ? 'fondo sincronizado apagado: tocá para ver el fondo de la sala' : 'fondo sincronizado con la sala: tocá para volver al tuyo'}">🎨</button>` : ''}<button class="ico" data-pa="cfg" title="apodo, fondo y avisos">⚙</button><button class="ico" data-pa="help" title="comandos del chat">?</button><button class="ico" data-pa="min" title="achicar">–</button><button class="ico" data-pa="leave" title="${host ? 'cerrar la sala' : 'salir de la sala'}">✕</button></header>
    <div class="pbody">
      <div class="pmem">${memberChips(host) || '<span class="m">esperando…</span>'}</div>
      ${host && party.banned.length ? `<div class="pban">bloqueados: ${party.banned.map((b, i) => `<span>${esc(b.name)} <button class="ico" data-unban="${i}" title="dejar que vuelva a entrar">desbloquear</button></span>`).join('')}</div>` : ''}
      ${host ? `<div class="m" id="partyNp">${esc(hostNpText())}</div><div class="ptools"><button type="button" class="cb sm${party.karaoke ? ' on' : ''}" data-pt="karaoke" title="abre la letra para todos, grande">🎤 karaoke</button><button type="button" class="cb sm${party.game.on ? ' on' : ''}" data-pt="game" title="en cada canción, el primero que escribe el nombre en el chat suma puntos: 3 si tarda menos de 10 s, 2 hasta 30 s, 1 después">🎮 adiviná</button><button type="button" class="cb sm${party.rate.on ? ' on' : ''}" data-pt="rate" title="cada uno le pone de 1 a 5 estrellas a la que suena">⭐ calificar</button><button type="button" class="cb sm${P.get('partySceneShare') !== false ? ' on' : ''}" data-pt="battle" title="batalla de canciones: cada uno manda una, se enfrentan de a dos y la sala vota">⚔️ batalla</button><button type="button" class="cb sm${P.get('partySceneShare') !== false ? ' on' : ''}" data-pt="scene" title="los invitados ven tu fondo animado (y la nieve en Navidad y Año Nuevo); cada uno lo puede apagar con 🎨">🎨 fondo para todos</button></div><label class="pauto"><input type="checkbox" id="partyReqsOn"${P.get('partyReqs') !== false ? ' checked' : ''}> permitir pedidos de los invitados</label><label class="pauto"${P.get('partyReqs') === false ? ' hidden' : ''}><input type="checkbox" id="partyAuto"${P.get('partyAuto') === true ? ' checked' : ''}> aceptarlos sin preguntar</label><div class="preqs" id="partyReqs" hidden></div>` : `<div class="m" id="partyNp">${esc(party.guessHidden ? '🎮 ¿qué canción es? escribí el nombre en el chat' : party.npText || 'esperando al anfitrión…')}</div>${party.reqsOff ? '<div class="m">🚫 el anfitrión desactivó los pedidos</div>' : ''}`}
      <div class="pfz" id="partyFz" hidden></div>
      ${battleHtml(host)}
      ${party.game.on ? `<div class="pgame">🎮 adiviná la canción${scoreLine() ? ' · ' + esc(scoreLine()) : ''}</div>` : ''}
      ${party.rate.on ? `<div class="pstars" title="tu calificación de la que suena">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="ico${party.rate.mine >= n ? ' on' : ''}" data-star="${n}">★</button>`).join('')}<span class="m">${party.rate.mine ? 'le pusiste ' + party.rate.mine : 'calificá la que suena'}</span></div>` : ''}
      <div class="pchat" id="partyChat"></div>
      <div class="preacts">${REACTS.map((e) => `<button type="button" class="ico" data-react="${e}" title="${e === 'fuegos' ? 'fuegos artificiales para todos' : 'reaccionar'}">${icon(e)}</button>`).join('')}</div>
      <div class="pemo" id="partyEmo" hidden>${PICKER.map((x) => `<button type="button" class="ico" data-emo=":${x}:">${icon(x)}</button>`).join('')}</div>
      <form class="pin"><button type="button" class="ico" data-pa="emo" title="emojis de Petalwave">${icon('flor')}</button><button type="button" class="ico" data-pa="img" title="mandar una imagen (también podés pegarla con Ctrl+V)">🖼</button><input type="file" id="partyFile" accept="image/*" hidden><input id="partyIn" maxlength="300" placeholder="${host ? 'escribí algo, o /ayuda' : 'escribí, o /ayuda para ver los comandos'}" autocomplete="off"><button class="go" type="submit">↵</button></form>
      <button type="button" class="pleave" data-pa="leave2">🚪 ${host ? 'cerrar la sala' : 'salir de la sala'}</button>
    </div>`;
  el.querySelector('code').onclick = () => navigator.clipboard.writeText(party.code).then(() => toast('código copiado'));
  el.querySelector('[data-pa="leave"]').onclick = () => askLeave();
  el.querySelector('[data-pa="leave2"]').onclick = () => askLeave();
  el.querySelector('[data-pa="min"]').onclick = () => { el.classList.toggle('min'); placePanel(el, P.get('partyPos')); };
  el.querySelector('[data-pa="help"]').onclick = () => showHelp();
  const sc = el.querySelector('[data-pa="scene"]'); if (sc) sc.onclick = () => { const off = P.get('partySceneOff') !== true; P.set('partySceneOff', off); applyScene(); toast(off ? 'ves tu fondo' : 'ves el fondo de la sala', { ms: 1600 }); renderPanel(); };
  el.querySelector('.preacts').onclick = (e) => { const b = e.target.closest('[data-react]'); if (b) sendReact(b.dataset.react); };
  const st = el.querySelector('.pstars'); if (st) st.onclick = (e) => { const b = e.target.closest('[data-star]'); if (b) myStars(+b.dataset.star); };
  const tl = el.querySelector('.ptools'); if (tl) tl.onclick = (e) => { const b = e.target.closest('[data-pt]'); if (!b) return; const k = b.dataset.pt; if (k === 'karaoke') toggleKaraoke(); if (k === 'game') toggleGuess(); if (k === 'rate') toggleRating(); if (k === 'battle') battleStart(); if (k === 'brun') battleRun(); if (k === 'scene') { const on = P.get('partySceneShare') === false; P.set('partySceneShare', on); toAll(sceneMsg()); sysMsg(on ? '🎨 los invitados ven tu fondo' : '🎨 dejaste de compartir tu fondo'); renderPanel(); } };
  el.querySelectorAll('[data-bv]').forEach((b) => (b.onclick = () => myBattleVote(b.dataset.bv)));
  const br = el.querySelector('.pbattle [data-pt="brun"]'); if (br) br.onclick = () => battleRun();
  paintFz();
  el.querySelector('[data-pa="cfg"]').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); chatMenu(r.left, r.bottom + 4); };
  applyBg(el);
  const emo = el.querySelector('#partyEmo'), inp = el.querySelector('#partyIn'), file = el.querySelector('#partyFile');
  el.querySelector('[data-pa="emo"]').onclick = () => { emo.hidden = !emo.hidden; };
  emo.onclick = (e) => {
    const b = e.target.closest('[data-emo]'); if (!b) return;
    const code = b.dataset.emo, a = inp.selectionStart ?? inp.value.length, z = inp.selectionEnd ?? a;
    inp.value = (inp.value.slice(0, a) + code + inp.value.slice(z)).slice(0, 300);
    inp.focus(); inp.selectionStart = inp.selectionEnd = Math.min(300, a + code.length);
  };
  el.querySelector('[data-pa="img"]').onclick = () => file.click();
  file.onchange = () => { const f = file.files && file.files[0]; file.value = ''; if (f) sendImage(f); };
  inp.addEventListener('paste', (e) => {
    const it = [...(e.clipboardData && e.clipboardData.items || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
    if (it) { e.preventDefault(); sendImage(it.getAsFile()); }
  });
  el.querySelector('#partyChat').addEventListener('click', (e) => {
    const im = e.target.closest('img.pimg'); if (!im) return;
    modal({ title: '🖼 imagen de ' + (im.dataset.who || ''), html: `<img src="${im.getAttribute('src')}" style="max-width:100%;max-height:70vh;display:block;margin:auto;border-radius:8px">`, actions: [{ label: 'cerrar', value: null }], wide: true });
  });
  el.querySelector('.pbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kick], [data-ban], [data-unban]'); if (!b || !host) return;
    if (b.dataset.kick) kick(b.dataset.kick, false);
    else if (b.dataset.ban) askBan(b.dataset.ban);
    else unban(+b.dataset.unban);
  });
  if (host) {
    el.querySelector('#partyReqsOn').onchange = (e) => {
      const on = e.target.checked;
      P.set('partyReqs', on);
      if (!on && party.pending && party.pending.length) { party.pending = []; renderReqs(); }   // los que esperaban se descartan
      toAll({ t: 'reqs', on });
      sysMsg(on ? 'el anfitrión volvió a permitir pedidos' : 'el anfitrión desactivó los pedidos', true);
      renderPanel();
    };
    el.querySelector('#partyAuto').onchange = (e) => {
      P.set('partyAuto', e.target.checked);
      if (e.target.checked) for (const p of (party.pending || []).slice()) decide(p.id, true);   // los que esperaban, aceptados
    };
    el.querySelector('#partyReqs').onclick = (e) => {
      const b = e.target.closest('[data-ok], [data-no]'); if (!b) return;
      decide(+(b.dataset.ok || b.dataset.no), !!b.dataset.ok);
    };
    renderReqs();
  }
  el.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const inp = $('#partyIn'), text = inp.value.trim(); inp.value = '';
    if (!text) return;
    const c = parseCmd(text);
    if (c) {
      if (c.kind === 'help') return showHelp();
      if (c.kind === 'fw') return sendReact('fuegos');
      if (c.kind === 'bentry') { if (host) return battleEntry(party.me, party.name, c.q); send(party.peers.get('host').ch, { t: 'bentry', q: shortReq(c.q) }); sysMsg('⚔️ mandaste «' + c.q + '» a la batalla', false, 'cmd'); return; }
      if (c.kind === 'battle') { if (!host) return sysMsg('la batalla la arranca el anfitrión'); return battleStart(); }
      if (c.kind === 'score') return sysMsg(party.game.on || Object.keys(party.game.scores).length ? '🏆 ' + (scoreLine() || 'nadie sumó puntos todavía') : 'no hay ningún juego en marcha');
      if (['game', 'rate', 'karaoke'].includes(c.kind)) {
        if (!host) return sysMsg('eso lo maneja el anfitrión');
        return c.kind === 'game' ? toggleGuess() : c.kind === 'rate' ? toggleRating() : toggleKaraoke();
      }
      if (c.kind === 'unknown') return sysMsg('no conozco ese comando · escribí /ayuda para ver la lista');
      if (host) return runCmd(party.name, c);
      if (party.reqsOff) return sysMsg('el anfitrión desactivó los pedidos por ahora');
      // invitado: le llega al anfitrión como pedido (las canciones con el mensaje de siempre, así lo entienden también versiones viejas)
      if (c.kind === 'song') { const q = shortReq(c.q); send(party.peers.get('host').ch, { t: 'req', q }); sysMsg('pediste «' + q + '»', false, 'cmd'); return; }
      send(party.peers.get('host').ch, { t: 'cmd', c: c.kind }); sysMsg('pediste ' + CMD_TXT[c.kind], false, 'cmd'); return;
    }
    if (host) chat(party.name, text);
    else send(party.peers.get('host').ch, { t: 'chat', text });
  };
  renderChat();
  if (fresh) placePanel(el, P.get('partyPos'));
}

// ---------- tamaño del chat ----------
// se agranda o achica arrastrando la esquina de arriba a la izquierda (queda fija la de abajo a la derecha); se guarda
const SZ = { minW: 280, minH: 240 };
function applySize(el) {
  const z = P.get('partySize');
  if (!z || !isFinite(z.w) || !isFinite(z.h)) { el.style.width = ''; el.style.height = ''; el.style.maxHeight = ''; el.classList.remove('sized'); return; }
  el.style.width = Math.max(SZ.minW, Math.min(innerWidth - 16, z.w)) + 'px';
  el.style.height = Math.max(SZ.minH, Math.min(innerHeight - 16, z.h)) + 'px';
  el.style.maxHeight = 'none'; el.classList.add('sized');
}
function sizePanel(el) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('.pgrip')) return;
    e.preventDefault(); e.stopPropagation();
    const r = el.getBoundingClientRect(), right = r.right, bottom = r.bottom;
    el.classList.add('drag');
    const move = (ev) => {
      const w = Math.max(SZ.minW, Math.min(right - 4, right - ev.clientX)), h = Math.max(SZ.minH, Math.min(bottom - 4, bottom - ev.clientY));
      Object.assign(el.style, { width: w + 'px', height: h + 'px', maxHeight: 'none', left: right - w + 'px', top: bottom - h + 'px', right: 'auto', bottom: 'auto' });
      el.classList.add('sized');
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      el.classList.remove('drag');
      const b = el.getBoundingClientRect();
      P.set('partySize', { w: Math.round(b.width), h: Math.round(b.height) });
      P.set('partyPos', { x: Math.round(b.left), y: Math.round(b.top) });
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }, true);
  el.addEventListener('dblclick', (e) => { if (e.target.closest('.pgrip')) { P.set('partySize', null); applySize(el); placePanel(el, P.get('partyPos')); } });
}

// ---------- fondo del chat ----------
// animados (CSS) o una imagen/GIF tuya; es solo tuyo (no se manda a los demás) y queda guardado en esta PC
const BGS = { none: 'sin fondo', aurora: 'aurora', atardecer: 'atardecer', galaxia: 'galaxia', petalos: 'pétalos', ondas: 'ondas' };
const BG_MAX = 2.5 * 1024 * 1024;
// el anfitrión comparte el fondo con la sala; cada invitado ve el de la sala o, si lo elige (partyBgMine), el suyo
const roomBgOn = () => party && party.role === 'guest' && party.roomBg && P.get('partyBgMine') !== true;
function applyBg(el) {
  const bg = el.querySelector('.pbg'); if (!bg) return;
  const room = roomBgOn() ? party.roomBg : null;
  const k = room ? room.k : (P.get('partyBg') || 'none');
  bg.className = 'pbg' + (k !== 'none' && k !== 'img' ? ' bg-' + k : '');
  const img = k === 'img' ? (room ? room.data : local.get('pw-party-bg', '')) : '';
  bg.style.backgroundImage = img && /^data:image\/(png|jpeg|webp|gif);base64,/.test(img) ? `url("${img}")` : '';
  el.classList.toggle('hasbg', k !== 'none');
}
async function pickBg() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    let d = '';
    try {
      if (f.type === 'image/gif' && f.size <= BG_MAX * 0.74) d = await readUrl(f);   // los GIF van tal cual, para que se muevan
      else {
        const bmp = await createImageBitmap(f), k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
        cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); d = cv.toDataURL('image/jpeg', 0.85);
      }
    } catch { return toast('no pude abrir esa imagen', { kind: 'warn' }); }
    if (d.length > BG_MAX) return toast('la imagen es muy pesada', { sub: 'los GIF pueden pesar hasta 1,8 MB', kind: 'warn' });
    local.set('pw-party-bg', d);
    if (local.get('pw-party-bg', '') !== d) return toast('no hay lugar para guardar esa imagen', { sub: 'probá con una más chica', kind: 'warn' });
    P.set('partyBg', 'img'); if (party && party.role === 'guest') P.set('partyBgMine', true);
    const el = $('#party'); if (el) applyBg(el);
    toast('fondo del chat cambiado');
    shareBg(true);
  };
  inp.click();
}
function setBg(k) {
  P.set('partyBg', k);
  if (party && party.role === 'guest') P.set('partyBgMine', true);   // elegir uno propio = ver el tuyo
  const el = $('#party'); if (el) applyBg(el);
  shareBg(true);
}
// anfitrión: arma el fondo que ve la sala (una imagen propia va achicada, para que entre en un mensaje) y lo manda
async function roomBgNow() {
  const k = P.get('partyBg') || 'none';
  if (k !== 'img') return { k: BGS[k] ? k : 'none' };
  const d = local.get('pw-party-bg', '');
  if (okImg(d)) return { k: 'img', data: d };
  try {
    const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(d || ''); if (!m) return { k: 'none' };
    const file = new File([unb64(m[2])], 'fondo', { type: m[1] === 'image/gif' ? 'image/png' : m[1] });   // un GIF grande va quieto
    return { k: 'img', data: await imgData(file) };
  } catch { return { k: 'none' }; }
}
async function shareBg(changed) {
  if (!party || party.role !== 'host') return;
  party.roomBg = await roomBgNow();
  toAll({ t: 'bg', ...party.roomBg });
  if (changed) sysMsg('🎨 cambiaste el fondo de la sala: lo ven todos', false);
}
function setBgMine(mine) { P.set('partyBgMine', mine); const el = $('#party'); if (el) applyBg(el); }

// ---------- apodo ----------
// tu nombre en las salas es un apodo: lo cambiás cuando quieras (también con la sala abierta)
let nickAt = 0;
export async function changeNick(given) {
  const cur = P.get('partyName') || '';
  let n = given != null ? given : await prompt2('Tu apodo', 'Así te ven los demás en las salas y en la lista de conectados', cur);
  if (!n) return;
  n = n.trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!n || n === cur) return n === cur;
  if (Date.now() - nickAt < 5000) { toast('esperá unos segundos para cambiarlo de nuevo'); return false; }
  nickAt = Date.now();
  P.set('partyName', n);
  if (party) {
    const old = party.name; party.name = n;
    if (party.role === 'host') { party.members.set(party.me, n); moveAv(old, n); broadcastMembers(); sysMsg(`${old} ahora se llama ${n}`, true); renderPanel(); }
    else send(party.peers.get('host').ch, { t: 'nick', name: n });
  }
  lobbySoon();
  toast('ahora te llamás ' + n);
  return true;
}
function chatMenu(x, y) {
  const bg = P.get('partyBg') || 'none', snd = P.get('partySounds') !== false;
  ctxMenu(x, y, [
    { label: '✏️ cambiar mi apodo (' + (P.get('partyName') || '—') + ')', fn: changeNick },
    party && party.role === 'guest' && party.roomBg && { label: '🖼 fondo: ' + (P.get('partyBgMine') === true ? 'el mío' : 'el de la sala'), sub: () => [
      { label: (P.get('partyBgMine') !== true ? '● ' : '○ ') + 'el de la sala (lo elige el anfitrión)', fn: () => setBgMine(false) },
      { label: (P.get('partyBgMine') === true ? '● ' : '○ ') + 'el mío', fn: () => setBgMine(true) },
    ] },
    { label: party && party.role === 'host' ? '🎨 fondo de la sala (lo ven todos)' : party && party.roomBg ? '🎨 mi fondo' : '🎨 fondo del chat', sub: () => [
      ...Object.entries(BGS).map(([k, v]) => ({ label: (bg === k ? '● ' : '○ ') + v, fn: () => setBg(k) })),
      { sep: true },
      { label: (bg === 'img' ? '● ' : '○ ') + 'imagen o GIF tuyo…', fn: pickBg },
    ] },
    { label: (snd ? '🔔' : '🔕') + ' sonidos de aviso: ' + (snd ? 'sí' : 'no'), fn: () => { P.set('partySounds', !snd); toast('sonidos de aviso: ' + (!snd ? 'sí' : 'no')); if (!snd) beep('msg'); } },
    { label: (P.get('partySavePl') !== false ? '📼' : '⏹') + ' guardar lo que sonó como playlist al salir: ' + (P.get('partySavePl') !== false ? 'sí' : 'no'), fn: () => { const v = P.get('partySavePl') === false; P.set('partySavePl', v); toast('playlist de la juntada: ' + (v ? 'se guarda al salir' : 'no se guarda')); } },
    { label: '⤢ tamaño normal del chat', fn: () => { P.set('partySize', null); const el = $('#party'); if (el) { applySize(el); placePanel(el, P.get('partyPos')); } } },
  ]);
}

// el chat se mueve arrastrándolo del encabezado y queda donde lo dejaste (doble clic en el encabezado: vuelve a su lugar)
function placePanel(el, pos) {
  if (!pos || !isFinite(pos.x) || !isFinite(pos.y)) { Object.assign(el.style, { left: '', top: '', right: '', bottom: '' }); return; }
  const w = el.offsetWidth, h = el.offsetHeight;
  const x = Math.max(4, Math.min(innerWidth - w - 4, pos.x));
  const y = Math.max(4, Math.min(innerHeight - h - 4, pos.y));   // siempre entero adentro de la ventana
  Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
}
function dragPanel(el) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('header') || e.target.closest('button, code')) return;
    e.preventDefault();
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    el.classList.add('drag');
    const move = (ev) => placePanel(el, { x: ev.clientX - dx, y: ev.clientY - dy });
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      el.classList.remove('drag');
      const b = el.getBoundingClientRect();
      P.set('partyPos', { x: Math.round(b.left), y: Math.round(b.top) });
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  el.addEventListener('dblclick', (e) => {
    if (!e.target.closest('header') || e.target.closest('button, code')) return;
    P.set('partyPos', null); placePanel(el, null);
  });
}
addEventListener('resize', () => { const el = $('#party'); if (el) placePanel(el, P.get('partyPos')); });

// cada nombre con su rol; el anfitrión ve además expulsar (⏏) y bloquear (⛔) al lado de cada invitado
// (al invitado le llega la lista de nombres con el anfitrión primero)
// cada uno tiene su color (sale del nombre, así es el mismo en todas las PCs y celulares) y el anfitrión, una corona
const COLORS = ['#ff6b6b', '#ffa94d', '#ffe066', '#69db7c', '#38d9a9', '#66d9e8', '#74c0fc', '#b197fc', '#f783ac', '#c0eb75'];   // bien distintos entre sí
function colorOf(n) {
  let h = 2166136261;   // FNV-1a + mezcla final: nombres parecidos caen en colores distintos
  for (const ch of String(n || '').toLowerCase()) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h = (h ^ (h >>> 15)) >>> 0;
  return COLORS[h % COLORS.length];
}
const hostName = () => (party.role === 'host' ? party.name : [...party.members.values()][0]);
const whoTag = (n) => `${n ? avatarHtml(n, party && party.avatars.get(n), 18) : ''}<b class="pwho" style="color:${colorOf(n)}">${n && n === hostName() ? '<span class="crown" title="anfitrión">👑</span>' : ''}${esc(n)}</b>`;

function memberChips(host) {
  const role = (h) => `<i>(${h ? 'anfitrión' : 'invitado'})</i>`;
  const chip = (n, h, extra = '') => `<span style="--c:${colorOf(n)}"${h ? ' class="phost"' : ''}>${avatarHtml(n, party.avatars.get(n), 18)}${h ? '<span class="crown">👑</span>' : ''}<b>${esc(n)}</b> ${role(h)}${extra}</span>`;
  if (!host) return [...party.members.values()].map((n, i) => chip(n, i === 0)).join('');
  return [...party.members.entries()].map(([id, n]) => id === party.me ? chip(n, true)
    : chip(n, false, `<button class="ico" data-kick="${esc(id)}" title="expulsar (puede volver con el código)">⏏</button><button class="ico" data-ban="${esc(id)}" title="bloquear (no puede volver)">⛔</button>`)).join('');
}

function renderChat() {
  const c = $('#partyChat'); if (!c || !party) return;
  c.innerHTML = party.chat.slice(-60).map((m) => m.sys ? (m.kind === 'cmd' ? `<div class="pcmd">⚡ ${esc(m.text)}</div>` : `<div class="psys">${esc(m.text)}</div>`)
    : m.img && okImg(m.img) ? `<div>${whoTag(m.who)}<br><img class="pimg" src="${esc(m.img)}" data-who="${esc(m.who)}" alt="imagen"></div>`
    : `<div>${whoTag(m.who)} ${emojify(esc(m.text))}</div>`).join('');
  c.querySelectorAll('img.pimg').forEach((im) => { if (!im.complete) im.onload = () => { c.scrollTop = c.scrollHeight; }; });
  c.scrollTop = c.scrollHeight;
}

// ---------- conectados y salas públicas (lobby) ----------
// Cada Petalwave abierto avisa que está conectado en un tema de ntfy.sh compartido (cifrado con una clave fija de la
// app: no es secreto, solo evita que se lea a simple vista). Hay dos maneras:
//  - sin nombre (de fábrica, se puede apagar): solo cuenta como "una persona más"; su id cambia cada vez que abrís
//    Petalwave, así no se puede seguir a nadie de un día para otro
//  - con nombre (si lo elegís): los demás ven tu nombre y tus salas públicas
// Avisa al abrir Petalwave, al cambiar la manera o la sala, y cada 10 minutos (ntfy.sh permite unos 250 mensajes por
// día y por conexión). Quien no avisa en 11,5 minutos deja de contar.
const BEAT = 10 * 60e3, STALE = 11.5 * 60e3, MIN_GAP = 20e3;
const ANON_ID = 'a' + (rid() + rid()).replace(/[^\w]/g, 'x');
const lobby = { es: null, key: null, topic: '', people: new Map(), beatT: 0, soonT: 0, lastBeat: 0, sentId: '', views: new Set() };
async function lobbyInit() {
  if (lobby.key) return;
  const d = await derive('PETALWAVE-LOBBY-V1');
  lobby.key = d.key; lobby.topic = d.topic.replace(/^pw/, 'pwl');
}
const lobbyOn = () => P.get('partyOnline') === true && !!P.get('partyName');      // con nombre
const lobbyAnon = () => !lobbyOn() && P.get('partyAnon') !== false;                // sin nombre
const beatId = () => (lobbyOn() ? myUid() : lobbyAnon() ? ANON_ID : '');
async function lobbyPost(o) { await lobbyInit(); try { await fetch(NTFY + lobby.topic, { method: 'POST', body: await seal(o, lobby.key), headers: { Cache: 'yes', Firewall: 'no' }, keepalive: true }); } catch {} }
function myRoom() {
  if (!party || party.role !== 'host' || !party.public) return null;
  return { code: party.code, n: party.members.size, max: 13 };
}
async function lobbyBeat() {
  clearTimeout(lobby.soonT); lobby.soonT = 0;
  const id = beatId(); if (!id) return;
  lobby.lastBeat = Date.now(); lobby.sentId = id;
  await lobbyPost(lobbyOn() ? { t: 'here', uid: id, name: P.get('partyName'), av: myMini() || undefined, room: myRoom(), pk: await myPk().catch(() => ''), np: myNp() } : { t: 'here', uid: id, anon: 1 });
}
// algo cambió (sala nueva, alguien entró): se avisa pronto, pero nunca más de una vez cada 20 s
function lobbySoon() {
  if (!lobbyOn() || lobby.soonT) return;
  lobby.soonT = setTimeout(lobbyBeat, Math.max(500, MIN_GAP - (Date.now() - lobby.lastBeat)));
}
// se cambió la manera de aparecer (o se abrió Petalwave): se despide el id anterior y avisa el nuevo
function lobbyApply() {
  const id = beatId();
  if (lobby.sentId && lobby.sentId !== id) { lobbyPost({ t: 'bye', uid: lobby.sentId }); lobby.sentId = ''; }
  if (!id) { clearInterval(lobby.beatT); lobby.beatT = 0; clearTimeout(lobby.soonT); lobby.soonT = 0; return; }
  if (!lobby.beatT) lobby.beatT = setInterval(lobbyBeat, BEAT);
  if (lobby.sentId !== id) lobbyBeat();
}
// mirar quién está (mientras está abierta la ventana de Juntos, o siempre si aparecés con nombre)
async function startLobby() {
  await lobbyInit();
  if (!lobby.es) {
    lobby.es = new EventSource(NTFY + lobby.topic + '/sse?since=12m');   // los avisos de los últimos 12 minutos y los nuevos
    lobby.es.onmessage = async (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.event !== 'message' || !m.message) return;
      const o = await open(m.message, lobby.key); if (!o || typeof o.uid !== 'string' || o.uid.length > 40) return;
      const at = Math.min(Date.now(), (+m.time || 0) * 1000 || Date.now());
      if (o.t === 'bye') lobby.people.delete(o.uid);
      else if (o.t === 'here') {
        const prev = lobby.people.get(o.uid); if (prev && prev.at > at) return;
        if (o.anon) lobby.people.set(o.uid, { anon: true, at });
        else if (typeof o.name === 'string' && o.name.trim()) {
          const r = o.room && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(o.room.code || '') ? { code: o.room.code, n: Math.max(1, Math.min(13, +o.room.n || 1)), max: 13 } : null;
          const av = okAv(o.av, 2600) ? o.av : '';
          const np = o.np && /^[\w-]{11}$/.test(o.np.v || '') ? { v: o.np.v, ti: String(o.np.ti || '').slice(0, 80), a: String(o.np.a || '').slice(0, 60) } : null;
          lobby.people.set(o.uid, { name: o.name.trim().slice(0, 24), av, room: r, at, pk: typeof o.pk === 'string' && /^[\w-]{86,90}$/.test(o.pk) ? o.pk : '', np });
        }
      }
      lobbyViews();
    };
  }
  lobbyApply();
}
function lobbyList() {
  const now = Date.now(), me = new Set([myUid(), ANON_ID]);
  for (const [u, x] of lobby.people) if (now - x.at > STALE) lobby.people.delete(u);
  const all = [...lobby.people.entries()].filter(([u]) => !me.has(u)).map(([, x]) => x);
  return { named: all.filter((x) => !x.anon).sort((a, b) => (!!b.room - !!a.room) || a.name.localeCompare(b.name)), anon: all.filter((x) => x.anon).length };
}
const lobbyViews = () => { for (const f of lobby.views) f(); };
function renderOnline() {
  const n = $('#tOnlineN'); if (!n) return;
  const { named, anon } = lobbyList(), total = named.length + anon + (beatId() ? 1 : 0);
  n.textContent = total + (total === 1 ? ' conectado' : ' conectados');
  n.parentElement.title = `${total} ${total === 1 ? 'persona conectada' : 'personas conectadas'} a Petalwave ahora (${named.length} con nombre) · clic: escuchar juntos`;
}
// --- 7. qué escuchan tus amigos: si aparecés con tu nombre, se cuenta lo que suena (se puede apagar) ---
function myNp() {
  if (P.get('shareNp') === false) return null;
  const t = player.current(); if (!t || !t.ytId || engine.paused) return null;
  return { v: t.ytId, ti: String(t.title || '').slice(0, 80), a: String(t.artist || '').slice(0, 60) };
}
// al cambiar de canción se avisa, pero como mucho una vez cada 5 min y hasta 120 avisos por día: ntfy.sh limita los
// mensajes por día y por conexión, y se comparte con Juntos y los regalos
function beatBudget() {
  const day = new Date().toDateString(), b = local.get('pw-npbeats', {}) || {};
  if (b.day !== day) { b.day = day; b.n = 0; }
  if (b.n >= 120) return false;
  b.n++; local.set('pw-npbeats', b); return true;
}
let npAt = 0, npT = 0;
function npSoon() {
  if (!lobbyOn() || P.get('shareNp') === false) return;
  clearTimeout(npT);
  npT = setTimeout(() => { if (!beatBudget()) return; npAt = Date.now(); lobbyBeat(); }, Math.max(4000, 300e3 - (Date.now() - npAt)));
}
bus.on('np', npSoon);
function listenWith(x) {
  if (!x || !x.np) return;
  if (x.room) { $('#modal').click(); setTimeout(() => joinParty(x.room.code), 60); return; }
  const id = 'yt_' + x.np.v;
  if (!T(id)) remoteTrack({ videoId: x.np.v, title: x.np.ti, artists: [x.np.a] });
  player.playList([id], 0);
  toast(`🎵 escuchando lo mismo que ${x.name}`, { sub: x.np.ti });
}
export const lobbyPeople = () => lobbyList().named.map((x) => ({ name: x.name, av: x.av, pk: x.pk, np: x.np, room: x.room }));
export const friendsNow = () => lobbyList().named.filter((x) => x.np);
export { listenWith };

function lobbyHtml() {
  const { named, anon } = lobbyList();
  const rooms = named.filter((x) => x.room).length;
  const rows = named.map((x) => `<div class="lbrow"><span class="dot"></span>${avatarHtml(x.name, x.av, 22)}<b style="color:${colorOf(x.name)}">${esc(x.name)}</b>${x.room
    ? `<span class="m">🌐 sala pública · ${x.room.n}/${x.room.max}</span><button class="cb" data-lbjoin="${esc(x.room.code)}"${x.room.n >= x.room.max ? ' disabled title="está llena"' : ''}>unirme</button>`
    : x.np ? `<span class="m" title="${esc(x.np.ti + ' — ' + x.np.a)}">🎵 ${esc(x.np.ti)}</span><button class="cb" data-lbnp="${esc(x.np.v)}" title="escuchar lo mismo">▶</button>` : '<span class="m">conectado</span>'}${x.pk ? `<button class="ico" data-lbgift="${esc(x.name)}" title="regalarle una canción">🎁</button>` : ''}</div>`).join('');
  const more = anon ? `<div class="lbrow"><span class="dot anon"></span><span class="m">👤 ${named.length ? 'y ' : ''}${anon} ${anon === 1 ? 'persona' : 'personas'}${named.length ? ' más' : ''} sin mostrar su nombre</span></div>` : '';
  return `<div class="lbhd">🟢 conectados ahora: <b>${named.length + anon}</b>${rooms ? ` · salas públicas: <b>${rooms}</b>` : ''}</div>` +
    ((rows + more) || `<div class="m">${lobby.es ? 'por ahora no hay nadie más conectado' : 'buscando…'}</div>`);
}

export async function openParty() {
  if (party) { const el = $('#party'); if (el) el.classList.remove('min'); return; }
  startLobby();   // para ver quién está, aunque vos no aparezcas
  let view = null;
  const r = await modal({
    title: '👥 escuchar juntos',
    html: `<p>Escuchen la misma música al mismo tiempo, cada uno en su casa, con chat.</p>
      <p class="m">El que crea la sala elige la música; los demás entran con el código (o desde la lista, si la sala es pública) y pueden pedir canciones. Cada uno la escucha desde YouTube Music en su Petalwave.</p>
      <div class="lbnick" data-noenter>tu apodo <input id="lbNickIn" class="inp" maxlength="24" placeholder="¿cómo te ven los demás?" value="${esc(P.get('partyName') || '')}" data-nofocus><button class="cb" id="lbNickB">guardar</button></div>
      <label class="lbon"><input type="checkbox" id="lbOn"${lobbyOn() ? ' checked' : ''} data-nofocus> mostrar mi nombre <span class="m">(los que usan Petalwave ven tu nombre y tus salas públicas)</span></label>
      <label class="lbon" id="lbNpRow"${lobbyOn() ? '' : ' hidden'}><input type="checkbox" id="lbNp"${P.get('shareNp') !== false ? ' checked' : ''} data-nofocus> mostrar lo que estoy escuchando <span class="m">(tus amigos lo ven y pueden escuchar lo mismo)</span></label>
      <label class="lbon" id="lbAnonRow"${lobbyOn() ? ' hidden' : ''}><input type="checkbox" id="lbAnon"${P.get('partyAnon') !== false ? ' checked' : ''} data-nofocus> contar como conectado sin mostrar mi nombre <span class="m">(solo suma uno al número de conectados)</span></label>
      <div class="lobby" id="lbBox">${lobbyHtml()}</div>
      <div class="lobby" id="lbGenres">${genresHtml()}</div>
      <div class="lobby" id="lbRooms"${myRooms().length ? '' : ' hidden'}>${roomsHtml()}</div>
      <div class="cfrow"><span>tengo un código</span><input id="pcode" class="inp" style="width:130px;text-transform:uppercase" placeholder="ABCD-1234" maxlength="9" data-nofocus></div>
      <div class="cfrow"><span>nombre de la sala <span class="m">(opcional: queda guardada en «mis salas» y siempre tiene el mismo código)</span></span><input id="pRoomName" class="inp" style="width:150px" maxlength="30" placeholder="los pibes" data-nofocus></div>
      <label class="lbon"><input type="checkbox" id="pPub"${P.get('partyPublic') === true ? ' checked' : ''} data-nofocus> crear la sala como <b>pública</b> <span class="m">(aparece en la lista; si no, es privada: solo con el código)</span></label>`,
    actions: [{ label: 'cancelar', value: null }, { label: 'unirme', fn: (box) => 'join:' + box.querySelector('#pcode').value },
      { label: 'crear una sala', primary: true, fn: (box) => { const pub = box.querySelector('#pPub').checked; P.set('partyPublic', pub); const n = box.querySelector('#pRoomName').value.trim(); return { k: 'create', pub, name: n }; } },
      { label: '', fn: (box) => 'join:' + (box.dataset.pick || '') },
      { label: '', fn: (box) => ({ k: 'reopen', code: box.dataset.pick || '' }) }],
    onOpen: (box) => {
      box.querySelector('.mact [data-i="3"]').hidden = true;   // botón escondido: lo usan los "unirme" de la lista
      box.querySelector('.mact [data-i="4"]').hidden = true;   // y este, «abrir de nuevo» una sala tuya guardada
      paintGenreCounts(box);
      box.querySelector('#lbGenres').onclick = (e) => { const b = e.target.closest('[data-genre]'); if (!b) return; $('#modal').click(); setTimeout(() => joinGenre(b.dataset.genre), 60); };
      box.querySelector('#lbRooms').onclick = (e) => {
        const f = e.target.closest('[data-forget]'); if (f) { forgetRoom(f.dataset.forget); const rb = box.querySelector('#lbRooms'); rb.innerHTML = roomsHtml(); rb.hidden = !myRooms().length; return; }
        const b = e.target.closest('[data-room]'); if (!b) return;
        box.dataset.pick = b.dataset.room; box.querySelector(`.mact [data-i="${b.dataset.mine ? 4 : 3}"]`).click();
      };
      view = () => { const b = box.querySelector('#lbBox'); if (b && !$('#modal').hidden) b.innerHTML = lobbyHtml(); else lobby.views.delete(view); };
      lobby.views.add(view);
      const tick = setInterval(() => { if ($('#modal').hidden) { clearInterval(tick); lobby.views.delete(view); } else view(); }, 15000);
      box.querySelector('#lbOn').onchange = async (e) => {
        if (e.target.checked) {
          if (!P.get('partyName') || nickIn.value.trim() !== P.get('partyName')) { if (!(await saveNick())) { e.target.checked = false; nickIn.focus(); return; } }
          P.set('partyOnline', true); toast('ahora los demás ven tu nombre');
        }
        else { P.set('partyOnline', false); toast(P.get('partyAnon') !== false ? 'ahora contás como conectado, sin tu nombre' : 'ya no aparecés como conectado'); }
        box.querySelector('#lbAnonRow').hidden = e.target.checked; box.querySelector('#lbNpRow').hidden = !e.target.checked;
        lobbyApply();
      };
      const nickIn = box.querySelector('#lbNickIn');
      const saveNick = async () => { const v = nickIn.value.trim(); if (!v) { toast('escribí un apodo'); return false; } return changeNick(v); };
      box.querySelector('#lbNickB').onclick = saveNick;
      nickIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveNick(); });
      box.querySelector('#lbNp').onchange = (e) => { P.set('shareNp', e.target.checked); lobbyBeat(); toast(e.target.checked ? 'tus amigos ven lo que escuchás' : 'ya no se muestra lo que escuchás'); };
      box.querySelector('#lbAnon').onchange = (e) => { P.set('partyAnon', e.target.checked); lobbyApply(); toast(e.target.checked ? 'contás como conectado, sin tu nombre' : 'ya no contás como conectado'); };
      box.querySelector('#lbBox').onclick = (e) => {
        const n = e.target.closest('[data-lbnp]'); if (n) { const x = lobbyList().named.find((y) => y.np && y.np.v === n.dataset.lbnp); if (x) listenWith(x); return; }
        const g = e.target.closest('[data-lbgift]'); if (g) { $('#modal').click(); setTimeout(() => import('./gifts.js').then((m) => m.sendGift({ kind: 'song' })), 60); return; }
        const b = e.target.closest('[data-lbjoin]'); if (!b || b.disabled) return;
        box.dataset.pick = b.dataset.lbjoin; box.querySelector('.mact [data-i="3"]').click();
      };
    },
  });
  if (view) lobby.views.delete(view);
  if (r && r.k === 'create') createParty(r.pub, r.name ? { name: r.name } : null);
  else if (r && r.k === 'reopen') { const x = myRooms().find((y) => y.code === r.code); if (x) createParty(P.get('partyPublic') === true, x); }
  else if (typeof r === 'string' && r.startsWith('join:') && r.length > 5) joinParty(r.slice(5));
}

// ---------- extras de la sala ----------
// reacciones flotantes, quién puso cada canción, karaoke y fuegos para todos, "adiviná la canción",
// ronda de estrellas, la playlist de la juntada y salas guardadas con nombre
function extrasInit() {
  return { avatars: new Map(), by: new Map(), played: [], karaoke: false, game: { on: false, scores: {}, cur: null, round: 0 }, rate: { on: false, cur: null, results: [], mine: 0 }, fwAt: 0, guessHidden: false };
}

// --- 5. reacciones flotantes (suben por la pantalla de todos) ---
function floatReact(who, e) {
  if (!REACTS.includes(e)) return;
  if (e === 'fuegos') return;   // los fuegos van por su lado (onFx)
  if (document.querySelectorAll('.preact').length > 24) return;
  const el = document.createElement('div');
  el.className = 'preact';
  el.innerHTML = `${icon(e, 'big')}${who ? `<small style="color:${colorOf(who)}">${esc(who)}</small>` : ''}`;
  el.style.left = (8 + Math.random() * 78) + 'vw';
  el.style.setProperty('--sway', (Math.random() * 60 - 30).toFixed(0) + 'px');
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}
function react(who, e, except) {
  if (!party || party.role !== 'host') return;
  if (e === 'fuegos') {
    if (Date.now() - party.fwAt < 10000) return;   // como mucho unos fuegos cada 10 s
    party.fwAt = Date.now();
    toAll({ t: 'fx', k: 'fw', who });
    onFx({ k: 'fw', who });
    return;
  }
  floatReact(who, e);
  toAll({ t: 'react', who, e }, except);
}
let reactAt = 0;
function sendReact(e) {
  if (!party || !REACTS.includes(e) || Date.now() - reactAt < 350) return;
  reactAt = Date.now();
  if (party.role === 'host') return react(party.name, e);
  send(party.peers.get('host').ch, { t: 'react', e });
  floatReact(party.name, e);
}

// --- 7. fuegos para toda la sala (con 🎆 o /fuegos, y a las 00:00 de año nuevo los del anfitrión) ---
function onFx(m) {
  if (m.k === 'fw') { fireworks(5000); if (m.who) sysMsg(`🎆 ${String(m.who).slice(0, 24)} tiró fuegos artificiales`); }
  if (m.k === 'ny') {
    const y = +m.y || new Date().getFullYear();
    if (P.get('fiestasNy') === y) return;   // ya los viste en tu Petalwave
    P.set('fiestasNy', y);
    fireworks(15000);
    toast(`🎆 ¡feliz ${y}!`, { sub: 'con toda la sala', ms: 9000 });
  }
}
bus.on('fiestas:ny', (y) => { if (party && party.role === 'host') toAll({ t: 'fx', k: 'ny', y }); });
// cuenta regresiva de fiestas también en el chat (la última noche del año)
function paintFz() {
  const el = $('#partyFz'); if (!el) return;
  const c = season() === 'ny' && new Date().getMonth() === 11 && P.get('fiestas') !== false ? countdown() : null;
  el.hidden = !c; if (c) el.textContent = c.title + ' · ' + c.line;
}
setInterval(() => { if (party) paintFz(); }, 1000);

// --- fondo sincronizado: el efecto animado del anfitrión (y la nieve en los días especiales) para toda la sala ---
// Cada invitado lo apaga con un toque en 🎨 (vuelve a su fondo); el anfitrión elige si lo comparte.
function sceneMsg() {
  const on = P.get('partySceneShare') !== false;
  return { t: 'scene', on, fx: on ? currentFx() : 'none', snow: on && !!specialDay() && P.get('fiestas') !== false };
}
function applyScene() {
  const sc = party && party.role === 'guest' && party.scene;
  const use = !!(sc && sc.on && P.get('partySceneOff') !== true);
  setFxOverride(use && sc.fx !== 'none' ? sc.fx : null);
  setRoomSnow(use && sc.snow);
}
let sceneT = 0;
const sceneSoon = () => { if (!party || party.role !== 'host') return; clearTimeout(sceneT); sceneT = setTimeout(() => party && toAll(sceneMsg()), 600); };
bus.on('profile', () => {
  if (!party) return;
  const av = myAvatar();
  if (party.role === 'host') { if (av) party.avatars.set(party.name, av); else party.avatars.delete(party.name); toAll({ t: 'av', name: party.name, av: av || '' }); }
  else { send(party.peers.get('host').ch, { t: 'av', av: av || '' }); if (av) party.avatars.set(party.name, av); else party.avatars.delete(party.name); }
  renderPanel();
});
bus.on('custom', sceneSoon); bus.on('perf', sceneSoon); bus.on('prefs', (k) => { if (k === 'fiestas') sceneSoon(); });

// la foto sigue a la persona cuando cambia el apodo (el anfitrión avisa con el nombre nuevo)
function moveAv(old, n) {
  if (!party || !party.avatars.has(old)) return;
  const av = party.avatars.get(old); party.avatars.delete(old); party.avatars.set(n, av);
  if (party.role === 'host') toAll({ t: 'av', name: n, av });
}

// --- 8. quién la puso ---
function hostNpText() {
  const t = player.current(); if (!t) return 'lo que pongas lo escuchan todos';
  const by = party.by.get(t.id);
  return `♪ ${t.title} — ${t.artist || ''} · ${by && by !== party.name ? 'la pidió ' + by : 'la pusiste vos'}`;
}

// --- 6. karaoke juntos: la letra abierta y grande para todos ---
function setKaraoke(on) {
  if (party) party.karaoke = on;
  document.body.classList.toggle('pkaraoke', on);
  if (on) import('./side.js').then((m) => m.setSideTab('lyrics')).catch(() => {});
}
function toggleKaraoke() {
  if (!party || party.role !== 'host') return;
  const on = !party.karaoke;
  setKaraoke(on); toAll({ t: 'karaoke', on });
  sysMsg(on ? '🎤 karaoke: la letra se abrió para todos' : '🎤 karaoke apagado');
  renderPanel();
}

// --- 9. adiviná la canción ---
// el anfitrión es el que pone la música (la conoce): juegan los invitados. En cada canción el primero que escribe
// el nombre en el chat suma un punto. Mientras no la adivinan, los invitados ven el título y la carátula borrosos.
const core = (x) => norm(x).replace(/\(.*?\)|\[.*?\]|\s-\s.*$|\bfeat\.?.*$|\bft\.?.*$/g, ' ').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
function guessOk(text, title) {
  const t = core(title), g = ' ' + core(text) + ' ';
  if (!t) return false;
  if (g.includes(' ' + t + ' ')) return true;
  const words = t.split(' ').filter((w) => w.length > 2);
  return words.length >= 2 && words.every((w) => g.includes(' ' + w + ' '));
}
function setGuessMode(on) {
  if (!party) { document.body.classList.remove('pguess'); return; }
  party.game.on = on;
  if (!on) setGuessHidden(false);
}
function setGuessHidden(h) {
  if (party) party.guessHidden = h;
  document.body.classList.toggle('pguess', !!h);
  const box = $('#partyNp'); if (box && party && party.role === 'guest') box.textContent = h ? '🎮 ¿qué canción es? escribí el nombre en el chat' : party.npText || '';
}
const scoreLine = () => Object.entries((party && party.game.scores) || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, p], i) => `${['🥇', '🥈', '🥉'][i] || '·'} ${n} ${p}`).join('  ');
function toggleGuess() {
  if (!party || party.role !== 'host') return;
  if (party.game.on) return endGuess();
  if (!party.peers.size) return sysMsg('para jugar hace falta al menos un invitado');
  party.game = { on: true, scores: {}, cur: null, round: 0 };
  toAll({ t: 'game', on: true, scores: {} });
  sysMsg('🎮 empieza «adiviná la canción»: en cada canción, el primero que escribe el nombre en el chat suma puntos (más rápido, más puntos)', true);
  newRound();
  renderPanel();
}
function newRound() {
  const g = party.game, t = player.current();
  if (!g.on || !t) return;
  if (g.cur && !g.cur.solved) sysMsg(`nadie la adivinó: era «${g.cur.title}»${g.cur.artist ? ' — ' + g.cur.artist : ''}`, true);
  g.round++;
  g.cur = { id: t.id, title: t.title, artist: t.artist || '', solved: false, at: Date.now() };
  toAll({ t: 'game', round: g.round, scores: g.scores });
  sysMsg(`🎮 ronda ${g.round}: ¿qué canción es? (en 10 s vale 3 puntos, en 30 s 2)`, true);
  // a los 25 s sin que nadie la adivine: una pista (la primera letra y cuántas palabras tiene)
  clearTimeout(g.hintT);
  const cur = g.cur;
  g.hintT = setTimeout(() => { if (party && party.game.on && party.game.cur === cur && !cur.solved) sysMsg('💡 pista: ' + guessHint(cur.title), true); }, 25000);
}
function guessHint(title) {
  const w = core(title).split(' ').filter(Boolean);
  if (!w.length) return 'sin pista';
  return `empieza con «${w[0][0].toUpperCase()}» · ${w.length} ${w.length === 1 ? 'palabra' : 'palabras'}`;
}
// un mensaje de un invitado: ¿adivinó? (el anfitrión no lo reenvía: diría la respuesta antes de anunciarla)
function guessHit(pid, who, text) {
  const g = party && party.game; if (!g || !g.on || !g.cur || g.cur.solved) return false;
  if (!guessOk(text, g.cur.title)) return false;
  g.cur.solved = true; clearTimeout(g.hintT);
  // más rápido, más puntos: hasta 10 s → 3, hasta 30 s → 2, después → 1
  const secs = (Date.now() - (g.cur.at || Date.now())) / 1000, pts = secs <= 10 ? 3 : secs <= 30 ? 2 : 1;
  g.scores[who] = (g.scores[who] || 0) + pts;
  sysMsg(`🎉 ${who} la adivinó en ${Math.max(1, Math.round(secs))} s: «${g.cur.title}»${g.cur.artist ? ' — ' + g.cur.artist : ''} (+${pts} · tiene ${g.scores[who]})`, true);
  toAll({ t: 'game', reveal: true, scores: g.scores });
  floatReact(who, 'fiesta'); toAll({ t: 'react', who, e: 'fiesta' });
  renderPanel();
  return true;
}
function endGuess(quiet) {
  const g = party.game; if (!g.on) return;
  if (g.cur && !g.cur.solved && !quiet) sysMsg(`era «${g.cur.title}»${g.cur.artist ? ' — ' + g.cur.artist : ''}`, true);
  const rank = Object.entries(g.scores).sort((a, b) => b[1] - a[1]);
  g.on = false; g.cur = null; clearTimeout(g.hintT);
  toAll({ t: 'game', on: false, reveal: true, scores: g.scores });
  sysMsg(rank.length ? `🏆 terminó el juego · ganó ${rank[0][0]} con ${rank[0][1]} ${rank[0][1] === 1 ? 'punto' : 'puntos'}${rank.length > 1 ? ' · ' + scoreLine() : ''}` : '🎮 terminó el juego: nadie sumó puntos', true);
  if (!quiet) renderPanel();
}

// --- 10. ronda de estrellas ---
function toggleRating() {
  if (!party || party.role !== 'host') return;
  if (party.rate.on) return endRating();
  party.rate = { on: true, cur: rateCur(), results: [], mine: 0 };
  toAll({ t: 'rate', on: true, reset: true });
  sysMsg('⭐ ronda de estrellas: califiquen de 1 a 5 cada canción; al final sale la mejor de la noche', true);
  renderPanel();
}
const rateCur = () => { const t = player.current(); return t ? { id: t.id, title: t.title, artist: t.artist || '', votes: new Map() } : null; };
function rateVote(pid, s) {
  const r = party && party.rate; if (!r || !r.on || !r.cur || !(s >= 1 && s <= 5)) return;
  r.cur.votes.set(pid, Math.round(s));
}
function myStars(n) {
  if (!party || !party.rate.on) return;
  party.rate.mine = n;
  if (party.role === 'host') rateVote(party.me, n); else send(party.peers.get('host').ch, { t: 'rate', s: n });
  renderPanel();
}
function rateClose() {
  const r = party.rate, c = r.cur; if (!c || !c.votes.size) return;
  const avg = [...c.votes.values()].reduce((a, b) => a + b, 0) / c.votes.size;
  r.results.push({ title: c.title, artist: c.artist, avg, n: c.votes.size });
  sysMsg(`⭐ «${c.title}»: ${avg.toFixed(1)} de 5 (${c.votes.size} ${c.votes.size === 1 ? 'voto' : 'votos'})`, true);
}
function rateNext() {
  const r = party.rate; if (!r.on) return;
  rateClose();
  r.cur = rateCur(); r.mine = 0;
  toAll({ t: 'rate', reset: true });
  renderPanel();
}
function endRating(quiet) {
  const r = party.rate; if (!r.on) return;
  rateClose();
  r.on = false;
  const best = r.results.slice().sort((a, b) => b.avg - a.avg || b.n - a.n)[0];
  toAll({ t: 'rate', on: false });
  sysMsg(best ? `🏆 la mejor de la noche: «${best.title}»${best.artist ? ' — ' + best.artist : ''} con ⭐ ${best.avg.toFixed(1)}` : '⭐ terminó la ronda de estrellas sin votos', true);
  if (!quiet) renderPanel();
}

// el anfitrión cambió de canción: ronda nueva del juego, cierre de estrellas, playlist y quién la puso
let hostTrack = '';
function onHostTrack() {
  if (!party || party.role !== 'host') return;
  const t = player.current(); if (!t || t.id === hostTrack) return;
  hostTrack = t.id;
  notePlayed(t.id);
  if (party.game.on) newRound();
  if (party.rate.on) rateNext();
  const np = $('#partyNp'); if (np) np.textContent = hostNpText();
}

// --- 11. playlist de la juntada ---
function notePlayed(id) { if (party && id && party.played[party.played.length - 1] !== id) { party.played.push(id); if (party.played.length > 300) party.played.shift(); } }
async function savePlayed(k) {
  const ids = [...new Set(k.played)].filter((id) => T(id));
  if (ids.length < 3 || P.get('partySavePl') === false) return;
  const d = new Date(), day = d.getDate() + ' ' + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()];
  try {
    const pl = await plOp({ create: { name: `Juntos · ${k.name || k.code} · ${day}`, tracks: ids } });
    toast(`📼 guardé lo que sonó en la sala: «${pl.name}»`, { sub: ids.length + ' canciones · está en tu biblioteca', ms: 5000 });
  } catch {}
}

// --- 12. salas guardadas con nombre (mismo código siempre) ---
const myRooms = () => (Array.isArray(P.get('partyRooms')) ? P.get('partyRooms') : []).filter((r) => r && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r.code || ''));
function saveRoom(r) {
  const list = myRooms().filter((x) => x.code !== r.code);
  list.unshift({ code: r.code, name: String(r.name || '').slice(0, 30), mine: !!r.mine, at: Date.now() });
  P.set('partyRooms', list.slice(0, 12));
}
function forgetRoom(code) { P.set('partyRooms', myRooms().filter((x) => x.code !== code)); }
function roomsHtml() {
  const list = myRooms();
  if (!list.length) return '';
  return `<div class="lbhd">📌 mis salas</div>` + list.map((r) => `<div class="lbrow"><b>${esc(r.name || 'sala')}</b><span class="m">${esc(r.code)}${r.mine ? ' · tuya' : ''}</span><button class="cb" data-room="${esc(r.code)}" data-mine="${r.mine ? 1 : ''}">${r.mine ? 'abrir de nuevo' : 'entrar'}</button><button class="ico" data-forget="${esc(r.code)}" title="sacar de la lista">✕</button></div>`).join('');
}

// --- 8. salas abiertas por género: siempre el mismo código; si no hay nadie, la abrís vos; si el anfitrión se va,
// la sala sigue: le pasa el control a otro (y si se corta de golpe, el primero que vuelve la reabre) ---
export const GENRES = [
  { id: 'phonk', name: 'Phonk 24/7', q: 'phonk' },
  { id: 'lofi', name: 'Lofi para estudiar', q: 'lofi hip hop study' },
  { id: 'cachengue', name: 'Reggaetón y cachengue', q: 'reggaeton cachengue' },
  { id: 'trap', name: 'Trap y RKT', q: 'trap rkt argentino' },
  { id: 'rock', name: 'Rock', q: 'rock nacional' },
  { id: 'electro', name: 'Electrónica', q: 'electronic house techno' },
  { id: 'romantica', name: 'Romántica', q: 'canciones romanticas' },
];
async function genreCode(id) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('PETALWAVE-GENRE-V1:' + id)));
  return [...h.slice(0, 8)].map((b) => ALPHA[b % ALPHA.length]).join('').replace(/^(.{4})/, '$1-');
}
export async function joinGenre(id, tries = 0) {
  const g = GENRES.find((x) => x.id === id); if (!g) return;
  if (party) { if (party.genre === id) return; leaveParty(true); }
  const code = await genreCode(id);
  await joinParty(code, { genre: g });
  void tries;
}
// nadie respondió: la sala está vacía, la abrís vos (pública, con música del género si no estaba sonando nada)
async function openGenre(g, code) {
  await createParty(true, { code, name: g.name });
  if (!party) return;
  party.genre = g.id;
  sysMsg(`abriste «${g.name}»: es una sala abierta. Si te vas, la sala sigue con otro anfitrión`, true);
  if (!player.current() || engine.paused) {
    try {
      const j = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(g.q));
      const ids = (j.items || []).filter((it) => it.videoId).slice(0, 25).map((it) => (T('yt_' + it.videoId) || remoteTrack(it)).id);
      if (ids.length) player.playList(ids, 0, { shuffle: true });
    } catch {}
  }
}
// el anfitrión de una sala abierta se va: le avisa a quién le toca seguir (el primero que entró)
function handoff() {
  if (!party || party.role !== 'host' || !party.genre) return;
  const next = [...party.members.entries()].find(([pid]) => pid !== party.me);
  if (!next) return;
  toAll({ t: 'handoff', to: next[1], genre: party.genre });
}
// al invitado se le cierra la sala abierta: si le toca, la reabre como anfitrión; si no, vuelve a entrar
function genreClosed() {
  const g = GENRES.find((x) => x.id === party.genre), mine = party.handoff && party.handoff.to === party.name;
  leaveParty(true);
  if (!g) return;
  if (mine) { toast(`👑 ahora sos el anfitrión de «${g.name}»`, { sub: 'la música sigue: lo que pongas lo escuchan todos', ms: 5000 }); genreCode(g.id).then((code) => openGenre(g, code)); }
  else { toast(`«${g.name}» cambia de anfitrión…`, { ms: 2500 }); setTimeout(() => joinGenre(g.id), 3500 + Math.random() * 2500); }
}
function genresHtml() {
  const live = new Map(lobbyList().named.filter((x) => x.room).map((x) => [x.room.code, x.room.n]));
  return `<div class="lbhd">🌐 salas abiertas · entrás y escuchás con quien esté</div><div class="genres">${GENRES.map((g) => `<button type="button" class="cb" data-genre="${g.id}" data-gcode="">${esc(g.name)}<span class="m" data-gn="${g.id}"></span></button>`).join('')}</div>`
    + (live.size ? '' : '');
}
async function paintGenreCounts(box) {
  const live = new Map(lobbyList().named.filter((x) => x.room).map((x) => [x.room.code, x.room.n]));
  for (const g of GENRES) { const n = live.get(await genreCode(g.id)); const el = box.querySelector(`[data-gn="${g.id}"]`); if (el) el.textContent = n ? ` · ${n} ${n === 1 ? 'persona' : 'personas'}` : ''; }
}

// --- 9. batalla de canciones: cada uno manda una (hasta 8), se enfrentan de a dos: suenan 25 s cada una, la sala
// vota y la ganadora pasa. La final suena entera ---
const BATTLE_PLAY = 25e3, BATTLE_VOTE = 12e3;
function battleStart() {
  if (!party || party.role !== 'host') return;
  if (party.battle && party.battle.phase !== 'done') return battleStop();
  party.battle = { phase: 'collect', entries: [], votes: new Map(), tok: 0 };
  sysMsg('⚔️ batalla de canciones: cada uno manda la suya con /b nombre o link (hasta 8). Cuando estén, el anfitrión toca «empezar»', true);
  toAll({ t: 'battle', phase: 'collect' });
  renderPanel();
}
function battleStop() {
  const b = party.battle; if (!b) return;
  b.tok++; b.phase = 'done';
  toAll({ t: 'battle', phase: 'done' });
  sysMsg('⚔️ terminó la batalla', true); renderPanel();
}
async function battleEntry(pid, who, q) {
  const b = party && party.battle; if (!b || b.phase !== 'collect') return tell(pid, 'no hay ninguna batalla juntando canciones');
  if (b.entries.length >= 8 && !b.entries.some((e) => e.who === who)) return tell(pid, 'ya hay 8 canciones en la batalla');
  try {
    const id = ytLink(q); let it = null;
    if (id) { const j = await api.get('/api/ytm/songs?ids=' + id); it = (j.tracks || j.items || []).find((x) => x.videoId === id && x.title) || null; }
    else { const j = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(q)); it = (j.items || []).find((x) => x.videoId); }
    if (!it) return tell(pid, `no encontré «${q}»`);
    const t = T('yt_' + it.videoId) || remoteTrack(it);
    b.entries = b.entries.filter((e) => e.who !== who);
    b.entries.push({ who, id: t.id, title: t.title, artist: t.artist || '' });
    sysMsg(`⚔️ ${who} entra con «${t.title}» (${b.entries.length}/8)`, true); renderPanel();
  } catch { tell(pid, `no pude buscar «${q}»`); }
}
const wait = (ms, tok) => new Promise((ok) => setTimeout(() => ok(party && party.battle && party.battle.tok === tok), ms));
async function battleRun() {
  const b = party && party.battle; if (!b || b.phase !== 'collect') return;
  if (b.entries.length < 2) return sysMsg('⚔️ hacen falta al menos 2 canciones');
  const tok = ++b.tok;
  let round = b.entries.slice().sort(() => Math.random() - 0.5);
  while (round.length > 1) {
    const next = [];
    for (let i = 0; i < round.length; i += 2) {
      const A = round[i], B = round[i + 1];
      if (!B) { next.push(A); continue; }
      b.phase = 'vote'; b.match = { a: A, b: B }; b.votes = new Map();
      const pub = { t: 'battle', phase: 'vote', a: { ti: A.title, ar: A.artist, w: A.who }, b: { ti: B.title, ar: B.artist, w: B.who }, final: round.length === 2 };
      toAll(pub); party.battleView = pub; sysMsg(`⚔️ ${round.length === 2 ? 'FINAL' : 'ronda'}: «${A.title}» vs «${B.title}» · voten A o B`, true); renderPanel();
      for (const [x, label] of [[A, 'A'], [B, 'B']]) {
        player.playList([x.id], 0); b.playing = label; toAll({ t: 'battle', playing: label }); renderPanel();
        if (!(await wait(3000, tok))) return;
        try { if (engine.duration > 60) engine.seek(engine.duration * 0.33); } catch {}
        if (!(await wait(BATTLE_PLAY, tok))) return;
      }
      b.playing = ''; toAll({ t: 'battle', playing: '' }); renderPanel();
      if (!(await wait(BATTLE_VOTE, tok))) return;
      let va = 0, vb = 0; for (const v of b.votes.values()) v === 'a' ? va++ : vb++;
      const win = va > vb ? A : vb > va ? B : Math.random() < 0.5 ? A : B;
      sysMsg(`⚔️ ${va} a ${vb}: pasa «${win.title}» (de ${win.who})`, true);
      next.push(win);
    }
    round = next;
  }
  const champ = round[0];
  b.phase = 'done'; party.battleView = null;
  toAll({ t: 'battle', phase: 'done', champ: { ti: champ.title, w: champ.who } });
  sysMsg(`🏆 ganó la batalla «${champ.title}» de ${champ.who}`, true);
  onFx({ k: 'fw', who: '' }); toAll({ t: 'fx', k: 'fw', who: '' });
  player.playList([champ.id], 0);
  renderPanel();
}
function battleVote(pid, pick) {
  const b = party && party.battle; if (!b || b.phase !== 'vote' || !['a', 'b'].includes(pick)) return;
  b.votes.set(pid, pick);
}
function myBattleVote(pick) {
  if (!party) return;
  party.myVote = pick;
  if (party.role === 'host') battleVote(party.me, pick); else send(party.peers.get('host').ch, { t: 'bvote', pick });
  renderPanel();
}
function battleHtml(host) {
  const v = party.battleView, b = party.battle;
  if (host && b && b.phase === 'collect') return `<div class="pbattle"><b>⚔️ batalla: ${b.entries.length}/8 canciones</b><span class="m">${b.entries.map((e) => esc(e.who + ': ' + e.title)).join(' · ') || 'manden la suya con /b canción'}</span><button type="button" class="go" data-pt="brun"${b.entries.length < 2 ? ' disabled' : ''}>empezar</button></div>`;
  if (!host && party.battleCollect) return '<div class="pbattle"><b>⚔️ batalla de canciones</b><span class="m">mandá la tuya con /b nombre o link</span></div>';
  if (!v) return '';
  const pl = party.battlePlaying || (b && b.playing) || '';
  return `<div class="pbattle"><b>⚔️ ${v.final ? 'final' : 'batalla'}: votá</b><div class="pbvs">${['a', 'b'].map((k) => `<button type="button" class="cb${party.myVote === k ? ' on' : ''}" data-bv="${k}"><b>${k.toUpperCase()}${pl === k.toUpperCase() ? ' ♪' : ''}</b> ${esc(v[k].ti)}<span class="m">${esc(v[k].ar)} · de ${esc(v[k].w)}</span></button>`).join('')}</div></div>`;
}

// un mensaje tuyo en el chat de la sala (lo usa el puntaje de karaoke)
export function sayInParty(text) {
  if (!party) return false;
  if (party.role === 'host') chat(party.name, text);
  else send(party.peers.get('host').ch, { t: 'chat', text: String(text).slice(0, 300) });
  return true;
}

// --- 10. comentarios en el segundo exacto: lo que comentás en la sala lo ven todos en ese momento ---
export function shareComment(c) {
  if (!party) return;
  const m = { t: 'tc', who: party.name, v: c.v, s: c.s, text: c.text };
  if (party.role === 'host') toAll(m); else send(party.peers.get('host').ch, m);
}

export function initParty() {
  // botón de la barra de arriba
  const at = $('[data-act="recognize"]');
  if (at && !$('#tParty')) {
    const b = document.createElement('button');
    b.className = 'mod ico'; b.id = 'tParty'; b.title = 'escuchar juntos (con amigos, cada uno en su casa)';
    b.innerHTML = '👥<span class="hide-m">juntos</span>';
    b.onclick = () => openParty();
    at.after(b);
  }
  // el anfitrión avisa qué suena
  let npT = 0;
  const push = () => { if (!party || party.role !== 'host') return; clearTimeout(npT); npT = setTimeout(() => toAll(npMsg()), 300); };
  for (const ev of ['np', 'eng:state', 'eng:seek']) bus.on(ev, push);
  bus.on('np', () => setTimeout(onHostTrack, 50));
  setInterval(() => { if (party && party.role === 'host' && !engine.paused) toAll(npMsg()); }, 5000);
  addEventListener('beforeunload', () => { leaveParty(true); if (lobby.sentId) lobbyPost({ t: 'bye', uid: lobby.sentId }); });
  // desde que abrís Petalwave contás como conectado (sin nombre, salvo que hayas elegido mostrarlo) y la barra de
  // arriba muestra cuántos hay (al lado de yt-dlp · ffmpeg)
  const deps = $('#tDeps');
  if (deps && !$('#tOnline')) {
    const b = document.createElement('button');
    b.className = 'mod ico hide-m'; b.id = 'tOnline'; b.title = 'personas conectadas a Petalwave ahora · clic: escuchar juntos';
    b.innerHTML = '<span class="odot"></span><span id="tOnlineN">…</span>';
    b.onclick = () => openParty();
    deps.after(b);
  }
  lobby.views.add(renderOnline);
  // tarjeta de Inicio: qué escuchan tus amigos ahora (los que aparecen con su nombre y lo comparten)
  addCard('friends', () => {
    const f = friendsNow(); if (!f.length) return null;
    const el = document.createElement('div');
    el.className = 'xcard friends';
    el.innerHTML = `<div class="hc-txt"><svg class="i hc-i"><use href="#i-headset"/></svg><div><b class="hc-t">tus amigos escuchan ahora</b></div></div><div class="hfr">${f.slice(0, 4).map((x, i) => `<button type="button" class="hfrow" data-fr="${i}" title="escuchar lo mismo">${avatarHtml(x.name, x.av, 26)}<b style="color:${colorOf(x.name)}">${esc(x.name)}</b><span class="m">${esc(x.np.ti)} — ${esc(x.np.a)}</span><em>${x.room ? 'unirme' : '▶'}</em></button>`).join('')}</div>`;
    el.onclick = (e) => { const b = e.target.closest('[data-fr]'); if (b) listenWith(f[+b.dataset.fr]); };
    return el;
  });
  let frT = 0;
  lobby.views.add(() => { clearTimeout(frT); frT = setTimeout(paintCards, 1500); });
  setInterval(renderOnline, 30000);
  setTimeout(() => startLobby(), 4000);
}
