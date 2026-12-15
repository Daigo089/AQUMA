create table if not exists public.aquma_user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.aquma_user_data enable row level security;

create policy "Users can read their own AQUMA data"
  on public.aquma_user_data for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own AQUMA data"
  on public.aquma_user_data for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own AQUMA data"
  on public.aquma_user_data for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.aquma_user_data to authenticated;
