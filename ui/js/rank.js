// 🥇 tu ranking de un artista: duelos de a dos canciones ("¿cuál te gusta más?") hasta ordenar tus 10 más escuchadas
// de ese artista (un ordenamiento por mezcla: con 10 canciones son unas 20-25 preguntas). Al final, tu top para
// escuchar en ese orden o guardar como playlist. Se guarda el último ranking de cada artista.
import { esc, toast, modal, local } from './core.js';
import { D, T, remoteTrack, plOp } from './data.js';
import { tasteEvents } from './taste.js';
import { normArtist } from './blend.js';

const KEY = 'pw-rank', MAX = 10;
// las canciones del artista: de tu biblioteca y las online que escuchaste, las más escuchadas primero
export function artistSongs(artist, max = MAX) {
  const want = normArtist(artist), score = new Map(), seenTitle = new Set();
  for (const e of tasteEvents()) {
    if (e.k !== 'play' || normArtist(e.a) !== want) continue;
    const t = e.id ? T(e.id) : e.yt ? T('yt_' + e.yt) || remoteTrack({ videoId: e.yt, title: e.ti || 'canción', artists: e.a ? [e.a] : [] }) : null;
    if (t) score.set(t.id, (score.get(t.id) || 0) + 1);
  }
  for (const t of D.tracks) if (normArtist(t.artist) === want && !score.has(t.id)) score.set(t.id, 0);
  const out = [];
  for (const [id] of [...score].sort((a, b) => b[1] - a[1])) {
    const t = T(id); if (!t) continue;
    const k = String(t.title || '').toLowerCase().replace(/\s*[([].*$/, '').trim();   // la misma canción en dos versiones cuenta una vez
    if (seenTitle.has(k)) continue;
    seenTitle.add(k); out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
// ordenamiento por mezcla que pregunta: better(a, b) → true si a va antes que b
export async function mergeSort(list, better) {
  if (list.length < 2) return list.slice();
  const mid = list.length >> 1, a = await mergeSort(list.slice(0, mid), better), b = await mergeSort(list.slice(mid), better), out = [];
  while (a.length && b.length) out.push((await better(a[0], b[0])) ? a.shift() : b.shift());
  return out.concat(a, b);
}
// como mucho n·⌈log2 n⌉ − 2^⌈log2 n⌉ + 1 preguntas (10 canciones → 25)
export const comparisons = (n) => { const k = Math.ceil(Math.log2(Math.max(2, n))); return n * k - 2 ** k + 1; };

export async function openRank(artist) {
  const songs = artistSongs(artist);
  if (songs.length < 3) return toast('necesito al menos 3 canciones de ' + artist, { sub: 'escuchá un poco más de este artista', kind: 'warn' });
  const est = comparisons(songs.length);
  let asked = 0, box = null, quit = false;
  const play = async (id) => (await import('./player.js')).playList([id], 0);
  const ask = (a, b) => new Promise((ok) => {
    if (quit || !box) return ok(true);
    asked++;
    const opt = (t, side) => `<div class="rk-opt"><button type="button" class="rk-pick" data-side="${side}"><b>${esc(t.title)}</b><span class="m">${esc(t.album || '')}</span></button><button type="button" class="cb sm" data-pv="${esc(t.id)}" title="escuchar">▶</button></div>`;
    box.innerHTML = `<p class="m">¿cuál te gusta más? · pregunta ${asked} de hasta ${est}</p><i class="ach-bar"><i style="width:${Math.min(100, Math.round((asked / est) * 100))}%"></i></i>
      <div class="rk-duel">${opt(a, 'a')}<b class="rk-vs">vs</b>${opt(b, 'b')}</div>`;
    box.querySelectorAll('[data-pv]').forEach((x) => (x.onclick = () => play(x.dataset.pv)));
    box.querySelectorAll('[data-side]').forEach((x) => (x.onclick = () => ok(x.dataset.side === 'a')));
  });
  await modal({
    title: '🥇 tu ranking de ' + artist,
    wide: true,
    html: '<div id="rkBox"></div>',
    onOpen: async (b) => {
      box = b.querySelector('#rkBox');
      const order = await mergeSort(songs, ask);
      if (quit) return;
      const all = local.get(KEY, {}) || {}; all[normArtist(artist)] = { at: Date.now(), ids: order.map((t) => t.id) }; local.set(KEY, all);
      box.innerHTML = `<h4>tu top de ${esc(artist)}</h4><ol class="rk-top">${order.map((t, i) => `<li>${i < 3 ? ['🥇', '🥈', '🥉'][i] + ' ' : ''}<b>${esc(t.title)}</b></li>`).join('')}</ol>
        <div class="dy-acts"><button type="button" class="go" data-rk="play">▶ escuchar en este orden</button> <button type="button" class="cb" data-rk="save">guardar playlist</button></div>`;
      box.querySelector('[data-rk="play"]').onclick = async () => (await import('./player.js')).playList(order.map((t) => t.id), 0);
      box.querySelector('[data-rk="save"]').onclick = async () => {
        const name = '🥇 mi top de ' + artist, old = D.playlists.find((p) => p.name === name), ids = order.map((t) => t.id);
        if (old) await plOp({ id: old.id, set: ids }); else await plOp({ create: { name, tracks: ids } });
        toast('playlist «' + name + '» guardada');
      };
    },
    actions: [{ label: 'cerrar', primary: true }],
  });
  quit = true;
}
