import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createEngine, createParityEngine, installMemoryStorage, loadEngineModules, makeLcg, deterministicPageSeed, setActiveRandom } from './engine-harness.mjs';
import { readXmlTables, fakeDataHandler } from '../../test-fast/unit/xml-rows.mjs';

process.env.PIXI_TEST_LEGACY = process.env.PIXI_TEST_LEGACY ?? '0';
const here = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(here, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const only = args.only ? String(args.only).split(',').map((s) => s.trim().toUpperCase()) : null;
const want = (name) => !only || only.includes(name);
const outPath = args.out ? resolve(String(args.out)) : resolve(process.env.PIXI_V2_RESULTS_DIR ?? resolve(projectRoot, 'test-results/v2'), 'r8-latest.json');
const started = performance.now();
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const report = {
    schema: 'pixi-v2-r8-v1',
    generatedAt: new Date().toISOString(),
    baseline: { ok: true, checks: [] },
    product: { ok: true, cases: {} },
    environment: { node: process.version, platform: process.platform, arch: process.arch },
    summary: null,
};
async function baseCheck(name, fn) {
    try {
        const detail = await fn();
        report.baseline.checks.push({ name, ok: true, detail: detail ?? null });
        process.stdout.write(`[r8] BASELINE PASS ${name}\n`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        report.baseline.checks.push({ name, ok: false, error: message });
        report.baseline.ok = false;
        process.stdout.write(`[r8] BASELINE FAIL ${name}: ${message}\n`);
    }
}
function caseResult(name, ok, failures, detail) {
    report.product.cases[name] = { ok, failures, detail };
    if (!ok) report.product.ok = false;
    process.stdout.write(`[r8] PRODUCT ${name} ${ok ? 'PASS' : 'FAIL'}${failures.length ? ': ' + failures.map((f) => f.reason ?? f).slice(0, 3).join(' | ') : ''}\n`);
}

const fixturesDir = resolve(here, 'r8');
const metadata = JSON.parse(readFileSync(resolve(fixturesDir, 'metadata.json'), 'utf8'));
const fixtures = ['0ai', '1ai', '2ai'].map((label) => ({
    label, file: resolve(fixturesDir, `v1-${label}.json`),
    raw: readFileSync(resolve(fixturesDir, `v1-${label}.json`), 'utf8'),
}));
const recordedVictory = JSON.parse(readFileSync(resolve(projectRoot, 'test-infra/natural-victory-seed-2026.json'), 'utf8'));

await baseCheck('V1 fixtures come from 60e3be01 with recorded sha256 and missing modern snapshot keys', () => {
    if (metadata.sourceCommit !== '60e3be01') throw Error(`unexpected sourceCommit ${metadata.sourceCommit}`);
    for (const fx of fixtures) {
        const meta = metadata.results.find((r) => r.label === fx.label);
        if (!meta) throw Error(`metadata missing ${fx.label}`);
        if (sha256(fx.raw) !== meta.sha256) throw Error(`sha256 mismatch for ${fx.label}`);
        const obj = JSON.parse(fx.raw).objSG;
        if (obj.portSaveVersion !== 1) throw Error(`${fx.label} version ${obj.portSaveVersion}`);
        for (const key of ['woundAudit', 'battleLastQueue', 'hostileBattleQueueAudit']) {
            if (key in obj.snapshot) throw Error(`${fx.label} unexpectedly has ${key}`);
        }
    }
    return { fixtures: fixtures.map((f) => ({ label: f.label, bytes: f.raw.length, sha256: sha256(f.raw) })) };
});

await baseCheck('current v2 Node save/load baseline works on fresh engine', async () => {
    const ctx = await createEngine({ seed: 2026 });
    const save = ctx.world.runCombatTransactionSave();
    if (save.record.status !== 'committed') throw Error(save.record.reason);
    const raw = globalThis.localStorage.getItem('nsSGv1');
    const load = ctx.world.runCombatTransactionLoad(raw);
    if (load.record.status !== 'committed') throw Error(load.record.reason);
    return { save: save.record.status, load: load.record.status };
});

async function runCaseA() {
    const failures = [];
    const detail = { fixtures: [] };
    const migMod = await import('../../test-fast/unit/.build/save-migration.mjs');
    for (const fx of fixtures) {
        const item = { label: fx.label, checks: {}, failures: [] };
        const obj = JSON.parse(fx.raw).objSG;
        const mig = migMod.migratePortSaveObject(obj);
        item.checks.migrationOk = !!mig.ok;
        if (!mig.ok) {
            const reason = `migration failed: ${mig.reason}`;
            item.failures.push(reason); failures.push({ fixture: fx.label, reason });
        } else {
            const snap = mig.data.snapshot;
            const woundAudit = snap.woundAudit;
            const woundAuditObject = !!woundAudit && typeof woundAudit === 'object' && !Array.isArray(woundAudit) &&
                Number.isInteger(woundAudit.seq) && Array.isArray(woundAudit.log);
            item.checks.woundAuditType = Array.isArray(woundAudit) ? 'array' : typeof woundAudit;
            item.checks.woundAuditObject = woundAuditObject;
            item.checks.battleLastQueuePresent = 'battleLastQueue' in snap;
            item.checks.hostileBattleQueueAuditPresent = 'hostileBattleQueueAudit' in snap;
            if (!woundAuditObject) {
                const reason = `migrated woundAudit is ${JSON.stringify(woundAudit)?.slice(0, 80)} instead of {seq,log}`;
                item.failures.push(reason); failures.push({ fixture: fx.label, reason });
            }
            if (!('battleLastQueue' in snap)) {
                const reason = 'migrated snapshot lacks battleLastQueue default';
                item.failures.push(reason); failures.push({ fixture: fx.label, reason });
            }
            if (!('hostileBattleQueueAudit' in snap)) {
                const reason = 'migrated snapshot lacks hostileBattleQueueAudit default';
                item.failures.push(reason); failures.push({ fixture: fx.label, reason });
            }
        }
        const ctx = await createEngine({ seed: 2026 });
        globalThis.localStorage.setItem('nsSGv1', fx.raw);
        const load = ctx.world.runCombatTransactionLoad(fx.raw);
        item.checks.loadStatus = load.record.status;
        item.checks.loadReason = load.record.reason;
        if (load.record.status !== 'committed') {
            const reason = `real V1 load rolled back: ${load.record.reason}`;
            item.failures.push(reason); failures.push({ fixture: fx.label, reason });
        } else {
            const oldSnap = obj.snapshot;
            const expectedAi = oldSnap.ai?.creatures?.length ?? 0;
            item.checks.aiCount = ctx.world.ai.creatures.length;
            item.checks.turns = ctx.world.turns;
            item.checks.date = { ...ctx.engine.date };
            if (ctx.world.ai.creatures.length !== expectedAi) {
                const reason = `AI count ${ctx.world.ai.creatures.length} != ${expectedAi}`;
                item.failures.push(reason); failures.push({ fixture: fx.label, reason });
            }
            const resave = ctx.world.runCombatTransactionSave();
            item.checks.resaveStatus = resave.record.status;
            if (resave.record.status !== 'committed') {
                const reason = `resave failed: ${resave.record.reason}`;
                item.failures.push(reason); failures.push({ fixture: fx.label, reason });
            } else {
                const raw2 = globalThis.localStorage.getItem('nsSGv1');
                const obj2 = JSON.parse(raw2);
                item.checks.resavedVersion = obj2.portSaveVersion;
                item.checks.migrationMeta = obj2.migration ? { schema: obj2.migration.schema, history: obj2.migration.history } : null;
                if (obj2.portSaveVersion !== 2) {
                    const reason = `resaved portSaveVersion ${obj2.portSaveVersion} != 2`;
                    item.failures.push(reason); failures.push({ fixture: fx.label, reason });
                }
                const ctx2 = await createEngine({ seed: 42 });
                const load2 = ctx2.world.runCombatTransactionLoad(raw2);
                item.checks.refreshLoadStatus = load2.record.status;
                if (load2.record.status !== 'committed') {
                    const reason = `refresh load failed: ${load2.record.reason}`;
                    item.failures.push(reason); failures.push({ fixture: fx.label, reason });
                } else {
                    const keyMatch = ctx2.world.turns === ctx.world.turns &&
                        JSON.stringify(ctx2.engine.date) === JSON.stringify(ctx.engine.date) &&
                        ctx2.world.ai.creatures.length === expectedAi;
                    item.checks.refreshKeyFieldsMatch = keyMatch;
                    if (!keyMatch) {
                        const reason = 'refresh load key fields differ';
                        item.failures.push(reason); failures.push({ fixture: fx.label, reason });
                    }
                }
            }
        }
        const beforeCorrupt = await createEngine({ seed: 2026 });
        const beforeRaw = globalThis.localStorage.getItem('nsSGv1');
        const beforeInv = JSON.stringify(beforeCorrupt.engine.inventorySnapshot());
        const corrupt = JSON.stringify({ objSG: { portSaveVersion: 1, snapshot: { inv: { items: [[1, { defId: 'NO-SUCH-ITEM' }]] } } } });
        const badLoad = beforeCorrupt.world.runCombatTransactionLoad(corrupt);
        item.checks.rollbackStatus = badLoad.record.status;
        item.checks.rollbackReason = badLoad.record.reason;
        item.checks.rollbackUnchanged = JSON.stringify(beforeCorrupt.engine.inventorySnapshot()) === beforeInv &&
            globalThis.localStorage.getItem('nsSGv1') === beforeRaw;
        if (badLoad.record.status === 'committed' || !item.checks.rollbackUnchanged) {
            const reason = `failure rollback broken: status=${badLoad.record.status} unchanged=${item.checks.rollbackUnchanged}`;
            item.failures.push(reason); failures.push({ fixture: fx.label, reason });
        }
        item.ok = item.failures.length === 0;
        detail.fixtures.push(item);
    }
    caseResult('A', failures.length === 0, failures, detail);
}

async function runCaseD() {
    const failures = [];
    const detail = { recorded: { seed: recordedVictory.seed, end: recordedVictory.end, rounds: recordedVictory.rounds, actionLogLength: recordedVictory.actionLog?.length ?? null }, newPath: null };
    if (recordedVictory.end !== 'victory' || recordedVictory.rounds !== 17 || recordedVictory.actionLog?.length !== 17) {
        failures.push({ reason: `recorded old rewind victory fixture changed: end=${recordedVictory.end} rounds=${recordedVictory.rounds}` });
    }
    try {
        installMemoryStorage();
        const mods = await loadEngineModules();
        const skills = ['91.3', '91.8', '91.9', '91.6'];
        const traits = ['96.1'];
        const seed = 2026;
        const pageSeed = deterministicPageSeed('combat-s54-natural-victory.test.mjs', 1);
        const pageRng = makeLcg(pageSeed);
        Math.random = pageRng;
        const engine = new mods.gameState.EncounterEngine(fakeDataHandler(readXmlTables()), { skills, traits, used: 0, limit: 0, left: 0 });
        const queue = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => queue.shift() ?? 0.99;
        const option = engine.availableOptions.find((o) => o.id === '90.1') ?? engine.availableOptions[0];
        engine.confirm([{ id: option.id, desc: option.desc, uid: option.uid, key: option.key }]);
        Math.random = pageRng;
        engine.confirm([]);
        engine.confirm([]);
        const lcg = makeLcg(seed);
        Math.random = lcg;
        engine.confirm([]);
        const world = engine.initWorld();
        const openingCalls = lcg.calls();
        const initialRestockDraws = world.initialRestockDraws ?? 0;
        const rng = makeLcg(seed);
        for (let i = 0; i < openingCalls; i++) rng();
        Math.random = rng;
        const cur = world.currentHex;
        const ring = mods.worldCore.getHexRing(world.grid, { x: cur.col, y: cur.row }, 1);
        const tile = ring.find((t) => t && t.type.passable && !t.barterTile);
        const creature = world.ai.spawn(1, tile, () => 0.5);
        const move = world.movePlayer(tile, Math.random);
        const priority = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];
        const log = [];
        let end = null;
        for (let round = 1; round <= 45; round++) {
            if (!world.battle) { end = world.battleLastAIDeath ? 'victory' : 'closed'; break; }
            if (engine.gameOver?.active) { end = 'gameover'; break; }
            const enabled = world.battleOptions(creature.id)
                .filter((o) => o.status === 'available' && mods.battleRuntime.isSupportedPlayerMove(o.move.id))
                .map((o) => o.move.id);
            const ordered = [...priority.filter((id) => enabled.includes(id)), ...enabled.filter((id) => !priority.includes(id))];
            if (!ordered.length) { end = 'no-enabled'; break; }
            let committed = null;
            const attempts = [];
            for (const id of ordered) {
                const r = world.confirmBattleResponse(id);
                attempts.push([id, r.record.status]);
                if (r.record.status === 'committed') { committed = id; break; }
            }
            const ex = world.battleLastResponse?.exchange;
            const player = world.woundsSnapshot ? world.woundsSnapshot().filter((w) => w.cut > 0 || w.blunt > 0 || w.bleed > 0).length : null;
            log.push({ round, move: committed, aiMove: ex?.aiMoveId ?? null, attempts, battleClosed: world.battle === null,
                playerBlood: engine.vitals.blood, aiBlood: world.ai.creatures.find((c) => c.id === creature.id)?.vitals?.blood ?? null,
                playerActiveWounds: player });
            if (!committed) { end = 'all-rollback'; break; }
            if (!world.battle) { end = world.battleLastAIDeath ? 'victory' : 'closed'; break; }
        }
        if (!end && world.battle) end = 'cap';
        const newPath = {
            end, rounds: log.length, moveResult: move.result, initialRestockDraws, openingCalls,
            rngCalls: rng.calls(), finalTurns: world.turns, finalBlood: engine.vitals.blood,
            actionLog: log, note: 'neighbor debug spawn template 1, fixed clock not applied; restock consumption preserved (no rewind)',
        };
        detail.newPath = newPath;
        if (end !== 'victory') failures.push({ reason: `restock-preserved independent victory path ended ${end} after ${log.length} rounds` });
        if (log.some((r) => r.attempts.some(([, s]) => s === 'rolled-back'))) failures.push({ reason: 'restock-preserved path contains rolled-back actions' });
        if (!(initialRestockDraws > 0)) failures.push({ reason: `initialRestockDraws=${initialRestockDraws} not preserved/recorded` });
        detail.comparison = {
            oldRewoundRounds: recordedVictory.rounds,
            newRestockPreservedRounds: log.length,
            note: '旧记录 17 回合来自邻格调试生成+固定时钟+回拨补货；新路径 12 回合保留初始补货消耗；12/17 仅为本次观测，不是跨版本通用胜利条件。',
        };
    } catch (error) {
        failures.push({ reason: `R8-D exception: ${error instanceof Error ? error.stack ?? error.message : String(error)}` });
    }
    caseResult('D', failures.length === 0, failures, detail);
}

if (want('A')) await runCaseA();
if (want('D')) await runCaseD();

const browserCases = ['B', 'C', 'E'].filter(want);
if (browserCases.length) {
    const { launch, newPage, state, waitPhase } = await import('../../test/helpers.mjs');
    const env = await launch();
    async function openPreserve(page, seed) {
        await page.goto(env.baseUrl);
        await waitPhase(page, 'menu');
        await page.evaluate(() => window.__neoPort.clickButton('play'));
        await waitPhase(page, 'newgame');
        const click = async (x, y) => page.mouse.click(x, y);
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
    try {
        if (want('B')) {
            const failures = [];
            const seeds = [];
            for (const seed of [2026, 9500, 10500, 11500]) {
                const { page, context, pageErrors } = await newPage(env, { seed });
                const item = { seed, blockedAt: null, checks: {}, failures: [] };
                try {
                    await openPreserve(page, seed);
                    const initialRestockDraws = await page.evaluate(() => window.__neoPort.debugInitialRestockDraws?.() ?? 0);
                    item.initialRestockDraws = initialRestockDraws;
                    let blocked = null;
                    for (let t = 1; t <= 25; t++) {
                        const before = await state(page);
                        if (before.world?.blocked) { blocked = before; break; }
                        const wb = before.world?.buttons?.wait;
                        if (!wb?.visible) break;
                        await page.mouse.click(wb.x + wb.width / 2, wb.y + wb.height / 2);
                        await page.waitForFunction((turn) => {
                            const st = window.__neoPort.getState();
                            return st.world && (st.world.turns > turn || st.world.blocked);
                        }, before.world.turns, { timeout: 4000 }).catch(() => {});
                        const after = await state(page);
                        if (after.world?.blocked) { blocked = after; break; }
                    }
                    if (blocked) {
                        const w = blocked.world;
                        item.blockedAt = {
                            turn: w.turns, date: w.date, encounterId: w.blocked.encounterId, triggerIds: w.blocked.triggerIds,
                            name: w.blocked.name, reason: w.blocked.reason,
                            messageTail: w.messages.at(-2)?.text ?? null,
                        };
                        const turnAtBlock = w.turns;
                        const dateAtBlock = JSON.stringify(w.date);
                        const hexAtBlock = JSON.stringify(w.player.hex);
                        const wb = w.buttons.wait;
                        await page.mouse.click(wb.x + wb.width / 2, wb.y + wb.height / 2);
                        const afterWait = await state(page);
                        item.checks.waitAfterBlockUnchanged = afterWait.world?.turns === turnAtBlock && JSON.stringify(afterWait.world?.date) === dateAtBlock;
                        const neighbor = (w.ring1 ?? []).find((t) => t.passable && !t.barterTile && !(t.col === w.player.hex.x && t.row === w.player.hex.y));
                        if (neighbor) {
                            await page.mouse.click(neighbor.screenX + 50, neighbor.screenY + 38);
                            const afterMove = await state(page);
                            item.checks.moveAfterBlockBlocked = afterMove.world?.lastMove?.result === 'blocked' || JSON.stringify(afterMove.world?.player.hex) === hexAtBlock;
                        }
                        const issue = await page.evaluate((id) => window.__neoPort.debugWorldEncounterIssue?.(id) ?? null, w.blocked.encounterId);
                        const save = await page.evaluate(() => window.__neoPort.debugSaveGame?.());
                        item.checks.worldEncounterIssue = issue;
                        item.checks.saveAfterBlockStatus = save?.record?.status ?? null;
                        item.checks.saveAfterBlockReason = save?.record?.reason ?? null;
                        item.checks.hasLegalRecoveryPath = false;
                        item.checks.responsive = false;
                        const reason = `turn ${w.turns}: trigger ${w.blocked.triggerIds?.join(',')} -> unsupported encounter ${w.blocked.encounterId}「${w.blocked.name}」; no legal response/recovery, cannot continue or save (${save?.record?.reason ?? 'no save'})`;
                        item.failures.push(reason);
                        failures.push({ seed, reason });
                    } else {
                        item.checks.noBlockWithin25 = true;
                    }
                    if (pageErrors.length) {
                        item.failures.push(`pageErrors: ${pageErrors.join('; ')}`);
                        failures.push({ seed, reason: 'page errors' });
                    }
                } finally { await context.close(); }
                item.ok = item.failures.length === 0;
                seeds.push(item);
            }
            caseResult('B', failures.length === 0, failures, { seeds });
        }
        if (want('C')) {
            const failures = [];
            const { page, context, pageErrors } = await newPage(env, { seed: 2026 });
            const detail = { seed: 2026, templateId: 2, fixture: 'neighbor debug spawn template 2 with default conditions/equipment', attempts: [], checks: {} };
            try {
                const w0 = await openPreserve(page, 2026);
                const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
                const creature = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(2, x, y, []), [tile.col, tile.row]);
                detail.creature = { id: creature.id, templateId: creature.templateId, conditions: creature.conditions };
                await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
                await page.waitForFunction(() => {
                    const st = window.__neoPort.getState();
                    return st.phase === 'world' && (st.world?.battle || st.world?.blocked);
                }, { timeout: 6000 }).catch(() => {});
                let s = await state(page);
                detail.checks.enteredBattle = !!s.world?.battle && s.world?.blocked?.kind === 'combat';
                if (!s.world?.battle) {
                    failures.push({ reason: `formal map click did not enter battle: blocked=${JSON.stringify(s.world?.blocked)}` });
                } else {
                    const eb = s.world.buttons.encounter;
                    await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
                    s = await state(page);
                    detail.checks.panelOpen = s.world?.battlePanel?.open === true;
                    const enabled = s.world?.battlePanel?.buttons?.filter((b) => b.enabled && b.key.startsWith('move:')).map((b) => b.key.slice(5)) ?? [];
                    detail.enabledMoves = enabled;
                    for (const id of ['90.32', '90.34', '90.70', '90.50']) {
                        s = await state(page);
                        if (!s.world?.battle) { detail.attempts.push({ id, status: 'battle-closed' }); break; }
                        const mb = s.world.battlePanel.buttons.find((b) => b.key === `move:${id}`);
                        if (!mb?.enabled) { detail.attempts.push({ id, status: 'disabled' }); continue; }
                        const prevSeq = s.world.battleDebug?.lastTransaction?.sequence ?? 0;
                        await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
                        s = await state(page);
                        const cb = s.world.battlePanel.buttons.find((b) => b.key === 'confirm');
                        await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
                        await page.waitForFunction((prev) => {
                            const st = window.__neoPort.getState();
                            if (!st.world) return true;
                            return (st.world.battleDebug?.lastTransaction?.sequence ?? 0) > prev;
                        }, prevSeq, { timeout: 6000 }).catch(() => {});
                        s = await state(page);
                        const tx = s.world?.battleDebug?.lastTransaction;
                        detail.attempts.push({ id, status: tx?.status ?? 'no-transaction', reason: tx?.reason ?? null,
                            aiMove: s.world?.battleLastResponse?.exchange?.aiMoveId ?? null, battleOpen: !!s.world?.battle });
                    }
                    const after = await state(page);
                    const allRolledBack = detail.attempts.length >= 4 && detail.attempts.slice(0, 4).every((a) => a.status !== 'committed');
                    const stillBattle = !!after.world?.battle;
                    detail.checks.allFourRolledBack = allRolledBack;
                    detail.checks.battleStillOpen = stillBattle;
                    detail.checks.aiMove = detail.attempts[0]?.aiMove ?? null;
                    if (allRolledBack && stillBattle) {
                        const reason = `formal panel moves 90.32/90.34/90.70/90.50 all rolled back (${detail.attempts[0]?.reason ?? ''}); battle remains open with no legal response; AI selection 90.61 is unsupported`;
                        failures.push({ reason });
                    } else if (stillBattle) {
                        failures.push({ reason: 'battle remains open after legal move attempts' });
                    }
                }
                if (pageErrors.length) failures.push({ reason: `pageErrors: ${pageErrors.join('; ')}` });
            } finally { await context.close(); }
            caseResult('C', failures.length === 0, failures, detail);
        }
        if (want('E')) {
            const failures = [];
            const { page, context, pageErrors } = await newPage(env, { seed: 2026 });
            const detail = { checks: {}, evidence: null };
            try {
                await openPreserve(page, 2026);
                let s = await state(page);
                detail.checks.worldOpened = s.phase === 'world' && !!s.world;
                const saveKeys = Object.keys(s.world?.buttons ?? {}).filter((k) => /save/i.test(k));
                detail.checks.formalSaveButton = saveKeys.length > 0 ? saveKeys : null;
                const menuButton = s.world?.buttons?.menu;
                if (!menuButton) {
                    failures.push({ reason: 'world menu button missing' });
                } else {
                    await page.mouse.click(menuButton.x + menuButton.width / 2, menuButton.y + menuButton.height / 2);
                    await page.waitForFunction(() => {
                        const st = window.__neoPort.getState();
                        return st.phase === 'menu';
                    }, { timeout: 6000 }).catch(() => {});
                    s = await state(page);
                    detail.checks.returnedToMenu = s.phase === 'menu';
                    const loadBtn = s.menu?.buttons?.find((b) => b.key === 'load' && b.visible);
                    detail.checks.menuLoadButton = !!loadBtn;
                    if (loadBtn) {
                        await page.mouse.click(loadBtn.x + loadBtn.width / 2, loadBtn.y + loadBtn.height / 2);
                        s = await state(page);
                        detail.checks.loadMessage = s.menu?.lastMessage ?? null;
                        detail.checks.saveRawBeforeRefresh = await page.evaluate(() => localStorage.getItem('nsSGv1'));
                    }
                    await page.reload();
                    await waitPhase(page, 'menu');
                    s = await state(page);
                    const loadAfter = s.menu?.buttons?.find((b) => b.key === 'load' && b.visible);
                    if (loadAfter) {
                        await page.mouse.click(loadAfter.x + loadAfter.width / 2, loadAfter.y + loadAfter.height / 2);
                        s = await state(page);
                        detail.checks.loadMessageAfterRefresh = s.menu?.lastMessage ?? null;
                    }
                    const shotPath = resolve(dirname(outPath), 'r8-e-menu.png');
                    mkdirSync(dirname(shotPath), { recursive: true });
                    await page.screenshot({ path: shotPath });
                    detail.evidence = shotPath;
                    const unimplemented = (detail.checks.loadMessage ?? '').includes('未实现') || (detail.checks.loadMessageAfterRefresh ?? '').includes('未实现');
                    if (!saveKeys.length) failures.push({ reason: '正式世界界面没有保存入口按钮（未提供玩家保存流程）' });
                    if (unimplemented || !loadAfter) failures.push({ reason: `主菜单读取入口不可用: ${detail.checks.loadMessage ?? detail.checks.loadMessageAfterRefresh ?? 'load button missing'}` });
                }
                if (pageErrors.length) failures.push({ reason: `pageErrors: ${pageErrors.join('; ')}` });
            } finally { await context.close(); }
            caseResult('E', failures.length === 0, failures, detail);
        }
    } finally { await env.close(); }
}

report.durationMs = Math.round(performance.now() - started);
report.summary = !report.baseline.ok
    ? '基线回归未通过'
    : (report.product.ok ? '基线回归通过，产品验收通过' : '基线回归通过，产品验收未通过');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
process.stdout.write(JSON.stringify({
    summary: report.summary,
    baselineOk: report.baseline.ok,
    productOk: report.product.ok,
    cases: Object.fromEntries(Object.entries(report.product.cases).map(([k, v]) => [k, { ok: v.ok, failures: v.failures.map((f) => f.reason ?? f) }])),
    durationMs: report.durationMs,
    out: outPath,
}, null, 2) + '\n');
process.exit(report.baseline.ok && report.product.ok ? 0 : 1);
