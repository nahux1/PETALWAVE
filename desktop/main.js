// Petalwave para Linux (y para probar en Windows): ventana de Electron que arranca el servidor de Petalwave
// y muestra la interfaz. Hace lo mismo que petalwave.exe (build/Launcher.cs): animación de entrada, mini reproductor,
// bandeja, notificaciones, elegir carpeta, iniciar sesión en YouTube y me gusta de TikTok.
'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, Notification, nativeImage, screen, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

// ---------- dónde está cada cosa ----------
// la app (server.js, ui, src…): dentro del paquete en resources/petalwave; mientras se programa, la carpeta de arriba
const APP = app.isPackaged ? path.join(process.resourcesPath, 'petalwave') : path.resolve(__dirname, '..');
// tus datos: ~/.local/share/petalwave en Linux (PW_HOME manda, para pruebas)
const HOME = process.env.PW_HOME || (process.platform === 'linux'
  ? path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'petalwave')
  : path.join(app.getPath('appData'), 'petalwave-electron'));
const PORT = +process.env.PORT || 3737;
const URL_APP = `http://127.0.0.1:${PORT}`;
const STATE = app.getPath('userData');   // ventana: tamaño, posición, perfil del navegador
fs.mkdirSync(HOME, { recursive: true });
fs.mkdirSync(STATE, { recursive: true });
const logFile = path.join(STATE, 'launcher.log');
const trace = (m) => { try { fs.appendFileSync(logFile, new Date().toTimeString().slice(0, 8) + ' ' + m + '\n'); } catch {} };
try { fs.writeFileSync(logFile, ''); } catch {}

app.setName('Petalwave');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// 🖥 equipo con poca memoria (3 GB o menos): Chromium achica sus memorias internas (imágenes, caché de la GPU,
// procesos de fondo). La interfaz además pone sola el modo «máximo rendimiento» (ui/js/hw.js)
const LOW_RAM = os.totalmem() <= 3.2 * 1024 ** 3 || process.env.PW_LOW_RAM === '1';
if (LOW_RAM) app.commandLine.appendSwitch('enable-low-end-device-mode');
if (process.env.PW_DEBUG_PORT && !app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', process.env.PW_DEBUG_PORT);   // pruebas
// X11 (XWayland en Wayland): el mini reproductor necesita poder ubicarse en la pantalla y quedar siempre arriba,
// y Wayland no deja que una app elija dónde va su ventana
if (process.platform === 'linux' && !process.env.PW_WAYLAND) app.commandLine.appendSwitch('ozone-platform', 'x11');

// una sola ventana: si ya está abierto (aunque sea en la bandeja), se muestra ese
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// ---------- servidor ----------
let server = null, serverLog = null, quitting = false;
function alive() {
  return new Promise((ok) => {
    const r = http.get(URL_APP + '/api/status', { timeout: 1500 }, (res) => { res.resume(); ok(res.statusCode === 200); });
    r.on('error', () => ok(false)); r.on('timeout', () => { r.destroy(); ok(false); });
  });
}
const sleep = (ms) => new Promise((w) => setTimeout(w, ms));
async function startServer() {
  if (await alive()) return true;
  try { serverLog = fs.createWriteStream(path.join(STATE, 'server.log')); } catch { serverLog = null; }
  // el propio Electron hace de Node (ELECTRON_RUN_AS_NODE): no hace falta instalar Node.js
  server = spawn(process.execPath, [path.join(APP, 'server.js'), '--no-open'], {
    cwd: APP,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PW_HOME: HOME, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  if (serverLog) { server.stdout.pipe(serverLog, { end: false }); server.stderr.pipe(serverLog, { end: false }); }
  const me = server;
  me.on('exit', (c) => trace('servidor terminó (' + c + ')'));
  for (let i = 0; i < 75; i++) { if (await alive()) return true; if (me.exitCode !== null) break; await sleep(200); }
  return alive();
}
// si el servidor se cae con la ventana abierta, se vuelve a arrancar
function watchdog() {
  let misses = 0;
  setInterval(async () => {
    if (quitting) return;
    if (await alive()) { misses = 0; return; }
    if (++misses < 2) return;
    misses = 0;
    trace('el servidor no responde: lo vuelvo a arrancar');
    try { if (server && server.exitCode === null) server.kill(); } catch {}
    startServer().then((ok) => trace(ok ? 'servidor reiniciado' : 'no pude reiniciar el servidor'));
  }, 4000).unref();
}
function stopServer() {
  return new Promise((done) => {
    if (!server || server.exitCode !== null) return done();
    // cierre ordenado: el servidor guarda biblioteca, estadísticas y ajustes antes de salir
    const r = http.request(URL_APP + '/api/quit', { method: 'POST', timeout: 1500 }, (res) => res.resume());
    r.on('error', () => {}); r.end();
    const t = setTimeout(() => { try { server.kill('SIGKILL'); } catch {} done(); }, 3000);
    server.once('exit', () => { clearTimeout(t); done(); });
  });
}

// ---------- animación de entrada (la misma de index.html + ui/app.css) ----------
function introHtml() {
  try {
    const set = path.join(HOME, 'data', 'settings.json');
    const s = fs.existsSync(set) ? fs.readFileSync(set, 'utf8') : '';
    if (/"intro"\s*:\s*false/.test(s)) return null;
    let html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(APP, 'ui', 'app.css'), 'utf8');
    if (/"introSound"\s*:\s*false/.test(s)) html = html.replace(/<script id="inSnd">[\s\S]*?<\/script>/, '');
    const a = html.indexOf('<!--intro-->'), b = html.indexOf('<!--/intro-->'), c = css.indexOf('/*intro*/'), d = css.indexOf('/*/intro*/');
    if (a < 0 || b < a || c < 0 || d < c) return null;
    return '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#0d0709;overflow:hidden}' + css.slice(c, d) +
      '</style></head><body>' + html.slice(a, b) + '</body></html>';
  } catch { return null; }
}

// ---------- ventana principal ----------
let win = null, tray = null;
const ICON = (() => { for (const f of [path.join(APP, 'build', 'icon.png'), path.join(__dirname, 'res', 'icon.png')]) if (fs.existsSync(f)) return f; return undefined; })();
const boundsFile = path.join(STATE, 'window.json');
function loadBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(1400, wa.width - 40), h = Math.min(900, wa.height - 40);
  let b = { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h, max: false };
  try {
    const s = JSON.parse(fs.readFileSync(boundsFile, 'utf8'));
    const vis = screen.getAllDisplays().some((d) => s.x < d.workArea.x + d.workArea.width && s.x + s.width > d.workArea.x && s.y < d.workArea.y + d.workArea.height && s.y + s.height > d.workArea.y);
    if (vis && s.width >= 420 && s.height >= 400) b = s;
  } catch {}
  return b;
}
const saveBounds = (r, max) => { try { fs.writeFileSync(boundsFile, JSON.stringify({ ...r, max })); } catch {} };
const send = (m) => { try { if (win && !win.isDestroyed()) win.webContents.send('pw', m); } catch {} };
const fromApp = (u) => { try { return new URL(u).origin === URL_APP; } catch { return false; } };
const openExternal = (u) => { try { const x = new URL(u); if (x.protocol === 'http:' || x.protocol === 'https:') shell.openExternal(x.href); } catch {} };

// modos: mini reproductor (chico y siempre visible) y pantalla completa
let mini = false, miniCard = false, minToMini = true, miniPos = 'top', miniFree = null, normal = null, normalMax = false, anim = null;
let toTray = true, trayTipShown = false;
const miniFile = path.join(STATE, 'mini.json');
try { miniFree = JSON.parse(fs.readFileSync(miniFile, 'utf8')); } catch {}
const S = (v) => Math.round(v);   // Electron ya trabaja en píxeles lógicos
function miniArea() {
  if (miniPos === 'free' && miniFree) return screen.getDisplayNearestPoint(miniFree).workArea;
  return screen.getDisplayMatching(normal || win.getBounds()).workArea;
}
const growsUp = () => miniPos.startsWith('bottom') || (miniPos === 'free' && miniFree && miniFree.y > miniArea().y + miniArea().height / 2);
function miniRect(card) {
  const wa = miniArea();
  // la ventana conserva su barra de título (Electron no puede sacarla con la ventana abierta):
  // se suma al tamaño para que la pastilla y la tarjeta tengan el mismo lugar que en Windows
  const fb = win.getBounds(), cb = win.getContentBounds(), dw = Math.max(0, fb.width - cb.width), dh = Math.max(0, fb.height - cb.height);
  const w = S(360) + dw, ph = S(62) + dh, h = (card ? S(252) : S(62)) + dh, m = S(miniPos === 'top' ? 6 : 12);
  let x;
  if (miniPos === 'top-left' || miniPos === 'bottom-left') x = wa.x + m;
  else if (miniPos === 'top-right' || miniPos === 'bottom-right') x = wa.x + wa.width - w - m;
  else if (miniPos === 'free' && miniFree) x = miniFree.x;
  else x = wa.x + Math.round((wa.width - w) / 2);
  const pillTop = miniPos === 'free' && miniFree ? miniFree.y : miniPos.startsWith('bottom') ? wa.y + wa.height - ph - m : wa.y + m;
  let y = growsUp() ? pillTop + ph - h : pillTop;
  x = Math.max(wa.x, Math.min(x, wa.x + wa.width - w));
  y = Math.max(wa.y, Math.min(y, wa.y + wa.height - h));
  return { x, y, width: w, height: h };
}
function animate(to, ms, done) {
  clearInterval(anim);
  const from = win.getBounds(), t0 = Date.now();
  anim = setInterval(() => {
    const t = Math.min(1, (Date.now() - t0) / Math.max(1, ms)), k = 1 - Math.pow(1 - t, 3);
    const L = (a, b) => Math.round(a + (b - a) * k);
    try { win.setBounds({ x: L(from.x, to.x), y: L(from.y, to.y), width: L(from.width, to.width), height: L(from.height, to.height) }); } catch {}
    if (t >= 1) { clearInterval(anim); anim = null; if (done) done(); }
  }, 15);
}
function remember() { normalMax = win.isMaximized(); normal = normalMax ? win.getNormalBounds() : win.getBounds(); }
function setMini(on) {
  if (on === mini || !win) return;
  if (on) {
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMinimized()) win.restore();
    remember();
    if (win.isMaximized()) win.unmaximize();
    win.setMinimumSize(1, 1);
    win.setAlwaysOnTop(true, 'floating');
    win.setSkipTaskbar(false);
    miniCard = false; mini = true;
    animate(miniRect(false), 340);
  } else {
    mini = false; miniCard = false;
    win.setAlwaysOnTop(false);
    animate(normal, 300, () => { win.setMinimumSize(420, 480); win.setBounds(normal); if (normalMax) win.maximize(); win.focus(); });
  }
}
function setFull(on) {
  if (!win || on === win.isFullScreen()) return;
  if (on && mini) setMini(false);
  win.setFullScreen(on);
}
function show() {
  if (!win) return;
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}

function onMessage(m) {
  if (m.startsWith('caption:#')) return;   // color de la barra de título: en Linux lo pone el escritorio
  if (m.startsWith('pick:')) {
    const rest = m.slice(5), i = rest.indexOf(':');
    const id = i < 0 ? rest : rest.slice(0, i), title = i < 0 ? '' : rest.slice(i + 1);
    dialog.showOpenDialog(win, { title: title || 'Elegí una carpeta', properties: ['openDirectory', 'createDirectory'] })
      .then((r) => send('picked:' + id + ':' + (r.canceled || !r.filePaths[0] ? '' : r.filePaths[0])), () => send('picked:' + id + ':'));
  } else if (m === 'login') showLogin();
  else if (m === 'tiktok' || m === 'tiktok:logout') showTikTok(m === 'tiktok:logout');
  else if (m === 'quit') { quitting = true; app.quit(); }
  else if (m === 'tray:1' || m === 'tray:0') toTray = m === 'tray:1';
  else if (m === 'mini:1' || m === 'mini:0') setMini(m === 'mini:1');
  else if (m === 'mini:grow' && mini && !miniCard) { miniCard = true; animate(miniRect(true), 220); }
  else if (m === 'mini:shrink' && mini && miniCard) { miniCard = false; animate(miniRect(false), 240); }
  else if (m.startsWith('mini:pos:')) {
    const p = m.slice(9);
    if (['top', 'top-left', 'top-right', 'bottom', 'bottom-left', 'bottom-right', 'free'].includes(p)) { miniPos = p; if (mini) animate(miniRect(miniCard), 280); }
  } else if (m === 'minmode:mini' || m === 'minmode:bar') minToMini = m === 'minmode:mini';
  else if (m === 'mini:drag' && mini) startDrag();
  else if (m === 'full:1' || m === 'full:0') setFull(m === 'full:1');
  else if (m.startsWith('notify:') && !win.isFocused() && Notification.isSupported()) {
    const [t, b] = m.slice(7).split('\n');
    new Notification({ title: t.length > 60 ? t.slice(0, 60) + '…' : t, body: b || 'Petalwave', icon: ICON, silent: true }).show();
  }
}
// arrastrar la pastilla: se sigue al mouse hasta que se suelta el botón (Electron no tiene el "arrastre nativo" de Windows)
function startDrag() {
  clearInterval(anim);
  const start = screen.getCursorScreenPoint(), b0 = win.getBounds();
  let moved = false, still = 0;
  const t = setInterval(() => {
    const p = screen.getCursorScreenPoint();
    const dx = p.x - start.x, dy = p.y - start.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    if (moved) win.setPosition(b0.x + dx, b0.y + dy);
    // sin evento de "soltar" afuera de la ventana: si el mouse queda quieto ~0,4 s, se da por soltado
    still = (p.x === t.lx && p.y === t.ly) ? still + 1 : 0; t.lx = p.x; t.ly = p.y;
    if (still > 25) {
      clearInterval(t);
      if (!moved) return;
      const nb = win.getBounds();
      miniFree = { x: nb.x, y: miniCard && growsUp() ? nb.y + nb.height - S(62) : nb.y };
      miniPos = 'free';
      try { fs.writeFileSync(miniFile, JSON.stringify(miniFree)); } catch {}
      send('win:minipos:free');
      animate(miniRect(miniCard), 200);
    }
  }, 16);
}

function createWindow() {
  const b = loadBounds();
  normal = { x: b.x, y: b.y, width: b.width, height: b.height };
  win = new BrowserWindow({
    ...normal, minWidth: 420, minHeight: 480, show: false, title: 'Petalwave', icon: ICON,
    backgroundColor: '#2a1024', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: !app.isPackaged },
  });
  win.setMenu(null);
  if (b.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(!t || t.startsWith('http') ? 'Petalwave' : t); });
  // links a otras páginas → navegador del sistema
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!fromApp(u) && !u.startsWith('data:')) { e.preventDefault(); openExternal(u); } });
  // micrófono (¿qué suena?) y cámara (código QR): solo para la propia interfaz
  win.webContents.session.setPermissionRequestHandler((wc, perm, cb, det) => cb(fromApp(det.requestingUrl || wc.getURL()) && ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  // minimizar → mini reproductor (si así se eligió)
  win.on('minimize', () => {
    if (!minToMini || mini || win.isFullScreen() || quitting) return;
    win.restore();
    send('win:mini-on');
    setMini(true);
  });
  win.on('close', (e) => {
    // la ✕ esconde en la bandeja; "Salir", actualizar o apagar cierran de verdad
    if (!quitting && toTray && tray) {
      e.preventDefault();
      win.hide();
      if (!trayTipShown && Notification.isSupported()) {
        trayTipShown = true;
        new Notification({ title: 'Petalwave sigue sonando acá', body: 'Está en la bandeja del sistema. Clic en la flor para abrirlo, o clic derecho → Salir para cerrarlo.', icon: ICON, silent: true }).show();
      }
      return;
    }
    if (mini || win.isFullScreen()) saveBounds(normal, normalMax);
    else saveBounds(win.isMaximized() ? win.getNormalBounds() : win.getBounds(), win.isMaximized());
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  try {
    const img = ICON ? nativeImage.createFromPath(ICON).resize({ width: 22, height: 22 }) : nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip('Petalwave');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Mostrar Petalwave', click: show },
      { type: 'separator' },
      { label: 'Play / pausa', click: () => send('cmd:toggle') },
      { label: 'Siguiente', click: () => send('cmd:next') },
      { label: 'Anterior', click: () => send('cmd:prev') },
      { label: 'Mini reproductor', click: () => send('cmd:mini') },
      { type: 'separator' },
      { label: 'Salir', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('click', show);
  } catch (e) { trace('bandeja: ' + e.message); tray = null; }
}

// ---------- inicio de sesión en YouTube Music ----------
// La contraseña se escribe en la página oficial de Google (Petalwave nunca la ve). Con la sesión iniciada,
// las cookies de youtube.com van a cookies.txt y se borran de esta ventana.
const LOGIN_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26next%3Dhttps%253A%252F%252Fmusic.youtube.com%252F';
let loginWin = null;
function toNetscape(cookies) {
  let s = '# Netscape HTTP Cookie File\n# generado por petalwave al iniciar sesión\n';
  for (const c of cookies) {
    const dom = c.hostOnly ? c.domain.replace(/^\./, '') : (c.domain.startsWith('.') ? c.domain : '.' + c.domain);
    s += (c.httpOnly ? '#HttpOnly_' : '') + dom + '\t' + (dom.startsWith('.') ? 'TRUE' : 'FALSE') + '\t' + (c.path || '/') + '\t' + (c.secure ? 'TRUE' : 'FALSE') + '\t' +
      Math.max(0, Math.floor(c.expirationDate || 0)) + '\t' + c.name + '\t' + c.value + '\n';
  }
  return s;
}
function postCookies(text) {
  return new Promise((ok) => {
    const r = http.request(URL_APP + '/api/cookies', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: URL_APP }, timeout: 10000 }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => ok(res.statusCode < 300 ? null : b || 'error ' + res.statusCode));
    });
    r.on('error', (e) => ok(e.message)); r.end(text);
  });
}
function showLogin() {
  if (loginWin) { loginWin.focus(); return; }
  const ses = session.fromPartition('pw-login-' + Date.now());   // sesión nueva y temporal (no queda en disco)
  let done = false;
  loginWin = new BrowserWindow({ width: 540, height: 780, parent: win, title: 'Iniciar sesión en YouTube y YouTube Music — petalwave', icon: ICON, backgroundColor: '#ffffff', autoHideMenuBar: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true } });
  loginWin.setMenu(null);
  loginWin.webContents.setWindowOpenHandler(({ url }) => { loginWin.loadURL(url); return { action: 'deny' }; });
  const check = async () => {
    if (done || !loginWin) return;
    let host = ''; try { host = new URL(loginWin.webContents.getURL()).hostname; } catch {}
    if (!host.endsWith('youtube.com')) return;
    const all = new Map();
    for (const c of await ses.cookies.get({})) if (c.domain.replace(/^\./, '').endsWith('youtube.com')) all.set(c.domain + '|' + c.path + '|' + c.name, c);
    const names = new Set([...all.values()].map((c) => c.name));
    if (!names.has('SAPISID') || !names.has('__Secure-3PAPISID') || !names.has('SID')) return;   // todavía no
    done = true;
    const err = await postCookies(toNetscape(all.values()));
    await ses.clearStorageData();
    trace('login: ' + (err ? 'error ' + err : 'ok, ' + all.size + ' cookies'));
    send(err ? 'login:err:' + err : 'login:ok:' + all.size);
    loginWin.close();
  };
  loginWin.webContents.on('did-finish-load', check);
  loginWin.webContents.on('did-navigate', check);
  loginWin.on('closed', () => { loginWin = null; if (!done) send('login:cancel'); ses.clearStorageData().catch(() => {}); });
  loginWin.loadURL(LOGIN_URL);
}

// ---------- me gusta de TikTok ----------
// Ventana con TikTok (la sesión queda guardada aparte). ui/tiktok-page.js lee la lista de "Me gusta" y manda solo
// video + canción + artista. La contraseña se escribe en la página de TikTok: Petalwave no la ve.
let tiktokWin = null;
const safeUrl = (u) => { try { const x = new URL(u); return x.host + x.pathname; } catch { return '?'; } };
ipcMain.on('pw-tiktok-script', (e) => { try { e.returnValue = fs.readFileSync(path.join(APP, 'ui', 'tiktok-page.js'), 'utf8'); } catch { e.returnValue = ''; } });
async function showTikTok(logout) {
  if (tiktokWin) { tiktokWin.focus(); return; }
  const ses = session.fromPartition('persist:tiktok');
  if (logout) await ses.clearStorageData();
  let finished = false, driving = false, lastProfile = 0;
  const w = tiktokWin = new BrowserWindow({ width: 560, height: 820, parent: win, title: 'Me gusta de TikTok — petalwave (iniciá sesión si te lo pide)', icon: ICON, backgroundColor: '#ffffff', autoHideMenuBar: true,
    webPreferences: { session: ses, preload: path.join(__dirname, 'tiktok-preload.js'), contextIsolation: true, sandbox: false } });
  w.setMenu(null);
  const finish = (why) => { if (finished) return; finished = true; send('tiktok:' + why); try { w.close(); } catch {} };
  // "Continuar con Google / Facebook / Apple" abre una ventanita que le avisa a TikTok al terminar: tiene que ser una ventana de verdad
  w.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, parent: w, autoHideMenuBar: true, webPreferences: { session: ses, sandbox: true } } }));
  const onMsg = (e, m) => {
    if (e.sender !== w.webContents || typeof m !== 'string' || !m || m.length > 4000000) return;
    let host = ''; try { host = new URL(w.webContents.getURL()).hostname; } catch {}
    if (!host.endsWith('tiktok.com')) return;
    send('tiktok:data:' + m);
    if (m.includes('"k":"end"') || (m.includes('"k":"items"') && m.includes('"more":false'))) finish('done');
    else if (m.includes('"k":"notab"')) finish('notab');
  };
  ipcMain.on('pw-tiktok', onMsg);
  w.on('closed', () => { ipcMain.removeListener('pw-tiktok', onMsg); tiktokWin = null; if (!finished) { finished = true; send('tiktok:cancel'); } });
  w.webContents.on('did-finish-load', async () => {
    if (finished) return;
    trace('tiktok: ' + safeUrl(w.webContents.getURL()));
    let u; try { u = new URL(w.webContents.getURL()); } catch { return; }
    if (!u.hostname.endsWith('tiktok.com')) return;
    if (u.pathname.startsWith('/@') && !driving) {
      driving = true;
      send('tiktok:user:' + decodeURIComponent(u.pathname.slice(2).split('/')[0]));
      w.setTitle('Me gusta de TikTok — leyendo tu lista… (dejá la ventana abierta)');
      try { trace('tiktok: recorrer → ' + await w.webContents.executeJavaScript("typeof window.__pwDrive==='function'?window.__pwDrive():'sin script'")); } catch (e) { trace('tiktok: recorrer falló ' + e.message); }
    } else if (!u.pathname.startsWith('/@') && !u.pathname.includes('login') && !u.pathname.includes('signup') && Date.now() - lastProfile > 8000) {
      lastProfile = Date.now();
      const logged = (await ses.cookies.get({ url: 'https://www.tiktok.com' })).some((c) => c.name === 'sessionid' || c.name === 'sid_tt');
      if (logged) w.loadURL('https://www.tiktok.com/profile');
      else { w.setTitle('Me gusta de TikTok — iniciá sesión (Petalwave no ve tu contraseña)'); w.loadURL('https://www.tiktok.com/login?redirect_url=https%3A%2F%2Fwww.tiktok.com%2Fprofile'); }
    }
  });
  w.loadURL('https://www.tiktok.com/profile');
}

// ---------- arranque ----------
ipcMain.on('pw', (e, m) => {
  const from = e.senderFrame ? e.senderFrame.url : e.sender.getURL();
  if (!win || e.sender !== win.webContents || !fromApp(from) || typeof m !== 'string') { trace('mensaje rechazado de ' + safeUrl(from)); return; }
  if (process.env.PW_TRACE) trace('← ' + m.slice(0, 80));
  try { onMessage(m); } catch (err) { trace('mensaje ' + err.message); }
});
app.on('second-instance', show);
app.whenReady().then(async () => {
  if (!fs.existsSync(path.join(APP, 'server.js'))) { dialog.showErrorBox('Petalwave', 'No encuentro server.js en ' + APP); app.exit(1); return; }
  trace('app en ' + APP + ' · datos en ' + HOME);
  createWindow();
  createTray();
  const clock = Date.now();
  const intro = introHtml();
  if (intro) win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(intro));
  const ok = await startServer();
  if (!ok) {
    dialog.showErrorBox('Petalwave', 'El servidor no arrancó.\nMirá el registro en:\n' + path.join(STATE, 'server.log'));
    quitting = true; app.quit(); return;
  }
  trace('servidor OK');
  watchdog();
  if (intro) { const left = 1750 - (Date.now() - clock); if (left > 0) await sleep(left); }
  if (win) win.loadURL(URL_APP + (intro ? '/?intro=done' : ''));
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (quitting || !tray) app.quit(); });
let stopped = false;
app.on('will-quit', (e) => {
  if (stopped) return;
  e.preventDefault();
  stopped = true;
  if (tray) { try { tray.destroy(); } catch {} }
  stopServer().then(() => {
    // actualización lista (AppImage reemplazado): se abre la versión nueva
    const flag = path.join(HOME, 'data', 'update', 'reabrir');
    try {
      if (fs.existsSync(flag)) {
        const img = fs.readFileSync(flag, 'utf8').trim(); fs.unlinkSync(flag);
        const env = { ...process.env }; for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD']) delete env[k];
        if (img && fs.existsSync(img)) spawn(img, [], { detached: true, stdio: 'ignore', env }).unref();
      }
    } catch (err) { trace('reabrir: ' + err.message); }
    app.exit(0);
  });
});
