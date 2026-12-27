# Design Document — Test-Time-Calculator

## 1. Purpose and Scope

The tool reduces manual bookkeeping of laboratory test duration by
extracting labeled timestamps from log files and aggregating them into
a reproducible CSV summary.

## 2. Processing Pipeline

```mermaid
flowchart LR
  Logs[Test log files] --> Read[read_file]
  Read --> Extract[extract_time<br/>regex label match]
  Extract --> Aggregate[calculate_total_test_time]
  Aggregate --> Float[calculate_float_time]
  Float --> Export[export_to_spreadsheet<br/>CSV]
```

## 3. Sequence

```mermaid
sequenceDiagram
  participant U as Operator
  participant C as Calculator
  participant F as Log files
  U->>C: Provide folder path
  loop Each log file
    C->>F: read_file (utf-8, errors=replace)
    C->>C: extract_test_times (regex)
  end
  C->>C: total = sum of durations
  C->>C: float = completion - start - total
  C-->>U: CSV summary
```

## 4. Formulas

Total test time is the sum of per-file durations:

$$T_{total} = \sum_i (t_{end,i} - t_{start,i})$$

Float (idle) time is the wall-clock span not occupied by testing:

$$T_{float} = (t_{completion} - t_{start}) - T_{total}$$

## 5. Boundary Conditions and Known Limitations

- Files are decoded as UTF-8 with replacement on error; malformed
  timestamps yield `None` and are excluded from aggregation.
- Timestamp recognition depends on the label patterns defined in
  `extract_time`; logs with different labels require pattern updates.
- Cross-midnight sessions are handled by full `datetime` arithmetic,
  not time-of-day subtraction.

## Web Interface Architecture and Dual-Engine Equivalence

```mermaid
flowchart LR
  CSV["CSV Import"] --> Core["TypeScript Core (web/src/core)"]
  Table["Editable Task Table"] --> Core
  Core --> Stats["Total / Span / Float Statistics"]
  Core --> Gantt["SVG Gantt Chart"]
  Core --> Export["CSV Export"]
```

The TypeScript core reproduces the Python formulas exactly: total time
is the sum of task intervals and float time is the work window minus
total, including HHMM parsing and next-day rollover. Vitest cases assert
identical numeric results for regular, back-to-back, and boundary
schedules.
