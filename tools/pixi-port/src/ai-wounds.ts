import type { MapCreature } from './creature-world';
import type { GameData } from './game-data';
import { aiEncounterPreconditionsOk } from './ai-encounters';
import { HUNGER_STATES, RESTED_STATES, THIRST_STATES, computePlayerStats, isStatModifierField } from './world-core';
import { WoundSystem, type WoundHost, type WoundRuntime } from './wounds';

export type AIWoundSlotState = {
    id: number;
    cut: number;
    blunt: number;
    bleed: number;
    infection: number;
    pain: number;
    cutOld: number;
    bluntOld: number;
    infectOld: number;
    staunched: boolean;
    splinted: boolean;
    healed: boolean;
    infectionConditions: number[];
    cutArmor: number;
    bluntArmor: number;
    conditions: [number, number][];
    conditionStartMs: [number, number][];
};
export type AIWoundState = { version: 1; slots: AIWoundSlotState[] };

export function isAIWoundState(value: unknown): value is AIWoundState {
    return !!value && typeof value === 'object' &&
        (value as { version?: unknown }).version === 1 &&
        Array.isArray((value as { slots?: unknown }).slots);
}

export function serializeAIWoundState(wounds: WoundSystem): AIWoundState {
    const captured = wounds.captureState();
    const slots: AIWoundSlotState[] = [];
    for (const w of wounds.slots) {
        const snap = captured.get(w.def.id);
        if (!snap) continue;
        slots.push({
            id: w.def.id,
            cut: snap.cut, blunt: snap.blunt, bleed: snap.bleed, infection: snap.infection, pain: snap.pain,
            cutOld: snap.cutOld, bluntOld: snap.bluntOld, infectOld: snap.infectOld,
            staunched: snap.staunched, splinted: snap.splinted, healed: snap.healed,
            infectionConditions: [...snap.infectionConditions],
            cutArmor: snap.cutArmor, bluntArmor: snap.bluntArmor,
            conditions: [...snap.conditions.entries()],
            conditionStartMs: [...snap.conditionStartMs.entries()],
        });
    }
    return { version: 1, slots };
}

export function restoreAIWoundState(wounds: WoundSystem, state: AIWoundState): void {
    for (const slot of state.slots) {
        const w = wounds.getWound(slot.id);
        if (!w) continue;
        w.cut = slot.cut; w.blunt = slot.blunt; w.bleed = slot.bleed;
        w.infection = slot.infection; w.pain = slot.pain;
        w.cutOld = slot.cutOld; w.bluntOld = slot.bluntOld; w.infectOld = slot.infectOld;
        w.staunched = slot.staunched; w.splinted = slot.splinted; w.healed = slot.healed;
        w.infectionConditions = [...slot.infectionConditions];
        w.cutArmor = slot.cutArmor; w.bluntArmor = slot.bluntArmor;
        w.conditions = new Map(slot.conditions);
        w.conditionStartMs = new Map(slot.conditionStartMs);
    }
}


export type AIConditionDelta = { added: number[]; removed: number[]; draws: number };

const aiStatusGuard = new WeakSet<MapCreature>();
const aiAsleepGuard = new WeakSet<MapCreature>();

export function aiConditionCount(c: MapCreature, id: number): number {
    let n = 0;
    for (const v of c.conditions) if (v === id) n++;
    return n;
}

function aiRemoveAllOccurrences(c: MapCreature, id: number): void {
    c.conditions = c.conditions.filter((v) => v !== id);
    delete c.conditionStartMs[id];
}

function aiConditionEffectsSupported(data: GameData, id: number, seen = new Set<number>()): string | null {
    if (seen.has(id)) return null;
    seen.add(id);
    const def = data.conditions.get(id);
    if (!def) return `条件 ${id} 不存在`;
    for (const eff of def.effects) {
        if (eff.method === 'ChainCondition' || eff.method === 'ArmorWound' || eff.method === 'SetImmunity') continue;
        return `条件 ${id}(${def.name}) 的效果 ${eff.method} 未结算`;
    }
    for (const next of def.idNext) {
        if (next === 0) continue;
        const issue = aiConditionEffectsSupported(data, Math.abs(next), seen);
        if (issue) return issue;
    }
    for (const th of def.thresholds) {
        for (const c of th.conditions) {
            if (c === 0) continue;
            const issue = aiConditionEffectsSupported(data, Math.abs(c), seen);
            if (issue) return issue;
        }
    }
    return null;
}

export function validateAITimedConditions(data: GameData, c: MapCreature): string | null {
    for (const id of new Set(c.conditions)) {
        const def = data.conditions.get(id);
        if (!def || def.duration <= 0) continue;
        if (!Number.isFinite(c.conditionStartMs[id])) return `AI 定时条件 ${id} 缺少起始时间`;
        const issue = aiConditionEffectsSupported(data, id);
        if (issue) return `AI 定时条件 ${id} 的 Update 结算未移植: ${issue}`;
        for (const next of def.idNext) {
            if (next !== 0 && !data.conditions.has(Math.abs(next)))
                return `AI 定时条件 ${id} 的后续条件 ${Math.abs(next)} 未定义`;
        }
    }
    return null;
}

export function setAIAsleep(c: MapCreature, data: GameData, value: boolean,
    opts: { nowMs?: number; rng?: () => number } = {}): {
        asleep: boolean; roll: number | null; chance: number | null; removedCondition18: boolean;
    } {
    const rng = opts.rng ?? Math.random;
    const nowMs = opts.nowMs ?? 0;
    if (!value) {
        const stats = computePlayerStats(data, conditionCountMapAI(c)).stats;
        const chance = 1 - stats.fSleepQuality + Math.max(0, (7 + 8 - c.sleepDebt) / 7);
        const roll = rng();
        let removedCondition18 = false;
        if (roll < chance) {
            c.asleep = false;
            if (c.conditions.includes(18)) {
                aiRemoveAllOccurrences(c, 18);
                const afterStats = computePlayerStats(data, conditionCountMapAI(c)).stats;
                const template = data.creatures.templates.get(c.templateId);
                c.movesLeft = (template?.movesPerTurn ?? c.movesLeft) + afterStats.fMovesPerTurnModifier;
                removedCondition18 = true;
            }
        }
        return { asleep: c.asleep, roll, chance, removedCondition18 };
    }
    if (c.asleep) return { asleep: true, roll: null, chance: null, removedCondition18: false };
    c.asleep = true;
    c.hoursSlept = 0;
    if (!aiAsleepGuard.has(c)) {
        aiAsleepGuard.add(c);
        try {
            addAICondition(data, c, 18, { nowMs, rng });
            addAICondition(data, c, 143, { nowMs, rng });
            addAICondition(data, c, 147, { nowMs, rng });
        } finally {
            aiAsleepGuard.delete(c);
        }
        updateAIStatus(data, c, null, { nowMs });
    }
    return { asleep: true, roll: null, chance: null, removedCondition18: false };
}

function conditionCountMapAI(c: MapCreature): Map<number, number> {
    const m = new Map<number, number>();
    for (const id of c.conditions) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
}

function applyAIField(data: GameData, c: MapCreature, field: string, delta: number,
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    if (!field || delta === 0) return;
    const rng = opts.rng ?? Math.random;
    if (field === 'fSleepDebt') { c.sleepDebt += delta; return; }
    if (field === 'fFoodDebt') { c.foodDebt += delta; return; }
    if (field === 'fWaterDebt') { c.waterDebt += delta; return; }
    if (field === 'fCoreTemp') { c.vitals.coreTemp += delta; return; }
    if (field === 'm_fBloodLeft') { c.vitals.blood += delta; return; }
    if (field === 'm_fImmuneLeft') { c.vitals.immune += delta; return; }
    if (field === 'm_fPainLeft') { c.vitals.pain += delta; return; }
    if (field === 'm_fMovesLeft') { c.movesLeft += delta; return; }
    if (field === 'Asleep') {
        const value = delta > 0;
        setAIAsleep(c, data, value, opts);
        return;
    }
    if (field === 'KnockDown') {
        if (delta > 0) {
            addAICondition(data, c, 143, opts);
            addAICondition(data, c, 147, opts);
        }
        return;
    }
    if (field === 'Crippled') {
        return; // equipment drop/splint is an AI equipment boundary handled by combat/death paths
    }
    if (field === 'TriggerEncounter') {
        // AICreature.set TriggerEncounter: negative values (condition removal) are ignored.
        if (delta > 0) {
            const id = Math.trunc(delta);
            const enc = data.encounters.get(id);
            if (enc && aiEncounterPreconditionsOk(data, c, enc)) c.encounterQueue.push(id);
        }
        return;
    }
    if (field === 'EmptyGroundSlot') return; // AI has no private ground-slot item in this port
    if (isStatModifierField(field)) return;
    void rng;
}

function applyAISetWaypoint(c: MapCreature, params: string[]): void {
    if (params.length < 4) return;
    const x = Number(params[0]);
    const y = Number(params[1]);
    const encounterId = Number(params[2]);
    const setHome = params[3] !== '0' && params[3] !== '' && params[3] !== 'false';
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(encounterId)) return;
    if (setHome) c.home = { x: Math.trunc(x), y: Math.trunc(y) };
    c.waypoints.push({ x: Math.trunc(x), y: Math.trunc(y), encounterId: Math.trunc(encounterId) });
}

function applyAIConditionEffects(data: GameData, c: MapCreature, id: number, positive: boolean,
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    const def = data.conditions.get(id);
    if (!def) return;
    for (const eff of def.effects) {
        if (eff.method === 'SetImmunity') {
            for (const raw of eff.params) {
                let cid = Number(raw);
                if (!Number.isFinite(cid) || cid === 0) continue;
                if (!positive) cid = -cid;
                if (cid > 0) {
                    if (!c.immunities.includes(cid)) c.immunities.push(cid);
                } else if (c.immunities.includes(-cid)) {
                    c.immunities = c.immunities.filter((v) => v !== -cid);
                }
            }
        } else if (eff.method === 'ChainCondition') {
            for (const raw of eff.params) {
                let cid = Number(raw);
                if (!Number.isFinite(cid) || cid === 0) continue;
                if (!positive) cid = -cid;
                if (cid > 0) addAICondition(data, c, cid, opts);
                else removeAICondition(data, c, -cid, opts);
            }
        } else if (eff.method === 'SetWaypoint') {
            if (positive) applyAISetWaypoint(c, eff.params);
        }
        // ArmorWound is derived from active condition list by aiEquipmentArmor/aiArmorTotals.
    }
}

// Creature.Initialize applies rolled base conditions through AddCondition. The
// port derives stat modifiers and armor from the condition list, but the
// immediate SetImmunity/ChainCondition/SetWaypoint/TriggerEncounter hooks must
// still run at spawn (templates 19-22 carry SetWaypoint base conditions).
export function applyAIBaseConditionEffects(data: GameData, c: MapCreature, ids: number[],
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    for (const id of ids) {
        const def = data.conditions.get(id);
        if (!def) continue;
        for (let i = 0; i < def.fieldNames.length; i++) {
            if (def.fieldNames[i] !== 'TriggerEncounter') continue;
            const mod = Number(def.modifiers[i] ?? 0);
            if (Number.isFinite(mod) && mod !== 0) applyAIField(data, c, 'TriggerEncounter', mod, opts);
        }
        for (const eff of def.effects) {
            if (eff.method === 'ArmorWound') continue;
            if (eff.method === 'SetImmunity') {
                for (const raw of eff.params) {
                    const cid = Number(raw);
                    if (Number.isFinite(cid) && cid > 0 && !c.immunities.includes(cid)) c.immunities.push(cid);
                }
            } else if (eff.method === 'ChainCondition') {
                for (const raw of eff.params) {
                    const cid = Number(raw);
                    if (Number.isFinite(cid) && cid > 0) addAICondition(data, c, cid, opts);
                }
            } else if (eff.method === 'SetWaypoint') {
                applyAISetWaypoint(c, eff.params);
            }
        }
    }
}

export function addAICondition(data: GameData, c: MapCreature, id: number,
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    if (!Number.isInteger(id) || id <= 0) return;
    if (c.immunities.includes(id)) return;
    const def = data.conditions.get(id);
    if (!def) return;
    const count = aiConditionCount(c, id);
    const next = count + 1;
    if (!def.stackable && count > 0) {
        if (!def.permanent && def.resetTimer) c.conditionStartMs[id] = opts.nowMs ?? 0;
        return;
    }
    if (!def.permanent && (def.resetTimer || next === 1)) c.conditionStartMs[id] = opts.nowMs ?? 0;
    c.conditions.push(id);
    if (next === 1 || def.stackable) {
        for (let i = 0; i < def.fieldNames.length; i++) {
            const mod = Number(def.modifiers[i] ?? 0);
            if (!Number.isFinite(mod)) continue;
            applyAIField(data, c, def.fieldNames[i], mod, opts);
        }
        applyAIConditionEffects(data, c, id, true, opts);
    }
    for (const th of def.thresholds) {
        if (next === th.stack) {
            for (const cond of th.conditions) {
                if (cond > 0) addAICondition(data, c, cond, opts);
                else if (cond < 0) removeAICondition(data, c, -cond, opts);
            }
        }
    }
}

export function removeAICondition(data: GameData, c: MapCreature, id: number,
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    if (!Number.isInteger(id) || id <= 0) return;
    const def = data.conditions.get(id);
    if (!def) return;
    const count = aiConditionCount(c, id);
    if (count <= 0) return;
    let working = count;
    if (def.removeAll && working > 1) working = 1;
    if (def.stackable) {
        const at = c.conditions.indexOf(id);
        if (at >= 0) c.conditions.splice(at, 1);
        working -= 1;
    } else {
        c.conditions = c.conditions.filter((v) => v !== id);
        working = 0;
    }
    if (working <= 0) delete c.conditionStartMs[id];
    if (working === 0 || def.stackable) {
        if (working >= 0) {
            for (let i = 0; i < def.fieldNames.length; i++) {
                const mod = Number(def.modifiers[i] ?? 0);
                if (!Number.isFinite(mod)) continue;
                applyAIField(data, c, def.fieldNames[i], -mod, opts);
            }
            applyAIConditionEffects(data, c, id, false, opts);
        }
    }
    for (const th of def.thresholds) {
        if (working === th.stack - 1) {
            for (const cond of th.conditions) {
                if (cond > 0) removeAICondition(data, c, cond, opts);
                else if (cond < 0) addAICondition(data, c, -cond, opts);
            }
        }
    }
}

export function processAITimedConditions(data: GameData, c: MapCreature, nowMs: number,
    rng: () => number = Math.random): AIConditionDelta {
    const removed: number[] = [];
    const added: number[] = [];
    let draws = 0;
    for (const id of [...new Set(c.conditions)]) {
        if (!c.conditions.includes(id)) continue;
        const def = data.conditions.get(id);
        if (!def || def.duration <= 0 || def.permanent) continue;
        const start = c.conditionStartMs[id];
        if (!Number.isFinite(start)) throw Error(`AI 定时条件 ${id} 缺少起始时间`);
        if (nowMs - start < def.duration * 3600000) continue;
        if (def.stackable) {
            while (aiConditionCount(c, id) > 1) removeAICondition(data, c, id, { nowMs, rng });
        }
        const had = c.conditions.includes(id);
        if (had) removeAICondition(data, c, id, { nowMs, rng });
        removed.push(id);
        let idx = 0;
        for (const nextId of def.idNext) {
            if (nextId !== 0) {
                const roll = rng();
                draws++;
                const chance = def.chanceNext[idx] ?? Number.NaN;
                if (roll < chance) {
                    if (nextId > 0) {
                        addAICondition(data, c, Math.abs(nextId), { nowMs, rng });
                        added.push(Math.abs(nextId));
                    } else {
                        removeAICondition(data, c, Math.abs(nextId), { nowMs, rng });
                        removed.push(Math.abs(nextId));
                    }
                }
            }
            if (def.chanceNext.length > idx + 1) idx++;
        }
    }
    return { added, removed, draws };
}

function setAIPointer(data: GameData, c: MapCreature, group: Set<number>, desired: number,
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    const active = [...new Set(c.conditions)].filter((id) => group.has(id));
    if (active.length === 1 && active[0] === desired) return;
    for (const id of active) {
        if (id !== desired) removeAICondition(data, c, id, opts);
    }
    if (!c.conditions.includes(desired)) addAICondition(data, c, desired, opts);
}

const AI_REST_GROUP = new Set([6, 7, 8, 103]);
const AI_HUNGER_GROUP = new Set([2, 3, 4, 5, 104]);
const AI_THIRST_GROUP = new Set([32, 31, 30, 62, 105]);
const AI_LOAD_GROUP = new Set([56, 55, 54, 102]);
const AI_TEMP_GROUP = new Set([15, 14, 13, 570, 63, 12, 11, 10, 9]);
const AI_BLOOD_GROUP = new Set([173, 174, 175, 176]);
const AI_PAIN_GROUP = new Set([177, 178, 179, 180]);
const AI_INFECTION_GROUP = new Set([181, 182, 183, 184]);
const AI_MORALITY_GROUP = new Set([862, 861, 863]);

export function updateAIStatus(data: GameData, c: MapCreature, encumberance: number | null = null,
    opts: { nowMs?: number; rng?: () => number } = {}): void {
    if (aiStatusGuard.has(c)) return;
    aiStatusGuard.add(c);
    try {
        for (const [threshold, id] of RESTED_STATES) {
            if (c.sleepDebt >= threshold) { setAIPointer(data, c, AI_REST_GROUP, id, opts); break; }
        }
        for (const [threshold, id] of HUNGER_STATES) {
            if (c.foodDebt >= threshold) { setAIPointer(data, c, AI_HUNGER_GROUP, id, opts); break; }
        }
        for (const [threshold, id] of THIRST_STATES) {
            if (c.waterDebt >= threshold) { setAIPointer(data, c, AI_THIRST_GROUP, id, opts); break; }
        }
        if (encumberance != null && Number.isFinite(encumberance)) {
            const limit = computePlayerStats(data, conditionCountMapAI(c)).stats.m_fEncumberanceLimit;
            const loadStates: [number, number][] = [[1, 56], [2, 55], [4, 54], [Number.POSITIVE_INFINITY, 102]];
            for (const [ratio, id] of loadStates) {
                if (encumberance >= limit / ratio) { setAIPointer(data, c, AI_LOAD_GROUP, id, opts); break; }
            }
        }
        const coreStates: [number, number][] = [
            [108.6, 15], [106, 14], [102, 13], [100, 570], [96.1, 63], [90.1, 12], [82.1, 11], [68.1, 10], [0.1, 9],
        ];
        for (const [threshold, id] of coreStates) {
            if (c.vitals.coreTemp >= threshold) { setAIPointer(data, c, AI_TEMP_GROUP, id, opts); break; }
        }
        const blood = c.vitals.blood;
        const pain = c.vitals.pain;
        const immune = c.vitals.immune;
        setAIPointer(data, c, AI_BLOOD_GROUP,
            blood >= 0.66 ? 173 : blood >= 0.33 ? 174 : blood >= 0.1 ? 175 : 176, opts);
        setAIPointer(data, c, AI_PAIN_GROUP,
            pain >= 0.75 ? 177 : pain >= 0.5 ? 178 : pain >= 0.25 ? 179 : 180, opts);
        setAIPointer(data, c, AI_INFECTION_GROUP,
            immune >= 0.65 ? 181 : immune >= 0.35 ? 182 : immune >= 0.05 ? 183 : 184, opts);
        setAIPointer(data, c, AI_MORALITY_GROUP, 861, opts);
    } finally {
        aiStatusGuard.delete(c);
    }
}

// AI creature wound adapter around the existing WoundSystem. It never touches
// the player's WoundSystem: conditions/vitals/wounds are stored on MapCreature
// and serialized as plain versioned data for transaction snapshots.
export class AIWoundContext {
    readonly wounds: WoundSystem;
    private readonly stats: () => ReturnType<typeof computePlayerStats>['stats'];
    private currentRng: () => number = Math.random;

    constructor(private readonly data: GameData, private readonly creature: MapCreature,
        private readonly opts: {
            nowMs?: () => number;
            message?: (text: string, color?: number) => void;
            onUnsupported?: (text: string) => void;
            encumberance?: () => number | null;
        } = {}) {
        this.stats = () => computePlayerStats(data,
            new Map(creature.conditions.map((id) => [id, 1]))).stats;
        const host: WoundHost = {
            addCondition: (id, addOpts) => {
                addAICondition(this.data, this.creature, id, {
                    nowMs: this.opts.nowMs?.() ?? 0, rng: addOpts?.rng ?? this.currentRng,
                });
            },
            removeCondition: (id, remOpts) => {
                removeAICondition(this.data, this.creature, id, {
                    nowMs: this.opts.nowMs?.() ?? 0, rng: remOpts?.rng ?? this.currentRng,
                });
            },
            hasCondition: (id) => this.creature.conditions.includes(id),
            getConditionDesc: (id) => this.data.conditions.get(id)?.desc ?? '',
            getConditionColorIndex: (id) => this.data.conditions.get(id)?.colorIndex ?? 0,
            getConditionFields: (id) => {
                const def = this.data.conditions.get(id);
                return def ? { fieldNames: def.fieldNames, modifiers: def.modifiers } : undefined;
            },
            isConditionFatal: (id) => this.data.conditions.get(id)?.fatal ?? false,
            getHealPerHour: () => {
                const s = this.stats();
                return s.m_fHealPerHour + s.m_fHealPerHourMod;
            },
            getBlood: () => this.creature.vitals.blood,
            setBlood: (value) => { this.creature.vitals.blood = value; },
            getImmune: () => this.creature.vitals.immune,
            setImmune: (value) => { this.creature.vitals.immune = value; },
            getPainLevel: () => this.creature.vitals.pain,
            setPainLevel: (value) => { this.creature.vitals.pain = value; },
            message: (text, color) => this.opts.message?.(text, color),
            noteUnsupported: (text) => this.opts.onUnsupported?.(text),
            onWoundsChanged: () => {},
            ownerName: () => {
                const template = this.data.creatures.templates.get(this.creature.templateId);
                return template?.namePrivate || template?.namePublic || `生物#${this.creature.id}`;
            },
            getConditionDef: (id) => this.data.conditions.get(id),
            gameNowMs: () => this.opts.nowMs?.() ?? 0,
            applyCreatureField: (field, delta) => {
                if (field === 'fSleepDebt') { this.creature.sleepDebt += delta; return true; }
                if (field === 'fFoodDebt') { this.creature.foodDebt += delta; return true; }
                if (field === 'fWaterDebt') { this.creature.waterDebt += delta; return true; }
                if (field === 'fCoreTemp') { this.creature.vitals.coreTemp += delta; return true; }
                if (field === 'm_fBloodLeft') { this.creature.vitals.blood += delta; return true; }
                if (field === 'm_fImmuneLeft') { this.creature.vitals.immune += delta; return true; }
                if (field === 'm_fPainLeft') { this.creature.vitals.pain += delta; return true; }
                return false;
            },
            hasWoundSocketedItem: () => false,
            removeWoundDressing: () => {},
            socketGeneratedOnWound: () => false,
            onOwnerUpdateStatus: () => { updateAIStatus(this.data, this.creature, this.opts.encumberance?.() ?? null, { nowMs: this.opts.nowMs?.() ?? 0, rng: this.currentRng }); },
            getDefDmgMult: () => this.stats().DefDmgMult,
            equipDegradeInSlot: () => {},
            onWoundConditionCross: () => {},
            onPlayerWounded: (rng) => {
                // Creature.CauseWound: alive && Asleep -> ForceAwake (draws and
                // removes condition 18 through the Asleep setter).
                if (this.creature.asleep) this.forceAwake(rng);
            },
        };
        this.wounds = new WoundSystem(host);
        if (isAIWoundState(this.creature.wounds)) restoreAIWoundState(this.wounds, this.creature.wounds);
    }

    // Creature.ForceAwake / set Asleep(false): always draws Math.random even
    // when already awake; fSleepDebt is temporarily zeroed and restored.
    forceAwake(rng: () => number = Math.random): {
        chance: number; roll: number; wasAsleep: boolean; clearedAsleep: boolean;
        removedCondition18: boolean; movesLeftBefore: number; movesLeftAfter: number;
        sleepDebtBefore: number; sleepDebtAfter: number;
    } {
        const sleepDebtBefore = this.creature.sleepDebt;
        const wasAsleep = this.creature.asleep;
        const movesLeftBefore = this.creature.movesLeft;
        this.creature.sleepDebt = 0;
        const sq = this.stats().fSleepQuality;
        const chance = 1 - sq + Math.max(0, (7 + 8 - this.creature.sleepDebt) / 7);
        const roll = rng();
        let clearedAsleep = false;
        let removedCondition18 = false;
        if (roll < chance) {
            const had18 = this.creature.conditions.includes(18);
            if (this.creature.asleep) {
                this.creature.asleep = false;
                clearedAsleep = true;
            }
            if (had18) {
                this.creature.conditions = this.creature.conditions.filter((id) => id !== 18);
                delete this.creature.conditionStartMs[18];
                const template = this.data.creatures.templates.get(this.creature.templateId);
                this.creature.movesLeft = (template?.movesPerTurn ?? this.creature.movesLeft) +
                    this.stats().fMovesPerTurnModifier;
                removedCondition18 = true;
            }
        }
        this.creature.sleepDebt = sleepDebtBefore;
        return { chance, roll, wasAsleep, clearedAsleep, removedCondition18,
            movesLeftBefore, movesLeftAfter: this.creature.movesLeft,
            sleepDebtBefore, sleepDebtAfter: this.creature.sleepDebt };
    }

    causeWound(input: {
        blunt: number; cut: number; pen?: number; source?: string; weapon?: string;
        rng?: () => number;
    }): { slotId: number; slotName: string; cut: number; blunt: number; bleed: number;
        infection: number; pain: number; healed: boolean; conditions: number[] } | null {
        const rng = input.rng ?? Math.random;
        const prevRng = this.currentRng;
        this.currentRng = rng;
        let w;
        try {
            w = this.wounds.causeWound(input.blunt, input.cut, {
                rng, pen: input.pen ?? 0, param4: input.source ?? '', param5: input.weapon ?? '',
            });
        } finally {
            this.currentRng = prevRng;
        }
        if (!w) return null;
        this.sync();
        return {
            slotId: w.def.id, slotName: w.def.name,
            cut: w.cut, blunt: w.blunt, bleed: w.bleed, infection: w.infection, pain: w.pain,
            healed: w.healed, conditions: [...this.creature.conditions],
        };
    }

    endTurn(hours: number, rng: () => number = Math.random, nowMs?: number): {
        bloodLoss: number; immuneLoss: number; healed: number[];
    } {
        const result = this.wounds.endTurnAll(hours, rng, nowMs ?? this.opts.nowMs?.() ?? 0);
        this.sync();
        return result;
    }

    sync(): AIWoundState {
        const state = serializeAIWoundState(this.wounds);
        this.creature.wounds = state as unknown as Record<string, unknown>;
        return state;
    }

    snapshot(): AIWoundState {
        return serializeAIWoundState(this.wounds);
    }
}

