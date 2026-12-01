// Mapa en 3D (maqueta sobre papel) con Three.js. Script clásico (ES5): define la global Metro3D.
// Three.js (build UMD r159, global THREE) se carga bajo demanda desde jsdelivr la primera vez que se pide el 3D;
// si no hay WebGL o el script no llega, la pantalla Mapa se queda con el SVG de siempre (js/pantallas-mapa.js).
// Geometría: la misma de mapLayout (js/core.js), en unidades del viewBox de 360 de ancho, sobre el plano XZ (Y hacia arriba).
// Accesibilidad: el lienzo es decorativo (aria-hidden); cada estación es un <button data-station> encima, con su
// etiqueta para lectores de pantalla, colocado en cada cuadro donde cae la estación en pantalla.

var Metro3D = (function () {
  var THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.159.0/build/three.min.js';
  var loading = null;      // { done: [fn], fail: [fn] } mientras llega el script
  var loadFailed = false;
  var glOk = null;         // cache de supported()
  var renderer = null;     // un solo WebGLRenderer para toda la visita: se vuelve a usar en cada montaje
  var cur = null;          // montaje activo
  var introDone = false;   // la animación de entrada (las vías se dibujan) solo va la primera vez
  var view = null;         // cámara guardada entre redibujos de la misma pantalla { az, tilt, zoom, tx, tz, variant, moved }

  // zoom es relativo a la distancia que muestra todo el trazo (zoom 1); el giro se topa en ±90° para que el texto no
  // quede al revés.
  var TILT0 = 0.14, AZ0 = 0, ZOOM_MIN = 0.8, ZOOM_MAX = 4;
  var TILT_MIN = 0, TILT_MAX = 0.9, AZ_MAX = Math.PI / 2;
  var FOV = 16;
  var PLANE_Y = 12;        // altura de los botones de estación: el plano donde se miden mover y acercar
  // Tren de la meta: vagones (en unidades del mapa) y ciclo en segundos: sale, frena hasta la parada, espera y se desvanece.
  var CAR_L = 26, CAR_W = 12, CAR_H = 9, CAR_GAP = 3, CARS = 3;
  var RIDE = 4, WAIT = 5, FADE = 0.4, FOLLOW_ZOOM = 2.2;

  function supported() {
    if (glOk !== null) return glOk;
    try {
      var c = document.createElement('canvas');
      glOk = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (e) { glOk = false; }
    return glOk;
  }

  function ready() { return typeof THREE !== 'undefined' && !!THREE.WebGLRenderer; }

  // Carga Three.js una sola vez. ok() si llega; fail() si no (sin red, CDN bloqueado).
  function load(ok, fail) {
    if (ready()) { ok(); return; }
    if (loadFailed) { fail(); return; }
    if (loading) { loading.done.push(ok); loading.fail.push(fail); return; }
    loading = { done: [ok], fail: [fail] };
    var s = document.createElement('script');
    s.src = THREE_URL;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onload = function () {
      var l = loading; loading = null;
      if (!ready()) { loadFailed = true; l.fail.forEach(function (f) { f(); }); return; }
      l.done.forEach(function (f) { f(); });
    };
    s.onerror = function () {
      var l = loading; loading = null; loadFailed = true;
      l.fail.forEach(function (f) { f(); });
    };
    document.head.appendChild(s);
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888888';
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // ---------- Geometría ----------
  // Puntos de la polilínea de una línea (como el SVG), sin repetidos.
  function linePoints(segs) {
    var pts = [];
    segs.forEach(function (s) {
      [[s[0], s[1]], [s[2], s[3]]].forEach(function (p) {
        var last = pts[pts.length - 1];
        if (!last || Math.abs(last[0] - p[0]) > 0.01 || Math.abs(last[1] - p[1]) > 0.01) pts.push(p);
      });
    });
    return pts;
  }

  // Camino 3D con esquinas redondeadas (radio r) por la polilínea, a la altura y.
  function roundedPath(pts, y, r, ox, oz) {
    var path = new THREE.CurvePath();
    var V = function (p) { return new THREE.Vector3(p[0] - ox, y, p[1] - oz); };
    if (pts.length < 2) return null;
    var prev = V(pts[0]);
    for (var i = 1; i < pts.length; i++) {
      var p = V(pts[i]);
      if (i === pts.length - 1) { path.add(new THREE.LineCurve3(prev, p)); break; }
      var nx = V(pts[i + 1]);
      var a = prev.distanceTo(p), b = p.distanceTo(nx);
      var rr = Math.min(r, a / 2, b / 2);
      var p1 = p.clone().add(prev.clone().sub(p).setLength(rr));
      var p2 = p.clone().add(nx.clone().sub(p).setLength(rr));
      if (prev.distanceTo(p1) > 0.01) path.add(new THREE.LineCurve3(prev, p1));
      path.add(new THREE.QuadraticBezierCurve3(p1, p, p2));
      prev = p2;
    }
    return path;
  }

  function roundedRect(w, h) {
    var r = h / 2, s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.absarc(x + w - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
    s.lineTo(x + r, y + h);
    s.absarc(x + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
    return s;
  }

  // Pieza extruida acostada sobre el plano: la forma va en XZ y la altura en Y (de y0 a y0 + depth).
  function slab(shape, depth, y0, bevel) {
    var g = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: !!bevel, bevelSize: bevel || 0, bevelThickness: bevel || 0, bevelSegments: 2, curveSegments: 18 });
    g.rotateX(Math.PI / 2);         // la cara de la forma queda boca abajo en y = 0 … depth hacia -Y
    g.translate(0, y0 + depth, 0);  // de y0 a y0 + depth
    return g;
  }

  // ---------- Montaje ----------
  // model: { width, height, variant, focus: { x0, y0, x1, y1 } (caja del encuadre de inicio; sin ella, todo el trazo),
  //   bottom (px que tapa el panel al pie: el encuadre los deja libres), keep (redibujo: conserva la cámara del mismo trazo),
  //   lines: [{ id, color, n, goal }], nodes: [{ id, x, y, w, h, side, lines, name, labelLines, label, done, cur, onGoal }], badges, goal,
  //   goalStations (ids de la meta en orden), train ({ stopIdx, done, label } de trainStop; null sin meta) }
  // handlers: { open(id), firstFrame(), onFollowChange(on) (el usuario movió la cámara y se dejó de seguir al tren) }
  function mount(host, model, handlers) {
    destroy();
    if (!renderer) {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      } catch (e) { renderer = null; return false; }
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setClearColor(0x000000, 0);
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    var m = { host: host, model: model, handlers: handlers, disposables: [], raf: 0, alive: true,
      motion: !reducedMotion(), hoverLines: null, hoverId: null, t0: performance.now(), lastT: performance.now() };
    cur = m;

    var canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'm3-canvas';
    host.textContent = '';
    host.append(canvas);
    var labels = el('div', { class: 'm3-labels', role: 'group', 'aria-label': 'Mapa de líneas y estaciones' });
    var badges = el('div', { class: 'm3-badges', 'aria-hidden': 'true' });
    host.append(badges, labels);
    m.labels = labels;
    if (model.goal && model.train) {
      // Cartel del tren: decorativo (la estación actual ya lo dice en su etiqueta), encima de los botones y sin tapar clics.
      m.trainTag = el('span', { class: 'm3-train-tag', 'aria-hidden': 'true', text: model.train.label });
      host.append(m.trainTag);
    }

    buildScene(m);
    buildOverlay(m, labels, badges);
    bindControls(m);

    // Cámara: en un redibujo, la guardada (con el mismo trazo; con otro, el mismo giro y zoom, y el centro lo pone
    // centerOn). Si no, el encuadre de inicio, en cuanto se conoce el tamaño (resize).
    m.bottom = model.bottom || 0;
    m.cam = { az: AZ0, tilt: TILT0, zoom: 1, tx: 0, tz: 0 };
    m.want = Object.assign({}, m.cam);
    m.pending = null;
    m.moved = false;
    if (model.keep && view && view.moved) {
      m.pending = { az: view.az, tilt: view.tilt, zoom: view.zoom, tx: 0, tz: 0 };
      if (view.variant === model.variant) { m.pending.tx = view.tx; m.pending.tz = view.tz; }
      m.moved = true;
    }
    m.intro = introDone || !m.motion ? 1 : 0;
    introDone = true;

    m.ro = new ResizeObserver(function () { resize(m); });
    m.ro.observe(host);
    m.onVis = function () { kick(m); };
    document.addEventListener('visibilitychange', m.onVis);
    m.mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    m.onScheme = function () { recolor(m); kick(m); };
    if (m.mq && m.mq.addEventListener) m.mq.addEventListener('change', m.onScheme);
    resize(m);
    frame(m, performance.now());
    if (handlers.firstFrame) handlers.firstFrame();
    kick(m);
    return true;
  }

  function track(m, o) { m.disposables.push(o); return o; }

  function buildScene(m) {
    var md = m.model, W = md.width, H = md.height, ox = W / 2, oz = H / 2;
    m.ox = ox; m.oz = oz;
    var scene = new THREE.Scene();
    m.scene = scene;
    m.camera = new THREE.PerspectiveCamera(FOV, 1, 20, 30000);

    // Luz: cielo/suelo cálidos más un sol que proyecta sombras suaves hacia abajo a la derecha.
    m.hemi = new THREE.HemisphereLight(0xffffff, 0xd8d2c0, 2.1);
    scene.add(m.hemi);
    var sun = new THREE.DirectionalLight(0xffffff, 1.35);
    sun.position.set(-160, 420, -220);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 2048);
    var sc = sun.shadow.camera;
    sc.left = -W / 2 - 40; sc.right = W / 2 + 40; sc.top = H / 2 + 40; sc.bottom = -H / 2 - 40; sc.near = 50; sc.far = 1200;
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0008;
    scene.add(sun);
    scene.add(sun.target);
    m.sun = sun;

    // Suelo: sin tablero. El lienzo es transparente sobre el papel de la página y solo se pinta la sombra.
    var shadowG = track(m, new THREE.PlaneGeometry(W * 3, H * 3));
    shadowG.rotateX(-Math.PI / 2);
    m.matShadow = track(m, new THREE.ShadowMaterial({ opacity: 0.10 }));
    var ground = new THREE.Mesh(shadowG, m.matShadow);
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    scene.add(ground);

    // Vías: tubos con la meta más gruesa y un poco más alta, encima de las demás.
    m.tracks = {};
    md.lines.forEach(function (l) {
      var segs = md.paths[l.id] || [];
      var pts = linePoints(segs);
      var goal = l.goal;
      var rad = goal ? 4.1 : 3.3;
      // Cada línea a una altura apenas distinta: donde dos salen juntas de una estación, una queda encima y no parpadean.
      var path = roundedPath(pts, rad + (goal ? 0.6 : 0) + l.n * 0.12, 9, ox, oz);
      if (!path) return;
      var len = path.getLength();
      var g = track(m, new THREE.TubeGeometry(path, Math.max(24, Math.round(len / 2.5)), rad, 10, false));
      var mat = track(m, new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.5, metalness: 0.0, transparent: true, opacity: 1 }));
      var mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.renderOrder = goal ? 2 : 1;
      scene.add(mesh);
      // Tapas redondas en las puntas.
      var capG = track(m, new THREE.SphereGeometry(rad, 14, 10));
      [path.getPoint(0), path.getPoint(1)].forEach(function (p) {
        var cap = new THREE.Mesh(capG, mat);
        cap.position.copy(p);
        cap.castShadow = true;
        scene.add(cap);
      });
      m.tracks[l.id] = { mesh: mesh, mat: mat, color: l.color, path: path, len: len, goal: goal, count: g.index.count, opacity: 1 };
    });

    // Estaciones: fichas de cartulina con borde de tinta (compartidas) o discos con aro de color (de una línea).
    m.matPanel = track(m, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
    m.matInk = track(m, new THREE.MeshStandardMaterial({ color: 0x16201e, roughness: 0.6 }));
    m.matMark = track(m, new THREE.MeshStandardMaterial({ color: 0xffe27a, roughness: 0.6, emissive: 0x000000 }));
    m.lineMats = {};
    md.lines.forEach(function (l) {
      m.lineMats[l.id] = track(m, new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.45, emissive: 0x000000 }));
    });
    m.stations = {};
    var top = 11; // altura de la cara de arriba de una ficha
    md.nodes.forEach(function (n) {
      var grp = new THREE.Group();
      grp.position.set(n.x - ox, 0, n.y - oz);
      var parts = [];
      if (n.lines.length > 1) {
        var outer = track(m, slab(roundedRect(n.w + 6, n.h + 6), top - 0.5, 0, 0));
        var o = new THREE.Mesh(outer, m.matInk); o.castShadow = true; o.receiveShadow = true; grp.add(o);
        var inner = track(m, slab(roundedRect(n.w, n.h), 1.2, top - 0.6, 0));
        var face = new THREE.Mesh(inner, n.cur ? m.matMark : m.matPanel); face.receiveShadow = true; grp.add(face);
        parts.push(o, face);
        n.lines.forEach(function (lid, i) {
          var cx = -(n.lines.length - 1) * 8 / 2 + i * 8;
          var dot = new THREE.Mesh(track(m, new THREE.CylinderGeometry(n.done ? 2.9 : 2.9, 2.9, 1.6, 18)), n.done ? m.lineMats[lid] : m.matPanel);
          dot.position.set(cx, top + 1.2, 0);
          grp.add(dot);
          if (!n.done) {
            var ring = new THREE.Mesh(track(m, new THREE.TorusGeometry(2.9, 0.85, 8, 24)), m.lineMats[lid]);
            ring.rotation.x = Math.PI / 2;
            ring.position.set(cx, top + 2, 0);
            grp.add(ring);
          }
        });
      } else {
        var lid = n.lines[0];
        var body = new THREE.Mesh(track(m, new THREE.CylinderGeometry(8.2, 8.6, top, 32)), m.lineMats[lid]);
        body.position.y = top / 2; body.castShadow = true; body.receiveShadow = true; grp.add(body);
        var cap = new THREE.Mesh(track(m, new THREE.CylinderGeometry(n.done ? 0.01 : 4.6, n.done ? 0.01 : 4.6, 1, 28)), n.cur ? m.matMark : m.matPanel);
        cap.position.y = top + 0.3; grp.add(cap);
        parts.push(body, cap);
      }
      // Estación actual: halo amarillo en el tablero que late despacio.
      if (n.cur) {
        var hw = (n.lines.length > 1 ? n.w : 16) + 18, hh = (n.lines.length > 1 ? n.h : 16) + 18;
        var halo = new THREE.Mesh(track(m, slab(roundedRect(Math.max(hw, hh), hh), 0.6, 0.05, 0)), m.matMark);
        halo.receiveShadow = true;
        grp.add(halo);
        m.halo = halo;
      }
      scene.add(grp);
      m.stations[n.id] = { grp: grp, lift: 0, want: 0, node: n };
    });

    if (md.goal && md.train && m.tracks[md.goal]) buildTrain(m);
    recolor(m);
  }

  // Tren de tres vagones que sigue la vía de la meta: la cabina en tinta con frente amarillo (--mark) y dos faros, y dos
  // vagones con techo del color de la línea y ventanas amarillas. Cada vagón es un grupo que se coloca en la vía en cada
  // cuadro (path.getPointAt(u - k * gap)), así siguen las curvas. La parada sale del punto de la vía más cercano a la
  // estación actual (o a la última, con la línea completa), buscado una sola vez en 200 pasos.
  function buildTrain(m) {
    var md = m.model, trk = m.tracks[md.goal];
    var mat = function (c, extra) {
      return track(m, new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, transparent: false, opacity: 1 }, extra || {})));
    };
    // Las ventanas, encendidas: brillan un poco con su propio color (--mark × 0.35).
    var M = m.trainMats = { ink: mat(0x16201e), mark: mat(0xffe27a), line: mat(0x888888), win: mat(0xffe27a, { emissive: 0x59502b }),
      light: mat(0xffffff, { emissive: 0xfff2b0, emissiveIntensity: 0.8 }) };
    var mesh = function (g, mt, shadow) { var o = new THREE.Mesh(track(m, g), mt); o.castShadow = !!shadow; return o; };
    var cars = [];
    for (var k = 0; k < CARS; k++) {
      var car = new THREE.Group();
      if (k === 0) {
        car.add(mesh(slab(roundedRect(CAR_L, CAR_W), CAR_H, 0, 0), M.ink, true));
        // Frente: media luna amarilla sobre la punta redonda y una franja detrás; dos faros en la punta.
        var nose = mesh(new THREE.CylinderGeometry(CAR_W / 2 + 0.15, CAR_W / 2 + 0.15, CAR_H + 0.15, 24, 1, false, 0, Math.PI), M.mark);
        nose.position.set(CAR_L / 2 - CAR_W / 2, (CAR_H + 0.15) / 2, 0);
        car.add(nose);
        var band = mesh(new THREE.BoxGeometry(3, CAR_H + 0.15, CAR_W + 0.3), M.mark);
        band.position.set(CAR_L / 2 - CAR_W / 2 - 1.5, (CAR_H + 0.15) / 2, 0);
        car.add(band);
        [-3.3, 3.3].forEach(function (z) {
          var lamp = mesh(new THREE.SphereGeometry(1.5, 12, 8), M.light);
          lamp.position.set(CAR_L / 2 - 0.6, CAR_H - 2.4, z);
          car.add(lamp);
        });
      } else {
        car.add(mesh(slab(roundedRect(CAR_L, CAR_W), CAR_H - 3, 0, 0), M.ink, true));
        car.add(mesh(slab(roundedRect(CAR_L - 0.6, CAR_W - 0.6), 3, CAR_H - 3, 0), M.line, true));
        for (var wi = 0; wi < 4; wi++) {
          var win = mesh(new THREE.BoxGeometry(3.6, 0.5, CAR_W - 4.5), M.win);
          win.position.set(-7.5 + wi * 5, CAR_H + 0.2, 0);
          car.add(win);
        }
      }
      car.visible = false;
      m.scene.add(car);
      cars.push(car);
    }
    // Fracción de la vía donde para el tren.
    var sid = (md.goalStations || [])[md.train.stopIdx];
    var node = md.nodes.filter(function (n) { return n.id === sid; })[0];
    var stopU = 1, best = Infinity;
    if (node) {
      for (var i = 0; i <= 200; i++) {
        var p = trk.path.getPointAt(i / 200);
        var d = (p.x - (node.x - m.ox)) * (p.x - (node.x - m.ox)) + (p.z - (node.y - m.oz)) * (p.z - (node.y - m.oz));
        if (d < best) { best = d; stopU = i / 200; }
      }
    }
    // La cabina para con la punta en el borde de la estación, sin taparla (salvo en la primera: no hay vía antes).
    var half = node ? Math.max(node.w, 16) / 2 : 0;
    stopU = Math.max(Math.min(0.01, stopU), stopU - (CAR_L / 2 + half) / trk.len);
    m.train = { labelSide: node ? node.side : null, cars: cars, gap: (CAR_L + CAR_GAP) / trk.len, stopU: stopU, u: stopU, alpha: 1, visible: false, stopped: false,
      t0: null, lead: new THREE.Vector3() };
  }

  // Punto y tangente de la vía en u; antes del inicio (u < 0, vagones de atrás al salir) sigue la recta de la punta.
  function trackPose(trk, u) {
    var a = Math.max(0, Math.min(1, u));
    var p = trk.path.getPointAt(a), tg = trk.path.getTangentAt(a);
    if (u < 0) p.add(tg.clone().multiplyScalar(u * trk.len));
    return { p: p, t: tg };
  }

  // Avanza el ciclo del tren y coloca los vagones. Devuelve true si se mueve (hay que seguir pintando).
  function stepTrain(m, t) {
    var T = m.train, trk = m.tracks[m.model.goal], busy = false;
    if (!m.motion) {
      // Movimiento reducido: quieto en la parada, con su cartel.
      T.u = T.stopU; T.alpha = 1; T.visible = true; T.stopped = true;
    } else if (m.intro < 1) {
      T.visible = false; T.stopped = false;
    } else {
      if (T.t0 === null) T.t0 = t;
      var ph = ((t - T.t0) / 1000) % (RIDE + WAIT + FADE);
      var u0 = Math.min(0.01, T.stopU);
      if (ph < RIDE) {
        var q = ph / RIDE;
        T.u = u0 + (T.stopU - u0) * (1 - Math.pow(1 - q, 3)); // frena al llegar
        T.alpha = Math.min(1, ph / FADE);
        T.stopped = false;
      } else if (ph < RIDE + WAIT) {
        T.u = T.stopU; T.alpha = 1; T.stopped = true;
      } else {
        T.u = T.stopU; T.alpha = Math.max(0, 1 - (ph - RIDE - WAIT) / FADE); T.stopped = false;
      }
      T.visible = true;
      busy = true;
    }
    T.cars.forEach(function (car, k) {
      car.visible = T.visible && T.alpha > 0.01;
      if (!car.visible) return;
      var ps = trackPose(trk, T.u - k * T.gap);
      car.position.set(ps.p.x, ps.p.y + 1.5, ps.p.z);
      car.rotation.y = Math.atan2(-ps.t.z, ps.t.x);
      if (k === 0) T.lead.copy(car.position);
    });
    // Transparentes solo mientras aparece o se desvanece (así no cambian el orden de pintado el resto del tiempo).
    var fading = T.alpha < 1;
    Object.keys(m.trainMats).forEach(function (key) {
      var mt = m.trainMats[key];
      mt.opacity = T.alpha;
      if (mt.transparent !== fading) { mt.transparent = fading; mt.needsUpdate = true; }
    });
    return busy;
  }

  function recolor(m) {
    var md = m.model, C = function (v) { return new THREE.Color(cssVar(v)); };
    var pc = C('--paper');
    var dark = 0.2126 * pc.r + 0.7152 * pc.g + 0.0722 * pc.b < 0.2; // papel oscuro: tema de noche
    m.dark = dark;
    m.matShadow.opacity = dark ? 0.22 : 0.10;
    m.hemi.intensity = dark ? 1.2 : 2.1;
    m.hemi.groundColor = dark ? new THREE.Color(0x1d2421) : new THREE.Color(0xd8d2c0);
    m.sun.intensity = dark ? 1.0 : 1.35;
    m.matPanel.color = C('--panel');
    m.matInk.color = C('--ink');
    m.matMark.color = C('--mark');
    md.lines.forEach(function (l) {
      var c = C('--' + l.color);
      if (m.tracks[l.id]) m.tracks[l.id].mat.color = c;
      m.lineMats[l.id].color = c.clone();
      m.lineMats[l.id].emissive = c.clone().multiplyScalar(0.12);
    });
    if (m.trainMats) {
      m.trainMats.ink.color = C('--ink');
      m.trainMats.mark.color = C('--mark');
      m.trainMats.win.color = C('--mark');
      m.trainMats.win.emissive = C('--mark').multiplyScalar(0.35);
      var gl = md.lines.filter(function (l) { return l.id === md.goal; })[0];
      if (gl) m.trainMats.line.color = C('--' + gl.color);
    }
  }

  // ---------- Capa HTML: botones de estación e insignias ----------
  function buildOverlay(m, labels, badges) {
    var md = m.model;
    m.btns = [];
    md.nodes.forEach(function (n) {
      var t = el('span', { class: 'm3-t side-' + n.side, 'aria-hidden': 'true' });
      n.labelLines.forEach(function (s) { t.append(el('span', { text: s })); });
      var b = el('button', { type: 'button', class: 'm3-st' + (n.done ? ' done' : '') + (n.cur ? ' cur' : '') + (n.onGoal ? ' on-goal' : ''),
        'data-station': n.id, 'aria-label': n.label }, t);
      // El botón cubre la ficha (las compartidas son más anchas), con 44 px como mínimo; la etiqueta empieza donde termina
      // la ficha, como en el SVG.
      b.style.setProperty('--bw', String(Math.max(n.w, 16)));
      b.style.setProperty('--bh', String(Math.max(n.h, 16)));
      // El clic que sigue a un arrastre lo cancela MapGestures (en captura, en el contenedor): aquí solo llegan toques.
      b.addEventListener('click', function () { m.handlers.open(n.id); });
      b.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'touch') hover(m, n.id); });
      b.addEventListener('pointerleave', function () { if (m.hoverId === n.id) hover(m, null); });
      b.addEventListener('focus', function () { hover(m, n.id); ensureVisible(m, n); });
      b.addEventListener('blur', function () { if (m.hoverId === n.id) hover(m, null); });
      labels.append(b);
      m.btns.push({ b: b, n: n, v: new THREE.Vector3(n.x - m.ox, 12, n.y - m.oz) });
    });
    m.badgeEls = [];
    md.badges.forEach(function (bd) {
      var line = md.lines.filter(function (l) { return l.id === bd.line; })[0];
      var s = el('span', { class: 'm3-badge ' + (line ? line.color : ''), text: 'L' + bd.n });
      badges.append(s);
      m.badgeEls.push({ s: s, v: new THREE.Vector3(bd.x - m.ox, 8, bd.y - m.oz) });
    });
  }

  // Resalta una estación (y sus líneas) o, con lineId, una línea. null: nada.
  function hover(m, id) {
    m.hoverId = id;
    var n = id ? m.stations[id] && m.stations[id].node : null;
    m.hoverLines = n ? n.lines : null;
    Object.keys(m.stations).forEach(function (k) { m.stations[k].want = k === id ? 5 : 0; });
    kick(m);
  }

  function highlightLine(lineId) {
    if (!cur) return;
    cur.hoverId = null;
    cur.hoverLines = lineId ? [lineId] : null;
    Object.keys(cur.stations).forEach(function (k) {
      cur.stations[k].want = lineId && cur.stations[k].node.lines.indexOf(lineId) !== -1 ? 3 : 0;
    });
    kick(cur);
  }

  // ---------- Cámara ----------
  // La cámara mira a (tx, tz) desde la distancia base / zoom; base es la que muestra todo el trazo con el giro y la
  // inclinación de inicio. El centro de proyección sube la mitad de m.bottom: lo que la cámara mira queda en el centro de
  // la parte visible, arriba del panel. Las órdenes de los gestos cambian m.want y la cámara las sigue al instante; los
  // botones y «Reencuadrar» la llevan con suavidad (de golpe con movimiento reducido).
  function resize(m) {
    if (!m.alive) return;
    var w = m.host.clientWidth || 1, h = m.host.clientHeight || 1;
    if (w === m.w && h === m.h) return;
    m.w = w; m.h = h;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    m.camera.aspect = w / h;
    m.camera.setViewOffset(w, h, 0, Math.min(m.bottom, h / 2) / 2, w, h);
    m.camera.updateProjectionMatrix();
    m.base = fitDistance(m, allBox(m), AZ0, TILT0);
    if (!m.framed && w > 1 && h > 1) {
      m.framed = true;
      m.want = m.pending || home(m);
      clampWant(m);
      m.cam = Object.assign({}, m.want);
      if (m.afterFrame) { setCenter(m, m.afterFrame[0], m.afterFrame[1], true); m.afterFrame = null; }
    }
    kick(m);
  }

  // Todo el trazo, con un poco de aire (como el 2D).
  function allBox(m) { return { x0: -8, y0: -8, x1: m.model.width + 8, y1: m.model.height + 8 }; }

  // Píxeles de pantalla por unidad del mapa a esta distancia de la cámara.
  function focal(m) { return m.h / (2 * Math.tan(FOV * Math.PI / 360)); }

  // Distancia a la que la caja b (en unidades del mapa), vista desde su centro con este giro e inclinación, cabe en la
  // parte visible del lienzo (sin la franja del panel).
  function fitDistance(m, b, az, tilt) {
    var cx = (b.x0 + b.x1) / 2 - m.ox, cz = (b.y0 + b.y1) / 2 - m.oz;
    var corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]];
    var lo = 10, hi = 25000, cam = m.camera, v = new THREE.Vector3(), top = m.h - Math.min(m.bottom, m.h / 2);
    for (var it = 0; it < 32; it++) {
      var d = (lo + hi) / 2;
      place(m, { az: az, tilt: tilt, zoom: 1, tx: cx, tz: cz }, d);
      var ok = true;
      for (var i = 0; i < corners.length && ok; i++) {
        v.set(corners[i][0] - m.ox, 0, corners[i][1] - m.oz).project(cam);
        var x = (v.x + 1) / 2 * m.w, y = (1 - v.y) / 2 * m.h;
        if (v.z > 1 || x < 0 || x > m.w || y < 0 || y > top) ok = false;
      }
      if (ok) hi = d; else lo = d;
    }
    return hi;
  }

  // Encuadre de inicio: model.focus (la meta; sin meta, todo el trazo), nunca por debajo de la escala natural (1 px por
  // unidad del mapa en el centro): así cada estación tiene sus 44 px y las etiquetas sus 12 px. Si la caja no cabe a esa
  // escala, queda centrada.
  function home(m) {
    var b = m.model.focus || allBox(m);
    var d = Math.min(fitDistance(m, b, AZ0, TILT0), focal(m));
    return { az: AZ0, tilt: TILT0, zoom: m.base / d, tx: (b.x0 + b.x1) / 2 - m.ox, tz: (b.y0 + b.y1) / 2 - m.oz };
  }

  function place(m, c, dist) {
    var cam = m.camera, d = dist / c.zoom;
    var sinT = Math.sin(c.tilt), cosT = Math.cos(c.tilt);
    cam.position.set(c.tx + d * sinT * Math.sin(c.az), d * cosT, c.tz + d * sinT * Math.cos(c.az));
    cam.up.set(0, 1, 0);
    // Mirando casi desde arriba, «arriba» de la pantalla es el norte del mapa (-Z), girado con el azimut.
    if (c.tilt < 0.05) cam.up.set(-Math.sin(c.az), 0, -Math.cos(c.az));
    cam.lookAt(c.tx, 0, c.tz);
    cam.updateMatrixWorld();
  }

  // Punto del plano de las estaciones bajo el píxel (x, y) del lienzo, con la cámara ya colocada. null si no lo hay.
  var ray = null, plane = null;
  function under(m, x, y) {
    if (!ray) { ray = new THREE.Raycaster(); plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PLANE_Y); }
    ray.setFromCamera(new THREE.Vector2(x / m.w * 2 - 1, 1 - y / m.h * 2), m.camera);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }

  // Topes: zoom de 0.8× a 4×, inclinación, giro de ±90° y el centro dentro de la caja del trazo (desde zoom 1).
  function clampWant(m) {
    var c = m.want, W = m.model.width / 2, H = m.model.height / 2;
    c.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, c.zoom));
    c.tilt = Math.max(TILT_MIN, Math.min(TILT_MAX, c.tilt));
    c.az = Math.max(-AZ_MAX, Math.min(AZ_MAX, c.az));
    c.tx = Math.max(-W, Math.min(W, c.tx));
    c.tz = Math.max(-H, Math.min(H, c.tz));
  }

  // Un gesto parte de lo que se ve (si «Reencuadrar» iba a medio camino, se queda ahí) y se aplica sin espera.
  function grab(m) { m.want = Object.assign({}, m.cam); }
  function commitNow(m) { clampWant(m); m.cam = Object.assign({}, m.want); m.moved = true; kick(m); }
  function visibleMid(m) { return { x: m.w / 2, y: (m.h - Math.min(m.bottom, m.h / 2)) / 2 }; }

  // Mover: el punto del mapa en el centro de la parte visible se corre (dx, dy) píxeles, con el giro y la inclinación.
  function panBy(m, dx, dy) {
    if (!m.framed) return;
    grab(m);
    place(m, m.want, m.base);
    var c = visibleMid(m), a = under(m, c.x, c.y), b = under(m, c.x - dx, c.y - dy);
    if (!a || !b) return;
    m.want.tx += b.x - a.x; m.want.tz += b.z - a.z;
    commitNow(m);
  }

  // Acercar hacia (x, y): el punto del mapa bajo ese píxel se queda fijo. now: al instante (gestos); si no, con suavidad.
  function zoomAt(m, f, x, y, now) {
    if (!m.framed) return;
    if (now) grab(m);
    place(m, m.want, m.base);
    var a = under(m, x, y);
    m.want.zoom *= f;
    clampWant(m);
    place(m, m.want, m.base);
    var b = under(m, x, y);
    if (a && b) { m.want.tx += a.x - b.x; m.want.tz += a.z - b.z; }
    if (now) commitNow(m);
    else { clampWant(m); m.moved = true; kick(m); }
  }

  function rotateBy(m, d) { if (!m.framed) return; grab(m); m.want.az += d; commitNow(m); }
  function tiltBy(m, d) { if (!m.framed) return; grab(m); m.want.tilt += d; commitNow(m); }

  // Pone (x, y) del mapa en el centro de la parte visible. now: sin animación.
  function setCenter(m, x, y, now) {
    if (!m.framed) { m.afterFrame = [x, y]; return; }
    m.want.tx = x - m.ox; m.want.tz = y - m.oz;
    clampWant(m);
    m.moved = true;
    if (now) m.cam = Object.assign({}, m.want);
    kick(m);
  }

  // Si la estación enfocada con el teclado queda fuera de la parte visible, la cámara se mueve hacia ella.
  function ensureVisible(m, n) {
    if (!m.w || !m.framed) return;
    var v = new THREE.Vector3(n.x - m.ox, PLANE_Y, n.y - m.oz).project(m.camera);
    var sx = (v.x + 1) / 2 * m.w, sy = (1 - v.y) / 2 * m.h, top = m.h - Math.min(m.bottom, m.h / 2);
    if (v.z > 1 || sx < 30 || sx > m.w - 30 || sy < 30 || sy > top - 30) { unfollow(m); setCenter(m, n.x, n.y, false); }
  }

  // «Seguir al tren»: la cámara lleva su centro hacia el vagón de la cabina, con zoom de 2.2 como mínimo. Cualquier
  // movimiento de la cámara del usuario (gestos, botones, Tab a una estación fuera de la vista) lo suelta y avisa con
  // handlers.onFollowChange(false).
  function follow(on) {
    if (!cur) return false;
    cur.follow = !!on && !!cur.train;
    kick(cur);
    return cur.follow;
  }
  function unfollow(m) {
    if (!m.follow) return;
    m.follow = false;
    if (m.handlers.onFollowChange) m.handlers.onFollowChange(false);
  }

  // Para las pruebas: dónde va el tren (lead: centro de la cabina en unidades del mapa). null sin tren.
  function trainState() {
    if (!cur || !cur.train) return null;
    var T = cur.train;
    return { cars: T.cars.length, u: T.u, stopU: T.stopU, visible: T.visible, stopped: T.stopped, alpha: T.alpha,
      lead: { x: T.lead.x + cur.ox, y: T.lead.z + cur.oz }, following: !!cur.follow };
  }

  function resetView() {
    if (!cur || !cur.framed) return;
    unfollow(cur);
    cur.want = home(cur);
    clampWant(cur);
    cur.moved = false;
    kick(cur);
  }

  // Todo el trazo, sin el piso de la escala natural.
  function fitAll() {
    if (!cur || !cur.framed) return;
    unfollow(cur);
    cur.want = { az: AZ0, tilt: TILT0, zoom: 1, tx: 0, tz: 0 };
    cur.moved = true;
    kick(cur);
  }

  function zoomBy(f) {
    if (!cur) return;
    unfollow(cur);
    var c = visibleMid(cur);
    zoomAt(cur, f, c.x, c.y, false);
  }

  // Centro de la vista (lo que la cámara mira) en unidades del mapa.
  function center() { return cur ? { x: cur.want.tx + cur.ox, y: cur.want.tz + cur.oz } : null; }
  function centerOn(x, y, now) { if (cur) setCenter(cur, x, y, !!now); }
  function state() {
    if (!cur) return null;
    var w = cur.want;
    return { az: w.az, tilt: w.tilt, zoom: w.zoom, x: w.tx + cur.ox, y: w.tz + cur.oz, moved: cur.moved };
  }

  // Gestos de mapa (js/mapa-gestos.js) en el contenedor: arrastrar mueve, rueda y pellizco acercan hacia el punto,
  // botón derecho o Mayús (o dos dedos) giran e inclinan; flechas, + y − con el contenedor enfocado; 0 reencuadra.
  function bindControls(m) {
    // Tocar el mapa (aunque no se arrastre) también suelta «Seguir al tren».
    var onDown = function () { unfollow(m); };
    m.host.addEventListener('pointerdown', onDown);
    var unbindGestures = MapGestures.bind(m.host, {
      pan: function (dx, dy) { unfollow(m); panBy(m, dx, dy); },
      zoom: function (f, x, y) { unfollow(m); zoomAt(m, f, x, y, true); },
      rotate: function (d) { unfollow(m); rotateBy(m, d); },
      tilt: function (d) { unfollow(m); tiltBy(m, d); },
      reset: function () { resetView(); }
    });
    m.unbind = function () { m.host.removeEventListener('pointerdown', onDown); unbindGestures(); };
    m.host.setAttribute('role', 'group'); // la etiqueta de los gestos va en un grupo, no en un div sin papel
  }

  // ---------- Cuadros ----------
  function kick(m) {
    if (!m || !m.alive || m.raf) return;
    m.raf = requestAnimationFrame(function (t) { m.raf = 0; frame(m, t); });
  }

  function ease(a, b, k) { return a + (b - a) * k; }

  function frame(m, t) {
    if (!m.alive) return;
    var dt = Math.min(0.05, (t - m.lastT) / 1000);
    m.lastT = t;
    var busy = false;
    if (!m.w) resize(m);

    // Tren (antes de la cámara: «Seguir al tren» la lleva hacia donde queda la cabina en este cuadro).
    if (m.train) {
      if (stepTrain(m, t)) busy = true;
      if (m.follow && m.framed && m.train.visible) {
        m.want.tx = m.train.lead.x; m.want.tz = m.train.lead.z;
        m.want.zoom = Math.max(m.want.zoom, FOLLOW_ZOOM);
        clampWant(m);
        m.moved = true;
      }
    }

    // Cámara: se acerca a la deseada con suavidad (de golpe con movimiento reducido).
    var k = m.motion ? 1 - Math.pow(0.0005, dt) : 1;
    var c = m.cam, wv = m.want;
    ['az', 'tilt', 'zoom', 'tx', 'tz'].forEach(function (key) {
      var nv = ease(c[key], wv[key], k);
      if (Math.abs(nv - wv[key]) < 1e-4) nv = wv[key]; else busy = true;
      c[key] = nv;
    });
    if (m.framed) view = { az: wv.az, tilt: wv.tilt, zoom: wv.zoom, tx: wv.tx, tz: wv.tz, variant: m.model.variant, moved: m.moved };
    place(m, c, m.base);
    if (m.resetBtn) m.resetBtn.hidden = !m.moved;

    // Entrada: las vías se dibujan de su primera a su última estación.
    if (m.intro < 1) {
      m.intro = Math.min(1, (t - m.t0) / 1100);
      busy = true;
    }
    var e = 1 - Math.pow(1 - m.intro, 3);
    Object.keys(m.tracks).forEach(function (id) {
      var tr = m.tracks[id];
      var cnt = Math.round(tr.count * e / 3) * 3;
      tr.mesh.geometry.setDrawRange(0, m.intro >= 1 ? Infinity : cnt);
      var want = m.hoverLines && m.hoverLines.indexOf(id) === -1 ? 0.18 : 1;
      var o = m.motion ? ease(tr.opacity, want, 1 - Math.pow(0.0001, dt)) : want;
      if (Math.abs(o - want) < 0.005) o = want; else busy = true;
      tr.opacity = o;
      tr.mat.opacity = o;
      tr.mat.depthWrite = o > 0.99;
    });

    // Estaciones que se levantan al pasar por encima o al enfocarlas.
    Object.keys(m.stations).forEach(function (id) {
      var s = m.stations[id];
      var l = m.motion ? ease(s.lift, s.want, 1 - Math.pow(0.0005, dt)) : s.want;
      if (Math.abs(l - s.want) < 0.02) l = s.want; else busy = true;
      s.lift = l;
      s.grp.position.y = l;
      var sc = 1 + l * 0.03;
      s.grp.scale.set(sc, 1, sc);
    });

    if (m.motion) {
      var secs = (t - m.t0) / 1000;
      if (m.halo) {
        var p = 1 + 0.08 * Math.sin(secs * 2.4);
        m.halo.scale.set(p, 1, p);
        busy = true;
      }
    }

    renderer.render(m.scene, m.camera);
    placeOverlay(m);

    // Se detiene si la página está oculta o el mapa salió de la pantalla; vuelve con kick().
    var hidden = document.hidden || !m.host.isConnected || m.host.closest('[hidden]');
    if (busy && !hidden) kick(m);
  }

  // Coloca cada botón donde cae su estación en pantalla. El texto escala un poco con la cercanía.
  function placeOverlay(m) {
    var v = new THREE.Vector3(), w = m.w, h = m.h, cam = m.camera;
    // Píxeles de pantalla por unidad del mapa a la distancia de cada estación.
    var focal = h / (2 * Math.tan(FOV * Math.PI / 360));
    m.btns.forEach(function (o) {
      v.copy(o.v);
      v.y += m.stations[o.n.id].lift;
      var ppu = focal / Math.max(1, cam.position.distanceTo(v));
      v.project(cam);
      var x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      // La letra no baja de 12 px (escala 1); muy lejos, los nombres se ocultan (.tiny).
      var s = Math.max(1, Math.min(1.6, ppu));
      o.b.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%)';
      o.b.style.setProperty('--s', s.toFixed(3));
      o.b.style.setProperty('--k', ppu.toFixed(3));
      var off = v.z > 1 || x < -40 || x > w + 40 || y < -40 || y > h + 40;
      o.b.classList.toggle('off', off);
      // Muy lejos, los nombres se enciman: se ocultan (vuelven al pasar por encima o al enfocar la estación), salvo los de
      // la ruta meta.
      o.b.classList.toggle('tiny', ppu < 0.8 && !o.n.onGoal);
    });
    // Cartel del tren, en pantalla: se proyectan las 4 esquinas del techo de la cabina y el cartel va centrado sobre la
    // cabina, arriba de la más alta (con 6 px de aire). Si el nombre de la estación de parada va arriba (side 't'), el
    // cartel va abajo de la cabina, para no taparlo.
    if (m.trainTag && m.train) {
      var T = m.train, cab = T.cars[0];
      var hide = !T.visible || T.alpha <= 0.01;
      var minY = Infinity, maxY = -Infinity, sx = 0, n = 0;
      if (!hide) {
        cab.updateMatrixWorld();
        [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (c) {
          v.set(c[0] * CAR_L / 2, CAR_H, c[1] * CAR_W / 2).applyMatrix4(cab.matrixWorld).project(cam);
          if (v.z > 1) { hide = true; return; }
          var py = (1 - v.y) / 2 * h;
          sx += (v.x + 1) / 2 * w; n++;
          minY = Math.min(minY, py); maxY = Math.max(maxY, py);
        });
      }
      if (!hide && n) {
        var below = T.labelSide === 't';
        var ty = below ? maxY + 6 : minY - 6;
        m.trainTag.style.transform = 'translate(' + (sx / n).toFixed(1) + 'px,' + ty.toFixed(1) + 'px) translate(-50%,' + (below ? '0' : '-100%') + ')';
      }
      m.trainTag.style.opacity = hide ? '0' : T.alpha.toFixed(2);
      m.trainTag.classList.toggle('off', hide);
    }
    m.badgeEls.forEach(function (o) {
      v.copy(o.v).project(cam);
      var x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      o.s.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%)';
    });
  }

  function destroy() {
    var m = cur;
    if (!m) return;
    m.alive = false;
    cur = null;
    if (m.raf) cancelAnimationFrame(m.raf);
    if (m.ro) m.ro.disconnect();
    document.removeEventListener('visibilitychange', m.onVis);
    if (m.mq && m.mq.removeEventListener) m.mq.removeEventListener('change', m.onScheme);
    if (m.unbind) m.unbind();
    m.disposables.forEach(function (d) { if (d && d.dispose) d.dispose(); });
    // La sombra del sol tiene su propio render target (uno por montaje): se libera con la luz.
    if (m.sun) { if (m.sun.dispose) m.sun.dispose(); else if (m.sun.shadow && m.sun.shadow.dispose) m.sun.shadow.dispose(); }
    if (renderer && renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    if (renderer) renderer.renderLists.dispose();
  }

  // Vuelve a pintar (por ejemplo, al regresar a la pantalla Mapa ya montada).
  function refresh() { if (cur) { cur.w = 0; kick(cur); } }

  function setResetButton(b) { if (cur) cur.resetBtn = b; }
  function active() { return !!cur; }
  // Para las pruebas: memoria de WebGL del renderer (texturas y geometrías vivas). null sin renderer.
  function debugInfo() { return renderer ? { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries } : null; }

  return { supported: supported, ready: ready, load: load, mount: mount, destroy: destroy, refresh: refresh,
    highlightLine: highlightLine, resetView: resetView, fitAll: fitAll, zoomBy: zoomBy, center: center, centerOn: centerOn, state: state, setResetButton: setResetButton, active: active,
    follow: follow, trainState: trainState, debugInfo: debugInfo };
})();
