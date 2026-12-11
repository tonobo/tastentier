-- Teacher chat as an agent harness: threads, detached runs with persisted events, and the Agent SDK's session
-- transcripts in Postgres. Purely additive: existing chat_messages keep their rows and their meaning; they are put
-- into one thread per user ("Bisheriger Verlauf" / "Earlier chat", localised on read via `legacy`).

-- A conversation. `title` NULL: not named yet (the app shows the default title in the learner's language).
CREATE TABLE chat_threads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           text,
  -- the title was set by the learner (no automatic title any more)
  title_manual    boolean NOT NULL DEFAULT false,
  -- the thread holds the messages from before threads existed
  legacy          boolean NOT NULL DEFAULT false,
  archived_at     timestamptz,
  -- Agent SDK session of the thread (resumed from teacher_sdk_entries); set by the first run
  sdk_session_id  uuid,
  -- when the teacher last finished an answer in this thread ("what changed since" for the next run)
  last_answer_at  timestamptz,
  -- model and effort the learner chose for the thread (NULL = the default, see GET /teacher/models)
  model           text,
  effort          text CHECK (effort IN ('low', 'medium', 'high')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_threads_user ON chat_threads (user_id, updated_at DESC);

ALTER TABLE chat_messages
  ADD COLUMN thread_id uuid REFERENCES chat_threads(id) ON DELETE CASCADE,
  -- assistant messages: the structured answer (ChatBlock[]); [] for user messages and for rows from before 010
  ADD COLUMN blocks    jsonb NOT NULL DEFAULT '[]',
  -- assistant messages: the learner message they answer. A message sent while the teacher was still answering is
  -- stored before that answer; the thread is ordered by (coalesce(reply_to, id), id) so every answer follows its
  -- question. NULL for rows from before 010 (they alternate already).
  ADD COLUMN reply_to  bigint REFERENCES chat_messages(id) ON DELETE SET NULL,
  -- assistant messages: the model that wrote the answer
  ADD COLUMN model     text;
CREATE INDEX chat_messages_thread ON chat_messages (thread_id, id);

-- One learner message = one run of the agent. Runs do not depend on an HTTP request: a run is queued, a process
-- that holds the learner's lock (userLock.ts) claims it and keeps `heartbeat_at` fresh while it works; a run whose
-- heartbeat stopped (crashed or redeployed process) is closed as an error by any other process.
CREATE TABLE chat_runs (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id            uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  user_message_id      bigint NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  assistant_message_id bigint REFERENCES chat_messages(id) ON DELETE SET NULL,
  kind                 text NOT NULL CHECK (kind IN ('chat', 'evaluation', 'weekly')),
  status               text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'error', 'stopped')),
  -- the learner's local day and language when the message was sent
  day                  date NOT NULL,
  lang                 text NOT NULL,
  owner                text,
  heartbeat_at         timestamptz,
  stop_requested       boolean NOT NULL DEFAULT false,
  -- model and effort the run used (set when it starts)
  model                text,
  effort               text,
  error_code           text,
  error                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  started_at           timestamptz,
  finished_at          timestamptz
);
CREATE INDEX chat_runs_user_active ON chat_runs (user_id, created_at) WHERE status IN ('queued', 'running');
CREATE INDEX chat_runs_thread ON chat_runs (thread_id, created_at DESC);
CREATE INDEX chat_runs_user_message ON chat_runs (user_message_id);

-- Images the learner attached to a message. Uploaded first (message_id NULL), linked when the message is sent.
CREATE TABLE chat_attachments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id  uuid REFERENCES chat_threads(id) ON DELETE CASCADE,
  message_id bigint REFERENCES chat_messages(id) ON DELETE SET NULL,
  mime       text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  name       text NOT NULL,
  width      integer,
  height     integer,
  bytes      integer NOT NULL,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_attachments_message ON chat_attachments (message_id);
CREATE INDEX chat_attachments_user ON chat_attachments (user_id, created_at DESC);

-- The event stream of a run (RunEvent without seq/runId in `data`), replayable from any process.
CREATE TABLE chat_run_events (
  run_id     uuid NOT NULL REFERENCES chat_runs(id) ON DELETE CASCADE,
  seq        integer NOT NULL,
  type       text NOT NULL,
  data       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, seq)
);

-- SessionStore of the Agent SDK: the transcript lines of the teacher's sessions. `entry` is the JSON text of the
-- line (text, not jsonb: jsonb rejects \u0000 escapes and the SDK only needs JSON round-trips). Lines with a
-- uuid are stored once (the SDK retries and replays batches).
CREATE TABLE teacher_sdk_entries (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_key text NOT NULL,
  session_id  text NOT NULL,
  -- '' = the main transcript, else e.g. 'subagents/agent-…'
  subpath     text NOT NULL DEFAULT '',
  uuid        text,
  entry       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX teacher_sdk_entries_uuid ON teacher_sdk_entries (session_id, subpath, uuid) WHERE uuid IS NOT NULL;
CREATE INDEX teacher_sdk_entries_session ON teacher_sdk_entries (session_id, subpath, id);

-- Backfill: one thread per user with messages, holding all of them (rows are only linked, nothing is rewritten).
INSERT INTO chat_threads (user_id, legacy, created_at, updated_at, last_answer_at)
SELECT user_id, true, min(created_at), max(created_at), max(created_at) FILTER (WHERE role = 'assistant')
FROM chat_messages GROUP BY user_id;
UPDATE chat_messages m SET thread_id = t.id FROM chat_threads t WHERE t.user_id = m.user_id AND t.legacy AND m.thread_id IS NULL;
