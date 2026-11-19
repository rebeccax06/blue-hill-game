-- Run once in the Supabase SQL Editor. The Node backend connects via DATABASE_URL.
create table if not exists public.game_responses (
  session_id uuid not null,
  phase text not null check (phase in ('pre', 'post')),
  survey_version text not null,
  received_at timestamptz not null default now(),
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  game jsonb not null check (jsonb_typeof(game) = 'object'),
  primary key (session_id, phase)
);

-- Only the trusted backend database connection should access this table.
-- No browser API access or public policies.
alter table public.game_responses enable row level security;
revoke all on public.game_responses from anon, authenticated;
create index if not exists game_responses_received_at_idx
  on public.game_responses (received_at);
