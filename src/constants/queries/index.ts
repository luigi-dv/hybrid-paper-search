import { createHash } from "node:crypto";

import pg from "pg";

export const INSERT_DOCUMENT_SQL = `
    INSERT INTO documents (
        arxiv_id,
        title,
        authors,
        published_date,
        categories,
        updated_date,
        doi,
        journal_ref,
        author_words
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (arxiv_id) DO NOTHING
    RETURNING id;
`;

export const INSERT_CHUNK_SQL = `
    INSERT INTO chunks (
        document_id,
        content,
        position
    )
    VALUES ($1, $2, 0)
    RETURNING id;
`;

export const INSERT_VECTOR_SQL = `
    INSERT INTO chunk_vectors (chunk_id, model, embedding)
    VALUES ($1, $2, $3::vector)
        ON CONFLICT DO NOTHING;
`;

// Keyword search. $1 = the user's text, $2 = how many rows.
// The text is parsed once in the CTE, and c.tsv is the stored column that the
// GIN index covers.
export const SEARCH_KEYWORD_SQL = `
    WITH query AS (
        SELECT websearch_to_tsquery('english', $1) AS tsq
    )
    SELECT
        d.arxiv_id AS "arxivId",
        d.title,
        ts_rank(c.tsv, q.tsq) AS score
    FROM chunks AS c
             INNER JOIN documents AS d
                        ON d.id = c.document_id
             CROSS JOIN query AS q
    WHERE c.tsv @@ q.tsq
    ORDER BY score DESC, c.id ASC
    LIMIT $2;
`;

// Vector search. $1 = the query vector as text ('[0.1,0.2,...]'), $2 = how many rows.
// The ORDER BY keeps the exact form "column <=> value": with anything else in
// it, PostgreSQL cannot use the HNSW index.
export const searchVectorSql = (active: { model: string; dimensions: number }): string => {
    const { embedding, size, model } = vectorsOf(active);
    return `
    SELECT
        d.arxiv_id AS "arxivId",
        d.title,
        1 - (v.${embedding} <=> $1::${size}) AS score
    FROM chunk_vectors AS v
             INNER JOIN chunks AS c
                        ON c.id = v.chunk_id
             INNER JOIN documents AS d
                        ON d.id = c.document_id
    WHERE v.model = ${model}
    ORDER BY v.${embedding} <=> $1::${size}
    LIMIT $2;
`;
};

export const ACTIVE_MODEL_SQL = `SELECT model, dimensions FROM embedding_models WHERE active;`;
export const HOLD_ACTIVE_MODEL_SQL = `SELECT model, dimensions FROM embedding_models WHERE active FOR SHARE;`;
export const ADD_MODEL_SQL = `INSERT INTO embedding_models (model, dimensions) VALUES ($1, $2) ON CONFLICT DO NOTHING;`;
// Waits for every transaction that holds the active model.
export const LOCK_MODELS_SQL = `LOCK TABLE embedding_models IN EXCLUSIVE MODE;`;
export const DEACTIVATE_MODELS_SQL = `UPDATE embedding_models SET active = false WHERE active;`;
export const ACTIVATE_MODEL_SQL = `UPDATE embedding_models SET active = true WHERE model = $1;`;

// Chunks without a vector of a model. $1 = the model, $2 = how many.
export const MISSING_VECTORS_SQL = `
    SELECT c.id, c.content
    FROM chunks AS c
    WHERE NOT EXISTS (SELECT 1 FROM chunk_vectors AS v WHERE v.model = $1 AND v.chunk_id = c.id)
    ORDER BY c.id
    LIMIT $2;
`;

/**
 * Each model has its own HNSW index. PostgreSQL uses it only when the query repeats the index's
 * size and model exactly, so both are written into the text of the query and are not parameters.
 */
const vectorsOf = ({ model, dimensions }: { model: string; dimensions: number }) => {
    if (!Number.isInteger(dimensions) || dimensions < 1 || dimensions > 2000) {
        throw new Error(`An HNSW index takes 1 to 2000 dimensions, not ${dimensions}`);
    }
    return {
        embedding: `embedding::vector(${dimensions})`,
        size: `vector(${dimensions})`,
        model: pg.escapeLiteral(model),
    };
};

export const createVectorIndexSql = (table: "chunk_vectors" | "passage_vectors", stored: { model: string; dimensions: number }): string => {
    const { embedding, model } = vectorsOf(stored);
    const name = `${table}_${createHash("sha256").update(stored.model).digest("hex").slice(0, 12)}`;
    return `
    CREATE INDEX IF NOT EXISTS ${name} ON ${table}
        USING hnsw ((${embedding}) vector_cosine_ops) WHERE model = ${model};`;
};

export const COUNT_DOCUMENTS_SQL = `SELECT count(*)::int AS papers FROM documents;`;

// `version` changes when chunks are added or removed.
export const CHUNKS_VERSION_SQL = `
    SELECT count(*) || ':' || coalesce(max(id), 0) AS version
    FROM chunks;
`;

export const SELECT_CHUNKS_SQL = `
    SELECT
        c.id AS "chunkId",
        d.arxiv_id AS "arxivId",
        d.title,
        c.content,
        d.authors,
        d.author_words AS "authorWords",
        d.categories,
        d.published_date::text AS "publishedDate"
    FROM chunks AS c
             INNER JOIN documents AS d
                        ON d.id = c.document_id
    ORDER BY c.id;
`;

// Vector half of the hybrid search. $1 = the query vector as text, $2 = how many rows.
export const nearestSql = (active: { model: string; dimensions: number }): string => {
    const { embedding, size, model } = vectorsOf(active);
    return `
    SELECT
        chunk_id AS "chunkId",
        1 - (${embedding} <=> $1::${size}) AS score
    FROM chunk_vectors
    WHERE model = ${model}
    ORDER BY ${embedding} <=> $1::${size}
    LIMIT $2;
`;
};

// An HNSW scan returns at most ef_search rows, and the default is 40. The last
// argument limits the change to the current transaction.
export const SET_EF_SEARCH_SQL = `SELECT set_config('hnsw.ef_search', $1, true);`;

// $1 = arXiv id. A stored paper wins over what the submission says.
export const SUBMISSION_STATUS_SQL = `
    SELECT 'ready' AS status FROM documents WHERE arxiv_id = $1
    UNION ALL
    SELECT status FROM submissions
    WHERE arxiv_id = $1 AND NOT EXISTS (SELECT 1 FROM documents WHERE arxiv_id = $1);
`;

// Changes one row when the paper must be queued, and none when that happened within the hour.
export const SUBMIT_SQL = `
    INSERT INTO submissions (arxiv_id, status)
    VALUES ($1, 'queued')
        ON CONFLICT (arxiv_id) DO UPDATE SET status = 'queued', updated_at = now()
        WHERE submissions.updated_at < now() - interval '1 hour';
`;

export const REMOVE_SUBMISSION_SQL = `DELETE FROM submissions WHERE arxiv_id = $1;`;

export const MARK_NOT_FOUND_SQL = `
    UPDATE submissions SET status = 'not_found', updated_at = now()
    WHERE arxiv_id = ANY($1);
`;

// Which papers a user's filters allow. Every filter is optional: null means "any".
// $1 = category, $2 = words of an author's name, $3 and $4 = first and last date, $5 = the names that fit, as stored.
// The words alone have an index, but could come from two different authors.
const FILTER = `
    ($1::text IS NULL OR d.categories @> ARRAY[$1::text])
    AND ($2::text[] IS NULL OR d.author_words @> $2::text[])
    AND ($3::date IS NULL OR d.published_date >= $3::date)
    AND ($4::date IS NULL OR d.published_date <= $4::date)
    AND ($5::text[] IS NULL OR d.authors && $5::text[])`;

export const FILTERED_CHUNKS_SQL = `
    SELECT c.id AS "chunkId"
    FROM chunks AS c
             INNER JOIN documents AS d
                        ON d.id = c.document_id
    WHERE ${FILTER};
`;

// `nearestSql` with filters. $6 = the query vector, $7 = how many rows.
export const nearestFilteredSql = (active: { model: string; dimensions: number }): string => {
    const { embedding, size, model } = vectorsOf(active);
    return `
    SELECT
        c.id AS "chunkId",
        1 - (v.${embedding} <=> $6::${size}) AS score
    FROM chunk_vectors AS v
             INNER JOIN chunks AS c
                        ON c.id = v.chunk_id
             INNER JOIN documents AS d
                        ON d.id = c.document_id
    WHERE v.model = ${model} AND ${FILTER}
    ORDER BY v.${embedding} <=> $6::${size}
    LIMIT $7;
`;
};

// HNSW finds the nearest rows first and filters after, so a rare category could leave none. With this
// it keeps looking until there are enough. On by default in pgvector 1.0, off in 0.8. Only for this transaction.
export const SET_ITERATIVE_SCAN_SQL = `SELECT set_config('hnsw.iterative_scan', 'strict_order', true);`;

export const MISSING_METADATA_SQL = `
    SELECT arxiv_id AS "arxivId" FROM documents
    WHERE categories = '{}' OR author_words = '{}'
    ORDER BY id;
`;

export const UPDATE_METADATA_SQL = `
    UPDATE documents
    SET categories = $2, updated_date = $3, doi = $4, journal_ref = $5, author_words = $6
    WHERE arxiv_id = $1;
`;

export const MISSING_LICENSES_SQL = `
    SELECT arxiv_id AS "arxivId", published_date::text AS "publishedDate"
    FROM documents
    WHERE license IS NULL
    ORDER BY id;
`;

// $1 = arXiv ids, $2 = their licenses, in the same order.
export const SAVE_LICENSES_SQL = `
    UPDATE documents AS d
    SET license = found.license
    FROM unnest($1::text[], $2::text[]) AS found (arxiv_id, license)
    WHERE d.arxiv_id = found.arxiv_id;
`;

// Papers with a known license that we did not try yet.
export const MISSING_FULL_TEXTS_SQL = `
    SELECT d.id, d.arxiv_id AS "arxivId", d.license
    FROM documents AS d
    WHERE d.license IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM full_texts AS f WHERE f.document_id = d.id)
    ORDER BY d.id;
`;

// Also deletes its parts.
export const DELETE_FULL_TEXT_SQL = `DELETE FROM full_texts WHERE document_id = $1;`;

export const INSERT_FULL_TEXT_SQL = `
    INSERT INTO full_texts (document_id, status, version, license)
    VALUES ($1, $2, $3, $4);
`;

// $2 = the parts as JSON, in reading order.
export const INSERT_PARTS_SQL = `
    INSERT INTO paper_parts (document_id, position, kind, label, heading, anchor, content)
    SELECT $1, part.position - 1, value ->> 'kind', value ->> 'label', value ->> 'heading', value ->> 'anchor', value ->> 'content'
    FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS part (value, position);
`;

// Sections and captions that are not cut into passages yet, after the id $1. $2 = how many.
export const UNCUT_PARTS_SQL = `
    SELECT p.id, p.content
    FROM paper_parts AS p
    WHERE p.id > $1 AND NOT EXISTS (SELECT 1 FROM passages WHERE part_id = p.id)
    ORDER BY p.id
    LIMIT $2;
`;

// $1 = the part, $2 = its passages in reading order.
export const INSERT_PASSAGES_SQL = `
    INSERT INTO passages (part_id, position, content)
    SELECT $1, position - 1, content
    FROM unnest($2::text[]) WITH ORDINALITY AS passage (content, position)
        ON CONFLICT DO NOTHING;
`;

// Like MISSING_VECTORS_SQL. The model also reads the title and the heading: "It improves by 3%" alone says little.
export const MISSING_PASSAGE_VECTORS_SQL = `
    SELECT s.id, concat_ws(E'\\n', d.title, p.heading, s.content) AS content
    FROM passages AS s
             INNER JOIN paper_parts AS p
                        ON p.id = s.part_id
             INNER JOIN documents AS d
                        ON d.id = p.document_id
    WHERE NOT EXISTS (SELECT 1 FROM passage_vectors AS v WHERE v.model = $1 AND v.passage_id = s.id)
    ORDER BY s.id
    LIMIT $2;
`;

export const INSERT_PASSAGE_VECTOR_SQL = `
    INSERT INTO passage_vectors (passage_id, model, embedding)
    VALUES ($1, $2, $3::vector)
        ON CONFLICT DO NOTHING;
`;

/**
 * The passages nearest to a query, with the abstract of their paper. $1 = the query vector, $2 = how many.
 * With filters: $1 to $5 are the filters, $6 = the vector, $7 = how many.
 */
export const nearestPassagesSql = (active: { model: string; dimensions: number }, filtered = false): string => {
    const { embedding, size, model } = vectorsOf(active);
    const [vector, limit] = filtered ? ["$6", "$7"] : ["$1", "$2"];
    return `
    WITH nearest AS MATERIALIZED (
        SELECT v.passage_id, v.${embedding} <=> ${vector}::${size} AS distance
        FROM passage_vectors AS v${filtered ? `
                 INNER JOIN passages AS s
                            ON s.id = v.passage_id
                 INNER JOIN paper_parts AS p
                            ON p.id = s.part_id
                 INNER JOIN documents AS d
                            ON d.id = p.document_id` : ""}
        WHERE v.model = ${model}${filtered ? ` AND ${FILTER}` : ""}
        ORDER BY v.${embedding} <=> ${vector}::${size}
        LIMIT ${limit}
    )
    SELECT n.passage_id AS "passageId", c.id AS "chunkId", 1 - n.distance AS score
    FROM nearest AS n
             INNER JOIN passages AS s
                        ON s.id = n.passage_id
             INNER JOIN paper_parts AS p
                        ON p.id = s.part_id
             INNER JOIN chunks AS c
                        ON c.document_id = p.document_id AND c.position = 0
    ORDER BY n.distance;
`;
};

// What to show of these passages, and to whom the text belongs. $1 = their ids.
export const SELECT_PASSAGES_SQL = `
    SELECT
        s.id AS "passageId",
        d.arxiv_id AS "arxivId",
        p.label,
        p.heading,
        s.content AS text,
        'https://arxiv.org/html/' || d.arxiv_id || 'v' || f.version || coalesce('#' || p.anchor, '') AS url,
        f.license
    FROM passages AS s
             INNER JOIN paper_parts AS p
                        ON p.id = s.part_id
             INNER JOIN full_texts AS f
                        ON f.document_id = p.document_id
             INNER JOIN documents AS d
                        ON d.id = p.document_id
    WHERE s.id = ANY($1::bigint[]);
`;
