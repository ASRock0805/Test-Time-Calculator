# Test-Time-Calculator

![Python TypeScript](https://img.shields.io/badge/Python-TypeScript-0F4C81?style=flat-square&labelColor=24292F) ![Log Parsing 24h Timeline](https://img.shields.io/badge/Log%20Parsing-24h%20Timeline-0F766E?style=flat-square&labelColor=24292F) [![Live Demo](https://img.shields.io/badge/Live-Demo-9A3412?style=flat-square&labelColor=24292F)](https://asrock0805.github.io/Test-Time-Calculator/) ![License MIT](https://img.shields.io/badge/License-MIT-15803D?style=flat-square&labelColor=24292F)

Live Demo (Web Interface): https://asrock0805.github.io/Test-Time-Calculator/

## Overview

Two interfaces over one numerically equivalent core for RF/OTA
measurement logs. The **Python CLI** scans a folder of exported `.csv`
logs, extracts labeled start/end timestamps, aggregates total test time
and float (idle) time, and exports a CSV summary. The **Web Interface**
is a single-column precision workbench that imports the same logs in the
browser; no data leaves the device.

## Web Interface

- **Batch import**: RFC-4180 `A1` multi-line cell parser (mixed
  `\r\r\n` / `\r\n` / `\n`) extracting File Name, Test Method, Test
  Start/End Time (`YYYY/MM/DD HH:MM:SS`), and Comments; multi-file
  picker, window-level drag and drop, append/replace, duplicate and
  malformed-file reporting without aborting valid files.
- **Strict 24-hour clock**: zero AM/PM anywhere; work-window inputs
  accept `HH:MM`, `HH:MM:SS`, and `HHMM`.
- **Shift presets**: Morning `09:00–18:00`, Evening `17:30–02:00`,
  Night `01:30–09:00`, Holiday Day `09:00–21:00`, Holiday Night
  `21:00–09:00`, plus `Custom / Overtime` and `Fit Logs`. Presets only
  set the window; loaded files are never filtered.
- **Analysis**: Total Test Time, Float Time
  ($T_{\text{float}} = T_{\text{shift}} - T_{\text{total}}$), and
  Utilization with a progress bar; overrun is flagged in red.
- **Timeline**: anti-squish three-track HTML/CSS Gantt (shift labels,
  24h ticks, lane-packed run bars) with `Shift View` / `Logs Only`,
  automatic shift-date anchoring (`anchorShiftToLogs`), greedy interval
  lane packing for overlaps, and two-way highlight with the log list.
- Anonymized sample dataset in the exact `A1` format; summary CSV export.

## Python CLI

Requires Python 3.10 or later (standard library only).

```bash
python test_time_calculator.py
```

Point the tool at a folder of test logs; it extracts timestamps,
aggregates per-file durations, computes float time against the entered
work window (overnight windows supported), and writes the summary CSV.

## Verification

- Web core parity: Vitest **19/19**, including a three-file anonymized
  batch asserted equal to the Python CLI (Total 9,962 s) and the
  single-file case `01:50:15 → 02:36:17 = 2,762 s`.
- Playwright geometry assertions at 1280×800 and 390×844: zero page
  overflow, zero control/label/tick overlap, shift band resizes across
  presets.
- Production build: **64 KB** total, zero external CDN; `favicon.ico`
  with cache-busting query for browser compatibility.

See [docs/DESIGN.md](docs/DESIGN.md) for architecture and formulas.

## License

MIT License. Copyright (c) 2026 Yi-Xuan (Starke) Wang.
