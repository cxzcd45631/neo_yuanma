import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, newPage, state } from './helpers.mjs';
import { clickWorldButton } from './r3-helpers.mjs';
import {
    openNaturalNewGameWorld, playPriorityVictoryBattle,
    NATURAL_VICTORY_SKILLS, NATURAL_VICTORY_FLAWS, NATURAL_VICTORY_PRIORITY,
} from './victory-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const RECORDED = JSON.parse(readFileSync(
    new URL('../test-infra/natural-victory-seed-2026.json', import.meta.url), 'utf8'));
const SEED = 2026;
const NATURAL_AI_CONDITIONS = [38, 50, 51, 52, 57, 60, 72, 81, 124, 149, 473, 492, 493, 577];

test('stage 54 natural victory seed 2026 replays three times with natural skills/flaw/equipment/conditions and matches the recorded full action log', async () => {
    assert.equal(RECORDED.seed, SEED);
    assert.equal(RECORDED.end, 'victory');
    assert.equal(RECORDED.rounds, 17, 'stage 71 AS3 pain shock/unconscious and SetImmunity shorten the recorded victory');
    assert.deepEqual(RECORDED.initial.skills, NATURAL_VICTORY_SKILLS);
    assert.deepEqual(RECORDED.initial.traits, NATURAL_VICTORY_FLAWS);
    assert.equal(RECORDED.initial.weapon, 'unarmed');
    assert.equal(RECORDED.actionLog.length, RECORDED.rounds);
    assert.deepEqual(RECORDED.finalDeath.fatalConditions, [194]);
    assert.deepEqual(RECORDED.finalDeath.drops.map((d) => d.defId), ['16.1']);

    const expectedLog = RECORDED.actionLog.map((r) => ({
        round: r.round,
        move: r.committed,
        enabled: r.enabled,
        actions: r.actions.map((a) => [a.actorId, a.moveId, a.kind, a.status]),
        aiMove: r.aiMove,
        range: r.range,
        playerBlood: r.playerBlood,
        aiBlood: r.aiBlood,
    }));
    const replayLogs = [];

    for (let replay = 1; replay <= 3; replay++) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            let w = await openNaturalNewGameWorld(env, page, { seed: SEED });
            const meta = await page.evaluate(() => window.__neoPort.debugCharacterMetadata());
            assert.deepEqual(meta.skills, NATURAL_VICTORY_SKILLS, `replay ${replay}: natural skills`);
            assert.deepEqual(meta.traits, NATURAL_VICTORY_FLAWS, `replay ${replay}: natural flaw`);
            for (const id of [50, 52, 58, 60, 72]) {
                assert.ok(meta.activeConditionIds.includes(id), `replay ${replay}: natural condition ${id}`);
            }
            assert.equal(meta.activeConditionIds.includes(25), false, `replay ${replay}: no injected condition 25`);
            assert.deepEqual(w.player.equipment.map((e) => e.id).sort(), ['78.4', '88.0', '89.0']);
            assert.equal(w.inventory.items.some((i) => i.defId === '21.3'), false,
                `replay ${replay}: no weapon fixture`);
            assert.equal(w.player.attackMode.id, 1);
            assert.equal(w.player.attackMode.name, '拳头');
            assert.equal(w.player.attackMode.itemUid, null);
            assert.equal(w.vitals.blood, 1);
            const initialWounds = JSON.stringify(w.wounds);

            const tile = w.ring1.find((t) => t.passable && !t.barterTile);
            assert.ok(tile);
            const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
            const spawned = (await state(page)).world.creatures.find((c) => c.id === creature.id);
            assert.deepEqual([...spawned.conditions].sort((a, b) => a - b), NATURAL_AI_CONDITIONS,
                `replay ${replay}: natural AI conditions`);
            assert.equal(spawned.vitals.blood, 1);
            assert.equal(JSON.stringify((await state(page)).world.wounds), initialWounds,
                `replay ${replay}: player wounds unchanged before battle`);
            await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
            await page.waitForFunction(() => window.__neoPort.getState().world?.buttons?.encounter?.visible === true);
            await clickWorldButton(page, 'encounter');
            w = (await state(page)).world;
            assert.equal(w.battlePanel.open, true);
            assert.ok(w.battle);
            assert.equal(w.battle.combatants.find((a) => a.id === 'player').modeId, 1);
            assert.equal(w.creatures.find((c) => c.id === creature.id).equipment.equippedAttackMode.modeId, 7);

            const { rounds, victory } = await playPriorityVictoryBattle(page, {
                creatureId: creature.id, priority: NATURAL_VICTORY_PRIORITY, maxRounds: 45,
            });
            assert.equal(victory, true, `replay ${replay}: victory`);
            assert.equal(rounds.length, RECORDED.rounds, `replay ${replay}: recorded round count`);
            assert.equal(rounds.some((r) => r.attempts.some(([, status]) => status === 'rolled-back')), false,
                `replay ${replay}: no rolled-back actions`);
            const log = rounds.map((r) => ({
                round: r.round,
                move: r.move,
                enabled: r.enabled,
                actions: r.actions,
                aiMove: r.aiMove,
                range: r.range,
                playerBlood: r.playerBlood,
                aiBlood: r.aiBlood,
            }));
            assert.deepEqual(log, expectedLog, `replay ${replay}: matches recorded full action log`);
            replayLogs.push(log);

            w = (await state(page)).world;
            assert.equal(w.state.alive, true);
            assert.equal(w.battle, null);
            assert.equal(w.creatures.some((c) => c.id === creature.id), false);
            assert.ok(w.vitals.blood > 0);
            const death = w.battleLastAIDeath;
            assert.ok(death, `replay ${replay}: AI death settlement recorded`);
            assert.equal(death.creatureId, creature.id);
            assert.equal(death.templateId, 1);
            assert.equal(death.corpseId, 396);
            assert.deepEqual(death.deathState.fatalConditions, [194]);
            assert.deepEqual(death.corpseTreasure.generated.map((i) => i.defId), ['16.1']);
            assert.equal(death.drops.length, 1);
            assert.equal(death.drops[0].defId, '16.1');
            assert.equal(death.drops[0].placedIn, 'ground');
            assert.equal(death.battleAfter.closed, true);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    assert.deepEqual(replayLogs[1], replayLogs[0], 'replay 2 equals replay 1');
    assert.deepEqual(replayLogs[2], replayLogs[0], 'replay 3 equals replay 1');
});
