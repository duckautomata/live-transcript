import { Box, Button, Divider, Skeleton, Typography } from "@mui/material";
import { CloudOff, Refresh } from "@mui/icons-material";
import TranscriptSkeleton from "./TranscriptSkeleton";
import { useAppStore } from "../../store/store";

/**
 * Skeleton for the View component.
 * Handles offline/connecting states and renders TranscriptSkeleton.
 * @param {object} props
 * @param {'online' | 'loading' | 'connecting' | 'reconnecting' | 'offline'} [props.serverStatus] - Current server connection status.
 */
export default function ViewSkeleton({ serverStatus = "loading" }) {
    const requestReconnect = useAppStore((state) => state.requestReconnect);
    const isOffline = serverStatus === "offline";
    const statusText = serverStatus === "connecting" ? "Connecting..." : "Loading Transcript...";

    return (
        <>
            {isOffline ? (
                // The connection keeps retrying in the background (with a growing wait), so this is never a
                // dead end; the button only skips the wait.
                <Box
                    data-testid="connection-offline"
                    sx={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        textAlign: "center",
                        height: "50vh",
                        px: 2,
                    }}
                >
                    <CloudOff color="error" sx={{ fontSize: 60, mb: 2 }} />
                    <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
                        Can&apos;t Reach the Server
                    </Typography>
                    <Typography sx={{ color: "text.secondary" }}>
                        Still trying - the transcript will load on its own once the server is back.
                    </Typography>
                    <Button
                        variant="outlined"
                        startIcon={<Refresh />}
                        onClick={requestReconnect}
                        data-testid="connection-retry"
                        sx={{ mt: 2 }}
                    >
                        Retry now
                    </Button>
                </Box>
            ) : (
                <Box sx={{ height: "95vh", overflow: "hidden" }}>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                        <Skeleton variant="text" width="90%" height={40} sx={{ mb: 1 }} />
                        <Typography variant="h5" color="primary" sx={{ mb: 1 }}>
                            {statusText}
                        </Typography>
                    </Box>
                    <Divider />
                    <TranscriptSkeleton />
                </Box>
            )}
        </>
    );
}
