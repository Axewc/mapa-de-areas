#!/usr/bin/env bash
# Recorta Source Serif 4 (OFL) para el informe PDF y la deja en vendor/fonts/ como TTF (pdfmake no lee WOFF2).
# Origen: el paquete de npm @fontsource/source-serif-4 (versión fijada abajo), que trae las instancias estáticas
# de Adobe partidas por alfabeto. Se usa el subconjunto «latin» de los pesos 400 y 600, normal y cursiva; la
# negrita del informe es el Semibold (600), para no mezclar demasiados pesos.
# Requiere npm y python3. Si fonttools o brotli faltan, los instala en un entorno virtual temporal (así funciona
# también con un Python «administrado externamente», PEP 668). Correr desde cualquier carpeta:
#   tools/recortar-fuentes.sh
set -euo pipefail

VERSION=5.3.1
PAQUETE="@fontsource/source-serif-4@$VERSION"
UNICODES='U+0000-00FF,U+2010-2027,U+2030-203A,U+20AC,U+2190-2193,U+2212'
# Caracteres que el informe sí usa y que cada fuente debe tener (además del ASCII imprimible).
NECESARIOS='áéíóúÁÉÍÓÚüÜñÑ¿¡«»·–—‘’“”…•€'

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
DESTINO="$RAIZ/vendor/fonts"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PY=python3
if ! "$PY" -c 'import fontTools, brotli' 2>/dev/null; then
  python3 -m venv "$TMP/venv"
  "$TMP/venv/bin/pip" install --quiet fonttools==4.69.1 brotli
  PY="$TMP/venv/bin/python"
fi

(cd "$TMP" && npm pack "$PAQUETE" --silent >/dev/null && tar xzf fontsource-source-serif-4-$VERSION.tgz)
FILES="$TMP/package/files"
mkdir -p "$DESTINO"

recorta() { # origen (sin extensión) -> destino. El paquete trae WOFF2: se guarda sin compresión (flavor None), como TTF.
  "$PY" -I - "$FILES/source-serif-4-$1.woff2" "$DESTINO/$2" "$UNICODES" <<'PY'
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
src, out, rangos = sys.argv[1:4]
op = subset.Options()
op.layout_features = ['*']
op.name_IDs = ['*']
f = TTFont(src, recalcTimestamp=False)  # conserva la fecha de la fuente: el resultado es idéntico en cada corrida
s = subset.Subsetter(op)
s.populate(unicodes=subset.parse_unicodes(rangos))
s.subset(f)
f.flavor = None
f.save(out)
PY
}
recorta latin-400-normal SourceSerif4-Regular.ttf
recorta latin-400-italic SourceSerif4-It.ttf
recorta latin-600-normal SourceSerif4-Semibold.ttf
recorta latin-600-italic SourceSerif4-SemiboldIt.ttf

# Licencia: el texto OFL del paquete, con el aviso de copyright de la propia fuente (el paquete trae uno genérico).
"$PY" -I - "$TMP/package/LICENSE" "$DESTINO/SourceSerif4-Regular.ttf" "$DESTINO/OFL.txt" <<'PY'
import sys
from fontTools.ttLib import TTFont
lic, ttf, out = sys.argv[1:4]
texto = open(lic, encoding='utf-8').read()
cuerpo = texto[texto.index('This Font Software is licensed'):]
aviso = TTFont(ttf)['name'].getDebugName(0)
open(out, 'w', encoding='utf-8').write(aviso + '\n\n' + cuerpo)
PY

# Cobertura: cada TTF debe tener el ASCII imprimible y los caracteres de NECESARIOS.
"$PY" -I - "$NECESARIOS" "$DESTINO"/SourceSerif4-*.ttf <<'PY'
import sys
from fontTools.ttLib import TTFont
pedidos = set(range(0x20, 0x7F)) | {ord(c) for c in sys.argv[1]}
mal = 0
for f in sys.argv[2:]:
    falta = sorted(u for u in pedidos if u not in TTFont(f).getBestCmap())
    if falta:
        mal = 1
        print(f, 'sin', ' '.join('U+%04X' % u for u in falta))
sys.exit(mal)
PY

ls -l "$DESTINO"
