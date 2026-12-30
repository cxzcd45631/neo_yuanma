import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
const { runCombatTransaction } = await import('../test-fast/unit/.build/combat-transaction.mjs');

function makeRng(values = [0.1, 0.2, 0.3]) {
    let cursor = 0;
    const rng = () => values[cursor++];
    rng.snapshot = () => cursor;
    rng.restore = (index) => { cursor = index; };
    rng.cursor = () => cursor;
    return rng;
}

test('refusal without draws is refused, restores RNG and keeps state unchanged', () => {
    const rng = makeRng();
    let state = 'base';
    let restores = 0;
    const result = runCombatTransaction({
        kind: 'battle-check',
        action: 'refuse-before-draw',
        rng,
        capture: () => state,
        preflight: () => ({ ok: false, reason: 'blocked', detail: { why: 'test' } }),
        restore: () => { restores++; },
    });
    assert.equal(result.record.status, 'refused');
    assert.equal(result.record.applied, false);
    assert.equal(result.record.reason, 'blocked');
    assert.equal(result.record.rngDraws, 0);
    assert.equal(result.record.rngCommitted, 0);
    assert.equal(result.record.rngCursor, 0);
    assert.equal(result.record.stateUnchanged, true);
    assert.deepEqual(result.record.detail, { why: 'test' });
    assert.equal(result.value, null);
    assert.equal(result.rngCursor, 0);
    assert.equal(rng.cursor(), 0);
    assert.equal(restores, 1);
});

test('preflight refusal after draws/mutation rolls back RNG cursor and state', () => {
    const rng = makeRng();
    let state = 'base';
    const result = runCombatTransaction({
        kind: 'battle-attack',
        action: 'refuse-after-draw',
        rng,
        capture: () => state,
        preflight: (draw) => {
            draw();
            state = 'mutated';
            return { ok: false, reason: 'not-allowed' };
        },
        restore: () => { state = 'base'; },
    });
    assert.equal(result.record.status, 'rolled-back');
    assert.equal(result.record.rngDraws, 1);
    assert.equal(result.record.rngCommitted, 0);
    assert.equal(result.record.rngCursor, 0);
    assert.equal(result.record.stateUnchanged, true);
    assert.equal(result.record.reason, 'not-allowed');
    assert.equal(result.value, null);
    assert.equal(rng.cursor(), 0);
    assert.equal(state, 'base');
});

test('apply + validate error or unexpected core mutation rolls back both state and RNG', () => {
    const rng = makeRng();
    let state = 'base';
    const invalid = runCombatTransaction({
        kind: 'battle-move',
        action: 'validate-error',
        rng,
        capture: () => state,
        preflight: () => ({ ok: true, value: 42 }),
        apply: (value, draw) => { state = `applied-${value}`; draw(); },
        validate: () => 'invariant-failed',
        restore: () => { state = 'base'; },
    });
    assert.equal(invalid.record.status, 'rolled-back');
    assert.equal(invalid.record.reason, 'invariant-failed');
    assert.equal(invalid.record.applied, false);
    assert.equal(invalid.record.rngDraws, 1);
    assert.equal(invalid.record.rngCommitted, 0);
    assert.equal(invalid.record.rngCursor, 0);
    assert.equal(invalid.record.stateUnchanged, true);
    assert.equal(invalid.value, null);
    assert.equal(state, 'base');

    const mutated = runCombatTransaction({
        kind: 'battle-move',
        action: 'unexpected-core-mutation',
        rng,
        capture: () => state,
        preflight: () => ({ ok: true, value: 7 }),
        apply: (value, draw) => { state = `world-${value}`; draw(); },
        restore: () => { state = 'base'; },
    });
    assert.equal(mutated.record.status, 'rolled-back');
    assert.match(mutated.record.reason, /核心世界状态/);
    assert.equal(mutated.record.rngCursor, 0);
    assert.equal(mutated.record.stateUnchanged, true);
    assert.equal(state, 'base');
});

test('verified settlement commit can allow state change and reports committed RNG draws', () => {
    const rng = makeRng();
    let state = 'base';
    const result = runCombatTransaction({
        kind: 'battle-death-audit',
        action: 'commit',
        rng,
        capture: () => state,
        preflight: (draw) => { draw(); return { ok: true, value: 'value' }; },
        apply: (value, draw) => { state = `settled-${value}`; draw(); draw(); },
        allowStateChange: true,
        commitReason: 'verified-settlement',
    });
    assert.equal(result.record.status, 'committed');
    assert.equal(result.record.applied, true);
    assert.equal(result.record.reason, 'verified-settlement');
    assert.equal(result.record.rngDraws, 3);
    assert.equal(result.record.rngCommitted, 3);
    assert.equal(result.record.rngCursor, 3);
    assert.equal(result.record.stateUnchanged, false);
    assert.equal(result.record.invariantChecked, true);
    assert.equal(result.value, 'value');
    assert.equal(state, 'settled-value');
    assert.equal(rng.cursor(), 3);
});

test('read-only and battle-formula transactions reject RNG draws or state changes', () => {
    const rng = makeRng();
    let state = 'base';
    const readOnly = runCombatTransaction({
        kind: 'battle-move-audit',
        action: 'inspect',
        rng,
        capture: () => state,
        preflight: () => ({ ok: true, value: { preview: true } }),
        readOnlyReason: 'preview-only',
        detail: (value) => ({ preview: Boolean(value?.preview) }),
    });
    assert.equal(readOnly.record.status, 'read-only');
    assert.equal(readOnly.record.applied, false);
    assert.equal(readOnly.record.reason, 'preview-only');
    assert.equal(readOnly.record.rngDraws, 0);
    assert.equal(readOnly.record.rngCursor, 0);
    assert.equal(readOnly.record.stateUnchanged, true);
    assert.deepEqual(readOnly.record.detail, { preview: true });
    assert.deepEqual(readOnly.value, { preview: true });

    const drew = runCombatTransaction({
        kind: 'battle-formula',
        action: 'formula-must-not-draw',
        rng,
        capture: () => state,
        preflight: (draw) => { draw(); return { ok: true, value: 1 }; },
        apply: () => { state = 'should-not-apply'; },
    });
    assert.equal(drew.record.status, 'rolled-back');
    assert.match(drew.record.reason, /只读事务不应消耗随机数/);
    assert.equal(drew.record.rngCursor, 0);
    assert.equal(state, 'base');

    const changed = runCombatTransaction({
        kind: 'battle-formula',
        action: 'formula-must-not-mutate',
        rng,
        capture: () => state,
        preflight: () => { state = 'changed'; return { ok: true, value: 1 }; },
        restore: () => { state = 'base'; },
    });
    assert.equal(changed.record.status, 'rolled-back');
    assert.match(changed.record.reason, /只读事务改变了核心状态/);
    assert.equal(state, 'base');
});

test('exceptions roll back state/RNG and increment unique transaction sequences', () => {
    const rng = makeRng();
    let state = 'base';
    const first = runCombatTransaction({
        kind: 'battle-turn',
        action: 'throws',
        rng,
        capture: () => state,
        preflight: () => ({ ok: true, value: 1 }),
        apply: () => { state = 'dirty'; rng(); throw Error('boom'); },
        restore: () => { state = 'base'; },
    });
    assert.equal(first.record.status, 'rolled-back');
    assert.match(first.record.reason, /事务异常并回滚: boom/);
    assert.equal(first.record.rngCursor, 0);
    assert.equal(first.record.stateUnchanged, true);
    assert.equal(state, 'base');
    const second = runCombatTransaction({
        kind: 'battle-turn',
        action: 'second',
        rng,
        capture: () => state,
        preflight: () => ({ ok: false, reason: 'stop' }),
    });
    assert.ok(second.record.sequence > first.record.sequence);
    assert.equal(second.record.status, 'refused');
});
