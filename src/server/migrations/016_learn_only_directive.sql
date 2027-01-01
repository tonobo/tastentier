-- New directive kind "learnOnly": the plan keeps a piece in learn mode (payload: scoreId).
ALTER TABLE teacher_directives DROP CONSTRAINT teacher_directives_kind_check;
ALTER TABLE teacher_directives ADD CONSTRAINT teacher_directives_kind_check
  CHECK (kind IN ('focus', 'pace', 'tempo', 'learnOnly', 'drill', 'pauseNew'));

-- Lesson 2 is now finished with the star from learn mode. Whoever opened it and has the star already gets it
-- completed here: a lesson only completes itself when it is opened for the first time or its piece is played.
UPDATE lesson_progress l SET completed_at = now()
FROM piece_progress p
WHERE l.lesson_id = 'u1-schwarze-tasten' AND l.opened_at IS NOT NULL AND l.completed_at IS NULL
  AND p.user_id = l.user_id AND p.score_id = 'u1-schwarze-tasten' AND (p.data->>'stars')::int >= 1;
