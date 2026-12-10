-- Jardín compartido de Ikorart: las dedicatorias que todos siembran en la flor.
-- Pega este archivo completo en Supabase → SQL Editor → New query → Run.

create table if not exists public.dedicatorias (
  id     bigint generated always as identity primary key,
  texto  text not null check (char_length(btrim(texto)) between 1 and 40),
  creada timestamptz not null default now()
);

-- Seguridad: cualquiera puede leer y sembrar; nadie puede editar ni borrar desde la página.
alter table public.dedicatorias enable row level security;

drop policy if exists "leer dedicatorias" on public.dedicatorias;
create policy "leer dedicatorias" on public.dedicatorias
  for select to anon using (true);

drop policy if exists "sembrar dedicatorias" on public.dedicatorias;
create policy "sembrar dedicatorias" on public.dedicatorias
  for insert to anon with check (char_length(btrim(texto)) between 1 and 40);

-- Reinicio automático: al llegar a 1000 palabras el jardín se vacía y empieza una flor nueva.
create or replace function public.reiniciar_jardin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.dedicatorias) >= 1000 then
    delete from public.dedicatorias where true;
  end if;
  return new;
end $$;

drop trigger if exists jardin_limite on public.dedicatorias;
create trigger jardin_limite before insert on public.dedicatorias
  for each row execute function public.reiniciar_jardin();
