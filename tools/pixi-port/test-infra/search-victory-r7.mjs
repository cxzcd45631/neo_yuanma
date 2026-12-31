import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { launch, newPage, state, waitPhase } from '../test/helpers.mjs';
import { clickWorldButton, clickBattlePanelButton } from '../test/r3-helpers.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=') || 'true'];
}));
const seeds = (args.seeds ?? '2026,1,2,3,4,5,6,7,8,9,10').split(',').map(Number);
const skills = (args.skills ?? '91.3,91.8,91.9,91.5').split(',').filter(Boolean);
const flaws = (args.flaws ?? '').split(',').filter(Boolean);
const weapon = args.weapon ?? '21.3';
const mode = Number(args.mode ?? 8);
const maxRounds = Number(args.maxRounds ?? 60);
const PRIORITY = (args.priority ?? '90.33,90.36,90.40,90.32,90.34,90.70,90.50').split(',');

async function openWorldWithSkills(env, page, seed) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (const id of [...skills, ...flaws]) {
        const s = await state(page);
        const box = s.newGame.boxes.availSkills.items.some((i) => i.id === id)
            ? s.newGame.boxes.availSkills : s.newGame.boxes.availTraits;
        const it = box.items.find((i) => i.id === id);
        assert.ok(it, `skill/trait ${id} available`);
        await click(it.x + it.width / 2, it.y + it.height / 2);
    }
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
    }
    return (await state(page)).world;
}

function woundSummary(wounds) {
    const list = Array.isArray(wounds) ? wounds
        : Array.isArray(wounds?.slots) ? wounds.slots
            : [];
    return list.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0)
        .map((s) => [s.slotId ?? s.id ?? null, s.cut, s.blunt, s.bleed]);
}

function roundRecord(w, creatureId, round, committed, enabled, attempts) {
    const resp = w.battleLastResponse;
    const ex = resp?.exchange;
    const ai = w.creatures.find((c) => c.id === creatureId);
    return {
        round, committed, enabled: [...enabled],
        attempts: attempts.map(([id, status, reason]) => [id, status, reason]),
        actions: (ex?.actions ?? []).map((a) => ({
            actorId: a.actorId, moveId: a.moveId, kind: a.kind, status: a.status,
            success: a.exchange?.success ?? a.aiAttack?.success ?? null,
            wound: a.exchange?.attack?.wound ?? a.aiAttack?.attack?.wound ?? null,
            aiDeath: !!a.aiDeath,
        })),
        aiMove: ex?.aiSelection?.moveId ?? ex?.aiMoveId ?? null,
        range: w.battle?.pairs?.find((p) => p.us === 'player')?.range ?? null,
        playerBlood: w.vitals?.blood ?? null,
        aiBlood: ai?.vitals?.blood ?? null,
        aiWounds: woundSummary(ai?.wounds),
        playerWounds: woundSummary(w.playerWounds ?? w.wounds),
        playerConditions: [...(w.state?.activeConditionIds ?? [])],
        battleClosed: w.battle === null,
    };
}

const env = await launch();
const results = [];
try {
    for (const seed of seeds) {
        const { page, context } = await newPage(env);
        try {
            let w = await openWorldWithSkills(env, page, seed);
            let weaponUid = null;
            if (args.unarmed === 'true') {
                assert.equal(w.player.attackMode.id, 1, 'unarmed natural attack mode');
                assert.equal(w.player.attackMode.itemUid, null, 'unarmed has no item weapon');
            } else {
                weaponUid = (await page.evaluate((defId) => window.__neoPort.debugCreateItemForTest(defId), weapon))[0];
                const equipped = await page.evaluate((uid) => window.__neoPort.debugMoveItemToSlot(uid, 20), weaponUid);
                assert.equal(equipped.ok, true);
                for (let i = 0; i < 8; i++) {
                    w = (await state(page)).world;
                    if (w.player.attackMode.id === mode) break;
                    await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
                }
                w = (await state(page)).world;
                assert.equal(w.player.attackMode.id, mode, `mode ${mode} selected`);
            }
            const tile = w.ring1.find((t) => t.passable && !t.barterTile);
            assert.ok(tile);
            const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
            await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
            await page.waitForFunction(() => window.__neoPort.getState().world?.buttons?.encounter?.visible === true, null, { timeout: 3000 });
            await clickWorldButton(page, 'encounter');
            await page.waitForFunction(() => window.__neoPort.getState().world?.battlePanel?.open === true, null, { timeout: 2000 });
            w = (await state(page)).world;
            const meta = await page.evaluate(() => window.__neoPort.debugCharacterMetadata());
            const initial = {
                skills: meta.skills,
                traits: meta.traits,
                playerConditions: w.state.activeConditionIds,
                aiConditions: w.creatures.find((c) => c.id === creature.id)?.conditions,
                playerEquipment: w.player.equipment,
                playerAttackMode: w.player.attackMode,
                playerWounds: woundSummary(w.playerWounds ?? w.wounds),
                weapon: args.unarmed === 'true' ? 'unarmed' : { defId: weapon, uid: weaponUid, modeId: mode },
                playerBlood: w.vitals.blood,
            };
            let end = 'max-rounds';
            let rounds = 0;
            let last = null;
            let minAiBlood = 1;
            let maxAiWounds = 0;
            let death = null;
            const actionLog = [];
            for (let round = 1; round <= maxRounds; round++) {
                const st = await state(page);
                if (!st.world) {
                    end = st.phase === 'gameover' ? 'gameover' : 'world-null';
                    death = await page.evaluate(() => window.__neoPort.debugGameOverAftermath()?.battleLastPlayerDeath?.deathState ?? null);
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
                        }, prevSeq, { timeout: 2500 });
                    } catch {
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
                    death = await page.evaluate(() => window.__neoPort.debugGameOverAftermath()?.battleLastPlayerDeath?.deathState ?? null);
                    last = { round, committed, attempts };
                    actionLog.push({ round, committed, enabled, attempts: attempts.map(([id, status, reason]) => [id, status, reason]),
                        actions: [], aiMove: null, range: null, playerBlood: null, aiBlood: null,
                        aiWounds: [], playerWounds: [], playerConditions: [], battleClosed: false, worldEnded: end });
                    break;
                }
                w = st2.world;
                const rec = roundRecord(w, creature.id, round, committed, enabled, attempts);
                actionLog.push(rec);
                const ai = w.creatures.find((c) => c.id === creature.id);
                const aiBlood = ai?.vitals?.blood ?? 1;
                const aiWoundCount = ai?.wounds?.slots?.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0).length ?? 0;
                minAiBlood = Math.min(minAiBlood, aiBlood);
                maxAiWounds = Math.max(maxAiWounds, aiWoundCount);
                last = {
                    round, committed, attempts,
                    aiMove: rec.aiMove,
                    range: rec.range,
                    playerBlood: w.vitals.blood,
                    aiBlood,
                    aiWounds: aiWoundCount,
                    playerConditions: w.state.activeConditionIds.filter((id) => [143, 144, 145, 146, 147, 148].includes(id)),
                };
                if (!w.battle) {
                    if (w.battleLastAIDeath && !w.creatures.some((c) => c.id === creature.id) && w.state.alive) end = 'victory';
                    else if (w.battleLastMovement?.exitBattle?.battleClosed && w.state.alive) end = 'retreat';
                    else end = 'battle-closed';
                    break;
                }
            }
            const finalDeath = w?.battleLastAIDeath ? {
                creatureId: w.battleLastAIDeath.creatureId,
                templateId: w.battleLastAIDeath.templateId,
                corpseId: w.battleLastAIDeath.corpseId,
                fatalConditions: w.battleLastAIDeath.deathState?.fatalConditions ?? [],
                blood: w.battleLastAIDeath.deathState?.blood ?? null,
                drops: (w.battleLastAIDeath.drops ?? []).map((d) => ({ uid: d.uid, defId: d.defId, placedIn: d.placedIn })),
            } : null;
            results.push({ seed, end, rounds, initial, minAiBlood, maxAiWounds, last, death, finalDeath, actionLog });
            const { actionLog: _actionLog, ...summary } = results.at(-1);
            console.log('RESULT', JSON.stringify({ ...summary, actionLogRounds: _actionLog.length }));
        } finally { await context.close(); }
    }
} finally { await env.close(); }
if (args.logFile) {
    const payload = results.length === 1 ? results[0] : { results };
    writeFileSync(args.logFile, JSON.stringify(payload, null, 2) + '\n');
}
console.log('SUMMARY', JSON.stringify(results.map((r) => ({
    seed: r.seed, end: r.end, rounds: r.rounds,
    minAiBlood: Number(r.minAiBlood.toFixed(4)), maxAiWounds: r.maxAiWounds,
    death: r.death?.deathReason ?? null,
    fatal: r.finalDeath?.fatalConditions ?? null,
}))));
