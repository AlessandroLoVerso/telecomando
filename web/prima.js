// Gira prima che la pagina si disegni: senza, si vedrebbe un lampo del tema sbagliato a ogni apertura.
try {
  document.documentElement.dataset.tema = JSON.parse(localStorage.getItem('telecomando.tema')) || 'maiolica';
} catch {
  document.documentElement.dataset.tema = 'maiolica';
}
