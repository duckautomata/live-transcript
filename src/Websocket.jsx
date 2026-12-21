// oxlint-disable eslint-plugin-react-hooks/exhaustive-deps
import { useEffect, useRef, useState } from "react";
import { LOG_MSG, LOG_WARN, LOG_ERROR } from "./logic/debug";
import { wsServer } from "./config";
import { useAppStore } from "./store/store";
import {
    OFFLINE_AFTER_FAILURES,
    PROBE_MIN_GAP_MS,
    PROBE_TIMEOUT_MS,
    STABLE_CONNECTION_MS,
    reconnectDelay,
} from "./logic/reconnect";

import useWebSocketModule, { ReadyState } from "react-use-websocket";

// Robust check: works universally in Vite 7 (esbuild) and Vite 8 (Rolldown)
const useWebSocket = typeof useWebSocketModule === "function" ? useWebSocketModule : useWebSocketModule.default;

// How long the tab may stay hidden before we drop the connection and force a
// fresh sync on return (instead of replaying frames buffered while away).
const HIDDEN_DISCONNECT_MS = 10 * 60 * 1000; // 10 minutes

/**
 * @typedef {import('./store/types').TranscriptLine} TranscriptLine
 * @typedef {import('./store/types').Segment} Segment
 * @typedef {import('./store/types').TranscriptSlice['mediaType']} MediaType
 * @typedef {import('./store/types').ServerSlice['serverStatus']} ServerStatus
 * @typedef {import('./store/types').StreamInfo} StreamInfo
 */

/**
 * @typedef {object} EventSyncData
 * @property {string} streamId
 * @property {string} streamTitle
 * @property {number} activatedTime
 * @property {string} startTime
 * @property {MediaType} mediaType
 * @property {boolean} isLive
 * @property {string} mediaBaseUrl
 * @property {TranscriptLine[]} transcript
 */

/**
 * @typedef {object} EventNewLineData
 * @property {number} lineId
 * @property {number} timestamp
 * @property {number} uploadTime
 * @property {boolean} mediaAvailable
 * @property {Segment[]} segments
 */

/**
 * @typedef {object} EventNewStreamData
 * @property {string} streamId
 * @property {string} streamTitle
 * @property {number} activatedTime
 * @property {string} startTime
 * @property {MediaType} mediaType
 * @property {string} mediaBaseUrl
 * @property {boolean} isLive
 */

/**
 * @typedef {object} EventPastStreamData
 * @property {StreamInfo[]} streams
 */

/**
 * @typedef {object} EventStatusData
 * @property {string} streamId
 * @property {string} streamTitle
 * @property {boolean} isLive
 */

/**
 * @typedef {Object} EventNewMediaData
 * @property {string} streamId
 * @property {import("./store/types").Files} files - A map where keys are Line IDs and values are File IDs
 */

/**
 * @typedef {object} EventDeletedStreamData
 * @property {string} streamId
 * @property {string} streamTitle
 * @property {boolean} wasLive
 */

/**
 * An admin edited a stream's details. Carries the stream's whole record after the edit; it may be the
 * current stream or a past one. isLive is only there to complete the record: an edit never changes it.
 * @typedef {object} EventUpdatedStreamData
 * @property {string} streamId
 * @property {string} streamTitle
 * @property {string} startTime
 * @property {MediaType} mediaType
 * @property {boolean} isLive
 */

/**
 * @typedef {"newLine" | "newStream" | "pastStreams" | "status" | "sync" | "partialSync" | "newMedia" | "deletedStream" | "updatedStream" | "pong"} Events
 */

/**
 * @typedef {object} WebSocketMessage
 * @property {Events} event
 * @property {EventSyncData | EventNewLineData | EventNewStreamData | EventPastStreamData | EventStatusData | EventNewMediaData | EventDeletedStreamData | EventUpdatedStreamData} [data]
 */

/**
 * Component for managing the WebSocket connection and state synchronization with the server.
 * @param {object} props
 * @param {string} props.wsKey - The WebSocket channel key.
 */
export const Websocket = ({ wsKey }) => {
    const WS_URL = `${wsServer}/${wsKey}/websocket`;
    const setServerStatus = useAppStore((state) => state.setServerStatus);
    const setIsSynced = useAppStore((state) => state.setIsSynced);
    const setStreamId = useAppStore((state) => state.setStreamId);
    const setStreamTitle = useAppStore((state) => state.setStreamTitle);
    const setActivatedTime = useAppStore((state) => state.setActivatedTime);
    const setStartTime = useAppStore((state) => state.setStartTime);
    const setMediaType = useAppStore((state) => state.setMediaType);
    const setMediaBaseUrl = useAppStore((state) => state.setMediaBaseUrl);
    const setIsLive = useAppStore((state) => state.setIsLive);
    const setTranscript = useAppStore((state) => state.setTranscript);
    const addTranscriptLine = useAppStore((state) => state.addTranscriptLine);
    const updateLineMedia = useAppStore((state) => state.updateLineMedia);
    const applyStreamUpdate = useAppStore((state) => state.applyStreamUpdate);
    const recalculateClipRange = useAppStore((state) => state.recalculateClipRange);
    const addMetric = useAppStore((state) => state.addMetric);
    const resetTranscript = useAppStore((state) => state.resetTranscript);
    const resetPastStreams = useAppStore((state) => state.resetPastStreams);
    const setAudioId = useAppStore((state) => state.setAudioId);
    const setPastStreams = useAppStore((state) => state.setPastStreams);
    const removePastStream = useAppStore((state) => state.removePastStream);
    const setDeletedStreamNotice = useAppStore((state) => state.setDeletedStreamNotice);
    const reconnectRequest = useAppStore((state) => state.reconnectRequest);

    const lastReceiveTime = useRef(Date.now());
    // True once the server's transcript is on screen. A dropped connection then keeps it visible under the
    // "reconnecting" banner instead of going back to the skeleton. Set by a sync, not by an open socket: a
    // socket that opens and closes before syncing has put nothing on screen.
    const hasConnected = useRef(false);
    const hasReceivedPartialSync = useRef(false);
    const [shouldConnect, setShouldConnect] = useState(true);
    // shouldConnect without waiting for a render, so the socket callbacks see a deliberate teardown at once.
    const shouldConnectRef = useRef(true);
    // Failed attempts in a row; drives the backoff. A connection only counts as a success once it has
    // synced and stayed up for a while (or on a deliberate restart), not when the socket opens, so a server
    // that accepts connections and then drops them is still backed off instead of hit every second.
    const failures = useRef(0);
    // When the current connection synced (0 when it has not).
    const syncedAt = useRef(0);
    const restartTimer = useRef(null);
    const probeTimer = useRef(null);
    const lastProbeAt = useRef(0);
    const disconnectTimeout = useRef(null);
    const hiddenAt = useRef(null);
    const readyStateRef = useRef(ReadyState.CLOSED);
    const getSocketRef = useRef(() => null);
    const handledReconnectRequest = useRef(reconnectRequest);

    /** Stop waiting for an answer to a liveness ping. */
    const clearProbe = () => {
        if (probeTimer.current) {
            clearTimeout(probeTimer.current);
            probeTimer.current = null;
        }
    };

    /** Show that there is no working connection: keep the transcript up if there is one. */
    const showDisconnected = () => {
        if (hasConnected.current) {
            setServerStatus("reconnecting");
        } else {
            // Nothing on screen yet: after a few failures say the server cannot be reached (still retrying).
            setServerStatus(failures.current >= OFFLINE_AFTER_FAILURES ? "offline" : "connecting");
        }
        hasReceivedPartialSync.current = false;
        setIsSynced(false);
    };

    /**
     * Tear the connection down and open a new one right away, skipping any backoff wait.
     *
     * @param {boolean} fresh - also show the skeleton (not the stale transcript) until the new sync. Used
     *   when the local state can no longer be reconciled with the server, e.g. the active stream was just
     *   deleted: pulling a fresh partialSync + pastStreams is simpler than mutating state in place.
     */
    const restartConnection = (fresh) => {
        if (fresh) hasConnected.current = false;
        failures.current = 0;
        syncedAt.current = 0;
        clearProbe();
        hasReceivedPartialSync.current = false;
        setIsSynced(false);
        setServerStatus(hasConnected.current ? "reconnecting" : "connecting");
        shouldConnectRef.current = false;
        setShouldConnect(false);
        // Re-enable on the next tick so React flushes the false update first
        // and the hook fully tears the old connection down before reopening.
        clearTimeout(restartTimer.current);
        restartTimer.current = setTimeout(() => {
            restartTimer.current = null;
            shouldConnectRef.current = true;
            setShouldConnect(true);
        }, 100);
    };

    /**
     * Make sure a socket that looks open still works: after a network change or a frozen tab it can stay
     * "open" long after the connection died. The server answers a ping with a pong; if nothing at all
     * arrives in time, reconnect.
     */
    const probeConnection = () => {
        if (readyStateRef.current !== ReadyState.OPEN || probeTimer.current) return;
        // Never mid-sync: a multi-megabyte sync on a slow link can take longer than the probe allows, and
        // cutting it short would only start another one.
        if (!useAppStore.getState().isSynced) return;
        const now = Date.now();
        if (now - lastProbeAt.current < PROBE_MIN_GAP_MS) return;
        lastProbeAt.current = now;
        sendMessage(JSON.stringify({ event: "ping", data: { timestamp: now } }));
        probeTimer.current = setTimeout(() => {
            probeTimer.current = null;
            LOG_WARN("WebSocket did not answer a ping; reconnecting");
            restartConnection(false);
        }, PROBE_TIMEOUT_MS);
    };

    /** Whether a socket event belongs to the connection we want, not to one we already closed on purpose. */
    const isCurrentSocket = (event) => shouldConnectRef.current && event?.target === getSocketRef.current();

    useEffect(() => {
        const handleVisibilityChange = () => {
            const isVisible = !document.hidden;
            if (isVisible) {
                // Decide based on how long we were actually away (wall clock)
                const hiddenDuration = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
                hiddenAt.current = null;

                if (disconnectTimeout.current) {
                    clearTimeout(disconnectTimeout.current);
                    disconnectTimeout.current = null;
                }

                if (hiddenDuration >= HIDDEN_DISCONNECT_MS) {
                    // Away long enough that our transcript is stale and the
                    // socket may have a backlog of frames buffered while frozen.
                    // Tear down and reopen so the server replies with a fresh
                    // sync instead of us replaying the queued newLine events.
                    restartConnection(true);
                } else if (readyStateRef.current === ReadyState.OPEN) {
                    // Came back quickly and the socket survived - resume as-is. Status updates are skipped
                    // while hidden, so catch up on a sync that arrived meanwhile.
                    if (hasReceivedPartialSync.current || useAppStore.getState().isSynced) {
                        setServerStatus("online");
                    }
                    // A tab in the background long enough to be frozen may hold a socket that only looks open.
                    if (hiddenDuration >= PROBE_MIN_GAP_MS) probeConnection();
                } else {
                    // The socket dropped while hidden (or the disconnect timer fired): reconnect now rather
                    // than wait out a backoff that grew while nobody was looking.
                    restartConnection(false);
                }
            } else {
                hiddenAt.current = Date.now();
                disconnectTimeout.current = setTimeout(() => {
                    setServerStatus("connecting");
                    shouldConnectRef.current = false;
                    setShouldConnect(false);
                    disconnectTimeout.current = null;
                    hasReceivedPartialSync.current = false;
                }, HIDDEN_DISCONNECT_MS);
            }
        };

        // Back online after a network drop: an attempt made while offline is doomed and the backoff may
        // be long by now, so connect at once (or check that a socket that looks open still works).
        const handleOnline = () => {
            if (!shouldConnectRef.current) return; // deliberately disconnected; returning to the tab reconnects
            if (readyStateRef.current === ReadyState.OPEN) {
                probeConnection();
            } else {
                restartConnection(false);
            }
        };

        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("online", handleOnline);
        return () => {
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("online", handleOnline);
            clearTimeout(disconnectTimeout.current);
            clearTimeout(restartTimer.current);
            clearProbe();
        };
    }, []);

    // "Retry now" in the offline view and the reconnecting banner.
    useEffect(() => {
        if (reconnectRequest === handledReconnectRequest.current) return;
        handledReconnectRequest.current = reconnectRequest;
        restartConnection(false);
    }, [reconnectRequest]);

    // If the page is not visible, pass null to useWebSocket to close/prevent connection
    // When it becomes visible again, the URL is passed, causing a reconnect
    const { lastJsonMessage, sendMessage, readyState, getWebSocket } = useWebSocket(shouldConnect ? WS_URL : null, {
        share: false,
        // Keep retrying for as long as this tab wants a connection: there is no attempt limit, so the page
        // recovers on its own from an outage of any length.
        shouldReconnect: (event) => isCurrentSocket(event),
        reconnectAttempts: Infinity,
        // Called once per close, after onClose counted the failure.
        reconnectInterval: () => reconnectDelay(failures.current - 1),
        onOpen: () => {
            window.perfConnectStartTime = performance.now();
            setServerStatus("loading");
            hasReceivedPartialSync.current = false;
            setIsSynced(false);
        },
        onClose: (event) => {
            if (!isCurrentSocket(event)) return;
            // A connection that synced and held up was a success: this drop starts the backoff over.
            if (syncedAt.current && Date.now() - syncedAt.current >= STABLE_CONNECTION_MS) failures.current = 0;
            syncedAt.current = 0;
            failures.current += 1;
            clearProbe();
            // If not visible, leave the status as is: the user isn't looking, and coming back reconnects.
            if (document.hidden) return;
            showDisconnected();
        },
    });
    getSocketRef.current = getWebSocket;

    useEffect(() => {
        readyStateRef.current = readyState;
    }, [readyState]);
    useEffect(() => {
        hasConnected.current = false;
        hasReceivedPartialSync.current = false;
        failures.current = 0;
        syncedAt.current = 0;
        clearProbe();
        setIsSynced(false);
        resetTranscript();
        resetPastStreams();
        setServerStatus("connecting");
        setAudioId(-1);
    }, [wsKey]);

    useEffect(() => {
        const interval = setInterval(() => {
            if (readyState === ReadyState.OPEN) {
                sendMessage(JSON.stringify({ event: "ping", data: { timestamp: Date.now() } }));
            }
        }, 45000);

        return () => clearInterval(interval);
    }, [readyState, sendMessage]);

    useEffect(() => {
        if (!lastJsonMessage) {
            return;
        }

        // Anything from the server proves the connection works.
        clearProbe();

        const { event, data } = lastJsonMessage;
        switch (event) {
            case "newLine":
                addNewLine(data);
                break;
            case "newStream":
                setNewActiveStream(data);
                break;
            case "pastStreams":
                updatePastStreams(data);
                break;
            case "status":
                setStreamStatus(data);
                break;
            case "partialSync":
                resetState(data);
                markConnected();
                {
                    const syncReceivedAt = performance.now();
                    if (window.perfConnectStartTime) {
                        const delta = syncReceivedAt - window.perfConnectStartTime;
                        LOG_MSG(`[PERF] WebSocket Connect -> PartialSync: ${delta.toFixed(2)}ms`);
                    }
                    window.perfSyncReceivedAt = syncReceivedAt;
                    hasReceivedPartialSync.current = true;
                }

                if (!document.hidden) {
                    setServerStatus("online");
                }
                break;
            case "sync":
                resetState(data);
                markConnected();
                {
                    const syncReceivedAt = performance.now();
                    if (window.perfConnectStartTime) {
                        const delta = syncReceivedAt - window.perfConnectStartTime;
                        LOG_MSG(`[PERF] WebSocket Connect -> Sync: ${delta.toFixed(2)}ms`);
                    }
                    if (!hasReceivedPartialSync.current) {
                        window.perfSyncReceivedAt = syncReceivedAt;
                    }
                    setIsSynced(true);
                }

                if (!document.hidden) {
                    setServerStatus("online");
                }
                break;
            case "newMedia":
                handleNewMedia(data);
                break;
            case "deletedStream":
                handleDeletedStream(data);
                break;
            case "updatedStream":
                handleUpdatedStream(data);
                break;
            case "pong": {
                const { timestamp } = data;
                const latency = Date.now() - timestamp;
                if (useAppStore.getState().devMode) {
                    addMetric({
                        type: "ping",
                        latency,
                        receivedAt: Date.now(),
                    });
                }
                break;
            }
            default:
                LOG_WARN("Unknown message event:", event, lastJsonMessage);
                break;
        }
    }, [lastJsonMessage]);

    /** A sync arrived: the transcript is on screen, and the connection starts proving it holds up. */
    const markConnected = () => {
        hasConnected.current = true;
        if (!syncedAt.current) syncedAt.current = Date.now();
    };

    /**
     * Resets the application state with the provided client data.
     * @param {EventSyncData | null} data
     */
    const resetState = (data) => {
        if (!data) {
            LOG_ERROR("resetState data is null");
            return;
        }

        LOG_MSG("resetState data", data);
        const mediaBaseUrl = data.mediaBaseUrl ?? "";

        setStreamId(data.streamId ?? "");
        setStreamTitle(data.streamTitle ?? "");
        setActivatedTime(data.activatedTime ? +data.activatedTime : 0);
        setStartTime(data.startTime ? +data.startTime : 0);
        setMediaType(data.mediaType ?? "none");
        setMediaBaseUrl(mediaBaseUrl.replace(/\/+$/, "")); // removes any trailing / in url
        setIsLive(data.isLive ?? false);
        setTranscript(data.transcript || []);
    };

    /**
     * @param {EventNewLineData | null} data
     */
    const addNewLine = (data) => {
        if (!data) {
            LOG_ERROR("addNewLine data is null");
            return;
        }

        LOG_MSG("addNewLine data", data);

        const now = Date.now();
        const interArrival = now - lastReceiveTime.current;
        lastReceiveTime.current = now;

        const { lineId, timestamp, uploadTime, segments, mediaAvailable, vodAccurate } = data;

        // Metrics only exist for the Dev Tools charts. Guarded at the call site so the persist middleware
        // does not write localStorage for every line when they are off.
        if (useAppStore.getState().devMode) {
            addMetric({
                type: "line",
                id: lineId,
                receivedAt: now,
                uploadTime: uploadTime,
                latency: 0, // No emittedTime to calc latency against
                interArrival,
            });
        }

        const newLine = {
            id: lineId,
            timestamp: timestamp,
            segments: segments,
            mediaAvailable: mediaAvailable,
            vodAccurate: vodAccurate,
        };

        // One store update for the line and its arrival time, so subscribers are notified once.
        addTranscriptLine(newLine, now);
    };

    /**
     * @param {EventNewStreamData | null} data
     */
    const setNewActiveStream = (data) => {
        if (!data) {
            LOG_ERROR("setNewActiveStream data is null");
            return;
        }

        LOG_MSG("setNewActiveStream data", data);
        const mediaBaseUrl = data.mediaBaseUrl ?? "";

        setStreamId(data.streamId);
        setStreamTitle(data.streamTitle);
        setActivatedTime(data.activatedTime ? +data.activatedTime : 0);
        setStartTime(+data.startTime);
        setMediaType(data.mediaType);
        setMediaBaseUrl(mediaBaseUrl.replace(/\/+$/, "")); // removes any trailing / in url
        setIsLive(data.isLive);
        setTranscript([]);
    };

    /**
     * @param {EventPastStreamData | null} data
     */
    const updatePastStreams = (data) => {
        if (!data) {
            LOG_ERROR("updatePastStreams data is null");
            return;
        }

        LOG_MSG("updatePastStreams data", data);
        if (data.streams?.length > 0) {
            setPastStreams(data.streams);
        } else {
            setPastStreams([]);
        }
    };

    /**
     * @param {EventStatusData | null} data
     */
    const setStreamStatus = (data) => {
        if (!data) {
            LOG_ERROR("setStreamStatus data is null");
            return;
        }

        LOG_MSG("setStreamStatus data", data);

        setStreamId(data.streamId);
        setStreamTitle(data.streamTitle);
        setIsLive(data.isLive);
    };

    /**
     * @param {EventNewMediaData | null} data
     */
    const handleNewMedia = (data) => {
        if (!data) {
            LOG_ERROR("handleNewMedia data is null");
            return;
        }

        LOG_MSG("handleNewMedia data", data);

        if (data?.files && typeof data.files === "object") {
            updateLineMedia(data.streamId, data.files);
            recalculateClipRange();
        } else {
            LOG_ERROR("handleNewMedia data.files is missing or not an object", data);
        }
    };

    /**
     * @param {EventUpdatedStreamData | null} data
     */
    const handleUpdatedStream = (data) => {
        if (!data) {
            LOG_ERROR("handleUpdatedStream data is null");
            return;
        }

        LOG_MSG("handleUpdatedStream data", data);

        // An admin fixed the stream's title, start time or media type. The pastStreams list the server
        // sends next leaves out the current stream, so this event is the only way that one gets the edit.
        applyStreamUpdate(data);
        // The media type decides where a half-built clip may end.
        recalculateClipRange();
    };

    /**
     * @param {EventDeletedStreamData | null} data
     */
    const handleDeletedStream = (data) => {
        if (!data) {
            LOG_ERROR("handleDeletedStream data is null");
            return;
        }

        LOG_MSG("handleDeletedStream data", data);

        const { streamId, streamTitle, wasLive } = data;
        if (!streamId) {
            LOG_ERROR("handleDeletedStream missing streamId", data);
            return;
        }

        // Surface a toast so the user knows the change was operator-initiated.
        setDeletedStreamNotice(streamTitle || "(untitled)");

        // If the deleted stream is the one currently on screen - either
        // because it was live (wasLive) or because it was still the most
        // recent stream after going offline - reconnect so the server sends
        // fresh partialSync + pastStreams. The server won't send a follow-up
        // status event, so reconnecting is the cleanest way to land in a
        // consistent state (next active stream + updated past-streams list).
        const currentStreamId = useAppStore.getState().streamId;
        if (wasLive || currentStreamId === streamId) {
            restartConnection(true);
            return;
        }

        // Otherwise it was a non-active stream - drop it from the cache.
        // removePastStream also clears pastStreamViewing if the user was
        // viewing the deleted stream.
        removePastStream(streamId);
    };
};
