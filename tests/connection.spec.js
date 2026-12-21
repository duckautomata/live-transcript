import { test, expect } from "./custom-test";
import { loadInDevmode, waitForFullSync } from "./helper";
import * as mockconst from "./mocks/mockconst";

// These drive the mocked WebSocket (page.mockSockets), so they only run against the mocks.
test.skip(process.env.MOCK_API !== "true", "needs the mocked WebSocket");

/** Send a server event on the newest mocked connection. */
async function serverSends(page, event, data) {
    page.mockSockets.at(-1).send(JSON.stringify({ event, data }));
}

test.describe("Connection", () => {
    test("comes back on its own after the server drops it, keeping the transcript up meanwhile", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        expect(page.mockSockets).toHaveLength(1);

        // A deploy restarts the server: the connection drops, the transcript stays on screen under a banner.
        page.mockSockets[0].close();
        await expect(page.getByTestId("connection-banner")).toBeVisible();
        await expect(page.getByRole("heading", { name: mockconst.title })).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();

        // The first retry comes after about a second (jittered), with no reload.
        await expect.poll(() => page.mockSockets.length, { timeout: 5000 }).toBe(2);
        await waitForFullSync(page);
        await expect(page.getByTestId("connection-banner")).toHaveCount(0);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("says when the server cannot be reached, keeps trying, and Retry now connects at once", async ({ page }) => {
        let down = true;
        await loadInDevmode(page, mockconst.keyName, async (p) => {
            // While the "server" is down, every connection is dropped as soon as it opens.
            p.mockSocketHandler = (ws) => {
                if (!down) return false;
                ws.close();
                return true;
            };
        });

        // A few quick failures later the page says so, instead of spinning on "Connecting..." forever.
        await expect(page.getByTestId("connection-offline")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId("connection-offline")).toContainText("Still trying");
        const attempts = page.mockSockets.length;
        expect(attempts).toBeGreaterThanOrEqual(3);

        // It does not give up: it keeps retrying on its own.
        await expect.poll(() => page.mockSockets.length, { timeout: 10_000 }).toBeGreaterThan(attempts);

        // The server is back; Retry now skips the remaining wait.
        down = false;
        await page.getByTestId("connection-retry").click();
        await waitForFullSync(page);
        await expect(page.getByTestId("connection-offline")).toHaveCount(0);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("reconnects as soon as the browser is back online", async ({ page }) => {
        let down = true;
        await loadInDevmode(page, mockconst.keyName, async (p) => {
            p.mockSocketHandler = (ws) => {
                if (!down) return false;
                ws.close();
                return true;
            };
        });
        await expect(page.getByTestId("connection-offline")).toBeVisible({ timeout: 15_000 });

        // The backoff is at least two seconds by now, so a connection within a second came from the event.
        down = false;
        const attempts = page.mockSockets.length;
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await expect.poll(() => page.mockSockets.length, { timeout: 1000 }).toBe(attempts + 1);
        await waitForFullSync(page);
    });

    test("back online, a connection that only looks open is replaced", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName, async (p, mockData) => {
            // The first connection syncs and then goes silent, like a socket whose network went away
            // without the browser noticing: it never answers a ping.
            p.mockSocketHandler = (ws, count) => {
                if (count !== 1) return false;
                setTimeout(() => ws.send(JSON.stringify(mockData.currentStream)), 10);
                return true;
            };
        });
        await waitForFullSync(page);

        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        // The ping goes unanswered for ten seconds, so the page reconnects.
        await expect.poll(() => page.mockSockets.length, { timeout: 15_000 }).toBe(2);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("back online, a working connection is kept", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        // The mocked server answers the ping, so there is no reason to resync.
        await page.waitForTimeout(11_000);
        expect(page.mockSockets).toHaveLength(1);
        await expect(page.getByTestId("connection-banner")).toHaveCount(0);
    });
});

test.describe("Admin stream edits", () => {
    test("an edit to the current stream reaches a connected viewer", async ({ page }) => {
        let current;
        await loadInDevmode(page, mockconst.keyName, async (_p, mockData) => {
            current = mockData.currentStream.data;
        });
        await waitForFullSync(page);
        await page.getByTestId("transcript-tab-pagination").click();

        const timestamp = page.getByTestId(`line-timestamp-${mockconst.emptyLineId}`);
        await expect(timestamp).toBeVisible();
        const before = await timestamp.innerText();

        // The admin corrects the title and moves the start time an hour earlier.
        await serverSends(page, "updatedStream", {
            streamId: current.streamId,
            streamTitle: "Corrected title",
            startTime: String(Number(current.startTime) - 3600),
            mediaType: "video",
            isLive: false,
        });

        await expect(page.getByRole("heading", { name: "Corrected title" })).toBeVisible();
        // Relative timestamps are computed from the start time, so every line moves an hour later.
        await expect(timestamp).not.toHaveText(before);
        const hours = (text) => Number(/(\d+)h/.exec(text)?.[1] ?? 0);
        expect(hours(await timestamp.innerText())).toBe(hours(before) + 1);
    });

    test("an edit to a past stream renames it in the stream list", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await page.getByRole("combobox").click();
        await expect(page.getByRole("option", { name: mockconst.pastStreamTitle })).toBeVisible();

        // The open list updates in place.
        await serverSends(page, "updatedStream", {
            streamId: mockconst.pastStreamId,
            streamTitle: "Renamed past stream",
            startTime: "1700000000",
            mediaType: "video",
            isLive: false,
        });
        await expect(page.getByRole("option", { name: "Renamed past stream" })).toBeVisible();
        await expect(page.getByRole("option", { name: mockconst.pastStreamTitle })).toHaveCount(0);

        // The current stream is untouched.
        await page.keyboard.press("Escape");
        await expect(page.getByRole("heading", { name: mockconst.title })).toBeVisible();
    });
});

test.describe("Error boundary", () => {
    test("a page that fails to render shows a notice, and navigating away recovers", async ({ page }) => {
        // A transcript of junk entries makes the transcript view throw while rendering.
        page.allowConsoleError("Cannot read properties of null");
        page.allowConsoleError("null is not an object");
        await loadInDevmode(page, mockconst.keyName, async (p) => {
            await p.route(`**/transcript/${mockconst.pastStreamId}`, (route) => route.fulfill({ json: [null, null] }));
        });
        await waitForFullSync(page);

        await page.getByRole("combobox").click();
        await page.getByRole("option", { name: mockconst.pastStreamTitle }).click();

        // Without a boundary React unmounts everything and the page goes blank.
        await expect(page.getByTestId("error-boundary")).toBeVisible();
        await expect(page.getByTestId("error-boundary")).toContainText("Something went wrong");
        await expect(page.getByTestId("page-button-home")).toBeAttached();

        // Back to the live stream: a new location gives the page a fresh start.
        await page.goBack();
        await expect(page.getByTestId("error-boundary")).toHaveCount(0);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });
});
