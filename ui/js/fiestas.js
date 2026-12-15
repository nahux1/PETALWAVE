// fiestas: Navidad (del 8 al 25 de diciembre) y Año Nuevo (del 26 de diciembre al 6 de enero).
// · nieve suave que cae sobre la app, solo el 24-25 y el 31-1 (no se puede tocar, no tapa nada; se apaga con
//   "máximo rendimiento", sin animaciones o si el sistema pide menos movimiento)
// · un cartel en Inicio con la cuenta regresiva, música para la ocasión y "tu año en Petalwave"
// · el 31 a la noche, cuenta regresiva en segundos; a las 00:00 fuegos artificiales y "¡feliz año!"
// Se apaga en Ajustes → Apariencia → "decoración de fiestas".
import { $, P, bus, toast, host } from './core.js';

const DAY = 86400000;
export function season(d = new Date()) {
  const m = d.getMonth(), day = d.getDate();
  if (m === 11 && day >= 8 && day <= 25) return 'xmas';
  if ((m === 11 && day >= 26) || (m === 0 && day <= 6)) return 'ny';
  if (m === 1 && day >= 7 && day <= 14) return 'love';   // San Valentín: la semana antes y el 14
  return null;
}
const enabled = () => P.get('fiestas') !== false;
// la nieve, solo en los dos días especiales: Navidad (24 y 25) y Año Nuevo (31 y 1). El resto de la temporada, solo el cartel
export function specialDay(d = new Date()) {
  const m = d.getMonth(), day = d.getDate();
  if (m === 11 && (day === 24 || day === 25)) return 'xmas';
  if ((m === 11 && day === 31) || (m === 0 && day === 1)) return 'ny';
  if (m === 1 && day === 14) return 'love';   // el 14 de febrero caen corazones en vez de nieve
  return null;
}
// la sala de Juntos puede pedir nieve (fondo sincronizado del anfitrión en un día especial)
let roomSnow = false;
export function setRoomSnow(on) { roomSnow = !!on; apply(); }
const calm = () => document.body.classList.contains('noanim') || document.body.classList.contains('perf-max') || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- nieve ----------
// Pensada para celulares Android y PCs con Windows modestas: pocos copos en el celular, nitidez limitada
// (en pantallas 3x dibujaba 9 veces más píxeles sin que se note), 30 cuadros por segundo en Android
// y nada de trabajo con la app en segundo plano.
const isAndroid = !!window.PetalwaveNative;
const dprCap = () => Math.min(devicePixelRatio || 1, isAndroid ? 1.25 : 1.5);
let snow = null;
function startSnow() {
  if (snow || calm()) return;
  const hearts = specialDay() === 'love';
  const cv = document.createElement('canvas');
  cv.id = 'fxSnow'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d', { alpha: true, desynchronized: true });
  const lite = isAndroid || document.body.classList.contains('perf-eq');
  const many = Math.round((lite ? 34 : 70) * Math.min(1, (innerWidth * innerHeight) / (1280 * 720) + 0.35));
  const minGap = isAndroid ? 1000 / 30 - 2 : 0;
  let W = 0, H = 0, flakes = [], raf = 0, last = 0, drawn = 0;
  const size = () => { const r = dprCap(); W = innerWidth; H = innerHeight; cv.width = Math.round(W * r); cv.height = Math.round(H * r); ctx.setTransform(r, 0, 0, r, 0, 0); };
  const flake = (top) => ({ x: Math.random() * W, y: top ? -10 : Math.random() * H, r: 1 + Math.random() * 2.4, v: 18 + Math.random() * 34, w: Math.random() * Math.PI * 2, o: 0.35 + Math.random() * 0.5 });
  size(); flakes = Array.from({ length: many }, () => flake(false));
  const tick = (t) => {
    raf = requestAnimationFrame(tick);
    if (t - drawn < minGap) return;
    drawn = t;
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = hearts ? '#ff6b8b' : '#fff';
    for (const f of flakes) {
      f.y += f.v * dt; f.w += dt * 0.9; f.x += Math.sin(f.w) * 12 * dt;
      if (f.y > H + 6) Object.assign(f, flake(true));
      ctx.globalAlpha = f.o; ctx.beginPath();
      if (hearts) { const r = f.r * 2.2, x = f.x, y = f.y; ctx.moveTo(x, y + r * 0.35); ctx.bezierCurveTo(x - r, y - r * 0.45, x - r * 0.45, y - r * 1.1, x, y - r * 0.4); ctx.bezierCurveTo(x + r * 0.45, y - r * 1.1, x + r, y - r * 0.45, x, y + r * 0.35); }
      else ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  // en segundo plano (minimizado, bandeja, otra app en el celular) no se dibuja nada
  const vis = () => { cancelAnimationFrame(raf); last = 0; if (!document.hidden) raf = requestAnimationFrame(tick); };
  vis();
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', vis);
  snow = { stop: () => { cancelAnimationFrame(raf); removeEventListener('resize', size); document.removeEventListener('visibilitychange', vis); cv.remove(); snow = null; } };
}
const stopSnow = () => snow && snow.stop();

// saludo también como notificación de Windows si Petalwave está minimizado o en la bandeja
export function sysNote(title, body) {
  if (host.native && (document.hidden || !document.hasFocus())) host.send('notify:' + title + '\n' + (body || ''));
}

// ---------- fuegos artificiales ----------
export function fireworks(ms = 12000) {
  if (calm()) return;
  // con la app minimizada no se verían: esperar a que vuelva (hasta 15 minutos)
  if (document.hidden) {
    const t0 = Date.now(), back = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', back); if (Date.now() - t0 < 900000) fireworks(ms); };
    document.addEventListener('visibilitychange', back);
    return;
  }
  const cv = document.createElement('canvas');
  cv.id = 'fxFire'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d'), r = dprCap();
  const W = innerWidth, H = innerHeight; cv.width = Math.round(W * r); cv.height = Math.round(H * r); ctx.setTransform(r, 0, 0, r, 0, 0);
  const css = getComputedStyle(document.body);
  const cols = ['--ac', '--ac2', '--sec', '--warn'].map((k) => css.getPropertyValue(k).trim()).filter(Boolean).concat(['#ffd166', '#ffffff', '#ff5d8f']);
  const parts = [], end = performance.now() + ms;
  let next = 0, last = 0;
  const burst = () => {
    const x = W * (0.15 + Math.random() * 0.7), y = H * (0.12 + Math.random() * 0.4), c = cols[(Math.random() * cols.length) | 0], n = (isAndroid ? 40 : 60) + ((Math.random() * (isAndroid ? 20 : 40)) | 0);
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
    return { title: '🎄 ¡feliz Navidad!', line: 'que la pases lindo · mañana arranca la cuenta regresiva al año nuevo' };
  }
  if (s === 'ny') {
    if (now.getMonth() === 11) {
      const y = now.getFullYear() + 1, left = new Date(y, 0, 1) - now;
      if (left <= 3600000) { const sec = Math.ceil(left / 1000); return { title: `🥂 ¡casi ${y}!`, line: `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`, big: true }; }
      const d = Math.floor(left / DAY), h = Math.floor((left % DAY) / 3600000), m = Math.floor((left % 3600000) / 60000);
      return { title: now.getDate() === 31 ? '🥂 última noche del año' : `🥂 cuenta regresiva al ${y}`, line: `${d ? d + ' d ' : ''}${h} h ${pad(m)} min`, big: true };
    }
    return { title: `🎆 ¡feliz ${now.getFullYear()}!`, line: 'que este año suene lindo' };
  }
  if (s === 'love') {
    const days = 14 - now.getDate();
    if (days > 1) return { title: '💘 se viene San Valentín', line: `faltan ${days} días · preparale una dedicatoria con su canción` };
    if (days === 1) return { title: '💘 mañana es San Valentín', line: 'una carta con una canción, que le llegue a la mañana' };
    return { title: '💘 feliz San Valentín', line: 'dedicale una canción a quien quieras: le llega como carta' };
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
      ${s === 'love' ? '<button type="button" class="go" data-fz="love">💌 dedicar una canción</button>' : ''}
      <button type="button" class="cb" data-fz="music">${s === 'xmas' ? '🎶 música navideña' : s === 'love' ? '🎶 canciones de amor' : '🎶 música para recibir el año'}</button>
      ${s === 'love' ? '' : '<button type="button" class="cb" data-fz="year">✨ tu año en Petalwave</button>'}
      <button type="button" class="cb fz-x" data-fz="off" title="sacar la decoración de fiestas (se vuelve a poner en Ajustes → Apariencia)">✕</button>
    </div>`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-fz]'); if (!b) return;
    const a = b.dataset.fz;
    if (a === 'year') return import('./wrapped.js').then((m) => m.showYear());
    if (a === 'love') return import('./gifts.js').then((m) => m.sendGift({ kind: 'love' }));
    if (a === 'off') { P.set('fiestas', false); bus.emit('prefs', 'fiestas'); toast('decoración de fiestas apagada', { sub: 'se vuelve a poner en ajustes → apariencia', ms: 3500 }); return; }
    if (a === 'music') {
      const g = await import('./gsearch.js'); g.open();
      const inp = $('#gsQ'); if (inp) { inp.value = s === 'xmas' ? 'música navideña' : s === 'love' ? 'canciones de amor romanticas' : 'canciones año nuevo fiesta'; inp.dispatchEvent(new Event('input')); }
    }
  };
  return el;
}
function paintBanner() {
  const home = $('#homeBody'); if (!home) return;
  const old = home.querySelector('.fiestas-card:not(.bday)');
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
  if ((s && specialDay()) || (roomSnow && specialDay())) startSnow(); else stopSnow();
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
    bus.emit('fiestas:ny', y);   // la sala de Juntos los comparte
    toast(`🎆 ¡feliz ${y}!`, { sub: 'gracias por escuchar con Petalwave', ms: 9000 });
    sysNote(`🎆 ¡feliz ${y}!`, 'gracias por escuchar con Petalwave');
  }
  // a las 00:00 del 25 de diciembre: fuegos (en Argentina la Navidad se recibe a medianoche)
  if (enabled() && now.getMonth() === 11 && now.getDate() === 25 && now.getHours() === 0 && now.getMinutes() < 10 && P.get('fiestasXmas') !== y) {
    P.set('fiestasXmas', y);
    fireworks(12000);
    toast('🎄 ¡feliz Navidad!', { sub: 'que la pases lindo', ms: 9000 });
    sysNote('🎄 ¡feliz Navidad!', 'que la pases lindo');
  }
  // la última hora de la cuenta regresiva se mueve de a un segundo; el resto, de a uno por minuto
  const left = new Date(y + 1, 0, 1) - now;
  clearTimeout(timer);
  timer = setTimeout(tick, now.getMonth() === 11 && now.getDate() === 31 && left < 3600000 ? 1000 - now.getMilliseconds() : 60000 - now.getSeconds() * 1000);
}

export function initFiestas() {
  const home = $('#homeBody');
  if (home && !homeObs) { homeObs = new MutationObserver(() => { if (enabled() && season() && !home.querySelector('.fiestas-card:not(.bday)')) paintBanner(); }); homeObs.observe(home, { childList: true }); }
  bus.on('prefs', () => { stopSnow(); apply(); });
  bus.on('perf', () => { stopSnow(); apply(); });
  tick();
  // saludo una vez por temporada
  const s = season(), key = s && s + new Date().getFullYear() + (s === 'ny' && new Date().getMonth() === 0 ? '-' : '');
  if (s && enabled() && P.get('fiestasHi') !== key) setTimeout(() => {
    P.set('fiestasHi', key);
    toast(s === 'xmas' ? '🎄 Petalwave se vistió de fiesta' : s === 'love' ? '💘 se viene San Valentín' : '🥂 Petalwave te desea un feliz año nuevo', { sub: s === 'love' ? 'dedicale una canción a quien quieras: le llega como carta 💌 · se apaga en ajustes → apariencia' : 'cuenta regresiva, música para la ocasión y nieve el 24-25 y el 31-1 · se apaga en ajustes → apariencia', ms: 7000 });
  }, 4000);
}
