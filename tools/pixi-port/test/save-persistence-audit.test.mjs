import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { lcgSequence } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const clickAt = (page, x, y, opts) => page.mouse.click(x, y, opts);
const worldState = (page) => state(page).then((s) => s.world);
const audit = (page) => page.evaluate(() => window.__neoPort.debugMapAudit());
const tilePos = (w, col, row) => ({
    screenX: col * 160 + (row % 2 !== 0 ? 80 : 0) - w.camera.scrollX,
    screenY: row * 20 - w.camera.scrollY,
});

async function openWorld(page, seed = 2026) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    let s = await state(page), b = s.newGame.buttons.confirm;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await clickAt(page, b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await clickAt(page, skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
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
    return worldState(page);
}

function hexDistance(a, b) {
    const ax = a[0] * 2 + (a[1] % 2 === 0 ? 0 : 1);
    const ay = a[1];
    const bx = b[0] * 2 + (b[1] % 2 === 0 ? 0 : 1);
    const by = b[1];
    let dx = Math.abs(ax - bx);
    let dy = Math.abs(ay - by);
    dy -= dy > dx ? dx : dy;
    dy /= 2;
    return dx + dy;
}

function neighbors(x, y) {
    const out = [];
    for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -3; dy <= 3; dy++) {
            if (dx === 0 && dy === 0) continue;
            if (hexDistance([x, y], [x + dx, y + dy]) === 1) out.push([x + dx, y + dy]);
        }
    }
    return out;
}

const RUIN_CODES = new Set([7, 9, 11, 15]);
async function findRuinApproach(page) {
    const a = await audit(page);
    const byPos = new Map(a.tiles.map((t) => [`${t.col},${t.row}`, t]));
    for (const ruin of a.tiles) {
        if (!ruin.passable || !RUIN_CODES.has(ruin.code)) continue;
        for (const [nx, ny] of neighbors(ruin.col, ruin.row)) {
            const approach = byPos.get(`${nx},${ny}`);
            if (approach && approach.passable && !approach.barterTile && !RUIN_CODES.has(approach.code)) {
                return { ruin, approach };
            }
        }
    }
    return null;
}

async function clickTile(page, col, row) {
    const w = await worldState(page);
    const pos = tilePos(w, col, row);
    await clickAt(page, pos.screenX + 80, pos.screenY + 38);
}

async function waitWorld(page, predicate, arg, label, timeout = 4000) {
    try {
        await page.waitForFunction(predicate, arg, { timeout });
    } catch {
        const st = await state(page);
        throw new Error(`${label}: timeout; ${JSON.stringify({
            phase: st.phase, hex: st.world?.player.hex,
            encounter: st.encounter?.encounterId ?? null,
            messages: st.world?.messages?.slice(-3),
        })}`);
    }
}

const runtimeCheckpoint = (w) => JSON.parse(JSON.stringify({
    date: w.date,
    turns: w.turns,
    player: w.player,
    vitals: w.vitals,
    state: w.state,
    inventory: w.inventory,
    wounds: w.wounds,
    creatures: w.creatures,
    battle: w.battle,
    battleEntry: w.battleEntry,
    battleLastExit: w.battleLastExit,
    battleLastAIDeath: w.battleLastAIDeath,
    battleLastPlayerDeath: w.battleLastPlayerDeath,
    battleLastResponse: w.battleLastResponse,
    battleRoundLog: w.battleRoundLog,
    combatEncounterQueue: w.combatEncounterQueue,
    pendingEncounters: w.pendingEncounters,
    pendingWorldEncounter: w.pendingWorldEncounter,
    blocked: w.blocked,
    consumedTriggers: w.consumedTriggers,
    remainingTriggerCount: w.remainingTriggerCount,
    randTriggerAreas: w.randTriggerAreas,
    playerFactionRep: w.playerFactionRep,
    camp: w.camp,
    groundByHex: w.groundByHex,
    tileScavenge: w.tileScavenge,
    revealedHexes: w.revealedHexes,
    labels: w.labels,
    messages: w.messages,
    unsupported: w.unsupported,
    ignoredConditionFields: w.ignoredConditionFields,
    lastMove: w.lastMove,
    texts: w.texts,
}));

const coreCheckpoint = (w) => JSON.parse(JSON.stringify({
    hex: w.player.hex,
    date: w.date,
    turns: w.turns,
    state: w.state,
    inventory: w.inventory,
    wounds: w.wounds,
    creatures: w.creatures,
    battle: w.battle,
    blocked: w.blocked,
    pendingEncounters: w.pendingEncounters,
    pendingWorldEncounter: w.pendingWorldEncounter,
    combatEncounterQueue: w.combatEncounterQueue,
    consumedTriggers: w.consumedTriggers,
    remainingTriggerCount: w.remainingTriggerCount,
    randTriggerAreas: w.randTriggerAreas,
    messages: w.messages,
}));

async function setupRichWorld(page) {
    let w = await openWorld(page, 2026);
    // Immunity-granting condition, AI with real equipment/wounds/conditions and a closed battle record.
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(630));
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [2, x, y]);
    assert.ok(creature);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    await page.evaluate(() => {
        for (const id of [25, 151, 137, 143, 147]) window.__neoPort.debugWorldAddCondition(id);
    });
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
        [creature.id, [25, 151, 498, 506, 137, 143, 147]]);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    const woundTx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r),
        [creature.id, new Array(40).fill(0.5)]);
    assert.equal(woundTx.record.status, 'committed', woundTx.record.reason);
    const exit = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
    assert.equal(exit.record.status, 'committed', exit.record.reason);
    w = await worldState(page);
    assert.equal(w.battle, null);
    assert.ok(w.battleLastExit);

    // Medical fixation: splint on 103 and clean cloth dressing on 104.
    await page.evaluate(() => {
        window.__neoPort.debugSetWoundFieldsForTest(103, { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false });
        window.__neoPort.debugSetWoundFieldsForTest(104, { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.1, pain: 0.2, staunched: false });
    });
    const splintUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('22.0', 1).placed[0]);
    const bandageUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('4.2', 1).placed[0]);
    assert.equal((await page.evaluate(([u, wid]) => window.__neoPort.debugDressWound(u, wid), [splintUid, 103])).ok, true);
    assert.equal((await page.evaluate(([u, wid]) => window.__neoPort.debugDressWound(u, wid), [bandageUid, 104])).ok, true);

    // Ground corpse fixture, camp/ground reward from encounter 2215, picked backpack with child container item.
    const corpseUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('16.1', 1).placed[0]);
    const backpackUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('5.5', 1).placed[0]);
    assert.equal((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 22), backpackUid)).ok, true);
    const childUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('4.2', 1)))[0];
    assert.equal((await page.evaluate(([c, p]) => window.__neoPort.debugMoveItemToContainer(c, p, { auto: true }), [childUid, backpackUid])).ok, true);
    await page.evaluate(() => window.__neoPort.debugSetMoney(25));
    const begin = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
    assert.deepEqual(begin, { ok: true });
    const confirm2215 = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([]));
    assert.equal(confirm2215.ok, true, confirm2215.reason);
    w = await worldState(page);
    const campUid = w.camp.tileCampUids[0];
    assert.ok(campUid);
    assert.ok(w.inventory.items.some((i) => i.defId === '12.11' && i.uid === campUid));

    // Real world story encounter 67 consumes unique trigger 12 and records visited/transitions.
    const spot = await findRuinApproach(page);
    assert.ok(spot);
    await page.evaluate(([tx, ty]) => window.__neoPort.debugTeleportPlayerForTest(tx, ty),
        [spot.approach.col, spot.approach.row]);
    await clickTile(page, spot.ruin.col, spot.ruin.row);
    await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 67);
    let st = await state(page);
    const btn = st.encounter.button;
    await clickAt(page, btn.x + btn.width / 2, btn.y + btn.height / 2);
    await page.waitForFunction(() => {
        const s = window.__neoPort.getState();
        return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
    });

    // Shop stock, money, known recipes.
    await page.evaluate(() => window.__neoPort.debugTeleportPlayerForTest(57, 194));
    const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
    assert.equal(restock.ok, true, restock.reason);
    await page.evaluate(() => { window.__neoPort.debugSetMoney(12.5); window.__neoPort.debugLearnRecipe(1); });
    w = await worldState(page);
    return { w, creatureId: creature.id, splintUid, bandageUid, corpseUid, backpackUid, childUid, campUid, shopKey: '57,194' };
}

test('R7-05 field-by-field save/load/refresh/repeat audit covers AI, containers, camps, triggers, medical, shop, battle log and history', async () => {
    const { page, context, pageErrors } = await newPage(env);
    const second = await newPage(env);
    try {
        const setup = await setupRichWorld(page);
        const { creatureId, splintUid, bandageUid, corpseUid, backpackUid, childUid, campUid, shopKey } = setup;
        let w = await worldState(page);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw);
        const parsed = JSON.parse(raw).objSG.snapshot;

        // Explicit raw snapshot audit for every required category.
        assert.equal(parsed.ai.creatures.length, 1);
        const savedAi = parsed.ai.creatures[0];
        assert.equal(savedAi.id, creatureId);
        assert.equal(savedAi.templateId, 2);
        assert.ok(savedAi.equipment && savedAi.equipment.inventory.items.length > 0);
        assert.ok(savedAi.equipment.inventory.items.some((it) => it.uid >= 1_000_000_000));
        assert.ok(savedAi.wounds && savedAi.wounds.slots.length === 17);
        assert.ok(savedAi.wounds.slots.some((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0));
        assert.ok(savedAi.conditions.length > 0);
        assert.equal(savedAi.equipment.templateId, savedAi.templateId);
        assert.equal(parsed.battle, null);
        assert.equal(parsed.battleEntry, null);
        assert.ok(parsed.battleLastExit);
        assert.ok(parsed.battleLastExit.moveId === '90.104');
        assert.ok(Array.isArray(parsed.battleRoundLog));
        assert.equal(parsed.gameOver, null);
        assert.equal(parsed.alive, true);
        assert.equal(parsed.inv.items.find(([u]) => u === corpseUid)[1].defId, '16.1');
        assert.equal(parsed.inv.items.find(([u]) => u === campUid)[1].defId, '12.11');
        assert.ok(parsed.inv.items.find(([u]) => u === campUid)[1].camp);
        assert.equal(parsed.inv.tileCamps.some(([, list]) => list.includes(campUid)), true);
        assert.equal(parsed.inv.items.find(([u]) => u === backpackUid)[1].slotIndex, 22);
        const childRaw = parsed.inv.items.find(([u]) => u === childUid)[1];
        assert.equal(childRaw.parentUid, backpackUid);
        assert.equal(parsed.inv.items.find(([u]) => u === backpackUid)[1].contents.includes(childUid), true);
        assert.equal(parsed.inv.items.find(([u]) => u === splintUid)[1].slotIndex, 103);
        assert.equal(parsed.inv.items.find(([u]) => u === bandageUid)[1].slotIndex, 104);
        assert.equal(parsed.inv.slots.some(([idx, levels]) => idx === 103 && levels.flat().includes(splintUid)), true);
        assert.equal(parsed.inv.slots.some(([idx, levels]) => idx === 104 && levels.flat().includes(bandageUid)), true);
        assert.ok(parsed.inv.groundContainers.some(([key, uid]) => key === shopKey &&
            parsed.inv.items.find(([u]) => u === uid)[1].contents.length > 0));
        assert.ok(parsed.remainingTriggers.length > 0);
        assert.equal(parsed.consumedTriggers.includes(12), true);
        assert.equal(parsed.remainingTriggers.some((t) => t.id === 12), false);
        assert.ok(parsed.randTriggerAreas.length > 0);
        assert.deepEqual(parsed.pendingEncounters, []);
        assert.deepEqual(parsed.combatEncounterQueue, []);
        assert.equal(parsed.pendingWorldEncounter, null);
        assert.equal(parsed.blocked, null);
        assert.ok(parsed.immunities.includes(295) && parsed.immunities.includes(620));
        assert.ok(parsed.visited.includes(67));
        assert.ok(parsed.visits.length > 0);
        assert.ok(parsed.transitions.some((t) => t.targetId === 1));
        assert.equal(parsed.leftFacility, true);
        assert.equal(parsed.money, 12.5);
        assert.ok(parsed.knownRecipeIds.includes(1));
        assert.ok(Array.isArray(JSON.parse(raw).objSG.messages) && JSON.parse(raw).objSG.messages.length > 0);
        assert.ok(parsed.lastMove && parsed.lastMove.result === 'moved');

        const before = runtimeCheckpoint(w);
        assert.ok(w.state.immunities.includes(295));
        assert.ok(w.state.visited.includes(67));
        assert.ok(w.state.transitions.some((t) => t.targetId === 1));

        // Mutate live state so restoration is observable.
        await page.evaluate(() => {
            window.__neoPort.debugSetMoney(999);
            window.__neoPort.debugWorldAddCondition(200);
        });
        const load1 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load1.record.status, 'committed', load1.record.reason);
        w = await worldState(page);
        assert.deepEqual(runtimeCheckpoint(w), before, 'load restores every audited field exactly');
        const resave1 = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(resave1.record.status, 'committed', resave1.record.reason);
        assert.equal(resave1.save.raw, raw, 'resaving after load reproduces the exact save bytes');

        const load2 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        w = await worldState(page);
        assert.deepEqual(runtimeCheckpoint(w), before, 'repeated load is idempotent');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw);

        // Refresh into a differently randomized world and load the same save twice.
        await openWorld(second.page, 777);
        const loadRefresh1 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loadRefresh1.record.status, 'committed', loadRefresh1.record.reason);
        w = await worldState(second.page);
        assert.deepEqual(runtimeCheckpoint(w), before, 'page refresh load restores every audited field');
        assert.deepEqual(w.randTriggerAreas, before.randTriggerAreas, 'random trigger areas come from the save, not the new page seed');
        assert.deepEqual(await audit(second.page).then((a) => ({ campUids: a.campUids, campItemsMax: a.campItemsMax, campHomeHex: a.campHomeHex })),
            await audit(page).then((a) => ({ campUids: a.campUids, campItemsMax: a.campItemsMax, campHomeHex: a.campHomeHex })));
        const loadRefresh2 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loadRefresh2.record.status, 'committed', loadRefresh2.record.reason);
        w = await worldState(second.page);
        assert.deepEqual(runtimeCheckpoint(w), before, 'repeated refresh load is idempotent');
        assert.deepEqual(await second.page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(second.pageErrors, []);
    } finally {
        await second.context.close();
        await context.close();
    }
});

test('R7-05 corrupted saves, illegal AI/player parent-child refs and unresolved queues are refused atomically; pending queue save is blocked', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(630));
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [2, x, y]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const before = coreCheckpoint(await worldState(page));
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        assert.equal(saveBefore, raw);
        const parsed = JSON.parse(raw);
        const snap = parsed.objSG.snapshot;
        const ai = snap.ai.creatures[0];
        assert.ok(ai.equipment && ai.equipment.inventory.items.length > 0);
        const aiItemWithContents = ai.equipment.inventory.items.find((it) => it.contents.length > 0) ?? ai.equipment.inventory.items[0];
        const playerItem = snap.inv.items.find(([, it]) => it.parentUid == null && it.slotIndex == null && it.contents.length > 0);
        assert.ok(playerItem);
        const remainingTrigger = snap.remainingTriggers[0];
        assert.ok(remainingTrigger);
        const area = snap.randTriggerAreas[0];
        assert.ok(area);

        const cases = [
            { name: 'malformed JSON', raw: '{"objSG":', reason: /无法解析 JSON/ },
            { name: 'missing objSG', mutate: (d) => { delete d.objSG; }, reason: /缺少 objSG/ },
            { name: 'unsupported version', mutate: (d) => { d.objSG.portSaveVersion = 3; }, reason: /版本/ },
            { name: 'active battle', mutate: (d) => { d.objSG.snapshot.battle = { combatants: [] }; }, reason: /Battle/ },
            { name: 'player dead', mutate: (d) => { d.objSG.snapshot.alive = false; }, reason: /死亡|GameOver/ },
            { name: 'gameOver persisted', mutate: (d) => { d.objSG.snapshot.gameOver = { active: true }; }, reason: /死亡|GameOver/ },
            { name: 'blocked world event', mutate: (d) => { d.objSG.snapshot.blocked = { kind: 'world', encounterId: 67 }; }, reason: /未结算世界事件/ },
            { name: 'pending world encounter', mutate: (d) => { d.objSG.snapshot.pendingWorldEncounter = { currentId: 67, encounterIds: [67], triggerIds: [12], triggerNames: ['x'] }; }, reason: /未结算世界遭遇队列/ },
            { name: 'pending encounter list', mutate: (d) => { d.objSG.snapshot.pendingEncounters = [236]; }, reason: /未结算遭遇队列/ },
            { name: 'combat encounter queue', mutate: (d) => { d.objSG.snapshot.combatEncounterQueue = [236]; }, reason: /未结算遭遇队列/ },
            { name: 'bad remaining trigger id', mutate: (d) => { d.objSG.snapshot.remainingTriggers[0].id = 987654321; }, reason: /剩余触发器 ID 非法/ },
            { name: 'trigger both remaining and consumed', mutate: (d) => { d.objSG.snapshot.consumedTriggers.push(d.objSG.snapshot.remainingTriggers[0].id); }, reason: /同时出现在剩余与已消费/ },
            { name: 'bad random trigger area', mutate: (d) => { d.objSG.snapshot.randTriggerAreas[0].x = 999999; }, reason: /随机触发器区域条目非法/ },
            { name: 'duplicate immunity', mutate: (d) => { d.objSG.snapshot.immunities.push(d.objSG.snapshot.immunities[0] ?? 1); }, reason: /免疫状态/ },
            { name: 'bad visited encounter', mutate: (d) => { d.objSG.snapshot.visited.push(987654321); }, reason: /事件访问历史非法/ },
            { name: 'duplicate AI creature id', mutate: (d) => { d.objSG.snapshot.ai.creatures.push(JSON.parse(JSON.stringify(d.objSG.snapshot.ai.creatures[0]))); }, reason: /AI 生物 UID 重复/ },
            { name: 'AI equipment parent-child dangling', mutate: (d) => { d.objSG.snapshot.ai.creatures[0].equipment.inventory.items.find((it) => it.uid === aiItemWithContents.uid).contents.push(987654321); }, reason: /装备库存非法/ },
            { name: 'AI equipment parent mismatch', mutate: (d) => {
                const inv = d.objSG.snapshot.ai.creatures[0].equipment.inventory;
                const item = inv.items.find((it) => it.parentUid != null);
                if (item) item.parentUid = 987654321;
                else inv.items[0].parentUid = 987654321;
            }, reason: /装备库存非法/ },
            { name: 'player container parentUid dangling', mutate: (d) => {
                const it = d.objSG.snapshot.inv.items.find(([u]) => u === playerItem[0])[1];
                it.parentUid = 987654321;
            }, reason: /parentUid 987654321 不存在/ },
        ];
        for (const c of cases) {
            let rawCase;
            if (c.raw) rawCase = c.raw;
            else {
                const data = JSON.parse(raw);
                c.mutate(data);
                rawCase = JSON.stringify(data);
            }
            const res = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawCase);
            assert.equal(res.record.status, 'refused', `${c.name}: ${res.record.reason}`);
            assert.equal(res.record.applied, false, c.name);
            assert.match(res.record.reason, c.reason, c.name);
            assert.deepEqual(coreCheckpoint(await worldState(page)), before, `${c.name} leaves current world unchanged`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore, `${c.name} leaves save bytes unchanged`);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw, c.name);
        }
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        assert.deepEqual(coreCheckpoint(await worldState(page)), before, 'valid save still loads after refusals');
        const loadAgain = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loadAgain.record.status, 'committed', loadAgain.record.reason);
        assert.deepEqual(coreCheckpoint(await worldState(page)), before, 'repeated load remains idempotent');

        // Actual pending world encounter save is blocked without touching the previous valid save.
        const spot = await findRuinApproach(page);
        assert.ok(spot);
        await page.evaluate(([tx, ty]) => window.__neoPort.debugTeleportPlayerForTest(tx, ty),
            [spot.approach.col, spot.approach.row]);
        await clickTile(page, spot.ruin.col, spot.ruin.row);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 67);
        const pendingCheckpoint = coreCheckpoint(await worldState(page));
        const blockedSave = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(blockedSave.record.status, 'refused');
        assert.match(blockedSave.record.reason, /未结算世界遭遇/);
        assert.deepEqual(coreCheckpoint(await worldState(page)), pendingCheckpoint, 'blocked save leaves pending encounter state intact');
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore, 'blocked save leaves existing save bytes intact');
        const st = await state(page);
        const btn = st.encounter.button;
        await clickAt(page, btn.x + btn.width / 2, btn.y + btn.height / 2);
        await waitWorld(page, () => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        }, null, 'confirm pending 67');
        const postPendingSave = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(postPendingSave.record.status, 'committed', postPendingSave.record.reason);
        const postPendingParsed = JSON.parse(postPendingSave.save.raw).objSG.snapshot;
        assert.equal(postPendingParsed.pendingWorldEncounter, null);
        assert.deepEqual(postPendingParsed.pendingEncounters, []);
        assert.deepEqual(postPendingParsed.combatEncounterQueue, []);
        assert.equal(postPendingParsed.consumedTriggers.includes(12), true);
        const postPendingLoad = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), postPendingSave.save.raw);
        assert.equal(postPendingLoad.record.status, 'committed', postPendingLoad.record.reason);
        w = await worldState(page);
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.consumedTriggers.includes(12), true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
