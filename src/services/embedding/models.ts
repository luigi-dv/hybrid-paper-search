import type pg from "pg";

import {
    ACTIVATE_MODEL_SQL, ACTIVE_MODEL_SQL, ADD_MODEL_SQL, createVectorIndexSql, DEACTIVATE_MODELS_SQL,
    HOLD_ACTIVE_MODEL_SQL, LOCK_MODELS_SQL, MISSING_PASSAGE_VECTORS_SQL, MISSING_VECTORS_SQL,
} from "@/constants";

type Db = Pick<pg.Pool, "query">;

export interface StoredModel {
    /** With its version, e.g. "BAAI/bge-small-en-v1.5@5c38ec7c405e". */
    model: string;
    dimensions: number;
}

/** The ML service uses another model, or another version, than the one that is active in the database. */
export class ModelMismatchError extends Error {
    constructor(current: string, active: string) {
        super(`The ML service uses ${current}, but the active model is ${active}. Change EMBEDDING_MODEL or run: npm run embed`);
    }
}

/** Throws when vectors of this model must not be compared with the stored ones. */
export function checkModel(current: string, active: StoredModel | undefined): void {
    if (active && active.model !== current) throw new ModelMismatchError(current, active.model);
}

/** The model that searches and new papers use. Undefined while no paper is stored. */
export async function activeModel(db: Db): Promise<StoredModel | undefined> {
    return (await db.query<StoredModel>(ACTIVE_MODEL_SQL)).rows[0];
}

/** Like `activeModel`, inside a transaction: nobody can switch the model until it ends. */
export async function holdActiveModel(client: Db): Promise<StoredModel | undefined> {
    return (await client.query<StoredModel>(HOLD_ACTIVE_MODEL_SQL)).rows[0];
}

/** Inside a transaction: waits for papers that are being saved, and lets nobody else choose a model. */
export async function lockModels(client: Db): Promise<void> {
    await client.query(LOCK_MODELS_SQL);
}

/** Makes room for the vectors of a model. Safe to repeat. */
export async function addModel(db: Db, { model, dimensions }: StoredModel): Promise<void> {
    await db.query(ADD_MODEL_SQL, [model, dimensions]);
    await db.query(createVectorIndexSql("chunk_vectors", { model, dimensions }));
    await db.query(createVectorIndexSql("passage_vectors", { model, dimensions }));
}

/**
 * Makes this the model of searches and new papers, unless a chunk or a passage still has no vector of it.
 * Call it inside a transaction. The lock waits for papers that are being saved, so none is missed.
 */
export async function activateModel(client: Db, model: string): Promise<boolean> {
    await lockModels(client);
    for (const missing of [MISSING_VECTORS_SQL, MISSING_PASSAGE_VECTORS_SQL]) {
        if ((await client.query(missing, [model, 1])).rows.length > 0) return false;
    }
    await client.query(DEACTIVATE_MODELS_SQL);
    await client.query(ACTIVATE_MODEL_SQL, [model]);
    return true;
}
