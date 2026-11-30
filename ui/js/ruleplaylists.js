import { P, esc, modal, norm, toast } from './core.js';
import { D, T } from './data.js';
import { tasteEvents } from './taste.js';

export const rules = () => P.get('rulePlaylists') || [];
export const ruleById = (id) => rules().find((r) => r.id === id);
export function removeRule(id) {
  P.set('rulePlaylists', rules().filter((r) => r.id !== id));
}

export function ruleTracks(rule) {
  if (!rule) return [];
  const liked = D.playlists.find((p) => p.id === 'liked');
  const tracks = rule.liked ? (liked?.tracks || []).map(T).filter(Boolean) : D.tracks;
  const recent = new Set();
  if (rule.days) {
    const cutoff = Date.now() - rule.days * 86400000;
    for (const e of tasteEvents()) {
      if (e.k !== 'play' || e.t < cutoff) continue;
      recent.add(e.id);
      if (e.yt) recent.add('yt_' + e.yt);
    }
  }
  const genre = norm(rule.genre), artist = norm(rule.artist);
  return tracks.filter((t) => !t.video && !t.isVideo && !t.cast &&
    (!artist || norm(t.artist).includes(artist)) && (!genre || norm(t.genre).includes(genre)) &&
    !recent.has(t.id) && !(t.ytId && recent.has('yt_' + t.ytId)));
}

export async function editRule(existing) {
  const r = existing || {};
  const result = await modal({
    title: existing ? 'Editar playlist con reglas' : 'Crear playlist con reglas',
    html: `<div class="rule-form">
      <label>Nombre<input type="text" name="name" maxlength="100" value="${esc(r.name || '')}" required></label>
      <label>Canciones<select name="source"><option value="library">Mi biblioteca</option><option value="liked" ${r.liked ? 'selected' : ''}>Mis favoritas ♥</option></select></label>
      <label>El artista contiene<input type="text" name="artist" value="${esc(r.artist || '')}" placeholder="cualquier artista"></label>
      <label>El género contiene<input type="text" name="genre" value="${esc(r.genre || '')}" placeholder="cualquier género"></label>
      <label>Excluir las escuchadas en los últimos días<input name="days" type="number" min="0" max="3650" step="1" value="${r.days || 0}"></label>
      <span class="m">Con 0 días se incluyen todas. Se aplican todas las reglas elegidas.</span></div>`,
    actions: [{ label: 'cancelar', value: null }, { label: 'guardar', primary: true, fn(box) {
      const field = (name) => box.querySelector(`[name="${name}"]`);
      const name = field('name').value.trim();
      if (!name) { toast('Escribí un nombre'); field('name').focus(); return false; }
      if (!field('days').reportValidity()) return false;
      return { id: r.id || crypto.randomUUID(), name, liked: field('source').value === 'liked',
        artist: field('artist').value.trim(), genre: field('genre').value.trim(), days: Number(field('days').value) };
    } }],
  });
  if (result) P.set('rulePlaylists', [...rules().filter((x) => x.id !== result.id), result]);
  return result;
}
