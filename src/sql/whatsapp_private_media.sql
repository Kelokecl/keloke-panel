insert into storage.buckets (id,name,public,file_size_limit)
values ('keloke-wa-private','keloke-wa-private',false,16777216)
on conflict (id) do nothing;

create policy keloke_wa_private_media_admin_read
on storage.objects for select to authenticated
using (bucket_id = 'keloke-wa-private' and exists (
  select 1 from public.users u where u.id=(select auth.uid()) and u.is_active and u.role='admin'
));
