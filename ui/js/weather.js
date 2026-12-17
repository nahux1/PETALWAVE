// música según el clima y la hora: si llueve, algo tranquilo; con sol a la tarde, energía; de noche, relajado.
// Es opcional: escribís tu ciudad una vez (no se usa el GPS) y Petalwave le pregunta el clima a open-meteo.com
// (gratis, sin cuenta). Solo se manda el nombre de la ciudad al buscarla y después sus coordenadas, cada 30 minutos
// como mucho. Nada más sale de tu equipo.
import { P, toast, modal, esc } from './core.js';
import { MOODS, recsMood } from './taste.js';
import { addCard, card, paintCards } from './homecards.js';

const TTL = 30 * 60e3;
let wx = null, wxAt = 0, busy = false;

// código de clima de open-meteo (WMO) → cómo está el día
function sky(code) {
  if ([95, 96, 99].includes(code)) return { k: 'tormenta', icon: '⛈️', mood: 'relajarte' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { k: 'lluvia', icon: '🌧', mood: 'relajarte' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { k: 'nieve', icon: '🌨', mood: 'relajarte' };
  if (code === 45 || code === 48) return { k: 'niebla', icon: '🌫️', mood: 'concentrarte' };
  if (code >= 2) return { k: 'nublado', icon: '☁️', mood: 'concentrarte' };
  return { k: 'despejado', icon: '☀️', mood: 'entrenar' };
}
// el clima propone y la hora termina de decidir
export function pick(w, now = new Date()) {
  // la hora en la ciudad: la que dio open-meteo, más lo que pasó desde entonces
  const h = w.hour != null ? (w.hour + Math.floor((now - (w.at || now)) / 36e5)) % 24 : now.getHours();
  const s = sky(w.code), night = !w.day || h >= 22 || h < 6;
  let mood = s.mood, why;
  if (night) { mood = 'relajarte'; why = s.k === 'lluvia' ? 'noche de lluvia' : 'de noche'; }
  else if (s.k === 'despejado' && w.temp >= 30) { mood = 'relajarte'; why = 'hace calor'; }
  else if (s.k === 'despejado') { mood = h >= 9 && h < 13 ? 'concentrarte' : 'entrenar'; why = 'día lindo'; }
  else why = s.k === 'lluvia' ? 'está lloviendo' : s.k === 'tormenta' ? 'hay tormenta' : s.k === 'nublado' ? 'está nublado' : s.k;
  return { mood, why, icon: night && s.k === 'despejado' ? '🌙' : s.icon };
}
async function load(force) {
  const c = P.get('wxCity'); if (!c || busy) return wx;
  if (!force && wx && Date.now() - wxAt < TTL) return wx;
  busy = true;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${(+c.lat).toFixed(2)}&longitude=${(+c.lon).toFixed(2)}&current=temperature_2m,weather_code,is_day&timezone=auto`);
    const j = await r.json();
    // la hora de la ciudad (no la del equipo): "2026-12-15T21:30" en su huso horario
    const hh = +String(j.current.time || '').slice(11, 13);
    wx = { code: +j.current.weather_code, temp: Math.round(+j.current.temperature_2m), day: !!j.current.is_day, hour: Number.isFinite(hh) ? hh : null, at: Date.now() }; wxAt = Date.now();
  } catch { /* sin internet: queda el último */ } finally { busy = false; }
  return wx;
}
export async function setCity() {
  const r = await modal({
    title: '🌦 música según el clima',
    html: `<p>Escribí tu ciudad y en Inicio te propongo música según el clima y la hora: si llueve, algo tranquilo; con sol, con más energía.</p>
      <p class="m">Se le pregunta el clima a open-meteo.com (gratis, sin cuenta). No se usa tu ubicación: solo la ciudad que escribas.</p>
      <div class="cfrow"><input id="wxQ" class="inp" style="flex:1" placeholder="Córdoba, Rosario, Montevideo…"><button class="cb" type="button" id="wxGo">buscar</button></div><div id="wxRes"></div>`,
    onOpen: (box) => {
      const q = box.querySelector('#wxQ'), res = box.querySelector('#wxRes');
      const go = async () => {
        const v = q.value.trim(); if (v.length < 2) return;
        res.innerHTML = '<span class="m">buscando…</span>';
        try {
          const j = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?count=5&language=es&name=' + encodeURIComponent(v))).json();
          const its = (j.results || []).slice(0, 5);
          res.innerHTML = its.length ? its.map((x, i) => `<button type="button" class="cb wxopt" data-i="${i}">${esc(x.name)}<span class="m"> · ${esc([x.admin1, x.country].filter(Boolean).join(', '))}</span></button>`).join('') : '<span class="m">no encontré esa ciudad</span>';
          res.onclick = (e) => { const b = e.target.closest('.wxopt'); if (!b) return; const x = its[+b.dataset.i]; box.dataset.city = JSON.stringify({ name: x.name, lat: x.latitude, lon: x.longitude }); res.querySelectorAll('.wxopt').forEach((y) => y.classList.toggle('on', y === b)); };
        } catch { res.innerHTML = '<span class="m">no se pudo buscar (¿hay internet?)</span>'; }
      };
      box.querySelector('#wxGo').onclick = go;
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } });
      q.setAttribute('data-noenter', '');
    },
    actions: [P.get('wxCity') ? { label: 'dejar de usar el clima', value: 'off' } : null, { label: 'cancelar', value: null }, { label: 'listo', primary: true, fn: (box) => (box.dataset.city ? JSON.parse(box.dataset.city) : (toast('buscá y elegí tu ciudad'), false)) }].filter(Boolean),
  });
  if (r === 'off') { P.set('wxCity', null); P.set('wxAsk', 'no'); wx = null; paintCards(); toast('listo: ya no uso el clima'); return; }
  if (!r || !r.name) return;
  P.set('wxCity', r); wx = null;
  await load(true); paintCards();
  toast('🌦 listo: música según el clima de ' + r.name);
}
function playMood(mood) {
  const ids = recsMood(mood).map((x) => x.id);
  if (ids.length >= 5) return import('./player.js').then((p) => p.playList(ids, 0, { shuffle: true }));
  import('./library.js').then((m) => { m.go({ type: 'mix', key: mood }); import('./core.js').then((c) => c.bus.emit('ws', 'music')); });
}
export function initWeather() {
  addCard('weather', () => {
    const c = P.get('wxCity');
    if (!c) {
      if (P.get('wxAsk') === 'no') return null;
      return card({ id: 'weather', cls: 'wx', icon: 'i-cloud', title: '🌦 ¿música según el clima?', line: 'si llueve algo tranquilo, con sol más energía · solo con tu ciudad', actions: [{ label: 'elegir mi ciudad', primary: true, fn: setCity }, { label: 'no, gracias', fn: () => { P.set('wxAsk', 'no'); paintCards(); } }] });
    }
    if (!wx) { load().then((w) => w && paintCards()); return null; }
    const p = pick(wx), m = MOODS[p.mood];
    return card({ id: 'weather', cls: 'wx', icon: 'i-cloud', title: `${p.icon} ${wx.temp}° en ${c.name} · ${p.why}`, line: `te propongo música ${m ? m.name : ''}`, actions: [{ label: '▶ ' + (m ? m.name : 'escuchar'), primary: true, fn: () => playMood(p.mood) }, { label: 'cambiar ciudad', fn: setCity }] });
  });
  setInterval(() => { if (P.get('wxCity')) load(true).then(() => paintCards()); }, TTL);
}
