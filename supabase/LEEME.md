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

El panel está en `panel.html` (por ejemplo https://ikorart.com/panel.html).
No está enlazado desde la página, Google no lo indexa y solo el administrador puede leer los datos.

1. Supabase → **SQL Editor → New query**, pega todo `metricas.sql` y pulsa **Run**.
2. Supabase → **Authentication → Users → Add user → Create new user**: tu correo y una contraseña
   segura, con **Auto Confirm User** activado. El primer usuario que crees es el administrador.
3. Supabase → **Authentication → Sign In / Providers → Email**: si todavía no usas las cuentas de clientes,
   desactiva **Allow new users to sign up**. Cuando las actives (sección «Cuentas de clientes» más abajo)
   vuelve a encenderlo: los clientes que se registren nunca son administradores.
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

## Cuentas de clientes: compras, cashback y chat

La página `cuenta.html` («Mi cuenta», en el menú y arriba a la derecha) deja que cada cliente se registre,
entre con su correo y contraseña, vea sus compras y su cashback, y escriba directo a Ikorart.
Tú lo manejas desde el panel, en las secciones **Clientes** y **Chat**.

### Activarlo (una sola vez)

1. **Primero el administrador.** El administrador es siempre el *primer* usuario de Authentication → Users.
   Si ya entras al panel, no tienes que hacer nada. Si aún no lo has creado, créalo **antes** de abrir el registro.
2. Supabase → **SQL Editor → New query**, pega todo `supabase/clientes.sql` y pulsa **Run**.
   No borra nada de lo que ya tienes, y puedes ejecutarlo otra vez sin problema.
3. Supabase → **Authentication → Sign In / Providers → Email**: activa **Allow new users to sign up**.
4. Supabase → **Authentication → URL Configuration**:
   - **Site URL**: `https://ikorart.com/cuenta.html`
   - **Redirect URLs**: agrega `https://ikorart.com/cuenta.html`
   Así los enlaces de «confirma tu correo» y «recuperar contraseña» vuelven a «Mi cuenta».
5. **Correos (importante).** El correo de prueba de Supabase solo llega a los miembros de tu equipo en Supabase,
   no a clientes, y permite muy pocos envíos por hora. Elige una opción:
   - **Recomendado:** conecta un servidor de correo gratuito (por ejemplo Resend o Brevo) en
     **Authentication → Emails → SMTP Settings**. Así llegan la confirmación del registro y la recuperación de contraseña.
   - **Rápido:** en **Sign In / Providers → Email** desactiva **Confirm email**. El cliente entra apenas se registra,
     sin confirmar su correo. Ojo: sin SMTP, «¿Olvidaste tu contraseña?» tampoco le llegará a un cliente.
6. Opcional: en **Authentication → Emails → Templates** puedes traducir al español los textos de los correos.

### Cómo se usa

- **Registro del cliente:** nombre y apellido, correo, teléfono (WhatsApp), dirección de entrega, punto de referencia
  (opcional) y contraseña de al menos 8 caracteres con letras y números. Los campos con * son obligatorios.
  Para entrar solo necesita correo y contraseña.
- **Registrar una compra:** panel → **Clientes** → toca al cliente → «Registrar compra». Escribe qué compró
  (te sugiere los ramos y su precio), el monto, la fecha y el método. El cashback se calcula solo.
  Si el cliente usó parte de su saldo como descuento, ponlo en «Usó cashback»: la base de datos no deja
  descontar más de lo que tiene. Si te equivocas, «Borrar» en el historial deshace esa compra.
- **Porcentaje de cashback:** arriba en **Clientes** (empieza en 5 %). Cambiarlo solo afecta las compras nuevas.
- **Chat:** lo que el cliente escribe en «Mi cuenta → Chat» te llega al panel → **Chat**, con un número de
  mensajes sin leer en la pestaña. Responde desde ahí y el cliente lo ve en su chat.
  Se actualiza solo cada pocos segundos (no hay notificación en el teléfono: revisa el panel).
  Cada cliente puede enviar hasta 15 mensajes cada 5 minutos, para evitar abusos.
- **Notas internas:** en la ficha del cliente puedes anotar gustos o fechas importantes. El cliente no las ve.
- Cuando un cliente con sesión iniciada hace un pedido por WhatsApp desde el catálogo o «Pagos y entrega»,
  el mensaje incluye «Cliente registrado: su correo», para que sepas a quién sumarle la compra.

- **Reseñas solo con cuenta:** la página «Reseñas» ahora pide iniciar sesión para escribir una; sin sesión muestra
  una invitación a entrar o crear la cuenta. Cada reseña queda unida a su cliente (máximo 3 por día) y llega
  *por revisar*, igual que antes. El cliente ve las suyas en **Mi cuenta → Reseñas** con su estado («En revisión» o
  «Publicada») y puede borrarlas. En el panel → **Reseñas** ves el nombre y correo de quien la escribió.
  Las reseñas que ya tenías se quedan tal cual. (Para esto ejecuta de nuevo `supabase/clientes.sql`, que se puede
  repetir sin problema.)
- **Cuántas cuentas hay:** panel → **Clientes** muestra el total de cuentas registradas y cuántas son nuevas este mes,
  con nombre, correo, teléfono y fecha de registro de cada una. «Descargar lista» baja un archivo (CSV) para Excel
  o Google Sheets.
- **Pantalla de carga:** «Mi cuenta» muestra la flor de Ikorart («Abriendo tu cuenta…») cada vez que se abre y
  justo después de iniciar sesión, hasta que llegan los datos del cliente.

Cada cliente solo puede ver sus propios datos, compras y mensajes. No puede registrar compras ni cambiarse
el saldo: eso solo lo hace el administrador desde el panel.

## Arreglos de seguridad y métricas (diciembre 2026)

Ejecuta una vez `supabase/seguridad.sql` en **SQL Editor → New query → Run**, después de los demás archivos.
Se puede repetir sin problema. Hace tres cosas:

1. **Administrador fijo.** Tu cuenta de administrador queda guardada en una lista (`administradores`). Antes el
   administrador era «el primer usuario creado»: si algún día se borraba esa cuenta, el siguiente usuario, que
   podía ser un cliente, pasaba a ser administrador. Ahora eso ya no puede pasar.
2. **Métricas completas.** Antes la base de datos solo aceptaba visitas de Inicio y Catálogo; las de Pagos, Cuidados,
   Reseñas, Preguntas y Mi cuenta se perdían. Ahora se guardan todas, y también los eventos «compartir» y «reseña».
3. **Privacidad de reseñas.** Un cliente con sesión iniciada ya no puede leer las reseñas de otros directamente
   (así no puede ver su IP). La página sigue mostrando las publicadas a todo el mundo, como siempre.

Para agregar otro administrador más adelante (por ejemplo, alguien de tu equipo), crea su usuario en
Authentication → Users y ejecuta, cambiando el correo:

```sql
insert into public.administradores (id) select id from auth.users where email = 'correo@ejemplo.com';
```

---

## Reseñas abiertas, sin cuentas (diciembre 2026)

Las cuentas de clientes están desactivadas: la página ya no muestra «Mi cuenta» ni pide iniciar sesión,
y `cuenta.html` lleva a las reseñas. Cualquiera puede dejar una reseña y se publica al instante.

1. Supabase → **SQL Editor → New query**, pega todo `supabase/resenas-abiertas.sql` y pulsa **Run**.
   No borra nada. Las reseñas que estaban «por revisar» siguen ocultas: publícalas desde el panel si quieres.
2. Supabase → **Authentication → Sign In / Providers → Email**: desactiva **Allow new users to sign up**.
   Tu usuario administrador sigue entrando al panel igual.
3. En el panel, sección **Reseñas**: «Publicadas» y «Ocultas». Pulsa «Ocultar» o «Borrar» si alguna no debe verse.

La base de datos sigue frenando el abuso: máximo 3 reseñas por hora desde la misma conexión, sin enlaces
ni groserías. Los datos de clientes, compras y chat se quedan guardados por si algún día se reactivan.

