"""Un generatore di QR code minimo: testo breve (fino a 106 byte), correzione L."""

# versione: (byte di dati, byte di correzione), sempre in un blocco solo
VERSIONI = {1: (19, 7), 2: (34, 10), 3: (55, 15), 4: (80, 20), 5: (108, 26)}

_ESP, _LOG = [0] * 512, [0] * 256
_x = 1
for _i in range(255):
    _ESP[_i], _LOG[_x] = _x, _i
    _x = (_x << 1) ^ (0x11D if _x & 0x80 else 0)
for _i in range(255, 512):
    _ESP[_i] = _ESP[_i - 255]


def _per(a, b):
    return _ESP[_LOG[a] + _LOG[b]] if a and b else 0


def _correzione(dati, quanti):
    generatore = [1]
    for i in range(quanti):
        nuovo = [0] * (len(generatore) + 1)
        for j, c in enumerate(generatore):
            nuovo[j] ^= c
            nuovo[j + 1] ^= _per(c, _ESP[i])
        generatore = nuovo
    resto = list(dati) + [0] * quanti
    for i in range(len(dati)):
        guida = resto[i]
        for j, c in enumerate(generatore):
            resto[i + j] ^= _per(c, guida)
    return resto[len(dati):]


MASCHERE = (
    lambda r, c: (r + c) % 2 == 0,
    lambda r, c: r % 2 == 0,
    lambda r, c: c % 3 == 0,
    lambda r, c: (r + c) % 3 == 0,
    lambda r, c: (r // 2 + c // 3) % 2 == 0,
    lambda r, c: r * c % 2 + r * c % 3 == 0,
    lambda r, c: (r * c % 2 + r * c % 3) % 2 == 0,
    lambda r, c: ((r + c) % 2 + r * c % 3) % 2 == 0,
)


def _penalita(m):
    n, totale = len(m), 0
    for griglia in (m, list(zip(*m))):
        for riga in griglia:
            lunghezza = 1
            for i in range(1, n + 1):
                if i < n and riga[i] == riga[i - 1]:
                    lunghezza += 1
                    continue
                if lunghezza >= 5:
                    totale += lunghezza - 2
                lunghezza = 1
            testo = "".join("1" if x else "0" for x in riga)
            totale += 40 * sum(testo[i:i + 11] in ("10111010000", "00001011101") for i in range(n - 10))
    for r in range(n - 1):
        for c in range(n - 1):
            totale += 3 * (m[r][c] == m[r][c + 1] == m[r + 1][c] == m[r + 1][c + 1])
    neri = sum(map(sum, m)) * 100 / (n * n)
    return totale + 10 * int(abs(neri - 50) / 5)


def _disegna(versione, bit, maschera):
    n = 17 + 4 * versione
    m = [[None] * n for _ in range(n)]

    for r0, c0 in ((0, 0), (0, n - 7), (n - 7, 0)):  # i tre quadrati grandi, col bordo bianco
        for r in range(-1, 8):
            for c in range(-1, 8):
                if 0 <= r0 + r < n and 0 <= c0 + c < n:
                    anello = max(abs(r - 3), abs(c - 3))
                    m[r0 + r][c0 + c] = anello in (0, 1, 3)
    if versione > 1:
        centro = n - 7
        for r in range(-2, 3):
            for c in range(-2, 3):
                m[centro + r][centro + c] = max(abs(r), abs(c)) != 1
    for i in range(8, n - 8):
        m[6][i] = m[i][6] = i % 2 == 0

    formato = (0b01 << 3 | maschera) << 10
    resto = formato
    for i in range(14, 9, -1):
        if resto >> i & 1:
            resto ^= 0b10100110111 << (i - 10)
    formato = (formato | resto) ^ 0b101010000010010
    for i in range(15):
        acceso = bool(formato >> i & 1)
        m[i if i < 6 else i + 1 if i < 8 else n - 15 + i][8] = acceso
        m[8][n - 1 - i if i < 8 else 7 if i == 8 else 14 - i] = acceso
    m[n - 8][8] = True

    flusso = iter(bit)
    colonna, su = n - 1, True
    while colonna > 0:
        if colonna == 6:
            colonna -= 1
        for r in (range(n - 1, -1, -1) if su else range(n)):
            for c in (colonna, colonna - 1):
                if m[r][c] is None:
                    m[r][c] = bool(next(flusso, 0)) ^ MASCHERE[maschera](r, c)
        colonna, su = colonna - 2, not su
    return m


def matrice(testo, maschera=None):
    grezzo = testo.encode()
    versione = next(v for v, (dati, _) in VERSIONI.items() if len(grezzo) <= dati - 2)
    quanti_dati, quanti_corr = VERSIONI[versione]
    bit = f"0100{len(grezzo):08b}" + "".join(f"{b:08b}" for b in grezzo) + "0000"
    dati = [int(bit[i:i + 8], 2) for i in range(0, len(bit), 8)]
    dati += [(0xEC, 0x11)[i % 2] for i in range(quanti_dati - len(dati))]
    tutti = dati + _correzione(dati, quanti_corr)
    bit = [b >> i & 1 for b in tutti for i in range(7, -1, -1)]
    if maschera is not None:
        return _disegna(versione, bit, maschera)
    return min((_disegna(versione, bit, k) for k in range(8)), key=_penalita)


def svg(testo):
    m = matrice(testo)
    lato = len(m) + 8
    tratti = "".join(f"M{c + 4} {r + 4}h1v1h-1z" for r, riga in enumerate(m) for c, x in enumerate(riga) if x)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {lato} {lato}" shape-rendering="crispEdges">'
            f'<path fill="#fff" d="M0 0h{lato}v{lato}H0z"/><path fill="#0f1a40" d="{tratti}"/></svg>')
