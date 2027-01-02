import { test } from 'node:test';
test('selftest intentional hang', async () => { await new Promise(() => {}); });
