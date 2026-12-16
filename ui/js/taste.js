// ❀ gustos y recomendaciones de Petalwave (el mismo algoritmo en Windows y Android)
//
// 1. Señales: cada vez que escuchás algo se guarda una "señal" (data/taste.json):
//    escuchada entera +1 · más de la mitad +0.5 · saltada en los primeros segundos −1 · me gusta +3 ·
//    quitar me gusta −2 · agregar a una playlist +1.5 · "no me interesa" −3.
//    Las señales pierden la mitad de su peso cada 45 días: lo que escuchás ahora pesa más.
// 2. Perfil: cada señal suma (o resta) a los rasgos de la canción: artista, artistas invitados, género,
//    estilo (slowed, phonk, remix, lofi…) y década. Así sabe que te gusta "Artista X" o "lo slowed",
//    aunque nunca hayas escuchado esa canción puntual.
// 3. Puntaje: cada canción candidata se puntúa con tu perfil, más lo que ya sabe de esa canción,
//    menos si la escuchaste hace muy poco, con un poco de azar del día para descubrir cosas nuevas,
//    y sin repetir mucho el mismo artista.
// 4. Candidatas: tu biblioteca ("para vos") y, con YouTube Music, las radios de tus canciones favoritas
//    y lo más escuchado de tus artistas ("descubrí": canciones nuevas que no tenés).
import { api, bus, norm, local, debounce } from './core.js';
import { D, T, remoteTrack, mainArtist } from './data.js';

const DAY = 864e5;
const HALF_LIFE = 45 * DAY;
// pesos de cada rasgo; el estilo pesa bastante porque en bibliotecas bajadas de YouTube casi cada canción es de un artista distinto,
// y la década poco: el "año" de un video suele ser el de subida, no el de la música
const W = { artist: 1, feat: 0.45, genre: 0.5, tag: 0.6, decade: 0.05, own: 0.9 };
// estilos que se reconocen en el título (y en el género)
const TAGS = ['slowed', 'reverb', 'sped up', 'speed up', 'nightcore', 'phonk', 'remix', 'lofi', 'lo-fi', 'acoustic', 'acustico', 'live', 'en vivo',
  'cover', 'instrumental', '8d', 'edit', 'funk', 'trap', 'drill', 'reggaeton', 'cumbia', 'rkt', 'techno', 'house', 'mashup', 'bass boosted', 'ost',
  'anime', 'opening', 'rock', 'metal', 'jazz', 'piano', 'synthwave', 'vaporwave', 'hardstyle', 'dubstep', 'kpop', 'k-pop', 'corrido', 'bachata', 'salsa',
  'hardtekk', 'tekk', 'ambient', 'chill', 'classical', 'clasica', 'study', 'edm', 'sad', 'workout', 'gym', 'sleep', 'rain', 'orchestral', 'symphonic'];

let events = [];
let pending = [];
let loaded = false;
let prof = null;            // perfil calculado (se invalida con cada señal nueva)

// ---------- rasgos de una canción ----------
const splitArtists = (s) => String(s || '').split(/\s*(?:,|&|;|\/| feat\.? | ft\.? | x | y | with )\s*/i).map((a) => norm(a).trim()).filter(Boolean);
export function features(t) {
  const arts = splitArtists(t.artist || t.a);
  const main = norm(t._a || (t.artist ? mainArtist(t) : arts[0] || '')).trim();
  const text = ' ' + norm([t.title || t.ti, t.genre || t.g, t.album].join(' ')).replace(/[()[\]{}|·\-_.]/g, ' ') + ' ';
  const tags = TAGS.filter((w) => text.includes(' ' + w + ' ')).map((w) => w.replace(/[\s-]/g, ''));
  const g = norm(String(t.genre || t.g || '').split(/[;,/]/)[0]).trim();
  const y = +(t.year || t.y) || 0;
  return { main, feats: arts.filter((a) => a !== main).slice(0, 3), genre: g, tags: [...new Set(tags)], decade: y > 1900 ? Math.floor(y / 10) * 10 : 0 };
}
// la misma canción local u online se reconoce por su id de YouTube si lo tiene
const keyOf = (t) => (t && (t.ytId || t.yt)) ? 'yt:' + (t.ytId || t.yt) : t && t.id ? 'id:' + t.id : '';
const titleKey = (t) => norm(mainArtist(t) + ' ' + String(t.title || '').replace(/\(.*?\)|\[.*?\]/g, '')).replace(/\s+/g, ' ').trim();

// ---------- señales ----------
export async function loadTaste() {
  try { events = (await api.get('/api/taste')).events || []; } catch { events = []; }
  loaded = true; prof = null;
  bus.emit('taste');
}
const flush = debounce(() => {
  if (!pending.length) return;
  const batch = pending.splice(0, pending.length);
  api.post('/api/taste', { events: batch }).catch(() => { pending.unshift(...batch); });
}, 1500);
addEventListener('pagehide', () => { if (pending.length) try { navigator.sendBeacon('/api/taste', new Blob([JSON.stringify({ events: pending })], { type: 'application/json' })); pending = []; } catch {} });

export function signal(kind, t, extra = {}) {
  if (!t) return;
  const e = { t: Date.now(), k: kind, id: t.id, yt: t.ytId || undefined, a: t.artist || '', ti: t.title || '', g: t.genre || '', y: t.year || undefined, ...extra };
  events.push(e); pending.push(e);
  if (events.length > 6000) events.splice(0, events.length - 6000);
  prof = null;
  flush();
  bus.emit('taste');
}
// al terminar o cambiar de canción (lo llama el reproductor con los segundos que de verdad sonó)
export function onListen(t, sec, completed) {
  if (!t || !(sec > 0)) return;
  const d = t.duration || 0;
  const r = d ? sec / d : 0;
  if (completed || r >= 0.5 || sec >= 60) { signal('play', t, { s: Math.round(sec), d: Math.round(d) }); noteListen(t, true); }
  else if (sec < 30) { signal('skip', t, { s: Math.round(sec), d: Math.round(d) }); noteListen(t, false); }
}

function weightOf(e) {
  switch (e.k) {
    case 'play': { const r = e.d ? e.s / e.d : 1; return r >= 0.8 || (e.d && e.s >= e.d - 10) ? 1 : r >= 0.5 ? 0.5 : 0.25; }
    case 'skip': return e.s != null && e.s < 10 ? -1 : -0.6;
    case 'like': return 3;
    case 'unlike': return -2;
    case 'pl': return 1.5;
    case 'nope': return -3;
    case 'seed': return 1.5;   // lo que elegiste en "¿qué te gusta?" (pesa como un par de canciones escuchadas enteras)
    default: return 0;
  }
}

// ---------- perfil ----------
export function profile() {
  if (prof) return prof;
  prof = buildProfile(() => true, true);
  return prof;
}
const slotCache = new Map();
function buildProfile(keep, withPrior) {
  const now = Date.now();
  const aff = new Map();      // rasgo → peso
  const own = new Map();      // canción → peso
  const lastPlay = new Map(); // canción → última vez que sonó
  const nope = new Set();
  const add = (k, v) => aff.set(k, (aff.get(k) || 0) + v);
  const feed = (src, w) => {
    const f = features(src);
    if (f.main) add('a:' + f.main, w * W.artist);
    for (const a of f.feats) add('a:' + a, w * W.feat);
    if (f.genre) add('g:' + f.genre, w * W.genre);
    for (const x of f.tags) add('t:' + x, w * W.tag / Math.max(1, f.tags.length / 2));
    if (f.decade) add('d:' + f.decade, w * W.decade);
  };
  // punto de partida: reproducciones viejas y tus "me gusta" (de antes de que existieran las señales)
  const liked = withPrior ? D.playlists.find((p) => p.id === 'liked') : null;
  const seen = new Set(events.map((e) => (e.yt ? 'yt:' + e.yt : 'id:' + e.id)));
  for (const [id, n] of Object.entries(withPrior ? D.plays || {} : {})) {
    const t = T(id); if (!t || !n || seen.has(keyOf(t))) continue;
    const w = 0.35 * Math.log1p(n);
    feed(t, w); own.set(keyOf(t), (own.get(keyOf(t)) || 0) + w);
  }
  for (const id of (liked ? liked.tracks : [])) {
    const t = T(id); if (!t || seen.has(keyOf(t))) continue;
    feed(t, 2); own.set(keyOf(t), (own.get(keyOf(t)) || 0) + 2);
  }
  // señales, con olvido gradual
  for (const e of events) {
    if (!keep(e)) continue;
    const w = weightOf(e) * Math.pow(0.5, (now - e.t) / HALF_LIFE);
    if (!w) continue;
    const k = e.yt ? 'yt:' + e.yt : 'id:' + e.id;
    feed({ artist: e.a, title: e.ti, genre: e.g, year: e.y }, w);
    if (e.k !== 'seed') own.set(k, (own.get(k) || 0) + w);
    if (e.k === 'play' || e.k === 'skip') lastPlay.set(k, Math.max(lastPlay.get(k) || 0, e.t));
    if (e.k === 'nope') nope.add(k); else if (e.k === 'like') nope.delete(k);
  }
  const sq = (x) => x / (1 + Math.abs(x));   // aplasta a −1…1: 1 escucha no pesa como 50, pero 50 pesan más
  const A = new Map([...aff].map(([k, v]) => [k, sq(v / 2)]));
  const O = new Map([...own].map(([k, v]) => [k, sq(v / 2)]));
  const top = (pfx, n) => [...A].filter(([k, v]) => k.startsWith(pfx) && v > 0.15).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ name: k.slice(2), v }));
  const positives = [...O].filter(([, v]) => v > 0).length + (keep === undefined ? 0 : events.filter((e) => e.k === 'seed' && keep(e)).length);
  return { A, O, lastPlay, nope, positives, signals: events.length, topArtists: top('a:', 8), topGenres: top('g:', 5), topTags: top('t:', 5) };
}

// nombre "lindo" de un artista del perfil (el que figura en tu biblioteca)
const prettyArtist = (n) => { const t = D.tracks.find((x) => norm(x._a) === n) || [...D.remote.values()].find((x) => norm(x._a) === n); return t ? t._a : n; };

// ---------- puntaje ----------
// azar estable durante el día (la lista no cambia en cada clic, pero sí de un día a otro)
// "otra mezcla" / "buscar nuevas": cambia el azar del día y baja lo que se acaba de mostrar, así sale otra cosa
let salt = 0, avoid = new Set();
export function reshuffle(shown) { salt++; avoid = new Set(shown || []); }
const fresh = (id) => (avoid.has(id) ? -0.45 : 0);
const spread = () => (salt ? 0.55 : 0.3);   // con "otra mezcla", más azar
const dayRand = (s) => { let h = 2166136261 ^ (Math.floor(Date.now() / DAY) + salt * 7919); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000) / 1000; };
export function score(t, p = profile()) {
  const f = features(t);
  const g = (k) => p.A.get(k) || 0;
  const parts = {
    artist: g('a:' + f.main) * W.artist,
    feat: f.feats.reduce((a, x) => Math.max(a, g('a:' + x)), 0) * W.feat,
    genre: f.genre ? g('g:' + f.genre) * W.genre : 0,
    // el estilo que más te gusta cuenta entero, los demás un poco
    tag: f.tags.length ? (() => { const v = f.tags.map((x) => g('t:' + x)).sort((a, b) => b - a); return (v[0] + 0.3 * v.slice(1).reduce((a, b) => a + b, 0)) * W.tag; })() : 0,
    decade: f.decade ? g('d:' + f.decade) * W.decade : 0,
    own: (p.O.get(keyOf(t)) || 0) * W.own,
  };
  let s = Object.values(parts).reduce((a, b) => a + b, 0);
  return { s, parts, f };
}
function reason(t, r) {
  const { parts, f } = r;
  const best = Object.entries(parts).filter(([k, v]) => v > 0.08 && k !== 'decade').sort((a, b) => b[1] - a[1])[0];
  if (!best) return 'para descubrir algo distinto';
  switch (best[0]) {
    case 'own': return 'te gusta esta canción';
    case 'artist': return 'porque escuchás ' + prettyArtist(f.main);
    case 'feat': return 'con artistas que escuchás';
    case 'genre': return 'por tu gusto por ' + (t.genre || f.genre);
    case 'tag': return 'te gusta lo ' + f.tags[0];
    default: return '';
  }
}

// elige las mejores sin repetir mucho el mismo artista
function pick(scored, n, perArtist = 3) {
  scored.sort((a, b) => b.final - a.final);
  const out = [], cnt = new Map();
  for (const x of scored) {
    const a = x.f.main || '?';
    const c = cnt.get(a) || 0;
    if (c >= perArtist) continue;
    cnt.set(a, c + 1); out.push(x);
    if (out.length >= n) break;
  }
  return out;
}

// ---------- recomendaciones de tu biblioteca ----------
// "de tu biblioteca": tus archivos y también tus canciones online (las de tus playlists y ♥ y las que escuchaste),
// sin repetir la misma canción (si tenés el archivo, va el archivo)
function mySongs() {
  const out = new Map();
  for (const t of D.tracks) out.set(keyOf(t), t);
  const add = (t) => { if (t && (t.remote || t.linked) && t.available !== false && !t.unknown) { const k = keyOf(t); if (k && !out.has(k)) out.set(k, t); } };
  for (const p of D.playlists) for (const id of p.tracks || []) add(T(id));
  for (const e of events) if (e.yt) add(T('yt_' + e.yt) || (e.ti && Date.now() - e.t < 90 * DAY ? remoteTrack({ videoId: e.yt, title: e.ti, artists: [e.a] }) : null)); else if (e.id) add(T(e.id));
  return [...out.values()];
}
export function recsLocal(n = 40) {
  const p = profile();
  const now = Date.now();
  const scored = [];
  for (const t of mySongs()) {
    if (t.video || t.isVideo) continue;
    const k = keyOf(t);
    if (p.nope.has(k)) continue;
    const r = score(t, p);
    let fin = r.s;
    const last = p.lastPlay.get(k) || 0;
    if (now - last < DAY) fin -= 0.7;                 // la escuchaste hoy
    else if (now - last < 3 * DAY) fin -= 0.3;
    if (!(D.plays || {})[t.id] && !last) fin += 0.12;  // todavía no la escuchaste
    fin += (dayRand(t.id) - 0.5) * spread() + fresh(t.id);   // un poco de azar para descubrir
    scored.push({ t, final: fin, f: r.f, why: reason(t, r) });
  }
  return pick(scored, n).filter((x) => x.final > -0.3).map((x) => ({ id: x.t.id, why: x.why, score: x.final }));
}

// ---------- descubrir en YouTube Music (canciones que no tenés) ----------
const CACHE_KEY = 'pw-discover';
// aprender de lo que ya se recomendó: cada canción mostrada queda anotada (de dónde salió y cuándo); después se mira qué
// hiciste con ella (♥ o escuchada entera = acierto; salteada o "no me interesa" = error). Con eso cada fuente
// (canciones parecidas, por artista, por estilo, populares) pesa más o menos, y las que te gustaron sirven de semilla.
const SHOWN_KEY = 'pw-disc-shown';
function discOutcomes() {
  const first = new Map();
  for (const s of local.get(SHOWN_KEY, []) || []) if (s && s.v && !first.has(s.v)) first.set(s.v, s);
  const res = new Map();
  for (const e of events) {
    if (!e.yt) continue;
    const s = first.get(e.yt); if (!s || e.t < s.at) continue;
    const d = e.k === 'like' ? 2 : e.k === 'nope' ? -2 : e.k === 'skip' ? -1 : e.k === 'play' ? 1 : 0;
    if (d) res.set(e.yt, (res.get(e.yt) || 0) + d);
  }
  const bySrc = {}; let pos = 0, neg = 0;
  for (const [v, sc] of res) {
    for (const src of first.get(v).src || []) { const b = bySrc[src] || (bySrc[src] = { pos: 0, neg: 0 }); if (sc > 0) b.pos++; else if (sc < 0) b.neg++; }
    if (sc > 0) pos++; else if (sc < 0) neg++;
  }
  return { res, bySrc, pos, neg };
}
// cuánto aciertan las recomendaciones (con al menos 5 escuchadas o salteadas)
export function discStats() { const o = discOutcomes(); const n = o.pos + o.neg; return n >= 5 ? { rate: o.pos / n, n } : null; }
// versiones que casi nunca se buscan (salvo que sean lo tuyo)
const ODD = /\b(live|en vivo|ao vivo|karaoke|cover|8d|instrumental|acapella|a cappella|remake|tutorial|lyrics? video)\b/i;
let discovering = null;
export function cachedDiscover() { const c = local.get(CACHE_KEY, null); return c && Date.now() - c.at < 6 * 3600e3 ? c : null; }
export async function recsOnline({ force = false, n = 40 } = {}) {
  if (!force) { const c = cachedDiscover(); if (c) { for (const it of c.items) if (!T('yt_' + it.videoId)) remoteTrack(it); return c; } }
  if (discovering) return discovering;
  discovering = (async () => {
    const p = profile();
    const have = new Set(), haveTitle = new Set();
    for (const t of D.tracks) { if (t.ytId) have.add(t.ytId); haveTitle.add(titleKey(t)); }
    // nuevas de verdad: nada que ya escuchaste alguna vez ni que esté en tus playlists
    const heard = new Set(events.filter((e) => e.yt).map((e) => e.yt));
    for (const pl of D.playlists) for (const id of pl.tracks || []) if (typeof id === 'string' && id.startsWith('yt_')) heard.add(id.slice(3));
    const learn = discOutcomes();
    const srcW = (src) => { const b = learn.bySrc[src]; return b ? 0.5 + (b.pos + 1) / (b.pos + b.neg + 2) : 1; };
    // semillas: las que más te gustan ahora (con olvido gradual) y las recomendaciones que ya te gustaron; de artistas
    // distintos, así no sale todo parecido
    const artistOf = (v) => { const t = T('yt_' + v); if (t) return norm(mainArtist(t)); const e = events.find((x) => x.yt === v); return e ? norm(String(e.a || '').split(/,|&/)[0]) : v; };
    const pool = [...p.O].filter(([k, v]) => k.startsWith('yt:') && v > 0.2).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k]) => k.slice(3));
    for (const t of D.tracks) if (t.ytId && pool.length < 16 && (p.O.get('id:' + t.id) || 0) > 0.2 && !pool.includes(t.ytId)) pool.push(t.ytId);
    const hits = [...learn.res].filter(([, sc]) => sc > 0).map(([v]) => v);
    const seeds = [], seedArt = new Set();
    for (const v of [...hits.sort((a, b) => dayRand(a) - dayRand(b)).slice(0, 2), ...pool.sort((a, b) => dayRand(a) - dayRand(b))]) {
      const a = artistOf(v); if (seedArt.has(a) || seeds.includes(v)) continue;
      seeds.push(v); seedArt.add(a); if (seeds.length >= 4) break;
    }
    const artists = p.topArtists.slice(0, 3).map((a) => prettyArtist(a.name));
    // todavía sin canciones favoritas: buscar por los géneros/estilos que elegiste
    const genreQ = seeds.length < 2 ? [...p.topGenres, ...p.topTags].slice(0, 3).map((g) => g.name) : [];
    const cand = new Map();
    const take = (items, src, w) => (items || []).forEach((it, i) => {
      if (!it || !it.videoId || it.isVideo || /MUSIC_VIDEO_TYPE_UGC/.test(it.type || '') || isCompilation(it)) return;
      const c = cand.get(it.videoId) || { it, hits: 0, rank: 1, src: [] };
      c.hits += w * srcW(src); c.rank = Math.min(c.rank, i / 50); if (!c.src.includes(src)) c.src.push(src); cand.set(it.videoId, c);
    });
    const jobs = [
      ...seeds.map((v) => api.get('/api/ytm/radio/' + v).then((r) => take(r.tracks || r.items, 'radio', 1)).catch(() => {})),
      ...artists.map((a) => api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(a)).then((r) => take((r.items || []).slice(0, 15), 'artista', 0.7)).catch(() => {})),
      ...genreQ.map((g) => api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(g + ' hits')).then((r) => take((r.items || []).slice(0, 15), 'género', 0.6)).catch(() => {})),
    ];
    await Promise.all(jobs);
    // nadie te conoce todavía: lo más escuchado de tu país (Explorar)
    if (cand.size < 10) {
      try {
        const ex = await import('./explore.js'); const d = await ex.loadExplore();
        const top = (d.trending || [])[0];
        if (top) { const l = await api.get('/api/ytm/playlist/' + encodeURIComponent(top.playlistId)); take((l.tracks || []).slice(0, 40), 'popular', 0.5); }
      } catch {}
    }
    const scored = [];
    const likesOdd = (t) => [...features(t).tags].some((x) => (p.A.get('t:' + x) || 0) > 0.15);
    for (const [vid, c] of cand) {
      if (have.has(vid) || heard.has(vid) || seeds.includes(vid) || p.nope.has('yt:' + vid)) continue;
      const t = T('yt_' + vid) || remoteTrack(c.it);
      if (haveTitle.has(titleKey(t))) continue;          // ya la tenés (otra subida de la misma canción)
      const r = score(t, p);
      let fin = r.s + 0.25 * Math.log1p(c.hits) + 0.2 * (1 - c.rank) + (dayRand(vid) - 0.5) * spread() + fresh('yt_' + vid);
      if (ODD.test(t.title || '') && !likesOdd(t)) fin -= 0.35;   // en vivo, karaoke, covers… (si no es lo tuyo)
      const known = r.parts.artist + r.parts.feat > 0.15;
      const why = r.parts.artist > 0.1 ? reason(t, r) : c.src.includes('radio') ? 'parecida a lo que escuchás' : reason(t, r);
      scored.push({ t, final: fin, f: r.f, known, style: r.parts.tag + r.parts.genre, why, it: c.it, c });
    }
    // casi todo de lo que ya sabemos que te gusta, y un 30 % de artistas nuevos para vos con tu mismo estilo
    const fresh30 = pick(scored.filter((x) => !x.known && x.style > 0.05), Math.round(n * 0.3), 1);
    fresh30.forEach((x) => { x.why = 'artista nuevo para vos · ' + x.why.replace(/^para descubrir algo distinto$/, 'de tu estilo'); });
    const rest = pick(scored.filter((x) => !fresh30.includes(x)), n - fresh30.length, 2);
    const best = [...rest, ...fresh30].sort((a, b) => b.final - a.final);
    const out = { at: Date.now(), seeds, artists, items: best.map((x) => ({ ...x.it, why: x.why, score: Math.round(x.final * 100) / 100 })) };
    local.set(CACHE_KEY, out);
    // anotar lo que se mostró, para aprender después qué te gustó
    const shown = local.get(SHOWN_KEY, []) || [];
    for (const x of best) shown.push({ v: x.it.videoId, src: x.c.src, at: out.at });
    local.set(SHOWN_KEY, shown.slice(-2000));
    return out;
  })();
  try { return await discovering; } finally { discovering = null; }
}

// "no me interesa": baja ese tema y un poco a su artista; sale de las recomendaciones
export function nope(t) {
  signal('nope', t);
  const c = local.get(CACHE_KEY, null);
  if (c && t.ytId) { c.items = c.items.filter((x) => x.videoId !== t.ytId); local.set(CACHE_KEY, c); }
}

// ---------- mixes por momento del día ----------
// cada momento tiene su propio perfil (lo que escuchás a esa hora) mezclado con el general
export const SLOTS = {
  madrugada: { name: 'de madrugada', icon: '☾', from: 0, to: 6, mood: 'relajarte' },
  manana: { name: 'de la mañana', icon: '☀️', from: 6, to: 12, mood: 'concentrarte' },
  tarde: { name: 'de la tarde', icon: '◐', from: 12, to: 19, mood: 'entrenar' },
  noche: { name: 'de la noche', icon: '☾', from: 19, to: 24, mood: 'relajarte' },
};
export const slotNow = (h = new Date().getHours()) => Object.keys(SLOTS).find((k) => h >= SLOTS[k].from && h < SLOTS[k].to);
function slotProfile(slot) {
  const c = slotCache.get(slot);
  if (c && c.n === events.length) return c.p;
  const S = SLOTS[slot];
  const p = buildProfile((e) => { const h = new Date(e.t).getHours(); return h >= S.from && h < S.to; }, false);
  slotCache.set(slot, { n: events.length, p });
  return p;
}

// ---------- mixes por momento (entrenar, relajarte, concentrarte) ----------
export const MOODS = {
  entrenar: { name: 'para entrenar', icon: '⚡', search: 'workout phonk', desc: 'con energía: phonk, hardtekk, trap, remixes, sped up',
    tags: ['phonk', 'hardtekk', 'tekk', 'hardstyle', 'drill', 'trap', 'techno', 'bassboosted', 'spedup', 'speedup', 'nightcore', 'metal', 'rock', 'dubstep', 'funk', 'remix', 'house', 'edm', 'workout', 'gym', 'rkt', 'reggaeton'] },
  relajarte: { name: 'para relajarte', icon: '❀', search: 'slowed reverb chill', desc: 'tranquilo: slowed, lofi, acústico, chill',
    tags: ['lofi', 'slowed', 'reverb', 'acoustic', 'acustico', 'piano', 'jazz', 'ambient', 'chill', 'sad', 'sleep', 'rain'] },
  concentrarte: { name: 'para concentrarte', icon: '✎', search: 'lofi instrumental study', desc: 'sin distraerte: instrumental, lofi, piano, bandas sonoras',
    tags: ['instrumental', 'lofi', 'piano', 'ost', 'synthwave', 'ambient', 'classical', 'clasica', 'study', 'orchestral', 'symphonic'] },
};
// lo que no va con un momento aunque tenga un estilo que sí (p. ej. un hardtekk "slowed" no es para relajarse)
const AVOID = { relajarte: ['hardtekk', 'tekk', 'hardstyle', 'metal', 'dubstep', 'drill', 'bassboosted', 'rkt'], concentrarte: ['hardtekk', 'tekk', 'hardstyle', 'metal', 'dubstep', 'drill', 'bassboosted', 'rkt', 'reggaeton'] };
function moodMatch(f, mood) {
  const M = MOODS[mood]; if (!M) return 0;
  if ((AVOID[mood] || []).some((x) => f.tags.includes(x))) return 0;
  const hit = f.tags.filter((x) => M.tags.includes(x)).length + (f.genre && M.tags.some((x) => f.genre.includes(x)) ? 1 : 0);
  return Math.min(1, hit / 1.5);
}
// compilados de una hora, "hits 2021", etc.: no son canciones
const isCompilation = (it) => (it.duration || 0) > 600 || /\b(hits|continuo|nonstop|non-stop|mix 20\d\d|1 hour|1 hora|compilation|recopilaci[oó]n|full album)\b/i.test(it.title || '');
// candidatas: tu biblioteca (archivos y online) + lo último de "descubrí" + lo que se buscó para cada momento
const extraIds = new Set();
function candidates() {
  const out = mySongs().filter((t) => !t.video && !t.isVideo);   // tus archivos y tus canciones online
  const c = local.get(CACHE_KEY, null);
  if (c) for (const it of c.items) out.push(T('yt_' + it.videoId) || remoteTrack(it));
  for (const id of extraIds) { const t = T(id); if (t && !out.includes(t)) out.push(t); }
  return out;
}
function rankWith(list, fn, n, perArtist = 3) {
  const now = Date.now(), p = profile();
  const scored = [];
  for (const t of list) {
    const k = keyOf(t);
    if (p.nope.has(k)) continue;
    const r = score(t, p);
    const extra = fn(t, r);
    if (extra == null) continue;
    let fin = r.s + extra.add;
    const last = p.lastPlay.get(k) || 0;
    if (now - last < DAY) fin -= 0.5;
    fin += (dayRand(t.id) - 0.5) * spread() + fresh(t.id);
    scored.push({ t, final: fin, f: r.f, why: extra.why || reason(t, r) });
  }
  return pick(scored, n, perArtist).map((x) => ({ id: x.t.id, why: x.why, score: x.final }));
}
export function recsMood(mood, n = 40) {
  const M = MOODS[mood];
  return rankWith(candidates(), (t, r) => {
    const m = moodMatch(r.f, mood);
    if (!m) return null;
    const tag = r.f.tags.find((x) => M.tags.includes(x));
    return { add: 0.8 * m, why: tag ? M.name + ' · ' + tag : M.name };
  }, n);
}
// más canciones del momento desde YouTube Music, mezclando tu estilo favorito con el del momento
export async function moodOnline(mood) {
  const M = MOODS[mood];
  const fav = profile().topTags.map((x) => x.name).find((x) => M.tags.includes(x));
  const q = fav ? fav + ' ' + M.search.split(' ').filter((w) => w !== fav)[0] : M.search;
  try {
    const r = await api.get('/api/ytm/search?filter=songs&q=' + encodeURIComponent(q));
    const ids = [];
    for (const it of (r.items || [])) if (it.videoId && !it.isVideo && !isCompilation(it)) { remoteTrack(it); ids.push('yt_' + it.videoId); extraIds.add('yt_' + it.videoId); }
    return ids;
  } catch { return []; }
}
export function recsTime(slot = slotNow(), n = 40) {
  const S = SLOTS[slot];
  const sp = slotProfile(slot);
  const enough = sp.positives >= 3;
  return rankWith(candidates(), (t, r) => {
    let add = 0;
    if (enough) { const rs = score(t, sp); add = 0.9 * rs.s; if (rs.s > 0.3) return { add, why: 'lo que escuchás ' + S.name }; }
    add += 0.35 * moodMatch(r.f, S.mood);   // sin historia a esta hora: el estilo que suele ir con el momento
    return { add };
  }, n);
}

export const tasteReady = () => loaded;
export const tasteEvents = () => events;
// borrar el historial: se olvidan las escuchas y los saltos (los ♥, playlists y "no me interesa" quedan)
export function forgetListens() {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].k === 'play' || events[i].k === 'skip') events.splice(i, 1);
  pending = pending.filter((e) => e.k !== 'play' && e.k !== 'skip');
  prof = null;
  bus.emit('taste');
}

// ---------- Smart Shuffle (aleatorio inteligente) ----------
// En vez de puro azar: prioriza tus favoritas, baja lo que sonó hace poco (anti-repetición: cuanto más reciente, menos
// chance), no repite el mismo artista seguido, alterna estilos y cada tanto mete una que todavía no escuchaste.
const djEnergy = () => { try { return JSON.parse(localStorage.getItem('pw-dj') || '{}') || {}; } catch { return {}; } };
const styleOf = (f) => f.tags[0] || f.genre || '';
export function smartOrder(ids, prevId) {
  const p = profile(), now = Date.now(), liked = new Set((D.playlists.find((x) => x.id === 'liked') || { tracks: [] }).tracks);
  const items = ids.map((id) => {
    const t = T(id); const k = t ? keyOf(t) : id; const f = t ? features(t) : { main: '', tags: [], genre: '' };
    const last = p.lastPlay.get(k) || 0;
    const fav = (p.O.get(k) || 0) + (liked.has(id) ? 0.5 : 0);
    const recent = last ? Math.exp(-(now - last) / (8 * 3600e3)) : 0;     // 1 si sonó recién, ~0 después de un día
    return { id, artist: f.main || '?', style: styleOf(f), base: 0.7 * fav - 1.3 * recent + Math.random() * 0.9, unknown: !last && fav <= 0 };
  });
  const out = [];
  let a1 = prevId && T(prevId) ? features(T(prevId)).main : '', a2 = '', st = prevId && T(prevId) ? styleOf(features(T(prevId))) : '';
  const left = new Set(items.map((_, i) => i));
  while (left.size) {
    const step = out.length;
    let best = -1, bestV = -Infinity;
    for (const i of left) {
      const x = items[i];
      let v = x.base;
      if (x.artist === a1) v -= 0.9; else if (x.artist === a2) v -= 0.4;   // no el mismo artista seguido
      if (x.style && x.style === st) v -= 0.25;                            // alternar estilos
      if (step % 6 === 5 && x.unknown) v += 0.8;                            // cada tanto, una que no escuchaste
      if (v > bestV) { bestV = v; best = i; }
    }
    const x = items[best];
    left.delete(best); out.push(x.id);
    a2 = a1; a1 = x.artist; st = x.style;
  }
  return out;
}

// ---------- cola que se adapta (Adaptive Queue) ----------
// Mientras escuchás con aleatorio, se miran las últimas canciones: si salteás las tranquilas y escuchás enteras las más
// intensas (o al revés, o un estilo/artista), las próximas de la cola se reordenan de a poco hacia eso.
const session = [];   // { artist, style, energy, ok }
export function noteListen(t, ok) {
  if (!t) return;
  const f = features(t), e = djEnergy()[t.id];
  session.push({ artist: f.main, style: styleOf(f), energy: e && e.e != null ? e.e : null, ok });
  if (session.length > 12) session.shift();
}
// devuelve la cola con las próximas `win` canciones reordenadas (o null si no hay motivo para cambiar)
export function adaptQueue(queue, qi, win = 12) {
  const recent = session.slice(-6);
  if (recent.length < 3 || recent.filter((x) => !x.ok).length < 2) return null;   // hace falta ver que salteás
  const okE = recent.filter((x) => x.ok && x.energy != null).map((x) => x.energy), badE = recent.filter((x) => !x.ok && x.energy != null).map((x) => x.energy);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const want = okE.length ? avg(okE) : badE.length ? 1 - avg(badE) : null;   // energía que viene gustando
  const style = new Map(), art = new Map();
  for (const x of recent) { const d = x.ok ? 1 : -1; if (x.style) style.set(x.style, (style.get(x.style) || 0) + d); if (x.artist) art.set(x.artist, (art.get(x.artist) || 0) + d); }
  const en = djEnergy();
  const nextIds = queue.slice(qi + 1, qi + 1 + win);
  if (nextIds.length < 3) return null;
  const sc = nextIds.map((id, i) => {
    const t = T(id); if (!t) return { id, v: -i * 0.01 };
    const f = features(t), e = en[id];
    let v = -i * 0.04;                                            // el orden de antes cuenta un poco
    if (want != null && e && e.e != null) v -= Math.abs(e.e - want) * 1.5;
    v += 0.3 * (style.get(styleOf(f)) || 0) + 0.25 * (art.get(f.main) || 0);
    return { id, v };
  });
  const sorted = sc.slice().sort((a, b) => b.v - a.v).map((x) => x.id);
  if (sorted.every((id, i) => id === nextIds[i])) return null;
  return [...queue.slice(0, qi + 1), ...sorted, ...queue.slice(qi + 1 + win)];
}

// ---------- Tu ADN musical (Music DNA) ----------
// Un resumen de tu perfil con lo que Petalwave ya sabe: estilos, artistas, ritmo (BPM) y energía de lo que escuchás
// entero, duración que preferís, a qué hora escuchás y qué repetís. Todo en tu equipo.
export function musicDNA() {
  const p = profile(), dj = djEnergy();
  const plays = events.filter((e) => e.k === 'play');
  const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const ids = plays.map((e) => (e.yt ? 'yt_' + e.yt : e.id));
  const bpm = median(ids.map((id) => dj[id] && dj[id].b).filter((v) => v > 40));
  const energy = median(ids.map((id) => dj[id] && dj[id].e).filter((v) => v != null));
  const dur = median(plays.map((e) => e.d).filter((v) => v > 30 && v < 1200));
  const hours = new Array(24).fill(0);
  for (const e of plays) hours[new Date(e.t).getHours()]++;
  const rep = new Map();
  for (const e of plays) { const k = e.yt ? 'yt_' + e.yt : e.id; const x = rep.get(k) || { id: k, title: e.ti, artist: e.a, n: 0 }; x.n++; rep.set(k, x); }
  const repeats = [...rep.values()].filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 5);
  const skips = events.filter((e) => e.k === 'skip').length;
  return {
    plays: plays.length, skipRate: plays.length + skips ? skips / (plays.length + skips) : 0,
    styles: [...p.topTags, ...p.topGenres].slice(0, 6).map((x) => ({ name: x.name, v: x.v })),
    artists: p.topArtists.slice(0, 6).map((x) => ({ name: prettyArtist(x.name), v: x.v })),
    bpm, energy, dur, hours, repeats, discovery: discStats(),
    // tonalidad (mayor/menor) y la energía de noche contra la de día, para explicarlo en palabras
    minor: (() => { const k = ids.map((id) => dj[id] && dj[id].key).filter((v) => v != null); return k.length >= 8 ? k.filter((v) => v >= 12).length / k.length : null; })(),
    nightE: median(plays.filter((e) => { const h = new Date(e.t).getHours(); return h >= 21 || h < 5; }).map((e) => { const x = dj[e.yt ? 'yt_' + e.yt : e.id]; return x && x.e; }).filter((v) => v != null)),
    dayE: median(plays.filter((e) => { const h = new Date(e.t).getHours(); return h >= 8 && h < 19; }).map((e) => { const x = dj[e.yt ? 'yt_' + e.yt : e.id]; return x && x.e; }).filter((v) => v != null)),
  };
}

// 💬 ¿por qué me gusta lo que me gusta? El ADN musical contado en palabras simples (solo lo que hay datos para decir)
export function tasteWords(d = musicDNA()) {
  if (!d || d.plays < 15) return [];
  const out = [], st = d.styles.map((x) => x.name), ar = d.artists.map((x) => x.name);
  if (st.length) out.push(`Lo tuyo es ${st.length > 1 ? st[0] + ' y ' + st[1] : st[0]}${ar.length ? `, y siempre volvés a ${ar[0]}` : ''}.`);
  else if (ar.length) out.push(`Siempre volvés a ${ar[0]}${ar[1] ? ' y ' + ar[1] : ''}.`);
  if (d.bpm) out.push(d.bpm < 90 ? 'Te gustan los temas lentos, que se toman su tiempo.' : d.bpm < 112 ? 'Preferís un ritmo tranquilo, para escuchar sin apuro.' : d.bpm < 135 ? 'Tu ritmo es el del medio: para mover la cabeza sin cansarte.' : 'Te van los temas rápidos, con pulso alto.');
  if (d.minor != null) { if (d.minor >= 0.62) out.push('Te tiran los tonos menores: lo melancólico te gana.'); else if (d.minor <= 0.38) out.push('Elegís sobre todo tonos mayores, los que suenan más luminosos.'); }
  if (d.nightE != null && d.dayE != null) { if (d.nightE < d.dayE - 0.08) out.push('A la noche bajás un cambio: escuchás cosas más tranquilas que de día.'); else if (d.nightE > d.dayE + 0.08) out.push('A la noche subís la intensidad: lo más fuerte lo dejás para tarde.'); }
  if (d.repeats[0] && d.repeats[0].n >= 5) out.push(`«${d.repeats[0].title}» es tu canción imán: la pusiste ${d.repeats[0].n} veces.`);
  const full = 1 - d.skipRate;
  if (full >= 0.85) out.push('Sos de escuchar las canciones enteras.'); else if (full < 0.6) out.push('Salteás bastante: cuando ponés música, buscás algo puntual.');
  if (d.dur) { if (d.dur < 170) out.push('Te gustan cortitas, que vayan al grano.'); else if (d.dur > 300) out.push('No te asustan los temas largos.'); }
  return out;
}
