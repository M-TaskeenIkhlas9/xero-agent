-- Run once in Supabase > SQL editor. Holds the Xero login so GitHub Actions can refresh it each week.
create table if not exists xero_tokens (
  id text primary key,
  token jsonb not null,
  updated_at timestamptz not null default now()
);

-- Only the service key (used by this app) may read or write tokens.
alter table xero_tokens enable row level security;
