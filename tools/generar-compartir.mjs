// Genera las vistas previas por enlace: r/<área>.html, s/<estación>.html, l/<línea>.html, og/<kind>-<id>.png (1200×630) y vercel.json.
// Uso: node tools/generar-compartir.mjs   (después de cambiar SITE_URL, los datos o el dibujo de las tarjetas; luego commitea lo generado)
// Dibuja con drawCard de js/compartir.js en Chromium (Google Fonts bloqueado, así que salen las fuentes de respaldo).
// Es idempotente: una imagen solo se reescribe si cambian sus píxeles; las páginas, solo si cambia su texto.
// Las vistas previas no llevan nada personal: las líneas se dibujan con noPct (sin porcentaje).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { AREAS } = require('../js/data-areas.js');
const { ESTACIONES } = require('../js/data-estaciones.js');
const { LINEAS } = require('../js/data-lineas.js');
const { SITE_URL, shareUrl, lineForArea } = require('../js/core.js');

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const items = [];
Object.keys(AREAS).filter((id) => lineForArea(id, LINEAS) !== null).forEach((id) => items.push({
  kind: 'r', id, title: AREAS[id].name, desc: AREAS[id].short, card: { type: 'result', area: id }
}));
Object.keys(ESTACIONES).forEach((id) => items.push({
  kind: 's', id, title: 'Sello: ' + ESTACIONES[id].name, desc: ESTACIONES[id].plain, card: { type: 'stamp', station: id, level: 'ink' }
}));
LINEAS.forEach((l) => items.push({
  kind: 'l', id: l.id, title: 'L' + l.n + ' · ' + l.title + ' · ' + l.company, desc: l.summary, card: { type: 'line', line: l.id, pct: 0, noPct: true }
}));

function pageHtml(it) {
  const ref = it.kind + '-' + it.id, to = '/?ref=' + ref;
  return `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(it.title)}</title>
<meta name="description" content="${esc(it.desc)}">
<meta property="og:title" content="${esc(it.title)}">
<meta property="og:description" content="${esc(it.desc)}">
<meta property="og:image" content="${esc(SITE_URL + '/og/' + ref + '.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(it.title)}">
<meta property="og:url" content="${esc(shareUrl({ kind: it.kind, id: it.id }))}">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_MX">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(SITE_URL + '/og/' + ref + '.png')}">
<meta http-equiv="refresh" content="0; url=${to}">
<style>body{margin:0;padding:24px 16px;background:#F5F3EC;color:#16201E;font:18px/1.5 system-ui,sans-serif}main{max-width:36rem;margin:0 auto}a{color:#16201E;font-weight:600}</style>
</head>
<body>
<main>
<h1>${esc(it.title)}</h1>
<p>${esc(it.desc)}</p>
<p><a href="${to}">Abrir el Mapa de áreas</a></p>
</main>
</body>
</html>
`;
}

function writeIfChanged(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.writeFileSync(file, text);
  return true;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce' });
const page = await ctx.newPage();
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
await page.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
await page.goto('file://' + path.join(ROOT, 'index.html'));
await page.evaluate(() => document.fonts.ready);

// Dibuja la tarjeta; si ya hay un PNG con los mismos píxeles, devuelve null (no hay que reescribirlo).
async function render(card, existingB64) {
  return page.evaluate(async (a) => {
    const url = drawCard(a.card, 1200, 630).toDataURL('image/png');
    if (a.old) {
      const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
      const px = (img) => { const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, 1200, 630).data; };
      try {
        const A = px(await load('data:image/png;base64,' + a.old)), B = px(await load(url));
        let same = A.length === B.length;
        for (let i = 0; same && i < A.length; i++) if (A[i] !== B[i]) same = false;
        if (same) return null;
      } catch (e) { /* el viejo no se pudo leer: se reescribe */ }
    }
    return url.replace(/^data:image\/png;base64,/, '');
  }, { card, old: existingB64 });
}

for (const k of ['r', 's', 'l', 'og']) fs.mkdirSync(path.join(ROOT, k), { recursive: true });
const keep = { r: new Set(), s: new Set(), l: new Set(), og: new Set() };
let wrote = 0;
for (const it of items) {
  const ref = it.kind + '-' + it.id;
  const png = path.join(ROOT, 'og', ref + '.png');
  const old = fs.existsSync(png) ? fs.readFileSync(png).toString('base64') : null;
  const b64 = await render(it.card, old);
  if (b64) { fs.writeFileSync(png, Buffer.from(b64, 'base64')); wrote++; }
  if (writeIfChanged(path.join(ROOT, it.kind, it.id + '.html'), pageHtml(it))) wrote++;
  keep[it.kind].add(it.id + '.html');
  keep.og.add(ref + '.png');
}
await browser.close();

// r/, s/, l/ y og/ son carpetas solo de archivos generados: todo lo que no sea una vista actual se borra.
for (const k of Object.keys(keep)) {
  for (const f of fs.readdirSync(path.join(ROOT, k))) {
    if (!keep[k].has(f)) { fs.rmSync(path.join(ROOT, k, f), { recursive: true, force: true }); wrote++; }
  }
}
if (writeIfChanged(path.join(ROOT, 'vercel.json'), '{\n  "cleanUrls": true\n}\n')) wrote++;
console.log(items.length + ' vistas previas; archivos escritos o quitados: ' + wrote);
