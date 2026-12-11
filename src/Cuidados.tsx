import { waLink } from './ikorart.config'
import { Flecha } from './comun'
import { Pagina, Portada, urlDe } from './sitio'
import { registrar } from './metricas'

const PASOS: { t: string; d: string }[] = [
  { t: 'Agua el mismo día', d: 'Pásalo a un florero apenas llegue. Mientras tanto, déjalo en un lugar fresco y a la sombra.' },
  { t: 'Tallos en diagonal', d: 'Recorta 1 o 2 cm con tijera o cuchillo bien afilado, en diagonal, para que beban mejor. Repite cada dos o tres días.' },
  { t: 'Sin hojas bajo el agua', d: 'Las hojas sumergidas se pudren y enturbian el agua. Deja solo las que quedan por encima.' },
  { t: 'Agua limpia, florero limpio', d: 'Cambia el agua cada dos días, a temperatura ambiente, y lava el florero cada vez.' },
  { t: 'Lejos del sol y del calor', d: 'Evita el sol directo, el carro, las corrientes de aire y la frutera: la fruta madura suelta un gas que marchita las flores antes.' },
  { t: 'Retira lo marchito', d: 'Quita las flores y los pétalos que se marchiten para que el resto del ramo dure más.' },
]

const FLORES: { n: string; dura: string; tips: string[] }[] = [
  {
    n: 'Rosas',
    dura: '5 a 7 días',
    tips: [
      'Si una rosa se dobla del cuello, vuelve a cortar el tallo y déjala unas horas en agua fresca: suele enderezarse.',
      'Los pétalos de afuera más maltratados son de protección; puedes quitarlos con cuidado.',
    ],
  },
  {
    n: 'Girasoles',
    dura: '6 a 10 días',
    tips: [
      'Beben mucha agua: usa un florero alto y revisa el nivel todos los días.',
      'Sus cabezas pesan; un florero firme y de boca estrecha los mantiene derechos.',
    ],
  },
  {
    n: 'Gerberas',
    dura: '4 a 7 días',
    tips: [
      'Prefieren poca agua, unos 5 cm: sus tallos se ablandan si quedan muy sumergidos.',
      'Haz el corte limpio y apóyalas en un florero que sostenga la flor.',
    ],
  },
  {
    n: 'Lirios',
    dura: '7 a 14 días',
    tips: [
      'Los botones se abren con los días. Al abrir, retira las anteras (el polen naranja) para que no manchen.',
      'Si el polen mancha la ropa, no frotes: levántalo con cinta adhesiva.',
      'Son tóxicos para los gatos: mantenlos fuera de su alcance.',
    ],
  },
]

export default function Cuidados() {
  return (
    <Pagina id="cuidados">
      <section className="ik-sec ik-sec--portada" aria-label="Cuidados">
        <Portada titulo={<>Cuida tu <em>ramo</em></>}>
          <p>
            Un ramo bien cuidado dura más. Estos seis pasos sirven para todas nuestras flores; más abajo están
            los detalles de cada una.
          </p>
        </Portada>
      </section>

      <section className="ik-sec ik-pasos-c" aria-labelledby="pasos-t">
        <h2 id="pasos-t" className="ik-h2">Seis pasos</h2>
        <ol className="ik-pasos-c__l">
          {PASOS.map((p, i) => (
            <li key={p.t} className="ik-paso ik-marco ik-escena" style={{ ['--i' as string]: i % 3 }}>
              <span className="ik-paso__n">{String(i + 1).padStart(2, '0')}</span>
              <h3>{p.t}</h3>
              <p>{p.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="ik-sec ik-flores" aria-labelledby="flores-t">
        <div className="ik-pagos__head">
          <h2 id="flores-t" className="ik-h2">Flor por flor</h2>
          <p className="ik-lead">Con estos cuidados, cada flor suele durar lo que indicamos abajo; depende también del calor de los días.</p>
        </div>
        <div className="ik-flores__grid">
          {FLORES.map((f, i) => (
            <article key={f.n} className="ik-flor ik-marco ik-escena" style={{ ['--i' as string]: i % 2 }}>
              <header>
                <h3>{f.n}</h3>
                <p className="ik-flor__dura">Suelen durar <strong>{f.dura}</strong></p>
              </header>
              <ul>
                {f.tips.map((t) => <li key={t}>{t}</li>)}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="ik-sec ik-envuelto ik-marco ik-escena" aria-labelledby="envuelto-t">
        <h2 id="envuelto-t" className="ik-h2">¿Lo quieres dejar en su papel?</h2>
        <p>
          Puedes. Lo que necesitan las flores es agua en los tallos: pon el ramo con su envoltorio dentro de un
          florero o un vaso con agua, cuidando que el papel no se moje.
        </p>
        <div className="ik-cta">
          <a className="ik-btn" href={waLink('Hola Ikorart, tengo una duda sobre el cuidado de mi ramo.')} target="_blank" rel="noopener"
            onClick={() => registrar('whatsapp', { desde: 'cuidados' })}>
            Preguntar por WhatsApp <Flecha />
          </a>
          <a className="ik-btn ik-btn--solid" href={urlDe('catalogo')}>Ver catálogo <Flecha dir="e" /></a>
        </div>
      </section>
    </Pagina>
  )
}
