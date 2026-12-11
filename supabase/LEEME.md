# Activar el jardín compartido (Supabase, gratis)

Con esto, cada palabra que alguien siembra en la flor la ven todos los visitantes.
Al llegar a 1000 palabras el jardín se reinicia solo y empieza una flor nueva.
Hasta que lo actives, cada visitante ve solo sus propias dedicatorias.

1. Crea una cuenta en supabase.com y un proyecto nuevo (plan Free). Anota la contraseña de la base de datos.
2. En el proyecto: **SQL Editor → New query**, pega todo el archivo `jardin.sql` y pulsa **Run**.
3. En **Project Settings → API** copia:
   - **Project URL** (algo como `https://abcd1234.supabase.co`)
   - la clave **anon public**
4. Pégalas en `src/ikorart.config.ts`, en `JARDIN`:

   ```ts
   export const JARDIN = {
     url: 'https://abcd1234.supabase.co',
     clave: 'eyJhbGciOi...',
     limite: 1000,
   }
   ```
5. Vuelve a publicar la página (`npm run build`).

La clave "anon" es pública por diseño: las reglas de `jardin.sql` solo permiten leer y
sembrar frases de 1 a 40 caracteres; nadie puede borrar ni editar desde la página.
La página además filtra groserías y enlaces, y permite una siembra cada 8 segundos por visitante.
Para borrar una palabra a mano: Supabase → Table Editor → dedicatorias.

---

# Activar las métricas privadas (panel ejecutivo)

El panel está en `panel.html` (por ejemplo https://wilsongalan-07.github.io/Ikorart-web/panel.html).
No está enlazado desde la página, Google no lo indexa y solo el administrador puede leer los datos.

1. Supabase → **SQL Editor → New query**, pega todo `metricas.sql` y pulsa **Run**.
2. Supabase → **Authentication → Users → Add user → Create new user**: tu correo y una contraseña
   segura, con **Auto Confirm User** activado. El primer usuario que crees es el administrador.
3. Supabase → **Authentication → Sign In / Providers → Email**: desactiva **Allow new users to sign up**,
   para que nadie más pueda crearse una cuenta.
4. Abre `panel.html` y entra con ese correo y contraseña. Desde ese navegador tus visitas ya no se cuentan.

Qué se guarda por visita: página, acción (visita, abrir ramo, clic a WhatsApp, pedido enviado con ramo,
total, entrega y método, siembra, clic a Instagram), de dónde llegó (Instagram, Google, directo…),
dispositivo, navegador, sistema, idioma, zona horaria, tamaño de pantalla, IP y país (los pone la base
de datos con los datos de la conexión). Cada visitante tiene un código al azar: no se guardan nombres,
teléfonos ni mensajes. Las filas de más de 180 días se borran solas.

---

# Activar las últimas publicaciones de Instagram (Behold, gratis)

1. Entra a https://behold.so, crea una cuenta y pulsa **Add feed → Instagram**; conecta @ikorart.
2. En el feed elige el tipo **JSON** y copia su URL (algo como `https://feeds.behold.so/AbCdEf123`).
3. Pégala en `src/ikorart.config.ts`, en `INSTAGRAM_FEED`, y vuelve a publicar.

El feed se actualiza solo cuando publicas en Instagram. Sin feed, la sección muestra una invitación
a seguir la cuenta.

## Catálogo editable y reseñas (panel privado)

1. En Supabase abre **SQL Editor → New query**, pega todo `supabase/catalogo-resenas.sql` y pulsa **Run**.
   No borra nada de lo que ya tienes (jardín y métricas).
2. Entra al panel (`panel.html`) con tu correo y clave de administrador. Arriba verás tres secciones:
   - **Métricas**: lo de siempre.
   - **Catálogo**: cambia precio, nombre, fotos y textos; marca un ramo como *Agotado* (se ve con aviso)
     u *Oculto* (desaparece de la página sin borrarse). «Nuevo ramo» agrega uno con su foto.
     «Restaurar» devuelve un ramo a como estaba en el código.
   - **Reseñas**: las reseñas que deja la gente llegan *por revisar*; solo se ven en la página cuando
     pulsas **Publicar**. Puedes ocultarlas o borrarlas cuando quieras.
3. Hasta que ejecutes el SQL, la página muestra el catálogo de siempre y el formulario de reseñas avisa
   que aún no está activo. No se rompe nada.

Cada ramo tiene su enlace directo: `catalogo.html#ramo-terciopelo` abre la ficha de ese ramo
(el botón «Compartir este ramo» de la ficha lo copia).

## Jardín administrable (palabras de la flor)

1. En Supabase abre **SQL Editor → New query**, pega todo `supabase/jardin-panel.sql` y pulsa **Run**.
   - Limita cada palabra o frase a 30 caracteres.
   - Rechaza groserías, insultos y contenido sexual en la propia base de datos (la página también los frena al escribir).
   - Quita de una vez las palabras ofensivas que ya estuvieran sembradas. El resto del jardín queda igual.
2. En el panel, sección **Jardín**: ves todas las palabras (las ofensivas salen marcadas en rojo), las buscas,
   borras una con la ✕ o pulsas **Reiniciar jardín** para empezar la flor desde cero.
3. La flor de la portada muestra unas 340 palabras: las más recientes del jardín ocupan el lugar de las de base.
