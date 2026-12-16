// actualizaciones: aviso en la barra cuando hay una versión nueva en GitHub y un botón para instalarla.
// La app baja solo lo nuevo, se cierra, se reemplaza y se vuelve a abrir. La música y los ajustes no se tocan.
import { $, api, bus, P, esc, toast, modal, host } from './core.js';

let info = null;

const mdLite = (s) => esc(s).replace(/^#+\s*(.*)$/gm, '<b>$1</b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>');

function paintBadge() {
  const b = $('#tUpd'); if (!b) return;
  b.hidden = !(info && info.hasUpdate);
  if (info && info.hasUpdate) { b.title = `hay una versión nueva: ${info.latest} (tenés ${info.current})`; $('#tUpdTxt').textContent = info.latest; }
}

export async function checkUpdate(force, quiet) {
  try { info = await api.get('/api/update' + (force ? '?force=1' : '')); } catch (e) { info = { error: e.message }; }
  paintBadge();
  bus.emit('update:info', info);
  if (!quiet) {
    if (info.error) toast('no se pudo buscar actualizaciones', { kind: 'warn', sub: info.error });
    else if (!info.hasUpdate) toast('petalwave está al día ✓', { sub: 'versión ' + info.current });
  }
  if (info.hasUpdate && quiet && P.get('updSeen') !== info.latest) {
    toast(`hay una versión nueva de petalwave: ${info.latest}`, { sub: 'tocá el botón ⬆ de arriba para actualizar', ms: 6000 });
    P.set('updSeen', info.latest);
  }
  return info;
}

export async function openUpdate() {
  if (!info || !info.latest) await checkUpdate(true, true);
  if (!info || info.error) return toast('no se pudo consultar GitHub', { kind: 'err', sub: info && info.error });
  if (!info.hasUpdate) return toast('petalwave está al día ✓', { sub: 'versión ' + info.current });
  const mb = info.size ? ` (${Math.max(1, Math.round(info.size / 1048576))} MB)` : '';
  await modal({
    title: `actualizar a petalwave ${info.latest}`,
    wide: true,
    html: `<p>Tenés la <b>${esc(info.current)}</b>. La nueva es la <b>${esc(info.latest)}</b>.</p>
      <p class="m">Tu música, playlists, ajustes y sesión <b>no se tocan</b>. petalwave se va a cerrar unos segundos y se abre solo con la versión nueva.</p>
      <div class="upd-notes">${mdLite(info.notes || '')}</div>
      <div class="upd-bar" hidden><i></i><span>preparando…</span></div>`,
    actions: [
      { label: 'ahora no', value: false },
      info.canAuto ? { label: 'actualizar ahora' + mb, primary: true, fn: (box) => install(box) }
        : info.apk && window.PetalwaveNative && window.PetalwaveNative.installUpdate ? { label: 'actualizar ahora', primary: true, fn: (box) => installApk(box) }
        : { label: 'abrir la descarga', primary: true, fn: () => { window.open(info.page, '_blank'); } },
    ],
  });
}

// Android: la app baja el APK, verifica su SHA-256 y abre el instalador del sistema (Android pide confirmar)
function installApk(box) {
  const bar = box.querySelector('.upd-bar'); bar.hidden = false;
  const set = (pct, txt) => { bar.querySelector('i').style.width = pct + '%'; bar.querySelector('span').textContent = txt; };
  const btns = [...box.querySelectorAll('.mact button')];
  btns.forEach((b) => (b.disabled = true));   // un solo toque: dos instalaciones a la vez se cancelan entre sí
  box.querySelector('.upd-alt')?.remove();
  // si Android no la instala, se ofrece probar de nuevo o bajarla a mano desde el navegador
  const alt = (txt) => {
    btns.forEach((b) => (b.disabled = false));
    const d = document.createElement('div'); d.className = 'upd-alt';
    d.innerHTML = `<p>${esc(txt)}</p><div class="mact"><button class="cb" data-u="again">probar de nuevo</button><button class="go" data-u="manual">bajarla a mano</button></div>`;
    d.querySelector('[data-u="again"]').onclick = () => installApk(box);
    d.querySelector('[data-u="manual"]').onclick = () => {
      const u = 'https://github.com/nahux1/PETALWAVE/releases/latest/download/Petalwave-android.apk';
      if (window.PetalwaveNative && window.PetalwaveNative.open) window.PetalwaveNative.open(u); else window.open(u, '_blank');
      toast('se abre la descarga en el navegador', { sub: 'cuando termine, tocá el archivo y después «Actualizar»: se instala encima sin borrar nada', ms: 7000 });
    };
    bar.after(d);
  };
  set(0, 'descargando…');
  const off = bus.on('host:upd', (m) => {
    if (m.startsWith('progress:')) set(+m.slice(9), `descargando… ${m.slice(9)}%`);
    else if (m === 'installing') set(100, 'verificado ✓ · abriendo el instalador de Android: tocá «Actualizar» y esperá ahí');
    else if (m === 'permiso') { set(0, 'Android pide permiso: activá "permitir de esta fuente", volvé y tocá "actualizar ahora" otra vez'); btns.forEach((b) => (b.disabled = false)); off(); }
    else if (m === 'done') { set(100, 'actualizado ✓'); off(); }
    else if (m === 'aborted') { set(0, 'Android canceló la instalación'); alt('La ventana de Android se cerró antes de tocar «Actualizar» (por ejemplo, si tocaste atrás o cambiaste de app). Probá de nuevo y quedate en esa ventana hasta que termine, o bajala a mano.'); off(); }
    else if (m.startsWith('error:')) { set(0, 'error: ' + m.slice(6)); alt('Si no se puede desde acá, bajala a mano: se instala encima y no se borra nada.'); off(); }
  });
  window.PetalwaveNative.installUpdate(info.apk.url, info.apk.sha256);
  return false;   // la ventana queda abierta mostrando el progreso
}

async function install(box) {
  const bar = box.querySelector('.upd-bar'); bar.hidden = false;
  box.querySelectorAll('.mact button').forEach((b) => (b.disabled = true));
  const set = (pct, txt) => { bar.querySelector('i').style.width = pct + '%'; bar.querySelector('span').textContent = txt; };
  const off = bus.on('sse:update', (m) => {
    if (m.state === 'downloading') set(m.pct || 0, `descargando… ${m.pct || 0}%`);
    else if (m.state === 'extracting') set(100, 'descomprimiendo…');
    else if (m.state === 'ready') set(100, 'listo · cerrando petalwave para instalar…');
    else if (m.state === 'error') set(0, 'error: ' + m.error);
  });
  try {
    await api.post('/api/update/apply');
    set(100, 'listo · petalwave se cierra y se vuelve a abrir solo…');
    setTimeout(() => {
      if (host.native) host.send('quit');
      else { api.post('/api/quit').catch(() => {}); set(100, 'cerrá esta pestaña: petalwave se abre solo con la versión nueva'); }
    }, 1200);
    return false;   // la ventana queda abierta hasta que se cierre la app
  } catch (e) {
    off();
    set(0, 'no se pudo actualizar: ' + e.message);
    // salida manual: el mismo paquete desde la página de GitHub
    if (info && info.page && !box.querySelector('.upd-manual')) box.querySelector('.upd-bar').insertAdjacentHTML('afterend', `<p class="m upd-manual">Si sigue fallando, actualizá a mano: <a href="${esc(info.page)}" target="_blank">abrí la página de descargas</a>, bajá <b>petalwave-windows.zip</b> y extraelo encima de tu carpeta de petalwave (elegí "Reemplazar"). No se pierde nada.</p>`);
    box.querySelectorAll('.mact button').forEach((b) => (b.disabled = false));
    return false;
  }
}

export function initUpdate() {
  $('#tUpd').onclick = openUpdate;
  // buscar al abrir (si el usuario no lo apagó), sin molestar si no hay internet. Y de nuevo cada 6 horas y al volver
  // a la ventana después de un rato: antes se buscaba solo al abrir, y quien dejaba Petalwave abierto días no se
  // enteraba de una versión nueva hasta reiniciar. El servidor guarda la respuesta 30 min (no gasta consultas de más).
  if (P.get('autoUpdate') === false) return;
  let at = 0;
  const look = () => { at = Date.now(); checkUpdate(false, true); };
  setTimeout(look, 8000);
  setInterval(() => { if (!document.hidden) look(); }, 6 * 3600e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - at > 3600e3) look(); });
}
