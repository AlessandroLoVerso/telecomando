"""python -m unittest discover test      (non tocca mouse e tastiera: usa la modalità prova)"""

import asyncio
import base64
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from server import schermo, web, windows

PORTA = 47000 + os.getpid() % 700  # diversa per ogni processo: le prove possono girare insieme


class Finto:
    """Un telefono finto: parla WebSocket quanto basta."""

    async def apri(self, origine=None, host=f"127.0.0.1:{PORTA}"):
        self.r, self.w = await asyncio.open_connection("127.0.0.1", PORTA)
        self.w.write((f"GET /ws HTTP/1.1\r\nHost: {host}\r\nOrigin: {origine or 'http://' + host}\r\n"
                      f"Sec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n\r\n").encode())
        return int((await self.r.readuntil(b"\r\n\r\n")).split()[1])

    def manda(self, m):
        dati = json.dumps(m).encode()
        chiave = os.urandom(4)
        lung = bytes((0x80 | len(dati),)) if len(dati) < 126 else b"\xfe" + len(dati).to_bytes(2, "big")
        self.w.write(b"\x81" + lung + chiave + bytes(b ^ chiave[i % 4] for i, b in enumerate(dati)))

    async def ricevi(self):
        """Un messaggio, oppure (testata, jpeg) se è una foto dello schermo."""
        tipo, n = await self.r.readexactly(2)
        if n >= 126:
            n = int.from_bytes(await self.r.readexactly(2 if n == 126 else 8), "big")
        dati = await self.r.readexactly(n)
        if tipo & 15 == 1:
            return json.loads(dati)
        lungo = int.from_bytes(dati[:2], "big")
        return json.loads(dati[2:2 + lungo]), dati[2 + lungo:]

    async def foto(self):
        while not isinstance(m := await asyncio.wait_for(self.ricevi(), 5), tuple):
            pass
        return m

    async def entra(self, codice, chi=""):
        await self.apri()
        self.manda({"t": "ciao", "codice": codice, "chi": chi})
        return await self.ricevi()

    async def fatto(self):
        """Aspetta che il server abbia eseguito tutto quello che è stato mandato."""
        self.manda({"t": "p", "n": 1})
        while isinstance(m := await self.ricevi(), tuple) or m["t"] != "p":
            pass


async def http(percorso, metodo="GET", host=f"127.0.0.1:{PORTA}", extra=""):
    r, w = await asyncio.open_connection("127.0.0.1", PORTA)
    w.write(f"{metodo} {percorso} HTTP/1.1\r\nHost: {host}\r\n{extra}\r\n".encode())
    return int((await r.read()).split()[1])


def eventi():
    """Quello che sarebbe arrivato a Windows: ('+'/'-', codice) per i tasti, ('m', flag, x, y, dati) per il mouse."""
    esito = []
    for e in windows.REGISTRO:
        if isinstance(e, str):
            esito.append(e)
        elif e.type == 1:
            esito.append(("-" if e.ki.dwFlags & windows.SU else "+",
                          chr(e.ki.wScan) if e.ki.dwFlags & windows.UNICODE else e.ki.wVk))
        else:
            dati = e.mi.mouseData - (1 << 32) if e.mi.mouseData >> 31 else e.mi.mouseData
            esito.append(("m", e.mi.dwFlags, e.mi.dx, e.mi.dy, dati))
    windows.REGISTRO.clear()
    return esito


CTRL, MAIUSC, ALT = 0xA2, 0xA0, 0xA4


class Prove(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        windows.PROVA = True
        windows.REGISTRO.clear()
        self.cartella = tempfile.TemporaryDirectory()
        self.server = web.Server(PORTA, web.Config(Path(self.cartella.name) / "dati" / "config.json"))
        self.codice = self.server.config.codice
        self.lavoro = asyncio.create_task(self.server.servi())
        while "127.0.0.1" not in self.server.ascolti:
            await asyncio.sleep(0.01)

    async def asyncTearDown(self):
        self.server.fine.set()
        await self.lavoro
        self.cartella.cleanup()

    async def test_senza_codice_non_si_comanda(self):
        t = Finto()
        self.assertEqual((await t.entra("SBAGLIAT"))["t"], "no")
        t.manda({"t": "k", "k": "a", "a": "press"})
        await asyncio.sleep(0.1)
        self.assertEqual(eventi(), [])
        self.assertEqual((await Finto().entra(f"{self.codice[:4]}-{self.codice[4:]}".lower()))["t"], "ok")

    async def test_dopo_cinque_errori_si_aspetta(self):
        for _ in range(5):
            self.assertEqual((await Finto().entra("SBAGLIAT"))["perche"], "codice")
        self.assertEqual((await Finto().entra(self.codice))["perche"], "aspetta")

    async def test_un_altro_sito_non_entra(self):
        self.assertEqual(await Finto().apri(origine="http://sito-cattivo.it"), 403)

    async def test_il_codice_si_vede_solo_da_questo_pc(self):
        self.assertEqual(await http("/api/pc"), 200)
        self.assertEqual(await http("/api/pc", host="100.64.0.1:47800"), 404)
        self.assertEqual(await http("/api/pc", host="sito-cattivo.it"), 404)
        self.assertEqual(await http("/api/pc", extra="X-Forwarded-For: 100.1.1.1\r\n"), 404)
        self.assertEqual(await http("/api/pc/codice", "POST"), 403)
        self.assertEqual(self.server.config.codice, self.codice)
        self.assertEqual(await http("/api/pc/codice", "POST", extra="X-Telecomando: 1\r\n"), 200)
        self.assertNotEqual(self.server.config.codice, self.codice)
        self.assertEqual(await http("/../server/web.py"), 404)

    async def test_mouse(self):
        t = Finto()
        await t.entra(self.codice)
        for _ in range(3):
            t.manda({"t": "m", "x": 0.4, "y": -1.5})  # le frazioni si sommano, non si perdono
        t.manda({"t": "s", "y": -120, "m": ["ctrl"]})
        t.manda({"t": "b", "b": "right", "a": "click"})
        await t.fatto()
        self.assertEqual(eventi(), [
            ("m", 1, 0, -1, 0), ("m", 1, 0, -2, 0), ("m", 1, 1, -1, 0),
            ("+", CTRL), ("m", 0x800, 0, 0, -120), ("-", CTRL),
            ("m", 8, 0, 0, 0), ("m", 16, 0, 0, 0)])

    async def test_scorciatoie_e_testo(self):
        t = Finto()
        await t.entra(self.codice)
        t.manda({"t": "k", "k": "t", "a": "press", "m": ["ctrl", "shift"]})
        t.manda({"t": "x", "d": 1, "s": "è\n"})
        await t.fatto()
        self.assertEqual(eventi(), [
            ("+", CTRL), ("+", MAIUSC), ("+", ord("T")), ("-", ord("T")), ("-", MAIUSC), ("-", CTRL),
            ("+", 8), ("-", 8), ("+", "è"), ("-", "è"), ("+", 13), ("-", 13)])

    async def test_ctrl_tenuto_non_viene_rilasciato_da_una_scorciatoia(self):
        t = Finto()
        await t.entra(self.codice)
        t.manda({"t": "k", "k": "ctrl", "a": "down"})
        t.manda({"t": "k", "k": "c", "a": "press", "m": ["ctrl"]})
        t.manda({"t": "k", "k": "ctrl", "a": "up"})
        await t.fatto()
        self.assertEqual(eventi(), [("+", CTRL), ("+", 67), ("-", 67), ("-", CTRL)])

    async def test_se_il_telefono_sparisce_si_rilascia_tutto(self):
        t = Finto()
        await t.entra(self.codice)
        t.manda({"t": "b", "b": "left", "a": "down"})
        t.manda({"t": "k", "k": "w", "a": "down", "m": ["alt"]})
        await t.fatto()
        eventi()
        t.w.close()
        await asyncio.sleep(0.2)
        self.assertEqual(eventi(), [("m", 4, 0, 0, 0), ("-", ord("W")), ("-", ALT)])

    async def test_toccare_lo_schermo_porta_il_puntatore_in_quel_punto(self):
        with mock.patch.object(schermo, "monitor", return_value=[(-1920, 0, 1920, 1080), (0, 0, 2560, 1440)]), \
                mock.patch.object(windows.user32, "GetSystemMetrics", side_effect={76: -1920, 77: 0, 78: 4480, 79: 1440}.get):
            t = Finto()
            await t.entra(self.codice)
            t.manda({"t": "vai", "m": 0, "x": 0, "y": 0})
            t.manda({"t": "vai", "m": 1, "x": 1, "y": 1})
            t.manda({"t": "vai", "m": 7, "x": 0, "y": 0})  # uno schermo che non c'è
            await t.fatto()
        arrivi = [(e[2] * 4480 // 65536 - 1920, e[3] * 1440 // 65536) for e in eventi()]
        self.assertEqual(arrivi, [(-1920, 0), (2559, 1439)])

    async def test_lo_schermo_arriva_solo_se_richiesto_e_si_ferma(self):
        scatti = []

        def finta(quale, regione, larghezza, qualita, vecchia):
            scatti.append((regione, larghezza))
            return b"jpeg", len(scatti)

        with mock.patch.object(schermo, "cattura", finta), \
                mock.patch.object(schermo, "monitor", return_value=[(0, 0, 2560, 1440)]):
            t = Finto()
            await t.entra(self.codice)
            await t.fatto()
            self.assertEqual(scatti, [])
            t.manda({"t": "schermo", "r": [0, 0, 1, 1], "l": 1100})
            testa, jpeg = await t.foto()
            self.assertEqual((testa, jpeg), ({"m": 0, "n": 1, "w": 2560, "h": 1440, "r": [0, 0, 1, 1]}, b"jpeg"))
            await t.foto()
            await asyncio.sleep(0.3)
            self.assertEqual(len(scatti), 2)  # senza conferma dal telefono non ne parte una terza
            t.manda({"t": "schermo", "r": [0.5, 0.5, 0.25, 0.25], "l": 1100})
            t.manda({"t": "visto"})
            self.assertEqual((await t.foto())[0]["r"], [0.5, 0.5, 0.25, 0.25])
            t.manda({"t": "schermo"})
            t.manda({"t": "visto"})
            await t.fatto()
            quanti = len(scatti)
            await asyncio.sleep(0.3)
            self.assertEqual(len(scatti), quanti)

    async def test_senza_codice_non_si_vede_lo_schermo(self):
        with mock.patch.object(schermo, "cattura", side_effect=AssertionError("fotografato")) as cattura:
            t = Finto()
            await t.apri()
            t.manda({"t": "schermo", "r": [0, 0, 1, 1], "l": 1100})
            self.assertEqual((await t.ricevi())["t"], "no")
            await asyncio.sleep(0.2)
            cattura.assert_not_called()

    async def test_messaggi_malfatti_non_fermano_niente(self):
        t = Finto()
        await t.entra(self.codice)
        for m in ({"t": "m", "x": "a", "y": 1}, {"t": "m", "x": float("nan"), "y": 0}, {"t": "b", "b": "boh", "a": "down"},
                  {"t": "k"}, [], 7, {"t": "k", "k": "tastochenonesiste", "a": "press"}):
            t.manda(m)
        await t.fatto()
        self.assertEqual(eventi(), [])

    async def test_spegnimento_si_annulla(self):
        web.CONTO, prima = 1, web.CONTO
        self.addCleanup(setattr, web, "CONTO", prima)
        t = Finto()
        await t.entra(self.codice)
        t.manda({"t": "pc", "a": "spegni"})
        t.manda({"t": "pc", "a": "annulla"})
        await asyncio.sleep(1.3)
        self.assertEqual(eventi(), [])
        t.manda({"t": "pc", "a": "spegni"})
        await asyncio.sleep(1.3)
        self.assertEqual(eventi(), ["spegni"])


if __name__ == "__main__":
    unittest.main()
