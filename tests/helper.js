/**
 * @typedef {import("@playwright/test").Page} Page
 * @typedef {import("@playwright/test").TestInfo} TestInfo
 */

import { expect } from "playwright/test";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const devSettings = {
    state: {
        theme: "system",
        density: "standard",
        timeFormat: "relative",
        enableTagHelper: true,
        defaultOffset: "-20",
        sidebarOpen: false,
        devMode: true,
        useVirtualList: true,
    },
    version: 0,
};

/**
 * Load the page in devmode
 * @param {Page} page
 * @param {string} pathUrl
 * @param {(page: Page, mockData?: object) => Promise<void>} [setup] - registers extra route mocks. It runs after
 *   the favicon warm-up and before the real navigation: a route registered before that first navigation aborts it.
 *   With MOCK_API it also receives the mock data, which it may mutate before the websocket mock sends it.
 */
export async function loadInDevmode(page, pathUrl, setup) {
    // We need to first load a page to set the devmode. We use the favicon since this is the lightest page possible.
    // Then we go to the actual page after devmode is set.
    await page.goto("favicon.ico");
    await page.evaluate((value) => {
        window.localStorage.setItem("live-transcript-settings", value);
    }, JSON.stringify(devSettings));

    if (process.env.MOCK_API != "true") {
        if (setup) await setup(page);
        await page.goto(pathUrl);
        return;
    }

    // Setup network mocking for a stable testing environment
    const mockDataStr = await fs.readFile(path.resolve(__dirname, "mocks/mockData.json"), "utf8");
    const mockData = JSON.parse(mockDataStr);

    // Mock Websockets. Every connection the page opens is kept in `page.mockSockets` (oldest first), so a
    // test can push server events with `page.mockSockets.at(-1).send(...)` or drop one with `.close()`.
    // A test may set `page.mockSocketHandler(ws, count)` to take over new connections: when it returns
    // true the default sync is not sent (e.g. to refuse connections while the "server" is down).
    const sockets = [];
    page.mockSockets = sockets;
    await page.routeWebSocket(/.*/, (ws) => {
        sockets.push(ws);
        if (page.mockSocketHandler && page.mockSocketHandler(ws, sockets.length)) return;

        ws.onMessage(async (msg) => {
            // handle any client-to-server WS messages here if needed (e.g., ping)
            if (typeof msg === "string") {
                try {
                    const parsed = JSON.parse(msg);
                    if (parsed.event === "ping") {
                        ws.send(JSON.stringify({ event: "pong", data: { timestamp: parsed.data.timestamp } }));
                    }
                    // oxlint-disable-next-line no-unused-vars
                } catch (e) {
                    // oxlint-disable-next-line no-empty
                }
            }
        });

        if (mockData.currentStream) {
            const partialSync = { ...mockData.currentStream, event: "partialSync" };
            setTimeout(() => ws.send(JSON.stringify(partialSync)), 10);
            setTimeout(() => ws.send(JSON.stringify(mockData.currentStream)), 100);
        }
        if (mockData.pastStreams) {
            setTimeout(() => ws.send(JSON.stringify(mockData.pastStreams)), 200);
        }
    });

    // Mock Clipping Endpoints
    await page.route("**/clip", async (route) => {
        await route.fulfill({ json: { status: "success", clip_id: "test_clip" } });
    });

    await page.route("**/trim", async (route) => {
        await route.fulfill({ json: { status: "success", clip_id: "test_trimmed_clip" } });
    });

    // Mock the Stream Tracker schedule so lateness metrics are deterministic
    const mockScheduleCsv = await fs.readFile(path.resolve(__dirname, "mocks/mockSchedule.csv"), "utf8");
    await page.route("**/*.csv", async (route) => {
        await route.fulfill({ body: mockScheduleCsv, contentType: "text/csv" });
    });

    // Mock Past Transcripts Endpoint. Like the server, a stream it does not have is a 404.
    await page.route("**/transcript/*", async (route) => {
        if (route.request().resourceType() === "fetch" || route.request().resourceType() === "xhr") {
            const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop());
            const known = (mockData.pastStreams?.data?.streams || []).some((s) => s.streamId === id);
            if (!known) {
                await route.fulfill({ status: 404, contentType: "text/plain", body: "Stream not found\n" });
                return;
            }
            await route.fulfill({ json: mockData.pastStreamTranscript || [] });
        } else {
            await route.fallback();
        }
    });

    function getHeaders(route) {
        return route.request().url().includes("download=true") ? { "Content-Disposition": "attachment" } : undefined;
    }

    // Mock Images using a local placeholder image
    const mockImageBuffer = await fs.readFile(path.resolve(__dirname, "mocks/mockImage.jpg"));
    await page.route("**/*.{jpg,png,jpeg,webp}*", async (route) => {
        if (route.request().resourceType() === "script") {
            return route.fallback();
        }
        await route.fulfill({
            body: mockImageBuffer,
            contentType: "image/jpeg",
            headers: getHeaders(route),
        });
    });

    // Mock Audio/Video assets
    const mockAudioMp3Buffer = await fs.readFile(path.resolve(__dirname, "mocks/mockAudio.mp3"));
    await page.route("**/*.mp3*", async (route) => {
        if (route.request().resourceType() === "script") {
            return route.fallback();
        }
        await route.fulfill({
            body: mockAudioMp3Buffer,
            contentType: "audio/mpeg",
            headers: getHeaders(route),
        });
    });

    const mockAudioM4aBuffer = await fs.readFile(path.resolve(__dirname, "mocks/mockAudio.m4a"));
    await page.route("**/*.m4a*", async (route) => {
        if (route.request().resourceType() === "script") {
            return route.fallback();
        }
        await route.fulfill({
            body: mockAudioM4aBuffer,
            contentType: "audio/mp4",
            headers: getHeaders(route),
        });
    });

    const mockVideoMp4Buffer = await fs.readFile(path.resolve(__dirname, "mocks/mockVideo.mp4"));
    await page.route("**/*.mp4*", async (route) => {
        if (route.request().resourceType() === "script") {
            return route.fallback();
        }
        await route.fulfill({
            body: mockVideoMp4Buffer,
            contentType: "video/mp4",
            headers: getHeaders(route),
        });
    });

    if (setup) await setup(page, mockData);
    await page.goto(pathUrl);
}

/**
 * Wait for the page to be fully synced
 * @param {Page} page
 */
export async function waitForFullSync(page) {
    await expect(page.getByTestId("synced-icon")).toBeVisible();
}

/**
 * Take screenshots of the page in both light and dark mode
 * @param {Page} page
 * @param {TestInfo} testInfo
 * @param {string} name
 */
export async function takeScreenshots(page, testInfo, name) {
    if (process.env.CI) return;

    // Light Mode. We need to wait for the page to update to the color scheme.
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(250);
    await testInfo.attach(`${name}-light`, { body: await page.screenshot(), contentType: "image/png" });

    // Dark Mode
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(250);
    await testInfo.attach(`${name}-dark`, { body: await page.screenshot(), contentType: "image/png" });
}

/**
 * Set the stream to live or offline
 * @param {Page} page
 * @param {boolean} isMobile
 * @param {boolean} isLive
 */
export async function setStreamLive(page, isMobile, isLive) {
    if (isMobile) {
        await page.getByTestId("sidebar-open-button").click();
    }

    await page.getByTestId("page-button-devTools").click();
    await expect(page.getByTestId("devtools-title")).toBeVisible();
    if (isLive) {
        await page.getByTestId("devtools-is-live").getByRole("switch").check();
    } else {
        await page.getByTestId("devtools-is-live").getByRole("switch").uncheck();
    }
    await expect(page.getByTestId("devtools-is-live").getByRole("switch")).toBeChecked({ checked: isLive });
    await page.getByTestId("devtools-close").click();

    if (isMobile) {
        await page.getByTestId("sidebar-collapse-button").click();
    }
}

/**
 * Simulate live mode
 * @param {Page} page
 * @param {boolean} isMobile
 * @param {number} startId
 * @param {number} interval
 */
export async function simulateLive(page, isMobile, startId, interval) {
    if (isMobile) {
        await page.getByTestId("sidebar-open-button").click();
    }

    await page.getByTestId("page-button-devTools").click();
    await expect(page.getByTestId("devtools-title")).toBeVisible();

    const startIdInput = page.getByTestId("devtools-sim-start-id").getByRole("spinbutton");
    await startIdInput.click();
    await startIdInput.press("ControlOrMeta+a");
    await startIdInput.fill(String(startId));

    const intervalInput = page.getByTestId("devtools-sim-interval").getByRole("spinbutton");
    await intervalInput.click();
    await intervalInput.press("ControlOrMeta+a");
    await intervalInput.fill(String(interval));

    await page.getByTestId("devtools-start-sim").click();
    await page.getByTestId("devtools-close").click();

    if (isMobile) {
        await page.getByTestId("sidebar-collapse-button").click();
    }
}

/**
 * Stop simulate live mode
 * @param {Page} page
 * @param {boolean} isMobile
 */
export async function stopSimulateLive(page, isMobile) {
    if (isMobile) {
        await page.getByTestId("sidebar-open-button").click();
    }

    await page.getByTestId("page-button-devTools").click();
    await expect(page.getByTestId("devtools-title")).toBeVisible();
    await page.getByTestId("devtools-stop-sim").click();
    await page.getByTestId("devtools-close").click();

    if (isMobile) {
        await page.getByTestId("sidebar-collapse-button").click();
    }
}

/**
 * Set the media type
 * @param {Page} page
 * @param {boolean} isMobile
 * @param {"None" | "Audio" | "Video"} mediaType
 */
export async function setMediaType(page, isMobile, mediaType) {
    if (isMobile) {
        await page.getByTestId("sidebar-open-button").click();
    }

    await page.getByTestId("page-button-devTools").click();
    await expect(page.getByTestId("devtools-title")).toBeVisible();
    await page.getByTestId("devtools-media-type").getByRole("combobox").click();
    await page.getByRole("option", { name: mediaType }).click();
    await expect(page.getByTestId("devtools-media-type").getByRole("combobox")).toHaveText(mediaType);
    await page.getByTestId("devtools-close").click();

    if (isMobile) {
        await page.getByTestId("sidebar-collapse-button").click();
    }
}

/**
 * Set the media availability
 * @param {Page} page
 * @param {boolean} isMobile
 * @param {number[]} ids
 * @param {boolean} available
 */
export async function setMediaAvailability(page, isMobile, ids, available) {
    if (isMobile) {
        await page.getByTestId("sidebar-open-button").click();
    }
    await page.getByTestId("page-button-devTools").click();
    await expect(page.getByTestId("devtools-title")).toBeVisible();

    const idsInput = page.getByTestId("devtools-media-ids");
    await idsInput.click();
    await idsInput.press("ControlOrMeta+a");
    await page.keyboard.type(ids.join(","));

    if (available) {
        await page.getByTestId("devtools-media-available").getByRole("switch").check();
    } else {
        await page.getByTestId("devtools-media-available").getByRole("switch").uncheck();
    }

    await page.getByTestId("devtools-set-media-availability").click();

    await page.getByTestId("devtools-close").click();
    if (isMobile) {
        await page.getByTestId("sidebar-collapse-button").click();
    }
}

/**
 * Replace `navigator.clipboard.writeText` with a stub that records the copied text in `window.__copiedText`.
 * Headless browsers do not grant clipboard access, so this is the only reliable way to assert what was copied.
 * Must be called BEFORE the page is loaded so the stub is installed on every document the page loads.
 * @param {Page} page
 */
export async function stubClipboard(page) {
    await page.addInitScript(() => {
        const writeText = (text) => {
            window.__copiedText = String(text);
            return Promise.resolve();
        };
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
            writable: true,
        });
    });
}

/**
 * Read back the text captured by `stubClipboard`. Resolves to `undefined` when nothing was copied yet.
 * @param {Page} page
 * @returns {Promise<string | undefined>}
 */
export async function readCopiedText(page) {
    return page.evaluate(() => window.__copiedText);
}
