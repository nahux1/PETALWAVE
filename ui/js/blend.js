// 💞 mezcla de dos: armás un código con tu gusto (artistas y canciones que más escuchás), se lo pasás a alguien,
// pegás el suyo y Petalwave dice cuánto se parecen y arma una playlist con lo de los dos.
// El código es texto (PWB1.…): no pasa por ningún servidor, lo mandás por donde quieras.
import { P, esc, toast, modal } from './core.js';
import { D, T, remoteTrack, plOp } from './data.js';
import { tasteEvents } from './taste.js';

const DAY = 864e5, PREFIX = 'PWB1.';
const b64u = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }
export const normArtist = (a) => String(a || '').split(/\s*(?:,|&| feat\.? | ft\.? | x | y | and )\s*/i)[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, '').slice(0, n);

// tu gusto de los últimos 4 meses: artistas por escuchas completas (♥ suma) y tus canciones online más puestas
export function myTaste({ now = Date.now(), events = tasteEvents() } = {}) {
  const from = now - 120 * DAY, art = new Map(), song = new Map();
  for (const e of events) {
    if (e.t < from) continue;
    const w = e.k === 'play' ? 1 : e.k === 'like' ? 3 : e.k === 'skip' ? -0.5 : 0;
    if (!w) continue;
    const a = normArtist(e.a);
    if (a) { const x = art.get(a) || { name: clean(String(e.a).split(/\s*,\s*/)[0], 60), w: 0 }; x.w += w; art.set(a, x); }
    if (e.yt && w > 0) { const x = song.get(e.yt) || { yt: e.yt, ti: clean(e.ti, 90), a: clean(String(e.a || '').split(/\s*,\s*/)[0], 60), w: 0 }; x.w += w; song.set(e.yt, x); }
  }
  return {
    n: clean(P.get('partyName') || '', 30),
    a: [...art.values()].filter((x) => x.w > 0).sort((a, b) => b.w - a.w).slice(0, 40).map((x) => x.name),
    s: [...song.values()].sort((a, b) => b.w - a.w).slice(0, 25).map((x) => [x.yt, x.ti, x.a]),
  };
}
export async function encodeTaste(t) {
  const raw = new TextEncoder().encode(JSON.stringify({ v: 1, n: t.n, a: t.a, s: t.s }));
  return PREFIX + b64u(await pipe(raw, new CompressionStream('deflate-raw')));
}
export async function decodeTaste(code) {
  const m = String(code || '').match(/PWB1\.([A-Za-z0-9_-]{8,6000})/);
  if (!m) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(await pipe(unb64u(m[1]), new DecompressionStream('deflate-raw'))));
    if (!j || j.v !== 1 || !Array.isArray(j.a) || !Array.isArray(j.s)) return null;
    return {
      n: clean(j.n, 30),
      a: j.a.slice(0, 40).map((x) => clean(x, 60)).filter(Boolean),
      s: j.s.slice(0, 25).filter((x) => Array.isArray(x) && /^[\w-]{11}$/.test(x[0])).map((x) => [x[0], clean(x[1], 90), clean(x[2], 60)]),
    };
  } catch { return null; }
}
// cuánto se parecen (0–100): coseno entre los rankings de artistas (el primero pesa más) + un poco por canciones en común
export function affinity(A, B) {
  const vec = (list) => { const m = new Map(); list.forEach((x, i) => { const k = normArtist(x); if (k && !m.has(k)) m.set(k, 1 / Math.sqrt(1 + i)); }); return m; };
  const va = vec(A.a), vb = vec(B.a);
  let dot = 0, na = 0, nb = 0;
  for (const [k, w] of va) { na += w * w; if (vb.has(k)) dot += w * vb.get(k); }
  for (const w of vb.values()) nb += w * w;
  const cos = na && nb ? dot / Math.sqrt(na * nb) : 0;
  const ys = new Set(A.s.map((x) => x[0])), songs = B.s.filter((x) => ys.has(x[0])).length;
  const shared = A.a.filter((x) => vb.has(normArtist(x)));
  // el coseno de dos gustos reales rara vez pasa 0,6: se estira para que "muy parecidos" se vea alto
  return { pct: Math.round(Math.min(1, Math.sqrt(cos) + Math.min(0.15, songs * 0.03)) * 100), shared, songs };
}
// la playlist: primero lo que les gusta a los dos, después una y una de cada uno (hasta 30)
export function blendList(A, B, max = 30) {
  const sharedA = new Set(affinity(A, B).shared.map(normArtist)), out = [], seen = new Set();
  const add = (x) => { if (!x || seen.has(x[0]) || out.length >= max) return; seen.add(x[0]); out.push(x); };
  const bs = new Set(B.s.map((x) => x[0]));
  A.s.filter((x) => bs.has(x[0])).forEach(add);
  [...A.s, ...B.s].filter((x) => sharedA.has(normArtist(x[2]))).forEach(add);
  for (let i = 0; i < Math.max(A.s.length, B.s.length); i++) { add(A.s[i]); add(B.s[i]); }
  return out;
}
const pctWord = (p) => (p >= 85 ? 'almas gemelas musicales 💞' : p >= 60 ? 'muy parecidos' : p >= 40 ? 'bastante en común' : p >= 20 ? 'algo en común' : 'gustos bien distintos (¡ideal para descubrir!)');

export async function openBlend(pasted = '') {
  if (typeof CompressionStream === 'undefined') return toast('esta versión del navegador no puede armar el código', { kind: 'warn' });
  const mine = myTaste();
  if (mine.a.length < 3) return toast('todavía no sé bien qué te gusta', { sub: 'escuchá un poco más y volvé', kind: 'warn' });
  const code = await encodeTaste(mine);
  const r = await modal({
    title: '💞 mezcla de dos',
    html: `<p class="m">1. Mandale tu código a alguien (por WhatsApp, Discord, donde quieras). 2. Pedile el suyo y pegalo abajo. Petalwave dice cuánto se parecen y arma una playlist con lo de los dos.</p>
      <h4>tu código</h4><textarea class="qrcode-txt" rows="3" readonly id="blMine">${esc(code)}</textarea>
      <div><button type="button" class="cb sm" id="blCopy">copiar mi código</button>${navigator.share ? ' <button type="button" class="cb sm" id="blShare">compartir</button>' : ''}</div>
      <h4>el código de la otra persona</h4><textarea class="qrcode-txt" rows="3" id="blTheirs" placeholder="PWB1.…">${esc(pasted)}</textarea>`,
    onOpen: (box) => {
      box.querySelector('#blCopy').onclick = async () => { try { await navigator.clipboard.writeText(code); toast('código copiado', { ms: 1400 }); } catch { box.querySelector('#blMine').select(); } };
      const sh = box.querySelector('#blShare'); if (sh) sh.onclick = () => navigator.share({ text: '💞 mezclemos nuestra música en Petalwave: ' + code }).catch(() => {});
    },
    actions: [{ label: 'cerrar', value: null }, { label: 'mezclar', primary: true, fn: (box) => box.querySelector('#blTheirs').value }],
  });
  if (!r || typeof r !== 'string' || !r.trim()) return;
  const them = await decodeTaste(r);
  if (!them) return toast('ese código no es de mezcla (empieza con PWB1.)', { kind: 'warn' });
  if (code.includes(r.trim().match(/PWB1\.[\w-]+/)[0])) return toast('ese es tu propio código 😅', { sub: 'pegá el de la otra persona', kind: 'warn' });
  showResult(mine, them);
}
async function showResult(mine, them) {
  const f = affinity(mine, them), list = blendList(mine, them), who = them.n || 'esa persona';
  import('./achievements.js').then((a) => { a.markAch('blend', 1); a.markAch('blendPct', f.pct); }).catch(() => {});
  const go = await modal({
    title: `💞 vos y ${who}: ${f.pct}%`,
    html: `<div class="bl-pct"><b>${f.pct}%</b><span>${pctWord(f.pct)}</span></div>
      ${f.shared.length ? `<h4>artistas que escuchan los dos</h4><p>${f.shared.slice(0, 12).map(esc).join(' · ')}</p>` : '<p class="m">no tienen artistas en común todavía: la mezcla les va a mostrar música nueva a los dos</p>'}
      ${f.songs ? `<p class="m">comparten ${f.songs} de sus canciones más escuchadas</p>` : ''}
      <h4>la mezcla (${list.length} canciones)</h4>${list.slice(0, 8).map((x) => `<div class="mmrow"><b>${esc(x[1])}</b><span class="m">${esc(x[2])}</span></div>`).join('')}${list.length > 8 ? `<div class="m">y ${list.length - 8} más</div>` : ''}`,
    actions: [{ label: 'cerrar', value: null }, list.length ? { label: 'guardar playlist', value: 'save' } : null, list.length ? { label: '▶ escuchar', primary: true, value: 'play' } : null].filter(Boolean),
  });
  if (!go) return;
  const ids = list.map((x) => (T('yt_' + x[0]) || remoteTrack({ videoId: x[0], title: x[1], artists: x[2] ? [x[2]] : [] })).id);
  if (go === 'play') return (await import('./player.js')).playList(ids, 0);
  const name = '💞 mezcla con ' + who;
  const old = D.playlists.find((p) => p.name === name);
  if (old) await plOp({ id: old.id, set: ids }); else await plOp({ create: { name, tracks: ids } });
  toast('playlist «' + name + '» guardada');
}
