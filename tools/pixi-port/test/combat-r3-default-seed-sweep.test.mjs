import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { enterDefaultBattle, clickBattlePanelButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const PRIORITY = ['90.33', '90.36', '90.34', '90.70', '90.50'];
const MAX_ROUNDS = 20;

async function runSeed(page, seed) {
    await enterDefaultBattle(env, page, seed);
    const rounds = [];
    let end = 'cap';
    for (let round = 1; round <= MAX_ROUNDS; round++) {
        let st = await state(page);
        if (!st.world) { end = 'gameover'; break; }
        let w = st.world;
        if (!w.battle) { end = 'battle-closed'; break; }
        if (!w.battlePanel.open) {
            const eb = w.buttons.encounter;
            if (!eb || !eb.visible) { end = 'no-panel'; break; }
            await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
            st = await state(page);
            w = st.world;
            if (!w.battlePanel.open) { end = 'panel-blocked'; break; }
        }
        const enabled = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
            .map((b) => b.key.slice(5));
        const ordered = [...PRIORITY.filter((id) => enabled.includes(id)),
            ...enabled.filter((id) => !PRIORITY.includes(id))];
        assert.ok(ordered.length > 0, `seed ${seed} round ${round} has an operable action`);
        let committed = null;
        const attempts = [];
        for (const id of ordered) {
            await clickBattlePanelButton(page, `move:${id}`);
            await clickBattlePanelButton(page, 'confirm');
            const st2 = await state(page);
            if (!st2.world) {
                attempts.push({ id, status: 'world-null', phase: st2.phase });
                end = st2.phase === 'gameover' ? 'gameover' : 'world-null';
                committed = 'gameover';
                break;
            }
            const tx = st2.world.battleDebug.lastTransaction;
            attempts.push({ id, status: tx.status, reason: tx.reason });
            if (tx.status === 'committed') { committed = id; break; }
        }
        if (committed === 'gameover') break;
        if (committed) {
            st = await state(page);
            if (!st.world) { end = st.phase === 'gameover' ? 'gameover' : 'world-null'; break; }
            w = st.world;
            const actions = w.battleLastResponse?.exchange?.actions ?? [];
            const attack = actions.find((a) => a.kind === 'battle-attack' || a.kind === 'battle-ai-attack') ?? null;
            rounds.push({
                round, move: committed,
                range: w.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
                turns: w.turns,
                battle: !!w.battle,
                actors: actions.map((a) => [a.actorId, a.moveId, a.kind]),
                attack: attack ? attack.actorId : null,
                aiMove: w.battleLastResponse?.exchange?.aiSelection?.moveId ?? null,
            });
            assert.ok(round <= MAX_ROUNDS);
            continue;
        }
        if (end === 'gameover' || end === 'world-null') break;
        end = 'all-rollback';
        rounds.push({ round, attempts });
        break;
    }
    const stFinal = await state(page);
    console.log('SEED_TABLE', JSON.stringify({ seed, end, completed: rounds.filter((r) => r.move).length,
        rounds, final: stFinal.world ? {
            turns: stFinal.world.turns, battle: !!stFinal.world.battle,
            hex: stFinal.world.player.hex,
            conditions: stFinal.world.state.activeConditionIds,
        } : { phase: stFinal.phase } }));
    return { end, rounds, final: stFinal };
}

test('R3 default seed sweep 1,2,3,4,5,6,7,8,42,2026 with real map contact and panel confirmations', async () => {
    const results = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 42, 2026]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const result = await runSeed(page, seed);
            results.push({ seed, ...result });
            assert.ok(['gameover', 'battle-closed', 'all-rollback', 'cap'].includes(result.end),
                `seed ${seed} reached a recorded outcome (${result.end})`);
            if (result.end === 'all-rollback') {
                const last = result.rounds[result.rounds.length - 1];
                assert.ok(last.attempts.length > 0, `seed ${seed} preserves the failing scene`);
                assert.ok(last.attempts.some((a) => a.id && (a.status === 'rolled-back' || a.status === 'refused')));
            }
            assert.deepEqual(pageErrors, [], `seed ${seed} has no page errors`);
        } finally { await context.close(); }
    }
    // At least one seed performs a real player attack and at least one finishes with GameOver.
    assert.ok(results.some((r) => r.rounds.some((x) => x.actors?.some(([, , k]) => k === 'battle-attack'))));
    assert.ok(results.filter((r) => r.end === 'gameover').length >= 3, 'at least three seeds finish via GameOver');
    const attacked = results.filter((r) => r.rounds.some((x) => x.actors?.some(([, , k]) => k === 'battle-attack')));
    assert.ok(attacked.length >= 2, 'multiple seeds perform a real player attack');
});
