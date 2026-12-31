import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorldSeeded(page, seed = 2026) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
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
                window.__seedCalls = 0;
                Math.random = () => {
                    window.__seedCalls += 1;
                    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
                    return v / 4294967296;
                };
            }, seed);
        }
    }
    return (await state(page)).world;
}

const dateHours = (d) => d.day * 24 + d.hour + d.month * 31 * 24 + d.year * 372 * 24;

async function clickBattlePanelButton(page, key) {
    const w = (await state(page)).world;
    const b = w.battlePanel.buttons.find((v) => v.key === key);
    assert.ok(b, `battle panel button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

test('normal opening + adjacent creature fixture: real map contact, real panel confirm without injected rolls, non-lethal round, exit and map actions', async () => {
    // Fixture coverage starts after a normal New Game opening: an adjacent template-1
    // creature is placed with conditions only; no same-hex battle, equipment, leader,
    // range, action outcome or confirm roll array is written by the test.
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(page, 2026);
        await page.evaluate(() => {
            for (const id of [25, 143, 151, 137, 147]) window.__neoPort.debugWorldAddCondition(id);
        });
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [1, tile.col, tile.row]);
        assert.ok(creature);
        await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, {
            conditions: [25, 151, 498, 506], asleep: false, faction: 1,
        }), [creature.id]);
        const before = (await state(page)).world;
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        let w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: tile.col, y: tile.row });
        assert.equal(w.blocked.kind, 'combat');
        assert.ok(w.battle);
        assert.equal(w.battle.orderVerified, true);
        assert.equal(w.battle.combatants.find((a) => a.id === 'player').leader, w.playerLeader);
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai.equipment && !ai.equipmentUnresolved && !ai.startingTreasureUnresolved);
        assert.deepEqual(w.date, before.date);

        // Real click opens the battle panel and selects an offered action without RNG use.
        const callsBeforePanel = await page.evaluate(() => window.__seedCalls);
        await page.mouse.click(w.buttons.encounter.x + w.buttons.encounter.width / 2,
            w.buttons.encounter.y + w.buttons.encounter.height / 2);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        const preferred = ['90.107', '90.33'].find((id) =>
            w.battlePanel.buttons.some((b) => b.key === `move:${id}` && b.enabled));
        assert.ok(preferred, 'a supported non-lethal action is offered');
        await clickBattlePanelButton(page, `move:${preferred}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, preferred);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBeforePanel,
            'opening/selecting/previewing consumes no production RNG');
        const beforeRound = w;
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        const roundRec = w.battleDebug.lastTransaction;
        assert.equal(roundRec.kind, 'battle-response');
        assert.equal(roundRec.status, 'committed', roundRec.reason);
        assert.ok(roundRec.rngDraws > 0);
        assert.equal(roundRec.rngCommitted, roundRec.rngDraws);
        assert.equal(roundRec.rngCursor, roundRec.rngDraws);
        assert.equal(w.turns, beforeRound.turns + 1);
        assert.ok(Math.abs(dateHours(w.date) - dateHours(beforeRound.date) - 0.01) < 1e-6);
        assert.equal(w.state.alive, true);
        assert.ok(w.battle, 'non-lethal round keeps battle open');
        assert.equal(w.battle.roundsResolved, 1);
        assert.equal(w.battleRoundLog.length, beforeRound.battleRoundLog.length + 1);
        const round = w.battleRoundLog[w.battleRoundLog.length - 1];
        assert.equal(round.moveId, preferred);
        assert.equal(round.draws, roundRec.rngDraws);
        assert.equal(round.encounterId, 236);
        assert.equal(w.battleLastResponse.rolls.length, roundRec.rngDraws);
        assert.equal(w.battleLastResponse.endDmTurn.hours, 0.01);

        // Exit through the supported non-lethal response move.
        const exitButton = w.battlePanel.buttons.find((b) => b.key === 'move:90.104');
        assert.ok(exitButton && exitButton.enabled, '90.104 exit is offered');
        await clickBattlePanelButton(page, 'move:90.104');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.104');
        const beforeExit = w;
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        const exitRec = w.battleDebug.lastTransaction;
        assert.equal(exitRec.kind, 'battle-response');
        assert.equal(exitRec.status, 'committed', exitRec.reason);
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.turns, beforeExit.turns + 1);
        assert.ok(Math.abs(dateHours(w.date) - dateHours(beforeExit.date) - 0.01) < 1e-6);
        assert.equal(w.battleLastResponse.battleClosed, true);
        assert.equal(w.battleRoundLog[w.battleRoundLog.length - 1].battleClosed, true);

        // Close the read-only battle panel with the map button, then continue on the map.
        const mapButton = w.buttons.mainMap;
        await page.mouse.click(mapButton.x + mapButton.width / 2, mapButton.y + mapButton.height / 2);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, false);
        const moveTile = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === w.player.hex.x && t.row === w.player.hex.y));
        assert.ok(moveTile);
        await page.mouse.click(moveTile.screenX + 50, moveTile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
