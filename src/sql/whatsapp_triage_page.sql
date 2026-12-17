create or replace function public.keloke_whatsapp_triage_page(
  p_filter text,
  p_search text default '',
  p_offset integer default 0,
  p_limit integer default 26
)
returns table(contact jsonb,last_message jsonb,unread_count bigint)
language sql stable security invoker
set search_path = ''
as $$
  select to_jsonb(c),
    jsonb_build_object('created_at',last.created_at,'message_type',last.message_type,
      'direction',last.direction,'message',left(coalesce(nullif(last.message,''),last.message_content,''),120)),
    u.n
  from public.whatsapp_contacts c
  join lateral (
    select m.created_at,m.id,m.message,m.message_content,m.message_type,m.direction
    from public.whatsapp_messages m where m.phone_number=c.phone_number
    order by m.created_at desc,m.id desc limit 1
  ) last on true
  join lateral (
    select m.created_at,m.id,m.message,m.message_content,m.message_type
    from public.whatsapp_messages m where m.phone_number=c.phone_number and m.direction='inbound'
    order by m.created_at desc,m.id desc limit 1
  ) incoming on true
  cross join lateral (
    select count(*) as n from public.whatsapp_messages m
    where m.phone_number=c.phone_number and m.direction='inbound' and m.is_read is false
  ) u
  where (
    strpos(lower(coalesce(c.contact_name,'')),lower(coalesce(p_search,''))) > 0
    or strpos(c.phone_number,coalesce(p_search,'')) > 0
  ) and (
    (p_filter='unread' and u.n > 0)
    or
    (p_filter='pending' and (
      (last.direction='inbound') or (
        (coalesce(incoming.message_type,'unsupported') not in ('text','interactive','button')
        or coalesce(incoming.message_content,incoming.message,'') ~* '(stock|disponib|inventario|cu[aá]nt[oa]s?[[:space:]]+(quedan|tienen|hay)|garant[ií]a|reclamo|cotizaci[oó]n|factura|proveedor|mayorista|hablar[[:space:]]+con)')
        and not exists (
          select 1 from public.whatsapp_messages m
          where m.phone_number=c.phone_number and m.direction='outbound'
            and (m.created_at,m.id) > (incoming.created_at,incoming.id)
            and m.status in ('sent','delivered','read')
            and (m.platform_response->>'reply_source' is null or m.platform_response->>'reply_source'='manual')
        )
      )
    ))
  )
  order by last.created_at desc,last.id desc
  limit least(greatest(coalesce(p_limit,26),1),51)
  offset greatest(coalesce(p_offset,0),0)
$$;
revoke all on function public.keloke_whatsapp_triage_page(text,text,integer,integer) from public, anon;
grant execute on function public.keloke_whatsapp_triage_page(text,text,integer,integer) to authenticated;
