CREATE TABLE users (
  id           text PRIMARY KEY,
  display_name text NOT NULL DEFAULT '',
  settings     jsonb NOT NULL DEFAULT '{}',
  stats        jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE attempts (
  id            bigserial PRIMARY KEY,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id     uuid NOT NULL,
  score_id      text NOT NULL,
  mode          text NOT NULL CHECK (mode IN ('learn', 'play')),
  hands         text NOT NULL CHECK (hands IN ('both', 'R', 'L')),
  from_measure  integer NOT NULL,
  to_measure    integer NOT NULL,
  full_run      boolean NOT NULL,
  tempo_pct     integer NOT NULL,
  bpm           real NOT NULL,
  clean         boolean NOT NULL,
  accuracy      real,
  timing_score  real,
  duration_ms   integer NOT NULL,
  day           date NOT NULL,
  result        jsonb NOT NULL,
  events        jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, client_id)
);
CREATE INDEX attempts_user_score ON attempts (user_id, score_id, created_at DESC);
CREATE INDEX attempts_user_time ON attempts (user_id, created_at DESC);

CREATE TABLE piece_progress (
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score_id   text NOT NULL,
  data       jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, score_id)
);

CREATE TABLE lesson_progress (
  user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id    text NOT NULL,
  completed_at timestamptz,
  checklist    jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE srs_cards (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id text NOT NULL,
  data    jsonb NOT NULL,
  due     timestamptz NOT NULL,
  PRIMARY KEY (user_id, card_id)
);

CREATE TABLE drill_sessions (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('noten', 'rhythmus', 'intervalle')),
  day         date NOT NULL,
  duration_ms integer NOT NULL,
  total       integer NOT NULL,
  correct     integer NOT NULL,
  avg_rt_ms   integer,
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, client_id)
);
CREATE INDEX drill_sessions_user_time ON drill_sessions (user_id, kind, created_at DESC);

CREATE TABLE practice_days (
  user_id  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      date NOT NULL,
  seconds  integer NOT NULL DEFAULT 0,
  sessions integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE daily_plans (
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        date NOT NULL,
  source     text NOT NULL CHECK (source IN ('auto', 'teacher')),
  message    text NOT NULL DEFAULT '',
  items      jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE milestones (
  user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  milestone_id text NOT NULL,
  source       text NOT NULL DEFAULT 'auto',
  note         text,
  awarded_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, milestone_id)
);

CREATE TABLE teacher_notes (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic      text NOT NULL,
  content    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX teacher_notes_user ON teacher_notes (user_id, updated_at DESC);

CREATE TABLE chat_messages (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('user', 'assistant')),
  kind       text NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'evaluation', 'weekly')),
  content    text NOT NULL,
  tools      jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_user ON chat_messages (user_id, id DESC);

CREATE TABLE custom_scores (
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         text NOT NULL,
  title      text NOT NULL,
  source     text NOT NULL,
  score      jsonb NOT NULL,
  origin     text NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'teacher')),
  note       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);
