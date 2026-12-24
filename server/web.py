"""Il server: dà la pagina al telefono e riceve i comandi via WebSocket. Solo libreria standard."""

import asyncio
import base64
import hashlib
import hmac
import json
import math
import re
import secrets
import socket
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from ipaddress import ip_address, ip_network
from pathlib import Path
from urllib.parse import urlsplit

from . import qr, schermo, windows

RADICE = Path(__file__).resolve().parent.parent
WEB = RADICE / "web"
CONFIG = RADICE / "dati" / "config.json"
PROGRAMMA = RADICE / "telecomando.py"
# python.exe e non pythonw.exe: su questo PC il firewall blocca pythonw sulle reti private.
PYTHON = Path(sys.executable).with_name("python.exe")

RETE_TAILSCALE = ip_network("100.64.0.0/10")
ALFABETO = "23456789ABCDEFGHJKMNPQRSTVWXYZ"  # senza 0/O, 1/I/L, U/V ambigui
MASSIMO = 512 * 1024
SILENZIO = 8        # secondi senza notizie dal telefono prima di lasciare tutto
QUALITA = 62        # delle foto dello schermo, da 1 a 100
CONTO = 10          # secondi per ripensarci prima di spegnere o riavviare

FILE = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/stile.css": ("stile.css", "text/css; charset=utf-8"),
    "/temi.css": ("temi.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/prima.js": ("prima.js", "text/javascript; charset=utf-8"),
    "/temi.js": ("temi.js", "text/javascript; charset=utf-8"),
    "/pavimento.js": ("pavimento.js", "text/javascript; charset=utf-8"),
    "/schermo.js": ("schermo.js", "text/javascript; charset=utf-8"),
    "/icona.png": ("icona.png", "image/png"),
}
FILE_PC = {
    "/pc": ("pc.html", "text/html; charset=utf-8"),
    "/pc.js": ("pc.js", "text/javascript; charset=utf-8"),
    "/pc.css": ("pc.css", "text/css; charset=utf-8"),
}


def nuovo_codice():
    return "".join(secrets.choice(ALFABETO) for _ in range(8))


def _numero(valore, limite):
    if isinstance(valore, bool) or not isinstance(valore, (int, float)) or not math.isfinite(valore):
        raise ValueError("numero non valido")
    return max(-limite, min(limite, valore))


def _modificatori(m):
    return tuple(x for x in m.get("m") or () if x in windows.MODIFICATORI)


class Config:
    def __init__(self, percorso=CONFIG):
        self.percorso = percorso
        try:
            dati = json.loads(percorso.read_text("utf-8"))
        except (OSError, ValueError):
            dati = {}
        self.codice = dati.get("codice") or nuovo_codice()
        self.lan = bool(dati.get("lan"))
        self.salva()

    def salva(self):
        self.percorso.parent.mkdir(exist_ok=True)
        self.percorso.write_text(json.dumps({"codice": self.codice, "lan": self.lan}, indent=2), "utf-8")


class Tentativi:
    """Dopo 5 codici sbagliati in un minuto quell'indirizzo aspetta; dopo 40 in tutto aspettano tutti."""

    def __init__(self):
        self.errori = []

    def _recenti(self):
        limite = time.monotonic() - 60
        self.errori = [e for e in self.errori if e[0] > limite]
        return self.errori

    def fermo(self, ip):
        recenti = self._recenti()
        return len(recenti) >= 40 or sum(e[1] == ip for e in recenti) >= 5

    def sbagliato(self, ip):
        self.errori.append((time.monotonic(), ip))


class Telefono:
    def __init__(self, writer, ip):
        self.writer, self.ip = writer, ip
        self.mano = windows.Mano()
        self.nome, self.chi = "Telefono", ""
        self.resto = [0.0, 0.0, 0.0, 0.0]  # frazioni di pixel non ancora mandate
        self.ultimo_controllo = 0.0
        self.vista = None    # (parte dello schermo, larghezza) che il telefono sta guardando
        self.compiti = []

    def manda(self, **messaggio):
        if self.writer.is_closing():
            return
        dati = json.dumps(messaggio, ensure_ascii=False).encode()
        self.writer.write(_trama(1, dati))

    def manda_foto(self, jpeg, **testa):
        if not self.writer.is_closing():
            testa = json.dumps(testa).encode()
            self.writer.write(_trama(2, len(testa).to_bytes(2, "big") + testa + jpeg))

    def smetti(self):
        self.vista = None
        for compito in self.compiti:
            compito.cancel()
        self.compiti = []

    def intero(self, posto, valore):
        self.resto[posto] += valore
        intero = math.trunc(self.resto[posto])
        self.resto[posto] -= intero
        return intero


def _trama(tipo, dati):
    n = len(dati)
    if n < 126:
        testa = bytes((0x80 | tipo, n))
    elif n < 65536:
        testa = bytes((0x80 | tipo, 126)) + n.to_bytes(2, "big")
    else:
        testa = bytes((0x80 | tipo, 127)) + n.to_bytes(8, "big")
    return testa + dati


async def _leggi_messaggio(reader, writer):
    """Il prossimo messaggio di testo, oppure None se il telefono ha chiuso."""
    pezzi = b""
    while True:
        b0, b1 = await reader.readexactly(2)
        n = b1 & 0x7F
        if n == 126:
            n = int.from_bytes(await reader.readexactly(2), "big")
        elif n == 127:
            n = int.from_bytes(await reader.readexactly(8), "big")
        if not b1 & 0x80 or n + len(pezzi) > MASSIMO:
            return None
        chiave = await reader.readexactly(4)
        dati = await reader.readexactly(n)
        if n:
            maschera = (chiave * (n // 4 + 1))[:n]
            dati = (int.from_bytes(dati, "big") ^ int.from_bytes(maschera, "big")).to_bytes(n, "big")
        tipo = b0 & 0x0F
        if tipo == 8:
            return None
        if tipo == 9:
            writer.write(_trama(10, dati))
        elif tipo in (0, 1, 2):
            pezzi += dati
            if b0 & 0x80:
                return pezzi


class Server:
    def __init__(self, porta, config=None):
        self.porta = porta
        self.config = config or Config()
        self.tentativi = Tentativi()
        self.telefoni = set()
        self.ascolti = {}      # indirizzo -> server asyncio
        self.conto = None      # spegnimento o riavvio in arrivo
        self.fine = asyncio.Event()
        self.fotografo = ThreadPoolExecutor(1)  # a parte, così il mouse non aspetta le foto
        self.avvio_possibile = not windows.appdata_finto()

    # -- indirizzi ---------------------------------------------------------

    def indirizzi(self):
        """(indirizzo Tailscale, indirizzo di casa), None se non ci sono."""
        try:
            tutti = {x[4][0] for x in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
        except OSError:
            tutti = set()
        tailscale = next((i for i in tutti if ip_address(i) in RETE_TAILSCALE), None)
        casa = None
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            try:
                s.connect(("192.0.2.1", 9))  # non manda niente: chiede solo da dove uscirebbe
                casa = s.getsockname()[0]
            except OSError:
                pass
        return tailscale, casa if casa != tailscale else None

    async def aggiorna_ascolti(self):
        tailscale, casa = self.indirizzi()
        voluti = {"127.0.0.1", tailscale, casa if self.config.lan else None} - {None}
        for ip in set(self.ascolti) - voluti:
            self.ascolti.pop(ip).close()
        for ip in voluti - set(self.ascolti):
            try:
                self.ascolti[ip] = await asyncio.start_server(self.accogli, ip, self.porta, limit=MASSIMO)
            except OSError:
                if ip == "127.0.0.1":
                    raise

    async def servi(self):
        await self.aggiorna_ascolti()

        async def sorveglia():  # Tailscale può accendersi dopo di noi
            while True:
                await asyncio.sleep(10)
                await self.aggiorna_ascolti()

        guardia = asyncio.create_task(sorveglia())
        await self.fine.wait()
        guardia.cancel()
        for t in list(self.telefoni):
            t.mano.lascia_tutto()
            t.writer.close()
        for ascolto in self.ascolti.values():
            ascolto.close()
        await asyncio.sleep(0.2)

    # -- HTTP --------------------------------------------------------------

    async def accogli(self, reader, writer):
        try:
            async with asyncio.timeout(10):
                testa = await reader.readuntil(b"\r\n\r\n")
            righe = testa.decode("latin-1").split("\r\n")
            metodo, percorso, _ = righe[0].split(" ")
            intestazioni = {}
            for riga in righe[1:]:
                nome, _, valore = riga.partition(":")
                intestazioni[nome.strip().lower()] = valore.strip()
            host = intestazioni.get("host", "")
            if not re.fullmatch(r"[A-Za-z0-9.-]+(:\d+)?", host):
                self.rispondi(writer, 400, b"")
                return
            percorso = percorso.split("?")[0]
            if percorso == "/ws":
                await self.websocket(reader, writer, intestazioni, host)
            else:
                self.pagina(writer, metodo, percorso, intestazioni, host)
        except (OSError, ValueError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            pass  # connessione caduta o richiesta malfatta
        finally:
            try:
                await writer.drain()
                writer.close()
            except OSError:
                pass

    def rispondi(self, writer, stato, corpo, tipo="text/plain; charset=utf-8", host=""):
        parole = {200: "OK", 400: "Bad Request", 403: "Forbidden", 404: "Not Found"}
        writer.write((
            f"HTTP/1.1 {stato} {parole[stato]}\r\nContent-Type: {tipo}\r\nContent-Length: {len(corpo)}\r\n"
            "Cache-Control: no-cache\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n"
            "Referrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\n"
            "Content-Security-Policy: default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; "
            f"base-uri 'none'; connect-src 'self' ws://{host} wss://{host}\r\n\r\n").encode() + corpo)

    def dal_pc(self, writer, intestazioni, host):
        """La pagina con il codice si vede solo da questo PC, non dalla rete né da un proxy."""
        return (writer.get_extra_info("peername")[0] == "127.0.0.1"
                and host.split(":")[0] in ("127.0.0.1", "localhost")
                and "x-forwarded-for" not in intestazioni)

    def pagina(self, writer, metodo, percorso, intestazioni, host):
        mio = self.dal_pc(writer, intestazioni, host)
        trovato = FILE.get(percorso) or (FILE_PC.get(percorso) if mio else None)
        if metodo == "GET" and trovato:
            self.rispondi(writer, 200, (WEB / trovato[0]).read_bytes(), trovato[1], host)
        elif metodo == "GET" and percorso == "/api/pc" and mio:
            self.rispondi(writer, 200, json.dumps(self.stato()).encode(), "application/json", host)
        elif metodo == "POST" and percorso.startswith("/api/pc/") and mio:
            # Un sito aperto nel browser del PC non può aggiungere questa intestazione.
            if intestazioni.get("x-telecomando") != "1":
                self.rispondi(writer, 403, b"")
            else:
                self.rispondi(writer, 200, json.dumps(self.comando_pc(percorso[8:])).encode(),
                              "application/json", host)
        else:
            self.rispondi(writer, 404, b"Non trovato")

    # -- pagina sul PC -----------------------------------------------------

    def stato(self):
        tailscale, casa = self.indirizzi()
        ip = tailscale if tailscale in self.ascolti else casa if casa in self.ascolti else None
        indirizzo = f"http://{ip}:{self.porta}/" if ip else None
        return {
            "pc": socket.gethostname(),
            "codice": self.config.codice,
            "indirizzo": indirizzo,
            "tailscale": bool(tailscale),
            "lan": self.config.lan,
            "qr": qr.svg(f"{indirizzo}#{self.config.codice}") if indirizzo else None,
            "telefoni": [t.nome for t in self.telefoni],
            "guarda": any(t.vista for t in self.telefoni),
            "avvio": windows.avvio_attivo(PYTHON, PROGRAMMA),
            "avvio_possibile": self.avvio_possibile,
            "prova": windows.PROVA,
        }

    def comando_pc(self, comando):
        if comando == "codice":
            self.config.codice = nuovo_codice()
            self.config.salva()
            for t in list(self.telefoni):
                t.manda(t="no", perche="codice")
                t.writer.close()
        elif comando in ("lan/1", "lan/0"):
            self.config.lan = comando.endswith("1")
            self.config.salva()
            asyncio.get_running_loop().create_task(self.aggiorna_ascolti())
        elif comando in ("avvio/1", "avvio/0") and self.avvio_possibile:
            windows.imposta_avvio(comando.endswith("1"), PYTHON, PROGRAMMA)
        elif comando == "spegni":
            asyncio.get_running_loop().call_later(0.3, self.fine.set)
        return {"ok": True}

    # -- telefono ----------------------------------------------------------

    async def websocket(self, reader, writer, intestazioni, host):
        chiave = intestazioni.get("sec-websocket-key")
        # Un sito qualsiasi aperto sul telefono non deve poter usare questo canale.
        if not chiave or urlsplit(intestazioni.get("origin", "")).netloc != host:
            self.rispondi(writer, 403, b"")
            return
        accetta = base64.b64encode(hashlib.sha1(
            (chiave + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        writer.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Accept: {accetta}\r\n\r\n").encode())

        t = Telefono(writer, writer.get_extra_info("peername")[0])
        try:
            async with asyncio.timeout(10):
                primo = await _leggi_messaggio(reader, writer)
            if primo is None or not self.riconosci(t, json.loads(primo)):
                return
            self.telefoni.add(t)
            while True:
                async with asyncio.timeout(SILENZIO):
                    grezzo = await _leggi_messaggio(reader, writer)
                if grezzo is None:
                    return
                self.esegui(t, json.loads(grezzo))
        except (TimeoutError, asyncio.IncompleteReadError, OSError):
            pass
        finally:
            self.telefoni.discard(t)
            t.smetti()
            t.mano.lascia_tutto()

    def riconosci(self, t, m):
        codice = str(m.get("codice", "")).upper().replace("-", "").replace(" ", "")
        if m.get("t") != "ciao" or self.tentativi.fermo(t.ip):
            t.manda(t="no", perche="aspetta")
            return False
        if not hmac.compare_digest(codice.encode(), self.config.codice.encode()):
            self.tentativi.sbagliato(t.ip)
            t.manda(t="no", perche="codice")
            return False
        t.nome, t.chi = str(m.get("nome", "Telefono"))[:40], str(m.get("chi", ""))[:40]
        for vecchio in list(self.telefoni):  # lo stesso telefono che si ricollega
            if t.chi and vecchio.chi == t.chi:
                vecchio.mano.lascia_tutto()
                vecchio.writer.close()
        versione = max(f.stat().st_mtime_ns for f in WEB.iterdir()) // 1_000_000
        t.manda(t="ok", pc=socket.gethostname(), prova=windows.PROVA, versione=versione)
        return True

    def esegui(self, t, m):
        try:
            self._esegui(t, m)
        except windows.Bloccato:
            t.manda(t="avviso", quale="bloccato")
        except (ValueError, LookupError, TypeError, AttributeError):
            pass  # messaggio malfatto: si ignora

    def _esegui(self, t, m):
        tipo, mano = m["t"], t.mano
        if tipo == "p":
            t.manda(t="p", n=m.get("n"))
        elif tipo == "m":
            x, y = t.intero(0, _numero(m["x"], 4000)), t.intero(1, _numero(m["y"], 4000))
            if x or y:
                mano.muovi(x, y)
        elif tipo == "vai":
            x, y, largo, alto = schermo.monitor()[int(m["m"])]
            mano.vai(x + max(0, _numero(m["x"], 1)) * (largo - 1), y + max(0, _numero(m["y"], 1)) * (alto - 1))
        elif tipo == "schermo":
            self.guarda(t, m)
        elif tipo == "visto":
            t.credito.release()
        elif tipo == "s":
            x, y = t.intero(2, _numero(m.get("x", 0), 2400)), t.intero(3, _numero(m.get("y", 0), 2400))
            if x or y:
                mano.scorri(x, y, _modificatori(m))
        elif tipo == "b":
            mano.bottone(m["b"], m["a"], _modificatori(m))
            self.controlla_finestra(t)
        elif tipo == "k":
            mano.tasto(str(m["k"]), m["a"], _modificatori(m))
            self.controlla_finestra(t)
        elif tipo == "x":
            mano.scrivi(str(m.get("s", "")), int(_numero(m.get("d", 0), 2000)))
            self.controlla_finestra(t)
        elif tipo == "vol":
            nuovo = m.get("v")
            esito = windows.volume(None if nuovo is None else _numero(nuovo, 1), m.get("muto"))
            t.manda(t="vol", v=esito and esito[0], muto=esito and esito[1])
        elif tipo == "appunti":
            if "s" in m:
                t.manda(t="appunti", messi=windows.scrivi_appunti(str(m["s"])))
            else:
                t.manda(t="appunti", s=windows.leggi_appunti())
        elif tipo == "pc":
            self.alimenta(m["a"])

    def controlla_finestra(self, t):
        ora = time.monotonic()
        if ora - t.ultimo_controllo > 1.5:
            t.ultimo_controllo = ora
            if windows.finestra_intoccabile():
                t.manda(t="avviso", quale="amministratore")

    # -- schermo in diretta ------------------------------------------------

    def guarda(self, t, m):
        if not m.get("r"):
            t.smetti()
            return
        x, y, largo, alto = (max(0.0, _numero(v, 1)) for v in m["r"])
        t.vista = ((x, y, largo, alto), int(max(160, _numero(m["l"], 2000))))
        if not t.compiti:
            t.credito = asyncio.BoundedSemaphore(2)  # foto in viaggio: oltre, si aspetta che il telefono le mostri
            t.compiti = [asyncio.create_task(self.trasmetti(t)), asyncio.create_task(self.insegui(t))]

    async def trasmetti(self, t):
        """Manda una foto ogni volta che lo schermo cambia. Se è fermo guarda meno spesso, per non pesare sul PC."""
        ciclo = asyncio.get_running_loop()
        ultima, pausa = (None, None, None), 0.04
        while True:
            await t.credito.acquire()
            while True:
                vista, schermi = t.vista, schermo.monitor()
                n = schermo.quale_monitor(schermo.puntatore(), schermi)
                vecchia = ultima[2] if ultima[:2] == (n, vista) else None
                foto = await ciclo.run_in_executor(self.fotografo, schermo.cattura, schermi[n], *vista, QUALITA, vecchia)
                if foto and foto[0]:
                    break
                if not foto:
                    t.manda(t="avviso", quale="schermo")
                pausa = min(pausa * 1.25, 0.25) if foto else 3
                await asyncio.sleep(pausa)
            ultima, pausa = (n, vista, foto[1]), 0.04
            t.manda_foto(foto[0], m=n, n=len(schermi), w=schermi[n][2], h=schermi[n][3], r=vista[0])

    async def insegui(self, t):
        """Il puntatore viaggia a parte: si muove fluido anche quando le foto sono lente."""
        prima = None
        while True:
            punto = schermo.puntatore()
            if punto and punto != prima:
                prima, schermi = punto, schermo.monitor()
                n = schermo.quale_monitor(punto, schermi)
                x, y, largo, alto = schermi[n]
                t.manda(t="punta", m=n, n=len(schermi), w=largo, h=alto,
                        x=round((punto[0] - x) / largo, 4), y=round((punto[1] - y) / alto, 4))
            await asyncio.sleep(0.03)

    # -- alimentazione -----------------------------------------------------

    def alimenta(self, azione):
        if azione == "annulla":
            if self.conto:
                self.conto.cancel()
                self.conto = None
                self.a_tutti(t="conto", a=None)
        elif azione in ("spegni", "riavvia"):
            if not self.conto:
                self.conto = asyncio.create_task(self.conta(azione))
        elif azione in ("blocca", "schermi", "sospendi"):
            asyncio.get_running_loop().call_later(0.2, windows.alimentazione, azione)

    async def conta(self, azione):
        for secondi in range(CONTO, 0, -1):
            self.a_tutti(t="conto", a=azione, s=secondi)
            await asyncio.sleep(1)
        self.conto = None
        self.a_tutti(t="conto", a=None, fatto=azione)
        windows.alimentazione(azione)

    def a_tutti(self, **messaggio):
        for t in self.telefoni:
            t.manda(**messaggio)
