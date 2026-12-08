// arma Petalwave-linux-x86_64.tar.gz desde release/linux/linux-unpacked con los permisos correctos de Linux
// (electron-builder en Windows no puede marcar los programas como ejecutables: este tar sí lo hace)
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const REL = path.resolve(__dirname, '..', 'release', 'linux');
const SRC = path.join(REL, 'linux-unpacked');
const OUT = path.join(REL, 'Petalwave-linux-x86_64.tar.gz');
const TOP = 'petalwave';
if (!fs.existsSync(path.join(SRC, 'petalwave'))) { console.error('falta', SRC, '(corré electron-builder --linux dir primero)'); process.exit(1); }
fs.copyFileSync(path.join(__dirname, 'instalar.sh'), path.join(SRC, 'instalar.sh'));

const EXEC = (rel) => /^(petalwave|chrome-sandbox|chrome_crashpad_handler|instalar\.sh)$/.test(rel) || /\.so(\.\d+)*$/.test(rel) || /^resources\/petalwave\/bin\/[^/]+$/.test(rel);

function header(name, size, mode, type, mtime) {
  const h = Buffer.alloc(512);
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    let cut = -1; for (let k = 0; k < name.length; k++) if (name[k] === '/' && k <= 155 && Buffer.byteLength(name.slice(k + 1)) <= 100) { cut = k; break; }
    if (cut < 0) throw new Error('ruta demasiado larga: ' + name);
    prefix = name.slice(0, cut); name = name.slice(cut + 1);
  }
  const w = (s, off, len) => h.write(s, off, len, 'utf8');
  const oct = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
  w(name, 0, 100); w(oct(mode, 8), 100, 8); w(oct(0, 8), 108, 8); w(oct(0, 8), 116, 8);
  w(oct(size, 12), 124, 12); w(oct(mtime, 12), 136, 12); w('        ', 148, 8); w(type, 156, 1);
  w('ustar\0', 257, 6); w('00', 263, 2); w('root', 265, 32); w('root', 297, 32); w(prefix, 345, 155);
  let sum = 0; for (const b of h) sum += b;
  w(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

const gz = zlib.createGzip({ level: 9 });
const out = fs.createWriteStream(OUT);
gz.pipe(out);
const now = Math.floor(Date.now() / 1000);
const write = (b) => new Promise((ok) => { if (gz.write(b)) ok(); else gz.once('drain', ok); });

(async () => {
  const walk = async (dir, rel) => {
    const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of items) {
      const r = rel ? rel + '/' + e.name : e.name, full = path.join(dir, e.name);
      if (e.isDirectory()) { await write(header(TOP + '/' + r + '/', 0, 0o755, '5', now)); await walk(full, r); continue; }
      const st = fs.statSync(full);
      await write(header(TOP + '/' + r, st.size, EXEC(r) ? 0o755 : 0o644, '0', Math.floor(st.mtimeMs / 1000)));
      const fd = fs.openSync(full, 'r'); const buf = Buffer.alloc(1 << 20); let n;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) await write(Buffer.from(buf.subarray(0, n)));
      fs.closeSync(fd);
      const pad = (512 - (st.size % 512)) % 512; if (pad) await write(Buffer.alloc(pad));
    }
  };
  await write(header(TOP + '/', 0, 0o755, '5', now));
  await walk(SRC, '');
  await write(Buffer.alloc(1024));
  gz.end();
  await new Promise((ok) => out.on('close', ok));
  const h = crypto.createHash('sha256').update(fs.readFileSync(OUT)).digest('hex');
  console.log('listo', OUT, Math.round(fs.statSync(OUT).size / 1048576) + ' MB', 'sha256', h);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
