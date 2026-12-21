import { describe, expect, it } from "vitest";
import { RECONNECT_BASE_MS, RECONNECT_MAX_MS, reconnectDelay } from "./reconnect";

describe("reconnectDelay", () => {
    it("doubles from one second", () => {
        const middle = () => 0.5; // jitter factor of exactly 1
        expect(reconnectDelay(0, middle)).toBe(RECONNECT_BASE_MS);
        expect(reconnectDelay(1, middle)).toBe(2000);
        expect(reconnectDelay(2, middle)).toBe(4000);
        expect(reconnectDelay(3, middle)).toBe(8000);
        expect(reconnectDelay(4, middle)).toBe(16_000);
    });

    it("stops growing at the cap, however many attempts failed", () => {
        const middle = () => 0.5;
        expect(reconnectDelay(5, middle)).toBe(RECONNECT_MAX_MS);
        expect(reconnectDelay(50, middle)).toBe(RECONNECT_MAX_MS);
        expect(reconnectDelay(1e9, middle)).toBe(RECONNECT_MAX_MS);
        expect(reconnectDelay(Infinity, middle)).toBe(RECONNECT_MAX_MS);
    });

    it("spreads each delay by plus or minus half", () => {
        expect(reconnectDelay(0, () => 0)).toBe(500);
        expect(reconnectDelay(0, () => 0.999999)).toBe(1500);
        expect(reconnectDelay(10, () => 0)).toBe(RECONNECT_MAX_MS / 2);
        expect(reconnectDelay(10, () => 0.999999)).toBe((RECONNECT_MAX_MS * 3) / 2);
    });

    it("gives clients dropped together different delays", () => {
        const delays = new Set(Array.from({ length: 50 }, () => reconnectDelay(0)));
        expect(delays.size).toBeGreaterThan(10);
        for (const d of delays) {
            expect(d).toBeGreaterThanOrEqual(500);
            expect(d).toBeLessThanOrEqual(1500);
        }
    });

    it("treats a missing or negative count as the first retry", () => {
        const middle = () => 0.5;
        expect(reconnectDelay(-3, middle)).toBe(RECONNECT_BASE_MS);
        expect(reconnectDelay(NaN, middle)).toBe(RECONNECT_BASE_MS);
        expect(reconnectDelay(undefined, middle)).toBe(RECONNECT_BASE_MS);
    });
});
