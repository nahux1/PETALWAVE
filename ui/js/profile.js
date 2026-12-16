// tu perfil: una foto y tu apodo o nombre. Los ven los demás en Juntos (chat, integrantes), en conectados y en los
// regalos que mandás. La foto se recorta cuadrada y se achica en tu equipo (96 px para Juntos y una de 32 px para
// conectados y regalos, que viajan por ntfy.sh con poco lugar). Se guarda con tus ajustes; se borra cuando quieras.
import { $, P, bus, toast, modal, esc } from './core.js';

const AV_MAX = 14000, MINI_MAX = 2600;
// solo fotos de verdad, en data: base64 y chicas (lo que llega de otros se valida igual)
export const okAv = (d, max = AV_MAX) => typeof d === 'string' && d.length <= max && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/.test(d);
export const myName = () => P.get('partyName') || '';
export const myAvatar = () => (okAv(P.get('profilePhoto')) ? P.get('profilePhoto') : '');
export const myMini = () => (okAv(P.get('profileMini'), MINI_MAX) ? P.get('profileMini') : '');

// la foto (o la inicial con el color de siempre) en un círculo
const COLORS = ['#ff6b6b', '#ffa94d', '#ffe066', '#69db7c', '#38d9a9', '#66d9e8', '#74c0fc', '#b197fc', '#f783ac', '#c0eb75'];
function colorOf(n) {
  let h = 2166136261;
  for (const ch of String(n || '').toLowerCase()) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h = (h ^ (h >>> 15)) >>> 0;
  return COLORS[h % COLORS.length];
}
export function avatarHtml(name, av, size = 24) {
  const s = `width:${size}px;height:${size}px`;
  if (okAv(av)) return `<img class="pav" style="${s}" src="${esc(av)}" alt="">`;
  const ini = [...String(name || '?').trim()][0] || '?';
  return `<span class="pav ini" style="${s};background:${colorOf(name)};font-size:${Math.round(size * 0.5)}px">${esc(ini.toUpperCase())}</span>`;
}

// recorta al centro, cuadrada, y achica hasta que entre
async function squareJpeg(src, side, max) {
  const bmp = await createImageBitmap(src);
  const s = Math.min(bmp.width, bmp.height), sx = (bmp.width - s) / 2, sy = (bmp.height - s) / 2;
  for (const px of [side, Math.round(side * 0.8), Math.round(side * 0.65)]) {
    const cv = document.createElement('canvas'); cv.width = cv.height = px;
    const g = cv.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, px, px);
    g.drawImage(bmp, sx, sy, s, s, 0, 0, px, px);
    for (const q of [0.82, 0.7, 0.55, 0.42]) { const d = cv.toDataURL('image/jpeg', q); if (d.length <= max) return d; }
  }
  throw new Error('no pude achicar la foto');
}

export async function editProfile() {
  let photo = myAvatar(), mini = myMini();
  const r = await modal({
    title: '👤 tu perfil',
    html: `<div class="prof">
      <div class="prof-av" id="pfAv">${avatarHtml(myName() || '?', photo, 96)}</div>
      <div class="prof-btns"><button type="button" class="cb" id="pfPick">${photo ? 'cambiar foto' : 'elegir una foto'}</button><button type="button" class="cb" id="pfDel"${photo ? '' : ' hidden'}>sacar la foto</button><input type="file" id="pfFile" accept="image/*" hidden></div>
      <label class="prof-name">tu apodo o nombre<input id="pfName" class="inp" maxlength="24" value="${esc(myName())}" placeholder="¿cómo te ven los demás?" data-nofocus></label>
      <p class="m">Lo ven los demás en Juntos, en conectados (si aparecés con tu nombre) y en los regalos que mandás. La foto se recorta cuadrada y se achica en tu equipo.</p></div>`,
    onOpen: (box) => {
      const f = box.querySelector('#pfFile'), av = box.querySelector('#pfAv'), del = box.querySelector('#pfDel'), nm = box.querySelector('#pfName');
      const paint = () => { av.innerHTML = avatarHtml(nm.value.trim() || '?', photo, 96); del.hidden = !photo; box.querySelector('#pfPick').textContent = photo ? 'cambiar foto' : 'elegir una foto'; };
      box.querySelector('#pfPick').onclick = () => f.click();
      del.onclick = () => { photo = ''; mini = ''; paint(); };
      nm.oninput = paint;
      f.onchange = async () => {
        const x = f.files && f.files[0]; f.value = ''; if (!x) return;
        if (!/^image\//.test(x.type)) return toast('eso no es una imagen', { kind: 'warn' });
        try { photo = await squareJpeg(x, 96, AV_MAX); mini = await squareJpeg(x, 32, MINI_MAX); paint(); }
        catch (e) { toast(e.message, { kind: 'warn' }); }
      };
    },
    actions: [{ label: 'cancelar', value: null }, { label: 'guardar', primary: true, fn: (box) => {
      const n = box.querySelector('#pfName').value.trim().replace(/\s+/g, ' ').slice(0, 24);
      if (!n) { toast('escribí un apodo o nombre'); return false; }
      return { name: n };
    } }],
  });
  if (!r) return;
  const changedPhoto = photo !== myAvatar();
  P.set('profilePhoto', photo || null); P.set('profileMini', mini || null);
  if (r.name !== myName()) {
    // el apodo es el mismo de Juntos: si estás en una sala, se avisa ahí también
    const pm = await import('./party.js');
    await pm.changeNick(r.name);
  } else if (changedPhoto) toast(photo ? 'foto de perfil guardada' : 'foto de perfil quitada', { ms: 1800 });
  bus.emit('profile');
}

// botón de arriba: tu foto (o tu inicial); clic abre el perfil
export function paintProfileButton() {
  const b = $('#tProfile'); if (!b) return;
  b.innerHTML = avatarHtml(myName() || '?', myAvatar(), 24);
  b.title = myName() ? `tu perfil (${myName()})` : 'tu perfil: foto y apodo';
}
export function initProfile() {
  const at = $('#tParty') || $('[data-act="recognize"]');
  if (at && !$('#tProfile')) {
    const b = document.createElement('button');
    b.className = 'mod ico'; b.id = 'tProfile'; b.type = 'button';
    b.onclick = () => editProfile();
    at.after(b);
  }
  paintProfileButton();
  bus.on('profile', paintProfileButton);
  bus.on('prefs', (k) => { if (k === 'partyName') paintProfileButton(); });
}
