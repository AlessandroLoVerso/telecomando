"""Telecomando: controlla questo PC dal telefono.

    python telecomando.py --avvia     parte in sottofondo e apre la pagina col QR
    python telecomando.py             parte in questa finestra (Ctrl+C per chiudere)
    python telecomando.py --prova     fa finta: non muove e non scrive niente
"""

import argparse
import asyncio
import json
import subprocess
import sys
import time
import urllib.request
import webbrowser

from server import web, windows

PORTA = 47800
DIARIO = web.RADICE / "dati" / "diario.txt"


def gia_acceso(porta):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{porta}/api/pc", timeout=1) as r:
            return "codice" in json.load(r)
    except (OSError, ValueError):
        return False


def avvia(porta, zitto):
    if not gia_acceso(porta):
        DIARIO.parent.mkdir(exist_ok=True)
        with open(DIARIO, "w", encoding="utf-8") as diario:
            subprocess.Popen([str(web.PYTHON), str(web.PROGRAMMA), "--porta", str(porta)], cwd=web.RADICE,
                             stdin=subprocess.DEVNULL, stdout=diario, stderr=diario,
                             creationflags=subprocess.CREATE_NO_WINDOW)
        for _ in range(40):
            if gia_acceso(porta):
                break
            time.sleep(0.25)
        else:
            print("Il telecomando non è partito:\n")
            print(DIARIO.read_text("utf-8", "replace") or f"la porta {porta} è occupata da un altro programma?")
            return 1
    if not zitto:
        webbrowser.open(f"http://127.0.0.1:{porta}/pc")
    print(f"Telecomando acceso. Il QR è su http://127.0.0.1:{porta}/pc")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Controlla questo PC dal telefono.")
    parser.add_argument("--avvia", action="store_true", help="parte in sottofondo e apre la pagina col QR")
    parser.add_argument("--zitto", action="store_true", help="con --avvia, non apre la pagina")
    parser.add_argument("--prova", action="store_true", help="fa finta, senza toccare il PC")
    parser.add_argument("--porta", type=int, default=PORTA)
    opzioni = parser.parse_args()
    if opzioni.avvia:
        return avvia(opzioni.porta, opzioni.zitto)

    windows.PROVA = opzioni.prova

    async def servi():
        await web.Server(opzioni.porta).servi()

    print(f"Telecomando acceso. Il QR è su http://127.0.0.1:{opzioni.porta}/pc", flush=True)
    try:
        asyncio.run(servi())
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
