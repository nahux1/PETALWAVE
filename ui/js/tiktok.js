// Me gusta de TikTok → Petalwave: de los videos que te gustaron en TikTok, las canciones que suenan en ellos.
// 1) se lee TU exportación de datos de TikTok (el .zip tal como lo bajás, el .json o "Like List.txt"), o links pegados
// 2) el servidor dice qué canción suena en cada video (yt-dlp lee la información, no baja nada; los "sonidos originales" se saltean)
// 3) cada canción se busca en YouTube Music (o se usa tu archivo si ya la tenés) y van a la playlist "TikTok ♥"
// Volver a importar suma solo lo nuevo: cada video se consulta una sola vez.
import { $, api, esc, modal, toast, norm, P, local, bus, host } from './core.js';
import { D, plOp, remoteTrack } from './data.js';
import { signature, toBase64, blobTo16k } from './fingerprint.js';

// ---------- leer la exportación ----------
// .zip: se busca adentro el JSON de datos o "Like List.txt" (se descomprime en el navegador, sin subir nada)
async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), out = [];
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('el .zip está dañado');
  let n = v.getUint16(e + 10, true), off = v.getUint32(e + 16, true);
  while (n--) {
    if (v.getUint32(off, true) !== 0x02014b50) break;
    const method = v.getUint16(off + 10, true), csize = v.getUint32(off + 20, true), nlen = v.getUint16(off + 28, true), xlen = v.getUint16(off + 30, true), clen = v.getUint16(off + 32, true), lho = v.getUint32(off + 42, true);
    const name = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nlen));
    off += 46 + nlen + xlen + clen;
    if (!/\.(json|txt)$/i.test(name) || !/like|user_data/i.test(name)) continue;
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true), data = u8.subarray(start, start + csize);
    let txt;
    if (method === 0) txt = new TextDecoder().decode(data);
    else if (method === 8) txt = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    else continue;
    out.push({ name, txt });
  }
  return out;
}
const ID_RE = /(?:\/video\/|\/v\/|item_id=)(\d{8,25})|https:\/\/(?:vm|vt)\.tiktok\.com\/[\w-]{5,20}\/?/g;
function idsIn(text) {
  const out = [];
  for (const m of String(text).matchAll(ID_RE)) out.push(m[1] || m[0].replace(/\/?$/, '/'));
  return out;
}
// del JSON de TikTok, solo la lista de "me gusta" (no el historial de lo que viste)
function likesFromJson(j) {
  const found = [];
  const walk = (o, inLikes) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { for (const x of o) walk(x, inLikes); return; }
    for (const [k, val] of Object.entries(o)) {
      const isLikes = inLikes || /^(like list|likes|liked videos?|itemfavoritelist)$/i.test(k.trim()) && !/favorite videos/i.test(k);
      if (isLikes && typeof val === 'string') found.push(...idsIn(val));
      else walk(val, isLikes);
    }
  };
  walk(j, false);
  return found;
}
export async function readExport(file) {
  const name = file.name || '';
  let parts;
  if (/\.zip$/i.test(name)) parts = await unzip(await file.arrayBuffer());
  else parts = [{ name, txt: await file.text() }];
  const ids = [];
  for (const p of parts) {
    const t = p.txt.replace(/^﻿/, '');
    if (/\.json$/i.test(p.name) || /^\s*[{[]/.test(t)) { try { ids.push(...likesFromJson(JSON.parse(t))); continue; } catch {} }
    // texto: si es la exportación completa en .txt, solo la parte de "Like List"
    const sec = /like list/i.test(t) && /browsing history|watch history/i.test(t) ? (t.split(/\n(?=[^\n]*(?:Like List))/i)[1] || '').split(/\n\s*\n(?=[A-Z][^\n]{2,40}\n)/)[0] : t;
    ids.push(...idsIn(sec));
  }
  return [...new Set(ids)];
}

// ---------- buscar la canción ----------
function score(want, r) {
  const wt = norm(want.track).replace(/\(.*?\)|\[.*?\]/g, '').trim(), wa = norm(want.artists[0] || '');
  const rt = norm(r.title), ra = norm((r.artists || []).join(' '));
  let s = 0;
  if (rt === wt) s += 5; else if (wt && (rt.includes(wt) || wt.includes(rt))) s += 3;
  if (wa && (ra.includes(wa) || wa.includes(ra.split(' ')[0] || '~'))) s += 4;
  if (/sped|slowed|8d|nightcore|karaoke|instrumental|cover/i.test(r.title) && !/sped|slowed|8d|nightcore|karaoke|instrumental|cover/i.test(want.track)) s -= 2;
  return s;
}
async function findSong(m) {
  // las versiones "sped up"/"slowed" de TikTok: se busca también la canción original
  const q = `${m.artists[0] || ''} ${m.track}`.trim();
  let best = null;
  for (const filter of ['songs', 'videos']) {
    let items = [];
    try { items = (await api.get(`/api/ytm/search?filter=${filter}&q=${encodeURIComponent(q)}`)).items || []; } catch {}
    for (const r of items.slice(0, 8)) { if (!r.videoId) continue; const s = score(m, r); if (!best || s > best.s) best = { s, r }; }
    if (best && best.s >= 8) break;
  }
  return best && best.s >= 5 ? best.r : null;
}

// ---------- importar ----------
let job = null;
async function run(ids, { like, known }) {
  job = { total: ids.length, done: 0, found: 0, original: 0, gone: 0, miss: [], stop: false };
  const seen = new Set(local.get('pw-tiktok-done', []));   // videos ya importados en otra vuelta
  // sonidos originales de vueltas anteriores (antes no se guardaban): quedan para reconocerlos
  if (known) for (const id of ids) if (seen.has(id) && known.get(id) && known.get(id).original) origAdd(id);
  const todo = ids.filter((id) => !seen.has(id));
  job.total = todo.length; job.skipped = ids.length - todo.length;
  paint();
  const songs = [], songIds = new Set();
  for (let i = 0; i < todo.length && !job.stop; i += 6) {
    const batch = todo.slice(i, i + 6);
    let items = [];
    // los que vinieron de tu cuenta ya traen la canción; los del archivo se consultan
    const ask = batch.filter((id) => !(known && known.has(id)));
    if (ask.length) { try { items = (await api.post('/api/tiktok/music', { ids: ask })).items || []; } catch (e) { job.error = e.message; break; } }
    if (known) for (const id of batch) if (known.has(id)) items.push({ id, ...known.get(id) });
    for (const it of items) {
      job.done++;
      if (it.error) { if (/no se pudo|ERROR/i.test(it.error)) job.fail = (job.fail || 0) + 1; continue; }
      seen.add(it.id);
      if (it.gone) { job.gone++; continue; }
      if (it.original) { job.original++; origAdd(it.id); continue; }
      const r = await findSong(it);
      if (!r) { job.miss.push(`${it.track} — ${(it.artists || []).join(', ')}`); continue; }
      const id = r.local || remoteTrack(r).id;
      if (!songIds.has(id)) { songIds.add(id); songs.push(id); job.found++; }
    }
    local.set('pw-tiktok-done', [...seen].slice(-20000));
    paint();
  }
  await addSongs(songs, like);
  origSave();
  job.finished = true; paint();
  P.set('tiktokLastN', songs.length); repaintPanel();
  toast(`TikTok ♥: ${songs.length} canciones nuevas`, { sub: 'están en Biblioteca → mis playlists → TikTok ♥' + (job.miss.length ? ` · ${job.miss.length} no se encontraron` : ''), ms: 5000, action: songs.length ? { label: 'ver', fn: showPl } : null });
  if (orig.pending.size && !songs.length) toast(`${orig.pending.size} videos con sonido original`, { sub: 'muchos son canciones con otro nombre: Petalwave puede reconocerlas', ms: 7000, action: { label: 'reconocer', fn: recognizeOriginals } });
}
async function showPl() { (await import('./library.js')).go({ type: 'pl', key: P.get('tiktokPl') }); bus.emit('ws', 'music'); }

// a la playlist "TikTok ♥" (la misma cada vez)
async function addSongs(songs, like) {
  if (!songs.length) return;
  let pid = P.get('tiktokPl');
  if (!pid || !D.playlists.some((p) => p.id === pid)) { const p = await plOp({ create: { name: 'TikTok ♥', tracks: [] } }); pid = p.id; P.set('tiktokPl', pid); }
  await plOp({ id: pid, add: songs });
  if (like) for (const id of songs) { try { await api.post('/api/playlists', { like: { id, on: true } }); } catch {} }
}

// ---------- sonidos originales ----------
// Muchos videos dicen "sonido original" pero suena una canción (subida con otro nombre, acelerada, etc.).
// Se baja el sonido del video (el servidor lo lee de TikTok, unos segundos alcanzan), se saca su huella en tu equipo
// (fingerprint.js, igual que «¿qué suena?») y se busca. Si es una canción, va a TikTok ♥. Cada sonido se prueba una vez;
// los videos que usan el mismo sonido se resuelven juntos.
const orig = {
  pending: new Set(local.get('pw-tiktok-orig', []) || []),
  done: new Set(local.get('pw-tiktok-orig-done', []) || []),
  music: local.get('pw-tiktok-orig-music', {}) || {},   // id del sonido → { t, a } o 0 (no es canción)
  job: null,
};
function origAdd(id) { if (id && !orig.done.has(id)) orig.pending.add(id); }
function origSave() {
  local.set('pw-tiktok-orig', [...orig.pending].slice(-5000));
  local.set('pw-tiktok-orig-done', [...orig.done].slice(-20000));
  const k = Object.keys(orig.music); if (k.length > 6000) for (const x of k.slice(0, k.length - 6000)) delete orig.music[x];
  local.set('pw-tiktok-orig-music', orig.music);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function hearOne(id) {
  const r = await fetch('/api/tiktok/sound/' + id);
  if (!r.ok) { let e = ''; try { e = (await r.json()).error; } catch {} return { skip: e || 'error ' + r.status }; }
  const mid = decodeURIComponent(r.headers.get('X-Music-Id') || '');
  if (mid && mid in orig.music) return { mid, hit: orig.music[mid], cached: true };
  const pcm = await blobTo16k(await r.blob());
  const RATE = 16000, win = 12 * RATE;
  if (pcm.length < 3 * RATE) return { mid, hit: 0 };
  // el principio y, si es largo, el medio (a veces arranca con voz y la canción entra después)
  const starts = [0]; if (pcm.length > 22 * RATE) starts.push(Math.floor(pcm.length / 2 - win / 2));
  for (const st of starts) {
    const sig = signature(pcm.subarray(st, st + win));
    const x = await api.post('/api/recognize/sig', { sig: toBase64(sig.bytes), samplems: sig.samplems });
    if (x && x.found) return { mid, hit: { t: x.title, a: x.artist } };
    await wait(700);
  }
  return { mid, hit: 0 };
}
export async function recognizeOriginals() {
  if (orig.job && !orig.job.finished) return toast('ya se están reconociendo', { ms: 1600 });
  const ids = [...orig.pending];
  if (!ids.length) return toast('no hay sonidos originales pendientes ✓', { ms: 1800 });
  const J = orig.job = { total: ids.length, done: 0, found: 0, songs: [], names: [], stop: false, finished: false };
  paintOrig();
  const songIds = new Set();
  for (const id of ids) {
    if (J.stop) break;
    let res = null;
    try { res = await hearOne(id); } catch (e) { res = { err: e.message }; }
    J.done++;
    if (res.err && /fetch|network|failed/i.test(res.err)) { J.error = res.err; break; }   // sin internet: queda para otra vez
    orig.pending.delete(id); orig.done.add(id);
    if (res.mid && !res.cached && res.hit !== undefined) orig.music[res.mid] = res.hit;
    if (res.hit) {
      const r = await findSong({ track: res.hit.t, artists: String(res.hit.a || '').split(/,\s*|\s+&\s+|\s+feat\.?\s+/i).filter(Boolean) });
      if (r) { const tid = r.local || remoteTrack(r).id; if (!songIds.has(tid)) { songIds.add(tid); J.songs.push(tid); J.found++; J.names.push(`${res.hit.t} — ${res.hit.a}`); } }
    }
    if (J.done % 10 === 0) origSave();
    paintOrig();
    if (!res.cached) await wait(1200);   // de a uno y despacio: para no molestar a TikTok ni al reconocedor
  }
  await addSongs(J.songs, P.get('tiktokLike'));
  origSave();
  J.finished = true; paintOrig(); repaintPanel();
  toast(`sonidos originales: ${J.found} canciones reconocidas`, { sub: J.found ? 'se sumaron a TikTok ♥' : 'eran voces o audios propios, no canciones', ms: 5000, action: J.found ? { label: 'ver', fn: showPl } : null });
}
function paintOrig() {
  const b = $('#ttOrig'); const J = orig.job; if (!b || !J) return;
  const pct = J.total ? Math.round((J.done / J.total) * 100) : 100;
  b.innerHTML = `<div class="ttbar"><i style="width:${pct}%"></i></div>
    <div class="m">${J.finished ? 'listo' : 'escuchando sonidos originales…'} ${J.done} de ${J.total}${J.error ? ' · se cortó: ' + esc(J.error) : ''}</div>
    <div>🎧 <b>${J.found}</b> eran canciones${!J.finished ? ' <button class="cb sm" id="ttOrigStop">detener</button>' : ''}</div>
    ${J.names.length ? `<details><summary>cuáles</summary><div class="m">${J.names.slice(-80).map(esc).join('<br>')}</div></details>` : ''}`;
  const st = b.querySelector('#ttOrigStop'); if (st) st.onclick = () => { J.stop = true; };
}
function origHtml() {
  const n = orig.pending.size, J = orig.job;
  if (!n && !J) return '<div id="ttOrig"></div>';
  return `<div class="tt-orig"><div><b>🎧 ${n} videos con sonido original</b><span class="m">Muchos son canciones con otro nombre. Petalwave escucha unos segundos de cada uno y los reconoce como en «¿qué suena?» (tarda ~2 s por video).</span></div>
    ${J && !J.finished ? '' : `<button class="cb" data-tt="orig" ${n ? '' : 'disabled'}>reconocer</button>`}</div><div id="ttOrig"></div>`;
}
function paint() {
  const b = $('#ttProg'); if (!b || !job) return;
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 100;
  b.innerHTML = `<div class="ttbar"><i style="width:${pct}%"></i></div>
    <div class="m">${job.finished ? 'listo' : 'revisando videos…'} ${job.done} de ${job.total}${job.skipped ? ` (${job.skipped} ya importados antes)` : ''}</div>
    <div>♪ <b>${job.found}</b> canciones · ${job.original} con sonido original · ${job.gone} videos borrados${job.fail ? ` · ${job.fail} no se pudieron leer` : ''}</div>
    ${job.error ? `<div class="m">error: ${esc(job.error)}</div>` : ''}
    ${job.finished && job.miss.length ? `<details><summary>${job.miss.length} no se encontraron</summary><div class="m">${job.miss.slice(0, 60).map(esc).join('<br>')}</div></details>` : ''}`;
}

// ---------- sincronizar con tu cuenta (sin bajar tus datos) ----------
// Petalwave abre TikTok en una ventana propia (iniciás sesión vos, una vez), toca la pestaña "Me gusta" de tu perfil
// y la lee tal como la carga la página (ui/tiktok-page.js). Cada video ya viene con su canción.
let live = null;
export const canSyncTikTok = () => !!host.canTikTok;
export function syncTikTok(opts = {}) {
  if (!host.canTikTok) return toast('esto funciona en la app de Petalwave (PC o Android)', { kind: 'warn' });
  if (live || (job && !job.finished)) return toast('ya se está sincronizando', { ms: 1600 });
  live = { known: new Map(), order: [], like: !!opts.like, tab: false };
  P.set('tiktokLast', Date.now());
  host.send(opts.logout ? 'tiktok:logout' : 'tiktok');
  toast('🎵 TikTok: abriendo tu perfil…', { sub: 'si te pide, iniciá sesión en la ventana de TikTok', ms: 4000 });
}
bus.on('host:tiktok', (m) => {
  if (!live) return;
  if (m.startsWith('user:')) { const u = m.slice(5).replace(/[^\w.]/g, '').slice(0, 40); if (u) { P.set('tiktokUser', u); repaintPanel(); } return; }
  if (m.startsWith('data:')) {
    let o = null; try { o = JSON.parse(m.slice(5)); } catch {}
    if (!o) return;
    if (o.k === 'tab') live.tab = true;
    if (o.k === 'items') for (const it of o.items || []) {
      if (!it.id || live.known.has(it.id)) continue;
      const track = String(it.t || '').trim();
      live.known.set(it.id, { track, artists: String(it.a || '').split(/,\s*|\s+&\s+/).filter(Boolean), original: !!it.o || !track || /^(original sound|sonido original|som original|son original)/i.test(track) });
      live.order.push(it.id);
    }
    const s = $('#ttLive'); if (s) s.textContent = `leyendo tu lista de me gusta… ${live.order.length} videos`;
    return;
  }
  const L = live; live = null;
  if (m === 'cancel' && !L.order.length) return toast('sincronización de TikTok cancelada', { ms: 1800 });
  if (m.startsWith('err:')) return toast('no se pudo abrir TikTok', { sub: m.slice(4), kind: 'warn' });
  if (!L.order.length) return toast('no encontré tus me gusta de TikTok', { sub: L.tab ? 'tu lista está vacía' : 'iniciá sesión en la ventana y probá de nuevo', kind: 'warn', ms: 4000 });
  run(L.order, { like: L.like, known: L.known });
});

// ---------- el panel (pestaña TikTok de YouTube Music, o ventana desde la biblioteca) ----------
const fmtWhen = (t) => { if (!t) return 'nunca'; const d = new Date(t); return d.toDateString() === new Date().toDateString() ? 'hoy ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(); };
function accountHtml() {
  const user = P.get('tiktokUser');
  if (!host.canTikTok) return '<div class="tt-acc"><i class="av">♪</i><div><b>TikTok</b><span class="m">conectar tu cuenta funciona en la app de Petalwave (PC o Android); acá podés usar tu archivo de datos</span></div></div>';
  return `<div class="tt-acc"><i class="av">♪</i><div><b ${user ? 'data-raw' : ''}>${user ? '@' + esc(user) : 'sin conectar'}</b><span class="m">${user ? `última sincronización: ${fmtWhen(P.get('tiktokLast'))}${P.get('tiktokLastN') != null ? ` · ${P.get('tiktokLastN')} canciones nuevas` : ''}` : 'conectá tu cuenta y tus me gusta llegan a la playlist TikTok ♥'}</span></div><span class="sp"></span>
    <button class="go" data-tt="sync">${user ? 'sincronizar ahora' : 'conectar y sincronizar'}</button>${user ? '<button class="cb sm" data-tt="pl">ver TikTok ♥</button><button class="cb sm danger" data-tt="out">cerrar sesión</button>' : ''}</div>`;
}
function panelHtml() {
  return `<div class="tt-box">
    ${accountHtml()}
    <p class="m">Las canciones de los videos que te gustaron en TikTok van a la playlist <b>TikTok ♥</b>. Los videos con <i>sonido original</i> se pueden reconocer aparte (abajo) y cada vez se suma solo lo nuevo. ${host.canTikTok ? 'Se abre TikTok en una ventana: iniciás sesión vos (una sola vez, Petalwave no ve tu contraseña) y se lee tu pestaña «Me gusta».' : ''}</p>
    <div class="tt-where"><span>📁</span> <b>Las canciones sincronizadas quedan en Biblioteca → mis playlists → TikTok ♥</b></div>
    <span class="m" id="ttLive"></span>
    ${host.canTikTok ? `<label class="cfrow"><span>sincronizar solo una vez por día al abrir Petalwave</span><input type="checkbox" id="ttAuto" ${P.get('tiktokAuto') ? 'checked' : ''}></label>` : ''}
    <label class="cfrow"><span>también darles ♥ en Petalwave</span><input type="checkbox" id="ttLike" ${P.get('tiktokLike') ? 'checked' : ''}></label>
    <div id="ttProg"></div>
    ${origHtml()}
    <details class="tt-alt" ${host.canTikTok ? '' : 'open'}><summary>o con tu archivo de datos de TikTok</summary>
      <ol class="m">
        <li>En TikTok: <b>Perfil → ☰ → Ajustes y privacidad → Cuenta → Descargar tus datos</b>.</li>
        <li>Elegí formato <b>JSON</b> y pedí los datos. TikTok tarda un rato en prepararlos.</li>
        <li>En la pestaña <b>Descargar datos</b>, bajá el archivo y elegilo acá (el .zip tal cual).</li>
      </ol>
      <label class="cb tt-file">elegir archivo de TikTok (.zip, .json o .txt)<input type="file" class="ttFile" accept=".zip,.json,.txt" hidden></label>
      <div class="m" style="margin:10px 0 4px">o pegá links de videos de TikTok:</div>
      <textarea class="ttLinks" rows="3" style="width:100%" placeholder="https://www.tiktok.com/@…/video/…"></textarea>
      <p class="m">Tu archivo se lee en tu equipo y no se sube a ningún lado.</p>
    </details>
  </div>`;
}
let panelBox = null;
function bindPanel(box) {
  panelBox = box;
  paint(); paintOrig();
  const like = () => !!(box.querySelector('#ttLike') || {}).checked;
  const start = (ids) => {
    if (job && !job.finished) return toast('ya se están importando', { ms: 1600 });
    if (!ids.length) return toast('no encontré videos que te gustaron en ese archivo', { sub: 'elegí el .zip o el .json de "Descargar tus datos"', kind: 'warn', ms: 3500 });
    run(ids, { like: like() });
  };
  box.querySelector('.ttFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const ids = await readExport(f); toast(`${ids.length} videos que te gustaron`, { ms: 1800 }); start(ids); }
    catch (err) { toast('no pude leer el archivo', { sub: err.message, kind: 'warn' }); }
  };
  box.querySelector('.ttLinks').onchange = (e) => start([...new Set(idsIn(e.target.value))]);
  const lk = box.querySelector('#ttLike'); if (lk) lk.onchange = (e) => P.set('tiktokLike', e.target.checked);
  const au = box.querySelector('#ttAuto'); if (au) au.onchange = (e) => P.set('tiktokAuto', e.target.checked);
  box.querySelectorAll('[data-tt]').forEach((b) => (b.onclick = async () => {
    const a = b.dataset.tt;
    if (a === 'sync') syncTikTok({ like: like() });
    if (a === 'orig') recognizeOriginals();
    if (a === 'out') { if (live) return; P.set('tiktokUser', ''); syncTikTok({ logout: true }); }
    if (a === 'pl') { const pid = P.get('tiktokPl'); if (pid) { (await import('./library.js')).go({ type: 'pl', key: pid }); bus.emit('ws', 'music'); } else toast('todavía no hay canciones de TikTok', { ms: 1600 }); }
  }));
}
// pestaña TikTok (workspace de YouTube Music)
export function renderTikTokTab(box) { box.innerHTML = `<div class="tt-tab">${panelHtml()}</div>`; bindPanel(box); }
const repaintPanel = () => { if (panelBox && panelBox.isConnected && panelBox.querySelector('.tt-box')) { const y = panelBox.scrollTop; panelBox.querySelector('.tt-box').outerHTML = panelHtml(); bindPanel(panelBox); panelBox.scrollTop = y; } };

export async function openTikTok() {
  const running = job && !job.finished;
  await modal({
    title: 'Me gusta de TikTok',
    wide: true,
    html: panelHtml(),
    onOpen: (box) => bindPanel(box),
    actions: [{ label: running ? 'cerrar (sigue en segundo plano)' : 'cerrar', value: null }, { label: 'detener', fn: () => { if (job) job.stop = true; return false; } }],
  });
}
export const _readExport = readExport;
export const _likesFromJson = likesFromJson;

// sincronizar solo, una vez por día, si lo pediste (abre la ventana de TikTok un ratito)
export function initTikTok() {
  if (!P.get('tiktokAuto') || !host.canTikTok) return;
  if (Date.now() - (+P.get('tiktokLast') || 0) < 20 * 3600e3) return;
  setTimeout(() => syncTikTok({}), 25000);
}
