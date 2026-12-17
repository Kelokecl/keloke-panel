create or replace function public.keloke_notify_whatsapp_inbound()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare hook text; sent_at text; proof text;
begin
  if new.direction is distinct from 'inbound' or
     new.timestamp is null or new.timestamp < clock_timestamp() - interval '5 minutes' then
    return new;
  end if;
  if not exists (select 1 from public.whatsapp_push_devices) then
    return new;
  end if;
  select decrypted_secret into hook from vault.decrypted_secrets where name = 'keloke_push_hook';
  if hook is not null then
    sent_at := floor(extract(epoch from clock_timestamp()))::bigint::text;
    proof := encode(extensions.hmac(new.id::text || ':' || sent_at, hook, 'sha256'), 'hex');
    perform net.http_post(
      url := 'https://ggqsgkaeopvbsultjgvt.supabase.co/functions/v1/whatsapp-push',
      headers := jsonb_build_object('Content-Type','application/json','x-keloke-proof',proof),
      body := jsonb_build_object('op','deliver','id',new.id::text,'sent_at',sent_at),
      timeout_milliseconds := 10000
    );
  end if;
  return new;
exception when others then
  raise warning 'Keloke: error encolando alerta WhatsApp (%)', sqlstate;
  return new;
end
$$;
revoke all on function public.keloke_notify_whatsapp_inbound() from public, anon, authenticated;
drop trigger if exists keloke_notify_whatsapp_inbound on public.whatsapp_messages;
create trigger keloke_notify_whatsapp_inbound after insert on public.whatsapp_messages
for each row execute function public.keloke_notify_whatsapp_inbound();
