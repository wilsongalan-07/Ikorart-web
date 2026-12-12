// Consultas del panel desde el grupo del equipo («Bot Registro Ikorart»). Es el ÚNICO lugar donde el bot da
// información interna: ventas, visitas de la web, inventario, finanzas, pedidos abiertos y clientes.
// Con los clientes el bot nunca usa nada de esto.
//
// entender(texto) → { tipo, periodo } o null si es conversación normal del equipo (no se responde).
// responder(consulta, { db, tasa }) → texto listo para WhatsApp (negritas, emojis y barras).

const TZ = 'America/Caracas'
const COBRADO = ['pagado', 'preparando', 'en_camino', 'entregado']
const ABIERTO = ['pendiente', 'por_verificar', 'pagado', 'preparando', 'en_camino']

const sinAcentos = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/* ------------------------------------------------------------------ qué preguntaron */
const TIPOS = [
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

export function entender(texto) {
  if (/^\s*\?+\s*$/.test(String(texto))) return { tipo: 'ayuda', periodo: null, texto: '?' }
  const t = sinAcentos(texto).replace(/[¿?¡!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || t.length > 140) return null
  if (/#[a-z0-9]{4,8}\b/.test(t)) return null                       // trae un código: es una orden de pedido
  const tipo0 = TIPOS.find(([, re]) => re.test(t))?.[0]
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
const METODO = { pago_movil: '📱 Pago móvil', zelle: '💳 Zelle', binance: '🪙 Binance', efectivo_usd: '💵 Efectivo $', efectivo_bs: '💴 Efectivo Bs', otro: '✳️ Otro', '': '❔ Sin definir' }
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
  const f = { ayuda, resumen, ventas, visitas, inventario, finanzas, pedidos, clientes }[c.tipo]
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
  const filas = await db('inventario?select=codigo,nombre,grupo,color,unidad,minimo,stock,valor&activo=eq.true&order=grupo.asc,nombre.asc&limit=1000')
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
      ...fs.map((f) => `${estado(f)} ${nom(f)}: ${ent(pos(f))}${unidad(f)}`),
      '',
    ]),
    `💼 Valor en stock: *${usd(valor)}* _(a costo)_`,
    negativos.length ? `⚠️ _${negativos.length === 1 ? '1 flor sale' : `${negativos.length} flores salen`} en negativo en el sistema (se vendió más de lo que se cargó): revisa las entradas en el panel._` : null,
    '_🟢 bien · 🟠 bajo el mínimo · 🔴 agotado_',
  ])
}

async function finanzas(c, { db, tasa }) {
  const [d, h, nombre] = rango(c.periodo || 'mes')
  const [vs, gs, movs, cuentas, todosCobrados, todosGastos, t] = await Promise.all([
    cobradosEntre(db, d, h),
    todo(db, `gastos?select=categoria,monto&and=(fecha.gte.${d},fecha.lte.${h})`),
    todo(db, `movimientos?select=cantidad,costo_unit&motivo=in.(venta,devolucion)&and=(fecha.gte.${enc(inicio(d))},fecha.lt.${enc(fin(h))})`),
    db('cuentas?select=codigo,nombre,moneda,saldo_inicial,orden&order=orden'),
    todo(db, `pedidos?select=metodo,total,monto_bs,tasa&estado=in.(${COBRADO.join(',')})&metodo=neq.`),
    todo(db, 'gastos?select=cuenta,monto,monto_bs,tasa'),
    tasa().catch(() => null),
  ])
  const ingresos = vs.reduce((a, p) => a + Number(p.total), 0)
  const motorizados = vs.reduce((a, p) => a + Number(p.delivery_pagado || 0), 0)
  const gastos = gs.reduce((a, g) => a + Number(g.monto), 0)
  const egresos = gastos + motorizados
  const ganancia = ingresos - egresos
  const flores = movs.reduce((a, m) => a - Number(m.cantidad) * Number(m.costo_unit || 0), 0)
  const porCat = new Map()
  for (const g of gs) porCat.set(g.categoria, (porCat.get(g.categoria) || 0) + Number(g.monto))
  if (motorizados) porCat.set('Motorizados', motorizados)
  const maxC = Math.max(0, ...porCat.values())
  const tv = Number(t?.valor) || null
  // saldo de cada cuenta: lo inicial + lo cobrado − lo gastado (igual que el panel)
  const saldos = (cuentas || []).map((cu) => {
    const enBs = cu.moneda === 'Bs'
    const entra = todosCobrados.filter((p) => p.metodo === cu.codigo).reduce((a, p) => a + (enBs ? Number(p.monto_bs ?? (p.tasa ? p.total * p.tasa : 0)) : Number(p.total)), 0)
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
