-- Package D: trainers coupled to the curriculum, honest spaced repetition, per-item trainer data.

-- two new trainers: sight-reading and ear training
ALTER TABLE drill_sessions DROP CONSTRAINT IF EXISTS drill_sessions_kind_check;
ALTER TABLE drill_sessions ADD CONSTRAINT drill_sessions_kind_check CHECK (kind IN ('noten', 'rhythmus', 'intervalle', 'blattspiel', 'gehoer'));

-- One row per answered trainer item (a reading card, a tapped rhythm pattern, an interval question,
-- a sight-reading line, a melody played back by ear). The adaptive layer reads from here.
CREATE TABLE trainer_items (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  bigint NOT NULL REFERENCES drill_sessions(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('noten', 'rhythmus', 'intervalle', 'blattspiel', 'gehoer')),
  seq         integer NOT NULL,          -- position inside the session
  item_id     text NOT NULL,             -- card id, pattern signature, question id …
  item_group  text,                      -- statistics bucket, e.g. 'int:3', 'akk:G7', 'melodie:3', 'dur-moll'
  clef        text CHECK (clef IN ('treble', 'bass')),
  stage       integer,                   -- trainer stage / level the item belongs to
  correct     boolean NOT NULL,
  first_try   boolean,                   -- rhythm: pattern played for the first time
  expected    integer,                   -- MIDI pitch asked for (single-note items)
  answered    integer,                   -- MIDI pitch played instead (first wrong key)
  error_class text,                      -- octave | clef | neighbor | accidental | other
  rt_ms       integer,                   -- response time
  was_due     boolean,                   -- reading cards: was this a scheduled review?
  detail      jsonb NOT NULL DEFAULT '{}',
  day         date NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trainer_items_user_kind_time ON trainer_items (user_id, kind, at DESC);
CREATE INDEX trainer_items_user_item ON trainer_items (user_id, kind, item_id);
CREATE INDEX trainer_items_session ON trainer_items (session_id);

-- Per-note timing of the metronome-driven trainers (rhythm, sight-reading), scored by the play engine.
CREATE TABLE trainer_onsets (
  id         bigserial PRIMARY KEY,
  item_id    bigint NOT NULL REFERENCES trainer_items(id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL,
  idx        integer NOT NULL,           -- index of the note in the generated score
  beat       real NOT NULL,              -- start in quarter notes
  dur        real NOT NULL,              -- written length in quarter notes
  pitch      integer NOT NULL,
  hand       text NOT NULL,
  judgment   text NOT NULL,              -- perfekt | gut | ok | verpasst
  delta_ms   real,                       -- signed deviation (+ late); NULL = not played
  held_ratio real
);
CREATE INDEX trainer_onsets_item ON trainer_onsets (item_id);
CREATE INDEX trainer_onsets_user_kind ON trainer_onsets (user_id, kind);

-- One-time clean-up of the reading cards. The old scheduler multiplied the interval on every
-- repetition inside one round, so stored intervals (up to 120 days) say nothing about retention.
-- Nothing proves more than "seen on one day": cap at one day and let the new rules take over.
UPDATE srs_cards SET
  data = data || jsonb_build_object(
    'intervalDays', LEAST((data->>'intervalDays')::float8, 1),
    'reps', LEAST((data->>'reps')::int, CASE WHEN (data->>'intervalDays')::float8 >= 1 THEN 2 ELSE 1 END),
    'retained', 0,
    'due', to_char(LEAST(due, COALESCE((data->>'lastSeen')::timestamptz, now()) + interval '1 day') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ),
  due = LEAST(due, COALESCE((data->>'lastSeen')::timestamptz, now()) + interval '1 day');

-- The rhythm levels were reordered and extended (whole notes, rests after eighths, 3/4) and now
-- need three different patterns at first sight: start again from the first level.
UPDATE users SET stats = (stats - 'rhythmCleanAtLevel') || '{"rhythmLevel": 0, "rhythmCleanPatterns": []}'::jsonb WHERE stats ? 'rhythmLevel';
