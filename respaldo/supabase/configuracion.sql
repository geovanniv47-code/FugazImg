-- Ejecutar solo en un proyecto de restauración, después de desplegar las funciones Edge.
-- Cambiar REEMPLAZAR-PROYECTO por el identificador del proyecto de destino.
select cron.schedule('fugaz-expiry-cleanup','* * * * *',$job$select net.http_post(url:='https://REEMPLAZAR-PROYECTO.supabase.co/functions/v1/fugaz-cleanup',headers:=jsonb_build_object('Content-Type','application/json','x-fugaz-cleanup-token',(select decrypted_secret from vault.decrypted_secrets where name='fugaz_cleanup_token')),body:='{}'::jsonb,timeout_milliseconds:=30000) where exists(select 1 from public.fugaz_folders where expires_at<=now()) or exists(select 1 from storage.objects o where bucket_id='fugaz-private' and created_at<now()-interval '15 minutes' and not exists(select 1 from public.fugaz_folders f where f.id::text=split_part(o.name,'/',1)))$job$);
select cron.schedule('fugaz-visit-retention','15 * * * *',$job$delete from public.fugaz_visit_events where visited_at<now()-interval '7 days'$job$);

-- Contadores al momento del respaldo. No reducir los valores existentes.
update fugaz_internal.media_counters set last_number=greatest(last_number,3) where kind='image';
update fugaz_internal.media_counters set last_number=greatest(last_number,2) where kind='video';
