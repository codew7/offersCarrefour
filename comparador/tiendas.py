"""Las dos tiendas del comparador: Carrefour y Supermercados Día.

Las dos corren sobre VTEX, así que el verificador ya sabe hablar con ambas. Para
no mezclar conexiones ni caché, Día usa una SEGUNDA copia del módulo con otra
dirección. verificador.py no se modifica.
"""
import importlib.util
import os
import re
import sys
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

CAMPOS = ("id", "nombre", "marca", "link", "sku", "vendedor", "img", "multiplo",
          "unidadMedida", "stock", "precio", "lista", "desc", "promos",
          "enOferta", "disponible", "ean", "cat")

# "Llevando 2 a $1490 c/u": la usa Día y el verificador no la reconoce.
PROMO_FIJA = re.compile(r"\bllev\w*\s*\d\s*a\s*\$\s*[\d.,]+\s*c/u", re.I)
# Promos atadas a un medio de pago o a una cuenta: no valen para cualquiera.
MEDIO_DE_PAGO = re.compile(r"(tarjeta|banco|\bclub\b|\bmodo\b|cuenta\s*dni|d[eé]bito|"
                           r"cr[eé]dito|mercado\s*pago|billetera|jubilad)", re.I)


def _cargar(nombre, base):
    spec = importlib.util.spec_from_file_location(nombre, os.path.join(RAIZ, "verificador.py"))
    m = importlib.util.module_from_spec(spec)
    sys.modules[nombre] = m
    spec.loader.exec_module(m)
    m.BASE = base
    m.HOST = urllib.parse.urlparse(base).netloc
    return m


class TiendaCaida(Exception):
    pass


class Tienda:
    def __init__(self, clave, nombre, base):
        self.clave, self.nombre = clave, nombre
        self.v = _cargar("verificador_" + clave, base)
        self.perdidos = 0       # códigos que la tienda no pudo contestar

    def producto(self, crudo):
        d = self.v.parsear(crudo)
        d["cat"] = self.v.nombre_categoria(crudo)
        item = next((i for i in crudo.get("items") or []
                     if str(i.get("itemId")) == d["sku"]), {})
        d["ean"] = str(item.get("ean") or "")
        of = self.v._oferta_de(item)[1]
        for t in of.get("Teasers") or of.get("teasers") or []:
            n = self.v.limpiar_promo(self.v.nombre_teaser(t))
            if PROMO_FIJA.search(n) and n not in d["promos"]:
                d["promos"].append(n)
        d["promos"] = [p for p in d["promos"] if not MEDIO_DE_PAGO.search(p)]
        d["enOferta"] = bool(d["promos"]) or d["desc"] > 0
        # Miniatura en vez de la foto original: pesa unas 20 veces menos.
        d["img"] = re.sub(r"/arquivos/ids/(\d+)/", r"/arquivos/ids/\1-200-200/", d["img"])
        d["stock"] = min(d["stock"], 999)
        return {k: d[k] for k in CAMPOS}

    def _tanda(self, campo, valores):
        url = (self.v.BASE + "/api/catalog_system/pub/products/search?"
               + "&".join("fq=%s:%s" % (campo, x) for x in valores) + "&_from=0&_to=49")
        try:
            r = self.v.pedir_json(url)
            return r if isinstance(r, list) else []
        except self.v.urllib.error.HTTPError as e:
            # Un solo código puede hacer fallar la tanda entera (error 500):
            # se parte al medio hasta aislarlo.
            if e.code < 500:
                raise TiendaCaida("%s rechazó la consulta (HTTP %d)" % (self.nombre, e.code))
            if len(valores) == 1:
                self.perdidos += 1
                return []
            m = len(valores) // 2
            return self._tanda(campo, valores[:m]) + self._tanda(campo, valores[m:])
        except Exception as e:
            raise TiendaCaida("No se pudo consultar %s: %s" % (self.nombre, e))

    def por_campo(self, campo, valores, tanda=40, avance=None):
        """Productos buscados por código exacto. campo: productId | alternateIds_Ean.
        Si la tienda no contesta, TiendaCaida: nunca un resultado a medias."""
        valores = sorted({str(x) for x in valores if str(x).isdigit()})
        tandas = [valores[i:i + tanda] for i in range(0, len(valores), tanda)]
        salida, self.perdidos = {}, 0
        with ThreadPoolExecutor(max_workers=4) as pool:
            for n, crudos in enumerate(pool.map(lambda t: self._tanda(campo, t), tandas), 1):
                for p in crudos:
                    d = self.producto(p)
                    salida[d["id"]] = d
                if avance:
                    avance(n, len(tandas))
        if self.perdidos > max(5, len(valores) * 0.1):
            raise TiendaCaida("%s está fallando (%d productos sin respuesta)"
                              % (self.nombre, self.perdidos))
        return list(salida.values())

    def buscar(self, texto):
        try:
            return [self.producto(p) for p in self.v.buscar_inteligente(texto)]
        except Exception as e:
            raise TiendaCaida("No se pudo consultar %s: %s" % (self.nombre, e))


CARREFOUR = Tienda("carrefour", "Carrefour", "https://www.carrefour.com.ar")
DIA = Tienda("dia", "Día", "https://diaonline.supermercadosdia.com.ar")
V = CARREFOUR.v
