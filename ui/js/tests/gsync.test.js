// prueba de la sincronización con la cuenta (ui/js/gsync.js) sin Google: dos equipos de mentira y un "Drive" en memoria.
// Se corre en la ventana de Petalwave (consola): (await import('/ui/js/tests/gsync.test.js')).run()
export async function run() {
  const { syncOnce } = await import('/ui/js/gsync.js?' + Date.now());
  let cloud = { doc: null, version: '' }, ver = 0;
  const drive = {
    read: async () => JSON.parse(JSON.stringify(cloud)),
    write: async (doc, v) => { if (String(v) !== String(cloud.version)) throw new Error('cambió en otro equipo'); ver++; cloud = { doc: JSON.parse(JSON.stringify(doc)), version: String(ver) }; return { version: String(ver) }; },
  };
  // un equipo: sus playlists, sus canciones (id → clave) y su estado guardado
  function device(name, songs) {
    const d = { name, pls: [], st: {}, n: 0 };
    const keyOf = (id) => (id.startsWith('yt_') ? 'yt:' + id.slice(3) : songs[id] || null);
    const byKey = Object.fromEntries(Object.entries(songs).map(([id, k]) => [k, id]));
    const resolve = (k) => (k.startsWith('yt:') ? (byKey[k] || 'yt_' + k.slice(3)) : byKey[k] || null);
    const pl = async (b) => {
      if (b.create) { const p = { id: name + 'p' + d.n++, name: b.create.name, tracks: [...(b.create.tracks || [])] }; d.pls.push(p); return p; }
      if (b.like) { let l = d.pls.find((x) => x.id === 'liked'); if (!l) { l = { id: 'liked', name: 'Me gusta', tracks: [] }; d.pls.unshift(l); } l.tracks = l.tracks.filter((x) => x !== b.like.id); if (b.like.on !== false) l.tracks.unshift(b.like.id); return l; }
      const p = d.pls.find((x) => x.id === b.id);
      if (b.delete) { d.pls = d.pls.filter((x) => x !== p); return { deleted: true }; }
      if (b.rename) p.name = b.rename;
      if (b.set) p.tracks = [...b.set];
      return p;
    };
    d.sync = () => syncOnce({ ...drive, pl, keyOf, resolve, locals: () => d.pls.map((p) => ({ ...p, tracks: [...p.tracks] })), state: async () => JSON.parse(JSON.stringify(d.st)), saveState: async (s) => { d.st = JSON.parse(JSON.stringify(s)); } });
    d.get = (nm) => d.pls.find((p) => p.name.toLowerCase() === nm.toLowerCase());
    d.pl = pl;
    return d;
  }
  const out = []; let fails = 0;
  const ok = (c, m) => { out.push((c ? 'OK    ' : 'FALLA ') + m); if (!c) fails++; };
  // la PC tiene archivos (uno con id de YouTube, otro sin), el celular otro archivo propio
  const pc = device('pc', { aaaaaaaaaaaaaaaa: 'yt:YT_FILE_001', bbbbbbbbbbbbbbbb: 'f:cancion propia|artista' });
  const ph = device('ph', { cccccccccccccccc: 'f:solo celular|otro' });
  pc.pls.push({ id: 'liked', name: 'Me gusta', tracks: ['aaaaaaaaaaaaaaaa', 'yt_ONLINE00001'] }, { id: 'pcp9', name: 'Para correr', tracks: ['bbbbbbbbbbbbbbbb', 'yt_ONLINE00002'] });
  ph.pls.push({ id: 'liked', name: 'Me gusta', tracks: ['cccccccccccccccc'] }, { id: 'php9', name: 'para correr', tracks: ['yt_ONLINE00003'] });
  await pc.sync(); await ph.sync(); await pc.sync();
  ok(pc.get('Para correr').tracks.includes('yt_ONLINE00003'), 'la playlist con el mismo nombre se junta (celular → PC)');
  ok(ph.get('para correr').tracks.includes('yt_ONLINE00002'), 'y al revés (PC → celular)');
  ok(ph.pls.filter((p) => /correr/i.test(p.name)).length === 1, 'no se duplica');
  ok(ph.get('Me gusta').tracks.includes('yt_YT_FILE_001'), 'el archivo de la PC con id de YouTube suena online en el celular');
  ok(!ph.get('para correr').tracks.includes(null) && ph.get('para correr').tracks.length === 2, 'la canción sin id de YouTube que el celular no tiene no aparece vacía');
  ok(pc.get('Para correr').tracks.includes('bbbbbbbbbbbbbbbb'), 'y en la PC sigue');
  ok(pc.get('Me gusta').tracks.length === 2 && cloud.doc.playlists.liked.tracks.includes('f:solo celular|otro'), 'el ♥ de un archivo solo del celular queda guardado en la cuenta');
  // cambios
  await ph.pl({ id: 'php9', set: ph.get('para correr').tracks.filter((x) => x !== 'yt_ONLINE00002') });
  await pc.pl({ id: 'pcp9', set: [...pc.get('Para correr').tracks, 'yt_ONLINE00004'] });
  await ph.sync(); await pc.sync(); await ph.sync();
  ok(!pc.get('Para correr').tracks.includes('yt_ONLINE00002'), 'sacar en el celular saca en la PC');
  ok(pc.get('Para correr').tracks.includes('bbbbbbbbbbbbbbbb'), 'sin perder la canción que el celular no puede mostrar');
  ok(ph.get('para correr').tracks.includes('yt_ONLINE00004'), 'agregar en la PC agrega en el celular');
  // renombrar, crear y borrar
  await pc.pl({ id: 'pcp9', rename: 'Correr 🏃' });
  const nuevo = await ph.pl({ create: { name: 'Nueva del celu', tracks: ['yt_ONLINE00005'] } });
  await pc.sync(); await ph.sync(); await pc.sync();
  ok(ph.pls.some((p) => p.name === 'Correr 🏃'), 'renombrar pasa al otro equipo');
  ok(pc.pls.some((p) => p.name === 'Nueva del celu' && p.tracks.includes('yt_ONLINE00005')), 'playlist nueva pasa al otro equipo');
  await ph.pl({ id: nuevo.id, delete: true });
  await ph.sync(); await pc.sync();
  ok(!pc.pls.some((p) => p.name === 'Nueva del celu'), 'borrar en un equipo borra en el otro');
  ok(pc.pls.some((p) => p.id === 'liked') && ph.pls.some((p) => p.id === 'liked'), '"Me gusta" nunca se borra');
  const r = await pc.sync();
  ok(r.changes === 0, 'si no cambió nada, no se guarda nada (' + r.changes + ')');
  // dos equipos guardando a la vez
  await pc.pl({ id: 'liked', set: [...pc.get('Me gusta').tracks, 'yt_ONLINE00006'] });
  await ph.pl({ id: 'liked', set: [...ph.get('Me gusta').tracks, 'yt_ONLINE00007'] });
  const stale = cloud.version;
  const real = drive.write; let raced = false;
  drive.write = async (doc, v) => { if (!raced) { raced = true; ver++; cloud = { ...cloud, version: String(ver) }; } return real(doc, v); };
  let err = ''; try { await ph.sync(); } catch (e) { err = e.message; }
  drive.write = real;
  ok(/otro equipo/.test(err) && stale !== cloud.version, 'si otro equipo guardó justo, no se pisa (avisa para reintentar)');
  await ph.sync(); await pc.sync(); await ph.sync();
  ok(pc.get('Me gusta').tracks.includes('yt_ONLINE00007') && ph.get('Me gusta').tracks.includes('yt_ONLINE00006'), 'después de reintentar quedan las dos');
  // canciones que este equipo no reconoce (archivo borrado) o repetidas: no se tocan
  await pc.pl({ id: 'liked', set: [...pc.get('Me gusta').tracks, 'dddddddddddddddd', 'aaaaaaaaaaaaaaaa'] });
  const n = pc.get('Me gusta').tracks.length;
  await pc.sync(); await ph.sync(); await pc.sync();
  ok(pc.get('Me gusta').tracks.length === n && pc.get('Me gusta').tracks.includes('dddddddddddddddd'), 'una canción cuyo archivo ya no está no se borra de la playlist');
  ok(pc.get('Me gusta').tracks.filter((x) => x === 'aaaaaaaaaaaaaaaa').length >= 1 && pc.get('Me gusta').tracks.length === n, 'una canción repetida no se saca sola');
  out.push(fails ? fails + ' FALLAS' : 'TODO OK');
  return out.join('\n');
}
