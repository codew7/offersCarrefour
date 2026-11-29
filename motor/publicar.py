"""Arma docs/data/radar.json: lo único que sube a GitHub Pages (es PÚBLICO).

Privacidad: no viajan números de pedido, fechas de compra ni montos de pedidos.
De tus hábitos sólo va lo derivado: cada cuántos días lo comprás, hace cuántos
días fue la última vez, cuándo toca reponer y el último precio pagado (redondeado).
"""
import datetime

from comun import SALIDA, escribir_json

# Lo que la webapp necesita de cada producto (lo demás se descarta para pesar menos).
CAMPOS = ("id", "nombre", "marca", "link", "sku", "vendedor", "img", "multiplo",
          "unidadMedida", "stock", "precio", "lista", "desc", "promos", "promosTarjeta",
          "campania", "hasta", "enOferta", "cat", "catId")


def _limpio(p):
    d = {k: p.get(k) for k in CAMPOS}
    if d["stock"] and d["stock"] > 999:
        d["stock"] = 999
    for k in ("promos", "promosTarjeta"):
        if not d[k]:
            d.pop(k)
    for k in ("campania", "hasta", "marca"):
        if not d[k]:
            d.pop(k)
    if d.get("multiplo") == 1:
        d.pop("multiplo")
        d.pop("unidadMedida", None)
    return d


def _compra(h):
    """Lo publicable de tus hábitos sobre un producto."""
    up = h.get("ultimoPrecio")
    return {"veces": h["veces"], "cadaDias": h["cadaDias"], "haceDias": h["haceDias"],
            "reponerEn": h["reponerEn"],
            "ultimoPrecio": round(up) if isinstance(up, (int, float)) else None}


def armar(perfil, estado, ofertas, curado, historico, resumen, stats):
    habituales = []
    for pid, h in perfil.items():
        p = estado.get(pid)
        if not p or not p.get("disponible") or not p.get("precio"):
            continue                       # ya no está o sin stock: no sirve en el súper
        d = _limpio(p)
        d["compra"] = _compra(h)
        d["veredicto"] = historico.veredicto(p)
        habituales.append(d)

    lista = []
    for pid, p in ofertas.items():
        c = curado.get(pid)
        if not c:
            continue
        d = _limpio(p)
        d["interes"] = c["i"]
        d["motivo"] = c.get("m") or ""
        if c.get("s") and c["s"] != pid and c["s"] in perfil:
            d["sustituyeA"] = c["s"]
        d["veredicto"] = historico.veredicto(p)
        lista.append(d)
    lista.sort(key=lambda d: (-d["interes"], -(d.get("desc") or 0)))

    ids = {d["id"] for d in habituales} | {d["id"] for d in lista}
    series = {pid: s for pid in ids for s in [historico.serie(pid)] if s}

    radar = {
        "version": 1,
        "generado": datetime.datetime.now().isoformat(timespec="seconds"),
        "resumen": resumen,
        "stats": stats,
        "habituales": habituales,
        "ofertas": lista,
        "precios": series,
    }
    escribir_json(SALIDA, radar, compacto=True)
    return radar
