/**
 * Datos de Ikorart — Estudio Floral.
 * Para cambiar un dato de pago, edita su valor en PAGOS. Un valor vacío ('') se muestra
 * como "Por completar" y desactiva el botón de copiar.
 */

import f_terciopelo from './assets/ramos/terciopelo.webp'
import f_dicha from './assets/ramos/dicha.webp'
import f_sol_de_oro from './assets/ramos/sol-de-oro.webp'
import f_brindis from './assets/ramos/brindis.webp'
import f_granate from './assets/ramos/granate.webp'
import f_trilogia_dorada from './assets/ramos/trilogia-dorada.webp'
import f_flor_de_lis from './assets/ramos/flor-de-lis.webp'
import f_marquesa from './assets/ramos/marquesa.webp'
import f_aurea from './assets/ramos/aurea.webp'
import f_jubilo from './assets/ramos/jubilo.webp'
import f_vendimia from './assets/ramos/vendimia.webp'
import f_duquesa from './assets/ramos/duquesa.webp'
import f_gran_jubilo from './assets/ramos/gran-jubilo.webp'
import f_lis_imperial from './assets/ramos/lis-imperial.webp'
import f_majestad from './assets/ramos/majestad.webp'

export const MARCA = {
  nombre: 'Ikorart',
  lema: 'Estudio Floral',
  ciudad: 'Valencia, Carabobo',
  pais: 'Venezuela',
  instagram: 'ikorart',
  whatsapp: '584226435674', // solo dígitos, con código de país (58 = Venezuela)
  whatsappVisible: '+58 422-643 5674',
}

export const waLink = (texto: string) =>
  `https://wa.me/${MARCA.whatsapp}?text=${encodeURIComponent(texto)}`

export const igLink = `https://instagram.com/${MARCA.instagram}`

export type Dato = { etiqueta: string; valor: string }
export type MetodoPago = {
  id: 'binance' | 'bolivares' | 'zelle'
  nombre: string
  moneda: string
  resumen: string
  datos: Dato[]
  pasos: string[]
}

/**
 * Base de datos (Supabase): jardín, métricas, catálogo, reseñas y panel.
 * En el VPS, la URL y la clave pública "anon" las pone el servidor al construir
 * (/etc/ikorart/web.env → VITE_SUPABASE_URL y VITE_SUPABASE_ANON, ver scripts/supabase-vps.sh).
 * Sin ellas se usa el proyecto de supabase.com de abajo.
 * La clave anon es pública por diseño: la seguridad la ponen las reglas de supabase/*.sql.
 */
const NUBE = {
  url: 'https://bvfireldozpwhnluahnn.supabase.co',
  clave: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2ZmlyZWxkb3pwd2hubHVhaG5uIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5NTE3MjksImV4cCI6MjExMjUyNzcyOX0.SuO_YgBe3fb0-UPa8G7rKfSMLejZaASBfGjdoIGWgNQ',
}
export const JARDIN = {
  url: (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '') || NUBE.url,
  clave: (import.meta.env.VITE_SUPABASE_ANON as string | undefined) || NUBE.clave,
  limite: 1000,
}

/**
 * Zonas de delivery con su precio en dólares. Si la dirección del cliente no aparece aquí,
 * la página le ofrece pedir una cotización especial (tiene costo adicional).
 */
export const ZONAS: { precio: number; lugares: string[] }[] = [
  {
    precio: 2,
    lugares: [
      'Av. Universidad hasta Redoma de Guaparo', 'Tazajal', 'Guayabitos', 'El Rincón', 'La Granja',
      'Las Quintas', 'Paramacay', 'La Begoña', 'Guere', 'Tarapío', 'La Cidra', 'Barrio Unión',
      'La Campiña', 'Naranjal', 'Cafetal', 'Los Candiles', 'El Retobo', 'Los Caracaros', 'Manantial',
      'Mañongo', 'Sambil', 'Av. Hispanidad', 'C.C. Río Sil', 'La Querencia',
    ],
  },
  {
    precio: 3,
    lugares: [
      'La Vivienda', 'Malagón', 'Santa Eduviges', 'Fundación Carabobo', 'Universidad', 'Odontología',
      'La Parada del Burro', 'La Entrada', 'La Coromoto', 'Carialinda', 'Av. Bolívar', 'La Alegría',
      'Majay', 'La Ceiba', 'Los Sauces', 'Tarbes', 'Las Acacias', 'La Arboleda', 'Kerdell', 'El Viñedo',
      'La Viña', 'Prebo I y II', 'Parroquia San José', 'Agua Blanca', 'Valle Blanco', 'Valles de Camoruco',
      'Los Mangos', 'Los Nísperos', 'Los Colorados', 'Av. Rojas Queipo', 'Av. Andrés Eloy', 'El Trigal',
      'La Trigaleña', 'Las Chimeneas', 'Lomas del Este',
    ],
  },
  {
    precio: 4,
    lugares: [
      'La Entrada después de La Coromoto', 'Lomas del Rocío', 'Peaje de La Entrada', 'El Parral',
      'El Bosque', 'El Mirador', 'La Manguita', 'Av. Cedeño', 'Centro', 'Av. Lara', 'Palacio de Justicia',
      'La Candelaria', 'Av. Fernando Figueredo', 'San Blas', 'Michelena', 'Church Chicken',
      'Lomas de La Hacienda',
    ],
  },
  {
    precio: 5,
    lugares: [
      'Bosqueserino', 'Monte Mayor', 'El Morro', 'Valle de Oro', 'La Esmeralda', 'Fin de Siglo',
      'Paso Real', 'Los Jarales', 'Big Low', 'Tulipanes', 'Seminario', 'El Remanso', 'La Cumaca',
      'Pueblo de San Diego', 'Las Morochas', 'Av. Lisandro Alvarado', 'Hospital Central', 'Santa Rosa',
      'Los Guajiros', 'Av. Aranzazu', 'La Isabelica', 'Bello Monte', 'Zona Industrial',
      'Paseo Las Industrias', 'Av. Henry Ford',
    ],
  },
]

export const PAGOS: MetodoPago[] = [
  {
    id: 'binance',
    nombre: 'Binance Pay',
    moneda: 'USDT',
    resumen: 'Paga en USDT desde tu app de Binance con Binance Pay.',
    datos: [
      { etiqueta: 'Binance Pay ID', valor: '1154239491' },
      { etiqueta: 'Usuario', valor: 'Ikorart - Estudio Floral' },
    ],
    pasos: [
      'Abre Binance y entra en Pay → Enviar.',
      'Pega nuestro Pay ID y el monto acordado en USDT.',
      'Envíanos la captura del pago por WhatsApp.',
    ],
  },
  {
    id: 'bolivares',
    nombre: 'Bolívares',
    moneda: 'Bs.',
    resumen: 'Pago Móvil al Banco de Venezuela. Te confirmamos el monto en bolívares antes de pagar.',
    datos: [
      { etiqueta: 'Banco', valor: 'Banco de Venezuela (0102)' },
      { etiqueta: 'Teléfono (Pago Móvil)', valor: '04226435674' },
      { etiqueta: 'Cédula', valor: '32685282' },
      { etiqueta: 'Titular', valor: 'Wilson Galan' },
    ],
    pasos: [
      'Escríbenos para confirmar el monto en bolívares.',
      'Haz el Pago Móvil con estos datos.',
      'Envíanos el número de referencia por WhatsApp.',
    ],
  },
  {
    id: 'zelle',
    nombre: 'Zelle',
    moneda: 'USD',
    resumen: 'Transfiere en dólares desde tu banco en EE. UU. con Zelle.',
    datos: [
      { etiqueta: 'Zelle Tag', valor: 'Ikorart' },
      { etiqueta: 'Titular', valor: 'Christian Sinosky (Ikorart)' },
    ],
    pasos: [
      'En tu banco, elige Zelle y agrega nuestro Zelle Tag.',
      'Verifica que el titular coincida y envía el monto.',
      'Envíanos el comprobante por WhatsApp.',
    ],
  },
]

/** Colección de ramos, de menor a mayor precio (en dólares). Edita aquí nombres, textos y precios.
 *  Para poner la foto de un modelo: guárdala en src/assets/ramos/ e impórtala arriba en `foto`.
 *  Sin foto, la tarjeta muestra el isotipo sobre fondo vino. */
export type Categoria = 'Rosas' | 'Girasoles' | 'Gerberas' | 'Lirios' | 'Mixto'
export type Ramo = {
  id: string
  nombre: string
  categoria: Categoria
  flores: string
  descripcion: string
  precio: number
  foto?: string
  alt?: string
  /** false: aparece como agotado (se edita desde el panel privado) */
  disponible?: boolean
}

export const CATEGORIAS: Categoria[] = ['Rosas', 'Girasoles', 'Gerberas', 'Lirios', 'Mixto']

const COLECCION: Ramo[] = [
  { id: 'terciopelo', nombre: 'Terciopelo', categoria: 'Rosas', flores: '1 rosa', precio: 5,
    descripcion: 'Bouquet de 1 rosa con follaje complementario, color a preferencia.',
    foto: f_terciopelo, alt: 'Ramo Terciopelo: una rosa roja con follaje, en papel translúcido con fresas y lazo rojo.' },
  { id: 'dicha', nombre: 'Dicha', categoria: 'Gerberas', flores: '1 gerbera', precio: 8,
    descripcion: 'Bouquet de 1 gerbera con follaje complementario, color a preferencia.',
    foto: f_dicha, alt: 'Ramo Dicha: una gerbera naranja en papel translúcido con fresas y lazo rojo.' },
  { id: 'sol-de-oro', nombre: 'Sol de Oro', categoria: 'Girasoles', flores: '1 girasol', precio: 8,
    descripcion: 'Bouquet de 1 girasol con follaje complementario, color a preferencia.',
    foto: f_sol_de_oro, alt: 'Ramo Sol de Oro: un girasol con margaritas y crisantemos verdes, en papel rosado.' },
  { id: 'brindis', nombre: 'Brindis', categoria: 'Rosas', flores: '3 rosas', precio: 15,
    descripcion: 'Bouquet de 3 rosas con follaje complementario, color a preferencia.',
    foto: f_brindis, alt: 'Ramo Brindis: tres rosas rojas con follaje, en papel translúcido con fresas.' },
  { id: 'granate', nombre: 'Granate', categoria: 'Rosas', flores: '6 rosas', precio: 20,
    descripcion: 'Ramillete floral de 6 rosas con follaje complementario, color a preferencia.',
    foto: f_granate, alt: 'Ramo Granate: seis rosas rojas con follaje, en papel negro con lazo rojo.' },
  { id: 'trilogia-dorada', nombre: 'Trilogía Dorada', categoria: 'Girasoles', flores: '3 girasoles', precio: 25,
    descripcion: 'Bouquet de 3 girasoles con follaje complementario, color a preferencia.',
    foto: f_trilogia_dorada, alt: 'Ramo Trilogía Dorada: tres girasoles con follaje y margaritas, en papel rosado.' },
  { id: 'flor-de-lis', nombre: 'Flor de Lis', categoria: 'Lirios', flores: '1 lirio', precio: 30,
    descripcion: 'Bouquet de 1 lirio con follaje complementario, color a preferencia.',
    foto: f_flor_de_lis, alt: 'Ramo Flor de Lis: un lirio rosado con botones, en papel rosado con lazo.' },
  { id: 'marquesa', nombre: 'Marquesa', categoria: 'Rosas', flores: '12 rosas', precio: 40,
    descripcion: 'Ramillete de 12 rosas con follaje complementario, color a preferencia.',
    foto: f_marquesa, alt: 'Ramo Marquesa: doce rosas rojas con crisantemos verdes y astromelias, en papel negro.' },
  { id: 'aurea', nombre: 'Áurea', categoria: 'Girasoles', flores: '5 girasoles', precio: 45,
    descripcion: 'Ramillete de 5 girasoles con follaje complementario, color a preferencia.',
    foto: f_aurea, alt: 'Ramo Áurea: cinco girasoles con hypericum, en papel blanco con fresas y perlas.' },
  { id: 'jubilo', nombre: 'Júbilo', categoria: 'Gerberas', flores: '5 gerberas', precio: 45,
    descripcion: 'Ramillete de 5 gerberas con follaje complementario, color a preferencia.',
    foto: f_jubilo, alt: 'Ramo Júbilo: cinco gerberas amarillas con margaritas y nube, en papel blanco con lazo de perlas.' },
  { id: 'vendimia', nombre: 'Vendimia', categoria: 'Mixto', flores: '12 rosas + 3 girasoles', precio: 50,
    descripcion: 'Bouquet de 12 rosas y 3 girasoles con follaje complementario, color a preferencia.',
    foto: f_vendimia, alt: 'Ramo Vendimia: doce rosas rojas y tres girasoles con hypericum, en papel negro con perlas.' },
  { id: 'duquesa', nombre: 'Duquesa', categoria: 'Rosas', flores: '24 rosas', precio: 60,
    descripcion: 'Ramillete de 24 rosas con follaje complementario, color a preferencia.',
    foto: f_duquesa, alt: 'Ramo Duquesa: veinticuatro rosas fucsia con follaje, en papel negro con perlas.' },
  { id: 'gran-jubilo', nombre: 'Gran Júbilo', categoria: 'Gerberas', flores: '10 gerberas', precio: 80,
    descripcion: 'Ramillete de 10 gerberas con follaje complementario, color a preferencia.',
    foto: f_gran_jubilo, alt: 'Ramo Gran Júbilo: diez gerberas fucsia con nube y crisantemos, en papel de periódico.' },
  { id: 'lis-imperial', nombre: 'Lis Imperial', categoria: 'Lirios', flores: '4 lirios', precio: 90,
    descripcion: 'Bouquet de 4 lirios con follaje complementario, color a preferencia.',
    foto: f_lis_imperial, alt: 'Ramo Lis Imperial: cuatro lirios rosados con margaritas, crisantemos e hypericum, en papel rosado.' },
  { id: 'majestad', nombre: 'Majestad', categoria: 'Rosas', flores: '50 rosas', precio: 110,
    descripcion: 'Ramillete de 50 rosas con follaje complementario, color a preferencia.',
    foto: f_majestad, alt: 'Ramo Majestad: cincuenta rosas fucsia con nube y corona dorada, en papel negro.' },
]

/** Siempre de menor a mayor precio, aunque se edite el orden de arriba. */
export const RAMOS: Ramo[] = [...COLECCION].sort((a, b) => a.precio - b.precio)

export const precio = (n: number) => `$${n}`

/** Otros servicios que se cotizan por WhatsApp. */
export const SERVICIOS = ['Arreglos en caja', 'Bodas y eventos', 'Fechas especiales'] as const

/** Dirección pública del sitio (para la vista previa al compartir el enlace). */
export const SITIO_URL = 'https://ikorart.com/'

/** Horario de atención y anticipación mínima de los pedidos. */
export const HORARIO = { abre: '9:30 a. m.', cierra: '6:00 p. m.' }
export const horarioTexto = `${HORARIO.abre} a ${HORARIO.cierra}`
export const ANTICIPACION_DIAS = 1

/**
 * Últimas publicaciones de Instagram: por defecto se usan las guardadas en src/instagram-posts.ts.
 * Opcional: URL de un feed JSON en vivo (formato Behold o lista de publicaciones). Vacío = guardadas.
 */
export const INSTAGRAM_FEED = ''

/** Métricas privadas: se guardan en el mismo proyecto de Supabase del jardín (tabla `visitas`). */
export const METRICAS = { activas: true }
