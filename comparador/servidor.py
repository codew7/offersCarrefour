"""Comparador Carrefour ↔ Día en la PC. Doble clic en comparar-dia.bat.

Sirve la misma página que ve el celular (docs/comparador/) y le suma lo que
necesita consultar las tiendas: actualizar, buscar, confirmar parecidos y publicar.
"""
import json
import os
import subprocess
import sys
import threading
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import comparar                     # noqa: E402
from tiendas import RAIZ            # noqa: E402

PUERTO = 8775
DOCS = os.path.realpath(os.path.join(RAIZ, "docs"))
TIPOS = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
         ".webmanifest": "application/manifest+json", ".png": "image/png"}

ESTADO = {"corriendo": False, "pct": 0, "texto": "", "error": None}
INICIO = threading.Lock()


def _avisar(pct, texto):
    ESTADO.update(pct=pct, texto=texto)


def _trabajar():
    try:
        comparar.investigar(_avisar)
    except Exception as e:
        ESTADO["error"] = str(e)
    finally:
        ESTADO["corriendo"] = False


def actualizar():
    with INICIO:
        if not ESTADO["corriendo"]:
            ESTADO.update(corriendo=True, pct=0, texto="Empezando", error=None)
            threading.Thread(target=_trabajar, daemon=True).start()


def _git(*args):
    r = subprocess.run(["git", *args], cwd=RAIZ, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=90)
    return r.returncode, (r.stdout + r.stderr).strip()


def publicar():
    """Sube sólo los datos, igual que investigar.bat."""
    if ESTADO["corriendo"]:
        raise ValueError("Esperá a que termine de actualizar.")
    if _git("ls-files", "--error-unmatch", "docs/comparador/index.html")[0]:
        raise ValueError("La página del comparador todavía no está en GitHub. "
                         "Hay que subirla una primera vez antes de publicar datos.")
    datos = "docs/comparador/data/comparador.json"
    _git("add", datos)
    if _git("diff", "--cached", "--quiet", "--", datos)[0]:
        cod, txt = _git("commit", "-q", "-m", "Comparador: datos nuevos", "--", datos)
        if cod:
            raise ValueError("No se pudo guardar: " + txt)
    cod, txt = _git("push", "-q")
    if cod:
        raise ValueError("No se pudo subir a GitHub: " + txt)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _responder(self, codigo, cuerpo, tipo="application/json; charset=utf-8"):
        if not isinstance(cuerpo, bytes):
            cuerpo = json.dumps(cuerpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(cuerpo)

    def _es_local(self):
        """Sólo la propia página: otra web abierta no puede disparar acciones acá."""
        propio = "127.0.0.1:%d" % self.server.server_port
        origen = self.headers.get("Origin")
        return self.headers.get("Host") == propio and origen in (None, "http://" + propio)

    def do_GET(self):
        if not self._es_local():
            return self._responder(403, {"error": "No permitido"})
        ruta = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        if ruta == "/api/estado":
            return self._responder(200, dict(ESTADO, app="comparador"))
        if ruta in ("/", "/comparador"):
            self.send_response(302)
            self.send_header("Location", "/comparador/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if ruta.endswith("/"):
            ruta += "index.html"
        arch = os.path.realpath(os.path.join(DOCS, ruta.lstrip("/")))
        tipo = TIPOS.get(os.path.splitext(arch)[1])
        if not arch.startswith(DOCS + os.sep) or not tipo or not os.path.isfile(arch):
            return self._responder(404, {"error": "No existe"})
        with open(arch, "rb") as f:
            self._responder(200, f.read(), tipo)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        crudo = self.rfile.read(n)
        if not self._es_local():
            return self._responder(403, {"error": "No permitido"})
        try:
            d = json.loads(crudo or b"{}")
            if self.path == "/api/actualizar":
                actualizar()
                return self._responder(200, {"ok": True})
            if self.path == "/api/buscar":
                q = str(d.get("q") or "").strip()
                return self._responder(200, {"ok": True, "filas": comparar.buscar(q) if q else []})
            if self.path == "/api/equivalencia":
                comparar.equivalencia(d.get("c"), d.get("d"), d.get("v"))
                return self._responder(200, {"ok": True})
            if self.path == "/api/publicar":
                publicar()
                return self._responder(200, {"ok": True})
        except Exception as e:
            return self._responder(200, {"ok": False, "error": str(e)})
        self._responder(404, {"error": "No existe"})


class Servidor(ThreadingHTTPServer):
    allow_reuse_address = False     # en Windows, si no, dos copias comparten el puerto
    daemon_threads = True


def main():
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace")
    srv = None
    for p in range(PUERTO, PUERTO + 20):
        try:
            srv = Servidor(("127.0.0.1", p), Handler)
            break
        except OSError:
            continue
    if not srv:
        print("No encontré un puerto libre.")
        return 1
    url = "http://127.0.0.1:%d/comparador/" % srv.server_port
    print("=" * 64)
    print(" Comparador Carrefour / Día")
    print("=" * 64)
    print(" Abriendo:", url)
    print(" Dejá esta ventana abierta mientras lo usás. Para terminar, cerrala.")
    if "--sin-navegador" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
