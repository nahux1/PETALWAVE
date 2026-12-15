// ajustes más fáciles: en vez de una página larguísima, las opciones van separadas en categorías.
// En la compu: lista de categorías al costado y solo las secciones de la elegida a la derecha.
// En el celular (o con la ventana angosta): una lista como la de los ajustes del teléfono; tocás una
// categoría, entrás, y "‹ ajustes" te devuelve. El buscador de arriba busca en todas.
import { $, norm, P } from './core.js';

const CATS = [
  { id: 'basic', icon: '✨', name: 'lo básico', sub: 'interfaz cómoda, tu cumple, idioma y tema', match: ['interfaz', 'tu cumpleanos', 'idioma', 'tema'] },
  { id: 'look', icon: '🎨', name: 'apariencia', sub: 'diseño, colores, fondos, efectos y fiestas', match: ['presets de diseno', 'mis temas', 'diseno', 'fondo de pantalla', 'fondo animado', 'fondo', 'efectos con la musica', 'que se muestra', 'fiestas'] },
  { id: 'player', icon: '🎛', name: 'reproductor y pantallas', sub: 'reproductor, mini, pantalla completa, visualizador', match: ['reproductor', 'mini reproductor', 'pantalla completa', 'visualizador', 'estilo del visualizador'] },
  { id: 'play', icon: '▶', name: 'reproducción', sub: 'fundido, modo DJ, letras y alarma', match: ['reproduccion', 'letras', 'alarma'] },
  { id: 'lib', icon: '♫', name: 'biblioteca y descargas', sub: 'carpetas, descargas y sin internet', match: ['biblioteca', 'descargas', 'sin internet'] },
  { id: 'acc', icon: '👤', name: 'cuentas y conexiones', sub: 'Google, sincronizar, celular, Discord, Last.fm', match: ['cuentas', 'cuenta de petalwave', 'vincular pc y celular', 'control remoto', 'conexiones'] },
  { id: 'sys', icon: '⚙', name: 'sistema', sub: 'atajos, rendimiento y versión', match: ['atajos de teclado', 'rendimiento', 'acerca de'] },
];
const NARROW = 760;
let cat = null, q = '';

// el título de la sección sin íconos ni la "i" de ayuda: "◐ tema" → "tema"
const keyOf = (sec) => norm((sec.querySelector('h3') || {}).textContent || '').replace(/[^a-z ]/g, ' ').replace(/\bi\b/g, ' ').replace(/\s+/g, ' ').trim();
function catOf(sec) {
  const k = keyOf(sec);
  const c = CATS.find((x) => x.match.includes(k)) || CATS.find((x) => x.match.some((m) => k.startsWith(m)));
  return c ? c.id : 'sys';
}
const isNarrow = (box) => box.clientWidth < NARROW;
// las secciones que se esconden solas (por ejemplo la cuenta de Petalwave sin configurar) usan "hidden": no tocarlo
const usable = (sec) => !sec.hidden;

function apply(box) {
  const narrow = isNarrow(box);
  box.classList.toggle('cfg-narrow', narrow);
  if (!cat && !narrow) cat = P.get('cfgCat') || 'basic';
  const ws = norm(q).split(/\s+/).filter(Boolean);
  const searching = ws.length > 0;
  box.classList.toggle('cfg-search', searching);
  box.classList.toggle('cfg-home', !searching && !cat);
  let shown = 0;
  const count = {};
  for (const sec of box.querySelectorAll('.cfg > .cfgsec')) {
    if (!sec.dataset.cat) sec.dataset.cat = catOf(sec);
    if (usable(sec)) count[sec.dataset.cat] = (count[sec.dataset.cat] || 0) + 1;
    if (!searching) {
      const on = sec.dataset.cat === cat;
      sec.classList.toggle('cfg-off', !on);
      sec.querySelectorAll('.cfg-hide').forEach((r) => r.classList.remove('cfg-hide'));
      if (on && usable(sec)) shown++;
      continue;
    }
    const head = norm((sec.querySelector('h3') || {}).textContent || '');
    const headHit = ws.every((w) => head.includes(w));
    let hits = 0;
    for (const r of sec.querySelectorAll('.cfrow, .acc-card, .folders .fr')) {
      const ok = headHit || ws.every((w) => norm(r.textContent + ' ' + (r.querySelector('[title]') || {}).title).includes(w));
      r.classList.toggle('cfg-hide', !ok);
      if (ok) hits++;
    }
    sec.classList.toggle('cfg-off', !(headHit || hits));
    if ((headHit || hits) && usable(sec)) shown++;
  }
  const none = $('#cfgNone'); if (none) none.hidden = !searching || shown > 0;
  box.querySelectorAll('.cfgside [data-cat]').forEach((b) => {
    b.classList.toggle('on', !searching && b.dataset.cat === cat);
    b.hidden = !count[b.dataset.cat];
  });
  const c = CATS.find((x) => x.id === cat);
  const t = box.querySelector('#cfgHere'); if (t) t.textContent = c ? c.icon + ' ' + c.name : '';
}

function go(box, id) {
  cat = id; if (id) P.set('cfgCat', id);
  apply(box);
  box.scrollTop = 0;
}

// se llama cada vez que se dibujan los ajustes
export function decorateSettings() {
  const box = $('#cfgBody'); if (!box || !box.querySelector('.cfgsec')) return;
  box.classList.add('cfgx');
  if (!box.querySelector('.cfgnav')) {
    const bar = document.createElement('div');
    bar.className = 'cfgnav';
    bar.innerHTML = `<div class="cfgtop"><button type="button" class="cfgback" title="volver a las categorías">‹ ajustes</button><b id="cfgHere"></b></div>
      <input type="search" id="cfgQ" placeholder="🔍 buscar un ajuste… (fondo, volumen, alarma)" autocomplete="off">
      <div class="m" id="cfgNone" hidden>no encontré ese ajuste · probá con otra palabra</div>`;
    box.prepend(bar);
    const inp = bar.querySelector('#cfgQ');
    inp.value = q;
    inp.oninput = () => { q = inp.value; apply(box); };
    bar.querySelector('.cfgback').onclick = () => { q = ''; inp.value = ''; go(box, null); };
  }
  if (!box.querySelector('.cfgside')) {
    const side = document.createElement('nav');
    side.className = 'cfgside';
    side.innerHTML = CATS.map((c) => `<button type="button" data-cat="${c.id}"><i>${c.icon}</i><span><b>${c.name}</b><span class="m">${c.sub}</span></span><em>›</em></button>`).join('');
    side.onclick = (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      const inp = $('#cfgQ'); if (inp && q) { q = ''; inp.value = ''; }
      go(box, b.dataset.cat);
    };
    box.querySelector('.cfgnav').after(side);
  }
  apply(box);
}

// para "abrir ajustes en tal sección" (alarma, sin internet…): pasar a su categoría antes de ir hasta ella
export function showCfgSection(sec) {
  const box = $('#cfgBody'); if (!box || !sec) return;
  if (!sec.dataset.cat) sec.dataset.cat = catOf(sec);
  q = ''; const inp = $('#cfgQ'); if (inp) inp.value = '';
  cat = sec.dataset.cat; P.set('cfgCat', cat);
  apply(box);
}

export function initCfgNav() {
  const box = $('#cfgBody'); if (!box) return;
  // los ajustes se redibujan solos en varios casos: volver a poner la barra y el filtro cada vez
  new MutationObserver(() => { if (!box.querySelector('.cfgnav') || !box.querySelector('.cfgside') || box.querySelector('.cfg > .cfgsec:not([data-cat])')) decorateSettings(); }).observe(box, { childList: true, subtree: true });
  // al achicar o agrandar la ventana, pasar de la vista de compu a la de celular y al revés
  let wasNarrow = null;
  new ResizeObserver(() => {
    if (!box.clientWidth) return;
    const n = isNarrow(box);
    if (n !== wasNarrow) { wasNarrow = n; if (box.querySelector('.cfgsec')) apply(box); }
  }).observe(box);
}
