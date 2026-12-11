-- Change log of the teacher: one row per change a writing teacher tool made for the learner (daily plan, directive,
-- lifted directive, exercise, note, milestone), with the state before and after, so that the chat can show a
-- "change" card and the learner can undo it (POST /api/teacher/changes/:id/undo). Additive: nothing existing changes.
--
--   kind     plan | directive | revoke | exercise | note_add | note_update | milestone
--   target   what the change is about: the day of the plan, the directive id, the score id, the note id, the milestone id
--   before   state before the change (jsonb, shape per kind; null when there was nothing)
--   after    state right after the change; an undo is refused when the current state no longer matches it
--   undoable false for changes that are recorded but cannot be taken back (milestones)
--   undone_at set once by the undo; undoing again is a no-op

CREATE TABLE teacher_changes (
  id         bigserial PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool       text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('plan', 'directive', 'revoke', 'exercise', 'note_add', 'note_update', 'milestone')),
  target     text NOT NULL,
  summary    text NOT NULL,
  before     jsonb,
  after      jsonb,
  undoable   boolean NOT NULL,
  -- background job the change was made in (null: chat)
  job_id     text,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at  timestamptz
);
CREATE INDEX teacher_changes_user ON teacher_changes (user_id, created_at DESC);
