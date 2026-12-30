import type { MapCreature } from './creature-world';
import type { GameData } from './game-data';
import { computePlayerStats } from './world-core';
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

// AI creature wound adapter around the existing WoundSystem. It never touches
// the player's WoundSystem: conditions/vitals/wounds are stored on MapCreature
// and serialized as plain versioned data for transaction snapshots.
export class AIWoundContext {
    readonly wounds: WoundSystem;
    private readonly stats: () => ReturnType<typeof computePlayerStats>['stats'];

    constructor(private readonly data: GameData, private readonly creature: MapCreature,
        private readonly opts: {
            nowMs?: () => number;
            message?: (text: string, color?: number) => void;
            onUnsupported?: (text: string) => void;
        } = {}) {
        this.stats = () => computePlayerStats(data,
            new Map(creature.conditions.map((id) => [id, 1]))).stats;
        const host: WoundHost = {
            addCondition: (id) => {
                if (!Number.isFinite(id) || id <= 0) return;
                if (!this.creature.conditions.includes(id)) this.creature.conditions.push(id);
            },
            removeCondition: (id) => {
                const at = this.creature.conditions.indexOf(id);
                if (at >= 0) this.creature.conditions.splice(at, 1);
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
            onOwnerUpdateStatus: () => {},
            getDefDmgMult: () => this.stats().DefDmgMult,
            equipDegradeInSlot: () => {},
            onWoundConditionCross: () => {},
            onPlayerWounded: () => {
                // Creature.CauseWound: ForceAwake preserves sleepDebt but clears Asleep.
                if (this.creature.asleep) this.creature.asleep = false;
            },
        };
        this.wounds = new WoundSystem(host);
        if (isAIWoundState(this.creature.wounds)) restoreAIWoundState(this.wounds, this.creature.wounds);
    }

    causeWound(input: {
        blunt: number; cut: number; pen?: number; source?: string; weapon?: string;
        rng?: () => number;
    }): { slotId: number; slotName: string; cut: number; blunt: number; bleed: number;
        infection: number; pain: number; healed: boolean; conditions: number[] } | null {
        const rng = input.rng ?? Math.random;
        const w = this.wounds.causeWound(input.blunt, input.cut, {
            rng, pen: input.pen ?? 0, param4: input.source ?? '', param5: input.weapon ?? '',
        });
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

