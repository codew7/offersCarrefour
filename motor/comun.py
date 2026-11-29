"""Lo compartido por todo el motor del Radar: rutas, consola y el acceso al
código que ya existía (verificador.py y actualizar_historial.py).

No se duplica nada de la conexión con Carrefour: se importa el verificador tal
cual, con su pozo de conexiones, reintentos y caché (ver CLAUDE.md, "Velocidad").
"""
import datetime
import json
import os
import sys

MOTOR = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(MOTOR)
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

import verificador as V            # noqa: E402  (pedir_json, parsear, explorar_ofertas…)
import actualizar_historial as AH  # noqa: E402  (importar_descargas, abrir…)

# Lo privado no sube nunca (está en .gitignore).
PRIVADO = os.path.join(MOTOR, "privado")
CACHE_CLAUDE = os.path.join(PRIVADO, "cache-claude.json")
PRECIOS = os.path.join(PRIVADO, "precios.json")
DESCARTES = os.path.join(PRIVADO, "descartes.txt")
REGISTRO = os.path.join(PRIVADO, "ultima-corrida.log")

# Lo público: lo que lee la webapp en GitHub Pages.
DOCS = os.path.join(RAIZ, "docs")
SALIDA = os.path.join(DOCS, "data", "radar.json")

HOY = datetime.date.today()


def consola_utf8():
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def leer_json(ruta, defecto):
    try:
        with open(ruta, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defecto


def escribir_json(ruta, datos, compacto=False):
    """Atómico: se escribe a .tmp y recién ahí se reemplaza (como el verificador)."""
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    tmp = ruta + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        if compacto:
            json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(datos, f, ensure_ascii=False, indent=1)
    os.replace(tmp, ruta)


def fecha(s):
    try:
        return datetime.date.fromisoformat(str(s)[:10])
    except ValueError:
        return None


def paso(n, total, texto):
    print("\n[%d/%d] %s" % (n, total, texto), flush=True)


def info(texto):
    print("      " + texto, flush=True)
