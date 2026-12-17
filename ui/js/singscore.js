// 🎙 puntaje de karaoke: el micrófono escucha qué nota cantás y la compara con las notas que suenan en la canción.
// Cada 0,1 s: la nota de tu voz (autocorrelación) contra las 3 notas más fuertes de la música (su "croma").
// Cantar al azar acierta ~1 de cada 4 veces, así que eso vale 0 puntos y acertar 3 de cada 4 vale 100.
// Todo pasa en tu equipo: el sonido del micrófono no se guarda ni se manda a ningún lado.
// Mejor con auriculares: si la música sale por el parlante, el micrófono la escucha y suma de más.
import { bus, toast } from './core.js';
import { engine } from './audio.js';
import { current } from './player.js';

const S = { on: false, stream: null, src: null, an: null, timer: 0, frames: 0, voiced: 0, hits: 0, title: '' };
export const singing = () => S.on;
export const liveScore = () => score();

function score() {
  if (S.voiced < 10) return 0;
  const r = S.hits / S.voiced;
  return Math.round(Math.max(0, Math.min(1, (r - 0.25) / 0.5)) * 100);
}

// nota de la voz: autocorrelación entre 80 y 1000 Hz; null si es silencio o ruido
function voicePitch(buf, rate) {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  if (Math.sqrt(rms / buf.length) < 0.015) return null;
  const minLag = Math.floor(rate / 1000), maxLag = Math.floor(rate / 80), n = buf.length - maxLag;
  let best = 0, bestLag = 0, e0 = 0;
  for (let i = 0; i < n; i++) e0 += buf[i] * buf[i];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0, e1 = 0;
    for (let i = 0; i < n; i++) { c += buf[i] * buf[i + lag]; e1 += buf[i + lag] * buf[i + lag]; }
    const v = c / Math.sqrt(e0 * e1 || 1);
    if (v > best) { best = v; bestLag = lag; }
  }
  return best > 0.75 && bestLag ? rate / bestLag : null;
}
const pitchClass = (f) => ((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12;

// las 3 notas más fuertes de la música entre 180 y 2000 Hz. Solo cuentan los picos (y su frecuencia se afina entre
// cuadros vecinos): si no, una nota "derrama" energía en las de al lado y cualquier cosa daba bien
const fbuf = new Float32Array(1024);
function musicNotes() {
  const a = engine.analyser; if (!a) return null;
  const data = fbuf.length === a.frequencyBinCount ? fbuf : new Float32Array(a.frequencyBinCount);
  a.getFloatFrequencyData(data);
  const hz = engine.ctx.sampleRate / a.fftSize, chroma = new Array(12).fill(0);
  for (let i = Math.max(2, Math.ceil(180 / hz)); i < Math.min(data.length - 1, 2000 / hz); i++) {
    const l = data[i - 1], c = data[i], r = data[i + 1];
    if (!(c > l && c >= r) || c < -85) continue;
    const off = 0.5 * (l - r) / (l - 2 * c + r || 1);
    chroma[pitchClass((i + off) * hz)] += Math.pow(10, c / 20);
  }
  const top = chroma.map((v, i) => [v, i]).filter((x) => x[0] > 0).sort((x, y) => y[0] - x[0]);
  if (!top.length) return null;
  return top.filter((x) => x[0] >= top[0][0] * 0.25).slice(0, 3).map((x) => x[1]);   // solo las que se escuchan de verdad
}

function tick() {
  if (engine.paused) return;
  S.frames++;
  const tb = new Float32Array(S.an.fftSize);
  S.an.getFloatTimeDomainData(tb);
  const f = voicePitch(tb, engine.ctx.sampleRate);
  if (f == null) return;
  const notes = musicNotes();
  if (!notes) return;
  S.voiced++;
  if (notes.includes(pitchClass(f))) S.hits++;
  if (S.voiced % 10 === 0) bus.emit('sing', score());
}

export async function startSinging() {
  if (S.on) return true;
  if (!S.ready) { S.ready = true; initSing(); }
  if (!engine.ctx || !engine.analyser) { toast('poné una canción primero', { ms: 2000 }); return false; }
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true }, video: false });
  } catch (e) {
    toast('no pude usar el micrófono', { sub: e.name === 'NotAllowedError' ? 'dale permiso a Petalwave para usar el micrófono' : e.message, kind: 'warn', ms: 4000 });
    return false;
  }
  S.src = engine.ctx.createMediaStreamSource(S.stream);
  S.an = engine.ctx.createAnalyser(); S.an.fftSize = 2048;
  S.src.connect(S.an);   // solo se escucha: no va a los parlantes
  Object.assign(S, { on: true, frames: 0, voiced: 0, hits: 0, title: (current() || {}).title || '' });
  S.timer = setInterval(tick, 100);
  toast('🎙 cantá: te doy puntos al final de la canción', { sub: 'mejor con auriculares', ms: 2600 });
  bus.emit('sing', 0);
  return true;
}

export async function stopSinging(show = true) {
  if (!S.on) return;
  clearInterval(S.timer);
  try { S.src.disconnect(); } catch {}
  for (const t of S.stream.getTracks()) t.stop();
  S.on = false;
  bus.emit('sing', null);
  if (show) report();
}
// el resultado de la canción que se cantó
async function report() {
  const pts = score(), title = S.title, enough = S.voiced >= 30;
  if (!enough) return toast('🎙 casi no te escuché cantar', { sub: 'acercate al micrófono y probá de nuevo', ms: 3000 });
  const stars = '★'.repeat(Math.max(1, Math.round(pts / 20))) + '☆'.repeat(5 - Math.max(1, Math.round(pts / 20)));
  const msg = pts >= 85 ? '¡una estrella! 🌟' : pts >= 65 ? 'muy bien 🎶' : pts >= 40 ? 'bien, seguí practicando' : 'a calentar la voz 😅';
  const { inParty, sayInParty } = await import('./party.js');
  toast(`🎙 ${pts} puntos ${stars}`, {
    sub: `${title ? '«' + title + '» · ' : ''}${msg}`, ms: 6000,
    ...(inParty() ? { action: { label: 'contarle a la sala', fn: () => sayInParty(`🎙 saqué ${pts} puntos cantando${title ? ' «' + title + '»' : ''} ${stars}`) } } : {}),
  });
}

export function initSing() {
  // al cambiar de canción se cierra el puntaje de la anterior
  // al cambiar de canción: el puntaje de la que terminó y se sigue escuchando para la nueva
  let last = null;
  bus.on('np', (t) => {
    const id = t && t.id;
    if (S.on && last && id && id !== last) {
      report();
      Object.assign(S, { frames: 0, voiced: 0, hits: 0, title: t.title || '' });
      bus.emit('sing', 0);
    }
    last = id;
  });
}
