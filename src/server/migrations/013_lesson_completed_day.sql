-- The learner's local calendar day on which a lesson was completed (the day the client sent, like attempts and
-- practice days). Rows from before this column fall back to completed_at in APP_TIMEZONE when read.
ALTER TABLE lesson_progress ADD COLUMN IF NOT EXISTS completed_day date;
