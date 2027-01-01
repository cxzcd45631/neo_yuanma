import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const lcg = (trial, n = 200) => {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length: n }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
};

async function installRandomSequence(page, seq) {
    await page.evaluate((values) => {
        window.__origRandom = Math.random;
        let i = 0;
        window.__rngCalls = 0;
        Math.random = () => {
            window.__rngCalls += 1;
            return i < values.length ? values[i++] : 0.5;
        };
    }, seq);
}

async function restoreRandom(page) {
    await page.evaluate(() => { if (window.__origRandom) Math.random = window.__origRandom; });
}

const woundOf = (w, id) => w.state.wounds.find((x) => x.id === id);

test('stage 57 wound audit records cut, blunt, bleeding, pain, infection, bandage, splint, repeated wounds and end-turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugClearWoundAudit());
        await installRandomSequence(page, lcg(5701));
        await page.evaluate(() => {
            window.__neoPort.debugDamageWoundForTest(104, 0, 0.4);
            window.__neoPort.debugDamageWoundForTest(104, 0, 0.3);
            window.__neoPort.debugDamageWoundForTest(103, 0.8, 0);
            window.__neoPort.debugDamageWoundForTest(105, 0, 0.4);
        });
        await restoreRandom(page);
        let audit = await page.evaluate(() => window.__neoPort.debugWoundAudit());
        const damage = audit.filter((e) => e.action === 'damage');
        assert.equal(damage.length, 4);
        const firstCut = damage[0];
        assert.equal(firstCut.woundId, 104);
        assert.ok(firstCut.after.cut > 0 && firstCut.after.bleed > 0 && firstCut.after.infection > 0);
        assert.ok(firstCut.changes.cut && firstCut.changes.cut.to === firstCut.after.cut);
        assert.ok(firstCut.changes.bleed && firstCut.changes.bleed.from === 0);
        assert.ok(firstCut.changes.pain && firstCut.changes.pain.to >= firstCut.after.cut);
        assert.ok(firstCut.changes.infection && firstCut.changes.infection.to > 0);
        assert.ok(audit.some((e) => e.action === 'creature-condition-add' && e.woundId === 104 && [204, 198].includes(e.detail.conditionId)),
            'cut threshold creature conditions recorded');
        const repeated = damage[1];
        assert.equal(repeated.woundId, 104);
        assert.ok(repeated.before.cut > 0 && repeated.after.cut > repeated.before.cut, 'repeated wound accumulates');
        assert.ok(repeated.before.bleed > 0);
        const blunt = damage[2];
        assert.equal(blunt.woundId, 103);
        assert.ok(blunt.after.blunt > 0 && blunt.after.pain > 0);
        assert.ok(blunt.changes.blunt && blunt.changes.blunt.to > 0);
        assert.ok(audit.some((e) => e.action === 'creature-condition-add' && e.woundId === 103 && [189, 186].includes(e.detail.conditionId)),
            'blunt threshold creature conditions recorded');

        await page.evaluate(() => {
            window.__neoPort.debugSpawnGroundItem('4.2', 1);
            window.__neoPort.debugSpawnGroundItem('22.0', 1);
            window.__neoPort.debugSpawnGroundItem('98.1', 1);
        });
        const beforeDress = (await state(page)).world;
        const bandageUid = beforeDress.inventory.items.find((i) => i.defId === '4.2' && i.location.kind === 'container').uid;
        const splintUid = beforeDress.inventory.items.find((i) => i.defId === '22.0' && i.location.kind === 'container').uid;
        const waterUid = beforeDress.inventory.items.find((i) => i.defId === '98.1' && i.location.kind === 'container').uid;
        assert.equal((await page.evaluate((u) => window.__neoPort.debugDressWound(u, 104), bandageUid)).ok, true);
        assert.equal((await page.evaluate((u) => window.__neoPort.debugDressWound(u, 103), splintUid)).ok, true);
        const wash = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 104), waterUid);
        assert.equal(wash.ok, true, wash.message);
        let w = (await state(page)).world;
        assert.equal(woundOf(w, 104).staunched, true);
        assert.equal(woundOf(w, 103).splinted, true);
        audit = await page.evaluate(() => window.__neoPort.debugWoundAudit());
        const bandageAudit = audit.find((e) => e.woundId === 104 && e.changes.staunched?.to === true);
        assert.ok(bandageAudit, 'bandage staunched change audited');
        assert.ok(bandageAudit.conditionsChanged.added.includes(160), 'bandage condition 160 audited');
        const splintAudit = audit.find((e) => e.woundId === 103 && e.changes.splinted?.to === true);
        assert.ok(splintAudit, 'splint splinted change audited');
        const washAudit = audit.find((e) => e.woundId === 104 && e.action === 'use-item');
        assert.ok(washAudit, 'water use audited');
        assert.ok(washAudit.changes.infection && washAudit.changes.infection.to < washAudit.changes.infection.from);
        const endRes = await page.evaluate(() => window.__neoPort.debugWoundEndTurnOneForTest(105, 1, () => 0.5));
        assert.ok(endRes && endRes.bloodLoss > 0, 'bleeding wound loses blood during end turn');
        audit = await page.evaluate(() => window.__neoPort.debugWoundAudit());
        const endAudit = audit.find((e) => e.woundId === 105 && e.action === 'end-turn');
        assert.ok(endAudit, 'end turn audited');
        assert.ok(endAudit.detail.hours === 1 && endAudit.detail.bloodLoss > 0);
        assert.ok(endAudit.after.cut < endAudit.before.cut, 'healing audited');
        for (let i = 1; i < audit.length; i++) assert.ok(audit[i].seq > audit[i - 1].seq, 'audit seq strictly increases');
        for (const e of audit) {
            assert.equal(e.owner, '你');
            assert.ok(e.atMs > 0);
            assert.ok(e.after.conditions.length >= 0);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 57 same-seed wound fields and RNG cursor match and failed EndDMTurn rolls back wound audit', async () => {
    const a = await newPage(env);
    const b = await newPage(env);
    try {
        await openWorldSeeded(env, a.page, 4242);
        await openWorldSeeded(env, b.page, 4242);
        const run = async (page) => {
            await page.evaluate(() => {
                window.__neoPort.debugClearWoundAudit();
                window.__neoPort.debugSetWoundFieldsForTest(104, { cut: 0.3, blunt: 0, bleed: 0.3, infection: 0.15, pain: 0.3, staunched: false });
                window.__neoPort.debugSetWoundFieldsForTest(103, { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false });
            });
            await installRandomSequence(page, lcg(5702, 80));
            await page.evaluate(() => {
                window.__neoPort.debugDamageWoundForTest(104, 0, 0.25);
                window.__neoPort.debugDamageWoundForTest(103, 0.3, 0);
                window.__neoPort.debugWoundEndTurnOneForTest(104, 1);
                window.__neoPort.debugWoundEndTurnOneForTest(103, 1);
            });
            const calls = await page.evaluate(() => window.__rngCalls);
            await restoreRandom(page);
            const st = await state(page);
            const audit = await page.evaluate(() => window.__neoPort.debugWoundAudit());
            return { calls, wounds: st.world.state.wounds, audit };
        };
        const ra = await run(a.page);
        const rb = await run(b.page);
        assert.equal(ra.calls, rb.calls, 'same seed consumes identical RNG cursor');
        assert.deepEqual(ra.wounds, rb.wounds, 'same seed produces identical wound fields');
        assert.deepEqual(ra.audit, rb.audit, 'same seed produces identical audit log');

        await a.page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(104,
            { cut: 0.4, blunt: 0, bleed: 0.4, infection: 0.2, pain: 0.4, staunched: false }));
        const before = await a.page.evaluate(() => ({
            wounds: window.__neoPort.getState().world.state.wounds,
            audit: window.__neoPort.debugWoundAudit(),
            conditions: window.__neoPort.getState().world.state.conditions,
            vitals: window.__neoPort.getState().world.vitals,
            date: window.__neoPort.getState().world.date,
        }));
        const rolls = lcg(5703, 500);
        const failed = await a.page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r,
            { fault: 'validate-fail', allowWithoutBattle: true }), rolls);
        assert.equal(failed.record.status, 'rolled-back', failed.record.reason);
        const afterFail = await a.page.evaluate(() => ({
            wounds: window.__neoPort.getState().world.state.wounds,
            audit: window.__neoPort.debugWoundAudit(),
            conditions: window.__neoPort.getState().world.state.conditions,
            vitals: window.__neoPort.getState().world.vitals,
            date: window.__neoPort.getState().world.date,
        }));
        assert.deepEqual(afterFail, before, 'failed transaction restores wounds and audit log');
        const committed = await a.page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r,
            { allowWithoutBattle: true }), rolls);
        assert.equal(committed.record.status, 'committed', committed.record.reason);
        const afterCommit = await a.page.evaluate(() => ({
            wounds: window.__neoPort.getState().world.state.wounds,
            audit: window.__neoPort.debugWoundAudit(),
        }));
        assert.ok(afterCommit.audit.length > before.audit.length, 'committed EndDMTurn appends wound audit');
        assert.notDeepEqual(afterCommit.wounds, before.wounds);
        assert.deepEqual(a.pageErrors, []);
        assert.deepEqual(b.pageErrors, []);
    } finally { await a.context.close(); await b.context.close(); }
});
