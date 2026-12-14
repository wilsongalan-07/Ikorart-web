// Consultas del panel desde el grupo del equipo («Bot Registro Ikorart»). Es el ÚNICO lugar donde el bot da
// información interna: ventas, visitas de la web, inventario, finanzas, pedidos abiertos, clientes y cotizaciones
// de ramos con los costos del panel («cotiza 24 rosas rojas, 5 papeles coreanos y 15 varas de rusco»).
// Con los clientes el bot nunca usa nada de esto.
//
// entender(texto) → { tipo, periodo } o null si es conversación normal del equipo (no se responde).
// responder(consulta, { db, tasa, web }) → texto listo para WhatsApp (negritas, emojis y barras).
// También contesta lo que se le diría a un cliente (precios, delivery, pagos, tasa) y manda la planilla de la
// comanda para reenviársela a un cliente.

import { ramosNombrados, categoriasNombradas, zonaDe, montoPedido } from './respuestas.mjs'

const TZ = 'America/Caracas'
const COBRADO = ['pagado', 'preparando', 'en_camino', 'entregado']
const ABIERTO = ['pendiente', 'por_verificar', 'pagado', 'preparando', 'en_camino']

const sinAcentos = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/* ------------------------------------------------------------------ qué preguntaron */
const TIPOS = [
  ['comanda', /\b(manda|mandame|mandar|pasa|pasame|dame|envia|enviame|enviar|necesito)( me)? (la |una |el )?(comanda|planilla|plantilla|formulario)\b|^(la )?(comanda|planilla|plantilla|formulario)( para (un|el|la) cliente)?$/],
  ['pagos', /\b(datos (de|del|para) (pago|pagar|pago movil|zelle|binance|transferencia)|datos bancarios|formas? de pago|metodos? de pago|como (pagan|se paga|nos pagan)|(dame|pasame|manda(me)?) (el |los )?(pago movil|zelle|binance))\b/],
  ['tasa', /\b(tasa|bcv)\b|\bcuanto (es|son|seria) .{1,20} (en )?(bs|bolivares)\b|\ba como esta (el )?(dolar|euro)\b/],
  ['delivery', /\b(delivery|deliveries|envios?|domicilio|zonas? de entrega)\b.*\b(cuanto|precio|vale|cuesta|sale|cobra(mos|n)?|tenemos|hacemos|hay|zonas?)\b|\b(delivery|envios?)\b.*\b(a|hasta|para|en)\b(?! (las?|el|eso|camino)\b)|\b(tenemos|hacemos|hacen|hay|cuanto)\b.*\b(delivery|envios?)\b|^(el |los )?(delivery|zonas?( de delivery)?)$|\bcuanto (cuesta|vale|sale|es|cobramos) (el delivery|el envio|llevar|enviar|mandar)\b/],
  ['precio', /\b(precios?|cuanto (vale|valen|cuesta|cuestan|sale|salen|es el|esta el)|valor del?|lista de precios|que ramos (hay|tenemos))\b|^(el |manda(me)? el |pasame el )?catalogo$/],
  ['ayuda', /^(@?bot|@?asistente|menu|ayuda|comandos|opciones|panel|\?+)$|\b(bot|asistente)\b.*\b(ayuda|menu|opciones|que (puedes|sabes)|comandos)\b|^que (puedes|sabes) hacer/],
  ['resumen', /\b(resumen|reporte|como vamos|como va todo|como estamos|como va la cosa|como va el negocio)\b/],
  ['visitas', /\b(visitas?|visitantes?|metricas?|trafico|entraron|han entrado|ha entrado|entrado a la (pagina|web))\b/],
  ['finanzas', /\b(finanzas|gastos?|gastamos|gastado|ganancias?|ganamos|margen|utilidad|saldos?|cuentas|caja|cuanto (dinero|plata))\b/],
  ['ventas', /\b(ventas?|vendimos|vendemos|facturad[oa]|facturacion|ingresos|mas vendidos?)\b/],
  ['clientes', /\b(clientes?|compradores)\b/],
  ['pedidos', /\b(pedidos?|pendientes?|por verificar|por cobrar|entregas?|agenda|comandas?)\b/],
  ['inventario', /\b(inventario|stock|existencias?|insumos|cuant[oa]s .{2,25} (hay|tenemos|quedan|nos quedan)|falta comprar|hay que comprar|(como (estan|andan|vamos)|como va) (las |de )?flores|flores (hay|tenemos|quedan))\b/],
]

const PERIODOS = [
  ['semana-1', /\bsemana pasada\b/], ['mes-1', /\bmes pasado\b/], ['ayer', /\bayer\b/], ['hoy', /\bhoy\b/],
  ['semana', /\bsemana\b/], ['mes', /\bmes\b/], ['anio', /\b(ano|anio)\b/],
]

// «cotízame un ramo de 24 rosas…», «cotiza el granate», «¿cuánto cuesta hacer 12 rosas con 5 papeles?»
const PIDE_COTIZAR = /\b([cv]otiz\w*|presupuest\w*|cuanto (me )?(cuesta|costaria|sale|saldria) (hacer|armar|montar)|costo de (hacer|armar)|cuanto (nos )?cuesta el ramo|costo del? (ramo|granate|\w+ ramo))\b/

// «sugiéreme un ramo de 40 gerberas», «40 rosas, recomiéndame el follaje y el papel»
const PIDE_SUGERIR = /\b(sugi?er\w*|recom[ie]+nd\w*|complet(a|alo|amelo|ar)|que (mas )?le (pongo|meto|agrego|pondrias)|cuant[oa]s? (follaje|papel|rusco|lazo)\w*)\b/

export function entender(texto, { ramos = [] } = {}) {
  if (/^\s*\?+\s*$/.test(String(texto))) return { tipo: 'ayuda', periodo: null, texto: '?' }
  const tc = sinAcentos(texto).replace(/[¿?¡!;:]+/g, ' ').replace(/\s+/g, ' ').trim()   // con comas: «1,5 papeles»
  if (tc && tc.length <= 600 && (PIDE_COTIZAR.test(tc) || PIDE_SUGERIR.test(tc) && /\b\d+ \w/.test(tc))) return { tipo: 'cotizar', periodo: null, texto: tc }
  const t = sinAcentos(texto).replace(/[¿?¡!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || t.length > 140) return null
  if (/#[a-z0-9]{4,8}\b/.test(t)) return null                       // trae un código: es una orden de pedido
  const cuenta = calcular(texto)                                      // «¿cuánto es 25$?» → bolívares + Pago Móvil
  if (cuenta) return { tipo: 'calculo', periodo: null, texto: t, cuenta }
  let tipo0 = TIPOS.find(([, re]) => re.test(t))?.[0]
  // «¿Granate?» o «bot granate»: el nombre de un ramo con pregunta o dirigido al bot
  if (!tipo0 && ramos.length && (/[?¿]/.test(texto) || /^(@?bot|@?asistente)\b/.test(t)) && ramosNombrados(t, ramos).length) tipo0 = 'precio'
  if (!tipo0 && /^(@?bot|@?asistente)\b./.test(t)) tipo0 = 'ayuda'      // le hablaron al bot y no entendió
  if (!tipo0) return null
  const dias = t.match(/\b(\d{1,3}) dias\b/)
  const periodo = dias ? `dias-${Math.min(365, Math.max(1, Number(dias[1])))}` : PERIODOS.find(([, re]) => re.test(t))?.[0] || null
  // «pedidos de la semana» son ventas; «pedidos» solos, los abiertos
  const tipo = tipo0 === 'pedidos' && periodo && !/\b(pendientes?|abiertos?|por verificar|por cobrar|entregas?|agenda)\b/.test(t) ? 'ventas' : tipo0
  return { tipo, periodo, texto: t }
}

/* ------------------------------------------------------------------ fechas (Venezuela, sin horario de verano) */
const diaDe = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ })
const hoy = () => diaDe(new Date())
const sumarDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const lunesDe = (dia) => sumarDias(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7))
const finDeMes = (mes) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) }
const mesAnterior = (mes) => { const [a, m] = mes.split('-').map(Number); return `${m === 1 ? a - 1 : a}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}` }
const inicio = (dia) => new Date(`${dia}T00:00:00-04:00`).toISOString()
const fin = (dia) => inicio(sumarDias(dia, 1))
const diaCorto = (dia) => new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '')

/** [desde, hasta, nombre, [desdeAntes, hastaAntes, nombreAntes]] — días incluidos */
function rango(p) {
  const h = hoy()
  if (p === 'hoy') return [h, h, 'hoy', [sumarDias(h, -1), sumarDias(h, -1), 'ayer']]
  if (p === 'ayer') { const a = sumarDias(h, -1); return [a, a, 'ayer', [sumarDias(a, -1), sumarDias(a, -1), 'anteayer']] }
  if (p === 'semana-1') { const l = sumarDias(lunesDe(h), -7); return [l, sumarDias(l, 6), 'la semana pasada', [sumarDias(l, -7), sumarDias(l, -1), 'la anterior']] }
  if (p === 'mes') {
    const m = mesAnterior(h.slice(0, 7)), dd = Math.min(Number(h.slice(8)), Number(finDeMes(m).slice(8)))
    return [`${h.slice(0, 7)}-01`, h, 'este mes', [`${m}-01`, `${m}-${String(dd).padStart(2, '0')}`, 'mismos días del mes pasado']]
  }
  if (p === 'mes-1') { const m = mesAnterior(h.slice(0, 7)), m2 = mesAnterior(m); return [`${m}-01`, finDeMes(m), 'el mes pasado', [`${m2}-01`, finDeMes(m2), 'el anterior']] }
  if (p === 'anio') return [`${h.slice(0, 4)}-01-01`, h, 'este año', null]
  if (p?.startsWith('dias-')) { const n = Number(p.slice(5)); return [sumarDias(h, -(n - 1)), h, `últimos ${n} días`, [sumarDias(h, -(2 * n - 1)), sumarDias(h, -n), `los ${n} anteriores`]] }
  const l = lunesDe(h), n = Math.round((Date.parse(h) - Date.parse(l)) / 864e5)   // semana: lunes → hoy
  return [l, h, 'esta semana', [sumarDias(l, -7), sumarDias(l, n - 7), 'mismos días de la semana pasada']]
}
const textoRango = (d, h) => (d === h ? diaCorto(d) : `${diaCorto(d)} → ${diaCorto(h)}`)

/* ------------------------------------------------------------------ formato */
const n2 = (n) => Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const usd = (n) => `${n < 0 ? '−' : ''}$${n2(Math.abs(n))}`
const bs = (n) => `${n < 0 ? '−' : ''}Bs ${n2(Math.abs(n))}`
const ent = (n) => Number(n || 0).toLocaleString('es-VE', { maximumFractionDigits: 2 })
const pct = (n) => `${Math.round(n * 100)} %`
function barra(v, max, largo = 8) {
  const k = max > 0 ? Math.max(v > 0 ? 1 : 0, Math.round((v / max) * largo)) : 0
  return '▰'.repeat(k) + '▱'.repeat(largo - k)
}
function cambio(ahora, antes) {
  if (!antes && !ahora) return '➖ igual'
  if (!antes) return '🆕 antes no hubo'
  const c = (ahora - antes) / antes
  if (Math.abs(c) < 0.005) return '➖ igual'
  return c > 0 ? `📈 +${pct(c)}` : `📉 −${pct(-c)}`
}
const junto = (lineas) => lineas.filter((l) => l !== null && l !== undefined && l !== false).filter((l, i, a) => !(l === '' && (i === 0 || a[i - 1] === ''))).join('\n').trim()

const ORIGEN = { whatsapp: '💬 WhatsApp', instagram: '📸 Instagram', web: '🌐 Web', tienda: '🏪 Tienda', telefono: '📞 Teléfono', otro: '✳️ Otro' }
const METODO = { pago_movil: '📱 Pago móvil', zelle: '💳 Zelle', binance: '🪙 Binance', efectivo_usd: '💵 Efectivo $', efectivo_bs: '💴 Efectivo Bs', otro: '✳️ Otro', capital: '🏛️ Capital (socios)', '': '❔ Sin definir' }
const CORTO = { pendiente: '⏳ sin pagar', por_verificar: '💸 por verificar', pagado: '✅ por preparar', preparando: '💐 preparando', en_camino: '🛵 en camino' }
const ESTADO = { pendiente: '⏳ Pendientes de pago', por_verificar: '💸 Pago por verificar', pagado: '✅ Pagados (por preparar)', preparando: '💐 En preparación', en_camino: '🛵 En camino' }

/* ------------------------------------------------------------------ lectura */
// PostgREST devuelve como mucho 1000 filas por consulta en Supabase: se leen por páginas.
async function todo(db, ruta, max = 50000) {
  const filas = []
  for (let desde = 0; desde < max; desde += 1000) {
    const f = await db(`${ruta}${ruta.includes('?') ? '&' : '?'}limit=1000&offset=${desde}`)
    if (!f?.length) break
    filas.push(...f)
    if (f.length < 1000) break
  }
  return filas
}
const enc = encodeURIComponent
const cobradosEntre = (db, d, h, campos = 'codigo,origen,ramo_nombre,cantidad,total,metodo,delivery_pagado,cliente_nombre,cliente_telefono,pagado_el') =>
  todo(db, `pedidos?select=${campos}&estado=in.(${COBRADO.join(',')})&and=(pagado_el.gte.${enc(inicio(d))},pagado_el.lt.${enc(fin(h))})&order=id`)

/* ------------------------------------------------------------------ respuestas */
export async function responder(c, ctx) {
  const f = { cotizar, calculo, ayuda, resumen, ventas, visitas, inventario, finanzas, pedidos, clientes, comanda, pagos, tasa: tasaDia, delivery, precio }[c.tipo]
  if (!f) return null
  try { return await f(c, ctx) }
  catch (e) {
    if (/ 403/.test(e.message)) return '⚠️ El bot todavía no tiene permiso para leer esa parte del panel. En el servidor corre:\n`bash /opt/ikorart/scripts/negocio-vps.sh`'
    if (/ 404/.test(e.message)) return '⚠️ Esa parte del panel todavía no está instalada en el servidor (falta correr *negocio-vps.sh*).'
    throw e
  }
}

function ayuda() {
  return junto([
    '*🤖 Asistente del panel*',
    '_Solo respondo esto aquí en el grupo, a cualquier hora._',
    '',
    '📊 *resumen* — cómo vamos hoy y en la semana',
    '💰 *ventas* — _hoy, ayer, semana, mes, mes pasado, 30 días…_',
    '👥 *visitas* — cuántos entraron a la web y desde dónde',
    '🌹 *inventario* — o _¿cuántas rosas hay?_',
    '📒 *finanzas* — gastos, ganancia y saldo de cada cuenta',
    '📋 *pedidos* — pendientes y entregas de hoy y mañana',
    '⭐ *clientes* — los que más compran',
    '',
    '*Lo mismo que le diría a un cliente*',
    '💐 *precio del Granate* · *precios de rosas* · *catálogo*',
    '🚚 *delivery a Mañongo* · *zonas de delivery*',
    '💳 *datos de pago* · 💱 *tasa*',
    '*Cotizar con los costos del panel*',
    '🧾 *cotiza 24 rosas rojas, 5 papeles coreanos y 15 varas de rusco* — costo de cada cosa, total y precio sugerido',
    '🧾 *cotiza el granate* · _cotiza el marquesa + 1 caja_ · _… y lo vendo en 60$_ → te dice cuánto te queda',
    '✨ *sugiéreme un ramo de 40 rosas* — pone el follaje, el papel y el lazo como en el catálogo y te da un precio recomendado',
    '',
    '🧮 *¿cuánto es 25$?* · _20$ + 3$_ · _2 x 15$_ · _1000 bs en $_ → bolívares a la tasa del día + Pago Móvil',
    '📝 *mándame la comanda* — la planilla para reenviarle a un cliente',
    '',
    '↩️ _Para marcar un pedido, responde a su comanda con *pagado*, *preparando*, *en camino*, *entregado* o *cancelado*._',
  ])
}

async function ventas(c, { db }) {
  const [d, h, nombre, antes] = rango(c.periodo || 'semana')
  const [vs, previas] = await Promise.all([cobradosEntre(db, d, h), antes ? cobradosEntre(db, antes[0], antes[1], 'total') : null])
  const total = vs.reduce((a, p) => a + Number(p.total), 0)
  const cabeza = [`*💰 Ventas · ${nombre}*`, `_${textoRango(d, h)}_`, '']
  if (!vs.length) return junto([...cabeza, '🌱 Todavía no hay ventas cobradas en este período.', previas?.length ? `_(${antes[2]}: ${previas.length} · ${usd(previas.reduce((a, p) => a + Number(p.total), 0))})_` : null])
  const totalAntes = previas ? previas.reduce((a, p) => a + Number(p.total), 0) : null
  const porOrigen = agrupar(vs, (p) => p.origen)
  const porMetodo = agrupar(vs, (p) => p.metodo || '')
  const ramos = new Map()
  for (const p of vs) if (p.ramo_nombre) ramos.set(p.ramo_nombre, (ramos.get(p.ramo_nombre) || 0) + Number(p.cantidad || 1))
  const top = [...ramos].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const maxO = Math.max(...[...porOrigen.values()].map((x) => x.total))
  return junto([
    ...cabeza,
    `🧾 Pedidos cobrados: *${vs.length}*`,
    `💵 Vendido: *${usd(total)}*`,
    `🎯 Ticket promedio: *${usd(total / vs.length)}*`,
    totalAntes !== null ? `${cambio(total, totalAntes)} _vs ${antes[2]} (${usd(totalAntes)})_` : null,
    '',
    '*Por canal*',
    ...[...porOrigen].sort((a, b) => b[1].total - a[1].total).map(([o, x]) => `${ORIGEN[o] || o}  ${barra(x.total, maxO)}  ${x.n} · ${usd(x.total)}`),
    '',
    top.length ? '*💐 Más vendidos*' : null,
    ...top.map(([r, n], i) => `${['🥇', '🥈', '🥉', '4.', '5.'][i]} ${r} × ${ent(n)}`),
    top.length ? '' : null,
    '*Cómo pagaron*',
    ...[...porMetodo].sort((a, b) => b[1].total - a[1].total).map(([m, x]) => `${METODO[m] || m}: ${usd(x.total)} _(${x.n})_`),
  ])
}

function agrupar(filas, clave) {
  const m = new Map()
  for (const p of filas) { const k = clave(p); const x = m.get(k) || { n: 0, total: 0 }; x.n++; x.total += Number(p.total || 0); m.set(k, x) }
  return m
}

// De dónde llegó cada persona: su primera visita que no fue interna. El navegador de Instagram casi nunca
// manda de dónde viene, así que también cuenta como Instagram.
function fuente(v) {
  const o = sinAcentos(v.origen)
  if (v.navegador === 'Instagram' || /instagram|^ig$/.test(o)) return '📸 Instagram'
  if (v.navegador === 'Facebook' || /facebook|^fb$/.test(o)) return '📘 Facebook'
  if (/whatsapp|^wa$/.test(o)) return '💬 WhatsApp'
  if (/google/.test(o)) return '🔎 Google'
  if (/tiktok/.test(o)) return '🎵 TikTok'
  if (!o || o === 'directo') return '🔗 Directo / enlace'
  return `🌐 ${v.origen}`
}

async function visitas(c, { db }) {
  const [d, h, nombre, antes] = rango(c.periodo || 'semana')
  const filas = await todo(db, `visitas?select=visitante,sesion,evento,origen,navegador,dispositivo,creada&and=(creada.gte.${enc(inicio(d))},creada.lt.${enc(fin(h))})&order=creada.asc`, 200000)
  const previas = antes ? await todo(db, `visitas?select=visitante&evento=eq.vista&and=(creada.gte.${enc(inicio(antes[0]))},creada.lt.${enc(fin(antes[1]))})`, 200000) : null
  const cabeza = [`*📊 Página web · ${nombre}*`, `_${textoRango(d, h)}_`, '']
  if (!filas.length) return junto([...cabeza, '🌱 No hubo visitas en este período.', '_Las visitas del panel y de quien tiene la sesión abierta no se cuentan._'])
  const personas = new Map()
  for (const v of filas) if (!personas.has(v.visitante) && sinAcentos(v.origen) !== 'interno') personas.set(v.visitante, v)
  for (const v of filas) if (!personas.has(v.visitante)) personas.set(v.visitante, v)
  const n = personas.size
  const sesiones = new Set(filas.map((v) => v.sesion)).size
  const vistas = filas.filter((v) => v.evento === 'vista').length
  const fuentes = new Map()
  for (const v of personas.values()) { const k = fuente(v); fuentes.set(k, (fuentes.get(k) || 0) + 1) }
  const maxF = Math.max(...fuentes.values())
  const hicieron = (e) => new Set(filas.filter((v) => v.evento === e).map((v) => v.visitante)).size
  const disp = new Map()
  for (const v of personas.values()) disp.set(v.dispositivo || 'Otro', (disp.get(v.dispositivo || 'Otro') || 0) + 1)
  const icono = { 'Móvil': '📱', Tablet: '📲', Escritorio: '💻' }
  const nAntes = previas ? new Set(previas.map((v) => v.visitante)).size : null
  const ws = hicieron('whatsapp'), ped = hicieron('pedido')
  return junto([
    ...cabeza,
    `👥 Personas: *${ent(n)}*`,
    `🔁 Visitas (sesiones): ${ent(sesiones)}`,
    `👀 Páginas vistas: ${ent(vistas)}`,
    nAntes !== null ? `${cambio(n, nAntes)} _personas vs ${antes[2]} (${ent(nAntes)})_` : null,
    '',
    '*¿De dónde llegaron?*',
    ...[...fuentes].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, x]) => `${k}  ${barra(x, maxF)}  ${ent(x)} _(${pct(x / n)})_`),
    '',
    '*¿Qué hicieron?*',
    `💐 Vieron un ramo: ${ent(hicieron('ramo'))}`,
    `💬 Tocaron WhatsApp: ${ent(ws)}${n ? ` _(${pct(ws / n)})_` : ''}`,
    `🛒 Hicieron pedido en la web: ${ent(ped)}`,
    hicieron('instagram') ? `📸 Fueron a Instagram: ${ent(hicieron('instagram'))}` : null,
    hicieron('resena') ? `⭐ Dejaron reseña: ${ent(hicieron('resena'))}` : null,
    '',
    [...disp].sort((a, b) => b[1] - a[1]).map(([k, x]) => `${icono[k] || '🖥️'} ${k} ${pct(x / n)}`).join(' · '),
  ])
}

async function inventario(c, { db }) {
  const filas = await db('inventario?select=*&activo=eq.true&order=grupo.asc,nombre.asc&limit=1000')
  if (!filas?.length) return '🌱 El inventario está vacío. Carga las flores en el panel → *Negocio → Inventario*.'
  // «¿cuántas rosas hay?» → solo ese grupo
  const palabras = c.texto.split(' ').filter((w) => w.length > 2)
  const raiz = (w) => sinAcentos(w).replace(/(es|s)$/, '')
  const grupos = [...new Set(filas.map((f) => f.grupo))]
  const elegidos = grupos.filter((g) => palabras.some((w) => raiz(w) === raiz(g) || sinAcentos(g).split(' ').some((p) => raiz(p) === raiz(w))))
  const lista = elegidos.length ? filas.filter((f) => elegidos.includes(f.grupo)) : filas
  const estado = (f) => (Number(f.stock) <= 0 ? '🔴' : Number(f.minimo) > 0 && Number(f.stock) < Number(f.minimo) ? '🟠' : '🟢')
  const agotados = lista.filter((f) => Number(f.stock) <= 0)
  const bajos = lista.filter((f) => Number(f.stock) > 0 && Number(f.minimo) > 0 && Number(f.stock) < Number(f.minimo))
  const valor = lista.reduce((a, f) => a + Math.max(0, Number(f.valor || 0)), 0)
  const porGrupo = new Map()
  for (const f of lista) porGrupo.set(f.grupo, [...(porGrupo.get(f.grupo) || []), f])
  const unidad = (f) => (f.unidad && f.unidad !== 'unidad' ? ` ${f.unidad}` : '')
  const repetidos = new Set(lista.map((f) => f.nombre).filter((x, i, a) => a.indexOf(x) !== i))
  const nom = (f) => (repetidos.has(f.nombre) ? `${f.nombre} _(${f.codigo})_` : f.nombre)
  const pos = (f) => Math.max(0, Number(f.stock))
  const negativos = lista.filter((f) => Number(f.stock) < 0)
  // la rosa llega en paquetes de 24: «30» también se muestra como «1 paq + 6»
  const paq = (f) => {
    const p = Number(f.por_paquete || 1), n = pos(f)
    if (p <= 1 || n < p) return ''
    const enteros = Math.floor(n / p), resto = Math.round((n - enteros * p) * 100) / 100
    return ` _(${enteros} paq${resto ? ` + ${ent(resto)}` : ''})_`
  }
  return junto([
    `*🌹 Inventario${elegidos.length ? ` · ${elegidos.join(', ')}` : ''}*`,
    `_${diaCorto(hoy())}_`,
    '',
    agotados.length || bajos.length ? '*🛒 Hay que comprar*' : '✨ Todo con stock suficiente.',
    ...agotados.map((f) => `🔴 ${nom(f)} — *agotado*`),
    ...bajos.map((f) => `🟠 ${nom(f)} — quedan *${ent(f.stock)}*${unidad(f)} _(mín. ${ent(f.minimo)})_`),
    '',
    ...[...porGrupo].flatMap(([g, fs]) => [
      `*${g}* · ${ent(fs.reduce((a, f) => a + pos(f), 0))}`,
      ...fs.map((f) => `${estado(f)} ${nom(f)}: ${ent(pos(f))}${unidad(f)}${paq(f)}`),
      '',
    ]),
    `💼 Valor en stock: *${usd(valor)}* _(a costo)_`,
    negativos.length ? `⚠️ _${negativos.length === 1 ? '1 flor sale' : `${negativos.length} flores salen`} en negativo en el sistema (se vendió más de lo que se cargó): revisa las entradas en el panel._` : null,
    '_🟢 bien · 🟠 bajo el mínimo · 🔴 agotado_',
  ])
}

async function finanzas(c, { db, tasa }) {
  const [d, h, nombre] = rango(c.periodo || 'mes')
  const [vs, gs, movs, cuentas, todosCobrados, todosGastos, t, aportes] = await Promise.all([
    cobradosEntre(db, d, h),
    todo(db, `gastos?select=categoria,monto,cuenta&and=(fecha.gte.${d},fecha.lte.${h})`),
    todo(db, `movimientos?select=cantidad,costo_unit&motivo=in.(venta,devolucion)&and=(fecha.gte.${enc(inicio(d))},fecha.lt.${enc(fin(h))})`),
    db('cuentas?select=codigo,nombre,moneda,saldo_inicial,orden&order=orden'),
    todo(db, `pedidos?select=metodo,total,monto_bs,tasa&estado=in.(${COBRADO.join(',')})&metodo=neq.`),
    todo(db, 'gastos?select=cuenta,monto,monto_bs,tasa'),
    tasa().catch(() => null),
    todo(db, 'aportes?select=monto').catch(() => []),   // capital de los socios (si ya existe la tabla)
  ])
  const ingresos = vs.reduce((a, p) => a + Number(p.total), 0)
  const motorizados = vs.reduce((a, p) => a + Number(p.delivery_pagado || 0), 0)
  // lo pagado con el capital de los socios no sale de las ventas: no resta a la ganancia (igual que el panel)
  const conCapital = gs.filter((g) => g.cuenta === 'capital').reduce((a, g) => a + Number(g.monto), 0)
  const gastos = gs.filter((g) => g.cuenta !== 'capital').reduce((a, g) => a + Number(g.monto), 0)
  const egresos = gastos + motorizados
  const ganancia = ingresos - egresos
  const flores = movs.reduce((a, m) => a - Number(m.cantidad) * Number(m.costo_unit || 0), 0)
  const porCat = new Map()
  for (const g of gs) if (g.cuenta !== 'capital') porCat.set(g.categoria, (porCat.get(g.categoria) || 0) + Number(g.monto))
  if (motorizados) porCat.set('Motorizados', motorizados)
  const maxC = Math.max(0, ...porCat.values())
  const tv = Number(t?.valor) || null
  // saldo de cada cuenta: lo inicial + lo cobrado − lo gastado (igual que el panel)
  const saldos = (cuentas || []).map((cu) => {
    const enBs = cu.moneda === 'Bs'
    const entra = todosCobrados.filter((p) => p.metodo === cu.codigo).reduce((a, p) => a + (enBs ? Number(p.monto_bs ?? (p.tasa ? p.total * p.tasa : 0)) : Number(p.total)), 0)
      + (cu.codigo === 'capital' ? aportes.reduce((a, x) => a + Number(x.monto), 0) : 0)
    const sale = todosGastos.filter((g) => g.cuenta === cu.codigo).reduce((a, g) => a + (enBs ? Number(g.monto_bs ?? (g.tasa ? g.monto * g.tasa : tv ? g.monto * tv : 0)) : Number(g.monto)), 0)
    return { cu, saldo: Number(cu.saldo_inicial) + entra - sale, usado: entra || sale || Number(cu.saldo_inicial) }
  }).filter((x) => x.usado)
  const totalUsd = saldos.reduce((a, x) => a + (x.cu.moneda === 'Bs' ? (tv ? x.saldo / tv : 0) : x.saldo), 0)
  const resultado = !ingresos && !ganancia ? '➖ Sin movimiento' : ganancia > Math.max(1, ingresos * 0.02) ? '🟢 Ganancia' : ganancia < -Math.max(1, ingresos * 0.02) ? '🔴 Pérdida' : '🟡 Tablas'
  return junto([
    `*📒 Finanzas · ${nombre}*`,
    `_${textoRango(d, h)}_`,
    '',
    `💵 Vendido: *${usd(ingresos)}* _(${vs.length} ${vs.length === 1 ? 'pedido' : 'pedidos'})_`,
    `💸 Gastos: *${usd(egresos)}*${motorizados ? ` _(incluye ${usd(motorizados)} de motorizados)_` : ''}`,
    conCapital ? `🏛️ Pagado con capital: ${usd(conCapital)} _(aparte, no resta)_` : null,
    `✨ ${resultado}: *${usd(ganancia)}*${ingresos ? ` · margen ${pct(ganancia / ingresos)}` : ''}`,
    flores ? `🌹 Flores usadas: ${usd(flores)} _(a costo)_` : null,
    '',
    porCat.size ? '*¿En qué se gastó?*' : null,
    ...[...porCat].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${barra(v, maxC, 6)} ${k}: ${usd(v)}`),
    porCat.size ? '' : null,
    saldos.length ? '*🏦 Saldo por cuenta*' : null,
    ...saldos.map(({ cu, saldo }) => `${METODO[cu.codigo] || '•'}: *${cu.moneda === 'Bs' ? bs(saldo) : usd(saldo)}*${cu.moneda === 'Bs' && tv ? ` _≈ ${usd(saldo / tv)}_` : ''}`),
    saldos.length ? `💰 Total ≈ *${usd(totalUsd)}*${tv ? ` _(tasa BCV ${n2(tv)})_` : ''}` : null,
  ])
}

const cuando = (p) => [p.para_fecha ? diaCorto(p.para_fecha) : '', p.para_hora || p.para_texto].filter(Boolean).join(' ')
const lineaCorta = (p) => `#${p.codigo} · ${String(p.cliente_nombre || 'Sin nombre').split(' ').slice(0, 2).join(' ')} · ${p.ramo_nombre || 'pedido'} · ${usd(Number(p.total))}${cuando(p) ? ` · 📅 ${cuando(p)}` : ''}`

async function pedidos(c, { db }) {
  const h = hoy(), m = sumarDias(h, 1)
  const [abiertos, entregadosHoy] = await Promise.all([
    db(`pedidos?select=codigo,estado,cliente_nombre,ramo_nombre,total,para_fecha,para_hora,para_texto,entrega,zona&estado=in.(${ABIERTO.join(',')})&order=para_fecha.asc.nullslast,creado.asc&limit=300`),
    db(`pedidos?select=codigo&estado=eq.entregado&entregado_el=gte.${enc(inicio(h))}&limit=300`),
  ])
  if (!abiertos?.length) return junto(['*📋 Pedidos abiertos*', '', '✨ No hay pedidos abiertos.', entregadosHoy?.length ? `🎉 Entregados hoy: *${entregadosHoy.length}*` : null])
  const dia = (x) => abiertos.filter((p) => p.para_fecha === x && p.estado !== 'pendiente')
  const lista = (ps, max = 8) => [...ps.slice(0, max).map((p) => `• ${lineaCorta(p)}`), ps.length > max ? `_…y ${ps.length - max} más (ver el panel)_` : null]
  const entregaDe = (p) => (p.entrega === 'delivery' ? `🚚 ${p.zona || 'delivery'}` : '🏠 retiro')
  return junto([
    '*📋 Pedidos abiertos*',
    `_${diaCorto(h)}_`,
    '',
    `📦 Abiertos: *${abiertos.length}*${entregadosHoy?.length ? ` · 🎉 entregados hoy: *${entregadosHoy.length}*` : ''}`,
    '',
    `*📅 Para hoy (${dia(h).length})*`,
    ...(dia(h).length ? dia(h).map((p) => `• #${p.codigo} · ${p.ramo_nombre || 'pedido'} · ${p.para_hora || p.para_texto || 'sin hora'} · ${entregaDe(p)} · ${CORTO[p.estado]}`) : ['_Nada agendado._']),
    '',
    dia(m).length ? `*📅 Mañana (${dia(m).length})*` : null,
    ...dia(m).map((p) => `• #${p.codigo} · ${p.ramo_nombre || 'pedido'} · ${p.para_hora || p.para_texto || 'sin hora'} · ${entregaDe(p)}`),
    dia(m).length ? '' : null,
    ...Object.keys(ESTADO).flatMap((e) => {
      const ps = abiertos.filter((p) => p.estado === e)
      return ps.length ? [`*${ESTADO[e]} (${ps.length})*`, ...lista(ps), ''] : []
    }),
  ])
}

async function clientes(c, { db }) {
  const [d, h, nombre] = rango(c.periodo || 'mes')
  const vs = await cobradosEntre(db, d, h)
  if (!vs.length) return junto([`*⭐ Clientes · ${nombre}*`, '', '🌱 Todavía no hay ventas cobradas en este período.'])
  const m = new Map()
  for (const p of vs) {
    const k = String(p.cliente_telefono || '').replace(/\D/g, '').slice(-10) || sinAcentos(p.cliente_nombre) || p.codigo
    const x = m.get(k) || { nombre: p.cliente_nombre || 'Sin nombre', n: 0, total: 0 }
    x.n++; x.total += Number(p.total); m.set(k, x)
  }
  const top = [...m.values()].sort((a, b) => b.total - a.total).slice(0, 7)
  const repiten = [...m.values()].filter((x) => x.n > 1).length
  return junto([
    `*⭐ Clientes · ${nombre}*`,
    `_${textoRango(d, h)}_`,
    '',
    `👥 Compraron: *${m.size}* ${m.size === 1 ? 'persona' : 'personas'}`,
    repiten ? `🔁 Repitieron: *${repiten}*` : null,
    '',
    '*Los que más compraron*',
    ...top.map((x, i) => `${['🥇', '🥈', '🥉', '4.', '5.', '6.', '7.'][i]} ${x.nombre.split(' ').slice(0, 2).join(' ')} — ${usd(x.total)} _(${x.n} ${x.n === 1 ? 'pedido' : 'pedidos'})_`),
  ])
}

async function resumen(c, { db, tasa }) {
  const h = hoy(), [ls, , , antes] = rango('semana')
  const [semana, semanaAntes, abiertos, inv, vis, t] = await Promise.all([
    cobradosEntre(db, ls, h, 'total,pagado_el'),
    cobradosEntre(db, antes[0], antes[1], 'total'),
    db(`pedidos?select=estado,para_fecha&estado=in.(${ABIERTO.join(',')})&limit=500`),
    db('inventario?select=stock,minimo&activo=eq.true&limit=1000').catch(() => []),
    todo(db, `visitas?select=visitante,origen,navegador&creada=gte.${enc(inicio(h))}`, 50000).catch(() => []),
    tasa().catch(() => null),
  ])
  const deHoy = semana.filter((p) => diaDe(p.pagado_el) === h)
  const suma = (ps) => ps.reduce((a, p) => a + Number(p.total), 0)
  const cuenta = (e) => (abiertos || []).filter((p) => p.estado === e).length
  const paraHoy = (abiertos || []).filter((p) => p.para_fecha === h && p.estado !== 'pendiente').length
  const agotados = (inv || []).filter((f) => Number(f.stock) <= 0).length
  const bajos = (inv || []).filter((f) => Number(f.stock) > 0 && Number(f.minimo) > 0 && Number(f.stock) < Number(f.minimo)).length
  const personas = new Map()
  for (const v of vis) if (!personas.has(v.visitante)) personas.set(v.visitante, v)
  const ig = [...personas.values()].filter((v) => fuente(v).includes('Instagram')).length
  return junto([
    '*📊 Resumen Ikorart*',
    `_${diaCorto(h)}_`,
    '',
    '*💰 Ventas*',
    `Hoy: *${deHoy.length}* · ${usd(suma(deHoy))}`,
    `Semana: *${semana.length}* · ${usd(suma(semana))}  ${cambio(suma(semana), suma(semanaAntes))}`,
    '',
    '*📋 Pedidos*',
    `📅 Para entregar hoy: *${paraHoy}*`,
    `⏳ Por pagar: ${cuenta('pendiente')} · 💸 Por verificar: ${cuenta('por_verificar')}`,
    `✅ Por preparar: ${cuenta('pagado')} · 💐 Preparando: ${cuenta('preparando')} · 🛵 En camino: ${cuenta('en_camino')}`,
    '',
    '*👥 Web hoy*',
    `${ent(personas.size)} ${personas.size === 1 ? 'persona' : 'personas'}${ig ? ` · 📸 ${ent(ig)} desde Instagram` : ''}`,
    '',
    '*🌹 Inventario*',
    agotados || bajos ? `🔴 Agotados: ${agotados} · 🟠 Bajos: ${bajos} → escribe *inventario*` : '🟢 Todo con stock',
    t?.valor ? `\n💱 Tasa BCV: ${n2(t.valor)} Bs` : null,
  ])
}

/* ------------------------------------------------------------------ lo que se le diría a un cliente */
const EMOJI_CAT = { rosas: '🌹', girasoles: '🌻', gerberas: '🌼', lirios: '🤍', mixto: '💐' }
const emojiCat = (c) => EMOJI_CAT[sinAcentos(c)] || '💐'
const nombrePago = (p) => (p.id === 'bolivares' ? 'Pago Móvil (bolívares)' : p.id === 'binance' ? 'Binance Pay (USDT)' : p.nombre)
const enBs = (v, t) => (t?.valor ? ` · Bs ${n2(v * t.valor)}` : '')

async function precio(c, { web, tasa }) {
  const [{ d, ramos }, t] = await Promise.all([web(), tasa().catch(() => null)])
  const lista = ramos.filter((r) => !r.oculto)
  const linea = (x) => `• *${x.nombre}* (${x.flores}) — *${usd(x.precio)}*${enBs(x.precio, t)}${x.disponible === false ? ' · _agotado_' : ''}`
  const nombrados = ramosNombrados(c.texto, lista)
  if (nombrados.length) {
    return junto([
      ...nombrados.slice(0, 6).flatMap((x) => [
        `${emojiCat(x.categoria)} *${x.nombre}* · ${x.flores}`,
        `💵 *${usd(x.precio)}*${enBs(x.precio, t)}`,
        x.disponible === false ? '🔴 _Agotado por ahora_' : '🟢 Disponible',
        x.descripcion ? `_${x.descripcion}_` : null,
        `👉 ${d.sitio.replace(/\/+$/, '')}/catalogo#ramo-${x.id}`,
        '',
      ]),
      t?.valor ? `_Bs a la tasa euro BCV de hoy (${n2(t.valor)})._` : null,
    ])
  }
  const cats = categoriasNombradas(c.texto, lista)
  const elegidas = cats.length ? cats : [...new Set(lista.map((x) => x.categoria))]
  return junto([
    `*💐 ${cats.length ? `Ramos de ${cats.join(' y ').toLowerCase()}` : 'Catálogo y precios'}*`,
    '',
    ...elegidas.flatMap((cat) => [`${emojiCat(cat)} *${cat}*`, ...lista.filter((x) => x.categoria === cat).sort((a, b) => a.precio - b.precio).map(linea), '']),
    t?.valor ? `_Bs a la tasa euro BCV de hoy (${n2(t.valor)})._` : null,
    `👉 ${d.sitio.replace(/\/+$/, '')}/catalogo`,
  ])
}

async function delivery(c, { web }) {
  const { d } = await web()
  const z = zonaDe(c.texto, d.zonas || [])
  if (z) {
    return junto([
      `🚚 *Delivery a ${z.lugar}*: *${usd(z.precio)}*`,
      '_Se suma al total del ramo._',
      '',
      '🏠 Retiro en el estudio: *gratis*',
    ])
  }
  const lugar = c.texto.match(/\b(?:a|hasta|para|en) ([a-z0-9 ]{3,40})$/)?.[1]
  return junto([
    lugar && !/^(domicilio|la casa|casa)$/.test(lugar) ? `🤔 _«${lugar}» no está en las zonas cargadas: se cotiza aparte (tiene costo adicional)._\n` : null,
    '*🚚 Delivery en Valencia* · _por zona, se suma al total_',
    '',
    ...(d.zonas || []).flatMap((x) => [`*${usd(x.precio)}*`, x.lugares.join(', '), '']),
    '🏠 Retiro en el estudio: *gratis*',
  ])
}

async function pagos(c, { web }) {
  const { d } = await web()
  const ps = d.pagos || []
  const quiere = ps.filter((p) => (p.id === 'bolivares' && /pago movil|bolivares|\bbs\b/.test(c.texto)) || c.texto.includes(sinAcentos(p.id)) || c.texto.includes(sinAcentos(p.nombre)))
  const lista = quiere.length ? quiere : ps
  return junto([
    quiere.length ? null : '*💳 Formas de pago*',
    quiere.length ? null : '',
    ...lista.flatMap((p) => [
      `*${nombrePago(p)}*`,
      ...(p.datos || []).map((x) => `${x.etiqueta}: ${x.valor}`),
      '',
    ]),
    '_Precios en $; en bolívares a la tasa euro BCV del día. Envíanos la captura del pago por aquí 📸_',
  ])
}

async function tasaDia(c, { tasa }) {
  const t = await tasa().catch(() => null)
  if (!t?.valor) return '💱 Ahora no logro consultar la tasa del BCV. Intenta en unos minutos.'
  const monto = montoPedido(c.texto) || Number(c.texto.match(/\b(\d+(?:[.,]\d+)?)\b/)?.[1]?.replace(',', '.')) || null
  return junto([
    `💱 *Tasa euro BCV*${t.fecha ? ` _(${diaCorto(diaDe(t.fecha))})_` : ''}: *Bs ${n2(t.valor)}*`,
    monto ? `💵 ${usd(monto)} = *Bs ${n2(monto * t.valor)}*` : null,
  ])
}

// La planilla para reenviarle a un cliente: va sola, sin nada del equipo, para que se pueda reenviar tal cual.
async function comanda(c, { web }) {
  const { d } = await web()
  const pagosTxt = (d.pagos || []).map((p) => (p.id === 'bolivares' ? 'Pago Móvil' : p.id === 'binance' ? 'Binance' : p.nombre)).join(' / ')
  return junto([
    `📝 *Comanda ${d.marca?.nombre || 'Ikorart'}*`,
    'Para agendar tu pedido, respóndeme con estos datos 💐',
    '',
    '💐 *Ramo:* ',
    '🎨 *Color:* ',
    '🚚 *Delivery o 🏠 retiro:* ',
    '📍 *Dirección (si es delivery):* ',
    '📅 *Fecha y hora de entrega:* ',
    '💌 *Mensaje de la tarjeta:* ',
    '👤 *Tu nombre:* ',
    '📱 *Quién recibe y su teléfono:* ',
    `💳 *Forma de pago:* ${pagosTxt}`,
    '',
    `Catálogo: ${String(d.sitio || '').replace(/\/+$/, '')}/catalogo`,
  ])
}

/* ------------------------------------------------------------------ calculadora con la tasa euro BCV del día */
const MONEDA_USD = /\$|€|\b(dolares?|dolar|usd|euros?|eur|divisas?|verdes|dls)\b/
const MONEDA_BS = /\b(bs|bss|bolivares?|bolos?)\b/
const PIDE_CUENTA = /\b(cuanto (es|son|seria|serian|sale|salen|da|dan|queda|quedan)|calcul\w*|convierte|convertir|cambia|pasa(me|r)? (a|en) (bs|bolivares|dolares|\$)|en (bs|bolivares|dolares)|a (bs|bolivares)|pago movil (de|por|para)|cobra(r|le)? \$?\d)\b/

// «1.500,50» · «1,500» · «25.5» · «25,5» → número (en Venezuela la coma es el decimal)
function numero(x) {
  x = x.replace(/\s/g, '')
  if (x.includes('.') && x.includes(',')) return Number(x.replace(/\./g, '').replace(',', '.'))
  const sep = x.includes(',') ? ',' : x.includes('.') ? '.' : ''
  if (!sep) return Number(x)
  const partes = x.split(sep)
  if (partes.length > 2 || (partes.length === 2 && partes[1].length === 3)) return Number(partes.join(''))   // miles
  return Number(partes.join('.'))
}

// Una cuenta sencilla (+ − × ÷ y paréntesis), sin eval.
function evaluar(expr) {
  const tokens = expr.match(/\d[\d.,]*|[+\-*/()]/g)
  if (!tokens) return null
  let i = 0
  const ver = () => tokens[i]
  function factor() {
    const t = tokens[i++]
    if (t === '(') { const v = suma(); if (tokens[i++] !== ')') throw new Error('paréntesis'); return v }
    if (t === '-') return -factor()
    if (t && /^\d/.test(t)) { const v = numero(t); if (!Number.isFinite(v)) throw new Error('número'); return v }
    throw new Error('cuenta')
  }
  function producto() {
    let v = factor()
    while (ver() === '*' || ver() === '/') { const op = tokens[i++]; const w = factor(); v = op === '*' ? v * w : v / w }
    return v
  }
  function suma() {
    let v = producto()
    while (ver() === '+' || ver() === '-') { const op = tokens[i++]; const w = producto(); v = op === '+' ? v + w : v - w }
    return v
  }
  try { const v = suma(); return i === tokens.length && Number.isFinite(v) ? v : null } catch { return null }
}

export function calcular(texto) {
  const s = sinAcentos(texto).replace(/[¿?¡!]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/\d/.test(s) || s.length > 120) return null
  if (/\b\d{1,2} ?(am|pm|de la (manana|tarde|noche))\b|\b\d{1,2}:\d{2}\b/.test(s)) return null   // una hora, no un monto
  const soloCuenta = s.replace(new RegExp(MONEDA_USD.source, 'g'), ' ').replace(/\b(x|por|mas|menos|entre)\b|×|÷/g, ' ').replace(/[\d.,\s+\-*/()]/g, '') === ''
  const conMoneda = MONEDA_USD.test(s) || MONEDA_BS.test(s)
  const aDivisa = /\b(en|a) (\$|dolares?|usd|divisas?|euros?)/.test(s)
  if (!(PIDE_CUENTA.test(s) || aDivisa || (soloCuenta && MONEDA_USD.test(s)))) return null
  if (!conMoneda && !/\bcuanto (es|son|seria|serian)\b|\bcalcul|\bpago movil/.test(s)) return null
  // de bolívares a dólares solo si el monto viene en Bs y no hay dólares en la cuenta
  const aUsd = /\d ?(bs|bss|bolivares?|bolos?)\b|\b(bs|bss)\.? ?\d/.test(s) && (aDivisa || !/\$|€|\d ?(dolares?|usd|euros?|divisas?)\b/.test(s))
  const limpio = s
    .replace(new RegExp(MONEDA_USD.source, 'g'), ' ').replace(new RegExp(MONEDA_BS.source, 'g'), ' ')
    .replace(/(\d)\s*(x|×|por)\s*(?=\d|\()/g, '$1*').replace(/\b(mas)\b/g, '+').replace(/\b(menos)\b/g, '-').replace(/\b(entre)\b|÷/g, '/')
  const trozos = limpio.match(/[(\-]*\d[\d.,]*(?:\s*[+\-*/]\s*\(*\s*\d[\d.,]*\)*)*\)*/g)
  if (!trozos) return null
  const expr = trozos.sort((a, b) => b.length - a.length)[0].trim()
  const valor = evaluar(expr)
  if (!valor || valor <= 0 || valor > 1e9) return null
  return { valor, aUsd, expr: /[+\-*/]/.test(expr.replace(/^-/, '')) ? expr.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/([+\-])/g, ' $1 ').replace(/\s+/g, ' ') : null }
}

async function calculo(c, { tasa, web }) {
  const [t, { d }] = await Promise.all([tasa().catch(() => null), web()])
  if (!t?.valor) return '💱 Ahora no logro consultar la tasa euro del BCV para calcular. Intenta en unos minutos.'
  const { valor, aUsd, expr } = c.cuenta
  const fecha = t.fecha ? ` · ${diaCorto(diaDe(t.fecha))}` : ''
  if (aUsd) {
    return junto([
      expr ? `🧮 _${expr}_` : null,
      `💱 *${bs(valor)} = ${usd(valor / t.valor)}*`,
      `_Tasa euro BCV${fecha}: Bs ${n2(t.valor)}_`,
    ])
  }
  const montoBs = Math.round(valor * t.valor * 100) / 100
  const pm = (d.pagos || []).find((p) => p.id === 'bolivares')
  return junto([
    expr ? `🧮 _${expr} = ${usd(valor)}_` : null,
    `💱 *${usd(valor)} = ${bs(montoBs)}*`,
    `_Tasa euro BCV${fecha}: Bs ${n2(t.valor)}_`,
    '',
    pm?.datos?.length ? '*📱 Pago Móvil*' : null,
    ...(pm?.datos || []).map((x) => `${x.etiqueta}: ${x.valor}`),
    pm?.datos?.length ? `💵 *Monto: ${bs(montoBs)}*` : null,
  ])
}

/* ------------------------------------------------------------------ cotizar un ramo */
// Usa los mismos datos del panel (Costos): precio por unidad de cada flor y artículo y las recetas de los ramos.
// «cotiza 24 rosas rojas, 5 papeles coreanos y 15 varas de rusco» · «cotiza el granate + 1 caja y lo vendo en 25$»

const NUMEROS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, media: 0.5, medio: 0.5 }
const ALIAS = {
  ruscus: 'rusco', rusc: 'rusco', gypson: 'gypsophila', gypso: 'gypsophila', gyp: 'gypsophila', yipso: 'gypsophila', paniculata: 'gypsophila',
  hortencia: 'hortensia', alstroemeria: 'astromelia', astromeria: 'astromelia', pompom: 'pompon', liston: 'cinta', razo: 'raso',
}
const RELLENO = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'en', 'para', 'ramo', 'ramos', 'vara', 'tallo', 'pliego', 'unidad', 'hoja', 'que', 'lleve', 'lleva', 'sea', 'con', 'mas'])
/** plural → singular y sinónimos: papeles → papel, rosas → rosa, ruscus → rusco */
function raizPalabra(w0) {
  let w = ALIAS[w0] || w0
  if (w.length > 4 && /[^aeiou]es$/.test(w) && /[lnrdz]$/.test(w.slice(0, -2))) w = w.slice(0, -2)
  else if (w.length > 3 && /s$/.test(w) && !/us$/.test(w)) w = w.slice(0, -1)
  return ALIAS[w] || w
}
const palabras = (t) => sinAcentos(t).replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter(Boolean).map(raizPalabra)
const sinGenero = (w) => (w.length > 3 ? w.replace(/[aoe]$/, '') : w)
const iguales = (a, b) => a === b || sinGenero(a) === sinGenero(b)   // rojo ≈ roja, blanco ≈ blanca (rosa ≠ rosada)

/** El material que nombra un trozo de texto: el de nombre más completo; si solo dice el grupo, el principal. */
function materialEn(trozo, insumos) {
  const ps = palabras(trozo).filter((w) => !RELLENO.has(w) && !/^(paquete|paq|pqt)$/.test(w))
  if (!ps.length) return null
  let mejor = null
  for (const i of insumos) {
    const toks = palabras(i.nombre).filter((w) => !RELLENO.has(w))
    if (!toks.length || !toks.every((k) => ps.some((p) => iguales(p, k)))) continue
    if (!mejor || toks.length > mejor.n || (toks.length === mejor.n && i.principal && !mejor.i.principal)) mejor = { i, n: toks.length }
  }
  if (mejor) return mejor.i
  const delGrupo = insumos.filter((i) => palabras(i.grupo).every((k) => ps.some((p) => iguales(p, k))))
  if (!delGrupo.length) return null
  return delGrupo.find((i) => i.color && ps.some((p) => iguales(p, raizPalabra(sinAcentos(i.color))))) ?? delGrupo.find((i) => i.principal) ?? delGrupo[0]
}

export function leerCotizacion(texto, insumos, ramosCat = [], recetas = []) {
  let t = sinAcentos(texto)
    .replace(/\bmedia docena\b/g, '6').replace(/\b(\d+) docenas?\b/g, (_, n) => String(Number(n) * 12)).replace(/\b(una )?docena\b/g, '12')
    .replace(/\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|media|medio)\b(?= [a-z])/g, (w) => String(NUMEROS[w]))
  // precio de venta: «lo vendo en 60», «a 60$», «precio 60», «cobrar 60»
  let venta = null
  const pv = t.match(/\b(vend\w*|cobr\w*|precio( de venta)?|lo dejo|sale en|a cuanto)\b[^\d]{0,14}(\d+(?:[.,]\d+)?)/)
  if (pv) { venta = Number(pv[3].replace(',', '.')); t = t.replace(pv[0], ' ') }
  // un ramo del catálogo como base: «cotiza el granate»
  const base = ramosNombrados(t.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' '), ramosCat)[0] || null
  const lineas = [], noEntendi = []
  const sumar = (i, n, origen) => {
    const ya = lineas.find((l) => l.i.codigo === i.codigo)
    if (ya) ya.n += n; else lineas.push({ i, n, origen })
  }
  if (base) {
    for (const r of recetas.filter((x) => x.ramo_id === base.id)) {
      const i = r.insumo ? insumos.find((x) => x.codigo === r.insumo)
        : insumos.filter((x) => sinAcentos(x.grupo) === sinAcentos(r.grupo)).sort((a, b) => Number(b.principal) - Number(a.principal))[0]
      if (i) sumar(i, Number(r.cantidad), 'receta'); else noEntendi.push(`${ent(r.cantidad)} ${r.grupo} (de la receta)`)
    }
  }
  // «24 rosas rojas», «5 papeles coreanos», «2 paquetes de rosas», «15 varas de rusco»
  const re = /(\d+(?:[.,]\d+)?)\s*([^\d]*)/g
  for (let m; (m = re.exec(t));) {
    const n = Number(m[1].replace(',', '.'))
    const trozo = m[2].split(/\s(?:y|con|mas|e)\s|,|\+|;|\bmas\b/)[0].trim()
    if (!n || !trozo || /^(\$|usd|dolares?|bs|%|dias?)\b/.test(trozo)) continue
    const i = materialEn(trozo, insumos)
    if (!i) {
      if (palabras(trozo).some((w) => !RELLENO.has(w) && !/^(paquete|paq|pqt|ramo)$/.test(w))) noEntendi.push(`${ent(n)} ${trozo}`)
      continue
    }
    const porPaquete = /\b(paquetes?|paqs?|pqts?)\b/.test(trozo) ? Number(i.por_paquete || 1) : 1
    sumar(i, n * porPaquete, 'extra')
  }
  return { lineas, venta, base, noEntendi }
}

/* ---- sugerir follaje, papel y lazo según los ramos del catálogo ---- */
const RELLENO_FLOR = /follaje|gypso|eucalipt|pinopio|statis|green ball|estrellas/
export function rolDe(i) {
  const g = sinAcentos(i.grupo)
  if (i.tipo === 'articulo') return /papel/.test(g) ? 'papel' : /lazo/.test(g) ? 'lazo' : 'otro'
  return RELLENO_FLOR.test(g) ? 'follaje' : 'flor'
}
const principalDe = (grupo, insumos) => insumos.filter((x) => sinAcentos(x.grupo) === sinAcentos(grupo)).sort((a, b) => Number(b.principal) - Number(a.principal))[0]

/** Con las flores que pidieron, busca los ramos del catálogo de esa flor más parecidos en tamaño y calcula
 *  cuánto follaje, papel y lazo llevaría (entre dos ramos: proporcional; más grande que todos: crece más lento,
 *  porque el papel envuelve y no se multiplica con las flores). Solo agrega lo que no dijeron. */
export function sugerirRamo(lineas, insumos, ramosCat = [], recetas = []) {
  const flores = lineas.filter((l) => rolDe(l.i) === 'flor')
  const N = flores.reduce((a, l) => a + l.n, 0)
  if (!N) return null
  const cuenta = {}
  for (const l of flores) cuenta[sinAcentos(l.i.grupo)] = (cuenta[sinAcentos(l.i.grupo)] || 0) + l.n
  const grupo = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0][0]
  const refs = ramosCat.map((r) => {
    const rs = recetas.filter((x) => x.ramo_id === r.id)
    const fl = rs.filter((x) => !x.insumo)
    const x = fl.reduce((a, y) => a + Number(y.cantidad), 0)
    const suya = fl.filter((y) => sinAcentos(y.grupo) === grupo).reduce((a, y) => a + Number(y.cantidad), 0)
    let costo = 0
    for (const y of rs) {
      const i = y.insumo ? insumos.find((z) => z.codigo === y.insumo) : principalDe(y.grupo, insumos)
      costo += Number(y.cantidad) * Number(i?.costo || 0)
    }
    return { r, rs, x, parte: x ? suya / x : 0, costo, precio: Number(r.precio || 0) }
  }).filter((o) => o.x > 0 && o.rs.some((y) => y.insumo))
  let mismos = refs.filter((o) => o.parte >= 0.5), deOtra = false
  if (!mismos.length) mismos = refs.filter((o) => o.parte > 0)
  if (!mismos.length) { mismos = refs.filter((o) => o.rs.some((y) => !y.insumo && sinAcentos(y.grupo) === 'rosa')); deOtra = true }
  if (!mismos.length) return null
  mismos.sort((a, b) => a.x - b.x || a.precio - b.precio)
  const abajo = [...mismos].reverse().find((o) => o.x <= N), arriba = mismos.find((o) => o.x >= N)
  const cerca = !abajo ? arriba : !arriba ? abajo : Math.abs(Math.log(N / abajo.x)) <= Math.abs(Math.log(arriba.x / N)) ? abajo : arriba
  const otro = abajo && arriba && abajo !== arriba && abajo.x !== arriba.x ? (cerca === abajo ? arriba : abajo) : null
  const cant = (o, cod) => o.rs.filter((y) => y.insumo === cod).reduce((a, y) => a + Number(y.cantidad), 0)
  const yaDijo = new Set(lineas.map((l) => rolDe(l.i)))
  const nuevas = []
  for (const cod of [...new Set(cerca.rs.filter((y) => y.insumo).map((y) => y.insumo))]) {
    const i = insumos.find((z) => z.codigo === cod)
    if (!i) continue
    const rol = rolDe(i)
    if (rol === 'flor' || rol === 'otro' || yaDijo.has(rol)) continue
    const q1 = cant(cerca, cod)
    let q
    if (otro && cant(otro, cod) > 0) q = q1 + (cant(otro, cod) - q1) * (N - cerca.x) / (otro.x - cerca.x)
    else if (rol === 'lazo') q = q1
    else if (N > cerca.x) q = q1 * (N / cerca.x) ** (rol === 'papel' ? 0.5 : 0.8)
    else q = q1 * N / cerca.x
    q = rol === 'papel' ? Math.max(1, Math.ceil(q * 2) / 2) : Math.max(1, rol === 'lazo' ? Math.round(q) : Math.ceil(q))
    nuevas.push({ i, n: q, origen: 'sugerido' })
  }
  const margen = cerca.precio > 0 && cerca.costo > 0 ? (cerca.precio - cerca.costo) / cerca.precio : null
  return { lineas: nuevas, N, grupo, cerca, otro, deOtra, margen }
}
const COLORES_PAPEL = /\bpapel(?:es)?(?: coreanos?)? (crema|blanco|negro|rosado|rosa|rojo|dorado|plateado|kraft|beige|nude|lila|morado|azul|celeste|verde|amarillo|fucsia|vino|marron|gris|transparente|perla|palo de rosa)\b/

async function cotizar(c, { db, web }) {
  const [insumos, recetas, w] = await Promise.all([
    db('inventario?select=*&activo=eq.true&limit=1000'),
    db('recetas?select=*&limit=2000').catch(() => []),
    web().catch(() => ({ ramos: [] })),
  ])
  const ins = (insumos || []).map((i) => ({ ...i, costo: Number(i.costo || 0), por_paquete: Number(i.por_paquete || 1), costo_paquete: Number(i.costo_paquete ?? i.costo ?? 0) }))
  const { lineas, venta, base, noEntendi } = leerCotizacion(c.texto, ins, w.ramos || [], recetas || [])
  // si solo dijeron las flores (o pidieron sugerencia), completa con follaje, papel y lazo como los del catálogo
  const soloFlores = /\bsolo (las )?flores\b|\bsin (papel|follaje|lazo|sugerencia)/.test(c.texto)
  const sug = !base && !soloFlores && lineas.length && (PIDE_SUGERIR.test(c.texto) || lineas.every((l) => rolDe(l.i) === 'flor'))
    ? sugerirRamo(lineas, ins, w.ramos || [], recetas || []) : null
  if (sug) lineas.push(...sug.lineas)
  const colorPapel = c.texto.match(COLORES_PAPEL)?.[1]
  if (!lineas.length) {
    return junto([
      '🧾 *Para cotizar, dime qué lleva el ramo:*',
      '_cotiza 24 rosas rojas, 5 papeles coreanos, 15 varas de rusco y 1 lazo_',
      '_cotiza el granate_ · _cotiza el marquesa + 1 caja y lo vendo en 45$_',
      noEntendi.length ? `\n❓ No reconocí: ${noEntendi.map((x) => `«${x}»`).join(', ')}. Revisa cómo se llama en *Panel → Costos → Flores*.` : null,
    ])
  }
  const costo = lineas.reduce((a, l) => a + l.n * l.i.costo, 0)
  const sinPrecio = lineas.filter((l) => !l.i.costo)
  const nombre = (l) => {
    const u = (l.i.unidad || 'unidad').trim()
    const nom = l.i.nombre.toLowerCase() + (colorPapel && rolDe(l.i) === 'papel' ? ` ${colorPapel}` : '')
    return u !== 'unidad' ? `${ent(l.n)} ${u}${l.n === 1 ? '' : 's'} de ${nom}` : `${ent(l.n)} × ${nom}`
  }
  const sugerido = (m) => Math.ceil(costo / (1 - m))
  const precioVenta = venta ?? (base ? Number(base.precio) : null)
  const gan = precioVenta != null ? precioVenta - costo : null
  const flores = lineas.filter((l) => l.i.tipo !== 'articulo'), arts = lineas.filter((l) => l.i.tipo === 'articulo')
  const linea = (l) => `${l.origen === 'sugerido' ? '✨' : '•'} ${nombre(l)} _(${usd4(l.i.costo)} c/u)_ = *${usd(l.n * l.i.costo)}*${l.i.costo ? '' : ' ⚠️ _sin precio_'}${l.origen === 'sugerido' ? ' _sugerido_' : ''}`
  const pct = (m) => `${(m * 100).toLocaleString('es-VE', { maximumFractionDigits: 0 })} %`
  const recomendado = sug && sug.margen > 0 && sug.margen < 1 && costo > 0 ? Math.ceil(costo / (1 - sug.margen) / 5) * 5 : null
  const nomRef = (o) => `${o.r.nombre} (${ent(o.x)} flores)`
  const pidio = PIDE_SUGERIR.test(c.texto)
  return junto([
    `*🧾 Cotización${base ? ` · ${base.nombre}` : ''}*`,
    base && lineas.some((l) => l.origen === 'extra') ? `_Receta del ${base.nombre} + lo que agregaste_` : null,
    '',
    flores.length ? '*🌹 Flores y follaje*' : null,
    ...flores.map(linea),
    arts.length ? '*🎀 Artículos*' : null,
    ...arts.map(linea),
    '',
    sug && sug.lineas.length ? `✨ _Sugerido con ${sug.otro ? `el ${nomRef(sug.cerca)} y el ${nomRef(sug.otro)}` : `el ${nomRef(sug.cerca)}`} del catálogo${sug.deOtra ? ' (no hay ramos de esa flor: tomé los de rosas)' : ''}. Para cambiarlo, escríbelo tú: «… con 20 varas de rusco»${pidio ? '' : '; sin sugerencia: «solo flores»'}._` : null,
    '',
    `💸 *Cuesta hacerlo: ${usd(costo)}*`,
    precioVenta != null ? `🏷️ ${venta != null ? 'Lo vendes en' : 'Precio del catálogo'}: *${usd(precioVenta)}*` : null,
    gan != null ? `${gan >= 0 ? '💰' : '🔻'} *Te queda: ${usd(gan)}*${precioVenta > 0 ? ` _(margen ${(gan / precioVenta * 100).toLocaleString('es-VE', { maximumFractionDigits: 1 })} %)_` : ''}` : null,
    '',
    recomendado ? `⭐ *Precio recomendado: ${usd(recomendado)}* _(te queda ${usd(recomendado - costo)}, mismo margen que el ${sug.cerca.r.nombre}: ${pct(sug.margen)})_` : null,
    recomendado ? '' : null,
    costo > 0 ? (recomendado ? '*Otros márgenes*' : '*Precio sugerido*') : null,
    costo > 0 ? `▫️ ganar 50 % → *${usd(sugerido(0.5))}*` : null,
    costo > 0 ? `▫️ ganar 60 % → *${usd(sugerido(0.6))}*` : null,
    costo > 0 ? `▫️ ganar 70 % → *${usd(sugerido(0.7))}*` : null,
    '',
    sinPrecio.length ? `⚠️ Sin precio en el panel: ${sinPrecio.map((l) => l.i.nombre.toLowerCase()).join(', ')} (no suman). Ponlo en *Panel → Costos*.` : null,
    noEntendi.length ? `❓ No reconocí: ${noEntendi.map((x) => `«${x}»`).join(', ')}` : null,
    '_Solo materiales: sin delivery ni mano de obra._',
  ])
}
const usd4 = (n) => `$${Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
