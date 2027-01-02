import { test } from 'node:test';
import assert from 'node:assert/strict';
test('selftest pass A1', () => assert.equal(1 + 1, 2));
test('selftest pass A2', () => assert.deepEqual([1, 2], [1, 2]));
