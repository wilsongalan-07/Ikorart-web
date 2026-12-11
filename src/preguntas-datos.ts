/* Preguntas frecuentes: las usa la página de Preguntas y el asistente nocturno de Instagram. */
import { ZONAS, horarioTexto, precio } from './ikorart.config'

const zonasMin = Math.min(...ZONAS.map((z) => z.precio))
const zonasMax = Math.max(...ZONAS.map((z) => z.precio))

export const PREGUNTAS: { p: string; r: string }[] = [
  {
    p: '¿Con cuánta anticipación debo hacer mi pedido?',
    r: `Con mínimo un día de anticipación. Para fechas especiales (San Valentín, Día de la Madre, el 21 de septiembre o graduaciones) te recomendamos reservar con más tiempo, porque la agenda se llena.`,
  },
  {
    p: '¿Cuál es el horario de atención?',
    r: `Atendemos de ${horarioTexto}, y los pedidos y reservas se hacen por WhatsApp; si escribes fuera del horario, te respondemos al abrir.`,
  },
  {
    p: '¿Hacen delivery?',
    r: `Sí, en Valencia, por zonas, desde ${precio(zonasMin)} hasta ${precio(zonasMax)}. Al pedir eliges tu zona y el delivery se suma al total. Si tu dirección no aparece en la lista, pides una cotización especial (tiene costo adicional). También puedes retirar gratis con pick-up: te enviamos la ubicación al confirmar la compra.`,
  },
  {
    p: '¿Cómo puedo pagar?',
    r: 'Con Binance Pay, en bolívares (Pago Móvil) o con Zelle. Te confirmamos el pedido y el monto por WhatsApp, pagas con el método que elijas y nos envías el comprobante.',
  },
  {
    p: '¿Cómo se calcula el precio en bolívares?',
    r: 'Los precios están en dólares. El monto en bolívares se calcula con la tasa euro del BCV del día, que la página consulta sola. Antes de pagar te confirmamos el monto exacto.',
  },
  {
    p: '¿Puedo incluir una tarjeta con dedicatoria?',
    r: 'Sí. Al pedir, escribe tu mensaje en «Mensaje para la tarjeta» y lo incluimos con el ramo, hecho para esa persona.',
  },
  {
    p: '¿Puedo elegir el color de las flores?',
    r: 'Sí, indica el color de tu preferencia al pedir. Te confirmamos la disponibilidad por WhatsApp antes de preparar el ramo.',
  },
  {
    p: '¿Hacen arreglos personalizados?',
    r: 'Sí. Además del catálogo hacemos box, rosas eternas, ramos de grado, bodas, eventos y arreglos a tu medida. Cuéntanos la idea, el color y la ocasión, y te enviamos opciones y precio.',
  },
  {
    p: '¿Cómo cuido mis flores para que duren más?',
    r: 'Corta la punta de los tallos en diagonal, ponlas en agua fresca y limpia, y cámbiala cada dos días. Quita las hojas que queden bajo el agua y mantén el ramo lejos del sol directo y del calor. En la página de Cuidados está la guía completa, flor por flor.',
  },
]
