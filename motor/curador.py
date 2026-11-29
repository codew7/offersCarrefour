"""El curador: Claude (con tu suscripción, vía `claude -p`) decide qué ofertas
te interesan mirando lo que comprás, detecta equivalentes de otra marca o
tamaño y escribe el resumen de la semana.

- Cada producto se clasifica UNA vez y queda en caché (cache-claude.json) por
  CADUCA_DIAS: la segunda corrida sólo manda lo nuevo.
- Si `claude` no está o falla, hay un respaldo sin IA (`heuristica()`), así
  el Radar funciona igual, aunque menos fino.
"""
import json
import re
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed

from comun import V, CACHE_CLAUDE, HOY, leer_json, escribir_json, fecha, info
from perfil import peso

MODELO = "sonnet"
TANDA = 150
PARALELO = 3
PERFIL_MAX = 180
CADUCA_DIAS = 21
ESPERA = 300   # segundos por llamada

SISTEMA = (
    "Sos un asistente de compras de supermercado en Argentina. Conocés las marcas y "
    "productos de Carrefour. Respondés SÓLO lo que se te pide, sin texto extra.")

PEDIDO = """Esto es lo que compra esta persona (historial real, N = veces que lo compró):
{perfil}

Abajo hay productos en oferta hoy. Para CADA uno decidí cuánto le puede interesar:
- 90-100: es algo que compra o un equivalente casi idéntico.
- 60-89: mismo tipo de producto que compra (otra marca, sabor o tamaño razonable).
- 30-59: relacionado con sus hábitos, podría probarlo.
- 0-29: no lo consume (tipo de producto que nunca compra, para bebés/mascotas si no compra eso, etc.).
Si es un SUSTITUTO de algo que compra (mismo uso, otra marca o tamaño), indicá el número H del perfil.

Ofertas (número | producto | marca | categoría | precio | promo):
{ofertas}

Respondé SÓLO un JSON: una lista con una fila por oferta, en este formato:
[[numero, interes, "motivo de 3 a 8 palabras", H_o_null], ...]"""

RESUMEN = """Lista de oportunidades de esta semana para un comprador de Carrefour (ya filtradas por sus hábitos):
{lineas}

Escribí un resumen en español rioplatense de 2 o 3 frases cortas (máximo 300 caracteres en total),
directo y útil: qué conviene comprar ya y qué stockear. Sin saludos, sin markdown, sin listas."""


def _claude():
    return shutil.which("claude")


def _llamar(prompt, ejecutable):
    cmd = [ejecutable, "-p", "--output-format", "json", "--model", MODELO,
           "--tools", "", "--strict-mcp-config", "--disable-slash-commands",
           "--no-session-persistence", "--setting-sources", "",
           "--system-prompt", SISTEMA]
    r = subprocess.run(cmd, input=prompt, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=ESPERA,
                       cwd=tempfile.gettempdir())
    try:
        d = json.loads(r.stdout)
    except ValueError:
        raise RuntimeError((r.stderr or r.stdout or "sin respuesta").strip()[:300])
    if d.get("is_error"):
        raise RuntimeError(str(d.get("result"))[:300])
    return str(d.get("result") or "")


FILA = re.compile(r'\[\s*(\d+)\s*,\s*(\d+)\s*,\s*"((?:[^"\\]|\\.)*)"\s*(?:,\s*"?[Hh]?(\d+|null)"?\s*)?\]')


def _lista_json(texto):
    """Las filas [n, interes, "motivo", H]. Se leen una por una con una regex
    para que un error de formato en UNA fila no tire la tanda entera."""
    filas = [[int(m.group(1)), int(m.group(2)), m.group(3),
              None if m.group(4) in (None, "null") else int(m.group(4))]
             for m in FILA.finditer(texto)]
    if not filas:
        raise ValueError("no vino ninguna fila")
    return filas


def _promo(p):
    ps = (p.get("promos") or []) + (p.get("promosTarjeta") or [])
    if p.get("desc"):
        ps = ["%d%% off" % p["desc"]] + ps
    return ", ".join(ps)[:60]


class Curador:
    def __init__(self, perfil, usar_claude=True):
        self.perfil = perfil
        self.cache = leer_json(CACHE_CLAUDE, {})
        corte = HOY.toordinal() - CADUCA_DIAS
        self.cache = {k: v for k, v in self.cache.items()
                      if fecha(v.get("f")) and fecha(v["f"]).toordinal() >= corte}
        self.exe = _claude() if usar_claude else None
        self.orden = sorted(perfil.values(), key=lambda p: -peso(p))[:PERFIL_MAX]
        self.indice = {i + 1: p["id"] for i, p in enumerate(self.orden)}
        self.usado = "claude" if self.exe else "reglas"
        self.llamadas = 0
        self.fallas = 0

    # -- respaldo sin IA ------------------------------------------------
    def heuristica(self, p, cats_peso, habituales_por_cat):
        cat_w = cats_peso.get(p.get("catId"), 0)
        mejor, sim = None, 0.0
        for h in habituales_por_cat.get(p.get("catId"), []):
            s = V.puntaje(h["nombre"], p)
            if s > sim:
                mejor, sim = h, s
        interes = min(85, round(10 + 60 * sim + min(15, cat_w)))
        motivo = ("Parecido a lo que comprás" if sim >= 0.45
                  else "De una góndola que comprás")
        return {"i": interes, "m": motivo,
                "s": mejor["id"] if (mejor and sim >= 0.45) else None}

    # -- con Claude -------------------------------------------------------
    def _texto_perfil(self):
        return "\n".join("H%d | %s | N=%d" % (i + 1, p["nombre"], p["veces"])
                         for i, p in enumerate(self.orden))

    def _tanda(self, items, texto_perfil):
        lineas = "\n".join("%d | %s | %s | %s | $%s | %s" % (
            n + 1, p["nombre"], p.get("marca") or "", p.get("cat") or "",
            round(p["precio"]), _promo(p)) for n, p in enumerate(items))
        prompt = PEDIDO.format(perfil=texto_perfil, ofertas=lineas)
        try:
            filas = _lista_json(_llamar(prompt, self.exe))
        except Exception:
            filas = _lista_json(_llamar(prompt, self.exe))   # un reintento
        salida = {}
        for f in filas:
            try:
                n, interes = int(f[0]), int(f[1])
                motivo = str(f[2])[:60] if len(f) > 2 else ""
                h = f[3] if len(f) > 3 else None
                h = int(str(h).lstrip("Hh")) if h not in (None, "", "null") else None
            except (TypeError, ValueError, IndexError):
                continue
            if 1 <= n <= len(items):
                salida[items[n - 1]["id"]] = {
                    "i": max(0, min(100, interes)), "m": motivo,
                    "s": self.indice.get(h), "f": HOY.isoformat()}
        return salida

    def clasificar(self, candidatos, cats_peso, habituales_por_cat):
        """{id: {i: interés 0-100, m: motivo, s: productId al que sustituye}}"""
        nuevos = [p for p in candidatos if p["id"] not in self.cache]
        info("%d ofertas a clasificar · %d ya estaban en caché · motor: %s" % (
            len(nuevos), len(candidatos) - len(nuevos), self.usado))
        if self.exe and nuevos:
            texto_perfil = self._texto_perfil()
            tandas = [nuevos[i:i + TANDA] for i in range(0, len(nuevos), TANDA)]
            hechas = 0
            with ThreadPoolExecutor(max_workers=PARALELO) as pool:
                futuros = [pool.submit(self._tanda, t, texto_perfil) for t in tandas]
                for fut in as_completed(futuros):
                    hechas += 1
                    self.llamadas += 1
                    try:
                        self.cache.update(fut.result())
                        info("Claude: tanda %d/%d lista" % (hechas, len(tandas)))
                    except Exception as e:
                        self.fallas += 1
                        info("Claude: tanda %d/%d falló (%s) → uso reglas" % (
                            hechas, len(tandas), str(e)[:120]))
            escribir_json(CACHE_CLAUDE, self.cache, compacto=True)
        salida = {}
        for p in candidatos:
            c = self.cache.get(p["id"])
            salida[p["id"]] = c or self.heuristica(p, cats_peso, habituales_por_cat)
        return salida

    def resumen(self, oportunidades):
        if not self.exe or not oportunidades:
            return ""
        lineas = "\n".join("- %s: $%s (%s)%s" % (
            p["nombre"], round(p["precio"]), _promo(p) or "precio normal",
            (" · " + p["nota"]) if p.get("nota") else "") for p in oportunidades[:40])
        try:
            self.llamadas += 1
            return re.sub(r"\s+", " ", _llamar(RESUMEN.format(lineas=lineas), self.exe)).strip()
        except Exception as e:
            info("Claude: el resumen falló (%s)" % str(e)[:120])
            return ""
