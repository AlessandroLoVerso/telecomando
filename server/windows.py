"""Tutto quello che tocca Windows: mouse, tastiera, volume, appunti, alimentazione.

Usa solo ctypes: nessun pacchetto da installare.
"""

import ctypes
import os
import subprocess
import time
from ctypes import wintypes as w

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
ole32 = ctypes.WinDLL("ole32")
powrprof = ctypes.WinDLL("powrprof", use_last_error=True)

ULONG_PTR = ctypes.c_size_t

# Marca gli eventi mandati da qui, così si distinguono da quelli veri.
FIRMA = 0x7E1EC0

# Con PROVA attivo non succede niente davvero: le azioni finiscono in REGISTRO.
PROVA = False
REGISTRO = []


class Bloccato(Exception):
    """Windows rifiuta l'input: PC bloccato oppure richiesta di amministratore a schermo."""


# --------------------------------------------------------------------------
# SendInput
# --------------------------------------------------------------------------

class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", w.LONG), ("dy", w.LONG), ("mouseData", w.DWORD),
                ("dwFlags", w.DWORD), ("time", w.DWORD), ("dwExtraInfo", ULONG_PTR)]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", w.WORD), ("wScan", w.WORD), ("dwFlags", w.DWORD),
                ("time", w.DWORD), ("dwExtraInfo", ULONG_PTR)]


class _UNIONE(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT)]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", w.DWORD), ("u", _UNIONE)]


user32.SendInput.argtypes = (w.UINT, ctypes.POINTER(INPUT), ctypes.c_int)
user32.SendInput.restype = w.UINT
user32.MapVirtualKeyW.argtypes = (w.UINT, w.UINT)
user32.MapVirtualKeyW.restype = w.UINT
user32.GetForegroundWindow.restype = w.HWND
user32.GetWindowThreadProcessId.argtypes = (w.HWND, ctypes.POINTER(w.DWORD))
user32.GetWindowThreadProcessId.restype = w.DWORD
user32.GetKeyboardLayout.argtypes = (w.DWORD,)
user32.GetKeyboardLayout.restype = ctypes.c_void_p
user32.VkKeyScanExW.argtypes = (w.WCHAR, ctypes.c_void_p)
user32.VkKeyScanExW.restype = ctypes.c_short

MOVE, WHEEL, HWHEEL = 0x0001, 0x0800, 0x1000
BOTTONI = {  # nome: (giù, su, mouseData)
    "left": (0x0002, 0x0004, 0),
    "right": (0x0008, 0x0010, 0),
    "middle": (0x0020, 0x0040, 0),
    "back": (0x0080, 0x0100, 1),
    "forward": (0x0080, 0x0100, 2),
}
ESTESO, SU, UNICODE = 0x0001, 0x0002, 0x0004

# nome: (codice virtuale, tasto "esteso")
TASTI = {
    "ctrl": (0xA2, False), "shift": (0xA0, False), "alt": (0xA4, False),
    "altgr": (0xA5, True), "win": (0x5B, True), "menu": (0x5D, True),
    "enter": (0x0D, False), "esc": (0x1B, False), "tab": (0x09, False),
    "space": (0x20, False), "backspace": (0x08, False), "capslock": (0x14, False),
    "left": (0x25, True), "up": (0x26, True), "right": (0x27, True), "down": (0x28, True),
    "insert": (0x2D, True), "delete": (0x2E, True), "home": (0x24, True), "end": (0x23, True),
    "pageup": (0x21, True), "pagedown": (0x22, True),
    "printscreen": (0x2C, True), "scrolllock": (0x91, False), "pause": (0x13, False),
    "numlock": (0x90, True), "numenter": (0x0D, True), "divide": (0x6F, True),
    "multiply": (0x6A, False), "subtract": (0x6D, False), "add": (0x6B, False),
    "decimal": (0x6E, False),
    "plus": (0xBB, False), "minus": (0xBD, False), "comma": (0xBC, False), "period": (0xBE, False),
    "volumemute": (0xAD, True), "volumedown": (0xAE, True), "volumeup": (0xAF, True),
    "next": (0xB0, True), "previous": (0xB1, True), "stop": (0xB2, True), "playpause": (0xB3, True),
}
TASTI |= {f"f{n}": (0x6F + n, False) for n in range(1, 25)}
TASTI |= {f"num{n}": (0x60 + n, False) for n in range(10)}
MODIFICATORI = ("ctrl", "shift", "alt", "altgr", "win")


def _invia(eventi):
    if not eventi:
        return
    if PROVA:
        REGISTRO.extend(eventi)
        return
    vettore = (INPUT * len(eventi))(*eventi)
    if user32.SendInput(len(eventi), vettore, ctypes.sizeof(INPUT)) < len(eventi):
        raise Bloccato()


def _mouse(flag, dx=0, dy=0, dati=0):
    e = INPUT(type=0)
    e.mi = MOUSEINPUT(dx, dy, dati & 0xFFFFFFFF, flag, 0, FIRMA)
    return e


def _tasto(vk, esteso, su):
    e = INPUT(type=1)
    scansione = user32.MapVirtualKeyW(vk, 0)
    e.ki = KEYBDINPUT(vk, scansione, (ESTESO if esteso else 0) | (SU if su else 0), 0, FIRMA)
    return e


def _unicode(unita, su):
    e = INPUT(type=1)
    e.ki = KEYBDINPUT(0, unita, UNICODE | (SU if su else 0), 0, FIRMA)
    return e


def _risolvi(nome):
    """Nome del tasto -> (codice, esteso, modificatori che servono in più)."""
    if nome in TASTI:
        return (*TASTI[nome], ())
    if len(nome) != 1:
        return None
    alto = nome.upper()
    if "A" <= alto <= "Z" or "0" <= alto <= "9":
        return ord(alto), False, ()
    # Gli altri caratteri dipendono dalla lingua della tastiera in uso (ò, è, @...).
    filo = user32.GetWindowThreadProcessId(user32.GetForegroundWindow(), None)
    trovato = user32.VkKeyScanExW(nome, user32.GetKeyboardLayout(filo))
    if trovato == -1:
        return None
    stato = (trovato >> 8) & 0xFF
    if stato & 6 == 6:
        extra = ("altgr",)
    else:
        extra = tuple(m for bit, m in ((1, "shift"), (2, "ctrl"), (4, "alt")) if stato & bit)
    return trovato & 0xFF, False, extra


class Mano:
    """Quello che un telefono sta tenendo premuto, per poterlo rilasciare se sparisce."""

    def __init__(self):
        self.tasti = {}      # nome -> modificatori premuti insieme a lui
        self.bottoni = set()

    # -- mouse --

    def muovi(self, dx, dy):
        _invia([_mouse(MOVE, dx, dy)])

    def vai(self, x, y):
        """Porta il puntatore in un punto preciso, contando in pixel su tutti gli schermi insieme."""
        sx, sy, largo, alto = (user32.GetSystemMetrics(n) for n in (76, 77, 78, 79))
        # Windows vuole posizioni da 0 a 65535; il mezzo pixel evita di finire su quello accanto.
        _invia([_mouse(MOVE | 0x4000 | 0x8000, int((x - sx + 0.5) * 65536 / largo), int((y - sy + 0.5) * 65536 / alto))])

    def scorri(self, dx, dy, mod=()):
        eventi = []
        if dy:
            eventi.append(_mouse(WHEEL, dati=dy))
        if dx:
            eventi.append(_mouse(HWHEEL, dati=dx))
        self._con_modificatori(mod, eventi)

    def bottone(self, nome, azione, mod=()):
        giu, su, dati = BOTTONI[nome]
        if azione == "click":
            self._con_modificatori(mod, [_mouse(giu, dati=dati), _mouse(su, dati=dati)])
        elif azione == "down" and nome not in self.bottoni:
            _invia([_mouse(giu, dati=dati)])
            self.bottoni.add(nome)
        elif azione == "up" and nome in self.bottoni:
            self.bottoni.discard(nome)
            _invia([_mouse(su, dati=dati)])

    # -- tastiera --

    def _gia_premuti(self):
        return set(self.tasti).union(*self.tasti.values()) if self.tasti else set()

    def _con_modificatori(self, mod, eventi):
        nuovi = [m for m in mod if m not in self._gia_premuti()]
        _invia([_tasto(*TASTI[m], False) for m in nuovi] + eventi
               + [_tasto(*TASTI[m], True) for m in reversed(nuovi)])

    def tasto(self, nome, azione, mod=()):
        trovato = _risolvi(nome)
        if not trovato:
            return
        vk, esteso, extra = trovato
        if azione == "press":
            tutti = tuple(dict.fromkeys((*mod, *extra)))
            self._con_modificatori(tutti, [_tasto(vk, esteso, False), _tasto(vk, esteso, True)])
        elif azione == "down":
            if nome in self.tasti:  # ripetizione, come quando si tiene premuto un tasto vero
                _invia([_tasto(vk, esteso, False)])
                return
            gia = self._gia_premuti()
            nuovi = tuple(m for m in dict.fromkeys((*mod, *extra)) if m not in gia and m != nome)
            _invia([_tasto(*TASTI[m], False) for m in nuovi] + [_tasto(vk, esteso, False)])
            self.tasti[nome] = nuovi
        elif azione == "up" and nome in self.tasti:
            nuovi = self.tasti.pop(nome)
            ancora = self._gia_premuti()
            _invia([_tasto(vk, esteso, True)]
                   + [_tasto(*TASTI[m], True) for m in reversed(nuovi) if m not in ancora])

    def scrivi(self, testo, cancella=0):
        """Cancella `cancella` caratteri e scrive `testo`, qualunque sia la lingua della tastiera."""
        eventi = []
        for _ in range(cancella):
            eventi += [_tasto(0x08, False, False), _tasto(0x08, False, True)]
        for carattere in testo.replace("\r\n", "\n"):
            if carattere in "\n\t":
                vk = 0x0D if carattere == "\n" else 0x09
                eventi += [_tasto(vk, False, False), _tasto(vk, False, True)]
                continue
            grezzo = carattere.encode("utf-16-le", "ignore")
            unita = [int.from_bytes(grezzo[i:i + 2], "little") for i in range(0, len(grezzo), 2)]
            eventi += [_unicode(u, False) for u in unita] + [_unicode(u, True) for u in unita]
        for i in range(0, len(eventi), 200):
            _invia(eventi[i:i + 200])

    def lascia_tutto(self):
        """Rilascia ogni cosa. Se Windows rifiuta (PC bloccato) non c'è altro da fare."""
        try:
            for nome in list(self.bottoni):
                self.bottone(nome, "up")
            for nome in list(self.tasti):
                self.tasto(nome, "up")
        except Bloccato:
            pass
        self.bottoni.clear()
        self.tasti.clear()


# --------------------------------------------------------------------------
# Finestre aperte come amministratore: Windows ignora l'input senza dirlo
# --------------------------------------------------------------------------

kernel32.OpenProcess.argtypes = (w.DWORD, w.BOOL, w.DWORD)
kernel32.OpenProcess.restype = w.HANDLE
kernel32.GetCurrentProcess.restype = w.HANDLE
kernel32.CloseHandle.argtypes = (w.HANDLE,)
advapi32.OpenProcessToken.argtypes = (w.HANDLE, w.DWORD, ctypes.POINTER(w.HANDLE))
advapi32.GetTokenInformation.argtypes = (w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD,
                                         ctypes.POINTER(w.DWORD))


def _elevato(processo):
    gettone = w.HANDLE()
    if not advapi32.OpenProcessToken(processo, 0x0008, ctypes.byref(gettone)):
        return ctypes.get_last_error() == 5  # accesso negato: è più in alto di noi
    try:
        valore, letti = w.DWORD(), w.DWORD()
        advapi32.GetTokenInformation(gettone, 20, ctypes.byref(valore), 4, ctypes.byref(letti))
        return bool(valore.value)
    finally:
        kernel32.CloseHandle(gettone)


def finestra_intoccabile():
    """True se la finestra in primo piano è di un amministratore e noi no."""
    if _elevato(kernel32.GetCurrentProcess()):
        return False
    pid = w.DWORD()
    user32.GetWindowThreadProcessId(user32.GetForegroundWindow(), ctypes.byref(pid))
    if not pid.value:
        return False
    processo = kernel32.OpenProcess(0x1000, False, pid.value)
    if not processo:
        return False
    try:
        return _elevato(processo)
    finally:
        kernel32.CloseHandle(processo)


# --------------------------------------------------------------------------
# Volume vero di Windows (Core Audio)
# --------------------------------------------------------------------------

class GUID(ctypes.Structure):
    _fields_ = [("a", w.DWORD), ("b", w.WORD), ("c", w.WORD), ("d", ctypes.c_ubyte * 8)]

    def __init__(self, testo):
        super().__init__()
        ole32.CLSIDFromString(ctypes.c_wchar_p(testo), ctypes.byref(self))


ole32.CoCreateInstance.argtypes = (ctypes.c_void_p, ctypes.c_void_p, w.DWORD, ctypes.c_void_p,
                                   ctypes.c_void_p)
ole32.CoCreateInstance.restype = ctypes.HRESULT


def _chiama(oggetto, indice, tipi, *valori):
    tabella = ctypes.cast(oggetto, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    return ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, *tipi)(tabella[indice])(oggetto, *valori)


def _rilascia(oggetto):
    if oggetto:
        tabella = ctypes.cast(oggetto, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        ctypes.WINFUNCTYPE(w.ULONG, ctypes.c_void_p)(tabella[2])(oggetto)


def volume(nuovo=None, muto=None):
    """Imposta quello che riceve e restituisce (volume 0-1, muto). None se non c'è un'uscita audio."""
    ole32.CoInitializeEx(None, 0)
    lista, uscita, regolatore = ctypes.c_void_p(), ctypes.c_void_p(), ctypes.c_void_p()
    try:
        ole32.CoCreateInstance(ctypes.byref(GUID("{BCDE0395-E52F-467C-8E3D-C4579291692E}")), None, 23,
                               ctypes.byref(GUID("{A95664D2-9614-4F35-A746-DE8DB63617E6}")),
                               ctypes.byref(lista))
        _chiama(lista, 4, (ctypes.c_int, ctypes.c_int, ctypes.c_void_p), 0, 1, ctypes.byref(uscita))
        _chiama(uscita, 3, (ctypes.c_void_p, w.DWORD, ctypes.c_void_p, ctypes.c_void_p),
                ctypes.byref(GUID("{5CDF2C82-841E-4546-9722-0CF74078229A}")), 23, None,
                ctypes.byref(regolatore))
        if nuovo is not None:
            _chiama(regolatore, 7, (ctypes.c_float, ctypes.c_void_p), max(0.0, min(1.0, nuovo)), None)
        if muto is not None:
            _chiama(regolatore, 14, (w.BOOL, ctypes.c_void_p), bool(muto), None)
        livello, zitto = ctypes.c_float(), w.BOOL()
        _chiama(regolatore, 9, (ctypes.c_void_p,), ctypes.byref(livello))
        _chiama(regolatore, 15, (ctypes.c_void_p,), ctypes.byref(zitto))
        return round(livello.value, 3), bool(zitto.value)
    except OSError:
        return None
    finally:
        for oggetto in (regolatore, uscita, lista):
            _rilascia(oggetto)


# --------------------------------------------------------------------------
# Appunti
# --------------------------------------------------------------------------

user32.CreateWindowExW.argtypes = (w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD, ctypes.c_int, ctypes.c_int,
                                   ctypes.c_int, ctypes.c_int, w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID)
user32.CreateWindowExW.restype = w.HWND
user32.DestroyWindow.argtypes = (w.HWND,)
user32.OpenClipboard.argtypes = (w.HWND,)
user32.GetClipboardData.argtypes = (w.UINT,)
user32.GetClipboardData.restype = w.HANDLE
user32.SetClipboardData.argtypes = (w.UINT, w.HANDLE)
user32.SetClipboardData.restype = w.HANDLE
kernel32.GlobalAlloc.argtypes = (w.UINT, ctypes.c_size_t)
kernel32.GlobalAlloc.restype = w.HGLOBAL
kernel32.GlobalLock.argtypes = (w.HGLOBAL,)
kernel32.GlobalLock.restype = w.LPVOID
kernel32.GlobalUnlock.argtypes = (w.HGLOBAL,)
kernel32.GlobalFree.argtypes = (w.HGLOBAL,)
CF_UNICODETEXT = 13


def _apri_appunti(finestra):
    for _ in range(10):
        if user32.OpenClipboard(finestra):
            return True
        time.sleep(0.01)
    return False


def leggi_appunti():
    """Il testo negli appunti, oppure None se dentro non c'è testo."""
    if not _apri_appunti(None):
        return None
    try:
        blocco = user32.GetClipboardData(CF_UNICODETEXT)
        if not blocco:
            return None
        indirizzo = kernel32.GlobalLock(blocco)
        if not indirizzo:
            return None
        try:
            return ctypes.wstring_at(indirizzo)
        finally:
            kernel32.GlobalUnlock(blocco)
    finally:
        user32.CloseClipboard()


def scrivi_appunti(testo):
    # Serve una finestra proprietaria, distrutta subito: se restasse viva, le altre
    # app si fermerebbero ad aspettarla ogni volta che copiano qualcosa.
    finestra = user32.CreateWindowExW(0, "STATIC", None, 0, 0, 0, 0, 0, w.HWND(-3), None, None, None)
    try:
        if not _apri_appunti(finestra):
            return False
        try:
            user32.EmptyClipboard()
            dati = testo.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-16-le", "ignore") + b"\0\0"
            blocco = kernel32.GlobalAlloc(0x0002, len(dati))
            ctypes.memmove(kernel32.GlobalLock(blocco), dati, len(dati))
            kernel32.GlobalUnlock(blocco)
            if not user32.SetClipboardData(CF_UNICODETEXT, blocco):
                kernel32.GlobalFree(blocco)
                return False
            return True
        finally:
            user32.CloseClipboard()
    finally:
        user32.DestroyWindow(finestra)


# --------------------------------------------------------------------------
# Alimentazione
# --------------------------------------------------------------------------

user32.PostMessageW.argtypes = (w.HWND, w.UINT, w.WPARAM, w.LPARAM)


def alimentazione(azione):
    if PROVA:
        REGISTRO.append(azione)
        return
    if azione == "blocca":
        user32.LockWorkStation()
    elif azione == "schermi":
        user32.PostMessageW(w.HWND(0xFFFF), 0x0112, 0xF170, 2)
    elif azione == "sospendi":
        powrprof.SetSuspendState(False, False, False)
    elif azione in ("riavvia", "spegni"):
        # /t 0 non forza la chiusura: se c'è lavoro non salvato, Windows si ferma e chiede.
        subprocess.Popen(["shutdown", "/r" if azione == "riavvia" else "/s", "/t", "0"],
                         creationflags=subprocess.CREATE_NO_WINDOW)


# --------------------------------------------------------------------------
# Avvio con Windows
# --------------------------------------------------------------------------

def _file_avvio():
    return os.path.join(os.environ["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs",
                        "Startup", "Telecomando.bat")


def appdata_finto():
    """True se siamo figli di un'app dello Store: quello che scriviamo in AppData
    finisce in una copia privata, quindi Windows non vedrebbe il file di avvio."""
    prova = os.path.join(os.environ["APPDATA"], f"telecomando-{os.getpid()}.tmp")
    try:
        with open(prova, "wb"):
            pass
        return "\\localcache\\" in os.path.realpath(prova).lower()
    except OSError:
        return True
    finally:
        if os.path.exists(prova):
            os.remove(prova)


def _contenuto_avvio(python, programma):
    return f'@echo off\r\n"{python}" "{programma}" --avvia --zitto\r\n'.encode("mbcs")


def avvio_attivo(python, programma):
    try:
        with open(_file_avvio(), "rb") as f:
            return f.read() == _contenuto_avvio(python, programma)
    except OSError:
        return False


def imposta_avvio(acceso, python, programma):
    if acceso:
        with open(_file_avvio(), "wb") as f:
            f.write(_contenuto_avvio(python, programma))
    elif os.path.exists(_file_avvio()):
        os.remove(_file_avvio())
