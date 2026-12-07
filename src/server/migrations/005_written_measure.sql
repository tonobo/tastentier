-- Integration of the notation package (repeats) with the per-note attempt data.
--
-- A score with repeat signs is stored and played as the expanded sequence, so `attempt_notes.measure`
-- is the *played* measure (0-based). The learner and the teacher talk about the measure numbers that are
-- printed in the music: `written_measure` is that number (0-based as well). For scores without repeats
-- both are equal – which is true for every row recorded before this migration.

ALTER TABLE attempt_notes ADD COLUMN written_measure integer;
UPDATE attempt_notes SET written_measure = measure;
ALTER TABLE attempt_notes ALTER COLUMN written_measure SET NOT NULL;
