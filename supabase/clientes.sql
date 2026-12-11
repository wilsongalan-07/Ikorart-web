-- Ikorart · cuentas de clientes, compras con cashback y chat con Ikorart.
-- Ejecútalo una vez en Supabase → SQL Editor → New query → Run. Se puede volver a ejecutar sin perder datos.
-- Necesita la función es_admin() de metricas.sql (el primer usuario creado es el administrador).
-- No toca el jardín, las métricas ni el catálogo. En las reseñas: desde ahora solo las dejan clientes con sesión iniciada.

-- El panel pregunta a la base de datos si quien entra es el administrador.
grant execute on function public.es_admin() to anon, authenticated;

-- ============================================================ ajustes
create table if not exists public.ajustes (
  clave text primary key,
  valor numeric(8, 2) not null
);
insert into public.ajustes (clave, valor) values ('cashback_pct', 5) on conflict (clave) do nothing;

alter table public.ajustes enable row level security;
drop policy if exists "ver ajustes" on public.ajustes;
create policy "ver ajustes" on public.ajustes for select to anon, authenticated using (true);
drop policy if exists "admin ajustes" on public.ajustes;
create policy "admin ajustes" on public.ajustes for update to authenticated
using (public.es_admin()) with check (public.es_admin() and valor >= 0 and valor <= 50);
grant select on public.ajustes to anon, authenticated;
grant update (valor) on public.ajustes to authenticated;

-- ============================================================ clientes
create table if not exists public.clientes (
  id uuid primary key references auth.users (id) on delete cascade,
  creado timestamptz not null default now(),
  nombre text not null check (char_length(btrim(nombre)) between 2 and 60),
  correo text not null check (char_length(correo) <= 160),
  telefono text not null check (char_length(regexp_replace(telefono, '\D', '', 'g')) between 7 and 15),
  direccion text not null check (char_length(btrim(direccion)) between 4 and 200),
  referencia text check (referencia is null or char_length(referencia) <= 160),
  notas text check (notas is null or char_length(notas) <= 500) -- solo para Ikorart
);

-- Al registrarse, la ficha del cliente se crea sola con los datos del formulario.
create or replace function public.nuevo_cliente() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  if coalesce(m ->> 'nombre', '') = '' then return new; end if; -- p. ej. el administrador
  insert into public.clientes (id, nombre, correo, telefono, direccion, referencia)
  values (
    new.id,
    left(btrim(m ->> 'nombre'), 60),
    lower(new.email),
    left(btrim(coalesce(m ->> 'telefono', '')), 24),
    left(btrim(coalesce(m ->> 'direccion', '')), 200),
    nullif(left(btrim(coalesce(m ->> 'referencia', '')), 160), '')
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists al_registrarse on auth.users;
create trigger al_registrarse after insert on auth.users
for each row execute function public.nuevo_cliente();

-- El cliente solo cambia sus propios datos de contacto (nunca el correo ni las notas).
create or replace function public.cuidar_cliente() returns trigger
language plpgsql set search_path = public as $$
begin
  new.nombre := btrim(new.nombre);
  new.direccion := btrim(new.direccion);
  if not public.es_admin() then
    new.id := old.id; new.correo := old.correo; new.creado := old.creado; new.notas := old.notas;
  end if;
  return new;
end $$;
drop trigger if exists cuidar_cliente on public.clientes;
create trigger cuidar_cliente before update on public.clientes
for each row execute function public.cuidar_cliente();

alter table public.clientes enable row level security;
drop policy if exists "cliente se ve" on public.clientes;
create policy "cliente se ve" on public.clientes for select to authenticated
using (id = auth.uid() or public.es_admin());
drop policy if exists "cliente se edita" on public.clientes;
create policy "cliente se edita" on public.clientes for update to authenticated
using (id = auth.uid() or public.es_admin()) with check (id = auth.uid() or public.es_admin());
drop policy if exists "admin borra cliente" on public.clientes;
create policy "admin borra cliente" on public.clientes for delete to authenticated using (public.es_admin());
grant select, update, delete on public.clientes to authenticated;

-- ============================================================ compras y cashback
create table if not exists public.compras (
  id bigint generated always as identity primary key,
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  creado timestamptz not null default now(),
  fecha date not null default ((now() at time zone 'America/Caracas')::date),
  detalle text not null check (char_length(btrim(detalle)) between 2 and 160),
  monto numeric(10, 2) not null check (monto >= 0 and monto < 100000),
  metodo text check (metodo is null or char_length(metodo) <= 30),
  cashback numeric(10, 2) check (cashback is null or cashback >= 0), -- ganado con esta compra
  canje numeric(10, 2) not null default 0 check (canje >= 0)          -- saldo usado en esta compra
);
create index if not exists compras_cliente on public.compras (cliente_id, fecha desc);

-- Saldo de cashback: lo ganado menos lo usado.
create or replace function public.saldo_cashback(c uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(coalesce(cashback, 0) - canje), 0) from public.compras
  where cliente_id = c and (c = auth.uid() or public.es_admin());
$$;
grant execute on function public.saldo_cashback(uuid) to authenticated;

-- Si no se indica el cashback, se calcula con el porcentaje de ajustes; el canje no puede pasar del saldo.
create or replace function public.cuidar_compra() returns trigger
language plpgsql set search_path = public as $$
declare pct numeric; disponible numeric;
begin
  new.detalle := btrim(new.detalle);
  if new.cashback is null then
    select valor into pct from public.ajustes where clave = 'cashback_pct';
    new.cashback := round(new.monto * coalesce(pct, 0) / 100, 2);
  end if;
  if new.canje > 0 then
    select coalesce(sum(coalesce(cashback, 0) - canje), 0) into disponible from public.compras
    where cliente_id = new.cliente_id and (tg_op = 'INSERT' or id <> new.id);
    if new.canje > disponible then
      raise exception 'El cliente solo tiene % de cashback disponible.', disponible;
    end if;
    if new.canje > new.monto then raise exception 'El canje no puede ser mayor que la compra.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists cuidar_compra on public.compras;
create trigger cuidar_compra before insert or update on public.compras
for each row execute function public.cuidar_compra();

alter table public.compras enable row level security;
drop policy if exists "cliente ve sus compras" on public.compras;
create policy "cliente ve sus compras" on public.compras for select to authenticated
using (cliente_id = auth.uid() or public.es_admin());
drop policy if exists "admin compras" on public.compras;
create policy "admin compras" on public.compras for all to authenticated
using (public.es_admin()) with check (public.es_admin());
grant select, insert, update, delete on public.compras to authenticated;

-- ============================================================ chat
create table if not exists public.mensajes (
  id bigint generated always as identity primary key,
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  creado timestamptz not null default now(),
  de text not null check (de in ('cliente', 'ikorart')),
  texto text not null check (char_length(btrim(texto)) between 1 and 1000),
  leido boolean not null default false -- leído por quien lo recibe
);
create index if not exists mensajes_cliente on public.mensajes (cliente_id, creado);

-- Quién escribe lo decide la base de datos, no la página; y un cliente no puede inundar el chat.
create or replace function public.cuidar_mensaje() returns trigger
language plpgsql set search_path = public as $$
begin
  new.texto := btrim(new.texto);
  new.creado := now();
  new.leido := false;
  if public.es_admin() then
    new.de := 'ikorart';
  else
    if new.cliente_id is distinct from auth.uid() then raise exception 'Sin permiso.'; end if;
    new.de := 'cliente';
    if (select count(*) from public.mensajes where cliente_id = new.cliente_id and de = 'cliente'
        and creado > now() - interval '5 minutes') >= 15 then
      raise exception 'Enviaste muchos mensajes seguidos. Espera un momento.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists cuidar_mensaje on public.mensajes;
create trigger cuidar_mensaje before insert on public.mensajes
for each row execute function public.cuidar_mensaje();

-- Solo quien recibe un mensaje puede marcarlo como leído.
create or replace function public.cuidar_leido() returns trigger
language plpgsql set search_path = public as $$
begin
  if (old.de = 'cliente') <> public.es_admin() then new.leido := old.leido; end if;
  return new;
end $$;
drop trigger if exists cuidar_leido on public.mensajes;
create trigger cuidar_leido before update on public.mensajes
for each row execute function public.cuidar_leido();

alter table public.mensajes enable row level security;
drop policy if exists "ver chat" on public.mensajes;
create policy "ver chat" on public.mensajes for select to authenticated
using (cliente_id = auth.uid() or public.es_admin());
drop policy if exists "escribir chat" on public.mensajes;
create policy "escribir chat" on public.mensajes for insert to authenticated
with check (cliente_id = auth.uid() or public.es_admin());
drop policy if exists "marcar leido" on public.mensajes;
create policy "marcar leido" on public.mensajes for update to authenticated
using (cliente_id = auth.uid() or public.es_admin()) with check (cliente_id = auth.uid() or public.es_admin());
drop policy if exists "admin borra mensajes" on public.mensajes;
create policy "admin borra mensajes" on public.mensajes for delete to authenticated using (public.es_admin());
grant select, insert on public.mensajes to authenticated;
grant update (leido) on public.mensajes to authenticated;
grant delete on public.mensajes to authenticated;

-- ============================================================ reseñas solo de clientes con cuenta
-- Desde ahora solo un cliente con sesión iniciada puede dejar una reseña. Cada reseña queda
-- unida a su cuenta: el cliente ve las suyas (publicadas o en revisión) en «Mi cuenta» y puede borrarlas.
-- Las reseñas que ya existían se quedan como están.
create or replace function public.resena_de_cliente() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- el administrador y lo que escribes a mano en Supabase (SQL Editor, Table Editor) no pasan por esta regla
  if public.es_admin() or coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then
    return new;
  end if;
  if auth.uid() is null or not exists (select 1 from public.clientes where id = auth.uid()) then
    raise exception 'Inicia sesión para dejar tu reseña.';
  end if;
  new.cliente_id := auth.uid();
  if (select count(*) from public.resenas where cliente_id = auth.uid() and creado > now() - interval '1 day') >= 3 then
    raise exception 'Ya dejaste varias reseñas hoy. Gracias, puedes escribir otra mañana.';
  end if;
  return new;
end $$;

do $$ begin
  if to_regclass('public.resenas') is not null then
    alter table public.resenas add column if not exists cliente_id uuid references public.clientes(id) on delete set null;
    create index if not exists resenas_cliente on public.resenas (cliente_id);

    drop trigger if exists resena_de_cliente on public.resenas;
    create trigger resena_de_cliente before insert on public.resenas
      for each row execute function public.resena_de_cliente();

    -- la página ya no deja escribir reseñas sin sesión
    revoke insert on public.resenas from anon;
    drop policy if exists "dejar resena" on public.resenas;
    create policy "dejar resena" on public.resenas for insert to authenticated
      with check (cliente_id = auth.uid() or public.es_admin());

    -- un cliente con sesión iniciada ve las publicadas y las suyas, y puede borrar las suyas
    drop policy if exists "ver publicadas clientes" on public.resenas;
    create policy "ver publicadas clientes" on public.resenas for select to authenticated using (aprobada);
    drop policy if exists "ver mis resenas" on public.resenas;
    create policy "ver mis resenas" on public.resenas for select to authenticated using (cliente_id = auth.uid());
    drop policy if exists "borrar mi resena" on public.resenas;
    create policy "borrar mi resena" on public.resenas for delete to authenticated using (cliente_id = auth.uid());
  end if;
end $$;
