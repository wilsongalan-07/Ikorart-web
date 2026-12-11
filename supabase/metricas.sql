-- Métricas privadas de Ikorart (panel ejecutivo).
-- Pega este archivo completo en Supabase → SQL Editor → New query → Run.
-- Está escrito sin sangrías para que el editor del celular no lo desordene.

create table if not exists public.visitas (
id bigint generated always as identity primary key,
creada timestamptz not null default now(),
visitante text not null check (char_length(visitante) between 1 and 64),
sesion text not null check (char_length(sesion) between 1 and 64),
pagina text not null check (pagina in ('inicio', 'catalogo', 'pagos', 'cuidados', 'resenas', 'preguntas', 'cuenta')),
evento text not null check (evento in ('vista', 'catalogo', 'ramo', 'whatsapp', 'pedido', 'siembra', 'instagram', 'compartir', 'resena')),
dato jsonb check (dato is null or pg_column_size(dato) <= 1024),
origen text check (char_length(origen) <= 60),
dispositivo text check (char_length(dispositivo) <= 20),
navegador text check (char_length(navegador) <= 20),
sistema text check (char_length(sistema) <= 20),
idioma text check (char_length(idioma) <= 20),
zona_horaria text check (char_length(zona_horaria) <= 60),
pantalla text check (char_length(pantalla) <= 20),
ip text,
pais text
);

create index if not exists visitas_creada on public.visitas (creada desc);

-- La IP y el país los pone la base de datos con los datos de la conexión (el navegador no puede falsearlos).
-- De paso borra las visitas de hace más de 180 días.
create or replace function public.visitas_red() returns trigger
language plpgsql security definer set search_path = public as $$
declare h json;
begin
begin
h := current_setting('request.headers', true)::json;
exception when others then
h := null;
end;
new.ip := left(coalesce(nullif(btrim(split_part(h->>'x-forwarded-for', ',', 1)), ''), h->>'cf-connecting-ip', h->>'x-real-ip'), 60);
new.pais := left(h->>'cf-ipcountry', 8);
new.creada := now();
if random() < 0.01 then
delete from public.visitas where creada < now() - interval '180 days';
end if;
return new;
end $$;

drop trigger if exists visitas_red on public.visitas;
create trigger visitas_red before insert on public.visitas
for each row execute function public.visitas_red();

-- Administrador: queda fijo en la tabla administradores (al crearla se guarda el primer usuario creado).
create table if not exists public.administradores (
id uuid primary key references auth.users (id) on delete cascade,
agregado timestamptz not null default now()
);
alter table public.administradores enable row level security;
revoke all on public.administradores from anon, authenticated;
-- solo si la lista está vacía: nunca agrega a nadie más después
insert into public.administradores (id)
select id from auth.users
where not exists (select 1 from public.administradores)
order by created_at asc limit 1
on conflict (id) do nothing;

-- en un proyecto nuevo (sin ningún usuario), el primer usuario que crees queda como administrador
create or replace function public.primer_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
if not exists (select 1 from public.administradores) and (select count(*) from auth.users) = 1 then
insert into public.administradores (id) values (new.id) on conflict (id) do nothing;
end if;
return new;
end $$;
drop trigger if exists primer_admin on auth.users;
create trigger primer_admin after insert on auth.users
for each row execute function public.primer_admin();

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public, auth as $$
select auth.uid() is not null and exists (select 1 from public.administradores where id = auth.uid());
$$;

-- Seguridad: la página solo puede anotar visitas; solo el administrador con sesión iniciada puede leerlas.
alter table public.visitas enable row level security;

drop policy if exists "anotar visitas" on public.visitas;
create policy "anotar visitas" on public.visitas
for insert to anon, authenticated with check (true);

drop policy if exists "leer visitas admin" on public.visitas;
create policy "leer visitas admin" on public.visitas
for select to authenticated using (public.es_admin());

grant insert on public.visitas to anon, authenticated;
grant select on public.visitas to authenticated;
revoke select on public.visitas from anon;
