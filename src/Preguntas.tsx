import { ZONAS, horarioTexto, precio, waLink } from './ikorart.config'
import { Flecha } from './comun'
import { Pagina } from './sitio'
import { registrar } from './metricas'

/* ---------------------------------------------------- preguntas frecuentes */
const zonasMin = Math.min(...ZONAS.map((z) => z.precio))
const zonasMax = Math.max(...ZONAS.map((z) => z.precio))

const PREGUNTAS: { p: string; r: string }[] = [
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

function Preguntas() {
  return (
    <section id="preguntas" className="ik-sec ik-faq" aria-labelledby="preguntas-t">
      <div className="ik-faq__head">
        <h1 id="preguntas-t" className="ik-h1">Preguntas <em>frecuentes</em></h1>
        <p className="ik-lead">Lo que más nos preguntan antes de pedir. Si tienes otra duda, escríbenos por WhatsApp.</p>
        <a className="ik-btn" href={waLink('Hola Ikorart, tengo una pregunta.')} target="_blank" rel="noopener"
          onClick={() => registrar('whatsapp', { desde: 'preguntas' })}>
          Preguntar por WhatsApp <Flecha />
        </a>
      </div>
      <div className="ik-faq__list ik-marco ik-escena">
        {PREGUNTAS.map((q) => (
          <details key={q.p} className="ik-faq__item">
            <summary>
              <span>{q.p}</span>
              <svg className="ik-faq__mas" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </summary>
            <p>{q.r}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

export default function PaginaPreguntas() {
  return (
    <Pagina id="preguntas">
      <Preguntas />
    </Pagina>
  )
}
