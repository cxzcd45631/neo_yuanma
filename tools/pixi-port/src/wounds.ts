import woundSlotsRaw from '../generated/wound-slots.json';
import { isStatModifierField } from './world-core';

export type WoundSlotDef = {
    id: number;
    name: string;
    probability: number;
    cutImages: string[];
    bloodImages: string[];
    infectImages: string[];
    bluntImages: string[];
    painImage: string;
    bluntConditions: number[][];
    cutConditions: number[][];
    mirrored: boolean;
    fractureMin: number;
};

export const WOUND_SLOT_DEFS = woundSlotsRaw as WoundSlotDef[];
export const WOUND_SLOT_IDS = new Set(WOUND_SLOT_DEFS.map((d) => d.id));

// DM.m_vBluntVerbs / DM.m_vCutVerbs (src/DM.as:46-48)
export const BLUNT_VERBS = ['打肿', '抽打', '虐待', '剥皮', '掌掴', '震聋', '碾碎', '撞烂', '重压', '摧毁'];
export const CUT_VERBS = ['擦伤', '抓伤', '切伤', '砍伤', '扯伤', '划伤', '刺伤', '撕伤', '打伤', '碾碎'];
const COND_COLORS = [0xffffff, 0xff5d37, 0x00ff00, 0xffc600];

// Wound m_nSlotOverlap values from GUIInventory.as:631-647
export const WOUND_SLOT_OVERLAP: Record<number, number> = {
    100: 11, 111: 11, 101: 17, 102: 11, 112: 11, 103: 11, 113: 11, 104: 11,
    105: 11, 106: 11, 107: 11, 108: 4, 114: 4, 109: 4, 115: 4, 110: 4, 116: 4,
};

export type WoundConditionMeta = {
    name: string;
    fieldNames: string[];
    modifiers: number[];
    permanent: boolean;
    stackable: boolean;
    removeAll: boolean;
    resetTimer: boolean;
    duration: number;
    idNext: number[];
    chanceNext: number[];
    thresholds: { stack: number; conditions: number[] }[];
};

export type WoundRuntime = {
    def: WoundSlotDef;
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
    // GUIInventoryWound.aCurrentStates (only !bPermanent conditions) with m_nStacked counts and m_objDate.
    conditions: Map<number, number>;
    conditionStartMs: Map<number, number>;
};

export type WoundSnapshot = {
    id: number;
    name: string;
    probability: number;
    cut: number;
    blunt: number;
    bleed: number;
    infection: number;
    pain: number;
    staunched: boolean;
    splinted: boolean;
    healed: boolean;
    conditions: { id: number; stack: number }[];
    cutArmor: number;
    bluntArmor: number;
    popup: string;
    images: { cut: string | null; blunt: string | null; blood: string | null; infection: string | null; pain: string | null };
    descriptors: string[];
};

export type WoundAuditState = {
    cut: number; blunt: number; bleed: number; infection: number; pain: number;
    staunched: boolean; splinted: boolean; healed: boolean;
    conditions: { id: number; stack: number }[];
};

export type WoundAuditEntry = {
    seq: number;
    atMs: number;
    owner: string;
    woundId: number;
    action: string;
    before: WoundAuditState;
    after: WoundAuditState;
    changes: Record<string, { from: number | boolean; to: number | boolean }>;
    conditionsChanged: {
        added: number[];
        removed: number[];
        stacks: { id: number; from: number; to: number }[];
    };
    detail?: Record<string, unknown>;
};

export type WoundHost = {
    addCondition(id: number, opts?: { announce?: boolean; rng?: () => number }): void;
    removeCondition(id: number, opts?: { rng?: () => number }): void;
    hasCondition(id: number): boolean;
    getConditionDesc(id: number): string;
    getConditionColorIndex(id: number): number;
    getConditionFields(id: number): { fieldNames: string[]; modifiers: number[] } | undefined;
    isConditionFatal(id: number): boolean;
    getHealPerHour(): number;
    getBlood(): number;
    setBlood(value: number): void;
    getImmune(): number;
    setImmune(value: number): void;
    getPainLevel(): number;
    setPainLevel(value: number): void;
    message(text: string, color?: number): void;
    noteUnsupported(text: string): void;
    onWoundsChanged(): void;
    ownerName(): string;
    // Extended medical/condition hooks (optional for backwards compatibility).
    getConditionDef?(id: number): WoundConditionMeta | undefined;
    gameNowMs?(): number;
    applyCreatureField?(field: string, delta: number, rng?: () => number): boolean;
    hasWoundSocketedItem?(woundId: number): boolean;
    removeWoundDressing?(woundId: number, reason: string): void;
    socketGeneratedOnWound?(woundId: number, defId: string): boolean;
    onOwnerUpdateStatus?(): void;
    getDefDmgMult?(): number;
    equipDegradeInSlot?(slotIndex: number, amount: number, rng?: () => number): void;
    onWoundConditionCross?(): void;
    onPlayerWounded?(rng: () => number): void;
};

function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

function descriptorIndex(value: number, count: number): number {
    let idx = Math.floor(value * count);
    if (idx >= count) idx = count - 1;
    if (idx < 0) idx = 0;
    return idx;
}

function pairAt(pairs: string[], index: number): { image: string; desc: string } {
    const count = Math.max(0, Math.floor(pairs.length / 2));
    if (count === 0) return { image: '', desc: '' };
    const i = Math.max(0, Math.min(count - 1, index));
    return { image: pairs[i * 2] ?? '', desc: pairs[i * 2 + 1] ?? '' };
}

export class WoundSystem {
    readonly slots: WoundRuntime[];
    readonly cutSlots: WoundRuntime[];
    readonly bluntSlots: WoundRuntime[];
    private readonly byId = new Map<number, WoundRuntime>();
    private condDepth = 0;
    private auditSeq = 0;
    private audit: WoundAuditEntry[] = [];
    private static readonly AUDIT_LIMIT = 1000;

    constructor(private readonly host: WoundHost) {
        this.slots = WOUND_SLOT_DEFS.map((def) => ({
            def,
            cut: 0,
            blunt: 0,
            bleed: 0,
            infection: 0,
            pain: 0,
            cutOld: 0,
            bluntOld: 0,
            infectOld: 0,
            staunched: false,
            splinted: false,
            healed: true,
            infectionConditions: [],
            cutArmor: 0,
            bluntArmor: 0,
            conditions: new Map(),
            conditionStartMs: new Map(),
        }));
        for (const w of this.slots) this.byId.set(w.def.id, w);
        // AddWound pushes to m_vCutWoundSlots when param12 (DM.m_vCutVerbs) is non-empty;
        // the four pure-limb bone slots pass an empty vector (103,113,110,116).
        this.cutSlots = this.slots.filter((w) => w.def.cutConditions.length > 0 && w.def.fractureMin >= 1);
        this.bluntSlots = this.slots.slice();
    }

    private nowMs(): number {
        return this.host.gameNowMs?.() ?? Date.now();
    }

    private ownerUpdateStatus(): void {
        if (this.condDepth > 0) return;
        this.host.onOwnerUpdateStatus?.();
    }

    private auditState(w: WoundRuntime): WoundAuditState {
        return {
            cut: w.cut, blunt: w.blunt, bleed: w.bleed, infection: w.infection, pain: w.pain,
            staunched: w.staunched, splinted: w.splinted, healed: w.healed,
            conditions: [...w.conditions.entries()].sort((a, b) => a[0] - b[0]).map(([id, stack]) => ({ id, stack })),
        };
    }

    private recordAudit(action: string, w: WoundRuntime, before: WoundAuditState,
        detail?: Record<string, unknown>, force = false): void {
        const after = this.auditState(w);
        const changes: Record<string, { from: number | boolean; to: number | boolean }> = {};
        for (const key of ['cut', 'blunt', 'bleed', 'infection', 'pain', 'staunched', 'splinted', 'healed'] as const) {
            if (before[key] !== after[key]) changes[key] = { from: before[key], to: after[key] };
        }
        const beforeMap = new Map(before.conditions.map((c) => [c.id, c.stack]));
        const afterMap = new Map(after.conditions.map((c) => [c.id, c.stack]));
        const added = [...afterMap.keys()].filter((id) => !beforeMap.has(id)).sort((a, b) => a - b);
        const removed = [...beforeMap.keys()].filter((id) => !afterMap.has(id)).sort((a, b) => a - b);
        const stacks: { id: number; from: number; to: number }[] = [];
        for (const [id, stack] of afterMap) {
            const prev = beforeMap.get(id);
            if (prev != null && prev !== stack) stacks.push({ id, from: prev, to: stack });
        }
        stacks.sort((a, b) => a.id - b.id);
        if (!force && Object.keys(changes).length === 0 && added.length === 0 && removed.length === 0 && stacks.length === 0) return;
        const entry: WoundAuditEntry = {
            seq: ++this.auditSeq, atMs: this.nowMs(), owner: this.host.ownerName(), woundId: w.def.id,
            action, before, after, changes, conditionsChanged: { added, removed, stacks },
            ...(detail ? { detail } : {}),
        };
        this.audit.push(entry);
        if (this.audit.length > WoundSystem.AUDIT_LIMIT) this.audit.splice(0, this.audit.length - WoundSystem.AUDIT_LIMIT);
    }

    recordExternalMutation(w: WoundRuntime, action: string, before: WoundAuditState, detail?: Record<string, unknown>): void {
        this.recordAudit(action, w, before, detail);
    }

    private recordCreatureConditionEvent(action: string, w: WoundRuntime, conditionId: number): void {
        this.recordAudit(action, w, this.auditState(w), { conditionId, scope: 'creature' }, true);
    }

    auditStateOf(w: WoundRuntime): WoundAuditState {
        return this.auditState(w);
    }

    auditLog(): WoundAuditEntry[] {
        return this.audit.map((entry) => JSON.parse(JSON.stringify(entry)) as WoundAuditEntry);
    }

    clearAuditLog(): void {
        this.audit = [];
        this.auditSeq = 0;
    }

    captureAuditState(): { seq: number; log: WoundAuditEntry[] } {
        return { seq: this.auditSeq, log: JSON.parse(JSON.stringify(this.audit)) as WoundAuditEntry[] };
    }

    restoreAuditState(snap: { seq: number; log: WoundAuditEntry[] } | undefined | null): void {
        if (!snap) return;
        this.auditSeq = snap.seq;
        this.audit = JSON.parse(JSON.stringify(snap.log)) as WoundAuditEntry[];
    }

    getWound(id: number): WoundRuntime | null {
        return this.byId.get(id) ?? null;
    }

    captureState(): Map<number, WoundRuntime> {
        const m = new Map<number, WoundRuntime>();
        for (const w of this.slots) {
            m.set(w.def.id, { ...w, conditions: new Map(w.conditions), conditionStartMs: new Map(w.conditionStartMs) });
        }
        return m;
    }

    restoreState(snap: Map<number, WoundRuntime>): void {
        for (const w of this.slots) {
            const saved = snap.get(w.def.id);
            if (!saved) continue;
            w.cut = saved.cut; w.blunt = saved.blunt; w.bleed = saved.bleed; w.infection = saved.infection; w.pain = saved.pain;
            w.cutOld = saved.cutOld; w.bluntOld = saved.bluntOld; w.infectOld = saved.infectOld;
            w.staunched = saved.staunched; w.splinted = saved.splinted; w.healed = saved.healed;
            w.cutArmor = saved.cutArmor; w.bluntArmor = saved.bluntArmor;
            w.conditions = new Map(saved.conditions);
            w.conditionStartMs = new Map(saved.conditionStartMs);
        }
    }

    // Creature.ApplyEffects on creature fields that live in the wound system.
    // Returns rng-safe single application per stack rule.
    applyConditionFieldEffects(id: number, sign: number, rng: () => number = Math.random): void {
        const def = this.host.getConditionDef?.(id) ?? this.host.getConditionFields(id);
        if (!def) return;
        for (let i = 0; i < def.fieldNames.length; i++) {
            const field = def.fieldNames[i];
            const mod = Number(def.modifiers[i]);
            if (!field || !Number.isFinite(mod)) continue;
            if (isStatModifierField(field)) continue; // stat modifiers handled via computePlayerStats on conditions map
            const delta = mod * sign;
            if (field === 'WoundCut') this.causeWound(0, delta, { rng });
            else if (field === 'WoundBruise') this.causeWound(delta, 0, { rng });
            else if (field === 'CleanAndDress') this.cleanAndDress(Math.trunc(delta), rng);
            else if (field === 'm_fBloodLeft') this.host.setBlood(this.host.getBlood() + delta);
            else if (field === 'm_fImmuneLeft') this.host.setImmune(this.host.getImmune() + delta);
            else if (field === 'm_fPainLeft') this.host.setPainLevel(this.host.getPainLevel() + delta);
            else this.host.applyCreatureField?.(field, delta, rng);
        }
    }

    // Creature.ArmorWound effect method: [slot, cutArmor, bluntArmor].
    armorWound(params: string[], positive: boolean): void {
        if (!params || params.length < 3) return;
        const slot = Number(params[0]);
        const cutMod = Number(params[1]);
        const bluntMod = Number(params[2]);
        const w = this.byId.get(slot);
        if (!w || !Number.isFinite(cutMod) || !Number.isFinite(bluntMod)) return;
        const sign = positive ? 1 : -1;
        const before = this.auditState(w);
        w.cutArmor += sign * cutMod;
        w.bluntArmor += sign * bluntMod;
        this.recordAudit('armor-wound', w, before, { slot, cutArmorDelta: sign * cutMod, bluntArmorDelta: sign * bluntMod });
    }

    // Creature.set CleanAndDress(param1) (src/Creature.as:2359-2383). getter returns 0,
    // so ApplyEffects numeric delta is param1 = sign * modifier.
    cleanAndDress(param1: number, rng: () => number = Math.random): void {
        let list: WoundRuntime[];
        if (param1 >= 0) {
            const w = this.byId.get(param1);
            if (!w) {
                this.host.noteUnsupported(`CleanAndDress 指定部位 ${param1} 不存在，已安全忽略`);
                return;
            }
            list = [w];
        } else {
            list = [...this.slots];
        }
        for (const w of list) {
            const before = this.auditState(w);
            const savedCut = w.cut;
            w.cut = 0;
            this.host.removeWoundDressing?.(w.def.id, 'CleanAndDress');
            w.bleed = 0;
            w.infection = 0;
            w.cut = savedCut;
            if (w.blunt >= w.def.fractureMin) {
                this.host.socketGeneratedOnWound?.(w.def.id, '22.0');
            }
            this.validateStats(w);
            this.updateHealed(w);
            this.recordAudit('clean-and-dress', w, before, { param1 });
        }
        this.ownerUpdateStatus();
        this.host.onWoundsChanged();
    }

    getWoundLocation(blunt: number, cut: number, rng: () => number = Math.random): WoundRuntime {
        let chosen = this.slots[Math.floor(rng() * this.slots.length)] ?? this.slots[0];
        if (cut > 0 && cut >= blunt && this.cutSlots.length > 0) {
            const len = this.cutSlots.length;
            for (let i = 0; i < len; i++) {
                if (rng() <= this.cutSlots[i].def.probability) {
                    chosen = this.cutSlots[i];
                    break;
                }
                if (i >= len - 1) chosen = this.cutSlots[i];
            }
        }
        if (blunt > 0 && blunt > cut && this.bluntSlots.length > 0) {
            const len = this.bluntSlots.length;
            for (let i = 0; i < len; i++) {
                if (rng() <= this.bluntSlots[i].def.probability) {
                    chosen = this.bluntSlots[i];
                    break;
                }
                if (i >= len - 1) chosen = this.bluntSlots[i];
            }
        }
        if (this.host.hasCondition(18) && !this.isVital(chosen)) {
            const len = this.cutSlots.length + this.bluntSlots.length;
            for (let i = 0; i < len; i++) {
                const next = this.getWoundLocation(blunt, cut, rng);
                if (this.isVital(next)) {
                    chosen = next;
                    break;
                }
            }
        }
        return chosen;
    }

    private isVital(w: WoundRuntime): boolean {
        for (const rule of [...w.def.bluntConditions, ...w.def.cutConditions]) {
            for (let i = 1; i < rule.length; i++) {
                if (rule[i] > 0 && this.host.isConditionFatal(rule[i])) return true;
            }
        }
        return false;
    }

    // Creature.CauseWound(blunt, cut, pen, source, weapon): GetWoundLocation then GUIInventoryWound.Damage.
    causeWound(bluntIn: number, cutIn: number, opts: {
        rng?: () => number; pen?: number; param4?: string; param5?: string;
    } = {}): WoundRuntime | null {
        const rng = opts.rng ?? Math.random;
        if (bluntIn < 0 || cutIn < 0) return null;
        const w = this.getWoundLocation(bluntIn, cutIn, rng);
        return this.damageOnSlot(w, bluntIn, cutIn, rng, {
            pen: opts.pen ?? 0, param4: opts.param4 ?? '', param5: opts.param5 ?? '', param6: true,
        });
    }

    // GUIInventoryWound.Damage(blunt, cut, penetration, attackerLabel, weaponLabel, bRemoveDressing)
    damageOnSlot(
        w: WoundRuntime,
        bluntIn: number,
        cutIn: number,
        rng: () => number = Math.random,
        opts: { pen?: number; param4?: string; param5?: string; param6?: boolean } = {},
    ): WoundRuntime | null {
        if (bluntIn < 0 || cutIn < 0) return null;
        const auditBefore = this.auditState(w);
        const auditDetail = { bluntIn, cutIn, pen: opts.pen ?? 0, param4: opts.param4 ?? '', param5: opts.param5 ?? '', param6: opts.param6 ?? true };
        let bluntDmg = bluntIn;
        let cutDmg = cutIn;
        const pen = opts.pen ?? 0;
        const param4 = opts.param4 ?? '';
        const param5 = opts.param5 ?? '';
        const param6 = opts.param6 ?? true;
        const cutArmor = w.cutArmor;
        let penRatio = 0;
        if (cutArmor >= 1) {
            penRatio = pen / cutArmor;
            if (penRatio <= 1) {
                bluntDmg += penRatio * cutDmg;
                cutDmg = 0;
            } else {
                bluntDmg += (1 / penRatio) * cutDmg;
                cutDmg -= (1 / penRatio) * cutDmg;
            }
        }
        if (w.bluntArmor > 0) {
            // Damage() checks m_nSlotOverlap equipped item for EquipDegrade only when armor applies.
            const overlap = WOUND_SLOT_OVERLAP[w.def.id] ?? 0;
            if (overlap > 0) {
                if (penRatio > 0) this.host.equipDegradeInSlot?.(overlap, penRatio * 30, rng);
                if (bluntDmg > 0 && w.bluntArmor > 0) this.host.equipDegradeInSlot?.(overlap, Math.min(w.bluntArmor, bluntDmg) * 30, rng);
            }
            bluntDmg -= w.bluntArmor;
        }
        const defMult = this.host.getDefDmgMult?.() ?? 1;
        cutDmg *= defMult;
        bluntDmg *= defMult;
        if (bluntDmg < 0) bluntDmg = 0;
        if (cutDmg < 0) cutDmg = 0;
        w.cut = clamp01(w.cut + cutDmg);
        w.blunt = clamp01(w.blunt + bluntDmg);
        if (cutDmg > 0) {
            if (param6 && (this.host.hasWoundSocketedItem?.(w.def.id) ?? false)) {
                // New cut injury removes existing dressing/splint from this wound slot.
                this.host.removeWoundDressing?.(w.def.id, 'Damage');
            }
            w.infection += 0.05 * rng();
            if (w.bleed < w.cut) w.bleed = w.cut;
        } else if (bluntDmg > 0 && w.blunt > 0.5 && w.def.cutConditions.length > 0) {
            // m_vCutStrings.length > 0 <=> non-bone slot (cutConditions present).
            w.bleed += w.blunt - 0.5;
        }
        const oldPain = w.pain;
        if (w.pain < w.cut) w.pain = w.cut;
        if (w.pain < w.blunt) w.pain = w.blunt;
        const hasBluntVerbs = true; // DM.m_vBluntVerbs non-empty for all 17 AddWound calls
        const hasCutVerbs = w.def.cutConditions.length > 0;
        let siteLabel = w.def.name;
        let verb: string;
        if (bluntDmg <= 0 && cutDmg <= 0 && w.bluntArmor > 0 && cutArmor > 0) {
            siteLabel = '护甲';
            verb = '几乎不受影响';
        } else if ((bluntDmg > cutDmg && hasBluntVerbs) || !hasCutVerbs) {
            verb = BLUNT_VERBS[descriptorIndex(bluntDmg, BLUNT_VERBS.length)] ?? '';
        } else {
            verb = CUT_VERBS[descriptorIndex(cutDmg, CUT_VERBS.length)] ?? '';
        }
        let msg: string;
        if (param4 === '') msg = `${this.host.ownerName()}的 ${siteLabel} 被 ${verb}`;
        else msg = `${param4} ${verb} ${this.host.ownerName()}的 ${siteLabel}`;
        if (param5 !== '') msg += ` 用 ${param5}`;
        msg += '.';
        this.host.message(msg, 0xff5d37);
        this.validateStats(w);
        this.applyConditionThresholds(w, rng);
        this.updateHealed(w);
        this.host.setPainLevel(this.host.getPainLevel() + (oldPain - w.pain) * 0.33);
        if (cutDmg + bluntDmg >= 0.5) {
            this.host.addCondition(145, { rng });
        }
        this.host.onWoundsChanged();
        this.host.onPlayerWounded?.(rng);
        this.recordAudit('damage', w, auditBefore, auditDetail);
        return w;
    }

    private validateStats(w: WoundRuntime): void {
        // GUIInventoryWound.ValidateStats clamps ONLY infection, bleed and pain.
        w.infection = clamp01(w.infection);
        w.bleed = clamp01(w.bleed);
        w.pain = clamp01(w.pain);
    }

    private updateHealed(w: WoundRuntime): void {
        w.healed = !(w.cut > 0 || w.blunt > 0 || (!w.staunched && w.bleed > 0) || w.infection > 0 || w.pain > 0);
    }

    private applyRules(w: WoundRuntime, rules: number[][], oldValue: number, newValue: number,
        rng: () => number = Math.random): void {
        for (const rule of rules) {
            const threshold = rule[0];
            let added = newValue >= threshold && oldValue < threshold;
            let removed = newValue < threshold && oldValue >= threshold;
            for (let i = 1; i < rule.length; i++) {
                const cond = rule[i];
                if (added && cond < 0) {
                    added = false;
                    removed = true;
                } else if (removed && cond < 0) {
                    added = true;
                    removed = false;
                }
                const condId = Math.abs(cond);
                if (added) {
                    this.host.onWoundConditionCross?.();
                    this.host.addCondition(condId, { rng });
                    this.recordCreatureConditionEvent('creature-condition-add', w, condId);
                    const desc = this.host.getConditionDesc(condId);
                    if (desc && desc !== 'fatal-marker') {
                        const color = COND_COLORS[this.host.getConditionColorIndex(condId)] ?? 0xffffff;
                        this.host.message(desc.replace(/<us>/gi, this.host.ownerName()).replace(/<wound>/gi, w.def.name), color);
                    }
                } else if (removed) {
                    if (!this.host.isConditionFatal(condId)) this.host.removeCondition(condId, { rng });
                    this.recordCreatureConditionEvent('creature-condition-remove', w, condId);
                }
            }
        }
    }

    applyConditionThresholds(w: WoundRuntime, rng: () => number = Math.random): void {
        this.applyRules(w, w.def.bluntConditions, w.bluntOld, w.blunt, rng);
        this.applyRules(w, w.def.cutConditions, w.cutOld, w.cut, rng);
        this.applyRules(w, [[0.25, 219], [0.5, 220], [0.75, 221]], w.infectOld, w.infection, rng);
        w.cutOld = w.cut;
        w.bluntOld = w.blunt;
        w.infectOld = w.infection;
    }

    // ---- PlayerCondition semantics on a wound as IConditionOwner ----
    addWoundCondition(w: WoundRuntime, id: number, rng: () => number = Math.random): void {
        const meta = this.host.getConditionDef?.(id);
        if (!meta || id <= 0 || this.condDepth > 64) return;
        const auditBefore = this.auditState(w);
        this.condDepth++;
        try {
            const current = w.conditions.get(id) ?? 0;
            const next = current + 1;
            if (meta.resetTimer || (!meta.permanent && next === 1)) w.conditionStartMs.set(id, this.nowMs());
            if (next === 1 || meta.stackable) this.applyWoundFields(w, meta, 1, rng);
            if (!meta.permanent) w.conditions.set(id, next);
            for (const th of meta.thresholds) {
                if (next === th.stack) {
                    for (const c of th.conditions) {
                        if (c > 0) this.addWoundCondition(w, c, rng);
                        else if (c < 0) this.removeWoundCondition(w, -c, rng);
                    }
                }
            }
            this.validateStats(w);
            this.updateHealed(w);
            this.recordAudit('condition-add', w, auditBefore, { conditionId: id });
        } finally {
            this.condDepth--;
            if (this.condDepth === 0) {
                this.ownerUpdateStatus();
                this.host.onWoundsChanged();
            }
        }
    }

    removeWoundCondition(w: WoundRuntime, id: number, rng: () => number = Math.random): void {
        const meta = this.host.getConditionDef?.(id);
        if (!meta || id <= 0 || this.condDepth > 64) return;
        const auditBefore = this.auditState(w);
        this.condDepth++;
        try {
            let working = w.conditions.get(id) ?? 0;
            if (meta.removeAll && working > 1) working = 1;
            working -= 1;
            if (working === 0 || meta.stackable) {
                if (working >= 0) this.applyWoundFields(w, meta, -1, rng);
            }
            if (working <= 0) {
                w.conditions.delete(id);
                w.conditionStartMs.delete(id);
            } else {
                w.conditions.set(id, working);
            }
            for (const th of meta.thresholds) {
                if (working === th.stack - 1) {
                    for (const c of th.conditions) {
                        if (c > 0) this.removeWoundCondition(w, c, rng);
                        else if (c < 0) this.addWoundCondition(w, -c, rng);
                    }
                }
            }
            this.validateStats(w);
            this.updateHealed(w);
            this.recordAudit('condition-remove', w, auditBefore, { conditionId: id });
        } finally {
            this.condDepth--;
            if (this.condDepth === 0) {
                this.ownerUpdateStatus();
                this.host.onWoundsChanged();
            }
        }
    }

    private applyWoundFields(w: WoundRuntime, meta: WoundConditionMeta, sign: number, rng: () => number): void {
        // PlayerCondition.ApplyEffects on GUIInventoryWound: `if (field != "" && wound.hasOwnProperty(field))`
        // numeric branch `wound[field] += sign * modifier` (boolean branch not used by these fields).
        for (let i = 0; i < meta.fieldNames.length; i++) {
            const field = meta.fieldNames[i];
            const mod = Number(meta.modifiers[i]);
            if (!field || !Number.isFinite(mod)) continue;
            if (field === 'Bandaged') {
                const v = Math.trunc(0 + sign * mod);
                w.staunched = v === 1;
            } else if (field === 'Splinted') {
                const v = Math.trunc(0 + sign * mod);
                w.splinted = v === 1;
            } else if (field === 'Infected') {
                const v = w.infection + sign * mod;
                if (w.cut > 0) w.infection = v;
                this.validateStats(w);
            } else if (field === 'Disinfected') {
                const v = 0 + sign * mod;
                w.infection *= 1 - v;
                this.validateStats(w);
            } else if (field === 'm_fPain') {
                w.pain += sign * mod;
            } else if (field === 'ApplyCutDamage') {
                const v = 0 + sign * mod;
                this.damageOnSlot(w, 0, v, rng, { param4: '', param5: '', param6: false });
            } else if (field === 'ApplyBluntDamage') {
                const v = 0 + sign * mod;
                this.damageOnSlot(w, v, 0, rng, { param4: '', param5: '', param6: false });
            }
            // All other Creature-only fields fail hasOwnProperty on GUIInventoryWound and are ignored.
        }
    }

    private updateOneWoundConditionTimer(w: WoundRuntime, cid: number, nowMs: number, rng: () => number): void {
        const meta = this.host.getConditionDef?.(cid);
        if (!meta) return;
        const startMs = w.conditionStartMs.get(cid) ?? nowMs;
        if (meta.duration <= 0 || nowMs - startMs < meta.duration * 3600000) return;
        if (meta.stackable) {
            let guard = 0;
            while ((w.conditions.get(cid) ?? 0) > 1 && guard++ < 256) this.removeWoundCondition(w, cid, rng);
        } else if (w.conditions.has(cid)) {
            w.conditions.set(cid, 1);
        }
        this.removeWoundCondition(w, cid, rng);
        // m_vIDNext transition rolls (chanceNext cursor advances only when more entries remain).
        let idx = 0;
        for (const nextId of meta.idNext) {
            const r = rng();
            const chance = meta.chanceNext[idx] ?? Number.NaN;
            if (nextId !== 0 && r < chance) {
                if (nextId > 0) this.addWoundCondition(w, Math.abs(nextId), rng);
                else this.removeWoundCondition(w, Math.abs(nextId), rng);
            }
            if (meta.chanceNext.length > idx + 1) idx++;
        }
    }

    // GUIInventoryWound.UseItem (target wound conditions + GUIInventorySlot.UseItem creature conditions).
    useItemOnWound(w: WoundRuntime, useConditions: { slot: number | null; condition: number }[], rng: () => number = Math.random): void {
        const auditBefore = this.auditState(w);
        for (const entry of useConditions) {
            // if (!(_loc2_[0] != "" && _loc2_[0] != nSlotIndex)): slot 0/null ("" -> int 0) or exact slot id.
            if (entry.slot === null || entry.slot === 0 || entry.slot === w.def.id) {
                if (entry.condition > 0) this.addWoundCondition(w, entry.condition, rng);
            }
        }
        this.validateStats(w);
        this.updateHealed(w);
        // super.UseItem (GUIInventorySlot.UseItem): `_loc2_[0] == this.nSlotIndex` (strict, no wildcard).
        for (const entry of useConditions) {
            if (entry.slot === w.def.id) {
                if (entry.condition > 0) this.host.addCondition(entry.condition, { announce: true, rng });
                else if (entry.condition < 0) this.host.removeCondition(-entry.condition, { rng });
            }
        }
        this.ownerUpdateStatus();
        this.validateStats(w);
        this.updateHealed(w);
        this.recordAudit('use-item', w, auditBefore, { useConditions: useConditions.map((c) => ({ ...c })) });
        this.host.onWoundsChanged();
    }

    // GUIInventorySlot.UseItem for non-wound slots (e.g. grpUseSlot slotIndex 211).
    useItemOnCreatureSlot(useConditions: { slot: number | null; condition: number }[], slotIndex: number,
        rng: () => number = Math.random): void {
        for (const entry of useConditions) {
            if (entry.slot !== null && entry.slot === slotIndex) {
                if (entry.condition > 0) this.host.addCondition(entry.condition, { announce: true, rng });
                else if (entry.condition < 0) this.host.removeCondition(-entry.condition, { rng });
            }
        }
        this.ownerUpdateStatus();
    }

    // GUIInventoryWound.EndTurn for a single wound (does not run whole-creature blood/immune regen).
    endTurnOne(w: WoundRuntime, hours: number, nowMs: number, rng: () => number = Math.random): { bloodLoss: number; immuneLoss: number; healed: boolean } {
        const auditBefore = this.auditState(w);
        const statesSnapshot = [...w.conditions.keys()];
        for (const cid of statesSnapshot) this.updateOneWoundConditionTimer(w, cid, nowMs, rng);

        let bloodLoss = 0;
        let immuneLoss = 0;
        const heal = this.host.getHealPerHour();
        let bluntHeal = heal;
        if (w.blunt >= w.def.fractureMin && !w.splinted) {
            const r = rng();
            let x = 2 * r - 1;
            x = x * x * x;
            bluntHeal *= 0.5 * x + 0.5 - 0.5;
        }
        w.infection += w.infection * hours * w.cut * 0.1;
        w.cut -= w.cut * hours * heal * (1 - w.infection) * 0.5;
        w.blunt -= w.blunt * hours * bluntHeal * (1 - w.infection) * 0.5;
        if (w.cut < 0.01) w.cut = 0;
        if (w.blunt < 0.01) w.blunt = 0;
        if (w.cut <= 0) w.infection = 0;
        if (w.bleed >= 0.1) w.bleed -= 0.5 * w.bleed * hours * heal * 10;
        else w.bleed = 0;
        const oldPain = w.pain;
        w.pain = Math.max(w.cut + w.blunt + w.infection);
        this.validateStats(w);
        if (!w.staunched && w.bleed > 0) {
            const loss = w.bleed * hours;
            this.host.setBlood(this.host.getBlood() - loss);
            bloodLoss += loss;
            if (!this.host.hasCondition(106)) this.host.addCondition(106, { rng });
        }
        const immuneLossHere = w.infection * w.cut * hours;
        this.host.setImmune(this.host.getImmune() - immuneLossHere);
        immuneLoss += immuneLossHere;
        this.host.setPainLevel(this.host.getPainLevel() + (oldPain - w.pain) * 0.33);
        this.applyConditionThresholds(w, rng);
        this.updateHealed(w);
        this.recordAudit('end-turn', w, auditBefore, { hours, nowMs, bloodLoss, immuneLoss });
        this.host.onWoundsChanged();
        return { bloodLoss, immuneLoss, healed: w.healed };
    }

    endTurnAll(hours: number, rng: () => number = Math.random, nowMs?: number): { bloodLoss: number; immuneLoss: number; healed: number[] } {
        let bloodLoss = 0;
        let immuneLoss = 0;
        const healed: number[] = [];
        const stamp = nowMs ?? this.nowMs();
        for (const w of this.slots) {
            const hasState = !(w.cut <= 0 && w.blunt <= 0 && w.bleed <= 0 && w.infection <= 0 && w.pain <= 0);
            const hasConds = w.conditions.size > 0;
            if (!hasState && !hasConds) continue;
            const res = this.endTurnOne(w, hours, stamp, rng);
            bloodLoss += res.bloodLoss;
            immuneLoss += res.immuneLoss;
            if (w.healed) healed.push(w.def.id);
        }
        if (bloodLoss > 0 || immuneLoss > 0 || healed.length > 0) this.host.onWoundsChanged();
        return { bloodLoss, immuneLoss, healed };
    }

    snapshot(): WoundSnapshot[] {
        return this.slots.map((w) => {
            const full = this.describeSlot(w);
            return {
                id: w.def.id,
                name: w.def.name,
                probability: w.def.probability,
                cut: w.cut,
                blunt: w.blunt,
                bleed: w.bleed,
                infection: w.infection,
                pain: w.pain,
                staunched: w.staunched,
                splinted: w.splinted,
                healed: w.healed,
                conditions: [...w.conditions.entries()].map(([id, stack]) => ({ id, stack })),
                cutArmor: w.cutArmor,
                bluntArmor: w.bluntArmor,
                popup: full.popup,
                images: full.images,
                descriptors: full.descriptors,
            };
        });
    }

    describeSlot(w: WoundRuntime): {
        popup: string;
        images: { cut: string | null; blunt: string | null; blood: string | null; infection: string | null; pain: string | null };
        descriptors: string[];
    } {
        let popup = '';
        const descriptors: string[] = [];
        const images: { cut: string | null; blunt: string | null; blood: string | null; infection: string | null; pain: string | null } = {
            cut: null,
            blunt: null,
            blood: null,
            infection: null,
            pain: null,
        };
        const cutCount = Math.floor(w.def.cutImages.length / 2);
        if (w.cut > 0 && cutCount > 0) {
            const p = pairAt(w.def.cutImages, descriptorIndex(w.cut, cutCount));
            images.cut = p.image || null;
            if (p.desc !== '') {
                popup += p.desc;
                descriptors.push(p.desc.replace(/\n/g, ''));
            }
        }
        const bluntCount = Math.floor(w.def.bluntImages.length / 2);
        if (w.blunt > 0 && bluntCount > 0) {
            const p = pairAt(w.def.bluntImages, descriptorIndex(w.blunt, bluntCount));
            images.blunt = p.image || null;
            if (p.desc !== '') {
                popup += p.desc;
                descriptors.push(p.desc.replace(/\n/g, ''));
            }
        }
        const bloodCount = Math.floor(w.def.bloodImages.length / 2);
        if (!w.staunched && w.bleed > 0 && bloodCount > 0) {
            const p = pairAt(w.def.bloodImages, descriptorIndex(w.bleed, bloodCount));
            images.blood = p.image || null;
            if (p.desc !== '') {
                popup += p.desc;
                descriptors.push(p.desc.replace(/\n/g, ''));
            }
        }
        const infectCount = Math.floor(w.def.infectImages.length / 2);
        if (w.infection > 0 && infectCount > 0) {
            const p = pairAt(w.def.infectImages, descriptorIndex(w.infection, infectCount));
            images.infection = p.image || null;
            if (p.desc !== '') {
                popup += p.desc;
                descriptors.push(p.desc.replace(/\n/g, ''));
            }
        }
        if (w.pain > 0) {
            const painDescriptors = ['轻度疼痛\n', '中度疼痛\n', '重度疼痛\n'];
            const idx = descriptorIndex(w.pain, painDescriptors.length);
            const desc = painDescriptors[idx];
            images.pain = w.def.painImage;
            if (desc !== '') {
                popup += desc;
                descriptors.push(desc.replace(/\n/g, ''));
            }
        }
        return { popup, images, descriptors };
    }
}
