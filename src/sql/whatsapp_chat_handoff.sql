create table if not exists public.whatsapp_chat_handoff(
  phone_number text primary key,
  paused boolean not null,
  changed_at timestamptz not null default now()
);
alter table public.whatsapp_chat_handoff enable row level security;
revoke all on table public.whatsapp_chat_handoff from public, anon, authenticated;
grant select, insert, update on table public.whatsapp_chat_handoff to service_role;
