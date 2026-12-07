-- Durable teacher jobs: a job lives in the database until it is done, so a crashed or redeployed process does
-- not leave it hanging, transient failures of the model are retried later, and with several replicas exactly
-- one process runs a job at a time (a lease that the running process keeps renewing).
--
--   queued  – created, waiting for its first run (locked_by/locked_until: reserved for the creating process)
--   running – a process runs it right now; once locked_until has passed, the process is presumed dead and any
--             process may take the job over (that counts as an attempt)
--   retry   – the model failed for a transient reason; runs again from next_run_at
--   done / failed – finished (failed: the model failed for good, the rules wrote the feedback)
ALTER TABLE teacher_jobs DROP CONSTRAINT IF EXISTS teacher_jobs_status_check;
ALTER TABLE teacher_jobs ADD CONSTRAINT teacher_jobs_status_check CHECK (status IN ('queued', 'running', 'retry', 'done', 'failed'));
ALTER TABLE teacher_jobs ALTER COLUMN status SET DEFAULT 'queued';
ALTER TABLE teacher_jobs
  -- runs started so far (a takeover after a crash counts as well)
  ADD COLUMN attempts     integer NOT NULL DEFAULT 0,
  ADD COLUMN next_run_at  timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN locked_by    text,
  ADD COLUMN locked_until timestamptz,
  -- when the last attempt failed (error_code/error describe it)
  ADD COLUMN error_at     timestamptz,
  -- everything needed to run the job again: the session, the Monday of the week, the checkpoint and its digest
  ADD COLUMN payload      jsonb NOT NULL DEFAULT '{}';

CREATE INDEX teacher_jobs_due ON teacher_jobs (next_run_at) WHERE status IN ('queued', 'running', 'retry');

-- Jobs that were left 'running' by a process before this migration cannot be run again (no payload):
-- close them as failed, they were invisible in the status after 15 minutes anyway.
UPDATE teacher_jobs SET status = 'failed', error_code = 'internal', error = 'interrupted (before durable jobs)', finished_at = now()
WHERE status = 'running';
UPDATE teacher_jobs SET error_at = finished_at WHERE status = 'failed' AND error_code IS NOT NULL;
