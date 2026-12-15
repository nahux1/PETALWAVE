// tarjetas de Inicio (recuerdos, regalos, pareja, clima…): cada módulo registra la suya y acá se dibujan juntas,
// arriba de todo (después de los carteles de fiestas y cumpleaños). Se vuelven a dibujar cuando Inicio se redibuja.
import { $ } from './core.js';

const cards = new Map();   // id → () => HTMLElement | null
let obs = null, busy = false;

export function addCard(id, fn) { cards.set(id, fn); paintCards(); }
export function paintCards() {
  const home = $('#homeBody'); if (!home || busy) return;
  busy = true;
  try {
    let box = home.querySelector(':scope > .hcards');
    if (!box) { box = document.createElement('div'); box.className = 'hcards'; }
    const last = [...home.querySelectorAll(':scope > .fiestas-card')].pop();
    if (last) { if (last.nextSibling !== box) last.after(box); } else if (home.firstChild !== box) home.prepend(box);
    box.replaceChildren(...[...cards.values()].map((fn) => { try { return fn(); } catch { return null; } }).filter(Boolean));
    box.hidden = !box.children.length;
  } finally { busy = false; }
}
export function initHomeCards() {
  const home = $('#homeBody'); if (!home || obs) return;
  obs = new MutationObserver(() => { if (!busy && !home.querySelector(':scope > .hcards')) paintCards(); });
  obs.observe(home, { childList: true });
  setInterval(paintCards, 10 * 60e3);
}
// una tarjeta con título, línea y botones (acciones: [{ label, fn, primary }])
export function card({ id, cls = '', title, line, actions = [], icon = '' }) {
  const el = document.createElement('div');
  el.className = 'hcard ' + cls; el.dataset.card = id;
  el.innerHTML = `<div class="hc-txt">${icon ? `<svg class="i hc-i"><use href="#${icon}"/></svg>` : ''}<div><b class="hc-t"></b><span class="hc-l"></span></div></div><div class="hc-act"></div>`;
  el.querySelector('.hc-t').textContent = title;
  el.querySelector('.hc-l').textContent = line || '';
  const act = el.querySelector('.hc-act');
  for (const a of actions) { const b = document.createElement('button'); b.type = 'button'; b.className = a.primary ? 'go' : 'cb'; b.textContent = a.label; b.onclick = a.fn; act.appendChild(b); }
  return el;
}
