// "¿qué escucho?": escribís lo que querés con tus palabras ("algo para limpiar la casa", "triste pero no tanto",
// "phonk para entrenar") y Petalwave arma una lista con tu música y canciones online.
// No hay ninguna IA en internet: Petalwave entiende las palabras de siempre (para qué es, el ánimo, el estilo)
// y las cruza con lo que ya sabe de tu gusto. Lo único que sale de tu equipo es la búsqueda en YouTube Music.
import { api, esc, toast, modal, norm } from './core.js';
import { T, remoteTrack, plOp } from './data.js';
import { recsMood, recsLocal, features } from './taste.js';

// para qué / cómo: palabras → un momento de Petalwave, una búsqueda online y lo que se evita
const INTENTS = [
  { w: ['limpi', 'ordenar', 'cocin', 'lavar', 'planchar', 'tareas'], mood: 'entrenar', q: 'canciones para limpiar la casa', name: 'para limpiar con ritmo' },
  { w: ['entren', 'gym', 'gimnasio', 'correr', 'ejercicio', 'pesas', 'cardio'], mood: 'entrenar', q: 'workout music', name: 'para entrenar' },
  { w: ['dormir', 'sueno', 'descansar', 'relaj', 'relax', 'tranqui', 'calma', 'meditar'], mood: 'relajarte', q: 'musica relajante para dormir', name: 'para relajarte' },
  { w: ['estudi', 'concentr', 'trabaj', 'leer', 'program', 'foco', 'oficina'], mood: 'concentrarte', q: 'lofi instrumental para estudiar', name: 'para concentrarte' },
  { w: ['fiesta', 'previa', 'bailar', 'joda', 'boliche', 'cumple', 'cachengue'], mood: 'entrenar', q: 'previa fiesta cachengue', name: 'para la previa' },
  { w: ['triste', 'llorar', 'extran', 'bajon', 'depre', 'roto', 'melancol', 'sad'], tags: ['sad', 'slowed', 'reverb', 'acoustic', 'piano'], q: 'canciones tristes', name: 'para un día triste' },
  { w: ['amor', 'romant', 'enamor', 'pareja', 'cita', 'novi'], tags: ['acoustic', 'piano'], q: 'canciones romanticas', name: 'romántico' },
  { w: ['manej', 'viaje', 'ruta', 'auto', 'roadtrip'], mood: 'entrenar', q: 'musica para viajar en auto', name: 'para la ruta' },
  { w: ['lluvia', 'llueve', 'nublado', 'invierno'], mood: 'relajarte', q: 'lofi rain', name: 'para un día de lluvia' },
  { w: ['manana', 'despert', 'desayun', 'arrancar'], q: 'good morning chill', name: 'para arrancar el día' },
  { w: ['noche', 'madrugada', 'insomnio'], mood: 'relajarte', q: 'late night vibes', name: 'de noche' },
];
// estilos que se pueden nombrar tal cual
const STYLES = ['phonk', 'lofi', 'rock', 'metal', 'trap', 'rkt', 'cumbia', 'reggaeton', 'cuarteto', 'pop', 'rap', 'hip hop', 'jazz', 'clasica', 'electronica', 'techno', 'house', 'hardstyle', 'hardtekk', 'funk', 'kpop', 'anime', 'slowed', 'nightcore', 'acoustic', 'piano', 'indie', 'folklore', 'tango', 'salsa', 'bachata', 'drill', 'synthwave'];
const SOFT = ['no tanto', 'suave', 'tranqui', 'bajito', 'poco'];

export function understand(text) {
  const t = ' ' + norm(text).replace(/[^a-z0-9ñ ]/g, ' ') + ' ';
  const intent = INTENTS.find((i) => i.w.some((w) => t.includes(' ' + w) || t.includes(w)));
  const styles = STYLES.filter((s) => t.includes(' ' + s + ' ') || t.includes(' ' + s));
  const soft = SOFT.some((s) => t.includes(s));
  const q = [styles.join(' '), intent ? intent.q : text.trim()].filter(Boolean).join(' ').slice(0, 80);
  const name = (intent ? intent.name : 'tu pedido') + (styles.length ? ' · ' + styles.join(', ') : '') + (soft ? ' (suave)' : '');
  return { intent, styles, soft, q, name };
}

export async function buildList(text, n = 30) {
  const u = understand(text);
  // tu música: por el momento, o por estilo y ánimo
  let local = [];
  if (u.intent && u.intent.mood && !(u.soft && u.intent.mood === 'entrenar')) local = recsMood(u.intent.mood, 40).map((r) => r.id);
  else if (u.soft) local = recsMood('relajarte', 40).map((r) => r.id);
  const wantTags = [...(u.intent && u.intent.tags || []), ...u.styles.map((s) => s.replace(/\s/g, ''))];
  if (wantTags.length) {
    const pool = local.length ? local : recsLocal(200).map((r) => r.id);
    const tagged = pool.filter((id) => { const t = T(id); if (!t) return false; const f = features(t); return wantTags.some((w) => f.tags.includes(w) || f.genre.includes(w)); });
    local = tagged.length >= 4 ? tagged : local.length ? local : tagged;
  }
  // online: YouTube Music con las palabras entendidas
  let online = [];
  try {
    const j = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(u.q));
    online = (j.items || []).filter((it) => it.videoId).slice(0, 20).map((it) => (T('yt_' + it.videoId) || remoteTrack(it)).id);
  } catch { /* sin internet: solo tu música */ }
  // mezcladas: dos tuyas, una nueva
  const out = [], seen = new Set();
  let a = 0, b = 0;
  while (out.length < n && (a < local.length || b < online.length)) {
    for (let k = 0; k < 2 && a < local.length; k++, a++) if (!seen.has(local[a])) { seen.add(local[a]); out.push(local[a]); }
    if (b < online.length) { if (!seen.has(online[b])) { seen.add(online[b]); out.push(online[b]); } b++; }
  }
  return { ...u, ids: out.slice(0, n), mine: local.length, fresh: online.length };
}

const EXAMPLES = ['algo para limpiar la casa', 'triste pero no tanto', 'phonk para entrenar', 'lofi para estudiar', 'música para la previa', 'para manejar de noche'];
export async function askMusic(prefill = '') {
  const r = await modal({
    title: '✨ ¿qué escucho?',
    html: `<p class="m">Contame qué tenés ganas de escuchar, con tus palabras. Armo la lista con tu música y canciones nuevas.</p>
      <input id="askQ" class="inp" style="width:100%" maxlength="120" placeholder="algo para limpiar la casa…" value="${esc(prefill)}">
      <div class="askex">${EXAMPLES.map((e) => `<button type="button" class="cb sm" data-ex="${esc(e)}">${esc(e)}</button>`).join('')}</div>`,
    onOpen: (box) => { box.querySelector('.askex').onclick = (e) => { const b = e.target.closest('[data-ex]'); if (b) { box.querySelector('#askQ').value = b.dataset.ex; box.querySelector('.mact [data-i="1"]').click(); } }; },
    actions: [{ label: 'cancelar', value: null }, { label: 'armar la lista', primary: true, fn: (box) => box.querySelector('#askQ').value.trim() || (toast('escribí qué querés escuchar'), false) }],
  });
  if (!r) return;
  toast('armando tu lista…', { ms: 1500 });
  const L = await buildList(r);
  if (!L.ids.length) return toast('no encontré nada para eso', { sub: 'probá con otras palabras o revisá la conexión', kind: 'warn' });
  const rows = L.ids.slice(0, 12).map((id) => { const t = T(id); return t ? `<div class="mmrow"><b>${esc(t.title)}</b><span class="m">${esc(t.artist || '')}${String(id).startsWith('yt_') && !t.file ? ' · nueva' : ''}</span></div>` : ''; }).join('');
  const go = await modal({
    title: '✨ ' + L.name,
    html: `<div class="m">${L.ids.length} canciones · ${L.mine ? 'de tu música y ' : ''}${L.fresh ? 'nuevas de YouTube Music' : 'sin internet: solo tu música'}</div>${rows}${L.ids.length > 12 ? `<div class="m">y ${L.ids.length - 12} más…</div>` : ''}`,
    actions: [{ label: 'otra cosa', value: 'again' }, { label: 'guardar como playlist', value: 'save' }, { label: '▶ escuchar', primary: true, value: 'play' }],
    wide: true,
  });
  if (go === 'again') return askMusic(r);
  if (go === 'save') { const p = await plOp({ create: { name: '✨ ' + r.slice(0, 50), tracks: L.ids } }); toast('playlist «' + p.name + '» guardada'); }
  if (go === 'play') (await import('./player.js')).playList(L.ids, 0);
}
