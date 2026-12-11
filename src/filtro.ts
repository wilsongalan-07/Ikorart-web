/**
 * Filtro de groserías e insultos para todo lo que se publica en la página (jardín y reseñas).
 * Normaliza tildes, mayúsculas, letras repetidas y trucos como "pvt4", "p.u.t.a" o "m1erda".
 * La base de datos repite este control (supabase/jardin-panel.sql), así nadie lo salta.
 */

/* Palabras que se bloquean solo si aparecen completas (son parte de palabras normales: "computadora", "película"). */
const EXACTAS = [
  'puta', 'puto', 'putas', 'putos', 'culo', 'culos', 'cono', 'verga', 'vergas', 'pinga', 'pingas', 'marico', 'maricos',
  'marica', 'maricas', 'maricon', 'maricones', 'perra', 'perras', 'zorra', 'zorras', 'mierda', 'mierdas', 'carajo',
  'joder', 'jodete', 'jodido', 'jodida', 'pendejo', 'pendeja', 'pendejos', 'pendejas', 'idiota', 'idiotas', 'imbecil',
  'imbeciles', 'estupido', 'estupida', 'estupidos', 'estupidas', 'tarado', 'tarada', 'retrasado', 'retrasada', 'mongolico',
  'mongolica', 'subnormal', 'gonorrea', 'malparido', 'malparida', 'cabron', 'cabrona', 'cabrones', 'huevon', 'huevona',
  'guevon', 'guevona', 'webon', 'webona', 'gueva', 'mamon', 'mamona', 'chupamela', 'chupala',
  'mamala', 'pajuo', 'pajua', 'pajero', 'pajera', 'coger', 'cogida', 'follar', 'tetas', 'teta', 'polla', 'pollas',
  'concha', 'chocho', 'cuca', 'cucas', 'totona', 'nalgas', 'sexo', 'porno', 'puteria', 'prostituta', 'zorron',
  'golfa', 'ramera', 'furcia', 'naco', 'naca', 'negro de mierda', 'sudaca', 'veneco', 'venecos', 'nazi', 'nazis',
  'hitler', 'violar', 'violador', 'violacion', 'matate', 'muerete', 'suicidate', 'fuck', 'fucking', 'fucker', 'shit',
  'bitch', 'bitches', 'dick', 'cock', 'pussy', 'cunt', 'whore', 'slut', 'nigger', 'nigga', 'fag', 'faggot', 'retard',
  'asshole', 'bastard', 'motherfucker', 'sex', 'porn', 'basura', 'escoria', 'gordo asqueroso', 'rata', 'ratas', 'lacra', 'lacras', 'malandro', 'malandra', 'choro', 'chora', 'bruto', 'bruta',
]
/* Palabras que se bloquean aunque estén pegadas a otras ("hijueputa", "mamaguevo"). */
const CONTENIDAS = [
  'hijueputa', 'hijoeputa', 'hijodeputa', 'hijadeputa', 'hdp', 'mamaguevo', 'mamahuevo', 'mamaguebo', 'mamagueva',
  'mamawebo', 'malparid', 'gonorre', 'mierd', 'pinga', 'puteri', 'putit', 'putot', 'chupamel', 'mamamel', 'pajuz', 'motherfuck', 'fuck', 'nigg',
  'faggot', 'pussy', 'whore', 'porno', 'nazi', 'hitler', 'violad', 'suicid', 'matate', 'muerete', 'conodetumadre', 
]

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i', '€': 'e' }

/** minúsculas, sin tildes, con números convertidos en letras y sin letras alargadas. */
export function normal(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[01345789@$!|€]/g, (c) => LEET[c] ?? c)
    .replace(/v(?=[aeiou]?t)/g, 'u') // "pvta"
    .replace(/(.)\1{2,}/g, '$1') // tres o más iguales: "puuuta" → "puta" ("perra" no se vuelve "pera")
}

const EXACTAS_N = new Set(EXACTAS.map(normal))
const CONTENIDAS_N = CONTENIDAS.map(normal)

/** true si el texto trae una grosería, un insulto o contenido sexual. */
export function esOfensivo(texto: string): boolean {
  const n = normal(texto)
  const palabras = n.split(/[^a-zñ]+/).filter(Boolean)
  if (palabras.some((p) => EXACTAS_N.has(p))) return true
  // frases de dos palabras de la lista ("negro de mierda" ya cae por "mierda")
  for (let i = 0; i < palabras.length - 1; i++) if (EXACTAS_N.has(`${palabras[i]} ${palabras[i + 1]}`)) return true
  // pegadas o separadas con puntos y espacios: "p.u.t.a", "hijue puta"
  const junto = n.replace(/[^a-zñ]/g, '')
  if (CONTENIDAS_N.some((c) => junto.includes(c.replace(/[^a-zñ]/g, '')))) return true
  // letras sueltas separadas: "p u t a"
  if (/^(?:[a-zñ][^a-zñ]+){2,}[a-zñ]$/.test(n.trim()) && EXACTAS_N.has(junto)) return true
  return false
}
