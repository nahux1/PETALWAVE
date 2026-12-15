// comentarios en el segundo exacto: dejás "este drop 🔥" en el 1:23 de una canción y aparece como un globito cuando
// la canción pasa por ahí. Se guardan en tu equipo. En una sala de Juntos, lo que comentás lo ven todos en ese
// momento, y queda guardado en sus Petalwave: cuando escuchen esa canción otra vez, ven tu comentario.
import { $, esc, toast, local, bus, prompt2 } from './core.js';
import { engine } from './audio.js';
import { emojify } from './pwemoji.js';

const KEY = 'pw-tcomments';
const keyOf = (t) => (t && t.ytId ? 'yt:' + t.ytId : t && t.id ? 'id:' + t.id : '');
const all = () => local.get(KEY, {}) || {};
export const commentsOf = (t) => (all()[keyOf(t)] || []).slice().sort((a, b) => a.s - b.s);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function save(k, c) {
  const a = all(), list = a[k] || [];
  if (list.some((x) => Math.abs(x.s - c.s) < 0.5 && x.text === c.text && x.who === c.who)) return false;
  list.push(c); a[k] = list.slice(-40);
  const keys = Object.keys(a); if (keys.length > 500) delete a[keys[0]];
  local.set(KEY, a);
  bus.emit('tcomments');
  return true;
}
// llega uno de la sala (Juntos)
export function receiveComment(m) {
  if (!m || !/^[\w-]{11}$/.test(m.v || '') || !(m.s >= 0)) return;
  const c = { s: Math.round(+m.s * 10) / 10, text: String(m.text || '').slice(0, 140), who: String(m.who || '').slice(0, 24), at: Date.now() };
  if (!c.text) return;
  save('yt:' + m.v, c);
  bubble(c, true);
}
export async function addComment(t) {
  const cur = t || (await import('./player.js')).current();
  if (!cur) return toast('no está sonando nada');
  const s = Math.max(0, engine.time || 0);
  const text = await prompt2('💬 comentar en el ' + fmt(s), `«${cur.title}»: lo vas a ver cuando la canción pase por acá${(await import('./party.js')).inParty() ? ' · y lo ven todos en la sala' : ''}`, '');
  if (!text || !text.trim()) return;
  const me = (await import('./core.js')).P.get('partyName') || 'vos';
  const c = { s: Math.round(s * 10) / 10, text: text.trim().slice(0, 140), who: me, at: Date.now(), mine: true };
  save(keyOf(cur), c);
  bubble(c);
  if (cur.ytId) { const pm = await import('./party.js'); if (pm.inParty() && pm.shareComment) pm.shareComment({ v: cur.ytId, s: c.s, text: c.text }); }
}
// el globito que aparece cuando la canción llega a ese segundo
function bubble(c, live) {
  const box = $('#tcBubbles') || (() => { const b = document.createElement('div'); b.id = 'tcBubbles'; document.body.appendChild(b); return b; })();
  if (box.children.length > 3) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = 'tcb' + (live ? ' live' : '');
  el.innerHTML = `<b>${esc(c.who || 'vos')}</b> <span class="m">${fmt(c.s)}</span><div>${emojify(esc(c.text))}</div>`;
  box.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, 5200);
}
// mientras suena: ¿pasamos por algún comentario?
let list = [], lastT = 0, curKey = '';
export function initComments() {
  bus.on('np', () => setTimeout(async () => { const t = (await import('./player.js')).current(); curKey = keyOf(t); list = commentsOf(t); lastT = engine.time || 0; }, 200));
  setInterval(() => {
    if (!list.length || engine.paused) return;
    const now = engine.time || 0;
    if (now < lastT || now - lastT > 3) { lastT = now; return; }   // adelantaron o volvieron: no mostrar todos de golpe
    for (const c of list) if (c.s > lastT && c.s <= now) bubble(c);
    lastT = now;
  }, 500);
  bus.on('tcomments', () => { const k = curKey; list = (all()[k] || []).slice().sort((a, b) => a.s - b.s); });
}
