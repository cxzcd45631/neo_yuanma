import type { ConditionDef, GameData, ItemDef } from './game-data';
import type { InventorySystem, ItemInstance, MoveOutcome } from './inventory';
import { GUIFIT_CAN_SOCKET } from './inventory';
import type { WoundSystem } from './wounds';
import { WOUND_SLOT_IDS } from './wounds';
import { chargeSupplyForInstance, descendantUids, generateTreasureLoot, isChargedProfiles } from './loot';
import { isStatModifierField } from './world-core';

// Condition.aEffects method names implemented by our PlayerCondition.ApplyEffects
// effect loop on Creature (PlayerCondition.m_aEffects entries `_loc5_ in param1`).
export const SUPPORTED_EFFECT_METHODS = new Set(['SetImmunity', 'ChainCondition', 'ArmorWound', 'ChangeFactionRep']);

// Immediate Creature fields handled by applyConditionFieldEffects / applyCreatureField.
export const SUPPORTED_CREATURE_IMMEDIATE_FIELDS = new Set([
    'WoundCut', 'WoundBruise', 'CleanAndDress',
    'm_fBloodLeft', 'm_fImmuneLeft', 'm_fPainLeft',
    'fFoodDebt', 'fWaterDebt', 'fSleepDebt', 'fCoreTemp',
    'm_fBloodLeftBase', 'm_fImmuneLeftBase', 'm_fPainLeftBase',
    'm_fMovesLeft', 'Money', 'Crippled', 'KnockDown',
    'm_fMorale', 'Threat', 'AddRecipe',
]);

// XML aFieldNames entries that are NOT properties on AS3 Creature/Player
// (Creature.hasOwnProperty(field) is false, so PlayerCondition.ApplyEffects skips them).
export const FIELDS_ABSENT_ON_CREATURE = new Set([
    'm_fPain', 'ApplyCutDamage', 'ApplyBluntDamage', 'Infected', 'Disinfected', 'Bandaged', 'Splinted',
    'ChangeRange', 'Attack', 'Discharge', 'Trip', 'ScatterMissile', 'ChangeRangeAll', 'ResetUsSpotted', 'fFatigueModifier',
]);

export type UseOutcome = {
    ok: boolean;
    reason?: string;
    message?: string;
    uid: number;
    targetSlot: number;
    usedUids: number[];
    consumedUids: number[];
    replacedUids: number[];
};

export type DressOutcome = MoveOutcome & { woundId?: number };

type MedicalRollbackHost = {
    aliveFlag(): boolean;
    captureMedicalState(): unknown;
    restoreMedicalState(snap: unknown): void;
    afterMedicalChange(): void;
    noteMedicalUnsupported(text: string): void;
    onWoundDressingRetainedMessage?(text: string): void;
    worldHexKey(): string;
    activeConditionCount?(id: number): number;
};

// PlayerCondition.ApplyConditionEffects / RemoveConditionEffects / Update for the
// player Creature. Field side effects are delegated to callbacks provided by
// EncounterEngine so vitals, wounds and stats share one source of truth.

type CreatureConditionState = {
    conditions: Map<number, number>; // aCurrentStates (!bPermanent only), value = m_nStacked
    startMs: Map<number, number>; // m_objDate for active non-permanent conditions
    immunities: Set<number>; // Creature.m_vImmunities
};

export type CreatureConditionHost = {
    data: GameData;
    getNowMs(): number;
    applyFields(id: number, sign: number, rng: () => number): void;
    onUnsupportedEffect(id: number, detail: string): void;
    applyArmorWound(params: string[], positive: boolean): void;
    onChangeFactionRep?(params: string[], positive: boolean): void;
    onConditionFatal(id: number): void;
    announceCondition(id: number): void;
};

export class CreatureConditionEngine {
    private depth = 0;
    private unsupportedFieldsNoted = new Set<string>();

    constructor(
        private readonly state: CreatureConditionState,
        private readonly host: CreatureConditionHost,
    ) {}

    private invokeBatch(fn: () => void): void {
        this.depth++;
        try {
            fn();
        } finally {
            this.depth--;
        }
    }

    add(id: number, opts: { announce?: boolean; rng?: () => number } = {}): void {
        if (id <= 0) return;
        const def = this.host.data.conditions.get(id);
        if (!def) return;
        // Player.AddCondition: immune conditions are rejected before super.AddCondition.
        if (this.state.immunities.has(id)) return;
        const rng = opts.rng ?? Math.random;
        this.invokeBatch(() => {
            const current = this.state.conditions.get(id) ?? 0;
            const next = current + 1;
            if (!def.permanent && (def.resetTimer || next === 1)) this.state.startMs.set(id, this.host.getNowMs());
            if (next === 1 || def.stackable) {
                this.host.applyFields(id, 1, rng);
                this.applyEffectsMethods(def, true, rng);
            }
            // PlayerCondition.ApplyConditionEffects: only !m_bPermanent pushed to aCurrentStates.
            if (!def.permanent) this.state.conditions.set(id, next);
            for (const th of def.thresholds) {
                if (next === th.stack) {
                    for (const c of th.conditions) {
                        if (c > 0) this.add(c, { rng });
                        else if (c < 0) this.remove(-c, { rng });
                    }
                }
            }
            if (def.fatal) this.host.onConditionFatal(id);
            if (opts.announce && def.display && (next === 1 || def.stackable)) this.host.announceCondition(id);
        });
    }

    remove(id: number, opts: { rng?: () => number } = {}): void {
        if (id <= 0) return;
        const def = this.host.data.conditions.get(id);
        if (!def) return;
        const rng = opts.rng ?? Math.random;
        this.invokeBatch(() => {
            let working = this.state.conditions.get(id) ?? 0;
            if (def.removeAll && working > 1) working = 1;
            working -= 1;
            // --m_nStacked always decrements; ApplyEffects runs only at 0 or when stackable.
            if (working === 0 || def.stackable) {
                if (working >= 0) {
                    this.host.applyFields(id, -1, rng);
                    this.applyEffectsMethods(def, false, rng);
                }
            }
            if (working <= 0) {
                this.state.conditions.delete(id);
                this.state.startMs.delete(id);
            } else {
                this.state.conditions.set(id, working);
            }
            // RemoveConditionEffects threshold block uses inverted signs (PlayerCondition.as:288-301).
            for (const th of def.thresholds) {
                if (working === th.stack - 1) {
                    for (const c of th.conditions) {
                        if (c > 0) this.remove(c, { rng });
                        else if (c < 0) this.add(-c, { rng });
                    }
                }
            }
        });
    }

    private applyEffectsMethods(def: ConditionDef, positive: boolean, rng: () => number): void {
        for (const eff of def.effects) {
            if (eff.method === 'SetImmunity') {
                for (const raw of eff.params) {
                    let cid = Number(raw);
                    if (!Number.isFinite(cid) || cid === 0) continue;
                    if (!positive) cid = -cid;
                    if (cid > 0) this.state.immunities.add(cid);
                    else if (cid < 0) this.state.immunities.delete(-cid);
                }
            } else if (eff.method === 'ChainCondition') {
                for (const raw of eff.params) {
                    let cid = Number(raw);
                    if (!Number.isFinite(cid) || cid === 0) continue;
                    if (!positive) cid = -cid;
                    if (cid > 0) this.add(cid, { rng });
                    else this.remove(-cid, { rng });
                }
            } else if (eff.method === 'ArmorWound') {
                this.host.applyArmorWound(eff.params, positive);
            } else if (eff.method === 'ChangeFactionRep') {
                this.host.onChangeFactionRep?.(eff.params, positive);
            } else {
                this.host.onUnsupportedEffect(def.id, eff.method);
            }
        }
    }

    // Probe equivalent of a single PlayerCondition.Update(owner, new Date(m_objDate.time + delta)).
    updateOneForProbe(cid: number, nowMs: number, rng: () => number = Math.random): void {
        if (!this.state.conditions.has(cid)) return;
        const def = this.host.data.conditions.get(cid);
        if (!def || def.permanent) return;
        const startMs = this.state.startMs.get(cid) ?? nowMs;
        if (def.duration <= 0 || nowMs - startMs < def.duration * 3600000) return;
        this.invokeBatch(() => {
            if (def.stackable) {
                let guard = 0;
                while ((this.state.conditions.get(cid) ?? 0) > 1 && guard++ < 256) this.remove(cid, { rng });
            } else {
                this.state.conditions.set(cid, 1);
            }
            this.remove(cid, { rng });
            let idx = 0;
            for (const nextId of def.idNext) {
                const r = rng();
                const chance = def.chanceNext[idx] ?? Number.NaN;
                if (nextId !== 0 && r < chance) {
                    if (nextId > 0) this.add(Math.abs(nextId), { rng });
                    else this.remove(Math.abs(nextId), { rng });
                }
                if (def.chanceNext.length > idx + 1) idx++;
            }
        });
    }

    // PlayerCondition.Update on every active aCurrentStates entry (Creature.EndTurn,
    // called after PlayState.objDate advanced). Snapshot of condition objects.
    updateAll(nowMs: number, rng: () => number = Math.random): { expired: number[]; transitioned: number[] } {
        const snapshot = [...this.state.conditions.keys()];
        const expired: number[] = [];
        const transitioned: number[] = [];
        for (const cid of snapshot) {
            const def = this.host.data.conditions.get(cid);
            if (!def || def.permanent) continue;
            const startMs = this.state.startMs.get(cid) ?? nowMs;
            if (def.duration <= 0 || nowMs - startMs < def.duration * 3600000) continue;
            this.invokeBatch(() => {
                if (def.stackable) {
                    let guard = 0;
                    while ((this.state.conditions.get(cid) ?? 0) > 1 && guard++ < 256) this.remove(cid, { rng });
                } else if (this.state.conditions.has(cid)) {
                    this.state.conditions.set(cid, 1);
                }
                this.remove(cid, { rng });
                expired.push(cid);
                let idx = 0;
                for (const nextId of def.idNext) {
                    const r = rng();
                    const chance = def.chanceNext[idx] ?? Number.NaN;
                    if (nextId !== 0 && r < chance) {
                        if (nextId > 0) {
                            this.add(Math.abs(nextId), { rng });
                            transitioned.push(Math.abs(nextId));
                        } else {
                            this.remove(Math.abs(nextId), { rng });
                        }
                    }
                    if (def.chanceNext.length > idx + 1) idx++;
                }
            });
        }
        return { expired, transitioned };
    }

    get batchDepth(): number {
        return this.depth;
    }
}

export function isCreatureConditionFullySupported(
    data: GameData,
    id: number,
    opts: { includeNext?: boolean } = {},
): { ok: boolean; detail?: string } {
    const includeNext = opts.includeNext ?? true;
    const visited = new Set<number>();
    const queue = [Math.abs(id)];
    while (queue.length > 0) {
        const cid = queue.shift()!;
        if (cid <= 0 || visited.has(cid)) continue;
        visited.add(cid);
        const def = data.conditions.get(cid);
        if (!def) return { ok: false, detail: `条件 ${cid} 不存在` };
        for (const eff of def.effects) {
            if (!SUPPORTED_EFFECT_METHODS.has(eff.method)) return { ok: false, detail: `条件 ${cid}(${def.name}) 的效果 ${eff.method} 未实现` };
            if (eff.method === 'ChainCondition') {
                for (const p of eff.params) {
                    const pc = Number(p);
                    if (Number.isFinite(pc) && pc !== 0 && !visited.has(Math.abs(pc))) queue.push(Math.abs(pc));
                }
            }
        }
        for (const f of def.fieldNames) {
            if (!f || isStatModifierField(f) || SUPPORTED_CREATURE_IMMEDIATE_FIELDS.has(f) || FIELDS_ABSENT_ON_CREATURE.has(f)) continue;
            return { ok: false, detail: `条件 ${cid}(${def.name}) 的字段 ${f} 未实现` };
        }
        if (includeNext) {
            for (const n of def.idNext) if (n !== 0 && !visited.has(Math.abs(n))) queue.push(Math.abs(n));
            for (const th of def.thresholds) for (const c of th.conditions) if (c !== 0 && !visited.has(Math.abs(c))) queue.push(Math.abs(c));
        }
    }
    return { ok: true };
}

type PreflightPlan = {
    ok: true;
    usableUids: number[];
    dischargeTargets: Map<number, number[]>; // per root item: charge child uids to remove in order
} | {
    ok: false;
    reason: string;
    message: string;
};

export class ItemUseSystem {
    constructor(
        private readonly data: GameData,
        private readonly inv: InventorySystem,
        private readonly wounds: WoundSystem,
        private readonly host: MedicalRollbackHost,
    ) {}

    slotAcceptsItem(def: ItemDef, slotIndex: number): boolean {
        // GUIInventorySlot.AcceptsItem: vEquipSlots or vUseSlots (nSlotIndex 212 special not used here).
        return def.equipSlots.some((e) => e.slot === slotIndex) || def.useSlots.includes(slotIndex);
    }

    isChargedForUse(inst: ItemInstance): boolean {
        // ItemInstance.IsCharged(1, 0, 0): GetQuantity(1,0,0,equipped=true).
        return isChargedProfiles(this.data, inst.def.chargeProfileIds, chargeSupplyForInstance(this.inv, inst.uid), 1, 0, 0);
    }

    listUsableItems(sourceUid: number, targetSlot: number): ItemInstance[] {
        // GUIInventory.ListUsableItems: [param1] early if param1 fits and is charged,
        // otherwise descendants GetItems() first, then param1.
        const item = this.inv.items.get(sourceUid);
        if (!item) return [];
        if (this.slotAcceptsItem(item.def, targetSlot) && this.isChargedForUse(item)) return [item];
        const pool = [...descendantUids(this.inv, item.uid).map((u) => this.inv.items.get(u)).filter((i): i is ItemInstance => !!i), item];
        return pool.filter((i) => this.slotAcceptsItem(i.def, targetSlot) && this.isChargedForUse(i));
    }

    canUseOnSlot(uid: number, targetSlot: number): boolean {
        const item = this.inv.items.get(uid);
        if (!item) return false;
        if (targetSlot !== 211 && !WOUND_SLOT_IDS.has(targetSlot)) return false;
        // ReleaseItem (GUIInventory.as:2617/2637): wound slots route to UseItemNew only
        // when vUseSlots includes the slot; vEquipSlots-only items socket instead.
        if (targetSlot !== 211 && !item.def.useSlots.includes(targetSlot)) return false;
        if (!this.slotAcceptsItem(item.def, targetSlot)) return false;
        return this.listUsableItems(uid, targetSlot).length > 0;
    }

    private checkCreatureRemovalSupported(cid: number): { ok: boolean; detail?: string } {
        // Only conditions currently active in aCurrentStates will run RemoveConditionEffects;
        // permanent/absent conditions are no-ops on removal.
        const cur = this.host.activeConditionCount?.(cid) ?? 0;
        if (cur <= 0) return { ok: true };
        return isCreatureConditionFullySupported(this.data, cid, { includeNext: false });
    }

    preflightUse(sourceUid: number, targetSlot: number): PreflightPlan {
        const fail = (reason: string, message: string): PreflightPlan => ({ ok: false, reason, message });
        if (!this.host.aliveFlag()) return fail('dead', '角色已死亡，无法使用物品。');
        const root = this.inv.items.get(sourceUid);
        if (!root) return fail('missing-item', '物品不存在。');
        for (const cid of [...this.inv.groundContainers.values(), ...this.inv.siteContainers.values()]) {
            if (cid === sourceUid) return fail('container-root', '地面或搜寻点容器本身不可作为使用物品。');
        }
        if (targetSlot !== 211 && !WOUND_SLOT_IDS.has(targetSlot)) {
            return fail('unsupported-target-slot', `目标槽位 ${targetSlot} 不支持直接使用物品（支持槽 211 与伤口槽 100-116）。`);
        }
        if ((targetSlot !== 211 && !root.def.useSlots.includes(targetSlot)) || !this.slotAcceptsItem(root.def, targetSlot)) {
            return fail('slot-reject', `无法对部位 ${targetSlot} 使用 ${root.def.name}（该部位应使用拖放装备而非清洗/使用）。`);
        }
        const usable = this.listUsableItems(sourceUid, targetSlot);
        if (usable.length === 0) {
            if (!this.isChargedForUse(root)) return fail('not-charged', `${root.def.name} 充能不足，无法使用。`);
            return fail('no-usable-item', `${root.def.name} 在此处没有可使用的内容物或组件。`);
        }

        // Validate condition effects/fields before touching anything.
        const checkCreatureAdd = (cid: number) => {
            const chk = isCreatureConditionFullySupported(this.data, cid, { includeNext: true });
            return chk.ok ? null : fail('unsupported-condition', `无法安全使用 ${root.def.name}：${chk.detail}。`);
        };
        for (const u of usable) {
            const def = u.def;
            for (const entry of def.useConditions) {
                if (targetSlot === 211) {
                    if (entry.slot === 211 && entry.condition > 0) {
                        const f = checkCreatureAdd(entry.condition);
                        if (f) return f;
                    } else if (entry.slot === 211 && entry.condition < 0) {
                        const r = this.checkCreatureRemovalSupported(-entry.condition);
                        if (!r.ok) return fail('unsupported-condition', `无法安全使用 ${root.def.name}：${r.detail}。`);
                    }
                } else {
                    // Wound slot: wound-side UseItem conditions (wound owner) + super.UseItem (creature owner).
                    if ((entry.slot === null || entry.slot === 0 || entry.slot === targetSlot) && entry.condition > 0) {
                        // Wound ApplyConditionEffects only touches wound fields/effects; wound ignores Creature fields.
                        // Creature-level add only happens via super.UseItem when slot === targetSlot.
                        if (entry.slot === targetSlot) {
                            // super.UseItem adds positive entry.condition to creature too.
                            const f = checkCreatureAdd(entry.condition);
                            if (f) return f;
                        }
                    }
                    if (entry.slot === targetSlot && entry.condition < 0) {
                        const r = this.checkCreatureRemovalSupported(-entry.condition);
                        if (!r.ok) return fail('unsupported-condition', `无法安全使用 ${root.def.name}：${r.detail}。`);
                    }
                }
            }
        }

        // Full discharge simulation over usableList in order (with shared removal set).
        const simRemoved = new Set<number>();
        const dischargeTargets = new Map<number, number[]>();
        for (const u of usable) {
            if (simRemoved.has(u.uid)) continue;
            dischargeTargets.set(u.uid, []);
            for (const cpId of u.def.chargeProfileIds) {
                const cp = this.data.chargeProfiles.get(cpId);
                if (!cp) continue;
                const q = cp.perUse * 1; // uses=1, hours=0, hexes=0; perHourEquipped*hours=0.
                if (q === 0) continue;
                if (q < 0) return fail('charge-recharge-unsupported', `${u.def.name} 使用时反向生成充能(q<0)未实现，已拒绝使用且不改状态。`);
                if (cp.degrade) return fail('charge-degrade-unsupported', `${u.def.name} 含 bDegrade=1 充能配置(${cp.id})，使用时放电未实现，已拒绝且不消耗任何物品。`);
                const allTargets = cp.itemId === u.defId
                    ? [u.uid]
                    : descendantUids(this.inv, u.uid).filter((x) => this.inv.items.get(x)?.defId === cp.itemId);
                const avail = allTargets.filter((x) => !simRemoved.has(x));
                const steps = Math.ceil(q);
                const taken: number[] = [];
                for (let i = 0; i < steps && i < avail.length; i++) {
                    const tUid = avail[i];
                    if (tUid === u.uid) return fail('self-discharge-unsupported', `${u.def.name} 放电会消耗自身，已安全拒绝。`);
                    const blocker = this.inv.consumeBlocker(tUid);
                    if (blocker) return fail('charge-item-blocked', `无法扣除充能物品 ${u.def.name} 内的部件：${blocker.message}`);
                    simRemoved.add(tUid);
                    taken.push(tUid);
                }
                dischargeTargets.set(u.uid, [...(dischargeTargets.get(u.uid) ?? []), ...taken]);
            }
        }
        return { ok: true, usableUids: usable.map((u) => u.uid), dischargeTargets };
    }

    // GUIInventory.UseItemNew + ReleaseItem vDegradeCleanup ReplaceDegradedItem(1, prop82).
    useItemNew(sourceUid: number, targetSlot: number, opts: { rng?: () => number; fault?: 'apply-throw' | 'validate-fail' } = {}): UseOutcome {
        const rng = opts.rng ?? Math.random;
        const plan = this.preflightUse(sourceUid, targetSlot);
        if (!plan.ok) {
            return { ok: false, reason: plan.reason, message: plan.message, uid: sourceUid, targetSlot, usedUids: [], consumedUids: [], replacedUids: [] };
        }
        const invSnap = this.inv.captureState();
        const woundSnap = this.wounds.captureState();
        const hostSnap = this.host.captureMedicalState();
        const usedUids: number[] = [];
        const consumedBefore = new Set(this.inv.items.keys());
        const replacedUids: number[] = [];

        try {
            for (const uid of plan.usableUids) {
                if (!this.inv.items.has(uid)) continue;
                const u = this.inv.items.get(uid)!;
                const def = u.def;
                // 1. param3.UseItem(_loc5_) (target slot applies conditions to wound and/or creature).
                if (WOUND_SLOT_IDS.has(targetSlot)) {
                    const w = this.wounds.getWound(targetSlot)!;
                    this.wounds.useItemOnWound(w, def.useConditions, rng);
                } else {
                    this.wounds.useItemOnCreatureSlot(def.useConditions, targetSlot, rng);
                }
                // 2. UseDegrade() (fDegradePerUse; m_vComponents not separately modeled).
                if (this.inv.items.has(uid)) {
                    let nd = u.durability - def.degradePerUse;
                    if (!Number.isFinite(nd)) nd = 1;
                    if (nd < 0) nd = 0;
                    u.durability = nd;
                }
                // 3. Discharge(1, 0, 0) — non-degrade charge profiles only (preflighted).
                for (const tUid of plan.dischargeTargets.get(uid) ?? []) {
                    if (!this.inv.items.has(tUid)) continue;
                    if (!this.inv.consumeInstance(tUid)) {
                        throw new Error(`放电移除实例 ${tUid} 失败，触发回滚`);
                    }
                }
                usedUids.push(uid);
            }
            if (opts.fault === 'apply-throw') throw new Error('医疗使用 apply 异常（故障注入）');
            // 4. vDegradeCleanup loop: ReplaceDegradedItem(1, m_vProperties.indexOf(82)>=0).
            // AS3 passes prop82 as param2 (bDropAllItems vs keep); our replace always preserves contents.
            for (const uid of plan.usableUids) {
                const u = this.inv.items.get(uid);
                if (!u || u.durability > 0) continue;
                const rep = this.replaceDegradedGuaranteed(uid, 1, rng);
                if (!rep.ok) throw new Error(`物品 ${uid} 耗尽替换失败，触发回滚`);
                replacedUids.push(...rep.replacementUids);
            }
            if (opts.fault === 'validate-fail') throw new Error('医疗使用校验失败（故障注入）');
        } catch (err) {
            this.inv.restoreState(invSnap);
            this.wounds.restoreState(woundSnap);
            this.host.restoreMedicalState(hostSnap);
            return {
                ok: false,
                reason: 'rolled-back',
                message: `医疗/使用操作失败并已原子回滚：${err instanceof Error ? err.message : String(err)}`,
                uid: sourceUid,
                targetSlot,
                usedUids: [],
                consumedUids: [],
                replacedUids: [],
            };
        }

        const consumedUids = [...consumedBefore].filter((u) => !this.inv.items.has(u));
        this.host.afterMedicalChange();
        return {
            ok: true,
            uid: sourceUid,
            targetSlot,
            usedUids,
            consumedUids,
            replacedUids,
            message: usedUids.length > 0 ? undefined : '没有物品被使用。',
        };
    }

    // Socket a bandage/splint/item onto a wound slot (GUIInventoryWound.SocketItem path).
    dressWound(sourceUid: number, woundId: number): DressOutcome {
        if (!WOUND_SLOT_IDS.has(woundId)) return { ok: false, reason: 'bad-wound-slot', message: '目标不是伤口部位槽。', uid: sourceUid, woundId };
        if (!this.host.aliveFlag()) return { ok: false, reason: 'dead', message: '角色已死亡，无法处理伤口。', uid: sourceUid, woundId };
        const item = this.inv.items.get(sourceUid);
        if (!item) return { ok: false, reason: 'missing-item', message: '物品不存在。', uid: sourceUid, woundId };
        if (item.def.useSlots.includes(woundId)) {
            return { ok: false, reason: 'use-instead', message: `${item.def.name} 对该部位应使用清洗/涂药而非固定装备。`, uid: sourceUid, woundId };
        }
        if (!this.inv.acceptsSlot(item, woundId)) {
            return { ok: false, reason: 'slot-reject', message: `无法将 ${item.def.name} 放到该伤口部位。`, uid: sourceUid, woundId };
        }
        const res = this.inv.moveToSlot(sourceUid, woundId);
        if (!res.ok) return res;
        return { ...res, woundId };
    }

    // Take dressing off a wound back to current ground cap box (ContextTakeDrop for wound slot items).
    undressWoundToGround(uid: number, hexKey: string): MoveOutcome {
        const item = this.inv.items.get(uid);
        if (!item || item.slotIndex == null || !WOUND_SLOT_IDS.has(item.slotIndex)) {
            return { ok: false, reason: 'not-on-wound', message: '该物品不在伤口部位上。', uid };
        }
        return this.inv.moveToContainer(uid, this.inv.groundContainer(hexKey, true)!.uid, { auto: true });
    }

    // Remove whatever is socketed on a wound slot. Original AS3 callers (Damage /
    // CleanAndDress) drop the return reference; we retain the independent instance
    // in the tracked `unplaced` overflow list so item identity is never lost.
    removeWoundDressingRetained(woundId: number, reason: string): void {
        const items = this.inv.slotItems(woundId);
        for (const uid of items) {
            const it = this.inv.items.get(uid);
            if (!it) continue;
            this.inv.detachToUnplaced(uid);
            if (reason === 'Damage') {
                this.host.onWoundDressingRetainedMessage?.(`${it.def.name} 从${this.wounds.getWound(woundId)?.def.name ?? '伤口'}上脱落，已放入未放置物品列表`);
            }
        }
    }

    // DataHandler.GetItem("22.0") + wound.SocketItem for CleanAndDress fracture auto-splint.
    socketGeneratedOnWound(woundId: number, defId: string): boolean {
        if (!WOUND_SLOT_IDS.has(woundId)) return false;
        const created = this.inv.createInstance(defId, 1);
        if (created.length === 0) return false;
        const inst = created[0];
        // ItemInstance constructor initial contents from nTreasureID (22.0 has nTreasureID=0).
        const res = this.inv.moveToSlot(inst.uid, woundId);
        if (!res.ok) {
            this.inv.discardGenerated([inst.uid]);
            this.host.noteMedicalUnsupported(`CleanAndDress 自动夹板 ${defId} 无法放入伤口槽 ${woundId}：${res.message ?? ''}`);
            return false;
        }
        return true;
    }

    // ItemInstance.ReplaceDegradedItem(param1, param2): generates table at
    // vDegradeTreasureIDs[degradeIndex], rehomes existing contents (never orphans),
    // consumes broken instance, and places replacements into old slot/container/ground.
    replaceDegradedGuaranteed(
        uid: number,
        degradeIndex: number,
        rng: () => number,
    ): { ok: boolean; replacementUids: number[] } {
        const item = this.inv.items.get(uid);
        if (!item) return { ok: false, replacementUids: [] };
        const hexKey = this.host.worldHexKey();
        const ground = this.inv.groundContainer(hexKey, true)!;
        const oldParentUid = item.parentUid;
        const oldSlot = item.slotIndex;

        // 1. Rehome contents out of the broken item (never delete contents with parent).
        for (const childUid of [...item.contents]) {
            const res = this.inv.moveToContainer(childUid, ground.uid, { auto: true });
            if (!res.ok) this.inv.detachToUnplaced(childUid);
        }

        // 2. GetDegradedItems(degradeIndex): GenerateTreasure(vDegradeTreasureIDs[degradeIndex]).
        const tableId = item.def.degradeTreasureIds[degradeIndex] ?? 0;
        const loot = generateTreasureLoot(this.data, this.inv, tableId, {
            roll: rng,
            onUnsupported: (m) => this.host.noteMedicalUnsupported(m),
        });

        // 3. Remove broken item from its slot/container and delete its instance.
        if (!this.inv.consumeInstance(uid)) {
            // Keep everything consistent: place generated items in ground/unplaced so nothing is orphaned.
            for (const u of loot.allTopUids) this.inv.detachToUnplaced(u);
            return { ok: false, replacementUids: [] };
        }

        // 4. AddItemToSlot(replacement, oldSlot) first, then old container / ground; overflow -> unplaced.
        let remaining = [...loot.allTopUids];
        if (oldSlot != null) {
            const stillLeft: number[] = [];
            for (const u of remaining) {
                if (!this.inv.items.has(u)) continue;
                const fit = this.inv.fitSocketSlot(u, oldSlot);
                if (fit.result === GUIFIT_CAN_SOCKET) {
                    const r = this.inv.moveToSlot(u, oldSlot);
                    if (!r.ok) stillLeft.push(u);
                } else {
                    stillLeft.push(u);
                }
            }
            remaining = stillLeft;
        }
        const placeInto = (cid: number) => {
            if (remaining.length === 0) return;
            const res = this.inv.placeManyAuto(cid, remaining, { allowSub: true });
            const placedSet = new Set(res.placed);
            remaining = remaining.filter((u) => !placedSet.has(u) && this.inv.items.has(u));
        };
        if (oldParentUid != null && this.inv.items.has(oldParentUid)) placeInto(oldParentUid);
        placeInto(ground.uid);
        for (const u of remaining) {
            this.inv.markUnplaced(u);
            this.host.noteMedicalUnsupported(`损坏替换物 uid=${u} 无法放入原位置，已保留在未放置列表`);
        }
        return { ok: true, replacementUids: loot.allTopUids.filter((u) => this.inv.items.has(u)) };
    }

    // Creature.EndTurn EquipDegrade on wound-socketed items (fEquipDegradePerHour*h).
    // Returns replaced count; no per-hour TimeDegrade charge discharge here.
    degradeWoundEquipment(hours: number, rng: () => number): number {
        let count = 0;
        for (const woundId of WOUND_SLOT_IDS) {
            for (const uid of [...this.inv.slotItems(woundId)]) {
                const inst = this.inv.items.get(uid);
                if (!inst || inst.slotIndex == null) continue;
                let nd = inst.durability - inst.def.degradePerEquipHour * hours;
                if (!Number.isFinite(nd)) nd = 1;
                if (nd <= 0) nd = 0;
                inst.durability = nd;
                if (inst.durability <= 0) {
                    const rep = this.replaceDegradedGuaranteed(inst.uid, 0, rng);
                    if (rep.ok) count++;
                }
            }
        }
        return count;
    }
}
