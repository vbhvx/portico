-- Portico control-plane schema. Forward-only. Ids are prefixed ULIDs stored as text.
CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------- identity
CREATE TABLE users (
  id text PRIMARY KEY,
  email citext NOT NULL UNIQUE,
  password_hash text,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated','pending_delete','deleted')),
  email_verified_at timestamptz,
  totp_secret_enc text,
  totp_enabled_at timestamptz,
  email_otp_enabled boolean NOT NULL DEFAULT false,
  preferences jsonb NOT NULL DEFAULT '{}',
  onboarding_step text NOT NULL DEFAULT 'profile',
  onboarding_done_at timestamptz,
  last_workspace_id text,
  locale text NOT NULL DEFAULT 'en',
  timezone text NOT NULL DEFAULT 'UTC',
  failed_login_count int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  deactivated_at timestamptz,
  delete_after timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  mfa_pending boolean NOT NULL DEFAULT false,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  reauth_at timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_id) WHERE revoked_at IS NULL;

CREATE TABLE email_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset','otp','email_change')),
  token_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_lookup ON email_tokens(purpose, token_hash);

CREATE TABLE recovery_codes (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz
);
CREATE INDEX recovery_codes_user ON recovery_codes(user_id);

CREATE TABLE oauth_accounts (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google','github')),
  provider_account_id text NOT NULL,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_account_id)
);

CREATE TABLE dev_mail (
  id text PRIMARY KEY,
  to_email text NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  link text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- plans and workspaces
CREATE TABLE plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  price_cents int NOT NULL,
  sort int NOT NULL,
  limits jsonb NOT NULL
);
INSERT INTO plans (id, name, price_cents, sort, limits) VALUES
  ('free',  'Free',  0,     1, '{"max_routes":3,"max_clients":5,"monthly_requests":100000,"log_retention_days":7,"rate_per_minute":600}'),
  ('team',  'Team',  4900,  2, '{"max_routes":25,"max_clients":50,"monthly_requests":5000000,"log_retention_days":30,"rate_per_minute":6000}'),
  ('scale', 'Scale', 19900, 3, '{"max_routes":250,"max_clients":1000,"monthly_requests":50000000,"log_retention_days":90,"rate_per_minute":60000}');

CREATE TABLE workspaces (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  name text NOT NULL,
  owner_id text NOT NULL REFERENCES users(id),
  plan_id text NOT NULL REFERENCES plans(id) DEFAULT 'free',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending_delete')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','admin','developer','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user ON workspace_members(user_id);

CREATE TABLE invitations (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email citext NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','developer','viewer')),
  token_hash text NOT NULL UNIQUE,
  invited_by text REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitations_pending ON invitations(workspace_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE environments (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name IN ('production','staging')),
  kind text NOT NULL CHECK (kind IN ('production','staging')),
  signing_key_enc text NOT NULL,
  public_key text NOT NULL,
  config_version bigint NOT NULL DEFAULT 0,
  on_limiter_failure text NOT NULL DEFAULT 'fail_open' CHECK (on_limiter_failure IN ('fail_open','fail_closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name)
);

-- ---------------------------------------------------------------- gateway configuration
CREATE TABLE upstreams (
  id text PRIMARY KEY,
  environment_id text NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  name text NOT NULL,
  base_url text NOT NULL,
  connect_timeout_ms int NOT NULL DEFAULT 3000 CHECK (connect_timeout_ms BETWEEN 100 AND 30000),
  tls_verify boolean NOT NULL DEFAULT true,
  health_path text,
  health_state text NOT NULL DEFAULT 'unknown' CHECK (health_state IN ('unknown','healthy','degraded','down')),
  health_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment_id, name)
);

CREATE TABLE routes (
  id text PRIMARY KEY,
  environment_id text NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  upstream_id text NOT NULL REFERENCES upstreams(id) ON DELETE RESTRICT,
  name text NOT NULL,
  host text,
  path_pattern text NOT NULL CHECK (path_pattern ~ '^/'),
  methods text[] NOT NULL,
  strip_prefix text,
  timeout_ms int NOT NULL DEFAULT 5000 CHECK (timeout_ms BETWEEN 100 AND 60000),
  required_scopes text[] NOT NULL DEFAULT '{}',
  auth_mode text NOT NULL DEFAULT 'either' CHECK (auth_mode IN ('key','token','either','none')),
  forward_auth boolean NOT NULL DEFAULT false,
  max_body_bytes int NOT NULL DEFAULT 1048576,
  enabled boolean NOT NULL DEFAULT true,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment_id, name)
);
CREATE UNIQUE INDEX routes_unique_pattern ON routes(environment_id, coalesce(host,''), path_pattern, methods);

CREATE TABLE clients (
  id text PRIMARY KEY,
  environment_id text NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  name text NOT NULL,
  plan_tier text NOT NULL DEFAULT 'standard' CHECK (plan_tier IN ('standard','premium','internal')),
  scopes text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment_id, name)
);

CREATE TABLE api_keys (
  id text PRIMARY KEY,
  client_id text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  prefix char(8) NOT NULL,
  secret_hash text NOT NULL,
  last4 text NOT NULL,
  label text,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  rotated_from text REFERENCES api_keys(id) ON DELETE SET NULL,
  grace_until timestamptz,
  last_used_at timestamptz
);
CREATE UNIQUE INDEX api_keys_prefix ON api_keys(prefix);
CREATE INDEX api_keys_client ON api_keys(client_id);

CREATE TABLE rate_limit_policies (
  id text PRIMARY KEY,
  environment_id text NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('client','route','client_route','default')),
  client_id text REFERENCES clients(id) ON DELETE CASCADE,
  route_id text REFERENCES routes(id) ON DELETE CASCADE,
  limit_count int NOT NULL CHECK (limit_count > 0),
  window_seconds int NOT NULL CHECK (window_seconds BETWEEN 1 AND 86400),
  burst int CHECK (burst IS NULL OR burst >= limit_count),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'default' AND client_id IS NULL AND route_id IS NULL)
      OR (scope = 'client' AND client_id IS NOT NULL AND route_id IS NULL)
      OR (scope = 'route' AND client_id IS NULL AND route_id IS NOT NULL)
      OR (scope = 'client_route' AND client_id IS NOT NULL AND route_id IS NOT NULL))
);
CREATE UNIQUE INDEX rate_policy_target ON rate_limit_policies(environment_id, scope, coalesce(client_id,''), coalesce(route_id,''));

CREATE TABLE quota_policies (
  id text PRIMARY KEY,
  environment_id text NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  client_id text REFERENCES clients(id) ON DELETE CASCADE,
  route_id text REFERENCES routes(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('day','month')),
  max_requests bigint NOT NULL CHECK (max_requests > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX quota_policy_target ON quota_policies(environment_id, coalesce(client_id,''), coalesce(route_id,''), period);

CREATE TABLE config_versions (
  seq bigserial PRIMARY KEY,
  environment_id text NOT NULL, -- no FK: a tombstone version outlives the environment so gateways can unload it
  version bigint NOT NULL,
  snapshot jsonb NOT NULL,
  checksum text NOT NULL,
  reason text,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment_id, version)
);

CREATE TABLE gateway_nodes (
  id text PRIMARY KEY,
  name text NOT NULL,
  last_heartbeat_at timestamptz NOT NULL DEFAULT now(),
  applied jsonb NOT NULL DEFAULT '{}',
  dropped_events bigint NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------- traffic
-- Plain table in this build; the design calls for daily partitions (see docs/ADR-0006).
CREATE TABLE request_events (
  id text PRIMARY KEY,
  seq bigserial NOT NULL,
  ts timestamptz NOT NULL,
  request_id text NOT NULL,
  environment_id text NOT NULL,
  route_id text,
  client_id text,
  key_id text,
  method text NOT NULL,
  path_template text NOT NULL,
  status int NOT NULL,
  decision text NOT NULL CHECK (decision IN ('allowed','blocked','error')),
  reason text,
  detail jsonb,
  latency_ms int NOT NULL,
  upstream_ms int,
  bytes_in bigint NOT NULL DEFAULT 0,
  bytes_out bigint NOT NULL DEFAULT 0,
  ip_hash text
);
CREATE INDEX request_events_seq ON request_events(environment_id, seq);
CREATE INDEX request_events_env_ts ON request_events(environment_id, ts DESC, id DESC);
CREATE INDEX request_events_client_ts ON request_events(environment_id, client_id, ts DESC);
CREATE INDEX request_events_route_ts ON request_events(environment_id, route_id, ts DESC);

-- ---------------------------------------------------------------- governance, messaging, billing
CREATE TABLE audit_logs (
  id text PRIMARY KEY,
  workspace_id text,
  actor_user_id text,
  actor_label text,
  action text NOT NULL,
  target_type text,
  target_id text,
  diff jsonb,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_ws_created ON audit_logs(workspace_id, created_at DESC);
CREATE INDEX audit_actor ON audit_logs(actor_user_id, created_at DESC);

CREATE TABLE notifications (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id text,
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  href text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user ON notifications(user_id, created_at DESC);
CREATE UNIQUE INDEX notifications_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE threads (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id text,
  subject text NOT NULL,
  category text NOT NULL DEFAULT 'question',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX threads_user ON threads(user_id, updated_at DESC);

CREATE TABLE messages (
  id text PRIMARY KEY,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  author text NOT NULL CHECK (author IN ('user','support')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_thread ON messages(thread_id, created_at);

CREATE TABLE subscriptions (
  id text PRIMARY KEY,
  workspace_id text NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES plans(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','canceling','canceled')),
  pending_plan_id text REFERENCES plans(id),
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL,
  simulated boolean NOT NULL DEFAULT true
);

CREATE TABLE payment_methods (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  brand text NOT NULL,
  last4 text NOT NULL,
  exp_month int NOT NULL,
  exp_year int NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invoices (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  number text NOT NULL,
  plan_id text NOT NULL,
  amount_cents int NOT NULL,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','void')),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  simulated boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE management_tokens (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix char(8) NOT NULL UNIQUE,
  token_hash text NOT NULL,
  last4 text NOT NULL,
  scopes text[] NOT NULL,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);

CREATE TABLE idempotency_keys (
  workspace_id text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  status int NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, key)
);

