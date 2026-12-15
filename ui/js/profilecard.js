// tu perfil musical: una tarjeta (1080×1350, para historias o el feed) con tu "personalidad musical", tus 3 estilos,
// tu artista número 1, a qué hora escuchás más y tu ritmo. Sale de lo que Petalwave ya sabe de tu gusto (musicDNA).
import { esc, toast, modal } from './core.js';
import { musicDNA } from './taste.js';

const MOMENT = (h) => (h < 6 ? 'nocturna' : h < 12 ? 'mañanera' : h < 19 ? 'de la tarde' : 'nocturna');
export function personality(d) {
  const peak = d.hours.indexOf(Math.max(...d.hours));
  const top = (d.styles[0] || {}).name || '';
  const energy = d.energy == null ? '' : d.energy > 0.66 ? ' a full' : d.energy < 0.33 ? ' tranqui' : '';
  return { name: `alma ${top || 'ecléctica'} ${MOMENT(peak)}${energy}`, peak };
}
function wrap(ctx, text, max) { const out = []; let line = ''; for (const w of String(text).split(' ')) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }

export async function drawProfile(d) {
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), css = getComputedStyle(document.body);
  const ac = css.getPropertyValue('--ac').trim() || '#ff7eb6', ac2 = css.getPropertyValue('--ac2').trim() || '#ffd1e3', bg = css.getPropertyValue('--deep').trim() || '#120b18';
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, bg); g.addColorStop(1, ac); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(60, 60, W - 120, H - 120);
  const font = (s, w = 700) => `${w} ${s}px Outfit, Quicksand, system-ui, sans-serif`;
  const p = personality(d);
  x.fillStyle = ac2; x.font = font(40, 600); x.fillText('mi perfil musical', 120, 180);
  x.fillStyle = '#fff'; x.font = font(92);
  let y = 300; for (const l of wrap(x, p.name, W - 240)) { x.fillText(l, 120, y); y += 104; }
  y += 30;
  const row = (label, value) => { x.fillStyle = ac2; x.font = font(34, 500); x.fillText(label, 120, y); y += 58; x.fillStyle = '#fff'; x.font = font(52); for (const l of wrap(x, value, W - 240).slice(0, 2)) { x.fillText(l, 120, y); y += 62; } y += 34; };
  row('mis estilos', d.styles.slice(0, 3).map((s) => s.name).join(' · ') || '—');
  row('mi artista número 1', (d.artists[0] || {}).name || '—');
  row('escucho más', `a las ${String(p.peak).padStart(2, '0')} h`);
  if (d.bpm) row('mi ritmo', `${Math.round(d.bpm)} BPM`);
  x.fillStyle = 'rgba(255,255,255,.75)'; x.font = font(34, 500); x.fillText('❀ petalwave', 120, H - 110);
  return cv;
}
export async function showProfile() {
  let d; try { d = musicDNA(); } catch { d = null; }
  if (!d || d.plays < 10) return toast('todavía te conozco poco', { sub: 'escuchá un poco más y volvé a mirar tu perfil', kind: 'warn' });
  const cv = await drawProfile(d), url = cv.toDataURL('image/png'), name = 'petalwave-perfil.png', nat = window.PetalwaveNative, b64 = () => url.split(',')[1];
  const p = personality(d);
  await modal({
    title: '🎧 tu perfil musical',
    html: `<img src="${url}" alt="" style="display:block;width:min(300px,70vw);margin:0 auto;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.5)"><div class="m" style="text-align:center;margin-top:8px">sos <b>${esc(p.name)}</b> · ${d.plays} escuchas</div>`,
    actions: [
      ...(nat && nat.saveImage ? [
        { label: 'compartir', fn: () => { const r = nat.saveImage(b64(), name, true); if (r !== 'ok') toast(r, { kind: 'err' }); return false; } },
        { label: 'guardar en la galería', primary: true, fn: () => { const r = nat.saveImage(b64(), name, false); toast(r === 'ok' ? 'guardada en Imágenes/Petalwave ✓' : r, { kind: r === 'ok' ? '' : 'err' }); return false; } },
      ] : [
        { label: 'copiar imagen', fn: async () => { try { const blob = await (await fetch(url)).blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('imagen copiada: pegala en WhatsApp, Instagram…'); } catch (e) { toast('no se pudo copiar: ' + e.message, { kind: 'err' }); } return false; } },
        { label: 'guardar imagen', primary: true, fn: () => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('guardada en Descargas ✓', { sub: name }); return false; } },
      ]),
      { label: 'cerrar', value: null },
    ],
  });
}
