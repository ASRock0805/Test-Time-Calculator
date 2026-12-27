/** Test-Time Calculator: RF/OTA test log duration and timeline analyzer. */
import { render } from "preact";
import { useState } from "preact/hooks";
import {
  batchStats, dedupeRecords, formatDuration, parseMeasurementFile,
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
  const stats = batchStats(records);
  const minStart = records.length ? Math.min(...records.map((r) => r.startMs)) : 0;
  const spanMs = Math.max(stats.spanSeconds * 1000, 1);

  /** Import files, appending or replacing, with dedupe and error reporting. */
  async function importFiles(files: { name: string; text: string }[], append: boolean) {
    const parsed: MeasurementRecord[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const result = parseMeasurementFile(file.name, file.text);
      if (typeof result === "string") errors.push(`${file.name}: ${result}`);
      else parsed.push(result);
    }
    const combined = append ? [...records, ...parsed] : parsed;
    const { records: unique, duplicates } = dedupeRecords(combined);
    setRecords(unique);
    const messages = [...errors];
    if (duplicates > 0) messages.push(`${duplicates} duplicate record(s) skipped.`);
    if (batchStats(unique).hasOverlap) messages.push("Warning: overlapping measurement intervals detected.");
    setNotices(messages);
  }

  /** Read browser File objects and import them. */
  async function importBrowserFiles(list: FileList | File[], append: boolean) {
    const files = await Promise.all(
      [...list].map(async (f) => ({ name: f.name, text: await f.text() })),
    );
    await importFiles(files, append);
  }

  /** Export the summary report as CSV. */
  function exportReport() {
    const rows = [
      ["Total Test Time (s)", String(stats.totalSeconds)],
      ["Overall Span (s)", String(stats.spanSeconds)],
      ["Float Time (s)", String(stats.floatSeconds)],
      [],
      ["File", "Start Time", "End Time", "Test Time (s)", "Test Method"],
      ...records.map((r) => [
        r.fileName,
        new Date(r.startMs).toISOString(),
        new Date(r.endMs).toISOString(),
        String((r.endMs - r.startMs) / 1000),
        `"${r.method.replaceAll('"', '""')}"`,
      ]),
    ];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "test_times.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div class={dark ? "dark" : ""}>
      <main class="mx-auto max-w-5xl px-4 py-6">
        <header class="flex flex-wrap items-center gap-3">
          <div>
            <h1 class="text-xl font-semibold">Test-Time Calculator</h1>
            <p>RF/OTA Test Log Duration &amp; Timeline Analyzer</p>
          </div>
          <button class="min-h-11 px-3 border" onClick={() => setDark(!dark)}>{dark ? "Light" : "Dark"}</button>
        </header>
        <section
          class="border border-dashed p-4 my-4"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void importBrowserFiles(e.dataTransfer?.files ?? [], true); }}
        >
          <p>Drop measurement .csv files here (append), or choose files:</p>
          <div class="flex flex-wrap gap-2 mt-2">
            <label class="min-h-11 px-4 border inline-flex items-center cursor-pointer">
              Import CSV (Replace)
              <input type="file" accept=".csv" multiple class="hidden"
                onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) void importBrowserFiles(f, false); }} />
            </label>
            <label class="min-h-11 px-4 border inline-flex items-center cursor-pointer">
              Append Import
              <input type="file" accept=".csv" multiple class="hidden"
                onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) void importBrowserFiles(f, true); }} />
            </label>
            <button class="min-h-11 px-4 border" onClick={() => void importFiles(sampleFiles(), false)}>
              Load Sample Dataset
            </button>
            <button class="min-h-11 px-4 border" disabled={records.length === 0} onClick={exportReport}>
              Export Summary CSV
            </button>
          </div>
        </section>
        {notices.map((n) => <p key={n} role="alert">{n}</p>)}
        <section class="grid grid-cols-3 gap-3 my-4 text-center">
          <div class="border p-3"><div>Total Test Duration</div><strong>{formatDuration(stats.totalSeconds)}</strong></div>
          <div class="border p-3"><div>Overall Span</div><strong>{formatDuration(stats.spanSeconds)}</strong></div>
          <div class="border p-3"><div>Float / Gap Time</div><strong>{formatDuration(stats.floatSeconds)}</strong></div>
        </section>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead><tr><th class="text-left">File</th><th class="text-left">Start</th><th class="text-left">End</th><th class="text-left">Duration</th><th class="text-left">Method</th></tr></thead>
            <tbody>
              {records.map((r) => (
                <tr key={`${r.fileName}-${r.startMs}`} onClick={() => setSelected(r)} class="cursor-pointer">
                  <td>{r.fileName}</td>
                  <td>{new Date(r.startMs).toLocaleString()}</td>
                  <td>{new Date(r.endMs).toLocaleString()}</td>
                  <td>{formatDuration((r.endMs - r.startMs) / 1000)}</td>
                  <td>{r.method}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section class="my-6 overflow-x-auto" aria-label="Timeline">
          <svg viewBox={`0 0 720 ${records.length * 36 + 30}`} class="min-w-[560px] w-full" role="img">
            {records.map((r, i) => {
              const x = 180 + ((r.startMs - minStart) / spanMs) * 520;
              const width = Math.max(((r.endMs - r.startMs) / spanMs) * 520, 2);
              return (
                <g key={`${r.fileName}-${r.startMs}`} onClick={() => setSelected(r)} class="cursor-pointer">
                  <text x="0" y={i * 36 + 22} fill="currentColor" fontSize="11">{r.fileName}</text>
                  <rect x={x} y={i * 36 + 8} width={width} height="20" rx="3" fill="#B8332A" />
                </g>
              );
            })}
          </svg>
        </section>
        {selected && (
          <section class="border p-4" aria-live="polite">
            <strong>{selected.fileName}</strong>
            <p>{new Date(selected.startMs).toLocaleString()} → {new Date(selected.endMs).toLocaleString()}</p>
            <p>Duration: {formatDuration((selected.endMs - selected.startMs) / 1000)} · {selected.method}</p>
            {selected.comments && <p>{selected.comments}</p>}
          </section>
        )}
      </main>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
