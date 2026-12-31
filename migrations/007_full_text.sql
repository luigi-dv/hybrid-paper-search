-- 007_full_text.sql: the full text of papers with an open license, by section, with the captions.
-- Search uses it in smaller pieces, see 008_passages.sql.
BEGIN;

-- One row for each paper we tried, so that a paper without a page is not asked for every time.
CREATE TABLE IF NOT EXISTS full_texts (
    document_id BIGINT PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    -- no_page: arXiv has no web version. not_open: the page itself shows another license.
    -- unreadable: the page has no text that we can find.
    status TEXT NOT NULL CHECK (status IN ('stored', 'no_page', 'not_open', 'unreadable')),
    -- What the page says about itself, for the credit: the version of the paper and its license.
    version INT,
    license TEXT,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (status <> 'stored' OR (version IS NOT NULL AND license IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS paper_parts (
    id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    document_id BIGINT NOT NULL REFERENCES full_texts (document_id) ON DELETE CASCADE,
    position INT NOT NULL, -- in reading order
    kind TEXT NOT NULL CHECK (kind IN ('section', 'caption')),
    label TEXT, -- how the paper calls it: "Section 4.2", "Figure 3". NULL when it has no number.
    heading TEXT NOT NULL, -- "Results > Ablation". For a caption, the section it is in.
    anchor TEXT, -- where it is on the page: arxiv.org/html/<id>v<version>#<anchor>
    content TEXT NOT NULL, -- paragraphs with an empty line between them
    UNIQUE (document_id, position)
);

COMMIT;
