// tu cumpleaños: el usuario pone su fecha en Ajustes → Lo básico → "tu cumpleaños".
// · la semana anterior, Inicio muestra cuántos días faltan
// · ese día: fuegos artificiales y un saludo al abrir Petalwave, y un regalo para abrir:
//   - un tema exclusivo "cumple ✦" que queda para siempre en tus temas
//   - "el mix de tu cumple": tus canciones más escuchadas del año y tus ♥, mezcladas
// No sale de tu equipo: la fecha se guarda en tus preferencias, como el resto de los ajustes.
import { $, P, bus, toast, modal, esc, api } from './core.js';
import { D, T } from './data.js';
import { fireworks, sysNote } from './fiestas.js';

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAY = 86400000;
const GIFT_THEME = 'gift_cumple';

export const bday = () => { const b = P.get('bday'); return b && b.d >= 1 && b.d <= 31 && b.m >= 1 && b.m <= 12 ? b : null; };
const hi = (b) => (b.name ? ', ' + esc(b.name) : '');

// días que faltan para el próximo cumple (0 = hoy). El 29 de febrero se festeja el 28 en los años que no es bisiesto.
export function daysToBday(b = bday(), now = new Date()) {
  if (!b) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const at = (y) => { const last = new Date(y, b.m, 0).getDate(); return new Date(y, b.m - 1, Math.min(b.d, last)); };
  let next = at(now.getFullYear());
  if (next < today) next = at(now.getFullYear() + 1);
  return Math.round((next - today) / DAY);
}

// ---------- el regalo ----------
async function birthdayMix() {
  let top = [];
  try { top = ((await api.get('/api/stats?range=year')).topTracks || []).map((x) => x.id); } catch {}
  const liked = ((D.playlists.find((p) => p.id === 'liked') || {}).tracks || []).slice();
  for (let i = liked.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [liked[i], liked[j]] = [liked[j], liked[i]]; }
  // primero lo que más escuchaste en el año, después tus ♥ en otro orden cada vez
  return [...new Set([...top, ...liked])].filter((id) => T(id)).slice(0, 40);
}
async function giveTheme() {
  const { saveMyTheme } = await import('./theme.js');
  saveMyTheme(GIFT_THEME, 'cumple ✦', { ac: '#ff7eb6', sec: '#ffd166', bg: '#1b1030', fg: '#fff4fb', wall: '#c77dff', alpha: 0.62, petals: true });
}
export async function openGift() {
  const b = bday() || {};
  await giveTheme();
  const year = new Date().getFullYear();
  P.set('bdayGift', year);
  const r = await modal({
    title: `🎁 tu regalo de cumple${hi(b)}`,
    html: `<div class="bd-gift">
      <div class="bd-it"><b>🎨 un tema exclusivo: «cumple ✦»</b><span class="m">rosa, dorado y pétalos. Ya está en tus temas para siempre (ajustes → lo básico → tema).</span></div>
      <div class="bd-it"><b>🎶 el mix de tu cumple</b><span class="m">tus canciones más escuchadas del año y tus ♥, mezcladas para hoy.</span></div>
      <div class="m" style="margin-top:6px">gracias por escuchar con Petalwave 💜</div></div>`,
    actions: [{ label: 'después', value: null }, { label: '🎨 ponerme el tema', value: 'theme' }, { label: '▶ escuchar mi mix', value: 'mix', primary: true }],
  });
  if (r === 'theme' || r === 'mix') { const { setTheme } = await import('./theme.js'); if (r === 'theme') setTheme(GIFT_THEME); }
  if (r === 'mix') {
    const ids = await birthdayMix();
    if (!ids.length) return toast('todavía no tenés canciones para tu mix', { sub: 'escuchá un poco y tocá ♥ en las que te gustan', kind: 'warn' });
    const { playList } = await import('./player.js');
    playList(ids, 0);
    toast('🎂 sonando el mix de tu cumple', { ms: 2500 });
  }
}

// ---------- el cartel en Inicio ----------
function card() {
  const b = bday(), n = daysToBday(b);
  if (!b || P.get('bdayOn') === false || n === null || n > 7) return null;
  const el = document.createElement('div');
  el.className = 'fiestas-card bday' + (n === 0 ? ' today' : '');
  el.innerHTML = n === 0
    ? `<div class="fz-txt"><b class="fz-t">🎂 ¡feliz cumple${hi(b)}!</b><span class="fz-l">hoy es tu día · Petalwave te dejó un regalo</span></div>
       <div class="fz-act"><button type="button" class="cb" data-bd="gift">🎁 abrir mi regalo</button><button type="button" class="cb" data-bd="party">🎉 festejar</button></div>`
    : `<div class="fz-txt"><b class="fz-t">🎂 ${n === 1 ? '¡mañana es tu cumple!' : `faltan ${n} días para tu cumple`}</b><span class="fz-l">${n === 1 ? 'mañana hay regalo 🎁' : 'el ' + b.d + ' de ' + MONTHS[b.m - 1] + ' hay sorpresa 🎁'}</span></div>`;
  el.onclick = (e) => {
    const x = e.target.closest('[data-bd]'); if (!x) return;
    if (x.dataset.bd === 'gift') openGift();
    if (x.dataset.bd === 'party') fireworks(8000);
  };
  return el;
}
function paint() {
  const home = $('#homeBody'); if (!home) return;
  const old = home.querySelector('.fiestas-card.bday'), fresh = card();
  if (!fresh) { if (old) old.remove(); return; }
  if (old) { if (old.textContent !== fresh.textContent) old.replaceWith(fresh); return; }
  const fz = home.querySelector('.fiestas-card:not(.bday)');
  if (fz) fz.after(fresh); else home.prepend(fresh);
}

// ---------- el día del cumple ----------
function celebrate() {
  const b = bday(); if (!b || P.get('bdayOn') === false || daysToBday(b) !== 0) return;
  const year = new Date().getFullYear();
  if (P.get('bdayHi') === year) return;
  P.set('bdayHi', year);
  setTimeout(() => {
    fireworks(10000);
    toast(`🎂 ¡feliz cumple${b.name ? ', ' + b.name : ''}!`, { sub: 'Petalwave te dejó un regalo en Inicio 🎁', ms: 9000 });
    sysNote(`🎂 ¡feliz cumple${b.name ? ', ' + b.name : ''}!`, 'Petalwave te dejó un regalo 🎁');
  }, 3000);
}

let timer = 0;
export function initCumple() {
  const home = $('#homeBody');
  if (home) new MutationObserver(() => { if (!home.querySelector('.fiestas-card.bday') && card()) paint(); }).observe(home, { childList: true });
  bus.on('prefs', (k) => { if (!k || String(k).startsWith('bday')) { paint(); celebrate(); } });
  const loop = () => { paint(); celebrate(); clearTimeout(timer); const n = new Date(); timer = setTimeout(loop, (60 - n.getMinutes()) * 60000 - n.getSeconds() * 1000 + 500); };
  loop();
}
