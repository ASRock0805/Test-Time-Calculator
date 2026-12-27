# Design Document: Test-Time-Calculator

## 1. Purpose

Aggregate RF/OTA measurement-log durations and quantify float time
against a shift window. The Python CLI is the reference implementation;
the Web Interface reproduces its arithmetic exactly (parity core) and
adds interactive shift/timeline analysis.

## 2. Architecture

```mermaid
flowchart LR
    A["Batch RFC-4180 A1 Parser"] --> B["Parity Core (Python-equivalent)"]
    B --> C["anchorShiftToLogs (date anchoring)"]
    C --> D["Greedy Interval Lane Packing"]
    D --> E["Anti-Squish 3-Track HTML Timeline"]
```

The earlier fixed-`viewBox` SVG Gantt was retired: scaled text collided
at narrow widths. The current timeline is HTML/CSS percentage
positioning (`left: X%; width: W%`) on a `min-width: 680px` scroll
canvas with three vertical tracks — shift boundary labels (26 px),
24-hour ticks (24 px, step chosen for at least 80 px spacing), and
lane-packed run bars over a shaded shift band.

## 3. Core Modules (`web/src/core/schedule.ts`)

- `parseMeasurementFile`: RFC-4180 quoted `A1` cell parser tolerant of
  mixed `\r\r\n` / `\r\n` / `\n`; measurement matrix rows are ignored.
- `batchStats` / `dedupeRecords`: total, span, float, overlap flag,
  duplicate suppression, start-time ordering.
- `parse24h` / `format24h`: locale-free strict 24-hour handling
  (`HH:MM`, `HH:MM:SS`, `HHMM`); no AM/PM output path exists.
- `SHIFT_PRESETS` / `matchShift`: five practical shifts; unmatched
  windows report `Custom / Overtime`.
- `anchorShiftToLogs`: scores candidate anchors D-1/D/D+1 by total
  overlap with loaded logs (ties and zero overlap fall back to D), so
  after-midnight logs align to the previous evening shift.
- `timelineRange`: `Shift View` unions shift and logs; `Logs Only`
  fits the log span.
- `packLanes`: greedy interval lane packing; only truly overlapping
  runs leave lane 0.
- `chooseTickStep`: smallest tidy step (15m–4h) keeping ticks at
  least 80 px apart.

## 4. Formulas

$$\Delta t_i = t_{\text{end},i} - t_{\text{start},i}, \qquad
T_{\text{total}} = \sum_i \Delta t_i, \qquad
T_{\text{float}} = T_{\text{shift}} - T_{\text{total}}, \qquad
U = \frac{T_{\text{total}}}{T_{\text{shift}}} \times 100\%$$

Overnight windows add one day to the end clock, matching the Python CLI.

## 5. Verification and Compatibility

- Vitest 19/19: parser edge cases, parity batch (9,962 s), 24-hour
  parsing/formatting, shift roster, anchoring, lane packing, tick
  spacing.
- Playwright geometry checks (1280×800, 390×844): zero horizontal page
  overflow, zero overlap among shift controls, boundary labels, and
  ticks; shift band width changes across presets.
- `favicon.ico` plus SVG/PNG icons with `?v=2` cache-busting for
  browsers that ignore SVG favicons; zero external CDN or trackers.
