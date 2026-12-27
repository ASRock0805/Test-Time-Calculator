import { describe, expect, it } from "vitest";
import { exportCsv, floatTime, formatDuration, parseClock, parseCsv, scheduleStats } from "./schedule";

// Expected values verified against the Python v1 CLI formulas:
// total = sum(end - start); float = (completion - start window) - total.
describe("schedule equivalence with Python v1", () => {
  it("regular schedule with idle gap", () => {
    const stats = scheduleStats([
      { name: "A", start: "09:00:00", end: "10:30:00" },
      { name: "B", start: "11:00:00", end: "12:00:00" },
    ]);
    expect(stats).toEqual({ totalSeconds: 9000, spanSeconds: 10800, floatSeconds: 1800 });
  });
  it("back-to-back schedule has zero float", () => {
    const stats = scheduleStats([
      { name: "A", start: "08:00:00", end: "09:00:00" },
      { name: "B", start: "09:00:00", end: "09:45:00" },
    ]);
    expect(stats.floatSeconds).toBe(0);
    expect(formatDuration(stats.totalSeconds)).toBe("1:45:00");
  });
  it("floatTime mirrors calculate_float_time including HHMM and rollover", () => {
    expect(floatTime(9000, "17:00:00", "09:00:00")).toBe(19800);
    expect(floatTime(3600, "0100", "2300")).toBe(3600);
    expect(floatTime(3600, "invalid", "09:00:00")).toBeNull();
  });
  it("invalid clock values are rejected", () => {
    expect(parseClock("25:00:00")).toBeNull();
    expect(parseClock("9:00")).toBeNull();
    expect(parseClock("0930")).toBe(34200);
  });
  it("csv round-trip with quoting", () => {
    const tasks = [{ name: 'OTA, "band 78"', start: "09:00:00", end: "10:00:00" }];
    expect(parseCsv(exportCsv(tasks))).toEqual(tasks);
  });
});
