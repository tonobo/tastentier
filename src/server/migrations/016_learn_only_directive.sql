-- New directive kind "learnOnly": the plan keeps a piece in learn mode (payload: scoreId).
ALTER TABLE teacher_directives DROP CONSTRAINT teacher_directives_kind_check;
ALTER TABLE teacher_directives ADD CONSTRAINT teacher_directives_kind_check
  CHECK (kind IN ('focus', 'pace', 'tempo', 'learnOnly', 'drill', 'pauseNew'));
