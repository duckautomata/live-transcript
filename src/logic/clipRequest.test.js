import { describe, expect, it } from "vitest";
import {
    clipErrorMessage,
    formatWait,
    isAbortError,
    isClipTimeout,
    postClipRequest,
    retryAfterSeconds,
} from "./clipRequest";

/** A fetch stand-in that answers every request with `response` and records what was sent. */
function fakeFetch(response) {
    const calls = [];
    const fn = async (url, init) => {
        calls.push({ url, init });
        if (response instanceof Error) throw response;
        return response;
    };
    fn.calls = calls;
    return fn;
}

const text = (status, body, headers = {}) =>
    new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...headers } });

/**
 * A fetch stand-in that treats the request's signal like the real fetch does. Without `answer`, the request
 * never gets one and fails when the signal aborts. With it, the status and headers arrive at once but only
 * `head` of the body does: reading the rest waits until the signal aborts, then fails.
 * @param {{ status?: number, contentType?: string, head?: string }} [answer]
 */
function hangingFetch(answer) {
    const fn = (url, init) => {
        const { signal } = init;
        fn.signal = signal;
        if (signal.aborted) return Promise.reject(signal.reason);
        if (!answer) {
            return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
        }
        const body = new ReadableStream({
            start(controller) {
                if (answer.head) controller.enqueue(new TextEncoder().encode(answer.head));
                signal.addEventListener("abort", () => controller.error(signal.reason));
            },
        });
        const headers = { "Content-Type": answer.contentType ?? "application/json" };
        return Promise.resolve(new Response(body, { status: answer.status ?? 200, headers }));
    };
    return fn;
}

/** Lets the request get as far as it can (fetch answered, body read started) before the test aborts it. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("retryAfterSeconds", () => {
    it("reads seconds", () => {
        expect(retryAfterSeconds("30")).toBe(30);
        expect(retryAfterSeconds(" 5 ")).toBe(5);
        expect(retryAfterSeconds("1.2")).toBe(2);
        expect(retryAfterSeconds("0")).toBe(0);
    });

    it("reads an HTTP date", () => {
        const now = Date.parse("Wed, 21 Oct 2026 07:28:00 GMT");
        expect(retryAfterSeconds("Wed, 21 Oct 2026 07:28:45 GMT", now)).toBe(45);
        expect(retryAfterSeconds("Wed, 21 Oct 2026 07:27:00 GMT", now)).toBe(0);
    });

    it("is 0 when missing or unreadable", () => {
        expect(retryAfterSeconds(null)).toBe(0);
        expect(retryAfterSeconds(undefined)).toBe(0);
        expect(retryAfterSeconds("")).toBe(0);
        expect(retryAfterSeconds("soon")).toBe(0);
        expect(retryAfterSeconds("-5")).toBe(0);
    });
});

describe("formatWait", () => {
    it("says how long to wait", () => {
        expect(formatWait(0)).toBe("in a moment");
        expect(formatWait(1)).toBe("in 1 second");
        expect(formatWait(30)).toBe("in 30 seconds");
        expect(formatWait(60)).toBe("in 1 minute");
        expect(formatWait(61)).toBe("in 2 minutes");
    });
});

describe("clipErrorMessage", () => {
    it("explains a rate limit and a busy server with the wait", () => {
        expect(clipErrorMessage("clip", 429, { retryAfter: 30 })).toBe(
            "Too many clips have been requested from your connection. Try again in 30 seconds.",
        );
        expect(clipErrorMessage("trim", 503, { retryAfter: 5 })).toBe(
            "The server is busy making other clips. Try again in 5 seconds.",
        );
        expect(clipErrorMessage("clip", 503)).toBe("The server is busy making other clips. Try again in a moment.");
    });

    it("says when the stream's media or the clip is gone", () => {
        expect(clipErrorMessage("clip", 404)).toMatch(/no longer available/);
        expect(clipErrorMessage("clip", 410)).toMatch(/no longer available/);
        expect(clipErrorMessage("trim", 404)).toMatch(/create the clip again/);
    });

    it("passes on the server's reason for a bad request", () => {
        expect(clipErrorMessage("clip", 400, { detail: "Some lines in this range have no media" })).toBe(
            "The server can't make this clip: Some lines in this range have no media.",
        );
        expect(clipErrorMessage("clip", 409, { detail: "No media yet!" })).toBe(
            "The server can't make this clip: No media yet!",
        );
        expect(clipErrorMessage("trim", 400)).toBe("The server can't trim this clip.");
    });

    it("covers unreachable, unreadable and server errors", () => {
        expect(clipErrorMessage("clip", 0)).toMatch(/Could not reach the server/);
        expect(clipErrorMessage("clip", -1)).toMatch(/could not be read/);
        expect(clipErrorMessage("clip", 500)).toBe(
            "The server ran into a problem and could not make this clip. Try again later.",
        );
        expect(clipErrorMessage("trim", 502)).toMatch(/could not trim this clip/);
        expect(clipErrorMessage("clip", 418)).toBe("The server could not make this clip (error 418).");
    });

    it("says a clip or trim took too long when the server marks it X-Clip-Error: timeout, whatever the status", () => {
        for (const status of [500, 502, 503, 400, 418]) {
            expect(clipErrorMessage("clip", status, { clipError: "timeout" })).toBe(
                "Making this clip took too long. Try a shorter range or try again later.",
            );
            expect(clipErrorMessage("trim", status, { clipError: "timeout", retryAfter: 10 })).toBe(
                "Trimming this clip took too long. Try again later.",
            );
        }
        // Any case, surrounding spaces ignored.
        expect(clipErrorMessage("clip", 500, { clipError: " TimeOut " })).toMatch(/^Making this clip took too long/);
        // Without the marker, or with another value, the status decides.
        for (const clipError of [undefined, null, "", "busy", "timeouts", "time out"]) {
            expect(clipErrorMessage("clip", 500, { clipError })).toBe(
                "The server ran into a problem and could not make this clip. Try again later.",
            );
            expect(clipErrorMessage("trim", 503, { clipError, retryAfter: 10 })).toBe(
                "The server is busy making other clips. Try again in 10 seconds.",
            );
        }
    });

    it("says a clip or trim took too long on a 504 or Cloudflare's 524 without the marker", () => {
        for (const status of [504, 524]) {
            expect(clipErrorMessage("clip", status)).toBe(
                "Making this clip took too long. Try a shorter range or try again later.",
            );
            expect(clipErrorMessage("trim", status)).toBe("Trimming this clip took too long. Try again later.");
        }
        // Other 5xx keep the general message.
        expect(clipErrorMessage("clip", 502)).toBe(
            "The server ran into a problem and could not make this clip. Try again later.",
        );
        expect(clipErrorMessage("trim", 522)).toBe(
            "The server ran into a problem and could not trim this clip. Try again later.",
        );
    });
});

describe("postClipRequest", () => {
    it("posts JSON and returns the clip id", async () => {
        const fetchImpl = fakeFetch(Response.json({ status: "success", clip_id: "abc" }));
        const id = await postClipRequest("https://api/x/clip", { stream_id: "s", start: 1, end: 2 }, "clip", {
            fetchImpl,
        });
        expect(id).toBe("abc");
        expect(fetchImpl.calls[0].url).toBe("https://api/x/clip");
        expect(fetchImpl.calls[0].init.method).toBe("POST");
        expect(JSON.parse(fetchImpl.calls[0].init.body)).toEqual({ stream_id: "s", start: 1, end: 2 });
    });

    it("turns a 429 into a message with the wait", async () => {
        const fetchImpl = fakeFetch(text(429, "Too many clip requests\n", { "Retry-After": "42" }));
        await expect(postClipRequest("u", {}, "clip", { fetchImpl })).rejects.toThrow("Try again in 42 seconds.");
    });

    it("turns a 503 into a busy message", async () => {
        const fetchImpl = fakeFetch(text(503, "busy\n", { "Retry-After": "3" }));
        await expect(postClipRequest("u", {}, "trim", { fetchImpl })).rejects.toThrow(
            "The server is busy making other clips. Try again in 3 seconds.",
        );
    });

    it("shows the server's plain-text reason for a 400 but never an HTML page", async () => {
        await expect(
            postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(text(400, "Invalid request\n")) }),
        ).rejects.toThrow("The server can't make this clip: Invalid request.");
        const html = new Response("<html><body>Bad gateway</body></html>", {
            status: 400,
            headers: { "Content-Type": "text/html" },
        });
        await expect(postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(html) })).rejects.toThrow(
            "The server can't make this clip.",
        );
        const long = text(400, "x".repeat(500));
        await expect(postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(long) })).rejects.toThrow(
            "The server can't make this clip.",
        );
    });

    it("says the media is gone on a 404", async () => {
        await expect(
            postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(text(404, "Stream not found\n")) }),
        ).rejects.toThrow(/no longer available/);
    });

    it("reports an unreachable server", async () => {
        await expect(
            postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(new TypeError("Failed to fetch")) }),
        ).rejects.toThrow(/Could not reach the server/);
    });

    it("rejects a success without a clip id", async () => {
        await expect(
            postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(Response.json({ status: "success" })) }),
        ).rejects.toThrow(/could not be read/);
        await expect(
            postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(new Response("not json")) }),
        ).rejects.toThrow(/could not be read/);
    });

    // What the server answers when a clip or trim job runs past its timeout.
    const timedOut = (status = 500, marker = "timeout") =>
        text(status, "Making the clip took too long. Try a shorter range, or try again later.\n", {
            "X-Clip-Error": marker,
        });

    it("says the clip took too long on the server's 500 marked X-Clip-Error: timeout", async () => {
        await expect(postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(timedOut()) })).rejects.toThrow(
            "Making this clip took too long. Try a shorter range or try again later.",
        );
        await expect(postClipRequest("u", {}, "trim", { fetchImpl: fakeFetch(timedOut()) })).rejects.toThrow(
            "Trimming this clip took too long. Try again later.",
        );
    });

    it("goes by the timeout marker on any status, in any case", async () => {
        await expect(
            postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(timedOut(502, "TimeOut")) }),
        ).rejects.toThrow("Making this clip took too long. Try a shorter range or try again later.");
        await expect(
            postClipRequest("u", {}, "trim", { fetchImpl: fakeFetch(timedOut(400, "TIMEOUT")) }),
        ).rejects.toThrow("Trimming this clip took too long. Try again later.");
    });

    it("leaves a 500 without the marker, or with another value, to the status", async () => {
        const plain = text(500, "Server error\n");
        await expect(postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(plain) })).rejects.toThrow(
            "The server ran into a problem and could not make this clip. Try again later.",
        );
        await expect(postClipRequest("u", {}, "trim", { fetchImpl: fakeFetch(timedOut(500, "oom")) })).rejects.toThrow(
            "The server ran into a problem and could not trim this clip. Try again later.",
        );
    });

    it("says the clip took too long on a 504 from the server reached directly, whatever it wrote", async () => {
        const answer = text(504, "Making the clip took too long. Try a shorter range, or try again later.\n");
        await expect(postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(answer) })).rejects.toThrow(
            "Making this clip took too long. Try a shorter range or try again later.",
        );
        const trim = text(504, "Making the clip took too long. Try a shorter range, or try again later.\n");
        await expect(postClipRequest("u", {}, "trim", { fetchImpl: fakeFetch(trim) })).rejects.toThrow(
            "Trimming this clip took too long. Try again later.",
        );
    });

    it("says the clip took too long on Cloudflare's 524 page", async () => {
        const page = () =>
            new Response("<html><body>A timeout occurred</body></html>", {
                status: 524,
                headers: { "Content-Type": "text/html; charset=UTF-8" },
            });
        await expect(postClipRequest("u", {}, "clip", { fetchImpl: fakeFetch(page()) })).rejects.toThrow(
            "Making this clip took too long. Try a shorter range or try again later.",
        );
        await expect(postClipRequest("u", {}, "trim", { fetchImpl: fakeFetch(page()) })).rejects.toThrow(
            "Trimming this clip took too long. Try again later.",
        );
    });

    it("passes the signal to fetch", async () => {
        const fetchImpl = fakeFetch(Response.json({ status: "success", clip_id: "abc" }));
        const controller = new AbortController();
        await postClipRequest("u", {}, "clip", { signal: controller.signal, fetchImpl });
        expect(fetchImpl.calls[0].init.signal).toBe(controller.signal);
    });

    it("rejects with an abort error, not an unreachable server, when cancelled while waiting", async () => {
        const fetchImpl = hangingFetch();
        const controller = new AbortController();
        const request = postClipRequest("u", {}, "clip", { signal: controller.signal, fetchImpl });
        await settle();
        expect(fetchImpl.signal).toBe(controller.signal);
        controller.abort();
        const error = await request.catch((e) => e);
        expect(isAbortError(error)).toBe(true);
        expect(error.message).not.toMatch(/Could not reach the server/);
    });

    it("rejects with an abort error whatever reason the signal aborts with", async () => {
        const controller = new AbortController();
        const request = postClipRequest("u", {}, "trim", { signal: controller.signal, fetchImpl: hangingFetch() });
        controller.abort(new Error("dialog closed"));
        expect(isAbortError(await request.catch((e) => e))).toBe(true);

        // Already aborted before the request starts.
        const aborted = AbortSignal.abort();
        const late = await postClipRequest("u", {}, "clip", { signal: aborted, fetchImpl: hangingFetch() }).catch(
            (e) => e,
        );
        expect(isAbortError(late)).toBe(true);
    });

    it("rejects with an abort error when cancelled while reading a success", async () => {
        const fetchImpl = hangingFetch({ head: '{"status":"success","clip_id":' });
        const controller = new AbortController();
        const request = postClipRequest("u", {}, "clip", { signal: controller.signal, fetchImpl });
        await settle();
        controller.abort();
        const error = await request.catch((e) => e);
        expect(isAbortError(error)).toBe(true);
        expect(error.message).not.toMatch(/could not be read/);
    });

    it("rejects with an abort error when cancelled while reading a refusal", async () => {
        const fetchImpl = hangingFetch({ status: 504, contentType: "text/plain; charset=utf-8", head: "Making" });
        const controller = new AbortController();
        const request = postClipRequest("u", {}, "trim", { signal: controller.signal, fetchImpl });
        await settle();
        controller.abort();
        const error = await request.catch((e) => e);
        expect(isAbortError(error)).toBe(true);
        expect(error.message).not.toMatch(/took too long/);
    });
});

describe("isClipTimeout", () => {
    it("matches only the timeout marker, in any case", () => {
        expect(isClipTimeout("timeout")).toBe(true);
        expect(isClipTimeout("TIMEOUT")).toBe(true);
        expect(isClipTimeout(" Timeout ")).toBe(true);
        expect(isClipTimeout(null)).toBe(false);
        expect(isClipTimeout(undefined)).toBe(false);
        expect(isClipTimeout("")).toBe(false);
        expect(isClipTimeout("busy")).toBe(false);
        expect(isClipTimeout("timeout, busy")).toBe(false);
    });
});

describe("isAbortError", () => {
    it("knows a cancel from a failure", () => {
        expect(isAbortError(new DOMException("The operation was aborted.", "AbortError"))).toBe(true);
        expect(isAbortError(new Error("Could not reach the server."))).toBe(false);
        expect(isAbortError(new TypeError("Failed to fetch"))).toBe(false);
        expect(isAbortError(null)).toBe(false);
        expect(isAbortError(undefined)).toBe(false);
        expect(isAbortError("AbortError")).toBe(false);
    });
});
