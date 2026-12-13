-- Ikorart · panel de floristas (pedidos.ikorart.com): cada florista entra con su cuenta y ve SOLO
-- los ramos que elaboró, con su comisión. Nada de clientes, teléfonos ni pagos.
-- Se puede volver a ejecutar. Lo aplica scripts/negocio-vps.sh (después de negocio.sql).

-- ajuste de la comisión (8 % del precio de venta del ramo, sin delivery)
insert into public.negocio_ajustes (clave, valor) values ('comision_florista', '8') on conflict (clave) do nothing;

-- los floristas: id = el usuario de Supabase Auth de esa persona (se crea en el panel de Supabase)
create table if not exists public.floristas (
  id uuid primary key,
  nombre text not null check (char_length(btrim(nombre)) between 2 and 60),
  creado timestamptz not null default now()
);
alter table public.floristas enable row level security;

-- a qué florista se le acredita cada pedido (vacío = sin asignar)
alter table public.pedidos add column if not exists florista text not null default ''
  check (char_length(florista) <= 60);

-- todo lo que ya se elaboró desde diciembre queda a nombre de Wilson (todos los ramos los hace él)
update public.pedidos set florista = 'Wilson'
where florista = '' and estado in ('pagado', 'preparando', 'en_camino', 'entregado')
  and coalesce(para_fecha, creado::date) >= date '2026-12-01';

create or replace function public.es_florista() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select auth.uid() is not null and exists (select 1 from public.floristas where id = auth.uid());
$$;

-- nombre del florista que tiene la sesión (vacío si no lo es)
create or replace function public.mi_florista() returns text
language sql stable security definer set search_path = public, auth as $$
  select coalesce((select nombre from public.floristas where id = auth.uid()), '');
$$;

-- Los ramos elaborados (cobrados) entre dos días. Solo los del florista con sesión.
-- Venta = precio del ramo menos descuento (sin delivery). Costo = lo que salió del inventario (costo real).
create or replace function public.florista_pedidos(desde date, hasta date)
returns table (codigo text, dia date, ramo text, color text, cantidad int, venta numeric, costo numeric,
               ganancia numeric, comision numeric)
language sql stable security definer set search_path = public, auth as $$
  select p.codigo,
         coalesce(p.para_fecha, (p.pagado_el at time zone 'America/Caracas')::date) as dia,
         p.ramo_nombre, p.color, p.cantidad,
         greatest(p.precio - p.descuento, 0) as venta,
         coalesce((select -sum(m.cantidad * coalesce(m.costo_unit, 0)) from public.movimientos m
                   where m.pedido_id = p.id and m.motivo in ('venta', 'devolucion')), 0) as costo,
         greatest(p.precio - p.descuento, 0) - coalesce((select -sum(m.cantidad * coalesce(m.costo_unit, 0)) from public.movimientos m
                   where m.pedido_id = p.id and m.motivo in ('venta', 'devolucion')), 0) as ganancia,
         round(greatest(p.precio - p.descuento, 0) * coalesce((select nullif(valor, '')::numeric from public.negocio_ajustes where clave = 'comision_florista'), 8) / 100, 2) as comision
  from public.pedidos p
  where public.es_florista()
    and p.florista = public.mi_florista()
    and p.estado in ('pagado', 'preparando', 'en_camino', 'entregado')
    and coalesce(p.para_fecha, (p.pagado_el at time zone 'America/Caracas')::date) between desde and hasta
  order by dia desc, p.codigo;
$$;

-- Totales de la empresa en esos días (ventas y ganancia de todos los ramos) y lo que le toca al florista.
create or replace function public.florista_resumen(desde date, hasta date)
returns table (ramos int, venta numeric, ganancia numeric, comision numeric)
language sql stable security definer set search_path = public, auth as $$
  select count(*)::int, coalesce(sum(venta), 0), coalesce(sum(ganancia), 0), coalesce(sum(comision), 0)
  from public.florista_pedidos(desde, hasta);
$$;

-- Empresa: ventas y ganancia de TODOS los ramos del periodo (sin el detalle de clientes)
create or replace function public.florista_empresa(desde date, hasta date)
returns table (ramos int, venta numeric, ganancia numeric)
language sql stable security definer set search_path = public, auth as $$
  select count(*)::int, coalesce(sum(greatest(p.precio - p.descuento, 0)), 0),
         coalesce(sum(greatest(p.precio - p.descuento, 0) - coalesce((select -sum(m.cantidad * coalesce(m.costo_unit, 0)) from public.movimientos m
                  where m.pedido_id = p.id and m.motivo in ('venta', 'devolucion')), 0)), 0)
  from public.pedidos p
  where public.es_florista() and p.estado in ('pagado', 'preparando', 'en_camino', 'entregado')
    and coalesce(p.para_fecha, (p.pagado_el at time zone 'America/Caracas')::date) between desde and hasta;
$$;

revoke all on function public.es_florista(), public.mi_florista(), public.florista_pedidos(date, date),
  public.florista_resumen(date, date), public.florista_empresa(date, date) from public, anon;
grant execute on function public.es_florista(), public.mi_florista(), public.florista_pedidos(date, date),
  public.florista_resumen(date, date), public.florista_empresa(date, date) to authenticated;

-- el florista puede leer su propia ficha (para saber si la cuenta es de florista)
grant select on public.floristas to authenticated;
drop policy if exists "florista ve su ficha" on public.floristas;
create policy "florista ve su ficha" on public.floristas for select to authenticated using (id = auth.uid());
drop policy if exists "admin" on public.floristas;
create policy "admin" on public.floristas for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant all on public.floristas to service_role;
