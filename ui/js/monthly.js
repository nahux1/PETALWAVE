// 📊 tu mes en música: al empezar cada mes (los primeros 10 días), una tarjeta en Inicio con el mes anterior:
// cuánto escuchaste, tu artista y tu canción del mes, artistas nuevos, y qué cambió respecto del mes de antes.
import { P, esc, modal } from './core.js';
import { T, remoteTrack } from './data.js';
import { tasteEvents, tasteReady } from './taste.js';
import { normArtist } from './blend.js';
import { addCard, card, paintCards } from './homecards.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mKey = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
function trackOf(e) {
  if (e.id && T(e.id)) return T(e.id);
  if (e.yt) return T('yt_' + e.yt) || remoteTrack({ videoId: e.yt, title: e.ti || 'canción', artists: e.a ? [e.a] : [] });
  return null;
}
// resumen de un mes (y = año, m = 0–11)
export function monthStats(y, m, events = tasteEvents()) {
  const from = new Date(y, m, 1).getTime(), to = new Date(y, m + 1, 1).getTime();
  let plays = 0, secs = 0;
  const art = new Map(), song = new Map(), before = new Set(), days = new Set();
  for (const e of events) {
    if (e.k !== 'play') continue;
    const a = normArtist(e.a);
    if (e.t < from) { if (a) before.add(a); continue; }
    if (e.t >= to) continue;
    plays++; secs += Math.max(0, Math.min(1200, +e.s || +e.d || 180));
    days.add(new Date(e.t).getDate());
    if (a) { const x = art.get(a) || { name: String(e.a).split(/\s*,\s*/)[0], n: 0 }; x.n++; art.set(a, x); }
    const k = e.yt || e.id; if (k) { const x = song.get(k) || { e, n: 0 }; x.n++; song.set(k, x); }
  }
  const artists = [...art.values()].sort((a, b) => b.n - a.n), songs = [...song.values()].sort((a, b) => b.n - a.n);
  const fresh = [...art.keys()].filter((k) => !before.has(k));
  return { y, m, plays, minutes: Math.round(secs / 60), days: days.size, artists, songs, newArtists: fresh.length, newNames: fresh.slice(0, 5).map((k) => art.get(k).name) };
}
const prevMonth = (d = new Date()) => (d.getMonth() === 0 ? [d.getFullYear() - 1, 11] : [d.getFullYear(), d.getMonth() - 1]);
const pctTxt = (a, b) => { if (!b) return ''; const p = Math.round(((a - b) / b) * 100); return p > 3 ? `${p}% más que el mes anterior` : p < -3 ? `${-p}% menos que el mes anterior` : 'casi igual que el mes anterior'; };
const hrs = (min) => (min >= 90 ? `${Math.round(min / 60)} horas` : `${min} minutos`);

export async function openMonth(y, m) {
  if (y == null) [y, m] = prevMonth();
  const s = monthStats(y, m), [py, pm] = m === 0 ? [y - 1, 11] : [y, m - 1], p = monthStats(py, pm);
  P.set('monthSeen', mKey(y, m)); paintCards();
  if (!s.plays) return modal({ title: '📊 ' + MONTHS[m] + ' ' + y, html: '<p class="m">ese mes no escuchaste nada con Petalwave</p>', actions: [{ label: 'cerrar', primary: true }] });
  const top = s.artists[0], prevTop = p.artists[0];
  const change = prevTop && top && normArtist(prevTop.name) !== normArtist(top.name) ? `antes era ${esc(prevTop.name)}` : prevTop ? 'igual que el mes anterior' : '';
  const songs = s.songs.slice(0, 5).map((x) => trackOf(x.e)).filter(Boolean);
  const go = await modal({
    title: '📊 tu ' + MONTHS[m] + ' en música',
    wide: true,
    html: `<div class="mo-kpis">
        <div><b>${hrs(s.minutes)}</b><span class="m">de música${p.plays ? ' · ' + pctTxt(s.minutes, p.minutes) : ''}</span></div>
        <div><b>${s.plays}</b><span class="m">canciones · ${s.days} ${s.days === 1 ? 'día' : 'días'} con música</span></div>
        <div><b>${s.newArtists}</b><span class="m">artistas nuevos para vos</span></div></div>
      <h4>tu artista del mes</h4><p><b>${esc(top.name)}</b> <span class="m">· ${top.n} canciones${change ? ' · ' + change : ''}</span></p>
      <h4>lo que más sonó</h4>${songs.map((t, i) => `<div class="mmrow"><b>${i + 1}. ${esc(t.title)}</b><span class="m">${esc(t.artist || '')} · ${s.songs[i].n} veces</span></div>`).join('')}
      ${s.newNames.length ? `<h4>descubriste</h4><p>${s.newNames.map(esc).join(' · ')}${s.newArtists > s.newNames.length ? ` <span class="m">y ${s.newArtists - s.newNames.length} más</span>` : ''}</p>` : ''}`,
    actions: [{ label: 'cerrar', value: null }, songs.length ? { label: '▶ escuchar lo más sonado', primary: true, value: 'play' } : null].filter(Boolean),
  });
  if (go === 'play') (await import('./player.js')).playList(s.songs.slice(0, 25).map((x) => trackOf(x.e)).filter(Boolean).map((t) => t.id), 0);
}
export function initMonthly() {
  const ready = (n = 0) => { if (tasteReady()) paintCards(); else if (n < 20) setTimeout(() => ready(n + 1), 3000); };
  setTimeout(ready, 4000);
  addCard('monthly', () => {
    const now = new Date(); if (now.getDate() > 10 || P.get('monthlyCard') === false) return null;
    const [y, m] = prevMonth(now);
    if (P.get('monthSeen') === mKey(y, m)) return null;
    const s = monthStats(y, m); if (s.plays < 10) return null;
    return card({ id: 'monthly', cls: 'gift', icon: 'i-stats', title: `📊 tu ${MONTHS[m]} en música`, line: `${hrs(s.minutes)} · tu artista del mes: ${s.artists[0] ? s.artists[0].name : '—'}`,
      actions: [{ label: 'ver', primary: true, fn: () => openMonth(y, m) }, { label: 'después', fn: () => { P.set('monthSeen', mKey(y, m)); paintCards(); } }] });
  });
}
