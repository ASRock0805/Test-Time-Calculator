# Test-Time-Calculator

Live Demo (Web Interface): https://asrock0805.github.io/Test-Time-Calculator/

## Overview

A command-line utility that parses timestamped laboratory test logs,
extracts start and completion times, aggregates total test time and
float (idle) time, and exports a CSV summary for reporting.

## System Requirements

- Python 3.10 or later (standard library only: `re`, `datetime`,
  `pathlib`, `csv`)

## Installation & Usage

```bash
python test_time_calculator.py
```

Point the tool at a folder of test logs; it scans the files, extracts
labeled timestamps, and writes the aggregated summary as CSV.

## Architecture Summary

A linear pipeline: file ingestion, regex timestamp extraction,
per-file aggregation, float-time computation, and CSV export. See
[docs/DESIGN.md](docs/DESIGN.md) for the pipeline diagram, formulas,
and boundary conditions.

## License

MIT License. Copyright (c) 2026 Yi-Xuan (Starke) Wang.

## Python CLI vs. Web Interface

| Aspect | Python CLI | Web Interface |
|---|---|---|
| Runtime | Python, CSV log folders | Browser, static page |
| Input | Timestamped log CSV files | Editable table, CSV import/export |
| Output | CSV summary, float time | Live stats, SVG Gantt chart |
| Equivalence | Reference implementation | Vitest-verified identical formulas |

Build with `cd web && npm install --legacy-peer-deps && npm run build`.
