# Per-note time tracking — design

**Date:** 2026-06-07
**Status:** Approved (pending spec review)

## Summary

Add a stopwatch / time-tracking feature to the sticky-notes app so users can
track how long a note's task is taking. Each note gets its own timer that
accumulates active time across multiple work sessions. A slim, always-visible
footer bar on every note shows the running total with play/pause and reset
controls.

## Decisions (from brainstorming)

- **Scope:** one timer **per note** (each note represents a task/thing).
- **Behavior:** **accumulated total** — start / pause / resume across sessions;
  the note keeps a running total of all time spent, with a reset to clear.
- **On quit/close:** **auto-pause, resume on reopen.** Counts only active time
  while running. Quitting folds any in-progress run into the saved total and
  leaves every timer paused; the user resumes manually after relaunch. Time
  while the app is closed is **not** counted.
- **UI:** an **always-visible footer bar** at the bottom of every note
  (chosen over a toolbar-triggered collapsible footer). Most discoverable, and
  keeps the running total in view.

## Data model

Each note record gains one field:

```js
timer: {
  accumulatedMs: number,      // total saved (paused) time, in ms
  runningSince: number | null // epoch ms when the current run started; null when paused
}
```

Live elapsed time is always **derived**, never stored per tick:

```
elapsed = accumulatedMs + (runningSince ? Date.now() - runningSince : 0)
```

Because a running timer's `runningSince` is constant, a running timer requires
**no per-second disk writes** — only state changes (start / pause / reset)
persist the record.

- `makeNote` initializes `timer: { accumulatedMs: 0, runningSince: null }`.
- `normalizeNote` initializes the same and coerces any malformed/missing value
  back to `{ accumulatedMs: 0, runningSince: null }` (non-finite `accumulatedMs`
  → 0; non-finite `runningSince` → null).

## State transitions (pure logic)

These are pure functions on a `timer` object plus a `now` timestamp, extracted
into their own module so they can be unit-tested without Electron:

- **start(timer, now):** if not already running, set `runningSince = now`.
  No-op if already running.
- **pause(timer, now):** if running, `accumulatedMs += now - runningSince`,
  `runningSince = null`. No-op if already paused.
- **reset(timer):** `accumulatedMs = 0`, `runningSince = null` (stops and zeroes,
  whether running or paused).
- **elapsed(timer, now):** `accumulatedMs + (runningSince ? now - runningSince : 0)`.
- **format(ms):** `M:SS` under one hour; `H:MM:SS` once it crosses an hour
  (e.g. `0:09`, `4:30`, `1:02:03`, `123:04:05`). Minutes/seconds zero-padded.

## Main process (`main.js`)

- **`normalizeNote` / `makeNote`:** add the `timer` field as above.
- **`note:update` IPC (reused, not a new channel):** the handler accepts an
  optional `patch.timer`. It validates the shape (numbers / null) and assigns it
  to the note, then `persist()`. No new preload method beyond what `update`
  already exposes — the renderer sends `update({ timer })`.
- **Fold-on-quit:** in the `before-quit` handler, before `saveNow(notes)`, walk
  all notes and for any with `runningSince` set, fold it into `accumulatedMs` and
  null out `runningSince`. This guarantees every timer is **paused** on the next
  launch, so closed-app time is never counted.

## Renderer (`note.html`, `note.css`, `note.js`)

### Markup (`note.html`)
A footer element below `<main class="body">`:
- a monospaced time readout,
- a play/pause toggle button,
- a reset button.

### Styling (`note.css`)
- Slim bar (~24–28px) consistent with the existing toolbar visual language.
- **Idle = subtle:** when paused at `0:00`, low-contrast so it doesn't distract.
- **Running = emphasized:** readout brightens / play button shows pause state.

### Behavior (`note.js`)
- On load, read `note.timer`; render the formatted elapsed; if `runningSince`
  is set (shouldn't be after a normal quit, but possible) treat as running.
- **Start:** apply `start()`, send `update({ timer })`, begin a `setInterval`
  (~1s) that re-renders the elapsed readout.
- **Pause:** apply `pause()`, send `update({ timer })`, clear the interval.
- **Reset:** if the current elapsed total is **≥ 60s**, confirm first via a
  `window.confirm` (avoid losing tracked time by accident); below that, reset
  immediately. Then apply `reset()`, send `update({ timer })`, clear the
  interval, render `0:00`.
- Window hide/show or a renderer reload re-derives the display from `runningSince`,
  so the readout stays correct without special handling.
- On `beforeunload`, the existing flush path persists the latest state (no new
  work needed beyond sending `timer` on each transition).

## Edge cases

- Malformed / missing `timer` in a stored note → normalized to zero / paused.
- Reset while running → stops and zeroes.
- Long durations → `H:MM:SS` with hours allowed to exceed 99 (`123:04:05`).
- Quit while running → folded to a paused total; relaunch shows it paused.
- Same system clock in main and renderer, so `Date.now()` is consistent across
  the IPC boundary; no clock-skew handling needed.

## Testing

The project has no test runner today.

- **Unit (new):** extract the pure timer logic (`start`, `pause`, `reset`,
  `elapsed`, `format`) into its own module and add a `node --test` unit test
  covering: accumulate across pause/resume cycles, reset from both running and
  paused states, fold-on-quit equivalence, and format boundaries
  (`0:00`, `0:09`, `59:59`, `1:00:00`, `123:04:05`).
- **Manual (run the app):**
  1. Start a timer, watch it tick; pause and confirm it holds.
  2. Resume and confirm it continues from the held total (accumulates).
  3. Reset and confirm it returns to `0:00`.
  4. Start a timer, quit the app, relaunch — confirm the timer is **paused**
     at roughly the pre-quit total (not advanced by the closed interval).

## Out of scope (YAGNI)

- A global/aggregate timer or cross-note totals.
- Counting wall-clock time while the app is closed.
- Idle detection, reminders, or time budgets/targets.
- Exporting or reporting tracked time.
