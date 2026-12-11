// Ikorart · respuestas automáticas del asistente (sin IA)
//
// Entiende lo que pregunta el cliente por palabras clave y responde con los datos exactos de la web:
// catálogo y precios (con los cambios del panel), zonas de delivery, formas de pago, horario, preguntas
// frecuentes y la tasa euro del BCV del día para los montos en bolívares. Lo que el equipo escribe en el
// panel («palabras: respuesta») tiene prioridad. Si no entiende, dice que el equipo responde al abrir.

/* ------------------------------------------------------------------ texto */
export const normalizar = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9$]+/g, ' ').replace(/\s+/g, ' ').trim()
const tiene = (n, ...pal) => pal.some((p) => new RegExp(`(^| )${p}( |$)`).test(n))
const empieza = (n, ...raices) => raices.some((r) => new RegExp(`(^| )${r}`).test(n))
const bs = (v) => new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)
const usd = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`
const fechaCorta = (iso) => {
  try { return new Date(iso).toLocaleDateString('es-VE', { timeZone: 'America/Caracas', day: 'numeric', month: 'short' }) } catch { return '' }
}

/* ------------------------------------------------------------------ catálogo */
// raíz de cada categoría para reconocer «rosa», «rosas», «girasol», «girasoles»…
const RAICES = { rosas: 'rosa', girasoles: 'girasol', gerberas: 'gerbera', lirios: 'lirio', mixto: 'mixt|combinad' }
const raizCategoria = (cat) => RAICES[normalizar(cat)] || normalizar(cat).replace(/(es|s)$/, '')

export function ramosNombrados(n, lista) {
  return lista.filter((r) => { const k = normalizar(r.nombre); return k.length > 3 && new RegExp(`(^| )${k}( |$)`).test(n) })
}
export function categoriasNombradas(n, lista) {
  const cats = [...new Set(lista.map((r) => r.categoria))]
  return cats.filter((c) => empieza(n, raizCategoria(c)))
}

/* ------------------------------------------------------------------ delivery */
const limpiarLugar = (l) => normalizar(l).replace(/^(av|c c|cc|urb|sector) /, '')
export function zonaDe(n, zonas) {
  let mejor = null
  for (const z of zonas) for (const l of z.lugares) {
    const k = limpiarLugar(l)
    if (k.length < 4 || !new RegExp(`(^| )${k}( |$)`).test(n)) continue
    if (!mejor || k.length > mejor.k.length) mejor = { k, lugar: l, precio: z.precio }
  }
  return mejor
}

/* ------------------------------------------------------------------ lo que escribe el equipo en el panel */
// «girasoles, sunflower: Esta semana hay girasoles con 20% de descuento.» → si el cliente dice alguna de las
// palabras, se responde eso. Las líneas sin «:» son avisos que se añaden cuando el cliente toca ese tema.
export function reglasDelEquipo(texto) {
  const reglas = [], avisos = []
  for (const linea of String(texto || '').split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean)) {
    const i = linea.indexOf(':')
    if (i > 0 && i < 80 && !/https?$/i.test(linea.slice(0, i))) {
      const claves = linea.slice(0, i).split(/[,;/]| o /).map(normalizar).filter((c) => c.length >= 3)
      const resp = linea.slice(i + 1).trim()
      if (claves.length && resp) { reglas.push({ claves, resp }); continue }
    }
    avisos.push(linea)
  }
  return { reglas, avisos }
}
const VACIAS = new Set('para como cuanto donde tienen hacen puedo quiero sobre desde hasta cuando estan esta este esto ustedes porque buenas noches gracias hola'.split(' '))
const palabrasClave = (n) => n.split(' ').filter((w) => w.length >= 5 && !VACIAS.has(w))

/* ------------------------------------------------------------------ montos */
export function montoPedido(n) {
  const m = n.match(/(?:\$ ?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?) ?(?:\$|dolares|dolar|usd|euros?))/)
  return m ? Number((m[1] || m[2]).replace(',', '.')) : null
}

/* ------------------------------------------------------------------ la respuesta */
const pregunta = (d, re) => d.preguntas.find((q) => re.test(normalizar(q.p)))?.r

/**
 * @param o.texto       lo que escribió el cliente (sus mensajes nuevos juntos)
 * @param o.d           datos de la web (.bot/datos.json)
 * @param o.ramos       catálogo con los cambios del panel
 * @param o.conocimiento texto del panel
 * @param o.primera     primer mensaje del bot en esta conversación
 * @param o.canal       'whatsapp' | 'instagram'
 * @param o.tasa        { valor, fecha } tasa euro BCV, o null
 * @param o.anteriores  respuestas que ya dio el bot en esta conversación
 * @returns texto, o null si no conviene responder (repetiría lo mismo)
 */
export function responder({ texto, d, ramos, conocimiento = '', primera = true, canal = 'whatsapp', tasa = null, anteriores = [] }) {
  // lo que va entre corchetes son avisos de adjuntos («[envió una foto]»): no cuentan como palabras
  const n = normalizar(String(texto).replace(/\[[^\]]*\]/g, ' '))
  const sitio = d.sitio.replace(/\/+$/, '')
  const catalogo = `${sitio}/catalogo`
  const abre = d.horario.abre
  const lista = ramos.filter((r) => r.disponible !== false)
  const partes = []
  const poner = (t) => { if (t && !partes.includes(t) && partes.length < 3) partes.push(t) }
  const enBs = (v) => (tasa ? ` (unos Bs ${bs(v * tasa.valor)})` : '')

  // 0) adjuntos: no se pueden ver
  if (!n && /\[[^\]]+\]/.test(String(texto))) poner(`Recibí tu archivo, pero no puedo verlo. El equipo lo revisa a partir de las ${abre}; si quieres, cuéntame por escrito qué necesitas.`)

  // 1) lo que el equipo escribió en el panel (prioridad)
  const { reglas, avisos } = reglasDelEquipo(conocimiento)
  for (const r of reglas) if (r.claves.some((c) => n.includes(c))) poner(r.resp)

  // 2) ramos por nombre, o por tipo de flor
  const nombrados = ramosNombrados(n, ramos)
  for (const r of nombrados.slice(0, 2)) {
    poner(r.disponible === false
      ? `${r.nombre} (${r.flores}) está agotado por ahora. Mira otras opciones en ${catalogo}`
      : `${r.nombre} (${r.flores}) cuesta ${usd(r.precio)}${enBs(r.precio)}. ${r.descripcion}`)
  }
  const cats = nombrados.length ? [] : categoriasNombradas(n, lista)
  for (const c of cats.slice(0, 2)) {
    const de = lista.filter((r) => r.categoria === c).sort((a, b) => a.precio - b.precio)
    if (!de.length) continue
    const muestra = de.length > 4 ? [de[0], de[1], de[Math.floor(de.length / 2)], de[de.length - 1]] : de
    poner(`De ${c.toLowerCase()} tenemos: ${[...new Set(muestra)].map((r) => `${r.nombre} (${r.flores}) ${usd(r.precio)}`).join(', ')}. Todos en ${catalogo}`)
  }
  // 3) delivery y zonas
  const zona = zonaDe(n, d.zonas)
  const pideDelivery = empieza(n, 'delivery', 'deliveri', 'envi', 'lleva', 'domicilio', 'zona', 'entrega', 'despach', 'mandan', 'urbanizacion')
  if (zona) poner(`Sí, el delivery a ${zona.lugar} cuesta ${usd(zona.precio)} y se suma al total.`)
  else if (pideDelivery) {
    const precios = d.zonas.map((z) => z.precio)
    poner(`Sí, hacemos delivery en Valencia por zonas, desde ${usd(Math.min(...precios))} hasta ${usd(Math.max(...precios))}. Dime tu urbanización y te digo el costo. También puedes retirar gratis (pick-up).`)
  }
  if (empieza(n, 'pick', 'retir', 'buscarlo', 'buscarla', 'ubicacion', 'direccion', 'donde estan', 'donde queda', 'local', 'tienda')) {
    poner('Puedes retirar gratis con pick-up: te enviamos la ubicación al confirmar la compra.')
  }

  // 4) tasa del BCV y bolívares
  const pideTasa = empieza(n, 'tasa', 'bcv', 'bolivar', 'bs ', 'cambio', 'euro') || tiene(n, 'bs')
  const monto = montoPedido(n)
  if (pideTasa) {
    if (tasa) {
      let t = `La tasa euro del BCV de hoy${tasa.fecha ? ` (${fechaCorta(tasa.fecha)})` : ''} es de Bs ${bs(tasa.valor)} por €. Los precios en $ se pagan en bolívares a esa tasa`
      if (monto && !nombrados.length) t += `: ${usd(monto)} son unos Bs ${bs(monto * tasa.valor)}`
      poner(`${t}. El equipo confirma el monto exacto antes de pagar.`)
    } else poner(`El monto en bolívares se calcula con la tasa euro del BCV del día; la ves en ${sitio}/pagos y el equipo te confirma el monto antes de pagar.`)
  }

  // 5) pagos
  if (empieza(n, 'pag', 'zelle', 'binance', 'usdt', 'transfer', 'efectivo', 'metodo', 'forma de pago', 'cripto')) {
    poner(`Aceptamos ${d.pagos.map((p) => p.nombre === 'Bolívares' ? 'bolívares por Pago Móvil' : p.nombre).join(', ').replace(/, ([^,]*)$/, ' y $1')}. Los datos están en ${sitio}/pagos y el equipo te confirma el monto antes de pagar.`)
  }

  // 6) pedir, fechas, personalizados, tarjeta, color, cuidados, horario
  if (empieza(n, 'pedid', 'pedir', 'encarg', 'compr', 'orden', 'reserv', 'quiero un', 'quisiera', 'necesito un')) {
    poner(`Para pedir, elige tu ramo en ${catalogo} y envía el pedido por WhatsApp (${d.marca.whatsappVisible}), o déjame aquí el ramo, la fecha, la zona y la dedicatoria, y el equipo lo confirma a partir de las ${abre}.`)
  }
  if (!pideTasa && empieza(n, 'para hoy', 'hoy mismo', 'para manana', 'urgente', 'anticipa', 'mismo dia', 'cuanto tiempo', 'con cuanto', 'cuantos dias')) poner(pregunta(d, /anticipacion/))
  if (empieza(n, 'boda', 'evento', 'personaliz', 'a medida', 'box', 'caja', 'eterna', 'grado', 'graduacion', 'decoracion')) poner(pregunta(d, /personalizad/))
  if (empieza(n, 'tarjeta', 'dedicatoria', 'mensaje para')) poner(pregunta(d, /dedicatoria/))
  if (empieza(n, 'color', 'roj', 'blanc', 'amarill', 'rosad', 'morad', 'azul', 'fucsia', 'naranja')) poner(pregunta(d, /color/))
  if (empieza(n, 'cuid', 'duren', 'durar', 'marchit', 'agua')) poner(pregunta(d, /cuido/))
  if (empieza(n, 'horario', 'abren', 'cierran', 'atienden', 'abierto', 'que hora')) poner(`Atendemos de ${abre} a ${d.horario.cierra}. Si escribes fuera de ese horario, el equipo te responde al abrir.`)
  if (empieza(n, 'persona', 'humano', 'asesor', 'alguien', 'hablar con', 'llam', 'encargad', 'dueñ', 'duen')) {
    poner(`Claro, le aviso al equipo: te escriben a partir de las ${abre}.`)
  }

  // 7) si preguntó por precios en general (y nada más concreto)
  const pidePrecio = empieza(n, 'precio', 'cuanto', 'cuesta', 'valor', 'catalogo', 'ramo', 'opcion', 'modelo', 'flores', 'disponib', 'tienen', 'venden', 'arreglo', 'bouquet', 'ramillete')
  if (pidePrecio && !partes.length) {
    const min = Math.min(...lista.map((r) => r.precio)), max = Math.max(...lista.map((r) => r.precio))
    const tipos = [...new Set(lista.map((r) => r.categoria.toLowerCase()))].join(', ')
    poner(`Tenemos ramos desde ${usd(min)} hasta ${usd(max)}: ${tipos}. Todo el catálogo con fotos y precios está en ${catalogo}`)
  }

  // 8) avisos del equipo relacionados con lo que preguntó
  const claves = palabrasClave(n)
  for (const a of avisos) { const na = normalizar(a); if (claves.some((w) => na.includes(w.slice(0, 5)))) poner(a) }

  const saluda = empieza(n, 'hola', 'buenas', 'buenos', 'saludos', 'hey', 'epa', 'que tal')
  const agradece = empieza(n, 'gracias', 'listo', 'perfecto', 'excelente', 'ok', 'vale', 'chevere', 'genial', 'dale')
  let cuerpo = partes.join('\n')
  if (!cuerpo) {
    if (agradece && !primera) cuerpo = `¡Con gusto! 🌸 Si necesitas algo más, el equipo te atiende a partir de las ${abre}.`
    else if (saluda || primera) cuerpo = `¿En qué te ayudo? Puedo darte precios de ramos, costos de delivery por zona, formas de pago y la tasa del BCV. El catálogo completo está en ${catalogo}`
    else cuerpo = `No tengo esa información a mano. El equipo te responde a partir de las ${abre}. Mientras, puedes ver el catálogo en ${catalogo}`
  }
  const inicio = primera ? `¡Hola! Soy el asistente automático de ${d.marca.nombre} 🌸 ` : ''
  const final = primera && partes.length && canal === 'instagram' ? `\nPara pedir: ${catalogo} o por WhatsApp ${d.marca.whatsappVisible}.` : ''
  const resp = (inicio + cuerpo + final).trim().replace(/\.\.(?!\.)/g, '.')
  // no repetir lo mismo ni insistir con «no sé»: mejor callar y que conteste el equipo
  const ultima = anteriores[anteriores.length - 1]
  if (anteriores.includes(resp)) return null
  if (!partes.length && ultima && /^No tengo esa información|¿En qué te ayudo\?/.test(ultima.replace(/^¡Hola! Soy[^🌸]*🌸 /, ''))) return null
  return resp
}

/* ------------------------------------------------------------------ tasa euro del BCV */
// El BCV no tiene API pública: se consultan, en orden, servicios gratuitos que leen la tasa de bcv.org.ve
// (los mismos que usa la web) y, si fallan, la propia página del BCV. Se guarda la última tasa buena.
const numero = (v) => {
  const x = typeof v === 'string' ? Number(v.replace(/\./g, '').replace(',', '.')) : Number(v)
  return Number.isFinite(x) && x > 1 ? x : NaN
}
function buscarEuro(j, prof = 0) {
  if (!j || typeof j !== 'object' || prof > 4) return NaN
  for (const [k, v] of Object.entries(j)) {
    if (/eur/i.test(k)) {
      const x = numero(v)
      if (!Number.isNaN(x)) return x
      if (v && typeof v === 'object') for (const c of ['promedio', 'value', 'valor', 'rate', 'price', 'venta', 'compra']) { const y = numero(v[c]); if (!Number.isNaN(y)) return y }
    }
    const r = buscarEuro(v, prof + 1)
    if (!Number.isNaN(r)) return r
  }
  return NaN
}
export const FUENTES_TASA = [
  { nombre: 'DolarAPI', url: 'https://ve.dolarapi.com/v1/euros/oficial',
    leer: async (r) => { const o = await r.json(); const v = [o.promedio, o.venta, o.compra].map(numero).find((x) => !Number.isNaN(x)); return v ? { valor: v, fecha: o.fechaActualizacion } : null } },
  { nombre: 'bcv.today', url: 'https://bcv.today/api/rate.json', leer: async (r) => { const v = buscarEuro(await r.json()); return Number.isNaN(v) ? null : { valor: v } } },
  { nombre: 'AllRatesToday', url: 'https://allratestoday.com/api/open/central-bank/bcv', leer: async (r) => { const v = buscarEuro(await r.json()); return Number.isNaN(v) ? null : { valor: v } } },
  { nombre: 'BCV', url: 'https://www.bcv.org.ve/',
    leer: async (r) => { const h = await r.text(); const m = h.match(/id="euro"[\s\S]{0,400}?<strong>\s*([\d.,]+)\s*<\/strong>/i); const v = m ? numero(m[1]) : NaN; return Number.isNaN(v) ? null : { valor: v } } },
]
export async function consultarTasa(fuentes = FUENTES_TASA, buscar = fetch) {
  for (const f of fuentes) {
    try {
      const r = await buscar(f.url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json, text/html' } })
      if (!r.ok) continue
      const t = await f.leer(r)
      if (t?.valor) return { valor: t.valor, fecha: t.fecha || new Date().toISOString(), fuente: f.nombre }
    } catch { /* siguiente fuente */ }
  }
  return null
}
