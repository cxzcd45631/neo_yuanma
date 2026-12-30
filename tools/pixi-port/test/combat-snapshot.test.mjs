import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(50); };
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state?.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleEntry: w.battleEntry,
    battleLastAttempt: w.battleLastAttempt, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters,
});

test('combat transaction snapshot restores nested inventory, wounds, battle and RNG cursor on every failure path', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        assert.ok(creature);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
            vitals: { blood: 0.8, immune: 0.7, pain: 0.4, coreTemp: 98 },
            wounds: { auditBase: 1, nested: { cut: 0.2 } },
        }), creature.id);

        const pack = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('5.5', 1));
        const child = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('1.0', 1));
        assert.equal(pack.length, 1);
        assert.equal(child.length, 1);
        const nested = await page.evaluate(([uid, container]) => window.__neoPort.debugMoveItemToContainer(uid, container, { auto: true }), [child[0], pack[0]]);
        assert.equal(nested.ok, true, 'child item nested in backpack');
        const groundItem = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('1.1', 1));
        assert.equal(groundItem.length, 1);
        const dropped = await page.evaluate((uid) => window.__neoPort.debugMoveItemToGround(uid), groundItem[0]);
        assert.equal(dropped.ok, true, 'ground item created');

        await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        w = (await state(page)).world;
        assert.equal(w.blocked?.kind, 'combat');
        assert.ok(w.battle, 'battle model exists before snapshot audit');
        assert.equal(w.battle.pairs.length, 2);
        const attempt = await page.evaluate((id) => window.__neoPort.debugTryBattleMove(id, '90.33'), creature.id);
        assert.equal(attempt.ok, false);
        w = (await state(page)).world;
        assert.ok(w.battleLastAttempt);

        const before = checkpoint(w);
        const nestedBefore = w.inventory.items.find((i) => i.uid === child[0]);
        const groundBefore = w.inventory.items.find((i) => i.uid === groundItem[0]);
        assert.equal(w.inventory.items.find((i) => i.uid === pack[0]).contents.includes(child[0]), true);
        assert.ok(nestedBefore && groundBefore);

        for (const [mode, reason] of [
            ['preflight-fail', /预检失败/],
            ['apply-throw', /审计 apply 异常/],
            ['validate-fail', /校验失败/],
        ]) {
            const result = await page.evaluate(([m]) => window.__neoPort.debugCombatSnapshotAudit(m, [0.11, 0.22, 0.33]), [mode]);
            assert.equal(result.record.status, 'rolled-back', mode);
            assert.equal(result.record.applied, false, mode);
            assert.match(result.record.reason, reason, mode);
            assert.equal(result.record.rngDraws, 2, mode + ' consumes two audit draws before rollback');
            assert.equal(result.record.rngCommitted, 0, mode);
            assert.equal(result.record.rngCursor, 0, mode + ' RNG cursor restored');
            assert.equal(result.record.stateUnchanged, true, mode + ' core fingerprint restored');
            assert.equal(result.rngCursor, 0, mode);
            w = (await state(page)).world;
            assert.deepEqual(checkpoint(w), before, mode + ' full world snapshot restored');
            const nestedAfter = w.inventory.items.find((i) => i.uid === child[0]);
            assert.equal(nestedAfter.durability, nestedBefore.durability, mode + ' nested item restored');
            assert.equal(nestedAfter.desc, nestedBefore.desc, mode + ' nested item desc restored');
            assert.deepEqual(w.inventory.items.find((i) => i.uid === groundItem[0]), groundBefore, mode + ' ground item restored');
            assert.deepEqual(w.creatures[0].vitals, { blood: 0.8, immune: 0.7, pain: 0.4, coreTemp: 98 });
            assert.deepEqual(w.creatures[0].wounds, { auditBase: 1, nested: { cut: 0.2 } });
            assert.equal(w.battle.pairs[0].range, before.battle.pairs[0].range, mode + ' battle pair restored');
            assert.equal(w.battle.roundsResolved, 0, mode);
            assert.deepEqual(w.pendingEncounters, before.pendingEncounters, mode + ' pending encounters restored');
        }

        const commit = await page.evaluate(() => window.__neoPort.debugCombatSnapshotAudit('commit', [0.11, 0.22, 0.33, 0.44]));
        assert.equal(commit.record.status, 'committed');
        assert.equal(commit.record.applied, true);
        assert.equal(commit.record.rngDraws, 2);
        assert.equal(commit.record.rngCommitted, 2);
        assert.equal(commit.record.rngCursor, 2);
        assert.equal(commit.record.stateUnchanged, false);
        w = (await state(page)).world;
        assert.notDeepEqual(checkpoint(w), before);
        assert.equal(w.player.ap.left, Math.max(0, before.player.ap.left - 1));
        assert.equal(w.player.reserve.remaining, before.player.reserve.remaining + 1);
        assert.equal(w.player.sleepDebt, before.player.sleepDebt + 1);
        assert.equal(w.player.foodDebt, before.player.foodDebt + 1);
        assert.equal(w.player.waterDebt, before.player.waterDebt + 1);
        assert.equal(w.player.asleep, !before.player.asleep);
        assert.equal(w.player.resting, !before.player.resting);
        assert.equal(w.vitals.coreTemp, before.vitals.coreTemp + 1);
        assert.equal(w.state.conditions.some((c) => c.id === 999), true);
        assert.equal(w.inventory.items.find((i) => i.uid === child[0]).desc, nestedBefore.desc + ' [audit]');
        assert.equal(w.inventory.items.find((i) => i.uid === groundItem[0]).desc, groundBefore.desc + ' [audit]');
        assert.equal(w.creatures[0].vitals.blood, 0.79);
        assert.equal(w.creatures[0].vitals.coreTemp, 99);
        assert.deepEqual(w.creatures[0].wounds, { auditBase: 1, nested: { cut: 0.2 }, audit: 1 });
        assert.equal(w.creatures[0].conditions.includes(999), true);
        assert.equal(w.battle.roundsResolved, 1);
        assert.equal(w.battle.cover, (before.battle.cover + 0.1) % 1);
        assert.equal(w.battle.pairs[0].range, before.battle.pairs[0].range + 1);
        assert.equal(w.battleLastAttempt.reason, before.battleLastAttempt.reason + ' [audit]');
        assert.match(w.blocked.reason, /\[audit\]$/);
        assert.equal(w.pendingEncounters.includes(999), true);

        const log = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        assert.equal(log[log.length - 1].kind, 'snapshot-audit');
        assert.equal(log[log.length - 1].rngCursor, 2);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
