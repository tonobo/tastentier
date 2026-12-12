-- Bounded chat data. Purely additive: two nullable columns and an index; no existing row is changed or removed.
--
-- - teacher_sdk_entries.thread_id: the thread a transcript line belongs to. Written by the session store from now
--   on, so that deleting a thread deletes its transcripts, also those of an earlier SDK session of the thread (after
--   a session that could not be resumed). Rows from before stay NULL; they are found by chat_threads.sdk_session_id.
-- - chat_threads.continued_from: the chat a new one was started from ("Neuen Chat beginnen"); its gist goes to the
--   teacher with the first message of the new chat.
--
-- The retention itself (ChatRuns.prune) deletes archived threads 30 days after they were archived – counted from
-- when this migration ran at the earliest, so that chats archived before stay for another 30 days.

ALTER TABLE teacher_sdk_entries ADD COLUMN IF NOT EXISTS thread_id uuid REFERENCES chat_threads(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS teacher_sdk_entries_thread ON teacher_sdk_entries (thread_id) WHERE thread_id IS NOT NULL;

ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS continued_from uuid REFERENCES chat_threads(id) ON DELETE SET NULL;
