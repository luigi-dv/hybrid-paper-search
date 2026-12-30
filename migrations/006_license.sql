-- 006_license.sql: under which license each paper is published. It decides whether we may store its full text.
-- Existing rows stay empty until `npm run licenses`.
ALTER TABLE documents
    -- The address of the license, as arXiv gives it. NULL: not looked up yet. 'none': arXiv lists none.
    ADD COLUMN IF NOT EXISTS license TEXT;
