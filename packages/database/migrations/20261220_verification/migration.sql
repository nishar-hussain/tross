alter table providers add column if not exists policy_version int default 1, add column if not exists registry_config jsonb;
insert into providers(id,registry_config) values
('controlled-demo','{"host":"127.0.0.1","isolated":true}'),
('openrouter','{"host":"openrouter.ai","isolated":false}')
on conflict(id) do update set registry_config=excluded.registry_config;
