import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withRetry } from '../src/kafka.ts';

const run = async (failures: number) => {
  let attempts = 0;
  const dead: string[] = [];
  const result = await withRetry(
    async () => {
      if (++attempts <= failures) throw new Error('boom');
    },
    async (err) => void dead.push(err.message),
    [0, 0],
  );
  return { result, attempts, dead };
};

test('a success is handled once', async () => {
  assert.deepEqual(await run(0), { result: 'ok', attempts: 1, dead: [] });
});

test('a passing failure is retried, not dead-lettered', async () => {
  assert.deepEqual(await run(2), { result: 'retried', attempts: 3, dead: [] });
});

test('three failures send the message to the dead-letter topic once', async () => {
  assert.deepEqual(await run(99), { result: 'dead_letter', attempts: 3, dead: ['boom'] });
});
