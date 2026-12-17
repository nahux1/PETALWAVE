// 🏆 logros: medallas por cómo escuchás (todo calculado con tu historial, en este equipo).
// Cuando ganás uno nuevo aparece un aviso; en Inicio → 🏆 logros ves los que tenés y cuánto falta para los otros.
import { esc, toast, modal, local, bus } from './core.js';
import { T } from './data.js';
import { tasteEvents, tasteReady } from './taste.js';
import { normArtist } from './blend.js';

const KEY = 'pw-ach', FLAGS = 'pw-ach-flags';
const pad = (n) => String(n).padStart(2, '0');
const dk = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// cosas que no salen del historial: las avisan otros módulos (mezcla, karaoke)
export function markAch(k, v = 1) {
  const f = local.get(FLAGS, {}) || {};
  if (typeof v === 'number' ? (f[k] || 0) >= v : f[k]) return;
  f[k] = v; local.set(FLAGS, f); setTimeout(checkAch, 500);
}
export function statsFrom(events, flags = {}, diaryDays = 0) {
  let plays = 0, likes = 0, night = 0, morning = 0;
  const artists = new Set(), days = new Set(), perSong = new Map(), albumDay = new Map();
  for (const e of events) {
    if (e.k === 'like') { likes++; continue; }
    if (e.k !== 'play') continue;
    plays++;
    const a = normArtist(e.a); if (a) artists.add(a);
    const d = dk(e.t); days.add(d);
    const h = new Date(e.t).getHours(); if (h >= 2 && h < 5) night++; if (h >= 6 && h < 8) morning++;
    const k = e.yt || e.id; if (k) perSong.set(k, (perSong.get(k) || 0) + 1);
    const t = e.id ? T(e.id) : e.yt ? T('yt_' + e.yt) : null;
    if (t && t.album) { const ak = d + '|' + normArtist(t.albumArtist || t.artist) + '|' + t.album.toLowerCase(); const s = albumDay.get(ak) || new Set(); s.add(k); albumDay.set(ak, s); }
  }
  // la racha más larga de días seguidos con música
  const sorted = [...days].sort(); let streak = 0, run = 0, prev = null;
  for (const d of sorted) {
    const t = new Date(d + 'T12:00').getTime();
    run = prev != null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
    streak = Math.max(streak, run); prev = t;
  }
  return { plays, likes, night, morning, artists: artists.size, streak, topSong: Math.max(0, ...perSong.values()), album: Math.max(0, ...[...albumDay.values()].map((s) => s.size)), diary: diaryDays, blend: flags.blend || 0, blendPct: flags.blendPct || 0, karaoke: flags.karaoke || 0 };
}
// [id, emoji, nombre, cómo se gana, valor, meta]
export const ACH = [
  ['first', '🌱', 'primeros pasos', 'escuchá 10 canciones', (s) => s.plays, 10],
  ['plays500', '🎧', 'melómano', 'escuchá 500 canciones', (s) => s.plays, 500],
  ['plays2k', '💿', 'dos mil', 'escuchá 2000 canciones', (s) => s.plays, 2000],
  ['art50', '🧭', 'explorador', 'escuchá a 50 artistas distintos', (s) => s.artists, 50],
  ['art200', '🌍', 'trotamundos', 'escuchá a 200 artistas distintos', (s) => s.artists, 200],
  ['streak7', '🔥', 'una semana seguida', 'escuchá música 7 días seguidos', (s) => s.streak, 7],
  ['streak30', '📆', 'un mes seguido', 'escuchá música 30 días seguidos', (s) => s.streak, 30],
  ['night', '🦉', 'noctámbulo', 'escuchá 20 canciones entre las 2 y las 5 de la mañana', (s) => s.night, 20],
  ['morning', '🌅', 'madrugador', 'escuchá 20 canciones entre las 6 y las 8 de la mañana', (s) => s.morning, 20],
  ['album', '💽', 'disco entero', 'escuchá 8 canciones de un mismo disco en un día', (s) => s.album, 8],
  ['loyal', '🔁', 'fiel', 'escuchá una misma canción 50 veces', (s) => s.topSong, 50],
  ['likes', '♥', 'corazón grande', 'dale ♥ a 50 canciones', (s) => s.likes, 50],
  ['diary', '📔', 'querido diario', 'guardá 7 días en tu diario musical', (s) => s.diary, 7],
  ['blend', '💞', 'en sintonía', 'hacé una mezcla de dos', (s) => s.blend, 1],
  ['twins', '👯', 'almas gemelas', 'sacá 85% o más en una mezcla de dos', (s) => s.blendPct, 85],
  ['karaoke', '🎤', 'estrella del karaoke', 'sacá 70 puntos o más cantando', (s) => s.karaoke, 70],
];
const unlocked = () => local.get(KEY, null);
function current() {
  let diaryDays = 0; try { diaryDays = Object.keys(local.get('pw-diary', {}) || {}).length; } catch {}
  return statsFrom(tasteEvents(), local.get(FLAGS, {}) || {}, diaryDays);
}
export function checkAch() {
  if (!tasteReady()) return;
  const s = current(), have = unlocked(), first = !have, got = { ...(have || {}) }, fresh = [];
  for (const [id, , name, , val, goal] of ACH) if (!got[id] && val(s) >= goal) { got[id] = Date.now(); fresh.push(name); }
  if (!fresh.length && !first) return;
  local.set(KEY, got);
  // la primera vez no se avisa uno por uno (ya los tenías): un solo aviso con el total
  if (first) { const n = Object.keys(got).length; if (n) toast(`🏆 ya tenés ${n} ${n === 1 ? 'logro' : 'logros'}`, { sub: 'miralos en Inicio → 🏆 logros', ms: 3500 }); return; }
  for (const name of fresh.slice(0, 3)) toast('🏆 ¡logro nuevo! ' + name, { ms: 4000, action: { label: 'ver', fn: openAch } });
}
export async function openAch() {
  checkAch();
  const s = current(), got = unlocked() || {}, n = ACH.filter((a) => got[a[0]]).length;
  await modal({
    title: `🏆 tus logros · ${n} de ${ACH.length}`,
    wide: true,
    html: `<div class="ach-grid">${ACH.map(([id, emo, name, how, val, goal]) => {
      const ok = got[id], v = Math.min(goal, val(s));
      return `<div class="ach${ok ? ' on' : ''}"><b class="ach-e">${emo}</b><div><b>${esc(name)}</b><span class="m">${esc(how)}</span>${ok ? `<span class="m">✓ ${new Date(ok).toLocaleDateString()}</span>` : `<i class="ach-bar"><i style="width:${Math.round((v / goal) * 100)}%"></i></i><span class="m">${v} de ${goal}</span>`}</div></div>`;
    }).join('')}</div>`,
    actions: [{ label: 'cerrar', primary: true }],
  });
}
export function initAch() {
  // se espera a que cargue la historia: si no, la primera vez creería que no tenés ninguno
  const go = (n = 0) => { if (tasteReady()) checkAch(); else if (n < 30) setTimeout(() => go(n + 1), 3000); };
  setTimeout(go, 8000);
  bus.on('sing', (p) => { if (typeof p === 'number' && p >= 70) markAch('karaoke', Math.round(p)); });
  let t = 0;
  bus.on('taste', () => { if (!t) t = setTimeout(() => { t = 0; checkAch(); }, 30000); });
}
