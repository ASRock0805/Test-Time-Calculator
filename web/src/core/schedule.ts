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
  const completionSeconds = parseClock(completion);
  const startSeconds = parseClock(start);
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
