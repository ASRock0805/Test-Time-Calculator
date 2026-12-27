/** Test-Time Calculator: precision workbench for RF/OTA test logs. */
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  anchorShiftToLogs, batchStats, chooseTickStep, dedupeRecords, floatTime,
  format24h, formatClock24h, formatDuration, isOutsideShift, matchShift,
  packLanes, parse24h, parseMeasurementFile, SHIFT_PRESETS, timelineRange,
} from "./core/schedule";
import type { MeasurementRecord } from "./core/schedule";
import "./styles.css";

/** Generate anonymized sample files in the exact A1 metadata format. */
function sampleFiles(): { name: string; text: string }[] {
  const specs: [string, string][] = [
    ["2026/06/26 01:50:15", "2026/06/26 02:36:17"],
    ["2026/06/26 03:00:00", "2026/06/26 03:52:40"],
    ["2026/06/26 04:10:00", "2026/06/26 04:58:05"],
    ["2026/06/26 05:20:00", "2026/06/26 06:05:30"],
    ["2026/06/26 23:30:00", "2026/06/27 00:30:00"],
  ];
  return specs.map(([start, end], i) => ({
    name: `sample_${i + 1}.csv`,
    text: `"File Name:        synthetic_sample_${i + 1}.raw\r\r\nTest Method:      Synthetic Pattern Measurement\r\nTest Start Time:  ${start}\r\r\nTest End Time:    ${end}\r\nComments:\r\n_Synthetic_Sample_R${i + 1}\r\n"\r\nPolarization,,,,,,,,,\r\nTheta,Theta Angle,0,30,60,90,120,150,180,\r\n`,
  }));
}

const SHORT: Record<string, string> = {
  "Morning Shift": "Morning", "Evening Shift": "Evening", "Night Shift": "Night",
  "Morning Holiday Shift": "Holiday Day", "Night Holiday Shift": "Holiday Night",
};

/** Root workbench component. */
function App() {
  const [records, setRecords] = useState<MeasurementRecord[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [selected, setSelected] = useState<MeasurementRecord | null>(null);
  const [dark, setDark] = useState(false);
  const [windowStart, setWindowStart] = useState("01:30");
  const [windowEnd, setWindowEnd] = useState("09:00");
  const [viewMode, setViewMode] = useState<"shift" | "logs">("shift");
  const [dragging, setDragging] = useState(false);
  const [canvasWidth, setCanvasWidth] = useState(680);
  const canvasRef = useRef<HTMLDivElement>(null);
  const stats = batchStats(records);
  const startSec = parse24h(windowStart);
  const endSec = parse24h(windowEnd);
  const overnight = startSec !== null && endSec !== null && endSec < startSec;
  const windowFloat = floatTime(stats.totalSeconds, windowEnd, windowStart);
  const windowSeconds = startSec !== null && endSec !== null
    ? (overnight ? endSec + 86400 - startSec : endSec - startSec) : null;
  const activeShift = matchShift(windowStart, windowEnd);
  const shift = anchorShiftToLogs(windowStart, windowEnd, records);
  const [viewStart, viewEnd] = timelineRange(viewMode, shift, records);
  const spanMs = Math.max(viewEnd - viewStart, 1);
  const tickStep = chooseTickStep(spanMs / 1000, Math.max(canvasWidth, 680));
  const ticks: number[] = [];
  for (let t = Math.ceil(viewStart / (tickStep * 1000)) * tickStep * 1000; t <= viewEnd; t += tickStep * 1000) ticks.push(t);
  const lanes = packLanes(records);
  const laneCount = Math.max(1, ...lanes.map((l) => l + 1));
  const pct = (ms: number) => ((ms - viewStart) / spanMs) * 100;
  const utilization = windowSeconds ? (stats.totalSeconds / windowSeconds) * 100 : 0;

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setCanvasWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [records.length]);

  /** Import files with dedupe and error reporting. */
  async function importFiles(files: { name: string; text: string }[], append: boolean) {
    const parsed: MeasurementRecord[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const result = parseMeasurementFile(file.name, file.text);
      if (typeof result === "string") errors.push(`${file.name}: ${result}`);
      else parsed.push(result);
    }
    const { records: unique, duplicates } = dedupeRecords(append ? [...records, ...parsed] : parsed);
    setRecords(unique);
    const messages = [...errors];
    if (duplicates > 0) messages.push(`${duplicates} duplicate record(s) skipped.`);
    if (batchStats(unique).hasOverlap) messages.push("Warning: overlapping measurement intervals detected.");
    setNotices(messages);
  }

  /** Read browser files and import. */
  async function importBrowserFiles(list: FileList | File[], append: boolean) {
    await importFiles(
      await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() }))),
      append,
    );
  }

  /** Export summary CSV with 24-hour timestamps. */
  function exportReport() {
    const rows = [
      ["Total Test Time (s)", String(stats.totalSeconds)],
      ["Overall Span (s)", String(stats.spanSeconds)],
      ["Float Time (s)", String(windowFloat ?? stats.floatSeconds)],
      [],
      ["File", "Start Time", "End Time", "Test Time (s)", "Test Method"],
      ...records.map((r) => [
        r.fileName, format24h(r.startMs), format24h(r.endMs),
        String((r.endMs - r.startMs) / 1000), `"${r.method.replaceAll('"', '""')}"`,
      ]),
    ];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "test_times.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  /** Align the shift window to loaded logs. */
  function fitLogs() {
    if (!records.length) return;
    setWindowStart(formatClock24h(Math.min(...records.map((r) => r.startMs))));
    setWindowEnd(formatClock24h(Math.max(...records.map((r) => r.endMs))));
  }

  const clockInput = (label: string, value: string, set: (v: string) => void) => (
    <label class="inline-flex items-center gap-1">{label}
      <input type="text" inputMode="numeric" value={value} placeholder="HH:MM"
        style={{ width: "84px" }} class="min-h-11 border px-2 font-mono tabular-nums"
        aria-invalid={parse24h(value) === null}
        onInput={(e) => set((e.target as HTMLInputElement).value)}
        onBlur={() => {
          const parsed = parse24h(value);
          if (parsed !== null) {
            const pad = (n: number) => String(n).padStart(2, "0");
            set(`${pad(Math.floor(parsed / 3600))}:${pad(Math.floor((parsed % 3600) / 60))}`);
          }
        }} />
    </label>
  );

  const shiftLabel = (ms: number) => {
    const left = pct(ms);
    const transform = left < 12 ? "translateX(0)" : left > 88 ? "translateX(-100%)" : "translateX(-50%)";
    return (
      <span key={ms} data-shift-label class="absolute whitespace-nowrap text-xs font-mono"
        style={{ left: `${left}%`, transform, top: "4px" }}>
        Shift {formatClock24h(ms)}
      </span>
    );
  };

  return (
    <div class={dark ? "dark" : ""}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void importBrowserFiles(e.dataTransfer?.files ?? [], records.length > 0); }}>
      {dragging && records.length > 0 && (
        <div class="fixed inset-0 z-50 flex items-center justify-center pointer-events-none"
          style={{ background: "rgba(184,51,42,0.15)" }}>
          <strong>Drop .csv files to append</strong>
        </div>
      )}
      <main class="mx-auto px-4 py-4 tabular-nums" style={{ maxWidth: "1100px" }}>
        <header class="flex flex-wrap items-center gap-2 border-b pb-3">
          <h1 class="text-lg font-semibold">Test-Time Calculator</h1>
          <span class="text-sm hidden md:inline">RF/OTA Test Log Duration &amp; Timeline Analyzer</span>
          <span class="flex-1" />
          <label class="min-h-11 px-3 border inline-flex items-center cursor-pointer">
            Import CSV
            <input type="file" accept=".csv" multiple class="hidden"
              onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) void importBrowserFiles(f, records.length > 0); }} />
          </label>
          <button class="min-h-11 px-3 border" onClick={() => void importFiles(sampleFiles(), false)}>Sample</button>
          <button class="min-h-11 px-3 border" disabled={records.length === 0} onClick={exportReport}>Export</button>
          {records.length > 0 && (
            <button class="min-h-11 px-3 border" onClick={() => { setRecords([]); setNotices([]); setSelected(null); }}>Clear</button>
          )}
          <a class="min-h-11 px-2 inline-flex items-center" href="https://github.com/ASRock0805/Test-Time-Calculator">GitHub</a>
          <button class="min-h-11 px-3 border" onClick={() => setDark(!dark)}>{dark ? "Light" : "Dark"}</button>
        </header>

        <section class="border my-3 p-3" aria-label="Shift Window">
          <div class="hidden md:grid grid-cols-5 gap-2">
            {SHIFT_PRESETS.map((preset) => (
              <button key={preset.name} data-shift-button
                class="min-h-11 px-3 border text-left whitespace-nowrap"
                aria-pressed={activeShift?.name === preset.name}
                style={activeShift?.name === preset.name ? { background: "#B8332A", color: "#FAF7F2" } : undefined}
                onClick={() => { setWindowStart(preset.start); setWindowEnd(preset.end); }}>
                <span class="block font-semibold">{SHORT[preset.name]}</span>
                <span class="block font-mono text-sm">{preset.start}–{preset.end}</span>
              </button>
            ))}
          </div>
          <select class="md:hidden w-full min-h-11 border px-2" aria-label="Shift preset"
            value={activeShift?.name ?? "Custom / Overtime"}
            onChange={(e) => {
              const preset = SHIFT_PRESETS.find((p) => p.name === (e.target as HTMLSelectElement).value);
              if (preset) { setWindowStart(preset.start); setWindowEnd(preset.end); }
            }}>
            {SHIFT_PRESETS.map((preset) => (
              <option key={preset.name} value={preset.name}>
                {SHORT[preset.name]} {preset.start}–{preset.end}
              </option>
            ))}
            <option value="Custom / Overtime">Custom / Overtime</option>
          </select>
          <div class="flex flex-wrap items-center gap-2 mt-3">
            {clockInput("Start", windowStart, setWindowStart)}
            <span>→</span>
            {clockInput("End", windowEnd, setWindowEnd)}
            {overnight && <span class="border px-2 py-1 text-sm">+1d</span>}
            {!activeShift && <span class="border px-2 py-1 text-sm">Custom</span>}
            <button class="min-h-11 px-3 border" disabled={records.length === 0} onClick={fitLogs}>Fit Logs</button>
            <span class="flex-1" />
            <div class="min-w-56 flex-1 md:flex-none">
              <div class="h-1.5 w-full border" role="progressbar" aria-valuenow={Math.min(utilization, 100)}>
                <div style={{
                  width: `${Math.min(utilization, 100)}%`, height: "100%",
                  background: utilization > 100 ? "#DC2626" : "#B8332A",
                }} />
              </div>
              <p class="font-mono text-sm mt-1">
                Used {formatDuration(stats.totalSeconds)} / {windowSeconds !== null ? formatDuration(windowSeconds) : "--:--:--"}
                {" "}({utilization.toFixed(1)}%) · {(windowFloat ?? 0) < 0 ? "Overrun" : "Float"} {formatDuration(windowFloat ?? 0)}
              </p>
            </div>
          </div>
          {(startSec === null || endSec === null) && <p role="alert">Use HH:MM, HH:MM:SS, or HHMM (00–23).</p>}
        </section>

        {records.length === 0 ? (
          <section class="border border-dashed p-10 text-center my-3">
            <p>Drop measurement .csv files anywhere, or import above.</p>
            <button class="min-h-11 px-4 border mt-3" onClick={() => void importFiles(sampleFiles(), false)}>
              Load Sample Dataset
            </button>
          </section>
        ) : (
          <>
            {notices.map((n) => <p key={n} role="alert">{n}</p>)}
            <section class="grid grid-cols-2 md:grid-cols-4 border my-3 text-center divide-x">
              <div class="p-3"><div class="text-sm">Total Test Time</div>
                <strong class="font-mono">{formatDuration(stats.totalSeconds)}</strong>
                <div class="text-sm">{(stats.totalSeconds / 3600).toFixed(2)} h</div></div>
              <div class="p-3"><div class="text-sm">Float Time</div>
                <strong class={`font-mono ${(windowFloat ?? 0) < 0 ? "text-red-600" : ""}`}>
                  {formatDuration(windowFloat ?? stats.floatSeconds)}</strong>
                {(windowFloat ?? 0) < 0 && <div class="text-sm text-red-600">Overrun</div>}</div>
              <div class="p-3"><div class="text-sm">Utilization</div>
                <strong class="font-mono">{utilization.toFixed(1)}%</strong>
                <div class="text-sm">of {windowSeconds !== null ? formatDuration(windowSeconds) : "--"}</div></div>
              <div class="p-3"><div class="text-sm">Logs &amp; Span</div>
                <strong>{records.length}</strong>
                <div class="text-sm font-mono">
                  {formatClock24h(Math.min(...records.map((r) => r.startMs)))} → {formatClock24h(Math.max(...records.map((r) => r.endMs)))}
                </div></div>
            </section>

            <section class="border p-3 my-3" aria-label="Timeline">
              <div class="flex flex-wrap items-center gap-2">
                <strong>Timeline</strong>
                <span class="text-sm">Shift Band · Test Run · Outside / Overlap</span>
                <span class="flex-1" />
                {(["shift", "logs"] as const).map((mode) => (
                  <button key={mode} class="min-h-11 px-3 border" aria-pressed={viewMode === mode}
                    style={viewMode === mode ? { background: "#B8332A", color: "#FAF7F2" } : undefined}
                    onClick={() => setViewMode(mode)}>
                    {mode === "shift" ? "Shift View" : "Logs Only"}
                  </button>
                ))}
              </div>
              <div class="overflow-x-auto">
                <div ref={canvasRef} class="relative" style={{ minWidth: "680px", paddingInline: "24px" }}>
                  <div data-track="shift-labels" class="relative" style={{ height: "26px" }}>
                    {shift && [shift[0], shift[1]].map(shiftLabel)}
                  </div>
                  <div data-track="ticks" class="relative border-b" style={{ height: "24px" }}>
                    {ticks.map((t) => (
                      <span key={t} data-tick class="absolute whitespace-nowrap text-xs font-mono"
                        style={{ left: `${pct(t)}%`, transform: "translateX(-50%)", top: "3px" }}>
                        {formatClock24h(t)}
                        {new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0
                          ? ` ${String(new Date(t).getMonth() + 1).padStart(2, "0")}/${String(new Date(t).getDate()).padStart(2, "0")}` : ""}
                      </span>
                    ))}
                  </div>
                  <div class="relative" style={{ height: `${laneCount * 40 + 8}px` }}>
                    {shift && (
                      <div data-shift-band class="absolute top-0 bottom-0"
                        style={{
                          left: `${pct(shift[0])}%`,
                          width: `${Math.max(pct(shift[1]) - pct(shift[0]), 0)}%`,
                          background: "rgba(184,51,42,0.12)",
                          borderLeft: "1px dashed #B8332A", borderRight: "1px dashed #B8332A",
                        }} />
                    )}
                    {records.map((r, i) => {
                      const widthPct = Math.max(pct(r.endMs) - pct(r.startMs), 0.4);
                      const widthPx = (widthPct / 100) * Math.max(canvasWidth, 680);
                      return (
                        <button key={`${r.fileName}-${r.startMs}`} data-run
                          class="absolute text-xs font-mono"
                          aria-label={`${r.fileName} ${format24h(r.startMs)}`}
                          style={{
                            left: `${pct(r.startMs)}%`, width: `${widthPct}%`,
                            top: `${lanes[i] * 40 + 4}px`, height: "34px",
                            background: isOutsideShift(r, shift) ? "#D97706" : "#B8332A",
                            color: "#FAF7F2",
                            outline: selected === r ? "2px solid currentColor" : "none",
                          }}
                          onClick={() => setSelected(r)}
                          onMouseEnter={() => setSelected(r)}>
                          {widthPx >= 44 ? `#${i + 1}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div class="border-t flex items-center font-mono text-sm overflow-hidden whitespace-nowrap"
                style={{ height: "32px" }} aria-live="polite">
                {selected
                  ? `#${String(records.indexOf(selected) + 1).padStart(2, "0")} · ${selected.fileName} · ${format24h(selected.startMs).slice(11)} → ${format24h(selected.endMs).slice(11)} (${formatDuration((selected.endMs - selected.startMs) / 1000)})${isOutsideShift(selected, shift) ? " · Outside shift window" : ""}`
                  : "Click a run to inspect or highlight in table"}
              </div>
            </section>

            <section class="hidden md:block overflow-x-auto">
              <table class="w-full">
                <thead><tr>
                  <th class="text-left w-10">#</th><th class="text-left">File</th>
                  <th class="text-left">Start</th><th class="text-left">End</th>
                  <th class="text-right">Duration</th><th class="w-10"></th>
                </tr></thead>
                <tbody>
                  {records.map((r, i) => (
                    <tr key={`${r.fileName}-${r.startMs}`} onClick={() => setSelected(r)}
                      class="cursor-pointer" style={selected === r ? { background: "rgba(184,51,42,0.12)" } : undefined}>
                      <td>{i + 1}{isOutsideShift(r, shift) ? " ●" : ""}</td>
                      <td title={r.fileName} class="max-w-0 truncate">{r.fileName}</td>
                      <td class="font-mono">{format24h(r.startMs)}</td>
                      <td class="font-mono">{format24h(r.endMs)}</td>
                      <td class="text-right font-mono font-semibold">{formatDuration((r.endMs - r.startMs) / 1000)}</td>
                      <td><button class="min-h-11 px-2 border" aria-label={`Remove ${r.fileName}`}
                        onClick={(e) => { e.stopPropagation(); setRecords(records.filter((x) => x !== r)); }}>×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section class="md:hidden grid gap-2">
              {records.map((r, i) => (
                <article key={`${r.fileName}-${r.startMs}`} class="border p-3" onClick={() => setSelected(r)}
                  style={selected === r ? { background: "rgba(184,51,42,0.12)" } : undefined}>
                  <strong class="block truncate" title={r.fileName}>#{String(i + 1).padStart(2, "0")} {r.fileName}</strong>
                  <p class="font-mono">{format24h(r.startMs).slice(11)} → {format24h(r.endMs).slice(11)}
                    {" · "}<strong>{formatDuration((r.endMs - r.startMs) / 1000)}</strong></p>
                </article>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
