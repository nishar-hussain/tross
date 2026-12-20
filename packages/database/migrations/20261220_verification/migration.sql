alter table providers add column if not exists policy_version int default 1, add column if not exists registry_config jsonb;
insert into providers(id,registry_config) values
('controlled-demo','{"host":"127.0.0.1","isolated":true}'),
('openrouter','{"host":"openrouter.ai","isolated":false}')
on conflict(id) do update set registry_config=excluded.registry_config;
alter table credentials add column if not exists provider text references providers;
alter table credentials alter column status set default 'PENDING',
 add column if not exists revision int default 0, add column if not exists permission text default 'PENDING_REVIEW',
 add column if not exists domain_ref text, add column if not exists checked_at timestamptz,
 add column if not exists next_check timestamptz, add column if not exists reason text;
create unique index if not exists domain_once on credentials(provider,domain_ref) where status <> 'REVOKED';
