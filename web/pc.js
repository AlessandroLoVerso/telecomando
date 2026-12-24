import { pavimento } from '/pavimento.js';
import { TEMI } from '/temi.js';

const $ = (s) => document.querySelector(s);
const luci = pavimento($('#pavimento'), TEMI[0]);
addEventListener('pointermove', (e) => luci.luce(e.clientX, e.clientY));

let ultimoQr = null, ultimoCodice = '', chiuso = false;

function mostra(s) {
  if (s.qr !== ultimoQr) { ultimoQr = s.qr; $('#qr').innerHTML = s.qr ?? ''; }
  if (s.codice !== ultimoCodice) {
    ultimoCodice = s.codice;
    $('#codice').replaceChildren(...[...s.codice].map((c) => Object.assign(document.createElement('span'), { textContent: c })));
  }
  const spento = !s.indirizzo;
  $('#passi').hidden = spento;
  $('#problema').hidden = !spento;
  $('#problema').textContent = 'Tailscale è spento su questo PC, quindi il telefono non può arrivarci. Accendilo e il QR comparirà qui, oppure attiva il Wi-Fi di casa qui sotto.';
  const n = s.telefoni.length;
  $('#telefoni').classList.toggle('si', n > 0);
  $('#telefoni').textContent = n ? `${s.telefoni.join(', ')}: ${n > 1 ? 'collegati' : 'collegato'} a ${s.pc}${s.guarda ? ', e lo schermo si vede da lì' : ''}` : 'Nessun telefono collegato';
  $('#avvio').checked = s.avvio;
  $('#avvio').disabled = !s.avvio_possibile;
  $('#avvio-nota').textContent = s.avvio_possibile
    ? 'Se poi sposti la cartella del telecomando, riattivalo da qui.'
    : 'Si può attivare solo avviando il telecomando con un doppio clic su «Avvia telecomando».';
  $('#lan').checked = s.lan;
}

async function aggiorna() {
  if (chiuso) return;
  try {
    mostra(await (await fetch('/api/pc')).json());
  } catch {
    $('#telefoni').classList.remove('si');
    $('#telefoni').textContent = 'Il telecomando è chiuso. Riaprilo con «Avvia telecomando».';
  }
}
async function comando(c) {
  await fetch(`/api/pc/${c}`, { method: 'POST', headers: { 'X-Telecomando': '1' } });
  await aggiorna();
}

$('#avvio').addEventListener('change', (e) => comando(`avvio/${Number(e.target.checked)}`));
$('#lan').addEventListener('change', (e) => comando(`lan/${Number(e.target.checked)}`));
$('#nuovo').addEventListener('click', () => {
  if (confirm('Cambiare codice? I telefoni collegati si staccano e devono inquadrare il QR nuovo.')) comando('codice');
});
$('#spegni').addEventListener('click', async () => {
  await comando('spegni');
  chiuso = true;
  $('#telefoni').classList.remove('si');
  $('#telefoni').textContent = 'Telecomando chiuso. Puoi chiudere questa scheda.';
});

aggiorna();
setInterval(aggiorna, 1500);
