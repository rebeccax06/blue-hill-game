alter table public.game_settings
  add column if not exists survey_questions jsonb;
