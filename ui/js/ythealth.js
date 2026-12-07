// aviso cuando YouTube cambia algo y las canciones online dejan de cargar.
// El servidor cuenta canciones distintas que fallan seguidas (3 en 15 min) y avisa ("ythealth"); a la vez busca un
// yt-dlp nuevo solo ("ytdlp"). Acá se muestra qué pasa en vez de dejar la canción muda sin explicación.
import { api, bus, toast } from './core.js';

let shownAt = 0, wasBad = false;

async function checkNow() {
  toast('buscando un yt-dlp nuevo…', { ms: 1800 });
  try {
    const r = await api.post('/api/ytdlp/check', {});
    if (r.updated) return;   // el aviso de "actualizado" llega por "ytdlp"
    if (r.busy) return toast('ya se está buscando ✓', { ms: 1600 });
    if (r.error) return toast('no se pudo buscar yt-dlp', { kind: 'err', sub: r.error });
    toast('yt-dlp ya está al día ✓', { sub: 'si sigue fallando, tocá ⬆ para ver si hay una versión nueva de Petalwave', ms: 5000 });
  } catch (e) { toast(e.message, { kind: 'err' }); }
}

function showBad(s) {
  wasBad = true;
  if (Date.now() - shownAt < 30 * 60e3) return;   // como mucho cada media hora
  shownAt = Date.now();
  toast('YouTube cambió algo y las canciones online no cargan', {
    kind: 'warn', ms: 15000,
    sub: 'Petalwave ya está buscando un arreglo (yt-dlp nuevo). Lo tuyo guardado y tus archivos siguen sonando.' + (s && s.msg ? ' · ' + s.msg.slice(0, 90) : ''),
    action: { label: 'buscar ahora', fn: checkNow },
  });
}

export function initYtHealth() {
  bus.on('sse:ythealth', (s) => {
    if (s && s.bad) return showBad(s);
    if (wasBad) { wasBad = false; toast('YouTube volvió a andar ✓', { ms: 2600 }); }
  });
  bus.on('sse:ytdlp', (d) => {
    if (!d || !d.updated) return;
    const later = d.now === false;
    toast('se actualizó yt-dlp' + (d.to ? ' (' + d.to + ')' : ''), { sub: later ? 'se usa la próxima vez que abras Petalwave' : 'las canciones online deberían volver a cargar', ms: 4000 });
  });
  setTimeout(() => { api.get('/api/ytdlp').then((r) => { if (r && r.health && r.health.bad) showBad(r.health); }).catch(() => {}); }, 4000);
}
