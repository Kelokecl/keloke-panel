-- Apply before deploying the panel. This function preserves the caller's RLS.
begin;

create or replace function public.keloke_whatsapp_inbox_page(
  p_search text default '',
  p_offset integer default 0,
  p_limit integer default 26
)
returns table (contact jsonb, last_message jsonb, unread_count bigint)
language sql stable security invoker
set search_path = ''
as $$
  with page as (
    select c.*
    from public.whatsapp_contacts c
    where pg_catalog.strpos(pg_catalog.lower(coalesce(c.contact_name, '')), pg_catalog.lower(coalesce(p_search, ''))) > 0
       or pg_catalog.strpos(c.phone_number, coalesce(p_search, '')) > 0
    order by c.last_message_at desc nulls last, c.id desc
    limit least(greatest(coalesce(p_limit, 26), 1), 51)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select
    to_jsonb(c),
    case when m.id is not null then jsonb_build_object(
      'created_at', m.created_at,
      'message_type', m.message_type,
      'direction', m.direction,
      'message', left(coalesce(nullif(m.message, ''), m.message_content, ''), 120)
    ) end,
    u.n
  from page c
  left join lateral (
    select m.id, m.created_at, m.message_type, m.direction, m.message, m.message_content
    from public.whatsapp_messages m
    where m.phone_number = c.phone_number
    order by m.created_at desc nulls last, m.id desc
    limit 1
  ) m on true
  cross join lateral (
    select count(*) as n
    from public.whatsapp_messages m
    where m.phone_number = c.phone_number
      and m.direction = 'inbound' and m.is_read is false
  ) u
  order by c.last_message_at desc nulls last, c.id desc;
$$;

revoke all on function public.keloke_whatsapp_inbox_page(text, integer, integer) from public, anon;
grant execute on function public.keloke_whatsapp_inbox_page(text, integer, integer) to authenticated;

commit;
