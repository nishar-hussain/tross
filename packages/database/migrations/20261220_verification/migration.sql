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
create table if not exists authorization_reviews(id uuid primary key default gen_random_uuid(),credential uuid references credentials,reviewer uuid references users,decision text,evidence_ref text,policy_version int,created timestamptz default now(),expires timestamptz);
create table if not exists verification_runs(id uuid primary key default gen_random_uuid(),credential uuid references credentials,revision int,model text,status text,created timestamptz default now(),finished timestamptz,reason text);
create index if not exists verification_recent on verification_runs(credential,model,created desc);
create table if not exists verification_evidence(run uuid primary key references verification_runs,source text,details jsonb,observed timestamptz default now(),expires timestamptz);
alter table offers add column if not exists revision int,add column if not exists reason text;
create unique index if not exists one_listing on offers(pool,model) where revision is not null and status<>'ARCHIVED';
alter table api_requests add column if not exists claimed_at timestamptz, add column if not exists delivered_at timestamptz,add column if not exists response_digest text;
alter table payments add column if not exists authorization_id text unique, add column if not exists verified_at timestamptz default now(), add column if not exists confirmed_at timestamptz;
create unique index if not exists one_transfer on payments(tx) where tx is not null;
create index if not exists buyer_budget on api_requests(buyer,created);
create or replace view request_receipts as select r.id,r.buyer,r.key,r.state,r.payment,r.created,q.mode,q.tx,q.snapshot->>'label' label,q.snapshot->>'model' model,q.amount,u.actual,
(select json_agg(f) from refunds f where f.quote=q.id) refunds,
(select json_agg(f) from payouts f where f.quote=q.id) payouts,
(select json_agg(json_build_object('kind',kind,'state',state)) from outbox_jobs where quote=q.id) jobs
from api_requests r join quotes q on q.id=r.quote left join usage_records u on u.request=r.id;
