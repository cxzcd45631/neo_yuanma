import assert from 'node:assert/strict';
import { state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton, clickBattlePanelButton, rewindInitialRestockRng } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';


export const NATURAL_VICTORY_SKILLS = ['91.3', '91.8', '91.9', '91.6'];
export const NATURAL_VICTORY_FLAWS = ['96.1'];
export const NATURAL_VICTORY_PRIORITY = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];

export async function openNaturalNewGameWorld(env, page, {
    seed,
    skills = NATURAL_VICTORY_SKILLS,
    flaws = NATURAL_VICTORY_FLAWS,
} = {}) {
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
    assert.ok(skill, 'newgame response 90.1 available');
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
    await rewindInitialRestockRng(page, seed);
    return (await state(page)).world;
}

export const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

export async function openItemsAndDoubleClick(page, uid) {
    await clickWorldButton(page, 'items');
    await page.waitForFunction((target) => {
        const ui = window.__neoPort.getState().world?.inventoryUI;
        return ui?.mode === 'items' && ui.items.some((item) => item.uid === target);
    }, uid, { timeout: 20000 });
    await page.waitForTimeout(500);
    let w = (await state(page)).world;
    const meta = w.inventoryUI.items.find((item) => item.uid === uid);
    assert.ok(meta, `item ${uid} visible in item UI`);
    const x = meta.hitX + meta.hitW / 2;
    const y = meta.hitY + meta.hitH / 2;
    await page.mouse.dblclick(x, y);
    await page.waitForTimeout(300);
    w = (await state(page)).world;
    return { meta, world: w };
}

export async function closeInventoryPanel(page) {
    const w = (await state(page)).world;
    if (w.inventoryUI.mode !== 'none') {
        const ok = await page.evaluate(() => window.__neoPort.clickWorldButton('mainMap'));
        assert.equal(ok, true);
        await page.waitForTimeout(150);
    }
    const after = (await state(page)).world;
    assert.equal(after.inventoryUI.mode, 'none');
}

export function groundItems(w, hexKey) {
    return w.inventory.ground[hexKey]?.items ?? [];
}

export async function playPriorityVictoryBattle(page, { creatureId, priority, maxRounds = 45 }) {
    await page.evaluate(() => window.__neoPort.debugSetMonotonicNowForTest(performance.now()));
    const rounds = [];
    let finalResponse = null;
    let victory = false;
    let w = (await state(page)).world;
    for (let round = 1; round <= maxRounds; round++) {
        const st = await state(page);
        assert.ok(st.world, `round ${round}: world remains alive`);
        assert.equal(st.phase, 'world');
        w = st.world;
        if (!w.battle) {
            victory = !!w.battleLastAIDeath && !w.creatures.some((c) => c.id === creatureId) && w.state.alive === true;
            break;
        }
        if (!w.battlePanel.open) {
            const eb = w.buttons.encounter;
            assert.ok(eb && eb.visible);
            await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
            w = (await state(page)).world;
            assert.equal(w.battlePanel.open, true);
        }
        const enabled = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
            .map((b) => b.key.slice(5));
        const ordered = [...priority.filter((id) => enabled.includes(id)),
            ...enabled.filter((id) => !priority.includes(id))];
        assert.ok(ordered.length > 0, `round ${round}: legal battle action exists`);
        const prevSeq = w.battleDebug.lastTransaction?.sequence ?? 0;
        const turnsBefore = w.turns;
        const dateBefore = w.date;
        let committed = null;
        const attempts = [];
        for (const id of ordered) {
            await clickBattlePanelButton(page, `move:${id}`);
            await clickBattlePanelButton(page, 'confirm');
            const st2 = await state(page);
            assert.ok(st2.world, `round ${round} ${id}: world remains alive`);
            const tx = st2.world.battleDebug.lastTransaction;
            assert.ok(tx && tx.sequence > prevSeq, `round ${round} ${id}: new transaction recorded`);
            attempts.push([id, tx.status, tx.reason]);
            if (tx.status === 'committed') { committed = id; break; }
        }
        assert.ok(committed, `round ${round}: an action commits; attempts=${JSON.stringify(attempts)}`);
        w = (await state(page)).world;
        assert.equal(w.turns, turnsBefore + 1);
        assert.ok(hoursOf(w.date) > hoursOf(dateBefore));
        const resp = w.battleLastResponse;
        finalResponse = resp;
        const ex = resp.exchange;
        const playerAttack = ex.actions.find((a) => a.kind === 'battle-attack');
        const aiAttack = ex.actions.find((a) => a.kind === 'battle-ai-attack');
        const ai = w.creatures.find((c) => c.id === creatureId);
        rounds.push({
            round, move: committed, enabled, attempts,
            actions: ex.actions.map((a) => [a.actorId, a.moveId, a.kind, a.status]),
            aiMove: ex.aiMoveId, aiOrder: ex.aiOrder,
            range: w.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
            playerAttack: playerAttack ? {
                moveId: playerAttack.moveId, success: playerAttack.exchange?.success ?? null,
                wound: playerAttack.exchange?.attack?.wound ? {
                    slotId: playerAttack.exchange.attack.wound.slotId,
                    cut: playerAttack.exchange.attack.wound.cut,
                    blunt: playerAttack.exchange.attack.wound.blunt,
                } : null,
            } : null,
            aiAttack: aiAttack ? {
                moveId: aiAttack.moveId, success: aiAttack.aiAttack?.success ?? null,
                wound: aiAttack.aiAttack?.attack?.wound ? {
                    slotId: aiAttack.aiAttack.attack.wound.slotId,
                    cut: aiAttack.aiAttack.attack.wound.cut,
                    blunt: aiAttack.aiAttack.attack.wound.blunt,
                } : null,
            } : null,
            playerBlood: w.vitals.blood,
            aiBlood: ai?.vitals?.blood ?? null,
            aiWounds: ai?.wounds?.slots?.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0)
                .map((s) => [s.slotId, s.cut, s.blunt, s.bleed]) ?? [],
            aiDeath: ex.actions.some((a) => a.aiDeath) || !!resp.endDmTurn.aiDeath,
            turns: w.turns, roundsResolved: w.battle?.roundsResolved ?? null,
            battleClosed: w.battle === null,
        });
        if (!w.battle) {
            victory = !!w.battleLastAIDeath && !w.creatures.some((c) => c.id === creatureId) && w.state.alive === true;
            break;
        }
    }
    assert.equal(victory, true, `player victory reached; rounds=${rounds.length} last=${JSON.stringify(rounds.at(-1))}`);
    return { rounds, finalResponse, victory, world: (await state(page)).world };
}

export async function verifyVictoryLootSaveContinuation(env, page, opts) {
    const {
        seed, creatureId, rounds, finalResponse, weaponUid,
        expectedCorpseId = 396, expectedDropDefIds = ['16.1'], expectedEncounterId = 0,
        skipWait = false,
    } = opts;
    let w = (await state(page)).world;
    assert.equal(w.state.alive, true);
    assert.ok(w.vitals.blood > 0);
    assert.equal(w.battle, null);
    assert.equal(w.battleEntry, null);
    assert.equal(w.blocked, null);
    assert.equal(w.creatures.some((c) => c.id === creatureId), false);
    const death = w.battleLastAIDeath;
    assert.ok(death);
    assert.equal(death.creatureId, creatureId);
    assert.equal(death.templateId, 1);
    assert.equal(death.corpseId, expectedCorpseId);
    assert.equal(death.battleAfter.closed, true);
    assert.deepEqual(death.steps.map((s) => s.step), [
        'death-state', 'remove-ai', 'generate-treasure', 'drop-items',
        'capacity', 'cleanup-battle', 'update-world',
    ]);
    assert.equal(death.postCombat.condition376Added, true);
    assert.equal(death.corpseTreasure.tableId, expectedCorpseId);
    assert.deepEqual(death.corpseTreasure.generated.map((i) => i.defId), expectedDropDefIds);
    const dropUids = death.drops.map((d) => d.uid);
    assert.equal(new Set(dropUids).size, dropUids.length);
    assert.equal(death.drops.length, expectedDropDefIds.length);
    for (const corpseDrop of death.drops) {
        assert.equal(corpseDrop.source, 'corpse-treasure');
        assert.equal(corpseDrop.placedIn, 'ground');
    }
    const corpseDrop = death.drops[0];
    const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
    const groundBeforePickup = groundItems(w, groundKey);
    assert.equal(groundBeforePickup.filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(groundBeforePickup.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    assert.equal(w.state.activeConditionIds.includes(376), true);
    assert.equal(w.state.activeConditionIds.includes(194), false);
    assert.equal(w.battleRoundLog.length, rounds.length);
    assert.equal(w.battleRoundLog.at(-1).battleClosed, true);
    assert.equal(w.battleRoundLog.at(-1).encounterId, expectedEncounterId);
    assert.equal(w.battleRoundLog.at(-1).roundsAfter, null);
    assert.ok(w.messages.some((m) => m.text.includes('狗人') && m.text.includes('死亡')));
    const finalRound = rounds.at(-1);
    assert.ok(finalRound.aiDeath || finalRound.playerAttack?.wound || finalRound.aiAttack?.wound,
        'final round records actual attack/wound or end-of-turn death');
    const finalResp = finalResponse;
    assert.ok(finalResp);
    assert.ok(finalResp.endDmTurn.aiDeath || finalResp.exchange.actions.some((a) => a.aiDeath));
    if (weaponUid != null) {
        const knifeAfter = w.inventory.items.find((i) => i.uid === weaponUid);
        assert.ok(knifeAfter);
        assert.ok(knifeAfter.durability > 0 && knifeAfter.durability <= 1);
    } else {
        for (const defId of ['78.4', '88.0', '89.0']) {
            assert.ok(w.inventory.items.some((i) => i.defId === defId && i.location.kind === 'slot'),
                `natural starting equipment ${defId} remains equipped`);
        }
        assert.equal(w.inventory.items.some((i) => i.defId === '21.3'), false,
            'no weapon fixture in natural victory inventory');
    }
    assert.equal(w.creatures.some((c) => c.id === creatureId), false);

    if (w.battlePanel.open) {
        await clickWorldButton(page, 'mainMap');
        await page.waitForTimeout(120);
    }
    w = (await state(page)).world;
    const beforePickupCheckpoint = worldCheckpoint(w);
    const savedBefore = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(savedBefore.record.status, 'committed', savedBefore.record.reason);
    const rawBefore = savedBefore.save.raw;
    assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawBefore);
    const parsedBefore = JSON.parse(rawBefore).objSG.snapshot;
    assert.equal(parsedBefore.ai.creatures.length, 0,
        `saved snapshot creatures: ${JSON.stringify(parsedBefore.ai.creatures.map((c) => ({ id: c.id, templateId: c.templateId, col: c.col, row: c.row, alive: c.alive, conditions: c.conditions })))}; live=${JSON.stringify(beforePickupCheckpoint.creatures.map((c) => ({ id: c.id, templateId: c.templateId, col: c.col, row: c.row })))}`);
    assert.equal(parsedBefore.battle, null);
    assert.ok(parsedBefore.inv.groundContainers.some(([key]) => key === groundKey));

    const picked = await openItemsAndDoubleClick(page, corpseDrop.uid);
    w = picked.world;
    assert.equal(picked.meta.source, 'ground');
    assert.equal(picked.meta.containerUid, groundBeforePickup.length ? w.inventory.ground[groundKey].containerUid : picked.meta.containerUid);
    assert.equal(groundItems(w, groundKey).some((i) => i.uid === corpseDrop.uid), false,
        'original ground container no longer holds the picked UID');
    assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    const corpseItem = w.inventory.items.find((i) => i.uid === corpseDrop.uid);
    assert.notEqual(corpseItem.location.kind, 'none');
    assert.equal(corpseItem.location.kind === 'container' && corpseItem.location.hexKey != null, false);
    assert.equal(groundItems(w, groundKey).filter((i) => i.defId === corpseDrop.defId).length, 0);
    await closeInventoryPanel(page);
    w = (await state(page)).world;
    const afterPickupCheckpoint = worldCheckpoint(w);
    const savedAfter = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(savedAfter.record.status, 'committed', savedAfter.record.reason);
    const rawAfter = savedAfter.save.raw;
    assert.notEqual(rawAfter, rawBefore);
    assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);
    const parsedAfter = JSON.parse(rawAfter).objSG.snapshot;
    assert.equal(parsedAfter.ai.creatures.length, 0);
    assert.equal(parsedAfter.battle, null);
    const afterGroundContainer = parsedAfter.inv.groundContainers.find(([key]) => key === groundKey);
    assert.ok(afterGroundContainer);
    const afterGroundItem = parsedAfter.inv.items.find(([uid]) => uid === afterGroundContainer[1]);
    assert.equal(afterGroundItem[1].contents.includes(corpseDrop.uid), false);
    assert.equal(parsedAfter.inv.items.filter(([uid, inst]) => uid === corpseDrop.uid || inst.defId === corpseDrop.defId).length >= 1, true);

    const loadBefore = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), rawBefore);
    assert.equal(loadBefore.record.status, 'committed', loadBefore.record.reason);
    w = (await state(page)).world;
    assert.deepEqual(worldCheckpoint(w), beforePickupCheckpoint,
        'loading before-pickup save restores ground corpse and exact world');
    assert.equal(groundItems(w, groundKey).filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    assert.equal(w.creatures.some((c) => c.id === creatureId), false);
    assert.equal(w.battle, null);
    const repick = await openItemsAndDoubleClick(page, corpseDrop.uid);
    w = repick.world;
    assert.equal(groundItems(w, groundKey).some((i) => i.uid === corpseDrop.uid), false);
    assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    await closeInventoryPanel(page);

    const loadAfter = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), rawAfter);
    assert.equal(loadAfter.record.status, 'committed', loadAfter.record.reason);
    w = (await state(page)).world;
    assert.deepEqual(worldCheckpoint(w), afterPickupCheckpoint,
        'loading after-pickup save restores exact picked state without duplicating corpse/drop/death');
    assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    assert.equal(groundItems(w, groundKey).some((i) => i.uid === corpseDrop.uid), false);
    assert.equal(w.creatures.some((c) => c.id === creatureId), false);
    assert.equal(w.battle, null);
    assert.equal(JSON.stringify(w.battleLastAIDeath), JSON.stringify(afterPickupCheckpoint.battleLastAIDeath));
    assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);
    const loadAfterAgain = await page.evaluate(() => window.__neoPort.debugLoadGame());
    assert.equal(loadAfterAgain.record.status, 'committed', loadAfterAgain.record.reason);
    w = (await state(page)).world;
    assert.deepEqual(worldCheckpoint(w), afterPickupCheckpoint,
        'repeated load is idempotent: no copied item, duplicate drop, revived enemy or re-settled attack');
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    assert.equal(w.creatures.length, 0);
    assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);

    await page.reload();
    await openWorldSeeded(env, page, seed);
    const loadedAfterRefresh = await page.evaluate(() => window.__neoPort.debugLoadGame());
    assert.equal(loadedAfterRefresh.record.status, 'committed', loadedAfterRefresh.record.reason);
    w = (await state(page)).world;
    assert.deepEqual(worldCheckpoint(w), afterPickupCheckpoint,
        'page refresh + load restores exact after-pickup state');
    assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
        death.drops.filter((d) => d.defId === corpseDrop.defId).length);
    assert.equal(w.creatures.length, 0);
    assert.equal(w.battle, null);
    if (!skipWait) {
        const turnsBeforeContinue = w.turns;
        const dateBeforeContinue = { ...w.date };
        const wait = w.buttons.wait;
        assert.ok(wait && wait.visible !== false, 'world wait button available after refresh/load');
        await page.mouse.click(wait.x + wait.width / 2, wait.y + wait.height / 2);
        await page.waitForTimeout(180);
        w = (await state(page)).world;
        assert.equal(w.turns, turnsBeforeContinue + 1);
        assert.ok(hoursOf(w.date) > hoursOf(dateBeforeContinue));
        assert.equal(w.battle, null);
        assert.equal(w.state.alive, true);
        assert.equal(w.inventory.items.filter((i) => i.defId === corpseDrop.defId).length,
            death.drops.filter((d) => d.defId === corpseDrop.defId).length);
        assert.equal(w.creatures.length, 0);
    }
    return { beforePickupCheckpoint, afterPickupCheckpoint, rawBefore, rawAfter, groundKey, corpseDrop, death, finalRound };
}
