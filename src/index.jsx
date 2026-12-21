import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import { basename } from "./config";
import ErrorBoundary from "./components/ErrorBoundary";

createRoot(document.getElementById("root")).render(
    <StrictMode>
        <BrowserRouter basename={basename}>
            {/* Last resort for an error outside the page area (a dialog, the sidebar): a notice, never a blank page. */}
            <ErrorBoundary fullPage>
                <App />
            </ErrorBoundary>
        </BrowserRouter>
    </StrictMode>,
);
