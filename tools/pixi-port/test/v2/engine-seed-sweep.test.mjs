import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { runSeedNode, SWEEP_SEEDS } from '../../test-infra/v2/seed-sweep-engine.mjs';

const oracle = JSON.parse(readFileSync(new URL('../../test-infra/v2/seed-sweep-baseline.json', import.meta.url), 'utf8'));

const pickDeath = (d) => d ? ({
    alive: d.alive, deathReason: d.deathReason, gameOverActive: d.gameOverActive,
    gameOverKeys: d.gameOverKeys, turns: d.turns, movesLeft: d.movesLeft,
    battlePresent: d.battlePresent, battleEntry: d.battleEntry, blocked: d.blocked,
    conditions: d.conditions, battleLastPlayerDeath: d.battleLastPlayerDeath,
    battleLastQueue: d.battleLastQueue, hostileBattleQueueAudit: d.hostileBattleQueueAudit,
    pendingWorldEncounter: d.pendingWorldEncounter, pendingEncounters: d.pendingEncounters,
    combatEncounterQueue: d.combatEncounterQueue, remainingTriggerCount: d.remainingTriggerCount,
    date: d.date, messagesTail: null,
}) : null;

const normalize = (r) => ({
    seed: r.seed, end: r.end, completed: r.completed, failure: r.failure,
    rounds: r.rounds, death: pickDeath(r.death),
    final: r.final?.phase ? { phase: r.final.phase } : r.final,
});

function firstDiff(a, b, path = '') {
    if (JSON.stringify(a) === JSON.stringify(b)) return null;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object')
        return `${path}: ${JSON.stringify(a)?.slice(0, 240)} != ${JSON.stringify(b)?.slice(0, 240)}`;
    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return `${path}.length: ${a.length} != ${b.length}`;
        for (let i = 0; i < a.length; i++) {
            const d = firstDiff(a[i], b[i], `${path}[${i}]`);
            if (d) return d;
        }
        return null;
    }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const d = firstDiff(a[k], b[k], `${path}.${k}`);
        if (d) return d;
    }
    return null;
}

function assertBaselineParity(result, expected) {
    const diff = firstDiff(normalize(result), expected);
    assert.equal(diff, null, `seed ${result.seed} differs from browser baseline: ${diff}`);
}

const results = [];
const timings = [];

test('R4-05 default seed sweep 1,2,3,4,5,6,7,8,42,2026 requires legal terminals and preserves failures', async () => {
    for (let i = 0; i < SWEEP_SEEDS.length; i++) {
        const seed = SWEEP_SEEDS[i];
        const started = performance.now();
        const result = await runSeedNode(seed, i + 1);
        const ms = Math.round(performance.now() - started);
        timings.push({ seed, ms });
        results.push(result);
        assert.equal(result.failure, null, `seed ${seed} failure: ${JSON.stringify(result.failure)}`);
        assert.ok(['gameover', 'victory', 'retreat'].includes(result.end),
            `seed ${seed} unexpected terminal ${result.end}`);
        assert.ok(result.completed > 0 && result.rounds.length === result.completed,
            `seed ${seed} records real committed rounds`);
        if (result.end === 'gameover') {
            assert.equal(result.death?.alive, false, `seed ${seed} death alive`);
            assert.equal(result.death?.gameOverActive, true, `seed ${seed} gameOver active`);
        }
        assertBaselineParity(result, oracle.sweep[i]);
    }
    assert.equal(results.length, 10);
    assert.ok(results.some((r) => r.rounds.some((x) => x.damage.playerAttack?.success === true)),
        'at least one seed lands a real player attack');
    assert.ok(results.some((r) => r.rounds.some((x) => x.damage.aiAttack?.success === true)),
        'at least one seed lands a real AI attack');
    assert.ok(results.some((r) => r.rounds.some((x) => x.actions.some(([, , kind]) => kind === 'battle-attack'))),
        'real player attack actions are recorded');
    assert.ok(results.some((r) => r.rounds.some((x) => x.actions.some(([, , kind]) => kind === 'battle-ai-attack'))),
        'real AI attack actions are recorded');
});

test('R4-05 independent real panel death scenario verifies GameOver aftermath', async () => {
    const result = await runSeedNode(8, 11);
    assert.equal(result.failure, null, JSON.stringify(result.failure));
    assert.equal(result.end, 'gameover');
    assert.equal(result.death.alive, false);
    assert.equal(result.death.gameOverActive, true);
    assert.equal(result.death.battlePresent, false);
    assert.equal(result.death.battleEntry, null);
    assert.equal(result.death.blocked, null);
    assert.ok(result.death.battleLastPlayerDeath);
    assert.ok(result.rounds.length > 0);
    assertBaselineParity(result, oracle.deathScenario);
});

test('V2-05 seed tasks report slowest, cumulative and wall timing', () => {
    const slowest = timings.reduce((a, b) => (b.ms > a.ms ? b : a), { seed: 0, ms: 0 });
    const cumulative = timings.reduce((n, t) => n + t.ms, 0);
    assert.equal(timings.length, 10);
    assert.ok(slowest.ms > 0);
    assert.ok(cumulative >= slowest.ms);
    console.log('V2-05_SEED_TIMING', JSON.stringify({ seeds: timings, slowest, cumulativeMs: cumulative }));
});
