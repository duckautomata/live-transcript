import { AppStore, TranscriptSlice, AppSliceCreator, StreamInfo } from "./types";

// oxlint-disable-next-line no-unused-vars
import * as examples from "./exampleTranscriptData";

const MEDIA_TYPES: StreamInfo["mediaType"][] = ["none", "audio", "video"];

export const createTranscriptSlice: AppSliceCreator<TranscriptSlice> = (set) => ({
    streamId: "",
    streamTitle: "",
    activatedTime: 0,
    startTime: 0,
    mediaType: "none",
    mediaBaseUrl: "",
    isLive: false,
    transcript: [],
    setStreamId: (id) => set({ streamId: id }),
    setStreamTitle: (title) => set({ streamTitle: title }),
    setActivatedTime: (time) => set({ activatedTime: time }),
    setStartTime: (time) => set({ startTime: time }),
    setMediaType: (type) => set({ mediaType: type }),
    setMediaBaseUrl: (mediaUrl) => set({ mediaBaseUrl: mediaUrl }),
    setIsLive: (live) => set({ isLive: live }),
    setTranscript: (data) => set({ transcript: data }),
    addTranscriptLine: (newLine, receivedAt) => {
        set((state) => {
            // Used to prevent duplicate lines if the same line is received multiple times.
            // If we receive a line with the same id, we replace it and delete all lines after it.
            // Lines normally arrive in order, so check the tail before scanning the whole array.
            const transcript = state.transcript;
            const last = transcript[transcript.length - 1];
            const index = last && last.id < newLine.id ? -1 : transcript.findIndex((t) => t.id === newLine.id);
            const lastLineReceivedAt = receivedAt ?? state.lastLineReceivedAt;
            if (index !== -1) {
                return { transcript: [...transcript.slice(0, index), newLine], lastLineReceivedAt };
            }
            return { transcript: [...transcript, newLine], lastLineReceivedAt };
        });
    },
    updateLineMedia: (streamId, files, available = true) => {
        set((state) => {
            const apply = (lines: typeof state.transcript) => {
                let changed = false;
                const next = lines.map((line) => {
                    const fileId = files[line.id];
                    if (!fileId) return line;
                    changed = true;
                    return { ...line, mediaAvailable: available, fileId: fileId };
                });
                return changed ? next : null;
            };

            // Media can finish processing after a stream ended, so the past stream on screen gets it too.
            // Returning the same state skips the notification (and the array copies) when nothing changes.
            const partial: Partial<TranscriptSlice & { pastStreamTranscript: typeof state.transcript }> = {};
            if (state.streamId == streamId) {
                const transcript = apply(state.transcript);
                if (transcript) partial.transcript = transcript;
            }
            if (state.pastStreamViewing && state.pastStreamViewing == streamId) {
                const pastStreamTranscript = apply(state.pastStreamTranscript);
                if (pastStreamTranscript) partial.pastStreamTranscript = pastStreamTranscript;
            }
            return Object.keys(partial).length > 0 ? partial : state;
        });
    },
    updateLineVodAccurate: (ids, vodAccurate) => {
        set((state) => {
            const idSet = new Set(ids);
            return {
                transcript: state.transcript.map((line) => (idSet.has(line.id) ? { ...line, vodAccurate } : line)),
            };
        });
    },
    applyStreamUpdate: (update) => {
        if (!update || !update.streamId) return;
        // The server sends the stream's whole record, but only fields that are present and valid are
        // taken. isLive is left alone: an edit never changes it, and live/ended keeps arriving as `status`.
        const fields: Partial<Pick<StreamInfo, "streamTitle" | "startTime" | "mediaType">> = {};
        if (typeof update.streamTitle === "string") fields.streamTitle = update.streamTitle;
        const startTime = Number(update.startTime);
        if (update.startTime !== undefined && update.startTime !== "" && Number.isFinite(startTime)) {
            fields.startTime = startTime;
        }
        if (MEDIA_TYPES.includes(update.mediaType as StreamInfo["mediaType"])) {
            fields.mediaType = update.mediaType as StreamInfo["mediaType"];
        }
        if (Object.keys(fields).length === 0) return;

        set((state) => {
            const partial: Partial<AppStore> = {};
            if (state.streamId === update.streamId) Object.assign(partial, fields);
            // The current stream is normally not in the past list; an ended one is patched here as well as
            // by the pastStreams list the server sends next.
            if (state.pastStreams.some((s) => s.streamId === update.streamId)) {
                partial.pastStreams = state.pastStreams.map((s) =>
                    s.streamId === update.streamId ? { ...s, ...fields } : s,
                );
            }
            return Object.keys(partial).length > 0 ? partial : state;
        });
    },
    resetTranscript: () =>
        set({
            streamId: "",
            streamTitle: "",
            activatedTime: 0,
            startTime: 0,
            mediaType: "none",
            mediaBaseUrl: "",
            isLive: false,
            transcript: [],
        }),
});
