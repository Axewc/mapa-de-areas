// Gestos del mapa (ES5). Define la global MapGestures; exporta en Node para las pruebas.
// Convierte eventos de puntero, rueda y teclado del contenedor en órdenes de mover, acercar, girar e inclinar.
// Órdenes: pan(dx, dy), zoom(f, x, y), reset(), y opcionales rotate(dRad) y tilt(dRad). Las estaciones se abren con el clic nativo.
// Las coordenadas que recibe cada orden son relativas al contenedor. rotate y tilt son opcionales (el mapa 2D no los pasa).

var MapGestures = (function () {
  var DRAG_PX = 6;          // por debajo de esto, un toque sigue siendo un toque
  var KEY_PAN = 60;
  var KEY_ZOOM = 1.35;

  function bind(host, h) {
    var ptrs = {};          // pointerId -> { x, y, type }
    var order = [];         // ids de los punteros activos, en orden de llegada
    var st = null;          // arrastre de un puntero: { sx, sy, lx, ly, alt, started }
    var pinch = null;       // último estado de dos dedos: { d, a, cx, cy }
    var dragged = false;
    var pinching = false;

    host.style.touchAction = 'none';
    host.setAttribute('tabindex', '0');
    host.setAttribute('aria-label', 'Mapa: arrastra para mover, pellizca o usa la rueda para acercar');

    function rel(e) {
      var r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function two() {
      var a = ptrs[order[0]], b = ptrs[order[1]];
      return {
        d: Math.max(1, Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y))),
        a: Math.atan2(b.y - a.y, b.x - a.x),
        cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2
      };
    }
    function restart() {
      // Un solo dedo que sigue tras el pellizco: continúa desde aquí, sin saltos.
      var p = ptrs[order[0]];
      st = { sx: p.x, sy: p.y, lx: p.x, ly: p.y, alt: false, started: true };
      pinch = null;
    }

    function onDown(e) {
      if (e.button !== undefined && e.button > 2) return;
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY, type: e.pointerType };
      if (order.indexOf(e.pointerId) < 0) order.push(e.pointerId);
      if (order.length === 1) {
        dragged = false;
        pinching = false;
        st = { sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, alt: !!e.shiftKey || e.button === 2, started: false };
      } else if (order.length === 2) {
        pinch = two();
        pinching = true;
        st = null;
      }
    }

    function onMove(e) {
      var p = ptrs[e.pointerId];
      if (!p) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { onUp(e); return; }   // el botón se soltó fuera: estado viejo
      p.x = e.clientX; p.y = e.clientY;
      if (order.length >= 2 && pinch && order.indexOf(e.pointerId) < 2) {
        var cur = two(), o = host.getBoundingClientRect();
        var mdx = cur.cx - pinch.cx, mdy = cur.cy - pinch.cy, mm = Math.sqrt(mdx * mdx + mdy * mdy);
        var dd = cur.d - pinch.d;
        var da = cur.a - pinch.a;
        if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
        dragged = true;
        if (cur.d !== pinch.d) h.zoom(cur.d / pinch.d, cur.cx - o.left, cur.cy - o.top);
        if (da && h.rotate) h.rotate(da);
        if (mm) {
          if (h.tilt && Math.abs(mdy) > 0.7 * mm && Math.abs(dd) < mm) h.tilt(mdy * 0.004);
          else h.pan(mdx, mdy);
        }
        pinch = cur;
        return;
      }
      if (!st || order.length !== 1) return;
      if (!st.started) {
        if ((e.clientX - st.sx) * (e.clientX - st.sx) + (e.clientY - st.sy) * (e.clientY - st.sy) <= DRAG_PX * DRAG_PX) return;
        st.started = true;
        dragged = true;
        try { host.setPointerCapture(e.pointerId); } catch (er) { /* sin captura */ }
      }
      var dx = e.clientX - st.lx, dy = e.clientY - st.ly;
      st.lx = e.clientX; st.ly = e.clientY;
      if (st.alt) {
        if (dx && h.rotate) h.rotate(-dx * 0.006);
        if (dy && h.tilt) h.tilt(dy * 0.004);
      } else if (dx || dy) {
        h.pan(dx, dy);
      }
    }

    function onUp(e) {
      if (!ptrs[e.pointerId]) return;
      delete ptrs[e.pointerId];
      var i = order.indexOf(e.pointerId);
      if (i >= 0) order.splice(i, 1);
      try { host.releasePointerCapture(e.pointerId); } catch (er) { /* sin captura */ }
      if (order.length === 1 && pinching) restart();
      else if (order.length >= 2) pinch = two();
      else if (!order.length) {
        st = null; pinch = null; pinching = false;
        // Un arrastre táctil no deja clic: la marca se limpia tras el clic que el ratón sí manda (en la misma tarea).
        if (dragged) setTimeout(function () { if (!order.length) dragged = false; }, 0);
      }
    }

    function onWheel(e) {
      e.preventDefault();
      var dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1), q = rel(e);
      h.zoom(Math.exp(-dy * 0.0015), q.x, q.y);
    }

    function onDbl(e) {
      var q = rel(e);
      h.zoom(1.6, q.x, q.y);
    }

    // El clic que sigue a un arrastre no abre nada; se cancela en captura y la marca se limpia. Un clic de teclado
    // (Enter o Espacio en una estación: detail 0) nunca se cancela.
    function onClick(e) {
      if (!dragged || e.detail === 0) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    }

    function onCtx(e) { if (dragged || (st && st.alt)) e.preventDefault(); }

    function onKey(e) {
      if (e.target !== host || e.ctrlKey || e.metaKey || e.altKey) return;   // los atajos del navegador siguen valiendo
      var r = host.getBoundingClientRect(), k = e.key, ok = true;
      if (k === 'ArrowLeft') h.pan(KEY_PAN, 0);
      else if (k === 'ArrowRight') h.pan(-KEY_PAN, 0);
      else if (k === 'ArrowUp') h.pan(0, KEY_PAN);
      else if (k === 'ArrowDown') h.pan(0, -KEY_PAN);
      else if (k === '+' || k === '=') h.zoom(KEY_ZOOM, r.width / 2, r.height / 2);
      else if (k === '-') h.zoom(1 / KEY_ZOOM, r.width / 2, r.height / 2);
      else if (k === '0') h.reset();
      else ok = false;
      if (ok) e.preventDefault();
    }

    var ls = [
      ['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp],
      ['wheel', onWheel, { passive: false }], ['dblclick', onDbl], ['contextmenu', onCtx],
      ['keydown', onKey]
    ];
    ls.forEach(function (l) { host.addEventListener(l[0], l[1], l[2]); });
    host.addEventListener('click', onClick, true);

    return function unbind() {
      ls.forEach(function (l) { host.removeEventListener(l[0], l[1], l[2]); });
      host.removeEventListener('click', onClick, true);
    };
  }

  return { bind: bind };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { MapGestures: MapGestures };
