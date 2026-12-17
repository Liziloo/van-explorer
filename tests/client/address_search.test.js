import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSuggestionController,
  MIN_QUERY_LENGTH,
  DEFAULT_DEBOUNCE_MS,
} from '../../src/parent/address_search.js';

function makeTimers() {
  const timers = [];
  let nextId = 1;
  const setTimer = (fn, ms) => {
    const entry = { id: nextId++, fn, ms, cleared: false };
    timers.push(entry);
    return entry.id;
  };
  const clearTimer = (id) => {
    const entry = timers.find((t) => t.id === id);
    if (entry) entry.cleared = true;
  };
  return { timers, setTimer, clearTimer };
}

test('constants expose expected defaults', () => {
  assert.equal(MIN_QUERY_LENGTH, 3);
  assert.equal(DEFAULT_DEBOUNCE_MS, 350);
});

test('throws TypeError when callbacks are missing', () => {
  assert.throws(() => createSuggestionController({ onResults: () => {} }), TypeError);
  assert.throws(() => createSuggestionController({ fetchSuggestions: async () => [] }), TypeError);
});

test('fewer than 3 chars clears results and schedules no timer', () => {
  const { timers, setTimer, clearTimer } = makeTimers();
  const calls = [];
  const c = createSuggestionController({
    fetchSuggestions: async () => ['x'],
    onResults: (r) => calls.push(r),
    setTimer,
    clearTimer,
  });

  c.onInput('Sp');

  assert.equal(timers.length, 0);
  assert.deepEqual(calls, [[]]);
});

test('3 chars schedules one timer with debounceMs and fetches on fire', async () => {
  const { timers, setTimer, clearTimer } = makeTimers();
  const calls = [];
  const fetchCalls = [];
  const c = createSuggestionController({
    fetchSuggestions: async (q) => {
      fetchCalls.push(q);
      return [{ display_name: 'Springfield' }];
    },
    onResults: (r) => calls.push(r),
    setTimer,
    clearTimer,
  });

  c.onInput('Spr');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, DEFAULT_DEBOUNCE_MS);
  assert.equal(calls.length, 0);

  await timers[0].fn();
  assert.deepEqual(fetchCalls, ['Spr']);
  assert.deepEqual(calls, [[{ display_name: 'Springfield' }]]);
});

test('repeat query (including mixed case/whitespace) hits cache without a timer', async () => {
  const { timers, setTimer, clearTimer } = makeTimers();
  const calls = [];
  let fetchCount = 0;
  const c = createSuggestionController({
    fetchSuggestions: async () => {
      fetchCount += 1;
      return [{ display_name: 'Springfield' }];
    },
    onResults: (r) => calls.push(r),
    setTimer,
    clearTimer,
  });

  c.onInput('Spr');
  await timers[0].fn();
  assert.equal(fetchCount, 1);
  assert.equal(calls.length, 1);

  c.onInput('Spr');
  c.onInput('  spr  ');
  assert.equal(timers.length, 1, 'no new timer scheduled');
  assert.equal(fetchCount, 1, 'no new fetch');
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1], [{ display_name: 'Springfield' }]);
  assert.deepEqual(calls[2], [{ display_name: 'Springfield' }]);
});

test('outdated request is aborted and stale results are discarded', async () => {
  const { timers, setTimer, clearTimer } = makeTimers();
  const calls = [];
  const signals = [];
  const pending = {};

  const c = createSuggestionController({
    fetchSuggestions: (q, signal) => {
      signals.push(signal);
      return new Promise((resolve, reject) => {
        pending[q] = { resolve, reject };
      });
    },
    onResults: (r) => calls.push(r),
    setTimer,
    clearTimer,
  });

  c.onInput('Spr');
  const firstTimer = timers[0];
  const firstRun = firstTimer.fn();
  // Let the fetch start so the controller is created.
  await Promise.resolve();
  const firstSignal = signals[0];
  assert.ok(firstSignal, 'first signal captured');
  assert.equal(firstSignal.aborted, false);

  c.onInput('Spri');
  assert.equal(firstSignal.aborted, true, 'first signal aborted on new input');
  const secondTimer = timers[1];
  assert.ok(secondTimer, 'second timer scheduled');

  const secondRun = secondTimer.fn();
  await Promise.resolve();
  pending['Spri'].resolve(['second']);
  await secondRun;

  pending['Spr'].resolve(['first']);
  await firstRun;

  assert.deepEqual(calls, [['second']]);
  assert.ok(!calls.some((list) => Array.isArray(list) && list.includes('first')));
});

test('non-abort fetch error calls onResults([])', async () => {
  const { timers, setTimer, clearTimer } = makeTimers();
  const calls = [];
  const c = createSuggestionController({
    fetchSuggestions: async () => {
      throw new Error('boom');
    },
    onResults: (r) => calls.push(r),
    setTimer,
    clearTimer,
  });

  c.onInput('Spr');
  await timers[0].fn();

  assert.deepEqual(calls, [[]]);
});
