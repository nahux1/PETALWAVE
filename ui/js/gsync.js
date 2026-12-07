// ☁ cuenta de Petalwave (= tu cuenta de Google): tus playlists y ♥ iguales en todos tus Petalwave (PC y celulares).
// Se guardan en tu Google Drive, en la carpeta oculta de la app (ver src/gdrive.js y server.py g_*). Las canciones
// (los archivos) no se suben: en cada equipo una canción suena desde su archivo si lo tiene, si no online.
// Cómo se juntan: cada playlist tiene un id propio en Drive ("uid"). Cada equipo recuerda qué playlist suya es cuál
// y cómo estaba la última vez ("base"): lo que se agregó en cualquier lado se agrega, lo que se sacó se saca.
// Una canción se reconoce en todos lados por su id de YouTube ("yt:…") o por título + artista ("f:…").
import { $, api, bus, esc, toast, ago, norm, confirm2 } from './core.js';
import { D, T, mainArtist, loadPlaylists } from './data.js';

export const G = { status: null, busy: false, last: 0, error: '' };
const EMPTY = () => ({ v: 1, updated: 0, playlists: {}, deleted: {}, meta: {} });
const uid = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const artistKey = (t) => norm(mainArtist(t));
export const fileKey = (t) => 'f:' + norm(t.title) + '|' + artistKey(t);

// ---------- canción de este equipo ↔ clave que entienden todos ----------
export function keyOf(id) {
  if (typeof id !== 'string') return null;
  if (id.startsWith('yt_')) return 'yt:' + id.slice(3);
  const t = T(id);
  if (!t) return null;
  if (t.ytId) return 'yt:' + t.ytId;
  if (/^[0-9a-f]{16}$/.test(id) || id.startsWith('lk_')) return t.title ? fileKey(t) : null;
  return null;
}
export function resolver() {
  const byYt = new Map(), byKey = new Map();
  for (const t of D.tracks) { if (t.ytId && !byYt.has(t.ytId)) byYt.set(t.ytId, t.id); const k = fileKey(t); if (!byKey.has(k)) byKey.set(k, t.id); }
  // en el celular vinculado a la PC: también las canciones de la PC (suenan por la WiFi)
  for (const t of D.remote.values()) if (t.linked && !t.here) { const k = fileKey(t); if (!byKey.has(k)) byKey.set(k, t.id); }
  return (k) => {
    if (k.startsWith('yt:')) return byYt.get(k.slice(3)) || 'yt_' + k.slice(3);
    if (k.startsWith('f:')) return byKey.get(k) || null;
    return null;
  };
}

// junta dos listas: lo agregado en cualquiera de las dos se agrega, lo sacado en una se saca
export function merge(a, c, base) {
  const sa = new Set(a), sc = new Set(c), gone = new Set();
  for (const k of base || []) if (!sa.has(k) || !sc.has(k)) gone.add(k);
  const out = [], seen = new Set();
  for (const k of [...a, ...c]) if (!seen.has(k) && !gone.has(k)) { seen.add(k); out.push(k); }
  return out;
}
const uniq = (xs) => [...new Set(xs.filter(Boolean))];
const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);

// ---------- una vuelta de sincronización ----------
// ops: funciones del servidor de playlists (se pueden reemplazar en las pruebas)
export async function syncOnce(io = {}) {
  const pl = io.pl || ((b) => api.post('/api/playlists', b));
  const cloud = io.read ? await io.read() : await api.get('/api/gsync/doc');
  const doc = cloud.doc && cloud.doc.v === 1 ? cloud.doc : EMPTY();
  const before = JSON.stringify(doc);
  const st = io.state ? await io.state() : await api.get('/api/gsync/state');
  st.map = st.map || {}; st.base = st.base || {}; st.names = st.names || {};
  // la lista de playlists se lee del servidor (no la que tiene esta ventana en memoria, que puede estar vieja)
  const locals = io.locals ? io.locals() : (await api.get('/api/playlists')).items;
  const byId = new Map(locals.map((p) => [p.id, p]));
  const resolve = io.resolve || resolver();
  const kOf = io.keyOf || keyOf;
  const now = Date.now();
  let changes = 0;
  // 1) "Me gusta" es siempre la misma en todos lados
  if (byId.has('liked') || doc.playlists.liked) st.map.liked = 'liked';
  // 2) playlists que se borraron
  for (const [lid, u] of Object.entries(st.map)) {
    if (lid === 'liked') continue;
    if (!byId.has(lid)) {   // la borraste en este equipo: se borra en todos
      if (doc.playlists[u]) { delete doc.playlists[u]; doc.deleted[u] = now; changes++; }
      delete st.map[lid]; delete st.base[u]; delete st.names[u];
    } else if (!doc.playlists[u] && doc.deleted[u]) {   // la borraron en otro equipo
      await pl({ id: lid, delete: true }); byId.delete(lid); changes++;
      delete st.map[lid]; delete st.base[u]; delete st.names[u];
    } else if (!doc.playlists[u]) { delete st.map[lid]; delete st.base[u]; }   // Drive vacío (otra cuenta): se vuelve a subir
  }
  // 3) las nuevas: mismo nombre = la misma playlist
  const mapped = new Set(Object.values(st.map));
  const freeByName = new Map();
  for (const [u, p] of Object.entries(doc.playlists)) if (!mapped.has(u) && u !== 'liked') { const n = norm(p.name); if (!freeByName.has(n)) freeByName.set(n, u); }
  for (const p of byId.values()) {
    if (p.id === 'liked' || st.map[p.id]) continue;
    let u = freeByName.get(norm(p.name));
    if (u) freeByName.delete(norm(p.name));
    else { u = uid(); doc.playlists[u] = { name: p.name, tracks: [], updated: now }; changes++; }
    st.map[p.id] = u; mapped.add(u);
  }
  for (const [u, p] of Object.entries(doc.playlists)) {
    if (mapped.has(u)) continue;
    if (u === 'liked') { st.map.liked = 'liked'; mapped.add(u); continue; }
    const np = await pl({ create: { name: p.name, tracks: [] } });
    byId.set(np.id, np); st.map[np.id] = u; mapped.add(u); changes++;
  }
  // 4) juntar canciones (y nombres)
  for (const [lid, u] of Object.entries(st.map)) {
    let lp = byId.get(lid);
    if (!lp && lid === 'liked') lp = { id: 'liked', name: 'Me gusta', tracks: [] };
    if (!lp) continue;
    const cp = doc.playlists[u] || (doc.playlists[u] = { name: lp.name, tracks: [], updated: now, ...(u === 'liked' ? { liked: true } : {}) });
    const base = st.base[u] || [];
    // claves que este equipo no puede mostrar (canción que no tenés y no está online) cuentan como presentes: no se borran
    const a = uniq([...lp.tracks.map(kOf), ...base.filter((k) => !resolve(k) && (cp.tracks || []).includes(k))]);
    const res = merge(a, cp.tracks || [], base);
    // la playlist de este equipo se toca lo mínimo: se sacan las que se sacaron en otro lado y se suman las nuevas.
    // Lo que no se puede reconocer (archivo que ya no está, la misma canción dos veces) queda como estaba.
    const resSet = new Set(res), aSet = new Set(a);
    const kept = lp.tracks.filter((id) => { const k = kOf(id); return !k || resSet.has(k); });
    const have = new Set(kept);
    const ids = kept.slice();
    for (const k of res) if (!aSet.has(k)) { const id = resolve(k); if (id && !have.has(id)) { have.add(id); ids.push(id); } }
    if (!same(ids, lp.tracks)) {
      if (lid === 'liked' && !byId.has('liked')) { for (const id of ids.slice().reverse()) await pl({ like: { id, on: true } }); }
      else await pl({ id: lid, set: ids });
      changes++;
    }
    if (!same(res, cp.tracks || [])) { cp.tracks = res; cp.updated = now; }
    if (u !== 'liked' && lp.name !== cp.name) {
      if (st.names[u] && lp.name !== st.names[u]) { cp.name = lp.name; cp.updated = now; }   // la renombraste acá
      else { await pl({ id: lid, rename: cp.name }); changes++; }
    }
    st.names[u] = cp.name;
    st.base[u] = res;
    // datos de las canciones sin id de YouTube (para mostrarlas en los equipos que no las tienen)
    for (const id of lp.tracks) { const k = kOf(id); if (k && k.startsWith('f:') && !doc.meta[k]) { const t = T(id); if (t) doc.meta[k] = { t: t.title, a: t.artist || '', al: t.album || '', d: Math.round(t.duration || 0) }; } }
  }
  // borrados viejos (más de 90 días) ya no hacen falta
  for (const [u, at] of Object.entries(doc.deleted)) if (now - at > 90 * 864e5) delete doc.deleted[u];
  let version = cloud.version;
  if (JSON.stringify(doc) !== before) {
    doc.updated = now;
    const w = io.write ? await io.write(doc, version) : await api.post('/api/gsync/doc', { doc, version });
    version = w.version; changes++;
  }
  st.version = version; st.last = now;
  if (io.saveState) await io.saveState(st); else await api.post('/api/gsync/state', st);
  return { changes, playlists: Object.keys(st.map).length };
}

export async function syncNow(quiet) {
  if (G.busy) return;
  if (!G.status || !G.status.signedIn) return;
  G.busy = true; bus.emit('gsync:status');
  try {
    let r;
    for (let i = 0; i < 3; i++) {
      try { r = await syncOnce(); break; }
      catch (e) { if (!/otro equipo/.test(e.message) || i === 2) throw e; }   // otro equipo guardó justo: se vuelve a juntar
    }
    G.error = ''; G.last = Date.now();
    await loadPlaylists();
    if (!quiet) toast('☁ playlists y ♥ al día con tu cuenta ✓', { sub: G.status.email, ms: 2200 });
    return r;
  } catch (e) {
    G.error = e.message;
    if (/iniciá sesión|no iniciaste/.test(e.message)) G.status = await api.get('/api/gsync').catch(() => G.status);
    if (!quiet) toast('no se pudo juntar con tu cuenta', { sub: e.message, kind: 'warn', ms: 4500 });
  } finally { G.busy = false; bus.emit('gsync:status'); }
}

export async function signIn() {
  try {
    const { url } = await api.post('/api/gsync/login', {});
    window.open(url, '_blank');   // en la app se abre en tu navegador
    toast('iniciá sesión con Google en el navegador', { sub: 'después volvé a Petalwave', ms: 6000 });
  } catch (e) { toast(e.message, { kind: 'warn' }); }
}

// ---------- ajustes ----------
export function gsyncSettingsHtml(tipFn) {
  return `<div class="cfgsec" id="cfg-gsync" hidden><h3>☁ cuenta de Petalwave ${tipFn('Iniciás sesión con tu cuenta de Google y tus playlists y ♥ quedan iguales en todos tus Petalwave (PC y celulares), estén donde estén. Se guardan en tu Google Drive, en una carpeta oculta que solo usa Petalwave: no ve el resto de tu Drive y no hay ningún servidor de Petalwave en el medio. Las canciones no se suben: en cada equipo suenan desde el archivo si lo tiene, si no online.')}</h3><div id="cGsBox"></div></div>`;
}
export async function bindGsyncSettings() {
  const sec = $('#cfg-gsync'), box = $('#cGsBox'); if (!sec || !box) return;
  try { G.status = await api.get('/api/gsync'); } catch {}
  const s = G.status || {};
  sec.hidden = !s.configured;
  if (!s.configured) return;
  box.innerHTML = !s.signedIn
    ? `<div class="cfrow"><span>iniciar sesión con Google<span class="m">tus playlists y ♥ en todos tus Petalwave</span></span><button class="cb sm go" data-gs="in">☁ iniciar sesión</button></div>`
    : `<div class="cfrow"><span>conectado como <b data-raw>${esc(s.email || 'tu cuenta')}</b><span class="m">${G.busy ? 'juntando…' : G.error ? 'error: ' + esc(G.error) : G.last ? 'al día ' + ago(G.last) : 'todavía no se juntó'}</span></span><button class="cb sm" data-gs="sync">⟳ juntar ahora</button></div>
       <div class="cfrow"><span>cerrar sesión<span class="m">tus playlists quedan en este equipo y en tu Drive</span></span><button class="cb sm danger" data-gs="out">cerrar sesión</button></div>`;
  box.querySelectorAll('[data-gs]').forEach((b) => (b.onclick = async () => {
    const a = b.dataset.gs;
    if (a === 'in') signIn();
    if (a === 'sync') await syncNow();
    if (a === 'out' && (await confirm2('Cerrar sesión', `¿Cerrar la sesión de ${esc(s.email)}? Tus playlists quedan acá y en tu Drive; este equipo deja de juntarse.`, 'cerrar sesión', true))) { G.status = await api.post('/api/gsync/logout', {}); G.last = 0; toast('sesión cerrada'); }
    bindGsyncSettings();
  }));
}

export async function initGsync() {
  try { G.status = await api.get('/api/gsync'); } catch { return; }
  bus.on('sse:gsync', async (s) => { G.status = s; toast('☁ sesión iniciada' + (s && s.email ? ' como ' + s.email : ''), { sub: 'juntando tus playlists y ♥…', ms: 3500 }); bindGsyncSettings(); await syncNow(true); bindGsyncSettings(); });
  bus.on('gsync:status', () => { if ($('#cGsBox')) bindGsyncSettings(); });
  // sola: al abrir, cada 10 minutos, al volver a la app y un rato después de cambiar una playlist
  let t = 0, lastHash = '';
  const hash = () => JSON.stringify(D.playlists.map((p) => [p.id, p.name, p.tracks.length, p.updated]));
  const soon = (ms) => { clearTimeout(t); t = setTimeout(async () => { if (G.status && G.status.signedIn) { await syncNow(true); lastHash = hash(); } }, ms); };
  soon(15000);
  setInterval(() => soon(0), 10 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - G.last > 60e3) soon(2000); });
  bus.on('pl:loaded', () => { if (!G.busy && lastHash && hash() !== lastHash) soon(20000); });
}
