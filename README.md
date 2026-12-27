# Test-Time-Calculator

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
