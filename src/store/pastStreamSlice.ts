import { PastStreamSlice, AppSliceCreator } from "./types";

export const createPastStreamSlice: AppSliceCreator<PastStreamSlice> = (set) => ({
    pastStreamViewing: null,
    pastStreams: [],
    pastStreamsLoaded: false,
    pastStreamTranscript: [],
    deletedStreamNotice: null,
    setPastStreamViewing: (id) => set({ pastStreamViewing: id }),
    // The server sends times as strings; the live stream's are coerced on arrival, so match that here
    // (relative timestamps and the tag helper do arithmetic on startTime).
    setPastStreams: (data) =>
        set({
            pastStreams: data.map((stream) => ({
                ...stream,
                startTime: Number(stream.startTime) || 0,
                activatedTime: Number(stream.activatedTime) || 0,
            })),
            pastStreamsLoaded: true,
        }),
    // The transcript is read as an array on every render (and by updateLineMedia), so a body that is not
    // one - `null` for an empty stream from older servers - must never reach the store.
    setPastStreamTranscript: (data) => set({ pastStreamTranscript: Array.isArray(data) ? data : [] }),
    removePastStream: (streamId) =>
        set((state) => {
            const next: Partial<PastStreamSlice> = {
                pastStreams: state.pastStreams.filter((s) => s.streamId !== streamId),
            };
            // If the user was viewing the deleted stream, reset that view too.
            // The View component's existing reconciliation effect skips this case
            // when the deletion empties pastStreams entirely, so handle it here.
            if (state.pastStreamViewing === streamId) {
                next.pastStreamViewing = null;
                next.pastStreamTranscript = [];
            }
            return next;
        }),
    setDeletedStreamNotice: (title) => set({ deletedStreamNotice: title }),
    resetPastStreams: () =>
        set({ pastStreams: [], pastStreamsLoaded: false, pastStreamViewing: null, pastStreamTranscript: [] }),
    resetPastStreamTranscript: () => set({ pastStreamTranscript: [] }),
});
