"""Barrido de Carrefour: el estado de hoy de lo que comprás y todas las ofertas
de las subcategorías donde comprás algo.

Todo pasa por el verificador (`pedir_json`, `con_cache`, `parsear`,
`explorar_ofertas`), así que hereda el pozo de conexiones y los reintentos.
"""
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

from comun import V, info

TANDA_IDS = 50
PARALELO_IDS = 4
PARALELO_CATS = 3     # cada categoría ya pide 10 páginas en paralelo por dentro


def _subcat_id(crudo):
    """El id de la subcategoría (2.º nivel) del producto, o el departamento."""
    rutas = crudo.get("categoriesIds") or []
    mejor = max(rutas, key=lambda r: r.count("/"), default="")
    partes = [x for x in str(mejor).split("/") if x]
    if not partes:
        return None
    return partes[1] if len(partes) > 1 else partes[0]


def _tanda_ids(ids):
    url = (V.BASE + "/api/catalog_system/pub/products/search?"
           + "&".join("fq=productId:" + x for x in ids)
           + "&_from=0&_to=%d" % (TANDA_IDS - 1))
    crudos = V.con_cache("IDS:" + ",".join(sorted(ids)), lambda: V.pedir_json(url))
    salida = {}
    for p in crudos if isinstance(crudos, list) else []:
        d = V.parsear(p)
        d["cat"] = V.nombre_categoria(p)
        d["catId"] = _subcat_id(p)
        salida[d["id"]] = d
    return salida


def estado_habituales(ids):
    """{productId: producto de hoy}. Los que ya no están en la tienda no vuelven."""
    ids = [str(x) for x in ids if str(x).isdigit()]
    tandas = [ids[i:i + TANDA_IDS] for i in range(0, len(ids), TANDA_IDS)]
    salida = {}
    with ThreadPoolExecutor(max_workers=PARALELO_IDS) as pool:
        for fut in as_completed([pool.submit(_tanda_ids, t) for t in tandas]):
            try:
                salida.update(fut.result())
            except Exception as e:
                info("una tanda falló: %s" % e)
    return salida


def _barrer_categoria(cat_id):
    items, desde, revisados = [], 0, 0
    while True:
        r = V.explorar_ofertas(cat_id, desde)
        revisados += r.get("productos") or 0
        for d in r.get("items") or []:
            d["catId"] = str(cat_id)
            items.append(d)
        if r.get("fin"):
            return items, revisados, r.get("error")
        desde += r.get("leidas") or V.EN_PARALELO


def barrer(cats, nombres=None):
    """Todas las ofertas de esas categorías. Devuelve (ofertas por id, revisados)."""
    ofertas, revisados, hechas, t0 = {}, 0, 0, time.time()
    with ThreadPoolExecutor(max_workers=PARALELO_CATS) as pool:
        futuros = {pool.submit(_barrer_categoria, c): c for c in cats}
        for fut in as_completed(futuros):
            c = futuros[fut]
            hechas += 1
            try:
                items, rev, err = fut.result()
            except Exception as e:
                items, rev, err = [], 0, str(e)
            revisados += rev
            for d in items:
                ofertas.setdefault(d["id"], d)
            nombre = (nombres or {}).get(str(c), c)
            info("%3d/%d  %-38s %4d ofertas   (%ds)%s" % (
                hechas, len(cats), str(nombre)[:38], len(items), time.time() - t0,
                ("  ⚠ " + err) if err else ""))
    return ofertas, revisados
