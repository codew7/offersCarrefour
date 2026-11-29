"""Histórico de precios: un punto por producto por día que corrió el Radar.

Sirve para saber si una oferta es de verdad: el precio más bajo en meses, uno
normal, o una "oferta" que cuesta lo mismo que siempre porque subieron el
precio de lista antes de rebajarlo.
"""
import datetime
import statistics

from comun import PRECIOS, HOY, leer_json, escribir_json, fecha

GUARDAR_DIAS = 180
MIN_PUNTOS = 3       # con menos, todavía no se puede opinar


class Historico:
    def __init__(self):
        self.d = leer_json(PRECIOS, {})

    def registrar(self, productos):
        hoy = HOY.isoformat()
        for p in productos:
            if not p.get("precio"):
                continue
            serie = self.d.setdefault(p["id"], [])
            punto = [hoy, round(p["precio"], 2), round(p.get("lista") or p["precio"], 2)]
            if serie and serie[-1][0] == hoy:
                serie[-1] = punto
            else:
                serie.append(punto)

    def guardar(self):
        corte = (HOY - datetime.timedelta(days=GUARDAR_DIAS)).isoformat()
        self.d = {k: [x for x in v if x[0] >= corte] for k, v in self.d.items()}
        self.d = {k: v for k, v in self.d.items() if v}
        escribir_json(PRECIOS, self.d, compacto=True)

    def _previos(self, pid, dias):
        corte = (HOY - datetime.timedelta(days=dias)).isoformat()
        return [x for x in self.d.get(pid, []) if corte <= x[0] < HOY.isoformat()]

    def veredicto(self, p):
        """{tipo, texto}: tipo es 'minimo', 'bueno', 'normal', 'falsa' o 'nuevo'."""
        previos = self._previos(p["id"], 90)
        hoy = p.get("precio")
        if not hoy or len(previos) < MIN_PUNTOS:
            return {"tipo": "nuevo", "texto": "Juntando historial de precio"}
        precios = [x[1] for x in previos]
        mediana = statistics.median(precios)
        dias = (HOY - fecha(previos[0][0])).days
        if hoy <= min(precios) * 1.005 and hoy < mediana * 0.98:
            return {"tipo": "minimo", "texto": "El precio más bajo en %d días" % dias}
        if p.get("desc") and hoy >= mediana * 0.97:
            return {"tipo": "falsa",
                    "texto": "Ojo: cuesta lo de siempre (subió la lista antes de rebajar)"}
        dif = round((1 - hoy / mediana) * 100)
        if dif >= 5:
            return {"tipo": "bueno", "texto": "%d%% menos que lo habitual" % dif}
        if dif <= -5:
            return {"tipo": "normal", "texto": "%d%% más caro que lo habitual" % -dif}
        return {"tipo": "normal", "texto": "Precio habitual"}

    def serie(self, pid, dias=90):
        """Puntos [fecha, precio] para el gráfico, sin repetir precios seguidos."""
        corte = (HOY - datetime.timedelta(days=dias)).isoformat()
        salida = []
        for x in self.d.get(pid, []):
            if x[0] < corte:
                continue
            if salida and salida[-1][1] == x[1]:
                continue
            salida.append([x[0], x[1]])
        last = self.d.get(pid, [])
        if last and salida and salida[-1][0] != last[-1][0]:
            salida.append([last[-1][0], last[-1][1]])   # que el gráfico llegue a hoy
        return salida if len(salida) >= 2 else []
