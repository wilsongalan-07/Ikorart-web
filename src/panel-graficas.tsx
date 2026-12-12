/* Gráficas del panel (una serie cada una), compartidas por Métricas y Negocio. */
import { useRef, useState, type ReactNode } from 'react'

const fmtNum = (n: number) => n.toLocaleString('es-VE')
const fmtPct = (n: number) => `${(n * 100).toLocaleString('es-VE', { maximumFractionDigits: 1 })} %`
const fmtDia = (iso: string) => {
  const [, m, d] = iso.split('-')
  return `${d}/${m}`
}

/* ---------------------------------------------------------------- gráficas */
/** Visitas por día: una línea (una sola serie, sin leyenda) con cruz y globo al pasar el cursor. */
export function LineaDias({ puntos, nombre = 'visitas', formato = fmtNum }: { puntos: { dia: string; v: number }[]; nombre?: string; formato?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const W = 720, H = 220, L = 36, R = 16, T = 16, B = 28
  const max = Math.max(4, ...puntos.map((p) => p.v))
  const paso = max <= 10 ? Math.ceil(max / 4) : Math.ceil(max / 4 / 5) * 5
  const top = paso * 4
  const x = (i: number) => L + (puntos.length <= 1 ? 0 : (i * (W - L - R)) / (puntos.length - 1))
  const y = (v: number) => T + (H - T - B) * (1 - v / top)
  const d = puntos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const area = puntos.length ? `${d}L${x(puntos.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : ''
  const cadaEtiqueta = Math.max(1, Math.ceil(puntos.length / 8))
  const ultimo = puntos.length - 1

  const mover = (e: React.PointerEvent) => {
    const r = svg.current?.getBoundingClientRect()
    if (!r || !puntos.length) return
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - L) / (W - L - R)) * (puntos.length - 1))
    setHover(Math.min(ultimo, Math.max(0, i)))
  }
  const h = hover != null ? puntos[hover] : null

  return (
    <div className="pn-chart">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${nombre} por día`} onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(k * paso)} y2={y(k * paso)} className="pn-grid" />
            <text x={L - 8} y={y(k * paso) + 4} className="pn-tick" textAnchor="end">{fmtNum(k * paso)}</text>
          </g>
        ))}
        {puntos.map((p, i) => ((i % cadaEtiqueta === 0 && ultimo - i >= cadaEtiqueta * 0.6) || i === ultimo) && (
          <text key={p.dia} x={x(i)} y={H - 8} className="pn-tick" textAnchor={i === 0 ? 'start' : i === ultimo ? 'end' : 'middle'}>{fmtDia(p.dia)}</text>
        ))}
        <path d={area} className="pn-area" />
        <path d={d} className="pn-line" />
        {ultimo >= 0 && (
          <>
            <circle cx={x(ultimo)} cy={y(puntos[ultimo].v)} r={4} className="pn-dot" />
            <text x={x(ultimo) - 8} y={y(puntos[ultimo].v) - 10} className="pn-endlabel" textAnchor="end">{formato(puntos[ultimo].v)}</text>
          </>
        )}
        {h && hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={y(0)} className="pn-cross" />
            <circle cx={x(hover)} cy={y(h.v)} r={5} className="pn-dot" />
          </g>
        )}
      </svg>
      {h && hover != null && (
        <div className="pn-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(h.v) / H) * 100}%` }}>
          <strong>{formato(h.v)}</strong> {nombre} · {fmtDia(h.dia)}
        </div>
      )}
    </div>
  )
}

/** Barras horizontales (una serie): valor en la punta, globo con la proporción al pasar el cursor. */
export function Barras({ datos, total, vacio = 'Sin datos todavía.', formato = fmtNum, max: maxFilas = 8 }: { datos: [string, number][]; total?: number; vacio?: string; formato?: (n: number) => string; max?: number }) {
  if (!datos.length) return <p className="pn-vacio">{vacio}</p>
  const max = Math.max(...datos.map((d) => d[1]))
  const suma = total ?? datos.reduce((a, d) => a + d[1], 0)
  return (
    <ul className="pn-bars">
      {datos.slice(0, maxFilas).map(([k, v]) => (
        <li key={k} tabIndex={0}>
          <span className="pn-bars__k" title={k}>{k}</span>
          <span className="pn-bars__track">
            <span className="pn-bars__bar" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
            <span className="pn-bars__v">{formato(v)}</span>
          </span>
          <span className="pn-bars__tip">{k}: {formato(v)} · {fmtPct(v / (suma || 1))}</span>
        </li>
      ))}
    </ul>
  )
}

export function Cifra({ k, v, nota }: { k: string; v: ReactNode; nota?: ReactNode }) {
  return (
    <div className="pn-cifra">
      <p className="pn-cifra__k">{k}</p>
      <p className="pn-cifra__v">{v}</p>
      {nota && <p className="pn-cifra__n">{nota}</p>}
    </div>
  )
}

