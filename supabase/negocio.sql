-- Ikorart · negocio: pedidos, clientes, inventario con códigos, finanzas y el jardín que crece con las ventas.
-- Lo aplica scripts/negocio-vps.sh (o pégalo en Supabase → SQL Editor). Se puede volver a ejecutar sin perder datos.
-- Necesita es_admin() de metricas.sql. Si existen las tablas del bot (bot.sql), las comandas del bot se
-- convierten solas en pedidos y cada cliente nuevo que escribe siembra una semilla.
--
-- Qué hay aquí:
--   pedidos        cada venta: cliente, ramo, entrega, pago, fechas y estado (la «hoja» principal del panel)
--   insumos        cada flor o material con su código (ROS-ROJ = rosa roja…), mínimo, paquete y costo
--   recetas        qué lleva cada ramo (Granate = 6 rosas): al pagarse un pedido se descuenta del inventario
--   movimientos    entradas y salidas del inventario (compras, ventas, mermas, ajustes)
--   cuentas        dónde está el dinero (Pago Móvil, Zelle, Binance, efectivo) con su saldo inicial
--   gastos         todo lo que se paga (flores, delivery, empaque…)
--   aportes        el dinero que los socios inyectan a la empresa (cuenta «capital»)
--   semillas       cada pedido o cliente nuevo siembra una palabra en la flor de la portada
--   flores         flores completadas (al llegar a la meta) para «Flores que crecieron»

-- ============================================================ ajustes
create table if not exists public.negocio_ajustes (
  clave text primary key check (clave ~ '^[a-z_]{2,40}$'),
  valor text not null check (char_length(valor) <= 2000)
);
insert into public.negocio_ajustes (clave, valor) values
  ('jardin_meta', '500'),          -- semillas para completar una flor
  ('flores_por_ramo', '12')        -- flores para formar un ramo (= una nueva floristería)
on conflict (clave) do nothing;

-- código corto y fácil de dictar (sin 0/O ni 1/I), igual que el del bot
create or replace function public.codigo_pedido() returns text
language plpgsql volatile set search_path = public as $$
declare letras constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text;
begin
  loop
    c := '';
    for i in 1..4 loop c := c || substr(letras, 1 + floor(random() * length(letras))::int, 1); end loop;
    exit when not exists (select 1 from public.pedidos where codigo = c);
  end loop;
  return c;
end $$;

create or replace function public.hoy_vzla() returns date
language sql stable as $$ select (now() at time zone 'America/Caracas')::date $$;

-- minúsculas y sin tildes (para comparar colores: «Rojas» ≈ «rojo»)
create or replace function public.texto_normal(t text) returns text
language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'áéíóúüñ', 'aeiouun')
$$;

-- ============================================================ pedidos
create table if not exists public.pedidos (
  id bigint generated always as identity primary key,
  codigo text not null unique check (codigo ~ '^[A-Z0-9]{4,8}$'),
  creado timestamptz not null default now(),                           -- cuándo se hizo la solicitud
  origen text not null default 'tienda' check (origen in ('web', 'whatsapp', 'instagram', 'tienda', 'telefono', 'otro')),
  cliente_nombre text not null default '' check (char_length(cliente_nombre) <= 80),
  cliente_telefono text not null default '' check (char_length(cliente_telefono) <= 30),
  cliente_usuario text not null default '' check (char_length(cliente_usuario) <= 120),   -- @instagram o chat
  recibe text not null default '' check (char_length(recibe) <= 150),
  ramo_id text check (ramo_id is null or char_length(ramo_id) <= 48),
  ramo_nombre text not null default '' check (char_length(ramo_nombre) <= 80),
  cantidad int not null default 1 check (cantidad between 1 and 500),
  color text not null default '' check (char_length(color) <= 80),
  extras text not null default '' check (char_length(extras) <= 300),   -- personalización, peluche, chocolates…
  precio numeric(10, 2) not null default 0 check (precio >= 0 and precio < 100000),           -- ramo × cantidad + extras
  descuento numeric(10, 2) not null default 0 check (descuento >= 0 and descuento < 100000),
  entrega text not null default 'pickup' check (entrega in ('pickup', 'delivery')),
  zona text not null default '' check (char_length(zona) <= 80),
  direccion text not null default '' check (char_length(direccion) <= 250),
  delivery_cobrado numeric(10, 2) not null default 0 check (delivery_cobrado >= 0 and delivery_cobrado < 10000),
  delivery_pagado numeric(10, 2) not null default 0 check (delivery_pagado >= 0 and delivery_pagado < 10000),  -- al motorizado
  total numeric(10, 2) generated always as (greatest(precio + delivery_cobrado - descuento, 0)) stored,
  para_fecha date,                                                      -- para qué día es
  para_hora text not null default '' check (char_length(para_hora) <= 40),
  para_texto text not null default '' check (char_length(para_texto) <= 120),   -- lo que dijo el cliente
  tarjeta text not null default '' check (char_length(tarjeta) <= 300),
  metodo text not null default '' check (metodo in ('', 'pago_movil', 'zelle', 'binance', 'efectivo_usd', 'efectivo_bs', 'otro')),
  monto_bs numeric(14, 2) check (monto_bs is null or (monto_bs >= 0 and monto_bs < 1e12)),
  tasa numeric(14, 4) check (tasa is null or tasa > 0),
  referencia text not null default '' check (char_length(referencia) <= 80),
  pagado_el timestamptz,                                                -- cuándo se pagó
  entregado_el timestamptz,
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'por_verificar', 'pagado', 'preparando', 'en_camino', 'entregado', 'cancelado')),
  cancelado_motivo text not null default '' check (char_length(cancelado_motivo) <= 200),
  nota text not null default '' check (char_length(nota) <= 1000),
  descontado boolean not null default false,                            -- ya salió del inventario
  actualizado timestamptz not null default now()
);
alter table public.pedidos alter column codigo set default public.codigo_pedido();
create index if not exists pedidos_creado on public.pedidos (creado desc);
create index if not exists pedidos_pagado on public.pedidos (pagado_el desc) where pagado_el is not null;
create index if not exists pedidos_para on public.pedidos (para_fecha);
create index if not exists pedidos_telefono on public.pedidos (cliente_telefono);

-- ============================================================ inventario
create table if not exists public.insumos (
  codigo text primary key check (codigo ~ '^[A-Z0-9-]{2,16}$'),
  nombre text not null check (char_length(btrim(nombre)) between 2 and 60),
  grupo text not null check (char_length(btrim(grupo)) between 2 and 30),     -- Rosa, Girasol, Papel…
  color text not null default '' check (char_length(color) <= 30),
  unidad text not null default 'unidad' check (char_length(unidad) <= 20),
  minimo numeric(10, 2) not null default 0 check (minimo >= 0),
  costo numeric(12, 4) not null default 0 check (costo >= 0),                 -- costo por unidad en $ (lo calcula la base)
  principal boolean not null default false,                                    -- el que se usa si no hay color
  activo boolean not null default true,
  creado timestamptz not null default now()
);

-- Paquetes: la flor llega en paquetes (la rosa trae 24) y se cuenta por unidades. Se guarda el precio del
-- paquete y la base calcula sola el costo de cada unidad (13 $ / 24 = 0,5417 $ por rosa). El stock y las
-- recetas siguen en unidades; el panel las muestra como «1 paquete + 6».
drop view if exists public.inventario;
alter table public.insumos add column if not exists por_paquete numeric(10, 2) not null default 1 check (por_paquete > 0 and por_paquete < 100000);
alter table public.insumos add column if not exists costo_paquete numeric(10, 2) not null default 0 check (costo_paquete >= 0 and costo_paquete < 1000000);
alter table public.insumos alter column costo type numeric(12, 4);
-- flor (rosa, girasol, rusco…) o artículo (papel coreano, lazo, caja…): el panel los muestra por separado
alter table public.insumos add column if not exists tipo text not null default 'flor' check (tipo in ('flor', 'articulo'));
-- los que ya tenían costo por unidad pasan a tener precio de paquete (paquete de 1)
update public.insumos set costo_paquete = round(costo * por_paquete, 2) where costo_paquete = 0 and costo > 0;

create or replace function public.insumos_costo() returns trigger
language plpgsql set search_path = public as $$
begin
  new.costo := round(new.costo_paquete / new.por_paquete, 4);
  return new;
end $$;
drop trigger if exists insumos_costo on public.insumos;
create trigger insumos_costo before insert or update on public.insumos
  for each row execute function public.insumos_costo();

create table if not exists public.recetas (
  id bigint generated always as identity primary key,
  ramo_id text not null check (char_length(ramo_id) <= 48),
  grupo text not null check (char_length(btrim(grupo)) between 2 and 30),
  insumo text references public.insumos (codigo) on update cascade on delete set null,  -- fijo (opcional)
  cantidad numeric(10, 2) not null check (cantidad > 0 and cantidad < 10000)
);
create unique index if not exists recetas_unica on public.recetas (ramo_id, grupo, coalesce(insumo, ''));

create table if not exists public.movimientos (
  id bigint generated always as identity primary key,
  fecha timestamptz not null default now(),
  insumo text not null references public.insumos (codigo) on update cascade on delete cascade,
  cantidad numeric(10, 2) not null check (cantidad <> 0),                       -- + entra, − sale
  motivo text not null check (motivo in ('inicial', 'compra', 'venta', 'devolucion', 'merma', 'ajuste')),
  pedido_id bigint,                                                             -- venta o devolución de un pedido
  gasto_id bigint,
  costo_unit numeric(12, 4),
  nota text not null default '' check (char_length(nota) <= 200)
);
create index if not exists movimientos_insumo on public.movimientos (insumo, fecha desc);
create index if not exists movimientos_pedido on public.movimientos (pedido_id) where pedido_id is not null;

alter table public.movimientos alter column costo_unit type numeric(12, 4);

create or replace view public.inventario with (security_invoker = true) as
  select i.*, coalesce(sum(m.cantidad), 0)::numeric(12, 2) as stock,
         (coalesce(sum(m.cantidad), 0) * i.costo)::numeric(12, 2) as valor,
         max(m.fecha) as ultimo_movimiento
  from public.insumos i left join public.movimientos m on m.insumo = i.codigo
  group by i.codigo;

-- ============================================================ dinero
create table if not exists public.cuentas (
  codigo text primary key check (codigo in ('pago_movil', 'zelle', 'binance', 'efectivo_usd', 'efectivo_bs', 'otro')),
  nombre text not null,
  moneda text not null check (moneda in ('USD', 'Bs')),
  saldo_inicial numeric(14, 2) not null default 0,       -- en la moneda de la cuenta
  orden int not null default 0
);
insert into public.cuentas (codigo, nombre, moneda, orden) values
  ('pago_movil', 'Pago Móvil (Banco de Venezuela)', 'Bs', 1),
  ('zelle', 'Zelle', 'USD', 2),
  ('binance', 'Binance (USDT)', 'USD', 3),
  ('efectivo_usd', 'Efectivo en divisas', 'USD', 4),
  ('efectivo_bs', 'Efectivo en bolívares', 'Bs', 5),
  ('otro', 'Otro', 'USD', 6)
on conflict (codigo) do nothing;
-- Capital: el dinero que los socios meten a la empresa (tabla aportes). Los gastos pagados «con capital» salen
-- de aquí y no tocan el dinero de las ventas.
alter table public.cuentas drop constraint if exists cuentas_codigo_check;
alter table public.cuentas add constraint cuentas_codigo_check
  check (codigo in ('pago_movil', 'zelle', 'binance', 'efectivo_usd', 'efectivo_bs', 'otro', 'capital'));
insert into public.cuentas (codigo, nombre, moneda, orden) values ('capital', 'Capital (aportes de los socios)', 'USD', 7)
on conflict (codigo) do nothing;

create table if not exists public.gastos (
  id bigint generated always as identity primary key,
  fecha date not null default public.hoy_vzla(),
  categoria text not null check (categoria in ('Flores e insumos', 'Empaque y papelería', 'Delivery', 'Transporte',
    'Sueldos', 'Alquiler y servicios', 'Publicidad', 'Comisiones', 'Equipos', 'Otros')),
  descripcion text not null check (char_length(btrim(descripcion)) between 2 and 160),
  monto numeric(10, 2) not null check (monto >= 0 and monto < 1000000),             -- en $
  cuenta text not null default 'efectivo_usd' references public.cuentas (codigo),
  monto_bs numeric(14, 2) check (monto_bs is null or monto_bs >= 0),               -- si se pagó en bolívares
  tasa numeric(14, 4) check (tasa is null or tasa > 0),
  proveedor text not null default '' check (char_length(proveedor) <= 80),
  pedido_id bigint references public.pedidos (id) on delete set null,
  creado timestamptz not null default now()
);
create index if not exists gastos_fecha on public.gastos (fecha desc);

-- ============================================================ capital
-- Cada inyección de dinero de un socio a la empresa. Entra a la cuenta «capital»; no es venta ni ganancia.
create table if not exists public.aportes (
  id bigint generated always as identity primary key,
  fecha date not null default public.hoy_vzla(),
  socio text not null default 'Chrystian' check (char_length(btrim(socio)) between 2 and 60),
  monto numeric(10, 2) not null check (monto > 0 and monto < 1000000),     -- en $
  nota text not null default '' check (char_length(nota) <= 200),
  creado timestamptz not null default now()
);
create index if not exists aportes_fecha on public.aportes (fecha desc);

-- ============================================================ inventario automático
-- Saca del inventario lo que lleva el pedido (según la receta de su ramo, por la cantidad).
-- Para cada grupo (Rosa, Girasol…) usa el insumo del color pedido; si no hay, el principal del grupo.
create or replace function public.pedido_descontar(p public.pedidos) returns void
language plpgsql security definer set search_path = public as $$
declare r record; cod text; costo_u numeric;
begin
  if p.ramo_id is null then return; end if;
  for r in select * from public.recetas where ramo_id = p.ramo_id loop
    cod := r.insumo;
    if cod is null then
      select i.codigo into cod from public.insumos i
      where i.activo and public.texto_normal(i.grupo) = public.texto_normal(r.grupo)
      order by (p.color <> '' and i.color <> '' and
                public.texto_normal(p.color) like '%' || left(public.texto_normal(i.color), 4) || '%') desc,
               i.principal desc, i.codigo
      limit 1;
    end if;
    continue when cod is null;
    select costo into costo_u from public.insumos where codigo = cod;
    insert into public.movimientos (insumo, cantidad, motivo, pedido_id, costo_unit, nota)
    values (cod, -(r.cantidad * p.cantidad), 'venta', p.id, costo_u, 'Pedido #' || p.codigo);
  end loop;
end $$;

-- Devuelve al inventario lo que un pedido había sacado (lo neto: ventas menos devoluciones anteriores).
create or replace function public.pedido_devolver(p_id bigint, p_codigo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.movimientos (insumo, cantidad, motivo, pedido_id, costo_unit, nota)
  select insumo, -sum(cantidad), 'devolucion', p_id, max(costo_unit), 'Pedido #' || p_codigo
  from public.movimientos where pedido_id = p_id and motivo in ('venta', 'devolucion')
  group by insumo having sum(cantidad) <> 0;
end $$;

create or replace function public.pedidos_antes() returns trigger
language plpgsql security definer set search_path = public as $$
declare consume boolean := new.estado in ('pagado', 'preparando', 'en_camino', 'entregado');
        cambio boolean := false;
begin
  new.actualizado := now();
  new.cliente_nombre := btrim(new.cliente_nombre);
  if new.estado in ('pagado', 'preparando', 'en_camino', 'entregado') and new.pagado_el is null then new.pagado_el := now(); end if;
  if new.estado = 'entregado' and new.entregado_el is null then new.entregado_el := now(); end if;
  if new.ramo_id is not null and new.ramo_nombre = '' then
    select nombre into new.ramo_nombre from public.ramos_web where id = new.ramo_id;
    new.ramo_nombre := coalesce(new.ramo_nombre, '');
  end if;
  if tg_op = 'UPDATE' then
    cambio := new.ramo_id is distinct from old.ramo_id or new.cantidad <> old.cantidad or new.color <> old.color;
    if old.descontado and (not consume or cambio) then
      perform public.pedido_devolver(old.id, old.codigo);
      new.descontado := false;
    end if;
  else
    new.descontado := false;
  end if;
  if consume and not new.descontado then
    perform public.pedido_descontar(new);
    new.descontado := true;
  end if;
  return new;
end $$;
drop trigger if exists pedidos_antes on public.pedidos;
create trigger pedidos_antes before insert or update on public.pedidos
  for each row execute function public.pedidos_antes();

-- borrar un pedido devuelve su inventario
create or replace function public.pedidos_borrado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.movimientos where pedido_id = old.id and motivo in ('venta', 'devolucion');
  return old;
end $$;
drop trigger if exists pedidos_borrado on public.pedidos;
create trigger pedidos_borrado after delete on public.pedidos
  for each row execute function public.pedidos_borrado();

-- ============================================================ jardín que crece con las ventas
create table if not exists public.flores (
  numero int primary key check (numero > 0),
  iniciada timestamptz not null default now(),
  completada timestamptz,
  meta int not null check (meta between 10 and 100000),
  semillas int not null default 0
);
create table if not exists public.semillas (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  flor int not null references public.flores (numero) on delete cascade,
  texto text not null check (char_length(btrim(texto)) between 1 and 30),
  origen text not null check (origen in ('pedido', 'mensaje', 'equipo', 'web'))
);
create index if not exists semillas_flor on public.semillas (flor, id);

create or replace function public.ajuste_int(c text, porDefecto int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(regexp_replace(valor, '\D', '', 'g'), '')::int from public.negocio_ajustes where clave = c), porDefecto)
$$;

-- si el equipo borra una semilla, la flor la descuenta
create or replace function public.semillas_borrada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.flores set semillas = greatest(semillas - 1, 0) where numero = old.flor;
  return old;
end $$;
drop trigger if exists semillas_borrada on public.semillas;
create trigger semillas_borrada after delete on public.semillas
  for each row execute function public.semillas_borrada();

-- Siembra una palabra en la flor que está creciendo. Al llegar a la meta, la flor se completa y empieza otra.
create or replace function public.jardin_plantar(t text, o text) returns void
language plpgsql security definer set search_path = public as $$
declare f int; n int; m int;
begin
  t := left(btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')), 30);
  if t = '' then return; end if;
  perform pg_advisory_xact_lock(4207011);
  select numero, meta into f, m from public.flores where completada is null order by numero desc limit 1;
  if f is null then
    select coalesce(max(numero), 0) + 1 into f from public.flores;
    m := public.ajuste_int('jardin_meta', 500);
    insert into public.flores (numero, meta) values (f, m);
  end if;
  insert into public.semillas (flor, texto, origen) values (f, t, o);
  update public.flores set semillas = semillas + 1 where numero = f returning semillas into n;
  if n >= m then
    update public.flores set completada = now() where numero = f;
    insert into public.flores (numero, meta) values (f + 1, public.ajuste_int('jardin_meta', 500));
  end if;
end $$;

-- El equipo siembra a mano desde el panel.
create or replace function public.jardin_sembrar(texto text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador.'; end if;
  perform public.jardin_plantar(texto, 'equipo');
end $$;

-- Cambia la meta: también la de la flor que está creciendo (si ya la pasó, se completa).
create or replace function public.jardin_cambiar_meta(nueva int, por_ramo int) returns void
language plpgsql security definer set search_path = public as $$
declare f int; n int;
begin
  if not public.es_admin() then raise exception 'Solo el administrador.'; end if;
  if nueva < 10 or nueva > 100000 or por_ramo < 1 or por_ramo > 1000 then raise exception 'Valores fuera de rango.'; end if;
  insert into public.negocio_ajustes values ('jardin_meta', nueva::text), ('flores_por_ramo', por_ramo::text)
  on conflict (clave) do update set valor = excluded.valor;
  perform pg_advisory_xact_lock(4207011);
  select numero, semillas into f, n from public.flores where completada is null order by numero desc limit 1;
  if f is not null then
    update public.flores set meta = nueva where numero = f;
    if n >= nueva then
      update public.flores set completada = now() where numero = f;
      insert into public.flores (numero, meta) values (f + 1, nueva);
    end if;
  end if;
end $$;

-- Lo que ve la portada: la flor actual, sus palabras y las flores que ya crecieron (sin datos de clientes).
create or replace function public.jardin_estado() returns jsonb
language sql stable security definer set search_path = public as $$
  with actual as (select * from public.flores where completada is null order by numero desc limit 1)
  select jsonb_build_object(
    'flor', coalesce((select numero from actual), (select coalesce(max(numero), 0) + 1 from public.flores)),
    'meta', coalesce((select meta from actual), public.ajuste_int('jardin_meta', 500)),
    'semillas', coalesce((select semillas from actual), 0),
    'por_ramo', public.ajuste_int('flores_por_ramo', 12),
    'ultima', coalesce((select max(id) from public.semillas), 0),
    'crecidas', coalesce((select jsonb_agg(jsonb_build_object('n', numero, 'desde', iniciada, 'hasta', completada, 'semillas', semillas) order by numero)
                          from public.flores where completada is not null), '[]'::jsonb)
  )
$$;

-- Semillas que siembra solo el sistema
create or replace function public.pedidos_semilla() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('ikorart.sin_semillas', true), '') = 'on' then return new; end if;
  if new.estado <> 'cancelado' then
    perform public.jardin_plantar(coalesce(nullif(new.ramo_nombre, ''), 'flores'), 'pedido');
  end if;
  return new;
end $$;
drop trigger if exists pedidos_semilla on public.pedidos;
create trigger pedidos_semilla after insert on public.pedidos
  for each row execute function public.pedidos_semilla();

-- ============================================================ conexión con el bot (si está instalado)
-- Pedido a partir de una comanda del bot (recibe la fila de bot_comandas en JSON).
create or replace function public.pedido_desde_comanda(c jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d jsonb := coalesce(c -> 'datos', '{}'::jsonb); num text;
begin
  num := case when c ->> 'cliente' like '%@s.whatsapp.net' then '+' || split_part(c ->> 'cliente', '@', 1) else '' end;
  insert into public.pedidos (codigo, creado, origen, cliente_nombre, cliente_telefono, cliente_usuario, recibe,
    ramo_id, ramo_nombre, color, precio, entrega, zona, direccion, delivery_cobrado, para_fecha, para_texto, tarjeta, metodo,
    monto_bs, estado, nota)
  values (
    c ->> 'codigo', coalesce((c ->> 'creado')::timestamptz, now()),
    case when (d ->> 'web') = 'true' then 'web' else c ->> 'canal' end,
    left(coalesce(nullif(d ->> 'nombre', ''), c ->> 'usuario', ''), 80), num, left(coalesce(c ->> 'usuario', ''), 120),
    left(coalesce(d ->> 'recibe', ''), 150),
    d #>> '{ramo,id}', left(coalesce(d #>> '{ramo,nombre}', ''), 80), left(coalesce(d ->> 'color', ''), 80),
    coalesce((d #>> '{ramo,precio}')::numeric, 0),
    case when d ->> 'entrega' = 'delivery' then 'delivery' else 'pickup' end,
    left(coalesce(d ->> 'zona', ''), 80), left(coalesce(d ->> 'direccion', ''), 250),
    coalesce(nullif(d ->> 'delivery', '')::numeric, 0),
    case when coalesce(d ->> 'fecha_iso', '') ~ '^\d{4}-\d{2}-\d{2}$' then (d ->> 'fecha_iso')::date end,
    left(coalesce(d ->> 'fecha', ''), 120), left(coalesce(d ->> 'tarjeta', ''), 300),
    case d ->> 'pago' when 'bolivares' then 'pago_movil' when 'zelle' then 'zelle' when 'binance' then 'binance' else '' end,
    nullif(c ->> 'total_bs', '')::numeric,
    case c ->> 'estado' when 'pago_enviado' then 'por_verificar' when 'confirmada' then 'pagado'
      when 'entregada' then 'entregado' when 'cancelada' then 'cancelado' else 'pendiente' end,
    left(concat_ws(' · ', case when (d ->> 'cotizar') = 'true' then 'Delivery por cotizar' end,
                          case when (d ->> 'urgente') = 'true' then 'Lo pidió para hoy' end), 1000)
  ) on conflict (codigo) do nothing;
end $$;

do $bot$
begin
  if to_regclass('public.bot_comandas') is null then
    raise notice 'Sin tablas del bot: los pedidos se cargan solo desde el panel.';
    return;
  end if;

  create or replace function public.bot_comanda_cambio() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    if tg_op = 'INSERT' then
      perform public.pedido_desde_comanda(to_jsonb(new));
    elsif new.estado = 'pago_enviado' and old.estado is distinct from 'pago_enviado' then
      update public.pedidos set estado = 'por_verificar' where codigo = new.codigo and estado = 'pendiente';
    end if;
    return new;
  end $f$;
  drop trigger if exists bot_comanda_a_pedido on public.bot_comandas;
  create trigger bot_comanda_a_pedido after insert or update of estado on public.bot_comandas
    for each row execute function public.bot_comanda_cambio();

  -- lo que el equipo cambia en el pedido se refleja en la comanda (el bot lo dice en «estado de mi pedido»)
  create or replace function public.pedido_a_comanda() returns trigger
  language plpgsql security definer set search_path = public as $f$
  declare e text := case new.estado when 'por_verificar' then 'pago_enviado' when 'pendiente' then 'nueva'
    when 'entregado' then 'entregada' when 'cancelado' then 'cancelada' else 'confirmada' end;
  begin
    update public.bot_comandas set estado = e where codigo = new.codigo and estado is distinct from e;
    return new;
  end $f$;
  drop trigger if exists pedido_a_comanda on public.pedidos;
  create trigger pedido_a_comanda after update of estado on public.pedidos
    for each row execute function public.pedido_a_comanda();

  -- cada cliente nuevo que escribe siembra una palabra
  if to_regclass('public.bot_conversaciones') is not null then
    create or replace function public.conversacion_semilla() returns trigger
    language plpgsql security definer set search_path = public as $f$
    declare palabras text[] := array['gracias', 'cariño', 'amor', 'ilusión', 'detalle', 'abrazo', 'sonrisa', 'familia',
      'amistad', 'ternura', 'alegría', 'recuerdo', 'flores', 'te quiero', 'para ti', 'sorpresa', 'mamá', 'hogar',
      'dulzura', 'corazón', 'juntos', 'siempre', 'felicidad', 'esperanza', 'luz', 'calma', 'primavera', 'gratitud'];
    begin
      perform public.jardin_plantar(palabras[1 + floor(random() * array_length(palabras, 1))::int], 'mensaje');
      return new;
    end $f$;
    drop trigger if exists conversacion_semilla on public.bot_conversaciones;
    create trigger conversacion_semilla after insert on public.bot_conversaciones
      for each row execute function public.conversacion_semilla();
  end if;

  -- comandas que ya existían: pasan a pedidos (sin sembrar: el jardín empieza en cero)
  perform set_config('ikorart.sin_semillas', 'on', true);
  perform public.pedido_desde_comanda(to_jsonb(b)) from public.bot_comandas b;
  perform set_config('ikorart.sin_semillas', '', true);
end
$bot$;

-- ============================================================ inventario inicial (códigos y recetas)
-- Se agregan solo si no existen: se editan después desde el panel (Negocio → Inventario).
insert into public.insumos (codigo, nombre, grupo, color, principal) values
  ('ROS-ROJ', 'Rosa roja', 'Rosa', 'roja', true),
  ('ROS-ROS', 'Rosa rosada', 'Rosa', 'rosada', false),
  ('ROS-FUC', 'Rosa fucsia', 'Rosa', 'fucsia', false),
  ('ROS-BLA', 'Rosa blanca', 'Rosa', 'blanca', false),
  ('ROS-AMA', 'Rosa amarilla', 'Rosa', 'amarilla', false),
  ('GIR-AMA', 'Girasol', 'Girasol', 'amarillo', true),
  ('GER-AMA', 'Gerbera amarilla', 'Gerbera', 'amarilla', true),
  ('GER-NAR', 'Gerbera naranja', 'Gerbera', 'naranja', false),
  ('GER-FUC', 'Gerbera fucsia', 'Gerbera', 'fucsia', false),
  ('GER-ROJ', 'Gerbera roja', 'Gerbera', 'roja', false),
  ('GER-ROS', 'Gerbera rosada', 'Gerbera', 'rosada', false),
  ('LIR-ROS', 'Lirio rosado', 'Lirio', 'rosado', true),
  ('LIR-BLA', 'Lirio blanco', 'Lirio', 'blanco', false)
on conflict (codigo) do nothing;

-- materiales con su paquete y precio (se editan después en Panel → Costos)
insert into public.insumos (codigo, nombre, grupo, color, unidad, por_paquete, costo_paquete, principal, tipo) values
  ('PAP-COR', 'Papel coreano', 'Papel', '', 'pliego', 20, 3.5, true, 'articulo'),
  ('RUS-VER', 'Rusco', 'Follaje', 'verde', 'vara', 16, 7, true, 'flor'),
  ('CINTA', 'Cinta de raso', 'Cinta', '', 'unidad', 20, 4, true, 'articulo'),
  ('LAZO', 'Lazo', 'Lazo', '', 'unidad', 1, 0.4, true, 'articulo'),
  ('CAJA', 'Caja', 'Caja', '', 'unidad', 1, 4, true, 'articulo'),
  ('DIJE', 'Dije', 'Dije', '', 'unidad', 40, 8, true, 'articulo')
on conflict (codigo) do nothing;
-- lo que no es flor pasa a «artículo» (una vez: si el equipo lo cambia en el panel, se respeta)
update public.insumos set tipo = 'articulo'
where tipo = 'flor' and codigo in ('PAP-COR', 'CINTA', 'LAZO', 'CAJA', 'DIJE')
  and not exists (select 1 from public.negocio_ajustes where clave = 'tipos_listos');
insert into public.negocio_ajustes (clave, valor) values ('tipos_listos', '1') on conflict (clave) do nothing;
-- la rosa llega en paquetes de 24 a 13 $ (solo si aún no se le puso paquete ni precio)
update public.insumos set por_paquete = 24, costo_paquete = 13
where grupo = 'Rosa' and por_paquete = 1 and costo_paquete = 0;
-- precios de la hoja de costos (solo si aún no tienen precio de paquete)
update public.insumos set por_paquete = 10, costo_paquete = 8
where grupo = 'Girasol' and por_paquete = 1 and costo_paquete = 0;
update public.insumos set por_paquete = 10, costo_paquete = 9
where grupo = 'Gerbera' and por_paquete = 1 and costo_paquete = 0;
update public.insumos set por_paquete = 5, costo_paquete = 16
where grupo = 'Lirio' and por_paquete = 1 and costo_paquete = 0;

-- Flores que aún no están en el inventario (hoja de costos): para comprarlas y cotizar ramos.
-- Entran con stock 0; si no se usan, se desactivan en Costos → Materiales. Se cargan una sola vez.
insert into public.insumos (codigo, nombre, grupo, unidad, por_paquete, costo_paquete) values
  ('ASTER', 'Aster', 'Aster', 'unidad', 10, 5),
  ('ANTU', 'Anturio', 'Anturio', 'unidad', 20, 4.5),
  ('AZUC', 'Azucena', 'Azucena', 'unidad', 2, 7),
  ('ASTR', 'Astromelia', 'Astromelia', 'unidad', 20, 5),
  ('AGAP', 'Agapanto', 'Agapanto', 'unidad', 10, 5),
  ('CLAVLI', 'Clavellinas', 'Clavellinas', 'unidad', 15, 9),
  ('CLAVEL', 'Clavel', 'Clavel', 'unidad', 20, 7),
  ('ESTB', 'Estrellas de Belén', 'Estrellas de Belén', 'unidad', 15, 4),
  ('GYPS', 'Gypsophila', 'Gypsophila', 'unidad', 4, 8),
  ('EUCA', 'Eucalipto', 'Eucalipto', 'unidad', 4, 6),
  ('MARG', 'Margarita natural', 'Margarita', 'unidad', 15, 7),
  ('PINO', 'Pinopio', 'Pinopio', 'unidad', 15, 8),
  ('POMP', 'Pompón', 'Pompón', 'unidad', 15, 8),
  ('ROS-BEB', 'Rosa bebé', 'Rosa bebé', 'unidad', 20, 8),
  ('SOLI', 'Soliester', 'Soliester', 'unidad', 20, 3),
  ('STAT', 'Statis', 'Statis', 'unidad', 10, 6.5),
  ('BOCA', 'Boca de dragón', 'Boca de dragón', 'unidad', 10, 0),
  ('GREB', 'Green ball', 'Green ball', 'unidad', 10, 7),
  ('HORT', 'Hortensia', 'Hortensia', 'unidad', 2, 4.5),
  ('CALA', 'Cala', 'Cala', 'unidad', 6, 6)
on conflict (codigo) do nothing;

insert into public.recetas (ramo_id, grupo, cantidad)
select v.ramo, v.grupo, v.n from (values
  ('terciopelo', 'Rosa', 1), ('dicha', 'Gerbera', 1), ('sol-de-oro', 'Girasol', 1), ('brindis', 'Rosa', 3),
  ('granate', 'Rosa', 6), ('trilogia-dorada', 'Girasol', 3), ('flor-de-lis', 'Lirio', 1), ('marquesa', 'Rosa', 12),
  ('aurea', 'Girasol', 5), ('jubilo', 'Gerbera', 5), ('vendimia', 'Rosa', 12), ('vendimia', 'Girasol', 3),
  ('duquesa', 'Rosa', 24), ('gran-jubilo', 'Gerbera', 10), ('lis-imperial', 'Lirio', 4), ('majestad', 'Rosa', 50)
) as v(ramo, grupo, n)
where not exists (select 1 from public.recetas r where r.ramo_id = v.ramo and r.grupo = v.grupo);

-- Granate: además de las 6 rosas, 3 pliegos de papel coreano y 8 varas de rusco
insert into public.recetas (ramo_id, grupo, insumo, cantidad)
select v.ramo, v.grupo, v.ins, v.n from (values
  ('granate', 'Papel', 'PAP-COR', 3), ('granate', 'Follaje', 'RUS-VER', 8)
) as v(ramo, grupo, ins, n)
where not exists (select 1 from public.recetas r where r.ramo_id = v.ramo and r.grupo = v.grupo);

-- Recetas completas de los 15 ramos según la hoja de costos (Ikorart.numbers → «Precio costo»): la flor
-- principal (del color del pedido), el follaje, el papel coreano, el lazo y la gypsophila. Se aplica UNA vez
-- (después se cambian en Panel → Costos → Ramos) y reemplaza las recetas viejas que solo tenían la flor.
-- Trilogía Dorada, Vendimia y Lis Imperial no están en la hoja: se armaron como sus parecidos (Trío rose,
-- 12 roses + 3 girasoles, Lirio mix). Gran Júbilo usa los acompañantes de «Gerbera com» con las 10 gerberas del catálogo.
do $recetas$
begin
  if not exists (select 1 from public.negocio_ajustes where clave = 'recetas_hoja')
     and exists (select 1 from public.insumos where codigo = 'LAZO')
     and exists (select 1 from public.insumos where codigo = 'GYPS') then
    delete from public.recetas where ramo_id in ('terciopelo', 'dicha', 'sol-de-oro', 'brindis', 'granate', 'trilogia-dorada', 'flor-de-lis', 'marquesa', 'aurea', 'jubilo', 'vendimia', 'duquesa', 'gran-jubilo', 'lis-imperial', 'majestad');
    insert into public.recetas (ramo_id, grupo, insumo, cantidad) values
      ('terciopelo', 'Rosa', null, 1),
      ('terciopelo', 'Follaje', 'RUS-VER', 2),
      ('terciopelo', 'Papel', 'PAP-COR', 1),
      ('terciopelo', 'Lazo', 'LAZO', 1),
      ('dicha', 'Gerbera', null, 1),
      ('dicha', 'Follaje', 'RUS-VER', 2),
      ('dicha', 'Papel', 'PAP-COR', 1),
      ('dicha', 'Lazo', 'LAZO', 1),
      ('sol-de-oro', 'Girasol', null, 1),
      ('sol-de-oro', 'Follaje', 'RUS-VER', 3),
      ('sol-de-oro', 'Papel', 'PAP-COR', 1),
      ('sol-de-oro', 'Lazo', 'LAZO', 1),
      ('brindis', 'Rosa', null, 3),
      ('brindis', 'Follaje', 'RUS-VER', 5),
      ('brindis', 'Papel', 'PAP-COR', 1.5),
      ('brindis', 'Lazo', 'LAZO', 1),
      ('granate', 'Rosa', null, 6),
      ('granate', 'Follaje', 'RUS-VER', 9),
      ('granate', 'Papel', 'PAP-COR', 2),
      ('granate', 'Lazo', 'LAZO', 1),
      ('trilogia-dorada', 'Girasol', null, 3),
      ('trilogia-dorada', 'Follaje', 'RUS-VER', 5),
      ('trilogia-dorada', 'Papel', 'PAP-COR', 1.5),
      ('trilogia-dorada', 'Lazo', 'LAZO', 1),
      ('flor-de-lis', 'Lirio', null, 1),
      ('flor-de-lis', 'Follaje', 'RUS-VER', 4),
      ('flor-de-lis', 'Papel', 'PAP-COR', 1),
      ('flor-de-lis', 'Lazo', 'LAZO', 1),
      ('marquesa', 'Rosa', null, 12),
      ('marquesa', 'Follaje', 'RUS-VER', 15),
      ('marquesa', 'Papel', 'PAP-COR', 5),
      ('marquesa', 'Lazo', 'LAZO', 1),
      ('aurea', 'Girasol', null, 5),
      ('aurea', 'Follaje', 'RUS-VER', 12),
      ('aurea', 'Papel', 'PAP-COR', 5),
      ('aurea', 'Lazo', 'LAZO', 1),
      ('jubilo', 'Gerbera', null, 5),
      ('jubilo', 'Gypsophila', 'GYPS', 3),
      ('jubilo', 'Papel', 'PAP-COR', 5),
      ('jubilo', 'Lazo', 'LAZO', 1),
      ('vendimia', 'Rosa', null, 12),
      ('vendimia', 'Girasol', null, 3),
      ('vendimia', 'Follaje', 'RUS-VER', 15),
      ('vendimia', 'Papel', 'PAP-COR', 5),
      ('vendimia', 'Lazo', 'LAZO', 1),
      ('duquesa', 'Rosa', null, 24),
      ('duquesa', 'Follaje', 'RUS-VER', 15),
      ('duquesa', 'Papel', 'PAP-COR', 5),
      ('duquesa', 'Lazo', 'LAZO', 1),
      ('gran-jubilo', 'Gerbera', null, 10),
      ('gran-jubilo', 'Gypsophila', 'GYPS', 6),
      ('gran-jubilo', 'Papel', 'PAP-COR', 8),
      ('gran-jubilo', 'Lazo', 'LAZO', 2),
      ('lis-imperial', 'Lirio', null, 4),
      ('lis-imperial', 'Follaje', 'RUS-VER', 12),
      ('lis-imperial', 'Papel', 'PAP-COR', 4),
      ('lis-imperial', 'Lazo', 'LAZO', 1),
      ('majestad', 'Rosa', null, 50),
      ('majestad', 'Follaje', 'RUS-VER', 30),
      ('majestad', 'Papel', 'PAP-COR', 7),
      ('majestad', 'Lazo', 'LAZO', 1);
    insert into public.negocio_ajustes (clave, valor) values ('recetas_hoja', '1');
  end if;
end $recetas$;

-- ============================================================ seguridad
-- Todo es privado: solo el administrador (panel) y el servidor (copia en Drive). La portada solo lee
-- jardin_estado() y las palabras de la flor actual.
do $seg$
declare t text;
begin
  foreach t in array array['negocio_ajustes', 'pedidos', 'insumos', 'recetas', 'movimientos', 'cuentas', 'gastos', 'aportes', 'flores', 'semillas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "admin" on public.%I', t);
    execute format('create policy "admin" on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', t);
  end loop;
end
$seg$;
grant select on public.inventario to authenticated, service_role;
-- el bot (en el grupo del equipo) lee las métricas de la web
do $v$ begin if to_regclass('public.visitas') is not null then grant select on public.visitas to service_role; end if; end $v$;
revoke all on public.inventario from anon;

-- la portada: las palabras de la flor que está creciendo (solo el texto)
grant select (id, flor, texto) on public.semillas to anon;
drop policy if exists "ver semillas" on public.semillas;
-- la portada muestra las palabras de todas las flores (nombres de ramos y palabras sueltas: sin datos de clientes)
create policy "ver semillas" on public.semillas for select to anon using (true);
grant select (numero, completada) on public.flores to anon;
drop policy if exists "ver flores" on public.flores;
create policy "ver flores" on public.flores for select to anon using (true);

revoke all on function public.jardin_plantar(text, text), public.pedido_descontar(public.pedidos),
  public.pedido_devolver(bigint, text), public.pedido_desde_comanda(jsonb), public.ajuste_int(text, int)
  from public, anon, authenticated;

-- El jardín de palabras viejo (tabla dedicatorias) ya no se usa en la web: nadie de fuera puede escribir en él.
-- Antes cualquiera podía llenarlo hasta 1000 palabras y vaciarlo.
do $$ begin
  if to_regclass('public.dedicatorias') is not null then
    drop policy if exists "sembrar dedicatorias" on public.dedicatorias;
    drop policy if exists "leer dedicatorias" on public.dedicatorias;
    revoke insert, select on public.dedicatorias from anon;
  end if;
end $$;
grant execute on function public.jardin_estado() to anon, authenticated;
grant execute on function public.jardin_sembrar(text), public.jardin_cambiar_meta(int, int) to authenticated;
grant execute on function public.codigo_pedido(), public.hoy_vzla(), public.texto_normal(text) to authenticated;

notify pgrst, 'reload schema';
