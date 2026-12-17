// 🔁 redescubrí: canciones que escuchabas mucho y hace meses que no ponés. Aparece una por día en Inicio
// (de a poquito, sin llenarte la cola) y se puede escuchar la tanda entera.
import { P, toast } from './core.js';
import { T, remoteTrack } from './data.js';
import { tasteEvents, tasteReady } from './taste.js';
import { addCard, card, paintCards } from './homecards.js';
import { dayKey } from './diary.js';

const DAY = 864e5, NO_KEY = 'redisNo';
function trackOf(e) {
  if (e.id && T(e.id)) return T(e.id);
  if (e.yt) return T('yt_' + e.yt) || remoteTrack({ videoId: e.yt, title: e.ti || 'canción', artists: e.a ? [e.a] : [] });
  return null;
}
// minPlays escuchas, la última hace más de minDays días, y que no la hayas salteado más de lo que la escuchaste
export function forgotten({ now = Date.now(), minPlays = 4, minDays = 45, n = 25, events = tasteEvents() } = {}) {
  const m = new Map();
  for (const e of events) {
    if ((e.k !== 'play' && e.k !== 'skip') || !(e.id || e.yt)) continue;
    const k = e.yt ? 'yt:' + e.yt : 'id:' + e.id;
    const x = m.get(k) || { k, plays: 0, skips: 0, last: 0, e };
    if (e.k === 'play') { x.plays++; if (e.t > x.last) { x.last = e.t; x.e = e; } } else { x.skips++; x.lastSkip = Math.max(x.lastSkip || 0, e.t); }
    m.set(k, x);
  }
  const no = new Set(P.get(NO_KEY) || []);
  return [...m.values()]
    .filter((x) => x.plays >= minPlays && now - x.last > minDays * DAY && x.skips * 2 <= x.plays && !no.has(x.k) && !(x.lastSkip > x.last))
    .map((x) => ({ ...x, days: Math.floor((now - x.last) / DAY), score: x.plays * Math.log(2 + (now - x.last) / DAY) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}
const ago = (d) => (d >= 365 ? (Math.floor(d / 365) === 1 ? 'más de un año' : `más de ${Math.floor(d / 365)} años`) : d >= 60 ? `${Math.floor(d / 30)} meses` : `${d} días`);
// la de hoy: rota una por día entre las candidatas
function todays(list) {
  if (!list.length) return null;
  const k = dayKey(), i = [...k].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % Math.min(list.length, 7);
  return list[i];
}
export async function playForgotten(first) {
  const list = forgotten();
  if (first) list.sort((a, b) => (a.k === first.k ? -1 : b.k === first.k ? 1 : 0));
  const ids = list.map((x) => trackOf(x.e)).filter(Boolean).map((t) => t.id);
  if (!ids.length) return toast('no hay canciones olvidadas por ahora', { sub: 'volvé en unos meses 😉' });
  (await import('./player.js')).playList(ids, 0);
  toast('🔁 ' + ids.length + ' canciones que tenías olvidadas', { ms: 2400 });
}
export function initRediscover() {
  // la historia carga sola al rato de abrir: cuando está, se dibuja la tarjeta (y la del diario)
  const ready = (n = 0) => { if (tasteReady()) paintCards(); else if (n < 20) setTimeout(() => ready(n + 1), 3000); };
  setTimeout(ready, 3000);
  addCard('rediscover', () => {
    if (P.get('rediscover') === false || P.get('redisDay') === dayKey()) return null;
    const list = forgotten(), x = todays(list);
    if (!x) return null;
    const t = trackOf(x.e); if (!t) return null;
    return card({ id: 'rediscover', cls: 'mem', icon: 'i-hist', title: `🔁 hace ${ago(x.days)} que no escuchás «${t.title}»`, line: `la pusiste ${x.plays} veces${t.artist ? ' · ' + t.artist : ''}`,
      actions: [{ label: '▶ escuchar', primary: true, fn: async () => { P.set('redisDay', dayKey()); paintCards(); (await import('./player.js')).playList([t.id], 0); } },
        list.length > 1 ? { label: `las ${list.length} olvidadas`, fn: () => { P.set('redisDay', dayKey()); paintCards(); playForgotten(x); } } : null,
        { label: 'no me la muestres', fn: () => { P.set(NO_KEY, [...(P.get(NO_KEY) || []), x.k].slice(-300)); paintCards(); } }].filter(Boolean) });
  });
}
