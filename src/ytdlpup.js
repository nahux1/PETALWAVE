// yt-dlp al día sin esperar una versión nueva de Petalwave.
// YouTube cambia seguido y cada tanto un yt-dlp viejo deja de andar. Una vez por día (y enseguida si YouTube
// empieza a fallar) se mira la última versión de yt-dlp en GitHub; si es más nueva que la de bin\:
//   1) se baja yt-dlp.exe y SHA2-256SUMS de esa misma versión (solo github.com)
//   2) se verifica el SHA-256 y que el programa nuevo arranque (--version)
//   3) se cambia: el viejo queda como yt-dlp.exe.viejo (por si hay que volver atrás)
// Solo toca el yt-dlp propio de Petalwave (bin\ dentro de la carpeta de la app), nunca uno del sistema.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { get, cmpVer } = require('./update');

const REPO = 'yt-dlp/yt-dlp';
const DAY = 24 * 3600e3;

class YtdlpUpdater {
  constructor({ root, home, dataDir, ytdlp, broadcast }) {
    // Windows: bin\yt-dlp.exe de la app. Linux: HOME/bin/yt-dlp (la copia propia; la del AppImage es de solo lectura)
    const own = process.platform === 'win32' ? path.join(root, 'bin', 'yt-dlp.exe') : path.join(home || root, 'bin', 'yt-dlp');
    this.bin = ytdlp && path.resolve(ytdlp).toLowerCase() === own.toLowerCase() ? ytdlp : null;
    this.asset = process.platform === 'win32' ? 'yt-dlp.exe' : process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
    this.stateFile = path.join(dataDir, 'ytdlp-update.json');
    this.broadcast = broadcast || (() => {});
    this.busy = null;
    this.state = this.load();
  }
  load() {
    try { return JSON.parse(fs.readFileSync(this.stateFile, 'utf8').replace(/^﻿/, '')) || {}; } catch { return {}; }
  }
  save() { try { fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 1)); } catch {} }

  version(file = this.bin) {
    try {
      const r = spawnSync(file, ['--version'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
      const v = String(r.stdout || '').trim();
      return /^\d{4}\.\d{2}\.\d{2}/.test(v) ? v : null;
    } catch { return null; }
  }

  info() {
    return { auto: !!this.bin, current: this.bin ? this.version() : null, lastCheck: this.state.lastCheck || 0, lastUpdate: this.state.lastUpdate || 0, lastError: this.state.lastError || '', busy: !!this.busy };
  }

  start() {
    if (!this.bin) return;
    const tick = () => { if (Date.now() - (this.state.lastCheck || 0) > DAY) this.check().catch(() => {}); };
    setTimeout(tick, 90e3);              // un rato después de abrir, para no demorar el arranque
    setInterval(tick, 3 * 3600e3).unref();
  }

  // YouTube falló de una forma que suele arreglarse con un yt-dlp nuevo: se mira ya (como mucho una vez por hora)
  nudge() {
    if (!this.bin || this.busy || Date.now() - (this.state.lastCheck || 0) < 3600e3) return this.busy;
    return this.check().catch(() => null);
  }

  check({ force = false } = {}) {
    if (!this.bin) return Promise.resolve({ updated: false, reason: 'yt-dlp no es el de Petalwave' });
    if (this.busy) return this.busy;
    this.busy = this._check(force).finally(() => { this.busy = null; });
    return this.busy;
  }

  async _check(force) {
    this.state.lastCheck = Date.now();
    this.save();
    try {
      const cur = this.version();
      const r = await get(`https://api.github.com/repos/${REPO}/releases/latest`, { json: true });
      const tag = String(r.tag_name || '');
      if (!/^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(tag)) throw new Error('versión de yt-dlp rara: ' + tag);
      if (!force && cur && cmpVer(tag, cur) <= 0) { this.state.lastError = ''; this.save(); return { updated: false, current: cur, latest: tag }; }
      const base = `https://github.com/${REPO}/releases/download/${tag}/`;
      const sums = String(await get(base + 'SHA2-256SUMS', { accept: 'text/plain, */*' }));
      const m = sums.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((p) => p[1] === this.asset || p[1] === '*' + this.asset);
      if (!m || !/^[a-f0-9]{64}$/i.test(m[0])) throw new Error('SHA2-256SUMS sin ' + this.asset);
      const tmp = this.bin + '.nuevo';
      try { fs.unlinkSync(tmp); } catch {}
      await get(base + this.asset, { file: tmp });
      if (process.platform !== 'win32') fs.chmodSync(tmp, 0o755);
      const got = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
      if (got.toLowerCase() !== m[0].toLowerCase()) { try { fs.unlinkSync(tmp); } catch {} throw new Error('el yt-dlp bajado no coincide con su SHA-256'); }
      const nv = this.version(tmp);
      if (!nv) { try { fs.unlinkSync(tmp); } catch {} throw new Error('el yt-dlp nuevo no arranca'); }
      const old = this.bin + '.viejo';
      try { fs.unlinkSync(old); } catch {}
      fs.renameSync(this.bin, old);             // en Windows se puede renombrar un .exe aunque esté corriendo
      try { fs.renameSync(tmp, this.bin); } catch (e) { fs.renameSync(old, this.bin); throw e; }
      Object.assign(this.state, { lastUpdate: Date.now(), from: cur, to: nv, lastError: '' });
      this.save();
      this.broadcast('ytdlp', { updated: true, from: cur, to: nv });
      return { updated: true, from: cur, to: nv };
    } catch (e) {
      this.state.lastError = String(e.message || e).slice(0, 200);
      this.save();
      throw e;
    }
  }
}

// ¿YouTube está fallando? 3 canciones distintas sin audio seguidas (en 15 min) = algo cambió en YouTube.
// Avisa a la interfaz ("ythealth") y pide un yt-dlp nuevo; la primera canción que vuelve a andar lo apaga.
class YtHealth {
  constructor({ broadcast, onBad }) {
    Object.assign(this, { broadcast: broadcast || (() => {}), onBad: onBad || (() => {}) });
    this.fails = new Map(); this.bad = false; this.msg = '';
  }
  fail(id, msg) {
    const now = Date.now();
    for (const [k, t] of this.fails) if (now - t > 15 * 60e3) this.fails.delete(k);
    this.fails.set(id, now);
    if (this.fails.size >= 3 && !this.bad) {
      this.bad = true; this.msg = String(msg || '').slice(0, 200);
      this.broadcast('ythealth', this.state());
      try { this.onBad(); } catch {}
    }
  }
  ok() {
    this.fails.clear();
    if (this.bad) { this.bad = false; this.msg = ''; this.broadcast('ythealth', this.state()); }
  }
  state() { return { bad: this.bad, msg: this.msg }; }
}

module.exports = { YtdlpUpdater, YtHealth };
