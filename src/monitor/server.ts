import { MONITOR_PORT } from "@/constants";
import { pool } from "@/services/database";
import { logger } from "@/services/logger";

import { buildMonitor } from "./app";
import { createReader } from "./probes";

/** Entry point: `npm run monitor`. A separate program, so search does not notice when it stops. */
const app = await buildMonitor(createReader());
for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void app.close().then(() => pool.end()));
}
// Only this machine can open it.
logger.info(`monitor on ${await app.listen({ host: "127.0.0.1", port: MONITOR_PORT })}`);
