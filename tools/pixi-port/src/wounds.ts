import woundSlotsRaw from '../generated/wound-slots.json';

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

// DM.m_vBluntVerbs / DM.m_vCutVerbs (src/DM.as:46-48)
export const BLUNT_VERBS = ['打肿', '抽打', '虐待', '剥皮', '掌掴', '震聋', '碾碎', '撞烂', '重压', '摧毁'];
export const CUT_VERBS = ['擦伤', '抓伤', '切伤', '砍伤', '扯伤', '划伤', '刺伤', '撕伤', '打伤', '碾碎'];
const COND_COLORS = [0xffffff, 0xff5d37, 0x00ff00, 0xffc600];

// Wound m_nSlotOverlap values from GUIInventory.as:631-647
export const WOUND_SLOT_OVERLAP: Record<number, number> = {
    100: 11, 111: 11, 101: 17, 102: 11, 112: 11, 103: 11, 113: 11, 104: 11,
    105: 11, 106: 11, 107: 11, 108: 4, 114: 4, 109: 4, 115: 4, 110: 4, 116: 4,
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
    infectionConditions: number[]; // active 219/220/221 share-shift handled by threshold rules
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
    popup: string;
    images: { cut: string | null; blunt: string | null; blood: string | null; infection: string | null; pain: string | null };
    descriptors: string[];
};

export type WoundHost = {
    addCondition(id: number): void;
    removeCondition(id: number): void;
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
        }));
        for (const w of this.slots) this.byId.set(w.def.id, w);
        // AddWound pushes to cut slots when param12 (cut verbs) is non-empty;
        // bone slots (左臂/右臂/左腿/右腿) pass an empty vector and are blunt-only.
        this.cutSlots = this.slots.filter((w) => w.def.fractureMin >= 1 && w.def.cutConditions.length > 0);
        // param11 (DM.m_vBluntVerbs) is non-empty for all 17 calls, so every
        // slot is present in m_vBluntWoundSlots in constructor order.
        this.bluntSlots = this.slots.slice();
    }

    getWound(id: number): WoundRuntime | null {
        return this.byId.get(id) ?? null;
    }

    // PlayerCondition.ApplyEffects field dispatch: WoundCut setter calls
    // CauseWound(0, value) and WoundBruise setter calls CauseWound(value, 0).
    // Only upward (add, sign=+1) values take effect; Damage ignores negatives.
    applyConditionFieldEffects(id: number, sign: number): void {
        const def = this.host.getConditionFields(id);
        if (!def) return;
        for (let i = 0; i < def.fieldNames.length; i++) {
            const field = def.fieldNames[i];
            const mod = Number(def.modifiers[i]);
            if (!Number.isFinite(mod)) continue;
            const delta = mod * sign;
            if (field === 'WoundCut') this.causeWound(0, delta);
            else if (field === 'WoundBruise') this.causeWound(delta, 0);
            else if (field === 'm_fBloodLeft') this.host.setBlood(this.host.getBlood() + delta);
            else if (field === 'm_fImmuneLeft') this.host.setImmune(this.host.getImmune() + delta);
            else if (field === 'm_fPainLeft') this.host.setPainLevel(this.host.getPainLevel() + delta);
        }
    }

    // Creature.GetWoundLocation(cut, blunt) — parameter order in the source is
    // (param1=blunt, param2=cut); callers pass CauseWound(blunt, cut, ...).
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

    // GUIInventoryWound.Damage / Creature.CauseWound
    causeWound(bluntIn: number, cutIn: number, opts: { rng?: () => number } = {}): WoundRuntime | null {
        const rng = opts.rng ?? Math.random;
        if (bluntIn < 0 || cutIn < 0) return null;
        const w = this.getWoundLocation(bluntIn, cutIn, rng);
        let blunt = bluntIn;
        let cut = cutIn;
        // Armor / DefDmgMult are 1 and armor 0 for the opening conditions.
        blunt = clamp01(w.blunt + blunt);
        cut = clamp01(w.cut + cut);
        const beforeCut = w.cut;
        const beforeBlunt = w.blunt;
        w.cut = cut;
        w.blunt = blunt;
        if (cutIn > 0) {
            // GUIInventoryWound.Damage: +5%*random infection and bleed >= cut.
            w.infection = clamp01(w.infection + 0.05 * rng());
            if (w.bleed < w.cut) w.bleed = w.cut;
        } else if (bluntIn > 0 && w.blunt > 0.5 && w.def.cutImages.length > 2) {
            w.bleed = clamp01(w.bleed + w.blunt - 0.5);
        }
        const oldPain = w.pain;
        if (w.pain < w.cut) w.pain = w.cut;
        if (w.pain < w.blunt) w.pain = w.blunt;
        const useBluntVerb = (bluntIn > cutIn && w.def.bluntImages.length > 0) || w.def.cutConditions.length === 0;
        let verb: string;
        if (useBluntVerb) {
            const idx = descriptorIndex(bluntIn, BLUNT_VERBS.length);
            verb = BLUNT_VERBS[idx] ?? '';
        } else {
            const idx = descriptorIndex(cutIn, CUT_VERBS.length);
            verb = CUT_VERBS[idx] ?? '';
        }
        const msg = `${this.host.ownerName()}的 ${w.def.name} 被 ${verb}.`;
        this.host.message(msg, 0xff5d37);
        this.validateStats(w);
        this.applyConditionThresholds(w);
        this.updateHealed(w);
        this.host.setPainLevel(this.host.getPainLevel() + (oldPain - w.pain) * 0.33);
        if (cutIn + bluntIn >= 0.5) {
            if (!this.host.hasCondition(145)) this.host.addCondition(145);
        }
        this.host.onWoundsChanged();
        void beforeCut;
        void beforeBlunt;
        return w;
    }

    private validateStats(w: WoundRuntime): void {
        w.infection = clamp01(w.infection);
        w.bleed = clamp01(w.bleed);
        w.pain = clamp01(w.pain);
        w.cut = clamp01(w.cut);
        w.blunt = clamp01(w.blunt);
    }

    private updateHealed(w: WoundRuntime): void {
        w.healed = w.cut <= 0 && w.blunt <= 0 && w.infection <= 0 && w.bleed <= 0 && w.pain <= 0;
    }

    private applyRules(w: WoundRuntime, rules: number[][], oldValue: number, newValue: number, cutMode: boolean): void {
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
                    this.host.addCondition(condId);
                    const desc = this.host.getConditionDesc(condId);
                    if (desc && desc !== 'fatal-marker') {
                        const color = COND_COLORS[this.host.getConditionColorIndex(condId)] ?? 0xffffff;
                        this.host.message(desc.replace(/<us>/gi, this.host.ownerName()).replace(/<wound>/gi, w.def.name), color);
                    }
                } else if (removed) {
                    // Fatal conditions are never removed (GUIInventoryWound checks bFatal).
                    if (!this.isFatalCondition(condId)) this.host.removeCondition(condId);
                }
            }
        }
        void cutMode;
    }

    private isFatalCondition(id: number): boolean {
        return this.host.isConditionFatal(id);
    }

    // GUIInventoryWound.ApplyConditionThresholds
    applyConditionThresholds(w: WoundRuntime): void {
        this.applyRules(w, w.def.bluntConditions, w.bluntOld, w.blunt, false);
        this.applyRules(w, w.def.cutConditions, w.cutOld, w.cut, true);
        // Infection thresholds use fixed thresholds [[0.25,219],[0.5,220],[0.75,221]].
        const infectRules = [[0.25, 219], [0.5, 220], [0.75, 221]];
        this.applyRules(w, infectRules, w.infectOld, w.infection, false);
        w.cutOld = w.cut;
        w.bluntOld = w.blunt;
        w.infectOld = w.infection;
    }

    // GUIInventoryWound.EndTurn / Creature.CauseWound UpdateStatus ordering is
    // owned by the caller; this advances every wound by `hours` (normally 1).
    endTurnAll(hours: number, rng: () => number = Math.random): { bloodLoss: number; immuneLoss: number; healed: number[] } {
        let bloodLoss = 0;
        let immuneLoss = 0;
        const healed: number[] = [];
        for (const w of this.slots) {
            if (w.cut <= 0 && w.blunt <= 0 && w.bleed <= 0 && w.infection <= 0 && w.pain <= 0) continue;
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
            if (w.bleed >= 0.1) {
                w.bleed -= 0.5 * w.bleed * hours * heal * 10;
            } else {
                w.bleed = 0;
            }
            const oldPain = w.pain;
            w.pain = Math.max(w.cut + w.blunt + w.infection);
            this.validateStats(w);
            if (!w.staunched && w.bleed > 0) {
                const loss = w.bleed * hours;
                this.host.setBlood(this.host.getBlood() - loss);
                bloodLoss += loss;
                if (!this.host.hasCondition(106)) this.host.addCondition(106);
            }
            const immuneLossHere = w.infection * w.cut * hours;
            this.host.setImmune(this.host.getImmune() - immuneLossHere);
            immuneLoss += immuneLossHere;
            this.host.setPainLevel(this.host.getPainLevel() + (oldPain - w.pain) * 0.33);
            this.applyConditionThresholds(w);
            this.updateHealed(w);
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
        // Descriptor order in UpdateImage: cut, blunt, blood, infection, pain.
        return { popup, images, descriptors };
    }
}
