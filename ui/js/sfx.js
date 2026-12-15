// efectos en vivo: slowed, slowed + reverb, sped up y nightcore a cualquier canción, sin buscar "la versión" de otro.
// - velocidad: el reproductor cambia la velocidad SIN conservar el tono (así suena el slowed de verdad: más grave)
// - reverb: una sala armada en el momento (respuesta al impulso generada), mezclada con la canción
// No se guarda nada en el archivo. No funciona con el motor nativo de Android, en Juntos como invitado ni en el
// modo DJ (que maneja la velocidad para los cruces).
import { $, P, bus, toast, esc } from './core.js';
import { engine } from './audio.js';

export const PRESETS = [
  { id: 'off', name: 'normal', rate: 1, wet: 0 },
  { id: 'slowed', name: 'slowed', rate: 0.85, wet: 0.18 },
  { id: 'slowrev', name: 'slowed + reverb', rate: 0.8, wet: 0.5 },
  { id: 'spedup', name: 'sped up', rate: 1.2, wet: 0 },
  { id: 'nightcore', name: 'nightcore', rate: 1.3, wet: 0.08 },
];
const cfg = () => ({ rate: 1, wet: 0, ...(P.get('sfx') || {}) });
let nodes = null, guestLock = false;

const usable = () => !engine.native && !P.get('dj') && !guestLock;
export const sfxOn = () => { const c = cfg(); return c.rate !== 1 || c.wet > 0; };

function impulse(ctx, sec = 2.8, decay = 3.2) {
  const len = Math.round(ctx.sampleRate * sec), buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}
// la reverb se mete una sola vez entre la mezcla y el resto de la cadena: mezcla → (seco + húmedo) → ecualizador…
function wire() {
  if (nodes || !engine.ctx || !engine.mix || !engine.pre) return !!nodes;
  const ctx = engine.ctx;
  const dry = ctx.createGain(), wet = ctx.createGain(), conv = ctx.createConvolver(), tone = ctx.createBiquadFilter();
  conv.buffer = impulse(ctx);
  tone.type = 'lowpass'; tone.frequency.value = 6500;   // la cola de la reverb más cálida, como en los slowed
  wet.gain.value = 0;
  try { engine.mix.disconnect(engine.pre); } catch { try { engine.mix.disconnect(); } catch {} }
  engine.mix.connect(dry); dry.connect(engine.pre);
  engine.mix.connect(conv); conv.connect(tone); tone.connect(wet); wet.connect(engine.pre);
  nodes = { dry, wet };
  return true;
}

export function applySfx() {
  const c = usable() ? cfg() : { rate: 1, wet: 0 };
  if (wire()) {
    const t = engine.ctx.currentTime;
    nodes.wet.gain.setTargetAtTime(c.wet * 0.9, t, 0.08);
    nodes.dry.gain.setTargetAtTime(1 - c.wet * 0.35, t, 0.08);
  }
  const el = engine.active && engine.active.el;
  if (el && !engine.native) {
    try { el.preservesPitch = c.rate === 1; el.playbackRate = c.rate; } catch {}
  }
  document.body.classList.toggle('sfx-on', sfxOn() && usable());
  const b = $('[data-act="sfx"]'); if (b) b.classList.toggle('on', sfxOn() && usable());
}
export function setSfx(c) {
  if (engine.native) return toast('los efectos no andan con el motor nativo de Android', { sub: 'ajustes → reproducción → motor nativo (apagalo para usarlos)', kind: 'warn' });
  if (P.get('dj')) return toast('los efectos no andan en el modo DJ', { sub: 'el modo DJ ya maneja la velocidad de los cruces', kind: 'warn' });
  P.set('sfx', { rate: Math.max(0.6, Math.min(1.5, +c.rate || 1)), wet: Math.max(0, Math.min(1, +c.wet || 0)) });
  applySfx();
}
// Juntos como invitado: la canción tiene que ir al mismo ritmo que la del anfitrión
export function lockSfx(on) { guestLock = !!on; applySfx(); }

// ---------- el panel ----------
export function openSfx(anchor) {
  const old = $('#sfxPop'); if (old) { old.remove(); return; }
  const c = cfg(), cur = PRESETS.find((p) => Math.abs(p.rate - c.rate) < 0.001 && Math.abs(p.wet - c.wet) < 0.001);
  const el = document.createElement('div');
  el.id = 'sfxPop'; el.className = 'pop sfxpop';
  el.innerHTML = `<b>efectos en vivo</b>
    <div class="sfxp">${PRESETS.map((p) => `<button type="button" class="cb${cur && cur.id === p.id ? ' on' : ''}" data-sfx="${p.id}">${esc(p.name)}</button>`).join('')}</div>
    <label class="sfxr"><span>velocidad <b id="sfxRv">${Math.round(c.rate * 100)}%</b></span><input type="range" id="sfxR" min="60" max="150" step="1" value="${Math.round(c.rate * 100)}"></label>
    <label class="sfxr"><span>reverb <b id="sfxWv">${Math.round(c.wet * 100)}%</b></span><input type="range" id="sfxW" min="0" max="100" step="1" value="${Math.round(c.wet * 100)}"></label>
    <div class="m">${!usable() ? (guestLock ? 'en Juntos como invitado la música va al ritmo del anfitrión' : 'no disponible ahora') : 'más lento = más grave, como los slowed · se aplica a todo lo que suene hasta que vuelvas a normal'}</div>`;
  document.body.appendChild(el);
  const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
  const w = Math.min(320, innerWidth - 16);
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left - w / 2)) + 'px';
  el.style.top = Math.max(8, r.top - el.offsetHeight - 8) + 'px';
  const paint = () => { const k = cfg(); el.querySelector('#sfxRv').textContent = Math.round(k.rate * 100) + '%'; el.querySelector('#sfxWv').textContent = Math.round(k.wet * 100) + '%'; el.querySelectorAll('[data-sfx]').forEach((b) => { const p = PRESETS.find((x) => x.id === b.dataset.sfx); b.classList.toggle('on', Math.abs(p.rate - k.rate) < 0.001 && Math.abs(p.wet - k.wet) < 0.001); }); };
  el.onclick = (e) => { const b = e.target.closest('[data-sfx]'); if (!b) return; const p = PRESETS.find((x) => x.id === b.dataset.sfx); setSfx(p); el.querySelector('#sfxR').value = Math.round(p.rate * 100); el.querySelector('#sfxW').value = Math.round(p.wet * 100); paint(); };
  el.querySelector('#sfxR').oninput = (e) => { setSfx({ ...cfg(), rate: e.target.value / 100 }); paint(); };
  el.querySelector('#sfxW').oninput = (e) => { setSfx({ ...cfg(), wet: e.target.value / 100 }); paint(); };
  const close = (e) => { if (!el.contains(e.target) && !e.target.closest('[data-act="sfx"]')) { el.remove(); removeEventListener('pointerdown', close, true); } };
  setTimeout(() => addEventListener('pointerdown', close, true), 0);
}

export function initSfx() {
  // cada canción nueva arranca en un reproductor distinto: volver a ponerle la velocidad
  for (const ev of ['np', 'eng:state']) bus.on(ev, () => setTimeout(applySfx, 30));
  bus.on('prefs', (k) => { if (k === 'dj') applySfx(); });
  applySfx();
}
