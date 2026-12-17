// 📔 diario musical: cada día guardás "la canción de hoy" con una carita y una frase. Se ve como un calendario
// por mes, y a fin de año arma "tu año en canciones" (una por mes, la que más elegiste o escuchaste).
// Todo queda en este equipo (localStorage), como los recuerdos.
import { P, esc, toast, modal, local } from './core.js';
import { T, remoteTrack } from './data.js';
import { tasteEvents } from './taste.js';
import { addCard, card, paintCards } from './homecards.js';

const KEY = 'pw-diary', MAX_DAYS = 800;
export const MOODS = ['😊', '🥰', '😌', '🔥', '😢', '😴', '🤯', '🎉'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const diary = () => local.get(KEY, {}) || {};

function trackOf(e) {
  if (!e) return null;
  if (e.id && T(e.id)) return T(e.id);
  if (e.yt) return T('yt_' + e.yt) || remoteTrack({ videoId: e.yt, title: e.title || e.ti || 'canción', artists: (e.artist || e.a) ? [e.artist || e.a] : [] });
  return null;
}
// lo más escuchado de un día (desde las 0 h hasta ahora o hasta las 24 h)
export function dayTop(d = new Date(), n = 5) {
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), to = from + 864e5;
  const c = new Map();
  for (const e of tasteEvents()) {
    if (e.k !== 'play' || e.t < from || e.t >= to || !(e.id || e.yt)) continue;
    const k = e.yt ? 'yt:' + e.yt : 'id:' + e.id;
    const x = c.get(k) || { n: 0, e }; x.n++; c.set(k, x);
  }
  return [...c.values()].sort((a, b) => b.n - a.n).slice(0, n);
}
export function saveDay(key, entry) {
  const all = diary();
  if (!entry) delete all[key];
  else all[key] = { ...entry, note: String(entry.note || '').slice(0, 200), at: Date.now() };
  const keys = Object.keys(all).sort(); while (keys.length > MAX_DAYS) delete all[keys.shift()];
  local.set(KEY, all);
  paintCards();
}
// tu año en canciones: por cada mes, la canción que más días elegiste (si empata, la última)
export function yearSongs(year = new Date().getFullYear(), all = diary()) {
  const out = [];
  for (let m = 0; m < 12; m++) {
    const pre = `${year}-${pad(m + 1)}-`, c = new Map();
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith(pre)) continue;
      const id = v.yt ? 'yt:' + v.yt : 'id:' + v.id, x = c.get(id) || { n: 0, v, last: '' };
      x.n++; if (k > x.last) { x.last = k; x.v = v; } c.set(id, x);
    }
    const best = [...c.values()].sort((a, b) => b.n - a.n || (b.last > a.last ? 1 : -1))[0];
    if (best) out.push({ month: m, name: MONTHS[m], entry: best.v, days: best.n });
  }
  return out;
}

// ---------- escribir el día ----------
export async function writeDay(key = dayKey()) {
  const [y, m, d] = key.split('-').map(Number), date = new Date(y, m - 1, d);
  const cur = diary()[key] || null, top = dayTop(date);
  const opts = top.map((x) => ({ id: x.e.id || '', yt: x.e.yt || '', title: x.e.ti || (trackOf(x.e) || {}).title || 'canción', artist: x.e.a || (trackOf(x.e) || {}).artist || '', n: x.n }));
  if (cur && !opts.some((o) => (o.yt && o.yt === cur.yt) || (o.id && o.id === cur.id))) opts.unshift({ ...cur, n: 0 });
  if (!opts.length) return toast('ese día no escuchaste nada todavía', { sub: 'poné algo y volvé a la noche', kind: 'warn' });
  let mood = cur ? cur.mood : '';
  const sel = (o) => (cur ? (o.yt && o.yt === cur.yt) || (o.id && o.id === cur.id) : o === opts[0]);
  const r = await modal({
    title: '📔 tu canción del ' + date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
    html: `<div class="dy-opts">${opts.map((o, i) => `<label class="dy-opt"><input type="radio" name="dyS" value="${i}" ${sel(o) ? 'checked' : ''}><span><b>${esc(o.title)}</b><span class="m">${esc(o.artist)}${o.n ? ' · sonó ' + o.n + (o.n === 1 ? ' vez' : ' veces') : ''}</span></span></label>`).join('')}</div>
      <div class="dy-moods">${MOODS.map((e) => `<button type="button" class="cb sm${e === mood ? ' on' : ''}" data-mood="${e}">${e}</button>`).join('')}</div>
      <textarea id="dyNote" class="qrcode-txt" rows="3" maxlength="200" placeholder="¿por qué esta? ¿qué pasó hoy?">${esc(cur ? cur.note || '' : '')}</textarea>`,
    onOpen: (box) => box.querySelectorAll('[data-mood]').forEach((b) => (b.onclick = () => {
      mood = mood === b.dataset.mood ? '' : b.dataset.mood;
      box.querySelectorAll('[data-mood]').forEach((x) => x.classList.toggle('on', x.dataset.mood === mood));
    })),
    actions: [cur ? { label: 'borrar el día', value: 'del' } : null, { label: 'cancelar', value: null }, { label: 'guardar', primary: true, fn: (box) => ({ i: +(box.querySelector('input[name="dyS"]:checked') || {}).value || 0, note: box.querySelector('#dyNote').value.trim() }) }].filter(Boolean),
  });
  if (r === 'del') { saveDay(key, null); return toast('día borrado del diario'); }
  if (!r || typeof r !== 'object') return;
  const o = opts[r.i] || opts[0];
  saveDay(key, { id: o.id, yt: o.yt, title: o.title, artist: o.artist, mood, note: r.note });
  toast('📔 guardado en tu diario', { sub: '«' + o.title + '»', ms: 2200 });
}

// ---------- ver el diario ----------
function monthHtml(y, m, all, pick) {
  const first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), lead = (first.getDay() + 6) % 7, today = dayKey();
  let h = '<div class="dy-grid">' + ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map((d) => `<span class="dy-h">${d}</span>`).join('');
  for (let i = 0; i < lead; i++) h += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const k = `${y}-${pad(m + 1)}-${pad(d)}`, e = all[k];
    h += `<button type="button" class="dy-d${e ? ' has' : ''}${k === today ? ' today' : ''}${k === pick ? ' on' : ''}" data-day="${k}" ${k > today ? 'disabled' : ''}><i>${d}</i>${e ? `<b>${e.mood || '♪'}</b>` : ''}</button>`;
  }
  return h + '</div>';
}
function dayHtml(k, all) {
  const e = all[k];
  if (!e) return `<div class="dy-show m">${k > dayKey() ? '' : 'sin canción ese día · <button type="button" class="cb sm" data-write="' + k + '">elegir una</button>'}</div>`;
  return `<div class="dy-show"><b>${e.mood ? e.mood + ' ' : ''}${esc(e.title)}</b><span class="m"> · ${esc(e.artist || '')}</span>${e.note ? `<p>${esc(e.note)}</p>` : ''}<div><button type="button" class="cb sm" data-play="${k}">▶ escuchar</button> <button type="button" class="cb sm" data-write="${k}">editar</button></div></div>`;
}
export async function openDiary() {
  const now = new Date();
  let y = now.getFullYear(), m = now.getMonth(), pick = dayKey();
  const play = async (entries) => {
    const ids = entries.map(trackOf).filter(Boolean).map((t) => t.id);
    if (!ids.length) return toast('no encontré esas canciones', { kind: 'warn' });
    (await import('./player.js')).playList(ids, 0);
  };
  await modal({
    title: '📔 tu diario musical',
    wide: true,
    html: '<div id="dyBox"></div>',
    onOpen: (box) => {
      const el = box.querySelector('#dyBox');
      const paint = () => {
        const all = diary(), n = Object.keys(all).filter((k) => k.startsWith(`${y}-${pad(m + 1)}-`)).length;
        el.innerHTML = `<div class="dy-nav"><button type="button" class="cb sm" data-mv="-1">‹</button><b>${MONTHS[m]} ${y}</b><span class="m">${n ? n + (n === 1 ? ' día' : ' días') : 'vacío'}</span><button type="button" class="cb sm" data-mv="1" ${y === now.getFullYear() && m === now.getMonth() ? 'disabled' : ''}>›</button></div>
          ${monthHtml(y, m, all, pick)}${dayHtml(pick, all)}
          <div class="dy-acts"><button type="button" class="cb sm" data-month>▶ escuchar el mes</button> <button type="button" class="cb sm" data-year>📅 tu año en canciones</button></div>`;
        el.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = () => { m += +b.dataset.mv; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } paint(); }));
        el.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => { pick = b.dataset.day; paint(); }));
        el.querySelectorAll('[data-write]').forEach((b) => (b.onclick = async () => { await writeDay(b.dataset.write); paint(); }));
        el.querySelectorAll('[data-play]').forEach((b) => (b.onclick = () => play([diary()[b.dataset.play]])));
        el.querySelector('[data-month]').onclick = () => play(Object.entries(diary()).filter(([k]) => k.startsWith(`${y}-${pad(m + 1)}-`)).sort().map(([, v]) => v));
        el.querySelector('[data-year]').onclick = () => {
          const ys = yearSongs(y);
          if (!ys.length) return toast('todavía no hay días guardados en ' + y, { kind: 'warn' });
          el.innerHTML = `<div class="dy-nav"><button type="button" class="cb sm" data-back>‹ volver</button><b>tu ${y} en canciones</b></div>
            <div class="dy-year">${ys.map((x) => `<div class="mmrow"><span class="dy-mo">${x.name}</span><b>${x.entry.mood ? x.entry.mood + ' ' : ''}${esc(x.entry.title)}</b><span class="m">${esc(x.entry.artist || '')}${x.days > 1 ? ' · ' + x.days + ' días' : ''}</span></div>`).join('')}</div>
            <div class="dy-acts"><button type="button" class="go" data-py>▶ escuchar tu año</button></div>`;
          el.querySelector('[data-back]').onclick = paint;
          el.querySelector('[data-py]').onclick = () => play(ys.map((x) => x.entry));
        };
      };
      paint();
    },
    actions: [{ label: 'cerrar', primary: true }],
  });
}

export function initDiary() {
  addCard('diary', () => {
    if (P.get('diaryCard') === false) return null;
    const now = new Date(), k = dayKey(now);
    if (now.getHours() < 19 || diary()[k] || P.get('diaryNo') === k) return null;
    const top = dayTop(now, 1)[0];
    if (!top || top.n < 2) return null;
    const t = trackOf(top.e), title = top.e.ti || (t && t.title) || 'canción';
    return card({ id: 'diary', cls: 'mem', icon: 'i-hist', title: '📔 ¿cuál fue tu canción de hoy?', line: `«${title}» sonó ${top.n} veces`,
      actions: [{ label: 'elegir', primary: true, fn: () => writeDay(k) }, { label: 'mi diario', fn: openDiary }, { label: 'hoy no', fn: () => { P.set('diaryNo', k); paintCards(); } }] });
  });
}
