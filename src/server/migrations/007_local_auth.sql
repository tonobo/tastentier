-- AUTH_MODE=local: accounts with a password and server-side sessions.
-- The practice data stays in `users` under the id `local:<local_users.id>`.
CREATE TABLE local_users (
  id                  uuid PRIMARY KEY,
  username            text NOT NULL,
  password_hash       text NOT NULL,
  is_admin            boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  password_changed_at timestamptz NOT NULL DEFAULT now()
);
-- user names are unique regardless of case
CREATE UNIQUE INDEX local_users_username ON local_users (lower(username));

CREATE TABLE local_sessions (
  -- SHA-256 (hex) of the random token in the cookie; the token itself is never stored
  token_hash   text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES local_users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX local_sessions_user ON local_sessions (user_id);
CREATE INDEX local_sessions_expires ON local_sessions (expires_at);
