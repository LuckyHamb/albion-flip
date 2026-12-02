# Serveur local « Nos prix » : reçoit les ordres du marché envoyés par TON Albion Data Client
# (option -i ...,http://127.0.0.1:8099) et les donne à l'app Albion Flip (mode « Nos prix »).
# Écoute seulement sur 127.0.0.1 : rien n'est accessible depuis Internet.
import json, os, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8099
DOSSIER = os.path.join(os.environ.get("APPDATA", "."), "AlbionFlip")
FICHIER = os.path.join(DOSSIER, "nos_prix.json")
BRUT = os.path.join(DOSSIER, "dernier_envoi.json")  # dernier envoi reçu, pour vérifier le format
ORIGINES = {"https://luckyhamb.github.io", "http://localhost:8765", "http://127.0.0.1:8765"}
MAX_AGE = 24 * 3600  # on oublie les ordres vus il y a plus de 24 h
APP = os.path.realpath(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # dossier albion-flip : l'app servie en local
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json",
         ".webmanifest": "application/manifest+json", ".png": "image/png", ".ico": "image/x-icon"}

verrou = threading.Lock()
ordres = {}  # id -> {i, q, l, p, n, t, s}  (objet, qualité, lieu, prix, quantité, type, vu à)


def charger():
    global ordres
    try:
        with open(FICHIER, encoding="utf-8") as f:
            ordres = json.load(f)
    except (OSError, ValueError):
        ordres = {}


def sauver():
    os.makedirs(DOSSIER, exist_ok=True)
    with verrou:
        data = json.dumps(ordres)
    tmp = FICHIER + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(data)
    os.replace(tmp, FICHIER)


def recevoir(chemin, corps):
    os.makedirs(DOSSIER, exist_ok=True)
    with open(BRUT, "w", encoding="utf-8") as f:
        json.dump({"chemin": chemin, "corps": corps}, f)
    liste = corps.get("Orders") if isinstance(corps, dict) else None
    if not isinstance(liste, list):
        return 0
    now = time.time()
    n = 0
    with verrou:
        for o in liste:
            try:
                oid = str(o["Id"])
                ordres[oid] = {
                    "i": str(o["ItemTypeId"]), "q": int(o["QualityLevel"]), "l": str(o["LocationId"]),
                    "p": int(o["UnitPriceSilver"]), "n": int(o["Amount"]), "t": str(o["AuctionType"]), "s": now,
                }
                n += 1
            except (KeyError, TypeError, ValueError):
                continue
        for k in [k for k, v in ordres.items() if now - v["s"] > MAX_AGE]:
            del ordres[k]
    return n


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        o = self.headers.get("Origin")
        if o in ORIGINES:
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Allow-Methods", "GET")
            self.send_header("Vary", "Origin")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):  # envoi du client Albion Data (seulement depuis ce PC)
        try:
            taille = int(self.headers.get("Content-Length", 0))
            corps = json.loads(self.rfile.read(min(taille, 20_000_000)) or b"null")
            recevoir(self.path, corps)
            self.send_response(200)
        except ValueError:
            self.send_response(400)
        self.end_headers()

    def fichier(self, chemin):  # sert les fichiers de l'app (même origine = pas de blocage « réseau local »)
        nom = chemin.lstrip("/") or "index.html"
        complet = os.path.realpath(os.path.join(APP, nom))
        ext = os.path.splitext(complet)[1]
        if not complet.startswith(APP + os.sep) or ext not in TYPES or os.sep + "local" + os.sep in complet or not os.path.isfile(complet):
            self.send_response(404)
            self.end_headers()
            return
        with open(complet, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", TYPES[ext])
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        chemin = self.path.split("?")[0]
        if chemin != "/ordres":
            return self.fichier(chemin)
        with verrou:
            data = json.dumps({"maintenant": time.time(), "ordres": list(ordres.values())}).encode()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


def sauvegarde_auto():
    while True:
        time.sleep(30)
        try:
            sauver()
        except OSError:
            pass


if __name__ == "__main__":
    charger()
    threading.Thread(target=sauvegarde_auto, daemon=True).start()
    print(f"Nos prix : en écoute sur http://127.0.0.1:{PORT} (fermer cette fenêtre l'arrête)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
