// 💻📱 vincular PC y celular
// En la PC: ajustes → vincular → se muestra un código QR (dirección de la PC en tu WiFi + una clave secreta).
// En el celular: ajustes → vincular → escaneás ese código. Desde ahí:
// - "💻 <tu PC>" en la biblioteca: tus canciones de la PC, suenan por la WiFi sin copiarlas (ids "lk_…");
// - podés bajar al celular las que quieras (quedan en Música/Petalwave PC);
// - las playlists y los ♥ se juntan solos cada 10 minutos (lo que agregás o sacás en un lado pasa al otro).
// Nunca se borra una playlist del otro lado ni un archivo. El servidor de la PC está en src/remote.js; el del celular,
// en android/…/server.py (link_*).
import { $, api, bus, esc, toast, modal, confirm2, ago, fmtSize, norm } from './core.js';
import { D, T, mainArtist, loadPlaylists, remoteTrack } from './data.js';

const isAndroid = !!window.PetalwaveNative;
export const PC = { status: null, items: [], loaded: false };

// ---------- en el celular: las canciones de la PC ----------
function register(it) {
  const t = {
    id: it.id, linked: true, remote: false, pcId: it.pcId, here: it.here || '', title: it.title || '', artist: it.artist || '', albumArtist: it.albumArtist || '',
    album: it.album || '', duration: it.duration || 0, ext: it.ext || '', bitrate: 0, video: !!it.video, hasCover: !!it.hasCover, added: it.added || 0,
    name: it.title || '', genre: it.genre || '', year: it.year || null, trackNo: it.trackNo || null, discNo: it.discNo || null, size: it.size || 0, ytId: it.ytId || '', available: true,
  };
  t._s = norm([t.title, t.artist, t.album].join(' '));
  t._a = mainArtist(t);
  D.remote.set(t.id, t);   // en memoria nada más: no ocupa la caché de las canciones online
  return t;
}
export async function loadPcLibrary() {
  if (!isAndroid) return [];
  try {
    const r = await api.get('/api/link/library');
    PC.status = r.status;
    PC.items = (r.items || []).map(register);
  } catch { PC.items = []; }
  PC.loaded = true;
  bus.emit('link:lib');
  return PC.items;
}
export const pcName = () => (PC.status && PC.status.name) || 'mi PC';
export const isPcLinked = () => !!(PC.status && PC.status.linked);

export async function syncNow(quiet) {
  try {
    const r = await api.post('/api/link/sync', {});
    await loadPlaylists();
    if (!quiet) toast('playlists y ♥ juntas con ' + pcName() + ' ✓', { sub: r.added || r.removed ? `${r.added} agregadas · ${r.removed} sacadas` : 'ya estaban iguales', ms: 2600 });
  } catch (e) { if (!quiet) toast('no se pudo juntar con la PC', { sub: e.message, kind: 'warn', ms: 4500 }); }
}

export async function downloadFromPc(tracks) {
  const todo = tracks.filter((t) => t && t.linked && !t.here);
  if (!todo.length) return toast('ya tenés todas en el celular ✓', { ms: 1800 });
  const size = todo.reduce((a, t) => a + (t.size || 0), 0);
  if (!(await confirm2('Bajar al celular', `¿Bajar ${todo.length} ${todo.length === 1 ? 'canción' : 'canciones'} (${fmtSize(size)}) de ${esc(pcName())}? Quedan en Música/Petalwave PC y suenan sin la PC.`, 'bajar'))) return;
  try { await api.post('/api/link/download', { ids: todo.map((t) => t.id) }); toast(`bajando ${todo.length} de ${pcName()} ⇣`, { sub: 'en segundo plano, por la WiFi', ms: 2400 }); }
  catch (e) { toast(e.message, { kind: 'warn' }); }
}

// ---------- pasar la música entre el celular y la PC ----------
// "📲 traer": el celular sigue con lo que suena en la PC (mismo punto, misma cola) y la PC se pausa.
// "💻 seguir en la PC": al revés. Cada canción se busca en el otro lado: por su id de la PC, por título y artista,
// o, si no está, online por YouTube Music. Lo que no aparece se saltea.
const key = (title, artist) => norm(title).replace(/\s+/g, ' ').trim() + '|' + norm(mainArtist({ artist })).trim();
function resolve(list) {
  const byKey = new Map();
  for (const t of D.tracks) { const k = key(t.title, t.artist); if (!byKey.has(k)) byKey.set(k, t.id); }
  const byPc = new Map(PC.items.map((x) => [x.pcId, x]));
  return list.map((t) => {
    if (!t) return null;
    if (isAndroid) { const x = byPc.get(t.id); if (x) return x.here && T(x.here) ? x.here : x.id; }
    else if (t.id && D.byId.has(t.id)) return t.id;
    const k = byKey.get(key(t.title, t.artist));
    if (k) return k;
    if (t.yt) return remoteTrack({ videoId: t.yt, title: t.title, artists: [t.artist], duration: t.dur }).id;
    return null;
  });
}
async function playResolved(list, index, pos, playing) {
  const player = await import('./player.js'), { engine } = await import('./audio.js');
  const ids = resolve(list);
  let i = ids.slice(0, index + 1).filter(Boolean).length - 1;
  const first = ids[index];
  const ok = ids.filter(Boolean);
  if (!ok.length) return 0;
  if (!first) { i = Math.max(0, i + 1); pos = 0; }   // la que sonaba no está: arranca con la que sigue
  player.playList(ok, Math.min(i, ok.length - 1), { startAt: pos });
  if (!playing) setTimeout(() => { if (!engine.paused) player.toggle(); }, 600);
  return ok.length;
}
export async function bringFromPc() {
  if (!PC.loaded) await loadPcLibrary();
  let r;
  try { r = await api.get('/api/link/now'); } catch (e) { return toast('no se pudo hablar con la PC', { sub: e.message, kind: 'warn', ms: 4500 }); }
  const st = r.state || {};
  if (!st.q || !st.q.length) return toast(`en ${pcName()} no está sonando nada`, { ms: 2400 });
  const pos = (st.pos || 0) + (st.playing && r.at ? Math.max(0, (r.now - r.at) / 1000) : 0);
  const n = await playResolved(st.q, 0, pos, true);
  if (!n) return toast('esas canciones no están en el celular ni online', { kind: 'warn' });
  api.post('/api/link/now', { cmd: 'pause' }).catch(() => {});
  toast(`📲 sigue acá lo que sonaba en ${pcName()}`, { sub: `${n} ${n === 1 ? 'canción' : 'canciones'} en la cola`, ms: 2600 });
}
// en la PC: "📱 seguir en el celular"
export async function sendToPhone() {
  try { await api.post('/api/link/sendphone', {}); } catch (e) { return toast('no se pudo', { sub: e.message, kind: 'warn' }); }
  toast('📱 listo: abrí Petalwave en el celular', { sub: 'sigue ahí en el mismo segundo y acá se pausa · vale por 3 minutos', ms: 4500 });
}
export async function sendToPc() {
  const { handoffQueue } = await import('./remotectl.js'), { engine } = await import('./audio.js'), player = await import('./player.js');
  const tracks = handoffQueue();
  if (!tracks.length) return toast('no está sonando nada para pasar', { ms: 2000 });
  try { await api.post('/api/link/now', { handoff: { tracks, index: 0, pos: engine.time || 0, playing: true } }); }
  catch (e) { return toast('no se pudo pasar a la PC', { sub: e.message, kind: 'warn', ms: 4500 }); }
  if (!engine.paused) player.toggle();
  toast(`💻 sigue en ${pcName()}`, { ms: 2200 });
}

// ---------- en el celular: mirar la PC cada 30 s mientras la app está a la vista ----------
// - si la PC aparece en la WiFi (llegaste a casa) y estás escuchando: "¿seguís en la PC?"
// - si en la PC tocaron "📱 seguir en el celular": se trae sola
// Con la app en segundo plano no se mira (no gasta batería): se mira apenas la abrís.
let seenPc = null, tookSend = +(localStorage.getItem('pw-link-took') || 0), watchT = 0;
async function watchPc() {
  if (!isPcLinked() || document.body.classList.contains('app-bg')) return;
  let r = null;
  try { r = await api.get('/api/link/now'); } catch { seenPc = false; return; }
  const was = seenPc; seenPc = true;
  if (r.send && r.send.at > tookSend) {
    tookSend = r.send.at; localStorage.setItem('pw-link-took', String(tookSend));
    return bringFromPc();
  }
  const { engine } = await import('./audio.js');
  if (was === false && !engine.paused) toast(`🏠 ${pcName()} está cerca`, { sub: '¿seguís escuchando en la PC?', ms: 9000, action: { label: '💻 seguir en la PC', fn: sendToPc } });
}
function startWatch() {
  clearInterval(watchT);
  watchT = setInterval(watchPc, 30e3);
  setTimeout(watchPc, 3000);
  document.addEventListener('pw-visible', (e) => { if (e.detail !== false) setTimeout(watchPc, 800); });
}

// el código QR / de texto de la PC
async function pairDialog() {
  const { startScan, stopScan } = await import('./share.js');
  const canCam = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const r = await modal({
    title: '💻 vincular con la PC',
    html: `<ol class="m"><li>En la PC abrí Petalwave → <b>ajustes → vincular PC y celular</b> y activalo.</li><li>Escaneá el código QR que aparece${canCam ? '' : ' (o pegá el código de texto)'}. El celular y la PC tienen que estar en la <b>misma WiFi</b>.</li></ol>
      <textarea id="lkCode" rows="3" placeholder="PWL1.…" style="width:100%"></textarea>
      ${canCam ? '<div class="scanbox" id="scanBox" hidden><video id="scanVid" playsinline muted></video><div class="m" id="scanMsg">apuntá la cámara al código QR de la PC…</div></div>' : ''}`,
    actions: [
      ...(canCam ? [{ label: 'escanear QR', fn: (box) => { startScan(box, '#lkCode', /PWL1\./); return false; } }] : []),
      { label: 'cancelar', value: null },
      { label: 'vincular', primary: true, fn: (box) => box.querySelector('#lkCode').value.trim() || false },
    ],
  });
  stopScan();
  if (!r || typeof r !== 'string') return false;
  toast('buscando la PC en tu WiFi…', { ms: 1800 });
  try {
    PC.status = await api.post('/api/link/pair', { code: r });
    toast('✓ vinculado con ' + pcName(), { sub: 'tus canciones de la PC están en Biblioteca → 💻 ' + pcName() + ' · las playlists se juntan solas', ms: 5000 });
    await loadPcLibrary();
    setTimeout(() => loadPlaylists(), 4000);
    return true;
  } catch (e) { toast('no se pudo vincular', { sub: e.message, kind: 'warn', ms: 6000 }); return false; }
}

// ---------- ajustes ----------
export function linkSettingsHtml(tipFn) {
  const tip = 'Junta Petalwave de la PC y del celular por la WiFi de tu casa: el celular ve y escucha tu biblioteca de la PC, puede bajar las canciones que quieras y las playlists y los ♥ quedan iguales en los dos. Sin la clave del código QR nadie puede conectarse; "cambiar la clave" desconecta al celular.';
  return `<div class="cfgsec" id="cfg-link"><h3>💻📱 vincular PC y celular ${tipFn(tip)}</h3><div id="cLinkBox"><div class="m">cargando…</div></div></div>`;
}
export async function bindLinkSettings() {
  const box = $('#cLinkBox'); if (!box) return;
  if (isAndroid) {
    let st = {}; try { st = await api.get('/api/link'); PC.status = st; } catch {}
    const dl = st.dl || {};
    box.innerHTML = !st.linked
      ? `<div class="cfrow"><span>vincular con la PC<span class="m">escuchá tu biblioteca de la PC y juntá playlists y ♥</span></span><button class="cb sm go" data-lk="pair">💻 vincular</button></div>`
      : `<div class="cfrow"><span>vinculado con <b data-raw>${esc(st.name)}</b><span class="m">${st.online === false ? 'la PC no está en esta WiFi ahora' : 'en la misma WiFi'} · ${st.tracks} ${st.tracks === 1 ? 'canción' : 'canciones'} · juntado ${st.last ? ago(st.last) : 'nunca'}${st.summary ? ' · ' + esc(st.summary) : ''}${dl.busy ? ` · bajando ${dl.done}/${dl.total}` : ''}</span></span><button class="cb sm" data-lk="sync">⟳ juntar ahora</button></div>
        <label class="cfrow"><span>juntar playlists y ♥ solas<span class="m">cada 10 minutos, cuando estés en la misma WiFi</span></span><input type="checkbox" data-lk="auto" ${st.auto !== false ? 'checked' : ''}></label>
        <div class="cfrow"><span>canciones de la PC</span><button class="cb sm" data-lk="open">💻 ver</button></div>
        <div class="cfrow"><span>pasar la música<span class="m">sigue en el mismo segundo, con la misma cola</span></span><span><button class="cb sm" data-lk="bring">📲 traer de la PC</button> <button class="cb sm" data-lk="send">💻 seguir en la PC</button></span></div>
        <div class="cfrow"><span>dejar de juntar<span class="m">lo que ya está en el celular queda</span></span><button class="cb sm danger" data-lk="unpair">desvincular</button></div>`;
    box.querySelectorAll('[data-lk]').forEach((b) => {
      const a = b.dataset.lk;
      if (a === 'auto') { b.onchange = () => api.post('/api/link/config', { auto: b.checked }); return; }
      b.onclick = async () => {
        if (a === 'pair') { if (await pairDialog()) bindLinkSettings(); }
        if (a === 'sync') { await syncNow(); bindLinkSettings(); }
        if (a === 'bring') bringFromPc();
        if (a === 'send') sendToPc();
        if (a === 'open') { (await import('./library.js')).go({ type: 'pc' }); bus.emit('ws', 'music'); }
        if (a === 'unpair' && (await confirm2('Desvincular', `¿Dejar de juntar con ${esc(st.name)}? Las canciones que bajaste y tus playlists quedan en el celular.`, 'desvincular', true))) {
          await api.post('/api/link/unpair', {}); PC.status = null;
          for (const id of [...D.remote.keys()]) if (id.startsWith('lk_')) D.remote.delete(id);
          PC.items = []; bus.emit('link:lib'); bindLinkSettings();
        }
      };
    });
    return;
  }
  // PC
  let st = {}; try { st = await api.get('/api/link'); } catch {}
  box.innerHTML = `<label class="cfrow"><span>dejar que el celular se vincule<span class="m">${st.on ? (st.urls && st.urls.length ? 'activado · ' + esc(st.urls[0].replace(/^http:\/\/|\/$/g, '')) : 'activado, pero la PC no está en una red') : st.error ? 'no se pudo: ' + esc(st.error) : 'apagado'}${st.phone ? ' · celular conectado ' + ago(st.phone.at) : ''}</span></span><input type="checkbox" id="cLink" ${st.on ? 'checked' : ''}></label>
    <div class="cfrow"><span>vincular un celular<span class="m">en el celular: ajustes → vincular PC y celular</span></span><button class="cb sm" id="cLinkQr">📱 mostrar código QR</button></div>
    ${st.on ? `<div class="cfrow"><span>pasar la música al celular<span class="m">lo que suena acá sigue en el celular, en el mismo segundo (se pasa cuando abrís Petalwave en el celular, hasta 3 minutos)</span></span><button class="cb sm" id="cLinkSend">📱 seguir en el celular</button></div>` : ''}`;
  const sb = $('#cLinkSend'); if (sb) sb.onclick = sendToPhone;
  const c = $('#cLink');
  c.onchange = async () => { st = await api.post('/api/link/config', { on: c.checked }); (await import('./remotectl.js')).setPushing(st.on); bindLinkSettings(); if (st.on) showLinkQr(); };
  $('#cLinkQr').onclick = async () => { if (!c.checked) { await api.post('/api/link/config', { on: true }); bindLinkSettings(); } showLinkQr(); };
}

const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function showLinkQr() {
  const st = await api.get('/api/link');
  if (!st.on) return toast('activá primero "dejar que el celular se vincule"', { kind: 'warn' });
  if (!st.urls || !st.urls.length) return toast('esta PC no está conectada a una red WiFi o de cable', { kind: 'warn' });
  const code = 'PWL1.' + b64u(JSON.stringify({ k: st.key, u: st.urls, n: st.name }));
  let svg = '';
  try {
    const { loadScript } = await import('./share.js');
    const qrcode = await loadScript('/ui/vendor/qrcode.js', 'qrcode');
    const qr = qrcode(0, 'M'); qr.addData(code, 'Byte'); qr.make();
    svg = qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
  } catch (e) { svg = `<div class="warn">${esc(e.message)}</div>`; }
  await modal({
    title: '💻📱 vincular PC y celular',
    html: `<div class="qrbox">${svg}</div>
      <p class="m">En el celular: Petalwave → <b>ajustes → vincular PC y celular → vincular</b> y escaneá este código. Los dos tienen que estar en la misma WiFi.</p>
      <p class="m">El celular va a ver tus ${st.tracks} canciones (suenan por la WiFi, o las bajás), y las playlists y los ♥ se juntan solos. No puede borrar nada de la PC.</p>
      ${window.pwHost && window.pwHost.electron
        ? '<p class="m">Si el celular no encuentra la PC: dejá pasar el puerto <b>3738</b> en el firewall (por ejemplo <code>sudo ufw allow from 192.168.0.0/16 to any port 3738 proto tcp</code>, o en firewalld: <code>sudo firewall-cmd --add-port=3738/tcp --permanent</code>).</p>'
        : '<p class="m">Si el celular no encuentra la PC: en la carpeta de Petalwave, doble clic en <b>permitir-control-remoto.bat</b> (deja pasar al celular por el firewall de Windows, solo en tu red).</p>'}
      <details><summary class="m">código de texto</summary><textarea class="qrcode-txt" readonly rows="3">${esc(code)}</textarea></details>`,
    actions: [{ label: 'cambiar la clave', fn: async () => { await api.post('/api/link/config', { on: true, regen: true }); toast('clave nueva: el celular tiene que escanear de nuevo'); bindLinkSettings(); return true; } }, { label: 'listo', primary: true, value: true }],
  });
}

export function initLink() {
  bus.on('sse:pl', () => loadPlaylists().catch(() => {}));   // el celular cambió playlists en la PC
  if (!isAndroid) {
    // el celular pasó su música a esta PC
    bus.on('sse:handoff', async (h) => {
      if (!h || !Array.isArray(h.tracks)) return;
      const n = await playResolved(h.tracks, h.index || 0, h.pos || 0, h.playing !== false);
      toast(n ? `📱 sigue acá lo que sonaba en ${h.from || 'el celular'}` : 'esas canciones no están en esta PC ni online', n ? { sub: `${n} ${n === 1 ? 'canción' : 'canciones'} en la cola`, ms: 2600 } : { kind: 'warn' });
    });
    return;
  }
  let lastDl = false;
  bus.on('sse:link', (st) => {
    if (!st) return;
    const was = PC.status; PC.status = st;
    if (st.last && (!was || was.last !== st.last)) loadPlaylists().catch(() => {});
    if (lastDl && !(st.dl && st.dl.busy)) { toast(`listo: ${st.dl.done - st.dl.fail} canciones de ${pcName()} en el celular ✓`, { sub: st.dl.fail ? `${st.dl.fail} no se pudieron bajar` : 'están en tu biblioteca', ms: 4000 }); loadPcLibrary(); }
    lastDl = !!(st.dl && st.dl.busy);
    bus.emit('link:status');
  });
  bus.on('lib:loaded', () => { if (isPcLinked()) loadPcLibrary(); });
  setTimeout(loadPcLibrary, 1500);
  startWatch();
}
