-- Ikorart: catálogo editable desde el panel y reseñas con estrellas.
-- Ejecútalo una vez en Supabase → SQL Editor → New query → Run.
-- No toca las tablas que ya tienes (dedicatorias del jardín y visitas de las métricas).
-- Necesita la función es_admin() de metricas.sql (ya la creaste).

-- ============================================================ catálogo
create table if not exists public.ramos_web (
id text primary key check (id ~ '^[a-z0-9-]{1,48}$'),
nombre text not null check (char_length(nombre) between 1 and 60),
categoria text not null check (categoria in ('Rosas', 'Girasoles', 'Gerberas', 'Lirios', 'Mixto')),
flores text not null default '' check (char_length(flores) <= 80),
descripcion text not null default '' check (char_length(descripcion) <= 400),
precio numeric(8, 2) not null check (precio >= 0 and precio < 100000),
foto text check (foto is null or char_length(foto) <= 600),
alt text check (alt is null or char_length(alt) <= 300),
disponible boolean not null default true,
oculto boolean not null default false,
actualizado timestamptz not null default now()
);

create or replace function public.ramos_web_fecha() returns trigger
language plpgsql as $$
begin
new.actualizado := now();
return new;
end $$;

drop trigger if exists ramos_web_fecha on public.ramos_web;
create trigger ramos_web_fecha before insert or update on public.ramos_web
for each row execute function public.ramos_web_fecha();

alter table public.ramos_web enable row level security;

drop policy if exists "ver catalogo" on public.ramos_web;
create policy "ver catalogo" on public.ramos_web for select to anon, authenticated using (true);

drop policy if exists "editar catalogo" on public.ramos_web;
create policy "editar catalogo" on public.ramos_web for all to authenticated
using (public.es_admin()) with check (public.es_admin());

grant select on public.ramos_web to anon, authenticated;
grant insert, update, delete on public.ramos_web to authenticated;

-- Fotos del catálogo: carpeta pública "ramos"; solo el administrador sube o borra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ramos', 'ramos', true, 3145728, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true;

drop policy if exists "fotos ramos subir" on storage.objects;
create policy "fotos ramos subir" on storage.objects for insert to authenticated
with check (bucket_id = 'ramos' and public.es_admin());

drop policy if exists "fotos ramos cambiar" on storage.objects;
create policy "fotos ramos cambiar" on storage.objects for update to authenticated
using (bucket_id = 'ramos' and public.es_admin());

drop policy if exists "fotos ramos borrar" on storage.objects;
create policy "fotos ramos borrar" on storage.objects for delete to authenticated
using (bucket_id = 'ramos' and public.es_admin());

-- ============================================================ reseñas
create table if not exists public.resenas (
id bigint generated always as identity primary key,
creado timestamptz not null default now(),
nombre text not null check (char_length(btrim(nombre)) between 2 and 40),
estrellas smallint not null check (estrellas between 1 and 5),
texto text not null check (char_length(btrim(texto)) between 10 and 500),
ramo text check (ramo is null or char_length(ramo) <= 60),
aprobada boolean not null default false,
ip text
);

create index if not exists resenas_creado on public.resenas (creado desc);

-- Toda reseña nueva llega sin publicar; la IP la pone la base de datos y frena el spam
-- (máximo 3 reseñas por hora desde la misma conexión).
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
new.nombre := btrim(new.nombre);
new.texto := btrim(new.texto);
new.creado := now();
if not public.es_admin() then
new.aprobada := false;
if new.ip is not null and (select count(*) from public.resenas where ip = new.ip and creado > now() - interval '1 hour') >= 3 then
raise exception 'Demasiadas reseñas seguidas. Intenta más tarde.';
end if;
end if;
return new;
end $$;

drop trigger if exists resenas_nueva on public.resenas;
create trigger resenas_nueva before insert on public.resenas
for each row execute function public.resenas_nueva();

alter table public.resenas enable row level security;

drop policy if exists "dejar resena" on public.resenas;
create policy "dejar resena" on public.resenas for insert to anon, authenticated with check (true);

drop policy if exists "ver publicadas" on public.resenas;
create policy "ver publicadas" on public.resenas for select to anon using (aprobada);

drop policy if exists "admin ve todas" on public.resenas;
create policy "admin ve todas" on public.resenas for select to authenticated using (public.es_admin());

drop policy if exists "admin modera" on public.resenas;
create policy "admin modera" on public.resenas for update to authenticated
using (public.es_admin()) with check (public.es_admin());

drop policy if exists "admin borra" on public.resenas;
create policy "admin borra" on public.resenas for delete to authenticated using (public.es_admin());

-- El público solo ve estas columnas (nunca la IP) y solo puede escribir nombre, estrellas, texto y ramo.
revoke all on public.resenas from anon;
grant select (id, creado, nombre, estrellas, texto, ramo, aprobada) on public.resenas to anon;
grant insert (nombre, estrellas, texto, ramo) on public.resenas to anon;
grant select, insert, update, delete on public.resenas to authenticated;
