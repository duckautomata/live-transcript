import { StateCreator } from "zustand";

// Data Structure Interfaces
export interface Segment {
    timestamp: number;
    text: string;
}

export interface TranscriptLine {
    id: number;
    fileId: string;
    segments: Segment[];
    timestamp: number;
    mediaAvailable?: boolean;
    vodAccurate?: boolean;
}

export interface StreamInfo {
    channelId: string;
    streamId: string;
    streamTitle: string;
    activatedTime: number;
    startTime: number;
    mediaType: "none" | "audio" | "video";
    isLive: boolean;
}

export type Files = {
    [key: number]: string;
};

// Slice Interfaces
export interface AudioSlice {
    audioId: number;
    setAudioId: (id: number) => void;
}

export interface ClipperSlice {
    clipPopupOpen: boolean;
    clipMode: boolean;
    clipStartIndex: number;
    clipEndIndex: number;
    clipInvalidBefore?: number;
    clipInvalidAfter?: number;
    setClipPopupOpen: (isOpen: boolean) => void;
    toggleClipMode: () => void;
    setClipStartIndex: (index: number) => void;
    setClipEndIndex: (index: number) => void;
    recalculateClipRange: () => void;
}

export interface LineMenuSlice {
    lineMenuId: number;
    setLineMenuId: (id: number) => void;
}

export interface OpenSlice {
    infoOpen: boolean;
    helpOpen: boolean;
    settingsOpen: boolean;
    devToolsOpen: boolean;
    setInfoOpen: (isOpen: boolean) => void;
    setHelpOpen: (isOpen: boolean) => void;
    setSettingsOpen: (isOpen: boolean) => void;
    setDevToolsOpen: (isOpen: boolean) => void;
}

export interface TagPopupSlice {
    tagPopupOpen: boolean;
    tagPopupTimestamp: number;
    tagPopupText: string;
    setTagPopupOpen: (isOpen: boolean) => void;
    setTagPopupTimestamp: (ts: number) => void;
    setTagPopupText: (text: string) => void;
    resetTagOffsetPopup: () => void;
}

export interface ServerSlice {
    /**
     * connecting: no transcript yet, trying to connect; loading: connected, waiting for the sync;
     * online: synced; reconnecting: lost the connection, the last transcript stays on screen;
     * offline: no transcript yet and the server cannot be reached (still retrying).
     */
    serverStatus: "online" | "loading" | "connecting" | "reconnecting" | "offline";
    isSynced: boolean;
    /** Bumped to ask the WebSocket to retry right away instead of waiting out its backoff. */
    reconnectRequest: number;
    setServerStatus: (status: ServerSlice["serverStatus"]) => void;
    setIsSynced: (isSynced: boolean) => void;
    requestReconnect: () => void;
}

export interface TranscriptSlice {
    streamId: string;
    streamTitle: string;
    activatedTime: number;
    startTime: number;
    mediaType: "none" | "audio" | "video";
    mediaBaseUrl: string;
    isLive: boolean;
    transcript: TranscriptLine[];
    setStreamId: (id: string) => void;
    setStreamTitle: (title: string) => void;
    setActivatedTime: (time: number) => void;
    setStartTime: (time: number) => void;
    setMediaType: (type: TranscriptSlice["mediaType"]) => void;
    setMediaBaseUrl: (url: string) => void;
    setIsLive: (live: boolean) => void;
    setTranscript: (data: TranscriptLine[]) => void;
    /** Appends (or replaces) a line; `receivedAt` also stamps `lastLineReceivedAt` in the same update. */
    addTranscriptLine: (newLine: TranscriptLine, receivedAt?: number) => void;
    updateLineMedia: (streamId: string, files: Files, available?: boolean) => void;
    updateLineVodAccurate: (ids: number[], vodAccurate: boolean) => void;
    /**
     * Applies an admin's edit of a stream's details (the server's updatedStream event) to wherever the
     * stream is held: the current stream, the past-stream list, or both. Never changes isLive.
     */
    applyStreamUpdate: (update: StreamUpdate | null | undefined) => void;
    resetTranscript: () => void;
}

/** A stream's details after an admin edit, as the server's updatedStream event carries them. */
export interface StreamUpdate {
    streamId: string;
    streamTitle?: string;
    /** Unix seconds; the server sends it as a string. */
    startTime?: string | number;
    mediaType?: string;
    isLive?: boolean;
}

export interface PastStreamSlice {
    pastStreamViewing: string | null;
    pastStreams: StreamInfo[];
    /** True once the server has sent its past-streams list (even an empty one) for this channel. */
    pastStreamsLoaded: boolean;
    pastStreamTranscript: TranscriptLine[];
    deletedStreamNotice: string | null;
    setPastStreamViewing: (streamId: string) => void;
    setPastStreams: (data: StreamInfo[]) => void;
    /** Anything but an array (a `null` body from an older server, say) is stored as an empty transcript. */
    setPastStreamTranscript: (data: TranscriptLine[] | null | undefined) => void;
    removePastStream: (streamId: string) => void;
    setDeletedStreamNotice: (title: string | null) => void;
    resetPastStreams: () => void;
    resetPastStreamTranscript: () => void;
}

export interface SettingsSlice {
    theme: "light" | "system" | "dark";
    density: "compact" | "standard" | "comfortable";
    timeFormat: "relative" | "local" | "UTC";
    transcriptHeight: "100%" | "90%" | "75%" | "50%";
    enableTagHelper: boolean;
    defaultOffset: number;
    sidebarOpen: boolean;
    devMode: boolean;
    membershipKey: string;
    membershipInfo: { channel: string; expiresAt: string } | null;
    useVirtualList: boolean;
    setTheme: (theme: SettingsSlice["theme"]) => void;
    setDensity: (density: SettingsSlice["density"]) => void;
    setTimeFormat: (format: SettingsSlice["timeFormat"]) => void;
    setTranscriptHeight: (height: SettingsSlice["transcriptHeight"]) => void;
    setEnableTagHelper: (value: boolean) => void;
    setDefaultOffset: (offset: number) => void;
    setSidebarOpen: (isOpen: boolean) => void;
    setDevMode: (value: boolean) => void;
    setMembershipKey: (key: string) => void;
    setMembershipInfo: (info: SettingsSlice["membershipInfo"]) => void;
    setUseVirtualList: (value: boolean) => void;
}

export interface PerformanceMetric {
    type?: "line" | "ping";
    id?: number;
    receivedAt: number;
    uploadTime?: number;
    latency: number;
    interArrival?: number;
}

export interface PerformanceSlice {
    metrics: PerformanceMetric[];
    lastLineReceivedAt: number;
    addMetric: (metric: PerformanceMetric) => void;
    setLastLineReceivedAt: (time: number) => void;
    clearMetrics: () => void;
}

export interface TrackerSlice {
    /**
     * Dev-only Stream Tracker schedule scenario; "off" uses the real schedule.
     * Deliberately not persisted, so a refresh always returns to the real data.
     */
    scheduleMock: string;
    setScheduleMock: (scenario: string) => void;
}

export interface Toast {
    key: number;
    message: string;
    severity: "success" | "info" | "warning" | "error";
}

export interface ToastSlice {
    toast: Toast | null;
    showToast: (message: string, severity?: Toast["severity"]) => void;
    hideToast: () => void;
}

export interface AccountUser {
    username: string;
    createdAt: number;
}

export interface AccountSlice {
    /** Session bearer token; empty when signed out. Persisted. */
    accountToken: string;
    accountUser: AccountUser | null;
    /** Why the last sign-out happened ("expired"), shown once; null otherwise. */
    accountNotice: string | null;
    accountDialogOpen: boolean;
    setAccountSession: (token: string, user: AccountUser) => void;
    signOut: (reason?: string) => void;
    setAccountDialogOpen: (isOpen: boolean) => void;
    clearAccountNotice: () => void;
}

export interface TagFormatterSlice {
    formattedRows: any[];
    controls: Record<string, any>;
    inputTags: string;
    setFormattedRows: (rows: any[] | ((prev: any[]) => any[])) => void;
    setControls: (controls: Record<string, any>) => void;
    setInputTags: (tags: string) => void;
}

// The combined store type
export type AppStore = AudioSlice &
    ClipperSlice &
    LineMenuSlice &
    OpenSlice &
    TagPopupSlice &
    ServerSlice &
    TranscriptSlice &
    SettingsSlice &
    PerformanceSlice &
    TagFormatterSlice &
    PastStreamSlice &
    TrackerSlice &
    ToastSlice &
    AccountSlice;

// Helper type for creating slices
export type AppSliceCreator<T> = StateCreator<AppStore, [], [], T>;
