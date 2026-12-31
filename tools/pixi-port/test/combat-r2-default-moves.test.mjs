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

async function enterDefaultBattle(page, seed) {
    const w0 = await openWorldSeeded(page, seed);
    const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile);
    const beforeSpawn = {
        playerConditions: [...w0.state.activeConditionIds].sort((a, b) => a - b),
        leader: w0.playerLeader,
    };
    const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
    assert.ok(creature);
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    let w = (await state(page)).world;
    assert.equal(w.lastMove.result, 'moved');
    assert.equal(w.blocked.kind, 'combat');
    assert.ok(w.battle);
    assert.deepEqual(w.creatures.find((c) => c.id === creature.id).conditions, creature.conditions);
    assert.equal(w.playerLeader, beforeSpawn.leader);
    assert.deepEqual(w.creatures.find((c) => c.id === creature.id).conditions, creature.conditions);
    await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
    w = (await state(page)).world;
    const callsBeforePanel = await page.evaluate(() => window.__seedCalls);
    const b = w.buttons.encounter;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    w = (await state(page)).world;
    assert.equal(w.battlePanel.open, true);
    const available = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id)
        .filter((o) => o.status === 'available').map((o) => o.move.id), creature.id);
    const buttons = w.battlePanel.buttons.filter((v) => v.enabled && v.key.startsWith('move:'));
    assert.equal(await page.evaluate(() => window.__seedCalls), callsBeforePanel);
    return { page, creature, tile, w, available, buttons, callsBeforePanel };
}

test('default adjacent template 1: panel offers four actions and wait commits a real round', async () => {
    for (const seed of [2026, 42]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const info = await enterDefaultBattle(page, seed);
            const { creature, available, buttons } = info;
            console.log('SEED', seed, 'available', available, 'buttons', buttons.map((b) => b.key));
            assert.ok(available.includes('90.70'), `wait available seed ${seed}: ${available}`);
            assert.ok(available.includes('90.50'), `retreat available seed ${seed}`);
            assert.ok(available.includes('90.34'), `search available seed ${seed}`);
            assert.ok(available.includes('90.32'), `cover available seed ${seed}`);
            for (const id of ['90.70', '90.50', '90.34', '90.32']) {
                assert.ok(buttons.some((b) => b.key === `move:${id}`), `panel move ${id} enabled`);
            }
            const confirm = info.w.battlePanel.buttons.find((b) => b.key === 'confirm');
            assert.ok(confirm && confirm.x >= 0 && confirm.y >= 0 && confirm.x + confirm.width <= 1280 &&
                confirm.y + confirm.height <= 720, 'confirm button reachable in layout');
            const before = info.w;
            for (const id of ['90.50', '90.34', '90.32', '90.70']) {
                await clickBattlePanelButton(page, `move:${id}`);
                const selected = (await state(page)).world;
                assert.equal(selected.battlePanel.selectedMoveId, id);
                assert.equal(selected.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
                assert.equal(selected.battleDebug.transactionCount, before.battleDebug.transactionCount,
                    `selecting ${id} is read-only`);
                assert.equal(selected.battle.roundsResolved, before.battle.roundsResolved);
                assert.equal(await page.evaluate(() => window.__seedCalls), info.callsBeforePanel,
                    'opening/selecting/preview consumes no production RNG');
            }
            let w = (await state(page)).world;
            await clickBattlePanelButton(page, 'confirm');
            w = (await state(page)).world;
            const rec = w.battleDebug.lastTransaction;
            console.log('SEED', seed, 'round1', rec.status, rec.reason, rec.kind, rec.rngDraws,
                'ai', w.battleLastExchangeOrder?.aiMoveId, 'battle?', !!w.battle, 'turns', w.turns);
            assert.equal(rec.kind, 'battle-response');
            assert.equal(rec.status, 'committed', rec.reason);
            assert.equal(w.turns, before.turns + 1);
            assert.ok(Math.abs(dateHours(w.date) - dateHours(before.date) - 0.01) < 1e-6);
            assert.equal(w.battleRoundLog.length, before.battleRoundLog.length + 1);
            assert.equal(w.battleLastResponse.moveId, '90.70');
            assert.equal(w.battleLastResponse.endDmTurn.hours, 0.01);
            assert.ok(rec.rngDraws > 0);
            assert.equal(w.battle?.roundsResolved ?? null, w.battle ? 1 : null);
            // Continuous real panel actions: cover then search change battle state.
            const beforeCover = w;
            await clickBattlePanelButton(page, 'move:90.32');
            w = (await state(page)).world;
            assert.equal(w.battlePanel.selectedMoveId, '90.32');
            await clickBattlePanelButton(page, 'confirm');
            w = (await state(page)).world;
            assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
            const playerMovement = (w, id) => w.battleLastResponse.exchange.actions
                .find((a) => a.actorId === 'player')?.movement?.moveId === id
                ? w.battleLastResponse.exchange.actions.find((a) => a.actorId === 'player').movement
                : null;
            const coverMove = playerMovement(w, '90.32');
            assert.ok(coverMove, 'player cover movement recorded');
            for (const id of [137, 98, 339, 738]) {
                assert.ok(coverMove.usConditionsApplied.some((a) => a.id === id && a.applied), `cover applied ${id}`);
            }
            assert.ok(w.state.activeConditionIds.includes(137), 'cover condition 137 persists');
            const coverActor = w.battle.combatants.find((a) => a.id === 'player');
            assert.ok(Math.abs(coverActor.cover - w.battle.cover) < 1e-9);
            assert.equal(w.turns, beforeCover.turns + 1);
            assert.equal(w.battle.roundsResolved, 2);
            const beforeSearch = w;
            await clickBattlePanelButton(page, 'move:90.34');
            w = (await state(page)).world;
            assert.equal(w.battlePanel.selectedMoveId, '90.34');
            await clickBattlePanelButton(page, 'confirm');
            w = (await state(page)).world;
            assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
            assert.ok(w.state.activeConditionIds.includes(141), 'search condition 141');
            assert.equal(w.turns, beforeSearch.turns + 1);
            assert.equal(w.battle.roundsResolved, 3);
            // Retreat through the real panel with an explicit roll fixture:
            // success exits and teleports; the failure branch is covered below.
            await page.evaluate((sd) => {
                const rolls = Array(500).fill(0);
                if (sd === 42) rolls[16] = 0.5;
                window.__neoPort.debugSetCombatUiRolls(rolls);
            }, seed);
            await clickBattlePanelButton(page, 'move:90.50');
            w = (await state(page)).world;
            assert.equal(w.battlePanel.selectedMoveId, '90.50');
            await clickBattlePanelButton(page, 'confirm');
            w = (await state(page)).world;
            const retreatRec = w.battleDebug.lastTransaction;
            assert.equal(retreatRec.status, 'committed', retreatRec.reason);
            const retreatMove = w.battleLastResponse.exchange.actions
                .find((a) => a.actorId === 'player')?.movement;
            assert.ok(retreatMove && retreatMove.moveId === '90.50' && retreatMove.success === true);
            assert.equal(retreatMove.exitBattle.battleClosed, true);
            assert.equal(w.battle, null, 'retreat success closes battle');
            assert.equal(w.battleEntry, null);
            assert.equal(w.blocked, null);
            assert.equal(w.battleLastResponse.battleClosed, true);
            assert.ok(w.state.activeConditionIds.includes(376), 'exit condition 376');
            assert.ok(retreatMove.usConditionsApplied.some((a) => a.id === 142 && a.applied && a.effect === 'exit-battle'),
                'retreat condition 142 applied as exit-battle (permanent condition is not in aCurrentStates)');
            assert.ok(retreatMove.exitBattle.actions.find((a) => a.actorId === 'player').teleportedTo,
                'retreat teleports the player');
            assert.notDeepEqual(w.player.hex, { x: info.tile.col, y: info.tile.row },
                'retreat teleports the player to an adjacent tile');
            // Close the read-only panel and actually move on the map.
            const mapButton = w.buttons.mainMap;
            await page.mouse.click(mapButton.x + mapButton.width / 2, mapButton.y + mapButton.height / 2);
            w = (await state(page)).world;
            assert.equal(w.battlePanel.open, false);
            const moveTile = w.ring1.find((t) => t.passable && !t.barterTile &&
                !(t.col === w.player.hex.x && t.row === w.player.hex.y) &&
                !w.creatures.some((c) => c.col === t.col && c.row === t.row));
            assert.ok(moveTile);
            await page.mouse.click(moveTile.screenX + 50, moveTile.screenY + 38);
            w = (await state(page)).world;
            assert.equal(w.lastMove.result, 'moved');
            assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
            assert.equal(w.battle, null);
            assert.equal(w.blocked, null);
            // End turn on the map after exiting battle; the old AI may naturally
            // approach and start a new contact battle during EndDMTurn.
            const waitBefore = w;
            const waitButton = w.buttons.wait;
            await page.mouse.click(waitButton.x + waitButton.width / 2, waitButton.y + waitButton.height / 2);
            w = (await state(page)).world;
            assert.equal(w.turns, waitBefore.turns + 1);
            if (w.battle) {
                assert.equal(w.blocked?.kind, 'combat');
                assert.ok(w.battle.combatants.some((a) => a.id === 'player'));
            } else {
                assert.equal(w.blocked, null);
            }
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});


test('90.50 retreat failure keeps battle and applies failure conditions and pair draws', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const info = await enterDefaultBattle(page, 2026);
        const before = (await state(page)).world;
        const res = await page.evaluate((r) =>
            window.__neoPort.debugCombatTransactionMovement('player', '90.50', r, { opponentMoveId: '90.22' }),
        [0.999, 0.1, 0.1, 0.9, 0.9, 0.9]);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const mv = res.movement;
        assert.ok(mv);
        assert.equal(mv.moveId, '90.50');
        assert.equal(mv.success, false);
        assert.equal(mv.exitBattle ?? null, null);
        assert.equal(mv.usConditionsApplied.some((a) => a.id === 142), false);
        for (const id of [147, 737]) {
            assert.ok(mv.usConditionsApplied.some((a) => a.id === id && a.applied && a.added.includes(id)),
                `failure adds condition ${id}`);
        }
        assert.ok(mv.usConditionsApplied.some((a) => a.id === 155 && a.effect === 'just-moved' && a.added.includes(98)),
            'failure condition 155 maps to 98');
        assert.ok(mv.usConditionsApplied.some((a) => a.id === 137 && a.applied), 'failure removes cover condition');
        const pair = mv.pairConditions;
        assert.equal(pair.length, 5);
        assert.ok(pair.slice(0, 2).every((p) => p.id === 209 && p.success && p.applied && p.rangeAfter > p.rangeBefore));
        assert.ok(pair.slice(2, 4).every((p) => p.id === 138 && p.success === false && p.applied === false));
        assert.ok(pair[pair.length - 1].id === 159 && pair[pair.length - 1].success === false);
        const w = (await state(page)).world;
        assert.ok(w.battle, 'failed retreat keeps the battle');
        assert.equal(w.battle.pairs[0].range, before.battle.pairs[0].range + 2);
        assert.ok(w.state.activeConditionIds.includes(147));
        assert.ok(w.state.activeConditionIds.includes(737));
        assert.ok(w.state.activeConditionIds.includes(98));
        assert.equal(w.state.activeConditionIds.includes(137), false);
        const actor = w.battle.combatants.find((a) => a.id === 'player');
        assert.equal(actor.moveLastId, '90.50');
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
