import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Typography,
    TextField,
    Select,
    MenuItem,
    FormControl,
    InputLabel,
    FormHelperText,
    CircularProgress,
    Box,
    IconButton,
    Slider,
} from "@mui/material";
import { useState, useRef, useEffect, useMemo } from "react";
import { server } from "../config";
import { useAppStore } from "../store/store";
import { selectActiveStartTime, selectActiveTranscript } from "../store/selectors";
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin from "wavesurfer.js/dist/plugins/regions.esm.js";
import { RestartAlt, PlayArrow, Pause, VolumeUp } from "@mui/icons-material";
import { unixToRelative } from "../logic/dateTime";
import { downloadClipUrl, playClipUrl } from "../logic/mediaUrls";
import { isAbortError, postClipRequest } from "../logic/clipRequest";

/** Stable empty list for the idle state (see the transcript selector below). */
const EMPTY_TRANSCRIPT = [];

/**
 * Starts tracking a new clip or trim request in `ref`, cancelling the one before it. The returned object is
 * the request's token: once `ref.current` is anything else, the request was cancelled or replaced and its
 * answer must change nothing.
 * @param {{ current: { controller: AbortController | null } }} ref
 */
function beginRequest(ref) {
    ref.current.controller?.abort();
    ref.current = { controller: new AbortController() };
    return ref.current;
}

/**
 * Cancels the request in flight, if any: aborts its fetch and retires its token, so a late answer is ignored.
 * @param {{ current: { controller: AbortController | null } }} ref
 */
function cancelRequest(ref) {
    ref.current.controller?.abort();
    ref.current = { controller: null };
}

/**
 * A popup dialog for configuring and downloading media clips.
 * @param {object} props
 * @param {string} props.wsKey - The WebSocket channel key.
 */
const ClipperPopup = ({ wsKey }) => {
    const clipPopupOpen = useAppStore((state) => state.clipPopupOpen);
    const clipStartIndex = useAppStore((state) => state.clipStartIndex);
    const clipEndIndex = useAppStore((state) => state.clipEndIndex);
    const mediaType = useAppStore((state) => state.mediaType);
    const mediaBaseUrl = useAppStore((state) => state.mediaBaseUrl);
    // Only subscribe to the (large) transcript while a clip is being built or the editor is open, so the
    // dialog does not re-render for every new line the rest of the time.
    const transcript = useAppStore((state) =>
        state.clipPopupOpen || state.clipStartIndex >= 0 ? selectActiveTranscript(state) : EMPTY_TRANSCRIPT,
    );
    const startTime = useAppStore(selectActiveStartTime);
    const streamId = useAppStore((state) => state.streamId);
    const pastStreams = useAppStore((state) => state.pastStreams);
    const pastStreamViewing = useAppStore((state) => state.pastStreamViewing);
    const selectedId = pastStreamViewing || streamId;

    const setClipPopupOpen = useAppStore((state) => state.setClipPopupOpen);
    const setClipStartIndex = useAppStore((state) => state.setClipStartIndex);
    const setClipEndIndex = useAppStore((state) => state.setClipEndIndex);

    /** @type {['config' | 'preview', (step: 'config' | 'preview') => void]} */
    const [step, setStep] = useState("config");
    const [isCreating, setIsCreating] = useState(false);
    const [isTrimming, setIsTrimming] = useState(false);
    const [clipId, setClipId] = useState(null);
    const [clipFilename, setClipFilename] = useState("");

    const [clipName, setClipName] = useState("");
    const [fileFormat, setFileFormat] = useState("");
    const [formatError, setFormatError] = useState(false);
    const [creationError, setCreationError] = useState("");

    // The clip or trim request the dialog is waiting for (see beginRequest). Closing the dialog, Cancel and
    // unmounting cancel it, so an answer that lands later cannot download, change step or show an error.
    const requestRef = useRef({ controller: null });
    useEffect(() => () => cancelRequest(requestRef), []);

    // WaveSurfer state
    const waveformRef = useRef(null);
    const videoRef = useRef(null);
    const wavesurfer = useRef(null);
    const regions = useRef(null);
    const isLooping = useRef(false);
    const transportRef = useRef(null);
    // True while the user is actively dragging the seek slider - suppresses the
    // wavesurfer `timeupdate` -> setCurrentTime path so playback's continuous time
    // updates don't yank the slider thumb away from the drag position.
    const isSeekingRef = useRef(false);
    const [loopingActive, setLoopingActive] = useState(false);

    const [isLoaded, setIsLoaded] = useState(false);
    const [trimRegion, setTrimRegion] = useState({ start: 0, end: 0 });
    const [duration, setDuration] = useState(0);
    const [startInput, setStartInput] = useState("0");
    const [endInput, setEndInput] = useState("0");
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [volume, setVolume] = useState(1);
    // Pending rAF id for throttling currentTime updates during seek drag, so a
    // burst of pointer-move events doesn't fire setCurrentTime at >60 Hz and
    // trip React's "Maximum update depth exceeded" guard.
    const seekRafRef = useRef(0);
    const pendingSeekValueRef = useRef(0);
    // Mirrored so the wavesurfer init effect can read the latest value without
    // forcing the effect to re-run (and destroy/recreate the player) on volume changes.
    const volumeRef = useRef(1);

    const activeMediaType = useMemo(() => {
        if (pastStreamViewing) {
            const stream = pastStreams.find((s) => s.streamId === pastStreamViewing);
            return stream?.mediaType ?? "none";
        }
        return mediaType;
    }, [pastStreamViewing, pastStreams, mediaType]);

    const hasVideo = activeMediaType === "video";

    const startLine = useMemo(
        () => transcript.find((l) => l.id === Math.min(clipStartIndex, clipEndIndex)),
        [transcript, clipStartIndex, clipEndIndex],
    );
    const endLine = useMemo(
        () => transcript.find((l) => l.id === Math.max(clipStartIndex, clipEndIndex)),
        [transcript, clipStartIndex, clipEndIndex],
    );

    const processClipCreation = async (skipPreview) => {
        if (fileFormat === "") {
            setFormatError(true);
            return;
        }

        setCreationError("");
        setIsCreating(true);
        const request = beginRequest(requestRef);
        const isCurrent = () => requestRef.current === request;

        const start = Math.min(clipStartIndex, clipEndIndex);
        const end = Math.max(clipStartIndex, clipEndIndex);

        try {
            const id = await postClipRequest(
                `${server}/${wsKey}/clip`,
                { stream_id: selectedId, start: start, end: end, type: fileFormat },
                "clip",
                { signal: request.controller.signal },
            );
            if (!isCurrent()) return;
            setClipId(id);

            if (skipPreview) {
                const url = downloadClipUrl(mediaBaseUrl, wsKey, selectedId, id, fileFormat, clipName);
                window.location.href = url;
                handleReset();
            } else {
                setStep("preview");
            }
        } catch (error) {
            if (!isCurrent() || isAbortError(error)) return;
            // postClipRequest's messages are written for people (rate limited, busy, media expired, ...).
            setCreationError(error.message);
        } finally {
            // A cancelled request leaves isCreating to whatever closed the dialog or started the next request.
            if (isCurrent()) setIsCreating(false);
        }
    };

    const handleDownload = async () => {
        if (!clipId) return;

        setCreationError("");

        // If user has modified the region significantly or explicitly wants to trim
        const isTrimmed = trimRegion.start > 0.1 || trimRegion.end < duration - 0.1;

        if (isTrimmed) {
            setIsTrimming(true);
            const request = beginRequest(requestRef);
            const isCurrent = () => requestRef.current === request;
            try {
                const newClipId = await postClipRequest(
                    `${server}/${wsKey}/trim`,
                    {
                        stream_id: selectedId,
                        clip_id: clipId,
                        file_format: fileFormat,
                        start: trimRegion.start,
                        end: trimRegion.end,
                    },
                    "trim",
                    { signal: request.controller.signal },
                );
                if (!isCurrent()) return;

                const url = downloadClipUrl(mediaBaseUrl, wsKey, selectedId, newClipId, fileFormat, clipName);
                window.location.href = url;
                handleReset();
            } catch (error) {
                if (!isCurrent() || isAbortError(error)) return;
                setCreationError(error.message);
            } finally {
                if (isCurrent()) setIsTrimming(false);
            }
        } else {
            const url = downloadClipUrl(mediaBaseUrl, wsKey, selectedId, clipId, fileFormat, clipName);
            window.location.href = url;
            handleReset();
        }
    };

    const handleResetTrim = () => {
        if (regions.current) {
            regions.current.clearRegions();
            regions.current.addRegion({
                start: 0,
                end: duration,
                color: "rgba(56, 212, 186, 0.4)",
                drag: true,
                resize: true,
            });
            setTrimRegion({ start: 0, end: duration });
            setStartInput("0");
            setEndInput(duration.toFixed(2));
        }
    };

    const handleStartBlur = () => {
        const val = parseFloat(startInput);
        if (isNaN(val) || val < 0 || val >= trimRegion.end) {
            setStartInput(trimRegion.start.toFixed(2));
            return;
        }
        setTrimRegion((prev) => ({ ...prev, start: val }));
        const region = regions.current?.getRegions()[0];
        if (region) region.setOptions({ start: val });
    };

    const handleEndBlur = () => {
        const val = parseFloat(endInput);
        if (isNaN(val) || val > duration || val <= trimRegion.start) {
            setEndInput(trimRegion.end.toFixed(2));
            return;
        }
        setTrimRegion((prev) => ({ ...prev, end: val }));
        const region = regions.current?.getRegions()[0];
        if (region) region.setOptions({ end: val });
    };

    const handlePlayPause = () => {
        if (!wavesurfer.current) return;
        isLooping.current = false;
        setLoopingActive(false);
        wavesurfer.current.playPause();
    };

    const handleVolumeChange = (_, value) => {
        const v = Array.isArray(value) ? value[0] : value;
        setVolume(v);
        volumeRef.current = v;
        wavesurfer.current?.setVolume(v);
    };

    const handleSeek = (_, value) => {
        const v = Array.isArray(value) ? value[0] : value;
        isSeekingRef.current = true;
        pendingSeekValueRef.current = v;
        wavesurfer.current?.setTime(v);
        // Coalesce display updates to one per animation frame. Without this, a
        // burst of pointer-move events from MUI Slider would call setCurrentTime
        // fast enough to trigger React's runaway-update guard.
        if (!seekRafRef.current) {
            seekRafRef.current = requestAnimationFrame(() => {
                seekRafRef.current = 0;
                setCurrentTime(pendingSeekValueRef.current);
            });
        }
    };

    const handleSeekCommitted = (_, value) => {
        const v = Array.isArray(value) ? value[0] : value;
        isSeekingRef.current = false;
        if (seekRafRef.current) {
            cancelAnimationFrame(seekRafRef.current);
            seekRafRef.current = 0;
        }
        setCurrentTime(v);
        wavesurfer.current?.setTime(v);
    };

    const formatTime = (seconds) => {
        if (!seconds || isNaN(seconds)) return "0:00.00";
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        const sStr = s.toFixed(2);
        return `${m}:${s < 10 ? "0" : ""}${sStr}`;
    };

    const handleReset = () => {
        // cleanup wavesurfer
        if (wavesurfer.current) {
            wavesurfer.current.destroy();
            wavesurfer.current = null;
        }

        setClipStartIndex(-1);
        setClipEndIndex(-1);
        handleClose();
    };

    // Every way out of the dialog (Cancel, the backdrop, Escape, a finished download) ends up here.
    const handleClose = () => {
        cancelRequest(requestRef);
        setIsCreating(false);
        setClipName("");
        setFileFormat("");
        setFormatError(false);
        setClipEndIndex(-1);
        setClipPopupOpen(false);
        setStep("config");
        setClipId(null);
        setClipFilename("");
        setIsLoaded(false);
        setCreationError("");
        setIsTrimming(false);
    };

    // Initialize WaveSurfer when entering 'preview'
    useEffect(() => {
        if (step === "preview" && clipId && waveformRef.current) {
            const container = waveformRef.current;
            // Clear previous if any
            container.innerHTML = "";

            // New stream URL format
            const url = playClipUrl(mediaBaseUrl, wsKey, selectedId, clipId, fileFormat);
            let audioUrl = url;

            const wsOptions = {
                container: container,
                waveColor: "#4f4f4f",
                progressColor: "#38d4ba", // Mint color
                height: 100,
                barWidth: 2,
                barGap: 1,
                // Native <audio controls> intentionally omitted. Chromium fully suppresses
                // keydown dispatch (even capture-phase) while its scrubber is mouse-held,
                // which broke our hotkeys. Verified via diagnostic logging. Replaced with
                // the custom transport bar below.
            };

            if (fileFormat === "mp4") {
                audioUrl = playClipUrl(mediaBaseUrl, wsKey, selectedId, clipId, "m4a");
            }
            if (fileFormat === "mp4" && videoRef.current) {
                videoRef.current.src = url;
            }
            wsOptions.url = audioUrl;

            const ws = WaveSurfer.create(wsOptions);

            // Sync video with audio
            if (fileFormat === "mp4" && videoRef.current) {
                const vid = videoRef.current;
                let lastSeek = 0;

                ws.on("play", () => vid.play());
                ws.on("pause", () => vid.pause());
                ws.on("timeupdate", (currentTime) => {
                    if (ws.isPlaying()) {
                        if (Math.abs(vid.currentTime - currentTime) > 0.2) {
                            vid.currentTime = currentTime;
                        }
                    } else {
                        // Throttle seeking during scrub to avoid "hundreds of requests"
                        // 150ms = ~6-7 updates per second, smooth enough but not spammy
                        const now = Date.now();
                        if (now - lastSeek > 150) {
                            vid.currentTime = currentTime;
                            lastSeek = now;
                        }
                    }
                });

                // Ensure sync on click/end of drag
                ws.on("interaction", (newTime) => {
                    if (!ws.isPlaying()) {
                        vid.currentTime = newTime;
                        lastSeek = Date.now();
                    }
                });
            }

            // Add Regions plugin
            const wsRegions = ws.registerPlugin(RegionsPlugin.create());
            regions.current = wsRegions;

            ws.on("decode", () => {
                const dur = ws.getDuration();
                setDuration(dur);
                // Create a region covering the whole file by default
                wsRegions.addRegion({
                    start: 0,
                    end: dur,
                    color: "rgba(56, 212, 186, 0.4)", // Transparent mint
                    drag: true,
                    resize: true,
                });
                setTrimRegion({ start: 0, end: dur });
                setStartInput("0");
                setEndInput(dur.toFixed(2));
                setIsLoaded(true);
            });

            wsRegions.on("region-updated", (region) => {
                setTrimRegion({ start: region.start, end: region.end });
                setStartInput(region.start.toFixed(2));
                setEndInput(region.end.toFixed(2));
            });

            wsRegions.on("region-clicked", (region, e) => {
                e.stopPropagation(); // prevent seek
                isLooping.current = false;
                setLoopingActive(false);
                region.play();
                // Reflect the jump immediately - wavesurfer's first `timeupdate`
                // after a seek lags by a frame or two, which made the slider thumb
                // visibly drift back to region.start instead of snapping.
                setCurrentTime(region.start);
            });

            wsRegions.on("region-out", (region) => {
                if (isLooping.current) {
                    region.play();
                    setCurrentTime(region.start);
                }
            });

            // Transport state for the custom control bar
            ws.on("play", () => setIsPlaying(true));
            ws.on("pause", () => setIsPlaying(false));
            ws.on("timeupdate", (t) => {
                if (!isSeekingRef.current) setCurrentTime(t);
            });
            ws.setVolume(volumeRef.current);

            wavesurfer.current = ws;

            return () => {
                isLooping.current = false;
                setLoopingActive(false);
                setIsPlaying(false);
                setCurrentTime(0);
                ws.destroy();
            };
        }
    }, [step, clipId, wsKey, fileFormat, selectedId, mediaBaseUrl]);

    // Keyboard controls
    useEffect(() => {
        /**
         * @param {KeyboardEvent} e
         */
        const handleKeyDown = (e) => {
            if (step !== "preview" || !isLoaded) return;

            const active = document.activeElement;

            if (transportRef.current?.contains(active)) {
                // Inside the transport bar, only skip the keys the focused widget natively
                // handles - let all other hotkeys (A/D/R/etc.) through so the user can
                // still trim while a slider thumb is focused. MUI Slider focuses a hidden
                // <input type="range">, so check both that and role="slider".
                if (e.code === "Space" && active instanceof HTMLButtonElement) return;
                const isSlider =
                    (active instanceof HTMLInputElement && active.type === "range") ||
                    active?.getAttribute("role") === "slider";
                if (isSlider && e.code.startsWith("Arrow")) return;
            } else if (
                // Outside the transport bar: skip when typing in form fields (e.g.
                // Start/End inputs) so cursor/value edits aren't hijacked.
                active instanceof HTMLInputElement ||
                active instanceof HTMLTextAreaElement ||
                active?.isContentEditable
            ) {
                return;
            }

            // Helper to get current region
            const getRegion = () => regions.current?.getRegions()[0];

            if (e.code === "Space") {
                e.preventDefault();
                if (e.shiftKey) {
                    const region = getRegion();
                    if (region) {
                        isLooping.current = true;
                        setLoopingActive(true);
                        region.play();
                    }
                } else {
                    isLooping.current = false;
                    setLoopingActive(false);
                    wavesurfer.current?.playPause();
                }
            } else if (e.code === "KeyA") {
                if (e.ctrlKey || e.metaKey) {
                    return;
                }
                // Set start to current time
                const region = getRegion();
                const currentTime = wavesurfer.current?.getCurrentTime();
                if (region && currentTime !== undefined) {
                    // Ensure start doesn't go past end
                    if (currentTime < region.end) {
                        region.setOptions({ start: currentTime });
                        setTrimRegion({ start: currentTime, end: region.end });
                        setStartInput(currentTime.toFixed(2));
                    }
                }
            } else if (e.code === "KeyD") {
                if (e.ctrlKey || e.metaKey) {
                    return;
                }
                // Set end to current time
                const region = getRegion();
                const currentTime = wavesurfer.current?.getCurrentTime();
                if (region && currentTime !== undefined) {
                    // Ensure end is after start
                    if (currentTime > region.start) {
                        region.setOptions({ end: currentTime });
                        setTrimRegion({ start: region.start, end: currentTime });
                        setEndInput(currentTime.toFixed(2));
                    }
                }
            } else if (e.code === "KeyR") {
                if (e.shiftKey) {
                    return;
                }
                // Reset trim
                if (regions.current && wavesurfer.current) {
                    const dur = wavesurfer.current.getDuration();
                    regions.current.clearRegions();
                    regions.current.addRegion({
                        start: 0,
                        end: dur,
                        color: "rgba(56, 212, 186, 0.4)",
                        drag: true,
                        resize: true,
                    });
                    setTrimRegion({ start: 0, end: dur });
                    setStartInput("0");
                    setEndInput(dur.toFixed(2));
                }
            } else if (e.code === "ArrowLeft") {
                e.preventDefault();
                if (e.altKey) {
                    // Shift region left
                    const region = getRegion();
                    if (region) {
                        const shift = 0.1;
                        let newStart = region.start - shift;
                        let newEnd = region.end - shift;

                        if (newStart < 0) {
                            newStart = 0;
                            newEnd = region.end - region.start;
                        }

                        if (region.start > 0) {
                            region.setOptions({ start: newStart, end: newEnd });
                            setTrimRegion({ start: newStart, end: newEnd });
                            setStartInput(newStart.toFixed(2));
                            setEndInput(newEnd.toFixed(2));
                        }
                    }
                } else {
                    wavesurfer.current?.skip(-0.1);
                }
            } else if (e.code === "ArrowRight") {
                e.preventDefault();
                if (e.altKey) {
                    // Shift region right
                    const region = getRegion();
                    if (region) {
                        const shift = 0.1;
                        const dur = wavesurfer.current?.getDuration() || 0;
                        let newStart = region.start + shift;
                        let newEnd = region.end + shift;

                        if (newEnd > dur) {
                            newEnd = dur;
                            newStart = dur - (region.end - region.start);
                        }

                        if (region.end < dur) {
                            region.setOptions({ start: newStart, end: newEnd });
                            setTrimRegion({ start: newStart, end: newEnd });
                            setStartInput(newStart.toFixed(2));
                            setEndInput(newEnd.toFixed(2));
                        }
                    }
                } else {
                    wavesurfer.current?.skip(0.1);
                }
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [step, isLoaded]);

    // Derived info for UI
    const infoText = useMemo(() => {
        if (!startLine || !endLine) return "";
        const sTime = unixToRelative(startLine.timestamp, startTime);
        const eTime = unixToRelative(endLine.timestamp, startTime);
        return `From ${sTime} to ${eTime}`;
    }, [startLine, endLine, startTime]);

    return (
        <Dialog open={clipPopupOpen} onClose={handleReset} maxWidth="md" fullWidth>
            <DialogTitle>Clip Editor</DialogTitle>
            <DialogContent>
                {step === "config" && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 1 }}>
                        <Typography variant="body1">
                            Creating a clip containing {1 + Math.abs(clipEndIndex - clipStartIndex)} lines.
                        </Typography>
                        <Typography variant="body2" sx={{ color: "text.secondary" }}>
                            {infoText}
                        </Typography>

                        <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, gap: 2 }}>
                            <TextField
                                label="Clip Name"
                                value={clipName}
                                onChange={(e) => setClipName(e.target.value)}
                                sx={{ flexGrow: 1 }}
                                autoFocus
                            />

                            <FormControl error={formatError} sx={{ minWidth: 150 }}>
                                <InputLabel id="format-select-label">File Format</InputLabel>
                                <Select
                                    labelId="format-select-label"
                                    value={fileFormat}
                                    label="File Format"
                                    onChange={(e) => {
                                        setFileFormat(e.target.value);
                                        setFormatError(false);
                                    }}
                                >
                                    <MenuItem value="mp3">MP3 (Audio)</MenuItem>
                                    <MenuItem value="m4a">M4A (Audio)</MenuItem>
                                    <MenuItem value="mp4" disabled={!hasVideo}>
                                        MP4 (Video)
                                    </MenuItem>
                                </Select>
                                {formatError && <FormHelperText>Please select a format.</FormHelperText>}
                            </FormControl>
                        </Box>
                        {creationError && (
                            <Typography
                                variant="body2"
                                color="error"
                                role="alert"
                                data-testid="clip-error"
                                sx={{ mt: 1, textAlign: "center" }}
                            >
                                {creationError}
                            </Typography>
                        )}
                    </Box>
                )}

                {step === "preview" && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 1 }}>
                        <Typography variant="subtitle1" gutterBottom>
                            Trim your clip
                            {clipFilename && (
                                <Typography component="span" variant="body2" color="textSecondary" sx={{ ml: 1 }}>
                                    Current File: {clipFilename}.{fileFormat}
                                </Typography>
                            )}
                            {loopingActive && (
                                <Typography
                                    component="span"
                                    variant="body2"
                                    sx={{ ml: 2, fontWeight: "bold", color: "primary.main" }}
                                >
                                    Looping, pause to stop
                                </Typography>
                            )}
                        </Typography>

                        {/* Video Player */}
                        {fileFormat === "mp4" && (
                            <Box sx={{ display: "flex", justifyContent: "center", mb: 2 }}>
                                <video
                                    ref={videoRef}
                                    style={{ maxWidth: "100%", maxHeight: "300px", borderRadius: "4px" }}
                                    controls={false}
                                    muted
                                />
                            </Box>
                        )}

                        {/* Waveform Container */}
                        <Box
                            sx={{
                                width: "100%",
                                minHeight: "100px",
                                bgcolor: "background.paper",
                                borderRadius: 1,
                                position: "relative",
                            }}
                        >
                            <div ref={waveformRef} style={{ width: "100%", height: "100%", minHeight: "100px" }} />
                            {!isLoaded && (
                                <Box
                                    sx={{
                                        position: "absolute",
                                        top: 0,
                                        left: 0,
                                        right: 0,
                                        bottom: 0,
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        zIndex: 5,
                                    }}
                                >
                                    <CircularProgress size={30} />
                                </Box>
                            )}
                        </Box>

                        {/* Transport bar (custom - avoids native <audio controls> shadow-DOM
                            keydown swallowing in Chromium). Uses a CSS grid so on mobile
                            the seek slider drops to its own full-width row, giving room to
                            grab the thumb. */}
                        <Box
                            ref={transportRef}
                            sx={{
                                display: "grid",
                                gridTemplateColumns: "auto auto 1fr auto auto",
                                gridTemplateAreas: {
                                    xs: `"play current . duration volume" "seek seek seek seek seek"`,
                                    sm: `"play current seek duration volume"`,
                                },
                                alignItems: "center",
                                columnGap: 2,
                                rowGap: 1,
                                bgcolor: "action.hover",
                                p: 1,
                                borderRadius: 1,
                            }}
                        >
                            <IconButton
                                onClick={handlePlayPause}
                                disabled={!isLoaded}
                                size="small"
                                aria-label={isPlaying ? "Pause" : "Play"}
                                sx={{ gridArea: "play" }}
                            >
                                {isPlaying ? <Pause /> : <PlayArrow />}
                            </IconButton>
                            <Typography
                                variant="body2"
                                sx={{
                                    gridArea: "current",
                                    minWidth: 55,
                                    fontVariantNumeric: "tabular-nums",
                                }}
                            >
                                {formatTime(currentTime)}
                            </Typography>
                            <Slider
                                value={Math.min(currentTime, duration || 0)}
                                min={0}
                                max={duration || 1}
                                step={0.01}
                                onChange={handleSeek}
                                onChangeCommitted={handleSeekCommitted}
                                disabled={!isLoaded}
                                size="small"
                                sx={{
                                    gridArea: "seek",
                                    // MUI's default ~150ms transition on the thumb/track means
                                    // 60Hz `timeupdate` events during playback retrigger the
                                    // animation faster than it finishes, so the thumb never
                                    // catches up. Snap-to-value matches actual playback position.
                                    "& .MuiSlider-thumb, & .MuiSlider-track": { transition: "none" },
                                }}
                                aria-label="Seek"
                            />
                            <Typography
                                variant="body2"
                                sx={{
                                    gridArea: "duration",
                                    minWidth: 55,
                                    fontVariantNumeric: "tabular-nums",
                                }}
                            >
                                {formatTime(duration)}
                            </Typography>
                            <Box
                                sx={{
                                    gridArea: "volume",
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 1,
                                    width: { xs: "auto", sm: 140 },
                                }}
                            >
                                <VolumeUp fontSize="small" />
                                <Slider
                                    value={volume}
                                    min={0}
                                    max={1}
                                    step={0.01}
                                    onChange={handleVolumeChange}
                                    size="small"
                                    aria-label="Volume"
                                    sx={{ display: { xs: "none", sm: "block" } }}
                                />
                            </Box>
                        </Box>

                        {/* Controls */}
                        <Box
                            sx={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                bgcolor: "action.hover",
                                p: 1,
                                borderRadius: 1,
                            }}
                        >
                            <Box
                                sx={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: { xs: 2, sm: 3 },
                                    width: "100%",
                                    justifyContent: "center",
                                    flexDirection: { xs: "column", sm: "row" },
                                }}
                            >
                                <Box sx={{ display: "flex", gap: 2 }}>
                                    <TextField
                                        label="Start"
                                        type="number"
                                        size="small"
                                        value={startInput}
                                        onChange={(e) => setStartInput(e.target.value)}
                                        onBlur={handleStartBlur}
                                        slotProps={{ htmlInput: { step: 0.01, min: 0, max: trimRegion.end } }}
                                        sx={{ width: 100 }}
                                    />
                                    <TextField
                                        label="End"
                                        type="number"
                                        size="small"
                                        value={endInput}
                                        onChange={(e) => setEndInput(e.target.value)}
                                        onBlur={handleEndBlur}
                                        slotProps={{ htmlInput: { step: 0.01, min: trimRegion.start, max: duration } }}
                                        sx={{ width: 100 }}
                                    />
                                </Box>
                                <Typography variant="body2" sx={{ minWidth: "120px", textAlign: "center" }}>
                                    Duration: <strong>{(trimRegion.end - trimRegion.start).toFixed(2)}s</strong>
                                </Typography>
                                <Button
                                    size="small"
                                    onClick={handleResetTrim}
                                    color="inherit"
                                    sx={{ ml: { xs: 0, sm: 2 } }}
                                    startIcon={<RestartAlt />}
                                >
                                    Reset Trim
                                </Button>
                            </Box>
                        </Box>

                        <Typography
                            variant="caption"
                            sx={{ display: "block", textAlign: "center", mt: 0.5, color: "text.secondary" }}
                        >
                            <strong>Keyboard Controls:</strong>{" "}
                            <Box component="span" sx={{ color: "primary.main", fontWeight: "bold" }}>
                                Space
                            </Box>{" "}
                            (Play/Pause),{" "}
                            <Box component="span" sx={{ color: "primary.main", fontWeight: "bold" }}>
                                Shift+Space
                            </Box>{" "}
                            (Play Region),{" "}
                            <Box component="span" sx={{ color: "primary.main", fontWeight: "bold" }}>
                                &larr;/&rarr;
                            </Box>{" "}
                            (Seek),{" "}
                            <Box component="span" sx={{ color: "primary.main", fontWeight: "bold" }}>
                                Alt+&larr;/&rarr;
                            </Box>{" "}
                            (Move Selection),{" "}
                            <Box component="span" sx={{ color: "primary.main", fontWeight: "bold" }}>
                                A/D
                            </Box>{" "}
                            (Set Start/End),{" "}
                            <Box component="span" sx={{ color: "primary.main", fontWeight: "bold" }}>
                                R
                            </Box>{" "}
                            (Reset)
                        </Typography>
                        {fileFormat === "mp4" && (
                            <Typography
                                variant="caption"
                                sx={{ display: "block", textAlign: "center", color: "warning.main" }}
                            >
                                Video trims may not be frame-accurate. The start of the clip may be slightly earlier
                                than selected due to video keyframe alignment.
                            </Typography>
                        )}
                        {creationError && (
                            <Typography
                                variant="body2"
                                color="error"
                                role="alert"
                                data-testid="clip-error"
                                sx={{ mt: 1, textAlign: "center" }}
                            >
                                {creationError}
                            </Typography>
                        )}
                    </Box>
                )}
            </DialogContent>

            <DialogActions sx={{ justifyContent: "space-between", px: 3, pb: 2 }}>
                <Button onClick={handleReset} color="inherit">
                    Cancel
                </Button>

                {step === "config" ? (
                    <>
                        <Button
                            onClick={() => processClipCreation(true)}
                            color="primary"
                            disabled={isCreating}
                            startIcon={isCreating && <CircularProgress size={20} />}
                        >
                            {isCreating ? "Processing..." : "Direct Download"}
                        </Button>
                        <Button
                            onClick={() => processClipCreation(false)}
                            variant="contained"
                            disabled={isCreating}
                            startIcon={isCreating && <CircularProgress size={20} />}
                        >
                            {isCreating ? "Processing..." : "Trim Clip"}
                        </Button>
                    </>
                ) : (
                    <Button
                        onClick={handleDownload}
                        variant="contained"
                        color="primary"
                        disabled={!isLoaded || isTrimming}
                        startIcon={isTrimming && <CircularProgress size={20} />}
                    >
                        {isTrimming ? "Trimming..." : "Download Clip"}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
};

export default ClipperPopup;
