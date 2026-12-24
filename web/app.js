import { anteprima, pavimento } from '/pavimento.js';
import { vistaSchermo } from '/schermo.js';
import { TEMI } from '/temi.js';

const $ = (s, da = document) => da.querySelector(s);
const $$ = (s, da = document) => [...da.querySelectorAll(s)];
const app = $('#app');
const corpo = document.body;

// ------------------------------------------------------------------ memoria del telefono

const memoria = {
  leggi(nome, altrimenti) {
    try { return JSON.parse(localStorage.getItem(`telecomando.${nome}`)) ?? altrimenti; } catch { return altrimenti; }
  },
  scrivi(nome, valore) {
    try { localStorage.setItem(`telecomando.${nome}`, JSON.stringify(valore)); } catch { /* navigazione privata */ }
  },
};
const regole = { puntatore: 1, scorrimento: 1, naturale: true, marcia: 'normale', ...memoria.leggi('regole', {}) };
const chi = memoria.leggi('chi') ?? Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
memoria.scrivi('chi', chi);

// Il codice arriva dal QR dopo il #, che non viene mai mandato in rete nell'indirizzo.
// Resta nell'indirizzo perché così finisce anche nell'icona sulla schermata Home.
let codice = decodeURIComponent(location.hash.slice(1)) || memoria.leggi('codice', '');

function ricordaCodice(nuovo) {
  codice = nuovo;
  memoria.scrivi('codice', nuovo);
  history.replaceState(null, '', nuovo ? `#${nuovo}` : location.pathname);
}

// ------------------------------------------------------------------ collegamento

let ws = null;
let attesa = 300;
let prossimo = 0;
let ultimaRisposta = 0;
let nomePc = 'PC';
let versioneMia = 0;

const pronto = () => corpo.classList.contains('collegato');

function manda(messaggio) {
  if (!pronto() || ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(messaggio));
  return true;
}

function nomeTelefono() {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'Browser';
}

function collega() {
  clearTimeout(prossimo);
  if (ws) {
    ws.onclose = ws.onmessage = null;
    ws.close();
  }
  if (!codice) return chiediCodice();
  const questo = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws = questo;
  questo.binaryType = 'arraybuffer';
  const scade = setTimeout(() => questo.close(), 4000);
  questo.onopen = () => questo.send(JSON.stringify({ t: 'ciao', codice, chi, nome: nomeTelefono() }));
  questo.onmessage = (e) => {
    clearTimeout(scade);
    ultimaRisposta = performance.now();
    if (typeof e.data === 'string') ricevi(JSON.parse(e.data)); else schermo.arriva(e.data);
  };
  questo.onclose = () => {
    clearTimeout(scade);
    staccato();
    prossimo = setTimeout(collega, attesa);
    attesa = Math.min(attesa * 1.6, 3000);
  };
}

function staccato() {
  schermo.accendi(false);
  corpo.classList.remove('collegato');
  $('#stato').textContent = 'Cerco il PC…';
  $('#ritardo').textContent = '';
  $('#conto').hidden = true;
  azzeraModificatori(false);
  chiudiTastiera();
}

const ricevitori = {
  ok({ pc, prova, versione }) {
    // Dalla schermata Home non c'è il tasto Ricarica: se l'app è cambiata, si ricarica da sola.
    if (versioneMia && versione !== versioneMia) return location.reload();
    versioneMia = versione;
    ricordaCodice(codice);
    nomePc = pc;
    attesa = 300;
    corpo.classList.add('collegato');
    $('#ingresso').hidden = true;
    $('#stato').textContent = prova ? `${pc} (prova)` : pc;
    manda({ t: 'p', n: performance.now() });
    if (app.dataset.vista === 'media') manda({ t: 'vol' });
    aggiornaSchermo();
  },
  no({ perche }) {
    ws.onclose = null;
    staccato();
    chiediCodice(perche === 'aspetta'
      ? 'Troppi codici sbagliati. Aspetta un minuto e riprova.'
      : codice ? 'Questo codice non vale più, o è sbagliato. Prendi quello nuovo dal PC.' : '');
  },
  p({ n }) { $('#ritardo').textContent = `${Math.max(1, Math.round(performance.now() - n))} ms`; },
  punta: (m) => schermo.muovePunta(m),
  vol: mostraVolume,
  appunti: arrivanoAppunti,
  conto: mostraConto,
  avviso({ quale }) {
    avvisa({
      bloccato: 'Windows non accetta comandi: il PC è bloccato o aspetta un permesso. Serve la tastiera vera.',
      amministratore: 'La finestra davanti è aperta come amministratore e ignora il telefono. Clicca su un\'altra finestra.',
      schermo: 'Windows non fa vedere lo schermo: il PC è bloccato o aspetta un permesso.',
    }[quale]);
  },
};
function ricevi(m) { ricevitori[m.t]?.(m); }

setInterval(() => {
  if (!pronto()) return;
  if (performance.now() - ultimaRisposta > 5000) return ws.close();
  manda({ t: 'p', n: performance.now() });
  if (app.dataset.vista === 'media' && !cursoreVolume.attivo) manda({ t: 'vol' });
}, 1500);

// Quando si riapre l'app, iPhone ha già chiuso il canale senza dirlo: si riparte subito.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    lasciaTutto();
    schermo.accendi(false);
  } else if (!codice) {
    chiediCodice();
  } else if (!pronto() || performance.now() - ultimaRisposta > 2500) {
    attesa = 300;
    staccato();
    collega();
  } else {
    aggiornaSchermo();
  }
});
addEventListener('online', collega);
addEventListener('hashchange', () => {
  const nuovo = decodeURIComponent(location.hash.slice(1));
  if (nuovo && nuovo !== codice) { codice = nuovo; collega(); }
});

function chiediCodice(errore = '') {
  $('#ingresso').hidden = false;
  $('#ingresso-errore').textContent = errore;
}
$('#ingresso').addEventListener('submit', (e) => {
  e.preventDefault();
  const scritto = $('#codice').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (scritto.length !== 8) return chiediCodice('Il codice ha 8 caratteri.');
  codice = scritto;
  $('#ingresso-errore').textContent = '';
  collega();
});
$('#scollega').addEventListener('click', () => {
  ws.onclose = null;
  ws.close();
  staccato();
  ricordaCodice('');
  chiediCodice();
});

// ------------------------------------------------------------------ messaggi

let spariscono = 0;
function avvisa(testo) {
  const a = $('#avviso');
  a.textContent = testo;
  a.hidden = false;
  clearTimeout(spariscono);
  spariscono = setTimeout(() => { a.hidden = true; }, 2200 + testo.length * 35);
}
const vibra = (ms = 8) => navigator.vibrate?.(ms);

// ------------------------------------------------------------------ Ctrl, Maiusc, Alt, Win

// Un tocco: vale per il tasto dopo. Due tocchi: resta premuto. Tre: si toglie.
const NOMI_MOD = { ctrl: 'Ctrl', shift: 'Maiusc', alt: 'Alt', altgr: 'AltGr', win: 'Win' };
const modificatori = { ctrl: '', shift: '', alt: '', altgr: '', win: '' };

for (const riga of $$('[data-mod]')) {
  for (const [id, nome] of Object.entries(NOMI_MOD)) {
    if (id === 'altgr' && riga.dataset.mod !== 'altgr') continue;
    const b = document.createElement('button');
    b.className = 'tasto';
    b.dataset.modificatore = id;
    b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = nome;
    b.setAttribute('aria-pressed', 'false');
    riga.append(b);
  }
}

function segnaModificatore(id, stato) {
  modificatori[id] = stato;
  for (const b of $$(`[data-modificatore="${id}"]`)) {
    if (stato) b.dataset.stato = stato; else delete b.dataset.stato;
    b.lastChild.textContent = { uno: 'una volta', fisso: 'tenuto' }[stato] ?? '';
    b.setAttribute('aria-pressed', String(Boolean(stato)));
  }
}
function toccaModificatore(id) {
  const stato = { '': 'uno', uno: 'fisso', fisso: '' }[modificatori[id]];
  if (stato === 'fisso') manda({ t: 'k', k: id, a: 'down' });
  if (stato === '') manda({ t: 'k', k: id, a: 'up' });
  segnaModificatore(id, stato);
}
/** I modificatori armati "una volta": li consuma. Quelli fissi sono già premuti sul PC. */
function prendiModificatori() {
  const presi = Object.keys(modificatori).filter((id) => modificatori[id] === 'uno');
  presi.forEach((id) => segnaModificatore(id, ''));
  return presi;
}
function azzeraModificatori(dillo = true) {
  for (const id of Object.keys(modificatori)) {
    if (dillo && modificatori[id] === 'fisso') manda({ t: 'k', k: id, a: 'up' });
    if (modificatori[id]) segnaModificatore(id, '');
  }
}

// ------------------------------------------------------------------ tasti che si tengono premuti

const premuti = new Map(); // dito -> funzione che rilascia

function premi(elemento, e) {
  const { k, bottone, modificatore } = elemento.dataset;
  elemento.classList.add('giu');
  vibra();
  let rilascia = () => {};
  if (modificatore) {
    toccaModificatore(modificatore);
  } else if (bottone) {
    const m = prendiModificatori();
    m.forEach((id) => manda({ t: 'k', k: id, a: 'down' }));
    manda({ t: 'b', b: bottone, a: 'down' });
    rilascia = () => {
      manda({ t: 'b', b: bottone, a: 'up' });
      m.forEach((id) => manda({ t: 'k', k: id, a: 'up' }));
    };
    azzeraCampo();
  } else if (k) {
    const m = [...(elemento.dataset.m?.split(' ') ?? []), ...prendiModificatori()];
    const batti = () => {
      manda({ t: 'k', k, a: 'down', m });
      if (k === 'backspace' && !m.length) campo.value = prima = tagliaUltimo(prima); else azzeraCampo();
    };
    batti();
    // La ripetizione parte dal telefono: se la rete si ferma, si ferma anche lei.
    let giro = setTimeout(function ripeti() { batti(); giro = setTimeout(ripeti, 45); }, 420);
    rilascia = () => { clearTimeout(giro); manda({ t: 'k', k, a: 'up' }); };
  }
  premuti.set(e.pointerId, () => { elemento.classList.remove('giu'); rilascia(); });
}
function lascia(e) {
  premuti.get(e.pointerId)?.();
  premuti.delete(e.pointerId);
}

const TENIBILI = '.tasto[data-k]:not(.scorre *), .tasto[data-bottone], .tasto[data-modificatore]';
document.addEventListener('pointerdown', (e) => {
  const elemento = e.target.closest(TENIBILI);
  if (!elemento || !pronto() || e.button > 0) return;
  e.preventDefault();
  elemento.setPointerCapture?.(e.pointerId);
  premi(elemento, e);
});
for (const tipo of ['pointerup', 'pointercancel']) document.addEventListener(tipo, lascia);
// Tenendo il campo di testo attivo, la tastiera dell'iPhone resta aperta mentre si toccano gli altri tasti.
for (const tipo of ['touchstart', 'mousedown']) {
  document.addEventListener(tipo, (e) => {
    if (e.target.closest(`${TENIBILI}, #pad, #finestra`)) e.preventDefault();
  }, { passive: false });
}
// Con una tastiera vera attaccata, Invio e Spazio sul tasto selezionato.
document.addEventListener('keydown', (e) => {
  const elemento = e.target.closest?.(TENIBILI);
  if (elemento && !e.repeat && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    premi(elemento, { pointerId: 'tastiera' });
    setTimeout(() => lascia({ pointerId: 'tastiera' }), 60);
  }
});
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('textarea, input')) e.preventDefault();
});

function lasciaTutto() {
  for (const rilascia of premuti.values()) rilascia();
  premuti.clear();
  finisciGesto(true);
  azzeraModificatori();
}

// ------------------------------------------------------------------ temi

const suolo = pavimento($('#pavimento'), TEMI[0]);
const colori = {}; // quelli dei cerchi che seguono i tocchi
function mettiTema(id) {
  const tema = TEMI.find((t) => t.id === id) ?? TEMI[0];
  document.documentElement.dataset.tema = tema.id;
  memoria.scrivi('tema', tema.id);
  const stile = getComputedStyle(document.documentElement);
  for (const nome of ['forte', 'fisso', 'testo', 'testata']) colori[nome] = stile.getPropertyValue(`--${nome}`).trim();
  $('meta[name="theme-color"]').content = colori.testata;
  suolo.cambia(tema);
  anteprima($('#medaglione'), tema, 0.42);
  for (const b of $$('.campione')) b.setAttribute('aria-pressed', String(b.dataset.tema === tema.id));
}
for (const tema of TEMI) {
  const b = document.createElement('button');
  b.className = 'campione';
  b.dataset.tema = tema.id;
  b.innerHTML = '<canvas></canvas><b></b><i><span></span><span></span><span></span></i>';
  $('b', b).textContent = tema.nome;
  $('#campioni').append(b);
}
$('#apri-temi').addEventListener('click', () => {
  $('#temi').showModal();
  for (const tema of TEMI) anteprima($(`.campione[data-tema="${tema.id}"] canvas`), tema, 0.7);
  $('.campione[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
});
$('#temi').addEventListener('click', (e) => {
  const b = e.target.closest('.campione');
  if (b) { vibra(); mettiTema(b.dataset.tema); } else if (e.target === $('#temi')) $('#temi').close();
});
mettiTema(memoria.leggi('tema', 'maiolica'));

// ------------------------------------------------------------------ touchpad

const pad = $('#pad');
const dita = new Map();
let gesto = null;
let tocco = 0;           // timer: il clic sinistro è premuto e aspetta di sapere se diventa un trascinamento
let inerzia = 0;
const inCoda = { x: 0, y: 0, sx: 0, sy: 0 };

if (memoria.leggi('pratico', false)) $('#guida').classList.add('via');

let svanisce = 0;
function dillo(testo) {
  const g = $('#gesto');
  g.textContent = testo;
  g.classList.add('ora');
  clearTimeout(svanisce);
  svanisce = setTimeout(() => g.classList.remove('ora'), 500);
}

// Le marce si cambiano al volo; "Puntatore" nella pagina PC le regola tutte insieme.
const MARCE = { preciso: 0.35, normale: 1, veloce: 1.8, turbo: 3 };
function marcia(nome) {
  regole.marcia = nome in MARCE ? nome : 'normale';
  for (const b of $$('[data-marcia]')) b.setAttribute('aria-checked', String(b.dataset.marcia === regole.marcia));
  memoria.scrivi('regole', regole);
}
$('#marce').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) { vibra(); marcia(b.dataset.marcia); }
});
marcia(regole.marcia);

function muovi(dx, dy, ms) {
  // Piano è preciso, veloce attraversa lo schermo.
  const velocita = Math.hypot(dx, dy) / Math.max(ms, 4);
  const guadagno = regole.puntatore * MARCE[regole.marcia] * (0.95 + Math.min(velocita, 3) * 0.95);
  inCoda.x += dx * guadagno;
  inCoda.y += dy * guadagno;
  svuota();
}
function scorri(dx, dy) {
  const verso = regole.naturale ? 1 : -1;
  inCoda.sx += -dx * 2.4 * regole.scorrimento * verso;
  inCoda.sy += dy * 2.4 * regole.scorrimento * verso;
  svuota();
}
function svuota() {
  if (ws?.bufferedAmount > 4096) return; // rete lenta: si accumula invece di arrivare in ritardo
  if (inCoda.x || inCoda.y) manda({ t: 'm', x: arrotonda(inCoda.x), y: arrotonda(inCoda.y) });
  if (inCoda.sx || inCoda.sy) manda({ t: 's', x: arrotonda(inCoda.sx), y: arrotonda(inCoda.sy) });
  inCoda.x = inCoda.y = inCoda.sx = inCoda.sy = 0;
}
const arrotonda = (n) => Math.round(n * 100) / 100;

function clic(bottone) {
  manda({ t: 'b', b: bottone, a: 'click', m: prendiModificatori() });
  azzeraCampo();
}
function lasciaSinistro() {
  clearTimeout(tocco);
  tocco = 0;
  manda({ t: 'b', b: 'left', a: 'up' });
}

const dove = (e) => {
  const r = pad.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};

pad.addEventListener('pointerdown', (e) => {
  if (!pronto() || e.button > 0) return;
  e.preventDefault();
  cancelAnimationFrame(inerzia);
  pad.setPointerCapture?.(e.pointerId);
  const [x, y] = dove(e);
  dita.set(e.pointerId, { x, y, t: e.timeStamp });
  if (!gesto) {
    gesto = { inizio: e.timeStamp, massimo: 0, strada: 0, modo: '', dx: 0, dy: 0, storia: [], rotella: Boolean(e.target.closest('#rotella')) };
    if (tocco) { // un secondo tocco subito dopo il primo: il sinistro è ancora giù
      clearTimeout(tocco);
      tocco = 0;
      gesto.trascina = true;
    }
  }
  gesto.massimo = Math.max(gesto.massimo, dita.size);
  if (dita.size === 2) {
    const [a, b] = dita.values();
    gesto.distanza = Math.hypot(a.x - b.x, a.y - b.y);
    gesto.zoom = 0;
  }
  suolo.luce(x, y);
});

pad.addEventListener('pointermove', (e) => {
  const dito = dita.get(e.pointerId);
  if (!dito || !gesto) return;
  const [x, y] = dove(e);
  const dx = x - dito.x, dy = y - dito.y, ms = e.timeStamp - dito.t;
  if (!dx && !dy) return;
  Object.assign(dito, { x, y, t: e.timeStamp });
  suolo.luce(x, y);

  const n = dita.size;
  gesto.strada += Math.hypot(dx, dy) / n;
  gesto.dx += dx / n;
  gesto.dy += dy / n;
  const fermo = gesto.strada < 6;
  if (!fermo) nascondiGuida();

  if (gesto.massimo === 1) {
    if (fermo) return;
    if (gesto.rotella) return conRotella(dx, dy, e.timeStamp);
    if (gesto.trascina && !gesto.modo) dillo('Trascino');
    gesto.modo = 'muove';
    muovi(dx, dy, ms);
  } else if (gesto.massimo === 2 && n === 2) {
    const [a, b] = dita.values();
    const distanza = Math.hypot(a.x - b.x, a.y - b.y);
    if (!gesto.modo) {
      const pizzico = Math.abs(distanza - gesto.distanza);
      const insieme = Math.hypot(gesto.dx, gesto.dy);
      if (pizzico > 22 && pizzico > insieme * 1.6) gesto.modo = 'zoom';
      else if (insieme > 7) gesto.modo = 'scorre';
      else return;
      gesto.distanza = distanza;
    }
    if (gesto.modo === 'scorre') return conRotella(dx / n, dy / n, e.timeStamp);
    const scatti = Math.trunc((distanza - gesto.distanza) / 34);
    if (scatti) {
      manda({ t: 's', y: 120 * scatti, m: ['ctrl'] });
      gesto.distanza += scatti * 34;
      dillo(scatti > 0 ? 'Ingrandisco' : 'Rimpicciolisco');
    }
  }
});

let giro = 0;
function conRotella(dx, dy, t) {
  if (gesto.rotella) dx = 0;
  gesto.modo = 'scorre';
  gesto.storia.push([t, dx, dy]);
  giro += dy;
  $('#rotella').style.setProperty('--giro', `${giro % 14}px`);
  scorri(dx, dy);
}

function finisciGesto(annullato, x = 0, y = 0, t = 0) {
  if (!gesto) return;
  const g = gesto;
  gesto = null;
  dita.clear();
  const breve = !annullato && t - g.inizio < 280 && g.strada < 9 && !g.modo;

  if (g.trascina) {
    lasciaSinistro();
    if (breve) { // due tocchi veloci: doppio clic
      clic('left');
      suolo.onda(x, y, colori.forte);
      dillo('Doppio clic');
    }
    return;
  }
  if (annullato) return;

  if (breve && !g.rotella) {
    nascondiGuida();
    vibra();
    if (g.massimo === 1) {
      suolo.onda(x, y, colori.forte);
      const conMod = Object.values(modificatori).includes('uno');
      if (conMod) return clic('left');
      manda({ t: 'b', b: 'left', a: 'down' });
      tocco = setTimeout(lasciaSinistro, 170);
      azzeraCampo();
    } else if (g.massimo === 2) {
      suolo.onda(x, y, colori.fisso);
      dillo('Clic destro');
      clic('right');
    } else if (g.massimo === 3) {
      suolo.onda(x, y, colori.testo);
      dillo('Clic centrale');
      clic('middle');
    }
    return;
  }

  if (g.massimo === 3 && Math.hypot(g.dx, g.dy) > 40) {
    const lato = Math.abs(g.dx) > Math.abs(g.dy);
    const [k, m, nome] = lato
      ? (g.dx > 0 ? ['tab', ['alt'], 'App precedente'] : ['tab', ['alt', 'shift'], 'App successiva'])
      : (g.dy < 0 ? ['tab', ['win'], 'Tutte le finestre'] : ['d', ['win'], 'Desktop']);
    manda({ t: 'k', k, a: 'press', m });
    dillo(nome);
    vibra(14);
    return;
  }

  if (g.modo === 'scorre') { // la pagina continua a scivolare come sul telefono
    const recenti = g.storia.filter(([quando]) => t - quando < 90);
    if (recenti.length < 2) return;
    const durata = Math.max(16, t - recenti[0][0]);
    let vx = recenti.reduce((s, r) => s + r[1], 0) / durata;
    let vy = recenti.reduce((s, r) => s + r[2], 0) / durata;
    if (Math.hypot(vx, vy) < 0.25) return;
    let ieri = performance.now();
    inerzia = requestAnimationFrame(function scivola(ora) {
      const passo = Math.min(40, Math.max(0, ora - ieri));
      ieri = ora;
      scorri(vx * passo, vy * passo);
      const freno = 0.95 ** (passo / 16);
      vx *= freno;
      vy *= freno;
      if (Math.hypot(vx, vy) > 0.03 && pronto()) inerzia = requestAnimationFrame(scivola);
    });
  }
}

function alza(e) {
  if (!dita.delete(e.pointerId) || dita.size) return;
  finisciGesto(e.type === 'pointercancel', ...dove(e), e.timeStamp);
}
pad.addEventListener('pointerup', alza);
pad.addEventListener('pointercancel', alza);
pad.addEventListener('wheel', (e) => { e.preventDefault(); scorri(-e.deltaX / 2.4, -e.deltaY / 2.4); }, { passive: false });

function nascondiGuida() {
  if ($('#guida').classList.contains('via')) return;
  $('#guida').classList.add('via');
  memoria.scrivi('pratico', true);
}

// ------------------------------------------------------------------ schermo del PC

const schermo = vistaSchermo({
  manda,
  scorri,
  tocca(bottone, x, y, m) {
    vibra(bottone === 'right' ? 16 : 8);
    manda({ t: 'vai', m, x, y });
    clic(bottone);
  },
});
function aggiornaSchermo() {
  schermo.accendi(pronto() && !document.hidden && app.dataset.vista === 'schermo');
}

// ------------------------------------------------------------------ scrivere

// Si confronta il campo con com'era prima e si manda solo la differenza: così funzionano
// anche la dettatura e la correzione automatica, che riscrivono parole già arrivate sul PC.
const campo = $('#campo');
let prima = '';
const segmenti = 'Segmenter' in Intl ? new Intl.Segmenter('it') : null;
const caratteri = (s) => (segmenti ? Array.from(segmenti.segment(s), (x) => x.segment) : [...s]);
const tagliaUltimo = (s) => caratteri(s).slice(0, -1).join('');

function azzeraCampo() {
  if (prima || campo.value) campo.value = prima = '';
}

campo.addEventListener('input', () => {
  const vecchi = caratteri(prima), nuovi = caratteri(campo.value);
  let uguali = 0;
  while (uguali < vecchi.length && uguali < nuovi.length && vecchi[uguali] === nuovi[uguali]) uguali++;
  const d = vecchi.length - uguali;
  const aggiunti = nuovi.slice(uguali);
  const s = aggiunti.join('');
  if (!d && !s) return;

  // Con Ctrl, Alt o Win attivi una lettera è una scorciatoia, non testo.
  const attivi = Object.entries(modificatori).some(([id, stato]) => stato && (id !== 'shift' || stato === 'fisso'));
  if (attivi && !d && aggiunti.length === 1) {
    manda({ t: 'k', k: s === '\n' ? 'enter' : s === ' ' ? 'space' : s.toLowerCase(), a: 'press', m: prendiModificatori() });
    campo.value = prima;
    return;
  }
  if (!manda({ t: 'x', d, s })) return;
  if (modificatori.shift === 'uno') segnaModificatore('shift', '');
  prima = campo.value;
  if (s.includes('\n') || nuovi.length > 600) azzeraCampo();
});
campo.addEventListener('keydown', (e) => {
  // A campo vuoto non c'è niente da cancellare qui, ma sul PC sì.
  if (e.key === 'Backspace' && !campo.value) {
    e.preventDefault();
    manda({ t: 'k', k: 'backspace', a: 'press', m: prendiModificatori() });
  }
});
campo.addEventListener('focus', () => corpo.classList.add('scrive'));
// La tastiera del telefono si apre sotto il touchpad o sotto lo schermo; chiudendola si torna dov'eri.
let tornaA = '';
function chiudiTastiera() {
  if (!corpo.classList.contains('scrive')) return;
  corpo.classList.remove('scrive');
  campo.blur();
  azzeraCampo();
  adatta();
  if (tornaA) vai(tornaA);
  tornaA = '';
}
campo.addEventListener('blur', chiudiTastiera);
for (const b of $$('[data-tastiera]')) {
  b.addEventListener('click', () => {
    const vista = app.dataset.vista;
    if (vista !== 'mouse' && vista !== 'schermo') { vai('mouse'); tornaA = vista; }
    corpo.classList.add('scrive'); // prima visibile, poi attivo: iPhone apre la tastiera solo così
    campo.focus();
    adatta();
  });
}
$('#chiudi-campo').addEventListener('click', chiudiTastiera);

// La tastiera del telefono copre la pagina: ci si adatta allo spazio che resta.
function adatta() {
  const v = window.visualViewport;
  if (!v) return;
  const tastiera = corpo.classList.contains('scrive') || innerHeight - v.height > 120;
  app.style.height = tastiera ? `${v.height}px` : '';
  app.style.transform = tastiera && v.offsetTop ? `translateY(${v.offsetTop}px)` : '';
}
window.visualViewport?.addEventListener('resize', adatta);
window.visualViewport?.addEventListener('scroll', adatta);

// ------------------------------------------------------------------ tasti disegnati da qui

function tasto(nome, k, classe = '', m = '') {
  const b = document.createElement('button');
  b.className = `tasto ${classe}`;
  b.dataset.k = k;
  if (m) b.dataset.m = m;
  b.textContent = nome;
  return b;
}

$('#tasti-alti').append(
  ...Array.from({ length: 12 }, (_, i) => tasto(`F${i + 1}`, `f${i + 1}`)),
  tasto('Esc', 'esc', 'rosso'), tasto('Tab', 'tab', 'scuro'), tasto('Bloc Maiusc', 'capslock', 'scuro'),
  tasto('Ins', 'insert', 'scuro'), tasto('Canc', 'delete', 'scuro'), tasto('Stamp', 'printscreen', 'scuro'),
);

const lettere = $('#p-lettere');
for (const c of '1234567890') lettere.append(tasto(c, c, 'scuro'));
lettere.append(tasto('⌫', 'backspace', 'scuro'));
for (const c of 'qwertyuiopè') lettere.append(tasto(c, c));
for (const c of 'asdfghjklòà') lettere.append(tasto(c, c));
lettere.append(tasto('<', '<', 'scuro'));
for (const c of 'zxcvbnm,.ù') lettere.append(tasto(c, c));
lettere.append(tasto('Menu', 'menu', 'scuro largo3'), tasto('Spazio', 'space', 'largo12'),
  tasto('-', '-', 'scuro'), tasto('+', '+', 'scuro'), tasto('↵', 'enter', 'forte largo3'));

$('#p-numeri').append(
  tasto('Bloc Num', 'numlock', 'scuro'), tasto('÷', 'divide', 'scuro'), tasto('×', 'multiply', 'scuro'), tasto('−', 'subtract', 'scuro'),
  tasto('7', 'num7'), tasto('8', 'num8'), tasto('9', 'num9'), tasto('+', 'add', 'scuro alto'),
  tasto('4', 'num4'), tasto('5', 'num5'), tasto('6', 'num6'),
  tasto('1', 'num1'), tasto('2', 'num2'), tasto('3', 'num3'), tasto('Invio', 'numenter', 'forte alto'),
  tasto('0', 'num0', 'doppio'), tasto(',', 'decimal'),
);
$('#p-numeri .scuro').style.fontSize = '15px';

$('#tasti-video').append(
  tasto('Indietro', 'left'), tasto('Pausa', 'space', 'forte'), tasto('Avanti', 'right'),
  tasto('Schermo intero', 'f'), tasto('Sottotitoli', 'c'), tasto('Muta il video', 'm'),
  tasto('Esci', 'esc', 'rosso'), tasto('Video dopo', 'n', '', 'shift'), tasto('Salta intro', 's'),
);

const AZIONI = {
  Modifica: [
    ['Copia', 'c', 'ctrl'], ['Incolla', 'v', 'ctrl'], ['Taglia', 'x', 'ctrl'],
    ['Annulla', 'z', 'ctrl'], ['Ripeti', 'y', 'ctrl'], ['Seleziona tutto', 'a', 'ctrl'],
    ['Salva', 's', 'ctrl'], ['Trova', 'f', 'ctrl'], ['Stampa', 'p', 'ctrl'],
    ['Copie recenti', 'v', 'win'], ['Incolla senza stile', 'v', 'ctrl shift'], ['Emoji', 'period', 'win'],
  ],
  Finestre: [
    ['App precedente', 'tab', 'alt'], ['Scegli app', 'tab', 'ctrl alt'], ['Tutte le finestre', 'tab', 'win'],
    ['Metà sinistra', 'left', 'win'], ['Ingrandisci', 'up', 'win'], ['Metà destra', 'right', 'win'],
    ['Altro schermo', 'right', 'win shift'], ['Riduci', 'down', 'win'], ['Desktop', 'd', 'win'],
    ['Desktop a sinistra', 'left', 'ctrl win'], ['Nuovo desktop', 'd', 'ctrl win'], ['Desktop a destra', 'right', 'ctrl win'],
    ['Chiudi finestra', 'f4', 'alt', 'rosso largo'],
  ],
  Browser: [
    ['Pagina prima', 'left', 'alt'], ['Ricarica', 'f5', ''], ['Pagina dopo', 'right', 'alt'],
    ['Scheda prima', 'pageup', 'ctrl'], ['Nuova scheda', 't', 'ctrl'], ['Scheda dopo', 'pagedown', 'ctrl'],
    ['Riapri scheda', 't', 'ctrl shift'], ['Vai all\'indirizzo', 'l', 'ctrl'], ['Chiudi scheda', 'w', 'ctrl', 'rosso'],
    ['Zoom −', 'minus', 'ctrl'], ['Zoom 100%', '0', 'ctrl'], ['Zoom +', 'plus', 'ctrl'],
  ],
  Windows: [
    ['Start', 'esc', 'ctrl'], ['Cerca', 's', 'win'], ['Esplora file', 'e', 'win'],
    ['Cattura schermo', 's', 'win shift'], ['Foto dello schermo', 'printscreen', 'win'], ['Registra', 'r', 'win alt'],
    ['Impostazioni', 'i', 'win'], ['Wi-Fi e audio', 'a', 'win'], ['Notifiche', 'n', 'win'],
    ['Scegli schermi', 'p', 'win'], ['Esegui', 'r', 'win'], ['Gestione attività', 'esc', 'ctrl shift'],
  ],
  Presentazione: [
    ['Indietro', 'pageup', ''], ['Avanti', 'pagedown', '', 'forte'], ['Schermo nero', 'b', ''],
    ['Inizia', 'f5', ''], ['Da questa slide', 'f5', 'shift'], ['Esci', 'esc', '', 'rosso'],
  ],
};
for (const [titolo, tasti] of Object.entries(AZIONI)) {
  const h = document.createElement('h2');
  h.textContent = titolo;
  const griglia = document.createElement('div');
  griglia.className = 'griglia tre';
  griglia.append(...tasti.map(([nome, k, m, classe]) => tasto(nome, k, classe, m)));
  $('#v-azioni').append(h, griglia);
}
// In una lista che scorre si agisce al clic, non al tocco: se no partirebbero comandi scorrendo.
$('#v-azioni').addEventListener('click', (e) => {
  const b = e.target.closest('.tasto');
  if (!b) return;
  vibra();
  b.classList.add('giu');
  setTimeout(() => b.classList.remove('giu'), 110);
  const m = [...(b.dataset.m?.split(' ') ?? []), ...prendiModificatori()];
  manda({ t: 'k', k: b.dataset.k, a: 'press', m });
});

// ------------------------------------------------------------------ cursori

/** Si trascina da qualunque punto: conta quanto ci si sposta, non dove si tocca. */
function cursore(elemento, { cambia, passo = 0.05, testo = (v) => Math.round(v * 100) }) {
  let valore = 0, partenza = null;
  const c = {
    attivo: false,
    mostra(v) {
      valore = v;
      elemento.style.setProperty('--v', v);
      elemento.setAttribute('aria-valuenow', Math.round(v * 100));
      $('output', elemento).textContent = testo(v);
    },
  };
  const metti = (v) => { c.mostra(Math.max(0, Math.min(1, v))); cambia(valore); };
  elemento.addEventListener('pointerdown', (e) => {
    elemento.setPointerCapture?.(e.pointerId);
    partenza = [e.clientX, valore];
    c.attivo = true;
  });
  elemento.addEventListener('pointermove', (e) => {
    if (partenza) metti(partenza[1] + (e.clientX - partenza[0]) / elemento.clientWidth);
  });
  for (const tipo of ['pointerup', 'pointercancel']) {
    elemento.addEventListener(tipo, () => { partenza = null; c.attivo = false; });
  }
  elemento.addEventListener('keydown', (e) => {
    const verso = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (verso) { e.preventDefault(); metti(valore + verso * passo); }
  });
  return c;
}

const cursoreVolume = cursore($('#volume'), { cambia: (v) => manda({ t: 'vol', v: arrotonda(v) }), passo: 0.02 });
function mostraVolume({ v, muto }) {
  if (v === null) { $('#volume output').textContent = '–'; return; }
  if (!cursoreVolume.attivo) cursoreVolume.mostra(v);
  $('#volume').classList.toggle('muto', muto);
  $('#muto').setAttribute('aria-pressed', String(muto));
}
$('#muto').addEventListener('click', () => manda({ t: 'vol', muto: $('#muto').getAttribute('aria-pressed') !== 'true' }));

for (const elemento of $$('[data-regola]')) {
  const nome = elemento.dataset.regola; // da 0,4× a 3×
  const c = cursore(elemento, {
    cambia(v) { regole[nome] = arrotonda(0.4 + v * 2.6); memoria.scrivi('regole', regole); },
    testo: (v) => `${(0.4 + v * 2.6).toFixed(1).replace('.', ',')}×`,
  });
  c.mostra((regole[nome] - 0.4) / 2.6);
}
const naturale = $('#naturale');
naturale.setAttribute('aria-checked', String(regole.naturale));
naturale.addEventListener('click', () => {
  regole.naturale = !regole.naturale;
  naturale.setAttribute('aria-checked', String(regole.naturale));
  memoria.scrivi('regole', regole);
});

// ------------------------------------------------------------------ appunti

const testoAppunti = $('#testo-appunti');
let fatto = '';
function mandaTesto(messaggio) {
  if (!testoAppunti.value) { avvisa('Scrivi o incolla prima qualcosa nel riquadro.'); return false; }
  return manda(messaggio(testoAppunti.value));
}
$('#manda-appunti').addEventListener('click', () => mandaTesto((s) => ({ t: 'appunti', s })));
$('#prendi-appunti').addEventListener('click', () => manda({ t: 'appunti' }));
$('#digita-appunti').addEventListener('click', () => { if (mandaTesto((s) => ({ t: 'x', s }))) avvisa('Scritto sul PC.'); });
$('#copia-qui').addEventListener('click', () => {
  if (!testoAppunti.value) return avvisa('Il riquadro è vuoto: prima prendi gli appunti dal PC.');
  testoAppunti.focus();
  testoAppunti.setSelectionRange(0, testoAppunti.value.length);
  fatto = document.execCommand('copy') ? 'Copiato sul telefono.' : 'Tieni premuto sul testo e scegli Copia.';
  testoAppunti.blur();
  avvisa(fatto);
});
function arrivanoAppunti({ s, messi }) {
  if (messi !== undefined) return avvisa(messi ? 'Copiato sul PC: ora puoi incollarlo.' : 'Un altro programma sta usando gli appunti. Riprova.');
  if (s === null) return avvisa('Negli appunti del PC non c\'è testo.');
  testoAppunti.value = s;
}

// ------------------------------------------------------------------ accensione

const CONFERME = {
  blocca: ['Bloccare il PC?', 'Per rientrare servirà la tastiera vera: da bloccato Windows non ascolta il telefono.', 'Blocca'],
  sospendi: ['Sospendere il PC?', 'Il telecomando si stacca, e per riaccenderlo dovrai toccare il PC.', 'Sospendi'],
  riavvia: ['Riavviare il PC?', 'Hai 10 secondi per ripensarci. Se c\'è lavoro non salvato, Windows si ferma e chiede.', 'Riavvia'],
  spegni: ['Spegnere il PC?', 'Hai 10 secondi per ripensarci. Se c\'è lavoro non salvato, Windows si ferma e chiede.', 'Spegni'],
};
const conferma = $('#conferma');
$('#v-pc').addEventListener('click', (e) => {
  const azione = e.target.closest('[data-pc]')?.dataset.pc;
  if (!azione) return;
  if (!CONFERME[azione]) return manda({ t: 'pc', a: azione });
  const [titolo, testo, bottone] = CONFERME[azione];
  $('h2', conferma).textContent = titolo;
  $('p', conferma).textContent = testo;
  $('[value="si"]', conferma).textContent = bottone;
  conferma.dataset.azione = azione;
  conferma.showModal();
});
conferma.addEventListener('click', (e) => {
  const scelta = e.target.closest('button')?.value;
  if (!scelta && e.target !== conferma) return;
  conferma.close();
  if (scelta === 'si') manda({ t: 'pc', a: conferma.dataset.azione });
});

function mostraConto({ a, s, fatto: concluso }) {
  $('#conto').hidden = !a;
  if (a) $('#conto span').textContent = `${nomePc} si ${a === 'spegni' ? 'spegne' : 'riavvia'} tra ${s} s`;
  if (concluso) avvisa(concluso === 'spegni' ? 'Il PC si sta spegnendo.' : 'Il PC si sta riavviando.');
}
$('#conto button').addEventListener('click', () => manda({ t: 'pc', a: 'annulla' }));

// ------------------------------------------------------------------ navigazione

function vai(vista) {
  if (app.dataset.vista !== vista) lasciaTutto();
  app.dataset.vista = vista;
  // Il touchpad è uno solo: nelle pagine Tasti e Schermo si sposta nello spazio libero al centro.
  if (vista === 'tasti') $('#tasti-alti').after(pad);
  else if (vista === 'schermo') $('.quadro').after(pad);
  else $('#v-mouse').prepend(pad);
  aggiornaSchermo();
  memoria.scrivi('vista', vista);
  for (const b of $$('nav button')) {
    if (b.dataset.vai === vista) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (vista === 'media') manda({ t: 'vol' });
}
$('nav').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) vai(b.dataset.vai);
});

function pannello(nome) {
  for (const b of $$('[data-pannello]')) b.setAttribute('aria-selected', String(b.dataset.pannello === nome));
  for (const p of $$('.pannello')) p.classList.toggle('aperto', p.id === `p-${nome}`);
  memoria.scrivi('pannello', nome);
}
$('#scelta-tasti').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pannello]');
  if (b) pannello(b.dataset.pannello);
});

vai(memoria.leggi('vista', 'mouse'));
pannello(memoria.leggi('pannello', 'frecce'));
collega();
