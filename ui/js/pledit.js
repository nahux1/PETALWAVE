// ✎ editar una playlist: nombre, ordenar arrastrando (con el mouse o con el dedo), sacar canciones y ordenar de un toque.
// Nada se guarda hasta tocar "guardar". El arrastre es propio (pointer events), no el de HTML: así anda en el celular.
import { $, esc, coverUrl, fmtTime, toast, modal, norm } from './core.js';
import { D, T, plOp } from './data.js';

const isTouch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0 || document.body.classList.contains('android');

export async function editPlaylist(pid) {
  const p = D.playlists.find((x) => x.id === pid);
  if (!p) return;
  let order = p.tracks.slice();
  const liked = p.id === 'liked';
  const row = (id) => {
    const t = T(id) || { title: 'canción que no está en este equipo', artist: '', duration: 0 };
    return `<li class="pe-row" data-id="${esc(id)}"><span class="pe-h" title="arrastrá para mover" aria-label="mover">≡</span>
      <img src="${coverUrl(id, 't')}" loading="lazy" onerror="this.style.visibility='hidden'"><div class="pe-t"><b>${esc(t.title)}</b><span>${esc(t.artist || '')}</span></div>
      <span class="pe-d">${t.duration ? fmtTime(t.duration) : ''}</span><button class="pe-x" title="sacar de la playlist" aria-label="sacar">✕</button></li>`;
  };
  const html = `${liked ? '' : `<label class="pe-name"><span class="m">nombre</span><input type="text" id="peName" value="${esc(p.name)}" maxlength="80" data-nofocus enterkeyhint="done"></label>`}
    <div class="pe-tools"><span class="m">ordenar:</span>
      <button class="cb sm" data-s="title">título</button><button class="cb sm" data-s="artist">artista</button>
      <button class="cb sm" data-s="dur">duración</button><button class="cb sm" data-s="rev">invertir</button><button class="cb sm" data-s="mix">mezclar</button>
      <button class="cb sm" data-s="undo" disabled>↶ deshacer</button></div>
    <div class="m pe-help"><span>${isTouch ? 'Tocá ≡ y deslizá para mover una canción.' : 'Arrastrá ≡ para mover una canción.'}</span> <span>✕ la saca de la playlist (no del equipo).</span></div>
    <div class="m pe-count"></div>
    <ol class="pe-list">${order.map(row).join('')}</ol>`;
  const saved = await modal({
    title: liked ? '✎ editar «Me gusta»' : '✎ editar playlist', wide: true, html,
    onOpen: (box) => bind(box),
    actions: [{ label: 'cancelar', value: null }, { label: 'guardar', primary: true, fn: (box) => ({ order: readOrder(box), name: liked ? null : (box.querySelector('#peName').value.trim() || p.name) }) }],
  });
  if (!saved || typeof saved !== 'object') return;
  const ops = [];
  if (saved.name && saved.name !== p.name) ops.push(plOp({ id: p.id, rename: saved.name }));
  const changed = saved.order.length !== p.tracks.length || saved.order.some((id, i) => id !== p.tracks[i]);
  if (changed) ops.push(plOp({ id: p.id, set: saved.order }));
  if (!ops.length) return;
  try { await Promise.all(ops); toast('playlist guardada ✓', { ms: 1500 }); }
  catch (e) { toast('no se pudo guardar', { sub: e.message, kind: 'err' }); }

  function readOrder(box) { return [...box.querySelectorAll('.pe-row')].map((li) => li.dataset.id); }
  function bind(box) {
    $('#modal').onclick = null;   // tocar afuera no cierra (se perderían los cambios): se cierra con cancelar o guardar
    const list = box.querySelector('.pe-list');
    const undo = [];
    const count = () => { box.querySelector('.pe-count').textContent = `${list.children.length} canciones`; box.querySelector('[data-s="undo"]').disabled = !undo.length; };
    const snapshot = () => { undo.push(readOrder(box)); if (undo.length > 30) undo.shift(); };
    const paint = (ids) => { list.innerHTML = ids.map(row).join(''); count(); };
    count();
    // ordenar de un toque
    box.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => {
      const s = b.dataset.s;
      if (s === 'undo') { if (undo.length) paint(undo.pop()); count(); return; }
      snapshot();
      let ids = readOrder(box);
      const key = (id, f) => norm((T(id) || {})[f] || '');
      if (s === 'title') ids.sort((a, c) => key(a, 'title').localeCompare(key(c, 'title')));
      if (s === 'artist') ids.sort((a, c) => key(a, 'artist').localeCompare(key(c, 'artist')) || key(a, 'title').localeCompare(key(c, 'title')));
      if (s === 'dur') ids.sort((a, c) => ((T(a) || {}).duration || 0) - ((T(c) || {}).duration || 0));
      if (s === 'rev') ids.reverse();
      if (s === 'mix') for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      paint(ids);
    }));
    // sacar
    list.addEventListener('click', (e) => {
      const x = e.target.closest('.pe-x'); if (!x) return;
      snapshot();
      x.closest('.pe-row').remove(); count();
    });
    // arrastrar con mouse o dedo desde ≡ (la manija no deja deslizar la página: para mover la lista se toca en otro lado)
    let drag = null, raf = 0;
    const scroller = () => box.querySelector('.mb');
    const start = (li, e) => {
      snapshot();
      drag = { li, id: e.pointerId, y: e.clientY };
      li.classList.add('pe-drag');
      list.classList.add('pe-dragging');
      try { li.querySelector('.pe-h').setPointerCapture(e.pointerId); } catch {}
      if (navigator.vibrate && isTouch) navigator.vibrate(15);
      autoScroll();
    };
    list.addEventListener('pointerdown', (e) => {
      const h = e.target.closest('.pe-h'); if (!h) return;
      const li = h.closest('.pe-row');
      e.preventDefault();
      start(li, e);
    });
    list.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.y = e.clientY;
      const others = [...list.children].filter((x) => x !== drag.li);
      const after = others.find((x) => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      if (after) { if (drag.li.nextSibling !== after) list.insertBefore(drag.li, after); }
      else if (list.lastElementChild !== drag.li) list.appendChild(drag.li);
    });
    const end = () => {
      if (!drag) return;
      drag.li.classList.remove('pe-drag'); list.classList.remove('pe-dragging');
      drag = null; cancelAnimationFrame(raf);
      count();
    };
    list.addEventListener('pointerup', end);
    list.addEventListener('pointercancel', end);
    // cerca del borde de arriba o de abajo, la lista se mueve sola
    function autoScroll() {
      if (!drag) return;
      const sc = scroller(), r = sc.getBoundingClientRect(), edge = 60;
      if (drag.y < r.top + edge) sc.scrollTop -= Math.ceil((r.top + edge - drag.y) / 6);
      else if (drag.y > r.bottom - edge) sc.scrollTop += Math.ceil((drag.y - (r.bottom - edge)) / 6);
      raf = requestAnimationFrame(autoScroll);
    }
  }
}
