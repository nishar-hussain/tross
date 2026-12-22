create table if not exists verification_snapshots(
 run uuid primary key references verification_runs(id),
 credential uuid not null references credentials(id),
 revision int not null,
 model text not null,
 grade text not null check(grade in ('SERVICE_VERIFIED','CAPACITY_VERIFIED')),
 checks jsonb not null,
 score int check(score between 0 and 100),
 created timestamptz not null default now(),
 expires timestamptz not null
);
create index if not exists verification_snapshots_current on verification_snapshots(credential,revision,model,created desc);
alter table verification_snapshots alter column score drop not null;

alter table providers add column if not exists config_version integer not null default 1;
create table if not exists provider_config_versions(
 provider text references providers, version integer check(version>0),
 origin text not null, capabilities jsonb not null, reviewer uuid references users,
 evidence_ref text, created timestamptz default now(),primary key(provider,version));
insert into provider_config_versions(provider,version,origin,capabilities) values
('controlled-demo',1,'http://127.0.0.1:4197','{"category":"LLM","auth":"dedicated","operations":["GET /key","POST /chat/completions"],"pricing":"fixture","identity":"quota domain","balance":"sandbox quota","funding":"sandbox","isolation":true,"meter":"tokens","probeTokens":16}'),
('openrouter',1,'https://openrouter.ai/api/v1','{"category":"LLM","auth":"restricted bearer","operations":["GET /key","GET /models","POST /chat/completions"],"pricing":"catalogue","identity":"optional organization","balance":"unknown","funding":"unknown","isolation":false,"meter":"tokens","probeTokens":16}')
on conflict do nothing;
create table if not exists provider_submissions(
 id uuid primary key default gen_random_uuid(),requester uuid not null references users,
 name text not null,category text not null,docs text not null,pricing text not null,
 status text not null default 'PENDING' check(status in ('PENDING','DECLINED','REVIEWED')),
 reviewer uuid references users,reason text,created timestamptz default now(),reviewed timestamptz,
 unique(requester,docs),check(requester<>reviewer));
alter table authorization_reviews add column if not exists model text,add column if not exists revision int,
 add column if not exists funding_exception boolean default false,add column if not exists control_ref text,
 add column if not exists config_version int;
alter table verification_runs add column if not exists config_version int, add column if not exists policy_version int,
 add column if not exists idem text,add column if not exists lease_until timestamptz,
 add column if not exists dispatched timestamptz,add column if not exists charged numeric(38,0),
 add column if not exists budget numeric(38,0) check(budget>0),add column if not exists automatic boolean default false,
 add column if not exists consent_until timestamptz;
create unique index if not exists run_idem on verification_runs(credential,idem);
create unique index if not exists active_probe on verification_runs(credential,revision) where status in ('QUEUED','PROBING') and config_version is not null;
create table if not exists classified_outcomes(
 request uuid primary key references api_requests, seller uuid references users, model text not null,
 outcome text not null, created timestamptz default now());
create index if not exists recent_outcomes on classified_outcomes(seller,model,created desc);
create table if not exists integrity_incidents(
 id uuid primary key default gen_random_uuid(),offer uuid references offers, reason text not null,
 created timestamptz default now(),reviewer uuid references users,resolution text,resolved timestamptz);
create index if not exists unresolved_incidents on integrity_incidents(offer) where resolved is null;
alter table verification_snapshots drop constraint if exists verification_snapshots_grade_check;
alter table verification_snapshots add constraint verification_snapshots_grade_check check(grade in ('PENDING','SERVICE_VERIFIED','BALANCE_VERIFIED','CAPACITY_VERIFIED'));
create or replace function trust_immutable() returns trigger language plpgsql as $$
begin raise exception 'immutable verification record'; end $$;
drop trigger if exists protect_snapshot on verification_snapshots;
create trigger protect_snapshot before update or delete on verification_snapshots for each row execute function trust_immutable();
drop trigger if exists protect_config on provider_config_versions;
create trigger protect_config before update or delete on provider_config_versions for each row execute function trust_immutable();
update offers o set reason='REVERIFY_REQUIRED' from supply_pools p where o.pool=p.id and o.status='ACTIVE' and o.reason is null and not exists(select 1 from verification_runs r where r.credential=p.credential and r.model=o.model and r.revision=o.revision and r.config_version is not null);
create table if not exists probe_consents(
 id uuid primary key default gen_random_uuid(),credential uuid not null references credentials,
 revision int not null,model text not null,config_version int not null,policy_version int not null,
 per_check numeric(38,0) not null check(per_check>0),remaining numeric(38,0) not null check(remaining>=0),
 expires timestamptz not null,revoked timestamptz, due timestamptz not null);
create unique index if not exists one_monitor on probe_consents(credential,model) where revoked is null;
alter table verification_runs add column if not exists consent_id uuid references probe_consents,
 add column if not exists monitor numeric(38,0) default 0,add column if not exists inline_only boolean default false;
alter table provider_submissions add column if not exists artifact text, add column if not exists candidates jsonb,add column if not exists permission_ref text,add column if not exists meter text;
create table if not exists config_proposals(
 id uuid primary key default gen_random_uuid(),provider text not null references providers,
 base_version int not null,proposer uuid not null references users,reviewer uuid references users,
 max_probe int not null check(max_probe between 1 and 100000),evidence_ref text not null,
 created timestamptz default now(),approved timestamptz,check(proposer<>reviewer));
