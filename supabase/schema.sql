-- ============================================================
-- Duo Brew Book: database setup
-- Paste this whole file into Supabase -> SQL Editor -> Run.
-- It is safe to run more than once.
--
-- BEFORE YOU RUN IT: change the passcode on the line marked
-- "1717" below to something only the two of you know.
-- ============================================================

-- 1. Tables -------------------------------------------------------
-- Each brew is stored whole in the "data" column (JSON), so adding a new
-- field to the app later doesn't need a database change.
-- The extra columns (drink, who, rating...) are copied out of "data"
-- automatically so the Table Editor reads like a spreadsheet.

create table if not exists public.brews (
  id         text primary key,
  data       jsonb not null,
  drink      text        generated always as (data->>'drink') stored,
  who        text        generated always as (data->>'who') stored,
  rating     int         generated always as (nullif(data->>'rating','')::int) stored,
  status     text        generated always as (data->>'status') stored,
  made_at    timestamptz generated always as (to_timestamp(nullif(data->>'ts','')::double precision / 1000)) stored,
  updated_at timestamptz not null default now()
);

create table if not exists public.pantry (
  id         text primary key,
  data       jsonb not null,
  kind       text generated always as (data->>'kind') stored,
  name       text generated always as (data->>'name') stored,
  updated_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key   text primary key,
  value text not null
);

-- 2. Lock the tables ----------------------------------------------
-- Row Level Security on + no policies = nobody can read or write these
-- tables directly with the public key. The app only gets in through the
-- passcode-checking functions below.

alter table public.brews        enable row level security;
alter table public.pantry       enable row level security;
alter table public.app_settings enable row level security;
revoke all on public.brews, public.pantry, public.app_settings from anon, authenticated;

-- 3. The household passcode ---------------------------------------

insert into public.app_settings (key, value)
values ('passcode', 'CHANGE-ME')          -- <<< CHANGE ME
on conflict (key) do nothing;             -- re-running never resets an existing passcode

-- Who's in the household. Names live here, not in the app's public code.
-- profiles = which person each of the machine's saved profiles (P1-P3) belongs to.
insert into public.app_settings (key, value)
values ('household', '{"people": ["Person 1", "Person 2"], "profiles": {"P1": "Person 1", "P2": "Person 2", "P3": "Open"}}')
on conflict (key) do nothing;

-- 4. Functions the app calls --------------------------------------

create or replace function public.check_pass(p_pass text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_pass is null or p_pass is distinct from (select value from app_settings where key = 'passcode') then
    raise exception 'wrong passcode' using errcode = '28P01';
  end if;
end $$;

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

create or replace function public.save_item(p_pass text, p_table text, p_id text, p_item jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform check_pass(p_pass);
  if p_table = 'brew' then
    insert into brews (id, data) values (p_id, p_item - 'id')
    on conflict (id) do update set data = excluded.data, updated_at = now();
  elsif p_table = 'pantry' then
    insert into pantry (id, data) values (p_id, p_item - 'id')
    on conflict (id) do update set data = excluded.data, updated_at = now();
  else
    raise exception 'unknown table %', p_table;
  end if;
end $$;

create or replace function public.delete_item(p_pass text, p_table text, p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform check_pass(p_pass);
  if p_table = 'brew' then
    delete from brews where id = p_id;
  elsif p_table = 'pantry' then
    delete from pantry where id = p_id;
  else
    raise exception 'unknown table %', p_table;
  end if;
end $$;

revoke execute on function public.check_pass(text) from public, anon, authenticated;
revoke execute on function public.load_all(text), public.save_item(text, text, text, jsonb), public.delete_item(text, text, text) from public;
grant  execute on function public.load_all(text), public.save_item(text, text, text, jsonb), public.delete_item(text, text, text) to anon;
