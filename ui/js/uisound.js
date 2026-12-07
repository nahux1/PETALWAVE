// sonidos de la interfaz (propios de Petalwave, con Web Audio, sin archivos):
// - "tab": un tic corto y suave al cambiar de pestaña; cada pestaña tiene su nota (escala pentatónica en re)
// - "arrow": un swish corto al tocar las flechas ‹ › (sube hacia la derecha, baja hacia la izquierda)
// Siguen el volumen del sonido ambiental y se apagan en ajustes → apariencia → sonidos de la interfaz.
import { P } from './core.js';

const NOTES = [587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.51];
const MULT = { bajo: 0.6, medio: 1, alto: 1.4 };
let ctx = null, out = null, noise = null, last = 0, played = 0;
export const uiSoundCount = () => played;   // para revisar desde la consola

function setup() {
  if (ctx) return true;
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return false;
  ctx = new C({ latencyHint: 'interactive' });
  out = ctx.createGain(); out.connect(ctx.destination);
  noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}

export function uiSound(kind, { i = 0, dir = 1 } = {}) {
  if (P.get('uiSounds') === false || document.hidden) return;
  const now = performance.now(); if (now - last < 40) return; last = now;   // dos clics juntos: uno solo
  if (!setup()) return;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  out.gain.value = MULT[P.get('ambientVol')] || 1;
  const t = ctx.currentTime + 0.005;
  played++;
  if (kind === 'tab') {
    const f = NOTES[((i % NOTES.length) + NOTES.length) % NOTES.length];
    for (const [mul, vol, dur] of [[1, 0.075, 0.2], [2.01, 0.02, 0.11]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f * mul;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
    }
    // un clic chiquito arriba, para que se sienta el toque
    const n = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), ng = ctx.createGain(); n.buffer = noise; hp.type = 'highpass'; hp.frequency.value = 4500;
    ng.gain.setValueAtTime(0.03, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
    n.connect(hp); hp.connect(ng); ng.connect(out); n.start(t); n.stop(t + 0.03);
  } else if (kind === 'arrow') {
    const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = noise; bp.type = 'bandpass'; bp.Q.value = 1.4;
    const [a, b] = dir > 0 ? [700, 3200] : [3200, 700];
    bp.frequency.setValueAtTime(a, t); bp.frequency.exponentialRampToValueAtTime(b, t + 0.13);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.2);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(dir > 0 ? 660 : 880, t); o.frequency.exponentialRampToValueAtTime(dir > 0 ? 880 : 660, t + 0.1);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.03, t + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.16);
  }
}

// pestañas de adentro (YouTube Music, ajustes, lista de la biblioteca): mismo tic, con la nota según su lugar
export function initUiSound() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.tab, .cfgcats button, #lnav button[data-view], #lnav button[data-pl], #lnav button[data-mix], #lnav button[data-auto], #lnav button[data-ytm]');
    if (!b || b.classList.contains('on')) return;
    const sib = [...b.parentElement.children].filter((x) => x.tagName === 'BUTTON');
    uiSound('tab', { i: sib.indexOf(b) });
  }, true);
}
