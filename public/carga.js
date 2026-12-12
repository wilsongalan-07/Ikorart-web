/* Pantalla de carga de Ikorart (la flor). Va en un archivo propio, no dentro del HTML, para que la política
   de seguridad de la página pueda prohibir cualquier script en línea. Sus ajustes llegan en atributos data-:
   data-siempre (mostrarla en cada visita), data-esperar (evento que también hay que esperar), data-min, data-max. */
(function () {
  var s = document.currentScript, o = (s && s.dataset) || {};
  var d = document.documentElement, k = 'ikorart:carga';
  var siempre = o.siempre === '1', esperar = o.esperar || '', min0 = Number(o.min) || 1500, max = Number(o.max) || 3000;
  try { if (sessionStorage.getItem(k) && !siempre) return; sessionStorage.setItem(k, '1'); } catch (e) { return; }
  d.classList.add('ik-cargando');
  var t0 = Date.now(), r = matchMedia('(prefers-reduced-motion: reduce)').matches, min = r ? 500 : min0, hecho = false;
  var falta = esperar ? 2 : 1;
  function fin() {
    if (hecho) return; hecho = true;
    d.classList.add('ik-carga-sale');
    window.dispatchEvent(new Event('ik:listo'));
    setTimeout(function () { d.classList.remove('ik-cargando', 'ik-carga-sale'); var el = document.getElementById('ik-carga'); if (el) el.remove(); }, r ? 260 : 860);
  }
  function listo() { if (--falta > 0) return; setTimeout(fin, Math.max(0, min - (Date.now() - t0))); }
  if (esperar) addEventListener(esperar, listo, { once: true });
  if (document.readyState === 'complete') listo(); else addEventListener('load', listo);
  setTimeout(fin, max);
})();
