// 🎸 acordes en pantalla: escucha la música que suena (no el micrófono) y dice qué acorde es, para tocar con la guitarra.
// Cada 0,15 s se arma el "croma" (cuánto suena cada una de las 12 notas, sumando octavas) y se compara con los
// 24 acordes mayores y menores. Solo cambia el acorde si el nuevo se mantiene: así no salta con cada nota suelta.
// Es una ayuda para orientarse: con distorsión, mucha percusión o acordes raros (7ma, sus) puede equivocarse.
import { bus } from './core.js';
import { engine } from './audio.js';

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const st = { on: false, timer: 0, chroma: new Array(12).fill(0), bass: new Array(12).fill(0), cand: '', candN: 0, chord: '', last: [] };
export const chordsOn = () => st.on;
export const currentChord = () => st.chord;
export const recentChords = () => st.last.slice();

// plantillas: tónica fuerte, tercera y quinta un poco menos
const TPL = [];
for (let r = 0; r < 12; r++) for (const [q, third] of [['', 4], ['m', 3]]) {
  const v = new Array(12).fill(0); v[r] = 1; v[(r + third) % 12] = 0.8; v[(r + 7) % 12] = 0.8;
  TPL.push({ name: NAMES[r] + q, v, root: r });
}
const pc = (f) => ((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12;

let fbuf = null;
export function chromaFrame(data, hz) {
  const c = new Array(12).fill(0), bass = new Array(12).fill(0), peaks = [];
  // picos entre 65 y 2100 Hz (las notas de un acorde de guitarra o piano); los graves pesan un poco más (la tónica)
  for (let i = Math.max(2, Math.ceil(65 / hz)); i < Math.min(data.length - 1, 2100 / hz); i++) {
    const l = data[i - 1], v = data[i], r = data[i + 1];
    if (!(v > l && v >= r) || v < -80) continue;
    const off = 0.5 * (l - r) / (l - 2 * v + r || 1), f = (i + off) * hz;
    const amp = Math.pow(10, v / 20);
    c[pc(f)] += amp; peaks.push([f, amp]);
  }
  // la nota más grave que se escucha bien casi siempre es la tónica: desempata (La menor y Do comparten 2 notas)
  const top = peaks.reduce((m, p) => Math.max(m, p[1]), 0), low = peaks.find((p) => p[1] >= top * 0.3);
  if (low) bass[pc(low[0])] = top;
  c.bass = bass;
  return c;
}
export function bestChord(chroma, bass = chroma.bass) {
  const norm = Math.hypot(...chroma), bn = bass ? Math.hypot(...bass) : 0;
  if (norm < 1e-4) return null;
  let best = null, bs = 0;
  for (const t of TPL) {
    let s = 0; for (let i = 0; i < 12; i++) s += t.v[i] * chroma[i];
    s /= norm * 1.5;   // 1,5 = largo de la plantilla
    if (bn > 0) s += 0.2 * bass[t.root] / bn;
    if (s > bs) { bs = s; best = t.name; }
  }
  return bs > 0.6 ? best : null;
}

function tick() {
  const a = st.an;
  if (!a || engine.paused) return;
  if (!fbuf || fbuf.length !== a.frequencyBinCount) fbuf = new Float32Array(a.frequencyBinCount);
  a.getFloatFrequencyData(fbuf);
  const c = chromaFrame(fbuf, engine.ctx.sampleRate / a.fftSize);
  for (let i = 0; i < 12; i++) { st.chroma[i] = st.chroma[i] * 0.6 + c[i] * 0.4; st.bass[i] = st.bass[i] * 0.6 + c.bass[i] * 0.4; }   // suavizado (~0,4 s)
  const b = bestChord(st.chroma, st.bass);
  if (!b) return;
  if (b === st.cand) st.candN++; else { st.cand = b; st.candN = 1; }
  if (st.candN >= 3 && b !== st.chord) {
    st.chord = b;
    st.last = [b, ...st.last.filter((x) => x !== b)].slice(0, 4);
    bus.emit('chord', b);
  }
}

export function startChords() {
  if (st.on || !engine.analyser) return false;
  // un medidor propio con más detalle (8192 puntos ≈ 6 Hz): con el de la pantalla, las notas graves se mezclan
  st.an = engine.ctx.createAnalyser(); st.an.fftSize = 8192; st.an.smoothingTimeConstant = 0.5;
  engine.analyser.connect(st.an);
  st.on = true; st.chord = ''; st.last = []; st.chroma.fill(0); st.bass.fill(0);
  st.timer = setInterval(tick, 150);
  bus.emit('chord', '');
  return true;
}
export function stopChords() {
  if (!st.on) return;
  st.on = false; clearInterval(st.timer); st.chord = '';
  try { engine.analyser.disconnect(st.an); } catch {}
  st.an = null;
  bus.emit('chord', null);
}
bus.on('np', () => { if (st.on) { st.chord = ''; st.last = []; st.chroma.fill(0); st.bass.fill(0); bus.emit('chord', ''); } });
