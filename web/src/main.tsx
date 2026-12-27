/** Test-Time Calculator: RF/OTA test log duration and timeline analyzer. */
import { render } from "preact";
import { useState } from "preact/hooks";
import {
  batchStats, dedupeRecords, floatTime, format24h, formatClock24h,
  anchorShiftToLogs, formatDuration, isOutsideShift, matchShift, parse24h, parseMeasurementFile, SHIFT_PRESETS, timelineRange,
} from "./core/schedule";
import type { MeasurementRecord } from "./core/schedule";
import "./styles.css";

/** Generate anonymized sample files in the exact A1 metadata format. */
function sampleFiles(): { name: string; text: string }[] {
  const specs: [string, string, string][] = [
    ["2026/06/26 01:50:15", "2026/06/26 02:36:17", "Two-Axis Dual-Polarization Sensitivity Pattern Measurement"],
    ["2026/06/26 03:00:00", "2026/06/26 03:52:40", "Two-Axis Dual-Polarization TRP Pattern Measurement"],
    ["2026/06/26 04:10:00", "2026/06/26 04:58:05", "Spherical Coverage Pattern Measurement"],
    ["2026/06/26 05:20:00", "2026/06/26 06:05:30", "Two-Axis Dual-Polarization Sensitivity Pattern Measurement"],
    ["2026/06/26 23:30:00", "2026/06/27 00:30:00", "Overnight Stability Pattern Measurement"],
  ];
  return specs.map(([start, end, method], i) => ({
    name: `sample_${i + 1}.csv`,
    text: `"File Name:        synthetic_sample_${i + 1}.raw\r\r\nTest Method:      ${method}\r\nTest Start Time:  ${start}\r\r\nTest End Time:    ${end}\r\nComments:\r\n_Synthetic_Sample_R${i + 1}\r\n"\r\nPolarization,,,,,,,,,\r\nTheta,Theta Angle,0,30,60,90,120,150,180,\r\n`,
  }));
}



/** Root analyzer component. */
function App() {
  const [records, setRecords] = useState<MeasurementRecord[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [selected, setSelected] = useState<MeasurementRecord | null>(null);
  const [dark, setDark] = useState(false);
  const [windowStart, setWindowStart] = useState("08:30");
  const [windowEnd, setWindowEnd] = useState("17:30");
  const [viewMode, setViewMode] = useState<"shift" | "logs">("shift");
  const stats = batchStats(records);
  const startSec = parse24h(windowStart);
  const endSec = parse24h(windowEnd);
  const overnight = startSec !== null && endSec !== null && endSec < startSec;
  const windowFloat = floatTime(stats.totalSeconds, windowEnd, windowStart);
  const windowSeconds = startSec !== null && endSec !== null
    ? (overnight ? endSec + 86400 - startSec : endSec - startSec) : null;
  const minStart = records.length ? Math.min(...records.map((r) => r.startMs)) : 0;
  const shift = anchorShiftToLogs(windowStart, windowEnd, records);
  const [viewStart, viewEnd] = timelineRange(viewMode, shift, records);
  const spanMs = Math.max(viewEnd - viewStart, 1);
  const tickStep = spanMs / 1000 <= 7200 ? 900 : spanMs / 1000 <= 14400 ? 1800
    : spanMs / 1000 <= 43200 ? 3600 : 7200;
  const ticks: number[] = [];
  for (let t = Math.ceil(viewStart / (tickStep * 1000)) * tickStep * 1000;
       t <= viewEnd; t += tickStep * 1000) ticks.push(t);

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

  /** Align the work window to loaded logs. */
  function fitLogs() {
    if (!records.length) return;
    setWindowStart(formatClock24h(minStart));
    setWindowEnd(formatClock24h(Math.max(...records.map((r) => r.endMs))));
  }

  const clockInput = (
    label: string, value: string, set: (v: string) => void,
  ) => (
    <label class="inline-flex items-center gap-2">{label}
      <input type="text" inputMode="numeric" value={value} placeholder="HH:MM"
        class="min-h-11 border px-2 w-24 font-mono tabular-nums"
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

  return (
    <div class={dark ? "dark" : ""}>
      <main class="mx-auto max-w-5xl px-4 py-4 tabular-nums">
        <header class="flex flex-wrap items-center gap-3 border-b pb-3">
          <h1 class="text-lg font-semibold">Test-Time Calculator</h1>
          <span class="text-sm">RF/OTA Test Log Duration &amp; Timeline Analyzer</span>
          <span class="flex-1" />
          <a class="min-h-11 inline-flex items-center" href="https://github.com/ASRock0805/Test-Time-Calculator">GitHub</a>
          <button class="min-h-11 px-3 border" onClick={() => setDark(!dark)}>{dark ? "Light" : "Dark"}</button>
        </header>
        <section class="grid md:grid-cols-2 gap-3 my-3">
          <div
            class="border border-dashed p-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); void importBrowserFiles(e.dataTransfer?.files ?? [], true); }}
          >
            {records.length === 0
              ? <p>Drop measurement .csv files here, or choose files below.</p>
              : <p>{records.length} file(s) loaded. Drop more to append.</p>}
            <div class="flex flex-wrap gap-2 mt-2">
              <label class="min-h-11 px-3 border inline-flex items-center cursor-pointer">
                {records.length === 0 ? "Import CSV" : "+ Append CSV"}
                <input type="file" accept=".csv" multiple class="hidden"
                  onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) void importBrowserFiles(f, records.length > 0); }} />
              </label>
              {records.length > 0 && (
                <label class="min-h-11 px-3 border inline-flex items-center cursor-pointer">
                  Replace
                  <input type="file" accept=".csv" multiple class="hidden"
                    onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) void importBrowserFiles(f, false); }} />
                </label>
              )}
              <button class="min-h-11 px-3 border" onClick={() => void importFiles(sampleFiles(), false)}>
                Load Sample Dataset
              </button>
              <button class="min-h-11 px-3 border" disabled={records.length === 0} onClick={exportReport}>
                Export Summary CSV
              </button>
              {records.length > 0 && (
                <button class="min-h-11 px-3 border" onClick={() => { setRecords([]); setNotices([]); setSelected(null); }}>
                  Clear
                </button>
              )}
            </div>
          </div>
          <div class="border p-3">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-sm font-semibold">Shift Window</h2>
              <span class="text-sm">Baseline for Float Time &amp; timeline bounds</span>
              <span class="flex-1" />
              <span class="border px-2 py-1 text-sm">
                {matchShift(windowStart, windowEnd)?.name ?? "Custom / Overtime"}
                {overnight ? " +1d" : ""}
                {windowSeconds !== null ? ` · ${Math.floor(windowSeconds / 3600)}h ${String(Math.floor((windowSeconds % 3600) / 60)).padStart(2, "0")}m` : ""}
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-2 mt-2">
              {clockInput("Start", windowStart, setWindowStart)}
              <span>→</span>
              {clockInput("End", windowEnd, setWindowEnd)}
              {overnight && <span class="border px-2 py-1 text-sm">+1d (Overnight)</span>}
              {windowSeconds !== null && (
                <span>{Math.floor(windowSeconds / 3600)}h {String(Math.floor((windowSeconds % 3600) / 60)).padStart(2, "0")}m</span>
              )}
            </div>
            {(startSec === null || endSec === null) && <p role="alert">Use HH:MM, HH:MM:SS, or HHMM (00–23).</p>}
            {windowSeconds !== null && (
              <p class="font-mono text-sm mt-1">
                {(windowFloat ?? 0) < 0 ? "Overrun " : "Float = Shift "}
                ({formatDuration(windowSeconds)}) − Total ({formatDuration(stats.totalSeconds)}) = {formatDuration(windowFloat ?? 0)}
                {" · "}Utilization {windowSeconds ? ((stats.totalSeconds / windowSeconds) * 100).toFixed(1) : "0.0"}%
              </p>
            )}
            <div class="flex flex-wrap gap-2 mt-2">
              {["Weekday", "Holiday"].map((group) => (
                <span key={group} class="block w-full"><span class="text-sm">{group}</span><span class={`grid gap-2 ${group === "Weekday" ? "grid-cols-3" : "grid-cols-2"}`}>
                  <span class="text-sm">{group}</span>
                  {SHIFT_PRESETS.filter((preset) => preset.group === group).map((preset) => (
                    <button key={preset.name} class="min-h-11 px-3 border rounded-full"
                      aria-pressed={matchShift(windowStart, windowEnd)?.name === preset.name}
                      style={matchShift(windowStart, windowEnd)?.name === preset.name
                        ? { background: "#B8332A", color: "#FAF7F2" } : undefined}
                      onClick={() => { setWindowStart(preset.start); setWindowEnd(preset.end); }}>
                      <span class="block font-semibold">{preset.name.replace(" Shift", "").replace("Morning Holiday", "Holiday Day").replace("Night Holiday", "Holiday Night")}</span>
                      <span class="block font-mono text-sm">{preset.start}–{preset.end}</span>
                    </button>
                  ))}
                </span></span>
              ))}
              {matchShift(windowStart, windowEnd) === null && (
                <span class="border px-2 py-1 text-sm">Custom / Overtime</span>
              )}
              <button class="min-h-11 px-3 border rounded-full" disabled={records.length === 0} onClick={fitLogs}>
                Fit Logs
              </button>
            </div>
          </div>
        </section>
        {notices.map((n) => <p key={n} role="alert">{n}</p>)}
        <section class="grid grid-cols-2 md:grid-cols-4 gap-3 my-3 text-center">
          <div class="border p-3"><div>Files Loaded</div><strong>{records.length}</strong>
            {notices.length > 0 && <div class="text-sm">{notices.length} notice(s)</div>}</div>
          <div class="border p-3"><div>Total Test Time</div>
            <strong class="font-mono">{formatDuration(stats.totalSeconds)}</strong>
            <div class="text-sm">{(stats.totalSeconds / 3600).toFixed(2)} h</div></div>
          <div class="border p-3"><div>Overall Span</div>
            <strong class="font-mono">{formatDuration(stats.spanSeconds)}</strong>
            {records.length > 0 && (
              <div class="text-sm font-mono">{formatClock24h(minStart)} → {formatClock24h(minStart + spanMs)}</div>
            )}</div>
          <div class="border p-3"><div>Float Time</div>
            <strong class={`font-mono ${(windowFloat ?? 0) < 0 ? "text-red-600" : ""}`}>
              {formatDuration(windowFloat ?? stats.floatSeconds)}
            </strong>
            {(windowFloat ?? 0) < 0 && <div class="text-sm text-red-600">Overrun</div>}</div>
        </section>
        <section class="border p-3 my-3 overflow-x-auto" aria-label="Timeline">
          <div class="flex flex-wrap items-center gap-2">
            <strong>Timeline</strong>
            <span class="text-sm">Shift Window · Test Run · Outside Shift / Overlap</span>
            <span class="flex-1" />
            {(["shift", "logs"] as const).map((mode) => (
              <button key={mode} class="min-h-11 px-3 border" aria-pressed={viewMode === mode}
                style={viewMode === mode ? { background: "#B8332A", color: "#FAF7F2" } : undefined}
                onClick={() => setViewMode(mode)}>
                {mode === "shift" ? "Shift View" : "Logs Only"}
              </button>
            ))}
          </div>
          <svg viewBox={`0 0 720 ${records.length * 36 + 44}`} class="min-w-[560px] w-full" role="img">
            {shift && (
              <g>
                <rect x={180 + ((shift[0] - viewStart) / spanMs) * 520} y="18"
                  width={Math.max(((shift[1] - shift[0]) / spanMs) * 520, 0)}
                  height={records.length * 36 + 6} fill="#B8332A" opacity="0.12" />
                {[shift[0], shift[1]].map((boundary) => (
                  <g key={boundary}>
                    <line x1={180 + ((boundary - viewStart) / spanMs) * 520} y1="18"
                      x2={180 + ((boundary - viewStart) / spanMs) * 520}
                      y2={records.length * 36 + 24} stroke="#B8332A" strokeDasharray="4 3" />
                    <text x={180 + ((boundary - viewStart) / spanMs) * 520} y={records.length * 36 + 40}
                      fill="currentColor" fontSize="10" textAnchor="middle">
                      Shift {formatClock24h(boundary)}
                    </text>
                  </g>
                ))}
              </g>
            )}
            {ticks.map((t) => {
              const x = 180 + ((t - viewStart) / spanMs) * 520;
              const midnight = new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0;
              return (
                <g key={t}>
                  <line x1={x} y1="18" x2={x} y2={records.length * 36 + 24}
                    stroke="currentColor" strokeOpacity={midnight ? 0.7 : 0.2} />
                  <text x={x} y="12" fill="currentColor" fontSize="10" textAnchor="middle">
                    {formatClock24h(t)}
                  </text>
                </g>
              );
            })}
            {records.map((r, i) => {
              const x = 180 + ((r.startMs - viewStart) / spanMs) * 520;
              const width = Math.max(((r.endMs - r.startMs) / spanMs) * 520, 2);
              return (
                <g key={`${r.fileName}-${r.startMs}`} onClick={() => setSelected(r)} class="cursor-pointer">
                  <text x="0" y={i * 36 + 40} fill="currentColor" fontSize="11">
                    {i + 1}. {r.fileName.slice(0, 24)}
                  </text>
                  <rect x={x} y={i * 36 + 26} width={width} height="20" rx="3" fill={isOutsideShift(r, shift) ? "#D97706" : "#B8332A"}
                    stroke={selected === r ? "currentColor" : "none"} strokeWidth="2" />
                </g>
              );
            })}
          </svg>
          {selected && (
            <div class="border-t pt-2" aria-live="polite">
              <strong>{selected.fileName}</strong>
              <p class="font-mono">{format24h(selected.startMs)} → {format24h(selected.endMs)}</p>
              <p>Duration: {formatDuration((selected.endMs - selected.startMs) / 1000)}</p>
              {isOutsideShift(selected, shift) && <p>Outside shift window</p>}
              {selected.comments && <p>{selected.comments}</p>}
            </div>
          )}
        </section>
        <section class="hidden md:block overflow-x-auto">
          <table class="w-full">
            <thead><tr>
              <th class="text-left">#</th><th class="text-left">File</th>
              <th class="text-left">Start</th><th class="text-left">End</th>
              <th class="text-right">Duration</th><th></th>
            </tr></thead>
            <tbody>
              {records.map((r, i) => (
                <tr key={`${r.fileName}-${r.startMs}`} onClick={() => setSelected(r)} class="cursor-pointer">
                  <td>{i + 1}</td>
                  <td title={r.fileName} class="max-w-0 truncate">{r.fileName}</td>
                  <td class="font-mono">{format24h(r.startMs)}</td>
                  <td class="font-mono">{format24h(r.endMs)}</td>
                  <td class="text-right font-mono">{formatDuration((r.endMs - r.startMs) / 1000)}</td>
                  
                  <td><button class="min-h-11 px-2 border" aria-label={`Remove ${r.fileName}`}
                    onClick={(e) => { e.stopPropagation(); setRecords(records.filter((x) => x !== r)); }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section class="md:hidden grid gap-2">
          {records.map((r, i) => (
            <article key={`${r.fileName}-${r.startMs}`} class="border p-3" onClick={() => setSelected(r)}>
              <strong class="block truncate" title={r.fileName}>#{String(i + 1).padStart(2, "0")} {r.fileName}</strong>
              <p class="font-mono">{format24h(r.startMs)} → {format24h(r.endMs)}</p>
              <p>Duration: {formatDuration((r.endMs - r.startMs) / 1000)}</p>
              
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
