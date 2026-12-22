insert into providers(id,registry_config) values
('elevenlabs','{"host":"api.elevenlabs.io","isolated":false}') on conflict do nothing;
insert into provider_config_versions(provider,version,origin,capabilities) values
('elevenlabs',1,'https://api.elevenlabs.io/v1','{"category":"Audio","auth":"xi-api-key","operations":["GET /user/subscription","GET /models","POST /text-to-speech/JBFqnCBsd6RMkjVDRZzb"],"model":"eleven_multilingual_v2","pricing":"https://elevenlabs.io/pricing/api","atomicPerCharacter":800,"identity":"unknown","balance":"shared subscription","funding":"unknown","isolation":false,"meter":"characters","maxProbeAtomic":10000}')
on conflict do nothing;
alter table authorization_reviews add column if not exists subscription_tier text;
