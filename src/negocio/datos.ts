/* Panel → Negocio: tipos, etiquetas y llamadas a Supabase (tablas de supabase/negocio.sql). */
import type { Pedir } from '../panel-api'

export type Estado = 'pendiente' | 'por_verificar' | 'pagado' | 'preparando' | 'en_camino' | 'entregado' | 'cancelado'
export type Metodo = '' | 'pago_movil' | 'zelle' | 'binance' | 'efectivo_usd' | 'efectivo_bs' | 'otro'
export type Origen = 'web' | 'whatsapp' | 'instagram' | 'tienda' | 'telefono' | 'otro'

export type Pedido = {
  id: number; codigo: string; creado: string; origen: Origen
  cliente_nombre: string; cliente_telefono: string; cliente_usuario: string; recibe: string
  ramo_id: string | null; ramo_nombre: string; cantidad: number; color: string; extras: string
  precio: number; descuento: number; entrega: 'pickup' | 'delivery'; zona: string; direccion: string
  delivery_cobrado: number; delivery_pagado: number; total: number
  para_fecha: string | null; para_hora: string; para_texto: string; tarjeta: string
  metodo: Metodo; monto_bs: number | null; tasa: number | null; referencia: string
  pagado_el: string | null; entregado_el: string | null; estado: Estado; cancelado_motivo: string; nota: string
  descontado: boolean; actualizado: string
}
export type Insumo = {
  codigo: string; nombre: string; grupo: string; color: string; unidad: string
  minimo: number; costo: number; principal: boolean; activo: boolean
  /** cuántas unidades trae un paquete (la rosa: 24) y lo que cuesta el paquete; costo = costo_paquete / por_paquete */
  por_paquete: number; costo_paquete: number
  /** flor (rosa, rusco…) o artículo (papel coreano, lazo, caja…) */
  tipo: 'flor' | 'articulo'
  stock: number; valor: number; ultimo_movimiento: string | null
}
export type Receta = { id: number; ramo_id: string; grupo: string; insumo: string | null; cantidad: number }
export type Movimiento = {
  id: number; fecha: string; insumo: string; cantidad: number; motivo: string
  pedido_id: number | null; gasto_id: number | null; costo_unit: number | null; nota: string
}
/** Cuentas de dinero: las de cobro (los métodos de pago) y «capital», lo que inyectan los socios. */
export type CodigoCuenta = Exclude<Metodo, ''> | 'capital'
export type Cuenta = { codigo: CodigoCuenta; nombre: string; moneda: 'USD' | 'Bs'; saldo_inicial: number; orden: number }
export type Aporte = { id: number; fecha: string; socio: string; monto: number; nota: string; creado: string }
export type Gasto = {
  id: number; fecha: string; categoria: string; descripcion: string; monto: number; cuenta: string
  monto_bs: number | null; tasa: number | null; proveedor: string; pedido_id: number | null; creado: string
}

export const ESTADOS: { id: Estado; nombre: string; corto: string }[] = [
  { id: 'pendiente', nombre: 'Pendiente de pago', corto: 'Pendiente' },
  { id: 'por_verificar', nombre: 'Pago por verificar', corto: 'Por verificar' },
  { id: 'pagado', nombre: 'Pagado', corto: 'Pagado' },
  { id: 'preparando', nombre: 'En preparación', corto: 'Preparando' },
  { id: 'en_camino', nombre: 'En camino', corto: 'En camino' },
  { id: 'entregado', nombre: 'Entregado', corto: 'Entregado' },
  { id: 'cancelado', nombre: 'Cancelado', corto: 'Cancelado' },
]
export const nombreEstado = (e: Estado) => ESTADOS.find((x) => x.id === e)?.corto ?? e
/** Estados en los que el dinero ya entró (y el ramo salió del inventario). */
export const COBRADO: Estado[] = ['pagado', 'preparando', 'en_camino', 'entregado']
export const ABIERTO: Estado[] = ['pendiente', 'por_verificar', 'pagado', 'preparando', 'en_camino']

export const METODOS: { id: Exclude<Metodo, ''>; nombre: string; moneda: 'USD' | 'Bs' }[] = [
  { id: 'pago_movil', nombre: 'Pago Móvil', moneda: 'Bs' },
  { id: 'zelle', nombre: 'Zelle', moneda: 'USD' },
  { id: 'binance', nombre: 'Binance', moneda: 'USD' },
  { id: 'efectivo_usd', nombre: 'Efectivo $', moneda: 'USD' },
  { id: 'efectivo_bs', nombre: 'Efectivo Bs', moneda: 'Bs' },
  { id: 'otro', nombre: 'Otro', moneda: 'USD' },
]
export const nombreMetodo = (m: Metodo) => METODOS.find((x) => x.id === m)?.nombre ?? 'Sin definir'
/** Con qué se puede pagar un gasto: lo mismo que cobra el negocio más el capital de los socios. */
export const CUENTAS_GASTO: { id: CodigoCuenta; nombre: string; moneda: 'USD' | 'Bs' }[] = [
  ...METODOS, { id: 'capital', nombre: 'Capital (socios)', moneda: 'USD' },
]
export const nombreCuenta = (c: string) => CUENTAS_GASTO.find((x) => x.id === c)?.nombre ?? 'Sin definir'
/** Quién inyecta capital si no se dice otro. */
export const SOCIO = 'Chrystian'
export const esBs = (m: Metodo | string) => m === 'pago_movil' || m === 'efectivo_bs'

export const ORIGENES: { id: Origen; nombre: string }[] = [
  { id: 'whatsapp', nombre: 'WhatsApp' }, { id: 'instagram', nombre: 'Instagram' }, { id: 'web', nombre: 'Página web' },
  { id: 'tienda', nombre: 'En el estudio' }, { id: 'telefono', nombre: 'Llamada' }, { id: 'otro', nombre: 'Otro' },
]
export const nombreOrigen = (o: Origen) => ORIGENES.find((x) => x.id === o)?.nombre ?? o

export const CATEGORIAS_GASTO = ['Flores e insumos', 'Empaque y papelería', 'Delivery', 'Transporte', 'Sueldos',
  'Alquiler y servicios', 'Publicidad', 'Comisiones', 'Equipos', 'Otros'] as const

export const MOTIVOS: Record<string, string> = {
  inicial: 'Inventario inicial', compra: 'Compra', venta: 'Venta', devolucion: 'Devolución', merma: 'Merma', ajuste: 'Ajuste',
}

/* ------------------------------------------------------------------ formato */
export const TZ = 'America/Caracas'
const signo = (n: number) => (n < 0 ? '−' : '')
export const usd = (n: number) => `${signo(n)}$${Math.abs(Number(n || 0)).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const usd0 = (n: number) => `${signo(n)}$${Math.abs(Math.round(Number(n || 0))).toLocaleString('es-VE')}`
export const bs = (n: number) => `${signo(n)}Bs ${Math.abs(Number(n || 0)).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const cant = (n: number) => Number(n || 0).toLocaleString('es-VE', { maximumFractionDigits: 2 })
/** $0,5417: costo de una unidad, con 4 decimales si hace falta. */
export const usd4 = (n: number) => `${signo(n)}$${Math.abs(Number(n || 0)).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
/** Plural sencillo de la unidad: pliego → pliegos, unidad → unidades. */
export const unidades = (u: string, n: number) => {
  const t = (u || 'unidad').trim()
  if (Math.abs(n) === 1 || /s$/i.test(t)) return t
  return /[aeiouáéíóú]$/i.test(t) ? `${t}s` : `${t}es`
}
/** 30 rosas con paquetes de 24 → «1 paq + 6». Vacío si no hay paquetes o no llega a uno. */
export const enPaquetes = (n: number, porPaquete: number) => {
  if (!(porPaquete > 1) || n < porPaquete) return ''
  const p = Math.floor(n / porPaquete)
  const resto = Math.round((n - p * porPaquete) * 100) / 100
  return `${p} paq${resto ? ` + ${cant(resto)}` : ''}`
}
export const pct = (n: number) => `${(n * 100).toLocaleString('es-VE', { maximumFractionDigits: 1 })} %`
/** Día (AAAA-MM-DD) en hora de Venezuela. */
export const diaDe = (iso: string | Date) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ })
export const hoy = () => diaDe(new Date())
export const sumarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const fechaCorta = (dia: string | null) => (dia ? dia.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '')
export const fechaLarga = (dia: string | null) => (dia ? dia.slice(0, 10).split('-').reverse().join('/') : '')
export const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-VE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' }) : ''
/** Para <input type="datetime-local"> en hora de Venezuela (UTC−4, sin horario de verano). */
export const aLocal = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() - 4 * 3600e3)
  return d.toISOString().slice(0, 16)
}
export const deLocal = (v: string) => (v ? new Date(`${v}:00-04:00`).toISOString() : null)
export const soloDigitos = (t: string) => t.replace(/\D/g, '')
export const telWa = (t: string) => {
  const d = soloDigitos(t)
  return d.startsWith('0') ? `58${d.slice(1)}` : d
}
/** Semana de lunes a domingo que contiene el día. */
export const lunesDe = (dia: string) => {
  const d = new Date(`${dia}T12:00:00Z`)
  return sumarDias(dia, -((d.getUTCDay() + 6) % 7))
}

/* ------------------------------------------------------------------ red */
export async function textoError(r: Response): Promise<string> {
  const j = await r.json().catch(() => ({}))
  const t = String(j.message || j.msg || j.hint || '')
  if (r.status === 404 || /does not exist|schema cache|not find/i.test(t))
    return 'Faltan las tablas del negocio: en el servidor ejecuta bash /opt/ikorart/scripts/negocio-vps.sh'
  if (r.status === 401 || r.status === 403) return 'Sin permiso: vuelve a iniciar sesión con el usuario administrador.'
  if (/check constraint/i.test(t)) return 'Hay un dato fuera de lo permitido (revisa montos y textos largos).'
  if (/duplicate key/i.test(t)) return 'Ese código ya existe.'
  return t || 'Algo salió mal. Intenta de nuevo.'
}

export type Datos = {
  pedidos: Pedido[]; insumos: Insumo[]; recetas: Receta[]; movimientos: Movimiento[]
  cuentas: Cuenta[]; gastos: Gasto[]; aportes: Aporte[]
  /** la base aún no tiene paquetes ni tipos: falta ejecutar negocio-vps.sh en el servidor */
  faltaActualizar: boolean
  /** la base aún no tiene la tabla de aportes (capital): falta ejecutar negocio-vps.sh */
  sinCapital: boolean
}

/** Si la base es vieja y no trae «tipo», se adivina por el grupo. */
const ARTICULOS = /papel|lazo|cinta|caja|dije|empaque|tarjeta|celof|base|bolsa|carton|cartón|globo|peluche|chocolate/i
export const tipoDe = (i: { tipo?: string; grupo: string; nombre: string }): 'flor' | 'articulo' =>
  i.tipo === 'flor' || i.tipo === 'articulo' ? i.tipo : ARTICULOS.test(`${i.grupo} ${i.nombre}`) ? 'articulo' : 'flor'

export async function cargarTodo(pedir: Pedir): Promise<Datos> {
  const rutas = [
    '/rest/v1/pedidos?select=*&order=creado.desc&limit=20000',
    '/rest/v1/inventario?select=*&order=grupo.asc,codigo.asc',
    '/rest/v1/recetas?select=*&order=ramo_id.asc,grupo.asc',
    '/rest/v1/movimientos?select=*&order=fecha.desc,id.desc&limit=3000',
    '/rest/v1/cuentas?select=*&order=orden.asc',
    '/rest/v1/gastos?select=*&order=fecha.desc,id.desc&limit=20000',
  ]
  const [rs, ra] = await Promise.all([
    Promise.all(rutas.map((r) => pedir(r))),
    // aportes es nueva: si el servidor aún no la tiene, el resto del panel sigue funcionando
    pedir('/rest/v1/aportes?select=*&order=fecha.desc,id.desc&limit=20000').catch(() => null),
  ])
  const mala = rs.find((r) => !r.ok)
  if (mala) throw new Error(await textoError(mala))
  const [pedidos, insumos, recetas, movimientos, cuentas, gastos] = await Promise.all(rs.map((r) => r.json()))
  const aportes: Aporte[] = ra?.ok ? await ra.json() : []
  const n = <T extends Record<string, unknown>>(xs: T[], campos: string[]) =>
    xs.map((x) => { const y: Record<string, unknown> = { ...x }; for (const c of campos) if (y[c] != null) y[c] = Number(y[c]); return y as T })
  return {
    pedidos: n(pedidos, ['precio', 'descuento', 'delivery_cobrado', 'delivery_pagado', 'total', 'monto_bs', 'tasa', 'cantidad']),
    insumos: n<Insumo>(insumos, ['minimo', 'costo', 'stock', 'valor', 'por_paquete', 'costo_paquete'])
      // con la base vieja no hay precio de paquete: se usa el costo por unidad que tenga
      .map((i) => ({ ...i, por_paquete: i.por_paquete || 1, costo_paquete: i.costo_paquete ?? i.costo ?? 0, tipo: tipoDe(i) })),
    recetas: n(recetas, ['cantidad']),
    movimientos: n(movimientos, ['cantidad', 'costo_unit']),
    cuentas: n(cuentas, ['saldo_inicial']),
    gastos: n(gastos, ['monto', 'monto_bs', 'tasa']),
    aportes: n(aportes, ['monto']),
    sinCapital: !ra?.ok,
    faltaActualizar: insumos.length > 0 && !('por_paquete' in insumos[0] && 'tipo' in insumos[0]),
  }
}

/** Inserta o actualiza una fila; devuelve la fila guardada. */
export async function guardar<T>(pedir: Pedir, tabla: string, fila: Record<string, unknown>, filtro?: string): Promise<T> {
  const r = await pedir(`/rest/v1/${tabla}${filtro ? `?${filtro}` : ''}`, {
    method: filtro ? 'PATCH' : 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(fila),
  })
  if (!r.ok) throw new Error(await textoError(r))
  const j = await r.json()
  return (Array.isArray(j) ? j[0] : j) as T
}
export async function borrar(pedir: Pedir, tabla: string, filtro: string) {
  const r = await pedir(`/rest/v1/${tabla}?${filtro}`, { method: 'DELETE' })
  if (!r.ok) throw new Error(await textoError(r))
}

/** Descarga una tabla como CSV que Excel y Google Sheets abren con tildes. */
export function descargarCSV(nombre: string, cols: [string, string][], filas: Record<string, unknown>[]) {
  const esc = (v: unknown) => {
    let s = v == null ? '' : String(v)
    if (/^[=+\-@]/.test(s)) s = `'${s}` // que la hoja no lo tome como fórmula
    return `"${s.replace(/"/g, '""')}"`
  }
  const out = [cols.map(([, t]) => esc(t)).join(';'), ...filas.map((f) => cols.map(([k]) => esc(f[k])).join(';'))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + out], { type: 'text/csv;charset=utf-8' }))
  a.download = `ikorart-${nombre}-${hoy()}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
