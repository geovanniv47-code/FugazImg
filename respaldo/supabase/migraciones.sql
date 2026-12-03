-- Migration 20261203000556: fugaz_private_storage_and_folders
create table public.fugaz_folders(id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid() references auth.users(id), name text not null check(length(trim(name)) between 1 and 120), created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '3 hours', share_token uuid unique, downloads boolean not null default true, views bigint not null default 0);
create table public.fugaz_files(id uuid primary key default gen_random_uuid(), folder_id uuid not null references public.fugaz_folders(id) on delete cascade, name text not null check(length(name) between 1 and 255), path text not null unique, kind text not null check(kind in ('image','video','document')), size bigint not null check(size between 0 and 52428800), created_at timestamptz not null default now(), check(path=folder_id::text||'/'||id::text));
create index fugaz_files_folder_idx on public.fugaz_files(folder_id);
create index fugaz_folders_owner_idx on public.fugaz_folders(owner_id);
create index fugaz_folders_expiry_idx on public.fugaz_folders(expires_at);
alter table public.fugaz_folders enable row level security;
alter table public.fugaz_files enable row level security;
revoke all on public.fugaz_folders,public.fugaz_files from anon,authenticated;
grant select,delete on public.fugaz_folders,public.fugaz_files to authenticated;
grant insert(name) on public.fugaz_folders to authenticated;
grant update(name,downloads) on public.fugaz_folders to authenticated;
grant insert(id,folder_id,name,path,kind,size) on public.fugaz_files to authenticated;
grant update(name) on public.fugaz_files to authenticated;
create policy fugaz_folder_read on public.fugaz_folders for select to authenticated using (expires_at>now() and (owner_id=(select auth.uid()) or (select auth.jwt()->'app_metadata'->>'fugaz_role')='superadmin'));
create policy fugaz_folder_create on public.fugaz_folders for insert to authenticated with check(owner_id=(select auth.uid()));
create policy fugaz_folder_update on public.fugaz_folders for update to authenticated using(expires_at>now() and (owner_id=(select auth.uid()) or (select auth.jwt()->'app_metadata'->>'fugaz_role')='superadmin')) with check(expires_at>now() and (owner_id=(select auth.uid()) or (select auth.jwt()->'app_metadata'->>'fugaz_role')='superadmin'));
create policy fugaz_folder_delete on public.fugaz_folders for delete to authenticated using(owner_id=(select auth.uid()) or (select auth.jwt()->'app_metadata'->>'fugaz_role')='superadmin');
create policy fugaz_file_access on public.fugaz_files for all to authenticated using(exists(select 1 from public.fugaz_folders f where f.id=folder_id)) with check(exists(select 1 from public.fugaz_folders f where f.id=folder_id));
insert into storage.buckets(id,name,public,file_size_limit) values('fugaz-private','fugaz-private',false,52428800);
create policy fugaz_storage_read on storage.objects for select to authenticated using(bucket_id='fugaz-private' and exists(select 1 from public.fugaz_folders f where f.id::text=(storage.foldername(name))[1]));
create policy fugaz_storage_insert on storage.objects for insert to authenticated with check(bucket_id='fugaz-private' and exists(select 1 from public.fugaz_folders f where f.id::text=(storage.foldername(name))[1]) and array_length(storage.foldername(name),1)=1);
create policy fugaz_storage_delete on storage.objects for delete to authenticated using(bucket_id='fugaz-private' and exists(select 1 from public.fugaz_folders f where f.id::text=(storage.foldername(name))[1]));
create schema if not exists fugaz_internal;
revoke all on schema fugaz_internal from public;
create function fugaz_internal.share_folder(fid uuid) returns uuid language plpgsql security definer set search_path='' as $$declare t uuid; begin if auth.uid() is null then raise exception 'Unauthorized'; end if; update public.fugaz_folders set share_token=coalesce(share_token,gen_random_uuid()),expires_at=case when share_token is null then now()+interval '24 hours' else expires_at end where id=fid and expires_at>now() and (owner_id=auth.uid() or auth.jwt()->'app_metadata'->>'fugaz_role'='superadmin') returning share_token into t; if t is null then raise exception 'Folder unavailable'; end if; return t; end$$;
revoke all on function fugaz_internal.share_folder(uuid) from public;
grant usage on schema fugaz_internal to authenticated;
grant execute on function fugaz_internal.share_folder(uuid) to authenticated;
create function public.fugaz_share(fid uuid) returns uuid language sql security invoker set search_path='' as $$select fugaz_internal.share_folder(fid)$$;
revoke all on function public.fugaz_share(uuid) from public,anon;
grant execute on function public.fugaz_share(uuid) to authenticated;


-- Migration 20261203000619: fugaz_view_counter
create function public.fugaz_count_view(fid uuid) returns void language sql security invoker set search_path='' as $$update public.fugaz_folders set views=views+1 where id=fid and expires_at>now() and share_token is not null$$; revoke all on function public.fugaz_count_view(uuid) from public,anon,authenticated; grant execute on function public.fugaz_count_view(uuid) to service_role;


-- Migration 20261203001029: fix_storage_policy_correlated_object_name
alter policy fugaz_storage_read on storage.objects using (bucket_id='fugaz-private' and exists(select 1 from public.fugaz_folders f where f.id::text=(storage.foldername(storage.objects.name))[1])); alter policy fugaz_storage_insert on storage.objects with check (bucket_id='fugaz-private' and exists(select 1 from public.fugaz_folders f where f.id::text=(storage.foldername(storage.objects.name))[1]) and array_length(storage.foldername(storage.objects.name),1)=1); alter policy fugaz_storage_delete on storage.objects using (bucket_id='fugaz-private' and exists(select 1 from public.fugaz_folders f where f.id::text=(storage.foldername(storage.objects.name))[1]));


-- Migration 20261203003515: fugaz_expiry_cleanup_infrastructure
create extension if not exists pg_cron; create extension if not exists pg_net; create extension if not exists supabase_vault;
do $$ begin if not exists(select 1 from vault.secrets where name='fugaz_cleanup_token') then perform vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'fugaz_cleanup_token'); end if; end $$;
create table if not exists public.fugaz_cleanup_config (id integer primary key check(id=1), token_hash text not null);
alter table public.fugaz_cleanup_config enable row level security;
revoke all on public.fugaz_cleanup_config from public,anon,authenticated;
grant select on public.fugaz_cleanup_config to service_role;
insert into public.fugaz_cleanup_config select 1,md5(decrypted_secret) from vault.decrypted_secrets where name='fugaz_cleanup_token' on conflict(id) do update set token_hash=excluded.token_hash;
create function public.fugaz_cleanup_authorized(token text) returns boolean language sql security invoker set search_path='' as $$ select exists(select 1 from public.fugaz_cleanup_config where id=1 and token_hash=md5(token)) $$;
revoke all on function public.fugaz_cleanup_authorized(text) from public,anon,authenticated;
grant execute on function public.fugaz_cleanup_authorized(text) to service_role;
create function public.fugaz_cleanup_paths() returns table(path text) language sql security invoker set search_path='' as $$ select o.name from storage.objects o where o.bucket_id='fugaz-private' and (exists(select 1 from public.fugaz_folders f where f.id::text=split_part(o.name,'/',1) and f.expires_at<=now()) or (o.created_at<now()-interval '15 minutes' and not exists(select 1 from public.fugaz_folders f where f.id::text=split_part(o.name,'/',1)))) order by o.created_at limit 200 $$;
revoke all on function public.fugaz_cleanup_paths() from public,anon,authenticated;
grant execute on function public.fugaz_cleanup_paths() to service_role;
create function public.fugaz_cleanup_finalize() returns integer language plpgsql security invoker set search_path='' as $$ declare n integer; begin delete from public.fugaz_folders f where f.expires_at<=now() and not exists(select 1 from storage.objects o where o.bucket_id='fugaz-private' and split_part(o.name,'/',1)=f.id::text); get diagnostics n=row_count; return n; end $$;
revoke all on function public.fugaz_cleanup_finalize() from public,anon,authenticated;
grant execute on function public.fugaz_cleanup_finalize() to service_role;



-- Migration 20261203003641: fugaz_real_visit_history
create table public.fugaz_visit_events(id bigint generated always as identity primary key,owner_id uuid not null references auth.users(id) on delete cascade,folder_id uuid not null,visited_at timestamptz not null default now());
create index fugaz_visit_owner_time on public.fugaz_visit_events(owner_id,visited_at desc);
create index fugaz_visit_time on public.fugaz_visit_events(visited_at);
alter table public.fugaz_visit_events enable row level security;
revoke all on public.fugaz_visit_events from public,anon,authenticated;
grant select on public.fugaz_visit_events to authenticated;
grant select,insert,delete on public.fugaz_visit_events to service_role;
create policy fugaz_visit_read on public.fugaz_visit_events for select to authenticated using(owner_id=(select auth.uid()) or (select auth.jwt()->'app_metadata'->>'fugaz_role')='superadmin');
create or replace function public.fugaz_count_view(fid uuid) returns void language sql security invoker set search_path='' as $$with changed as (update public.fugaz_folders set views=views+1 where id=fid and expires_at>now() and share_token is not null returning id,owner_id) insert into public.fugaz_visit_events(owner_id,folder_id) select owner_id,id from changed$$;
revoke all on function public.fugaz_count_view(uuid) from public,anon,authenticated;
grant execute on function public.fugaz_count_view(uuid) to service_role;
create function public.fugaz_visit_stats() returns jsonb language sql stable security invoker set search_path='' as $$
with hours as(select generate_series(date_trunc('hour',now())-interval '23 hours',date_trunc('hour',now()),interval '1 hour') as h),
days as(select generate_series((now() at time zone 'America/Mexico_City')::date-6,(now() at time zone 'America/Mexico_City')::date,interval '1 day')::date as d),
recent as(select e.folder_id,e.visited_at from public.fugaz_visit_events e where e.visited_at>=now()-interval '7 days' order by e.visited_at desc limit 50)
select jsonb_build_object('hours',(select jsonb_agg(jsonb_build_object('time',h,'count',(select count(*) from public.fugaz_visit_events e where e.visited_at>=h and e.visited_at<h+interval '1 hour')) order by h) from hours),'days',(select jsonb_agg(jsonb_build_object('day',d,'count',(select count(*) from public.fugaz_visit_events e where e.visited_at>=d::timestamp at time zone 'America/Mexico_City' and e.visited_at<(d+1)::timestamp at time zone 'America/Mexico_City')) order by d) from days),'recent',(select coalesce(jsonb_agg(jsonb_build_object('folder',folder_id,'time',visited_at) order by visited_at desc),'[]'::jsonb) from recent),'today',(select count(*) from public.fugaz_visit_events e where e.visited_at>=((now() at time zone 'America/Mexico_City')::date::timestamp at time zone 'America/Mexico_City')))
$$;
revoke all on function public.fugaz_visit_stats() from public,anon;
grant execute on function public.fugaz_visit_stats() to authenticated;
select cron.schedule('fugaz-visit-retention','15 * * * *',$job$delete from public.fugaz_visit_events where visited_at<now()-interval '7 days'$job$);


-- Migration 20261203003937: fugaz_realtime_visit_inserts
alter publication supabase_realtime add table public.fugaz_visit_events;


-- Migration 20261203004405: fugaz_admin_account_controls_and_audit

create function fugaz_internal.account_active() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from auth.users where id=auth.uid() and (banned_until is null or banned_until<=now()))$$;
create function fugaz_internal.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from auth.users where id=auth.uid() and raw_app_meta_data->>'fugaz_role'='superadmin' and (banned_until is null or banned_until<=now()))$$;
revoke all on function fugaz_internal.account_active(),fugaz_internal.is_admin() from public,anon;
grant execute on function fugaz_internal.account_active(),fugaz_internal.is_admin() to authenticated;
create policy fugaz_active_account on public.fugaz_folders as restrictive for all to authenticated using ((select fugaz_internal.account_active())) with check ((select fugaz_internal.account_active()));
create policy fugaz_active_account on public.fugaz_files as restrictive for all to authenticated using ((select fugaz_internal.account_active())) with check ((select fugaz_internal.account_active()));
create policy fugaz_active_account on public.fugaz_visit_events as restrictive for select to authenticated using ((select fugaz_internal.account_active()));
create policy fugaz_active_account on storage.objects as restrictive for all to authenticated using(bucket_id<>'fugaz-private' or (select fugaz_internal.account_active())) with check(bucket_id<>'fugaz-private' or (select fugaz_internal.account_active()));
create or replace function fugaz_internal.share_folder(fid uuid) returns uuid language plpgsql security definer set search_path='' as $$declare t uuid; begin if not fugaz_internal.account_active() then raise exception 'Cuenta no disponible'; end if; update public.fugaz_folders set share_token=coalesce(share_token,gen_random_uuid()),expires_at=case when share_token is null then now()+interval '24 hours' else expires_at end where id=fid and expires_at>now() and (owner_id=auth.uid() or fugaz_internal.is_admin()) returning share_token into t; if t is null then raise exception 'Folder unavailable'; end if; return t; end$$;
create table public.fugaz_admin_audit(id bigint generated always as identity primary key,actor_id uuid not null,action text not null,subject_id uuid,created_at timestamptz not null default now());
alter table public.fugaz_admin_audit enable row level security;
revoke all on public.fugaz_admin_audit from public,anon,authenticated;
grant select on public.fugaz_admin_audit to authenticated;
create policy fugaz_admin_audit_read on public.fugaz_admin_audit for select to authenticated using((select fugaz_internal.is_admin()));
create function fugaz_internal.admin_users() returns jsonb language plpgsql stable security definer set search_path='' as $$begin if not fugaz_internal.is_admin() then raise exception 'Forbidden' using errcode='42501'; end if; return (select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'name',coalesce(u.raw_user_meta_data->>'full_name',u.email,'Usuario'),'blocked',coalesce(u.banned_until>now(),false),'admin',coalesce(u.raw_app_meta_data->>'fugaz_role'='superadmin',false),'created',u.created_at,'last_sign_in',u.last_sign_in_at) order by u.created_at desc),'[]'::jsonb) from auth.users u); end$$;
create function fugaz_internal.admin_suspend(target uuid,blocked boolean) returns void language plpgsql security definer set search_path='' as $$begin if not fugaz_internal.is_admin() then raise exception 'Forbidden' using errcode='42501'; end if; if target=auth.uid() or blocked is null then raise exception 'Protected account'; end if; update auth.users set banned_until=case when blocked then 'infinity'::timestamptz else null end,updated_at=now() where id=target and coalesce(raw_app_meta_data->>'fugaz_role','')<>'superadmin'; if not found then raise exception 'Protected or missing account'; end if; insert into public.fugaz_admin_audit(actor_id,action,subject_id) values(auth.uid(),case when blocked then 'Suspender usuario' else 'Reactivar usuario' end,target); end$$;
revoke all on function fugaz_internal.admin_users(),fugaz_internal.admin_suspend(uuid,boolean) from public,anon;
grant execute on function fugaz_internal.admin_users(),fugaz_internal.admin_suspend(uuid,boolean) to authenticated;
create function public.fugaz_admin_users() returns jsonb language sql stable security invoker set search_path='' as $$select fugaz_internal.admin_users()$$;
create function public.fugaz_admin_suspend(target uuid,blocked boolean) returns void language sql security invoker set search_path='' as $$select fugaz_internal.admin_suspend(target,blocked)$$;
create function public.fugaz_account_active() returns boolean language sql stable security invoker set search_path='' as $$select fugaz_internal.account_active()$$;
revoke all on function public.fugaz_admin_users(),public.fugaz_admin_suspend(uuid,boolean),public.fugaz_account_active() from public,anon;
grant execute on function public.fugaz_admin_users(),public.fugaz_admin_suspend(uuid,boolean),public.fugaz_account_active() to authenticated;
create function fugaz_internal.audit_content() returns trigger language plpgsql security definer set search_path='' as $$begin if fugaz_internal.is_admin() then if tg_op='DELETE' then insert into public.fugaz_admin_audit(actor_id,action,subject_id) values(auth.uid(),'Eliminar '||tg_table_name,old.id); elsif tg_op='INSERT' then insert into public.fugaz_admin_audit(actor_id,action,subject_id) values(auth.uid(),'Crear '||tg_table_name,new.id); elsif new.name is distinct from old.name then insert into public.fugaz_admin_audit(actor_id,action,subject_id) values(auth.uid(),'Renombrar '||tg_table_name,new.id); end if; end if; if tg_op='DELETE' then return old; end if; return new; end$$;
revoke all on function fugaz_internal.audit_content() from public,anon,authenticated;
create trigger fugaz_audit_folder after insert or update or delete on public.fugaz_folders for each row execute function fugaz_internal.audit_content();
create trigger fugaz_audit_file after insert or update or delete on public.fugaz_files for each row execute function fugaz_internal.audit_content();



-- Migration 20261203005338: fugaz_quota_and_access_hardening

create function fugaz_internal.folder_quota() returns boolean language plpgsql volatile security definer set search_path='' as $$begin if not fugaz_internal.account_active() then return false; end if; perform pg_advisory_xact_lock(481271,1); return (select count(*) from public.fugaz_folders where owner_id=auth.uid())<10 and (select count(*) from public.fugaz_folders)<100; end$$;
revoke all on function fugaz_internal.folder_quota() from public,anon;
grant execute on function fugaz_internal.folder_quota() to authenticated;
create policy fugaz_folder_quota on public.fugaz_folders as restrictive for insert to authenticated with check(fugaz_internal.folder_quota());
create function fugaz_internal.storage_quota(object_name text) returns boolean language plpgsql volatile security definer set search_path='' as $$
declare uid uuid; fid uuid; total_bytes bigint; user_bytes bigint; folder_bytes bigint; total_count bigint; user_count bigint; folder_count bigint;
begin
if not fugaz_internal.account_active() or object_name !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}$' then return false; end if;
fid:=split_part(object_name,'/',1)::uuid;
select owner_id into uid from public.fugaz_folders where id=fid and expires_at>now();
if uid is null or (uid<>auth.uid() and not fugaz_internal.is_admin()) then return false; end if;
perform pg_advisory_xact_lock(481271,2);
select coalesce(sum(coalesce((o.metadata->>'size')::bigint,52428800)),0),count(*),
coalesce(sum(coalesce((o.metadata->>'size')::bigint,52428800)) filter(where f.owner_id=uid),0),count(*) filter(where f.owner_id=uid),
coalesce(sum(coalesce((o.metadata->>'size')::bigint,52428800)) filter(where f.id=fid),0),count(*) filter(where f.id=fid)
into total_bytes,total_count,user_bytes,user_count,folder_bytes,folder_count
from storage.objects o left join public.fugaz_folders f on f.id::text=split_part(o.name,'/',1) where o.bucket_id='fugaz-private';
return total_bytes+52428800<=838860800 and user_bytes+52428800<=209715200 and folder_bytes+52428800<=104857600 and total_count<500 and user_count<60 and folder_count<30;
exception when invalid_text_representation then return false;
end$$;
revoke all on function fugaz_internal.storage_quota(text) from public,anon;
grant execute on function fugaz_internal.storage_quota(text) to authenticated;
create policy fugaz_storage_quota on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'fugaz-private' or fugaz_internal.storage_quota(name));
create function fugaz_internal.valid_file_metadata(fid uuid,object_path text,declared_size bigint) returns boolean language sql stable security definer set search_path='' as $$select fugaz_internal.account_active() and exists(select 1 from storage.objects o join public.fugaz_folders f on f.id=fid where o.bucket_id='fugaz-private' and o.name=object_path and split_part(o.name,'/',1)=fid::text and (o.metadata->>'size')::bigint=declared_size and f.expires_at>now() and (f.owner_id=auth.uid() or fugaz_internal.is_admin()))$$;
revoke all on function fugaz_internal.valid_file_metadata(uuid,text,bigint) from public,anon;
grant execute on function fugaz_internal.valid_file_metadata(uuid,text,bigint) to authenticated;
create policy fugaz_verified_file on public.fugaz_files as restrictive for insert to authenticated with check(fugaz_internal.valid_file_metadata(folder_id,path,size));
alter policy fugaz_folder_read on public.fugaz_folders using(expires_at>now() and (owner_id=(select auth.uid()) or (select fugaz_internal.is_admin())));
alter policy fugaz_folder_update on public.fugaz_folders using(expires_at>now() and (owner_id=(select auth.uid()) or (select fugaz_internal.is_admin()))) with check(expires_at>now() and (owner_id=(select auth.uid()) or (select fugaz_internal.is_admin())));
alter policy fugaz_folder_delete on public.fugaz_folders using(owner_id=(select auth.uid()) or (select fugaz_internal.is_admin()));
alter policy fugaz_visit_read on public.fugaz_visit_events using(owner_id=(select auth.uid()) or (select fugaz_internal.is_admin()));
create function public.fugaz_public_access(token uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f record; begin
select id,name,expires_at,downloads,owner_id into f from public.fugaz_folders where share_token=token and expires_at>now();
if not found then return null; end if;
if not exists(select 1 from auth.users where id=f.owner_id and (banned_until is null or banned_until<=now())) then return null; end if;
perform pg_advisory_xact_lock(hashtextextended(f.id::text,481273));
if (select count(*) from public.fugaz_visit_events where folder_id=f.id and visited_at>now()-interval '1 minute')>=20 or (select count(*) from public.fugaz_visit_events where folder_id=f.id and visited_at>now()-interval '24 hours')>=200 then return jsonb_build_object('limited',true); end if;
perform public.fugaz_count_view(f.id);
return jsonb_build_object('id',f.id,'name',f.name,'expires_at',f.expires_at,'downloads',f.downloads);
end$$;
revoke all on function public.fugaz_public_access(uuid) from public,anon,authenticated;
grant execute on function public.fugaz_public_access(uuid) to service_role;
create index if not exists fugaz_visit_folder_time on public.fugaz_visit_events(folder_id,visited_at desc);



-- Migration 20261203005402: fugaz_public_access_private_owner_check
create function fugaz_internal.public_owner_active(uid uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from auth.users where id=uid and (banned_until is null or banned_until<=now()))$$;
revoke all on function fugaz_internal.public_owner_active(uuid) from public,anon,authenticated;
grant usage on schema fugaz_internal to service_role;
grant execute on function fugaz_internal.public_owner_active(uuid) to service_role;
create or replace function public.fugaz_public_access(token uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f record; begin
select id,name,expires_at,downloads,owner_id into f from public.fugaz_folders where share_token=token and expires_at>now();
if not found then return null; end if;
if not fugaz_internal.public_owner_active(f.owner_id) then return null; end if;
perform pg_advisory_xact_lock(hashtextextended(f.id::text,481273));
if (select count(*) from public.fugaz_visit_events where folder_id=f.id and visited_at>now()-interval '1 minute')>=20 or (select count(*) from public.fugaz_visit_events where folder_id=f.id and visited_at>now()-interval '24 hours')>=200 then return jsonb_build_object('limited',true); end if;
perform public.fugaz_count_view(f.id);
return jsonb_build_object('id',f.id,'name',f.name,'expires_at',f.expires_at,'downloads',f.downloads);
end$$;


-- Migration 20261203005455: fugaz_media_renewal_sessions
create table public.fugaz_media_sessions(session_id uuid primary key default gen_random_uuid(),folder_id uuid not null references public.fugaz_folders(id) on delete cascade,last_renewal timestamptz not null default now(),renewals integer not null default 0);
alter table public.fugaz_media_sessions enable row level security;
revoke all on public.fugaz_media_sessions from public,anon,authenticated;
grant select,insert,update,delete on public.fugaz_media_sessions to service_role;
create index fugaz_media_session_folder on public.fugaz_media_sessions(folder_id);
create function public.fugaz_media_renew(token uuid,sid uuid) returns jsonb language plpgsql security invoker set search_path='' as $$declare f record; begin
select id,name,expires_at,downloads,owner_id into f from public.fugaz_folders where share_token=token and expires_at>now();
if not found then return null; end if;
if not fugaz_internal.public_owner_active(f.owner_id) then return null; end if;
perform pg_advisory_xact_lock(hashtextextended(f.id::text,481274));
if not exists(select 1 from public.fugaz_media_sessions where session_id=sid and folder_id=f.id) then return null; end if;
if (select coalesce(sum(renewals),0) from public.fugaz_media_sessions where folder_id=f.id)>=600 then return jsonb_build_object('limited',true); end if;
update public.fugaz_media_sessions set last_renewal=now(),renewals=renewals+1 where session_id=sid and folder_id=f.id and last_renewal<=now()-interval '15 seconds' and renewals<300;
if not found then return jsonb_build_object('limited',true); end if;
return jsonb_build_object('id',f.id,'name',f.name,'expires_at',f.expires_at,'downloads',f.downloads);
end$$;
revoke all on function public.fugaz_media_renew(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fugaz_media_renew(uuid,uuid) to service_role;


-- Migration 20261203010429: fugaz_user_preferences
create table public.fugaz_preferences(
user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
display_name text check(display_name is null or (char_length(btrim(display_name)) between 1 and 80)),
notifications boolean not null default true,
dark boolean not null default false
);
alter table public.fugaz_preferences enable row level security;
revoke all on public.fugaz_preferences from public,anon,authenticated;
grant select on public.fugaz_preferences to authenticated;
grant insert(user_id,display_name,notifications,dark),update(display_name,notifications,dark) on public.fugaz_preferences to authenticated;
create policy fugaz_preferences_read on public.fugaz_preferences for select to authenticated using(user_id=(select auth.uid()) and (select fugaz_internal.account_active()));
create policy fugaz_preferences_insert on public.fugaz_preferences for insert to authenticated with check(user_id=(select auth.uid()) and (select fugaz_internal.account_active()));
create policy fugaz_preferences_update on public.fugaz_preferences for update to authenticated using(user_id=(select auth.uid()) and (select fugaz_internal.account_active())) with check(user_id=(select auth.uid()) and (select fugaz_internal.account_active()));
create function public.fugaz_save_preference(pref text,value jsonb) returns void language plpgsql security invoker set search_path='' as $$begin
if auth.uid() is null or not fugaz_internal.account_active() then raise exception 'Cuenta no disponible'; end if;
if pref='name' and jsonb_typeof(value)='string' and char_length(btrim(value#>>'{}')) between 1 and 80 then
insert into public.fugaz_preferences(display_name) values(btrim(value#>>'{}')) on conflict(user_id) do update set display_name=excluded.display_name;
elsif pref='notifications' and jsonb_typeof(value)='boolean' then
insert into public.fugaz_preferences(notifications) values((value#>>'{}')::boolean) on conflict(user_id) do update set notifications=excluded.notifications;
elsif pref='dark' and jsonb_typeof(value)='boolean' then
insert into public.fugaz_preferences(dark) values((value#>>'{}')::boolean) on conflict(user_id) do update set dark=excluded.dark;
else raise exception 'Preferencia inválida'; end if; end$$;
revoke all on function public.fugaz_save_preference(text,jsonb) from public,anon;
grant execute on function public.fugaz_save_preference(text,jsonb) to authenticated;


-- Migration 20261203013216: fugaz_v11_legal_acceptance
create table public.fugaz_legal_acceptance(user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, version text not null check(version='2026-12-02-v1'), accepted_at timestamptz not null default now(), primary key(user_id,version));
alter table public.fugaz_legal_acceptance enable row level security;
revoke all on public.fugaz_legal_acceptance from public,anon,authenticated;
grant select on public.fugaz_legal_acceptance to authenticated;
grant insert(version) on public.fugaz_legal_acceptance to authenticated;
create policy legal_read on public.fugaz_legal_acceptance for select to authenticated using(user_id=(select auth.uid()) and (select fugaz_internal.account_active()));
create policy legal_insert on public.fugaz_legal_acceptance for insert to authenticated with check(user_id=(select auth.uid()) and (select fugaz_internal.account_active()));


-- Migration 20261203030312: fugaz_v112_file_type_guard
update storage.buckets set allowed_mime_types=array['image/jpeg','image/png','image/gif','image/webp','image/avif','image/heic','image/heif','video/mp4','video/quicktime','video/webm','application/pdf','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation'] where id='fugaz-private';
create or replace function fugaz_internal.allowed_file_mime(filename text) returns text language sql immutable set search_path='' as $$select case lower(regexp_replace(filename,'^.*\.','')) when 'jpg' then 'image/jpeg' when 'jpeg' then 'image/jpeg' when 'png' then 'image/png' when 'gif' then 'image/gif' when 'webp' then 'image/webp' when 'avif' then 'image/avif' when 'heic' then 'image/heic' when 'heif' then 'image/heif' when 'mp4' then 'video/mp4' when 'm4v' then 'video/mp4' when 'mov' then 'video/quicktime' when 'webm' then 'video/webm' when 'pdf' then 'application/pdf' when 'txt' then 'text/plain' when 'csv' then 'text/csv' when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation' else null end$$;
create or replace function fugaz_internal.file_type_guard() returns trigger language plpgsql security definer set search_path='' as $$declare expected text; actual text; begin expected:=fugaz_internal.allowed_file_mime(new.name); select metadata->>'mimetype' into actual from storage.objects where bucket_id='fugaz-private' and name=new.path; if expected is null or actual is distinct from expected then raise exception 'Formato de archivo no permitido' using errcode='23514'; end if; if new.kind::text is distinct from (case when expected like 'image/%' then 'image' when expected like 'video/%' then 'video' else 'document' end) then raise exception 'Tipo de archivo incorrecto' using errcode='23514'; end if; return new; end;$$;
revoke all on function fugaz_internal.file_type_guard() from public,anon,authenticated;
revoke all on function fugaz_internal.allowed_file_mime(text) from public,anon,authenticated;
drop trigger if exists fugaz_file_type_guard on public.fugaz_files;
create trigger fugaz_file_type_guard before insert or update of name on public.fugaz_files for each row execute function fugaz_internal.file_type_guard();


-- Migration 20261203031115: fugaz_global_media_numbering
create table fugaz_internal.media_counters(kind text primary key check(kind in ('image','video')), last_number bigint not null default 0 check(last_number>=0));
revoke all on fugaz_internal.media_counters from public,anon,authenticated;
insert into fugaz_internal.media_counters(kind,last_number) values ('image',0),('video',0);
create function fugaz_internal.assign_media_name() returns trigger language plpgsql security definer set search_path='' as $$declare n bigint; ext text; begin
if new.kind not in ('image','video') then return new; end if;
if auth.uid() is null or not fugaz_internal.account_active() then raise exception 'Cuenta no disponible'; end if;
if not fugaz_internal.valid_file_metadata(new.folder_id,new.path,new.size) then raise exception 'Archivo no autorizado'; end if;
ext:=lower(substring(new.name from '\.([a-zA-Z0-9]+)$'));
if ext is null then raise exception 'Extensión requerida'; end if;
update fugaz_internal.media_counters set last_number=last_number+1 where kind=new.kind returning last_number into n;
if n is null then raise exception 'Contador no disponible'; end if;
new.name:=(case when new.kind='image' then 'imagen' else 'video' end)||lpad(n::text,greatest(2,length(n::text)),'0')||'.'||ext;
return new; end;$$;
revoke all on function fugaz_internal.assign_media_name() from public,anon,authenticated;
create trigger zz_fugaz_media_number before insert on public.fugaz_files for each row execute function fugaz_internal.assign_media_name();
