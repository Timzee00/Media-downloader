-- Additive OAuth bridge for TIMA. Existing Clipora users, profiles and billing data are untouched.
CREATE TABLE IF NOT EXISTS public.clipora_tima_authorization_codes (
  code_hash CHAR(64) PRIMARY KEY,
  state_hash CHAR(64) NOT NULL UNIQUE,
  client_id VARCHAR(80) NOT NULL,
  auth_user_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scopes TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS clipora_tima_auth_codes_expiry_idx
  ON public.clipora_tima_authorization_codes(expires_at);

CREATE TABLE IF NOT EXISTS public.clipora_tima_tokens (
  access_token_hash CHAR(64) PRIMARY KEY,
  refresh_token_hash CHAR(64) NOT NULL UNIQUE,
  client_id VARCHAR(80) NOT NULL,
  auth_user_id TEXT NOT NULL,
  scopes TEXT NOT NULL,
  access_expires_at TIMESTAMPTZ NOT NULL,
  refresh_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS clipora_tima_tokens_user_idx
  ON public.clipora_tima_tokens(client_id, auth_user_id, revoked_at);
CREATE INDEX IF NOT EXISTS clipora_tima_tokens_expiry_idx
  ON public.clipora_tima_tokens(access_expires_at, refresh_expires_at);
