import { test, expect } from "./custom-test";
import {
    loadInDevmode,
    readCopiedText,
    setMediaAvailability,
    setMediaType,
    setStreamLive,
    simulateLive,
    stubClipboard,
    takeScreenshots,
    waitForFullSync,
} from "./helper";
import * as mockconst from "./mocks/mockconst";

test("Transcript page loads", async ({ page }, testInfo) => {
    await loadInDevmode(page, mockconst.keyName);
    await waitForFullSync(page);
    await expect(page).toHaveURL(new RegExp(`${mockconst.keyName}`));
    await expect(page.getByText(mockconst.title)).toBeVisible();

    const paginationTab = page.getByTestId("transcript-tab-pagination");
    const virtualTab = page.getByTestId("transcript-tab-virtual");
    const visualTab = page.getByTestId("transcript-tab-visual");

    await paginationTab.click();
    await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    await takeScreenshots(page, testInfo, "transcript-pagination");

    await virtualTab.click();
    await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    await takeScreenshots(page, testInfo, "transcript-virtual");

    await visualTab.click();
    await expect(page.getByTestId(`transcript-frame-${mockconst.emptyLineId}`)).toBeVisible();
    await takeScreenshots(page, testInfo, "transcript-visual");
});

test.describe("Transcript search", () => {
    test("filters transcript in all views", async ({ page }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await expect(searchInput).toBeVisible();

        const paginationTab = page.getByTestId("transcript-tab-pagination");
        const virtualTab = page.getByTestId("transcript-tab-virtual");
        const visualTab = page.getByTestId("transcript-tab-visual");

        // Pagination
        await paginationTab.click();
        await searchInput.fill(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        let numOfLines = await page.locator('[data-testid^="transcript-line-"]').count();
        expect(numOfLines).toBe(mockconst.searchTermSize);
        await takeScreenshots(page, testInfo, "search-pagination");
        await page.getByTestId("clear-search").click();
        numOfLines = await page.locator('[data-testid^="transcript-line-"]').count();
        expect(numOfLines).toBeGreaterThan(mockconst.searchTermSize);

        // Virtual
        await virtualTab.click();
        await searchInput.fill(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        numOfLines = await page.locator('[data-testid^="transcript-line-"]').count();
        expect(numOfLines).toBe(mockconst.searchTermSize);
        await takeScreenshots(page, testInfo, "search-virtual");
        await page.getByTestId("clear-search").click();
        numOfLines = await page.locator('[data-testid^="transcript-line-"]').count();
        expect(numOfLines).toBeGreaterThan(mockconst.searchTermSize);

        // Visual
        await visualTab.click();
        await searchInput.fill(mockconst.searchTerm);
        await page.waitForTimeout(250); // this needs to be here to allow the page to update since toBe doesn't retry.
        await expect(page.getByTestId(`transcript-frame-${mockconst.searchLineId}`)).toBeVisible();
        numOfLines = await page.locator('[data-testid^="transcript-frame-"]').count();
        expect(numOfLines).toBe(mockconst.searchTermSize);
        await takeScreenshots(page, testInfo, "search-visual");
        await page.getByTestId("clear-search").click();
        await page.waitForTimeout(250); // this needs to be here to allow the page to update since toBe doesn't retry.
        numOfLines = await page.locator('[data-testid^="transcript-frame-"]').count();
        expect(numOfLines).toBeGreaterThan(mockconst.searchTermSize);
    });

    test("keeps search text between tabs", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await expect(searchInput).toBeVisible();
        await searchInput.fill(mockconst.searchTerm);

        const paginationTab = page.getByTestId("transcript-tab-pagination");
        const virtualTab = page.getByTestId("transcript-tab-virtual");
        const visualTab = page.getByTestId("transcript-tab-visual");

        // Pagination
        await paginationTab.click();
        let searchText = await searchInput.inputValue();
        expect(searchText).toBe(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        let numOfLines = await page.locator('[data-testid^="transcript-line-"]').count();
        expect(numOfLines).toBe(mockconst.searchTermSize);

        // Virtual
        await virtualTab.click();
        searchText = await searchInput.inputValue();
        expect(searchText).toBe(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        numOfLines = await page.locator('[data-testid^="transcript-line-"]').count();
        expect(numOfLines).toBe(mockconst.searchTermSize);

        // Visual
        await visualTab.click();
        await page.waitForTimeout(250); // this needs to be here to allow the page to update since toBe doesn't retry.
        searchText = await searchInput.inputValue();
        expect(searchText).toBe(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-frame-${mockconst.searchLineId}`)).toBeVisible();
        numOfLines = await page.locator('[data-testid^="transcript-frame-"]').count();
        expect(numOfLines).toBe(mockconst.searchTermSize);
    });

    test("jump to line in virtual views", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await expect(searchInput).toBeVisible();

        // Virtual
        const virtualTab = page.getByTestId("transcript-tab-virtual");
        await virtualTab.click();
        await page.waitForTimeout(500); // Needed to ensure virtual list is fully loaded. Otherwise it'll jump to the end after the jump to line.
        await searchInput.fill(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();

        const menuButton = page.getByTestId(`line-button-${mockconst.searchLineId}`);
        await expect(menuButton).toBeVisible();
        await menuButton.click();
        const jumpButton = page.getByText("Jump to line");
        await jumpButton.click();

        // we jump to the top, so the virtual view will not render -1.
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId + 1}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId + 2}`)).toBeVisible();
        expect(await searchInput.inputValue()).toBe("");

        // Visual
        const visualTab = page.getByTestId("transcript-tab-visual");
        await visualTab.click();
        await searchInput.fill(mockconst.searchTerm);

        const frame = page.getByTestId(`transcript-frame-${mockconst.searchLineId}`);
        await expect(frame).toBeVisible();
        await frame.click();
        const frameMenuButton = page.getByTestId(`line-button-${mockconst.searchLineId}`);
        await frameMenuButton.click();
        const frameJumpButton = page.getByText("Jump to line");
        await frameJumpButton.click();

        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId + 1}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId + 2}`)).toBeVisible();
        expect(await searchInput.inputValue()).toBe("");
    });

    test("jump to line in pagination view", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await expect(searchInput).toBeVisible();

        const paginationTab = page.getByTestId("transcript-tab-pagination");
        await paginationTab.click();

        // Top of page jump
        await searchInput.fill(mockconst.paginationSearchTop);
        const topLine = page.getByTestId(`transcript-line-${mockconst.paginationTopLineId}`);
        await expect(topLine).toBeVisible();
        const topMenuButton = page.getByTestId(`line-button-${mockconst.paginationTopLineId}`);
        await topMenuButton.click();
        const topJumpButton = page.getByText("Jump to line");
        await topJumpButton.click();

        await expect(page.getByTestId(`transcript-line-${mockconst.paginationTopLineId}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationTopLineId - 1}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationTopLineId - 2}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationTopLineId + 1}`)).not.toBeVisible();
        expect(await searchInput.inputValue()).toBe("");

        // Bottom of page jump
        await searchInput.fill(mockconst.paginationSearchBottom);
        const bottomLine = page.getByTestId(`transcript-line-${mockconst.paginationBottomLineId}`);
        await expect(bottomLine).toBeVisible();
        const bottomMenuButton = page.getByTestId(`line-button-${mockconst.paginationBottomLineId}`);
        await bottomMenuButton.click();
        const bottomJumpButton = page.getByText("Jump to line");
        await bottomJumpButton.click();

        await expect(page.getByTestId(`transcript-line-${mockconst.paginationBottomLineId}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationBottomLineId + 1}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationBottomLineId + 2}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationBottomLineId - 1}`)).not.toBeVisible();
        expect(await searchInput.inputValue()).toBe("");

        // Middle of page jump
        await searchInput.fill(mockconst.paginationSearchMiddle);
        const middleLine = page.getByTestId(`transcript-line-${mockconst.paginationMiddleLineId}`);
        await expect(middleLine).toBeVisible();
        const middleMenuButton = page.getByTestId(`line-button-${mockconst.paginationMiddleLineId}`);
        await middleMenuButton.click();
        const middleJumpButton = page.getByText("Jump to line");
        await middleJumpButton.click();

        await expect(page.getByTestId(`transcript-line-${mockconst.paginationMiddleLineId - 2}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationMiddleLineId - 1}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationMiddleLineId}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationMiddleLineId + 1}`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.paginationMiddleLineId + 2}`)).toBeVisible();
        expect(await searchInput.inputValue()).toBe("");
    });
});

test.describe("Transcript tabs", () => {
    test("move around transcript", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const paginationTab = page.getByTestId("transcript-tab-pagination");
        const virtualTab = page.getByTestId("transcript-tab-virtual");

        await paginationTab.click();
        const linesPerPage = 300;
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("transcript-pagination").getByRole("button", { name: "2" }).click();
        await expect(
            page.getByTestId(`transcript-line-${mockconst.emptyLineId - (linesPerPage + 1) * 1}`),
        ).toBeVisible();
        await page.getByTestId("transcript-pagination").getByRole("button", { name: "Go to previous page" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("transcript-pagination").getByRole("button", { name: "Go to next page" }).click();
        await expect(
            page.getByTestId(`transcript-line-${mockconst.emptyLineId - (linesPerPage + 1) * 1}`),
        ).toBeVisible();
        await page.getByTestId("transcript-pagination").getByRole("button", { name: "Go to first page" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("transcript-pagination").getByRole("button", { name: "Go to last page" }).click();
        await expect(page.getByTestId("transcript-line-0")).toBeVisible();

        await virtualTab.click();
        await page.waitForTimeout(100);
        if (await page.getByTestId("transcript-jumpToBottom").isVisible()) {
            await page.getByTestId("transcript-jumpToBottom").click();
        }
        await page.waitForTimeout(500);

        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await expect(page.getByTestId("transcript-jumpToBottom")).not.toBeVisible();
        await page.getByTestId("transcript-jumpToTop").click();
        await expect(page.getByTestId("transcript-line-0")).toBeVisible();
        await expect(page.getByTestId("transcript-jumpToBottom")).toBeVisible();
    });

    test("tabs persistence", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const paginationTab = page.getByTestId("transcript-tab-pagination");
        const virtualTab = page.getByTestId("transcript-tab-virtual");
        const visualTab = page.getByTestId("transcript-tab-visual");

        await paginationTab.click();
        await expect(page.getByTestId("transcript-pagination")).toBeVisible();
        await page.reload();
        await expect(page.getByTestId("transcript-pagination")).toBeVisible();

        await virtualTab.click();
        await expect(page.getByTestId("transcript-virtual-toolbar")).toBeVisible();
        await page.reload();
        await expect(page.getByTestId("transcript-virtual-toolbar")).toBeVisible();

        // virtual to frame
        await virtualTab.click();
        await visualTab.click();
        await expect(page.getByTestId("transcript-virtual-toolbar")).not.toBeVisible();
        await expect(page.getByTestId("transcript-pagination")).not.toBeVisible();
        await page.reload();
        await expect(page.getByTestId("transcript-virtual-toolbar")).toBeVisible();
        await expect(page.getByTestId("transcript-pagination")).not.toBeVisible();

        // pagination to frame
        await paginationTab.click();
        await visualTab.click();
        await expect(page.getByTestId("transcript-virtual-toolbar")).not.toBeVisible();
        await expect(page.getByTestId("transcript-pagination")).not.toBeVisible();
        await page.reload();
        await expect(page.getByTestId("transcript-virtual-toolbar")).not.toBeVisible();
        await expect(page.getByTestId("transcript-pagination")).toBeVisible();
    });

    test("virtual transcript handles pause and play", async ({ page, isMobile }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await expect(searchInput).toBeVisible();

        const virtualTab = page.getByTestId("transcript-tab-virtual");

        // Virtual shows offline and live correctly
        await virtualTab.click();
        await setStreamLive(page, isMobile, false);
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Offline")).toBeVisible();
        await setStreamLive(page, isMobile, true);
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Live")).toBeVisible();
        await searchInput.fill("asdf");
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Searching")).toBeVisible();
        await page.getByTestId("clear-search").click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("transcript-jumpToTop").click();
        await expect(page.getByTestId("transcript-line-0")).toBeVisible();
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Click to Resume")).toBeVisible();

        // Virtual stays paused when new lines are added
        await simulateLive(page, isMobile, mockconst.emptyLineId + 1, 100);
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Click to Resume")).toBeVisible();
        await page.waitForTimeout(1000);
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Click to Resume")).toBeVisible();
        await expect(page.getByTestId("transcript-line-0")).toBeVisible();
        await page.getByTestId("transcript-virtual-toolbar").getByText("Click to Resume").click();
        await page.waitForTimeout(1000);
        await expect(page.getByTestId("transcript-virtual-toolbar").getByText("Live")).toBeVisible();
    });

    test("shows frame when mediatype is video", async ({ page, isMobile }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await expect(searchInput).toBeVisible();

        await setMediaType(page, isMobile, "None");
        await expect(page.getByTestId("transcript-tab-visual")).not.toBeVisible();
        await setMediaType(page, isMobile, "Audio");
        await expect(page.getByTestId("transcript-tab-visual")).not.toBeVisible();
        await setMediaType(page, isMobile, "Video");
        await expect(page.getByTestId("transcript-tab-visual")).toBeVisible();
        await page.getByTestId("transcript-tab-visual").click();
        await expect(page.getByTestId(`transcript-frame-${mockconst.emptyLineId}`)).toBeVisible();
        await setMediaType(page, isMobile, "Audio");
        await expect(page.getByTestId("transcript-tab-visual")).not.toBeVisible();
        await expect(page.getByTestId("transcript-virtual-toolbar")).toBeVisible();
    });
});

test.describe("Transcript frame", () => {
    test("frame controlls", async ({ page }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await page.getByTestId("transcript-tab-visual").click();
        await expect(page.getByTestId(`transcript-frame-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId(`transcript-frame-${mockconst.emptyLineId}`).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.keyboard.press("ArrowLeft");
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId - 1}`)).toBeVisible();
        await takeScreenshots(page, testInfo, "transcript-frame");
        await page.keyboard.press("ArrowRight");
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("loads a thumbnail for the grid and the full frame for the dialog", async ({ page }) => {
        const requested = recordFrameRequests(page);
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await page.getByTestId("transcript-tab-visual").click();

        // Not the newest line: its medium file is loaded to measure the stream's shape, and a browser that
        // already has a larger file than it needs uses that one.
        const lineId = mockconst.emptyLineId - 1;
        const tile = page.getByTestId(`transcript-frame-${lineId}`);
        const isHighDensity = await page.evaluate(() => window.devicePixelRatio >= 2);
        await expectLoadedFrame(tile.getByRole("img"), isHighDensity ? /_m\.webp$/ : /_t\.webp$/);
        expect(requested.filter((file) => !/_[tm]\.webp$/.test(file))).toEqual([]);

        await tile.click();
        const frame = page.getByRole("dialog").getByRole("img", { name: `Frame ${lineId}` });
        await expectLoadedFrame(frame, /\/[^/_]+\.webp$/);
        expect(requested.filter((file) => file.endsWith(".jpg"))).toEqual([]);
    });

    test("falls back to the .jpg of a stream from before the thumbnails", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName, async (page) => {
            await page.route("**/frame/**/*.webp", (route) => route.fulfill({ status: 404, body: "" }));
        });
        await waitForFullSync(page);
        await page.getByTestId("transcript-tab-visual").click();

        const tile = page.getByTestId(`transcript-frame-${mockconst.emptyLineId}`);
        await expectLoadedFrame(tile.getByRole("img"), /\.jpg$/);
        await tile.click();
        const frame = page.getByRole("dialog").getByRole("img", { name: `Frame ${mockconst.emptyLineId}` });
        await expectLoadedFrame(frame, /\.jpg$/);
        await expect(page.getByText("Image Unavailable")).toHaveCount(0);
    });

    test("says so when a frame has no file at all", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName, async (page) => {
            await page.route("**/frame/**", (route) => route.fulfill({ status: 404, body: "" }));
        });
        await waitForFullSync(page);
        await page.getByTestId("transcript-tab-visual").click();
        const tile = page.getByTestId(`transcript-frame-${mockconst.emptyLineId}`);
        await expect(tile.getByText("Image Unavailable")).toBeVisible();
    });
});

/**
 * Collects the file name of every frame the page asks for, from now on.
 * @param {import("@playwright/test").Page} page
 * @returns {string[]}
 */
function recordFrameRequests(page) {
    const files = [];
    page.on("request", (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.includes("/frame/")) files.push(pathname.split("/").pop());
    });
    return files;
}

/**
 * Waits for an image to have loaded, from a URL matching `url`.
 * @param {import("@playwright/test").Locator} img
 * @param {RegExp} url
 */
async function expectLoadedFrame(img, url) {
    await expect
        .poll(() => img.evaluate((el) => (el.complete && el.naturalWidth > 0 ? el.currentSrc : "not loaded")))
        .toMatch(url);
}

test.describe("Transcript line", () => {
    test("tag helper", async ({ page }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        const line = page.getByTestId(`transcript-line-${mockconst.emptyLineId}`);
        const segment = line.getByTestId("transcript-segment-0");
        await expect(segment).toBeVisible();
        await segment.click();
        await expect(page.getByText("Tag Offset Calculator")).toBeVisible();
        await takeScreenshots(page, testInfo, "tag-offset-calculator");
    });

    test("disables audio when mediatype is none", async ({ page, isMobile }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await setMediaType(page, isMobile, "Audio");
        const button = page.getByTestId(`line-button-${mockconst.emptyLineId}`);
        await button.click();
        const menu = page.getByTestId("line-menu");
        await expect(menu).toBeVisible();
        await expect(menu.getByText("Start Clip")).toBeVisible();
        await expect(menu.getByText("Download Audio")).toBeVisible();
        await expect(menu.getByText("Play Audio")).toBeVisible();
        await takeScreenshots(page, testInfo, "line-menu-audio");
        await page.keyboard.press("Escape");

        await setMediaType(page, isMobile, "None");
        await button.click();
        await expect(menu.getByText("Start Clip")).not.toBeVisible();
        await expect(menu.getByText("Download Audio")).not.toBeVisible();
        await expect(menu.getByText("Play Audio")).not.toBeVisible();
        await takeScreenshots(page, testInfo, "line-menu-none");
    });
});

/**
 * Picks two lines that have media and opens the clip editor with MP3 chosen.
 * @param {import("@playwright/test").Page} page
 */
async function openClipEditor(page) {
    await page.getByTestId("clip-mode-button").click();
    await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
    await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
    await expect(page.getByText("Clip Editor")).toBeVisible();
    await page.getByRole("combobox", { name: "File Format" }).click();
    await page.getByRole("option", { name: "MP3 (Audio)" }).click();
}

/**
 * A /clip route handler that holds its (successful) answer until `release()` is called. `received` resolves
 * when the request arrives and `answered` once the answer was sent, or dropped because the page cancelled it.
 */
function heldClipAnswer() {
    const held = {};
    const released = new Promise((resolve) => (held.release = resolve));
    let onReceived, onAnswered;
    held.received = new Promise((resolve) => (onReceived = resolve));
    held.answered = new Promise((resolve) => (onAnswered = resolve));
    held.handler = async (route) => {
        onReceived();
        await released;
        await route.fulfill({ json: { status: "success", clip_id: "test_clip" } }).catch(() => {});
        onAnswered();
    };
    return held;
}

test.describe("Transcript clipping", () => {
    test("clip mode changes line buttons and colors", async ({ page }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();
        await expect(
            page.getByTestId(`line-button-${mockconst.emptyLineId}`).getByTestId("ContentCutIcon"),
        ).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );

        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId}-reset`)).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).not.toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
        await takeScreenshots(page, testInfo, "clip-mode-line-start");

        await page.getByTestId("clip-mode-button").click();
        await expect(
            page.getByTestId(`line-button-${mockconst.emptyLineId}`).getByTestId("MoreHorizIcon"),
        ).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
    });

    test("clip mode reset clip", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await page.waitForTimeout(250);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).not.toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
        await page.getByTestId(`line-button-${mockconst.emptyLineId}-reset`).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
    });

    test("clip range", async ({ page, isMobile }) => {
        const maxClipSize = 40;
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        // Use pagination since every line is rendered, making this test easier to do.
        await page.getByTestId("transcript-tab-pagination").click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        // 30 lines down should make the last line outside the clip.
        await page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize}`).click();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId}`)).toBeDisabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - 1}`)).toBeEnabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - (maxClipSize * 2 - 1)}`)).toBeEnabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize * 2}`)).toBeDisabled();

        // if a line doesn't have media available, then it should act as the border.
        await setMediaAvailability(
            page,
            isMobile,
            [mockconst.emptyLineId - maxClipSize - 5, mockconst.emptyLineId - maxClipSize + 5],
            false,
        );
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize - 6}`)).toBeDisabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize - 5}-loading`)).toBeDisabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize - 4}`)).toBeEnabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize + 4}`)).toBeEnabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize + 5}-loading`)).toBeDisabled();
        await expect(page.getByTestId(`line-button-${mockconst.emptyLineId - maxClipSize + 6}`)).toBeDisabled();
    });

    test("canceling reset clip state", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 1}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();
        await page.getByRole("button", { name: "Cancel" }).click();

        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
        await expect(
            page.getByTestId(`line-button-${mockconst.emptyLineId}`).getByTestId("MoreHorizIcon"),
        ).toBeVisible();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId - 1}`)).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)",
        );
        await expect(
            page.getByTestId(`line-button-${mockconst.emptyLineId - 1}`).getByTestId("MoreHorizIcon"),
        ).toBeVisible();
    });

    test("handle errors", async ({ page }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 1}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();
        await takeScreenshots(page, testInfo, "clip-editor");

        await page.getByRole("button", { name: "Direct Download" }).click();
        await expect(page.getByText("Please select a format.")).toBeVisible({ timeout: 15_000 });
        await page.getByRole("button", { name: "Trim Clip" }).click();
        await expect(page.getByText("Please select a format.")).toBeVisible();
    });

    test("mp3 trim", async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== "chromium", "Clipping is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 1}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();

        await page.getByRole("textbox", { name: "Clip Name" }).click();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "MP3 (Audio)" }).click();

        await page.getByRole("button", { name: "Trim Clip" }).click();
        await expect(page.getByText("Trim your clip")).toBeVisible();
        await page.getByRole("spinbutton", { name: "Start" }).click();
        await page.getByRole("spinbutton", { name: "Start" }).press("ControlOrMeta+a");
        await page.getByRole("spinbutton", { name: "Start" }).fill("2");
        await page.getByRole("spinbutton", { name: "Start" }).press("Enter");
        await page.getByRole("spinbutton", { name: "End" }).click();
        await page.getByRole("spinbutton", { name: "End" }).press("ControlOrMeta+a");
        await page.getByRole("spinbutton", { name: "End" }).fill("4");
        await page.getByRole("spinbutton", { name: "End" }).press("Enter");
        await takeScreenshots(page, testInfo, "clip-trim-mp3");

        await page.getByRole("button", { name: "Download Clip" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await expect(page.getByText("Clip Editor")).not.toBeVisible();
        await expect(page.getByText("Trim your clip")).not.toBeVisible();
    });

    test("mp3 download", async ({ page, browserName }) => {
        test.skip(browserName !== "chromium", "Clipping is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();

        await page.getByRole("textbox", { name: "Clip Name" }).click();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "MP3 (Audio)" }).click();

        await page.getByRole("button", { name: "Direct Download" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("Clip Editor")).not.toBeVisible();
    });

    test("m4a trim", async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== "chromium", "Clipping is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();

        await page.getByRole("textbox", { name: "Clip Name" }).click();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "M4A (Audio)" }).click();

        await page.getByRole("button", { name: "Trim Clip" }).click();
        await expect(page.getByText("Trim your clip")).toBeVisible();
        await page.getByRole("spinbutton", { name: "Start" }).click();
        await page.getByRole("spinbutton", { name: "Start" }).press("ControlOrMeta+a");
        await page.getByRole("spinbutton", { name: "Start" }).fill("2");
        await page.getByRole("spinbutton", { name: "Start" }).press("Enter");
        await page.getByRole("spinbutton", { name: "End" }).click();
        await page.getByRole("spinbutton", { name: "End" }).press("ControlOrMeta+a");
        await page.getByRole("spinbutton", { name: "End" }).fill("4");
        await page.getByRole("spinbutton", { name: "End" }).press("Enter");
        await takeScreenshots(page, testInfo, "clip-trim-m4a");

        await page.getByRole("button", { name: "Download Clip" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await expect(page.getByText("Clip Editor")).not.toBeVisible();
        await expect(page.getByText("Trim your clip")).not.toBeVisible();
    });

    test("m4a download", async ({ page, browserName }) => {
        test.skip(browserName !== "chromium", "Clipping is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();

        await page.getByRole("textbox", { name: "Clip Name" }).click();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "M4A (Audio)" }).click();

        await page.getByRole("button", { name: "Direct Download" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("Clip Editor")).not.toBeVisible();
    });

    test("mp4 trim", async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== "chromium", "Clipping is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();

        await page.getByRole("textbox", { name: "Clip Name" }).click();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "MP4 (Video)" }).click();

        await page.getByRole("button", { name: "Trim Clip" }).click();
        await expect(page.getByText("Trim your clip")).toBeVisible();
        await page.getByRole("spinbutton", { name: "Start" }).click();
        await page.getByRole("spinbutton", { name: "Start" }).press("ControlOrMeta+a");
        await page.getByRole("spinbutton", { name: "Start" }).fill("2");
        await page.getByRole("spinbutton", { name: "Start" }).press("Enter");
        await page.getByRole("spinbutton", { name: "End" }).click();
        await page.getByRole("spinbutton", { name: "End" }).press("ControlOrMeta+a");
        await page.getByRole("spinbutton", { name: "End" }).fill("4");
        await page.getByRole("spinbutton", { name: "End" }).press("Enter");
        await takeScreenshots(page, testInfo, "clip-trim-mp4");

        await page.getByRole("button", { name: "Download Clip" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await expect(page.getByText("Clip Editor")).not.toBeVisible();
        await expect(page.getByText("Trim your clip")).not.toBeVisible();
    });

    test("mp4 download", async ({ page, browserName }) => {
        test.skip(browserName !== "chromium", "Clipping is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();

        await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();

        await page.getByRole("textbox", { name: "Clip Name" }).click();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "MP4 (Video)" }).click();

        await page.getByRole("button", { name: "Direct Download" }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("Clip Editor")).not.toBeVisible();
    });

    test("explains why the server refused a clip or a trim", async ({ page }) => {
        test.skip(process.env.MOCK_API !== "true", "needs the mocked server");
        page.allowConsoleError("the server responded with a status of");
        // What the next /clip and /trim answer; the server sends Retry-After with its 429s and 503s, and
        // X-Clip-Error: timeout with the 500 for a job that ran past its timeout.
        const answer = { clip: null, trim: null };
        // The API is on another origin, so the page reads those headers only because the server's CORS
        // headers (sent on every answer) expose them.
        const cors = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "Content-Disposition, Retry-After, X-Clip-Error",
        };
        const refuse = (kind) => async (route) => {
            const a = answer[kind];
            if (!a) return route.fallback();
            await route.fulfill({
                status: a.status,
                contentType: "text/plain; charset=utf-8",
                headers: {
                    ...cors,
                    ...(a.retryAfter ? { "Retry-After": String(a.retryAfter) } : {}),
                    ...(a.clipError ? { "X-Clip-Error": a.clipError } : {}),
                },
                body: `${a.text || "refused"}\n`,
            });
        };
        const tooLong = "Making the clip took too long. Try a shorter range, or try again later.";
        await loadInDevmode(page, mockconst.keyName, async (p) => {
            await p.route("**/clip", refuse("clip"));
            await p.route("**/trim", refuse("trim"));
        });
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        await page.getByTestId("clip-mode-button").click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 2}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 3}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "MP3 (Audio)" }).click();

        const direct = page.getByRole("button", { name: "Direct Download" });
        const error = page.getByTestId("clip-error");

        answer.clip = { status: 429, retryAfter: 30 };
        await direct.click();
        await expect(error).toHaveText(
            "Too many clips have been requested from your connection. Try again in 30 seconds.",
        );

        answer.clip = { status: 503, retryAfter: 5 };
        await direct.click();
        await expect(error).toHaveText("The server is busy making other clips. Try again in 5 seconds.");

        answer.clip = { status: 404, text: "Stream not found" };
        await direct.click();
        await expect(error).toContainText("no longer available");

        answer.clip = { status: 400, text: "Some lines in this range have no media" };
        await direct.click();
        await expect(error).toHaveText("The server can't make this clip: Some lines in this range have no media.");

        // A 504 means the clip took too long, for a server reached directly (Cloudflare replaces an origin's
        // 504 with its own page, which lacks the CORS headers, so the browser would report a network failure).
        answer.clip = { status: 504, text: tooLong };
        await direct.click();
        await expect(error).toHaveText("Making this clip took too long. Try a shorter range or try again later.");

        // Something broke on the server.
        answer.clip = { status: 500, text: "Server error" };
        await direct.click();
        await expect(error).toHaveText("The server ran into a problem and could not make this clip. Try again later.");

        // What the server sends for a clip that took too long: a 500, which Cloudflare passes through, marked
        // with X-Clip-Error: timeout.
        answer.clip = { status: 500, clipError: "timeout", text: tooLong };
        await direct.click();
        await expect(error).toHaveText("Making this clip took too long. Try a shorter range or try again later.");

        // The editor stays open and usable: once the server agrees, the trim step opens.
        answer.clip = null;
        await page.getByRole("button", { name: "Trim Clip" }).click();
        await expect(page.getByText("Trim your clip")).toBeVisible();
        await expect(error).toHaveCount(0);

        // A trim of a clip the server no longer has.
        await expect(page.getByRole("spinbutton", { name: "End" })).not.toHaveValue("0");
        await page.getByRole("spinbutton", { name: "Start" }).fill("1");
        await page.getByRole("spinbutton", { name: "Start" }).blur();
        answer.trim = { status: 404, text: "Source file not found" };
        await page.getByRole("button", { name: "Download Clip" }).click();
        await expect(error).toContainText("create the clip again");
        await expect(page.getByText("Trim your clip")).toBeVisible();

        // A trim that took too long.
        answer.trim = { status: 500, clipError: "timeout", text: tooLong };
        await page.getByRole("button", { name: "Download Clip" }).click();
        await expect(error).toHaveText("Trimming this clip took too long. Try again later.");
        await expect(page.getByText("Trim your clip")).toBeVisible();
    });

    // Cancel while the server is still making the clip, then reopen the editor before the answer lands. Cancel
    // must abort the request: the server only frees the job's slot and the address's in-flight place once the
    // connection closes. The late answer must also change nothing (no download for Direct Download, no trim
    // step for Trim Clip), even if the abort is lost, which the second variant checks by disabling
    // AbortController.abort so that only the popup's request token stands in the way.
    for (const button of ["Direct Download", "Trim Clip"]) {
        for (const abortLost of [false, true]) {
            const title = `Cancel during a slow ${button} drops the late answer${abortLost ? " even if the abort is lost" : ""}`;
            test(title, async ({ page }) => {
                test.skip(process.env.MOCK_API !== "true", "needs the mocked server");
                if (abortLost) {
                    await page.addInitScript(() => {
                        AbortController.prototype.abort = () => {};
                    });
                }
                const held = heldClipAnswer();
                await loadInDevmode(page, mockconst.keyName, async (p) => {
                    await p.route("**/clip", held.handler);
                });
                // A download navigates to the clip; the trim step loads it to draw the waveform.
                const clipFetches = [];
                page.on("request", (request) => {
                    if (request.url().includes("/clips/")) clipFetches.push(request.url());
                });
                // The failure text differs by browser (net::ERR_ABORTED, Load request cancelled), so only count.
                const aborted = [];
                const finished = [];
                page.on("requestfailed", (request) => {
                    if (request.url().endsWith("/clip")) aborted.push(request.failure()?.errorText);
                });
                page.on("requestfinished", (request) => {
                    if (request.url().endsWith("/clip")) finished.push(request.url());
                });
                await waitForFullSync(page);
                await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();

                await openClipEditor(page);
                await page.getByRole("button", { name: button }).click();
                await held.received;
                await expect(page.getByRole("button", { name: "Processing..." })).toHaveCount(2);
                await page.getByRole("button", { name: "Cancel" }).click();
                await expect(page.getByText("Clip Editor")).not.toBeVisible();
                // Cancel ends the request at once, while the server is still working on it.
                if (!abortLost) await expect.poll(() => aborted.length).toBe(1);

                // Reopened while the old request is still unanswered: a fresh config step, ready for a new clip.
                await openClipEditor(page);
                await expect(page.getByRole("button", { name: "Direct Download" })).toBeEnabled();
                await expect(page.getByRole("button", { name: "Trim Clip" })).toBeEnabled();

                held.release();
                await held.answered;
                // Without the abort the late answer does reach the page; only the request token drops it.
                if (abortLost) await expect.poll(() => finished.length).toBe(1);
                // Give a late answer the time it would need to navigate or open the trim step.
                await page.waitForTimeout(500);
                expect(clipFetches).toEqual([]);
                await expect(page.getByText("Clip Editor")).toBeVisible();
                await expect(page.getByText("Trim your clip")).toHaveCount(0);
                await expect(page.getByRole("button", { name: "Direct Download" })).toBeEnabled();
                await expect(page.getByTestId("clip-error")).toHaveCount(0);
            });
        }
    }

    test("hotkeys fire when seek slider has focus", async ({ page, browserName }) => {
        test.skip(browserName !== "chromium", "Trim preview audio is most stable on Chromium");
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();

        // Open the clip editor and enter the trim preview step.
        await page.getByTestId("clip-mode-button").click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        await page.getByTestId(`line-button-${mockconst.emptyLineId - 1}`).click();
        await expect(page.getByText("Clip Editor")).toBeVisible();
        await page.getByRole("textbox", { name: "Clip Name" }).fill("Clip name");
        await page.getByRole("combobox", { name: "File Format" }).click();
        await page.getByRole("option", { name: "MP3 (Audio)" }).click();
        await page.getByRole("button", { name: "Trim Clip" }).click();
        await expect(page.getByText("Trim your clip")).toBeVisible();

        // Wait for the audio to decode. the End input updates from "0" to the duration.
        await expect(page.getByRole("spinbutton", { name: "End" })).not.toHaveValue("0");

        // Move Start away from 0 so the reset hotkey has something to undo.
        await page.getByRole("spinbutton", { name: "Start" }).fill("5");

        // Focus the seek slider. The MUI Slider's visually-hidden <input type="range">
        // becomes document.activeElement. the regression we're guarding against is the
        // keyboard handler treating any focused HTMLInputElement as a typing target and
        // bailing out, which silently broke every hotkey until the user clicked elsewhere.
        await page.getByRole("slider", { name: "Seek" }).focus();

        // Press R to reset the trim. With the fix, this fires despite slider focus.
        await page.keyboard.press("r");

        // Reset returns Start to 0. confirms the hotkey ran.
        await expect(page.getByRole("spinbutton", { name: "Start" })).toHaveValue(/^0(\.0+)?$/);
    });
});

test.describe("Transcript links and highlighting", () => {
    test("highlights every search match and shows the match count", async ({ page }, testInfo) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await searchInput.fill(mockconst.searchTerm);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();

        const hits = page.getByTestId("search-hit");
        await expect(hits.first()).toBeVisible();
        const hitTexts = await hits.allTextContents();
        expect(hitTexts.length).toBeGreaterThanOrEqual(mockconst.searchTermSize);
        for (const text of hitTexts) {
            expect(text.toLowerCase()).toBe(mockconst.searchTerm.toLowerCase());
        }
        await expect(page.getByTestId("search-match-count")).toHaveText(
            new RegExp(`^${mockconst.searchTermSize} / \\d+$`),
        );
        await takeScreenshots(page, testInfo, "search-highlight");

        // The clear button inside the field empties the search and removes the highlights.
        await page.getByTestId("clear-search").click();
        await expect(searchInput).toHaveValue("");
        await expect(hits).toHaveCount(0);
        await expect(page.getByTestId("search-match-count")).not.toBeVisible();
    });

    test("ignores surrounding whitespace and shows an empty state", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);

        const searchInput = page.locator("#search-transcript");
        await searchInput.fill(`  ${mockconst.searchTerm}  `);
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible();
        await expect(page.locator('[data-testid^="transcript-line-"]')).toHaveCount(mockconst.searchTermSize);

        await searchInput.fill("zzzz-no-such-text-zzzz");
        await expect(page.getByTestId("search-no-match")).toBeVisible();
        await expect(page.getByTestId("search-no-match")).toContainText("zzzz-no-such-text-zzzz");
    });

    test("clicking a timestamp does not jump to the line", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await page.getByTestId("transcript-tab-pagination").click();

        const timestamp = page.getByTestId(`line-timestamp-${mockconst.emptyLineId}`);
        await expect(timestamp.locator("a")).toHaveCount(0);
        await timestamp.click();
        await expect(page).not.toHaveURL(/#L\d+$/);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).not.toHaveClass(/highlight/);
    });

    test("opens a deep link on the line", async ({ page }) => {
        await loadInDevmode(page, `${mockconst.keyName}/#L${mockconst.searchLineId}`);
        await waitForFullSync(page);
        // The virtual list starts at the newest line, so this (old) line only shows once the jump ran.
        await expect(page.getByTestId(`transcript-line-${mockconst.searchLineId}`)).toBeVisible({ timeout: 10000 });
        await expect(page).toHaveURL(new RegExp(`#L${mockconst.searchLineId}$`));
    });

    test("line menu offers real links and copies a line link", async ({ page }) => {
        await stubClipboard(page);
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();

        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        const menu = page.getByTestId("line-menu");
        await expect(menu).toBeVisible();
        await expect(page.getByTestId("line-menu-open-stream")).toHaveAttribute("href", /youtube\.com|twitch\.tv/);
        await expect(page.getByTestId("line-menu-open-stream")).toHaveAttribute("target", "_blank");
        await expect(page.getByTestId("line-menu-jump")).toHaveAttribute(
            "href",
            new RegExp(`#L${mockconst.emptyLineId}$`),
        );

        await page.getByTestId("line-menu-copy-link").click();
        await expect(page.getByTestId("toast")).toContainText("Line link copied");
        // The copied link names the stream so it still resolves once the stream has moved to the past list.
        expect(await readCopiedText(page)).toMatch(
            new RegExp(`/live-transcript/${mockconst.keyName}/?\\?stream=[^#]+#L${mockconst.emptyLineId}$`),
        );
        await expect(menu).not.toBeVisible();
    });

    test("line menu links still act on the line while the menu closes", async ({ page, context }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
        const menu = page.getByTestId("line-menu");

        // Closing the menu must not cancel the click that triggered it.
        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        const downloadPromise = page.waitForEvent("download");
        await page.getByTestId("line-menu-download").click();
        expect((await downloadPromise).url()).toContain(`_${mockconst.emptyLineId}`);
        await expect(menu).not.toBeVisible();

        await page.getByTestId(`line-button-${mockconst.emptyLineId}`).click();
        const popupPromise = context.waitForEvent("page");
        await page.getByTestId("line-menu-open-stream").click();
        const popup = await popupPromise;
        expect(popup.url()).toMatch(/youtube\.com|twitch\.tv/);
        await popup.close();
        await expect(menu).not.toBeVisible();

        // Reopening on another line must target that line, not the one the menu last remembered.
        const otherLineId = mockconst.emptyLineId - 1;
        await page.getByTestId(`line-button-${otherLineId}`).click();
        await expect(menu).toBeVisible();
        await expect(page.getByTestId("line-menu-download")).toHaveAttribute("href", new RegExp(`_${otherLineId}\\b`));
    });
});

test.describe("Past stream in the URL", () => {
    test("selecting a past stream updates the URL and back returns to live", async ({ page }) => {
        await loadInDevmode(page, mockconst.keyName);
        await waitForFullSync(page);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();

        // Pick the newest past stream from the title dropdown.
        await page.getByRole("combobox").click();
        await page.getByRole("option", { name: mockconst.pastStreamTitle }).click();
        await expect(page).toHaveURL(new RegExp(`\\?stream=${mockconst.pastStreamId}$`));
        await expect(page.getByTestId(`transcript-line-${mockconst.pastStreamLastLineId}`)).toBeVisible({
            timeout: 10000,
        });

        await page.goBack();
        await expect(page).not.toHaveURL(/\?stream=/);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("a pasted past stream link opens on that stream", async ({ page }) => {
        await loadInDevmode(page, `${mockconst.keyName}/?stream=${mockconst.pastStreamId}`);
        await expect(page.getByTestId(`transcript-line-${mockconst.pastStreamLastLineId}`)).toBeVisible({
            timeout: 10000,
        });
        await expect(page).toHaveURL(new RegExp(`\\?stream=${mockconst.pastStreamId}$`));
    });

    test("an unknown past stream falls back to the live stream", async ({ page }) => {
        await loadInDevmode(page, `${mockconst.keyName}/?stream=does-not-exist`);
        await waitForFullSync(page);
        await expect(page).not.toHaveURL(/\?stream=/);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("a stream the server answers 404 for is dropped from the link right away", async ({ page }) => {
        test.skip(process.env.MOCK_API !== "true", "needs the mocked server");
        // A shared line link to a stream retention removed. The past-streams list never arrives here, so
        // only the 404 can tell the page the stream is gone.
        await loadInDevmode(page, `${mockconst.keyName}/?stream=rotated-out#L40`, async (_p, mockData) => {
            delete mockData.pastStreams;
        });
        await expect(page.getByTestId("toast")).toContainText("That stream is no longer available");
        await expect(page).not.toHaveURL(/\?stream=/);
        await expect(page).not.toHaveURL(/#L40/);
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });

    test("an empty past stream from an older server (a null body) does not break the page", async ({ page }) => {
        test.skip(process.env.MOCK_API !== "true", "needs the mocked server");
        await loadInDevmode(page, `${mockconst.keyName}/?stream=${mockconst.pastStreamId}`, async (p) => {
            await p.route(`**/transcript/${mockconst.pastStreamId}`, (route) =>
                route.fulfill({ contentType: "application/json", body: "null\n" }),
            );
        });
        await expect(page.getByText(mockconst.pastStreamTitle)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`\\?stream=${mockconst.pastStreamId}$`));
        await expect(page.locator('[data-testid^="transcript-line-"]')).toHaveCount(0);
        await expect(page.getByTestId("error-boundary")).toHaveCount(0);

        // Switching to the live stream works as usual.
        await page.getByRole("combobox").click();
        await page.getByRole("option", { name: mockconst.title }).click();
        await expect(page.getByTestId(`transcript-line-${mockconst.emptyLineId}`)).toBeVisible();
    });
});
