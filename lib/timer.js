'use strict';

// A timer is { accumulatedMs, runningSince }.
//   accumulatedMs — total saved (paused) time in ms.
//   runningSince  — epoch ms when the current run started, or null when paused.
// All functions are pure: they return a new timer and never mutate the input.

function makeTimer() {
  return { accumulatedMs: 0, runningSince: null };
}

// Coerce any value (e.g. a field loaded from disk) into a valid timer.
function normalizeTimer(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const accumulatedMs =
    Number.isFinite(t.accumulatedMs) && t.accumulatedMs >= 0 ? t.accumulatedMs : 0;
  const runningSince = Number.isFinite(t.runningSince) ? t.runningSince : null;
  return { accumulatedMs, runningSince };
}

function isRunning(timer) {
  return timer.runningSince !== null;
}

// Total elapsed ms at time `now`.
function elapsed(timer, now) {
  return timer.accumulatedMs + (timer.runningSince !== null ? now - timer.runningSince : 0);
}

// Begin a run at `now`. No-op if already running.
function start(timer, now) {
  if (timer.runningSince !== null) return { ...timer };
  return { ...timer, runningSince: now };
}

// Fold the current run into the total and pause at `now`. No-op if paused.
function pause(timer, now) {
  if (timer.runningSince === null) return { ...timer };
  return { ...timer, accumulatedMs: timer.accumulatedMs + (now - timer.runningSince), runningSince: null };
}

// Zeroed, paused timer.
function reset() {
  return { accumulatedMs: 0, runningSince: null };
}

// Format ms as M:SS, or H:MM:SS once it reaches an hour. Clamps negatives to 0.
function format(ms) {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

module.exports = { makeTimer, normalizeTimer, isRunning, elapsed, start, pause, reset, format };
