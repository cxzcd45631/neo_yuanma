import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { launch, newPage, state, stateFields, query, waitPhase, waitForStateFields } from '../../test/helpers.mjs';
import { openWorldSeeded } from '../../test/r3-helpers.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const seed = Number(args.seed ?? 8500);
const cycles = Number(args.cycles ?? 6);
const seconds = args.seconds != null ? Number(args.seconds) : null;
const minTurns = Number(args['min-turns'] ?? 1);
const minMoves = Number(args['min-moves'] ?? 1);
const fixturesEnabled = args.fixtures !== '0';
const fault = args.fault ?? null;
const outPath = args.out ? resolve(String(args.out)) : null;
const quiet = args.quiet === 'true';
const durationMs = seconds != null ? seconds * 1000 : null;

const lcgSequence = (trial, length = 64) => {
    let s = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    });
};
const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = await launch();
const started = performance.now();
const stats = {
    mode: 'strict', seed, fault, fixturesEnabled,
    attempts: 0, successes: 0, expectedRejections: 0, noScenario: 0, recoveries: 0,
    failures: [], actionCounts: {}, natural: { moves: 0, turns: 0, encounters: 0, combats: 0, deaths: 0 },
    fixtures: {}, netTurns: 0, netMoves: 0, pageErrors: [], unhandled: [], timeline: [],
    resource: { heapStart: null, heapEnd: null, listenersStart: null, listenersEnd: null },
};
let page, context, cdp;
let pageErrors = [];

function fail(kind, detail, scene = null) {
    stats.failures.push({ at: Math.round(performance.now() - started), kind, detail: String(detail).slice(0, 600), scene });
}
function bump(name) {
    stats.attempts += 1;
    stats.actionCounts[name] = (stats.actionCounts[name] ?? 0) + 1;
}
function success(name) {
    stats.successes += 1;
    stats.timeline.push({ at: Math.round(performance.now() - started), action: name, ok: true });
}
function expectedReject(name, reason) {
    stats.expectedRejections += 1;
    stats.timeline.push({ at: Math.round(performance.now() - started), action: name, ok: true, expectedRejection: String(reason).slice(0, 240) });
}
function noScenario(name, reason) {
    stats.noScenario += 1;
    stats.timeline.push({ at: Math.round(performance.now() - started), action: name, ok: false, noScenario: String(reason).slice(0, 240) });
}
function sceneSummary(st) {
    if (!st) return null;
    if (!st.world) return { phase: st.phase ?? null, encounter: st.encounter?.encounterId ?? null, gameOver: st.gameOver?.active ?? null };
    return {
        phase: st.phase, turns: st.world.turns, date: st.world.date, hex: st.world.player.hex,
        ap: st.world.player.ap?.left, blocked: st.world.blocked, battle: st.world.battle ? st.world.battle.roundsResolved : null,
        encounter: st.encounter?.encounterId ?? null, gameOverActive: st.world.battleDebug?.gameOverActive ?? null,
    };
}

async function clickLogical(x, y) {
    const r = await page.evaluate(([lx, ly]) => {
        const rect = document.getElementById('game').getBoundingClientRect();
        return { x: rect.left + (lx * rect.width) / 1360, y: rect.top + (ly * rect.height) / 768 };
    }, [x, y]);
    await page.mouse.click(r.x, r.y);
}

async function confirmEncounters(limit = 8) {
    let changed = 0;
    for (let i = 0; i < limit; i++) {
        const s = await state(page);
        if (s.phase !== 'encounter' || !s.encounter) break;
        const b = s.encounter.button;
        if (!b) break;
        const beforeId = s.encounter.encounterId;
        await clickLogical(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForFunction((id) => {
            const st = window.__neoPort.getState();
            return st.phase !== 'encounter' || st.encounter?.encounterId !== id;
        }, beforeId, { timeout: 4000 }).catch(() => {});
        const s2 = await state(page);
        if (s2.phase === 'encounter' && s2.encounter?.encounterId === beforeId) {
            const item = Object.values(s2.encounter.boxes ?? {}).flatMap((box) => box?.items ?? [])
                .find((it) => it.width > 0 && it.height > 0);
            if (!item) break;
            await clickLogical(item.x + item.width / 2, item.y + item.height / 2);
            const s3 = await state(page);
            const b3 = s3.encounter?.button;
            if (!b3) break;
            await clickLogical(b3.x + b3.width / 2, b3.y + b3.height / 2);
            await page.waitForFunction((id) => {
                const st = window.__neoPort.getState();
                return st.phase !== 'encounter' || st.encounter?.encounterId !== id;
            }, beforeId, { timeout: 4000 }).catch(() => {});
        }
        changed++;
    }
    if (changed) stats.natural.encounters += changed;
    return changed;
}

async function handleCombatIfPresent() {
    let s = await state(page);
    if (!s.world?.battle) return false;
    stats.natural.combats += 1;
    if (!s.world.battlePanel.open) {
        const eb = s.world.buttons.encounter;
        if (!eb?.visible) { fail('combat-panel-unreachable', 'encounter button missing', sceneSummary(s)); return true; }
        await clickLogical(eb.x + eb.width / 2, eb.y + eb.height / 2);
        s = await state(page);
    }
    if (!s.world?.battlePanel?.open) { fail('combat-panel-not-open', 'battle panel did not open', sceneSummary(s)); return true; }
    const priority = ['90.33', '90.36', '90.34', '90.70', '90.50'];
    const enabled = s.world.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:')).map((b) => b.key.slice(5));
    const ordered = [...priority.filter((id) => enabled.includes(id)), ...enabled.filter((id) => !priority.includes(id))];
    if (!ordered.length) { fail('combat-no-legal-move', 'no enabled legal move', sceneSummary(s)); return true; }
    const prevSeq = s.world.battleDebug?.lastTransaction?.sequence ?? 0;
    const moveId = ordered[0];
    const mb = s.world.battlePanel.buttons.find((b) => b.key === `move:${moveId}`);
    await clickLogical(mb.x + mb.width / 2, mb.y + mb.height / 2);
    s = await state(page);
    const cb = s.world.battlePanel.buttons.find((b) => b.key === 'confirm');
    if (!cb?.enabled) { fail('combat-confirm-disabled', `confirm disabled for ${moveId}`, sceneSummary(s)); return true; }
    await clickLogical(cb.x + cb.width / 2, cb.y + cb.height / 2);
    const advanced = await page.waitForFunction((prev) => {
        const st = window.__neoPort.getState();
        if (!st.world) return true;
        return (st.world.battleDebug?.lastTransaction?.sequence ?? 0) > prev;
    }, prevSeq, { timeout: 6000 }).then(() => true).catch(() => false);
    s = await state(page);
    if (!advanced) { fail('combat-no-transaction', `move ${moveId} produced no transaction`, sceneSummary(s)); return true; }
    if (!s.world) {
        if (s.phase === 'gameover') {
            const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
            if (aftermath?.alive === false && aftermath?.gameOver?.active === true) {
                stats.natural.deaths += 1;
                success('combat-death');
                return true;
            }
        }
        fail('combat-invalid-terminal', `world null in phase ${s.phase}`, sceneSummary(s));
        return true;
    }
    const tx = s.world.battleDebug.lastTransaction;
    if (tx.status !== 'committed') {
        fail('combat-rollback', `move ${moveId} status=${tx.status} reason=${tx.reason}`, sceneSummary(s));
        return true;
    }
    success('combat-round');
    return true;
}

async function naturalMove() {
    bump('move');
    await confirmEncounters();
    let s = await state(page);
    if (s.phase === 'encounter') { expectedReject('move', 'encounter-blocked'); return; }
    if (s.phase !== 'world' || !s.world) {
        if (s.phase === 'gameover') { expectedReject('move', 'gameover-terminal'); return; }
        fail('move-not-in-world', `phase=${s.phase}`, sceneSummary(s)); return;
    }
    if (s.world.blocked) {
        if (await handleCombatIfPresent()) return;
        fail('world-blocked', `blocked kind=${s.world.blocked.kind} reason=${s.world.blocked.reason ?? ''}`, sceneSummary(s));
        return;
    }
    if (s.world.battle) { await handleCombatIfPresent(); return; }
    const w = s.world;
    const tile = (w.ring1 ?? []).find((t) => t.passable && !t.barterTile
        && !(t.col === w.player.hex.x && t.row === w.player.hex.y)
        && !(w.creatures ?? []).some((c) => c.col === t.col && c.row === t.row));
    if (!tile) { noScenario('move', 'no free passable ring1 tile'); return; }
    const before = { turns: w.turns, date: w.date, hex: w.player.hex };
    await clickLogical(tile.screenX + 50, tile.screenY + 38);
    await page.waitForFunction(([x, y, turns, hour]) => {
        const st = window.__neoPort.getState();
        if (st.phase !== 'world' || !st.world) return true;
        return st.world.turns !== turns || st.world.player.hex.x !== x || st.world.player.hex.y !== y || st.world.battle || st.world.blocked;
    }, [before.hex.x, before.hex.y, before.turns, before.date.hour], { timeout: 5000 }).catch(() => {});
    s = await state(page);
    if (s.phase === 'encounter') {
        await confirmEncounters();
        s = await state(page);
    }
    if (s.phase !== 'world' || !s.world) { fail('move-unexpected-phase', `phase=${s.phase}`, sceneSummary(s)); return; }
    const last = s.world.lastMove;
    if (last?.result === 'moved') {
        const arrived = s.world.player.hex.x === tile.col && s.world.player.hex.y === tile.row;
        if (!arrived) { fail('move-not-arrived', `target ${tile.col},${tile.row} actual ${s.world.player.hex.x},${s.world.player.hex.y}`, sceneSummary(s)); return; }
        stats.natural.moves += 1;
        stats.netMoves += 1;
        success('move');
        if (s.world.blocked?.kind === 'combat' || s.world.battle) await handleCombatIfPresent();
    } else if (last?.result === 'rejected' || last?.result === 'blocked' || last?.result === 'ignored') {
        expectedReject('move', `${last.result}${last.reason ? ':' + last.reason : ''}`);
    } else {
        fail('move-unknown-result', `lastMove=${JSON.stringify(last)}`, sceneSummary(s));
    }
}

async function naturalEndTurn() {
    bump('endTurn');
    await confirmEncounters();
    let s = await state(page);
    if (s.phase !== 'world' || !s.world) {
        if (s.phase === 'gameover') { expectedReject('endTurn', 'gameover-terminal'); return; }
        fail('endTurn-not-in-world', `phase=${s.phase}`, sceneSummary(s)); return;
    }
    if (s.world.blocked && s.world.blocked.kind !== 'combat') {
        fail('world-blocked', `blocked kind=${s.world.blocked.kind} reason=${s.world.blocked.reason ?? ''}`, sceneSummary(s));
        return;
    }
    if (s.world.battle) { await handleCombatIfPresent(); return; }
    const before = { turns: s.world.turns, date: s.world.date };
    const b = s.world.buttons.wait;
    if (!b?.visible) { fail('endTurn-button-missing', 'wait button hidden', sceneSummary(s)); return; }
    if (fault === 'button-no-response') {
        const r = await page.evaluate(([lx, ly]) => {
            const rect = document.getElementById('game').getBoundingClientRect();
            return { x: rect.left + (lx * rect.width) / 1360, y: rect.top + (ly * rect.height) / 768 };
        }, [b.x + b.width / 2, b.y + b.height / 2]);
        await page.mouse.click(r.x, r.y, { button: 'right' });
    } else {
        await clickLogical(b.x + b.width / 2, b.y + b.height / 2);
    }
    const wait = await waitForStateFields(page, { 'world.turns': before.turns + 1 }, 4000);
    s = await state(page);
    if (s.phase === 'encounter') {
        await confirmEncounters();
        s = await state(page);
    }
    if (!wait.ok && s.world?.turns === before.turns) {
        if (fault === 'button-no-response') fail('button-no-response', 'wait button click produced no turn advance');
        else fail('endTurn-not-advanced', `turns stayed ${before.turns}`, sceneSummary(s));
        return;
    }
    if (!s.world) { fail('endTurn-world-lost', `phase=${s.phase}`, sceneSummary(s)); return; }
    if (s.world.turns < before.turns + 1) {
        if (s.world.blocked) expectedReject('endTurn', `blocked:${s.world.blocked.kind}`);
        else fail('endTurn-not-advanced', `turns ${before.turns} -> ${s.world.turns}`, sceneSummary(s));
        return;
    }
    if (!(hoursOf(s.world.date) > hoursOf(before.date))) {
        fail('endTurn-time-not-advanced', `date ${JSON.stringify(before.date)} -> ${JSON.stringify(s.world.date)}`, sceneSummary(s));
        return;
    }
    const delta = s.world.turns - before.turns;
    stats.natural.turns += delta;
    stats.netTurns += delta;
    success('endTurn');
    if (s.world.battle) await handleCombatIfPresent();
}

async function fixtureMedical() {
    bump('fixture-medical');
    const beforeInv = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    await page.evaluate(() => window.__neoPort.debugRemoveByDefId('4.2', { scope: 'ground', count: 999 }));
    const spawned = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('4.2', 1));
    const uid = spawned?.placed?.[0];
    if (uid == null) { noScenario('fixture-medical', 'bandage spawn failed'); return false; }
    await page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(102, { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.1, pain: 0.2, staunched: false }));
    const dressed = await page.evaluate(([u]) => window.__neoPort.debugDressWound(u, 102), [uid]);
    const after = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    const s = await state(page);
    const wound = (s.world?.wounds ?? []).find((w) => w.id === 102);
    const ok = (dressed?.ok === true || dressed?.record?.status === 'committed' || dressed?.applied === true) &&
        Array.isArray(beforeInv) && Array.isArray(after) && after.length === 0 &&
        (wound ? (wound.staunched === true || wound.cut === 0 || wound.bleed === 0 || wound.dressed === true) : true);
    stats.fixtures.medical = { ok, dressed: dressed?.ok ?? dressed?.record?.status ?? null, wound: wound ? { cut: wound.cut, bleed: wound.bleed, staunched: wound.staunched } : null, invariants: after };
    await page.evaluate(() => window.__neoPort.debugRemoveByDefId('4.2', { scope: 'ground', count: 999 }));
    if (!ok) { fail('medical-check', JSON.stringify(stats.fixtures.medical)); return false; }
    success('fixture-medical');
    return true;
}

async function fixtureCraft() {
    bump('fixture-craft');
    const countDef = (st, def) => (st.world?.inventory?.items ?? []).filter((i) => i.defId === def).length;
    await page.evaluate(() => {
        window.__neoPort.debugSpawnFullItem('18.0', true);
        window.__neoPort.debugSpawnGroundItem('39.0', 1);
        window.__neoPort.debugLearnRecipe(21);
    });
    const opened = await page.evaluate(() => window.__neoPort.debugCraftOpen());
    const quick = await page.evaluate(() => window.__neoPort.debugCraftQuick(21));
    const afterQuick = await state(page);
    const conf = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    const after = await state(page);
    const outputUids = conf?.outputUids ?? [];
    const productExists = outputUids.length > 0 && outputUids.every((u) => (after.world?.inventory?.items ?? []).some((i) => i.uid === u));
    const consumed = countDef(after, '18.0') < countDef(afterQuick, '18.0') || countDef(after, '39.0') < countDef(afterQuick, '39.0');
    const ok = !!quick?.ok && !!conf?.ok && productExists && consumed;
    stats.fixtures.craft = { ok, opened, quickOk: quick?.ok ?? null, confirmOk: conf?.ok ?? false, outputUids, productExists, consumed, reason: conf?.reason ?? quick?.reason ?? null };
    await page.evaluate(() => window.__neoPort.debugCraftClose());
    await page.evaluate(() => {
        window.__neoPort.debugRemoveByDefId('18.0', { scope: 'ground', count: 999 });
        window.__neoPort.debugRemoveByDefId('39.0', { scope: 'ground', count: 999 });
        window.__neoPort.debugRemoveByDefId('28.2', { scope: 'ground', count: 999 });
        window.__neoPort.debugRemoveByDefId('28.2', { scope: 'player', count: 999 });
    });
    if (!ok) { fail('craft-check', JSON.stringify(stats.fixtures.craft)); return false; }
    success('fixture-craft');
    return true;
}
async function fixtureTrade() {
    bump('fixture-trade');
    const s0 = await state(page);
    if (s0.phase !== 'world') { fail('trade-not-in-world', `phase=${s0.phase}`); return false; }
    const home = s0.world.player.hex;
    await page.evaluate(() => window.__neoPort.debugTeleportPlayerForTest(57, 194, { updateVisibility: true }));
    await page.evaluate(() => window.__neoPort.debugSetMoney(1000));
    let w = (await state(page)).world;
    let boxUid = w.inventory.items.find((i) => i.defId === '27.0')?.uid ?? null;
    if (boxUid == null) {
        const created = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('27.0', 1));
        boxUid = created?.[0] ?? null;
        if (boxUid != null) {
            for (const slotIndex of [21, 20, 22, 23, 19, 18, 17]) {
                const moved = await page.evaluate(([u, s]) => window.__neoPort.debugMoveItemToSlot(u, s), [boxUid, slotIndex]);
                if (moved?.ok) break;
            }
        }
    }
    await page.evaluate(() => window.__neoPort.debugRemoveByDefId('86.1', { scope: 'ground', count: 999 }));
    const stock = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('86.1', 2).placed ?? []);
    if (stock.length >= 2) await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [stock[1], stock[0]]);
    const beforeState = await state(page);
    const beforeMoney = beforeState.world.texts?.money ?? null;
    const beforeInv = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    let buy;
    if (fault === 'purchase-fail') {
        buy = await page.evaluate(([u, box]) => window.__neoPort.debugBarterBuy(u, { type: 'container', containerUid: box, auto: true }, { fault: 'apply-throw', wholeStack: true }), [stock[0], boxUid]);
    } else {
        buy = await page.evaluate(([u, box]) => window.__neoPort.debugBarterBuy(u, { type: 'container', containerUid: box, auto: true }, { wholeStack: true }), [stock[0], boxUid]);
    }
    const afterState = await state(page);
    const afterInv = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    const parseMoney = (text) => text == null ? null : Number(String(text).replace(/[^0-9.-]/g, ''));
    const beforeMoneyNum = parseMoney(beforeMoney);
    const afterMoneyNum = parseMoney(afterState.world?.texts?.money ?? null);
    const uids = buy?.uids ?? (buy?.uid != null ? [buy.uid] : []);
    const owned = uids.length > 0 && uids.every((u) => (afterState.world?.inventory?.items ?? []).some((i) => i.uid === u));
    const moneyOk = Number.isFinite(buy?.price) && buy.price > 0 &&
        Number.isFinite(beforeMoneyNum) && Number.isFinite(afterMoneyNum) &&
        Math.abs((beforeMoneyNum - afterMoneyNum) - buy.price) < 0.011;
    const ok = !!buy?.ok && moneyOk && owned &&
        Array.isArray(beforeInv) && beforeInv.length === 0 && Array.isArray(afterInv) && afterInv.length === 0;
    stats.fixtures.trade = {
        ok, buyOk: buy?.ok ?? false, reason: buy?.reason ?? null, beforeMoney, afterMoney: afterState.world?.texts?.money ?? null,
        price: buy?.price ?? null, uids, owned, moneyOk, invariantsBefore: beforeInv, invariantsAfter: afterInv, stockUid: stock[0] ?? null, boxUid,
    };
    await page.evaluate(() => window.__neoPort.debugRemoveByDefId('86.1', { scope: 'ground', count: 999 }));
    await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }), [home.x, home.y]);
    if (!ok) {
        fail(fault === 'purchase-fail' ? 'purchase-failed-injected' : 'trade-check', JSON.stringify(stats.fixtures.trade));
        return false;
    }
    success('fixture-trade');
    return true;
}
async function fixtureCombat() {
    bump('fixture-combat');
    let s = await state(page);
    if (s.phase !== 'world' || !s.world) { fail('fixture-combat-not-in-world', `phase=${s.phase}`); return false; }
    if (s.world.battle) { await handleCombatIfPresent(); stats.fixtures.combat = { ok: true, reused: true }; return true; }
    const cur = s.world.player.hex;
    const spawned = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(1, x, y, []), [cur.x, cur.y]);
    if (!spawned) { noScenario('fixture-combat', 'spawn failed'); return false; }
    await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 50, 60, 149, 151, 498, 157, 506], asleep: false }), [spawned.id]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r), [spawned.id, lcgSequence(137)]);
    if (eq?.record?.status !== 'committed') { fail('fixture-combat-equipment', eq?.record?.reason ?? 'equipment failed'); return false; }
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    if (created?.record?.status !== 'committed') { fail('fixture-combat-create', created?.record?.reason ?? 'create failed'); return false; }
    const ok = await handleCombatIfPresent();
    const after = await state(page);
    const cleanup = [];
    if (after.world?.battle) {
        const ai = after.world.battle.combatants.find((a) => a.id.startsWith('ai:'));
        if (ai) cleanup.push(await page.evaluate((id) => window.__neoPort.debugCombatTransactionBattleRemove(id), Number(ai.id.slice(3))));
        await page.keyboard.press('Escape');
    }
    const committed = stats.failures.every((f) => !f.kind.startsWith('combat-'));
    stats.fixtures.combat = { ok: committed, created: created.record.status, cleanupStatuses: cleanup.map((r) => r?.record?.status ?? null), failures: stats.failures.filter((f) => f.kind.startsWith('combat-')) };
    if (!committed) { fail('fixture-combat-check', JSON.stringify(stats.fixtures.combat)); return false; }
    success('fixture-combat');
    return true;
}

async function fixtureSaveLoad() {
    bump('fixture-save-load');
    await confirmEncounters();
    const s = await state(page);
    if (s.phase !== 'world') { fail('save-not-in-world', `phase=${s.phase}`); return false; }
    const before = await stateFields(page, [
        'world.turns', 'world.date', 'world.player.hex', 'world.state.activeConditionIds',
        'world.inventory.items', 'world.creatures', 'world.messages.length',
    ]);
    const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
    if (saved?.record?.status !== 'committed') { fail('save-transaction', saved?.record?.reason ?? 'save failed'); return false; }
    const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
    if (!raw) { fail('save-raw-missing', 'no raw save'); return false; }
    const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
    if (loaded?.record?.status !== 'committed') { fail('load-transaction', loaded?.record?.reason ?? 'load failed'); return false; }
    const after = await stateFields(page, [
        'world.turns', 'world.date', 'world.player.hex', 'world.state.activeConditionIds',
        'world.inventory.items', 'world.creatures', 'world.messages.length',
    ]);
    const equal = JSON.stringify(before) === JSON.stringify(after);
    stats.fixtures.saveLoad = { ok: equal, saveStatus: saved.record.status, loadStatus: loaded.record.status, rawBytes: raw.length, keyFieldsEqual: equal };
    if (!equal) { fail('save-load-key-fields', 'key fields changed after round trip'); return false; }
    success('fixture-save-load');
    return true;
}

try {
    const opened = await newPage(env, {
        initScript: `window.__strictUnhandled = [];
window.addEventListener('unhandledrejection', (ev) => window.__strictUnhandled.push(String(ev.reason && ev.reason.stack || ev.reason)));
window.addEventListener('error', (ev) => window.__strictUnhandled.push('error:' + String(ev.message)));`,
    });
    ({ page, context, pageErrors } = opened);
    cdp = await context.newCDPSession(page);
    try {
        const heap = await cdp.send('Runtime.getHeapUsage'); stats.resource.heapStart = heap.usedSize ?? null;
    } catch { /* optional */ }
    await openWorldSeeded(env, page, seed);
    await confirmEncounters();
    if (fixturesEnabled) {
        await fixtureMedical();
        await fixtureCraft();
        await fixtureTrade();
        await fixtureCombat();
        await fixtureSaveLoad();
    }
    if (fault === 'world-block') {
        await page.evaluate(() => window.__neoPort.debugForceWorldBlockedForTest('story', '故障注入：世界阻断'));
    }
    let cycle = 0;
    while (cycle < cycles && (!durationMs || performance.now() - started < durationMs)) {
        cycle++;
        const s = await state(page);
        if (s.phase === 'encounter') {
            const n = await confirmEncounters();
            if (n > 0) success('encounter');
            else { expectedReject('encounter', 'no confirmable encounter'); }
            continue;
        }
        if (s.phase === 'gameover') {
            expectedReject('cycle', 'gameover-terminal');
            break;
        }
        if (s.world?.blocked) {
            bump('blocked');
            if (s.world.blocked.kind === 'combat' && s.world.battle) { await handleCombatIfPresent(); continue; }
            fail('world-blocked', `blocked kind=${s.world.blocked.kind} reason=${s.world.blocked.reason ?? ''}`, sceneSummary(s));
            break;
        }
        if (cycle % 2 === 1) await naturalMove();
        else await naturalEndTurn();
        if (!quiet) {
            const elapsed = Math.round((performance.now() - started) / 1000);
            process.stdout.write(`[soak-strict] ${elapsed}s cycle=${cycle} attempts=${stats.attempts} successes=${stats.successes} expectedReject=${stats.expectedRejections} noScenario=${stats.noScenario} failures=${stats.failures.length} netTurns=${stats.netTurns} netMoves=${stats.netMoves}\n`);
        }
    }
    const unhandled = await page.evaluate(() => window.__strictUnhandled ?? []);
    stats.unhandled = unhandled;
    stats.pageErrors = [...pageErrors];
    try {
        const heap = await cdp.send('Runtime.getHeapUsage'); stats.resource.heapEnd = heap.usedSize ?? null;
    } catch { /* optional */ }
    for (const name of ['window', 'document', 'canvas']) {
        try {
            const expr = name === 'canvas' ? "document.getElementById('game')" : name;
            const result = await cdp.send('Runtime.evaluate', { expression: expr });
            if (!result.result?.objectId) continue;
            const listeners = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.result.objectId });
            stats.resource[`listeners${name[0].toUpperCase()}${name.slice(1)}`] = listeners.listeners.length;
        } catch { /* optional */ }
    }
} catch (error) {
    fail('soak-exception', error instanceof Error ? error.stack ?? error.message : String(error));
} finally {
    try { await context?.close(); } catch { /* ignore */ }
    try { await env.close(); } catch { /* ignore */ }
}

if (stats.pageErrors.length) fail('page-errors', JSON.stringify(stats.pageErrors.slice(0, 3)));
if (stats.unhandled.length) fail('unhandled-rejections', JSON.stringify(stats.unhandled.slice(0, 3)));
if (fault) {
    const injectedDetected = stats.failures.some((f) => {
        if (fault === 'purchase-fail') return f.kind === 'purchase-failed-injected' || f.kind === 'trade-check';
        if (fault === 'button-no-response') return f.kind === 'button-no-response' || f.kind === 'endTurn-not-advanced';
        if (fault === 'world-block') return f.kind === 'world-blocked';
        return true;
    });
    if (!injectedDetected) fail('fault-not-detected', `injected fault ${fault} was not detected`);
} else {
    if (stats.netTurns < minTurns) fail('net-turns-below-min', `netTurns=${stats.netTurns} < ${minTurns}`);
    if (stats.netMoves < minMoves) fail('net-moves-below-min', `netMoves=${stats.netMoves} < ${minMoves}`);
    if (stats.attempts === 0) fail('no-attempts', 'strict soak performed no actions');
    if (fixturesEnabled) {
        for (const key of ['medical', 'craft', 'trade', 'combat', 'saveLoad']) {
            if (!stats.fixtures[key]?.ok) fail(`fixture-missing-or-failed:${key}`, JSON.stringify(stats.fixtures[key] ?? null));
        }
    }
}
stats.durationMs = Math.round(performance.now() - started);
stats.ok = stats.failures.length === 0;
stats.recoveries = 0;
stats.naturalFlow = true;
if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(stats, null, 2), 'utf8');
}
process.stdout.write(JSON.stringify({
    mode: stats.mode, ok: stats.ok, fault, seed, durationMs: stats.durationMs, attempts: stats.attempts,
    successes: stats.successes, expectedRejections: stats.expectedRejections, noScenario: stats.noScenario,
    recoveries: stats.recoveries, failures: stats.failures.length, netTurns: stats.netTurns, netMoves: stats.netMoves,
    fixtures: Object.fromEntries(Object.entries(stats.fixtures).map(([k, v]) => [k, v?.ok ?? false])),
    failureKinds: stats.failures.map((f) => f.kind), out: outPath,
}) + '\n');
process.exit(stats.ok ? 0 : 1);
