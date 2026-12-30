-- 004_embedding_model.sql: which model, at which version, made each vector.
-- Vectors of different models, or versions, cannot be compared.
BEGIN;

ALTER TABLE chunks ADD COLUMN IF NOT EXISTS embedding_model TEXT;

-- Until now the project had only this model, and it has had no other version since February 2024.
UPDATE chunks SET embedding_model = 'BAAI/bge-small-en-v1.5@5c38ec7c405e'
WHERE embedding IS NOT NULL AND embedding_model IS NULL;

-- No vector without its model.
ALTER TABLE chunks DROP CONSTRAINT IF EXISTS chunks_embedding_has_model;
ALTER TABLE chunks ADD CONSTRAINT chunks_embedding_has_model
    CHECK ((embedding IS NULL) = (embedding_model IS NULL));

-- Every search asks for the smallest and the largest value, which this index answers at once.
CREATE INDEX IF NOT EXISTS chunks_embedding_model_idx ON chunks (embedding_model);

COMMIT;
