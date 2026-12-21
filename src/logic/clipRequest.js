/**
 * Requests to the server's public clip endpoints (POST /{channel}/clip and /trim), with a plain-language
 * message for every way they can fail. The server answers in plain text; besides success it may say:
 *  - 400 (or 409/422): the request cannot be served, e.g. a line in the range has no media,
 *  - 404 (or 410): the stream, its media or the clip being trimmed is gone (media expires with the stream),
 *  - 429 with Retry-After: this address is making clips too quickly,
 *  - 503 with Retry-After: the server is busy making other clips,
 *  - 500 with X-Clip-Error: timeout: the clip took too long to make. The server gives up after 100 s, before
 *    Cloudflare's 125 s timeout. It does not answer 504, because Cloudflare puts its own page in place of an
 *    origin's 504, and that page lacks the server's CORS headers: the API is on another origin, so the
 *    browser would report a network failure ("Could not reach the server", status 0 below). Cloudflare passes
 *    a 500 through with the server's headers, and the server lists X-Clip-Error in
 *    Access-Control-Expose-Headers so this page can read it. The marker means "took too long" whatever the
 *    status; other values are left to the status,
 *  - 504 (or Cloudflare's 524): also "took too long". A 504 still reaches the page when it talks to the
 *    server directly, without Cloudflare, and either code when Cloudflare passes a page through with CORS
 *    headers. A page Cloudflare makes itself usually lacks them, which again reads as a network failure,
 *  - other 5xx: something broke on the server.
 * A request can also be cancelled with an AbortSignal: it then rejects with an error `isAbortError` recognises.
 */

/** Longest server explanation shown to people; anything longer is not a sentence meant for them. */
const MAX_DETAIL_LENGTH = 200;

/**
 * Seconds to wait from a Retry-After header, which is either a number of seconds or an HTTP date.
 * @param {string | null | undefined} value
 * @param {number} [now] - current time in ms, for tests
 * @returns {number} whole seconds, 0 when the header is missing or unreadable
 */
export function retryAfterSeconds(value, now = Date.now()) {
    if (value === null || value === undefined) return 0;
    const text = String(value).trim();
    if (text === "") return 0;
    if (/^\d+(\.\d+)?$/.test(text)) return Math.ceil(Number(text));
    const date = Date.parse(text);
    if (Number.isNaN(date)) return 0;
    return Math.max(0, Math.ceil((date - now) / 1000));
}

/**
 * "in 30 seconds", "in 2 minutes", or "in a moment" when the server gave no wait.
 * @param {number} seconds
 * @returns {string}
 */
export function formatWait(seconds) {
    if (!(seconds > 0)) return "in a moment";
    if (seconds < 60) return `in ${seconds} second${seconds === 1 ? "" : "s"}`;
    const minutes = Math.ceil(seconds / 60);
    return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/** Ends a sentence that does not already end in punctuation. */
const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * True when the server's X-Clip-Error marker says the job ran past its timeout. The value is matched without
 * regard to case or surrounding spaces.
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function isClipTimeout(value) {
    const text = String(value ?? "").trim();
    return text.toLowerCase() === "timeout";
}

/**
 * The message shown for a failed clip or trim request.
 * @param {"clip" | "trim"} kind
 * @param {number} status - HTTP status; 0 when the server could not be reached, -1 for an unreadable success
 * @param {object} [options]
 * @param {number} [options.retryAfter] - seconds, from Retry-After
 * @param {string} [options.detail] - the server's own short explanation, if it gave one
 * @param {string | null} [options.clipError] - the X-Clip-Error header; "timeout" wins over the status
 * @returns {string}
 */
export function clipErrorMessage(kind, status, { retryAfter = 0, detail = "", clipError = "" } = {}) {
    const what = kind === "trim" ? "trim this clip" : "make this clip";
    const tooLong =
        kind === "trim"
            ? "Trimming this clip took too long. Try again later."
            : "Making this clip took too long. Try a shorter range or try again later.";
    if (isClipTimeout(clipError)) return tooLong;
    switch (status) {
        case 0:
            return "Could not reach the server. Check your connection and try again.";
        case -1:
            return `The server's answer could not be read, so it could not ${what}. Try again.`;
        case 400:
        case 409:
        case 422:
            return detail ? `The server can't ${what}: ${sentence(detail)}` : `The server can't ${what}.`;
        case 404:
        case 410:
            return kind === "trim"
                ? "This clip is no longer on the server. Close the editor and create the clip again."
                : "The media for these lines is no longer available, so they can't be clipped.";
        case 413:
            return `The request was too large for the server to ${what}.`;
        case 429:
            return `Too many clips have been requested from your connection. Try again ${formatWait(retryAfter)}.`;
        case 503:
            return `The server is busy making other clips. Try again ${formatWait(retryAfter)}.`;
        case 504:
        case 524:
            return tooLong;
        default:
            if (status >= 500) return `The server ran into a problem and could not ${what}. Try again later.`;
            return `The server could not ${what} (error ${status}).`;
    }
}

/** The error a cancelled request rejects with. Its message is never shown: cancelling was the person's choice. */
function abortError() {
    const error = new Error("The clip request was cancelled.");
    error.name = "AbortError";
    return error;
}

/**
 * True for the error `postClipRequest` rejects with when its signal aborts (and for a raw fetch AbortError).
 * @param {unknown} error
 * @returns {boolean}
 */
export function isAbortError(error) {
    return error?.name === "AbortError";
}

/**
 * POST a clip or trim request and return the new clip's id. Throws an Error whose message is ready to
 * show to people, or, once `signal` aborts (while waiting for the answer or reading it), an error that
 * `isAbortError` recognises.
 * @param {string} url
 * @param {object} body - JSON request body
 * @param {"clip" | "trim"} kind
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] - cancels the request
 * @param {typeof fetch} [options.fetchImpl] - for tests
 * @returns {Promise<string>} the clip id
 */
export async function postClipRequest(url, body, kind, { signal, fetchImpl = fetch } = {}) {
    let res;
    try {
        res = await fetchImpl(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal,
        });
    } catch {
        // fetch rejects with the abort reason, which need not be an AbortError: the signal is what says so.
        if (signal?.aborted) throw abortError();
        throw new Error(clipErrorMessage(kind, 0));
    }

    if (!res.ok) {
        const retryAfter = retryAfterSeconds(res.headers.get("Retry-After"));
        // Readable across origins only because the server exposes it (Access-Control-Expose-Headers).
        const clipError = res.headers.get("X-Clip-Error");
        // Only the server's own plain-text answers are shown: a proxy's error page is HTML.
        let detail = "";
        if ((res.headers.get("Content-Type") || "").startsWith("text/plain")) {
            const text = (await res.text().catch(() => "")).trim().split("\n")[0].trim();
            if (text.length <= MAX_DETAIL_LENGTH) detail = text;
        }
        // An abort while reading the body makes the read fail; that is a cancel, not the server's answer.
        if (signal?.aborted) throw abortError();
        throw new Error(clipErrorMessage(kind, res.status, { retryAfter, detail, clipError }));
    }

    const data = await res.json().catch(() => null);
    if (signal?.aborted) throw abortError();
    if (!data || typeof data.clip_id !== "string" || data.clip_id === "") {
        throw new Error(clipErrorMessage(kind, -1));
    }
    return data.clip_id;
}
