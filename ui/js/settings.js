// workspace de ajustes: temas, reproducción, visualizador, carpetas, descargas, letras, atajos y rendimiento
import { $, $$, bus, P, api, esc, toast, host, DEFAULT_SHORTCUTS, SHORTCUT_LABELS, confirm2, fmtSize } from './core.js';
import { supportRowHtml, bindSupportRow } from './support.js';
import { runSmartDl, smartDone, diskInfo, minFreeMB } from './smartdl.js';
import { LANGS, getLang, setLang } from './i18n.js';
const isAndroid = !!window.PetalwaveNative;
const niceAndroid = (f) => f.replace(/^\/storage\/emulated\/0\/?/, 'Teléfono › ').replace(/^\/storage\/([\w-]+)\/?/, 'Tarjeta SD › ').replace(/\//g, ' › ');
import { allThemes, setTheme, setDyn } from './theme.js';
import { customizerHtml, bindCustomizer, PERF, perf, setPerf } from './custom.js';
import { hwInfo, hwText, TIERS } from './hw.js';
import { checkUpdate, openUpdate } from './update.js';
import { setCaps } from './caps.js';
import { linkSettingsHtml, bindLinkSettings } from './link.js';
import { gsyncSettingsHtml, bindGsyncSettings } from './gsync.js';
import { resetLayout } from './layout.js';
import { bindCfgSort, resetCfgOrder } from './cfgsort.js';
import { loadStatus, login, logout } from './ytmui.js';
import { MODES, setMode } from './viz.js';
import { D } from './data.js';
import { MONTHS } from './cumple.js';
import { galleryHtml } from './themecode.js';
import { avatarHtml, myAvatar, myName as profName } from './profile.js';
import { setDest } from './downloads.js';

let server = null;
export function keyName(e) {
  let k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta') return null;
  if (e.shiftKey && e.key.length === 1) k = e.key.toUpperCase();
  // símbolos (/, ?, ¿…): en teclados en español muchos se escriben con Shift; el Shift no cuenta (si no, "/" nunca coincidía)
  const symbol = e.key.length === 1 && e.key.toLowerCase() === e.key.toUpperCase() && e.key !== ' ';
  return (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey && !symbol ? 'Shift+' : '') + k;
}
const pretty = (k) => (k || '—').replace('Space', 'espacio').replace('ArrowRight', '→').replace('ArrowLeft', '←').replace('ArrowUp', '↑').replace('ArrowDown', '↓');

export async function renderSettings() {
  try { server = await api.get('/api/settings'); } catch { server = server || {}; }
  const p = P.all();
  const box = $('#cfgBody');
  const sw = (t) => `<div class="sw">${['--deep', '--g2', '--ac3', '--ac', '--ac2', '--sec', '--fg'].map((k) => `<i style="background:${t[k]}"></i>`).join('')}</div>`;
  const tip = (txt) => `<i class="tipi" title="${esc(txt)}">i</i>`;
  const chk = (k, label, sub, more) => `<label class="cfrow"><span>${label}${more ? tip(more) : ''}${sub ? `<span class="m">${sub}</span>` : ''}</span><input type="checkbox" data-p="${k}" ${p[k] ? 'checked' : ''}></label>`;
  box.innerHTML = `<div class="cfg">
    <div class="cfgsec"><h3>🪄 interfaz ${tip('La interfaz cómoda esconde lo técnico (uso de CPU y memoria, visualizador, atajos con números, datos del archivo), agranda los botones y usa una letra más fácil de leer. Apagala para volver a la interfaz clásica, con todo a la vista. No se borra nada.')}</h3>
      <label class="cfrow"><span>interfaz cómoda<span class="m">más simple y con letras más grandes · apagala para volver a la clásica</span></span><input type="checkbox" data-p="easyUi" ${p.easyUi !== false ? 'checked' : ''}></label>
    </div>
    <div class="cfgsec" id="cfg-profile"><h3>👤 tu perfil ${tip('Tu foto y tu apodo o nombre. Los ven los demás en Juntos, en conectados (si aparecés con tu nombre) y en los regalos que mandás.')}</h3>
      <div class="cfrow"><span class="profrow">${avatarHtml(profName() || '?', myAvatar(), 40)}<span><b>${esc(profName() || 'sin apodo')}</b><span class="m">${myAvatar() ? 'con foto de perfil' : 'sin foto de perfil'}</span></span></span><button class="cb" id="cProfile">editar</button></div>
    </div>
    <div class="cfgsec" id="cfg-bday"><h3>🎂 tu cumpleaños ${tip('Poné tu fecha y el día de tu cumple Petalwave te saluda con fuegos artificiales y te deja un regalo: un tema exclusivo y un mix con tus canciones del año. La semana anterior te avisa cuántos días faltan. Queda guardado solo en tus ajustes.')}</h3>
      <div class="cfrow"><span>día y mes<span class="m">${(() => { const b = p.bday; return b && b.d && b.m ? 'tu cumple: ' + b.d + ' de ' + MONTHS[b.m - 1] : 'para que Petalwave te salude ese día'; })()}</span></span><span><select id="cBdD"><option value="">día</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${p.bday && p.bday.d === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select> <select id="cBdM"><option value="">mes</option>${MONTHS.map((m, i) => `<option value="${i + 1}" ${p.bday && p.bday.m === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></span></div>
      <div class="cfrow"><span>cómo te llamo<span class="m">opcional · para el saludo</span></span><input id="cBdName" class="inp" style="width:170px" maxlength="24" placeholder="tu nombre o apodo" value="${esc((p.bday && p.bday.name) || '')}"></div>
      <label class="cfrow"><span>saludo y regalo de cumple<span class="m">apagalo si no querés festejos</span></span><input type="checkbox" id="cBdOn" ${p.bdayOn !== false ? 'checked' : ''}></label>
      ${p.bday && p.bday.d ? '<div class="cfrow"><span>¿ya es tu cumple?<span class="m">el regalo se abre desde Inicio ese día</span></span><button class="cb sm" id="cBdDel">borrar la fecha</button></div>' : ''}
    </div>
    <div class="cfgsec"><h3>🌐 idioma · language</h3>
      <div class="cfrow"><span>idioma de la interfaz<span class="m" data-raw>Español · English · Português</span></span><select id="cLang" data-raw>${LANGS.map(([v, l]) => `<option value="${v}" ${getLang() === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>
    <div class="cfgsec"><h3>◐ tema</h3>
      <div class="themes">${Object.entries(allThemes()).map(([k, t]) => `<button class="th-card ${p.theme === k ? 'on' : ''}" data-theme="${k}" title="${esc(t.desc)}">${sw(t)}<b>${t.mine ? '✎ ' : ''}${esc(t.name)}</b><div class="m">${esc(t.desc)}</div></button>`).join('')}</div>
      ${chk('intro', 'animación de entrada', 'la flor de Petalwave al abrir la app')}
      ${chk('introSound', 'sonido de entrada', 'un sonido corto y brillante al abrir la app, junto con la flor')}
      ${chk('ambient', 'sonido ambiental en el menú', 'un fondo suave mientras no suena música; se apaga solo cuando ponés una canción', 'Como el menú de una consola: un colchón de sonido tranquilo que respira despacio. Cuando empieza la música se va con un fundido, y vuelve unos segundos después de que la música para. No suena con la app en segundo plano.')}
      ${chk('uiSounds', 'sonidos de la interfaz', 'un tic suave al cambiar de pestaña y un swish en las flechas')}
      <div class="cfrow"><span>volumen del sonido ambiental</span><select data-ps="ambientVol">${[['bajo', 'bajo'], ['medio', 'medio'], ['alto', 'alto']].map(([v, l]) => `<option value="${v}" ${(p.ambientVol || 'medio') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${chk('autoTheme', 'tema automático', 'uno de día y otro de noche', 'Cambia solo de tema según la hora. Si está activo "colores de la carátula", manda la carátula.')}
      <div class="cfrow"><span>de día · de noche<span class="m">desde las ${+p.dayFrom || 7} h · desde las ${+p.nightFrom || 20} h</span></span><span><select data-ps="dayTheme">${Object.entries(allThemes()).map(([k, t]) => `<option value="${k}" ${p.dayTheme === k ? 'selected' : ''}>${esc(t.name || k)}</option>`).join('')}</select> <select data-ps="nightTheme">${Object.entries(allThemes()).map(([k, t]) => `<option value="${k}" ${p.nightTheme === k ? 'selected' : ''}>${esc(t.name || k)}</option>`).join('')}</select></span></div>
      ${chk('dyn', 'colores de la carátula', 'usa los colores de la portada · tecla c', 'Mientras suena algo, los colores del tema se reemplazan por los de la portada de la canción. Elegir un tema lo apaga.')}
      <label class="cfrow"><span>teñir el wallpaper<span class="m">tu imagen toma los colores del tema</span></span><input type="checkbox" id="cWpTint" ${p.wpTint !== false ? 'checked' : ''}></label>
      <div class="cfrow"><span>ventanas${tip('Mantené apretada una ventana medio segundo y arrastrala: al costado para cambiar el orden, a cualquier otro lugar para dejarla flotando, o la principal al otro lado para cambiar el panel de lado. Doble clic en el título de una flotante la devuelve.')}<span class="m">mantené apretado y arrastrá para moverlas · también las secciones de ajustes, desde su título</span></span><span><label class="m" style="margin-right:8px"><input type="checkbox" id="cLock" ${p.layoutLock ? 'checked' : ''}> bloquear</label><button class="cb" id="cLayReset">restablecer</button></span></div>
      <label class="cfrow"><span>mayúscula inicial${tip('Los textos de la interfaz empiezan con mayúscula (Reproducir, Cola, Ajustes…). Tus canciones, artistas, playlists y letras se muestran siempre tal cual.')}<span class="m">botones, menús y títulos de la interfaz</span></span><input type="checkbox" id="cCaps" ${p.caps !== false ? 'checked' : ''}></label>
      <div class="cfrow"><span>wallpaper<span class="m">o arrastrá una imagen a la ventana</span></span><span><button class="cb" id="cWp">elegir</button> <button class="cb" id="cWpDel">quitar</button></span></div>
    </div>
    ${customizerHtml()}
    ${galleryHtml(tip)}
    <div class="cfgsec" id="cfg-fiestas"><h3>🎄 fiestas ${tip('Del 8 de diciembre al 6 de enero: un cartel en Inicio con la cuenta regresiva y música para la ocasión, y fuegos artificiales a las 00:00 de Navidad y de Año Nuevo (si Petalwave está abierto). La nieve cae solo el 24 y 25 de diciembre y el 31 y 1 de enero; no aparece en máximo rendimiento ni sin animaciones.')}</h3>
      <label class="cfrow"><span>decoración de fiestas<span class="m">cuenta regresiva y fuegos del 8/12 al 6/1 · nieve el 24-25 y el 31-1 · corazones el 14 de febrero</span></span><input type="checkbox" data-p="fiestas" ${p.fiestas !== false ? 'checked' : ''}></label>
    </div>
    <div class="cfgsec"><h3>👤 cuentas ${tip('Una sola sesión de Google sirve para YouTube y YouTube Music. La contraseña la escribís en la página de Google; petalwave no la ve ni la guarda.')}</h3>
      <div class="acc-card" id="cAcc"><span class="m">consultando la sesión…</span></div>
      <div id="cAudd"></div>
      <label class="cfrow"><span>usar mi sesión para descargar<span class="m">mejor calidad (Premium: AAC 256 kbps) y menos bloqueos</span></span><input type="checkbox" id="cDlSes" ${p.dlSession !== false ? 'checked' : ''}></label>
      <div class="cfrow"><span>TikTok<span class="m">${p.tiktokUser ? 'conectado como @' + esc(p.tiktokUser) + ' · tus me gusta van a la playlist TikTok ♥' : 'tus me gusta de TikTok a la playlist TikTok ♥ · en YouTube Music (3) → pestaña TikTok'}</span></span><button class="cb" id="cTikTok">${p.tiktokUser ? 'abrir' : 'conectar'}</button></div>
    </div>
    <div class="cfgsec"><h3>▶ reproducción</h3>
      <div class="cfrow"><span>fundido entre canciones${tip('Crossfade: la canción que termina baja mientras la siguiente sube. 0 = corte directo.')}<span class="m">segundos de crossfade</span></span><span><input type="range" min="0" max="10" step="0.5" value="${p.crossfade}" id="cXf"> <b id="cXfV">${p.crossfade} s</b></span></div>
      ${chk('dj', '🎧 modo DJ', 'cruces largos a tempo, entrando en el golpe · ⇅ en la cola ordena por ritmo', 'Petalwave mide el tempo (BPM), dónde cae cada golpe y la energía de cada canción (una sola vez, en tu equipo). Al terminar una canción entra la siguiente justo en un golpe, al mismo tempo (después vuelve sola a su velocidad, sin cambiar el tono) y sin que se pisen los graves. Con el motor nativo de Android no está disponible.')}
      <div class="cfrow"><span>largo del cruce en modo DJ<span class="m">segundos que suenan las dos juntas</span></span><span><input type="range" min="4" max="16" step="1" value="${p.djFade}" id="cDjf"> <b id="cDjfV">${p.djFade} s</b></span></div>
      ${chk('djTempo', 'ajustar el tempo en los cruces', 'la que entra se acomoda al ritmo de la que sale (hasta 8%)')}
      ${chk('djKey', 'mezclar por tono', 'al ordenar la cola, junta canciones de tonalidades que combinan (rueda Camelot)', 'Petalwave detecta la tonalidad de cada canción (por ejemplo 8A = La menor). Las que están al lado en la rueda suenan bien juntas, como hacen los DJ.')}
      ${chk('genCovers', 'portadas generadas', 'las canciones sin portada reciben una imagen única dibujada a partir de su sonido')}
      ${isAndroid ? chk('lockLyrics', '🎤 letra en la pantalla bloqueada', 'la línea que se canta aparece en la notificación', 'Con las canciones que tienen letra con tiempos, la línea que se está cantando reemplaza al artista en la notificación y en la pantalla bloqueada. Funciona con el motor normal.') : ''}
      ${isAndroid ? chk('flipPause', '🙃 dar vuelta el celu pausa', 'boca abajo sobre la mesa: pausa · al levantarlo sigue', 'Usa el sensor de movimiento (no pide permisos). Solo escucha mientras suena la música.') : ''}
      ${isAndroid ? chk('sleepDetect', '😴 dormirte con música', 'de noche, si el celu queda quieto 20 min, baja la música y pausa', 'Entre las 21 y las 7, si mientras suena el celular no se mueve por 20 minutos, la música baja de a poco en un minuto y medio y se pausa. Si lo movés mientras baja, sigue normal. Usa el sensor de movimiento (no pide permisos).') : ''}
      ${isAndroid ? chk('runMode', '🏃 modo correr', 'cuenta tus pasos y elige canciones a ese ritmo', 'Con el celu encima (bolsillo, brazalete), cuenta los pasos por minuto. De las próximas canciones de la cola pone primero la que va a tu ritmo y le ajusta un poquito la velocidad (hasta 6 %, sin cambiar el tono). Cada canción se mide una sola vez, la primera vez que aparece cerca en la cola.') : ''}
      ${isAndroid && window.PetalwaveNative.nativeOn ? `<label class="cfrow"><span>motor nativo de Android (beta)${tip('Hace sonar la música con el reproductor de Android (ExoPlayer) en vez del de la app: gasta menos batería, no se corta con la pantalla apagada y es necesario para Android Auto. Por ahora: ecualizador de Android (las bandas que tenga tu teléfono), sin fundido entre canciones ni volumen parejo, y el visualizador necesita el permiso de micrófono. Se aplica al reiniciar la app.')}<span class="m">necesario para Android Auto · menos batería</span></span><input type="checkbox" id="cNative" ${window.PetalwaveNative.nativeOn() ? 'checked' : ''}></label>` : ''}
      <div class="cfrow"><span>mis gustos<span class="m">géneros y artistas que te gustan, para las recomendaciones</span></span><button class="cb sm" id="cTaste">elegir</button></div>
      ${chk('karaoke', 'letra estilo karaoke', 'la línea que se canta se va llenando de color')}
      ${chk('batterySaver', 'ahorro de batería', 'con menos de 20% y sin cargar, apaga efectos', 'En celulares y notebooks: con poca batería pasa solo a "máximo rendimiento" (sin efectos ni animaciones) y vuelve cuando cargás.')}
      ${chk('autoLevel', 'volumen parejo', 'todas las canciones suenan a un volumen parecido', 'Petalwave mide el volumen real de cada canción mientras suena y la sube o la baja (hasta 8 dB) para que no haya saltos entre una muy baja y una muy fuerte. La medida se recuerda para la próxima vez.')}
      ${chk('devSound', '🎧 sonido según el auricular', 'recuerda el volumen y el ecualizador de cada uno', 'Cada auricular o parlante guarda su volumen y su ecualizador. Cuando lo conectás, Petalwave los pone solo. En Windows reconoce la salida si alguna vez le diste permiso al micrófono (por ejemplo, para reconocer una canción).')}
      ${chk('rediscover', '🔁 redescubrí', 'en Inicio, una canción que escuchabas mucho y hace meses no ponés', 'Una por día, en Inicio. Podés escucharla, poner todas las olvidadas o pedir que no te la muestre más.')}
      ${chk('releases', '🔔 novedades de tus artistas', 'avisa cuando un artista que escuchás mucho saca algo nuevo', 'Cada 12 horas mira en YouTube Music los discos y temas de tus 12 artistas más escuchados. La primera vez solo anota lo que ya existe; después te avisa lo nuevo. Necesita internet.')}
      ${chk('monthlyCard', '📊 tu mes en música', 'al empezar el mes, un resumen del anterior en Inicio', 'Los primeros 10 días de cada mes: cuánto escuchaste, tu artista y tus canciones del mes, y qué cambió. Siempre está en Inicio → 📊 tu mes.')}
      ${chk('diaryCard', '📔 diario musical', 'a la noche, te pregunta cuál fue tu canción del día', 'Desde las 19 h, si escuchaste algo, aparece en Inicio. Tu diario está en Inicio → 📔 diario.')}
      ${chk('gapless', '💿 discos sin cortes', 'en un álbum, una canción entra pegada a la otra', 'Cuando la siguiente de la cola es la próxima pista del mismo disco (por ejemplo un disco en vivo), arranca justo cuando termina la anterior, sin silencio ni fundido.')}
      ${chk('smartGaps', 'transiciones inteligentes', 'salta los silencios largos al principio y al final', 'Si una canción termina con varios segundos de silencio (o arranca callada), pasa a la siguiente sin esperar, con el fundido de arriba.')}
      ${chk('resume', 'reanudar al abrir', 'vuelve a donde quedaste')}
      ${chk('adaptQueue', 'aleatorio inteligente', 'con aleatorio: tus favoritas primero, nada recién escuchado, sin repetir artista seguido, y la cola se acomoda a lo que venís escuchando o salteando', 'El aleatorio no es puro azar: baja lo que sonó hace poco, alterna estilos y artistas, prioriza tus favoritas y cada tanto mete una que no escuchaste. Si salteás varias seguidas (por ejemplo las tranquilas), las próximas de la cola se reordenan hacia lo que sí escuchás enteras.')}
      ${chk('autoRecs', 'cola infinita', 'la música nunca se corta: cuando quedan pocas canciones se suman parecidas (solo para al cerrar Petalwave)', 'Primero suma canciones parecidas a la que suena (radio de YouTube Music), después tus recomendaciones y después tu biblioteca. Minimizado o en la bandeja sigue sonando; se corta solo al cerrar Petalwave del todo (bandeja → Salir). Con "repetir" activado no suma nada.')}
      <label class="cfrow"><span>la ✕ minimiza a la bandeja${tip('Al tocar la cruz, petalwave se esconde ' + (host.linux ? 'en la bandeja del sistema' : 'al lado del reloj de Windows') + ' y la música sigue sonando. Para cerrarlo del todo: clic derecho en la flor de la bandeja → Salir.')}<span class="m">la música sigue sonando · se cierra desde la bandeja</span></span><input type="checkbox" id="cTray" ${p.closeToTray !== false ? 'checked' : ''}></label>
      ${chk('notifyToast', 'aviso al cambiar de canción', 'en la esquina de la ventana')}
      ${chk('notify', host.linux ? 'notificación del sistema' : 'notificación de Windows', 'si petalwave está en segundo plano')}
    </div>
    <div class="cfgsec"><h3>≋ visualizador</h3>
      <div class="cfrow"><span>modo<span class="m">también con la tecla z</span></span><select id="cViz">${MODES.map((m) => `<option value="${m.id}" ${p.viz === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}</select></div>
      <div class="cfrow"><span>cuadros por segundo<span class="m">30 usa menos CPU</span></span><select id="cFps"><option value="30" ${p.fps == 30 ? 'selected' : ''}>30</option><option value="60" ${p.fps == 60 ? 'selected' : ''}>60</option></select></div>
      <div class="cfrow"><span>partículas<span class="m">cantidad en el modo particles</span></span><span><input type="range" min="40" max="400" step="20" value="${p.particles}" id="cPart"> <b id="cPartV">${p.particles}</b></span></div>
    </div>
    <div class="cfgsec"><h3>♫ biblioteca ${tip('petalwave escanea estas carpetas con sus subcarpetas. Formatos: mp3, flac, wav, ogg, opus, m4a, aac, mp4, webm.')}</h3>
      <div class="folders" id="cFolders">${(server.folders || []).map((f) => `<div class="fr"><span title="${esc(f)}">&lrm;${esc(isAndroid ? niceAndroid(f) : f)}&lrm;</span>${isAndroid ? '' : `<button class="cb sm" data-open="${esc(f)}">abrir</button>`}${isAndroid && f === server.downloadDir ? '<span class="m" title="ahí se guardan tus descargas">descargas</span>' : `<button class="cb sm danger" data-rmf="${esc(f)}">quitar</button>`}</div>`).join('')}</div>
      <div class="cfrow"><span>${D.tracks.length} canciones<span class="m">${isAndroid ? 'en tu celular' : 'en tu PC'}</span></span><span><button class="cb" id="cAddF">+ carpeta</button> <button class="cb" id="cScan">reescanear</button></span></div>
    </div>
    <div class="cfgsec"><h3>⇣ descargas</h3>
      <div class="cfrow"><span>carpeta de destino<span class="m" style="word-break:break-all">${esc(server.downloadDir || '')}</span></span><button class="cb" id="cDest">cambiar</button></div>
      <label class="cfrow"><span>videos (mp4) a la carpeta Descargas${tip('Los videos se guardan en tu carpeta Descargas' + (host.linux ? '' : ' de Windows') + ', así los encontrás fácil y los podés pasar al celular o a WhatsApp. Siguen apareciendo en la biblioteca de Petalwave. La música sigue yendo a la carpeta de destino.')}<span class="m" style="word-break:break-all">${esc(server.videoDir || '')}</span></span><span><input type="checkbox" id="cVidDl" ${server.videoToDownloads !== false ? 'checked' : ''}> <button class="cb sm" id="cVidDir">cambiar</button> <button class="cb sm" data-open="${esc(server.videoDir || '')}">abrir</button></span></label>
      ${chk('dlAsk', 'preguntar MP3 o MP4 al descargar', 'al tocar "descargar" en una canción o lista te pregunta si la querés en audio o en video')}
      <div class="cfrow"><span>si no pregunta, bajar en<span class="m">lo que se usa cuando la pregunta está apagada</span></span><select id="cDlPick"><option value="mp3">🎵 MP3 (audio)</option><option value="mp4">🎬 MP4 (video)</option></select></div>
      <label class="cfrow"><span>descargas inteligentes${tip('Petalwave baja solo tus ♥ que todavía suenan online y lo mejor de "descubrí", para que tengas tu música sin internet. Primero tus ♥, después lo que escuchás seguido y las recomendaciones que más coinciden con vos. Como mucho 10 cada 12 horas, hasta el límite que elijas. Las que ya bajó no se vuelven a contar.')}<span class="m">baja solo tus favoritas para escuchar sin internet</span></span><input type="checkbox" data-p="smartDl" ${p.smartDl ? 'checked' : ''}></label>
      <div class="cfrow"><span>límite de descargas inteligentes<span class="m" id="cSdlInfo"></span></span><span><select id="cSdlMax">${[20, 50, 100, 200, 500].map((n) => `<option value="${n}" ${+p.smartDlMax === n ? 'selected' : ''}>${n} canciones</option>`).join('')}</select> <button class="cb sm" id="cSdlNow">bajar ahora</button></span></div>
      <div class="cfrow"><span>dejar libre como mínimo${tip('Las descargas automáticas (inteligentes, canciones que escuchás y playlists "mantener sin internet") nunca llenan el disco: si el espacio libre baja de esto, se pausan y te avisa. Lo que bajás vos a mano no se frena.')}<span class="m" id="cFreeInfo">espacio libre: …</span></span><select id="cMinFree">${[[512, '500 MB'], [1024, '1 GB'], [2048, '2 GB'], [5120, '5 GB'], [10240, '10 GB'], [20480, '20 GB']].map(([v, l]) => `<option value="${v}" ${minFreeMB() === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${isAndroid ? `<label class="cfrow"><span>solo con WiFi<span class="m">no gasta tus datos móviles</span></span><input type="checkbox" data-p="smartDlWifi" ${p.smartDlWifi !== false ? 'checked' : ''}></label>` : ''}
      <div class="cfrow"><span>simultáneas${tip('Más de 2 a la vez aumenta el riesgo de que YouTube bloquee las descargas por un rato.')}<span class="m">recomendado: 2</span></span><select id="cConc">${[1, 2, 3, 4].map((n) => `<option ${server.concurrency == n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    </div>
    <div class="cfgsec" id="cfg-offline"><h3>✈ sin internet ${tip('Las canciones online que escuchás (más de 30 s) se guardan solas en Petalwave, no en tu carpeta de música. Sin internet suenan esas y las de tu biblioteca; la cola saltea las que no están guardadas. Cuando se llena el espacio se borran las que hace más que no escuchás. Letras y portadas que ya viste también quedan guardadas.')}</h3>
      ${chk('offlineAuto', 'guardar lo que escucho', 'cada canción online que escuchás queda para escucharla sin internet')}
      ${chk('offlineLyrics', 'guardar las letras', 'la letra de lo que escuchás y guardás queda para verla sin internet', 'A los 20 segundos de cada canción (también las de tu biblioteca) se busca su letra y queda guardada. En la ventana ✈ podés guardar de una vez las letras de toda tu música.')}
      ${chk('podAuto', 'guardar los capítulos nuevos', 'de los podcasts que seguís (biblioteca → podcasts)', 'Cada 3 horas Petalwave mira si salió un capítulo nuevo de los podcasts que seguís y lo guarda para escucharlo sin internet.' + (isAndroid ? ' Con "guardar solo con WiFi" activado, espera al WiFi.' : ''))}
      ${isAndroid ? chk('offlineWifi', 'guardar solo con WiFi', 'no gasta tus datos móviles') : ''}
      <div class="cfrow"><span>espacio para lo guardado<span class="m" id="cOffInfo">…</span></span><span><select id="cOffMax">${[[250, '250 MB'], [500, '500 MB'], [1024, '1 GB'], [2048, '2 GB'], [5120, '5 GB'], [10240, '10 GB']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select> <button class="cb sm" id="cOffClear">borrar lo guardado</button></span></div>
      ${chk('offlineMode', 'modo sin internet', 'no usar internet para la música: solo suena lo guardado (para ahorrar datos o en el avión)')}
      <div class="cfrow"><span>qué puedo escuchar sin internet</span><button class="cb sm" id="cOffOpen">✈ ver</button></div>
    </div>
    <div class="cfgsec" id="cfg-alarm"><h3>⏰ alarma ${tip(isAndroid ? 'Suena aunque el celular esté bloqueado o Petalwave cerrado (usa la alarma del sistema). El volumen sube de a poco hasta el tuyo.' : 'Petalwave tiene que estar abierto (aunque sea minimizado o en la bandeja) y la PC encendida, sin suspender. El volumen sube de a poco hasta el tuyo.')}</h3>
      <label class="cfrow"><span>despertarme con música<span class="m" id="cAlInfo"></span></span><input type="checkbox" id="cAlOn"></label>
      <div class="cfrow"><span>hora</span><input type="time" id="cAlTime" class="inp"></div>
      <div class="cfrow"><span>días<span class="m">sin ninguno marcado: todos los días</span></span><span class="aldays" id="cAlDays"></span></div>
      <div class="cfrow"><span>qué suena</span><select id="cAlSrc"></select></div>
      <div class="cfrow"><span>el volumen sube en</span><select id="cAlRamp">${[1, 2, 3, 5, 10].map((n) => `<option value="${n}">${n} min</option>`).join('')}</select></div>
      <div class="cfrow"><span>posponer</span><select id="cAlSnz">${[5, 10, 15, 20].map((n) => `<option value="${n}">${n} min</option>`).join('')}</select></div>
      <div class="cfrow"><span>probar cómo suena</span><button class="cb sm" id="cAlTest">⏰ probar ahora</button></div>
    </div>
    ${isAndroid ? '' : `<div class="cfgsec" id="cfg-remote"><h3>📱 control remoto ${tip('Maneja Petalwave de esta PC desde el celular, sin instalar nada: play, siguiente, volumen, ♥ y la cola. Los dos tienen que estar en la misma WiFi. Sin la clave del código QR nadie puede usarlo; "cambiar la clave" desconecta a los celulares que ya estaban.')}</h3>
      <label class="cfrow"><span>manejar desde el celular<span class="m" id="cRmInfo">apagado</span></span><input type="checkbox" id="cRm"></label>
      <div class="cfrow"><span>conectar un celular</span><button class="cb sm" id="cRmQr">📱 mostrar código QR</button></div>
    </div>`}
    ${gsyncSettingsHtml(tip)}
    ${linkSettingsHtml(tip)}
    <div class="cfgsec" id="cfg-conn"><h3>⇄ conexiones</h3>
      ${isAndroid ? '' : `<label class="cfrow"><span>Discord${tip('Muestra "Escuchando <canción>" en tu perfil de Discord, con la portada y el tiempo. Habla con la app de Discord abierta en esta PC: no pide tu cuenta ni tu contraseña. Aparece como "Escuchando Petalwave" con el logo.')}<span class="m" id="cDcInfo">mostrar lo que escuchás en tu perfil</span></span><input type="checkbox" id="cDc" ${p.discord ? 'checked' : ''}></label>
      <details class="cfadv"><summary class="m">avanzado: usar mi propia aplicación de Discord</summary><div class="cfrow"><span>ID de tu aplicación<span class="m">vacío = la de Petalwave · discord.com/developers → Application ID</span></span><input id="cDcId" class="inp" style="width:190px" inputmode="numeric" placeholder="la de Petalwave" value="${esc(p.discordId || '')}"></div></details>`}
      <div class="cfrow"><span>Last.fm${tip('Registra en tu perfil de Last.fm cada canción que escuchás (la mitad o 4 minutos), y tus ♥. Sin internet se guardan y se mandan después. Necesita una clave de API gratis: last.fm/api/account/create (podés poner cualquier nombre y dejar vacío el callback).')}<span class="m" id="cLfInfo">${p.lastfm && p.lastfm.user ? 'conectado como ' + esc(p.lastfm.user) : 'registrá lo que escuchás en tu perfil'}</span></span><span>${p.lastfm && p.lastfm.user ? '<button class="cb sm" id="cLfOff">desconectar</button>' : '<button class="cb sm" id="cLfOn">conectar</button>'}</span></div>
      ${p.lastfm && p.lastfm.user ? chk('lastfmOn', 'registrar lo que escucho', 'apagalo para escuchar sin que quede en Last.fm') : `<div class="cfrow"><span>clave de API<span class="m">last.fm/api/account/create</span></span><input id="cLfKey" class="inp" style="width:190px" placeholder="API key" value="${esc((p.lastfm || {}).key || '')}"></div>
      <div class="cfrow"><span>secreto compartido<span class="m">el "Shared secret" de la misma página</span></span><input id="cLfSec" class="inp" style="width:190px" type="password" placeholder="Shared secret" value="${esc((p.lastfm || {}).secret || '')}"></div>`}
    </div>
    <div class="cfgsec"><h3>≡ letras ${tip('Orden de búsqueda: archivo .lrc o .txt con el mismo nombre del audio → letra guardada dentro del archivo → YouTube Music → LRCLIB.')}</h3>
      <label class="cfrow"><span>YouTube Music${tip('Las mismas letras que muestra YouTube Music (LyricFind / Musixmatch), sincronizadas cuando existen. Vía ytmusicapi.')}<span class="m">letras oficiales, sincronizadas</span></span><input type="checkbox" id="cLrcY" ${server.lyricsYtm !== false ? 'checked' : ''}></label>
      <label class="cfrow"><span>LRCLIB${tip('Base abierta y comunitaria de letras (lrclib.net). Envía artista, título y duración de la canción.')}<span class="m">base abierta de internet</span></span><input type="checkbox" id="cLrc" ${server.lyricsOnline ? 'checked' : ''}></label>
    </div>
    <div class="cfgsec"><h3>⌨ atajos de teclado ${tip('Clic en un atajo y apretá la tecla nueva. Esc cancela.')}</h3>
      <div class="keys" id="cKeys">${Object.keys(DEFAULT_SHORTCUTS).map((k) => `<span>${esc(SHORTCUT_LABELS[k] || k)}</span><button class="cb sm" data-key="${k}">${esc(pretty(p.shortcuts[k]))}</button>`).join('')}</div>
      <div class="cfrow"><span></span><button class="cb" id="cKeysReset">restaurar</button></div>
    </div>
    <div class="cfgsec"><h3>⚡ rendimiento ${tip('Elegí cuánto gasta petalwave. Tus ajustes no se borran: el modo solo apaga efectos mientras está puesto. También con el botón de la barra de arriba.')}</h3>
      <label class="cfrow"><span>🖥 adaptar al equipo${tip('Petalwave mide la memoria (RAM), los núcleos y la velocidad del procesador al abrir, y en equipos viejos o modestos pone solo un modo más liviano (por ejemplo, en una PC de 2 GB: máximo rendimiento, y gasta menos en segundo plano). Si elegís un modo a mano, se respeta.')}<span class="m">${esc(hwInfo() ? hwText() + ' → nivel ' + (TIERS[hwInfo().tier] || {}).name : 'se mide al abrir Petalwave')}</span></span><input type="checkbox" data-p="perfAuto" ${p.perfAuto !== false ? 'checked' : ''}></label>
      <div class="perfs">${Object.entries(PERF).map(([k, m]) => `<button class="perf-o ${perf() === k ? 'on' : ''}" data-perf="${k}"><b>${m.icon} ${esc(m.name)}</b><span class="m">${esc(m.desc)}</span></button>`).join('')}</div>
      ${chk('blur', 'desenfoque de fondo', 'apagalo si la PC va lenta')}
      ${chk('anim', 'animaciones')}
      ${chk('compact', 'modo compacto', 'filas chicas, sin visualizador · tecla k')}
      <label class="cfrow"><span>carátulas livianas en las listas${tip('En las listas las carátulas se ven chiquitas: con esto se cargan en miniatura (128 px) en vez de tamaño completo. Gasta menos memoria, sobre todo con bibliotecas grandes. La carátula grande del reproductor siempre se ve en calidad completa.')}<span class="m">menos memoria; se ven igual de nítidas</span></span><input type="checkbox" id="cThumbs" ${p.thumbs !== false ? 'checked' : ''}></label>
      <div class="m" id="cMem" style="margin-top:8px"></div>
    </div>
    <div class="cfgsec"><h3>❀ acerca de</h3>
      <div class="cfrow"><span>versión <b id="cVer">…</b><span class="m" id="cVerSub">buscando actualizaciones…</span></span><span><button class="cb" id="cUpd">buscar actualizaciones</button></span></div>
      <label class="cfrow"><span>avisarme si hay versión nueva<span class="m">consulta GitHub al abrir (no manda datos tuyos)</span></span><input type="checkbox" id="cAutoUpd" ${p.autoUpdate !== false ? 'checked' : ''}></label>
      <div class="cfrow"><span>¿algo no anda o tenés una idea?<span class="m">se abre un formulario en GitHub (necesitás una cuenta gratis) · no manda datos tuyos, solo la versión</span></span><span><button class="cb sm" id="cBug">🐞 avisar un error</button> <button class="cb sm" id="cIdea">💡 sugerir algo</button></span></div>
      <div id="cSupportBox">${supportRowHtml()}</div>
      <div class="m">ventana ${host.electron ? 'de Linux (Electron)' : host.native ? 'nativa (WebView2)' : 'en navegador'} · datos en <code>${host.linux ? '~/.local/share/petalwave/data' : 'petalwave\\data'}</code></div>
      <div class="m" style="margin-top:6px">usalo con música propia, libre o con permiso. No esquiva DRM ni restricciones de las plataformas.</div>
    </div>
  </div>`;

  box.querySelectorAll('[data-theme]').forEach((b) => (b.onclick = () => setTheme(b.dataset.theme)));
  box.querySelectorAll('[data-perf]').forEach((b) => (b.onclick = () => setPerf(b.dataset.perf)));
  if (box._offPerf) box._offPerf();
  box._offPerf = bus.on('perf', () => box.querySelectorAll('[data-perf]').forEach((b) => b.classList.toggle('on', b.dataset.perf === perf())));
  bindCustomizer(box, () => { const y = box.scrollTop; renderSettings().then(() => (box.scrollTop = y)); });
  // las secciones de ajustes también se ordenan manteniendo apretado su título
  if (box._offSort) box._offSort();
  box._offSort = bindCfgSort(box.querySelector('.cfg'));
  // mantener tarjetas y casilla al día (también si el tema se cambia con la tecla t o la barra)
  const syncTheme = () => {
    box.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('on', x.dataset.theme === P.get('theme')));
    const d = box.querySelector('[data-p="dyn"]'); if (d) d.checked = !!P.get('dyn');
  };
  if (box._offTheme) box._offTheme();
  box._offTheme = bus.on('theme:changed', syncTheme);
  const nv = $('#cNative'); if (nv) nv.onchange = async () => {
    window.PetalwaveNative.nativeEngine(nv.checked);
    if (await confirm2('Motor nativo', nv.checked ? 'Para usar el motor nativo hay que reiniciar Petalwave. ¿Reiniciar ahora? (la música se corta un segundo)' : 'Para volver al motor de siempre hay que reiniciar Petalwave. ¿Reiniciar ahora?', 'reiniciar')) location.reload();
  };
  const ct = $('#cTaste'); if (ct) ct.onclick = () => import('./welcome.js').then((m) => m.askTaste());
  // avisar errores y sugerencias: formularios de GitHub con la versión ya completada
  const issue = (tpl) => { const v = (($('#cVer') || {}).textContent || '').trim(); window.open('https://github.com/nahux1/PETALWAVE/issues/new?template=' + tpl + (/^[\d.]+$/.test(v) ? '&version=' + encodeURIComponent(v + (window.PetalwaveNative ? ' (Android)' : ' (Windows)')) : ''), '_blank'); };
  const cb = $('#cBug'); if (cb) cb.onclick = () => issue('error.yml');
  const ci = $('#cIdea'); if (ci) ci.onclick = () => issue('sugerencia.yml');
  const sb = $('#cSupportBox'); if (sb) { bindSupportRow(sb); if (!sb._on) { sb._on = true; bus.on('support', () => { const x = $('#cSupportBox'); if (x) { x.innerHTML = supportRowHtml(); bindSupportRow(x); } }); } }
  box.querySelectorAll('[data-ps]').forEach((s) => (s.onchange = () => { P.set(s.dataset.ps, s.value); bus.emit('prefs', s.dataset.ps); }));
  box.querySelectorAll('[data-p]').forEach((c) => (c.onchange = () => {
    const k = c.dataset.p;
    if (k === 'dyn') return setDyn(c.checked);
    if (k === 'dj') return import('./dj.js').then((m) => { m.toggleDj(c.checked); c.checked = !!P.get('dj'); });
    P.set(k, c.checked); bus.emit('prefs', k);
  }));
  import('./offline.js').then(async (O) => {
    const info = () => { const s = O.offlineState(); const el = $('#cOffInfo'); if (el) el.textContent = `${s.cached.size} canciones guardadas · ${fmtSize(s.bytes)}${s.saving ? ` · guardando ${s.saving}…` : ''}`; const sel = $('#cOffMax'); if (sel && s.maxMB) { if (![...sel.options].some((o) => +o.value === s.maxMB)) sel.add(new Option(s.maxMB + ' MB', s.maxMB)); sel.value = String(s.maxMB); } };
    await O.refreshOffline(); info();
    const sel = $('#cOffMax'); if (sel) sel.onchange = async () => { await api.post('/api/offline/config', { maxMB: +sel.value }); await O.refreshOffline(); info(); toast('espacio para lo guardado: ' + sel.options[sel.selectedIndex].text, { ms: 1500 }); };
    const clr = $('#cOffClear'); if (clr) clr.onclick = async () => { if (!(await confirm2('Borrar lo guardado', `¿Borrar las ${O.offlineState().cached.size} canciones online guardadas? Tu biblioteca no se toca.`, 'borrar', true))) return; await O.removeOffline({ all: true }); info(); toast('listo: se borró lo guardado'); };
    const op = $('#cOffOpen'); if (op) op.onclick = () => O.openOffline();
    const md = box.querySelector('[data-p="offlineMode"]'); if (md) md.addEventListener('change', () => O.setOfflineMode(md.checked));
  });
  bindLinkSettings();
  bindGsyncSettings();
  if (!isAndroid) import('./remotectl.js').then(async (Rm) => {
    const c = $('#cRm'), info = $('#cRmInfo'); if (!c) return;
    const show = (s) => { c.checked = !!s.on; info.textContent = s.on ? (s.urls.length ? 'activado · ' + s.urls[0].replace(/^http:\/\/|\/$/g, '') : 'activado, pero la PC no está en una red') : s.error ? 'no se pudo: ' + s.error : 'apagado'; };
    show(await Rm.remoteStatus());
    c.onchange = async () => { const s = await Rm.setRemote(c.checked); show(s); if (s.on) Rm.showRemoteQr(); };
    $('#cRmQr').onclick = async () => { if (!c.checked) { c.checked = true; show(await Rm.setRemote(true)); } Rm.showRemoteQr(); };
  });
  import('./alarm.js').then((A) => {
    const c = A.alarmCfg(), on = $('#cAlOn'); if (!on) return;
    const save = (x) => { A.setAlarm(x); show(); };
    const show = () => { const el = $('#cAlInfo'); if (el) el.textContent = A.alarmCfg().on ? 'próxima: ' + A.describeAlarm() : 'apagada'; };
    on.checked = c.on; on.onchange = () => save({ on: on.checked });
    const tm = $('#cAlTime'); tm.value = c.time; tm.onchange = () => { if (!tm.value) return; on.checked = true; save({ time: tm.value, on: true }); };
    const dd = $('#cAlDays');
    dd.innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="cb sm ${c.days.includes(d) ? 'on' : ''}" data-d="${d}">${A.DAY_NAMES[d]}</button>`).join('');
    dd.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { b.classList.toggle('on'); save({ days: [...dd.querySelectorAll('.on')].map((x) => +x.dataset.d) }); }));
    const src = $('#cAlSrc');
    src.innerHTML = [['liked', '♥ mis me gusta'], ['library', 'toda mi biblioteca'], ['last', 'la última cola'], ...D.playlists.filter((p) => p.id !== 'liked').map((p) => ['pl:' + p.id, '♫ ' + p.name])].map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    src.value = c.source; if (!src.value) src.value = 'liked'; src.onchange = () => save({ source: src.value });
    const rp = $('#cAlRamp'); rp.value = String(c.ramp); rp.onchange = () => save({ ramp: +rp.value });
    const sz = $('#cAlSnz'); sz.value = String(c.snooze); sz.onchange = () => save({ snooze: +sz.value });
    $('#cAlTest').onclick = () => A.ring();
    show();
  });
  import('./integrations.js').then(async (I) => {
    const dc = $('#cDc'), di = $('#cDcId'), dinfo = $('#cDcInfo');
    const dshow = async () => { if (!dinfo) return; const s = await I.discordStatus(); dinfo.textContent = !P.get('discord') ? 'mostrar lo que escuchás en tu perfil' : s.connected ? 'conectado' + (s.user ? ' como ' + s.user : '') + ' ✓' : 'esperando a Discord (tiene que estar abierto)'; };
    if (dc) dc.onchange = async () => { await I.setDiscord(dc.checked, di ? di.value : undefined); setTimeout(dshow, 1500); };
    if (di) di.onchange = async () => { await I.setDiscord(P.get('discord') === true, di.value); setTimeout(dshow, 1500); };
    dshow();
    const on = $('#cLfOn'), off = $('#cLfOff'), info = $('#cLfInfo');
    if (on) on.onclick = async () => {
      const k = ($('#cLfKey') || {}).value || '', s = ($('#cLfSec') || {}).value || '';
      if (!/^[0-9a-f]{32}$/i.test(k.trim()) || !/^[0-9a-f]{32}$/i.test(s.trim())) return toast('pegá la clave de API y el secreto de Last.fm (32 letras y números cada uno)', { kind: 'warn', sub: 'se crean gratis en last.fm/api/account/create' });
      on.disabled = true; if (info) info.textContent = 'autorizá Petalwave en la página de Last.fm que se abrió…';
      try { const u = await I.lastfmConnect(k, s); toast('Last.fm conectado como ' + u + ' ✓'); renderSettings(); }
      catch (e) { toast(e.message, { kind: 'err' }); on.disabled = false; if (info) info.textContent = 'no se pudo conectar'; }
    };
    if (off) off.onclick = () => { I.lastfmDisconnect(); toast('Last.fm desconectado'); renderSettings(); };
    if (info && I.pendingScrobbles() && I.lastfmUser()) info.textContent += ` · ${I.pendingScrobbles()} para mandar cuando haya internet`;
  });
  const cpf = $('#cProfile'); if (cpf) cpf.onclick = () => import('./profile.js').then((m) => m.editProfile().then(() => { const y = $('#cfgBody').scrollTop; renderSettings().then(() => ($('#cfgBody').scrollTop = y)); }));
  // cumpleaños
  const bdSave = () => {
    const d = +$('#cBdD').value, m = +$('#cBdM').value, name = $('#cBdName').value.trim().slice(0, 24);
    if (!d || !m) { if (!d && !m) { P.set('bday', null); bus.emit('prefs', 'bday'); } return; }
    const last = new Date(2024, m, 0).getDate();
    if (d > last) return toast(MONTHS[m - 1] + ' tiene ' + last + ' días', { kind: 'warn' });
    const had = P.get('bday');
    P.set('bday', { d, m, name }); bus.emit('prefs', 'bday');
    if (!had || had.d !== d || had.m !== m) toast('🎂 listo: tu cumple es el ' + d + ' de ' + MONTHS[m - 1], { sub: 'ese día Petalwave te deja un regalo', ms: 3000 });
  };
  $('#cBdD').onchange = bdSave; $('#cBdM').onchange = bdSave; $('#cBdName').onchange = bdSave;
  $('#cBdOn').onchange = (e) => { P.set('bdayOn', e.target.checked); bus.emit('prefs', 'bdayOn'); };
  const bdDel = $('#cBdDel'); if (bdDel) bdDel.onclick = () => { P.set('bday', null); bus.emit('prefs', 'bday'); const y = $('#cfgBody').scrollTop; renderSettings().then(() => ($('#cfgBody').scrollTop = y)); toast('fecha de cumpleaños borrada', { ms: 1600 }); };
  const lg = $('#cLang'); if (lg) lg.onchange = () => setLang(lg.value);
  const dp = $('#cDlPick'); if (dp) { dp.value = P.get('dlPick') === 'mp4' ? 'mp4' : 'mp3'; dp.onchange = () => P.set('dlPick', dp.value); }
  import('./recognize.js').then((m) => m.auddSettings($('#cAudd')));
  // cuentas
  const paintAcc = (st) => {
    const el = $('#cAcc'); if (!el) return;
    if (st && st.auth) {
      el.innerHTML = `${st.account && st.account.photo ? `<img src="${esc(st.account.photo)}" referrerpolicy="no-referrer">` : '<i class="av">♪</i>'}<div><b data-raw>${esc((st.account && st.account.name) || 'cuenta de Google')}</b><span class="m">conectada a YouTube y YouTube Music</span></div><span class="sp"></span><button class="cb sm" id="cAccSw">cambiar cuenta</button><button class="cb sm danger" id="cAccOut">cerrar sesión</button>`;
      $('#cAccSw').onclick = login; $('#cAccOut').onclick = logout;
    } else {
      el.innerHTML = `<i class="av">◌</i><div><b>sin sesión</b><span class="m">${host.canLogin ? 'iniciá sesión para tus me gusta, playlists e historial y descargas en mejor calidad' : 'abrí petalwave.exe para iniciar sesión (en el navegador no se puede)'}</span></div><span class="sp"></span>${host.canLogin ? '<button class="go" id="cAccIn">iniciar sesión con Google</button>' : ''}`;
      const b = $('#cAccIn'); if (b) b.onclick = login;
    }
  };
  if (box._offAcc) box._offAcc();
  box._offAcc = bus.on('ytm:status', paintAcc);
  loadStatus().then(paintAcc);
  $('#cDlSes').onchange = (e) => { P.set('dlSession', e.target.checked); const d = P.get('dl'); d.cookies = e.target.checked ? 'txt' : ''; P.save(); bus.emit('dl:prefs'); };
  $('#cTikTok').onclick = () => { bus.emit('ws', 'sync'); document.querySelector('[data-yt="tiktok"]')?.click(); };
  $('#cThumbs').onchange = (e) => { P.set('thumbs', e.target.checked); bus.emit('prefs', 'thumbs'); toast(e.target.checked ? 'carátulas livianas activadas' : 'carátulas en tamaño completo', { ms: 1600 }); };
  $('#cLayReset').onclick = () => { resetLayout(); resetCfgOrder(); const y = box.scrollTop; renderSettings().then(() => (box.scrollTop = y)); };
  $('#cLock').onchange = (e) => { P.set('layoutLock', e.target.checked); toast(e.target.checked ? 'ventanas bloqueadas' : 'ya podés mover las ventanas', { ms: 1500 }); };
  $('#cTray').onchange = (e) => { P.set('closeToTray', e.target.checked); host.send('tray:' + (e.target.checked ? 1 : 0)); };
  $('#cCaps').onchange = (e) => setCaps(e.target.checked);
  $('#cWpTint').onchange = (e) => { P.set('wpTint', e.target.checked); document.body.classList.toggle('wptint', e.target.checked); };
  $('#cXf').oninput = (e) => { P.set('crossfade', +e.target.value); $('#cXfV').textContent = e.target.value + ' s'; };
  $('#cDjf').oninput = (e) => { P.set('djFade', +e.target.value); $('#cDjfV').textContent = e.target.value + ' s'; };
  $('#cViz').onchange = (e) => setMode(e.target.value);
  $('#cFps').onchange = (e) => P.set('fps', +e.target.value);
  $('#cPart').oninput = (e) => { P.set('particles', +e.target.value); $('#cPartV').textContent = e.target.value; };
  $('#cWp').onclick = () => $('#tWp').click();
  $('#cWpDel').onclick = () => api.del('/api/wallpaper').then(() => bus.emit('wallpaper'));
  $('#cAddF').onclick = async () => {
    const f = await host.pickFolder('Carpeta con música para agregar a la biblioteca');
    if (!f) return;
    try { await api.post('/api/library/folders', { add: f }); toast('carpeta agregada: escaneando…'); renderSettings(); } catch (e) { toast(e.message, { kind: 'err' }); }
  };
  $('#cScan').onclick = () => { api.post('/api/library/rescan'); toast('reescaneando…', { ms: 1400 }); };
  box.querySelectorAll('[data-rmf]').forEach((b) => (b.onclick = async () => {
    if (!(await confirm2('Quitar carpeta', `¿Dejar de escanear <b>${esc(b.dataset.rmf)}</b>? Los archivos no se borran.`, 'quitar'))) return;
    try { await api.post('/api/library/folders', { remove: b.dataset.rmf }); toast('carpeta quitada', { ms: 1500 }); renderSettings(); }
    catch (e) { toast(e.message, { kind: 'err' }); }
  }));
  box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => api.post('/api/open', { path: b.dataset.open })));
  $('#cDest').onclick = async () => {
    if (isAndroid) return toast('En Android las descargas van siempre a Música/Petalwave (y los videos a Descargas/Petalwave)', { kind: 'warn' });
    const f = await host.pickFolder('Carpeta donde guardar las descargas');
    if (!f) return;
    try { const s = await api.post('/api/settings', { downloadDir: f }); setDest(s.downloadDir); renderSettings(); toast('las descargas van a ' + s.downloadDir); } catch (e) { toast(e.message, { kind: 'err' }); }
  };
  { const n = smartDone().length; const el = $('#cSdlInfo'); if (el) el.textContent = `bajadas solas hasta ahora: ${n}`; }
  $('#cSdlMax').onchange = (e) => { P.set('smartDlMax', +e.target.value); };
  const freeInfo = async () => { const d = await diskInfo(true), el = $('#cFreeInfo'); if (el && d) el.textContent = `espacio libre ahora: ${fmtSize(d.freeMB * 1048576)}${d.freeMB < minFreeMB() ? ' · las automáticas están en pausa' : ''}`; };
  freeInfo();
  $('#cMinFree').onchange = (e) => { P.set('minFreeMB', +e.target.value); freeInfo(); toast('las descargas automáticas dejan libre ' + e.target.selectedOptions[0].text, { ms: 1800 }); };
  $('#cSdlNow').onclick = async () => {
    if (!P.get('smartDl')) { P.set('smartDl', true); const c = box.querySelector('[data-p="smartDl"]'); if (c) c.checked = true; }
    const r = await runSmartDl({ force: true });
    if (r.skipped === 'poco espacio') toast('no hay espacio: Petalwave deja libre ' + $('#cMinFree').selectedOptions[0].text, { sub: 'liberá espacio o bajá el mínimo', kind: 'warn' });
    else if (r.skipped) toast(r.skipped === 'límite' ? 'llegaste al límite: subilo para bajar más' : r.skipped === 'solo con WiFi' ? 'estás con datos móviles: conectate a WiFi (o apagá "solo con WiFi")' : r.skipped, { kind: 'warn' });
    else if (r.error) toast(r.error, { kind: 'err' });
    else if (!r.queued) toast('no hay nada nuevo para bajar', { sub: 'tocá ♥ en canciones online o mirá "descubrí"', ms: 2200 });
  };
  $('#cVidDl').onchange = (e) => api.post('/api/settings', { videoToDownloads: e.target.checked }).then(() => toast(e.target.checked ? 'los videos van a la carpeta Descargas' : 'los videos van a la carpeta de destino', { ms: 1800 }));
  $('#cVidDir').onclick = async (e) => {
    e.preventDefault();
    if (isAndroid) return toast('En Android los videos van siempre a Descargas/Petalwave', { kind: 'warn' });
    const f = await host.pickFolder('Carpeta donde guardar los videos (mp4)');
    if (!f) return;
    try { await api.post('/api/settings', { videoDir: f, videoToDownloads: true }); renderSettings(); toast('los videos van a ' + f); } catch (err) { toast(err.message, { kind: 'err' }); }
  };
  $('#cConc').onchange = (e) => api.post('/api/settings', { concurrency: +e.target.value });
  $('#cLrcY').onchange = (e) => api.post('/api/settings', { lyricsYtm: e.target.checked }).then(() => toast(e.target.checked ? 'letras de YouTube Music activadas' : 'letras de YouTube Music desactivadas'));
  $('#cLrc').onchange = (e) => api.post('/api/settings', { lyricsOnline: e.target.checked }).then(() => toast(e.target.checked ? 'letras online activadas' : 'letras online desactivadas'));
  // atajos
  let rec = null;
  $('#cKeys').addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]'); if (!b) return;
    if (rec) rec.classList.remove('rec');
    rec = b; b.classList.add('rec'); b.textContent = 'apretá una tecla…';
  });
  const onKey = (e) => {
    if (!rec) return;
    e.preventDefault(); e.stopPropagation();
    const id = rec.dataset.key;
    if (e.key === 'Escape') { rec.textContent = pretty(P.get('shortcuts')[id]); rec.classList.remove('rec'); rec = null; return; }
    const k = keyName(e); if (!k) return;
    const sc = P.get('shortcuts');
    const clash = Object.keys(sc).find((x) => x !== id && sc[x] === k);
    if (clash) { sc[clash] = ''; toast(`«${pretty(k)}» se sacó de «${SHORTCUT_LABELS[clash]}»`, { kind: 'warn' }); }
    sc[id] = k; P.save();
    rec.classList.remove('rec'); rec = null;
    renderSettings();
  };
  document.removeEventListener('keydown', box._onKey, true);
  box._onKey = onKey;
  document.addEventListener('keydown', onKey, true);
  $('#cKeysReset').onclick = () => { P.set('shortcuts', { ...DEFAULT_SHORTCUTS }); renderSettings(); toast('atajos restaurados'); };
  const paintMem = (s) => {
    const m = $('#cMem'); if (!m) return;
    if (s.host === 'android') { m.textContent = 'memoria de la app: no disponible en Android'; return; }
    const names = { node: 'Node.js', msedge: 'WebView2', petalwave: 'ventana' };
    const parts = (s.appMemParts || []).map((p) => `${names[p.name.toLowerCase()] || p.name}: ${p.mb} MB`).join(' · ');
    const js = performance.memory ? ` · heap de JavaScript: ${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : '';
    m.textContent = `Petalwave completo: ${s.appMem} MB${s.appMemComplete ? '' : ' (medición parcial' + (s.appMemNote ? ': ' + s.appMemNote : '') + ')'}${parts ? ' · ' + parts : ''} · RAM del sistema: ${s.ramUsed}/${s.ramTotal} MB (${s.ram}%)${js}`;
  };
  if (box._offSys) box._offSys();
  box._offSys = bus.on('sys', paintMem);
  api.get('/api/sys').then(paintMem).catch((e) => { const m = $('#cMem'); if (m) m.textContent = 'No se pudo consultar el uso de memoria: ' + e.message; });
  // actualizaciones
  const paintVer = (i) => {
    if (!i || !$('#cVer')) return;
    $('#cVer').textContent = i.current || '?';
    $('#cVerSub').textContent = i.error ? 'no se pudo consultar GitHub' : i.hasUpdate ? 'hay una nueva: ' + i.latest : 'estás al día';
    $('#cUpd').textContent = i.hasUpdate ? 'actualizar a ' + i.latest : 'buscar actualizaciones';
    $('#cUpd').onclick = i.hasUpdate ? openUpdate : () => checkUpdate(true, false).then(paintVer);
  };
  checkUpdate(false, true).then(paintVer);
  $('#cAutoUpd').onchange = (e) => P.set('autoUpdate', e.target.checked);
  box.dataset.rec = '';
  box.isRecording = () => !!rec;
}
export const isRecordingKey = () => { const b = $('#cfgBody'); return !!(b && b.isRecording && b.isRecording()); };
