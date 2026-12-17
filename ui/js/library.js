// biblioteca: vistas (canciones, artistas, álbumes, géneros, años, recientes, duplicados, playlists, automáticas),
// búsqueda instantánea, lista virtualizada, selección múltiple, menú contextual, arrastrar a playlists y edición de etiquetas
import { $, $$, bus, P, api, esc, fmtTime, fmtSize, norm, icon, coverUrl, toast, modal, prompt2, confirm2, ctxMenu, debounce, ago, emptyState } from './core.js';
import { saveOffline, removeOffline, savedOffline, isKept, toggleKeep, setKeepResolver, savedTracks, savedCount, fillSaved, refreshOffline, offlineState } from './offline.js';
import { chooseFormat } from './dlpick.js';
import { D, T, loadLibrary, loadPlaylists, loadAuto, plOp, trackLabel, ytm, loadYtmList, loadYtmPlaylists } from './data.js';
import { playList, playNext, addQueue, radio, S as PS, current } from './player.js';
import { openRadio } from './ytmui.js';
import { isLiked, toggleLike } from './likes.js';
import { sharePlaylist, importDialog } from './share.js';
import { signal, recsLocal, recsOnline, cachedDiscover, profile, nope, recsMood, recsTime, moodOnline, MOODS, SLOTS, slotNow, reshuffle, discStats } from './taste.js';

// ---------- recomendaciones (taste.js) ----------
// se calculan al entrar a la vista o con "actualizar" (no en cada canción, para que la lista no salte)
const REC = { local: null, disc: null, discLoading: false, discErr: '', mix: null, mixLoading: false };
function loadMix(key) {
  const calc = () => { REC.mix = key === 'time' ? recsTime() : recsMood(key); for (const r of REC.mix) WHY.set(r.id, r.why); };
  calc();
  if (key !== 'time' && MOODS[key]) {   // sumar canciones del momento desde YouTube Music
    REC.mixLoading = true;
    moodOnline(key).then(() => { if (view.type === 'mix' && view.key === key) calc(); }).finally(() => { REC.mixLoading = false; if (view.type === 'mix' && view.key === key) render(); });
  }
}
const mixInfo = (key) => key === 'time' ? { name: 'Mix ' + SLOTS[slotNow()].name, desc: 'lo que solés escuchar a esta hora, según tus gustos' } : { name: 'Mix ' + MOODS[key].name, desc: MOODS[key].desc };
const WHY = new Map();
function loadDisc(force) {
  if (REC.discLoading) return;
  REC.discLoading = true; REC.discErr = '';
  if (view.type === 'disc') render();
  recsOnline({ force }).then((r) => { REC.disc = r; for (const it of r.items) WHY.set('yt_' + it.videoId, it.why); })
    .catch((e) => { REC.discErr = e.message; })
    .finally(() => { REC.discLoading = false; if (view.type === 'disc') render(); });
}
function tasteLine() {
  const p = profile();
  const arts = p.topArtists.slice(0, 4).map((a) => { const t = D.tracks.find((x) => norm(x._a) === a.name); return t ? t._a : a.name; });
  const bits = [];
  if (arts.length) bits.push('escuchás ' + arts.join(', '));
  if (p.topTags.length) bits.push('te gusta lo ' + p.topTags.slice(0, 2).map((x) => x.name).join(' y '));
  if (p.topGenres.length) bits.push(p.topGenres.slice(0, 2).map((x) => x.name).join(', '));
  return bits.join(' · ');
}
import { C } from './custom.js';
import { renderHistory } from './history.js';
import { rules, ruleById, ruleTracks, editRule, removeRule } from './ruleplaylists.js';
import { recognizedHistory } from './recognize.js';
import { renderMap, mapLeave } from './musicmap.js';
import { openTikTok } from './tiktok.js';
import { editPlaylist } from './pledit.js';
import { PC, pcName, isPcLinked, syncNow as pcSync, downloadFromPc, bringFromPc, sendToPc } from './link.js';
import { recordNav } from './adapt.js';
import { renderCast, castMenu, castLeave } from './cast.js';
import { findDupes, bestOf, whyBest, onlineTwins } from './tidy.js';

const ROW_H = () => (document.body.classList.contains('compact') ? 38 : C().rowH);
const COLS = '44px minmax(0,2.6fr) minmax(0,1.3fr) 60px 42px 64px 32px';
let view = { type: 'songs' };
let ids = [];                 // ids visibles en la vista actual (después de buscar/filtrar/ordenar)
let sel = new Set(), anchor = -1;
let dupes = [];

export const lib = { view: () => view, ids: () => ids };

// ---------- navegación ----------
// nombre de una vista (para "tus accesos" de Inicio)
function viewName(v) {
  if (v.type === 'rule') return ruleById(v.key)?.name || '';
  if (v.type === 'pl') { const p = D.playlists.find((x) => x.id === v.key); return p ? p.name : v.key === 'liked' ? 'Me gusta' : ''; }
  if (v.type === 'auto') { const a = D.auto.find((x) => x.id === v.key); return a ? a.name : ''; }
  if (v.type === 'mix') return mixInfo(v.key).name;
  if (v.type === 'ytm') { if (v.key === 'liked') return 'Me gusta (YouTube Music)'; const p = (ytm.playlists || []).find((x) => x.playlistId === v.key); return p ? p.title : ''; }
  if (v.type === 'album') return v.key.album;
  if (v.type === 'pc') return pcName();
  return '';
}
export function go(v) {
  view = v;
  $$('#navPl [data-rule]').forEach((b) => b.classList.toggle('on', v.type === 'rule' && b.dataset.rule === v.key));
  try { if (v.key || ['recs', 'disc', 'hist'].includes(v.type)) recordNav(v, viewName(v)); } catch {}
  if (v.type === 'recs') { REC.local = recsLocal(60); for (const r of REC.local) WHY.set(r.id, r.why); }
  if (v.type === 'mix') loadMix(v.key);
  if (v.type === 'saved') refreshOffline().then(() => fillSaved());
  $$('#lnav [data-mix]').forEach((b) => b.classList.toggle('on', v.type === 'mix' && b.dataset.mix === v.key));
  if (v.type === 'disc' && !REC.disc) { const c = cachedDiscover(); if (c) { REC.disc = c; for (const it of c.items) WHY.set('yt_' + it.videoId, it.why); } else loadDisc(false); }
  sel.clear(); anchor = -1;
  // !!: con un valor undefined, classList.toggle no apaga sino que invierte (y se marcaban varias a la vez)
  $$('#lnav [data-view], #lnav [data-pl], #lnav [data-auto], #lnav [data-ytm]').forEach((b) => b.classList.toggle('on', !!(
    (b.dataset.view && (b.dataset.view === v.type || (b.dataset.view === 'pods' && v.type === 'pod')) && (!v.key || v.type === 'pod')) || (b.dataset.pl && v.type === 'pl' && b.dataset.pl === v.key) ||
    (b.dataset.auto && v.type === 'auto' && b.dataset.auto === v.key) || (b.dataset.ytm && v.type === 'ytm' && b.dataset.ytm === v.key))));
  $('#lbody').scrollTop = 0;
  if (['songs', 'artists', 'albums', 'genres', 'years', 'recent', 'dupes'].includes(v.type) && !v.key) P.set('libView', v.type);
  render();
}

function applyNavFilter() {
  const q = norm(($('#navFlt') || {}).value || '').trim();
  $$('#navYtm [data-ytm], #navPl button, #navAuto [data-auto]').forEach((b) => b.classList.toggle('flt-hide', !!q && !norm(b.textContent).includes(q)));
  // al buscar, abrir las secciones para que se vean los resultados
  if (q) $$('#lnav .lgrp.closed').forEach((g) => { if (g.dataset.grp !== 'lib') g.classList.add('peek'), g.classList.remove('closed'); });
  else $$('#lnav .lgrp.peek').forEach((g) => { g.classList.remove('peek'); g.classList.add('closed'); });
}
function renderNav() {
  const artists = new Set(), albums = new Set();
  for (const t of D.tracks) { artists.add(t._a); if (t.album) albums.add(t.album + '|' + (t.albumArtist || t.artist)); }
  $('#cSongs').textContent = D.tracks.length || '';
  $('#cArtists').textContent = artists.size || '';
  $('#cAlbums').textContent = albums.size || '';
  { const c = $('#cSaved'); if (c) c.textContent = savedCount() || ''; }
  { const mt = $('#navMixTime'); if (mt) mt.lastChild.textContent = 'mix ' + SLOTS[slotNow()].name; }
  $('#navAuto').innerHTML = D.auto.filter((a) => a.id !== 'auto:foryou').slice(0, 9).map((a) => `<button data-auto="${esc(a.id)}" title="${esc(a.desc)}">${esc(a.name)}<span class="c">${a.tracks.length}</span></button>`).join('') || '<div class="m" style="padding:2px 8px">escuchá algo y aparecen tus mixes</div>';
  // listas de tu cuenta de YouTube Music: suenan online sin descargar (lo que ya tenés, desde el archivo)
  const st = ytm.status;
  const cnt = (k) => { const l = ytm.lists.get(k); return l ? l.ids.length : ''; };
  $('#navYtm').innerHTML = !st ? '<div class="ytm-hint">conectando…</div>'
    : !st.auth ? `<div class="ytm-hint">iniciá sesión en <a data-goytm>YouTube Music (3)</a> para ver tus me gusta y playlists acá, sin descargar</div>`
    : `<button data-ytm="liked">${icon('heart')}me gusta<span class="c">${cnt('liked')}</span></button>` +
      (ytm.playlists || []).filter((p) => p.playlistId && p.playlistId !== 'LM' && p.playlistId !== 'SE').map((p) => `<button data-ytm="${esc(p.playlistId)}" title="${esc(p.title)}">${icon('sync')}${esc(p.title)}<span class="c">${cnt(p.playlistId) || p.count || ''}</span></button>`).join('');
  $$('#lnav [data-ytm]').forEach((b) => b.classList.toggle('on', view.type === 'ytm' && b.dataset.ytm === view.key));
  const pls = [...D.playlists].sort((a, b) => (b.id === 'liked') - (a.id === 'liked'));
  if (!pls.some((p) => p.id === 'liked')) pls.unshift({ id: 'liked', name: 'Me gusta', tracks: [] });
  // 💻 la PC vinculada (en el celular)
  $('#navPl').innerHTML = (isPcLinked() ? `<button data-view="pc" title="tus canciones de la PC: suenan por la WiFi">💻 ${esc(pcName())}<span class="c">${PC.items.length || ''}</span></button>` : '') + pls.map((p) => `<button data-pl="${esc(p.id)}"${p.id === 'liked' ? ' class="pl-liked"' : ''}>${icon(p.id === 'liked' ? 'heart' : 'lyr')}${esc(p.name)}<span class="c">${p.tracks.length || ''}</span></button>`).join('');
  // re-marcar la vista activa
  $('#navPl').insertAdjacentHTML('beforeend', rules().map((r) => `<button data-rule="${esc(r.id)}" class="${view.type === 'rule' && view.key === r.id ? 'on' : ''}">${icon('lyr')}${esc(r.name)}</button>`).join(''));
  $$('#lnav [data-pl]').forEach((b) => b.classList.toggle('on', view.type === 'pl' && b.dataset.pl === view.key));
  $$('#lnav [data-auto]').forEach((b) => b.classList.toggle('on', view.type === 'auto' && b.dataset.auto === view.key));
  applyNavFilter();
}

// ---------- datos de cada vista ----------
function filtered(list) {
  const q = norm($('#q').value.trim()), ext = $('#fExt').value, kind = $('#fKind').value;
  const words = q ? q.split(/\s+/) : [];
  const isVid = (t) => !!(t.video || t.isVideo);
  return list.filter((t) => t && (!ext || t.ext === ext) && (!kind || (kind === 'video') === isVid(t)) && words.every((w) => t._s.includes(w)));
}
const SORTS = {
  title: (a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }),
  artist: (a, b) => a._a.localeCompare(b._a, 'es', { sensitivity: 'base' }) || (a.album || '').localeCompare(b.album || '') || (a.trackNo || 0) - (b.trackNo || 0),
  album: (a, b) => (a.album || '￿').localeCompare(b.album || '￿', 'es') || (a.trackNo || 0) - (b.trackNo || 0),
  duration: (a, b) => a.duration - b.duration,
  plays: (a, b) => (D.plays[a.id] || 0) - (D.plays[b.id] || 0),
  added: (a, b) => a.added - b.added,
  ext: (a, b) => a.ext.localeCompare(b.ext),
  year: (a, b) => (a.year || 0) - (b.year || 0),
};
function sorted(list, sort) {
  if (!sort) return list;
  const f = SORTS[sort.key] || SORTS.added;
  return list.slice().sort((a, b) => f(a, b) * sort.dir);
}

// orden por vista (playlists, YouTube Music, mixes…): null = orden original de la lista
const viewSorts = new Map();
const vkey = () => view.type + ':' + (typeof view.key === 'object' ? JSON.stringify(view.key) : view.key || '');
const curSort = () => (view.type === 'songs' ? P.get('libSort') : viewSorts.get(vkey()) || null);
// "✈ mantener sin internet": botón (solo si la playlist tiene canciones online) y qué canciones tiene cada una
const keepBtn = (key, list) => (list.some((t) => t.remote) || isKept(key) ? `<button class="cb ${isKept(key) ? 'on' : ''}" data-h="offkeep" title="las canciones online de esta playlist (y las que le sumes) se guardan solas para escucharlas sin internet">✈ <span>${isKept(key) ? 'siempre sin internet ✓' : 'mantener sin internet'}</span></button>` : '');
setKeepResolver((key) => {
  const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (type === 'pl') { const p = D.playlists.find((x) => x.id === id); return p ? p.tracks.map(T).filter(Boolean) : []; }
  if (type === 'ytm') { const l = ytm.lists.get(id); if (!l || Date.now() - l.at > 6 * 3600e3) loadYtmList(id); return l ? l.ids.map(T).filter(Boolean) : []; }
  return [];
});
function viewTracks() {
  const vs = view.type === 'songs' ? null : viewSorts.get(vkey());
  const list = viewTracksRaw();
  return vs ? sorted(list, vs) : list;
}
function viewTracksRaw() {
  const all = D.tracks;
  switch (view.type) {
    case 'rule': return filtered(ruleTracks(ruleById(view.key)));
    case 'songs': return sorted(filtered(all), P.get('libSort'));
    case 'recent': return filtered(all).sort((a, b) => b.added - a.added).slice(0, 200);
    case 'saved': return filtered(savedTracks());
    case 'artist': return sorted(filtered(all.filter((t) => t._a === view.key)), { key: 'album', dir: 1 });
    case 'album': return filtered(all.filter((t) => t.album === view.key.album && (t.albumArtist || t.artist) === view.key.artist)).sort((a, b) => (a.discNo || 0) - (b.discNo || 0) || (a.trackNo || 0) - (b.trackNo || 0) || a.title.localeCompare(b.title));
    case 'genre': return sorted(filtered(all.filter((t) => (t.genre || '—') === view.key)), P.get('libSort'));
    case 'year': return sorted(filtered(all.filter((t) => String(t.year || '—') === view.key)), { key: 'artist', dir: 1 });
    case 'pc': return sorted(filtered(PC.items), P.get('libSort'));
    case 'pl': { const p = D.playlists.find((x) => x.id === view.key); return p ? filtered(p.tracks.map(T).filter(Boolean)) : []; }
    case 'recs': return filtered((REC.local || []).map((r) => T(r.id)).filter(Boolean));
    case 'mix': return filtered((REC.mix || []).map((r) => T(r.id)).filter(Boolean));
    case 'disc': return filtered((REC.disc ? REC.disc.items : []).map((it) => T('yt_' + it.videoId)).filter(Boolean));
    case 'auto': { const a = D.auto.find((x) => x.id === view.key); return a ? filtered(a.tracks.map(T)) : []; }
    case 'ytm': {
      const l = ytm.lists.get(view.key);
      if (!l || Date.now() - l.at > 5 * 60e3) loadYtmList(view.key);   // sincronizar en segundo plano
      return l ? filtered(l.ids.map(T)) : [];
    }
    default: return [];
  }
}

// ---------- render ----------
export function render() {
  const head = $('#lhead'), body = $('#lbody');
  body.oncontextmenu = null;
  const q = $('#q').value.trim();
  if (!['radio', 'pods', 'pod'].includes(view.type)) castLeave();
  if (view.type !== 'map') mapLeave();
  if (view.type === 'map') { ids = []; $('#qCount').textContent = ''; return renderMap(head, body); }
  if (['artists', 'albums', 'genres', 'years'].includes(view.type) && !q) return renderGroups(head, body);
  if (view.type === 'dupes') return renderDupes(head, body);
  if (view.type === 'radio' || view.type === 'pods' || view.type === 'pod') { ids = []; $('#qCount').textContent = ''; return renderCast(view, head, body); }
  if (view.type === 'hist') { ids = []; return renderHistory(head, body); }
  // con búsqueda escrita en una vista de grupos, mostrar canciones
  const list = ['artists', 'albums', 'genres', 'years'].includes(view.type) ? sorted(filtered(D.tracks), P.get('libSort')) : viewTracks();
  ids = list.map((t) => t.id);
  $('#qCount').textContent = q ? `${ids.length} resultados` : '';
  head.innerHTML = headerHtml(list) + tableHead();
  bindHeader(head, list);
  renderTable(body);
}

function headerHtml(list) {
  const total = list.reduce((a, t) => a + (t.duration || 0), 0);
  const sub = `${list.length} canciones · ${fmtTime(total)}`;
  const acts = (extra = '') => `<div class="acts"><button class="go" data-h="play">${icon('play')} reproducir</button><button class="cb" data-h="shuffle">${icon('shuf')} aleatorio</button>${extra}</div>`;
  const big = (title, coverId, kind, extra) => `<div class="ttlbar">${coverId ? `<img class="hcover" src="${coverUrl(coverId, 't')}" onerror="this.style.visibility='hidden'">` : ''}<div><div class="sub">${esc(kind)}</div><h2 data-raw>${esc(title)}</h2><div class="sub">${sub}</div>${acts(extra)}</div></div>`;
  const firstCover = (l) => (l.find((t) => t.hasCover || t.video) || l[0] || {}).id;
  switch (view.type) {
    case 'rule': return big(ruleById(view.key)?.name || 'Playlist', firstCover(list), 'playlist con reglas',
      '<button class="cb" data-h="editrule">editar reglas</button><button class="cb danger" data-h="delrule">borrar</button>');
    case 'artist': return big(view.key, firstCover(list), 'artista', `<button class="cb" data-h="radio">${icon('radio')} radio</button><button class="cb" data-h="rank" title="elegí entre dos canciones hasta armar tu top de este artista">🥇 mi ranking</button>`);
    case 'album': return big(view.key.album, firstCover(list), 'álbum · ' + view.key.artist);
    case 'genre': return big(view.key, null, 'género');
    case 'year': return big(view.key, null, 'año');
    case 'pc': {
      const st = PC.status || {}, miss = list.filter((t) => !t.here).length;
      const kind = st.online === false ? 'tu PC · no está en esta WiFi ahora: prendela con Petalwave abierto' : 'tu PC · suenan por la WiFi, sin copiarlas';
      return big('💻 ' + pcName(), null, kind, `<button class="cb" data-h="pcbring" title="seguí en el celular con lo que suena en la PC">📲 traer lo que suena</button><button class="cb" data-h="pcsend" title="lo que suena acá sigue en la PC">💻 seguir en la PC</button><button class="cb" data-h="pcsync">${icon('sync')} juntar playlists y ♥</button>${miss ? `<button class="cb" data-h="pcdl">${icon('dl')} bajar al celular (${miss})</button>` : ''}`);
    }
    case 'pl': { const p = D.playlists.find((x) => x.id === view.key) || (view.key === 'liked' ? { id: 'liked', name: 'Me gusta', tracks: [] } : null);
      const shareBtn = `<button class="cb" data-h="sharepl" title="código QR para pasarla a otro Petalwave">${icon('qr')} compartir</button><button class="cb" data-h="giftpl" title="regalarla con un mensaje, dedicarla o guardarla en una cápsula del tiempo">${icon('gift')} regalar</button>`;
      const editBtn = `<button class="cb" data-h="editpl" title="cambiar el orden, sacar canciones o el nombre">✎ editar</button>`;
      if (p && p.id === 'liked') return big('Me gusta', firstCover(list), p.tracks.length ? `${p.tracks.length} ${p.tracks.length === 1 ? 'canción' : 'canciones'} · tocá ♥ en el reproductor para sumar más` : 'todavía vacía: tocá ♥ mientras suena una canción', p.tracks.length ? editBtn + shareBtn : '');
      return p ? big(p.name, firstCover(list), 'playlist', `${p.tracks.length ? editBtn : ''}${shareBtn}${keepBtn('pl:' + p.id, list)}${p.tracks.length ? '' : '<button class="cb" data-h="rename">renombrar</button>'}<button class="cb danger" data-h="delpl">borrar</button>`) : ''; }
    case 'auto': { const a = D.auto.find((x) => x.id === view.key); return a ? big(a.name, firstCover(list), a.desc, `<button class="cb" data-h="savepl">guardar como playlist</button>`) : ''; }
    case 'ytm': {
      const l = ytm.lists.get(view.key) || {};
      const pl = (ytm.playlists || []).find((p) => p.playlistId === view.key);
      const online = list.filter((t) => t.remote).length;
      const name = view.key === 'liked' ? 'Me gusta' : (pl && pl.title) || l.title || 'playlist';
      const syncTxt = ytm.loading.has(view.key) ? 'sincronizando…' : l.at ? 'sincronizado ' + ago(l.at) : '';
      const noVid = $('#fKind').value === 'audio';
      const extra = `<button class="cb" data-h="ytmsync">${icon('sync')} actualizar</button>${online ? `<button class="cb" data-h="offsave" title="las baja a lo guardado de Petalwave (no a tu carpeta de música) para escucharlas sin internet">✈ guardar sin internet</button><button class="cb" data-h="ytmdl">${icon('dl')} descargar las ${online} online</button>${keepBtn('ytm:' + view.key, list)}` : ''}<button class="cb ${noVid ? 'on' : ''}" data-h="novideo" title="ocultar videoclips y videos subidos por usuarios">sin videos</button>`;
      return `<div class="ttlbar"><img class="hcover" src="${pl && pl.thumb ? esc(pl.thumb) : coverUrl((list[0] || {}).id || '')}" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'"><div>
        <div class="sub">youtube music · ☁ ${online} online sin descargar · ${list.length - online} en tu PC · ${esc(syncTxt)}</div><h2 data-raw>${esc(name)}</h2>
        <div class="sub">${sub}${l.error ? ' · <span style="color:var(--warn)">' + esc(l.error) + '</span>' : ''}</div>${acts(extra)}</div></div>`;
    }
    case 'recs': case 'disc': {
      const p = profile();
      const disc = view.type === 'disc';
      const cold = p.positives < 3 ? '<div class="sub rec-cold">todavía te conozco poco: escuchá canciones enteras, saltá las que no te gustan y tocá ♥ para que las recomendaciones mejoren</div>' : '';
      const state = disc ? (REC.discLoading ? 'buscando canciones nuevas para vos…' : REC.discErr ? '<span style="color:var(--warn)">' + esc(REC.discErr) + '</span>' : REC.disc ? 'actualizado ' + ago(REC.disc.at) + ' · suenan online, sin descargar' + (() => { const st = discStats(); return st ? ` · acierto ${Math.round(st.rate * 100)} % (de ${st.n} que escuchaste o salteaste)` : ''; })() : '') : '';
      const extra = `<button class="cb" data-h="recsnew">${icon('sync')} ${disc ? 'buscar nuevas' : 'otra mezcla'}</button>`;
      const line = tasteLine();
      return `<div class="ttlbar"><div><div class="sub">${disc ? 'descubrí · youtube music' : 'recomendadas · de tu biblioteca'}</div><h2>${disc ? 'Canciones nuevas para vos' : 'Para vos'}</h2>
        <div class="sub">${line ? 'Según tus gustos: ' + esc(line) : 'según lo que escuchás'}${state ? ' · ' + state : ''}</div><div class="sub">${sub}</div>${cold}${acts(extra)}</div></div>`;
    }
    case 'mix': {
      const m = mixInfo(view.key);
      const note = list.length < 6 ? '<div class="sub rec-cold">' + (REC.mixLoading ? 'buscando más canciones en YouTube Music…' : 'pocas canciones de este estilo por ahora: escuchá más y tocá ♥, o probá "descubrí"') + '</div>' : '';
      return `<div class="ttlbar"><div><div class="sub">mix · según tus gustos</div><h2>${esc(m.name)}</h2><div class="sub">${esc(m.desc)}${REC.mixLoading ? ' · buscando más…' : ''}</div><div class="sub">${sub}</div>${note}${acts(`<button class="cb" data-h="recsnew">${icon('sync')} otra mezcla</button>`)}</div></div>`;
    }
    case 'saved': {
      const o = offlineState(), online = list.filter((t) => t.remote && t.available !== false && !t.unknown).length;
      const extra = online ? `<button class="cb" data-h="ytmdl" title="pasarlas a tu carpeta de música como archivos">${icon('dl')} descargar a mi música</button>` : '';
      return `<div class="ttlbar"><div><h2>guardadas</h2><div class="sub">suenan sin internet · no están en tu carpeta de música · ${fmtSize(o.bytes || 0)}${o.maxMB ? ' de ' + fmtSize(o.maxMB * 1048576) : ''}</div><div class="sub">${sub}</div>${acts(extra)}</div></div>`;
    }
    case 'recent': return `<div class="ttlbar"><div><h2>recientes</h2><div class="sub">lo último que entró a la biblioteca · ${sub}</div>${acts()}</div></div>`;
    default: return `<div class="ttlbar" style="padding-bottom:6px"><div><div class="sub">${sub}${D.scan && D.scan.scanning ? ' · escaneando…' : ''}</div>${acts(window.PetalwaveNative || view.type !== 'songs' ? '' : '<button class="cb" data-h="tidy" title="portadas que faltan, nombres desprolijos y canciones repetidas">✨ ordenar mi música</button>')}</div></div>`;
  }
}
function tableHead() {
  const s = curSort();
  const h = (k, l) => `<span data-sort="${k}" class="${s && s.key === k ? 'on' : ''}" title="ordenar por ${l}">${l}${s && s.key === k ? (s.dir > 0 ? ' ↑' : ' ↓') : ''}</span>`;
  const orig = view.type !== 'songs' ? `<span data-sort="" class="${s ? '' : 'on'}" title="orden original de la lista">#</span>` : '<span>#</span>';
  return `<div class="thead">${orig}${h('title', 'título')}${h('album', 'álbum')}${h('duration', 'dur')}${h('plays', '▶')}${h('ext', 'fmt')}<span></span></div>`;
}
function bindHeader(head, list) {
  head.querySelectorAll('[data-sort]').forEach((el) => (el.onclick = () => {
    const k = el.dataset.sort;
    const first = k === 'added' || k === 'plays' ? -1 : 1;
    if (view.type === 'songs') {
      if (!k) return;
      const s = P.get('libSort');
      P.set('libSort', s.key === k ? { key: k, dir: -s.dir } : { key: k, dir: first });
    } else {
      // ascendente → descendente → orden original (como pide la gente en YouTube Music y Spotify)
      const s = viewSorts.get(vkey());
      if (!k) viewSorts.delete(vkey());
      else if (!s || s.key !== k) viewSorts.set(vkey(), { key: k, dir: first });
      else if (s.dir === first) viewSorts.set(vkey(), { key: k, dir: -first });
      else viewSorts.delete(vkey());
    }
    render();
  }));
  head.querySelectorAll('[data-h]').forEach((b) => (b.onclick = async () => {
    if (b.dataset.h === 'sharepl') return sharePlaylist(view.key);
    if (b.dataset.h === 'rank') return import('./rank.js').then((m) => m.openRank(view.key));
    if (b.dataset.h === 'giftpl') { const p = D.playlists.find((x) => x.id === view.key); if (p) return import('./gifts.js').then((m) => m.sendGift({ ids: p.tracks, title: p.name })); return; }
    if (b.dataset.h === 'recsnew') {
      // otra tanda de verdad: se cambia el azar y lo que se acaba de mostrar queda para después
      reshuffle(ids);
      $('#lbody').scrollTop = 0;
      if (view.type === 'disc') return loadDisc(true);
      if (view.type === 'mix') { loadMix(view.key); render(); return toast('otra mezcla ✓', { ms: 1200 }); }
      REC.local = recsLocal(60); for (const r of REC.local) WHY.set(r.id, r.why); render(); return toast('otra mezcla ✓', { ms: 1200 });
    }
    const a = b.dataset.h;
    if (a === 'editrule') return openRuleEditor(ruleById(view.key));
    if (a === 'delrule') {
      const id = view.key;
      if (await confirm2('Borrar playlist con reglas', 'Las canciones se conservan en tu biblioteca.', 'borrar', true)) {
        removeRule(id); renderNav(); go({ type: 'songs' });
      }
      return;
    }
    if (a === 'play') playList(ids, 0, { shuffle: false });
    if (a === 'shuffle') playList(ids, Math.floor(Math.random() * ids.length), { shuffle: true });
    if (a === 'radio') radio(ids[0]);
    if (a === 'editpl') { await editPlaylist(view.key); render(); return; }
    if (a === 'rename') { const n = await prompt2('Renombrar playlist', 'Nombre nuevo:', (D.playlists.find((p) => p.id === view.key) || {}).name); if (n) { await plOp({ id: view.key, rename: n }); render(); } }
    if (a === 'delpl') { const p = D.playlists.find((x) => x.id === view.key); if (await confirm2('Borrar playlist', `¿Borrar «${esc(p.name)}»? Las canciones no se borran.`, 'borrar', true)) { await plOp({ id: view.key, delete: true }); go({ type: 'songs' }); } }
    if (a === 'novideo') { $('#fKind').value = $('#fKind').value === 'audio' ? '' : 'audio'; render(); return; }
    if (a === 'ytmsync') { await loadYtmList(view.key, true); toast('lista sincronizada con YouTube Music ⟳', { ms: 1500 }); }
    if (a === 'offsave') saveOffline(ids.map(T));
    if (a === 'pcsync') { await pcSync(); render(); return; }
    if (a === 'pcbring') return bringFromPc();
    if (a === 'pcsend') return sendToPc();
    if (a === 'pcdl') return downloadFromPc(ids.map(T));
    if (a === 'offkeep') {
      const key = (view.type === 'ytm' ? 'ytm:' : 'pl:') + view.key;
      const name = view.type === 'ytm' ? ((ytm.playlists || []).find((p) => p.playlistId === view.key) || {}).title : (D.playlists.find((p) => p.id === view.key) || {}).name;
      toggleKeep(key, name); render(); return;
    }
    if (a === 'tidy') import('./tidy.js').then((m) => m.openTidy());
    if (a === 'ytmdl') {
      const online = ids.map(T).filter((t) => t && t.remote && t.available !== false);
      const pick = await chooseFormat(online.length); if (!pick) return;
      try { const r = await api.post('/api/downloads', { urls: online.map((t) => `https://music.youtube.com/watch?v=${t.ytId}`), ...pick }); toast(`${r.ids.length} descargas en cola ⇣`, { sub: 'cuando terminen, suenan desde tu PC' }); }
      catch (e) { toast(e.message, { kind: 'err' }); }
    }
    if (a === 'savepl') { const au = D.auto.find((x) => x.id === view.key); const n = await prompt2('Guardar como playlist', 'Nombre:', au.name.replace(/^\W+\s*/, '')); if (n) { await plOp({ create: { name: n, tracks: au.tracks } }); toast('playlist guardada'); } }
  }));
}

// ---------- tabla virtualizada ----------
function renderTable(body) {
  if (!ids.length) {
    if (view.type === 'rule') { body.innerHTML = '<div class="empty">Ninguna canción coincide con las reglas y los filtros actuales.</div>'; return; }
    if (view.type === 'saved' && !$('#q').value.trim()) { body.innerHTML = emptyState('Todavía no hay canciones guardadas', 'Lo que escuchás online se guarda solo para que suene sin internet. También podés tocar ✈ guardar sin internet en una playlist.', [{ label: 'buscar música', attr: 'data-goto="gsearch"' }]); return; }
    if (view.type === 'ytm') { const l = ytm.lists.get(view.key); body.innerHTML = `<div class="empty">${!l || ytm.loading.has(view.key) ? 'trayendo tu lista de YouTube Music…' : l.error ? esc(l.error) : 'esta lista está vacía'}</div>`; return; }
    // playlist vacía (con o sin búsqueda): se dice eso, no "nada coincide"
    const plEmpty = view.type === 'pl' && !((D.playlists.find((x) => x.id === view.key) || {}).tracks || []).length;
    if (plEmpty) {
      const recog = (D.playlists.find((x) => x.id === view.key) || {}).name === '¿Qué suena?';
      body.innerHTML = recog ? emptyState('Todavía no reconociste canciones acá', 'Tocá ❀ ¿Qué suena? (arriba, o la tecla W) mientras suena algo: cada canción que reconozcas aparece en esta playlist. Las que reconociste en tu celular llegan solas.', [])
        : emptyState('Esta playlist está vacía', 'Agregá canciones desde su menú (⋮ → agregar a playlist) o arrastrándolas.', [{ label: 'buscar música', attr: 'data-goto="gsearch"' }]);
      return;
    }
    body.innerHTML = D.tracks.length ? `<div class="empty">nada coincide con la búsqueda</div>`
      : D.scan && D.scan.scanning ? `<div class="empty">escaneando tu música…</div>`
      : ['recs', 'mix', 'disc', 'pl'].includes(view.type) ? emptyState(view.type === 'pl' ? 'Esta playlist está vacía' : 'Todavía no hay nada para recomendarte', view.type === 'pl' ? 'Agregá canciones desde su menú (⋮ → agregar a playlist) o arrastrándolas.' : 'Escuchá algunas canciones y tocá ♥: Petalwave aprende tus gustos.', [{ label: 'buscar música', attr: 'data-goto="gsearch"' }])
      : emptyState('Tu biblioteca está vacía', 'Pegá un link de YouTube para descargar, agregá una carpeta con música o buscá algo para escuchar online.', [{ label: 'descargar música', attr: 'data-goto="dl"' }, { label: 'agregar carpeta', attr: 'data-goto="addfolder"' }, { label: 'buscar online', attr: 'data-goto="gsearch"' }]);
    return;
  }
  const rh = ROW_H();
  body.innerHTML = `<div class="vl-in" style="height:${ids.length * rh}px"></div>`;
  const inner = body.firstChild;
  let last = '';
  const paint = () => {
    const top = body.scrollTop, h = body.clientHeight;
    const a = Math.max(0, Math.floor(top / rh) - 8), b = Math.min(ids.length, Math.ceil((top + h) / rh) + 8);
    const key = a + ':' + b + ':' + (current() || {}).id;
    if (key === last) return updateSel();
    last = key;
    const cur = (current() || {}).id;
    let html = '';
    for (let i = a; i < b; i++) {
      const t = T(ids[i]); if (!t) continue;
      const recommended = ['recs', 'disc', 'mix'].includes(view.type);
      html += `<div class="row ${t.id === cur ? 'cur' : ''} ${sel.has(t.id) ? 'sel' : ''} ${t.available === false ? 'na' : ''}" style="top:${i * rh}px" data-i="${i}"${t.remote && t.ytId ? ` data-warm="${esc(t.ytId)}"` : ''} draggable="true">
        <span class="ix"><span class="num">${t.id === cur ? '♪' : view.type === 'album' && t.trackNo ? t.trackNo : i + 1}</span><span class="pi" data-play>${icon('play')}</span></span>
        <span class="tc"><img loading="lazy" src="${coverUrl(t.id, 't')}" onerror="this.classList.add('x')"><span class="tt"><div class="t"><span class="rtxt">${isLiked(t.id) ? '<b class="lk" title="en Me gusta">♥</b>' : ''}${esc(t.title)}</span>${recommended ? `<button class="rec-nope" data-nope aria-label="no recomendar ${esc(t.title)}" title="no me interesa">${icon('x')}</button>` : ''}</div><div class="a">${esc(t.artist || '—')}${recommended && WHY.get(t.id) ? `<span class="why"> · ${esc(WHY.get(t.id))}</span>` : ''}</div></span></span>
        <span class="c2">${esc(t.album || '')}</span>
        <span class="num2">${fmtTime(t.duration)}</span>
        <span class="num2">${D.plays[t.id] || ''}</span>
        <span>${t.remote ? '<span class="tg cloud" title="suena online desde YouTube Music, sin descargar">☁ web</span>' : `<span class="tg">${esc(t.ext)}</span>`}</span>
        <button class="more" data-more title="más opciones">${icon('more')}</button>
      </div>`;
    }
    inner.innerHTML = html;
  };
  body.onscroll = () => requestAnimationFrame(paint);
  body._paint = () => { last = ''; paint(); };
  paint();
}
export function repaint() { const b = $('#lbody'); if (b._paint) b._paint(); }
// la selección cambia solo clases (redibujar entre los dos clics de un doble clic rompería el doble clic)
function updateSel() { $$('#lbody .row').forEach((r) => r.classList.toggle('sel', sel.has(ids[+r.dataset.i]))); }

// interacción con las filas (delegada: sirve para cualquier cantidad de filas)
function rowIndex(el) { const r = el.closest('.row'); return r ? +r.dataset.i : -1; }
function onRowClick(e) {
  const i = rowIndex(e.target); if (i < 0) return;
  const id = ids[i];
  if (e.target.closest('[data-nope]')) return notInterested([id]);
  if (e.target.closest('[data-play]')) return playList(ids, i, { shuffle: PS.shuffle });
  if (e.target.closest('[data-more]')) { if (!sel.has(id)) { sel = new Set([id]); anchor = i; } repaint(); return trackMenu(e.clientX, e.clientY); }
  if (e.ctrlKey || e.metaKey) { sel.has(id) ? sel.delete(id) : sel.add(id); anchor = i; }
  else if (e.shiftKey && anchor >= 0) { sel = new Set(ids.slice(Math.min(anchor, i), Math.max(anchor, i) + 1)); }
  else { sel = new Set([id]); anchor = i; }
  updateSel();
}
function onRowDbl(e) { const i = rowIndex(e.target); if (i >= 0 && !e.target.closest('[data-more],[data-nope]')) playList(ids, i, { shuffle: PS.shuffle }); }
function onRowCtx(e) {
  const i = rowIndex(e.target); if (i < 0) return;
  e.preventDefault();
  if (!sel.has(ids[i])) { sel = new Set([ids[i]]); anchor = i; repaint(); }
  trackMenu(e.clientX, e.clientY);
}

// ---------- menú contextual de canciones ----------
export function trackMenu(x, y, idsArg) {
  const chosen = idsArg || ids.filter((id) => sel.has(id));
  if (!chosen.length) return;
  const one = chosen.length === 1 ? T(chosen[0]) : null;
  const plIn = view.type === 'pl' ? view.key : null;
  if (chosen.some((id) => T(id) && T(id).cast)) return castMenu(x, y, chosen.filter((id) => T(id) && T(id).cast));   // radios y podcasts
  const remote = chosen.map(T).filter((t) => t && t.remote);
  if (remote.length) {   // canciones online de YouTube Music
    const yt = (one && one.ytId) || null;
    return ctxMenu(x, y, [
      { header: one ? one.title.slice(0, 40) : `${chosen.length} canciones` },
      { label: 'reproducir (online)', icon: 'play', fn: () => (chosen.length > 1 ? playList(chosen, 0) : playList(ids, ids.indexOf(chosen[0]))) },
      { label: 'reproducir después', icon: 'next', fn: () => playNext(chosen) },
      { label: 'agregar a la cola', icon: 'queue', fn: () => addQueue(chosen) },
      { label: chosen.every(isLiked) ? 'quitar de Me gusta' : 'me gusta', icon: 'heart', fn: async () => { const on = !chosen.every(isLiked); for (const id of chosen) await toggleLike(id, on); render(); } },
      yt && { label: 'radio de YouTube Music', icon: 'radio', fn: () => openRadio(yt, one.title) },
      { sep: true },
      { label: 'agregar a playlist', icon: 'plus', sub: () => [
        { label: 'nueva playlist…', icon: 'plus', fn: () => newPlaylist(chosen) },
        D.playlists.length && { sep: true },
        ...D.playlists.map((p) => ({ label: p.name, raw: true, icon: p.id === 'liked' ? 'heart' : 'lyr', fn: () => addToPl(p.id, chosen) })),
      ] },
      plIn && { label: 'quitar de esta playlist', icon: 'x', fn: async () => { await plOp({ id: plIn, remove: chosen }); render(); } },
      (view.type === 'recs' || view.type === 'disc' || view.type === 'mix') && { label: 'no me interesa', icon: 'x', fn: () => notInterested(chosen) },
      { label: remote.every(savedOffline) ? '✓ guardada sin internet' : 'guardar para escuchar sin internet', icon: 'dl', fn: () => (remote.every(savedOffline) ? removeOffline({ ids: remote.map((t) => t.ytId) }).then(() => toast('ya no está guardada sin internet')) : saveOffline(remote)) },
      { label: remote.length > 1 ? `descargar ${remote.length} a mi PC` : 'descargar a mi PC', icon: 'dl', fn: async () => {
        const pick = await chooseFormat(remote.length, remote.length === 1 ? remote[0].title : ''); if (!pick) return;
        try { const r = await api.post('/api/downloads', { urls: remote.map((t) => `https://music.youtube.com/watch?v=${t.ytId}`), ...pick }); toast(`${r.ids.length} en cola ⇣`, { sub: pick.format === 'mp4' ? 'en video (MP4)' : 'en audio (MP3)' }); }
        catch (e) { toast(e.message, { kind: 'err' }); }
      } },
      yt && { label: 'copiar link', icon: 'plus', fn: () => navigator.clipboard.writeText(`https://music.youtube.com/watch?v=${yt}`).then(() => toast('link copiado')) },
    ]);
  }
  ctxMenu(x, y, [
    { header: one ? one.title.slice(0, 40) : `${chosen.length} canciones` },
    { label: 'reproducir', icon: 'play', key: 'enter', fn: () => (chosen.length > 1 ? playList(chosen, 0) : playList(ids, ids.indexOf(chosen[0]))) },
    { label: 'reproducir después', icon: 'next', fn: () => playNext(chosen) },
    { label: 'agregar a la cola', icon: 'queue', fn: () => addQueue(chosen) },
    { label: chosen.every(isLiked) ? 'quitar de Me gusta' : 'me gusta', icon: 'heart', fn: async () => { const on = !chosen.every(isLiked); for (const id of chosen) await toggleLike(id, on); render(); } },
    one && { label: 'radio (similares de tu biblioteca)', icon: 'radio', fn: () => radio(one.id) },
    one && one.ytId && { label: 'radio de YouTube Music', icon: 'radio', fn: () => openRadio(one.ytId, one.title) },
    { sep: true },
    { label: 'agregar a playlist', icon: 'plus', sub: () => [
      { label: 'nueva playlist…', icon: 'plus', fn: () => newPlaylist(chosen) },
      D.playlists.length && { sep: true },
      ...D.playlists.map((p) => ({ label: p.name, raw: true, icon: 'lyr', fn: () => addToPl(p.id, chosen) })),
    ] },
    plIn && { label: 'quitar de esta playlist', icon: 'x', fn: async () => { await plOp({ id: plIn, remove: chosen }); render(); } },
    (view.type === 'recs' || view.type === 'disc' || view.type === 'mix') && { label: 'no me interesa', icon: 'x', fn: () => notInterested(chosen) },
    { sep: true },
    { label: chosen.length > 1 ? 'regalar estas canciones…' : 'regalar o dedicar…', icon: 'gift', fn: () => import('./gifts.js').then((m) => m.sendGift({ ids: chosen })) },
    { label: 'guardar en una cápsula del tiempo…', icon: 'alarm', fn: () => import('./gifts.js').then((m) => m.sendGift({ ids: chosen, kind: 'capsule' })) },
    one && { label: 'un recuerdo en esta canción…', icon: 'hist', fn: () => import('./memories.js').then((m) => m.editMemo(one)) },
    P.get('couple') && { label: 'sumar a Nosotros (pareja)', icon: 'heart', fn: () => import('./gifts.js').then((m) => m.addToUs(chosen)) },
    { sep: true },
    one && { label: 'ir al artista', icon: 'radio', fn: () => go({ type: 'artist', key: one._a }) },
    one && one.album && { label: 'ir al álbum', icon: 'folder', fn: () => go({ type: 'album', key: { album: one.album, artist: one.albumArtist || one.artist } }) },
    one && { label: 'editar etiquetas…', icon: 'cfg', fn: () => editMeta(one) },
    one && !one.video && !window.PetalwaveNative && { label: 'cambiar portada…', icon: 'cfg', fn: () => import('./tidy.js').then((m) => m.changeCover(one)) },
    one && { label: 'mostrar en la carpeta', icon: 'folder', fn: () => api.post(`/api/track/${one.id}/reveal`) },
    { sep: true },
    { label: chosen.length > 1 ? `enviar ${chosen.length} a la papelera` : 'enviar a la papelera', icon: 'x', danger: true, fn: () => trash(chosen) },
  ]);
}
function notInterested(chosen) {
  for (const id of chosen) nope(T(id));
  const out = new Set(chosen);
  if (REC.local) REC.local = REC.local.filter((r) => !out.has(r.id));
  if (REC.mix) REC.mix = REC.mix.filter((r) => !out.has(r.id));
  if (REC.disc) REC.disc = { ...REC.disc, items: REC.disc.items.filter((it) => !out.has('yt_' + it.videoId)) };
  sel.clear();
  toast(chosen.length > 1 ? 'no te las vuelvo a recomendar' : 'no te la vuelvo a recomendar', { sub: 'y le doy menos peso a ese estilo', ms: 1800 });
  render();
}
async function addToPl(pid, chosen) {
  const p = D.playlists.find((x) => x.id === pid);
  const before = p ? p.tracks.length : 0;
  await plOp({ id: pid, add: chosen });
  if (pid !== 'liked') for (const id of chosen) signal('pl', T(id));
  const after = (D.playlists.find((x) => x.id === pid) || {}).tracks.length;
  toast(after > before ? `agregada${after - before > 1 ? 's ' + (after - before) : ''} a «${p.name}»` : 'ya estaba en la playlist', { ms: 1600 });
  if (view.type === 'pl' && view.key === pid) render();
}
async function openRuleEditor(rule) {
  const saved = await editRule(rule);
  if (saved) { renderNav(); go({ type: 'rule', key: saved.id }); }
}

export async function newPlaylist(chosen = []) {
  const name = await prompt2('Nueva playlist', 'Nombre:', '');
  if (!name) return;
  const p = await plOp({ create: { name, tracks: chosen } });
  toast(`playlist «${p.name}» creada` + (chosen.length ? ` con ${chosen.length}` : ''));
  go({ type: 'pl', key: p.id });
}
async function trash(chosen) {
  const list = chosen.map(T).filter(Boolean);
  const ok = await confirm2('Enviar a la papelera', `${list.length === 1 ? `«${esc(list[0].title)}»` : list.length + ' canciones'} va${list.length > 1 ? 'n' : ''} a la <b>papelera de reciclaje</b>${window.pwHost && window.pwHost.electron ? '' : ' de Windows'}. Se puede recuperar desde ahí.`, 'enviar a la papelera', true);
  if (!ok) return;
  let n = 0;
  for (const t of list) {
    if (current() && current().id === t.id) { toast('no se puede borrar la canción que está sonando', { kind: 'warn' }); continue; }
    try { await api.post(`/api/track/${t.id}/trash`); n++; } catch (e) { toast(e.message, { kind: 'err' }); }
  }
  if (n) toast(`${n} a la papelera`);
}
async function editMeta(t) {
  const f = (k, l, v, type = 'text') => `<label>${l}</label><input type="${type}" data-k="${k}" value="${esc(v == null ? '' : v)}">`;
  const r = await modal({
    title: 'Editar etiquetas',
    html: `<div class="m" style="margin-bottom:10px;word-break:break-all">${esc(t.path)}</div><div class="fl">
      ${f('title', 'título', t.title)}${f('artist', 'artista', t.artist)}${f('album', 'álbum', t.album)}${f('albumArtist', 'artista del álbum', t.albumArtist)}
      ${f('genre', 'género', t.genre)}${f('year', 'año', t.year, 'number')}${f('trackNo', 'n° de pista', t.trackNo, 'number')}</div>
      <div class="m" style="margin-top:10px">se escriben en el archivo con ffmpeg, sin recodificar el audio.</div>`,
    actions: [{ label: 'cancelar', value: null }, { label: 'guardar', primary: true, fn: (box) => { const o = {}; box.querySelectorAll('[data-k]').forEach((i) => (o[i.dataset.k] = i.value)); return o; } }],
  });
  if (!r) return;
  try {
    if (current() && current().id === t.id) toast('guardando… (la canción sigue sonando)', { ms: 1500 });
    await api.post(`/api/track/${t.id}/meta`, r);
    await loadLibrary();
    toast('etiquetas guardadas ✓');
  } catch (e) { toast(e.message, { kind: 'err', ms: 5000 }); }
}

// ---------- vistas de grupos (artistas, álbumes, géneros, años) ----------
function renderGroups(head, body) {
  ids = [];
  $('#qCount').textContent = '';
  const groups = new Map();
  for (const t of filtered(D.tracks)) {
    let k, label, sub;
    if (view.type === 'artists') { k = t._a; }
    else if (view.type === 'albums') { if (!t.album) continue; k = t.album + '\u0000' + (t.albumArtist || t.artist); }
    else if (view.type === 'genres') k = t.genre || '—';
    else k = String(t.year || '—');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const title = { artists: 'artistas', albums: 'álbumes', genres: 'géneros', years: 'años' }[view.type];
  head.innerHTML = `<div class="ttlbar"><div><h2>${title}</h2><div class="sub">${groups.size} ${title}</div></div></div>`;
  if (!groups.size) { body.innerHTML = `<div class="empty">${view.type === 'albums' ? 'tus archivos no tienen etiqueta de álbum. podés agregarla con clic derecho → editar etiquetas.' : 'nada por acá todavía'}</div>`; return; }
  if (view.type === 'genres' || view.type === 'years') {
    const keys = [...groups.keys()].sort((a, b) => (view.type === 'years' ? b.localeCompare(a) : groups.get(b).length - groups.get(a).length));
    body.innerHTML = `<div class="tlist">${keys.map((k) => `<button data-g="${esc(k)}">${esc(k)}<span>${groups.get(k).length} canciones</span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => go({ type: view.type === 'genres' ? 'genre' : 'year', key: b.dataset.g })));
    return;
  }
  const keys = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  body.innerHTML = `<div class="grid">${keys.map((k, i) => {
    const l = groups.get(k);
    const c = (l.find((t) => t.hasCover || t.video) || l[0]).id;
    const [name, artist] = k.split('\u0000');
    return `<div class="card ${view.type === 'artists' ? 'round' : ''}" data-k="${i}"><div class="cimg">♪<img loading="lazy" src="${coverUrl(c, 'm')}" onerror="this.classList.add('x')"><button class="cplay" data-cp="${i}">${icon('play')}</button></div>
      <div class="cn">${esc(name)}</div><div class="cs">${view.type === 'albums' ? esc(artist) + ' · ' : ''}${l.length} canciones</div></div>`;
  }).join('')}</div>`;
  const keyFor = (i) => { const k = keys[i]; if (view.type === 'artists') return { type: 'artist', key: k }; const [album, artist] = k.split('\u0000'); return { type: 'album', key: { album, artist } }; };
  body.querySelectorAll('[data-k]').forEach((c) => (c.onclick = (e) => {
    const i = +c.dataset.k;
    if (e.target.closest('[data-cp]')) { const prevView = view; view = keyFor(i); const l = viewTracks().map((t) => t.id); view = prevView; return playList(l, 0); }
    go(keyFor(i));
  }));
}

// ---------- duplicados ----------
async function renderDupes(head, body) {
  ids = [];
  head.innerHTML = `<div class="ttlbar"><div><h2>duplicados</h2><div class="sub">la misma canción en más de un archivo (aunque tenga otro nombre o formato) · ★ = la copia que conviene dejar</div><div class="acts" id="dActs"></div></div></div>`;
  body.innerHTML = '<div class="empty">buscando…</div>';
  let server = [];
  try { server = (await api.get('/api/library/duplicates')).groups; } catch {}
  dupes = findDupes(server);
  const twins = onlineTwins();
  $('#cDupes').textContent = dupes.length || '';
  const extra = dupes.reduce((a, g) => a + g.length - 1, 0);
  $('#dActs').innerHTML = (dupes.length ? `<button class="go" data-dall>★ dejar solo la mejor de cada una (${extra} a la papelera)</button>` : '') +
    (twins.n ? `<button class="cb" data-dtw title="en tus playlists, las canciones online que ya tenés como archivo pasan a usar el archivo">☁→♪ usar tus archivos en ${twins.n} de tus playlists</button>` : '');
  if (!dupes.length) { body.innerHTML = `<div class="empty">no hay canciones repetidas ✓${twins.n ? '<br><span class="m">pero hay canciones online en tus playlists que ya tenés como archivo (botón de arriba)</span>' : ''}</div>`; bindDupes(head, body, twins); return; }
  body.innerHTML = dupes.map((g) => {
    const ts = g.map(T).filter(Boolean), best = bestOf(ts);
    return `<div class="dgroup"><div class="dh">${esc(trackLabel(best))} · ${ts.length} copias</div>${ts.map((t) => `
      <div class="drow ${t === best ? 'best' : ''}"><div style="min-width:0"><div>${t === best ? '★ ' : ''}${esc(t.name)}</div><div class="p">${t === best ? '<b class="ok">conviene dejar esta: ' + esc(whyBest(t, ts)) + '</b> · ' : ''}${esc(t.folder)}</div></div>
      <span class="m">${t.ext} · ${t.bitrate || '?'}k · ${fmtSize(t.size)} · ${fmtTime(t.duration)}${D.plays[t.id] ? ' · ▶ ' + D.plays[t.id] : ''}</span>
      <button class="cb sm" data-dplay="${t.id}">${icon('play')}</button>
      <button class="cb sm danger" data-dtrash="${t.id}">papelera</button></div>`).join('')}</div>`;
  }).join('');
  bindDupes(head, body, twins);
}
function bindDupes(head, body, twins) {
  body.querySelectorAll('[data-dplay]').forEach((b) => (b.onclick = () => playList([b.dataset.dplay], 0)));
  body.querySelectorAll('[data-dtrash]').forEach((b) => (b.onclick = async () => { const id = b.dataset.dtrash; const g = dupes.find((x) => x.includes(id)); await keepOnly(g ? bestOf(g.filter((x) => x !== id).map(T).filter(Boolean)) : null, [id]); render(); }));
  const all = head.querySelector('[data-dall]');
  if (all) all.onclick = async () => {
    const plan = dupes.map((g) => { const ts = g.map(T).filter(Boolean), best = bestOf(ts); return { best, out: ts.filter((t) => t !== best).map((t) => t.id) }; });
    const n = plan.reduce((a, p) => a + p.out.length, 0);
    const ok = await confirm2('Dejar solo la mejor copia', `De cada canción repetida queda la marcada con ★ (mejor calidad, con portada, la que más escuchaste). Las otras <b>${n}</b> van a la <b>papelera de reciclaje</b>${window.PetalwaveNative ? '' : ' de Windows'} y se pueden recuperar desde ahí.<br><br>En tus playlists, las copias que se van se cambian por la que queda.`, `enviar ${n} a la papelera`, true);
    if (!ok) return;
    let moved = 0;
    for (const p of plan) moved += await keepOnly(p.best, p.out, true);
    toast(`listo: ${moved} copias a la papelera ✓`, { sub: 'tus playlists usan la copia que quedó', ms: 3000 });
    await loadLibrary(); render();
  };
  const tw = head.querySelector('[data-dtw]');
  if (tw) tw.onclick = async () => {
    for (const [pid, set] of twins.changes) await plOp({ id: pid, set });
    toast(`listo: ${twins.count} canciones online cambiadas por tus archivos ✓`, { sub: 'suenan sin internet y con la calidad de tu archivo', ms: 3000 });
    render();
  };
}
// mandar copias a la papelera; en las playlists, donde estaban, pasa a estar la que queda
async function keepOnly(keep, out, quiet = false) {
  if (!quiet) {
    const list = out.map(T).filter(Boolean);
    const ok = await confirm2('Enviar a la papelera', `${list.length === 1 ? `«${esc(list[0].name || list[0].title)}»` : list.length + ' canciones'} va${list.length > 1 ? 'n' : ''} a la <b>papelera de reciclaje</b>. Se puede recuperar desde ahí.${keep ? '<br>En tus playlists se cambia por la copia que queda.' : ''}`, 'enviar a la papelera', true);
    if (!ok) return 0;
  }
  const gone = new Set(out);
  if (keep) for (const p of D.playlists) {
    if (!p.tracks.some((id) => gone.has(id))) continue;
    const set = []; for (const id of p.tracks) { const v = gone.has(id) ? keep.id : id; if (!set.includes(v)) set.push(v); }
    try { await plOp({ id: p.id, set }); } catch {}
  }
  let n = 0;
  for (const id of out) {
    if (current() && current().id === id) { toast('no se puede borrar la canción que está sonando', { kind: 'warn' }); continue; }
    try { await api.post(`/api/track/${id}/trash`); n++; } catch (e) { toast(e.message, { kind: 'err' }); }
  }
  if (!quiet && n) toast(`${n} a la papelera`);
  return n;
}

// ---------- arrastrar canciones: a playlists, a la cola, o reordenar una playlist ----------
let dragIds = null, dragFrom = -1;
function onDragStart(e) {
  const i = rowIndex(e.target); if (i < 0) return;
  if (!sel.has(ids[i])) { sel = new Set([ids[i]]); anchor = i; repaint(); }
  dragIds = ids.filter((id) => sel.has(id));
  dragFrom = i;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/x-pw-tracks', JSON.stringify(dragIds));
  const g = document.createElement('div'); g.className = 'toast'; g.style.position = 'fixed'; g.style.top = '-100px'; g.textContent = dragIds.length > 1 ? `${dragIds.length} canciones` : T(dragIds[0]).title;
  document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0);
}
export const getDragIds = () => dragIds;
function bindDrag() {
  const body = $('#lbody');
  body.addEventListener('dragstart', onDragStart);
  body.addEventListener('dragend', () => { dragIds = null; $$('.row.dragover').forEach((r) => r.classList.remove('dragover')); });
  body.addEventListener('dragover', (e) => {
    if (!dragIds || view.type !== 'pl') return;
    const r = e.target.closest('.row'); if (!r) return;
    e.preventDefault(); $$('.row.dragover').forEach((x) => x.classList.remove('dragover')); r.classList.add('dragover');
  });
  body.addEventListener('drop', async (e) => {
    if (!dragIds || view.type !== 'pl') return;
    e.preventDefault();
    const to = rowIndex(e.target); if (to < 0) return;
    const p = D.playlists.find((x) => x.id === view.key);
    const moving = new Set(dragIds);
    const rest = p.tracks.filter((id) => !moving.has(id));
    const targetId = ids[to];
    let at = rest.indexOf(targetId); if (at < 0) at = rest.length;
    rest.splice(at, 0, ...dragIds);
    await plOp({ id: p.id, set: rest });
    render();
  });
  // soltar sobre una playlist de la barra lateral
  const nav = $('#lnav');
  nav.addEventListener('dragover', (e) => { const b = e.target.closest('[data-pl]'); if (b && dragIds) { e.preventDefault(); $$('#lnav .drop').forEach((x) => x.classList.remove('drop')); b.classList.add('drop'); } });
  nav.addEventListener('dragleave', (e) => { const b = e.target.closest('[data-pl]'); if (b) b.classList.remove('drop'); });
  nav.addEventListener('drop', (e) => { const b = e.target.closest('[data-pl]'); if (b && dragIds) { e.preventDefault(); b.classList.remove('drop'); addToPl(b.dataset.pl, dragIds); } });
}

// ---------- inicio ----------
// columnas según el ancho real de la lista: si es angosta (panel ancho, ventana chica) se ocultan álbum, ▶ y formato
const COLS_NARROW = '36px minmax(0,1fr) 52px 32px';
function fitCols() {
  const m = $('.lmain'); if (!m) return;
  const nar = m.clientWidth > 0 && m.clientWidth < 620;
  m.classList.toggle('nar', nar);
  m.style.setProperty('--cols', nar ? COLS_NARROW : COLS);
}
export function initLibrary() {
  fitCols();
  if (window.ResizeObserver && $('.lmain')) new ResizeObserver(fitCols).observe($('.lmain'));
  const body = $('#lbody');
  body.addEventListener('click', onRowClick);
  body.addEventListener('dblclick', onRowDbl);
  body.addEventListener('contextmenu', onRowCtx);
  // celular: deslizar una canción a la derecha la pone en la cola, a la izquierda le da ♥
  let sw = null;
  body.addEventListener('touchstart', (e) => { const r = e.target.closest('.row'); if (!r || e.touches.length !== 1) return; sw = { r, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false }; }, { passive: true });
  body.addEventListener('touchmove', (e) => {
    if (!sw) return;
    const dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
    if (!sw.on && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }   // es scroll
    if (!sw.on && Math.abs(dx) > 14) sw.on = true;
    if (!sw.on) return;
    sw.dx = Math.max(-120, Math.min(120, dx));
    sw.r.style.transform = `translateX(${sw.dx}px)`;
    sw.r.classList.toggle('sw-q', sw.dx > 70); sw.r.classList.toggle('sw-l', sw.dx < -70);
  }, { passive: true });
  body.addEventListener('touchend', () => {
    if (!sw) return;
    const { r, dx, on } = sw; sw = null;
    r.style.transform = ''; r.classList.remove('sw-q', 'sw-l');
    if (!on) return;
    const t = T(ids[+r.dataset.i]); if (!t) return;
    if (dx > 70) { addQueue([t.id]); toast('a la cola ⇥', { sub: t.title, ms: 1400 }); }
    else if (dx < -70) toggleLike(t.id);
  });
  bindDrag();
  $('#lnav').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'bNewPl') return newPlaylist();
    if (b.id === 'bRulePl') return openRuleEditor();
    if (b.id === 'bTikTok') return openTikTok();
    if (b.id === 'bRecognized') return recognizedHistory();
    if (b.dataset.rule) return go({ type: 'rule', key: b.dataset.rule });
    if (b.id === 'bImpPl') return importDialog((p) => go({ type: 'pl', key: p.id }));
    if (b.dataset.view) go({ type: b.dataset.view });
    if (b.dataset.pl) go({ type: 'pl', key: b.dataset.pl });
    if (b.dataset.auto) go({ type: 'auto', key: b.dataset.auto });
    if (b.dataset.mix) go({ type: 'mix', key: b.dataset.mix });
    if (b.dataset.ytm) go({ type: 'ytm', key: b.dataset.ytm });
    if (b.id === 'bYtmRefresh') {
      if (!ytm.status || !ytm.status.auth) return toast('iniciá sesión en YouTube Music (workspace 3)', { kind: 'warn' });
      loadYtmPlaylists(); if (view.type === 'ytm') loadYtmList(view.key, true);
      toast('sincronizando con tu cuenta ⟳', { ms: 1400 });
    }
  });
  $('#lnav').addEventListener('click', (e) => { if (e.target.closest('[data-goytm]')) bus.emit('ws', 'sync'); });
  // secciones colapsables (se recuerda cuáles cerraste)
  const closed = new Set(P.get('navClosed') || []);
  $$('#lnav .lgrp').forEach((g) => g.classList.toggle('closed', closed.has(g.dataset.grp)));
  $('#lnav').addEventListener('click', (e) => {
    const h = e.target.closest('[data-toggle]'); if (!h || e.target.closest('button')) return;
    const g = h.closest('.lgrp'); g.classList.toggle('closed');
    g.classList.contains('closed') ? closed.add(g.dataset.grp) : closed.delete(g.dataset.grp);
    P.set('navClosed', [...closed]);
  });
  // buscador de playlists (YouTube Music + locales + mixes)
  $('#navFlt').addEventListener('input', applyNavFilter);
  $('#navFlt').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; applyNavFilter(); e.target.blur(); } });
  bus.on('ytm:status', (st) => { ytm.status = st; if (st && st.auth) loadYtmPlaylists(); renderNav(); });
  bus.on('ytm:nav', renderNav);
  bus.on('ytm:list', (key) => { renderNav(); if (view.type === 'ytm' && view.key === key) render(); });
  $('#lnav').addEventListener('contextmenu', (e) => {
    const b = e.target.closest('[data-pl],[data-auto]'); if (!b) return;
    e.preventDefault();
    const list = b.dataset.pl ? (D.playlists.find((p) => p.id === b.dataset.pl) || {}).tracks : (D.auto.find((a) => a.id === b.dataset.auto) || {}).tracks;
    ctxMenu(e.clientX, e.clientY, [
      { label: 'reproducir', icon: 'play', fn: () => playList(list || [], 0, { shuffle: false }) },
      { label: 'aleatorio', icon: 'shuf', fn: () => playList(list || [], 0, { shuffle: true }) },
      { label: 'agregar a la cola', icon: 'queue', fn: () => addQueue(list || []) },
      b.dataset.pl && { sep: true },
      b.dataset.pl && { label: 'borrar playlist', icon: 'x', danger: true, fn: async () => { if (await confirm2('Borrar playlist', '¿Seguro? Las canciones no se borran.', 'borrar', true)) { await plOp({ id: b.dataset.pl, delete: true }); if (view.key === b.dataset.pl) go({ type: 'songs' }); } } },
    ]);
  });
  const rerender = debounce(render, 60);
  $('#q').addEventListener('input', rerender);
  $('#fExt').onchange = render; $('#fKind').onchange = render;
  $('#bRescan').onclick = () => { api.post('/api/library/rescan'); toast('reescaneando carpetas…', { ms: 1500 }); };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && document.activeElement === document.body && sel.size && $('#modal').hidden && !$('[data-ws="music"]').hidden) {
      const first = ids.findIndex((id) => sel.has(id)); if (first >= 0) playList(ids, first);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !$('[data-ws="music"]').hidden) {
      e.preventDefault(); sel = new Set(ids); repaint();
    }
  });
  bus.on('lib:loaded', () => {
    const exts = [...new Set(D.tracks.map((t) => t.ext))].sort();
    const cur = $('#fExt').value;
    $('#fExt').innerHTML = '<option value="">todos los formatos</option>' + exts.map((x) => `<option value="${x}">${x}</option>`).join('');
    $('#fExt').value = exts.includes(cur) ? cur : '';
    renderNav(); render();
  });
  bus.on('pl:loaded', () => { renderNav(); render(); });
// sección Guardadas: el contador y la lista siguen lo que se guarda o se borra
bus.on('offline:list', debounce(() => { renderNav(); if (view.type === 'saved') render(); }, 250));
  bus.on('link:lib', () => { renderNav(); if (view.type === 'pc') render(); });
  bus.on('link:status', () => { if (view.type === 'pc') render(); });
  bus.on('auto:loaded', renderNav);
  bus.on('taste', () => { if (view.type === 'rule') render(); });
  bus.on('np', repaint);
  view = { type: P.get('libView') || 'songs' };
  $$('#lnav [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view.type));
}
