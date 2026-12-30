-- 005_chunk_vectors.sql: vectors of several models side by side, one of them active.
-- The index of each model is created by the app, because its size is part of the index.
BEGIN;

CREATE TABLE IF NOT EXISTS embedding_models (
    model TEXT PRIMARY KEY, -- with its version, e.g. BAAI/bge-small-en-v1.5@5c38ec7c405e
    dimensions INT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT false
);
-- Searches and new papers use the active model. There can be only one.
CREATE UNIQUE INDEX IF NOT EXISTS embedding_models_one_active ON embedding_models (active) WHERE active;

CREATE TABLE IF NOT EXISTS chunk_vectors (
    chunk_id BIGINT NOT NULL REFERENCES chunks (id) ON DELETE CASCADE,
    model TEXT NOT NULL REFERENCES embedding_models (model),
    embedding vector NOT NULL, -- no size here: each model has its own
    PRIMARY KEY (model, chunk_id)
);

-- Copy what is stored. The old columns stay for now, but nothing uses them any more.
INSERT INTO embedding_models (model, dimensions, active)
SELECT embedding_model, vector_dims(min(embedding::text)::vector), true
FROM chunks WHERE embedding IS NOT NULL GROUP BY embedding_model
ON CONFLICT DO NOTHING;

INSERT INTO chunk_vectors (chunk_id, model, embedding)
SELECT id, embedding_model, embedding FROM chunks WHERE embedding IS NOT NULL
ON CONFLICT DO NOTHING;

COMMIT;
