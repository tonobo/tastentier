-- Echo runs ("Vor- und Nachspielen"): the app plays a chunk, the learner plays it back, chunk by chunk, then the
-- whole selection once. A practice record of its own kind, deliberately not an attempt: nothing that reads
-- attempts (tempo ladder, stars, clean streaks, passages, the learner model, the plan, the teacher's statistics)
-- sees these rows. Practice time goes to practice_days like any other practice (a completed run also makes the day
-- a practice day). Additive only.
CREATE TABLE IF NOT EXISTS echo_runs (
  id            bigserial PRIMARY KEY,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id     uuid NOT NULL,
  score_id      text NOT NULL,
  hands         text NOT NULL CHECK (hands IN ('both', 'R', 'L')),
  from_measure  integer NOT NULL,
  to_measure    integer NOT NULL,
  chunk_bars    integer NOT NULL,
  tempo_pct     integer NOT NULL,
  bpm           real NOT NULL,
  duration_ms   integer NOT NULL,
  day           date NOT NULL,
  -- the run reached its end (an echo run stopped early still counts its time, not as a finished session)
  completed     boolean NOT NULL,
  -- per chunk: measures, turns played, last turn right
  chunks        jsonb NOT NULL,
  -- the final pass over the whole selection as the server scored it (null: not reached, or only one chunk)
  final_right   boolean,
  final_result  jsonb,
  final_events  jsonb,
  latency_ms    real,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, client_id)
);
CREATE INDEX IF NOT EXISTS echo_runs_user_score ON echo_runs (user_id, score_id, created_at DESC);
