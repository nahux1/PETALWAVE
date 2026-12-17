// regalos, dedicatorias, cápsulas del tiempo y pareja.
// · regalar una canción (o una playlist) con un mensaje: a un amigo conectado, a tu pareja o con un código para
//   mandar por WhatsApp
// · dedicatoria de amor 💌: se abre como una carta, con corazones. El 14 de febrero, todavía más especial
// · cápsula del tiempo ⏳: una canción o playlist que no se puede abrir hasta la fecha que elegís
// · pareja 💞: vincular con tu pareja, "nuestra canción", aniversario y la playlist "Nosotros" que arman entre los dos
//
// Cómo viaja: cada Petalwave tiene un par de claves propio (se crea solo, queda en el equipo). Lo que mandás se cifra
// con la clave pública de quien lo recibe: solo su Petalwave lo puede abrir. Pasa por ntfy.sh (el mismo servicio que usa
// Juntos), que guarda el mensaje cifrado hasta 12 horas: si el otro no abre Petalwave en ese tiempo, no le llega
// (para eso está el código). Los códigos (PWG1.…) no van cifrados: los mandás vos a quien quieras.
import { $, P, bus, toast, modal, esc, local } from './core.js';
import { T, D, remoteTrack, plOp } from './data.js';
import { addCard, card, paintCards } from './homecards.js';
import { okAv, myMini, avatarHtml } from './profile.js';

const NTFY = 'https://ntfy.sh/';
const KEY = 'pw-gift-keys';
const b64u = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const enc = (s) => new TextEncoder().encode(s), dec = (u) => new TextDecoder().decode(u);
const hexOf = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const okPk = (pk) => typeof pk === 'string' && /^[\w-]{86,90}$/.test(pk);
const myName = () => P.get('partyName') || 'alguien';

// ---------- claves ----------
let keys = null;
async function myKeys() {
  if (keys) return keys;
  const s = local.get(KEY, null);
  if (s && s.pub && s.priv) {
    try { keys = { pub: s.pub, priv: await crypto.subtle.importKey('jwk', s.priv, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) }; return keys; } catch {}
  }
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
  local.set(KEY, { pub, priv: await crypto.subtle.exportKey('jwk', kp.privateKey) });
  keys = { pub, priv: kp.privateKey };
  return keys;
}
export async function myPk() { return (await myKeys()).pub; }
const inbox = async (pk) => 'pwg' + hexOf(await crypto.subtle.digest('SHA-256', enc('petalwave-inbox:' + pk))).slice(0, 26);
async function aesFrom(priv, pubRaw) {
  const pub = await crypto.subtle.importKey('raw', pubRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', bits), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(toPk, obj) {
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const key = await aesFrom(eph.privateKey, unb64u(toPk));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, e: b64u(await crypto.subtle.exportKey('raw', eph.publicKey)), i: b64u(iv), c: b64u(c) });
}
async function unseal(s) {
  try {
    const m = JSON.parse(s); if (m.v !== 1) return null;
    const key = await aesFrom((await myKeys()).priv, unb64u(m.e));
    return JSON.parse(dec(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(m.i) }, key, unb64u(m.c))));
  } catch { return null; }
}
async function post(toPk, obj) {
  if (!okPk(toPk)) throw new Error('falta la clave de esa persona');
  const base = { ...obj, from: myName(), fromPk: await myPk(), at: Date.now() };
  // con la foto de perfil si entra (ntfy.sh acepta ~4 KB por mensaje); si no, sin foto
  let body = await seal(toPk, myMini() ? { ...base, av: myMini() } : base);
  if (body.length > 3900) body = await seal(toPk, base);
  if (body.length > 3900) throw new Error('es demasiado largo para mandarlo directo: usá el código');
  const r = await fetch(NTFY + (await inbox(toPk)), { method: 'POST', body, headers: { Cache: 'yes', Firewall: 'no' } });
  if (!r.ok) throw new Error('no se pudo mandar (¿hay internet?)');
}

// ---------- canciones ----------
// solo viajan las que existen en YouTube (el otro las escucha online o desde su archivo si la tiene)
const pack = (ids) => ids.map((id) => T(id)).filter((t) => t && t.ytId).slice(0, 25).map((t) => ({ v: t.ytId, ti: String(t.title || '').slice(0, 80), a: String(t.artist || '').slice(0, 60) }));
const unpack = (songs) => (Array.isArray(songs) ? songs : []).filter((s) => s && /^[\w-]{11}$/.test(s.v)).slice(0, 25)
  .map((s) => (T('yt_' + s.v) || remoteTrack({ videoId: s.v, title: String(s.ti || 'canción').slice(0, 80), artists: s.a ? [String(s.a).slice(0, 60)] : [] })).id);
const clean = (g) => ({
  id: String(g.id || '').slice(0, 24), kind: ['song', 'love', 'capsule'].includes(g.kind) ? g.kind : 'song',
  from: String(g.from || 'alguien').slice(0, 24), fromPk: okPk(g.fromPk) ? g.fromPk : '', av: okAv(g.av, 2600) ? g.av : '', songs: (Array.isArray(g.songs) ? g.songs : []).slice(0, 25),
  title: String(g.title || '').slice(0, 60), msg: String(g.msg || '').slice(0, 800), open: +g.open || 0, at: +g.at || Date.now(),
  ...(okVoice(g) ? { vu: g.vu, vk: g.vk } : {}),
});

// ---------- 🎙 audio de la dedicatoria ----------
// hasta 10 s de tu voz que suenan antes de la canción. No entra en un mensaje de ntfy (máximo ~4 KB): se sube como
// archivo adjunto, cifrado con una clave al azar que viaja dentro del mensaje (ya cifrado para esa persona).
// ntfy.sh borra los adjuntos a las 3 horas: al llegar, Petalwave lo baja y lo guarda (los últimos 15 audios).
const VOICE_KEY = 'pw-gift-voice';
const okVoice = (g) => typeof g.vu === 'string' && /^https:\/\/ntfy\.sh\/file\/[\w-]{6,40}\.bin$/.test(g.vu) && typeof g.vk === 'string' && /^[\w-]{58,62}$/.test(g.vk);
export const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
async function uploadVoice(blob) {
  const raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await blob.arrayBuffer());
  const topic = 'pwv' + hexOf(crypto.getRandomValues(new Uint8Array(12)));
  const r = await fetch(NTFY + topic, { method: 'PUT', body: c, headers: { Filename: 'v.bin', Firewall: 'no' } });   // sin «Cache: no»: con eso ntfy tampoco guarda el adjunto
  const j = r.ok ? await r.json() : null;
  if (!j || !j.attachment || !j.attachment.url) throw new Error('no se pudo subir el audio');
  const both = new Uint8Array(44); both.set(raw); both.set(iv, 32);
  return { vu: j.attachment.url, vk: b64u(both) };
}
async function voiceOf(g) {
  if (!okVoice(g)) return null;
  const cache = local.get(VOICE_KEY, {}) || {};
  let data = cache[g.id] ? unb64u(cache[g.id]) : null;
  if (!data) {
    try { const r = await fetch(g.vu); if (!r.ok) return null; data = new Uint8Array(await r.arrayBuffer()); } catch { return null; }
    const ks = Object.keys(cache); if (ks.length >= 15) delete cache[ks[0]];
    cache[g.id] = b64u(data); local.set(VOICE_KEY, cache);
  }
  try {
    const kv = unb64u(g.vk), key = await crypto.subtle.importKey('raw', kv.slice(0, 32), 'AES-GCM', false, ['decrypt']);
    return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: kv.slice(32) }, key, data)]);
  } catch { return null; }
}
function playVoice(blob) {
  return new Promise((done) => {
    const a = new Audio(URL.createObjectURL(blob));
    const end = () => { URL.revokeObjectURL(a.src); done(); };
    a.onended = end; a.onerror = end;
    a.play().catch(end);
  });
}
// grabar: tocás y graba hasta 10 s (o hasta que tocás de nuevo)
function voiceRecorder(box, onBlob) {
  const btn = box.querySelector('#gfRec'), info = box.querySelector('#gfRecInfo');
  if (!btn) return;
  let rec = null, stream = null, stopT = 0, blob = null;
  const idle = () => { btn.textContent = blob ? '🎙 grabar de nuevo' : '🎙 grabar un audio'; btn.classList.remove('on'); };
  btn.onclick = async () => {
    if (rec) { rec.stop(); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { toast('no se pudo usar el micrófono', { kind: 'warn' }); return; }
    const chunks = [];
    rec = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      clearTimeout(stopT); stream.getTracks().forEach((t) => t.stop()); rec = null;
      blob = chunks.length ? new Blob(chunks, { type: chunks[0].type }) : null;
      onBlob(blob); idle();
      info.innerHTML = blob ? '✓ audio listo · <a href="#" data-v="play">escuchar</a> · <a href="#" data-v="del">borrar</a>' : '';
    };
    rec.start(); btn.textContent = '⏹ parar'; btn.classList.add('on'); info.textContent = 'grabando… (hasta 10 s)';
    stopT = setTimeout(() => rec && rec.stop(), 10000);
  };
  info.onclick = (e) => {
    const v = e.target.closest('[data-v]'); if (!v) return; e.preventDefault();
    if (v.dataset.v === 'play' && blob) playVoice(blob);
    if (v.dataset.v === 'del') { blob = null; onBlob(null); info.textContent = ''; idle(); }
  };
}

// ---------- buzón ----------
const gifts = () => (Array.isArray(P.get('gifts')) ? P.get('gifts') : []);
function store(g) {
  const list = gifts();
  if (list.some((x) => x.id === g.id)) return false;
  list.unshift({ ...g, got: Date.now(), read: false });
  P.set('gifts', list.slice(0, 60));
  return true;
}
let es = null, lastId = '', retryT = 0;
// ids de mensajes ya leídos: si la conexión se corta, ntfy puede volver a mandar los mismos (sin esto, los avisos
// de pareja y "sumó a Nosotros" se repetían). Se guardan los últimos 200.
const seen = new Set(local.get('pw-gift-seen', []) || []);
const markSeen = (id) => { seen.add(id); if (seen.size > 200) seen.delete(seen.values().next().value); local.set('pw-gift-seen', [...seen]); };
async function listen() {
  if (es || P.get('giftsOn') === false) return;
  const topic = await inbox(await myPk());
  const since = lastId || local.get('pw-gift-since', '') || '12h';
  es = new EventSource(NTFY + topic + '/sse?since=' + encodeURIComponent(since));
  es.onmessage = async (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.event !== 'message' || !m.message || seen.has(m.id)) return;
    markSeen(m.id); lastId = m.id; local.set('pw-gift-since', m.id);
    const o = await unseal(m.message); if (!o) return;
    onMsg(o);
  };
  // al cortarse, volver a conectar desde el último mensaje leído (no desde el de cuando se abrió Petalwave)
  es.onerror = () => { try { es.close(); } catch {} es = null; clearTimeout(retryT); retryT = setTimeout(listen, 15000); };
}
function onMsg(o) {
  const t = o.t;
  if (t === 'gift') {
    const g = clean(o);
    if (!g.id || !g.songs.length) return;
    if (!store(g)) return;
    if (g.vu) voiceOf(g);   // bajarlo ya: ntfy.sh lo borra a las 3 horas
    const love = g.kind === 'love';
    toast(love ? `💌 ${g.from} te mandó una dedicatoria` : g.kind === 'capsule' ? `⏳ ${g.from} te mandó una cápsula del tiempo` : `🎁 ${g.from} te regaló ${g.songs.length > 1 ? 'una playlist' : 'una canción'}`, { sub: g.kind === 'capsule' && g.open > Date.now() ? 'se abre el ' + new Date(g.open).toLocaleDateString() : 'tocá para abrirla', ms: 9000, action: { label: 'abrir', fn: () => openGift(g.id) } });
    paintCards();
  }
  if (t === 'couple-req' && okPk(o.fromPk) && coupleReqOk(o.fromPk)) askCouple(o);
  if (t === 'couple-ok' && okPk(o.fromPk)) {
    const want = P.get('coupleAsk'); if (!want || want !== o.fromPk) return;
    P.set('coupleAsk', null);
    setCouple({ name: String(o.from).slice(0, 24), pk: o.fromPk, since: String(o.since || '').slice(0, 10) });
    toast(`💞 ${o.from} aceptó: ya están vinculados`, { ms: 6000 });
  }
  const c = couple();
  if (!c || o.fromPk !== c.pk) return;   // lo de pareja, solo de tu pareja
  if (t === 'couple-song') { c.song = (o.song && /^[\w-]{11}$/.test(o.song.v)) ? o.song : null; setCouple(c, true); toast(`💞 ${c.name} eligió «nuestra canción»: ${c.song ? c.song.ti : '—'}`); }
  if (t === 'couple-since') { c.since = String(o.since || '').slice(0, 10); setCouple(c, true); }
  if (t === 'couple-add') { const ids = unpack([o.song]); if (ids.length) addUs(ids, true); }
  if (t === 'couple-bye') { P.set('couple', null); toast(`${c.name} deshizo el vínculo de pareja`); paintCards(); }
}

// ---------- pareja ----------
export const couple = () => { const c = P.get('couple'); return c && okPk(c.pk) ? { ...c } : null; };
function setCouple(c, quiet) { P.set('couple', c); paintCards(); if (!quiet) bus.emit('couple'); }
async function usPlaylist() {
  const c = couple(); if (!c) return null;
  let p = D.playlists.find((x) => x.id === c.plId);
  if (!p) { p = await plOp({ create: { name: '💞 Nosotros', tracks: [] } }); c.plId = p.id; setCouple(c, true); }
  return p;
}
async function addUs(ids, fromPartner) {
  const p = await usPlaylist(); if (!p) return;
  await plOp({ id: p.id, add: ids });
  const t = T(ids[0]);
  if (fromPartner) toast(`💞 ${couple().name} sumó «${t ? t.title : 'una canción'}» a Nosotros`);
}
export async function addToUs(ids) {
  const c = couple(); if (!c) return toast('primero vinculá a tu pareja', { sub: 'regalos → 💞 pareja' });
  await addUs(ids);
  for (const s of pack(ids)) post(c.pk, { t: 'couple-add', song: s }).catch(() => {});
  toast('💞 sumada a Nosotros', { sub: 'a ' + c.name + ' también le aparece' });
}
// pedidos de pareja: uno a la vez, y del mismo remitente como mucho uno cada 10 minutos (si no, cualquiera que
// aparece en conectados podía llenarte la pantalla de ventanas). Los que dijiste que no, no vuelven a preguntar.
let asking = false;
const reqAt = new Map();
function coupleReqOk(pk) {
  if (asking || couple() || (local.get('pw-couple-no', []) || []).includes(pk)) return false;
  if (Date.now() - (reqAt.get(pk) || 0) < 10 * 60e3) return false;
  reqAt.set(pk, Date.now());
  return true;
}
async function askCouple(o) {
  if (couple()) return;
  asking = true;
  const r = await modal({ title: '💞 ' + String(o.from).slice(0, 24) + ' quiere vincularse como pareja', html: '<p>Van a tener «nuestra canción», su aniversario y la playlist «Nosotros» que arman entre los dos. Las dedicatorias entre ustedes se abren como cartas 💌.</p><p class="m">Se puede deshacer cuando quieran.</p>', actions: [{ label: 'no, y no preguntar más', value: 'never' }, { label: 'ahora no', value: null }, { label: 'aceptar 💞', primary: true, value: 'ok' }] });
  asking = false;
  if (r === 'never') { local.set('pw-couple-no', [...(local.get('pw-couple-no', []) || []), o.fromPk].slice(-50)); return; }
  if (r !== 'ok') return;
  setCouple({ name: String(o.from).slice(0, 24), pk: o.fromPk, since: '' });
  post(o.fromPk, { t: 'couple-ok' }).catch(() => {});
  toast('💞 vinculados con ' + o.from);
}
async function linkCouple(pk, name) {
  if (!okPk(pk)) return toast('ese código de pareja no es válido', { kind: 'warn' });
  if (pk === (await myPk())) return toast('ese es tu propio código 🙂');
  P.set('coupleAsk', pk);
  try { await post(pk, { t: 'couple-req' }); toast('💞 le mandé la invitación a ' + (name || 'tu pareja'), { sub: 'cuando acepte, quedan vinculados (tiene 12 horas para abrir Petalwave)', ms: 6000 }); }
  catch (e) { toast(e.message, { kind: 'err' }); }
}
const coupleCode = async () => 'PWC1.' + (await myPk()) + '.' + b64u(enc(myName().slice(0, 24)));
function readCoupleCode(s) { const m = /PWC1\.([\w-]{86,90})\.([\w-]{0,44})/.exec(String(s || '').replace(/\s+/g, '')); return m ? { pk: m[1], name: m[2] ? dec(unb64u(m[2])) : '' } : null; }
const monthsTogether = (since) => { if (!since) return null; const a = new Date(since + 'T12:00'), n = new Date(); let m = (n.getFullYear() - a.getFullYear()) * 12 + n.getMonth() - a.getMonth(); if (n.getDate() < a.getDate()) m--; return m >= 0 ? { m, days: Math.floor((n - a) / 864e5), today: n.getDate() === a.getDate() } : null; };

export async function openCouple() {
  const c = couple();
  if (!c) {
    const people = await contacts();
    const code = await coupleCode();
    const r = await modal({
      title: '💞 vincular con tu pareja',
      html: `<p>Al vincularse tienen <b>nuestra canción</b>, su <b>aniversario</b>, la playlist <b>Nosotros</b> que arman entre los dos y sus dedicatorias se abren como cartas 💌.</p>
        ${people.length ? `<div class="m">conectados ahora con su nombre:</div><div class="gfpeople">${people.map((p, i) => `<button class="cb" data-cp="${i}">${esc(p.name)}</button>`).join('')}</div>` : ''}
        <div class="cfrow"><span>tu código de pareja<span class="m">pasáselo por WhatsApp; tu pareja lo pega acá en su Petalwave</span></span><button class="cb" id="gcCopy">copiar mi código</button></div>
        <div class="cfrow"><span>¿te pasó el suyo?</span><input id="gcIn" class="inp" style="width:170px" placeholder="PWC1.…" data-nofocus></div>`,
      onOpen: (box) => {
        box.querySelector('#gcCopy').onclick = () => navigator.clipboard.writeText(code).then(() => toast('código de pareja copiado'));
        box.querySelectorAll('[data-cp]').forEach((b) => (b.onclick = () => { const p = people[+b.dataset.cp]; box.dataset.pick = JSON.stringify(p); box.querySelector('.mact [data-i="1"]').click(); }));
      },
      actions: [{ label: 'cancelar', value: null }, { label: 'vincular', primary: true, fn: (box) => (box.dataset.pick ? JSON.parse(box.dataset.pick) : readCoupleCode(box.querySelector('#gcIn').value) || false) }],
    });
    if (r && r.pk) linkCouple(r.pk, r.name);
    return;
  }
  const mt = monthsTogether(c.since);
  const r = await modal({
    title: '💞 ' + c.name + ' y vos',
    html: `<div class="couple">
      <div class="cfrow"><span>juntos desde<span class="m">${mt ? `${mt.days} días · ${mt.m} ${mt.m === 1 ? 'mes' : 'meses'}` : 'poné la fecha y les aviso cada mes'}</span></span><input type="date" id="gcSince" class="inp" value="${esc(c.since || '')}"></div>
      <div class="cfrow"><span>nuestra canción<span class="m">${c.song ? esc(c.song.ti + ' — ' + c.song.a) : 'todavía no la eligieron'}</span></span><span>${c.song ? '<button class="cb" data-ca="play">▶</button> ' : ''}<button class="cb" data-ca="song">usar la que suena</button></span></div>
      <div class="cfrow"><span>playlist «Nosotros»<span class="m">lo que sumen los dos aparece en los dos Petalwave</span></span><span><button class="cb" data-ca="us">abrir</button> <button class="cb" data-ca="usadd">sumar la que suena</button></span></div>
      <div class="cfrow"><span>dedicarle una canción<span class="m">le llega como carta 💌</span></span><button class="go" data-ca="love">💌 escribirle</button></div>
    </div>`,
    onOpen: (box) => {
      box.querySelector('#gcSince').onchange = (e) => { const x = couple(); x.since = e.target.value; setCouple(x); post(x.pk, { t: 'couple-since', since: x.since }).catch(() => {}); };
      box.onclick = async (e) => {
        const b = e.target.closest('[data-ca]'); if (!b) return;
        const a = b.dataset.ca, x = couple(), cur = (await import('./player.js')).current();
        if (a === 'play' && x.song) (await import('./player.js')).playList(unpack([x.song]), 0);
        if (a === 'song') { if (!cur || !cur.ytId) return toast('poné una canción que esté en YouTube'); x.song = pack([cur.id])[0]; setCouple(x); post(x.pk, { t: 'couple-song', song: x.song }).catch(() => {}); toast('💞 «' + cur.title + '» es su canción'); }
        if (a === 'us') { const p = await usPlaylist(); if (p) { (await import('./library.js')).go({ type: 'pl', key: p.id }); bus.emit('ws', 'music'); $('#modal').click(); } }
        if (a === 'usadd') { if (!cur) return toast('no está sonando nada'); addToUs([cur.id]); }
        if (a === 'love') { setTimeout(() => sendGift({ ids: cur ? [cur.id] : [], kind: 'love', to: 'couple' }), 60); }
      };
    },
    actions: [{ label: 'deshacer el vínculo', value: 'bye' }, { label: 'cerrar', primary: true }],
  });
  if (r === 'bye') {
    const ok = await modal({ title: 'deshacer el vínculo', html: `<p>Se borra el vínculo con ${esc(c.name)} en tu Petalwave y se le avisa. La playlist «Nosotros» queda.</p>`, actions: [{ label: 'cancelar', value: null }, { label: 'deshacer', primary: true, value: 'ok' }] });
    if (ok === 'ok') { post(c.pk, { t: 'couple-bye' }).catch(() => {}); P.set('couple', null); paintCards(); toast('vínculo deshecho'); }
  }
}

// ---------- mandar ----------
// gente a la que se le puede mandar directo: los conectados con nombre (Juntos) que tienen clave
async function contacts() {
  try { const m = await import('./party.js'); return (m.lobbyPeople ? m.lobbyPeople() : []).filter((p) => okPk(p.pk)); } catch { return []; }
}
const isLoveDay = (d = new Date()) => d.getMonth() === 1 && d.getDate() === 14;
// el próximo 14 de febrero que todavía no llegó (para las cápsulas)
const nextLoveDay = (d = new Date()) => (d.getMonth() > 1 || (d.getMonth() === 1 && d.getDate() >= 14) ? d.getFullYear() + 1 : d.getFullYear()) + '-02-14';
export async function sendGift({ ids = [], kind = 'song', to = '', title = '' } = {}) {
  if (!ids.length) { const cur = (await import('./player.js')).current(); if (cur) ids = [cur.id]; }
  const songs = pack(ids);
  if (!songs.length) return toast('elegí una canción que esté en YouTube', { sub: 'los archivos sin versión en YouTube no se pueden regalar', kind: 'warn' });
  const c = couple(), people = await contacts();
  const opts = [...(c ? [{ v: 'couple', l: '💞 ' + c.name + ' (tu pareja)' }] : []), ...people.map((p, i) => ({ v: 'p' + i, l: '👤 ' + p.name })), { v: 'code', l: '🔗 con un código (lo mandás por WhatsApp)' }];
  if (kind === 'love' && !to) to = c ? 'couple' : '';
  const first = T(ids[0]);
  let voice = null;
  const r = await modal({
    title: kind === 'love' ? '💌 dedicar ' + (songs.length > 1 ? 'una playlist' : '«' + (first ? first.title : '') + '»') : '🎁 regalar ' + (songs.length > 1 ? `${songs.length} canciones` : '«' + (first ? first.title : '') + '»'),
    html: `<div class="gform">
      <label>para <select id="gfTo">${opts.map((o) => `<option value="${o.v}"${o.v === to ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select></label>
      <div class="gkinds">${[['song', '🎁 regalo'], ['love', '💌 dedicatoria de amor'], ['capsule', '⏳ cápsula del tiempo']].map(([k, l]) => `<label class="gk"><input type="radio" name="gfK" value="${k}"${k === kind ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <textarea id="gfMsg" class="qrcode-txt" rows="4" maxlength="800" placeholder="${kind === 'love' ? 'esta canción me hace pensar en vos…' : 'escuchá esta, te va a gustar'}"></textarea>
      ${canRecord() ? '<div class="gvoice"><button type="button" class="cb sm" id="gfRec">🎙 grabar un audio</button><span class="m" id="gfRecInfo">hasta 10 s con tu voz, suena antes de la canción</span></div>' : ''}
      <label id="gfOpenRow"${kind === 'capsule' ? '' : ' hidden'}>se abre el <input type="date" id="gfOpen" class="inp" min="${new Date(Date.now() + 864e5).toISOString().slice(0, 10)}" value="${nextLoveDay()}"></label>
      ${songs.length > 1 ? `<div class="m">${songs.length} canciones${title ? ' · «' + esc(title) + '»' : ''}</div>` : ''}
      <div class="m" id="gfHint">${people.length || c ? 'directo: le llega cifrado y solo su Petalwave lo abre (tiene 12 h para abrir la app)' : 'no hay nadie conectado con nombre: usá el código'}</div></div>`,
    onOpen: (box) => { voiceRecorder(box, (b) => { voice = b; }); box.querySelectorAll('[name="gfK"]').forEach((x) => (x.onchange = () => { box.querySelector('#gfOpenRow').hidden = box.querySelector('[name="gfK"]:checked').value !== 'capsule'; })); },
    actions: [{ label: 'cancelar', value: null }, { label: kind === 'love' ? 'mandar 💌' : 'mandar', primary: true, fn: (box) => {
      const k = box.querySelector('[name="gfK"]:checked').value, open = k === 'capsule' ? new Date(box.querySelector('#gfOpen').value + 'T00:00').getTime() : 0;
      if (k === 'capsule' && !(open > Date.now())) { toast('elegí una fecha que todavía no pasó'); return false; }
      return { to: box.querySelector('#gfTo').value, kind: k, msg: box.querySelector('#gfMsg').value.trim(), open };
    } }],
  });
  if (!r) return;
  const g = { t: 'gift', id: b64u(crypto.getRandomValues(new Uint8Array(9))), kind: r.kind, songs, title, msg: r.msg, open: r.open };
  if (voice) {
    try { Object.assign(g, await uploadVoice(voice)); }
    catch { toast('el audio no se pudo subir: va sin audio', { kind: 'warn' }); }
  }
  if (r.to === 'code') return showCode(g);
  const pk = r.to === 'couple' ? (c && c.pk) : (people[+r.to.slice(1)] || {}).pk;
  try { await post(pk, g); toast(r.kind === 'love' ? '💌 dedicatoria enviada' : r.kind === 'capsule' ? '⏳ cápsula enviada' : '🎁 regalo enviado', { sub: r.kind === 'capsule' ? 'se abre el ' + new Date(r.open).toLocaleDateString() : '' }); }
  catch (e) { toast(e.message, { kind: 'err', sub: 'podés mandarlo con un código', action: { label: 'código', fn: () => showCode(g) } }); }
}
async function showCode(g) {
  const code = 'PWG1.' + b64u(enc(JSON.stringify({ ...clean({ ...g, from: myName(), av: myMini(), at: Date.now() }), fromPk: await myPk() })));
  await modal({
    title: g.kind === 'love' ? '💌 tu dedicatoria' : g.kind === 'capsule' ? '⏳ tu cápsula' : '🎁 tu regalo',
    html: `<p>Copiá el código y mandáselo. En su Petalwave: <b>Inicio → 🎁 regalos → abrir un código</b>.</p><textarea class="qrcode-txt" readonly rows="4">${esc(code)}</textarea><p class="m">Cualquiera que tenga este código lo puede abrir: mandáselo solo a esa persona.</p>`,
    actions: [{ label: 'copiar', fn: async (box) => { try { await navigator.clipboard.writeText(code); toast('código copiado'); } catch { box.querySelector('textarea').select(); document.execCommand('copy'); } return false; } }, { label: 'listo', primary: true }],
  });
}
function readCode(s) {
  const m = /PWG1\.([\w-]+)/.exec(String(s || '').replace(/\s+/g, '')); if (!m) return null;
  try { const g = clean(JSON.parse(dec(unb64u(m[1])))); return g.id && g.songs.length ? g : null; } catch { return null; }
}

// ---------- abrir ----------
const locked = (g) => g.kind === 'capsule' && g.open > Date.now();
function left(ms) { const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5); return d ? `${d} ${d === 1 ? 'día' : 'días'}${h ? ' y ' + h + ' h' : ''}` : `${h || 1} h`; }
export async function openGift(id) {
  const list = gifts(), g = list.find((x) => x.id === id); if (!g) return;
  if (locked(g)) {
    return modal({ title: '⏳ cápsula de ' + g.from, html: `<div class="gcaps"><div class="gcaps-lock">🔒</div><p>Esta cápsula se abre el <b>${new Date(g.open).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</b>.</p><p class="m">faltan ${left(g.open - Date.now())} · ${g.songs.length > 1 ? g.songs.length + ' canciones' : 'una canción'} adentro</p></div>`, actions: [{ label: 'esperar', primary: true }] });
  }
  if (!g.read) { g.read = true; P.set('gifts', list); paintCards(); }
  const love = g.kind === 'love', special = love && isLoveDay();
  const ids = unpack(g.songs);
  const r = await modal({
    title: love ? '💌 una carta de ' + g.from : g.kind === 'capsule' ? '⏳ la cápsula de ' + g.from + ' se abrió' : '🎁 un regalo de ' + g.from,
    html: `<div class="gopen ${love ? 'love' : ''} ${special ? 'valentin' : ''}">${love ? '<div class="ghearts" aria-hidden="true">' + Array.from({ length: special ? 18 : 10 }, (_, i) => `<i style="left:${(i * 53) % 100}%;animation-delay:${(i * 0.37) % 3}s">♥</i>`).join('') + '</div>' : ''}
      ${special ? '<div class="gval">feliz San Valentín</div>' : ''}
      <div class="gfrom">${avatarHtml(g.from, g.av, 40)}<b>${esc(g.from)}</b></div>
      ${g.msg ? `<p class="gmsg">${esc(g.msg)}</p>` : ''}
      ${g.vu ? '<p class="m">🎙 tiene un audio: suena antes de la canción</p>' : ''}
      <div class="gsongs">${g.songs.map((s) => `<div><b>${esc(s.ti)}</b><span class="m">${esc(s.a)}</span></div>`).join('')}</div>
      <div class="m">${g.title ? '«' + esc(g.title) + '» · ' : ''}${new Date(g.at).toLocaleDateString()}</div></div>`,
    actions: [g.songs.length > 1 ? { label: 'guardar como playlist', value: 'save' } : null, g.fromPk ? { label: love ? '💌 responder' : 'responder', value: 'reply' } : null, { label: '▶ escuchar', primary: true, value: 'play' }].filter(Boolean),
    wide: love,
  });
  if (r === 'play') {
    const v = g.vu ? await voiceOf(g) : null;
    if (g.vu && !v) toast('el audio ya no está', { sub: 'los audios duran 3 horas si Petalwave estaba cerrado cuando llegó', kind: 'warn' });
    if (v) {
      const { engine } = await import('./audio.js');
      if (!engine.paused) await engine.pause();   // que se escuche la voz sola
      toast('🎙 ' + g.from + ' te dice…', { ms: 4000 }); await playVoice(v);
    }
    (await import('./player.js')).playList(ids, 0);
  }
  if (r === 'save') { const p = await plOp({ create: { name: g.title || (love ? '💌 de ' : '🎁 de ') + g.from, tracks: ids } }); toast('playlist «' + p.name + '» guardada'); }
  if (r === 'reply') {
    const c = couple(), to = c && c.pk === g.fromPk ? 'couple' : '';
    if (!to) { const people = await contacts(); if (!people.some((p) => p.pk === g.fromPk)) return toast(g.from + ' no está conectado ahora', { sub: 'respondé con un código: elegí la canción y «🔗 con un código»' }); }
    sendGift({ kind: love ? 'love' : 'song', to });
  }
}
async function openCodeDialog() {
  const r = await modal({ title: '🎁 abrir un código', html: '<p class="m">Pegá el código que te mandaron (empieza con PWG1.)</p><textarea id="gcCode" class="qrcode-txt" rows="4" placeholder="PWG1.…"></textarea>', actions: [{ label: 'cancelar', value: null }, { label: 'abrir', primary: true, fn: (box) => readCode(box.querySelector('#gcCode').value) || (toast('ese código no es un regalo de Petalwave'), false) }] });
  if (!r) return;
  store(r); openGift(r.id);
}

// ---------- la ventana de regalos ----------
export async function openGifts() {
  const list = gifts(), c = couple();
  const row = (g) => `<button type="button" class="grow${g.read ? '' : ' new'}" data-g="${esc(g.id)}"><span>${g.kind === 'love' ? '💌' : g.kind === 'capsule' ? (locked(g) ? '🔒' : '⏳') : '🎁'}</span><span>${avatarHtml(g.from, g.av, 20)}<b>${esc(g.from)}</b><span class="m">${locked(g) ? 'se abre el ' + new Date(g.open).toLocaleDateString() : esc(g.songs.length > 1 ? g.songs.length + ' canciones' : (g.songs[0] || {}).ti || '')}</span></span>${g.read ? '' : '<em>nuevo</em>'}</button>`;
  await modal({
    title: '🎁 regalos y dedicatorias',
    html: `<div class="gacts"><button class="go" data-ga="send">🎁 regalar la que suena</button><button class="cb" data-ga="love">💌 dedicar</button><button class="cb" data-ga="caps">⏳ cápsula</button><button class="cb" data-ga="code">abrir un código</button><button class="cb" data-ga="couple">💞 ${c ? esc(c.name) : 'pareja'}</button></div>
      <h4>recibidos</h4>${list.length ? `<div class="glist">${list.map(row).join('')}</div>` : '<p class="m">todavía no te mandaron nada · cuando alguien te regale una canción, aparece acá</p>'}`,
    onOpen: (box) => {
      box.onclick = (e) => {
        const g = e.target.closest('[data-g]'), a = e.target.closest('[data-ga]');
        if (!g && !a) return;
        $('#modal').click();
        setTimeout(() => {
          if (g) return openGift(g.dataset.g);
          const k = a.dataset.ga;
          if (k === 'send') sendGift({ kind: 'song' }); if (k === 'love') sendGift({ kind: 'love' }); if (k === 'caps') sendGift({ kind: 'capsule' });
          if (k === 'code') openCodeDialog(); if (k === 'couple') openCouple();
        }, 60);
      };
    },
    actions: [{ label: 'cerrar', primary: true }],
    wide: true,
  });
}

export function initGifts() {
  myKeys().then(() => listen()).catch(() => {});
  // tarjetas de Inicio: regalos sin abrir, cápsulas que se abren hoy, aniversario y San Valentín
  addCard('gifts', () => {
    const list = gifts(), fresh = list.filter((g) => !g.read && !locked(g));
    const due = list.find((g) => g.kind === 'capsule' && !g.read && !locked(g));
    if (!fresh.length) return null;
    const g = due || fresh[0];
    return card({ id: 'gifts', cls: g.kind === 'love' ? 'love' : 'gift', icon: 'i-gift', title: due ? `⏳ hoy se abre la cápsula de ${g.from}` : g.kind === 'love' ? `💌 ${g.from} te mandó una dedicatoria` : `🎁 ${g.from} te mandó un regalo`, line: fresh.length > 1 ? `y ${fresh.length - 1} más sin abrir` : 'tocá para abrirlo', actions: [{ label: 'abrir', primary: true, fn: () => openGift(g.id) }, { label: 'ver todos', fn: openGifts }] });
  });
  addCard('couple', () => {
    const c = couple(), love = isLoveDay(), mt = c && monthsTogether(c.since);
    if (love && c) return card({ id: 'couple', cls: 'love', icon: 'i-heart', title: c ? `💘 feliz San Valentín, ${c.name} y vos` : '💘 feliz San Valentín', line: c ? (mt ? `${mt.days} días juntos · mandale una carta con su canción` : 'mandale una carta con una canción') : 'dedicale una canción a quien quieras', actions: [{ label: '💌 escribir una carta', primary: true, fn: () => sendGift({ kind: 'love', to: c ? 'couple' : '' }) }, c && c.song ? { label: '▶ nuestra canción', fn: () => import('./player.js').then((p) => p.playList(unpack([c.song]), 0)) } : { label: '💞 pareja', fn: openCouple }] });
    if (c && mt && mt.today && mt.m > 0) return card({ id: 'couple', cls: 'love', icon: 'i-heart', title: `💞 hoy cumplen ${mt.m >= 12 && mt.m % 12 === 0 ? mt.m / 12 + (mt.m === 12 ? ' año' : ' años') : mt.m + (mt.m === 1 ? ' mes' : ' meses')} con ${c.name}`, line: `${mt.days} días juntos`, actions: [{ label: '💌 dedicarle una canción', primary: true, fn: () => sendGift({ kind: 'love', to: 'couple' }) }, c.song ? { label: '▶ nuestra canción', fn: () => import('./player.js').then((p) => p.playList(unpack([c.song]), 0)) } : { label: 'elegir su canción', fn: openCouple }] });
    return null;
  });
}
export { openCodeDialog };
export const _voice = { uploadVoice, voiceOf };   // para las pruebas
