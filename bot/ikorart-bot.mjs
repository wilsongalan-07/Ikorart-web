#!/usr/bin/env node
// Ikorart · asistente de WhatsApp e Instagram (núcleo)
//
// El «cerebro» del bot: decide si hay que responder y qué decir (bot/respuestas.mjs: menú, catálogo con
// fotos, delivery, pagos, tasa euro del BCV, comandas paso a paso y paso a una persona), guarda en qué punto
// va cada conversación (bot_conversaciones), registra las comandas (bot_comandas) y prepara los avisos para
// el equipo. No habla con Instagram ni con WhatsApp: eso lo hacen los conectores (bot/whatsapp,
// bot/instagram), que le preguntan aquí por 127.0.0.1. Solo responde dentro del horario del panel, solo a
// quien escribe, y se calla en la conversación en la que alguien del equipo conteste.
//
// Sin dependencias: Node 22. La configuración llega por variables de entorno (/etc/ikorart/bot.env).

import { randomInt, timingSafeEqual } from 'node:crypto'
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { entender, responder as consultaPanel } from './consultas.mjs'
import { atender, bienvenida, confirmacionPago, entregadoYResena, consultarTasa } from './respuestas.mjs'

const E = process.env
const C = {
  puerto: Number(E.PUERTO || 8787),
  clave: E.BOT_CLAVE || '',                     // la usan los conectores para hablar con el núcleo
  supa: (E.SUPABASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  supaClave: E.SUPABASE_SERVICE_KEY || '',
  datos: E.DATOS || '/var/www/ikorart/actual/.bot/datos.json',
  zona: E.ZONA || 'America/Caracas',
  maxPorCliente: Number(E.MAX_POR_CLIENTE || 60), // respuestas del bot por cliente en 12 horas (un pedido son ~12)
  tasaArchivo: E.TASA || '/var/lib/ikorart-bot/tasa.json',   // última tasa del BCV que funcionó
}
export const CANALES = ['whatsapp', 'instagram']
const log = (...a) => console.log(new Date().toISOString(), ...a)

/* ------------------------------------------------------------------ base de datos (Supabase local) */
async function db(ruta, init = {}) {
  const r = await fetch(`${C.supa}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: C.supaClave, Authorization: `Bearer ${C.supaClave}`, 'Content-Type': 'application/json', ...init.headers },
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw new Error(`base de datos ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.status === 204 || r.headers.get('content-length') === '0' ? null : r.json().catch(() => null)
}
const guardar = (m) => db('bot_mensajes?on_conflict=mid', {
  method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(m),
})

let ajustesCache = { t: 0, v: null }
async function ajustes() {
  if (Date.now() - ajustesCache.t < 30000 && ajustesCache.v) return ajustesCache.v
  const f = await db('bot_ajustes?id=eq.1&select=activo,desde,hasta,conocimiento,whatsapp,instagram')
  ajustesCache = { t: Date.now(), v: f?.[0] ?? { activo: false, desde: 22, hasta: 6, conocimiento: '', whatsapp: false, instagram: false } }
  return ajustesCache.v
}
let avisoActual = 'Funcionando.'
const avisar = (txt) => { if (txt !== avisoActual) log('estado:', txt); avisoActual = txt }
// cada conector avisa cada minuto cómo está; el núcleo lo guarda para el panel
const conexiones = {}
export function anotarConexion(canal, estado, conectado) {
  const antes = conexiones[canal]
  conexiones[canal] = { estado: String(estado || '').slice(0, 300), conectado: Boolean(conectado), visto: new Date().toISOString() }
  return antes?.estado !== conexiones[canal].estado || antes?.conectado !== conexiones[canal].conectado
}
async function latido() {
  try {
    await db('bot_ajustes?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ visto: new Date().toISOString(), estado: avisoActual, conexiones }) })
  } catch (e) { log('latido:', e.message) }
}

/* ------------------------------------------------------------------ horario */
export function horaLocal(fecha = new Date(), zona = C.zona) {
  return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: zona }).format(fecha))
}
export function enHorario(a, fecha = new Date(), zona = C.zona) {
  const h = horaLocal(fecha, zona)
  if (a.desde === a.hasta) return true                       // mismo número: todo el día
  return a.desde > a.hasta ? h >= a.desde || h < a.hasta : h >= a.desde && h < a.hasta
}

/* ------------------------------------------------------------------ lo que sabe el bot */
let datosCache = { mtime: 0, v: null }
function datosWeb() {
  try {
    const m = statSync(C.datos).mtimeMs
    if (m !== datosCache.mtime) datosCache = { mtime: m, v: JSON.parse(readFileSync(C.datos, 'utf8')) }
  } catch (e) { if (!datosCache.v) throw new Error(`no encuentro los datos de la web (${C.datos})`, { cause: e }) }
  return datosCache.v
}
// los cambios del panel (precio, agotado, ramos nuevos u ocultos) se aplican sobre el catálogo de la web
export function combinar(base, filas) {
  const map = new Map(base.map((r) => [r.id, { ...r, disponible: r.disponible !== false }]))
  for (const f of filas || []) {
    if (f.oculto) { map.delete(f.id); continue }
    const b = map.get(f.id)
    map.set(f.id, {
      id: f.id, nombre: f.nombre || b?.nombre || f.id, categoria: f.categoria || b?.categoria || 'Mixto',
      flores: f.flores || b?.flores || '', descripcion: f.descripcion || b?.descripcion || '',
      precio: Number(f.precio), disponible: f.disponible !== false,
    })
  }
  return [...map.values()].sort((a, b) => a.precio - b.precio)
}
let ramosCache = { t: 0, v: null }
async function ramos(d) {
  if (Date.now() - ramosCache.t < 120000 && ramosCache.v) return ramosCache.v
  let filas = []
  try { filas = await db('ramos_web?select=id,nombre,categoria,flores,descripcion,precio,disponible,oculto') } catch (e) { log('catálogo del panel:', e.message) }
  ramosCache = { t: Date.now(), v: combinar(d.ramos, filas) }
  return ramosCache.v
}

/* ------------------------------------------------------------------ tasa euro del BCV */
let tasaCache = { t: 0, v: null }
export async function tasaBCV() {
  if (tasaCache.v && Date.now() - tasaCache.t < 30 * 60000) return tasaCache.v
  const nueva = await consultarTasa()
  if (nueva) {
    tasaCache = { t: Date.now(), v: nueva }
    try { writeFileSync(C.tasaArchivo + '.tmp', JSON.stringify(nueva)); renameSync(C.tasaArchivo + '.tmp', C.tasaArchivo) } catch { /* sin disco: solo en memoria */ }
    return nueva
  }
  // sin internet o fuentes caídas: la última buena, si no tiene más de 3 días
  try {
    const g = JSON.parse(readFileSync(C.tasaArchivo, 'utf8'))
    if (g?.valor && Date.now() - new Date(g.fecha).getTime() < 3 * 864e5) { tasaCache = { t: Date.now() - 25 * 60000, v: g }; return g }
  } catch { /* nunca hubo */ }
  tasaCache = { t: Date.now() - 25 * 60000, v: null }   // reintenta en 5 min
  return null
}

/* ------------------------------------------------------------------ conversación */
const texto4000 = (t) => String(t ?? '').slice(0, 4000)
const guardarMsg = (canal, cliente, usuario, de, texto, mid) =>
  guardar({ canal, cliente: String(cliente), usuario: usuario || null, de, texto: texto4000(texto), mid: mid ? `${canal}:${mid}` : null })

async function historial(canal, cliente) {
  const desde = new Date(Date.now() - 12 * 3600e3).toISOString()
  const q = `bot_mensajes?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}&creado=gte.${encodeURIComponent(desde)}&select=de,texto,creado&order=creado.desc&limit=24`
  return ((await db(q)) || []).reverse()
}

// En qué punto va cada conversación (menú, pedido a medias…). Si la tabla aún no existe, se guarda en memoria.
const estadosMemoria = new Map()
let tablasNuevas = true
async function leerEstado(canal, cliente) {
  if (tablasNuevas) {
    try {
      const f = await db(`bot_conversaciones?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}&select=estado`)
      return f?.[0]?.estado || {}
    } catch (e) { if (!/ 404| 400/.test(e.message)) throw e; tablasNuevas = false; log('faltan las tablas nuevas: ejecuta bot-vps.sh (se guarda en memoria)') }
  }
  return estadosMemoria.get(`${canal}|${cliente}`) || {}
}
async function guardarEstado(canal, cliente, usuario, estado, atencion) {
  estadosMemoria.set(`${canal}|${cliente}`, estado)
  if (!tablasNuevas) return
  const fila = { canal, cliente: String(cliente), usuario: usuario || null, estado, actualizado: new Date().toISOString() }
  if (atencion) Object.assign(fila, { atencion: new Date().toISOString(), motivo: String(atencion).slice(0, 500) })
  await db('bot_conversaciones?on_conflict=canal,cliente', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(fila) })
}
async function ultimaComanda(canal, cliente) {
  if (!tablasNuevas) return null
  const desde = new Date(Date.now() - 30 * 864e5).toISOString()
  const f = await db(`bot_comandas?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}&creado=gte.${encodeURIComponent(desde)}&select=codigo,estado,resumen&order=creado.desc&limit=1`).catch(() => null)
  return f?.[0] || null
}
// código corto y fácil de dictar para cada pedido (sin 0/O ni 1/I)
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const nuevoCodigo = () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join('')

// Avisos para el equipo: el conector de WhatsApp los manda al grupo de registro (WA_GRUPO_REGISTRO).
export const avisos = []      // { texto, codigo }: el conector recuerda a qué pedido es cada aviso (para responderle)
const quien = (canal, cliente, usuario) => {
  const num = String(cliente).endsWith('@s.whatsapp.net') ? `+${String(cliente).split('@')[0]}` : ''
  return canal === 'instagram' ? `Instagram${usuario ? ` @${usuario}` : ''}` : `WhatsApp ${[usuario, num].filter(Boolean).join(' · ')}`
}
export function avisarEquipo(texto, codigo = null) { avisos.push({ texto: texto.slice(0, 1500), codigo }); if (avisos.length > 30) avisos.shift() }

// Mensajes del bot a un cliente que no son respuesta a algo que escribió (confirmación del pago y, al entregar, la reseña).
// Solo a quien ya nos escribió por WhatsApp; el conector los manda despacio, como los demás.
export const salientes = []   // { canal, cliente, texto }

// Registro de pedidos para el equipo (grupo de WhatsApp): cada minuto mira los pedidos y avisa cuando
// cambian de estado. El equipo también puede cambiarlos desde el grupo (ver ordenDelGrupo).
const ESTADOS = {
  pendiente: '🆕 Nueva comanda', por_verificar: '💸 Pago por verificar', pagado: '✅ Venta realizada',
  preparando: '💐 En preparación', en_camino: '🛵 En camino', entregado: '🎉 Entregado', cancelado: '❌ Cancelado',
}
const SALE = ['pendiente', 'por_verificar', 'pagado', 'preparando', 'en_camino', 'entregado', 'cancelado']
const METODOS = { pago_movil: 'Pago móvil', zelle: 'Zelle', binance: 'Binance', efectivo_usd: 'Efectivo $', efectivo_bs: 'Efectivo Bs', otro: 'Otro' }
const ORIGENES = { whatsapp: 'WhatsApp', instagram: 'Instagram', web: 'Web', tienda: 'Tienda', telefono: 'Teléfono', otro: 'Otro' }
const usd = (n) => `$${Number(n || 0).toLocaleString('es-VE', { maximumFractionDigits: 2 })}`
const diaDe = (p) => {
  const dia = p.para_fecha ? new Date(`${p.para_fecha}T12:00:00Z`).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : ''
  return [dia, p.para_hora || p.para_texto].filter(Boolean).join(' · ')
}
// La comanda ordenada, con un emoji por línea
export function lineaPedido(p) {
  const nombre = [p.cliente_nombre, p.cliente_telefono].filter(Boolean).join(' · ') || p.cliente_usuario || 'sin nombre'
  const ramo = [p.ramo_nombre || 'Ramo', p.color ? `(${p.color})` : '', p.cantidad > 1 ? `×${p.cantidad}` : ''].filter(Boolean).join(' ')
  const pago = [METODOS[p.metodo], p.monto_bs ? `Bs ${Number(p.monto_bs).toLocaleString('es-VE')}` : '', p.referencia ? `ref. ${p.referencia}` : ''].filter(Boolean).join(' · ')
  const entrega = p.entrega === 'delivery' ? `🚚 Delivery${p.zona ? ` a ${p.zona}` : ''}` : '🏠 Retira en el estudio'
  const cab = `*${ESTADOS[p.estado] || p.estado} #${p.codigo}* · ${ORIGENES[p.origen] || p.origen}`
  const completo = ['pendiente', 'por_verificar', 'pagado'].includes(p.estado)
  const l = [cab, `👤 ${nombre}`]
  if (completo) {
    l.push(`💐 ${ramo}`, `💵 ${usd(p.total)}${pago ? ` · ${pago}` : ''}`, entrega)
    if (p.entrega === 'delivery' && p.direccion) l.push(`📍 ${p.direccion}`)
    if (p.recibe) l.push(`📱 Recibe: ${p.recibe}`)
    if (diaDe(p)) l.push(`📅 ${diaDe(p)}`)
    if (p.tarjeta) l.push(`💌 «${p.tarjeta}»`)
  } else if (p.estado === 'preparando') l.push(`💐 ${ramo}`, ...(diaDe(p) ? [`📅 ${diaDe(p)}`] : []))
  else if (p.estado === 'en_camino') l.push(entrega + (p.direccion ? ` · 📍 ${p.direccion}` : ''))
  else if (p.estado === 'cancelado' && p.cancelado_motivo) l.push(`📝 ${p.cancelado_motivo}`)
  if (p.estado === 'pendiente' || p.estado === 'por_verificar') l.push('', '↩️ _Responde a este mensaje con *pagado* cuando se confirme._')
  if (p.estado === 'pagado') l.push('', '↩️ _Luego: *preparando*, *en camino* o *entregado*._')
  return l.join('\n')
}
const CAMPOS_PEDIDO = 'codigo,creado,origen,estado,cliente_nombre,cliente_telefono,cliente_usuario,recibe,ramo_nombre,cantidad,color,total,metodo,monto_bs,referencia,entrega,zona,direccion,para_fecha,para_hora,para_texto,tarjeta,cancelado_motivo,actualizado'
const vistos = new Map()      // código → último estado avisado
let vigiladoDesde = null, vigilando = false, sinTablaPedidos = false
export async function vigilarPedidos() {
  if (vigilando || sinTablaPedidos) return
  vigilando = true
  try {
    if (!vigiladoDesde) {   // al arrancar: se anota cómo está todo, sin avisar nada viejo
      const ahora = new Date().toISOString()
      const f = await db(`pedidos?select=codigo,estado&creado=gte.${encodeURIComponent(new Date(Date.now() - 120 * 864e5).toISOString())}&limit=5000`)
      for (const p of f || []) vistos.set(p.codigo, p.estado)
      vigiladoDesde = ahora
      return
    }
    const f = await db(`pedidos?select=${CAMPOS_PEDIDO}&actualizado=gt.${encodeURIComponent(vigiladoDesde)}&order=actualizado.asc&limit=100`)
    for (const p of f || []) {
      vigiladoDesde = p.actualizado > vigiladoDesde ? p.actualizado : vigiladoDesde
      const antes = vistos.get(p.codigo)
      vistos.set(p.codigo, p.estado)
      if (antes === p.estado || !SALE.includes(p.estado)) continue   // otro cambio (nota, dirección…): no se avisa
      // cancelado: solo avisa si el pedido ya había salido como pagado
      if (p.estado === 'cancelado' && !['pagado', 'preparando', 'en_camino', 'entregado'].includes(antes)) continue
      avisarEquipo(lineaPedido(p), p.codigo)
      // al cliente de WhatsApp (a cualquier hora): la confirmación al pagar y, al entregar, el agradecimiento con la reseña
      if (p.estado === 'pagado' && !['preparando', 'en_camino', 'entregado'].includes(antes)) await alCliente(p, confirmacionPago).catch((e) => log('confirmación:', e.message))
      if (p.estado === 'entregado') await alCliente(p, entregadoYResena).catch((e) => log('reseña:', e.message))
    }
  } catch (e) {
    if (/ 404/.test(e.message)) { sinTablaPedidos = true; log('registro de pedidos: no existe la tabla pedidos (falta negocio.sql)') }
    else log('registro de pedidos:', e.message)
  }
  finally { vigilando = false }
}

// El chat del cliente: el de la comanda del bot o, si se cargó a mano, su teléfono. Solo si ya nos escribió.
async function alCliente(p, mensaje) {
  if (E.RESENA_AL_PAGAR === '0' || !tablasNuevas) return
  let cliente = (await db(`bot_comandas?codigo=eq.${encodeURIComponent(p.codigo)}&canal=eq.whatsapp&select=cliente&limit=1`).catch(() => null))?.[0]?.cliente || null
  const tel = String(p.cliente_telefono || '').replace(/\D/g, '')
  if (!cliente && tel.length >= 10) cliente = `${tel.startsWith('0') ? `58${tel.slice(1)}` : tel}@s.whatsapp.net`
  if (!cliente) return
  const escribio = await db(`bot_mensajes?canal=eq.whatsapp&cliente=eq.${encodeURIComponent(cliente)}&de=eq.cliente&select=id&limit=1`).catch(() => null)
  if (!escribio?.length) return
  salientes.push({ canal: 'whatsapp', cliente, texto: mensaje(datosWeb(), p) })
  if (salientes.length > 50) salientes.shift()
}

// Órdenes del equipo en el grupo: «pagado», «entregado»… respondiendo a la comanda o con su código (#ABCD).
const ORDENES = [
  ['cancelado', /\b(cancelad[oa]|cancelar|anulad[oa]|anular)\b/],
  ['entregado', /\b(entregad[oa]|entregue|recibid[oa]|lo recibio|la recibio)\b/],
  ['en_camino', /\b(en camino|salio|va en camino|enviad[oa]|despachad[oa])\b/],
  ['preparando', /\b(preparando|en preparacion|armando)\b/],
  ['pagado', /\b(pagad[oa]|pago confirmado|pago listo|venta realizada|vendid[oa]|venta lista|confirmad[oa]|ya pago|ya pagaron)\b/],
]
const sinAcentos = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
export async function ordenDelGrupo({ texto, codigo }) {
  const t = sinAcentos(texto)
  const orden = ORDENES.find(([, re]) => re.test(t))
  if (!orden) return { orden: null }                                          // conversación normal: no se toca nada
  let cod = codigo || null
  if (!cod) {
    const posibles = [...new Set((String(texto).toUpperCase().match(/#?\b[A-Z0-9]{4,8}\b/g) || []).map((x) => x.replace('#', '')))].slice(0, 10)
    if (posibles.length) {
      const f = await db(`pedidos?codigo=in.(${posibles.map(encodeURIComponent).join(',')})&select=codigo&limit=2`)
      if (f?.length === 1) cod = f[0].codigo
    }
  }
  if (!cod) return { orden: orden[0], error: '¿De qué pedido? Responde al mensaje de la comanda con la palabra, o escribe el código. Ej.: *pagado #AB12*' }
  const f = await db(`pedidos?codigo=eq.${encodeURIComponent(cod)}&select=codigo,estado&limit=1`)
  if (!f?.length) return { orden: orden[0], error: `No encuentro el pedido *#${cod}*.` }
  if (f[0].estado === orden[0]) return { orden: orden[0], codigo: cod, igual: true }
  await db(`pedidos?codigo=eq.${encodeURIComponent(cod)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado: orden[0] }) })
  await vigilarPedidos()   // el aviso («✅ Venta realizada #…») sale enseguida, no al minuto
  return { orden: orden[0], codigo: cod }
}

// ¿Primera vez que esta persona nos escribe? (se pregunta antes de guardar su mensaje)
async function esPrimeraVez(canal, cliente) {
  if (!tablasNuevas) return false
  const f = await db(`bot_mensajes?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}&select=id&limit=1`)
  return !f?.length
}

// Lo que se decidió para un mensaje se guarda solo cuando el conector confirma que lo envió (/enviado).
// Si no lo envía (el cliente siguió escribiendo), la próxima vuelta se decide de nuevo con todo junto.
const pendientes = new Map()      // ticket → { canal, cliente, usuario, r, t }
let ticketN = 0
async function confirmar(p) {
  const { canal, cliente, usuario, r } = p
  if (r.comanda && tablasNuevas) {
    try {
      await db('bot_comandas', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
        codigo: r.comanda.codigo, canal, cliente: String(cliente), usuario: usuario || null, estado: 'nueva',
        datos: r.comanda.datos, total: r.comanda.total, total_bs: r.comanda.total_bs, resumen: r.comanda.resumen,
      }) })
      // la comanda de la página web queda en el sistema como pedido «Web», con su día en la agenda
      if (r.comanda.datos?.web) {
        const cambio = { origen: 'web', ...(r.comanda.datos.fecha_iso ? { para_fecha: r.comanda.datos.fecha_iso } : {}) }
        await db(`pedidos?codigo=eq.${encodeURIComponent(r.comanda.codigo)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambio) })
          .catch((e) => log('pedido web:', e.message))
      }
    } catch (e) { log('comanda:', e.message) }
  }
  if (r.pagoEnviado && r.estado?.ultima && tablasNuevas) {
    await db(`bot_comandas?codigo=eq.${r.estado.ultima}&estado=eq.nueva`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado: 'pago_enviado' }) }).catch((e) => log('comanda:', e.message))
  }
  await guardarEstado(canal, cliente, usuario, r.estado, r.atencion)
  // la comanda no se avisa al crearse: se avisa cuando el pedido está pagado (ver vigilarPedidos)
  if (r.atencion) avisarEquipo(`🙋 *Atender* · ${quien(canal, cliente, usuario)}\n${r.atencion}`)
}
async function confirmarEnvio({ canal, cliente, ticket }) {
  let k = ticket && pendientes.has(ticket) ? ticket : null
  if (!k) for (const [t, p] of pendientes) if (p.canal === canal && p.cliente === String(cliente)) k = t   // conector sin ticket: el último
  if (!k) return
  const p = pendientes.get(k)
  for (const [t, q] of pendientes) if (q.canal === p.canal && q.cliente === p.cliente) pendientes.delete(t)
  await confirmar(p)
}
setInterval(() => { for (const [t, p] of pendientes) if (Date.now() - p.t > 15 * 60000) pendientes.delete(t) }, 60000).unref()

// ¿responde ahora el bot en este canal? (los conectores lo preguntan antes de mirar mensajes)
export async function permitido(canal) {
  if (!CANALES.includes(canal)) return { si: false, motivo: 'canal desconocido' }
  const a = await ajustes()
  if (!a.activo) return { si: false, motivo: 'apagado' }
  if (a[canal] === false) return { si: false, motivo: 'canal apagado' }
  if (!enHorario(a)) return { si: false, motivo: 'fuera de horario' }
  return { si: true }
}

// Guarda lo que escribió el cliente y, si toca, prepara la respuesta. No la envía: eso lo hace el conector,
// con sus pausas, y luego avisa con /enviado.
export async function decidir({ canal, cliente, usuario, mensajes }) {
  if (!CANALES.includes(canal) || !cliente) throw new Error('canal o cliente no válido')
  for (const m of mensajes || []) if (m?.texto) await guardarMsg(canal, cliente, usuario, 'cliente', m.texto, m.mid)
  const p = await permitido(canal)
  if (!p.si) return { texto: null, motivo: p.motivo }
  const hist = await historial(canal, cliente)
  if (!hist.length || hist[hist.length - 1].de !== 'cliente') return { texto: null, motivo: 'nada nuevo' }
  if (hist.some((m) => m.de === 'humano')) return { texto: null, motivo: 'el equipo está en esta conversación' }
  const delBot = hist.filter((m) => m.de === 'bot').length
  if (delBot >= C.maxPorCliente) return { texto: null, motivo: 'límite de respuestas a este cliente' }
  // lo nuevo del cliente: lo que escribió después de la última respuesta
  let i = hist.length
  while (i > 0 && hist[i - 1].de === 'cliente') i--
  const nuevo = hist.slice(i).map((m) => m.texto).join('\n')
  const d = datosWeb()
  const [estado, ultima, lista, tasa] = await Promise.all([leerEstado(canal, cliente), ultimaComanda(canal, cliente), ramos(d), tasaBCV()])
  const r = atender({
    texto: nuevo, d, ramos: lista, conocimiento: (await ajustes()).conocimiento, estado, canal, tasa,
    nombre: usuario, ultimaComanda: ultima, codigo: nuevoCodigo(),
  })
  if (!r.texto) {
    await guardarEstado(canal, cliente, usuario, r.estado).catch((e) => log('estado:', e.message))
    return { texto: null, motivo: 'nada que añadir (lo atiende el equipo)' }
  }
  const ticket = `${Date.now().toString(36)}${(++ticketN).toString(36)}`
  pendientes.set(ticket, { canal, cliente: String(cliente), usuario, r, t: Date.now() })
  avisar('Funcionando.')
  return { texto: r.texto, enlace: r.enlace || null, foto: r.foto || null, ticket }
}

/* ------------------------------------------------------------------ servidor (solo 127.0.0.1) */
const igual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
function leerCuerpo(req, max = 1 << 20) {
  return new Promise((ok, mal) => {
    const partes = []; let n = 0
    req.on('data', (c) => { n += c.length; if (n > max) { mal(new Error('demasiado grande')); req.destroy() } else partes.push(c) })
    req.on('end', () => ok(Buffer.concat(partes)))
    req.on('error', mal)
  })
}
const leerJson = async (req) => JSON.parse((await leerCuerpo(req)).toString('utf8') || '{}')
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)) }

export function crearServidor() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local')
    try {
      // nada de esto se publica en internet; y aun dentro del servidor hace falta la clave del bot
      if (req.headers['x-real-ip'] || (C.clave && !igual(req.headers['x-clave'] || '', C.clave))) { res.writeHead(403); return res.end() }
      const post = req.method === 'POST'
      if (url.pathname === '/salud') {
        const a = await ajustes().catch(() => null)
        return json(res, 200, { ok: true, tasa: tasaCache.v, activo: a?.activo, enHorario: a ? enHorario(a) : null, hora: horaLocal(), estado: avisoActual, conexiones })
      }
      if (url.pathname === '/permitido') return json(res, 200, await permitido(url.searchParams.get('canal')))
      if (url.pathname === '/estado' && post) {
        const b = await leerJson(req)
        if (!CANALES.includes(b.canal)) return json(res, 400, { error: 'canal' })
        if (anotarConexion(b.canal, b.estado, b.conectado)) latido()   // un cambio se ve en el panel enseguida
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/responder' && post) return json(res, 200, await decidir(await leerJson(req)))
      if (url.pathname === '/enviado' && post) {
        const b = await leerJson(req)
        await guardarMsg(b.canal, b.cliente, b.usuario, 'bot', b.texto, b.mid)
        if (!b.aparte) await confirmarEnvio(b)   // bienvenida y confirmaciones no cierran ninguna respuesta pendiente
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/guardar' && post) {
        // fuera de horario el conector no responde, pero lo que escriben los clientes queda guardado
        const b = await leerJson(req)
        if (!CANALES.includes(b.canal) || !b.cliente) return json(res, 400, { error: 'canal o cliente' })
        // primera vez que escribe: aunque el bot esté fuera de su horario, saluda y comparte la web (una sola vez)
        const primera = E.BIENVENIDA !== '0' && await esPrimeraVez(b.canal, b.cliente).catch(() => false)
        for (const m of (b.mensajes || []).slice(0, 20)) if (m?.texto) await guardarMsg(b.canal, b.cliente, b.usuario, 'cliente', m.texto, m.mid)
        let bv = primera ? bienvenida(datosWeb(), { nombre: b.canal === 'instagram' ? '' : (b.usuario || '') }) : null
        // Instagram no muestra negritas con *…*: se quitan
        if (bv && b.canal === 'instagram') bv = { ...bv, texto: bv.texto.replace(/\*([^*\n]+)\*/g, '$1') }
        return json(res, 200, { ok: true, bienvenida: bv })
      }
      if (url.pathname === '/avisos') {
        const detalle = avisos.splice(0)
        return json(res, 200, { avisos: detalle.map((a) => a.texto), detalle })
      }
      if (url.pathname === '/salientes') return json(res, 200, { salientes: salientes.splice(0) })
      if (url.pathname === '/grupo' && post) {
        // en el grupo del equipo: preguntas sobre el panel (ventas, visitas, inventario…) u órdenes sobre un pedido
        const b = await leerJson(req)
        const web = async () => { const d = datosWeb(); return { d, ramos: await ramos(d) } }
        const c = !b.codigo && E.CONSULTAS_GRUPO !== '0' ? entender(b.texto, { ramos: (await web().catch(() => null))?.ramos || [] }) : null
        if (c) {
          const respuesta = await consultaPanel(c, { db, tasa: tasaBCV, web }).catch((e) => { log('consulta del grupo:', e.message); return '⚠️ No pude leer el panel ahora mismo. Intenta en un momento.' })
          if (respuesta) { log(`grupo: consulta «${c.tipo}»`); return json(res, 200, { respuesta, citar: c.tipo !== 'comanda' }) }
        }
        return json(res, 200, await ordenDelGrupo(b))
      }
      if (url.pathname === '/humano' && post) {
        // alguien del equipo escribió desde el teléfono: el bot se calla en esa conversación 12 horas
        const b = await leerJson(req)
        await guardarMsg(b.canal, b.cliente, b.usuario, 'humano', b.texto || '[adjunto]', b.mid)
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/probar' && post) {
        // para probar desde el servidor: no guarda nada; pasa «estado» de la respuesta anterior para seguir la charla
        const { texto, canal, estado, nombre } = await leerJson(req)
        const d = datosWeb(), a = await ajustes()
        const inicio = Date.now()
        const r = atender({ texto: String(texto || 'Hola'), d, ramos: await ramos(d), conocimiento: a.conocimiento, estado: estado || {},
          canal: canal === 'instagram' ? 'instagram' : 'whatsapp', tasa: await tasaBCV(), nombre, codigo: 'PRUEBA' })
        return json(res, 200, { respuesta: r.texto, foto: r.foto, enlace: r.enlace?.url, atencion: r.atencion, estado: r.estado, segundos: Math.round((Date.now() - inicio) / 100) / 10 })
      }
      res.writeHead(404); res.end()
    } catch (e) {
      log('petición:', url.pathname, e.message)
      if (url.pathname === '/responder') avisar(`Error preparando una respuesta: ${e.message}`)
      if (!res.headersSent) json(res, 500, { error: e.message })
    }
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!C.supaClave) { console.error('Falta SUPABASE_SERVICE_KEY'); process.exit(1) }
  crearServidor().listen(C.puerto, '127.0.0.1', () => log(`núcleo del asistente en 127.0.0.1:${C.puerto} (menú, catálogo, comandas; sin IA)`))
  latido(); setInterval(latido, 60000)
  if (E.REGISTRO_PEDIDOS !== '0') { vigilarPedidos(); setInterval(vigilarPedidos, 60000) }
  tasaBCV().then((t) => log(t ? `tasa euro BCV: ${t.valor} (${t.fuente})` : 'tasa euro BCV: sin respuesta de las fuentes'))
}
