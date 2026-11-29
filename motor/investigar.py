"""Radar Carrefour · la investigación completa en la PC.

    python motor/investigar.py               todo, con Claude
    python motor/investigar.py --sin-claude  sin IA (reglas)
    python motor/investigar.py --rapido      sólo 4 góndolas, para probar
    python motor/investigar.py --no-preguntar  no ofrece actualizar el historial

Deja el resultado en docs/data/radar.json, que es lo que lee la webapp.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from comun import (V, AH, DESCARTES, HOY, consola_utf8, fecha, info, paso,  # noqa: E402
                   leer_json)
import perfil as P            # noqa: E402
import barrido as B           # noqa: E402
from precios import Historico  # noqa: E402
from curador import Curador    # noqa: E402
import publicar               # noqa: E402

UMBRAL_INTERES = 40      # por debajo, "no lo consumís": no se publica
HISTORIAL_VIEJO = 7      # días: pasado esto se ofrece actualizarlo
ESPERA_FAVORITO = 5 * 60
PASOS = 6


def leer_descartes():
    ids, palabras = set(), []
    try:
        with open(DESCARTES, "r", encoding="utf-8") as f:
            for linea in f:
                t = linea.split("#")[0].strip()
                if not t:
                    continue
                if t.isdigit():
                    ids.add(t)
                else:
                    palabras.append(V.norm(t))
    except OSError:
        pass
    return ids, palabras


def descartado(p, ids, palabras):
    if p["id"] in ids:
        return True
    nombre = " " + V.norm(p["nombre"] + " " + (p.get("marca") or "")) + " "
    return any((" " + w + " ") in nombre for w in palabras)


def actualizar_historial(preguntar):
    agregados, _, total = AH.importar_descargas()
    if total:
        info("Se sumó una descarga que estaba en Descargas: %d pedidos nuevos." % agregados)
    d = leer_json(AH.HISTORIAL, {})
    exportado = fecha(d.get("exportado"))
    edad = (HOY - exportado).days if exportado else 999
    info("Historial: %d pedidos, actualizado hace %d días." % (len(d.get("pedidos") or []), edad))
    if edad < HISTORIAL_VIEJO or not preguntar:
        return
    r = input("      ¿Actualizarlo ahora con el favorito de Brave? (S/N): ").strip().lower()
    if not r.startswith("s"):
        return
    inicio = time.time() - 2
    AH.abrir(AH.INICIO)
    info("En carrefour.com.ar tocá el favorito «📥 Historial Carrefour». Esperando…")
    limite = time.time() + ESPERA_FAVORITO
    while time.time() < limite:
        if AH.descargas_nuevas(inicio):
            time.sleep(1.5)
            a, _, t = AH.importar_descargas(inicio)
            if t:
                info("Listo: %d pedidos nuevos." % a)
                return
        time.sleep(1)
    info("No llegó la descarga; sigo con el historial que hay.")


def main():
    consola_utf8()
    args = set(sys.argv[1:])
    rapido = "--rapido" in args
    t0 = time.time()
    print("=" * 66)
    print(" RADAR CARREFOUR · investigando qué te conviene comprar")
    print("=" * 66)

    paso(1, PASOS, "Tu historial de compras")
    actualizar_historial("--no-preguntar" not in args and sys.stdin.isatty())
    perfil, _ = P.construir()
    info("%d productos distintos en tu historial." % len(perfil))

    paso(2, PASOS, "Estado de hoy de lo que comprás")
    estado = B.estado_habituales(list(perfil))
    # Sólo ofertas reales: "Tarjeta Carrefour 15%" está en casi todo el catálogo,
    # así que como señal no dice nada (la webapp igual deja sumarlas con el selector).
    en_oferta = [p for p in estado.values() if p["enOferta"]]
    info("%d siguen en la tienda · %d están en oferta hoy." % (len(estado), len(en_oferta)))

    # Góndolas a barrer: las subcategorías donde compraste algo, por peso.
    cats_peso = {}
    habituales_por_cat = {}
    for pid, p in estado.items():
        c = p.get("catId")
        if not c:
            continue
        cats_peso[c] = cats_peso.get(c, 0) + P.peso(perfil[pid])
        habituales_por_cat.setdefault(c, []).append({"id": pid, "nombre": perfil[pid]["nombre"],
                                                     "marca": ""})
    cats = sorted(cats_peso, key=lambda c: -cats_peso[c])
    if rapido:
        cats = cats[:4]
    nombres = {str(c["id"]): c["nombre"] for c in V.categorias_planas()}

    paso(3, PASOS, "Barriendo las ofertas de %d góndolas donde comprás" % len(cats))
    ofertas, revisados = B.barrer(cats, nombres)
    info("%d productos revisados · %d en oferta." % (revisados, len(ofertas)))

    paso(4, PASOS, "Registrando precios para el historial")
    hist = Historico()
    hist.registrar(list(estado.values()) + list(ofertas.values()))
    hist.guardar()

    paso(5, PASOS, "Decidiendo qué te interesa")
    ids_desc, palabras_desc = leer_descartes()
    candidatos = [p for pid, p in ofertas.items()
                  if p["enOferta"] and pid not in perfil
                  and not descartado(p, ids_desc, palabras_desc)]
    cur = Curador(perfil, usar_claude="--sin-claude" not in args)
    curado = cur.clasificar(candidatos, cats_peso, habituales_por_cat)
    relevantes = {pid: ofertas[pid] for pid, c in curado.items() if c["i"] >= UMBRAL_INTERES}
    info("%d de %d ofertas pasan el filtro de interés (≥%d)." % (
        len(relevantes), len(candidatos), UMBRAL_INTERES))

    # Para el resumen: lo tuyo en oferta (lo que toca reponer, primero) + lo mejor de lo demás.
    oport = []
    for p in sorted(en_oferta, key=lambda p: (perfil[p["id"]]["reponerEn"] is None,
                                              perfil[p["id"]]["reponerEn"] or 0)):
        h = perfil[p["id"]]
        nota = "lo compra %d veces" % h["veces"]
        if h["reponerEn"] is not None and h["reponerEn"] <= 7:
            nota += ", le toca reponer"
        oport.append(dict(p, nota=nota))
    for pid in sorted(relevantes, key=lambda k: -curado[k]["i"])[:20]:
        if curado[pid]["i"] >= 70:
            oport.append(dict(ofertas[pid], nota=curado[pid].get("m") or ""))
    resumen = cur.resumen(oport)

    paso(6, PASOS, "Armando los datos para el celular")
    stats = {"revisados": revisados, "ofertas": len(ofertas), "gondolas": len(cats),
             "relevantes": len(relevantes), "motor": cur.usado,
             "segundos": round(time.time() - t0)}
    radar = publicar.armar(perfil, estado, relevantes, curado, hist, resumen, stats)
    tam = os.path.getsize(publicar.SALIDA) / 1024
    info("%d habituales + %d ofertas → docs/data/radar.json (%d KB)" % (
        len(radar["habituales"]), len(radar["ofertas"]), tam))
    if cur.usado == "claude":
        info("Claude: %d llamadas, %d fallidas." % (cur.llamadas, cur.fallas))
    print("\n Listo en %d segundos." % (time.time() - t0))
    if resumen:
        print("\n " + resumen)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nCancelado.")
        sys.exit(1)
