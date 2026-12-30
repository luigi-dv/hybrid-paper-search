-- 002_submissions.sql: papers that a user asked us to add.
--
-- Only for papers we do not have. Once a paper is in `documents`, that is the answer.
-- No user is stored: there is no login yet, and an address would be personal data.
CREATE TABLE IF NOT EXISTS submissions (
    arxiv_id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('queued', 'not_found')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
