import { beforeEach, describe, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import { createTranscriptSlice } from "./transcriptSlice";
import { createPastStreamSlice } from "./pastStreamSlice";
import { createServerSlice } from "./serverSlice";

/** The slices under test in a store of their own (the app store adds persistence and the rest). */
const makeStore = () =>
    createStore((set, get, api) => ({
        ...createTranscriptSlice(set, get, api),
        ...createPastStreamSlice(set, get, api),
        ...createServerSlice(set, get, api),
    }));

const past = (streamId, extra = {}) => ({
    channelId: "doki",
    streamId,
    streamTitle: `Title ${streamId}`,
    activatedTime: "1700000000",
    startTime: "1700000000",
    mediaType: "audio",
    isLive: false,
    ...extra,
});

describe("setPastStreamTranscript", () => {
    let store;
    beforeEach(() => {
        store = makeStore();
    });

    it("keeps an array as is", () => {
        const lines = [{ id: 0, timestamp: 1, segments: [] }];
        store.getState().setPastStreamTranscript(lines);
        expect(store.getState().pastStreamTranscript).toBe(lines);
    });

    it("stores anything else as an empty transcript", () => {
        for (const body of [null, undefined, {}, "null", 3]) {
            store.getState().setPastStreamTranscript(body);
            expect(store.getState().pastStreamTranscript).toEqual([]);
        }
    });

    it("leaves later media updates working after a null body", () => {
        store.getState().setPastStreamViewing("abc");
        store.getState().setPastStreamTranscript(null);
        expect(() => store.getState().updateLineMedia("abc", { 1: "file" })).not.toThrow();
    });
});

describe("applyStreamUpdate", () => {
    let store;
    beforeEach(() => {
        store = makeStore();
        const s = store.getState();
        s.setStreamId("live1");
        s.setStreamTitle("Old title");
        s.setStartTime(1_700_000_000);
        s.setMediaType("audio");
        s.setIsLive(true);
        s.setPastStreams([past("old1"), past("old2")]);
    });

    it("updates the current stream's title, start time and media type", () => {
        store.getState().applyStreamUpdate({
            streamId: "live1",
            streamTitle: "Fixed title",
            startTime: "1699999000",
            mediaType: "video",
            isLive: false,
        });
        const s = store.getState();
        expect(s.streamTitle).toBe("Fixed title");
        expect(s.startTime).toBe(1_699_999_000);
        expect(s.mediaType).toBe("video");
        // An edit never ends a stream: live/ended is the worker's, and arrives as `status`.
        expect(s.isLive).toBe(true);
        expect(s.pastStreams.map((p) => p.streamTitle)).toEqual(["Title old1", "Title old2"]);
    });

    it("updates a past stream in the list and leaves the current stream alone", () => {
        const before = store.getState().pastStreams;
        store.getState().applyStreamUpdate({
            streamId: "old2",
            streamTitle: "Renamed",
            startTime: "1600000000",
            mediaType: "none",
            isLive: false,
        });
        const s = store.getState();
        expect(s.streamTitle).toBe("Old title");
        expect(s.startTime).toBe(1_700_000_000);
        expect(s.mediaType).toBe("audio");
        expect(s.pastStreams[0]).toBe(before[0]);
        expect(s.pastStreams[1]).toMatchObject({
            streamId: "old2",
            streamTitle: "Renamed",
            startTime: 1_600_000_000,
            mediaType: "none",
        });
    });

    it("ignores a stream it does not hold", () => {
        const before = store.getState();
        store.getState().applyStreamUpdate({ streamId: "other", streamTitle: "x", startTime: "1", mediaType: "video" });
        expect(store.getState()).toBe(before);
    });

    it("takes only the fields that are present and valid", () => {
        store.getState().applyStreamUpdate({ streamId: "live1", startTime: "not a number", mediaType: "hologram" });
        expect(store.getState().startTime).toBe(1_700_000_000);
        expect(store.getState().mediaType).toBe("audio");
        store.getState().applyStreamUpdate({ streamId: "live1", streamTitle: "" });
        expect(store.getState().streamTitle).toBe("");
        expect(() => store.getState().applyStreamUpdate(null)).not.toThrow();
        expect(() => store.getState().applyStreamUpdate({})).not.toThrow();
    });
});

describe("requestReconnect", () => {
    it("bumps the request counter each time", () => {
        const store = makeStore();
        expect(store.getState().reconnectRequest).toBe(0);
        store.getState().requestReconnect();
        store.getState().requestReconnect();
        expect(store.getState().reconnectRequest).toBe(2);
    });
});
