-- Run once in the Supabase SQL Editor. Collection starts OFF until enabled
-- from the password-protected /admin page. Existing responses are untouched.
create table if not exists public.game_settings (
  id boolean primary key default true check (id = true),
  collection_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.game_settings enable row level security;
revoke all on public.game_settings from anon, authenticated;
insert into public.game_settings (id, collection_enabled)
values (true, false) on conflict (id) do nothing;
