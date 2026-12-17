// 🎧 sonido según el auricular: Petalwave recuerda el volumen y el ecualizador de cada auricular o parlante
// y los vuelve a poner solo cuando lo conectás. Lo que ajustes mientras está conectado queda guardado para ese.
// Cómo sabe cuál está conectado:
//   Android → el sistema (auricular bluetooth, con cable, USB o el parlante del celular)
//   Linux   → la salida predeterminada de PipeWire/PulseAudio (pactl, por /api/audioout)
//   Windows → el nombre de la salida predeterminada que da el navegador (aparece si alguna vez permitiste el micrófono)
import { P, api, toast, local } from './core.js';
import { applySound } from './player.js';

const KEY = 'pw-devsound', LAST = 'pw-devsound-last', nat = window.PetalwaveNative;
let cur = null, applying = false, saveT = 0, checking = false, serverOk = true;
const store = () => local.get(KEY, {}) || {};
export const audioOut = () => cur;

const snap = () => { const v = P.get('vol'), e = P.get('eq'); return { master: v.master, eq: { on: e.on, preset: e.preset, bands: (e.bands || []).slice(), bass: e.bass, treble: e.treble, balance: e.balance, preamp: e.preamp } }; };
function apply(s) {
  if (!s) return;
  applying = true;
  try {
    const v = P.get('vol'), e = P.get('eq');
    if (Number.isFinite(s.master)) v.master = Math.max(0, Math.min(1.5, s.master));
    if (s.eq && Array.isArray(s.eq.bands)) Object.assign(e, s.eq, { bands: s.eq.bands.slice() });
    P.save(); applySound();
  } finally { setTimeout(() => { applying = false; }, 300); }
}
function remember() {
  if (!cur || applying || P.get('devSound') === false) return;
  const all = store();
  all[cur.id] = { name: cur.name, s: snap(), at: Date.now() };
  const keys = Object.keys(all); if (keys.length > 30) delete all[keys.sort((a, b) => all[a].at - all[b].at)[0]];
  local.set(KEY, all);
}

export async function detect() {
  if (nat && nat.audioOut) {
    try { const o = JSON.parse(nat.audioOut() || 'null'); if (o && o.id) return { id: String(o.id).slice(0, 120), name: String(o.name || 'salida').slice(0, 80) }; } catch {}
    return null;
  }
  try {
    const ds = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    const d = ds.find((x) => x.deviceId === 'default') || ds[0];
    if (d && d.label) {
      const name = d.label.replace(/^(default|predeterminado|por defecto|communications|comunicaciones)\s*-\s*/i, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
      if (name) return { id: 'w:' + name.toLowerCase(), name: name.slice(0, 80) };
    }
  } catch {}
  if (serverOk) {
    try { const o = await api.get('/api/audioout'); if (o && o.id) return { id: 'p:' + o.id, name: String(o.name || o.id).slice(0, 80) }; serverOk = !!(o && o.supported); } catch { serverOk = false; }
  }
  return null;
}
export async function check(first = false) {
  if (checking || P.get('devSound') === false) return;
  checking = true;
  try {
    const d = await detect();
    if (!d || (cur && d.id === cur.id)) return;
    const prev = cur; cur = d;
    const last = local.get(LAST, '');
    local.set(LAST, d.id);
    const saved = store()[d.id];
    // al abrir: si es la misma salida que la última vez, el sonido ya es el suyo
    if (first && last === d.id) { if (!saved) remember(); return; }
    if (saved) {
      apply(saved.s);
      toast('🎧 ' + d.name, { sub: 'puse el volumen y el ecualizador que usás con este', ms: 2600 });
    } else {
      remember();
      if (prev || !first) toast('🎧 ' + d.name, { sub: 'lo que ajustes ahora queda guardado para este', ms: 2600 });
    }
  } finally { checking = false; }
}

export function initDevSound() {
  cur = null;
  // cualquier cambio de volumen o ecualizador se guarda para la salida de ahora (con 1,5 s de calma)
  const save = P.save.bind(P);
  P.save = function () { save(); if (!applying && cur) { clearTimeout(saveT); saveT = setTimeout(remember, 1500); } };
  setTimeout(() => check(true), 4000);
  try { navigator.mediaDevices.addEventListener('devicechange', () => setTimeout(check, 800)); } catch {}
  document.addEventListener('pw-cmd', (e) => { if (e.detail === 'audioout') setTimeout(check, 500); });
  // Linux sin aviso de cambio: se mira cada 20 s, solo con la ventana a la vista
  if (!nat) setInterval(() => { if (serverOk && !document.hidden) check(); }, 20000);
}
