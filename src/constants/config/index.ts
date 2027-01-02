// Reads a time limit from the environment. A typo must stop the start, not every request.
const milliseconds = (name: string, fallback: number): number => {
    const value = Number(process.env[name] || fallback);
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number`);
    return value;
};

// arXiv API
export const ARXIV_API_URL = "https://export.arxiv.org/api/query";
export const ARXIV_SEARCH_QUERY = "cat:cs.IR OR cat:cs.CL";
// arXiv asks for at most one request every 3 seconds, all our machines together. With one lookup
// worker in each of two regions, each waits 6 (set in the CDK stack).
export const ARXIV_DELAY_MS = milliseconds("ARXIV_DELAY_MS", 3000);
export const ARXIV_TIMEOUT_MS = 20_000;
export const ARXIV_IDS_PER_REQUEST = 100;

// Licenses come from another arXiv service, which gives one paper or everything since a day.
export const ARXIV_RECORDS_URL = "https://oaipmh.arxiv.org/oai";
export const ARXIV_RECORDS_TIMEOUT_MS = 60_000;
// With more papers than this from the last days, reading everything since then is faster than asking one by one.
export const LICENSE_LIST_MIN = 50;
export const LICENSE_LIST_DAYS = 14;

// The web version of a paper. arXiv asks programs to use this address, not arxiv.org.
export const ARXIV_PAGE_URL = "https://export.arxiv.org/html";
export const ARXIV_PAGE_TIMEOUT_MS = 60_000;

// The longest search text. The model reads about 500 tokens, and nobody types that much.
export const MAX_QUERY_LENGTH = 500;

// ML service (see ml/README.md)
export const ML_URL = process.env.ML_URL ?? "http://localhost:8001";
// A search request does not wait longer than this for its query vector.
export const EMBED_QUERY_TIMEOUT_MS = milliseconds("EMBED_QUERY_TIMEOUT_MS", 1000);
// After this many failures in a row, searches skip the ML service for the cooldown.
export const ML_BREAKER_FAILURES = 3;
export const ML_BREAKER_COOLDOWN_MS = 10_000;

// Loader: how many papers are embedded and inserted together.
export const BATCH_SIZE = 32;

// Worker: a batch of 10 takes under a second. Must stay well below the queue's visibility timeout (5 min),
// or SQS hands the same papers to another worker.
export const EMBED_BATCH_TIMEOUT_MS = 60_000;
export const WORKER_PAUSE_MS = 5000;
export const LOOKUP_PAUSE_MS = 30_000;

// Papers one address may add per minute, on each API instance.
export const SUBMISSIONS_PER_MINUTE = 10;
// How many proxies are in front of the API. With 0, a caller cannot pretend to have another address.
export const PROXY_HOPS = Number(process.env.PROXY_HOPS ?? 0);

// Hybrid search: how much the dense score counts, from 0 (only BM25) to 1 (only dense).
// The best value for bge-small on SciFact train. Harrier does slightly better there with more, but
// finds fewer papers by a surname and title words. See harness/FACTS.md.
export const HYBRID_DENSE_WEIGHT = 0.6;
// The longest passage of a full text, in characters: about 300 tokens, so the model reads all of it.
export const PASSAGE_LENGTH = 1200;
// How many documents BM25 and vector search each return before they are merged.
export const HYBRID_DEPTH = 100;
// How many of the merged documents the reranker reads.
export const RERANK_DEPTH = 20;
// After this the results keep their first order. The first call also loads the model.
export const RERANK_TIMEOUT_MS = 15_000;
// After this no sentence is marked in the results. The first call also loads the model.
export const SENTENCES_TIMEOUT_MS = 5000;
// A sentence with a lower score is not marked: in a paper about something else, the best sentence is still a bad one.
// For ettin-reranker-17m only. See harness/FACTS.md.
export const SENTENCE_MIN_SCORE = 8;

// Chat: the model runs in Ollama. Answers use only the texts found by search.
export const CHAT_URL = process.env.CHAT_URL ?? "http://localhost:11434";
export const CHAT_MODEL = process.env.CHAT_MODEL ?? "qwen3.5:4b";
// The nearest passages, and the abstracts of the best papers: as much to read as 5 abstracts. See harness/FACTS.md.
export const CHAT_PASSAGES = 4;
export const CHAT_ABSTRACTS = 3;
// How many abstracts when there is no passage.
export const CHAT_ABSTRACTS_ONLY = 5;
export const CHAT_FIRST_WORD_TIMEOUT_MS = milliseconds("CHAT_FIRST_WORD_TIMEOUT_MS", 30_000);
export const CHAT_PAUSE_TIMEOUT_MS = 10_000;
// Questions one address may ask per minute, on each API instance.
export const CHATS_PER_MINUTE = 10;

// Database: fail instead of waiting forever when PostgreSQL is down or stuck.
export const DB_CONNECT_TIMEOUT_MS = 3000;
export const DB_STATEMENT_TIMEOUT_MS = 10_000;

// Health checks: shorter than the load balancer's own timeout.
export const HEALTH_TIMEOUT_MS = 2000;

// debug, info, warn or error
export const LOG_LEVEL = process.env.LOG_LEVEL ?? "info";

// Which program writes the log: the API, the worker or the publisher.
export const SERVICE_NAME = process.env.SERVICE_NAME ?? "hps-api";

// API server
export const API_HOST = process.env.API_HOST ?? "127.0.0.1";
export const API_PORT = Number(process.env.API_PORT ?? 3000);

// The monitor: a separate program for this machine only.
export const MONITOR_PORT = Number(process.env.MONITOR_PORT ?? 3100);
export const WEB_PORT = Number(process.env.WEB_PORT ?? 5173);
export const EMULATOR_PORTS = [9297, 9397];
export const MONITOR_EVERY_MS = 2000;
// Memory of the containers, queue lengths and table sizes change slowly or cost more to ask.
export const MONITOR_SLOW_EVERY_MS = 10_000;
export const MONITOR_WINDOW_MS = 60_000;
// Shorter than the time between two readings.
export const MONITOR_TIMEOUT_MS = 1500;
// An idle worker talks to the database about every 20 seconds.
export const WORKER_SEEN_MS = 40_000;
