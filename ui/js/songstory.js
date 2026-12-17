// 📖 historia de la canción: lo que dice Wikipedia de la canción (si tiene artículo propio) y del artista.
// Busca primero en español y, si no hay, en inglés. Se guarda lo encontrado para no volver a pedirlo.
import { esc, toast, modal, local } from './core.js';
import { getLang } from './i18n.js';

const KEY = 'pw-story';
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\[.*?\]|feat\..*$|ft\..*$/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const mainArtist = (a) => String(a || '').split(/\s*(?:,|&| feat\.? | ft\.? )\s*/i)[0].trim();
const timeout = () => AbortSignal.timeout(8000);

async function search(lang, q) {
  const u = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', list: 'search', srsearch: q, srlimit: '5', format: 'json', origin: '*' });
  const j = await fetch(u, { signal: timeout() }).then((r) => r.json());
  return ((j.query && j.query.search) || []).map((x) => x.title);
}
async function summary(lang, title) {
  const j = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/` + encodeURIComponent(title.replace(/ /g, '_')), { signal: timeout() }).then((r) => (r.ok ? r.json() : null));
  if (!j || j.type === 'disambiguation' || !j.extract) return null;
  return { title: j.title, text: j.extract.slice(0, 1400), desc: j.description || '', url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || '', lang };
}
// la canción: un artículo cuyo título sea el de la canción (a veces "Canción (canción de Artista)")
async function findSong(lang, title, artist) {
  const want = norm(title);
  if (want.length < 2) return null;
  const word = lang === 'es' ? 'canción' : lang === 'pt' ? 'canção' : 'song';
  for (const t of await search(lang, `${title} ${artist} ${word}`)) {
    if (norm(t.replace(/\s*\(.*\)$/, '')) !== want) continue;
    const s = await summary(lang, t);
    if (s && norm(s.text).includes(norm(artist).split(' ')[0])) return s;
  }
  return null;
}
async function findArtist(lang, artist) {
  const want = norm(artist);
  if (want.length < 2) return null;
  for (const t of await search(lang, artist)) {
    if (norm(t.replace(/\s*\(.*\)$/, '')) !== want) continue;
    const s = await summary(lang, t);
    if (s && /music|músic|cant|band|grupo|rapper|rap|dj|compositor|singer|cantor|banda|artist/i.test(s.desc + ' ' + s.text.slice(0, 300))) return s;
  }
  return null;
}
export async function storyOf(t) {
  const artist = mainArtist(t.artist), key = norm(t.title) + '|' + norm(artist);
  const cache = local.get(KEY, {}) || {};
  if (cache[key] && Date.now() - cache[key].at < 30 * 864e5) return cache[key];
  const langs = [...new Set([getLang && getLang() === 'pt' ? 'pt' : 'es', 'en'])];
  let song = null, art = null;
  for (const l of langs) { if (!song) song = await findSong(l, t.title, artist).catch(() => null); if (!art) art = await findArtist(l, artist).catch(() => null); if (song && art) break; }
  const r = { song, art, at: Date.now() };
  cache[key] = r;
  const keys = Object.keys(cache); if (keys.length > 200) delete cache[keys.sort((a, b) => cache[a].at - cache[b].at)[0]];
  local.set(KEY, cache);
  return r;
}
const block = (h, s) => `<h4>${h}</h4><p class="st-txt">${esc(s.text)}</p><div class="m">Wikipedia${s.lang !== 'es' ? ' (' + s.lang + ')' : ''}${s.url ? ` · <a href="${esc(s.url)}" target="_blank" rel="noopener">leer más</a>` : ''}</div>`;
export async function openStory(t) {
  if (!t || !t.title) return toast('poné una canción primero', { kind: 'warn' });
  if (navigator.onLine === false) return toast('necesito internet para buscar la historia', { kind: 'warn' });
  toast('📖 buscando la historia…', { ms: 1500 });
  let r;
  try { r = await storyOf(t); } catch { return toast('no pude consultar Wikipedia', { sub: '¿hay internet?', kind: 'warn' }); }
  if (!r.song && !r.art) return toast('Wikipedia no tiene nada de esta canción ni del artista', { kind: 'warn', ms: 2600 });
  await modal({
    title: '📖 «' + t.title + '»',
    wide: true,
    html: (r.song ? block('la canción', r.song) : '<p class="m">esta canción no tiene artículo propio en Wikipedia</p>') + (r.art ? block(esc(r.art.title), r.art) : ''),
    actions: [{ label: 'cerrar', primary: true }],
  });
}
