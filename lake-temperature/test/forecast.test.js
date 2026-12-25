import { describe, expect, it } from "vitest";
import { airByHour, DEFAULT_RATE, fitRate, predict } from "../src/forecast.ts";

const HOUR = 3600000;
const start = Date.parse("2026-12-01T00:00:00Z");

describe("forecast model", () => {
  it("recovers the rate from readings that follow it", () => {
    const air = new Map();
    const readings = [];
    let water = 8;
    for (let i = 0; i < 100; i++) {
      const a = 2 + 3 * Math.sin(i / 5);
      air.set(start + i * HOUR, a);
      readings.push({ timestamp: new Date(start + i * HOUR).toISOString(), temperature_c: water });
      water += 0.02 * (a - water);
    }
    expect(fitRate(readings, air)).toBeCloseTo(0.02, 3);
  });

  it("falls back to the default rate without data", () => {
    expect(fitRate([], new Map())).toBe(DEFAULT_RATE);
  });

  it("predicts the water moving towards the air temperature", () => {
    const times = ["2026-12-01T00", "2026-12-01T01", "2026-12-01T02", "2026-12-01T03"].map((t) => `${t}:00`);
    const air = airByHour(times, [0, 0, 0, null]);
    const points = predict({ timestamp: "2026-12-01T00:30:00Z", temperature_c: 10 }, air, 0.1);
    expect(points).toHaveLength(2);
    expect(points[0].temperature_c).toBeLessThan(10);
    expect(points[1].temperature_c).toBeLessThan(points[0].temperature_c);
  });
});
