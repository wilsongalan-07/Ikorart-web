-- Ikorart: reseñas abiertas y automáticas.
-- Ejecútalo una vez en Supabase → SQL Editor → New query → Run (después de los demás .sql).
--  - Cualquiera puede dejar una reseña sin cuenta, como al principio.
--  - La reseña se publica sola al enviarla; desde el panel se puede ocultar o borrar.
--  - Sigue el freno al spam: máximo 3 reseñas por hora desde la misma conexión.
--  - La base de datos rechaza groserías y enlaces aunque alguien salte la página.
-- No borra nada: las reseñas, clientes, compras y mensajes que ya existen se quedan como están.
-- Las reseñas que estaban «por revisar» siguen ocultas: publícalas desde el panel si quieres.

-- 1) Ya no hace falta sesión para dejar una reseña
drop trigger if exists resena_de_cliente on public.resenas;

-- 2) Cada reseña nueva: limpia, sin groserías ni enlaces, con freno al spam, y publicada
create or replace function public.resenas_nueva() returns trigger
language plpgsql security definer set search_path = public as $$
declare h json;
begin
begin
h := current_setting('request.headers', true)::json;
exception when others then
h := null;
end;
new.ip := left(coalesce(nullif(btrim(split_part(h->>'x-forwarded-for', ',', 1)), ''), h->>'cf-connecting-ip', h->>'x-real-ip'), 60);
new.nombre := btrim(regexp_replace(new.nombre, '\s+', ' ', 'g'));
new.texto := btrim(regexp_replace(new.texto, '\s+', ' ', 'g'));
new.creado := now();
if not public.es_admin() then
  new.aprobada := true;
  begin
    new.cliente_id := null;   -- ya no hay cuentas de cliente
  exception when others then null;   -- por si la columna no existe
  end;
  if new.texto ~* '(https?:|www\.)' or new.nombre ~* '(https?:|www\.)' then
    raise exception 'Las reseñas no pueden llevar enlaces.';
  end if;
  if to_regprocedure('public.jardin_ofensivo(text)') is not null then
    if public.jardin_ofensivo(new.nombre || ' ' || new.texto) then
      raise exception 'Por favor, escribe la reseña sin groserías ni insultos.';
    end if;
  end if;
  if new.ip is not null and (select count(*) from public.resenas where ip = new.ip and creado > now() - interval '1 hour') >= 3 then
    raise exception 'Demasiadas reseñas seguidas. Intenta más tarde.';
  end if;
end if;
return new;
end $$;

drop trigger if exists resenas_nueva on public.resenas;
create trigger resenas_nueva before insert on public.resenas
for each row execute function public.resenas_nueva();

-- 3) Permisos: el público escribe solo nombre, estrellas, texto y ramo; lee solo las publicadas (nunca la IP)
drop policy if exists "dejar resena" on public.resenas;
create policy "dejar resena" on public.resenas for insert to anon, authenticated with check (true);

grant insert (nombre, estrellas, texto, ramo) on public.resenas to anon;

drop policy if exists "ver publicadas" on public.resenas;
create policy "ver publicadas" on public.resenas for select to anon using (aprobada);
