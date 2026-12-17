// 🎯 modo concentración: tandas de 25 minutos con música sin letra (instrumental, lofi, piano…) y 5 de descanso.
// Al terminar una tanda la música baja de a poco y queda en pausa, con un sonido suave; al terminar el descanso,
// otro sonido y sigue sola. Después de 4 tandas, un descanso largo de 15 minutos. Todo se ve en una pastilla abajo.
import { $, bus, toast } from './core.js';
import { engine } from './audio.js';
import * as player from './player.js';
import { recsMood, moodOnline } from './taste.js';

const WORK = 25, SHORT = 5, LONG = 15;
const F = { on: false, phase: 'work', round: 1, until: 0, timer: 0 };
export const focusOn = () => F.on;

// dos notas suaves (sin archivos): arriba para descansar, abajo para volver
function bell(up) {
  try {
    const ctx = engine.ctx || new AudioContext();
    const t = ctx.currentTime + 0.02;
    for (const [i, f] of (up ? [660, 880] : [880, 660]).entries()) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.28); g.gain.linearRampToValueAtTime(0.18, t + i * 0.28 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.28 + 1.4);
      o.connect(g); g.connect(ctx.destination); o.start(t + i * 0.28); o.stop(t + i * 0.28 + 1.5);
    }
  } catch {}
}

function pill() {
  let el = $('#focusPill');
  if (!F.on) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'focusPill';
    el.addEventListener('click', (e) => { if (e.target.closest('[data-f="stop"]')) stopFocus(); if (e.target.closest('[data-f="skip"]')) phaseEnd(); });
    document.body.appendChild(el);
  }
  const left = Math.max(0, F.until - Date.now()), m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  const label = F.phase === 'work' ? `🎯 tanda ${F.round}/4` : F.phase === 'long' ? '🌿 descanso largo' : '☕ descanso';
  el.className = F.phase === 'work' ? '' : 'rest';
  el.innerHTML = `<b>${label}</b><span>${m}:${String(s).padStart(2, '0')}</span><button type="button" data-f="skip" title="${F.phase === 'work' ? 'ir al descanso ya' : 'volver a la tanda ya'}">⏭</button><button type="button" data-f="stop" title="salir del modo concentración">✕</button>`;
}

async function music() {
  let ids = recsMood('concentrarte', 40).map((x) => x.id);
  if (ids.length < 8) ids = [...ids, ...(await moodOnline('concentrarte'))];
  if (ids.length) player.playList(ids, 0, { shuffle: true });
  else toast('no encontré música sin letra', { sub: 'sigue lo que estabas escuchando', kind: 'warn' });
}

function phaseEnd() {
  if (!F.on) return;
  if (F.phase === 'work') {
    F.phase = F.round % 4 === 0 ? 'long' : 'short';
    F.until = Date.now() + (F.phase === 'long' ? LONG : SHORT) * 60000;
    bell(true);
    if (!engine.paused) player.toggle();
    toast(F.phase === 'long' ? '🌿 4 tandas: descanso largo de 15 minutos' : '☕ descanso de 5 minutos', { sub: 'levantate, estirate, tomá agua', ms: 6000 });
  } else {
    F.round = F.phase === 'long' ? 1 : F.round + 1;
    F.phase = 'work';
    F.until = Date.now() + WORK * 60000;
    bell(false);
    if (engine.paused && player.current()) player.toggle();
    toast(`🎯 tanda ${F.round}: a concentrarse`, { ms: 3500 });
  }
  pill();
}

export async function startFocus() {
  if (F.on) return;
  Object.assign(F, { on: true, phase: 'work', round: 1, until: Date.now() + WORK * 60000 });
  F.timer = setInterval(() => { if (Date.now() >= F.until) phaseEnd(); else pill(); }, 1000);
  pill();
  toast('🎯 modo concentración', { sub: '25 minutos con música sin letra, después 5 de descanso', ms: 3500 });
  await music();
}
export function stopFocus() {
  if (!F.on) return;
  F.on = false; clearInterval(F.timer);
  pill();
  toast('modo concentración terminado');
}
export const toggleFocus = () => (F.on ? stopFocus() : startFocus());
bus.on('focus', toggleFocus);
