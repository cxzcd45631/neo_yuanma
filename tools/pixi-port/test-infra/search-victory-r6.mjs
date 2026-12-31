import assert from 'node:assert/strict';
import { launch, newPage, state } from '../test/helpers.mjs';
import { openWorldSeeded, clickWorldButton, clickBattlePanelButton } from '../test/r3-helpers.mjs';

const PRIORITY = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=') || 'true'];
}));
const seeds = (args.seeds ?? '2026,1,2,3,4,5,6,7,8,9,10').split(',').map(Number);
const weapon = args.weapon ?? '21.3';
const mode = Number(args.mode ?? 8);
const maxRounds = Number(args.maxRounds ?? 60);

const env = await launch();
const results = [];
try {
    for (const seed of seeds) {
        const { page, context } = await newPage(env);
        try {
            let w = await openWorldSeeded(env, page, seed);
            let weaponUid = null;
            if (args.unarmed !== 'true') {
                weaponUid = (await page.evaluate((defId) =>
                    window.__neoPort.debugCreateItemForTest(defId), weapon))[0];
                const equipped = await page.evaluate((uid) => window.__neoPort.debugMoveItemToSlot(uid, 20), weaponUid);
                assert.equal(equipped.ok, true);
                for (let i = 0; i < 5; i++) {
                    w = (await state(page)).world;
                    if (w.player.attackMode.id === mode) break;
                    await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
                }
                w = (await state(page)).world;
                assert.equal(w.player.attackMode.id, mode);
            }
            const tile = w.ring1.find((t) => t.passable && !t.barterTile);
            assert.ok(tile);
            const creature = await page.evaluate(([t]) =>
                window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
            await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
            await page.waitForFunction(() =>
                window.__neoPort.getState().world?.buttons?.encounter?.visible === true, null, { timeout: 3000 });
            await clickWorldButton(page, 'encounter');
            await page.waitForFunction(() =>
                window.__neoPort.getState().world?.battlePanel?.open === true, null, { timeout: 2000 });
            w = (await state(page)).world;
            const initial = {
                playerConditions: w.state.activeConditionIds,
                aiConditions: w.creatures.find((c) => c.id === creature.id)?.conditions,
                weapon: args.unarmed === 'true' ? 'unarmed' : { defId: weapon, uid: weaponUid, modeId: mode },
                playerBlood: w.vitals.blood,
            };
            let end = 'max-rounds';
            let rounds = 0;
            let last = null;
            let minAiBlood = 1;
            let maxAiWounds = 0;
            let death = null;
            for (let round = 1; round <= maxRounds; round++) {
                const st = await state(page);
                if (!st.world) {
                    end = st.phase === 'gameover' ? 'gameover' : 'world-null';
                    death = await page.evaluate(() =>
                        window.__neoPort.debugGameOverAftermath()?.battleLastPlayerDeath?.deathState ?? null);
                    break;
                }
                w = st.world;
                if (!w.battle) {
                    if (w.battleLastAIDeath && !w.creatures.some((c) => c.id === creature.id) && w.state.alive) end = 'victory';
                    else if (w.battleLastMovement?.exitBattle?.battleClosed && w.state.alive) end = 'retreat';
                    else end = 'battle-closed';
                    break;
                }
                const enabled = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
                    .map((b) => b.key.slice(5));
                const ordered = [...PRIORITY.filter((id) => enabled.includes(id)),
                    ...enabled.filter((id) => !PRIORITY.includes(id))];
                let committed = null;
                const attempts = [];
                for (const id of ordered) {
                    const prevSeq = w.battleDebug.lastTransaction?.sequence ?? 0;
                    await clickBattlePanelButton(page, `move:${id}`);
                    await clickBattlePanelButton(page, 'confirm');
                    try {
                        await page.waitForFunction((prev) => {
                            const st2 = window.__neoPort.getState();
                            if (!st2.world) return true;
                            return st2.phase === 'gameover' ||
                                (st2.world.battleDebug.lastTransaction?.sequence ?? 0) > prev;
                        }, prevSeq, { timeout: 2000 });
                    } catch (error) {
                        attempts.push([id, 'no-response', 'timeout']);
                        break;
                    }
                    const st2 = await state(page);
                    const tx = st2.world?.battleDebug.lastTransaction;
                    attempts.push([id, tx?.status ?? 'world-null', tx?.reason ?? st2.phase]);
                    if (tx?.status === 'committed' || !st2.world) { committed = id; break; }
                }
                if (!committed) { end = 'all-rollback'; last = { round, attempts }; break; }
                const st2 = await state(page);
                rounds = round;
                if (!st2.world) {
                    end = st2.phase === 'gameover' ? 'gameover' : 'world-null';
                    death = await page.evaluate(() =>
                        window.__neoPort.debugGameOverAftermath()?.battleLastPlayerDeath?.deathState ?? null);
                    last = { round, committed, attempts };
                    break;
                }
                w = st2.world;
                const ai = w.creatures.find((c) => c.id === creature.id);
                const aiBlood = ai?.vitals?.blood ?? 1;
                const aiWoundCount = ai?.wounds?.slots?.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0).length ?? 0;
                minAiBlood = Math.min(minAiBlood, aiBlood);
                maxAiWounds = Math.max(maxAiWounds, aiWoundCount);
                last = {
                    round, committed, attempts,
                    aiMove: w.battleLastResponse?.exchange?.aiSelection?.moveId ?? null,
                    aiGroup: w.battleLastResponse?.exchange?.aiSelection?.group ?? null,
                    range: w.battle?.pairs?.find((p) => p.us === 'player')?.range ?? null,
                    playerBlood: w.vitals.blood,
                    aiBlood,
                    aiWounds: aiWoundCount,
                    playerConditions: w.state.activeConditionIds.filter((id) => [143, 144, 145, 146, 147, 148].includes(id)),
                };
            }
            results.push({ seed, end, rounds, initial, minAiBlood, maxAiWounds, last, death });
            console.log('RESULT', JSON.stringify(results.at(-1)));
        } finally { await context.close(); }
    }
} finally { await env.close(); }
console.log('SUMMARY', JSON.stringify(results.map((r) => ({
    seed: r.seed, end: r.end, rounds: r.rounds,
    minAiBlood: Number(r.minAiBlood.toFixed(4)), maxAiWounds: r.maxAiWounds,
    death: r.death?.deathReason ?? null,
}))));
