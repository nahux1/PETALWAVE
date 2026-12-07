// cuenta de Petalwave = tu cuenta de Google. Tus playlists y ♥ se guardan en TU Google Drive, en la carpeta oculta
// de la app (appDataFolder): no se ve entre tus archivos, otras apps no la pueden leer y Petalwave no puede ver el
// resto de tu Drive. No hay un servidor de Petalwave en el medio.
// Inicio de sesión: OAuth para apps instaladas (vuelve a http://127.0.0.1:<puerto>/gauth) con PKCE.
// El "client_id" de Petalwave está en ui/google-client.json (lo usa también la versión de Android).
// La clave para seguir conectado (refresh token) queda en data/google.json, que solo puede leer tu usuario.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JsonStore, privatize } = require('./util');

const SCOPE = 'openid email https://www.googleapis.com/auth/drive.appdata';
const FILE = 'petalwave-sync.json';
const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class GDrive {
  constructor({ dataDir, port, clientFile }) {
    this.port = port;
    this.clientFile = clientFile;
    this.file = path.join(dataDir, 'google.json');
    this.store = new JsonStore(this.file, () => ({}));
    this.pending = new Map();   // state → { verifier, at }
    this.access = { token: '', exp: 0 };
  }
  client() {
    try { const c = JSON.parse(fs.readFileSync(this.clientFile, 'utf8')); return c.client_id ? c : null; } catch { return null; }
  }
  redirect() { return `http://127.0.0.1:${this.port}/gauth`; }
  status() {
    const d = this.store.data;
    return { configured: !!this.client(), signedIn: !!d.refresh, email: d.email || '', since: d.since || 0 };
  }
  loginUrl() {
    const c = this.client();
    if (!c) throw new Error('Esta versión de Petalwave todavía no tiene activada la cuenta de Google');
    const state = b64u(crypto.randomBytes(16)), verifier = b64u(crypto.randomBytes(48));
    const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
    for (const [k, v] of this.pending) if (Date.now() - v.at > 15 * 60e3) this.pending.delete(k);
    this.pending.set(state, { verifier, at: Date.now() });
    const q = new URLSearchParams({ client_id: c.client_id, redirect_uri: this.redirect(), response_type: 'code', scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account' });
    return 'https://accounts.google.com/o/oauth2/v2/auth?' + q;
  }
  async token(params) {
    const c = this.client();
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.client_id, client_secret: c.client_secret || '', ...params }), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error === 'invalid_grant' ? 'Google cerró la sesión de Petalwave: iniciá sesión de nuevo' : 'Google no aceptó el inicio de sesión (' + (j.error || r.status) + ')');
      e.grant = j.error === 'invalid_grant';
      throw e;
    }
    return j;
  }
  async callback(sp) {
    if (sp.get('error')) throw new Error(sp.get('error') === 'access_denied' ? 'cancelaste el inicio de sesión' : 'Google respondió: ' + sp.get('error'));
    const p = this.pending.get(sp.get('state') || '');
    if (!p) throw new Error('el inicio de sesión venció: probá de nuevo desde Petalwave');
    this.pending.delete(sp.get('state'));
    const j = await this.token({ grant_type: 'authorization_code', code: sp.get('code') || '', code_verifier: p.verifier, redirect_uri: this.redirect() });
    if (!j.refresh_token) throw new Error('Google no dio permiso para seguir conectado: probá de nuevo');
    let email = '';
    try { email = JSON.parse(Buffer.from(String(j.id_token || '').split('.')[1], 'base64').toString()).email || ''; } catch {}
    Object.assign(this.store.data, { refresh: j.refresh_token, email, since: Date.now() });
    this.store.save(true);
    privatize(this.file);
    this.access = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
    return this.status();
  }
  logout() {
    const t = this.store.data.refresh;
    this.store.data = {};
    this.store.save(true);
    this.access = { token: '', exp: 0 };
    if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST', signal: AbortSignal.timeout(10000) }).catch(() => {});
    return this.status();
  }
  async bearer() {
    if (this.access.token && Date.now() < this.access.exp) return this.access.token;
    if (!this.store.data.refresh) { const e = new Error('no iniciaste sesión con Google'); e.status = 401; throw e; }
    try {
      const j = await this.token({ grant_type: 'refresh_token', refresh_token: this.store.data.refresh });
      this.access = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
      return this.access.token;
    } catch (e) {
      if (e.grant) { this.store.data = {}; this.store.save(true); e.status = 401; }
      throw e;
    }
  }
  async api(url, opt = {}) {
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + (await this.bearer()) }, signal: AbortSignal.timeout(30000) });
    if (r.status === 401) this.access = { token: '', exp: 0 };
    if (!r.ok) { const e = new Error('Google Drive respondió ' + r.status); e.status = r.status === 401 ? 401 : 502; throw e; }
    return r;
  }
  async meta() {
    const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name='${FILE}' and trashed=false`, fields: 'files(id,version,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '5' });
    const j = await (await this.api('https://www.googleapis.com/drive/v3/files?' + q)).json();
    return (j.files || [])[0] || null;
  }
  // lo que está guardado en tu Drive (o nada si es la primera vez)
  async read() {
    const m = await this.meta();
    if (!m) return { doc: null, version: '' };
    const txt = await (await this.api(`https://www.googleapis.com/drive/v3/files/${m.id}?alt=media`)).text();
    let doc = null;
    try { doc = JSON.parse(txt); } catch {}
    return { doc, version: String(m.version || '') };
  }
  // guardar; si otro equipo guardó mientras tanto (versión distinta) no se pisa: la interfaz junta y vuelve a probar
  async write(doc, version) {
    const body = JSON.stringify(doc);
    if (body.length > 8e6) throw new Error('demasiados datos para guardar');
    const m = await this.meta();
    if (m && String(m.version) !== String(version || '')) { const e = new Error('cambió en otro equipo'); e.status = 409; throw e; }
    if (!m) {
      const bd = 'pw' + crypto.randomBytes(8).toString('hex');
      const multi = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: FILE, parents: ['appDataFolder'] })}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${bd}--`;
      const j = await (await this.api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,version', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body: multi })).json();
      return { version: String(j.version || '') };
    }
    const j = await (await this.api(`https://www.googleapis.com/upload/drive/v3/files/${m.id}?uploadType=media&fields=id,version`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })).json();
    return { version: String(j.version || '') };
  }
}

module.exports = { GDrive };
