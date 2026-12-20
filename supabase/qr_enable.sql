select cron.schedule('prime-qr-dispatch','* * * * *','select prime_pass.qr_tick()');
