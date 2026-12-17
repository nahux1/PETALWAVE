// 📱 cosas solo del celular (Android):
// - 🎤 letra en la pantalla bloqueada: la línea que se canta aparece en la notificación y en el bloqueo
// - 🙃 dar vuelta el celu: boca abajo sobre la mesa pausa; al levantarlo sigue
// - 🏃 modo correr: el celu cuenta tus pasos y elige de la cola canciones que van a ese ritmo (y las ajusta un poquito)
// Los sensores y el cambio de línea los hace el servicio de Android (PlayerService): con la pantalla apagada
// la interfaz casi no corre. Acá solo se le pasa la letra y se reciben los pasos.
import { bus, P, api, toast } from './core.js';
import { engine } from './audio.js';
import * as player from './player.js';
import { T } from './data.js';
import { djInfo, analyze, canAnalyze } from './dj.js';
import { lowHw } from './hw.js';

const nat = window.PetalwaveNative;

// LRC → [[segundos, texto]]
function parseLrc(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const line = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) out.push([+m[1] * 60 + parseFloat(m[2].replace(':', '.')), line]);
  }
  return out.filter((x) => x[1]).sort((a, b) => a[0] - b[0]);
}

let lyrFor = null;
async function sendLyrics(t) {
  if (!nat.lyrics) return;
  try { nat.lyrics('[]'); } catch {}
  lyrFor = t ? t.id : null;
  if (!t || P.get('lockLyrics') === false || t.cast || t.video) return;
  try {
    const prm = String(t.id).startsWith('yt_') ? { title: t.title || '', artist: t.artist || '', album: t.album || '', duration: String(Math.round(t.duration || 0)) } : {};
    const qs = Object.keys(prm).length ? '?' + new URLSearchParams(prm) : '';
    const j = await api.get('/api/lyrics/' + t.id + qs);
    if (lyrFor !== t.id || !j || !j.synced || !j.text) return;
    nat.lyrics(JSON.stringify(parseLrc(j.text)));
  } catch {}
}

// ---------- 🏃 modo correr ----------
const run = { cad: 0, told: false };
export const running = () => P.get('runMode') === true;
// qué tan lejos está una canción del ritmo de los pasos (se vale el doble o la mitad: 85 BPM sirve para 170 pasos)
function tempoGap(bpm, cad) {
  if (!bpm || !cad) return 1;
  return Math.min(...[bpm, bpm * 2, bpm / 2].map((b) => Math.abs(b - cad) / cad));
}
function nearTempo(bpm, cad) { const c = [bpm, bpm * 2, bpm / 2]; return c.reduce((a, b) => (Math.abs(b - cad) < Math.abs(a - cad) ? b : a)); }

// la próxima de la cola: la que mejor va con tus pasos (entre las próximas 25)
function pickNext() {
  if (!running() || run.cad < 120) return;
  const S = player.S, from = S.qi + 1, to = Math.min(S.queue.length, from + 25);
  let best = -1, bg = 1;
  for (let i = from; i < to; i++) {
    const t = T(S.queue[i]), d = t && djInfo(t.id);
    if (!d) { if (t && canAnalyze(t) && i < (lowHw() ? from + 2 : from + 6)) analyze(t); continue; }   // celu liviano: de a menos   // medir de a poco las que vienen
    const g = tempoGap(d.b, run.cad);
    if (g < bg - 0.02) { bg = g; best = i; }
  }
  if (best > from && bg < 0.08) player.moveIn(best, from);
}
// la que suena: se acelera o frena un poquito (hasta 6 %, sin cambiar el tono) para ir al paso
function nudge() {
  const el = engine.active && engine.active.el, t = player.current(), d = t && djInfo(t.id);
  if (!el || engine.native) return;
  let r = 1;
  if (running() && run.cad >= 120 && d && d.b) r = Math.max(0.94, Math.min(1.06, run.cad / nearTempo(d.b, run.cad)));
  if (Math.abs(el.playbackRate - r) > 0.005) { try { el.preservesPitch = true; el.playbackRate = r; } catch {} }
}
function onCadence(spm) {
  run.cad = spm;
  if (!running()) return;
  if (spm >= 120 && !run.told) { run.told = true; toast(`🏃 vas a ${spm} pasos por minuto`, { sub: 'elijo de la cola canciones a ese ritmo', ms: 3000 }); }
  nudge(); pickNext();
}

function sensors() { try { nat.sensors && nat.sensors(P.get('flipPause') === true, running(), P.get('sleepDetect') === true); } catch {} }
// 😴 dormirte con música: el celu avisa "sleepy" (de noche, quieto 20 min) → la música baja en 90 s y pausa.
// Si lo movés mientras baja ("awake"), o tocás play/siguiente, vuelve al volumen de siempre.
const sleep = { t: 0, k: 1 };
function sleepFade() {
  if (sleep.t || engine.paused) return;
  toast('😴 parece que te dormiste', { sub: 'bajo la música de a poco · mové el celu para seguir', ms: 4000 });
  sleep.k = 1;
  sleep.t = setInterval(() => {
    sleep.k -= 1 / 90;
    const v = P.get('vol');
    if (sleep.k <= 0) { stopFade(); engine.pause(); return; }
    engine.setVolume(v.master * sleep.k, v.muted);
  }, 1000);
}
function stopFade() { if (!sleep.t) return; clearInterval(sleep.t); sleep.t = 0; player.applySound(); }

export function initPhone() {
  if (!nat || !nat.media) return;
  sensors();
  bus.on('np', (t) => { sendLyrics(t); if (running()) setTimeout(() => { nudge(); pickNext(); }, 800); });
  bus.on('prefs', (k) => {
    if (k === 'flipPause' || k === 'runMode' || k === 'sleepDetect') { sensors(); if (k === 'runMode') { run.told = false; nudge(); } }
    if (k === 'lockLyrics') sendLyrics(player.current());
  });
  document.addEventListener('pw-cmd', (e) => {
    const c = String(e.detail || '');
    if (c.startsWith('cadence:')) onCadence(+c.slice(8) || 0);
    else if (c === 'sleepy' && P.get('sleepDetect') === true) sleepFade();
    else if (c === 'awake' || c === 'play' || c === 'next' || c === 'prev') stopFade();
  });
  bus.on('np', stopFade);
  const t = player.current(); if (t) sendLyrics(t);
}
