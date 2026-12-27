/** Test-Time Calculator v2 interactive schedule application. */
import { render } from "preact";
import { useState } from "preact/hooks";
import { exportCsv, formatDuration, parseCsv, parseClock, scheduleStats, taskDuration } from "./core/schedule";
import type { Task } from "./core/schedule";
import "./styles.css";

const SAMPLE: Task[] = [
  { name: "OTA TRP Band 78", start: "09:00:00", end: "10:30:00" },
  { name: "OTA TIS Band 78", start: "10:45:00", end: "12:00:00" },
  { name: "Wi-Fi 6E Throughput", start: "13:00:00", end: "14:15:00" },
  { name: "A-GNSS Sensitivity", start: "14:30:00", end: "15:30:00" },
];

/** Root schedule component with table editor and SVG Gantt chart. */
function App() {
  const [tasks, setTasks] = useState<Task[]>(SAMPLE);
  const [dark, setDark] = useState(false);
  const stats = scheduleStats(tasks);
  const starts = tasks.map((t) => parseClock(t.start) ?? 0);
  const minStart = Math.min(...starts, 0);
  const span = Math.max(stats.spanSeconds, 1);

  /** Update one task field. */
  function update(index: number, field: keyof Task, value: string) {
    setTasks(tasks.map((t, i) => (i === index ? { ...t, [field]: value } : t)));
  }

  /** Import tasks from a CSV file. */
  async function importFile(file: File) {
    setTasks(parseCsv(await file.text()));
  }

  /** Download tasks as CSV. */
  function download() {
    const url = URL.createObjectURL(new Blob([exportCsv(tasks)], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "schedule.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div class={dark ? "dark" : ""}>
      <main class="mx-auto max-w-5xl px-4 py-6">
        <header class="flex flex-wrap items-center gap-3">
          <h1 class="text-xl font-semibold">Test-Time Calculator v2</h1>
          <button class="min-h-11 px-3 border" onClick={() => setDark(!dark)}>{dark ? "Light" : "Dark"}</button>
        </header>
        <section class="flex flex-wrap gap-2 my-4">
          <button class="min-h-11 px-4 border" onClick={() => setTasks(SAMPLE)}>Load Sample RF/OTA Schedule</button>
          <label class="min-h-11 px-4 border inline-flex items-center cursor-pointer">
            Import CSV
            <input type="file" accept=".csv" class="hidden"
              onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void importFile(f); }} />
          </label>
          <button class="min-h-11 px-4 border" onClick={download}>Export CSV</button>
          <button class="min-h-11 px-4 border"
            onClick={() => setTasks([...tasks, { name: "New Task", start: "16:00:00", end: "17:00:00" }])}>Add Task</button>
        </section>
        <section class="grid grid-cols-3 gap-3 my-4 text-center">
          <div class="border p-3"><div>Total Test Duration</div><strong>{formatDuration(stats.totalSeconds)}</strong></div>
          <div class="border p-3"><div>Elapsed Span</div><strong>{formatDuration(stats.spanSeconds)}</strong></div>
          <div class="border p-3"><div>Float Time</div><strong>{formatDuration(stats.floatSeconds)}</strong></div>
        </section>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead><tr><th class="text-left">Task</th><th class="text-left">Start</th><th class="text-left">End</th><th class="text-left">Duration</th><th></th></tr></thead>
            <tbody>
              {tasks.map((task, i) => (
                <tr key={i}>
                  <td><input class="min-h-11 border px-2 w-full min-w-36" value={task.name}
                    onInput={(e) => update(i, "name", (e.target as HTMLInputElement).value)} /></td>
                  <td><input class="min-h-11 border px-2 w-28" value={task.start}
                    onInput={(e) => update(i, "start", (e.target as HTMLInputElement).value)} /></td>
                  <td><input class="min-h-11 border px-2 w-28" value={task.end}
                    onInput={(e) => update(i, "end", (e.target as HTMLInputElement).value)} /></td>
                  <td>{formatDuration(taskDuration(task) ?? 0)}</td>
                  <td><button class="min-h-11 px-3 border" onClick={() => setTasks(tasks.filter((_, j) => j !== i))}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section class="my-6 overflow-x-auto" aria-label="Gantt chart">
          <svg viewBox={`0 0 720 ${tasks.length * 36 + 30}`} class="min-w-[560px] w-full" role="img">
            {tasks.map((task, i) => {
              const start = parseClock(task.start) ?? minStart;
              const duration = taskDuration(task) ?? 0;
              const x = 160 + ((start - minStart) / span) * 540;
              const width = Math.max((duration / span) * 540, 2);
              return (
                <g key={i}>
                  <text x="0" y={i * 36 + 22} fill="currentColor" fontSize="12">{task.name}</text>
                  <rect x={x} y={i * 36 + 8} width={width} height="20" rx="3" fill="#B8332A" />
                </g>
              );
            })}
          </svg>
        </section>
      </main>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
