// Il pavimento sotto il touchpad: al buio si intuisce appena, si accende dove passano le dita.

const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Disegna un tema dentro un <canvas>, tutto acceso. `scala` rimpicciolisce il disegno per le anteprime. */
export function anteprima(canvas, tema, scala = 1) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const densita = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * densita);
  canvas.height = Math.round(height * densita);
  const c = canvas.getContext('2d');
  c.scale(densita * scala, densita * scala);
  tema.dipingi(c, width / scala, height / scala);
}

/** Collega il pavimento a un <canvas>. Restituisce { luce(x, y), onda(x, y, colore), cambia(tema) }. */
export function pavimento(canvas, temaIniziale) {
  const schermo = canvas.getContext('2d');
  const disegno = document.createElement('canvas');
  const maschera = document.createElement('canvas');
  const luci = maschera.getContext('2d');
  const RIDOTTA = 4; // la maschera è sfumata: basta a un quarto di risoluzione
  let tema = temaIniziale;
  let onde = [];
  let energia = 0;
  let acceso = false;
  let densita = 1;

  function misura() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    densita = Math.min(devicePixelRatio || 1, 2);
    for (const [tela, scala] of [[canvas, densita], [disegno, densita], [maschera, 1 / RIDOTTA]]) {
      tela.width = Math.max(1, Math.round(width * scala));
      tela.height = Math.max(1, Math.round(height * scala));
    }
    const c = disegno.getContext('2d');
    c.scale(densita, densita);
    tema.dipingi(c, width, height);
    dipingi();
  }

  function dipingi() {
    schermo.setTransform(1, 0, 0, 1, 0, 0);
    schermo.globalCompositeOperation = 'source-over';
    schermo.globalAlpha = 1;
    schermo.clearRect(0, 0, canvas.width, canvas.height);
    schermo.drawImage(maschera, 0, 0, canvas.width, canvas.height);
    schermo.globalCompositeOperation = 'source-in';
    schermo.drawImage(disegno, 0, 0);
    schermo.globalCompositeOperation = 'destination-over';
    schermo.globalAlpha = tema.riposo;
    schermo.drawImage(disegno, 0, 0);
    schermo.globalCompositeOperation = 'source-over';
    schermo.setTransform(densita, 0, 0, densita, 0, 0);
    for (const o of onde) {
      const p = o.eta / o.durata;
      schermo.globalAlpha = 1 - p;
      schermo.strokeStyle = o.colore;
      schermo.lineWidth = 5 * (1 - p) + 1;
      schermo.beginPath();
      schermo.arc(o.x, o.y, 14 + 46 * (1 - (1 - p) ** 3), 0, Math.PI * 2);
      schermo.stroke();
    }
    schermo.globalAlpha = 1;
  }

  let prima = 0;
  function fotogramma(ora) {
    const passo = Math.min(50, ora - prima || 16);
    prima = ora;
    energia *= 0.94 ** (passo / 16);
    luci.globalCompositeOperation = 'destination-out';
    luci.fillStyle = `rgb(0 0 0 / ${Math.min(1, 0.055 * (passo / 16))})`;
    luci.fillRect(0, 0, maschera.width, maschera.height);
    onde = onde.filter((o) => (o.eta += passo) < o.durata);
    if (energia < 0.004 && !onde.length) {
      // La dissolvenza a 8 bit non arriva mai a zero esatto: si pulisce qui.
      luci.clearRect(0, 0, maschera.width, maschera.height);
      acceso = false;
    }
    dipingi();
    if (acceso) requestAnimationFrame(fotogramma);
  }

  function sveglia() {
    energia = 1;
    if (!acceso) {
      acceso = true;
      prima = performance.now();
      requestAnimationFrame(fotogramma);
    }
  }

  new ResizeObserver(misura).observe(canvas);

  return {
    cambia(nuovo) {
      tema = nuovo;
      misura();
    },
    luce(x, y) {
      if (calmo) return;
      const raggio = 92 / RIDOTTA;
      const [cx, cy] = [x / RIDOTTA, y / RIDOTTA];
      const sfumatura = luci.createRadialGradient(cx, cy, 0, cx, cy, raggio);
      sfumatura.addColorStop(0, 'rgb(255 255 255 / .42)');
      sfumatura.addColorStop(1, 'rgb(255 255 255 / 0)');
      luci.globalCompositeOperation = 'source-over';
      luci.fillStyle = sfumatura;
      luci.fillRect(cx - raggio, cy - raggio, raggio * 2, raggio * 2);
      sveglia();
    },
    onda(x, y, colore) {
      onde.push({ x, y, colore, eta: 0, durata: calmo ? 160 : 420 });
      sveglia();
    },
  };
}
