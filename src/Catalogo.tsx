import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CATEGORIAS, MARCA, SERVICIOS, horarioTexto, precio, waLink, type Categoria, type Ramo } from './ikorart.config'
import { fechaTasa, useTasa } from './tasa'
import { AVISO_ANTICIPACION, EnBs, Flecha, FotoRamo, abrirWhatsApp, minimoISO } from './comun'
import { ENTREGA_INICIAL, ElegirPago, Entrega, Tarjeta, Total, extraEntrega, mensajeComanda, type Entrega as TEntrega } from './pedido'
import { Pagina, urlDe, useLenisPagina } from './sitio'
import { ULTIMO_RAMO, useRamos } from './ramos'
import { registrar } from './metricas'

const HASH = '#ramo-'
const enlaceRamo = (r: Ramo) => `${location.origin}${location.pathname}${HASH}${r.id}`

/* ------------------------------------------------------------ colección */
function Coleccion({ ramos, onPedir }: { ramos: Ramo[]; onPedir: (r: Ramo) => void }) {
  const { tasa } = useTasa()
  const [filtro, setFiltro] = useState<Categoria | 'Todos'>('Todos')
  const lista = filtro === 'Todos' ? ramos : ramos.filter((r) => r.categoria === filtro)
  return (
    <section id="coleccion" className="ik-sec" aria-labelledby="coleccion-t">
      <div className="ik-intro">
        <h1 id="coleccion-t">El catálogo</h1>
        <div className="ik-intro__txt">
          <p>
            Ramos armados a mano en {MARCA.ciudad}, con flores frescas y follaje complementario, en el color
            que prefieras. Elige tu modelo y te confirmamos la disponibilidad por WhatsApp.
          </p>
          <p className="ik-intro__hora">
            Atendemos de {horarioTexto} · {AVISO_ANTICIPACION}
          </p>
          <p className="ik-intro__tasa">
            {tasa
              ? <>Precios en dólares, con su equivalente en bolívares a tasa euro BCV del {fechaTasa(tasa)}.</>
              : <>Precios en dólares. El equivalente en bolívares aparece al cargar la tasa del BCV.</>}
          </p>
        </div>
      </div>

      <div className="ik-filtros" role="group" aria-label="Filtrar por flor">
        {(['Todos', ...CATEGORIAS] as const).map((c) => (
          <button key={c} type="button" className="ik-filtro" aria-pressed={filtro === c} onClick={() => setFiltro(c)}>
            {c}
            <span className="ik-filtro__n">{c === 'Todos' ? ramos.length : ramos.filter((r) => r.categoria === c).length}</span>
          </button>
        ))}
      </div>

      <ul key={filtro} className="ik-cards ik-cascada">
        {lista.map((r, i) => (
          <li key={r.id} className="ik-card">
            <button type="button" className="ik-card__art" onClick={() => onPedir(r)} aria-label={`Ver ${r.nombre}, ${precio(r.precio)}`}>
              <FotoRamo r={r} eager={i < 3} sizes="(max-width: 560px) 100vw, (max-width: 1080px) 50vw, 33vw" />
              <span className="ik-card__price">{precio(r.precio)}</span>
              {r.disponible === false && <span className="ik-card__agotado">Agotado por ahora</span>}
            </button>
            <div className="ik-card__row">
              <h2>{r.nombre}</h2>
            </div>
            <div className="ik-card__row ik-card__row--sub">
              <p className="ik-card__k">{r.flores}</p>
              <EnBs usd={r.precio} className="ik-card__bs" />
            </div>
            <button type="button" className="ik-link" onClick={() => onPedir(r)}>
              Pedir este ramo <Flecha dir="e" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ------------------------------------------------------------ encargos */
const ENCARGOS: { nombre: string; texto: string }[] = [
  { nombre: SERVICIOS[0], texto: 'Rosas y flores mixtas en caja, listas para regalar.' },
  { nombre: SERVICIOS[1], texto: 'Ramos de novia, centros de mesa y flores para el evento.' },
  { nombre: SERVICIOS[2], texto: 'Cumpleaños, aniversarios, San Valentín y Día de la Madre.' },
  { nombre: 'Personalizado', texto: 'Cuéntanos la idea, el color y la ocasión, y lo armamos contigo.' },
]

function Encargos() {
  return (
    <section id="encargos" className="ik-sec ik-encargos" aria-labelledby="encargos-t">
      <div className="ik-encargos__head">
        <h2 id="encargos-t" className="ik-h2">Por encargo</h2>
        <p className="ik-lead">Para regalos y fechas que se planean con tiempo. Escríbenos y te enviamos opciones y precio.</p>
      </div>
      <ul className="ik-lista">
        {ENCARGOS.map((e) => (
          <li key={e.nombre}>
            <a href={waLink(`Hola Ikorart, quiero cotizar: ${e.nombre}.`)} target="_blank" rel="noopener"
              onClick={() => registrar('whatsapp', { desde: 'encargo', encargo: e.nombre })}>
              <span className="ik-lista__n">{e.nombre}</span>
              <span className="ik-lista__t">{e.texto}</span>
              <span className="ik-lista__a">Cotizar <Flecha /></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
/* ------------------------------------------------- arrastrar para cerrar */
function useArrastre(ref: React.RefObject<HTMLDialogElement | null>) {
  const estado = useRef({ y0: 0, t0: 0, dy: 0, id: -1, activo: false, movido: false })
  useEffect(() => {
    const d = ref.current
    if (!d) return
    const mover = (e: PointerEvent) => {
      const s = estado.current
      if (!s.activo || e.pointerId !== s.id) return
      const dy = e.clientY - s.y0
      if (!s.movido) {
        if (Math.abs(dy) < 6) return
        if (dy < 0 && d.scrollTop > 0) { s.activo = false; return }
        s.movido = true
        d.classList.add('is-arrastrando')
      }
      s.dy = dy > 0 ? dy : -Math.pow(-dy, 0.6) // hacia arriba, con resistencia
      d.style.transform = `translateY(${s.dy}px)`
      if (e.cancelable) e.preventDefault()
    }
    const soltar = (e: PointerEvent) => {
      const s = estado.current
      if (!s.activo || e.pointerId !== s.id) return
      s.activo = false
      if (!s.movido) return
      d.classList.remove('is-arrastrando')
      const v = s.dy / Math.max(1, performance.now() - s.t0)
      if (s.dy > 130 || v > 0.5) {
        d.style.transition = 'transform 0.22s cubic-bezier(0.32, 0.72, 0, 1)'
        d.style.transform = 'translateY(100%)'
        window.setTimeout(() => { d.close(); d.style.transition = ''; d.style.transform = '' }, 220)
      } else {
        d.style.transition = 'transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)'
        d.style.transform = ''
        window.setTimeout(() => { d.style.transition = '' }, 300)
      }
    }
    // también se arrastra desde el contenido cuando la ficha está arriba del todo (solo con el dedo)
    const desdeContenido = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || d.scrollTop > 0 || !matchMedia('(max-width: 700px)').matches) return
      if ((e.target as HTMLElement).closest('input, textarea, select, .ik-zonas')) return
      empezar(e)
    }
    const empezar = (e: PointerEvent) => {
      const s = estado.current
      if (s.activo) return // un solo dedo
      Object.assign(s, { y0: e.clientY, t0: performance.now(), dy: 0, id: e.pointerId, activo: true, movido: false })
    }
    d.addEventListener('pointerdown', desdeContenido)
    window.addEventListener('pointermove', mover, { passive: false })
    window.addEventListener('pointerup', soltar)
    window.addEventListener('pointercancel', soltar)
    fnEmpezar.current = empezar
    return () => {
      d.removeEventListener('pointerdown', desdeContenido)
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
      window.removeEventListener('pointercancel', soltar)
    }
  }, [ref])
  const fnEmpezar = useRef<(e: PointerEvent) => void>(() => {})
  return { empezar: (e: React.PointerEvent) => { if (matchMedia('(max-width: 700px)').matches) fnEmpezar.current(e.nativeEvent) } }
}

/* ------------------------------------------------------- ficha del ramo */
function FichaRamo({ ramo, onClose }: { ramo: Ramo | null; onClose: () => void }) {
  const { tasa } = useTasa()
  const ref = useRef<HTMLDialogElement>(null)
  const [fecha, setFecha] = useState('')
  const [color, setColor] = useState('')
  const [tarjeta, setTarjeta] = useState('')
  const [nombre, setNombre] = useState('')
  const [pago, setPago] = useState('bolivares')
  const [falta, setFalta] = useState('')
  const [entrega, setEntrega] = useState<TEntrega>(ENTREGA_INICIAL)
  const [shown, setShown] = useState<Ramo | null>(ramo)

  const cierre = useRef<number | undefined>(undefined)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    window.clearTimeout(cierre.current)
    d.classList.remove('is-closing')
    if (ramo) {
      setShown(ramo)
      setFecha('')
      setColor('')
      setTarjeta('')
      setFalta('')
      setEntrega(ENTREGA_INICIAL)
      if (!d.open) d.showModal()
    } else if (d.open) {
      // salida más corta que la entrada; sin movimiento, se cierra al instante
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) d.close()
      else {
        d.classList.add('is-closing')
        cierre.current = window.setTimeout(() => {
          d.classList.remove('is-closing')
          d.close()
        }, 240)
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ramo?.id])
  // si el panel cambió el ramo (precio, agotado) mientras la ficha está abierta, se actualiza
  useEffect(() => { if (ramo) setShown(ramo) }, [ramo])

  // en el teléfono la ficha se cierra arrastrándola hacia abajo: sigue al dedo y decide por distancia o velocidad
  const arrastre = useArrastre(ref)

  const [compartido, setCompartido] = useState(false)
  const compartir = async () => {
    if (!shown) return
    const url = enlaceRamo(shown)
    registrar('compartir', { ramo: shown.nombre })
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: `${shown.nombre} · ${MARCA.nombre}`, text: `${shown.nombre}: ${shown.flores}, ${precio(shown.precio)}`, url })
        return
      }
      await navigator.clipboard.writeText(url)
      setCompartido(true)
      window.setTimeout(() => setCompartido(false), 1800)
    } catch { /* cancelado o sin permiso: no pasa nada */ }
  }

  const pedir = (e: FormEvent) => {
    e.preventDefault()
    if (!shown) return
    // delivery sin zona: se pide antes de abrir WhatsApp
    if (entrega.modo === 'delivery' && !entrega.zona && !entrega.cotizar) {
      setFalta('Elige tu zona de delivery o pide la cotización especial.')
      ref.current?.querySelector<HTMLInputElement>('.ik-entrega__buscar input')?.focus()
      return
    }
    setFalta('')
    const total = shown.precio + extraEntrega(entrega)
    const texto = mensajeComanda({
      ramo: { nombre: shown.nombre, flores: shown.flores, precio: shown.precio },
      color, entrega, fecha, tarjeta, nombre, pago, tasa,
    })
    registrar('pedido', {
      desde: 'ficha', ramo: shown.nombre, total, entrega: entrega.modo, zona: entrega.zona ?? (entrega.cotizar ? 'cotizar' : null),
      tarjeta: Boolean(tarjeta.trim()), pago,
    })
    abrirWhatsApp(texto)
    onClose()
  }

  return (
    <dialog
      ref={ref}
      className="ik-ficha"
      aria-labelledby="ficha-t"
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      data-lenis-prevent
    >
      {shown && (
        <form className="ik-ficha__in" onSubmit={pedir}>
          <div className="ik-ficha__asa" onPointerDown={arrastre.empezar} aria-hidden="true"><span /></div>
          <button type="button" className="ik-ficha__x" onClick={onClose} aria-label="Cerrar">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
          </button>
          <header className="ik-ficha__cabeza">
            <div className="ik-ficha__ventana"><FotoRamo r={shown} className="ik-ficha__img" eager /></div>
            <h2 id="ficha-t">{shown.nombre}</h2>
            <p className="ik-ficha__k">{shown.flores}</p>
            <p className="ik-ficha__desc">{shown.descripcion}</p>
            <div className="ik-ficha__price">
              <p>{precio(shown.precio)}</p>
              <EnBs usd={shown.precio} className="ik-ficha__bs" conFecha />
            </div>
            <button type="button" className="ik-ficha__share" onClick={compartir}>
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6.5 9.5l3-3M7 4.6l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L10.7 8.3M9 11.4l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7L5.3 7.7" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
              <span aria-live="polite">{compartido ? 'Enlace copiado' : 'Compartir este ramo'}</span>
            </button>
          </header>
          <div className="ik-ficha__body">
            {shown.disponible === false && (
              <p className="ik-aviso ik-aviso--agotado">Este ramo está agotado por ahora. Escríbenos y te decimos cuándo vuelve o te proponemos uno parecido.</p>
            )}
            <Entrega value={entrega} onChange={setEntrega} />
            <div className="ik-ficha__fields">
              <label>
                <span>Fecha de entrega <i>(opcional)</i></span>
                <input type="date" value={fecha} min={minimoISO()} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label>
                <span>Color de preferencia <i>(opcional)</i></span>
                <input value={color} onChange={(e) => setColor(e.target.value)} placeholder="ej. rojo" maxLength={40} />
              </label>
            </div>
            <p className="ik-aviso">{AVISO_ANTICIPACION} Horario: {horarioTexto}</p>
            <Tarjeta value={tarjeta} onChange={setTarjeta} />
            <div className="ik-ficha__fields ik-ficha__fields--1">
              <label>
                <span>Pedido a nombre de</span>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Tu nombre y apellido" autoComplete="name" maxLength={60} required />
              </label>
            </div>
            <ElegirPago value={pago} onChange={setPago} />
            <Total base={shown.precio} entrega={entrega} />
            {falta && <p className="ik-aviso ik-aviso--agotado" role="alert">{falta}</p>}
            <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide ik-btn--oro">
              Pedir por WhatsApp <Flecha />
            </button>
            <p className="ik-ficha__hint">
              Te confirmamos disponibilidad y forma de pago por WhatsApp. <a href={urlDe('pagos')}>Ver formas de pago</a>
            </p>
          </div>
        </form>
      )}
    </dialog>
  )
}
/* ----------------------------------------------------------------- página */
function Contenido() {
  const ramos = useRamos()
  const lenis = useLenisPagina()
  const [ficha, setFicha] = useState<Ramo | null>(null)
  const abrirFicha = (r: Ramo, desdeEnlace = false) => {
    setFicha(r)
    try { sessionStorage.setItem(ULTIMO_RAMO, r.nombre) } catch { /* nada */ }
    history.replaceState(null, '', `${HASH}${r.id}`)
    registrar('ramo', { ramo: r.nombre, precio: r.precio, ...(desdeEnlace ? { desde: 'enlace' } : {}) })
  }
  const cerrarFicha = () => {
    setFicha(null)
    if (location.hash.startsWith(HASH)) history.replaceState(null, '', location.pathname + location.search)
  }

  // enlace directo: /catalogo#ramo-terciopelo abre ese ramo
  const abierto = useRef(false)
  useEffect(() => {
    const abrirDesdeHash = () => {
      if (!location.hash.startsWith(HASH)) return
      const r = ramos.find((x) => x.id === decodeURIComponent(location.hash.slice(HASH.length)))
      if (r) { abierto.current = true; abrirFicha(r, true) }
    }
    if (!abierto.current) abrirDesdeHash()
    window.addEventListener('hashchange', abrirDesdeHash)
    return () => window.removeEventListener('hashchange', abrirDesdeHash)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ramos])

  // la página no se desplaza detrás de la ficha abierta
  useEffect(() => {
    const l = lenis?.current
    if (ficha) l?.stop()
    else l?.start()
  }, [ficha, lenis])

  return (
    <>
      <Coleccion ramos={ramos} onPedir={(r) => abrirFicha(r)} />
      <Encargos />
      <FichaRamo ramo={ficha && (ramos.find((r) => r.id === ficha.id) ?? ficha)} onClose={cerrarFicha} />
    </>
  )
}

export default function Catalogo() {
  return (
    <Pagina id="catalogo" conTasa>
      <Contenido />
    </Pagina>
  )
}
