const NETWORK_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN", "EPIPE"]);

// Class 08: connection problems. 57P: shutting down or starting. 53300: too many connections.
// 57014: stopped by our statement_timeout.
const SQL_STATES = /^(08...|57P0[1-3]|53300|57014)$/;

// Errors that `pg` raises itself, without a code.
const PG_MESSAGES = /^(Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error)/;

/** True when PostgreSQL cannot be reached or is too busy. False for a bug such as wrong SQL. */
export function isDatabaseUnavailable(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const code = "code" in err ? String(err.code) : "";
    return NETWORK_CODES.has(code) || SQL_STATES.test(code) || PG_MESSAGES.test(err.message);
}
