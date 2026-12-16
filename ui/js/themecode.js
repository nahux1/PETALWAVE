// temas para compartir: cada tema propio se convierte en un código corto (PWT1.…) que se pasa por WhatsApp o donde
// sea; el otro lo pega y le queda instalado. El código lleva los 5 colores, la opacidad, los efectos y el nombre:
// no hace falta ningún servidor. Más una galería de temas armados para Petalwave, listos para instalar.
import { $, esc, toast, modal, bus } from './core.js';
import { saveMyTheme, setTheme, myThemes } from './theme.js';

const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); return m ? m[1].toLowerCase() : null; };

export function encodeTheme(name, src) {
  const cols = ['ac', 'sec', 'bg', 'fg', 'wall'].map((k) => hex(src[k]) || hex(src.ac) || '888888');
  const u = new Uint8Array(17);
  cols.forEach((h, i) => { for (let j = 0; j < 3; j++) u[i * 3 + j] = parseInt(h.slice(j * 2, j * 2 + 2), 16); });
  u[15] = Math.round(Math.max(0.15, Math.min(1, src.alpha ?? 0.6)) * 255);
  u[16] = (src.petals ? 1 : 0) | (src.scan ? 2 : 0);
  return 'PWT1.' + b64u(u) + '.' + b64u(new TextEncoder().encode(String(name || 'tema').slice(0, 24)));
}
export function decodeTheme(code) {
  const m = /PWT1\.([\w-]{23})\.([\w-]{0,128})/.exec(String(code || '').replace(/\s+/g, ''));
  if (!m) return null;
  try {
    const u = unb64u(m[1]); if (u.length !== 17) return null;
    const c = (i) => '#' + [0, 1, 2].map((j) => u[i * 3 + j].toString(16).padStart(2, '0')).join('');
    const name = m[2] ? new TextDecoder().decode(unb64u(m[2])).trim().slice(0, 24) : 'tema';
    return { name: name || 'tema', src: { ac: c(0), sec: c(1), bg: c(2), fg: c(3), wall: c(4), alpha: Math.round((u[15] / 255) * 100) / 100, petals: !!(u[16] & 1), scan: !!(u[16] & 2) } };
  } catch { return null; }
}

// galería: temas armados para Petalwave (cada uno con su código, como si lo hubiera compartido alguien)
export const GALLERY = [
  { name: 'Sakura', by: 'Petalwave', src: { ac: '#ff8fb8', sec: '#ffd1e3', bg: '#1d1020', fg: '#fff2f7', wall: '#c45c8a', alpha: 0.62, petals: true } },
  { name: 'Phonk nocturno', by: 'Petalwave', src: { ac: '#b14dff', sec: '#ff3d7f', bg: '#0b0712', fg: '#efe6ff', wall: '#3a1460', alpha: 0.55 } },
  { name: 'Lofi café', by: 'Petalwave', src: { ac: '#d9a066', sec: '#8fb996', bg: '#1e1915', fg: '#f3e9dc', wall: '#5e4632', alpha: 0.7 } },
  { name: 'Océano', by: 'Petalwave', src: { ac: '#3ec7e0', sec: '#6ef0c2', bg: '#06141c', fg: '#e3f7fb', wall: '#0f4c63', alpha: 0.58 } },
  { name: 'Atardecer', by: 'Petalwave', src: { ac: '#ff7a45', sec: '#ffc857', bg: '#1c0f14', fg: '#fff1e6', wall: '#8c2f39', alpha: 0.6 } },
  { name: 'Bosque', by: 'Petalwave', src: { ac: '#7bd389', sec: '#c5e99b', bg: '#0e1a12', fg: '#eaf6ea', wall: '#2f5d3a', alpha: 0.66 } },
  { name: 'Vaporwave', by: 'Petalwave', src: { ac: '#ff71ce', sec: '#01cdfe', bg: '#150a2b', fg: '#fffbfd', wall: '#7c3aed', alpha: 0.5, scan: true } },
  { name: 'Papel', by: 'Petalwave', src: { ac: '#c0392b', sec: '#2c3e50', bg: '#f4efe6', fg: '#2b2622', wall: '#d8cbb3', alpha: 0.86 } },
  { name: 'Hielo', by: 'Petalwave', src: { ac: '#8ecae6', sec: '#cdb4db', bg: '#0d1321', fg: '#f0f4ff', wall: '#3d5a80', alpha: 0.6 } },
  { name: 'San Valentín', by: 'Petalwave', src: { ac: '#ff4d6d', sec: '#ffb3c1', bg: '#1f0a12', fg: '#fff0f3', wall: '#a4133c', alpha: 0.6, petals: true } },
];
const swatch = (src) => `<span class="thsw">${['bg', 'wall', 'ac', 'sec', 'fg'].map((k) => `<i style="background:${esc(src[k])}"></i>`).join('')}</span>`;

export function install(name, src, apply = true) {
  // si ya tenés un tema igual, no se duplica
  const same = Object.entries(myThemes()).find(([, t]) => t && t.src && ['ac', 'sec', 'bg', 'fg', 'wall'].every((k) => hex(t.src[k]) === hex(src[k])));
  const key = same ? same[0] : saveMyTheme(null, name, { ...src });
  if (apply) setTheme(key);
  bus.emit('custom');
  const box = $('#cfgBody'); if (box && box.offsetParent) import('./settings.js').then((m) => { const y = box.scrollTop; m.renderSettings().then(() => (box.scrollTop = y)); });
  toast(same ? `«${name}» ya estaba en tus temas` : `tema «${name}» instalado ✓`, { sub: 'está en ajustes → apariencia → mis temas', ms: 2600 });
  return key;
}

export async function shareTheme(key) {
  const t = myThemes()[key]; if (!t || !t.src) return;
  const code = encodeTheme(t.name, t.src);
  await modal({
    title: '🎨 compartir «' + t.name + '»',
    html: `<p>Pasale este código a quien quieras. En su Petalwave: <b>ajustes → apariencia → galería de temas → instalar con código</b>.</p>
      <div class="thcard">${swatch(t.src)}<b>${esc(t.name)}</b></div>
      <textarea class="qrcode-txt" readonly rows="2">${esc(code)}</textarea>`,
    actions: [{ label: 'copiar código', fn: async (box) => { try { await navigator.clipboard.writeText(code); toast('código copiado'); } catch { box.querySelector('textarea').select(); document.execCommand('copy'); } return false; } }, { label: 'listo', primary: true }],
  });
}
export async function importThemeDialog() {
  const r = await modal({
    title: '🎨 instalar un tema con código',
    html: `<p class="m">Pegá el código que te pasaron (empieza con PWT1.)</p><textarea id="thCode" class="qrcode-txt" rows="3" placeholder="PWT1.…"></textarea><div id="thPrev" class="m"></div>`,
    onOpen: (box) => {
      const ta = box.querySelector('#thCode'), pv = box.querySelector('#thPrev');
      ta.oninput = () => { const t = decodeTheme(ta.value); pv.innerHTML = t ? `<div class="thcard">${swatch(t.src)}<b>${esc(t.name)}</b></div>` : ta.value.trim() ? 'ese código no es un tema de Petalwave' : ''; };
    },
    actions: [{ label: 'cancelar', value: null }, { label: 'instalar', primary: true, fn: (box) => decodeTheme(box.querySelector('#thCode').value) || false }],
  });
  if (r && r.src) install(r.name, r.src);
}

// la sección de la galería en ajustes → apariencia
export function galleryHtml(tip) {
  const mine = Object.entries(myThemes()).filter(([, t]) => t && t.src);
  return `<div class="cfgsec" id="cfg-gallery"><h3>🌸 galería de temas ${tip('Temas armados para Petalwave, listos para usar. Tus temas propios se pueden compartir con un código corto: el otro lo pega y le queda igual. No pasa por ningún servidor.')}</h3>
    <div class="thgal">${GALLERY.map((g, i) => `<button type="button" class="thg" data-thgal="${i}" title="instalar y usar «${esc(g.name)}»">${swatch(g.src)}<b>${esc(g.name)}</b></button>`).join('')}</div>
    <div class="cfrow"><span>instalar con código<span class="m">el que te pasó un amigo (PWT1.…)</span></span><button class="cb" data-thimp>pegar código</button></div>
    ${mine.length ? `<div class="cfrow"><span>compartir uno de mis temas<span class="m">sale un código para pasar por WhatsApp</span></span><span class="thmine">${mine.map(([k, t]) => `<button class="cb sm" data-thshare="${esc(k)}">${esc(t.name)}</button>`).join(' ')}</span></div>` : '<div class="m">armá un tema en «mis temas» para poder compartirlo</div>'}
  </div>`;
}
export function initThemeCodes() {
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-thgal]'); if (g) { const t = GALLERY[+g.dataset.thgal]; if (t) install(t.name, t.src); return; }
    if (e.target.closest('[data-thimp]')) return importThemeDialog();
    const s = e.target.closest('[data-thshare]'); if (s) shareTheme(s.dataset.thshare);
  });
}
