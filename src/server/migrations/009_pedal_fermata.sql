-- Sustain pedal and fermata in the per-attempt data (scoring stays version 2: both are additive).
--
-- 1. attempt_notes.fermata_held: for notes with a fermata that were played, whether they sounded long enough
--    (about 1.5x the written value); NULL for every other note and for all rows recorded before.
-- 2. attempt_pedals: one row per written pedal mark of a play-mode run in which the pedal was evaluated
--    (kind 'span': ok | late | early | missing), and one per stretch without a mark in which the pedal stayed
--    down (kind 'blur', judgment 'blurred' – a hint only). `counted` says whether the pedal counted towards clean.

ALTER TABLE attempt_notes ADD COLUMN fermata_held boolean;

CREATE TABLE attempt_pedals (
  attempt_id      bigint NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  seq             integer NOT NULL,
  -- denormalised from attempts like attempt_notes
  user_id         text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score_id        text NOT NULL,
  day             date NOT NULL,
  mode            text NOT NULL CHECK (mode IN ('learn', 'play')),
  kind            text NOT NULL CHECK (kind IN ('span', 'blur')),
  -- played and written measure of the start, 0-based
  measure         integer NOT NULL,
  written_measure integer NOT NULL,
  -- score beats (played, expanded sequence)
  start_beat      real NOT NULL,
  end_beat        real NOT NULL,
  -- the mark starts where the previous one ends: a pedal change
  change          boolean NOT NULL DEFAULT false,
  judgment        text NOT NULL CHECK (judgment IN ('ok', 'late', 'early', 'missing', 'blurred')),
  -- pedal down relative to the written start (+ = after the attack); for blurs: ms held down without a mark
  dev_ms          real,
  counted         boolean NOT NULL,
  PRIMARY KEY (attempt_id, seq)
);
CREATE INDEX attempt_pedals_user_day ON attempt_pedals (user_id, day);
CREATE INDEX attempt_pedals_user_score ON attempt_pedals (user_id, score_id, day);
