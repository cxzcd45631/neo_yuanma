import { ensureUnitBuild } from '../../test-fast/unit/ensure-build.mjs';
import { readXmlTables, fakeDataHandler } from '../../test-fast/unit/xml-rows.mjs';

let cachedTables = null;
let cachedModules = null;

export function makeLcg(seed) {
    let state = seed >>> 0;
    let calls = 0;
    const fn = () => {
        calls += 1;
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    fn.calls = () => calls;
    fn.state = () => state;
    fn.setCalls = (value) => { calls = value; };
    fn.set = (nextSeed) => { state = nextSeed >>> 0; };
    return fn;
}

export function installMemoryStorage() {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(String(key), String(value)); },
        removeItem: (key) => { store.delete(String(key)); },
        clear: () => { store.clear(); },
        key: (index) => [...store.keys()][index] ?? null,
        get length() { return store.size; },
    };
    return store;
}

export async function loadEngineModules() {
    ensureUnitBuild();
    cachedModules ??= {
        gameState: await import('../../test-fast/unit/.build/game-state.mjs'),
        worldSession: await import('../../test-fast/unit/.build/world-session.mjs'),
        worldCore: await import('../../test-fast/unit/.build/world-core.mjs'),
        battleRuntime: await import('../../test-fast/unit/.build/battle-runtime.mjs'),
    };
    return cachedModules;
}

let realmCounter = 0;
export async function loadFreshGameState() {
    ensureUnitBuild();
    realmCounter += 1;
    return import(`../../test-fast/unit/.build/game-state.mjs?realm=${realmCounter}`);
}

export async function createEngine(options = {}) {
    const {
        seed = 2026, skills = [], traits = [], tables = null,
        rng = makeLcg(seed), selectOpening = true, confirmOpening = true,
    } = options;
    installMemoryStorage();
    cachedTables ??= readXmlTables();
    const mods = await loadEngineModules();
    const dh = fakeDataHandler(tables ?? cachedTables);
    const previousRandom = Math.random;
    Math.random = rng;
    try {
        const engine = new mods.gameState.EncounterEngine(dh, { skills, traits, used: 0, limit: 0, left: 0 });
        if (selectOpening) {
            const option = engine.availableOptions.find((o) => o.id === '90.1') ?? engine.availableOptions[0];
            if (option) engine.confirm([{ id: option.id, desc: option.desc, uid: option.uid, key: option.key }]);
        }
        let guard = 0;
        while (confirmOpening && !engine.leftFacility && guard++ < 12) engine.confirm([]);
        const world = engine.initWorld();
        return { engine, world, dh, data: engine.data, rng, mods };
    } finally {
        Math.random = previousRandom;
    }
}

export function setActiveRandom(rng) {
    Math.random = rng;
}

export function compactWorld(world, engine) {
    const w = world;
    return {
        turns: w.turns,
        date: { ...engine.date },
        hex: { x: w.currentHex.col, y: w.currentHex.row },
        movesLeft: w.movesLeft,
        money: engine.money,
        blocked: w.blocked ? { kind: w.blocked.kind ?? null, reason: w.blocked.reason ?? null } : null,
        battle: w.battle ? { combatants: w.battle.combatants.map((a) => a.id), rounds: w.battle.roundsResolved } : null,
        creatures: w.ai.creatures.map((c) => ({ id: c.id, templateId: c.templateId, col: c.col, row: c.row, conditions: [...c.conditions] })),
        conditions: [...engine.conditions.entries()].filter(([, n]) => n > 0).map(([id]) => id).sort((a, b) => a - b),
        inventoryItems: engine.inv.snapshot().items.length,
        messages: w.messages.length,
        rngCalls: w.productionTape ? null : null,
    };
}

export function placeCreature(world, templateId, x, y, rng = Math.random) {
    const tile = world.grid.getTile(x, y);
    if (!tile) throw Error(`missing tile ${x},${y}`);
    const creature = world.ai.spawn(templateId, tile, rng);
    if (!creature) throw Error(`spawn template ${templateId} failed at ${x},${y}`);
    return creature;
}

export function spawnAtPlayer(world, templateId, rng = Math.random) {
    const c = placeCreature(world, templateId, world.currentHex.col, world.currentHex.row, rng);
    return c;
}

export function makeArrayRng(values) {
    let cursor = 0;
    let total = 0;
    const fn = () => {
        total++;
        if (cursor >= values.length) {
            throw Error(`测试随机序列耗尽: 需要第 ${cursor + 1} 个抽签，仅提供 ${values.length} 个`);
        }
        const value = values[cursor++];
        return Math.min(0.9999999999999999, Math.max(0, value));
    };
    fn.rewind = () => { cursor = 0; };
    fn.snapshot = () => cursor;
    fn.restore = (index) => { cursor = Math.min(values.length, Math.max(0, index)); };
    fn.values = (start = 0, end = cursor) => values.slice(Math.max(0, start), Math.min(values.length, end));
    fn.drawCount = () => total;
    return fn;
}

export function spawnCreature(ctx, templateId, x, y, rolls = []) {
    const { world } = ctx;
    const tile = world.grid.getTile(x, y);
    if (!tile) return null;
    const queue = [...rolls];
    const c = world.ai.spawn(templateId, tile, () => queue.shift() ?? 0.5);
    return c ? { id: c.id, templateId: c.templateId, faction: c.faction, col: c.col, row: c.row, conditions: [...c.conditions] } : null;
}

export function patchCreature(ctx, id, patch) {
    const { world, engine } = ctx;
    const c = world.ai.creatures.find((v) => v.id === id);
    if (!c) return false;
    if (patch.movesLeft != null) c.movesLeft = patch.movesLeft;
    if (patch.sleepDebt != null) c.sleepDebt = patch.sleepDebt;
    if (patch.foodDebt != null) c.foodDebt = patch.foodDebt;
    if (patch.waterDebt != null) c.waterDebt = patch.waterDebt;
    if (patch.hoursSlept != null) c.hoursSlept = patch.hoursSlept;
    if (patch.detectionLevel != null) c.detectionLevel = patch.detectionLevel;
    if (patch.asleep != null) c.asleep = patch.asleep;
    if (patch.headHomeSleep != null) c.headHomeSleep = patch.headHomeSleep;
    if (patch.headHomeLoot != null) c.headHomeLoot = patch.headHomeLoot;
    if (patch.lastFailTimer != null) c.lastFailTimer = patch.lastFailTimer;
    if (patch.lastFail !== undefined) c.lastFail = patch.lastFail ? { ...patch.lastFail } : null;
    if (patch.conditions) {
        c.conditions = [...patch.conditions];
        const wholeHour = Math.floor(engine.date.hour);
        const nowMs = Date.UTC(engine.date.year, engine.date.month - 1, engine.date.day, wholeHour) + (engine.date.hour - wholeHour) * 3600000;
        const nextTimers = {};
        for (const cid of c.conditions) {
            const def = engine.data.conditions.get(cid);
            if (def && def.duration > 0) nextTimers[cid] = c.conditionStartMs[cid] ?? nowMs;
        }
        c.conditionStartMs = nextTimers;
    }
    if (patch.leader != null) c.leader = patch.leader;
    if (patch.faction != null) c.faction = patch.faction;
    if (patch.factionRep) {
        if (patch.replaceFactionRep) c.factionRep.clear();
        for (const [faction, value] of Object.entries(patch.factionRep)) {
            if (Number.isFinite(Number(faction)) && Number.isFinite(value)) c.factionRep.set(Number(faction), value);
        }
    }
    if (patch.waypoints) c.waypoints = patch.waypoints.map((p) => ({ ...p }));
    if (patch.home) c.home = { ...patch.home };
    if (patch.vitals) Object.assign(c.vitals, patch.vitals);
    if (patch.wounds !== undefined) c.wounds = patch.wounds ? JSON.parse(JSON.stringify(patch.wounds)) : null;
    if (patch.initialWoundUnresolved !== undefined) c.initialWoundUnresolved = patch.initialWoundUnresolved;
    return true;
}

export function creatureStep(ctx, rolls) {
    const { world } = ctx;
    const queue = [...rolls];
    while (queue.length < 64) queue.push(0.5);
    const rng = makeArrayRng(queue);
    world.endTurn(rng);
    return {
        blocked: world.blocked,
        rngCursor: rng.snapshot(),
        creatures: world.ai.creatures.map((c) => ({ id: c.id, col: c.col, row: c.row, movesLeft: c.movesLeft })),
    };
}

export function visibleFor(ctx, id) {
    const { world } = ctx;
    const c = world.ai.creatures.find((v) => v.id === id);
    return c ? world.ai.visibleFor(c, world.timeOfDay).map((t) => ({ x: t.col, y: t.row })) : null;
}

export function setSunlightEnv(ctx, bOvercast, timeOfDay) {
    ctx.engine.debugSetSunlightEnv(bOvercast, timeOfDay);
}

export function spawnGroundItem(ctx, defId, count = 1, hexKey) {
    return ctx.engine.debugSpawnGroundItem(defId, count, hexKey);
}

export function creatureName(ctx, c) {
    return ctx.engine.data.creatures.templates.get(c.templateId)?.namePublic ?? '';
}

export function coreWorld(ctx) {
    const { world, engine } = ctx;
    const cur = world.currentHex;
    return {
        inventory: engine.inv.snapshot(),
        date: { ...engine.date },
        conditions: [...engine.conditions.entries()].filter(([, n]) => n > 0).map(([id, n]) => [id, n]).sort((a, b) => a[0] - b[0]),
        creatures: world.ai.creatures.map((c) => ({
            id: c.id, templateId: c.templateId, col: c.col, row: c.row, faction: c.faction,
            conditions: [...c.conditions], movesLeft: c.movesLeft, equipmentUnresolved: c.equipmentUnresolved,
            startingTreasureUnresolved: c.startingTreasureUnresolved, equipment: c.equipment,
        })),
        player: { hex: { x: cur.col, y: cur.row }, movesLeft: world.movesLeft, alive: engine.alive, money: engine.money },
        playerFactionRep: Object.fromEntries(world.playerFactionRep),
        blocked: world.blocked,
        pendingEncounters: [...world.pendingEncounters],
        turns: world.turns,
        current: { x: cur.col, y: cur.row, code: cur.code },
    };
}

export function cloneDataOverrides(engine, ov) {
    if (!ov) return engine.data;
    const base = engine.data;
    const cloned = {
        ...base,
        items: new Map(base.items),
        treasures: new Map(base.treasures),
        chargeProfiles: new Map(base.chargeProfiles),
        creatures: {
            ...base.creatures,
            templates: new Map(base.creatures.templates),
            attackModes: new Map(base.creatures.attackModes),
            itemAttackModes: new Map(base.creatures.itemAttackModes),
        },
    };
    for (const id of ov.removeTreasures ?? []) cloned.treasures.delete(String(id));
    if (ov.removeItem) cloned.items.delete(ov.removeItem);
    if (ov.removeMode != null) cloned.creatures.attackModes.delete(ov.removeMode);
    if (ov.removeProfile != null) cloned.chargeProfiles.delete(ov.removeProfile);
    if (ov.markTransferMode != null) {
        const mode = cloned.creatures.attackModes.get(ov.markTransferMode);
        if (mode) cloned.creatures.attackModes.set(ov.markTransferMode, { ...mode, transfer: true });
    }
    return cloned;
}

export function aiEquipment(ctx, creatureId, rolls, options = {}) {
    const data = cloneDataOverrides(ctx.engine, options.overrides);
    return ctx.world.runCombatTransactionAIEquipment(creatureId, rolls, {
        pairRange: options.pairRange, fault: options.fault, data,
    });
}


export function deterministicPageSeed(label, pageCounter) {
    let hash = 2166136261;
    for (let i = 0; i < label.length; i++) {
        hash ^= label.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash + Math.imul(pageCounter, 0x9e3779b9) + 0x51ed270b) >>> 0;
}

export async function createParityEngine(options = {}) {
    const {
        seed = 2026,
        fileLabel = 'combat-r3-default-seed-sweep.test.mjs',
        pageIndex = 1,
        tables = null,
        freshRealm = false,
    } = options;
    installMemoryStorage();
    cachedTables ??= readXmlTables();
    const baseMods = await loadEngineModules();
    const mods = freshRealm ? { ...baseMods, gameState: await loadFreshGameState() } : baseMods;
    const dh = fakeDataHandler(tables ?? cachedTables);
    const pageSeed = deterministicPageSeed(fileLabel, pageIndex);
    const pageRng = makeLcg(pageSeed);
    Math.random = pageRng;
    const engine = new mods.gameState.EncounterEngine(dh, { skills: [], traits: [], used: 0, limit: 0, left: 0 });
    const option = engine.availableOptions.find((o) => o.id === '90.1') ?? engine.availableOptions[0];
    const queue = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
    const queueRng = () => queue.shift() ?? 0.99;
    Math.random = queueRng;
    engine.confirm([{ id: option.id, desc: option.desc, uid: option.uid, key: option.key }]);
    Math.random = pageRng;
    engine.confirm([]);
    engine.confirm([]);
    const lcg = makeLcg(seed);
    Math.random = lcg;
    engine.confirm([]);
    const world = engine.initWorld();
    const draws = world.initialRestockDraws ?? 0;
    const total = lcg.calls();
    const steps = Math.max(0, total - draws);
    const rewound = makeLcg(seed);
    for (let i = 0; i < steps; i++) rewound();
    Math.random = rewound;
    return { engine, world, dh, data: engine.data, rng: rewound, pageRng, pageSeed, mods };
}

