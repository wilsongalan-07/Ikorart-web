/* Cuidados de las flores: los usa la página de Cuidados y el asistente de WhatsApp e Instagram. */

export const PASOS: { t: string; d: string }[] = [
  { t: 'Agua el mismo día', d: 'Pásalo a un florero apenas llegue. Mientras tanto, déjalo en un lugar fresco y a la sombra.' },
  { t: 'Tallos en diagonal', d: 'Recorta 1 o 2 cm con tijera o cuchillo bien afilado, en diagonal, para que beban mejor. Repite cada dos o tres días.' },
  { t: 'Sin hojas bajo el agua', d: 'Las hojas sumergidas se pudren y enturbian el agua. Deja solo las que quedan por encima.' },
  { t: 'Agua limpia, florero limpio', d: 'Cambia el agua cada dos días, a temperatura ambiente, y lava el florero cada vez.' },
  { t: 'Lejos del sol y del calor', d: 'Evita el sol directo, el carro, las corrientes de aire y la frutera: la fruta madura suelta un gas que marchita las flores antes.' },
  { t: 'Retira lo marchito', d: 'Quita las flores y los pétalos que se marchiten para que el resto del ramo dure más.' },
]

/** min y max: días que suele durar en el florero (para la gráfica de la página de Cuidados). */
export const FLORES: { n: string; dura: string; min: number; max: number; tips: string[] }[] = [
  {
    n: 'Rosas',
    dura: '5 a 7 días',
    min: 5,
    max: 7,
    tips: [
      'Si una rosa se dobla del cuello, vuelve a cortar el tallo y déjala unas horas en agua fresca: suele enderezarse.',
      'Los pétalos de afuera más maltratados son de protección; puedes quitarlos con cuidado.',
    ],
  },
  {
    n: 'Girasoles',
    dura: '6 a 10 días',
    min: 6,
    max: 10,
    tips: [
      'Beben mucha agua: usa un florero alto y revisa el nivel todos los días.',
      'Sus cabezas pesan; un florero firme y de boca estrecha los mantiene derechos.',
    ],
  },
  {
    n: 'Gerberas',
    dura: '4 a 7 días',
    min: 4,
    max: 7,
    tips: [
      'Prefieren poca agua, unos 5 cm: sus tallos se ablandan si quedan muy sumergidos.',
      'Haz el corte limpio y apóyalas en un florero que sostenga la flor.',
    ],
  },
  {
    n: 'Lirios',
    dura: '7 a 14 días',
    min: 7,
    max: 14,
    tips: [
      'Los botones se abren con los días. Al abrir, retira las anteras (el polen naranja) para que no manchen.',
      'Si el polen mancha la ropa, no frotes: levántalo con cinta adhesiva.',
      'Son tóxicos para los gatos: mantenlos fuera de su alcance.',
    ],
  },
]
