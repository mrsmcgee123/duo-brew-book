-- Migration 002 (Dec 20, 2026): household names move from the app's code into the database.
-- load_all now also returns the "household" setting (names + machine profiles).
-- CREATE OR REPLACE keeps the function's existing permissions.

create or replace function public.load_all(p_pass text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform check_pass(p_pass);
  return jsonb_build_object(
    'brews',  coalesce((select jsonb_agg(data || jsonb_build_object('id', id)) from brews),  '[]'::jsonb),
    'pantry', coalesce((select jsonb_agg(data || jsonb_build_object('id', id)) from pantry), '[]'::jsonb),
    'household', (select value::jsonb from app_settings where key = 'household')
  );
end $$;

-- The names themselves are set separately (not saved in this file), e.g.:
-- insert into app_settings (key, value) values ('household', '{"people": [...], "profiles": {...}}')
-- on conflict (key) do update set value = excluded.value;
