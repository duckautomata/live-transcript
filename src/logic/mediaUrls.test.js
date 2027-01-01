import { describe, expect, it } from "vitest";
import { server } from "../config";
import { frameThumbnail, getFrameUrl } from "./mediaUrls";

const R2 = "https://media.example.com";

describe("getFrameUrl", () => {
    it("names the file of each size", () => {
        const url = (size) => getFrameUrl(R2, "doki", "stream1", "file1", size);
        expect(url("thumb")).toBe(`${R2}/doki/stream1/frame/file1_t.webp`);
        expect(url("medium")).toBe(`${R2}/doki/stream1/frame/file1_m.webp`);
        expect(url("full")).toBe(`${R2}/doki/stream1/frame/file1.webp`);
        expect(url("legacy")).toBe(`${R2}/doki/stream1/frame/file1.jpg`);
    });

    it("asks the server itself when it has no media base url", () => {
        expect(getFrameUrl("", "doki", "stream1", "file1", "full")).toBe(`${server}/doki/frame/stream1/file1.webp`);
    });

    it("has no url for a line without a file", () => {
        expect(getFrameUrl(R2, "doki", "stream1", undefined, "full")).toBeUndefined();
    });
});

describe("frameThumbnail", () => {
    it("offers a larger file to high-density screens and the old .jpg as a fallback", () => {
        const base = `${R2}/doki/stream1/frame/file1`;
        expect(frameThumbnail(R2, "doki", "stream1", "file1")).toEqual({
            src: `${base}_t.webp`,
            srcSet: `${base}_t.webp 1x, ${base}_m.webp 2x`,
            fallbackSrc: `${base}.jpg`,
        });
    });

    it("is empty for a line without a file", () => {
        expect(frameThumbnail(R2, "doki", "stream1", undefined)).toEqual({});
    });
});
