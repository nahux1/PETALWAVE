// "Descubrí esta semana": cada lunes (o la primera vez que abrís Petalwave en la semana) se arma sola una playlist
// con hasta 25 canciones nuevas según lo que escuchaste. Usa las recomendaciones online de siempre (descubrí):
// nada que ya hayas escuchado. La playlist es la misma y se renueva; si te gustó una, pasala a otra playlist o dale ♥.
import { P, toast } from './core.js';
import { D, plOp, T } from './data.js';
import { recsOnline, tasteReady } from './taste.js';
import { addCard, card, paintCards } from './homecards.js';

const NAME = '✦ Descubrí esta semana';
// la semana arranca el lunes: "2026-12-14"
export function weekKey(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}
let busy = false;
export async function buildWeekly(force = false) {
  if (busy || P.get('weeklyOn') === false) return null;
  const wk = weekKey();
  if (!force && P.get('weeklyWeek') === wk) return null;
  busy = true;
  try {
    const r = await recsOnline({ force: true, n: 40 });
    const ids = (r && r.items || []).map((it) => 'yt_' + it.videoId).filter((id) => T(id)).slice(0, 25);
    if (ids.length < 8) return null;   // todavía no hay suficiente gusto conocido (o no hay internet): se prueba otro día
    let p = D.playlists.find((x) => x.id === P.get('weeklyPl'));
    if (p) await plOp({ id: p.id, set: ids });
    else { p = await plOp({ create: { name: NAME, tracks: ids } }); P.set('weeklyPl', p.id); }
    P.set('weeklyWeek', wk); P.set('weeklySeen', false);
    paintCards();
    return ids.length;
  } catch { return null; } finally { busy = false; }
}
async function openWeekly() {
  P.set('weeklySeen', true); paintCards();
  const lib = await import('./library.js'); lib.go({ type: 'pl', key: P.get('weeklyPl') });
  (await import('./core.js')).bus.emit('ws', 'music');
}
export function initWeekly() {
  // cuando el gusto ya cargó, y como mucho una vez por semana
  const tryIt = () => { if (tasteReady()) buildWeekly(); else setTimeout(tryIt, 5000); };
  setTimeout(tryIt, 15000);
  setInterval(() => buildWeekly(), 6 * 3600e3);
  addCard('weekly', () => {
    const p = D.playlists.find((x) => x.id === P.get('weeklyPl'));
    if (!p || P.get('weeklySeen') || P.get('weeklyWeek') !== weekKey()) return null;
    return card({ id: 'weekly', cls: 'gift', icon: 'i-sparkle', title: '✦ tu «Descubrí esta semana» está listo', line: `${p.tracks.length} canciones nuevas elegidas según lo que escuchaste`, actions: [{ label: '▶ escuchar', primary: true, fn: async () => { P.set('weeklySeen', true); paintCards(); (await import('./player.js')).playList(p.tracks, 0); } }, { label: 'ver la lista', fn: openWeekly }] });
  });
}
