"""
Actualiza la sección de Instagram con publicaciones descargadas.

Uso:  python3 scripts/actualizar-instagram.py <carpeta>
<carpeta> debe tener posts.json (lista de {archivo, enlace, video, texto, fecha}) y las fotos
ig-1.webp … ig-6.webp (640x640). Copia las fotos a src/assets/instagram/ y regenera
src/instagram-posts.ts. Sale con código 3 si las publicaciones son las mismas (no hay nada nuevo).
"""
import json, os, re, shutil, sys

raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
origen = sys.argv[1]
posts = json.load(open(os.path.join(origen, 'posts.json'), encoding='utf-8'))[:6]
if not posts:
    sys.exit('posts.json está vacío')

destino_ts = os.path.join(raiz, 'src', 'instagram-posts.ts')
if os.path.exists(destino_ts):
    actuales = re.findall(r'enlace: "([^"]+)"', open(destino_ts, encoding='utf-8').read())
    if actuales == [p['enlace'] for p in posts]:
        print('Sin publicaciones nuevas.')
        sys.exit(3)

carpeta = os.path.join(raiz, 'src', 'assets', 'instagram')
os.makedirs(carpeta, exist_ok=True)
for f in os.listdir(carpeta):
    os.remove(os.path.join(carpeta, f))
for i, p in enumerate(posts):
    shutil.copy(os.path.join(origen, p['archivo']), os.path.join(carpeta, f'ig-{i + 1}.webp'))

def limpiar(t):
    t = re.sub(r'#\S+', '', t or '')
    return re.sub(r'\s+', ' ', t).strip()[:180]

imps = '\n'.join(f"import ig{i + 1} from './assets/instagram/ig-{i + 1}.webp'" for i in range(len(posts)))
filas = ',\n'.join(
    f"  {{ id: '{i + 1}', img: ig{i + 1}, enlace: {json.dumps(p['enlace'])}, video: {str(bool(p['video'])).lower()}, "
    f"texto: {json.dumps(limpiar(p['texto']), ensure_ascii=False)}, fecha: {json.dumps((p.get('fecha') or '')[:10])} }}"
    for i, p in enumerate(posts))
open(destino_ts, 'w', encoding='utf-8').write(f"""/**
 * Últimas publicaciones de @ikorart, guardadas dentro de la página (sin servicios externos).
 * Se actualizan leyendo la cuenta con Composio y scripts/actualizar-instagram.py.
 * Última publicación: {(posts[0].get('fecha') or '')[:10]}.
 */
{imps}

export type PostIG = {{ id: string; img: string; enlace: string; video: boolean; texto: string; fecha: string }}

export const POSTS_INSTAGRAM: PostIG[] = [
{filas},
]
""")
print(f'Actualizadas {len(posts)} publicaciones.')
