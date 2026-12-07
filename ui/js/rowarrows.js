// filas que se desplazan de costado (Inicio, Explorar): sin la barra de desplazamiento del sistema, con flechas ‹ ›
// propias a los costados. Cada flecha aparece solo si hay más para ver de ese lado. En pantallas táctiles no hacen
// falta (se desliza con el dedo) y no se muestran.
import { uiSound } from './uisound.js';
const SEL = '.home-row';
const chev = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

function update(wrap) {
  const row = wrap.firstElementChild;
  if (!row) return;
  const max = row.scrollWidth - row.clientWidth;
  wrap.classList.toggle('can-l', row.scrollLeft > 4);
  wrap.classList.toggle('can-r', row.scrollLeft < max - 4);
}

function arm(row) {
  if (row.parentElement && row.parentElement.classList.contains('harrows')) return;
  const wrap = document.createElement('div');
  wrap.className = 'harrows';
  row.parentNode.insertBefore(wrap, row);
  wrap.appendChild(row);
  wrap.insertAdjacentHTML('beforeend', `<button class="ha ha-l" aria-label="anterior" title="anterior">${chev('M15 5l-7 7 7 7')}</button><button class="ha ha-r" aria-label="siguiente" title="siguiente">${chev('M9 5l7 7-7 7')}</button>`);
  const go = (dir) => { uiSound('arrow', { dir }); row.scrollBy({ left: dir * Math.max(160, row.clientWidth * 0.85), behavior: 'smooth' }); };
  wrap.querySelector('.ha-l').onclick = () => go(-1);
  wrap.querySelector('.ha-r').onclick = () => go(1);
  row.addEventListener('scroll', () => update(wrap), { passive: true });
  if (window.ResizeObserver) new ResizeObserver(() => update(wrap)).observe(row);
  // las imágenes cargan después: volver a mirar cuando cambia el contenido
  new MutationObserver(() => update(wrap)).observe(row, { childList: true });
  update(wrap);
  setTimeout(() => update(wrap), 400);
}

export function initRowArrows() {
  document.querySelectorAll(SEL).forEach(arm);
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches && n.matches(SEL)) arm(n);
      if (n.querySelectorAll) n.querySelectorAll(SEL).forEach(arm);
    }
  }).observe(document.body, { childList: true, subtree: true });
}
