-- Ikorart: jardín de palabras administrable desde el panel privado.
-- Ejecútalo una vez en Supabase → SQL Editor → New query → Run (después de jardin.sql y metricas.sql).
-- No borra el jardín: solo quita las palabras ofensivas que ya estuvieran sembradas.
--  - Máximo 30 caracteres por palabra o frase.
--  - La base de datos rechaza groserías, insultos y contenido sexual aunque alguien salte la página.
--  - El administrador puede ver, borrar una palabra o reiniciar todo el jardín desde el panel.

-- Normaliza como la página: minúsculas, sin tildes, números por letras y sin letras alargadas.
create or replace function public.jardin_normal(t text) returns text
language sql immutable as $$
select regexp_replace(regexp_replace(
translate(lower(t), 'áéíóúàèìòùäëïöüâêîôû0134578@$!|€', 'aeiouaeiouaeiouaeiouoieastbasiie'),
'v([aeiou]?t)', 'u\1', 'g'), '(.)\1{2,}', '\1', 'g');
$$;

create or replace function public.jardin_ofensivo(t text) returns boolean
language plpgsql immutable as $$
declare
n text := public.jardin_normal(t);
junto text := regexp_replace(public.jardin_normal(t), '[^a-zñ]', '', 'g');
exactas text[] := array['puta', 'puto', 'putas', 'putos', 'culo', 'culos', 'cono', 'verga', 'vergas', 'pinga', 'pingas', 'marico', 'maricos', 'marica', 'maricas', 'maricon', 'maricones', 'perra', 'perras', 'zorra', 'zorras', 'mierda', 'mierdas', 'carajo', 'joder', 'jodete', 'jodido', 'jodida', 'pendejo', 'pendeja', 'pendejos', 'pendejas', 'idiota', 'idiotas', 'imbecil', 'imbeciles', 'estupido', 'estupida', 'estupidos', 'estupidas', 'tarado', 'tarada', 'retrasado', 'retrasada', 'mongolico', 'mongolica', 'subnormal', 'gonorrea', 'malparido', 'malparida', 'cabron', 'cabrona', 'cabrones', 'huevon', 'huevona', 'guevon', 'guevona', 'webon', 'webona', 'gueva', 'mamon', 'mamona', 'chupamela', 'chupala', 'mamala', 'pajuo', 'pajua', 'pajero', 'pajera', 'coger', 'cogida', 'follar', 'tetas', 'teta', 'polla', 'pollas', 'concha', 'chocho', 'cuca', 'cucas', 'totona', 'nalgas', 'sexo', 'porno', 'puteria', 'prostituta', 'zorron', 'golfa', 'ramera', 'furcia', 'naco', 'naca', 'negro de mierda', 'sudaca', 'veneco', 'venecos', 'nazi', 'nazis', 'hitler', 'violar', 'violador', 'violacion', 'matate', 'muerete', 'suicidate', 'fuck', 'fucking', 'fucker', 'shit', 'bitch', 'bitches', 'dick', 'cock', 'pussy', 'cunt', 'whore', 'slut', 'nigger', 'nigga', 'fag', 'faggot', 'retard', 'asshole', 'bastard', 'motherfucker', 'sex', 'porn', 'basura', 'escoria', 'gordo asqueroso', 'rata', 'ratas', 'lacra', 'lacras', 'malandro', 'malandra', 'choro', 'chora', 'bruto', 'bruta'];
contenidas text[] := array['hijueputa', 'hijoeputa', 'hijodeputa', 'hijadeputa', 'hdp', 'mamaguevo', 'mamahuevo', 'mamaguebo', 'mamagueva', 'mamawebo', 'malparid', 'gonorre', 'mierd', 'pinga', 'puteri', 'putit', 'putot', 'chupamel', 'mamamel', 'pajuz', 'motherfuck', 'fuck', 'nigg', 'faggot', 'pussy', 'whore', 'porno', 'nazi', 'hitler', 'violad', 'suicid', 'matate', 'muerete', 'conodetumadre'];
p text;
begin
if regexp_split_to_array(n, '[^a-zñ]+') && exactas then return true; end if;
foreach p in array contenidas loop
if position(p in junto) > 0 then return true; end if;
end loop;
return false;
end $$;

create or replace function public.jardin_revisar() returns trigger
language plpgsql as $$
begin
new.texto := btrim(regexp_replace(new.texto, '\s+', ' ', 'g'));
if char_length(new.texto) > 30 then
raise exception 'Máximo 30 caracteres.';
end if;
if public.jardin_ofensivo(new.texto) then
raise exception 'Esa palabra no florece aquí.';
end if;
return new;
end $$;

drop trigger if exists jardin_revisar on public.dedicatorias;
create trigger jardin_revisar before insert on public.dedicatorias
for each row execute function public.jardin_revisar();

-- El administrador puede borrar palabras (una o todas). El público sigue sin poder borrar.
drop policy if exists "admin borra dedicatorias" on public.dedicatorias;
create policy "admin borra dedicatorias" on public.dedicatorias
for delete to authenticated using (public.es_admin());

drop policy if exists "admin lee dedicatorias" on public.dedicatorias;
create policy "admin lee dedicatorias" on public.dedicatorias
for select to authenticated using (true);

grant select, delete on public.dedicatorias to authenticated;

-- Limpia de una vez las palabras ofensivas que ya estuvieran sembradas.
delete from public.dedicatorias where public.jardin_ofensivo(texto);
