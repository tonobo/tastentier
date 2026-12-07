-- Adaptive layer (package E+): learner model snapshots, directives that steer the plan,
-- feedback written by the teacher (or by the rule-based fallback), the log of background jobs
-- and the monthly checkpoint ("Standortbestimmung").

-- One snapshot per user and local day; the history feeds the trends on the progress page.
CREATE TABLE learner_profiles (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day         date NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  version     integer NOT NULL,
  profile     jsonb NOT NULL,
  UNIQUE (user_id, day)
);

-- Directives: explicit steering of the daily plan and of the exercise generators.
-- kind: focus | pace | tempo | drill | pauseNew; payload depends on the kind (see server/teacher/directives.ts).
-- expires_on is a local calendar day (inclusive): the server does not know the learner's time zone.
CREATE TABLE teacher_directives (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_on date NOT NULL,
  expires_on date NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('focus', 'pace', 'tempo', 'drill', 'pauseNew')),
  payload    jsonb NOT NULL DEFAULT '{}',
  reason     text NOT NULL,
  source     text NOT NULL CHECK (source IN ('teacher', 'rules')),
  -- replaced: a newer directive of the same kind and target took its place
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'replaced')),
  ended_at   timestamptz
);
CREATE INDEX teacher_directives_user ON teacher_directives (user_id, status, expires_on);

-- Background jobs of the teacher: one row per automatic run (also when the rules answered instead of the model).
CREATE TABLE teacher_jobs (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('session', 'week', 'checkpoint')),
  -- what the job is about: session = first activity of the session, week = Monday, checkpoint = its id
  job_key     text NOT NULL,
  day         date NOT NULL,
  trigger     text NOT NULL DEFAULT 'auto',
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  -- who wrote the feedback in the end: the model or the rules
  source      text CHECK (source IN ('teacher', 'auto')),
  error_code  text,
  error       text,
  turns       integer,
  cost_usd    real,
  tools       jsonb NOT NULL DEFAULT '[]',
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (user_id, kind, job_key)
);
CREATE INDEX teacher_jobs_user ON teacher_jobs (user_id, created_at DESC);

CREATE TABLE teacher_feedback (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('session', 'week', 'checkpoint')),
  -- teacher: written by the model; auto: rule-based from the learner model
  source     text NOT NULL CHECK (source IN ('teacher', 'auto')),
  day        date NOT NULL,
  job_id     bigint REFERENCES teacher_jobs(id) ON DELETE SET NULL,
  title      text NOT NULL,
  -- markdown
  body       text NOT NULL,
  -- [{ text, scoreId?, measures?: [from, to] (written, 1-based), hands? }]
  tips       jsonb NOT NULL DEFAULT '[]',
  -- something the data cannot show (posture, tension, motivation)
  question   text,
  -- the numbers the feedback was based on
  digest     jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at    timestamptz
);
CREATE INDEX teacher_feedback_user ON teacher_feedback (user_id, created_at DESC);

-- Monthly checkpoint: a short fixed test set whose results are compared with the previous one.
CREATE TABLE checkpoints (
  id           bigserial PRIMARY KEY,
  user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day          date NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  -- [{ kind: 'piece' | 'blattspiel' | 'noten', scoreId?, title }]
  tasks        jsonb NOT NULL,
  results      jsonb,
  completed_at timestamptz,
  feedback_id  bigint REFERENCES teacher_feedback(id) ON DELETE SET NULL
);
CREATE INDEX checkpoints_user ON checkpoints (user_id, started_at DESC);

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('chat', 'evaluation', 'weekly', 'checkpoint'));
