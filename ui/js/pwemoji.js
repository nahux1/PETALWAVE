// emojis propios de Petalwave: dibujos simples que toman los colores del tema (no los del sistema, que se ven
// iguales a los de WhatsApp). En el chat viajan como :nombre: y cada Petalwave los dibuja; las reacciones usan los mismos.
// clases: .a color del tema · .b segundo color · .k oscuro · .w claro · el resto lleva su color propio
const face = (inner) => `<circle class="a" cx="16" cy="16" r="13"/><ellipse class="w" cx="11" cy="8.5" rx="4.5" ry="2.4" opacity=".28"/>${inner}`;
export const ICONS = {
  risa: face('<path class="k" d="M9 13q2.5-3 5 0M18 13q2.5-3 5 0" fill="none" stroke-width="2" stroke-linecap="round"/><path class="k" d="M9 17h14q-1 7-7 7t-7-7z"/><path class="w" d="M11 18h10q-.6 2-5 2t-5-2z"/><path fill="#7cc6ff" d="M5 14q-2 4 0 5t2-3zM27 14q2 4 0 5t-2-3z"/>'),
  amor: '<path class="a" d="M16 28S3 20 3 11.5A6.5 6.5 0 0 1 16 8a6.5 6.5 0 0 1 13 3.5C29 20 16 28 16 28z"/><path class="w" d="M8 10.5a3 3 0 0 1 4-2.2" fill="none" stroke-width="2" stroke-linecap="round" opacity=".7"/>',
  flor: '<g transform="translate(16 16)">' + [0, 72, 144, 216, 288].map((r) => `<ellipse class="a" rx="5.2" ry="8.5" cy="-7.5" transform="rotate(${r})"/>`).join('') + '<circle class="b" r="5"/><circle class="w" r="2" opacity=".8"/></g>',
  wow: face('<circle class="k" cx="11" cy="12.5" r="2"/><circle class="k" cx="21" cy="12.5" r="2"/><ellipse class="k" cx="16" cy="21" rx="3.2" ry="4"/><path class="k" d="M8 9q3-3 6-1.2M24 9q-3-3-6-1.2" fill="none" stroke-width="1.8" stroke-linecap="round"/>'),
  triste: face('<circle class="k" cx="11" cy="13" r="2"/><circle class="k" cx="21" cy="13" r="2"/><path class="k" d="M11 23q5-5 10 0" fill="none" stroke-width="2.2" stroke-linecap="round"/><path fill="#7cc6ff" d="M21.5 16q-2 4 0 5t2-2z"/>'),
  cool: face('<path class="k" d="M6 11h20v2l-2 4h-5l-2-3h-2l-2 3H8l-2-4z"/><path class="k" d="M11 21q5 4 10 0" fill="none" stroke-width="2.2" stroke-linecap="round"/>'),
  zzz: face('<path class="k" d="M9 14h4.5M18.5 14H23" fill="none" stroke-width="2" stroke-linecap="round"/><ellipse class="k" cx="16" cy="21" rx="2.5" ry="1.8"/><path class="w" d="M21 2h5l-5 5h5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'),
  fuego: '<path fill="#ff6a3d" d="M16 30c-6.5 0-10-4.5-10-9.5 0-5 4-7.5 4.5-12.5 3 2 4 4.5 4 7 1-1.5 2-4 1.5-7.5C22 10 26 15 26 20.5 26 25.5 22.5 30 16 30z"/><path fill="#ffd166" d="M16 30c-3.5 0-5.5-2.5-5.5-5.5 0-3 2.5-4.5 3-7.5 1.5 1 2.5 2.5 2.5 4 .8-.8 1.5-2 1.5-3.5 2.5 2 4 4.5 4 7.2 0 3-2 5.3-5.5 5.3z"/>',
  nota: '<path class="a" d="M12 6l14-3v17.5a4.5 3.6 0 1 1-3-3.4V8.5l-8 1.8v13.7a4.5 3.6 0 1 1-3-3.4z"/>',
  auris: '<path class="bs" d="M5 19v-3a11 11 0 0 1 22 0v3" stroke-width="3" stroke-linecap="round"/><rect class="a" x="3" y="17" width="7" height="11" rx="3"/><rect class="a" x="22" y="17" width="7" height="11" rx="3"/>',
  estrella: '<path fill="#ffd166" d="M16 3l3.9 8 8.7 1.2-6.3 6.1 1.5 8.7L16 22.9 8.2 27l1.5-8.7-6.3-6.1L12.1 11z"/><path class="w" d="M16 8l2 4.2" stroke-width="1.6" stroke-linecap="round" opacity=".7" fill="none"/>',
  brillo: '<path class="a" d="M13 3q1.5 8.5 10 10-8.5 1.5-10 10-1.5-8.5-10-10 8.5-1.5 10-10z"/><path class="b" d="M25 18q.8 4 5 5-4.2.8-5 5-.8-4.2-5-5 4.2-1 5-5z"/>',
  fiesta: '<path class="a" d="M4 29l6-17 10 10z"/><path class="w" d="M6.5 22l3.5 3.5M8.5 16.5l7 7" stroke-width="1.6" opacity=".6" fill="none"/><circle fill="#ffd166" cx="20" cy="6" r="2"/><circle fill="#7cc6ff" cx="26" cy="12" r="1.8"/><circle class="b" cx="24" cy="4" r="1.5"/><path fill="none" stroke="#ff6b9d" stroke-width="2" stroke-linecap="round" d="M15 9q2-3 0-6M23 17q3-2 6 0"/>',
  luna: '<path fill="#ffe8a3" d="M21 4a12 12 0 1 0 7 19A10 10 0 0 1 21 4z"/><circle fill="#f5d27a" cx="13" cy="20" r="2"/><circle fill="#f5d27a" cx="17" cy="13" r="1.3"/>',
  dale: '<circle class="a" cx="16" cy="16" r="13"/><path class="w" d="M9.5 16.5l4.5 4.5 8.5-9" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
  fuegos: '<g transform="translate(16 16)" stroke-width="2.2" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map((r, i) => `<path stroke="${['#ffd166', '#ff6b9d', '#7cc6ff', '#b197fc'][i % 4]}" d="M0 -6V-13" transform="rotate(${r})"/>`).join('') + '</g><circle fill="#ffd166" cx="16" cy="16" r="3"/>',
};
// cómo se ven fuera del chat (avisos, notificaciones): el emoji del sistema más parecido
export const FALLBACK = { risa: '😂', amor: '❤️', flor: '🌸', wow: '😮', triste: '😢', cool: '😎', zzz: '😴', fuego: '🔥', nota: '🎵', auris: '🎧', estrella: '⭐', brillo: '✨', fiesta: '🎉', luna: '🌙', dale: '✅', fuegos: '🎆' };
export const PICKER = ['risa', 'amor', 'flor', 'fuego', 'wow', 'triste', 'cool', 'zzz', 'nota', 'auris', 'estrella', 'brillo', 'fiesta', 'luna', 'dale', 'fuegos'];
export const REACTS = ['fuego', 'risa', 'amor', 'flor', 'fiesta', 'wow', 'fuegos'];

export const icon = (name, cls = '') => (ICONS[name] ? `<span class="pwi ${cls}" title=":${name}:"><svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[name]}</svg></span>` : '');
// texto ya escapado → con los :nombre: dibujados
export const emojify = (html) => String(html).replace(/:([a-z]{3,9}):/g, (m, n) => (ICONS[n] ? icon(n) : m));
// para avisos y notificaciones
export const plain = (t) => String(t || '').replace(/:([a-z]{3,9}):/g, (m, n) => FALLBACK[n] || m);
