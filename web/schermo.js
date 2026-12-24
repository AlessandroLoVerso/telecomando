// Lo schermo del PC in diretta. Il PC manda solo la parte che si vede, grande quanto serve al telefono:
// così ingrandendo il testo resta nitido e non si sprecano dati.

const $ = (s) => document.querySelector(s);
const limita = (v, da, a) => Math.max(da, Math.min(a, v));
const TUTTO = [0, 0, 1, 1];
const INGRANDITO = 2.8;

/** `manda` spedisce al PC; `scorri` muove la rotella; `tocca(bottone, x, y, schermo)` clicca in un punto. */
export function vistaSchermo({ manda, scorri, tocca }) {
  const finestra = $('#finestra'), tela = $('#schermo'), punta = $('#punta'), attesa = $('#attesa');
  const c = tela.getContext('2d');
  let attiva = false;
  let pc = null;                       // { m: numero dello schermo, n: quanti sono, w, h }
  let L = 0, H = 0, densita = 1;
  const vista = { x: 0.5, y: 0.5, z: 1 };
  const freccia = { x: 0.5, y: 0.5, qui: false };
  let intero = null, pezzo = null;     // ultima foto completa e ultima foto della parte ingrandita

  // ---------------------------------------------------------------- misure

  /** Dove cade lo schermo del PC dentro la finestra: posizione e misura in pixel del telefono. */
  function posa() {
    const rapporto = pc ? pc.w / pc.h : 16 / 9;
    const w = Math.min(L, H * rapporto) * vista.z;
    const h = w / rapporto;
    const x = w <= L ? (L - w) / 2 : limita(L / 2 - vista.x * w, L - w, 0);
    // In verticale lo schermo sta in alto, e sotto resta posto per i pulsanti.
    const y = h <= H ? (L > H * 1.4 ? (H - h) / 2 : 0) : limita(H / 2 - vista.y * h, H - h, 0);
    return { x, y, w, h };
  }
  function parte() {
    if (vista.z === 1) return TUTTO;
    const p = posa();
    const x = limita(-p.x / p.w, 0, 1), y = limita(-p.y / p.h, 0, 1);
    return [x, y, limita((L - p.x) / p.w, 0, 1) - x, limita((H - p.y) / p.h, 0, 1) - y].map((v) => Math.round(v * 1e4) / 1e4);
  }

  let chiesto = '', prossima = 0;
  function chiedi(subito) {
    if (!attiva || !L) return;
    clearTimeout(prossima);
    if (!subito) { prossima = setTimeout(() => chiedi(true), 70); return; }
    const r = parte();
    const l = Math.round(Math.min(posa().w * r[2] * densita, 1600));
    const nuovo = JSON.stringify([r, l]);
    if (nuovo !== chiesto && manda({ t: 'schermo', r, l })) chiesto = nuovo;
  }

  // ---------------------------------------------------------------- disegno

  function disegna() {
    const p = posa();
    c.setTransform(densita, 0, 0, densita, 0, 0);
    c.clearRect(0, 0, L, H);
    c.imageSmoothingQuality = 'high';
    for (const foto of [intero, vista.z > 1 && pezzo]) {
      if (foto) c.drawImage(foto.bitmap, p.x + foto.r[0] * p.w, p.y + foto.r[1] * p.h, foto.r[2] * p.w, foto.r[3] * p.h);
    }
    punta.style.transform = `translate(${p.x + freccia.x * p.w}px, ${p.y + freccia.y * p.h}px)`;
    punta.style.visibility = freccia.qui && intero ? 'visible' : 'hidden';
    attesa.hidden = Boolean(intero || pezzo);
  }

  function dimentica() {
    intero?.bitmap.close();
    pezzo?.bitmap.close();
    intero = pezzo = null;
  }

  function schermoAttuale({ m, n, w, h }) {
    if (pc && pc.m === m && pc.w === w && pc.h === h && pc.n === n) return;
    const cambiato = !pc || pc.m !== m;
    pc = { m, n, w, h };
    if (cambiato) { dimentica(); chiesto = ''; }
    $('#altro-schermo').hidden = n < 2;
    chiedi(true);
    disegna();
  }

  async function arriva(dati) {
    const lungo = new DataView(dati).getUint16(0);
    const testa = JSON.parse(new TextDecoder().decode(new Uint8Array(dati, 2, lungo)));
    try {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(dati, 2 + lungo)], { type: 'image/jpeg' }));
      if (!attiva) return bitmap.close();
      schermoAttuale(testa);
      const foto = { bitmap, r: testa.r };
      if (testa.r[2] === 1 && testa.r[3] === 1) { intero?.bitmap.close(); intero = foto; } else { pezzo?.bitmap.close(); pezzo = foto; }
      disegna();
    } finally {
      manda({ t: 'visto' }); // solo adesso il PC ne manda un'altra: con la rete lenta calano le foto, non sale il ritardo
    }
  }

  function muovePunta(m) {
    if (!attiva) return;
    schermoAttuale(m);
    Object.assign(freccia, { x: m.x, y: m.y, qui: true });
    if (vista.z > 1 && !dita.size) { // da ingrandito la vista segue il puntatore
      const p = posa();
      const fx = p.x + m.x * p.w, fy = p.y + m.y * p.h;
      const [bx, by] = [L * 0.18, H * 0.2];
      const dx = fx < bx ? fx - bx : fx > L - bx ? fx - (L - bx) : 0;
      const dy = fy < by ? fy - by : fy > H - by ? fy - (H - by) : 0;
      if (dx || dy) sposta(-dx, -dy);
    }
    disegna();
  }

  function sposta(dx, dy) {
    const p = posa();
    // Si riparte da dove la vista è davvero, non da dove i bordi l'hanno fermata.
    if (p.w > L) vista.x = limita((L / 2 - p.x - dx) / p.w, L / 2 / p.w, 1 - L / 2 / p.w);
    if (p.h > H) vista.y = limita((H / 2 - p.y - dy) / p.h, H / 2 / p.h, 1 - H / 2 / p.h);
    chiedi();
  }

  function ingrandisci(z, x = L / 2, y = H / 2) {
    const p = posa();
    const [nx, ny] = [(x - p.x) / p.w, (y - p.y) / p.h]; // il punto sotto le dita resta sotto le dita
    vista.z = limita(z, 1, 6);
    if (vista.z < 1.06) vista.z = 1;
    const w = (p.w / p.h) * Math.min(H, L / (p.w / p.h)) * vista.z, h = w / (p.w / p.h);
    vista.x = nx + (L / 2 - x) / w;
    vista.y = ny + (H / 2 - y) / h;
    $('#ingrandisci').textContent = vista.z === 1 ? 'Ingrandisci' : 'Vedi tutto';
    if (vista.z === 1) { pezzo?.bitmap.close(); pezzo = null; }
    chiedi();
    disegna();
  }

  function misura() {
    const r = finestra.getBoundingClientRect();
    if (!r.width || !r.height) return;
    [L, H, densita] = [r.width, r.height, Math.min(devicePixelRatio || 1, 3)];
    tela.width = Math.round(L * densita);
    tela.height = Math.round(H * densita);
    chiedi(true);
    disegna();
  }
  new ResizeObserver(misura).observe(finestra);

  // ---------------------------------------------------------------- dita sullo schermo

  const dita = new Map();
  let gesto = null, lungo = 0, ultimoTocco = { t: 0, x: 0, y: 0 };
  const dove = (e) => { const r = finestra.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  /** Dal punto toccato al punto sullo schermo del PC, da 0 a 1. Null se si tocca fuori. */
  function suPc(x, y) {
    const p = posa();
    const [nx, ny] = [(x - p.x) / p.w, (y - p.y) / p.h];
    return pc && nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1 ? [nx, ny] : null;
  }

  finestra.addEventListener('pointerdown', (e) => {
    if (!attiva || e.button > 0) return;
    e.preventDefault();
    finestra.setPointerCapture?.(e.pointerId);
    const [x, y] = dove(e);
    dita.set(e.pointerId, { x, y });
    gesto ??= { inizio: e.timeStamp, x, y, strada: 0, massimo: 0, fatto: false };
    gesto.massimo = Math.max(gesto.massimo, dita.size);
    clearTimeout(lungo);
    if (dita.size === 1) {
      lungo = setTimeout(() => {
        const punto = gesto && gesto.strada < 8 && suPc(gesto.x, gesto.y);
        if (punto) { gesto.fatto = true; tocca('right', ...punto, pc.m); }
      }, 480);
    }
  });

  finestra.addEventListener('pointermove', (e) => {
    const dito = dita.get(e.pointerId);
    if (!dito || !gesto) return;
    const [x, y] = dove(e);
    const [dx, dy] = [x - dito.x, y - dito.y];
    if (dita.size === 2) {
      const altro = [...dita].find(([id]) => id !== e.pointerId)[1];
      const prima = Math.hypot(dito.x - altro.x, dito.y - altro.y);
      const ora = Math.hypot(x - altro.x, y - altro.y);
      Object.assign(dito, { x, y });
      gesto.strada += Math.hypot(dx, dy);
      if (prima > 10) ingrandisci(vista.z * (ora / prima), (x + altro.x) / 2, (y + altro.y) / 2);
      sposta(dx / 2, dy / 2);
      disegna();
      return;
    }
    Object.assign(dito, { x, y });
    gesto.strada += Math.hypot(dx, dy);
    if (gesto.strada < 8 || gesto.fatto || gesto.massimo > 1) return;
    clearTimeout(lungo);
    if (vista.z > 1) {
      sposta(dx, dy);
      disegna();
    } else {
      if (!gesto.scorre) { // la rotella agisce dove sta il puntatore: prima lo si porta lì
        gesto.scorre = true;
        const punto = suPc(gesto.x, gesto.y);
        if (punto) manda({ t: 'vai', m: pc.m, x: punto[0], y: punto[1] });
      }
      scorri(dx, dy);
    }
  });

  function alza(e) {
    if (!dita.delete(e.pointerId) || dita.size) return;
    clearTimeout(lungo);
    const g = gesto;
    gesto = null;
    if (!g || g.fatto || g.massimo > 1 || g.strada >= 8 || e.type === 'pointercancel') return;
    let { x, y } = g;
    // Due tocchi vicini valgono come doppio clic: il secondo va esattamente dov'era il primo.
    if (e.timeStamp - ultimoTocco.t < 380 && Math.hypot(x - ultimoTocco.x, y - ultimoTocco.y) < 26) ({ x, y } = ultimoTocco);
    ultimoTocco = { t: e.timeStamp, x, y };
    const punto = suPc(x, y);
    if (punto) tocca('left', ...punto, pc.m);
  }
  finestra.addEventListener('pointerup', alza);
  finestra.addEventListener('pointercancel', alza);

  // ---------------------------------------------------------------- pulsanti

  $('#ingrandisci').addEventListener('click', () => {
    if (vista.z > 1) return ingrandisci(1);
    const p = posa();
    ingrandisci(INGRANDITO, limita(p.x + freccia.x * p.w, 0, L), limita(p.y + freccia.y * p.h, 0, H));
  });
  $('#altro-schermo').addEventListener('click', () => {
    // Si vede sempre lo schermo dove sta il puntatore: per cambiare basta portarlo di là.
    if (pc) manda({ t: 'vai', m: (pc.m + 1) % pc.n, x: 0.5, y: 0.5 });
  });

  return {
    arriva,
    muovePunta,
    accendi(si) {
      if (si === attiva) return;
      attiva = si;
      chiesto = '';
      if (si) { misura(); return; }
      clearTimeout(prossima);
      manda({ t: 'schermo' });
      dita.clear();
      gesto = null;
      pc = null;
      freccia.qui = false;
      dimentica();
      disegna();
    },
  };
}
