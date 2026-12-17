create table if not exists public.whatsapp_push_devices(
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  public_key text not null,
  auth_secret text not null,
  updated_at timestamptz not null default now(),
  primary key(user_id, endpoint)
);
alter table public.whatsapp_push_devices enable row level security;
revoke all on table public.whatsapp_push_devices from public, anon, authenticated;
grant select, insert, update, delete on table public.whatsapp_push_devices to service_role;

create or replace function public.whatsapp_push_config()
returns table(name text, value text)
language sql
security definer
set search_path = ''
as $$
  select v.name, v.decrypted_secret
  from vault.decrypted_secrets v
  where v.name in ('keloke_push_private','keloke_push_public','keloke_push_hook')
$$;
revoke all on function public.whatsapp_push_config() from public, anon, authenticated;
grant execute on function public.whatsapp_push_config() to service_role;
