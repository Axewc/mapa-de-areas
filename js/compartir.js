// Imágenes para compartir: tarjetas dibujadas en un canvas (1080×1920 para historias, 1200×630 para vistas previas)
// y botones «Compartir …». Todo ocurre en el dispositivo: nunca se dibuja correo, nombre ni fecha.
// drawCard es síncrona y determinista (mismo card y mismo tamaño, mismo dibujo); la usa también tools/ para las vistas previas.
// card: { type: 'result', area } | { type: 'stamp', station, level: 'ink'|'gold' }
//     | { type: 'passport', count, total, lines: [lineId…] } | { type: 'line', line, pct, noPct? }
// (noPct: true dibuja el anillo lleno y «L#» al centro, sin porcentaje: lo usan las vistas previas, que no llevan nada personal)

// Luminancia aproximada de un color #rgb o #rrggbb (0 si no se entiende).
function cardLum(hex) {
  var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return 0;
  var h = m[1].length === 3 ? m[1].replace(/./g, function (c) { return c + c; }) : m[1];
  return 0.2126 * parseInt(h.substr(0, 2), 16) + 0.7152 * parseInt(h.substr(2, 2), 16) + 0.0722 * parseInt(h.substr(4, 2), 16);
}

function cardColors() {
  var cs = getComputedStyle(document.documentElement), out = {};
  function v(name, fb) { var x = cs.getPropertyValue(name).trim(); return x || fb; }
  out.paper = v('--paper', '#F5F3EC');
  out.panel = v('--panel', '#FFFFFF');
  out.ink = v('--ink', '#16201E');
  out.mark = v('--mark', '#FFE27A');
  out.muted = v('--muted', '#5B6663');
  out.gold = v('--gold', '#9A6F00');
  out.display = v('--f-display', "'Bricolage Grotesque', 'Helvetica Neue', Arial, sans-serif");
  out.mono = v('--f-mono', "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace");
  for (var i = 1; i <= 12; i++) out['l' + i] = v('--l' + i, out.ink);
  // El tablero es siempre la parte oscura: tinta en tema claro, panel en tema oscuro; su texto, la parte clara.
  var dark = cardLum(out.paper) < cardLum(out.ink);
  out.board = dark ? out.panel : out.ink;
  out.boardText = dark ? out.ink : out.paper;
  out.pillText = out.paper; // texto sobre el color de una línea
  return out;
}

// Parte el texto en renglones que quepan en maxW con la fuente ya puesta en ctx.
function cardWrap(ctx, text, maxW) {
  var words = String(text).split(/\s+/).filter(Boolean), lines = [], cur = '', i;
  for (i = 0; i < words.length; i++) {
    var next = cur ? cur + ' ' + words[i] : words[i];
    if (cur && ctx.measureText(next).width > maxW) { lines.push(cur); cur = words[i]; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

// Elige el mayor tamaño (de max a min) con que el texto cabe en maxLines renglones de ancho maxW. Devuelve { size, lines }.
function cardFit(ctx, text, fontOf, max, min, maxW, maxLines) {
  var size = max, lines;
  for (;;) {
    ctx.font = fontOf(size);
    lines = cardWrap(ctx, text, maxW);
    var widest = 0;
    lines.forEach(function (t) { var m = ctx.measureText(t).width; if (m > widest) widest = m; });
    if ((lines.length <= maxLines && widest <= maxW) || size <= min) break;
    size -= 2;
  }
  if (lines.length > maxLines) lines = lines.slice(0, maxLines);
  return { size: size, lines: lines };
}

// Dibuja un bloque de renglones apilados desde y; devuelve la y donde termina.
function cardStack(ctx, items, x, y, align) {
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  items.forEach(function (it) {
    ctx.font = it.font;
    ctx.fillStyle = it.color;
    if ('letterSpacing' in ctx) ctx.letterSpacing = it.spacing || '0px';
    it.lines.forEach(function (t) {
      var lh = it.size * (it.lead || 1.15);
      ctx.fillText(t, x, y + lh / 2 + it.size * 0.33);
      y += lh;
    });
    y += it.gap || 0;
  });
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  return y;
}

function cardRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

// El sello con la misma geometría que stampSvg (viewBox de 100): aro exterior, un anillo por línea, aro dorado y nombre.
function cardStamp(ctx, C, cx, cy, size, stationId, level) {
  var geo = stampGeometry(stationId, LINEAS);
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.translate(50, 50); ctx.rotate(geo.rotation * Math.PI / 180); ctx.translate(-50, -50);
  ctx.lineWidth = 2; ctx.strokeStyle = C.ink;
  ctx.beginPath(); ctx.arc(50, 50, 47, 0, Math.PI * 2); ctx.stroke();
  geo.rings.forEach(function (ring) {
    ctx.lineWidth = geo.stroke; ctx.strokeStyle = ring.color ? C[ring.color] : C.ink;
    ctx.beginPath(); ctx.arc(50, 50, ring.r, 0, Math.PI * 2); ctx.stroke();
  });
  if (level === 'gold') {
    ctx.beginPath(); ctx.arc(50, 50, geo.goldR, 0, Math.PI * 2);
    ctx.globalAlpha = 0.25; ctx.fillStyle = C.gold; ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 2; ctx.strokeStyle = C.gold; ctx.stroke();
  }
  ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = '600 ' + geo.fontSize + 'px ' + C.mono;
  geo.textLines.forEach(function (t, k) { ctx.fillText(t, 50, geo.textYs[k]); });
  ctx.restore();
}

// Franja tipo tablero de salidas: un mosaico por letra, en tinta y marca.
function cardBoard(ctx, C, w, h, title) {
  ctx.fillStyle = C.board; ctx.fillRect(0, 0, w, h);
  var chars = title.split(''), pad = h * 0.16, gap = h * 0.04, i, units = 0;
  for (i = 0; i < chars.length; i++) units += chars[i] === ' ' ? 0.5 : 1;
  var tw = Math.min(h * 0.4, (w - 2 * pad - (chars.length - 1) * gap) / units), th = Math.min(h * 0.56, tw * 1.45);
  var x = (w - (units * tw + (chars.length - 1) * gap)) / 2, y = h - th - h * 0.12;
  ctx.font = '600 ' + Math.round(th * 0.74) + 'px ' + C.mono;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  chars.forEach(function (ch) {
    if (ch !== ' ') {
      ctx.fillStyle = C.boardText; ctx.globalAlpha = 0.14;
      cardRoundRect(ctx, x, y, tw, th, tw * 0.12); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = C.mark;
      ctx.fillText(ch, x + tw / 2, y + th * 0.76);
      x += tw + gap;
    } else x += tw * 0.5 + gap;
  });
  ctx.font = '500 ' + Math.round(h * 0.11) + 'px ' + C.mono;
  ctx.fillStyle = C.boardText; ctx.globalAlpha = 0.7; ctx.textAlign = 'left';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText('MAPA DE ÁREAS', pad, h * 0.18);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.globalAlpha = 1;
}

function cardPill(ctx, C, x, y, text, color, size, align) {
  ctx.font = '600 ' + size + 'px ' + C.mono;
  var tw = ctx.measureText(text).width, w = tw + size * 1.6, h = size * 1.9;
  if (align === 'center') x -= w / 2;
  ctx.fillStyle = color; cardRoundRect(ctx, x, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = C.pillText; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x + w / 2, y + h * 0.66);
  return { w: w, h: h };
}

// Insignias de líneas en renglones que caben en maxW (centradas o a la izquierda).
function cardPills(ctx, C, lines, x, y, maxW, align, size) {
  var gap = size * 0.6, rows = [[]], widths = [0], r = 0;
  ctx.font = '600 ' + size + 'px ' + C.mono;
  lines.forEach(function (l) {
    var pw = ctx.measureText('L' + l.n).width + size * 1.6;
    if (rows[r].length && widths[r] + gap + pw > maxW) { rows.push([]); widths.push(0); r++; }
    widths[r] += (rows[r].length ? gap : 0) + pw;
    rows[r].push({ l: l, w: pw });
  });
  rows.forEach(function (row, ri) {
    var px = align === 'center' ? x + (maxW - widths[ri]) / 2 : x;
    row.forEach(function (it) {
      cardPill(ctx, C, px, y + ri * size * 2.4, 'L' + it.l.n, C['l' + it.l.n], size, 'left');
      px += it.w + gap;
    });
  });
}

// Emblema de un área: mismos anillos que un sello (viewBox de 100); sin colores, un solo anillo de tinta.
function cardEmblem(ctx, C, cx, cy, size, colors, center) {
  var n = colors.length || 1, step = n <= 3 ? 3.6 : 2.5, stroke = step - 0.5, i;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.lineWidth = 2; ctx.strokeStyle = C.ink;
  ctx.beginPath(); ctx.arc(50, 50, 47, 0, Math.PI * 2); ctx.stroke();
  for (i = 0; i < n; i++) {
    ctx.lineWidth = stroke; ctx.strokeStyle = colors.length ? C[colors[i]] : C.ink;
    ctx.beginPath(); ctx.arc(50, 50, 42 - i * step, 0, Math.PI * 2); ctx.stroke();
  }
  if (center) {
    var ri = 42 - (n - 1) * step - stroke / 2 - 1.5;
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '600 ' + Math.round(ri * 0.85 * 10) / 10 + 'px ' + C.mono;
    ctx.fillText(center, 50, 51);
  }
  ctx.restore();
}

function cardLineById(id) {
  for (var i = 0; i < LINEAS.length; i++) if (LINEAS[i].id === id) return LINEAS[i];
  return null;
}

function drawCard(card, w, h) {
  w = w || 1080; h = h || 1920;
  var cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  var ctx = cv.getContext('2d'), C = cardColors();
  var wide = w > h, k = wide ? h / 630 : w / 1080;
  var pad = 70 * k, i;
  ctx.fillStyle = C.paper; ctx.fillRect(0, 0, w, h);

  var title = card.type === 'result' ? 'TU RESULTADO'
    : card.type === 'stamp' ? (card.level === 'gold' ? 'SELLO DORADO' : 'NUEVO SELLO')
    : card.type === 'passport' ? 'MI PASAPORTE' : 'MI META';
  var boardH = wide ? 112 * k : 250 * k;
  cardBoard(ctx, C, w, boardH, title);

  var footH = wide ? 70 * k : 130 * k;
  var host = SITE_URL.replace(/^https?:\/\//, '');
  ctx.fillStyle = C.ink; ctx.globalAlpha = 0.25; ctx.fillRect(pad, h - footH, w - 2 * pad, 2 * k); ctx.globalAlpha = 1;
  ctx.font = '500 ' + Math.round((wide ? 28 : 40) * k) + 'px ' + C.mono;
  ctx.fillStyle = C.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
  ctx.fillText(host, w / 2, h - footH / 2 + (wide ? 8 : 12) * k);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  // Zona del tema: entre la franja y el pie. En horizontal se divide en gráfico (izquierda) y texto (derecha).
  var top = boardH + (wide ? 24 : 70) * k, bottom = h - footH - (wide ? 20 : 50) * k;
  var area = { x: pad, y: top, w: w - 2 * pad, h: bottom - top };
  var gfx, txt;
  if (wide) {
    var gw = Math.min(area.h, area.w * 0.42);
    gfx = { x: area.x, y: area.y, w: gw, h: area.h };
    txt = { x: area.x + gw + 50 * k, y: area.y, w: area.w - gw - 50 * k, h: area.h };
  } else {
    gfx = { x: area.x, y: area.y, w: area.w, h: area.h * 0.54 };
    txt = { x: area.x, y: area.y + area.h * 0.54 + 20 * k, w: area.w, h: area.h * 0.46 - 20 * k };
  }
  var align = wide ? 'left' : 'center', tx = wide ? txt.x : txt.x + txt.w / 2;
  var gcx = gfx.x + gfx.w / 2, gcy = gfx.y + gfx.h / 2, gs = Math.min(gfx.w, gfx.h);
  var body = function (size) { return '500 ' + size + 'px ' + C.display; };
  var head = function (size) { return '700 ' + size + 'px ' + C.display; };
  var mono = function (size) { return '600 ' + size + 'px ' + C.mono; };
  var fit, items, ln, st;

  if (card.type === 'stamp') {
    st = ESTACIONES[card.station];
    cardStamp(ctx, C, gcx, gcy, gs * 0.98, card.station, card.level === 'gold' ? 'gold' : 'ink');
    fit = cardFit(ctx, st ? st.name : card.station, head, (wide ? 70 : 110) * k, 30 * k, txt.w, 2);
    items = [{ font: mono(Math.round((wide ? 26 : 38) * k)), size: (wide ? 26 : 38) * k, color: card.level === 'gold' ? C.gold : C.muted,
      lines: [card.level === 'gold' ? 'SELLO DORADO · TODO DOMINADO' : 'SELLO DE TINTA · ESTACIÓN VISTA'], spacing: '1px', gap: 18 * k },
      { font: head(fit.size), size: fit.size, color: C.ink, lines: fit.lines, gap: 22 * k }];
    var y0 = cardStack(ctx, items, tx, txt.y + (wide ? 40 * k : 0), align);
    var through = LINEAS.filter(function (l) { return l.stations.indexOf(card.station) !== -1; });
    cardPills(ctx, C, through, txt.x, y0, txt.w, align, (wide ? 26 : 38) * k);
  } else if (card.type === 'result') {
    var a = AREAS[card.area], lid = lineForArea(card.area, LINEAS), line = lid ? cardLineById(lid) : null;
    // Emblema tipo sello: un anillo por línea cuyas áreas incluyen esta, y al centro la línea sugerida.
    var through = LINEAS.filter(function (l) { return (l.areas || []).indexOf(card.area) !== -1; }).sort(function (x, y) { return x.n - y.n; });
    cardEmblem(ctx, C, gcx, gcy, gs * 0.98, through.map(function (l) { return 'l' + l.n; }), line ? 'L' + line.n : '');
    fit = cardFit(ctx, a ? a.name : String(card.area), head, (wide ? 60 : 104) * k, 30 * k, txt.w, 3);
    items = [{ font: mono(Math.round((wide ? 24 : 36) * k)), size: (wide ? 24 : 36) * k, color: C.muted, lines: ['MI ÁREA'], spacing: '2px', gap: 16 * k },
      { font: head(fit.size), size: fit.size, color: C.ink, lines: fit.lines, gap: 26 * k }];
    if (line) {
      var lf = cardFit(ctx, 'Tu línea: L' + line.n + ' · ' + line.title, mono, (wide ? 28 : 42) * k, 20 * k, txt.w, 3);
      items.push({ font: mono(lf.size), size: lf.size, color: C.ink, lines: lf.lines });
    }
    cardStack(ctx, items, tx, txt.y + (wide ? 8 * k : 0), align);
  } else if (card.type === 'passport') {
    var done = card.lines || [];
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    var bigS = Math.round(gs * 0.62);
    ctx.font = head(bigS); ctx.fillStyle = C.ink;
    ctx.fillText(String(card.count), gcx, gcy + bigS * 0.2);
    ctx.font = mono(Math.round(gs * 0.085)); ctx.fillStyle = C.muted;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
    ctx.fillText('DE ' + card.total + ' SELLOS', gcx, gcy + bigS * 0.2 + gs * 0.15);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // Rejilla de 12 líneas: llena si tiene sello, punteada si no.
    var cols = wide ? 6 : 4, rows = 12 / cols, cell = Math.min(txt.w / cols, (wide ? txt.h : txt.h * 0.8) / rows);
    var gx = (wide ? txt.x : txt.x + (txt.w - cell * cols) / 2), gy = wide ? txt.y + (txt.h - cell * rows) / 2 - 20 * k : txt.y + 10 * k;
    for (i = 0; i < 12; i++) {
      var lid = LINEAS[i] ? LINEAS[i].id : null, got = done.indexOf(lid) !== -1;
      var ccx = gx + (i % cols) * cell + cell / 2, ccy = gy + Math.floor(i / cols) * cell + cell / 2, rr = cell * 0.38;
      ctx.beginPath(); ctx.arc(ccx, ccy, rr, 0, Math.PI * 2);
      if (got) { ctx.fillStyle = C['l' + (i + 1)]; ctx.fill(); ctx.fillStyle = C.paper; }
      else { ctx.lineWidth = 4 * k; ctx.strokeStyle = C.muted; ctx.setLineDash([10 * k, 8 * k]); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = C.muted; }
      ctx.font = mono(Math.round(rr * 0.62)); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('L' + (i + 1), ccx, ccy + rr * 0.04);
    }
    ctx.textBaseline = 'alphabetic';
    ctx.font = mono(Math.round((wide ? 24 : 36) * k)); ctx.fillStyle = C.muted; ctx.textAlign = align;
    ctx.fillText('LÍNEAS CON SELLO: ' + done.length + ' DE 12', wide ? txt.x : tx, gy + rows * cell + (wide ? 36 : 60) * k);
  } else { // line
    ln = cardLineById(card.line);
    var lcol = ln ? C['l' + ln.n] : C.ink, pct = Math.max(0, Math.min(100, Math.round(card.pct || 0)));
    // Anillo de avance con el porcentaje al centro.
    ctx.lineWidth = 36 * k; ctx.strokeStyle = C.muted; ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(gcx, gcy, gs * 0.38, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.strokeStyle = lcol; ctx.lineCap = 'round';
    if (card.noPct) pct = 100;
    if (pct > 0) { ctx.beginPath(); ctx.arc(gcx, gcy, gs * 0.38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct / 100); ctx.stroke(); }
    ctx.lineCap = 'butt';
    ctx.fillStyle = C.ink; ctx.font = head(Math.round(gs * 0.24)); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (card.noPct) {
      ctx.fillText(ln ? 'L' + ln.n : 'L', gcx, gcy);
    } else {
      ctx.fillText(pct + '%', gcx, gcy - gs * 0.02);
      ctx.font = mono(Math.round(gs * 0.05)); ctx.fillStyle = C.muted;
      ctx.fillText('LISTO PARA APLICAR', gcx, gcy + gs * 0.14);
    }
    ctx.textBaseline = 'alphabetic';
    var lt = ln ? ln.title : String(card.line);
    fit = cardFit(ctx, lt, head, (wide ? 54 : 88) * k, 28 * k, txt.w, 3);
    items = [];
    var bs = (wide ? 26 : 38) * k;
    cardPill(ctx, C, wide ? txt.x : tx, txt.y + (wide ? 20 * k : 0), ln ? 'L' + ln.n : 'L', lcol, bs, wide ? 'left' : 'center');
    items.push({ font: head(fit.size), size: fit.size, color: C.ink, lines: fit.lines, gap: 18 * k });
    if (ln) {
      var cf = cardFit(ctx, ln.company, body, (wide ? 28 : 44) * k, 20 * k, txt.w, 1);
      items.push({ font: body(cf.size), size: cf.size, color: C.muted, lines: cf.lines });
    }
    cardStack(ctx, items, tx, txt.y + bs * 2.1 + (wide ? 20 * k : 0), align);
  }
  return cv;
}

// Ref del enlace de la tarjeta: { kind, id } o null (sin ref el enlace es el del sitio).
function cardRef(card) {
  if (card.type === 'result') return card.area && lineForArea(card.area, LINEAS) ? { kind: 'r', id: card.area } : null;
  if (card.type === 'stamp') return { kind: 's', id: card.station };
  if (card.type === 'line') return { kind: 'l', id: card.line };
  if (card.type === 'passport') {
    if (card.lines && card.lines.length) return { kind: 'l', id: card.lines[0] };
    var ans = typeof savedQuiz === 'function' ? savedQuiz() : null;
    if (ans) {
      var top = scoreAnswers(ans, 3)[0];
      if (top && lineForArea(top.key, LINEAS)) return { kind: 'r', id: top.key };
    }
  }
  return null;
}

function cardName(card) {
  var ref = cardRef(card), id = ref ? ref.id : card.area;
  if (id) return 'mapa-' + card.type + '-' + id + '.png';
  return card.type === 'passport' ? 'mapa-pasaporte.png' : 'mapa-' + card.type + '.png';
}

function cardText(card) {
  if (card.type === 'result') return 'Mi resultado en el Mapa de áreas: ' + (AREAS[card.area] ? AREAS[card.area].name : '') + '. ¿Y tú?';
  if (card.type === 'stamp') return 'Sellé ' + (ESTACIONES[card.station] ? ESTACIONES[card.station].name : '') + ' en el Mapa de áreas. ¿Y tú?';
  if (card.type === 'line') { var l = cardLineById(card.line); return 'Mi meta en el Mapa de áreas: ' + (l ? 'L' + l.n + ' · ' + l.title : '') + '. ¿Y tú?'; }
  return 'Mi pasaporte del Mapa de áreas: ' + card.count + ' de ' + card.total + ' sellos. ¿Y tú?';
}

function cardBlob(cv) {
  return new Promise(function (resolve) {
    try { cv.toBlob(function (b) { resolve(b); }, 'image/png'); } catch (e) { resolve(null); }
  });
}

// Dibuja la tarjeta y arma el archivo PNG. Resuelve { file, name, url, text } o null si no se pudo.
function prepareCard(card) {
  var ready = typeof document.fonts !== 'undefined' && document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  return ready.then(null, function () {}).then(function () {
    return cardBlob(drawCard(card, 1080, 1920));
  }).then(function (blob) {
    if (!blob) return null;
    var name = cardName(card), ref = cardRef(card);
    return { file: new File([blob], name, { type: 'image/png' }), name: name, url: ref ? shareUrl(ref) : SITE_URL, text: cardText(card) };
  }, function () { return null; });
}

// Copia el enlace al portapapeles. Resuelve true si se copió y false si no hay portapapeles o falló.
function copyLink(url) {
  var p = null;
  try { p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : null; } catch (e) { p = null; }
  if (!p || typeof p.then !== 'function') return Promise.resolve(false);
  return p.then(function () { return true; }, function () { return false; });
}

// Envía una tarjeta ya preparada. navigator.share se llama de inmediato (sin esperar nada antes), para no perder la
// activación del toque en Safari. Resuelve 'shared' | 'downloaded' | 'cancelled'. statusEl es una región aria-live.
function sendCard(prep, statusEl) {
  var say = function (t) { if (statusEl) statusEl.textContent = t; };
  if (!prep) { say('No se pudo crear la imagen.'); return Promise.resolve('cancelled'); }
  var canShare = false;
  try { canShare = !!(navigator.canShare && navigator.canShare({ files: [prep.file] }) && navigator.share); } catch (e) { canShare = false; }
  var download = function () {
    var obj = URL.createObjectURL(prep.file), a = document.createElement('a');
    a.href = obj; a.download = prep.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(obj); }, 4000);
    // El estado dice lo que pasó de verdad: si no se pudo copiar, se muestra el enlace para copiarlo a mano.
    return copyLink(prep.url).then(function (ok) {
      if (ok) say('Imagen descargada y enlace copiado.');
      else if (statusEl) {
        statusEl.textContent = 'Imagen descargada. Copia el enlace: ';
        statusEl.append(el('span', { class: 'share-url', text: prep.url }));
      }
      return 'downloaded';
    });
  };
  if (!canShare) return download();
  return navigator.share({ files: [prep.file], url: prep.url, text: prep.text }).then(function () { return 'shared'; }, function (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
    return download();
  });
}

// Comparte la tarjeta: la prepara y la envía.
function shareCard(card, statusEl) {
  return prepareCard(card).then(function (prep) { return sendCard(prep, statusEl); });
}

// Botón + región viva de estado. Lo usan todas las pantallas. La imagen se prepara al crear el botón, así el clic
// puede llamar a navigator.share en el mismo turno; si aún no está lista, se espera y se sigue igual.
function shareButton(label, card) {
  var status = el('span', { class: 'share-status', 'aria-live': 'polite' });
  var btn = el('button', { class: 'btn ghost share-btn', type: 'button', text: label });
  var prepared = null, isReady = false;
  var pending = prepareCard(card).then(function (p) { prepared = p; isReady = true; btn.setAttribute('data-ready', '1'); return p; });
  btn.addEventListener('click', function () {
    if (btn.disabled) return;
    btn.disabled = true;
    status.textContent = '';
    var done = isReady ? sendCard(prepared, status) : pending.then(function (p) { return sendCard(p, status); });
    done.then(null, function () { status.textContent = 'No se pudo compartir.'; }).then(function () { btn.disabled = false; });
  });
  return el('div', { class: 'share-act' }, btn, status);
}

if (typeof module !== 'undefined') module.exports = { cardRef: cardRef, cardName: cardName };
