import { describe, expect, it } from "vitest";
import {
    WEBHOOK_RE,
    detectionItems,
    detectionSummary,
    humanDuration,
    humanGap,
    isExampleImage,
    maskWebhook,
    newEvent,
    previewHasExampleImage,
    previewNote,
    unitFor,
    urlLabel,
    validateEvent,
    fieldProblems,
    descriptionUses,
    cooldownPreset,
    defaultEventName,
    previewNoteShort,
    eventSummary,
    linesToken,
    placeOnOwnLine,
    previewBlankNotes,
    previewShortenedNote,
    throttleWaitMs,
    MAX_PREVIEW_THROTTLE_MS,
} from "./notifications";

const limits = {
    name: 80,
    content: 2000,
    embedTitle: 256,
    embedDescription: 4096,
    embedFooter: 2048,
    webhooks: 10,
    cooldownSeconds: 7 * 24 * 60 * 60,
    eventsPerChannel: 100,
    descriptionUses: 3,
};
const hook = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789ABCD";
const defaults = {
    content: "",
    embedEnabled: true,
    embed: {
        title: "{channel}'s {headline}",
        description: "**{title}**",
        url: "{url}",
        color: "#2ECC71",
        image: "{thumbnail}",
        thumbnail: "",
        footer: "",
        timestamp: true,
    },
    cooldownSeconds: 300,
};

describe("WEBHOOK_RE", () => {
    it("accepts Discord webhook URLs only", () => {
        expect(WEBHOOK_RE.test(hook)).toBe(true);
        expect(
            WEBHOOK_RE.test(
                "https://ptb.discord.com/api/v10/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789ABCD?thread_id=1234567",
            ),
        ).toBe(true);
        expect(
            WEBHOOK_RE.test(
                "https://example.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789ABCD",
            ),
        ).toBe(false);
        expect(
            WEBHOOK_RE.test(
                "http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789ABCD",
            ),
        ).toBe(false);
        expect(WEBHOOK_RE.test("")).toBe(false);
    });
});

describe("labels", () => {
    it("masks webhooks and labels links", () => {
        expect(maskWebhook(hook)).toBe("webhook 123456789012345678");
        expect(maskWebhook("nope")).toBe("webhook (unrecognised URL)");
        expect(urlLabel("https://www.twitch.tv/dokibird")).toBe("twitch.tv/dokibird");
        expect(urlLabel(undefined)).toBe("");
    });

    it("describes gaps and durations", () => {
        expect(humanGap(0)).toBe("no minimum gap");
        expect(humanGap(1800)).toBe("30m between pings");
        expect(humanGap(7200)).toBe("2h between pings");
        expect(humanGap(90)).toBe("90s between pings");
        expect(unitFor(0)).toBe(60);
        expect(unitFor(7200)).toBe(3600);
        expect(unitFor(90)).toBe(1);
        expect(humanDuration(65)).toBe("1m 5s");
        expect(humanDuration(3600)).toBe("1h 0m");
    });
});

describe("validateEvent", () => {
    const good = () => ({ ...newEvent(defaults), name: "Pings", webhooks: [{ name: "", url: hook }] });

    it("accepts a complete draft", () => {
        expect(validateEvent(good(), limits)).toEqual([]);
    });

    it("lists every problem at once", () => {
        const ev = {
            ...good(),
            name: " ",
            triggers: [],
            webhooks: [{ name: "x", url: "not a url" }],
            cooldownSeconds: -1,
        };
        const problems = validateEvent(ev, limits);
        expect(problems).toEqual([
            "Give the event a name.",
            "Pick at least one trigger.",
            "Webhook 1 is not a Discord webhook URL (https://discord.com/api/webhooks/…).",
            "The minimum gap cannot be negative.",
        ]);
    });

    it("needs webhooks only when saving", () => {
        const ev = { ...good(), webhooks: [{ name: "", url: "" }] };
        expect(validateEvent(ev, limits)).toEqual(["Add at least one Discord webhook."]);
        expect(validateEvent(ev, limits, { needWebhooks: false })).toEqual([]);
    });

    it("bounds {description} per field, as the server does, embed on or off", () => {
        expect(descriptionUses("{description} {description:2} {description:0} {Description} {description:x}")).toBe(2);
        const four = "{description}{description:1}{description}{description:12}";
        const ev = { ...good(), content: four, embed: { ...good().embed, footer: four } };
        const { list, byPath } = fieldProblems(ev, limits);
        expect(byPath.content).toBe("The message can use {description} at most 3 times.");
        expect(byPath["embed.footer"]).toBe("The embed footer can use {description} at most 3 times.");
        expect(list).toHaveLength(2);
        const off = { ...good(), embedEnabled: false, content: "x", embed: { ...good().embed, title: four } };
        expect(validateEvent(off, limits)).toEqual(["The embed title can use {description} at most 3 times."]);
        const three = { ...good(), content: "{description}{description}{description:0}{description}" };
        expect(validateEvent(three, limits)).toEqual([]);
        expect(validateEvent(ev, { ...limits, descriptionUses: undefined })).toHaveLength(2);
    });

    it("refuses an empty message when the embed is off, and a bad color", () => {
        const ev = { ...good(), embedEnabled: false, content: "  " };
        expect(validateEvent(ev, limits)).toEqual(["With the embed off, the message needs some text."]);
        const colored = { ...good(), embed: { ...good().embed, color: "green" } };
        expect(validateEvent(colored, limits)).toEqual(["The embed color must look like #2ECC71."]);
    });
});

describe("preview helpers", () => {
    const twitch = "https://static-cdn.jtvnw.net/previews-ttv/live_user_dokibird-1280x720.jpg?t=1";

    it("only stands in for the Twitch slot of an offline stream", () => {
        expect(isExampleImage(twitch, { exampleImage: true })).toBe(true);
        expect(isExampleImage(twitch, { exampleImage: false })).toBe(false);
        expect(isExampleImage("https://i.ytimg.com/vi/x/maxresdefault.jpg", { exampleImage: true })).toBe(false);
        expect(previewHasExampleImage({ embed: { image: { url: twitch } }, sample: { exampleImage: true } })).toBe(
            true,
        );
        expect(previewHasExampleImage({ embed: {}, sample: { exampleImage: true } })).toBe(false);
        expect(previewHasExampleImage(null)).toBe(false);
    });

    it("explains where the preview came from", () => {
        expect(previewNote({ source: "sample" }, false)).toContain("stand-in video");
        expect(previewNote({ source: "none" }, false)).toContain("Nothing has been detected");
        expect(previewNote({ source: "recent", title: "T" }, false)).not.toContain("blank");
        expect(previewNote({ source: "recent", title: "" }, false)).toContain("{title} is blank");
        expect(previewNote({ source: "recent", title: "", exampleTitle: "Example stream title" }, true)).toContain(
            "title and the preview image are examples",
        );
        expect(previewNote({ source: "recent", title: "T" }, true)).toContain("preview image is an example");
    });
});

describe("detection status", () => {
    it("summarises the legs for people", () => {
        expect(detectionSummary(null).label).toBe("Off");
        expect(detectionSummary({ enabled: true, state: "unwatched", watching: [] }).label).toBe("Not watched");
        const ok = detectionSummary({ enabled: true, state: "ok", watching: ["twitch", "youtube"] });
        expect(ok).toMatchObject({ label: "Healthy", color: "success" });
        expect(ok.detail).toContain("Watching Twitch and YouTube");
        expect(detectionSummary({ enabled: true, state: "down", watching: ["twitch"] }).color).toBe("error");
    });

    it("merges detections newest first", () => {
        const ago = (unix) => `t${unix}`;
        const items = detectionItems(
            {
                detections: [
                    {
                        platform: "twitch",
                        broadcastId: "1",
                        title: "",
                        url: "https://twitch.tv/x",
                        detectedAt: 100,
                        startedAt: 97,
                        mechanism: "twitch-eventsub",
                        endedAt: 0,
                    },
                ],
                videos: [
                    {
                        platform: "youtube",
                        videoId: "v",
                        kind: "short",
                        title: "S",
                        url: "u",
                        detectedAt: 200,
                        publishedAt: 150,
                    },
                ],
            },
            ago,
        );
        expect(items.map((i) => i.kind)).toEqual(["short", "live"]);
        expect(items[1].meta).toBe("via twitch-eventsub · detected 3s after start · still live");
        expect(items[0].meta).toBe("published t150");
    });
});

describe("editor helpers", () => {
    it("maps problems to fields", () => {
        const ev = { ...newEvent(defaults), name: "", webhooks: [{ name: "a", url: "bad" }], triggers: [] };
        const { list, byPath } = fieldProblems(ev, limits);
        expect(byPath.name).toBe("Give the event a name.");
        expect(byPath.triggers).toBe("Pick at least one trigger.");
        expect(byPath["webhooks.0.url"]).toContain("Webhook 1");
        expect(list).toHaveLength(3);
        // A blank row is not a problem, and numbering skips it.
        const two = {
            ...ev,
            name: "n",
            triggers: ["live"],
            webhooks: [
                { name: "", url: "" },
                { name: "", url: "bad" },
            ],
        };
        expect(fieldProblems(two, limits).byPath["webhooks.1.url"]).toContain("Webhook 1");
    });
    it("asks for a number when the custom gap is empty", () => {
        const ev = {
            ...newEvent(defaults),
            name: "n",
            webhooks: [{ name: "", url: hook }],
            cooldownSeconds: Number.NaN,
        };
        expect(fieldProblems(ev, limits).byPath.cooldownSeconds).toBe("Enter a number for the minimum gap.");
    });
    it("knows the cooldown presets", () => {
        expect(cooldownPreset(1800)).toBe(1800);
        expect(cooldownPreset(0)).toBe(0);
        expect(cooldownPreset(1234)).toBe("custom");
    });
    it("names events after triggers", () => {
        expect(defaultEventName(["live"])).toBe("Live pings");
        expect(defaultEventName(["live", "upload"])).toBe("Live + Upload pings");
        expect(defaultEventName([])).toBe("New event");
    });
    it("writes short preview notes", () => {
        expect(previewNoteShort({ source: "sample" }, false).line).toContain("stand-in");
        expect(previewNoteShort({ source: "none" }, false).line).toContain("Nothing detected");
        const recent = previewNoteShort({ source: "recent", title: "T" }, false);
        expect(recent.line).toContain("most recent detection");
        expect(recent.example).toBe("");
        expect(previewNoteShort({ source: "recent", title: "", exampleTitle: "x" }, true).example).toContain(
            "title and image",
        );
        expect(previewNoteShort({ source: "recent", title: "T" }, true).example).toContain("image is an example");
        expect(previewNoteShort({ source: "recent", title: "" }, false).example).toContain("{title} is blank");
    });
    it("words the placeholders that came up blank, by the server's reason", () => {
        const twitch = previewBlankNotes({ blanks: [{ name: "{description}", why: "platform" }] });
        expect(twitch).toEqual([
            "Twitch streams have no description, so {description} is blank in this preview. On YouTube it fills in.",
        ]);
        const youtube = previewBlankNotes({
            blanks: [
                { name: "{description}", why: "missing" },
                { name: "{game}", why: "platform" },
            ],
        });
        expect(youtube).toEqual([
            "No description is on record for that video, so {description} is blank in this preview.",
            "{game} is Twitch only, so it is blank for this YouTube video.",
        ]);
        expect(previewBlankNotes({ blanks: [{ name: "{game}", why: "missing" }] })).toEqual([
            "No category was recorded for that stream, so {game} is blank in this preview.",
        ]);
        // Left out for want of room is not "shortened": the two notes never claim the same thing.
        expect(previewBlankNotes({ blanks: [{ name: "{description}", why: "room" }] })).toEqual([
            "Your own text leaves no room for {description} under Discord's limit, so it is left out.",
        ]);
    });
    it("says nothing about blanks it does not know, or for an older server", () => {
        expect(previewBlankNotes({})).toEqual([]);
        expect(previewBlankNotes(undefined)).toEqual([]);
        expect(previewBlankNotes({ blanks: null })).toEqual([]);
        expect(previewBlankNotes({ blanks: "{description}" })).toEqual([]);
        const odd = [
            { name: "{nope}", why: "platform" },
            { name: "{description}", why: "because" },
            { name: "constructor", why: "toString" },
            null,
            { name: "{game}", why: "missing" },
            { name: "{game}", why: "missing" },
        ];
        // Unknown pairs are skipped, and a pair sent twice is said once.
        expect(previewBlankNotes({ blanks: odd })).toHaveLength(1);
    });
    it("owns up to a shortened description only when the server says so", () => {
        expect(previewShortenedNote({ shortened: true })).toBe(
            "The description was too long for Discord, so it was shortened with …; everything else you wrote is kept.",
        );
        expect(previewShortenedNote({ shortened: false })).toBeNull();
        expect(previewShortenedNote({})).toBeNull();
        expect(previewShortenedNote(undefined)).toBeNull();
    });
    it("builds a line-count token from the served name", () => {
        expect(linesToken("{description}", "first")).toBe("{description:1}");
        expect(linesToken("{description}", "first", 7)).toBe("{description:1}");
        expect(linesToken("{description}", "lines", 3)).toBe("{description:3}");
        expect(linesToken("{description}", "lines", 20)).toBe("{description:20}");
        expect(linesToken("{description}", "all")).toBe("{description}");
        expect(linesToken("{description}", "all", 5)).toBe("{description}");
        // Whatever the server names a line-aware placeholder, the token follows.
        expect(linesToken("{notes}", "lines", 2)).toBe("{notes:2}");
    });
    it("gives a token a line of its own, adding only the newlines that are missing", () => {
        const t = "{description:1}";
        // An empty field.
        expect(placeOnOwnLine("", t, "")).toEqual({ text: t, caret: t.length });
        // The caret at the end of a line of text.
        expect(placeOnOwnLine("**{title}**", t, "")).toEqual({
            text: `**{title}**\n${t}`,
            caret: `**{title}**\n${t}`.length,
        });
        // The caret at the very start.
        expect(placeOnOwnLine("", t, "[Open]({url})")).toEqual({ text: `${t}\n[Open]({url})`, caret: t.length });
        // The caret on an already-empty line between two lines: nothing is added.
        expect(placeOnOwnLine("a\n", t, "\nb")).toEqual({ text: `a\n${t}\nb`, caret: 2 + t.length });
        // The caret in the middle of a line splits it around the token.
        expect(placeOnOwnLine("hel", t, "lo")).toEqual({ text: `hel\n${t}\nlo`, caret: 4 + t.length });
        // The caret always lands right after the token, before the newline that follows it.
        const placed = placeOnOwnLine("a", t, "b");
        expect(placed.text.slice(0, placed.caret)).toBe(`a\n${t}`);
    });
    it("summarises an event in one line", () => {
        const ev = {
            webhooks: [
                { name: "#news", url: hook },
                { name: "", url: hook },
            ],
            cooldownSeconds: 1800,
            sentCount: 2,
            lastSentAt: Math.floor(Date.now() / 1000) - 120,
        };
        expect(eventSummary(ev)).toBe("#news, webhook 123456789012345678 · 30m gap · sent 2×, last 2 minutes ago");
        expect(eventSummary({ webhooks: [], cooldownSeconds: 0, sentCount: 0 })).toBe(
            "no webhooks · no gap · never sent",
        );
    });
});

describe("throttleWaitMs", () => {
    it("waits as long as the server asked", () => {
        expect(throttleWaitMs(3, 1)).toBe(3000);
        expect(throttleWaitMs(3, 5)).toBe(3000);
        expect(throttleWaitMs(600, 1)).toBe(MAX_PREVIEW_THROTTLE_MS);
    });

    it("backs off on its own when the wait is unknown", () => {
        expect(throttleWaitMs(0, 1)).toBe(1000);
        expect(throttleWaitMs(0, 2)).toBe(2000);
        expect(throttleWaitMs(0, 3)).toBe(4000);
        expect(throttleWaitMs(0, 50)).toBe(MAX_PREVIEW_THROTTLE_MS);
        expect(throttleWaitMs(0, 0)).toBe(1000);
    });
});
