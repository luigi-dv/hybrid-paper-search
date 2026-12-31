import pg from "pg";

import { DB_CONNECT_TIMEOUT_MS, DB_STATEMENT_TIMEOUT_MS, SERVICE_NAME } from "@/constants";
import { requireEnv } from "@/helpers";
import { logger } from "@/services/logger";

// One pool for the whole process. A pool keeps a few connections open and
// lends them out, because opening a new connection per query is slow.
export const pool = new pg.Pool({
    host: process.env.PGHOST ?? "localhost",
    port: Number(process.env.PGPORT ?? 5432),
    user: process.env.PGUSER ?? "app",
    database: process.env.PGDATABASE ?? "hps",
    password: requireEnv("POSTGRES_PASSWORD"),
    // PostgreSQL shows it for each connection, so the monitor sees which programs are at work.
    application_name: SERVICE_NAME,
    max: 10,
    connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
    statement_timeout: DB_STATEMENT_TIMEOUT_MS,
});

// A connection that sits idle in the pool can still fail (for example when the
// database restarts). Without this handler that error would crash the process.
pool.on("error", (err) => {
    logger.error(err, "idle database connection failed");
});
