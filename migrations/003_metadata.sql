-- 003_metadata.sql: more of what arXiv knows about a paper, for filters and results.
-- Existing rows stay empty until `npm run backfill`.
BEGIN;

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS categories TEXT[] NOT NULL DEFAULT '{}', -- the main one first
    ADD COLUMN IF NOT EXISTS updated_date DATE,
    ADD COLUMN IF NOT EXISTS doi TEXT,
    ADD COLUMN IF NOT EXISTS journal_ref TEXT,
    -- Every word of every author name, lowercase and without accents. Filled by the app,
    -- so that a name in a search is prepared in exactly the same way.
    ADD COLUMN IF NOT EXISTS author_words TEXT[] NOT NULL DEFAULT '{}';

-- GIN on an array answers "contains all of these".
CREATE INDEX IF NOT EXISTS documents_categories_idx ON documents USING GIN (categories);
CREATE INDEX IF NOT EXISTS documents_author_words_idx ON documents USING GIN (author_words);
CREATE INDEX IF NOT EXISTS documents_published_idx ON documents (published_date);

COMMIT;
