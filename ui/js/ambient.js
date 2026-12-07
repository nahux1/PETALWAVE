// sonido ambiental del menú: mientras no suena música, un colchón suave que "respira" (acordes largos que cambian
// despacio, un aire de fondo y cada tanto unas notitas brillantes con eco). Cuando ponés música se apaga con un fundido
// y vuelve solo un rato después de que la música termina o la pausás. Todo propio de Petalwave, hecho con Web Audio
// (sin archivos). Se apaga o se cambia el volumen en ajustes → apariencia; no suena con la app en segundo plano.
import { P, bus } from './core.js';
import { engine } from './audio.js';

const LEVELS = { bajo: 0.10, medio: 0.18, alto: 0.3 };
// cuatro acordes (re, do, si bemol, do) que se van turnando cada 24 s
const CHORDS = [
  [146.83, 220.0, 293.66, 329.63],
  [130.81, 196.0, 261.63, 329.63],
  [116.54, 174.61, 233.08, 293.66],
  [130.81, 196.0, 261.63, 392.0],
];
const SPARK = [587.33, 659.25, 880, 987.77, 1174.66, 1318.51];

let ctx = null, master = null, rv = null, voices = [], chordI = 0, chordT = 0, sparkT = 0, on = false, quietSince = 0, susT = 0;

function build() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return false;
  ctx = new C({ latencyHint: 'playback' });
  master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
  // eco largo y suave (respuesta de impulso hecha con ruido que se apaga)
  rv = ctx.createConvolver();
  const len = ctx.sampleRate * 4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5); }
  rv.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.55; rv.connect(wet); wet.connect(master);
  // filtro que abre y cierra muy despacio
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.4;
  const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.035; lfoG.gain.value = 380; lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
  const dry = ctx.createGain(); dry.gain.value = 0.6; lp.connect(dry); dry.connect(master); lp.connect(rv);
  // cuatro voces: cada una, dos osciladores un poco desafinados que "respiran" a su ritmo
  voices = CHORDS[0].map((f, i) => {
    const g = ctx.createGain(); g.gain.value = 0.045;
    const breath = ctx.createOscillator(), bg = ctx.createGain(); breath.frequency.value = 0.04 + i * 0.017; bg.gain.value = 0.025; breath.connect(bg); bg.connect(g.gain); breath.start();
    const a = ctx.createOscillator(), b = ctx.createOscillator(); a.type = 'sine'; b.type = 'triangle';
    a.frequency.value = f; b.frequency.value = f; b.detune.value = 6 + i * 2;
    a.connect(g); b.connect(g); g.connect(lp); a.start(); b.start();
    return { a, b };
  });
  // aire de fondo: ruido muy filtrado y bajito
  const nb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), nd = nb.getChannelData(0);
  let last = 0; for (let i = 0; i < nd.length; i++) { last = 0.98 * last + 0.02 * (Math.random() * 2 - 1); nd[i] = last * 3; }
  const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.6;
  const ng = ctx.createGain(); ng.gain.value = 0.05; ns.connect(bp); bp.connect(ng); ng.connect(rv); ns.start();
  return true;
}

function nextChord() {
  chordI = (chordI + 1) % CHORDS.length;
  const t = ctx.currentTime;
  CHORDS[chordI].forEach((f, i) => { const v = voices[i]; v.a.frequency.setTargetAtTime(f, t, 3); v.b.frequency.setTargetAtTime(f, t, 3); });
}
function sparkle() {
  const t = ctx.currentTime + 0.05;
  const n = 1 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const f = SPARK[Math.floor(Math.random() * SPARK.length)];
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f;
    const at = t + k * 0.22;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.05, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 2.8);
    o.connect(g); g.connect(rv); o.start(at); o.stop(at + 3);
  }
}

const level = () => LEVELS[P.get('ambientVol')] || LEVELS.medio;
function fadeTo(v, secs) { if (!ctx) return; const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.setTargetAtTime(v, t, Math.max(0.05, secs / 3)); }

function start() {
  if (on) return;
  if (!ctx && !build()) return;
  on = true;
  clearTimeout(susT);
  ctx.resume().catch(() => {});
  fadeTo(level(), 4);
  clearInterval(chordT); chordT = setInterval(nextChord, 24000);
  clearInterval(sparkT); sparkT = setInterval(() => { if (Math.random() < 0.6) sparkle(); }, 9000);
}
function stop(fast) {
  if (!on) return;
  on = false;
  clearInterval(chordT); clearInterval(sparkT);
  fadeTo(0, fast ? 0.5 : 1.5);
  clearTimeout(susT); susT = setTimeout(() => { if (!on && ctx) ctx.suspend().catch(() => {}); }, 3000);   // sin gastar batería
}

const musicPlaying = () => !!(engine.active && !engine.paused);
function check() {
  const want = P.get('ambient') !== false && !document.hidden;
  if (musicPlaying()) { quietSince = 0; return stop(true); }
  if (!quietSince) quietSince = Date.now();
  // vuelve 6 s después de que la música para (no apenas tocás pausa)
  if (want && Date.now() - quietSince > 6000) start(); else if (!want) stop(false);
}

export function initAmbient() {
  bus.on('eng:state', (s) => { if (s === 'play') { quietSince = 0; stop(true); } else check(); });
  bus.on('np', () => { quietSince = 0; stop(true); });
  bus.on('prefs', (k) => { if (k === 'ambient' || k === 'ambientVol') { if (on) fadeTo(level(), 1); check(); } });
  document.addEventListener('visibilitychange', () => (document.hidden ? stop(true) : check()));
  // por si el sistema no deja sonar sin tocar nada: al primer toque se reanuda
  const wake = () => { if (on && ctx) ctx.resume().catch(() => {}); };
  addEventListener('pointerdown', wake, { passive: true });
  setInterval(check, 1000);
  setTimeout(check, 2500);
}
// para revisar desde la consola: si está sonando y a qué volumen
export const ambientState = () => ({ on, ctx: ctx ? ctx.state : 'sin crear', gain: master ? Math.round(master.gain.value * 1000) / 1000 : 0 });
