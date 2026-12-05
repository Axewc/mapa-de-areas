/* Informe de orientación: telarañas en SVG y (más adelante) documento PDF.
   ES5 clásico. El SVG usa solo elementos básicos para que lo entienda
   svg-to-pdfkit (pdfmake) y también el navegador. */
(function () {
  var INF = {};

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(n) { return Math.round(n * 100) / 100; }

  var MAX_LINEA = 20;

  function cortar(s) {
    return s.length > MAX_LINEA ? s.slice(0, MAX_LINEA - 1) + '…' : s;
  }

  // Parte una etiqueta de más de 14 caracteres en dos líneas equilibradas.
  function partir(txt) {
    txt = String(txt);
    if (txt.length <= 14) return [txt];
    var pal = txt.split(' ');
    if (pal.length < 2) return [cortar(txt)];
    var mejor = null, mejorMax = Infinity, i, a, b, m;
    for (i = 1; i < pal.length; i++) {
      a = pal.slice(0, i).join(' ');
      b = pal.slice(i).join(' ');
      m = Math.max(a.length, b.length);
      if (m < mejorMax) { mejorMax = m; mejor = [a, b]; }
    }
    return [cortar(mejor[0]), cortar(mejor[1])];
  }

  function radarSvg(o) {
    var ejes = o.ejes, n = ejes.length, series = o.series || [];
    var R = o.tam / 2, f = o.fuente || 11, ct = o.texto || 'currentColor', cg = o.rejilla || '#999999', lh = f * 1.2, gap = 6;
    var lineas = ejes.map(partir);
    var maxLen = 0;
    lineas.forEach(function (ls) { ls.forEach(function (l) { if (l.length > maxLen) maxLen = l.length; }); });
    var mx = maxLen * 0.55 * f + gap + 4;
    var my = 2 * lh + gap + 4;
    var W = num(o.tam + 2 * mx), H = num(o.tam + 2 * my);
    var cx = W / 2, cy = H / 2;
    var ang = function (i) { return -Math.PI / 2 + 2 * Math.PI * i / n; };
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.etiqueta) + '">'];
    var i, k;

    [25, 50, 75, 100].forEach(function (v) {
      out.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + num(R * v / 100) + '" fill="none" stroke="' + cg + '" stroke-opacity="0.45" stroke-width="0.75"/>');
    });
    for (i = 0; i < n; i++) {
      out.push('<line x1="' + cx + '" y1="' + cy + '" x2="' + num(cx + R * Math.cos(ang(i))) + '" y2="' + num(cy + R * Math.sin(ang(i))) +
        '" stroke="' + cg + '" stroke-opacity="0.45" stroke-width="0.75"/>');
    }
    series.forEach(function (s) {
      var pts = [];
      for (k = 0; k < n; k++) {
        var v = Number(s.valores[k]);
        if (!(v > 0)) v = 0;
        if (v > 100) v = 100;
        pts.push(num(cx + R * v / 100 * Math.cos(ang(k))) + ',' + num(cy + R * v / 100 * Math.sin(ang(k))));
      }
      out.push('<polygon points="' + pts.join(' ') + '" fill="' + (s.relleno || 'none') + '"' + (s.relleno ? ' fill-opacity="0.2"' : '') +
        ' stroke="' + s.color + '" stroke-width="1.5" stroke-linejoin="round"' +
        (s.trazo === 'discontinuo' ? ' stroke-dasharray="4 3"' : '') + '/>');
    });
    for (i = 0; i < n; i++) {
      var c = Math.cos(ang(i)), sn = Math.sin(ang(i)), ls = lineas[i];
      var x = num(cx + (R + gap) * c), y0 = cy + (R + gap) * sn;
      var anchor = c > 0.3 ? 'start' : (c < -0.3 ? 'end' : 'middle');
      var y;
      if (sn < -0.3) y = y0 - (ls.length - 1) * lh;
      else if (sn > 0.3) y = y0 + f;
      else y = y0 - (ls.length - 1) * lh / 2 + f * 0.35;
      var t = '<text x="' + x + '" y="' + num(y) + '" font-size="' + f + '" text-anchor="' + anchor + '" fill="' + ct + '">';
      ls.forEach(function (l, j) {
        t += '<tspan x="' + x + '" dy="' + (j === 0 ? 0 : num(lh)) + '">' + esc(l) + '</tspan>';
      });
      out.push(t + '</text>');
    }
    out.push('</svg>');
    return out.join('');
  }

  INF.radarSvg = radarSvg;
  if (typeof module !== 'undefined') module.exports = INF;
  else if (typeof window !== 'undefined') window.Informe = INF;
})();
