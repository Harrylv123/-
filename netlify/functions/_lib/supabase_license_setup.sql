-- 在 Supabase -> SQL Editor 中运行一次，创建卡密表
create table if not exists public.brief_licenses (
  code text primary key,
  plan text not null default 'annual',
  max_accounts int not null default 2,
  bound_accounts jsonb not null default '[]'::jsonb,
  valid_days int not null default 365,
  activated_at timestamptz,
  expires_at timestamptz,
  status text not null default 'unused',
  created_at timestamptz not null default now()
);

alter table public.brief_licenses enable row level security;

create policy "Service role full access licenses"
  on public.brief_licenses
  for all
  using (true)
  with check (true);
