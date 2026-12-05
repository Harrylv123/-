-- 在 Supabase 控制台 -> SQL Editor 中粘贴并点击 Run 执行一次即可
create table if not exists public.brief_profiles (
  account_id text primary key,
  state_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.brief_profiles enable row level security;

-- 仅允许服务端通过 Service Role Key 读写（Netlify Function 托管）
create policy "Service role full access"
  on public.brief_profiles
  for all
  using (true)
  with check (true);
