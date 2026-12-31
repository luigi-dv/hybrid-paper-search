-- 008_passages.sql: the full text in pieces that are small enough to search.
-- Apart from `chunks`, which holds the abstract of every paper: only open papers have passages.
-- `npm run embed` fills both tables. To try another size: delete all passages and run it again.
BEGIN;

CREATE TABLE IF NOT EXISTS passages (
    id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    -- The section or caption it was cut from, which also has its name and its place on the page.
    part_id BIGINT NOT NULL REFERENCES paper_parts (id) ON DELETE CASCADE,
    position INT NOT NULL, -- in reading order, inside the part
    content TEXT NOT NULL,
    UNIQUE (part_id, position)
);

-- Like `chunk_vectors`: vectors of several models side by side, and one HNSW index for each, made by the app.
CREATE TABLE IF NOT EXISTS passage_vectors (
    passage_id BIGINT NOT NULL REFERENCES passages (id) ON DELETE CASCADE,
    model TEXT NOT NULL REFERENCES embedding_models (model),
    embedding vector NOT NULL,
    PRIMARY KEY (model, passage_id)
);

COMMIT;
