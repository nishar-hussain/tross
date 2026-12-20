alter table offers add column if not exists listing_intent text,
 add column if not exists listing_tx text,
 add column if not exists sign_until timestamptz;
create unique index if not exists listing_transaction on offers(listing_tx);
create index if not exists pending_listings on offers(sign_until) where status='SUBMITTED';
-- Previously published database-only offers need seller approval.
update offers set status='DRAFT' where listing_tx is null and status='ACTIVE' and revision is not null;
