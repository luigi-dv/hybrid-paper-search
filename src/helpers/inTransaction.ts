import type pg from "pg";

/** Runs `work` on one connection: everything it changes is saved, or nothing. */
export async function inTransaction<T>(db: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    // One client for the whole transaction. db.query() could use a different
    // connection for each statement, and then BEGIN would mean nothing.
    const client = await db.connect();
    let failure: Error | undefined;
    try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
    } catch (err) {
        // On a broken connection ROLLBACK fails too. The first error is the one that matters.
        failure = await client.query("ROLLBACK").then(() => undefined, (e: Error) => e);
        throw err;
    } finally {
        client.release(failure); // with an error, the pool drops the connection
    }
}
