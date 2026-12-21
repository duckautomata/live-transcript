import { Component } from "react";
import { Box, Button, Typography } from "@mui/material";
import { ErrorOutlineOutlined, Refresh } from "@mui/icons-material";
import { LOG_ERROR } from "../logic/debug";

/**
 * Keeps a render error in one part of the page from unmounting the whole app (React drops the entire
 * tree when nothing catches it, leaving a blank page). The part that failed shows a short notice with a
 * way out instead; everything around it - the sidebar, the dialogs - keeps working.
 *
 * `resetKey` clears the error when it changes (pass the location), so navigating anywhere else gives the
 * part a fresh start. React error boundaries are still class-only.
 */
export default class ErrorBoundary extends Component {
    /**
     * @param {object} props
     * @param {import("react").ReactNode} props.children
     * @param {string} [props.resetKey] - clears the error when it changes
     * @param {boolean} [props.fullPage] - fill the window (the last-resort boundary around the whole app)
     */
    constructor(props) {
        super(props);
        this.state = { error: null, resetKey: props.resetKey };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    static getDerivedStateFromProps(props, state) {
        if (props.resetKey !== state.resetKey) {
            return { error: null, resetKey: props.resetKey };
        }
        return null;
    }

    componentDidCatch(error, info) {
        LOG_ERROR("Render error caught by ErrorBoundary", error, info?.componentStack);
    }

    render() {
        if (!this.state.error) return this.props.children;

        return (
            <Box
                role="alert"
                data-testid="error-boundary"
                sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    gap: 1,
                    px: 2,
                    minHeight: this.props.fullPage ? "100vh" : "50vh",
                }}
            >
                <ErrorOutlineOutlined color="error" sx={{ fontSize: 60, mb: 1 }} />
                <Typography variant="h5" component="h2">
                    Something went wrong
                </Typography>
                <Typography sx={{ color: "text.secondary", maxWidth: 480 }}>
                    This page ran into a problem and could not be shown. Trying again usually fixes it; if it keeps
                    happening, reload the page.
                </Typography>
                <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
                    <Button
                        variant="contained"
                        onClick={() => this.setState({ error: null })}
                        data-testid="error-boundary-retry"
                    >
                        Try again
                    </Button>
                    <Button
                        variant="outlined"
                        startIcon={<Refresh />}
                        onClick={() => window.location.reload()}
                        data-testid="error-boundary-reload"
                    >
                        Reload page
                    </Button>
                </Box>
            </Box>
        );
    }
}
