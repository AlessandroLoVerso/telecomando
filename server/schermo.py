"""Fotografa lo schermo e ne fa un JPEG, usando solo quello che c'è già in Windows (GDI e GDI+)."""

import ctypes
import zlib
from ctypes import wintypes as w

from .windows import GUID, _chiama, _rilascia, kernel32, ole32, user32

gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
gdiplus = ctypes.WinDLL("gdiplus")

# Senza questo, con lo zoom di Windows al 125% o 150% le misure sarebbero sbagliate.
user32.SetProcessDpiAwarenessContext.argtypes = (ctypes.c_void_p,)
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))


class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", w.DWORD), ("rcMonitor", w.RECT), ("rcWork", w.RECT), ("dwFlags", w.DWORD)]


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [("biSize", w.DWORD), ("biWidth", w.LONG), ("biHeight", w.LONG), ("biPlanes", w.WORD),
                ("biBitCount", w.WORD), ("biCompression", w.DWORD), ("biSizeImage", w.DWORD),
                ("biXPelsPerMeter", w.LONG), ("biYPelsPerMeter", w.LONG), ("biClrUsed", w.DWORD),
                ("biClrImportant", w.DWORD)]


class _AVVIO(ctypes.Structure):
    _fields_ = [("versione", w.UINT), ("diario", ctypes.c_void_p), ("a", w.BOOL), ("b", w.BOOL)]


class _QUALITA(ctypes.Structure):
    _fields_ = [("quanti", w.UINT), ("guid", GUID), ("numero", w.ULONG), ("tipo", w.ULONG),
                ("valore", ctypes.c_void_p)]


_PROC = ctypes.WINFUNCTYPE(w.BOOL, w.HMONITOR, w.HDC, ctypes.POINTER(w.RECT), w.LPARAM)
user32.EnumDisplayMonitors.argtypes = (w.HDC, ctypes.c_void_p, _PROC, w.LPARAM)
user32.GetMonitorInfoW.argtypes = (w.HMONITOR, ctypes.POINTER(MONITORINFO))
user32.GetCursorPos.argtypes = (ctypes.POINTER(w.POINT),)
user32.GetDC.argtypes, user32.GetDC.restype = (w.HWND,), w.HDC
user32.ReleaseDC.argtypes = (w.HWND, w.HDC)
gdi32.CreateCompatibleDC.argtypes, gdi32.CreateCompatibleDC.restype = (w.HDC,), w.HDC
gdi32.CreateDIBSection.argtypes = (w.HDC, ctypes.c_void_p, w.UINT, ctypes.POINTER(ctypes.c_void_p), w.HANDLE, w.DWORD)
gdi32.CreateDIBSection.restype = w.HBITMAP
gdi32.SelectObject.argtypes, gdi32.SelectObject.restype = (w.HDC, w.HGDIOBJ), w.HGDIOBJ
gdi32.DeleteObject.argtypes = (w.HGDIOBJ,)
gdi32.DeleteDC.argtypes = (w.HDC,)
gdi32.SetStretchBltMode.argtypes = (w.HDC, ctypes.c_int)
gdi32.SetBrushOrgEx.argtypes = (w.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_void_p)
gdi32.StretchBlt.argtypes = (w.HDC, *[ctypes.c_int] * 4, w.HDC, *[ctypes.c_int] * 4, w.DWORD)
gdiplus.GdipCreateBitmapFromScan0.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                              ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))
gdiplus.GdipSaveImageToStream.argtypes = (ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(GUID),
                                          ctypes.POINTER(_QUALITA))
gdiplus.GdipDisposeImage.argtypes = (ctypes.c_void_p,)
ole32.CreateStreamOnHGlobal.argtypes = (w.HGLOBAL, w.BOOL, ctypes.POINTER(ctypes.c_void_p))
ole32.CreateStreamOnHGlobal.restype = ctypes.HRESULT
ole32.GetHGlobalFromStream.argtypes = (ctypes.c_void_p, ctypes.POINTER(w.HGLOBAL))
ole32.GetHGlobalFromStream.restype = ctypes.HRESULT

_gettone = ctypes.c_size_t()
gdiplus.GdiplusStartup(ctypes.byref(_gettone), ctypes.byref(_AVVIO(1, None, False, False)), None)
_JPEG = GUID("{557CF401-1A04-11D3-9A73-0000F81EF32E}")
_LIVELLO = GUID("{1D5BE4B5-FA4A-452D-9CDD-5DB35105E7EB}")


def monitor():
    """Gli schermi collegati, come (x, y, larghezza, altezza) in pixel veri, da sinistra a destra."""
    trovati = []

    @_PROC
    def uno(maniglia, _dc, _rett, _dato):
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW(maniglia, ctypes.byref(info))
        r = info.rcMonitor
        trovati.append((r.left, r.top, r.right - r.left, r.bottom - r.top))
        return True

    user32.EnumDisplayMonitors(None, None, uno, 0)
    return sorted(trovati) or [(0, 0, 1920, 1080)]  # mentre gli schermi si spengono Windows può non dirne nessuno


def puntatore():
    """Dove sta il puntatore, oppure None se Windows non lo dice (PC bloccato)."""
    p = w.POINT()
    return (p.x, p.y) if user32.GetCursorPos(ctypes.byref(p)) else None


def quale_monitor(punto, schermi):
    """Il numero dello schermo che contiene il punto."""
    for i, (x, y, largo, alto) in enumerate(schermi):
        if punto and x <= punto[0] < x + largo and y <= punto[1] < y + alto:
            return i
    return 0


def _jpeg(largo, alto, punti, qualita):
    immagine, flusso = ctypes.c_void_p(), ctypes.c_void_p()
    livello = w.ULONG(qualita)
    opzioni = _QUALITA(1, _LIVELLO, 1, 4, ctypes.cast(ctypes.byref(livello), ctypes.c_void_p))
    try:
        gdiplus.GdipCreateBitmapFromScan0(largo, alto, largo * 4, 0x22009, punti, ctypes.byref(immagine))
        ole32.CreateStreamOnHGlobal(None, True, ctypes.byref(flusso))
        if gdiplus.GdipSaveImageToStream(immagine, flusso, ctypes.byref(_JPEG), ctypes.byref(opzioni)):
            return None
        # La posizione alla fine del flusso è la lunghezza vera: il blocco di memoria è più grande.
        lungo = ctypes.c_ulonglong()
        _chiama(flusso, 5, (ctypes.c_longlong, w.DWORD, ctypes.c_void_p), 0, 2, ctypes.byref(lungo))
        blocco = w.HGLOBAL()
        ole32.GetHGlobalFromStream(flusso, ctypes.byref(blocco))
        try:
            return ctypes.string_at(kernel32.GlobalLock(blocco), lungo.value)
        finally:
            kernel32.GlobalUnlock(blocco)
    finally:
        if immagine:
            gdiplus.GdipDisposeImage(immagine)
        _rilascia(flusso)


def cattura(schermo, regione, larghezza, qualita=62, vecchia=None):
    """Fotografa una parte dello schermo e la riduce a `larghezza` pixel.

    `regione` è (x, y, larghezza, altezza) da 0 a 1. Restituisce (jpeg, impronta); il jpeg è None se
    l'impronta è uguale a `vecchia`. Restituisce None se Windows non fa vedere lo schermo.
    """
    sx, sy, sl, sa = schermo
    x, y = sx + round(regione[0] * sl), sy + round(regione[1] * sa)
    largo_vero = max(8, min(round(regione[2] * sl), sx + sl - x))
    alto_vero = max(8, min(round(regione[3] * sa), sy + sa - y))
    largo = max(8, min(larghezza, largo_vero))
    alto = max(8, round(alto_vero * largo / largo_vero))

    origine = user32.GetDC(None)
    foglio = gdi32.CreateCompatibleDC(origine)
    punti = ctypes.c_void_p()
    testa = BITMAPINFOHEADER(ctypes.sizeof(BITMAPINFOHEADER), largo, -alto, 1, 32)
    immagine = gdi32.CreateDIBSection(foglio, ctypes.byref(testa), 0, ctypes.byref(punti), None, 0)
    if not immagine:
        gdi32.DeleteDC(foglio)
        user32.ReleaseDC(None, origine)
        return None
    precedente = gdi32.SelectObject(foglio, immagine)
    try:
        gdi32.SetStretchBltMode(foglio, 4)  # media i pixel: il testo rimpicciolito resta leggibile
        gdi32.SetBrushOrgEx(foglio, 0, 0, None)
        if not gdi32.StretchBlt(foglio, 0, 0, largo, alto, origine, x, y, largo_vero, alto_vero, 0x00CC0020):
            return None
        gdi32.GdiFlush()
        impronta = zlib.crc32((ctypes.c_char * (largo * alto * 4)).from_address(punti.value))
        if impronta == vecchia:
            return None, impronta
        jpeg = _jpeg(largo, alto, punti, qualita)
        return (jpeg, impronta) if jpeg else None
    finally:
        gdi32.SelectObject(foglio, precedente)
        gdi32.DeleteObject(immagine)
        gdi32.DeleteDC(foglio)
        user32.ReleaseDC(None, origine)
