// I pavimenti dei temi: cosa si accende sotto le dita. I colori dei tasti stanno in temi.css.
// `dipingi(c, w, h)` riempie un'area grande quanto serve; `riposo` è quanto si intravede da spento.

/** Numeri casuali ma sempre uguali, così il disegno non cambia ogni volta che si gira il telefono. */
function dadi(seme) {
  let s = seme;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cerchio(c, x, y, r, colore) {
  c.fillStyle = colore;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function ovale(c, x, y, rx, ry, giro, colore) {
  c.fillStyle = colore;
  c.beginPath();
  c.ellipse(x, y, rx, ry, giro, 0, Math.PI * 2);
  c.fill();
}

/** Ripete una mattonella partendo dal centro, così i bordi la tagliano in modo simmetrico. */
function ripeti(c, w, h, lato, disegna) {
  for (let y = ((h / 2) % lato) - lato * 1.5; y < h; y += lato) {
    for (let x = ((w / 2) % lato) - lato * 1.5; x < w; x += lato) {
      c.save();
      c.translate(x, y);
      disegna();
      c.restore();
    }
  }
}

// ------------------------------------------------------------------ maiolica

const M = { cobalto: '#2f55c4', notte: '#16245c', smalto: '#f3efe4', ocra: '#ebb03c', ramina: '#45ae86' };

function petalo(c, lungo, largo) {
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(largo, -lungo * 0.3, largo, -lungo * 0.75, 0, -lungo);
  c.bezierCurveTo(-largo, -lungo * 0.75, -largo, -lungo * 0.3, 0, 0);
  c.fill();
}

function maiolica(c, w, h) {
  const l = 84;
  ripeti(c, w, h, l, () => {
    c.fillStyle = M.cobalto;
    c.fillRect(0, 0, l, l);
    c.save();
    c.beginPath();
    c.rect(0, 0, l, l);
    c.clip();
    for (const [x, y] of [[0, 0], [l, 0], [0, l], [l, l]]) {
      cerchio(c, x, y, l * 0.36, M.smalto);
      cerchio(c, x, y, l * 0.3, M.notte);
      cerchio(c, x, y, l * 0.17, M.ocra);
      cerchio(c, x, y, l * 0.09, M.notte);
    }
    c.restore();
    c.translate(l / 2, l / 2);
    for (let i = 0; i < 8; i++) {
      const grande = i % 2 === 0;
      c.save();
      c.rotate((i * Math.PI) / 4);
      c.fillStyle = grande ? M.smalto : M.ramina;
      petalo(c, l * (grande ? 0.46 : 0.27), l * (grande ? 0.12 : 0.07));
      if (grande) {
        c.fillStyle = M.cobalto;
        c.translate(0, -l * 0.13);
        petalo(c, l * 0.23, l * 0.045);
      }
      c.restore();
    }
    cerchio(c, 0, 0, l * 0.085, M.ocra);
    cerchio(c, 0, 0, l * 0.035, M.notte);
  });
}

// ------------------------------------------------------------------ onde: le scaglie d'acqua delle stampe giapponesi

function onde(c, w, h) {
  const r = 36;
  const caso = dadi(7);
  let riga = 0;
  for (let y = -r * 0.2; y < h + r * 1.6; y += r * 0.5, riga++) {
    for (let x = riga % 2 ? -r : 0; x < w + r; x += r * 2) {
      const sole = caso() < 0.07;
      const anelli = sole
        ? [[1, '#f7ecd0'], [0.9, '#d8412f'], [0.62, '#f7ecd0'], [0.52, '#f4c552']]
        : [[1, '#f7ecd0'], [0.92, '#0e6f84'], [0.7, '#f7ecd0'], [0.63, '#1691a3'], [0.41, '#f7ecd0'], [0.34, '#5fc6c4']];
      for (const [quanto, colore] of anelli) cerchio(c, x, y, r * quanto, colore);
    }
  }
}

// ------------------------------------------------------------------ blocchi: prato, terra, pietra e qualche minerale

const TERRE = {
  terra: ['#8a5f3f', '#7a5236', '#96694a', '#6c472e'],
  pietra: ['#8b8f92', '#7c8083', '#999da0', '#6f7376'],
};
const MINERALI = ['#4fe3dc', '#ffd34d', '#ff4b33', '#3ddc6f'];
const GRANI = [[1, 2], [2, 2], [2, 3], [5, 1], [6, 1], [5, 2], [4, 5], [5, 5], [5, 6], [1, 6]];

function blocchi(c, w, h) {
  const p = 7;
  const lato = p * 8;
  const caso = dadi(21);
  ripeti(c, w, h, lato, () => {
    const tipo = caso();
    const pietra = tipo > 0.52;
    const prato = tipo < 0.24;
    const tinte = pietra ? TERRE.pietra : TERRE.terra;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const erba = prato && y < 2 + (caso() < 0.45 ? 1 : 0);
        c.fillStyle = erba ? ['#6fc33f', '#5fae35', '#82d350'][Math.floor(caso() * 3)] : tinte[Math.floor(caso() * 4)];
        c.fillRect(x * p, y * p, p + 0.5, p + 0.5);
      }
    }
    if (tipo > 0.8) {
      const colore = MINERALI[Math.floor(caso() * MINERALI.length)];
      for (const [x, y] of GRANI) {
        c.fillStyle = colore;
        c.fillRect(x * p, y * p, p, p);
        c.fillStyle = 'rgb(255 255 255 / .45)';
        c.fillRect(x * p, y * p, p, p / 3);
      }
    }
    c.strokeStyle = 'rgb(0 0 0 / .35)';
    c.lineWidth = 2;
    c.strokeRect(0, 0, lato, lato);
  });
}

// ------------------------------------------------------------------ terminale: codice che cade

function terminale(c, w, h) {
  const [cw, ch] = [15, 19];
  const caso = dadi(1337);
  const segni = '01<>{}[]()/\\=+*#$%&;:!?ABCDEF0101';
  c.fillStyle = '#021a0b';
  c.fillRect(0, 0, w, h);
  c.font = '700 16px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let x = cw / 2; x < w + cw; x += cw) {
    let testa = -Math.floor(caso() * 14);
    for (let riga = 0; riga * ch < h + ch; riga++) {
      if (riga > testa) testa += 5 + Math.floor(caso() * 16);
      const lontano = testa - riga;
      const segno = segni[Math.floor(caso() * segni.length)];
      c.fillStyle = lontano === 0 ? '#eafff1' : `rgb(60 240 127 / ${Math.max(0.16, 1 - lontano * 0.085)})`;
      c.fillText(segno, x, riga * ch + ch / 2);
    }
  }
}

// ------------------------------------------------------------------ filamento: il riempimento a nido d'ape di una stampa 3D

function filamento(c, w, h) {
  const r = 25;
  const passoX = r * Math.sqrt(3);
  const arcobaleno = c.createLinearGradient(0, 0, w * 0.7, h);
  ['#ff4d5e', '#ff9130', '#ffd23e', '#46d683', '#25c4dd', '#6d7cff', '#e465d8'].forEach((colore, i, tutti) => {
    arcobaleno.addColorStop(i / (tutti.length - 1), colore);
  });
  c.fillStyle = '#1b1c21';
  c.fillRect(0, 0, w, h);
  c.beginPath();
  let riga = 0;
  for (let y = 0; y < h + r * 2; y += r * 1.5, riga++) {
    for (let x = riga % 2 ? passoX / 2 : 0; x < w + passoX; x += passoX) {
      for (let i = 0; i <= 6; i++) {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        c[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a));
      }
    }
  }
  c.lineJoin = 'round';
  for (const [spesso, colore] of [[13, 'rgb(0 0 0 / .55)'], [9, arcobaleno], [2.5, 'rgb(255 255 255 / .42)']]) {
    c.lineWidth = spesso;
    c.strokeStyle = colore;
    c.stroke();
  }
}

// ------------------------------------------------------------------ gelato: la cialda, con le codette colorate

function gelato(c, w, h) {
  const l = 46;
  c.fillStyle = '#eeb566';
  c.fillRect(0, 0, w, h);
  for (const [spesso, colore, sposta] of [[9, '#c98635', 0], [3, '#ffdc9c', -4]]) {
    c.lineWidth = spesso;
    c.strokeStyle = colore;
    c.beginPath();
    for (let k = -h; k < w + h; k += l) {
      c.moveTo(k + sposta, 0);
      c.lineTo(k + h + sposta, h);
      c.moveTo(k + sposta, 0);
      c.lineTo(k - h + sposta, h);
    }
    c.stroke();
  }
  const caso = dadi(99);
  const tinte = ['#ff5c86', '#6cc04a', '#fff6d6', '#7b61d9', '#7a3b1d', '#35b5e0'];
  c.lineCap = 'round';
  c.lineWidth = 6;
  for (let i = 0; i < (w * h) / 1500; i++) {
    const [x, y, a] = [caso() * w, caso() * h, caso() * Math.PI];
    c.strokeStyle = tinte[Math.floor(caso() * tinte.length)];
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 13 * Math.cos(a), y + 13 * Math.sin(a));
    c.stroke();
  }
}

// ------------------------------------------------------------------ gatto: orme nel buio, e ogni tanto due occhi

function zampa(c, colore) {
  ovale(c, 0, 9, 13, 10.5, 0, colore);
  for (const [x, y, giro] of [[-15, -3, -0.5], [-5.5, -11, -0.15], [5.5, -11, 0.15], [15, -3, 0.5]]) {
    ovale(c, x, y, 5, 7, giro, colore);
  }
}
function occhi(c) {
  for (const verso of [-1, 1]) {
    c.save();
    c.translate(verso * 17, 0);
    c.rotate(verso * -0.22);
    ovale(c, 0, 0, 13, 9.5, 0, '#dcea4e');
    ovale(c, 0, 0, 9, 9, 0, '#f3ff8a');
    ovale(c, 0, 0, 2.6, 8.6, 0, '#0d0913');
    cerchio(c, 3.5, -3.5, 1.8, '#ffffff');
    c.restore();
  }
}
function gatto(c, w, h) {
  c.fillStyle = '#33254a';
  c.fillRect(0, 0, w, h);
  const caso = dadi(4);
  const l = 78;
  let riga = 0;
  for (let y = l * 0.45; y < h + l; y += l * 0.86, riga++) {
    for (let x = riga % 2 ? l * 0.9 : l * 0.4; x < w + l; x += l) {
      c.save();
      c.translate(x + (caso() - 0.5) * 10, y + (caso() - 0.5) * 10);
      if (caso() < 0.24) {
        occhi(c);
      } else {
        c.rotate(0.5 + (caso() - 0.5) * 0.7);
        zampa(c, caso() < 0.3 ? '#f79db4' : '#a98bd6');
      }
      c.restore();
    }
  }
}

export const TEMI = [
  { id: 'maiolica', nome: 'Maiolica', riposo: 0.13, dipingi: maiolica },
  { id: 'onde', nome: 'Onde', riposo: 0.15, dipingi: onde },
  { id: 'blocchi', nome: 'Blocchi', riposo: 0.22, dipingi: blocchi },
  { id: 'terminale', nome: 'Terminale', riposo: 0.22, dipingi: terminale },
  { id: 'filamento', nome: 'Filamento', riposo: 0.12, dipingi: filamento },
  { id: 'gelato', nome: 'Gelato', riposo: 0.3, dipingi: gelato },
  { id: 'gatto', nome: 'Gatto', riposo: 0.14, dipingi: gatto },
];
