/** Panel → Clientes: cuentas registradas, compras con su cashback y el porcentaje de cashback. */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { RAMOS, SERVICIOS, precio } from './ikorart.config'
import type { Pedir } from './panel-api'

export type ClientePanel = {
  id: string; creado: string; nombre: string; correo: string; telefono: string
  direccion: string; referencia: string | null; notas: string | null
}
type CompraPanel = {
  id: number; cliente_id: string; fecha: string; detalle: string; monto: number
  metodo: string | null; cashback: number; canje: number; creado: string
}

const METODOS = ['Zelle', 'Binance Pay', 'Bolívares', 'Efectivo', 'Otro']
const dinero = (n: number) => `$${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fechaCorta = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const hoyCaracas = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' })
const diaCaracas = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Caracas' })
const soloDigitos = (t: string) => t.replace(/\D/g, '')
const telWa = (t: string) => {
  const d = soloDigitos(t)
  return d.startsWith('0') ? `58${d.slice(1)}` : d
}

async function mensajeError(r: Response): Promise<string> {
  const j = await r.json().catch(() => ({}))
  const t = String(j.message || j.msg || '')
  if (r.status === 404 || /does not exist|schema cache|not find/i.test(t)) return 'Faltan las tablas de clientes: ejecuta supabase/clientes.sql en Supabase (SQL Editor).'
  if (r.status === 401 || r.status === 403) return 'Sin permiso: vuelve a iniciar sesión con el usuario administrador.'
  return t || 'Algo salió mal. Intenta de nuevo.'
}

export function PanelClientes({ pedir, abrirChat }: { pedir: Pedir; abrirChat: (id: string) => void }) {
  const [clientes, setClientes] = useState<ClientePanel[] | null>(null)
  const [compras, setCompras] = useState<CompraPanel[]>([])
  const [pct, setPct] = useState(5)
  const [pctEdit, setPctEdit] = useState('5')
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<ClientePanel | null>(null)
  const [aviso, setAviso] = useState('')
  const avisar = (t: string) => { setAviso(t); window.setTimeout(() => setAviso(''), 2600) }

  const cargar = useCallback(async () => {
    setError('')
    const [rc, rp, ra] = await Promise.all([
      pedir('/rest/v1/clientes?select=*&order=creado.desc&limit=5000'),
      pedir('/rest/v1/compras?select=*&order=fecha.desc,id.desc&limit=20000'),
      pedir('/rest/v1/ajustes?clave=eq.cashback_pct&select=valor'),
    ])
    if (!rc.ok) { setError(await mensajeError(rc)); setClientes([]); return }
    setClientes(await rc.json())
    if (rp.ok) setCompras(await rp.json())
    if (ra.ok) {
      const v = Number((await ra.json())[0]?.valor ?? 5)
      setPct(v)
      setPctEdit(String(v))
    }
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  const porCliente = useMemo(() => {
    const m = new Map<string, { n: number; total: number; saldo: number; ultima: string }>()
    for (const c of compras) {
      const x = m.get(c.cliente_id) ?? { n: 0, total: 0, saldo: 0, ultima: '' }
      x.n++
      x.total += Number(c.monto)
      x.saldo += Number(c.cashback || 0) - Number(c.canje || 0)
      if (c.fecha > x.ultima) x.ultima = c.fecha
      m.set(c.cliente_id, x)
    }
    return m
  }, [compras])

  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase()
    const td = soloDigitos(t)
    return (clientes ?? []).filter((c) => !t || c.nombre.toLowerCase().includes(t) || c.correo.includes(t) || (td.length >= 3 && soloDigitos(c.telefono).includes(td)))
  }, [clientes, q])

  const saldoTotal = [...porCliente.values()].reduce((a, x) => a + x.saldo, 0)
  const ventas = compras.reduce((a, c) => a + Number(c.monto), 0)
  const mes = hoyCaracas().slice(0, 7)
  const nuevosMes = (clientes ?? []).filter((c) => diaCaracas(c.creado).startsWith(mes)).length

  /** Lista de clientes en CSV (se abre en Excel o Google Sheets). */
  const descargar = () => {
    // un nombre que empiece con = + - @ se abriría en Excel como fórmula: se antepone ' para que quede como texto
    const celda = (v: unknown) => {
      const t = String(v ?? '')
      return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`
    }
    const filas = [
      ['Nombre', 'Correo', 'Teléfono', 'Dirección', 'Referencia', 'Registrado', 'Compras', 'Total compras', 'Cashback disponible'],
      ...(clientes ?? []).map((c) => {
        const x = porCliente.get(c.id)
        const total = compras.filter((p) => p.cliente_id === c.id).reduce((a, p) => a + Number(p.monto), 0)
        return [c.nombre, c.correo, c.telefono, c.direccion, c.referencia, fechaCorta(diaCaracas(c.creado)), x?.n ?? 0,
          total.toFixed(2).replace('.', ','), Math.max(0, x?.saldo ?? 0).toFixed(2).replace('.', ',')]
      }),
    ]
    const csv = '\ufeff' + filas.map((f) => f.map(celda).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `clientes-ikorart-${hoyCaracas()}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const guardarPct = async (e: FormEvent) => {
    e.preventDefault()
    const v = Number(pctEdit.replace(',', '.'))
    if (!(v >= 0 && v <= 50)) return setError('El cashback debe estar entre 0 y 50 %.')
    const r = await pedir('/rest/v1/ajustes?clave=eq.cashback_pct', { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ valor: v }) })
    if (!r.ok) return setError(await mensajeError(r))
    setPct(v)
    avisar(`Cashback actualizado: ${v} % para las compras nuevas.`)
  }

  return (
    <>
      <div className="pn-head">
        <h1>Clientes</h1>
        <form className="pn-pct" onSubmit={guardarPct}>
          <label>
            <span>Cashback por compra</span>
            <input value={pctEdit} onChange={(e) => setPctEdit(e.target.value)} inputMode="decimal" aria-label="Porcentaje de cashback" />
            <b>%</b>
          </label>
          <button type="submit" className="ik-btn" disabled={Number(pctEdit.replace(',', '.')) === pct}>Guardar</button>
        </form>
      </div>
      <p className="pn-nota pn-nota--top">
        Registra aquí cada compra de un cliente con cuenta: el cashback se calcula solo con el {pct.toLocaleString('es-VE')} % y el cliente lo ve en «Mi cuenta».
        Cambiar el porcentaje no altera las compras ya registradas.
      </p>

      <div className="pn-cifras pn-cifras--3">
        <div className="pn-cifra"><p className="pn-cifra__k">Clientes registrados</p><p className="pn-cifra__v">{clientes?.length ?? '…'}</p>{!!clientes?.length && <p className="pn-cifra__n">{nuevosMes} {nuevosMes === 1 ? 'nuevo' : 'nuevos'} este mes</p>}</div>
        <div className="pn-cifra"><p className="pn-cifra__k">Compras registradas</p><p className="pn-cifra__v">{compras.length}</p><p className="pn-cifra__n">{precio(ventas)} en total</p></div>
        <div className="pn-cifra"><p className="pn-cifra__k">Cashback por usar</p><p className="pn-cifra__v">{dinero(saldoTotal)}</p><p className="pn-cifra__n">saldo de todos los clientes</p></div>
      </div>

      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}

      <div className="pn-clientes-bar">
        <label className="pn-buscar">
          <span>Buscar cliente</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, correo o teléfono" />
        </label>
        {!!clientes?.length && (
          <button type="button" className="ik-btn" onClick={descargar}>Descargar lista ({clientes.length})</button>
        )}
      </div>

      {!clientes && !error && <p className="pn-vacio">Cargando clientes…</p>}
      {clientes && !filtrados.length && !error && (
        <p className="pn-vacio">{q ? 'Ningún cliente coincide con la búsqueda.' : 'Aún no hay clientes registrados. Aparecen aquí cuando alguien crea su cuenta en la página.'}</p>
      )}
      <ul className="pn-clientes">
        {filtrados.map((c) => {
          const x = porCliente.get(c.id)
          return (
            <li key={c.id}>
              <button type="button" className="pn-cliente pn-marco" onClick={() => setAbierto(c)}>
                <span className="pn-cliente__n">{c.nombre}<small>{c.correo}</small></span>
                <span className="pn-cliente__t">{c.telefono}<small>registrado {fechaCorta(diaCaracas(c.creado))}</small></span>
                <span className="pn-cliente__c"><b>{x?.n ?? 0}</b> {x?.n === 1 ? 'compra' : 'compras'}{x?.ultima && <small>última {fechaCorta(x.ultima)}</small>}</span>
                <span className="pn-cliente__s">{dinero(Math.max(0, x?.saldo ?? 0))}<small>cashback</small></span>
              </button>
            </li>
          )
        })}
      </ul>

      {abierto && (
        <Ficha
          cliente={abierto}
          compras={compras.filter((c) => c.cliente_id === abierto.id)}
          pct={pct}
          pedir={pedir}
          cerrar={() => setAbierto(null)}
          abrirChat={() => { setAbierto(null); abrirChat(abierto.id) }}
          alCambiar={(cs, cl) => {
            setCompras((todas) => [...cs, ...todas.filter((c) => c.cliente_id !== abierto.id)])
            if (cl) { setClientes((l) => (l ?? []).map((y) => (y.id === cl.id ? cl : y))); setAbierto(cl) }
          }}
          avisar={avisar}
        />
      )}
      {aviso && <p className="pn-toast" role="status"><span>{aviso}</span></p>}
    </>
  )
}

function Ficha({ cliente, compras, pct, pedir, cerrar, abrirChat, alCambiar, avisar }: {
  cliente: ClientePanel; compras: CompraPanel[]; pct: number; pedir: Pedir; cerrar: () => void; abrirChat: () => void
  alCambiar: (compras: CompraPanel[], cliente?: ClientePanel) => void; avisar: (t: string) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [f, setF] = useState({ detalle: '', monto: '', fecha: hoyCaracas(), metodo: 'Zelle', canje: '', cashback: '' })
  const [notas, setNotas] = useState(cliente.notas ?? '')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])

  const saldo = Math.max(0, compras.reduce((a, c) => a + Number(c.cashback || 0) - Number(c.canje || 0), 0))
  const monto = Number(f.monto.replace(',', '.')) || 0
  const canje = Number(f.canje.replace(',', '.')) || 0
  const cbAuto = Math.round(monto * pct) / 100
  const cb = f.cashback.trim() === '' ? cbAuto : Number(f.cashback.replace(',', '.')) || 0

  const registrar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (f.detalle.trim().length < 2) return setError('Escribe qué compró (por ejemplo, el nombre del ramo).')
    if (!(monto > 0)) return setError('Escribe el monto de la compra en dólares.')
    if (canje > saldo + 0.001) return setError(`El cliente solo tiene ${dinero(saldo)} de cashback.`)
    if (canje > monto) return setError('El cashback usado no puede ser mayor que la compra.')
    setGuardando(true)
    const r = await pedir('/rest/v1/compras', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        cliente_id: cliente.id, detalle: f.detalle.trim(), monto, fecha: f.fecha || hoyCaracas(), metodo: f.metodo || null,
        canje, ...(f.cashback.trim() === '' ? {} : { cashback: cb }),
      }),
    })
    setGuardando(false)
    if (!r.ok) return setError(await mensajeError(r))
    const nueva: CompraPanel = (await r.json())[0]
    alCambiar([nueva, ...compras])
    setF({ detalle: '', monto: '', fecha: hoyCaracas(), metodo: f.metodo, canje: '', cashback: '' })
    avisar(`Compra registrada: +${dinero(Number(nueva.cashback))} de cashback para ${cliente.nombre.split(' ')[0]}.`)
  }

  const borrar = async (c: CompraPanel) => {
    if (!window.confirm(`¿Borrar la compra «${c.detalle}» del ${fechaCorta(c.fecha)}? Su cashback también se descuenta.`)) return
    const r = await pedir(`/rest/v1/compras?id=eq.${c.id}`, { method: 'DELETE' })
    if (!r.ok) return setError(await mensajeError(r))
    alCambiar(compras.filter((x) => x.id !== c.id))
  }

  const guardarNotas = async () => {
    if ((cliente.notas ?? '') === notas) return
    const r = await pedir(`/rest/v1/clientes?id=eq.${cliente.id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ notas: notas.trim() || null }) })
    if (!r.ok) return setError(await mensajeError(r))
    alCambiar(compras, (await r.json())[0])
    avisar('Notas guardadas.')
  }

  return (
    <dialog ref={ref} className="pn-editor pn-fcliente" onClose={cerrar} onCancel={cerrar} aria-labelledby="fc-t">
      <div className="pn-fcliente__in">
        <section className="pn-fcliente__datos">
          <div className="pn-fcliente__top">
            <h2 id="fc-t">{cliente.nombre}</h2>
            <button type="button" className="pn-link" onClick={() => ref.current?.close()}>Cerrar</button>
          </div>
          <dl className="pn-dl">
            <div><dt>Correo</dt><dd>{cliente.correo}</dd></div>
            <div><dt>Teléfono</dt><dd>{cliente.telefono}</dd></div>
            <div><dt>Dirección</dt><dd>{cliente.direccion}{cliente.referencia && <small>Ref.: {cliente.referencia}</small>}</dd></div>
            <div><dt>Cliente desde</dt><dd>{fechaCorta(cliente.creado)}</dd></div>
          </dl>
          <div className="pn-fcliente__acc">
            <button type="button" className="ik-btn ik-btn--solid" onClick={abrirChat}>Abrir chat</button>
            <a className="ik-btn" href={`https://wa.me/${telWa(cliente.telefono)}`} target="_blank" rel="noopener">WhatsApp</a>
          </div>
          <label className="pn-notas">
            <span>Notas internas <i>(el cliente no las ve)</i></span>
            <textarea rows={3} value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} onBlur={guardarNotas}
              placeholder="ej. prefiere rosas rojas; cumpleaños de su mamá el 12/05" />
          </label>
          <div className="pn-saldo">
            <span>Cashback disponible</span>
            <strong>{dinero(saldo)}</strong>
          </div>
        </section>

        <section className="pn-fcliente__compras">
          <form className="pn-editor__campos pn-ncompra" onSubmit={registrar}>
            <h3>Registrar compra</h3>
            <label>
              <span>Qué compró</span>
              <input list="pn-ramos" value={f.detalle} onChange={(e) => {
                const d = e.target.value
                const r = RAMOS.find((x) => x.nombre === d)
                setF({ ...f, detalle: d, monto: r && !f.monto ? String(r.precio) : f.monto })
              }} maxLength={160} placeholder="Elige un ramo o escribe" />
              <datalist id="pn-ramos">
                {RAMOS.map((r) => <option key={r.id} value={r.nombre}>{precio(r.precio)}</option>)}
                {SERVICIOS.map((s) => <option key={s} value={s} />)}
              </datalist>
            </label>
            <div className="pn-editor__dos">
              <label><span>Monto ($)</span><input value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} inputMode="decimal" placeholder="20" /></label>
              <label><span>Fecha</span><input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
            </div>
            <div className="pn-editor__dos">
              <label>
                <span>Método</span>
                <select value={f.metodo} onChange={(e) => setF({ ...f, metodo: e.target.value })}>
                  {METODOS.map((m) => <option key={m}>{m}</option>)}
                </select>
              </label>
              <label>
                <span>Usó cashback ($) <i>máx. {dinero(saldo)}</i></span>
                <input value={f.canje} onChange={(e) => setF({ ...f, canje: e.target.value })} inputMode="decimal" placeholder="0" disabled={saldo <= 0} />
              </label>
            </div>
            <label>
              <span>Cashback que gana <i>(automático: {pct.toLocaleString('es-VE')} % = {dinero(cbAuto)})</i></span>
              <input value={f.cashback} onChange={(e) => setF({ ...f, cashback: e.target.value })} inputMode="decimal" placeholder={cbAuto.toFixed(2)} />
            </label>
            {error && <p className="pn-error" role="alert">{error}</p>}
            <div className="pn-editor__acc">
              <button type="submit" className="ik-btn ik-btn--solid" disabled={guardando}>{guardando ? 'Guardando…' : `Registrar · +${dinero(cb)}`}</button>
            </div>
          </form>

          <h3 className="pn-fcliente__h">Historial</h3>
          {!compras.length && <p className="pn-vacio">Sin compras registradas todavía.</p>}
          <ul className="pn-hist">
            {compras.map((c) => (
              <li key={c.id}>
                <span className="pn-hist__f">{fechaCorta(c.fecha)}</span>
                <span className="pn-hist__d">{c.detalle}{c.metodo && <small> · {c.metodo}</small>}</span>
                <span className="pn-hist__m">{precio(Number(c.monto))}</span>
                <span className="pn-hist__cb">+{dinero(Number(c.cashback))}{Number(c.canje) > 0 && <small>−{dinero(Number(c.canje))}</small>}</span>
                <button type="button" className="pn-link" onClick={() => borrar(c)} aria-label={`Borrar compra ${c.detalle}`}>Borrar</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </dialog>
  )
}
