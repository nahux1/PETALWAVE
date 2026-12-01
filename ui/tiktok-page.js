// Corre DENTRO de la página de TikTok (ventana de Petalwave en la PC o en Android), con tu sesión.
// - Lee las respuestas de tu lista de "me gusta" tal como las pide la propia página (no hace pedidos nuevos)
//   y manda a Petalwave solo: número de video, canción, artista y si es "sonido original".
// - window.__pwDrive(): abre la pestaña "Me gusta" de tu perfil y baja hasta el final para que carguen todos.
// No lee mensajes, ni datos de la cuenta, ni otra cosa.
(function () {
  if (window.__pwtt) return;
  window.__pwtt = 1;
  var post = function (o) {
    try {
      var s = JSON.stringify(o);
      if (window.chrome && window.chrome.webview) window.chrome.webview.postMessage(s);
      else if (window.PetalwaveTikTok) window.PetalwaveTikTok.post(s);
    } catch (e) {}
  };
  var RE = /\/api\/favorite\/item_list/;
  var grab = function (t) {
    try {
      var j = typeof t === 'string' ? JSON.parse(t) : t;
      if (!j) return;
      var l = (j.itemList || []).map(function (it) {
        var m = it.music || {};
        return { id: String(it.id || ''), t: String(m.title || ''), a: String(m.authorName || ''), o: !!m.original };
      });
      post({ k: 'items', items: l, more: !!j.hasMore });
    } catch (e) {}
  };
  var of = window.fetch;
  if (of) window.fetch = function (i) {
    var p = of.apply(this, arguments);
    try { var u = String((i && i.url) || i); if (RE.test(u)) p.then(function (r) { r.clone().text().then(grab); }); } catch (e) {}
    return p;
  };
  var xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__pwu = String(u); return xo.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    var x = this;
    if (RE.test(x.__pwu || '')) x.addEventListener('load', function () {
      try { grab(x.responseType === '' || x.responseType === 'text' ? x.responseText : x.response); } catch (e) {}
    });
    return xs.apply(this, arguments);
  };
  window.__pwDrive = function () {
    if (window.__pwDriving) return;
    window.__pwDriving = 1;
    var n = 0, clicked = 0, lastH = 0, idle = 0;
    var iv = setInterval(function () {
      n++;
      if (!clicked) {
        var t = document.querySelector('[data-e2e="liked-tab"]');
        if (t) { t.click(); clicked = 1; post({ k: 'tab' }); }
        else if (n > 25) { clearInterval(iv); post({ k: 'notab' }); }
        return;
      }
      window.scrollTo(0, document.body.scrollHeight);
      var h = document.body.scrollHeight;
      if (h === lastH) idle++; else { idle = 0; lastH = h; }
      if (idle > 14) { clearInterval(iv); post({ k: 'end' }); }
    }, 1000);
  };
})();
