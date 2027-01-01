import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { rewindInitialRestockRng } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function clickNewGameItem(page, id) {
    const s = await state(page);
    const item = [...Object.values(s.newGame.boxes).flatMap((box) => box.items)].find((it) => it.id === id);
    assert.ok(item, `new-game item ${id} available`);
    await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
}

async function openWorldWithSelection(page, { skills = ['91.1'], traits = ['96.0'], seed = 2026 } = {}) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    for (const id of [...traits, ...skills]) await clickNewGameItem(page, id);
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (let i = 0; i < 4; i++) {
        const s = await state(page);
        if (s.phase !== 'newgame') break;
        const b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(50);
    }
    await waitPhase(page, 'encounter');
    let s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); const b = s.encounter.button;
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

const checkpoint = (w) => JSON.parse(JSON.stringify({
    player: w.player, state: w.state, inventory: w.inventory, creatures: w.creatures,
    map: w.map, ring1: w.ring1, ring2: w.ring2, camera: w.camera, date: w.date, turns: w.turns,
    wounds: w.wounds, messages: w.messages,
}));

const clone = (v) => JSON.parse(JSON.stringify(v));
const itemOf = (inv, uid) => inv.items.find(([u]) => u === uid)[1];
const addItem = (inv, templateUid, uid, patch) => {
    const state = clone(itemOf(inv, templateUid));
    state.uid = uid;
    state.contents = [];
    state.components = [];
    state.parentUid = null;
    state.slotIndex = null;
    state.slotDepth = 0;
    state.unplaced = false;
    state.componentOf = null;
    state.equipped = false;
    Object.assign(state, patch);
    inv.items.push([uid, state]);
    return state;
};

test('R3-05 duplicate ownership and mixed parent/component cycles are refused before apply', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const world = await openWorldWithSelection(page, { skills: ['91.1'], traits: ['96.0'] });
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        assert.ok(raw);
        const before = checkpoint(world);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        assert.equal(saveBefore, raw);
        const parsed = JSON.parse(raw);
        const inv = parsed.objSG.snapshot.inv;
        const slotItemUid = inv.items.find(([, st]) => st.slotIndex != null)[0];
        const slotIndex = itemOf(inv, slotItemUid).slotIndex;
        const containerUid = inv.items.find(([, st]) => st.contents.length > 0 && st.parentUid == null && st.slotIndex == null)[0];
        const templateUid = itemOf(inv, containerUid).contents[0];
        assert.ok(slotItemUid && slotIndex != null && containerUid && templateUid != null);

        const cases = [
            {
                name: 'slot item also unplaced',
                reason: new RegExp(`UID ${slotItemUid} 同时声明多种归属: slotIndex ${slotIndex} 与 unplaced`),
                mutate: (d) => {
                    const i = d.objSG.snapshot.inv;
                    const it = i.items.find(([u]) => u === slotItemUid)[1];
                    it.unplaced = true;
                    i.unplaced.push(slotItemUid);
                },
            },
            {
                name: 'two-item parent/component mixed cycle',
                reason: /父子归属存在循环（含组件归属冲突 UID \d+）/,
                mutate: (d) => {
                    const i = d.objSG.snapshot.inv;
                    const next = i.nextUid;
                    addItem(i, templateUid, next, { parentUid: next + 1 });
                    addItem(i, templateUid, next + 1, { componentOf: next });
                    itemOf(i, next + 1).contents = [next];
                    itemOf(i, next).components = [next + 1];
                    i.nextUid = next + 2;
                },
            },
            {
                name: 'three-item mixed cycle',
                reason: /父子归属存在循环/,
                mutate: (d) => {
                    const i = d.objSG.snapshot.inv;
                    const next = i.nextUid;
                    addItem(i, templateUid, next, { parentUid: next + 1 });
                    addItem(i, templateUid, next + 1, { componentOf: next + 2 });
                    addItem(i, templateUid, next + 2, { parentUid: next });
                    itemOf(i, next + 1).contents = [next];
                    itemOf(i, next + 2).components = [next + 1];
                    itemOf(i, next).contents = [next + 2];
                    i.nextUid = next + 3;
                },
            },
        ];
        for (const c of cases) {
            const data = JSON.parse(raw);
            c.mutate(data);
            const res = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(data));
            assert.equal(res.record.status, 'refused', `${c.name}: ${res.record.reason}`);
            assert.equal(res.record.applied, false, c.name);
            assert.match(res.record.reason, c.reason, c.name);
            const w = (await state(page)).world;
            assert.deepEqual(checkpoint(w), before, `${c.name} leaves current world unchanged`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore,
                `${c.name} leaves original save bytes unchanged`);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw, c.name);
        }

        // After all refusals the valid save still loads and restores the original state.
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R3-05 legal nested containers and component pairs round-trip through save/load', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const world = await openWorldWithSelection(page, { skills: ['91.1'], traits: ['96.0'] });
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const data = JSON.parse(raw);
        const inv = data.objSG.snapshot.inv;
        const containerUid = inv.items.find(([, st]) => st.contents.length > 0 && st.parentUid == null && st.slotIndex == null)[0];
        const childUid = itemOf(inv, containerUid).contents[0];
        const templateUid = childUid;
        const next = inv.nextUid;
        // Nested container: new container 24 inside root 13, holding child 4.
        addItem(inv, templateUid, next, { parentUid: containerUid, contents: [childUid] });
        itemOf(inv, containerUid).contents = itemOf(inv, containerUid).contents.filter((u) => u !== childUid).concat(next);
        itemOf(inv, childUid).parentUid = next;
        // Legal component pair: owner 25 inside root 13, component 26 componentOf 25.
        addItem(inv, templateUid, next + 1, { parentUid: containerUid, components: [next + 2] });
        addItem(inv, templateUid, next + 2, { componentOf: next + 1 });
        itemOf(inv, containerUid).contents.push(next + 1);
        inv.nextUid = next + 3;
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(data));
        assert.equal(load.record.status, 'committed', load.record.reason);
        let w = (await state(page)).world;
        const invAfter = w.inventory;
        assert.ok(invAfter, 'inventory snapshot after load');
        const save2 = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(save2.record.status, 'committed', save2.record.reason);
        const raw2 = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const data2 = JSON.parse(raw2);
        const inv2 = data2.objSG.snapshot.inv;
        assert.ok(inv2.items.some(([u, st]) => u === next && st.parentUid === containerUid && st.contents.includes(childUid)),
            'nested container structure survives save/load');
        assert.ok(inv2.items.some(([u, st]) => u === next + 1 && st.components.includes(next + 2)),
            'component owner survives save/load');
        assert.ok(inv2.items.some(([u, st]) => u === next + 2 && st.componentOf === next + 1),
            'component child survives save/load');
        assert.equal(inv2.nextUid, next + 3);
        const load2 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw2);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        w = (await state(page)).world;
        assert.equal(w.player.hex.x, world.player.hex.x);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
