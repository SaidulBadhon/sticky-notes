'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const timer = require('../lib/timer');

test('makeTimer / normalizeTimer produce a zeroed, paused timer', () => {
  assert.deepEqual(timer.makeTimer(), { accumulatedMs: 0, runningSince: null });
  assert.deepEqual(timer.normalizeTimer(undefined), { accumulatedMs: 0, runningSince: null });
  assert.deepEqual(timer.normalizeTimer({}), { accumulatedMs: 0, runningSince: null });
  assert.deepEqual(
    timer.normalizeTimer({ accumulatedMs: -5, runningSince: 'x' }),
    { accumulatedMs: 0, runningSince: null }
  );
  assert.deepEqual(
    timer.normalizeTimer({ accumulatedMs: 1500, runningSince: 1000 }),
    { accumulatedMs: 1500, runningSince: 1000 }
  );
});

test('start sets runningSince and is a no-op while already running', () => {
  const t0 = timer.makeTimer();
  const t1 = timer.start(t0, 1000);
  assert.equal(t1.runningSince, 1000);
  assert.equal(t1.accumulatedMs, 0);
  const t2 = timer.start(t1, 5000); // already running
  assert.equal(t2.runningSince, 1000); // unchanged
  assert.equal(t2.accumulatedMs, 0); // no-op must not touch the total
});

test('pause folds the current run into the total and is a no-op while paused', () => {
  const running = { accumulatedMs: 2000, runningSince: 1000 };
  const paused = timer.pause(running, 4000); // ran 3000ms
  assert.deepEqual(paused, { accumulatedMs: 5000, runningSince: null });
  const again = timer.pause(paused, 9000); // already paused
  assert.deepEqual(again, { accumulatedMs: 5000, runningSince: null });
});

test('accumulates across multiple start/pause cycles', () => {
  let t = timer.makeTimer();
  t = timer.start(t, 0);
  t = timer.pause(t, 1000); // +1000
  t = timer.start(t, 5000);
  t = timer.pause(t, 5500); // +500
  assert.equal(t.accumulatedMs, 1500);
  assert.equal(t.runningSince, null);
});

test('elapsed includes the live run while running', () => {
  assert.equal(timer.elapsed(timer.makeTimer(), 12345), 0);
  const paused = { accumulatedMs: 2000, runningSince: null };
  assert.equal(timer.elapsed(paused, 9999), 2000);
  const running = { accumulatedMs: 2000, runningSince: 1000 };
  assert.equal(timer.elapsed(running, 3500), 4500); // 2000 + 2500
});

test('reset returns a zeroed, paused timer', () => {
  assert.deepEqual(timer.reset(), { accumulatedMs: 0, runningSince: null });
});

test('isRunning reflects runningSince', () => {
  assert.equal(timer.isRunning({ accumulatedMs: 0, runningSince: null }), false);
  assert.equal(timer.isRunning({ accumulatedMs: 0, runningSince: 1 }), true);
});

test('format renders M:SS under an hour and H:MM:SS at/over an hour', () => {
  assert.equal(timer.format(0), '0:00');
  assert.equal(timer.format(9000), '0:09');
  assert.equal(timer.format(90000), '1:30');
  assert.equal(timer.format(599000), '9:59');
  assert.equal(timer.format(3599000), '59:59');
  assert.equal(timer.format(3600000), '1:00:00');
  assert.equal(timer.format(3723000), '1:02:03');
  assert.equal(timer.format(443045000), '123:04:05');
  assert.equal(timer.format(-1000), '0:00'); // clamps negatives
  assert.equal(timer.format(999), '0:00'); // truncates sub-second
});
