// 🖼 tarjeta con la letra: elegís hasta 4 líneas y Petalwave arma una imagen con la carátula de fondo,
// para guardar o compartir en historias. Formato historia (1080×1920) o cuadrado (1080×1080).
import { esc, toast, modal, coverUrl } from './core.js';

const FONT = (w, s) => `${w} ${s}px Outfit, "Segoe UI", system-ui, sans-serif`;
function loadImg(src) {
  return new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}
// color promedio de la carátula (para el acento)
function avgColor(img) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4; return [r / n, g / n, b / n].map(Math.round);
  } catch { return [230, 60, 80]; }
}
// corta el texto en renglones que entren en maxW
export function wrap(ctx, text, maxW) {
  const out = []; let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
export async function drawCard(t, lines, { square = false } = {}) {
  const W = 1080, H = square ? 1080 : 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = await loadImg(coverUrl(t.id));
  const [r, g, b] = img ? avgColor(img) : [200, 40, 70];
  // fondo: la carátula grande y desenfocada, oscurecida
  ctx.fillStyle = '#0b0708'; ctx.fillRect(0, 0, W, H);
  if (img) {
    ctx.filter = 'blur(50px) saturate(1.3)';
    const s = Math.max(W, H) * 1.25; ctx.drawImage(img, (W - s) / 2, (H - s) / 2, s, s);
    ctx.filter = 'none';
  }
  const gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,.75)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  // la letra
  const pad = 96, maxW = W - pad * 2;
  let size = 76, rows;
  for (; size >= 44; size -= 4) {
    ctx.font = FONT(700, size);
    rows = lines.flatMap((l) => wrap(ctx, l, maxW));
    if (rows.length * size * 1.3 < H * (square ? 0.5 : 0.48)) break;
  }
  const lh = size * 1.3, blockH = rows.length * lh, top = square ? 150 : (H - blockH) / 2 - 80;
  ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(pad, top - 50, 8, blockH + 30);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'top'; ctx.font = FONT(700, size);
  rows.forEach((row, i) => ctx.fillText(row, pad + 40, top + i * lh));
  // la canción
  const y = square ? H - 230 : top + blockH + 110, cs = 150;
  if (img) {
    ctx.save(); ctx.beginPath(); ctx.roundRect(pad, y, cs, cs, 18); ctx.clip(); ctx.drawImage(img, pad, y, cs, cs); ctx.restore();
  }
  const tx = pad + (img ? cs + 36 : 0);
  ctx.fillStyle = '#fff'; ctx.font = FONT(700, 48); ctx.fillText(wrap(ctx, t.title || '', W - tx - pad)[0] || '', tx, y + 22);
  ctx.globalAlpha = 0.75; ctx.font = FONT(500, 38); ctx.fillText(wrap(ctx, t.artist || '', W - tx - pad)[0] || '', tx, y + 86);
  ctx.globalAlpha = 0.6; ctx.font = FONT(500, 30); ctx.fillText('❀ Petalwave', pad, H - (square ? 70 : 110)); ctx.globalAlpha = 1;
  return cv;
}

export async function openLyricCard(t, allLines) {
  const lines = (allLines || []).map((l) => String(l || '').trim()).filter((l) => l && !/^♪+$/.test(l));
  if (!t || !lines.length) return toast('esta canción no tiene letra para armar la tarjeta', { kind: 'warn' });
  const uniq = [...new Set(lines)];
  const pick = await modal({
    title: '🖼 elegí hasta 4 líneas',
    html: `<div class="lc-pick">${uniq.map((l, i) => `<label class="ck"><input type="checkbox" value="${i}"> ${esc(l)}</label>`).join('')}</div>
      <label class="ck"><input type="checkbox" id="lcSq"> cuadrada (para publicaciones) en vez de historia</label>`,
    onOpen: (box) => box.querySelectorAll('.lc-pick input').forEach((c) => (c.onchange = () => {
      const on = box.querySelectorAll('.lc-pick input:checked');
      if (on.length > 4) { c.checked = false; toast('hasta 4 líneas', { ms: 1200 }); }
    })),
    actions: [{ label: 'cancelar', value: null }, { label: 'armar', primary: true, fn: (box) => ({ idx: [...box.querySelectorAll('.lc-pick input:checked')].map((c) => +c.value), square: box.querySelector('#lcSq').checked }) }],
  });
  if (!pick || !pick.idx || !pick.idx.length) return pick && pick.idx ? toast('elegí al menos una línea', { kind: 'warn' }) : null;
  const cv = await drawCard(t, pick.idx.map((i) => uniq[i]), { square: pick.square });
  const url = cv.toDataURL('image/png'), name = 'petalwave-letra-' + String(t.title || 'cancion').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) + '.png';
  const nat = window.PetalwaveNative, b64 = () => url.split(',')[1];
  await modal({
    title: '🖼 tu tarjeta',
    html: `<img src="${url}" alt="" style="display:block;width:min(${pick.square ? 320 : 240}px,70vw);margin:0 auto;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.5)">`,
    actions: [
      ...(nat && nat.saveImage ? [
        { label: 'compartir', fn: () => { const r = nat.saveImage(b64(), name, true); if (r !== 'ok') toast(r, { kind: 'err' }); return false; } },
        { label: 'guardar en la galería', primary: true, fn: () => { const r = nat.saveImage(b64(), name, false); toast(r === 'ok' ? 'guardada en Imágenes/Petalwave ✓' : r, { kind: r === 'ok' ? '' : 'err' }); return false; } },
      ] : [
        { label: 'copiar imagen', fn: async () => { try { const blob = await (await fetch(url)).blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('imagen copiada: pegala donde quieras'); } catch { toast('no se pudo copiar', { kind: 'warn' }); } return false; } },
        { label: 'guardar imagen', primary: true, fn: () => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('guardada en Descargas ✓', { sub: name }); return false; } },
      ]),
      { label: 'cerrar', value: null },
    ],
  });
}
