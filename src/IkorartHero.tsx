import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { WordFlower } from './WordFlower'
import { MARCA, waLink } from './ikorart.config'
import logoCrema from './assets/logo-crema.png'
import isotipoCrema from './assets/isotipo-crema.png'

gsap.registerPlugin(ScrollTrigger)

const FONT = '"Instrument Serif", "Times New Roman", serif'
const MORPH_WORD = 'ikorart'
const STORE_KEY = 'ikorart:dedicatorias'

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function readStored(): string[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string').slice(-24) : []
  } catch {
    return []
  }
}
function writeStored(list: string[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(-24)))
  } catch {
    /* almacenamiento no disponible: la dedicatoria vive solo en esta visita */
  }
}

export default function IkorartHero({ reduced }: { reduced: boolean }) {
  const trackRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const flowerRef = useRef<WordFlower | null>(null)

  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [count, setCount] = useState(0)
  const [draft, setDraft] = useState('')
  const [planted, setPlanted] = useState<string | null>(null)

  /* ------------------------------------------------------------ engine */
  useEffect(() => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return
    let disposed = false
    let flower: WordFlower
    try {
      flower = new WordFlower(canvas, { word: MORPH_WORD, font: FONT })
    } catch {
      setStatus('failed')
      return
    }
    flowerRef.current = flower

    // the words gather into the Ikorart isotipo; if it never loads they spell "ikorart"
    const mark = new Image()
    mark.src = isotipoCrema
    const markReady = mark.decode().then(
      () => { if (!disposed) flower.setShape(mark) },
      () => {},
    )

    const ready = Promise.race([
      Promise.all([
        document.fonts.load(`16px ${FONT}`),
        document.fonts.load(`italic 100px ${FONT}`),
        markReady,
      ]),
      new Promise((r) => setTimeout(r, 2500)), // never block on fonts or the mark
    ])

    let ro: ResizeObserver | null = null
    let io: IntersectionObserver | null = null
    let inView = true
    const onVis = () => (document.hidden || !inView ? flower.pause() : flower.play())

    ready.then(() => {
      if (disposed) return
      flower.resize(stage.clientWidth, stage.clientHeight)
      readStored().forEach((m) => flower.plant(m, { x: stage.clientWidth * 0.5, y: stage.clientHeight * 1.1 }))
      setCount(flower.count)
      setStatus('ready')
      ro = new ResizeObserver(() => flower.resize(stage.clientWidth, stage.clientHeight))
      ro.observe(stage)
      io = new IntersectionObserver(([e]) => {
        inView = e.isIntersecting
        onVis()
      })
      if (trackRef.current) io.observe(trackRef.current)
      document.addEventListener('visibilitychange', onVis)
      flower.play()
    })

    return () => {
      disposed = true
      ro?.disconnect()
      io?.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      flower.dispose()
      flowerRef.current = null
    }
  }, [])

  useEffect(() => {
    flowerRef.current?.setStatic(reduced)
  }, [reduced, status])

  /* ----------------------------------------------------------- pointer */
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || status !== 'ready') return
    const local = (e: PointerEvent) => {
      const r = stage.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const isUi = (e: PointerEvent) => !!(e.target as HTMLElement).closest('input, button, form, a')
    const move = (e: PointerEvent) => {
      if (isUi(e)) return flowerRef.current?.setPointer(0, 0, false)
      const p = local(e)
      flowerRef.current?.setPointer(p.x, p.y, e.pointerType === 'mouse' || e.buttons > 0)
    }
    const down = (e: PointerEvent) => {
      if (isUi(e)) return
      const p = local(e)
      flowerRef.current?.burst(p.x, p.y)
      flowerRef.current?.setPointer(p.x, p.y, true)
    }
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') flowerRef.current?.setPointer(0, 0, false)
    }
    const leave = () => flowerRef.current?.setPointer(0, 0, false)
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerdown', down)
    stage.addEventListener('pointerup', up)
    stage.addEventListener('pointercancel', leave)
    stage.addEventListener('pointerleave', leave)
    return () => {
      stage.removeEventListener('pointermove', move)
      stage.removeEventListener('pointerdown', down)
      stage.removeEventListener('pointerup', up)
      stage.removeEventListener('pointercancel', leave)
      stage.removeEventListener('pointerleave', leave)
    }
  }, [status])

  /* ------------------------------------------------- intro + scroll story */
  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track) return
    const ctx = gsap.context(() => {
      if (!reduced) {
        gsap.timeline({ defaults: { ease: 'expo.out' }, delay: 0.2 })
          .from('.rs-head .li', { yPercent: 110, duration: 1.6, stagger: 0.1 }, 0.1)
          .from('.rs-kicker, .ik-cta, .rs-count__n, .rs-form, .rs-hint__in', { opacity: 0, y: 10, duration: 1.2, stagger: 0.08 }, 0.8)
      }

      const story = { p: 0 }
      const apply = (p: number) => {
        flowerRef.current?.setState({
          bloom: 0.5 + 0.5 * smooth(0.02, 0.42, p),
          scatter: smooth(0.4, 0.6, p),
          morph: smooth(0.56, 0.92, p),
        })
      }
      const tl = gsap.timeline({ paused: true, defaults: { ease: 'none' } })
      tl.to(story, { p: 1, duration: 1, onUpdate: () => apply(story.p) }, 0)
        .to('.rs-hint', { opacity: 0, duration: 0.05 }, 0)
        .to('.rs-head', { autoAlpha: 0, y: -30, duration: 0.12 }, 0.38)
        .to('.rs-count', { opacity: 0, duration: 0.08 }, 0.5)
        .fromTo('.rs-outro', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.08 }, 0.88)

      ScrollTrigger.create({
        trigger: track,
        start: 'top top',
        end: 'bottom bottom',
        animation: reduced ? undefined : tl,
        scrub: reduced ? false : 0.8,
        onUpdate(self) {
          if (reduced) {
            const p = self.progress > 0.55 ? 1 : self.progress > 0.25 ? 0.42 : 0
            tl.progress(p)
          }
        },
      })
      apply(0)
    }, stageRef)
    return () => ctx.revert()
  }, [reduced])

  /* ---------------------------------------------------------- planting */
  const onPlant = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    const flower = flowerRef.current
    const stage = stageRef.current
    if (!text) { inputRef.current?.focus(); return }
    if (!flower || !stage) return
    const ir = inputRef.current?.getBoundingClientRect()
    const sr = stage.getBoundingClientRect()
    flower.plant(text, ir ? { x: ir.left - sr.left + 40, y: ir.top - sr.top } : { x: sr.width / 2, y: sr.height })
    writeStored([...readStored(), text.slice(0, 40)])
    setCount(flower.count)
    setPlanted(text.slice(0, 40))
    setDraft('')
  }

  useEffect(() => {
    if (!planted) return
    const t = setTimeout(() => setPlanted(null), 3200)
    return () => clearTimeout(t)
  }, [planted])

  return (
    <section ref={trackRef} className="rs-track" data-status={status} aria-label="Ikorart — una flor hecha de palabras">
      <div ref={stageRef} className="rs-stage">
        <div className="rs-bg" aria-hidden="true">
          <span className="rs-blob rs-blob--a" />
          <span className="rs-blob rs-blob--b" />
          <span className="rs-blob rs-blob--c" />
          <span className="rs-blob rs-blob--d" />
        </div>

        <canvas ref={canvasRef} className="rs-canvas" aria-hidden="true" />
        <div className="rs-grain" aria-hidden="true" />


        <div className="rs-kicker">
          <img src={logoCrema} alt={`${MARCA.nombre} — ${MARCA.lema}`} width={1200} height={379} />
        </div>

        <div className="rs-head">
          <h1>
            <span className="ln"><span className="li">Flores que</span></span>
            <span className="ln"><span className="li">dicen lo que</span></span>
            <span className="ln"><span className="li"><em>sientes.</em></span></span>
          </h1>
          <div className="ik-cta">
            <a className="ik-btn ik-btn--solid" href={waLink('Hola Ikorart, quiero pedir unas flores.')} target="_blank" rel="noopener">
              Pedir por WhatsApp <span aria-hidden="true">↗</span>
            </a>
            <a className="ik-btn" href="#arreglos">
              Ver arreglos <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>

        <p className="rs-count" aria-live="polite">
          <span className="rs-count__n">{String(count).padStart(4, '0')}</span>
          <span>palabras en flor</span>
        </p>

        <div className="rs-outro">
          <p>Cada palabra aquí es algo que alguien quiso decir con flores.</p>
          <p className="rs-outro__sub">Sigue bajando y elige cómo decirlo tú.</p>
        </div>

        <div className="rs-hint" aria-hidden="true">
          <span className="rs-hint__in">Desliza para florecer</span>
        </div>

        {status !== 'failed' && (
          <form className="rs-form" onSubmit={onPlant}>
            <label htmlFor="rs-memory" className="rs-form__label">
              {planted ? <>Sembrada: <em>“{planted}”</em></> : 'Siembra una dedicatoria'}
            </label>
            <div className="rs-form__row">
              <input
                id="rs-memory"
                ref={inputRef}
                value={draft}
                maxLength={40}
                autoComplete="off"
                placeholder="ej. te quiero bonito"
                onChange={(e) => setDraft(e.target.value)}
                disabled={status !== 'ready'}
              />
              <button type="submit" className={draft.trim() ? 'is-ready' : ''} disabled={status !== 'ready'} aria-label="Sembrar dedicatoria">
                Sembrar <span aria-hidden="true">✿</span>
              </button>
            </div>
          </form>
        )}

        {status === 'failed' && (
          <p className="rs-error">Este navegador no puede dibujar la flor de palabras. La página se lee igual de arriba abajo.</p>
        )}
      </div>
    </section>
  )
}
