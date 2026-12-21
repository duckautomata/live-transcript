/**
 * Reconnect timing for the transcript WebSocket.
 *
 * A server restart drops every viewer at the same instant. A fixed retry interval keeps them in lockstep,
 * so each retry (and the full transcript sync that follows it) hits the server as one burst. Exponential
 * backoff with jitter spreads them out and backs off from a server that stays down, and the client never
 * gives up while the tab is open: an outage of any length ends with the page reconnecting on its own.
 */

/** Delay before the first retry, before jitter. */
export const RECONNECT_BASE_MS = 1000;
/** Longest delay between retries, before jitter. */
export const RECONNECT_MAX_MS = 30_000;
/**
 * Failed attempts in a row after which a page that has nothing on screen yet says it cannot reach the
 * server (it keeps retrying). About two to five seconds of trying with the delays below.
 */
export const OFFLINE_AFTER_FAILURES = 3;
/**
 * A synced connection that lasted this long counts as a success, so the next drop starts the backoff over.
 * One that drops sooner (a server that syncs each client and then falls over) keeps backing off.
 */
export const STABLE_CONNECTION_MS = 30_000;
/** How long a connection that looks open may stay silent after a ping before it is treated as dead. */
export const PROBE_TIMEOUT_MS = 10_000;
/**
 * A tab hidden for less than this is not checked on return (a quick tab switch does not freeze a socket),
 * and no two checks run closer together than this, so flipping between tabs never floods the server with
 * pings.
 */
export const PROBE_MIN_GAP_MS = 30_000;

/**
 * Milliseconds to wait before the next attempt: 1s doubling to a 30s cap, each scaled by a random factor
 * in [0.5, 1.5) so clients dropped together come back spread out.
 * @param {number} failures - failed attempts in a row before this one (0 for the first retry)
 * @param {() => number} [random] - source of randomness in [0, 1), for tests
 * @returns {number}
 */
export function reconnectDelay(failures, random = Math.random) {
    // The exponent stops at 16 so a huge count cannot overflow; the cap applies long before that.
    const n = failures > 0 ? Math.min(Math.floor(failures), 16) : 0;
    const base = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** n);
    return Math.round(base * (0.5 + random()));
}
