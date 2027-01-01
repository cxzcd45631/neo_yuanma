import type { CreatureData, CreatureTemplateDef, SourceCreatureDef } from './creature-data';
import type { AIEquipmentState } from './ai-equipment';
import type { GameData, TriggerRow } from './game-data';
import { computePlayerStats, getHexRing, getVisibleHexes, hexDistance, HOURS_PER_TURN, type HexTile, type WorldGrid } from './world-core';
import { isProductionRng, markProductionRng } from './rng-production';
import { DM_RAND, dmRand } from './rng';
import { addAICondition, aiConditionCount, applyAIBaseConditionEffects, processAITimedConditions, removeAICondition, setAIAsleep, updateAIStatus, validateAITimedConditions, AIWoundContext } from './ai-wounds';
import { aiTriggeredEncounterIssue } from './ai-encounters';
import { SLOT_DEFS } from './inventory';

// The map AI is intentionally separate from Battle and inventory ownership. An unresolved
// combat/encounter/loot transition must never be inferred from an AI map movement.
export type MapCreature = {
    id: number;
    templateId: number;
    sourceId: number;
    faction: number;
    col: number;
    row: number;
    home: { x: number; y: number };
    movesLeft: number;
    reserveRemaining: number;
    conditions: number[];
    conditionStartMs: Record<number, number>;
    immunities: number[];
    factionRep: Map<number, number>;
    activity: string;
    activities: string[];
    leader: number;
    spied: boolean;
    asleep: boolean;
    hoursSlept: number;
    detectionLevel: number;
    sleepDebt: number;
    foodDebt: number;
    waterDebt: number;
    initialWoundUnresolved: boolean;
    headHomeSleep: boolean;
    headHomeLoot: boolean;
    lastFail: { x: number; y: number } | null;
    lastFailTimer: number;
    waypoints: { x: number; y: number; encounterId: number }[];
    encounterQueue: number[];
    // AICreature.Initialize: CauseWound(RAND_LOW, RAND_LOW, 0, "", "") is only
    // recorded as an unresolved request; no wound slot/condition instance is created.
    initialWound: AIInitialWound | null;
    // AI creature vitals and wound storage placeholders for transaction snapshots.
    // Combat wound semantics are added only when AI WoundSystem settlement is enabled.
    vitals: { blood: number; immune: number; pain: number; coreTemp: number };
    wounds: Record<string, unknown> | null;
    // Starting treasure/equipment, medical, looting and combat are NOT resolved by this stage.
    equipmentUnresolved: boolean;
    startingTreasureUnresolved: boolean;
    // Stage 19 minimal transaction: real private ItemInstances/slots/attack modes.
    equipment: AIEquipmentState | null;
};
export type AIInitialWound = {
    slotId: number;
    slotName: string;
    branch: 'all' | 'cut' | 'blunt';
    bluntSeverity: number;
    cutSeverity: number;
    infectRoll: number | null;
    overlapSlot: number;
    draws: number;
    unresolved: true;
    reason: string;
};
// AICreature.Initialize (src/AICreature.as:118-155) AddWound slot table.
// Sorted by m_fProbability in SortWounds (src/Creature.as:814-824); ties keep
// AddWound order (stable sort assumption only affects the recorded slot id,
// not the number of RAND_LOW/RAND_FLAT draws consumed by GetWoundLocation).
const AI_WOUND_SLOTS = [
    { id: 100, name: '左上臂', probability: 0.1, cut: true, overlap: 11 },
    { id: 111, name: '右上臂', probability: 0.1, cut: true, overlap: 11 },
    { id: 101, name: '头部', probability: 0.1, cut: true, overlap: 17 },
    { id: 102, name: '右下臂', probability: 0.1, cut: true, overlap: 11 },
    { id: 112, name: '左下臂', probability: 0.1, cut: true, overlap: 11 },
    { id: 103, name: '左臂', probability: 0.1, cut: false, overlap: 11 },
    { id: 113, name: '右臂', probability: 0.1, cut: false, overlap: 11 },
    { id: 104, name: '上胸部', probability: 0.25, cut: true, overlap: 11 },
    { id: 105, name: '下胸部', probability: 0.35, cut: true, overlap: 11 },
    { id: 106, name: '上腹部', probability: 0.3, cut: true, overlap: 11 },
    { id: 107, name: '下腹部', probability: 0.25, cut: true, overlap: 11 },
    { id: 108, name: '左大腿', probability: 0.1, cut: true, overlap: 4 },
    { id: 114, name: '右大腿', probability: 0.1, cut: true, overlap: 4 },
    { id: 109, name: '左小腿', probability: 0.1, cut: true, overlap: 4 },
    { id: 115, name: '右小腿', probability: 0.1, cut: true, overlap: 4 },
    { id: 110, name: '左腿', probability: 0.1, cut: false, overlap: 4 },
    { id: 116, name: '右腿', probability: 0.1, cut: false, overlap: 4 },
];
const AI_AIRCRAFT_WOUND_SLOT = { id: 104, name: '（飞机的）机身', probability: 1, cut: true, overlap: 0 };
const sortedAIWounds = (slots: typeof AI_WOUND_SLOTS, cut: boolean) => slots
    .filter((s) => !cut || s.cut)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.probability - b.s.probability || a.i - b.i)
    .map((e) => e.s);
// GetWoundLocation/Damage consume additional Math.random() calls beyond the two
// RAND_LOW arguments (all-slot pick, cut/blunt probability loop, infect rate).
// Replay the draw count without creating GUIInventoryWound/conditions.
export function simulateAIInitialWound(conditions: number[], bluntRaw: number, cutRaw: number,
    rng: () => number): AIInitialWound {
    const aircraft = conditions.includes(725);
    const slots = aircraft ? [AI_AIRCRAFT_WOUND_SLOT] : AI_WOUND_SLOTS;
    const cutSlots = sortedAIWounds(slots as typeof AI_WOUND_SLOTS, true);
    const bluntSlots = sortedAIWounds(slots as typeof AI_WOUND_SLOTS, false);
    const bluntSeverity = dmRand(DM_RAND.LOW, bluntRaw); // DM.Rand(RAND_LOW) arg 1
    const cutSeverity = dmRand(DM_RAND.LOW, cutRaw); // DM.Rand(RAND_LOW) arg 2
    let draws = 0;
    const draw = () => {
        draws++;
        return roll(rng);
    };
    // src/Creature.as:830 all-slot draw always happens before the cut/blunt branch.
    let selected = slots[Math.floor(draw() * slots.length)];
    let branch: AIInitialWound['branch'] = 'all';
    if (cutSeverity > 0 && cutSeverity >= bluntSeverity && cutSlots.length > 0) {
        branch = 'cut';
        for (let i = 0; i < cutSlots.length; i++) {
            const value = draw();
            if (value <= cutSlots[i].probability || i === cutSlots.length - 1) {
                selected = cutSlots[i];
                break;
            }
        }
    }
    if (bluntSeverity > 0 && bluntSeverity > cutSeverity && bluntSlots.length > 0) {
        branch = 'blunt';
        for (let i = 0; i < bluntSlots.length; i++) {
            const value = draw();
            if (value <= bluntSlots[i].probability || i === bluntSlots.length - 1) {
                selected = bluntSlots[i];
                break;
            }
        }
    }
    // src/Creature.as:867-880 recurses while asleep; Initialize has Asleep=false,
    // so the recursion is unreachable here (and is not fabricated).
    // src/GUIInventoryWound.as:733 Damage adds 0.05 * Math.random() when cut severity > 0.
    const infectRoll = cutSeverity > 0 ? draw() : null;
    return {
        slotId: selected.id, slotName: selected.name, branch,
        bluntSeverity, cutSeverity, infectRoll, overlapSlot: selected.overlap,
        draws, unresolved: true,
        reason: `AICreature.Initialize 初始伤口分支(${selected.id} ${selected.name})需要真实 GUIInventoryWound/CauseWound 与护甲/条件阈值结算，尚未移植`,
    };
}
export type AIBlock = { kind: 'combat' | 'encounter' | 'unresolved'; creatureId: number; templateId: number; at: { x: number; y: number }; reason: string; encounterIds: number[] };
export type AIPlan = { steps: { id: number; from: HexTile; to: HexTile; cost: number; activity: string;
    home?: { x: number; y: number }; blur?: 'add' | 'remove'; fatigue?: number;
    headHomeSleep?: boolean; noAlign?: boolean; setMovesLeftZero?: boolean; sleepAtHome?: boolean;
    wakesSleepingPlayer?: boolean; arrivedWaypoint?: boolean }[]; block: AIBlock | null };
const key = (x: number, y: number) => `${x},${y}`;
const point = (t: HexTile) => ({ x: t.col, y: t.row });
const roll = (rng: () => number) => Math.min(0.9999999999999999, Math.max(0, rng()));

// AICreature constructor vDirections (index 0 = current hex).
const DIRECTIONS = ['staying put', 'heading north', 'heading northeast', 'heading southeast',
    'heading south', 'heading southwest', 'heading northwest'];

// A replayable draw tape: a blocked turn can rewind to its preflight snapshot
// so the effective random sequence seen by the game is unchanged.
export type TurnRng = (() => number) & {
    rewind(): void; snapshot(): number; restore(index: number): void;
    values(start?: number, end?: number): number[];
    drawCount?(): number;
    commit?(): void;
};
export type RollInput = number[] | TurnRng;
export function makeTurnRng(source: () => number): TurnRng {
    const tape: number[] = [];
    let cursor = 0;
    let total = 0;
    const fn = (() => {
        total++;
        if (cursor < tape.length) return tape[cursor++];
        tape.push(roll(source));
        cursor++;
        return tape[tape.length - 1];
    }) as TurnRng;
    fn.rewind = () => { cursor = 0; };
    fn.snapshot = () => cursor;
    fn.restore = (index: number) => { cursor = Math.min(tape.length, Math.max(0, index)); };
    fn.values = (start = 0, end = cursor) => tape.slice(Math.max(0, start), Math.min(tape.length, end));
    fn.drawCount = () => total;
    fn.commit = () => {
        if (cursor <= 0) return;
        tape.splice(0, cursor);
        cursor = 0;
    };
    if (isProductionRng(source)) markProductionRng(fn);
    return fn;
}

// Fixed-sequence RNG for deterministic tests: rewinding restores the index
// without consuming or mutating the caller's roll array. Exhaustion is an
// error rather than a hidden 0.5 fallback so missing test rolls cannot mask
// an unexpected extra draw.
export function makeArrayRng(values: number[]): TurnRng {
    let cursor = 0;
    let total = 0;
    const fn = (() => {
        total++;
        if (cursor >= values.length) {
            throw Error(`测试随机序列耗尽: 需要第 ${cursor + 1} 个抽签，仅提供 ${values.length} 个`);
        }
        const value = values[cursor++];
        return roll(() => value);
    }) as TurnRng;
    fn.rewind = () => { cursor = 0; };
    fn.snapshot = () => cursor;
    fn.restore = (index: number) => { cursor = Math.min(values.length, Math.max(0, index)); };
    fn.values = (start = 0, end = cursor) => values.slice(Math.max(0, start), Math.min(values.length, end));
    fn.drawCount = () => total;
    return fn;
}

// A transaction-local view over a shared replayable tape: snapshot()/restore()
// are relative to the view's starting cursor, while draws advance the parent
// stream in order. Nested combat transactions share one ordered random stream.
export function makeRngView(parent: TurnRng): TurnRng {
    const base = parent.snapshot ? parent.snapshot() : 0;
    let used = 0;
    const fn = (() => { used++; return parent(); }) as TurnRng;
    fn.rewind = () => fn.restore(0);
    fn.snapshot = () => Math.max(0, (parent.snapshot ? parent.snapshot() : 0) - base);
    fn.restore = (index: number) => { if (parent.restore) parent.restore(base + Math.max(0, index)); };
    fn.values = (start = 0, end = fn.snapshot()) => parent.values
        ? parent.values(base + Math.max(0, start), base + Math.min(fn.snapshot(), end))
        : [];
    fn.drawCount = () => parent.drawCount ? parent.drawCount() : used;
    if (isProductionRng(parent)) markProductionRng(fn);
    return fn;
}
export function makeRollRng(input: RollInput = []): TurnRng {
    if (typeof input === 'function') return makeRngView(input as TurnRng);
    return makeArrayRng(input);
}

// DataHandler.GetRandomCreature: exclude event-only sources, sort by weight/distance²,
// then select by a flat roll. A source at distance zero falls through to the
// original random-template fallback because Infinity/Infinity is NaN.
export function chooseCreatureSource(data: CreatureData, tile: HexTile, rng: () => number): SourceCreatureDef | null {
    const ranked = data.sourcesList.filter((s): s is SourceCreatureDef => !!s && s.x >= 0 && s.y >= 0)
        .map((s) => ({ s, distance: hexDistance(point(tile), { x: s.x, y: s.y }) }))
        .map((e) => ({ ...e, weight: e.s.weight / (e.distance * e.distance) }))
        .filter((e) => e.weight > 0)
        .sort((a, b) => b.weight - a.weight);
    // At distance zero, the original 1/Infinity * Infinity accumulation is NaN;
    // it falls through to GetRandomCreature() without a tile, not a guaranteed local source.
    const fallback = (): SourceCreatureDef | null => {
        for (let i = 0; i < 64; i++) {
            const id = Math.floor(roll(rng) * data.templatesList.length) + 1;
            if (id === 5) continue; // original recursively skips the wraith
            if (!data.templates.get(id)) return null;
            return { id: 0, name: 'Random', x: 0, y: 0, creatureId: id, min: 1, max: 1, weight: 1 };
        }
        return null;
    };
    if (!ranked.length || ranked.some((e) => e.weight === Infinity)) return fallback();
    const entries = ranked;
    const sum = entries.reduce((n, e) => n + e.weight, 0);
    let ticket = roll(rng) * sum;
    for (const entry of entries) {
        ticket -= entry.weight;
        if (ticket < 0) return entry.s;
    }
    return fallback();
}

export function sourceGroupCount(source: SourceCreatureDef, rng: () => number, tension = false): number {
    // DM.StartGame / ApplyEncounter assign into int before while(i < count): truncate.
    // DM.CreateTension literally uses max-max, and thus always spawns min.
    return Math.max(0, Math.trunc(source.min + (tension ? 0 : roll(rng) * source.max)));
}

export function conditionCountMap(conditions: readonly number[]): Map<number, number> {
    const counts = new Map<number, number>();
    for (const id of conditions) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
}

export function factionRep(creature: MapCreature, targetFaction: number): number {
    // Creature.GetFactionRep: undefined is -100, except condition 151 => 0.
    return creature.factionRep.get(targetFaction) ?? (creature.conditions.includes(151) ? 0 : -100);
}

export function canDetect(observer: { asleep: boolean; detection: number; minLight: number }, target: { visibility: number; light: number; tile: HexTile | null }, timeOfDay: number): boolean {
    if (observer.asleep || !target.tile) return false;
    return observer.detection < target.visibility + (target.tile.type.lightLevels[timeOfDay] ?? 0) + target.light - observer.minLight;
}

export class CreatureWorld {
    readonly creatures: MapCreature[] = [];
    readonly forbidden = new Map<string, number>();
    private nextId = 1;
    private readonly data: CreatureData;

    nowMsProvider: (() => number) | null = null;
    constructor(readonly grid: WorldGrid, readonly game: GameData, triggers: TriggerRow[]) {
        this.data = game.creatures;
        for (const [k, n] of this.data.baseForbidden) this.forbidden.set(k, n);
        for (const b of this.data.barterCoords) {
            const tile = grid.getTile(b.x, b.y);
            if (tile) tile.barterTile = b.buys ? 1 : 2; // BarterHex: BUYSELL=1, SELL=2
        }
        for (const trigger of triggers) this.changeTriggerForbidden(trigger, 1);
    }

    // DM.StartGame m_nStartingCreatureCount=0 in the checked base. This helper
    // preserves the distinct-position/safe-radius rejection loop for nonzero starts;
    // full nonzero-spawn equipment/camp settlement remains unsupported.
    spawnStarting(count: number, rng: () => number = Math.random): MapCreature[] {
        const created: MapCreature[] = [];
        const used = new Set<number>();
        let attempts = 0;
        while (used.size < count && attempts++ < Math.max(100, this.grid.totalTiles * 8)) {
            const x = Math.floor(roll(rng) * (this.grid.width - 1));
            const y = Math.floor(roll(rng) * (this.grid.height - 1));
            const tile = this.grid.getTile(x, y);
            if (!tile) continue;
            const source = chooseCreatureSource(this.data, tile, rng);
            if (!source) continue;
            if (used.has(tile.index) || !tile.type.passable ||
                hexDistance(point(tile), { x: 57, y: 194 }) <= 10) continue;
            used.add(tile.index);
            for (let i = 0, n = sourceGroupCount(source, rng); i < n; i++) {
                const c = this.spawn(source.creatureId, tile, rng, source.id);
                if (c) created.push(c);
            }
        }
        // Explicit cap avoids the AS3 rejection loop hanging on fully blocked maps.
        return created;
    }

    changeTriggerForbidden(trigger: TriggerRow, delta: number): void {
        if (!trigger.locBased || trigger.aiPassable) return;
        // DataHandler.Add/RemoveEncounterTrigger marks the RING, not the center.
        for (const tile of getHexRing(this.grid, trigger.area, trigger.area.radius)) {
            if (!tile) continue;
            const k = key(tile.col, tile.row);
            this.forbidden.set(k, Math.max(0, (this.forbidden.get(k) ?? 0) + delta));
        }
    }

    canEnter(tile: HexTile | null): boolean {
        return !!tile && tile.type.passable && (tile.barterTile ?? 0) === 0 && (this.forbidden.get(key(tile.col, tile.row)) ?? 0) <= 0;
    }

    // AICreature.CanEnterHex: also rejects m_tilLastFail while m_nLastFailTimer >= 0.
    canCreatureEnter(c: MapCreature, tile: HexTile | null): boolean {
        if (!this.canEnter(tile)) return false;
        if (c.lastFail && c.lastFailTimer >= 0 && c.lastFail.x === tile!.col && c.lastFail.y === tile!.row) return false;
        return true;
    }

    at(tile: HexTile): MapCreature[] {
        return this.creatures.filter((c) => c.col === tile.col && c.row === tile.row);
    }

    spawn(templateId: number, tile: HexTile, rng: () => number = Math.random, sourceId = 0): MapCreature | null {
        const def = this.data.templates.get(templateId);
        // Creature.Spawn/PlayState.AddCreature only place the creature; AI pathing
        // enforces forbidden/shop tiles via CanEnterHex, while tension/start spawns
        // do not reject barter or forbidden coordinates.
        if (!def || !tile || !tile.type.passable || templateId === 23) return null; // player template is not AI
        // AICreature.Initialize rolls base conditions independently after the
        // Creature.Initialize detection/leader rolls; duplicates still consume
        // their own rolls even if map-level membership is one boolean.
        const conditions: number[] = [];
        const detectionRoll = roll(rng); // Creature.Initialize DM.Rand(RAND_LOW)
        const leader = roll(rng);
        for (const [id, chance] of def.baseConditions) {
            if (rng() <= chance && id > 0 && !conditions.includes(id)) conditions.push(id);
        }
        const initialStats = computePlayerStats(this.game, conditionCountMap(conditions)).stats;
        const creature: MapCreature = {
            id: this.nextId++, templateId, sourceId, faction: def.faction,
            col: tile.col, row: tile.row, home: point(tile), movesLeft: def.movesPerTurn,
            reserveRemaining: 1 + initialStats.m_fMoveReserveRemainingMod,
            conditions, conditionStartMs: {}, immunities: [], factionRep: new Map(this.data.baseFactions.get(def.faction) ?? []),
            activity: '', activities: [...def.activities], leader, spied: false, asleep: false,
            hoursSlept: 0, detectionLevel: dmRand(DM_RAND.LOW, detectionRoll), waypoints: [], encounterQueue: [],
            sleepDebt: 0, foodDebt: 0, waterDebt: 0, initialWoundUnresolved: false,
            initialWound: null, headHomeSleep: false, headHomeLoot: false, lastFail: null, lastFailTimer: 2,
            vitals: { blood: 1, immune: 1, pain: 1, coreTemp: 98.6 }, wounds: null,
            equipmentUnresolved: true, startingTreasureUnresolved: true, equipment: null,
        };
        applyAIBaseConditionEffects(this.game, creature, conditions, { nowMs: 0, rng });
        if (conditions.includes(473)) {
            // AICreature.Initialize (src/AICreature.as:199-212):
            // fSleepDebt = RAND_LOW * aRestedStates[2][0] (288/3=96; x2 if 492),
            // fFoodDebt = RAND_LOW * aHungerStates[2][0] (168/3=56),
            // fWaterDebt = RAND_LOW * aThirstStates[2][0] (72/3=24), then
            // Math.random() > 0.95 -> CauseWound(RAND_LOW, RAND_LOW, 0, "", "").
            creature.sleepDebt = dmRand(DM_RAND.LOW, roll(rng)) * 96 * (conditions.includes(492) ? 2 : 1);
            creature.foodDebt = dmRand(DM_RAND.LOW, roll(rng)) * 56;
            creature.waterDebt = dmRand(DM_RAND.LOW, roll(rng)) * 24;
            if (roll(rng) > 0.95) {
                const bluntRaw = roll(rng); // first DM.Rand(RAND_LOW) argument
                const cutRaw = roll(rng); // second DM.Rand(RAND_LOW) argument
                creature.initialWoundUnresolved = true;
                creature.initialWound = simulateAIInitialWound(conditions, bluntRaw, cutRaw, rng);
            }
        }
        // AICreature.Spawn -> Move(false) (src/AICreature.as:246-251, 876-905):
        // the activity roll is the first Move draw; equipment/morale/sleep
        // branches remain deferred/blocked in later stages.
        const activityRoll = roll(rng);
        creature.activity = def.activities[Math.floor(activityRoll * def.activities.length)] ?? '';
        this.creatures.push(creature);
        this.leaveScentFor(creature, tile);
        return creature;
    }

    // Full mutable map-AI snapshot used by combat transactions. Every field that
    // combat/end-turn settlement may touch is deep-cloned, including future AI
    // wound/vitals placeholders, so rollback restores exact preflight state.
    captureState(): { creatures: MapCreature[]; forbidden: [string, number][]; nextId: number } {
        return {
            creatures: this.creatures.map((c) => ({
                ...c,
                home: { ...c.home },
                conditions: [...c.conditions],
                conditionStartMs: { ...c.conditionStartMs },
                immunities: [...c.immunities],
                factionRep: new Map(c.factionRep),
                waypoints: c.waypoints.map((p) => ({ ...p })),
                encounterQueue: [...c.encounterQueue],
                lastFail: c.lastFail ? { ...c.lastFail } : null,
                spied: c.spied === true,
                initialWound: c.initialWound ? { ...c.initialWound } : null,
                vitals: { ...c.vitals },
                wounds: c.wounds ? JSON.parse(JSON.stringify(c.wounds)) as Record<string, unknown> : null,
                equipment: c.equipment ? JSON.parse(JSON.stringify(c.equipment)) as AIEquipmentState : null,
            })),
            forbidden: [...this.forbidden.entries()],
            nextId: this.nextId,
        };
    }

    restoreState(snap: ReturnType<CreatureWorld['captureState']>): void {
        this.creatures.length = 0;
        for (const c of snap.creatures) {
            this.creatures.push({
                ...c,
                home: { ...c.home },
                conditions: [...c.conditions],
                conditionStartMs: { ...c.conditionStartMs },
                immunities: [...c.immunities],
                factionRep: new Map(c.factionRep),
                waypoints: c.waypoints.map((p) => ({ ...p })),
                encounterQueue: [...c.encounterQueue],
                lastFail: c.lastFail ? { ...c.lastFail } : null,
                spied: c.spied === true,
                initialWound: c.initialWound ? { ...c.initialWound } : null,
                vitals: { ...c.vitals },
                wounds: c.wounds ? JSON.parse(JSON.stringify(c.wounds)) as Record<string, unknown> : null,
                equipment: c.equipment ? JSON.parse(JSON.stringify(c.equipment)) as AIEquipmentState : null,
            });
        }
        this.forbidden.clear();
        for (const [k, v] of snap.forbidden) this.forbidden.set(k, v);
        this.nextId = snap.nextId;
    }

    spawnGroup(sourceId: number, tile: HexTile, rng: () => number = Math.random, tension = false): MapCreature[] {
        const source = this.data.sources.get(sourceId);
        if (!source || !this.data.templates.has(source.creatureId) || !this.canEnter(tile)) return [];
        const n = sourceGroupCount(source, rng, tension);
        const created: MapCreature[] = [];
        for (let i = 0; i < n; i++) {
            const c = this.spawn(source.creatureId, tile, rng, sourceId);
            if (c) created.push(c);
        }
        return created;
    }

    leaveScent(tile: HexTile, owner: string, scent: number, movesLeft: number, movesPerTurn: number): void {
        const value = scent - movesLeft / Math.max(1, movesPerTurn);
        if (value > tile.scent) {
            tile.scent = value;
            tile.scentOwner = owner;
        }
    }

    // PlayState.AlignCreatureToHex: max(1, nMovesPerTurn + fMovesPerTurnModifier)
    // divisor and m_fScent (both condition-modified) set on arrival.
    private leaveScentFor(c: MapCreature, tile: HexTile): void {
        const stats = computePlayerStats(this.game, conditionCountMap(c.conditions)).stats;
        const divisor = Math.max(1, this.template(c).movesPerTurn + stats.fMovesPerTurnModifier);
        this.leaveScent(tile, `ai:${c.id}`, stats.m_fScent, c.movesLeft, divisor);
    }

    decayScent(hours: number, raining: boolean): void {
        for (const tile of this.grid.tiles) {
            if (tile.scent > 0) tile.scent = Math.max(0, tile.scent - hours * (raining ? 2 : 1));
        }
    }

    // DM.CreateTension, with its original min-only count quirk and caps.
    createTension(visible: HexTile[], rng: () => number = Math.random): MapCreature[] {
        const candidates: HexTile[] = [];
        const nearbyFactionCounts = new Map<number, number>();
        for (const t of visible) {
            if (t.exploredState !== 0) continue;
            for (const neighbor of getHexRing(this.grid, point(t), 1)) {
                if (!neighbor) continue;
                // DM.CreateTension candidates check bPassable + !IsHexForbidden;
                // shop/barter tiles are not excluded at this step.
                if (neighbor.exploredState > 0 && neighbor.type.passable &&
                    (this.forbidden.get(key(neighbor.col, neighbor.row)) ?? 0) <= 0) {
                    candidates.push(neighbor);
                }
                for (const c of this.at(neighbor)) nearbyFactionCounts.set(c.faction, (nearbyFactionCounts.get(c.faction) ?? 0) + 1);
            }
        }
        if (!candidates.length) return [];
        const tile = candidates[Math.floor(roll(rng) * candidates.length)];
        if (hexDistance(point(tile), { x: 57, y: 194 }) <= 1) return [];
        const source = chooseCreatureSource(this.data, tile, rng);
        if (!source) return [];
        const template = this.data.templates.get(source.creatureId);
        if (!template) return [];
        if ((nearbyFactionCounts.get(template.faction) ?? 0) >= 6 || this.creatures.length >= 66) return [];
        // Source count expression is min + random() * (max-max): the random
        // draw still occurs even though the chosen count is always min.
        roll(rng);
        const count = Math.min(sourceGroupCount(source, rng, true), 66 - this.creatures.length);
        const out: MapCreature[] = [];
        for (let i = 0; i < count; i++) {
            const c = this.spawn(template.id, tile, rng, source.id);
            if (c) out.push(c);
        }
        return out;
    }

    // Encounter.HandleScavengeResponse lines 592-612: nearby AI creatures
    // with non-negative hidden morale redirect their home target to the player.
    alertScavenge(center: HexTile): MapCreature[] {
        const hit: MapCreature[] = [];
        const seen = new Set<number>();
        const tiles: (HexTile | null)[] = [center];
        for (let radius = 1; radius <= 4; radius++) tiles.push(...getHexRing(this.grid, point(center), radius));
        for (const tile of tiles) {
            if (!tile) continue;
            for (const c of this.at(tile)) {
                if (seen.has(c.id)) continue;
                const moraleHidden = this.fieldTotal(conditionCountMap(c.conditions), 'm_fMoraleHidden');
                if (moraleHidden >= 0) {
                    c.home = point(center);
                    seen.add(c.id);
                    hit.push(c);
                }
            }
        }
        return hit;
    }

    private template(c: MapCreature): CreatureTemplateDef {
        return this.data.templates.get(c.templateId)!;
    }

    visibleFor(c: MapCreature, timeOfDay: number): HexTile[] {
        const tile = this.grid.getTile(c.col, c.row);
        return tile ? this.visibility(c, tile, timeOfDay) : [];
    }

    private stepToward(from: HexTile, target: HexTile, passable: HexTile[], flee = false): HexTile {
        // AICreature.ApproachHex uses the ordered ring (N,NE,SE,S,SW,NW), not A*.
        let dx = target.x - from.x;
        let dy = target.y - from.y;
        if (flee) { dx = -dx; dy = -dy; }
        const ring = getHexRing(this.grid, point(from), 1);
        const valid = (n: number) => ring[n - 1] && passable.includes(ring[n - 1]!);
        let n = 0;
        if (dy < 0) {
            if (dx === 0 && valid(1)) n = 1;
            else if (dx > 0 && valid(2)) n = 2;
            else if (valid(6)) n = 6;
        } else if (dx === 0 && valid(4)) n = 4;
        else if (dx > 0 && valid(3)) n = 3;
        else if (valid(5)) n = 5;
        return n ? ring[n - 1]! : from;
    }

    // AICreature.GetHeading: vDirections index in [currentHex] + raw ring1 slots
    // (including null slots produced by GetHexRing on even rows).
    private heading(center: HexTile, destination: HexTile): string {
        const ring: (HexTile | null)[] = [center, ...getHexRing(this.grid, point(center), 1)];
        return DIRECTIONS[ring.indexOf(destination)] ?? "can't tell";
    }

    private visibility(c: MapCreature, at: HexTile, timeOfDay: number, stats?: ReturnType<typeof computePlayerStats>['stats']): HexTile[] {
        const s = stats ?? computePlayerStats(this.game, conditionCountMap(c.conditions)).stats;
        const light = at.type.lightLevels[timeOfDay] ?? 0;
        return getVisibleHexes(this.grid, point(at), Math.max(light * s.nVisionRange, 0) + at.type.vizIncrease, s.fMinLightLevel, timeOfDay);
    }

    private fieldTotal(conditions: Map<number, number>, field: string): number {
        let total = 0;
        for (const [id, count] of conditions) {
            if (count <= 0) continue;
            const def = this.game.conditions.get(id);
            if (!def) continue;
            const times = def.stackable ? count : 1;
            for (let i = 0; i < def.fieldNames.length; i++) {
                if (def.fieldNames[i] !== field) continue;
                const mod = Number(def.modifiers[i] ?? 0);
                if (Number.isFinite(mod)) total += mod * times;
            }
        }
        return total;
    }

    private ownerName(owner: string | null | undefined, playerName: string): string {
        if (!owner) return '';
        if (owner === 'player') return playerName;
        const match = /^ai:(\d+)$/.exec(owner);
        if (!match) return '';
        const c = this.creatures.find((x) => x.id === Number(match[1]));
        return c ? this.template(c).namePublic : '';
    }

    // A non-mutating preflight: any possible interaction needing Battle/Encounter stops
    // the WHOLE turn before AP, scent, date, player sleep or inventories change.
    planTurn(player: HexTile, playerConditions: Map<number, number>, timeOfDay: number, playerAsleep: boolean,
        rng: () => number = Math.random, hasGround?: (tile: HexTile) => boolean, hour = 6, playerName = '',
        playerInfo?: { morale?: number; modeMorale?: number; detection?: number },
        groundValue?: (tile: HexTile) => number): AIPlan {
        const steps: AIPlan['steps'] = [];
        const positions = new Map(this.creatures.map((c) => [c.id, this.grid.getTile(c.col, c.row)!]));
        const playerStats = computePlayerStats(this.game, playerConditions).stats;
        const playerVisibleTiles = getVisibleHexes(this.grid, point(player),
            Math.max((player.type.lightLevels[timeOfDay] ?? 0) * playerStats.nVisionRange, 0) + player.type.vizIncrease,
            playerStats.fMinLightLevel, timeOfDay);
        const has = (id: number) => (playerConditions.get(id) ?? 0) > 0;
        const block = (c: MapCreature, at: HexTile, kind: AIBlock['kind'], reason: string, encounterIds: number[] = []): AIPlan => ({
            steps: [], block: { kind, creatureId: c.id, templateId: c.templateId, at: point(at), reason, encounterIds },
        });
        // No actor may draw movement rolls while a spawn still needs CauseWound.
        const wounded = this.creatures.find((c) => c.initialWoundUnresolved);
        if (wounded) return block(wounded, positions.get(wounded.id)!, 'unresolved',
            wounded.initialWound?.reason ?? '生物初始伤口 EndTurn 结算未移植');
        for (const c of this.creatures) {
            const unresolved = this.unresolvedEndTurn(c);
            if (unresolved) return block(c, positions.get(c.id)!, 'unresolved', unresolved);
        }
        // PlayState sorts by m_fLeader ascending; DM.MoveCreatures processes last first.
        for (const c of [...this.creatures].sort((a, b) => b.leader - a.leader)) {
            const def = this.template(c);
            let from = positions.get(c.id)!;
            let ap = c.movesLeft;
            let guard = 0;
            if (ap > 0 && !c.asleep && c.conditions.includes(494) && hasGround && hasGround(from) && (from.barterTile ?? 0) === 0) {
                return block(c, from, 'unresolved', '当前地块搜刮/营地装备容量结算未移植');
            }
            while (ap > 0 && !c.asleep && guard++ < 32) {
                if (from === player && !c.conditions.includes(500))
                    return block(c, from, 'combat', '与玩家同格，需战斗/生物专属遭遇结算', def.encounterIds);
                // AICreature.Move (src/AICreature.as:898) rolls the activity first.
                let activity = def.activities[Math.floor(roll(rng) * def.activities.length)] ?? '';
                if (c.encounterQueue.length > 0) {
                    // Move's m_vEncQueue branch skips target/visibility work and
                    // calls HandleEncounter; world-session settles the queue and
                    // subtracts one AP per handled encounter after applyPlan.
                    steps.push({ id: c.id, from, to: from, cost: 0, activity, noAlign: true });
                    positions.set(c.id, from);
                    break;
                }
                const cond = conditionCountMap(c.conditions);
                let stats = computePlayerStats(this.game, cond).stats;
                // AICreature.Move: low-light blur condition 109 and moves-left clamp.
                const light = from.type.lightLevels[timeOfDay] ?? 0;
                const dark = light + stats.m_fLightLevel < stats.fMinLightLevel;
                let blur: 'add' | 'remove' | undefined;
                if (dark) {
                    if (!c.conditions.includes(109)) {
                        blur = 'add';
                        cond.set(109, 1);
                    }
                    if (ap - from.type.terrainCost > 1) ap = 1 + from.type.terrainCost;
                } else if (c.conditions.includes(109)) {
                    blur = 'remove';
                    cond.delete(109);
                }
                if (blur) stats = computePlayerStats(this.game, cond).stats;
                const visible = this.visibility(c, from, timeOfDay, stats);
                // DM.Rand(RAND_MID) is always consumed per Move call (moraleSituHidden).
                const midRaw = roll(rng);
                const midV = 2 * midRaw - 1;
                const midRoll = 0.5 * midV * midV * midV + 0.5;
                const has367 = c.conditions.includes(367);
                const has464 = c.conditions.includes(464);
                type HostileTarget = { kind: 'player' } | { kind: 'ai'; creature: MapCreature };
                let target: HostileTarget | null = null;
                let targetScore = 0;
                let sameFactionCount = 1;
                let positiveRep = 0;
                let hostileRep = 0;
                let leader: MapCreature | undefined;
                let adoptedHome: { x: number; y: number } | undefined;
                let trail: HexTile | null = null;
                let lootTarget: HexTile | null = null;
                let lootValue = 0;
                // AICreature.Move lines 958-974: forced player target for conditions 367/464.
                if (has367) {
                    if (!has(136)) target = { kind: 'player' };
                } else if (has464 && has(461) && playerAsleep) {
                    target = { kind: 'player' };
                }
                // AICreature.Move lines 975-1066: visible-tile/occupant order drives
                // same-faction leader selection, hostile target scoring, and gated
                // scent tracking (the last qualifying scent tile wins).
                for (const tile of visible) {
                    if (!tile) continue;
                    let tileHostileScore = 0;
                    const occupants: HostileTarget[] = [];
                    if (tile === player) occupants.push({ kind: 'player' });
                    for (const other of this.creatures) {
                        if (positions.get(other.id) === tile) occupants.push({ kind: 'ai', creature: other });
                    }
                    for (const occ of occupants) {
                        const isAi = occ.kind === 'ai';
                        if (isAi && occ.creature.id === c.id) continue;
                        if (has367 && (isAi || has(136))) continue;
                        if (has464) {
                            if (isAi) {
                                if (occ.creature.conditions.includes(460) || !occ.creature.asleep) continue;
                            } else if (has(460) || !playerAsleep) continue;
                        }
                        const occFaction = isAi ? occ.creature.faction : 0;
                        if (occFaction === c.faction) {
                            sameFactionCount++;
                            if (isAi && occ.creature.leader > c.leader &&
                                (!leader || occ.creature.leader > leader.leader) &&
                                !c.conditions.includes(495)) {
                                leader = occ.creature;
                                adoptedHome = { ...occ.creature.home };
                            }
                            continue;
                        }
                        let seen = false;
                        let targetCanSeeC = false;
                        let occMorale = 0;
                        let occModeMorale = 0;
                        if (isAi) {
                            const occStats = computePlayerStats(this.game, conditionCountMap(occ.creature.conditions)).stats;
                            seen = canDetect(
                                { asleep: c.asleep, detection: stats.m_fBaseDetectionLevel + c.detectionLevel, minLight: stats.fMinLightLevel },
                                { visibility: occStats.m_fVisibility, light: occStats.m_fLightLevel, tile }, timeOfDay,
                            );
                            targetCanSeeC = canDetect(
                                { asleep: occ.creature.asleep, detection: occStats.m_fBaseDetectionLevel + occ.creature.detectionLevel,
                                    minLight: occStats.fMinLightLevel },
                                { visibility: stats.m_fVisibility, light: stats.m_fLightLevel, tile: from }, timeOfDay,
                            );
                            occMorale = this.fieldTotal(conditionCountMap(occ.creature.conditions), 'm_fMorale');
                            occModeMorale = occ.creature.equipment?.equippedAttackMode?.morale ?? 0;
                        } else {
                            seen = canDetect(
                                { asleep: c.asleep, detection: stats.m_fBaseDetectionLevel + c.detectionLevel, minLight: stats.fMinLightLevel },
                                { visibility: playerStats.m_fVisibility, light: playerStats.m_fLightLevel, tile }, timeOfDay,
                            );
                            targetCanSeeC = canDetect(
                                { asleep: playerAsleep, detection: playerStats.m_fBaseDetectionLevel + (playerInfo?.detection ?? 0.25),
                                    minLight: playerStats.fMinLightLevel },
                                { visibility: stats.m_fVisibility, light: stats.m_fLightLevel, tile: from }, timeOfDay,
                            );
                            occMorale = playerInfo?.morale ?? this.fieldTotal(playerConditions, 'm_fMorale');
                            occModeMorale = playerInfo?.modeMorale ?? 0;
                        }
                        if (!seen) continue;
                        if (factionRep(c, occFaction) > 0) {
                            positiveRep++;
                            continue;
                        }
                        hostileRep++;
                        const dist = hexDistance(point(tile), point(from));
                        let score = c.conditions.includes(151) ? occModeMorale : occMorale;
                        if (!targetCanSeeC) score -= 1;
                        let mod = 1 + Math.max(3 - dist, 0) / 3;
                        if (score < 0) mod = -mod;
                        score *= 1 + mod;
                        tileHostileScore = score;
                        if ((score > targetScore && isAi) || target === null) {
                            target = isAi ? { kind: 'ai', creature: occ.creature } : { kind: 'player' };
                            targetScore = score;
                        }
                    }
                    if (tileHostileScore <= 0) {
                        const homeNow = adoptedHome ?? c.home;
                        if (c.conditions.includes(494) && groundValue && (tile.col !== homeNow.x || tile.row !== homeNow.y)) {
                            const value = groundValue(tile);
                            if (value > lootValue) { lootTarget = tile; lootValue = value; }
                        }
                        const owner = tile.scentOwner;
                        const ownerFaction = owner === 'player' ? 0 : this.creatures.find((x) => `ai:${x.id}` === owner)?.faction;
                        const sameFactionOwner = ownerFaction != null && ownerFaction === c.faction;
                        if (tile.scent > 0 && !sameFactionOwner && tile.scent >= stats.m_fTrackingThreshold && roll(rng) < 0.85) {
                            trail = tile;
                        }
                    }
                }
                // AICreature.Move lines 1067-1086: fallback leader search when no
                // same-faction ally was visible, counting record-high leaders in order.
                if (sameFactionCount === 1) {
                    for (const other of this.creatures) {
                        if (other.id === c.id || other.faction !== c.faction) continue;
                        if (other.leader > c.leader && (!leader || other.leader > leader.leader) &&
                            !c.conditions.includes(495) &&
                            hexDistance(point(positions.get(other.id)!), point(from)) <= 3) {
                            leader = other;
                            adoptedHome = { ...other.home };
                            sameFactionCount++;
                        }
                    }
                }
                const morale = this.fieldTotal(conditionCountMap(c.conditions), 'm_fMorale');
                const moraleHidden = this.fieldTotal(conditionCountMap(c.conditions), 'm_fMoraleHidden');
                const modeMorale = c.equipment?.equippedAttackMode?.morale ?? 0;
                const moraleSituHidden = morale + modeMorale + sameFactionCount * 0.2 +
                    positiveRep * 0.1 - hostileRep * 0.1 + moraleHidden + (midRoll - 0.5) * 0.5;
                const ring = getHexRing(this.grid, point(from), 1).filter((t): t is HexTile => !!t);
                const passable = ring.filter((t) => this.canCreatureEnter(c, t));
                let to: HexTile | null = null;
                let specific = false;
                let stepHome: { x: number; y: number } | undefined = adoptedHome;
                let stepHeadHomeSleep: boolean | undefined;
                let targetTo: HexTile | null = null;
                let targetActivity: string | null = null;
                let targetSetMovesLeftZero = false;
                if (target) {
                    const targetTile = target.kind === 'player' ? player : positions.get(target.creature.id)!;
                    const targetName = target.kind === 'player' ? playerName : this.template(target.creature).namePublic;
                    if (moraleSituHidden - targetScore >= 0) {
                        if (targetTile === from) {
                            targetTo = from;
                            targetActivity = 'engaging ' + targetName;
                            targetSetMovesLeftZero = true;
                        } else {
                            targetTo = this.stepToward(from, targetTile, passable);
                            targetActivity = 'following ' + targetName;
                        }
                    } else {
                        targetTo = this.stepToward(from, targetTile, passable, true);
                        if (targetTo === from) {
                            const pick = roll(rng);
                            targetTo = passable.length ? passable[Math.floor(pick * passable.length)] : from;
                        }
                        targetActivity = 'fleeing ' + targetName;
                    }
                }
                // AICreature.TimeToSleep (src/AICreature.as:1410-1437): >144 always,
                // <96 never; middle gate still consumes Math.random() even at chance 0.
                const timeToSleep = (): boolean => {
                    if (c.sleepDebt > 144) return true;
                    if (c.sleepDebt < 96) return false;
                    let sleepChance = 0;
                    if (c.conditions.includes(492)) {
                        if (hour > 5 && hour < 21) sleepChance = 0.5 + (hour - 5) / 8;
                    } else if (hour < 6) sleepChance = 0.75 + hour / 8;
                    else if (hour > 22) sleepChance = 0.5 + (hour - 22) / 8;
                    return roll(rng) < sleepChance;
                };
                const waypoint = c.waypoints[0];
                if (targetTo) {
                    to = targetTo;
                    specific = true;
                    activity = targetActivity ?? activity;
                    if (targetSetMovesLeftZero) {
                        steps.push({ id: c.id, from, to: from, cost: 0, activity, home: stepHome, blur,
                            fatigue: 0, noAlign: true, setMovesLeftZero: true });
                        positions.set(c.id, from);
                        ap = 0;
                        break;
                    }
                } else if (c.headHomeSleep || timeToSleep()) {
                    const homeCoords = adoptedHome ?? c.home;
                    const home = this.grid.getTile(homeCoords.x, homeCoords.y);
                    if (!home) return block(c, from, 'unresolved', '生物巢穴不存在');
                    if (home === from) {
                        steps.push({ id: c.id, from, to: from, cost: 0, activity: 'unconscious.',
                            home: stepHome, blur, fatigue: 0, noAlign: true, setMovesLeftZero: true,
                            sleepAtHome: true });
                        positions.set(c.id, from);
                        ap = 0;
                        break;
                    }
                    stepHeadHomeSleep = true;
                    to = this.stepToward(from, home, passable);
                    specific = true;
                    activity = this.heading(from, to);
                } else if (waypoint) {
                    const destination = this.grid.getTile(waypoint.x, waypoint.y);
                    if (!destination) return block(c, from, 'unresolved', '路径点位于地图外', [waypoint.encounterId]);
                    if (destination === from && waypoint.encounterId > 0) {
                        const issue = aiTriggeredEncounterIssue(this.game, waypoint.encounterId);
                        if (issue) return block(c, from, 'encounter', `路径点触发专属遭遇尚未支持: ${issue}`, [waypoint.encounterId]);
                        // AICreature.Move recurses after pushing the waypoint encounter,
                        // consuming a second activity roll before HandleEncounter.
                        const nextActivity = def.activities[Math.floor(roll(rng) * def.activities.length)] ?? '';
                        steps.push({ id: c.id, from, to: from, cost: 0, activity: nextActivity, noAlign: true, arrivedWaypoint: true });
                        positions.set(c.id, from);
                        break;
                    }
                    to = this.stepToward(from, destination, passable);
                    specific = true;
                    activity = this.heading(from, to);
                } else if (leader) {
                    const leaderTile = positions.get(leader.id)!;
                    specific = true;
                    if (leaderTile === from) {
                        activity = `waiting for ${this.template(leader).namePublic}.`;
                        steps.push({ id: c.id, from, to: from, cost: 0, activity, home: stepHome, blur,
                            fatigue: 0, noAlign: true, setMovesLeftZero: true });
                        positions.set(c.id, from);
                        ap = 0;
                        break;
                    }
                    to = this.stepToward(from, leaderTile, passable);
                    activity = `following ${this.template(leader).namePublic}.`;
                } else if (c.conditions.includes(493) && trail) {
                    to = trail;
                    if (hexDistance(point(trail), point(from)) > 1) to = this.stepToward(from, trail, passable);
                    specific = true;
                    const ownerName = this.ownerName(trail.scentOwner, playerName);
                    activity = 'following tracks' + (ownerName ? ` of ${ownerName}` : '');
                } else if (c.conditions.includes(494) && lootTarget) {
                    to = this.stepToward(from, lootTarget, passable);
                    specific = true;
                    activity = this.heading(from, to);
                } else if (c.conditions.includes(494) && c.headHomeLoot) {
                    const homeCoords = adoptedHome ?? c.home;
                    const home = this.grid.getTile(homeCoords.x, homeCoords.y);
                    if (!home) return block(c, from, 'unresolved', '生物巢穴不存在');
                    if (home === from) {
                        return block(c, from, 'unresolved', '生物回巢存放战利品；物品所有权/装备容量结算未移植');
                    }
                    to = this.stepToward(from, home, passable);
                    specific = true;
                    activity = this.heading(from, to);
                }
                if (!to && !specific) {
                    const pick = roll(rng);
                    to = passable.length ? passable[Math.floor(pick * passable.length)] : null;
                }
                if (!to || !this.canCreatureEnter(c, to)) {
                    const pick = roll(rng);
                    to = passable.length ? passable[Math.floor(pick * passable.length)] : null;
                }
                if (!to || !this.canCreatureEnter(c, to)) to = from;
                if (to !== from && c.conditions.includes(494) && hasGround && hasGround(from) &&
                    from.col === c.home.x && from.row === c.home.y) {
                    return block(c, from, 'unresolved', '生物离巢可能存取战利品；物品所有权未移植');
                }
                if (c.conditions.includes(494) && hasGround && hasGround(to) && (to.barterTile ?? 0) === 0) {
                    return block(c, to, 'unresolved', '搜刮地面/营地与装备容量结算未移植');
                }
                const homeAfter = stepHome ?? c.home;
                if (c.conditions.includes(494) && to.col === homeAfter.x && to.row === homeAfter.y) {
                    return block(c, to, 'unresolved', '生物回巢存取战利品；物品所有权未移植');
                }
                const wakesSleepingPlayer = playerAsleep && to !== player &&
                    hexDistance(point(to), point(player)) === 1 && playerVisibleTiles.includes(to);
                if (playerAsleep && to === player) {
                    return block(c, to, 'combat', '睡眠时生物进入玩家所在格，战斗边界尚未结算', def.encounterIds);
                }
                let arrivedWaypoint = false;
                if (waypoint) {
                    const destination = this.grid.getTile(waypoint.x, waypoint.y);
                    if (destination && to === destination) {
                        if (waypoint.encounterId > 0) {
                            const issue = aiTriggeredEncounterIssue(this.game, waypoint.encounterId);
                            if (issue) return block(c, to, 'encounter', `路径点到达触发专属遭遇尚未支持: ${issue}`, [waypoint.encounterId]);
                            // Waypoint arrival recurses into Move before terrain cost/Align;
                            // the recursive Move handles the queued encounter for 1 AP.
                            const nextActivity = def.activities[Math.floor(roll(rng) * def.activities.length)] ?? '';
                            steps.push({ id: c.id, from, to, cost: 0, activity: nextActivity, noAlign: true, arrivedWaypoint: true });
                            positions.set(c.id, to);
                            break;
                        }
                        arrivedWaypoint = true;
                    }
                }
                // No progress is possible, but staying on the same tile still spends its terrain cost.
                if ([...positions].some(([id, t]) => id !== c.id && t === to && this.creatures.find((x) => x.id === id)?.faction !== c.faction)) {
                    return block(c, to, 'combat', '进入其他阵营生物所在格将触发战斗', def.encounterIds);
                }
                const cost = to.type.terrainCost;
                steps.push({ id: c.id, from, to, cost, activity, home: stepHome, blur,
                    fatigue: stats.m_fFatigueModifier, headHomeSleep: stepHeadHomeSleep,
                    ...(wakesSleepingPlayer ? { wakesSleepingPlayer: true } : {}),
                    ...(arrivedWaypoint ? { arrivedWaypoint: true } : {}) });
                positions.set(c.id, to);
                from = to;
                ap -= cost;
                if (wakesSleepingPlayer) { ap = 0; break; }
                if (to === player) break;
            }
            if (guard >= 32 && ap > 0) return block(c, from, 'unresolved', '生物单回合移动安全上限触发');
        }
        return { steps, block: null };
    }

    // PlayState.AlignCreatureToHex for AICreature: old tile condIds removed,
    // destination tile condIds added, JustMoved(98) set unless hidden, scent
    // deposited with the pre-alignment stats/movesLeft. AI camp condition 394
    // requires AICreature's own camp slot/GetCamp RNG and remains deferred.
    alignCreatureToTile(c: MapCreature, oldTile: HexTile | null, newTile: HexTile, nowMs: number): void {
        const stats = computePlayerStats(this.game, conditionCountMap(c.conditions)).stats;
        const divisor = Math.max(1, this.template(c).movesPerTurn + stats.fMovesPerTurnModifier);
        const scent = stats.m_fScent;
        const movesLeft = c.movesLeft;
        for (const id of oldTile?.type.condIds ?? []) {
            if (id <= 0) continue;
            const at = c.conditions.indexOf(id);
            if (at >= 0) {
                c.conditions.splice(at, 1);
                if (!c.conditions.includes(id)) delete c.conditionStartMs[id];
            }
        }
        for (const id of newTile.type.condIds) {
            if (id <= 0) continue;
            if (!c.conditions.includes(id)) {
                c.conditions.push(id);
                const def = this.game.conditions.get(id);
                if (def && def.duration > 0) c.conditionStartMs[id] = nowMs;
            } else {
                const def = this.game.conditions.get(id);
                if (def && def.duration > 0 && def.resetTimer) c.conditionStartMs[id] = nowMs;
            }
        }
        if (!c.conditions.includes(120) && !c.conditions.includes(121)) {
            if (!c.conditions.includes(98)) c.conditions.push(98);
            c.conditionStartMs[98] = nowMs;
        }
        this.leaveScent(newTile, `ai:${c.id}`, scent, movesLeft, divisor);
    }

    applyPlan(plan: AIPlan, nowMs = 0): void {
        if (plan.block) return;
        // AICreature.Move resets m_bSpied at the start of each creature's turn.
        for (const c of this.creatures) c.spied = false;
        for (const step of plan.steps) {
            const c = this.creatures.find((e) => e.id === step.id);
            if (!c) continue;
            const oldTile = this.grid.getTile(c.col, c.row);
            if (step.blur === 'add' && !c.conditions.includes(109)) c.conditions.push(109);
            else if (step.blur === 'remove') c.conditions = c.conditions.filter((id) => id !== 109);
            if (step.home) c.home = { ...step.home };
            c.movesLeft -= step.cost;
            if (step.setMovesLeftZero) c.movesLeft = 0;
            if (step.sleepAtHome) setAIAsleep(c, this.game, true, { nowMs });
            if (step.headHomeSleep) c.headHomeSleep = true;
            if (step.arrivedWaypoint) {
                const wp = c.waypoints[0];
                if (wp && wp.encounterId > 0) c.encounterQueue.push(wp.encounterId);
                c.waypoints.shift();
            }
            if (step.cost && step.fatigue) c.sleepDebt += step.cost * step.fatigue;
            c.col = step.to.col;
            c.row = step.to.row;
            c.activity = step.activity;
            if (step.noAlign) continue;
            // AICreature.Move subtracts terrain cost before AlignCreatureToHex.
            this.alignCreatureToTile(c, oldTile, step.to, nowMs);
            if (c.lastFailTimer < 0) c.lastFail = null;
        }
    }

    private aiEncumberance(c: MapCreature): number | null {
        const equipment = c.equipment;
        if (!equipment) return null;
        const byUid = new Map(equipment.inventory.items.map((item) => [item.uid, item]));
        const weightPlusContents = (uid: number): number => {
            const item = byUid.get(uid);
            if (!item) return 0;
            let total = this.game.items.get(item.defId)?.weight ?? 0;
            for (const childUid of item.contents) total += weightPlusContents(childUid);
            return total;
        };
        let total = 0;
        for (const [slot, levels] of equipment.inventory.slots) {
            if (slot < 100 && !SLOT_DEFS[slot]?.carried) continue;
            for (const level of levels) for (const uid of level) total += weightPlusContents(uid);
        }
        return total;
    }

    // Creature.EndTurn / AICreature.EndTurn: condition Update, wounds, debts,
    // sleep/wake setter, recovery, move refill and UpdateStatus thresholds.
    endTurn(hours: number, _weather?: { bPrecip: boolean; fTemp: number }, nowMs?: number,
        rng: () => number = Math.random): string | null {
        for (const c of this.creatures) {
            const refusal = this.unresolvedEndTurn(c);
            if (refusal) return refusal;
        }
        const stamp = nowMs != null && Number.isFinite(nowMs) ? nowMs : 0;
        for (const c of this.creatures) {
            const def = this.template(c);
            if (hours > 0) {
                processAITimedConditions(this.game, c, stamp, rng);
                if (c.conditions.includes(106)) removeAICondition(this.game, c, 106, { nowMs: stamp, rng });
                const ctx = new AIWoundContext(this.game, c, {
                    nowMs: () => stamp,
                    encumberance: () => this.aiEncumberance(c),
                });
                ctx.endTurn(hours, rng, stamp);
                const stats = computePlayerStats(this.game, conditionCountMap(c.conditions)).stats;
                if (stats.fFoodConsumptionRate > 0) c.foodDebt += hours * stats.fFoodConsumptionRate;
                if (stats.fWaterConsumptionRate > 0) c.waterDebt += hours * stats.fWaterConsumptionRate;
                if (c.asleep) {
                    c.hoursSlept += hours;
                    c.sleepDebt = c.sleepDebt * (7 - c.hoursSlept * stats.fSleepQuality) / 7;
                    if (c.sleepDebt <= 0) {
                        c.sleepDebt = 0;
                        setAIAsleep(c, this.game, false, { nowMs: stamp, rng });
                    }
                } else {
                    if (c.sleepDebt <= 0) c.sleepDebt = 0;
                    c.sleepDebt += hours;
                    c.hoursSlept = 0;
                }
                const afterSleepStats = computePlayerStats(this.game, conditionCountMap(c.conditions)).stats;
                if (c.movesLeft < 0) c.movesLeft = 0;
                if (!c.conditions.includes(376)) {
                    c.reserveRemaining += c.movesLeft;
                    c.reserveRemaining = Math.min(afterSleepStats.m_fMoveReserve, c.reserveRemaining);
                    const cap = def.movesPerTurn + afterSleepStats.fMovesPerTurnModifier;
                    c.movesLeft += cap * hours / HOURS_PER_TURN;
                    if (c.movesLeft > cap) c.movesLeft = cap;
                    if (c.movesLeft < -50) c.movesLeft = 0;
                    else if (c.movesLeft < 1) c.movesLeft = 1;
                    if (c.reserveRemaining < 0) c.reserveRemaining = 0;
                }
                if (c.vitals.blood < 1) {
                    let factor = 10 - 10 * (1 - (1 - c.vitals.blood));
                    if (factor < 1) factor = 1;
                    c.vitals.blood += hours * afterSleepStats.m_fBloodRestoreRate * factor;
                }
                if (c.vitals.immune < 1) c.vitals.immune += hours * afterSleepStats.m_fImmuneRestoreRate;
                if (c.vitals.blood > 1) c.vitals.blood = 1;
                if (c.vitals.immune > 1) c.vitals.immune = 1;
            }
            updateAIStatus(this.game, c, this.aiEncumberance(c), { nowMs: stamp, rng });
            c.detectionLevel = 0.25;
            if (c.foodDebt < 0) c.foodDebt = 0;
            if (c.waterDebt < 0) c.waterDebt = 0;
            c.lastFailTimer--;
        }
        return null;
    }

    private unresolvedEndTurn(c: MapCreature): string | null {
        if (c.initialWoundUnresolved) return c.initialWound?.reason ?? '生物初始伤口 EndTurn 结算未移植';
        for (const id of new Set(c.conditions)) {
            const def = this.game.conditions.get(id);
            if (!def || def.duration <= 0) continue;
            if (def.stackable && !Number.isFinite(c.conditionStartMs[id]))
                return `生物可叠加定时条件 ${id} 缺少起始时间`;
        }
        const timed = validateAITimedConditions(this.game, c);
        if (timed) return `生物定时条件 Update 结算未移植: ${timed}`;
        return null;
    }
}
