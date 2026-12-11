/**
 * La pantalla de carga de Ikorart (el isotipo que se abre como una flor) usada dentro de una página,
 * por ejemplo al iniciar sesión en «Mi cuenta». Los estilos los pone vite.config.ts en cada página pública.
 * Se cierra cuando la página avisa con avisarLista(), con un mínimo para que la flor alcance a abrirse.
 */
import isotipo from './assets/isotipo-carga.webp'

const LISTA = 'ik:cuenta-lista'

/** La página ya tiene sus datos: cierra la pantalla de carga (la inicial o la de mostrarCarga). */
export const avisarLista = () => window.dispatchEvent(new Event(LISTA))

export function mostrarCarga(frase: string, { min = 1300, max = 5000 } = {}) {
  const d = document.documentElement
  if (d.classList.contains('ik-cargando')) return // ya hay una abierta
  document.getElementById('ik-carga')?.remove()

  const el = document.createElement('div')
  el.id = 'ik-carga'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = `<div class="ikc-in"><div class="ikc-flor"><svg class="ikc-aro" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" /></svg>`
    + `<img alt="" width="220" height="216" /></div><p class="ikc-frase"></p><p class="ikc-marca">Ikorart · Estudio floral</p></div>`
  el.querySelector('img')!.src = isotipo
  const p = el.querySelector('.ikc-frase')!
  ;[...frase].forEach((c, i) => {
    if (c === ' ') { p.append(' '); return }
    const s = document.createElement('span')
    s.style.setProperty('--i', String(i))
    s.textContent = c
    p.append(s)
  })
  for (let i = 0; i < 3; i++) { const b = document.createElement('b'); b.textContent = '.'; p.append(b) }
  document.body.prepend(el)
  d.classList.add('ik-cargando')

  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches
  const t0 = Date.now()
  let hecho = false
  const fin = () => {
    if (hecho) return
    hecho = true
    window.removeEventListener(LISTA, listo)
    d.classList.add('ik-carga-sale')
    window.dispatchEvent(new Event('ik:listo'))
    setTimeout(() => { d.classList.remove('ik-cargando', 'ik-carga-sale'); el.remove() }, reducido ? 260 : 860)
  }
  const listo = () => { setTimeout(fin, Math.max(0, (reducido ? 400 : min) - (Date.now() - t0))) }
  window.addEventListener(LISTA, listo)
  setTimeout(fin, max)
}
