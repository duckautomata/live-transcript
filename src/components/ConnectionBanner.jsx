import { Alert, Box, Button } from "@mui/material";
import { useAppStore } from "../store/store";

/**
 * Shown over the last transcript while the connection is down. The page keeps retrying on its own with a
 * growing wait; "Retry" skips the wait.
 */
export default function ConnectionBanner() {
    const requestReconnect = useAppStore((state) => state.requestReconnect);

    return (
        <Box
            sx={{
                position: "fixed",
                top: 16,
                right: 16,
                zIndex: 9999,
                maxWidth: 300,
            }}
        >
            <Alert
                severity="warning"
                variant="filled"
                data-testid="connection-banner"
                action={
                    <Button
                        color="inherit"
                        size="small"
                        onClick={requestReconnect}
                        data-testid="connection-banner-retry"
                        sx={{ py: 0 }}
                    >
                        Retry
                    </Button>
                }
                sx={{
                    py: 0,
                    px: 2,
                    fontSize: "0.875rem",
                    boxShadow: 3,
                    alignItems: "center",
                }}
            >
                Lost connection. Reconnecting
                <span className="loading-dots" />
            </Alert>
        </Box>
    );
}
