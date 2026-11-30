// portadas generadas: una canción sin portada recibe una imagen dibujada a partir de su sonido.
// - el color sale de la tonalidad (cada tono de la rueda Camelot tiene su color; las menores, más oscuras)
// - los anillos, del tempo; qué tan dentados son, de la energía y los golpes
// - el brillo, del "color" del sonido (más agudos = más luz); el grano, de qué tan ruidoso es
// Siempre la misma para la misma canción. Sin medir todavía, se dibuja con lo que se sabe (el título) y
// cuando Petalwave la mide (modo DJ, mapa) se vuelve a dibujar con su sonido.
import { bus, P } from './core.js';
import { toneInfo, djInfo, camelot } from './dj.js';

const cache = new Map();
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; }; }

export function genCover(id, size = 300) {
  const inf = toneInfo(id) || djInfo(id) || null;
  const k = id + ':' + size + ':' + (inf ? inf.v : 0);
  if (cache.has(k)) return cache.get(k);
  const r = rng(hash(id));
  const cam = inf && inf.key != null ? camelot(inf.key) : null;
  const minor = cam ? cam.m : r() < 0.5;
  const bpm = inf ? inf.b : 90 + r() * 60;
  const energy = inf ? inf.e : 0.3 + r() * 0.4;
  const punch = inf && inf.k != null ? Math.min(1, inf.k / 0.06) : r();
  const bright = inf && inf.ct != null ? Math.min(1, inf.ct * 6) : 0.4 + r() * 0.3;
  const grain = inf && inf.fl != null ? Math.min(1, inf.fl * 8) : 0.2;
  const bass = inf && inf.lo != null ? Math.min(1, inf.lo * 2) : 0.4;
  // color: la tonalidad da el tono base; el "color" del sonido y la propia canción lo corren un poco
  const hue = ((cam ? (cam.n - 1) * 30 : r() * 360) + (bright - 0.5) * 40 + (r() - 0.5) * 30 + 360) % 360;
  const hue2 = (hue + (minor ? 150 + bass * 60 : 40 + bright * 80)) % 360;

  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), S = size, cx = S * (0.25 + r() * 0.5), cy = S * (0.25 + r() * 0.5);
  const L = minor ? 10 : 18, L2 = minor ? 26 + bright * 18 : 40 + bright * 22;
  const bg = g.createLinearGradient(r() * S, 0, r() * S, S);
  bg.addColorStop(0, `hsl(${hue} 65% ${L2}%)`);
  bg.addColorStop(1, `hsl(${hue2} 55% ${L}%)`);
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  const col = (h, l, a) => `hsla(${h % 360} 85% ${l}% / ${a})`;
  const lw = S / 300;

  // la forma depende de cómo es la canción (y un poco de cada una, para que no haya dos iguales)
  const score = { burst: energy * 0.7 + punch * 0.5, rings: 0.55, waves: (1 - energy) * 0.9 + bass * 0.3, shards: grain * 0.9 + (inf && inf.hi ? Math.min(1, inf.hi * 5) : 0) * 0.4 };
  for (const k in score) score[k] += r() * 0.35;
  const motif = Object.keys(score).sort((a, b) => score[b] - score[a])[0];
  g.globalCompositeOperation = 'lighter';
  if (motif === 'rings') {
    // anillos: más rápida = más anillos; más energía = más dentados
    const rings = Math.max(3, Math.min(14, Math.round(bpm / 14))), teeth = Math.round(6 + energy * 26), jag = 0.02 + energy * 0.11;
    for (let i = rings; i >= 1; i--) {
      const rad = (i / rings) * S * (0.42 + bass * 0.2), ph = r() * Math.PI * 2;
      g.beginPath();
      for (let a = 0; a <= 360; a += 3) { const t = (a * Math.PI) / 180, w = 1 + jag * Math.sin(t * teeth + ph) * (0.6 + 0.4 * Math.sin(t * 3 + i)); const x = cx + Math.cos(t) * rad * w, y = cy + Math.sin(t) * rad * w; a ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath();
      g.strokeStyle = col(hue + i * (minor ? 7 : 11), 55 + bright * 25, 0.12 + 0.5 * (i / rings) * (0.4 + energy));
      g.lineWidth = lw * (1 + (1 + energy * 3) * (1 - i / rings / 2)); g.stroke();
    }
  } else if (motif === 'burst') {
    // estallido: un rayo por cada golpe del compás, más largos cuanto más pega
    const n = Math.round(bpm / 3), rot = r() * Math.PI;
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2, len = S * (0.18 + r() * 0.45 * (0.4 + energy)), w = (0.01 + r() * 0.03) * (1 + punch);
      g.beginPath(); g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a - w) * len, cy + Math.sin(a - w) * len); g.lineTo(cx + Math.cos(a + w) * len, cy + Math.sin(a + w) * len); g.closePath();
      g.fillStyle = col(i % 2 ? hue : hue2, 55 + bright * 25, 0.18 + r() * 0.3); g.fill();
    }
  } else if (motif === 'waves') {
    // olas: tranquilas, más altas cuanto más graves
    const n = 6 + Math.round(bright * 10), fq = 1 + bpm / 60, ph = r() * 6;
    for (let i = 0; i < n; i++) {
      const y0 = S * (0.1 + (i / n) * 0.85), amp = S * (0.02 + bass * 0.07) * (0.5 + r());
      g.beginPath();
      for (let x = 0; x <= S; x += 3) { const y = y0 + Math.sin((x / S) * Math.PI * fq + ph + i * 0.6) * amp + Math.sin((x / S) * Math.PI * fq * 2.3 + i) * amp * 0.3; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = col(hue + (i / n) * (hue2 - hue), 50 + bright * 30, 0.25 + 0.35 * (i / n)); g.lineWidth = lw * (1.5 + (i / n) * 4); g.stroke();
    }
  } else {
    // astillas: sonidos ásperos y brillantes
    const n = 14 + Math.round(grain * 30 + energy * 20);
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, s2 = S * (0.04 + r() * 0.2 * (0.5 + energy));
      g.beginPath(); for (let k = 0; k < 3; k++) { const a = r() * Math.PI * 2; const px = x + Math.cos(a) * s2, py = y + Math.sin(a) * s2; k ? g.lineTo(px, py) : g.moveTo(px, py); } g.closePath();
      g.fillStyle = col(r() < 0.5 ? hue : hue2, 45 + bright * 30, 0.1 + r() * 0.25); g.fill();
    }
  }
  // el golpe: un núcleo que brilla más cuanto más pega
  const core = g.createRadialGradient(cx, cy, 0, cx, cy, S * (0.06 + energy * 0.14));
  core.addColorStop(0, col(hue + 30, 75 + bright * 20, 0.35 + energy * 0.5));
  core.addColorStop(1, `hsla(${hue} 100% 50% / 0)`);
  g.fillStyle = core; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'source-over';
  // grano: los sonidos más "ruidosos" (distorsión, platillos) tienen más textura
  const dots = Math.round(S * S * 0.004 * (0.3 + grain * 2));
  for (let i = 0; i < dots; i++) { g.fillStyle = `hsla(${hue} 30% ${r() < 0.5 ? 90 : 5}% / ${0.05 + r() * 0.12})`; g.fillRect(r() * S, r() * S, 1 + r() * 1.5 * (S / 300), 1 + r() * 1.5 * (S / 300)); }
  // viñeta
  const v = g.createRadialGradient(S / 2, S / 2, S * 0.45, S / 2, S / 2, S * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.45)');
  g.fillStyle = v; g.fillRect(0, 0, S, S);

  const url = c.toDataURL('image/jpeg', 0.86);
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  cache.set(k, url);
  return url;
}

// qué canción es una dirección de portada (/cover/<id>, /ytcover/<id>)
function idOf(src) {
  const m = /\/cover\/([0-9a-f]{16})/.exec(src) || /\/ytcover\/([\w-]{11})/.exec(src);
  if (!m) return null;
  return src.includes('/ytcover/') ? 'yt_' + m[1] : m[1];
}

export function initGenCovers() {
  // cuando una portada no existe (404), antes de que la imagen se esconda se pone la generada
  addEventListener('error', (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG' || P.get('genCovers') === false) return;
    const id = idOf(img.currentSrc || img.src || '');
    if (!id || (img.dataset.genid === id && img.src.startsWith('data:'))) return;
    e.stopPropagation();   // que no corra el "esconder si falla" de la imagen
    img.dataset.genid = id;
    img.src = genCover(id, img.width > 200 || img.classList.contains('hcover') ? 400 : 160);
    img.style.visibility = ''; img.hidden = false; img.classList.remove('x');
  }, true);
  // al medir una canción, su portada generada se vuelve a dibujar con su sonido
  bus.on('dj:info', (id) => {
    document.querySelectorAll(`img[data-genid="${CSS.escape(id)}"]`).forEach((img) => { if (img.src.startsWith('data:')) img.src = genCover(id, img.width > 200 ? 400 : 160); });
  });
}
