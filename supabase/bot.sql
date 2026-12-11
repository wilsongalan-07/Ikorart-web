-- Ikorart · asistente nocturno (WhatsApp e Instagram)
-- Ajustes del bot (un único registro) y conversaciones. Solo el administrador las ve desde el panel;
-- el bot escribe con la clave de servicio, que nunca sale del servidor.
-- Se puede ejecutar varias veces sin perder nada.

create table if not exists public.bot_ajustes (
  id smallint primary key default 1 check (id = 1),
  activo boolean not null default true,
  desde smallint not null default 22 check (desde between 0 and 23),   -- hora de Venezuela
  hasta smallint not null default 6 check (hasta between 0 and 23),
  conocimiento text not null default '',                               -- lo que el bot sabe además de la web
  visto timestamptz,                                                   -- último latido del bot
  estado text,                                                         -- último aviso del bot (errores)
  actualizado timestamptz not null default now()
);
-- cada red se puede apagar por separado; «conexiones» lo escribe el bot (cómo está cada conector)
alter table public.bot_ajustes add column if not exists whatsapp boolean not null default true;
alter table public.bot_ajustes add column if not exists instagram boolean not null default true;
alter table public.bot_ajustes add column if not exists conexiones jsonb not null default '{}'::jsonb;
insert into public.bot_ajustes (id) values (1) on conflict (id) do nothing;

create table if not exists public.bot_mensajes (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  cliente text not null,                                     -- id del cliente en esa red (Instagram: id; WhatsApp: número)
  usuario text,                                              -- @usuario de Instagram o nombre de WhatsApp
  de text not null check (de in ('cliente', 'bot', 'humano')),
  texto text not null check (length(texto) <= 4000),
  mid text unique                                            -- red:id del mensaje (sin duplicados)
);
alter table public.bot_mensajes add column if not exists canal text not null default 'instagram';
alter table public.bot_mensajes drop constraint if exists bot_mensajes_canal_check;
alter table public.bot_mensajes add constraint bot_mensajes_canal_check check (canal in ('instagram', 'whatsapp'));
drop index if exists public.bot_mensajes_cliente;
create index if not exists bot_mensajes_conv on public.bot_mensajes (canal, cliente, creado desc);
create index if not exists bot_mensajes_creado on public.bot_mensajes (creado desc);

create or replace function public.bot_ajustes_fecha() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- el latido del bot no cuenta como cambio de ajustes
  if new.activo is distinct from old.activo or new.desde is distinct from old.desde
     or new.hasta is distinct from old.hasta or new.conocimiento is distinct from old.conocimiento
     or new.whatsapp is distinct from old.whatsapp or new.instagram is distinct from old.instagram then
    new.actualizado := now();
  end if;
  return new;
end $$;
drop trigger if exists bot_ajustes_fecha on public.bot_ajustes;
create trigger bot_ajustes_fecha before update on public.bot_ajustes
  for each row execute function public.bot_ajustes_fecha();

alter table public.bot_ajustes enable row level security;
alter table public.bot_mensajes enable row level security;

revoke all on public.bot_ajustes from anon, authenticated;
revoke all on public.bot_mensajes from anon, authenticated;
grant select on public.bot_ajustes to authenticated;
grant update (activo, desde, hasta, conocimiento, whatsapp, instagram) on public.bot_ajustes to authenticated;
grant select, delete on public.bot_mensajes to authenticated;
grant all on public.bot_ajustes, public.bot_mensajes to service_role;

drop policy if exists "admin ve ajustes bot" on public.bot_ajustes;
create policy "admin ve ajustes bot" on public.bot_ajustes for select to authenticated using (public.es_admin());
drop policy if exists "admin cambia ajustes bot" on public.bot_ajustes;
create policy "admin cambia ajustes bot" on public.bot_ajustes for update to authenticated
  using (public.es_admin()) with check (public.es_admin());
drop policy if exists "admin ve mensajes bot" on public.bot_mensajes;
create policy "admin ve mensajes bot" on public.bot_mensajes for select to authenticated using (public.es_admin());
drop policy if exists "admin borra mensajes bot" on public.bot_mensajes;
create policy "admin borra mensajes bot" on public.bot_mensajes for delete to authenticated using (public.es_admin());

notify pgrst, 'reload schema';
