import fp from "fastify-plugin";

import { createMlClient, type MlClient } from "@/services/ml";
import { createPaperIndex, type PaperIndex } from "@/services/paperIndex";

/** What a search needs besides the database. */
export interface Engine {
    index: () => Promise<PaperIndex>;
    ml: MlClient;
}

declare module "fastify" {
    interface FastifyInstance {
        engine: Engine;
    }
}

/** One for all routes: the index is large, and the circuit breaker must see every failure. */
export const enginePlugin = fp(async (app) => {
    app.decorate("engine", { index: createPaperIndex(app.db), ml: createMlClient() });
});
