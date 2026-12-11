-- Ikorart · arreglos de seguridad y métricas (diciembre 2026).
-- Ejecútalo una vez en Supabase → SQL Editor → New query → Run, DESPUÉS de los demás archivos.
-- Se puede volver a ejecutar sin perder datos.

-- 1) El administrador queda fijo en una lista: ya no depende de "el primer usuario creado".
-- Se llena una sola vez con el primer usuario (tu cuenta de administrador actual).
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
grant execute on function public.es_admin() to anon, authenticated;

-- 2) Métricas: aceptar las visitas de todas las páginas y los eventos nuevos
-- (antes solo se guardaban las de inicio y catálogo).
alter table public.visitas drop constraint if exists visitas_pagina_check;
alter table public.visitas add constraint visitas_pagina_check
check (pagina in ('inicio', 'catalogo', 'pagos', 'cuidados', 'resenas', 'preguntas', 'cuenta'));
alter table public.visitas drop constraint if exists visitas_evento_check;
alter table public.visitas add constraint visitas_evento_check
check (evento in ('vista', 'catalogo', 'ramo', 'whatsapp', 'pedido', 'siembra', 'instagram', 'compartir', 'resena'));

-- 3) Reseñas: un cliente con sesión ya no puede leer las de otros por su cuenta
-- (así no ve la IP de nadie). La página muestra las publicadas sin sesión, como siempre.
do $$ begin
if to_regclass('public.resenas') is not null then
drop policy if exists "ver publicadas clientes" on public.resenas;
end if;
end $$;
