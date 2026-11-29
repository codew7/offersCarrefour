"""Perfil de consumo: qué comprás, cada cuánto y cuándo te toca reponer.

Sale de historial-carrefour.json (vía `leer_historial()` del verificador, que ya
descarta los pedidos cancelados y agrupa por productId).
"""
import statistics

from comun import V, HOY, fecha

MIN_COMPRAS_REPOSICION = 3   # con menos no hay ritmo que medir


def ritmo(compras):
    """Días típicos entre compras (mediana) a partir de las fechas distintas."""
    dias = sorted({c for c in (fecha(x[0]) for x in compras) if c})
    if len(dias) < MIN_COMPRAS_REPOSICION:
        return None
    saltos = [(b - a).days for a, b in zip(dias, dias[1:]) if (b - a).days > 0]
    if len(saltos) < MIN_COMPRAS_REPOSICION - 1:
        return None
    return max(1, round(statistics.median(saltos)))


def construir():
    """Devuelve {productId: {...}} con lo necesario para decidir y publicar."""
    h = V.leer_historial()
    perfil = {}
    for it in h["items"]:
        ultima = fecha(it.get("ultima"))
        cada = ritmo(it.get("compras") or [])
        hace = (HOY - ultima).days if ultima else None
        reponer = (cada - hace) if (cada and hace is not None) else None
        # Si pasó más del doble del ritmo, lo dejaste de comprar (o lo comprás
        # en otro lado): no se avisa.
        if reponer is not None and hace > cada * 2:
            reponer = None
        recientes = sum(1 for c in it.get("compras") or []
                        if fecha(c[0]) and (HOY - fecha(c[0])).days <= 180)
        perfil[it["id"]] = {
            "id": it["id"],
            "nombre": it.get("nombre") or "",
            "img": it.get("img") or "",
            "veces": it.get("veces") or 0,
            "recientes": recientes,           # compras en los últimos 6 meses
            "unidades": it.get("unidades") or 0,
            "cadaDias": cada,
            "haceDias": hace,
            "reponerEn": reponer,             # negativo = ya debería haberlo repuesto
            "ultimoPrecio": it.get("ultimoPrecio"),
        }
    return perfil, h


def peso(p):
    """Cuánto pesa un producto en tus hábitos (para ordenar y para Claude)."""
    return p["veces"] + 2 * p["recientes"]
