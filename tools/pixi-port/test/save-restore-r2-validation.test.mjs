import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function clickNewGameItem(page, id) {
    const s = await state(page);
    const all = [...Object.values(s.newGame.boxes).flatMap((box) => box.items)];
    const item = all.find((it) => it.id === id);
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
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
    }
    return (await state(page)).world;
}

const checkpoint = (w) => JSON.parse(JSON.stringify({
    player: w.player, state: w.state, inventory: w.inventory, creatures: w.creatures,
    map: w.map, ring1: w.ring1, ring2: w.ring2, camera: w.camera, date: w.date, turns: w.turns,
    wounds: w.wounds, messages: w.messages,
}));

test('R2-05: corrupted visibility, skills/traits and inventory references are refused before apply and leave world/save untouched', async () => {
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
        const s = parsed.objSG.snapshot;
        const m = parsed.objSG.meta;
        assert.deepEqual(m.skills, ['91.1']);
        assert.deepEqual(m.traits, ['96.0']);
        const itemByUid = (uid) => s.inv.items.find(([u]) => u === uid)[1];
        const containerUid = s.inv.items.find(([, st]) => st.contents.length > 0 && st.parentUid == null && st.slotIndex == null)[0];
        const childUid = itemByUid(containerUid).contents[0];
        const slotItemUid = s.inv.items.find(([, st]) => st.slotIndex != null)[0];
        const slotIndex = itemByUid(slotItemUid).slotIndex;
        const scavWithSites = s.tileScavenge.find(([, st]) => st.siteUids.length > 0);
        assert.ok(containerUid && childUid && slotItemUid && slotIndex != null && scavWithSites);

        const cases = [
            {
                name: 'visibleTiles.pop()',
                reason: /可见格|探索状态/,
                mutate: (d) => { d.objSG.snapshot.visibleTiles.pop(); },
            },
            {
                name: 'skills nonexistent',
                reason: /技能 91\.999999.*不存在/,
                mutate: (d) => {
                    d.objSG.meta.skills = ['91.999999'];
                    d.objSG.snapshot.skills = ['91.999999'];
                },
            },
            {
                name: 'traits nonexistent',
                reason: /特质 96\.999999.*不存在/,
                mutate: (d) => {
                    d.objSG.meta.traits = ['96.999999'];
                    d.objSG.snapshot.traits = ['96.999999'];
                },
            },
            {
                name: 'skills/traits category swap',
                reason: /类别非法/,
                mutate: (d) => {
                    d.objSG.meta.skills = ['96.0'];
                    d.objSG.snapshot.skills = ['96.0'];
                    d.objSG.meta.traits = ['91.1'];
                    d.objSG.snapshot.traits = ['91.1'];
                },
            },
            {
                name: 'duplicate skill',
                reason: /技能 91\.1 重复/,
                mutate: (d) => {
                    d.objSG.meta.skills = ['91.1', '91.1'];
                    d.objSG.snapshot.skills = ['91.1', '91.1'];
                },
            },
            {
                name: 'conflicting skill/trait',
                reason: /组合冲突/,
                mutate: (d) => {
                    d.objSG.meta.skills = ['91.4'];
                    d.objSG.snapshot.skills = ['91.4'];
                    d.objSG.meta.traits = ['96.0'];
                    d.objSG.snapshot.traits = ['96.0'];
                },
            },
            {
                name: 'skill budget exceeded',
                reason: /点数不平衡|超过上限/,
                mutate: (d) => {
                    const all = ['91.0', '91.1', '91.2', '91.3', '91.4', '91.5', '91.6', '91.7',
                        '91.8', '91.9', '91.11', '91.12', '91.13', '91.14', '91.15', '91.16'];
                    d.objSG.meta.skills = all;
                    d.objSG.snapshot.skills = all;
                    d.objSG.meta.traits = [];
                    d.objSG.snapshot.traits = [];
                },
            },
            {
                name: 'parentUid dangling',
                reason: /UID 1.*parentUid 987654321 不存在/,
                mutate: (d) => { d.objSG.snapshot.inv.items[0][1].parentUid = 987654321; },
            },
            {
                name: 'contents dangling',
                reason: /UID 1.*contents.*不存在的物品 987654321/,
                mutate: (d) => { d.objSG.snapshot.inv.items[0][1].contents.push(987654321); },
            },
            {
                name: 'duplicate UID entry',
                reason: /UID 1 重复/,
                mutate: (d) => { d.objSG.snapshot.inv.items.push(JSON.parse(JSON.stringify(d.objSG.snapshot.inv.items[0]))); },
            },
            {
                name: 'componentOf dangling',
                reason: /componentOf 987654321 不存在/,
                mutate: (d) => { d.objSG.snapshot.inv.items[0][1].componentOf = 987654321; },
            },
            {
                name: 'slot index mismatch',
                reason: /槽位字段与 inv\.slots 槽位/,
                mutate: (d) => {
                    const it = d.objSG.snapshot.inv.items.find(([u]) => u === slotItemUid)[1];
                    it.slotIndex = slotIndex + 1;
                },
            },
            {
                name: 'duplicate slot ownership',
                reason: /重复归属/,
                mutate: (d) => {
                    const entry = d.objSG.snapshot.inv.slots.find(([idx]) => idx === slotIndex);
                    entry[1].push([slotItemUid]);
                },
            },
            {
                name: 'parent cycle',
                reason: /父子归属存在循环/,
                mutate: (d) => {
                    const container = d.objSG.snapshot.inv.items.find(([u]) => u === containerUid)[1];
                    const child = d.objSG.snapshot.inv.items.find(([u]) => u === childUid)[1];
                    container.parentUid = childUid;
                    child.contents.push(containerUid);
                },
            },
            {
                name: 'ground container dangling',
                reason: /groundContainers.*不存在的容器 UID 987654321/,
                mutate: (d) => { d.objSG.snapshot.inv.groundContainers[0][1] = 987654321; },
            },
            {
                name: 'site container dangling',
                reason: /siteContainers.*不存在的容器 UID 987654321/,
                mutate: (d) => { d.objSG.snapshot.inv.siteContainers[0][1] = 987654321; },
            },
            {
                name: 'camp dangling UID',
                reason: /tileCamps.*不存在的 UID 987654321/,
                mutate: (d) => { d.objSG.snapshot.inv.tileCamps.push([0, [987654321]]); },
            },
            {
                name: 'unplaced mismatch',
                reason: /未标记 unplaced 却列入 unplaced/,
                mutate: (d) => { d.objSG.snapshot.inv.unplaced.push(1); },
            },
            {
                name: 'nextUid invalid',
                reason: /不小于 nextUid/,
                mutate: (d) => { d.objSG.snapshot.inv.nextUid = 1; },
            },
            {
                name: 'scavenge site UID dangling',
                reason: /搜刮站点 UID 987654321 引用的物品不存在/,
                mutate: (d) => {
                    const entry = d.objSG.snapshot.tileScavenge.find(([, st]) => st.siteUids.length > 0);
                    entry[1].siteUids.push(987654321);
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
        // After all refusals a valid save still loads and restores the original character/map/inventory.
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        const loaded = (await state(page)).world;
        assert.deepEqual(checkpoint(loaded), before);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
