// fiestas: Navidad (del 8 al 30 de diciembre) y Año Nuevo (del 31 de diciembre al 6 de enero).
// · nieve suave que cae sobre la app (no se puede tocar, no tapa nada; se apaga con "máximo rendimiento",
//   sin animaciones o si el sistema pide menos movimiento)
// · un cartel en Inicio con la cuenta regresiva, música para la ocasión y "tu año en Petalwave"
// · el 31 a la noche, cuenta regresiva en segundos; a las 00:00 fuegos artificiales y "¡feliz año!"
// Se apaga en Ajustes → Apariencia → "decoración de fiestas".
import { $, P, bus, toast } from './core.js';

const DAY = 86400000;
export function season(d = new Date()) {
  const m = d.getMonth(), day = d.getDate();
  if (m === 11 && day >= 8 && day <= 30) return 'xmas';
  if ((m === 11 && day === 31) || (m === 0 && day <= 6)) return 'ny';
  return null;
}
const enabled = () => P.get('fiestas') !== false;
const calm = () => document.body.classList.contains('noanim') || document.body.classList.contains('perf-max') || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- nieve ----------
let snow = null;
function startSnow() {
  if (snow || calm()) return;
  const cv = document.createElement('canvas');
  cv.id = 'fxSnow'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  const many = document.body.classList.contains('perf-eq') ? 35 : 70;
  let W = 0, H = 0, flakes = [], raf = 0, last = 0;
  const size = () => { const r = devicePixelRatio || 1; W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; ctx.setTransform(r, 0, 0, r, 0, 0); };
  const flake = (top) => ({ x: Math.random() * W, y: top ? -10 : Math.random() * H, r: 1 + Math.random() * 2.4, v: 18 + Math.random() * 34, w: Math.random() * Math.PI * 2, o: 0.35 + Math.random() * 0.5 });
  size(); flakes = Array.from({ length: many }, () => flake(false));
  const tick = (t) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    if (document.hidden) return;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (const f of flakes) {
      f.y += f.v * dt; f.w += dt * 0.9; f.x += Math.sin(f.w) * 12 * dt;
      if (f.y > H + 6) Object.assign(f, flake(true));
      ctx.globalAlpha = f.o; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
  };
  raf = requestAnimationFrame(tick);
  addEventListener('resize', size);
  snow = { stop: () => { cancelAnimationFrame(raf); removeEventListener('resize', size); cv.remove(); snow = null; } };
}
const stopSnow = () => snow && snow.stop();

// ---------- fuegos artificiales ----------
export function fireworks(ms = 12000) {
  if (calm()) return;
  const cv = document.createElement('canvas');
  cv.id = 'fxFire'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d'), r = devicePixelRatio || 1;
  const W = innerWidth, H = innerHeight; cv.width = W * r; cv.height = H * r; ctx.setTransform(r, 0, 0, r, 0, 0);
  const css = getComputedStyle(document.body);
  const cols = ['--ac', '--ac2', '--sec', '--warn'].map((k) => css.getPropertyValue(k).trim()).filter(Boolean).concat(['#ffd166', '#ffffff', '#ff5d8f']);
  const parts = [], end = performance.now() + ms;
  let next = 0, last = 0;
  const burst = () => {
    const x = W * (0.15 + Math.random() * 0.7), y = H * (0.12 + Math.random() * 0.4), c = cols[(Math.random() * cols.length) | 0], n = 60 + ((Math.random() * 40) | 0);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, s = 90 + Math.random() * 170; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, c }); }
  };
  const tick = (t) => {
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    if (t < end && t > next) { burst(); next = t + 350 + Math.random() * 600; }
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vx *= 0.985; p.vy = p.vy * 0.985 + 90 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.55;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = p.life; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    if (t < end || parts.length) requestAnimationFrame(tick); else cv.remove();
  };
  requestAnimationFrame(tick);
}

// ---------- cartel en Inicio ----------
const pad = (n) => String(n).padStart(2, '0');
export function countdown(now = new Date()) {
  const s = season(now);
  if (s === 'xmas') {
    const xmas = new Date(now.getFullYear(), 11, 25);
    const days = Math.ceil((xmas - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
    if (days > 1) return { title: '🎄 felices fiestas', line: `faltan ${days} días para Navidad` };
    if (days === 1) return { title: '🎄 ¡mañana es Navidad!', line: 'esta noche es Nochebuena' };
    if (days === 0) return { title: '🎄 ¡feliz Navidad!', line: 'que la pases lindo' };
    const ny = new Date(now.getFullYear() + 1, 0, 1);
    return { title: '✨ se viene el año nuevo', line: `faltan ${Math.ceil((ny - now) / DAY)} días para el ${now.getFullYear() + 1}` };
  }
  if (s === 'ny') {
    if (now.getMonth() === 11) {
      const ny = new Date(now.getFullYear() + 1, 0, 1), left = ny - now;
      if (left <= 3600000) { const sec = Math.ceil(left / 1000); return { title: '🥂 cuenta regresiva', line: `${pad(Math.floor(sec / 60))}:${pad(sec % 60)} para el ${now.getFullYear() + 1}`, big: true }; }
      return { title: '🥂 última noche del año', line: `faltan ${Math.floor(left / 3600000)} h ${Math.floor((left % 3600000) / 60000)} min para el ${now.getFullYear() + 1}` };
    }
    return { title: `🎆 ¡feliz ${now.getFullYear()}!`, line: 'que este año suene lindo' };
  }
  return null;
}

function banner() {
  const c = countdown(); if (!c) return null;
  const s = season();
  const el = document.createElement('div');
  el.className = 'fiestas-card ' + s + (c.big ? ' big' : '');
  el.innerHTML = `<div class="fz-txt"><b class="fz-t">${c.title}</b><span class="fz-l">${c.line}</span></div>
    <div class="fz-act">
      <button type="button" class="cb" data-fz="music">${s === 'xmas' ? '🎶 música navideña' : '🎶 música para recibir el año'}</button>
      <button type="button" class="cb" data-fz="year">✨ tu año en Petalwave</button>
      <button type="button" class="cb fz-x" data-fz="off" title="sacar la decoración de fiestas (se vuelve a poner en Ajustes → Apariencia)">✕</button>
    </div>`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-fz]'); if (!b) return;
    const a = b.dataset.fz;
    if (a === 'year') return import('./wrapped.js').then((m) => m.showYear());
    if (a === 'off') { P.set('fiestas', false); bus.emit('prefs', 'fiestas'); toast('decoración de fiestas apagada', { sub: 'se vuelve a poner en ajustes → apariencia', ms: 3500 }); return; }
    if (a === 'music') {
      const g = await import('./gsearch.js'); g.open();
      const inp = $('#gsQ'); if (inp) { inp.value = s === 'xmas' ? 'música navideña' : 'canciones año nuevo fiesta'; inp.dispatchEvent(new Event('input')); }
    }
  };
  return el;
}
function paintBanner() {
  const home = $('#homeBody'); if (!home) return;
  const old = home.querySelector('.fiestas-card');
  if (!enabled() || !season()) { if (old) old.remove(); return; }
  const fresh = banner(); if (!fresh) return;
  if (old) { if (old.querySelector('.fz-t').textContent !== fresh.querySelector('.fz-t').textContent || old.querySelector('.fz-l').textContent !== fresh.querySelector('.fz-l').textContent) old.replaceWith(fresh); }
  else home.prepend(fresh);
}

// ---------- todo junto ----------
let timer = 0, homeObs = null;
function apply() {
  const s = enabled() ? season() : null;
  document.body.classList.toggle('fiestas', !!s);
  document.body.dataset.fiestas = s || '';
  if (s) startSnow(); else stopSnow();
  paintBanner();
}
function tick() {
  apply();
  const now = new Date();
  // a las 00:00 del 1 de enero: fuegos y saludo (una vez por año)
  const y = now.getFullYear();
  if (enabled() && now.getMonth() === 0 && now.getDate() === 1 && now.getHours() === 0 && now.getMinutes() < 10 && P.get('fiestasNy') !== y) {
    P.set('fiestasNy', y);
    fireworks(15000);
    toast(`🎆 ¡feliz ${y}!`, { sub: 'gracias por escuchar con Petalwave', ms: 9000 });
  }
  // a las 00:00 del 25 de diciembre: fuegos (en Argentina la Navidad se recibe a medianoche)
  if (enabled() && now.getMonth() === 11 && now.getDate() === 25 && now.getHours() === 0 && now.getMinutes() < 10 && P.get('fiestasXmas') !== y) {
    P.set('fiestasXmas', y);
    fireworks(12000);
    toast('🎄 ¡feliz Navidad!', { sub: 'que la pases lindo', ms: 9000 });
  }
  // la última hora de la cuenta regresiva se mueve de a un segundo; el resto, de a uno por minuto
  const left = new Date(y + 1, 0, 1) - now;
  clearTimeout(timer);
  timer = setTimeout(tick, now.getMonth() === 11 && now.getDate() === 31 && left < 3600000 ? 1000 - now.getMilliseconds() : 60000 - now.getSeconds() * 1000);
}

export function initFiestas() {
  const home = $('#homeBody');
  if (home && !homeObs) { homeObs = new MutationObserver(() => { if (enabled() && season() && !home.querySelector('.fiestas-card')) paintBanner(); }); homeObs.observe(home, { childList: true }); }
  bus.on('prefs', () => { stopSnow(); apply(); });
  bus.on('perf', () => { stopSnow(); apply(); });
  tick();
  // saludo una vez por temporada
  const s = season(), key = s && s + new Date().getFullYear() + (s === 'ny' && new Date().getMonth() === 0 ? '-' : '');
  if (s && enabled() && P.get('fiestasHi') !== key) setTimeout(() => {
    P.set('fiestasHi', key);
    toast(s === 'xmas' ? '🎄 Petalwave se vistió de fiesta' : '🥂 Petalwave te desea un feliz año nuevo', { sub: 'nieve, cuenta regresiva y música para la ocasión · se apaga en ajustes → apariencia', ms: 7000 });
  }, 4000);
}
