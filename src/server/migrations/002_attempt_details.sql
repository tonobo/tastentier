-- Package C: scoring version 2, per-note attempt data, honest progress rules.
--
-- 1. Attempt-level details and one queryable row per expected note (and per wrong key) of every attempt.
-- 2. Lessons remember that their text was opened; plans carry explanatory notes; the weekly goal is stored per week.
-- 3. Reset of everything whose meaning changed (stars, ladder, review state, star-based lesson completion and
--    milestones). Users, settings, teacher notes, chat, custom scores, practice days and the old attempts stay.

ALTER TABLE attempts
  ADD COLUMN scoring_version integer NOT NULL DEFAULT 1,
  ADD COLUMN finished        boolean NOT NULL DEFAULT true,
  -- loops and single hands: "<hands>|<from>-<to>", NULL for full runs
  ADD COLUMN passage         text,
  -- tempo of the score at 100 % (quarter notes per minute); bpm is the tempo actually played
  ADD COLUMN target_bpm      real,
  -- input latency that was subtracted from the event times
  ADD COLUMN latency_ms      real,
  -- { noteNames, keyHighlight, metronome, hintsShown, hintDelayMs }
  ADD COLUMN aids            jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN hints_shown     integer,
  -- mean spread of chord onsets
  ADD COLUMN chord_spread_ms real,
  -- timing bias (mean signed error, + = late) and spread (standard deviation) per hand
  ADD COLUMN bias_r_ms       real,
  ADD COLUMN spread_r_ms     real,
  ADD COLUMN bias_l_ms       real,
  ADD COLUMN spread_l_ms     real;

-- attempts recorded before this migration were scored with version 1 and are never re-scored
ALTER TABLE attempts ALTER COLUMN scoring_version SET DEFAULT 2;
CREATE INDEX attempts_user_day ON attempts (user_id, day);

CREATE TABLE attempt_notes (
  attempt_id     bigint NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  seq            integer NOT NULL,
  -- denormalised from attempts so that the usual questions need no join
  user_id        text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score_id       text NOT NULL,
  day            date NOT NULL,
  mode           text NOT NULL CHECK (mode IN ('learn', 'play')),
  -- 'expected': a note of the score; 'extra': a key that was struck without belonging there
  kind           text NOT NULL CHECK (kind IN ('expected', 'extra')),
  -- index into score.notes (NULL for extras that replaced nothing)
  note_idx       integer,
  -- 0-based measure, 1-based position inside the measure in quarter notes
  measure        integer NOT NULL,
  beat           real,
  hand           text CHECK (hand IN ('R', 'L')),
  -- expected pitch; for extras the key that was struck
  pitch          integer NOT NULL,
  -- keys struck instead of / before the expected one
  played_pitches integer[] NOT NULL DEFAULT '{}',
  -- play: perfekt | gut | ok | verpasst; learn: done | trouble; extras: NULL
  judgment       text,
  -- signed onset deviation (+ = late); NULL when the note was not played
  onset_dev_ms   real,
  -- held duration relative to the written duration
  duration_ratio real,
  velocity       integer,
  -- neighbour | octave | accidental | other | missed | early | late (expected notes); extra | ghost (plus the four classes) for extras
  error_class    text,
  -- learn mode: the key marking appeared for this note
  hint_shown     boolean NOT NULL DEFAULT false,
  -- learn mode: wrong keys before the right one, and the time the grip took
  wrong_presses  integer NOT NULL DEFAULT 0,
  response_ms    integer,
  PRIMARY KEY (attempt_id, seq)
);
CREATE INDEX attempt_notes_user_score ON attempt_notes (user_id, score_id, day);
CREATE INDEX attempt_notes_user_day ON attempt_notes (user_id, day);

ALTER TABLE lesson_progress ADD COLUMN opened_at timestamptz;
ALTER TABLE daily_plans ADD COLUMN notes jsonb NOT NULL DEFAULT '[]';

-- the weekly goal that was valid in a week (week = its Monday); later changes do not rewrite the past
CREATE TABLE week_goals (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week    date NOT NULL,
  goal    integer NOT NULL,
  PRIMARY KEY (user_id, week)
);

-- ---------------------------------------------------------------- reset of changed semantics
-- Stars, ladder position and review schedule were earned under the old rules (ladder jumps, one lucky run for
-- three stars, stars with lights on). They start again; the attempts themselves remain as history (version 1).
DELETE FROM piece_progress;

-- Lessons completed themselves through those stars; lessons already opened stay marked as read.
UPDATE lesson_progress SET opened_at = COALESCE(opened_at, completed_at, now()), completed_at = NULL;

-- Milestones that rest on stars, ladder or lesson completion are earned again under the new rules.
DELETE FROM milestones
 WHERE source = 'auto'
   AND milestone_id IN ('erster-stern', 'erster-sauberer-durchlauf', 'beide-haende', 'zieltempo', 'tempo-leiter', 'erstes-akkordlied',
                        'drei-akkorde', 'c-dur-tonleiter', 'c-dur-2-oktaven', 'fuenf-stuecke', 'zehn-stuecke', 'boss', 'grundlagen', 'drei-monate');

-- Automatic plans from the old generator are rebuilt on the next visit; teacher plans stay.
DELETE FROM daily_plans WHERE source = 'auto' AND day >= current_date - 1;
