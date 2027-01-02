import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { launch, newPage, state } from '../test/helpers.mjs';
import { lcgSequence } from '../test/r4-helpers.mjs';
import { openWorldSeeded, clickWorldButton as r3ClickWorldButton } from '../test/r3-helpers.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const m = arg.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [arg.replace(/^--/, ''), 'true'];
}));
const minutes = Number(args.minutes ?? 30);
const seconds = args.seconds != null ? Number(args.seconds) : null;
const durationMs = seconds != null ? seconds * 1000 : minutes * 60 * 1000;
const runs = Number(args.runs ?? 1);
const baseSeed = Number(args.seed ?? 8500);
const outPath = args.out ? resolve(String(args.out)) : null;
const quiet = args.quiet === 'true';
if (args.mode === 'strict') {
    const strictArgs = process.argv.slice(2).filter((a) => !a.startsWith('--mode='));
    const strictScript = fileURLToPath(new URL('./v2/soak-strict.mjs', import.meta.url));
    const res = spawnSync(process.execPath, [strictScript, ...strictArgs], { stdio: 'inherit' });
    process.exit(res.status ?? 1);
}
const recoveryMode = args.mode ?? 'recovery';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const highRolls = (n = 400) => Array.from({ length: n }, () => 0.9);
const dateHours = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

async function clientOf(page, lx, ly) {
    return page.evaluate(([x, y]) => {
        const r = document.getElementById('game').getBoundingClientRect();
        return { x: r.left + (x * r.width) / 1360, y: r.top + (y * r.height) / 768 };
    }, [lx, ly]);
}

async function clickLogical(page, lx, ly, opts) {
    const p = await clientOf(page, lx, ly);
    await page.mouse.click(p.x, p.y, opts);
}

async function clickWorldButton(page, key) {
    try {
        await r3ClickWorldButton(page, key);
        await sleep(90);
        return true;
    } catch {
        return false;
    }
}

async function confirmEncounters(page, limit = 12) {
    for (let i = 0; i < limit; i++) {
        if (process.argv.includes('--trace=true')) process.stdout.write(`[soak trace] confirm iter=${i} before-state\n`);
        const s = await state(page);
        if (process.argv.includes('--trace=true')) process.stdout.write(`[soak trace] confirm iter=${i} encounter=${s.encounter?.encounterId ?? null} on=${s.encounter?.button?.on ?? null}\n`);
        if (!s.encounter) return;
        const b = s.encounter.button;
        if (!b) return;
        await clickLogical(page, b.x + b.width / 2, b.y + b.height / 2);
        await sleep(120);
        if (process.argv.includes('--trace=true')) process.stdout.write(`[soak trace] confirm iter=${i} clicked, before-state2\n`);
        const s2 = await state(page);
        if (process.argv.includes('--trace=true')) process.stdout.write(`[soak trace] confirm iter=${i} encounter2=${s2.encounter?.encounterId ?? null}\n`);
        if (!s2.encounter || s2.encounter.encounterId !== s.encounter.encounterId) continue;
        const item = Object.values(s2.encounter.boxes ?? {}).flatMap((box) => box?.items ?? [])
            .find((it) => it.width > 0 && it.height > 0);
        if (!item) continue;
        await clickLogical(page, item.x + item.width / 2, item.y + item.height / 2);
        await sleep(100);
        const s3 = await state(page);
        const b3 = s3.encounter?.button;
        if (!b3) continue;
        await clickLogical(page, b3.x + b3.width / 2, b3.y + b3.height / 2);
        await sleep(120);
    }
}

async function listenerCounts(cdp) {
    const counts = {};
    for (const [name, expression] of [['window', 'window'], ['document', 'document'], ['canvas', "document.getElementById('game')"]]) {
        try {
            const result = await cdp.send('Runtime.evaluate', { expression });
            if (!result.result?.objectId) continue;
            const listeners = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.result.objectId });
            counts[name] = listeners.listeners.length;
        } catch {
            counts[name] = null;
        }
    }
    return counts;
}

async function heapBytes(cdp) {
    try {
        const usage = await cdp.send('Runtime.getHeapUsage');
        return usage.usedSize ?? null;
    } catch {
        return null;
    }
}

async function worldSummary(page) {
    const st = await state(page);
    const w = st.world;
    if (!w) return { phase: st.phase, error: st.error };
    const res = await page.evaluate(() => window.__neoPort.resources?.() ?? null);
    return {
        phase: st.phase,
        date: w.date,
        turns: w.turns,
        hex: w.player.hex,
        money: w.texts?.money ?? null,
        ap: w.player.ap?.left ?? null,
        conditions: (w.state?.activeConditionIds ?? []).slice(),
        inventoryItems: w.inventory?.items?.length ?? null,
        topInventoryDefs: (() => { const m = new Map(); for (const it of w.inventory?.items ?? []) m.set(it.defId, (m.get(it.defId) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8); })(),
        groundItems: Object.values(w.groundByHex ?? {}).reduce((sum, list) => sum + list.length, 0),
        creatures: w.creatures?.length ?? 0,
        battle: w.battle ? { tile: w.battle.tile, combatants: w.battle.combatants?.length ?? null } : null,
        battleEntry: w.battleEntry ?? null,
        blocked: w.blocked?.kind ?? null,
        pendingEncounters: w.pendingEncounters?.length ?? 0,
        pendingWorldEncounter: w.pendingWorldEncounter ?? null,
        messages: w.messages?.length ?? 0,
        rngCursor: await page.evaluate(() => window.__seedCalls ?? null),
        resources: res ? {
            soundsCached: res.counts?.sounds?.cached ?? null,
            soundsLoaded: res.counts?.sounds?.loaded ?? null,
            soundsActive: res.counts?.sounds?.active ?? null,
            soundsEvicted: res.counts?.sounds?.evicted ?? null,
            rawLoaded: res.counts?.raw?.loaded ?? null,
            rawReleased: res.counts?.raw?.released ?? null,
            rawFailed: res.counts?.raw?.failed ?? null,
            texturesCached: res.counts?.textures?.cached ?? null,
            played: res.audio?.played?.length ?? null,
            diagnostics: Array.isArray(res.diagnostics) ? res.diagnostics.length : null,
        } : null,
    };
}

async function runSoak(env, runIndex) {
    const seed = baseSeed + runIndex * 101;
    const startedAt = Date.now();
    const startedPerf = performance.now();
    const { context, page, pageErrors } = await newPage(env, `
        window.__soakUnhandled = [];
        window.addEventListener('unhandledrejection', (ev) => {
            window.__soakUnhandled.push(String(ev.reason && ev.reason.stack || ev.reason));
        });
        window.addEventListener('error', (ev) => {
            window.__soakUnhandled.push('error:' + String(ev.message));
        });
    `);
    const cdp = await context.newCDPSession(page);
    const actionCounts = {};
    const actionErrors = [];
    const skipped = [];
    const heapSamples = [];
    const listenerSamples = [];
    const objectSamples = [];
    let events = 0;
    let saveDigest = null;
    let saveBytes = null;
    let lastGoodSaveRaw = null;
    let cycles = 0;
    let lastProgress = 0;

    const trace = (msg) => { if (args.trace === 'true') process.stdout.write(`[soak trace] ${msg}\n`); };
    const record = (name, ok, detail = '') => {
        actionCounts[name] = (actionCounts[name] ?? 0) + 1;
        events++;
        if (!ok) actionErrors.push({ at: Date.now() - startedAt, action: name, detail: String(detail).slice(0, 300) });
    };
    const clearGroundFixtures = async (...defIds) => {
        for (const id of defIds) {
            try {
                await page.evaluate((d) => window.__neoPort.debugRemoveByDefId(d, { scope: 'ground', count: 999 }), id);
            } catch { /* fixture cleanup is best-effort */ }
        }
    };
    const ensurePlayerConditions = async (w, ids) => {
        const active = new Set(w?.state?.activeConditionIds ?? []);
        for (const id of ids) {
            if (!active.has(id)) await page.evaluate((c) => window.__neoPort.debugWorldAddCondition(c), id);
        }
    };
    const clearExitCooldown = async (w) => {
        if ((w?.state?.activeConditionIds ?? []).includes(500)) {
            await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(500));
        }
        for (const c of w?.creatures ?? []) {
            if ((c.conditions ?? []).includes(500)) {
                await page.evaluate(([id, list]) => window.__neoPort.debugCreaturePatch(id, { conditions: list }),
                    [c.id, c.conditions.filter((x) => x !== 500)]);
            }
        }
    };
    const hasFreeRing1 = (w) => {
        const occupied = new Set((w?.creatures ?? []).map((c) => `${c.col},${c.row}`));
        const current = `${w?.player?.hex?.x},${w?.player?.hex?.y}`;
        return (w?.ring1 ?? []).some((t) => t.passable && !t.barterTile
            && !occupied.has(`${t.col},${t.row}`) && `${t.col},${t.row}` !== current);
    };
    const relocateIfCrowded = async (w) => {
        const current = `${w?.player?.hex?.x},${w?.player?.hex?.y}`;
        const occupants = new Set((w?.creatures ?? []).map((c) => `${c.col},${c.row}`));
        if (!occupants.has(current) && hasFreeRing1(w)) return w;
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const candidates = (audit?.tiles ?? []).filter((t) => t.passable && !t.barterTile
            && !occupants.has(`${t.col},${t.row}`));
        for (const pick of candidates.slice(0, 60)) {
            await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }),
                [pick.col, pick.row]);
            await sleep(50);
            const moved = (await state(page)).world;
            if (moved && hasFreeRing1(moved)) return moved;
        }
        return (await state(page)).world;
    };

    const actions = [
        async function moveExplore() {
            await confirmEncounters(page);
            const st = await state(page);
            if (st.phase !== 'world' || !st.world) return record('move', false, 'not in world');
            let w = st.world;
            let tile = (w.ring1 ?? []).find((t) => t.passable && !t.barterTile
                && !(t.col === w.player.hex.x && t.row === w.player.hex.y)
                && !(w.creatures ?? []).some((c) => c.col === t.col && c.row === t.row));
            if (!tile) {
                w = await relocateIfCrowded(w);
                tile = (w.ring1 ?? []).find((t) => t.passable && !t.barterTile
                    && !(t.col === w.player.hex.x && t.row === w.player.hex.y)
                    && !(w.creatures ?? []).some((c) => c.col === t.col && c.row === t.row));
            }
            if (!tile) return record('move', false, `no tile at ${w.player.hex.x},${w.player.hex.y} ring1=${w.ring1?.length ?? 0} creatures=${w.creatures?.length ?? 0}`);
            await clickLogical(page, tile.screenX + 50, tile.screenY + 38);
            await sleep(90);
            const after = await state(page);
            if (after.encounter) await confirmEncounters(page);
            const final = await state(page);
            const lastMove = final.world?.lastMove;
            const movedOk = !!lastMove && ['moved', 'rejected', 'blocked', 'ignored'].includes(lastMove.result);
            record('move', movedOk, JSON.stringify(lastMove ?? null).slice(0, 240));
        },
        async function endTurn() {
            await confirmEncounters(page);
            const before = await state(page);
            await clickWorldButton(page, 'wait');
            await sleep(120);
            await confirmEncounters(page);
            const after = await state(page);
            if (!after.world) {
                record('turn', false, `world lost phase=${after.phase}`);
                return;
            }
            const advanced = after.world.turns > (before.world?.turns ?? 0);
            const timeAdvanced = dateHours(after.world.date) > dateHours(before.world.date);
            const expectedBlock = !!after.world.blocked && after.world.blocked.kind !== 'combat';
            if (advanced && timeAdvanced) record('turn', true, `turns=${after.world.turns}`);
            else if (expectedBlock) record('turn', true, `expected-block:${after.world.blocked.kind}`);
            else record('turn', false, `turns ${before.world?.turns} -> ${after.world.turns} timeAdvanced=${timeAdvanced}`);
        },
        async function scavenge() {
            trace('scavenge:start');
            await confirmEncounters(page);
            trace('scavenge:after-confirm');
            let st = await state(page);
            trace('scavenge:after-state');
            if (st.phase !== 'world' || !st.world) return record('scavenge', false, 'not in world');
            let w = st.world;
            if (!w.canScavenge) {
                const candidates = [...(w.ring1 ?? []), ...(w.ring2 ?? [])]
                    .filter((t) => t.passable && !t.barterTile)
                    .slice(0, 12);
                for (const tile of candidates) {
                    trace(`scavenge:teleport ${tile.col},${tile.row}`);
                    await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }), [tile.col, tile.row]);
                    await sleep(40);
                    trace('scavenge:before-state-after-teleport');
                    st = await state(page);
                    trace('scavenge:after-state-after-teleport');
                    if (st.world?.canScavenge) break;
                }
                w = st.world;
                if (!w?.canScavenge) {
                    skipped.push('scavenge:no-site');
                    return;
                }
            }
            trace('scavenge:before-key-e');
            await page.keyboard.press('e');
            await sleep(120);
            trace('scavenge:before-state-open');
            w = (await state(page)).world;
            trace('scavenge:after-state-open');
            if (!w?.scavengeUI?.open) return record('scavenge', false, 'panel not open');
            const b = w.scavengeUI.buttons?.confirm;
            if (!b) return record('scavenge', false, 'no confirm button');
            trace('scavenge:before-confirm-click');
            await clickLogical(page, b.x + b.width / 2, b.y + b.height / 2);
            trace('scavenge:after-confirm-click');
            await sleep(150);
            trace('scavenge:before-state-after-confirm');
            if ((await state(page)).encounter) await confirmEncounters(page);
            trace('scavenge:before-state2');
            const st2 = await state(page);
            trace('scavenge:after-state2');
            if (st2.world?.scavengeUI?.open) await page.keyboard.press('Escape');
            await sleep(80);
            record('scavenge', true);
        },
        async function inventory() {
            await confirmEncounters(page);
            const opened = await clickWorldButton(page, 'items');
            if (!opened) return record('inventory', false, 'items button hidden');
            await sleep(220);
            const st = await state(page);
            const item = st.world?.inventoryUI?.items?.find((i) => i.source === 'slot' && i.hitW > 0);
            if (item) {
                await clickLogical(page, item.hitX + item.hitW / 2, item.hitY + item.hitH / 2, { clickCount: 2, delay: 40 });
                await sleep(140);
            }
            await page.keyboard.press('Escape');
            await sleep(80);
            record('inventory', true);
        },
        async function medical() {
            await confirmEncounters(page);
            await clearGroundFixtures('4.2');
            const before = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
            const spawned = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('4.2', 1));
            const uid = spawned?.placed?.[0];
            if (uid == null) return record('medical', false, 'bandage spawn failed');
            await page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(102, { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.1, pain: 0.2, staunched: false }));
            const dressed = await page.evaluate(([u]) => window.__neoPort.debugDressWound(u, 102), [uid]);
            const undressed = await page.evaluate(([u]) => window.__neoPort.debugUndressWoundToGround(u), [uid]);
            await clearGroundFixtures('4.2');
            const after = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
            if (!Array.isArray(before) || !Array.isArray(after) || after.length > 0) {
                return record('medical', false, 'invariants: ' + JSON.stringify(after));
            }
            record('medical', true, JSON.stringify({ dressed: dressed?.ok ?? null, undressed: undressed?.ok ?? null }));
        },
        async function crafting() {
            await confirmEncounters(page);
            await clearGroundFixtures('18.0', '39.0');
            await page.evaluate(() => {
                window.__neoPort.debugSpawnFullItem('18.0', true);
                window.__neoPort.debugSpawnGroundItem('39.0', 1);
                window.__neoPort.debugLearnRecipe(21);
            });
            if (!(await clickWorldButton(page, 'craft'))) return record('craft', false, 'craft button hidden');
            await sleep(120);
            const q = await page.evaluate(() => window.__neoPort.debugCraftQuick(21));
            if (!q?.ok) {
                await page.keyboard.press('Escape');
                return record('craft', false, JSON.stringify(q));
            }
            await sleep(60);
            const w = (await state(page)).world;
            const btn = w?.craftUI?.buttonsUI?.confirm;
            if (btn?.visible) {
                await clickLogical(page, btn.x + btn.w / 2, btn.y + btn.h / 2);
                await sleep(140);
            }
            await page.keyboard.press('Escape');
            await sleep(60);
            await clearGroundFixtures('18.0', '39.0', '28.2');
            await page.evaluate(() => window.__neoPort.debugRemoveByDefId('28.2', { scope: 'player', count: 999 }));
            record('craft', true);
        },
        async function barter() {
            await confirmEncounters(page);
            const st = await state(page);
            if (st.phase !== 'world') return record('barter', false, 'not in world');
            const home = st.world.player.hex;
            await page.evaluate(() => window.__neoPort.debugTeleportPlayerForTest(57, 194, { updateVisibility: true }));
            await page.evaluate(() => window.__neoPort.debugSetMoney(1000));
            let w = (await state(page)).world;
            let boxUid = w.inventory.items.find((i) => i.defId === '27.0')?.uid ?? null;
            if (boxUid == null) {
                for (const slotIndex of [21, 20, 22, 23, 19, 18, 17]) {
                    const created = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('27.0', 1)))[0];
                    const moved = await page.evaluate(([u, s]) => window.__neoPort.debugMoveItemToSlot(u, s), [created, slotIndex]);
                    if (moved?.ok) { boxUid = created; break; }
                    await page.evaluate((u) => window.__neoPort.debugConsumeInstance(u), created);
                }
            }
            let buy = { ok: false, reason: 'no free box slot' };
            if (boxUid != null) {
                await clearGroundFixtures('86.1');
                const stock = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('86.1', 2).placed ?? []);
                if (stock.length >= 2) {
                    await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [stock[1], stock[0]]);
                }
                if (stock.length > 0) {
                    buy = await page.evaluate(([u, box]) => window.__neoPort.debugBarterBuy(u, {
                        type: 'container', containerUid: box, auto: true,
                    }, { wholeStack: true }), [stock[0], boxUid]);
                    if (buy?.ok) {
                        await page.evaluate(() => window.__neoPort.debugRemoveByDefId('86.1', { scope: 'player', count: 999 }));
                    }
                    await clearGroundFixtures('86.1');
                }
            }
            await clickWorldButton(page, 'items');
            await sleep(160);
            await page.keyboard.press('Escape');
            await sleep(60);
            await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }), [home.x, home.y]);
            await sleep(80);
            await clearGroundFixtures('86.1');
            await page.evaluate(() => window.__neoPort.debugRemoveByDefId('86.1', { scope: 'player', count: 999 }));
            record('barter', true, JSON.stringify({ ok: buy?.ok ?? false, reason: buy?.reason ?? '' }));
        },
        async function combat() {
            await confirmEncounters(page);
            let st = await state(page);
            if (st.phase !== 'world' || !st.world) return record('combat', false, 'not in world');
            let w = st.world;
            if (w.battle || w.blocked?.kind === 'combat') {
                let guard = 0;
                while (guard++ < 4) {
                    const current = (await state(page)).world;
                    if (!current?.battle) break;
                    const ai = current.battle.combatants.find((a) => a.id.startsWith('ai:'));
                    if (!ai) break;
                    const removed = await page.evaluate((id) => window.__neoPort.debugCombatTransactionBattleRemove(id), Number(ai.id.slice(3)));
                    if (removed?.record?.status !== 'committed') {
                        await page.keyboard.press('Escape');
                        return record('combat', false, 'stale battle cleanup failed: ' + (removed?.record?.reason ?? ''));
                    }
                    await sleep(60);
                }
                await page.keyboard.press('Escape');
                await sleep(60);
                st = await state(page);
                w = st.world;
            }
            await clearExitCooldown(w);
            st = await state(page);
            w = st.world;
            if (w.pendingWorldEncounter || w.blocked) {
                await confirmEncounters(page);
                st = await state(page);
                w = st.world;
            }
            if (w.pendingWorldEncounter || w.blocked) {
                skipped.push(`combat:blocked-${w.blocked?.kind ?? 'pending'}:${w.blocked?.reason ?? w.pendingWorldEncounter?.currentId ?? ''}`);
                return;
            }
            let fixture = (w.creatures ?? []).find((c) => c.templateId === 1) ?? null;
            if (!fixture) {
                const tile = [...(w.ring1 ?? []), ...(w.ring2 ?? [])].find((t) => t.passable && !t.barterTile
                    && !(w.creatures ?? []).some((c) => c.col === t.col && c.row === t.row));
                if (!tile) {
                    skipped.push('combat:no-spawn-tile');
                    return;
                }
                fixture = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [tile.col, tile.row]);
                if (!fixture) return record('combat', false, 'spawn failed');
            }
            if (!fixture.equipment) {
                const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
                    [fixture.id, lcgSequence(137 + fixture.id)]);
                if (eq?.record?.status !== 'committed') return record('combat', false, 'AI equipment failed: ' + (eq?.record?.reason ?? ''));
            }
            await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, faction: 1, asleep: false }),
                [fixture.id, [25, 151, 498, 137, 143, 147, 506]]);
            await ensurePlayerConditions(w, [25, 151, 137, 143, 147]);
            if (w.player.hex.x !== fixture.col || w.player.hex.y !== fixture.row) {
                await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }),
                    [fixture.col, fixture.row]);
                await sleep(60);
                st = await state(page);
                w = st.world;
                await ensurePlayerConditions(w, [25, 151, 137, 143, 147]);
            }
            const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
            if (created?.record?.status !== 'committed') {
                const ds = await state(page);
                return record('combat', false, 'battle create failed: ' + (created?.record?.reason ?? '')
                    + ` [phase=${ds.phase} encounter=${ds.encounter?.encounterId ?? null} pending=${ds.world?.pendingWorldEncounter?.currentId ?? null} blocked=${ds.world?.blocked?.kind ?? null}]`);
            }
            await sleep(80);
            w = (await state(page)).world;
            if (!w?.battlePanel?.open) {
                if (!(await clickWorldButton(page, 'encounter'))) return record('combat', false, 'panel button hidden');
                await sleep(100);
                w = (await state(page)).world;
            }
            let guard = 0;
            while (guard++ < 4) {
                const current = (await state(page)).world;
                if (!current?.battle) break;
                const ai = current.battle.combatants.find((a) => a.id.startsWith('ai:'));
                if (!ai) break;
                const removed = await page.evaluate((id) => window.__neoPort.debugCombatTransactionBattleRemove(id), Number(ai.id.slice(3)));
                if (removed?.record?.status !== 'committed') {
                    await page.keyboard.press('Escape');
                    return record('combat', false, 'battle remove failed: ' + (removed?.record?.reason ?? ''));
                }
                await sleep(60);
            }
            const after = (await state(page)).world;
            if (after?.battle) {
                await page.keyboard.press('Escape');
                return record('combat', false, 'battle still open after remove: ' + (after.battle.combatants ?? []).map((a) => a.id).join(','));
            }
            const closeBtn = after?.battlePanel?.buttons?.find((b) => b.key === 'close');
            if (after?.battlePanel?.open && closeBtn) {
                await clickLogical(page, closeBtn.x + closeBtn.width / 2, closeBtn.y + closeBtn.height / 2);
                await sleep(80);
            }
            await page.keyboard.press('Escape');
            await sleep(60);
            await clearExitCooldown((await state(page)).world);
            record('combat', true);
        },
        async function saveLoad() {
            await confirmEncounters(page);
            let saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
            for (let i = 0; i < 4 && saved?.record?.status !== 'committed'; i++) {
                await confirmEncounters(page);
                const st = await state(page);
                if (st.encounter) { await confirmEncounters(page); continue; }
                if (st.world?.pendingEncounters?.length || st.world?.pendingWorldEncounter || st.world?.blocked) {
                    await clickWorldButton(page, 'wait');
                    await sleep(120);
                    await confirmEncounters(page);
                    saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
                    continue;
                }
                break;
            }
            if (saved?.record?.status !== 'committed') {
                const diag = await state(page);
                skipped.push('save:' + (saved?.record?.reason ?? 'no save')
                    + ` [phase=${diag.phase} encounter=${diag.encounter?.encounterId ?? null} on=${diag.encounter?.button?.on ?? null} pending=${diag.world?.pendingWorldEncounter?.currentId ?? null}]`);
                return;
            }
            const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
            lastGoodSaveRaw = raw;
            saveBytes = raw.length;
            saveDigest = createHash('sha256').update(raw).digest('hex');
            const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            if (load?.record?.status !== 'committed') return record('load', false, load?.record?.reason ?? 'load failed');
            record('save', true);
            record('load', true);
        },
    ];

    let initialTurns = 0;
    try {
        const openedWorld = await openWorldSeeded(env, page, seed);
        initialTurns = openedWorld?.turns ?? 0;
        const actionFilter = args.filter ? String(args.filter).split(',') : null;
        const runActions = actionFilter ? actions.filter((a) => actionFilter.includes(a.name)) : actions;
        if (runActions.length === 0) throw Error('soak action filter matched no actions');
        while (performance.now() - startedPerf < durationMs) {
            cycles++;
            const pre = await state(page);
            if (pre.world?.blocked && pre.world.blocked.kind !== 'combat' && lastGoodSaveRaw) {
                const recovered = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), lastGoodSaveRaw);
                if (recovered?.record?.status === 'committed') {
                    skipped.push('recover:blocked-load');
                    await confirmEncounters(page);
                }
            }
            const idx = (cycles - 1) % runActions.length;
            const name = runActions[idx].name;
            const slowTimer = setTimeout(() => {
                process.stdout.write(`[soak ${runIndex}] slow action cycle=${cycles} action=${name} >15s\n`);
            }, 15000);
            try {
                await runActions[idx]();
            } catch (error) {
                actionErrors.push({ at: Date.now() - startedAt, action: name, detail: String(error?.stack ?? error).slice(0, 400) });
            } finally {
                clearTimeout(slowTimer);
            }
            await confirmEncounters(page);
            const invariants = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
            if (Array.isArray(invariants) && invariants.length > 0) {
                actionErrors.push({ at: Date.now() - startedAt, action: 'invariants-after:' + name, detail: JSON.stringify(invariants).slice(0, 300) });
            }
            if (cycles % 2 === 0) {
                const heap = await heapBytes(cdp);
                if (heap != null) heapSamples.push({ at: Math.round(performance.now() - startedPerf), bytes: heap });
            }
            if (cycles % 10 === 0) {
                listenerSamples.push({ at: Math.round(performance.now() - startedPerf), counts: await listenerCounts(cdp) });
                const st = await state(page);
                objectSamples.push({
                    at: Math.round(performance.now() - startedPerf),
                    messages: st.world?.messages?.length ?? null,
                    inventory: st.world?.inventory?.items?.length ?? null,
                    creatures: st.world?.creatures?.length ?? 0,
                    transactions: st.world?.battleTransactions?.length ?? null,
                });
            }
            if (!quiet && performance.now() - lastProgress > 15000) {
                lastProgress = performance.now();
                const elapsed = Math.round((performance.now() - startedPerf) / 1000);
                const lastErr = actionErrors.at(-1);
                const errText = lastErr ? ` last=${lastErr.action}:${String(lastErr.detail).slice(0, 90)}` : '';
                process.stdout.write(`[soak ${runIndex}] ${elapsed}s cycles=${cycles} events=${events} errors=${actionErrors.length}${errText}\n`);
            }
        }
        const summary = await worldSummary(page);
        const unhandled = await page.evaluate(() => window.__soakUnhandled ?? []);
        const finalHeap = await heapBytes(cdp);
        const finalListeners = await listenerCounts(cdp);
        const firstHeap = heapSamples[0]?.bytes ?? null;
        const lastHeap = heapSamples.at(-1)?.bytes ?? finalHeap;
        const finalTurns = summary.turns ?? initialTurns;
        const netTurns = Math.max(0, finalTurns - initialTurns);
        const recoverySkipped = skipped.filter((x) => x.startsWith('recover'));
        const expectedRejectSkipped = skipped.filter((x) => !x.startsWith('recover') && (x.startsWith('combat:blocked') || x.startsWith('save:')));
        const result = {
            run: runIndex,
            seed,
            mode: recoveryMode,
            startedAt: new Date(startedAt).toISOString(),
            stats: {
                attempts: events,
                successes: Math.max(0, events - actionErrors.length),
                expectedRejections: expectedRejectSkipped.length,
                noScenario: skipped.length - recoverySkipped.length - expectedRejectSkipped.length,
                recoveries: recoverySkipped.length,
                failures: actionErrors.length + pageErrors.length + unhandled.length,
                netTurns,
                initialTurns,
                finalTurns,
            },
            durationSeconds: Number(((performance.now() - startedPerf) / 1000).toFixed(2)),
            cycles,
            events,
            actionCounts,
            actionErrors,
            skipped,
            pageErrors: [...pageErrors],
            unhandledRejections: unhandled,
            rngCursor: summary.rngCursor,
            saveBytes,
            saveDigest,
            finalWorld: summary,
            heap: {
                samples: heapSamples.length,
                firstBytes: firstHeap,
                lastBytes: lastHeap,
                minBytes: heapSamples.length ? Math.min(...heapSamples.map((s) => s.bytes)) : null,
                maxBytes: heapSamples.length ? Math.max(...heapSamples.map((s) => s.bytes)) : null,
                growthBytes: firstHeap != null && lastHeap != null ? lastHeap - firstHeap : null,
                series: heapSamples,
            },
            listeners: { first: listenerSamples[0]?.counts ?? null, last: finalListeners, series: listenerSamples },
            objects: objectSamples,
        };
        return result;
    } finally {
        await context.close();
    }
}

const env = await launch();
const results = [];
try {
    for (let i = 0; i < runs; i++) {
        results.push(await runSoak(env, i));
    }
} finally {
    await env.close();
}
if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify({ durationMs, runs: results.length, results }, null, 2));
}
for (const r of results) {
    process.stdout.write(JSON.stringify({
        run: r.run, seed: r.seed, mode: r.mode, durationSeconds: r.durationSeconds, cycles: r.cycles, events: r.events,
        stats: r.stats, actionCounts: r.actionCounts, actionErrors: r.actionErrors.length, skipped: r.skipped.length, pageErrors: r.pageErrors.length,
        unhandledRejections: r.unhandledRejections.length, rngCursor: r.rngCursor, saveDigest: r.saveDigest,
        saveBytes: r.saveBytes, heapGrowthBytes: r.heap.growthBytes, listenersFirst: r.listeners.first,
        listenersLast: r.listeners.last, finalWorld: r.finalWorld,
    }) + '\n');
}

if (results.some((r) => r.actionErrors.length > 0 || r.pageErrors.length > 0 || r.unhandledRejections.length > 0)) {
    process.exitCode = 1;
}
