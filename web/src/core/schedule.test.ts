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

import { batchStats, dedupeRecords, parseMeasurementFile } from "./schedule";
import type { MeasurementRecord } from "./schedule";

const SAMPLE_A1 = `"File Name:        2026.06.26.02.36.17.raw\r\r\nTest Method:      Two-Axis Dual-Polarization Sensitivity Pattern Measurement\r\nTest Start Time:  2026/06/26 01:50:15\r\r\nTest End Time:    2026/06/26 02:36:17\r\nComments:\r\n_TIS_FS_NR_CA_n2+n77_20MHz_Sample_R1\r\nPost-Processing Duration (msec):  49.0001868456602\r\n"\r\nPolarization,,,,,,,,,\r\nTheta,Theta Angle,0,30,60,90,120,150,180,\r\n`;

describe("A1 measurement log parsing", () => {
  it("parses multiline A1 with mixed line endings; duration equals 2762 s", () => {
    const record = parseMeasurementFile("sample.csv", SAMPLE_A1) as MeasurementRecord;
    expect(record.method).toContain("Sensitivity Pattern");
    expect(record.comments).toContain("Sample_R1");
    expect((record.endMs - record.startMs) / 1000).toBe(2762);
  });
  it("reports invalid files without throwing", () => {
    expect(parseMeasurementFile("bad.csv", "no timestamps")).toContain("Test Start Time");
  });
  it("batch stats: total, span, float, overlap, dedupe, cross-day", () => {
    const mk = (name: string, start: string, end: string) =>
      parseMeasurementFile(name, `"File Name: ${name}\nTest Start Time: ${start}\nTest End Time: ${end}\n"`) as MeasurementRecord;
    const records = [
      mk("a.raw", "2026/06/26 23:30:00", "2026/06/27 00:30:00"),
      mk("b.raw", "2026/06/27 01:00:00", "2026/06/27 02:00:00"),
      mk("a.raw", "2026/06/26 23:30:00", "2026/06/27 00:30:00"),
    ];
    const { records: unique, duplicates } = dedupeRecords(records);
    expect(duplicates).toBe(1);
    expect(batchStats(unique)).toEqual({
      totalSeconds: 7200, spanSeconds: 9000, floatSeconds: 1800, hasOverlap: false,
    });
    const overlapping = [mk("c.raw", "2026/06/27 01:30:00", "2026/06/27 02:30:00"), ...unique];
    expect(batchStats(overlapping).hasOverlap).toBe(true);
  });
});

import { format24h, parse24h } from "./schedule";

describe("24-hour clock handling", () => {
  it("parses HH:MM, HH:MM:SS, and HHMM identically", () => {
    expect(parse24h("08:30")).toBe(30600);
    expect(parse24h("08:30:00")).toBe(30600);
    expect(parse24h("0830")).toBe(30600);
  });
  it("rejects out-of-range values", () => {
    expect(parse24h("25:00")).toBeNull();
    expect(parse24h("12:60")).toBeNull();
  });
  it("formats without AM/PM", () => {
    const text = format24h(new Date(2026, 5, 26, 13, 5, 9).getTime());
    expect(text).toBe("2026/06/26 13:05:09");
    expect(text).not.toMatch(/AM|PM/);
  });
});

import { floatTime as floatTimeCalc, matchShift, SHIFT_PRESETS } from "./schedule";

describe("shift presets", () => {
  it("durations and overnight flags match the practical roster", () => {
    const expected: [number, boolean][] = [
      [32400, false], [30600, true], [27000, false], [43200, false], [43200, true],
    ];
    SHIFT_PRESETS.forEach((preset, i) => {
      const window = floatTimeCalc(0, preset.end, preset.start);
      expect(window).toBe(expected[i][0]);
      expect(preset.end < preset.start).toBe(expected[i][1]);
    });
  });
  it("manual edits enter Custom / Overtime without changing totals", () => {
    expect(matchShift("09:00", "18:00")?.name).toBe("Morning Shift");
    expect(matchShift("09:00", "20:00")).toBeNull();
    expect(matchShift("0830", "1730")).toBeNull();
  });
});

import { anchorShiftToLogs, isOutsideShift, timelineRange } from "./schedule";

const rec = (s: string, e: string): MeasurementRecord => ({
  fileName: "x.csv", startMs: new Date(s).getTime(), endMs: new Date(e).getTime(),
  method: "", comments: "",
});

describe("shift anchoring and timeline range", () => {
  const logs = [rec("2026-06-26T01:50:15", "2026-06-26T02:36:17")];
  it("evening shift anchors back to D-1 for after-midnight logs", () => {
    const shift = anchorShiftToLogs("17:30", "02:00", logs)!;
    expect(format24h(shift[0])).toBe("2026/06/25 17:30:00");
    expect(format24h(shift[1])).toBe("2026/06/26 02:00:00");
  });
  it("night shift anchors on D; holiday night spans +1d", () => {
    const night = anchorShiftToLogs("01:30", "09:00", logs)!;
    expect(format24h(night[0])).toBe("2026/06/26 01:30:00");
    const holiday = anchorShiftToLogs("21:00", "09:00", logs)!;
    expect((holiday[1] - holiday[0]) / 3600000).toBe(12);
  });
  it("zero overlap falls back to D", () => {
    const noon = [rec("2026-06-26T12:00:00", "2026-06-26T13:00:00")];
    const shift = anchorShiftToLogs("01:30", "02:00", noon)!;
    expect(format24h(shift[0])).toBe("2026/06/26 01:30:00");
  });
  it("shift view unions ranges and changes with the shift", () => {
    const night = anchorShiftToLogs("01:30", "09:00", logs)!;
    const morning = anchorShiftToLogs("09:00", "18:00", logs)!;
    const a = timelineRange("shift", night, logs);
    const b = timelineRange("shift", morning, logs);
    expect(b[1] - b[0]).toBeGreaterThan(a[1] - a[0]);
    const logsOnly = timelineRange("logs", night, logs);
    expect(logsOnly[0]).toBe(logs[0].startMs);
    expect(isOutsideShift(logs[0], morning)).toBe(true);
    expect(isOutsideShift(logs[0], night)).toBe(false);
  });
});

import { chooseTickStep, packLanes } from "./schedule";

describe("lane packing and tick spacing", () => {
  it("non-overlapping records share lane 0; overlaps spill", () => {
    const lanes = packLanes([
      rec("2026-06-26T01:00:00", "2026-06-26T02:00:00"),
      rec("2026-06-26T02:00:00", "2026-06-26T03:00:00"),
      rec("2026-06-26T02:30:00", "2026-06-26T03:30:00"),
    ]);
    expect(lanes).toEqual([0, 0, 1]);
  });
  it("tick step keeps at least 80px spacing", () => {
    expect(chooseTickStep(7.5 * 3600, 680)).toBe(3600);
    expect(chooseTickStep(12 * 3600, 680)).toBe(7200);
    expect(chooseTickStep(3600, 680)).toBe(900);
  });
});
