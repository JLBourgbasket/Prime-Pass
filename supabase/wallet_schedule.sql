-- Run only after configuring the worker and the two Vault secrets.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('prime-wallet-dispatch','* * * * *',$job$
 select net.http_post(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='wallet_worker_url'),
 headers:=jsonb_build_object('Content-Type','application/json','x-wallet-secret',
 (select decrypted_secret from vault.decrypted_secrets where name='wallet_worker_secret')),
 body:='{}'::jsonb,timeout_milliseconds:=60000);
$job$);
