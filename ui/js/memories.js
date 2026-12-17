// recuerdos musicales:
// · "hace un año escuchabas…" (o hace 6 meses / un mes, si todavía no hay un año de historia)
// · la canción de tu verano (diciembre a febrero, como el verano de acá)
// · un recuerdo propio en cualquier canción: una nota y una foto. Cuando vuelve a sonar, te lo muestra.
// Todo queda en este equipo (las fotos se achican y se guardan en Petalwave, no se suben a ningún lado).
import { esc, toast, modal, local, bus } from './core.js';
import { T, remoteTrack } from './data.js';
import { tasteEvents } from './taste.js';
import { addCard, card, paintCards } from './homecards.js';

const DAY = 864e5, MEMO_KEY = 'pw-memos', IMG_MAX = 160000;
const keyOf = (t) => (t && (t.ytId ? 'yt:' + t.ytId : t.id ? 'id:' + t.id : '')) || '';
const memos = () => local.get(MEMO_KEY, {}) || {};
export const memoOf = (t) => memos()[keyOf(t)] || null;

// canción jugable a partir de un evento de escucha (la de la biblioteca o la online)
function trackOf(e) {
  if (e.id && T(e.id)) return T(e.id);
  if (e.yt) return T('yt_' + e.yt) || remoteTrack({ videoId: e.yt, title: e.ti || 'canción', artists: e.a ? [e.a] : [] });
  return null;
}
function topIn(from, to, n = 5) {
  const c = new Map();
  for (const e of tasteEvents()) {
    if (e.k !== 'play' || e.t < from || e.t > to) continue;
    const k = e.yt ? 'yt:' + e.yt : 'id:' + e.id;
    const x = c.get(k) || { n: 0, e }; x.n++; c.set(k, x);
  }
  return [...c.values()].sort((a, b) => b.n - a.n).slice(0, n).map((x) => trackOf(x.e)).filter(Boolean);
}
// "en esta época": un año atrás; si no hay datos, 6 meses; si no, un mes
let tbCache = null;
export function throwback(now = Date.now()) {
  if (tbCache && now - tbCache.at < 3600e3) return tbCache.v;
  const v = throwbackCalc(now); tbCache = { at: now, v }; return v;
}
function throwbackCalc(now) {
  for (const [days, label] of [[365, 'hace un año'], [182, 'hace 6 meses'], [30, 'hace un mes']]) {
    const mid = now - days * DAY, songs = topIn(mid - 3 * DAY, mid + 3 * DAY);
    if (songs.length) return { label, songs };
  }
  return null;
}
export function summerSong(now = new Date()) {
  // el verano de acá: 21 de diciembre al 20 de marzo. Si estamos en uno, va el de ahora; si no, el último
  const y = now.getMonth() < 2 || (now.getMonth() === 2 && now.getDate() <= 20) ? now.getFullYear() - 1 : now.getMonth() === 11 && now.getDate() >= 21 ? now.getFullYear() : now.getFullYear() - 1;
  const from = new Date(y, 11, 21).getTime(), to = new Date(y + 1, 2, 20, 23, 59).getTime();
  const s = topIn(from, to, 1)[0];
  return s ? { song: s, label: `verano ${y}-${String(y + 1).slice(2)}` } : null;
}

// ---------- recuerdo propio en una canción ----------
async function shrink(f) {
  const bmp = await createImageBitmap(f);
  for (const side of [640, 480, 360]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    for (const q of [0.8, 0.65, 0.5]) { const d = cv.toDataURL('image/jpeg', q); if (d.length <= IMG_MAX) return d; }
  }
  throw new Error('la foto es demasiado grande');
}
export async function editMemo(t) {
  if (!t) return;
  const k = keyOf(t), cur = memos()[k] || {};
  let img = cur.img || '';
  const r = await modal({
    title: '📝 un recuerdo en «' + t.title + '»',
    html: `<p class="m">¿Con quién estabas, dónde, qué pasaba? Cuando vuelva a sonar, Petalwave te lo muestra. Queda solo en este equipo.</p>
      <textarea id="mmNote" class="qrcode-txt" rows="4" maxlength="500" placeholder="la escuchamos en el viaje a la costa…">${esc(cur.note || '')}</textarea>
      <div class="mmimg"><img id="mmPrev" alt="" ${img ? `src="${esc(img)}"` : 'hidden'}><span><button class="cb" type="button" id="mmPick">${img ? 'cambiar foto' : 'agregar una foto'}</button> <button class="cb" type="button" id="mmDel"${img ? '' : ' hidden'}>sacar foto</button></span><input type="file" id="mmFile" accept="image/*" hidden></div>`,
    onOpen: (box) => {
      const f = box.querySelector('#mmFile'), pv = box.querySelector('#mmPrev');
      box.querySelector('#mmPick').onclick = () => f.click();
      box.querySelector('#mmDel').onclick = () => { img = ''; pv.hidden = true; box.querySelector('#mmDel').hidden = true; };
      f.onchange = async () => { const x = f.files && f.files[0]; f.value = ''; if (!x) return; try { img = await shrink(x); pv.src = img; pv.hidden = false; box.querySelector('#mmDel').hidden = false; } catch (e) { toast(e.message, { kind: 'warn' }); } };
    },
    actions: [cur.note || cur.img ? { label: 'borrar el recuerdo', value: 'del' } : null, { label: 'cancelar', value: null }, { label: 'guardar', primary: true, fn: (box) => ({ note: box.querySelector('#mmNote').value.trim().slice(0, 500) }) }].filter(Boolean),
  });
  const all = memos();
  if (r === 'del') { delete all[k]; local.set(MEMO_KEY, all); toast('recuerdo borrado'); return; }
  if (!r || typeof r !== 'object') return;
  if (!r.note && !img) { delete all[k]; } else all[k] = { note: r.note, img, at: cur.at || Date.now(), title: t.title, artist: t.artist || '', id: t.id, yt: t.ytId || '' };
  const keys = Object.keys(all); if (keys.length > 300) delete all[keys[0]];
  local.set(MEMO_KEY, all);
  // si no entró (el lugar del navegador es limitado), avisar en vez de perderlo en silencio
  if ((r.note || img) && !memos()[k]) return toast('no entró: hay demasiadas fotos guardadas', { kind: 'warn', sub: 'borrá algún recuerdo con foto' });
  toast(r.note || img ? '📝 recuerdo guardado' : 'recuerdo borrado', { sub: r.note || img ? 'te lo muestro cuando vuelva a sonar' : '', ms: 2200 });
}
let shownFor = '';
function onTrack(t) {
  const m = memoOf(t); if (!m || shownFor === keyOf(t)) return;
  shownFor = keyOf(t);
  toast('📝 tu recuerdo de esta canción', { sub: m.note || 'tenés una foto guardada', img: m.img || undefined, ms: 7000, action: { label: 'ver', fn: () => showMemo(t) } });
}
function showMemo(t) {
  const m = memoOf(t); if (!m) return;
  modal({ title: '📝 «' + t.title + '»', html: `${m.img ? `<img src="${esc(m.img)}" style="max-width:100%;max-height:50vh;border-radius:10px;display:block;margin:0 auto 10px">` : ''}<p style="white-space:pre-wrap">${esc(m.note || '')}</p><div class="m">guardado el ${new Date(m.at).toLocaleDateString()}</div>`, actions: [{ label: 'editar', fn: () => { setTimeout(() => editMemo(t), 50); } }, { label: 'cerrar', primary: true }] });
}

// ---------- la ventana de recuerdos ----------
export async function openMemories() {
  const tb = throwback(), su = summerSong(), list = Object.values(memos()).sort((a, b) => b.at - a.at);
  const row = (t, extra = '') => `<div class="mmrow"><b>${esc(t.title)}</b><span class="m">${esc(t.artist || '')}${extra}</span></div>`;
  await modal({
    title: '📅 tus recuerdos musicales',
    html: `${tb ? `<h4>${esc(tb.label)} escuchabas</h4>${tb.songs.map((s) => row(s)).join('')}` : '<p class="m">todavía no hay historia suficiente: escuchá un tiempo y van apareciendo</p>'}
      ${su ? `<h4>☀️ la canción de tu ${esc(su.label)}</h4>${row(su.song)}` : ''}
      <h4>📝 tus recuerdos</h4>${list.length ? list.map((m) => row(m, ' · ' + new Date(m.at).toLocaleDateString() + (m.img ? ' · 📷' : ''))).join('') : '<p class="m">tocá con el botón derecho una canción → «📝 un recuerdo…» para guardar una nota o una foto</p>'}`,
    actions: [tb ? { label: '▶ escuchar ' + tb.label, fn: () => { import('./player.js').then((p) => p.playList(tb.songs.map((s) => s.id), 0)); } } : null, { label: 'cerrar', primary: true }].filter(Boolean),
    wide: true,
  });
}

export function initMemories() {
  bus.on('np', () => setTimeout(() => import('./player.js').then((p) => onTrack(p.current())), 1500));
  addCard('memories', () => {
    const tb = throwback(); if (!tb) return null;
    const s = tb.songs[0];
    return card({ id: 'memories', cls: 'mem', icon: 'i-hist', title: `${tb.label} escuchabas «${s.title}»`, line: tb.songs.length > 1 ? `y ${tb.songs.length - 1} más · ${s.artist || ''}` : s.artist || '',
      actions: [{ label: '▶ escuchar', primary: true, fn: () => import('./player.js').then((p) => p.playList(tb.songs.map((x) => x.id), 0)) }, { label: 'mis recuerdos', fn: openMemories }] });
  });
  // repintar como mucho cada 20 s (antes era con cada escucha, ♥ o salto)
  let t = 0;
  bus.on('taste', () => { if (!t) t = setTimeout(() => { t = 0; tbCache = null; paintCards(); }, 20000); });
}
