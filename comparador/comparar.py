"""Arma los pares Carrefour ↔ Día y deja docs/comparador/data/comparador.json.

    python comparador/comparar.py      (lo mismo que el botón "Actualizar")

Ese archivo es PÚBLICO (GitHub Pages): del historial sólo va cuántas veces
compraste cada cosa. Ni números de pedido, ni fechas, ni montos.
"""
import datetime
import json
import os
import re
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tiendas import CARREFOUR, DIA, RAIZ, V, TiendaCaida  # noqa: E402

AQUI = os.path.dirname(os.path.abspath(__file__))
EQUIVALENCIAS = os.path.join(AQUI, "privado", "equivalencias.json")
SALIDA = os.path.join(RAIZ, "docs", "comparador", "data", "comparador.json")
RADAR = os.path.join(RAIZ, "docs", "data", "radar.json")
CANDADO = threading.RLock()

MIN_VECES_PARECIDO = 2     # a lo que compraste una sola vez no se le busca parecido
MAX_CANDIDATOS = 3
MIN_PARECIDO = 0.5
TAMANO = (0.75, 1.34)      # un parecido no puede ser mucho más chico ni más grande

# Marcas propias y líneas de Carrefour: en Día no existen y ensucian la búsqueda.
MARCA_PROPIA = re.compile(r"\b(carrefour|classic|essential|sensation|soft|bio)\b", re.I)


def leer(ruta, defecto):
    try:
        with open(ruta, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defecto


def escribir(ruta, datos, **k):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    tmp = ruta + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, **k)
    os.replace(tmp, ruta)


# ---- Tamaño según el nombre (mismo criterio que medida() en docs/js/calc.js) ----
_U = r"(kgs?|kilos?|grs?|gramos?|g|mls?|cc|lts?|litros?|l)\b"
_N = r"(\d+(?:[.,]\d+)?)"


def _num(s):
    return float(s.replace(",", "."))


def _escalar(cant, u):
    if re.fullmatch(r"grs?|gramos?|g", u):
        return "peso", cant / 1000
    if re.fullmatch(r"kgs?|kilos?", u):
        return "peso", cant
    if re.fullmatch(r"mls?|cc", u):
        return "vol", cant / 1000
    return "vol", cant


def medida(nombre):
    t = V.unicodedata.normalize("NFD", nombre.lower())
    t = "".join(c for c in t if not V.unicodedata.combining(c))
    m = (re.search(r"(\d{1,2})\s*[x*]\s*" + _N + r"\s*" + _U, t)
         or re.search(r"\bx\s*([2-9]|\d{2})\s+" + _N + r"\s*" + _U, t))
    if m:
        return _escalar(int(m[1]) * _num(m[2]), m[3])
    m = re.search(_N + r"\s*" + _U, t)
    if m:
        return _escalar(_num(m[1]), m[2])
    m = re.search(_N + r"\s*(mts?|metros?)\b", t)
    if m:
        return "metro", _num(m[1])
    m = (re.search(r"(\d{1,3})\s*(unidades?|unid|uni|un|u|rollos?|sobres?|saquitos?|"
                   r"capsulas?|barras?|latas?|potes?)\b", t)
         or re.search(r"\bpack\s*(?:x\s*)?(\d{1,3})\b", t) or re.search(r"\bx\s*(\d{1,3})\b", t))
    if m and int(m[1]) > 1:
        return "uni", int(m[1])
    return None


def relacion(a, b):
    """Tamaño de b sobre el de a, o None si no se pueden comparar."""
    ma, mb = medida(a["nombre"]), medida(b["nombre"])
    if not ma or not mb or ma[0] != mb[0] or not ma[1]:
        return None
    return mb[1] / ma[1]


def por_peso(p):
    return p["multiplo"] != 1


def ean_valido(p):
    # Los que empiezan con 2 son códigos internos de cada tienda, no del producto.
    e = p["ean"]
    return e.isdigit() and len(e) in (8, 12, 13, 14) and not e.startswith("2") and not por_peso(p)


def clave_ean(e):
    return e.lstrip("0")


# ---- Parecidos ----
def buscar_parecidos(c, descartados):
    limpio = re.sub(r"\s+", " ", MARCA_PROPIA.sub(" ", c["nombre"])).strip()
    palabras = [t for t in V.tokens(limpio) if not any(x.isdigit() for x in t)]
    if not palabras:
        return []
    texto = " ".join(palabras)
    buenos = []
    for d in DIA.buscar(texto):
        if not d["disponible"] or por_peso(d) or d["id"] in descartados:
            continue
        r = relacion(c, d)
        if r is None or not (TAMANO[0] <= r <= TAMANO[1]):
            continue
        # La primera palabra dice qué es ("queso", "acelga"): tiene que estar.
        if not V.acierta(palabras[0], V.texto_producto(d)):
            continue
        s = V.puntaje(texto, d)
        if s >= MIN_PARECIDO:
            buenos.append((s, -abs(1 - r), d))
    buenos.sort(key=lambda x: (-x[0], -x[1]))
    return [d for _, _, d in buenos[:MAX_CANDIDATOS]]


# ---- El cálculo completo ----
def investigar(avisar=lambda pct, txt: None):
    avisar(2, "Leyendo tu historial")
    try:
        historial = {h["id"]: h for h in V.leer_historial()["items"]}
    except FileNotFoundError:
        historial = {}
    interes = {o["id"]: o.get("interes") or 0 for o in leer(RADAR, {}).get("ofertas") or []}
    ids = set(historial) | set(interes)
    if not ids:
        raise ValueError("No hay historial ni datos del Radar: todavía no hay nada que comparar.")

    avisar(5, "Precios de hoy en Carrefour")
    cs = CARREFOUR.por_campo("productId", ids, 50,
                             lambda n, t: avisar(5 + 35 * n // t, "Precios de hoy en Carrefour"))

    with CANDADO:
        eq = leer(EQUIVALENCIAS, {})
    avisar(40, "Los mismos productos en Día")
    eans = {c["ean"] for c in cs if ean_valido(c)}
    ds = DIA.por_campo("alternateIds_Ean", eans, 40,
                       lambda n, t: avisar(40 + 35 * n // t, "Los mismos productos en Día"))
    por_ean = {clave_ean(d["ean"]): d for d in ds if ean_valido(d)}
    confirmados = {e["si"] for e in eq.values() if e.get("si")}
    por_id = {d["id"]: d for d in DIA.por_campo("productId", confirmados)} if confirmados else {}

    filas, sin_par, pesables = [], [], 0
    for c in cs:
        h = historial.get(c["id"])
        f = {"k": "c" + c["id"], "c": c, "d": None, "tipo": "solo", "cand": []}
        if h:
            f["veces"] = h["veces"]
        else:
            f["interes"] = interes.get(c["id"], 0)
        e = eq.get(c["id"]) or {}
        d = por_ean.get(clave_ean(c["ean"])) if ean_valido(c) else None
        if d and d["id"] not in (e.get("no") or []):
            r = relacion(c, d)
            if r is None or abs(1 - r) <= 0.05:
                f.update(d=d, tipo="igual")
            elif not e.get("si"):
                f["cand"] = [d]         # mismo código pero distinto tamaño: que lo mires vos
        if not f["d"] and e.get("si") in por_id:
            f.update(d=por_id[e["si"]], tipo="confirmado")
        if h:
            filas.append(f)
            if por_peso(c):
                pesables += 1
            elif not f["d"] and not f["cand"] and h["veces"] >= MIN_VECES_PARECIDO:
                sin_par.append((f, e.get("no") or []))
        elif f["d"]:
            filas.append(f)             # una oferta sólo interesa si está en los dos

    avisar(75, "Buscando parecidos en Día")
    with ThreadPoolExecutor(max_workers=6) as pool:
        hechos = pool.map(lambda x: buscar_parecidos(x[0]["c"], x[1]), sin_par)
        for n, ((f, _), cand) in enumerate(zip(sin_par, hechos), 1):
            f["cand"] = cand
            avisar(75 + 23 * n // len(sin_par), "Buscando parecidos en Día")

    filas.sort(key=lambda f: (-f.get("veces", 0), -f.get("interes", 0), f["c"]["nombre"]))
    datos = {"version": 1, "generado": datetime.datetime.now().isoformat(timespec="seconds"),
             "stats": {"historial": len(historial), "vigentes": sum(1 for f in filas if "veces" in f),
                       "iguales": sum(1 for f in filas if "veces" in f and f["tipo"] == "igual"),
                       "ofertas": sum(1 for f in filas if "veces" not in f),
                       "parecidos": sum(1 for f in filas if f["cand"]),
                       "porPeso": pesables, "sinRespuesta": CARREFOUR.perdidos + DIA.perdidos},
             "filas": filas}
    with CANDADO:
        # Lo que hayas confirmado mientras esto corría también cuenta.
        for cid, e in leer(EQUIVALENCIAS, {}).items():
            if e != eq.get(cid):
                _aplicar(datos, cid, e)
        escribir(SALIDA, datos, separators=(",", ":"))
    avisar(100, "Listo")
    return datos["stats"]


# ---- Confirmar o descartar un parecido ----
def _aplicar(datos, cid, e):
    for f in datos.get("filas") or []:
        if f["c"]["id"] != cid:
            continue
        todos = ([f["d"]] if f["tipo"] == "confirmado" else []) + f["cand"]
        no = e.get("no") or []
        elegido = next((d for d in todos if d["id"] == e.get("si")), None)
        if elegido:
            f.update(d=elegido, tipo="confirmado")
        elif f["tipo"] == "confirmado":
            f.update(d=None, tipo="solo")
        f["cand"] = [d for d in todos if d is not elegido and d["id"] not in no]


def equivalencia(cid, did, valor):
    """valor: 'si' es equivalente · 'no' no sirve · 'quitar' deshace lo confirmado."""
    cid, did = str(cid), str(did)
    if not cid.isdigit() or not did.isdigit() or valor not in ("si", "no", "quitar"):
        raise ValueError("Equivalencia inválida.")
    with CANDADO:
        eq = leer(EQUIVALENCIAS, {})
        e = eq.setdefault(cid, {})
        if valor == "si":
            e["si"] = did
            e["no"] = [x for x in e.get("no") or [] if x != did]
        elif valor == "no":
            e["no"] = sorted(set(e.get("no") or []) | {did})
        if valor != "si" and e.get("si") == did:
            e.pop("si")
        escribir(EQUIVALENCIAS, eq, indent=1)
        datos = leer(SALIDA, {})
        if datos:
            _aplicar(datos, cid, e)
            escribir(SALIDA, datos, separators=(",", ":"))


# ---- Buscar cualquier cosa en las dos tiendas ----
def buscar(texto):
    with ThreadPoolExecutor(max_workers=2) as pool:
        fc, fd = pool.submit(CARREFOUR.buscar, texto), pool.submit(DIA.buscar, texto)
        cs, ds = fc.result(), fd.result()
    cs = [p for p in cs if p["disponible"]]
    ds = [p for p in ds if p["disponible"]]

    # El par puede existir aunque el buscador de la otra tienda no lo haya traído.
    ec, ed = ({clave_ean(p["ean"]): p["ean"] for p in l if ean_valido(p)} for l in (cs, ds))
    with ThreadPoolExecutor(max_workers=2) as pool:
        xd = pool.submit(DIA.por_campo, "alternateIds_Ean", [v for k, v in ec.items() if k not in ed])
        xc = pool.submit(CARREFOUR.por_campo, "alternateIds_Ean", [v for k, v in ed.items() if k not in ec])
        ds += [p for p in xd.result() if p["disponible"]]
        cs += [p for p in xc.result() if p["disponible"]]

    mapa = {clave_ean(d["ean"]): d for d in ds if ean_valido(d)}
    filas, usados = [], set()
    for c in cs:
        d = mapa.get(clave_ean(c["ean"])) if ean_valido(c) else None
        r = relacion(c, d) if d else None
        if d and r is not None and abs(1 - r) > 0.05:
            d = None
        if d:
            usados.add(d["id"])
        filas.append({"k": "c" + c["id"], "c": c, "d": d, "tipo": "igual" if d else "solo", "cand": []})
    filas += [{"k": "d" + d["id"], "c": None, "d": d, "tipo": "solo", "cand": []}
              for d in ds if d["id"] not in usados]
    filas.sort(key=lambda f: f["tipo"] != "igual")
    return filas


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace")
    ultimo = [""]

    def mostrar(pct, txt):
        if txt != ultimo[0]:
            ultimo[0] = txt
            print("%3d%%  %s" % (pct, txt), flush=True)
    try:
        print(investigar(mostrar))
    except (TiendaCaida, ValueError) as e:
        print("No se actualizó nada, quedan los datos anteriores. Motivo:", e)
        sys.exit(1)
