// ajustes más fáciles: en vez de una página larguísima, las opciones van separadas en categorías.
// En la compu: lista de categorías al costado y solo las secciones de la elegida a la derecha.
// En el celular (o con la ventana angosta): una lista como la de los ajustes del teléfono; tocás una
// categoría, entrás, y "‹ ajustes" te devuelve. El buscador de arriba busca en todas.
import { $, norm, P } from './core.js';

const CATS = [
  { id: 'basic', icon: 'i-sparkle', name: 'lo básico', sub: 'interfaz cómoda, tu perfil, tu cumple, idioma y tema', match: ['interfaz', 'tu perfil', 'tu cumpleanos', 'idioma', 'tema'] },
  { id: 'look', icon: 'i-brush', name: 'apariencia', sub: 'diseño, colores, fondos, efectos y fiestas', match: ['presets de diseno', 'mis temas', 'diseno', 'fondo de pantalla', 'fondo animado', 'fondo', 'efectos con la musica', 'que se muestra', 'fiestas', 'galeria de temas'] },
  { id: 'player', icon: 'i-eq', name: 'reproductor y pantallas', sub: 'reproductor, mini, pantalla completa, visualizador', match: ['reproductor', 'mini reproductor', 'pantalla completa', 'visualizador', 'estilo del visualizador'] },
  { id: 'play', icon: 'i-play', name: 'reproducción', sub: 'fundido, modo DJ, letras y alarma', match: ['reproduccion', 'letras', 'alarma'] },
  { id: 'lib', icon: 'i-folder', name: 'biblioteca y descargas', sub: 'carpetas, descargas y sin internet', match: ['biblioteca', 'descargas', 'sin internet'] },
  { id: 'acc', icon: 'i-user', name: 'cuentas y conexiones', sub: 'Google, sincronizar, celular, Discord, Last.fm', match: ['cuentas', 'cuenta de petalwave', 'vincular pc y celular', 'control remoto', 'conexiones'] },
  { id: 'sys', icon: 'i-cfg', name: 'sistema', sub: 'atajos, rendimiento y versión', match: ['atajos de teclado', 'rendimiento', 'acerca de'] },
];
const NARROW = 760;

// íconos de línea de la app (los mismos de la barra y el reproductor) en vez de emojis del sistema:
// toman el color del tema y se ven igual en Windows y en Android
const ico = (id) => `<svg class="i cfi"><use href="#${id}"/></svg>`;
const SEC_ICON = {
  'interfaz': 'i-wand', 'tu perfil': 'i-user', 'tu cumpleanos': 'i-cake', 'idioma language': 'i-globe', 'tema': 'i-theme', 'fiestas': 'i-snow',
  'presets de diseno': 'i-sparkle', 'galeria de temas': 'i-image', 'mis temas': 'i-brush', 'diseno': 'i-layout', 'reproductor': 'i-music', 'que se muestra': 'i-eye',
  'estilo del visualizador': 'i-viz', 'fondo de pantalla': 'i-wall', 'mini reproductor': 'i-mini', 'fondo': 'i-image',
  'pantalla completa': 'i-full', 'efectos con la musica': 'i-pulse', 'fondo animado': 'i-waves', 'cuentas': 'i-user',
  'reproduccion': 'i-play', 'visualizador': 'i-viz', 'biblioteca': 'i-folder', 'descargas': 'i-dl', 'sin internet': 'i-plane',
  'alarma': 'i-alarm', 'control remoto': 'i-phone', 'cuenta de petalwave': 'i-cloud', 'vincular pc y celular': 'i-link',
  'conexiones': 'i-sync', 'letras': 'i-lyr', 'atajos de teclado': 'i-keyboard', 'rendimiento': 'i-bolt', 'acerca de': 'i-info',
};
// emojis al principio de textos de ajustes (botones y etiquetas) → su ícono; los que no están se sacan
const EMO_ICON = { '🎧': 'i-headset', '🐞': 'i-bug', '💡': 'i-bulb', '⏰': 'i-alarm', '📱': 'i-phone', '✈': 'i-plane', '🎵': 'i-music', '🎶': 'i-music', '🎬': 'i-film', '🎁': 'i-gift', '🎂': 'i-cake', '🎄': 'i-snow', '🪄': 'i-wand', '⚡': 'i-bolt', '☁': 'i-cloud', '✓': 'i-check', '♥': 'i-heart', '❤': 'i-heart', '🔍': 'i-search', '📂': 'i-folder', '📁': 'i-folder' };
const LEAD = /^\s*((?:\p{Extended_Pictographic}|[\u2190-\u21ff\u2200-\u22ff\u2300-\u23ff\u2460-\u27bf\u2900-\u2bff]|\uFE0F|\u200D)+)\s*/u;
function iconize(box) {
  for (const h of box.querySelectorAll('.cfg > .cfgsec > h3')) {
    if (h.querySelector(':scope > .cfi')) continue;
    const tn = [...h.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (tn) tn.textContent = tn.textContent.replace(LEAD, '');
    const sec = h.parentElement, id = SEC_ICON[keyOf(sec)] || 'i-cfg';
    h.insertAdjacentHTML('afterbegin', ico(id));
  }
  // botones y etiquetas: solo el primer texto (nunca carpetas, nombres ni temas del usuario)
  for (const el of box.querySelectorAll('.cfg button.cb, .cfg button.go, .cfg .cfrow > span:first-child, .cfg .perf-o > b')) {
    if (el.dataset.ico || el.closest('.themes, .folders, .acc-card, .keys, .th-card')) continue;
    el.dataset.ico = '1';
    const tn = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (!tn) continue;
    const m = LEAD.exec(tn.textContent); if (!m) continue;
    const e = m[1].replace(/\uFE0F|\u200D/g, '');
    tn.textContent = tn.textContent.slice(m[0].length);
    const id = EMO_ICON[e] || EMO_ICON[[...e][0]];
    if (id) tn.before(document.createRange().createContextualFragment(ico(id) + ' '));
  }
}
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
  const t = box.querySelector('#cfgHere'); if (t) t.innerHTML = c ? ico(c.icon) + ' ' + c.name : '';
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
      <label class="cfgq">${ico('i-search')}<input type="search" id="cfgQ" placeholder="buscar un ajuste… (fondo, volumen, alarma)" autocomplete="off"></label>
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
    side.innerHTML = CATS.map((c) => `<button type="button" data-cat="${c.id}"><i>${ico(c.icon)}</i><span><b>${c.name}</b><span class="m">${c.sub}</span></span><em>›</em></button>`).join('');
    side.onclick = (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      const inp = $('#cfgQ'); if (inp && q) { q = ''; inp.value = ''; }
      go(box, b.dataset.cat);
    };
    box.querySelector('.cfgnav').after(side);
  }
  iconize(box);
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
  new MutationObserver(() => { if (!box.querySelector('.cfgnav') || !box.querySelector('.cfgside') || box.querySelector('.cfg > .cfgsec:not([data-cat])')) decorateSettings(); else iconize(box); }).observe(box, { childList: true, subtree: true });
  // al achicar o agrandar la ventana, pasar de la vista de compu a la de celular y al revés
  let wasNarrow = null;
  new ResizeObserver(() => {
    if (!box.clientWidth) return;
    const n = isNarrow(box);
    if (n !== wasNarrow) { wasNarrow = n; if (box.querySelector('.cfgsec')) apply(box); }
  }).observe(box);
}
