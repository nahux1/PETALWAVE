// ❀ ¿qué suena? — reconocer una canción con el micrófono (como hacen las apps de reconocimiento de música)
// Graba 10 segundos, saca una huella del audio en tu equipo (fingerprint.js, inspirado en SongRec) y la busca sin
// necesidad de clave. Si no la encuentra y cargaste una clave de AudD, prueba también con AudD. Solo se graba cuando tocás.
import { $, api, bus, esc, icon, toast, local, P } from './core.js';
import { chooseFormat } from './dlpick.js';
import { D, T, remoteTrack, plOp, loadPlaylists } from './data.js';
import { playList, current } from './player.js';
import { engine } from './audio.js';
import { toggleLike } from './likes.js';
import { signature, toBase64, blobTo16k } from './fingerprint.js';

const SECS = 10;
const HIST = 'pw-recog';
let rec = null, stream = null, raf = 0, resumeAfter = false;

function overlay() {
  let o = $('#recog');
  if (o) return o;
  o = document.createElement('div');
  o.id = 'recog'; o.className = 'recog'; o.hidden = true;
  o.innerHTML = `<div class="rc-box"><button class="ico rc-x" title="cerrar (esc)">${icon('x')}</button><div class="rc-main" id="rcMain"></div><div class="rc-hist" id="rcHist"></div></div>`;
  document.body.appendChild(o);
  o.querySelector('.rc-x').onclick = close;
  o.addEventListener('click', (e) => { if (e.target === o) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !o.hidden) { e.stopPropagation(); close(); } }, true);
  return o;
}

function stopMic() {
  cancelAnimationFrame(raf);
  try { if (rec && rec.state !== 'inactive') rec.stop(); } catch {}
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null; rec = null;
}
export function close() {
  stopMic();
  const o = $('#recog'); if (o) o.hidden = true;
  if (resumeAfter) { resumeAfter = false; engine.play(); }
}

function paintHist() {
  const h = local.get(HIST, []) || [];
  $('#rcHist').innerHTML = h.length ? `<div class="rc-hh">reconocidas antes</div>` + h.slice(0, 8).map((x, i) => `<div class="rc-hi" data-h="${i}">${x.art ? `<img src="${esc(x.art)}" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : '<i>♪</i>'}<div><b>${esc(x.title)}</b><span>${esc(x.artist)} · ${new Date(x.at).toLocaleDateString()}</span></div></div>`).join('') : '';
  $('#rcHist').querySelectorAll('[data-h]').forEach((el) => (el.onclick = () => showResult(h[+el.dataset.h], true)));
  if (h.length) {
    const more = document.createElement('button');
    more.className = 'cb'; more.textContent = 'ver historial completo';
    more.onclick = recognizedHistory;
    $('#rcHist').appendChild(more);
  }
}

export function recognizedHistory() {
  const o = overlay(); o.hidden = false;
  $('#rcMain').innerHTML = '<h2>Canciones reconocidas</h2>';
  const h = (local.get(HIST, []) || []).sort((a, b) => b.at - a.at);
  const today = new Date().toDateString();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  let previous = '';
  $('#rcHist').innerHTML = h.map((r, i) => {
    const d = new Date(r.at), key = d.toDateString();
    const label = key === today ? 'Hoy' : key === yesterday.toDateString() ? 'Ayer' : d.toLocaleDateString();
    const heading = key === previous ? '' : `<h3 class="rc-hh">${esc(label)}</h3>`;
    previous = key;
    return heading + `<button class="rc-hi" data-entry="${i}"><i>♪</i><div><b>${esc(r.title)}</b><span>${esc(r.artist)} · ${esc(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</span></div></button>`;
  }).join('') || '<p class="m">Las canciones que identifiques con «¿Qué suena?» van a aparecer acá.</p>';
  $('#rcHist').querySelectorAll('[data-entry]').forEach((b) => {
    b.onclick = () => { $('#rcHist').innerHTML = ''; showResult(h[Number(b.dataset.entry)], true); };
  });
}

// la canción reconocida en YouTube Music (para escucharla, bajarla o darle ♥)
async function findOnYtm(r) {
  if (r.videoId) return D.tracks.find((t) => t.ytId === r.videoId) || T('yt_' + r.videoId) ||
    remoteTrack({ videoId: r.videoId, title: r.title, artists: [r.artist], album: r.album });
  const own = D.tracks.find((t) => (t.title + ' ' + t.artist).toLowerCase().includes(r.title.toLowerCase()) && (t.artist || '').toLowerCase().includes(r.artist.split(/[,&]/)[0].trim().toLowerCase()));
  if (own) return own;
  const j = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(r.artist + ' ' + r.title));
  const it = (j.items || []).find((x) => x.videoId);
  if (!it) return null;
  r.videoId = it.videoId;
  const history = local.get(HIST, []) || [];
  local.set(HIST, history.map((x) => x.at === r.at && x.title === r.title && x.artist === r.artist ? { ...x, videoId: it.videoId } : x));
  return remoteTrack(it);
}
function saveHist(r) {
  const h = local.get(HIST, []) || [];
  local.set(HIST, [r, ...h].slice(0, 200));
  api.post('/api/recog', { items: [r] }).catch(() => {});   // también en el servidor: no se pierde y la usa la playlist
}
// junta lo reconocido en esta ventana con lo guardado en el servidor (las de antes quedaban solo en la ventana)
async function syncHist() {
  const mine = local.get(HIST, []) || [];
  try {
    const r = await api.post('/api/recog', { items: mine });
    const all = (r.items || []).slice(0, 200);
    if (all.length) local.set(HIST, all);
    return r.items || mine;
  } catch { return mine; }
}

function showResult(r, fromHist) {
  const m = $('#rcMain');
  m.innerHTML = `<div class="rc-found">
      <div class="rc-art">${r.art ? `<img src="${esc(r.art)}" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span>♪</span></div>
      <div class="rc-k">${fromHist ? 'reconocida el ' + new Date(r.at).toLocaleString() : '¡la encontré! ❀'}</div>
      <h2>${esc(r.title)}</h2><div class="rc-a">${esc(r.artist)}</div>
      <div class="m">${esc([r.album, r.year].filter(Boolean).join(' · '))}</div>
      <div class="rc-acts">
        <button class="go" data-a="play">${icon('play')} escuchar</button>
        <button class="cb" data-a="like">${icon('heart')} me gusta</button>
        <button class="cb" data-a="dl">${icon('dl')} descargar</button>
        ${r.link ? `<button class="cb" data-a="link">abrir link</button>` : ''}
        <button class="cb" data-a="again">${icon('radio')} otra</button>
        ${fromHist ? '<button class="cb" data-a="history">volver al historial</button>' : ''}
      </div></div>`;
  m.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
    const a = b.dataset.a;
    if (a === 'history') return recognizedHistory();
    if (a === 'again') return listen();
    if (a === 'link') return window.open(r.link, '_blank');
    b.disabled = true;
    try {
      const t = await findOnYtm(r);
      if (!t) return toast('No la encontré en YouTube Music para ' + (a === 'dl' ? 'descargarla' : 'escucharla'), { kind: 'warn' });
      if (a === 'play') { resumeAfter = false; playList([t.id], 0); close(); }
      if (a === 'like') await toggleLike(t.id, true);
      if (a === 'dl') {
        if (!t.remote) return toast('Ya la tenés en tu biblioteca ✓');
        const pick = await chooseFormat(1, r.title); if (!pick) return;
        await api.post('/api/downloads', { urls: ['https://music.youtube.com/watch?v=' + t.ytId], ...pick });
        toast('descargando ⇣', { sub: r.title });
      }
    } catch (e) { toast(e.message, { kind: 'err' }); } finally { b.disabled = false; }
  }));
}

function showMsg(title, sub, retry = true) {
  $('#rcMain').innerHTML = `<div class="rc-msg"><div class="rc-petal sad">❀</div><h3>${esc(title)}</h3><div class="m">${esc(sub || '')}</div>${retry ? `<div class="rc-acts"><button class="go" id="rcAgain">${icon('radio')} probar de nuevo</button></div>` : ''}</div>`;
  const b = $('#rcAgain'); if (b) b.onclick = listen;
}

export async function listen() {
  const o = overlay(); o.hidden = false; $('#rcHist').innerHTML = '';
  stopMic();
  // el medidor de sonido se crea en el mismo toque (si se crea después del permiso del micrófono, el navegador puede no dejarlo arrancar)
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume().catch(() => {});
  // AudD es opcional (respaldo): se usa solo si cargaste tu clave
  let audd = false;
  try { audd = !!(await api.get('/api/recognize/config')).configured; } catch {}
  // si Petalwave está sonando, se pausa (si no, reconoce su propia música) y vuelve al cerrar
  if (!engine.paused && current()) { resumeAfter = true; await engine.pause(); }
  const m = $('#rcMain');
  m.innerHTML = `<div class="rc-listen"><div class="rc-petal" id="rcPetal">❀</div><h3>escuchando…</h3><div class="m">acercá el celular o la PC a la música</div><div class="rc-bar"><i id="rcBar"></i></div></div>`;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true }, video: false });
  } catch (e) {
    ctx.close();
    return showMsg('No pude usar el micrófono', e.name === 'NotAllowedError' ? 'Dale permiso a Petalwave para usar el micrófono y probá de nuevo.' : e.message);
  }
  // nivel del micrófono para animar la flor (y avisar si no entra sonido)
  await ctx.resume().catch(() => {});
  const an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize); let peak = 0;
  const t0 = performance.now();
  const tick = () => {
    an.getFloatTimeDomainData(buf); let e = 0; for (const v of buf) e += v * v; const lvl = Math.sqrt(e / buf.length); peak = Math.max(peak, lvl);
    const pe = $('#rcPetal'); if (pe) pe.style.transform = `scale(${1 + Math.min(0.6, lvl * 6)}) rotate(${(performance.now() - t0) / 30}deg)`;
    const bar = $('#rcBar'); if (bar) bar.style.width = Math.min(100, (performance.now() - t0) / (SECS * 10)) + '%';
    raf = requestAnimationFrame(tick);
  };
  tick();
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [];
  rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 128000 } : undefined);
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise((ok) => (rec.onstop = ok));
  rec.start();
  await new Promise((ok) => setTimeout(ok, SECS * 1000));
  if (!rec) { ctx.close(); return; }   // se cerró mientras escuchaba
  const metered = ctx.state === 'running';   // si el medidor no pudo arrancar, no se puede saber si hubo silencio: se manda igual
  stopMic(); await done; ctx.close();
  if (metered && peak < 0.003) return showMsg('No entró sonido por el micrófono', 'Revisá que el micrófono no esté silenciado o tapado.');
  const blob = new Blob(chunks, { type: (type || 'audio/webm').split(';')[0] });
  m.innerHTML = `<div class="rc-listen"><div class="rc-petal spin">❀</div><h3>buscando la canción…</h3></div>`;
  let r = null, err = null;
  // 1) huella propia (solo viaja la huella, no el audio)
  try {
    const sig = signature(await blobTo16k(blob));
    r = await api.post('/api/recognize/sig', { sig: toBase64(sig.bytes), samplems: sig.samplems });
  } catch (e) { err = e; }
  // 2) respaldo: AudD, si tenés clave
  if (!(r && r.found) && audd) {
    try { const a = await api.raw('/api/recognize', blob, { 'Content-Type': blob.type }); r = a; if (a.found) err = null; } catch (e) { err = err || e; }
  }
  if (!(r && r.found)) {
    if (err) return showMsg('No se pudo reconocer', err.message);
    return showMsg('No la reconocí', 'Probá de nuevo más cerca del parlante, o en una parte con la voz o el estribillo.');
  }
  r.at = Date.now();
  saveHist(r); paintHist();
  toRecogPl([r]);
  showResult(r);
  bus.emit('recognized', r);
}

// ajustes → cuentas
export async function auddSettings(el) {
  if (!el) return;
  let st = { configured: false };
  try { st = await api.get('/api/recognize/config'); } catch {}
  el.innerHTML = `<div class="cfrow"><span>¿qué suena? · respaldo con AudD (opcional)<span class="m">${st.configured ? 'clave guardada ' + esc(st.hint) + ' · se usa solo si Petalwave no la reconoce' : 'no hace falta: Petalwave reconoce solo. Si querés un respaldo, pegá tu clave gratis de dashboard.audd.io'}</span></span>
    <span><input id="cAuddTok" placeholder="${st.configured ? 'cambiar clave' : 'clave de AudD'}" autocomplete="off" spellcheck="false" style="width:150px"> <button class="cb sm" id="cAuddOk">guardar</button>${st.configured ? ' <button class="cb sm danger" id="cAuddDel">quitar</button>' : ''}</span></div>`;
  el.querySelector('#cAuddOk').onclick = async () => { try { await api.post('/api/recognize/config', { token: el.querySelector('#cAuddTok').value }); toast('clave de AudD guardada ✓'); auddSettings(el); } catch (e) { toast(e.message, { kind: 'err' }); } };
  const del = el.querySelector('#cAuddDel'); if (del) del.onclick = async () => { await api.post('/api/recognize/config', { token: '' }); toast('clave quitada'); auddSettings(el); };
}

// pantalla lista para escuchar, esperando el toque (para atajos: nunca graba sin que lo pidas)
export function ready() {
  const o = overlay(); o.hidden = false; paintHist();
  $('#rcMain').innerHTML = `<div class="rc-listen"><div class="rc-petal">❀</div><h3>¿qué suena?</h3><div class="m">tocá para escuchar ${SECS} segundos</div><div class="rc-acts"><button class="go" id="rcGo">${icon('mic')} escuchar</button></div></div>`;
  $('#rcGo').onclick = listen;
}
// ---------- playlist «¿Qué suena?» ----------
// Cada canción que reconocés va sola a la playlist «¿Qué suena?» (la más nueva arriba). La primera vez se pasan también
// las que ya habías reconocido. Se junta con tus otros equipos como cualquier playlist.
const PL_NAME = '¿Qué suena?';
const DONE = 'pw-recog-pl';   // reconocidas que ya se pasaron (por fecha + título)
const hkey = (r) => r.at + '|' + r.title;
let plBusy = Promise.resolve();
function toRecogPl(list) {
  plBusy = plBusy.then(() => addRecog(list)).catch(() => {});
  return plBusy;
}
async function addRecog(list) {
  const done = new Set(local.get(DONE, []) || []);
  const todo = list.filter((r) => r && r.title && !done.has(hkey(r))).sort((a, b) => a.at - b.at);   // de la más vieja a la más nueva
  if (!todo.length) return 0;
  const ids = [];
  for (const r of todo) {
    let t = null;
    try { t = await findOnYtm(r); done.add(hkey(r)); } catch { continue; }   // sin internet: se prueba la próxima vez
    if (t) ids.unshift(t.id);   // la más nueva primero
  }
  local.set(DONE, [...done].slice(-1000));
  if (!ids.length) return 0;
  let p = D.playlists.find((x) => x.id === P.get('recogPl')) || D.playlists.find((x) => x.name === PL_NAME);
  if (!p) p = await plOp({ create: { name: PL_NAME, tracks: [] } });
  P.set('recogPl', p.id);
  const cur = (D.playlists.find((x) => x.id === p.id) || p).tracks || [];
  const fresh = ids.filter((id, i) => ids.indexOf(id) === i);
  await plOp({ id: p.id, set: [...fresh, ...cur.filter((id) => !fresh.includes(id))] });
  return fresh.length;
}
export const _toRecogPl = toRecogPl;

export function initRecognize() {
  bus.on('recognize', listen);
  // la playlist está siempre en la biblioteca (aunque todavía no reconociste nada) y se le pasan las que ya
  // reconociste antes de que existiera (y las que no se pudieron pasar sin internet)
  setTimeout(() => {
    plBusy = plBusy.then(async () => {
      await loadPlaylists();   // con la lista al día: que no se cree dos veces
      if (!D.playlists.some((x) => x.id === P.get('recogPl') || x.name === PL_NAME)) { const p = await plOp({ create: { name: PL_NAME, tracks: [] } }); P.set('recogPl', p.id); }
    }).catch(() => {});
    syncHist().then((h) => { if (h.length) toRecogPl(h); });
  }, 12000);
}
