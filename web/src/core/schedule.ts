/** Core schedule mathematics, numerically equivalent to the Python v1 CLI. */

/** One scheduled test task. */
export interface Task {
  /** Task name. */
  name: string;
  /** Start time as `HH:MM:SS`. */
  start: string;
  /** End time as `HH:MM:SS`. */
  end: string;
}

/** Aggregated schedule statistics in seconds. */
export interface ScheduleStats {
  /** Sum of task durations. */
  totalSeconds: number;
  /** Span from earliest start to latest end. */
  spanSeconds: number;
  /** Idle slack inside the span (span minus total). */
  floatSeconds: number;
}

/**
 * Parse `HH:MM:SS` or `HHMM` into seconds after midnight.
 * @param value - Time string.
 * @returns Seconds, or null for invalid input.
 */
export function parseClock(value: string): number | null {
  const normalized = /^\d{4}$/.test(value.trim())
    ? `${value.trim().slice(0, 2)}:${value.trim().slice(2)}:00`
    : value.trim();
  const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(normalized);
  if (!match) return null;
  const [, h, m, s] = match.map(Number);
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

/**
 * Duration of one task in seconds, crossing midnight when end precedes start.
 * @param task - Task interval.
 * @returns Duration seconds, or null when unparseable.
 */
export function taskDuration(task: Task): number | null {
  const start = parseClock(task.start);
  const end = parseClock(task.end);
  if (start === null || end === null) return null;
  return end >= start ? end - start : end + 86400 - start;
}

/**
 * Aggregate total, span, and float time exactly as the Python CLI:
 * total is the sum of intervals; float is the work window minus total.
 * @param tasks - Scheduled tasks.
 * @returns Statistics in seconds.
 */
export function scheduleStats(tasks: Task[]): ScheduleStats {
  const valid = tasks
    .map((t) => ({ start: parseClock(t.start), duration: taskDuration(t) }))
    .filter((t): t is { start: number; duration: number } => t.start !== null && t.duration !== null);
  const totalSeconds = valid.reduce((sum, t) => sum + t.duration, 0);
  if (valid.length === 0) return { totalSeconds: 0, spanSeconds: 0, floatSeconds: 0 };
  const spanStart = Math.min(...valid.map((t) => t.start));
  const spanEnd = Math.max(...valid.map((t) => t.start + t.duration));
  const spanSeconds = spanEnd - spanStart;
  return { totalSeconds, spanSeconds, floatSeconds: spanSeconds - totalSeconds };
}

/**
 * Float time for an explicit work window, mirroring
 * `calculate_float_time` in the Python CLI (next-day rollover included).
 * @param totalSeconds - Sum of task durations.
 * @param completion - Window completion clock.
 * @param start - Window start clock.
 * @returns Float seconds, or null for invalid input.
 */
export function floatTime(totalSeconds: number, completion: string, start: string): number | null {
  const completionSeconds = parse24h(completion);
  const startSeconds = parse24h(start);
  if (completionSeconds === null || startSeconds === null) return null;
  const window = completionSeconds >= startSeconds
    ? completionSeconds - startSeconds
    : completionSeconds + 86400 - startSeconds;
  return window - totalSeconds;
}

/**
 * Format seconds as `H:MM:SS` (Python `timedelta` style for positive spans).
 * @param seconds - Duration in seconds.
 * @returns Formatted duration.
 */
export function formatDuration(seconds: number): string {
  const sign = seconds < 0 ? "-" : "";
  const abs = Math.abs(Math.round(seconds));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  return `${sign}${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Parse CSV with `name,start,end` columns and RFC 4180 quoting.
 * @param text - CSV document.
 * @returns Parsed tasks (header row skipped when present).
 */
export function parseCsv(text: string): Task[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows
    .filter((r) => r.length >= 3 && r[0].trim().toLowerCase() !== "name")
    .map((r) => ({ name: r[0].trim(), start: r[1].trim(), end: r[2].trim() }));
}

/**
 * Serialize tasks to CSV with RFC 4180 quoting.
 * @param tasks - Tasks to export.
 * @returns CSV document.
 */
export function exportCsv(tasks: Task[]): string {
  const quote = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return ["name,start,end", ...tasks.map((t) => [quote(t.name), t.start, t.end].join(","))].join("\n") + "\n";
}

/** One measurement record parsed from a log file A1 metadata cell. */
export interface MeasurementRecord {
  /** Source file name. */
  fileName: string;
  /** Test method label. */
  method: string;
  /** Start timestamp (epoch ms, local). */
  startMs: number;
  /** End timestamp (epoch ms, local). */
  endMs: number;
  /** Optional comment line. */
  comments: string;
}

/**
 * Extract the first RFC 4180 quoted cell (A1), tolerating mixed
 * CR-CR-LF, CRLF, and LF line endings inside the quoted field.
 * @param text - Full CSV document text.
 * @returns A1 cell content, or the raw text when unquoted.
 */
export function extractA1(text: string): string {
  const trimmed = text.replace(/^\uFEFF/, "");
  if (!trimmed.startsWith('"')) return trimmed;
  let cell = "";
  for (let i = 1; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"') {
      if (trimmed[i + 1] === '"') { cell += '"'; i++; }
      else return cell;
    } else cell += ch;
  }
  return cell;
}

/**
 * Parse a `YYYY/MM/DD HH:MM:SS` timestamp (dash separators accepted).
 * @param value - Timestamp string.
 * @returns Epoch milliseconds, or null.
 */
export function parseTimestamp(value: string): number | null {
  const match = /(\d{4})[/-](\d{2})[/-](\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

/**
 * Parse one measurement log file exactly as the Python CLI does:
 * regex extraction of Test Start/End Time from the file content.
 * @param fileName - Source file name for reporting.
 * @param text - File content.
 * @returns Record, or an error message string.
 */
export function parseMeasurementFile(fileName: string, text: string): MeasurementRecord | string {
  const cell = extractA1(text);
  const field = (label: string) => {
    const match = new RegExp(`${label}:\\s*(.+)`).exec(cell);
    return match ? match[1].trim() : "";
  };
  const startMs = parseTimestamp(field("Test Start Time"));
  const endMs = parseTimestamp(field("Test End Time"));
  if (startMs === null) return "Missing or invalid Test Start Time";
  if (endMs === null) return "Missing or invalid Test End Time";
  const commentsMatch = /Comments:\s*\r?\n([^\r\n]*)/.exec(cell);
  return {
    fileName: field("File Name") || fileName,
    method: field("Test Method"),
    startMs,
    endMs,
    comments: commentsMatch ? commentsMatch[1].trim() : "",
  };
}

/** Batch statistics over measurement records, in seconds. */
export interface BatchStats {
  /** Sum of individual durations (Python total_test_time). */
  totalSeconds: number;
  /** Latest end minus earliest start. */
  spanSeconds: number;
  /** Span minus total; negative indicates overlapping intervals. */
  floatSeconds: number;
  /** Whether any intervals overlap. */
  hasOverlap: boolean;
}

/**
 * Aggregate records with the Python formulas: total is the sum of
 * per-file (end - start); float is the overall window minus total.
 * @param records - Measurement records.
 * @returns Batch statistics.
 */
export function batchStats(records: MeasurementRecord[]): BatchStats {
  if (records.length === 0) return { totalSeconds: 0, spanSeconds: 0, floatSeconds: 0, hasOverlap: false };
  const sorted = [...records].sort((a, b) => a.startMs - b.startMs);
  const totalSeconds = sorted.reduce((sum, r) => sum + (r.endMs - r.startMs) / 1000, 0);
  const spanSeconds = (Math.max(...sorted.map((r) => r.endMs)) - sorted[0].startMs) / 1000;
  let hasOverlap = false;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startMs < sorted[i - 1].endMs) hasOverlap = true;
  }
  return { totalSeconds, spanSeconds, floatSeconds: spanSeconds - totalSeconds, hasOverlap };
}

/**
 * Deduplicate records by file name plus start timestamp.
 * @param records - Candidate records.
 * @returns Unique records sorted by start time, with duplicate count.
 */
export function dedupeRecords(records: MeasurementRecord[]): { records: MeasurementRecord[]; duplicates: number } {
  const seen = new Set<string>();
  const unique: MeasurementRecord[] = [];
  let duplicates = 0;
  for (const record of [...records].sort((a, b) => a.startMs - b.startMs)) {
    const key = `${record.fileName}|${record.startMs}`;
    if (seen.has(key)) duplicates++;
    else { seen.add(key); unique.push(record); }
  }
  return { records: unique, duplicates };
}

/**
 * Parse a 24-hour clock input in HH:MM, HH:MM:SS, or HHMM form.
 * @param value - User input.
 * @returns Seconds after midnight, or null when invalid.
 */
export function parse24h(value: string): number | null {
  const trimmed = value.trim();
  if (/^\d{4}$/.test(trimmed)) return parseClock(trimmed);
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  return parseClock(`${match[1]}:${match[2]}:${match[3] ?? "00"}`);
}

/**
 * Format epoch milliseconds as YYYY/MM/DD HH:MM:SS (24-hour, locale-free).
 * @param ms - Epoch milliseconds.
 * @returns Zero-padded timestamp.
 */
export function format24h(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Format epoch milliseconds as HH:MM (24-hour, locale-free).
 * @param ms - Epoch milliseconds.
 * @returns Zero-padded clock.
 */
export function formatClock24h(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Practical shift preset for the work window. */
export interface ShiftPreset {
  /** Display name. */
  name: string;
  /** Start clock HH:MM. */
  start: string;
  /** End clock HH:MM. */
  end: string;
  /** Group label. */
  group: "Weekday" | "Holiday";
}

/** Five practical shift presets; selection never filters loaded files. */
export const SHIFT_PRESETS: ShiftPreset[] = [
  { name: "Morning Shift", start: "09:00", end: "18:00", group: "Weekday" },
  { name: "Evening Shift", start: "17:30", end: "02:00", group: "Weekday" },
  { name: "Night Shift", start: "01:30", end: "09:00", group: "Weekday" },
  { name: "Morning Holiday Shift", start: "09:00", end: "21:00", group: "Holiday" },
  { name: "Night Holiday Shift", start: "21:00", end: "09:00", group: "Holiday" },
];

/**
 * Match a work window against the shift presets.
 * @param start - Window start input.
 * @param end - Window end input.
 * @returns Matching preset, or null for Custom / Overtime.
 */
export function matchShift(start: string, end: string): ShiftPreset | null {
  const s = parse24h(start);
  const e = parse24h(end);
  if (s === null || e === null) return null;
  return SHIFT_PRESETS.find((p) => parse24h(p.start) === s && parse24h(p.end) === e) ?? null;
}

/**
 * Anchor a daily shift window to the dates of loaded logs.
 * Candidates D-1, D, and D+1 (D = date of the earliest log) are scored by
 * total overlap seconds with the logs; ties prefer D, and zero overlap
 * everywhere also falls back to D.
 * @param startInput - Shift start clock (HH:MM / HH:MM:SS / HHMM).
 * @param endInput - Shift end clock; earlier than start means overnight.
 * @param records - Loaded measurement records.
 * @returns Absolute [shiftStartMs, shiftEndMs], or null on invalid input.
 */
export function anchorShiftToLogs(
  startInput: string, endInput: string, records: MeasurementRecord[],
): [number, number] | null {
  const startSec = parse24h(startInput);
  const endSec = parse24h(endInput);
  if (startSec === null || endSec === null) return null;
  const durationMs = ((endSec < startSec ? endSec + 86400 : endSec) - startSec) * 1000;
  const base = records.length
    ? new Date(Math.min(...records.map((r) => r.startMs)))
    : new Date();
  base.setHours(0, 0, 0, 0);
  let best: [number, number] | null = null;
  let bestOverlap = -1;
  for (const offsetDays of [0, -1, 1]) {
    const startMs = base.getTime() + offsetDays * 86400000 + startSec * 1000;
    const endMs = startMs + durationMs;
    const overlap = records.reduce(
      (sum, r) => sum + Math.max(0, Math.min(r.endMs, endMs) - Math.max(r.startMs, startMs)),
      0,
    );
    if (overlap > bestOverlap) { bestOverlap = overlap; best = [startMs, endMs]; }
  }
  return best;
}

/**
 * Compute the timeline view range.
 * @param mode - "shift" unions shift and logs; "logs" uses logs only.
 * @param shift - Anchored [startMs, endMs] or null.
 * @param records - Loaded records.
 * @returns [viewStartMs, viewEndMs] with small padding in shift mode.
 */
export function timelineRange(
  mode: "shift" | "logs", shift: [number, number] | null, records: MeasurementRecord[],
): [number, number] {
  const logStart = records.length ? Math.min(...records.map((r) => r.startMs)) : 0;
  const logEnd = records.length ? Math.max(...records.map((r) => r.endMs)) : 3600000;
  if (mode === "logs" || !shift) return [logStart, Math.max(logEnd, logStart + 60000)];
  const start = Math.min(shift[0], logStart);
  const end = Math.max(shift[1], logEnd);
  const pad = (end - start) * 0.02;
  return [start - pad, end + pad];
}

/**
 * Whether a record extends outside the anchored shift window.
 * @param record - Measurement record.
 * @param shift - Anchored [startMs, endMs] or null.
 * @returns True when any part lies outside.
 */
export function isOutsideShift(record: MeasurementRecord, shift: [number, number] | null): boolean {
  return shift !== null && (record.startMs < shift[0] || record.endMs > shift[1]);
}

/**
 * Greedy interval lane packing: non-overlapping records share lane 0;
 * a record moves to the next lane only when it overlaps that lane's last end.
 * @param records - Records sorted by start time.
 * @returns Lane index per record, aligned with the input order.
 */
export function packLanes(records: MeasurementRecord[]): number[] {
  const laneEnds: number[] = [];
  return records.map((record) => {
    const lane = laneEnds.findIndex((end) => record.startMs >= end);
    if (lane === -1) { laneEnds.push(record.endMs); return laneEnds.length - 1; }
    laneEnds[lane] = record.endMs;
    return lane;
  });
}

/**
 * Choose a tidy tick step keeping adjacent ticks at least 80 px apart.
 * @param spanSeconds - Visible span in seconds.
 * @param widthPx - Canvas width in pixels.
 * @returns Step in seconds from 15m/30m/1h/2h/3h/4h.
 */
export function chooseTickStep(spanSeconds: number, widthPx: number): number {
  for (const step of [900, 1800, 3600, 7200, 10800, 14400]) {
    if ((step / Math.max(spanSeconds, 1)) * widthPx >= 80) return step;
  }
  return 14400;
}
