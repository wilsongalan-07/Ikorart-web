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
