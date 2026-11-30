// mapa de tu música: cada canción es un punto. A la derecha las que pegan más fuerte (energía, golpes, tempo),
// arriba las más luminosas (tono mayor, más agudos), abajo las más oscuras. El color es su tonalidad
// (los colores vecinos combinan, como en la rueda de los DJ). Las parecidas quedan cerca.
// Trazás un camino con el dedo o el mouse y se arma la playlist que lo recorre: de tranquilo a fiesta, de oscuro a luminoso…
import { $, bus, esc, toast, fmtTime } from './core.js';
import { D, T } from './data.js';
import { toneInfo, analyze, canAnalyze, camelot } from './dj.js';
import * as player from './player.js';
import { isOffline, playable } from './offline.js';

let st = null;         // estado de la vista abierta
let measuring = null;  // { stop, done, total }
let kept = null;       // el último camino (en proporciones del mapa) y sus canciones: sobrevive a que se vuelva a dibujar la vista

const measurable = () => D.tracks.filter((t) => canAnalyze(t) && (!t.remote || playable(t)) && !t.video && !t.isVideo);

// posición de cada canción: percentil en cada eje (así el mapa se llena parejo aunque tu música sea toda parecida)
function layout() {
  const pts = [];
  for (const t of D.tracks) {
    const i = toneInfo(t.id); if (!i) continue;
    const cam = camelot(i.key);
    const x = i.e * 0.6 + Math.min(1, (i.k || 0) / 0.06) * 0.25 + Math.min(1, Math.max(0, (i.b - 70) / 110)) * 0.15;
    const y = (cam && !cam.m ? 0.35 : 0) + Math.min(1, (i.ct || 0) * 5) * 0.4 + Math.min(1, (i.hi || 0) * 4) * 0.25 - Math.min(1, (i.lo || 0) * 1.5) * 0.15;
    pts.push({ id: t.id, t, i, cam, rx: x, ry: y });
  }
  const rank = (k, o) => { const s = pts.slice().sort((a, b) => a[k] - b[k]); s.forEach((p, n) => (p[o] = s.length > 1 ? n / (s.length - 1) : 0.5)); };
  rank('rx', 'x'); rank('ry', 'y');
  // un pequeño corrimiento según la tonalidad separa las que caen en el mismo lugar
  for (const p of pts) { const a = p.cam ? (p.cam.n / 12) * Math.PI * 2 : 0; p.x = clamp(p.x + Math.cos(a) * 0.012); p.y = clamp(p.y + Math.sin(a) * 0.012); }
  return pts;
}
const clamp = (v) => Math.max(0, Math.min(1, v));
const hueOf = (p) => (p.cam ? (p.cam.n - 1) * 30 : 0);

export function mapLeave() {
  if (!st) return;
  st.ro && st.ro.disconnect();
  st = null;
}

export function renderMap(head, body) {
  mapLeave();
  const all = measurable(), have = all.filter((t) => toneInfo(t.id)).length;
  head.innerHTML = `<div class="ttlbar"><div><div class="sub">tu biblioteca</div><h2>mapa de tu música</h2>
    <div class="sub" id="mmSub"></div>
    <div class="acts"><button class="cb" id="mmMeasure"></button>
      <label class="mm-n">canciones del camino <select id="mmN"><option value="0">según el largo</option><option>10</option><option>20</option><option>30</option><option>50</option></select></label>
      <button class="cb" id="mmClear" hidden>borrar camino</button></div></div></div>`;
  body.innerHTML = `<div class="mm-wrap"><canvas id="mmCv"></canvas>
    <div class="mm-ax mm-l">tranquila</div><div class="mm-ax mm-r">a full</div><div class="mm-ax mm-t">luminosa</div><div class="mm-ax mm-b">oscura</div>
    <div class="mm-tip" id="mmTip" hidden></div><div class="mm-res" id="mmRes" hidden></div>
    <div class="mm-help" id="mmHelp">dibujá un camino con el dedo o el mouse: la playlist va a seguirlo<br><span class="m">tocá un punto para escucharlo</span></div></div>`;
  st = { pts: layout(), path: [], pick: [], hover: null, cv: $('#mmCv') };
  paintHead(all.length, have);
  $('#mmMeasure').onclick = () => (measuring ? stopMeasure() : startMeasure());
  $('#mmClear').onclick = () => { if (!st) return; kept = null; st.path = []; st.pick = []; $('#mmRes').hidden = true; $('#mmClear').hidden = true; draw(); };
  const wrap = body.querySelector('.mm-wrap');
  st.ro = new ResizeObserver(() => size(wrap)); st.ro.observe(wrap);
  size(wrap);
  bindPointer();
  if (!have && all.length) $('#mmHelp').innerHTML = `primero Petalwave tiene que escuchar tu música (se hace en tu equipo y una sola vez)<br><button class="go" id="mmGo">medir ${all.length} canciones</button>`;
  const g = $('#mmGo'); if (g) g.onclick = startMeasure;
  if (!all.length) $('#mmHelp').textContent = 'no hay canciones para ubicar en el mapa (las online se miden cuando las guardás sin internet)';
}

function paintHead(total, have) {
  if (!st) return;
  const s = $('#mmSub'); if (!s) return;
  s.textContent = measuring ? `escuchando tu música… ${measuring.done} de ${measuring.total} · podés seguir usando Petalwave` : `${have} de ${total} canciones en el mapa${have < total ? ' · las que faltan se pueden medir' : ''}`;
  const b = $('#mmMeasure'); b.textContent = measuring ? 'pausar' : have < total ? `medir ${total - have} que faltan` : 'todo medido ✓'; b.disabled = !measuring && have >= total;
}

async function startMeasure() {
  if (measuring) return;
  const todo = measurable().filter((t) => !toneInfo(t.id));
  if (!todo.length) return;
  if (isOffline() && todo.some((t) => t.remote)) toast('sin internet: se miden solo tus archivos y lo guardado', { ms: 2000 });
  measuring = { stop: false, done: 0, total: todo.length };
  const all = measurable();
  paintHead(all.length, all.length - todo.length);
  const h = $('#mmHelp'); if (h && !st.pts.length) h.textContent = 'escuchando tu música… los puntos van apareciendo';
  for (const t of todo) {
    if (measuring.stop) break;
    await analyze(t, true);
    measuring.done++;
    if (st && (measuring.done % 3 === 0 || measuring.done === todo.length)) { st.pts = layout(); draw(); paintHead(all.length, st.pts.length); }
    await new Promise((r) => setTimeout(r, 30));   // dejar respirar al equipo
  }
  const n = measuring.done, stopped = measuring.stop;
  measuring = null;
  if (st) { st.pts = layout(); draw(); paintHead(measurable().length, st.pts.length); if (st.pts.length) $('#mmHelp') && ($('#mmHelp').innerHTML = 'dibujá un camino con el dedo o el mouse: la playlist va a seguirlo<br><span class="m">tocá un punto para escucharlo</span>'); }
  if (!stopped) toast(`🗺 mapa listo: ${n} canciones ubicadas`, { ms: 2200 });
}
function stopMeasure() { if (measuring) measuring.stop = true; }

// ---------- dibujo ----------
function size(wrap) {
  if (!st) return;
  const r = wrap.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  st.w = r.width; st.h = r.height; st.dpr = dpr;
  st.cv.width = Math.round(r.width * dpr); st.cv.height = Math.round(r.height * dpr);
  if (kept && !st.pick.length && r.width) {
    st.path = kept.path.map(([x, y]) => [x * r.width, y * r.height]);
    const byId = new Map(st.pts.map((p) => [p.id, p]));
    st.pick = kept.ids.map((id) => byId.get(id)).filter(Boolean);
    if (st.pick.length) showResult(); else kept = null;
  }
  draw();
}
const PAD = 34;
const toPx = (p) => [PAD + p.x * (st.w - PAD * 2), PAD + (1 - p.y) * (st.h - PAD * 2)];
function draw() {
  if (!st || !st.w) return;
  const g = st.cv.getContext('2d');
  g.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  g.clearRect(0, 0, st.w, st.h);
  // cuadrícula suave
  g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const x = PAD + (k / 4) * (st.w - PAD * 2), y = PAD + (k / 4) * (st.h - PAD * 2); g.beginPath(); g.moveTo(x, PAD); g.lineTo(x, st.h - PAD); g.moveTo(PAD, y); g.lineTo(st.w - PAD, y); g.stroke(); }
  const picked = new Set(st.pick.map((p) => p.id)), cur = player.current();
  const r = st.pts.length > 1500 ? 2.5 : st.pts.length > 400 ? 3.5 : 4.5;
  for (const p of st.pts) {
    const [x, y] = toPx(p);
    g.beginPath(); g.arc(x, y, picked.has(p.id) ? r + 2 : r, 0, Math.PI * 2);
    g.fillStyle = `hsla(${hueOf(p)} 80% ${p.cam && p.cam.m ? 52 : 66}% / ${st.pick.length && !picked.has(p.id) ? 0.25 : 0.9})`;
    g.fill();
    if (cur && cur.id === p.id) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
  }
  // el camino dibujado y las canciones elegidas, numeradas
  if (st.path.length > 1) {
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.setLineDash([6, 6]);
    g.beginPath(); st.path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
  }
  if (st.pick.length) {
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.5; g.beginPath();
    st.pick.forEach((p, i) => { const [x, y] = toPx(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    g.font = '600 10px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    st.pick.forEach((p, i) => { const [x, y] = toPx(p); g.fillStyle = 'rgba(0,0,0,.75)'; g.beginPath(); g.arc(x, y - 12, 8, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.fillText(String(i + 1), x, y - 12); });
  }
}

// ---------- tocar y dibujar el camino ----------
function nearest(x, y, max = 14) {
  let best = null, bd = max * max;
  for (const p of st.pts) { const [px, py] = toPx(p), d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}
function bindPointer() {
  const cv = st.cv, tip = $('#mmTip');
  let down = null;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.onpointerdown = (e) => { down = { at: pos(e), moved: false }; try { cv.setPointerCapture(e.pointerId); } catch {} };
  cv.onpointermove = (e) => {
    if (!st) return;
    const [x, y] = pos(e);
    if (down) {
      const [x0, y0] = down.at;
      if (!down.moved && Math.hypot(x - x0, y - y0) > 8) { down.moved = true; st.path = [down.at]; st.pick = []; kept = null; $('#mmRes').hidden = true; $('#mmHelp').hidden = true; tip.hidden = true; }
      if (down.moved) { const last = st.path[st.path.length - 1]; if (Math.hypot(x - last[0], y - last[1]) > 3) { st.path.push([x, y]); draw(); } }
      return;
    }
    const p = nearest(x, y);
    if (p !== st.hover) {
      st.hover = p;
      if (p) {
        tip.innerHTML = `<b>${esc(p.t.title)}</b><span>${esc(p.t.artist || '')}</span><span class="m">${Math.round(p.i.b)} bpm · ${p.cam ? p.cam.code + ' (' + p.cam.name + ')' : ''} · energía ${Math.round(p.i.e * 100)}%</span>`;
        tip.hidden = false;
      } else tip.hidden = true;
    }
    if (p) { tip.style.left = Math.min(x + 14, st.w - 230) + 'px'; tip.style.top = Math.max(4, y - 10) + 'px'; }
  };
  cv.onpointerup = (e) => {
    if (!down || !st) return;
    const d = down; down = null;
    if (!d.moved) { const p = nearest(...pos(e), 18); if (p) player.playList([p.id], 0, { shuffle: false }); return; }
    buildFromPath();
  };
  cv.onpointerleave = () => { if (!down) { tip.hidden = true; st && (st.hover = null); } };
}

function buildFromPath() {
  const path = st.path;
  let len = 0; for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  if (len < 30 || st.pts.length < 2) { st.path = []; draw(); return; }
  const want = +$('#mmN').value || Math.max(8, Math.min(60, Math.round(len / 28)));
  const n = Math.min(want, st.pts.length);
  // puntos parejos a lo largo del camino; en cada uno, la canción más cercana que no esté ya
  const marks = [];
  for (let k = 0; k < n; k++) {
    let target = (k / Math.max(1, n - 1)) * len, i = 1;
    for (; i < path.length; i++) { const s = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); if (target <= s) { const f = s ? target / s : 0; marks.push([path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f]); break; } target -= s; }
    if (i >= path.length) marks.push(path[path.length - 1]);
  }
  const used = new Set(), pick = [];
  const far = (0.16 * Math.hypot(st.w, st.h)) ** 2;   // solo las que quedan cerca del camino (si no, zigzaguea)
  for (const [x, y] of marks) {
    let best = null, bd = far;
    for (const p of st.pts) { if (used.has(p.id)) continue; const [px, py] = toPx(p), dd = (px - x) ** 2 + (py - y) ** 2; if (dd < bd) { bd = dd; best = p; } }
    if (best) { used.add(best.id); pick.push(best); }
  }
  if (pick.length < 2) { st.path = []; st.pick = []; draw(); toast('no hay canciones cerca de ese camino', { sub: 'probá pasar por donde hay puntos', ms: 2000 }); return; }
  st.pick = pick; draw();
  kept = { path: path.map(([x, y]) => [x / st.w, y / st.h]), ids: pick.map((p) => p.id) };
  showResult();
}
function showResult() {
  const pick = st.pick, ids = pick.map((p) => p.id), dur = pick.reduce((a, p) => a + (p.t.duration || 0), 0);
  $('#mmHelp').hidden = true;
  const res = $('#mmRes');
  res.innerHTML = `<b>playlist del camino</b><span class="m">${ids.length} canciones · ${fmtTime(dur)}</span>
    <div class="acts"><button class="go" data-mm="play">▶ escuchar</button><button class="cb" data-mm="save">guardar</button></div>`;
  res.hidden = false; $('#mmClear').hidden = false;
  res.querySelector('[data-mm="play"]').onclick = () => player.playList(ids, 0, { shuffle: false });
  res.querySelector('[data-mm="save"]').onclick = async () => (await import('./library.js')).newPlaylist(ids);
}

export function initMap() {
  bus.on('np', () => { if (st) draw(); });
}
export const _layout = layout;   // para las pruebas

