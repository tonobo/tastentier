-- The page the learner was on when they wrote a chat message (the floating chat sends it along): route, kind of
-- page and its state, already cut to size by the server. The run puts it in front of the message for the teacher.
-- Additive: a nullable column, nothing existing changes.

ALTER TABLE chat_runs ADD COLUMN IF NOT EXISTS page_context jsonb;
